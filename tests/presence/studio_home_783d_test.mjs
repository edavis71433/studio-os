// ── Builder 783d: teammates reach the studio's home by their role (Dec 19 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_home_783d_test.mjs
// A teammate's request in their studio opens the studio's home (its website and back office) with the seat
// their team role gives, derived from their team row on every request, never stored: Owner and Admin a
// Co-owner seat, Account manager a Staff seat. The owner of record keeps their owner path. Roles with no home
// seat (Content strategist, Designer, Developer for now; Support, Read only) get the studio-only frame. The
// client portal's 'none' keeps today's rule. Drives the real index.ts on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-19T18:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG_A = 'a7a7a7a7-0000-4000-8000-000000000001', AG_B = 'a7a7a7a7-0000-4000-8000-000000000002';
const HOME_A = '5a5a5a5a-0000-4000-8000-000000000001', HOME_B = '5b5b5b5b-0000-4000-8000-000000000002', BIZ_AM = 'b0b0b0b0-0000-4000-8000-000000000001', C_A = 'c1c1c1c1-0000-4000-8000-00000000000a';
const CL = { a: 'cc000000-0000-4000-8000-00000000000a', b: 'cc000000-0000-4000-8000-00000000000b', am: 'cc000000-0000-4000-8000-00000000000c', ca: 'cc000000-0000-4000-8000-00000000000d' };
const DEAL_A = 'de000000-0000-4000-8000-00000000000a', DEAL_B = 'de000000-0000-4000-8000-00000000000b';
const uid = (n) => `0e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const USERS = {
  'jwt-owner': { id: uid(1), email: 'owner@pine.example' }, 'jwt-admin': { id: uid(2), email: 'admin@pine.example' }, 'jwt-am': { id: uid(3), email: 'am@pine.example' },
  'jwt-des': { id: uid(4), email: 'des@pine.example' }, 'jwt-sup': { id: uid(5), email: 'sup@pine.example' }, 'jwt-oak': { id: uid(6), email: 'owner@oak.example' },
  'jwt-oakam': { id: uid(7), email: 'am@oak.example' }, 'jwt-staffer': { id: uid(8), email: 'help@platform.example' },
};
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': HOME_A, 'jwt-oak': HOME_B, 'jwt-am': BIZ_AM } });
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => { const u = new URL(String(url)); if (u.hostname === 'api.resend.com') return new Response(JSON.stringify({ id: 'm' }), { status: 200 }); return inner(url, init); };
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((res) => { if (queue.length) res(queue.shift()); else wake = res; }), close() {} });
await import('../../supabase/functions/presence/index.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const call = async (jwt, route, { studio, scope, method = 'GET', body } = {}) => {
  const headers = { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt };
  if (studio !== undefined) headers['x-dds-studio'] = studio;
  if (scope) headers['x-dds-scope-site'] = scope;
  const res = await send(new Request(`https://db.test/functions/v1/presence${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: j };
};
const { forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');
const { forgetSeats } = await import('../../supabase/functions/presence/lib/who_asks.ts');
const { homeSeatRole } = await import('../../supabase/functions/presence/lib/site_roles.ts');

const site = (id, cid) => ({ id, client_id: cid, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: '2026-12-01T00:00:00Z' });
const mem = (n, agency, email, role, user, created) => ({ id: `1d000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, agency_id: agency, email, role, status: 'active', user_id: user, created_at: created, last_seen_at: null });
const world = () => ({
  memberships: [{ user_id: uid(8), tenant_id: '00000000-0000-0000-0000-000000000001', role: 'admin', updated_at: '2026-01-01T00:00:00Z' }], tenants: [],
  presence_agencies: [
    { id: AG_A, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: HOME_A },
    { id: AG_B, name: 'Oak Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: HOME_B },
  ],
  presence_agency_members: [
    mem(1, AG_A, 'owner@pine.example', 'owner', uid(1), '2026-01-01T00:00:00Z'),
    mem(2, AG_A, 'admin@pine.example', 'admin', uid(2), '2026-02-01T00:00:00Z'),
    mem(3, AG_A, 'am@pine.example', 'account_manager', uid(3), '2026-03-01T00:00:00Z'),
    mem(4, AG_A, 'des@pine.example', 'designer', uid(4), '2026-04-01T00:00:00Z'),
    mem(5, AG_A, 'sup@pine.example', 'support', uid(5), '2026-05-01T00:00:00Z'),
    mem(6, AG_B, 'owner@oak.example', 'owner', uid(6), '2026-01-01T00:00:00Z'),
    mem(7, AG_B, 'am@oak.example', 'account_manager', uid(7), '2026-02-01T00:00:00Z'),
    mem(8, AG_A, 'help@platform.example', 'account_manager', uid(8), '2026-06-01T00:00:00Z'),
  ],
  presence_agency_clients: [{ site_id: C_A, agency_id: AG_A, status: 'active' }],
  presence_site_members: [],
  clients: [{ id: CL.a, name: 'Pine Studio', email: 'owner@pine.example', contact_id: null }, { id: CL.b, name: 'Oak Studio', email: 'owner@oak.example', contact_id: null },
    { id: CL.am, name: 'Am’s Shop', email: 'am@pine.example', contact_id: null }, { id: CL.ca, name: 'Harbor Dental', email: 'dana@harbor.example', contact_id: null }],
  contacts: [], presence_entitlements: Object.values(CL).map((c) => ({ client_id: c, product: 'presence', status: 'active', plan: 'studio_os' })),
  presence_sites: [site(HOME_A, CL.a), site(HOME_B, CL.b), site(BIZ_AM, CL.am), site(C_A, CL.ca)],
  presence_identity: [{ site_id: HOME_A, business_name: 'Pine Studio' }, { site_id: HOME_B, business_name: 'Oak Studio' }, { site_id: BIZ_AM, business_name: 'Am’s Shop' }],
  presence_deals: [{ id: DEAL_A, site_id: HOME_A, title: 'Harbor refit', stage: 'proposal', deleted_at: null, created_at: '2026-11-01T00:00:00Z' }, { id: DEAL_B, site_id: HOME_B, title: 'Oak job', stage: 'lead', deleted_at: null, created_at: '2026-11-01T00:00:00Z' }],
  presence_scoped_access_events: [], presence_service_links: [], presence_reserved: [], presence_change_events: [], presence_plan_notices: [],
});
const reset = () => { db.reset(world()); forgetAgencyMembers(); forgetWhoAsks(); forgetSeats(); };
const ctx = (r) => r.body?.data || {};
const deals = (r) => (Array.isArray(r.body?.data) ? r.body.data : (r.body?.data?.deals || [])).map((d) => d.id);

ok('1: the seat each studio role gives on the home', typeof homeSeatRole === 'function' && homeSeatRole('owner') === 'business_owner' && homeSeatRole('admin') === 'business_owner' && homeSeatRole('account_manager') === 'business_staff' && ['content_strategist', 'designer', 'developer', 'support', 'readonly', '', null].every((r) => homeSeatRole(r) === null));

// ═══ the roles that reach the whole book ═══
{
  reset();
  const admin = await call('jwt-admin', '/portal/context');
  ok('2: an Admin with no business of their own opens the studio’s home as a Co-owner, in the studio', admin.status === 200 && ctx(admin).site_role === 'business_owner' && ctx(admin).is_agency === true && ctx(admin).my_role?.name === 'Co-owner' && ctx(admin).my_role?.business === 'Pine Studio', JSON.stringify(admin).slice(0, 400));
  const am = await call('jwt-am', '/portal/context');
  const amDeals = await call('jwt-am', '/sales/deals');
  ok('3: an Account manager opens the home as Staff, and reads the studio’s deals, not their own shop’s', am.status === 200 && ctx(am).site_role === 'business_staff' && amDeals.status === 200 && deals(amDeals).includes(DEAL_A) && !deals(amDeals).includes(DEAL_B), JSON.stringify([am.status, ctx(am).site_role, amDeals.status, deals(amDeals)]));
  const del = await call('jwt-am', `/sales/deals/${DEAL_A}`, { method: 'DELETE' });
  const exp = await call('jwt-am', '/sales/export');
  ok('4: …but can’t delete there, nor download everything (decision 4)', del.status === 403 && exp.status === 403 && db.tables.presence_deals.find((d) => d.id === DEAL_A).deleted_at === null, JSON.stringify([del, exp.status]));
  const menu = await call('jwt-am', '/agency/nav', { method: 'PUT', body: { hidden: ['inbox'] } });
  ok('5: …nor hide menu areas for everyone (decision 9)', menu.status === 403, JSON.stringify(menu));
  const own = await call('jwt-owner', '/portal/context');
  ok('6: the home’s owner of record keeps their owner path: no seat, the whole site', own.status === 200 && ctx(own).site_role === 'business_owner' && ctx(own).my_role === null, JSON.stringify(ctx(own).my_role));
}
// ═══ the portal, their own business, and the home asked for as a client ═══
{
  reset();
  const portal = await call('jwt-am', '/portal/context', { studio: 'none' });
  ok('7: in the client portal (“none”), the Account manager is in their own shop, as before', portal.status === 200 && ctx(portal).site_role === 'business_owner' && ctx(portal).is_agency === false && ctx(portal).my_role === null, JSON.stringify([portal.status, ctx(portal).site_role, ctx(portal).is_agency]));
  const shop = await call('jwt-am', '/portal/context', { scope: BIZ_AM });
  ok('8: …and their shop opens from Switch business (?client=), as themself', shop.status === 200 && ctx(shop).business?.site_id === BIZ_AM || (shop.status === 200 && ctx(shop).site_role === 'business_owner'), JSON.stringify([shop.status, ctx(shop).site_role]).slice(0, 200));
  const asClient = await call('jwt-am', '/sales/deals', { scope: HOME_A });
  ok('9: the home asked for as a client is the home, with their Staff seat: never a client', asClient.status === 200 && deals(asClient).includes(DEAL_A), JSON.stringify([asClient.status, deals(asClient)]));
}
// ═══ the walls ═══
{
  reset();
  const oakam = await call('jwt-oakam', '/sales/deals', { scope: HOME_A });
  const oakHome = await call('jwt-oakam', '/sales/deals');
  ok('10: another studio’s Account manager can’t open Pine’s home by asking for it; their own studio’s home opens', oakam.status === 403 && oakHome.status === 200 && deals(oakHome).includes(DEAL_B) && !deals(oakHome).includes(DEAL_A), JSON.stringify([oakam.status, deals(oakHome)]));
  const forged = await call('jwt-am', '/sales/deals', { studio: AG_B });
  ok('11: a forged studio is refused, never answered with another studio', forged.status === 403 && forged.body?.error === 'studio_denied', JSON.stringify(forged));
  db.tables.presence_agency_members.find((m) => m.email === 'admin@pine.example').status = 'revoked';
  forgetAgencyMembers(); forgetWhoAsks(); forgetSeats();
  const gone = await call('jwt-admin', '/sales/deals');
  ok('12: a teammate removed from the team reaches nothing of the home', gone.status === 401 || gone.status === 404 || gone.status === 403, JSON.stringify(gone).slice(0, 200));
  reset();
  db.tables.presence_agencies.find((a) => a.id === AG_A).status = 'paused';
  forgetAgencyMembers();
  const paused = await call('jwt-am', '/sales/deals');
  ok('13: a paused studio has no home: its Account manager is back in their own shop', paused.status === 200 && !deals(paused).includes(DEAL_A), JSON.stringify([paused.status, deals(paused)]));
}
// ═══ roles with no seat on the home ═══
{
  reset();
  const des = await call('jwt-des', '/portal/context');
  ok('14: a Designer with no business of their own gets the studio-only frame: Home, Sites and Help, with their role', des.status === 200 && ctx(des).studio_only === true && ctx(des).landing === '/agency.html' && JSON.stringify(ctx(des).nav).includes('/sites.html') && ctx(des).my_role?.name === 'Designer', JSON.stringify(des).slice(0, 300));
  const desDeals = await call('jwt-des', '/sales/deals');
  const sup = await call('jwt-sup', '/sales/deals');
  ok('15: …and reaches nothing of the home: no deals for a Designer or Support', desDeals.status === 404 && sup.status === 404, JSON.stringify([desDeals.status, sup.status]));
}
// ═══ platform staff on a studio's team are held to their role there ═══
{
  reset();
  const st = await call('jwt-staffer', '/sales/deals');
  const del = await call('jwt-staffer', `/sales/deals/${DEAL_A}`, { method: 'DELETE' });
  ok('16: platform staff who are an Account manager on a studio’s team open its home with that Staff seat, never as its owner: no delete', st.status === 200 && deals(st).includes(DEAL_A) && del.status === 403 && db.tables.presence_deals.find((d) => d.id === DEAL_A).deleted_at === null, JSON.stringify([st.status, del]));
}

// ═══ 783g: the home's People sheet lists the team, read-only ═══
{
  reset();
  db.tables.presence_site_members.push({ id: 'f0000000-0000-4000-8000-000000000001', site_id: HOME_A, email: 'admin@pine.example', role: 'business_staff', status: 'active', user_id: uid(2), can_publish: false, created_at: '2026-12-01T00:00:00Z' });   // a stopgap seat (783a)
  const r = await call('jwt-owner', '/portal/members');
  const team = r.body?.studio_team || [];
  const by = (e) => team.find((t) => t.email === e);
  ok('17: on the studio’s home, the People sheet lists the team with what each reaches here by role', r.status === 200 && team.length === 6 && by('owner@pine.example')?.here === 'Everything here' && by('admin@pine.example')?.here === 'Co-owner here, from their team role' && by('am@pine.example')?.here === 'Staff here, from their team role' && /^Nothing here/.test(by('des@pine.example')?.here || ''), JSON.stringify(team));
  const c = await call('jwt-oak', '/portal/members');
  ok('18: …and another studio’s home lists its own team, never this one', c.status === 200 && (c.body?.studio_team || []).every((t) => /oak\.example$/.test(t.email)), JSON.stringify(c.body?.studio_team));
}

// ═══ review of PR 711 ═══
{ // M4: a membership read that fails stops the request; it never carries on in their own shop
  reset();
  db.failMethod.set('presence_agency_members', 'GET');
  const r = await call('jwt-am', '/portal/context');
  db.failMethod.delete('presence_agency_members');
  ok('19 (M4): a failed membership read answers 502, never the Account manager’s own shop', r.status === 502 && r.body?.error === 'read_failed', JSON.stringify([r.status, r.body?.error, ctx(r).site_role]));
}
{ // S1: the owner of record opens the home as its owner only while an Owner of the studio
  reset();
  const me = db.tables.presence_agency_members.find((m) => m.email === 'owner@pine.example');
  me.role = 'designer'; forgetAgencyMembers();
  const asDesigner = await call('jwt-owner', '/sales/deals');
  me.role = 'account_manager'; forgetAgencyMembers(); forgetSeats();
  const asAm = await call('jwt-owner', '/sales/deals');
  const del = await call('jwt-owner', `/sales/deals/${DEAL_A}`, { method: 'DELETE' });
  me.status = 'revoked'; forgetAgencyMembers(); forgetSeats();
  const gone = await call('jwt-owner', '/sales/deals');
  ok('20 (S1): the owner of record made a Designer reaches nothing of the home', asDesigner.status === 403 && asDesigner.body?.error === 'not_on_team', JSON.stringify([asDesigner.status, asDesigner.body?.error]));
  ok('21 (S1): …made an Account manager, works there as Staff: no delete', asAm.status === 200 && deals(asAm).includes(DEAL_A) && del.status === 403 && db.tables.presence_deals.find((d) => d.id === DEAL_A).deleted_at === null, JSON.stringify([asAm.status, del.status]));
  ok('22 (S1): …removed from the team, the home is closed to them', gone.status === 403 && gone.body?.error === 'not_on_team', JSON.stringify([gone.status, gone.body?.error]));
}
{ // S8: the bookkeeper's export of the home's books is for Owners and Admins
  reset();
  const am = await call('jwt-am', '/sales/export/accounting');
  ok('23 (S8): an Account manager can’t download the studio’s books for a bookkeeper either', am.status === 403, JSON.stringify([am.status, am.body?.error]));
}
{ // S6: a teammate with no business of their own against the client portal's own reads
  reset();
  const proj = await call('jwt-des', '/client/projects');
  const feed = await call('jwt-des', '/portal/feed');
  const supFeed = await call('jwt-sup', '/portal/feed');
  ok('24 (S6): a Designer or Support with no business reaches no client portal reads', [proj, feed, supFeed].every((r) => r.status === 404 && r.body?.error === 'no_site'), JSON.stringify([proj.status, feed.status, supFeed.status]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ TEAMMATES REACH THE HOME BY ROLE (builder 783d): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
