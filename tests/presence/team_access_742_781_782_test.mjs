// ── Builder 742 (the rest), 781 and 782: who may change the team, and what leaving takes away ──
//   deno run --allow-read --allow-env --allow-net tests/presence/team_access_742_781_782_test.mjs
// Drives agency/routes.ts on the in-memory PostgREST:
//   742  only an owner gives or takes the Owner role; Restore holds the plan's seat limit
//   781  removing someone ends their seats on the studio's own site and its clients' sites, says
//        how many first, and Restore brings back the team row only
//   782  someone who hasn't signed in yet can be sent the invite again
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG = 'a9a9a9a9-0000-4000-8000-000000000001', OTHER_AG = 'a9a9a9a9-0000-4000-8000-000000000002';
const STUDIO = '51515151-0000-4000-8000-000000000001', C1 = 'c1c1c1c1-0000-4000-8000-000000000001', C2 = 'c2c2c2c2-0000-4000-8000-000000000002', ELSE = 'e1e1e1e1-0000-4000-8000-000000000001';
const OWNER = '0a0a0a0a-0000-4000-8000-000000000001', ADMIN = '0b0b0b0b-0000-4000-8000-000000000002', PAT = '0c0c0c0c-0000-4000-8000-000000000003';
const ADMIN_BIZ = 'ad000000-0000-4000-8000-000000000001';   // the admin's own business, not the studio's
const db = installFakePostgrest({ users: { 'jwt-owner': { id: OWNER, email: 'owner@studio.example' }, 'jwt-admin': { id: ADMIN, email: 'admin@studio.example' } }, ownSite: { 'jwt-owner': STUDIO, 'jwt-admin': ADMIN_BIZ } });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
const mails = [];
{ const inner = globalThis.fetch; globalThis.fetch = async (url, init = {}) => { if (new URL(String(url)).hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); mails.push(b); return new Response(JSON.stringify({ id: 'm' + mails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); } return inner(url, init); }; }
const W = await import('../../supabase/functions/presence/lib/workspace.ts');
W.inviteDeps.ready = async () => true;   // the sign-in is ready, so the email is the prefilled door
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');

const world = (seatLimit = 5) => ({
  presence_agencies: [{ id: AG, name: 'Pine Studio', status: 'active', seat_limit: seatLimit, client_limit: 25, plan: 'studio', branding: {} }],
  presence_agency_members: [
    { id: '1d000000-0000-4000-8000-000000000001', agency_id: AG, email: 'owner@studio.example', role: 'owner', status: 'active', user_id: OWNER, created_at: '2026-01-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000002', agency_id: AG, email: 'admin@studio.example', role: 'admin', status: 'active', user_id: ADMIN, created_at: '2026-02-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000003', agency_id: AG, email: 'pat@studio.example', role: 'designer', status: 'active', user_id: PAT, created_at: '2026-03-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000004', agency_id: AG, email: 'new@studio.example', role: 'support', status: 'active', user_id: null, created_at: '2026-12-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000005', agency_id: AG, email: 'gone@studio.example', role: 'support', status: 'revoked', user_id: null, created_at: '2026-04-01T00:00:00Z' },
  ],
  presence_agency_clients: [{ site_id: C1, agency_id: AG, status: 'active' }, { site_id: C2, agency_id: AG, status: 'trashed' }, { site_id: ELSE, agency_id: OTHER_AG, status: 'active' }],
  presence_site_members: [
    { id: 's1', site_id: C1, email: 'pat@studio.example', user_id: PAT, role: 'designer', status: 'active' },
    { id: 's2', site_id: C2, email: 'pat@studio.example', user_id: PAT, role: 'developer', status: 'active' },
    { id: 's3', site_id: STUDIO, email: 'pat@studio.example', user_id: PAT, role: 'business_staff', status: 'active' },
    { id: 's4', site_id: ELSE, email: 'pat@studio.example', user_id: PAT, role: 'designer', status: 'active' },
    { id: 's5', site_id: ADMIN_BIZ, email: 'pat@studio.example', user_id: PAT, role: 'business_staff', status: 'active' },
  ],
  clients: [{ id: '2b2b2b2b-0000-4000-8000-000000000001', email: 'owner@studio.example', contact_id: null }, { id: '2c2c2c2c-0000-4000-8000-000000000001', email: 'admin@studio.example', contact_id: null }],
  contacts: [],
  presence_change_events: [],
  presence_sites: [{ id: STUDIO, client_id: '2b2b2b2b-0000-4000-8000-000000000001', status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' },   // the studio's own site, the owner's
    { id: ADMIN_BIZ, client_id: '2c2c2c2c-0000-4000-8000-000000000001', status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' }],
});
const as = (role) => ({ agency_id: AG, member_id: role === 'owner' ? '1d000000-0000-4000-8000-000000000001' : '1d000000-0000-4000-8000-000000000002', email: role === 'owner' ? 'owner@studio.example' : 'admin@studio.example', role, agency_name: 'Pine Studio', seat_limit: db.tables.presence_agencies[0].seat_limit, client_limit: 25, plan: 'studio', branding: {} });
const P = { kind: 'staff', userId: OWNER, tenantId: null, role: 'staff', email: 'owner@studio.example', jwt: 'jwt-owner', requestId: 't' };
const call = async (role, method, path, body) => { const jwt = role === 'owner' ? 'jwt-owner' : 'jwt-admin'; const r = await handleAgency(new Request('http://stub.local' + path, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, body: body === undefined ? undefined : JSON.stringify(body) }), path, method, as(role), { ...P, jwt }, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
const row = (id) => db.tables.presence_agency_members.find((x) => x.id === id);
const seat = (id) => db.tables.presence_site_members.find((x) => x.id === id);

// ═══ 742: the Owner role ═══
{
  db.reset(world());
  let r = await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000003', { role: 'owner' });
  ok('1: an admin can’t make someone an owner', r.status === 403 && r.body.error === 'owner_only' && row('1d000000-0000-4000-8000-000000000003').role === 'designer', JSON.stringify(r));
  r = await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000001', { role: 'designer' });
  ok('2: …nor change an owner’s role, nor remove one', r.status === 403 && (await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000001', { status: 'revoked' })).status === 403 && row('1d000000-0000-4000-8000-000000000001').role === 'owner' && row('1d000000-0000-4000-8000-000000000001').status === 'active');
  r = await call('owner', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000003', { role: 'owner' });
  ok('3: an owner can', r.status === 200 && row('1d000000-0000-4000-8000-000000000003').role === 'owner', JSON.stringify(r));
  // review of PR 705, M1: bringing a removed owner back is making an owner
  db.tables.presence_agency_members.push({ id: '1d000000-0000-4000-8000-000000000006', agency_id: AG, email: 'old-owner@studio.example', role: 'owner', status: 'revoked', user_id: null, created_at: '2026-01-02T00:00:00Z' });
  r = await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000006', { status: 'active' });
  ok('3b: an admin can’t bring a removed owner back', r.status === 403 && r.body.error === 'owner_only' && row('1d000000-0000-4000-8000-000000000006').status === 'revoked', JSON.stringify(r));
  r = await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000004', { role: 'account_manager' });
  ok('4: an admin still changes other roles', r.status === 200 && row('1d000000-0000-4000-8000-000000000004').role === 'account_manager');
}
// ═══ 742: Restore holds the seat limit ═══
{
  db.reset(world(4));   // four active already
  let r = await call('owner', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000005', { status: 'active' });
  ok('5: bringing someone back with every seat taken: refused in plain words', r.status === 409 && r.body.error === 'seat_limit' && /All 4 seats on your plan are taken/.test(r.body.message) && row('1d000000-0000-4000-8000-000000000005').status === 'revoked', JSON.stringify(r));
  db.reset(world(5));
  r = await call('owner', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000005', { status: 'active' });
  ok('6: with a seat free: back on the team', r.status === 200 && row('1d000000-0000-4000-8000-000000000005').status === 'active');
}
// ═══ 781: leaving ends the seats on the studio's sites ═══
{
  db.reset(world());
  let r = await call('owner', 'GET', '/agency/members/1d000000-0000-4000-8000-000000000003/seats');
  ok('7: the Remove question can say what else goes: two client sites and the studio’s own site', r.status === 200 && r.body.data.client_sites === 2 && r.body.data.own_site === true, JSON.stringify(r));
  r = await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000003', { status: 'revoked' });
  ok('8: removing them ends their seats on both client sites (a trashed one too) and on the studio’s own site', r.status === 200 && r.body.data.seats_ended === 3 && ['s1', 's2', 's3'].every((id) => seat(id).status === 'revoked'), JSON.stringify([r, db.tables.presence_site_members]));
  ok('9: …never a seat on another studio’s client, nor on the admin’s own business (the studio’s own site comes from its owner, not whoever removes)', seat('s4').status === 'active' && seat('s5').status === 'active' && r.body.data.own_site_checked === true);
  r = await call('owner', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000003', { status: 'active' });
  ok('10: Restore brings back the team row only', r.status === 200 && row('1d000000-0000-4000-8000-000000000003').status === 'active' && ['s1', 's2', 's3'].every((id) => seat(id).status === 'revoked'));
  // the owner has never signed in, so the studio's own site can't be told for sure: client sites only, and said so
  db.reset(world()); db.tables.presence_agency_members.find((x) => x.role === 'owner').user_id = null;
  r = await call('admin', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000003', { status: 'revoked' });
  ok('10b: the studio’s own site not known for sure: only the client-site seats end, and the answer says its own wasn’t checked', r.status === 200 && r.body.data.seats_ended === 2 && r.body.data.own_site_checked === false && seat('s3').status === 'active' && seat('s5').status === 'active', JSON.stringify(r.body));
  db.reset(world()); db.failMethod.set('presence_agency_clients', 'GET');
  r = await call('owner', 'PATCH', '/agency/members/1d000000-0000-4000-8000-000000000003', { status: 'revoked' });
  db.failMethod.delete('presence_agency_clients');
  ok('11: a failed read of the client list stops the removal; nothing changes', r.status === 502 && row('1d000000-0000-4000-8000-000000000003').status === 'active' && seat('s1').status === 'active');
}
// ═══ 782: Send again ═══
{
  db.reset(world()); mails.length = 0;
  let r = await call('owner', 'POST', '/agency/members/1d000000-0000-4000-8000-000000000004/invite', {});
  ok('12: someone who hasn’t signed in yet is sent the invite again, with the prefilled door', r.status === 200 && mails.length === 1 && mails[0].to === 'new@studio.example' && /studio\.html#email=new%40studio\.example/.test(mails[0].html), JSON.stringify([r, mails.map((m) => m.to)]));
  r = await call('owner', 'POST', '/agency/members/1d000000-0000-4000-8000-000000000003/invite', {});
  ok('13: someone who has signed in: no invite, said so', r.status === 409 && r.body.error === 'already_in' && mails.length === 1);
  const list = await call('owner', 'GET', '/agency/members');
  ok('14: the team list carries who has signed in (their sign-in id)', list.status === 200 && list.body.data.find((x) => x.id === '1d000000-0000-4000-8000-000000000004').user_id === null && list.body.data.find((x) => x.id === '1d000000-0000-4000-8000-000000000003').user_id === PAT);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ TEAM ACCESS (builder 742, 781, 782): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
