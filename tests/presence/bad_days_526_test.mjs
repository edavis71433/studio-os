// ── Builder item 526: the hosting account's bad days ────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/bad_days_526_test.mjs
//
// Whole-product check of Nov 29 2026 and the live test of Nov 30. Every client site shares one
// hosting account: at zero credits the host pauses every one of them, not only publishing, and
// visits spend credits too. The uptime round then sent one alarm per site, to the studio and to
// each client; Health's Hosting card stayed green while its own pace ran out before the renewal,
// and that pace averaged the whole period, so a busy first week said "Dec 6" while this week's
// pace lasted past the Dec 11 renewal. Now:
//   1  the pace comes from the last 7 days' publishes when the count has them
//   2  the credits' level: amber at 75% or a run-out before the renewal, red at 90% or a run-out
//      within 7 days, and used up; Health's card and Home's row follow it
//   3  the credits watch emails the platform once per level a billing period, never twice
//   4  the weekly read of each site's page views names a runaway site on Health's card
//   5  most sites failing the same round is ONE alarm to the studio: client emails held, quiet
//      recovery, a site still down afterwards alarms on its own; before migration 0335, as before
// The database is fake_pgrst, the host and the probes are answered here, the clock is pinned.
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-11-30T12:00:00.000Z';
let restoreClock = pinClock(NOW);
const moveClock = (iso) => { restoreClock(); restoreClock = pinClock(iso); };
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('OPS_ALERT_EMAIL', 'ops@platform.test');
Deno.env.set('PLATFORM_REPLY_TO', 'studio@studio.test');
Deno.env.delete('AGENCY_SITE_ID');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const db = installFakePostgrest({});
const pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const eq = (n, got, want) => { const g = JSON.stringify(got), x = JSON.stringify(want); ok(n, g === x, `got ${g}, want ${x}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const plain = (s) => !/[—–]/.test(s);   // Eric reads these: no dashes standing in for words

// ── the outside world, answered here: the host's plan and deploy lists, the sites' own
//    addresses (the uptime probe), the visit counts, and every email ──
const HOUR = 3600_000, DAY = 24 * HOUR;
const at = (ms) => new Date(ms).toISOString();
const START = Date.parse('2026-11-11T00:00:00Z');
const dep = (ms) => ({ state: 'ready', context: 'production', created_at: at(ms) });
let host;
function hostWorld({ total = 247, week = 15, exceeded = false, period = ['2026-11-11T00:00:00Z', '2026-12-11T00:00:00Z'] } = {}) {
  const now = Date.parse(new Date().toISOString());
  const start = Date.parse(period[0]);
  const deploys = [];
  // `week` paid publishes in the last 7 days, the rest spread over the period before them
  for (let i = 0; i < week; i++) deploys.push(dep(now - (i + 1) * (6.5 * DAY / Math.max(1, week))));
  const before = Math.max(0, total - week), span = Math.max(HOUR, now - 7 * DAY - start);
  for (let i = 0; i < before; i++) deploys.push(dep(now - 7 * DAY - 60_000 - i * (span / Math.max(1, before)) * 0.99));
  deploys.push(dep(start - 5 * HOUR));   // one from before the period, so the list ends
  host = {
    account: { id: 'team-1', slug: 'sample-studio', name: 'Sample Studio', type_name: 'Pro', plan_credits: 5000, capabilities: { credits: { included: 5000, used: 0 } },
      current_billing_period_start: period[0], next_billing_period_start: period[1], usages_exceeded: exceeded },
    sites: [{ id: 'app', account_id: 'team-1', account_slug: 'sample-studio', updated_at: at(now - HOUR), published_deploy: { published_at: at(now - HOUR) }, created_at: '2026-06-19T00:00:00Z' }],
    deploys: { app: deploys },
  };
}
const down = new Set();          // site addresses that don't answer the probe
let visits = { week: {}, five: {} };
const sent = [];
let refuseNewColumns = false;    // a database before migration 0335
const NEW_COLS = /uptime_held_at|hosting_checked_at|hosting_told|traffic_week|mass_down/;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    const page = Number(u.searchParams.get('page') || 1), per = Number(u.searchParams.get('per_page') || 100);
    const slice = (rows) => rows.slice((page - 1) * per, page * per);
    if (p === '/accounts') return json([host.account]);
    if (p === '/sites') return json(slice(host.sites));
    const m = /^\/sites\/([^/]+)\/deploys$/.exec(p);
    if (m) return json(slice([...(host.deploys[m[1]] || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))));
    return json({}, 404);
  }
  if (u.hostname.endsWith('.netlify.app') || u.hostname.endsWith('.example')) {
    return new Response(null, { status: down.has(u.hostname) ? 503 : 200 });
  }
  if (u.hostname === 'api.resend.com') {
    let body = null; try { body = JSON.parse(String(init.body || '')); } catch { /* */ }
    sent.push({ to: Array.isArray(body?.to) ? body.to[0] : body?.to, subject: String(body?.subject || ''), html: String(body?.html || '') });
    return json({ id: 're_' + sent.length });
  }
  if (u.pathname === '/rest/v1/rpc/presence_sites_visitors') {
    let body = null; try { body = JSON.parse(String(init.body || '')); } catch { /* */ }
    const wk = Date.parse(body?.p_since) > Date.parse(new Date().toISOString()) - 8 * DAY;
    const counts = wk ? visits.week : visits.five;
    return json((body?.p_site_ids || []).filter((id) => id in counts).map((id) => ({ site_id: id, visitors: Math.round(counts[id] / 2), pageviews: counts[id] })));
  }
  if (refuseNewColumns && u.pathname.startsWith('/rest/v1/') && NEW_COLS.test(decodeURIComponent(u.search + String(init.body || '')))) {
    return json({ code: '42703', message: 'column does not exist' }, 400);
  }
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const HC = await import(`${P}/lib/host_credits.ts`);
const { forgetHostPlan } = await import(`${P}/lib/netlify.ts`);
const { hostingArea, summarizeHealthCenter, runawayWords } = await import(`${P}/lib/health_center.ts`);
const W = await import(`${P}/ops/hosting_watch.ts`);
const HB = await import(`${P}/monitor/heartbeat.ts`);
const fresh = () => { forgetHostPlan(); HC.forgetHostCount(); };

// ═══ 1. the week's pace ═══
{
  const since = Date.parse('2026-11-11T00:00:00Z'), week = Date.parse('2026-11-23T12:00:00Z');
  const rows = (dates) => dates.map((d) => ({ state: 'ready', context: 'production', created_at: d }));
  const four = rows(['2026-11-29T00:00:00Z', '2026-11-24T00:00:00Z', '2026-11-20T00:00:00Z', '2026-11-01T00:00:00Z']);
  eq('1: a page counts the paid publishes in the last 7 days too, when asked', HC.deployPage(four, since, 100, week), { paid: 3, done: true, recent: 2 });
  eq('1: …and answers as before when not asked', HC.deployPage(four, since, 100), { paid: 3, done: true });
  eq('1: the window is the last 7 days…', HC.recentSince('2026-11-11T00:00:00.000Z', NOW), '2026-11-23T12:00:00.000Z');
  eq('1: …or since the period began, when that is later', HC.recentSince('2026-11-28T00:00:00.000Z', NOW), '2026-11-28T00:00:00.000Z');
  eq('1: the count adds up the week', HC.hostCountFrom([{ paid: 200, done: true, recent: 10 }, { paid: 47, done: true, recent: 5 }], '2026-11-11T00:00:00.000Z', NOW, true, '2026-11-23T12:00:00.000Z').recent,
    { publishes: 15, credits: 225, since: '2026-11-23T12:00:00.000Z' });
  ok('1: a project without its week makes the week unknown, never 0', HC.hostCountFrom([{ paid: 3, done: true, recent: 1 }, { paid: 2, done: true }], 'x', NOW, true, 'y').recent === null
    && !('recent' in HC.hostCountFrom([{ paid: 3, done: true }], 'x', NOW)));

  // the live card of Nov 30: 3,705 of 5,000 used, 247 publishes since Nov 11
  const live = (recent, used = 3705) => ({ ok: true, credits_included: 5000, credits_used: used, period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z', exceeded: false, read_at: NOW,
    used_from: 'count', counted: { publishes: 247, credits: 3705, since: '2026-11-11T00:00:00.000Z', projects: 23, complete: true, counted_at: NOW, ...(recent === undefined ? {} : { recent }) } });
  const old = HC.hostPace(live(undefined));
  eq('1: the whole period’s average said Dec 6 (a count made before 526 is still read that way)', [old.basis, old.daysLeft, old.runsOut.slice(0, 10), old.beforeRenewal], ['period', 6, '2026-12-06', true]);
  const calm = HC.hostPace(live({ publishes: 15, credits: 225, since: '2026-11-23T12:00:00.000Z' }));
  eq('1: this week’s pace (15 publishes) lasts past the Dec 11 renewal', [calm.basis, calm.daysLeft, calm.beforeRenewal], ['week', 40, false]);
  eq('1: …and says so', HC.hostPaceWords(calm), 'At this week’s pace they last until it renews Dec 11.');
  const busy = HC.hostPace(live({ publishes: 98, credits: 1470, since: '2026-11-23T12:00:00.000Z' }));
  eq('1: a busy week (98 publishes) runs out Dec 6, before the renewal', [busy.basis, busy.daysLeft, busy.runsOut.slice(0, 10), busy.beforeRenewal], ['week', 6, '2026-12-06', true]);
  eq('1: …in words', HC.hostPaceWords(busy), 'At this week’s pace that’s about 6 more days, to Dec 6, before it renews Dec 11.');
  const young = HC.hostPace({ ...live({ publishes: 10, credits: 150, since: '2026-11-28T00:00:00.000Z' }, 150), period_start: '2026-11-28T00:00:00Z' });
  ok('1: a period younger than a week is read at its own pace, and says "this pace"', young.basis === 'period' && /^At this pace/.test(HC.hostPaceWords(young)), JSON.stringify(young));
  ok('1: a quiet week (no publishes) lasts: no run-out date', HC.hostPace(live({ publishes: 0, credits: 0, since: '2026-11-23T12:00:00.000Z' })).daysLeft === null);
}

// ═══ 2. the level, the card and Home's row ═══
{
  const W7 = '2026-11-23T12:00:00.000Z';
  const plan = (used, weekCredits, over = {}) => ({ ok: true, team: 'Sample Studio', plan: 'Pro', credits_included: 5000, credits_used: used, period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z', exceeded: false, read_at: NOW, why: null,
    used_from: 'count', counted: { publishes: Math.round(used / 15), credits: used, since: '2026-11-11T00:00:00.000Z', projects: 1, complete: true, counted_at: NOW, recent: { publishes: Math.round(weekCredits / 15), credits: weekCredits, since: W7 } },
    billing: { url: 'https://app.netlify.com/teams/sample-studio/billing/general', words: 'Usage & billing at Netlify' }, ...over });
  eq('2: the levels: green, amber at 75%, amber out before the renewal, red within a week, red at 90%, used up, not known',
    [HC.hostLevel(plan(3705, 225)), HC.hostLevel(plan(3750, 225)), HC.hostLevel(plan(3000, 1400)), HC.hostLevel(plan(3705, 1470)), HC.hostLevel(plan(4500, 225)), HC.hostLevel(plan(5000, 225, { exceeded: true })), HC.hostLevel(plan(null, 0, { counted: null, used_from: null }))],
    ['ok', 'watch', 'watch', 'act', 'act', 'out', null]);
  ok('2: the red line is 90% and a week', HC.HOST_CREDITS_ACT === 0.9 && HC.HOST_ACT_DAYS === 7 && HC.PACE_DAYS === 7);

  const green = hostingArea(plan(3705, 225));
  ok('2: the live figure at this week’s pace is green, and says sites are up', green.state === 'ok' && !green.urgent && /At this week’s pace they last until it renews Dec 11\. Sites are up and publishing is on\.$/.test(green.detail) && /15 of them in the last 7 days\./.test(green.detail) && /Visits spend credits too/.test(green.detail), green.detail);
  const amber = hostingArea(plan(3000, 1400));
  ok('2: out before the renewal, more than a week away: amber, the forecast, and what is at stake', amber.state === 'attention' && !amber.urgent
    && /At this week’s pace that’s about 10 more days, to Dec 10, before it renews Dec 11\./.test(amber.detail) && /At zero credits the host pauses every client site, not only publishing, unless auto recharge is on, so check it at the host\.$/.test(amber.detail), amber.detail);
  const red = hostingArea(plan(3705, 1470));
  ok('2: out within a week: red (urgent), the forecast, and act now', red.state === 'attention' && red.urgent === true && /about 6 more days, to Dec 6/.test(red.detail) && /turn it on or add credits at the host now\.$/.test(red.detail), red.detail);
  const out = hostingArea(plan(5000, 225, { exceeded: true }));
  ok('2: used up: red, every client site paused, visitors see the host’s page, nothing publishes', out.urgent === true && /every client site is paused: visitors see the host’s “Site not available” page, and nothing can publish until it renews Dec 11\. Add credits at the host now\./.test(out.detail), out.detail);
  ok('2: the card never says only publishing stops', [green, amber, red, out].every((a) => !/publishes are paused|publishing is paused/i.test(a.detail) && plain(a.detail)));
  const sum = (hosting) => summarizeHealthCenter({ nowIso: NOW, cronLastRunAt: at(Date.parse(NOW) - 300_000), secretsMissingRequired: [], domainsWatched: 0, domainsExpiringSoon: 0, billing: { active: 1, paused: 0, lapsed: 0 }, aiConfigured: true, aiOpsThisMonth: 0,
    emailConfigured: true, sitesLive: 3, failedPublishes: 0, failedRuns: 0, activeNotices: 0, backupsVerified: true, hosting });
  const sRed = sum(plan(3705, 1470)), sAmber = sum(plan(3000, 1400));
  ok('2: a red card makes the page red, and stays "attention" for every other reader', sRed.urgent === true && sRed.overall === 'attention' && sRed.areas.find((a) => a.key === 'hosting').urgent === true && sRed.areas.filter((a) => a.urgent).length === 1);
  ok('2: an amber card asks for a look and leaves the page amber', !sAmber.urgent && sAmber.overall === 'attention' && !sAmber.areas.some((a) => a.urgent));

  eq('2: Home’s red row says when, and what is at stake', HC.hostingNeed(plan(3705, 1470)),
    { key: 'hosting:2026-11-11:act', what: 'runs out of credits in about 6 days at this week’s pace', when: 'about 1,295 left · renews Dec 11 · at zero every client site is paused unless auto recharge is on' });
  eq('2: Home’s amber row, under 75% but out before the renewal', HC.hostingNeed(plan(3000, 1400)),
    { key: 'hosting:2026-11-11:75', what: 'may run out of credits by Dec 10 at this week’s pace', when: 'about 2,000 left · about 10 days at this week’s pace · renews Dec 11' });
  ok('2: green asks nothing', HC.hostingNeed(plan(3705, 225)) === null);
}

// ═══ 3. the credits watch: one email per level a billing period ═══
const OPS_ROW = () => (db.tables.presence_ops_state || [])[0] || {};
const opsMails = () => sent.filter((m) => m.to === 'ops@platform.test');
{
  db.reset({ presence_ops_state: [{ id: 1, last_digest_at: null }] });
  sent.length = 0; fresh(); hostWorld({ total: 247, week: 98 });
  const r1 = await quiet(() => W.runHostingWatch(NOW));
  eq('3: red the first time this period: one email to the platform', [r1.level, r1.told, opsMails().length], [2, 1, 1]);
  const m = opsMails()[0] || { subject: '', html: '' };
  ok('3: …its words: when, what is at stake, where to act', m.subject === 'Act now: the hosting credits run out in about 6 days' && /every client site, not only publishing/.test(m.html) && /Turn on auto recharge or add credits at the host now/.test(m.html)
    && m.html.includes('https://app.netlify.com/teams/sample-studio/billing/general') && /admin-health\.html/.test(m.html) && plain(m.subject + m.html), JSON.stringify(m));
  eq('3: the ops row remembers the level and the period', [OPS_ROW().hosting_told?.level, OPS_ROW().hosting_told?.period, OPS_ROW().hosting_checked_at], ['act', '2026-11-11', NOW]);
  const r2 = await quiet(() => W.runHostingWatch(NOW));
  ok('3: within 6 hours it doesn’t look again', r2.skipped_not_due === true && opsMails().length === 1);
  moveClock('2026-11-30T18:30:00.000Z'); fresh();
  const r3 = await quiet(() => W.runHostingWatch(new Date().toISOString()));
  ok('3: six hours on, the same level: no second email', r3.told === 0 && r3.level === 2 && opsMails().length === 1, JSON.stringify(r3));
  moveClock('2026-12-01T01:00:00.000Z'); fresh(); hostWorld({ total: 334, week: 98, exceeded: true });
  const r4 = await quiet(() => W.runHostingWatch(new Date().toISOString()));
  const last = opsMails().at(-1) || { subject: '', html: '' };
  ok('3: worse (used up): one more email, and it says every client site is paused', r4.told === 1 && r4.level === 3 && opsMails().length === 2 && last.subject === 'Every client site is paused: the hosting credits are used up' && /visitors see the host’s “Site not available” page/.test(last.html), JSON.stringify(last));
  moveClock('2026-12-12T01:00:00.000Z'); fresh(); hostWorld({ total: 80, week: 80, period: ['2026-12-11T00:00:00Z', '2027-01-11T00:00:00Z'] });
  const r5 = await quiet(() => W.runHostingWatch(new Date().toISOString()));
  ok('3: a new billing period starts afresh: its first red is said again', r5.told === 1 && opsMails().length === 3 && OPS_ROW().hosting_told?.period === '2026-12-11', JSON.stringify({ r5, told: OPS_ROW().hosting_told }));
  ok('3: the rule, pure: green never; first time; worse only', !W.hostingTellNow('ok', 'p', null) && W.hostingTellNow('watch', 'p', null) && !W.hostingTellNow('watch', 'p', { period: 'p', level: 'act' })
    && W.hostingTellNow('act', 'p', { period: 'p', level: 'watch' }) && W.hostingTellNow('watch', 'q', { period: 'p', level: 'out' }));
  moveClock(NOW);
  // the count not done in time: not known, nothing said, and it looks again on the next tick
  db.reset({ presence_ops_state: [{ id: 1 }] }); sent.length = 0; fresh(); hostWorld(); host.sites = [];
  const r6 = await quiet(() => W.runHostingWatch(NOW));
  ok('3: credits not known: nothing said, and the next tick looks again', r6.skipped_not_known === true && !sent.length && !OPS_ROW().hosting_checked_at, JSON.stringify(r6));
  // before migration 0335
  db.reset({ presence_ops_state: [{ id: 1 }] }); sent.length = 0; fresh(); hostWorld({ total: 247, week: 98 }); refuseNewColumns = true;
  const r7 = await quiet(() => W.runHostingWatch(NOW));
  ok('3: before migration 0335 it does nothing (no email every tick)', r7.skipped_unmigrated === true && !sent.length, JSON.stringify(r7));
  refuseNewColumns = false;
}

// ═══ 4. the weekly traffic read ═══
{
  const s = (site_id, views, five, name = site_id) => ({ site_id, name, views, five });
  eq('4: a site far above its usual week is the runaway', W.runawaySite([s('a', 1200, 1500), s('b', 5000, 22000), s('c', 900, 1000)]), { site_id: 'a', name: 'a', views: 1200, usual: 75, ratio: 16 });
  ok('4: busy as usual, or under the floor, is nobody’s runaway', W.runawaySite([s('b', 5000, 22000), s('c', 999, 999)]) === null && W.RUNAWAY_RATIO === 4 && W.RUNAWAY_MIN_VIEWS === 1000);
  eq('4: a site with almost no usual week has no ratio, and still counts past the floor', W.runawaySite([s('n', 2400, 2400)]), { site_id: 'n', name: 'n', views: 2400, usual: 0, ratio: null });
  eq('4: …in words for the card', runawayWords({ read_at: NOW, sites: 3, runaway: { site_id: 'a', name: 'Bluebird Bakery', views: 1200, usual: 75, ratio: 16 } }),
    'Busiest site this week: Bluebird Bakery, 1,200 page views, about 16 times its usual week. Visits spend credits too, so look at it if the credits are going fast.');

  const A = uuid('a'), B = uuid('b');
  db.reset({ presence_ops_state: [{ id: 1 }],
    presence_sites: [{ id: A, edition: 'presence', status: 'live', last_published_at: '2026-11-20T00:00:00Z' }, { id: B, edition: 'presence', status: 'live', last_published_at: '2026-11-21T00:00:00Z' }],
    presence_identity: [{ site_id: A, business_name: 'Bluebird Bakery' }, { site_id: B, business_name: 'Harbor Plumbing' }] });
  visits = { week: { [A]: 1200, [B]: 300 }, five: { [A]: 1500, [B]: 1500 } };
  const r = await quiet(() => W.runTrafficWeek(NOW));
  eq('4: the weekly read keeps the runaway on the ops row', [r.sites, r.runaway, OPS_ROW().traffic_week?.runaway?.name, OPS_ROW().traffic_week?.runaway?.ratio], [2, 1, 'Bluebird Bakery', 16]);
  ok('4: …once a week', (await quiet(() => W.runTrafficWeek(NOW))).skipped_not_due === true && W.trafficWeekDue(OPS_ROW().traffic_week, at(Date.parse(NOW) + 7 * DAY)));
  const card = hostingArea({ ok: true, team: 'S', plan: 'Pro', credits_included: 5000, credits_used: 1000, period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z', exceeded: false, read_at: NOW, why: null }, await W.readTrafficWeek());
  ok('4: Health’s Hosting card names the busiest site', /Busiest site this week: Bluebird Bakery, 1,200 page views, about 16 times its usual week\./.test(card.detail), card.detail);
  const quietWeek = hostingArea({ ok: true, team: 'S', plan: 'Pro', credits_included: 5000, credits_used: 1000, period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z', exceeded: false, read_at: NOW, why: null }, { read_at: NOW, sites: 2, runaway: null });
  ok('4: a week with no runaway says nothing more', !/Busiest/.test(quietWeek.detail));
  visits = { week: {}, five: {} };
}

// ═══ 5. the uptime round: most sites down at once is ONE alarm ═══
const STUDIO = uuid('9');
const sites = [uuid('1'), uuid('2'), uuid('3'), uuid('4')];
const addr = (id) => `presence-${id.replace(/-/g, '').slice(-12)}.netlify.app`;
function fleet() {
  return {
    presence_ops_state: [{ id: 1 }],
    presence_sites: sites.map((id, i) => ({ id, client_id: uuid(String.fromCharCode(97 + i + 10)), edition: 'presence', status: 'live', last_published_at: '2026-11-20T00:00:00Z', custom_domain: null, netlify_site_id: `nf-${i}`, uptime_ok: true, uptime_fail_streak: 0, uptime_checked_at: null, uptime_held_at: null })),
    presence_service_links: sites.map((id) => ({ customer_site_id: id, agency_site_id: STUDIO, status: 'active', created_at: '2026-11-01T00:00:00Z' })),
    presence_identity: [{ site_id: STUDIO, business_name: 'Sample Studio', email: 'studio@studio.test' }],
    clients: sites.map((_, i) => ({ id: uuid(String.fromCharCode(97 + i + 10)), name: `Client ${i + 1}`, email: `client${i + 1}@client.test`, contact_email: null, contact_id: null })),
    presence_plan_notices: [],
  };
}
const round = async (iso) => { moveClock(iso); fresh(); return await quiet(() => HB.runUptimeHeartbeat(25)); };
const mails = (pred) => sent.filter(pred);
const toClients = () => mails((m) => /@client\.test$/.test(m.to));
const site = (id) => db.tables.presence_sites.find((s) => s.id === id);
{
  ok('5: the rule, pure: three or more and more than half', HB.massOutage(4, 4) && HB.massOutage(4, 3) && !HB.massOutage(4, 2) && !HB.massOutage(2, 2) && HB.massOutage(5, 3) && !HB.massOutage(10, 3) && HB.MASS_DOWN_MIN === 3);
  eq('5: the one alarm’s steps: note, tell, wait, all clear, or forget a blip',
    [HB.massStep(true, null, null), HB.massStep(true, 'x', null), HB.massStep(true, 'x', 'y'), HB.massStep(false, 'x', 'y'), HB.massStep(false, 'x', null), HB.massStep(false, null, null)],
    ['seen', 'tell', 'none', 'clear', 'forget', 'none']);

  db.reset(fleet()); sent.length = 0; hostWorld();
  for (const id of sites) down.add(addr(id));
  const r1 = await round('2026-11-30T12:00:00.000Z');
  ok('5: round one, every site down: nothing sent yet (a blip of a round is forgiven)', r1.checked === 4 && r1.mass_down === 1 && r1.held === 0 && sent.length === 0 && !!OPS_ROW().mass_down_seen_at, JSON.stringify(r1));
  const r2 = await round('2026-11-30T12:15:00.000Z');
  const alarm = mails((m) => m.to === 'studio@studio.test');
  ok('5: round two: ONE alarm to the studio, one to the platform, none to any client', r2.held === 4 && r2.confirmed_down === 0 && alarm.length === 1 && opsMails().length === 1 && toClients().length === 0, JSON.stringify({ r2, sent: sent.map((m) => [m.to, m.subject]) }));
  ok('5: …its words: how many, the likely cause, the billing page, that clients weren’t told', alarm[0]?.subject === 'Most client sites aren’t answering: 4 of 4' && /hosting account/.test(alarm[0].html) && /at zero credits the host pauses every client site/.test(alarm[0].html)
    && /Your clients have not been emailed/.test(alarm[0].html) && alarm[0].html.includes('https://app.netlify.com/teams/sample-studio/billing/general') && plain(alarm[0].subject + alarm[0].html), JSON.stringify(alarm[0]));
  ok('5: …no per-site bell notice, and each site still reads "not answering" (its marks stay true)', !(db.tables.presence_plan_notices || []).some((n) => n.kind === 'site_down')
    && sites.every((id) => site(id).uptime_fail_streak === 2 && site(id).uptime_ok === false && !!site(id).uptime_held_at));
  const r3 = await round('2026-11-30T12:30:00.000Z');
  ok('5: round three, still down: nothing more', sent.length === 2 && r3.held === 0, JSON.stringify(sent.map((m) => m.subject)));
  // three come back; one stays down
  for (const id of sites.slice(0, 3)) down.delete(addr(id));
  const r4 = await round('2026-11-30T12:45:00.000Z');
  const clear = mails((m) => m.subject === 'Your client sites are answering again');
  const lone = sites[3];
  ok('5: the round answers again: one all-clear to the studio and one to the platform', r4.mass_down === 0 && clear.length === 1 && mails((m) => m.subject === '[Studio OS ops] Your client sites are answering again').length === 1
    && /3 of the 4 client sites checked answer again/.test(clear[0].html) && /It lasted about 45 minutes\./.test(clear[0].html) && /1 still doesn’t answer, so it gets its own alarm now/.test(clear[0].html), JSON.stringify(clear[0]));
  ok('5: the three back from a held outage say nothing to anyone (nobody was told they went down)', !mails((m) => /back online|is answering again$/i.test(m.subject) && m.subject !== 'Your client sites are answering again').length
    && sites.slice(0, 3).every((id) => site(id).uptime_held_at === null && site(id).uptime_fail_streak === 0), JSON.stringify(sent.map((m) => m.subject)));
  ok('5: the one still down alarms on its own now: the studio, its client, the platform', mails((m) => m.to === 'client4@client.test' && /didn.t respond/i.test(m.subject)).length === 1
    && mails((m) => m.to === 'studio@studio.test' && /isn’t answering$/.test(m.subject)).length === 1 && (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'site_down').length === 1 && site(lone).uptime_held_at === null,
    JSON.stringify(sent.map((m) => [m.to, m.subject])));
  ok('5: the ops row forgets the outage', !OPS_ROW().mass_down_seen_at && !OPS_ROW().mass_down_told_at);
  down.delete(addr(lone));
  await round('2026-11-30T13:00:00.000Z');
  ok('5: when it comes back, it says so, as before (its client was told it went down)', mails((m) => m.to === 'client4@client.test' && /back online/i.test(m.subject)).length === 1);
  ok('5: no client heard about the outage that took most sites down', toClients().filter((m) => m.to !== 'client4@client.test').length === 0);
}
{
  // one site down on its own is that site's alarm, as before
  db.reset(fleet()); sent.length = 0; down.clear(); down.add(addr(sites[0]));
  await round('2026-11-30T14:00:00.000Z');
  const r = await round('2026-11-30T14:15:00.000Z');
  ok('5: one site down on its own: its own alarm to the studio and its client, no "most sites" alarm', r.confirmed_down === 1 && r.held === 0 && mails((m) => m.to === 'client1@client.test').length === 1 && !mails((m) => /Most client sites/.test(m.subject)).length, JSON.stringify(sent.map((m) => [m.to, m.subject])));
  // most down for a single round only: forgotten, nothing sent
  db.reset(fleet()); sent.length = 0; down.clear();
  for (const id of sites) down.add(addr(id));
  await round('2026-11-30T15:00:00.000Z');
  down.clear();
  await round('2026-11-30T15:15:00.000Z');
  ok('5: most down for one round only: forgotten, nothing sent', sent.length === 0 && !OPS_ROW().mass_down_seen_at);
}
{
  // before migration 0335: every site alarms on its own, as before
  db.reset(fleet()); sent.length = 0; down.clear(); refuseNewColumns = true;
  for (const id of sites) down.add(addr(id));
  await round('2026-11-30T16:00:00.000Z');
  const r = await round('2026-11-30T16:15:00.000Z');
  ok('5: before migration 0335 the round does what it did before: four alarms, no "most sites" alarm', r.confirmed_down === 4 && !('held' in r) && toClients().length === 4 && !mails((m) => /Most client sites/.test(m.subject)).length, JSON.stringify(r));
  refuseNewColumns = false; down.clear();
}

restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.n).join(' | ')); Deno.exit(1); }
