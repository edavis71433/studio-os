// ── Builder 783b: the studio's home on record, with its two walls (Dec 19 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_home_783b_test.mjs
// The studio's own website and back office (its home) is named on the studio's row
// (presence_agencies.home_site_id, migration 0610) instead of guessed from its oldest Owner's sign-in.
// Drives the real code on the in-memory PostgREST:
//   - the People guard and studioOwnSite follow the home on record: demoting the oldest Owner, more than
//     20 rows, or a business address in capitals no longer moves or loses it
//   - while a studio has no home on record (the pack not run yet, or no single site), the guess stays,
//     made safe: a read that fills its limit, or fails, refuses; the address is matched in any case
//   - the handover (POST /portal/transfer and its cancel) is refused on a studio's home unless an active
//     Owner of that studio asks, from the owner's side; the People sheet offers no handover when the check
//     fails; platform staff may change the people there
//   - a studio's home is never put on a studio's client list (claimPortfolioSite)
//   - "the studio" of a client site, and a teammate's alert address, come from the home on record, never
//     from the owner's oldest seat or a second Owner's own business (item 788)
//   - the member read carries the home, and still answers when the column isn't there yet
//   - /agency/me says where the home is and whether it opens for the person asking
//   - a new studio is made with its home on record
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-19T18:00:00Z');

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG_A = 'a7a7a7a7-0000-4000-8000-000000000001', AG_B = 'a7a7a7a7-0000-4000-8000-000000000002';
const HOME_A = '5a5a5a5a-0000-4000-8000-000000000001', HOME_B = '5b5b5b5b-0000-4000-8000-000000000002', BOB_BIZ = 'b0b0b0b0-0000-4000-8000-000000000001', C1 = 'c1c1c1c1-0000-4000-8000-000000000001', OTHER = 'd0d0d0d0-0000-4000-8000-000000000001';
const CL = { a: 'cc000000-0000-4000-8000-00000000000a', b: 'cc000000-0000-4000-8000-00000000000b', bob: 'cc000000-0000-4000-8000-00000000000c', c1: 'cc000000-0000-4000-8000-00000000000d', other: 'cc000000-0000-4000-8000-00000000000e' };
const uid = (n) => `0e000000-0000-4000-8000-00000000000${n}`;
const USERS = {
  'jwt-owner': { id: uid(1), email: 'owner@pine.example' }, 'jwt-admin': { id: uid(2), email: 'admin@pine.example' }, 'jwt-pat': { id: uid(3), email: 'pat@pine.example' },
  'jwt-bob': { id: uid(4), email: 'bob@pine.example' }, 'jwt-oak': { id: uid(5), email: 'owner@oak.example' }, 'jwt-dana': { id: uid(6), email: 'dana@harbor.example' },
  'jwt-partner': { id: uid(7), email: 'partner@bobbiz.example' }, 'jwt-staff': { id: uid(9), email: 'help@platform.example' },
};
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': HOME_A, 'jwt-oak': HOME_B, 'jwt-bob': BOB_BIZ, 'jwt-dana': C1 } });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
const mails = [];
// Before APPLY-0610 the column isn't there: PostgREST answers 400 42703 for a read or filter naming it.
let noColumn = false, noBoth = false;
{ const inner = globalThis.fetch; globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { mails.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: 'm' + mails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  // a new studio owner's sign-in, made by the platform (POST /auth/v1/admin/users)
  if (u.pathname === '/auth/v1/admin/users' && String(init.method || 'GET').toUpperCase() === 'POST') { const b = JSON.parse(String(init.body || '{}')); return new Response(JSON.stringify({ id: crypto.randomUUID(), email: b.email }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (noColumn && decodeURIComponent(u.pathname + u.search).includes('home_site_id')) return new Response(JSON.stringify({ code: '42703', message: 'column presence_agencies.home_site_id does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  // review of PR 711 (S3): neither column there yet, and the answer names home_site_id first, with no code
  if (noBoth) { const q = decodeURIComponent(u.pathname + u.search); const named = q.includes('home_site_id') ? 'home_site_id' : q.includes('last_seen_at') ? 'last_seen_at' : ''; if (named) return new Response(JSON.stringify({ message: `column ${named} does not exist` }), { status: 400, headers: { 'Content-Type': 'application/json' } }); }
  return inner(url, init);
}; }
const W = await import('../../supabase/functions/presence/lib/workspace.ts');
W.inviteDeps.ready = async () => true;
{ // these people typed their authenticator app's code a moment ago, so a step that asks for a fresh code goes on
  const { freshDeps } = await import('../../supabase/functions/presence/lib/fresh_code.ts');
  freshDeps.user = async (jwt) => (USERS[jwt] ? { ...USERS[jwt], factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] } : null);
  freshDeps.claims = () => ({ aal: 'aal2', amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] });
}
const WS = await import('../../supabase/functions/presence/routes/workspace.ts');
const TR = await import('../../supabase/functions/presence/routes/site_transfer.ts');
const SH = await import('../../supabase/functions/presence/lib/studio_home.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { resolveAgencyMember, forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
const { claimPortfolioSite } = await import('../../supabase/functions/presence/lib/connect_requests.ts');
const { studioSiteFor } = await import('../../supabase/functions/presence/lib/client_reach.ts');
const { teammateAddress } = await import('../../supabase/functions/presence/lib/team_owner.ts');
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');

const CLIENT_OF = { [HOME_A]: CL.a, [HOME_B]: CL.b, [BOB_BIZ]: CL.bob, [C1]: CL.c1, [OTHER]: CL.other };
const site = (id) => ({ id, client_id: CLIENT_OF[id], status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: null });
const world = ({ home = true } = {}) => ({
  presence_agencies: [
    { id: AG_A, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, ...(home ? { home_site_id: HOME_A } : { home_site_id: null }) },
    { id: AG_B, name: 'Oak Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, ...(home ? { home_site_id: HOME_B } : { home_site_id: null }) },
  ],
  presence_agency_members: [
    { id: '1d000000-0000-4000-8000-000000000001', agency_id: AG_A, email: 'owner@pine.example', role: 'owner', status: 'active', user_id: uid(1), created_at: '2026-01-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000002', agency_id: AG_A, email: 'admin@pine.example', role: 'admin', status: 'active', user_id: uid(2), created_at: '2026-02-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000003', agency_id: AG_A, email: 'pat@pine.example', role: 'designer', status: 'active', user_id: uid(3), created_at: '2026-03-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000004', agency_id: AG_A, email: 'bob@pine.example', role: 'owner', status: 'active', user_id: uid(4), created_at: '2026-05-01T00:00:00Z' },   // a second Owner, with his own business
    { id: '1d000000-0000-4000-8000-000000000005', agency_id: AG_B, email: 'owner@oak.example', role: 'owner', status: 'active', user_id: uid(5), created_at: '2026-01-01T00:00:00Z' },
  ],
  presence_agency_clients: [{ site_id: C1, agency_id: AG_A, status: 'active' }],
  presence_site_members: [],
  clients: [{ id: CL.a, name: 'Pine Studio', email: 'owner@pine.example', contact_email: 'owner@pine.example', contact_id: null }, { id: CL.b, name: 'Oak Studio', email: 'owner@oak.example', contact_id: null },
    { id: CL.bob, name: 'Bob’s Bakes', email: 'bob@pine.example', contact_id: null }, { id: CL.c1, name: 'Harbor Dental', email: 'dana@harbor.example', contact_id: null },
    { id: CL.other, name: 'Corner Shop', email: 'shop@corner.example', contact_id: null }],
  contacts: [], presence_contacts: [], presence_change_events: [], presence_service_links: [], presence_site_transfers: [], presence_customer_agency: [],
  presence_identity: [{ site_id: HOME_A, business_name: 'Pine Studio' }, { site_id: BOB_BIZ, business_name: 'Bob’s Bakes' }],
  presence_sites: [HOME_A, HOME_B, BOB_BIZ, C1, OTHER].map(site),
});
const reset = (w) => { db.reset(w); forgetAgencyMembers(); forgetWhoAsks(); mails.length = 0; noColumn = false; noBoth = false; };
const person = (jwt, seatOn, extra = {}) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't',
  member: seatOn ? (() => { const s = db.tables.presence_site_members.find((m) => m.site_id === seatOn && m.email === USERS[jwt].email && m.status === 'active'); return s ? { site_id: seatOn, role: s.role, can_publish: false } : null; })() : null, ...extra });
const staff = () => ({ kind: 'staff', userId: uid(9), email: 'help@platform.example', jwt: 'jwt-staff', role: 'admin', tenantId: 'tenant-1', requestId: 't' });
const read = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const post = (body) => new Request('http://stub.local/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const list = async (jwt, on, seatOn, p) => read(await WS.handleMembersList(jwt, site(on), p || person(jwt, seatOn), {}));
const add = async (jwt, on, body, seatOn, p) => read(await WS.handleMemberAdd(post(body), jwt, site(on), p || person(jwt, seatOn), {}));
const revoke = async (jwt, on, id, seatOn, p) => read(await WS.handleMemberRevoke(jwt, site(on), id, p || person(jwt, seatOn), {}));
const seatOf = (on, email) => db.tables.presence_site_members.find((m) => m.site_id === on && m.email === email);
const giveSeat = (on, email, role, userId = null, created = '2026-12-01T00:00:00Z') => { const s = { id: crypto.randomUUID(), site_id: on, email, role, status: 'active', user_id: userId, can_publish: false, created_at: created }; db.tables.presence_site_members.push(s); return s; };
const demote = (email, role = 'admin') => { db.tables.presence_agency_members.find((m) => m.email === email).role = role; forgetAgencyMembers(); };
const manyClients = (email, n) => { for (let i = 0; i < n; i++) db.tables.clients.unshift({ id: `cc100000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: 'Old record ' + i, email, contact_id: null }); };
const ownerP = { kind: 'client', userId: uid(1), tenantId: null, role: 'client', email: 'owner@pine.example', jwt: 'jwt-owner', requestId: 't' };
const memberOf = (jwt) => resolveAgencyMember(jwt);
const agencyGet = async (jwt, path) => { const m = await memberOf(jwt); return read(await handleAgency(new Request('http://stub.local' + path, { headers: { 'x-dds-user-jwt': jwt } }), path.split('?')[0], 'GET', m, person(jwt), {})); };

// ═══ the home on record decides, not the oldest Owner's sign-in ═══
{
  reset(world());
  db.tables.presence_sites.push({ ...site(HOME_A), id: 'd2d2d2d2-0000-4000-8000-000000000001' });   // the first owner owns a second site
  const own = await SH.studioOwnSite(AG_A);
  ok('1: with a home on record, the studio’s own site is that site, for sure, even when its first owner owns two', own.ok && own.site?.id === HOME_A && own.certain === true, JSON.stringify(own));
}
{
  reset(world());
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));   // an Admin, given a Co-owner seat on the home
  demote('owner@pine.example');   // the first owner is made an Admin by the second Owner: Bob is now the oldest Owner
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  ok('2: demoting the oldest Owner doesn’t move the guard: the home still holds, and a Co-owner seat there who isn’t an Owner is refused', r.status === 403 && r.body?.error === 'owner_only' && !seatOf(HOME_A, 'friend@else.example'), JSON.stringify(r));
  giveSeat(BOB_BIZ, 'partner@bobbiz.example', 'business_owner', uid(7));
  const s = await list('jwt-partner', BOB_BIZ, BOB_BIZ);
  ok('3: …and the second Owner’s own business doesn’t become the studio’s site', s.status === 200 && s.body?.studio_home === null && s.body?.studio_home_checked === true, JSON.stringify(s.body?.studio_home));
}
{
  reset(world()); manyClients('owner@pine.example', 60);
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  ok('4: with more records under the first owner’s address than one read brings back, the home on record still holds', r.status === 403 && r.body?.error === 'owner_only' && !seatOf(HOME_A, 'friend@else.example'), JSON.stringify(r));
}
{
  reset(world()); db.tables.clients.find((c) => c.id === CL.a).email = 'Owner@Pine.Example';
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  ok('5: a business address kept in capitals doesn’t hide the home on record', r.status === 403 && r.body?.error === 'owner_only', JSON.stringify(r));
}

// ═══ no home on record yet: the guess, made safe ═══
{
  reset(world({ home: false })); manyClients('owner@pine.example', 60);
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  ok('6: no home on record, and a read that fills its limit: refused as a failed check, nothing written', r.status === 502 && r.body?.error === 'check_failed' && !seatOf(HOME_A, 'friend@else.example'), JSON.stringify(r));
}
{
  reset(world({ home: false })); db.tables.clients.find((c) => c.id === CL.a).email = 'Owner@Pine.Example';
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  const own = await SH.studioOwnSite(AG_A);
  ok('7: no home on record: a business address in capitals is still the first owner’s', r.status === 403 && r.body?.error === 'owner_only' && own.ok && own.site?.id === HOME_A, JSON.stringify([r, own]));
}
for (const t of ['contacts', 'clients', 'presence_sites']) {
  reset(world({ home: false }));
  db.tables.contacts.push({ id: 'c0c0c0c0-0000-4000-8000-000000000001', auth_user_id: uid(1) });   // the first owner's sign-in has a contact, so it is read
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  db.failMethod.set(t, 'GET');
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  db.failMethod.delete(t);
  ok(`8 (${t}): no home on record and a failed read of ${t}: refused, nothing written`, r.status === 502 && r.body?.error === 'check_failed' && !seatOf(HOME_A, 'friend@else.example'), JSON.stringify(r));
}
{
  reset(world()); noColumn = true;   // the code went out before APPLY-0610
  for (const a of db.tables.presence_agencies) delete a.home_site_id;   // and the rows have no such column
  const m = await resolveAgencyMember('jwt-admin');
  const own = await SH.studioOwnSite(AG_A);
  giveSeat(HOME_A, 'admin@pine.example', 'business_owner', uid(2));
  const r = await add('jwt-admin', HOME_A, { email: 'friend@else.example', role: 'business_staff' }, HOME_A);
  ok('9: before the database step, a member still signs in, and the guess stands in for the home', !!m && m.agency_id === AG_A && (m.home_site_id ?? null) === null && own.ok && own.site?.id === HOME_A && r.status === 403 && r.body?.error === 'owner_only', JSON.stringify([m && m.agency_id, own, r.status]));
}

// ═══ the handover of a studio's home ═══
{
  reset(world());
  demote('owner@pine.example');   // the first owner, made an Admin: still owns the site by its record, no longer an Owner of the studio
  const r = await read(await TR.handleTransferStart(post({ email: 'buyer@else.example', keep_owner: false }), 'jwt-owner', site(HOME_A), person('jwt-owner'), {}));
  ok('10: the first owner who is no longer an Owner of the studio can’t hand its home to anyone', r.status === 403 && r.body?.error === 'studio_home' && !db.tables.presence_site_transfers.length, JSON.stringify(r));
  db.tables.presence_site_transfers.push({ id: 'e0e0e0e0-0000-4000-8000-000000000001', site_id: HOME_A, client_id: CL.a, from_email: 'owner@pine.example', to_email: 'buyer@else.example', status: 'asked_new_owner', keep_old: false, started_by: 'owner@pine.example', side: 'owner', created_at: '2026-12-19T17:00:00Z', expires_at: '2026-12-26T17:00:00Z' });
  const c = await read(await TR.handleTransferCancel('jwt-owner', site(HOME_A), person('jwt-owner'), {}));
  ok('11: …nor stop one there', c.status === 403 && c.body?.error === 'studio_home' && db.tables.presence_site_transfers[0].status === 'asked_new_owner', JSON.stringify(c));
}
{
  reset(world());
  db.tables.presence_agency_clients.push({ site_id: HOME_A, agency_id: AG_B, status: 'active' });   // as if another studio had it on its list (0610 refuses this now)
  const oak = await resolveAgencyMember('jwt-oak');
  const r = await read(await TR.handleTransferStart(post({ email: 'buyer@else.example' }), 'jwt-oak', site(HOME_A), { ...person('jwt-oak'), scope: { site_id: HOME_A, name: 'Pine Studio' } }, {}));
  ok('12: a studio inside the site can’t ask for a studio’s home to be handed over', !!oak && r.status === 403 && r.body?.error === 'studio_home' && !db.tables.presence_site_transfers.length, JSON.stringify(r));
}
{
  reset(world());
  db.failMethod.set('presence_agencies', 'GET');   // the home on record can't be read
  const s = await list('jwt-owner', HOME_A);
  db.failMethod.delete('presence_agencies');
  ok('13: when the check fails, the People sheet offers no handover', s.status === 200 && s.body?.studio_home_checked === false && s.body?.can_transfer === null, JSON.stringify([s.status, s.body?.studio_home_checked, s.body?.can_transfer]));
}
// ═══ platform staff may change the people on a studio's home ═══
{
  reset(world());
  const pat = giveSeat(HOME_A, 'pat@pine.example', 'business_staff', uid(3));
  const r = await revoke('jwt-staff', HOME_A, pat.id, null, staff());
  const s = await list('jwt-staff', HOME_A, null, staff());
  ok('14: platform staff remove a seat on a studio’s home (a leaked one, say), and the sheet says they may', r.status === 200 && seatOf(HOME_A, 'pat@pine.example').status === 'revoked' && s.body?.studio_home?.can_change === true, JSON.stringify([r, s.body?.studio_home]));
  const rv = await add('jwt-staff', HOME_A, { email: 'jo@review.example', role: 'client_reviewer' }, null, staff());
  ok('15: …but no Reviewer there, from them either', rv.status === 400 && rv.body?.error === 'shared_site' && !seatOf(HOME_A, 'jo@review.example'), JSON.stringify(rv));
}

// ═══ a studio's home is never put on a client list ═══
{
  reset(world());
  const other = await claimPortfolioSite(AG_B, HOME_A, 'owner@oak.example');
  const own = await claimPortfolioSite(AG_A, HOME_A, 'owner@pine.example');
  ok('16: another studio can’t put a studio’s home on its client list, and nor can its own studio', other === 'is_home' && own === 'is_home' && !db.tables.presence_agency_clients.some((l) => l.site_id === HOME_A), JSON.stringify([other, own, db.tables.presence_agency_clients]));
  const fine = await claimPortfolioSite(AG_A, OTHER, 'owner@pine.example');
  ok('17: …a business that isn’t a home is still added as before', fine === 'linked' && db.tables.presence_agency_clients.some((l) => l.site_id === OTHER && l.agency_id === AG_A), fine);
  db.failMethod.set('presence_agencies', 'GET');
  const failed = await claimPortfolioSite(AG_A, BOB_BIZ, 'owner@pine.example');
  db.failMethod.delete('presence_agencies');
  ok('18: …and when the home check can’t be read, nothing is added', failed === 'failed' && !db.tables.presence_agency_clients.some((l) => l.site_id === BOB_BIZ), failed);
}

// ═══ "the studio" of a client site and a teammate's alerts come from the home (item 788) ═══
{
  reset(world());
  giveSeat(OTHER, 'owner@pine.example', 'business_staff', uid(1), '2025-06-01T00:00:00Z');   // the first owner helps at a friend's shop: their oldest seat
  const s = await studioSiteFor(C1);
  ok('19: a client site with no project link finds its studio’s home, never the owner’s oldest seat', s === HOME_A, String(s));
  const mate = await teammateAddress(BOB_BIZ, uid(3));
  const home = await teammateAddress(HOME_A, uid(3));
  ok('20: a teammate’s alert goes to them only for the studio’s home, never for a second Owner’s own business', mate === null && home?.email === 'pat@pine.example', JSON.stringify([mate, home]));
}

// ═══ the member read carries the home; /agency/me says whether it opens for them ═══
{
  reset(world());
  const m = await resolveAgencyMember('jwt-admin');
  ok('21: a member carries the studio’s home', m?.home_site_id === HOME_A, JSON.stringify(m));
  const me = await agencyGet('jwt-owner', '/agency/me?home=1');
  const bob = await agencyGet('jwt-bob', '/agency/me?home=1');
  giveSeat(HOME_A, 'bob@pine.example', 'business_owner', uid(4));
  const bobSeat = await agencyGet('jwt-bob', '/agency/me?home=1');
  const plain = await agencyGet('jwt-owner', '/agency/me');
  ok('22: /agency/me?home=1 names the home: the owner of record opens it as theirs; without ?home=1 nothing more is read', me.status === 200 && me.body?.data?.home?.site_id === HOME_A && me.body.data.home.mine === true && me.body.data.home.name === 'Pine Studio' && plain.status === 200 && !('home' in (plain.body?.data || {})), JSON.stringify([me.body?.data?.home, plain.body?.data]));
  ok('23: …a second Owner with no seat there is told it doesn’t open for them yet, and one with a Co-owner seat is told it does', bob.body?.data?.home?.mine === false && bob.body.data.home.seat === null && bobSeat.body?.data?.home?.seat === 'business_owner', JSON.stringify([bob.body?.data?.home, bobSeat.body?.data?.home]));
}

// ═══ a new studio is made with its home on record ═══
{
  const { handleAdmin } = await import('../../supabase/functions/presence/routes/admin.ts');
  reset({ presence_agencies: [], presence_agency_members: [], clients: [], contacts: [], presence_entitlements: [], presence_sites: [], ops_errors: [], presence_agency_clients: [] });
  const res = await handleAdmin(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ name: 'Elm Studio', owner_email: 'owner@elm.example' }) }), '/admin/agencies', 'POST', { kind: 'staff', userId: uid(9), email: 'help@platform.example' }, {});
  const body = await res.json().catch(() => null);
  const ag = db.tables.presence_agencies[0];
  ok('24: a studio made by the platform has its own site as its home, on record', res.status === 200 && !!body?.data?.site_id && ag?.home_site_id === body.data.site_id, JSON.stringify([res.status, body, ag]));
  // builder item 1363: its owner's invitation opens the sign-in page, any day and however often. It held a link that works once, and a
  // company's mail filter, which opens every link to check it, used that up first
  const mail = mails.find((m) => String([].concat(m.to)[0]) === 'owner@elm.example'), links = [...String(mail?.html || '').matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  ok('24b: its owner’s invitation opens the studio’s sign-in page with their email filled in, and holds no link that works once', body?.data?.invited === true && links.some((l) => /\/studio\.html#email=owner%40elm\.example$/.test(l)) && !links.some((l) => /auth\/v1|token=|set-password/.test(l)) && /Email me a code/.test(mail.html), JSON.stringify([body, links]));
}

// ═══ review of PR 711 ═══
{ // S3: before both packs, whichever missing column the database names first
  reset(world()); noBoth = true;
  for (const a of db.tables.presence_agencies) delete a.home_site_id;
  const m = await resolveAgencyMember('jwt-admin');
  ok('25 (S3): with neither new column there yet, a member still signs in, whichever the database names first', !!m && m.agency_id === AG_A, JSON.stringify(m));
}
{ // S2: Download everything on a home with no home on record, from a Staff seat given there
  reset(world({ home: false }));
  giveSeat(HOME_A, 'books@ledger.example', 'business_staff', uid(9));
  const { handleSalesExport } = await import('../../supabase/functions/presence/routes/sales_export.ts');
  const r = await handleSalesExport(site(HOME_A), { kind: 'client', userId: uid(9), email: 'books@ledger.example', jwt: 'jwt-staff', member: { site_id: HOME_A, role: 'business_staff' } }, {});
  ok('26 (S2): a Staff seat on a studio’s own site can’t download everything, with or without the home on record', r.status === 403, String(r.status));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THE STUDIO'S HOME ON RECORD (builder 783b): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
