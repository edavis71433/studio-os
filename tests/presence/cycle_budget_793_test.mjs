// ── Builder 793: a run of the daily site checks stops near its time, and the next run carries on ──
//   deno run --allow-read --allow-env --allow-net tests/presence/cycle_budget_793_test.mjs
// The load rehearsal of Dec 20 2026 (scripts/load-rehearsal.sh) had 50 websites due at once. One
// 15-minute run took 40 of them in a row, went past Supabase's 2 seconds of CPU a request and was
// stopped part way. And every site it fetched was marked checked whether it ran or not, so the 11
// past the first 40 waited a day. Here, against a stand-in database: a run takes at most CYCLE_LIMIT,
// stops starting new sites once its time is used or the runtime says it is shutting down, marks a site
// only as it starts it, and the next run carries on until every due site has had its check, each once.
// No Supabase is touched.
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const P = '../../supabase/functions/presence';

// ── the stand-in database: what a run of the site checks asks for ──
const CLIENT = '44444444-4444-4444-8444-444444444444', NO_PLAN = '55555555-5555-4555-8555-555555555555';
const MIN = 60_000;
let now = Date.parse('2026-12-20T16:00:00Z');   // the start of the chores' day, 8 am Pacific
let unpin = pinClock(now);
const later = (ms) => { unpin(); now += ms; unpin = pinClock(now); };
// a site's check costs `perSite` on the run's own clock; `onCheck` may act mid-run (the runtime's signal)
const world = { sites: [], checks: [], perSite: 100, ran: 0, onCheck: null };
let runClock = 0;
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input)), method = (init.method || 'GET').toUpperCase();
  if (url.host !== 'stub.local') return new Response('', { status: 599 });   // a site's own pages: unreachable here
  const table = url.pathname.replace('/rest/v1/', ''), q = url.searchParams;
  const body = init.body ? JSON.parse(String(init.body)) : null;
  if (table === 'presence_entitlements') return reply(q.get('select') === 'client_id' ? [{ client_id: CLIENT }] : [{ plan: 'presence' }]);
  if (table === 'presence_sites' && method === 'GET') {
    let rows = world.sites.filter((s) => !q.get('id') || q.get('id') === `eq.${s.id}`);
    const due = /^\(last_observed_at\.is\.null,last_observed_at\.lt\.(.+)\)$/.exec(q.get('or') || '');
    if (due) rows = rows.filter((s) => !s.last_observed_at || Date.parse(s.last_observed_at) < Date.parse(due[1]));
    rows = [...rows].sort((a, b) => (a.last_observed_at ? Date.parse(a.last_observed_at) : -1) - (b.last_observed_at ? Date.parse(b.last_observed_at) : -1) || a.n - b.n);
    return reply(rows.slice(0, Number(q.get('limit') || 1000)));
  }
  if (table === 'presence_sites' && method === 'PATCH') {
    const ids = (q.get('id') || '').replace(/^(eq\.|in\.\()/, '').replace(/\)$/, '').split(',');
    for (const s of world.sites) if (ids.includes(s.id)) Object.assign(s, body);
    return reply([]);
  }
  if (table === 'presence_evidence_runs' && method === 'POST') {
    world.checks.push({ site: body.site_id, at: now });
    world.ran += 1; runClock += world.perSite;
    if (world.onCheck) world.onCheck(world.ran);
    return reply([{ id: crypto.randomUUID() }], 201);
  }
  if (table === 'presence_evidence_runs' && method === 'GET') return reply([{ id: crypto.randomUUID(), started_at: new Date(now).toISOString() }]);
  if ((table === 'presence_judgments' || table === 'presence_recommendations') && method === 'GET' && q.get('limit') === '1') return reply([{ batch_id: crypto.randomUUID() }]);
  if (table.startsWith('rpc/')) return reply({ code: 'PGRST202', message: 'Could not find the function' }, 404);
  if (method === 'POST') return reply([{ id: crypto.randomUUID() }], 201);
  return reply([]);
};
const idOf = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const site = (n, client = CLIENT) => ({ n, id: idOf(n), client_id: client, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', last_published_at: '2026-11-01T00:00:00Z', last_observed_at: null });
const S = await import(`${P}/ops/scheduler.ts`);
const run = (opts = {}) => { world.ran = 0; runClock = 0; return S.runOperationsCycle({ clock: () => runClock, ...opts }); };
const checksOf = (id) => world.checks.filter((c) => c.site === id).length;
const due = () => world.sites.filter((s) => !s.last_observed_at).length;

ok('a run takes at most 10 sites, and starts none after 15 seconds of its own time', S.CYCLE_LIMIT === 10 && S.CYCLE_BUDGET_MS === 15_000);

// ── 1. 51 sites due at once, as in the rehearsal: each run carries on where the last stopped ──
{
  world.sites = Array.from({ length: 51 }, (_, i) => site(i + 1)); world.checks = []; world.perSite = 100;
  const first = await run();
  eq('the first run checks 10 and stops at its limit', [first.ran, first.considered, first.left, first.stopped], [10, 10, 0, '']);
  eq('…and only those 10 are marked checked: the other 41 stay due (they used to be marked too, and waited a day)', due(), 41);
  const perRun = [first.ran];
  for (let t = 0; t < 6; t++) { later(15 * MIN); perRun.push((await run()).ran); }
  eq('the next runs carry on, 10 a run, until every site has had its check', perRun, [10, 10, 10, 10, 10, 1, 0]);
  ok('each site checked exactly once', world.sites.every((s) => checksOf(s.id) === 1), world.sites.filter((s) => checksOf(s.id) !== 1).map((s) => s.n).join());
  ok('in the order they fell due', world.checks.map((c) => world.sites.find((s) => s.id === c.site).n).join() === Array.from({ length: 51 }, (_, i) => i + 1).join());
}

// ── 2. a slow site uses the run's time: the run stops starting sites and the next run carries on ──
{
  world.sites = Array.from({ length: 10 }, (_, i) => site(i + 1)); world.checks = []; world.perSite = 4_000;   // about production's slower sites
  const r = await run();
  eq('with 4 s a site, the run starts 4 and stops: 16 s is past its 15', [r.ran, r.left, r.stopped], [4, 6, 'time']);
  eq('…and the 6 it didn\'t start stay due', due(), 6);
  later(15 * MIN);
  const next = await run();
  ok('the next run starts with those 6, oldest first', next.ran === 4 && world.checks.slice(4).every((c) => [5, 6, 7, 8].includes(world.sites.find((s) => s.id === c.site).n)), world.checks.map((c) => world.sites.find((s) => s.id === c.site).n).join());
  const one = await run({ budgetMs: 1 });
  ok('a run always starts at least one site, however little time it has', one.ran === 1 && one.stopped === 'time');
}

// ── 3. the runtime says it is shutting down: the run starts no new site ──
{
  world.sites = Array.from({ length: 8 }, (_, i) => site(i + 1)); world.checks = []; world.perSite = 100;
  world.onCheck = (n) => { if (n === 3) globalThis.dispatchEvent(new Event('beforeunload')); };
  const r = await run();
  world.onCheck = null;
  eq('a shutdown signal during the third site: three checked, five left due', [r.ran, r.left, r.stopped, due()], [3, 5, 'shutdown', 5]);
  later(15 * MIN);
  const next = await run();
  eq('the next run isn\'t stopped by the old signal, and carries on', [next.ran, next.stopped, due()], [5, '', 0]);
}

// ── 4. kept: a site with no active plan is moved to the back and never checked ──
{
  world.sites = [site(1, NO_PLAN), site(2), site(3)]; world.checks = []; world.perSite = 100;
  const r = await run();
  ok('the site without a plan is marked at once and not checked; the others are checked', r.ran === 2 && checksOf(idOf(1)) === 0 && world.sites[0].last_observed_at !== null && due() === 0);
}

// ── 5. the coach run, asked for by hand, keeps its reach and has no time budget ──
{
  world.sites = Array.from({ length: 12 }, (_, i) => site(i + 1)); world.checks = []; world.perSite = 4_000;
  const r = await run({ withCoach: true });
  eq('coach: every site, slow or not', [r.ran, r.stopped], [12, '']);
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ CYCLE BUDGET (793): ${results.length - failed.length}/${results.length} PASSED ════`);
unpin();
if (failed.length) { for (const f of failed) console.log(' FAIL: ' + f.n); Deno.exit(1); }
