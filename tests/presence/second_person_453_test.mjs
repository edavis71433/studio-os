// ── Sales 453: a second person on a customer doesn't change what the customer owes ───────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/second_person_453_test.mjs
// Oak Bakery is a customer nobody has invited to their portal yet. Dana Ortiz, who they were saved with, has two open jobs with
// invoices waiting, one of them past due. Robin Helper is put on them with "Add a person…", and not one of the studio's own pages
// may say anything else for it: not what they owe, whose job it is, what comes next, or Analytics. On those pages a job is the
// customer's its person is linked to, however many people are linked and whoever signs in. What a client can open, pay, cancel
// or be emailed goes by the strict rule as before (whose_deal_907, one_customer_388, portal_invoices_383), and no line of it
// may grow. All made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-453'); Deno.env.set('STRIPE_SECRET', ''); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-26T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OTHER = id('a', 3), OAK = id('c', 1), ELM = id('c', 2), WS = id('b', 1), UID = id('9', 1), AG = id('8', 1), PRJ = id('5', 1), TODAY = '2026-12-26';
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO } });
const P = '../../supabase/functions/presence';
const [CRM, AN, S, EXP, INV, ASK, C, D, ST, W, RET, CARD] = await Promise.all(['crm', 'analytics', 'sales', 'accounting_export', 'invoices_list', 'portal_ask', 'customers', 'client_delivery', 'statement', 'project_wrap', 'client_retainers', 'retainer_card'].map((f) => import(`${P}/routes/${f}.ts`)));
const [SHORT, SITES, RULE] = await Promise.all(['agency/plans_short', 'agency/overdue_sites', 'lib/customer_invoices'].map((f) => import(`${P}/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 700)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const theirs = { id: WS, client_id: OAK, status: 'live', edition: 'presence' }, inside = { ...owner, scope: { site_id: WS, name: 'Oak Bakery' } }, client = { kind: 'client', userId: id('9', 2), email: 'dana@example.com', jwt: 'jwt-c', requestId: 't' };
const rq = (path, method = 'GET', b, headers = {}) => new Request('https://fn.test/functions/v1/presence' + path, { method, headers: { 'x-dds-user-jwt': 'jwt-o', ...headers }, body: b ? JSON.stringify(b) : undefined });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

const PLAN = { status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_3', stripe_customer_id: 'cus_3' };
const deal = (n, person, o) => ({ id: id('e', n), site_id: STUDIO, title: 'Job ' + n, stage: 'proposal', contact_id: person ? id('d', person) : null, converted_client_id: null, converted_site_id: null, created_project_id: null, expected_value_cents: 70000 + n, retainer: null, next_step: null, next_step_at: null, source_submission_id: null, deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, updated_at: `2026-12-0${n}T00:00:00Z`, ...o });
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, name: 'Person ' + n, email: `p${n}@example.com`, phone: '', company: '', notes: '', client_id: null, tags: [], custom: {}, good_to_know: '', job_title: '', phone2: '', address: {}, found_via: '', merged_into: null, merge_record: null, deleted_at: null, created_at: `2026-10-0${n}T00:00:00Z`, updated_at: `2026-10-0${n}T00:00:00Z`, ...o });
const inv = (n, job, o) => ({ id: id('f', n), site_id: STUDIO, deal_id: id('e', job), customer_client_id: null, customer_site_id: null, title: 'Invoice ' + n, description: '', amount_cents: 40000, currency: 'usd', purpose: 'service', status: 'open', due_date: '2027-01-15', number: n, stripe_url: 'https://pay.example/' + n, first_sent_at: '2026-12-05T00:00:00Z', link_gen: 1, processing_since: null, payment_for: null, paid_at: null, paid_method: null, refunded_cents: 0, lines: [], deleted_at: null, created_at: `2026-12-0${n}T00:00:00Z`, ...o });
const EMPTY = ['presence_deal_tasks', 'presence_person_events', 'presence_person_emails', 'presence_deal_events', 'presence_support_requests', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_project_events', 'presence_project_messages', 'presence_proposals', 'presence_contracts', 'presence_estimates', 'presence_money_returns', 'presence_customer_costs', 'presence_recurring_invoices', 'presence_settings', 'presence_locations', 'presence_visits', 'presence_sales_templates', 'presence_plan_notices', 'presence_approvals', 'presence_media', 'presence_moments', 'presence_connections', 'presence_customer_endings', 'presence_site_members', 'presence_site_transfers', 'presence_monitor_connections', 'presence_project_steps', 'presence_project_tasks', 'presence_deleted_customers', 'contacts'];
const seed = (over = {}) => { db.fail.clear(); db.reset({
  presence_sites: [{ ...site }, { ...theirs, name: 'Oak Bakery', last_published_at: null }],
  clients: [{ id: OAK, name: 'Oak Bakery', email: null, contact_email: null, contact_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', home_site_id: STUDIO }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }], presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active' }],
  presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: PRJ, customer_client_id: OAK, customer_site_id: WS, status: 'active', deal_id: null, created_at: '2026-10-01T00:00:01Z' }],
  presence_projects: [{ id: PRJ, site_id: STUDIO, name: 'Oak Bakery', status: 'active', client_id: OAK, client_visible: true, deleted_at: null, created_at: '2026-10-01T00:00:01Z' }],
  presence_identity: [{ site_id: WS, business_name: 'Oak Bakery' }],
  // 1 is who they were saved with, and both open jobs are hers; 3 is a stranger with a job of his own
  presence_contacts: [contact(1, { name: 'Dana Ortiz', client_id: OAK, email: 'dana@example.com', phone: '(818) 555-0110', created_at: '2026-10-01T00:00:01Z' }), contact(3, { name: 'Vic Stone', email: 'vic@example.com' })],
  presence_deals: [deal(2, 1, { title: 'Menu pages' }), deal(3, 1, { title: 'Photo day', stage: 'won', retainer: PLAN }), deal(4, 3, { title: 'Vic’s shop' })],
  presence_invoices: [inv(2, 2, { title: 'Menu pages', amount_cents: 60000, due_date: '2026-12-10' }), inv(3, 3, { title: 'Photo day', amount_cents: 40000 }), inv(4, 4, { amount_cents: 7700, due_date: '2026-12-10' })],
  presence_proposals: [{ id: id('3', 1), site_id: STUDIO, deal_id: id('e', 3), title: 'Care', status: 'accepted', subtotal_cents: 0, line_items: [{ __meta__: { recurring: { label: 'Care', cents: 20000, every: 'month' } } }], page: null, decided_at: '2026-12-03T00:00:00Z', created_at: '2026-12-03T00:00:00Z', deleted_at: null }],
  presence_deal_events: [{ id: id('1', 1), site_id: STUDIO, deal_id: id('e', 3), kind: 'note', detail: { activity_kind: 'call', body: 'Talked about the photo day' }, actor: 'owner@studio.test', created_at: '2026-12-10T00:00:00Z' }, { id: id('1', 2), site_id: STUDIO, deal_id: id('e', 3), kind: 'invoice_paid', detail: { retainer: true, amount_cents: 15000 }, actor: null, created_at: '2026-12-15T16:00:00Z' }],
  ...Object.fromEntries(EMPTY.filter((t) => !['presence_proposals', 'presence_deal_events'].includes(t)).map((t) => [t, []])), ...over }); };
const addPerson = (b) => { const path = `/sales/customers/${OAK}/people`; return C.handleCustomerRoute(rq(path, 'POST', b), path, 'POST', site, owner, {}).then(res); };
const unzip = (buf) => { const u = new Uint8Array(buf), dv = new DataView(u.buffer), out = {}; let o = 0; while (o + 30 <= u.length && dv.getUint32(o, true) === 0x04034b50) { const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true), name = new TextDecoder().decode(u.slice(o + 30, o + 30 + nl)), at = o + 30 + nl + xl; out[name] = new TextDecoder().decode(u.slice(at, at + size)); o = at + size; } return out; };
const board = (principal) => AN.handleAnalyticsDashboard(rq('/analytics/dashboard?period=this_month', 'GET', null, { 'x-dds-scope-site': WS }), theirs, {}, principal).then(res);

/** What each of the studio's own pages says about Oak Bakery. */
const pages = {
  'Customers and Home: what each customer owes': () => S.handleSalesReceivables(rq(`/sales/receivables?today=${TODAY}`), site, owner, {}).then(res).then((r) => (r.data?.items || []).map((i) => [i.title, i.amount_cents, i.client_id, i.overdue])),
  'Sites: the past due mark': () => SITES.overdueWithSites(STUDIO, [{ id: WS, client_id: OAK }], TODAY).then((l) => l.map((i) => [i.id, i.customer_site_id])),
  'the record: what they owe': () => CRM.handleCrmRecord(rq('/crm/record?client_id=' + OAK), 'jwt-o', site, owner, {}).then(res).then((r) => [r.data?.highlights?.owed_cents, r.data?.highlights?.owed_unread]),
  'the record: All deals, each with what it waits on': () => CRM.handleCrmRecord(rq('/crm/record?client_id=' + OAK), 'jwt-o', site, owner, {}).then(res).then((r) => (r.data?.related_deals || []).map((d) => [d.title, d.owed_cents])),
  'the record opens on a job': () => CRM.handleCrmRecord(rq('/crm/record?client_id=' + OAK), 'jwt-o', site, owner, {}).then(res).then((r) => r.data?.identity?.deal_id),
  'inside their website: the way to their job': () => CRM.handleCrmProfile('jwt-o', theirs, inside, {}).then(res).then((r) => r.data?.context?.deal_id),
  'their conversation: the call logged on a job': () => CRM.handleCrmMessages(rq('/crm/messages?client_id=' + OAK), 'jwt-o', site, owner, {}).then(res).then((r) => /Talked about the photo day/.test(JSON.stringify(r.data || {}))),
  'what is coming up on their record': () => CRM.handleCrmActivity(rq(`/crm/activity?today=${TODAY}&client_id=${OAK}`), 'jwt-o', site, owner, {}).then(res).then((r) => (r.data?.upcoming || []).map((u) => u.title || u.what || u.text || JSON.stringify(u))),
  'their next step': () => { const path = `/sales/customers/${OAK}`; return C.handleCustomerRoute(rq(path), path, 'GET', site, owner, {}).then(res).then((r) => r.data?.next_job); },
  'a finished project: do they have a monthly plan?': () => W.carePlanOf(STUDIO, OAK),
  'Analytics with them open: the jobs and the money': () => board(inside).then((r) => { const s = r.data?.sales || r.data || {}; return [s.pipeline?.open, s.invoices, s.won]; }),
  'the Invoices page: whose each one is': () => INV.handleSalesInvoicesList(rq(`/sales/invoices?today=${TODAY}`), site, {}).then(res).then((r) => [(r.data?.items || []).map((i) => [i.title, i.business, i.person]), (r.data?.repeating || []).map((i) => [i.title, i.business, i.person])]),
  'Home: a plan that bills less than was agreed': () => SHORT.readPlansShort(STUDIO).then((l) => (l || []).map((p) => [p.deal_title, p.client_id])),
  'the bookkeeper’s copy: whose each payment is': () => EXP.handleAccountingExport(rq(`/sales/export/accounting?from=2026-12-01&to=${TODAY}&today=${TODAY}&tzo=480`), site, { ...owner, kind: 'client' }, {}).then(async (r) => { const f = r.status === 200 ? unzip(await r.arrayBuffer()) : {}; return [f['invoices.csv'], f['payments.csv']]; }),
};
/** What a client can open or pay, and what they would be emailed. */
const clientSees = {
  'the portal’s invoices and plans': () => D.handleClientBilling(rq('/client/billing'), theirs, client, {}).then(res).then((r) => [(r.data?.invoices || []).map((i) => i.name).sort(), (r.data?.retainers || []).length]),
  'the portal’s papers': () => D.handleClientDocuments(rq('/client/documents'), theirs, client, {}).then(res).then((r) => (r.data?.documents || []).map((d) => d.title)),
  'the invoices Settings, the pack and the portal’s Ask go by': async () => [((await RULE.waitingInvoicesOf(OAK, 'id,site_id,title')) || []).map((i) => i.title).sort(), ((await RULE.dealsOfCustomer(OAK, { select: 'title' })) || []).map((d) => d.title).sort()],
  'the statement from each job': async () => { const out = []; for (const n of [2, 3, 4]) { const r = await ST.handleStatement(rq(`/sales/statement?deal=${id('e', n)}&from=2026-11-01&to=2026-12-31&today=${TODAY}&format=json`), site, owner, {}).then(res); out.push(r.data?.owed_now_cents); } return out; },
};
const read = async (of) => { const out = {}; for (const [k, f] of Object.entries(of)) out[k] = await f().catch((e) => 'threw ' + (e && e.message)); return out; };
const each = (say, before, after) => { for (const k of Object.keys(before)) ok(`${say} · ${k}`, same(before[k], after[k]), { before: before[k], after: after[k] }); };

// ═══ one person: what the pages say today, so nothing below passes for being empty ═══
seed();
const one = await read(pages);
ok('Oak Bakery owes $1,000.00, $600.00 of it past due', same(one['Customers and Home: what each customer owes'].filter((i) => i[2] === OAK), [['Menu pages', 60000, OAK, true], ['Photo day', 40000, OAK, false]]) && same(one['the record: what they owe'], [100000, null]), one['Customers and Home: what each customer owes']);
ok('…Sites marks their website, and nobody marks the stranger’s', same(one['Sites: the past due mark'], [[id('f', 2), WS]]), one['Sites: the past due mark']);
ok('…their record lists both jobs, opens on the newest and has the call', one['the record: All deals, each with what it waits on'].length === 2 && one['the record opens on a job'] === id('e', 3) && one['inside their website: the way to their job'] === id('e', 3) && one['their conversation: the call logged on a job'] === true, one);
ok('…Analytics counts them, the Invoices page and the bookkeeper’s copy name them', /100000|60000/.test(JSON.stringify(one['Analytics with them open: the jobs and the money'])) && one['the Invoices page: whose each one is'][0].filter((i) => i[1] === 'Oak Bakery').length === 2 && /Oak Bakery/.test(one['the bookkeeper’s copy: whose each payment is'][1]), one);
ok('…their plan is theirs, and it bills less than was agreed', same(one['a finished project: do they have a monthly plan?'], { has_plan: true }) && same(one['Home: a plan that bills less than was agreed'], [['Photo day', OAK]]), one);

// ═══ "Add a person…": somebody new, and somebody already in Contacts ═══
for (const [who, b, over] of [['somebody new', { name: 'Robin Helper', phone: '(818) 555-0172' }, {}], ['somebody already in Contacts', { name: 'Robin Helper', email: 'robin@example.com' }, 'known']]) {
  const with2 = over === 'known' ? (x) => ({ presence_contacts: [...x.presence_contacts, contact(5, { name: 'Robin Helper', email: 'robin@example.com', phone: '(818) 555-0172', company: 'Helper Co', created_at: '2026-06-01T00:00:00Z' })] }) : () => ({});
  seed(); const more = with2(db.tables); for (const [t, l] of Object.entries(more)) db.tables[t] = l;
  const strictBefore = await read(clientSees);
  const r = await addPerson(b);
  ok(`${who} is added to Oak Bakery`, (r.status === 201 || r.status === 200) && r.data?.added === true && db.tables.presence_contacts.filter((c) => c.client_id === OAK).length === 2, r);
  each(who, one, await read(pages));
  const strictAfter = await read(clientSees);
  // nobody signs in and two people are linked: nothing of a job that isn't started is in the portal, as before (builder 907)
  ok(`${who} · what a client sees doesn’t grow by a line`, same(strictAfter['the portal’s invoices and plans'], [[], 0]) && same(strictAfter['the portal’s papers'], []) && same(strictAfter['the invoices Settings, the pack and the portal’s Ask go by'], [[], []]), strictAfter);
  ok(`${who} · a statement is about the jobs it was about before`, same(strictAfter['the statement from each job'], strictBefore['the statement from each job']) && same(strictBefore['the statement from each job'], [100000, 100000, 7700]), [strictBefore['the statement from each job'], strictAfter['the statement from each job']]);
}

// ═══ the helper has work of their own: on the studio's pages it is the customer's too, in the portal it isn't ═══
const HELPER = contact(5, { name: 'Robin Helper', email: 'robin@example.com', client_id: OAK, created_at: '2026-12-26T19:00:00Z' });
const JOB5 = deal(5, 5, { title: 'Robin’s garden site' }), INV5 = inv(5, 5, { title: 'Robin’s deposit', amount_cents: 40000 });
const three = () => { seed(); db.tables.presence_contacts.push(structuredClone(HELPER)); db.tables.presence_deals.push(structuredClone(JOB5)); db.tables.presence_invoices.push(structuredClone(INV5)); };
three(); let r = await read(pages);
ok('a job of the helper’s is on the customer’s record, and in what they owe', same(r['the record: what they owe'], [140000, null]) && r['the record: All deals, each with what it waits on'].length === 3, r['the record: what they owe']);
ok('…and under them on Customers and Home', r['Customers and Home: what each customer owes'].filter((i) => i[2] === OAK).reduce((a, i) => a + i[1], 0) === 140000, r['Customers and Home: what each customer owes']);
r = await read(clientSees);
ok('…and in nothing a client sees', same([r['the portal’s invoices and plans'], r['the portal’s papers']], [[[], 0], []]) && same(r['the statement from each job'], [100000, 100000, 7700]), r);

// Dana signs in now: the portal has her jobs and not the helper's
three(); db.tables.clients[0].email = 'dana@example.com'; r = await read(clientSees);
ok('Dana signs in: her portal has her own two invoices, never the helper’s', same(r['the portal’s invoices and plans'], [['Menu pages', 'Photo day'], 1]) && same(r['the invoices Settings, the pack and the portal’s Ask go by'], [['Menu pages', 'Photo day'], ['Menu pages', 'Photo day']]), r);
r = await RET.handleClientRetainerCancel(rq('/x', 'POST'), theirs, client, id('e', 5), {}).then(res);
ok('…and cancelling or changing the card on the helper’s job isn’t there', r.status === 404 && (await CARD.handleClientRetainerCard(rq('/x', 'POST'), theirs, client, id('e', 5), {}).then(res)).status === 404, r);
r = await read(pages);
ok('…the studio’s pages count all three jobs, whoever signs in', same(r['the record: what they owe'], [140000, null]) && r['Customers and Home: what each customer owes'].filter((i) => i[2] === OAK).length === 3, r['the record: what they owe']);

// ═══ whose it never is ═══
seed(); db.tables.presence_contacts.push(contact(5, { name: 'Robin Helper', client_id: OAK, deleted_at: '2026-12-20T00:00:00Z' })); db.tables.presence_deals.push(structuredClone(JOB5)); db.tables.presence_invoices.push(structuredClone(INV5));
r = await read(pages); ok('somebody who was removed: their job isn’t the customer’s', same(r['the record: what they owe'], [100000, null]), r['the record: what they owe']);
three(); db.tables.presence_deals.at(-1).converted_client_id = ELM; db.tables.clients.push({ id: ELM, name: 'Elm Cafe', email: null, contact_email: null, contact_id: null, deleted_at: null });
r = await read(pages); ok('a job made into another customer is that customer’s, whoever it is with', same(r['the record: what they owe'], [100000, null]) && r['Customers and Home: what each customer owes'].filter((i) => i[2] === OAK).length === 2, r['Customers and Home: what each customer owes']);
three(); db.tables.presence_deals.at(-1).deleted_at = '2026-12-20T00:00:00Z';
r = await read(pages); ok('a job that was deleted isn’t counted', same(r['the record: what they owe'], [100000, null]) && r['the record: All deals, each with what it waits on'].length === 2, r['the record: what they owe']);
// another studio has the same customer, a person and a job of its own with them
const twoStudios = () => { seed(); db.tables.presence_sites.push({ id: OTHER, client_id: id('a', 4), status: 'live', edition: 'presence' }); db.tables.presence_contacts.push(contact(6, { site_id: OTHER, name: 'Dana O.', client_id: OAK, email: 'dana@example.com' })); db.tables.presence_deals.push(deal(6, 6, { site_id: OTHER, title: 'Their other studio’s job', expected_value_cents: 990000 }), deal(7, 6, { site_id: OTHER, title: 'Won over there', stage: 'won', converted_client_id: OAK, converted_site_id: WS, converted_at: '2026-12-08T00:00:00Z', expected_value_cents: 880000 })); db.tables.presence_invoices.push(inv(6, 6, { site_id: OTHER, title: 'Theirs', amount_cents: 99000 }), inv(7, 7, { site_id: OTHER, title: 'Theirs too', amount_cents: 88000, customer_client_id: OAK, customer_site_id: WS })); };
twoStudios(); await addPerson({ name: 'Robin Helper' });
each('another studio works with them too', one, await read(pages));

// ═══ a read that fails is said, never a smaller number ═══
for (const [what, f, good] of [
  ['the record says what they owe couldn’t be read', pages['the record: what they owe'], (x) => x[1] === true && !x[0]],
  ['their conversation doesn’t come short', () => CRM.handleCrmMessages(rq('/crm/messages?client_id=' + OAK), 'jwt-o', site, owner, {}).then((r) => r.status), (x) => x === 502],
  ['Analytics gives neither figure', () => board(inside).then((r) => { const s = r.data?.sales || r.data || {}; return [r.status, s.pipeline, s.invoices]; }), (x) => same(x, [200, null, null])],
  ['Contacts, “owes you money”, says so', () => S.handleSalesContacts(rq('/sales/contacts?owes=1'), site, owner, {}).then((r) => r.status), (x) => x >= 500],
  ['Sites never says paid', () => SITES.overdueWithSites(STUDIO, [{ id: WS, client_id: OAK }], TODAY).then(() => 'read', () => 'threw'), (x) => x === 'threw'],
  ['Home says its list may be short', () => S.handleSalesReceivables(rq(`/sales/receivables?today=${TODAY}`), site, owner, {}).then(res).then((r) => r.data?.unsure), (x) => x === true],
  ['the bookkeeper’s copy isn’t made', () => EXP.handleAccountingExport(rq(`/sales/export/accounting?from=2026-12-01&to=${TODAY}&today=${TODAY}&tzo=480`), site, { ...owner, kind: 'client' }, {}).then((r) => r.status), (x) => x === 502],
]) { three(); db.fail.add('presence_contacts'); const x = await f(); db.fail.clear(); ok(`who is linked can’t be read: ${what}`, good(x), x); }

// ═══ Contacts, "owes you money": both of them do ═══
seed(); await addPerson({ name: 'Robin Helper' });
r = await S.handleSalesContacts(rq('/sales/contacts?owes=1'), site, owner, {}).then(res);
ok('Contacts, “owes you money”: the customer’s two people, and the stranger who owes for himself', same((Array.isArray(r.data) ? r.data : r.data?.items || r.data?.contacts || []).map((c) => c.name).sort(), ['Dana Ortiz', 'Robin Helper', 'Vic Stone']), r.data);

// ═══ Analytics has the studio's jobs only when it is the studio that is asking ═══
const figures = (x) => { const s = x.data?.sales || x.data || {}; return JSON.stringify([s.pipeline, s.won, s.recent_wins, s.invoices]); };
seed(); db.tables.presence_deals.push(deal(8, 1, { title: 'Website', stage: 'won', converted_client_id: OAK, converted_site_id: WS, converted_at: '2026-12-02T00:00:00Z', expected_value_cents: 640000 })); db.tables.presence_invoices.push(inv(8, 8, { amount_cents: 640000, customer_client_id: OAK, customer_site_id: WS }));
ok('the studio, with them open, has the job that made them a customer and its invoice', /640000/.test(figures(await board(inside))), figures(await board(inside)));
for (const [who, principal] of [['the business itself', client], ['a teammate of the business', { ...client, member: { site_id: WS, role: 'editor' } }], ['nobody named', undefined], ['the studio, inside another client', { ...owner, scope: { site_id: id('b', 9), name: 'Elm Cafe' } }]]) {
  const x = await board(principal);
  ok(`${who}: Analytics has nothing of the studio’s jobs or invoices`, x.status === 200 && !/640000|70002|70003|60000|40000|100000/.test(figures(x)), figures(x));
}

// ═══ the two rules can't be mixed up ═══
// The names without a suffix are the client's rule, so it is what a new page gets when it doesn't choose. The studio's rule is
// asked for by name, with the studio's own site, and only these files, each a page only the studio opens, may ask for it.
const STUDIO_PAGES = ['agency/overdue_sites.ts', 'agency/plans_short.ts', 'agency/routes.ts', 'routes/accounting_export.ts', 'routes/analytics.ts', 'routes/crm.ts', 'routes/customer_ending.ts', 'routes/customers.ts', 'routes/invoices_list.ts', 'routes/project_wrap.ts', 'routes/sales.ts'];
const CLIENT_DOORS = ['routes/client_delivery.ts', 'routes/client_retainers.ts', 'routes/retainer_card.ts', 'routes/portal_ask.ts', 'routes/handover_pack.ts', 'routes/commerce.ts', 'routes/statement.ts'];
const root = new URL(P + '/', import.meta.url), uses = [];
const walk = (dir) => { for (const e of Deno.readDirSync(new URL(dir, root))) { if (e.isDirectory) walk(dir + e.name + '/'); else if (e.name.endsWith('.ts') && dir + e.name !== 'lib/customer_invoices.ts' && /\b(?:dealsOfCustomer|customersOfPeople|customersOfDeals)ForStudio\b/.test(Deno.readTextFileSync(new URL(dir + e.name, root)))) uses.push(dir + e.name); } };
walk('');
ok('the studio’s rule is asked for by the studio’s own pages only', uses.length > 0 && uses.every((f) => STUDIO_PAGES.includes(f)), uses.filter((f) => !STUDIO_PAGES.includes(f)));
ok('…and by nothing a client opens, pays or is emailed', CLIENT_DOORS.every((f) => !uses.includes(f) && /customer_invoices\.ts/.test(Deno.readTextFileSync(new URL(f, root)))), CLIENT_DOORS.filter((f) => uses.includes(f)));
for (const n of ['dealsOfCustomerForStudio', 'customersOfPeopleForStudio', 'customersOfDealsForStudio']) ok(`${n} takes the studio’s own site first, and answers nobody’s without it`, typeof RULE[n] === 'function' && await RULE[n]('', OAK) === null, typeof RULE[n]);

console.log(`\n════ A SECOND PERSON (sales 453): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
