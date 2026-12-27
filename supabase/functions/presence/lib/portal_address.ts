// ── Builder item 790: the address of a website on its own host, said one way ──────────────────
// A website the studio watches on someone else's host keeps its address in two places: the site's
// own domain (presence_sites.custom_domain, the Sites card's "Add their address", builder 361) and
// the watched-site record (presence_monitor_connections, builder 258: Add a customer, "watch it",
// the Monitor card). Search Console (lib/gsc.ts gscDomainFor), the 15-minute round
// (monitor/watched_uptime.ts) and the client's portal read the record first. Live on Dec 14 the
// Sites card read only the domain, and Remove the address cleared only the domain, so the portal
// kept saying "Your website is live" at the old address. The rule below is the one both the
// Sites card and the portal show, and the two writes keep the record in step with the card.
import { svc } from './db.ts';
import { sameSiteName } from './old_addresses.ts';

type Reply = { ok?: boolean; json?: unknown } | null | undefined;
export type RecordedAddress = { domain?: string | null; url?: string | null };

/** Our own free address (lib/site.ts hostedName), left on a card from when the website was here. */
const OURS = /^presence-[0-9a-f]{12}\.netlify\.app$/;
/** The free addresses website builders and hosts give out. */
const FREE = Object.entries({ 'wixsite.com': 'Wix', 'wixstudio.com': 'Wix', 'squarespace.com': 'Squarespace', 'godaddysites.com': 'GoDaddy', 'weebly.com': 'Weebly', 'square.site': 'Square', 'wordpress.com': 'WordPress.com',
  'myshopify.com': 'Shopify', 'webflow.io': 'Webflow', 'framer.website': 'Framer', 'jimdosite.com': 'Jimdo', 'sites.google.com': 'Google', 'netlify.app': 'Netlify', 'vercel.app': 'Vercel', 'github.io': 'GitHub', 'pages.dev': 'Cloudflare',
  'canva.site': 'Canva', 'carrd.co': 'Carrd', 'blogspot.com': 'Blogger', 'web.app': 'Google', 'firebaseapp.com': 'Google' });
/** Whose free address a website is at ("harborbakery.wixsite.com": Wix), '' when the domain is its owner's. The website is
 *  watched as any other, but its domain isn't theirs: there is no date to give, nothing to renew and nobody to remind. Pure. */
export const freeAddressFrom = (host: unknown): string => FREE.find(([d]) => `.${String(host || '').toLowerCase()}`.endsWith(`.${d}`))?.[1] || '';

/** The website's https origin: the address the studio recorded for it first, else its own
 *  domain on file; never our own free address (one left from before, which mostly answered
 *  "Not Found"), never junk. '' when there is none. Pure. */
export function elsewhereUrlOf(recorded: unknown, customDomain: unknown): string {
  for (const v of [recorded, customDomain]) {
    const raw = String(v ?? '').trim();
    if (!raw) continue;
    let host = '';
    try { const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); host = u.hostname.toLowerCase(); } catch { continue; }
    if (host.includes('.') && !OURS.test(host)) return `https://${host}`;
  }
  return '';
}

/** The bare host of a recorded address ('' for none). Pure. */
export function recordedHost(r: RecordedAddress | null | undefined): string {
  const url = elsewhereUrlOf(r ? (r.domain || r.url) : '', '');
  return url ? url.slice('https://'.length) : '';
}

/** Builder items 943 and 945: where a website on its own host is, the one rule: the address on record for it (typed on the
 *  customer's page), else the one on its Sites card. The same website on both, "www." aside, is as the card spells it:
 *  the name its reminders went out under. '' when nobody gave one, or when we host it. Pure. */
export function elsewhereHost(site: { edition?: string | null; custom_domain?: string | null }, kept: RecordedAddress | null | undefined): string {
  if (site.edition !== 'monitor') return '';
  const card = recordedHost({ domain: site.custom_domain }), record = recordedHost(kept);
  return record && !sameSiteName(record, card) ? record : card;
}

/** The watched-site record of one site: the row, null when there is none, or 'failed' when it
 *  couldn't be read (never taken as "none"). */
export async function readRecordedAddress(siteId: string): Promise<RecordedAddress | null | 'failed'> {
  const r: Reply = await svc(`presence_monitor_connections?site_id=eq.${siteId}&select=site_id,domain,url,status,verified_at&limit=1`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return 'failed';
  return (r.json[0] as RecordedAddress | undefined) || null;
}

/** Builder item 1120: the address of a website that isn't ours to publish, for Google, the checks and Analytics: one on its
 *  own host by the one rule above, and for a site being built here its old website, once that was given. `unread`: it
 *  couldn't be read just now, which is never "nobody gave one". `proven`: shown to be theirs. */
export async function addressAway(site: { id: string; edition?: string | null; custom_domain?: string | null }): Promise<{ host: string; unread: boolean; proven: boolean }> {
  const r = await readRecordedAddress(site.id), kept = r === 'failed' ? null : r, host = awayHost(site, kept);
  return { host, unread: r === 'failed' && !host, proven: (kept as { status?: string } | null)?.status === 'verified' };
}
/** The same, from a record already read. Pure. */
export const awayHost = (site: { edition?: string | null; custom_domain?: string | null }, kept: RecordedAddress | null | undefined): string => (site.edition === 'monitor' ? elsewhereHost(site, kept) : recordedHost(kept));

/** Remove the address: the record goes, so nothing reads the old address any more (the portal,
 *  Search Console, the AI checks, the 15-minute round). True when it is gone. */
export async function forgetRecordedAddress(siteId: string): Promise<boolean> {
  const r: Reply = await svc(`presence_monitor_connections?site_id=eq.${siteId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
  return !!r && !!r.ok;
}

/** A changed address moves the record with it, waiting to be checked again (the proof was for the
 *  old address); its proof code and how it is checked stay, so a tag already on their pages still
 *  counts. True when the record now holds `host`. */
export async function moveRecordedAddress(siteId: string, host: string): Promise<boolean> {
  const r: Reply = await svc(`presence_monitor_connections?site_id=eq.${siteId}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ url: `https://${host}/`, domain: host, status: 'pending', verified_at: null, last_check_note: '' }),
  }).catch(() => null);
  return !!r && !!r.ok;
}

/** Builder item 649: what the daily watch keeps about a watched site's address, taken off with it when the
 *  address changes or goes. domain_registrar is never null, migration 0060, so it goes back to empty. */
export const OLD_ADDRESS_FACTS = { domain_checked_at: null, domain_lookup_status: null, domain_registered_name: null, domain_registrar: '', domain_expires_at: null,
  domain_lock: null, domain_dns_host: null, domain_statuses: null, domain_registered_at: null, domain_signed: null, domain_serving: null, domain_checks: null, cert_expires_at: null };

/** The row of a watched website for the lists (Home, Sites, Domains, Health): at the address the rule says and, when that
 *  is a builder's free one, without what was ever read about the builder's own domain. Pure. */
export function rowElsewhere<T extends { edition?: string | null; custom_domain?: string | null }>(s: T, kept: RecordedAddress | null | undefined): T {
  const at = elsewhereHost(s, kept);
  return { ...s, ...(freeAddressFrom(at) ? OLD_ADDRESS_FACTS : {}), custom_domain: at || null } as T;
}

/** Builder item 887: put an address on record that was only on the site itself, waiting to be checked, as Add a
 *  customer's "watch it" does (routes/sales.ts recordExistingWebsite). True when it is there. Nothing is written
 *  over: a record that turned up meanwhile, with its ownership proof, stays. */
export async function keepRecordedAddress(siteId: string, host: string): Promise<boolean> {
  const r: Reply = await svc('presence_monitor_connections?on_conflict=site_id', {
    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: siteId, url: `https://${host}/`, domain: host, platform: 'custom', method: 'meta', token: 'dds-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24), status: 'pending', last_check_note: '' }),
  }).catch(() => null);
  return !!r && !!r.ok;
}

/** The recorded addresses of several sites, by site id, for the Sites list; null when the read
 *  failed (the list then says it is partial). */
export async function recordedHostsFor(siteIds: string[]): Promise<Map<string, string> | null> {
  const ids = siteIds.filter((x) => /^[0-9a-f-]{36}$/i.test(String(x)));
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const r: Reply = await svc(`presence_monitor_connections?site_id=in.(${ids.join(',')})&select=site_id,domain,url&limit=1000`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return null;
  for (const row of r.json as Array<RecordedAddress & { site_id?: string }>) {
    const host = recordedHost(row);
    if (row.site_id && host) out.set(String(row.site_id), host);
  }
  return out;
}
