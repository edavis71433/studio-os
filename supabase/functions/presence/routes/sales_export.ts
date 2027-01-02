// ── "Download my data" (sales review item 69, Nov 2026) ──────────────────────
// Salesforce's Data Export: one zip of CSVs, so a studio can walk out with what
// it keeps here (Studio OS imports CSVs on three lists; this is the way back
// out). Customers, contacts, deals, proposals, agreements, estimates, invoices
// and payments, recurring invoices, enquiries, support requests and tasks. Every read is this studio's
// own (site_id pinned); a table that can't be read is listed in READ-ME.txt
// rather than shipped as an empty file that looks like "none".
// Sales item 212 (Nov 22 review): it was said to be complete (item 103) but left out the
// history and the newer contact fields. contacts.csv now carries the second phone, job
// title, address, tags, notes, Good to know (item 211), when they joined your list and
// your own fields; history.csv holds every call, email, meeting and note logged (on a
// deal, on a person or customer with no deal, on a customer's record, on an enquiry);
// messages.csv holds the conversations (project messages, support replies, your replies
// to enquiries). A removed log (item 186) is left out, as it is everywhere else.
// Sales items 179 to 184 (Nov 23): the name typed on each yes, an estimate's version and whether
// it is Extra work, when Remind was pressed, and a deal's rounds of changes. Where a signature came
// from (the internet address and browser) stays out: it is kept for the certificate only.
// Sales item 233 (Nov 29 2026 review): it still wasn't the whole money record. costs.csv holds what
// the studio paid out for customers and the invoice each went on; invoices-and-payments.csv adds
// the invoice's number, how it was paid, what was refunded and any late fee (a half-refunded
// invoice read "paid" at the full amount), and its status says refunded, part refunded or
// disputed. Every date that was a moment is cut by the studio's own day (its location's time
// zone, Pacific when it has none); they were London's day, so an evening call in Burbank was
// filed the next day. Days that are only days (a due date, a cost's day) stay as they are.
import { svc } from '../lib/db.ts';
import { siteCan, isSiteRole } from '../lib/site_roles.ts';
import { loadStageLabels } from '../lib/stage_names.ts';
import { toCsv, zipStore } from '../lib/zip_csv.ts';
import { proposalTotals } from '../lib/sales_lifecycle.ts';
import { tableMissing } from './estimates.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { ADDRESS_KEYS, normalizeAddress, normalizeTags } from '../lib/contact_fields.ts';
import { loadContactFieldDefs } from '../lib/contact_row.ts';
import { isActivityRow } from '../crm/deal_activity.ts';
import { CONNECT_INTENT_TAG } from './sales.ts';
import { leadReplies, leadNote } from './commercial.ts';
import { maybeArrived } from '../lib/email_log.ts';
import { studioZone, localClock } from '../lib/studio_clock.ts';   // sales item 233: the studio's own day
import { invoiceNo } from '../lib/documents.ts';
import { readCloseDates, isWonDeal } from '../lib/deal_closes.ts';   // sales item 360: Won on
import { invoiceNotSent } from '../lib/money_state.ts';
import { customerEmail } from '../lib/customer_names.ts';   // sales item 616
import { surveyAnswersFor, surveyCells } from '../lib/survey_answers.ts';   // builder item 863
import { PAY_METHOD_LABEL, type PayMethod } from '../lib/invoice_billing.ts';

// Bug hunt F6 (Nov 10): one read used to ask for 5,000 rows, but the database answers at
// most 1,000 to a read, so a busy studio's file stopped at 1,000 rows of a table, oldest
// first, and READ-ME.txt said nothing. Each table is now read a page at a time, in a fixed
// order (oldest first, then by id, so a page can't skip or repeat a row), every page or the
// file is left out and named. Past EXPORT_PAGES pages READ-ME.txt says the table stops there.
export const EXPORT_PAGE = 1000, EXPORT_PAGES = 50;   // 50,000 rows a table at most
const rows = (r: { ok?: boolean; json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const dollars = (c: unknown) => (Math.round(Number(c) || 0) / 100).toFixed(2);
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
/** A moment's day as the file prints it. The pure helpers default to the UTC day; the download
 *  passes the studio's own (sales item 233). */
export type DayOf = (moment: unknown) => string;
export const utcDay: DayOf = (v) => s(v).slice(0, 10);
/** The studio's own day for a moment, in `zone` ('' = the studio default). Pure. */
export function studioDayOf(zone: string): DayOf {
  return (v) => { const t = Date.parse(s(v)); return v && Number.isFinite(t) ? localClock(zone || undefined, t).ymd : ''; };
}
type Read = { rows: any[]; cut: boolean } | null;

/** Every page of `path` (no order, limit or offset in it), oldest first. null when a page
 *  fails; `first` answers the first page's failure (the caller decides what it means). */
async function readPages(path: string): Promise<{ rows: any[]; cut: boolean } | { failed: { status: number; json?: unknown; text?: string } | null }> {
  const out: any[] = [];
  for (let p = 0; p < EXPORT_PAGES; p++) {
    const r = await svc(`${path}&order=created_at.asc,id.asc&limit=${EXPORT_PAGE}&offset=${p * EXPORT_PAGE}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return { failed: p === 0 ? r : null };
    out.push(...r.json);
    if (r.json.length < EXPORT_PAGE) return { rows: out, cut: false };
  }
  return { rows: out, cut: true };
}

/** Read a table for this studio: live rows (deleted_at is null) where the table has
 *  that column, else every row. null = the read failed (said so in READ-ME.txt). Only a
 *  refused query shape (400: no such column) falls back to every row; a read that merely
 *  failed is a failure, never a file with deleted rows in it. */
async function readAll(path: string): Promise<Read> {
  const live = await readPages(`${path}&deleted_at=is.null`);
  if ('rows' in live) return live;
  if (live.failed && live.failed.status === 400) { const any = await readPages(path); return 'rows' in any ? any : null; }
  return null;
}

// item 47: before APPLY-0145 the estimates and recurring tables don't exist yet,
// which means "none yet" — not "couldn't be read just now"
async function readNew(path: string, marksDeleted = true): Promise<Read> {   // false: a table whose rows are deleted for good, with no such column
  const r = await readPages(marksDeleted ? `${path}&deleted_at=is.null` : path);
  if ('rows' in r) return r;
  return r.failed && tableMissing(r.failed) ? { rows: [], cut: false } : null;
}
/** What a proposal comes to: its items less the discount, plus tax, the way the client sees
 *  it (proposalTotals, as estimates use). F6: the file printed the stored subtotal, the items
 *  before discount and tax. A proposal with no items keeps its stored subtotal. */
export function proposalTotalCents(p: { line_items?: unknown; subtotal_cents?: unknown }): number {
  const t = proposalTotals(p.line_items);
  return t.subtotal_cents || !Number(p.subtotal_cents) ? t.total_cents : Math.max(0, Math.round(Number(p.subtotal_cents) || 0));
}

// ── item 212: the newer contact fields, the history and the conversations (pure) ─────────
export const CONTACT_HEADER = ['Name', 'Email', 'Phone', 'Second phone', 'Business', 'Job title', 'Street', 'Town', 'State', 'ZIP', 'Country', 'Tags', 'Notes', 'Good to know', 'How they found you', 'Joined your list', 'Added'];
/** One contact as contacts.csv shows it (before your own fields). The notes leave out the
 *  connect-on-signup marker, which is Studio OS's, not a note. */
export function contactRow(c: any, day: DayOf = utcDay): unknown[] {
  const a = normalizeAddress(c.address);
  const notes = s(c.notes).split(CONNECT_INTENT_TAG).join(' ').replace(/\s+\n/g, '\n').trim();
  return [c.name, c.email, c.phone, c.phone2, c.company, c.job_title, ...ADDRESS_KEYS.map((k) => a[k] || ''), normalizeTags(c.tags).join(', '), notes, c.good_to_know, c.found_via, day(c.subscribed_at), day(c.created_at)];
}
export const HISTORY_HEADER = ['When', 'Who', 'Deal', 'What', 'Subject', 'Words', 'Logged by', 'How'];
const LOG_WORD: Record<string, string> = { call: 'Call', email: 'Email', meeting: 'Meeting', note: 'Note' };
const VIA_WORD: Record<string, string> = { '': 'Logged by hand', app: 'Sent from Studio OS', bcc: 'From your BCC address' };
type Named = (id: unknown) => string;
/** history.csv, oldest first: the logs on people and customers, on deals (a removed one or a
 *  change line is no log), the notes on customers' records and the notes on enquiries. null
 *  when a read failed (READ-ME.txt names the file). Pure. */
export function historyRows(i: { personLogs: any[] | null; dealNotes: any[] | null; recordNotes: any[] | null; enquiries: any[] | null; personName: Named; clientName: Named; dealContact: Named; dealTitle: Named; siteClientName: Named; day?: DayOf }): unknown[][] | null {
  if (!i.personLogs || !i.dealNotes || !i.recordNotes || !i.enquiries) return null;
  const day = i.day || utcDay;   // sales item 233: the studio's own day
  const out: Array<{ at: string; row: unknown[] }> = [];
  for (const e of i.personLogs) {
    const at = s(e.occurred_at || e.created_at);
    out.push({ at, row: [day(at), e.contact_id ? i.personName(e.contact_id) : i.clientName(e.client_id), '', LOG_WORD[s(e.kind)] || 'Note', e.subject, e.body, e.actor, VIA_WORD[s(e.via)] ?? VIA_WORD[''] ] });
  }
  for (const e of i.dealNotes) {
    if (!isActivityRow(e)) continue;
    const d = e.detail || {}, at = s(d.occurred_at || e.created_at);
    out.push({ at, row: [day(at), i.dealContact(e.deal_id), i.dealTitle(e.deal_id), LOG_WORD[s(d.activity_kind)] || 'Note', d.subject, d.body, e.actor, VIA_WORD[s(d.via)] ?? VIA_WORD[''] ] });
  }
  for (const n of i.recordNotes) {
    const at = s(n.created_at);
    out.push({ at, row: [day(at), i.siteClientName(n.site_id), '', 'Note', '', n.body, n.author, n.audience === 'shared' ? 'On their record, shared with them' : 'On their record' ] });
  }
  for (const q of i.enquiries) {
    const n = leadNote(q.fields);
    if (n) out.push({ at: n.at || s(q.created_at), row: [day(n.at || q.created_at), s(q.name || q.email), '', 'Note', '', n.body, '', 'On their enquiry'] });
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map((x) => x.row);
}
export const MESSAGES_HEADER = ['When', 'Conversation', 'From', 'Message', 'Team only'];
/** messages.csv, oldest first: the messages on projects, the replies on support requests (the
 *  first message of each is in support-requests.csv) and your replies to enquiries (what they
 *  wrote is in enquiries.csv). null when a read failed. Pure. */
export function messageRows(i: { projectMsgs: any[] | null; supportMsgs: any[] | null; enquiries: any[] | null; projectName: Named; requestSubject: Named; day?: DayOf }): unknown[][] | null {
  if (!i.projectMsgs || !i.supportMsgs || !i.enquiries) return null;
  const day = i.day || utcDay;   // sales item 233: the studio's own day
  const from = (m: any) => s(m.author) || (m.author_kind === 'client' ? 'Your client' : 'Your studio');
  const out: Array<{ at: string; row: unknown[] }> = [];
  for (const m of i.projectMsgs) out.push({ at: s(m.created_at), row: [day(m.created_at), `Project: ${i.projectName(m.project_id) || 'a project'}`, from(m), m.body, m.audience === 'internal' ? 'yes' : ''] });
  for (const m of i.supportMsgs) out.push({ at: s(m.created_at), row: [day(m.created_at), `Support: ${i.requestSubject(m.request_id) || 'a request'}`, from(m), m.body, ''] });
  for (const q of i.enquiries) for (const r of leadReplies(q.fields)) out.push({ at: r.at || s(q.created_at), row: [day(r.at || q.created_at), `Enquiry: ${s(q.name || q.email) || 'someone'}`, 'Your studio', maybeArrived(r.body, !!r.unsure), ''] });
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map((x) => x.row);
}

// ── sales item 233: the money record (pure) ─────────────────────────────────────────────
// The first seven columns stay where they were, so a sheet built on the old file still lines up.
export const INVOICE_EXPORT_HEADER = ['Deal', 'Invoice', 'Amount', 'Status', 'Due', 'Paid on', 'Created', 'Number', 'How it was paid', 'Refunded', 'Late fee', 'Part payment toward'];
const centsOf = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
/** An invoice's status in the file's words: a refund or a dispute is said, and so is one that
 *  never went out. Its whole is what it came to with any part payments. Pure. */
export function invoiceStatusWord(v: any, wholeCents: number): string {
  const st = s(v?.status);
  if (st === 'paid') {
    const d = s(v.dispute_status);
    if (d === 'open') return 'disputed';
    if (d === 'lost') return 'dispute lost';
    const back = centsOf(v.refunded_cents);
    if (back > 0) return back >= wholeCents ? 'refunded' : 'paid, part refunded';
    return 'paid';
  }
  if (st === 'open' && v.processing_since) return 'payment on its way';
  if (st === 'open' && 'link_gen' in v && invoiceNotSent(v)) return 'not sent yet';
  return st;
}
/** invoices-and-payments.csv: one row per invoice, and per part payment (named under the invoice
 *  it paid toward). Pure. */
export function invoiceExportRows(invoices: any[], dealTitle: Named, day: DayOf = utcDay): unknown[][] {
  const byId = new Map(invoices.map((v) => [s(v.id), v]));
  const parts = new Map<string, number>();
  for (const v of invoices) if (v.payment_for && s(v.status) === 'paid') parts.set(s(v.payment_for), (parts.get(s(v.payment_for)) || 0) + centsOf(v.amount_cents));
  return invoices.map((v) => {
    const parent = v.payment_for ? byId.get(s(v.payment_for)) : null;
    const whole = centsOf(v.amount_cents) + (parts.get(s(v.id)) || 0);
    const how = s(v.status) === 'paid' ? (s(v.paid_method) ? (PAY_METHOD_LABEL[s(v.paid_method) as PayMethod] || 'Other') : 'Online') : '';
    return [dealTitle(v.deal_id), v.title, dollars(v.amount_cents), invoiceStatusWord(v, whole), s(v.due_date).slice(0, 10), day(v.paid_at), day(v.created_at),
      v.payment_for ? '' : invoiceNo(v.number), how, centsOf(v.refunded_cents) ? dollars(v.refunded_cents) : '', centsOf(v.late_fee_cents) ? dollars(v.late_fee_cents) : '',
      v.payment_for ? (invoiceNo(parent?.number) || 'an invoice') : ''];
  });
}
export const COST_EXPORT_HEADER = ['Deal', 'What', 'Amount', 'Paid on', 'Bill it to them', 'On invoice', 'Note', 'Added'];
/** costs.csv: what the studio paid out for its customers, and the invoice each went on. Pure. */
export function costExportRows(costs: any[], invoices: any[] | null, dealTitle: Named, day: DayOf = utcDay): unknown[][] {
  const byId = new Map((invoices || []).map((v) => [s(v.id), v]));
  return costs.map((c) => [dealTitle(c.deal_id), c.label, dollars(c.amount_cents), s(c.spent_on).slice(0, 10), c.bill === false ? 'no' : 'yes', c.invoice_id ? (invoiceNo(byId.get(s(c.invoice_id))?.number) || 'yes') : '', c.note, day(c.created_at)]);
}

/** Whether this caller may download everything: the owner always; a team seat only when its role may export
 *  (site_roles.ts). Builder 783d (plan 2.7, 4; decision 4): on a studio's home, every client's records come with it, so
 *  only an Owner or Admin (a Co-owner seat there) does; a Staff seat, by role or given, doesn't. A check that can't be
 *  read refuses. The account's own export asks it too, before it adds what the clients wrote (services.ts). */
export async function mayExportAll(site: SiteRow, principal: Principal): Promise<'yes' | 'role' | 'home'> {
  const role = String((principal as any)?.member?.role || '');
  if (role && (!isSiteRole(role) || !siteCan(role, 'export'))) return 'role';
  if (role && role !== 'business_owner') {
    // review of PR 711 (S2): the home on record, else the guess for a studio with none, as the other gates read it
    const { studioHomeOf } = await import('../lib/studio_home.ts');
    const h = await studioHomeOf(site).catch(() => ({ ok: false as const }));
    if (!h.ok || h.studio) return 'home';
  }
  return 'yes';
}
export async function handleSalesExport(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const may = await mayExportAll(site, principal);
  if (may !== 'yes') {
    const message = may === 'role' ? 'Downloading everything is for the studio’s owner.' : 'Downloading everything from the studio’s own site is for its Owners and Admins.';
    return new Response(JSON.stringify({ error: 'forbidden', message }), { status: 403, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
  const id = site.id;
  const labelsP = loadStageLabels(id).catch(() => null);
  const surveysP = surveyAnswersFor(id);   // builder item 863: null when they can't be read, and READ-ME.txt says so
  const reads = await Promise.all([
    readAll(`presence_contacts?site_id=eq.${id}&select=*`),
    readAll(`presence_deals?site_id=eq.${id}&select=*`),
    readAll(`presence_proposals?site_id=eq.${id}&select=*`),
    readAll(`presence_contracts?site_id=eq.${id}&select=*`),
    readAll(`presence_invoices?site_id=eq.${id}&select=*`),
    readPages(`presence_form_submissions?site_id=eq.${id}&select=*`).then((r) => ('rows' in r ? r : null)),   // builder item 885: an enquiry has no deleted_at to ask about (a wrong column refused the first read of every download)
    readAll(`presence_support_requests?site_id=eq.${id}&select=*`),
    readAll(`presence_deal_tasks?site_id=eq.${id}&select=*`),
    readAll(`presence_tasks?site_id=eq.${id}&select=*`),
    readAll(`presence_projects?site_id=eq.${id}&select=id,name`),
    readPages(`presence_service_links?agency_site_id=eq.${id}&select=customer_client_id,customer_site_id,status,created_at,id`).then((r) => ('rows' in r ? r : null)),
    readNew(`presence_estimates?site_id=eq.${id}&select=*`),
    readNew(`presence_recurring_invoices?site_id=eq.${id}&select=*`),
    // item 212: the history and the conversations. A person's or a customer's own logs
    // (0173; before it, none yet); a deal's logs are its note events, which keep no deleted_at
    readNew(`presence_person_events?site_id=eq.${id}&select=*`),
    readPages(`presence_deal_events?site_id=eq.${id}&kind=eq.note&select=*`).then((r) => ('rows' in r ? r : null)),
    readAll(`presence_project_messages?site_id=eq.${id}&select=*`),
    readAll(`presence_support_messages?site_id=eq.${id}&select=*`),
    readNew(`presence_customer_costs?site_id=eq.${id}&select=*`),   // sales item 233 (APPLY-0250; before it, none yet)
    readNew(`presence_customer_time?site_id=eq.${id}&select=*`, false),   // sales item 199 (APPLY-0675; before it, none yet)
  ]);
  const labels = await labelsP;
  const surveys = await surveysP;
  // sales item 199, third read, 2: the words of a time note are for the studio's own team (the rule /sales/time answers
  // by); whoever that page refuses gets the time, and no note. A team that couldn't be read is a no
  const timeWordsOk = reads[reads.length - 1]?.rows.some((t: any) => s(t.note)) ? await import('../lib/customer_time.ts').then((m) => m.readsTimeHere(site, principal)).catch(() => null) : true;
  const [contacts, deals, proposals, contracts, invoices, enquiries, support, dealTasks, tasks, projects, links, estimates, recurring, personLogs, dealNotes, projectMsgs, supportMsgs, costs, times] = reads.map((r) => (r ? r.rows : null));
  // which reads reached the bound, by the file each one fills (said so in READ-ME.txt)
  const CUT_FILE = ['contacts.csv', 'deals.csv', 'proposals.csv', 'agreements.csv', 'invoices-and-payments.csv', 'enquiries.csv', 'support-requests.csv', 'tasks.csv', 'tasks.csv', 'tasks.csv', 'customers.csv', 'estimates.csv', 'recurring-invoices.csv', 'history.csv', 'history.csv', 'messages.csv', 'messages.csv', 'costs.csv', 'time.csv'];
  // sales item 233: every moment is filed on the studio's own day
  const zone = await studioZone(id);
  const day = studioDayOf(zone);
  const cutFiles = [...new Set(reads.map((r, i) => (r && r.cut ? CUT_FILE[i] : '')).filter(Boolean))];
  // item 212: the notes kept on each customer's own record live on that customer's site
  const customerSites = [...new Set((links || []).map((l: any) => s(l.customer_site_id)).filter((x: string) => UUID_RE.test(x)))];
  let recordNotes: any[] | null = [];
  for (let i = 0; i < customerSites.length && recordNotes; i += 100) {
    const r = await readAll(`presence_relationship_notes?site_id=in.(${customerSites.slice(i, i + 100).join(',')})&select=*`);
    if (r && r.cut) cutFiles.push('history.csv');
    recordNotes = r ? recordNotes.concat(r.rows) : null;
  }
  const fieldDefs = await loadContactFieldDefs(id).catch(() => null);   // not read: contacts.csv is named so, never sent without those columns
  // the customers behind this studio's service links (one batched read)
  // the ones with a link, and (sales item 199) the ones known only by a won deal whose time or costs were logged
  const clientIds = [...new Set([...(links || []), ...(times || []), ...(costs || [])].map((l: any) => s(l.customer_client_id)).filter((x: string) => UUID_RE.test(x)))];
  let clients: any[] | null = [];
  for (let i = 0; i < clientIds.length && clients; i += 100) {
    const r = await svc(`clients?id=in.(${clientIds.slice(i, i + 100).join(',')})&select=id,name,email,contact_email,status,created_at`).catch(() => null);
    clients = r && r.ok ? clients.concat(rows(r)) : null;
  }
  // sales item 616: the email of a customer who was never invited stands on their main contact
  const mains = await (await import('../lib/own_person.ts')).ownPeople(id, clientIds).catch(() => null);
  const emailOf = (c: any) => customerEmail(c, mains?.of.get(s(c.id))?.own?.email) || (mains || c.status === 'deleted' ? '' : 'couldn’t be read');
  const clientById = new Map((clients || []).map((c: any) => [s(c.id), c]));
  const contactById = new Map((contacts || []).map((c: any) => [s(c.id), c]));
  const dealById = new Map((deals || []).map((d: any) => [s(d.id), d]));
  const projectById = new Map((projects || []).map((p: any) => [s(p.id), p]));
  const stage = (k: unknown) => (labels && labels[s(k)]) || s(k);
  const dealTitle = (dealId: unknown) => s(dealById.get(s(dealId))?.title);
  const contactEmail = (cid: unknown) => s(contactById.get(s(cid))?.email);
  // item 212: who a line is about, as the lists name them
  const personName = (cid: unknown) => { const c = contactById.get(s(cid)); return c ? s(c.name || c.email) : ''; };
  const clientName = (id2: unknown) => { const c = clientById.get(s(id2)); return c ? s(c.name || c.email || c.contact_email) : ''; };
  const siteClient = new Map((links || []).filter((l: any) => l.customer_site_id).map((l: any) => [s(l.customer_site_id), s(l.customer_client_id)]));
  const requestById = new Map((support || []).map((r: any) => [s(r.id), r]));
  const history = historyRows({ personLogs, dealNotes, recordNotes, enquiries, personName, clientName, dealContact: (dealId) => personName(dealById.get(s(dealId))?.contact_id), dealTitle, siteClientName: (site2) => clientName(siteClient.get(s(site2))), day });
  const messages = messageRows({ projectMsgs, supportMsgs, enquiries, projectName: (pid) => s(projectById.get(s(pid))?.name), requestSubject: (rid) => s(requestById.get(s(rid))?.subject), day });

  // sales item 360 (F527): the day a deal was won is its move into Won, as Analytics dates it; one never made a
  // customer had no day at all. A move that couldn't be read is said, never a blank.
  const closes = deals ? await readCloseDates(deals, `site_id=eq.${id}`) : { closedAt: {} as Record<string, string>, partial: false };
  const wonOn = (d: any) => { if (!isWonDeal(d)) return ''; const at = closes.closedAt[s(d.id)] || d.converted_at; return at ? day(at) : closes.partial ? 'couldn’t be read' : ''; };

  const files: Array<{ name: string; header: string[]; rows: unknown[][] | null }> = [
    { name: 'customers.csv', header: ['Customer', 'Email', 'Working together', 'Since'],
      rows: links && clients ? (links as any[]).filter((l) => clientById.has(s(l.customer_client_id))).map((l) => { const c = clientById.get(s(l.customer_client_id)); return [c.name, emailOf(c), l.status, day(l.created_at)]; }) : null },
    // item 212: every field a contact keeps, your own fields last (one column each, by their label)
    { name: 'contacts.csv', header: [...CONTACT_HEADER, ...(fieldDefs || []).map((f) => f.label)],
      rows: contacts && fieldDefs && contacts.map((c) => [...contactRow(c, day), ...fieldDefs.map((f) => s(c.custom && typeof c.custom === 'object' ? (c.custom as any)[f.key] : ''))]) },
    { name: 'deals.csv', header: ['Deal', 'Stage', 'Value', 'Expected close', 'Where it came from', 'How they found you', 'Contact email', 'Not a fit because', 'Opened', 'Won on', 'Rounds of changes included'],
      rows: deals && deals.map((d) => [d.title, stage(d.stage), dollars(d.expected_value_cents), d.expected_close, d.source, d.found_via, contactEmail(d.contact_id), d.lost_reason, day(d.created_at), wonOn(d), d.revision_rounds ?? '']) },
    { name: 'proposals.csv', header: ['Deal', 'Proposal', 'Version', 'Status', 'Total', 'Sent', 'Decided', 'Accepted by', 'Reminded'],
      rows: proposals && proposals.map((p) => [dealTitle(p.deal_id), p.title, p.version, p.status, dollars(proposalTotalCents(p)), day(p.sent_at), day(p.decided_at), p.decided_name, day(p.reminded_at)]) },
    { name: 'agreements.csv', header: ['Deal', 'Agreement', 'Status', 'Sent', 'Signed', 'Signed by', 'Reminded'],
      rows: contracts && contracts.map((c) => [dealTitle(c.deal_id), c.title, c.status === 'voided' ? 'withdrawn' : c.status, day(c.sent_at), day(c.signed_at), c.signer_name || c.signed_name, day(c.reminded_at)]) },
    { name: 'estimates.csv', header: ['Deal', 'Estimate', 'Version', 'Extra work', 'Status', 'Total', 'Sent', 'Answered', 'Approved by', 'Their note', 'Reminded'],
      rows: estimates && estimates.map((e) => [dealTitle(e.deal_id), e.title, e.version ?? 1, e.extra_work ? 'yes' : '', e.status === 'declined' ? 'not now' : e.status, dollars(proposalTotals(e.line_items).total_cents), day(e.sent_at), day(e.decided_at), e.decided_name, e.decided_note, day(e.reminded_at)]) },
    { name: 'recurring-invoices.csv', header: ['Deal', 'What it’s for', 'Amount', 'How often', 'Next invoice', 'Sent so far', 'How many in all', 'Status', 'Started'],
      rows: recurring && recurring.map((r) => [dealTitle(r.deal_id), r.title, dollars(r.amount_cents), r.every === 'quarter' ? 'every 3 months' : r.every === 'year' ? 'every year' : 'every month', s(r.next_on).slice(0, 10), r.sent_count, r.times ?? 'until stopped', r.status, day(r.created_at)]) },
    // sales item 233: the number, how it was paid, what was refunded and any late fee
    { name: 'invoices-and-payments.csv', header: INVOICE_EXPORT_HEADER, rows: invoices && invoiceExportRows(invoices, dealTitle, day) },
    { name: 'costs.csv', header: COST_EXPORT_HEADER, rows: costs && costExportRows(costs, invoices, dealTitle, day) },   // sales item 233
    // sales item 199: time logged on each customer
    { name: 'time.csv', header: ['Customer', 'Day', 'Minutes', 'Note', 'Logged on'],
      rows: times && clients && times.map((t) => [clientName(t.customer_client_id), s(t.day).slice(0, 10), t.minutes, timeWordsOk ? t.note : '', day(t.created_at)]) },
    { name: 'enquiries.csv', header: ['Name', 'Email', 'Phone', 'Message', 'Page', 'Status', 'Spam', 'Received'],
      rows: enquiries && enquiries.map((e) => [e.name, e.email, e.phone, e.message, e.source_page, e.status, e.spam ? 'yes' : '', day(e.created_at)]) },
    { name: 'support-requests.csv', header: ['Subject', 'From', 'Status', 'Priority', 'Opened', 'Resolved', 'First message'],
      rows: support && support.map((r) => [r.subject, clientById.get(s(r.client_id))?.name || (s(r.requester).includes('@') ? r.requester : ''), r.status, r.priority, day(r.created_at), day(r.resolved_at), r.body]) },
    { name: 'history.csv', header: HISTORY_HEADER, rows: history },
    { name: 'messages.csv', header: MESSAGES_HEADER, rows: messages },
    // builder item 863: what clients said when a project was done
    { name: 'survey-answers.csv', header: ['Project', 'Customer', 'Email', 'Rating', 'What they wrote', 'Answered'],
      rows: surveys && surveys.map((a) => { const w = surveyCells(a.message); return [s(projectById.get(s(a.project_id))?.name), clientName(a.client_id) || a.name, a.email, w.rating, w.words, day(a.at)]; }) },
    { name: 'tasks.csv', header: ['For', 'Task', 'Due', 'Status'],
      rows: dealTasks && tasks ? [
        // sales item 360: a person's or a customer's to-do says whose ("Deal: " with nothing after it), and your own says so
        ...dealTasks.map((t) => [t.deal_id ? 'Deal: ' + dealTitle(t.deal_id) : t.contact_id ? 'Person: ' + personName(t.contact_id) : t.client_id ? 'Customer: ' + s(clientById.get(s(t.client_id))?.name) : 'Your own', t.title, s(t.due_date).slice(0, 10), t.status]),
        ...tasks.map((t) => ['Project: ' + s(projectById.get(s(t.project_id))?.name), t.title, s(t.due_date).slice(0, 10), t.status]),
      ] : null },
  ];
  const enc = new TextEncoder();
  const today = day(new Date().toISOString()) || new Date().toISOString().slice(0, 10);   // sales item 233: the studio's day, in the READ-ME and the file's name
  const missing = files.filter((f) => !f.rows).map((f) => f.name);
  const readme = [
    `Your studio's data, downloaded ${today}.`,
    '',
    'Each file opens in Excel, Numbers or Google Sheets. Amounts are in dollars.',
    'history.csv holds every call, email, meeting and note you logged. messages.csv holds your conversations with customers. survey-answers.csv holds what clients said when their project was done.',
    'invoices-and-payments.csv gives each invoice its number, how it was paid, what was refunded and any late fee. costs.csv holds what you paid out for customers, and the invoice each one went on. time.csv holds the time you logged on each customer.',
    `Dates are your studio's own day (${zone || 'America/Los_Angeles'}).`,
    ...(timeWordsOk ? [] : ['', timeWordsOk === null ? 'The notes in time.csv are left out: we couldn\'t check just now that you\'re on the studio\'s team. Download again in a minute to get them.' : 'The notes in time.csv are left out: only the studio\'s team can read them.']),
    ...(missing.length ? ['', `These couldn't be read just now, so they aren't included: ${missing.join(', ')}. Download again in a minute to get them.`] : []),
    // F6: a table past the bound says where it stops, never a file that just ends
    ...(cutFiles.length ? ['', `These hold only their first ${(EXPORT_PAGE * EXPORT_PAGES).toLocaleString('en-US')} rows, oldest first: ${[...new Set(cutFiles)].join(', ')}. Write to us for the rest.`] : []),
  ].join('\r\n') + '\r\n';
  const zip = zipStore([
    { name: 'READ-ME.txt', data: enc.encode(readme) },
    ...files.filter((f) => f.rows).map((f) => ({ name: f.name, data: enc.encode(toCsv(f.header, f.rows as unknown[][])) })),
  ]);
  return new Response(zip.buffer as ArrayBuffer, { status: 200, headers: { ...cors, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="studio-data-${today}.zip"`, 'Cache-Control': 'no-store' } });
}
