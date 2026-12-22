// ── A customer's two names (sales review item 22, second half, Nov 2026) ─────
// A customer is a business AND a person. The live review found "Larkspur
// Kitchen" on the deal and "Jordan Ellis" on the customer — the two never met,
// because a customer converted from a deal is stored under the contact's name.
// No new column: the business name already lives on the customer's own site
// (presence_identity.business_name) or on their contact (company), and the
// person on that contact (name). This decides what to show. Pure.

export interface CustomerNameParts {
  clientName?: unknown;        // clients.name — sometimes the business, sometimes the person
  siteBusinessName?: unknown;  // presence_identity.business_name on their own site
  contactName?: unknown;       // the linked contact's name (the person)
  contactCompany?: unknown;    // the linked contact's company
}
const t = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);

/** name: what the lists lead with (the business first); business_name and
 *  person_name as known ('' when not). The person is never the same words as
 *  the business. */
export function customerNames(p: CustomerNameParts): { name: string; business_name: string; person_name: string } {
  const client = t(p.clientName), cname = t(p.contactName), company = t(p.contactCompany);
  // Second walk (Nov 8, item 49): converting a deal set up the customer's site
  // under the PERSON's name, so on the live account the site's "business name"
  // is just the contact's name again — a copy, not a business. (Matching the
  // customer's own name proves nothing: "Fennel Street Designs" is both.)
  let site = t(p.siteBusinessName);
  if (site && cname && cname.toLowerCase() === site.toLowerCase()) site = '';
  const business = site || company;
  let person = cname || (business && client && client.toLowerCase() !== business.toLowerCase() ? client : '');
  if (person && business && person.toLowerCase() === business.toLowerCase()) person = '';
  const name = business || client || person || 'Customer';
  if (person && person.toLowerCase() === name.toLowerCase()) person = '';   // never the same words twice
  return { name, business_name: business, person_name: person };
}

/** The first name to greet a customer by in their portal (builder list item 179):
 *  the person on their record, else the record's own name when no business name
 *  has taken its place (a deal converts under the contact's name). '' when only a
 *  business is known, or when the name is an initial or an address. Pure. */
export function greetingName(n: { name?: unknown; business_name?: unknown; person_name?: unknown } | null | undefined): string {
  const person = t(n?.person_name) || (!t(n?.business_name) && t(n?.name) !== 'Customer' ? t(n?.name) : '');
  const first = person.split(' ')[0].replace(/[.,;:!?]+$/, '');
  if (first.length < 2 || /[\d@]/.test(first)) return '';
  return first === first.toLowerCase() ? first.charAt(0).toUpperCase() + first.slice(1) : first;
}

// ── Reading the parts (item 49) ───────────────────────────────────────────────
// The second walk found PR 151 showed nothing new live: the contact behind a
// customer is tied to them through the WON DEAL (presence_deals.contact_id with
// converted_client_id = the customer), not through presence_contacts.client_id.
// This reads both, plus each customer's own site name, for a set of customers.
// `read` returns the rows of one PostgREST path (svc in production, a fake in
// tests). Every read is best-effort: a failed one leaves the plain names.
export interface NameSeed { clientId: string; clientName?: unknown; customerSiteId?: string | null; contactId?: string | null }
export interface NamedCustomer { name: string; business_name: string; person_name: string; contact_id: string; phone: string }
const idsOk = (xs: string[]) => xs.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
export async function loadCustomerNames(agencySiteId: string, seeds: NameSeed[], read: (path: string) => Promise<any[]>): Promise<Record<string, NamedCustomer>> {
  const safe = (path: string) => read(path).then((r) => (Array.isArray(r) ? r : [])).catch(() => [] as any[]);
  const clientIds = idsOk([...new Set(seeds.map((s) => String(s.clientId || '')))]);
  const siteIds = idsOk([...new Set(seeds.map((s) => String(s.customerSiteId || '')))]);
  const [idents, deals, byClient] = await Promise.all([
    siteIds.length ? safe(`presence_identity?site_id=in.(${siteIds.join(',')})&select=site_id,business_name`) : Promise.resolve([]),
    clientIds.length ? safe(`presence_deals?site_id=eq.${agencySiteId}&converted_client_id=in.(${clientIds.join(',')})&deleted_at=is.null&select=converted_client_id,contact_id,updated_at&order=updated_at.desc&limit=500`) : Promise.resolve([]),
    clientIds.length ? safe(`presence_contacts?site_id=eq.${agencySiteId}&client_id=in.(${clientIds.join(',')})&deleted_at=is.null&select=id,client_id,name,company,phone,updated_at&order=updated_at.desc&limit=500`) : Promise.resolve([]),
  ]);
  const bizBySite: Record<string, string> = {}; for (const i of idents) bizBySite[String(i.site_id)] = String(i.business_name || '');
  const dealContact: Record<string, string> = {};
  for (const d of deals) { const k = String(d.converted_client_id || ''); if (k && d.contact_id && !dealContact[k]) dealContact[k] = String(d.contact_id); }
  const contactById: Record<string, any> = {}; const contactByClient: Record<string, any> = {};
  for (const c of byClient) { contactById[String(c.id)] = c; const k = String(c.client_id || ''); if (k && !contactByClient[k]) contactByClient[k] = c; }
  const wanted = idsOk([...new Set(seeds.map((s) => String(s.contactId || dealContact[String(s.clientId)] || '')))].filter((id) => id && !contactById[id]));
  if (wanted.length) for (const c of await safe(`presence_contacts?site_id=eq.${agencySiteId}&id=in.(${wanted.join(',')})&deleted_at=is.null&select=id,client_id,name,company,phone`)) contactById[String(c.id)] = c;
  const out: Record<string, NamedCustomer> = {};
  for (const s of seeds) {
    const cid = String(s.clientId || '');
    if (!cid) continue;
    // the record's own contact first, then the won deal's, then one stamped with this customer;
    // a candidate that names the business wins over one that doesn't
    const cands = [s.contactId ? contactById[String(s.contactId)] : null, contactById[dealContact[cid] || ''], contactByClient[cid]].filter(Boolean);
    const ct = cands.find((c) => t(c.company)) || cands[0] || null;
    const nm = customerNames({ clientName: s.clientName, siteBusinessName: s.customerSiteId ? bizBySite[String(s.customerSiteId)] : '', contactName: ct?.name, contactCompany: ct?.company });
    out[cid] = { ...nm, contact_id: ct ? String(ct.id || '') : '', phone: ct ? t(ct.phone) : '' };
  }
  return out;
}

/** The first name for "Hi …," in an email to a customer (builder item 972): the person on their record, as the record's own
 *  emails greet (routes/record_email.ts), never the first word of the business ("Hi Oak," to Oak Street Bakery). '' when
 *  only the business is known, no studio is, or the names can't be read: the email says Hello then. */
export async function personToGreet(studioSiteId: string | null | undefined, seed: NameSeed, read: (path: string) => Promise<any[]>): Promise<string> {
  if (!studioSiteId || !seed.clientId) return '';
  const known = (await loadCustomerNames(studioSiteId, [seed], read).catch(() => ({} as Record<string, NamedCustomer>)))[seed.clientId];
  return known?.person_name ? greetingName({ person_name: known.person_name }) : '';
}

// ── One name per customer site, for any page that names one (sales item 285) ──
// Home, Customers, Notifications and the Client portal page named a customer by the rule
// above (the business first); Changes and Monthly reports read the site's own business name,
// or the stored client name, so the same customer had two names ("msp" and "f"; "Claud
// Beltran" and "Bacchus Kitchen + Wine Bar"). This gives each customer site the same name the
// rest show: which studio the site belongs to (its service link), the client's stored name, then
// loadCustomerNames on that studio. Best-effort: a site it can't name is left out, and the caller
// keeps its own name for it (a studio's own site has no link, so it keeps its business name).
export async function customerNamesBySite(siteIds: string[], read: (path: string) => Promise<any[]>): Promise<Record<string, string>> {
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
