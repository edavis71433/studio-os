// ── Sales item 299 (Nov 30 test): small fixes on Home, Customers, search and Analytics ─
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_299_test.mjs
// The server's halves, driven through the real handlers. The pages' halves are tests/e2e/sales-299.spec.ts.
//  · a client hosted elsewhere read "Complete" on Customers (their project) and "Hosted elsewhere" on
//    Home (their website): the customers list now sends each website's word, by Home's one rule
//  · the quick search found a customer, their person and their project but never their website: the
//    platform's owner is staff, and staff searched without websites, even on their own studio
// Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222', OTHER = '44444444-4444-4444-8444-444444444444';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const C1 = 'c1c1c1c1-0000-4000-8000-000000000001', WS1 = 'c1c1c1c1-0000-4000-8000-000000000002', P1 = 'c1c1c1c1-0000-4000-8000-000000000004';
const C2 = 'c2c2c2c2-0000-4000-8000-000000000001', WS2 = 'c2c2c2c2-0000-4000-8000-000000000002', P2 = 'c2c2c2c2-0000-4000-8000-000000000004';
const C3 = 'c3c3c3c3-0000-4000-8000-000000000001', WS3 = 'c3c3c3c3-0000-4000-8000-000000000002', P3 = 'c3c3c3c3-0000-4000-8000-000000000004';
const C4 = 'c4c4c4c4-0000-4000-8000-000000000001', P4 = 'c4c4c4c4-0000-4000-8000-000000000004';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const { handleStudioCustomers } = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const CRM = await import('../../supabase/functions/presence/routes/crm.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const studio = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const staff = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };   // the platform's owner, who also owns the studio
const cors = {};
const req = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'GET', headers: { 'x-dds-user-jwt': 'jwt-owner' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const link = (project_id, customer_client_id, customer_site_id, extra = {}) => ({ id: crypto.randomUUID(), agency_site_id: STUDIO, project_id, customer_client_id, customer_site_id, status: 'active', created_at: '2026-11-01T00:00:00Z', ...extra });
db.reset({
  presence_sites: [
    { id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' },
    { id: WS1, client_id: C1, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z', custom_domain: null },
    { id: WS2, client_id: C2, edition: 'monitor', status: 'draft', custom_domain: 'quill-books.example' },
    { id: WS3, client_id: C3, edition: 'monitor', status: 'draft', custom_domain: null },
    { id: OTHER, client_id: 'dddddddd-0000-4000-8000-000000000009', edition: 'presence', status: 'live' },
  ],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio' }, { id: C1, name: 'Greenway Gardens', email: 'hi@greenway.example' }, { id: C2, name: 'Quill Books' }, { id: C3, name: 'Portal Only Co' }, { id: C4, name: 'No Site Yet' }],
  presence_identity: [{ site_id: WS1, business_name: 'Greenway Gardens' }, { site_id: WS2, business_name: 'Quill Books' }, { site_id: STUDIO, business_name: 'Bright Studio' }],
  presence_projects: [P1, P2, P3, P4].map((id, i) => ({ id, site_id: STUDIO, name: ['Garden site', 'Bookshop care', 'Portal', 'Logo'][i], status: i === 1 ? 'complete' : 'active', deleted_at: null })),
  presence_service_links: [link(P1, C1, WS1), link(P2, C2, WS2), link(P3, C3, WS3), link(P4, C4, null)],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  // PR 718 review (05 #2): portal_only lives on the studio's list (0394), never on the links
  presence_agency_clients: [{ site_id: WS1, agency_id: AG, status: 'active' }, { site_id: WS2, agency_id: AG, status: 'active' }, { site_id: WS3, agency_id: AG, status: 'active', portal_only: true }],
  presence_support_requests: [], presence_contacts: [], presence_deals: [], presence_invoices: [], presence_form_submissions: [],
});

// ═══ Customers: each website's own word, as Home says it ═══
{
  const r = await res(await handleStudioCustomers(req('/studio/customers'), 'jwt-owner', studio, staff, cors));
  const by = Object.fromEntries((r.body?.data || []).map((c) => [c.client_id, c]));
  ok('the list loads', r.status === 200 && Object.keys(by).length === 4, JSON.stringify(r.body));
  ok('hosted elsewhere: the project says Complete, the website says Hosted elsewhere', by[C2]?.status === 'complete' && by[C2]?.site_words === 'Hosted elsewhere', JSON.stringify(by[C2]));
  ok('a live site says Live', by[C1]?.site_words === 'Live', JSON.stringify(by[C1]));
  ok('a workspace only for their portal has no website to word, as Home says "No website yet"', by[C3] && !('site_words' in by[C3]), JSON.stringify(by[C3]));
  ok('a customer with no site has no word', by[C4] && !('site_words' in by[C4]));
}

// ═══ the quick search finds the studio's websites for its owner, who is also staff ═══
{
  const search = async (q, site = studio) => res(await CRM.handleCrmSearch(new Request(`https://fn.test/functions/v1/presence/crm/search?q=${encodeURIComponent(q)}`), 'jwt-owner', site, staff, cors));
  const own = await search('greenway');
  const sites = (own.body?.data?.results || []).filter((x) => x.group === 'websites');
  ok('on their own studio: "greenway" finds the website too', own.status === 200 && sites.some((x) => x.label === 'Greenway Gardens' && x.href === `/presence.html?client=${WS1}`), JSON.stringify(own.body?.data?.results?.map((x) => [x.group, x.label])));
  ok('…with its word: Live', sites.some((x) => x.label === 'Greenway Gardens' && /Live/.test(String(x.sub))));
  const away = await search('greenway', { id: OTHER, client_id: 'dddddddd-0000-4000-8000-000000000009', status: 'live', edition: 'presence' });
  ok('staff on another studio still search without its websites', away.status === 200 && !(away.body?.data?.results || []).some((x) => x.group === 'websites'), JSON.stringify(away.body?.data?.results?.map((x) => [x.group, x.label])));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
