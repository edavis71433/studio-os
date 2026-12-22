// ── Builder item 501: the 5-minute alarm check keeps its two outside answers ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/outside_reads_501_test.mjs
// The alarm check took 1.7 s though its database part took 10 ms: it asked the host for the plan
// and the photo library whether its key works on almost every run (the Nov 29 review, file 15,
// finding 6). And the uptime round probed 25 sites a run, so at 50 sites "two misses in a row"
// took an hour (file 06, finding 10). This drives the real code on the in-memory PostgREST:
//   1  the daily chore asks both once a day and keeps the answers on the ops row (0426)
//   2  the 5-minute check reads them there, in the read of the ops row it already made: no call
//      goes out; with nothing kept, or kept over 26 hours ago, it asks fresh and keeps that;
//      before 0426 it asks fresh as before
//   3  the Health page still asks both fresh, waiting for the host's count; an answer that couldn't be
//      had is said, never read as "no key is set", and is written where a crash is (builder item 761)
//   4  the uptime round probes every live site, more at once as the fleet grows, within a budget
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({});
for (const [k, v] of Object.entries({ NETLIFY_AUTH_TOKEN: 'nfp_test', NETLIFY_TOKEN: 'nfp_test', PEXELS_API_KEY: 'px_test' })) Deno.env.set(k, v);
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

let at = Date.parse('2026-12-06T18:00:00Z');
let restore = pinClock(at);
const later = (ms) => { at += ms; restore(); restore = pinClock(at); };
const iso = () => new Date(at).toISOString();

const fake = globalThis.fetch;
const out = { netlify: 0, pexels: 0 };
let pexelsRefuses = false;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.netlify.com') {
    out.netlify++;
    if (u.pathname.endsWith('/accounts')) return new Response(JSON.stringify([{ id: 'a1', slug: 'acct', name: 'Team', type_name: 'Pro', current_billing_period_start: '2026-11-11T00:00:00Z', next_billing_period_start: '2026-12-11T00:00:00Z', capabilities: { credits: { included: 5000, used: 1200 } } }]), { status: 200 });
    return new Response('[]', { status: 200 });
  }
  if (u.hostname === 'api.pexels.com') { out.pexels++; return new Response(JSON.stringify(pexelsRefuses ? { error: 'nope' } : { photos: [] }), { status: pexelsRefuses ? 401 : 200 }); }
  return fake(url, init);
};
const O = await import('../../supabase/functions/presence/ops/outside_reads.ts');
const S = await import('../../supabase/functions/presence/routes/system.ts');
const N = await import('../../supabase/functions/presence/lib/netlify.ts');
const K = await import('../../supabase/functions/presence/lib/stock/health.ts');
const H = await import('../../supabase/functions/presence/monitor/heartbeat.ts');
const newWorker = () => { N.forgetHostPlan(); K.forgetStockHealth(); out.netlify = 0; out.pexels = 0; };
const kept = () => O.keptOutsideReads((db.tables.presence_ops_state || [])[0]?.outside_reads);
const opsHits = () => db.log.filter((c) => c.url.startsWith('/rest/v1/presence_ops_state'));

try {
  // ═══ 1. the daily chore ═══
  db.reset({ presence_ops_state: [{ id: 1 }] });
  newWorker();
  const first = await O.runOutsideReads(iso());
  const k1 = kept();
  ok('the daily chore asks both and keeps the answers on the ops row', first.read === 1 && first.kept === true && out.netlify >= 1 && out.pexels === 1 && k1?.at === iso(), JSON.stringify(first));
  ok('…what it keeps: the host\'s plan and whether the photo key is taken', k1?.host?.plan === 'Pro' && k1?.host?.credits_included === 5000 && k1?.stock?.configured === true && k1?.stock?.answered === true, JSON.stringify(k1));
  newWorker(); later(3_600_000);
  ok('an hour later it has nothing to do', (await O.runOutsideReads(iso())).skipped_not_due === true && out.netlify === 0 && out.pexels === 0);
  later(23 * 3_600_000);
  ok('a day later it asks again', (await O.runOutsideReads(iso())).read === 1 && kept()?.at === iso());
  db.failMethod.set('presence_ops_state', 'GET');
  ok('before 0426 (the row can\'t be read with the column): it skips, said so', (await O.runOutsideReads(iso())).skipped_unmigrated === true);
  db.failMethod.delete('presence_ops_state');

  // ═══ 2. the 5-minute check ═══
  const check = async () => { newWorker(); db.log.length = 0; const hc = await S.computeHealthCenter({ db_ok: true }, { outside: 'kept' }); return hc; };
  const area = (hc, key) => (hc?.areas || []).find((a) => a.key === key);
  later(3_600_000);
  let hc = await check();
  ok('with the answers kept today, the check asks neither service', out.netlify === 0 && out.pexels === 0, JSON.stringify(out));
  ok('…and reads them in the one read of the ops row it already made (builder item 363: the own domain joins the same read)', opsHits().length === 1 && /select=traffic_week,email_use,calls_month,db_use,own_domain,outside_reads/.test(opsHits()[0].url), opsHits().map((c) => c.url).join(' | '));
  ok('…the Hosting and Stock photos lines say what was kept', /Pro/.test(area(hc, 'hosting')?.detail || '') && area(hc, 'stock')?.state === 'ok', JSON.stringify([area(hc, 'hosting'), area(hc, 'stock')]));
  later(26 * 3_600_000);
  hc = await check();
  ok('kept more than 26 hours ago (the chore failing): the check asks fresh, and keeps it', out.netlify >= 1 && out.pexels === 1 && kept()?.at === iso());
  hc = await check();
  ok('…so the next check asks nothing again', out.netlify === 0 && out.pexels === 0);
  db.reset({ presence_ops_state: [{ id: 1 }] });
  hc = await check();
  ok('nothing kept yet (the first check after a release): it asks fresh and keeps it', out.netlify >= 1 && out.pexels === 1 && kept()?.at === iso());
  db.reset({ presence_ops_state: [{ id: 1 }] });
  db.failMethod.set('presence_ops_state', 'GET');
  hc = await check();
  ok('before 0426: it asks fresh each time, as before, and writes nothing', out.netlify >= 1 && out.pexels === 1 && !db.log.some((c) => c.method !== 'GET' && c.url.startsWith('/rest/v1/presence_ops_state')));
  db.failMethod.delete('presence_ops_state');
  // (with neither service set up nothing is asked or read: health_once_403_test and crash_counts_416_test run
  // the check that way and hold it to its one database trip)

  // ═══ 3. the Health page ═══
  db.reset({ presence_ops_state: [{ id: 1, outside_reads: { at: iso(), host: { plan: 'Old plan' }, stock: { configured: true, answered: true, status: 200, provider: 'Pexels' } } }] });
  newWorker();
  pexelsRefuses = true;
  hc = await S.computeHealthCenter({ db_ok: true });
  ok('the Health page asks both fresh, whatever is kept', out.pexels === 1 && out.netlify >= 1 && area(hc, 'stock')?.state === 'attention' && !/Old plan/.test(area(hc, 'hosting')?.detail || ''), JSON.stringify(area(hc, 'stock')));
  pexelsRefuses = false;
  // the file that asks both fails, on a server that has both keys: Health said neither key was set
  const { BUILD } = await import('../../supabase/functions/presence/lib/build_stamp.ts');
  const readNow = O.outsideDeps.readNow;
  O.outsideDeps.readNow = async () => { throw new Error('this file could not be loaded'); };
  db.reset({ presence_ops_state: [{ id: 1 }], ops_errors: [] });
  hc = await check();
  ok('neither answer could be had: Hosting and Stock photos say so, never that a key isn\'t set', area(hc, 'hosting')?.state === 'attention' && area(hc, 'hosting')?.detail === 'The host’s plan couldn’t be read just now.' && area(hc, 'stock')?.state === 'unknown' && area(hc, 'stock')?.detail === 'Whether the stock photo library answers couldn’t be checked just now.', JSON.stringify([area(hc, 'hosting'), area(hc, 'stock')]));
  ok('…and it is written once where a crash is, for the version running now, so the alarm rings for it', db.tables.ops_errors.length === 1 && db.tables.ops_errors[0].kind === 'presence:Health part ops/outside_reads.ts' && /could not be loaded/.test(db.tables.ops_errors[0].detail) && db.tables.ops_errors[0].version === BUILD, JSON.stringify(db.tables.ops_errors));
  O.outsideDeps.readNow = readNow;
  db.reset({ presence_ops_state: [{ id: 1, outside_reads: { at: iso(), host: null, stock: null } }], ops_errors: [] });
  hc = await check();
  ok('nothing was kept for a service whose key is set: the same words, and no crash', /couldn’t be read just now/.test(area(hc, 'hosting')?.detail || '') && /couldn’t be checked just now/.test(area(hc, 'stock')?.detail || '') && db.tables.ops_errors.length === 0, JSON.stringify([area(hc, 'hosting'), area(hc, 'stock')]));

  // ═══ 4. the uptime round ═══
  ok('a round runs 6 probes at once, more for a large fleet, never above 16', H.roundConcurrency(2) === 6 && H.roundConcurrency(48) === 6 && H.roundConcurrency(80) === 10 && H.roundConcurrency(500) === 16);
  ok('a round reaches up to 200 sites by default (it was 25)', H.UPTIME_ROUND_MAX === 200);
  const site = (n) => ({ id: `50100000-0000-4000-8000-${String(n).padStart(12, '0')}`, client_id: 'c1', edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', netlify_site_id: `n${n}`, custom_domain: `s${n}.example`, uptime_ok: true, uptime_fail_streak: 0, uptime_checked_at: `2026-12-0${1 + (n % 5)}T00:00:00Z` });
  db.reset({ presence_sites: Array.from({ length: 40 }, (_, i) => site(i)), presence_ops_state: [{ id: 1 }] });
  const probed = new Set();
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => { const u = new URL(String(url)); if (/^s\d+\.example$/.test(u.hostname)) { probed.add(u.hostname); return new Response('', { status: 200 }); } return before(url, init); };
  const round = await H.runUptimeHeartbeat();
  ok('every live site is probed in one round (40 of 40, where 25 were before)', round.checked === 40 && probed.size === 40, JSON.stringify(round));
  ok('…the round read asked for up to 200', db.log.some((c) => c.method === 'GET' && c.url.startsWith('/rest/v1/presence_sites?edition=eq.presence') && /limit=200/.test(c.url)));
  probed.clear();
  db.reset({ presence_sites: Array.from({ length: 40 }, (_, i) => site(i)), presence_ops_state: [{ id: 1 }] });
  const cut = await H.runUptimeHeartbeat(200, 0);
  ok('a round out of time starts no new probe: the sites it didn\'t reach wait, first in line next round', cut.checked === 0 && probed.size === 0 && db.tables.presence_sites.every((s) => String(s.uptime_checked_at).startsWith('2026-12-0')), JSON.stringify(cut));
  globalThis.fetch = before;
} finally {
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ OUTSIDE READS AND THE ROUND, ITEM 501: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
