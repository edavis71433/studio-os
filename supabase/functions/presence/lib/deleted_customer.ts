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
// customer is on Customers or in Recently deleted and never in both.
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

/** Put back projects, links and people (Restore, or a Delete that couldn't finish). The projects first and
 *  the links after them, because a customer is on Customers by their links: a step that fails stops there,
 *  and they are still where they were. A person someone added again since stays as the new one; the answer
 *  counts who couldn't come back. */
export async function putBack(w: { links: unknown; projects: unknown; contacts: unknown }, studioSiteId: string): Promise<{ ok: boolean; people_left: number }> {
  const L = ids(w.links), P = ids(w.projects);
  if (P.length && !(await patch(`presence_projects?id=in.(${P.join(',')})&site_id=eq.${studioSiteId}`, { deleted_at: null }))) return { ok: false, people_left: 0 };
  if (L.length && !(await patch(`presence_service_links?id=in.(${L.join(',')})&agency_site_id=eq.${studioSiteId}`, { status: 'active' }))) return { ok: false, people_left: 0 };
  let left = 0;
  for (const c of ids(w.contacts)) if (!(await patch(`presence_contacts?id=eq.${c}&site_id=eq.${studioSiteId}&deleted_at=not.is.null`, { deleted_at: null }))) left++;
  return { ok: true, people_left: left };
}

/** Bring back what one deletion took. 'gone': somebody else restored it, or the 30 days ended, at the same
 *  moment. 'failed': nothing came back, and they are still in Recently deleted. */
export async function bringBack(rec: DeletedCustomer, studioSiteId: string): Promise<{ state: 'back' | 'gone' | 'failed'; people_left: number }> {
  // claim it first, so two presses can't both run
  const claim = await svc(`presence_deleted_customers?id=eq.${rec.id}&restored_at=is.null&closed_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ restored_at: new Date().toISOString() }) }).catch(() => null);
  if (!claim?.ok) return { state: 'failed', people_left: 0 };
  if (!Array.isArray(claim.json) || !claim.json.length) return { state: 'gone', people_left: 0 };
  const back = await putBack({ links: rec.ended_links, projects: rec.deleted_projects, contacts: rec.deleted_contacts }, studioSiteId);
  if (back.ok) return { state: 'back', people_left: back.people_left };
  const P = ids(rec.deleted_projects);   // a project that came back before the links couldn't goes away again with them
  if (P.length) await patch(`presence_projects?id=in.(${P.join(',')})&site_id=eq.${studioSiteId}`, { deleted_at: rec.deleted_at });
  await patch(`presence_deleted_customers?id=eq.${rec.id}`, { restored_at: null });
  return { state: 'failed', people_left: 0 };
}

/** Before a customer is tied to the studio again: someone in Recently deleted comes back whole, with the
 *  project, link and people they had, and their website filled in where the link had none. The name they
 *  were deleted under, or null when they weren't there. Throws when that can't be read or done, so the
 *  caller stops and nobody is left in both places. */
export async function bringBackDeleted(studioSiteId: string, clientId: string, siteId: string | null = null): Promise<string | null> {
  const rec = await openDeletion(studioSiteId, clientId);
  if (!rec) return null;
  // 'gone' stops too: another press is bringing them back right now, and going on would make them a second project
  if ((await bringBack(rec, studioSiteId)).state !== 'back') throw new ReadFailed('what was deleted with them');
  if (siteId) await linkCustomerSite(studioSiteId, clientId, siteId);
  return String(rec.name || '').trim() || 'This customer';
}
