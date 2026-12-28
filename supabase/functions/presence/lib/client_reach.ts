// ── Who to email about a client's site: the client, and the studio that looks after it ──
// Builder list items 267 and 268 (full review of Nov 22, 2026).
//
// 268: a customer's email can sit in four places: the client row's own `email`, its
// `contact_email`, the sign-in contact it points at (contact_id), and, since Add a customer
// (Nov 16) saves the address on the linked person in the studio's contacts, that person.
// Four emails (domain reminders, site down and back up, domain changes, the monthly report)
// read the first place only, so a customer added the new way got none of them and the
// report card said "there's no email on their record". This is the ONE helper, used by all.
//
// 267: the studio's copy of those emails was addressed through the active service link
// only. A site made with "+ New site" has no link until its owner is invited, so the
// studio heard nothing about it. The studio is found through its list of sites too.
//
// Sales item 453: the linked person is the customer's main contact (lib/own_person.ts) when that one has an address, not
// whoever was put in Contacts first.
import { svc } from './db.ts';

const lower = (v: unknown) => String(v || '').trim().toLowerCase();
const rowsOf = <T,>(q: unknown): T[] => (q && (q as { ok?: boolean }).ok !== false && Array.isArray((q as { json?: unknown }).json) ? ((q as { json: T[] }).json) : []);

export interface ClientPlaces {
  client: { name?: string | null; email?: string | null; contact_email?: string | null; contact_id?: string | null } | null;
  contact: { name?: string | null; email?: string | null } | null;   // the sign-in contact the client row points at
  person: { name?: string | null; email?: string | null } | null;    // the linked person in the studio's contacts
  unread?: true;   // sales item 474: one of the places couldn't be read, so no address here is not "no email on their record"
}
/** Pure: the client's address and name from the four places, the client row's own first. */
export function pickClientEmail(p: ClientPlaces | null | undefined): { email: string | null; name: string | null } {
  if (!p || !p.client) return { email: null, name: null };
  const email = [p.client.email, p.client.contact_email, p.contact?.email, p.person?.email].map(lower).find(Boolean) || null;
  const name = String(p.client.name || p.contact?.name || p.person?.name || '').trim() || null;
  return { email, name };
}
/** Pure: every address the client can be reached at, lower-cased, once each. */
export function allClientEmails(p: ClientPlaces | null | undefined): string[] {
  if (!p || !p.client) return [];
  return [...new Set([p.client.email, p.client.contact_email, p.contact?.email, p.person?.email].map(lower).filter(Boolean))];
}

/** A question asked once more when nobody answered it. Null when nobody did then either. */
const ask = async (path: string): Promise<{ json?: unknown } | null> => {
  for (let go = 0; go < 2; go++) { const r = await svc(path).catch(() => null); if (r?.ok && Array.isArray(r.json)) return r; }
  return null;
};
type Linked = { name?: string | null; email?: string | null };
/** The linked person: their main contact, else the first of theirs with an address. Null when there is none, or it can't be told. */
export async function linkedPerson(clientId: string): Promise<Linked | null> { return (await readPerson(clientId)) ?? null; }
/** The same, and undefined when it can't be told (sales item 474). */
async function readPerson(clientId: string): Promise<Linked | null | undefined> {
  const q = await ask(`presence_contacts?client_id=eq.${encodeURIComponent(clientId)}&deleted_at=is.null&email=neq.&select=site_id,name,email&order=created_at.asc&limit=50`);
  if (!q) return undefined;
  const all = rowsOf<{ site_id: string } & Linked>(q);
  if (all.length < 2) return all[0] || null;
  try {
    const own = await (await import('./own_person.ts')).ownPersonOf(String(all[0].site_id), clientId);
    // one who is only on the job that made them is not among their people, or no longer is (their website was sold)
    return own && String(own.client_id || '') === clientId && lower(own.email) ? { name: own.name, email: own.email } : all[0];
  } catch { return undefined; }
}
/** The four places, read. Null client when there is no such record, and `unread` when nobody can say. */
export async function clientPlaces(clientId: string | null | undefined): Promise<ClientPlaces> {
  const id = String(clientId || '');
  if (!id) return { client: null, contact: null, person: null };
  const it = await ask(`clients?id=eq.${encodeURIComponent(id)}&select=name,email,contact_email,contact_id&limit=1`);
  const client = rowsOf<NonNullable<ClientPlaces['client']>>(it)[0] || null;
  if (!client) return { client: null, contact: null, person: null, ...(it ? {} : { unread: true as const }) };
  const [contact, person] = await Promise.all([
    client.contact_id ? ask(`contacts?id=eq.${encodeURIComponent(String(client.contact_id))}&select=name,email&limit=1`) : { json: [] },
    readPerson(id),
  ]);
  return { client, contact: rowsOf<NonNullable<ClientPlaces['contact']>>(contact)[0] || null, person: person || null, ...(contact && person !== undefined ? {} : { unread: true as const }) };
}
/** The client's address and name, from wherever their record keeps it. `unread` (sales item 474): none was found, and one of
 *  the places couldn't be read, so nobody can say that there is none. What waits for an address waits for the next round. */
export async function clientReach(clientId: string | null | undefined): Promise<{ email: string | null; name: string | null; unread?: true }> {
  const p = await clientPlaces(clientId), at = pickClientEmail(p);
  return p.unread && !at.email ? { ...at, unread: true } : at;
}

/** The studio site that looks after a client site: the active service link first, else
 *  (item 267) the studio whose list the site is on, through that studio's home. Builder 783b (item 788):
 *  the home on record, else the one site its first owner owns for sure (lib/studio_home.ts); it was the
 *  owner's oldest seat, which can be anyone's business they help at. Null when nobody looks after it, or
 *  it can't be told. Never throws. */
export async function studioSiteFor(siteId: string | null | undefined): Promise<string | null> {
  return (await studioOf(siteId)).site;
}
/** The same, and whether nobody could say (sales items 474, 475): what goes to a client in the studio's name waits then. */
export async function studioOf(siteId: string | null | undefined): Promise<{ site: string | null; unread: boolean }> {
  const id = String(siteId || '');
  if (!id) return { site: null, unread: false };
  try {
    const link = await ask(`presence_service_links?customer_site_id=eq.${id}&status=eq.active&select=agency_site_id&order=created_at.desc&limit=1`);
    const linked = rowsOf<{ agency_site_id?: string }>(link)[0]?.agency_site_id;
    if (linked) return { site: String(linked), unread: false };
    const list = await ask(`presence_agency_clients?site_id=eq.${id}&status=eq.active&select=agency_id&limit=1`);
    const listed = rowsOf<{ agency_id?: string }>(list)[0];
    if (!listed?.agency_id) return { site: null, unread: !link || !list };
    const { studioOwnSite } = await import('./studio_home.ts');
    const own = await studioOwnSite(String(listed.agency_id));
    const site = own.ok && own.certain && own.site && own.site.id !== id ? own.site.id : null;
    return { site, unread: !site && (!link || !own.ok) };
  } catch { return { site: null, unread: true }; }
}
