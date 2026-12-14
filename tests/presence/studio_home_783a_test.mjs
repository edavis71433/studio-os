// ── Builder 783a: People on the studio's own site, the stopgap (Dec 14 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_home_783a_test.mjs
// The studio's own website and back office live on the site its first owner owns. The owner gives
// someone a Co-owner or Staff seat there from Sharing & access. Drives routes/workspace.ts (the People
// sheet's routes), agency/routes.ts (removing a teammate, item 781) and lib/who_asks.ts (which site a
// seat opens) on the in-memory PostgREST:
//   - the sheet on the studio's own site says so, and whether the person asking may change it
//   - only an active Owner of that studio adds, changes, removes or re-sends a seat there; a Co-owner
//     seat holder who isn't one, and another studio's Owner, are refused, and nothing changes
//   - the studio's own site is found from its Owner row: a second Owner's own business, and a client's
//     business, keep their usual rules
//   - no Reviewer there; a failed read refuses
//   - removing a teammate ends the seat made there (781), and a seat there opens that site only
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-14T18:00:00Z');   // the seats' dates and the fresh code's minute read one clock

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG_A = 'a7a7a7a7-0000-4000-8000-000000000001', AG_B = 'a7a7a7a7-0000-4000-8000-000000000002';
const HOME_A = '5a5a5a5a-0000-4000-8000-000000000001', HOME_B = '5b5b5b5b-0000-4000-8000-000000000002', BOB_BIZ = 'b0b0b0b0-0000-4000-8000-000000000001', C1 = 'c1c1c1c1-0000-4000-8000-000000000001';
const CL = { a: 'cc000000-0000-4000-8000-00000000000a', b: 'cc000000-0000-4000-8000-00000000000b', bob: 'cc000000-0000-4000-8000-00000000000c', c1: 'cc000000-0000-4000-8000-00000000000d' };
const uid = (n) => `0e000000-0000-4000-8000-00000000000${n}`;
const USERS = {
  'jwt-owner': { id: uid(1), email: 'owner@pine.example' }, 'jwt-admin': { id: uid(2), email: 'admin@pine.example' }, 'jwt-pat': { id: uid(3), email: 'pat@pine.example' },
  'jwt-bob': { id: uid(4), email: 'bob@pine.example' }, 'jwt-oak': { id: uid(5), email: 'owner@oak.example' }, 'jwt-dana': { id: uid(6), email: 'dana@harbor.example' },
  'jwt-partner': { id: uid(7), email: 'partner@bobbiz.example' }, 'jwt-books': { id: uid(8), email: 'books@ledger.example' },
};
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': HOME_A, 'jwt-oak': HOME_B, 'jwt-bob': BOB_BIZ, 'jwt-dana': C1 } });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
const mails = [];
{ const inner = globalThis.fetch; globalThis.fetch = async (url, init = {}) => { if (new URL(String(url)).hostname === 'api.resend.com') { mails.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: 'm' + mails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); } return inner(url, init); }; }
const W = await import('../../supabase/functions/presence/lib/workspace.ts');
W.inviteDeps.ready = async () => true;
{ // these people typed their authenticator app's code a moment ago, so a Co-owner invite needs no new one
  const { freshDeps } = await import('../../supabase/functions/presence/lib/fresh_code.ts');
  freshDeps.user = async (jwt) => (USERS[jwt] ? { ...USERS[jwt], factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] } : null);
  freshDeps.claims = () => ({ aal: 'aal2', amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] });
}
const WS = await import('../../supabase/functions/presence/routes/workspace.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { resolveSeat, forgetSeats } = await import('../../supabase/functions/presence/lib/who_asks.ts');

const site = (id) => ({ id, client_id: { [HOME_A]: CL.a, [HOME_B]: CL.b, [BOB_BIZ]: CL.bob, [C1]: CL.c1 }[id], status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' });
const world = () => ({
  presence_agencies: [{ id: AG_A, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {} }, { id: AG_B, name: 'Oak Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {} }],
  presence_agency_members: [
    { id: '1d000000-0000-4000-8000-000000000001', agency_id: AG_A, email: 'owner@pine.example', role: 'owner', status: 'active', user_id: uid(1), created_at: '2026-01-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000002', agency_id: AG_A, email: 'admin@pine.example', role: 'admin', status: 'active', user_id: uid(2), created_at: '2026-02-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000003', agency_id: AG_A, email: 'pat@pine.example', role: 'designer', status: 'active', user_id: uid(3), created_at: '2026-03-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000004', agency_id: AG_A, email: 'bob@pine.example', role: 'owner', status: 'active', user_id: uid(4), created_at: '2026-05-01T00:00:00Z' },   // a second Owner, with his own business
    { id: '1d000000-0000-4000-8000-000000000005', agency_id: AG_B, email: 'owner@oak.example', role: 'owner', status: 'active', user_id: uid(5), created_at: '2026-01-01T00:00:00Z' },
  ],
  presence_agency_clients: [{ site_id: C1, agency_id: AG_A, status: 'active' }],
  presence_site_members: [],
  clients: [{ id: CL.a, name: 'Pine Studio', email: 'owner@pine.example', contact_id: null }, { id: CL.b, name: 'Oak Studio', email: 'owner@oak.example', contact_id: null },
    { id: CL.bob, name: 'Bob’s Bakes', email: 'bob@pine.example', contact_id: null }, { id: CL.c1, name: 'Harbor Dental', email: 'dana@harbor.example', contact_id: null }],
  contacts: [], presence_contacts: [], presence_change_events: [], presence_service_links: [], presence_site_transfers: [],
  presence_sites: [HOME_A, HOME_B, BOB_BIZ, C1].map(site),
});
const person = (jwt, seatOn) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't',
  member: seatOn ? (() => { const s = db.tables.presence_site_members.find((m) => m.site_id === seatOn && m.email === USERS[jwt].email && m.status === 'active'); return s ? { site_id: seatOn, role: s.role, can_publish: false } : null; })() : null });
const read = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const post = (body) => new Request('http://stub.local/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const list = async (jwt, on, seatOn) => read(await WS.handleMembersList(jwt, site(on), person(jwt, seatOn), {}));
const add = async (jwt, on, body, seatOn) => read(await WS.handleMemberAdd(post(body), jwt, site(on), person(jwt, seatOn), {}));
const roleOf = async (jwt, on, id, body, seatOn) => read(await WS.handleMemberRole(post(body), jwt, site(on), id, person(jwt, seatOn), {}));
const revoke = async (jwt, on, id, seatOn) => read(await WS.handleMemberRevoke(jwt, site(on), id, person(jwt, seatOn), {}));
const seatOf = (on, email) => db.tables.presence_site_members.find((m) => m.site_id === on && m.email === email);
const giveSeat = (on, email, role, userId = null) => { const s = { id: crypto.randomUUID(), site_id: on, email, role, status: 'active', user_id: userId, can_publish: false, created_at: '2026-12-01T00:00:00Z' }; db.tables.presence_site_members.push(s); return s; };

// ═══ the owner's People sheet on the studio's own site ═══
{
  db.reset(world()); mails.length = 0;
  let r = await list('jwt-owner', HOME_A);
  ok('1: the sheet on the studio’s own site says whose it is, that it is known for sure, and that its owner may change it', r.status === 200 && r.body.studio_home?.studio === 'Pine Studio' && r.body.studio_home?.certain === true && r.body.studio_home?.can_change === true && r.body.studio_home_checked === true, JSON.stringify(r.body));
  ok('1b: …and offers no handover of the studio’s own site from there', r.status === 200 && r.body.can_transfer === null, JSON.stringify(r.body?.can_transfer));
  r = await add('jwt-owner', HOME_A, { email: 'pat@pine.example', role: 'business_staff' });
  ok('2: the owner gives a teammate a Staff seat there', r.status === 200 && seatOf(HOME_A, 'pat@pine.example')?.role === 'business_staff' && seatOf(HOME_A, 'pat@pine.example')?.status === 'active', JSON.stringify(r));
  r = await add('jwt-owner', HOME_A, { email: 'admin@pine.example', role: 'business_owner' });
  ok('3: …and a Co-owner seat (a fresh code first, as on any site; every owner hears of it)', r.status === 200 && seatOf(HOME_A, 'admin@pine.example')?.role === 'business_owner' && mails.some((m) => /owner@pine\.example/.test(JSON.stringify(m.to))), JSON.stringify([r, mails.map((m) => m.to)]));
  r = await add('jwt-owner', HOME_A, { email: 'jo@review.example', role: 'client_reviewer' });
  ok('4: no Reviewer there, even before the studio has a client project', r.status === 400 && r.body.error === 'shared_site' && !seatOf(HOME_A, 'jo@review.example'), JSON.stringify(r));
}
// ═══ only an Owner of that studio changes who is there ═══
{
  db.reset(world());
  const pat = giveSeat(HOME_A, 'pat@pine.example', 'business_staff', uid(3));
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));   // the admin was given a Co-owner seat there
  let r = await list('jwt-admin', HOME_A, HOME_A);
  ok('5: a Co-owner seat holder who isn’t an Owner of the studio sees the people, and is told they can’t change them', r.status === 200 && r.body.studio_home?.can_change === false && r.body.data.length === 2, JSON.stringify(r.body));
  const before = JSON.stringify(db.tables.presence_site_members);
  const tries = [
    await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_owner' }, HOME_A),
    await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A),
    await add('jwt-admin', HOME_A, { email: 'pat@pine.example', resend: true }, HOME_A),
    await roleOf('jwt-admin', HOME_A, pat.id, { role: 'business_owner' }, HOME_A),
    await revoke('jwt-admin', HOME_A, pat.id, HOME_A),
  ];
  ok('6: …and adding, re-sending, changing a role or removing is refused in plain words, nothing changed', tries.every((t) => t.status === 403 && t.body.error === 'owner_only' && /Only an Owner of Pine Studio adds or removes people here/.test(t.body.message)) && JSON.stringify(db.tables.presence_site_members) === before, JSON.stringify(tries.map((t) => [t.status, t.body?.error])));
  // another studio's Owner, with a Co-owner seat on this studio's own site: an Owner, but not of this studio
  giveSeat(HOME_A, 'owner@oak.example', 'business_owner', uid(5));
  r = await add('jwt-oak', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  ok('7: an Owner of another studio is refused there too', r.status === 403 && r.body.error === 'owner_only' && !seatOf(HOME_A, 'friend@else.example'), JSON.stringify(r));
  // the second Owner, given a seat there, may (an Owner of the studio, whichever studio their sign-in opens)
  giveSeat(HOME_A, 'bob@pine.example', 'business_owner', uid(4));
  r = await revoke('jwt-bob', HOME_A, pat.id, HOME_A);
  ok('8: a second Owner of the studio with a seat there may change its people', r.status === 200 && seatOf(HOME_A, 'pat@pine.example').status === 'revoked', JSON.stringify(r));
}
// ═══ the studio's own site is found from its Owner row, nowhere else ═══
{
  db.reset(world());
  giveSeat(BOB_BIZ, 'partner@bobbiz.example', 'business_owner', uid(7));
  let r = await list('jwt-partner', BOB_BIZ, BOB_BIZ);
  ok('9: a second Owner’s own business is not the studio’s site: no warning on its sheet', r.status === 200 && r.body.studio_home === null && r.body.studio_home_checked === true, JSON.stringify(r.body?.studio_home));
  r = await add('jwt-partner', BOB_BIZ, { email: 'helper@bobbiz.example', role: 'business_staff' }, BOB_BIZ);
  ok('10: …and its Co-owner still adds people there, as on any business', r.status === 200 && seatOf(BOB_BIZ, 'helper@bobbiz.example')?.status === 'active', JSON.stringify(r));
  r = await add('jwt-dana', C1, { email: 'front@harbor.example', role: 'business_staff' });
  ok('11: a client’s own business keeps its rules: its owner adds Staff', r.status === 200 && seatOf(C1, 'front@harbor.example')?.status === 'active', JSON.stringify(r));
  // the first owner owns two sites: which is the studio's can't be told, so both are guarded, and neither is named for sure
  db.reset(world()); db.tables.presence_sites.push({ ...site(HOME_A), id: 'd2d2d2d2-0000-4000-8000-000000000001' });
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  const sheet = await list('jwt-owner', HOME_A);
  ok('12: when the first owner owns two sites, a Co-owner seat on either still can’t add people, and the sheet doesn’t call it known', r.status === 403 && r.body.error === 'owner_only' && sheet.body.studio_home?.certain === false, JSON.stringify([r, sheet.body?.studio_home]));
  // a failed read: nothing written, said so
  db.reset(world()); db.failMethod.set('presence_agency_members', 'GET');
  r = await add('jwt-owner', HOME_A, { email: 'pat@pine.example', role: 'business_staff' });
  db.failMethod.delete('presence_agency_members');
  ok('13: a failed read stops the change; nothing written', r.status === 502 && r.body.error === 'check_failed' && !seatOf(HOME_A, 'pat@pine.example'), JSON.stringify(r));
}
// ═══ 781 still holds for a seat made through the new button ═══
{
  db.reset(world()); mails.length = 0;
  const r1 = await add('jwt-owner', HOME_A, { email: 'pat@pine.example', role: 'business_staff' });
  const member = { agency_id: AG_A, member_id: '1d000000-0000-4000-8000-000000000001', email: 'owner@pine.example', role: 'owner', agency_name: 'Pine Studio', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {} };
  const P = { kind: 'client', userId: uid(1), tenantId: null, role: 'client', email: 'owner@pine.example', jwt: 'jwt-owner', requestId: 't' };
  const path = '/agency/members/1d000000-0000-4000-8000-000000000003';
  const ask = await read(await handleAgency(new Request('http://stub.local' + path + '/seats', { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), path + '/seats', 'GET', member, P, {}));
  const gone = await read(await handleAgency(new Request('http://stub.local' + path, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: JSON.stringify({ status: 'revoked' }) }), path, 'PATCH', member, P, {}));
  ok('14: removing the teammate from the team ends the seat the owner gave them on the studio’s own site, and the question said so first', r1.status === 200 && ask.body?.data?.own_site === true && gone.status === 200 && gone.body.data.seats_ended === 1 && gone.body.data.own_site_checked === true && seatOf(HOME_A, 'pat@pine.example').status === 'revoked', JSON.stringify([r1.status, ask.body, gone.body]));
}
// ═══ the wall: a seat on one studio's own site opens that site only ═══
{
  db.reset(world()); forgetSeats();
  const r = await add('jwt-owner', HOME_A, { email: 'books@ledger.example', role: 'business_staff' });   // an outside bookkeeper, on no team
  const P = { kind: 'client', userId: uid(8), email: 'books@ledger.example', jwt: 'jwt-books', role: 'client', tenantId: 'tenant-1', requestId: 't' };
  const audit = { actorUserId: uid(8), actorEmail: 'books@ledger.example', requestId: 't', route: '/portal/context', method: 'GET' };
  const home = await resolveSeat('jwt-books', { ...P }, null, audit);
  const otherHome = await resolveSeat('jwt-books', { ...P }, HOME_B, audit);
  const client = await resolveSeat('jwt-books', { ...P }, C1, audit);
  const picked = await resolveSeat('jwt-books', { ...P }, HOME_A, audit);
  ok('15: the seat opens the studio’s own site, as Staff', r.status === 200 && home.ok && home.seat.site.id === HOME_A && home.seat.siteRole === 'business_staff' && picked.ok && picked.seat.site.id === HOME_A, JSON.stringify([r.status, home.ok && home.seat.site.id, picked.ok && picked.seat.site.id]));
  ok('16: …and never another studio’s own site, nor one of this studio’s clients', !otherHome.ok && otherHome.error === 'scope_denied' && !client.ok && client.error === 'scope_denied', JSON.stringify([otherHome, client]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ STUDIO'S OWN SITE PEOPLE (builder 783a): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
