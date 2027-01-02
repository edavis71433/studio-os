// ── A studio's customers, one step at a time (builder list item 241, Nov 2026) ───
// Eric, Nov 15: "it looks like every time a customer has been created, it starts their
// site. shouldnt be that way. i also cant delete whats currently there". Drawn in Figma
// first (page "Customers: save, Create website, invite, delete — items 241 and 102").
//
//   · Save (Add a customer, mode 'save'): the customer and nothing else. A client record
//     with no owner (no sign-in, no email on it, the way + New site makes one), the
//     studio's project and link (so they are on Customers and have a profile), and the
//     person in the studio's contacts. No website, no workspace, nobody emailed.
//   · Their profile reads GET /sales/customers/:id: their website (none, ours, on their
//     own host, or a workspace with no website) and their portal (never invited, waiting,
//     the invite ran out, in).
//   · Create website is + New site's sheet opened for them (agency/sites.ts, client_id):
//     websiteForCustomer below makes the site for THEIR record and points the link at it.
//   · Invite to their portal (POST /sales/customers/:id/invite) is its own step: their
//     sign-in, then the email. The portal needs a workspace, so a customer with no website
//     gets one without a website first (the old "just their client workspace"). Builder
//     item 615's follow-up: that workspace is marked portal-only (0394), so Sites leaves it
//     out and it doesn't count as a site; Create website, or their website's address on
//     another host, makes it an ordinary site (markPortalOnly below).
//   · Delete (POST /sales/customers/:id/delete) for a customer added by mistake: their
//     links end and their project(s) and contact(s) are set aside, recorded in
//     presence_deleted_customers (migration 0245); their website goes to the Sites Trash
//     with them (90 days there) or stays on Sites, the studio's choice. Restore
//     (POST /sales/customers/:id/restore, also from Recently deleted) puts back exactly
//     that for 30 days; then ops/customer_trash.ts lets the row go.
import { dealsOfCustomerForStudio } from '../lib/customer_invoices.ts';
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { svc, mustRows, ReadFailed, isReadFailed } from '../lib/db.ts';
import { isPossibleDuplicate, sameName } from '../crm/dedupe.ts';
import { customerEmail, loadCustomerNames } from '../lib/customer_names.ts';
import { validEmail, attachOwnerLogin, findClientByEmail } from '../commerce/account.ts';
import type { AttachOwnerError } from '../commerce/account.ts';
import { provisionForSignup } from '../commerce/provision.ts';
import { linkCustomerSite } from '../lib/service_bridge.ts';
import { bringBack, deletedInPart, openDeletion, peopleNote, putBack, worksElsewhere } from '../lib/deleted_customer.ts';   // builder item 868
import { tableMissing } from '../lib/table_missing.ts';
import { can, studioMember } from '../agency/auth.ts';
import type { AgencyMember } from '../agency/auth.ts';
import { roomOf, roomFullMessage, studioList, addsToRoom } from '../lib/site_room.ts';
import { claimPortfolioSite } from '../lib/connect_requests.ts';
import { portalPeople } from '../lib/portal_people.ts';
import { siteOrigin } from '../lib/site.ts';
import { OLD_ADDRESS_FACTS, elsewhereHost, readRecordedAddress } from '../lib/portal_address.ts';   // builder item 887
import type { RecordedAddress } from '../lib/portal_address.ts';
import { emailMatch, normEmail, isUniqueViolation } from '../lib/contact_email.ts';
import { ownPeople, ownPersonOf, whoseAddress, noteIsMain, noteBeside } from '../lib/own_person.ts';
import { readLeadProject } from '../lib/lead_project.ts';   // sales items 375, 452
import { UUID_RE } from '../lib/uuid.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { publishedOnce, siteState } from '../lib/site_live.ts';
import { sameSiteName } from '../lib/old_addresses.ts';   // builder item 522

export const CUSTOMER_KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
const one = (r: { ok?: boolean; json?: unknown } | null | undefined): any => rows(r)[0] || null;
const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const nowIso = () => new Date().toISOString();
const notYours = (cors: Record<string, string>) => json({ error: 'not_found', message: 'That customer isn’t one of yours.' }, 404, cors);
const portalUrlFor = (studioSiteId: string) => `${appBase()}/portal.html?studio=${studioSiteId}`;

type Link = { id: string; project_id: string; customer_site_id: string | null; status: string };
/** This studio's live links to a customer (the Customers list is made of these). */
async function studioLinks(studioSiteId: string, clientId: string): Promise<Link[]> {
  if (!UUID_RE.test(String(studioSiteId)) || !UUID_RE.test(String(clientId))) return [];
  // sales item 346: a read that failed stops the step (502, try again); it read as "not one of
  // yours", and Save then made a second customer for someone who already was one
  return mustRows<Link>(await svc(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&status=eq.active&select=id,project_id,customer_site_id,status&order=created_at.desc&limit=50`), 'their links');
}
/** Sales item 407: people in this studio's contacts, each with whether they are its customer yet: true, false, or null
 *  when that couldn't be read (never taken for "no"). The same rule Save goes by: a live link to the record their
 *  contact belongs to. The check behind "is this someone you already have?" never said, so Add a customer stopped
 *  for a contact as it does for another customer, and answering an enquiry makes its sender a contact. */
export async function withCustomer<P extends { id?: string }>(studioSiteId: string, people: P[]): Promise<Array<P & { customer: boolean | null }>> {
  const ids = people.map((p) => String(p.id || '')).filter((id) => UUID_RE.test(id));
  try {
    const kept = ids.length ? mustRows<{ id: string; client_id: string | null }>(await svc(`presence_contacts?site_id=eq.${studioSiteId}&id=in.(${ids.join(',')})&select=id,client_id`), 'your contacts') : [];
    const recordOf = new Map(kept.filter((c) => UUID_RE.test(String(c.client_id || ''))).map((c) => [String(c.id), String(c.client_id)]));
    const records = [...new Set(recordOf.values())];
    const links = records.length ? mustRows<{ customer_client_id: string }>(await svc(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=in.(${records.join(',')})&status=eq.active&select=customer_client_id`), 'your customers') : [];
    const live = new Set(links.map((l) => String(l.customer_client_id)));
    return people.map((p) => ({ ...p, customer: live.has(recordOf.get(String(p.id || '')) || '') }));
  } catch (e) {
    if (!isReadFailed(e)) throw e;
    return people.map((p) => ({ ...p, customer: null }));
  }
}
/** Their workspace (one per client record), when they have one. */
async function siteOfClient(clientId: string): Promise<{ id: string; edition: string; status: string; last_published_at: string | null; custom_domain: string | null; netlify_site_id: string | null; offline_at?: string | null; uptime_fail_streak?: number | null } | null> {
  // sales item 473: one that couldn't be read isn't "no website": Delete kept it online without asking, and Invite made them a second one
  return mustRows(await svc(`presence_sites?client_id=eq.${clientId}&select=id,edition,status,last_published_at,custom_domain,netlify_site_id,offline_at,uptime_fail_streak&limit=1`), 'their website')[0] || null;   // offline_at, uptime_fail_streak: item 458's one live rule
}
type Watched = { id: string; edition: string; custom_domain?: string | null };
/** Pure: where their website lives on its own host, from the two places an address is kept (lib/portal_address.ts):
 *  the watched-site record first (0031), then, for a site we don't host, its own domain, which is where its card on
 *  Sites puts it. Builder item 887: the record was read alone, so a site whose address was typed on its card said
 *  "No website yet" here, with Create website beside it. A hosted site's own domain is its address here. */
const addressElsewhere = (ws: Watched, kept: RecordedAddress | null): string => (ws.edition === 'monitor' ? elsewhereHost(ws, kept) : String(kept?.domain || kept?.url || ''));   // builder item 945: the one rule
/** The same, read. A read that failed, with nothing else to go by, stops the step (502, try again): never "none". */
async function elsewhereAddress(ws: Watched): Promise<string> {
  const kept = await readRecordedAddress(ws.id);
  const at = addressElsewhere(ws, kept === 'failed' ? null : kept);
  if (kept === 'failed' && !at && ws.edition === 'monitor') throw new ReadFailed('their website’s address');
  return at;
}

/** Builder item 615: mark a workspace on the studio's list as made only for the customer's portal
 *  (true), or as a site again (false). Best-effort: before 0394 there's no mark, and the workspace
 *  shows on Sites as it always did. */
async function markPortalOnly(agencyId: string, siteId: string, portalOnly: boolean): Promise<void> {
  if (!UUID_RE.test(String(agencyId)) || !UUID_RE.test(String(siteId))) return;
  const mark = () => svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${agencyId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ portal_only: portalOnly }) }).catch(() => null);
  if (!(await mark())?.ok) await mark();   // sales item 587: once more, so one hiccup doesn't put a portal on Sites
}

// ═══ Save: the customer and nothing else ═══════════════════════════════════════════
/** A business name without its capitals, spaces and marks: only then is a new one the same name. Not the rule for a
 *  person's name, which drops Dr, Miss and Jr and doesn't mind the order of the words. Pure. */
const bareName = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** Add a customer with no Studio OS account behind the email: a client record with no
 *  owner, the studio's project and link, and the person in the studio's contacts, linked to
 *  it. The same person saved twice is the same customer. The caller (handleSalesAddCustomer)
 *  has already asked someone else's account and reconnected one of the studio's own. */
export async function saveNewCustomer(site: SiteRow, o: { email: string; phone?: string; name: string; businessName: string; label: string }, cors: Record<string, string>): Promise<Response> {
  const email = normEmail(o.email);
  const phone = String(o.phone || '').trim().slice(0, 40);
  if (!email && !phone) return json({ error: 'validation', message: 'Enter their email or phone number to save them.' }, 422, cors);
  // the person, found or made in the studio's contacts (one email, one person: K1); with no email
  // (sales item 150), the same phone is the same person
  // sales item 346: a read that failed is not "nobody with that email"
  // sales item 383: …and the same name, since a couple or an office can share a phone. Linked to the wrong customer, a
  // person's invoices would be listed in that customer's portal.
  const findPerson = async () => {
    const found = mustRows(await svc(`presence_contacts?site_id=eq.${site.id}&${email ? emailMatch(email) : `phone=eq.${encodeURIComponent(phone)}`}&deleted_at=is.null&select=id,client_id,company,name,phone&limit=${email ? 1 : 20}`), 'their contact');
    return (email ? found[0] : found.find((c: any) => !String(c.name || '').trim() || sameName(c.name, o.name))) || null;
  };
  let person = await findPerson();
  const theirs = person && UUID_RE.test(String(person.client_id || '')) ? await studioLinks(site.id, String(person.client_id)) : [];
  if (theirs.length) {
    // sales item 492: nothing changed, so the box names them as Customers does, not by the business just typed
    const kept = one(await svc(`clients?id=eq.${person.client_id}&select=name&limit=1`).catch(() => null));
    const known = (await loadCustomerNames(site.id, [{ clientId: String(person.client_id), clientName: kept?.name, customerSiteId: theirs[0].customer_site_id }], (p) => svc(p).then(rows)))[String(person.client_id)];
    return json({ data: { mode: 'save', saved: true, already: true, created: false, client_id: person.client_id, contact_id: person.id, email, ...(known?.name && known.name !== 'Customer' ? { name: known.name } : {}) } }, 200, cors);
  }
  // the customer record: no owner, so nobody can sign in to it until they are invited
  const ci = await svc('clients', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name: o.label, status: 'active' }) });
  const clientId = one(ci)?.id ? String(one(ci).id) : '';
  if (!clientId) {
    if (/23502|not-null/i.test(String((ci as { text?: string }).text || ''))) return json({ error: 'needs_database_step', message: 'Saving a customer without setting them up needs one database step first.' }, 503, cors);
    return json({ error: 'write_failed', message: 'We couldn’t save them just now. Please try again.' }, 502, cors);
  }
  const undo = () => svc(`clients?id=eq.${clientId}`, { method: 'DELETE' }).catch(() => null);   // the link and project go with it (cascade)
  // the studio's project and link: this is what puts them on Customers with a profile
  const { bridgeCustomerToStudio } = await import('./sales.ts');
  const br = await bridgeCustomerToStudio({ agencySiteId: site.id, clientId, customerSiteId: null, label: o.label, links: [] }).catch(() => ({ bridged: false, projectId: null, ownedElsewhere: false }));
  if (!br.bridged || !br.projectId) { await undo(); return json({ error: 'write_failed', message: 'We couldn’t save them just now. Please try again.' }, 502, cors); }
  // the person, linked to the customer, with the business name just typed
  if (!person) {
    const ins = await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, name: o.name || '', email, phone, company: o.businessName || '', notes: '', client_id: clientId }) });
    person = ins.ok ? one(ins) : (isUniqueViolation(ins) ? await findPerson().catch(() => null) : null);
  }
  // sales item 346: a customer with no person on it isn't saved. It answered "saved" with no
  // contact; now it is taken back and says so, and Save can be pressed again.
  const notSaved = async () => { await undo(); return json({ error: 'write_failed', message: 'We couldn’t save them just now. Nothing was kept. Please try again.' }, 502, cors); };
  if (!person) return notSaved();
  // Sales item 492: that name replaces one their contact had, and the answer says which. The contact's own was kept, and
  // it is the one Customers, their record and Contacts show, so the name typed in the box was seen nowhere.
  const had = String(person.company || '').trim();
  if (String(person.client_id || '') !== clientId) {
    const patch: Record<string, unknown> = { client_id: clientId };
    if (o.businessName && had !== o.businessName) patch.company = o.businessName;
    if (o.name && !String(person.name || '').trim()) patch.name = o.name;
    if (phone && !String(person.phone || '').trim()) patch.phone = phone;
    const linked = await svc(`presence_contacts?id=eq.${person.id}&site_id=eq.${site.id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) }).catch(() => null);
    if (!linked || !linked.ok || !rows(linked).length) {
      // the write can have arrived and only its answer be lost: then the name they had is put back, as the box says
      if (patch.company) await svc(`presence_contacts?id=eq.${person.id}&site_id=eq.${site.id}&company=eq.${encodeURIComponent(o.businessName)}`, { method: 'PATCH', body: JSON.stringify({ company: person.company || '' }) }).catch(() => null);
      return notSaved();
    }
  }
  return json({ data: { mode: 'save', saved: true, created: true, client_id: clientId, contact_id: person?.id || null, project_id: br.projectId, email, ...(had && o.businessName && bareName(had) !== bareName(o.businessName) ? { replaced: had } : {}) } }, 201, cors);
}

// ═══ Their profile: website and portal ═════════════════════════════════════════════
export type WebsiteState = 'none' | 'workspace' | 'ours' | 'elsewhere';
/** Pure: what a customer's website is, from their workspace row and the address on file. */
export function websiteState(site: { edition: string } | null, elsewhere: string): WebsiteState {
  if (!site) return 'none';
  if (site.edition !== 'monitor') return 'ours';
  return elsewhere ? 'elsewhere' : 'workspace';
}
/** Pure: what the profile offers. Create website for no website at all (a workspace with no
 *  website and no address counts); Move this website here for one whose website lives on its
 *  own host (builder item 522: it was refused, so a Hosted elsewhere client with an address on
 *  file could never get a site here); Invite for a customer never invited; the sign-in link
 *  again for one waiting or whose invite ran out. Sales item 465: once their last day is set, nothing new is asked for;
 *  someone already invited can still be sent their link, for their files and last invoice, until their portal closes. */
export function customerOffers(w: WebsiteState, portal: string, leaving: '' | 'leaving' | 'closed' = ''): { create_website: boolean; move_here: boolean; invite: boolean; invite_again: boolean } {
  return { create_website: !leaving && (w === 'none' || w === 'workspace'), move_here: !leaving && w === 'elsewhere', invite: !leaving && portal === 'none', invite_again: leaving !== 'closed' && (portal === 'waiting' || portal === 'expired') };
}

/** Round ten (builder item 807): a customer's website as lib/next_step.ts reads it: what it is,
 *  whether it is live, its site and whether it went to the Sites Trash. Throws when their
 *  workspace can't be read, so the caller leaves the fact unknown rather than "no website". */
export async function websiteFactsFor(clientId: string, principal: Principal): Promise<{ state: WebsiteState; live: boolean; site_id: string | null; in_trash: boolean }> {
  if (!UUID_RE.test(clientId)) throw new Error('bad client');
  const q = await svc(`presence_sites?client_id=eq.${clientId}&select=id,edition,status,last_published_at,custom_domain,netlify_site_id,offline_at,uptime_fail_streak&limit=1`);
  if (!q.ok || !Array.isArray(q.json)) throw new Error('read failed');
  const ws = (q.json[0] || null) as { id: string; edition: string; status: string; last_published_at: string | null; custom_domain: string | null; netlify_site_id: string | null } | null;
  const elsewhere = ws && ws.edition === 'monitor' ? await elsewhereAddress(ws) : '';
  const am = ws ? await studioMember(principal).catch(() => null) : null;   // builder 784a (PR 711): the studio the person chose, never the token alone
  const pf = ws && am ? one(await svc(`presence_agency_clients?site_id=eq.${ws.id}&agency_id=eq.${am.agency_id}&select=status&limit=1`).catch(() => null)) : null;
  return { state: websiteState(ws, elsewhere), live: publishedOnce(ws), site_id: ws?.id || null, in_trash: pf?.status === 'trashed' };
}

/** Sales item 465: is their last day set, and has their portal closed? A list that can't be read says nothing about it. */
async function leavingState(siteId: string, clientId: string): Promise<'' | 'leaving' | 'closed'> {
  try {
    const { row } = await (await import('./customer_ending.ts')).openEnding(siteId, clientId);
    if (!row) return '';
    const { portalPhase } = await import('../lib/portal_closing.ts'), { studioDay } = await import('../lib/studio_clock.ts');
    return portalPhase({ ending: row, deleted: false, today: await studioDay(siteId) }).state === 'closed' ? 'closed' : 'leaving';
  } catch { return ''; }
}

/** GET /sales/customers/:id: what the profile's two steps show. */
export async function handleCustomerRead(site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId)) return notYours(cors);
  const links = await studioLinks(site.id, clientId);
  if (!links.length) return notYours(cors);
  const [client, ws, leaving, theirOwn, people] = await Promise.all([
    svc(`clients?id=eq.${clientId}&select=id,name,email,contact_email,contact_id,status&limit=1`).then(one),
    siteOfClient(clientId),
    leavingState(site.id, clientId),
    ownPeople(site.id, [clientId]).then((x) => x.of.get(clientId)).catch(() => undefined),   // sales item 453: their main contact; undefined when that couldn't be read
    // sales item 377: everyone there, oldest first, each with their Good to know (0287): a draft reads them all
    (async () => {
      const read = (cols: string) => svc(`presence_contacts?site_id=eq.${site.id}&client_id=eq.${clientId}&deleted_at=is.null&select=${cols}&order=created_at.asc&limit=25`);
      const q = await read('id,name,email,company,good_to_know');
      return rows(q.ok ? q : await read('id,name,email,company'));
    })().catch(() => [] as any[]),
  ]);
  if (!client) return notYours(cors);
  const gone = client.status === 'deleted';   // sales item 533: a closed account left a stand-in for a name and an address, and nobody signs in or reads it
  const own = theirOwn && theirOwn.own;
  // sales item 377: the deals a Delete leaves on the board, so its question can say so; null when they can't be read
  const theirs = (people as any[]).map((p) => String(p.id)).filter((x) => UUID_RE.test(x));
  const openDeals = await svc(`presence_deals?site_id=eq.${site.id}&or=(converted_client_id.eq.${clientId}${theirs.length ? `,contact_id.in.(${theirs.join(',')})` : ''})&stage=not.in.(won,lost)&deleted_at=is.null&select=id,title&order=created_at.asc&limit=20`)
    .then((r) => (r.ok ? rows(r).map((d: any) => ({ id: String(d.id), title: String(d.title || 'Deal') })) : null)).catch(() => null);
  // builder item 522: a site moving here keeps its old address on file; the profile says where it moves from
  const elsewhere = ws ? await elsewhereAddress(ws) : '';
  const website = websiteState(ws, ws && ws.edition === 'monitor' ? elsewhere : '');
  const pp = ws ? (await portalPeople([{ site_id: ws.id, name: String(client.name || '') }]).catch(() => []))[0] : null;
  const portalState = pp ? pp.state : 'none';
  const person = own || null;   // never a helper's name or address: nobody when they have no main contact, or it couldn't be read
  // the Trash: a website that went there (Delete customer, or Sites) says so on the profile
  const am = await studioMember(principal).catch(() => null);
  const pf = ws && am ? one(await svc(`presence_agency_clients?site_id=eq.${ws.id}&agency_id=eq.${am.agency_id}&select=status&limit=1`).catch(() => null)) : null;
  // round ten (builder item 807): their one next job, for a record with no deal on it (a deal's comes with the deal read)
  const next_job = gone ? null : await customerNextJob(site, principal, clientId, links, { state: website, live: publishedOnce(ws), site_id: ws?.id || null, in_trash: pf?.status === 'trashed' }).catch(() => null);
  // sales item 421: what the site's hand-over leaves the studio to say
  const new_owner = await import('../lib/new_owner.ts').then((m) => m.newOwnerQuestions(site.id, clientId)).catch(() => null);
  return json({ data: {
    client_id: clientId,
    next_job,
    ...(new_owner ? { new_owner } : {}),
    business_name: gone ? '' : String(client.name || ''),
    person: person ? { name: String(person.name || ''), email: String(person.email || ''), company: String(person.company || '') } : null,
    ...(own === undefined ? {} : { main_contact: own && { id: String(own.id), name: String(own.name || own.email || '') } }),
    people: (people as any[]).map((p) => ({ id: String(p.id), name: String(p.name || ''), email: String(p.email || ''), ...(p.good_to_know === undefined ? {} : { good_to_know: String(p.good_to_know ?? '') }) })),
    // sales item 533: who is on a job of theirs and with no customer, so they can be made the main contact too
    job_people: (theirOwn?.people || []).filter((p) => !p.client_id).map((p) => ({ id: String(p.id), name: String(p.name || ''), email: String(p.email || '') })),
    open_deals: openDeals,
    // item 458: state_words is the one live rule's (Live, Offline, Not answering, Not live yet), as on Sites and Home
    website: { state: website, site_id: ws?.id || null, address: website === 'ours' ? siteOrigin(ws) || null : (elsewhere || null), live: publishedOnce(ws), state_words: ws ? siteState(ws, ws).words : null, last_published_at: ws?.last_published_at || null, in_trash: pf?.status === 'trashed',
      trash_note: (await import('../lib/trash_words.ts')).trashTellsWords(ws, client),   // builder item 1389
      moving_from: website === 'ours' && elsewhere && !sameSiteName(ws?.custom_domain, elsewhere) ? elsewhere : null },
    portal: { state: portalState, email: gone ? '' : pp?.email || customerEmail(client, person?.email), invited_at: pp?.invited_at || null, seen_at: pp?.seen_at || null,
      gets_email: !gone && !!String(client.email || '').trim() },   // sales item 466: what a project sends goes to this address alone (lib/service_bridge.ts), never to a contact's
    offers: { ...customerOffers(website, portalState, gone ? 'closed' : leaving), delete: true, can_manage_sites: !!(am && can(am.role, 'manage_clients')) },
  } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** Sales item 375: the project a customer's path goes by, the one that stands for them (lib/lead_project.ts). It was the
 *  newest link's, so archiving that one said Build and Go live were done. A read that fails throws. */
export async function customerProject(siteId: string, clientId: string, known?: Link[]): Promise<{ id: string; status: string } | null> {
  return await readLeadProject(siteId, known || await studioLinks(siteId, clientId));
}

/** Round ten: a customer's next job from lib/next_step.ts, with their project and any monthly
 *  plan on their deals. */
async function customerNextJob(site: SiteRow, principal: Principal, clientId: string, links: Link[], website: { state: WebsiteState; live: boolean; site_id: string | null; in_trash: boolean }) {
  const { nextStep } = await import('../lib/next_step.ts');
  const { todayIn } = await import('../lib/special_dates.ts');
  const { studioZone } = await import('../lib/studio_clock.ts');
  const [project, deals, tz] = await Promise.all([
    customerProject(site.id, clientId, links).catch(() => null),
    // review M4: a deals read that fails is not "no monthly care": null, and the rule says nothing about care
    dealsOfCustomerForStudio(site.id, clientId, { select: 'retainer' }),
    studioZone(site.id).catch(() => ''),
  ]);
  const care = deals === null ? null : deals.some((d: any) => ['active', 'past_due', 'trialing'].includes(String(d?.retainer?.status || '')));
  // review S9: the plan accepted on their deals, so a customer's own page names it as the deal's does
  const ids = (deals || []).map((d: any) => String(d?.id || '')).filter((x: string) => UUID_RE.test(x));
  const proposals = ids.length ? await svc(`presence_proposals?site_id=eq.${site.id}&deal_id=in.(${ids.join(',')})&status=eq.accepted&deleted_at=is.null&select=id,status,line_items,created_at&order=created_at.desc&limit=20`).then(rows).catch(() => [] as any[]) : [];
  const today = todayIn(nowIso(), tz || null);
  const leaving = await import('./customer_ending.ts').then((m) => m.leavingFacts(site.id, clientId, principal, today));   // builder item 909
  return nextStep({ customer: { client_id: clientId, website }, project, proposals, by_hand: deals !== null && !deals.length, care_active: care, leaving, today });
}

// ═══ Create website: the site for THEIR record ════════════════════════════════════
export type CustomerSite = { ok: true; siteId: string; clientId: string; created: boolean } | { ok: false; status: number; error: string; message: string; room?: unknown };
/** + New site opened for a customer (agency/sites.ts POST /agency/sites with client_id). Their
 *  record keeps the site: no second client, no owner, nobody emailed. A workspace with no
 *  website becomes a hosted site (provisionForSignup moves its edition); one that already has
 *  a website here, or keeps one on its own host, is left alone. The room rule is the same as
 *  + New site's; a workspace already on the list adds nothing to it. */
export async function websiteForCustomer(clientId: string, businessName: string, member: AgencyMember, own: { id: string } | null, opts: { move?: boolean } = {}): Promise<CustomerSite> {
  if (!own) return { ok: false, status: 409, error: 'no_studio_site', message: 'Customers live on your studio’s own site, and this sign-in doesn’t have one.' };
  if (!UUID_RE.test(clientId) || !(await studioLinks(own.id, clientId)).length) return { ok: false, status: 404, error: 'not_found', message: 'That customer isn’t one of yours.' };
  // Round eight (PR 695's review): what the undo below may take back is decided by these reads, so
  // each has to work, before anything is made. A failed read was "no workspace" and "no plan":
  // provisioning then took over the customer's existing workspace, and when the host refused, the
  // undo deleted it (its log, versions and files with it, now that 0546 lets a site's delete
  // through) and their plan.
  const notRead: CustomerSite = { ok: false, status: 502, error: 'read_failed', message: 'We couldn’t check their workspace just now, so nothing was made. Please try again.' };
  const watched = Object.keys(OLD_ADDRESS_FACTS);   // builder item 887: what a move takes off the row, so the undo can put it back
  const hadQ = await svc(`presence_sites?client_id=eq.${clientId}&select=id,edition,status,last_published_at,custom_domain,netlify_site_id,${watched.join(',')}&limit=1`).catch(() => null);
  if (!hadQ || !hadQ.ok || !Array.isArray(hadQ.json)) return notRead;
  const had = (hadQ.json[0] || null) as (Watched & Record<string, unknown>) | null;
  if (had && had.edition !== 'monitor') return { ok: false, status: 409, error: 'has_website', message: 'They already have a website. Open it from their profile.' };
  // builder item 522: a website on its own host is moved here only when asked to (Move this
  // website here). Its workspace becomes the hosted site, the same row, so the address on file,
  // its search numbers and everything else keyed to it stay; the old site stays up untouched.
  // Round eight: a read of that address that failed is not "none" either.
  const kept = had ? await readRecordedAddress(had.id) : null;
  if (kept === 'failed') return notRead;
  const elsewhere = had ? addressElsewhere(had, kept) : '';
  if (had && !opts.move && elsewhere) return { ok: false, status: 409, error: 'hosted_elsewhere', message: 'Their website lives on its own host. To build its new one here, use Move this website here on their profile.' };
  if (opts.move && !(had && elsewhere)) return { ok: false, status: 409, error: 'not_elsewhere', message: 'There’s no website on their own host on file to move. Use Create website instead.' };
  const list = await studioList(member.agency_id);
  if (list && addsToRoom(list, had?.id)) {
    const room = roomOf(list.map((l) => l.status), member.client_limit);
    if (room.full) return { ok: false, status: 409, error: 'client_limit', message: roomFullMessage(room.limit, 'new'), room };
  }
  const planQ = await svc(`presence_entitlements?client_id=eq.${clientId}&product=eq.presence&select=plan,status&limit=1`).catch(() => null);
  if (!planQ || !planQ.ok || !Array.isArray(planQ.json)) return notRead;
  const hadPlan = (planQ.json[0] || null) as { plan: string; status: string } | null;
  const prov = await provisionForSignup({ clientId, businessName, plan: 'presence', patch: { status: 'active' } as any, actorEmail: member.email });
  // round eight (Dec 13 review, 23 #2): each part of the undo says whether it landed; one that didn't is
  // noted. It takes back only what this request made: a site only when the customer had none (read for
  // sure above), so it is found by the client alone; their own workspace keeps its row and gets its kind
  // of site back (provisioning turns a site on its own host into a hosted one); their plan is put back.
  const { undoDelete, noteLeftBehind, LEFT_BEHIND } = await import('../lib/undo_left.ts');
  const undo = async (): Promise<boolean> => {
    let cleared = true;
    if (!had) cleared = await undoDelete(`presence_sites?client_id=eq.${clientId}`, 'a new website made for a customer') && cleared;
    else if (had.edition && had.edition !== 'presence') {
      // builder item 887: with its address on its own host, which the move took off (commerce/provision.ts oldAddressOff)
      const was = Object.fromEntries(Object.entries(OLD_ADDRESS_FACTS).map(([k, none]) => [k, had[k] ?? none]));
      const kind = await svc(`presence_sites?id=eq.${had.id}`, { method: 'PATCH', body: JSON.stringify({ edition: had.edition, custom_domain: had.custom_domain ?? null, ...was }) }).catch(() => null);
      if (!kind?.ok) { cleared = false; await noteLeftBehind('a customer’s workspace, made a hosted site and not put back', String(kind?.status ?? 'no answer')); }
      else if (!kept && had.custom_domain) cleared = await undoDelete(`presence_monitor_connections?site_id=eq.${had.id}`, 'the old address of a website that wasn’t moved') && cleared;
    }
    if (!hadPlan) cleared = await undoDelete(`presence_entitlements?client_id=eq.${clientId}&product=eq.presence`, 'a customer’s new website plan') && cleared;
    else {
      const back = await svc(`presence_entitlements?client_id=eq.${clientId}&product=eq.presence`, { method: 'PATCH', body: JSON.stringify({ plan: hadPlan.plan, status: hadPlan.status }) }).catch(() => null);
      if (!back?.ok) { cleared = false; await noteLeftBehind('a customer’s website plan, changed and not put back', String(back?.status ?? 'no answer')); }
    }
    return cleared;
  };
  if (!prov.ok || !prov.siteId) {
    const cleared = await undo();
    return { ok: false, status: prov.error === 'hosting_unconfigured' ? 503 : 502, error: prov.error || 'provision_incomplete', message: (prov.error === 'hosting_unconfigured' ? 'Hosting isn’t available in this environment.' : 'We couldn’t make the site just now — please try again.') + (cleared ? '' : LEFT_BEHIND) };
  }
  const claim = await claimPortfolioSite(member.agency_id, prov.siteId, '', { reactivate: true });
  if (claim !== 'linked' && claim !== 'already') { const cleared = await undo(); return { ok: false, status: 502, error: 'write_failed', message: `The site didn’t save — please try again.${cleared ? '' : LEFT_BEHIND}` }; }
  if (had) await markPortalOnly(member.agency_id, prov.siteId, false);   // builder item 615: their portal's workspace is a website now, on Sites
  // their profile, Customers and the record now know the site
  await linkCustomerSite(own.id, clientId, prov.siteId);   // builder item 615: the links, the deal and its invoices
  return { ok: true, siteId: prov.siteId, clientId, created: !had };
}

// ═══ Their site lives somewhere else: watch it ══════════════════════════════════════
/** POST /sales/customers/:id/website {address}: a customer whose website is on another
 *  platform (Eric's external-client case, the old "they host it elsewhere"). Their
 *  workspace without a website of ours, the address recorded where Search Console and the
 *  checks read it (presence_monitor_connections, via recordExistingWebsite), and, builder item 945,
 *  on its card on Sites, so its domain is watched and they are reminded as the form says. Nothing is
 *  published, and saving it emails nobody. */
export async function handleCustomerElsewhere(req: Request, site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId)) return notYours(cors);
  let b: { address?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const raw = clean(b.address, 200);
  let host = '';
  try { const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); if (/^https?:$/.test(u.protocol) && u.hostname.includes('.')) host = u.hostname; } catch { host = ''; }
  if (!host) return json({ error: 'validation', message: 'Enter the address of their website, like acmebakery.com.' }, 422, cors);
  if (!(await studioLinks(site.id, clientId)).length) return notYours(cors);
  const client = one(await svc(`clients?id=eq.${clientId}&select=id,name&limit=1`));
  if (!client) return notYours(cors);
  let ws = await siteOfClient(clientId);
  if (ws && ws.edition !== 'monitor') return json({ error: 'has_website', message: 'They already have a website here. Open it from their profile.' }, 409, cors);
  const { typedAddress, keepOnItsCard } = await import('../lib/watched_address.ts');
  const typed = await typedAddress(raw, ws?.id || null, cors);   // builder item 945: the checks its card on Sites makes, before anything is made
  if (typed.no) return typed.no;
  if (ws && await elsewhereAddress(ws)) return json({ error: 'has_address', message: 'Their website’s address is already on file. Change it on their website page.' }, 409, cors);
  const am = await studioMember(principal).catch(() => null);
  // builder item 615: their website, watched here, is a site on Sites, so it counts: a workspace made
  // only for their portal is checked against the plan the same as a new one
  const list = am ? await studioList(am.agency_id) : null;
  if (am && list && addsToRoom(list, ws?.id)) { const room = roomOf(list.map((l) => l.status), am.client_limit); if (room.full) return json({ error: 'client_limit', message: roomFullMessage(room.limit, 'add'), room }, 409, cors); }
  if (!ws) {
    const prov = await provisionForSignup({ clientId, businessName: String(client.name || host), plan: 'business_os_only', patch: { status: 'active' } as any, actorEmail: principal.email });
    if (!prov.ok || !prov.siteId) return json({ error: prov.error || 'provision_incomplete', message: 'We couldn’t record it just now — please try again.' }, 502, cors);
    if (am) await claimPortfolioSite(am.agency_id, prov.siteId, '').catch(() => 'failed');
    await linkCustomerSite(site.id, clientId, prov.siteId);   // builder item 615: the links, the deal and its invoices
    ws = await siteOfClient(clientId);
  }
  if (!ws) return json({ error: 'write_failed', message: 'We couldn’t record it just now — please try again.' }, 502, cors);
  const { recordExistingWebsite } = await import('./sales.ts');
  const kept = await recordExistingWebsite(ws.id, 'business_os_only', raw, principal, String(client.name || host));
  if (!kept) return json({ error: 'write_failed', message: 'We couldn’t record the address just now — please try again.' }, 502, cors);
  // builder item 945: and on its card on Sites, so Domains has it, its renewal date is watched and they are reminded, as this form says
  if (!(await keepOnItsCard(ws.id, kept, typed.host))) return json({ error: 'write_failed', message: 'We couldn’t record the address just now. Please try again.' }, 502, cors);
  if (am) await markPortalOnly(am.agency_id, ws.id, false);   // builder item 615: a website on another host now, on Sites as Hosted elsewhere
  return json({ data: { site_id: ws.id, address: typed.host } }, 200, cors);
}

// ═══ Invite to their portal ═════════════════════════════════════════════════════════
const INVITE_REFUSED: Record<AttachOwnerError, [number, string]> = {
  account_exists: [409, 'That email already has a Studio OS account, so it can’t sign in to this one. Use another address for them.'],
  has_owner: [409, 'They already have a sign-in. Send the sign-in link again instead.'],
  auth_failed: [502, 'We couldn’t set up their sign-in just now — please try again.'],
  contact_failed: [502, 'We couldn’t set up their sign-in just now — please try again.'],
};
/** POST /sales/customers/:id/invite {email?}: their own sign-in and the email that opens their
 *  portal, on the studio's brand. Someone already invited gets the sign-in link again. */
export async function handleCustomerInvite(req: Request, site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId)) return notYours(cors);
  let b: { email?: unknown } = {}; try { b = await req.json(); } catch { /* the email is optional */ }
  const links = await studioLinks(site.id, clientId);
  if (!links.length) return notYours(cors);
  const client = one(await svc(`clients?id=eq.${clientId}&select=id,name,email,contact_email,contact_id&limit=1`));
  if (!client) return notYours(cors);
  const { sendCustomerInvite } = await import('./sales.ts');
  const ownerEmail = String(client.email || client.contact_email || '').trim().toLowerCase();
  if (ownerEmail || client.contact_id) {
    // already invited: the sign-in link again, to the address they sign in with
    if (!ownerEmail) return json({ error: 'has_owner', message: INVITE_REFUSED.has_owner[1] }, 409, cors);
    const again = await sendCustomerInvite(site.id, ownerEmail, false, { firstName: String(client.name || '') }).catch(() => false);
    return json({ data: { invited: again, again: true, email: ownerEmail, portal_url: portalUrlFor(site.id) } }, 200, cors);
  }
  // sales item 453: the address typed, else their main contact's; the sign-in is named after whose address it is, else the main contact
  const theirs = (await ownPeople(site.id, [clientId]).catch(() => null))?.of.get(clientId);
  const email = normEmail(clean(b.email, 160) || theirs?.own?.email || '');
  if (!validEmail(email)) return json({ error: 'validation', message: 'Enter their email — that’s where the sign-in link goes.' }, 422, cors);
  const person = theirs ? (await whoseAddress(site.id, theirs.people, email).catch(() => null)) || theirs.own : null;
  // the portal needs their workspace: a customer with no website gets one without a website.
  // Builder item 615's follow-up: it is no website, so it is marked portal-only (0394): Sites leaves it
  // out, and it doesn't count against the plan's sites, so a full plan doesn't stop an invite.
  let ws = await siteOfClient(clientId);
  const am = await studioMember(principal, { stopOnFail: true });   // sales item 587: a team that couldn't be read isn't "no studio", which left the portal off its list
  // Sales item 587: a press that stopped partway leaves the workspace half made, and any row that was there counted as a
  // finished one. So each of its steps that isn't done is done now; all of them only fill in what is missing. A website's own
  // workspace is left alone: only one without a website is made here
  if (!ws || ws.status === 'provisioning' && ws.edition === 'monitor') {
    const prov = await provisionForSignup({ clientId, businessName: String(client.name || person?.name || email), plan: 'business_os_only', patch: { status: 'active' } as any, actorEmail: principal.email });
    if (!prov.ok || !prov.siteId) return json({ error: prov.error || 'provision_incomplete', message: 'We couldn’t get their portal ready just now — please try again.' }, 502, cors);
    ws = await siteOfClient(clientId);
    if (!ws || ws.status === 'provisioning') return json({ error: 'provision_incomplete', message: 'We couldn’t get their portal ready just now — please try again.' }, 502, cors);   // its last step didn't land
  }
  const portalWs = ws.edition === 'monitor' ? ws.id : '';
  if (portalWs && !links.some((l) => l.customer_site_id === portalWs)) {
    const claim = () => am ? claimPortfolioSite(am.agency_id, portalWs, email).catch(() => 'failed') : Promise.resolve('');
    let listed = await claim();
    if (listed === 'failed') listed = await claim();   // its answer was lost: asked once more, so it is on the studio's list whichever it was
    if (am && (listed === 'linked' || listed === 'already') && !(await elsewhereAddress(ws))) await markPortalOnly(am.agency_id, portalWs, true);
    await linkCustomerSite(site.id, clientId, portalWs);   // builder item 615: the links, the deal and its invoices
  }
  const login = await attachOwnerLogin(clientId, email, String(person?.name || client.name || ''));
  if (!login.ok) { const [status, message] = INVITE_REFUSED[login.error]; return json({ error: login.error, message }, status, cors); }
  if (am && ws) await svc(`presence_agency_clients?site_id=eq.${ws.id}&agency_id=eq.${am.agency_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ owner_email: email }) }).catch(() => null);
  const invited = await sendCustomerInvite(site.id, email, true, { firstName: String(person?.name || client.name || '') }).catch(() => false);   // item 192: true only when the email left
  return json({ data: { invited, again: false, email, site_id: ws?.id || null, portal_url: portalUrlFor(site.id) } }, 200, cors);
}

// ═══ Delete and Restore ═════════════════════════════════════════════════════════════

/** POST /sales/customers/:id/delete {site: 'trash'|'keep'}: a customer added by mistake leaves
 *  Customers and Contacts with their project; their website goes to the Trash with them or
 *  stays on Sites. Invoices are money records and are never touched. Everything is recorded
 *  first, so a step that fails puts back what had been done. */
export async function handleCustomerDelete(req: Request, site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId)) return notYours(cors);
  let b: { site?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const choice = b.site === 'trash' ? 'trash' : b.site === 'keep' ? 'keep' : '';
  if (clientId === String(site.client_id || '')) return json({ error: 'bad_request', message: 'That’s your own studio, not a customer.' }, 400, cors);
  let links = await studioLinks(site.id, clientId);
  if (!links.length) return notYours(cors);
  // sales item 262: a customer whose portal is promised open for their hand-over pack waits until then
  const waits = await (await import('./customer_ending.ts')).deleteWaitsFor(site.id, clientId, await (await import('../lib/studio_clock.ts')).studioDay(site.id));
  if (waits) return json({ error: 'portal_open', message: waits }, 409, cors);
  // sales item 469: money that still runs is settled first, as before deleting a deal. A read that fails deletes nobody
  const named = one(await svc(`clients?id=eq.${clientId}&select=name&limit=1`).catch(() => null));
  const running = await (await import('./sales.ts')).customerMoneyRunning(site.id, clientId, clean(named?.name, 200));
  if (running) return json({ error: 'money_running', message: running }, 409, cors);
  const [ws, before] = await Promise.all([
    siteOfClient(clientId),
    openDeletion(site.id, clientId).catch(() => null),   // unread: the clash below still says where they are
  ]);
  if (ws && !choice) return json({ error: 'bad_request', message: 'Say what happens to their website: trash or keep.' }, 400, cors);
  // the website to the Trash: only one this studio looks after, and only by someone who manages clients
  let am: AgencyMember | null = null;
  if (ws && choice === 'trash') {
    am = await studioMember(principal, { stopOnFail: true });   // sales item 473: a list that couldn't be read isn't "not on it"
    if (!am || !mustRows(await svc(`presence_agency_clients?site_id=eq.${ws.id}&agency_id=eq.${am.agency_id}&status=eq.active&select=site_id&limit=1`), 'your Sites list').length) return json({ error: 'not_on_sites', message: 'Their website isn’t on your Sites list, so it can’t go to your Trash. Choose to keep it.' }, 409, cors);
    if (!can(am.role, 'manage_clients')) return json({ error: 'forbidden', message: 'Only someone who looks after your clients’ sites can move one to the Trash. Choose to keep it.' }, 403, cors);
  }
  // builder item 868: on Customers and in Recently deleted at once (tied to the studio again before that brought them back
  // whole). What was deleted before comes back first, so this one press deletes all of them and one Restore brings all back
  if (before && deletedInPart(before, links.map((l) => String(l.id)))) {
    if ((await bringBack(before, site.id)).state === 'failed') return json({ error: 'write_failed', message: 'We couldn’t delete them just now. Nothing changed. Please try again.' }, 502, cors);
    links = await studioLinks(site.id, clientId);
  }
  // sales item 346: the people and projects it sets aside are read for real; a read that failed
  // answered "deleted" and left them on Contacts while Recently deleted said they'd gone
  const [client, people] = await Promise.all([
    svc(`clients?id=eq.${clientId}&select=id,name&limit=1`).then(one),
    svc(`presence_contacts?site_id=eq.${site.id}&client_id=eq.${clientId}&deleted_at=is.null&select=id,name,email&limit=50`).then((r) => mustRows(r, 'their people')),
  ]);
  const projectIds = [...new Set(links.map((l) => String(l.project_id)))];
  const liveProjects = projectIds.length ? mustRows(await svc(`presence_projects?id=in.(${projectIds.join(',')})&site_id=eq.${site.id}&deleted_at=is.null&select=id`), 'their projects').map((p) => String(p.id)) : [];
  const at = nowIso();
  // the record first: it claims the deletion (one open per customer) and it is what Restore reads
  const name = clean(client?.name, 200) || clean(people[0]?.name, 200) || 'Customer';
  const recId = crypto.randomUUID();   // ours, so it can be taken back when the answer to the save is lost (sales item 473)
  const rec = await svc('presence_deleted_customers', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
    id: recId, studio_site_id: site.id, client_id: clientId, name, email: clean(people[0]?.email, 200),
    site_id: ws?.id || null, site_to_trash: !!(ws && choice === 'trash'),
    ended_links: links.map((l) => l.id), deleted_projects: liveProjects, deleted_contacts: people.map((p) => String(p.id)),
    deleted_by: clean(principal.email, 200), deleted_at: at,
  }) }).catch(() => null);
  // builder item 868: the clash first, by its own code: the error for "already there" names the table's index, and that read as "that table isn't there"
  if (rec && !rec.ok && (rec.status === 409 || isUniqueViolation(rec))) return json({ error: 'already_deleted', message: 'They’re already in Recently deleted.' }, 409, cors);
  if (rec && tableMissing(rec)) return json({ error: 'unavailable', message: 'Deleting customers needs one database step first.' }, 503, cors);
  const partly = 'We couldn’t finish deleting them just now, and part of it is done. If they’re still on Customers, press Delete customer again in a few minutes. If not, Recently deleted brings them back.';
  const forget = async () => !!(await svc(`presence_deleted_customers?id=eq.${recId}`, { method: 'DELETE' }).catch(() => null))?.ok;
  const nothing = 'We couldn’t delete them just now. Nothing changed. Please try again.';
  if (!rec?.ok || !one(rec)?.id) return json({ error: 'write_failed', message: (await forget()) ? nothing : partly }, 502, cors);   // saved or not: nothing else was done yet
  /** Put everything back and say so. builder item 868: the record goes only when everything is back, so nobody is on neither list.
   *  When that fails too, the record stays, and the same press finishes it later (deletedInPart). */
  const giveUp = async (status: number, error: string, message: string) => {
    const back = await putBack({ links: links.map((l) => l.id), projects: liveProjects, contacts: people.map((p) => String(p.id)) }, site.id).catch(() => null);
    return back?.ok && await forget() ? json({ error, message }, status, cors) : json({ error: 'write_failed', message: partly }, 502, cors);
  };
  const undone = () => giveUp(502, 'write_failed', nothing);
  // sales item 473: each of these can lose its answer, or the connection. Whatever isn't surely done puts everything back:
  // a step that threw left them on Customers and in Recently deleted at once
  const saved = async (path: string, body: Record<string, unknown>) => !!(await svc(path, { method: 'PATCH', body: JSON.stringify(body) }).catch(() => null))?.ok;
  if (!(await saved(`presence_service_links?id=in.(${links.map((l) => l.id).join(',')})&status=eq.active`, { status: 'ended' }))) return undone();
  // sales item 346: these two were "best effort" and Delete said deleted whatever they did
  const setAside = async (table: string, ids: string[]) => !ids.length || saved(`${table}?id=in.(${ids.join(',')})&site_id=eq.${site.id}&deleted_at=is.null`, { deleted_at: at });
  const [projectsOk, peopleOk] = await Promise.all([setAside('presence_projects', liveProjects), setAside('presence_contacts', people.map((p) => String(p.id)))]);
  if (!projectsOk || !peopleOk) return undone();
  // their website last: it goes offline and its owner is told, which nothing takes back. It went first, so a step that failed
  // after it left the website offline with the customer still there
  let siteOut: Record<string, unknown> | null = ws ? { site_id: ws.id, kept: choice !== 'trash' } : null;
  if (ws && choice === 'trash' && am) {
    const { trashClientSite, restoreClientSite } = await import('../agency/sites.ts');
    const own = { id: site.id }, mover = am;
    const moved = await trashClientSite(ws.id, mover, principal, own).catch(() => null);
    if (moved && !moved.ok) return giveUp(moved.status, moved.error, moved.message);
    if (!moved) {   // it stopped somewhere in between
      await restoreClientSite(ws.id, mover, principal, own).catch(() => null);
      return giveUp(502, 'write_failed', 'We couldn’t delete them just now, so they’re still your customer. Check on Sites that their website is still online.');
    }
    siteOut = { ...moved.data, kept: false };
  }
  return json({ data: { deleted: true, client_id: clientId, name, site: siteOut, days: CUSTOMER_KEEP_DAYS, restore_until: new Date(Date.parse(at) + CUSTOMER_KEEP_DAYS * DAY_MS).toISOString() } }, 200, cors);
}

/** POST /sales/customers/:id/restore: Recently deleted's Restore and the Undo right after.
 *  Their website comes back too when it went to the Trash with them and is still there (a full
 *  plan keeps it in the Trash and says so). */
export async function handleCustomerRestore(site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId)) return notYours(cors);
  const notThere = () => json({ error: 'not_found', message: 'That customer isn’t in Recently deleted. Refresh to see what’s there.' }, 404, cors);
  const rec = await openDeletion(site.id, clientId);
  if (!rec || !(Date.parse(rec.deleted_at) >= Date.now() - CUSTOMER_KEEP_DAYS * DAY_MS)) return notThere();
  const back = await bringBack(rec, site.id);   // builder item 868: the same steps as tying them to the studio again (lib/deleted_customer.ts)
  if (back.state === 'gone') return notThere();
  if (back.state === 'elsewhere') return json({ error: 'owned_elsewhere', message: 'They work with another studio on Studio OS now, so they can’t come back here.' }, 409, cors);
  if (back.state === 'failed') return json({ error: 'write_failed', message: 'We couldn’t bring them back just now. Please try again.' }, 502, cors);
  let siteOut: Record<string, unknown> | null = null;
  if (rec.site_to_trash && UUID_RE.test(String(rec.site_id || ''))) {
    const am = await studioMember(principal).catch(() => null);
    if (am && can(am.role, 'manage_clients')) {
      const { restoreClientSite } = await import('../agency/sites.ts');
      const moved = await restoreClientSite(String(rec.site_id), am, principal, { id: site.id });
      siteOut = moved.ok ? { site_id: rec.site_id, restored: true } : { site_id: rec.site_id, restored: false, message: moved.error === 'not_found' ? 'Their website isn’t in your Trash any more.' : moved.message };
    } else siteOut = { site_id: rec.site_id, restored: false, message: 'Their website is still in the Trash on Sites; someone who looks after your clients’ sites can restore it there.' };
  }
  return json({ data: { restored: true, client_id: clientId, name: String(rec.name || 'Customer'), site: siteOut, people_left: back.people_left, people_note: peopleNote(back.people_left) } }, 200, cors);
}

/** Recently deleted's Customers: the last 30 days, newest first. Null when it can't be read. */
export async function deletedCustomers(studioSiteId: string): Promise<any[] | null> {
  const since = new Date(Date.now() - CUSTOMER_KEEP_DAYS * DAY_MS).toISOString();
  const q = await svc(`presence_deleted_customers?studio_site_id=eq.${studioSiteId}&restored_at=is.null&closed_at=is.null&deleted_at=gte.${encodeURIComponent(since)}&select=client_id,name,email,site_id,site_to_trash,deleted_at,deleted_contacts&order=deleted_at.desc&limit=200`).catch(() => null);
  if (!q || !q.ok) return tableMissing(q || {}) ? [] : null;   // before 0245 there's nothing to list
  // sales item 286: the people deleted with them, so Recently deleted shows one row for the one delete
  return rows(q).map((r) => ({ id: String(r.client_id), name: String(r.name || 'Customer'), email: String(r.email || ''), site_went: !!(r.site_to_trash && r.site_id), site_kept: !!(r.site_id && !r.site_to_trash), deleted_at: r.deleted_at,
    person_ids: (Array.isArray(r.deleted_contacts) ? r.deleted_contacts : []).map((x: unknown) => String(x)).filter((x: string) => UUID_RE.test(x)) }));
}

/** Builder item 868: does this email, or this phone when there is no email, belong to a customer in Recently
 *  deleted? Then POST /sales/customers makes and changes nothing, and answers 409 with who they are: a row of
 *  the Customers list import is left out and counted, and Add a customer asks, where Restore brings them back
 *  whole. A sign-in of theirs is one customer for good; somebody never invited can be saved as new (`anyway`).
 *  Null when they aren't there, or when a contact with that email or phone is live, since it's that one's now.
 *  A phone alone is shared by a couple or an office (sales item 383), so the name decides: the person by it, or else whoever
 *  may well be them, as the contacts ask of two alike (a letter apart, another alphabet, the business's name). */
export async function inRecentlyDeleted(studioSiteId: string, o: { email: string; phone: string; name: string; business: string; anyway: boolean }, cors: Record<string, string>): Promise<Response | null> {
  const list = await deletedCustomers(studioSiteId);
  if (!list) throw new ReadFailed('Recently deleted');   // never read as "not there"
  if (!list.length) return null;
  const email = normEmail(o.email);
  const account = email ? await findClientByEmail(email) : null;
  let who = account ? list.find((d) => d.id === account.id) : undefined;
  if (who && await worksElsewhere(studioSiteId, who.id)) return null;   // asked, as anybody else's customer is
  if (!who && !account && !o.anyway) {
    const people = mustRows(await svc(`presence_contacts?site_id=eq.${studioSiteId}&${email ? emailMatch(email) : `phone=eq.${encodeURIComponent(o.phone)}`}&select=id,name,deleted_at&limit=100`), 'their contact');
    const deletedOf = (ps: any[]) => list.find((d) => ps.some((p) => d.person_ids.includes(String(p.id))));
    const them = people.filter((p) => email || !String(p.name || '').trim() || sameName(p.name, o.name)), phone = '1';   // the phone is the same already: it was asked for
    if (them.every((p) => p.deleted_at)) who = deletedOf(them) || deletedOf(people.filter((p) => p.deleted_at
      && (isPossibleDuplicate({ name: p.name, phone }, { name: o.name, phone }).match || [o.name, o.business].some((n) => n && sameName(deletedOf([p])?.name, n)))));
  }
  if (!who) return null;
  return json({ error: 'recently_deleted', message: `${who.name} is in Recently deleted. Restore them there, or use another ${email ? 'email' : 'phone number'}.`,
    customer: { client_id: who.id, name: who.name, deleted_at: who.deleted_at, website: who.site_went, can_add: !account } }, 409, cors);
}

/** The /sales/customers/:id routes. */
/** Sales item 375: POST /sales/customers/:id/people adds someone to a customer: a new contact tied to them, or
 *  someone already in the contacts who is no other customer's. Nobody is emailed, and it opens no portal.
 *  Sales item 453: `main` says whether they are the customer's main contact, whose name and phone stand on the record and
 *  who "Hi …," means (lib/own_person.ts); { contact_id, main: true } makes it somebody who is on them already, or on a job
 *  of theirs, who is put on them with it (sales item 533). A page that
 *  doesn't ask yet gets the form's own answer: yes while they have nobody. */
export async function handleCustomerPerson(req: Request, site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId) || !(await studioLinks(site.id, clientId)).length) return notYours(cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const by = principal.email || 'studio', unsaved = () => json({ error: 'write_failed', message: 'That didn’t save just now. Please try again.' }, 502, cors);
  if (b?.contact_id !== undefined) {
    const c = UUID_RE.test(String(b.contact_id)) && b.main === true
      ? mustRows<any>(await svc(`presence_contacts?id=eq.${b.contact_id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,name,client_id,phone&limit=1`), 'their person')[0] : null;
    const theirs = !!c && String(c.client_id || '') === clientId, onAJob = !!c && !theirs && !!(await ownPeople(site.id, [clientId])).of.get(clientId)?.people.some((p) => String(p.id) === String(c.id));
    if (onAJob) {
      const name = String(c.name || ''), put = await withAnother(site.id, clientId, c, false) || await putOnCustomer(site.id, clientId, { id: String(c.id), person: c, name, email: '', phone: '', find: () => Promise.resolve(c) });
      if ('error' in put) return json({ error: put.error, message: put.message }, put.status, cors);
    }
    if (!theirs && !onAJob) return json({ error: 'not_found', message: 'That person isn’t with this customer any more. Reload the page to see who is.' }, 404, cors);
    if (!(await noteIsMain(site.id, clientId, String(c.id), true, by))) return unsaved();
    return json({ data: { id: String(c.id), name: String(c.name || ''), added: false, main: true } }, 200, cors);
  }
  const asked = typeof b?.main === 'boolean', now = b?.main === true ? undefined : await ownPersonOf(site.id, clientId).catch(() => undefined);
  const main = asked ? b.main : now === null;
  if (!main && now === undefined) return unsaved();
  const found = await whoToAdd(site.id, clientId, b);   // refused here, nothing is kept
  if ('error' in found) return json({ error: found.error, message: found.message }, found.status, cors);
  // not their main contact: who it is now, and that this one isn't, is kept before they are added, so they never become it
  const beside = (id: string) => noteBeside(site.id, clientId, now?.id || '', id, by);
  if (!main && !(await beside(found.id))) return unsaved();
  const p = await putOnCustomer(site.id, clientId, found);
  if ('error' in p) return json({ error: p.error, message: p.message }, p.status, cors);
  if (!main && p.id !== found.id) await beside(p.id);   // somebody else saved the same address a moment before
  const { created, ...data } = p;
  const make = main && (asked || !p.already), kept = make && await noteIsMain(site.id, clientId, p.id, asked, by);
  return json({ data: { ...data, main: kept, ...(asked && make && !kept ? { message: `${p.name} is ${p.already ? 'one of their people' : 'added'}, but we couldn’t make them the main contact just now. Try again under More.` } : {}) } }, created ? 201 : 200, cors);
}
type AddedPerson = { id: string; name: string; added: boolean; already?: true; known?: true; created?: true };
type Refused = { status: number; error: string; message: string };
const no = (status: number, error: string, message: string): Refused => ({ status, error, message });
/** Who the form means: somebody in the contacts by that address, else a new person, with the id they will have. */
type ToAdd = { id: string; person: any; name: string; email: string; phone: string; find: () => Promise<any> };
/** Finds the person to put on the customer, and saves nothing. Never one who is with another of the studio's customers. */
async function whoToAdd(siteId: string, clientId: string, b: { name?: unknown; email?: unknown; phone?: unknown }): Promise<ToAdd | Refused> {
  const text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const name = text(b.name, 120), email = normEmail(text(b.email, 160)), phone = text(b.phone, 40);
  if (!name) return no(422, 'validation', 'Type their name.');
  if (email && !validEmail(email)) return no(422, 'validation', 'That email doesn’t look right.');
  const find = async () => (email ? mustRows<any>(await svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(email)}&deleted_at=is.null&select=id,name,client_id,phone&limit=1`), 'their contact')[0] || null : null);
  const person = await find();
  return person && await withAnother(siteId, clientId, person) || { id: person ? String(person.id) : crypto.randomUUID(), person, name, email, phone, find };
}
/** Refused: they are with another of the studio's customers. `typed`: an email was typed, so the answer says whose it is. */
const withAnother = async (siteId: string, clientId: string, person: any, typed = true): Promise<Refused | null> => (String(person.client_id || '') !== clientId && UUID_RE.test(String(person.client_id || '')) && (await studioLinks(siteId, String(person.client_id))).length
  ? no(409, 'other_customer', typed ? `That email belongs to ${String(person.name || 'somebody')}, who is with another of your customers.` : `${String(person.name || 'That person')} is with another of your customers.`) : null);
/** Puts the person found on the customer, made first when they are new. */
async function putOnCustomer(siteId: string, clientId: string, found: ToAdd): Promise<AddedPerson | Refused> {
  const { name, email, phone } = found, failed = no(502, 'write_failed', 'That didn’t save just now. Please try again.');
  let person = found.person;
  if (!person) {
    const company = await (await import('../lib/their_business.ts')).businessToPutDown(siteId, clientId, name);   // sales item 533: never a person's own name
    const ins = await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id: found.id, site_id: siteId, name, email, phone, company, notes: '', client_id: clientId }) });
    if (ins.ok && one(ins)) return { id: String(one(ins).id), name, added: true, created: true };
    person = isUniqueViolation(ins) ? await found.find() : null;   // saved by someone else a moment ago
    if (!person) return failed;
    const refused = await withAnother(siteId, clientId, person);
    if (refused) return refused;
  }
  const who = String(person.name || name);
  if (String(person.client_id || '') === clientId) return { id: String(person.id), name: who, added: false, already: true };
  const patch: Record<string, unknown> = { client_id: clientId };
  if (!String(person.name || '').trim()) patch.name = name;
  if (phone && !String(person.phone || '').trim()) patch.phone = phone;
  const up = await svc(`presence_contacts?id=eq.${person.id}&site_id=eq.${siteId}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!up.ok || !one(up)) return failed;
  return { id: String(person.id), name: who, added: true, known: true };
}
/** Both at once: finds or makes this person and puts them on the customer. */
const addCustomerPerson = async (siteId: string, clientId: string, b: { name?: unknown; email?: unknown; phone?: unknown }): Promise<AddedPerson | Refused> => {
  const found = await whoToAdd(siteId, clientId, b);
  return 'error' in found ? found : putOnCustomer(siteId, clientId, found);
};

/** Sales item 421: the studio says who gets the invoices after a site changed hands ({ payer, bills: 'new' | 'keep' }), or
 *  who left with the old owner ({ left: [person ids] }). lib/new_owner.ts has the questions and the rules. */
async function handleNewOwner(req: Request, site: SiteRow, principal: Principal, clientId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(clientId) || !(await studioLinks(site.id, clientId)).length) return notYours(cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const { answerNewOwner } = await import('../lib/new_owner.ts');
  const r = await answerNewOwner(site, clientId, b || {}, principal.email || '', (p) => addCustomerPerson(site.id, clientId, p));
  if ('error' in r) return json({ error: r.error, message: r.message }, r.status, cors);
  if (r.moved) {
    const { writeDealChanges } = await import('./sales_history.ts');
    for (const d of r.moved.deals) await writeDealChanges(site.id, d, principal, [{ change: 'person', from: r.moved.from, to: r.moved.to }]);
  }
  return json({ data: { message: r.message, new_owner: r.new_owner } }, 200, cors);
}

export async function handleCustomerRoute(req: Request, route: string, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response | null> {
  // sales item 262: End our work together, a list of its own (routes/customer_ending.ts)
  if (/^\/sales\/customers\/[0-9a-f-]{36}\/ending(?:\/[a-z]+)?$/.test(route)) return (await import('./customer_ending.ts')).handleCustomerEnding(req, route, method, site, principal, cors);
  const m = route.match(/^\/sales\/customers\/([0-9a-f-]{36})(?:\/(invite|delete|restore|website|people|owner))?$/);
  if (!m) return null;
  const [, id, what] = m;
  if (!what && method === 'GET') return handleCustomerRead(site, principal, id, cors);
  if (what === 'invite' && method === 'POST') return handleCustomerInvite(req, site, principal, id, cors);
  if (what === 'delete' && method === 'POST') return handleCustomerDelete(req, site, principal, id, cors);
  if (what === 'restore' && method === 'POST') return handleCustomerRestore(site, principal, id, cors);
  if (what === 'people' && method === 'POST') return handleCustomerPerson(req, site, principal, id, cors);
  if (what === 'owner' && method === 'POST') return handleNewOwner(req, site, principal, id, cors);
  if (what === 'website' && method === 'POST') return handleCustomerElsewhere(req, site, principal, id, cors);
  return json({ error: 'method_not_allowed' }, 405, cors);
}
