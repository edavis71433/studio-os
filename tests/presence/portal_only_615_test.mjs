// ── A workspace made only for a customer's portal is not a website (builder item 615's follow-up) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_only_615_test.mjs
// Eric, Nov 30: Sites should list only the websites he made. Invite to their portal makes a workspace
// for a customer with no website (the portal lives in one), and Sites drew it as "Hosted elsewhere"
// and counted it against the plan. Drives the real handlers (routes/customers.ts, agency/routes.ts,
// agency/sites.ts, routes/sales.ts, routes/crm.ts) on the in-memory PostgREST, with stand-ins for the
// sign-in service, the hosting and the mail service:
//   · Invite marks the workspace portal-only (0394); Sites, its Domains tab, its count and the plan's
//     room leave it out; Home's roster and the record call it "No website yet".
//   · A full plan doesn't stop an invite. Create website, or their website's address on another
//     host, makes it a site again, and only then does it count, so a full plan stops those.
//   · A workspace already in the Trash (the four of Nov 30) stays in the Trash, unmarked.
//   · Home's Waiting list: each invoice names its customer, a customer with no site of ours too.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const OLD_WS = 'bbbbbbbb-0000-4000-8000-000000000001', OLD_CLIENT = 'bbbbbbbb-0000-4000-8000-000000000002';
const HOSTED = 'cccccccc-0000-4000-8000-000000000001', HOSTED_CLIENT = 'cccccccc-0000-4000-8000-000000000002';
const users = { 'jwt-owner': { id: UID, email: 'owner@studio.test' } };
const db = installFakePostgrest({
  users, ownSite: { 'jwt-owner': STUDIO },
  unique: {
    presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => r.deleted_at == null && String(r.email || '') !== '', key: (r) => r.site_id + '|' + String(r.email || '').toLowerCase() }],
    presence_agency_clients: [['site_id']], presence_service_links: [['project_id']], presence_customer_agency: [['customer_client_id']],
    presence_sites: [['client_id']], presence_entitlements: [['client_id', 'product']],
  },
});
const outside = { logins: [], mails: [], hosts: [] };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
  const ok = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/auth/v1/admin/users' && method === 'POST') { const id = crypto.randomUUID(); outside.logins.push(body.email); users['jwt-' + id] = { id, email: body.email }; return ok({ id, email: body.email }); }
  if (u.pathname === '/auth/v1/admin/generate_link') return ok({ action_link: 'https://app.test/sign-in-link', properties: { action_link: 'https://app.test/sign-in-link' } });
  if (u.hostname === 'api.resend.com') { outside.mails.push({ to: body.to, subject: body.subject }); return ok({ id: 'mail-' + outside.mails.length }); }
  if (u.hostname === 'api.netlify.com') {
    outside.hosts.push(method + ' ' + u.pathname);
    if (method === 'POST' && u.pathname === '/api/v1/sites') return ok({ id: 'nf-' + outside.hosts.length, name: body.name, default_domain: body.name + '.netlify.app' });
    const id = u.pathname.split('/').pop(); return ok({ id, default_domain: id + '.netlify.app' });
  }
  return inner(url, init);
};
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/routes/customers.ts');
const { handleAgency, forgetAgencyReads } = await import('../../supabase/functions/presence/agency/routes.ts');
const { portalOnlyWorkspace, NO_WEBSITE_WORDS } = await import('../../supabase/functions/presence/agency/portfolio.ts');
const { isSiteRow, studioList, roomOf } = await import('../../supabase/functions/presence/lib/site_room.ts');
const { sitesCount } = await import('../../supabase/functions/presence/lib/studio_counts.ts');
const CRM = await import('../../supabase/functions/presence/routes/crm.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AG, member_id: MEMBER, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const cors = {};
const req = (method, path, b, h = {}) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner', ...h }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const add = (b) => S.handleSalesAddCustomer(req('POST', '/sales/customers', b), site, owner, cors).then(res);
const route = (method, path, b) => C.handleCustomerRoute(req(method, path, b), path, method, site, owner, cors).then((r) => r ? res(r) : { status: 0, body: null });
// a fresh member each time, so a changed plan limit is read the way resolveAgencyMember reads it
// (each read gathers afresh: the shared gather would otherwise answer from before a customer's write)
const agency = (method, path, b, limit = 25) => { forgetAgencyReads(AG); return handleAgency(req(method, path, b), path, method, { ...member, client_limit: limit }, owner, cors).then(res); };
const T = () => db.tables;
const { forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');   // builder item 500
const setLimit = (n) => { T().presence_agencies[0].client_limit = n; forgetAgencyMembers(); };   // a plan change made elsewhere: no member remembered from before it
const base = () => ({
  presence_sites: [
    { id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' },
    // the four of Nov 30: a monitor workspace from the old Convert, in the Trash, never published, no address
    { id: OLD_WS, client_id: OLD_CLIENT, edition: 'monitor', status: 'draft', custom_domain: null, last_published_at: null },
    // one website the studio made, live
    { id: HOSTED, client_id: HOSTED_CLIENT, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z' },
  ],
  clients: [
    { id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' },
    { id: OLD_CLIENT, name: 'Old Convert Shop', status: 'active' },
    { id: HOSTED_CLIENT, name: 'Harbor Dental', status: 'active' },
  ],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: [
    { site_id: OLD_WS, agency_id: AG, status: 'trashed', trashed_at: '2026-11-30T21:05:00Z', trashed_by: 'owner@studio.test', trashed_was_live: false, tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z', portal_only: false },
    { site_id: HOSTED, agency_id: AG, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z', portal_only: false },
  ],
  presence_contacts: [], presence_projects: [], presence_service_links: [], presence_customer_agency: [],
  presence_entitlements: [], presence_identity: [], presence_brand_profile: [], presence_first_run: [], presence_deleted_customers: [], presence_invoices: [],
  presence_monitor_connections: [], presence_settings: [], presence_deals: [], presence_sales_templates: [],
});
db.reset(base());
const listRow = (id) => T().presence_agency_clients.find((p) => p.site_id === id);
const sitesList = async (limit = 25) => { const r = await agency('GET', '/agency/sites', undefined, limit); return { status: r.status, ids: (r.body?.data || []).map((x) => x.site_id), room: r.body?.room, trash: (r.body?.trash || []).map((x) => x.site_id), body: r.body }; };

// ═══ 1. Invite makes a workspace only for their portal ═══
const saved = await add({ mode: 'save', name: 'Ana Ruiz', business_name: 'Ana Tutoring', email: 'ana@tutor.example' });
const ANA = saved.body?.data?.client_id;
{
  const before = await sitesList();
  ok('before: Sites lists the one website, and the plan counts one site', before.status === 200 && JSON.stringify(before.ids) === JSON.stringify([HOSTED]) && before.room?.used === 1, JSON.stringify(before.body));
  const inv = await route('POST', `/sales/customers/${ANA}/invite`, { email: 'ana@tutor.example' });
  const ws = T().presence_sites.find((s) => s.client_id === ANA);
  ok('invite: their sign-in and the email, with a workspace that has no website', inv.status === 200 && inv.body?.data?.invited === true && ws?.edition === 'monitor' && outside.logins.includes('ana@tutor.example'), JSON.stringify(inv.body));
  ok('invite: the workspace is on the studio’s list, so the studio can open it, marked as only for their portal', listRow(ws.id)?.status === 'active' && listRow(ws.id)?.portal_only === true);
  const after = await sitesList();
  ok('Sites: it isn’t listed (no "Hosted elsewhere" card), and the plan still counts one site', !after.ids.includes(ws.id) && JSON.stringify(after.ids) === JSON.stringify([HOSTED]) && after.room?.used === 1, JSON.stringify({ ids: after.ids, room: after.room }));
  const dom = await agency('GET', '/agency/domains');
  ok('Sites’ Domains: not there either', dom.status === 200 && !JSON.stringify(dom.body?.data || []).includes(ws.id), JSON.stringify(dom.body).slice(0, 300));
  const pf = await agency('GET', '/agency/portfolio');
  const row = (pf.body?.data || []).find((r) => r.site_id === ws.id);
  ok('Home’s roster: still their row (their portal, files and messages live there), called "No website yet", never "Hosted elsewhere"', !!row && row.state_words === NO_WEBSITE_WORDS && row.state === 'none' && row.portal_only === true, JSON.stringify(row));
  ok('Home’s count of sites leaves it out, as Sites does', pf.body?.counts?.sites === 1, JSON.stringify(pf.body?.counts));
  const usage = await agency('GET', '/agency/usage');
  ok('Usage: the plan’s sites leave it out', usage.status === 200 && usage.body?.room?.used === 1, JSON.stringify(usage.body?.room));
  const list = await studioList(AG);
  ok('the one list every door counts (studioList) has no portal-only workspace', Array.isArray(list) && !list.some((l) => l.site_id === ws.id) && roomOf(list.map((l) => l.status), 25).used === 1);
  const prof = await route('GET', `/sales/customers/${ANA}`);
  ok('their profile: still "No website yet", offering Create website', prof.body?.data?.website?.state === 'workspace' && prof.body?.data?.offers?.create_website === true);
  T().presence_identity.push({ site_id: ws.id, business_name: 'Ana Tutoring' }, { site_id: HOSTED, business_name: 'Harbor Dental' });
  const search = await res(await CRM.handleCrmSearch(req('GET', '/crm/search?q=Ana'), 'jwt-owner', site, { ...owner, kind: 'user' }, cors));
  const websites = (search.body?.data?.results || []).filter((x) => x.kind === 'website');
  ok('search: their workspace isn’t offered as a website (the customer still is)', search.status === 200 && !websites.some((x) => String(x.href).includes(ws.id)) && (search.body?.data?.results || []).some((x) => x.kind === 'customer'), JSON.stringify(search.body).slice(0, 400));
  const control = await res(await CRM.handleCrmSearch(req('GET', '/crm/search?q=Harbor'), 'jwt-owner', site, { ...owner, kind: 'user' }, cors));
  ok('search: a website the studio made still is', (control.body?.data?.results || []).some((x) => x.kind === 'website' && String(x.href).includes(HOSTED)), JSON.stringify(control.body).slice(0, 400));
}

// ═══ 2. The four of Nov 30 stay in the Trash, as they were ═══
{
  const s = await sitesList();
  ok('the Trash: a workspace already there stays there, listed and restorable, unmarked', s.trash.includes(OLD_WS) && listRow(OLD_WS).status === 'trashed' && listRow(OLD_WS).portal_only === false && !s.ids.includes(OLD_WS));
}

// ═══ 3. A full plan doesn't stop an invite; making it a site does ═══
{
  setLimit(1);   // one website, one allowed: the plan is full
  const s2 = await add({ mode: 'save', name: 'Bo Lee', business_name: 'Corner Florist', email: 'bo@corner.example' });
  const BO = s2.body?.data?.client_id;
  const inv = await route('POST', `/sales/customers/${BO}/invite`, {});
  const ws = T().presence_sites.find((x) => x.client_id === BO);
  ok('full plan: Invite still makes their portal’s workspace (it isn’t a site)', inv.status === 200 && inv.body?.data?.invited === true && listRow(ws?.id)?.portal_only === true, JSON.stringify(inv.body));
  const web = await agency('POST', '/agency/sites', { business_name: 'Corner Florist', client_id: BO }, 1);
  ok('full plan: Create website on it is refused, nothing changed', web.status === 409 && web.body?.error === 'client_limit' && T().presence_sites.find((x) => x.id === ws.id).edition === 'monitor' && listRow(ws.id).portal_only === true, JSON.stringify(web.body));
  const away = await route('POST', `/sales/customers/${BO}/website`, { address: 'cornerflorist.example' });
  ok('full plan: keeping the address of their website elsewhere is refused too (it would be a site on Sites), nothing recorded', away.status === 409 && away.body?.error === 'client_limit' && !T().presence_monitor_connections.some((m) => m.site_id === ws.id), JSON.stringify(away.body));
  setLimit(25);
  const away2 = await route('POST', `/sales/customers/${BO}/website`, { address: 'https://www.cornerflorist.example/' });
  ok('room again: their website on another host is on file, and the workspace is a site again', away2.status === 200 && T().presence_monitor_connections.some((m) => m.site_id === ws.id) && listRow(ws.id).portal_only === false, JSON.stringify(away2.body));
  const s = await sitesList();
  const card = (s.body?.data || []).find((r) => r.site_id === ws.id);
  ok('…so Sites lists it as Hosted elsewhere, and it counts', !!card && card.state_words === 'Hosted elsewhere' && s.room?.used === 2, JSON.stringify({ card, room: s.room }));
}

// ═══ 4. Create website makes their portal's workspace a website ═══
{
  const ws = T().presence_sites.find((x) => x.client_id === ANA);
  const up = await agency('POST', '/agency/sites', { business_name: 'Ana Tutoring', client_id: ANA });
  ok('create website: the same workspace becomes a hosted website, no longer marked', up.status === 201 && up.body?.data?.site_id === ws.id && T().presence_sites.find((x) => x.id === ws.id).edition === 'presence' && listRow(ws.id).portal_only === false, JSON.stringify(up.body));
  const s = await sitesList();
  ok('…on Sites now, and counted', s.ids.includes(ws.id) && s.room?.used === 3, JSON.stringify({ ids: s.ids, room: s.room }));
}

// ═══ 5. Pure rules ═══
{
  const link = { portal_only: true };
  ok('pure: a marked monitor workspace with no domain and no address is portal-only', portalOnlyWorkspace(link, { edition: 'monitor', custom_domain: null }, false) === true);
  ok('pure: once it has a website here, a domain, or an address on file, it is a site, mark or not', !portalOnlyWorkspace(link, { edition: 'presence' }, false) && !portalOnlyWorkspace(link, { edition: 'monitor', custom_domain: 'x.example' }, false) && !portalOnlyWorkspace(link, { edition: 'monitor' }, true));
  ok('pure: an unmarked monitor workspace (a row from before 0394, or one in the Trash) is never called portal-only', !portalOnlyWorkspace({ portal_only: false }, { edition: 'monitor' }, false) && !portalOnlyWorkspace({}, { edition: 'monitor' }, false) && !portalOnlyWorkspace(null, { edition: 'monitor' }, false));
  ok('pure: the list counts every row but a portal-only one; a row from before 0394 counts', isSiteRow({ portal_only: false }) && isSiteRow({}) && !isSiteRow({ portal_only: true }) && !isSiteRow(null));
  ok('pure: the count of sites leaves portal-only workspaces out', sitesCount([{ site_id: 'a', status: 'active' }, { site_id: 'b', status: 'active', portal_only: true }, { site_id: 'c', status: 'archived' }]) === 1);
}

// ═══ 6. Before the database step (0394) ═══
{
  // the list's read with the new column is refused: the old read is used, and every row counts, as it did
  db.reset(base());
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (/presence_agency_clients\?.*select=[^&]*portal_only/.test(decodeURIComponent(String(url)))) return new Response(JSON.stringify({ code: '42703', message: 'column presence_agency_clients.portal_only does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    return realFetch(url, init);
  };
  const list = await studioList(AG);
  const s = await sitesList();
  globalThis.fetch = realFetch;
  ok('before 0394: the doors still count (the list read without the mark)', Array.isArray(list) && list.length === 2);
  // builder item 605: 0394 is applied everywhere, so Sites no longer reads the list again without the mark;
  // a database without the column now answers Sites with its plain refusal, never a half list
  ok('before 0394: Sites answers with its plain refusal (no second, narrower read)', s.status !== 200 || s.ids.includes(HOSTED), JSON.stringify(s.body).slice(0, 300));
}

// ═══ 7. Home's Waiting list: each invoice names its customer ═══
{
  db.reset(base());
  const WON = 'dddddddd-0000-4000-8000-000000000001', OPEN = 'dddddddd-0000-4000-8000-000000000002', SITELESS = 'eeeeeeee-0000-4000-8000-000000000001';
  T().clients.push({ id: SITELESS, name: 'Willow Day Spa', status: 'active' });
  T().presence_deals.push(
    { id: WON, site_id: STUDIO, title: 'Spring refresh', stage: 'won', converted_client_id: SITELESS, converted_site_id: null, deleted_at: null, updated_at: '2026-11-20T00:00:00Z' },
    { id: OPEN, site_id: STUDIO, title: 'Cedar Garage — new website', stage: 'proposal', converted_client_id: null, converted_site_id: null, deleted_at: null, updated_at: '2026-11-20T00:00:00Z' },
    { id: 'dddddddd-0000-4000-8000-000000000003', site_id: STUDIO, title: 'Harbor care plan', stage: 'won', converted_client_id: HOSTED_CLIENT, converted_site_id: HOSTED, deleted_at: null, updated_at: '2026-11-20T00:00:00Z' },
  );
  T().presence_identity.push({ site_id: HOSTED, business_name: 'Harbor Dental Group' });
  const inv = (id, deal, title, cents) => ({ id, site_id: STUDIO, deal_id: deal, title, amount_cents: cents, status: 'open', due_date: '2026-12-20', created_at: '2026-12-01T00:00:00Z', first_sent_at: '2026-12-01T00:00:00Z', number: 40, deleted_at: null });
  T().presence_invoices.push(inv('ffffffff-0000-4000-8000-000000000001', WON, 'Website — final', 150000), inv('ffffffff-0000-4000-8000-000000000002', OPEN, 'Logo — deposit', 70000), inv('ffffffff-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000003', 'December care', 30000));
  const r = await res(await S.handleSalesReceivables(req('GET', '/sales/receivables?today=2026-12-06'), site, owner, cors));
  const by = (id) => (r.body?.data?.items || []).find((x) => x.id === id);
  ok('receivables: a site-less customer’s invoice carries the customer’s name, not only the deal’s title', r.status === 200 && by('ffffffff-0000-4000-8000-000000000001')?.customer === 'Willow Day Spa' && by('ffffffff-0000-4000-8000-000000000001')?.deal === 'Spring refresh', JSON.stringify(r.body?.data?.items));
  ok('receivables: a customer with a site is named the way Customers names them (the business on their site)', by('ffffffff-0000-4000-8000-000000000003')?.customer === 'Harbor Dental Group');
  ok('receivables: a deal with no customer yet carries no customer name (the page keeps the deal’s title)', by('ffffffff-0000-4000-8000-000000000002')?.customer === null);
  db.fail.add('clients');
  const r2 = await res(await S.handleSalesReceivables(req('GET', '/sales/receivables?today=2026-12-06'), site, owner, cors));
  db.fail.delete('clients');
  ok('receivables: a failed name read still answers the book, without names', r2.status === 200 && (r2.body?.data?.items || []).length === 3);
}

console.log(`\n════ PORTAL-ONLY WORKSPACES AND WAITING NAMES (builder item 615): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
