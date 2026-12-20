// ── Builder 783c: studio settings and studio lookups use the home (Dec 19 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_home_783c_test.mjs
// The studio's settings are kept on its home (783b's presence_agencies.home_site_id), the same site for every
// teammate, so the menu is the team's. Home's Needs you takes the studio's own rows (money, deals, requests,
// its Inbox) only for the roles that reach its whole book, and the badge's kept total is per reach.
// Drives agency/routes.ts on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-19T18:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const AG_A = 'a7a7a7a7-0000-4000-8000-000000000001';
const HOME_A = '5a5a5a5a-0000-4000-8000-000000000001', C1 = 'c1c1c1c1-0000-4000-8000-000000000001';
const CL = { a: 'cc000000-0000-4000-8000-00000000000a', c1: 'cc000000-0000-4000-8000-00000000000d' };
const uid = (n) => `0e000000-0000-4000-8000-00000000000${n}`;
const USERS = { 'jwt-owner': { id: uid(1), email: 'owner@pine.example' }, 'jwt-admin': { id: uid(2), email: 'admin@pine.example' }, 'jwt-pat': { id: uid(3), email: 'pat@pine.example' } };
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': HOME_A } });
const { handleAgency, keptStudioNeedsTotal, forgetKeptNeeds } = await import('../../supabase/functions/presence/agency/routes.ts');
const { resolveAgencyMember, forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');

const site = (id, cid) => ({ id, client_id: cid, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: '2026-12-01T00:00:00Z' });
const world = () => ({
  presence_agencies: [{ id: AG_A, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: HOME_A }],
  presence_agency_members: [
    { id: '1d000000-0000-4000-8000-000000000001', agency_id: AG_A, email: 'owner@pine.example', role: 'owner', status: 'active', user_id: uid(1), created_at: '2026-01-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000002', agency_id: AG_A, email: 'admin@pine.example', role: 'admin', status: 'active', user_id: uid(2), created_at: '2026-02-01T00:00:00Z' },
    { id: '1d000000-0000-4000-8000-000000000003', agency_id: AG_A, email: 'pat@pine.example', role: 'designer', status: 'active', user_id: uid(3), created_at: '2026-03-01T00:00:00Z' },
  ],
  presence_agency_clients: [{ site_id: C1, agency_id: AG_A, status: 'active', created_at: '2026-06-01T00:00:00Z' }],
  // the Designer works on the client's website through a Designer seat there
  presence_site_members: [{ id: 'f0000000-0000-4000-8000-000000000001', site_id: C1, email: 'pat@pine.example', role: 'designer', status: 'active', user_id: uid(3), can_publish: false, created_at: '2026-06-02T00:00:00Z' }],
  clients: [{ id: CL.a, name: 'Pine Studio', email: 'owner@pine.example', contact_id: null }, { id: CL.c1, name: 'Harbor Dental', email: 'dana@harbor.example', contact_id: null }],
  presence_sites: [site(HOME_A, CL.a), site(C1, CL.c1)],
  presence_identity: [{ site_id: HOME_A, business_name: 'Pine Studio' }, { site_id: C1, business_name: 'Harbor Dental' }],
  presence_reserved: [],
  presence_deals: [{ id: 'de000000-0000-4000-8000-000000000001', site_id: HOME_A, title: 'Harbor refit', stage: 'proposal', next_step: 'Call them', next_step_at: '2026-12-01T00:00:00Z', deleted_at: null, created_at: '2026-11-01T00:00:00Z' }],
  presence_invoices: [{ id: 'e1000000-0000-4000-8000-000000000001', site_id: C1, status: 'open', amount_cents: 50000, due_at: '2026-12-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z' }],
  presence_support_requests: [], presence_service_links: [], presence_publishes: [], presence_connections: [], presence_plan_notices: [], presence_needs_snoozes: [],
  presence_scheduled_publishes: [], presence_locations: [], presence_appointments: [], presence_form_submissions: [], presence_project_events: [], presence_projects: [],
});
const P = (jwt) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't' });
const call = async (jwt, method, path, body) => {
  const m = await resolveAgencyMember(jwt);
  const req = new Request('http://stub.local' + path, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const r = await handleAgency(req, path.split('?')[0], method, m, P(jwt), {});
  return { status: r.status, body: await r.json().catch(() => null) };
};
const reset = () => { db.reset(world()); forgetAgencyMembers(); forgetWhoAsks(); forgetKeptNeeds(); };

// ═══ the menu is the team's, kept on the home ═══
{
  reset();
  const put = await call('jwt-owner', 'PUT', '/agency/nav', { hidden: ['inbox'] });
  const admin = await call('jwt-admin', 'GET', '/agency/nav');
  ok('1: the owner hides a menu area, and an Admin reads the same menu, from the studio’s home', put.status === 200 && admin.status === 200 && JSON.stringify(admin.body?.data?.hidden || admin.body?.data) .includes('inbox'), JSON.stringify([put, admin]));
  const pat = await call('jwt-pat', 'GET', '/agency/nav');
  ok('2: …and so does a Designer, though their own seat is on a client’s site', pat.status === 200 && JSON.stringify(pat.body?.data?.hidden || pat.body?.data).includes('inbox'), JSON.stringify(pat));
}

// ═══ Home's Needs you: the studio's own rows for the whole-book roles only ═══
{
  reset();
  await call('jwt-owner', 'GET', '/agency/needs-you?fresh=1');
  // round ten (home-r10): the kept total is per reader too (their own to-dos are on it), so each is asked for with the reader;
  // the owner's own reader asked at a Designer's reach still has nothing
  ok('3: with only the owner’s list worked out, a Designer’s page has no kept total to show (the badge is kept per reach)', !!keptStudioNeedsTotal(AG_A, 'owner', uid(1)) && keptStudioNeedsTotal(AG_A, 'designer', uid(3)) === null && keptStudioNeedsTotal(AG_A, 'designer', uid(1)) === null, JSON.stringify([keptStudioNeedsTotal(AG_A, 'owner', uid(1)), keptStudioNeedsTotal(AG_A, 'designer', uid(3))]));
  const seen = () => db.log.filter((c) => c.method === 'GET').map((c) => decodeURIComponent(c.url));
  db.log.length = 0;
  const pat = await call('jwt-pat', 'GET', '/agency/needs-you?fresh=1');
  const patReads = seen();
  ok('4: a Designer’s Home reads no money, deals or requests: not the home’s, and not those of the client site they hold a Designer seat on', pat.status === 200 && !patReads.some((u) => /presence_(deals|invoices|support_requests)\?/.test(u) && (u.includes(HOME_A) || u.includes(C1))), JSON.stringify(patReads.filter((u) => /presence_(deals|invoices|support_requests)\?/.test(u))));
  db.log.length = 0;
  const own = await call('jwt-owner', 'GET', '/agency/needs-you?fresh=1');
  const ownReads = seen();
  ok('5: the owner’s Home reads the studio’s deals on its home', own.status === 200 && ownReads.some((u) => u.startsWith('/rest/v1/presence_deals?') && u.includes(HOME_A)), JSON.stringify(ownReads.filter((u) => /presence_deals/.test(u))));
  db.log.length = 0;
  const admin = await call('jwt-admin', 'GET', '/agency/needs-you?fresh=1');
  ok('6: …and so does an Admin’s, from the same home', admin.status === 200 && seen().some((u) => u.startsWith('/rest/v1/presence_deals?') && u.includes(HOME_A)), JSON.stringify(seen().filter((u) => /presence_deals/.test(u))));
  const kOwner = keptStudioNeedsTotal(AG_A, 'owner', uid(1)), kDesigner = keptStudioNeedsTotal(AG_A, 'designer', uid(3));
  ok('7: each reach keeps its own total: the Designer’s counts no deal of the studio’s', !!kOwner && !!kDesigner && kDesigner.total < kOwner.total, JSON.stringify([kOwner, kDesigner]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ STUDIO SETTINGS ON THE HOME (builder 783c): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
