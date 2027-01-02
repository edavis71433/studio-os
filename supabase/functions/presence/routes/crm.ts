// ── /crm/* — the Client Relationship Center (Phase C) ────────────────────────
// An operational relationship hub, not a sales CRM. It AGGREGATES existing
// signals (publishes, changes, connected events, moments, approvals) into one
// calm per-client view, plus relationship notes. Reachable through the normal
// site gate; the reviewer boundary already refuses /crm/* (it's the workspace).
// Audience: the studio side (operator + agency) sees internal items; the client
// side (a business owner on their own account) sees only shared items. This uses
// existing principal/agency signals — permission/visibility models unchanged.
//   GET  /crm/profile              — profile + calm health + relationship summary
//   GET  /crm/timeline             — unified activity feed (audience-filtered)
//   GET  /crm/notes                — relationship notes (internal hidden from client side)
//   POST /crm/notes                — add { audience, body }
//   POST /crm/notes/:id/pin        — { pinned }
//   DELETE /crm/notes/:id          — soft-delete
import { dealsOfCustomerForStudio, dealsOfPerson } from '../lib/customer_invoices.ts';
import { loadCustomerNames } from '../lib/customer_names.ts';
import { keptRecords, ownPeople, ownPersonOf, rowsOrThrow, whoseAddress } from '../lib/own_person.ts';
import type { ReadRows } from '../lib/own_person.ts';
import { normEmail } from '../lib/contact_email.ts';
import { loadStageLabels, renameMovedTo, DEFAULT_STAGE_LABEL } from '../lib/stage_names.ts';
import { callerToday } from '../lib/sales_lifecycle.ts';
import { json } from '../../_shared/http.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { studioMember } from '../agency/auth.ts';
import { loadProfile, loadTimeline, listNotes, addNote, setNotePinned, deleteNote } from '../crm/store.ts';
import { filterTimeline, relationshipSummary, isAudience, cleanNoteBody } from '../crm/contract.ts';
import { mapConversationItem, mapSiteEvent, mapDealEvent, mapDoneTask, mergeActivity, buildUpcoming, jobNames, jobsShareATitle, onJob, type ActivityItem, type Job } from '../crm/activity.ts';
import { svc, mustRows, ReadFailed } from '../lib/db.ts';
import { SENT_INVOICE_FILTER, invoiceNotSent } from '../lib/money_state.ts';
import { linksForCustomer, healUnstampedSupport } from '../lib/service_bridge.ts';
import { resolveSite } from '../lib/site.ts';
import { callerOwnSiteId } from '../lib/studio_book.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { shownProjects } from '../lib/service_bridge.ts';   // builder 954: which projects are still there
import { leadProject, readLeadProject } from '../lib/lead_project.ts';   // sales item 452: which of a customer's projects stands for them
import { CONTACT_MORE_COLS, addressLine } from '../lib/contact_fields.ts';
import { withSentEmails } from '../lib/record_files.ts';   // sales item 203
import { bareLetters, letterPattern } from '../../_shared/letters.ts';   // sales item 413
import { cleanSearch, phoneDigits, phonePattern, phoneHas, snippet, arrangeResults, shortDate, invoiceNumberQuery, personFoundBy, LOGGED_WORD, type SearchResult } from '../lib/record_search.ts';
import { cleanTag } from '../lib/contact_fields.ts';
import { invoiceNo } from '../lib/invoice_no.ts';   // builder item 505: not the whole documents code, at every wake
import { studioZone } from '../lib/studio_clock.ts';
import { todayIn } from '../lib/special_dates.ts';
import { messageSide, replySide, sidesFrom, type Side } from '../lib/message_side.ts';
import { CONNECT_INTENT_TAG } from '../lib/connect_intent.ts';   // builder item 505: not the whole sales code, at every wake

/** Sales item 395: of a customer's deals by the studio's rule, the one their record opens on: the newest made into them, else
 *  (sales item 453) their main contact's newest, else the newest of all. */
async function mainDeal(studioSiteId: string, clientId: string, deals: any[] | null, read?: ReadRows): Promise<any | null> {
  const all = deals || [], started = all.find((d) => d.converted_client_id);
  if (started || new Set(all.map((d) => d.contact_id)).size < 2) return started || all[0] || null;
  const own = await ownPersonOf(studioSiteId, clientId, read).catch(() => null);
  return (own && all.find((d) => String(d.contact_id) === String(own.id))) || all[0];
}

/** Sales item 462: a customer's jobs, as their record names them: their deals, and every project that never was one, by its own name. `madeAs`: which deal each
 *  project was made from. The page's list and the lines under it are named from the same jobs, so one job has one name. */
const jobsAnd = (deals: any[], projects: any[]): { all: Job[]; madeAs: Map<string, string> } => {
  const ids = new Set(deals.map((d) => String(d.id))), madeAs = new Map<string, string>(deals.filter((d) => d.created_project_id).map((d) => [String(d.created_project_id), String(d.id)]));
  for (const p of projects) if (ids.has(String(p.deal_id))) madeAs.set(String(p.id), String(p.deal_id));
  return { madeAs, all: [...deals, ...projects.filter((p) => !p.deleted_at && !madeAs.has(String(p.id))).map((p) => ({ id: p.id, title: p.name || 'Project', created_at: p.created_at }))] };
};
/** …and what each is called beside its lines (crm/activity.ts jobNames); none for one job. */
const namesOf = async (studioSiteId: string, jobs: Job[]): Promise<Map<string, string>> =>
  jobs.length < 2 ? new Map() : jobNames(jobs, jobsShareATitle(jobs) ? await studioZone(studioSiteId).catch(() => '') : '');

/** W3: resolve this customer's Pipeline deal + linked project so the studio can
 *  open them in context from the CRM (studio-side only; additive, best-effort).
 *  The deal lives on the agency site (converted_client_id = this client); the
 *  project comes through the Agency–Client Bridge. */
async function crmContext(site: SiteRow, studioSiteId: string): Promise<{ deal_id?: string; project_id?: string }> {
  const ctx: { deal_id?: string; project_id?: string } = {};
  if (!site.client_id || !studioSiteId) return ctx;
  try {
    // this studio's deal and project for the customer — never another studio's (S3)
    const [dealR, links] = await Promise.all([
      dealsOfCustomerForStudio(studioSiteId, String(site.client_id), { select: 'updated_at' }),   // sales items 395, 453: a job nobody has started is theirs too
      linksForCustomer(site.client_id).catch(() => []),   // builder 888: a failed read leaves out the project's door, never the deal's
    ]);
    const dealId = (await mainDeal(studioSiteId, String(site.client_id), dealR))?.id || null;
    if (dealId) ctx.deal_id = dealId;
    const lead = await readLeadProject(studioSiteId, links.filter((l) => String(l.agency_site_id) === studioSiteId));   // sales item 452
    if (lead) ctx.project_id = lead.id;
  } catch { /* doorways are additive — never block the profile */ }
  return ctx;
}

/** The studio side sees internal items; the client side sees only shared. */
async function isStudioSide(jwt: string, principal: Principal): Promise<boolean> {
  if (principal.kind === 'staff' || principal.kind === 'system') return true;
  try { return !!(await studioMember({ jwt, studioWant: principal.studioWant })); } catch { return false; }
}

const one = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json[0] : null) as any;
const arr = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
/** The rows of one part of a record's history. A part that couldn't be read is left out and `tell` is called, so the page can say
 *  some of it is missing. A table or column this database doesn't have yet (400, 404) has nothing in it, and isn't told. */
type Part = (read: Promise<{ ok?: boolean; status?: number; json?: unknown }>) => Promise<any[]>;
const partOf = (tell: () => void): Part => (read) =>
  read.then((r) => { if (!r?.ok && r?.status !== 400 && r?.status !== 404) tell(); return r?.ok ? arr(r) : []; }, () => { tell(); return []; });

/** Resolve a customer's identity keys (auth id via their contact + emails) so a
 *  project-less support request they filed still ties to them. `clients` has NO
 *  auth_user_id column — it lives on the linked contact. Mirrors project_comms.
 *  Also returns the raw email addresses (original + lowercased) so email-keyed
 *  channels (bookings, broadcast sends) can join onto the same identity. */
async function customerRequesterKeys(_agencySiteId: string, clientId: string, part: Part = partOf(() => {})): Promise<{ keys: string[]; emails: string[] }> {
  if (!clientId) return { keys: [], emails: [] };
  const c = (await part(svc(`clients?id=eq.${clientId}&select=email,contact_email,contact_id&limit=1`)))[0];
  if (!c) return { keys: [], emails: [] };
  let authId = '';
  if (c.contact_id) { const ct = (await part(svc(`contacts?id=eq.${c.contact_id}&select=auth_user_id&limit=1`)))[0]; authId = ct?.auth_user_id ? String(ct.auth_user_id) : ''; }
  const raw = [authId, c.email, c.contact_email].filter((k) => k != null && String(k).trim() !== '').map((k) => String(k));
  const emails = [...new Set(raw.filter((k) => k.includes('@')).flatMap((e) => [e, e.toLowerCase()]))];
  return { keys: raw.map((k) => encodeURIComponent(`"${k.replace(/"/g, '')}"`)), emails };
}

/** ── /crm/search — ⌘K across everything the studio keeps (sales item 84) ──
 *  People (customers, contacts, a phone number by its digits), their websites and
 *  domains, website enquiries, deals and their documents (proposals, estimates,
 *  agreements), money, projects, to-dos, messages and notes: each result in its
 *  group (lib/record_search.ts) and opening where it lives. Studio-side only. Each
 *  place is read on its own: one that fails leaves its group out and the answer
 *  says `partial`; when every read fails the answer is 502, never "nothing matches". */
const DOC_WORD: Record<string, Record<string, string>> = {
  proposal: { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' },
  estimate: { draft: 'Draft', sent: 'Sent', approved: 'Approved', declined: 'Declined' },
  agreement: { draft: 'Draft', sent: 'Sent', signed: 'Signed', voided: 'Voided' },
};
const quoteOf = (t: string) => `“${t}”`;
/** The studio's client websites (its portfolio) with their names and domains, and
 *  its own site. Read only for a studio member; platform staff search without them. */
async function searchSites(agencyId: string, own: SiteRow): Promise<{ sites: Array<{ id: string; name: string; domain: string; status: string; edition: string; own: boolean }>; ok: boolean; open?: string[] }> {
  // builder item 615: a workspace made only for a customer's portal is no website (0394; before it, every row)
  let links = await svc(`presence_agency_clients?agency_id=eq.${agencyId}&status=eq.active&select=site_id,portal_only&limit=1000`);
  if (!links.ok) return { sites: [], ok: false };
  const ids = [...new Set([...arr(links).filter((l: any) => l.portal_only !== true).map((l: any) => String(l.site_id || '')), String(own.id)].filter((x) => UUID_RE.test(x)))];
  const IN = `in.(${ids.join(',')})`;
  const [sitesR, identR] = await Promise.all([
    svc(`presence_sites?id=${IN}&select=id,client_id,custom_domain,status,edition&limit=1000`),
    svc(`presence_identity?site_id=${IN}&select=site_id,business_name&limit=1000`),
  ]);
  const open = arr(links).map((l: any) => String(l.site_id || ''));   // every website the studio can open, a portal's workspace too (sales item 324)
  if (!sitesR.ok) return { sites: [], ok: false, open };
  const rowsS = arr(sitesR);
  const bizBy: Record<string, string> = {};
  for (const i of arr(identR)) if (i.business_name) bizBy[String(i.site_id)] = String(i.business_name);
  const clientIds = [...new Set(rowsS.map((x: any) => String(x.client_id || '')).filter((x) => UUID_RE.test(x)))];
  const clientsR = clientIds.length ? await svc(`clients?id=in.(${clientIds.join(',')})&select=id,name&limit=1000`) : { ok: true, json: [] };
  const clientName: Record<string, string> = {};
  for (const c of arr(clientsR)) clientName[String(c.id)] = String(c.name || '');
  return {
    ok: identR.ok && clientsR.ok, open,
    sites: rowsS.map((x: any) => ({ id: String(x.id), name: bizBy[String(x.id)] || clientName[String(x.client_id)] || '', domain: String(x.custom_domain || ''), status: String(x.status || ''), edition: String(x.edition || ''), own: String(x.id) === String(own.id) })),
  };
}
const siteWord = (s: { status: string; edition: string }) => s.edition === 'monitor' ? 'Hosted elsewhere' : s.status === 'live' ? 'Live' : s.status === 'paused' ? 'Offline' : 'Not live yet';

/** Staff on a studio they themselves own: that studio's member, so search reads its portfolio. Null for
 *  staff on any other studio, or with no studio of their own. Never throws. */
async function ownStudioMember(jwt: string, site: SiteRow, principal: Principal) {
  if (!jwt) return null;
  try {
    const [m, mine] = await Promise.all([studioMember({ jwt, studioWant: principal.studioWant }).catch(() => null), resolveSite(jwt).catch(() => null)]);
    return m && (m.home_site_id ? m.home_site_id === String(site.id) && !!mine && String(mine.id) === String(site.id) : mine && String(mine.id) === String(site.id)) ? m : null;   // builder 783c: the studio's home
  } catch { return null; }
}

export async function handleCrmSearch(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const staff = principal.kind === 'staff' || principal.kind === 'system';
  // sales item 299: the platform's owner also owns a studio. On that studio's own site they are its member
  // too, so its websites are found ("greenway" found the customer, their person and their project, never
  // their website); staff looking at another studio still search without them
  const member = staff ? await ownStudioMember(jwt, site, principal) : await studioMember({ jwt, studioWant: principal.studioWant }).catch(() => null);
  if (!staff && !member) return json({ data: { results: [] } }, 200, cors);
  const u = new URL(req.url);
  const q = cleanSearch(u.searchParams.get('q'));
  if (q.length < 2) return json({ data: { results: [] } }, 200, cors);
  // review of PR 715 (S3): only the areas the caller's menu has are read, by the menu's own rule (lib/search_areas.ts,
  // loaded on the first search): a plan or a role without Sales finds no deal, document or invoice
  const can = await import('../lib/search_areas.ts').then((m) => m.searchAreasFor(principal, jwt, site, !!member));
  const S = site.id, eq = encodeURIComponent(q), like = `ilike.*${eq}*`, ql = q.toLowerCase();
  // number and payment_for: APPLY-0167. Builder item 804: stripe_url, first_sent_at, link_gen (APPLY-0188) and
  // processing_since (0132) say whether an invoice ever went out, by the rule Invoices uses (invoiceNotSent)
  const INV_SEL = 'id,title,amount_cents,status,deal_id,number,payment_for,stripe_url,first_sent_at,link_gen,processing_since';
  // review of PR 715 (S4): a database without those columns refuses the read, so it goes again with the older select,
  // whose rows can't say an invoice never went out and keep the words they had (`unsure`, invState below)
  const INV_OLD = 'id,title,amount_cents,status,deal_id,number,payment_for';
  const hit = (s: unknown) => String(s || '').toLowerCase().includes(ql);
  // sales item 413: "jose" finds José, and "josé" a Jose. `like` and `hit` go letter for letter, and what they find comes first;
  // `near` is without the accents. The database has one more question for that, ten people at most however many there are
  const bareQ = bareLetters(q), near = (...all: unknown[]) => all.some((s) => bareLetters(s).includes(bareQ)), later: SearchResult[] = [];
  const nameQ = encodeURIComponent(letterPattern(q));
  // sales item 120 (code pass finding 55): an invoice by its number. "#0013", "0013" and
  // "invoice 13" mean invoice 13 and never an amount; plain "13" may be either
  const invNo = invoiceNumberQuery(ql);
  // Phase 2 (search across everything): a money word ("invoice", "owed", "unpaid") lists what's open
  const moneyWord = !invNo?.only && /^(inv|invoice|invoices|owed|unpaid|outstanding|money|paid)/.test(ql);
  const cents = !invNo?.only && /^\$?\d{2,}(\.\d{2})?$/.test(ql) ? Math.round(Number(ql.replace('$', '')) * 100) : 0;
  const phone = phoneDigits(q), pat = phone ? encodeURIComponent(phonePattern(phone)) : '';
  // the words inside notes, messages and enquiries are looked through from three letters on
  const deep = q.length >= 3;
  let asked = 0, failed = 0;
  const read = async (path: string): Promise<any[]> => {
    asked++;
    try { const r = await svc(path); if (!r.ok) { failed++; return []; } return arr(r); } catch { failed++; return []; }
  };
  const none = Promise.resolve([] as any[]);
  const nearP = can.people && nameQ ? read(`presence_contacts?site_id=eq.${S}&deleted_at=is.null&or=(name.imatch.${nameQ},company.imatch.${nameQ})&select=id,name,email,company&order=updated_at.desc&limit=10`) : none;
  const invQ = invNo?.only
    ? `presence_invoices?site_id=eq.${S}&deleted_at=is.null&number=eq.${invNo.number}&select=${INV_SEL}&limit=6`
    : moneyWord
    ? `presence_invoices?site_id=eq.${S}&deleted_at=is.null&status=eq.open&select=${INV_SEL}&order=created_at.desc&limit=6`
    : `presence_invoices?site_id=eq.${S}&deleted_at=is.null&or=(title.${like}${cents ? `,amount_cents.eq.${cents}` : ''}${invNo ? `,number.eq.${invNo.number}` : ''})&select=${INV_SEL}&order=created_at.desc&limit=6`;
  const invoicesRead = async (): Promise<any[]> => {
    asked++;
    try { const r = await svc(invQ); if (r.ok) return arr(r); } catch { /* the older select, below */ }
    asked--;   // read() counts the older one
    return (await read(invQ.replace(`select=${INV_SEL}`, `select=${INV_OLD}`))).map((v: any) => ({ ...v, unsure: true }));
  };
  // the websites are read for a client's notes too (their ids), and listed only where the menu has Sites
  let openSites: Set<string> | null = null;   // null: not read, so nothing is ruled out
  const sitesP = member && (can.websites || can.people) ? (asked++, searchSites(String(member.agency_id), site).then((x) => { if (!x.ok) failed++; if (x.open) openSites = new Set(x.open); return x.sites; }, () => { failed++; return [] as Awaited<ReturnType<typeof searchSites>>['sites']; })) : Promise.resolve([] as Awaited<ReturnType<typeof searchSites>>['sites']);
  // builder item 503: the customers are read the moment the links are in, beside the rest of the wave,
  // not after all of it: they need only the links (the same ids, in the order the links give them)
  const linksP = can.people ? read(`presence_service_links?agency_site_id=eq.${S}&status=eq.active&select=customer_client_id,customer_site_id&limit=200`) : none;
  const customersP = linksP.then((ls: any[]) => {
    const ids = [...new Set(ls.map((l: any) => String(l.customer_client_id || '')).filter(Boolean))];
    return ids.length ? read(`clients?id=in.(${ids.join(',')})&select=id,name,email&limit=200`) : [];
  });
  // builder item 735 (review F522): the day beside a result is the studio's own; London's is tomorrow's from 4 PM in
  // Burbank. When its clock can't be read the day is left out, never guessed
  const zoneP = studioZone(String(S)).catch(() => null);
  // sales item 192: a whole tag ("restaurant"), as the list's tag filter reads one
  const tag = cleanTag(q), tagQ = tag ? `,tags.cs.${encodeURIComponent(`{"${tag}"}`)}` : '';
  const [contacts, phoneContacts, moreContacts, deals, projects, links, invoices, enquiries, phoneEnquiries, proposals, estimates, agreements, dealTasks, projectTasks, support, supportReplies, projectMsgs, logged, personLogged, sites, nearContacts, stageLabels] = await Promise.all([
    // sales item 248: from three letters on, a person's "Good to know about them" is looked in too (APPLY-0287's column)
    !can.people ? none : read(`presence_contacts?site_id=eq.${S}&deleted_at=is.null&or=(name.${like},email.${like},company.${like}${deep ? `,notes.${like},good_to_know.${like}` : ''})&select=id,name,email,phone,company,notes,good_to_know&order=updated_at.desc&limit=10`),
    phone && can.people ? read(`presence_contacts?site_id=eq.${S}&deleted_at=is.null&phone=ilike.${pat}&select=id,name,email,phone,company&order=updated_at.desc&limit=25`) : none,
    // sales item 192: a job title, a town, a tag, and a second phone by its digits (APPLY-0166's columns)
    !can.people ? none : read(`presence_contacts?site_id=eq.${S}&deleted_at=is.null&or=(job_title.${like},address->>city.${like}${tagQ}${phone ? `,phone2.ilike.${pat}` : ''})&select=id,name,email,phone,phone2,company,job_title,address,tags&order=updated_at.desc&limit=25`),
    !can.deals ? none : read(`presence_deals?site_id=eq.${S}&deleted_at=is.null&or=(title.${like}${deep ? `,notes.${like}` : ''})&select=id,title,stage,notes,converted_client_id&order=updated_at.desc&limit=10`),
    !can.projects ? none : read(`presence_projects?site_id=eq.${S}&deleted_at=is.null&name=${like}&select=id,name,status&limit=6`),
    linksP,
    can.money ? invoicesRead() : none,
    !can.inbox ? none : read(`presence_form_submissions?site_id=eq.${S}&spam=eq.false&or=(name.${like},email.${like}${deep ? `,message.${like}` : ''})&select=id,name,email,message,created_at&order=created_at.desc&limit=6`),
    phone && can.inbox ? read(`presence_form_submissions?site_id=eq.${S}&spam=eq.false&phone=ilike.${pat}&select=id,name,email,phone,created_at&order=created_at.desc&limit=10`) : none,
    !can.deals ? none : read(`presence_proposals?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,deal_id,title,status,created_at&order=created_at.desc&limit=4`),
    !can.deals ? none : read(`presence_estimates?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,deal_id,title,status,created_at&order=created_at.desc&limit=4`),
    !can.deals ? none : read(`presence_contracts?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,deal_id,title,status,created_at&order=created_at.desc&limit=4`),
    // item 85: a to-do may be for a person or a customer (APPLY-0173); before it, the older select
    !can.todos ? none : svc(`presence_deal_tasks?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,deal_id,contact_id,client_id,title,due_date,status&order=created_at.desc&limit=4`).then((r) => r.ok ? arr(r) : read(`presence_deal_tasks?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,deal_id,title,due_date,status&order=created_at.desc&limit=4`)).catch(() => read(`presence_deal_tasks?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,deal_id,title,due_date,status&order=created_at.desc&limit=4`)),
    !can.projects ? none : read(`presence_tasks?site_id=eq.${S}&deleted_at=is.null&title=${like}&select=id,project_id,title,due_date,status&order=created_at.desc&limit=4`),
    deep && can.inbox ? read(`presence_support_requests?site_id=eq.${S}&deleted_at=is.null&or=(subject.${like},body.${like})&select=id,subject,body,created_at&order=created_at.desc&limit=4`) : none,
    deep && can.inbox ? read(`presence_support_messages?site_id=eq.${S}&deleted_at=is.null&body=${like}&select=id,request_id,body,created_at&order=created_at.desc&limit=4`) : none,
    deep && can.projects ? read(`presence_project_messages?site_id=eq.${S}&deleted_at=is.null&body=${like}&select=id,project_id,body,created_at&order=created_at.desc&limit=4`) : none,
    deep && can.deals ? read(`presence_deal_events?site_id=eq.${S}&kind=eq.note&detail->>body=${like}&select=id,deal_id,detail,created_at&order=created_at.desc&limit=4`) : none,
    // sales item 192: a call, email, meeting or note logged on a person or a customer with no deal (0173)
    deep && can.people ? read(`presence_person_events?site_id=eq.${S}&deleted_at=is.null&or=(body.${like},subject.${like})&select=id,kind,body,subject,via,occurred_at,created_at,contact_id,client_id&order=occurred_at.desc&limit=4`) : none,
    sitesP,
    nearP,
    can.deals ? loadStageLabels(S).catch(() => DEFAULT_STAGE_LABEL) : Promise.resolve(DEFAULT_STAGE_LABEL),
  ]);
  if (asked && failed === asked) return json({ error: 'read_failed', message: 'Search couldn’t load just now.' }, 502, cors);
  // builder 954: a step or a message on a deleted project opens nothing, so it isn't found (a read that fails leaves them in)
  const onProjects = [...projectTasks, ...projectMsgs].map((x: any) => x.project_id);
  const stillHere = onProjects.length ? await shownProjects(onProjects, S, true).catch(() => null) : null;
  if (stillHere) for (const list of [projectTasks, projectMsgs]) list.splice(0, list.length, ...list.filter((x: any) => stillHere.includes(String(x.project_id))));
  const results: SearchResult[] = [];
  const add = (r: SearchResult) => { results.push(r); };
  const tz = await zoneP, onDay = (at: unknown) => tz === null ? '' : shortDate(todayIn(String(at ?? ''), tz));
  const dealHref = (id: unknown, tab = 'deal') => `/crm.html?deal=${id}&tab=${tab}`;
  // customers: the studio's bridged clients, matched by name/email in memory (≤200)
  const siteByClient: Record<string, string> = {};
  // sales item 324: only a website the studio can open: one in the Trash is off its list, and opening the customer by
  // it said "You don't have access to that client"
  const opens = (id: string) => !openSites || (openSites as Set<string>).has(id);
  for (const l of links) if (l.customer_site_id && opens(String(l.customer_site_id))) siteByClient[String(l.customer_client_id)] = String(l.customer_site_id);
  const customers = await customersP;   // builder item 503: already read beside the wave
  const typed = (c: any) => hit(c.name) || hit(c.email), named = customers.filter((c: any) => near(c.name, c.email));
  const matchedCustomers = [...named.filter(typed), ...named.filter((c: any) => !typed(c))].slice(0, 6);
  const recordHref = (c: any) => siteByClient[String(c.id)] ? `/crm.html?client=${siteByClient[String(c.id)]}` : `/crm.html?client_id=${c.id}`;
  for (const c of matchedCustomers) (typed(c) ? results : later).push({ kind: 'customer', group: 'people', label: String(c.name || c.email || 'Customer'), sub: 'Customer', href: recordHref(c) });
  // contacts: by name, email or company in People; a match only in their notes is a note
  for (const c of contacts) {
    const who = String(c.name || c.email || 'Contact');
    if (hit(c.name) || hit(c.email) || hit(c.company)) add({ kind: 'contact', group: 'people', label: who, sub: 'Contact' + (c.company ? ' · ' + String(c.company) : ''), href: `/crm.html?contact=${c.id}&tab=details` });
    else {
      const note = String(c.notes || '').replace(CONNECT_INTENT_TAG, ' ').trim();   // the connect-on-signup marker is not a note
      if (hit(note)) add({ kind: 'note', group: 'notes', label: quoteOf(snippet(note, q, 80)), sub: `Note on ${who}`, href: `/crm.html?contact=${c.id}&tab=details` });
      // sales item 248: "prefers texts" finds the person whose Good to know says it, and says whose note it is
      else if (deep && hit(c.good_to_know)) add({ kind: 'note', group: 'notes', label: quoteOf(snippet(c.good_to_know, q, 80)), sub: `Good to know about ${who}`, href: `/crm.html?contact=${c.id}&tab=details` });
    }
  }
  const alsoPeople = nearContacts.filter((c: any) => near(c.name, c.company) && ![c.name, c.email, c.company].some(hit));
  for (const c of alsoPeople) later.push({ kind: 'contact', group: 'people', label: String(c.name || c.email || 'Contact'), sub: 'Contact' + (c.company ? ' · ' + String(c.company) : ''), href: `/crm.html?contact=${c.id}&tab=details` });
  // a phone number by its digits, whatever way it was written down
  for (const c of phoneContacts) if (phoneHas(c.phone, phone)) add({ kind: 'contact', group: 'people', label: String(c.name || c.email || 'Contact'), sub: [String(c.phone), c.company ? String(c.company) : ''].filter(Boolean).join(' · '), href: `/crm.html?contact=${c.id}&tab=details` });
  // sales item 192: found by their job title, their town, a tag or their second phone, which the line says
  for (const c of moreContacts) {
    const why = personFoundBy(c, ql, tag, phone);
    if (why) add({ kind: 'contact', group: 'people', label: String(c.name || c.email || 'Contact'), sub: ['Contact', why].join(' · '), href: `/crm.html?contact=${c.id}&tab=details` });
  }
  for (const w of can.websites ? sites : []) {
    if (!near(w.name, w.domain)) continue;
    // the row opens the site in Studio OS; "Open website" beside it opens the site itself
    (hit(w.name) || hit(w.domain) ? results : later).push({ kind: 'website', group: 'websites', label: w.own ? (w.name ? `${w.name} (your website)` : 'Your website') : (w.name || w.domain || 'Website'), sub: [w.domain, siteWord(w)].filter(Boolean).join(' · '), href: w.own ? '/presence.html' : `/presence.html?client=${w.id}`, ...(w.domain && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(w.domain) ? { alt: { label: 'Open website', href: `https://${w.domain}` } } : {}) });
  }
  for (const e of [...enquiries, ...phoneEnquiries.filter((e: any) => phoneHas(e.phone, phone))]) {
    const byPhone = phoneHas(e.phone, phone), inMsg = !hit(e.name) && !hit(e.email) && !byPhone && hit(e.message);
    add({ kind: 'enquiry', group: 'enquiries', label: String(e.name || e.email || 'Someone'), ...(inMsg ? { snippet: quoteOf(snippet(e.message, q, 70)) } : {}), sub: [byPhone ? String(e.phone) : 'Enquiry', onDay(e.created_at)].filter(Boolean).join(' · '), href: `/inbox.html#enquiries?sel=lead:${e.id}` });
  }
  for (const d of deals) {
    if (hit(d.title)) add({ kind: 'deal', group: 'deals', label: String(d.title || 'Deal'), sub: 'Deal' + (d.stage ? ' · ' + String(stageLabels[String(d.stage)] || d.stage) : ''), href: dealHref(d.id) });
    else if (hit(d.notes)) add({ kind: 'note', group: 'notes', label: quoteOf(snippet(d.notes, q, 80)), sub: `Note on ${String(d.title || 'a deal')}`, href: dealHref(d.id) });
  }
  for (const [list, kind, word] of [[proposals, 'proposal', 'Proposal'], [estimates, 'estimate', 'Estimate'], [agreements, 'agreement', 'Agreement']] as Array<[any[], string, string]>) {
    for (const x of list) add({ kind, group: 'deals', label: String(x.title || word), sub: [word, DOC_WORD[kind][String(x.status)] || '', onDay(x.created_at)].filter(Boolean).join(' · '), href: dealHref(x.deal_id) });
  }
  // the number on every invoice found (sales item 120): what the client reads off their copy; its cents when it
  // has any (sales item 343, L12 #14: $1,249.50 read "$1,250")
  const usdCents = (cents: unknown) => { const c = Math.max(0, Math.round(Number(cents) || 0)); return '$' + Math.floor(c / 100).toLocaleString('en-US') + (c % 100 ? '.' + String(c % 100).padStart(2, '0') : ''); };
  // builder item 804 (the ease-of-use review): an invoice nobody sent is "Not sent yet", never "awaiting payment"
  const invState = (v: any) => v.status === 'open' ? (!v.unsure && invoiceNotSent(v) ? 'Not sent yet' : 'awaiting payment') : String(v.status || '');
  const invRow = (v: any, whose = '') => add({ kind: 'invoice', group: 'money', label: `${String(v.title || 'Invoice')} — ${usdCents(v.amount_cents)}`, sub: [v.payment_for ? 'Part payment' : ['Invoice', invoiceNo(v.number)].filter(Boolean).join(' '), invState(v), whose].filter(Boolean).join(' · '), href: v.deal_id ? dealHref(v.deal_id, 'billing') : '/pipeline.html' });
  for (const v of invoices) invRow(v);
  // builder item 818: a client's name finds their invoices too. It found the client, their deal and their project,
  // and never the invoice waiting to go to them, whose own title is "Week of Dec 7 to 11". Theirs by the customer
  // the invoice names, or by the deal it was made on; three at most, the open ones first, each saying whose it is
  if (can.money && deep && !moneyWord && !invNo?.only && !phone) {
    const whose: Record<string, string> = {};
    const people = [...contacts.filter((c: any) => hit(c.name) || hit(c.email) || hit(c.company)), ...alsoPeople];
    for (const c of matchedCustomers) whose[String(c.id)] = String(c.name || c.email || '');
    for (const c of people) whose[String(c.id)] = String((hit(c.company) ? c.company : '') || c.name || c.email || '');
    for (const d of deals) if (hit(d.title)) whose[String(d.id)] = String(d.title || '');
    const list = (col: string, ids: string[]) => ids.length ? `${col}.in.(${ids.join(',')})` : '';
    const cids = matchedCustomers.map((c: any) => String(c.id)), pids = people.map((c: any) => String(c.id));
    const theirs = [list('contact_id', pids), list('converted_client_id', cids)].filter(Boolean).join(',');
    for (const d of theirs ? await read(`presence_deals?site_id=eq.${S}&deleted_at=is.null&or=(${theirs})&select=id,contact_id,converted_client_id&order=updated_at.desc&limit=20`) : []) {
      whose[String(d.id)] = whose[String(d.converted_client_id || '')] || whose[String(d.contact_id || '')] || whose[String(d.id)] || '';
    }
    const dealIds = Object.keys(whose).filter((k) => !cids.includes(k) && !pids.includes(k));
    const by = [list('customer_client_id', cids), list('deal_id', dealIds)].filter(Boolean).join(',');
    const found = new Set(invoices.map((v: any) => String(v.id)));
    const more = by ? await read(`presence_invoices?site_id=eq.${S}&deleted_at=is.null&status=neq.void&payment_for=is.null&or=(${by})&select=${INV_SEL},customer_client_id&order=created_at.desc&limit=12`) : [];
    const open = (v: any) => v.status === 'open' ? 0 : 1;
    for (const v of more.filter((x: any) => !found.has(String(x.id))).sort((a: any, b: any) => open(a) - open(b)).slice(0, 3)) invRow(v, whose[String(v.customer_client_id || '')] || whose[String(v.deal_id || '')] || '');
  }
  // item 76 rides along: Pipeline listens for #outstanding — #receivables opened the board and stopped
  if (moneyWord && can.money) add({ kind: 'page', group: 'money', label: 'Who owes you', sub: 'Pipeline · outstanding invoices', href: '/pipeline.html#outstanding' });
  for (const p of projects) add({ kind: 'project', group: 'projects', label: String(p.name || 'Project'), sub: 'Project', href: `/crm.html?project=${p.id}&tab=delivery` });
  const todoSub = (t: any, word: string) => [word, t.status === 'done' ? 'done' : t.due_date ? 'due ' + shortDate(t.due_date) : ''].filter(Boolean).join(' · ');
  // item 85: a to-do for a person or a customer opens their record; one of your own, the To-dos page
  for (const t of dealTasks) add({ kind: 'todo', group: 'todos', label: String(t.title || 'To-do'), sub: todoSub(t, 'To-do'), href: t.deal_id ? dealHref(t.deal_id) : t.contact_id ? `/crm.html?contact=${t.contact_id}` : t.client_id ? `/crm.html?client_id=${t.client_id}` : '/todos.html' });
  for (const t of projectTasks) add({ kind: 'todo', group: 'todos', label: String(t.title || 'Task'), sub: todoSub(t, 'Project task'), href: `/crm.html?project=${t.project_id}&tab=delivery` });
  for (const m of support) add({ kind: 'message', group: 'messages', label: hit(m.subject) ? String(m.subject) : quoteOf(snippet(m.body, q, 80)), sub: ['Support request', onDay(m.created_at)].filter(Boolean).join(' · '), href: `/inbox.html#support?sel=sup:${m.id}` });
  for (const m of supportReplies) add({ kind: 'message', group: 'messages', label: quoteOf(snippet(m.body, q, 80)), sub: ['Support reply', onDay(m.created_at)].filter(Boolean).join(' · '), href: `/inbox.html#support?sel=sup:${m.request_id}` });
  for (const m of projectMsgs) add({ kind: 'message', group: 'messages', label: quoteOf(snippet(m.body, q, 80)), sub: ['Project message', onDay(m.created_at)].filter(Boolean).join(' · '), href: `/crm.html?project=${m.project_id}&tab=activity` });
  for (const e of logged) { const d = e.detail || {}; add({ kind: 'note', group: 'notes', label: quoteOf(snippet(d.body, q, 80)), sub: [LOGGED_WORD[String(d.activity_kind)] || 'Note', onDay(d.occurred_at || e.created_at)].filter(Boolean).join(' · '), href: dealHref(e.deal_id, 'activity') }); }
  // sales item 192: the logs on a person or a customer with no deal open their record's history, named
  if (personLogged.length) {
    const cids = [...new Set(personLogged.map((e: any) => String(e.contact_id || '')).filter((x) => UUID_RE.test(x)))];
    const kids = [...new Set(personLogged.map((e: any) => String(e.client_id || '')).filter((x) => UUID_RE.test(x)))];
    const [ppl, cus] = await Promise.all([
      cids.length ? read(`presence_contacts?site_id=eq.${S}&id=in.(${cids.join(',')})&select=id,name,email&limit=10`) : none,
      kids.length ? read(`clients?id=in.(${kids.join(',')})&select=id,name,email&limit=10`) : none,
    ]);
    const nameOf: Record<string, string> = {};
    for (const x of [...ppl, ...cus]) nameOf[String(x.id)] = String(x.name || x.email || '');
    for (const e of personLogged) {
      const said = hit(e.body) ? e.body : e.subject, who = nameOf[String(e.contact_id || e.client_id || '')];
      // "Logged call with Cara", "Note on Cara", "Email you sent to Harbor Cafe"
      const sent = e.via === 'app' && e.kind === 'email', word = sent ? 'Email you sent' : LOGGED_WORD[String(e.kind)] || 'Note';
      const said2 = who ? `${word} ${sent ? 'to' : e.kind === 'note' ? 'on' : 'with'} ${who}` : word;
      add({ kind: 'note', group: 'notes', label: quoteOf(snippet(said, q, 80)), sub: [said2, onDay(e.occurred_at || e.created_at)].filter(Boolean).join(' · '),
        href: e.contact_id ? `/crm.html?contact=${e.contact_id}&tab=activity` : `/crm.html?client_id=${e.client_id}&tab=activity` });
    }
  }
  // the relationship notes kept on each client's record
  if (deep && can.people && sites.length) {
    const ids = sites.filter((w) => !w.own).map((w) => w.id);
    const nameOf: Record<string, string> = Object.fromEntries(sites.map((w) => [w.id, w.name]));
    const notes = ids.length ? await read(`presence_relationship_notes?site_id=in.(${ids.join(',')})&deleted_at=is.null&body=${like}&select=id,site_id,body,created_at&order=created_at.desc&limit=4`) : [];
    for (const n of notes) add({ kind: 'note', group: 'notes', label: quoteOf(snippet(n.body, q, 80)), sub: `Note on ${nameOf[String(n.site_id)] || 'a customer'}`, href: `/crm.html?client=${n.site_id}&tab=details` });
  }
  // actions on the matched customers (the ones with a record to land on)
  for (const c of matchedCustomers.slice(0, 2)) {
    const name = String(c.name || c.email || 'them');
    if (can.money) add({ kind: 'action', group: 'actions', label: `Send invoice to ${name}`, sub: 'Action', href: `${recordHref(c)}&tab=billing&act=invoice` });
    add({ kind: 'action', group: 'actions', label: `Message ${name}`, sub: 'Action', href: `${recordHref(c)}&tab=details&act=message` });
  }
  return json({ data: { results: arrangeResults([...results, ...later]), partial: failed > 0 } }, 200, cors);
}

/** ── /crm/messages — ONE activity thread per client (the Salesforce model) ──
 *  Every communication with a customer, merged chronologically on their record:
 *  project/general messages across ALL linked projects (not just the first) +
 *  support tickets/replies + their original website enquiry + bookings + logged
 *  calls/emails/meetings + email broadcasts they received — each tagged with its
 *  channel and from client|studio. The operator replies from ONE composer: into
 *  the project thread when one exists, else into the newest open support thread
 *  (reply_support_to). Studio-side only; resolves the agency site the data lives
 *  on. Every added channel is best-effort — one failing read never blanks the
 *  conversation, it just omits that channel. */
export async function handleCrmMessages(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (!(await isStudioSide(jwt, principal))) return json({ error: 'forbidden', message: 'Only your studio can open a client conversation.' }, 403, cors);
  try {
    const rs = await relationshipScope(jwt, site, principal);
    const conv = await collectClientConversation(new URL(req.url), rs, String(principal.userId || principal.email || ''));
    return json({ data: { items: conv.items, project_id: conv.projectId || null, reply_to: conv.projectId ? `/projects/${conv.projectId}/messages` : null, reply_support_to: conv.replySupportTo } }, 200, cors);
  } catch (_e) {
    return json({ error: 'read_failed', message: 'We couldn’t load this conversation just now.' }, 502, cors);
  }
}

// ── Whose relationship is this? (final pass, Nov 8 2026: F1 + S3) ────────────
// Two bugs had one cause. (1) "Scoped to a customer's own site" was decided by
// site.client_id — and the studio's OWN site has one too, so opening the record
// from a deal or a contact resolved the studio itself and the page said "You
// don't have access to that client". (2) ?project= followed that project's link
// to whichever studio owned it, so its messages, support thread and deal notes
// were read (and its support rows stamped) on another studio's site. Now:
//   scoped (index.ts authorised an x-dds-scope-site drill-in): the customer is
//     that site; the relationship lives on the caller's OWN studio site — links
//     from any other studio are never followed.
//   not scoped: `site` IS the caller's studio site; a ?client_id or ?project
//     only counts when it belongs to that site (deals and contacts are read with
//     site_id = that site already).
interface RelScope { scoped: boolean; studioSiteId: string; customerClientId: string; customerSiteId: string }
async function relationshipScope(jwt: string, site: SiteRow, principal: Principal): Promise<RelScope> {
  const scoped = !!principal.scope && principal.scope.site_id === site.id;
  if (!scoped) return { scoped: false, studioSiteId: site.id, customerClientId: '', customerSiteId: '' };
  const customerClientId = site.client_id ? String(site.client_id) : '';
  return { scoped: true, studioSiteId: await callerOwnSiteId(jwt, principal), customerClientId, customerSiteId: String(site.id) };
}
/** Unscoped: a customer id only counts when it is this studio's — an active
 *  link from this site, or a deal on this site that became them. Builder 888: a failed read
 *  stops (502, try again), never "not yours". */
export async function customerOfThisStudio(studioSiteId: string, clientId: string): Promise<{ ok: boolean; customerSiteId: string }> {
  if (!studioSiteId || !UUID_RE.test(clientId)) return { ok: false, customerSiteId: '' };
  const lk = mustRows(await svc(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&status=eq.active&select=customer_site_id&order=created_at.desc&limit=1`), 'their link')[0];
  if (lk) return { ok: true, customerSiteId: String(lk.customer_site_id || '') };
  const d = mustRows(await svc(`presence_deals?site_id=eq.${studioSiteId}&converted_client_id=eq.${clientId}&deleted_at=is.null&select=converted_site_id&limit=1`), 'their deals')[0];
  return d ? { ok: true, customerSiteId: String(d.converted_site_id || '') } : { ok: false, customerSiteId: '' };
}

/** Builder item 1039: whose a project was, once it is deleted or its customer's work has ended: its link was ended with it, and
 *  still names them. An older email's link opens their record, where what was said on it stays. */
async function whoseItWas(studioSiteId: string, projectId: string): Promise<{ clientId: string; customerSiteId: string } | null> {
  const lk = studioSiteId ? one(await svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${studioSiteId}&select=customer_client_id&limit=1`)) : null;
  const clientId = String(lk?.customer_client_id || ''), own = clientId ? await customerOfThisStudio(studioSiteId, clientId) : null;
  return own?.ok ? { clientId, customerSiteId: own.customerSiteId } : null;
}
/** Sales item 324: is this website on the studio's list, so it can be opened by its address (?client=, lib/scope.ts)?
 *  Not while it is in the Trash. null when it can't be told, and then nothing changes for it. */
async function siteOnList(jwt: string, principal: Principal, siteId: string): Promise<boolean | null> {
  try {
    const m = await studioMember({ jwt, studioWant: principal.studioWant });
    const l = m ? await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${m.agency_id}&select=status&limit=1`) : null;
    return l && l.ok && Array.isArray(l.json) ? one(l)?.status === 'active' : null;
  } catch { return null; }
}
/** The one conversation collector both /crm/messages and /crm/activity share:
 *  resolves the identity keys, then reads every channel best-effort and returns
 *  the raw chronological (asc) items + the resolved ids + the reply targets.
 *  Every capped read fetches created_at.DESC (so past the cap the NEWEST rows
 *  survive, matching the newest-first product contract) and reverses in memory
 *  — under the cap the output is byte-identical to the old asc reads. The deals
 *  and the deal-event window it fetched ride along in the return so /crm/activity
 *  reuses the SAME window instead of re-querying a different one.
 *  Sales item 462: a customer's every job is in it, whichever one the page is on
 *  (`dealId`), and with more than one each line says whose job it was (`job`). */
async function collectClientConversation(u: URL, rs: RelScope, reader: string): Promise<{
  items: any[]; projectId: string; clientId: string; dealId: string; agencySiteId: string; replySupportTo: string | null;
  jobs: any[]; names: Map<string, string>; dealEvents: any[]; dealIds: string[]; people: string[]; partial: boolean;
}> {
  const qp = (k: string) => { const v = u.searchParams.get(k) || ''; return UUID_RE.test(v) ? v : ''; };
  let projectId = qp('project');
  let clientId = '';
  let dealId = qp('deal_id') || qp('deal');
  const AS = rs.studioSiteId;   // the caller's own studio site — never another studio's (S3)
  if (!AS) return { items: [], projectId: '', clientId: '', dealId: '', agencySiteId: '', replySupportTo: null, jobs: [], names: new Map(), dealEvents: [], dealIds: [], people: [], partial: false };
  let partial = false, unsure = false; const part = partOf(() => { partial = true; });
  // Final pass (Nov 8, batch B): the reads go in four rounds, side by side
  // within each — who this is → the relationship's ids → every channel → the
  // support replies and broadcast subjects — instead of fifteen-plus one after
  // another (and one read per support request). Items are still pushed channel
  // by channel in the same order and sorted by time at the end, so the
  // conversation reads exactly as before.
  if (rs.scoped) clientId = rs.customerClientId;
  const asked = rs.scoped ? '' : qp('client_id');
  // round 1 — the customer asked for, and the project's customer (only this studio's projects, and, scoped, this customer's)
  const [askedOk, lk] = await Promise.all([
    asked ? customerOfThisStudio(AS, asked).then((x) => x.ok) : Promise.resolve(false),
    projectId ? svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${AS}&status=eq.active${rs.scoped && clientId ? `&customer_client_id=eq.${clientId}` : ''}&select=customer_client_id&limit=1`).then((r) => mustRows<any>(r, 'the project’s customer')[0] || null) : Promise.resolve(null),
  ]);
  if (askedOk) clientId = asked;
  if (projectId) { if (lk) { if (!clientId) clientId = String(lk.customer_client_id || ''); } else projectId = ''; }

  {
    // round 2 — every project on this relationship, their deals, the customer's
    // identity keys, and the heal that stamps their old unstamped requests (it
    // must land before round 3's stamped read; sales review B2)
    // the deals anchor the enquiry + logged-activity channels; the rows also
    // feed /crm/activity's upcoming (stage/next_step)
    const COLS = 'title,stage,next_step,next_step_at,source_submission_id,created_project_id,created_at';
    const theDeal = async () => mustRows<any>(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${AS}&deleted_at=is.null&select=id,contact_id,converted_client_id,${COLS}&limit=1`), 'the deal')[0] || null;
    const readDeals = async (): Promise<{ at: any | null; jobs: any[] }> => {
      if (!clientId) {
        // sales item 533: no customer yet: every deal of the person's, as a customer's are
        const at = dealId ? await theDeal() : null, jobs = at?.converted_client_id ? [] : await dealsOfPerson(AS, at ? String(at.contact_id || '') : qp('contact'), COLS + ',updated_at');
        if (!jobs) throw new ReadFailed('their deals');
        return { at: at || (dealId ? null : jobs[0]) || null, jobs: at && !jobs.some((d) => String(d.id) === dealId) ? [...jobs, at] : jobs };
      }
      // sales items 395, 453, 462: all of a customer's, by the studio's rule, also when the page names one of them; a
      // failed read is "couldn't load", like the projects below, never one job alone
      const jobs = await dealsOfCustomerForStudio(AS, clientId, { select: COLS + ',updated_at' });
      if (!jobs) throw new ReadFailed('their deals');
      if (!dealId) return { at: await mainDeal(AS, clientId, jobs), jobs };
      const theirs = jobs.find((d) => String(d.id) === dealId);
      const at = theirs || await theDeal();
      return { at, jobs: at && !theirs ? [...jobs, at] : jobs };
    };
    const linksP = clientId ? linksForCustomer(clientId).then((all) => all.filter((l) => String(l.agency_site_id) === AS)) : Promise.resolve([]);   // builder 888: a failed read is "couldn't load", not an empty conversation
    // builder 954: every project of theirs, a deleted one too, so what was said on it stays on their record. The linked
    // ones by their own id as well: one linked by hand may not name them
    const theirsP = linksP.then((mine) => { const ids = mine.map((l) => String(l.project_id || '')).filter((x) => UUID_RE.test(x)); return clientId ? partOf(() => { partial = unsure = true; })(svc(`presence_projects?or=(client_id.eq.${clientId}${ids.length ? `,id.in.(${ids.join(',')})` : ''})&site_id=eq.${AS}&select=id,status,deleted_at,client_visible,name,deal_id,created_at&order=created_at.desc&limit=200`)) : []; }).catch(() => [] as any[]);
    const [links, { at: dealRow, jobs }, ident, people] = await Promise.all([
      linksP,
      readDeals(),
      clientId ? customerRequesterKeys(AS, clientId, part) : Promise.resolve({ keys: [] as string[], emails: [] as string[] }),
      // the people linked to them: what was kept for one of them alone is on the customer's record too (personActivity)
      clientId ? svc(`presence_contacts?client_id=eq.${clientId}&site_id=eq.${AS}&deleted_at=is.null&select=id&limit=200`).then((r) => mustRows(r, 'their people').map((p) => String(p.id))) : Promise.resolve([] as string[]),
      clientId ? healUnstampedSupport(AS) : Promise.resolve(),
    ]);
    // every project on this relationship — a multi-project client loses nothing
    const projectIds: string[] = projectId ? [projectId] : [];
    for (const l of links) { const p = String(l.project_id || ''); if (p && !projectIds.includes(p)) projectIds.push(p); }
    const linked = [...projectIds], known = new Map<string, any>();
    for (const p of await theirsP) { const id = String(p.id); known.set(id, p); if (!projectIds.includes(id)) projectIds.push(id); }
    // An answer needs somewhere to go: the project the caller named, or (a client_id-only call, the Inbox reading pane,
    // and a record opened for the customer) the one that stands for them (sales item 452).
    // Builder 954: …and always one they can open: this one, else that one of those they can, else none
    const away = (id: string) => { const p = known.get(id); return !!p && (!!p.deleted_at || !p.client_visible); };
    const lead = (ids: string[]) => leadProject(ids.filter((id) => !away(id)).map((id) => ({ id, status: known.get(id)?.status })))?.id || '';
    if (projectId ? away(projectId) : linked.length) projectId = lead(linked) || lead(projectIds);
    if (unsure) projectId = '';   // …which of them those are couldn't be read: to none, until it can
    if (dealRow && !dealId) dealId = String(dealRow.id);
    // sales item 462: which job each project, and each enquiry, belongs to. Work that never was a deal is a job too, by its project's name
    const dealIds = clientId || jobs.length ? jobs.map((d) => String(d.id)) : dealId ? [dealId] : [];
    const { all: work, madeAs } = jobsAnd(jobs, [...known.values()]);
    const askedBy = new Map([...jobs].reverse().filter((d) => UUID_RE.test(String(d.source_submission_id || ''))).map((d) => [String(d.source_submission_id), String(d.id)]));

    // round 3 — every channel at once. The capped reads fetch created_at.DESC (so
    // past the cap the NEWEST rows survive) and are reversed below. Best-effort
    // channels answer null on failure and are left out, as before.
    const em = ident.emails.map((e) => encodeURIComponent(`"${e.replace(/"/g, '')}"`)).join(',');
    const [names, msgs, supByProject, supByClient, supByKeys, enquiries, bookings, dealEventRows, sends, files, wrote] = await Promise.all([
      namesOf(AS, work),
      projectIds.length ? part(svc(`presence_project_messages?project_id=in.(${projectIds.join(',')})&site_id=eq.${AS}&deleted_at=is.null&select=id,project_id,audience,body,author,author_kind,created_at&order=created_at.desc&limit=300`)) : Promise.resolve([] as any[]),
      projectIds.length ? part(svc(`presence_support_requests?site_id=eq.${AS}&project_id=in.(${projectIds.join(',')})&deleted_at=is.null&select=id,project_id,subject,body,status,requester,requester_kind,created_at&order=created_at.desc&limit=100`)) : Promise.resolve([] as any[]),
      // F3: PREFER the write-time client_id stamp (0115) — a stamped project-less
      // ticket ties to this record even when its requester key matches none of
      // the derived identity keys. Additive: pre-0115 the filter 400s → [].
      clientId ? part(svc(`presence_support_requests?site_id=eq.${AS}&project_id=is.null&client_id=eq.${clientId}&deleted_at=is.null&select=id,subject,body,status,requester,requester_kind,created_at&order=created_at.desc&limit=100`)) : Promise.resolve([] as any[]),
      ident.keys.length ? part(svc(`presence_support_requests?site_id=eq.${AS}&project_id=is.null&deleted_at=is.null&requester=in.(${ident.keys.join(',')})&select=id,subject,body,status,requester,requester_kind,created_at&order=created_at.desc&limit=100`)) : Promise.resolve([] as any[]),
      // the website enquiry each job started with
      askedBy.size ? part(svc(`presence_form_submissions?id=in.(${[...askedBy.keys()].join(',')})&site_id=eq.${AS}&select=id,form_kind,message,created_at&limit=200`)) : Promise.resolve([] as any[]),
      // bookings with the studio (matched on the client's email identity)
      ident.emails.length ? part(svc(`presence_appointments?site_id=eq.${AS}&customer_email=in.(${em})&select=id,type_name,slot_start_local,slot_start,note,status,created_at,deposit_cents,deposit_state&order=created_at.desc&limit=50`)) : Promise.resolve([] as any[]),
      // logged calls/emails/meetings + sent-document stamps (the deal quick-log).
      // ONE window (200 rows, 400 for several jobs) feeds BOTH this conversation channel
      // and /crm/activity's system events — two windows would dedupe apart.
      dealIds.length ? part(svc(`presence_deal_events?deal_id=in.(${dealIds.join(',')})&site_id=eq.${AS}&select=id,deal_id,kind,from_stage,to_stage,detail,actor,created_at&order=created_at.desc&limit=${dealIds.length > 1 ? 400 : 200}`)) : Promise.resolve([] as any[]),
      // email broadcasts this client actually received — and (item 69) whether they
      // opened each; before APPLY-0144 there is no opened_at, so read without it
      ident.emails.length ? part(svc(`presence_broadcast_sends?site_id=eq.${AS}&status=eq.sent&email=in.(${em})&select=broadcast_id,created_at,opened_at&order=created_at.desc&limit=50`)
        .then((r) => r.ok ? r : svc(`presence_broadcast_sends?site_id=eq.${AS}&status=eq.sent&email=in.(${em})&select=broadcast_id,created_at&order=created_at.desc&limit=50`))) : Promise.resolve([] as any[]),
      // builder 837: the files the client sent, from the event each upload writes (routes/client_delivery.ts)
      projectIds.length ? part(svc(`presence_project_events?project_id=in.(${projectIds.join(',')})&site_id=eq.${AS}&kind=eq.client_upload&select=id,project_id,detail,created_at&order=created_at.desc&limit=100`)) : Promise.resolve([] as any[]),
      // builder item 1041: who each of those messages is from (lib/message_side.ts)
      projectIds.length ? part(svc(`presence_project_events?project_id=in.(${projectIds.join(',')})&site_id=eq.${AS}&kind=eq.message&select=detail&order=created_at.desc&limit=300`)) : Promise.resolve([] as any[]),
    ]);
    // newest open wins — computed across the UNION (project-scoped + project-less)
    // sorted by created_at, so an older project-less ticket can never outrank a
    // newer project-scoped one.
    const sup: any[] = [];
    const seen = new Set<string>();
    const addSup = (rows_: any[]) => { for (const s of rows_) { if (!seen.has(String(s.id))) { seen.add(String(s.id)); sup.push(s); } } };
    addSup([...supByProject].reverse()); addSup([...supByClient].reverse()); addSup([...supByKeys].reverse());
    const openSup = sup.filter((s) => s.status !== 'resolved' && s.status !== 'closed')
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const replySupportTo: string | null = openSup.length ? `/support/${openSup[openSup.length - 1].id}/messages` : null;

    // round 4 — every request's replies in ONE read (newest 200 per request, as
    // before), and the subjects of the broadcasts they received
    const supIds = sup.map((x) => String(x.id)).filter((x) => UUID_RE.test(x));
    const bIds = [...new Set((sends || []).map((x: any) => String(x.broadcast_id)).filter((x: string) => UUID_RE.test(x)))];
    const [replies, broadcasts] = await Promise.all([
      supIds.length ? part(svc(`presence_support_messages?request_id=in.(${supIds.join(',')})&site_id=eq.${AS}&deleted_at=is.null&select=id,request_id,body,author,author_kind,created_at&order=created_at.desc&limit=${Math.min(200 * supIds.length, 4000)}`)) : Promise.resolve([] as any[]),
      bIds.length ? part(svc(`presence_broadcasts?id=in.(${bIds.join(',')})&select=id,subject&limit=50`)) : Promise.resolve([] as any[]),
    ]);
    const repliesOf = new Map<string, any[]>();
    for (const r of replies) { const k = String(r.request_id); const a = repliesOf.get(k) || []; if (a.length < 200) { a.push(r); repliesOf.set(k, a); } }

    const sides = sidesFrom(wrote);
    // builder item 1041: whose side, and for the studio's own words whether the reader wrote them (a teammate may have)
    const by = (from: Side, author: unknown) => ({ from, ...(from === 'studio' && author && String(author) !== reader ? { by_team: true } : {}) });
    const items: any[] = [];
    const jobOf = (project: unknown) => names.get(madeAs.get(String(project)) || String(project));
    for (const m of [...msgs].reverse()) {
      if (m.audience === 'internal') continue;   // internal notes aren't part of the client conversation
      items.push({ id: m.id, kind: 'message', job: jobOf(m.project_id), project_id: m.project_id, ...by(messageSide(m, sides, reader), m.author), body: String(m.body || ''), created_at: m.created_at });
    }
    for (const x of sup) {
      items.push({ id: x.id, kind: 'support', job: jobOf(x.project_id), support_id: x.id, subject: String(x.subject || 'Support request'), status: x.status, from: 'client', body: String(x.body || ''), created_at: x.created_at });
      for (const r of [...(repliesOf.get(String(x.id)) || [])].reverse()) {
        items.push({ id: r.id, kind: 'support_reply', job: jobOf(x.project_id), support_id: x.id, ...by(replySide(r, x.requester), r.author), body: String(r.body || ''), created_at: r.created_at });
      }
    }
    for (const f of [...files].reverse()) {
      const d = (f.detail && typeof f.detail === 'object') ? f.detail : {};
      if (d.from !== 'client') continue;
      items.push({ id: f.id, kind: 'client_file', job: jobOf(f.project_id), from: 'client', project_id: f.project_id, subject: String(d.title || ''), media_id: d.media_id || null, body: '', created_at: f.created_at });
    }
    for (const e of enquiries) items.push({ id: e.id, kind: 'enquiry', job: names.get(askedBy.get(String(e.id)) || ''), from: 'client', subject: 'Website enquiry', body: String(e.message || ''), created_at: e.created_at });
    // builder item 893: with how it went and what became of the deposit (loaded only for someone who booked)
    const lineOf = bookings?.length ? (await import('../lib/booking_past.ts')).bookingLine : null;
    for (const a of [...(bookings || [])].reverse()) {
      const subject = lineOf ? lineOf(a) : '';
      if (subject) items.push({ id: a.id, kind: 'booking', from: 'client', subject, body: String(a.note || ''), created_at: a.created_at });
    }
    const dealEvents: any[] = [...(dealEventRows || [])].reverse();
    const SYS = ['proposal_sent', 'contract_sent', 'invoice_sent'];
    for (const ev of dealEvents) {
      const d = (ev.detail && typeof ev.detail === 'object') ? ev.detail : {}, job = names.get(String(ev.deal_id));
      if (ev.kind === 'note' && ['call', 'email', 'meeting', 'note'].includes(String(d.activity_kind))) {
        // item 107 (J8): who logged it rides along, so a teammate's call is theirs on the record
        // item 80: an email sent from Studio OS (via 'app') carries its subject
        items.push({ id: ev.id, kind: 'activity', job, activity_kind: String(d.activity_kind), from: 'studio', actor: String(ev.actor || ''), body: String(d.body || ''), created_at: String(d.occurred_at || ev.created_at), logged_at: String(ev.created_at || ''), via: String(d.via || ''), subject: String(d.subject || ''), edited_at: String(d.edited_at || ''), sent_id: String(d.sent_id || '') });   // sent_id: sales item 203
      } else if (SYS.includes(String(ev.kind))) {
        items.push({ id: ev.id, kind: 'activity', job, activity_kind: String(ev.kind), from: 'studio', body: '', created_at: ev.created_at });
      }
    }
    if (sends) {
      const subj = new Map<string, string>(broadcasts.map((b: any) => [String(b.id), String(b.subject || 'A studio update')]));
      for (const x of [...sends].reverse()) items.push({ id: `${x.broadcast_id}:${x.created_at}`, kind: 'broadcast', from: 'studio', subject: subj.get(String(x.broadcast_id)) || 'A studio update', body: '', created_at: x.created_at, opened: !!x.opened_at });
    }
    items.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    return { items, projectId, clientId, dealId, agencySiteId: AS, replySupportTo, jobs, names, dealEvents, dealIds, people, partial };
  }
}

/** Sales items 85 and 80: a person's or a customer's own history, beside any deal's: the calls,
 *  emails, meetings and notes logged for them with no deal (and emails sent to them from Studio
 *  OS), and their to-dos that aren't on a deal. The contact must be on this studio's site; the
 *  customer is the one the collector already proved is this studio's. Before APPLY-0173 there
 *  is nothing to read, and nothing is shown.
 *  Sales item 462: a customer's are also what was kept for any of their people alone (Log a call under + Create): for
 *  whoever is linked to them (`people`), and whoever is on a job of theirs (`onJobs`) and isn't another customer's.
 *  `tell` is called for a part that couldn't be read. */
export async function personActivity(AS: string, contactParam: string | null, clientId: string, theirs: { people?: string[]; onJobs?: unknown[]; tell?: () => void } = {}): Promise<{ events: any[]; tasks: any[] }> {
  if (!AS) return { events: [], tasks: [] };
  const linked = theirs.people || [], ask = [...new Set([contactParam, ...(theirs.onJobs || [])].map((x) => String(x || '')))].filter((x) => UUID_RE.test(x) && !linked.includes(x));
  const found = ask.length ? mustRows<any>(await svc(`presence_contacts?id=in.(${ask.join(',')})&site_id=eq.${AS}&select=id,client_id,deleted_at&limit=200`), 'their people') : [];
  const who = [...linked, ...found.filter((p) => p.id === contactParam || (!p.deleted_at && (!p.client_id || p.client_id === clientId))).map((p) => String(p.id))];
  const ors = [...(who.length ? [`contact_id.in.(${who.join(',')})`] : []), ...(UUID_RE.test(String(clientId || '')) ? [`client_id.eq.${clientId}`] : [])];
  if (!ors.length) return { events: [], tasks: [] };
  const or = `or=(${ors.join(',')})`;
  const part = partOf(theirs.tell || (() => {}));
  const [ev, tk] = await Promise.all([
    // sales item 186: edited_at lands with APPLY-0273; before it, the same read without it
    // sales item 203: sent_id lands with APPLY-0521 (an email sent from the record: its files, opened)
    part(svc(`presence_person_events?site_id=eq.${AS}&deleted_at=is.null&${or}&select=id,kind,body,subject,occurred_at,via,actor,created_at,edited_at,sent_id&order=occurred_at.desc&limit=200`)
      .then((r: any) => r && r.ok ? r : svc(`presence_person_events?site_id=eq.${AS}&deleted_at=is.null&${or}&select=id,kind,body,subject,occurred_at,via,actor,created_at,edited_at&order=occurred_at.desc&limit=200`))
      .then((r: any) => r && r.ok ? r : svc(`presence_person_events?site_id=eq.${AS}&deleted_at=is.null&${or}&select=id,kind,body,subject,occurred_at,via,actor,created_at&order=occurred_at.desc&limit=200`))),
    part(svc(`presence_deal_tasks?site_id=eq.${AS}&deleted_at=is.null&deal_id=is.null&${or}&select=id,title,due_date,status,completed_at,created_at&order=due_date.asc.nullslast,created_at.asc&limit=200`)),
  ]);
  return {
    events: ev.map((e: any) => ({ id: e.id, kind: 'activity', activity_kind: String(e.kind), from: 'studio', actor: String(e.actor || ''), body: String(e.body || ''), created_at: String(e.occurred_at || e.created_at), logged_at: String(e.created_at || ''), via: String(e.via || ''), subject: String(e.subject || ''), edited_at: String(e.edited_at || ''), sent_id: String(e.sent_id || '') })),
    tasks: tk,
  };
}

/** ── /crm/activity — the record page's ONE timeline (Salesforce anatomy) ─────
 *  Read-time merge under one contract: every conversation channel /crm/messages
 *  reads today PLUS the deals' system events, completed to-dos, and (for a
 *  customer-scoped record) the site-ops timeline /crm/timeline serves. Also
 *  derives the "Upcoming & Overdue" band (open to-dos + each deal's next
 *  step + unpaid invoices). A customer's every job is in both (sales item 462),
 *  whichever one is named, so every read of a record gives the same list.
 *  Same identity keys as /crm/messages (?project= /
 *  ?client_id=) plus optional &deal=. Every added channel stays best-effort —
 *  one failing read omits that channel, never blanks the timeline. The old
 *  routes (/crm/messages, /crm/timeline) stay untouched until the UI is off
 *  them. Studio-side only; no new tables ("one log, derived views"). */
export async function handleCrmActivity(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // batch B (final pass, Nov 8): whose relationship this is, read beside the studio check
  const rsP = relationshipScope(jwt, site, principal);
  rsP.catch(() => { /* judged inside the try below */ });
  if (!(await isStudioSide(jwt, principal))) return json({ error: 'forbidden', message: 'Only your studio can open a client record.' }, 403, cors);
  try {
    const rs = await rsP;
    const stageNamesP = rs.studioSiteId ? loadStageLabels(rs.studioSiteId).catch(() => null) : Promise.resolve(null);   // item 38 names, kept per site
    // site-ops events (publishes, approvals, notes, connected, moments) — only
    // when scoped to a real customer site (the same gate as the old Overview:
    // un-scoped this would read the operator's OWN site, the crm.html landmine).
    // They need nothing from the conversation, so they start now.
    let partial = false; const tell = () => { partial = true; }, part = partOf(tell);
    const siteEventsP: Promise<(ActivityItem | null)[]> = rs.scoped   // F1: only inside a customer's own site — never the studio's own timeline
      ? loadTimeline(site, { includeInternalNotes: true, limit: 60, tell }).then((tl) => filterTimeline(tl, true).map(mapSiteEvent)).catch(() => { tell(); return []; })
      : Promise.resolve([]);
    const conv = await collectClientConversation(new URL(req.url), rs, String(principal.userId || principal.email || ''));
    const AS = conv.agencySiteId;
    const dealId = conv.dealId;
    const now = new Date().toISOString();
    if (conv.partial) tell();
    // sales items 85 and 80: what was logged for the person or the customer themselves (not on a
    // deal), and their own to-dos, on every record they are on, a deal's included
    const { dealIds, dealEvents, names } = conv;
    const personP = personActivity(AS, new URL(req.url).searchParams.get('contact'), conv.clientId, { people: conv.people, onJobs: conv.clientId ? conv.jobs.map((d) => d.contact_id) : [], tell });

    // deal extras — each channel best-effort (crm.ts:104 doctrine). The deals
    // and the deal-event window come FROM the collector: one window feeds
    // both the conversation items and these system events (two windows would
    // dedupe apart past its end), and the deals aren't fetched twice.
    // batch B: the stage names, the deals' to-dos and the open invoices in one round
    const readInvoices = (): Promise<any[]> => {
      // sales item 395: every invoice of the customer's, those on a job nobody has started too
      const invFilter = !conv.clientId ? `deal_id=in.(${dealIds.join(',')})`
        : dealIds.length ? `or=(deal_id.in.(${dealIds.join(',')}),customer_client_id.eq.${conv.clientId})` : `customer_client_id=eq.${conv.clientId}`;
      // processing_since lands with migration 0132 (tolerant: pre-0132 shape second)
      // sales item 141: an invoice nobody sent is not owed (SENT_INVOICE_FILTER; before APPLY-0188 the plain read)
      const ir = svc(`presence_invoices?site_id=eq.${AS}&${invFilter}&status=eq.open&deleted_at=is.null&${SENT_INVOICE_FILTER}&select=id,title,amount_cents,due_date,status,deal_id,processing_since&limit=100`);
      return part(ir);
    };
    const [stageNames, dealTasks, invoices, siteEvents, person] = await Promise.all([
      dealEvents.length ? stageNamesP : Promise.resolve(null),   // item 38: the studio's own stage names
      dealIds.length ? part(svc(`presence_deal_tasks?site_id=eq.${AS}&deal_id=in.(${dealIds.join(',')})&deleted_at=is.null&select=id,deal_id,title,due_date,status,completed_at,created_at&order=due_date.asc.nullslast,created_at.asc&limit=${dealIds.length > 1 ? 400 : 200}`)) : Promise.resolve([] as any[]),
      (dealId || conv.clientId) ? readInvoices() : Promise.resolve([] as any[]),
      siteEventsP,
      personP,
    ]);
    const tasks = [...dealTasks, ...person.tasks];
    // sales item 203: an email sent from here says when it was first opened, and which files it carried
    await withSentEmails(AS, [...conv.items, ...person.events]).catch(() => {});

    const items = mergeActivity([
      conv.items.map((m: any) => onJob(mapConversationItem(m, principal.email || ''), m.job)),   // item 107 (J8): "You" only for the reader's own
      person.events.map((m: any) => mapConversationItem(m, principal.email || '')),   // item 85
      dealEvents.map((e) => { const it = onJob(mapDealEvent(e, e.deal_id), names.get(String(e.deal_id))); return it && stageNames ? { ...it, title: renameMovedTo(it.title, stageNames) } : it; }),   // item 38
      tasks.map((t) => onJob(mapDoneTask(t, t.deal_id), names.get(String(t.deal_id)))),
      siteEvents,
    ]);
    // item 65: the band's "overdue" is judged on the record page's local day (?today=),
    // the UTC day without it; buildUpcoming reads only the day part of what it is given
    const upcoming = buildUpcoming({ tasks, deals: conv.jobs, invoices, names }, callerToday(new URL(req.url).searchParams.get('today'), now));
    return json({ data: {
      upcoming, items, ...(partial ? { partial } : {}),   // some of it couldn't be read: the page says so beside the rest
      project_id: conv.projectId || null, deal_id: dealId || null,
      reply_to: conv.projectId ? `/projects/${conv.projectId}/messages` : null,
      reply_support_to: conv.replySupportTo,
    } }, 200, cors);
  } catch (_e) {
    return json({ error: 'read_failed', message: 'We couldn’t load this record’s activity just now.' }, 502, cors);
  }
}

/** ── /crm/record — the RESOLVER behind the unified Client Record ───────────────
 *  One relationship is physically split across four tables (contact → deal →
 *  client → project). This resolves ANY inbound key the existing entry points
 *  already emit (?contact= / ?deal= / ?client= / ?project=) into ONE canonical
 *  identity tuple + a header + which sections exist, so the record page can show
 *  the right tabs and address itself by the most-stable key. Studio-side only.
 *
 *  The CRM data (deals/contacts/projects) lives on the AGENCY site. When the page
 *  is scoped to a customer's own site (?client=<customer_site_id> → site.client_id
 *  is set), we hop through the bridge to reach the agency site the deal/project
 *  live on. Un-scoped, `site` already IS the operator's agency site. */
export async function handleCrmRecord(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // batch B (final pass, Nov 8): whose relationship this is, read beside the studio check
  const rsP = relationshipScope(jwt, site, principal);
  rsP.catch(() => { /* awaited below */ });
  if (!(await isStudioSide(jwt, principal))) return json({ error: 'forbidden', message: 'Only your studio can open a client record.' }, 403, cors);
  const u = new URL(req.url);
  const qp = (k: string) => { const v = u.searchParams.get(k) || ''; return UUID_RE.test(v) ? v : ''; };
  let contactId = qp('contact_id') || qp('contact');
  let dealId = qp('deal_id') || qp('deal');
  let clientId = '';
  let projectId = qp('project_id') || qp('project');
  let customerSiteId = '';
  const byDeal = !!dealId; let named = contactId;   // sales item 453: opened by a deal's own address, so it is about that deal's person; or by a person's

  // Whose relationship this is (F1 + S3): scoped → that customer, on the caller's
  // own studio site; unscoped → the studio site itself, and only its own ids.
  const rs = await rsP;
  const AS = rs.studioSiteId;
  // builder item 794: inside a client, the client's own customer opens on the client's site (routes/erase_person.ts)
  if (rs.scoped && contactId && site.id !== AS) { const own = await (await import('./erase_person.ts')).clientPersonRecord(site.id, contactId); if (own) return json(own, 200, cors); }
  if (rs.scoped) {
    clientId = rs.customerClientId; customerSiteId = rs.customerSiteId;
  } else {
    // sales item 324: ?client_site= is how the page asks again when a customer's website won't open: whose it is, and
    // only while it is off this studio's list (in the Trash, or gone with a customer who was deleted). A site that is
    // on the list was refused for another reason, a role's, and stays refused
    const site0 = qp('client_site');
    const whose = site0 && AS && (await siteOnList(jwt, principal, site0)) === false ? String(one(await svc(`presence_sites?id=eq.${site0}&select=client_id&limit=1`).catch(() => ({ json: [] })))?.client_id || '') : '';
    const asked = qp('client_id') || (UUID_RE.test(whose) ? whose : '');
    if (asked) {
      const own = await customerOfThisStudio(AS, asked);
      if (own.ok) { clientId = asked; customerSiteId = own.customerSiteId; }
      // …a deleted customer is nobody's now, and the person the studio kept opens as themself (it opened empty)
      else if (!contactId && !dealId && AS) contactId = String(one(await svc(`presence_contacts?site_id=eq.${AS}&client_id=eq.${asked}&deleted_at=is.null&select=id&order=created_at.asc&limit=1`).catch(() => ({ json: [] })))?.id || '');
    }
  }

  try {
    // sales item 453: what says who their main contact is, asked for once a record however many places need it
    const asked = new Map<string, Promise<any[]>>();
    const theirPeople: ReadRows = (path) => { const was = asked.get(path); if (was) return was; const now = rowsOrThrow(path); asked.set(path, now); return now; };
    if (clientId && AS) ownPersonOf(AS, clientId, theirPeople).catch(() => { /* judged below */ });
    // sales item 453: an address can name somebody who has come off the customer since, was deleted, or was merged. Then the record
    // is the one that was kept, when that one is theirs, else the customer's own: one person's name stood beside another's address
    if (named && clientId && AS) {
      const people = (await ownPeople(AS, [clientId], theirPeople).catch(() => null))?.of.get(clientId)?.people, theirs = (x: string) => !people || people.some((p) => String(p.id) === x);
      if (!theirs(named)) { const kept = (await keptRecords(AS, [named])).get(named) || ''; contactId = named = theirs(kept) ? kept : ''; }   // unread: couldn't open, never somebody else
    }
    // sales items 388, 453: every deal of theirs, by the studio's rule, read once. Null when it couldn't be read
    let dealsP: Promise<any[] | null> | null = null;
    const theirDeals = () => (dealsP ??= clientId && AS ? dealsOfCustomerForStudio(AS, clientId, { select: 'title,stage,expected_value_cents,created_at,updated_at,converted_site_id,created_project_id' }) : Promise.resolve([]));
    // sales item 533: somebody who isn't a customer yet has every deal of theirs here too, read once they are known
    let aloneP: Promise<any[] | null> | null = null;
    const personsDeals = () => (aloneP ??= clientId ? Promise.resolve([]) : dealsOfPerson(AS, contactId, 'title,stage,expected_value_cents,created_at,updated_at'));
    // sales item 452: a record opened for the customer opens on the project that stands for them (lib/lead_project.ts) and on
    // that project's deal; one opened by a deal, or by a person, on that job. When it can't be told, on their newest link's
    let projectP: Promise<{ id: string; status: string } | null> | null = null;
    const theirProject = () => (projectP ??= (async () => {
      const links = arr(await svc(`presence_service_links?customer_client_id=eq.${clientId}&agency_site_id=eq.${AS}&status=eq.active&select=project_id,customer_site_id&order=created_at.desc&limit=50`).catch(() => ({ json: [] })));
      const lead = await readLeadProject(AS, links).catch(() => ({ id: String(links[0]?.project_id || ''), status: '' }));
      if (lead && !customerSiteId) customerSiteId = String(links.find((l) => String(l.project_id) === lead.id)?.customer_site_id || '');
      return lead;
    })());
    // sales item 453: somebody else of theirs is named beside the customer (their website's address), and has a job: their own
    // job, as when the link names them alone. The main contact's record is the customer's
    const apart = named && !byDeal && !projectId && clientId && AS
      && String((await ownPersonOf(AS, clientId, theirPeople).catch(() => null))?.id || '') !== named ? (await theirDeals())?.find((d) => String(d.contact_id) === named) : undefined;
    if (!projectId && !byDeal && !apart && clientId && AS) projectId = (await theirProject())?.id || '';
    // project → bridge → client (+ deal), only for this studio's projects (and, scoped, this customer's)
    const byItsLink = async (): Promise<boolean> => {
      const lk = AS && projectId ? one(await svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${AS}&status=eq.active${rs.scoped && clientId ? `&customer_client_id=eq.${clientId}` : ''}&select=customer_client_id,customer_site_id,deal_id&limit=1`)) : null;
      if (!lk) return false;
      if (!clientId) clientId = String(lk.customer_client_id || '');
      customerSiteId = customerSiteId || String(lk.customer_site_id || '');
      // its deal, while that deal is still there
      if (!dealId && lk.deal_id) { const deals = await theirDeals(); if (!deals || deals.some((d) => String(d.id) === String(lk.deal_id))) dealId = String(lk.deal_id); }
      return true;
    };
    if (projectId && !(await byItsLink())) {
      // builder item 1039: nobody's now, so whose it was, and then the job that stands for them, as at their own address (sales item 452)
      const was = clientId || contactId || dealId ? null : await whoseItWas(AS, projectId);
      projectId = '';
      if (was) {
        clientId = was.clientId; customerSiteId = customerSiteId || was.customerSiteId;
        projectId = (await theirProject())?.id || '';
        if (!(await byItsLink())) projectId = '';
      }
    }
    // what each of them waits on: sent, not paid and not on its way, by deal; '' for one that names them and no deal of theirs
    let owedP: Promise<Map<string, number> | null> | null = null;
    const owedByDeal = () => (owedP ??= (async () => {
      const deals = await (clientId ? theirDeals() : personsDeals()); if (!deals) return null;
      const ids = deals.map((d) => String(d.id)), whose = !clientId ? `deal_id=in.(${ids.join(',')})` : ids.length ? `or=(deal_id.in.(${ids.join(',')}),customer_client_id.eq.${clientId})` : `customer_client_id=eq.${clientId}`;
      const r = await svc(`presence_invoices?site_id=eq.${AS}&${whose}&status=eq.open&processing_since=is.null&deleted_at=is.null&select=deal_id,amount_cents,stripe_url,first_sent_at,link_gen,processing_since&limit=1000`);
      if (!r.ok || !Array.isArray(r.json)) return null;
      const out = new Map<string, number>();
      for (const i of arr(r).filter((x) => !invoiceNotSent(x))) { const k = ids.includes(String(i.deal_id)) ? String(i.deal_id) : ''; out.set(k, (out.get(k) || 0) + (Number(i.amount_cents) || 0)); }
      return out;
    })().catch(() => null));
    // client → newest deal (+ its converted site)
    if (clientId && !dealId && !apart) {
      const d = await mainDeal(AS, clientId, await theirDeals(), theirPeople);
      if (d) { dealId = String(d.id); if (!customerSiteId && d.converted_site_id) customerSiteId = String(d.converted_site_id); if (!projectId && d.created_project_id) projectId = String(d.created_project_id); }
    }
    // deal → its contact + convert outputs
    if (dealId) {
      const d = one(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${AS}&deleted_at=is.null&select=contact_id,converted_client_id,converted_site_id,created_project_id&limit=1`));
      if (d) {
        if (!clientId && d.converted_client_id) clientId = String(d.converted_client_id);
        if (!contactId && d.contact_id && (byDeal || !clientId)) contactId = String(d.contact_id);
        if (!customerSiteId && d.converted_site_id) customerSiteId = String(d.converted_site_id);
        if (!projectId && d.created_project_id) projectId = String(d.created_project_id);
      }
    }
    // contact → newest deal (only when we arrived contact-first). Beside a customer it is their job with that customer or none:
    // the newest of all their jobs may be another customer's, and its price, project and invoices stood on this one's record
    if (contactId && !dealId) {
      const d = clientId ? apart : one(await svc(`presence_deals?contact_id=eq.${contactId}&site_id=eq.${AS}&deleted_at=is.null&select=id,converted_client_id,converted_site_id,created_project_id&order=updated_at.desc&limit=1`));
      if (d) {
        dealId = String(d.id); if (!clientId && d.converted_client_id) clientId = String(d.converted_client_id); if (!customerSiteId && d.converted_site_id) customerSiteId = String(d.converted_site_id);
        // their own job's project; deleted or put away, the one that stands for the customer, if that one isn't (sales items 375, 452)
        if (!projectId && d.created_project_id) {
          projectId = String(d.created_project_id);
          const own = clientId ? await readLeadProject(AS, [{ project_id: projectId }]).catch(() => undefined) : undefined;
          if (own === null || own?.status === 'archived') { const lead = await theirProject(); if (lead && (own === null || (lead.status && lead.status !== 'archived'))) projectId = lead.id; }
        }
      }
    }

    // Sales item 274: one page per customer, whichever way they were made. A customer made with Add a
    // customer has no deal, so its record found neither its person nor its project (only Activity
    // showed), while the person's own record didn't know them as a customer ("Prospect", no project,
    // "replies open once there is a project"). Arrived by the person, the customer is the one the
    // person is linked to (presence_contacts.client_id, which Add a customer sets); arrived by the
    // customer, the person is their first one; either way the project is the one that stands for them.
    // Both ways in now name the same customer, person and project, so they show the same page.
    if (contactId && !clientId && AS) {
      const pc = one(await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${AS}&deleted_at=is.null&select=client_id&limit=1`).catch(() => ({ json: [] })));
      const cid = pc && pc.client_id && UUID_RE.test(String(pc.client_id)) ? String(pc.client_id) : '';
      if (cid) { const own = await customerOfThisStudio(AS, cid); if (own.ok) { clientId = cid; customerSiteId = customerSiteId || own.customerSiteId; } }
    }
    // sales item 453: opened by the customer's own address, the person is their main contact (lib/own_person.ts), or nobody
    // when they have none: never whoever is on the newest job, or was put on first
    const known = clientId && AS ? await ownPeople(AS, [clientId], theirPeople).catch(() => null) : null, mine = known?.of.get(clientId);
    const mainId = String(mine?.own?.id || '');
    // …and so for a job whose person was deleted since: their address and phone stood beside the main contact's name
    if (!contactId || (byDeal && mine && contactId !== named && !known!.byId.has(contactId))) contactId = mainId;
    if (clientId && !projectId && AS) projectId = (await theirProject())?.id || '';
    const openP = projectId ? shownProjects([projectId], AS, true).catch(() => [projectId]) : Promise.resolve([] as string[]);   // builder 954

    // batch B (final pass, Nov 8): once the ids are known, the header, the
    // highlights and both related lists only need them — one round, side by
    // side (they were seven reads one after another). Each part stays
    // best-effort exactly as before.
    // ── Header (best-effort; the Overview tab fetches rich health separately) ──
    const headerP = (async (): Promise<Record<string, unknown>> => {
      let header: Record<string, unknown> = { name: '', company: '', email: '', phone: '', status: '' };
      // the contact is read beside the client and used only when the client gives no name
      const [c, ct] = await Promise.all([
        clientId ? svc(`clients?id=eq.${clientId}&select=name,email,contact_email,status&limit=1`).then(one) : Promise.resolve(null),
        // item 69: found_via rides along; before APPLY-0143 the same read without it.
        // item 89: and the job title, second phone, address and tags (APPLY-0166) before both
        contactId ? svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${AS}&select=name,company,email,phone,found_via,${CONTACT_MORE_COLS.join(',')}&limit=1`)
          .then((r) => r.ok ? r : svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${AS}&select=name,company,email,phone,found_via&limit=1`))
          .then((r) => r.ok ? r : svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${AS}&select=name,company,email,phone&limit=1`)).then(one) : Promise.resolve(null),
      ]);
      // sales item 533: a closed account left a stand-in for a name and an address: the page says it is closed, and goes by who is known
      const closed = c?.status === 'deleted';
      if (c) header = { name: c.name || c.email || 'Client', company: '', email: closed ? '' : c.email || c.contact_email || '', phone: '', status: 'customer', ...(closed ? { closed } : {}) };
      // builder item 241: a customer saved but not yet invited has no email on their record (nobody owns it yet);
      // the person's own address is on their contact, so the header and Email reach them. Sales item 453: a name never
      // stands beside someone else's address. For a record opened for somebody else of theirs, or when the customer's
      // address is another of their people's, it is the person's own, or none
      if (c && ct) {
        const at = normEmail(header.email), whose = at && at !== normEmail(ct.email) && mine ? await whoseAddress(AS, mine.people, at, theirPeople).catch(() => null) : null;
        if (!at || (contactId !== mainId && (mine || ct.email)) || (whose && String(whose.id) !== contactId)) header = { ...header, email: String(ct.email || '') };
      }
      // item 22 (second half) + item 49: lead with the business, name the person
      // beside it — the record's own contact first, else the won deal's
      if (c) {
        try {
          const nm = (await loadCustomerNames(AS, [{ clientId, clientName: c.name, customerSiteId: customerSiteId || null, contactId: contactId || null }], theirPeople))[clientId];
          if (nm) header = { ...header, name: nm.name || header.name, company: nm.business_name, person: nm.person_name, phone: nm.phone || '' };
        } catch { /* the plain header stands */ }
      }
      if (contactId && !header.name && ct) header = { name: ct.name || ct.email || 'Contact', company: ct.company || '', email: ct.email || '', phone: ct.phone || '', status: 'contact' };
      if (ct && ct.found_via) header = { ...header, found_via: String(ct.found_via) };   // item 69: "How did they find you?"
      // item 89: what the person's contact holds beside name, email and phone
      if (ct) {
        const more: Record<string, unknown> = {};
        if (ct.job_title) more.job_title = String(ct.job_title);
        if (ct.phone2) more.phone2 = String(ct.phone2);
        if (!header.phone && ct.phone) more.phone = String(ct.phone);
        const line = addressLine(ct.address); if (line) more.address = line;
        if (Array.isArray(ct.tags) && ct.tags.length) more.tags = ct.tags.map(String);
        header = { ...header, ...more };
      }
      // sales item 74: the record says when this person unsubscribed, or that their address bounces.
      // Builder item 532: unsubscribed from THIS studio's mail (the record lives on its site), never another business's
      const em = String(header.email || '').trim();
      if (em) {
        const { suppressionDetail } = await import('./email_infra.ts');
        const sup = await suppressionDetail(em, AS || undefined).catch(() => null);
        if (sup) header = { ...header, email_status: { reason: sup.reason, since: sup.since, ...(sup.until ? { until: sup.until } : {}), ...(sup.reason === 'bounce' && contactId && normEmail(ct?.email) === normEmail(em) ? { again: contactId } : {}) } };   // item 1380: "Try this address again"
      }
      return header;
    })();

    // overview (the relationship health view) reads /crm/profile, which is only
    // SAFE when we can scope to a real customer site — otherwise it would run
    // against the operator's own site (the old crm.html landmine). Gate on the site.
    // messages = the ONE conversation with this client (project msgs + support), shown
    // whenever we can tie the record to a project or a customer.
    // highlights — the pinned key facts (Salesforce highlights panel): deal value +
    // stage + next step, and total owed. Cheap, best-effort; never blocks the record.
    const highlightsP = (async (): Promise<Record<string, unknown>> => {
      const highlights: Record<string, unknown> = {};
      try {
        const invFilter = `deal_id=eq.${dealId}`;   // a customer's come from owedByDeal, all their deals at once
        const [dv, inv] = await Promise.all([
          dealId ? svc(`presence_deals?id=eq.${dealId}&site_id=eq.${AS}&select=stage,expected_value_cents,next_step&limit=1`).then(one) : Promise.resolve(null),
          dealId && !clientId ? svc(`presence_invoices?site_id=eq.${AS}&${invFilter}&status=eq.open&deleted_at=is.null&${SENT_INVOICE_FILTER}&select=amount_cents&limit=100`).then((r) => r.ok ? arr(r) : svc(`presence_invoices?site_id=eq.${AS}&${invFilter}&status=eq.open&deleted_at=is.null&select=amount_cents&limit=100`).then(arr)) : Promise.resolve([] as any[]),   // sales item 141
        ]);
        if (dv) { if (dv.expected_value_cents) highlights.value_cents = Number(dv.expected_value_cents) || 0; if (dv.stage) highlights.stage = String(dv.stage); if (dv.next_step) highlights.next_step = String(dv.next_step); }
        const owed = inv.reduce((a: number, i: any) => a + (Number(i.amount_cents) || 0), 0);
        if (owed) highlights.owed_cents = owed;
        // sales item 388: a customer owes what all their deals wait on, and the page says how much of it isn't on the deal
        // it shows. It read the one deal's, so a second job's $500.00 showed nowhere but on Customers
        const alone = await personsDeals(), by = clientId || !alone || alone.length > 1 ? await owedByDeal() : null;   // sales item 533: a person's several deals too
        if (by) {
          const all = [...by.values()].reduce((a, c) => a + c, 0), other = all - (by.get(dealId) || 0);
          if (all) highlights.owed_cents = all;
          if (dealId && other) highlights.other_owed_cents = other;
        } else if (clientId || !alone) highlights.owed_unread = true;
      } catch { /* highlights are additive — never block the record */ }
      return highlights;
    })();

    // Sales review item 26 (Nov 2026): a repeat customer's projects as a list —
    // the record opened one project, so a second (or an archived first) showed
    // nowhere but the ⌘K palette. Every project actively bridged to this customer
    // on this studio's site (status=eq.active, the bridge's access convention),
    // newest first. Additive and best-effort.
    // Every project of theirs is read, as Activity reads them (one that never was a deal is a job with a name too); the list
    // shows the bridged ones that are still there.
    const theirWorkP = (async (): Promise<{ bridged: string[]; projects: any[] }> => {
      try {
        if (!clientId) return { bridged: [], projects: [] };
        const pids = [...new Set(arr(await svc(`presence_service_links?customer_client_id=eq.${clientId}&agency_site_id=eq.${AS}&status=eq.active&select=project_id&limit=50`)).map((l) => String(l.project_id || '')).filter((x) => UUID_RE.test(x)))];
        return { bridged: pids, projects: arr(await svc(`presence_projects?or=(client_id.eq.${clientId}${pids.length ? `,id.in.(${pids.join(',')})` : ''})&site_id=eq.${AS}&select=id,name,status,created_at,deal_id,deleted_at&order=created_at.desc&limit=200`)) };
      } catch { return { bridged: [], projects: [] }; }
    })();
    const relatedProjectsP = theirWorkP.then(({ bridged, projects }): Array<{ id: string; name: string; status: string }> => projects.filter((p) => !p.deleted_at && bridged.includes(String(p.id))).slice(0, 50)
      .map((p) => ({ id: String(p.id), name: String(p.name || 'Project'), status: String(p.status || 'active') })));
    // …and the same for deals: every deal of theirs (a second site, a retainer
    // after a build), newest first, with what each still waits on.
    // `name`: what Activity calls each, beside its lines (sales item 462).
    const relatedDealsP = (async (): Promise<Array<{ id: string; title: string; name: string; stage: string; value_cents: number; owed_cents?: number }>> => {
      try {
        if (!clientId && ((await personsDeals()) || []).length < 2) return [];
        const [deals, by, work] = await Promise.all([clientId ? theirDeals() : personsDeals(), owedByDeal(), theirWorkP]), names = await namesOf(AS, jobsAnd(deals || [], work.projects).all);
        return (deals || []).slice(0, 50)
          .map((d) => ({ id: String(d.id), title: String(d.title || 'Deal'), name: names.get(String(d.id)) || String(d.title || 'Deal'), stage: String(d.stage || 'lead'), value_cents: Number(d.expected_value_cents) || 0, ...(by ? { owed_cents: by.get(String(d.id)) || 0 } : {}) }));
      } catch { return []; }
    })();
    // sales item 211: the person a "Good to know about them" note belongs to: the record's own person, else (a customer
    // with no main contact) the first of theirs, so what is known about them can still be read and written here
    const personId = contactId || String(mine?.people.find((p) => String(p.client_id) === clientId)?.id || '');
    // Sales item 324: a website in the Trash, or off the studio's list, can't be opened by its address, and the page
    // goes to the address the record gives. So the record gives their own (client_id) then, and names no site to work in
    const onListP = rs.scoped || !customerSiteId ? Promise.resolve(true) : siteOnList(jwt, principal, customerSiteId);
    const [header, highlights, related_projects, related_deals, onList] = await Promise.all([headerP, highlightsP, relatedProjectsP, relatedDealsP, onListP]);
    const closedSite = onList === false && !!clientId;
    if (closedSite) customerSiteId = '';
    if (projectId && !(await openP).length) projectId = '';   // builder 954: deleted, so their record opens without it

    const sections = { overview: !!customerSiteId, messages: !!(projectId || clientId), deal: !!dealId, delivery: !!projectId, details: !!contactId };
    const default_tab = projectId ? 'delivery' : (dealId ? 'deal' : (customerSiteId ? 'overview' : 'details'));
    // canonical addressing: the most-stable key that exists (customer site → deal → contact → project)
    // (…naming the person the link did, when they aren't the main contact: without it the address is the main contact's record)
    const canonical: { key: string; value: string; contact?: string } = customerSiteId ? { key: 'client', value: customerSiteId, ...(named && named !== mainId ? { contact: named } : {}) } : closedSite ? { key: 'client_id', value: clientId } : (dealId ? { key: 'deal', value: dealId } : projectId && !contactId ? { key: 'project', value: projectId } : { key: 'contact', value: contactId });

    return json({ data: {
      identity: { contact_id: contactId || null, deal_id: dealId || null, client_id: clientId || null, customer_site_id: customerSiteId || null, project_id: projectId || null, person_id: personId || null },
      header, highlights, sections, default_tab, canonical, related_projects, related_deals,
    } }, 200, cors);
  } catch (_e) {
    return json({ error: 'resolve_failed', message: 'We couldn’t open that client record just now.' }, 502, cors);
  }
}

export async function handleCrmProfile(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const now = new Date().toISOString();
  const studio = await isStudioSide(jwt, principal);
  const [profile, timeline] = await Promise.all([
    loadProfile(site, now),
    loadTimeline(site, { includeInternalNotes: studio, limit: 60 }),
  ]);
  const visible = filterTimeline(timeline, studio);
  const summary = relationshipSummary(profile, visible[0]?.at ?? null, now);
  // W3: Pipeline/Project doorways, studio-side only — and only inside a customer's site (F1)
  const rs = studio ? await relationshipScope(jwt, site, principal) : null;
  const context = rs && rs.scoped ? await crmContext(site, rs.studioSiteId) : {};
  return json({ data: { profile, summary, context, is_studio_view: studio, last_activity_at: visible[0]?.at ?? null } }, 200, cors);
}

export async function handleCrmTimeline(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const studio = await isStudioSide(jwt, principal);
  const timeline = await loadTimeline(site, { includeInternalNotes: studio, limit: 60 });
  return json({ data: { items: filterTimeline(timeline, studio), is_studio_view: studio } }, 200, cors);
}

export async function handleCrmNotesList(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const studio = await isStudioSide(jwt, principal);
  const notes = await listNotes(site.id, studio);   // internal notes only for the studio side
  return json({ data: { notes, can_write_internal: studio } }, 200, cors);
}

export async function handleCrmNoteAdd(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const studio = await isStudioSide(jwt, principal);
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  const audience = isAudience(b?.audience) ? b.audience : 'internal';
  if (audience === 'internal' && !studio) {
    return json({ error: 'forbidden', message: 'Internal notes are for your studio. You can leave a shared note instead.' }, 403, cors);
  }
  const body = cleanNoteBody(b?.body);
  if (!body) return json({ error: 'bad_request', message: 'Write a little something first.' }, 400, cors);
  const res = await addNote(site.id, audience, body, principal.userId || 'user', principal.kind);
  if (!res.ok) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  return json({ data: { ok: true, id: res.id, message: audience === 'shared' ? 'Shared with the client.' : 'Saved to your studio notes.' } }, 200, cors);
}

export async function handleCrmNotePin(req: Request, jwt: string, site: SiteRow, principal: Principal, noteId: string, cors: Record<string, string>) {
  if (!(await isStudioSide(jwt, principal))) return json({ error: 'forbidden', message: 'Only your studio can pin relationship notes.' }, 403, cors);
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  const ok = await setNotePinned(site.id, noteId, !!b?.pinned);
  return ok ? json({ data: { ok: true } }, 200, cors) : json({ error: 'not_found', message: 'That note isn’t here.' }, 404, cors);
}

export async function handleCrmNoteDelete(jwt: string, site: SiteRow, principal: Principal, noteId: string, cors: Record<string, string>) {
  if (!(await isStudioSide(jwt, principal))) return json({ error: 'forbidden', message: 'Only your studio can remove relationship notes.' }, 403, cors);
  const ok = await deleteNote(site.id, noteId);
  return ok ? json({ data: { ok: true, message: 'Removed.' } }, 200, cors) : json({ error: 'not_found', message: 'That note isn’t here.' }, 404, cors);
}
