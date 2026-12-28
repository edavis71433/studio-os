// ── Sales 395: whose job is it, asked one way everywhere ─────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/whose_job_395_test.mjs
// Rosa signs in for Oak Bakery, a customer since their website. Rosa's second job isn't started yet (no Start building), so it
// names Rosa and not Oak Bakery, and so does its $500.00 invoice. The rule (lib/customer_invoices.ts, sales 388; on the studio's
// own pages its wider form, sales 453) says it is Oak Bakery's. Nine places still asked the old way and missed it, or called it Rosa's: the link from a
// customer to their deal, their conversation and what is coming up, Analytics, "owes you money" in Contacts, the portal's
// Ask, Home's list (home_one_list_r10_test.mjs), a retainer that bills too little, the bookkeeper's export and the Invoices page.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-395'); Deno.env.set('STRIPE_SECRET', ''); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OAK = id('c', 1), WS = id('b', 1), UID = id('9', 1), AG = id('8', 1);
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO } });
const P = '../../supabase/functions/presence';
const [CRM, AN, S, EXP, INV, ASK, SHORT] = await Promise.all(['routes/crm', 'routes/analytics', 'routes/sales', 'routes/accounting_export', 'routes/invoices_list', 'routes/portal_ask', 'agency/plans_short'].map((f) => import(`${P}/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 500)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const theirs = { id: WS, client_id: OAK, status: 'live', edition: 'presence' }, inside = { ...owner, scope: { site_id: WS } }, rosa = { kind: 'client', userId: id('9', 2), email: 'rosa@example.com', jwt: 'jwt-c', requestId: 't' };
const rq = (path, headers = {}) => new Request('https://fn.test/functions/v1/presence' + path, { headers: { 'x-dds-user-jwt': 'jwt-o', ...headers } });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

const deal = (n, person, o) => ({ id: id('e', n), site_id: STUDIO, title: 'Job ' + n, stage: 'proposal', contact_id: person ? id('d', person) : null, converted_client_id: null, converted_site_id: null, created_project_id: null, expected_value_cents: 70000 + n, retainer: null, next_step: null, next_step_at: null, source_submission_id: null, deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, updated_at: `2026-12-0${n}T00:00:00Z`, ...o });
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, name: 'Person ' + n, email: `p${n}@example.com`, phone: '', company: '', client_id: null, tags: [], deleted_at: null, created_at: `2026-10-0${n}T00:00:00Z`, updated_at: `2026-10-0${n}T00:00:00Z`, ...o });
const inv = (n, job, o) => ({ id: id('f', n), site_id: STUDIO, deal_id: id('e', job), customer_client_id: null, customer_site_id: null, title: 'Invoice ' + n, description: '', amount_cents: 50000, currency: 'usd', purpose: 'service', status: 'open', due_date: '2026-12-30', number: n, first_sent_at: '2026-12-05T00:00:00Z', link_gen: 1, stripe_url: null, processing_since: null, payment_for: null, paid_at: null, lines: [], deleted_at: null, created_at: `2026-12-0${n}T00:00:00Z`, ...o });
const DONE = deal(1, 1, { stage: 'won', converted_client_id: OAK, converted_site_id: WS, converted_at: '2026-11-02T00:00:00Z' });
const PLAN = { status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_2' };
const seed = (over = {}) => { db.fail.clear(); db.reset({
  presence_sites: [{ ...site }, { ...theirs }], clients: [{ id: OAK, name: 'Oak Bakery', email: 'rosa@example.com' }, { id: STUDIO_CLIENT, name: 'Studio' }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', home_site_id: STUDIO }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }], presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active' }],
  presence_service_links: [], presence_projects: [],
  // 1 signs in for Oak Bakery; 2 is their other person; 3 is a stranger
  presence_contacts: [contact(1, { name: 'Rosa Lind', client_id: OAK, email: 'rosa@example.com' }), contact(2, { name: 'Omar Lind', client_id: OAK }), contact(3, { name: 'Vic Stone' })],
  presence_deals: [DONE, deal(2, 1), deal(3, 3)], presence_invoices: [inv(2, 2), inv(3, 3)],
  ...Object.fromEntries(['presence_deal_tasks', 'presence_person_events', 'presence_deal_events', 'presence_support_requests', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_project_events', 'presence_project_messages', 'presence_proposals', 'presence_contracts', 'presence_estimates', 'presence_money_returns', 'presence_customer_costs', 'presence_recurring_invoices', 'presence_settings', 'presence_identity', 'presence_locations', 'presence_visits', 'presence_sales_templates', 'presence_plan_notices', 'presence_approvals', 'presence_media', 'presence_moments', 'presence_connections'].map((t) => [t, []])),
  ...over }); };

// ═══ inside their website: the way to their deal ═══
const profile = () => CRM.handleCrmProfile('jwt-o', theirs, inside, {}).then(res);
seed({ presence_deals: [deal(2, 1), deal(3, 3)] });
let r = await profile();
ok('a customer whose only job isn’t started yet still has a way to it', r.data?.context?.deal_id === id('e', 2), r.data?.context);
seed(); r = await profile();
ok('…and one with a started job opens that one, not the newer one', r.data?.context?.deal_id === id('e', 1), r.data?.context);

// ═══ their conversation, and what is coming up ═══
const CALL = { id: id('1', 1), site_id: STUDIO, deal_id: id('e', 2), kind: 'note', detail: { activity_kind: 'call', body: 'Talked about the new menu' }, actor: 'owner@studio.test', created_at: '2026-12-10T00:00:00Z' };
const activity = (q) => CRM.handleCrmActivity(rq('/crm/activity?today=2026-12-21&' + q), 'jwt-o', site, owner, {}).then(res);
const link = { presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: id('5', 1), customer_client_id: OAK, customer_site_id: WS, status: 'active', created_at: '2026-11-01T00:00:00Z' }] };
seed({ ...link, presence_deals: [deal(2, 1), deal(3, 3)], presence_deal_events: [CALL] });
r = await CRM.handleCrmMessages(rq('/crm/messages?client_id=' + OAK), 'jwt-o', site, owner, {}).then(res);
ok('a call logged on a job that isn’t started is in their conversation', /Talked about the new menu/.test(JSON.stringify(r.data || {})), r);
const upcoming = (x) => JSON.stringify(x.data?.upcoming || x.data || {});
seed(link); r = await activity('client_id=' + OAK);
ok('the $500.00 on it is in what’s coming up on their record, and a stranger’s isn’t', /Invoice 2 \(\$500\)/.test(upcoming(r)) && !/Invoice 3/.test(upcoming(r)), upcoming(r));
r = await activity('client_id=' + OAK + '&deal=' + id('e', 1));
// …and naming one of their deals takes nothing away: every read after a save names one, and the other job's bills went (sales 461)
ok('…a record opened on one of their deals shows what they owe on the others too', r.status === 200 && /Invoice 2/.test(upcoming(r)) && !/Invoice 3/.test(upcoming(r)), upcoming(r));
db.fail.add('presence_contacts'); r = await CRM.handleCrmMessages(rq('/crm/messages?client_id=' + OAK), 'jwt-o', site, owner, {}).then(res); db.fail.clear();
ok('…their jobs unread: the conversation says it couldn’t load, never a shorter one', r.status === 502, r);

// ═══ Analytics, inside their website ═══
const board = () => AN.handleAnalyticsDashboard(rq('/analytics/dashboard?period=this_month', { 'x-dds-scope-site': WS }), theirs, {}, inside).then(res);
seed(); r = await board();
ok('Analytics counts the job still open and the $500.00 waiting, and nobody else’s', /70002/.test(JSON.stringify(r.data?.sales || r.data)) && !/70003|140005/.test(JSON.stringify(r.data?.sales || r.data)) && /50000/.test(JSON.stringify(r.data?.sales || r.data)) && !/100000/.test(JSON.stringify(r.data?.sales || r.data)), r.data?.sales || r.data);
db.fail.add('presence_contacts'); r = await board(); db.fail.clear();
ok('…unread, neither figure is given: never a smaller number', r.status === 200 && !/70001/.test(JSON.stringify(r.data)) && (r.data?.sales ? r.data.sales.pipeline : r.data?.pipeline) === null && (r.data?.sales ? r.data.sales.invoices : r.data?.invoices) === null, r.data?.sales || r.data);

// sales item 450: one saved without sending was in "Sent" and in what they owe, and one being paid read Overdue. The box
// says what Home, Invoices and their record say
{
  const four = [inv(2, 2, { title: 'Balance', amount_cents: 40000 }), inv(4, 1, { title: 'Late one', amount_cents: 60000, due_date: '2026-12-10', customer_client_id: OAK }), inv(5, 2, { title: 'Deposit', amount_cents: 40000, first_sent_at: null, link_gen: 0 }), inv(6, 1, { title: 'Draft past its day', amount_cents: 700, due_date: '2026-12-10', first_sent_at: null, link_gen: 0, customer_client_id: OAK })];
  seed({ presence_invoices: four });
  const box = async () => { const x = await board(); return (x.data?.sales || x.data).invoices; }, owed = async () => (await S.handleSalesReceivables(rq('/sales/receivables?today=2026-12-21'), site, owner, {}).then(res)).data;
  let iv = await box(), home = await owed();
  ok('Analytics leaves out the invoices nobody has sent: $1,000 outstanding, $400 sent and $600 overdue, as Home has it', iv?.outstanding_cents === 100000 && iv.sent_cents === 40000 && iv.overdue_cents === 60000 && same([iv.sent_count, iv.overdue_count], [1, 1]) && home?.total_cents === iv.outstanding_cents && home.overdue_cents === iv.overdue_cents, [iv, home?.total_cents, home?.overdue_cents]);
  db.tables.presence_invoices.push(inv(7, 1, { title: 'Being paid', amount_cents: 2000, due_date: '2026-12-10', processing_since: '2026-12-20T00:00:00Z', customer_client_id: OAK }));
  iv = await box(); home = await owed();
  ok('…a payment on its way is said on its own: not outstanding, never overdue', iv?.processing_cents === 2000 && iv.processing_count === 1 && iv.outstanding_cents === 100000 && iv.overdue_cents === 60000 && home?.total_cents === 100000 && home.processing_cents === 2000, [iv, home?.total_cents, home?.processing_cents]);
  seed({ presence_invoices: [four[2]] }); iv = await box();
  ok('…only a draft: nothing sent, nothing owed', iv?.sent_count === 0 && iv.overdue_count === 0 && iv.paid_count === 0 && iv.outstanding_cents === 0, iv);
  // sales item 532: money given back isn't Paid
  const paid = (n, more) => inv(n, 1, { status: 'paid', amount_cents: 60000, paid_at: new Date().toISOString(), customer_client_id: OAK, ...more });
  seed({ presence_invoices: [paid(8, { refunded_cents: 20000 }), paid(9, { refunded_cents: 60000 }), paid(10, { dispute_status: 'open' })] }); iv = await box();
  ok('…of three paid ones, one part refunded, one refunded whole and one asked back by the bank: $400 is Paid', iv?.paid_cents === 40000 && iv.paid_count === 1 && iv.back_count === 2, iv);
}

// ═══ Contacts, "owes you money" ═══
const owes = () => S.handleSalesContacts(rq('/sales/contacts?owes=1'), site, owner, {}).then(res);
seed(); r = await owes();
const names = (x) => (Array.isArray(x.data) ? x.data : x.data?.items || x.data?.contacts || []).map((c) => c.name).sort();
ok('all of the customer’s people owe it, as they do an invoice that names them', same(names(r), ['Omar Lind', 'Rosa Lind', 'Vic Stone']), r.data);
db.fail.add('presence_contacts'); r = await owes(); db.fail.clear();
ok('…unread, it says so, never a shorter list', r.status >= 500, r);

// ═══ the portal's Ask ═══
const facts = () => ASK.gatherFacts(theirs, rosa, STUDIO, '2026-12-21', 480, []);
seed({ presence_invoices: [] });
ok('the portal’s Ask answers a customer with no papers', !!(await facts()));
db.fail.add('presence_deals');
ok('…and answers nothing when their jobs can’t be read', (await facts()) === null); db.fail.clear();

// ═══ a retainer that bills less than was agreed ═══
const agreed = (n, cents) => ({ id: id('3', n), site_id: STUDIO, deal_id: id('e', 2), title: 'Care', status: 'accepted', subtotal_cents: 0, line_items: [{ __meta__: { recurring: { label: 'Care', cents, every: 'month' } } }], page: null, decided_at: `2026-12-0${n}T00:00:00Z`, created_at: `2026-12-0${n}T00:00:00Z`, deleted_at: null });
seed({ presence_deals: [DONE, deal(2, 1, { stage: 'won', retainer: PLAN })], presence_proposals: [agreed(1, 15000), agreed(2, 5000)] });
let short = await SHORT.readPlansShort(STUDIO);
ok('Home’s "agreed to $200 a month" is the customer’s, though the job isn’t started', short?.length === 1 && short[0].client_id === OAK, short);
db.fail.add('presence_contacts'); short = await SHORT.readPlansShort(STUDIO); db.fail.clear();
ok('…unread, it says it couldn’t look', short === null, short);

// ═══ the Invoices page ═══
const page = () => INV.handleSalesInvoicesList(rq('/sales/invoices?today=2026-12-21'), site, {}).then(res);
const row = (x, n) => (x.data?.items || []).find((i) => i.id === id('f', n)) || {};
seed({ presence_deals: [DONE, deal(2, 1, { retainer: PLAN }), deal(3, 3)], presence_recurring_invoices: [{ id: id('7', 1), site_id: STUDIO, deal_id: id('e', 2), title: 'Hosting', amount_cents: 9900, currency: 'usd', every: 'month', status: 'active', next_on: '2027-01-01', taxed: false, deleted_at: null, created_at: '2026-12-01T00:00:00Z' }] });
r = await page();
ok('its invoice is under Oak Bakery with Rosa beside it, as it will be once the job starts', row(r, 2).business === 'Oak Bakery' && row(r, 2).person === 'Rosa Lind', row(r, 2));
ok('…a stranger’s stays under their own name', row(r, 3).business === '' && row(r, 3).person === 'Vic Stone', row(r, 3));
ok('…and so are its retainer and what repeats on it', (r.data?.repeating || []).length === 2 && r.data.repeating.every((x) => x.business === 'Oak Bakery'), r.data?.repeating);
db.tables.presence_deals[1].converted_client_id = OAK;
const after = await page();
ok('Start building moves nothing: the same line before and after', same([row(r, 2).business, row(r, 2).person], [row(after, 2).business, row(after, 2).person]));
db.tables.presence_deals[1].converted_client_id = null; db.fail.add('clients'); r = await page(); db.fail.clear();
ok('…the names unread: the page still lists the money, under the person', r.status === 200 && row(r, 2).amount_cents === 50000 && row(r, 2).person === 'Rosa Lind', r);

// ═══ the bookkeeper's export ═══
const unzip = (buf) => { const u = new Uint8Array(buf), dv = new DataView(u.buffer), out = {}; let o = 0; while (o + 30 <= u.length && dv.getUint32(o, true) === 0x04034b50) { const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true), name = new TextDecoder().decode(u.slice(o + 30, o + 30 + nl)), at = o + 30 + nl + xl; out[name] = new TextDecoder().decode(u.slice(at, at + size)); o = at + size; } return out; };
const books = () => EXP.handleAccountingExport(rq('/sales/export/accounting?from=2026-12-01&to=2026-12-21&today=2026-12-21&tzo=480'), site, { ...owner, kind: 'client' }, {});
seed({ presence_deals: [DONE, deal(2, 1, { retainer: PLAN }), deal(3, 3)],
  presence_deal_events: [{ id: id('1', 2), site_id: STUDIO, deal_id: id('e', 2), kind: 'invoice_paid', detail: { retainer: true, amount_cents: 15000 }, created_at: '2026-12-15T16:00:00Z' }],
  presence_customer_costs: [{ id: id('2', 1), site_id: STUDIO, deal_id: id('e', 2), invoice_id: null, customer_client_id: null, label: 'Photos', amount_cents: 2500, spent_on: '2026-12-10', note: '', deleted_at: null, created_at: '2026-12-10T00:00:00Z' }] });
let got = await books(), files = got.status === 200 ? unzip(await got.arrayBuffer()) : {};
ok('the bookkeeper’s invoices.csv has it under Oak Bakery', /0002,Oak Bakery,/.test(files['invoices.csv'] || ''), files['invoices.csv'] || String(got.status));
ok('…a stranger’s under their own name', /0003,Vic Stone,/.test(files['invoices.csv'] || ''), files['invoices.csv'] || '');
ok('…the monthly payment on it too', /12\/15\/2026,Oak Bakery,/.test(files['payments.csv'] || ''), files['payments.csv'] || '');
ok('…and what was spent on it', /Oak Bakery/.test(files['costs.csv'] || ''), files['costs.csv'] || Object.keys(files));
for (const t of ['clients', 'presence_contacts']) { db.fail.add(t); got = await books(); db.fail.clear(); ok(`…${t} unread: nothing is downloaded`, got.status === 502, String(got.status)); }

console.log(`\n════ WHOSE JOB IS IT (sales 395): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
