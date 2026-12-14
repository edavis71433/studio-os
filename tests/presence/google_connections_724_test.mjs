// ── Builder item 724: Google connections don't go wrong on their own ─────────────────────
//   deno run --allow-read --allow-env tests/presence/google_connections_724_test.mjs
//
// Dec 13 review (reports L03 #1, L10 #8, 22 #2, L03 #14, L12 #16e, 22 #17, 06 #7, 22 #2b, L10 #9;
// 00-all-findings.md F295, F445, F355, F464, F398, F700, and F489 from item 677):
//   · one passing failure (Google busy, a rate limit, no answer in time) marked a connection "error",
//     the nightly reads took only "connected" ones, so it was never read again, and the card said
//     "we'll try again"; now it stays connected and marked down, the client hears only after three
//     days with no good read, and the nightly reads also take "error" ones;
//   · each token refresh rewrote the connection record (connected since, health, the scopes the client
//     approved); now a refresh keeps only the new secret, and a secret that didn't save never reads as
//     connected;
//   · asking a client to connect wiped what a lapsed connection had chosen; now it joins it;
//   · Connections said Search Console was last read Nov 23 though it reads nightly; a good nightly read
//     is stamped now, and a client with no domain yet is no failed run every night;
//   · the nightly Analytics read said "synced" when its numbers didn't save.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-13T09:00:00.000Z';
pinClock(NOW);
Deno.env.set('CONNECTION_ENC_KEY', 'test-connection-key-0123456789abcdef');
Deno.env.set('CONNECTED_GOOGLE_SEARCH_CONSOLE_CLIENT_ID', 'cid');
Deno.env.set('CONNECTED_GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET', 'csec');
Deno.env.set('CONNECTED_GOOGLE_BUSINESS_PROFILE_CLIENT_ID', 'cid');
Deno.env.set('CONNECTED_GOOGLE_BUSINESS_PROFILE_CLIENT_SECRET', 'csec');
const db = installFakePostgrest({});
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let google = { gsc: 200, ga4: 200, token: 200 };
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'www.googleapis.com' && u.pathname.includes('/searchAnalytics/query')) { calls.push('gsc'); return google.gsc === 200 ? json({ rows: [{ clicks: 12, impressions: 340, ctr: 0.035, position: 8.1 }] }) : json({ error: 'busy' }, google.gsc); }
  if (u.hostname === 'oauth2.googleapis.com') { calls.push('token'); return google.token === 200 ? json({ access_token: 'fresh', expires_in: 3600 }) : google.token === 'slow' ? Promise.reject(new DOMException('signal timed out', 'TimeoutError')) : json(google.token === 400 ? { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } : { error: 'backend_error' }, google.token); }
  if (u.hostname === 'analyticsdata.googleapis.com') { calls.push('ga4'); return google.ga4 === 200 ? json({ rows: [{ metricValues: [{ value: '120' }, { value: '150' }, { value: '300' }] }], metricHeaders: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }] }) : json({ error: 'busy' }, google.ga4); }
  return pg(url, init);
};
const P = '../../supabase/functions/presence';
const S = await import(`${P}/connected/store.ts`);
const { seal } = await import(`${P}/connected/crypto.ts`);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('b');
const daysAgo = (d) => new Date(Date.parse(NOW) - d * 86_400_000).toISOString();
const sealed = async (bundle) => { const x = await seal(JSON.stringify(bundle)); return { id: uuid('5'), site_id: SITE, provider_key: 'google_search_console', ...x }; };
const conn = (over = {}) => ({ site_id: SITE, provider_key: 'google_search_console', status: 'connected', health: 'ok', scopes_granted: ['webmasters.readonly'], secret_ref: uuid('5'), connected_at: '2026-10-01T00:00:00Z', last_sync_at: daysAgo(1), last_error: '', config: { picked: 'sc-domain:pine.example' }, ...over });
const siteRow = { id: SITE, client_id: CLIENT, custom_domain: 'pine.example', netlify_site_id: null, edition: 'presence' };
const notices = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'connection_expired' && n.status !== 'dismissed');

// ═══ the rule for a failed read ═══
if (typeof S.readFailure !== 'function') ok('one rule for what a failed read means (connected/store.ts readFailure)', false, 'not there');
else {
  ok('a lapsed sign-in (401) asks for a reconnect', JSON.stringify(S.readFailure(401)) === JSON.stringify({ status: 'expired', health: 'attention', passing: false }));
  ok('Google busy, a rate limit or no answer in time passes: still connected, marked down', [0, 408, 429, 500, 503].every((s) => S.readFailure(s).status === 'connected' && S.readFailure(s).health === 'down' && S.readFailure(s).passing));
  ok('a refusal (403, 404) is an error the nightly reads still try', S.readFailure(403).status === 'error' && !S.readFailure(404).passing && S.READ_AGAIN_STATUSES === 'connected,error');
}

// ═══ a refresh keeps the connection record ═══
{
  db.reset({ presence_sites: [siteRow], presence_connections: [conn({ health: 'attention', last_error: 'Choose which property' })], presence_connection_secrets: [await sealed({ access_token: 'old', refresh_token: 'r1' })] });
  const before = JSON.stringify(db.tables.presence_connections[0]);
  const saved = typeof S.saveRefreshedTokens === 'function' ? await S.saveRefreshedTokens(SITE, 'google_search_console', { access_token: 'new', refresh_token: 'r1' }) : false;
  const after = db.tables.presence_connections[0];
  const back = await S.loadTokens(SITE, 'google_search_console');
  ok('a refresh keeps the new secret and leaves the record as it was: connected since, the health that needs a look, the scopes approved', saved === true && back?.access_token === 'new' && JSON.stringify(after) === before, JSON.stringify(after));
  db.failMethod.set('presence_connection_secrets', 'POST');
  db.tables.presence_connections = [conn({ status: 'pending', secret_ref: null })];
  const first = await S.saveTokens(SITE, 'google_search_console', { access_token: 'x' }, ['webmasters.readonly']);
  db.failMethod.delete('presence_connection_secrets');
  ok('a first connect whose secret didn\'t save says so and never reads as connected', first === false && db.tables.presence_connections[0].status === 'pending');
}

// ═══ a passing failure is quiet for three days, then said plainly ═══
{
  db.reset({ presence_sites: [siteRow], presence_connections: [conn({ last_sync_at: daysAgo(1) })], presence_plan_notices: [] });
  if (typeof S.markReadFailure === 'function') await quiet(() => S.markReadFailure(SITE, 'google_search_console', 503));
  const c = db.tables.presence_connections[0];
  ok('Google busy once: still connected, marked down, and nobody is told', c.status === 'connected' && c.health === 'down' && notices().length === 0, JSON.stringify([c.status, c.health, notices().length]));
  db.tables.presence_connections[0].last_sync_at = daysAgo(4);
  if (typeof S.markReadFailure === 'function') await quiet(() => S.markReadFailure(SITE, 'google_search_console', 503));
  const n = notices();
  ok('no good read for over three days: the client hears it, and that reconnecting isn\'t needed', n.length === 1 && /hasn’t updated for a few days/.test(n[0].headline) && /don’t need to do anything/.test(n[0].body), JSON.stringify(n.map((x) => x.headline)));
}

// ═══ the nightly Search Console read ═══
{
  const G = await import(`${P}/ops/gsc_sync.ts`);
  db.reset({
    presence_sites: [siteRow, { id: uuid('c'), client_id: uuid('d'), custom_domain: null, netlify_site_id: null, edition: 'monitor' }],
    presence_connections: [conn({ status: 'error', health: 'down', last_sync_at: '2026-11-23T07:00:00Z' }), conn({ site_id: uuid('c') })],
    presence_connection_secrets: [await sealed({ access_token: 'tok' }), { ...(await sealed({ access_token: 'tok2' })), id: uuid('6'), site_id: uuid('c') }],
    presence_monitor_connections: [], signals: [], presence_search_terms: [], presence_plan_notices: [],
  });
  google = { gsc: 200, ga4: 200 };
  const r = await quiet(() => G.runGscSync(10, new Date(NOW)));
  const c = db.tables.presence_connections.find((x) => x.site_id === SITE);
  ok('nightly: a connection left as "error" by one bad night is read again, and comes back connected', r.synced === 1 && c.status === 'connected' && c.health === 'ok', JSON.stringify([r, c.status, c.health]));
  ok('nightly: a good read is stamped, so Connections says last night, not Nov 23', String(c.last_sync_at).slice(0, 10) === NOW.slice(0, 10), String(c.last_sync_at));
  ok('nightly: a client with no website address yet waits on a person: skipped, not a failed run', r.failed === 0 && r.skipped === 1 && r.ok === true, JSON.stringify(r));
  google.gsc = 503;
  const r2 = await quiet(() => G.runGscSync(10, new Date(NOW)));
  const c2 = db.tables.presence_connections.find((x) => x.site_id === SITE);
  ok('nightly: Google busy keeps the connection connected, marked down, for the next night', c2.status === 'connected' && c2.health === 'down' && r2.failed === 1, JSON.stringify([r2, c2.status, c2.health]));
  google.gsc = 200;
}

// ═══ the nightly Analytics read: synced only when the numbers saved ═══
{
  const A = await import(`${P}/ops/ga4_sync.ts`);
  db.reset({
    presence_sites: [siteRow],
    presence_connections: [conn({ provider_key: 'google_analytics', config: { property_id: '123456' } })],
    presence_connection_secrets: [{ ...(await sealed({ access_token: 'tok' })), provider_key: 'google_analytics' }],
    signals: [], presence_plan_notices: [],
  });
  db.failMethod.set('signals', 'POST');
  const r = await quiet(() => A.syncGa4ForSite({ id: SITE, client_id: CLIENT }, new Date(NOW)));
  db.failMethod.delete('signals');
  ok('Analytics: numbers that didn\'t save are no "synced", and nothing is stamped', r.ok === false && /^save_/.test(r.note) && db.tables.presence_connections[0].last_sync_at === daysAgo(1), JSON.stringify(r));
}

// ═══ PR 702 review M1: a token refresh that fails is a reconnect only when the grant is gone ═══
{
  const A = await import(`${P}/connected/adapters.ts`);
  const R = await import(`${P}/connected/gbp_reviews.ts`);
  const G = await import(`${P}/ops/gsc_sync.ts`);
  const lapsed = (provider) => sealed({ access_token: 'old', refresh_token: 'r1', expires_at: '2026-12-01T00:00:00Z' }).then((x) => ({ ...x, provider_key: provider }));
  for (const [label, answer, want] of [['Google busy (503)', 503, 'connected'], ['no answer in time', 'slow', 'connected'], ['the grant gone (invalid_grant)', 400, 'expired']]) {
    db.reset({ presence_sites: [siteRow], presence_connections: [conn()], presence_connection_secrets: [await lapsed('google_search_console')], presence_plan_notices: [] });
    google.token = answer;
    await quiet(() => A.readProvider(SITE, 'google_search_console', 'Google Search Console'));
    const c = db.tables.presence_connections[0];
    ok(`a read whose token refresh met ${label} leaves the connection ${want}`, c.status === want && (want === 'expired' ? c.health === 'attention' : c.health === 'down'), JSON.stringify([c.status, c.health]));
  }
  for (const [label, answer, reason, want] of [['Google busy', 503, 'busy', 'connected'], ['the grant gone', 400, 'needs_reconnect', 'expired']]) {
    db.reset({ presence_sites: [siteRow], presence_connections: [conn({ provider_key: 'google_business_profile', config: { location_id: 'locations/1', account: 'accounts/2' } })], presence_connection_secrets: [await lapsed('google_business_profile')], presence_plan_notices: [] });
    google.token = answer;
    const a = await quiet(() => R.gbpAccess(SITE));
    ok(`the listing's reviews: a refresh that met ${label} answers ${reason} and leaves the connection ${want}`, a.ok === false && a.reason === reason && db.tables.presence_connections[0].status === want, JSON.stringify([a, db.tables.presence_connections[0].status]));
  }
  db.reset({ presence_sites: [siteRow], presence_connections: [conn()], presence_connection_secrets: [await sealed({ access_token: 'old', refresh_token: 'r1' })], presence_monitor_connections: [], signals: [], presence_plan_notices: [] });
  google.gsc = 401; google.token = 503;
  await quiet(() => G.runGscSync(10, new Date(NOW)));
  const c = db.tables.presence_connections[0];
  ok('nightly Search Console: a 401 whose refresh met Google busy stays connected for the next night, never "reconnect"', c.status === 'connected' && c.health === 'down', JSON.stringify([c.status, c.health]));
  google.gsc = 200; google.token = 200;
}
// ═══ PR 702 review S7: a failed read of the copy before keeps the kept base ═══
{
  db.reset({ presence_connected_data: [{ site_id: SITE, provider_key: 'google_analytics', data: { visitors: 120 }, fetched_at: daysAgo(1), prev: { visitors: 80 }, prev_fetched_at: daysAgo(20) }], presence_connections: [] });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => ((init.method || 'GET') === 'GET' && String(url).includes('/rest/v1/presence_connected_data') ? new Response(JSON.stringify({ message: 'busy' }), { status: 503 }) : realFetch(url, init));
  await S.saveConnectedData(SITE, 'google_analytics', { label: 'Google Analytics', visitors: 130 });
  globalThis.fetch = realFetch;
  const r = db.tables.presence_connected_data[0];
  ok('a save whose read of the copy before failed keeps the base for the period compare', r.data.visitors === 130 && r.prev?.visitors === 80 && r.prev_fetched_at === daysAgo(20), JSON.stringify(r));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ GOOGLE CONNECTIONS (builder item 724): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
