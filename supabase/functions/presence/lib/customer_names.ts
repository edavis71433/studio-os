// ── A customer's two names (sales review item 22, second half, Nov 2026) ─────
// A customer is a business AND a person. The live review found "Larkspur
// Kitchen" on the deal and "Jordan Ellis" on the customer — the two never met,
// because a customer converted from a deal is stored under the contact's name.
// No new column: the business name already lives on the customer's own site
// (presence_identity.business_name) or on their contact (company), and the
// person on that contact (name). customerNames decides what to show. Pure.
import { ownPeople, whoseAddress, rowsOrThrow } from './own_person.ts';
import type { ReadRows } from './own_person.ts';

export interface CustomerNameParts {
  clientName?: unknown;        // clients.name — sometimes the business, sometimes the person
  siteBusinessName?: unknown;  // presence_identity.business_name on their own site
  contactName?: unknown;       // the linked contact's name (the person)
  contactCompany?: unknown;    // the linked contact's company
}
const t = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
/** What closing their account leaves for a name (commerce/deletion.ts). Nobody is called that: it shows only when nothing else is known. */
export const CLOSED_NAME = 'Deleted account';

/** name: what the lists lead with (the business first); business_name and
 *  person_name as known ('' when not). The person is never the same words as
 *  the business. */
export function customerNames(p: CustomerNameParts): { name: string; business_name: string; person_name: string } {
  const kept = t(p.clientName), client = kept === CLOSED_NAME ? '' : kept, cname = t(p.contactName), company = t(p.contactCompany);
  // Second walk (Nov 8, item 49): converting a deal set up the customer's site
  // under the PERSON's name, so on the live account the site's "business name"
  // is just the contact's name again — a copy, not a business. (Matching the
  // customer's own name proves nothing: "Fennel Street Designs" is both.)
  let site = t(p.siteBusinessName);
  if (site && cname && cname.toLowerCase() === site.toLowerCase()) site = '';
  const business = site || company;
  let person = cname || (business && client && client.toLowerCase() !== business.toLowerCase() ? client : '');
  if (person && business && person.toLowerCase() === business.toLowerCase()) person = '';
  const name = business || client || person || kept || 'Customer';
  if (person && person.toLowerCase() === name.toLowerCase()) person = '';   // never the same words twice
  return { name, business_name: business, person_name: person };
}

/** The first name to greet a customer by in their portal (builder list item 179):
 *  the person on their record, else the record's own name when no business name
 *  has taken its place (a deal converts under the contact's name). '' when only a
 *  business is known, or when the name is an initial or an address. Pure. */
export function greetingName(n: { name?: unknown; business_name?: unknown; person_name?: unknown; sold?: boolean } | null | undefined): string {
  const person = t(n?.person_name) || (!t(n?.business_name) && !n?.sold && t(n?.name) !== 'Customer' ? t(n?.name) : '');
  const first = person.split(' ')[0].replace(/[.,;:!?]+$/, '');
  if (first.length < 2 || /[\d@]/.test(first)) return '';
  return first === first.toLowerCase() ? first.charAt(0).toUpperCase() + first.slice(1) : first;
}

// ── Reading the parts (item 49) ───────────────────────────────────────────────
// The second walk found PR 151 showed nothing new live: the contact behind a
// customer is tied to them through the WON DEAL (presence_deals.contact_id with
// converted_client_id = the customer), not through presence_contacts.client_id.
// This reads both, plus each customer's own site name, for a set of customers.
// Which of several people is theirs is lib/own_person.ts's to say (sales item 453): the
// person's name, phone and company here are always that one's, never the newest one's.
// `read` is for a test's own answers. Leave it out: the app's reader throws when it can't read, and then the plain
// names stand and nobody is named. One that answers "no rows" instead would put the wrong person here.
export interface NameSeed {
  clientId: string; clientName?: unknown; customerSiteId?: string | null;
  contactId?: string | null;   // the person this page is about, whoever the customer's own is
  to?: string | null;          // the address an email goes to: the person whose it is, when they are one of theirs
}
/** `sold`: the name they were saved with isn't who they are now. `email` is their main contact's; not there when it couldn't be read. */
export interface NamedCustomer { name: string; business_name: string; person_name: string; contact_id: string; phone: string; email?: string; sold?: boolean }
/** Sales item 616: a customer's email: their record's, else their main contact's. Somebody made with Start building or Add a customer
 *  has it on their contact alone until they are invited, and the list and the files said they had none. A closed account's is a
 *  stand-in, and nobody reads it. Pure. */
export const customerEmail = (c: { status?: unknown; email?: unknown; contact_email?: unknown } | null | undefined, person: unknown): string =>
  c?.status === 'deleted' ? '' : t(c?.email) || t(c?.contact_email) || t(person);
const idsOk = (xs: string[]) => xs.filter((x) => /^[0-9a-f-]{36}$/i.test(x));

/** Which of these customers' websites changed hands. A customer is saved under a name once, and that is often a person's: after
 *  a sale it is the old owner's, and stands beside the new one's address. Throws when it couldn't be read. */
export async function handedOver(clientIds: string[], read: ReadRows = rowsOrThrow): Promise<Set<string>> {
  const ids = idsOk([...new Set(clientIds)]), parts: Promise<any[]>[] = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(read(`presence_site_transfers?client_id=in.(${ids.slice(i, i + 100).join(',')})&status=eq.done&select=client_id&limit=1000`));
  return new Set((await Promise.all(parts)).flat().map((x) => String(x.client_id)));
}
export async function loadCustomerNames(agencySiteId: string, seeds: NameSeed[], read: ReadRows = rowsOrThrow): Promise<Record<string, NamedCustomer>> {
  const siteIds = idsOk([...new Set(seeds.map((s) => String(s.customerSiteId || '')))]);
  const [idents, who, moved] = await Promise.all([
    siteIds.length ? read(`presence_identity?site_id=in.(${siteIds.join(',')})&select=site_id,business_name`).then((r) => (Array.isArray(r) ? r : [])).catch(() => [] as any[]) : Promise.resolve([] as any[]),
    ownPeople(agencySiteId, seeds.map((s) => s.clientId), read, seeds.map((s) => s.contactId || '')).catch(() => null),
    handedOver(seeds.filter((s) => t(s.clientName)).map((s) => String(s.clientId || '')), read).catch(() => null),
  ]);
  const bizBySite: Record<string, string> = {}; for (const i of idents) bizBySite[String(i.site_id)] = String(i.business_name || '');
  const out: Record<string, NamedCustomer> = {};
  for (const s of seeds) {
    const cid = String(s.clientId || '');
    if (!cid) continue;
    const theirs = who?.of.get(cid), own = theirs?.own || null;
    const nm = customerNames({ clientName: s.clientName, siteBusinessName: s.customerSiteId ? bizBySite[String(s.customerSiteId)] : '', contactName: own?.name, contactCompany: own?.company });
    // nobody of theirs is known: the name they were saved with is a person's only while it can be told that it is still theirs
    const sold = !own && (!theirs || !moved || moved.has(cid));
    if (sold) nm.person_name = '';
    // the person a page is about, or an email goes to: their name and phone beside the customer's own name
    // (whose address it is couldn't be read: nobody is named, or the "Hi" would be the main contact's to somebody else)
    const page = s.contactId ? who?.byId.get(String(s.contactId)) : undefined, whose = !page && s.to && theirs ? await whoseAddress(agencySiteId, theirs.people, s.to, read).catch(() => undefined) : null;
    const about = page || (whose === undefined ? null : whose || own);
    if (about !== own) nm.person_name = !about || [nm.name, nm.business_name].some((x) => x.toLowerCase() === t(about.name).toLowerCase()) ? '' : t(about.name);
    out[cid] = { ...nm, contact_id: about ? String(about.id) : '', phone: t(about?.phone), ...(who ? { email: t(own?.email) } : {}), ...(sold ? { sold } : {}) };
  }
  return out;
}

/** The first name for "Hi …," in an email to a customer (builder item 972): the person on their record, as the record's own
 *  emails greet (routes/record_email.ts), never the first word of the business ("Hi Oak," to Oak Street Bakery). '' when
 *  only the business is known, no studio is, or the names can't be read: the email says Hello then. */
export async function personToGreet(studioSiteId: string | null | undefined, seed: NameSeed, read: ReadRows = rowsOrThrow): Promise<string> {
  if (!studioSiteId || !seed.clientId) return '';
  const known = (await loadCustomerNames(studioSiteId, [seed], read).catch(() => ({} as Record<string, NamedCustomer>)))[seed.clientId];
  return known?.person_name ? greetingName({ person_name: known.person_name }) : '';
}

// ── One name per customer site, for any page that names one (sales item 285) ──
// Home, Customers, Notifications and the Client portal page named a customer by the rule
// above (the business first); Changes and Monthly reports read the site's own business name,
// or the stored client name, so the same customer had two names ("msp" and "f"; "Dana
// Reyes" and "Juniper Kitchen + Wine Bar"). This gives each customer site the same name the
// rest show: which studio the site belongs to (its service link), the client's stored name, then
// loadCustomerNames on that studio. Best-effort: a site it can't name is left out, and the caller
// keeps its own name for it (a studio's own site has no link, so it keeps its business name).
export async function customerNamesBySite(siteIds: string[], read: ReadRows = rowsOrThrow): Promise<Record<string, string>> {
  const safe = (path: string) => read(path).then((r) => (Array.isArray(r) ? r : [])).catch(() => [] as any[]);
  const ids = idsOk([...new Set(siteIds.map((x) => String(x || '')))]);
  if (!ids.length) return {};
  const links = (await safe(`presence_service_links?customer_site_id=in.(${ids.join(',')})&status=eq.active&select=agency_site_id,customer_site_id,customer_client_id&limit=1000`))
    .filter((l) => l && l.agency_site_id && l.customer_site_id && l.customer_client_id);
  const clientIds = idsOk([...new Set(links.map((l) => String(l.customer_client_id)))]);
  const clients = clientIds.length ? await safe(`clients?id=in.(${clientIds.join(',')})&select=id,name&limit=1000`) : [];
  const nameByClient: Record<string, unknown> = {}; for (const c of clients) nameByClient[String(c.id)] = c.name;
  const byStudio = new Map<string, any[]>();
  for (const l of links) byStudio.set(String(l.agency_site_id), [...(byStudio.get(String(l.agency_site_id)) || []), l]);
  const studios = [...byStudio];
  const named = await Promise.all(studios.map(([studioSite, ls]) => loadCustomerNames(studioSite,
    ls.map((l) => ({ clientId: String(l.customer_client_id), clientName: nameByClient[String(l.customer_client_id)], customerSiteId: String(l.customer_site_id) })), read)
    .catch(() => ({} as Record<string, NamedCustomer>))));
  const out: Record<string, string> = {};
  studios.forEach(([, ls], i) => { for (const l of ls) { const n = named[i][String(l.customer_client_id)]; if (n && n.name && !out[String(l.customer_site_id)]) out[String(l.customer_site_id)] = n.name; } });
  return out;
}
