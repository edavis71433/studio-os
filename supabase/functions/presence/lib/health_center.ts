// ── PT-8: Admin Health Center — ONE operational read, no duplicate monitoring ─
// Unifies the signals the platform already produces (the Phase-J activation
// dashboard, the cron ledger, the domain watch, billing/entitlement states, AI
// usage, email config, publish/run errors, active notices) into one calm status
// per area. It reads what exists; it does not add a second monitoring system.
// Pure: the /system/health route feeds it already-loaded counts.

import { COPY_PAGE, NIGHTLY_PAGE, PROOF_PAGE } from './github_pages.ts';   // builder items 754 and 952
import type { GithubHealth } from '../ops/outside_copies.ts';
import { FILES_PAGE } from './github_pages.ts';   // builder item 1210
import { stockHealthWords } from './stock/health.ts';
import { changesArea } from './schema_ledger.ts';
import { hostPace, hostPaceWords, hostLevel, CREDITS_PER_PUBLISH, type HostCount, type CountWhy } from './host_credits.ts';   // builder items 358, 448 and 526: the credits left, the pace, the count, the level
import { emailMeter, databaseMeter, allowances, type EmailUse, type CallsUse, type DbUse, type MeterLevel, type SentBy } from './usage_meters.ts';   // builder item 551

export interface HealthCenterInputs {
  nowIso: string;
  cronLastRunAt: string | null;
  secretsMissingRequired: string[];
  domainsWatched: number;
  domainsExpiringSoon: number;
  /** builder item 363: the studio's own domain, in words, and whether it renews within 30 days (ops/own_domain.ts) */
  ownDomain?: { words: string; soon: boolean } | null;
  /** builder item 534: trashPaused, plans paused because their site is in the Trash (not payment trouble) */
  billing: { active: number; paused: number; lapsed: number; trashPaused?: number };
  aiConfigured: boolean;
  aiOpsThisMonth: number;
  emailConfigured: boolean;
  /** builder list item 393: kept emails waiting to be tried again, and those given up on in the
   *  last 7 days (email_outbox); null when they couldn't be counted. Left out, not shown. */
  outbox?: { waiting: number | null; gaveUp7d: number | null;
    /** builder item 449 (0306): waiting over an hour, and given up on in the last day: either turns Health red */
    waitingOverHour?: number | null; gaveUpToday?: number | null };
  sitesLive: number;
  failedPublishes: number;
  failedRuns: number;
  activeNotices: number;
  backupsVerified: boolean;   // owner confirms a restore drill was done
  /** builder item 754: the daily outside copy and the nightly full test run, as GitHub last told it
   *  (ops/outside_copies.ts githubHealth). Left out, Backups says it isn't known and Nightly test run isn't shown;
   *  null, when that file couldn't be loaded, both say they can't tell (builder item 761). */
  github?: GithubHealth | null;
  /** builder item 1210: the daily copy of the uploaded files, the same way (ops/outside_copies.ts copyHealth). Left out,
   *  its card isn't shown; null, it says it can't tell. */
  filesCopy?: GithubHealth['copy'] | null;
  /** sales item 131: which kind of Stripe key Studio OS holds, from its prefix only
   *  (commerce/stripe.ts heldKeyKind). Left out, the area isn't shown; null, when that file couldn't be loaded, it
   *  says it can't tell (builder item 761). */
  stripeKey?: { kind: 'restricted' | 'secret' | 'none' | 'other'; live: boolean | null } | null;
  /** item 263: whether the stock photo library answers (lib/stock/health.ts). Left out, the area isn't shown. */
  stock?: { configured: boolean; answered: boolean | null; status: number; provider: string } | null;
  /** builder list item 269: the host's plan as the host tells it; item 448: with the credits used
   *  (lib/host_credits.ts readHostCredits). Left out, the area isn't shown. */
  hosting?: HostingRead | null;
  /** builder item 526: the week's busiest site, when one ran far above its usual week
   *  (ops/hosting_watch.ts readTrafficWeek). Shown on the Hosting card; left out, nothing is said. */
  trafficWeek?: TrafficWeek | null;
  /** builder list item 416: server crashes (ops_errors rows), null when they couldn't be counted.
   *  Left out, the area isn't shown. */
  crashes?: { lastHour: number | null; lastDay: number | null; alarmAbove: number;
    /** builder item 460 (0306): the day's crashes by route, how many routes crashed `repeatAt` times or more */
    byRoute?: Record<string, number> | null; repeats?: number | null; repeatAt?: number };
  /** builder list item 420: the newest change in the database's change ledger (null: no ledger
   *  yet). Left out, the area isn't shown. */
  changesNewest?: number | null;
  /** builder item 551: the email service's figure for the month, the database's sizes and the
   *  app's calls this month, from the ops row (lib/usage_meters.ts). Left out, the two cards aren't
   *  shown; null when the row couldn't be read. */
  meters?: { email: EmailUse | null; calls: CallsUse | null; db: DbUse | null; by?: SentBy | null } | null;
}

/** Builder item 460: the route that crashed most in the last day, said plainly ("POST /stock/import, 6 times"). Pure. */
export function busiestCrash(byRoute: Record<string, number> | null | undefined): { route: string; n: number } | null {
  let best: { route: string; n: number } | null = null;
  for (const [route, n] of Object.entries(byRoute || {})) if (n > 0 && (!best || n > best.n)) best = { route: route.replace(/^presence:/, ''), n };
  return best;
}
/** Builder item 460: crashes in the last day on the stock photo routes (adding or searching a photo). Pure. */
export function stockCrashes(byRoute: Record<string, number> | null | undefined): number {
  return Object.entries(byRoute || {}).filter(([route]) => /\/stock(\/|$)/.test(route)).reduce((a, [, n]) => a + (Number(n) || 0), 0);
}

/** Pure: the Server crashes area (builder list item 416). */
export function crashesArea(c: NonNullable<HealthCenterInputs['crashes']>): { state: AreaState; detail: string } {
  if (c.lastHour === null || c.lastDay === null) return { state: 'attention', detail: 'Crashes couldn’t be counted just now.' };
  const n = (x: number) => `${x} crash${x === 1 ? '' : 'es'}`;
  if (c.lastHour > c.alarmAbove) return { state: 'attention', detail: `${n(c.lastHour)} in the last hour: something is broken for someone, and the alarm is sounding. The newest are listed below.` };
  // builder item 460: while traffic is small, the same route crashing twice in a day sounds it too
  const worst = busiestCrash(c.byRoute);
  if ((c.repeats ?? 0) > 0 && worst && worst.n >= (c.repeatAt ?? 2)) return { state: 'attention', detail: `${worst.route} crashed ${worst.n} times in the last day: the same thing failing again is broken for everyone who tries it, and the alarm is sounding. The newest are listed below.` };
  if (c.lastDay > 0) return { state: 'attention', detail: `${n(c.lastDay)} in the last day${c.lastHour ? `, ${c.lastHour} of them in the last hour` : ''}. The newest are listed below.` };
  return { state: 'ok', detail: 'No crashes in the last day.' };
}
/** Pure: the Email delivery area (builder list item 393), with what the outbox holds. */
export function emailArea(configured: boolean, outbox?: HealthCenterInputs['outbox']): { state: AreaState; detail: string } {
  if (!configured) return { state: 'off', detail: 'Not configured: no email can be sent.' };
  if (!outbox) return { state: 'ok', detail: 'Configured: notices and receipts can send.' };
  if (outbox.waiting === null || outbox.gaveUp7d === null) return { state: 'attention', detail: 'Configured, but the emails waiting to be sent again couldn’t be counted just now.' };
  const n = (x: number) => `${x} important email${x === 1 ? '' : 's'}`;
  const parts: string[] = [];
  // builder item 449: these two turn Health red (routes/system.ts judgeHealth), so they lead
  if ((outbox.waitingOverHour ?? 0) > 0) parts.push(`${n(outbox.waitingOverHour!)} ${outbox.waitingOverHour === 1 ? 'has' : 'have'} waited over an hour: the email service isn’t taking them, so invoices and sign-in links that say "sent" haven’t gone. Health is red until they go.`);
  if ((outbox.gaveUpToday ?? 0) > 0) parts.push(`${n(outbox.gaveUpToday!)} ${outbox.gaveUpToday === 1 ? 'was' : 'were'} given up on in the last day.`);
  if (outbox.waiting > 0) parts.push(`${n(outbox.waiting)} (money, sign-in or agreements) ${outbox.waiting === 1 ? 'is' : 'are'} waiting: the email service didn’t take ${outbox.waiting === 1 ? 'it' : 'them'}, and ${outbox.waiting === 1 ? 'it is' : 'each is'} tried again every 15 minutes for a day.`);
  if (outbox.gaveUp7d > 0) parts.push(`${n(outbox.gaveUp7d)} couldn’t be sent in the last 7 days; the site that sent each one was told.`);
  return parts.length ? { state: 'attention', detail: parts.join(' ') } : { state: 'ok', detail: 'Configured: nothing waiting, every important email went out.' };
}
export interface HostingRead {
  ok: boolean; team: string | null; plan: string | null; credits_included: number | null; credits_used: number | null; period_start: string | null; next_period_start: string | null; exceeded: boolean; read_at: string; why: string | null;
  /** builder item 448 (lib/host_credits.ts readHostCredits): where the credits used came from, the
   *  count behind them, why they aren't known, and the host's billing page */
  used_from?: 'host' | 'count' | null; counted?: HostCount | null; count_why?: CountWhy; billing?: { url: string; words: string } | null;
}

/** Builder item 526: the weekly read of each site's page views (ops/hosting_watch.ts). `runaway`
 *  is the site far above its usual week, if one is. */
export interface TrafficWeek { read_at: string; sites: number; runaway: { site_id: string; name: string; views: number; usual: number; ratio: number | null } | null }

/** Pure, builder item 526: the runaway site in words, for the Hosting card and the email. */
export function runawayWords(t: TrafficWeek | null | undefined): string {
  const r = t && t.runaway;
  if (!r) return '';
  const n = (x: number) => Math.round(x).toLocaleString('en-US');
  const times = r.ratio === null ? 'with almost none in a usual week' : `about ${r.ratio} times its usual week`;
  return `Busiest site this week: ${r.name}, ${n(r.views)} page views, ${times}. Visits spend credits too, so look at it if the credits are going fast.`;
}

/** Pure: the Hosting area's state and words, from the host's answer. Builder item 448: credits
 *  used that aren't known are a grey "Not known", never a green OK, and every card the host was
 *  asked for links its billing page, where the real balance is. Builder item 526: amber when the
 *  credits are 75% used or the week's pace runs out before the renewal, red (`urgent`) at 90% or
 *  a run-out within 7 days, and red when they are used up; at zero the host pauses every client
 *  site, not only publishing, and the card says so. */
export function hostingArea(h: HostingRead | null | undefined, traffic?: TrafficWeek | null): { state: AreaState; detail: string; link?: { href: string; words: string }; urgent?: true } {
  if (!h) return { state: 'off', detail: 'No hosting key is set, so nothing is published from here.' };
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null);
  const n = (x: number) => Math.round(x).toLocaleString('en-US');
  const link = h.billing && /^https:\/\/app\.netlify\.com\//.test(h.billing.url) ? { href: h.billing.url, words: h.billing.words } : undefined;
  const busy = runawayWords(traffic);
  const withLink = (state: AreaState, detail: string, urgent = false) => {
    const d = busy && state !== 'off' ? `${detail} ${busy}` : detail;
    const a: { state: AreaState; detail: string; link?: { href: string; words: string }; urgent?: true } = link ? { state, detail: d, link } : { state, detail: d };
    if (urgent) a.urgent = true;
    return a;
  };
  if (!h.ok) {
    if (h.why === 'no_token') return { state: 'off', detail: 'No hosting key is set, so nothing is published from here.' };
    if (h.why === 'refused') return withLink('attention', 'The hosting key can’t read the team’s plan. Check the key at the host.');
    return withLink('attention', 'The host’s plan couldn’t be read just now.');
  }
  const plan = [h.plan, h.credits_included !== null ? `${h.credits_included.toLocaleString('en-US')} credits a period` : null].filter(Boolean).join(', ') || 'Plan read';
  const renews = day(h.next_period_start);
  // item 526: used up means every client site is paused, not only publishing
  if (h.exceeded) return withLink('attention', `The host’s credits are used up, so every client site is paused: visitors see the host’s “Site not available” page, and nothing can publish${renews ? ` until it renews ${renews}` : ''}. Add credits at the host now.`, true);
  // builder item 358: the credits left, how long they last at this pace, and that publishing is on;
  // item 526: the level decides the colour, and an amber or red card says what is at stake
  const pace = hostPace(h);
  const level = hostLevel(h);
  if (pace && level) {
    const pct = Math.min(100, Math.floor(pace.pct * 100));
    const how = hostPaceWords(pace) || (renews ? `It renews ${renews}.` : '');
    const state: AreaState = level === 'ok' ? 'ok' : 'attention';
    const urgent = level === 'act' || level === 'out';
    const stake = level === 'ok' ? 'Sites are up and publishing is on.'
      : urgent ? 'Sites are up and publishing is on for now. At zero credits the host pauses every client site, not only publishing, unless auto recharge is on: turn it on or add credits at the host now.'
      : 'Sites are up and publishing is on. At zero credits the host pauses every client site, not only publishing, unless auto recharge is on, so check it at the host.';
    // item 448: counted at the host, from its own deploy lists
    if (h.used_from === 'count' && h.counted) {
      const c = h.counted;
      const tally = `${n(c.publishes)} publish${c.publishes === 1 ? '' : 'es'} at the host since ${day(c.since)}, at ${CREDITS_PER_PUBLISH} credits each`;
      // item 526: what this week's pace is made of
      const week = c.recent && pace.basis === 'week' ? ` ${n(c.recent.publishes)} of them in the last 7 days.` : '';
      if (!c.complete) return withLink(state === 'ok' ? 'unknown' : state, `${plan}; at least ${n(pace.used)} credits used, counted from the publishes: ${tally}. Some projects at the host couldn’t be read, so the real figure may be higher.${renews ? ` It renews ${renews}.` : ''}${state === 'ok' ? '' : ` ${stake}`}`, urgent);
      return withLink(state, `${plan}; about ${n(pace.used)} credits used, counted from the publishes: ${tally}.${week} Visits spend credits too and aren’t in the count. About ${n(pace.left)} of ${n(pace.included)} left, ${pct}% used. ${how ? how + ' ' : ''}${stake}`, urgent);
    }
    return withLink(state, `${plan}; ${n(pace.left)} of ${n(pace.included)} credits left, ${pct}% used. ${how ? how + ' ' : ''}${stake}`, urgent);
  }
  // item 448: not known is grey, and says why and where the real figure is
  const why = h.count_why === 'counting' ? 'its publishes are still being counted, so look again in a minute'
    : h.count_why === 'no_period' ? 'it didn’t say when the billing period began, so its publishes couldn’t be counted'
    : 'its publishes couldn’t be counted just now';
  return withLink('unknown', `${plan}${renews ? `, renews ${renews}` : ''}. Credits used: not known. The host reports 0, which it does even when credits were spent, and ${why}. At zero credits the host pauses every site, so check its Usage & billing page.`);
}

/** 'unknown' (builder item 448): the area couldn't be judged, so it is grey, never a green OK. */
export type AreaState = 'ok' | 'attention' | 'off' | 'unknown';
export interface HealthArea { key: string; label: string; state: AreaState; detail: string; link?: { href: string; words: string };
  /** builder item 526: red, not amber: act now (the hosting credits about to run out, or out). Still 'attention' to every other reader. */
  urgent?: true }

/** One status per operational area + an honest overall. Pure. */
export function summarizeHealthCenter(i: HealthCenterInputs): { overall: AreaState; urgent?: true; areas: HealthArea[] } {
  const areas: HealthArea[] = [];
  const add = (key: string, label: string, state: AreaState, detail: string, link?: HealthArea['link'], urgent?: boolean) => { const a: HealthArea = link ? { key, label, state, detail, link } : { key, label, state, detail }; if (urgent) a.urgent = true; areas.push(a); };

  // core / secrets
  // builder item 360: the plumbing in plain words
  add('platform', 'Studio OS settings', i.secretsMissingRequired.length ? 'attention' : 'ok',
    i.secretsMissingRequired.length ? `These settings are missing: ${i.secretsMissingRequired.join(', ')}.` : 'Every setting Studio OS needs is in place.');

  // cron (fresh if it ran within the last ~30 minutes)
  const cronFresh = !!i.cronLastRunAt && (Date.parse(i.nowIso) - Date.parse(i.cronLastRunAt)) <= 30 * 60_000;
  add('cron', 'Timed jobs', cronFresh ? 'ok' : 'attention',
    i.cronLastRunAt ? (cronFresh ? 'The 15-minute job ran in the last half hour, as it should.' : `The 15-minute job last ran ${humanAgo(i.cronLastRunAt, i.nowIso)}. It should run every 15 minutes, so check it is still switched on.`) : 'The 15-minute job hasn’t run yet.');

  // domains
  // builder item 363: the studio's own domain is watched too, and named first
  const own = i.ownDomain || null;
  const clientWords = i.domainsWatched === 0 ? (own ? 'No client domain to watch yet.' : 'No custom domains to watch.') : (i.domainsExpiringSoon > 0 ? `${i.domainsExpiringSoon} expiring within 30 days.` : `${i.domainsWatched} watched, all healthy.`);
  add('domains', 'Domains', i.domainsExpiringSoon > 0 || own?.soon ? 'attention' : 'ok', own ? `${own.words} ${clientWords}` : clientWords);

  // billing
  const billTrouble = i.billing.paused + i.billing.lapsed;
  add('billing', 'Billing', billTrouble > 0 ? 'attention' : 'ok',
    // builder item 460: say what is counted (it read "10 active, all current")
    // sales item 231 (follow-up): it said "10 Studio OS plans active" beside 8 sites; say what is counted
    (billTrouble > 0 ? `${i.billing.paused} with payment trouble, ${i.billing.lapsed} lapsed.` : `${i.billing.active} Studio OS plan${i.billing.active === 1 ? '' : 's'} active, all paid up. Every account with a plan counts: client sites, archived ones and your studio’s own.`)
      // builder item 534: a site in the Trash pauses its plan, so nobody pays for it there; said apart, never as trouble
      + (i.billing.trashPaused ? ` ${i.billing.trashPaused} paused while ${i.billing.trashPaused === 1 ? 'its site is' : 'their sites are'} in the Trash.` : ''));

  // the Stripe key (sales item 131): a full-power key works, but a leak of it could
  // refund, pay out and change settings, so it asks for a look until it's swapped
  if (i.stripeKey) {
    const k = i.stripeKey;
    add('stripe_key', 'Stripe key', k.kind === 'none' ? 'off' : k.kind === 'restricted' && k.live === true ? 'ok' : 'attention',
      k.kind === 'none' ? 'No Stripe key is set, so invoices can’t be paid online.'
        : k.kind === 'other' ? 'The Stripe key isn’t one Stripe gives out. Check the STRIPE_SECRET setting.'
        : k.live === false ? 'This is a test key, so real payments can’t be taken.'
        : k.kind === 'secret' ? 'Studio OS holds a full-power Stripe key. Swap it for a restricted key that can do only what Studio OS needs.'
        : 'A restricted key that can do only what Studio OS needs. Check its permissions to see each one.');
  } else if (i.stripeKey === null) add('stripe_key', 'Stripe key', 'unknown', 'Can’t tell which kind of Stripe key is set: it couldn’t be read just now.');

  // stock photos (item 263): a refused key used to fail every search quietly
  if (i.stock !== undefined) {
    const w = stockHealthWords(i.stock);
    // builder item 460: the library can answer while adding a photo crashes; the crash list decides too
    const crashed = stockCrashes(i.crashes?.byRoute);
    if (crashed > 0) add('stock', 'Stock photos', 'attention', `Adding a stock photo crashed ${crashed} time${crashed === 1 ? '' : 's'} in the last day, so the photos didn’t come in. The newest are listed under Server crashes.`);
    else add('stock', 'Stock photos', w.state, w.detail);
  }

  // AI
  add('ai', 'AI', i.aiConfigured ? 'ok' : 'off',
    i.aiConfigured ? `On: ${i.aiOpsThisMonth} AI request${i.aiOpsThisMonth === 1 ? '' : 's'} this month.` : 'Off: the AI helpers stay hidden until an AI key is set.');

  // email (builder list item 393: what the outbox holds)
  { const e = emailArea(i.emailConfigured, i.outbox); add('email', 'Email delivery', e.state, e.detail); }

  // usage
  add('usage', 'Usage', 'ok', `${i.sitesLive} site${i.sitesLive === 1 ? '' : 's'} live.`);

  // hosting (builder list item 269): the host's plan, as the host tells it; item 448: the credits
  // used counted at the host, grey when not known, with the host's billing page
  // item 526: amber or red with the forecast, and the week's runaway site when there is one
  if (i.hosting !== undefined) { const h = hostingArea(i.hosting, i.trafficWeek); add('hosting', 'Hosting', h.state, h.detail, h.link, h.urgent); }

  // builder item 551: the other two pools that stop every client at once, beside hosting: the
  // email service's monthly allowance and the database's limits, amber at 75% and red at 90%
  if (i.meters !== undefined) {
    const m = i.meters, a = allowances();
    const stateOf = (l: MeterLevel | null): AreaState => (l === null ? 'unknown' : l === 'ok' ? 'ok' : 'attention');
    if (i.emailConfigured) {
      // the one email card: the service's count, with builder item 533's own count by sender under it
      const e = emailMeter(m ? m.email : null, a, i.nowIso, m ? m.by ?? null : null);
      add('email_use', 'Emails this month', m ? stateOf(e.level) : 'unknown', m ? e.words : 'The email reading couldn’t be loaded just now.', { href: 'https://resend.com/settings/usage', words: 'Usage at Resend' }, e.level === 'act');
    }
    const d = databaseMeter(m ? m.db : null, m ? m.calls : null, a, i.nowIso);
    add('database_use', 'Database use', m ? stateOf(d.level) : 'unknown', m ? d.words : 'The database reading couldn’t be loaded just now.', { href: 'https://supabase.com/dashboard/org/_/usage', words: 'Usage at Supabase' }, d.level === 'act');
  }

  // server crashes (builder list item 416): every crashed request writes one row; nothing read them before
  if (i.crashes !== undefined) { const c = crashesArea(i.crashes); add('crashes', 'Server crashes', c.state, c.detail); }

  // database changes (builder list item 420): the ledger's newest number against the code's
  if (i.changesNewest !== undefined) { const c = changesArea(i.changesNewest); add('changes', 'Database changes', c.state, c.detail); }

  // errors (builder item 460: crashes are failures too; it said "No recent failures" beside a list of them)
  const crashedDay = Math.max(0, Number(i.crashes?.lastDay ?? 0) || 0);
  const errs = i.failedPublishes + i.failedRuns + crashedDay;
  const errParts = [
    i.failedPublishes ? `${i.failedPublishes} failed publish${i.failedPublishes === 1 ? '' : 'es'}` : '',
    i.failedRuns ? `${i.failedRuns} failed run${i.failedRuns === 1 ? '' : 's'}` : '',
    crashedDay ? `${crashedDay} crash${crashedDay === 1 ? '' : 'es'} in the last day` : '',
  ].filter(Boolean);
  add('errors', 'Errors', errs > 0 ? 'attention' : 'ok',
    errs > 0 ? `${errParts.join(', ')}.` : 'No recent failures.');

  // alerts (active notices across the platform)
  add('alerts', 'Alerts', i.activeNotices > 0 ? 'attention' : 'ok',
    i.activeNotices > 0 ? `${i.activeNotices} active customer notice${i.activeNotices === 1 ? '' : 's'}.` : 'Nothing outstanding.');

  // backups — honest: 'attention' until a restore drill is confirmed
  // builder item 754: and only as sure as GitHub's last answer. It said "backed up every day" whatever had happened
  // builder item 952: and beside it, when a copy was last loaded into a database and checked
  const copy = i.github?.copy, proof = i.github?.proof;
  add('backups', 'Backups', !i.backupsVerified || copy?.state === 'attention' || proof?.state === 'attention' ? 'attention' : proof?.state === 'unknown' ? 'unknown' : copy ? copy.state : 'unknown',
    `${copy ? copy.words : 'Whether the daily outside copy is up to date isn’t known here.'} ${proof ? `${proof.words} ` : ''}${i.backupsVerified ? 'A restore has been tried.' : 'A restore hasn’t been tried yet.'}`,
    copy?.state === 'attention' ? { href: COPY_PAGE, words: 'See the copies at GitHub' } : proof?.state === 'attention' ? { href: PROOF_PAGE, words: 'See the weekly tries at GitHub' } : undefined);
  if (i.github) add('nightly', 'Nightly test run', i.github.nightly.state, i.github.nightly.words, i.github.nightly.state === 'attention' ? { href: NIGHTLY_PAGE, words: 'See the nightly runs at GitHub' } : undefined);
  else if (i.github === null) add('nightly', 'Nightly test run', 'unknown', 'Can’t tell how the nightly test run went: it couldn’t be read just now.');
  // builder item 1210: the daily copy of the uploaded files, a card of its own by the same rules
  if (i.filesCopy) add('files_copy', 'Copy of uploaded files', i.filesCopy.state, i.filesCopy.words, i.filesCopy.state === 'attention' ? { href: FILES_PAGE, words: 'See the copies at GitHub' } : undefined);
  else if (i.filesCopy === null) add('files_copy', 'Copy of uploaded files', 'unknown', 'Can’t tell whether the outside copy of the uploaded files is up to date: it couldn’t be read just now.');

  const overall: AreaState = areas.some((a) => a.state === 'attention') ? 'attention' : 'ok';
  // builder item 526: a red area makes the page's banner red; `overall` stays 'attention' for every other reader
  return areas.some((a) => a.urgent) ? { overall, urgent: true as const, areas } : { overall, areas };
}

function humanAgo(iso: string, nowIso: string): string {
  const mins = Math.floor((Date.parse(nowIso) - Date.parse(iso)) / 60_000);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
