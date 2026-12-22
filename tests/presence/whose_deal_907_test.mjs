// ── Whose work is it before Start building (sales 388's review, builder 907) ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/whose_deal_907_test.mjs
// A customer can have several people, and one of them signs in. A deal nobody has started counted for the customer of
// whoever its person is linked to, so one client saw, could pay and could cancel another person's work, and End our work
// together stopped the wrong plan. It counts now only when its person's email is the one that customer signs in with; the
// rest wait for Start building. And a site handed to a new owner takes the old one's person off that customer. All made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-907'); Deno.env.set('STRIPE_SECRET', 'rk_test_907'); Deno.env.set('SITE_URL', 'https://app.example');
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
const RETAINER = (n, over = {}) => ({ status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_' + n, stripe_customer_id: 'cus_' + n, ...over });
const paper = (n, job, title) => ({ id: id('3', n), site_id: STUDIO, deal_id: id('e', job), title, status: 'sent', subtotal_cents: 50000, line_items: [], page: null, created_at: '2026-12-03T00:00:00Z', deleted_at: null });
// 1 made Oak Bakery a customer; 2 is Oak's own next job, in the name of whoever signs in; 3 is the other person's own work
const seed = (over = {}) => { stripe.length = 0; db.fail.clear(); db.reset({
  presence_sites: [{ ...site }, { id: WS, client_id: ME, edition: 'presence', status: 'live' }], clients: [{ id: ME, name: 'Oak Bakery', email: 'Theo@Oak.example', contact_email: 'theo@oak.example', contact_id: id('2', 1), deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }],
  contacts: [{ id: id('2', 1), name: 'Theo', email: 'theo@oak.example', auth_user_id: id('9', 3) }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active' }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }], presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active', owner_email: 'theo@oak.example' }],
  presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: id('5', 1), customer_client_id: ME, customer_site_id: WS, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_projects: [{ id: id('5', 1), site_id: STUDIO, name: 'Oak Bakery', status: 'active', client_id: ME, deleted_at: null, created_at: '2026-11-01T00:00:00Z' }],
  presence_contacts: [contact(1, { name: 'Rosa', client_id: ME, email: 'rosa@example.com' }), contact(2, { name: 'Theo', client_id: ME, email: 'theo@oak.example' })],
  presence_deals: [deal(1, 1, { title: 'Website', converted_client_id: ME, converted_site_id: WS, created_project_id: id('5', 1) }), deal(2, 2, { title: 'Menu page' }), deal(3, 1, { title: 'Yoga studio', retainer: RETAINER(3) })],
  presence_invoices: [inv(1, 1, { customer_client_id: ME, amount_cents: 30000 }), inv(2, 2, { title: 'Menu page', amount_cents: 45000 }), inv(3, 3, { title: 'Yoga deposit', amount_cents: 120000 })],
  presence_proposals: [paper(2, 2, 'Menu proposal'), paper(3, 3, 'Yoga proposal')], presence_recurring_invoices: [recur(1, 3, { title: 'Yoga care' })],
  presence_customer_endings: [{ id: id('4', 1), studio_site_id: STUDIO, client_id: ME, last_day: '2027-01-10', portal_until: null, steps: {}, started_at: '2026-12-20T00:00:00Z', done_at: null, stopped_at: null }],
  presence_contracts: [], presence_estimates: [], presence_deal_events: [], presence_money_returns: [], presence_settings: [], presence_identity: [], presence_locations: [], presence_plan_notices: [], presence_sales_templates: [], presence_customer_costs: [], presence_site_members: [], presence_site_transfers: [], ...over }); };
const ending = async (method = 'GET', step = '', b) => { const path = `/sales/customers/${ME}/ending${step}`; const r = await C.handleCustomerRoute(rq(path + '?today=2026-12-21', method, b), path, method, site, owner, {}); return res(r); };
const stepOf = (r, k) => (r.data?.steps || []).find((s) => s.key === k) || {};
const record = (q) => CRM.handleCrmRecord(rq('/crm/record?' + q), 'jwt-o', site, owner, {}).then(res);
const statement = (n) => ST.handleStatement(rq(`/sales/statement?deal=${id('e', n)}&from=2026-11-01&to=2026-12-31&today=2026-12-21&format=json`), site, owner, {}).then(res);
const portal = () => D.handleClientBilling(rq('/client/billing'), mine, client, {}).then(res);

const RET = await import(`${P}/routes/client_retainers.ts`), S = await import(`${P}/routes/sales.ts`), T = await import(`${P}/lib/site_transfer.ts`), RULE = await import(`${P}/lib/customer_invoices.ts`);
const titles = (r) => (r.data?.invoices || []).map((i) => i.name).sort();
const papers = () => D.handleClientDocuments(rq('/client/documents'), mine, client, {}).then(res).then((r) => (r.data?.documents || []).map((d) => d.title));
/** Everything a client's sign-in and the studio's own screens say, when deal 3 is somebody else's. */
async function apart(who) {
  let r = await portal();
  ok(`${who}: their portal has their own two invoices and not the yoga deposit`, same(titles(r), ['Invoice 1', 'Menu page']) && !(r.data?.retainers || []).length, [titles(r), r.data?.retainers]);
  ok('…nor its proposal', same(await papers(), ['Menu proposal']), await papers());
  r = await CARD.handleClientRetainerCard(rq('/x', 'POST'), mine, client, id('e', 3), {}).then(res);
  ok('…changing the card on the other plan: not found', r.status === 404, r);
  r = await RET.handleClientRetainerCancel(rq('/x', 'POST'), mine, client, id('e', 3), {}).then(res);
  ok('…cancelling it: not found, and nothing asked of Stripe', r.status === 404 && !stripe.length, [r, stripe]);
  r = await ending();
  ok('End our work together doesn’t list the other plan or its monthly invoice', !/Yoga/.test(JSON.stringify(r.data?.steps || 'none')) && stepOf(r, 'retainer').words && !(stepOf(r, 'retainer').buttons || []).length, [stepOf(r, 'retainer'), stepOf(r, 'recurring')]);
  await ending('POST', '/retainer', {}); await ending('POST', '/recurring', {});
  ok('…and pressing its steps leaves both running', !stripe.length && db.tables.presence_recurring_invoices[0].status === 'active' && db.tables.presence_deals[2].retainer.status === 'active', [stripe, db.tables.presence_recurring_invoices[0].status]);
  r = await statement(3); ok('the statement from the yoga deal: $1,200.00', r.data?.owed_now_cents === 120000, r.data || r);
  for (const n of [1, 2]) { r = await statement(n); ok(`…from Oak Bakery’s deal ${n}: $750.00`, r.data?.owed_now_cents === 75000, r.data || r); }
  r = await S.handleSalesReceivables(rq('/sales/receivables?today=2026-12-21'), site, owner, {}).then(res);
  ok('Customers and Home count the same $750.00 as Oak Bakery’s', (r.data?.items || []).filter((i) => i.client_id === ME).reduce((a, i) => a + i.amount_cents, 0) === 75000 && (r.data?.items || []).length === 3, (r.data?.items || []).map((i) => [i.title, i.client_id]));
}

// ═══ two people on one customer: Theo signs in, Rosa has work of her own ═══
seed(); await apart('Rosa’s own work');
let r = await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 1) });
ok('the rule names nobody for Rosa’s deal, and Oak Bakery for Theo’s, whatever the capitals', r === '' && await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 2) }) === ME, r);
seed({ clients: [{ id: ME, name: 'Oak Bakery', email: 'login@oak.example', contact_email: 'theo@oak.example' }] });
ok('…their contact email counts too', (await RULE.dealsOfCustomer(ME)).length === 2);
seed({ clients: [{ id: ME, name: 'Oak Bakery', email: null, contact_email: '' }], presence_contacts: [contact(1, { client_id: ME, email: '' }), contact(2, { client_id: ME, email: null })] });
ok('…and no email matches no email never', (await RULE.dealsOfCustomer(ME)).length === 1);
seed(); db.fail.add('clients');
ok('…a sign-in that can’t be read is said, never "none"', await RULE.dealsOfCustomer(ME) === null && await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 2) }) === null); db.fail.clear();

// ═══ a site handed over: Olga owned Oak Bakery, Nina does now ═══
for (const keep of [false, true]) {
  const how = keep ? 'Olga kept as Co-owner' : 'Olga gone';
  seed({ clients: [{ id: ME, name: 'Oak Bakery', email: 'olga@example.com', contact_email: 'olga@example.com', contact_id: id('2', 1), deleted_at: null }], contacts: [{ id: id('2', 1), name: 'Olga', email: 'olga@example.com', auth_user_id: id('9', 4) }],
    presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(2, { name: 'Nina', client_id: ME, email: 'theo@oak.example' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })],
    presence_site_transfers: [{ id: id('1', 1), site_id: WS, client_id: ME, from_email: 'olga@example.com', to_email: 'theo@oak.example', status: 'asked_new', keep_old: keep, created_at: '2026-12-10T00:00:00Z' }] });
  r = await T.handOver({ ...db.tables.presence_site_transfers[0] }, { userId: id('9', 3), email: 'theo@oak.example', name: 'Nina' }, '2026-12-11T00:00:00Z');
  const linked = db.tables.presence_contacts.map((c) => [c.name, c.client_id]);
  ok(`handed over, ${how}: Olga’s person is off Oak Bakery, and nobody else’s`, r.ok === true && same(linked, [['Olga', null], ['Nina', ME], ['Ann', ME]]), [r, linked]);
  ok('…what Oak Bakery already had stays: its started deal, its invoice, its project', db.tables.presence_deals[0].converted_client_id === ME && db.tables.presence_invoices[0].customer_client_id === ME && db.tables.presence_projects[0].client_id === ME);
  ok(`…and Olga ${keep ? 'still has' : 'has no'} seat on the site`, db.tables.presence_site_members.some((m) => m.email === 'olga@example.com' && m.status === 'active') === keep, db.tables.presence_site_members);
  await apart(how);
  db.tables.presence_deals[2].retainer = null; db.tables.presence_deals[2].converted_at = null;
  r = await S.handleSalesConvert(rq('/x', 'POST', {}), site, owner, id('e', 3), {}).then(res);
  const made = db.tables.presence_deals[2].converted_client_id;
  ok('…Start building on Olga’s new deal makes a customer of her own, never Oak Bakery', r.status === 200 && !!made && made !== ME, [r, made]);
}

console.log(`\n════ WHOSE DEAL IS IT (builder 907): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
