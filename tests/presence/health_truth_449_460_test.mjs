// ── Health tells the truth about email and crashes (builder items 449 and 460, the full review of Nov 29 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/health_truth_449_460_test.mjs
//
// 449: with the email service refusing, an invoice showed as sent while it waited up to a day, and
//      Health stayed green. Now a kept email waiting over an hour, or one given up on in the last
//      day, turns Health red (the watchdog's email and the outside check carry it).
// 460: Health said "Errors OK" and "Stock photos OK" beside a list of stock photo crashes, counted
//      an archived site as live, said "Billing 10 active" without saying 10 of what, and its crash
//      alarm waited for more than 5 crashes in an hour. Now the Errors and Stock photos cards read
//      the crash list, live sites are counted as Sites counts them, Billing says what it counts,
//      the same route crashing twice in a day sounds the alarm, and Home tells the studio's own
//      staff "N things crashed since yesterday".
// Drives the real routes/system.ts against a stand-in database, on a pinned clock, the way
// crash_counts_416_test.mjs does; the SQL is read for migration 0306 and the watchdog.
import { pinClock } from './clock.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const SECRET = 'test-scheduler-secret', SB = 'https://example.supabase.co';
Deno.env.set('SUPABASE_URL', SB); Deno.env.set('SERVICE_ROLE_KEY', 'test'); Deno.env.set('SUPABASE_ANON_KEY', 'test'); Deno.env.set('SCHEDULER_SECRET', SECRET);
Deno.env.delete('NETLIFY_AUTH_TOKEN'); Deno.env.delete('PEXELS_API_KEY'); Deno.env.set('RESEND_KEY', 'test-resend-key');   // email is configured here; nothing is sent

const restoreClock = pinClock('2026-11-29T18:00:00Z');
const now = Date.now();
const ago = (ms) => new Date(now - ms).toISOString();
let counts = null;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const method = String(init.method || 'GET').toUpperCase();
  const path = decodeURIComponent(url.slice(`${SB}/rest/v1/`.length));
  const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  if (path.startsWith('rpc/presence_health_counts')) return counts ? reply(counts) : reply({ message: 'not found' }, 404);
  if (path.startsWith('ops_errors?select=kind,detail,created_at')) return reply([]);
  if (method === 'HEAD') return reply(null, 200, { 'content-range': '*/0' });
  return reply([]);
};
const SYS = await import('../../supabase/functions/presence/routes/system.ts');
const HC = await import('../../supabase/functions/presence/lib/health_center.ts');
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');
const get = async (route, init = {}) => { const res = await SYS.handleSystem(new Request(`${SB}/functions/v1/presence${route}`, init), route, init.method || 'GET', {}); return { status: res.status, body: await res.json().catch(() => null) }; };
const health = async () => (await get('/system/health', { headers: { 'x-system-secret': SECRET } })).body?.data;
const area = (hc, key) => hc?.areas?.find((a) => a.key === key);
const BASE = {
  active_sites: 10, ent_paused: 0, ent_lapsed: 0,
  last_cycle: { status: 'done', started_at: ago(300_000), finished_at: ago(240_000), site_id: null },
  failures_24h: 0, last_failure: null, stuck_runs: 0, live_sites: 2, domains_watched: 0, domains_soon: 0,
  notices: 0, failed_publishes: 0, ai_ops: 0, paid_publishes_30d: 0,
  crashes_1h: 0, crashes_24h: 0, ledger_newest: 306, ledger_rows: 40, outbox_waiting: 0, outbox_failed_7d: 0,
  outbox_waiting_1h: 0, outbox_failed_24h: 0, crash_routes_24h: {}, crash_repeats_24h: 0,
};

// ═══ 449: email ═══
{
  counts = { ...BASE };
  let h = await health();
  ok('E1: nothing waiting: Health is green, and says so per part', h?.ok === true && h?.email_alarm === false && h?.email?.waiting_over_an_hour === 0);
  counts = { ...BASE, outbox_waiting: 3, outbox_waiting_1h: 2 };
  h = await health();
  ok('E2: a kept email waiting over an hour turns Health red', h?.ok === false && h?.email_alarm === true && h?.email?.waiting_over_an_hour === 2);
  counts = { ...BASE, outbox_failed_7d: 1, outbox_failed_24h: 1 };
  h = await health();
  ok('E3: one given up on in the last day turns it red too', h?.ok === false && h?.email_alarm === true && h?.email?.given_up_today === 1);
  counts = { ...BASE, outbox_waiting: 4 };
  h = await health();
  ok('E4: waiting under an hour is the outbox doing its job: still green', h?.ok === true && h?.email_alarm === false);
  const card = area(await SYS.computeHealthCenter({ ...counts, outbox_waiting: 2, outbox_failed_7d: 0, outbox_waiting_1h: 2, outbox_failed_24h: 0 }), 'email');
  ok('E5: the Email delivery card leads with it, in plain words', card?.state === 'attention' && /^2 important emails have waited over an hour: the email service isn’t taking them/.test(card?.detail || '') && /Health is red until they go\./.test(card?.detail || ''), card && card.detail);
  SYS.forgetStatusMemo();
  counts = { ...BASE, outbox_waiting_1h: 1 };
  const st = await SYS.publicStatus();
  ok('E6: the outside check\'s read has an email part, true or false only', st.email === false && st.ok === false && typeof st.email === 'boolean');
  const { outbox_waiting_1h: _a, outbox_failed_24h: _b, crash_routes_24h: _c, crash_repeats_24h: _d, ...before0306 } = BASE;
  counts = { ...before0306, outbox_waiting: 5 };
  h = await health();
  ok('E7: before 0306 (no such counts) the verdict goes on without them, never a false alarm', h?.ok === true && h?.email_alarm === false);
}

// ═══ 460: crashes, and the cards that read them ═══
{
  counts = { ...BASE, crashes_1h: 0, crashes_24h: 3, crash_routes_24h: { 'presence:POST /stock/import': 3 }, crash_repeats_24h: 1 };
  const h = await health();
  ok('C1: the same route crashing twice or more in a day sounds the alarm, under the hour\'s 5', h?.ok === false && h?.crash_alarm === true && h?.crashes?.repeats_today === 1 && SYS.CRASH_REPEAT_ALARM_24H === 2);
  ok('C2: …naming the route for the watchdog\'s email', h?.crashes?.worst_route === 'POST /stock/import' && h?.crashes?.worst_route_count === 3);
  const hc = h?.health_center;
  ok('C3: Server crashes says which route, how often, and that the alarm sounds', area(hc, 'crashes')?.state === 'attention' && /^POST \/stock\/import crashed 3 times in the last day/.test(area(hc, 'crashes')?.detail || ''), area(hc, 'crashes')?.detail);
  ok('C4: Errors reads the crashes too (it said "No recent failures" beside them)', area(hc, 'errors')?.state === 'attention' && area(hc, 'errors')?.detail === '3 crashes in the last day.', area(hc, 'errors')?.detail);
  counts = { ...BASE, crashes_24h: 1, crash_routes_24h: { 'presence:GET /site': 1 }, crash_repeats_24h: 0 };
  const one = await health();
  ok('C5: one crash once: no alarm, but Errors says it', one?.ok === true && one?.crash_alarm === false && area(one?.health_center, 'errors')?.detail === '1 crash in the last day.');
  ok('C6: the hour\'s count still holds for a busy day', SYS.judgeHealth({ ...BASE, crashes_1h: 6, crash_repeats_24h: 0 }, true).crashAlarm === true);
  // the Stock photos card (its library can answer while adding a photo crashes)
  const stockOk = { configured: true, answered: true, status: 200, provider: 'pexels' };
  const sum = (crashes) => HC.summarizeHealthCenter({ nowIso: '2026-11-29T18:00:00Z', cronLastRunAt: '2026-11-29T17:55:00Z', secretsMissingRequired: [], domainsWatched: 0, domainsExpiringSoon: 0, billing: { active: 10, paused: 0, lapsed: 0 }, aiConfigured: true, aiOpsThisMonth: 0, emailConfigured: true, sitesLive: 2, failedPublishes: 0, failedRuns: 0, activeNotices: 0, backupsVerified: true, stock: stockOk, crashes });
  const s1 = area(sum({ lastHour: 0, lastDay: 3, alarmAbove: 5, byRoute: { 'presence:POST /stock/import': 3 }, repeats: 1, repeatAt: 2 }), 'stock');
  ok('C7: Stock photos reads the crash list: adding a photo crashed, so it isn\'t OK', s1?.state === 'attention' && s1?.detail === 'Adding a stock photo crashed 3 times in the last day, so the photos didn’t come in. The newest are listed under Server crashes.', s1 && s1.detail);
  const s2 = area(sum({ lastHour: 0, lastDay: 1, alarmAbove: 5, byRoute: { 'presence:GET /site': 1 }, repeats: 0, repeatAt: 2 }), 'stock');
  ok('C8: …and only for the photo routes', s2?.state !== 'attention' || !/crashed/.test(s2?.detail || ''));
  ok('C9: Billing says what it counts', area(sum(undefined), 'billing')?.detail === '10 Studio OS plans active, all paid up. Every account with a plan counts: client sites, archived ones and your studio’s own.' && HC.summarizeHealthCenter({ nowIso: '2026-11-29T18:00:00Z', cronLastRunAt: null, secretsMissingRequired: [], domainsWatched: 0, domainsExpiringSoon: 0, billing: { active: 1, paused: 0, lapsed: 0 }, aiConfigured: false, aiOpsThisMonth: 0, emailConfigured: true, sitesLive: 1, failedPublishes: 0, failedRuns: 0, activeNotices: 0, backupsVerified: true }).areas.find((a) => a.key === 'billing')?.detail === '1 Studio OS plan active, all paid up. Every account with a plan counts: client sites, archived ones and your studio’s own.');
  ok('C10: the busiest route and the photo routes are read from the counts as given', HC.busiestCrash({ 'presence:GET /a': 1, 'presence:POST /stock/import': 4 })?.route === 'POST /stock/import' && HC.stockCrashes({ 'presence:POST /stock/import': 4, 'presence:GET /stock/search': 1, 'presence:GET /stockroom': 9 }) === 5);
  ok('C11: a route count the database answered oddly is dropped, never a NaN', JSON.stringify(SYS.routeCounts({ 'presence:GET /a': '2', b: 'x', c: 0 })) === '{"presence:GET /a":2}' && SYS.routeCounts([1]) === null);
}

// ═══ 460: Home, for the studio's own staff ═══
{
  const rows = NY.buildNeedsYou({ nowIso: '2026-11-29T18:00:00Z', today: '2026-11-29', links: [], clientNames: {}, crashes: 3 });
  const r = rows.find((x) => x.key === 'account:crashes:2026-11-29');
  ok('H1: "3 things crashed since yesterday", with Health behind it', !!r && r.name === 'Studio OS' && r.what === '3 things crashed since yesterday' && r.href === '/admin-health.html#crashList' && r.kind === 'account', JSON.stringify(r));
  ok('H2: one says "thing"; none, or a count nobody read, says nothing', NY.buildNeedsYou({ nowIso: '2026-11-29T18:00:00Z', links: [], clientNames: {}, crashes: 1 }).some((x) => x.what === '1 thing crashed since yesterday') && !NY.buildNeedsYou({ nowIso: '2026-11-29T18:00:00Z', links: [], clientNames: {}, crashes: 0 }).some((x) => /crashed/.test(x.what)) && !NY.buildNeedsYou({ nowIso: '2026-11-29T18:00:00Z', links: [], clientNames: {}, crashes: null }).some((x) => /crashed/.test(x.what)));
}

// ═══ the SQL: migration 0306, its pack, the watchdog ═══
{
  const code = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  const def = (sql) => { const i = sql.indexOf('create or replace function public.presence_health_counts()'); return i < 0 ? '' : sql.slice(i, sql.indexOf('$$;', i) + 3); };
  const keys = (s) => [...code(def(s)).matchAll(/^\s+'([a-z0-9_]+)',/gm)].map((m) => m[1]);
  const m268 = read('supabase/migrations/0268_email_outbox.sql'), m306 = read('supabase/migrations/0306_health_truth.sql'), p306 = read('docs/presence/APPLY-0306-prod.sql');
  ok('Q1: 0306 keeps every count 0268 had, and adds the four', keys(m268).every((k) => keys(m306).includes(k)) && ['outbox_waiting_1h', 'outbox_failed_24h', 'crash_routes_24h', 'crash_repeats_24h'].every((k) => keys(m306).includes(k)), keys(m306).join(','));
  ok('Q2: the function is the same in the migration and its pack', !!def(m306) && def(m306) === def(p306));
  ok('Q3: live sites as Sites counts them: never paused, archived or closing', /'live_sites',\s+\(select count\(\*\) from public\.presence_sites where edition = 'presence' and offline_at is null and status not in \('paused', 'archived', 'deleting'\)/.test(def(m306)));
  ok('Q4: a waiting email is one queued over an hour; a given-up one, failed in the last day', /status = 'queued' and created_at < now\(\) - interval '1 hour'/.test(def(m306)) && /status = 'failed' and coalesce\(done_at, created_at\) >= now\(\) - interval '24 hours'/.test(def(m306)));
  ok('Q5: crashes by route never break on a missing route name, and a repeat is twice or more', /coalesce\(kind, 'unknown'\)/.test(def(m306)) && /having count\(\*\) >= 2/.test(def(m306)));
  for (const [n, s] of [['0306', m306], ['APPLY-0306', p306]]) ok(`Q6 ${n}: read-only, service role only, and writes 306 down`, /stable\s+as \$\$/.test(def(s)) && s.includes('revoke all on function public.presence_health_counts() from public, anon, authenticated;') && s.includes('grant execute on function public.presence_health_counts() to service_role;') && /select public\.presence_ledger_note\(306, 'health_truth'\);/.test(code(s)));
  const wd = read('supabase/ops/watchdog-cron.sql');
  ok('Q7: the watchdog\'s email names an email alarm and a route that crashed twice', /report -> 'email_alarm' = 'true'::jsonb/.test(wd) && /important emails are not going out/.test(wd) && /report -> 'crashes' ->> 'worst_route'/.test(wd) && [...wd].every((c) => c.codePointAt(0) < 128));
}

restoreClock();
const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
