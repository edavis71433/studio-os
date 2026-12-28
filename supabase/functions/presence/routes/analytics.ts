// ── /analytics/* — Analytics Excellence (AN-1) ───────────────────────────────
// Plain-English understanding, composed from data the platform ALREADY stores.
// NO new engine, NO new AI (reads stored rows + pure composition only — AN-9),
// NO fabricated numbers (traffic/search are honestly marked "not measured yet"
// until a provider is connected — AN-4). Reuses Health Coach, Customer Journey,
// Business Moments, leads, publishing, and the agency portfolio rollup.
//   GET /analytics/dashboard  — the business dashboard (sales · your website)
//   GET /analytics/portfolio  — agency scope: who's growing / needs attention (AN-7)
import { loadStageLabels } from '../lib/stage_names.ts';
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { agencySiteIds, can, studioMember } from '../agency/auth.ts';
import { lazyRoutes } from '../lib/lazy.ts';   // builder item 761: only the studio's own overview needs its gather
const { sharedGather } = lazyRoutes(() => import('../agency/routes.ts'));
import { buildPortfolio, filterPortfolio } from '../agency/portfolio.ts';
import {
  portfolioInsights, websiteRows, foldPortfolioVisitors, PORTFOLIO_VISITS_CAP,
  searchReadinessState, hostingSurface, type Period,
} from '../analytics/compose.ts';
import { engagementOf, speedOf, type Engagement, type VisitAgg } from '../lib/visits.ts';
import { readSitesVisitors, readVisitStats, statsFromDb } from '../lib/visit_stats.ts';
import { agencySearchState, type GscMetrics } from '../analytics/search_perf.ts';
import { summarizePipeline, callerOffsetMinutes } from '../lib/sales_lifecycle.ts';
import { readCloseDates } from '../lib/deal_closes.ts';
import { dealsAtWorth } from '../lib/deal_worth.ts';   // sales item 493
import { UUID_RE } from '../lib/uuid.ts';
import { addressAway, awayHost } from '../lib/portal_address.ts';
import { dealsOfCustomerForStudio } from '../lib/customer_invoices.ts';   // sales items 395, 453
import { invoiceNotSent } from '../lib/money_state.ts';
import { callerOwnSiteId } from '../lib/studio_book.ts';
import type { Principal } from '../../_shared/auth.ts';
import {
  parseDashPeriod, parseDashDates, dashRange, priorMonthIso, weeklyBuckets, sourceShares,
  invoiceBuckets, recentWins, oldestAgeDays, priorPeriodStart, searchPagePath, DASH_WEEKS,
} from '../lib/analytics_dashboard.ts';

/** AN-3.1: top queries + pages for a period (from presence_search_terms).
 *  Exported so the client portal's website card (client_delivery.ts) reads the
 *  SAME terms the studio dashboard shows — the numbers must always agree. */
/** Sales item 231: how many of the sites Google can reach still need Search Console, counted out of those
 *  sites only ("1 of 4 published client" counted three drafts). Pure. */
export function connectSearchWords(notConnected: number, published: number): string {
  return `${notConnected} of ${published} published ${published === 1 ? 'site' : 'sites'} ${notConnected === 1 ? 'needs' : 'need'} Google Search Console connected`;
}

export async function readSearchTerms(clientId: string, period: string): Promise<{ queries: any[]; pages: any[] }> {
  if (!clientId || !period) return { queries: [], pages: [] };
  const r = await svc(`presence_search_terms?client_id=eq.${encodeURIComponent(clientId)}&period=eq.${encodeURIComponent(period)}&select=dimension,key,clicks,impressions,position&order=clicks.desc&limit=20`);
  const rows = Array.isArray((r as any).json) ? (r as any).json : [];
  return { queries: rows.filter((x: any) => x.dimension === 'query').slice(0, 5), pages: rows.filter((x: any) => x.dimension === 'page').slice(0, 5) };
}
/** The pages Google sends people to, for the per-page table: the path alone, since
 *  Search Console reports whole URLs and a table of one domain repeated says
 *  nothing. The same store the sync writes and the top terms read. */
// builder item 384: `by` 'impressions' reads the most seen first, for "Seen a lot, clicked little"
export async function readSearchPages(clientId: string, period: string, limit = 10, by: 'clicks' | 'impressions' = 'clicks'): Promise<Array<{ path: string; clicks: number; impressions: number }>> {
  if (!clientId || !period) return [];
  const r = await svc(`presence_search_terms?client_id=eq.${encodeURIComponent(clientId)}&period=eq.${encodeURIComponent(period)}&dimension=eq.page&select=key,clicks,impressions&order=${by === 'impressions' ? 'impressions' : 'clicks'}.desc&limit=${limit}`);
  const rows = Array.isArray((r as any).json) ? (r as any).json : [];
  return rows.map((x: any) => ({ path: searchPagePath(x.key), clicks: Number(x.clicks) || 0, impressions: Number(x.impressions) || 0 }));
}
import type { SiteRow } from '../lib/site.ts';
import { readSiteAsks, actionsOf } from '../lib/site_asks.ts';   // builder item 570

/** Read the Google Search Console metrics that already live in the shared `signals`
 *  table (source='gsc', keyed by client_id). No new store, no ingestion — reuse.
 *  Returns hasData:false honestly when there's none (the state everywhere today).
 *  `ok:false` marks a FAILED read (transient signals-table trouble) — distinct
 *  from "genuinely no data", so consumers never show a connect-CTA to a
 *  connected user just because one read hiccuped. */
export type GscRead = GscMetrics & { ok: boolean };
export async function readGsc(clientId: string | null | undefined): Promise<GscRead> {
  const empty: GscRead = { impressions: 0, clicks: 0, priorImpressions: null, priorClicks: null, ctr: null, position: null, period: '', hasData: false, totalImpressions: 0, totalClicks: 0, firstImpressionAt: null, firstSearchClickAt: null, ok: true };
  if (!clientId) return empty;
  const r = await svc(`signals?client_id=eq.${encodeURIComponent(clientId)}&source=eq.gsc&select=metric,value,period&order=period.desc&limit=48`);
  if (!(r as any).ok) return { ...empty, ok: false };
  const rows = Array.isArray((r as any).json) ? (r as any).json : [];
  if (!rows.length) return empty;
  const periodsAsc = ([...new Set(rows.map((x: any) => String(x.period)))] as string[]).sort();
  const cur = periodsAsc[periodsAsc.length - 1], prior = periodsAsc[periodsAsc.length - 2];
  const val = (period: string, metric: string): number | null => { const m = rows.find((x: any) => x.period === period && x.metric === metric); return m ? Number(m.value) : null; };
  const sum = (metric: string) => rows.filter((x: any) => x.metric === metric).reduce((a: number, x: any) => a + Number(x.value || 0), 0);
  const firstWith = (metric: string) => { const p = periodsAsc.find((per) => (val(per, metric) || 0) > 0); return p ? `${p}-01T00:00:00.000Z` : null; };
  return {
    impressions: val(cur, 'search_impressions') || 0,
    clicks: val(cur, 'search_clicks') || 0,
    priorImpressions: prior ? val(prior, 'search_impressions') : null,
    priorClicks: prior ? val(prior, 'search_clicks') : null,
    ctr: val(cur, 'search_ctr'),
    position: val(cur, 'avg_position'),
    period: cur, hasData: true,
    totalImpressions: sum('search_impressions'), totalClicks: sum('search_clicks'),
    firstImpressionAt: firstWith('search_impressions'), firstSearchClickAt: firstWith('search_clicks'),
    // oldest first: the trend line for a website whose visitors we can't count
    monthly: periodsAsc.map((period) => ({ period, clicks: val(period, 'search_clicks') || 0, impressions: val(period, 'search_impressions') || 0 })),
    ok: true,
  };
}

/** The Google Analytics numbers from the shared `signals` table (source='ga4',
 *  written monthly by ops/ga4_sync.ts — same period bucketing as GSC). These are
 *  GOOGLE'S numbers about pages we may not host: a different methodology from
 *  the first-party presence_visits beacon, so they surface as their own labeled
 *  block ("via Google Analytics") and are NEVER merged into first-party counts.
 *  ok:false marks a failed read — distinct from "genuinely no data yet". */
export type Ga4SignalsRead = { visitors: number | null; sessions: number | null; pageviews: number | null; period: string; hasData: boolean; ok: boolean };
export async function readGa4Signals(clientId: string | null | undefined): Promise<Ga4SignalsRead> {
  const empty: Ga4SignalsRead = { visitors: null, sessions: null, pageviews: null, period: '', hasData: false, ok: true };
  if (!clientId) return empty;
  const r = await svc(`signals?client_id=eq.${encodeURIComponent(clientId)}&source=eq.ga4&select=metric,value,period&order=period.desc&limit=12`);
  if (!(r as any).ok) return { ...empty, ok: false };
  const rows = Array.isArray((r as any).json) ? (r as any).json : [];
  if (!rows.length) return empty;
  const period = String(rows[0].period);
  const val = (metric: string): number | null => { const m = rows.find((x: any) => x.period === period && x.metric === metric); return m ? Number(m.value) : null; };
  return { visitors: val('visitors'), sessions: val('sessions'), pageviews: val('pageviews'), period, hasData: true, ok: true };
}

const periodDays = (p: Period) => (p === 'week' ? 7 : 30);
/** A site's visit numbers over the last week or 30 days, with the same span before it
 *  (for the trend). The health and insights pages read it.
 *  Item 207: counted in the database (lib/visit_stats.ts). It used to fetch the rows
 *  with a 5,000 cap that one read can't reach (1,000 come back), so a site with more
 *  than 1,000 rows in the two spans was understated with nothing to say so.
 *  A failed read is an empty result, as before: those pages then say nothing of visits.
 *  `truncated` is only ever true before migration 0194, past 50,000 rows; consumers
 *  drop the trend clause then rather than state one from a short count (AN-4). */
export async function loadVisitAgg(siteId: string, period: Period, nowMs: number): Promise<VisitAgg> {
  const span = periodDays(period) * 86_400_000;
  const stats = await readVisitStats(siteId, { startMs: nowMs - span, priorStartMs: nowMs - 2 * span, nowMs }).catch(() => null);
  return (stats || statsFromDb(null)).agg;
}

const arr = (r: { json?: unknown }): any[] => (Array.isArray((r as { json?: unknown[] }).json) ? (r as { json: any[] }).json : []);

/** List item 157: the dashboard's buttons and time on page, from their own read, this period
 *  only; nothing when that read failed (before migration 0156, say). */
function engagementFrom(r: unknown, startMs: number, endMs = Infinity): { buttons?: Engagement['buttons']; time_on_page?: Engagement['time'] } {
  if (!(r && (r as { ok?: boolean }).ok)) return {};
  const e = engagementOf(arr(r as { json?: unknown }).filter((v) => { const t = Date.parse(String(v.ts || '')); return t >= startMs && t < endMs; }));
  return { buttons: e.buttons, time_on_page: e.time };
}

/** Are the traffic/search providers actually connected? (Both are live now —
 *  GSC since AN-3.1, GA4 since the visitor-numbers build; when nothing is
 *  connected this is honestly false and Analytics says so, never a fake number.) */
async function connectionState(siteId: string): Promise<{ ga: boolean; gsc: boolean }> {
  const r = await svc(`presence_connections?site_id=eq.${siteId}&select=provider_key,status`);
  const live = new Set(arr(r).filter((c) => ['connected', 'verified', 'active'].includes(String(c.status))).map((c) => c.provider_key));
  return { ga: live.has('google_analytics'), gsc: live.has('google_search_console') };
}

// Bug hunt H10 (Nov 10): GET /analytics, the old plain-English home, is gone. No page had
// asked for it since the dashboard (/analytics/dashboard) and the portfolio replaced it, and
// it made a dozen reads for nobody. readGsc, readSearchTerms and readSearchPages stay: the
// dashboard and the client portal use them.


export async function handleAnalyticsPortfolio(jwt: string, cors: Record<string, string>, principal?: { studioWant?: string | null }) {
  const member = await studioMember({ jwt, studioWant: principal?.studioWant });   // builder 784a: the studio this tab works in
  if (!member) return json({ error: 'not_agency', message: 'Analytics across clients is for studio accounts.' }, 403, cors);
  if (!can(member.role, 'read')) return json({ error: 'forbidden', message: 'You don’t have access to the portfolio.' }, 403, cors);
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  // batch B (final pass, Nov 8): the site list and the gather side by side, and
  // the gather shared with any portfolio read arriving at the same moment
  const [allIds, input] = await Promise.all([agencySiteIds(member.agency_id), sharedGather(member.agency_id, nowIso)]);
  const ownSites = new Set(input.links.filter((l) => l.studio_own === true).map((l) => String(l.site_id)));   // builder item 629: the studio's own site is no customer
  const siteIds = allIds.filter((x) => !ownSites.has(String(x)));
  if (!siteIds.length) return json({ data: { headline: 'No customers yet.', insights: [] } }, 200, cors);
  // SS7 fix (review-confirmed): gather() is deliberately UNFILTERED (archived
  // links included, for /agency/portfolio?archived=true) — but THIS band must
  // count the SAME clients as client_count (agencySiteIds, active-only) and the
  // /agency/portfolio rollup (archived excluded by default). filterPortfolio's
  // default drops archived, so "Sites live" can never exceed "Clients" and an
  // archived client's waiting leads never raise "Needs attention" here.
  const portfolio = filterPortfolio(buildPortfolio(input), {});
  // AN-2.4: per-client visitor counts (the last 30 days since item 459) — one bounded query, aggregated
  // in code; reuses the same visits store (no duplicate aggregation).
  // Cap honesty (AN-4): the read is ORDERED ts.desc —
  // past PostgREST's cap an UNORDERED read returns an ARBITRARY subset (lib/
  // db.ts: the correctness cliff), so at worst this is the deterministic
  // "most recent 20k". Even so, a truncated read undercounts unpredictably per
  // site — foldPortfolioVisitors raises `truncated` and the payload carries it
  // (visitors_truncated below) so the page stops presenting the column as exact.
  const sinceIso = new Date(nowMs - 7 * 86_400_000).toISOString();
  // builder item 459: visits over the last 30 days, the window Sites and a site's Overview show (it was this week)
  const visitsSinceIso = new Date(nowMs - 30 * 86_400_000).toISOString();
  // Bug hunt H7 (Nov 10): the reads that need only the site ids go together, then the two
  // that need the client ids. They used to run one after another, six round trips in a row.
  const [vr, sitesR, gscConnR, extR, failedR] = await Promise.all([
    // item 207: counted in the database; before migration 0194 (null) the capped read below stands in
    readSitesVisitors(siteIds, visitsSinceIso).then((counted) => counted
      ? { ok: true, counted, json: null as unknown }
      : svc(`presence_visits?site_id=in.(${siteIds.join(',')})&kind=eq.pageview&ts=gte.${visitsSinceIso}&select=site_id,visitor_hash&order=ts.desc&limit=${PORTFOLIO_VISITS_CAP}`)
        .then((r) => ({ ok: r.ok, counted: null as Record<string, number> | null, json: r.json as unknown }))),
    svc(`presence_sites?id=in.(${siteIds.join(',')})&select=id,client_id,last_published_at,edition,custom_domain`),
    svc(`presence_connections?site_id=in.(${siteIds.join(',')})&provider_key=eq.google_search_console&select=site_id,status`),
    svc(`presence_monitor_connections?site_id=in.(${siteIds.join(',')})&select=site_id,domain`),
    svc(`presence_publishes?site_id=in.(${siteIds.join(',')})&status=eq.failed&completed_at=gte.${sinceIso}&select=site_id&limit=2000`),
  ]);
  // The stand-in read returns 1,000 rows at most, so its cap (20,000) could never be met:
  // a full page is what says "cut short" there. The database's count is never cut short.
  const { visitorsBySite: perSiteVisitors, truncated: visitorsTruncated } = vr.counted
    ? { visitorsBySite: vr.counted, truncated: false }
    : (({ visitorsBySite, truncated }) => ({ visitorsBySite, truncated: truncated || arr(vr).length >= 1000 }))(foldPortfolioVisitors(arr(vr)));
  const { headline, insights } = portfolioInsights(
    // truncated ⇒ per-site attribution is unknown — visitor-derived insight
    // cards ("Getting visitors" / "Traffic, no inquiries") are SUPPRESSED via
    // visitors:0 (their >0 gates) rather than composed from subset counts, so
    // the cards can never contradict the page's — column (say less, never wrong).
    (portfolio || []).map((c: any) => ({ name: c.name, leads_waiting: c.leads_waiting, unpublished_changes: c.unpublished_changes, last_published_at: c.last_published_at, attention: c.attention, visitors: visitorsTruncated ? 0 : (perSiteVisitors[String(c.site_id)] || 0) })),
    nowMs,
  );

  // AN-3 (§Agency): per-client search state from the shared `signals` table — who's
  // growing/falling on Google, and who hasn't connected Search Console. Reuses the
  // portfolio; one site→client map + one signals query (no duplicate dashboard).
  const sites = arr(sitesR);
  const clientIds = sites.map((s) => s.client_id).filter(Boolean);
  const [gscR, entR] = clientIds.length ? await Promise.all([
    svc(`signals?client_id=in.(${clientIds.join(',')})&source=eq.gsc&metric=eq.search_impressions&select=client_id,value,period&order=period.desc&limit=2000`),
    svc(`presence_entitlements?client_id=in.(${clientIds.join(',')})&product=eq.presence&select=client_id,status`),
  ]) : [{ json: [] }, { json: [] }];
  const gscRows = arr(gscR);
  const byClient = new Map<string, any[]>();
  for (const r of gscRows) { const a = byClient.get(r.client_id) || []; a.push(r); byClient.set(r.client_id, a); }
  const stateFor = (clientId: string) => {
    const rows = byClient.get(clientId) || [];
    if (!rows.length) return 'not_connected';
    const periods = ([...new Set(rows.map((x: any) => String(x.period)))] as string[]).sort().reverse();
    const cur = Number(rows.find((x) => x.period === periods[0])?.value || 0);
    const prior = periods[1] ? Number(rows.find((x) => x.period === periods[1])?.value || 0) : null;
    return agencySearchState({ impressions: cur, clicks: 0, priorImpressions: prior, priorClicks: null, ctr: null, position: null, period: periods[0], hasData: true, totalImpressions: cur, totalClicks: 0, firstImpressionAt: null, firstSearchClickAt: null });
  };
  // ── The order of operations, told honestly (AN-3.1 follow-up) ───────────────
  // The old band inferred exactly two states from the presence/absence of
  // `signals` rows: "connected" or "connect Search Console". Both of the states
  // in between were being nagged with the wrong step.
  //
  //   NO_DOMAIN — we DON'T host this client's website (monitor edition) and no
  //               address has been recorded. This band used to read the absent
  //               last_published_at as "still a draft" and tell Eric to publish
  //               — but an established site at the client's own domain has
  //               nothing to publish, and Search Console reports on a verified
  //               DOMAIN property regardless of who hosts it. The only real
  //               blocker is that we don't know the domain yet.
  //   DRAFT     — a site WE host that has never been published. Search Console
  //               cannot report on a page Google has never been able to crawl,
  //               and lib/gsc.ts queries the PREVIOUS FULL CALENDAR MONTH, so
  //               connecting a draft today fetches a month in which nothing was
  //               live. Publishing comes first — for the sites we publish.
  //   WAITING   — genuinely connected (presence_connections says so — the old
  //               code never read that table at all), but no month has landed
  //               yet. A real connection was being nagged to "connect Search
  //               Console" for weeks.
  //   NOT_CONN. — ready to connect (published-and-hosted, or external with a
  //               known domain), and nothing is connected. The ask is right.
  const gscConnected = new Set(
    arr(gscConnR)
      .filter((c: any) => ['connected', 'verified', 'active'].includes(String(c.status)))
      .map((c: any) => String(c.site_id)),
  );
  // The external addresses, in one batched read; one on its own host is where the one rule says (builder item 1120)
  const extOf = new Map(arr(extR).map((c: any) => [String(c.site_id), c] as [string, any]));
  const nameOf = (siteId: string) => String((portfolio || []).find((c: any) => String(c.site_id) === String(siteId))?.name || 'this client');
  const counts = { no_domain: 0, draft: 0, waiting: 0, not_connected: 0, growing: 0, falling: 0, steady: 0 } as Record<string, number>;
  const noDomainSites: any[] = [], draftSites: any[] = [], waitingSites: any[] = [], notConnectedSites: any[] = [];
  for (const s of sites) {
    const st = stateFor(s.client_id);
    if (st === 'not_connected') {
      // no numbers yet — but WHY there are none is four different situations
      const readiness = searchReadinessState({
        hosted: s.edition !== 'monitor',
        lastPublishedAt: s.last_published_at || null,
        externalDomain: awayHost(s, extOf.get(String(s.id))) || null,
        gscConnected: gscConnected.has(String(s.id)),
        hasData: false,
      });
      if (readiness === 'no_domain' && !extR.ok) continue;   // its address couldn't be read just now: that isn't "no address on file"
      if (readiness === 'no_domain') { counts.no_domain++; noDomainSites.push(s); continue; }
      if (readiness === 'draft') { counts.draft++; draftSites.push(s); continue; }
      if (readiness === 'waiting') { counts.waiting++; waitingSites.push(s); continue; }
      counts.not_connected++; notConnectedSites.push(s); continue;
    }
    counts[st]++;
  }
  // One link per client — never a CTA that points nowhere. `href`/`cta` stay set
  // to the FIRST client so an older page (which knows nothing of `sites`) still
  // lands somewhere that can act; the shipped '/agency.html' fallback could not,
  // since Studio has no Search Console affordance at all.
  const linksFor = (rows: any[], path: (id: string) => string, verb: string) => rows.slice(0, 8).map((s: any) => ({
    id: String(s.id), name: nameOf(s.id), href: path(String(s.id)), cta: `${verb} ${nameOf(s.id)}`,
  }));
  const searchInsightsAgency: any[] = [];
  // sales item 231: "1 of 4 published client" counted the drafts too; only the sites Google can reach count
  const published = siteIds.length - counts.draft - counts.no_domain;
  if (counts.growing) searchInsightsAgency.push({ key: 'search_growing', title: 'Rising on Google', sentence: `${counts.growing} ${counts.growing === 1 ? 'site is' : 'sites are'} getting seen more on Google lately.`, number: counts.growing, tone: 'good' });
  if (counts.falling) searchInsightsAgency.push({ key: 'search_falling', title: 'Losing visibility', sentence: `${counts.falling} ${counts.falling === 1 ? 'site is' : 'sites are'} being seen less on Google — worth a fresh update.`, number: counts.falling, tone: 'attention' });
  if (counts.no_domain) {
    const links = linksFor(noDomainSites, (id) => `/presence.html?client=${encodeURIComponent(id)}#monitor`, 'Add the website for');
    searchInsightsAgency.push({
      key: 'search_no_domain', title: 'Tell us where their website is',
      sentence: `${counts.no_domain} of your ${siteIds.length} sites ${counts.no_domain === 1 ? 'is a website you don’t host' : 'are websites you don’t host'}, with no address on file. Google reports on a domain whoever hosts it — record the address and their search numbers start arriving. Nothing needs publishing.`,
      number: counts.no_domain, tone: 'neutral',
      sites: links, href: links[0]?.href, cta: links.length === 1 ? links[0].cta : 'Add the first address',
    });
  }
  if (counts.draft) {
    const links = linksFor(draftSites, (id) => `/presence.html?client=${encodeURIComponent(id)}#publish`, 'Publish');
    searchInsightsAgency.push({
      key: 'search_draft', title: 'Publish the site first',
      sentence: `${counts.draft} of ${siteIds.length} ${counts.draft === 1 ? 'site is' : 'sites are'} still a draft. Google can’t measure a site it has never been able to visit — publishing comes before Search Console, not after.`,
      number: counts.draft, tone: 'neutral',
      sites: links, href: links[0]?.href, cta: links.length === 1 ? links[0].cta : 'Publish the first one',
    });
  }
  if (counts.waiting) {
    const links = linksFor(waitingSites, (id) => `/connections.html?client=${encodeURIComponent(id)}`, 'Check');
    searchInsightsAgency.push({
      key: 'search_waiting', title: 'Connected — waiting on Google',
      sentence: `${counts.waiting} ${counts.waiting === 1 ? 'site is' : 'sites are'} connected to Search Console with no numbers yet. That’s normal: Google reports on whole past months, so the first figures land after the site has been live through one — expect a few weeks, not days. Nothing to do.`,
      number: counts.waiting, tone: 'neutral',
      sites: links, href: links[0]?.href, cta: links.length === 1 ? links[0].cta : 'Check the connections',
    });
  }
  if (counts.not_connected) {
    // Connecting Search Console is the STUDIO's setup job — a client never touches
    // it. Frame it as the operator's action and link straight to each client's
    // connections page, scoped. Never '/agency.html': `grep -c connections
    // agency.html` is 0, so that CTA landed somewhere that could not act.
    const links = linksFor(notConnectedSites, (id) => `/connections.html?client=${encodeURIComponent(id)}`, 'Connect');
    searchInsightsAgency.push({
      key: 'search_not_connected', title: 'Connect Search Console',
      sentence: connectSearchWords(counts.not_connected, published) + ` — connect it for them (it’s your setup, not theirs) to unlock their search numbers.`,
      number: counts.not_connected, tone: 'neutral',
      sites: links, href: links[0]?.href, cta: links.length === 1 ? links[0].cta : 'Connect the first one',
    });
  }

  // P2-F G4 — Studio WEBSITE OVERSIGHT (§2). Coarse per-client website health for
  // the agency, at the already-authorized site scope. Two bounded queries; reads
  // live (no customer data duplicated into the agency workspace); billing shown
  // only at the coarse plan-status level (never payment details).
  const failed7 = new Set(arr(failedR).map((r: any) => String(r.site_id)));
  const entRows = arr(entR);
  const planStatus = new Map(entRows.map((e: any) => [String(e.client_id), String(e.status)]));
  // SS7 seams: rows built by the PURE websiteRows (analytics/compose.ts) so the
  // active-only parity + additive site_id/visitors shape are fixture-pinned.
  // visitors reuses the perSite aggregation above; a FAILED visits read is
  // null per row (AN-4: never a fabricated 0).
  const websites = websiteRows(portfolio, {
    planBySite: Object.fromEntries(sites.map((s: any) => [String(s.id), planStatus.get(String(s.client_id)) || 'unknown'])),
    failedSites: [...failed7] as string[],
    visitorsBySite: (vr as any).ok ? perSiteVisitors : null,
  });
  const websiteInsights: any[] = [];
  const failedCount = websites.filter((w: any) => w.publish_failed).length;
  const blockedCount = websites.filter((w: any) => w.plan_status === 'paused' || w.plan_status === 'lapsed').length;
  if (failedCount) websiteInsights.push({ key: 'publish_failed', title: 'A publish needs attention', sentence: `${failedCount} ${failedCount === 1 ? 'client site' : 'client sites'} had a publish fail recently — worth a look.`, number: failedCount, tone: 'attention' });
  if (blockedCount) websiteInsights.push({ key: 'plan_blocked', title: 'A subscription needs attention', sentence: `${blockedCount} ${blockedCount === 1 ? 'client’s software subscription is' : 'clients’ software subscriptions are'} paused or ended — editing/publishing is limited until it’s resolved.`, number: blockedCount, tone: 'attention' });

  // visitors_truncated: ONE top-level marker for the whole bulk read (dropped
  // by JSON.stringify when false/undefined). Additive both ways: an old page
  // ignores it (numbers render as before — no worse than today); an old
  // function never sends it, so the new page renders numbers as exact.
  return json({ data: { headline, insights: [...insights, ...searchInsightsAgency, ...websiteInsights], websites, client_count: siteIds.length, visitors_truncated: visitorsTruncated || undefined } }, 200, cors);
}

// ── Slice 8: GET /analytics/dashboard — the Business dashboard summary ────────
// ONE read-only aggregate feeding analytics.html's two bands (Sales · Your
// website). Zero schema change: it reads presence_deals / form_submissions /
// support_requests / invoices / visits / gsc signals the platform already
// stores. A dashboard must render PARTIAL data — every aggregate is tolerant:
// a failed read yields `null` for that widget (the page shows its empty state),
// never a 500 for the whole board. Pure math lives in lib/analytics_dashboard.ts
// (+ summarizePipeline in lib/sales_lifecycle.ts) so tests can pin it.
export async function handleAnalyticsDashboard(req: Request, site: SiteRow, cors: Record<string, string>, principal?: Principal) {
  const sp = new URL(req.url).searchParams;
  let period = parseDashPeriod(sp.get('period'));
  // bug hunt H1: "won this month" on the caller's clock, as Pipeline counts it (item 104's ?tzo=)
  const tzo = callerOffsetMinutes(sp.get('tzo'));
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  // builder list item 175: the presets and two picked dates, their edges on the caller's clock;
  // picked dates that don't make a window are this month, which the page sees and doesn't show
  const dates = period === 'custom' ? parseDashDates(sp.get('from'), sp.get('to'), nowMs, tzo) : null;
  if (period === 'custom' && !dates) period = 'this_month';
  const { startMs, endMs, days } = dashRange(period, nowMs, { offsetMinutes: tzo, ...(dates || {}) });
  // a window that ended before now (yesterday, last week or month or year, some picked dates):
  // the reads stop at its end, and the 12-week lines end there too
  const closed = endMs < nowMs;
  const until = closed ? `&ts=lt.${new Date(endMs).toISOString()}` : '';
  const inWindow = (ms: number) => Number.isFinite(ms) && ms >= startMs && (!closed || ms < endMs);
  // one visits read serves the KPIs (period window), the 12-week line AND the
  // period before this one, for "up 12% on the period before"
  const priorStartMs = priorPeriodStart(period, startMs, endMs);

  const safe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
  const stageNamesP = loadStageLabels(site.id).catch(() => null);   // item 38 names; batch B: read with the others, not after

  // ── Whose sales are these? ───────────────────────────────────────────────────
  // Deals and invoices only ever live on the OPERATOR's agency site — sales.ts
  // says so in a comment ("Deals only ever live on agency sites"), the inserts
  // put them there, and 0086 calls site_id "the agency site that issued it". So
  // reading them as site_id = <the drilled client's site> can only ever return
  // nothing: every client drill-in showed "Open pipeline $0 · 0 open deals · No
  // invoices yet · No wins yet", forever, for structural reasons. A guaranteed
  // $0 is not an empty state, it is a false statement — Eric's Larkspur deal is
  // won AND converted, and the board said he had none.
  //
  // The join key already exists and is indexed: presence_deals.converted_client_id
  // (0074, UNIQUE) and presence_invoices.customer_client_id (0086:37) both point
  // at the CLIENT. So when scoped we read by client instead of by site, and the
  // band becomes what Eric expected it to be — the business dashboard FOR
  // Larkspur, showing the studio's actual sales relationship with Larkspur.
  //
  // Only for the studio inside this client: principal.scope, which index.ts sets
  // once lib/scope.ts has said this studio may open them (membership, role, the
  // client on its list, fail-closed). Everybody else gets the site_id read: a
  // client owner must never be handed the studio's deal record about them, and
  // an operator on their own site gets their whole pipeline exactly as before.
  const isScoped = !!principal?.scope && principal.scope.site_id === String(site.id);
  const clientId = String(site.client_id || '');
  // sales item 453: the asking studio's own book. Another studio's deals with the same client are that studio's
  const book = isScoped && clientId ? await callerOwnSiteId(String(principal?.jwt || ''), principal!) : '';
  // converted_*_id is the conversion link; customer_*_id is the billing link.
  // Both site variants are included because an upsell invoice may be addressed
  // to the workspace rather than the client record — a superset of the truth,
  // never a guess.
  // sales items 395, 453: and a job nobody has started, by the studio's rule (lib/customer_invoices.ts), with its invoices,
  // which don't carry their customer yet. Unread, both say they couldn't be read, never a smaller number.
  const theirs = isScoped && clientId ? await dealsOfCustomerForStudio(book, clientId) : [];
  const jobs = (theirs || []).map((d) => String(d.id)).join(',');
  const dealsQuery = isScoped && clientId
    ? `presence_deals?site_id=eq.${book}&or=(converted_client_id.eq.${clientId},converted_site_id.eq.${site.id}${jobs ? `,id.in.(${jobs})` : ''})&deleted_at=is.null&select=id,site_id,title,stage,expected_value_cents,converted_client_id,converted_at,updated_at&order=updated_at.desc&limit=2000`
    : `presence_deals?site_id=eq.${site.id}&deleted_at=is.null&select=id,site_id,title,stage,expected_value_cents,converted_client_id,converted_at,updated_at&order=updated_at.desc&limit=2000`;
  const WENT = 'stripe_url,first_sent_at,link_gen,processing_since';   // sales item 450: what says whether an invoice ever went (lib/money_state.ts)
  const invoicesQuery = isScoped && clientId
    ? `presence_invoices?site_id=eq.${book}&or=(customer_client_id.eq.${clientId},customer_site_id.eq.${site.id}${jobs ? `,deal_id.in.(${jobs})` : ''})&deleted_at=is.null&select=id,status,amount_cents,due_date,paid_at,refunded_cents,dispute_status,payment_for,${WENT}&order=created_at.desc&limit=1000`
    : `presence_invoices?site_id=eq.${site.id}&deleted_at=is.null&select=id,status,amount_cents,due_date,paid_at,refunded_cents,dispute_status,payment_for,${WENT}&order=created_at.desc&limit=1000`;

  // TRUTHFULNESS (AN-4): every capped read is ORDERED
  // newest-first, so hitting a cap means "the most recent N" — a deterministic,
  // honest subset — and the per-section truncated_* flags below let the page
  // say so instead of presenting a silent undercount as the whole story.
  // Do WE serve this website? A monitor-edition workspace watches a website the
  // client already had (0031); everything about what we can measure follows from
  // this one fact, so it is read, never assumed.
  const hosted = site.edition !== 'monitor';
  // The recorded external address matters in TWO shapes, not one: a monitor-
  // edition workspace (their site lives elsewhere, full stop) AND a hosted-
  // edition site that has never published — a rebuild-in-progress whose client
  // is already live at their own domain. For both, presence_monitor_connections
  // holds the one fact Search Console needs. Once a hosted site HAS published,
  // its own domain is the property (gscDomainFor puts custom_domain first) and
  // any stale record is ignored here.
  const needsExt = !(hosted && site.last_published_at);
  // Bug hunt H7 (Nov 10): the external address and the connection state ride in this first
  // batch (they need nothing it returns); they used to be two more round trips after it.
  const [dealsR, subsR, supR, invR, visitsR, gsc, engageR, speedR, extR, connState, asks] = await Promise.all([
    theirs ? safe(svc(dealsQuery)) : Promise.resolve(null),
    safe(svc(`presence_form_submissions?site_id=eq.${site.id}&spam=is.false&select=created_at,status&order=created_at.desc&limit=1000`)),
    safe(svc(`presence_support_requests?site_id=eq.${site.id}&deleted_at=is.null&status=in.(open,in_progress)&select=created_at&order=created_at.asc&limit=500`)),
    theirs ? safe(svc(invoicesQuery)) : Promise.resolve(null),
    // item 207: the period's numbers, the period before and the 12-week line, counted in the
    // database. The row read this replaces stopped at 1,000 rows and never said so.
    // item 175: a window that ended stops there, and its 12-week line ends there too
    safe(readVisitStats(site.id, { startMs, endMs: closed ? endMs : null, priorStartMs, weeks: DASH_WEEKS, nowMs: endMs })),
    safe(readGsc(site.client_id)),
    // list item 157: the presses with words and the pages' times, read on their own so they
    // never crowd visits out of the read above. Before migration 0156 this read fails, and
    // the page simply has nothing to say about buttons yet.
    safe(svc(`presence_visits?site_id=eq.${site.id}&ts=gte.${new Date(startMs).toISOString()}${until}&kind=in.(button,cta,phone,email,leave)&select=ts,kind,path,label,ms,visitor_hash&order=ts.desc&limit=5000`)),
    // list item 151: how fast pages showed for visitors, on its own read (it fails alone before 0160)
    safe(svc(`presence_visits?site_id=eq.${site.id}&ts=gte.${new Date(startMs).toISOString()}${until}&kind=eq.leave&lcp_ms=not.is.null&select=path,device,lcp_ms&order=ts.desc&limit=5000`)),
    needsExt ? addressAway(site) : null,   // builder item 1120: typed in either place
    safe(connectionState(site.id)),
    safe(readSiteAsks(site.id, startMs, closed ? endMs : null)),   // builder item 570: enquiries sent and bookings asked for, in this window
  ]);
  const externalDomain = extR?.host || null;
  const okRows = (r: unknown): any[] | null => (r && (r as { ok?: boolean }).ok ? arr(r as { json?: unknown }) : null);
  const dealRows = okRows(dealsR);
  const gscConnected = !!connState?.gsc;
  const readiness = searchReadinessState({
    hosted, lastPublishedAt: site.last_published_at || null, externalDomain,
    gscConnected, hasData: !!gsc?.hasData,
  });

  // What the first batch's answers lead to, side by side (H7): when each closed deal closed
  // (H1) and what each is worth (sales item 493), the search terms and pages, and the Google Analytics numbers.
  const dealSites = [...new Set((dealRows || []).map((d) => String(d.site_id || '')).filter((x) => UUID_RE.test(x)))];
  const wantTerms = !!gsc && gsc.ok && readiness !== 'no_domain' && readiness !== 'draft' && readiness !== 'waiting' && gsc.hasData;
  const [closes, deals, termsAndPages, g4] = await Promise.all([
    dealRows && dealSites.length
      ? readCloseDates(dealRows, `site_id=in.(${dealSites.join(',')})`)   // builder item 411: paged, newest first
      : Promise.resolve({ closedAt: {} as Record<string, string>, partial: false }),
    dealRows && dealSites.length ? dealsAtWorth(dealRows, `site_id=in.(${dealSites.join(',')})`) : Promise.resolve(dealRows),
    wantTerms ? Promise.all([safe(readSearchTerms(site.client_id || '', gsc!.period)), safe(readSearchPages(site.client_id || '', gsc!.period))]) : Promise.resolve(null),
    connState?.ga ? safe(readGa4Signals(site.client_id)) : Promise.resolve(null),
  ]);

  // ── Sales band ──
  // Bug hunt H1 (Nov 10): a win is dated by when it was won — its newest move into Won, the
  // date the Reports below use — never by its last edit, and its month is the caller's.
  let pipeline: unknown = null, won: unknown = null, recent_wins: unknown[] = [];
  if (deals) {
    const local = { offsetMinutes: tzo };
    const sum = summarizePipeline(deals, nowIso, undefined, local, closes.closedAt);
    const names = await stageNamesP;   // sales review item 38: the studio's own stage names
    pipeline = { open: sum.open, stages: names ? sum.by_stage.map((s) => ({ ...s, label: names[s.stage] || s.label })) : sum.by_stage };
    won = { this_month: sum.won_month, last_month: summarizePipeline(deals, priorMonthIso(nowMs, tzo), undefined, local, closes.closedAt).won_month };
    recent_wins = recentWins(deals, nowMs, 90, 6, closes.closedAt);
  }
  const subs = okRows(subsR);
  const enquiries = subs ? {
    count: subs.filter((s) => inWindow(Date.parse(s.created_at))).length,
    unanswered: subs.filter((s) => s.status === 'new').length,
    weekly: weeklyBuckets(subs.map((s) => s.created_at), endMs),
  } : null;
  const sup = okRows(supR);
  // H11: the read stops at 500 (oldest first), so 500 means "500 or more", said as such
  const support = sup ? { open: sup.length, ...(sup.length >= 500 ? { open_capped: true } : {}), oldest_age_days: oldestAgeDays(sup.map((s) => s.created_at), nowMs) } : null;
  const invs = okRows(invR)?.map((i) => ({ ...i, not_sent: invoiceNotSent(i) }));
  const invoices = invs ? invoiceBuckets(invs, new Date(nowMs - (tzo || 0) * 60_000).toISOString().slice(0, 10), startMs, closed ? endMs : Infinity) : null;   // sales item 345: overdue on the reader's own day

  // ── Website band ──
  const visits = visitsR;   // item 207: counted in the database for exactly this window (lib/visit_stats.ts)
  let traffic: unknown = null;
  if (visits) {
    const agg = visits.agg;
    traffic = {
      visitors: agg.visitors, pageviews: agg.pageviews,
      // null = no honest comparison exists (all time, or, before migration 0194 only, a
      // read cut short, where the older window is the part that fell off). The page then says nothing.
      prior_visitors: priorStartMs === null ? null : visits.priorVisitors,
      // item 570: actions are the taps and, first, the enquiries and booking requests (null when unread)
      ...actionsOf(agg.events.phone + agg.events.email + agg.events.cta, asks),
      top_pages: agg.topPages,
      pages: agg.pages,
      top_sources: sourceShares(agg.topSources, agg.visitors),
      ...(agg.sources.length > agg.topSources.length ? { sources: sourceShares(agg.sources, agg.visitors) } : {}),   // builder item 854: every source, when there are more than the five
      ai_sources: agg.aiAssistants,   // list item 153: who the "AI assistants" row is
      ...engagementFrom(engageR, startMs, closed ? endMs : Infinity),   // list item 157: buttons, and time on page
      ...(speedR && (speedR as { ok?: boolean }).ok ? { speed: (({ sentence, pages }) => ({ sentence, pages }))(speedOf(arr(speedR as { json?: unknown }))) } : {}),   // list item 151
      weekly: visits.weekly || [],
      has_data: agg.hasData,
      truncated: visits.truncated,
    };
  }
  // search states, in the order they actually happen:
  //   { unavailable }  — the signals read failed. NOT a connect prompt (AN-4).
  //   { no_domain }    — we DON'T host this website and nobody has told us where
  //                      it is. The previous gate read the absent
  //                      last_published_at as "still a draft" and told Eric to
  //                      publish — for a client with an established site at
  //                      their own domain there is nothing to publish, and
  //                      Search Console never cared who hosts it. The one real
  //                      blocker is that we don't know the domain.
  //   { draft }        — a site WE host that has never been published. Search
  //                      Console cannot report on a page Google has never
  //                      crawled, and lib/gsc.ts asks for the PREVIOUS FULL
  //                      CALENDAR MONTH, so connecting a draft today fetches a
  //                      month in which nothing was live. Still the right ask —
  //                      but only for a site we actually publish.
  //   { waiting }      — connected (presence_connections, which this handler
  //                      never read), no month landed yet. Honest lag, not a
  //                      missing connection.
  //   null             — ready to connect: either published-and-hosted, or an
  //                      external site whose domain we know.
  //   { clicks, … }    — real numbers.
  let search: unknown = null;
  if (!gsc || !gsc.ok || (readiness === 'no_domain' && extR?.unread)) search = { unavailable: true };
  else if (readiness === 'no_domain') {
    search = { no_domain: true, external: true, record_href: '/presence.html#monitor' };
  } else if (readiness === 'draft') {
    // `record_href` rides along so the page can offer the honest alternative:
    // a draft here does NOT always mean nothing is live anywhere — if the
    // client's site is already live on another platform, recording that
    // address (the same monitor-connection row) starts search numbers now.
    search = { draft: true, publish_href: '/presence.html#publish', record_href: '/presence.html#monitor' };
  } else if (readiness === 'waiting') {
    search = { waiting: true, external: !hosted, domain: externalDomain };
  } else if (gsc.hasData) {
    const [terms, searchPages] = termsAndPages || [null, null];
    search = {
      clicks: gsc.clicks, impressions: gsc.impressions, period: gsc.period,
      top_terms: (terms?.queries || []).map((q: any) => ({ term: String(q.key || ''), clicks: Number(q.clicks) || 0, impressions: Number(q.impressions) || 0 })),
      monthly: gsc.monthly || [],
      top_pages: searchPages || [],
    };
  }

  return json({ data: {
    period,
    // item 175: where the window starts and ends (end = now while it runs to today), and the
    // picked dates echoed back, so the page can say the dates and check it got what it asked
    window: { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), closed, ...(dates ? { from: dates.from, to: dates.to } : {}) },
    generated_at: nowIso,
    sales: {
      // `scope`: 'client' means the deals/invoices above are the ones ATTACHED to
      // this client (converted / billed), not the studio's whole pipeline. The
      // page says so, because "Open pipeline" means a different thing here and a
      // number whose meaning is ambiguous is barely better than a wrong one.
      // Enquiries and support stay site-scoped either way — those genuinely are
      // the client's own.
      scope: isScoped && clientId ? 'client' : 'studio',
      pipeline, won, enquiries, support, invoices, recent_wins,
      truncated_deals: !!deals && deals.length >= 2000,
      truncated_invoices: !!invs && invs.length >= 1000,
      truncated_enquiries: !!subs && subs.length >= 1000,
    },
    // `hosting` says plainly which of these numbers can exist at all, and why.
    // For a client whose website we don't serve, first-party visitor counts are
    // not "not measured yet" — they are structurally unavailable (our beacon is
    // only on pages we render), while search works perfectly. The page prints
    // the reason instead of a silent zero.
    //
    // `ga` — the connected-Google-Analytics numbers, present only when GA4 is
    // actually connected. has_data:true carries the latest synced month; the
    // page shows those with a "via Google Analytics" provenance label. NEVER
    // merged into `traffic`: the first-party beacon and Google's tag measure
    // differently, and a blended count would be a number nobody could trust.
    website: { traffic, search, ga: (() => {
      if (!connState?.ga) return null;
      if (!g4 || !g4.ok) return { connected: true, has_data: false, unavailable: true };
      return g4.hasData
        ? { connected: true, has_data: true, visitors: g4.visitors, sessions: g4.sessions, pageviews: g4.pageviews, period: g4.period, source: 'google_analytics' }
        : { connected: true, has_data: false };
    })(), hosting: hostingSurface({ hosted, externalDomain, domainVerified: !!extR?.proven }) },
  } }, 200, cors);
}
