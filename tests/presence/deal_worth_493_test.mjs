// Sales item 493: one sum for what a deal is worth. A deal with no value typed counted by its invoices on Pipeline (builder
// item 812) and as nothing on Analytics, so the two pages gave two answers about the same open deals in the same minute.
// Pipeline's numbers, Analytics' cards, Analytics' printed reports and the weekly email are asked here about one book, and
// must agree. The real handlers on the shared pretend database; made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/deal_worth_493_test.mjs
Deno.env.set('RESEND_KEY', 're_test'); Deno.env.set('OPS_ALERT_EMAIL', 'owner@studio.example');   // the weekly email is captured, never sent
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-18T20:00:00Z', { ticking: true });   // noon in Burbank
const db = installFakePostgrest({ ownSite: { jwt: '11111111-1111-4111-8111-111111111111' } });   // the signed-in person's own site: Analytics inside a customer reads the asking studio's book (sales 453)
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, String(note).slice(0, 500)); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}`);
const P = '../../supabase/functions/presence';
const [S, A, L] = await Promise.all([import(`${P}/routes/sales.ts`), import(`${P}/routes/analytics.ts`), import(`${P}/commerce/lifecycle.ts`)]);

const SITE = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222';
const WS = '33333333-3333-4333-8333-333333333333', CUST = '44444444-4444-4444-8444-444444444444';
const id = (n) => `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`;
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const theirs = { id: WS, client_id: CUST, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@studio.example', jwt: 'jwt', requestId: 't' };
const deal = (n, title, stage, cents, over) => ({ id: id(n), site_id: SITE, title, stage, expected_value_cents: cents, source: 'manual', source_submission_id: null, contact_id: null, found_via: null, lost_reason: null, converted_client_id: null, converted_site_id: null, converted_at: null, created_at: '2026-12-01T20:00:00Z', updated_at: '2026-12-15T20:00:00Z', deleted_at: null, ...over });
const inv = (n, job, cents, over) => ({ id: `ffffffff-0000-4000-8000-${String(n).padStart(12, '0')}`, site_id: SITE, deal_id: id(job), title: 'Invoice ' + n, amount_cents: cents, status: 'open', due_date: null, paid_at: null, payment_for: null, customer_client_id: null, customer_site_id: null, first_sent_at: null, link_gen: 0, stripe_url: null, processing_since: null, deleted_at: null, created_at: '2026-12-10T20:00:00Z', ...over });
const move = (n, to, at) => ({ id: `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`, site_id: SITE, deal_id: id(n), kind: 'stage_change', from_stage: 'proposal', to_stage: to, detail: {}, created_at: at });
const BOOK = () => ({
  presence_deals: [
    deal(1, 'Harbor Labs contract', 'lead', 0),                         // no value typed: worth its two invoices, $2,750
    deal(2, 'Pine Cafe site', 'lead', null),                            // no value, and nothing on it that counts
    deal(3, 'Evening Blooms site', 'proposal', 240000),                 // a typed value wins over its deposit
    deal(4, 'Vet clinic', 'won', 0),                                    // won, worth the invoice it was paid
    deal(5, 'Pottery studio', 'lost', 0),
    deal(6, 'Bike shop', 'qualified', 0, { converted_client_id: CUST, converted_site_id: WS, converted_at: '2026-12-02T18:00:00Z' }),   // a customer: won, whatever its step says
  ],
  presence_invoices: [
    inv(1, 1, 200000), inv(2, 1, 75000, { status: 'draft' }),
    inv(3, 1, 50000, { status: 'paid', payment_for: 'ffffffff-0000-4000-8000-000000000001', paid_at: '2026-12-11T20:00:00Z' }),   // a payment toward the first: part of it, not more
    inv(4, 2, 99900, { status: 'void' }), inv(5, 2, 77700, { deleted_at: '2026-12-11T20:00:00Z' }),
    inv(6, 3, 120000), inv(7, 4, 65000, { status: 'paid', paid_at: '2026-12-12T20:00:00Z' }), inv(8, 5, 12000),
    inv(9, 6, 30000, { customer_client_id: CUST, customer_site_id: WS }),
    inv(10, 1, 40000, { site_id: '99999999-9999-4999-8999-999999999999' }),   // another studio's row is nobody's here
  ],
  presence_deal_events: [move(4, 'won', '2026-12-10T18:00:00Z'), move(5, 'lost', '2026-12-09T18:00:00Z')],
  presence_contacts: [], presence_form_submissions: [], presence_support_requests: [], presence_money_returns: [], presence_monitor_connections: [],
  presence_identity: [{ site_id: SITE, email: 'owner@studio.example' }], presence_ops_state: [{ id: 1, last_digest_at: null }],
  presence_sites: [{ ...site }, { ...theirs }],
});
const req = (path, headers = {}) => new Request('https://fn.test/functions/v1/presence' + path, { headers });
const data = async (r) => (await r.json().catch(() => ({}))).data || {};
const pipeline = () => S.handleSalesSummary(req('/sales/summary?today=2026-12-18&tzo=480'), site, owner, {}).then(data);
const reports = () => S.handleSalesReports(req('/sales/reports?today=2026-12-18'), site, owner, {}).then(data);
const cards = () => A.handleAnalyticsDashboard(req('/analytics/dashboard?period=this_month&tzo=480'), site, {}, owner).then(data);
const inside = () => A.handleAnalyticsDashboard(req('/analytics/dashboard?period=this_month&tzo=480', { 'x-dds-scope-site': WS }), theirs, {}, { ...owner, kind: 'staff', scope: { site_id: WS } }).then(data);
const mail = () => db.log.filter((c) => c.method === 'POST' && c.url.startsWith('/emails')).map((c) => String(c.body?.html || '')).pop() || '';
const values = (list) => Object.fromEntries((list || []).map((s) => [s.stage, s.value_cents]));
const only = (o) => ({ lead: o.lead, qualified: o.qualified, proposal: o.proposal, contract: o.contract });
const askedInvoices = () => db.log.filter((c) => c.method === 'GET' && c.url.includes('presence_invoices?') && c.url.includes('payment_for=is.null'));

// ═══ the same book, asked in four places ═══
const OPEN = { lead: 275000, qualified: 0, proposal: 240000, contract: 0 };
db.reset(BOOK()); const p = await pipeline();
eq('Pipeline: a deal with no value is worth its invoices, a payment toward one not twice', [p.open, only(values(p.by_stage))], [{ count: 3, value_cents: 515000 }, OPEN]);
eq('Pipeline: won this month, by the same rule', p.won_month, { count: 2, value_cents: 95000 });
db.reset(BOOK()); const r = await reports();
eq('Analytics, the printed report: each step says what Pipeline says', only(values(r.pipeline?.rows)), OPEN);
eq('…and so do its total and what is expected', [r.pipeline?.value_cents, r.pipeline?.expected_cents], [p.open.value_cents, p.expected?.value_cents]);
eq('…step by step too', (r.pipeline?.rows || []).map((x) => [x.stage, x.expected_cents]), (p.by_stage || []).filter((x) => x.stage in OPEN).map((x) => [x.stage, x.expected_cents]));
eq('…and what was won, and what was not a fit', [r.outcomes?.won, r.outcomes?.lost], [{ count: 2, value_cents: 95000 }, { count: 1, value_cents: 12000 }]);
db.reset(BOOK()); const c = await cards();
eq('Analytics, the cards: the open pipeline is Pipeline’s', [c.sales?.pipeline?.open, only(values(c.sales?.pipeline?.stages))], [p.open, OPEN]);
eq('…won this month and the latest wins as well', [c.sales?.won?.this_month, c.sales?.recent_wins], [p.won_month, p.recent_wins]);
eq('…each win at what it was worth', (p.recent_wins || []).map((w) => [w.title, w.value_cents]), [['Vet clinic', 65000], ['Bike shop', 30000]]);
db.reset(BOOK()); await L.runWeeklyDigest(Date.parse('2026-12-21T20:00:00Z'));   // it goes on a Monday (builder item 751)
ok('The weekly email gives the same open pipeline', mail().includes('<strong>$5,150.00</strong> in open pipeline across 3 deals.'), mail().slice(mail().indexOf('Your business'), mail().indexOf('Your business') + 900));

// ═══ inside one customer: their deals, at the same worth ═══
db.reset(BOOK()); const x = await inside();
eq('Analytics inside a customer’s website: their deal at what it is worth, and nobody else’s', [x.sales?.won?.this_month, x.sales?.pipeline?.open], [{ count: 1, value_cents: 30000 }, { count: 0, value_cents: 0 }]);
ok('…asking only for that deal’s invoices', askedInvoices().length === 1 && askedInvoices()[0].url.includes(id(6)) && !askedInvoices()[0].url.includes(id(1)), JSON.stringify(askedInvoices().map((q) => q.url)));

// ═══ a book where every deal has its value costs no read more ═══
db.reset({ ...BOOK(), presence_deals: BOOK().presence_deals.map((d) => ({ ...d, expected_value_cents: d.expected_value_cents || 1000 })) });
await pipeline(); await reports(); await cards();
eq('with a value on every deal no invoice is asked for', askedInvoices().length, 0);

// ═══ the invoices can’t be read: every place keeps the deals’ own values, and they still agree ═══
const real = globalThis.fetch;
const unread = async (go) => { globalThis.fetch = (url, init) => (String(url).includes('presence_invoices?') && String(url).includes('payment_for=is.null') ? Promise.resolve(new Response('{}', { status: 503 })) : real(url, init)); try { return await go(); } finally { globalThis.fetch = real; } };
db.reset(BOOK()); const [pf, rf, cf] = [await unread(pipeline), await unread(reports), await unread(cards)];
eq('unread, the values typed stand, the same in each', [pf.open?.value_cents, rf.pipeline?.value_cents, cf.sales?.pipeline?.open?.value_cents], [240000, 240000, 240000]);
ok('…and nothing else is lost with them', pf.open?.count === 3 && rf.outcomes?.won?.count === 2 && cf.sales?.won?.this_month?.count === 2);

// ═══ many deals ═══
{
  const many = Array.from({ length: 250 }, (_, i) => deal(1000 + i, 'Deal ' + i, 'lead', 0));
  db.reset({ ...BOOK(), presence_deals: many, presence_invoices: many.map((_, i) => inv(1000 + i, 1000 + i, 100)), presence_deal_events: [] });
  const [a, b, d] = [await pipeline(), await reports(), await cards()];
  eq('250 deals with no value: every one counts, in all three', [a.open?.value_cents, b.pipeline?.value_cents, d.sales?.pipeline?.open?.value_cents], [25000, 25000, 25000]);
}

console.log(`\n════ WHAT A DEAL IS WORTH (sales 493): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
Deno.exit(fail ? 1 : 0);
