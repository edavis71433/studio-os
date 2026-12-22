// ── Builder list item 47 (Nov 2026): a busy day of visitors, said once ────────
// Once a day, for every live hosted site: if yesterday's page views were at least
// three times a usual day (the average of the seven days before it, with at least
// three of them having any) and at least twenty, raise one `traffic_spike` notice,
// an UPDATE on the ONE notice model (period day:<date>, so it can never repeat).
// The studio's bell names the site; the owner's bell says "your website". No push:
// good news can wait for the next look. The counting is pure and tested.
// Nov 2026 review (server findings 5, 8, 9): the words say "page views", which is
// what is counted; the week is read in full pages (a cut-off or failed read says
// nothing); and the check runs only in the first hour of the UTC day (it used to
// re-read a week 96 times).
// Builder item 735 (review F478): the day is the site's own. That hour is 4 PM in Burbank,
// where London's yesterday was mostly today; and the words name the day, so they stay right
// for whoever reads them tomorrow.
// Nov 12 2026: the tick's sweepIssues reads ANY false value as a failure, so the
// result's informational flags are `skipped_*` and only ever true, and a read that
// fails is counted in `failures`. A bare `truncated: false` had marked every tick
// since Nov 10 failed (the digest's `sent: false` bug again).
import { svc, readAll } from '../lib/db.ts';
import { raiseNotice } from '../lib/notice.ts';
import { siteOrigin } from '../lib/site.ts';
import { localClock, studioZones, STUDIO_DEFAULT_TZ } from '../lib/studio_clock.ts';
import { knownTimeZone, wallToUtc } from '../lib/zoned_time.ts';
import { shortDate } from '../agency/needs_dates.ts';

export const SPIKE_MIN_VIEWS = 20;
export const SPIKE_RATIO = 3;
export const SPIKE_MIN_DAYS = 3;
const VISITS_PAGE = 1000, VISITS_PAGES = 50;   // every page or none; past 50,000 page views in eight days the check says nothing
export const SPIKE_RUN_HOURS = 1;               // runs only in the first hour of the UTC day (the */15 tick gives it four tries)

export interface VisitRow { site_id: string; ts: string }
export interface Spike { site_id: string; yesterday: number; usual: number; ratio: number }

/** `n` days before a YYYY-MM-DD day. */
export function daysBefore(day: string, n: number): string {
  const t = Date.parse(day + 'T00:00:00Z');
  return new Date(t - n * 86_400_000).toISOString().slice(0, 10);
}
/** When each of the eight days ending with `day` starts, and when the last one ends, on the clock in `tz`. */
const dayStarts = (day: string, tz: string): number[] => Array.from({ length: 9 }, (_, i) => wallToUtc(Date.parse(daysBefore(day, 7 - i)), tz));

/** Pure: which sites had a spike on `day`, from page-view rows covering the eight
 *  days ending with it, midnight to midnight in `tz`. A site with fewer than three
 *  earlier days of any visits has no "usual" yet, so it never spikes. */
export function spikeSites(rows: VisitRow[], day: string, tz = STUDIO_DEFAULT_TZ): Spike[] {
  const starts = dayStarts(day, tz);
  const perSite = new Map<string, { today: number; days: Map<number, number> }>();
  for (const r of rows) {
    const t = Date.parse(r.ts), d = starts.findLastIndex((at) => at <= t);   // 7 is the day itself, 8 past its end
    const s = perSite.get(r.site_id) || { today: 0, days: new Map() };
    if (d === 7) s.today++;
    else if (d >= 0 && d < 7) s.days.set(d, (s.days.get(d) || 0) + 1);
    perSite.set(r.site_id, s);
  }
  const out: Spike[] = [];
  for (const [site_id, s] of perSite) {
    if (s.today < SPIKE_MIN_VIEWS || s.days.size < SPIKE_MIN_DAYS) continue;
    const usual = [...s.days.values()].reduce((a, b) => a + b, 0) / 7;   // a quiet day counts as zero
    if (usual <= 0 || s.today < usual * SPIKE_RATIO) continue;
    out.push({ site_id, yesterday: s.today, usual: Math.round(usual * 10) / 10, ratio: Math.round(s.today / usual) });
  }
  return out.sort((a, b) => b.ratio - a.ratio);
}

/** The words for one spike, for the owner's bell (the studio's bell adds the site's name). */
export function spikeWords(sp: Spike, host: string | null, day: string): { headline: string; body: string } {
  return {
    headline: `A busy day: ${sp.yesterday} page views on ${shortDate(day)}`,
    body: `That’s about ${sp.ratio} times a usual day${host ? ` for ${host}` : ''}. See where they came from on Analytics.`,
  };
}

/** The daily job. Each site's own yesterday; sites that are live and hosted here. */
export async function runTrafficSpikes(limit = 200, nowIso = new Date().toISOString()): Promise<{ sites: number; spikes: number; skipped_not_due?: true; skipped_truncated?: true; failures?: number }> {
  if (new Date(nowIso).getUTCHours() >= SPIKE_RUN_HOURS) return { sites: 0, spikes: 0, skipped_not_due: true };
  const sitesQ = await svc(`presence_sites?status=eq.live&edition=neq.monitor&client_id=not.is.null&select=id,client_id,custom_domain,netlify_site_id&order=last_published_at.desc.nullslast&limit=${limit}`);
  if (!sitesQ.ok || !Array.isArray(sitesQ.json)) return { sites: 0, spikes: 0, failures: 1 };   // round nine, R1: a failed read is a fault, not "no sites"
  const sites = sitesQ.json as Array<{ id: string; client_id: string; custom_domain: string | null; netlify_site_id: string | null }>;
  if (!sites.length) return { sites: 0, spikes: 0 };
  // the sites on each clock, and the yesterday they share; a clock that can't be read is a fault, never a guess
  const zones = await studioZones(sites.map((s) => s.id)).catch(() => null);
  if (!zones) return { sites: sites.length, spikes: 0, failures: 1 };
  const clocks = new Map<string, Set<string>>();
  for (const s of sites) {
    const own = zones.get(s.id) || '', tz = knownTimeZone(own) ? own : STUDIO_DEFAULT_TZ;
    clocks.set(tz, (clocks.get(tz) || new Set()).add(s.id));
  }
  const yesterday = (tz: string) => daysBefore(localClock(tz, Date.parse(nowIso)).ymd, 1);
  const edges = [...clocks.keys()].flatMap((tz) => dayStarts(yesterday(tz), tz));
  const from = new Date(Math.min(...edges)).toISOString(), to = new Date(Math.max(...edges)).toISOString();
  const ids = sites.map((s) => s.id).join(',');
  // builder item 679 (F82): pages in an order that never ties (ts, then id), so no page view is counted twice or missed
  const vq = await readAll<VisitRow>(`presence_visits?site_id=in.(${ids})&kind=eq.pageview&ts=gte.${from}&ts=lt.${to}&select=site_id,ts`, { order: 'ts.asc', what: 'page views', max: VISITS_PAGE * VISITS_PAGES }).then((x) => ({ rows: x.rows, truncated: x.cut })).catch(() => null);
  // a failed page, or past the bound, means some days are missing, so "usual" would
  // read wrong and ordinary days could look busy: say nothing rather than something wrong.
  // A failed read is a real fault the watchdog should see; a cut-off read is only too much to count.
  if (!vq) return { sites: sites.length, spikes: 0, failures: 1 };
  if (vq.truncated) return { sites: sites.length, spikes: 0, skipped_truncated: true };
  const rows = vq.rows as VisitRow[];
  let spikes = 0;
  for (const [tz, own] of clocks) for (const sp of spikeSites(rows.filter((r) => own.has(r.site_id)), yesterday(tz), tz)) {
    const site = sites.find((s) => s.id === sp.site_id); if (!site) continue;
    const host = siteOrigin(site).replace(/^https:\/\//, '') || null;   // the site's own domain, else its hosted name (lib/site.ts; never netlify_site_id)
    const day = yesterday(tz), w = spikeWords(sp, host, day);
    const fresh = await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'traffic_spike', period: `day:${day}`, headline: w.headline, body: w.body, push: false });
    if (fresh) spikes++;
  }
  return { sites: sites.length, spikes };
}
