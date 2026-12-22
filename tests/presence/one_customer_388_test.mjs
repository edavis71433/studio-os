// ── Sales 388: one customer, one total ───────────────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/one_customer_388_test.mjs
// A finished website deal made this person a customer. A second deal for the same person isn't converted: it has a
// $500.00 invoice waiting and a $99.00 a month recurring invoice. Their record, All deals, the statement, their portal and
// End our work together each missed it, so the list to stop working together said there was nothing to stop. One rule now
// (lib/customer_invoices.ts dealsOfCustomer): the deal's own customer, else its person's. Never a shared email or phone.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-388'); Deno.env.set('STRIPE_SECRET', 'rk_test_388'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), ME = id('c', 1), THEM = id('c', 2), WS = id('b', 1), UID = id('9', 1), AG = id('8', 1);
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const stripe = [], inner = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.hostname === 'api.stripe.com') { stripe.push(`${init.method || 'GET'} ${u.pathname}`); return Response.json({ id: u.pathname.split('/').pop(), status: 'canceled', url: 'https://stripe.example/card' }); }
  if (u.hostname === 'api.resend.com') return Response.json({ id: 'm' });
  return inner(input, init);
};
const P = '../../supabase/functions/presence';
const [CRM, C, D, ST, W, CARD] = await Promise.all(['crm', 'customers', 'client_delivery', 'statement', 'project_wrap', 'retainer_card'].map((f) => import(`${P}/routes/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const mine = { id: WS, client_id: ME }, client = { kind: 'client', userId: id('9', 2), email: 'rosa@example.com', jwt: 'jwt-c', requestId: 't' };
const rq = (path, method = 'GET', b) => new Request('https://fn.test/functions/v1/presence' + path, { method, headers: { 'x-dds-user-jwt': 'jwt-o' }, body: b ? JSON.stringify(b) : undefined });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

const deal = (n, person, o) => ({ id: id('e', n), site_id: STUDIO, title: 'Job ' + n, stage: 'won', contact_id: person ? id('d', person) : null, converted_client_id: null, converted_site_id: null, created_project_id: null, expected_value_cents: 0, retainer: null, deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, updated_at: `2026-12-0${n}T00:00:00Z`, ...o });
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, name: 'Person ' + n, email: `p${n}@example.com`, phone: '', company: '', client_id: null, deleted_at: null, created_at: `2026-10-0${n}T00:00:00Z`, ...o });
const inv = (n, job, o) => ({ id: id('f', n), site_id: STUDIO, deal_id: id('e', job), customer_client_id: null, title: 'Invoice ' + n, description: '', amount_cents: 50000, currency: 'usd', purpose: 'service', status: 'open', due_date: '2026-12-30', number: n, stripe_url: 'https://pay.example/' + n, first_sent_at: '2026-12-05T00:00:00Z', link_gen: 1, processing_since: null, payment_for: null, refunded_cents: 0, created_at: `2026-12-0${n}T00:00:00Z`, deleted_at: null, ...o });
const recur = (n, job, o) => ({ id: id('7', n), site_id: STUDIO, deal_id: id('e', job), title: 'Website care', amount_cents: 9900, currency: 'usd', every: 'month', status: 'active', next_on: '2027-01-01', sent_count: 0, deleted_at: null, created_at: '2026-12-01T00:00:00Z', ...o });
const seed = (over = {}) => { stripe.length = 0; db.fail.clear(); db.reset({
  presence_sites: [{ ...site }, { id: WS, client_id: ME, edition: 'presence', status: 'live' }], clients: [{ id: ME, name: 'Oak Bakery', email: 'rosa@example.com' }, { id: THEM, name: 'Someone Else' }, { id: STUDIO_CLIENT, name: 'Studio' }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active' }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }], presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active' }],
  presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: id('5', 1), customer_client_id: ME, customer_site_id: WS, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_projects: [{ id: id('5', 1), site_id: STUDIO, name: 'Oak Bakery', status: 'active', client_id: ME, deleted_at: null, created_at: '2026-11-01T00:00:00Z' }],
  presence_contacts: [contact(1, { client_id: ME, email: 'rosa@example.com', phone: '555-0100' }),
    contact(2, { email: 'rosa.family@example.com', phone: '555-0100', company: 'Oak Bakery' }), contact(3, { client_id: THEM, phone: '555-0100' })],
  // 1 made them a customer; 2 is their second job; 3 is a stranger with the same phone; 4 is their person on somebody else's deal; 5 was removed
  presence_deals: [deal(1, 1, { converted_client_id: ME, converted_site_id: WS, created_project_id: id('5', 1) }), deal(2, 1), deal(3, 2), deal(4, 1, { converted_client_id: THEM }), deal(5, 1, { deleted_at: '2026-12-02T00:00:00Z' })],
  presence_invoices: [inv(1, 1, { customer_client_id: ME, status: 'paid', paid_at: '2026-12-02T00:00:00Z', amount_cents: 100000 }), inv(2, 2), inv(3, 3, { amount_cents: 7700 }), inv(4, 4, { amount_cents: 8800 })],
  presence_recurring_invoices: [recur(1, 2), recur(2, 3), recur(3, 4)],
  presence_customer_endings: [{ id: id('4', 1), studio_site_id: STUDIO, client_id: ME, last_day: '2027-01-10', portal_until: null, steps: {}, started_at: '2026-12-20T00:00:00Z', done_at: null, stopped_at: null }],
  presence_proposals: [], presence_contracts: [], presence_estimates: [], presence_deal_events: [], presence_money_returns: [], presence_settings: [], presence_identity: [], presence_locations: [], presence_plan_notices: [], presence_sales_templates: [], presence_customer_costs: [], ...over }); };
const ending = async (method = 'GET', step = '', b) => { const path = `/sales/customers/${ME}/ending${step}`; const r = await C.handleCustomerRoute(rq(path + '?today=2026-12-21', method, b), path, method, site, owner, {}); return res(r); };
const stepOf = (r, k) => (r.data?.steps || []).find((s) => s.key === k) || {};
const record = (q) => CRM.handleCrmRecord(rq('/crm/record?' + q), 'jwt-o', site, owner, {}).then(res);
const statement = (n) => ST.handleStatement(rq(`/sales/statement?deal=${id('e', n)}&from=2026-11-01&to=2026-12-31&today=2026-12-21&format=json`), site, owner, {}).then(res);
const portal = () => D.handleClientBilling(rq('/client/billing'), mine, client, {}).then(res);

// ═══ End our work together: it can't miss money that keeps going out ═══
seed();
let r = await ending();
ok('the $99.00 a month on their second deal is still running, never "No recurring invoices"', stepOf(r, 'recurring').done === false && /Website care/.test(stepOf(r, 'recurring').words) && /1 recurring invoice still runs/.test(stepOf(r, 'recurring').words), stepOf(r, 'recurring'));
ok('…and the $500.00 waiting is said', /1 invoice is still waiting to be paid, \$500/.test(stepOf(r, 'invoice').words), stepOf(r, 'invoice'));
ok('…a final invoice still goes on the deal that made them a customer', (stepOf(r, 'invoice').buttons || []).some((b) => String(b.href).includes(id('e', 1))), stepOf(r, 'invoice'));
r = await ending('POST', '/recurring', {});
ok('Stop it stops theirs, and nobody else’s', r.status === 200 && same(db.tables.presence_recurring_invoices.map((x) => x.status === 'active'), [false, true, true]), db.tables.presence_recurring_invoices.map((x) => x.status));
for (const table of ['presence_contacts', 'presence_deals', 'presence_recurring_invoices']) {
  seed(); db.fail.add(table); r = await ending(); db.fail.clear();
  ok(`${table} can’t be read: the step isn’t ticked, and says so`, stepOf(r, 'recurring').done === false && /couldn’t (be )?(read|check)/.test(stepOf(r, 'recurring').words) && !stepOf(r, 'recurring').buttons?.length, stepOf(r, 'recurring'));
}
seed(); db.fail.add('presence_deals'); r = await ending('POST', '/recurring', {}); db.fail.clear();
ok('…and pressing it then marks nothing as stopped', r.status === 502 && same(db.tables.presence_customer_endings[0].steps, {}) && db.tables.presence_recurring_invoices[0].status === 'active', r);
seed(); db.fail.add('presence_invoices'); r = await ending(); db.fail.clear();
ok('invoices that can’t be read are not "none waiting"', stepOf(r, 'invoice').done === false && /couldn’t (be )?(read|check)/.test(stepOf(r, 'invoice').words), stepOf(r, 'invoice'));
seed({ presence_deals: [deal(1, 1, { converted_client_id: ME, converted_site_id: WS }), deal(2, 1, { retainer: { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_2' } })] });
r = await ending();
ok('a retainer on their second deal is still running too', stepOf(r, 'retainer').done === false && /Job 2/.test(stepOf(r, 'retainer').words), stepOf(r, 'retainer'));

// ═══ their record, and All deals ═══
seed();
r = await record('client_id=' + ME);
ok('All deals lists both, and no one else’s', same((r.data?.related_deals || []).map((d) => d.id).sort(), [id('e', 1), id('e', 2)]), r.data?.related_deals);
ok('…with what each is waiting on', same(Object.fromEntries((r.data?.related_deals || []).map((d) => [d.title, d.owed_cents])), { 'Job 2': 50000, 'Job 1': 0 }), r.data?.related_deals);
ok('the record opens on the deal that made them a customer, and says the other $500.00 waits', r.data?.identity?.deal_id === id('e', 1) && r.data?.highlights?.owed_cents === 50000 && r.data?.highlights?.other_owed_cents === 50000, [r.data?.identity, r.data?.highlights]);
r = await record('deal=' + id('e', 2));
ok('opened from the second deal: nothing more on the others', r.data?.identity?.client_id === ME && r.data?.highlights?.owed_cents === 50000 && !r.data?.highlights?.other_owed_cents, [r.data?.identity, r.data?.highlights]);
seed({ presence_deals: [deal(2, 1)] });
r = await record('client_id=' + ME);
ok('a customer made with Add a customer opens on the deal their person has', r.data?.identity?.deal_id === id('e', 2), r.data?.identity);

// ═══ the statement ═══
seed();
for (const n of [1, 2]) { r = await statement(n); ok(`the statement from deal ${n} says $500.00 is owed`, r.data?.owed_now_cents === 50000, r.data || r); }
r = await statement(3);
ok('…a stranger’s with the same phone has only their own', r.data?.owed_now_cents === 7700, r.data || r);
r = await statement(4);
ok('…and a deal that is somebody else’s customer’s is theirs', r.data?.owed_now_cents === 8800, r.data || r);
db.fail.add('presence_contacts'); r = await statement(1); db.fail.clear();
ok('…a read that fails is said, never a shorter statement', r.status === 502, r);

// ═══ their portal ═══
const R2 = { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_2', stripe_customer_id: 'cus_2' };
seed({ presence_deals: [deal(1, 1, { converted_client_id: ME, converted_site_id: WS }), deal(2, 1, { retainer: R2 }), deal(3, 2, { retainer: { ...R2, stripe_subscription_id: 'sub_3' } })],
  presence_proposals: [{ id: id('3', 1), site_id: STUDIO, deal_id: id('e', 2), title: 'Second job', status: 'sent', subtotal_cents: 50000, line_items: [], page: null, created_at: '2026-12-03T00:00:00Z', deleted_at: null }, { id: id('3', 2), site_id: STUDIO, deal_id: id('e', 3), title: 'Not theirs', status: 'sent', subtotal_cents: 50000, line_items: [], page: null, created_at: '2026-12-03T00:00:00Z', deleted_at: null }] });
r = await portal();
ok('the $500.00 is open to pay, and their retainer is there; nobody else’s', r.data?.summary?.open_count === 1 && (r.data?.retainers || []).length === 1, [r.data?.summary, r.data?.retainers]);
r = await D.handleClientDocuments(rq('/client/documents'), mine, client, {}).then(res);
ok('the proposal waiting on their second job is on their shelf', same((r.data?.documents || []).map((d) => d.title), ['Second job']), r.data || r);
r = await CARD.handleClientRetainerCard(rq('/x', 'POST'), mine, client, id('e', 2), {}).then(res);
ok('they can change the card on it', r.status === 200, r);
const RET = await import(`${P}/routes/client_retainers.ts`);
r = await RET.handleClientRetainerCancel(rq('/x', 'POST'), mine, client, id('e', 3), {}).then(res);
ok('…and can’t cancel a stranger’s', r.status === 404 && !stripe.some((x) => x.includes('sub_3')), r);
r = await RET.handleClientRetainerCancel(rq('/x', 'POST'), mine, client, id('e', 2), {}).then(res);
ok('…and can cancel their own', r.status === 200 && db.tables.presence_deals[1].retainer.status === 'canceled', r);
db.fail.add('presence_contacts'); r = await RET.handleClientRetainerCancel(rq('/x', 'POST'), mine, client, id('e', 2), {}).then(res); db.fail.clear();
ok('…a read that fails is not "isn’t here"', r.status === 502, r);

// ═══ "do they have a monthly plan?" ═══
seed();
ok('the $99.00 a month is their plan, so nothing suggests setting one up', same(await W.carePlanOf(STUDIO, ME), { has_plan: true }), await W.carePlanOf(STUDIO, ME));

console.log(`\n════ ONE CUSTOMER, ONE TOTAL (sales 388): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
