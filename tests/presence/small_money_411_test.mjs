// ── Five small money faults, read again in the live code on Dec 22 2026 ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_money_411_test.mjs
// Sales 411: "Stripe this month" on Invoices counted the last day of the month before.
// Sales 345 (F479): the bookkeeper's export read a whole period on one clock offset, and gave a rate
//   that doesn't multiply back to the line.
// Sales 346: a retainer that couldn't be read was left out of the client's portal without a word.
// Sales 360 (F475): "won" was decided three ways. One rule: lib/deal_closes.ts isWonDeal.
// Sales 360 (F527): a deal won and never converted had no "Won on" day in Download my data.
// Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-18T20:00:00Z', { ticking: true });   // noon in Burbank

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_411');
const db = installFakePostgrest();
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, String(note).slice(0, 400)); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}`);
const jres = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

let taken = [];   // what Stripe took: { type, amount, fee, net, created }
const inner = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.hostname !== 'api.stripe.com') return inner(input, init);
  if (!u.pathname.endsWith('/balance_transactions')) return jres({ object: 'list', has_more: false, data: [] });
  const from = Number(u.searchParams.get('created[gte]')), to = Number(u.searchParams.get('created[lt]'));   // as Stripe does: only the span asked for
  return jres({ object: 'list', has_more: false, data: taken.filter((t) => t.type === u.searchParams.get('type') && t.created >= from && t.created < to) });
};

const P = '../../supabase/functions/presence';
const [MH, A, X, D, L, R, C, S, CR, CD] = await Promise.all(['routes/money_home', 'lib/accounting_export', 'routes/accounting_export', 'lib/deal_closes', 'lib/sales_lifecycle', 'lib/sales_reports', 'lib/analytics_dashboard', 'routes/sales_export', 'routes/client_retainers', 'routes/client_delivery'].map((f) => import(`${P}/${f}.ts`)));

const SITE = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222', CUST = '66666666-6666-4666-8666-666666666666';
const id = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DEAL = id('aaaaaaaa', 1), PERSON = id('cccccccc', 1);
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const staff = { kind: 'staff', userId: 'u-staff', email: 'staff@platform.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const owner = { kind: 'client', userId: 'u-owner', email: 'owner@studio.example', jwt: 'jwt', requestId: 't' };
const unzip = (buf) => { const u = new Uint8Array(buf), dv = new DataView(u.buffer), out = {}; let o = 0; while (o + 30 <= u.length && dv.getUint32(o, true) === 0x04034b50) { const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true); const name = new TextDecoder().decode(u.slice(o + 30, o + 30 + nl)); out[name] = new TextDecoder().decode(u.slice(o + 30 + nl + xl, o + 30 + nl + xl + size)); o += 30 + nl + xl + size; } return out; };

// ═══ sales 411: Stripe this month ═══
{
  const at = (iso) => Math.floor(Date.parse(iso) / 1000);
  taken = [
    { type: 'charge', amount: 70000, fee: 2060, net: 67940, created: at('2026-11-30T20:00:00Z') },    // noon on Nov 30 in Burbank
    { type: 'charge', amount: 50000, fee: 1480, net: 48520, created: at('2026-12-01T07:59:00Z') },    // 11:59 PM on Nov 30
    { type: 'payment', amount: 10000, fee: 80, net: 9920, created: at('2026-12-01T08:00:00Z') },      // midnight on Dec 1
    { type: 'charge', amount: 20000, fee: 610, net: 19390, created: at('2026-12-10T18:00:00Z') },
  ];
  const strip = async (zone) => {
    db.reset({ presence_invoices: [], presence_deal_events: [], presence_money_returns: [], presence_locations: zone ? [{ id: id('10cafe00', 1), site_id: SITE, timezone: zone, created_at: '2026-01-01T00:00:00Z' }] : [] });
    MH.forgetStripeStrip();
    const r = await MH.handleMoneyHome(new Request('https://fn.test/functions/v1/presence/sales/money-home?today=2026-12-18'), site, staff, {});
    return (await r.json()).data.stripe;
  };
  let s = await strip('America/Los_Angeles');
  eq('411: only payments whose day in the studio’s zone is this month', [s?.paid_online_cents, s?.fee_cents, s?.net_cents], [30000, 690, 29310]);
  s = await strip('Pacific/Auckland');   // 13 hours ahead: its December starts at 11:00 UTC on Nov 30
  eq('411: far ahead of London, the first hours of the month are still in it', [s?.paid_online_cents, s?.fee_cents], [150000, 4230]);
}

// ═══ sales 345, F479: the bookkeeper's export ═══
{
  const day = (tz) => S.studioDayOf(tz);
  const P1 = { from: '2026-06-01', to: '2026-12-31' };
  const inv = (n, over) => ({ id: `i${n}`, number: n, title: `Job ${n}`, amount_cents: 10000, status: 'paid', issued_at: '2026-06-01T17:00:00Z', paid_method: 'check', business: 'Oak Bakery', lines: [], ...over });
  const pay = A.paymentExportRows([inv(1, { paid_at: '2026-07-01T06:30:00Z' }), inv(2, { paid_at: '2026-12-02T07:30:00Z' })], [], P1, day('America/Los_Angeles'));
  eq('345: each payment is on its own day, summer and winter in one file', pay.rows.map((r) => r[0]), ['06/30/2026', '12/01/2026']);
  const rowsOf = (lines, cents) => A.invoiceExportRows([inv(3, { amount_cents: cents, lines })], P1, day('')).rows.map((r) => [r[6], r[7], r[8], r[9]]);
  eq('345: three at an uneven total is one line at its total, in words', rowsOf([{ label: 'Chairs', qty: 3, amount_cents: 10000 }], 10000), [['Chairs (3 for $100.00)', '1', '100.00', '100.00']]);
  eq('345: a whole price each stays as it was', rowsOf([{ label: 'Pages', qty: 4, amount_cents: 10000 }], 10000), [['Pages', '4', '25.00', '100.00']]);

  const world = (zone, paid = '2026-07-01T07:30:00Z') => ({   // 12:30 AM on July 1 in Burbank
    presence_invoices: [
      { id: id('ffffffff', 1), site_id: SITE, number: 41, title: 'Website', amount_cents: 80000, status: 'paid', paid_at: paid, paid_method: 'cash', created_at: '2026-06-10T17:00:00Z', first_sent_at: '2026-06-10T17:00:00Z', deal_id: DEAL, deleted_at: null, lines: [] },
    ],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Oak website', contact_id: PERSON, converted_client_id: CUST, stage: 'won' }],
    presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Rosa Lind', email: 'rosa@example.com' }],
    clients: [{ id: CUST, name: 'Oak Bakery', email: 'office@example.com' }],
    presence_deal_events: [], presence_money_returns: [], presence_customer_costs: [],
    presence_locations: [{ id: id('10cafe00', 1), site_id: SITE, timezone: zone, created_at: '2026-01-01T00:00:00Z' }],
  });
  const get = (q) => X.handleAccountingExport(new Request(`https://fn.test/functions/v1/presence/sales/export/accounting?${q}`), site, owner, {});
  const Q = 'from=2026-06-01&to=2026-12-18&tzo=480&today=2026-12-18';   // the page's clock is winter's
  db.reset(world('America/Los_Angeles'));
  let r = await get(Q), files = r.status === 200 ? unzip(await r.arrayBuffer()) : {};
  ok('345: the download, asked in December, puts a payment made at 12:30 AM on July 1 on July 1', String(files['payments.csv']).includes('07/01/2026,Oak Bakery,0041'), files['payments.csv']);
  ok('345: READ-ME says whose days they are', String(files['READ-ME.txt']).includes('Dates are your studio') && String(files['READ-ME.txt']).includes('America/Los_Angeles'), files['READ-ME.txt']);
  db.reset(world('America/New_York', '2026-07-01T04:30:00Z'));
  r = await get(Q); files = r.status === 200 ? unzip(await r.arrayBuffer()) : {};
  ok('345: a studio in New York has it on July 1, wherever the page is open', String(files['payments.csv']).includes('07/01/2026,Oak Bakery,0041'), files['payments.csv']);
  db.reset(world('America/New_York')); db.fail.add('presence_locations');
  r = await get(Q);
  ok('345: a zone that couldn’t be read downloads nothing, never a guess', r.status === 502 && /nothing was downloaded/.test((await r.json()).message), r.status);
  db.fail.clear();
}

// ═══ sales 346: a retainer that can't be read ═══
{
  const world = () => ({
    clients: [{ id: CUST, name: 'Oak Bakery', email: 'rosa@example.com' }],
    presence_invoices: [], presence_locations: [], presence_money_returns: [], presence_customer_people: [], presence_client_members: [],
    presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Rosa Lind', email: 'rosa@example.com', client_id: CUST, deleted_at: null }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Oak care', stage: 'won', contact_id: PERSON, converted_client_id: CUST, deleted_at: null, created_at: '2026-09-01T17:00:00Z', retainer: { status: 'active', amount_cents: 9900, interval: 'month', stripe_subscription_id: 'sub_1', created_at: '2026-09-01T17:00:00Z' } }],
    presence_deal_events: [{ id: id('dddddddd', 1), site_id: SITE, deal_id: DEAL, kind: 'invoice_paid', detail: { retainer: true, amount_cents: 9900, stripe_invoice: 'in_1' }, created_at: '2026-12-01T17:00:00Z' }],
  });
  const portal = { id: id('99999999', 1), client_id: CUST, status: 'live', edition: 'presence' };
  const ask = async () => { const r = await CD.handleClientBilling(new Request('https://fn.test/functions/v1/presence/client/billing'), portal, owner, {}); return { status: r.status, body: await r.json() }; };
  db.reset(world());
  let r = await ask();
  ok('346: read, the retainer and its charge are there and nothing says otherwise', r.status === 200 && r.body.data.retainers?.length === 1 && r.body.data.retainers[0].charges.length === 1 && !r.body.data.retainers_unread && !r.body.data.retainers[0].charges_unread, JSON.stringify(r.body.data));
  db.reset(world()); db.fail.add('presence_deal_events');
  r = await ask();
  ok('346: charges that couldn’t be read are said on the card, and Cancel stays', r.status === 200 && r.body.data.retainers?.[0]?.charges_unread === true && r.body.data.retainers[0].can_cancel === true, JSON.stringify(r.body.data));
  db.reset(world()); db.fail.clear(); db.fail.add('presence_money_returns');
  r = await ask();
  ok('346: refunds that couldn’t be read are said too: a refunded charge must not read as paid', r.body.data?.retainers?.[0]?.charges_unread === true && r.body.data.retainers[0].charges.length === 0, JSON.stringify(r.body.data));
  db.reset(world()); db.fail.clear();
  eq('346: a customer with no retainer is told nothing', await CR.clientRetainers(id('77777777', 1)), []);
  db.fail.add('presence_deals');
  eq('346: a retainer that couldn’t be read is “unread”, never “none”', await CR.clientRetainers(CUST), null);
  db.fail.clear();
  const facts = async (extra) => { const L2 = await import(`${P}/lib/portal_ask.ts`); return L2.factsText(L2.factsFrom({ todayYmd: '2026-12-18', tzo: 480, studio: 'Pine Studio', off: [], projects: [], bundles: {}, billing: { invoices: [], retainers: [], ...extra }, documents: [], reports: [] })); };
  ok('346: Ask, in the portal, is told they couldn’t be read; with none it is told nothing', /RETAINERS: these couldn’t be read/.test(await facts({ retainers_unread: true })) && !/RETAINERS/.test(await facts({})));
}

// ═══ sales 360, F475: one rule for won ═══
{
  const NOW = '2026-12-18T20:00:00Z', at = '2026-12-10T18:00:00Z';
  const base = { title: 'Job', expected_value_cents: 50000, created_at: '2026-11-01T18:00:00Z', updated_at: at };
  const kinds = {
    'marked won': { ...base, id: id('b0000000', 1), stage: 'won' },
    'a customer': { ...base, id: id('b0000000', 2), stage: 'won', converted_client_id: CUST, converted_at: at },
    'a customer since erased': { ...base, id: id('b0000000', 3), stage: 'contract', converted_client_id: null, converted_at: at },
    'an old "converted" stage': { ...base, id: id('b0000000', 4), stage: 'converted' },
    'open': { ...base, id: id('b0000000', 5), stage: 'proposal' },
    'not a fit': { ...base, id: id('b0000000', 6), stage: 'lost' },
  };
  for (const [name, d] of Object.entries(kinds)) {
    const want = !['open', 'not a fit'].includes(name);
    eq(`360: ${name}: the pipeline, the reports, recent wins and the close date agree`, [
      typeof D.isWonDeal === 'function' && D.isWonDeal(d), L.summarizePipeline([d], NOW).won_month.count === 1, R.wonAndLost([d], NOW).won.count === 1, C.recentWins([d], Date.parse(NOW)).length === 1, D.dealOutcome(d) === 'won',
    ], [want, want, want, want, want]);
  }
}

// ═══ sales 360, F527: Won on ═══
{
  const deal = (n, over) => ({ id: id('b0000000', n), site_id: SITE, title: `Job ${n}`, expected_value_cents: 100, created_at: '2026-10-01T18:00:00Z', updated_at: '2026-12-15T18:00:00Z', deleted_at: null, stage: 'won', ...over });
  const move = (n, to, at) => ({ id: id('e0000000', n * 10 + (to === 'won' ? 1 : 2)), site_id: SITE, deal_id: id('b0000000', n), kind: 'stage_change', to_stage: to, created_at: at, detail: {} });
  const world = () => ({
    presence_deals: [deal(1), deal(2, { converted_client_id: CUST, converted_at: '2026-11-05T18:00:00Z' }), deal(3, { stage: 'proposal' }), deal(4, { stage: 'lost' }), deal(5)],
    presence_deal_events: [move(1, 'won', '2026-11-21T06:30:00Z'), move(4, 'lost', '2026-11-22T18:00:00Z')],   // 10:30 PM on Nov 20 in Burbank
    clients: [], presence_locations: [{ id: id('10cafe00', 1), site_id: SITE, timezone: 'America/Los_Angeles', created_at: '2026-01-01T00:00:00Z' }],
  });
  const days = async () => {
    const r = await S.handleSalesExport(site, owner, {});
    const lines = String(unzip(await r.arrayBuffer())['deals.csv']).trim().split(/\r?\n/).map((l) => l.split(','));
    const at = lines[0].indexOf('Won on');
    return Object.fromEntries(lines.slice(1).map((l) => [l[0], l[at]]));
  };
  db.reset(world());
  eq('360: a deal won and never converted has the day it was won; the others are as they were', await days(), { 'Job 1': '2026-11-20', 'Job 2': '2026-11-05', 'Job 3': '', 'Job 4': '', 'Job 5': '' });
  db.reset(world()); db.fail.add('presence_deal_events');
  eq('360: moves that couldn’t be read are said, never a blank day', await days(), { 'Job 1': 'couldn’t be read', 'Job 2': '2026-11-05', 'Job 3': '', 'Job 4': '', 'Job 5': 'couldn’t be read' });
}

console.log(`\n════ SMALL MONEY FAULTS (sales 411, 345, 346, 360): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
