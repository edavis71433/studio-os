// ── /px/:siteId — the ONE first-party analytics collector (AN-2) ─────────────
// PUBLIC, pre-auth (a visitor on the customer's published site beacons here).
// Privacy-first: honors Do-Not-Track and Global Privacy Control, drops bots, stores NO raw IP (daily hash;
// item 279: the limiter in front scrambles it too, lib/ratelimit.ts),
// NO cookies, NO full referrer. Extremely lightweight — one tiny insert, always
// returns 204, never blocks the visitor. Reuses the public-insert + rate-limit +
// salted-hash pattern from the lead form; adds no new infrastructure.
import { svc } from '../lib/db.ts';
import { rateAllowBoth, clientIp } from '../lib/ratelimit.ts';
import { parseUA, refHost, cleanPath, cleanUtms, visitorDayHash, isVisitKind, cleanLabel, cleanMs, cleanLcp, dayInZone } from '../lib/visits.ts';
import { hostedName } from '../lib/site.ts';

// item 282: each site's time zone, kept ten minutes in this process so a beacon costs no extra read
const zoneCache = new Map<string, { at: number; tz: string | null }>();
const ZONE_CACHE_MS = 10 * 60_000;
export async function siteZone(siteId: string): Promise<string | null> {
  const hit = zoneCache.get(siteId);
  if (hit && Date.now() - hit.at < ZONE_CACHE_MS) return hit.tz;
  const r = await svc(`presence_locations?site_id=eq.${siteId}&select=timezone&limit=1`).catch(() => null);
  const tz = r && r.ok && Array.isArray(r.json) && r.json[0] && typeof r.json[0].timezone === 'string' ? String(r.json[0].timezone) : null;
  zoneCache.set(siteId, { at: Date.now(), tz });
  return tz;
}

// Builder item 377: the counter took a visit for any site from any page, so a copy of the site, a
// test page or anyone's script could add to a small site's numbers. A visit now counts only from the
// site's own addresses: its domain, that domain with or without "www.", and its built-in address.
// A beacon that names no page (no Origin or Referer) still counts, as before. Kept ten minutes.
const hostCache = new Map<string, { at: number; hosts: Set<string> | null }>();
export async function siteHosts(siteId: string): Promise<Set<string> | null> {
  const hit = hostCache.get(siteId);
  if (hit && Date.now() - hit.at < ZONE_CACHE_MS) return hit.hosts;
  const r = await svc(`presence_sites?id=eq.${siteId}&select=custom_domain&limit=1`).catch(() => null);
  let hosts: Set<string> | null = null;
  if (r && r.ok && Array.isArray(r.json) && r.json[0]) {
    hosts = new Set([`${hostedName(siteId)}.netlify.app`]);
    const cd = String(r.json[0].custom_domain || '').toLowerCase().replace(/\.$/, '');
    if (cd) { hosts.add(cd); hosts.add(cd.startsWith('www.') ? cd.slice(4) : `www.${cd}`); }
  }
  hostCache.set(siteId, { at: Date.now(), hosts });
  return hosts;
}
/** A visit's page is one of the site's own addresses. Unknown (no page named, or the site
 *  couldn't be read) is let through. Pure. */
export function fromOwnAddress(host: string, hosts: ReadonlySet<string> | null): boolean {
  return !host || !hosts || hosts.has(host.toLowerCase());
}

// exported for routes/visit_source.ts, which rebuilds a visitor's daily hash to find their page views (item 89)
export const VISITS_SALT = Deno.env.get('VISITS_SALT') || Deno.env.get('APPROVAL_SECRET') || 'presence-visits';
const noContent = (cors: Record<string, string>) => new Response(null, { status: 204, headers: cors });

export async function handleCollect(req: Request, siteId: string, cors: Record<string, string>) {
  // always succeed silently — analytics must never affect the visitor's experience
  if (!/^[0-9a-f-]{36}$/.test(siteId)) return noContent(cors);
  // item 279: Do Not Track and the newer Global Privacy Control signal, both honoured server-side too
  if ((req.headers.get('dnt') || '') === '1' || (req.headers.get('sec-gpc') || '') === '1') return noContent(cors);

  const ip = clientIp(req);
  // generous caps for real traffic; a runaway source is still bounded (item 209: both in one call)
  if (!(await rateAllowBoth({ bucket: `px:ip:${ip}`, max: 120 }, { bucket: `px:site:${siteId}`, max: 1200 }, 60))) return noContent(cors);

  let b: any = {};
  try { const t = await req.text(); if (t && t.length < 2000) b = JSON.parse(t); } catch { return noContent(cors); }
  const kind = isVisitKind(b?.k) ? b.k : 'pageview';
  // list item 157: a page's time comes with how long it was open, or it isn't worth a row
  const ms = kind === 'leave' ? cleanMs(b?.ms) : null;
  if (kind === 'leave' && ms === null) return noContent(cors);
  const label = kind === 'pageview' || kind === 'leave' ? '' : cleanLabel(b?.l);
  const lcp = kind === 'leave' ? cleanLcp(b?.lcp) : null;   // list item 151: how fast the page showed

  const ua = req.headers.get('user-agent') || '';
  const { device, browser, os, bot } = parseUA(ua);
  if (bot) return noContent(cors);                                            // bots are never stored

  const host = (() => { try { return new URL(req.headers.get('origin') || req.headers.get('referer') || '').hostname; } catch { return ''; } })();
  if (!fromOwnAddress(host, await siteHosts(siteId))) return noContent(cors);   // builder item 377
  const utm = cleanUtms(b?.u);
  const day = dayInZone(new Date().toISOString(), await siteZone(siteId));   // item 282: the site's own day
  const visitor = await visitorDayHash(ip, ua, siteId, day, VISITS_SALT);
  const country = (req.headers.get('cf-ipcountry') || req.headers.get('x-country') || '').slice(0, 2).toUpperCase().replace(/[^A-Z]/g, '');
  const region = (req.headers.get('cf-region') || '').slice(0, 40);

  const row = {
    site_id: siteId, kind,
    path: cleanPath(b?.p || '/'),
    ref_host: kind === 'pageview' ? refHost(String(b?.r || ''), host) : '',
    utm_source: utm.source, utm_medium: utm.medium, utm_campaign: utm.campaign,
    device, browser, os, country, region, visitor_hash: visitor,
  };
  const extra = { ...(label ? { label } : {}), ...(ms !== null ? { ms } : {}) };
  const write = (body: Record<string, unknown>) => svc('presence_visits', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) }).catch(() => null);
  // fire-and-forget insert; never await-block the response beyond the write
  let w = await write({ ...row, ...extra, ...(lcp !== null ? { lcp_ms: lcp } : {}) });
  // Before migration 0160 a page's time is refused with its speed: keep the time.
  if (lcp !== null && w && !w.ok && w.status === 400) w = await write({ ...row, ...extra });
  // Before migration 0156 a row naming a button's words is refused: keep the tap as it was
  // always kept. A button press or a page's time is new, so it waits for the migration.
  if (w && !w.ok && w.status === 400 && Object.keys(extra).length && kind !== 'button' && kind !== 'leave') await write(row);
  // Builder item 524: before migration 0327 a visit to the "not found" page is refused as
  // 'missing'; it is kept as the page view it always was.
  else if (w && !w.ok && w.status === 400 && kind === 'missing') await write({ ...row, kind: 'pageview' });
  return noContent(cors);
}
