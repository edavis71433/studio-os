// ── Ten small slips with customers, the server's part (sales item 375) ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_slips_375_test.mjs
// · An invoice on a second deal for someone already a customer is named by the customer, not the deal's title.
// · Archiving one of a customer's two projects never says Build and Go live are done while the other is going.
// · A person can be added to a customer; a saved update can be deleted; Insights asks for a reply when one waits.
// The page's part is tests/e2e/customer-slips-375.spec.ts. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), ME = id('d', 1), CUST = id('d', 2), OTHER = id('d', 3), WEB = id('a', 2), UID = id('f', 1);
const db = installFakePostgrest({ columns: true, users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': SITE } });
const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const C = await import(`${P}/routes/customers.ts`);
const B = await import(`${P}/routes/broadcasts.ts`);
const { inquiriesInsight } = await import(`${P}/analytics/compose.ts`);
const { buildBusinessInsights } = await import(`${P}/lib/business_insights.ts`);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: ME, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const res = async (r) => ({ status: r?.status, body: await r?.json().catch(() => null) });
const person = (n, over) => ({ id: id('c', n), site_id: SITE, client_id: null, name: '', email: '', phone: '', company: '', notes: '', good_to_know: '', deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, ...over });
const link = (n, client, over) => ({ id: id('e', n), agency_site_id: SITE, customer_client_id: client, customer_site_id: null, project_id: null, status: 'active', created_at: `2026-11-0${n}T00:00:00Z`, ...over });
const deal = (n, over) => ({ id: id('b', 10 + n), site_id: SITE, title: 'Deal ' + n, stage: 'proposal', converted_client_id: null, converted_site_id: null, created_project_id: null, contact_id: null, retainer: null, deleted_at: null, created_at: `2026-11-1${n}T00:00:00Z`, ...over });
const proj = (n, status) => ({ id: id('b', n), site_id: SITE, name: 'Project ' + n, status, deleted_at: null });
const reset = (over = {}) => db.reset({
  clients: [{ id: ME, name: 'Studio', email: '', status: 'active' }, { id: CUST, name: 'Harbor Bakery', email: 'ivy@harbor.example', status: 'active' }, { id: OTHER, name: 'Blue Finch', email: '', status: 'active' }],
  presence_sites: [site], presence_service_links: [link(1, CUST), link(2, OTHER)], presence_projects: [], presence_contacts: [], presence_deals: [], presence_invoices: [], presence_proposals: [], presence_broadcasts: [],
  presence_customer_agency: [], presence_agency_clients: [], presence_settings: [], presence_portal_invites: [], ...over,
});
const post = (b) => new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify(b) });

// ═══ whose invoice it is ═══
const inv = (n, over) => ({ id: id('9', n), site_id: SITE, title: 'Website', amount_cents: 50000, due_date: '2026-12-01', status: 'open', stripe_url: 'https://pay.example/' + n, first_sent_at: '2026-11-20T00:00:00Z', link_gen: 1, created_at: '2026-11-20T00:00:00Z', deleted_at: null, payment_for: null, ...over });
reset({
  presence_contacts: [person(1, { name: 'Ivy Moss', email: 'ivy@harbor.example', client_id: CUST }), person(2, { name: 'New Lead' }), person(3, { name: 'Left', client_id: id('d', 9) }), person(4, { name: 'Fin Blue', email: 'fin@finch.example', client_id: OTHER })],
  presence_deals: [deal(1, { title: 'Second site', contact_id: id('c', 1) }), deal(2, { title: 'A first site', contact_id: id('c', 2) }), deal(3, { title: 'Old work', contact_id: id('c', 3) }), deal(4, { title: 'Next job', contact_id: id('c', 4) })],
  presence_invoices: [inv(1, { deal_id: deal(1).id }), inv(2, { deal_id: deal(2).id }), inv(3, { deal_id: deal(3).id }), inv(4, { deal_id: deal(4).id })],
});
const items = (await S.loadReceivables(site, '2026-11-22')).items;
const of = (n) => items.find((i) => i.id === id('9', n)) || {};
ok('an invoice on a customer’s second deal is that customer’s', of(1).client_id === CUST && Object.values(of(1)).includes('Harbor Bakery'), JSON.stringify(of(1)));
ok('…so is one for a customer nobody has invited yet', of(4).client_id === OTHER && Object.values(of(4)).includes('Blue Finch'), JSON.stringify(of(4)));
ok('…someone who isn’t a customer yet is still nobody’s', of(2).client_id === null, JSON.stringify(of(2)));
ok('…nor is someone tied to a customer the studio no longer has', of(3).client_id === null, JSON.stringify(of(3)));

// ═══ the path goes by the project still going ═══
const next = async () => (await res(await C.handleCustomerRead(site, owner, CUST, {}))).body?.data?.next_job;
const two = (a, b) => reset({ presence_service_links: [link(1, CUST, { project_id: id('b', 1) }), link(2, CUST, { project_id: id('b', 2) })], presence_projects: [proj(1, a), proj(2, b)] });
two('active', 'archived');
const n1 = await next();
ok('one of two projects archived: Build isn’t done while the other is going', n1 && n1.step !== 'lookafter' && !(n1.done || []).includes('build'), JSON.stringify(n1));
two('archived', 'complete');
const n2 = await next();
ok('…both finished: it moves on, as before', n2?.step === 'lookafter' || (n2?.done || []).includes('build'), JSON.stringify(n2));

// ═══ add a person to a customer ═══
const addTo = async (b, who = CUST) => res(await C.handleCustomerRoute(post(b), `/sales/customers/${who}/people`, 'POST', site, owner, {}));
reset({ presence_contacts: [person(1, { name: 'Ivy Moss', email: 'ivy@harbor.example', client_id: CUST }), person(2, { name: 'Sam Lee', email: 'sam@harbor.example' }), person(3, { name: 'Fin Blue', email: 'fin@finch.example', client_id: OTHER })] });
const people = () => db.tables.presence_contacts.filter((p) => p.client_id === CUST).map((p) => p.name);
const a1 = await addTo({ name: 'Pat Reed', email: 'Pat@harbor.example', phone: '555-0100' });
ok('someone new is saved as theirs', a1.status === 201 && people().includes('Pat Reed') && db.tables.presence_contacts.find((p) => p.name === 'Pat Reed')?.company === 'Harbor Bakery', JSON.stringify([a1, people()]));
const a2 = await addTo({ name: 'Samuel', email: 'sam@harbor.example' });
ok('someone already in the contacts is tied to them, under the name they had', a2.status === 200 && a2.body?.data?.name === 'Sam Lee' && people().includes('Sam Lee'), JSON.stringify(a2));
const a3 = await addTo({ name: 'Fin', email: 'fin@finch.example' });
ok('another customer’s person is never moved', a3.status === 409 && !people().includes('Fin Blue'), JSON.stringify(a3));
ok('a name is needed', (await addTo({ name: ' ', email: '' })).status === 422);
ok('only a customer of this studio’s', (await addTo({ name: 'X' }, id('d', 8))).status === 404);

// ═══ a saved update can go; one that went out stays ═══
const bc = (n, status, over) => ({ id: id('7', n), site_id: SITE, subject: 'News', body: 'Hi', audience: '', status, created_at: '2026-11-20T00:00:00Z', ...over });
reset({ presence_broadcasts: [bc(1, 'draft'), bc(2, 'sent'), bc(3, 'scheduled'), bc(4, 'draft', { site_id: WEB })] });
const del = async (n) => (B.handleBroadcastDelete ? (await B.handleBroadcastDelete(site, id('7', n), {})).status : 'no route');
ok('a saved update is deleted', await del(1) === 200 && !db.tables.presence_broadcasts.some((x) => x.id === id('7', 1)));
ok('…a sent or scheduled one, or another studio’s, isn’t', JSON.stringify([await del(2), await del(3), await del(4)]) === '[409,409,409]' && db.tables.presence_broadcasts.length === 3);

// ═══ Insights ═══
const said = (unread) => { const g = buildBusinessInsights([inquiriesInsight([], { contact: 0, quote: 0, booking: 0 }, unread, Date.parse('2026-11-22T18:00:00Z'), 'week')]); return g.groups[0]?.observations[0]; };
ok('an unanswered inquiry asks for a reply', said(1)?.should_i === 'Reply to the one still waiting.' && said(2)?.should_i === 'Reply to the ones still waiting.' && said(1)?.action_label === 'Open the Inbox', JSON.stringify(said(1)));
ok('…with none waiting there is nothing to do', /^Nothing to do/.test(said(0)?.should_i || ''), JSON.stringify(said(0)));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
