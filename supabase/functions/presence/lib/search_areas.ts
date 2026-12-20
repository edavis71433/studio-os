// ── ⌘K's records come only from the areas a caller's menu has (builder item 804, review of PR 715, S3) ──
// The menu's own rule (lib/navigation.ts buildNav), with what /portal/context builds it from
// (routes/workspace.ts): the caller's role or seat on this site, and the plan. So a plan or a role
// without Sales finds no deal, document or invoice: routes/crm.ts handleCrmSearch reads nothing else.
// Loaded on the first search, not at every wake (tests/presence/cold_start_size_505_test.mjs).
import { buildNav, type NavSection } from './navigation.ts';
import { capabilitiesOf, seatCapabilities } from './site_roles.ts';
import { editionFromPlan, editionFromSite } from '../commerce/editions.ts';
import { resolveSiteRoleCached } from './workspace.ts';
import { entitlementFor } from '../middleware/entitlement.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { SiteRow } from './site.ts';

/** Each area search reads, and the menu's places that open it. An area a studio took out of its
 *  menu still counts: its items stay, search only. */
const SEARCH_AREAS = {
  people: ['customers', 'contacts', 'record'],
  websites: ['sites', 'content'],
  inbox: ['inbox', 'messages'],
  deals: ['pipeline', 'documents'],
  money: ['invoices', 'billing'],
  projects: ['projects', 'project'],
  todos: ['todos'],
};
export type SearchArea = keyof typeof SEARCH_AREAS;

/** The areas a menu has. Pure. */
export function searchAreas(nav: NavSection[]): Record<SearchArea, boolean> {
  const keys = new Set(nav.flatMap((s) => s.items.map((i) => i.key)));
  const out = {} as Record<SearchArea, boolean>;
  for (const a of Object.keys(SEARCH_AREAS) as SearchArea[]) out[a] = SEARCH_AREAS[a].some((k) => keys.has(k));
  return out;
}

/** The caller's areas, from their menu at the studio's own level: inside a client the studio's
 *  places stay one search away (that menu's Studio section). index.ts read the role and the plan for
 *  this request already, but for a platform staff member's plan; a plan that can't be read leaves
 *  the site's edition, as /portal/context does. */
export async function searchAreasFor(principal: Principal, jwt: string, site: SiteRow, isAgency: boolean): Promise<Record<SearchArea, boolean>> {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  const seat = principal.member?.site_id === site.id ? principal.member : null;
  const ent = site.client_id ? await entitlementFor(principal, String(site.client_id)).catch(() => null) : null;
  const editionKey = ent?.plan ? editionFromPlan(String(ent.plan)) : editionFromSite(site.edition, { isAgency });
  return searchAreas(buildNav({
    role, edition: site.edition, capabilities: seat ? seatCapabilities(seat) : capabilitiesOf(role),
    isAgency, isOperator: principal.kind === 'staff' || principal.kind === 'system', editionKey,
  }));
}
