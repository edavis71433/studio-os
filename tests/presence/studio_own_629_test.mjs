// ── Builder 629: a site can be marked as the studio's own, and client lists, counts and invites leave it out ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_own_629_test.mjs
// Drives the real handlers on the in-memory PostgREST. Sites still lists the marked site and the plan
// still counts it; taking the mark off puts everything back.
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';
const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const OWN = 'bbbbbbbb-0000-4000-8000-000000000001', OWN_CLIENT = 'bbbbbbbb-0000-4000-8000-000000000002';
const HOSTED = 'cccccccc-0000-4000-8000-000000000001', HOSTED_CLIENT = 'cccccccc-0000-4000-8000-000000000002';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const { handleAgency, forgetAgencyReads } = await import('../../supabase/functions/presence/agency/routes.ts');
const { handleAnalyticsPortfolio } = await import('../../supabase/functions/presence/routes/analytics.ts');
const D = await import('../../supabase/functions/presence/routes/client_delivery.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AG, member_id: MEMBER, email: owner.email, role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const link = (id) => ({ site_id: id, agency_id: AG, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z', portal_only: false, studio_own: false });
db.reset({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }, { id: OWN, client_id: OWN_CLIENT, edition: 'presence', status: 'draft' }, { id: HOSTED, client_id: HOSTED_CLIENT, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z' }],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: owner.email, status: 'active' }, { id: OWN_CLIENT, name: 'Bright Studio main site', status: 'active' }, { id: HOSTED_CLIENT, name: 'Harbor Dental', status: 'active' }],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: owner.email, role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: [link(OWN), link(HOSTED)],
  presence_service_links: [OWN, HOSTED].map((s, n) => ({ id: `dddddddd-0000-4000-8000-00000000000${n}`, agency_site_id: STUDIO, project_id: null, customer_client_id: s === OWN ? OWN_CLIENT : HOSTED_CLIENT, customer_site_id: s, status: 'active', created_at: '2026-11-01T00:00:00Z' })),
  presence_projects: [], presence_contacts: [], presence_identity: [], presence_support_requests: [], presence_settings: [], presence_visits: [], presence_entitlements: [], presence_customer_agency: [],
});
const agency = async (method, path, body, who = member) => {
  forgetAgencyReads(AG);
  const r = await handleAgency(new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: body ? JSON.stringify(body) : undefined }), path.split('?')[0], method, who, owner, {});
  return { status: r.status, body: await r.json() };
};
const see = async () => {
  const pf = (await agency('GET', '/agency/portfolio')).body, portal = (await agency('GET', '/agency/portal/overview')).body.data;
  const sites = (await agency('GET', '/agency/sites')).body, reports = (await agency('GET', '/agency/monthly-reports')).body.data;
  forgetAgencyReads(AG);
  const an = (await (await handleAnalyticsPortfolio('jwt-owner', {})).json()).data;
  const cust = (await (await D.handleStudioCustomers(new Request('https://fn.test/x'), 'jwt-owner', { id: STUDIO, client_id: STUDIO_CLIENT }, owner, {})).json()).data;
  return {
    home: pf.data.map((r) => r.site_id), counts: pf.counts, customers: cust.map((c) => c.customer_site_id), portal: portal.clients.map((c) => c.site_id), noPortal: portal.no_portal.length,
    analytics: JSON.stringify(an).includes(OWN), reports: reports.rows.map((r) => r.site_id),
    sites: sites.data.map((s) => s.site_id).sort(), row: sites.data.find((s) => s.site_id === OWN), room: sites.room.used,
  };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const before = await see();
ok('before: it is counted and listed as a client', before.home.length === 2 && before.customers.length === 2 && before.portal.includes(OWN) && same(before.counts, { customers: 2, sites: 2 }) && before.reports.length === 2 && before.row.studio_own === false, JSON.stringify(before));
const support = await agency('PATCH', `/agency/clients/${OWN}`, { studio_own: true }, { ...member, role: 'support' });
ok('someone who can’t manage clients can’t mark it', support.status === 403 && db.tables.presence_agency_clients[0].studio_own === false);
const marked = await agency('PATCH', `/agency/clients/${OWN}`, { studio_own: true });
ok('marking it saves', marked.status === 200 && marked.body.data.studio_own === true && db.tables.presence_agency_clients[0].studio_own === true && db.tables.presence_agency_clients[1].studio_own === false, JSON.stringify(marked));
const after = await see();
ok('Home’s list and its counts leave it out', same(after.home, [HOSTED]) && same(after.counts, { customers: 1, sites: 1 }), JSON.stringify(after));
ok('Customers leaves it out', same(after.customers, [HOSTED]), JSON.stringify(after.customers));
ok('Client portal leaves it out, under either heading, so there is no Invite', same(after.portal, [HOSTED]) && after.noPortal === 0, JSON.stringify(after));
ok('…and asking for it by its address finds no client', (await agency('GET', `/agency/portal/people/${OWN}`)).status === 404);
ok('Analytics leaves it out', after.analytics === false);
ok('Monthly reports leaves it out', same(after.reports, [HOSTED]), JSON.stringify(after.reports));
ok('Sites still lists it, as the studio’s own with no owner to invite, and the plan still counts it', same(after.sites, before.sites) && after.row.studio_own === true && after.row.no_owner === false && after.room === before.room, JSON.stringify(after.row));
await agency('PATCH', `/agency/clients/${OWN}`, { status: 'archived' });
const arch = await agency('GET', '/agency/portfolio?archived=true');
ok('archived, it is on the Archived list, where it can be restored', same(arch.body.data?.map((r) => r.site_id), [OWN]), JSON.stringify(arch.body));
await agency('PATCH', `/agency/clients/${OWN}`, { status: 'active' });
await agency('PATCH', `/agency/clients/${OWN}`, { studio_own: false });
ok('taking the mark off puts it all back', same(await see(), before));
console.log(`\n════ THE STUDIO'S OWN SITE (builder 629): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
