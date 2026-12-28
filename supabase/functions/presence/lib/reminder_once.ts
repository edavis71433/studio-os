// ── A client's reminder goes once, and is marked only once it went (builder item 697, F261) ──
// The mark on a reminded row (last_reminded_at) was written before the email, and a send the email
// service refused never took it off: the client got nothing, the project's page said "Reminder sent",
// and that reminder was lost. The two sweeps that remind a client (lib/client_reminders.ts once a day,
// commerce/lifecycle.ts runApprovalReminders every hour) both go through here now:
//   1. A round TAKES the row. Where the mark goes it writes a hold: the moment it took the row, fifty
//      years back, with the value it read in the WHERE, so of two rounds at once only one gets it.
//      Nobody was reminded in the 1970s, so whatever reads the mark takes a hold for what it is: no
//      reminder since this was asked.
//   2. The email goes with a key made from that moment. For 24 hours the sending service answers a
//      repeat of a key with its first answer and sends nothing more (lib/email_outbox.ts rests on the
//      same).
//   3. It went: the mark takes the hold's place. It surely didn't: the hold comes off, and a later round
//      tries again. No answer: nobody can tell, so the hold stays.
//   4. A hold older than HOLD_MS is from a round that stopped in the middle, or that got no answer. The
//      next round tries that same email again under its key: one that hadn't gone goes now, and one that
//      had isn't sent twice. Past SAME_KEY_MS the service has forgotten the key, so it counts as sent
//      then: one email too few, never one too many.
// No column was added for this: the hold needs no more than the mark's own place.
import { svc } from './db.ts';
import type { SendResult } from '../commerce/account.ts';

const FIFTY_YEARS_MS = 18_262 * 86_400_000;
/** Anything in the mark's place from before this is a hold. */
const HOLDS_END = Date.UTC(2000, 0, 1);
/** A younger hold belongs to a round still at work: no run of the job lasts this long, and the next one
 *  is a quarter of an hour away. */
export const HOLD_MS = 10 * 60_000;
/** How long an email is tried again under its key: inside the 24 hours the sending service keeps one. */
export const SAME_KEY_MS = 23.5 * 3_600_000;

const iso = (ms: number) => new Date(ms).toISOString();
/** What a round that takes a row at `ms` writes in the mark's place. Pure. */
export const holdStamp = (ms: number): string => iso(ms - FIFTY_YEARS_MS);
/** When a round took this row, if a hold stands in its mark's place; else null. Pure. */
export function heldAt(mark: unknown): number | null {
  const t = Date.parse(String(mark || ''));
  return Number.isFinite(t) && t < HOLDS_END ? t + FIFTY_YEARS_MS : null;
}

/** What a row's mark says now:
 *    last  when it was last reminded, for the rule that says whether a reminder is due (null: not yet)
 *    busy  a round is sending it at this moment, so leave it alone
 *    from  an earlier round took it then and never finished: its email is tried again as it was
 *  A hold from before `askedMs`, when it was last put to the client, was about an earlier ask. Pure. */
export function readMark(mark: string | null | undefined, nowMs: number, askedMs = -Infinity): { last: string | null; busy: boolean; from: number | null } {
  const at = heldAt(mark);
  if (at === null) return { last: mark || null, busy: false, from: null };
  if (at < askedMs) return { last: null, busy: false, from: null };
  const age = nowMs - at;
  if (age < HOLD_MS) return { last: null, busy: true, from: null };
  return age < SAME_KEY_MS ? { last: null, busy: false, from: at } : { last: iso(at), busy: false, from: null };
}

/** A round's rows with their marks read: `last_reminded_at` is when they were last reminded, `was` what stands in its
 *  place, `from` as above. A row another round is sending now is left out, and the unfinished ones come last, so an
 *  email that never gets an answer holds up nobody else's. Pure. */
export function readMarks<T extends { last_reminded_at: string | null }>(rows: T[], nowMs: number): Array<T & { was: string | null; from: number | null }> {
  return rows.map((r) => ({ r, m: readMark(r.last_reminded_at, nowMs) })).filter((x) => !x.m.busy)
    .map(({ r, m }) => ({ ...r, last_reminded_at: m.last, was: r.last_reminded_at, from: m.from }))
    .sort((a, b) => Number(a.from !== null) - Number(b.from !== null));
}

/** Change what stands in a row's mark's place, only if it is still `was`. `path` names the row
 *  (`presence_tasks?id=eq.…&site_id=eq.…`). 'gone': somebody else changed it first. */
export async function swapMark(path: string, was: string | null, to: string | null): Promise<'done' | 'gone' | 'failed'> {
  const r = await svc(`${path}&last_reminded_at=${was ? `eq.${encodeURIComponent(was)}` : 'is.null'}&select=id`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ last_reminded_at: to }) }).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return 'failed';
  return r.json.length ? 'done' : 'gone';
}

/** One reminder email. `key` is its own; `again` says an earlier round may have sent it already. What came of it:
 *    sent     somebody on the client's account has it
 *    nobody   there is no one it can go to: no address, unsubscribed, refused for good
 *    unsure   no answer, so it may have gone
 *    not_now  it didn't go, and may later. Unset: their record couldn't be read, so nothing was sent */
export interface Once { key: string; again: boolean; came?: 'sent' | 'nobody' | 'unsure' | 'not_now' }
const RANK = { nobody: 0, not_now: 1, unsure: 2, sent: 3 };

/** What a send that answered "no" came to. Pure. */
export function whatCame(r: SendResult): NonNullable<Once['came']> {
  if (r.why === 'no_answer') return 'unsure';
  if (r.why !== 'service') return 'nobody';   // unsubscribed or bounced, or email isn't set up here
  if (r.status === 0) return 'not_now';   // sales item 480: it was never reached (commerce/account.ts neverReached), so nothing went
  const s = Number(r.status) || 0;
  // this key went before, with words a little different (a to-do renamed since): that one was the reminder
  if (s === 409) return /invalid_idempotent_request/.test(r.said || '') ? 'sent' : 'unsure';
  if (s >= 500) return 'unsure';
  return s === 401 || s === 403 || s === 429 ? 'not_now' : 'nobody';   // too many at once, or the key: it passes. The rest is about this email
}

/** Sales item 422: what a send came to. When nobody can say whether it went, whoever pressed hears that, never that nothing
 *  went, and the same email goes again only under its own key, so no second one can arrive. Pure. */
export const cameOf = (ok: boolean, r: SendResult): NonNullable<Once['came']> => (ok ? 'sent' : whatCame(r));
/** How a kept line begins while its email may have gone and nobody knows (Drafts for your OK reads the same words). */
export const MAYBE = 'May have gone';
/** How the line of a reminder begins that found nobody to email. */
export const NOBODY_TO_EMAIL = 'There’s no client email on this deal';
/** What one of an invoice's lines in the ledger says of a reminder: one went, or may have. Null for every other line (it didn't
 *  send, a late fee, "Send it?"), and when there was nobody to email. Pure. */
export function reminderLine(period: unknown, body: unknown): { id: string; maybe: boolean } | null {
  const id = /^invremind:([^:]+)(?::(?:before|due|after|again|now:.*))?$/.exec(String(period || ''))?.[1], b = String(body || '');
  return id && !b.startsWith(NOBODY_TO_EMAIL) ? { id, maybe: b.startsWith(MAYBE) } : null;
}

/** An email that goes one time only (sales item 423, lib/email_outbox.ts): did another run, or another press, write it so
 *  lately that it is still at it? Then that one writes down that it went. Pure but for the clock. */
export const wroteJustNow = (r: SendResult): boolean => !!r.before && Date.now() - Date.parse(r.before) < HOLD_MS;

/** A short code for an address, so each person's copy has a key of its own. Pure. */
export const tag = (to: string): string => [...to.toLowerCase()].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261).toString(36);

/** Send it to everyone on the client's account, the client's own address first. While theirs may still go nobody
 *  else's does, so a second try never mails the others twice. True when somebody has it. */
export async function sendOnce(once: Once, people: string[], send: (to: string, more: { key: string; result: SendResult }) => Promise<boolean>): Promise<boolean> {
  once.came = 'nobody';
  for (let i = 0; i < people.length; i++) {
    const result: SendResult = {};
    const came = (await send(people[i], { key: `${once.key}-${tag(people[i])}`, result })) ? 'sent' : whatCame(result);
    if (RANK[came] > RANK[once.came]) once.came = came;
    if (i === 0 && (came === 'unsure' || came === 'not_now')) break;
  }
  return once.came === 'sent';
}

/** After the email: each row's hold gives way to the mark, comes off, or stays (3, at the top). `was` is what stood
 *  there before the hold. Answers which rows this round marked, and what the 15-minute job should hear as failed. */
export async function settle(rows: Array<{ path: string; hold: string; was: string | null }>, once: Once, nowIso: string): Promise<{ marked: boolean[]; failures: number }> {
  const marked = rows.map(() => false);
  if (once.came === 'unsure' || (once.again && once.came !== 'sent' && once.came !== 'nobody')) return { marked, failures: 1 };
  let failures = once.came === 'sent' || once.came === 'nobody' ? 0 : 1;
  for (let i = 0; i < rows.length; i++) {
    const { path, hold, was } = rows[i];
    const end = await swapMark(path, hold, once.came === 'sent' ? nowIso : was);
    marked[i] = end === 'done' && once.came === 'sent';
    if (end === 'failed') failures = 1;   // the hold stays, so the next round puts it right, with no second email
  }
  return { marked, failures };
}
