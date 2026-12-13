// ── Round eight: what one studio, one seat or a studio inside a client may change ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_walls_dec13_test.mjs
// The sixth full review (Dec 13 2026):
//   L02 #6  one studio could approve or drop another studio's rollout by its id
//   L01 #8  a Read only seat could mark Do next items done and decide Growth Coach ideas
//   05 #5   the studio, opened inside a client, could approve and write as that client
// Drives the real agency router (agency/routes.ts handleAgency) and the real front door (index.ts)
// on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c, n = 1) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const AGENCY = uuid('a'), SITE_A = uuid('1'), SITE_B = uuid('2'), ORG_A = uuid('3'), ORG_B = uuid('4'), OP_A = uuid('5'), OP_B = uuid('6');
const CLIENT_SITE = uuid('b'), STUDIO_SITE = uuid('d'), OWNER_ID = uuid('e'), STUDIO_USER = uuid('f');
const db = installFakePostgrest({ users: { 'jwt-client': { id: OWNER_ID, email: 'owner@bakery.example' }, 'jwt-studio': { id: STUDIO_USER, email: 'designer@studio.example' } }, ownSite: { 'jwt-client': CLIENT_SITE, 'jwt-studio': STUDIO_SITE } });
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('OPS_ALERT_EMAIL');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const member = (role) => ({ agency_id: AGENCY, member_id: uuid('8'), email: `${role}@studio.example`, role, agency_name: 'Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} });
const P = { kind: 'client', userId: uuid('9'), email: 'owner@studio.example', tenantId: null, role: 'client', jwt: 'jwt', requestId: 't' };
const agency = async (m, method, route, body) => {
  const req = new Request(`http://stub.local/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const res = await handleAgency(req, route, method, m, P, {});
  return { status: res.status, json: await res.json().catch(() => null) };
};

// ═══ 1. L02 #6: a rollout is decided only inside the organization the route checked ═══
{
  db.reset({
    presence_agency_clients: [{ site_id: SITE_A, agency_id: AGENCY, status: 'active' }],
    presence_sites: [{ id: SITE_A, org_id: ORG_A, client_id: uuid('c', 1) }, { id: SITE_B, org_id: ORG_B, client_id: uuid('c', 2) }],
    presence_org_operations: [{ id: OP_A, org_id: ORG_A, status: 'proposed', title: 'Ours' }, { id: OP_B, org_id: ORG_B, status: 'proposed', title: 'Another studio’s' }],
  });
  const theirs = await agency(member('owner'), 'POST', `/agency/organizations/${ORG_A}/rollout/${OP_B}/decide`, { decision: 'approve' });
  const opB = db.tables.presence_org_operations.find((o) => o.id === OP_B);
  ok('another organization\'s rollout, named under our own organization: not found, and it stays as it was', theirs.status === 404 && opB.status === 'proposed', `${theirs.status} ${opB.status}`);
  const abandon = await agency(member('owner'), 'POST', `/agency/organizations/${ORG_A}/rollout/${OP_B}/decide`, { decision: 'abandon' });
  ok('…nor can it be dropped that way', abandon.status === 404 && db.tables.presence_org_operations.find((o) => o.id === OP_B).status === 'proposed');
  const ours = await agency(member('owner'), 'POST', `/agency/organizations/${ORG_A}/rollout/${OP_A}/decide`, { decision: 'approve' });
  ok('our own organization\'s rollout is still decided', ours.status === 200 && db.tables.presence_org_operations.find((o) => o.id === OP_A).status === 'approved', JSON.stringify(ours.json));
}

// ═══ 2. L01 #8: a Read only seat looks at Do next; it doesn't decide it ═══
{
  db.reset({
    presence_agency_clients: [{ site_id: SITE_A, agency_id: AGENCY, status: 'active' }],
    presence_sites: [{ id: SITE_A, client_id: uuid('c', 1), status: 'live', edition: 'presence' }],
    presence_sales_templates: [],
  });
  const ro = await agency(member('readonly'), 'POST', `/agency/sites/${SITE_A}/do-next/decide`, { key: 'step:publish', decision: 'done', title: 'Publish' });
  ok('a Read only seat can\'t mark a Do next step done, and nothing is kept', ro.status === 403 && !db.tables.presence_sales_templates.length, `${ro.status} ${JSON.stringify(ro.json)}`);
  const look = await agency(member('readonly'), 'GET', `/agency/sites/${SITE_A}/do-next`);
  ok('…it can still read the list', look.status !== 403, String(look.status));
  const designer = await agency(member('designer'), 'POST', `/agency/sites/${SITE_A}/do-next/decide`, { key: 'step:publish', decision: 'done', title: 'Publish' });
  ok('a seat that works on clients still can', designer.status !== 403, `${designer.status} ${JSON.stringify(designer.json)}`);
}

// ═══ 3. 05 #5: inside a client, the studio reads the portal; the client answers it ═══
{
  const queue = []; let wake = null;
  Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
  Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
  await import('../../supabase/functions/presence/index.ts');
  const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');
  const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => resolve(await r) }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
  const call = async (jwt, method, route, body, scope) => {
    forgetWhoAsks();
    const r = await send(new Request(`http://stub.local/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt, ...(scope ? { 'x-dds-scope-site': scope } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: r.status, json };
  };
  const site = (id, client) => ({ id, client_id: client, status: 'live', last_published_at: '2026-11-01T00:00:00Z', template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' });
  db.reset({
    presence_sites: [site(CLIENT_SITE, 'client-a'), site(STUDIO_SITE, 'client-s')],
    presence_entitlements: ['client-a', 'client-s'].map((c) => ({ client_id: c, product: 'presence', plan: 'presence', status: 'active' })),
    clients: [{ id: 'client-a', email: 'owner@bakery.example', tenant_id: 'tenant-1', name: 'Bakery' }, { id: 'client-s', email: 'designer@studio.example', tenant_id: 'tenant-1', name: 'Studio' }],
    presence_agencies: [{ id: AGENCY, name: 'Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }],
    presence_agency_members: [{ id: uuid('6'), agency_id: AGENCY, email: 'designer@studio.example', user_id: STUDIO_USER, role: 'owner', status: 'active' }],
    presence_agency_clients: [{ site_id: CLIENT_SITE, agency_id: AGENCY, status: 'active', client_runs_site: false }],
    presence_approvals: [],
  });
  const appr = uuid('7');
  const asStudio = await call('jwt-studio', 'POST', `/client/approvals/${appr}/decide`, { decision: 'approve' }, CLIENT_SITE);
  ok('the studio inside its client can\'t approve as the client', asStudio.status === 403 && asStudio.json?.error === 'client_only', `${asStudio.status} ${JSON.stringify(asStudio.json)}`);
  const msg = await call('jwt-studio', 'POST', `/client/projects/${uuid('8')}/messages`, { body: 'Looks good!' }, CLIENT_SITE);
  ok('…nor write a message as them', msg.status === 403 && msg.json?.error === 'client_only');
  ok('…and nothing was written for either', !db.log.some((l) => l.method !== 'GET' && /presence_(approvals|project_messages)/.test(l.url)));
  const read = await call('jwt-studio', 'GET', '/client/projects', undefined, CLIENT_SITE);
  ok('it can still read the client\'s portal', read.json?.error !== 'client_only', `${read.status} ${JSON.stringify(read.json)}`);
  const own = await call('jwt-client', 'POST', `/client/approvals/${appr}/decide`, { decision: 'approve' });
  ok('the client\'s own answer still reaches its route', own.json?.error !== 'client_only', `${own.status} ${JSON.stringify(own.json)}`);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ STUDIO WALLS (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
