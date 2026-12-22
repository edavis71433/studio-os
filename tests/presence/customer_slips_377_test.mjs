// ── Six small slips with customers, the server's part (sales item 377) ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_slips_377_test.mjs
// · Add a customer with another customer's sign-in email said "nothing new was made", yet added the person typed to
//   that customer's people. Nobody is made now; someone already in the contacts is still linked.
// · A customer's page is sent everyone there with their Good to know (only the first person's could be seen), and the
//   deals still open, which a Delete leaves on the board.
// The page's part is tests/e2e/customer-slips-dec21.spec.ts. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), ME = id('d', 1), CUST = id('d', 2), LINK = id('e', 1), PROJ = id('b', 1), UID = id('f', 1);
const db = installFakePostgrest({ columns: true, users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': SITE } });
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const C = await import('../../supabase/functions/presence/routes/customers.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: ME, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const person = (n, over) => ({ id: id('c', n), site_id: SITE, client_id: CUST, name: '', email: '', phone: '', company: '', notes: '', good_to_know: '', deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, ...over });
const reset = (contacts, deals = []) => db.reset({
  clients: [{ id: ME, name: 'Studio', email: 'owner@studio.test', status: 'active' }, { id: CUST, name: 'Harbor Bakery', email: 'ivy@harbor.example', status: 'active' }],
  presence_sites: [site], presence_service_links: [{ id: LINK, agency_site_id: SITE, customer_client_id: CUST, customer_site_id: null, project_id: PROJ, status: 'active' }],
  presence_projects: [{ id: PROJ, site_id: SITE, name: 'Harbor Bakery', status: 'active', deleted_at: null }],
  presence_contacts: contacts, presence_deals: deals, presence_proposals: [], presence_customer_agency: [], presence_agency_clients: [], presence_settings: [], presence_contact_submissions: [], presence_portal_invites: [],
});
const add = async (b) => res(await S.handleSalesAddCustomer(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify(b) }), site, owner, {}));
const people = () => db.tables.presence_contacts.map((p) => p.name);
const read = async () => (await res(await C.handleCustomerRead(site, owner, CUST, {}))).body?.data;

// ═══ Add a customer with someone else's sign-in email ═══
reset([person(1, { name: 'Ivy Moss', email: 'orders@harbor.example' })]);
const a = await add({ email: 'ivy@harbor.example', name: 'Terry Typed', business_name: 'Another Shop' });
ok('the answer says whose email it is', a.status === 200 && a.body?.data?.connected === true && a.body?.data?.name === 'Harbor Bakery', JSON.stringify(a));
ok('…and nobody new is on their people: "nothing new was made" is true', JSON.stringify(people()) === '["Ivy Moss"]', JSON.stringify(people()));
reset([person(1, { name: 'Ivy Moss', email: 'ivy@harbor.example', client_id: null })]);
await add({ email: 'ivy@harbor.example', name: 'Terry Typed' });
ok('someone already in the contacts with that email is linked to them, as before', db.tables.presence_contacts.length === 1 && db.tables.presence_contacts[0].client_id === CUST && people()[0] === 'Ivy Moss', JSON.stringify(db.tables.presence_contacts));

// ═══ their page: everyone's note, and the open deals ═══
const deal = (n, over) => ({ id: id('b', 10 + n), site_id: SITE, title: 'Deal ' + n, stage: 'proposal', converted_client_id: null, contact_id: null, retainer: null, deleted_at: null, created_at: `2026-11-1${n}T00:00:00Z`, ...over });
reset([person(1, { name: 'Ivy Moss', good_to_know: 'Likes texts.' }), person(2, { name: 'Sam Lee', email: 'sam@harbor.example', good_to_know: 'Pays by check.' }), person(3, { name: 'Gone', deleted_at: '2026-11-04T00:00:00Z' }), person(4, { name: 'Someone else', client_id: null })],
  [deal(1, { title: 'New website', contact_id: id('c', 2) }), deal(2, { title: 'Care plan', converted_client_id: CUST, stage: 'lead' }), deal(3, { title: 'Won one', converted_client_id: CUST, stage: 'won' }), deal(4, { title: 'Lost one', contact_id: id('c', 1), stage: 'lost' }), deal(5, { title: 'Not theirs', contact_id: id('c', 4) })]);
const d = await read();
ok('everyone there is sent, oldest first, each with their Good to know', JSON.stringify((d?.people || []).map((p) => [p.name, p.good_to_know])) === '[["Ivy Moss","Likes texts."],["Sam Lee","Pays by check."]]', JSON.stringify(d?.people));
ok('…the first person stays the first person', d?.person?.name === 'Ivy Moss');
ok('their open deals are sent, and only those', JSON.stringify((d?.open_deals || []).map((x) => x.title)) === '["New website","Care plan"]', JSON.stringify(d?.open_deals));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
