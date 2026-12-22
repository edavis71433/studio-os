// ── Builder item 526: the hosting account's bad days, seen before they come ──────────────
// Every client site shares one hosting account. When its credits run out (and auto recharge is
// off) the host pauses EVERY client site, not only publishing, and visits spend credits as well
// as publishes (whole-product check of Nov 29 2026, from the host's own help pages). Until now
// only Home's Needs you row and Health's card said anything, and the card stayed green while its
// own pace said the credits ran out before the renewal (live test of Nov 30). Two jobs here:
//   runHostingWatch  every 6 hours: the credits' level (lib/host_credits.ts hostLevel: green,
//                    amber, red, used up) and ONE email to the platform the first time in a
//                    billing period that it turns amber, red or used up. A level is said once a
//                    period, and only a worse one is said again.
//   runTrafficWeek   once a week: each live site's page views in the last 7 days against its
//                    usual week (the 4 weeks before), kept on the ops row (lib/ops_state.ts). A
//                    site far above its usual week is named on Health's Hosting card and in the
//                    credits email, so one runaway site is seen. It reads Studio OS's own count of
//                    page views; robots that don't run a page's script aren't in it.
// The rules are pure and tested (tests/presence/bad_days_526_test.mjs).
import { dueAgain } from './chore_cadence.ts';   // builder item 751
import { svc } from '../lib/db.ts';
import { lazyRoutes } from '../lib/lazy.ts';   // builder item 761: the email code loads when there is something to tell (the alarm check reads this file)
import { readOpsState, writeOpsState } from '../lib/ops_state.ts';
import { readHostCredits, hostLevel, hostPace, hostPaceWords, type HostCredits, type HostLevel } from '../lib/host_credits.ts';
import { netlifyConfigured } from '../lib/netlify.ts';
import { runawayWords, type TrafficWeek } from '../lib/health_center.ts';
const { sendEmail } = lazyRoutes(() => import('../commerce/account.ts'));
const { emailOperator } = lazyRoutes(() => import('../lib/service_bridge.ts'));

/** How often the credits are looked at. */
export const HOSTING_WATCH_EVERY_MS = 6 * 3600_000;
/** How long the watch waits for the host's publishes to be counted (the count's own limit is 20 s). */
export const HOSTING_WATCH_WAIT_MS = 15_000;
const RANK: Record<HostLevel, number> = { ok: 0, watch: 1, act: 2, out: 3 };

/** Pure: should this level be emailed now? Amber, red or used up, the first time in the billing
 *  period, or worse than what was last said in it. Green never is. */
export function hostingTellNow(level: HostLevel, period: string, told: { period?: string | null; level?: string | null } | null | undefined): boolean {
  if (level === 'ok') return false;
  if (!told || told.period !== period) return true;
  const was = (RANK as Record<string, number>)[String(told.level || 'ok')] ?? 0;
  return RANK[level] > was;
}

const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const n = (x: number) => Math.round(x).toLocaleString('en-US');
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
const APP = () => (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');

/** Pure: the credits email, for a level that isn't green. Plain words, what is at stake, and the
 *  two places to act: the host's billing page and Health. */
export function hostingEmail(h: HostCredits, level: Exclude<HostLevel, 'ok'>, traffic?: TrafficWeek | null): { subject: string; html: string } {
  const p = hostPace(h);
  const renews = day(h.next_period_start);
  const counted = h.used_from === 'count';
  const about = counted ? 'about ' : '';
  const figure = p ? `The hosting account has ${about}${n(p.left)} of ${n(p.included)} credits left this period, ${Math.min(100, Math.floor(p.pct * 100))}% used${counted ? ', counted from the publishes' : ''}.` : '';
  const how = p ? hostPaceWords(p) : '';
  const subject = level === 'out' ? 'Every client site is paused: the hosting credits are used up'
    : level === 'act' ? (p && p.beforeRenewal && p.daysLeft !== null && p.daysLeft <= 7
      ? `Act now: the hosting credits run out ${p.daysLeft <= 0 ? 'within a day' : `in about ${p.daysLeft === 1 ? '1 day' : `${p.daysLeft} days`}`}`
      : `Act now: the hosting credits are ${p ? Math.min(100, Math.floor(p.pct * 100)) : 90}% used`)
    : (p && p.beforeRenewal ? `Hosting credits: at this pace they run out before ${renews ? `the renewal on ${renews}` : 'the renewal'}` : `Hosting credits are ${p ? Math.min(100, Math.floor(p.pct * 100)) : 75}% used`);
  const what = level === 'out'
    ? `<p>The host says the account’s credits are used up, so every client site is paused: visitors see the host’s “Site not available” page, and nothing can publish${renews ? ` until it renews ${esc(renews)}` : ''}.</p><p>Add credits at the host now, or turn on auto recharge there.</p>`
    : `<p>${esc(figure)} ${esc(how)}</p><p>At zero credits the host pauses every client site, not only publishing, unless auto recharge is on. ${level === 'act' ? 'Turn on auto recharge or add credits at the host now.' : 'Check that auto recharge is on at the host.'} Visits spend credits too, and the count above leaves them out, so the real figure is a little higher.</p>`;
  const busy = runawayWords(traffic);
  const billing = h.billing && /^https:\/\/app\.netlify\.com\//.test(h.billing.url) ? h.billing : { url: 'https://app.netlify.com/', words: 'Open Netlify, then Usage & billing' };
  const links = `<p><a href="${esc(billing.url)}">${esc(billing.words)}</a> · <a href="${esc(APP())}/admin-health.html#behind">Health in Studio OS</a></p>`;
  return { subject, html: `${what}${busy ? `<p>${esc(busy)}</p>` : ''}${links}<p>You get this once for each level in a billing period.</p>` };
}

/** The platform's own address: OPS_ALERT_EMAIL, else the platform's own studio (AGENCY_SITE_ID)
 *  the way every operator email finds it. True when it went. */
export async function tellPlatform(subject: string, html: string): Promise<boolean> {
  const ops = String(Deno.env.get('OPS_ALERT_EMAIL') || '').trim();
  if (ops) return await sendEmail(ops, subject, html, undefined, { critical: true }).catch(() => false);
  const own = String(Deno.env.get('AGENCY_SITE_ID') || '').trim();
  return own ? await emailOperator(own, subject, html, 'hosting-watch').catch(() => false) : false;
}

/** The credits watch, from the scheduler's tick. Every 6 hours it reads the credits (waiting up to
 *  15 s for the count) and emails the platform once per level a period. Before migration 0335 the
 *  ops row has no columns for it and it does nothing. Never throws. */
export async function runHostingWatch(nowIso = new Date().toISOString()): Promise<{ level?: number; told?: number; skipped_not_due?: true; skipped_no_host?: true; skipped_not_known?: true; skipped_unmigrated?: true }> {
  try {
    if (!netlifyConfigured()) return { skipped_no_host: true };
    const row = await readOpsState('hosting_checked_at,hosting_told,traffic_week');
    if (!row) return { skipped_unmigrated: true };
    // builder item 751: by its hours, so it doesn't slip an hour later each time
    if (!dueAgain(row.hosting_checked_at as string | null, HOSTING_WATCH_EVERY_MS, Date.parse(nowIso))) return { skipped_not_due: true };
    const h = await readHostCredits(nowIso, { waitMs: HOSTING_WATCH_WAIT_MS });
    const level = hostLevel(h);
    // not known yet (the count still runs, or the host couldn't be read): the next tick looks again
    if (!level) return { skipped_not_known: true };
    const period = String(h.period_start || '').slice(0, 10) || 'now';
    let told = 0;
    if (level !== 'ok' && hostingTellNow(level, period, row.hosting_told)) {
      const m = hostingEmail(h, level, (row.traffic_week as TrafficWeek | null) || null);
      if (await tellPlatform(m.subject, m.html)) told = 1;
    }
    await writeOpsState({ hosting_checked_at: nowIso, ...(told ? { hosting_told: { period, level, at: nowIso } } : {}) });
    return { level: RANK[level], told };
  } catch { return { skipped_not_known: true }; }
}

// ── The weekly traffic read ──────────────────────────────────────────────────────────────
/** A site is a runaway at this many times its usual week… */
export const RUNAWAY_RATIO = 4;
/** …with at least this many page views in the week (a quiet site doubling is nobody's bill). */
export const RUNAWAY_MIN_VIEWS = 1000;
/** The usual week is the average of this many weeks before the last one. */
export const USUAL_WEEKS = 4;
const WEEK_MS = 7 * 86_400_000;

/** Pure: the site far above its usual week, if any. `views` is the last 7 days' page views and
 *  `five` the last 35 days' (this week and the four before). A site with almost no usual week has
 *  no ratio, and counts as a runaway once it passes the floor. The biggest jump wins. */
export function runawaySite(sites: ReadonlyArray<{ site_id: string; name: string; views: number; five: number }>): TrafficWeek['runaway'] {
  let best: NonNullable<TrafficWeek['runaway']> | null = null;
  for (const s of sites) {
    const views = Math.max(0, Number(s.views) || 0);
    if (views < RUNAWAY_MIN_VIEWS) continue;
    const usual = Math.max(0, (Math.max(views, Number(s.five) || 0) - views) / USUAL_WEEKS);
    const ratio = usual >= 1 ? Math.round(views / usual) : null;
    if (ratio !== null && ratio < RUNAWAY_RATIO) continue;
    const rank = ratio === null ? Infinity : ratio;
    const bestRank = !best ? -1 : best.ratio === null ? Infinity : best.ratio;
    if (!best || rank > bestRank || (rank === bestRank && views > best.views)) best = { site_id: s.site_id, name: s.name, views, usual: Math.round(usual), ratio };
  }
  return best;
}

/** Page views per site since a moment, counted in the database (migration 0194). Null when the
 *  read failed; 'missing' when the function isn't there (a database before 0194). */
async function pageviewsSince(ids: string[], sinceIso: string): Promise<Record<string, number> | 'missing' | null> {
  const r = await svc('rpc/presence_sites_visitors', { method: 'POST', body: JSON.stringify({ p_site_ids: ids, p_since: sinceIso }) }).catch(() => null);
  if (r && r.status === 404) return 'missing';
  if (!r || !r.ok || !Array.isArray(r.json)) return null;
  return Object.fromEntries((r.json as Array<{ site_id: string; pageviews: number }>).map((x) => [String(x.site_id), Number(x.pageviews) || 0]));
}

/** Pure: is the weekly read due? When none was kept, or the last is a week old. */
export function trafficWeekDue(kept: unknown, nowIso: string): boolean {
  const at = Date.parse(String((kept as { read_at?: string } | null)?.read_at || ''));
  return !Number.isFinite(at) || Date.parse(nowIso) - at >= WEEK_MS;
}

/** The weekly read of each live site's page views, from the scheduler's tick. Kept on the ops row
 *  for Health's Hosting card and the credits email. Never throws. */
export async function runTrafficWeek(nowIso = new Date().toISOString(), limit = 200): Promise<{ sites?: number; runaway?: number; skipped_not_due?: true; skipped_unmigrated?: true; failures?: number }> {
  try {
    const row = await readOpsState('traffic_week');
    if (!row) return { skipped_unmigrated: true };
    if (!trafficWeekDue(row.traffic_week, nowIso)) return { skipped_not_due: true };
    const q = await svc(`presence_sites?edition=eq.presence&status=in.(ready,live)&last_published_at=not.is.null&select=id&order=last_published_at.desc&limit=${Math.max(1, Math.min(500, limit))}`).catch(() => null);
    if (!q || !q.ok || !Array.isArray(q.json)) return { failures: 1 };
    const ids = (q.json as Array<{ id: string }>).map((s) => String(s.id)).filter(Boolean);
    const now = Date.parse(nowIso);
    const none: Record<string, number> = {};
    const [week, five, names] = ids.length ? await Promise.all([
      pageviewsSince(ids, new Date(now - WEEK_MS).toISOString()),
      pageviewsSince(ids, new Date(now - (USUAL_WEEKS + 1) * WEEK_MS).toISOString()),
      svc(`presence_identity?site_id=in.(${ids.join(',')})&select=site_id,business_name`).catch(() => null),
    ]) : [none, none, null];
    if (week === 'missing' || five === 'missing') return { skipped_unmigrated: true };
    if (!week || !five) return { failures: 1 };
    const nameOf = new Map(((names && names.ok && Array.isArray(names.json) ? names.json : []) as Array<{ site_id: string; business_name?: string | null }>).map((x) => [String(x.site_id), String(x.business_name || '').trim()]));
    const runaway = runawaySite(ids.map((id) => ({ site_id: id, name: nameOf.get(id) || 'A client site', views: week[id] || 0, five: five[id] || 0 })));
    const kept: TrafficWeek = { read_at: nowIso, sites: ids.length, runaway };
    await writeOpsState({ traffic_week: kept });
    return { sites: ids.length, runaway: runaway ? 1 : 0 };
  } catch { return { failures: 1 }; }
}

/** The week's read, for Health's Hosting card: null when none is kept (or before 0335). */
export async function readTrafficWeek(): Promise<TrafficWeek | null> {
  const row = await readOpsState('traffic_week').catch(() => null);
  const t = row && row.traffic_week;
  return t && typeof t === 'object' && 'read_at' in (t as object) ? (t as TrafficWeek) : null;
}
