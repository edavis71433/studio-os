// ── Google's speed score, pure (builder item 380) ─────────────────────────────────
// Items 151 and 211 say how fast pages load for real visitors, and a site with no visitors
// yet has nothing to say. Google's free PageSpeed test needs no visitors: it loads the home
// page itself and scores it 0 to 100, once as a phone and once as a computer. The speed chore
// (ops/speed_scores.ts) runs it on each live site's home page every week and after a publish,
// and keeps each run (presence_speed_scores, migration 0530). Sites, Website health and the
// monthly report show the newest score, so "your site scores this" can be shown to anyone.
//
// The API (read Dec 12 2026, https://developers.google.com/speed/docs/insights/v5/get-started):
//   GET https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=…&strategy=mobile|desktop&category=performance
// A key is optional for a few calls a day; with one (PSI_KEY, the secret the free site review
// already reads) the calls come from the studio's own quota. Everything here is pure; the call
// and the writes live in ops/speed_scores.ts.
import { readPsi } from '../../_shared/tools/site_review/psi.ts';

export const PSI_API = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
/** A site is tested again once a week. */
export const SPEED_EVERY_MS = 7 * 86_400_000;
/** After a publish the test waits this long, so the new pages are what it loads. */
export const AFTER_PUBLISH_WAIT_MS = 3 * 60_000;
/** A test that didn't finish is tried again after this long, never every 15 minutes. */
export const SPEED_RETRY_MS = 6 * 3_600_000;
/** Runs are kept this long, so a year can be compared. */
export const SPEED_KEEP_DAYS = 400;
/** How far back the chore looks for each site's newest run: a little over a week. */
export const SPEED_LOOK_BACK_MS = 8 * 86_400_000;

export type SpeedReason = 'first' | 'weekly' | 'publish';
export type Strategy = 'mobile' | 'desktop';

/** The test's address for one page and one kind of device. The key goes on only when there is
 *  one: without it Google still answers a few calls a day. Pure. */
export function psiAddress(url: string, strategy: Strategy, key = ''): string {
  const q = new URLSearchParams({ url, strategy, category: 'performance' });
  if (key) q.set('key', key);
  return `${PSI_API}?${q.toString()}`;
}

/** What one run keeps: the two scores, the phone run's three timings, and why a half is missing. */
export interface SpeedRun {
  phones: number | null; computers: number | null;
  phones_lcp_ms: number | null; phones_cls: number | null; phones_tbt_ms: number | null;
  problem: string;
}

/** Why one half of a run gave no score, in a few plain words, from the answer Google gave.
 *  `status` 0 is a call that never came back. Pure. */
export function psiProblem(status: number, body: unknown, timedOut = false): string {
  if (timedOut) return 'Google’s test took too long';
  if (status === 429) return 'Google’s test was busy';
  const lr = (body as { lighthouseResult?: { runtimeError?: { code?: unknown } } } | null)?.lighthouseResult;
  if (lr?.runtimeError?.code) return 'Google couldn’t load the page';
  if (status >= 400 && status < 500) return 'Google turned the test down';
  return 'Google’s test didn’t finish';
}

/** The score of one answer, or null when the answer holds none. Pure. */
export function psiScore(body: unknown): { score: number | null; lcp: number | null; cls: number | null; tbt: number | null } {
  const lr = (body as { lighthouseResult?: { runtimeError?: { code?: unknown } } } | null)?.lighthouseResult;
  if (!lr || lr.runtimeError?.code) return { score: null, lcp: null, cls: null, tbt: null };
  const r = readPsi(body);
  const v = (k: string) => { const x = r.vitals.find((y) => y.key === k && y.source === 'lab'); return x ? x.value : null; };
  const score = r.scores.performance;
  return { score: typeof score === 'number' && score >= 0 && score <= 100 ? score : null, lcp: v('lcp'), cls: v('cls'), tbt: v('tbt') };
}

/** One run from its two answers (`ok` false: the call failed; `problem` already worded). Pure. */
export function speedRun(phone: { ok: boolean; body: unknown; problem?: string }, computer: { ok: boolean; body: unknown; problem?: string }): SpeedRun {
  const p = phone.ok ? psiScore(phone.body) : { score: null, lcp: null, cls: null, tbt: null };
  const c = computer.ok ? psiScore(computer.body) : { score: null, lcp: null, cls: null, tbt: null };
  const why: string[] = [];
  if (p.score === null) why.push(`phones: ${phone.problem || psiProblem(200, phone.body)}`);
  if (c.score === null) why.push(`computers: ${computer.problem || psiProblem(200, computer.body)}`);
  const round = (n: number | null) => (n === null ? null : Math.max(0, Math.round(n)));
  return {
    phones: p.score, computers: c.score,
    phones_lcp_ms: round(p.lcp), phones_cls: p.cls === null ? null : Math.max(0, Math.round(p.cls * 1000) / 1000), phones_tbt_ms: round(p.tbt),
    problem: why.join('; ').slice(0, 200),
  };
}

/** The newest run the chore knows of for a site, or null when it found none. */
export interface LatestRun { measured_at: string; scored: boolean }
/** A live site the chore may test. */
export interface SpeedSite { id: string; last_published_at: string | null; url: string }

/** Is this site due a test, and why? null when it isn't. A publish since the newest run is tested
 *  once the new pages have settled; a run that didn't finish waits SPEED_RETRY_MS before another
 *  try; otherwise once a week. `everRun` tells a first test from a weekly one. Pure. */
export function speedDue(site: SpeedSite, latest: LatestRun | null, nowMs: number, everRun = !!latest): SpeedReason | null {
  const pub = Date.parse(String(site.last_published_at || ''));
  const at = latest ? Date.parse(latest.measured_at) : NaN;
  if (!latest || !Number.isFinite(at)) return everRun ? 'weekly' : 'first';
  if (Number.isFinite(pub) && pub > at && nowMs - pub >= AFTER_PUBLISH_WAIT_MS) return 'publish';
  if (!latest.scored && nowMs - at < SPEED_RETRY_MS) return null;
  if (!latest.scored) return 'weekly';
  return nowMs - at >= SPEED_EVERY_MS ? 'weekly' : null;
}

/** The sites to test this run, most needed first: after a publish (the owner is waiting to see
 *  it), then never tested, then the longest untested. At most `limit`. Pure. */
export function pickDue(sites: SpeedSite[], latest: Map<string, LatestRun>, nowMs: number, limit: number): Array<{ site: SpeedSite; reason: SpeedReason }> {
  const rank: Record<SpeedReason, number> = { publish: 0, first: 1, weekly: 2 };
  return sites
    .map((site) => ({ site, reason: speedDue(site, latest.get(site.id) || null, nowMs, latest.has(site.id)), at: Date.parse(latest.get(site.id)?.measured_at || '') || 0 }))
    .filter((x): x is { site: SpeedSite; reason: SpeedReason; at: number } => x.reason !== null)
    .sort((a, b) => rank[a.reason] - rank[b.reason] || a.at - b.at || a.site.id.localeCompare(b.site.id))
    .slice(0, Math.max(0, limit))
    .map(({ site, reason }) => ({ site, reason }));
}

// ── what the pages and the report say ──────────────────────────────────────────

/** A score as Google bands it: 90 and up is good, 50 to 89 needs work, under 50 is poor. Pure. */
export function speedBand(score: number): 'good' | 'fair' | 'poor' {
  return score >= 90 ? 'good' : score >= 50 ? 'fair' : 'poor';
}

/** The newest run with a score, as the pages read it. */
export interface SpeedScore { phones: number | null; computers: number | null; measured_at: string; reason?: SpeedReason | string }

/** The newest scored run among `rows` (newest first or not). Pure. */
export function newestScore(rows: ReadonlyArray<{ phones?: unknown; computers?: unknown; measured_at?: unknown; reason?: unknown }> | null | undefined): SpeedScore | null {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null));
  let best: SpeedScore | null = null;
  for (const r of rows || []) {
    const phones = num(r.phones), computers = num(r.computers), at = String(r.measured_at || '');
    if ((phones === null && computers === null) || !Number.isFinite(Date.parse(at))) continue;
    if (!best || Date.parse(at) > Date.parse(best.measured_at)) best = { phones, computers, measured_at: at, ...(r.reason ? { reason: String(r.reason) } : {}) };
  }
  return best;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 9" (or "December 9" with `long`), on the studio's own clock (Pacific). Pure. */
export function speedDay(iso: string, long = false): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric' }).formatToParts(new Date(t));
  const m = Number(parts.find((p) => p.type === 'month')?.value) - 1, d = parts.find((p) => p.type === 'day')?.value || '';
  return `${(long ? MONTHS : SHORT)[m] || ''} ${d}`.trim();
}

/** "94 on phones, 99 on computers", or one half when the other is missing. Pure. */
export function speedPair(s: SpeedScore): string {
  return [s.phones !== null ? `${s.phones} on phones` : '', s.computers !== null ? `${s.computers} on computers` : ''].filter(Boolean).join(', ');
}

/** Website health's check (list item 151's Speed heading): the score as its title, what it is
 *  and when it ran as its reason. Under 50 on phones (Google's "poor") it asks for a look and
 *  points at the free site review, which names what slows the page. Pure. */
export function speedCheck(s: SpeedScore): { title: string; why: string; state: 'ok' | 'attention' } {
  const worst = s.phones ?? s.computers ?? 0;
  const band = speedBand(worst);
  const tail = band === 'good' ? 'Google calls 90 to 100 good.' : band === 'fair' ? 'Google calls 90 to 100 good. Big photos are the usual reason for less.' : 'Google calls under 50 slow. Big photos are the usual reason.';
  return {
    title: `Google’s speed score: ${speedPair(s)}`,
    why: `From Google’s free speed test of your home page on ${speedDay(s.measured_at)}. It runs every week and after each publish. ${tail}`,
    state: band === 'poor' ? 'attention' : 'ok',
  };
}

/** The monthly report's sentence, under How fast it loads. Pure. */
export function speedReportLine(s: SpeedScore | null): string | null {
  if (!s || (s.phones === null && s.computers === null)) return null;
  const both = s.phones !== null && s.computers !== null;
  const half = both ? `${s.phones} out of 100 on phones and ${s.computers} on computers` : s.phones !== null ? `${s.phones} out of 100 on phones` : `${s.computers} out of 100 on computers`;
  const band = speedBand(s.phones ?? s.computers ?? 0);
  return `Google’s own speed test gave your home page ${half} on ${speedDay(s.measured_at, true)}. ${band === 'good' ? 'Google calls 90 and up good.' : band === 'fair' ? 'Google calls 90 and up good, so there is room to make it faster.' : 'Google calls under 50 slow. Big photos are the usual reason.'}`;
}

/** The run a month's report shows: the newest scored one before the month ends, no older than a
 *  month before it began. Pure. */
export function reportScore(rows: ReadonlyArray<{ phones?: unknown; computers?: unknown; measured_at?: unknown }> | null | undefined, startIso: string, endIso: string): SpeedScore | null {
  const end = Date.parse(endIso), from = Date.parse(startIso) - 31 * 86_400_000;
  return newestScore((rows || []).filter((r) => { const t = Date.parse(String(r.measured_at || '')); return Number.isFinite(t) && t < end && t >= from; }));
}
