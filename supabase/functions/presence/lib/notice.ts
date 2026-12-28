// ── Website-attention notices — ONE model, reused (P2-F G3) ──────────────────
// The workspace already has a single notice model: presence_plan_notices, keyed
// unique (client_id, kind, period), rendered by the calm notice card + counted
// by the bell. This helper is the one way to raise a website-attention item
// (publish failed, connection expired, …) onto that SAME model — so there is no
// second notification system. Idempotent by the unique key: the `period` is the
// dedupe scope (use a stable id like `pub:<id>` for once-per-event, or a month
// bucket for once-per-month). Best-effort; never throws.
import { svc } from './db.ts';
// the ONE filter-grammar rule (pure, no imports of its own — no cycle)
import { filterSafe } from './inbound_email.ts';
import { cutAtWord } from './cut_words.ts';   // sales item 482

export interface NoticeInput {
  siteId: string;
  clientId: string;
  kind: string;      // e.g. 'publish_failed' | 'connection_expired' | 'website_enquiry'
  period: string;    // dedupe scope: a stable event id or a 'YYYY-MM' bucket
  headline: string;
  body: string;
  /** 'active' (default) = a real needs-you ROW on the bell / Today / Inbox.
   *  'dismissed' = a SILENT LEDGER row: it still occupies the unique
   *  (client_id, kind, period) key — so `created` is still the exact send-once /
   *  throttle gate — but it never renders and never pushes. The codebase's
   *  existing idiom for "this is a record that something was sent, not a thing
   *  asking for you" (see runBookingReminders). */
  status?: 'active' | 'dismissed';
  /** Should a NEW row also buzz the owner's device?
   *
   *  Defaults to `status === 'active'`, which is right for almost everything —
   *  but it is a DEFAULT, never a derivation. "Is a row drawn?" and "must the
   *  owner be reached?" are different questions, and conflating them silently
   *  killed the four client_* pushes the moment those kinds became silent-ledger
   *  rows: "a client just messaged you" is the most time-sensitive notification
   *  in the product, and it stopped firing with nothing to show for it.
   *  notifyStudioOfClientAction now passes `push: true` explicitly, so those four
   *  reach the device while staying out of the list; the sales doc reminder
   *  (`status: 'dismissed'`, no push) stays silent, which is what it should be.
   *  Only ever fires on FIRST creation — a re-raise never re-pushes. */
  push?: boolean;
}

/** The three honest outcomes of a raise. Most callers only need the boolean
 *  (`raiseNotice` below) — but the invoice-paid echo has to tell its caller the
 *  difference between "the operator was told just now" ('created'), "the
 *  operator was already told" ('exists' — a retry, nothing more to do) and "the
 *  operator was NOT told" ('failed' — the insert broke, so the caller must fall
 *  back to its own floor rather than treat a hollow 200 as delivery). */
export type RaiseOutcome = 'created' | 'exists' | 'failed';

/** Buzz the owner's device about a notice. Best-effort, never awaited. */
function pushNotice(n: NoticeInput): void {
  // builder item 488: a notice on a studio's client's site is the studio's (site down, a domain to
  // renew, email to set up), linking to a studio page; it never goes to the client's phone, whose
  // taps are the portal's own (lib/service_bridge.ts pushAccount)
  (async () => {
    const { pushConfigured } = await import('./webpush.ts');
    if (!pushConfigured()) return;   // no keys, no pushes: nothing to read either
    const { isClientSite } = await import('./sender.ts');
    if ((await isClientSite(n.siteId)) !== false) return;   // a client's, or it can't be told (item 770): nothing goes to what may be a client's phone
    const { pushToSite } = await import('../routes/push.ts');
    [n] = await (await import('./notice_deal.ts')).withDeals(n.siteId, [n]);   // sales item 482: the tap opens the deal too
    const href = (await import('../routes/workspace.ts')).noticeHrefFor(n);
    await pushToSite(n.siteId, { title: cutAtWord(n.headline, 80), body: cutAtWord(n.body, 140), url: href, tag: `notice:${n.kind}` });
  })().catch(() => { /* push is best-effort */ });
}

type Answer = Awaited<ReturnType<typeof svc>> | null;
/** Did the database answer at all? A timeout, a dropped connection or a 5xx may have done the work and only lost the answer. Pure. */
const answered = (r: Answer): r is NonNullable<Answer> => !!r && r.status < 500;
/** Whose row holds a notice's key: its id, '' for nobody, null when it can't be read. The headers keep it out of a run's shared reads (lib/db.ts). */
async function holderOf(n: NoticeInput): Promise<string | null> {
  const r = await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(n.clientId)}&kind=eq.${encodeURIComponent(n.kind)}&period=eq.${encodeURIComponent(n.period)}&select=id&limit=1`, { headers: { Prefer: 'return=representation' } }).catch(() => null);
  return r?.ok && Array.isArray(r.json) ? String((r.json as Array<{ id?: unknown }>)[0]?.id || '') : null;
}

/** Raise (or no-op if already present for this client/kind/period) a notice.
 *  'created' only when a NEW row was inserted — the exact send-once gate.
 *
 *  Sales item 478: a row that was saved while the database's answer got lost counted as 'failed', so its reminder didn't
 *  go; the next run found the row, took it for one that had gone, and the customer never heard. The row carries an id of
 *  its own now. When the write isn't answered we look who holds the key: our id means it is there and it is ours. */
export async function raiseNoticeDetailed(n: NoticeInput): Promise<RaiseOutcome> {
  try {
    const status = n.status === 'dismissed' ? 'dismissed' : 'active';
    const id = crypto.randomUUID(), till = Date.now() + 12_000;   // a database that hangs isn't waited for four times over
    const write = (): Promise<Answer> => svc('presence_plan_notices?on_conflict=client_id,kind,period', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({
        id, site_id: n.siteId, client_id: n.clientId, kind: n.kind, period: n.period,
        headline: cutAtWord(n.headline, 200), body: n.body.slice(0, 1000), status,
      }),
    }).catch(() => null);
    let ins = await write(), holder: string | null = null;
    if (!answered(ins)) {
      holder = await holderOf(n);
      if (!holder && Date.now() < till) {   // not there, or nobody can say: written once more, on the same key
        ins = await write();
        holder = answered(ins) && ins.json?.length ? id : answered(ins) && !ins.ok ? '' : await holderOf(n);
        if (holder === null) ins = null;   // somebody's row may be there, and nobody can say whose
      }
    }
    if (!holder && (!ins?.ok || !Array.isArray(ins.json))) {
      // a 4xx/5xx (e.g. a kind the CHECK doesn't know yet — migration pending) is
      // a FAILURE, not a duplicate: the operator was not told.
      console.error(`[notice] failed to raise ${n.kind} for ${n.clientId}: status ${ins?.status ?? 'none, no answer'} (non-fatal)`);
      return 'failed';
    }
    const created = holder ? holder === id : ins!.json.length > 0;
    // A NEW notice also pushes to the owner's device (best-effort, gated on VAPID
    // keys). Only on first creation so a re-raise never re-pushes. WHETHER to
    // push is its own explicit decision — `status` only defaults it (see the
    // `push` field above); a silent-ledger row that genuinely is urgent can and
    // must still reach the device.
    const wantsPush = n.push === undefined ? status === 'active' : n.push === true;
    if (created && wantsPush) pushNotice(n);
    return created ? 'created' : 'exists';
  } catch (e) {
    console.error(`[notice] failed to raise ${n.kind} for ${n.clientId}: ${String((e as Error)?.message || e)} (non-fatal)`);
    return 'failed';
  }
}

/** Boolean view of raiseNoticeDetailed — true only for a NEW row, so callers
 *  can send an email or bump a counter exactly once. (The codebase leans on
 *  this boolean everywhere; only callers that must distinguish a retry from a
 *  failure use the detailed form.) */
export async function raiseNotice(n: NoticeInput): Promise<boolean> {
  return (await raiseNoticeDetailed(n)) === 'created';
}

/** Take a once-only mark off, for an email that surely didn't go, so a later run may send it. False when the mark may still be
 *  there: then nothing tries that email again, and whoever says so must not promise it (sales item 478). */
export async function unclaim(clientId: string, kind: string, period: string): Promise<boolean> {
  const off = (): Promise<Answer> => svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.${encodeURIComponent(kind)}&period=eq.${encodeURIComponent(period)}`, { method: 'DELETE' }).catch(() => null);
  return !!(await off())?.ok || !!(await off())?.ok;
}

/** Asked once more when nobody answered (sales item 458): a line whose reason has gone would stand on Home for good. Not of a
 *  database that only hangs. */
async function takeDown(scope: string): Promise<void> {
  const off = (): Promise<Answer> => svc(`presence_plan_notices?${scope}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => null), since = Date.now();
  if (!(await off())?.ok && Date.now() - since < 5_000) await off();
}
/** Clear an active notice of a kind for a client (e.g. once a publish recovers).
 *  Optional `period` narrows to one event. Best-effort. */
export async function clearNotice(clientId: string, kind: string, period?: string): Promise<void> {
  const scope = `client_id=eq.${encodeURIComponent(clientId)}&kind=eq.${encodeURIComponent(kind)}&status=eq.active${period ? `&period=eq.${encodeURIComponent(period)}` : ''}`;
  await takeDown(scope);
}

/** A publish that worked settles the lines of those that didn't, but not a waiting post's (`post-on:`, lib/post_settle.ts):
 *  that post is still not on the site. Its line comes down when it is, or when its owner has other plans (builder item 701). */
export async function clearPublishFailed(clientId: string): Promise<void> {
  await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.publish_failed&status=eq.active&period=not.like.${encodeURIComponent('post-on:')}*`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => {});
}

/** Clear every active notice of a kind whose `period` starts with `prefix`.
 *
 *  Needed once a dedupe key carries a rolling bucket: support-aging now re-nudges
 *  weekly as `support:<id>:w<n>`, so "this request is handled" can no longer be
 *  said with a single exact period — last week's row and this week's row are both
 *  active and both must go.
 *
 *  ── WHY THE GUARD ───────────────────────────────────────────────────────────
 *  This is the one helper in the file that builds a PATTERN rather than an exact
 *  match, and a pattern that widens is a silent mass-dismiss. Two ways that
 *  happens, both invisible at the call site:
 *    · `encodeURIComponent` leaves `_ * ! ~ ' ( ) - .` alone, and PostgREST's
 *      `like` reads BOTH `*` and `_` as wildcards — so a prefix carrying either
 *      quietly matches rows it was never meant to.
 *    · `,` `(` `)` `"` `\` are PostgREST FILTER GRAMMAR — they don't widen the
 *      pattern, they break out of the value.
 *  Today's single caller passes a twice-gated UUID, so neither can happen; that
 *  is a property of the CALLER, not of this function, and the next caller will
 *  not know it. So the guard lives here: filter grammar (and an empty prefix,
 *  which would clear every row of the kind) is REFUSED outright rather than
 *  quietly widened, using the same `filterSafe` rule the inbound-email reads use;
 *  `_` and `%` in the literal part are escaped for LIKE. The trailing `*` is
 *  appended OUTSIDE the encoding, so it is the ONLY wildcard that can ever reach
 *  PostgREST. Best-effort, exactly like clearNotice. */
const likeLiteral = (s: string): string => s.replace(/[\\%_]/g, '\\$&');
export async function clearNoticePrefix(clientId: string, kind: string, prefix: string, keep = ''): Promise<void> {
  const safe = filterSafe(prefix);
  if (safe === null) {
    // Refuse, loudly, rather than clear more than we were asked to.
    console.error(`[notice] refusing clearNoticePrefix for ${kind}: unsafe period prefix ${JSON.stringify(prefix)}`);
    return;
  }
  const scope = `client_id=eq.${encodeURIComponent(clientId)}&kind=eq.${encodeURIComponent(kind)}&status=eq.active&period=like.${encodeURIComponent(likeLiteral(safe))}*${keep ? `&period=neq.${encodeURIComponent(keep)}` : ''}`;   // `keep`: the one line that stays
  await takeDown(scope);
}

// ═══ RECURRENCE-SAFE PERIODS (the once-per-lifetime trap, closed) ════════════
// clearNotice only ever PATCHes status='dismissed' — the row SURVIVES and keeps
// holding the unique (client_id, kind, period) key forever. So any notice whose
// period is a static per-entity constant AND which has a clear/teardown path is
// ONCE-PER-LIFETIME: the second outage, the second token expiry, the second
// stall of the same deal were all permanently silent. The fix is the idiom
// supportAgingPeriod (lib/intake.ts) established: the period carries a TIME
// BUCKET after a stable `<scope>:<id>:` prefix, so a recurring condition can
// speak again in a later bucket, while the teardown clears every bucket at once
// with clearNoticePrefix — plus the pre-bucket legacy exact key, which the
// trailing colon deliberately excludes from the LIKE (see
// supportAgingLegacyPeriod for why that colon is load-bearing).
//
// These helpers are PURE (no I/O, no clock of their own) and are the ONE place
// each period's shape lives — the raise site and the clear site both import
// them, so the two can never drift apart again. The invariant test
// (tests/presence/notice_recurrence_test.mjs) walks every raiseNotice call site
// and fails any cleared kind whose period is neither bucketed nor an explicitly
// justified per-event id.

/** 7-day bucket — floor(now / 7d), the exact arithmetic supportAgingPeriod
 *  uses: deterministic, clock-free in tests, timezone-independent, and exactly
 *  7 days wide. A non-finite clock degrades to bucket 0 (never NaN in a key). */
export const NOTICE_WEEK_MS = 7 * 86400_000;
export function noticeWeekBucket(nowMs: number): string {
  return `w${Number.isFinite(nowMs) ? Math.floor(nowMs / NOTICE_WEEK_MS) : 0}`;
}

/** UTC-day bucket — for conditions where "again the next day" must re-alert
 *  (an outage) but flapping within a day must not storm. */
export function noticeDayBucket(nowMs: number): string {
  return Number.isFinite(nowMs) ? new Date(nowMs).toISOString().slice(0, 10) : 'd0';
}

// ── site_down (monitor/heartbeat.ts) — outage-scoped, at most one page/day ───
export function siteDownPeriodPrefix(siteId: string): string { return `site:${siteId}:`; }
export function siteDownPeriod(siteId: string, nowMs: number): string {
  return `${siteDownPeriodPrefix(siteId)}${noticeDayBucket(nowMs)}`;
}
/** The pre-bucket shape (`site:<id>`, no trailing colon) — rows raised before
 *  the bucket deployed. Recovery clears BOTH shapes, or an old outage's row
 *  stays "Your website didn't respond" forever. */
export function siteDownLegacyPeriod(siteId: string): string { return `site:${siteId}`; }

// ── connection_expired (connected/store.ts) — weekly while degraded ──────────
export function connExpiredPeriodPrefix(providerKey: string): string { return `conn:${providerKey}:`; }
export function connExpiredPeriod(providerKey: string, nowMs: number): string {
  return `${connExpiredPeriodPrefix(providerKey)}${noticeWeekBucket(nowMs)}`;
}
export function connExpiredLegacyPeriod(providerKey: string): string { return `conn:${providerKey}`; }

// ── deal_task_due (commerce/lifecycle.runDealTaskReminders) — by DUE DATE ─────
// Sales item 222: one reminder per to-do per due date, and one per deal per next-step
// date. A moved to-do gets a new key, so it speaks on its new day; ticking, moving or
// deleting it clears every key by the prefix (routes/sales.ts), and moving, closing or
// deleting a deal clears its next step's (the week-bucketed keys before item 222 share
// the prefix, so the same clear takes those down too).
export function dealTaskPeriodPrefix(taskId: string): string { return `dealtask:${taskId}:`; }
export function dealTaskPeriod(taskId: string, dueDate: string): string {
  return `${dealTaskPeriodPrefix(taskId)}${String(dueDate || '').slice(0, 10)}`;
}
export function nextStepPeriodPrefix(dealId: string): string { return `nextstep:${dealId}:`; }
export function nextStepPeriod(dealId: string, stepDate: string): string {
  return `${nextStepPeriodPrefix(dealId)}${String(stepDate || '').slice(0, 10)}`;
}

// ── reminder_email_failed (commerce/lifecycle.runDealTaskReminders) — a line a person, a day ──
// Builder item 905. The emails about to-dos go to one person each: the business, or a teammate with
// their own. The day at the end keeps one line for each (the newest shows), and an email that gets
// through, or a new address in Settings, clears that person's alone.
export function todoMailPeriodPrefix(siteId: string, mate?: string | null): string { return mate ? `matemail:${mate}:` : `todomail:${siteId}:`; }
export function todoMailPeriod(siteId: string, mate: string | null | undefined, day: string): string { return `${todoMailPeriodPrefix(siteId, mate)}${day}`; }

// ── update_held (lib/broadcast.ts) — one line an update ──────────────────────
// Builder item 905. `update:<id>` waits for a mailing address; `update:<id>:late` was set for a time
// that passed long ago. lib/update_held.ts says when a line has nothing left to do.
export function updateHeldPeriod(id: string, late = false): string { return `update:${id}${late ? ':late' : ''}`; }
export function heldUpdateOf(period: unknown): { id: string; late: boolean } | null {
  const m = /^update:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(:late)?$/i.exec(String(period ?? ''));
  return m ? { id: m[1].toLowerCase(), late: !!m[2] } : null;
}

// ── deal_followup stall nudge (commerce/lifecycle.runDealFollowups) ──────────
// The clear sites live in routes/sales.ts (delete / convert) — they import
// these same helpers, which is the whole point.
export function dealFollowupPeriodPrefix(dealId: string): string { return `deal:${dealId}:`; }
export function dealFollowupPeriod(dealId: string, nowMs: number): string {
  return `${dealFollowupPeriodPrefix(dealId)}${noticeWeekBucket(nowMs)}`;
}
export function dealFollowupLegacyPeriod(dealId: string): string { return `deal:${dealId}`; }

// ── lead_followup (commerce/lifecycle.runLeadFollowups) — two reminders, each once ──
// Each has its own day, counted from the message: the day after it came, and the fourth (sales item 443; the calendar's
// week, its key before, turned for every lead at once). The key sends each of them once, however often the sweep runs;
// lib/commercial.ts leadFollowupStep says when one is due.
// Acting on the enquiry tears them down: a reply, a status that settles it, Spam or Delete (routes/commercial.ts, through
// clearLeadFollowup below) clear every bucket, and the once-only key `lead:<id>` from before the buckets (sales item 201).
export function leadFollowupPeriodPrefix(leadId: string): string { return `lead:${leadId}:`; }
export function leadFollowupPeriod(leadId: string, createdAt: string, step: 1 | 2): string {
  const t = Date.parse(createdAt);
  return `${leadFollowupPeriodPrefix(leadId)}${noticeDayBucket(t + (step === 2 ? 4 : 1) * 86400_000)}`;
}
/** Sales item 532: ends the key of a reminder whose email the service didn't take, until a later run's goes. */
export const LEAD_AGAIN = ':again';
export function leadFollowupLegacyPeriod(leadId: string): string { return `lead:${leadId}`; }
/** Dismiss one enquiry's reminders on a site: each one's (`lead:<id>:<bucket>`) and the
 *  once-only key it had before the bucket (`lead:<id>`). Site-keyed, because the Inbox's routes
 *  know the site (clearNoticePrefix is keyed by client). An id carrying filter grammar is refused,
 *  never widened. Best-effort. */
export async function clearLeadFollowup(siteId: string, leadId: string): Promise<void> {
  const prefix = filterSafe(leadFollowupPeriodPrefix(leadId)), legacy = filterSafe(leadFollowupLegacyPeriod(leadId));
  if (!siteId || !leadId || prefix === null || legacy === null) {
    console.error(`[notice] refusing clearLeadFollowup: unsafe lead id ${JSON.stringify(leadId)}`);
    return;
  }
  const scope = `presence_plan_notices?site_id=eq.${encodeURIComponent(siteId)}&kind=eq.lead_followup&status=eq.active`;
  const dismiss = (filter: string) => svc(`${scope}&${filter}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => {});
  await Promise.all([dismiss(`period=like.${encodeURIComponent(likeLiteral(prefix))}*`), dismiss(`period=eq.${encodeURIComponent(legacy)}`)]);
}

/** When a CLIENT REVIEWER decides something (a plan, a connected write, a file,
 *  a launch), the owner must be actively told — "your studio has been told" was
 *  silently untrue before this. Owner deciding their own item = no notice (noise).
 *  Best-effort; idempotent per subject via the period key. */
export async function notifyOwnerOfReviewerDecision(
  site: { id: string; client_id: string },
  principal: { kind: string },
  headline: string,
  period: string,
): Promise<void> {
  try {
    const { resolveSiteRoleCached } = await import('./workspace.ts');
    const role = await resolveSiteRoleCached(principal as never, '', site.id);
    if (role !== 'client_reviewer') return;
    await raiseNotice({
      siteId: site.id, clientId: site.client_id, kind: 'approval_decided', period,
      headline, body: 'Your reviewer made a decision. Nothing needed from you — it’s on the timeline if you want the details.',
    });
  } catch { /* never block a decision on its echo */ }
}

/** Sales item 371: tell it again, on the row that is already there. raiseNotice tells once per client, kind and period
 *  for good, which is right for anything that can be replayed. Some news can really happen twice under one key (a
 *  second proposal accepted on a deal), and the second was told to nobody. The row comes back active, with the new
 *  words and the time now, and the owner's device is told again. Only call it behind a guard that lets one request
 *  through, a status flip whose write returned the row: called twice, it tells twice. True when it was told. */
export async function raiseNoticeAgain(n: NoticeInput): Promise<boolean> {
  const first = await raiseNoticeDetailed(n);
  if (first !== 'exists') return first === 'created';
  try {
    const tell = (): Promise<Answer> => svc(`presence_plan_notices?client_id=eq.${n.clientId}&kind=eq.${n.kind}&period=eq.${encodeURIComponent(n.period)}&select=id`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ headline: cutAtWord(n.headline, 200), body: n.body.slice(0, 1000), status: 'active', created_at: new Date().toISOString() }),
    }).catch(() => null);
    let up = await tell();
    if (!answered(up)) up = await tell();   // sales item 478: the same words on the same row, so a second go changes nothing
    if (!up?.ok || !Array.isArray(up.json) || !up.json[0]) { console.error(`[notice] failed to tell ${n.kind} again for ${n.clientId}: status ${up?.status ?? 'none, no answer'} (non-fatal)`); return false; }
    pushNotice(n);
    return true;
  } catch (e) { console.error(`[notice] failed to tell ${n.kind} again for ${n.clientId}: ${String((e as Error)?.message || e)} (non-fatal)`); return false; }
}
