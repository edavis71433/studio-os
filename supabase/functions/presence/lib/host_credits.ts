// ── Builder item 358: the host refused a publish because its account is out of credits ──
// The host bills every deploy in credits. With none left (and auto recharge off) it refuses new
// deploys, so every Publish stops. Its answer is "payment required" (402), or words about
// credits or a usage limit. A publish that fails this way says so in plain words: to the studio
// with what to do, to a client without the studio's billing. Read from the deploy's own error as
// lib/netlify.ts words it, and as the publish row keeps it ("deploy: deploy create failed: 402 …").
// Pure: no reads, no environment, except readHostCredits and countHostPublishes at the end
// (builder item 448), which read the host.
import { readHostPlan, listTeamSites, listDeployPage, netlifyConfigured, type HostPlan, type TeamSite } from './netlify.ts';
import { fewAtATime } from './few_at_a_time.ts';

// Builder item 702 (Dec 13 review, L06 #6): any "limit exceeded" read as out of credits, so a rate limit
// (429) or a file too big (413, 422 "file size limit exceeded") paused words to the studio and every client
// as if the money had run out. Only a 402, or words that name credits, usage or payment, count; a rate
// limit or a size never does.
const CREDIT_WORDS = /\bcredits?\b|usage limit|(?:exceeded|over) (?:its|your|the) (?:plan|usage|credits?)\b|payment required/i;
const NOT_CREDITS = /rate limit|too many requests|file size|too large|size limit|request entity/i;

/** Did the host refuse this deploy because the account has no credits left? Only the host's own
 *  answer is read, never a file's name (a page called "credits" is not a refusal). */
export function hostOutOfCredits(error: string | null | undefined): boolean {
  const e = String(error || '');
  let m = /deploy create failed: (\d{3})\b([\s\S]*)$/.exec(e);
  if (m) return m[1] === '402' || (m[1] !== '429' && m[1] !== '413' && !NOT_CREDITS.test(m[2]) && CREDIT_WORDS.test(m[2]));
  m = /upload failed for [\s\S]*: (\d{3}) \(after retry\)$/.exec(e);
  if (m) return m[1] === '402';
  m = /deploy state=error: ([\s\S]*)$/.exec(e);
  if (m) return !NOT_CREDITS.test(m[1]) && CREDIT_WORDS.test(m[1]);
  return false;
}

/** What Publish says to the studio (and the platform): what happened and what to do. Builder
 *  item 526: at zero credits the host pauses every client site too, not only publishing. */
export const OUT_OF_CREDITS_STUDIO = 'The hosting account is out of credits, so publishing and every client site are paused. Add credits or turn on auto recharge at the host, then publish again.';
/** What Publish says to a client: no studio billing, and their work is safe. */
export const OUT_OF_CREDITS_CLIENT = 'Publishing is paused on your studio’s side for now. They can see it, and your changes are safe in your draft.';
/** Home's Needs you row for a site whose last publish was refused this way. */
export const OUT_OF_CREDITS_ROW = { what: 'couldn’t publish: the hosting account is out of credits', when: 'Add credits at the host, or turn on auto recharge, then publish again' };

// ── Builder item 358, part two: what the host's plan means for the studio ─────────────────
// The Health Center's Hosting card says the credits left, how long they last at this period's
// pace, and whether publishing is on or paused; at 75% used, or paused, the studio's Home asks
// (Needs you, platform staff only: the hosting account is the platform's). Read from the host's
// plan the way lib/netlify.ts hostPlanFrom reads it: "used" only when the host's figure can be
// believed (it reports 0 on credit plans), so nothing here guesses a number it wasn't given.
// Builder item 448: "used" is counted from the host's own deploy lists when the host gives no
// figure (readHostCredits below), and says so: `used_from` is 'count', and a count that couldn't
// read every list is a floor ("at least").
// Builder item 526 (whole-product check of Nov 29 2026, live test of Nov 30): at zero credits the
// host pauses every client site, not only publishing, and visits spend credits too. The pace
// comes from the last 7 days' publishes when the count has them: the whole period's average let
// a busy first week say "Dec 6" while this week's pace lasted past the Dec 11 renewal. And the
// credits have a level (hostLevel): 'watch', amber, at 75% used or when the pace runs out before
// the renewal; 'act', red, at 90% used or when it runs out within 7 days, before the renewal;
// 'out' when the host says they are used up. Health's Hosting card, Home's row and the credits
// watch (ops/hosting_watch.ts, its one email a level) read the same level.
export const HOST_CREDITS_WARN = 0.75;
/** Item 526: the share used that turns the card red. */
export const HOST_CREDITS_ACT = 0.9;
/** Item 526: a run-out this close, before the renewal, turns the card red. */
export const HOST_ACT_DAYS = 7;
/** Item 526: the pace is read over the last this many days, when the count has them. */
export const PACE_DAYS = 7;
const DAY_MS = 86_400_000;
export interface HostPlanRead {
  ok: boolean; credits_included: number | null; credits_used: number | null; period_start: string | null; next_period_start: string | null; exceeded: boolean; read_at: string;
  /** item 448: where credits_used came from (the host's own figure, or counted at the host), and the count behind it */
  used_from?: 'host' | 'count' | null; counted?: HostCount | null;
}
export interface HostPace {
  used: number; included: number; left: number; pct: number; daysLeft: number | null; runsOut: string | null; renews: string | null; beforeRenewal: boolean;
  /** item 526: 'week' when the pace is the last 7 days' publishes, 'period' when it is the period's own */
  basis: 'week' | 'period';
}
/** Item 526: how worried to be about the credits: green, amber, red, or used up. */
export type HostLevel = 'ok' | 'watch' | 'act' | 'out';
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');

/** Credits left, the share used, and when they run out at the recent pace, as of the read.
 *  Item 526: the pace is the last 7 days' publishes when the count has them (from when the
 *  count was made), else the whole period's average. Null when the host didn't say what was
 *  used (or the plan has no credits). Pure. */
export function hostPace(h: HostPlanRead | null | undefined): HostPace | null {
  if (!h || !h.ok || h.credits_included === null || h.credits_used === null || !(h.credits_included > 0)) return null;
  const included = h.credits_included, used = Math.max(0, h.credits_used), left = Math.max(0, included - used);
  const read = Date.parse(h.read_at), start = Date.parse(String(h.period_start || '')), next = Date.parse(String(h.next_period_start || ''));
  const c = h.used_from === 'count' && h.counted ? h.counted : null;
  const recent = c && c.recent ? c.recent : null;
  const countedAt = c ? Date.parse(String(c.counted_at || '')) : NaN;
  const recentFrom = recent ? Date.parse(String(recent.since || '')) : NaN;
  let at = read, perDay: number | null = null, basis: HostPace['basis'] = 'period';
  if (recent && Number.isFinite(countedAt) && Number.isFinite(recentFrom) && countedAt > recentFrom) {
    at = countedAt;
    const days = Math.max(1, (countedAt - recentFrom) / DAY_MS);
    perDay = Math.max(0, Number(recent.credits) || 0) / days;
    // a period younger than a week is read since it began, which is the period's own pace
    if (days >= PACE_DAYS - 0.5) basis = 'week';
  } else if (Number.isFinite(read) && Number.isFinite(start) && used > 0) {
    perDay = used / Math.max(1, (read - start) / DAY_MS);
  }
  const daysLeft = perDay ? Math.floor(left / perDay) : null;
  const outMs = daysLeft !== null && Number.isFinite(at) ? at + daysLeft * DAY_MS : null;
  return { used, included, left, pct: used / included, daysLeft, runsOut: outMs !== null ? new Date(outMs).toISOString() : null,
    renews: Number.isFinite(next) ? new Date(next).toISOString() : null, beforeRenewal: outMs !== null && Number.isFinite(next) && outMs < next, basis };
}

/** The pace in words: "At this week's pace that's about 6 more days, to Dec 6, before it renews
 *  Dec 11." ("At this pace" when it is the whole period's.) Pure. */
export function hostPaceWords(p: HostPace): string {
  const renews = p.renews ? ` ${day(p.renews)}` : '';
  if (p.daysLeft === null) return '';
  const pace = p.basis === 'week' ? 'At this week’s pace' : 'At this pace';
  if (!p.beforeRenewal) return `${pace} they last until it renews${renews}.`;
  if (p.daysLeft <= 0) return `${pace} they run out within a day, before it renews${renews}.`;
  return `${pace} that’s about ${p.daysLeft === 1 ? '1 more day' : `${p.daysLeft} more days`}, to ${day(p.runsOut)}, before it renews${renews}.`;
}

/** Builder item 526: the credits' level. 'out' when the host says they are used up; 'act' (red)
 *  at 90% used, or when the pace runs out within 7 days, before the renewal; 'watch' (amber) at
 *  75% used, or when the pace runs out before the renewal at all; else 'ok'. Null when the
 *  credits used aren't known, which is grey, never green. A floor ("at least") is judged as it
 *  stands: the real level is that or worse. Pure. */
export function hostLevel(h: HostPlanRead | null | undefined): HostLevel | null {
  if (!h || !h.ok) return null;
  if (h.exceeded) return 'out';
  const p = hostPace(h);
  if (!p) return null;
  const soon = p.beforeRenewal && p.daysLeft !== null;
  if (p.pct >= HOST_CREDITS_ACT || (soon && (p.daysLeft as number) <= HOST_ACT_DAYS)) return 'act';
  if (p.pct >= HOST_CREDITS_WARN || soon) return 'watch';
  return 'ok';
}

/** Home's Needs you row when the hosting account is paused, red or amber, else null. The key
 *  carries the period and the level, so a snoozed amber row doesn't hide a red one or a pause.
 *  Item 448: a counted figure is "about", and a floor "at least". Item 526: the row comes as
 *  soon as the pace runs out before the renewal, not only at 75%, and says what is at stake.
 *  Pure. */
export function hostingNeed(h: HostPlanRead | null | undefined): { key: string; what: string; when: string } | null {
  if (!h || !h.ok) return null;
  const period = String(h.period_start || '').slice(0, 10) || 'now';
  const renews = day(h.next_period_start);
  if (h.exceeded) return { key: `hosting:${period}:paused`, what: 'is out of credits: every client site is paused', when: `Add credits at the host now${renews ? `, or the sites stay paused until it renews ${renews}` : ''}` };
  const level = hostLevel(h), p = hostPace(h);
  if (!p || !level || level === 'ok') return null;
  const counted = h.used_from === 'count', floor = counted && !!h.counted && h.counted.complete === false;
  const left = `${floor ? 'at most ' : counted ? 'about ' : ''}${p.left.toLocaleString('en-US')} left`;
  const used = `has used ${floor ? 'at least ' : counted ? 'about ' : ''}${Math.min(100, Math.floor(p.pct * 100))}% of this period’s credits`;
  const soon = p.beforeRenewal && p.daysLeft !== null;
  const pace = p.basis === 'week' ? 'at this week’s pace' : 'at this pace';
  const days = (n: number) => (n <= 0 ? 'within a day' : n === 1 ? 'about 1 day' : `about ${n} days`);
  const inDays = (n: number) => (n <= 0 ? 'within a day' : `in ${days(n)}`);
  if (level === 'act') {
    return { key: `hosting:${period}:act`, what: soon && (p.daysLeft as number) <= HOST_ACT_DAYS ? `runs out of credits ${inDays(p.daysLeft as number)} ${pace}` : used,
      when: [left, renews ? `renews ${renews}` : '', 'at zero every client site is paused unless auto recharge is on'].filter(Boolean).join(' · ') };
  }
  return { key: `hosting:${period}:75`, what: soon && p.pct < HOST_CREDITS_WARN ? `may run out of credits by ${day(p.runsOut)} ${pace}` : used,
    when: [left, soon ? `${days(p.daysLeft as number)} ${pace}` : '', renews ? `renews ${renews}` : ''].filter(Boolean).join(' · ') };
}

// ── Builder item 448: the credits used, counted at the host ──────────────────────────────
// The host's API reports 0 credits used on credit plans (netlify/open-api issue 640). That 0
// was believed whenever Studio OS knew of no client publish in the window, so from Dec 1 Usage
// would have read "0% used" again, Home's 75% row could never show, and the Hosting card stayed
// a green "Publishing is on" with the figure unknown. At zero credits the host pauses every
// site, so this is the one figure the studio can't go without.
// The host bills 15 credits for each successful production deploy; failed deploys, rollbacks,
// previews and branch deploys are free (docs.netlify.com "How credits work", read Nov 29 2026).
// So the paid publishes since the billing period began are counted from the host's own deploy
// lists, on every project of the team: the app's own releases as well as clients' publishes
// (in November the app's own were nearly the whole bill). Bandwidth and requests cost credits
// too and aren't counted, so the figure is "about". The host's own figure, when it ever gives
// one above 0, still comes first. One read, readHostCredits, serves Health's Hosting card, Usage
// and Home's 75% row; items 526 and 551 build on the same.
/** The credits one successful production deploy costs at the host. */
export const CREDITS_PER_PUBLISH = 15;

/** Pure: does the host bill this deploy? A successful production deploy: state "ready", made for
 *  production (one the host names no context for is taken as one), and not a draft. */
export function paidPublish(d: { state?: string | null; context?: string | null; draft?: boolean | null } | null | undefined): boolean {
  if (!d || d.draft === true || String(d.state || '') !== 'ready') return false;
  return d.context === null || d.context === undefined || d.context === '' || d.context === 'production';
}

/** Pure: one page of a project's deploys against the period that began at `sinceMs`: the paid
 *  ones made in it, and whether the project is done (the page is its last, or the page runs
 *  newest to oldest and reaches back past the start). A page in another order never ends the
 *  project early: the next page is read, up to the bound. Builder item 526: given `recentMs`,
 *  also the paid ones made since then (the last 7 days), for the pace. */
export function deployPage(rows: ReadonlyArray<{ state?: string | null; context?: string | null; draft?: boolean | null; created_at?: string | null }>, sinceMs: number, perPage: number, recentMs?: number): { paid: number; done: boolean; recent?: number } {
  const at = rows.map((r) => Date.parse(String(r?.created_at || '')));
  const isPaid = rows.map((r, i) => Number.isFinite(at[i]) && at[i] >= sinceMs && paidPublish(r));
  const paid = isPaid.filter(Boolean).length;
  const withRecent = (x: { paid: number; done: boolean }) => (recentMs === undefined ? x : { ...x, recent: isPaid.filter((y, i) => y && at[i] >= recentMs).length });
  if (rows.length < perPage) return withRecent({ paid, done: true });
  const known = at.filter((t) => Number.isFinite(t));
  const newestFirst = known.every((t, i) => i === 0 || t <= known[i - 1]);
  return withRecent({ paid, done: newestFirst && known.length > 0 && known[known.length - 1] < sinceMs });
}

/** Pure: the projects that may hold a paid publish since `sinceMs`: on this team (when both the
 *  team and the project say which), and changed, published or made since then. One that says
 *  nothing about when is read all the same. */
export function projectsToCount<T extends { account_id?: string | null; account_slug?: string | null; updated_at?: string | null; published_at?: string | null; created_at?: string | null }>(sites: readonly T[], team: { id?: string | null; slug?: string | null }, sinceMs: number): T[] {
  return sites.filter((s) => {
    if (team.id && s.account_id) { if (s.account_id !== team.id) return false; }
    else if (team.slug && s.account_slug && s.account_slug !== team.slug) return false;
    const times = [s.updated_at, s.published_at, s.created_at].map((x) => Date.parse(String(x || ''))).filter((t) => Number.isFinite(t));
    return !times.length || Math.max(...times) >= sinceMs;
  });
}

export interface HostCount {
  publishes: number;   // the paid publishes at the host since `since`
  credits: number;     // what they cost: CREDITS_PER_PUBLISH each
  since: string;       // when the billing period began
  projects: number;    // the projects whose lists were read
  complete: boolean;   // every list was read back to the period's start; false: the figure is a floor
  counted_at: string;
  /** builder item 526: the paid publishes in the last 7 days (since the period began, when that is
   *  later), for the pace. Absent on a count made before it, which is then read at the period's pace. */
  recent?: { publishes: number; credits: number; since: string } | null;
}
/** Pure: each project's tally as one count. `listedAll`: every project on the team was listed.
 *  Item 526: `recentSinceIso` adds the last 7 days' tally, when every project has one. */
export function hostCountFrom(tallies: ReadonlyArray<{ paid: number; done: boolean; recent?: number }>, sinceIso: string, countedAt: string, listedAll = true, recentSinceIso: string | null = null): HostCount {
  const publishes = tallies.reduce((n, t) => n + Math.max(0, Number(t.paid) || 0), 0);
  const count: HostCount = { publishes, credits: publishes * CREDITS_PER_PUBLISH, since: sinceIso, projects: tallies.length, complete: listedAll && tallies.every((t) => t.done), counted_at: countedAt };
  if (recentSinceIso === null) return count;
  if (!tallies.every((t) => typeof t.recent === 'number')) return { ...count, recent: null };
  const recent = tallies.reduce((n, t) => n + Math.max(0, Number(t.recent) || 0), 0);
  return { ...count, recent: { publishes: recent, credits: recent * CREDITS_PER_PUBLISH, since: recentSinceIso } };
}

/** Pure, item 526: when the pace's window starts: 7 days before `nowIso`, or when the period
 *  began if that is later. */
export function recentSince(sinceIso: string, nowIso: string): string {
  const since = Date.parse(sinceIso), now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return sinceIso;
  const week = now - PACE_DAYS * DAY_MS;
  return new Date(Number.isFinite(since) ? Math.max(since, week) : week).toISOString();
}

/** Pure: when the count starts: the day the billing period began, or, when the plan read is from
 *  a period that has ended since, the day the next one began. Null when the host didn't say. */
export function countSince(plan: { period_start?: string | null; next_period_start?: string | null }, nowIso: string): string | null {
  const next = Date.parse(String(plan.next_period_start || '')), now = Date.parse(nowIso);
  if (Number.isFinite(next) && Number.isFinite(now) && now >= next) return new Date(next).toISOString();
  const start = Date.parse(String(plan.period_start || ''));
  return Number.isFinite(start) ? new Date(start).toISOString() : null;
}

/** Pure: the host's billing page for the team, where the real balance is, and the link's words.
 *  Without the team's address name it is the host's front door, and the words say where to go. */
export function hostBilling(slug: string | null | undefined): { url: string; words: string } {
  const s = String(slug || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(s)
    ? { url: `https://app.netlify.com/teams/${s}/billing/general`, words: 'Usage & billing at Netlify' }
    : { url: 'https://app.netlify.com/', words: 'Open Netlify, then Usage & billing' };
}

/** Why the credits used aren't known: a count still running, lists that couldn't be read, or a
 *  plan that didn't say when its period began. */
export type CountWhy = 'counting' | 'unreadable' | 'no_period' | null;
/** The plan as the host tells it, with the credits used filled in (item 448). */
export interface HostCredits extends HostPlan {
  used_from: 'host' | 'count' | null;   // the host's own figure (above 0), counted at the host, or not known
  counted: HostCount | null;
  count_why: CountWhy;                   // when used_from is null on a plan that was read
  billing: { url: string; words: string };
}
/** Pure: the plan with its credits used: the host's own figure when it gave one to believe, else
 *  the count, else not known and why. */
export function withHostCount(plan: HostPlan, count: HostCount | null, why: CountWhy = null): HostCredits {
  const billing = hostBilling(plan.slug);
  if (!plan.ok) return { ...plan, used_from: null, counted: null, count_why: null, billing };
  if (plan.credits_used !== null) return { ...plan, used_from: 'host', counted: null, count_why: null, billing };
  if (count) return { ...plan, credits_used: count.credits, used_from: 'count', counted: count, count_why: null, billing };
  return { ...plan, used_from: null, counted: null, count_why: why || 'unreadable', billing };
}

// The count, kept in this process like the plan read (lib/netlify.ts readHostPlan): the health
// check runs every 5 minutes and is slow already, so a fresh count is used as it is, one count
// runs at a time with every caller sharing it, and while a new one runs the last one answers.
const COUNT_FRESH_MS = 30 * 60_000;        // a count this new is used as it is
const COUNT_KEEP_MS = 6 * 60 * 60_000;     // an older one answers while a new count runs, up to this old
const COUNT_RETRY_MS = 5 * 60_000;         // after a count that failed, the host is asked again no sooner
const COUNT_CALL_MS = 5000;                // each page of a list
const COUNT_ALL_MS = 20_000;               // the whole count, every page of every list
const COUNT_PER_PAGE = 100, COUNT_SITE_PAGES = 5, COUNT_DEPLOY_PAGES = 10, COUNT_AT_ONCE = 4;
/** How long a caller waits for a count not made yet, unless it says otherwise. */
export const HOST_COUNT_WAIT_MS = 2500;
let countMemo: { key: string; at: number; count: HostCount } | null = null;
let countFailed: { key: string; at: number } | null = null;
let countRun: { key: string; p: Promise<HostCount | null> } | null = null;
/** Tests: forget the kept count. */
export function forgetHostCount(): void { countMemo = null; countFailed = null; countRun = null; }

// Every page with a short timeout, inside one deadline. Null when the projects couldn't be listed.
async function countAtHost(sinceIso: string, team: { id?: string | null; slug?: string | null }): Promise<HostCount | null> {
  const since = Date.parse(sinceIso);
  // item 526: the last 7 days' publishes too, for the pace
  const recentIso = recentSince(sinceIso, new Date().toISOString()), recentMs = Date.parse(recentIso);
  const deadline = Date.now() + COUNT_ALL_MS;
  const left = () => Math.min(COUNT_CALL_MS, deadline - Date.now());
  const sites: TeamSite[] = [];
  let listedAll = false;
  for (let page = 1; page <= COUNT_SITE_PAGES && left() > 0; page++) {
    const r = await listTeamSites(page, COUNT_PER_PAGE, left());
    if (!r.ok) { if (page === 1) return null; break; }
    sites.push(...r.sites);
    if (r.sites.length < COUNT_PER_PAGE) { listedAll = true; break; }
  }
  // no project on the team (the app itself is one) means something is off: no figure, never a quiet 0
  const onTeam = projectsToCount(sites, team, -Infinity);
  if (!onTeam.length) return null;
  const tallies = await fewAtATime(projectsToCount(onTeam, {}, since), COUNT_AT_ONCE, async (s) => {
    let paid = 0, recent = 0;
    for (let page = 1; page <= COUNT_DEPLOY_PAGES; page++) {
      if (left() <= 0) return { paid, done: false, recent };
      const r = await listDeployPage(s.id, page, COUNT_PER_PAGE, left());
      if (!r.ok) return { paid, done: false, recent };
      const p = deployPage(r.deploys, since, COUNT_PER_PAGE, recentMs);
      paid += p.paid; recent += p.recent ?? 0;
      if (p.done) return { paid, done: true, recent };
    }
    return { paid, done: false, recent };
  });
  return hostCountFrom(tallies, sinceIso, new Date().toISOString(), listedAll, recentIso);
}
// What the promise settled to within `ms`, or undefined while it hasn't.
async function settledWithin<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([p, new Promise<undefined>((res) => { t = setTimeout(() => res(undefined), Math.max(0, ms)); })]); }
  finally { if (t !== undefined) clearTimeout(t); }
}
// A count still running when its caller has answered goes on (Supabase Edge Functions keep the
// work alive with EdgeRuntime.waitUntil), so the next caller has it.
function keepGoing(p: Promise<unknown>): void {
  try {
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(p.catch(() => null));
  } catch { /* best effort */ }
}

/** Builder item 448: the paid publishes at the host since `sinceIso`, counted from every
 *  project's deploy list. Kept 30 minutes in this process; one count at a time, shared by every
 *  caller; a caller waits at most `waitMs`, and while a newer count runs the last one, up to six
 *  hours old, answers. `why` says what's missing when there is no count. Never throws. */
export async function countHostPublishes(sinceIso: string, team: { id?: string | null; slug?: string | null } = {}, waitMs = HOST_COUNT_WAIT_MS): Promise<{ count: HostCount | null; why: CountWhy }> {
  try {
    if (!netlifyConfigured() || !Number.isFinite(Date.parse(sinceIso))) return { count: null, why: 'unreadable' };
    const key = `${team.id || team.slug || ''}|${sinceIso}`;
    const now = Date.now();
    const memo = countMemo && countMemo.key === key ? countMemo : null;
    if (memo && now - memo.at < COUNT_FRESH_MS) return { count: memo.count, why: null };
    const kept = memo && now - memo.at < COUNT_KEEP_MS ? memo.count : null;
    if (countFailed && countFailed.key === key && now - countFailed.at < COUNT_RETRY_MS) return { count: kept, why: kept ? null : 'unreadable' };
    let run = countRun && countRun.key === key ? countRun.p : null;
    if (!run) {
      const p: Promise<HostCount | null> = countAtHost(sinceIso, team).catch(() => null).then((c) => {
        if (c) { countMemo = { key, at: Date.now(), count: c }; countFailed = null; } else countFailed = { key, at: Date.now() };
        if (countRun && countRun.p === p) countRun = null;
        return c;
      });
      countRun = { key, p };
      keepGoing(p);
      run = p;
    }
    const got = await settledWithin(run, waitMs);
    if (got === undefined) return { count: kept, why: kept ? null : 'counting' };
    return got ? { count: got, why: null } : { count: kept, why: kept ? null : 'unreadable' };
  } catch { return { count: null, why: 'unreadable' }; }
}

/** Builder item 448: THE read of the hosting account's credits. The plan as the host tells it
 *  (lib/netlify.ts readHostPlan), with the credits used: the host's own figure when above 0, else
 *  counted from the host's deploy lists, else not known with why. Health's Hosting card, Usage
 *  and Home's 75% row read this, and items 526 and 551 build on it. `waitMs` caps the wait for a
 *  count not made yet. Never throws. */
export async function readHostCredits(nowIso = new Date().toISOString(), opts: { waitMs?: number } = {}): Promise<HostCredits> {
  const plan: HostPlan = await readHostPlan(nowIso).catch(() => ({ ok: false, team: null, plan: null, credits_included: null, credits_used: null, period_start: null, next_period_start: null, exceeded: false, read_at: nowIso, why: 'unreadable' }));
  if (!plan.ok || plan.credits_used !== null) return withHostCount(plan, null);
  const since = countSince(plan, nowIso);
  if (!since) return withHostCount(plan, null, 'no_period');
  const { count, why } = await countHostPublishes(since, { id: plan.account_id, slug: plan.slug }, opts.waitMs ?? HOST_COUNT_WAIT_MS);
  return withHostCount(plan, count, why);
}
