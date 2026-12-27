// ── What clients see of a studio is readable on every plan, and gives nobody more than that (sales item 439) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/brand_studio_read_439_test.mjs
// A new invoice says who it is from by GET /brand/studio, which every plan may read since Dec 27 2026, also Business OS, the
// one with sales and no website. Asked of the real router: the name comes, the rest of /brand stays with a website plan,
// changing it is refused, and a seat that may not see money reads the name and still can't make an invoice, there or
// anywhere. With the pretend PostgREST, GoTrue and Stripe (nothing leaves the process). Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + JSON.stringify(note).slice(0, 500) : ''}`); };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), CLIENT = uuid('2'), DEAL = uuid('3'), at = '2026-12-01T00:00:00Z';
const SEATS = { designer: uuid('b'), developer: uuid('c'), client_reviewer: uuid('d') };
const db = installFakePostgrest({
  users: { 'jwt-owner': { id: uuid('a'), email: 'owner@example.test' }, ...Object.fromEntries(Object.entries(SEATS).map(([role, id]) => [`jwt-${role}`, { id, email: `${role}@example.test` }])) },
  ownSite: { 'jwt-owner': SITE },
});
// Stripe answers every ask with something made, so that an owner's invoice goes through
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_439');
const inner = globalThis.fetch;
globalThis.fetch = (input, init) => new URL(String(input?.url || input)).hostname === 'api.stripe.com'
  ? Promise.resolve(new Response(JSON.stringify({ id: 'made_439', url: 'https://pay.example/439', active: true, data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })) : inner(input, init);
const world = (plan) => ({
  clients: [{ id: CLIENT, tenant_id: uuid('9'), email: 'owner@example.test', contact_email: null, name: 'Corner Bakery' }],
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence', created_at: at, updated_at: at }],
  presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', plan }],
  presence_site_members: Object.entries(SEATS).map(([role, user_id], i) => ({ id: uuid(String(5 + i)), site_id: SITE, email: `${role}@example.test`, user_id, role, status: 'active', can_publish: true, created_at: at })),
  presence_identity: [{ site_id: SITE, business_name: null }],   // no name in Business details: the account's, as on its papers
  presence_settings: [], presence_contacts: [], presence_invoices: [],
  presence_deals: [{ id: DEAL, site_id: SITE, contact_id: null, title: 'A new website', stage: 'won', expected_value_cents: 100000, converted_client_id: null, deleted_at: null, created_at: at, updated_at: at }],
});

// the real router, as person_data_plan_state_794_test.mjs drives it
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
await quiet(() => import('../../supabase/functions/presence/index.ts'));
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const call = async (who, method, path, body) => {
  const headers = { 'Content-Type': 'application/json', ...(who ? { 'x-dds-user-jwt': `jwt-${who}` } : {}) };
  const r = await quiet(() => send(new Request(`http://stub.local/functions/v1/presence${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })));
  return { status: r.status, body: await r.json().catch(() => null) };
};
const INVOICE = { amount_cents: 50000, title: 'Balance at launch', send: false }, made = () => db.tables.presence_invoices.length;
const refused = (r, error) => r.status === 403 && (!error || r.body?.error === error);

const BASE = Date.parse('2026-12-20T18:00:00Z');
let unpin = pinClock(BASE);
try {
  for (const [n, [plan, name]] of [['business_os_only', 'Business OS'], ['presence', 'a plan with a website']].entries()) {
    unpin(); unpin = pinClock(BASE + n * 5 * 60_000);   // past the minute the server keeps who-asks answers (lib/who_asks.ts)
    db.reset(world(plan));
    const own = await call('owner', 'GET', '/brand/studio');
    ok(`${name}: the owner reads the name their papers go by`, own.status === 200 && own.body?.data?.name === 'Corner Bakery' && own.body.data.is_default === false, own);
    ok('…and only what clients see: name, logo, color, cover and heading font', JSON.stringify(Object.keys(own.body?.data || {}).sort()) === JSON.stringify(['accent', 'cover_url', 'font', 'is_default', 'logo_url', 'name']), own);
    ok('…somebody who isn’t signed in is asked to sign in', (await call('', 'GET', '/brand/studio')).status === 401);
    if (plan === 'business_os_only') {
      for (const method of ['PUT', 'POST', 'PATCH', 'DELETE']) { const r = await call('owner', method, '/brand/studio', { name: 'Changed' }); ok(`${name}: ${method} /brand/studio is refused, the owner's too`, refused(r, 'feature_not_in_plan'), r); }
      const profile = await call('owner', 'GET', '/brand/profile');
      ok('…and the rest of /brand still asks for a website plan', refused(profile, 'feature_not_in_plan'), profile);
    }
    for (const role of ['designer', 'developer', 'client_reviewer']) {
      const read = await call(role, 'GET', '/brand/studio');
      ok(`${name}: a ${role} ${role === 'client_reviewer' ? 'is refused the read, as before' : 'reads the name'}`, role === 'client_reviewer' ? refused(read) : read.status === 200 && read.body?.data?.name === 'Corner Bakery', read);
      const tries = [];
      for (const [method, path] of [['POST', '/brand/studio'], ['PUT', '/brand/studio'], ['POST', `/sales/deals/${DEAL}/invoice`], ['GET', '/sales/invoices'], ['GET', `/sales/deals/${DEAL}`]]) tries.push([method, path, await call(role, method, path, method === 'GET' ? undefined : INVOICE)]);
      ok(`…and can't make or see an invoice, there or on the deal`, tries.every(([, , r]) => refused(r)) && made() === 0, tries.map(([m, p, r]) => [m, p, r.status, r.body?.error]));
    }
    const bill = await call('owner', 'POST', `/sales/deals/${DEAL}/invoice`, INVOICE);
    ok(`${name}: the owner makes that same invoice (so the refusals above could have failed)`, bill.status < 300 && made() === 1, bill);
  }
} finally { unpin(); }

const passed = results.filter(Boolean).length;
console.log(`\n════ WHAT CLIENTS SEE OF THE STUDIO, ON EVERY PLAN (sales 439): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
