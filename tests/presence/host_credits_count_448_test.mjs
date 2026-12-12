// ── Builder item 448: the hosting meter counts what the host bills ──────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/host_credits_count_448_test.mjs
//
// Full review of Nov 29 2026, back office findings 1 and 6, optimization finding 10, live
// finding 11. The host's API says 0 credits used on credit plans (netlify/open-api issue 640),
// and the code believed it whenever no client publish was known: from Dec 1 Usage would read
// "0% used" again, Home's 75% row could never show, and the Hosting card was a green "Publishing
// is on" with the figure unknown. Now:
//   1  the rules, pure: which deploys the host bills, when a project's list is read to the end,
//      which projects can hold a paid publish, the count, the billing link, the figure
//   2  the count, against a stubbed host: every project on the team (the app's own releases too),
//      the paid publishes since the billing period began at 15 credits each, nothing read that
//      can't hold one, kept in the process, shared, and never waited on past the caller's limit
//   3  a 0 from the host is never believed; its own figure above 0 still comes first
//   4  what the studio sees, through the real code: Health's Hosting card (grey "Not known" when
//      the figure is unknown, "about N credits, counted from the publishes" and the billing link
//      when counted), the 5-minute check that never waits on the count, Usage, and Home's 75% row
//      for platform staff
// The database is fake_pgrst, the host is answered here, the clock is pinned. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-11-29T20:00:00.000Z';
let restoreClock = pinClock(NOW);
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.set('SCHEDULER_SECRET', 'test-scheduler-secret');
Deno.env.delete('PEXELS_API_KEY');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const AG = uuid('a'), STUDIO = uuid('1'), STUDIO_CLIENT = uuid('2'), U = uuid('3'), C1_SITE = uuid('4'), C1 = uuid('5');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const eq = (n, got, want) => { const g = JSON.stringify(got), x = JSON.stringify(want); ok(n, g === x, `got ${g}, want ${x}`); };
const quiet = async (fn) => { const e = console.error, x = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = x; console.log = l; } };

// ── the host, answered here: the team's plan, its projects and their deploy lists ──
const HOUR = 3600_000;
const at = (ms) => new Date(ms).toISOString();
const START = Date.parse('2026-11-11T00:00:00Z');
const dep = (createdMs, over = {}) => ({ state: 'ready', context: 'production', created_at: at(createdMs), ...over });
// the app's own releases: 252 paid ones since Nov 11, with 3 that failed, 2 drafts and 6 deploy
// previews among them, and 20 from before the period (so its list runs to a third page)
function appDeploys() {
  const out = [];
  for (let i = 0; i < 252; i++) out.push(dep(Date.parse('2026-11-29T18:00:00Z') - i * 1.7 * HOUR));
  for (let i = 0; i < 3; i++) out.push(dep(Date.parse('2026-11-20T00:30:00Z') + i * HOUR, { state: 'error' }));
  for (let i = 0; i < 2; i++) out.push(dep(Date.parse('2026-11-21T00:30:00Z') + i * HOUR, { draft: true }));
  for (let i = 0; i < 6; i++) out.push(dep(Date.parse('2026-11-22T00:30:00Z') + i * HOUR, { context: 'deploy-preview' }));
  for (let i = 0; i < 20; i++) out.push(dep(START - (i + 1) * 12 * HOUR));
  return out;
}
const clientA = () => [...Array.from({ length: 8 }, (_, i) => dep(Date.parse('2026-11-20T10:00:00Z') - i * 6 * HOUR)), ...Array.from({ length: 142 }, (_, i) => dep(START - (i + 1) * 4 * HOUR))];
let host;
function hostWorld(over = {}) {
  host = {
    account: { id: 'team-1', slug: 'sample-studio', name: 'Sample Studio', type_name: 'Pro', plan_credits: 5000, capabilities: { credits: { included: 5000, used: 0 } },
      current_billing_period_start: '2026-11-11T00:00:00Z', next_billing_period_start: '2026-12-11T00:00:00Z', usages_exceeded: false },
    sites: [
      { id: 'app', account_id: 'team-1', account_slug: 'sample-studio', updated_at: '2026-11-29T18:00:00Z', published_deploy: { published_at: '2026-11-29T18:00:05Z' }, created_at: '2026-06-19T00:00:00Z' },
      { id: 'client-a', account_id: 'team-1', account_slug: 'sample-studio', updated_at: '2026-11-20T10:00:00Z', published_deploy: { published_at: '2026-11-20T10:00:04Z' }, created_at: '2026-08-01T00:00:00Z' },
      { id: 'client-b', account_id: 'team-1', account_slug: 'sample-studio', updated_at: '2026-10-02T10:00:00Z', published_deploy: { published_at: '2026-10-02T10:00:04Z' }, created_at: '2026-07-01T00:00:00Z' },
      { id: 'elsewhere', account_id: 'team-2', account_slug: 'another-team', updated_at: '2026-11-28T00:00:00Z', published_deploy: { published_at: '2026-11-28T00:00:04Z' }, created_at: '2026-05-01T00:00:00Z' },
    ],
    deploys: { app: appDeploys(), 'client-a': clientA(), 'client-b': [dep(Date.parse('2026-10-02T10:00:00Z'))], elsewhere: Array.from({ length: 40 }, (_, i) => dep(Date.parse('2026-11-27T00:00:00Z') - i * HOUR)) },
    asked: [], fail: new Set(), hold: null,
    ...over,
  };
}
let counts = null;   // what presence_health_counts answers, for the 5-minute check
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    host.asked.push(p + u.search);
    if (host.hold && p.startsWith('/sites')) await host.hold;   // a slow host: its lists, not its plan
    if (host.fail.has(p + u.search) || host.fail.has(p)) return json({ message: 'boom' }, 500);
    const page = Number(u.searchParams.get('page') || 1), per = Number(u.searchParams.get('per_page') || 100);
    const slice = (rows) => rows.slice((page - 1) * per, page * per);
    if (p === '/accounts') return json([host.account]);
    if (p === '/sites') return json(slice(host.sites));
    const m = /^\/sites\/([^/]+)\/deploys$/.exec(p);
    if (m) {
      let rows = [...(host.deploys[m[1]] || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      return json(slice(rows));
    }
    return json({}, 404);
  }
  if (u.pathname === '/rest/v1/rpc/presence_health_counts') return json(counts);
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const HC = await import(`${P}/lib/host_credits.ts`);
const { forgetHostPlan, hostPlanFrom } = await import(`${P}/lib/netlify.ts`);
const { computeHealthCenter, handleSystem } = await import(`${P}/routes/system.ts`);
const { summarizeHealthCenter } = await import(`${P}/lib/health_center.ts`);
const { handleUsage } = await import(`${P}/agency/usage.ts`);
const AGR = await import(`${P}/agency/routes.ts`);
const fresh = () => { forgetHostPlan(); HC.forgetHostCount(); };
const asked = (what) => host.asked.filter((a) => a.startsWith(what));
const hostingOf = (hc) => (hc && Array.isArray(hc.areas) ? hc.areas.find((a) => a.key === 'hosting') : null);
const COUNTS = { active_sites: 3, last_cycle: { status: 'done', started_at: at(Date.parse(NOW) - 300_000), finished_at: at(Date.parse(NOW) - 240_000), site_id: null }, failures_24h: 0, last_failure: null, stuck_runs: 0,
  live_sites: 2, domains_watched: 1, domains_soon: 0, ent_paused: 0, ent_lapsed: 0, notices: 0, failed_publishes: 0, ai_ops: 0, paid_publishes_30d: 0, crashes_1h: 0, crashes_24h: 0, ledger_newest: null, ledger_rows: null };

// ═══ 1. the rules ═══
{
  ok('1: the host bills a deploy that went live in production; a failed one, a draft, a preview or a branch deploy is free', HC.paidPublish({ state: 'ready', context: 'production' }) && HC.paidPublish({ state: 'ready' })
    && ![{ state: 'error', context: 'production' }, { state: 'ready', context: 'production', draft: true }, { state: 'ready', context: 'deploy-preview' }, { state: 'ready', context: 'branch-deploy' }, { state: 'building', context: 'production' }, null].some((d) => HC.paidPublish(d)));
  const since = START;
  const rows = (times) => times.map((t) => ({ state: 'ready', context: 'production', created_at: t }));
  eq('1: a short page is the last one: its paid deploys since the start, and the project is done', HC.deployPage(rows(['2026-11-20T00:00:00Z', '2026-11-12T00:00:00Z', '2026-11-01T00:00:00Z']), since, 100), { paid: 2, done: true });
  const full = rows(Array.from({ length: 4 }, (_, i) => at(Date.parse('2026-11-12T00:00:00Z') - i * 12 * HOUR)));
  eq('1: a full page, newest first, that reaches back past the start is the last one read (one made at the very start counts)', HC.deployPage(full, since, 4), { paid: 3, done: true });
  eq('1: a full page still inside the period asks for the next', HC.deployPage(rows(['2026-11-20T00:00:00Z', '2026-11-19T00:00:00Z']), since, 2), { paid: 2, done: false });
  eq('1: a full page in another order never ends the project early', HC.deployPage(rows(['2026-11-01T00:00:00Z', '2026-11-20T00:00:00Z']), since, 2), { paid: 1, done: false });
  const team = { id: 'team-1', slug: 'sample-studio' };
  const ids = (list) => list.map((s) => s.id);
  hostWorld();
  eq('1: the projects read: this team’s, changed or published since the start; another team’s and an untouched one are not', ids(HC.projectsToCount(host.sites.map((s) => ({ ...s, published_at: s.published_deploy.published_at })), team, since)), ['app', 'client-a']);
  eq('1: without ids the team’s address name decides; a project that says nothing about when is read', ids(HC.projectsToCount([{ id: 'x', account_slug: 'sample-studio' }, { id: 'y', account_slug: 'another-team', updated_at: NOW }, { id: 'z', account_slug: 'sample-studio', updated_at: '2026-10-01T00:00:00Z' }], { slug: 'sample-studio' }, since)), ['x']);
  eq('1: the count: 15 credits a paid publish, complete only when every list was read to the start', HC.hostCountFrom([{ paid: 252, done: true }, { paid: 8, done: true }], '2026-11-11T00:00:00.000Z', NOW), { publishes: 260, credits: 3900, since: '2026-11-11T00:00:00.000Z', projects: 2, complete: true, counted_at: NOW });
  ok('1: …a list not read to the end, or projects not all listed, makes it a floor', HC.hostCountFrom([{ paid: 3, done: false }], 'x', NOW).complete === false && HC.hostCountFrom([{ paid: 3, done: true }], 'x', NOW, false).complete === false && HC.CREDITS_PER_PUBLISH === 15);
  eq('1: the count starts when the period began', HC.countSince({ period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z' }, NOW), '2026-11-11T00:00:00.000Z');
  eq('1: …and a plan read from a period that has ended since counts from the next one', HC.countSince({ period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z' }, '2026-12-11T03:00:00Z'), '2026-12-11T00:00:00.000Z');
  ok('1: …with no start there is nothing to count from', HC.countSince({}, NOW) === null);
  eq('1: the billing link: the team’s Usage & billing page at the host', HC.hostBilling('sample-studio'), { url: 'https://app.netlify.com/teams/sample-studio/billing/general', words: 'Usage & billing at Netlify' });
  eq('1: …and without the team’s name, the host’s front door, saying where to go', HC.hostBilling(null), { url: 'https://app.netlify.com/', words: 'Open Netlify, then Usage & billing' });
  ok('1: …a name that isn’t one is never put in the link', HC.hostBilling('a/../b').url === 'https://app.netlify.com/' && HC.hostBilling('x?y=1').url === 'https://app.netlify.com/');
  const plan = hostPlanFrom(host.account, NOW);
  const c = HC.hostCountFrom([{ paid: 260, done: true }], '2026-11-11T00:00:00.000Z', NOW);
  const w1 = HC.withHostCount(plan, c);
  ok('1: the figure: the host’s 0 isn’t believed, so the count fills it in', plan.credits_used === null && w1.credits_used === 3900 && w1.used_from === 'count' && w1.counted === c && w1.billing.url.endsWith('/sample-studio/billing/general'));
  const own = HC.withHostCount(hostPlanFrom({ ...host.account, capabilities: { credits: { included: 5000, used: 1234.5 } } }, NOW), c);
  ok('1: …the host’s own figure above 0 comes first', own.credits_used === 1234.5 && own.used_from === 'host' && own.counted === null);
  const none = HC.withHostCount(plan, null, 'counting');
  ok('1: …no count: not known, and why', none.credits_used === null && none.used_from === null && none.count_why === 'counting' && HC.withHostCount(plan, null).count_why === 'unreadable');
}

// ═══ 2. the count, against the host ═══
fresh(); hostWorld();
{
  const r = await HC.countHostPublishes('2026-11-11T00:00:00.000Z', { id: 'team-1', slug: 'sample-studio' }, 5000);
  ok('2: every paid publish since the billing day, the app’s own releases included: 260, 3,900 credits', r.why === null && r.count && r.count.publishes === 260 && r.count.credits === 3900 && r.count.complete === true && r.count.projects === 2, JSON.stringify(r));
  eq('2: the app’s list is read page by page to the period’s start; a client’s stops at its first page', [asked('/sites/app/deploys').length, asked('/sites/client-a/deploys').length], [3, 1]);
  ok('2: a project untouched since the period began, and another team’s, are never asked', asked('/sites/client-b').length === 0 && asked('/sites/elsewhere').length === 0, host.asked.join(' '));
  ok('2: every deploy is asked for, a hundred at a time, and the count keeps the paid ones itself', asked('/sites/app/deploys').every((a) => /per_page=100/.test(a) && !/production=|state=/.test(a)));
  const before = host.asked.length;
  const again = await HC.countHostPublishes('2026-11-11T00:00:00.000Z', { id: 'team-1', slug: 'sample-studio' }, 5000);
  ok('2: the count is kept in the process: asked again within half an hour, the host isn’t', again.count && again.count.publishes === 260 && host.asked.length === before);
}
// a count still running when the caller's wait is up goes on, and the next caller has it
fresh(); hostWorld();
{
  let release; host.hold = new Promise((r) => { release = r; });
  const t0 = performance.now();
  const r = await HC.readHostCredits(NOW, { waitMs: 40 });
  const waited = performance.now() - t0;
  ok('2: a host too slow for the caller: not known yet, said so, and the caller isn’t held up', r.ok === true && r.used_from === null && r.credits_used === null && r.count_why === 'counting', JSON.stringify({ ok: r.ok, why: r.why, used_from: r.used_from, count_why: r.count_why }));
  release(); host.hold = null;
  const r2 = await HC.readHostCredits(NOW, { waitMs: 3000 });
  ok('2: …the count goes on, and the next read has it', r2.used_from === 'count' && r2.credits_used === 3900, JSON.stringify({ used_from: r2.used_from, why: r2.count_why }));
  ok('2: …and the wait stopped at the caller’s limit', waited < 1000, String(Math.round(waited)));
  const n = asked('/sites?').length;
  await HC.readHostCredits(NOW, { waitMs: 3000 });
  ok('2: one count at a time: the projects were listed once for both reads', n === 1 && asked('/sites?').length === 1, host.asked.filter((a) => a.startsWith('/sites?')).join(' '));
}
// half an hour on, a new count runs and the last one answers meanwhile
{
  restoreClock(); restoreClock = pinClock(at(Date.parse(NOW) + 31 * 60_000));
  let release; host.hold = new Promise((r) => { release = r; });
  host.deploys.app = [dep(Date.parse(NOW) + 20 * 60_000), ...host.deploys.app];   // one more release since
  const r = await HC.countHostPublishes('2026-11-11T00:00:00.000Z', { id: 'team-1', slug: 'sample-studio' }, 30);
  ok('2: an old count answers while a new one runs', r.why === null && r.count && r.count.publishes === 260);
  release(); host.hold = null;
  const r2 = await HC.countHostPublishes('2026-11-11T00:00:00.000Z', { id: 'team-1', slug: 'sample-studio' }, 3000);
  ok('2: …and the new one has the release made since', r2.count && r2.count.publishes === 261, JSON.stringify(r2.count));
  restoreClock(); restoreClock = pinClock(NOW);
}
// a list that can't be read makes the figure a floor; projects that can't be listed, no figure
fresh(); hostWorld();
host.fail.add('/sites/app/deploys?page=2&per_page=100');
{
  const r = await HC.countHostPublishes('2026-11-11T00:00:00.000Z', { id: 'team-1', slug: 'sample-studio' }, 5000);
  ok('2: one page of a list fails: what was read counts, as a floor', r.count && r.count.complete === false && r.count.publishes === 100 + 8, JSON.stringify(r.count));
}
fresh(); hostWorld();
host.sites = host.sites.map((x) => ({ ...x, account_id: 'team-9', account_slug: 'another-team' }));
{
  const r = await HC.readHostCredits(NOW, { waitMs: 5000 });
  ok('2: none of the listed projects on the team: not known, never a quiet 0', r.credits_used === null && r.count_why === 'unreadable' && asked('/sites/').length === 0, JSON.stringify({ used: r.credits_used, why: r.count_why }));
}
fresh(); hostWorld();
host.sites = [];
{
  const r = await HC.readHostCredits(NOW, { waitMs: 5000 });
  ok('2: no projects listed at all: not known either', r.credits_used === null && r.count_why === 'unreadable', JSON.stringify({ used: r.credits_used, why: r.count_why }));
}
fresh(); hostWorld();
host.fail.add('/sites');
{
  const r = await HC.readHostCredits(NOW, { waitMs: 5000 });
  ok('2: the projects can’t be listed: not known, never 0', r.ok === true && r.credits_used === null && r.used_from === null && r.count_why === 'unreadable', JSON.stringify({ used: r.credits_used, why: r.count_why }));
}

// ═══ 3. the host's own figure ═══
fresh(); hostWorld({ account: { id: 'team-1', slug: 'sample-studio', type_name: 'Pro', plan_credits: 5000, capabilities: { credits: { included: 5000, used: 1200 } }, current_billing_period_start: '2026-11-11T00:00:00Z', next_billing_period_start: '2026-12-11T00:00:00Z' } });
{
  const r = await HC.readHostCredits(NOW, { waitMs: 5000 });
  ok('3: a figure above 0 from the host is used, and nothing is counted', r.used_from === 'host' && r.credits_used === 1200 && asked('/sites').length === 0);
}
fresh(); hostWorld({ account: { id: 'team-1', slug: 'sample-studio', type_name: 'Pro', plan_credits: 5000, capabilities: { credits: { included: 5000, used: 0 } }, next_billing_period_start: '2026-12-11T00:00:00Z' } });
{
  const r = await HC.readHostCredits(NOW, { waitMs: 5000 });
  ok('3: a plan that doesn’t say when its period began: not known, and why', r.credits_used === null && r.count_why === 'no_period' && asked('/sites').length === 0);
}

// ═══ 4. what the studio sees ═══
// Health's Hosting card, as /admin/health-center reads it
fresh(); hostWorld();
{
  const hc = await computeHealthCenter(COUNTS);
  const h = hostingOf(hc);
  // builder item 526: the pace is this week's (98 of the 260 in the last 7 days), 5 days from empty is red,
  // and the card says visits aren't counted and that at zero every client site pauses
  ok('4, 526: Hosting at 78%, counted, 5 days from empty: red, and says so in plain words', h && h.state === 'attention' && h.urgent === true
    && h.detail === 'Pro, 5,000 credits a period; about 3,900 credits used, counted from the publishes: 260 publishes at the host since Nov 11, at 15 credits each. 98 of them in the last 7 days. Visits spend credits too and aren’t in the count. About 1,100 of 5,000 left, 78% used. At this week’s pace that’s about 5 more days, to Dec 4, before it renews Dec 11. Sites are up and publishing is on for now. At zero credits the host pauses every client site, not only publishing, unless auto recharge is on: turn it on or add credits at the host now.', h && h.detail);
  ok('4, 526: …and the page as a whole is red because of it', hc.urgent === true && hc.overall === 'attention');
  eq('4: …with the host’s billing page, where the real balance is', h && h.link, { href: 'https://app.netlify.com/teams/sample-studio/billing/general', words: 'Usage & billing at Netlify' });
}
fresh(); hostWorld();
host.account = { ...host.account, plan_credits: 10000, capabilities: { credits: { included: 10000, used: 0 } } };
{
  const h = hostingOf(await computeHealthCenter(COUNTS));
  ok('4: under 75%, counted, lasting past the renewal at this week’s pace: OK, with the count and that sites are up', h && h.state === 'ok' && !h.urgent && /^Pro, 10,000 credits a period; about 3,900 credits used, counted from the publishes: 260 publishes/.test(h.detail) && /About 6,100 of 10,000 left, 39% used\. At this week’s pace they last until it renews Dec 11\./.test(h.detail) && /Sites are up and publishing is on\.$/.test(h.detail), h && h.detail);
}
fresh(); hostWorld();
host.fail.add('/sites/app/deploys?page=2&per_page=100');
{
  const h = hostingOf(await computeHealthCenter(COUNTS));
  ok('4: a floor under 75% is grey "Not known", never a green OK, and says the real figure may be higher', h && h.state === 'unknown' && /at least 1,620 credits used, counted from the publishes/.test(h.detail) && /the real figure may be higher/.test(h.detail) && !/Publishing is on/.test(h.detail) && !!h.link, h && h.detail);
}
fresh(); hostWorld();
host.fail.add('/sites');
{
  const hc = await computeHealthCenter(COUNTS);
  const h = hostingOf(hc);
  ok('4: not known: grey, why, what is at stake, and the billing page; never "Publishing is on" beside it', h && h.state === 'unknown'
    && h.detail === 'Pro, 5,000 credits a period, renews Dec 11. Credits used: not known. The host reports 0, which it does even when credits were spent, and its publishes couldn’t be counted just now. At zero credits the host pauses every site, so check its Usage & billing page.'
    && h.link && h.link.href === 'https://app.netlify.com/teams/sample-studio/billing/general', h && h.detail);
  const calm = summarizeHealthCenter({ nowIso: NOW, cronLastRunAt: at(Date.parse(NOW) - 300_000), secretsMissingRequired: [], domainsWatched: 1, domainsExpiringSoon: 0, billing: { active: 1, paused: 0, lapsed: 0 }, aiConfigured: true, aiOpsThisMonth: 1,
    emailConfigured: true, sitesLive: 2, failedPublishes: 0, failedRuns: 0, activeNotices: 0, backupsVerified: true, hosting: await HC.readHostCredits(NOW, { waitMs: 5000 }) });
  ok('4: …a grey card doesn’t make the whole page ask for a look', calm.overall === 'ok' && calm.areas.find((a) => a.key === 'hosting').state === 'unknown', JSON.stringify(calm.areas.filter((a) => a.state !== 'ok')));
}
// the 5-minute check never waits on the count; it starts one and the Health page has it
fresh(); hostWorld();
{
  counts = COUNTS;
  let release; const held = new Promise((r) => { release = r; });
  // the plan comes in, the deploy lists are slow
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (/\/sites\//.test(String(url))) await held; return realFetch(url, init); };
  const t0 = performance.now();
  const res = await handleSystem(new Request('https://db.test/functions/v1/presence/system/health', { headers: { 'x-system-secret': 'test-scheduler-secret' } }), '/system/health', 'GET', {});
  const took = performance.now() - t0;
  const body = await res.json();
  const h = hostingOf(body?.data?.health_center);
  ok('4: the 5-minute check answers without waiting on the host’s lists, the card grey meanwhile', res.status === 200 && took < 1000 && h && h.state === 'unknown' && /still being counted/.test(h.detail), JSON.stringify({ took: Math.round(took), h }));
  release();
  globalThis.fetch = realFetch;
  const later = hostingOf(await computeHealthCenter(COUNTS));
  ok('4: …the count it started goes on, and the Health page has it', later && later.state === 'attention' && /about 3,900 credits used/.test(later.detail) && asked('/sites?').length === 1, later && later.detail);
}
// Usage, through the real route
fresh(); hostWorld();
{
  db.reset({ presence_agency_clients: [{ agency_id: AG, site_id: C1_SITE, status: 'active' }], presence_sites: [{ id: C1_SITE, edition: 'presence', status: 'live', last_published_at: '2026-11-20T10:00:00Z' }], presence_publishes: [] });
  const member = { agency_id: AG, role: 'owner', user_id: U, email: 'owner@studio.test' };
  const res = await quiet(() => handleUsage(new Request('http://x/agency/usage'), '/agency/usage', 'GET', member, {}, NOW));
  const host_ = (await res.json()).plan.host;
  ok('4: Usage reads the counted figure, with the count behind it and the billing page', res.status === 200 && host_.used_from === 'count' && host_.credits_used === 3900 && host_.credits_included === 5000 && host_.counted.publishes === 260 && host_.counted.complete === true
    && host_.billing.url === 'https://app.netlify.com/teams/sample-studio/billing/general' && !('account_id' in host_), JSON.stringify(host_));
  ok('4: …and no longer asks the database how many client publishes went up to doubt the host', !db.log.some((l) => l.url.startsWith('/rest/v1/presence_publishes') && /netlify_deploy_id=not\.is\.null/.test(l.url) && l.method === 'HEAD'));
}
// Home's Needs you: the 75% row, for platform staff only
fresh(); hostWorld();
{
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, { id: C1_SITE, client_id: C1, status: 'live', edition: 'presence' }],
    clients: [{ id: STUDIO_CLIENT, name: 'Sample Studio', email: 'owner@studio.test', contact_email: null, deleted_at: null }, { id: C1, name: 'Jordan Ellis', email: 'jordan@example.com', contact_email: null, deleted_at: null }],
    presence_agency_members: [{ id: uuid('b'), agency_id: AG, user_id: U, email: 'owner@studio.test', role: 'owner', status: 'active' }],
    presence_agencies: [{ id: AG, name: 'Sample Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
    presence_agency_clients: [{ site_id: C1_SITE, agency_id: AG, status: 'active', tags: [], owner_email: 'jordan@example.com' }],
    presence_needs_snoozes: [],
  });
  const member = { agency_id: AG, member_id: uuid('b'), email: 'owner@studio.test', role: 'owner', agency_name: 'Sample Studio', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} };
  const needs = async (principal) => quiet(async () => {
    const req = new Request('https://fn.test/functions/v1/presence/agency/needs-you?fresh=1', { headers: { 'x-dds-user-jwt': 'jwt-owner' } });
    return (await (await AGR.handleAgency(req, '/agency/needs-you', 'GET', member, principal, {})).json()).data || {};
  });
  const staff = await needs({ kind: 'staff', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' });
  const row = (staff.rows || []).find((r) => String(r.key).startsWith('hosting:'));
  // builder item 526: 5 days from empty at this week's pace is the red row, first on the list
  eq('4, 526: platform staff see the red row from the counted figure', row && { key: row.key, name: row.name, what: row.what, when: row.when, href: row.href },
    { key: 'hosting:2026-11-11:act', name: 'The hosting account', what: 'runs out of credits in about 5 days at this week’s pace', when: 'about 1,100 left · renews Dec 11 · at zero every client site is paused unless auto recharge is on', href: '/admin-health.html#behind' });
  ok('4, 526: …first on the list, since at zero every site pauses', String((staff.rows || [])[0]?.key || '') === 'hosting:2026-11-11:act', JSON.stringify((staff.rows || []).map((r) => r.key)));
  const studio = await needs({ kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' });
  ok('4: …a studio that isn’t the platform never does', !(studio.rows || []).some((r) => String(r.key).startsWith('hosting:')), JSON.stringify((studio.rows || []).map((r) => r.key)));
  // the Nov 30 speed test, bug 3: Home's list never waits on the host. A worker that hasn't
  // counted yet answers at once without the row; the count goes on behind it, and the next list has it.
  const staffP = { kind: 'staff', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  fresh();
  let release; host.hold = new Promise((r) => { release = r; });
  const t0 = performance.now();
  const cold = await needs(staffP);
  const took = performance.now() - t0;
  ok('bug 3: a count the host hasn’t answered never holds Home’s list', took < 600 && !(cold.rows || []).some((r) => String(r.key).startsWith('hosting:')), `${Math.round(took)} ms`);
  release(); host.hold = null;
  await HC.readHostCredits(NOW, { waitMs: 5000 });   // the count the list started finishes behind it
  const warm = await needs(staffP);
  // builder item 526: 5 days from empty at this week's pace is the red row, in the same words as above
  ok('bug 3: …and the next list has the hosting row, in the same words', (warm.rows || []).some((r) => r.key === 'hosting:2026-11-11:act' && r.what === 'runs out of credits in about 5 days at this week’s pace'), JSON.stringify((warm.rows || []).map((r) => r.key)));
}

restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.n).join(' | ')); Deno.exit(1); }
