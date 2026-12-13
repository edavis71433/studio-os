// ── Round eight (Dec 13 review, L05 #6 and L10 #1): a failure is never kept ─────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/kept_failures_test.mjs
// L10 #1: since builder item 401 the answer to "who is this and where may they sit" is kept a
// minute per worker. Two bad answers were kept too: a lookup that threw (a dropped connection, the
// 10-second limit) stayed in the memory, so every request with that sign-in failed for up to a
// minute without asking the database again; and a plan read that failed was taken as "no
// subscription", kept with the seat, so for a minute every request was refused as "Your Presence
// subscription isn't active". And a failed read of the site itself said "No Presence site is set up
// for this account yet". Now each stops that one request with "try again" and nothing is kept.
// L05 #6: during the 15-minute run the first chore's read is shared with the rest (lib/db.ts). A
// read that threw stayed shared: chores 2 and 3 got the same time-out without the database being
// asked. Now a read that threw is forgotten as a refused one is.
// Drives the real router on the pretend PostgREST and GoTrue, as who_asks_401_test does.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE_ID = uuid('2'), OWNER_CLIENT = uuid('3'), OWNER_USER = uuid('b');
const db = installFakePostgrest({
  users: { 'jwt-owner': { id: OWNER_USER, email: 'owner@example.test' } },
  ownSite: { 'jwt-owner': SITE_ID },
});
const world = () => ({
  memberships: [], contacts: [], presence_site_members: [], presence_agency_members: [], presence_agency_clients: [],
  clients: [{ id: OWNER_CLIENT, tenant_id: uuid('9'), email: 'owner@example.test', contact_email: null }],
  presence_sites: [{ id: SITE_ID, client_id: OWNER_CLIENT, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }],
  presence_entitlements: [{ client_id: OWNER_CLIENT, product: 'presence', status: 'active', plan: 'presence' }],
  presence_identity: [{ site_id: SITE_ID, business_name: 'Maple Bakery' }],
});
// a dropped connection: every request to `drop` throws, as fetch does when the connection resets
const pg = globalThis.fetch;
let drop = null;
globalThis.fetch = (url, init) => {
  const u = new URL(String(url));
  if (drop && u.pathname === `/rest/v1/${drop}`) return Promise.reject(new TypeError('error sending request: connection reset'));
  return pg(url, init);
};

const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
await quiet(() => import('../../supabase/functions/presence/index.ts'));
const { forgetSeats } = await import('../../supabase/functions/presence/lib/who_asks.ts');
const { svc, tickMemoBegin, tickMemoEnd } = await import('../../supabase/functions/presence/lib/db.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const call = async (path) => {
  const r = await quiet(() => send(new Request(`http://stub.local/functions/v1/presence${path}`, { headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' } })));
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch { /* */ }
  return { status: r.status, body, text };
};
const settle = () => new Promise((r) => setTimeout(r, 5));

// ═══ 1. the plan read fails once ═══
{
  db.reset(world()); forgetSeats(); drop = null;
  db.fail.add('presence_entitlements');
  const a = await call('/identity'); await settle();
  ok('plan read refused: the request is stopped with "try again" (was: 403 "Your Presence subscription isn\'t active")', a.status === 503 && a.body?.error === 'read_failed' && !/isn.t active/.test(a.text), `${a.status} ${a.text.slice(0, 140)}`);
  db.fail.delete('presence_entitlements');
  const reads = db.reads('presence_entitlements').length;
  const b = await call('/identity'); await settle();
  ok('plan read refused: the next request, with the database well, is answered (was: refused for a minute with no read)', b.status === 200 && !/isn.t active/.test(b.text), `${b.status} ${b.text.slice(0, 140)}`);
  ok('plan read refused: the next request asked the database again', db.reads('presence_entitlements').length > reads);
}
// ═══ 2. the first lookup throws ═══
{
  db.reset(world()); forgetSeats();
  drop = 'presence_sites';
  const a = await call('/identity'); await settle();
  ok('seat lookup threw: that request fails', a.status >= 500, `${a.status}`);
  drop = null;
  const b = await call('/identity'); await settle();
  ok('seat lookup threw: the next request, with the database well, is answered (was: the failed lookup kept, every request failed for a minute)', b.status === 200, `${b.status} ${b.text.slice(0, 140)}`);
}
// ═══ 3. the site read is refused ═══
{
  db.reset(world()); forgetSeats(); drop = null;
  db.fail.add('presence_sites');
  const a = await call('/identity'); await settle();
  ok('site read refused: "try again", not "No Presence site is set up for this account yet"', a.status === 503 && !/No Presence site/.test(a.text), `${a.status} ${a.text.slice(0, 140)}`);
  db.fail.delete('presence_sites');
  const b = await call('/identity'); await settle();
  ok('site read refused: the next request is answered', b.status === 200);
}
// ═══ 4. L05 #6: during the 15-minute run, a read that threw is not shared ═══
{
  db.reset(world()); drop = null;
  const path = `presence_identity?site_id=eq.${SITE_ID}&select=business_name&limit=1`;
  tickMemoBegin();
  try {
    drop = 'presence_identity';
    const first = await svc(path).then(() => 'answered', (e) => String(e?.message || e));
    drop = null;
    const before = db.reads('presence_identity').length;
    const second = await svc(path).then((r) => r.json?.[0]?.business_name, (e) => 'threw ' + String(e?.message || e));
    ok('run memo: the first chore\'s read throws', /connection reset/.test(first), first);
    ok('run memo: the next chore\'s same read asks the database and gets its answer (was: the same error, with no call)', second === 'Maple Bakery' && db.reads('presence_identity').length === before + 1, `${second}, ${db.reads('presence_identity').length - before} calls`);
    const third = await svc(path).then((r) => r.json?.[0]?.business_name, () => 'threw');
    ok('run memo: a read that worked is still shared with the chore after it', third === 'Maple Bakery' && db.reads('presence_identity').length === before + 1);
  } finally { tickMemoEnd(); }
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
