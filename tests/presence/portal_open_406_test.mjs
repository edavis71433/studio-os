// ── Builder item 406: the portal's Home in one read ──────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_open_406_test.mjs
// A known client's visit to Home asked the server 14 things (Dec 7 2026, one project). Now the
// context read brings the others beside it: GET /portal/context?with=… answers the context with
// `parts`, each what that read alone answers, under the address the page reads it at
// (routes/portal_open.ts). This drives:
//   1  the answer's shape, with stand-ins for the router and the context: only the names it
//      knows, each project's details once the list is in (eight at most), the caller's own
//      headers on every part, a part that fails answered as a failure without spoiling the rest
//   2  through the real router (index.ts, std's serve() handed a fake listener, against the
//      in-memory PostgREST): every part is exactly what its own call answers, for a client, a
//      reviewer and a part the studio turned off; no sign-in or database read is added; signed
//      out and a preview are answered as before, without parts
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const rid = (k, n) => `${k}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE_A = uuid('a'), SITE_B = uuid('b'), SITE_C = uuid('d');
const CLIENT_A = uuid('1'), CLIENT_B = uuid('2'), CUST = uuid('4');
const U = { a: uuid('7'), rev: uuid('9'), cust: rid('f', 2) };
const USERS = {
  'jwt-a': { id: U.a, email: 'owner@studio-a.example' },
  'jwt-rev': { id: U.rev, email: 'reviewer@client.example' },
  'jwt-cust': { id: U.cust, email: 'owner@customer.example' },
};
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-a': SITE_A, 'jwt-cust': SITE_C }, unique: { presence_service_links: [['project_id']] } });
Deno.env.delete('RESEND_API_KEY');
Deno.env.delete('OPS_ALERT_EMAIL');
let restore = pinClock('2026-11-22T18:00:00Z');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const PA = rid('a', 1), PA_HIDDEN = rid('a', 2), PB = rid('b', 1);
const T0 = '2026-10-01T00:00:00Z';
const site = (id, client_id) => ({ id, client_id, status: 'live', edition: 'presence', custom_domain: null, netlify_site_id: null, template_slug: 'restaurant-classic', template_version: '1.0.0', last_published_at: null });
const project = (id, site_id, name, extra = {}) => ({ id, site_id, client_id: null, deal_id: null, name, description: '', status: 'active', owner_user_id: null, client_visible: true, start_date: null, target_date: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
const world = (portalOff = null) => ({
  presence_sites: [site(SITE_A, CLIENT_A), site(SITE_B, CLIENT_B), site(SITE_C, CUST)],
  clients: [
    { id: CLIENT_A, name: 'Studio A', email: 'owner@studio-a.example', contact_email: null, tenant_id: 'tenant-1', deleted_at: null },
    { id: CLIENT_B, name: 'Studio B', email: 'owner@studio-b.example', contact_email: null, tenant_id: 'tenant-1', deleted_at: null },
    { id: CUST, name: 'Harbor Bakery', email: 'owner@customer.example', contact_email: null, tenant_id: 'tenant-1', deleted_at: null },
  ],
  presence_entitlements: [
    { client_id: CLIENT_A, product: 'presence', plan: 'presence', status: 'active' },
    { client_id: CUST, product: 'presence', plan: 'presence', status: 'active' },
  ],
  memberships: [], contacts: [],
  presence_site_members: [{ id: rid('5', 1), site_id: SITE_A, user_id: U.rev, email: 'reviewer@client.example', role: 'client_reviewer', status: 'active', created_at: T0 }],
  presence_projects: [
    project(PA, SITE_A, 'Harbor Bakery site', { client_id: CUST }),
    project(PA_HIDDEN, SITE_A, 'Internal tidy-up', { client_visible: false }),
    project(PB, SITE_B, 'Willow Spa site'),
  ],
  presence_tasks: [{ id: rid('d', 1), site_id: SITE_A, project_id: PA, milestone_id: null, title: 'Send the homepage draft', detail: '', status: 'todo', priority: 'normal', client_visible: true, client_action_required: true, assigned_to: null, due_date: null, sort_order: 0, source: 'manual', completed_at: null, created_at: T0, updated_at: T0, deleted_at: null }],
  presence_milestones: [], presence_project_events: [], presence_deliverables: [], presence_approvals: [],
  presence_customer_agency: [{ customer_client_id: CUST, agency_site_id: SITE_A }],
  presence_service_links: [
    { id: rid('6', 1), project_id: PA, agency_site_id: SITE_A, customer_client_id: CUST, customer_site_id: SITE_C, deal_id: null, status: 'active', created_at: T0 },
    { id: rid('6', 2), project_id: PA_HIDDEN, agency_site_id: SITE_A, customer_client_id: CUST, customer_site_id: SITE_C, deal_id: null, status: 'active', created_at: T0 },
  ],
  presence_sales_templates: portalOff ? [{ id: rid('7', 1), site_id: SITE_A, kind: 'proposal', name: '__portal_settings__', title: '', body: JSON.stringify({ off: portalOff }), deleted_at: null, created_at: T0, updated_at: T0 }] : [],
  presence_contracts: [], presence_invoices: [], presence_surveys: [], presence_project_messages: [],
});

const O = await import('../../supabase/functions/presence/routes/portal_open.ts');

try {
  // ═══ 1. the answer's shape ═══
  {
    const IDS = Array.from({ length: 10 }, (_, i) => rid('9', i + 1));
    const seen = [];
    const dispatch = async (r) => {
      const u = new URL(r.url);
      seen.push({ at: u.pathname + u.search, method: r.method, jwt: r.headers.get('x-dds-user-jwt'), region: r.headers.get('x-region') });
      if (u.pathname.endsWith('/client/projects')) return Response.json({ data: [...IDS, IDS[0], 'not-an-id', null].map((id) => ({ id })) });
      if (u.pathname.endsWith('/client/billing')) throw new Error('a part that throws');
      if (u.pathname.endsWith('/client/website-stats')) return Response.json({ error: 'hidden', message: 'Turned off.' }, { status: 403 });
      return Response.json({ data: u.pathname + u.search, unread_count: 2 });
    };
    const wanted = 'projects,feed,billing,stats,book,notifications,nonsense,support,each_project';
    const req = new Request(`https://fn.test/functions/v1/presence/portal/context?with=${wanted}`, { headers: { 'x-dds-user-jwt': 'jwt-x', 'x-region': 'us-west-1' } });
    const res = await O.handlePortalOpen(req, wanted, async () => Response.json({ data: { site_role: 'business_owner' } }), dispatch, { 'Access-Control-Allow-Origin': 'https://app.test' });
    const body = await res.json();
    const keys = Object.keys(body.parts || {}).sort();
    const want = ['/client/projects', '/portal/feed', '/client/billing', '/client/website-stats', '/client/book?open=1', '/client/notifications', ...IDS.slice(0, O.EACH_PROJECT_MAX).map((id) => `/client/projects/${id}`)].sort();
    ok('the context answers as it would, with the parts beside it, each under its own address', res.status === 200 && same(body.data, { site_role: 'business_owner' }) && same(keys, want), keys.join(' '));
    ok('a name it doesn\'t know is not run (nonsense, support): the page reads those on its own', !seen.some((s) => /nonsense|support/.test(s.at)));
    ok(`each project's details once the list is in: ${O.EACH_PROJECT_MAX} at most, each once, ids only`, keys.filter((k) => /^\/client\/projects\/./.test(k)).length === O.EACH_PROJECT_MAX && seen.filter((s) => s.at.startsWith('/functions/v1/presence/client/projects/')).length === O.EACH_PROJECT_MAX);
    ok('every part is a read at the function\'s own address, with the caller\'s own headers', seen.every((s) => s.method === 'GET' && s.at.startsWith('/functions/v1/presence/') && s.jwt === 'jwt-x' && s.region === 'us-west-1') && seen.some((s) => s.at === '/functions/v1/presence/client/book?open=1'));
    ok('a part keeps its whole answer, refusals too (the notifications\' unread count, a hidden part\'s 403)', same(body.parts['/client/notifications'], { status: 200, body: { data: '/functions/v1/presence/client/notifications', unread_count: 2 } }) && body.parts['/client/website-stats'].status === 403 && body.parts['/client/website-stats'].body.error === 'hidden');
    ok('a part that throws is a server_error part; the rest stand', body.parts['/client/billing'].status === 500 && body.parts['/client/billing'].body.error === 'server_error' && body.parts['/portal/feed'].status === 200);
    ok('kept by nobody: no-store, and the caller\'s CORS headers', res.headers.get('Cache-Control') === 'no-store' && res.headers.get('Access-Control-Allow-Origin') === 'https://app.test');
    const refused = await O.handlePortalOpen(req, 'feed', async () => Response.json({ error: 'unauthorized' }, { status: 401 }), dispatch, {});
    const rb = await refused.json();
    ok('no context, no parts: a refused context is answered as it is', refused.status === 401 && rb.error === 'unauthorized' && !('parts' in rb));
    seen.length = 0;
    const lone = await (await O.handlePortalOpen(req, 'each_project,feed', async () => Response.json({ data: {} }), dispatch, {})).json();
    ok('each_project without projects asks for no project', same(Object.keys(lone.parts), ['/portal/feed']) && seen.length === 1);
  }

  // ═══ 2. through the real router ═══
  const queue = []; let wake = null;
  Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
  Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
  await import('../../supabase/functions/presence/index.ts');
  const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
  const call = async (jwt, path, extra = {}) => {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (jwt) headers['x-dds-user-jwt'] = jwt;
    const res = await send(new Request(`http://stub.local/functions/v1/presence${path}`, { method: 'GET', headers }));
    const text = await res.text();
    let body = null; try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
  };
  const ALL = 'projects,feed,notifications,ask,stats,thumb,billing,documents,reports,pages,book,each_project';
  const alone = async (jwt, paths) => Object.fromEntries(await Promise.all(paths.map(async (p) => [p, await call(jwt, p)])));
  const reads = (log) => log.filter((c) => c.url.startsWith('/rest/v1/')).length;
  const signIns = (log) => log.filter((c) => c.url.startsWith('/auth/v1/user')).length;
  const PARTS = Object.values(O.HOME_PARTS);
  const asOwn = (a) => ({ status: a.status, body: a.body });

  // a client of studio A, with one project they can see
  db.reset(world());
  // two visits before: the first fills what a site's first visit fills once (its unfinished-sections
  // count, a write that forgets the remembered seats), the second finds the sign-in and the seat kept
  for (let i = 0; i < 2; i++) await alone('jwt-cust', ['/portal/context', ...PARTS, `/client/projects/${PA}`]);
  let from = db.log.length;
  const one = await call('jwt-cust', `/portal/context?with=${ALL}`);
  const oneLog = db.log.slice(from);
  from = db.log.length;
  const each = await alone('jwt-cust', ['/portal/context', ...PARTS, `/client/projects/${PA}`]);
  const eachLog = db.log.slice(from);
  const keys = Object.keys(one.body?.parts || {});
  ok('a client\'s one read: the context, with a part for each read Home makes and their one project\'s details', one.status === 200 && same(one.body.data, each['/portal/context'].body.data) && same(keys.sort(), [...PARTS, `/client/projects/${PA}`].sort()), `${one.status} ${keys.join(' ')}`);
  const differ = [...PARTS, `/client/projects/${PA}`].filter((p) => !same(one.body.parts[p], asOwn(each[p])));
  ok('every part is exactly what its own call answers (status and body)', differ.length === 0, differ.map((p) => `${p}: ${JSON.stringify(one.body.parts[p]).slice(0, 120)} vs ${JSON.stringify(asOwn(each[p])).slice(0, 120)}`).join(' | '));
  const statuses = Object.fromEntries(keys.map((k) => [k, one.body.parts[k].status]));
  console.log(`  parts: ${JSON.stringify(statuses)}`);
  ok('…and they answer: their projects (the one they can see, not the hidden one or another studio\'s) and its details', same((one.body.parts['/client/projects'].body?.data || []).map((p) => p.id), [PA]) && one.body.parts[`/client/projects/${PA}`].status === 200 && one.body.parts[`/client/projects/${PA}`].body?.data?.project?.id === PA && one.body.parts['/portal/feed'].status === 200);
  ok(`no read is added: ${reads(oneLog)} database reads for the one read against ${reads(eachLog)} for the ${PARTS.length + 2} calls`, reads(oneLog) <= reads(eachLog), `${reads(oneLog)} > ${reads(eachLog)}`);
  ok('…nor a sign-in check', signIns(oneLog) <= signIns(eachLog));
  ok('without ?with= the context answers as before, no parts', !('parts' in (each['/portal/context'].body || {})) && each['/portal/context'].status === 200);

  // a reviewer's seat: each part is refused or answered as on its own
  const rev = await call('jwt-rev', `/portal/context?with=${ALL}`);
  const revEach = await alone('jwt-rev', PARTS);
  const revDiffer = PARTS.filter((p) => !same(rev.body?.parts?.[p], asOwn(revEach[p])));
  ok('a reviewer: every part is what their own call answers (the client reads refused, the feed theirs)', rev.status === 200 && revDiffer.length === 0 && rev.body.parts['/client/projects'].status === 403 && rev.body.parts['/portal/feed'].status === 200, revDiffer.join(' ') || `${rev.status}`);

  // a part the studio turned off for its clients is refused in the one read as on its own
  restore(); restore = pinClock('2026-11-22T20:00:00Z');   // past the minute the portal settings are kept
  db.reset(world(['invoices', 'reports']));
  const hid = await call('jwt-cust', `/portal/context?with=${ALL}`);
  const hidEach = await alone('jwt-cust', ['/client/billing', '/client/reports', '/client/projects']);
  ok('a part the studio turned off (invoices, reports) is refused in its part, as on its own', ['/client/billing', '/client/reports'].every((p) => hid.body?.parts?.[p]?.status === 403 && hid.body.parts[p].body?.error === 'hidden' && same(hid.body.parts[p], asOwn(hidEach[p]))) && hid.body.parts['/client/projects'].status === 200, JSON.stringify(hid.body?.parts?.['/client/billing']));

  // signed out, and a preview without a studio's scope: answered as before, no part run
  from = db.log.length;
  const out = await call(null, `/portal/context?with=${ALL}`);
  ok('signed out: 401 as before, no parts, nothing read', out.status === 401 && !('parts' in (out.body || {})) && reads(db.log.slice(from)) === 0, `${out.status}`);
  const prev = await call('jwt-cust', `/portal/context?with=${ALL}`, { 'x-dds-preview': '1' });
  const prevPlain = await call('jwt-cust', '/portal/context', { 'x-dds-preview': '1' });
  ok('a preview is answered as before, with or without ?with=', prev.status === prevPlain.status && same(prev.body, prevPlain.body) && !('parts' in (prev.body || {})), `${prev.status} ${prevPlain.status}`);

  // ═══ 3. the "last opened" stamp forgets no one's seat; every other write to clients still does ═══
  const { svc } = await import('../../supabase/functions/presence/lib/db.ts');
  const { authEpoch } = await import('../../supabase/functions/_shared/auth.ts');
  const { stampPortalSeen } = await import('../../supabase/functions/presence/lib/portal_people.ts');
  const epochAfter = async (write) => { const e = authEpoch(); await write(); return authEpoch() - e; };
  const stamp = await epochAfter(() => stampPortalSeen(CUST));
  const stampOnly = await epochAfter(() => svc(`clients?id=eq.${CUST}`, { method: 'PATCH', body: JSON.stringify({ portal_seen_at: '2026-11-22T21:00:00.000Z' }) }));
  const withMore = await epochAfter(() => svc(`clients?id=eq.${CUST}`, { method: 'PATCH', body: JSON.stringify({ portal_seen_at: '2026-11-22T21:00:00.000Z', email: 'owner@customer.example' }) }));
  const other = await epochAfter(() => svc(`clients?id=eq.${CUST}`, { method: 'PATCH', body: JSON.stringify({ email: 'owner@customer.example' }) }));
  const added = await epochAfter(() => svc('clients', { method: 'POST', body: JSON.stringify({ name: 'New Customer', portal_seen_at: '2026-11-22T21:00:00.000Z' }) }));
  ok('the portal\'s "last opened" stamp forgets no remembered sign-in or seat (it went out on every visit to Home)', stamp === 0 && stampOnly === 0, `${stamp} ${stampOnly}`);
  ok('…any other write to clients still forgets them all: another column beside it, another column, a new row', withMore === 1 && other === 1 && added === 1, `${withMore} ${other} ${added}`);
} finally {
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PORTAL HOME IN ONE READ, ITEM 406: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
