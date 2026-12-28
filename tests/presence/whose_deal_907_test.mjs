// ── Whose work is it before Start building (sales 388's review, builder 907) ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/whose_deal_907_test.mjs
// A customer can have several people, and one of them signs in. A deal nobody has started counted for the customer of
// whoever its person is linked to, so one client saw, could pay and could cancel another person's work, and End our work
// together stopped the wrong plan. It counts now only when its person's email is the one that customer signs in with; the
// rest wait for Start building. While nobody signs in to a customer (not
// invited yet), the one person they have counts. And a site handed to a new owner takes the old one's person off that customer. All made up.
// This is the client's rule: their portal, papers, plans, statement. The studio's own pages count every linked person's jobs since
// sales item 453 (second_person_453_test.mjs), so Customers and Home have Rosa's deposit under Oak Bakery while she is linked to it, and End our
// work together names her plan as hers: its first press never touches it.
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
  presence_contracts: [], presence_estimates: [], presence_deal_events: [], presence_money_returns: [], presence_settings: [], presence_identity: [], presence_locations: [], presence_plan_notices: [], presence_person_emails: [], presence_sales_templates: [], presence_customer_costs: [], presence_site_members: [], presence_site_transfers: [], ...over }); };
const ending = async (method = 'GET', step = '', b) => { const path = `/sales/customers/${ME}/ending${step}`; const r = await C.handleCustomerRoute(rq(path + '?today=2026-12-21', method, b), path, method, site, owner, {}); return res(r); };
const stepOf = (r, k) => (r.data?.steps || []).find((s) => s.key === k) || {};
const record = (q) => CRM.handleCrmRecord(rq('/crm/record?' + q), 'jwt-o', site, owner, {}).then(res);
const statement = (n) => ST.handleStatement(rq(`/sales/statement?deal=${id('e', n)}&from=2026-11-01&to=2026-12-31&today=2026-12-21&format=json`), site, owner, {}).then(res);
const portal = () => D.handleClientBilling(rq('/client/billing'), mine, client, {}).then(res);

const RET = await import(`${P}/routes/client_retainers.ts`), S = await import(`${P}/routes/sales.ts`), T = await import(`${P}/lib/site_transfer.ts`), RULE = await import(`${P}/lib/customer_invoices.ts`);
const titles = (r) => (r.data?.invoices || []).map((i) => i.name).sort();
const papers = () => D.handleClientDocuments(rq('/client/documents'), mine, client, {}).then(res).then((r) => (r.data?.documents || []).map((d) => d.title));
/** Everything a client's sign-in and the studio's own screens say, when deal 3 is somebody else's. `studioCounts`: what Customers and
 *  Home have under Oak Bakery, with that person's own job while they are one of its people (sales item 453). */
async function apart(who, studioCounts) {
  let r = await portal();
  ok(`${who}: their portal has their own two invoices and not the yoga deposit`, same(titles(r), ['Invoice 1', 'Menu page']) && !(r.data?.retainers || []).length, [titles(r), r.data?.retainers]);
  ok('…nor its proposal', same(await papers(), ['Menu proposal']), await papers());
  r = await CARD.handleClientRetainerCard(rq('/x', 'POST'), mine, client, id('e', 3), {}).then(res);
  ok('…changing the card on the other plan: not found', r.status === 404, r);
  r = await RET.handleClientRetainerCancel(rq('/x', 'POST'), mine, client, id('e', 3), {}).then(res);
  ok('…cancelling it: not found, and nothing asked of Stripe', r.status === 404 && !stripe.length, [r, stripe]);
  r = await ending();
  const linked = studioCounts > 75000, money = ['retainer', 'recurring'].map((k) => stepOf(r, k)), presses = (k) => (stepOf(r, k).buttons || []).map((b) => b.how.split(':').length === 2 && b.how.split(':')[0]);
  if (linked) ok('End our work together names the other plan and its monthly invoice as Rosa’s own, each with a press of its own (sales item 453)', money.every((s) => /Rosa’s own, Yoga/.test(s.words)) && same([presses('retainer'), presses('recurring')], [['end', 'keep'], ['stop', 'keep']]), money);
  else ok('End our work together doesn’t list the other plan or its monthly invoice', !/Yoga/.test(JSON.stringify(r.data?.steps || 'none')) && stepOf(r, 'retainer').words && !(stepOf(r, 'retainer').buttons || []).length, money);
  await ending('POST', '/retainer', {}); await ending('POST', '/recurring', {});
  ok('…and pressing its steps leaves both running', !stripe.length && db.tables.presence_recurring_invoices[0].status === 'active' && db.tables.presence_deals[2].retainer.status === 'active', [stripe, db.tables.presence_recurring_invoices[0].status]);
  r = await statement(3); ok('the statement from the yoga deal: $1,200.00', r.data?.owed_now_cents === 120000, r.data || r);
  for (const n of [1, 2]) { r = await statement(n); ok(`…from Oak Bakery’s deal ${n}: $750.00`, r.data?.owed_now_cents === 75000, r.data || r); }
  r = await S.handleSalesReceivables(rq('/sales/receivables?today=2026-12-21'), site, owner, {}).then(res);
  ok(`Customers and Home have $${(studioCounts / 100).toFixed(2)} under Oak Bakery`, (r.data?.items || []).filter((i) => i.client_id === ME).reduce((a, i) => a + i.amount_cents, 0) === studioCounts && (r.data?.items || []).length === 3, (r.data?.items || []).map((i) => [i.title, i.client_id]));
}

// ═══ two people on one customer: Theo signs in, Rosa has work of her own ═══
seed(); await apart('Rosa’s own work', 195000);
let r = await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 1) });
ok('the rule names nobody for Rosa’s deal, and Oak Bakery for Theo’s, whatever the capitals', r === '' && await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 2) }) === ME, r);
seed({ clients: [{ id: ME, name: 'Oak Bakery', email: 'login@oak.example', contact_email: 'theo@oak.example' }] });
ok('…their contact email counts too', (await RULE.dealsOfCustomer(ME)).length === 2);
seed({ clients: [{ id: ME, name: 'Oak Bakery', email: null, contact_email: '' }], presence_contacts: [contact(1, { client_id: ME, email: '' }), contact(2, { client_id: ME, email: null })] });
ok('…and no email matches no email never', (await RULE.dealsOfCustomer(ME)).length === 1);
seed(); db.fail.add('clients');
ok('…a sign-in that can’t be read is said, never "none"', await RULE.dealsOfCustomer(ME) === null && await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 2) }) === null); db.fail.clear();

// ═══ a customer nobody has invited yet: no sign-in, one person, and their next job isn't started ═══
const QUIET = [{ id: ME, name: 'Oak Bakery', email: null, contact_email: null, contact_id: null, deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }];
const uninvited = (people = [contact(1, { name: 'Rosa', client_id: ME, email: 'rosa@example.com' })], clients = QUIET) => seed({ clients, contacts: [], presence_contacts: people,
  presence_deals: [deal(1, 1, { title: 'Website', converted_client_id: ME, converted_site_id: WS, created_project_id: id('5', 1) }), deal(3, 1, { title: 'Next job', retainer: RETAINER(3) })],
  presence_invoices: [inv(1, 1, { customer_client_id: ME, amount_cents: 30000 }), inv(3, 3, { title: 'Next deposit', amount_cents: 50000, due_date: '2026-12-10' })], presence_proposals: [], presence_recurring_invoices: [recur(1, 3)] });
uninvited(); r = await statement(3);
ok('nobody invited: the statement from the next job says $800.00', r.data?.owed_now_cents === 80000, r.data || r);
r = await S.handleSalesReceivables(rq('/sales/receivables?today=2026-12-21'), site, owner, {}).then(res);
ok('…Customers and Home count both invoices as Oak Bakery’s', same((r.data?.items || []).map((i) => i.client_id), [ME, ME]), (r.data?.items || []).map((i) => [i.title, i.client_id]));
r = await ending();
ok('…End our work together lists the $150 plan and the $99 monthly invoice', stepOf(r, 'retainer').done === false && /Next job/.test(stepOf(r, 'retainer').words) && stepOf(r, 'recurring').done === false && /Website care/.test(stepOf(r, 'recurring').words), [stepOf(r, 'retainer'), stepOf(r, 'recurring')]);
await ending('POST', '/retainer', {}); await ending('POST', '/recurring', {});
ok('…and its steps stop both', stripe.some((x) => x.includes('sub_3')) && db.tables.presence_recurring_invoices[0].status !== 'active', [stripe, db.tables.presence_recurring_invoices[0].status]);
const counted = async () => [(await RULE.dealsOfCustomer(ME)).length, await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 1) })];
uninvited([contact(1, { name: 'Rosa', client_id: ME, email: '' })]);
ok('…a person with no email on file counts too', same(await counted(), [2, ME]), await counted());
uninvited([contact(1, { name: 'Rosa', client_id: ME }), contact(2, { name: 'Sam', client_id: ME })]);
ok('two people linked and nobody invited: it waits for Start building, as before', same(await counted(), [1, '']), await counted());
uninvited([contact(1, { name: 'Rosa', client_id: ME }), contact(2, { name: 'Sam', client_id: ME, deleted_at: '2026-12-01T00:00:00Z' })]);
ok('…one of the two deleted: the one left counts', same(await counted(), [2, ME]), await counted());
uninvited(undefined, [{ ...QUIET[0], contact_email: 'boss@oak.example' }, QUIET[1]]);
ok('somebody else is the one who signs in: the person linked doesn’t count', same(await counted(), [1, '']), await counted());
uninvited(undefined, [{ ...QUIET[0], contact_id: id('2', 1) }, QUIET[1]]);
ok('…nor when who signs in is on file without an email', same(await counted(), [1, '']), await counted());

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
  await apart(how, 75000);
  db.tables.presence_deals[2].retainer = null; db.tables.presence_deals[2].converted_at = null;
  r = await S.handleSalesConvert(rq('/x', 'POST', {}), site, owner, id('e', 3), {}).then(res);
  const made = db.tables.presence_deals[2].converted_client_id;
  ok('…Start building on Olga’s new deal makes a customer of her own, never Oak Bakery', r.status === 200 && !!made && made !== ME, [r, made]);
}

// the old owner signs in at the office address and her person has her own: she comes off by the deal that made her a customer
const handed = async (over = {}, before = () => {}) => {
  seed({ clients: [{ id: ME, name: 'Oak Bakery', email: 'office@oak.example', contact_email: 'office@oak.example', contact_id: id('2', 1), deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }], contacts: [{ id: id('2', 1), name: 'Olga', email: 'office@oak.example', auth_user_id: id('9', 4) }],
    presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(2, { name: 'Nina', client_id: ME, email: 'theo@oak.example' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })],
    presence_identity: [{ site_id: WS, business_name: 'Oak Bakery' }], presence_site_transfers: [{ id: id('1', 1), site_id: WS, client_id: ME, from_email: 'office@oak.example', to_email: 'theo@oak.example', status: 'asked_new', keep_old: false, created_at: '2026-12-10T00:00:00Z' }], ...over });
  before(); const said = console.error; console.error = () => {};
  const got = await T.handOver({ ...db.tables.presence_site_transfers[0] }, { userId: id('9', 3), email: 'theo@oak.example', name: 'Nina' }, '2026-12-11T00:00:00Z'); console.error = said;
  return { got, on: db.tables.presence_contacts.filter((c) => c.client_id === ME).map((c) => c.name), notes: db.tables.presence_plan_notices.filter((n) => !n.period.startsWith('newowner:')) };   // who gets the invoices is asked apart (who_gets_invoices_421_test.mjs)
};
r = await handed();
ok('Olga signed in as the office: her own person still comes off, nobody else’s, and the studio is told who, since only the first job said it was her', r.got.ok && same(r.on, ['Nina', 'Ann']) && r.notes.length === 1 && r.notes[0].client_id === STUDIO_CLIENT && r.notes[0].site_id === STUDIO
  && r.notes[0].headline === 'Olga is no longer listed with Oak Bakery' && r.notes[0].body === 'The site has a new owner, so we took Olga off Oak Bakery. If they still work there, open Oak Bakery in Customers and use Add a person to put them back.', r);
{ const { noticeHrefFor } = await import('../../supabase/functions/presence/routes/workspace.ts'); ok('…and the line opens Customers, where that is done', noticeHrefFor(r.notes[0]) === '/customers.html', noticeHrefFor(r.notes[0])); }
r = await handed({ presence_identity: [], presence_contacts: [contact(1, { name: '', client_id: ME, email: 'olga@example.com' }), contact(2, { name: 'Nina', client_id: ME, email: 'theo@oak.example' })] });
ok('…with no name on file it says their address, and a site with no name is never “your business”', r.notes[0]?.headline === 'olga@example.com is no longer listed with that business', r.notes);
const off = (over) => handed({ clients: [{ id: ME, name: 'Oak Bakery', email: 'olga@example.com', contact_email: 'olga@example.com', contact_id: id('2', 1), deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }], contacts: [{ id: id('2', 1), name: 'Olga', email: 'olga@example.com', auth_user_id: id('9', 4) }],
  presence_site_transfers: [{ id: id('1', 1), site_id: WS, client_id: ME, from_email: 'olga@example.com', to_email: 'theo@oak.example', status: 'asked_new', keep_old: false, created_at: '2026-12-10T00:00:00Z' }], ...over });
r = await off({});
ok('Olga’s own person has the address she signed in with: off, and there’s nothing to say', r.got.ok && same(r.on, ['Nina', 'Ann']) && !r.notes.length, r);
// sales item 408: whoever arranged the first job isn't always the old owner
r = await off({ presence_contacts: [contact(1, { name: 'Nina Park', client_id: ME, email: 'nina@home.example' }), contact(2, { name: 'Olga', client_id: ME, email: 'olga@example.com' })] });
ok('Nina arranged the first job from her home address, and owns the site now: she comes off too, and the studio is told her name', r.got.ok && !r.on.length && r.notes.length === 1 && r.notes[0].headline === 'Nina Park is no longer listed with Oak Bakery', r);
r = await handed({ presence_deals: [], presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' })] });
ok('Olga was added by hand, has no first job and signed in at another address: the one person linked comes off, and the studio is told', r.got.ok && !r.on.length && r.notes.length === 1 && /^Olga is no longer/.test(r.notes[0].headline), r);
r = await handed({ presence_deals: [], presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })] });
ok('…with two people and nothing to say which: nobody is guessed at, and the studio is asked (sales item 421)', r.got.ok && same(r.on, ['Olga', 'Ann']) && r.notes.length === 1 && r.notes[0].headline === 'Is the old owner still listed with Oak Bakery?', r);
r = await handed({ presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com', deleted_at: '2026-12-01T00:00:00Z' }), contact(2, { name: 'Nina', client_id: ME, email: 'theo@oak.example' })] });
ok('…a person already deleted comes off without a word', r.got.ok && same(r.on, ['Nina']) && !r.notes.length, r);
r = await handed({ presence_deals: [deal(1, 2, { converted_client_id: ME, converted_at: '2026-11-01T00:00:00Z' }), deal(2, 3, { converted_client_id: ME, converted_at: '2026-12-01T00:00:00Z' })] });
ok('…the new owner’s own person is never taken off, nor somebody on a later job', r.got.ok && same(r.on, ['Olga', 'Nina', 'Ann']), r);
r = await handed({}, () => db.failMethod.set('presence_contacts', 'PATCH'));
ok('taking her off fails twice: the site is still Nina’s, and the studio is told in its notices', r.got.ok && r.on.includes('Olga') && r.notes.length === 1 && r.notes[0].client_id === STUDIO_CLIENT && r.notes[0].site_id === STUDIO && /^Olga is still listed with Oak Bakery$/.test(r.notes[0].headline) && /Their next job would go to Oak Bakery/.test(r.notes[0].body) && r.notes[0].body.startsWith('The site has a new owner'), r);
r = await handed({}, () => db.fail.add('presence_deals'));
ok('…so is it when who that was can’t be read, and the address that matches still comes off', r.got.ok && r.notes.length === 1, r);

// sales items 404 and 421 together: a person's other addresses say who they are in a hand-over too
const also = (n, email) => ({ id: id('b', n), site_id: STUDIO, contact_id: id('d', n), client_id: null, email, added_by: 'email changed', created_at: '2026-12-01T00:00:00Z' });
r = await off({ presence_deals: [], presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@home.example' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })], presence_person_emails: [also(1, 'olga@example.com')] });
ok('404+421: Olga’s email was corrected and the one she signed in with is among her others: she comes off, with nothing to ask', r.got.ok && same(r.on, ['Ann']) && !r.notes.length, r);
r = await off({ presence_deals: [], presence_contacts: [contact(2, { name: 'Nina', client_id: ME, email: 'nina@home.example' })], presence_person_emails: [also(2, 'theo@oak.example')] });
ok('404+421: …and the new owner, known by one of her other addresses, stays on', r.got.ok && same(r.on, ['Nina']) && !r.notes.length, r);
r = await off({ presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })], presence_deals: [], presence_person_emails: [also(1, 'theo@oak.example')] });
ok('404+421: the new owner’s address is among Olga’s others (they wrote for her once): her own says she is the old owner, so she comes off, and nobody in her place', r.got.ok && same(r.on, ['Ann']) && !r.notes.length, r);
{ const N = await import(`${P}/lib/new_owner.ts`), unread = async (people) => { await off({ presence_deals: [], presence_contacts: [] }); db.tables.presence_contacts = people; db.fail.add('presence_person_emails'); const got = await N.takeOldOwnerOff(ME, ['olga@example.com'], 'theo@oak.example'); db.fail.clear(); return { got, on: db.tables.presence_contacts.filter((c) => c.client_id === ME).map((c) => c.name) }; };
  const known = await unread([contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })]);
  ok('404+421: other addresses that can’t be read: whoever’s own address is the old sign-in still comes off, and the studio is asked about the rest', same(known.on, ['Ann']) && known.got.ask === 'unread' && !known.got.guessed.length, known);
  const lone = await unread([contact(2, { name: 'Nina', client_id: ME, email: 'nina@home.example' })]);
  ok('404+421: …and nobody is guessed off: the one person left may be the new owner', same(lone.on, ['Nina']) && lone.got.ask === 'unread' && !lone.got.guessed.length, lone); }

// ═══ sales item 403: part of whose deals are whose can't be read ═══
const owedList = () => S.handleSalesReceivables(rq('/sales/receivables?today=2026-12-21'), site, owner, {}).then(res);
seed(); r = await owedList();
ok('403: everything read: nothing to say', r.data?.unsure === false, r.data?.unsure);
for (const t of ['presence_deals', 'presence_contacts', 'presence_service_links']) {
  seed(); db.fail.add(t); r = await owedList(); db.fail.clear();
  ok(`403: ${t} can’t be read: the list still comes, and it says a customer’s total may be short`, r.status === 200 && (r.data?.items || []).length === 3 && r.data?.unsure === true, [r.status, r.data?.items?.length, r.data?.unsure]);
}

// ═══ sales item 404: they sign in with another address of the same person ═══
const other = (n, email) => ({ id: id('b', n), site_id: STUDIO, contact_id: id('d', n), client_id: null, email, added_by: 'merge', created_at: '2026-12-01T00:00:00Z' });
// the last figure is what the studio's own list has under Oak Bakery: all three, whoever signs in (sales item 453)
const counts = async () => { const l = await owedList(), whole = await RULE.dealsOfCustomer(ME, { select: 'title' }); return [whole && whole.map((d) => d.title).sort().join(), await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 2) }), titles(await portal()).includes('Menu page'), (l.data?.items || []).filter((x) => x.client_id === ME).length]; };
const HOME = { presence_contacts: [contact(1, { name: 'Rosa', client_id: ME, email: 'rosa@example.com' }), contact(2, { name: 'Theo', client_id: ME, email: 'theo@home.example' })] };
seed(HOME); r = await counts();
ok('404: Theo’s person has another address, and nothing says it is him: not counted, as before', same(r, ['Website', '', false, 3]), r);
seed({ ...HOME, presence_person_emails: [other(2, 'Theo@Oak.example')] }); r = await counts();
ok('404: the address he signs in with is one of his others: his next job is Oak Bakery’s everywhere', same(r, ['Menu page,Website', ME, true, 3]), r);
await apart('404: Rosa’s own work, beside it', 195000);
seed({ ...HOME, presence_person_emails: [{ ...other(2, 'theo@oak.example'), site_id: WS }] }); r = await counts();
ok('404: an address another business let in doesn’t count here', same(r, ['Website', '', false, 3]), r);
seed({ presence_contacts: [contact(2, { name: 'Theo', client_id: null, email: 'theo@home.example' })], presence_person_emails: [other(2, 'theo@oak.example')] }); r = await counts();
ok('404: nor does a person who isn’t linked to the customer', same(r, ['Website', '', false, 1]), r);
seed(HOME); db.fail.add('presence_person_emails'); r = [await RULE.dealsOfCustomer(ME), await RULE.customerOfDeal(STUDIO, { contact_id: id('d', 2) })]; db.fail.clear();
ok('404: other addresses that can’t be read are said, never “none”', same(r, [null, null]), r);
// the studio corrects their email
const save = (n, b) => S.handleSalesContact(rq('/x', 'PATCH', b), site, owner, id('d', n), {}).then(res), others = () => db.tables.presence_person_emails.map((x) => [x.contact_id, x.email]);
seed({ presence_person_emails: [] }); r = await save(2, { email: 'theo@home.example' });
ok('404: Theo’s email is corrected: the one he signs in with stays on his record, and his next job stays Oak Bakery’s', r.status === 200 && same(others(), [[id('d', 2), 'theo@oak.example']]) && same(await counts(), ['Menu page,Website', ME, true, 3]), [r, others()]);
r = await save(2, { email: 'theo@oak.example' });
ok('404: …and put back, it isn’t listed twice', r.status === 200 && !others().length, others());
seed({ presence_person_emails: [] }); r = await save(1, { email: 'rosa@new.example' });
ok('404: somebody who doesn’t sign in with it: nothing is kept', r.status === 200 && !others().length, others());
seed({ presence_person_emails: [] }); r = await save(2, { name: 'Ben', email: 'ben@example.com' });
ok('404: a new name with the new address is somebody else: the old one isn’t kept on them', r.status === 200 && !others().length, others());
// the reader's 6: the name filled out in the same save; and a keep that fails is said
for (const [was, name] of [['Theo', 'Theo Brand'], ['Theo Brand', 'Theo'], ['Théo', 'Theo']]) {
  seed({ presence_person_emails: [] }); db.tables.presence_contacts[1].name = was; r = await save(2, { name, email: 'theo@home.example', found_via: 'Google' });
  ok(`404: “${was}” becomes “${name}” in the same save: he is the same person, and his next job stays in his portal`, r.status === 200 && !r.warning && same(others(), [[id('d', 2), 'theo@oak.example']]) && same(await counts(), ['Menu page,Website', ME, true, 3]), [r, others()]);
}
for (const [what, t, m] of [['kept', 'presence_person_emails', 'POST'], ['checked', 'clients', 'GET']]) {
  seed({ presence_person_emails: [] }); db.failMethod.set(t, m); r = await save(2, { email: 'theo@home.example', found_via: 'Google' }); db.failMethod.clear();
  ok(`404: his old address can’t be ${what}: the save is done, and says what to do about the portal`, r.status === 200 && r.data?.email === 'theo@home.example' && r.warning === 'old_email_not_kept' && /^Saved, but/.test(r.message || '') && r.message.includes('theo@oak.example'), r);
}
seed({ presence_person_emails: [] }); db.failMethod.set('presence_person_emails', 'POST'); r = await save(1, { email: 'rosa@new.example' }); db.failMethod.clear();
ok('404: …and nothing is said for somebody who doesn’t sign in with theirs', r.status === 200 && !r.warning, r);

console.log(`\n════ WHOSE DEAL IS IT (builder 907): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
