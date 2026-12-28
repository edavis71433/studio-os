// ── PR 695's review: an undo never deletes what was there before ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/undo_reads_pr695_test.mjs
// Migration 0546 lets a site be deleted with its change log, so every undo step now really deletes.
// Each must be sure a row is its own before it deletes it. Create website for a customer
// (routes/customers.ts websiteForCustomer) decided that from two reads that could fail: their
// workspace and their plan. A read that failed read as "none", provisioning then took over the
// customer's EXISTING workspace (get-or-create by client), and when the host refused, the undo
// deleted that workspace, its log, versions and files, and their plan. Now a failed read stops it
// before anything is made, and the undo takes back only what this request made: their workspace's
// kind of site and their plan are put back as they were. Convert and a studio's provisioning delete
// only the record their own insert made: a failed first read there makes a new record, and it is that
// one, never the existing one, that goes. Drives the real code on the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.delete('RESEND_KEY');
const db = installFakePostgrest({ service: 'service-key' });
const pg = globalThis.fetch;
// how things go wrong: `failOnce` answers the next matching read 503; the host refuses to make a site;
// `refuse` answers matching writes 500
let failOnce = [], refuse = [], hostCalls = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  const full = decodeURIComponent(u.pathname + u.search);
  const body = typeof init.body === 'string' ? init.body : '';
  if (u.host === 'api.netlify.com') { hostCalls++; return new Response(JSON.stringify({ message: 'host busy' }), { status: 500 }); }
  if (u.pathname === '/auth/v1/admin/users' && method === 'POST') return new Response(JSON.stringify({ msg: 'A user with this email address has already been registered' }), { status: 422 });
  if (u.pathname.startsWith('/auth/v1/')) return new Response('{}', { status: 200 });
  const i = failOnce.findIndex((f) => f.method === method && full.includes(f.has));
  if (i >= 0) { failOnce.splice(i, 1); return new Response(JSON.stringify({ message: 'busy' }), { status: 503 }); }
  if (refuse.some((f) => f.method === method && full.includes(f.has) && (!f.body || body.includes(f.body)))) return new Response(JSON.stringify({ message: 'refused' }), { status: 500 });
  return pg(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const deletes = () => db.log.filter((c) => c.method === 'DELETE').map((c) => c.url.split('?')[0].replace('/rest/v1/', ''));

const NOW = '2026-12-13T18:00:00.000Z';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', ME = '11111111-1111-4111-8111-111111111111';
const OWN = 'e5e5e5e5-e5e5-4e5e-8e5e-e5e5e5e5e5e5', CO = 'c5000000-0000-4000-8000-000000000005';
const CU = 'c6000000-0000-4000-8000-000000000006', WS = 'd6000000-0000-4000-8000-000000000006';
const member = { agency_id: AG, member_id: ME, email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };

// ═══ 1. Create website for a customer ═══
const { websiteForCustomer } = await import('../../supabase/functions/presence/routes/customers.ts');
const customerWorld = (withWorkspace = true) => ({
  presence_sites: [
    { id: OWN, client_id: CO, edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: '1.0.0' },
    ...(withWorkspace ? [{ id: WS, client_id: CU, edition: 'monitor', status: 'ready', template_slug: 'business-classic', template_version: '1.0.0', last_published_at: null, netlify_site_id: null }] : []),
  ],
  presence_service_links: [{ id: 'l1', agency_site_id: OWN, customer_client_id: CU, status: 'active', project_id: 'p1', customer_site_id: withWorkspace ? WS : null, created_at: NOW }],
  presence_agency_clients: withWorkspace ? [{ agency_id: AG, site_id: WS, status: 'active', portal_only: true }] : [],
  presence_entitlements: withWorkspace ? [{ client_id: CU, product: 'presence', plan: 'presence_monitor', status: 'active' }] : [],
  presence_monitor_connections: [], clients: [{ id: CU, name: 'Customer With A Portal' }], ops_errors: [],
});
const createWebsite = () => quiet(() => websiteForCustomer(CU, 'Customer With A Portal', member, { id: OWN }));
const workspace = () => db.tables.presence_sites.find((s) => s.id === WS);
const plan = () => db.tables.presence_entitlements.find((e) => e.client_id === CU);

for (const [label, fail] of [
  ['their workspace', { method: 'GET', has: `presence_sites?client_id=eq.${CU}` }],
  ['their plan', { method: 'GET', has: `presence_entitlements?client_id=eq.${CU}` }],
  ['where their own website lives', { method: 'GET', has: `presence_monitor_connections?site_id=eq.${WS}` }],
]) {
  db.reset(customerWorld(true)); failOnce = [fail]; refuse = []; hostCalls = 0;
  const r = await createWebsite();
  ok(`create website, the read of ${label} fails: it stops and says try again (was: went on as if there were none)`, r.ok === false && r.status === 502 && /try again/i.test(String(r.message || '')), JSON.stringify(r).slice(0, 200));
  ok(`…nothing was made, changed or deleted (was: the existing workspace deleted, with its log, versions and files)`, deletes().length === 0 && hostCalls === 0 && workspace()?.edition === 'monitor' && plan()?.plan === 'presence_monitor', `deletes ${JSON.stringify(deletes())}, host calls ${hostCalls}, ${JSON.stringify(workspace())} ${JSON.stringify(plan())}`);
}
{
  db.reset(customerWorld(true)); failOnce = []; refuse = []; hostCalls = 0;
  const r = await createWebsite();
  ok('create website, the host refuses (a customer with a workspace): it says so', r.ok === false && hostCalls > 0, JSON.stringify(r).slice(0, 160));
  ok('…their workspace stays, and goes back to the kind it was (a site on their own host)', !!workspace() && workspace().edition === 'monitor' && !deletes().includes('presence_sites'), `${JSON.stringify(workspace())} ${JSON.stringify(deletes())}`);
  ok('…and their plan is put back as it was', plan()?.plan === 'presence_monitor' && plan()?.status === 'active', JSON.stringify(plan()));
}
{
  db.reset(customerWorld(false)); failOnce = []; refuse = []; hostCalls = 0;
  const r = await createWebsite();
  ok('create website, the host refuses (a customer with none): the site and plan this made are taken back', r.ok === false && !db.tables.presence_sites.some((s) => s.client_id === CU) && !plan(), `${JSON.stringify(db.tables.presence_sites.filter((s) => s.client_id === CU))} ${JSON.stringify(plan())}`);
}
{
  // the undo's own delete is refused: nothing else is touched, and the leftover is noted
  db.reset(customerWorld(false)); failOnce = []; hostCalls = 0;
  refuse = [{ method: 'DELETE', has: 'presence_sites' }];
  const r = await createWebsite();
  refuse = [];
  ok('create website, the undo\'s delete is refused: it says part may be left, and the studio\'s own site is untouched', r.ok === false && /cleared away/.test(String(r.message || '')) && db.tables.presence_sites.some((s) => s.id === OWN), JSON.stringify(r).slice(0, 200));
  ok('…and the leftover is written where Health shows it', db.tables.ops_errors.some((e) => /undo/.test(String(e.kind))), JSON.stringify(db.tables.ops_errors));
}

// ═══ 2. Convert a deal: a failed read of who they are, then the deal can't be stamped ═══
// a question that got no answer: index.ts answers it 502 (sales item 471: an account that couldn't be looked up isn't "no account")
const unread = (e) => { if (e?.name !== 'ReadFailed') throw e; return { status: 502 }; };
{
  const { handleSalesConvert } = await import('../../supabase/functions/presence/routes/sales.ts');
  const DEAL = 'f1000000-0000-4000-8000-000000000001', P = 'f2000000-0000-4000-8000-000000000002', EXIST = 'c7000000-0000-4000-8000-000000000007';
  const site = { id: OWN, client_id: CO, status: 'live', template_slug: 'business-classic', template_version: '1.0.0', edition: 'presence' };
  db.reset({
    presence_sites: [{ id: OWN, client_id: CO, edition: 'presence', status: 'live' }],
    presence_deals: [{ id: DEAL, site_id: OWN, title: 'Kitchen refit', stage: 'won', contact_id: P, converted_client_id: null, converted_at: null, deleted_at: null, created_at: NOW }],
    presence_contacts: [{ id: P, site_id: OWN, name: 'Pat Sample', email: 'pat@shop.example', company: 'Pat\'s Kitchens', client_id: null, deleted_at: null }],
    clients: [{ id: EXIST, name: 'Pat\'s Kitchens', email: 'pat@shop.example', contact_email: 'pat@shop.example', deleted_at: null }],
    presence_customer_agency: [{ customer_client_id: EXIST, agency_site_id: OWN }],
    ops_errors: [], presence_change_events: [],
  });
  failOnce = [{ method: 'GET', has: 'clients?or=(email.eq.' }];   // who they are can't be read
  refuse = [{ method: 'PATCH', has: 'presence_deals?id=eq.', body: 'converted_client_id' }];   // the deal can't be stamped
  const res = await quiet(() => handleSalesConvert(new Request('http://stub.local/x', { method: 'POST', body: '{}' }), site, { kind: 'client', userId: 'u1', email: 'eric@studio.example' }, DEAL, {}).catch(unread));
  refuse = [];
  ok('convert, a failed read then a failed stamp: it does not answer ok', res.status >= 400, String(res.status));
  ok('…the customer who was there before is still there (only the record this convert made is taken back)', db.tables.clients.some((c) => c.id === EXIST) && db.tables.clients.length === 1, JSON.stringify(db.tables.clients.map((c) => c.id)));
}

// ═══ 3. Provisioning a studio: a failed read of the owner, then the workspace fails ═══
{
  const { handleAdmin } = await import('../../supabase/functions/presence/routes/admin.ts');
  const EXIST = 'c8000000-0000-4000-8000-000000000008';
  db.reset({ presence_agencies: [], clients: [{ id: EXIST, name: 'Owner Co', email: 'owner@studio-two.example', contact_email: 'owner@studio-two.example', deleted_at: null }], presence_entitlements: [], presence_sites: [], ops_errors: [] });
  failOnce = [{ method: 'GET', has: 'clients?or=(email.eq.' }];   // the owner's record can't be read
  refuse = [{ method: 'POST', has: 'presence_entitlements' }];   // the workspace's plan can't be written
  const res = await quiet(() => handleAdmin(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ name: 'Studio Two', owner_email: 'owner@studio-two.example' }) }), '/admin/agencies', 'POST', { kind: 'staff', userId: 'u9', email: 'eric@studio.example' }, {}).catch(unread));
  refuse = [];
  ok('studio provisioning, a failed read then a failed workspace: it does not answer ok', !!res && res.status >= 400, String(res?.status));
  ok('…the owner\'s existing record is still there (only what this call made is taken back)', db.tables.clients.some((c) => c.id === EXIST) && db.tables.clients.length === 1, JSON.stringify(db.tables.clients.map((c) => c.id)));
  ok('…and the studio row this call made is taken back too', db.tables.presence_agencies.length === 0, JSON.stringify(db.tables.presence_agencies));
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
