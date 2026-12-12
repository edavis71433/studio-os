// ── Builder item 382: the map grid and Prospects share Google's small daily allowance ──
//   deno run --allow-read --allow-env --allow-net tests/presence/grid_allowance_382_test.mjs
// Each client's scan has its own day in the month's last week; once Google says the allowance is
// used up, the job stays quiet until it turns over at midnight Pacific. The database is fake_pgrst;
// Google is answered here. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
let restore = pinClock('2026-12-28T18:00:00.000Z');
const db = installFakePostgrest({});
const pg = globalThis.fetch;
Deno.env.set('PLACES_KEY', 'places-test');
let googleCalls = 0, refuse = true;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname.endsWith('googleapis.com')) { googleCalls++; return refuse ? new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }), { status: 429, headers: { 'Content-Type': 'application/json' } }) : new Response(JSON.stringify({ places: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return pg(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const P = '../../supabase/functions/presence';
const G = await import(`${P}/lib/rank_grid.ts`);
const J = await import(`${P}/ops/rank_grid_scans.ts`);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
{
  const offs = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'f'].map((c) => G.gridDayOffset(uuid(c)));
  ok('382: each client’s day in the last week comes from its site id, 0 to 6, the same every time', offs.every((x) => x >= 0 && x <= 6) && G.gridDayOffset(uuid('1')) === G.gridDayOffset(uuid('1')) && new Set(offs).size >= 4, JSON.stringify(offs));
  const s = { enabled: true, place: { id: 'p' }, phrases: ['plumber'], month: '2026-11', last_result: { month: '2026-11', status: 'scanned' } };
  const site = uuid('3'), off = G.gridDayOffset(site);
  const dayIso = (d) => `2026-12-${String(d).padStart(2, '0')}T12:00:00.000Z`;
  ok('382: not due before its own day in the last week; due from it on', !G.gridDueNow(s, dayIso(24 + off), site) && G.gridDueNow(s, dayIso(25 + off), site), `off ${off}`);
  ok('382: without a site id the old rule stands, and a first scan is still due at once', G.gridDueNow(s, dayIso(25), undefined) && G.gridDueNow({ ...s, last_result: null }, dayIso(3), site));
  ok('382: the allowance turns over at midnight Pacific', G.placesAllowanceTurnsOver('2026-12-28T18:00:00.000Z') === '2026-12-29T08:00:00.000Z' && G.placesAllowanceTurnsOver('2026-07-01T06:30:00.000Z') === '2026-07-01T07:00:00.000Z');
}
{
  const SITE = uuid('1');
  const setting = { enabled: true, place: { id: 'ChIJtest_place_0001', source: 'listing', confirmed_by: 'e', confirmed_at: '2026-11-01T00:00:00Z' }, phrases: ['coffee'], size: 7, spacing: 1, month: null, last_result: null };
  db.reset({ presence_ops_state: [{ id: 1 }], presence_rank_grid_scans: [], presence_sales_templates: [{ id: 'g1', site_id: SITE, kind: 'proposal', name: '__rank_grid__', body: JSON.stringify(setting), deleted_at: null, updated_at: '2026-11-01T00:00:00.000Z' }], presence_locations: [] });
  const r1 = await quiet(() => J.runRankGridScans(1, '2026-12-28T18:00:00.000Z'));
  const until = db.tables.presence_ops_state[0].places_rest_until;
  ok('382: Google says the allowance is used up: the job rests until it turns over', r1.resting === true && until === '2026-12-29T08:00:00.000Z', JSON.stringify(r1) + ' ' + until);
  const calls = googleCalls;
  restore(); restore = pinClock('2026-12-28T18:15:00.000Z');
  const r2 = await quiet(() => J.runRankGridScans(1, '2026-12-28T18:15:00.000Z'));
  ok('382: 15 minutes later it stays quiet: no search spent', r2.resting === true && googleCalls === calls);
  refuse = false; restore(); restore = pinClock('2026-12-29T08:05:00.000Z');
  await quiet(() => J.runRankGridScans(1, '2026-12-29T08:05:00.000Z'));
  ok('382: after midnight Pacific it asks Google again', googleCalls > calls);
}
restore();
const failed = results.filter((r) => !r.p);
console.log(`\n════ GOOGLE'S ALLOWANCE (382): ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
