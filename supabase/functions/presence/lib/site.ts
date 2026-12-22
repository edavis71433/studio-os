// Resolve the caller's ONE presence site via RLS. Reading presence_sites under
// the caller's JWT returns exactly their own site (client) or nothing (staff /
// no site) — the ownership chain IS the resolver, no service-role guessing.
import { asUser, mustRows } from './db.ts';

export interface SiteRow {
  id: string;
  client_id: string;
  status: string;
  last_published_at: string | null;
  template_slug: string;
  template_version: string;
  custom_domain: string | null;
  netlify_site_id: string | null;
  edition: 'monitor' | 'presence';   // M11: monitor = observing an existing external website
}

/** The presence_sites columns behind a SiteRow, for every `select=` that reads one.
 *  Item 105: eight files spelled this list out; add a SiteRow field here and in the
 *  interface above, and every read picks it up. */
export const SITE_COLS = 'id,client_id,status,last_published_at,template_slug,template_version,custom_domain,netlify_site_id,edition';

/** The Netlify name every hosted site gets, built from our own id (the provisioner's
 *  routes/admin.ts and commerce/provision.ts, so reruns converge). */
export const hostedName = (siteId: string): string => `presence-${String(siteId).replace(/-/g, '').slice(0, 12)}`;

/** The site's own host names: its domain and its Netlify name. */
export const siteHosts = (site: { id: string; custom_domain?: string | null }): string[] => [...(site.custom_domain ? [site.custom_domain] : []), `${hostedName(site.id)}.netlify.app`];

/** The address a hosted site answers at: its own domain, else its Netlify name. Never
 *  netlify_site_id, which is Netlify's internal id and not part of any address; built
 *  from it, a page's canonical link, a form's thank-you redirect and the uptime probe
 *  all went to a host that doesn't exist. Empty when there is neither. Pure. */
export function siteOrigin(site: { id?: string | null; custom_domain?: string | null; netlify_site_id?: string | null } | null | undefined): string {
  if (site?.custom_domain) return `https://${site.custom_domain}`;
  if (site?.netlify_site_id && site.id) return `https://${hostedName(site.id)}.netlify.app`;
  return '';
}

/** Builder item 309: a site we host with no domain of its own answers at its built-in address, and its pages ask search
 *  engines to wait until a domain is connected (lib/built_in_address.ts). Only when that is known: a site whose domain
 *  couldn't be told answers false, and stays open to Google. Pure. */
export const waitsForDomain = (site: { edition?: string | null; custom_domain?: string | null } | null | undefined): boolean =>
  !!site && site.edition !== 'monitor' && (site.custom_domain === null || site.custom_domain === '');

export async function resolveSite(jwt: string): Promise<SiteRow | null> {
  const r = await asUser(jwt, `presence_sites?select=${SITE_COLS}&limit=1`);
  if (!r.ok || !Array.isArray(r.json) || r.json.length === 0) return null;
  return r.json[0] as SiteRow;
}

/** resolveSite for the seat lookup (lib/who_asks.ts): null only when the read worked and found no
 *  site; a read that failed stops with ReadFailed (round eight, Dec 13 review L10 #1), where it
 *  used to tell a signed-in owner "No Presence site is set up for this account yet". */
export async function resolveSiteOrStop(jwt: string): Promise<SiteRow | null> {
  const rows = mustRows<SiteRow>(await asUser(jwt, `presence_sites?select=${SITE_COLS}&limit=1`), 'your site');
  return rows[0] ?? null;
}
