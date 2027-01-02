// ── An outbox for the emails that matter (builder list item 393) ─────────────
// An email the sending service refused or didn't answer used to be logged and dropped
// (Nov 22 2026 review, file 07 finding 17), so in a bad hour invoices, receipts, signed
// agreements and sign-in links were simply lost. Now a send that asks to be kept
// (sendEmail's `keep`: 'money', 'sign_in' or 'agreement') goes like this:
//   1. the exact message is written to email_outbox BEFORE the send (migration 0268), so
//      a request that dies mid-send leaves it waiting, not lost;
//   2. it is sent with the header `Idempotency-Key: outbox-<row id>`. The sending
//      service answers a repeat of the same key and message with its first answer and
//      delivers nothing more, so an answer lost after it took the email can't make a
//      second copy;
//   3. taken: the row is ticked sent and the message cleared from it. Refused for good
//      (a malformed message or address, 400/413/422): ticked failed, and the caller hears
//      "not sent", as before. Anything else (no answer in 10 seconds, the service down,
//      too many at once, a key problem): it waits, and the caller hears "sent", because
//      it will be;
//   4. the 15-minute scheduled run (runEmailOutbox, routes/system.ts) tries what waits,
//      oldest first, with the same key, for 23 and a half hours: every try stays inside
//      the 24 hours the service remembers a key. After that it gives up, clears the
//      message, and tells the site that sent it (an `email_not_sent` notice), so the
//      person who sent the invoice knows to send it another way;
//   5. before each try the do-not-email list is read again: an address that bounced or
//      complained meanwhile gets nothing.
// Only money, sign-in and agreement mail is kept: a reminder that waits a day is
// noise, and a fresh sign-in code (lib/fresh_code.ts) lives minutes, so trying it again
// later would only confuse. Rows stay 30 days (who, what, when; never the message).
// Sales item 237 (Nov 29 2026 review, file 04 finding 11): a money email that waited was sent
// later with no second look, so an invoice email could arrive hours on with a pay link that was
// switched off meanwhile, an amount that had changed, or after the client paid. Now an email about
// one invoice is written down with what it says (`about`, migration 0451): the invoice, the state
// it must still be in (open for a request to pay, paid for a receipt), and for a request to pay the
// link and the amount it carries. Before each later try the invoice is read again, and an email that
// is no longer true is dropped (status 'dropped', never sent). When the invoice is still open, the
// studio is told, so it can send the invoice as it is now; a paid or voided one needs nothing. And
// the invoice reminders are no longer kept, as this note always said: the next sweep sends a fresh one.
// When the outbox can't be written (before 0268, or a database hiccup) the email goes at once,
// under the key its row would have had. Sales item 423: the row's id is chosen here, not by the
// database, so when only the database's answer was lost the row's own later try is the same email
// to the sending service, and nobody gets it twice. And an email that may go one time only (`once`:
// the first email of an invoice a schedule made) brings an id of its own: of two runs at the same
// moment only one can write that row, and the other sends nothing.
// Sales item 598: every kept email goes with its row's id as a tag, so one that comes back is known (lib/came_back.ts).
import { svc } from './db.ts';
import { wentOut } from './went_out.ts';
import { maskEmail, maySend } from '../../_shared/email_infra.ts';
import type { ResendAnswer, SendResult } from '../commerce/account.ts';

export type OutboxKind = 'money' | 'sign_in' | 'agreement' | 'proposal';   // sales item 297: proposals were kept as 'agreement'
export const OUTBOX_KINDS: ReadonlySet<string> = new Set(['money', 'sign_in', 'agreement', 'proposal']);
/** A waiting email is tried again this long after its last try (the scheduled run's beat). */
export const OUTBOX_RETRY_MS = 15 * 60_000;
/** …for this long after it was first written: inside the sending service's 24 hours. */
export const OUTBOX_GIVE_UP_MS = 23.5 * 3600_000;
/** Builder 709 (review L05 #10): sign-in mail is tried for an hour, then given up and the sender told.
 *  Its button or code is short-lived, so one that waited a day would arrive dead. */
export const OUTBOX_SIGN_IN_GIVE_UP_MS = 3600_000;
/** How long a kept email of this kind is tried. Pure. */
export const outboxGiveUpMs = (kind: string): number => (kind === 'sign_in' ? OUTBOX_SIGN_IN_GIVE_UP_MS : OUTBOX_GIVE_UP_MS);
/** Done rows (sent or given up) are kept this long, then removed. */
export const OUTBOX_KEEP_DAYS = 30;
/** At most this many waiting emails are tried in one scheduled run. */
export const OUTBOX_PER_RUN = 25;

/** The key that makes a repeat of this email a no-op at the sending service. Pure. */
export const outboxKey = (id: string) => `outbox-${id}`;

/** Is a refusal about this email itself, so trying it again can't help? A malformed message
 *  or address (400, 422) or one too large (413). Everything else may pass. Pure. */
export function refusedForGood(status: number): boolean {
  return status === 400 || status === 413 || status === 422;
}

/** Sales item 237: what a kept email says about one invoice, checked again before a later try.
 *  `status` is the state the invoice must still be in: 'open' for a request to pay (with the pay
 *  link it carries and the amount it names), 'paid' for a receipt. */
export interface OutboxAbout { invoice_id: string; status: 'open' | 'paid'; url?: string | null; amount_cents?: number | null }
/** What the outbox needs besides the message: who it's to, the subject, the site it's from, and
 *  what it says about an invoice (sales item 237). */
export interface KeptMeta { to: string; subject: string; siteId?: string | null; about?: OutboxAbout | null; once?: string; result?: SendResult }   // sales item 350: what became of it; 423: once

/** Sales item 237: does a waiting email still say something true about its invoice? `inv` is the
 *  invoice as it is now (null when it is gone). Pure. */
export function outboxStillTrue(about: OutboxAbout, inv: { status?: unknown; stripe_url?: unknown; amount_cents?: unknown; deleted_at?: unknown; processing_since?: unknown } | null): { ok: true } | { ok: false; why: 'gone' | 'paid' | 'voided' | 'undone' | 'settling' | 'link' | 'amount' } {
  if (!inv || inv.deleted_at) return { ok: false, why: 'gone' };
  const st = String(inv.status || 'open');
  if (about.status === 'paid') return st === 'paid' ? { ok: true } : { ok: false, why: 'undone' };
  if (st === 'paid') return { ok: false, why: 'paid' };
  if (st !== 'open') return { ok: false, why: 'voided' };
  if (inv.processing_since) return { ok: false, why: 'settling' };
  if (typeof about.url === 'string' && about.url && String(inv.stripe_url || '') !== about.url) return { ok: false, why: 'link' };
  if (typeof about.amount_cents === 'number' && Math.round(Number(inv.amount_cents) || 0) !== about.amount_cents) return { ok: false, why: 'amount' };
  return { ok: true };
}
/** The studio's line when an email about an invoice that is still open was dropped (its link or
 *  amount changed while it waited). Pure. */
export function droppedWords(row: { subject: string; to_email: string }, why: 'link' | 'amount'): { headline: string; body: string } {
  const subject = short(row.subject) || 'an invoice email';
  const what = why === 'link' ? 'its pay link was replaced' : 'its amount changed';
  return { headline: `An email didn’t go out: ${subject}`.slice(0, 200), body: `It was for ${row.to_email}. It waited while the email service was having trouble, and meanwhile ${what}, so it would have been out of date. Nothing was sent. Press Resend on the invoice to send it as it is now.` };
}

/** The outside calls; tests swap them. `post` is the one sending call (commerce/account.ts);
 *  `gate` the do-not-email list. */
export const outboxDeps = {
  post: async (payload: Record<string, unknown>, key?: string): Promise<ResendAnswer> => (await import('../commerce/account.ts')).postToResend(payload, key),
  gate: (to: string): Promise<{ ok: boolean; reason: string | null }> => maySend(to, { critical: true }),
  now: (): number => Date.now(),
};

/** Did the service take it? A key it knows with other words (409 invalid_idempotent_request) went before: that email is
 *  never sent again, so it counts as taken (sales item 423). Pure. */
export const tookIt = (r: ResendAnswer): boolean => r.ok || (r.status === 409 && /invalid_idempotent_request/.test(r.said));

const short = (s: string) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 300);
const iso = (ms: number) => new Date(ms).toISOString();

/** Send a kept email: written first, sent with its key, ticked after. True when the sending
 *  service took it, or it waits to be tried again; false only when it was refused for good. */
export async function sendKept(kind: OutboxKind, payload: Record<string, unknown>, meta: KeptMeta): Promise<boolean> {
  const now = outboxDeps.now(), id = meta.once || crypto.randomUUID();
  payload = { ...payload, tags: [{ name: 'outbox', value: id }] };
  const row = (k: OutboxKind) => ({
    id, kind: k, to_email: String(meta.to).slice(0, 320), subject: short(meta.subject), site_id: meta.siteId || null,
    payload, status: 'queued', tries: 1, next_try_at: iso(now + OUTBOX_RETRY_MS), created_at: iso(now),
  });
  const write = (body: Record<string, unknown>) => svc('email_outbox', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) }).catch(() => null);
  // sales item 237: what it says about its invoice goes with it (APPLY-0451); before that pack, as before
  const kept = () => !!ins && (ins.ok || ins.status === 409);   // 409: the row is there already (the first try was written, and only its answer lost)
  let ins = await write(meta.about ? { ...row(kind), about: meta.about } : row(kind));
  const unheard = !ins || ins.status >= 500;   // written or not: nobody can say
  if (meta.about && !kept()) ins = await write(row(kind));
  // sales item 297: before 0420 the table refuses 'proposal' (a check, 23514); kept as 'agreement', as it always was
  if (kind === 'proposal' && !kept()) ins = await write(row('agreement'));
  if (meta.once && ins?.status === 409) {
    const was = await rowOf(id);
    // the row is this call's own, and only the answer to writing it was lost: nobody else sends it, so it goes from here, under its key
    if (!(unheard && was?.status === 'queued' && Date.parse(was.created_at) === now)) return wentBefore(was, meta.result);
  }
  const r = await outboxDeps.post(payload, outboxKey(id));
  if (!kept() && !tookIt(r)) {
    // no outbox (before 0268, or the database didn't answer): tried once, the way it always went
    console.error(`[email] Resend ${r.status} to ${maskEmail(meta.to)}: ${r.said} (not kept: the outbox couldn't be written)`);
    if (meta.result) Object.assign(meta.result, { state: 'refused', why: r.status ? 'service' : 'no_answer', status: r.status, said: r.said });
    return false;
  }
  if (tookIt(r)) {
    await finish(id, 'sent', null);
    await wentAgain({ id, kind, to: meta.to, subject: short(meta.subject), site_id: meta.siteId || null, about: meta.about || null });
    if (meta.result) meta.result.state = 'sent';
    return true;
  }
  if (refusedForGood(r.status)) {
    console.error(`[email] Resend ${r.status} to ${maskEmail(meta.to)}: ${r.said} (refused, not tried again)`);
    await finish(id, 'failed', `Refused (${r.status}): ${r.said}`);
    if (meta.result) Object.assign(meta.result, { state: 'refused', why: 'service', status: r.status, said: r.said });
    return false;
  }
  if (meta.result) meta.result.state = 'queued';   // sales item 350 (L02 #19f): waiting to be tried again, not sent
  console.warn(`[email] Resend ${r.status || 'gave no answer'} to ${maskEmail(meta.to)}: ${r.said}; kept, tried again in 15 minutes`);
  await svc(`email_outbox?id=eq.${id}&status=eq.queued`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_error: short(`${r.status || 'no answer'}: ${r.said}`) }) }).catch(() => {});
  return true;
}

/** Sales item 423: an email that goes one time only, whose row is there already. Another run is sending it this moment, or an
 *  earlier one did. Nothing goes from here: the row says what came of it, and `before` when it was written. */
function wentBefore(was: WentRow | null, result?: SendResult): boolean {
  const went = wentOut(was);
  if (result) Object.assign(result, went ? { state: was!.status === 'queued' ? 'queued' : 'sent', before: was!.created_at } : was ? { state: 'refused', why: 'service', before: was.created_at } : { state: 'refused', why: 'no_answer' });
  return went;
}
const rowOf = async (id: string): Promise<WentRow | null> => {
  const q = await svc(`email_outbox?id=eq.${id}&select=status,created_at,last_error&limit=1`).catch(() => null);
  return q?.ok && Array.isArray(q.json) ? q.json[0] || null : null;
};

interface WentRow { status: string; created_at: string; last_error?: string | null }
/** An email the service took: what it makes old news goes (sales items 598 and 631). Never throws. */
const wentAgain = (m: { id: string; kind: string; to: string; subject: string; site_id: string | null; about: OutboxAbout | null }): Promise<void> =>
  m.kind === 'sign_in' ? Promise.resolve() : import('./came_back_marks.ts').then((c) => c.wentAgain(m)).catch(() => {});

/** Tick a row done: the message itself goes, who/what/when stay. */
async function finish(id: string, status: 'sent' | 'failed', why: string | null): Promise<void> {
  const at = iso(outboxDeps.now());
  await svc(`email_outbox?id=eq.${id}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status, payload: null, done_at: at, ...(status === 'sent' ? { sent_at: at } : {}), ...(why ? { last_error: short(why) } : {}) }),
  }).catch(() => {});
}

interface OutboxRow { id: string; kind: string; to_email: string; subject: string; site_id: string | null; payload: Record<string, unknown> | null; tries: number; created_at: string; about?: OutboxAbout | null }

/** The words of the notice a site gets when one of its emails couldn't be sent. Pure. */
export type GiveUpWhy = 'tried_a_day' | 'tried_an_hour' | 'do_not_email' | 'refused';
export function notSentWords(row: { subject: string; to_email: string }, why: GiveUpWhy): { headline: string; body: string } {
  const subject = short(row.subject) || 'an email';
  const body = why === 'do_not_email'
    ? `It was for ${row.to_email}, whose address is on the do-not-email list now (it bounced or they complained). Reach them another way.`
    : why === 'refused'
      ? `It was for ${row.to_email}, and the email service refused it, so the address may be wrong. Check it, then send it again from where you sent it.`
      : why === 'tried_an_hour'
        ? `It was for ${row.to_email}. We tried for an hour and the email service didn’t take it, and a sign-in email that came later would no longer work. Send it again from where you sent it, or share their sign-in page with them.`
        : `It was for ${row.to_email}. We tried every 15 minutes for a day and the email service didn’t take it. Send it again from where you sent it, or reach them another way.`;
  return { headline: `An email didn’t go out: ${subject}`.slice(0, 200), body };
}

/** Give up on a row and tell the site that sent it, once (the notice's period is the row). */
async function giveUp(row: OutboxRow, why: GiveUpWhy, said = ''): Promise<void> {
  await finish(row.id, 'failed', why === 'do_not_email' ? 'Not sent: the address is on the do-not-email list.' : why === 'refused' ? `Refused: ${said}` : why === 'tried_an_hour' ? 'Given up after an hour of tries (sign-in mail).' : 'Given up after a day of tries.');
  if (!row.site_id) return;   // platform mail: the Health page's count is the record
  try {
    const s = await svc(`presence_sites?id=eq.${row.site_id}&select=id,client_id&limit=1`);
    const clientId = s.ok && Array.isArray(s.json) ? s.json[0]?.client_id : null;
    if (!clientId) return;
    const { raiseNotice } = await import('./notice.ts');
    const w = notSentWords(row, why);
    await raiseNotice({ siteId: row.site_id, clientId: String(clientId), kind: 'email_not_sent', period: `outbox:${row.id}`, headline: w.headline, body: w.body });
  } catch { /* the Health page still counts it */ }
}

/** Sales item 237: drop an email that is no longer true; the studio hears only when the invoice is
 *  still open (it may want to send it as it is now). Once: the notice's period is the row. */
async function drop(row: OutboxRow, why: string): Promise<void> {
  const at = iso(outboxDeps.now());
  await svc(`email_outbox?id=eq.${row.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'dropped', payload: null, done_at: at, last_error: short(`Not sent, no longer true: ${why}`) }) }).catch(() => {});
  if (!row.site_id || (why !== 'link' && why !== 'amount')) return;   // paid, voided, settling or gone: nothing to do
  try {
    const s = await svc(`presence_sites?id=eq.${row.site_id}&select=id,client_id&limit=1`);
    const clientId = s.ok && Array.isArray(s.json) ? s.json[0]?.client_id : null;
    if (!clientId) return;
    const { raiseNotice } = await import('./notice.ts');
    const w = droppedWords(row, why);
    await raiseNotice({ siteId: row.site_id, clientId: String(clientId), kind: 'email_not_sent', period: `outbox:${row.id}`, headline: w.headline, body: w.body });
  } catch { /* the row says why */ }
}

/** The 15-minute run's chore: try what waits, oldest first, give up on what's a day old,
 *  and remove done rows older than 30 days. Counts only (no "failures" key: an email the
 *  service won't take yet is the outbox working, not the run failing). */
export async function runEmailOutbox(limit = OUTBOX_PER_RUN): Promise<Record<string, unknown>> {
  const now = outboxDeps.now();
  const read = (cols: string) => svc(`email_outbox?status=eq.queued&next_try_at=lte.${encodeURIComponent(iso(now))}&order=created_at.asc&limit=${Math.max(1, Math.min(100, limit))}&select=${cols}`).catch(() => null);
  // sales item 237: what each says about its invoice (APPLY-0451); a database before that pack refuses the column
  let r = await read('id,kind,to_email,subject,site_id,payload,tries,created_at,about');
  if (r && !r.ok && r.status === 400) r = await read('id,kind,to_email,subject,site_id,payload,tries,created_at');
  if (!r || !r.ok || !Array.isArray(r.json)) {
    if (r && r.status === 404) return { skipped_no_outbox: true };   // before migration 0268
    return { ok: false };
  }
  let tried = 0, sent = 0, waiting = 0, gave_up = 0, dropped = 0;
  for (const row of r.json as OutboxRow[]) {
    const born = Date.parse(row.created_at);
    const age = Number.isFinite(born) ? now - born : 0;
    if (!row.payload || !(age < outboxGiveUpMs(row.kind))) { await giveUp(row, row.kind === 'sign_in' ? 'tried_an_hour' : 'tried_a_day'); gave_up++; continue; }
    // claim it: only if no other run moved it since the read
    const claim = await svc(`email_outbox?id=eq.${row.id}&status=eq.queued&tries=eq.${Number(row.tries) || 0}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ tries: (Number(row.tries) || 0) + 1, next_try_at: iso(now + OUTBOX_RETRY_MS) }),
    }).catch(() => null);
    if (!claim || !claim.ok || !Array.isArray(claim.json) || !claim.json.length) continue;
    const gate = await outboxDeps.gate(row.to_email).catch(() => ({ ok: true, reason: null }));
    if (!gate.ok) { await giveUp(row, 'do_not_email'); gave_up++; continue; }
    // sales item 237: an email about an invoice goes only while what it says is still true
    const about = row.about && typeof row.about === 'object' && /^[0-9a-f-]{36}$/i.test(String(row.about.invoice_id || '')) ? row.about : null;
    if (about) {
      const inv = await svc(`presence_invoices?id=eq.${about.invoice_id}&select=status,stripe_url,amount_cents,deleted_at,processing_since&limit=1`).catch(() => null);
      if (!inv || !inv.ok || !Array.isArray(inv.json)) { waiting++; continue; }   // couldn't look: it waits, claimed for another 15 minutes
      const still = outboxStillTrue(about, inv.json[0] || null);
      if (!still.ok) { await drop(row, still.why); dropped++; continue; }
    }
    tried++;
    const res = await outboxDeps.post(row.payload, outboxKey(row.id));
    if (tookIt(res)) { await finish(row.id, 'sent', null); await wentAgain({ ...row, to: row.to_email, about }); sent++; continue; }
    if (refusedForGood(res.status)) { await giveUp(row, 'refused', `${res.status} ${res.said}`); gave_up++; continue; }
    waiting++;
    await svc(`email_outbox?id=eq.${row.id}&status=eq.queued`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_error: short(`${res.status || 'no answer'}: ${res.said}`) }) }).catch(() => {});
  }
  await svc(`email_outbox?status=neq.queued&created_at=lt.${encodeURIComponent(iso(now - OUTBOX_KEEP_DAYS * 86_400_000))}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {});
  return { read: r.json.length, tried, sent, waiting, gave_up, dropped };
}
