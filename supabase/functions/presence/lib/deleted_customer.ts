// ── A deleted customer, and bringing them back whole (builder items 241 and 868) ──────
// Delete customer (routes/customers.ts) ends the studio's links to a customer, sets their projects
// and people aside, and writes down what it took in presence_deleted_customers: one open row for a
// customer, which Recently deleted lists for 30 days and Restore puts back.
//
// Builder item 868 (seen live, Dec 21 2026): tying one of them to the studio again some other way
// left that row open. Their website had been restored on its own from the Sites Trash, and Link to
// a customer on the Client portal page made them a second, empty project: they were on Customers
// and in Recently deleted at once, their contact still deleted, and Delete customer refused. Now
// every such way brings them back first, whole, exactly as Restore does (bringBackDeleted), so a
// customer is on Customers or in Recently deleted and never in both. Two ways only ask: Add a
// customer, and the Customers list import, which leaves them where they are (routes/customers.ts
// inRecentlyDeleted): an old spreadsheet must not undo a deletion.
import { isUniqueViolation } from './contact_email.ts';
import { mustRows, ReadFailed, svc } from './db.ts';
import { linkCustomerSite } from './service_bridge.ts';
import { tableMissing } from './table_missing.ts';
import { UUID_RE } from './uuid.ts';

/** An open row of presence_deleted_customers: what one Delete took, and when. */
export type DeletedCustomer = { id: string; client_id: string; name: string; site_id: string | null; site_to_trash: boolean; ended_links: string[]; deleted_projects: string[]; deleted_contacts: string[]; deleted_at: string };
const ids = (a: unknown): string[] => (Array.isArray(a) ? a : []).map((x) => String(x)).filter((x) => UUID_RE.test(x));
const patch = async (path: string, body: Record<string, unknown>) => !!(await svc(path, { method: 'PATCH', body: JSON.stringify(body) }).catch(() => null))?.ok;

/** The customer's open deletion on this studio, or null when they aren't in Recently deleted. A read
 *  that failed throws (ReadFailed): it is never "not there". */
export async function openDeletion(studioSiteId: string, clientId: string): Promise<DeletedCustomer | null> {
  if (!UUID_RE.test(String(studioSiteId)) || !UUID_RE.test(String(clientId))) return null;
  const q = await svc(`presence_deleted_customers?studio_site_id=eq.${studioSiteId}&client_id=eq.${clientId}&restored_at=is.null&closed_at=is.null&select=*&limit=1`);
  if (tableMissing(q)) return null;   // before migration 0245 nobody can be deleted
  return mustRows<DeletedCustomer>(q, 'whether they are in Recently deleted')[0] || null;
}

/** Pure: is this customer on Customers with a deletion still open? Either a live link that the deletion
 *  never ended (tied to the studio again since), or a Delete that stopped part way (two minutes on, its
 *  links still live). Two presses of Delete at the same moment are neither. */
export function deletedInPart(rec: { ended_links?: unknown; deleted_at?: string }, liveLinks: string[], now = Date.now()): boolean {
  if (!liveLinks.length) return false;
  const took = new Set(ids(rec.ended_links));
  return liveLinks.some((l) => !took.has(l)) || !(now - Date.parse(String(rec.deleted_at || '')) < 120_000);
}

/** Does this customer work with another studio now? One studio looks after a customer (presence_customer_agency,
 *  migration 0080). Throws when it can't be read. */
export async function worksElsewhere(studioSiteId: string, clientId: string): Promise<boolean> {
  const held = mustRows<{ agency_site_id: string }>(await svc(`presence_customer_agency?customer_client_id=eq.${clientId}&select=agency_site_id&limit=1`), 'whose customer they are')[0];
  return !!held && String(held.agency_site_id) !== studioSiteId;
}

/** Put back people, projects and links (Restore, or a Delete that couldn't finish). The links last: a customer is
 *  on Customers by them, so nobody is there before the rest of them is back. A step that fails stops there, and
 *  every step can be done again. A person whose email somebody in Contacts has now stays deleted, and is counted. */
export async function putBack(w: { links: unknown; projects: unknown; contacts: unknown }, studioSiteId: string): Promise<{ ok: boolean; people_left: number }> {
  const L = ids(w.links), P = ids(w.projects), no = { ok: false, people_left: 0 };
  let left = 0;
  for (const c of ids(w.contacts)) {
    const r = await svc(`presence_contacts?id=eq.${c}&site_id=eq.${studioSiteId}&deleted_at=not.is.null`, { method: 'PATCH', body: JSON.stringify({ deleted_at: null }) }).catch(() => null);
    if (r?.ok) continue;
    if (!r || !(r.status === 409 || isUniqueViolation(r))) return no;
    left++;
  }
  if (P.length && !(await patch(`presence_projects?id=in.(${P.join(',')})&site_id=eq.${studioSiteId}`, { deleted_at: null }))) return no;
  if (L.length && !(await patch(`presence_service_links?id=in.(${L.join(',')})&agency_site_id=eq.${studioSiteId}`, { status: 'active' }))) return no;
  return { ok: true, people_left: left };
}

/** Bring back what one deletion took. They leave Recently deleted last, once everything is back: a step that
 *  fails, or a database that goes away half-way, leaves them there, and pressing again finishes it. (They left
 *  it first, and the same outage left them in neither list, their project lost.) Doing a step twice changes
 *  nothing, so two presses at once both end with them back.
 *  'failed': they are still in Recently deleted. 'gone': their 30 days ended at the same moment. 'elsewhere':
 *  they work with another studio now, which their link to this one must not come back beside. */
export async function bringBack(rec: DeletedCustomer, studioSiteId: string): Promise<{ state: 'back' | 'gone' | 'failed' | 'elsewhere'; people_left: number }> {
  const none = (state: 'gone' | 'failed' | 'elsewhere') => ({ state, people_left: 0 });
  const gone = await worksElsewhere(studioSiteId, rec.client_id).catch(() => null);
  if (gone !== false) return none(gone ? 'elsewhere' : 'failed');
  const back = await putBack({ links: rec.ended_links, projects: rec.deleted_projects, contacts: rec.deleted_contacts }, studioSiteId);
  if (!back.ok) return none('failed');
  const done = await svc(`presence_deleted_customers?id=eq.${rec.id}&restored_at=is.null&closed_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ restored_at: new Date().toISOString() }) }).catch(() => null);
  if (!done?.ok || !Array.isArray(done.json)) return none('failed');
  if (!done.json.length) {   // already out of Recently deleted: another press brought them back, or the 30 days ended
    const r = await svc(`presence_deleted_customers?id=eq.${rec.id}&select=restored_at&limit=1`).catch(() => null);
    if (!(Array.isArray(r?.json) && r?.json[0]?.restored_at)) return none('gone');
  }
  return { state: 'back', people_left: back.people_left };
}

/** Pure: the sentence about the people who couldn't come back (putBack), the same wherever it is said. */
export const peopleNote = (n: number) => (!n ? '' : `${n === 1 ? 'One of their people is' : `${n} of their people are`} still in Recently deleted, because somebody else in Contacts has ${n === 1 ? 'that email' : 'their email'} now.`);

/** Who came back, by the name they were deleted under, and who couldn't (peopleNote). */
export type BroughtBack = { name: string; people_left: number; people_note: string };

/** Before a customer is tied to the studio again: someone in Recently deleted comes back whole, with the
 *  project, link and people they had, and their website filled in where the link had none. Null when they
 *  weren't there. Throws when that can't be read or done, so the caller stops before it makes anything. */
export async function bringBackDeleted(studioSiteId: string, clientId: string, siteId: string | null = null): Promise<BroughtBack | null> {
  const rec = await openDeletion(studioSiteId, clientId);
  if (!rec) return null;
  // links still live: somebody half-way comes back too, but a Delete that is running right now is left to finish
  const live = mustRows<{ id: string }>(await svc(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&status=eq.active&select=id&limit=200`), 'their projects').map((l) => String(l.id));
  if (live.length && !deletedInPart(rec, live)) return null;
  const back = await bringBack(rec, studioSiteId);
  if (back.state === 'elsewhere') return null;   // whose they are is the caller's to say
  if (back.state !== 'back') throw new ReadFailed('what was deleted with them');
  if (siteId) await linkCustomerSite(studioSiteId, clientId, siteId);
  return { name: String(rec.name || '').trim() || 'This customer', people_left: back.people_left, people_note: peopleNote(back.people_left) };
}
