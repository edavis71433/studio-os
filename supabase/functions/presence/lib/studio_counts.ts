// ── How many customers, and how many sites: ONE count each (sales item 231) ─────
// One evening the live app showed 5, 6, 7 and 8 for its customers across Home, Customers, Send an
// update, Analytics, the portal page and Sites, and Home said "3 need you" beside "4 things need
// you". Two different things were being counted under one word. Now there are two counts, each
// worked out here by one rule, and each said with its own word everywhere:
//
//   customers  the studio's customers: one per customer record with an active service link from the
//              studio's own site, the list its Customers page shows (routes/client_delivery.ts
//              handleStudioCustomers reads the same links);
//   sites      the client websites the studio looks after: its active client sites, the list Sites
//              shows (archived and trashed ones are on their own lists). Builder item 615: never a
//              workspace made only for a customer's portal (portal_only, 0394), which Sites leaves out.
//              Builder item 629: nor a site marked as the studio's own (studio_own, 0650), in either count;
//              Sites still lists that one.
//
// A customer can have no site of ours (their website lives elsewhere and we only watch it, or none
// yet), and a site can have no customer yet (made with + New site, nobody invited), so the two
// numbers differ on purpose. Pages say "5 customers · 8 sites" rather than one number for both.
import { svc } from './db.ts';

export interface StudioCounts { customers: number | null; sites: number | null }

/** One per customer record among the studio's active service links. Pure. */
export function customersCount(links: Array<{ customer_client_id?: string | null; customer_site_id?: string | null; status?: string | null }>, own: Set<string> = new Set()): number {
  return new Set((links || []).filter((l) => l && l.customer_client_id && (l.status == null || l.status === 'active') && !own.has(String(l.customer_site_id || ''))).map((l) => String(l.customer_client_id))).size;
}

/** The agency's active client sites. Pure. */
export function sitesCount(links: Array<{ site_id?: string | null; status?: string | null; portal_only?: boolean | null; studio_own?: boolean | null }>): number {
  return new Set((links || []).filter((l) => l && l.site_id && l.status === 'active' && l.portal_only !== true && l.studio_own !== true).map((l) => String(l.site_id))).size;
}

/** "1 customer", "5 customers"; "1 site", "8 sites". Pure. */
export const customersWord = (n: number): string => `${n} customer${n === 1 ? '' : 's'}`;
export const sitesWord = (n: number): string => `${n} site${n === 1 ? '' : 's'}`;

/** Both counts for a studio, read on the server: the agency's links (or the ones already in hand)
 *  and the studio's own site's service links. A count whose read failed is null, never a guess. */
export async function readStudioCounts(o: { agencyId?: string | null; studioSiteId?: string | null; links?: Array<{ site_id?: string | null; status?: string | null; portal_only?: boolean | null; studio_own?: boolean | null }> | null }): Promise<StudioCounts> {
  const ok = (r: { ok?: boolean; json?: unknown } | null): unknown[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as unknown[] : null);
  // builder item 615: the mark (0394) rides along; before the pack, the list without it
  const agencyRead = (cols: string) => svc(`presence_agency_clients?agency_id=eq.${o.agencyId}&select=${cols}&limit=1000`).then(ok).catch(() => null);
  const [agencyLinks, serviceLinks] = await Promise.all([
    o.links ? Promise.resolve(o.links) : (o.agencyId ? agencyRead('site_id,status,portal_only,studio_own').then((r) => r ?? agencyRead('site_id,status')) : Promise.resolve(null)),
    o.studioSiteId ? svc(`presence_service_links?agency_site_id=eq.${o.studioSiteId}&status=eq.active&select=customer_client_id,customer_site_id,status&limit=1000`).then(ok).catch(() => null) : Promise.resolve(null),
  ]);
  const own = new Set(((agencyLinks || []) as Array<{ site_id?: string | null; studio_own?: boolean | null }>).filter((l) => l.studio_own === true).map((l) => String(l.site_id)));
  return {
    customers: serviceLinks ? customersCount(serviceLinks as Array<{ customer_client_id?: string | null; customer_site_id?: string | null; status?: string | null }>, own) : null,
    sites: agencyLinks ? sitesCount(agencyLinks as Array<{ site_id?: string | null; status?: string | null; portal_only?: boolean | null }>) : null,
  };
}
