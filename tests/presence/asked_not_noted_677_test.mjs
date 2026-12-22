// ── Builder 677 (review Dec 13, F254): an ask that went out, and whose note didn't save, says so ──
//   deno run --allow-read --allow-env --allow-net tests/presence/asked_not_noted_677_test.mjs
// Ask for access emails the client, then keeps the ask on their site. When keeping it failed, the answer was the
// same 200 with an empty ask: the page said "It waits here" over a card that said nobody had asked, and an earlier
// ask went from the screen, so the client could be sent the same email twice.
import { installFakePostgrest } from './fake_pgrst.mjs';
Deno.env.set('RESEND_KEY', 'test-resend-key');

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG = 'aaaaaaaa-0000-4000-8000-000000000677', ME = '11111111-1111-4111-8111-111111111677', UID = '99999999-0000-4000-8000-000000000677';
const OWN = '51000000-0000-4000-8000-0000000006aa', SITE = '51000000-0000-4000-8000-000000000677', CLIENT = 'c2220000-0000-4000-8000-000000000677', STUDIO = 'c2220000-0000-4000-8000-0000000006aa';
const db = installFakePostgrest({ users: { 'jwt-studio': { id: UID, email: 'eric@studio.example' } }, ownSite: { 'jwt-studio': OWN } });
const base = globalThis.fetch, mails = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('https://api.resend.com/')) { mails.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: `e${mails.length}` }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return base(url, init);
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');
const quiet = async (f) => { const w = console.warn, e = console.error; console.warn = console.error = () => {}; try { return await f(); } finally { console.warn = w; console.error = e; } };

const site = (id, client_id, custom_domain) => ({ id, client_id, edition: 'presence', status: 'live', custom_domain, domain_registrar: 'NameCheap, Inc.', domain_dns_host: null, domain_serving: null });
const world = () => {
  mails.length = 0;
  db.reset({
    presence_agency_members: [{ id: ME, agency_id: AG, email: 'eric@studio.example', role: 'owner', status: 'active', user_id: UID }],
    presence_agency_clients: [{ id: 'd0000000-0000-4000-8000-000000000677', site_id: SITE, agency_id: AG, status: 'active', tags: [], assigned: [] }],
    presence_sites: [site(SITE, CLIENT, 'brightbakery.com'), site(OWN, STUDIO, 'mystudio.example')],
    clients: [{ id: CLIENT, name: 'Bright Bakery', email: 'owner@brightbakery.com' }, { id: STUDIO, name: 'Studio', email: 'eric@studio.example' }],
    presence_sales_templates: [], presence_change_events: [],
  });
};
const member = { agency_id: AG, member_id: ME, email: 'eric@studio.example', role: 'owner', agency_name: 'Davis Digital Studio', seat_limit: 5, client_limit: 25, plan: 'agency', home_site_id: OWN, branding: {} };
const principal = { kind: 'client', userId: UID, email: 'eric@studio.example', tenantId: null, role: 'client', jwt: 'jwt-studio', requestId: 't' };
const call = async (method, body) => {
  const route = `/agency/domains/${SITE}/access`;
  const req = new Request('https://fn.test/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } });
  const res = await quiet(() => handleAgency(req, route, method, member, { ...principal }, {}));
  return { status: res.status, data: (await res.json()).data };
};
const ASK = { company: 'Namecheap', invite: 'hello@studio.example', note: '' };
const kept = () => { const r = (db.tables.presence_sales_templates || []).find((x) => x.site_id === SITE && x.name === RESERVED_NAMES.domainAccess); return r ? JSON.parse(r.body) : null; };

world();
let r = await call('POST', ASK);
ok('1: sent, and noted: the ask is on their site, and the answer carries it', r.status === 200 && mails.length === 1 && kept()?.status === 'asked' && r.data.access?.status === 'asked' && r.data.noted === true, JSON.stringify(r).slice(0, 300));

// asked again, and this time the note can't be saved
db.failMethod.set('presence_sales_templates', 'PATCH');
r = await call('POST', ASK);
ok('2: the email went, once', r.status === 200 && mails.length === 2);
ok('3: …and the answer says its note didn’t save', r.data.noted === false, JSON.stringify(r.data).slice(0, 300));
ok('4: …with nothing said about the ask, so the page keeps the earlier one it shows', !('access' in r.data) && kept().asks === 1, JSON.stringify(r.data.access));

// a first ask whose note can't be saved
world();
db.failMethod.set('presence_sales_templates', 'POST');
r = await call('POST', ASK);
ok('5: a first ask: the same', r.status === 200 && mails.length === 1 && r.data.noted === false && !('access' in r.data) && kept() === null, JSON.stringify(r.data).slice(0, 300));

// one miss: it is asked once more before anybody is told
world();
const inner = globalThis.fetch; let missed = 0;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('/presence_sales_templates') && (init.method || 'GET') === 'POST' && !missed) { missed++; return new Response('{"message":"boom"}', { status: 500, headers: { 'Content-Type': 'application/json' } }); }
  return inner(url, init);
};
r = await call('POST', ASK);
globalThis.fetch = inner;
ok('6: one miss is tried once more, and the ask is noted', missed === 1 && mails.length === 1 && r.data.noted === true && kept()?.asks === 1, JSON.stringify(r.data).slice(0, 200));

const passed = results.filter(Boolean).length;
console.log(`\n════ ASKED, AND NOT NOTED (builder 677): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
