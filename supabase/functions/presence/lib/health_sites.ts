// ── Builder item 360: the Health Center's front, one row per site ────────────────────────────
// The Health Center said "how every site is doing" and named no site: it showed the platform's
// own plumbing. Its front is now one row per website, with six plain answers each: is it online,
// is it fast for visitors, is the padlock on, is the domain in order, when was it last published,
// and is it found on Google. The plumbing moved to a tab of its own (admin-health.html).
// It composes facts that already exist and recomputes nothing:
//   online   the one live rule (lib/site_live.ts) and the 15-minute uptime round's two-misses state
//   speed    real visitors' load times over 30 days, judged as the site's Health check judges them
//            (lib/visits.ts speedOf)
//   padlock  the daily domain watch's certificate dates (0149), on Home's lines (needs_you.ts)
//   domain   the Domains page's own status (agency/sites.ts domainStatus)
//   publish  the last publish, and a failed one in the last week
//   google   Search Console connected, and last month's search clicks (as Sites shows them)
// Which sites: every website on an active client list, and a studio's own site; hosted ones once
// published, watched ones always. Drafts never published, the Trash and closing sites are left out,
// and counted. Operator only (routes/admin.ts).

import { json } from '../../_shared/http.ts';
import { svc, readAll } from './db.ts';
import { hostedName } from './site.ts';
import { elsewhereHost, recordedHostsFor } from './portal_address.ts';   // builder items 836 and 945: a website on its own host, wherever its address was typed
import { siteState, publishedOnce, DOWN_THRESHOLD } from './site_live.ts';
import { speedOf, type SpeedRow } from './visits.ts';
import { endOn, shortDate, DOMAIN_SOON_DAYS, PADLOCK_SOON_DAYS, PADLOCK_STUCK_HOURS } from '../agency/needs_dates.ts';   // round ten: the small file, not the whole list builder
import { domainStatus } from '../agency/sites.ts';
import { monthsCompared } from '../agency/site_numbers.ts';
import { studioZones } from './studio_clock.ts';

export type FactState = 'ok' | 'attention' | 'off' | 'unknown';
export interface Fact { state: FactState; words: string; href?: string }
export interface HealthSiteIn {
  id: string; name: string; edition: string | null; status: string | null; last_published_at: string | null;
  offline_at?: string | null; custom_domain?: string | null; address_unread?: boolean; no_card?: boolean;
  uptime_ok?: boolean | null; uptime_fail_streak?: number | null; uptime_checked_at?: string | null;
  cert_expires_at?: string | null; cert_pending_since?: string | null; cert_state?: string | null;
  domain_expires_at?: string | null; domain_statuses?: string[] | null; domain_serving?: string | null;
  domain_checks?: Array<{ key: string; ok: boolean; words: string }> | null; domain_lookup_status?: string | null;
  netlify_site_id?: string | null;
}
export interface HealthSiteExtra { speed: SpeedRow[]; failedPublishAt: string | null; gsc: boolean; clicks: number | null }
export interface HealthSiteRow {
  site_id: string; name: string; address: string | null; watched: boolean; attention: number;
  online: Fact; speed: Fact; padlock: Fact; domain: Fact; publish: Fact; google: Fact;
}
export const HEALTH_SITES_MAX = 300;
export const SPEED_ROWS_MAX = 20_000;
const FACTS = ['online', 'speed', 'padlock', 'domain', 'publish', 'google'] as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const minutesAgo = (iso: string | null | undefined, nowIso: string): string => {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(m)) return '';
  return m < 1 ? 'just now' : m < 60 ? `${plural(m, 'minute')} ago` : m < 48 * 60 ? `${plural(Math.round(m / 60), 'hour')} ago` : `${plural(Math.round(m / 1440), 'day')} ago`;
};

/** Which site rows belong on the front: a website on an active list, or a studio's own (no list
 *  row), never in the Trash or closing; hosted once published, watched always. Pure. */
export function onFront(s: { edition?: string | null; status?: string | null; last_published_at?: string | null }, listStatus: string | null | undefined): 'show' | 'draft' | 'skip' {
  if (s.status === 'archived' || s.status === 'deleting') return 'skip';
  if (listStatus != null && listStatus !== 'active') return 'skip';
  if (s.edition === 'monitor') return 'show';
  if (s.edition !== 'presence') return 'skip';
  return publishedOnce(s) ? 'show' : 'draft';
}

// Builder item 605: the uptime round stamps a hosted site that stays up only once an hour
// (monitor/heartbeat.ts UPTIME_STAMP_EVERY_MS), though it checks it every 15 minutes, so a stamp
// under 75 minutes old means "checked every 15 minutes" and its age would mislead; an older stamp
// says when, so a stalled check shows. The site's own Website health card says the same
// (lib/website_health.ts uptimeWords).
const CHECK_FRESH_MS = 75 * 60_000;
/** One site's six answers, and how many need a look, its days on `zone`'s calendar (its studio's; Pacific for none). Pure. */
export function healthSiteRow(s: HealthSiteIn, x: HealthSiteExtra, nowIso: string, monthLabel: string, zone?: string): HealthSiteRow {
  const dayOf = (at: unknown) => shortDate(at, zone || undefined);
  const watched = s.edition === 'monitor';
  const address = s.custom_domain ? `https://${String(s.custom_domain).toLowerCase()}/` : watched ? null : s.netlify_site_id ? `https://${hostedName(s.id)}.netlify.app/` : null;
  const checked = minutesAgo(s.uptime_checked_at, nowIso);
  const fresh = !!s.uptime_checked_at && Date.parse(nowIso) - Date.parse(String(s.uptime_checked_at)) < CHECK_FRESH_MS;   // item 605
  const down = (Number(s.uptime_fail_streak) || 0) >= DOWN_THRESHOLD;

  const noAddress: Fact = s.address_unread ? { state: 'unknown', words: 'Its address couldn’t be read just now' } : { state: 'off', words: 'No address to check yet' };   // builder item 945: an unread one is never "none"
  // online: the one live rule; a watched site answers the same 15-minute probe
  let online: Fact;
  if (watched) {
    online = !s.custom_domain ? noAddress
      : down ? { state: 'attention', words: 'Not answering: it missed two checks in a row' }
      : s.uptime_ok === true ? { state: 'ok', words: checked ? `Answering, checked ${checked}` : 'Answering' }
      : { state: 'unknown', words: 'Not checked yet' };
  } else {
    const st = siteState(s, { id: s.id, offline_at: s.offline_at ?? null, uptime_ok: s.uptime_ok ?? null, uptime_fail_streak: s.uptime_fail_streak ?? null });
    online = st.key === 'down' ? { state: 'attention', words: 'Not answering: it missed two checks in a row' }
      : st.key === 'offline' ? { state: 'off', words: 'Taken offline' }
      : st.key === 'paused' ? { state: 'attention', words: 'Paused' }
      : s.uptime_ok === true ? (fresh ? { state: 'ok', words: 'Live, checked every 15 minutes' } : checked ? { state: 'unknown', words: `Live, but last checked ${checked}` } : { state: 'ok', words: 'Live' })
      : { state: 'unknown', words: 'Live, not checked yet' };
  }

  // speed: real visitors over 30 days
  const sp = speedOf(x.speed);
  const speed: Fact = sp.verdict === 'fast' ? { state: 'ok', words: 'Fast for most visitors' }
    : sp.verdict && sp.sentence ? { state: 'attention', words: sp.sentence.replace(/\.$/, '') }
    : { state: 'unknown', words: sp.samples ? 'Too few visits to judge yet' : 'No visits measured yet' };

  // padlock: the built-in address always has one; a domain's is watched daily; a watched site's
  // answers over https on every uptime check, or it would count as a miss
  let padlock: Fact;
  const ends = endOn(s.cert_expires_at, nowIso, zone)?.days ?? null;   // builder item 860: counted to the day dayOf says
  const ending: Fact | null = ends !== null && ends <= PADLOCK_SOON_DAYS ? { state: 'attention', words: ends < 0 ? 'It ended' : ends === 0 ? 'It ends today' : `It ends in ${plural(ends, 'day')}`, href: '/domains.html' } : null;
  if (watched) {
    padlock = !s.custom_domain ? noAddress
      : ending ? ending   // builder item 947: the company that hosts it hasn't renewed it yet
      : s.uptime_ok === true && !down ? { state: 'ok', words: 'On: it answers securely' }
      : { state: 'unknown', words: down ? 'Not known while it isn’t answering' : 'Not checked yet' };
  } else if (!s.custom_domain) {
    padlock = { state: 'ok', words: 'On: the built-in address always has one' };
  } else {
    const stuckH = s.cert_pending_since ? (Date.parse(nowIso) - Date.parse(s.cert_pending_since)) / 3600_000 : null;
    padlock = stuckH !== null && Number.isFinite(stuckH) && stuckH >= PADLOCK_STUCK_HOURS ? { state: 'attention', words: 'Not on yet', href: '/domains.html' }
      : ending ? ending
      : ends !== null ? { state: 'ok', words: `On, renews by itself before ${dayOf(s.cert_expires_at)}` }
      : { state: 'unknown', words: 'Not checked yet' };
  }

  // domain: the Domains page's own words
  let domain: Fact;
  if (!s.custom_domain) {
    domain = s.address_unread || (watched && s.no_card) ? noAddress   // builder item 947: only one with a card on Sites is sent there to add it
      : watched ? { state: 'attention', words: 'No address yet: add it on its Sites card', href: '/sites.html' } : { state: 'off', words: 'On the built-in address' };
  } else {
    const name = String(s.custom_domain).toLowerCase();
    const st = domainStatus({ ...s, site_id: s.id, name: s.name }, nowIso, zone);
    const renews = s.domain_expires_at ? `, renews ${dayOf(s.domain_expires_at)}` : '';
    domain = ['registry', 'expired', 'expiring', 'old_copy', 'other_site', 'partly'].includes(st.key) ? { state: 'attention', words: `${name}: ${st.words}`, href: '/domains.html' }
      : st.key === 'connected' || st.key === 'elsewhere' || st.key === 'padlock' || st.key === 'down' || s.domain_serving === 'latest' ? { state: 'ok', words: `${name}${renews}` }
      : s.domain_lookup_status === 'failed' || s.domain_lookup_status === 'not_found' ? { state: 'unknown', words: `${name}: its registration couldn’t be read` }
      : { state: 'unknown', words: `${name}: not checked yet` };
    // the same 30 days Home and Domains use, even when the registry's word came first
    const days = endOn(s.domain_expires_at, nowIso, zone)?.days ?? null;
    if (domain.state !== 'attention' && days !== null && days <= DOMAIN_SOON_DAYS) domain = { state: 'attention', words: `${name}: ${days < 0 ? 'expired' : days === 0 ? 'expires today' : `expires in ${plural(days, 'day')}`}`, href: '/domains.html' };
  }

  // last publish
  // builder item 657: a watched site says "Hosted elsewhere", the one live rule's word (lib/site_live.ts), as every other page does
  const publish: Fact = watched ? { state: 'off', words: 'Hosted elsewhere' }
    : x.failedPublishAt && (!s.last_published_at || Date.parse(x.failedPublishAt) > Date.parse(s.last_published_at)) ? { state: 'attention', words: `A publish failed ${dayOf(x.failedPublishAt)}`, href: '/sites.html' }
    : s.last_published_at ? { state: 'ok', words: dayOf(s.last_published_at) }
    : { state: 'ok', words: 'Published' };

  // found on Google: Search Console, and last month's search clicks as Sites shows them
  const google: Fact = !x.gsc ? { state: 'off', words: 'Search Console not connected' }
    : x.clicks === null ? { state: 'unknown', words: `Connected, no count for ${monthLabel} yet` }
    : { state: 'ok', words: `${plural(x.clicks, 'click')} from Google search in ${monthLabel}` };

  const row = { site_id: s.id, name: s.name, address, watched, attention: 0, online, speed, padlock, domain, publish, google };
  row.attention = FACTS.filter((k) => row[k].state === 'attention').length;
  return row;
}

/** Every row, the ones that need a look first, then by name. Pure. */
export function sortHealthRows(rows: HealthSiteRow[]): HealthSiteRow[] {
  return rows.slice().sort((a, b) => b.attention - a.attention || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

type Q = { ok?: boolean; json?: unknown };
const rowsOf = <T>(r: Q | null): T[] => (r && r.ok && Array.isArray(r.json) ? r.json as T[] : []);
const soft = () => ({ ok: false, json: null as unknown });

/** GET /admin/health-sites: the front's rows, the drafts left out, and whether a read fell short. */
export async function handleHealthSites(cors: Record<string, string>, nowIso = new Date().toISOString()): Promise<Response> {
  const cols = 'id,client_id,edition,status,last_published_at,offline_at,custom_domain,netlify_site_id,uptime_ok,uptime_fail_streak,uptime_checked_at,cert_expires_at,cert_pending_since,cert_state,domain_expires_at,domain_statuses,domain_serving,domain_checks,domain_lookup_status';
  const [siteQ, listQ, studiosQ] = await Promise.all([
    svc(`presence_sites?select=${cols}&edition=in.(presence,monitor)&status=not.in.(archived,deleting)&order=created_at.asc&limit=${HEALTH_SITES_MAX}`).catch(soft),
    svc(`presence_agency_clients?select=site_id,status,agency_id,portal_only&limit=${HEALTH_SITES_MAX * 2}`).catch(soft),
    svc('presence_agencies?select=id,home_site_id&limit=1000').catch(soft),
  ]);
  if (!(siteQ as Q).ok) return json({ error: 'unavailable', message: 'The sites couldn’t be read just now. Try again in a minute.' }, 503, cors);
  const list = rowsOf<{ site_id: string; status: string; agency_id?: string | null; portal_only?: boolean | null }>(listQ as Q);
  const listed = new Map(list.map((r) => [String(r.site_id), String(r.status)]));
  const all = rowsOf<HealthSiteIn & { client_id: string | null }>(siteQ as Q);
  // Builder item 650: a draft is counted only where Sites lists it, on an active list row. A studio's
  // own site that was never published, a new main site in the making, has no list row, so Health
  // said 4 drafts were left out where Sites said 3 not published.
  let drafts = 0;
  const shown = all.filter((s) => { const f = onFront(s, listed.has(s.id) ? listed.get(s.id) : null); if (f === 'draft' && listed.get(s.id) === 'active') drafts++; return f === 'show'; });
  const m = monthsCompared(nowIso);
  if (!shown.length) return json({ data: { rows: [], drafts, month_label: m.label, partial: !(listQ as Q).ok } }, 200, cors);
  const IN = `in.(${shown.map((s) => s.id).join(',')})`;
  const clientIds = [...new Set(shown.map((s) => s.client_id).filter(Boolean))] as string[];
  const monthAgo = new Date(Date.parse(nowIso) - 30 * 86_400_000).toISOString();
  const weekAgo = new Date(Date.parse(nowIso) - 7 * 86_400_000).toISOString();
  // builder item 860: a row's days are on its studio's own clock, as they are on that studio's Domains page (a studio's own site,
  // which no list holds, goes by its own). A clock that can't be read is Pacific, and the row is still there
  const homes = new Map(rowsOf<{ id: string; home_site_id: string | null }>(studiosQ as Q).map((a) => [String(a.id), String(a.home_site_id || '')]));
  const studioOf = new Map(list.map((r) => [String(r.site_id), homes.get(String(r.agency_id || '')) || '']));
  const clockOf = (id: string) => studioOf.has(id) ? studioOf.get(id)! : id;
  const [namesQ, watchHosts, speedQ, failQ, gscQ, clickQ, zones] = await Promise.all([
    svc(`presence_identity?site_id=${IN}&select=site_id,business_name&limit=${HEALTH_SITES_MAX}`).catch(soft),
    recordedHostsFor(shown.filter((s) => s.edition === 'monitor').map((s) => s.id)),   // builder item 836: proven or not, as Sites shows it; null when it couldn't be read
    // builder item 679 (review L06 #3): asked for 20,000 visits in one read and got the newest 1,000 for all
    // sites together; read a page at a time, and the front says so when even that was cut
    readAll(`presence_visits?site_id=${IN}&kind=eq.leave&lcp_ms=not.is.null&ts=gte.${monthAgo}&select=site_id,path,device,lcp_ms`, { order: 'ts.desc', what: 'visits', max: SPEED_ROWS_MAX }).then((x) => ({ ok: true, json: x.rows, cut: x.cut })).catch(soft),
    svc(`presence_publishes?site_id=${IN}&status=eq.failed&created_at=gte.${weekAgo}&select=site_id,created_at&order=created_at.desc&limit=1000`).catch(soft),
    svc(`presence_connections?site_id=${IN}&provider_key=eq.google_search_console&status=eq.connected&select=site_id&limit=${HEALTH_SITES_MAX}`).catch(soft),
    clientIds.length ? svc(`signals?client_id=in.(${clientIds.join(',')})&source=eq.gsc&metric=eq.search_clicks&period=eq.${m.month}&select=client_id,value&limit=1000`).catch(soft) : Promise.resolve({ ok: true, json: [] }),
    studioZones(shown.map((s) => clockOf(s.id))).catch(() => new Map<string, string>()),
  ]);
  const nameOf = new Map(rowsOf<{ site_id: string; business_name: string | null }>(namesQ as Q).map((r) => [r.site_id, String(r.business_name || '').trim()]));
  const speedBy = new Map<string, SpeedRow[]>();
  for (const r of rowsOf<SpeedRow & { site_id: string }>(speedQ as Q)) { const l = speedBy.get(r.site_id) || []; l.push(r); speedBy.set(r.site_id, l); }
  const failBy = new Map<string, string>();
  for (const r of rowsOf<{ site_id: string; created_at: string }>(failQ as Q)) if (!failBy.has(r.site_id)) failBy.set(r.site_id, r.created_at);
  const gsc = new Set(rowsOf<{ site_id: string }>(gscQ as Q).map((r) => r.site_id));
  const clicksBy = new Map<string, number>();
  for (const r of rowsOf<{ client_id: string; value: number }>(clickQ as Q)) clicksBy.set(r.client_id, (clicksBy.get(r.client_id) || 0) + (Number(r.value) || 0));
  // builder item 945: a website on its own host is where the one rule says, on its card on Sites or on the customer's record, and its renewal date is watched either way
  const whereItIs = (s: HealthSiteIn) => s.edition !== 'monitor' ? { custom_domain: s.custom_domain || null } : { custom_domain: elsewhereHost(s, { domain: watchHosts?.get(s.id) }) || null, address_unread: !watchHosts };
  // builder item 947: a customer with only a portal has no website to look after and no card on Sites to add one on, so there is no row to say so.
  // Which one that is can't be told while the list or the addresses can't be read: then the row stays, and sends nobody anywhere
  const portalOnly = new Set(list.filter((r) => r.portal_only === true).map((r) => String(r.site_id)));
  for (const r of list) if (r.portal_only !== true) portalOnly.delete(String(r.site_id));
  const noWebsite = (s: HealthSiteIn) => s.edition === 'monitor' && portalOnly.has(s.id) && !!watchHosts && !whereItIs(s).custom_domain;
  const no_card = !(listQ as Q).ok;
  const rows = shown.filter((s) => !noWebsite(s)).map((s) => healthSiteRow(
    { ...s, ...whereItIs(s), no_card, name: nameOf.get(s.id) || whereItIs(s).custom_domain || 'A website without a name' },
    { speed: speedBy.get(s.id) || [], failedPublishAt: failBy.get(s.id) || null, gsc: gsc.has(s.id), clicks: s.client_id && clicksBy.has(s.client_id) ? clicksBy.get(s.client_id)! : null },
    nowIso, m.label, zones.get(clockOf(s.id))));
  const partial = watchHosts === null || [listQ, namesQ, speedQ, failQ, gscQ, clickQ].some((q) => (q as Q).ok === false) || (speedQ as { cut?: boolean }).cut === true;
  return json({ data: { rows: sortHealthRows(rows), drafts, month_label: m.label, partial } }, 200, cors);
}
