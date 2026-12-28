// ── Google's speed test on each live site, weekly and after a publish (builder item 380) ──
// One chore of the 15-minute job (routes/system.ts, ops/chore_cadence.ts 'speed_scores'). Each run
// finds the live sites (published here, or watched on their own host with a known address), reads
// each one's newest run, and tests the one that needs it most (lib/speed_score.ts pickDue): a site
// published since its last test, once the new pages have settled, then a site never tested, then
// the one longest untested once a week has passed. A run that didn't finish is tried again after
// six hours, never every 15 minutes.
//
// The test is Google's free PageSpeed test, as a phone and as a computer at once. A key is
// optional: with PSI_KEY set the calls come from the studio's own quota, without it Google still
// answers a few a day, which one site a run is. One run takes 15 to 40 seconds, so a run tests one
// site (limit) and gives each call `budgetMs`. Before migration 0530 there is no table: the run
// skips and says so, and nothing is called.
import { svc, readAll, isReadFailed } from '../lib/db.ts';
import { liveAddress } from '../lib/search_visibility.ts';
import { pickDue, psiAddress, psiProblem, speedRun, SPEED_KEEP_DAYS, SPEED_LOOK_BACK_MS, type LatestRun, type SpeedReason, type SpeedSite } from '../lib/speed_score.ts';

/** The outside call and the clock; tests swap them. */
export const speedDeps = {
  fetch: (url: string, init: RequestInit) => fetch(url, init),
  now: () => Date.now(),
};

const PSI_BUDGET_MS = 50_000;
const rows = <T,>(r: unknown): T[] => (r && (r as { ok?: boolean }).ok && Array.isArray((r as { json?: unknown }).json) ? (r as { json: T[] }).json : []);

/** The live sites and the address of each one's home page. A site taken offline shows a holding
 *  page, so it waits (moving a live site to the Trash takes it offline). A site we host is tested at
 *  its own domain only once the domain check says that domain shows its latest publish (domain_serving,
 *  as Sites and Health read it): a domain still showing a parking page, an old host or an old copy
 *  would lend that page's score, so until then its hosting name is tested. A watched site is tested
 *  once its address was shown to be theirs, which is what its own card says starts this test (elsewhere-card.js), and
 *  not while it sits in a studio's Trash. That address is the one rule's as well (lib/portal_address.ts elsewhereHost):
 *  another one typed on its Sites card takes the proof away (moveRecordedAddress), so the two can't differ here. */
export async function speedSites(): Promise<SpeedSite[]> {
  const q = await svc('presence_sites?status=in.(ready,live)&offline_at=is.null&or=(edition.eq.monitor,last_published_at.not.is.null)&select=id,edition,status,custom_domain,domain_serving,netlify_site_id,last_published_at&order=id.asc&limit=1000').catch(() => null);
  const all = rows<{ id: string; edition: string; status: string; custom_domain: string | null; domain_serving: string | null; netlify_site_id: string | null; last_published_at: string | null }>(q);
  const watched = all.filter((s) => s.edition === 'monitor').map((s) => s.id);
  const ext = new Map<string, string>();
  const trashed = new Set<string>();
  for (let i = 0; i < watched.length; i += 100) {
    const ids = watched.slice(i, i + 100).join(',');
    const [m, t] = await Promise.all([
      svc(`presence_monitor_connections?site_id=in.(${ids})&status=eq.verified&select=site_id,domain`).catch(() => null),
      svc(`presence_agency_clients?site_id=in.(${ids})&status=eq.trashed&select=site_id`).catch(() => null),
    ]);
    for (const r of rows<{ site_id: string; domain: string | null }>(m)) if (r.domain) ext.set(r.site_id, r.domain);
    // a list that couldn't be read leaves its watched sites untested this run, rather than test one in the Trash
    if (!t || !t.ok) for (const id of watched.slice(i, i + 100)) trashed.add(id);
    for (const r of rows<{ site_id: string }>(t)) trashed.add(r.site_id);
  }
  const out: SpeedSite[] = [];
  for (const s of all) {
    if (s.edition === 'monitor' && trashed.has(s.id)) continue;
    const own = s.edition !== 'monitor' && s.domain_serving === 'latest' ? s.custom_domain : null;
    // a site we host answers at its own domain or its Netlify name: one with neither has no address yet
    if (s.edition !== 'monitor' && !own && !s.netlify_site_id) continue;
    const a = liveAddress({ ...s, custom_domain: own } as never, ext.get(s.id) || null);
    if (a?.url) out.push({ id: s.id, last_published_at: s.edition === 'monitor' ? null : s.last_published_at, url: a.url });
  }
  return out;
}

/** One half of a test: Google's answer, or why there is none. Never throws. */
async function askGoogle(url: string, strategy: 'mobile' | 'desktop', budgetMs: number): Promise<{ ok: boolean; body: unknown; problem?: string }> {
  const key = Deno.env.get('PSI_KEY') || Deno.env.get('PSI_API_KEY') || '';
  try {
    const r = await speedDeps.fetch(psiAddress(url, strategy, key), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(Math.max(1000, budgetMs)) });
    const body = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, body, problem: psiProblem(r.status, body) };
    return { ok: true, body };
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { ok: false, body: null, problem: psiProblem(0, null, timedOut) };
  }
}

/** Test one site now and keep the run. Returns the row as kept, or null when it couldn't be kept. */
export async function testSite(site: SpeedSite, reason: SpeedReason, budgetMs = PSI_BUDGET_MS): Promise<Record<string, unknown> | null> {
  const [phone, computer] = await Promise.all([askGoogle(site.url, 'mobile', budgetMs), askGoogle(site.url, 'desktop', budgetMs)]);
  const run = speedRun(phone, computer);
  const row = { site_id: site.id, measured_at: new Date(speedDeps.now()).toISOString(), url: site.url.slice(0, 500), reason, ...run };
  const w = await svc('presence_speed_scores', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }).catch(() => null);
  return w && w.ok ? row : null;
}

/** `failed` counts our own trouble (a read or a keep that didn't work), which marks the 15-minute run
 *  failed so the watchdog hears of it. Google being busy is no failure: that run is kept with its
 *  reason, and the site is tried again after six hours. */
export interface SpeedChoreResult { tested?: number; scored?: number; failed?: number; skipped_unmigrated?: true; none_due?: true; sites?: number }

/** The chore: test the sites most in need, `limit` of them (one a run by default). Counts only. */
export async function runSpeedScores(limit = 1, budgetMs = PSI_BUDGET_MS): Promise<SpeedChoreResult> {
  const nowMs = speedDeps.now();
  const since = new Date(nowMs - SPEED_LOOK_BACK_MS).toISOString();
  // builder item 679 (review 22 #6): asked for 5,000 runs and got the newest 1,000, so past that a site's
  // last run went unseen and it was tested again too soon; now every page of the look-back
  let recent: { rows: Array<{ site_id: string; measured_at: string; phones: number | null; computers: number | null }> };
  try {
    recent = await readAll(`presence_speed_scores?measured_at=gte.${encodeURIComponent(since)}&select=site_id,measured_at,phones,computers`, { order: 'measured_at.desc', what: 'speed runs' });
  } catch (e) {
    if (isReadFailed(e) && e.status === 404) return { skipped_unmigrated: true };   // before 0530: nothing is called
    return { failed: 1 };
  }
  const latest = new Map<string, LatestRun>();
  for (const r of recent.rows) {
    if (!latest.has(r.site_id)) latest.set(r.site_id, { measured_at: r.measured_at, scored: r.phones !== null || r.computers !== null });
  }
  const sites = await speedSites();
  const due = pickDue(sites, latest, nowMs, limit);
  if (!due.length) return { none_due: true, sites: sites.length };
  let tested = 0, scored = 0, failed = 0;
  for (const { site, reason } of due) {
    // a site with no run in the last week may still have older ones: then this is its weekly test
    let why: SpeedReason = reason;
    if (reason === 'first') {
      const any = await svc(`presence_speed_scores?site_id=eq.${site.id}&select=id&limit=1`).catch(() => null);
      if (rows(any).length) why = 'weekly';
    }
    const row = await testSite(site, why, budgetMs);
    if (!row) { failed++; continue; }
    tested++;
    if (row.phones !== null || row.computers !== null) scored++;
  }
  // runs older than the keep go, once something was tested (never a write on an idle run)
  if (tested) await svc(`presence_speed_scores?measured_at=lt.${encodeURIComponent(new Date(nowMs - SPEED_KEEP_DAYS * 86_400_000).toISOString())}`, { method: 'DELETE' }).catch(() => null);
  return { tested, scored, ...(failed ? { failed } : {}) };
}

/** The newest scored run of each of these sites, for Sites, Website health and the report.
 *  A read that fails, or a table not there yet, is an empty map: the pages leave the score out. */
export async function latestScores(siteIds: string[], sinceDays = 60): Promise<Map<string, { phones: number | null; computers: number | null; measured_at: string; reason: string }>> {
  const out = new Map<string, { phones: number | null; computers: number | null; measured_at: string; reason: string }>();
  const ids = siteIds.filter((x) => /^[0-9a-f-]{36}$/i.test(String(x)));
  if (!ids.length) return out;
  const since = new Date(speedDeps.now() - sinceDays * 86_400_000).toISOString();
  for (let i = 0; i < ids.length; i += 100) {
    // builder item 679: every page (it asked for 2,000 and got 1,000, newest first, over 60 days)
    const q = await readAll<{ site_id: string; measured_at: string; phones: number | null; computers: number | null; reason: string }>(`presence_speed_scores?site_id=in.(${ids.slice(i, i + 100).join(',')})&measured_at=gte.${encodeURIComponent(since)}&or=(phones.not.is.null,computers.not.is.null)&select=site_id,measured_at,phones,computers,reason`, { order: 'measured_at.desc', what: 'speed scores' }).catch(() => null);
    for (const r of q ? q.rows : []) {
      if (!out.has(r.site_id)) out.set(r.site_id, { phones: r.phones, computers: r.computers, measured_at: r.measured_at, reason: r.reason });
    }
  }
  return out;
}
