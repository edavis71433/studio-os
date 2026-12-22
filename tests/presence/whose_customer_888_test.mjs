// ── Builder 888: whose customer somebody is, when it can't be read ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/whose_customer_888_test.mjs
// linksForCustomer read a failed answer as "no links". For that moment a client's portal looked empty, and Link, Invite or
// Add a customer for somebody already linked made them a second, empty project. "Are they yours?" took a failed read as no,
// and asked your own customer for permission. Now the step stops with "try again", with nothing half made behind it.
Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), MYCLIENT = id('a', 2), AG = id('8', 1), MEM = id('8', 2), UID = id('9', 1), CUID = id('9', 2), ELSE = id('a', 3);
const ROSA = id('c', 1), WS = id('b', 1), PROJ = id('5', 1), LONE = id('c', 2), LONEWS = id('b', 2), DEAL = id('e', 1), RQ = id('d', 9);
const users = { 'jwt-o': { id: UID, email: 'owner@studio.test' }, 'jwt-c': { id: CUID, email: 'rosa@example.com' } };
const db = installFakePostgrest({ users, ownSite: { 'jwt-o': STUDIO }, unique: { presence_customer_agency: [['customer_client_id']], presence_service_links: [['project_id']], presence_agency_clients: [['site_id']], presence_sites: [['client_id']] } });
const mails = [], logins = [], inner = globalThis.fetch;
let blip = null;   // the next n reads of one table fail; writes still work, as in a real blip
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  const ans = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (blip && blip.n > 0 && method === 'GET' && u.pathname.endsWith('/rest/v1/' + blip.table)) { if (blip.after > 0) blip.after--; else { blip.n--; return ans({ message: 'upstream timed out' }, 503); } }
  if (u.pathname === '/auth/v1/admin/users' && method === 'POST') { const b = JSON.parse(init.body), k = crypto.randomUUID(); logins.push(b.email); users['jwt-' + k] = { id: k, email: b.email }; return ans({ id: k, email: b.email }); }
  if (u.pathname === '/auth/v1/admin/generate_link') return ans({ action_link: 'https://app.example/in', properties: { action_link: 'https://app.example/in' } });
  if (u.hostname === 'api.resend.com') { mails.push(JSON.parse(init.body).to); return ans({ id: 'm' }); }
  if (u.hostname === 'api.netlify.com') return ans({ id: 'nf-1', name: 'x', default_domain: 'x.netlify.app' });
  return inner(input, init);
};
const P = '../../supabase/functions/presence';
const { isReadFailed } = await import(`${P}/lib/db.ts`);
const [S, D, CP, ASK, CR, CRM, END] = await Promise.all(['sales', 'client_delivery', 'client_pages', 'portal_ask', 'connect_requests', 'crm', 'customer_ending'].map((f) => import(`${P}/routes/${f}.ts`)));
const { handleAgency } = await import(`${P}/agency/routes.ts`);
const { portalOffFor, forgetPortalOff } = await import(`${P}/lib/portal_settings.ts`);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const site = { id: STUDIO, client_id: MYCLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const member = { agency_id: AG, member_id: MEM, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const mine = { id: WS, client_id: ROSA, edition: 'presence', status: 'live' }, client = { kind: 'client', userId: CUID, email: 'rosa@example.com', jwt: 'jwt-c', requestId: 't' };
const rq = (path, method = 'GET', b, jwt = 'jwt-o') => new Request('https://fn.test/functions/v1/presence' + path, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, body: b ? JSON.stringify(b) : undefined });
// index.ts answers a ReadFailed nobody caught with 502 read_failed, "try again"
const run = async (fn) => { try { const r = await fn(); return { status: r.status, ...(await r.json().catch(() => ({}))) }; } catch (e) { if (isReadFailed(e)) return { status: 502, error: 'read_failed', stopped: true }; throw e; } };
const link = (n, c, ws, p) => ({ id: id('6', n), agency_site_id: STUDIO, project_id: p, customer_client_id: c, customer_site_id: ws, status: 'active', created_at: '2026-11-01T00:00:00Z' });
const seed = (over = {}) => { blip = null; mails.length = 0; logins.length = 0; forgetPortalOff(); db.fail.clear(); db.reset({
  presence_sites: [{ ...site }, { ...mine }, { id: LONEWS, client_id: LONE, edition: 'presence', status: 'draft' }],
  clients: [{ id: MYCLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }, { id: ROSA, name: 'Oak Bakery', email: 'rosa@example.com', contact_email: 'rosa@example.com', contact_id: id('d', 7), status: 'active' }, { id: LONE, name: 'Pine Shop', email: null, contact_email: null, contact_id: null, status: 'active' }],
  contacts: [{ id: id('d', 7), auth_user_id: CUID, email: 'rosa@example.com' }],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: MEM, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: [{ agency_id: AG, site_id: WS, status: 'active', tags: [], owner_email: 'rosa@example.com' }, { agency_id: AG, site_id: LONEWS, status: 'active', tags: [], owner_email: null }],
  presence_service_links: [link(1, ROSA, WS, PROJ)], presence_customer_agency: [{ customer_client_id: ROSA, agency_site_id: STUDIO }],
  presence_projects: [{ id: PROJ, site_id: STUDIO, client_id: ROSA, name: 'Oak Bakery', status: 'active', client_visible: true, deleted_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_contacts: [{ id: id('d', 1), site_id: STUDIO, name: 'Rosa', email: 'rosa@example.com', phone: '', company: '', client_id: ROSA, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
  presence_deals: [], presence_deal_events: [], presence_entitlements: [], presence_identity: [], presence_connect_requests: [], presence_settings: [], presence_support_requests: [], presence_approvals: [], ...over }); };
const T = (t) => db.tables[t] || [];
const fails = (table, n = 1, after = 0) => { blip = { table, n, after }; };
const live = () => T('presence_projects').filter((p) => !p.deleted_at && p.client_id === ROSA).length;
const again = (r) => r.status === 502;

// ═══ the studio's side: never a second project, never a request to your own customer ═══
const add = (b) => run(() => S.handleSalesAddCustomer(rq('/sales/customers', 'POST', b), site, owner, {}));
for (const [what, b] of [['Save', { mode: 'save', name: 'Rosa', email: 'rosa@example.com' }], ['Connect', { mode: 'connect', name: 'Rosa', email: 'rosa@example.com' }], ['Set up', { mode: 'provision', name: 'Rosa', business_name: 'Oak Bakery', email: 'rosa@example.com', plan: 'presence' }]]) {
  seed(); fails('presence_service_links', 9); let r = await add(b);
  ok(`${what}: their link can’t be read: try again, and no second project`, again(r) && T('presence_projects').length === 1, { r, n: T('presence_projects').length });
  blip = null; r = await add(b);
  ok(`…pressed again it finds the project they have`, r.status < 300 && live() === 1 && T('presence_service_links').length === 1, r);
  seed({ presence_customer_agency: [] }); fails('presence_customer_agency', 1); fails('presence_service_links', 9); r = await add(b);
  ok(`${what}: "are they yours" can’t be read: your own customer isn’t asked for permission`, again(r) && !T('presence_connect_requests').length && !mails.length, { r, mails });
  seed(); fails('presence_customer_agency', 9); r = await add(b);
  ok(`…nor when it’s the studio they belong to that can’t be read`, (again(r) || r.status < 300) && !T('presence_connect_requests').length && !mails.some((m) => String(m).includes('request')) && live() === 1, r);
}
seed(); fails('presence_service_links', 9);
let r = await add({ mode: 'provision', name: 'New Person', business_name: 'Fern Cafe', email: 'fern@example.com', plan: 'presence' });
ok('a brand new customer has no links to read, so a bad moment doesn’t leave them half set up', r.status < 300 && T('presence_service_links').length === 2, r);

seed(); fails('presence_service_links', 9); r = await add({ mode: 'save', name: 'New Person', email: 'fern@example.com' });
ok('…nor is one who is only saved taken back for links they can’t have', r.status < 300 && r.data?.created !== false && T('presence_service_links').length === 2, r);

const ag = (path, b) => run(() => handleAgency(rq(path, 'POST', b), path, 'POST', member, owner, {}));
seed(); fails('presence_service_links', 9); r = await ag(`/agency/portal/sites/${WS}/link`, {});
ok('Link: try again, and no second project', again(r) && live() === 1, r);

seed({ presence_service_links: [link(1, LONE, LONEWS, PROJ)], presence_customer_agency: [{ customer_client_id: LONE, agency_site_id: STUDIO }] });
fails('presence_service_links', 9); r = await ag(`/agency/sites/${LONEWS}/invite`, { email: 'pine@example.com', name: 'Pine' });
ok('Invite the owner: it stops before a sign-in is made or anybody is emailed, so it can be pressed again', again(r) && !logins.length && !mails.length && T('presence_projects').length === 1, { r, logins, mails });
ok('…and says so in plain words', /again/i.test(r.message || '') && !/read their links|\(\d+\)/.test(r.message || ''), r);
blip = null; r = await ag(`/agency/sites/${LONEWS}/invite`, { email: 'pine@example.com', name: 'Pine' });
ok('…and the second press invites them, on the project they have', r.status === 200 && T('presence_projects').length === 1 && logins.length === 1, r);

const ask = { id: RQ, studio_site_id: STUDIO, agency_id: AG, email: 'rosa@example.com', name: 'Oak Bakery', status: 'pending', created_at: '2026-12-20T00:00:00Z' };
const accept = () => run(() => CR.handleStudioRequests(rq(`/portal/studio-requests/${RQ}/accept`, 'POST', {}, 'jwt-c'), `/portal/studio-requests/${RQ}/accept`, mine, client, {}));
seed({ presence_connect_requests: [{ ...ask }], presence_agency_clients: [] }); fails('presence_service_links', 9); r = await accept();
ok('Accept a studio’s request: it stops with nothing changed, their website not handed over', again(r) && T('presence_connect_requests')[0].status === 'pending' && !T('presence_agency_clients').length && live() === 1, { r, c: T('presence_agency_clients') });
blip = null; r = await accept();
ok('…and pressed again it’s accepted', r.status === 200 && T('presence_connect_requests')[0].status === 'accepted' && live() === 1, r);

const won = { id: DEAL, site_id: STUDIO, title: 'Second job', stage: 'won', contact_id: id('d', 1), converted_client_id: null, converted_site_id: null, converted_at: null, created_project_id: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', expected_value_cents: 0 };
const convert = () => run(() => S.handleSalesConvert(rq(`/sales/deals/${DEAL}/convert`, 'POST', {}), site, owner, DEAL, {}));
seed({ presence_deals: [{ ...won }], presence_customer_agency: [] }); fails('presence_service_links', 9); r = await convert();
ok('Start building: no second customer is made for them, and the deal isn’t left "already being converted"', again(r) && T('clients').length === 3 && T('presence_deals')[0].converted_at === null, { r, n: T('clients').length, at: T('presence_deals')[0].converted_at });

// ═══ the client's side: never an empty portal ═══
const reads = {
  Projects: () => D.handleClientProjects(rq('/client/projects'), mine, client, {}),
  Messages: () => D.handleClientSupport(rq('/client/support'), mine, client, {}),
  Notifications: () => D.handleClientNotifications(rq('/client/notifications'), mine, client, {}),
  Services: () => D.handleClientServices(rq('/client/services'), mine, client, {}),
  'Book a call': () => D.handleClientBook(rq('/client/book'), mine, client, {}),
  'their studio’s pages': () => CP.handleClientPortalPages(mine, {}),
  'Ask a question': () => ASK.handleClientAsk(rq('/client/ask', 'POST', { question: 'When is it ready?' }), mine, client, {}),
  'one project': () => D.handleClientProject(rq(`/client/projects/${PROJ}`), mine, client, PROJ, {}),
};
for (const [what, go] of Object.entries(reads)) { seed(); fails('presence_service_links', 9); r = await run(go); ok(`${what}: try again, never "nothing here" or "not found"`, again(r), r); }
seed(); fails('presence_service_links', 1);
let said; try { said = await portalOffFor(mine); } catch (e) { said = isReadFailed(e) ? 'stopped' : e; }
ok('a part the studio turned off isn’t shown because the studio couldn’t be read, nor remembered that way', said === 'stopped' && Array.isArray(await portalOffFor(mine)), said);

// Sent on to the studio: the links read again after the question is marked sent, and that read fails the once
const QA = id('4', 9);
seed({ presence_portal_asks: [{ id: QA, client_site_id: WS, studio_site_id: STUDIO, asked_by: CUID, question: 'When does the next phase start?', answer: '', outcome: 'unknown', sent_at: null, sent_request_id: null }] }); fails('presence_service_links', 1, 1);
const sendOn = () => run(() => ASK.handleClientAskSend(rq(`/client/ask/${QA}/send`, 'POST', {}), mine, client, QA, {}));
r = await sendOn();
ok('a question that didn’t go is never marked sent: it says so', again(r) && r.error === 'send_failed' && T('presence_portal_asks')[0].sent_at === null && !T('presence_support_requests').length, [r, T('presence_portal_asks')]);
r = await sendOn();
ok('…and the next press sends it to the studio, once', r.status === 200 && !r.data?.already && T('presence_support_requests').length === 1 && !!T('presence_portal_asks')[0].sent_at, [r, T('presence_support_requests').length]);

// ═══ the studio's record of them ═══
const ending = () => run(() => END.handleCustomerEnding(rq(`/sales/customers/${ROSA}/ending`), `/sales/customers/${ROSA}/ending`, 'GET', site, owner, {}));
seed({ presence_customer_endings: [] }); fails('presence_service_links', 9); r = await ending();
ok('End our work together: try again, never "isn’t one of yours"', again(r), r);
blip = null; r = await ending();
ok('…and it opens once it can be read', r.status === 200, r);
seed(); fails('presence_service_links', 9, 0);
r = await run(() => CRM.handleCrmActivity(rq(`/crm/activity?client_id=${ROSA}`), 'jwt-o', site, owner, {}));
ok('the record’s conversation says it couldn’t load, not that nothing was said', again(r), r);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
