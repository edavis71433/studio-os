// ── Builder item 794: a customer's request is answered whatever the plan's state ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/person_data_plan_state_794_test.mjs
// The coordinator's decision of Dec 20 2026: when a business is paused, lapsed or ended, its owner, a co-owner and
// the studio acting for it can still look someone up, download what is kept about them and erase them (POST
// /people/find, /people/data, /people/erase); every other paid part stays refused as before. The real router,
// with the pretend PostgREST and GoTrue (nothing leaves the process). Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const STUDIO = uuid('1'), CLIENT_SITE = uuid('2'), OWNER_CLIENT = uuid('3'), STUDIO_CLIENT = uuid('4'), AGENCY = uuid('5');
const STUDIO_USER = uuid('a'), OWNER_USER = uuid('b');
const SITE = (id, client) => ({ id, client_id: client, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' });
const WALKIN = 'walkin@example.com';
const BASE = Date.parse('2026-12-20T18:00:00Z');
let unpin = pinClock(BASE);
const db = installFakePostgrest({
  users: { 'jwt-studio': { id: STUDIO_USER, email: 'studio@example.test' }, 'jwt-owner': { id: OWNER_USER, email: 'owner@example.test' } },
  ownSite: { 'jwt-studio': STUDIO, 'jwt-owner': CLIENT_SITE },
});
const world = (status) => ({
  memberships: [], contacts: [],
  clients: [
    { id: STUDIO_CLIENT, tenant_id: uuid('9'), email: 'studio@example.test', contact_email: null },
    { id: OWNER_CLIENT, tenant_id: uuid('9'), email: 'owner@example.test', contact_email: null },
  ],
  presence_sites: [SITE(STUDIO, STUDIO_CLIENT), SITE(CLIENT_SITE, OWNER_CLIENT)],
  presence_entitlements: [
    { client_id: STUDIO_CLIENT, product: 'presence', status: 'active', plan: 'agency' },
    { client_id: OWNER_CLIENT, product: 'presence', status, plan: 'presence' },
  ],
  presence_agency_members: [{ id: uuid('6'), agency_id: AGENCY, email: 'studio@example.test', role: 'owner', user_id: STUDIO_USER, status: 'active' }],
  presence_agencies: [{ id: AGENCY, name: 'A studio', status: 'active', seat_limit: 5, client_limit: 50, plan: 'agency', branding: {} }],
  presence_agency_clients: [{ agency_id: AGENCY, site_id: CLIENT_SITE, status: 'active' }],
  presence_site_members: [],
  presence_identity: [{ site_id: CLIENT_SITE, business_name: 'Maple Bakery' }, { site_id: STUDIO, business_name: 'A studio' }],
  presence_scoped_access_events: [],
  presence_form_submissions: [
    { id: uuid('e'), site_id: CLIENT_SITE, form_kind: 'contact', name: 'Walk In', email: WALKIN, phone: '', message: 'Only ever wrote once', fields: {}, status: 'new', spam: false, created_at: '2026-12-01T10:00:00Z' },
    { id: uuid('f'), site_id: CLIENT_SITE, form_kind: 'contact', name: 'Sam Rivera', email: 'sam@example.com', phone: '', message: 'Sam asks', fields: {}, status: 'new', spam: false, created_at: '2026-12-02T10:00:00Z' },
  ],
});

// the real router, as client_record_test.mjs drives it
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
await quiet(() => import('../../supabase/functions/presence/index.ts'));
const { flushAfterResponse } = await import('../../supabase/functions/presence/lib/after_response.ts').catch(() => ({ flushAfterResponse: null }));
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const call = async (jwt, path, { method = 'GET', body, scope = '' } = {}) => {
  const headers = { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt };
  if (scope) headers['x-dds-scope-site'] = scope;
  const r = await quiet(() => send(new Request(`http://stub.local/functions/v1/presence${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })));
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* a zip */ }
  return { status: r.status, body: json, type: r.headers.get('content-type') || '' };
};
const mine = () => (db.tables.presence_form_submissions || []).filter((r) => r.email === WALKIN).length;

try {
  for (const [n, status] of ['paused', 'lapsed', 'canceled'].entries()) {
    unpin(); unpin = pinClock(BASE + n * 5 * 60_000);   // past the minute the server keeps who-asks answers (lib/who_asks.ts)
    db.reset(world(status));
    const st = await call('jwt-studio', '/people/find', { method: 'POST', body: { email: WALKIN }, scope: CLIENT_SITE });
    ok(`${status}: the studio acting for the client looks someone up`, st.status === 200 && st.body?.data?.has_record === false, `${st.status} ${JSON.stringify(st.body)}`);
    const f = await call('jwt-owner', '/people/find', { method: 'POST', body: { email: WALKIN } });
    ok(`${status}: the owner looks someone up`, f.status === 200 && (f.body?.data?.goes || []).includes('1 message they sent, with its files'), `${f.status} ${JSON.stringify(f.body)}`);
    const d = await call('jwt-owner', '/people/data', { method: 'POST', body: { email: WALKIN } });
    ok(`${status}: …downloads what is kept about them`, d.status === 200 && d.type === 'application/zip', `${d.status} ${d.type}`);
    const e = await call('jwt-owner', '/people/erase', { method: 'POST', body: { email: WALKIN, confirm: WALKIN } });
    ok(`${status}: …and erases them, nobody else`, e.status === 200 && e.body?.data?.erased === true && mine() === 0 && db.tables.presence_form_submissions.length === 1, `${e.status} ${JSON.stringify(e.body)}`);
    const other = await call('jwt-owner', '/identity', { method: 'PUT', body: { business_name: 'Changed' } });
    ok(`${status}: every other paid part stays refused`, other.status === 403 && (status === 'canceled' ? other.body?.error === 'entitlement_inactive' : other.body?.error === 'entitlement_paused'), `${other.status} ${JSON.stringify(other.body)}`);
    // builder 820: the owner of an ended business still gets the page frame, marked plan_ended, so Settings opens to the data card
    const ctx = await call('jwt-owner', '/portal/context');
    ok(`${status}: the owner gets the frame${status === 'canceled' ? ', marked as ended (builder 820)' : ', not marked as ended'}`, ctx.status === 200 && (ctx.body?.data?.plan_ended === true) === (status === 'canceled'), `${ctx.status} ${JSON.stringify(ctx.body).slice(0, 200)}`);
    if (status === 'canceled') {
      const read = await call('jwt-owner', '/identity');
      ok('canceled: …reads too, apart from the data routes and the export', read.status === 403 && read.body?.error === 'entitlement_inactive');
    }
  }
} finally { unpin(); }

const passed = results.filter((x) => x.p).length;
console.log(`\n════ PERSON DATA WHATEVER THE PLAN (builder item 794): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
