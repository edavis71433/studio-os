// ── The studio Inbox / bell arithmetic, pure ─────────────────────────────────
// Two rules used to live inline inside handleWorkspaceContext / handlePortalFeed
// (routes/workspace.ts), where neither could be tested without standing up a
// whole request. Both got a defect that only a behavioural test would have
// caught, so they live here now: no imports, no I/O, one job each.
//
//   freshEnquiries(..)           new enquiries not already spoken for by a lead_followup notice
//   studioBellCount(..)          what the shell bell badge shows
//   shapeClientConversations(..) the per-project Inbox conversation rows
//
// The routes still own every READ; this file only decides what the rows mean.

/** The client-portal notice kinds raised by lib/service_bridge.ts
 *  (notifyStudioOfClientAction, migration 0116).
 *
 *  These notices exist to be the EMAIL THROTTLE KEY — raiseNotice returns
 *  created=true only on the first insert for (client, kind, thread+bucket), and
 *  that flag is what gates the operator email. They also render in the bell
 *  rail. What they must NOT do is COUNT: every one of them is already
 *  represented in the badge by the same action's other half —
 *
 *    client_message  ┐
 *    client_upload   ├─ a presence_project_events row stamped detail.from='client'
 *    client_approval ┘  (counted, and CLEARED, by the last-seen read mark)
 *    client_request  ─── an open presence_support_requests row (counted until resolved)
 *
 *  Counting the notice too double-counted every client action, and — unlike
 *  every other per-event notice kind, which has an explicit clearNotice
 *  teardown — nothing ever cleared it, so the badge only ever rose. Excluding
 *  the four here is exact (never an under-count) and needs no new teardown
 *  path: the half that IS counted already clears itself.
 *
 *  FINISHED at the source: excluding them from the COUNT still left them
 *  RENDERING as permanent rows, so the list and the badge said different things
 *  and no amount of work made the rows go away. notifyStudioOfClientAction now
 *  raises all four pre-dismissed (lib/service_bridge.ts) — a silent ledger that
 *  is only ever the throttle key, exactly as described above. This set stays as
 *  the belt-and-braces guard for rows raised before that change. */
import { UUID_RE } from './uuid.ts';
import { notSentWords } from './money_state.ts';   // builder item 818
import { shortDate } from '../agency/needs_dates.ts';
export const CLIENT_ACTIVITY_NOTICE_KINDS: ReadonlySet<string> = new Set([
  'client_message', 'client_upload', 'client_request', 'client_approval',
]);

/** ── WHAT A "DONE" CLICK MAY NEVER HIDE ──────────────────────────────────────
 *  Most needs-you rows now tear themselves down when the work is done, but some
 *  genuine residue is left over, so the list carries a manual "Done". A manual
 *  dismiss is a statement about the ROW, never about the obligation behind it —
 *  and for money and legal obligations those two are the same thing. Hiding
 *  "Still unpaid" does not make an invoice paid; hiding "Deletion requested" or
 *  "Your site is down" or "Publishing failed" only removes the one place the
 *  owner would have found out.
 *
 *  ── THE ENTRY PRICE: A KIND MAY ONLY BE PROTECTED IF SOMETHING CLEARS IT ────
 *  Protection without a teardown is not a guard, it is a TRAP: the row becomes
 *  permanent, both dismiss surfaces refuse it forever, and everything derived
 *  from an active notice (agency/portfolio.ts's `billing_issue` flag, the
 *  studio bell) stays lit for work that is long
 *  since done. So every kind below names the code that takes it down:
 *
 *    deal_followup + invremind:  ← the money lands — stripe-webhook's paid echo
 *                                  clears it (first, and again on a retry of an
 *                                  already-paid invoice) — OR the studio voids
 *                                  the invoice (POST /sales/invoices/:id/void,
 *                                  routes/sales.ts), the exit an invoice raised
 *                                  in error needs and never had
 *    deletion_requested          ← POST /commerce/delete-cancel (routes/commerce.ts)
 *    site_down                   ← the uptime heartbeat recovers (monitor/heartbeat.ts)
 *    publish_failed              ← a publish succeeds (routes/publish.ts)
 *
 *  NOT protected, deliberately: `payment_trouble` and `account_lapsed`. They read
 *  like the most protection-worthy kinds in the product, and they were in this
 *  set for exactly one commit — but they have NO AUTOMATIC TEARDOWN anywhere:
 *  commerce/lifecycle.ts raises them on a 'YYYY-MM' bucket and no billing-sync,
 *  entitlement or webhook path has ever cleared them. Protecting them meant a
 *  customer who fixed their card kept a permanent "Your card failed" row, a
 *  permanent portfolio `billing_issue` flag, and a permanently inflated badge,
 *  with both dismiss surfaces answering 409. The operator's hand is the ONLY
 *  teardown these two have, so it must stay. If a real teardown is ever written
 *  (the billing sync seeing a good charge is the obvious home), add it back here
 *  — tests/presence/needs_you_rfixes_test.mjs enforces that biconditional in
 *  both directions and will tell you.
 *
 *  This is ONE rule with THREE enforcement points — the feed derives each row's
 *  `dismissible` flag from it (so no button is even drawn on Today), the plum
 *  card in presence.html does the same, and the dismiss route re-checks it (so a
 *  hand-rolled API call can't hide an unpaid invoice either). All three import
 *  THIS function; there is deliberately no second copy. */
export const NOTICE_PROTECTED_KINDS: ReadonlySet<string> = new Set([
  'deletion_requested', 'site_down', 'publish_failed',
]);
/** The invoice reminder rides the shared `deal_followup` kind, so the KIND alone
 *  can't tell an unpaid invoice from an ordinary "follow up on this deal" — only
 *  the period prefix can. That is exactly why the feed had to start exposing
 *  `period`. Prefix-anchored, never a substring match.
 *
 *  It has TWO teardowns, and it needed both. The first is the money landing
 *  (stripe-webhook's paid echo). The second is POST /sales/invoices/:id/void —
 *  because an invoice raised in error is never going to be paid, and while
 *  `status:'void'` was unreachable (pipeline.html rendered a "Voided" state that
 *  no route could ever produce) a mistaken invoice left a PERMANENT, refusable
 *  "Still unpaid" row with no exit but paying it. The void handler calls
 *  clearNotice on exactly this period; a PAID invoice is still never voidable,
 *  so the guard is not weakened — the obligation now has an honest way to end. */
export const NOTICE_PROTECTED_PERIOD_PREFIX = 'invremind:';
export function noticeDismissible(kind: unknown, period: unknown): boolean {
  const k = String(kind ?? '');
  if (NOTICE_PROTECTED_KINDS.has(k)) return false;
  // FAIL CLOSED. A deal_followup with no period cannot be shown to be an
  // ordinary follow-up, and "can't tell" must never resolve to "hide the unpaid
  // invoice". Unreachable while `period` stays `text not null` (migration 0037)
  // and `kind` stays CHECK-constrained — but a money guard must not rest on a DB
  // constraint holding in a different file.
  if (k === 'deal_followup') {
    const p = period == null ? '' : String(period);
    if (p === '' || p.startsWith(NOTICE_PROTECTED_PERIOD_PREFIX)) return false;
  }
  return true;
}

/** A studio drilled into a client (?client=) sees the client's notices, and most
 *  are shared work: the domain, the enquiry, the follow-up. These are not. They
 *  talk to the account owner about their own subscription or account, and the
 *  owner is the only person who can act on them. A studio clearing "your card
 *  failed" hides it from the one reader who can fix it, so in a drill-in they get
 *  no Done button (the feed) and a refusal if asked anyway (POST /commerce/notices/
 *  dismiss). The owner's own dismiss rule above is untouched: their hand stays the
 *  teardown for two of these. */
export const NOTICE_ACCOUNT_KINDS: ReadonlySet<string> = new Set([
  'capacity', 'trial_ending', 'trial_ended', 'payment_trouble', 'account_lapsed',
  'renewal_reminder', 'winddown_reminder', 'win_back', 'welcome_back', 'deletion_requested',
]);

// ── The bell grows up (benchmark 8): two tiers, one priority flag ───────────
// Every feed row is either something that NEEDS the owner (an ask) or an
// UPDATE (a report — money landed, the studio published, a reviewer decided).
// The badge counts asks only; updates still render, under their own tab.
// Priority marks money and approvals so they sit on top with a stronger accent.
export type FeedTier = 'needs_you' | 'update';
/** Notice kinds that report rather than ask. Everything else is an ask. */
export const UPDATE_NOTICE_KINDS: ReadonlySet<string> = new Set([
  'invoice_paid', 'studio_published', 'welcome_back', 'win_back', 'approval_decided', 'booking_reminder',
  'invoice_upcoming',   // item 47: "Goes out Dec 1: …" — a recurring invoice sends itself in three days
  'site_published', 'traffic_spike',   // builder list item 47: a publish finished; a busy day of visitors (per site, the studio bell names the site)
  'auto_reply_ceiling',   // builder list item 391: the day's automatic replies are used up (a report: the enquiries still land)
  'search_setup',   // builder item 590: a tip about Google's reports; Home never counted it as needing anyone, and a site's own bell did
]);
/** Money kinds — the ones a studio can least afford to scroll past. */
export const MONEY_NOTICE_KINDS: ReadonlySet<string> = new Set([
  'payment_trouble', 'account_lapsed', 'invoice_void_paid', 'retainer_status', 'trial_ended',
  'client_said_paid',   // sales item 172: the client says they paid another way; the studio confirms or says not received
]);
export function noticeTier(kind: unknown, body?: unknown): FeedTier {
  return UPDATE_NOTICE_KINDS.has(String(kind ?? '')) || agreementWithThem({ kind, body }) ? 'update' : 'needs_you';
}
/** Sales item 399: they said yes, and the agreement to sign was already with them, in the same link: news, with nothing
 *  for the studio to do. By its words (lib/accepted_notice.ts), which ask again when the agreement is taken back. */
export const agreementWithThem = (n: { kind?: unknown; body?: unknown }): boolean => n.kind === 'deal_signed' && /agreement is with them to sign/.test(String(n.body ?? ''));
/** Approvals and money sit on top. An unpaid-invoice reminder rides the shared
 *  deal_followup kind, so (as everywhere else) only its period can tell. */
export function noticePriority(kind: unknown, period: unknown): boolean {
  const k = String(kind ?? '');
  if (MONEY_NOTICE_KINDS.has(k) || k === 'approval_overdue') return true;
  return k === 'deal_followup' && String(period ?? '').startsWith(INVOICE_REMINDER_PREFIX);
}

export interface BellInput {
  /** active presence_plan_notices rows (kind only is used) */
  notices: Array<{ kind?: unknown }>;
  /** presence_form_submissions with status=new (raw count — deduped here) */
  newEnquiries: number;
  proposedPlans: number;
  proposedWrites: number;
  /** presence_media rows awaiting a replace decision */
  filesPending: number;
  /** open presence_section_comments from the client */
  openFeedback: number;
  /** open/in-progress presence_support_requests */
  openSupport: number;
  /** presence_project_events on this site, already narrowed to the notifying kinds */
  clientEvents: Array<{ created_at?: unknown; detail?: unknown }>;
  /** presence_activity_reads.last_seen_at for this reader (null = never read) */
  lastSeenAt: string | null;
  /** Sales item 206: when this reader last opened the conversation an event belongs to
   *  (presence_thread_reads), or null. Opening the Inbox no longer marks every event seen;
   *  opening the conversation does. */
  threadMarkAt?: ((e: { created_at?: unknown; project_id?: unknown; detail?: unknown }) => string | null) | null;
}

/** One lead must never stack two signals. The lead-followup cron raises a
 *  per-lead notice for AGED 'new' enquiries — that notice IS an enquiry signal,
 *  so any surface that counts new enquiries alongside active notices reports the
 *  same lead twice unless it subtracts the ones already spoken for. This is the
 *  ONE place the rule lives: it used to be inlined in the bell count and the
 *  portal feed only, so the old /attention read rendered an aged lead as two
 *  cards while the bell counted it once. Every counter of new enquiries must route through this. */
export function freshEnquiries(newEnquiries: number, notices: Array<{ kind?: unknown; period?: unknown }>): number {
  // a follow-up that didn't send (sales item 417) is about an enquiry somebody may have opened long ago: it speaks for no new one
  const spokenFor = (notices || []).filter((n) => n && n.kind === 'lead_followup' && !/:followup[12]failed$/.test(String(n.period ?? ''))).length;
  return Math.max(0, (newEnquiries || 0) - spokenFor);
}

/** Builder item 590: the bell's line for the new enquiries no reminder speaks for yet (rows newest first). It said
 *  "Someone reached out through your website" beside a booking line that names the person. One is named and its line
 *  opens that enquiry; more are counted, the newest two named. `spoken` holds the ids a reminder names. Pure. */
export function newEnquiryLine(rows: Array<{ id?: unknown; name?: unknown; email?: unknown; phone?: unknown }>, spoken: ReadonlySet<string>, count: number): { headline: string; body: string; id: string | null } | null {
  if (!(count > 0)) return null;
  const fresh = (rows || []).filter((r) => r && !spoken.has(String(r.id ?? '').toLowerCase()));
  const who = fresh.map((r) => [r.name, r.email, r.phone].map((x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)).find(Boolean) || '').filter(Boolean);
  if (count === 1) return { headline: who[0] ? `New enquiry from ${who[0]}` : 'A new enquiry came in', body: 'They wrote through your website and are waiting to hear back.', id: String(fresh[0]?.id ?? '') || null };
  const named = who.slice(0, 2), more = count - named.length;
  return { headline: `${count} new enquiries came in`, body: `${named.length ? `From ${more > 0 ? `${named.join(', ')} and ${more} more` : named.join(' and ')}. ` : ''}They’re waiting to hear back.`, id: null };
}

/** The ONE "needs you" number behind the shell bell badge (studio surfaces).
 *  Every input is best-effort upstream, so a missing slot arrives as 0/[] and
 *  simply contributes nothing. */
export function studioBellCount(i: BellInput): number {
  const notices = i.notices || [];
  // FIX 1 dedupe — see freshEnquiries.
  const newEnquiries = freshEnquiries(i.newEnquiries || 0, notices);
  // F1: the client-portal notices are the email throttle key, not a count.
  // Benchmark 8: an UPDATE (money landed, the studio published) is news, not an
  // ask — it renders under the bell's Updates tab and never rings the badge.
  const countedNotices = notices.filter((n) => !CLIENT_ACTIVITY_NOTICE_KINDS.has(String(n?.kind ?? '')) && noticeTier(n?.kind) === 'needs_you' && !agreementWithThem(n)).length;
  // detail.from='client' is stamped ONLY by the client door (client_delivery.ts /
  // inbound_email.ts) — actor_kind can't tell the customer from the studio owner
  // (both 'client'), and the studio's own actions must never ring its own bell.
  const unseenClient = (i.clientEvents || []).filter((e) => {
    if (i.lastSeenAt && String(e?.created_at ?? '') <= String(i.lastSeenAt)) return false;
    // sales item 206: its conversation was opened since it happened
    const mark = i.threadMarkAt ? i.threadMarkAt(e) : null;
    if (mark && String(e?.created_at ?? '') <= String(mark)) return false;
    return ((e?.detail || {}) as Record<string, unknown>).from === 'client';
  }).length;
  return countedNotices + (i.proposedPlans || 0) + (i.proposedWrites || 0)
    + (i.filesPending || 0) + newEnquiries + (i.openFeedback || 0)
    + (i.openSupport || 0) + unseenClient;
}

// ── The Inbox's per-project conversation rows ────────────────────────────────

export interface ConversationEvent {
  /** review of PR 719 S4: an internal note (client_visible false) is not the studio writing to the client */
  client_visible?: unknown;
  project_id?: unknown;
  kind?: unknown;
  detail?: unknown;
  created_at?: unknown;
}

export interface ConversationRow {
  /** the newest COUNTED event — drives the row's timestamp */
  latest: ConversationEvent;
  /** how much conversation this thread holds */
  count: number;
  /** newest client-side activity, or null — the per-thread unread input */
  latestClientAt: string | null;
  /** the client is still waiting on the studio */
  needsReply: boolean;
  /** Builder 805 + 812 (round ten): what the client sent since the studio's last word in this
   *  conversation, by kind. Home's "N messages waiting", the Inbox's number and the client's own
   *  Messages read this one count; `count` above is the whole conversation, never "waiting". */
  asks: ConversationAsks;
}
export interface ConversationAsks {
  messages: number;
  files: number;
  /** each approval the client decided since, newest first (an approve, a change request, a no) */
  decisions: Array<{ approval_id: string; decision: string; at: string }>;
  /** what waits for the studio's word: the messages, the files and every decision but a clean approve */
  waiting: number;
  /** when the newest of them came in, or '' */
  newest: string;
  /** Builder 837: the files among them, newest first (five at most), each by name, with its id in Files when the event kept it */
  sent_files: Array<{ title: string; media_id: string | null }>;
}
/** Builder 837: what a file a client sent opens: the file itself in Files when its id is known, else the project it's on. */
export function clientFileHref(mediaId: unknown, projectId: unknown): string | null {
  const m = String(mediaId ?? ''), p = String(projectId ?? '');
  return UUID_RE.test(m) ? `/files.html?focus=${m}` : UUID_RE.test(p) ? `/projects.html?project=${p}` : null;
}

const fromOf = (e: ConversationEvent): string => String(((e?.detail || {}) as Record<string, unknown>).from ?? '');
const at = (e: ConversationEvent): string => String(e?.created_at ?? '');

/** Does this client-side event AWAIT a studio response?
 *  A message or a file the client sent does. A to-do they ticked is progress,
 *  not a question. An approval they decided depends on the decision: a clean
 *  approve is finished business, a rejection / change-request is a new ask.
 *  (Before this, the widened event read flipped a thread to "needs reply" the
 *  moment a client APPROVED something — the opposite of the truth.) */
function awaitsStudio(e: ConversationEvent): boolean {
  const kind = String(e?.kind ?? '');
  if (kind === 'approval_decided') {
    const d = String(((e?.detail || {}) as Record<string, unknown>).decision ?? '');
    return d !== '' && d !== 'approved';
  }
  if (kind === 'task_done' || kind === 'survey_submitted') return false;
  return true;   // message, client_upload, support_message, …
}

/** Should this event be part of the client conversation at all?
 *  A `message` counts whichever direction it went — the row summarises the
 *  whole thread, and the studio's own replies are what clear needs-reply.
 *  Every OTHER kind counts only when the CLIENT did it: routes/projects.ts
 *  projectEvent (the studio door) stamps no detail.from, so widening the read
 *  to approval_decided silently let a STUDIO-side approval decision inflate the
 *  client-conversation count. Unstamped ⇒ studio ⇒ not this client's thread. */
function counts(e: ConversationEvent): boolean {
  if (fromOf(e) === 'client') return true;
  return String(e?.kind ?? '') === 'message' && e?.client_visible !== false;   // review S4: a note the client never sees answers nobody
}

/** Reduce a site's project events into one row per project conversation.
 *  Order-independent (every winner is chosen by explicit timestamp compare), so
 *  it cannot silently depend on the caller's `order=created_at.desc`. */
export function shapeClientConversations(events: ConversationEvent[]): Map<string, ConversationRow> {
  const out = new Map<string, ConversationRow>();
  const newestStudio = new Map<string, string>();   // per project: newest studio-side counted event
  const newestAsk = new Map<string, string>();      // per project: newest client event awaiting a reply
  for (const e of events || []) {
    const pid = String(e?.project_id ?? '');
    if (!pid || !counts(e)) continue;
    const when = at(e);
    const isClient = fromOf(e) === 'client';
    const cur = out.get(pid);
    if (!cur) out.set(pid, { latest: e, count: 1, latestClientAt: isClient ? when : null, needsReply: false, asks: { messages: 0, files: 0, decisions: [], waiting: 0, newest: '', sent_files: [] } });
    else {
      cur.count++;
      if (when > at(cur.latest)) cur.latest = e;
      if (isClient && (cur.latestClientAt === null || when > cur.latestClientAt)) cur.latestClientAt = when;
    }
    if (isClient) { if (awaitsStudio(e) && when > (newestAsk.get(pid) || '')) newestAsk.set(pid, when); }
    else if (when > (newestStudio.get(pid) || '')) newestStudio.set(pid, when);
  }
  for (const [pid, row] of out) {
    const ask = newestAsk.get(pid) || '';
    // still on the studio when the client's newest QUESTION is newer than
    // anything the studio has said since.
    row.needsReply = ask !== '' && ask > (newestStudio.get(pid) || '');
  }
  // Builder 805 + 812 (round ten): what the client sent since the studio's last word, by kind.
  // A to-do they ticked or a survey is progress, not something sent to the studio.
  const filesOf = new Map<string, Array<{ title: string; media_id: string | null; at: string }>>();
  for (const e of events || []) {
    const pid = String(e?.project_id ?? '');
    const row = pid ? out.get(pid) : undefined;
    if (!row || fromOf(e) !== 'client' || !counts(e)) continue;
    const when = at(e);
    if (when <= (newestStudio.get(pid) || '')) continue;
    const kind = String(e?.kind ?? '');
    const a = row.asks;
    if (kind === 'message') a.messages++;
    else if (kind === 'client_upload') {
      a.files++;
      const d = (e?.detail || {}) as Record<string, unknown>;
      const list = filesOf.get(pid) || [];
      list.push({ title: String(d.title ?? '').trim(), media_id: UUID_RE.test(String(d.media_id ?? '')) ? String(d.media_id) : null, at: when });
      filesOf.set(pid, list);
    }
    else if (kind === 'approval_decided') {
      const d = (e?.detail || {}) as Record<string, unknown>;
      const decision = String(d.decision ?? '');
      if (!decision) continue;
      a.decisions.push({ approval_id: String(d.approval_id ?? ''), decision, at: when });
    } else continue;
    if (when > a.newest) a.newest = when;
  }
  for (const [pid, list] of filesOf) out.get(pid)!.asks.sent_files = list.sort((x, y) => y.at.localeCompare(x.at)).slice(0, 5).map(({ title, media_id }) => ({ title, media_id }));
  for (const row of out.values()) {
    row.asks.decisions.sort((x, y) => y.at.localeCompare(x.at));
    row.asks.waiting = row.asks.messages + row.asks.files + row.asks.decisions.filter((d) => d.decision !== 'approved').length;
  }
  return out;
}

// ── Phase 3 (one source for numbers): which notice rows may RENDER ──────────
// Today, the Inbox and the bell must list one row per real record. Two kinds of
// row broke that:
//   • the four client_* throttle notices — their counted half already renders
//     as a message / support row, so showing the notice too listed the same
//     client action twice (and, before service_bridge pre-dismissed them,
//     three times: notice + conversation + support request).
//   • an invoice reminder (deal_followup + `invremind:<invoice id>`) whose
//     invoice has since been paid or voided — the teardown runs on the paid
//     echo, but a row raised before that path existed (or a missed webhook)
//     left "Still unpaid: Deposit $1,600" on Today while the record said Paid.
// `openInvoiceIds` is the set of invoice ids that are STILL open; null means
// the invoices could not be read, in which case reminders are kept (never an
// under-count on a read failure). `stale` is what the caller may clear so the
// bell count self-heals on the next load.
export const INVOICE_REMINDER_PREFIX = 'invremind:';
/** The invoice id inside a reminder period — the legacy once-ever
 *  `invremind:<id>` and the Oct 2026 three-leg `invremind:<id>:<slot>` alike. */
export function invoiceIdOfPeriod(period: string): string {
  return String(period || '').slice(INVOICE_REMINDER_PREFIX.length).split(':')[0];
}
/** Builder item 818: a notice's headline as the pages show it. The one about an invoice nobody sent is the sentence
 *  Home and Plan my week use (money_state.ts notSentWords). A row raised before that said "Part 2 is due Friday.
 *  Send it?" in words of its own, and its day went stale; its title, amount and date are all on the row, so it
 *  reads as the rest do. The same for a signed agreement's "ready to convert": the step is Start building. Every
 *  other notice keeps its own words. Pure. */
export function noticeHeadline(n: { period?: unknown; headline?: unknown; body?: unknown } | null | undefined): string {
  const own = String(n?.headline ?? '').replace(/^Agreement signed — ready to convert /, 'Agreement signed — ready to start building ');
  const due = /^invremind:[^:]+:draft:(\d{4}-\d{2}-\d{2})$/.exec(String(n?.period ?? ''));
  // one raised before Dec 21 named the invoice first, and the row cut off before the amount
  const first = due ? /^Send your invoice: (.+), (\$[\d,]+(?:\.\d{2})?), written but not sent yet(?:, due (.+))?$/.exec(own) : null;
  if (first) { const w = notSentWords({ amount: first[2], name: first[1], due: first[3] || null }); return w.charAt(0).toUpperCase() + w.slice(1); }
  const was = due && own.endsWith(' Send it?') ? /^(.+) \((\$[\d,]+(?:\.\d{2})?)\) was never sent/.exec(String(n?.body ?? '')) : null;
  if (!due || !was) return own;
  const words = notSentWords({ amount: was[2].replace(/\.00$/, ''), name: was[1], due: shortDate(due[1]) });
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/** The invoice ids that the reminder notices in `rows` point at (UUIDs only). */
export function invoiceReminderIds(rows: Array<{ kind?: unknown; period?: unknown }>): string[] {
  const out = new Set<string>();
  for (const n of rows || []) {
    if (String(n?.kind ?? '') !== 'deal_followup') continue;
    const p = String(n?.period ?? '');
    if (!p.startsWith(INVOICE_REMINDER_PREFIX)) continue;
    const id = invoiceIdOfPeriod(p);
    if (UUID_RE.test(id)) out.add(id);
  }
  return [...out];
}
// ── Nov 2026 (sales review B3): one row per subject, not one per week ────────
// Five nudges re-raise on a time bucket so a thing that is STILL waiting speaks
// up again: `support:<id>:w<N>`, `deal:<id>:w<N>`, `lead:<id>:w<N>`,
// `conn:<key>:w<N>` and `site:<id>:<YYYY-MM-DD>` (the shape before the bucket
// was the bare `<prefix>:<id>`). Raising week N+1 never retired week N, so a request
// open for three weeks listed "Waiting on you — <subject>" three times on Today,
// the Inbox and the bell. Only the newest bucket per subject renders; the older
// ones are stale, so the caller clears them and the count self-heals.
// Also: "Proposal accepted — X" is the step BEFORE "Agreement signed — X"; once
// the same deal is signed, the accepted row is done. Sales item 371: unless it was accepted since that signature,
// which is another proposal and new work.
const BUCKETED_PREFIXES = new Set(['support', 'deal', 'lead', 'conn', 'site', 'todomail', 'matemail']);   // the last two, builder item 905: to-do emails that couldn't go, a line a person
// a week bucket (w<N>, d0 for a bad clock) or a UTC day (2026-11-08 ranks as 20261108)
const BUCKET_RE = /^(?:[wd](\d+)|(\d{4})-(\d{2})-(\d{2}))$/;
/** The subject a bucketed notice is about, and how new its bucket is (a bare
 *  legacy period ranks oldest). null for any period that is not bucketed. */
export function noticeBucket(kind: string, period: string): { subject: string; rank: number } | null {
  const parts = String(period || '').split(':');
  if (!BUCKETED_PREFIXES.has(parts[0]) || !parts[1]) return null;
  if (parts[0] === 'deal' && kind !== 'deal_followup') return null;
  const subject = `${kind}|${parts[0]}:${parts[1]}`;
  if (parts.length === 2) return { subject, rank: -1 };
  const m = parts.length === 3 || (parts[0] === 'support' && parts.length === 4) ? BUCKET_RE.exec(parts[2]) : null;   // four: closed and opened again within that week (supportAgingPeriod)
  if (!m) return null;
  return { subject, rank: m[1] !== undefined ? Number(m[1]) : Number(m[2] + m[3] + m[4]) };
}
/** Builder item 459: a "Published" notice (site_published) reports one publish, and is old news
 *  once a newer publish of the same site has its own, or once the site has changes newer than it
 *  (its last_change_at, which a publish itself never moves: migration 0206). A site's Overview said
 *  "Changes waiting to be published" above five "The website is live with the latest changes".
 *  Returns the stale rows. Pure. */
export function stalePublishedNotices<T extends { site_id?: unknown; kind?: unknown; created_at?: unknown }>(rows: T[], lastChangeBySite: Readonly<Record<string, string | null | undefined>>): Set<T> {
  const newest = new Map<string, string>();
  for (const n of rows || []) {
    if (!n || n.kind !== 'site_published') continue;
    const sid = String(n.site_id ?? ''), at = String(n.created_at ?? '');
    if (at > (newest.get(sid) ?? '')) newest.set(sid, at);
  }
  const out = new Set<T>();
  for (const n of rows || []) {
    if (!n || n.kind !== 'site_published') continue;
    const sid = String(n.site_id ?? ''), at = String(n.created_at ?? '');
    const changed = String(lastChangeBySite[sid] ?? '');
    if ((at && at < (newest.get(sid) ?? '')) || (changed && at && changed > at)) out.add(n);
  }
  return out;
}
export function renderableNotices<T extends { kind?: unknown; period?: unknown; created_at?: unknown }>(rows: T[], openInvoiceIds: ReadonlySet<string> | null): { keep: T[]; stale: T[] } {
  const keep: T[] = []; const stale: T[] = [];
  // pass 1: the newest bucket per subject, and when each deal with a signed row was signed (NaN: not known)
  const newest = new Map<string, number>();
  const signedAt = new Map<string, number>(), toldAt = (n: T) => Date.parse(String(n?.created_at ?? ''));
  for (const n of rows || []) {
    const kind = String(n?.kind ?? ''); const p = String(n?.period ?? '');
    const b = noticeBucket(kind, p);
    if (b && b.rank > (newest.get(b.subject) ?? -2)) newest.set(b.subject, b.rank);
    if (kind === 'deal_signed' && p.startsWith('signed:')) signedAt.set(p.slice('signed:'.length), toldAt(n));
  }
  for (const n of rows || []) {
    const kind = String(n?.kind ?? '');
    if (CLIENT_ACTIVITY_NOTICE_KINDS.has(kind)) continue;          // its counted half renders elsewhere
    const p = String(n?.period ?? '');
    if (kind === 'deal_followup' && p.startsWith(INVOICE_REMINDER_PREFIX) && openInvoiceIds) {
      const id = invoiceIdOfPeriod(p);
      // only an id we could have looked up is judged; a malformed period is kept
      if (UUID_RE.test(id) && !openInvoiceIds.has(id)) { stale.push(n); continue; }    // paid or voided → no longer owed
    }
    const b = noticeBucket(kind, p);
    if (b && b.rank < (newest.get(b.subject) ?? b.rank)) { stale.push(n); continue; }  // a newer bucket says the same thing
    const signed = kind === 'deal_signed' && p.startsWith('accepted:') ? signedAt.get(p.slice('accepted:'.length)) : undefined;
    if (signed !== undefined && !(toldAt(n) > signed)) { stale.push(n); continue; }
    keep.push(n);
  }
  return { keep, stale };
}
