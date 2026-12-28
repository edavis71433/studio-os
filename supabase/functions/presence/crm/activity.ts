// ── /crm/activity — the ONE record timeline, as pure logic (slice 1) ─────────
// The Lightning-record-page activity timeline: every channel /crm/messages
// merges today (project messages, support threads + replies, the originating
// enquiry, bookings, logged activities, broadcasts) PLUS the system events the
// site timeline (/crm/timeline) and the deal event ledger contribute, shaped
// into ONE contract the record page renders:
//
//   { data: { upcoming: UpcomingItem[], items: ActivityItem[] } }
//
// This module is PURE (no network, no clock beyond passed-in `now`): per-source
// normalizers → ActivityItem, the reverse-chronological merge, and the
// "Upcoming & Overdue" derivation (open deal to-dos, the deal's next step,
// unpaid invoices). The impure route (routes/crm.ts handleCrmActivity) reuses
// the SAME per-channel readers /crm/messages and /crm/timeline already use —
// a read-time merge, no new tables ("one log, derived views"). Tested in
// isolation (tests/presence/crm_activity_test.mjs).
import type { TimelineItem } from './contract.ts';
import { describeSystemEvent, isActivityRow, usd, writtenByStudioOs, newestFirst } from './deal_activity.ts';
import { moneyState } from '../lib/money_state.ts';
import { clientFileHref } from '../lib/inbox_feed.ts';   // builder 837
import { dayWords } from '../lib/day_in.ts';

// The six timeline types — each drives one icon + one connector color on the
// record page. Everything must land in exactly one of these.
export type ActivityType = 'message' | 'email' | 'call' | 'task' | 'note' | 'system';

export interface ActivityItem {
  id: string;
  kind: string;            // source channel (message|support|support_reply|client_file|enquiry|booking|broadcast|activity|deal_event|task|publish|change|connected|moment|approval|note|lead)
  type: ActivityType;      // drives the icon/color
  title: string;           // the actor line ("You logged a call…")
  body: string | null;     // expandable detail; null = nothing to expand
  at: string;              // ISO
  meta: string | null;     // channel tag label ("Support · open")
  href: string | null;     // deep link, when one exists
  // sales item 186: a call, email, meeting or note logged by hand can be corrected or removed
  // (PATCH /sales/logs/:id); `mine` only on the reader's own, never on one Studio OS wrote
  log?: { id: string; kind: string; body: string; at: string; mine: boolean; edited_at: string | null };
  // sales item 298: when a hand-logged line was written. Its `at` is the day picked, at local noon, so two
  // calls logged the same day tie; the one written later goes first.
  logged_at?: string;
  job?: string;            // sales item 462: which of the customer's jobs it was on, when they have more than one
}

export interface UpcomingItem {
  kind: 'task' | 'next_step' | 'invoice';
  id: string | null;       // deal-task id (the checkbox target); null otherwise
  title: string;
  due: string | null;      // ISO date, when known
  overdue: boolean;
  href: string | null;
  job?: string;            // sales item 462, as above
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const str = (v: unknown) => (v == null ? '' : String(v));
const orNull = (s: string) => (s ? s : null);
const dealHref = (id: unknown) => (id ? `/pipeline.html?deal=${str(id)}` : null);

// ── Sales item 462: the job beside each line ─────────────────────────────────
/** A deal, or a project that never was one. */
export interface Job { id?: unknown; title?: unknown; created_at?: unknown }
const jobTitle = (j: Job) => str(j.title).trim() || 'Deal';
/** Do two of these jobs share a title? One person's deals are often all "Rosa Lind — project". Pure. */
export const jobsShareATitle = (jobs: Job[]) => new Set(jobs.map((j) => jobTitle(j).toLowerCase())).size < jobs.length;
/** What each job is called beside its lines, by its id: its title, and for two that share one, the day each was started
 *  too, on the studio's clock (`zone`, Pacific without one). Pure. */
export function jobNames(jobs: Job[], zone = ''): Map<string, string> {
  return new Map(jobs.map((j) => {
    const alike = jobs.filter((x) => jobTitle(x).toLowerCase() === jobTitle(j).toLowerCase()).length > 1, on = alike ? dayWords(j.created_at, zone, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    return [str(j.id), jobTitle(j) + (on ? ` (${on})` : '')];
  }));
}
/** A line with its job's name on it; as it was without one. Pure. */
export const onJob = <T extends { job?: string }>(line: T | null, job: unknown): T | null => (line && job ? { ...line, job: str(job) } : line);

// ── /crm/messages items → ActivityItems ──────────────────────────────────────
// Input shape: the item objects handleCrmMessages already produces
// ({ kind, from, subject?, status?, activity_kind?, body, created_at }).
// The sent-document stamps (proposal_sent/contract_sent/invoice_sent) return
// null here — the deal event ledger renders them with richer labels/amounts.
const SENT_STAMPS = ['proposal_sent', 'contract_sent', 'invoice_sent'];
// Item 107 (J8): who logged it. A teammate's call no longer reads "You logged a
// call" on the owner's record. The ledger's actor is the person's sign-in email
// (routes/sales.ts actorOf); the team has no other name on file, so a personal
// address reads as the name in it ("jamie.lee@…" → "Jamie Lee") and a shared one
// ("hello@…") as itself.
const SHARED_MAILBOX = /^(hello|hi|info|admin|team|office|contact|support|sales|studio|mail|billing|accounts|enquiries|inquiries|help|noreply|no-reply)$/i;
export function actorName(actor: unknown): string {
  const a = str(actor).trim();
  const m = /^([^@\s]+)@[^@\s]+$/.exec(a);
  if (!m) return 'A teammate';
  const local = m[1];
  if (SHARED_MAILBOX.test(local) || !/[a-z]/i.test(local)) return a;
  const words = local.replace(/[0-9+]+/g, ' ').split(/[._-]+|\s+/).filter(Boolean);
  return words.length ? words.map(cap).join(' ') : a;
}
/** Is `actor` the person reading the record? Same address, any capitals; no
 *  actor at all (rows logged before the actor rode along) counts as the viewer,
 *  as every such row has always read. */
export function isViewer(actor: unknown, viewer: unknown): boolean {
  const a = str(actor).trim().toLowerCase();
  if (!a) return true;
  return a === str(viewer).trim().toLowerCase();
}
export function mapConversationItem(m: any, viewer = ''): ActivityItem | null {
  if (!m || !m.created_at) return null;
  const at = str(m.created_at);
  const id = `conv:${str(m.kind)}:${str(m.id)}`;
  const mine = m.from === 'studio', you = m.by_team ? 'Your studio' : 'You';   // builder item 1041: a teammate's words aren't the reader's
  const body = orNull(str(m.body));
  switch (m.kind) {
    case 'message':
      return { id, kind: 'message', type: 'message', title: `${mine ? you : 'The client'} sent a message`, body, at, meta: null, href: null };
    case 'support':
      return {
        id, kind: 'support', type: 'message',
        title: `${mine ? 'You' : 'The client'} opened a support request${m.subject ? ` — ${str(m.subject)}` : ''}`,
        body, at, meta: `Support${m.status ? ' · ' + str(m.status).replace(/_/g, ' ') : ''}`,
        href: m.support_id ? `/projects.html?support=${str(m.support_id)}` : null,
      };
    case 'client_file':   // builder 837: a file the client sent, one line that opens it
      return { id, kind: 'client_file', type: 'message', title: `The client sent a file${str(m.subject) ? `: ${str(m.subject)}` : ''}`, body: null, at, meta: 'File', href: clientFileHref(m.media_id, m.project_id) };
    case 'support_reply':
      return { id, kind: 'support_reply', type: 'message', title: `${mine ? you : 'The client'} replied`, body, at, meta: 'Support', href: m.support_id ? `/projects.html?support=${str(m.support_id)}` : null };
    case 'enquiry':
      return { id, kind: 'enquiry', type: 'message', title: 'The client reached out from your website', body, at, meta: 'Website enquiry', href: null };
    case 'booking':
      return { id, kind: 'booking', type: 'call', title: str(m.subject) || 'The client booked a call', body, at, meta: 'Booking', href: null };
    case 'broadcast':
      return { id, kind: 'broadcast', type: 'email', title: `You sent an update${m.subject ? ` — ${str(m.subject)}` : ''}`, body, at, meta: m.opened ? 'Update · Opened' : 'Update', href: null };   // item 92: an update, as the Inbox's Send an update calls it; item 69: and whether they opened it
    case 'activity': {
      const ak = str(m.activity_kind);
      if (SENT_STAMPS.includes(ak)) return null;   // the deal ledger covers these
      const who = isViewer(m.actor, viewer) ? 'You' : actorName(m.actor);
      const map: Record<string, { type: ActivityType; title: string; meta: string }> = {
        call: { type: 'call', title: `${who} logged a call`, meta: 'Logged call' },
        email: { type: 'email', title: `${who} logged an email`, meta: 'Logged email' },
        meeting: { type: 'call', title: `${who} logged a meeting`, meta: 'Meeting' },
        note: { type: 'note', title: `${who} added a note`, meta: 'Note' },
      };
      // item 80: an email sent from Studio OS is sent, not logged, and names its subject
      if (ak === 'email' && str(m.via) === 'app') map.email = { type: 'email', title: `${who} sent an email${m.subject ? ` — ${str(m.subject)}` : ''}`, meta: sentEmailMeta(m) };
      const t = map[ak] || { type: 'note' as ActivityType, title: `${who} logged an activity`, meta: 'Activity' };
      const edited = str(m.edited_at) || null;
      const log = map[ak] && str(m.id) ? { log: { id: str(m.id), kind: ak, body: str(m.body), at, mine: isViewer(m.actor, viewer) && !writtenByStudioOs(m), edited_at: edited } } : {};
      return { id, kind: 'activity', type: t.type, title: t.title, body, at, meta: t.meta + (edited ? ' · edited' : ''), href: null, ...log, ...(str(m.logged_at) ? { logged_at: str(m.logged_at) } : {}) };
    }
    default:
      return null;
  }
}

/** Sales item 203: an email sent from Studio OS says whether it was opened (the update open counter) and
 *  how many files it carried: "Email · Opened Dec 12, 3:41 PM", "Email · 2 files". Pure. */
export function sentEmailMeta(m: { opened_at?: unknown; files?: unknown }): string {
  const bits = ['Email'];
  const files = Array.isArray(m.files) ? m.files.length : 0;
  if (files) bits.push(files === 1 ? '1 file' : `${files} files`);
  const t = Date.parse(String(m.opened_at || ''));
  if (isFinite(t)) bits.push(`Opened ${new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })}`);
  return bits.join(' · ');
}

// ── site-ops timeline items (/crm/timeline shape) → ActivityItems ────────────
const SITE_META: Record<string, string> = {
  publish: 'Website', change: 'Website', connected: 'Connected', moment: 'Moment',
  approval: 'Approval', lead: 'Enquiry',
};
export function mapSiteEvent(t: TimelineItem): ActivityItem | null {
  if (!t || !t.at) return null;
  if (t.kind === 'note') {
    return {
      id: `site:${t.id}`, kind: 'note', type: 'note', title: t.title || 'Note',
      body: orNull(str(t.detail)), at: t.at,
      meta: t.audience === 'internal' ? 'Internal note' : 'Shared note', href: null,
    };
  }
  return {
    id: `site:${t.id}`, kind: str(t.kind), type: 'system', title: t.title || cap(str(t.kind)),
    body: orNull(str(t.detail)), at: t.at, meta: SITE_META[str(t.kind)] || null, href: null,
  };
}

// ── deal system events (presence_deal_events rows) → ActivityItems ───────────
// Manual activities (kind='note' + detail.activity_kind) are already carried by
// the conversation channel — return null for them so nothing appears twice.
export function mapDealEvent(row: any, dealId: unknown): ActivityItem | null {
  if (!row || !row.created_at) return null;
  if (isActivityRow(row) || row.kind === 'note') return null;   // manual activities ride the conversation channel
  return {
    id: `deal:${str(row.id)}`, kind: 'deal_event', type: 'system',
    title: describeSystemEvent(row), body: null, at: str(row.created_at),
    meta: 'Deal', href: dealHref(dealId),
  };
}

// ── completed deal to-dos → ActivityItems (the Tasks filter's history) ───────
export function mapDoneTask(row: any, dealId: unknown): ActivityItem | null {
  if (!row || row.status !== 'done') return null;
  const at = str(row.completed_at || row.created_at);
  if (!at) return null;
  return {
    id: `task:${str(row.id)}`, kind: 'task', type: 'task',
    title: `To-do completed — ${str(row.title) || 'To-do'}`, body: null, at,
    meta: 'To-do', href: dealHref(dealId),
  };
}

/** Merge normalized items into ONE reverse-chronological timeline, capped. */
export function mergeActivity(groups: (ActivityItem | null)[][], limit = 400): ActivityItem[] {
  const all: ActivityItem[] = [];
  for (const g of groups) for (const it of (Array.isArray(g) ? g : [])) if (it && it.at) all.push(it);
  all.sort(newestFirst);
  return all.slice(0, limit);
}

// ── Upcoming & Overdue ────────────────────────────────────────────────────────
// Open to-dos with (optional) due dates + each deal's next step + unpaid
// invoices. `now` is passed in (pure); date-only strings compare on the day.
// Sales item 462: each row opens the deal it is on, and one on no deal opens none; `names` (jobNames) puts the job on it.
const dayOf = (iso: string) => str(iso).slice(0, 10);
export function buildUpcoming(
  inp: { tasks?: any[]; deals?: Array<{ id?: string; stage?: string; next_step?: string | null; next_step_at?: string | null }>; invoices?: any[]; names?: Map<string, string> },
  nowIso: string,
): UpcomingItem[] {
  const today = dayOf(nowIso);
  const out: UpcomingItem[] = [];
  const add = (row: Omit<UpcomingItem, 'href'>, dealId: unknown) => out.push(onJob<UpcomingItem>({ ...row, href: dealHref(dealId) }, inp.names?.get(str(dealId)))!);
  for (const t of (Array.isArray(inp.tasks) ? inp.tasks : [])) {
    if (!t || t.status !== 'open') continue;
    const due = t.due_date ? str(t.due_date) : null;
    add({ kind: 'task', id: str(t.id) || null, title: str(t.title) || 'To-do', due, overdue: !!(due && dayOf(due) < today) }, t.deal_id);
  }
  // Second walk (Nov 8, item 50): Larkspur was won and paid, and its "Sign
  // Contract · Aug 6" still sat here in red. On a closed deal (won or not a fit)
  // a next step with no date or a past date is history, not something due.
  for (const d of (Array.isArray(inp.deals) ? inp.deals : [])) {
    const ns = str(d?.next_step).trim(), due = d?.next_step_at ? str(d.next_step_at) : null;
    if (!ns || ((d.stage === 'won' || d.stage === 'lost') && (!due || dayOf(due) < today))) continue;
    add({ kind: 'next_step', id: null, title: `Next step — ${ns}`, due, overdue: !!(due && dayOf(due) < today) }, d.id);
  }
  for (const iv of (Array.isArray(inp.invoices) ? inp.invoices : [])) {
    // Oct 2026 (item 2): the one money formula decides — only an invoice still
    // WAITING on the client (upcoming/overdue) belongs on the band; a paid,
    // voided or PROCESSING (settling ACH) one does not, and "overdue" is its word.
    const st = iv ? moneyState(iv, today) : '';
    if (st !== 'upcoming' && st !== 'overdue') continue;
    const due = iv.due_date ? str(iv.due_date) : null;
    const amt = usd(iv.amount_cents);   // item 107 (J7): "$1,250.50", never rounded to "$1,251"
    add({
      kind: 'invoice', id: null,
      title: `Unpaid invoice${iv.title ? ` — ${str(iv.title)}` : ''}${amt ? ` (${amt})` : ''}`,
      due, overdue: st === 'overdue',
    }, iv.deal_id);
  }
  // soonest first; undated items last, overdue naturally floats up
  out.sort((a, b) => {
    if (!a.due && !b.due) return 0;
    if (!a.due) return 1;
    if (!b.due) return -1;
    return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
  });
  return out;
}
