// ── "Needs you" — the studio's OWN work, nothing else (Oct 2026, home rebuild) ──
// The home used to dump every work queue (critical evidence, customer-audience
// moments, growth opportunities, migration readiness) under one heading, and a
// client whose website merely had five search issues read as "High priority".
// This is the replacement: ONE pure list of things that need the STUDIO's hand,
// in a fixed order, each row "Name — what, in plain words" with a second line
// (when / since) and ONE button with a verb.
//
//   a. money       open invoices: overdue first, then due within 7 days
//   a2. unsent     an invoice written but not sent yet (builder 812: Send opens it; nothing goes by itself)
//   b. enquiry     unanswered website enquiries on a client's site
//   c. support     open support requests
//   d. deal        a deal whose next step is due today or past its date
//   d1. task       a to-do or project step due today or late (builder 806: To-dos feeds Home's list)
//   e. broken      publish failed · domain expiring ≤30d · a connection
//                  expired/error/revoked · SSL missing / infrastructure criticals
//   f. plan        approved plans the agency has not applied
//   g. publish     changes sitting unpublished (never a monitor site)
//
// What NEVER appears here, by construction: customer-audience moments (they
// belong to the client's Today), evidence of type seo.* / search.* /
// accessibility.* / freshness.* / trust.* (other than ssl), growth
// opportunities, migration readiness, review and brand reports. The helper
// ignores those inputs even when handed them — tests/presence/needs_you_test.mjs
// proves it.
//
// Pure: no DB, no network, no clock (nowIso is an input). routes.ts gathers the
// rows (fixed query count) and calls needsYouPayload().
import { clientFileHref } from '../lib/inbox_feed.ts';   // builder 837
import { OPEN_DEAL_STAGES, DEPOSIT_HELD } from '../lib/deal_stages.ts';   // sales item 146: the one list of open stages
import { publishedOnce } from '../lib/site_live.ts';   // builder item 914
import { hostOutOfCredits, OUT_OF_CREDITS_ROW, hostingNeed, type HostPlanRead } from '../lib/host_credits.ts';   // builder item 358
import { bookingWaitsForYes, waitingBookingWords, enquiryWaitsForReply, type WaitingBooking } from '../lib/client_site_needs.ts';   // builder items 516, 517: the one rule for a client site's waiting booking and enquiry
import { spamWeekWords, spamWeekHref, type SpamWeek } from '../lib/spam_week.ts';
import { agreementWithThem } from '../lib/inbox_feed.ts';   // sales item 399
import { forwardChecksOf } from '../lib/forward_watch.ts';   // builder item 553
import { whereToGo } from '../lib/rdap.ts';   // builder item 944: who a domain is with, and its sign-in page
import { cutAtWord } from '../lib/cut_words.ts';   // sales item 482
import { dealOfPeriod } from '../lib/notice_deal.ts';   // sales item 482
import { invoiceNotSent, notSentWords } from '../lib/money_state.ts';   // builder 812: the one rule for an invoice nobody sent yet; 818: and its one sentence
import { reminderLine } from '../lib/reminder_once.ts';   // sales item 422
import { DOMAIN_SOON_DAYS, PADLOCK_SOON_DAYS, PADLOCK_STUCK_HOURS, daysBetween, shortDate, ymdOf, dayFor } from './needs_dates.ts';

// Builder item 358: why a publish failed, in plain words, by the stage it stopped at. The host's
// raw error stays on the publish row for whoever looks into it; Home never shows it.
const FAIL_WORDS: Array<[RegExp, string]> = [
  [/^config:/, 'Hosting isn’t set up for this site'],
  [/^render:/, 'Its pages couldn’t be built'],
  [/^images:/, 'A photo couldn’t be prepared'],
  [/^deploy:/, 'The host didn’t take it'],
  [/^interrupted\b/, 'It stopped before reaching the host'],
];
export function publishFailWords(error: string | null | undefined): string {
  const e = String(error || '').trim();
  const hit = FAIL_WORDS.find(([re]) => re.test(e));
  return hit ? hit[1] : '';
}

export type NeedsKind = 'drafts' | 'money' | 'unsent' | 'enquiry' | 'spam' | 'booking' | 'support' | 'message' | 'deal' | 'task' | 'broken' | 'plan' | 'publish' | 'account' | 'notice';

export interface NeedsRow {
  key: string;                 // stable: '<kind>:<row id>'
  kind: NeedsKind;
  site_id: string | null;      // the customer's site when known (drill-ins carry ?client=)
  client_id: string | null;
  name: string;                // the customer, as the roster names them
  what: string;                // "invoice $1,600 is overdue by 3 days"
  when: string;                // "Sent Oct 14 · no payment yet"
  verb: string;                // Resend · Customer details · Reply · Open deal · Fix · Apply · Review
  href: string;
  /** item 96: when the wait began, for the "older than a month" count */
  at?: string | null;
  /** Nov 2026 review (bug hunt A2): when the newest thing behind this row happened
   *  (the latest message, the failed publish, the last change, the step's due date,
   *  the request's last message). A snooze made before it no longer holds: the row
   *  key names the conversation, site or deal, so news under the same key wakes it. */
  since?: string | null;
  /** item 96: how "Clear" puts it away: an enquiry is marked read, a support request closed */
  clear?: { kind: 'enquiry' | 'support' | 'spam'; site_id: string | null; ids: string[] };
  /** builder 805: how many things the client sent since the studio last wrote (the Inbox's number) */
  waiting?: number;
  /** builder 806: a to-do's own Done (the route that owns it), for Home's button */
  task?: { kind: 'deal_task' | 'project_task'; id: string; parent_id: string };
  /** builder 812: a decision that only needs seeing is put away by marking its conversation seen */
  seen?: { thread_key: string };
  /** builder 944: a way straight to the company that can put it right, beside the row's own button */
  out?: { href: string; words: string };
  /** builder 893: the booking a "Did …'s appointment happen?" row asks about, for its They came and No-show */
  booking?: string;
}

export interface NeedsInput {
  nowIso: string;
  /** sales item 151: the studio's own day (YYYY-MM-DD, from the page's ?today=); without it, nowIso's UTC day */
  today?: string;
  /** builder item 853: the clock beside it (the page's ?tzo=), so a line from 8 PM last evening is yesterday's */
  tzo?: number;
  /** the agency's client links — only ACTIVE links feed the list */
  links: Array<{ site_id: string; status: string }>;
  /** site_id → customer name (the portfolio's names) */
  clientNames: Record<string, string>;
  /** client_id → name, for customers the portfolio does not know by site */
  namesByClient?: Record<string, string>;
  sites?: Array<{ id: string; client_id?: string | null; edition?: string; status?: string; last_published_at?: string | null; custom_domain?: string | null; domain_registrar?: string | null; domain_expires_at?: string | null;
    /** item 134: the padlock's end date, and since when the records have been right with no padlock on */
    cert_expires_at?: string | null; cert_pending_since?: string | null;
    /** item 134 (0153): what the domain shows, compared with the site's own address */
    domain_serving?: string | null;
    /** item 162 (0162): the registry's status words */
    domain_statuses?: string[] | null;
    /** builder item 553 (0355): the record that keeps the padlock off, in words, and each domain that forwards here as the daily round saw it */
    cert_blocked_by?: string | null; forward_checks?: unknown }>;
  /** builder 812: the studio's open invoices that never went out (no link, no first-sent day), each with
   *  its customer when the invoice or its deal names one; routes.ts reads them, this decides */
  unsent?: Array<{ id: string; title?: string | null; amount_cents?: number | null; due_date?: string | null; deal_id?: string | null; created_at?: string | null; status?: string | null;
    stripe_url?: string | null; first_sent_at?: string | null; link_gen?: number | null; processing_since?: string | null; payment_for?: string | null;
    recurring_id?: string | null; send_on_due?: boolean | null; customer_client_id?: string | null; customer_site_id?: string | null; deal?: string | null; contact_name?: string | null }>;
  /** sales item 210: the follow-ups written and waiting for an OK (lib/drafts.ts homeLine), as one row; null when there are none */
  drafts?: { what: string; when: string; verb: string; since: string } | null;
  /** builder 806: My to-dos (lib/my_tasks.ts, the same rows To-dos lists), each with its customer when known */
  tasks?: Array<{ kind: string; id: string; parent_id: string; title: string; due: string | null; context?: string; href: string; blocked?: boolean; site_id?: string | null; client_id?: string | null }>;
  /** builder 812: the approvals the conversations name, id → title */
  approvalTitles?: Record<string, string>;
  /** builder 806 (round ten): each open deal's next job that is the studio's move (lib/next_step.ts, the rule the
   *  client's page shows; routes.ts keeps the ones on something that happened). Absent when it couldn't be read. */
  /** sales item 374: retainers that bill less than the plans they accepted */
  plansShort?: Array<{ deal_id: string; deal_title?: string | null; contact_name?: string | null; client_id?: string | null; site_id?: string | null; key: string; agreed: string; bills: string; status: string; at?: string | null }>;
  nextJobs?: Array<{ deal_id: string; deal_title?: string | null; contact_name?: string | null; key: string; title: string; verb: string; href: string; at?: string | null }> | null;   // null: they couldn't be read
  /** review of PR 719, S7: false for a Home that doesn't read the studio's book (builder 783c reach website or none): no
   *  to-dos, money or deals were read, so an empty list never says they are all done */
  book?: boolean;
  /** /sales/receivables items — the SAME rows the roster's Outstanding column and Pipeline's tile use */
  invoices?: Array<{ id: string; title?: string; amount_cents?: number; due_date?: string | null; status?: string; state?: string; processing_since?: string | null; deal_id?: string | null; deal?: string; client_id?: string | null; customer_site_id?: string | null; created_at?: string | null }>;
  /** the ledger's lines about invoice reminders: period 'invremind:<invoice id>[:slot]', what it says, and when */
  reminders?: Array<{ period: string; at: string; body?: string | null }>;
  /** presence_form_submissions status=new spam=false, on the clients' sites */
  enquiries?: Array<{ id: string; site_id: string; name?: string | null; email?: string | null; form_kind?: string | null; created_at?: string | null }>;
  /** builder item 1442: what the spam checks held back this week and nobody has looked at, a site each (lib/spam_week.ts) */
  spam?: SpamWeek[];
  /** builder item 516: bookings waiting for a yes on the clients' sites (presence_appointments
   *  status=pending, still to come) */
  bookings?: WaitingBooking[];
  /** open / in-progress support requests on the studio's own site */
  // client_id: the write-time stamp (or one healed from the requester's sign-in);
  // requester_name / requester_email: who wrote, when no customer could be named (the contact's name first)
  support?: Array<{ id: string; subject?: string | null; project_id?: string | null; client_id?: string | null; requester_email?: string | null; requester_name?: string | null; created_at?: string | null; updated_at?: string | null; last_activity_at?: string | null }>;
  /** the studio's active service links: project → customer */
  serviceLinks?: Array<{ project_id: string | null; customer_client_id: string | null; customer_site_id: string | null }>;
  /** the studio's own deals (open stages) with their next step */
  deals?: Array<{ id: string; title?: string; stage?: string; next_step?: string | null; next_step_at?: string | null; contact_name?: string | null; converted_client_id?: string | null; converted_site_id?: string | null }>;
  /** presence_publishes rows, newest first per site (the helper keeps the latest) */
  publishes?: Array<{ site_id: string; status: string; created_at?: string | null; error_text?: string | null }>;
  /** presence_connections rows — only degraded statuses matter */
  connections?: Array<{ site_id: string; provider_key: string; status: string }>;
  evidence?: Array<{ site_id: string; type: string; severity: string; human: string }>;
  plans?: Array<{ id?: string; site_id: string; title: string; status: string }>;
  lastChange?: Record<string, string>;
  /** builder item 588: publishes set for later and still waiting (kind publish), with the site's
   *  time zone for saying when */
  scheduled?: Array<{ site_id: string; scheduled_for: string; created_at?: string | null; tz?: string | null }>;
  /** Sales review item 11 (Nov 2026): the studio site's OWN Inbox rows
   *  (routes/workspace.ts buildPortalFeed — the very rows the Inbox lists), so
   *  Home, the bell and the Inbox name one set of things. Each becomes one row
   *  here, except the nudges ABOUT a thing already listed (see SKIP below). */
  own?: {
    site_id?: string | null;
    enquiries?: Array<{ id: string; name?: string | null; email?: string | null; form_kind?: string | null; status?: string | null; tier?: string | null; created_at?: string | null }>;
    messages?: Array<{ type?: string | null; tier?: string | null; client_id?: string | null; client?: string | null; project?: string | null; project_id?: string | null; count?: number | null; created_at?: string | null; href?: string | null; thread_key?: string | null;
      /** builder 805 + 812: what the client sent since the studio's last word (lib/inbox_feed.ts), when this reader last
       *  opened the conversation, and the customer's own site */
      asks?: { messages?: number; files?: number; decisions?: Array<{ approval_id?: string; decision?: string; at?: string }>; waiting?: number; newest?: string; sent_files?: Array<{ title?: string; media_id?: string | null }> } | null; seen_at?: string | null; customer_site_id?: string | null }>;
    /** `deal_id`: the deal the line is about, when that can be told (lib/notice_deal.ts, sales item 482) */
    notices?: Array<{ id?: string | null; kind?: string | null; period?: string | null; headline?: string | null; body?: string | null; href?: string | null; tier?: string | null; deal_id?: string | null }>;
    /** the deals those notices name (id → the deal now), so a notice about a deal
     *  since converted, lost or deleted is not a row (dealNoticeIds / staleDealNotices) */
    deals?: Record<string, { stage?: string | null; converted_client_id?: string | null; converted_at?: string | null; deleted_at?: string | null; contact_name?: string | null }>;   // sales item 298: who each deal is with
  };
  /** Home's Snooze (bold redesign, sales item 70): row key → when it wakes (ISO).
   *  A row asleep at nowIso leaves the list, the total (the bell) and the
   *  roster's Next, and travels under `snoozed` instead. */
  snoozed?: Record<string, string>;
  /** row key → when it was snoozed (ISO); a row whose `since` is later is awake (A2) */
  snoozedAt?: Record<string, string>;
  /** Builder list item 126: client sites the studio turned off on Home and the bell
   *  (lib/site_notify.ts). Their visitors' enquiries leave the list; what is owed, what
   *  is broken and what a client wrote never do. */
  quiet?: string[];
  /** Builder item 358: the host's plan (lib/netlify.ts readHostPlan), read for platform staff only:
   *  the hosting account is the platform's. Paused is the list's first row; 75% used joins the account rows. */
  hosting?: HostPlanRead | null;
  /** Builder item 460: server crashes since yesterday (ops_errors, the last 24 hours), read for
   *  platform staff only: the server is the platform's. Above 0 it is one of the account rows. */
  crashes?: number | null;
  /** builder item 754: the daily outside copy of the database is late, for platform staff; null for everyone else */
  lateCopy?: { gap: string; what: string } | null;   // builder item 1210: or of the uploaded files, or of both
  // accepted and deliberately IGNORED — the point of this list
  moments?: unknown[]; opportunities?: unknown[]; reviewReports?: unknown[]; brandReports?: unknown[];
}

export const NEEDS_YOU_CAP = 8;
/** rows beyond the cap still travel (for "+N more") up to this many */
export const NEEDS_YOU_REST = 40;
export { DOMAIN_SOON_DAYS, PADLOCK_SOON_DAYS, PADLOCK_STUCK_HOURS, daysBetween, shortDate } from './needs_dates.ts';   // round ten: their own small file (needs_dates.ts)
export const MONEY_SOON_DAYS = 7;

/** Builder item 588: when a publish set for later goes, in the site's own time: "at 11:10 PM",
 *  "tomorrow at 9:00 AM" or "on Mon, Dec 7 at 9:00 AM". '' for a time that can't be read. Pure. */
export function publishTimeWords(atIso: string, tz: string | null | undefined, nowIso: string): string {
  const at = new Date(atIso), now = new Date(nowIso);
  if (Number.isNaN(at.getTime()) || Number.isNaN(now.getTime())) return '';
  let zone = tz || 'America/Los_Angeles';
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch { zone = 'America/Los_Angeles'; }
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(at).replace(/[\u202f\u00a0]/g, ' ');   // newer ICU puts a narrow space before PM
  const gap = daysBetween(day(now), day(at));
  if (gap === 0) return `at ${time}`;
  if (gap === 1) return `tomorrow at ${time}`;
  return `on ${new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric' }).format(at)} at ${time}`;
}
/** "today" · "yesterday" · "3 days ago" · "3 weeks ago" · "2 months ago" · "over a year ago".
 *  Item 96: beyond two weeks it said only the date ("Aug 8"), so an enquiry from
 *  August sat in Needs you looking as fresh as last week's. Item 853: by the reader's own day, given their clock. */
export function ago(s: unknown, todayYmd: string, tzo?: number | null): string {
  const d = daysBetween(dayFor(s, tzo), todayYmd);
  if (d === null) return '';
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d <= 14) return `${d} days ago`;
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`;
  if (d < 365) return `${Math.floor(d / 30)} months ago`;
  return 'over a year ago';
}
/** item 96: a waiting enquiry or support request this many days old can be cleared from Home */
export const OLD_DAYS = 30;
// sales item 343 (L01 #4): cents shown when there are any. $49.50 read "$50" and 49 cents "$0"
export const money = (cents: unknown) => { const c = Math.round(Number(cents) || 0), a = Math.abs(c); return (c < 0 ? '-' : '') + '$' + Math.floor(a / 100).toLocaleString('en-US') + (a % 100 ? '.' + String(a % 100).padStart(2, '0') : ''); };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const PROVIDER_LABEL: Record<string, string> = { google_search_console: 'Google Search Console', gsc: 'Google Search Console', ga4: 'Google Analytics', google_analytics: 'Google Analytics', google_business: 'Google Business Profile', gbp: 'Google Business Profile', stripe: 'Stripe', mailchimp: 'Mailchimp' };
const providerLabel = (k: string) => PROVIDER_LABEL[k] || k.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Builder 812: a clean approval the studio hasn't seen stays on the list this many days at most. */
export const APPROVAL_NEW_DAYS = 14;
type OwnMessage = NonNullable<NonNullable<NeedsInput['own']>['messages']>[number];
/** Builder 805 + 812: what the client sent since the studio's last word, in a few words after their name:
 *  "sent you 2 messages and a file", "asked for changes to “Homepage”", "approved “Homepage”". Builder 837: a file
 *  goes by its name, "sent you a message and “menu.pdf”"; past two, the newest two and how many more. Pure. */
export function askWords(asks: { messages?: number; files?: number; decisions?: Array<{ approval_id?: string; decision?: string; at?: string }>; sent_files?: Array<{ title?: string }> }, approved: Array<{ approval_id?: string }>, titles: Record<string, string>): string {
  const n = (x: unknown) => Math.max(0, Math.floor(Number(x) || 0));
  const one = (k: number, w: string) => (k === 1 ? `a ${w}` : `${k} ${w}s`);
  const named = (list: Array<{ approval_id?: string }>) => {
    if (list.length !== 1) return `${list.length} things`;
    const t = String(titles[String(list[0].approval_id || '')] || '').trim();
    return t ? `“${t}”` : 'what you sent';
  };
  const parts: string[] = [];
  const decided = (asks.decisions || []).filter((d) => d && d.decision);
  const changes = decided.filter((d) => d.decision === 'changes_requested'), noes = decided.filter((d) => d.decision === 'rejected');
  if (changes.length) parts.push(`asked for changes to ${named(changes)}`);
  if (noes.length) parts.push(`said no to ${named(noes)}`);
  const other = decided.filter((d) => d.decision !== 'approved' && d.decision !== 'changes_requested' && d.decision !== 'rejected');
  if (other.length) parts.push(`answered ${named(other)}`);   // review N3: a decision of a kind not named here yet still says something
  const files = n(asks.files), names = (asks.sent_files || []).map((f) => String(f?.title || '').trim()).filter(Boolean).slice(0, Math.min(files, 2)).map((t) => `“${t.length > 40 ? t.slice(0, 39).trimEnd() + '…' : t}”`);
  const rest = files - names.length;
  const fileWords = !files ? [] : !names.length ? [one(files, 'file')] : rest > 0 ? [...names, `${rest} more ${rest === 1 ? 'file' : 'files'}`] : names;
  const sent = [n(asks.messages) ? one(n(asks.messages), 'message') : '', ...fileWords].filter(Boolean);
  if (sent.length) parts.push(`sent you ${sent.length > 1 ? `${sent.slice(0, -1).join(', ')} and ${sent[sent.length - 1]}` : sent[0]}`);
  if (approved.length) parts.push(`approved ${named(approved)}`);
  if (parts.length > 2) return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return parts.join(' and ');
}

/** The whole list, in the fixed order above. Every row names a customer and
 *  carries exactly one verb. Archived clients never appear. */
export function buildNeedsYou(i: NeedsInput): NeedsRow[] {
  const today = i.today || ymdOf(i.nowIso) || '';
  const active = new Set((i.links || []).filter((l) => l.status === 'active').map((l) => l.site_id));
  const archivedSites = new Set((i.links || []).filter((l) => l.status === 'archived' || l.status === 'trashed').map((l) => l.site_id));   // item 154: a trashed site asks for nothing
  const names = i.clientNames || {};
  const byClient = i.namesByClient || {};
  const nameOf = (siteId?: string | null, clientId?: string | null, fallback = 'A customer') =>
    (siteId && names[siteId]) || (clientId && byClient[clientId]) || fallback;
  const sc = (siteId: string | null) => (siteId ? '?client=' + encodeURIComponent(siteId) : '');
  // builder item 517: the customer behind a client site, so a row from their site is theirs (the
  // Inbox's client filter, Customers' Needs you filter and the roster find them by it too)
  const clientOfSite = new Map((i.sites || []).filter((x) => x && x.id && x.client_id).map((x) => [String(x.id), String(x.client_id)]));
  // builder 805: and back, a customer's own site from their client id (the active ones), so a row that knows only the
  // customer (a conversation, an invoice, a to-do) is still theirs on the roster, in Plan my week and in their Messages
  const siteOfClient = new Map<string, string>();
  for (const [sid, cid] of clientOfSite) if (active.has(sid) && !siteOfClient.has(cid)) siteOfClient.set(cid, sid);
  const siteFor = (siteId?: string | null, clientId?: string | null) => (siteId && !archivedSites.has(siteId) ? siteId : null) || (clientId ? siteOfClient.get(String(clientId)) || null : null);
  const out: NeedsRow[] = [];
  const seen = new Set<string>();
  const push = (r: NeedsRow) => { if (!seen.has(r.key)) { seen.add(r.key); out.push(r); } };
  // builder item 358: the hosting account paused (nothing publishes, so first) or 75% used (with the account rows);
  // item 526: red (the credits run out within a week, or 90% used) comes first too, since at zero every site pauses
  const host = hostingNeed(i.hosting);
  const hostRow: NeedsRow | null = host ? { key: host.key, kind: 'account', site_id: null, client_id: null, name: 'The hosting account', what: host.what, when: host.when, verb: 'Open', href: '/admin-health.html#behind' } : null;
  if (hostRow && (host!.key.endsWith(':paused') || host!.key.endsWith(':act'))) push(hostRow);

  // ── sales item 210: messages already written, one row for all of them, each sent on its own press from the list it opens ──
  if (i.drafts) push({ key: 'drafts:own', kind: 'drafts', site_id: null, client_id: null, name: 'Drafts for your OK', what: i.drafts.what, when: i.drafts.when, verb: i.drafts.verb, href: '/agency.html#drafts', since: i.drafts.since });

  // ── a. money: overdue first (most overdue at the top), then due within 7 days ──
  {
    const remindedToday = new Map<string, boolean>();   // the invoice, and whether its reminder may only have gone (sales item 422)
    for (const r of i.reminders || []) {
      const d = daysBetween(dayFor(r.at, i.tzo), today);
      const said = reminderLine(r.period, r.body);   // null for a reminder that didn't send, a late fee, "Send it?"
      if (d !== null && d <= 0 && said) remindedToday.set(said.id, said.maybe && remindedToday.get(said.id) !== false);
    }
    type Inv = NonNullable<NeedsInput['invoices']>[number] & { _days: number | null };
    const open: Inv[] = (i.invoices || [])
      .filter((v) => String(v.status || 'open') === 'open' && !v.processing_since && v.state !== 'processing' && v.state !== 'paid')
      .filter((v) => !(v.customer_site_id && archivedSites.has(v.customer_site_id)))
      .map((v) => ({ ...v, _days: daysBetween(today, v.due_date) }));   // negative = overdue
    const overdue = open.filter((v) => v._days !== null && v._days < 0).sort((a, b) => (a._days as number) - (b._days as number));
    const soon = open.filter((v) => v._days !== null && v._days >= 0 && v._days <= MONEY_SOON_DAYS).sort((a, b) => (a._days as number) - (b._days as number));
    for (const v of [...overdue, ...soon]) {
      const d = v._days as number;
      const what = d < 0 ? `invoice ${money(v.amount_cents)} is overdue by ${plural(-d, 'day')}`
        : d === 0 ? `invoice ${money(v.amount_cents)} is due today`
        : `invoice ${money(v.amount_cents)} is due ${shortDate(v.due_date)}`;
      const reminded = remindedToday.get(String(v.id)) === false;
      const when = reminded ? 'Reminder went out today · no payment yet'
        : remindedToday.has(String(v.id)) ? 'A reminder may have gone today · no payment yet'
        : v.created_at ? `Sent ${shortDate(v.created_at)} · no payment yet` : 'No payment yet';
      const siteId = v.customer_site_id || null;
      const href = v.deal_id
        ? `/crm.html?deal=${encodeURIComponent(String(v.deal_id))}${reminded ? '' : '&tab=billing'}`
        : `/crm.html${siteId ? sc(siteId) + '&tab=billing' : (v.client_id ? '?client_id=' + encodeURIComponent(String(v.client_id)) + '&tab=billing' : '')}`;
      push({ key: `money:${v.id}`, kind: 'money', site_id: siteId, client_id: v.client_id || null,
        name: nameOf(siteId, v.client_id, v.deal || 'A customer'), what, when,
        verb: reminded || !v.deal_id ? 'Customer details' : 'Resend', href });   // builder item 800: it said "Open record"
    }
  }

  // ── a2. builder 812: an invoice written but not sent yet. It owes nothing until it goes, so the money rows
  //       above leave it out, and it sat on its deal unseen. Send opens it where Send is pressed; nothing is
  //       sent from here. A plan part set to go by itself, and a repeating invoice (it sends itself), aren't asked
  //       about; the morning "Send it?" reminder for a dated one is this row's (ownNotices leaves it out). ──
  for (const v of [...(i.unsent || [])].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))) {
    if (!v || !v.id || !invoiceNotSent({ ...v, status: v.status || 'open' }) || v.recurring_id || v.send_on_due === true || v.payment_for) continue;
    if (v.customer_site_id && archivedSites.has(v.customer_site_id)) continue;
    const siteId = siteFor(v.customer_site_id, v.customer_client_id);
    push({ key: `unsent:${v.id}`, kind: 'unsent', site_id: siteId, client_id: v.customer_client_id || (siteId ? clientOfSite.get(siteId) || null : null),
      name: nameOf(siteId, v.customer_client_id, String(v.contact_name || v.deal || '').trim() || 'A customer'),
      what: notSentWords({ amount: money(v.amount_cents), name: v.title, due: v.due_date ? shortDate(v.due_date) : null }),   // builder 818: with its name and due day, as the Inbox says it
      when: v.created_at ? `Written ${shortDate(v.created_at)}` : '',
      verb: 'Send', href: v.deal_id ? `/crm.html?deal=${encodeURIComponent(String(v.deal_id))}&tab=billing` : '/invoices.html',
      at: v.created_at || null, since: v.created_at || null });
  }

  // ── b. unanswered enquiries on the clients' sites (oldest first); none from a site the
  //      studio turned off (item 126) ──
  const quiet = new Set((i.quiet || []).map((x) => String(x).toLowerCase()));
  for (const e of [...(i.enquiries || [])].filter((e) => enquiryWaitsForReply(e as { status?: string | null; spam?: boolean | null }) && active.has(e.site_id) && !quiet.has(String(e.site_id).toLowerCase())).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))) {
    const who = String(e.name || e.email || '').trim() || 'a visitor';
    const kind = String(e.form_kind || '').trim();
    push({ key: `enquiry:${e.id}`, kind: 'enquiry', site_id: e.site_id, client_id: clientOfSite.get(String(e.site_id)) || null, name: nameOf(e.site_id, null),
      what: `new enquiry from ${who}`, when: [ago(e.created_at, today, i.tzo), kind ? `${kind} form` : ''].filter(Boolean).join(' · ').replace(/^\w/, (c) => c.toUpperCase()),
      verb: 'Reply', href: `/inbox.html${sc(e.site_id)}#enquiries?sel=lead:${encodeURIComponent(e.id)}`,
      at: e.created_at || null, clear: { kind: 'enquiry', site_id: e.site_id, ids: [String(e.id)] } });
  }

  // ── b2. the studio's OWN new enquiries — one row per person, as the Inbox
  //      groups them (three messages from one sender are one conversation) ──
  {
    type Enq = NonNullable<NonNullable<NeedsInput['own']>['enquiries']>[number];
    const groups = new Map<string, Enq[]>();
    for (const e of (i.own?.enquiries || [])) {
      if (String(e.status || 'new') !== 'new' || (e.tier && e.tier !== 'needs_you')) continue;
      const k = String(e.email || '').trim().toLowerCase() || String(e.name || '').trim().toLowerCase() || String(e.id);
      const g = groups.get(k) || []; g.push(e); groups.set(k, g);
    }
    const ordered = [...groups.values()].map((g) => g.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))))
      .sort((a, b) => String(a[a.length - 1].created_at || '').localeCompare(String(b[b.length - 1].created_at || '')));   // the longest wait first
    for (const g of ordered) {
      const newest = g[0];
      const who = String(newest.name || newest.email || '').trim() || 'Someone';
      const kind = String(newest.form_kind || '').trim();
      const noun = kind === 'quote' ? 'quote request' : kind === 'booking' ? 'booking request' : 'enquiry';
      push({ key: `enquiry:own:${newest.id}`, kind: 'enquiry', site_id: null, client_id: null, name: who,
        what: g.length > 1 ? `${g.length} new ${noun === 'enquiry' ? 'enquiries' : noun + 's'} through your website` : `new ${noun} through your website`,
        when: ago(g[g.length - 1].created_at, today, i.tzo).replace(/^\w/, (c) => c.toUpperCase()),
        verb: 'Reply', href: `/inbox.html#enquiries?sel=lead:${encodeURIComponent(String(newest.id))}`,
        at: g[g.length - 1].created_at || null, clear: { kind: 'enquiry', site_id: null, ids: g.map((x) => String(x.id)) } });
    }
  }

  // ── b3. bookings waiting for a yes on the clients' sites (builder item 516): a request nobody
  //      confirms is a lost customer, so it is a row until it is confirmed or declined (it was
  //      only news before). Oldest first; none from a site the studio turned off. The studio's
  //      own site's bookings are already rows (its new_booking notices, section h, cleared once decided) ──
  //      The rule itself lives in lib/client_site_needs.ts (bookingWaitsForYes), shared with the
  //      reminder the morning after and, by plan, the studio's Inbox (item 517).
  const nowMs = Date.parse(i.nowIso);
  for (const b of [...(i.bookings || [])].sort((a, b2) => String(a.created_at || '').localeCompare(String(b2.created_at || '')))) {
    if (!bookingWaitsForYes(b, nowMs) || !active.has(b.site_id) || quiet.has(String(b.site_id).toLowerCase())) continue;
    const w = waitingBookingWords(b);
    push({ key: `booking:${b.id}`, kind: 'booking', site_id: b.site_id, client_id: clientOfSite.get(String(b.site_id)) || null, name: nameOf(b.site_id, null),
      what: w.what,
      when: [w.slot ? `For ${w.slot}` : '', ago(b.created_at, today, i.tzo) ? `asked ${ago(b.created_at, today, i.tzo)}` : ''].filter(Boolean).join(' · ').replace(/^\w/, (c) => c.toUpperCase()),
      verb: 'Confirm', href: `/presence.html${sc(b.site_id)}#bookings`, at: b.created_at || null, since: b.created_at || null });
  }

  // ── c. open support requests (oldest first), mapped to the customer by their
  //    stamp first, then by project; one that names nobody shows who wrote ──
  {
    const custByProject = new Map<string, { client_id: string | null; site_id: string | null }>();
    const siteByClient = new Map<string, string>();
    for (const l of i.serviceLinks || []) {
      if (l.project_id) custByProject.set(String(l.project_id), { client_id: l.customer_client_id || null, site_id: l.customer_site_id || null });
      if (l.customer_client_id && l.customer_site_id && !siteByClient.has(String(l.customer_client_id))) siteByClient.set(String(l.customer_client_id), String(l.customer_site_id));
    }
    const rows = [...(i.support || [])].sort((a, b) => String(a.created_at || a.updated_at || '').localeCompare(String(b.created_at || b.updated_at || '')));
    for (const s of rows) {
      const stamped = s.client_id ? { client_id: String(s.client_id), site_id: siteByClient.get(String(s.client_id)) || null } : null;
      const cust = stamped || custByProject.get(String(s.project_id || '')) || { client_id: null, site_id: null };
      if (cust.site_id && archivedSites.has(cust.site_id)) continue;
      const subject = String(s.subject || '').trim();
      push({ key: `support:${s.id}`, kind: 'support', site_id: cust.site_id, client_id: cust.client_id, name: nameOf(cust.site_id, cust.client_id, String(s.requester_name || s.requester_email || '').trim() || 'A customer'),
        what: subject ? `support request: ${subject}` : 'has an open support request',
        when: `Opened ${ago(s.created_at || s.updated_at, today, i.tzo) || 'recently'}`,
        verb: 'Reply', href: `/inbox.html#support?sel=sup:${encodeURIComponent(s.id)}`,
        at: s.last_activity_at ?? null, since: s.last_activity_at ?? null, clear: { kind: 'support', site_id: null, ids: [String(s.id)] } });   // old = no message for a month (routes.ts reads it); unknown = never old
    }
  }

  // ── c2. client conversations waiting on the studio (the Inbox's own rows). Builder 805: the words say what the
  //       client sent since the studio last wrote ("sent you 2 messages"), the number the Inbox and the client's
  //       own Messages show; it said "N messages are waiting" with N every line of the conversation, the studio's
  //       own included. Builder 812: a file reads as a file, a change request as one, and a clean approval (which
  //       waits for no reply) is a row too until the studio has seen it, for two weeks at most. ──
  // builder 837: a client's projects share one row (the key below), so a file opens from it only when nothing waits on another project
  const threadOf = (m: { thread_key?: string | null; client_id?: string | null; project?: string | null }) => String(m.thread_key || m.client_id || m.project || '');
  const waitingOn = new Map<string, number>();
  // builder 847: and so does the line. It worded the newest project's only, though the Inbox adds them all up.
  const allOf = new Map<string, { asks: NonNullable<OwnMessage['asks']>; approved: Array<{ approval_id?: string; at?: string }>; first: OwnMessage }>();
  const newestFirst = (a: { at?: string }, b: { at?: string }) => (Date.parse(String(b.at || '')) || 0) - (Date.parse(String(a.at || '')) || 0);
  const approvedNewOf = (m: OwnMessage) => {
    const seenMs = m.seen_at ? Date.parse(String(m.seen_at)) : NaN;   // review N1: moments compared as moments (+00:00 and Z alike)
    return (m.asks?.decisions || []).filter((d) => { const t = Date.parse(String(d?.at || '')); return !!d && d.decision === 'approved' && Number.isFinite(t) && (!Number.isFinite(seenMs) || t > seenMs) && t >= nowMs - APPROVAL_NEW_DAYS * 86_400_000; });
  };
  for (const m of (i.own?.messages || [])) {
    if (String(m.type || '') !== 'message' || !m.asks || typeof m.asks !== 'object') continue;
    const waits = m.tier === 'needs_you', approved = approvedNewOf(m), a = m.asks;
    if (!waits && !approved.length) continue;
    const g = allOf.get(threadOf(m)) || { asks: { messages: 0, files: 0, waiting: 0, decisions: [], sent_files: [] }, approved: [], first: m };
    if (waits) {
      g.asks.messages = (Number(g.asks.messages) || 0) + (Number(a.messages) || 0); g.asks.files = (Number(g.asks.files) || 0) + (Number(a.files) || 0); g.asks.waiting = (Number(g.asks.waiting) || 0) + (Number(a.waiting) || 0);
      g.asks.sent_files = [...(g.asks.sent_files || []), ...(a.sent_files || [])];
      g.asks.decisions = [...(g.asks.decisions || []), ...(a.decisions || [])].sort(newestFirst);
      if (String(a.newest || '') > String(g.asks.newest || '')) g.asks.newest = a.newest;
      if (g.first.tier !== 'needs_you') g.first = m;   // the row is the one that waits for a reply
    }
    g.approved = [...g.approved, ...approved].sort(newestFirst);
    allOf.set(threadOf(m), g);
  }
  for (const m of (i.own?.messages || [])) if (String(m.type || '') === 'message' && m.tier === 'needs_you') waitingOn.set(threadOf(m), (waitingOn.get(threadOf(m)) || 0) + 1);
  for (const m of (i.own?.messages || [])) {
    if (String(m.type || '') !== 'message') continue;
    const all = m.asks && typeof m.asks === 'object' ? allOf.get(threadOf(m)) : undefined;
    if (all && all.first !== m) continue;   // builder 847: one row a client, worded from every project
    const asks = all ? all.asks : null;
    const approvedNew = all ? all.approved : [];
    const replyWaits = m.tier === 'needs_you';
    if (!replyWaits && !approvedNew.length) continue;
    const tk = threadOf(m);
    const siteId = siteFor(m.customer_site_id, m.client_id);
    const words = asks ? askWords(asks, approvedNew, i.approvalTitles || {}) : '';
    const pid = String(m.project_id || '');
    // builder 837: one file and nothing else waiting, and the row opens the file; more, and it opens the conversation, where each has its line
    const oneFile = replyWaits && waitingOn.get(tk) === 1 && Number(asks?.files) === 1 && !Number(asks?.messages) && !approvedNew.length && !(asks?.decisions || []).some((d) => d && d.decision && d.decision !== 'approved');
    const fileHref = oneFile ? clientFileHref(asks?.sent_files?.[0]?.media_id, pid) : null;
    push({ key: `message:${tk}`, kind: 'message', site_id: siteId, client_id: m.client_id || null,
      // sales item 285: the name every page gives them, the business first; the conversation's own is the stored one, often the person
      name: nameOf(siteId, m.client_id || null, String(m.client || m.project || '').trim() || 'A customer'),
      what: words || (Number(m.count || 0) > 1 && !asks ? `${Number(m.count)} messages are waiting for your reply` : 'is waiting for your reply'),
      when: ago((replyWaits ? asks?.newest : approvedNew[0]?.at) || m.created_at, today, i.tzo).replace(/^\w/, (c) => c.toUpperCase()),
      verb: replyWaits && !fileHref ? 'Reply' : 'Open',
      href: fileHref || (replyWaits || !pid ? String(m.href || '/inbox.html') : `/crm.html?project=${encodeURIComponent(pid)}&tab=delivery`),
      since: (asks?.newest || m.created_at) || null,
      ...(asks ? { waiting: Number(asks.waiting) || 0 } : {}),
      ...(!replyWaits && /^client:/.test(String(m.thread_key || '')) ? { seen: { thread_key: String(m.thread_key) } } : {}) });
  }

  // ── d. deals whose next step is past its date (most late first) ──
  {
    const OPEN = new Set<string>(OPEN_DEAL_STAGES);
    const late = (i.deals || [])
      // open stages only; a step the deal has outgrown (signed → "sign the
      // contract") is already cleared by routes/sales.ts via nextStepStaleAfter
      .filter((d) => OPEN.has(String(d.stage || '')) && String(d.next_step || '').trim())
      .map((d) => ({ d, days: daysBetween(d.next_step_at, today) }))
      .filter((x) => x.days !== null && (x.days as number) >= 0)   // builder 806: due today too, as My to-dos and To-dos say
      .sort((a, b) => (b.days as number) - (a.days as number));
    for (const { d, days } of late) {
      const siteId = d.converted_site_id || null;
      const name = nameOf(siteId, d.converted_client_id, String(d.contact_name || d.title || 'A deal'));
      push({ key: `deal:${d.id}`, kind: 'deal', site_id: siteId, client_id: d.converted_client_id || null, name,
        what: days === 0 ? `next step “${String(d.next_step).trim()}” is due today` : `next step “${String(d.next_step).trim()}” is ${plural(days as number, 'day')} late`,
        when: `On the deal${d.title ? ' ' + d.title : ''} · due ${shortDate(d.next_step_at)}`,
        verb: 'Open deal', href: `/crm.html?deal=${encodeURIComponent(d.id)}`, since: d.next_step_at || null });
    }
  }

  // ── d1. builder 806: a to-do or a project step due today or late (My to-dos, the same rows To-dos lists), with
  //       its own Done. A deal's next step is row d. A blocked step can't be ticked from here: it opens. ──
  {
    const due = (i.tasks || []).filter((t) => t && t.id && (t.kind === 'deal_task' || t.kind === 'project_task') && String(t.title || '').trim())
      .map((t) => ({ t, days: daysBetween(today, t.due) }))
      .filter((x) => x.days !== null && (x.days as number) <= 0)
      .sort((a, b) => (a.days as number) - (b.days as number) || String(a.t.title).localeCompare(String(b.t.title)));
    for (const { t, days } of due) {
      const step = t.kind === 'project_task';
      const siteId = siteFor(t.site_id, t.client_id);
      push({ key: `${step ? 'ptask' : 'task'}:${t.id}`, kind: 'task', site_id: siteId, client_id: t.client_id || (siteId ? clientOfSite.get(siteId) || null : null),
        name: nameOf(siteId, t.client_id, String(t.context || '').trim() || 'Your to-dos'),
        what: String(t.title).trim(), when: days === 0 ? 'Due today' : `${plural(-(days as number), 'day')} late`,
        verb: t.blocked ? 'Open' : 'Done', href: String(t.href || '/todos.html'),
        ...(t.blocked ? {} : { task: { kind: t.kind as 'deal_task' | 'project_task', id: String(t.id), parent_id: String(t.parent_id || '') } }) });
    }
  }

  // ── d2. a deal that is waiting on the studio's next move: signed (make them a
  //      customer), accepted (send the agreement), or gone quiet ──
  // sales item 298: the row is named by the person the deal is with, when the deal says, with the deal's
  // title beside the day; a title in the name's place read as a person, with the title's initials
  const withWho = (dealId: string, title: string, when: string): { name: string; when: string; named: boolean } => {
    const who = String(i.own?.deals?.[String(dealId).toLowerCase()]?.contact_name || '').trim();
    return who ? { name: who, when: title && title !== 'A deal' ? title : when, named: true } : { name: title, when, named: false };
  };
  const row = (o: Omit<NeedsRow, 'name' | 'when'>, w: { name: string; when: string }): NeedsRow => ({ ...o, name: w.name, when: w.when }) as NeedsRow;
  // round ten (builder 806): a deal's next job, in the words its own page shows, keyed on the deal and the job so a
  // snooze wakes when the job changes. A deal with one has no "accepted" or "signed" notice row besides.
  const nextDeals = new Set<string>();
  const depositOf = new Map<string, { key: string; title: string }>();   // sales item 541: signed, and building waits for the deposit
  const saysAnother = new Set<string>();   // the deals whose next job already says they accepted another proposal
  // sales item 370 (with money-r10): a plan they chose rides along, from the acceptance notice's own words
  const planOf = new Map<string, string>();
  for (const n of ownNotices(i)) {
    const mm = /^accepted:(.+)$/.exec(String(n.period || ''));
    if (String(n.kind || '') === 'deal_signed' && mm && /set up the retainer/i.test(String(n.body || ''))) planOf.set(mm[1].toLowerCase(), (/(\$[\d,]+(?:\.\d{1,2})?) a (month|year)/.exec(String(n.body || '')) || [''])[0]);
  }
  for (const j of i.nextJobs || []) {
    if (!j || !j.deal_id || !j.key) continue;
    const title = String(j.deal_title || '').trim() || 'A deal', who = String(j.contact_name || '').trim();
    const dk = String(j.deal_id).toLowerCase(), plan = planOf.get(dk);
    if (DEPOSIT_HELD.test(j.key)) { depositOf.set(dk, j); continue; }
    nextDeals.add(dk); if (/another proposal/.test(String(j.title || ''))) saysAnother.add(dk);
    push({ key: `next:${j.deal_id}:${j.key}`, kind: 'deal', site_id: null, client_id: null, name: who || title,
      what: String(j.title || '').replace(/^\w/, (c) => c.toLowerCase()),
      when: [who ? title : '', plan !== undefined && j.key.startsWith('agreement:') ? `Set up the ${plan ? plan + ' ' : ''}retainer too` : ''].filter(Boolean).join(' · '),
      verb: String(j.verb || 'Open'), href: String(j.href || `/crm.html?deal=${encodeURIComponent(j.deal_id)}`), since: j.at || null });
  }
  // sales item 374: a plan accepted while a retainer runs is never billed by itself. The deal says what to do about it;
  // keyed on the figures, so a snoozed row comes back when either changes
  for (const p of i.plansShort || []) {
    if (!p || !p.deal_id || (p.site_id && archivedSites.has(p.site_id))) continue;
    const siteId = siteFor(p.site_id, p.client_id), title = String(p.deal_title || '').trim() || 'A deal';
    const name = nameOf(siteId, p.client_id, String(p.contact_name || '').trim() || title);
    push({ key: `planshort:${p.deal_id}:${p.key}`, kind: 'deal', site_id: siteId, client_id: p.client_id || null, name,
      what: `agreed to ${p.agreed}, and the retainer bills ${p.bills}`, when: name === title ? 'Change the amount on their deal' : title,
      verb: p.status === 'active' || p.status === 'trialing' ? 'Change it' : 'Open deal',
      href: `/pipeline.html?deal=${encodeURIComponent(p.deal_id)}&dtab=billing`, since: p.at || null });
  }
  for (const n of ownNotices(i)) {
    const kind = String(n.kind || ''); const p = String(n.period || ''); const head = String(n.headline || '').trim();
    let m: RegExpExecArray | null;
    if (kind === 'deal_signed' && (m = /^(signed|accepted):(.+)$/.exec(p))) {
      const signed = m[1] === 'signed'; const dealId = m[2];
      // round ten: its next job is the row, unless they accepted another proposal and the job is about something else (sales item 371)
      const dk = dealId.toLowerCase();
      if (nextDeals.has(dk) && (signed || saysAnother.has(dk) || !/^They accepted another proposal/.test(head))) continue;
      const title = head.replace(/^Agreement signed — (?:ready to (?:convert|start building)\s*)?/, '').replace(/^(?:Proposal accepted|They accepted another proposal|They signed another agreement) —\s*/, '').trim() || 'A deal';
      // sales item 371: a second yes says it is one, and a deal already a customer's has nothing to start
      const again = /^They (?:accepted another proposal|signed another agreement)/.test(head), started = !!i.own?.deals?.[dealId.toLowerCase()]?.converted_client_id;
      // sales item 370 (round ten, with money-r10): a proposal accepted with a monthly or yearly plan says so, as the
      // notice's own words do ("Set up the retainer from the deal"); it read "send the agreement", and the retainer
      // was asked for nowhere
      const plan = !signed && /set up the retainer/i.test(String(n.body || '')) ? (/(\$[\d,]+(?:\.\d{1,2})?) a (month|year)/.exec(String(n.body || '')) || [''])[0] || 'a' : '';
      // sales item 541: while the deposit waits, the row says what the deal says. Late or not sent, that invoice is a row of its
      // own, in the deal's words too. Next steps nobody could read: they signed, and no more than that
      const held = signed && !started ? depositOf.get(dk) : undefined, asDeal = (what: string, verb: string, more: string): void => push(row({ key: `deal:signed:${dealId}`, kind: 'deal', site_id: null, client_id: null, what, verb, href: `/pipeline.html?deal=${encodeURIComponent(dealId)}${more}` }, withWho(dealId, title, 'Agreement signed')));
      if (held) { if (/^deposit:(?:deposit|paying)$/.test(held.key)) asDeal(held.title.replace(/^\w/, (c) => c.toLowerCase()), 'See the invoice', '&dtab=billing'); continue; }
      if (signed && !started && i.nextJobs === null) { asDeal(`signed ${again ? 'another' : 'the'} agreement`, 'Open deal', ''); continue; }
      push(row({ key: `deal:${m[1]}:${dealId}`, kind: 'deal', site_id: null, client_id: null,
        what: signed ? `signed ${again ? 'another' : 'the'} agreement${started ? '' : ' — start building'}` : plan ? `chose ${plan === 'a' ? 'a plan' : `a ${plan} plan`}: set up the retainer and send the agreement` : again ? 'accepted another proposal — bill it or send its agreement' : 'accepted your proposal — send the agreement',
        verb: signed && !started ? 'Start building' : 'Open deal',   // builder item 818: the one name for it (it read Convert)
        href: `/pipeline.html?deal=${encodeURIComponent(dealId)}${signed && !started ? '#convert' : ''}` }, withWho(dealId, title, signed ? 'Agreement signed' : 'Proposal accepted')));   // item 22: it lands on the deal's Start building
    } else if (kind === 'deal_signed' && (m = /^estimate:([0-9a-f-]{36}):([0-9a-f-]{36})$/i.exec(p))) {
      // item 47: the client approved an estimate — turn it into a proposal or an invoice
      push(row({ key: `deal:estimate:${m[2]}`, kind: 'deal', site_id: null, client_id: null,
        what: 'approved your estimate — turn it into a proposal or an invoice', verb: 'Open deal',
        href: `/pipeline.html?deal=${encodeURIComponent(m[1])}&dtab=billing` }, withWho(m[1], head.replace(/^Estimate approved —\s*/, '').trim() || 'A deal', 'Estimate approved')));
    } else if (kind === 'deal_followup' && (m = /^deal:([^:]+)(?::.*)?$/.exec(p))) {
      if (seen.has(`deal:${m[1]}`)) continue;                     // its late next step is already a row
      const w = withWho(m[1], head.replace(/^Follow up on\s*/, '').trim() || 'A deal', 'Gone quiet');
      push(row({ key: `deal:quiet:${m[1]}`, kind: 'deal', site_id: null, client_id: null,
        what: w.named ? 'no next step on this deal for a while' : 'has had no next step for a while', verb: 'Open deal', href: `/pipeline.html?deal=${encodeURIComponent(m[1])}` }, w));
    }
  }

  // ── e. broken things, per active site ──
  {
    const sites = (i.sites || []).filter((s) => active.has(s.id));
    const latestPublish = new Map<string, NonNullable<NeedsInput['publishes']>[number]>();
    for (const p of i.publishes || []) {
      const cur = latestPublish.get(p.site_id);
      if (!cur || String(p.created_at || '') > String(cur.created_at || '')) latestPublish.set(p.site_id, p);
    }
    for (const s of sites) {
      // builder item 944: a website on its own host has no domain to connect here, so its Fix opens that domain on Domains,
      // which says who it is with. The sheet that gives records to add is for the ones hosted here.
      const away = s.edition === 'monitor', theirs = `/domains.html?domain=${s.id}`;
      const p = latestPublish.get(s.id);
      if (p && p.status === 'failed') {
        // builder item 358: plain words, never the host's raw error; out of credits says what to do
        const credits = hostOutOfCredits(p.error_text);
        push({ key: `broken:publish:${s.id}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
          what: credits ? OUT_OF_CREDITS_ROW.what : 'the last publish failed',
          when: [ago(p.created_at, today, i.tzo) ? `Failed ${ago(p.created_at, today, i.tzo)}` : 'Failed', credits ? OUT_OF_CREDITS_ROW.when : publishFailWords(p.error_text)].filter(Boolean).join(' · '),
          verb: 'Fix', href: `/presence.html${sc(s.id)}#publish`, since: p.created_at || null });
      }
      // item 162 (review domains finding 6): the registry says the domain itself is in trouble
      const rs = Array.isArray(s.domain_statuses) ? s.domain_statuses : [];
      const regWhat = rs.includes('pending delete') ? 'is about to be deleted at the registry'
        : rs.includes('redemption period') ? 'is in the redemption period: it lapsed'
        : (rs.includes('client hold') || rs.includes('server hold')) ? 'is on hold at the registry, so it isn’t answering' : '';
      if (s.custom_domain && regWhat) {
        push({ key: `broken:registry:${s.id}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
          what: `${s.custom_domain} ${regWhat}`, when: s.domain_registrar ? `At ${s.domain_registrar}` : 'At the registry',
          verb: 'Fix', href: away ? theirs : `/domains.html` });
      }
      // item 134 (review findings 3): the domain answers, but not with this site
      if (s.custom_domain && s.edition !== 'monitor' && (s.domain_serving === 'old_copy' || s.domain_serving === 'other')) {
        push({ key: `broken:serving:${s.id}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
          what: s.domain_serving === 'old_copy' ? `${s.custom_domain} is showing an old copy of the site` : `${s.custom_domain} is showing something else, not the site`,
          when: s.domain_serving === 'old_copy' ? 'Another hosting project or a cache is answering' : 'A parking page, an old host or a proxy is answering',
          verb: 'Fix', href: `/presence.html${sc(s.id)}#domain` });
      }
      // item 134 (review findings 4 and 20): the padlock stuck for a day with the records right,
      // or ending within two weeks without renewing (what happens when records drift)
      const stuckH = s.cert_pending_since ? (Date.parse(i.nowIso) - Date.parse(s.cert_pending_since)) / 3600_000 : null;
      const pe = daysBetween(today, dayFor(s.cert_expires_at, i.tzo));   // builder item 860: the reader's own day on both sides, here and for the two ends below
      if (!away && s.custom_domain && stuckH !== null && Number.isFinite(stuckH) && stuckH >= PADLOCK_STUCK_HOURS) {
        push({ key: `broken:padlock:${s.id}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
          what: `the padlock for ${s.custom_domain} hasn’t come on`, when: s.cert_blocked_by || `Records right since ${shortDate(s.cert_pending_since)} · asked again each day`,   // builder item 553: who to ask, when a record is the cause
          verb: 'Fix', href: `/presence.html${sc(s.id)}#domain`, since: s.cert_pending_since || null });
      } else if (s.custom_domain && pe !== null && pe <= PADLOCK_SOON_DAYS) {
        push({ key: `broken:padlock:${s.id}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
          what: pe < 0 ? `the padlock for ${s.custom_domain} has ended` : `the padlock for ${s.custom_domain} ends ${pe === 0 ? 'today' : `in ${plural(pe, 'day')}`}`,
          when: away ? 'The company that hosts the website renews it, usually weeks before. Ask them about it' : 'It renews by itself while the domain points here; a renewal that hasn’t happened usually means the records changed',
          verb: 'Fix', href: away ? theirs : `/presence.html${sc(s.id)}#domain`, since: s.cert_expires_at || null });
      }
      const de = daysBetween(today, dayFor(s.domain_expires_at, i.tzo));
      if (de !== null && de <= DOMAIN_SOON_DAYS) {
        const dom = s.custom_domain || 'the domain', at = away ? whereToGo(s.domain_registrar, '').renew_at : null;
        push({ key: `broken:domain:${s.id}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
          what: de < 0 ? `${dom} expired ${plural(-de, 'day')} ago` : de === 0 ? `${dom} expires today` : `${dom} expires in ${plural(de, 'day')}`,
          when: at ? `It’s with ${at.company}` : away ? 'Renew it where it was bought' : s.domain_registrar ? `Registrar: ${s.domain_registrar}` : 'Domain', verb: 'Fix', href: away ? theirs : `/presence.html${sc(s.id)}#domain`,
          ...(at?.sign_in ? { out: { href: at.sign_in, words: `Sign in to ${at.company}` } } : {}) });
      }
      // builder item 553: each domain that forwards here, as the daily round saw it: one about to lapse
      // (old links to it stop) and one whose padlock hasn't come on after a day, with the record that
      // keeps it off when one does
      for (const f of forwardChecksOf(s.forward_checks)) {
        const fe = daysBetween(today, dayFor(f.expires_at, i.tzo));
        const fwd = `${f.domain}, which forwards to the site,`;
        if (fe !== null && fe <= DOMAIN_SOON_DAYS) {
          push({ key: `broken:forward:${s.id}:${f.domain}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
            what: fe < 0 ? `${fwd} expired ${plural(-fe, 'day')} ago` : fe === 0 ? `${fwd} expires today` : `${fwd} expires in ${plural(fe, 'day')}`,
            when: `${f.registrar ? `Registrar: ${f.registrar} · ` : ''}old links to it stop if it lapses`, verb: 'Fix', href: `/presence.html${sc(s.id)}#domain` });
        }
        const fh = f.padlock === 'waiting' && f.pending_since ? (Date.parse(i.nowIso) - Date.parse(f.pending_since)) / 3600_000 : null;
        if (fh !== null && Number.isFinite(fh) && fh >= PADLOCK_STUCK_HOURS) {
          push({ key: `broken:forward-padlock:${s.id}:${f.domain}`, kind: 'broken', site_id: s.id, client_id: null, name: nameOf(s.id, null),
            what: `the padlock for ${f.domain} hasn’t come on`, when: f.blocked_by || `It forwards to ${s.custom_domain || 'the site'} · asked again each day`,
            verb: 'Fix', href: `/presence.html${sc(s.id)}#domain`, since: f.pending_since });
        }
      }
    }
    for (const c of i.connections || []) {
      if (!active.has(c.site_id)) continue;
      const st = String(c.status || '');
      if (!['expired', 'error', 'revoked'].includes(st)) continue;
      push({ key: `broken:conn:${c.site_id}:${c.provider_key}`, kind: 'broken', site_id: c.site_id, client_id: null, name: nameOf(c.site_id, null),
        what: `${providerLabel(c.provider_key)} connection ${st === 'revoked' ? 'was revoked' : st === 'expired' ? 'has expired' : 'has an error'}`,
        when: 'Connections', verb: 'Fix', href: `/connections.html${sc(c.site_id)}` });
    }
    for (const e of i.evidence || []) {
      if (!active.has(e.site_id) || e.severity !== 'critical') continue;
      const t = String(e.type || '');
      const ssl = t === 'trust.ssl_missing';
      if (!ssl && !t.startsWith('infrastructure.')) continue;      // seo.* / search.* / accessibility.* / freshness.* / trust.* stay on the Website page
      if (t === 'infrastructure.domain_expiring') continue;         // the site's own expiry date above covers it (≤30d, not 45)
      push({ key: `broken:ev:${e.site_id}:${t}`, kind: 'broken', site_id: e.site_id, client_id: null, name: nameOf(e.site_id, null),
        what: String(e.human || t).trim().replace(/\.$/, '').replace(/^\w/, (c) => c.toLowerCase()), when: 'Found by the health check',
        verb: 'Fix', href: `/presence.html${sc(e.site_id)}#${ssl ? 'domain' : 'foundations'}` });
    }
  }

  // ── f. approved plans not finished yet. Nov 12 review, finding 13: the row said "Apply" and
  //    opened a sheet with no such button; the sheet now has "Mark as done" for the studio ──
  const onOwnHost = new Set((i.sites || []).filter((s) => s.edition === 'monitor').map((s) => s.id));   // builder item 944: nothing connects those here
  for (const p of (i.plans || []).filter((p) => p.status === 'approved' && active.has(p.site_id) && !((p as { kind?: string }).kind === 'connect_domain' && onOwnHost.has(p.site_id)))) {
    push({ key: `plan:${p.id || p.site_id + ':' + p.title}`, kind: 'plan', site_id: p.site_id, client_id: null, name: nameOf(p.site_id, null),
      what: `approved “${p.title}”: mark it done once the work is finished`, when: 'Approved plan', verb: 'Finish', href: `/presence.html${sc(p.site_id)}#foundations` });
  }

  // ── f2. what the spam checks held back this week (builder item 1442): a check can guess wrong and nobody was emailed,
  //    so each site with something new in Spam is one line, until somebody has looked. None from a site the studio turned off ──
  for (const s of (i.spam || [])) {
    const own = !!i.own?.site_id && s.site_id === i.own.site_id;
    if (!own && (!active.has(s.site_id) || quiet.has(String(s.site_id).toLowerCase()))) continue;
    push({ key: `spam:${s.site_id}`, kind: 'spam', site_id: own ? null : s.site_id, client_id: own ? null : clientOfSite.get(String(s.site_id)) || null, name: own ? 'Your website' : nameOf(s.site_id, null),
      what: spamWeekWords(s.count), when: s.count === 1 ? 'Nobody was emailed about it' : 'Nobody was emailed about them', verb: 'Have a look', href: spamWeekHref(own ? null : s.site_id),
      at: s.at || null, since: s.at || null, clear: { kind: 'spam', site_id: own ? null : s.site_id, ids: [s.newest] } });
  }

  // ── g. changes sitting unpublished (never a monitor site) ──
  // Builder item 588: a publish set for 11:10 PM was never mentioned; the row said the changes were
  // sitting unpublished. A publish set for later that holds every change says when it goes, with
  // Cancel; changes made after it was set aren't in it, so they still wait, and the row says when
  // that publish goes too.
  for (const s of (i.sites || []).filter((s) => active.has(s.id) && s.edition !== 'monitor')) {
    const lc = (i.lastChange || {})[s.id];
    if (!lc || (s.last_published_at && lc <= s.last_published_at)) continue;
    const set = (i.scheduled || []).filter((x) => x && x.site_id === s.id && x.scheduled_for > i.nowIso).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0];
    const at = set ? publishTimeWords(set.scheduled_for, set.tz, i.nowIso) : '';
    const last = `Last change ${ago(lc, today, i.tzo) || shortDate(lc)}`;
    if (at && String(set!.created_at || '') >= lc) {
      push({ key: `publish:${s.id}`, kind: 'publish', site_id: s.id, client_id: null, name: nameOf(s.id, null),
        what: `publishes on its own ${at}`, when: last, verb: 'Cancel', href: `/presence.html${sc(s.id)}#publish-scheduled`, since: lc });   // builder item 642: the scheduled box, its Cancel in reach
      continue;
    }
    // Builder item 914: a site that has never been live has no changes waiting; it isn't live yet, and Review shows what's left
    if (!publishedOnce(s)) {
      push({ key: `publish:${s.id}`, kind: 'publish', site_id: s.id, client_id: null, name: nameOf(s.id, null), what: 'the website isn’t live yet', when: last, verb: 'Review', href: `/presence.html${sc(s.id)}#publish`, since: lc });
      continue;
    }
    push({ key: `publish:${s.id}`, kind: 'publish', site_id: s.id, client_id: null, name: nameOf(s.id, null),
      what: 'changes are sitting unpublished', when: at ? `${last} · the publish set for ${at.replace(/^at /, '')} holds the site as it was before them` : last, verb: 'Review', href: `/presence.html${sc(s.id)}#publish`, since: lc });
  }

  // ── h. the studio's own account, then anything else that asks for the studio ──
  for (const n of ownNotices(i)) {
    const kind = String(n.kind || ''); const p = String(n.period || '');
    if (kind === 'deal_signed' || (kind === 'deal_followup' && p.startsWith('deal:'))) continue;   // rows in d2
    const head = String(n.headline || '').trim() || 'Something needs a look';
    const body = String(n.body || '').trim();
    // sales item 482: it was cut at 90 letters, mid-word, just before the reason; whole now, or cut at a word with "…"
    const why = cutAtWord(firstSentence(body), NOTICE_LINE_MAX);
    const account = ACCOUNT_KINDS.has(kind);
    // sales item 482: a line about a deal is named by who the deal is with, as every other row is, with its own words
    // beside the name; the name can't be read, or there is none: headed by its words, as before
    const who = account ? '' : String(i.own?.deals?.[String(n.deal_id || dealOfPeriod(p)).toLowerCase()]?.contact_name || '').trim();
    push({ key: `${account ? 'account' : 'notice'}:${n.id || kind + ':' + p}`, kind: account ? 'account' : 'notice', site_id: null, client_id: null,
      name: account ? 'Your Studio OS account' : who || head,
      what: account ? head.replace(/^\w/, (c) => c.toLowerCase()) : who ? head.replace(/^(?:An?|The|They|Their) /, (w) => w.toLowerCase()) : (why ? why.replace(/^\w/, (c) => c.toLowerCase()) : 'needs a look'),
      when: who ? why : '', verb: 'Open', href: String(n.href || '/inbox.html'), ...(kind === 'booking_followup' && p.startsWith('noshow:') ? { booking: p.slice(7) } : {}) });
  }
  if (hostRow) push(hostRow);   // the amber row (a paused or red one is already first; push keeps one)
  // builder items 754 and 1210: for the platform's own staff, a daily outside copy has stopped, the database's, the uploaded
  // files' or both. Keyed on the last good copy, so each time it stops is one row; the next good copy takes it away (ops/outside_copies.ts)
  if (i.lateCopy) push({ key: `account:copy:${i.lateCopy.gap}`, kind: 'account', site_id: null, client_id: null, name: 'Studio OS',
    what: i.lateCopy.what, when: 'Backups · Health says more', verb: 'Open', href: '/admin-health.html' });
  // builder item 460: for the studio's own staff, what crashed since yesterday, with Health's list behind it
  const crashed = Math.max(0, Math.floor(Number(i.crashes) || 0));
  if (crashed > 0) push({ key: `account:crashes:${today}`, kind: 'account', site_id: null, client_id: null, name: 'Studio OS',
    what: `${crashed} thing${crashed === 1 ? '' : 's'} crashed since yesterday`, when: 'Server crashes · Health lists the newest', verb: 'Open', href: '/admin-health.html#crashList' });

  return out;
}

// ── which of the studio's own notices are rows of their own ──────────────────
// Website kinds are about the studio's OWN site and stay on the Website page
// (sales review decision 2). The nudge kinds are reminders ABOUT a thing that
// is already a row — the request (support_aging), the enquiry (lead_followup,
// website_enquiry), the invoice (an invremind deal_followup) — and counting
// them as well is how the bell reached 25 for eleven things.
export const NEEDS_WEBSITE_KINDS: ReadonlySet<string> = new Set([
  'site_published', 'traffic_spike',   // builder list item 47: a site's own news stays on its Website page at studio level
  'auto_reply_ceiling',   // builder list item 391: the site's automatic replies paused for the day
  'spam_week',   // builder item 1442: what went to Spam is a row of its own (f2), a website each
  'no_alert_email',   // builder item 515: the site has no email of its own for its enquiries and bookings
  'search_setup', 'domain_expiry', 'publish_failed', 'connection_expired', 'site_down', 'email_auth', 'apex_drift', 'new_review', 'missing_required', 'client_feedback',
]);
// Sales item 222: deal_task_due too. An overdue to-do is already a row in My to-dos and a late
// next step is row d, so its reminder counted as well made the same thing show twice.
// Sales item 261: care_month too, from the 20th: the retainer clients with nothing done yet this month.
export const NEEDS_NUDGE_KINDS: ReadonlySet<string> = new Set(['support_aging', 'lead_followup', 'website_enquiry', 'client_updates', 'deal_task_due', 'care_month']);
/** The first sentence of `text`, without its full stop. A dot inside "$1,250.00" or "booking.com", or after "Co." or
 *  "St.", doesn't end one. Pure. */
export function firstSentence(text: unknown): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  for (const m of t.matchAll(/[.!?]+([”"’)]*)(?= |$)/g)) {
    const said = t.slice(0, m.index);
    if (m[0] === '.' && m.index + 1 < t.length && /(?:^|[ (“"])(?:[A-Z][a-z]{0,2}|Inc|Ltd|Corp|Bros|vs|no|e\.g|i\.e)$/.test(said)) continue;
    return said + m[1];
  }
  return t;
}
/** The longest reason a notice's row carries (sales item 482): a payment plan's longest one fits. */
const NOTICE_LINE_MAX = 240;
const ACCOUNT_KINDS: ReadonlySet<string> = new Set(['capacity', 'trial_ending', 'trial_ended', 'payment_trouble', 'account_lapsed', 'renewal_reminder', 'winddown_reminder', 'deletion_requested']);
// ── deal notices that outlived their deal (found live on Nov 8 2026) ─────────
// Reading 30 notices instead of 10 surfaced two old rows: "make them a
// customer" for a deal converted months ago, and "no next step" for a deal no
// longer in the pipeline. A deal notice is only a row while its deal still
// waits on that step; the caller clears the rest (computeStudioNeeds).
const DEAL_NOTICE_RE = /^(signed|accepted|deal|estimate):([0-9a-f-]{36})(?::.*)?$/i;
/** The deal ids the studio's deal notices name. Pure. */
export function dealNoticeIds(notices: Array<{ kind?: string | null; period?: string | null; deal_id?: string | null }>): string[] {
  // sales item 482: every line about a deal, so its row can carry the customer's name; staleDealNotices alone says
  // which lines go with their deal, and only the ones DEAL_NOTICE_RE knows do
  return [...new Set((notices || []).map((n) => String(n?.deal_id || dealOfPeriod(n?.period)).toLowerCase()).filter(Boolean))];
}
/** Deal notices whose deal no longer waits on that step. Pure. `deals` holds
 *  every deal that could be read; null = the read failed (keep everything). */
export function staleDealNotices<T extends { kind?: string | null; period?: string | null; created_at?: string | null; body?: unknown }>(notices: T[], deals: Record<string, { stage?: string | null; converted_client_id?: string | null; converted_at?: string | null; deleted_at?: string | null; agreement_out?: boolean | null }> | null): T[] {
  if (!deals) return [];
  const out: T[] = [];
  for (const n of notices || []) {
    const kind = String(n?.kind || ''); const m = DEAL_NOTICE_RE.exec(String(n?.period || ''));
    if (!m) continue;
    const isEstimate = kind === 'deal_signed' && m[1] === 'estimate';   // item 47: lives as long as its deal (a customer's extra work counts too)
    const isSigned = kind === 'deal_signed' && (m[1] === 'signed' || m[1] === 'accepted');
    const isQuiet = kind === 'deal_followup' && m[1] === 'deal';
    if (!isSigned && !isQuiet && !isEstimate) continue;
    const d = deals[m[2].toLowerCase()];
    const gone = !d || !!d.deleted_at || d.stage === 'lost';
    // sales item 371: becoming a customer settles what they had said yes to by then. A proposal accepted or an
    // agreement signed since is new work, and was cleared before the studio saw it. Times not known: settled, as before
    const since = isSigned && Date.parse(String(n.created_at || '')) > Date.parse(String(d?.converted_at || ''));
    // sales item 399: it asks for an agreement that is already with them (markAgreementsOut says which deals)
    const sent = m[1] === 'accepted' && !!d?.agreement_out && !agreementWithThem(n);
    if (gone || sent || (isSigned && !!d?.converted_client_id && !since) || (isQuiet && d?.stage === 'won')) out.push(n);
  }
  return out;
}
function ownNotices(i: NeedsInput) {
  const deals = i.own?.deals;
  const stale = new Set(deals ? staleDealNotices(i.own?.notices || [], deals) : []);
  return (i.own?.notices || []).filter((n) => {
    if (stale.has(n)) return false;
    const kind = String(n.kind || ''); const p = String(n.period || '');
    if (n.tier && n.tier !== 'needs_you') return false;                       // news (a payment landed) is not an ask
    if (NEEDS_WEBSITE_KINDS.has(kind) || NEEDS_NUDGE_KINDS.has(kind)) return false;
    if (kind === 'deal_followup' && p.startsWith('invremind:')) return false;  // the money row says it
    if (kind === 'deal_followup' && p.startsWith('remind:')) return false;     // "Reminder sent — Proposal": a report of what the platform did, not an ask
    return true;
  });
}

/** The first `cap` rows, how many more there are, and the next slice (so the
 *  page can expand "+N more" in place without a second read). */
export function capNeedsYou(rows: NeedsRow[], cap = NEEDS_YOU_CAP, rest = NEEDS_YOU_REST): { rows: NeedsRow[]; more: number; rest: NeedsRow[] } {
  return { rows: rows.slice(0, cap), more: Math.max(0, rows.length - cap), rest: rows.slice(cap, cap + rest) };
}

export interface NextLine { what: string; verb: string; href: string; kind: NeedsKind }
/** The roster's "Next" column: each customer's FIRST row, by site and by client id. */
export function nextBySite(rows: NeedsRow[]): Record<string, NextLine> {
  const out: Record<string, NextLine> = {};
  for (const r of rows) if (r.site_id && !out[r.site_id]) out[r.site_id] = { what: r.what, verb: r.verb, href: r.href, kind: r.kind };
  return out;
}
export function nextByClient(rows: NeedsRow[]): Record<string, NextLine> {
  const out: Record<string, NextLine> = {};
  for (const r of rows) if (r.client_id && !out[r.client_id]) out[r.client_id] = { what: r.what, verb: r.verb, href: r.href, kind: r.kind };
  return out;
}

/** review of PR 719, S7: the line under an empty list on a Home that reads the clients' sites only. To-dos the studio gave
 *  this person may be waiting on the studio's home, which this Home doesn't read, so it never says all is done. */
export const NO_BOOK_LINE = 'Your Home lists what your clients’ sites need. To-dos and the studio’s money aren’t shown here.';
/** The one honest line under "Nothing needs you." — the next invoice coming
 *  due when there is one, else the plain truth. */
export function emptyLine(i: NeedsInput): string {
  if (i.book === false) return NO_BOOK_LINE;
  const today = i.today || ymdOf(i.nowIso) || '';
  const names = i.clientNames || {}, byClient = i.namesByClient || {};
  const open = (i.invoices || []).filter((v) => String(v.status || 'open') === 'open' && !v.processing_since && v.state !== 'processing' && v.state !== 'paid');
  if (!open.length) return 'Everything is paid and published.';
  const dated = open.filter((v) => ymdOf(v.due_date)).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
  const v = dated[0] || open[0];
  const name = (v.customer_site_id && names[v.customer_site_id]) || (v.client_id && byClient[v.client_id]) || v.deal || 'A customer';
  const d = daysBetween(today, v.due_date);
  return d === null ? `${name} owes ${money(v.amount_cents)}.` : `${name} owes ${money(v.amount_cents)}, due ${shortDate(v.due_date)}.`;
}

// ── Snooze (bold redesign, sales item 70) ──────────────────────────────────
// A row keeps its key ('<kind>:<id>') for as long as it needs you, so a snooze
// is just that key and the day it wakes. It is studio-wide: one person snoozes,
// the whole studio's list and bell agree. When the thing itself is dealt with,
// the row goes and the snooze is never seen again. Nov 2026 review (A2): a key
// names a conversation, site or deal, so a NEW message, failure or step under the
// same key would be born asleep; a row whose `since` is later than the snooze
// is awake (`stillAsleep`).
export const SNOOZE_MAX_DAYS = 30;
export const SNOOZE_KEY_RE = /^[a-z_]+:\S{1,300}$/;
/** The keys still asleep at `nowIso`; a wake time that has passed or can't be read wakes the row. */
export function asleepKeys(snoozed: Record<string, string> | undefined, nowIso: string): Set<string> {
  const now = Date.parse(nowIso), out = new Set<string>();
  for (const [k, until] of Object.entries(snoozed || {})) { const t = Date.parse(String(until)); if (Number.isFinite(t) && t > now) out.add(k); }
  return out;
}
/** Pure: is this row still asleep? Asleep by its key, and nothing newer has happened
 *  behind it since the snooze (a row without `since`, or a snooze without a time, keeps
 *  the key's answer). */
export function stillAsleep(row: Pick<NeedsRow, 'key' | 'since'>, asleep: Set<string>, snoozedAt?: Record<string, string>): boolean {
  if (!asleep.has(row.key)) return false;
  const at = snoozedAt?.[row.key], news = row.since;
  if (!at || !news) return true;
  const a = Date.parse(at), n = Date.parse(news);
  return !(Number.isFinite(a) && Number.isFinite(n) && n > a);
}
/** When a snooze of `days` (1–30, whole days) wakes: that many days on, at the same time. Null when out of range. */
export function snoozeUntil(nowIso: string, days: unknown): string | null {
  const n = Number(days), t = Date.parse(nowIso);
  if (!Number.isInteger(n) || n < 1 || n > SNOOZE_MAX_DAYS || !Number.isFinite(t)) return null;
  return new Date(t + n * 86400000).toISOString();
}

/** What the /agency/needs-you route returns. */
export function needsYouPayload(i: NeedsInput, cap = NEEDS_YOU_CAP) {
  const every = buildNeedsYou(i);
  const asleep = asleepKeys(i.snoozed, i.nowIso);
  const sleeping = (r: NeedsRow) => stillAsleep(r, asleep, i.snoozedAt);
  const all = asleep.size ? every.filter((r) => !sleeping(r)) : every;
  // what's asleep, soonest to wake first, each with its wake time
  const snoozed = every.filter(sleeping).map((r) => ({ ...r, until: String(i.snoozed![r.key]) }))
    .sort((a, b) => a.until.localeCompare(b.until));
  const { rows, more, rest } = capNeedsYou(all, cap);
  // item 96: the waiting enquiries and support requests more than a month old, across
  // the whole list (rows and rest carry only the first 48), for Home's "Clear" offer
  const today = ymdOf(i.nowIso) || '';
  const old = all.filter((r) => r.clear && r.at && (daysBetween(r.at, today) ?? 0) > OLD_DAYS);
  return {
    rows, more, rest, total: all.length, snoozed,
    old: { count: old.length, items: old.map((r) => r.clear!) },
    empty_line: all.length ? '' : emptyLine(i),
    next_by_site: nextBySite(all),
    next_by_client: nextByClient(all),
    // builder item 517: every enquiry waiting for a reply and booking waiting for a yes on the client
    // sites the studio looks after, from this same list (not cut at the first 48), for the studio's
    // Inbox: it lists them with the customer's name and counts them as waiting, as Home does
    client_sites: clientSiteRows(all),
  };
}
/** Builder item 517: the client sites' waiting enquiries and bookings, oldest first, at most
 *  CLIENT_SITE_ROWS_MAX. Pure. */
export const CLIENT_SITE_ROWS_MAX = 200;
export function clientSiteRows(rows: NeedsRow[]): NeedsRow[] {
  return rows.filter((r) => (r.kind === 'enquiry' || r.kind === 'booking') && !!r.site_id)
    .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')))
    .slice(0, CLIENT_SITE_ROWS_MAX);
}
