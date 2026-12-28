// ── Builder list item 336 (Nov 22 review): a client is told, and gently reminded ──
// Waiting on a client's photos and words is where a web project stalls, and until now
// nothing emailed them about a to-do, a questionnaire, or an approval with no date: an
// approval was chased only when it had a due date (lib/approvals.ts). Now:
//   · one email when a to-do is put to the client, or a questionnaire is posted
//     (emailClientAsk, called from the routes that create or flag them), what was put to
//     them in a row in one email (builder item 678);
//   · a gentle reminder after 3 days and again after 7 while it is still open, for a
//     to-do, an unanswered questionnaire, and a pending approval with no due date
//     (runClientReminders, a step of the daily tick in routes/system.ts, signed as system);
//   · a switch per client in Settings › their portal (portal settings, reminders_off), for these
//     and for the reminders about an approval with a due date (builder item 1003).
// A shared file gets the "shared a file" email it already had (routes/project_delivery.ts)
// and no reminder: a file asks nothing of them.
// The decision is pure (clientReminderDue) and the once-only gate is the row's own
// last_reminded_at: a round takes the row before the send, with the previous value in the
// WHERE, and marks it only once the email went (lib/reminder_once.ts; builder item 697).
//
// ── Builder item 437 (Nov 29 review): counted from the day it was put to the client ──
// The first version counted from the day the row was made, so a studio to-do made weeks
// ago and flagged for the client today got "sent it about a week ago… the last reminder"
// the next morning, and the first run (Nov 23) sent 12 of those. Now:
//   · the database stamps asked_at whenever a to-do or questionnaire becomes something the
//     client is asked for (migration 0305's triggers), and the reminders count from it; an
//     approval is asked when it is made, so it counts from created_at;
//   · a reminder belongs to its window: none once 14 days have passed since the ask, so a
//     missed one is skipped, never caught up, and nothing old fires again;
//   · the email says the date it was sent ("sent it on November 22"), on the studio's day;
//   · reminders two and three are ordinary mail: an unsubscribe stops them (the first
//     "needs something from you" email still always arrives);
//   · one email per project per run, listing what waits (one client got five in a minute);
//   · the project's history says "Reminder sent" (a client_reminded event), and the to-do
//     or questionnaire on the studio's project page shows when the reminder went.
// Before migration 0305 the to-do and questionnaire reads 400 on asked_at and the sweep is
// a clean no-op for them.
import { svc } from './db.ts';
import { emailBridgedCustomer } from './service_bridge.ts';
import { holdStamp, readMark, settle, swapMark, type Once } from './reminder_once.ts';   // builder item 697
import { loadEmailBrand, EMAIL_BRAND_DEFAULT, emailPreheader } from './email_brand.ts';
import { normalizePortal } from './portal_settings.ts';
import { readReservedJsonOrThrow, RESERVED_NAMES } from './reserved_store.ts';
import { localClock, studioZone } from './studio_clock.ts';
import { rateCheck, rateGiveBack, storedBucket, windowFiledAt } from './ratelimit.ts';
import { theTrash } from './trash_quiet.ts';   // builder item 750

export type ClientAskKind = 'todo' | 'questionnaire' | 'approval';
export type ClientReminderKind = 'day3' | 'day7';
export const REMIND_DAYS: readonly [number, number] = [3, 7];
const DAY_MS = 86_400_000;
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const escHtml = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Whole days since an ISO stamp, or null when it isn't a date. Pure. */
export function daysSince(iso: unknown, nowIso: string): number | null {
  const t = Date.parse(String(iso || '')), n = Date.parse(nowIso);
  if (!Number.isFinite(t) || !Number.isFinite(n)) return null;
  return Math.floor((n - t) / DAY_MS);
}

/** Item 437: no reminder once this many days have passed since the ask. A missed reminder
 *  is skipped, never caught up, so switching reminders back on, or a tick that was down,
 *  never sends "the last reminder" about something from weeks ago. */
export const REMIND_UNTIL_DAYS = 14;

/** Which reminder an open ask is owed today, counted from `asked_at`, the moment it was put to
 *  the client (item 437): the 3-day one when none went for this ask yet, the 7-day one when
 *  only the 3-day one did (or none, and it is already a week old). Nothing before 3 days,
 *  nothing after the second reminder, nothing 14 days on, nothing for something answered,
 *  hidden or dated. A reminder from before `asked_at` was about an earlier time it was put to
 *  them, so it doesn't count. Pure. */
export function clientReminderDue(row: { asked_at: unknown; last_reminded_at?: unknown; open: boolean; client_visible?: unknown; due_date?: unknown }, nowIso: string): ClientReminderKind | null {
  if (!row.open || row.client_visible === false) return null;
  if (row.due_date) return null;   // a dated approval is the approval sweep's (day before, then daily)
  const age = daysSince(row.asked_at, nowIso);
  if (age === null || age < REMIND_DAYS[0] || age >= REMIND_UNTIL_DAYS) return null;
  const asked = Date.parse(String(row.asked_at));
  const last = row.last_reminded_at ? Date.parse(String(row.last_reminded_at)) : NaN;
  const sinceAsked = Number.isFinite(last) && last >= asked;
  if (age < REMIND_DAYS[1]) return sinceAsked ? null : 'day3';
  // a week or more: the second reminder, unless one already went in this second window
  if (sinceAsked && last >= asked + REMIND_DAYS[1] * DAY_MS) return null;
  return 'day7';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Item 437: the day it was put to the client, in words, on the studio's own day:
 *  "November 22", or "December 28, 2025" when that is not this year. '' for no date. Pure. */
export function askedOnWords(iso: unknown, tz: string | null | undefined, nowIso: string): string {
  const t = Date.parse(String(iso || '')), n = Date.parse(nowIso);
  if (!Number.isFinite(t) || !Number.isFinite(n)) return '';
  const day = localClock(tz || undefined, t).ymd, today = localClock(tz || undefined, n).ymd;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return '';
  return `${MONTHS[+m[2] - 1]} ${+m[3]}${m[1] !== today.slice(0, 4) ? `, ${m[1]}` : ''}`;
}

const WHAT: Record<ClientAskKind, [string, string]> = {
  todo: ['a to-do', 'it'],
  questionnaire: ['a few questions', 'them'],
  approval: ['something to approve', 'it'],
};

/** The first email, when the ask is put to the client. Pure. */
export function clientAskCopy(kind: ClientAskKind, title: string, studio = ''): { subject: string; html: string; preview: string } {
  const who = String(studio || '').trim() || 'Your studio';
  const name = (title || '').trim() || WHAT[kind][0];
  const verb = kind === 'questionnaire' ? 'Answer them' : kind === 'approval' ? 'Take a look' : 'Open it';
  const end = /[.?!…]$/.test(name) ? '' : '.';   // builder item 972: "Can we use your logo?" needs no full stop after it
  const subject = `${who} needs something from you: ${name}`;
  const lead = kind === 'todo'
    ? `${escHtml(who)} has a to-do for you: <strong>${escHtml(name)}</strong>${end}`
    : kind === 'questionnaire'
    ? `${escHtml(who)} has a few questions for you: <strong>${escHtml(name)}</strong>${end}`
    : `${escHtml(who)} would like your OK on <strong>${escHtml(name)}</strong>${end}`;
  return { subject, preview: `${verb} in your client portal when you have a minute.`, html: `${emailPreheader(`${verb} in your client portal when you have a minute.`)}<p>${lead}</p><p>${verb} in your client portal when you have a minute. There’s no rush.</p>` };
}

const STILL: Record<ClientAskKind, string> = {
  todo: 'is still waiting on you',
  questionnaire: 'is still waiting for your answers',
  approval: 'is still waiting for your OK',
};
const sentOn = (on: string) => (on ? ` on ${escHtml(on)}` : '');

/** The gentle reminder, after 3 and after 7 days, for one thing. `on` is the day it was put to
 *  the client in words (askedOnWords); the email says that date, never "about a week ago"
 *  (item 437). Pure. */
export function clientReminderCopy(kind: ClientAskKind, title: string, which: ClientReminderKind, studio = '', on = ''): { subject: string; html: string } {
  const who = String(studio || '').trim() || 'Your studio';
  const name = (title || '').trim() || WHAT[kind][0];
  const subject = `A reminder: ${name} is waiting for you`;
  const close = which === 'day7'
    ? `This is the last reminder we’ll send about it. If something is in the way, just reply to this email and tell ${escHtml(who)}.`
    : `Whenever you have a minute is fine. If you have a question, just reply to this email.`;
  return { subject, html: `${emailPreheader(`${name} ${STILL[kind]}.`)}<p><strong>${escHtml(name)}</strong> ${STILL[kind]}. ${escHtml(who)} sent it${sentOn(on)}.</p><p>${close}</p>` };
}

export interface ReminderItem { kind: ClientAskKind; title: string; which: ClientReminderKind; on: string }
/** Item 437: one email per project per run. One thing reads as clientReminderCopy; several are
 *  one list, each with the day it was sent, and the ones on their second reminder say it is the
 *  last. Pure. */
export function clientRemindersCopy(items: ReminderItem[], studio = ''): { subject: string; html: string } {
  if (items.length === 1) return clientReminderCopy(items[0].kind, items[0].title, items[0].which, studio, items[0].on);
  const who = String(studio || '').trim() || 'Your studio';
  const list = items.map((i) => {
    const name = (i.title || '').trim() || WHAT[i.kind][0];
    return `<li><strong>${escHtml(name)}</strong>, sent${sentOn(i.on)}.${i.which === 'day7' ? ' This is the last reminder about it.' : ''}</li>`;
  }).join('');
  const anyLast = items.some((i) => i.which === 'day7');
  const close = anyLast
    ? `If something is in the way, just reply to this email and tell ${escHtml(who)}.`
    : `Whenever you have a minute is fine. If you have a question, just reply to this email.`;
  const subject = `A reminder: ${items.length} things are waiting for you`;
  return { subject, html: `${emailPreheader(`${items.length} things from ${who} are still waiting on you.`)}<p>${escHtml(who)} is waiting on you for ${items.length} things:</p><ul>${list}</ul><p>${close}</p>` };
}

/** Builder item 678: several things put to a client in a row, in one email. One alone reads as clientAskCopy. Pure. */
export function clientAsksCopy(items: Array<{ kind: ClientAskKind; title: string }>, studio = ''): { subject: string; html: string; preview: string } {
  if (items.length === 1) return clientAskCopy(items[0].kind, items[0].title, studio);
  const who = String(studio || '').trim() || 'Your studio';
  const list = items.map((i) => `<li><strong>${escHtml((i.title || '').trim() || WHAT[i.kind][0])}</strong>${i.kind === 'questionnaire' ? ', a few questions' : ''}</li>`).join('');
  const preview = 'Open them in your client portal when you have a minute.';
  return { subject: `${who} needs ${items.length} things from you`, preview, html: `${emailPreheader(preview)}<p>${escHtml(who)} needs ${items.length} things from you:</p><ul>${list}</ul><p>${preview} There’s no rush.</p>` };
}

// ── the first email: called by the routes that put something to the client ──
// One per project every ten minutes: a studio adding five to-dos in a row sends one email. Builder item 678 (F247):
// that was remembered inside one copy of the server, and only once an email had gone, so five in a row could send
// five; and one that was held back was in no email until the 3-day reminder. Now:
//   1. each ask is noted on its own row as owed an email (OWED), and the note comes off once an email told them of it;
//   2. the turn is taken in the database, before the send, so every copy of the server sees it;
//   3. what is owed goes in one email: with the next ask that gets a turn, or within the hour (runHeldAsks).
/** What stands in a row's `last_reminded_at` until then. Nobody was reminded in 1970, so whatever reads that mark
 *  takes it for what it is: no reminder yet. No column was added for it. */
const OWED = '1970-01-01T00:00:00+00:00', IS_OWED = `last_reminded_at=eq.${encodeURIComponent(OWED)}`;
const ASK_EVERY_S = 600;
type Asked = 'todo' | 'questionnaire';
/** What is still asked of the client, by kind: neither done nor taken back since. */
const STILL_ASKED: Record<Asked, string> = {
  todo: 'presence_tasks?status=in.(todo,in_progress,blocked)&client_visible=is.true&client_action_required=is.true&deleted_at=is.null',
  questionnaire: 'presence_surveys?status=eq.active&client_visible=is.true&deleted_at=is.null',
};
const KINDS: Asked[] = ['todo', 'questionnaire'];
const mark = (path: string, value: string | null) => svc(path, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_reminded_at: value }) });

/** Something was put to the client: tell them now if this project has its turn, else soon. True only when an email
 *  that names it has gone. Best-effort; never throws. */
export async function emailClientAsk(agencySiteId: string, projectId: string, kind: Asked, rowId: string): Promise<boolean> {
  try {
    if (!projectId || !rowId) return false;
    const table = STILL_ASKED[kind].split('?')[0];
    // sales item 480: this note is all that puts it in a first email, so one that didn't save is written once more
    const owe = () => mark(`${table}?id=eq.${rowId}&project_id=eq.${projectId}&site_id=eq.${agencySiteId}`, OWED).then((r) => r.ok, () => false);
    if (!(await owe()) && !(await owe())) return false;
    return (await sendOwed(agencySiteId, projectId)).told.includes(rowId);
  } catch { return false; }
}

/** One email with everything on this project that no email has told the client of. `told`: what it named. `failed`: it is
 *  still owed for a reason that passes, so the hourly run says so and comes back. `stop`: the sending service takes nothing now. */
async function sendOwed(agencySiteId: string, projectId: string): Promise<{ told: string[]; failed: boolean; stop: boolean }> {
  const nothing = (failed = false, stop = false) => ({ told: [], failed, stop });
  const settled = async (kind: Asked, ids?: string[]) => (ids && !ids.length) || (await mark(`${STILL_ASKED[kind].split('?')[0]}?project_id=eq.${projectId}&site_id=eq.${agencySiteId}&${IS_OWED}${ids ? `&id=in.(${ids.join(',')})` : ''}`, null)).ok;
  // their emails are switched off: nothing now, and nothing about it later. Whether they are can't be read: it waits
  const off = await remindersOff(agencySiteId, projectId);
  if (off) for (const kind of KINDS) await settled(kind);
  if (off !== false) return nothing(off === null);
  const bucket = `client_ask:${projectId}`, at = Date.now(), turn = await rateCheck(bucket, 1, ASK_EVERY_S);
  if (turn !== 'ok') return nothing(turn === 'down');
  const wait = async (failed = false, stop = false) => { await rateGiveBack(bucket, ASK_EVERY_S, at); return nothing(failed, stop); };
  // the ten minutes before count too, or a burst across the limiter's own mark would be two emails
  const before = windowFiledAt(ASK_EVERY_S, Date.now() - ASK_EVERY_S * 1000);
  const last = await svc(`rate_limit_state?bucket_key=eq.${encodeURIComponent(storedBucket(bucket, before))}&window_start=eq.${encodeURIComponent(before)}&select=count&limit=1`).catch(() => null);
  if (!last?.ok || rows(last).length) return await wait(!last?.ok);
  // read once the turn is ours, so whatever another copy just sent is no longer in it
  const read = await Promise.all(KINDS.map((kind) => svc(`${STILL_ASKED[kind]}&project_id=eq.${projectId}&site_id=eq.${agencySiteId}&${IS_OWED}&select=id,title,asked_at&order=asked_at.asc,id.asc&limit=25`).catch(() => null)));
  if (read.some((r) => !r?.ok)) return await wait(true);
  const [todos, asked] = read.map((r) => rows(r!) as Array<{ id: string; title?: string; asked_at?: string }>);
  const ids = asked.map((s) => s.id), answers = ids.length ? await svc(`presence_survey_responses?survey_id=in.(${ids.join(',')})&status=eq.submitted&deleted_at=is.null&select=survey_id&limit=1000`).catch(() => null) : { ok: true, json: [] };
  if (!answers?.ok) return await wait(true);
  const answered = new Set(rows(answers).map((r) => String(r.survey_id)));
  await settled('questionnaire', ids.filter((id) => answered.has(id)));
  const tell = [...todos.map((r) => ({ ...r, kind: 'todo' as Asked })), ...asked.filter((r) => !answered.has(r.id)).map((r) => ({ ...r, kind: 'questionnaire' as Asked }))]
    .sort((a, b) => String(a.asked_at || '').localeCompare(String(b.asked_at || '')));
  if (!tell.length) return await wait();
  // its key is made of what it names, so the same email tried again (its answer was lost, or a write after it failed) is never a second one
  const code = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tell.map((r) => `${r.id}${r.asked_at}`).sort().join())))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  const copy = clientAsksCopy(tell.map((r) => ({ kind: r.kind, title: r.title || '' })), await studioName(agencySiteId));
  const once: Once = { key: `ask-${projectId}-${code}`, again: false };
  await emailBridgedCustomer(agencySiteId, projectId, copy.subject, copy.html, { once });
  if (once.came === 'unsure') return nothing(true, true);   // it may have gone, so the turn stays taken
  if (once.came !== 'sent' && once.came !== 'nobody') return await wait(true, once.came === 'not_now');
  let kept = true;
  for (const kind of KINDS) kept = (await settled(kind, tell.filter((r) => r.kind === kind).map((r) => r.id)).catch(() => false)) && kept;
  if (once.came === 'nobody') return await wait(!kept);   // there is no address for them: nothing to try again
  return { told: tell.map((r) => r.id), failed: !kept, stop: false };
}

/** The hourly part (commerce/lifecycle.ts runApprovalReminders): what waited for its turn, or didn't go, on projects still
 *  active and shown to the client. After three days the first reminder tells them instead. Answers how many tries failed. */
export async function runHeldAsks(limit = 25, nowMs = Date.now()): Promise<number> {
  const since = encodeURIComponent(new Date(nowMs - REMIND_DAYS[0] * DAY_MS).toISOString());
  const held = await Promise.all(KINDS.map((kind) => svc(`${STILL_ASKED[kind]}&project_id=not.is.null&${IS_OWED}&asked_at=gt.${since}&select=site_id,project_id&order=asked_at.asc,id.asc&limit=500`)));
  if (held.some((r) => !r.ok)) return 1;
  const studio = new Map(held.flatMap((r) => rows(r)).map((r) => [String(r.project_id), String(r.site_id)]));
  if (!studio.size) return 0;
  const trash = await theTrash();
  if (!trash) return 1;   // builder item 750: a client in the Trash gets nothing. Left out before the hundred, so they hold nobody else's place; what they're owed waits for their return
  const open = await remindableProjects([...studio].filter(([id, by]) => !trash.projects.has(id) && !trash.sites.has(by)).map(([id]) => id).slice(0, 100));
  if (!open) return 1;
  let failures = 0;
  for (const id of [...open].slice(0, limit)) {
    const went = await sendOwed(studio.get(id) || '', id).catch(() => ({ failed: true, stop: false }));
    if (went.failed) failures++;
    if (went.stop) break;   // the sending service isn't answering, or takes no more for now: the rest wait for the next run
  }
  return failures;
}

async function studioName(siteId: string): Promise<string> {
  try { const b = await loadEmailBrand(siteId); return b.name === EMAIL_BRAND_DEFAULT.name ? '' : b.name; } catch { return ''; }
}
// ── What is asked before any reminder goes to a client. Every job that reminds one asks these two, this file's and the hourly
// one about approvals with a due date (commerce/lifecycle.ts runApprovalReminders), which asked neither (builder item 1003).
/** Of these projects, the ones whose client may be reminded (builder 709, review 05 #9): active, shown to them and still
 *  there. One that is on hold, complete, archived or hidden gets no nag, and its email's button would open "That project
 *  isn't here". null: that couldn't be read, so nothing goes this run (never a guess). */
export async function remindableProjects(ids: Array<string | null | undefined>): Promise<Set<string> | null> {
  const want = [...new Set(ids.map((x) => String(x || '')).filter(Boolean))], live = new Set<string>();
  for (let i = 0; i < want.length; i += 100) {
    const q = await svc(`presence_projects?id=in.(${want.slice(i, i + 100).join(',')})&status=eq.active&client_visible=is.true&deleted_at=is.null&select=id`).catch(() => null);
    if (!q || !q.ok) return null;
    for (const r of rows(q)) live.add(String(r.id));
  }
  return live;
}
/** The studio turned reminders off for this client (Settings › their portal). 'left': their last day has passed and
 *  their portal takes no answer any more, or has closed since (builder item 1084). null: that couldn't be read.
 *  It counted as "on" (item 697), so a client whose reminders are off got one that day. */
export async function remindersOff(agencySiteId: string, projectId: string): Promise<boolean | 'left' | null> {
  try {
    const linkQ = await svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${agencySiteId}&status=eq.active&select=customer_site_id,customer_client_id&limit=1`);
    if (!linkQ.ok) return null;
    const clientSite = String(rows(linkQ)[0]?.customer_site_id || '').toLowerCase();
    if (!clientSite) return false;
    // asked for with the first client there is to remind: a run with none doesn't load it. It can't load: null, tried again
    const { phase } = await (await import('./portal_closing.ts')).portalPhaseFor({ id: clientSite, client_id: rows(linkQ)[0].customer_client_id });
    if (phase.state !== 'open') return phase.state === 'unknown' ? null : 'left';
    return normalizePortal(await readReservedJsonOrThrow(agencySiteId, RESERVED_NAMES.portalSettings)).reminders_off.includes(clientSite);
  } catch { return null; }
}

// ── the sweep ──
interface AskRow { id: string; site_id: string; project_id: string | null; title?: string; asked_at?: string | null; created_at: string; last_reminded_at: string | null; status?: string; client_visible?: boolean; due_date?: string | null }
/** `from`: an earlier round took it then and never finished, so its email is tried again as it was (item 697). */
interface Due { kind: ClientAskKind; row: AskRow; which: ClientReminderKind; asked: string; from: number | null }

/** One daily step: to-dos, questionnaires and undated approvals still open 3 and 7 days after
 *  they were put to the client (asked_at; an approval's created_at), never 14 days on. Reads
 *  exclude rows reminded in the last 3 days so a full window never starves the rest. One email
 *  per project, as ordinary mail an unsubscribe stops, and a "Reminder sent" line on the project.
 *  Item 697: a row is marked only once its email went. One that didn't go is in `failures`, so the
 *  15-minute job tries this step again at its next run, not the next day. */
export async function runClientReminders(limit = 50, nowIso = new Date().toISOString()): Promise<{ reminded: number; skipped_off: number; skipped_no_email: number; emails: number; failures: number }> {
  const nowMs = Date.parse(nowIso);
  const before = new Date(nowMs - REMIND_DAYS[0] * DAY_MS).toISOString();
  const from = new Date(nowMs - REMIND_UNTIL_DAYS * DAY_MS).toISOString();
  const quiet = `or=(last_reminded_at.is.null,last_reminded_at.lt.${encodeURIComponent(before)})`;
  const window = (col: string) => `${col}=lte.${encodeURIComponent(before)}&${col}=gt.${encodeURIComponent(from)}`;
  const out = { reminded: 0, skipped_off: 0, skipped_no_email: 0, emails: 0, failures: 0 };
  const reads: Array<[ClientAskKind, string]> = [
    ['todo', `presence_tasks?project_id=not.is.null&status=in.(todo,in_progress,blocked)&client_visible=is.true&client_action_required=is.true&deleted_at=is.null&${window('asked_at')}&${quiet}&select=id,site_id,project_id,title,asked_at,created_at,last_reminded_at,status,client_visible&order=asked_at.asc,id.asc`],
    ['questionnaire', `presence_surveys?project_id=not.is.null&status=eq.active&client_visible=is.true&deleted_at=is.null&${window('asked_at')}&${quiet}&select=id,site_id,project_id,title,asked_at,created_at,last_reminded_at,status,client_visible&order=asked_at.asc,id.asc`],
    ['approval', `presence_approvals?project_id=not.is.null&status=eq.pending&client_visible=is.true&deleted_at=is.null&due_date=is.null&${window('created_at')}&${quiet}&select=id,site_id,project_id,title,created_at,last_reminded_at,status,client_visible,due_date&order=created_at.asc,id.asc`],
  ];
  const table: Record<ClientAskKind, string> = { todo: 'presence_tasks', questionnaire: 'presence_surveys', approval: 'presence_approvals' };
  const rowAt = (d: Due) => `${table[d.kind]}?id=eq.${d.row.id}&site_id=eq.${d.row.site_id}`;
  const due: Due[] = [];
  // Sales item 351 (review L05 #15e): each kind a page at a time, and only rows with a project (one without can
  // never be sent). It read the 50 oldest of each, and rows that can never go (no project, a client with reminders
  // off) took those places every day for 11 days, so newer ones waited behind them.
  for (const [kind, path] of reads) {
    let list: AskRow[] = [];
    let none = false;
    for (let page = 0; page < 5; page++) {
      const q = await svc(`${path}&limit=200&offset=${page * 200}`).catch(() => ({ ok: false, status: 0, json: null }));
      if (!q.ok && q.status !== 400 && q.status !== 404) out.failures++;   // sales item 457: tried again in 15 minutes, not tomorrow
      if (!q.ok) { none = page === 0; break; }   // pre-0305 (no asked_at on the table yet): a clean no-op for that kind
      const got = rows(q) as AskRow[];
      list.push(...got);
      if (got.length < 200) break;
      if (page === 4) console.error(`[client-reminders] 1,000 ${kind} rows in one read: the rest wait for a later run`);   // PR 712 review S4
    }
    if (none) continue;
    if (kind === 'questionnaire' && list.length) {
      // answered questionnaires are done, whatever their status says (asked 100 at a time)
      // PR 712 review M4: a read that fails, or comes back full, drops questionnaires this run (it read as "none answered")
      const done = new Set<string>();
      let readOk = true;
      for (let i = 0; i < list.length && readOk; i += 100) {
        const ids = list.slice(i, i + 100).map((s) => s.id).join(',');
        const r = await svc(`presence_survey_responses?survey_id=in.(${ids})&status=eq.submitted&deleted_at=is.null&select=survey_id&limit=1000`).catch(() => null);
        if (!r || !r.ok || !Array.isArray(r.json) || r.json.length >= 1000) { readOk = false; break; }
        for (const x of r.json as Array<{ survey_id?: unknown }>) done.add(String(x.survey_id));
      }
      list = readOk ? list.filter((s) => !done.has(String(s.id))) : [];
    }
    for (const a of list) {
      // an approval is put to the client when it is made; a to-do or questionnaire has its own stamp
      const asked = String(kind === 'approval' ? a.created_at : (a.asked_at || ''));
      if (!asked || !a.project_id) continue;
      const mark = readMark(a.last_reminded_at, nowMs, Date.parse(asked));
      if (mark.busy) continue;   // another round is sending it at this moment
      const which = clientReminderDue({ asked_at: asked, last_reminded_at: mark.last, open: true, client_visible: a.client_visible, due_date: a.due_date }, mark.from === null ? nowIso : new Date(mark.from).toISOString());
      if (which) due.push({ kind, row: a, which, asked, from: mark.from });
    }
  }
  // item 697: a project with an email an earlier round never finished comes after the others, so one that never gets an answer holds up nobody else's
  const late = new Set(due.filter((d) => d.from !== null).map((d) => d.row.project_id));
  due.sort((a, b) => Number(late.has(a.row.project_id)) - Number(late.has(b.row.project_id)));
  // one email per project: what waits on that client, in the order it was asked
  const byProject = new Map<string, Due[]>();
  for (const d of due) { const k = `${d.row.site_id}|${d.row.project_id}`; const g = byProject.get(k) || []; g.push(d); byProject.set(k, g); }
  const live = await remindableProjects(due.map((d) => d.row.project_id));
  if (!live) { out.failures++; return out; }   // builder item 1003: said, so the 15-minute job tries again today
  const zones = new Map<string, string>();
  const trash = await theTrash();
  if (!trash) { out.failures++; return out; }   // builder item 750: nothing goes to a client in the Trash, nor to anyone while the Trash can't be read; said, as above
  for (const group of byProject.values()) {
    if (out.reminded >= limit) break;
    const { site_id: siteId, project_id: projectId } = group[0].row;
    if (!projectId || trash.projects.has(String(projectId)) || trash.sites.has(String(siteId))) continue;
    if (!live.has(String(projectId))) continue;
    const off = await remindersOff(siteId, projectId);
    if (off === null) { out.failures++; continue; }
    if (off) { out.skipped_off += group.length; continue; }
    // an unfinished email goes again just as it was; what else waits on them goes in a later round (one email per project a round)
    const from = group.reduce<number | null>((n, d) => (d.from !== null && (n === null || d.from < n) ? d.from : n), null);
    const at = from ?? nowMs;
    // what the words need is read before a row is taken: a read that fails leaves every row as it was
    if (!zones.has(siteId)) { const z = await studioZone(siteId).catch(() => null); if (z === null) { out.failures++; continue; } zones.set(siteId, z); }
    const tz = zones.get(siteId) || '', studio = await studioName(siteId);
    const taken: Array<Due & { hold: string; was: string | null }> = [];
    for (const d of group.filter((x) => x.from === from).sort((a, b) => a.asked.localeCompare(b.asked) || a.row.id.localeCompare(b.row.id))) {
      if (out.reminded + taken.length >= limit) break;
      if (from !== null) { taken.push({ ...d, hold: String(d.row.last_reminded_at), was: null }); continue; }
      const got = await swapMark(rowAt(d), d.row.last_reminded_at, holdStamp(at));
      if (got === 'done') taken.push({ ...d, hold: holdStamp(at), was: d.row.last_reminded_at });
      if (got === 'failed') out.failures++;
      if (!taken.length) break;   // two rounds take a project's rows in the same order: whoever has the first has the project
    }
    if (!taken.length) continue;
    const copy = clientRemindersCopy(taken.map((d) => ({ kind: d.kind, title: d.row.title || '', which: d.which, on: askedOnWords(d.asked, tz, new Date(at).toISOString()) })), studio);
    // reminders two and three are ordinary mail: an unsubscribe stops them (item 437)
    const one = taken.length === 1 && taken[0].kind === 'approval' ? { approval: taken[0].row.id } : {};
    const once: Once = { key: `remind-${projectId}-${at}`, again: from !== null };
    await emailBridgedCustomer(siteId, projectId, copy.subject, copy.html, { ...one, optional: true, once });
    const end = await settle(taken.map((d) => ({ path: rowAt(d), hold: d.hold, was: d.was })), once, nowIso);
    out.failures += end.failures;
    if (once.came === 'sent') {
      out.reminded += taken.length; out.emails++;
      const marked = taken.filter((_, i) => end.marked[i]);
      if (marked.length) await noteReminderSent(siteId, projectId, marked, nowIso);
    } else if (once.came === 'nobody') out.skipped_no_email += taken.length;
    else if (once.came === 'unsure') break;   // the sending service isn't answering: ten seconds a round, not ten for every client
  }
  return out;
}

/** Item 437: "Reminder sent" on the project, for the studio (never shown to the client).
 *  Best-effort: before 0305 the kind is refused and nothing else changes. */
async function noteReminderSent(siteId: string, projectId: string, claimed: Due[], nowIso: string): Promise<void> {
  await svc('presence_project_events', { method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ project_id: projectId, site_id: siteId, kind: 'client_reminded', actor: 'system', actor_kind: 'system', client_visible: false,
      detail: { at: nowIso, items: claimed.slice(0, 10).map((d) => ({ kind: d.kind, id: d.row.id, title: String(d.row.title || '').slice(0, 200), which: d.which })) } }) }).catch(() => {});
}
