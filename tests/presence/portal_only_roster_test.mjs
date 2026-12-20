// ── The studio's customer list words a portal-only workspace as no website (review 05 #2, PR 718 review item 1) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_only_roster_test.mjs
// GET /studio/customers gives each customer their website's word by the one live rule (sales item 299). A
// workspace made only for a customer's portal (builder 615, migration 0394) has no website, so it gets no word.
// The read that finds those workspaces asked presence_service_links for portal_only, a column it doesn't have
// (portal_only is on presence_agency_clients, 0394), so production refused it every time, the set was always
// empty, and every portal-only customer read "Hosted elsewhere". Now it reads the studio's list; a read that
// fails is unknown, and a workspace that could be portal-only then gets no word rather than a wrong one.
// Drives the real handler on the in-memory PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const UID = '33333333-3333-4333-8333-333333333333';
const W1 = '44444444-4444-4444-8444-444444444441', W2 = '44444444-4444-4444-8444-444444444442', W3 = '44444444-4444-4444-8444-444444444443';
const C1 = '55555555-5555-4555-8555-555555555551', C2 = '55555555-5555-4555-8555-555555555552', C3 = '55555555-5555-4555-8555-555555555553';
const P1 = '66666666-6666-4666-8666-666666666661', P2 = '66666666-6666-4666-8666-666666666662', P3 = '66666666-6666-4666-8666-666666666663';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const { handleStudioCustomers } = await import('../../supabase/functions/presence/routes/client_delivery.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const watched = (id, client_id, custom_domain = null) => ({ id, client_id, edition: 'monitor', status: 'ready', last_published_at: null, custom_domain, netlify_site_id: null, offline_at: null, uptime_fail_streak: 0 });
const world = () => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }, watched(W1, C1), watched(W2, C2, 'shop.example'), watched(W3, C3)],
  presence_service_links: [[P1, C1, W1], [P2, C2, W2], [P3, C3, W3]].map(([project_id, customer_client_id, customer_site_id], i) => ({ id: `l${i}`, agency_site_id: STUDIO, project_id, customer_client_id, customer_site_id, status: 'active', created_at: `2026-12-0${i + 1}T00:00:00Z` })),
  // W1 was made only for its customer's portal (Invite to their portal); W2 and W3 are websites on Sites
  presence_agency_clients: [{ site_id: W1, agency_id: 'ag1', status: 'active', portal_only: true }, { site_id: W2, agency_id: 'ag1', status: 'active', portal_only: false }, { site_id: W3, agency_id: 'ag1', status: 'active', portal_only: false }],
  clients: [{ id: C1, name: 'Portal Only Sample' }, { id: C2, name: 'Shop Sample' }, { id: C3, name: 'No Address Sample' }],
  presence_projects: [P1, P2, P3].map((id, i) => ({ id, site_id: STUDIO, name: `Project ${i + 1}`, status: 'active', deleted_at: null })),
  presence_support_requests: [],
});
const roster = async () => {
  const r = await quiet(() => handleStudioCustomers(new Request('https://fn.test/studio/customers'), 'jwt-owner', site, owner, {}));
  const body = await r.json();
  return { status: r.status, byClient: Object.fromEntries((body.data || []).map((row) => [row.client_id, row])) };
};

{
  db.reset(world());
  const { status, byClient } = await roster();
  ok('the list answers, one row per customer', status === 200 && Object.keys(byClient).length === 3, JSON.stringify(Object.keys(byClient)));
  ok('a workspace made only for their portal has no website word (never "Hosted elsewhere")', byClient[C1] && byClient[C1].site_words === undefined, JSON.stringify(byClient[C1]));
  ok('a website on its own host with a domain reads "Hosted elsewhere"', byClient[C2]?.site_words === 'Hosted elsewhere', JSON.stringify(byClient[C2]));
  ok('a website on its own host with no address yet, on Sites, reads "Hosted elsewhere" too', byClient[C3]?.site_words === 'Hosted elsewhere', JSON.stringify(byClient[C3]));
  ok('the portal-only read asks the studio’s list, by site, never the links table', db.log.some((e) => /presence_agency_clients/.test(String(e.path || e.url || e)) && /portal_only=is\.true/.test(String(e.path || e.url || e))) && !db.log.some((e) => /presence_service_links[^ ]*portal_only/.test(String(e.path || e.url || e))), JSON.stringify(db.log.slice(-6)));
}
{
  db.reset(world());
  db.failMethod.set('presence_agency_clients', 'GET');
  const { status, byClient } = await roster();
  db.failMethod.delete('presence_agency_clients');
  ok('the read failing: the list still answers', status === 200 && Object.keys(byClient).length === 3);
  ok('…and a workspace that could be portal-only gets no word, never a wrong one', byClient[C1]?.site_words === undefined && byClient[C3]?.site_words === undefined, JSON.stringify([byClient[C1], byClient[C3]]));
  ok('…while one with a domain of its own still reads "Hosted elsewhere"', byClient[C2]?.site_words === 'Hosted elsewhere');
}

console.log(`\n════ PORTAL-ONLY WORKSPACES ON THE CUSTOMER LIST (review 05 #2): ${pass}/${pass + fail} PASSED ════`);
if (fail) { console.log('Failed:\n - ' + failed.join('\n - ')); Deno.exit(1); }
