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

type Reply = { ok?: boolean; json?: unknown } | null | undefined;
export type RecordedAddress = { domain?: string | null; url?: string | null };

/** The website's https origin: the address the studio recorded for it first, else its own
 *  domain on file; never the host's own name (a .netlify.app left from before, which mostly
 *  answered "Not Found"), never junk. '' when there is none. Pure. */
export function elsewhereUrlOf(recorded: unknown, customDomain: unknown): string {
  for (const v of [recorded, customDomain]) {
    const raw = String(v ?? '').trim();
    if (!raw) continue;
    let host = '';
    try { const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); host = u.hostname.toLowerCase(); } catch { continue; }
    if (host.includes('.') && !/\.netlify\.app$/.test(host)) return `https://${host}`;
  }
  return '';
}

/** The bare host of a recorded address ('' for none). Pure. */
export function recordedHost(r: RecordedAddress | null | undefined): string {
  const url = elsewhereUrlOf(r ? (r.domain || r.url) : '', '');
  return url ? url.slice('https://'.length) : '';
}

/** The watched-site record of one site: the row, null when there is none, or 'failed' when it
 *  couldn't be read (never taken as "none"). */
export async function readRecordedAddress(siteId: string): Promise<RecordedAddress | null | 'failed'> {
  const r: Reply = await svc(`presence_monitor_connections?site_id=eq.${siteId}&select=site_id,domain,url,status&limit=1`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return 'failed';
  return (r.json[0] as RecordedAddress | undefined) || null;
}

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
