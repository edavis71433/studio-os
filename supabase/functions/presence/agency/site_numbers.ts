// ── Every client in one table: the numbers (builder list items 129 and 180, Nov 2026) ──
// Semrush's home lists every project with the same numbers and the change from last
// month, drops in red. The Sites page does the same for three numbers, read on their
// own after the cards are up (the way /agency/site-tools is), so a slow or failed read
// never holds the page:
//
//   GET /agency/site-numbers   { data: { [site_id]: SiteNumbers }, month, prior_month, … }
//
//   • visitors: the last 30 days against the 30 days before, from the visit counter,
//     counted in the database (presence_visit_stats, migration 0194), one site at a time.
//     Builder item 459: the cards said "Visits · Oct 0" on Nov 29 while the site's Overview
//     said 13 this month, so the number is now always current, and the same one the
//     Overview shows (GET /agency/site-numbers?site=). The page calls them visits, as
//     Analytics does (bug hunt H5): the visitor mark changes each day, so these are daily
//     visitors added up;
//   • Google clicks: the same two months from Search Console (`signals`, kept per
//     client, whole past months only: the current month never exists there);
//   • health: the studio's 0 to 100 number (lib/health_score.ts) today, against the
//     day nearest a month ago (presence_health_days, written by the evidence engine).
//     It is for studio pages only (Law 13: a client never sees a score).
// A number that can't be known says why (`*_why`), never a zero. Reading needs `read`.
//
// Builder list item 219: `drops` says why, for each site whose visits fell enough to say
// (lib/visit_drop.ts): where the visits came from in each month, and for Google the search
// that lost the most clicks. Read only for the sites that fell, a dozen at most.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { can, agencySiteIds } from './auth.ts';
import type { AgencyMember } from './auth.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { readVisitDrop, lastWholeMonths, visitDrop, type VisitDrop } from '../lib/visit_drop.ts';
import { publishedOnce } from '../lib/site_live.ts';

/** The two whole months compared: last month and the one before (UTC), and the first
 *  moment of the earlier one. Pure. */
export function monthsCompared(nowIso: string): { month: string; prior: string; label: string; priorLabel: string; sinceIso: string } {
  const now = new Date(nowIso);
  const at = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const name = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const m = at(1), p = at(2);
  return { month: key(m), prior: key(p), label: name(m), priorLabel: name(p), sinceIso: p.toISOString() };
}

/** Builder item 459: the visits window, the last 30 days against the 30 days before. Pure. */
export const VISIT_DAYS = 30;
export function visitWindows(nowIso: string): { startIso: string; priorStartIso: string; endIso: string; label: string; priorLabel: string } {
  const now = Date.parse(nowIso), day = 86_400_000;
  return { startIso: new Date(now - VISIT_DAYS * day).toISOString(), priorStartIso: new Date(now - 2 * VISIT_DAYS * day).toISOString(), endIso: new Date(now).toISOString(), label: `last ${VISIT_DAYS} days`, priorLabel: `the ${VISIT_DAYS} days before` };
}

/** The days a health reading is taken from: the site's today or yesterday for now; the days
 *  around a month ago (26 to 34 back) for then, the one nearest 30 days winning. A kept day
 *  is the site's own (builder item 735) and these are counted on London's: one ahead of it is on
 *  tomorrow already, and from 4 PM in Burbank yesterday there is two days back here, so a site
 *  checked in the evening keeps its score until the next evening's check. */
export function healthDays(nowIso: string): { current: string[]; then: string[] } {
  const base = Date.parse(nowIso.slice(0, 10) + 'T00:00:00Z');
  const day = (back: number) => new Date(base - back * 86_400_000).toISOString().slice(0, 10);
  return { current: [day(-1), day(0), day(1), day(2)], then: [30, 29, 31, 28, 32, 27, 33, 26, 34].map(day) };
}

export interface SiteFacts { id: string; client_id: string | null; edition: string | null; status: string | null; last_published_at: string | null }
/** One site's visits in the window and the window before (item 459); `failed` when its read didn't answer. */
export interface VisitWindowRow { site_id: string; visitors: number; prior: number; failed?: boolean }
export interface ClickMonth { client_id: string; period: string; value: number }
export interface HealthRow { site_id: string; day: string; score: number; critical: number; warning: number }
export type Why = 'no_counter' | 'counter_off' | 'not_live' | 'not_ready' | 'unavailable' | 'not_connected' | 'waiting' | 'not_checked' | null;
export interface SiteNumbers {
  visitors: { value: number; prior: number } | null; visitors_why: Why;
  search: { value: number; prior: number | null } | null; search_why: Why;
  health: { score: number; prior: number | null; to_look_at: number; day: string; prior_day: string | null } | null; health_why: Why;
  // builder item 380: the newest score from Google's speed test of the home page (0 to 100), the
  // studio's sales line: "your site scores this". Left out (undefined) by a caller that didn't read it.
  speed?: { phones: number | null; computers: number | null; at: string } | null; speed_why?: Why;
}
/** One kept run of Google's speed test (presence_speed_scores, 0530), newest first. */
export interface SpeedRow { site_id: string; phones: number | null; computers: number | null; measured_at: string }

/** Each site's three numbers from the batched reads. A read that failed is `null` and
 *  says `unavailable`; the visitors' function before migration 0170 says `not_ready`.
 *  Pure. */
export function foldSiteNumbers(i: {
  sites: SiteFacts[]; month: string; prior: string; nowIso: string;
  counterOff: Set<string>; connected: Set<string> | null;
  visits: VisitWindowRow[] | null; visitsReady: boolean;
  clicks: ClickMonth[] | null; health: HealthRow[] | null; healthReady?: boolean;
  // builder item 380: omitted, the cards say nothing of speed; null, the read failed
  speeds?: SpeedRow[] | null; speedReady?: boolean;
}): Record<string, SiteNumbers> {
  const out: Record<string, SiteNumbers> = {};
  const vBy = new Map<string, VisitWindowRow>();
  for (const v of i.visits || []) vBy.set(String(v.site_id), v);
  const cBy = new Map<string, number>();
  for (const c of i.clicks || []) cBy.set(`${c.client_id}|${c.period}`, Number(c.value) || 0);
  const days = healthDays(i.nowIso);
  const hBy = new Map<string, HealthRow>();
  for (const h of i.health || []) hBy.set(`${h.site_id}|${String(h.day).slice(0, 10)}`, h);
  const sBy = new Map<string, SpeedRow>();
  for (const r of i.speeds || []) {
    if (r.phones === null && r.computers === null) continue;
    const had = sBy.get(String(r.site_id));
    if (!had || Date.parse(r.measured_at) > Date.parse(had.measured_at)) sBy.set(String(r.site_id), r);
  }
  for (const s of i.sites) {
    const live = s.edition !== 'monitor' && publishedOnce(s);   // item 261: the one rule
    const n: SiteNumbers = { visitors: null, visitors_why: null, search: null, search_why: null, health: null, health_why: null };
    // visitors
    if (s.edition === 'monitor') n.visitors_why = 'no_counter';
    else if (!live) n.visitors_why = 'not_live';
    else if (i.counterOff.has(s.id)) n.visitors_why = 'counter_off';
    else if (!i.visitsReady) n.visitors_why = 'not_ready';
    else if (!i.visits) n.visitors_why = 'unavailable';
    else {
      const v = vBy.get(s.id);
      if (!v || v.failed) n.visitors_why = 'unavailable';   // its own read didn't answer: never a zero
      else n.visitors = { value: Number(v.visitors) || 0, prior: Number(v.prior) || 0 };
    }
    // Google clicks (kept per client)
    if (!i.connected) n.search_why = 'unavailable';
    else if (!i.connected.has(s.id)) n.search_why = 'not_connected';
    else if (!i.clicks) n.search_why = 'unavailable';
    else {
      const cid = String(s.client_id || '');
      const value = cBy.get(`${cid}|${i.month}`);
      const prior = cBy.get(`${cid}|${i.prior}`);
      if (value === undefined) n.search_why = 'waiting';
      else n.search = { value, prior: prior === undefined ? null : prior };
    }
    // health: today's (else yesterday's) against the day nearest a month ago
    if (i.healthReady === false) n.health_why = 'not_ready';
    else if (!i.health) n.health_why = 'unavailable';
    else {
      const now = days.current.map((d) => hBy.get(`${s.id}|${d}`)).find(Boolean);
      const then = days.then.map((d) => hBy.get(`${s.id}|${d}`)).find(Boolean);
      if (!now) n.health_why = 'not_checked';
      else n.health = { score: Number(now.score) || 0, prior: then ? Number(then.score) || 0 : null, to_look_at: (Number(now.critical) || 0) + (Number(now.warning) || 0), day: String(now.day).slice(0, 10), prior_day: then ? String(then.day).slice(0, 10) : null };
    }
    // builder item 380: Google's speed score, for a site we host once it is published, and for a
    // watched site on its own host (its address is what is tested)
    if (i.speeds !== undefined) {
      const sp = sBy.get(s.id);
      if (s.edition !== 'monitor' && !live) { n.speed = null; n.speed_why = 'not_live'; }
      else if (i.speedReady === false) { n.speed = null; n.speed_why = 'not_ready'; }
      else if (i.speeds === null) { n.speed = null; n.speed_why = 'unavailable'; }
      else if (!sp) { n.speed = null; n.speed_why = 'not_checked'; }
      else { n.speed = { phones: sp.phones === null ? null : Number(sp.phones), computers: sp.computers === null ? null : Number(sp.computers), at: String(sp.measured_at) }; n.speed_why = null; }
    }
    out[s.id] = n;
  }
  return out;
}

const rowsOf = <T,>(q: unknown): T[] | null => (q && (q as { ok?: boolean }).ok && Array.isArray((q as { json?: unknown }).json)) ? (q as { json: T[] }).json : null;

// the function and the table aren't there before their migrations: PostgREST says 404 (PGRST202, PGRST205)
const missing = (q: { status?: number; text?: string } | null | undefined) => !!q && (q.status === 404 || /PGRST20[25]|42P01|42883/.test(String(q.text || '')));
/** Builder item 459: each site's visits in the window and the window before, counted in the
 *  database (presence_visit_stats, 0194), a few sites at a time. `ready` is false when the
 *  function isn't there; a site whose read failed is marked, so it says "Couldn't read". */
export const VISIT_READS_AT_ONCE = 6;
export async function windowVisits(siteIds: string[], w: { startIso: string; priorStartIso: string; endIso: string }): Promise<{ rows: VisitWindowRow[]; ready: boolean }> {
  const rows: VisitWindowRow[] = [];
  let ready = true, next = 0;
  const worker = async () => {
    while (next < siteIds.length) {
      const id = siteIds[next++];
      const r = await svc('rpc/presence_visit_stats', { method: 'POST', body: JSON.stringify({ p_site_id: id, p_start: w.startIso, p_now: w.endIso, p_prior_start: w.priorStartIso }) }).catch(() => null);
      if (r && r.ok && r.json && typeof r.json === 'object') {
        const j = r.json as { visitors?: unknown; prior_visitors?: unknown };
        rows.push({ site_id: id, visitors: Number(j.visitors) || 0, prior: Number(j.prior_visitors) || 0 });
      } else {
        if (missing(r as { status?: number; text?: string } | null)) ready = false;
        rows.push({ site_id: id, visitors: 0, prior: 0, failed: true });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(VISIT_READS_AT_ONCE, siteIds.length) }, () => worker()));
  return { rows, ready };
}

/** GET /agency/site-numbers, or null when the route is someone else's. `only` (?site=) reads
 *  that one site of the studio's (its Overview shows the same visits as its card). */
export async function handleSiteNumbers(route: string, method: string, member: AgencyMember, cors: Record<string, string>, nowIso = new Date().toISOString(), only?: string | null): Promise<Response | null> {
  if (route !== '/agency/site-numbers' || method !== 'GET') return null;
  if (!can(member.role, 'read')) return json({ error: 'forbidden', message: 'Your role can’t see this.' }, 403, cors);
  const m = monthsCompared(nowIso);
  const vw = visitWindows(nowIso);
  // item 459: the visits are the last 30 days, said so; Google's clicks stay whole months (it keeps no other)
  const head = { month: m.month, prior_month: m.prior, month_label: m.label, prior_label: m.priorLabel, visits_label: vw.label, visits_prior_label: vw.priorLabel, visits_days: VISIT_DAYS };
  let ids = (await agencySiteIds(member.agency_id)).filter((x) => UUID_RE.test(String(x)));
  if (only) ids = ids.filter((x) => x === String(only).toLowerCase());   // only one of the studio's own sites; any other id reads nothing
  if (!ids.length) return json({ data: {}, ...head, partial: false }, 200, cors);
  const IN = `in.(${ids.join(',')})`;
  const soft = () => ({ ok: false, status: 0, json: null as unknown });
  const days = healthDays(nowIso);
  const [siteQ, setQ, connQ, healthQ, speedQ] = await Promise.all([
    svc(`presence_sites?id=${IN}&select=id,client_id,edition,status,last_published_at&limit=1000`).catch(soft),
    svc(`presence_settings?site_id=${IN}&visit_counter=is.false&select=site_id&limit=1000`).catch(soft),
    svc(`presence_connections?site_id=${IN}&provider_key=eq.google_search_console&status=eq.connected&select=site_id&limit=1000`).catch(soft),
    svc(`presence_health_days?site_id=${IN}&day=in.(${[...days.current, ...days.then].join(',')})&select=site_id,day,score,critical,warning&limit=1000`).catch(soft),
    // builder item 380: each site's newest scored run of Google's speed test, the last 60 days
    svc(`presence_speed_scores?site_id=${IN}&measured_at=gte.${encodeURIComponent(new Date(Date.parse(nowIso) - 60 * 86_400_000).toISOString())}&or=(phones.not.is.null,computers.not.is.null)&select=site_id,phones,computers,measured_at&order=measured_at.desc&limit=2000`).catch(soft),
  ]);
  const read = rowsOf<SiteFacts>(siteQ);
  if (!read) return json({ data: {}, ...head, partial: true }, 200, cors);
  const asked = new Set(ids);
  const sites = read.filter((s) => asked.has(String(s.id)));   // only the sites asked for, whatever answered
  const clientIds = [...new Set(sites.map((s) => String(s.client_id || '')).filter((x) => UUID_RE.test(x)))];
  const counterOff = new Set((rowsOf<{ site_id: string }>(setQ) || []).map((r) => r.site_id));
  // visits are read only for the sites that have a counter of ours running: hosted, published once, counter on
  const counted = sites.filter((s) => s.edition !== 'monitor' && publishedOnce(s) && !counterOff.has(s.id)).map((s) => s.id);
  const [clickQ, vis] = await Promise.all([
    clientIds.length
      ? svc(`signals?client_id=in.(${clientIds.join(',')})&source=eq.gsc&metric=eq.search_clicks&period=in.(${m.month},${m.prior})&select=client_id,period,value&limit=1000`).catch(soft)
      : Promise.resolve({ ok: true, status: 200, json: [] as unknown }),
    windowVisits(counted, vw),
  ]);
  const conn = rowsOf<{ site_id: string }>(connQ);
  const healthReady = !missing(healthQ as { status?: number; text?: string });
  const data = foldSiteNumbers({
    sites, month: m.month, prior: m.prior, nowIso,
    counterOff,
    connected: conn ? new Set(conn.map((r) => r.site_id)) : null,
    visits: vis.rows, visitsReady: vis.ready,
    clicks: rowsOf<ClickMonth>(clickQ), health: rowsOf<HealthRow>(healthQ), healthReady,
    speeds: rowsOf<SpeedRow>(speedQ), speedReady: !missing(speedQ as { status?: number; text?: string }),
  });
  const partial = [setQ, connQ, clickQ].some((q) => (q as { ok?: boolean }).ok === false) || (vis.ready && vis.rows.some((r) => r.failed)) || (healthReady && !(healthQ as { ok?: boolean }).ok);
  const drops = await siteDrops(sites, data, nowIso).catch(() => ({}));
  return json({ data, ...head, partial, drops }, 200, cors);
}

/** Builder list item 219: why visits fell, for the sites that fell enough to say. */
export const DROPS_READ_MAX = 12;
async function siteDrops(sites: SiteFacts[], data: Record<string, SiteNumbers>, nowIso: string): Promise<Record<string, VisitDrop>> {
  // item 459: the visits compared are the last 30 days and the 30 before; Google's searches, whole months
  const months = lastWholeMonths(nowIso), vw = visitWindows(nowIso);
  const w = { startIso: vw.startIso, endIso: vw.endIso, priorStartIso: vw.priorStartIso, month: months.month, prior: months.prior, priorLabel: vw.priorLabel };
  const fell = sites.filter((s) => { const v = data[s.id]?.visitors; return !!v && !!visitDrop({ now: v.value, was: v.prior, wasLabel: w.priorLabel, sourcesNow: null, sourcesWas: null }); })
    .sort((a, b) => (data[a.id].visitors!.value - data[a.id].visitors!.prior) - (data[b.id].visitors!.value - data[b.id].visitors!.prior))
    .slice(0, DROPS_READ_MAX);
  if (!fell.length) return {};
  const names = rowsOf<{ site_id: string; business_name: string }>(await svc(`presence_identity?site_id=in.(${fell.map((s) => s.id).join(',')})&select=site_id,business_name&limit=100`).catch(() => null)) || [];
  const nameOf = new Map(names.map((r) => [r.site_id, r.business_name]));
  const out: Record<string, VisitDrop> = {};
  await Promise.all(fell.map(async (s) => {
    const v = data[s.id].visitors!;
    const d = await readVisitDrop(s, { startIso: w.startIso, endIso: w.endIso, priorStartIso: w.priorStartIso, month: w.month, prior: w.prior, wasLabel: w.priorLabel, name: nameOf.get(s.id) || null, now: v.value, was: v.prior }).catch(() => null);
    if (d) out[s.id] = d;
  }));
  return out;
}
