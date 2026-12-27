// ── Who gets the invoices after a site changes hands (sales item 421) ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/who_gets_invoices_421_test.mjs
// A hand-over changed who owns the website, and every invoice, monthly invoice, reminder and Send still went to the old
// owner's address with nobody told. The address never moves by itself: the studio is asked on the customer's record, and the
// jobs' person changes when it presses. When nothing says which person was the old owner, or a read failed on the way, the
// studio is asked that too, by name, and is told only what is true. All made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-907'); Deno.env.set('STRIPE_SECRET', 'rk_test_907'); Deno.env.set('SITE_URL', 'https://app.example'); Deno.env.set('RESEND_KEY', 're_test_421');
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


const T = await import(`${P}/lib/site_transfer.ts`), TR = await import(`${P}/routes/site_transfer.ts`), WSP = await import(`${P}/routes/workspace.ts`);
const NINA = { userId: id('9', 3), email: 'theo@oak.example', name: 'Nina' }, AT = '2026-12-11T00:00:00Z';
const TRANSFER = (o = {}) => ({ id: id('1', 1), site_id: WS, client_id: ME, from_email: 'olga@example.com', to_email: 'theo@oak.example', status: 'asked_new', keep_old: false, started_by: 'owner@studio.test', started_side: 'studio', expires_at: '2027-01-05T00:00:00Z', created_at: '2026-12-10T00:00:00Z', ...o });
const PEOPLE = [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(2, { name: 'Nina', client_id: ME, email: 'theo@oak.example' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })];
// 1 Olga's website, an invoice open; 2 Nina's own menu; 3 Olga's care, billed every month; 4 Olga's old logo, all paid
const started = { converted_client_id: ME, converted_at: '2026-11-01T00:00:00Z' };
const world = (over = {}) => seed({ clients: [{ id: ME, name: 'Oak Bakery', email: 'olga@example.com', contact_email: 'olga@example.com', contact_id: id('2', 1), deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }],
  contacts: [{ id: id('2', 1), name: 'Olga', email: 'olga@example.com', auth_user_id: id('9', 4) }], presence_contacts: PEOPLE.map((p) => ({ ...p })), presence_identity: [{ site_id: WS, business_name: 'Oak Bakery' }], presence_site_transfers: [TRANSFER()],
  presence_deals: [deal(1, 1, { title: 'Website', ...started, converted_site_id: WS, created_project_id: id('5', 1) }), deal(2, 2, { title: 'Menu', ...started }), deal(3, 1, { title: 'Website care', ...started }), deal(4, 1, { title: 'Logo', ...started })],
  presence_invoices: [inv(1, 1), inv(2, 2), inv(4, 4, { status: 'paid' })], presence_recurring_invoices: [recur(1, 3)], presence_proposals: [], presence_customer_endings: [], ...over });
const quiet = async (fn) => { const said = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = said; } };
const hand = (o = {}) => quiet(() => T.handOver({ ...db.tables.presence_site_transfers[0], ...o }, NINA, AT));
const notes = (k) => db.tables.presence_plan_notices.filter((n) => n.period.startsWith(k) && n.status !== 'dismissed');
const on = () => db.tables.presence_contacts.filter((c) => c.client_id === ME).map((c) => c.name);
const payer = (n) => db.tables.presence_contacts.find((c) => c.id === db.tables.presence_deals.find((d) => d.id === id('e', n)).contact_id)?.name;
const readIt = async () => (await res(await C.handleCustomerRoute(rq(`/sales/customers/${ME}`), `/sales/customers/${ME}`, 'GET', site, owner, {}))).data;
const say = async (b) => res(await C.handleCustomerRoute(rq(`/sales/customers/${ME}/owner`, 'POST', b), `/sales/customers/${ME}/owner`, 'POST', site, owner, {}));

// ═══ 1. the invoices: nothing moves, and the studio is asked ═══
world(); let r = await hand();
ok('handed over: every job still bills who it did, by itself', r.ok && same([1, 2, 3, 4].map(payer), ['Olga', 'Nina', 'Olga', 'Olga']), [1, 2, 3, 4].map(payer));
let n = notes('newowner:');
ok('…and the studio’s notices ask who gets the invoices, naming the jobs and the address', n.length === 1 && n[0].site_id === STUDIO && n[0].headline === 'Who gets the invoices of Oak Bakery now?' && n[0].body === 'The site has a new owner, theo@oak.example. Invoices for Website and Website care still go to Olga, olga@example.com, until you say otherwise on the record of Oak Bakery.', n);
ok('…which opens that customer’s record', WSP.noticeHrefFor(n[0]) === `/crm.html?client_id=${ME}`, WSP.noticeHrefFor(n[0]));
let q = (await readIt()).new_owner;
ok('their record asks it: the new owner, and the old one with the two jobs that still bill', q && same(q.owner, { name: 'Nina', email: 'theo@oak.example' }) && q.bills.length === 1 && q.bills[0].name === 'Olga' && q.bills[0].card === false && same(q.bills[0].jobs.map((j) => j.title), ['Website', 'Website care']) && !q.people.length, q);
const was = JSON.stringify(db.tables.presence_deals);
r = await say({ payer: id('d', 3), bills: 'new' });
ok('somebody the question isn’t about: nothing changes', r.status === 409 && JSON.stringify(db.tables.presence_deals) === was, r);
r = await say({ payer: id('d', 1), bills: 'both' });
ok('…nor on an answer that isn’t one of the two', r.status === 422 && JSON.stringify(db.tables.presence_deals) === was, r);
r = await say({ payer: id('d', 1), bills: 'new' });
ok('Send them to Nina: the two jobs still billing are hers, and the paid logo keeps Olga’s name', r.status === 200 && r.data.message === 'Invoices for Website and Website care go to Nina, theo@oak.example from now on.' && r.data.new_owner === null && same([1, 2, 3, 4].map(payer), ['Nina', 'Nina', 'Nina', 'Olga']), [r, [1, 2, 3, 4].map(payer)]);
ok('…each says so in its history, the notice is gone, and the record asks no more', db.tables.presence_deal_events.filter((e) => e.detail?.change === 'person' && e.detail.from === 'Olga' && e.detail.to === 'Nina').length === 2 && !notes('newowner:').length && !(await readIt()).new_owner, db.tables.presence_deal_events);
r = await say({ payer: id('d', 1), bills: 'new' });
ok('…and pressing again from another tab changes nothing and says it was answered', r.status === 409 && r.error === 'answered', r);

world(); await hand(); r = await say({ payer: id('d', 1), bills: 'keep' });
ok('Keep Olga: nothing moves, it is remembered, and the notice is gone', r.status === 200 && r.data.message === 'Saved. Invoices for Website and Website care keep going to Olga, olga@example.com.' && same([1, 3].map(payer), ['Olga', 'Olga']) && !(await readIt()).new_owner && !notes('newowner:').length, r);

world({ presence_contacts: [PEOPLE[0]].map((p) => ({ ...p })), presence_deals: [deal(1, 1, { title: 'Website', ...started })] }); await hand(); r = await say({ payer: id('d', 1), bills: 'new' });
ok('Nina isn’t in the contacts yet: sending them to her puts her there, listed with Oak Bakery', r.status === 200 && payer(1) === 'Nina' && same(on(), ['Nina']), [r, db.tables.presence_contacts]);
world({ clients: [{ id: ME, name: 'Oak Bakery', email: 'olga@example.com', contact_email: 'olga@example.com', contact_id: id('2', 1), deleted_at: null }, { id: THEM, name: 'Elm Cafe', email: 'elm@example.com' }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }],
  presence_contacts: [{ ...PEOPLE[0] }, contact(2, { name: 'Nina', client_id: THEM, email: 'theo@oak.example' })], presence_deals: [deal(1, 1, { title: 'Website', ...started })],
  presence_service_links: [ME, THEM].map((c, i) => ({ id: id('6', i + 1), agency_site_id: STUDIO, project_id: null, customer_client_id: c, customer_site_id: null, status: 'active', created_at: '2026-11-01T00:00:00Z' })) });
await hand(); r = await say({ payer: id('d', 1), bills: 'new' });
ok('Nina’s address is on file with another customer: it says so and nothing moves', r.status === 409 && r.error === 'other_customer' && payer(1) === 'Olga', r);

world({ presence_deals: [deal(1, 1, { title: 'Website', ...started }), deal(3, 3, { title: 'Website care', ...started })], presence_invoices: [] }); await hand();
ok('the bills go to Ann, who still works there: nothing to ask', !notes('newowner:').length && !(await readIt()).new_owner, notes('newowner:'));
world({ presence_invoices: [], presence_recurring_invoices: [] }); await hand();
ok('…nor when nothing is left to bill', !notes('newowner:').length && !(await readIt()).new_owner);
world({ presence_deals: [deal(3, 1, { title: 'Website care', ...started, retainer: RETAINER(3) })], presence_invoices: [], presence_recurring_invoices: [] }); await hand(); q = (await readIt()).new_owner;
ok('a monthly plan paid by card is asked about too, and says it is on a card', q?.bills[0]?.card === true, q);
world(); db.tables.presence_site_transfers = [];
ok('a customer whose site never changed hands is asked nothing', !(await readIt()).new_owner);

world(); await quiet(async () => { db.fail.add('presence_recurring_invoices'); r = await hand(); }); n = notes('newowner:');
ok('who gets them couldn’t be read: it says that, never that there’s nothing', r.ok && n.length === 1 && n[0].body.includes('No invoice address has changed, and we couldn’t check who gets them'), n);
q = await quiet(async () => (await readIt()).new_owner); r = await quiet(() => say({ payer: id('d', 1), bills: 'new' })); db.fail.clear();
ok('…the record says so too, and an answer waits', q?.unread === true && !q.bills.length && r.status === 502 && payer(1) === 'Olga', [q, r]);

// ═══ 2. nothing says which one was the old owner ═══
const office = { clients: [{ id: ME, name: 'Oak Bakery', email: 'office@oak.example', contact_email: 'office@oak.example', contact_id: id('2', 1), deleted_at: null }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }], contacts: [{ id: id('2', 1), name: 'Olga', email: 'office@oak.example', auth_user_id: id('9', 4) }], presence_site_transfers: [TRANSFER({ from_email: 'office@oak.example' })] };
const hers = { ...office, presence_contacts: [PEOPLE[0], PEOPLE[2]].map((p) => ({ ...p })), presence_deals: [], presence_invoices: [], presence_recurring_invoices: [] };
world(hers); await hand(); n = notes('oldowner:');
ok('two people, added by hand, and the old owner signed in at another address: nobody is guessed at, and the studio is asked by name', same(on(), ['Olga', 'Ann']) && n.length === 1 && n[0].headline === 'Is the old owner still listed with Oak Bakery?' && /leaves Olga and Ann there/.test(n[0].body) && WSP.noticeHrefFor(n[0]) === `/crm.html?client_id=${ME}`, n);
q = (await readIt()).new_owner;
ok('…and their record asks who left', q && same(q.people.map((p) => p.name), ['Olga', 'Ann']) && !q.bills.length, q);
r = await say({ left: [id('d', 2)] });
ok('…only somebody it asked about can be taken off', r.status === 409 && same(on(), ['Olga', 'Ann']), r);
r = await say({ left: [id('d', 1)] });
ok('Olga left: she’s off, Ann stays, and it asks no more', r.status === 200 && r.data.message === 'Olga is off this customer.' && same(on(), ['Ann']) && !(await readIt()).new_owner && !notes('oldowner:').length, r);
world(hers); await hand(); r = await say({ left: [] });
ok('Nobody left: nothing changes, and it asks no more', r.status === 200 && r.data.message === 'Saved. Nobody was taken off.' && same(on(), ['Olga', 'Ann']) && !(await readIt()).new_owner, r);
world({ ...hers, presence_deals: [deal(1, 1, { title: 'Website', ...started, converted_client_id: ME, contact_id: id('d', 1) })], presence_invoices: [inv(1, 1)], presence_contacts: [PEOPLE[0], PEOPLE[2]].map((p) => ({ ...p })) });
await quiet(async () => { db.failMethod.set('presence_contacts', 'PATCH'); await hand(); }); db.failMethod.clear(); q = (await readIt()).new_owner;
ok('taking her off fails: she’s asked about, and her invoices once she’s off', notes('oldowner:')[0]?.headline === 'Olga is still listed with Oak Bakery' && q.people.length === 2 && !q.bills.length && (await say({ left: [id('d', 1)] })).data.new_owner.bills[0].name === 'Olga', q);

// ═══ 3. a read that failed on the way ═══
const failing = async (over, table, times) => { world(over); let left = times; const under = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => { const u = new URL(typeof input === 'string' ? input : input.url), m = init.method || 'GET';
    if (left > 0 && m === 'GET' && u.pathname.endsWith('/' + table) && (table !== 'presence_deals' || u.search.includes('order=converted_at'))) { left--; return Response.json({ message: 'down' }, { status: 503 }); } return under(input, init); };
  try { return await hand(); } finally { globalThis.fetch = under; } };
const byDeal = { ...office, presence_contacts: [contact(1, { name: 'Olga', client_id: ME, email: 'olga@example.com' }), contact(3, { name: 'Ann', client_id: ME, email: 'ann@oak.example' })] };
await failing(byDeal, 'presence_deals', 1);
ok('the first job can’t be read once: it’s read again, Olga comes off and Ann stays', same(on(), ['Ann']) && notes('offowner:')[0]?.headline === 'Olga is no longer listed with Oak Bakery' && !notes('oldowner:').length, [on(), db.tables.presence_plan_notices]);
await failing({}, 'presence_deals', 9);
ok('…never at all, and Olga had the address: she comes off, never “still listed”, and Ann isn’t guessed at after her', same(on(), ['Nina', 'Ann']) && !db.tables.presence_plan_notices.some((x) => /still listed with Oak|no longer/.test(x.headline)) && notes('oldowner:')[0]?.headline === 'Check who is listed with Oak Bakery', [on(), db.tables.presence_plan_notices]);
await failing({ presence_contacts: [PEOPLE[0], PEOPLE[2]].map((p) => ({ ...p })) }, 'presence_deals', 9);
ok('…with one colleague left: she’s not taken for the old owner', same(on(), ['Ann']), on());
await failing({}, 'presence_contacts', 1);
ok('the people can’t be read once: read again, and there’s nothing to say', same(on(), ['Nina', 'Ann']) && !notes('oldowner:').length && !notes('offowner:').length, db.tables.presence_plan_notices);
{ world(); const under = globalThis.fetch; let lost = 0;
  globalThis.fetch = async (input, init = {}) => { const u = new URL(typeof input === 'string' ? input : input.url); const a = await under(input, init); if (init.method === 'PATCH' && u.pathname.endsWith('/presence_contacts')) { lost++; return Response.json({ message: 'timed out' }, { status: 504 }); } return a; };
  await hand(); globalThis.fetch = under;
  ok('she came off but the answer was lost: it looks before saying she’s still listed', lost > 0 && same(on(), ['Nina', 'Ann']) && !notes('oldowner:').length, db.tables.presence_plan_notices); }

// ═══ 4. the emails when it’s accepted ═══
const mails = []; { const under = globalThis.fetch; globalThis.fetch = async (input, init = {}) => { const u = new URL(typeof input === 'string' ? input : input.url); if (u.hostname === 'api.resend.com') mails.push(JSON.parse(init.body)); return under(input, init); }; }
const accept = async (over = {}) => { mails.length = 0; world({ presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active' }], ...over }); const got = await res(await quiet(() => TR.handleTransferAnswer(rq('/transfers/x/accept', 'POST', {}), id('1', 1), 'accept', { kind: 'client', userId: NINA.userId, email: NINA.email, jwt: 'jwt-n', requestId: 't' }, {})));
  const to = (e) => mails.filter((m) => [].concat(m.to).includes(e)).map((m) => m.html).join(' '); return { got, old: to('olga@example.com'), studio: to('owner@studio.test'), nina: to('theo@oak.example') }; };
r = await accept();
ok('Olga’s email says her invoices still come to her until the studio changes it', r.got.status === 200 && r.old.includes('Invoices for Website and Website care still come to olga@example.com until Bright Studio changes that.'), r);
ok('…and the studio’s says who they go to', r.studio.includes('Invoices still go to Olga, olga@example.com until you say otherwise on the record of Oak Bakery.'), r.studio);
r = await accept({ presence_invoices: [], presence_recurring_invoices: [] });
ok('…with nothing left to bill, neither mentions invoices', r.old && r.studio && !/nvoices/.test(r.old + r.studio), r);

console.log(`\n════ WHO GETS THE INVOICES (sales 421): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
