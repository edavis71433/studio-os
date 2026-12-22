// ── Sales items 219, 220, 224 to 227 and 233: money truths before late fees and reminders go on ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_truths_nov29_test.mjs
//
// 219  the customer statement leaves out invoices never sent, bills one on the day it went out,
//      and reads money given back as money back that also comes off what was billed
// 220  a late fee and a cost are no piece of the job's price; a void or a dropped line frees a cost
// 224  a late fee is told to the client the day it lands, the studio's line is right, it can be waived
// 225  money given back by hand can be undone; Undo of the payment waits for it
// 226  "Paid another way": a line per claim, cleared when paid or voided, no pause after two Not received
// 227  a paid invoice's stored link is switched off, whichever link paid it
// 233  Download my data: costs, the invoice's number, how it was paid, refund and late fee, the studio's day
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_truths');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('SUPABASE_URL', 'https://db.test');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-truths');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const world = { stripe: [], mail: [], refuseSelect: null };
const fakeDb = globalThis.fetch;
let linkN = 0;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
    world.stripe.push({ method, path, body });
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_new_${linkN}`, url: `https://pay.example/new-${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN + 1}` });
    if (method === 'POST' && path.startsWith('payment_links/')) return jres(200, { id: path.split('/')[1], active: false });
    if (method === 'GET') return jres(200, { object: 'list', data: [] });
    return jres(404, { error: { message: `unplanned Stripe call ${method} ${path}` } });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); world.mail.push({ to: String(b.to), subject: String(b.subject), html: String(b.html) }); return jres(200, { id: 'm' }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  // a database a pack behind: a read naming one of these columns is refused, as PostgREST does
  if (world.refuseSelect && method === 'GET' && world.refuseSelect.test(decodeURIComponent(u.search))) return jres(400, { code: '42703', message: 'column does not exist' });
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const C = await import(`${P}/routes/invoice_changes.ts`);
const IP = await import(`${P}/routes/invoice_payments.ts`);
const LC = await import(`${P}/commerce/lifecycle.ts`);
const CO = await import(`${P}/routes/costs.ts`);
const ST = await import(`${P}/routes/statement.ts`);
const CM = await import(`${P}/routes/commerce.ts`);
const X = await import(`${P}/routes/sales_export.ts`);
const B = await import(`${P}/lib/invoice_billing.ts`);
const DOC = await import(`${P}/lib/documents.ts`);
const RET = await import(`${P}/lib/money_returns.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const CUSTOMER_CLIENT = '99999999-2222-4222-8222-999999999999';
const DEAL = '33333333-3333-4333-8333-333333333333';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const INV = '55555555-5555-4555-8555-555555555555';
const INV2 = '55555555-5555-4555-8555-555555555556';
const INV3 = '55555555-5555-4555-8555-555555555557';
const COST = '66666666-6666-4666-8666-666666666661';
const COST2 = '66666666-6666-4666-8666-666666666662';
const BACK = '77777777-7777-4777-8777-777777777771';
const site = { id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const NOW = Date.parse('2026-11-18T20:00:00Z');   // noon in Burbank
const TODAY = '2026-11-18';
const DAY = 86400_000;
const invoice = (over = {}) => ({ id: INV, site_id: STUDIO.id, deal_id: DEAL, customer_client_id: CUSTOMER_CLIENT, number: 12, title: 'Balance at launch', description: 'Balance', amount_cents: 100000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: null, stripe_payment_link_id: null, processing_since: null, paid_at: null, paid_method: '', paid_note: '', payment_for: null, link_gen: 0, first_sent_at: null, due_date: null, lines: null, refunded_cents: 0, dispute_status: null, client_says_paid: null, late_fee_cents: 0, late_fee_waived_at: null, said_paid_refused: 0, paid_ref: '', deleted_at: null, created_at: '2026-10-01T18:00:00Z', updated_at: '2026-10-01T18:00:00Z', ...over });
const sent = (over = {}) => invoice({ stripe_url: 'https://pay.example/sent', stripe_payment_link_id: 'plink_sent', first_sent_at: '2026-10-02T18:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }],
    presence_deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Website build', stage: 'won', contact_id: CONTACT, expected_value_cents: 300000, converted_client_id: CUSTOMER_CLIENT, retainer: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Jordan Ellis', email: o.noEmail ? '' : 'jordan@client.example', phone: '', company: 'Maple & Rye', deleted_at: null }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: STUDIO.id, timezone: 'America/Los_Angeles' }],
    presence_settings: o.settings || [],
    presence_invoices: o.invoices || [],
    presence_deal_events: o.events || [],
    presence_money_returns: o.returns || [],
    presence_customer_costs: o.costs || [],
    presence_proposals: o.proposals || [],
    presence_contracts: [], presence_plan_notices: o.notices || [], presence_stripe_checks: [],
    clients: [{ id: CUSTOMER_CLIENT, name: 'Maple & Rye', email: 'jordan@client.example' }], presence_media: [],
  });
  Object.assign(world, { stripe: [], mail: [], refuseSelect: null });
}
const inv = (id = INV) => db.tables.presence_invoices.find((x) => x.id === id);
const events = (kind) => db.tables.presence_deal_events.filter((e) => e.kind === kind);
const notices = (pred = () => true) => db.tables.presence_plan_notices.filter(pred);
const linkOffs = () => world.stripe.filter((c) => c.method === 'POST' && /^payment_links\/./.test(c.path)).map((c) => c.path.split('/')[1]);

// ═══ 219. the customer statement ═══
{
  const period = { from: '2026-11-01', to: '2026-11-30' };
  // a three-part plan: part 1 sent and paid today, parts 2 and 3 made at signing and never sent
  const plan = [
    sent({ id: INV, number: 21, title: 'Part 1 of 3', amount_cents: 100000, status: 'paid', paid_at: '2026-11-18T12:00:00Z', created_at: '2026-11-02T18:00:00Z', first_sent_at: '2026-11-02T18:00:00Z' }),
    invoice({ id: INV2, number: 22, title: 'Part 2 of 3', created_at: '2026-11-02T18:00:00Z' }),
    invoice({ id: INV3, number: 23, title: 'Part 3 of 3', created_at: '2026-11-02T18:00:00Z' }),
  ];
  const MS = await import(`${P}/lib/money_state.ts`);
  const flagged = plan.map((i) => ({ ...i, not_sent: MS.invoiceNotSent(i) }));
  const s1 = ST.statementRows({ invoices: flagged, charges: [], returned: [] }, period, 0);
  ok('219: the day part 1 of 3 is paid, the parts never sent are not owed', s1.owed_now === 0 && s1.closing === 0 && s1.lines.length === 2 && !s1.lines.some((l) => /Part [23]/.test(l.what)), JSON.stringify(s1));
  // paid and then refunded in full: nothing is owed (it used to read "Owed now $500")
  const refunded = { invoices: [sent({ amount_cents: 50000, status: 'paid', paid_at: '2026-11-05T12:00:00Z', created_at: '2026-11-03T18:00:00Z', first_sent_at: '2026-11-03T18:00:00Z' })], charges: [], returned: [{ amount_cents: 50000, paid_at: '2026-11-10T12:00:00Z', kind: 'refund', invoice_id: INV }] };
  const s2 = ST.statementRows(refunded, period, 0);
  const back = s2.lines.find((l) => /^Refund/.test(l.what));
  ok('219: an invoice paid and refunded in full ends at zero, the refund money back that also comes off what was billed', s2.owed_now === 0 && s2.closing === 0 && !!back && back.owed === '−$500.00' && back.paid === '−$500.00' && back.balance === '$0.00', JSON.stringify(s2));
  const part = ST.statementRows({ ...refunded, returned: [{ amount_cents: 10000, paid_at: '2026-11-10T12:00:00Z', kind: 'refund', invoice_id: INV }] }, period, 0);
  ok('219: a part refund leaves nothing owed either', part.owed_now === 0 && part.closing === 0);
  const lost = ST.statementRows({ ...refunded, returned: [{ amount_cents: 50000, paid_at: '2026-11-12T12:00:00Z', kind: 'dispute', invoice_id: INV }] }, period, 0);
  ok('219: a dispute lost reads as the payment going back, not as owed again (as the other pages read it)', lost.owed_now === 0 && lost.lines.some((l) => /^Dispute lost: the payment went back/.test(l.what)), JSON.stringify(lost.lines));
  // billed on the day it first went out: made Nov 2, sent Dec 2
  const late = { invoices: [invoice({ amount_cents: 70000, created_at: '2026-11-02T18:00:00Z', first_sent_at: '2026-12-02T18:00:00Z', stripe_url: 'https://pay.example/x', link_gen: 0, not_sent: false })], charges: [], returned: [] };
  ok('219: an invoice is billed on the day it first went out, not the day it was made', ST.statementRows(late, period, 0).lines.length === 0 && ST.statementRows(late, { from: '2026-12-01', to: '2026-12-31' }, 0).lines.length === 1);
  ok('219: a row read without the columns that decide it is never hidden', ST.statementRows({ invoices: [{ id: INV, status: 'open', amount_cents: 1000, created_at: '2026-11-05T12:00:00Z' }], charges: [], returned: [] }, period, 0).owed_now === 1000);
  // the route: the read sets the flag, and the email says the true "Owed now"
  seed({ invoices: plan });
  const r = await res(await ST.handleStatement(req('GET', `/sales/statement?deal=${DEAL}&from=2026-11-01&to=2026-11-30&format=json&today=${TODAY}`), site, owner, cors));
  ok('219: the statement route leaves the unsent parts out', r.status === 200 && r.body.data.owed_now_cents === 0 && r.body.data.lines.length === 2, JSON.stringify(r.body));
  const em = await res(await ST.handleStatementEmail(req('POST', `/sales/statement/email?today=${TODAY}`, { deal: DEAL, from: '2026-11-01', to: '2026-11-30' }), site, owner, cors));
  ok('219: …and the email says Owed now $0.00', em.status === 200 && world.mail.length === 1 && /Owed now/.test(world.mail[0].html) && /\$0\.00/.test(world.mail[0].html) && !/\$2,000\.00/.test(world.mail[0].html), world.mail[0] && world.mail[0].html.slice(0, 400));
}

// ═══ 220. what is billed: late fees and costs ═══
{
  ok('220: a $3,000 job whose $1,500 deposit picked up a $75 late fee has $1,500 left, not $1,425', B.leftToBill(300000, [{ id: INV, amount_cents: 157500, late_fee_cents: 7500, status: 'paid', purpose: 'deposit' }]).left_cents === 150000);
  ok('220: a $20 cost that rode on an invoice is no piece of the job', B.leftToBill(300000, [{ id: INV, amount_cents: 102000, cost_cents: 2000, status: 'open' }]).left_cents === 200000);
  ok('220: an invoice and its part payments count once, fee and costs off their sum', B.leftToBill(300000, [{ id: INV, amount_cents: 1000, cost_cents: 2000, status: 'open' }, { id: INV2, payment_for: INV, amount_cents: 101000, status: 'paid' }]).left_cents === 200000);
  ok('220: what was there before still holds (voided and recurring rows never count)', B.leftToBill(500000, [{ amount_cents: 200000, status: 'paid' }, { amount_cents: 100000, status: 'void' }, { amount_cents: 15000, status: 'paid', recurring_id: 'r1' }]).left_cents === 300000);
  // the route: "+ Invoice" left blank on that deal bills $1,500, with "Less deposit #0012" at $1,500
  seed({ proposals: [{ id: 'p1', site_id: STUDIO.id, deal_id: DEAL, status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 300000 }], subtotal_cents: 300000, decided_at: '2026-10-01T00:00:00Z', deleted_at: null }],
    invoices: [sent({ number: 12, title: 'Deposit', purpose: 'deposit', amount_cents: 157500, late_fee_cents: 7500, status: 'paid', paid_at: '2026-10-20T12:00:00Z', lines: [{ label: 'Deposit', qty: 1, amount_cents: 150000 }, { label: 'Late fee (added 2026-10-15)', qty: 1, amount_cents: 7500 }] })] });
  let r = await res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service' }), site, owner, DEAL, cors));
  const bal = db.tables.presence_invoices.find((i) => i.id !== INV);
  ok('220: the balance invoice bills what is left of the job, and its lines take the deposit off at $1,500', r.status === 201 && bal && bal.amount_cents === 150000 && Array.isArray(bal.lines) && bal.lines.some((l) => /^Less deposit #0012/.test(l.label) && l.amount_cents === -150000), JSON.stringify({ status: r.status, body: r.body, bal }));
  // sales item 371: a second proposal accepted on the deal adds to what was agreed, and a revision's old version is left out
  seed({ proposals: [{ id: 'p1', site_id: STUDIO.id, deal_id: DEAL, status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 300000 }], subtotal_cents: 300000, decided_at: '2026-10-01T00:00:00Z', deleted_at: null },
      { id: 'p0', site_id: STUDIO.id, deal_id: DEAL, status: 'accepted', line_items: [{ label: 'Website, first go', qty: 1, unit_cents: 400000 }, { __meta__: { superseded_by: 'p1' } }], subtotal_cents: 400000, decided_at: '2026-09-20T00:00:00Z', deleted_at: null },
      { id: 'p2', site_id: STUDIO.id, deal_id: DEAL, status: 'accepted', line_items: [{ label: 'Extra page', qty: 1, unit_cents: 50000 }], subtotal_cents: 50000, decided_at: '2026-10-25T00:00:00Z', deleted_at: null }],
    invoices: [sent({ number: 12, title: 'Deposit', purpose: 'deposit', amount_cents: 157500, late_fee_cents: 7500, status: 'paid', paid_at: '2026-10-20T12:00:00Z', lines: [{ label: 'Deposit', qty: 1, amount_cents: 150000 }, { label: 'Late fee (added 2026-10-15)', qty: 1, amount_cents: 7500 }] })] });
  r = await res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service' }), site, owner, DEAL, cors));
  const bal2 = db.tables.presence_invoices.find((i) => i.id !== INV);
  ok('371: the balance bills both accepted proposals less the deposit: $2,000, not nothing', r.status === 201 && bal2 && bal2.amount_cents === 200000, JSON.stringify(r.body));
  ok('371: …its lines are each proposal’s own, then the deposit coming off', !!bal2 && Array.isArray(bal2.lines) && bal2.lines.map((l) => l.label).join('|') === 'Website|Extra page|Less deposit #0012' && bal2.lines.reduce((n, l) => n + l.amount_cents, 0) === 200000, bal2 && JSON.stringify(bal2.lines));
  // a void frees the costs that rode on it
  seed({ costs: [{ id: COST, site_id: STUDIO.id, deal_id: DEAL, label: 'Domain renewal', amount_cents: 2000, spent_on: '2026-11-10', bill: true, invoice_id: null, note: '', deleted_at: null, created_at: '2026-11-10T18:00:00Z' }] });
  r = await res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 100000, title: 'Logo refresh' }), site, owner, DEAL, cors));
  const made = db.tables.presence_invoices[0];
  ok('220: (set up) the cost rides on the next invoice', r.status === 201 && made.amount_cents === 102000 && db.tables.presence_customer_costs[0].invoice_id === made.id);
  r = await res(await S.handleSalesInvoiceVoid(site, owner, made.id, cors));
  ok('220: voiding the invoice frees its cost, and the answer says so', r.status === 200 && db.tables.presence_customer_costs[0].invoice_id === null && r.body.data.costs_freed === 1 && r.body.data.costs_freed_cents === 2000, JSON.stringify(r.body));
  ok('220: …so the cost can be changed or removed again', (await res(await CO.handleCost(req('PATCH', `/sales/costs/${COST}`, { amount_cents: 2500 }), site, owner, COST, cors))).status === 200);
  r = await res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 100000, title: 'Logo refresh, again', force: true, expect_cents: 102500 }), site, owner, DEAL, cors));
  const again = db.tables.presence_invoices.find((i) => i.title === 'Logo refresh, again');
  ok('220: …and it goes on the next invoice', r.status === 201 && again && again.amount_cents === 102500 && db.tables.presence_customer_costs[0].invoice_id === again.id, JSON.stringify(again));
  // Change dropping the cost's line frees it; renaming its line keeps it
  ok('220: droppedCosts: a line that still carries the cost keeps it, by its words or by "Cost:" and its amount', CO.droppedCosts([{ id: COST, label: 'Domain renewal', amount_cents: 2000 }], [{ label: 'Logo', amount_cents: 100000 }, { label: 'Cost: Domain renewal', amount_cents: 2000 }]).length === 0 && CO.droppedCosts([{ id: COST, label: 'Domain renewal', amount_cents: 2000 }], [{ label: 'Logo', amount_cents: 100000 }, { label: 'Cost: example.com for a year', amount_cents: 2000 }]).length === 0);
  ok('220: droppedCosts: a line taken off frees it; no lines tells nothing', CO.droppedCosts([{ id: COST, label: 'Domain renewal', amount_cents: 2000 }], [{ label: 'Logo', amount_cents: 100000 }]).join() === COST && CO.droppedCosts([{ id: COST, label: 'Domain renewal', amount_cents: 2000 }], null).length === 0);
  ok('220: droppedCosts: two costs of one amount each need a line of their own', CO.droppedCosts([{ id: COST, label: 'Photo A', amount_cents: 500 }, { id: COST2, label: 'Photo B', amount_cents: 500 }], [{ label: 'Logo', amount_cents: 100000 }, { label: 'Cost: Photo B', amount_cents: 500 }]).join() === COST);
  seed({ invoices: [sent({ amount_cents: 102000, lines: [{ label: 'Logo refresh', qty: 1, amount_cents: 100000 }, { label: 'Cost: Domain renewal', qty: 1, amount_cents: 2000 }] })], costs: [{ id: COST, site_id: STUDIO.id, deal_id: DEAL, label: 'Domain renewal', amount_cents: 2000, spent_on: '2026-11-10', bill: true, invoice_id: INV, note: '', deleted_at: null, created_at: '2026-11-10T18:00:00Z' }] });
  r = await res(await C.handleInvoiceEdit(req('PATCH', `/sales/invoices/${INV}?today=${TODAY}`, { amount_cents: 100000, lines: null, resend: false }), site, owner, INV, cors));
  ok('220: Change taking the cost line off frees the cost, and the history says so', r.status === 200 && r.body.costs_freed === 1 && db.tables.presence_customer_costs[0].invoice_id === null && r.body.words.some((w) => /Domain renewal.*waits for the next invoice/.test(w)) && events('invoice_changed')[0].detail.words.some((w) => /waits for the next invoice/.test(w)), JSON.stringify(r.body));
  // Sales item 427: the other line taken off. A page from before says the one amount left and no lines, and the cost went back
  // to waiting though the invoice still bills it: the next one billed it again
  seed({ invoices: [sent({ title: 'Extra page', amount_cents: 51323, lines: [{ label: 'Extra page', qty: 1, amount_cents: 50000 }, { label: 'Cost: Domain renewal', qty: 1, amount_cents: 1323 }] })], costs: [{ id: COST, site_id: STUDIO.id, deal_id: DEAL, label: 'Domain renewal', amount_cents: 1323, spent_on: '2026-11-10', bill: true, invoice_id: INV, note: '', deleted_at: null, created_at: '2026-11-10T18:00:00Z' }] });
  const r427 = await res(await C.handleInvoiceEdit(req('PATCH', `/sales/invoices/${INV}?today=${TODAY}`, { title: 'Extra page', amount_cents: 1323, lines: null, resend: false }), site, owner, INV, cors));
  const row427 = db.tables.presence_invoices.find((i) => i.id === INV);
  ok('427: taking the other line off keeps the cost on this invoice, on its own line', r427.status === 200 && row427.amount_cents === 1323 && row427.lines?.length === 1 && row427.lines[0].label === 'Cost: Domain renewal' && db.tables.presence_customer_costs[0].invoice_id === INV && !r427.body.costs_freed, JSON.stringify([r427.body, row427.lines]));
  const n427 = await res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 20000, title: 'Photos', force: true, newest_id: INV, expect_cents: 20000 }), site, owner, DEAL, cors));
  ok('427: …so the next invoice, $200.00, bills $200.00', n427.status === 201 && db.tables.presence_invoices.find((i) => i.title === 'Photos')?.amount_cents === 20000, JSON.stringify(n427.body));
}

// ═══ 224. the late fee is told, the studio's line is right, and it can be waived ═══
{
  const defaults = { site_id: STUDIO.id, invoice_reminders: true, invoice_remind_after_days: 2, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 };
  const stillUnpaid = { id: 'n-after', site_id: STUDIO.id, client_id: STUDIO.client_id, kind: 'deal_followup', period: `invremind:${INV}:after`, headline: 'Still unpaid — Balance at launch ($1,000.00)', body: 'x', status: 'active', created_at: '2026-11-13T17:00:00Z' };
  // the settings as they come: the only reminder went on day 2 (its row is the studio's line); the fee lands on day 7
  seed({ settings: [defaults], invoices: [sent({ due_date: '2026-11-11' })], notices: [stillUnpaid] });
  let out = await quiet(() => LC.runInvoiceReminders(20, NOW));
  const mail = world.mail[0];
  ok('224: the day the fee lands, the client gets one email with the new amount and the new link', inv().late_fee_cents === 2500 && inv().amount_cents === 102500 && world.mail.length === 1 && /A late fee was added: Balance at launch \(now \$1,025\.00\)/.test(mail.subject) && /late fee of <strong>\$25\.00<\/strong>/.test(mail.html) && !!inv().stripe_url && mail.html.includes(`href="${inv().stripe_url}"`) && inv().stripe_url !== 'https://pay.example/sent' && /earlier emails no longer works/.test(mail.html), JSON.stringify(world.mail));
  ok('224: the old link was switched off', linkOffs().includes('plink_sent'));
  const line = notices((n) => n.period === LC.lateFeeNoticePeriod(INV))[0];
  ok('224: the studio gets a line saying the fee was added and the client was emailed, with the way to waive it', !!line && line.status === 'active' && /Late fee added: Balance at launch \(now \$1,025\.00\)/.test(line.headline) && /Jordan was emailed the new amount/.test(line.body) && /Waive the late fee/.test(line.body), JSON.stringify(line));
  ok('224: the studio’s "Still unpaid" line shows the new amount', notices((n) => n.id === 'n-after')[0].headline === 'Still unpaid — Balance at launch ($1,025.00)', notices((n) => n.id === 'n-after')[0].headline);
  world.mail = [];
  out = await quiet(() => LC.runInvoiceReminders(20, NOW + DAY));
  ok('224: the next day adds no second fee and sends no second fee email', inv().late_fee_cents === 2500 && !world.mail.some((m) => /late fee was added/i.test(m.subject)));
  // reminders off, the fee on: the client is still told
  seed({ settings: [{ ...defaults, invoice_reminders: false }], invoices: [sent({ due_date: '2026-11-11' })] });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('224: with reminders off the fee is still emailed', inv().late_fee_cents === 2500 && world.mail.length === 1 && /A late fee was added/.test(world.mail[0].subject));
  // an overdue reminder due the same day waits a day, then names the fee
  seed({ settings: [{ ...defaults, invoice_remind_after_days: 7 }], invoices: [sent({ due_date: '2026-11-11' })] });
  out = await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('224: on the fee’s day the client gets the fee’s email only, never two at once', out.reminded === 0 && world.mail.length === 1 && /A late fee was added/.test(world.mail[0].subject), JSON.stringify(world.mail.map((m) => m.subject)));
  world.mail = [];
  out = await quiet(() => LC.runInvoiceReminders(20, NOW + DAY));
  ok('224: …and the overdue reminder goes the next day, naming the fee', out.reminded === 1 && world.mail.length === 1 && /A late fee of \$25\.00 was added, as agreed/.test(world.mail[0].html) && /\$1,025\.00/.test(world.mail[0].html), JSON.stringify(world.mail.map((m) => m.subject)));
  // no email on the contact: the studio is told the client wasn't
  seed({ settings: [defaults], invoices: [sent({ due_date: '2026-11-11' })], noEmail: true });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('224: with no email on the contact, the studio’s line says the client wasn’t told', world.mail.length === 0 && /wasn’t told/.test(notices((n) => n.period === LC.lateFeeNoticePeriod(INV))[0]?.body || ''));
  // a database without APPLY-0297 adds no fee at all (it couldn't tell a waived one)
  seed({ settings: [defaults], invoices: [sent({ due_date: '2026-11-11' })] });
  world.refuseSelect = /late_fee_waived_at/;
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('224: before APPLY-0297 no late fee is added', inv().late_fee_cents === 0 && inv().amount_cents === 100000);
  ok('224: lateFeeDue: never on a waived invoice', LC.lateFeeDue(sent({ due_date: '2026-11-01', late_fee_waived_at: '2026-11-12T00:00:00Z' }), defaults, TODAY) === 0 && LC.lateFeeDue(sent({ due_date: '2026-11-01' }), defaults, TODAY) === 2500);

  // Waive the late fee
  seed({ settings: [defaults], invoices: [sent({ due_date: '2026-11-11' })], notices: [stillUnpaid] });
  await quiet(() => LC.runInvoiceReminders(20, NOW));
  world.mail = []; world.stripe = [];
  const feeLink = inv().stripe_payment_link_id, feeUrl = inv().stripe_url;
  let r = await res(await quiet(() => C.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, { resend: true }), site, owner, INV, cors)));
  const w = inv();
  ok('224: waived: the fee and its line come off, the amount is back, and it is marked waived', r.status === 200 && w.amount_cents === 100000 && w.late_fee_cents === 0 && !!w.late_fee_waived_at && (w.lines === null || !w.lines.some((l) => /^Late fee/.test(l.label))) && r.body.waived_cents === 2500, JSON.stringify({ body: r.body, w }));
  const fresh = String(r.body.data.stripe_url || w.stripe_url || '');
  ok('224: waived: the link for the higher amount is off, a fresh one made, and the client gets the invoice again', !!feeLink && linkOffs().includes(feeLink) && /^https:\/\/pay\.example\/new-\d+$/.test(fresh) && fresh !== feeUrl && r.body.resent === true && world.mail.length === 1 && /We took the late fee of \$25\.00 off/.test(world.mail[0].html) && /\$1,000\.00/.test(world.mail[0].html) && world.mail[0].html.includes(fresh), JSON.stringify({ feeLink, fresh, stripe: world.stripe.map((c) => c.path), mail: world.mail.map((m) => m.subject) }));
  ok('224: waived: the studio’s late fee line is gone and "Still unpaid" says $1,000.00 again', notices((n) => n.period === LC.lateFeeNoticePeriod(INV))[0].status === 'dismissed' && notices((n) => n.id === 'n-after')[0].headline === 'Still unpaid — Balance at launch ($1,000.00)');
  ok('224: waived: the deal’s history says so', events('invoice_changed').some((e) => e.detail.late_fee_waived === true && /late fee of \$25\.00 waived/.test(e.detail.words[0])));
  world.mail = [];
  await quiet(() => LC.runInvoiceReminders(20, NOW + 3 * DAY));
  ok('224: a waived fee is never added again', inv().late_fee_cents === 0 && inv().amount_cents === 100000 && !world.mail.some((m) => /late fee was added/i.test(m.subject)));
  r = await res(await C.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, {}), site, owner, INV, cors));
  ok('224: no fee, nothing to waive', r.status === 409 && r.body.error === 'no_fee');
  seed({ invoices: [sent({ status: 'paid', paid_at: '2026-11-15T12:00:00Z', late_fee_cents: 2500, amount_cents: 102500 })] });
  ok('224: a paid invoice is refused (give money back instead)', (await res(await C.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, {}), site, owner, INV, cors))).status === 409);
  seed({ invoices: [sent({ late_fee_cents: 2500, amount_cents: 2500 })] });
  ok('224: when only the fee is left to pay, it says to void instead', (await res(await C.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, {}), site, owner, INV, cors))).body.error === 'only_fee');
  seed({ invoices: [sent({ late_fee_cents: 2500, amount_cents: 102500 })] });
  world.refuseSelect = /late_fee_waived_at/;
  ok('224: before APPLY-0297, Waive says it needs the update and changes nothing', (await res(await C.handleInvoiceWaiveLateFee(req('POST', `/sales/invoices/${INV}/waive-late-fee`, {}), site, owner, INV, cors))).status === 503 && inv().late_fee_cents === 2500);
  world.refuseSelect = null;
  const copy = LC.lateFeeEmailCopy({ first: 'Jordan', what: 'invoice', no: '#0012', title: 'Balance at launch', dueLabel: 'Nov 11, 2026', feeCents: 2500, wasCents: 100000, nowCents: 102500, studio: 'Test Studio' });
  ok('224: the fee email in plain words: what, the day it was due, the fee and the new amount', /Hi Jordan/.test(copy.html) && /invoice #0012/.test(copy.html) && /due on Nov 11, 2026/.test(copy.html) && /\$25\.00/.test(copy.html) && /\$1,025\.00/.test(copy.html) && copy.subject === 'A late fee was added: Balance at launch (now $1,025.00)');
}

// ═══ 225. money given back by hand can be undone ═══
{
  const paidByCheck = sent({ status: 'paid', paid_at: '2026-11-10T12:00:00Z', paid_method: 'check' });
  seed({ invoices: [paidByCheck] });
  let r = await res(await C.handleInvoiceMoneyBack(req('POST', `/sales/invoices/${INV}/money-back?today=${TODAY}`, { amount_cents: 100000, on: TODAY, method: 'check', note: 'typed for $100' }), site, owner, INV, cors));
  const backRow = db.tables.presence_money_returns[0];
  ok('225: (set up) $1,000 given back by mistake', r.status === 200 && inv().refunded_cents === 100000 && !!backRow);
  r = await res(await IP.handleInvoicePaymentUndo(req('POST', `/sales/invoices/${INV}/payment/undo`), site, owner, INV, cors));
  ok('225: Undo of the payment waits until the money given back is undone, and says so', r.status === 409 && r.body.error === 'money_back_first' && inv().status === 'paid', JSON.stringify(r.body));
  r = await res(await C.handleInvoiceMoneyBackUndo(req('POST', `/sales/invoices/${INV}/money-back/undo`, { return_id: backRow.id }), site, owner, INV, cors));
  ok('225: Undo on the give-back line takes it off the invoice and out of the month’s figures', r.status === 200 && inv().refunded_cents === 0 && db.tables.presence_money_returns.length === 0 && RET.returnedPayments(db.tables.presence_money_returns).length === 0, JSON.stringify(r.body));
  ok('225: the deal’s history keeps both lines', events('money_back').length === 2 && events('money_back')[1].detail.undone === true && events('money_back')[1].detail.amount_cents === 100000);
  r = await res(await C.handleInvoiceMoneyBack(req('POST', `/sales/invoices/${INV}/money-back?today=${TODAY}`, { amount_cents: 10000, on: TODAY, method: 'check' }), site, owner, INV, cors));
  ok('225: the right amount can then be recorded', r.status === 200 && inv().refunded_cents === 10000);
  // a refund made in Stripe stays
  seed({ invoices: [sent({ status: 'paid', paid_at: '2026-11-10T12:00:00Z', paid_method: 'check', refunded_cents: 5000 })], returns: [{ id: BACK, site_id: STUDIO.id, invoice_id: INV, deal_id: DEAL, kind: 'refund', applies_to: 'invoice', stripe_id: 're_stripe_1', amount_cents: 5000, counted_cents: 5000, counted_at: '2026-11-12T12:00:00Z', status: 'succeeded', happened_at: '2026-11-12T12:00:00Z', method: '' }] });
  r = await res(await C.handleInvoiceMoneyBackUndo(req('POST', `/sales/invoices/${INV}/money-back/undo`, { return_id: BACK }), site, owner, INV, cors));
  ok('225: a refund made in Stripe can’t be undone here', r.status === 409 && r.body.error === 'online' && db.tables.presence_money_returns.length === 1);
  // the invoice moved under it: the give-back comes back as it was
  seed({ invoices: [sent({ status: 'paid', paid_at: '2026-11-10T12:00:00Z', paid_method: 'check', refunded_cents: 5000 })], returns: [{ id: BACK, site_id: STUDIO.id, invoice_id: INV, deal_id: DEAL, kind: 'refund', applies_to: 'invoice', stripe_id: 'hand:x', amount_cents: 5000, counted_cents: 5000, counted_at: '2026-11-12T12:00:00Z', status: 'succeeded', happened_at: '2026-11-12T12:00:00Z', method: 'check' }] });
  db.failMethod.set('presence_invoices', 'PATCH');
  r = await res(await quiet(() => C.handleInvoiceMoneyBackUndo(req('POST', `/sales/invoices/${INV}/money-back/undo`, { return_id: BACK }), site, owner, INV, cors)));
  db.failMethod.delete('presence_invoices');
  ok('225: when the invoice can’t be written, nothing is undone (the give-back is put back)', r.status === 409 && db.tables.presence_money_returns.length === 1 && db.tables.presence_money_returns[0].id === BACK && inv().refunded_cents === 5000, JSON.stringify(r.body));
  r = await res(await C.handleInvoiceMoneyBackUndo(req('POST', `/sales/invoices/${INV}/money-back/undo`, { return_id: 'nope' }), site, owner, INV, cors));
  ok('225: which one must be said', r.status === 400);
}

// ═══ 226. "Paid another way" ═══
{
  const { signDocToken } = DOC;
  const settings = [{ site_id: STUDIO.id, invoice_reminders: true, invoice_remind_after_days: 2, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 }];
  seed({ invoices: [sent({ due_date: '2026-11-01' })], settings });
  const token = await signDocToken({ t: 'doc', k: 'invoice', id: INV, site_id: STUDIO.id, exp: Math.floor(NOW / 1000) + 86400 }, 'approval-secret-truths');
  // each claim's line is keyed by the moment of the claim (to the millisecond), so the test leaves a
  // few milliseconds between claims, as a person always does; two in one millisecond would share a key
  const claim = async (on = '2026-11-15', method = 'zelle') => { await new Promise((go) => setTimeout(go, 3)); return res(await C.handleSaidPaid(req('POST', `/sales/doc/${token}/said-paid`, { method, on }), token, cors)); };
  const active = () => notices((n) => n.kind === 'client_said_paid' && n.status === 'active');
  let r = await claim();
  ok('226: a claim is keyed by its moment', r.status === 200 && active().length === 1 && active()[0].period === C.saidPaidPeriod(INV, inv().client_says_paid.at) && r.body.data.pauses === true);
  r = await res(await C.handleInvoiceNotPaid(req('POST', `/sales/invoices/${INV}/not-paid`), site, owner, INV, cors));
  ok('226: Not received clears it and is counted', r.status === 200 && inv().client_says_paid === null && inv().said_paid_refused === 1 && active().length === 0 && r.body.data.pauses_next === true);
  r = await claim('2026-11-16');
  ok('226: a second claim the same day raises a new line (it used to be silent)', r.status === 200 && active().length === 1 && notices((n) => n.kind === 'client_said_paid').length === 2);
  const firstAt = inv().client_says_paid.at;
  r = await claim('2026-11-17', 'check');
  ok('226: a newer claim while one waits replaces its line: one line, the newest', active().length === 1 && active()[0].period !== C.saidPaidPeriod(INV, firstAt) && /by check/.test(active()[0].headline));
  await res(await C.handleInvoiceNotPaid(req('POST', `/sales/invoices/${INV}/not-paid`), site, owner, INV, cors));
  r = await res(await C.handleInvoiceNotPaid(req('POST', `/sales/invoices/${INV}/not-paid`), site, owner, INV, cors));
  ok('226: pressing Not received twice for one claim counts it once', inv().said_paid_refused === 2 && r.body.data.refused === null, String(inv().said_paid_refused));
  r = await claim('2026-11-17');
  ok('226: after two Not received a claim still reaches the studio, but pauses nothing, and says so', r.status === 200 && r.body.data.pauses === false && inv().client_says_paid.pauses === false && active().length === 1 && /reminders and any late fee carry on/.test(active()[0].body) && /reminders carry on until the payment is found/.test(r.body.data.words), JSON.stringify({ body: r.body, line: active()[0] }));
  world.mail = [];
  const out = await quiet(() => LC.runInvoiceReminders(20, NOW));
  ok('226: …so the late fee and the reminders go on', inv().late_fee_cents === 2500 && world.mail.length >= 1, JSON.stringify({ fee: inv().late_fee_cents, mail: world.mail.map((m) => m.subject), out }));
  ok('226: the pure rule: a claim pauses unless it says it does not', LC.saidPaidPauses({ method: 'zelle' }) && !LC.saidPaidPauses({ method: 'zelle', pauses: false }) && !LC.saidPaidPauses(null));
  // paid online after a claim: the claim and its line go
  seed({ invoices: [sent({ due_date: '2026-11-01' })] });
  await claim();
  db.tables.presence_invoices[0].status = 'paid'; db.tables.presence_invoices[0].paid_at = '2026-11-18T12:00:00Z';
  await quiet(() => CM.invoicePaidEcho(INV));
  ok('226: paid online after a claim: the claim and its "press Confirm" line go', inv().client_says_paid === null && active().length === 0);
  // voided after a claim
  seed({ invoices: [sent({ due_date: '2026-11-01' })] });
  await claim();
  r = await res(await S.handleSalesInvoiceVoid(site, owner, INV, cors));
  ok('226: voided after a claim: the claim and its line go', r.status === 200 && inv().client_says_paid === null && active().length === 0);
  ok('226: the client’s page says reminders carry on once the studio has twice found nothing', /Reminders carry on until they find it/.test(DOC.renderInvoiceDocument(sent(), null, { saidPaidUrl: 'https://fn.test/x', saidPaidStops: true })) && /Reminders pause meanwhile/.test(DOC.renderInvoiceDocument(sent(), null, { saidPaidUrl: 'https://fn.test/x' })));
}

// ═══ 227. a paid invoice takes no more money ═══
{
  // paid through an older link: the link the invoice holds now is switched off
  seed({ invoices: [sent({ status: 'paid', paid_at: '2026-11-18T12:00:00Z', stripe_payment_link_id: 'plink_current', stripe_url: 'https://pay.example/current' })] });
  const out = await quiet(() => CM.invoicePaidEcho(INV));
  ok('227: when an invoice is marked paid, its stored link is switched off', linkOffs().includes('plink_current') && out.link_off === true, JSON.stringify({ out, stripe: world.stripe.map((c) => `${c.method} ${c.path}`) }));
  seed({ invoices: [sent({ status: 'paid', paid_at: '2026-11-18T12:00:00Z', stripe_payment_link_id: null, stripe_url: null })] });
  const none = await quiet(() => CM.invoicePaidEcho(INV));
  ok('227: an invoice with no stored link asks Stripe nothing', linkOffs().length === 0 && none.link_off === null);
}

// ═══ 233. Download my data ═══
{
  const unzip = (u8) => {   // a stored (uncompressed) zip: name → text
    const out = {}; const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let p = 0; const dec = new TextDecoder();
    while (p + 30 <= u8.length && dv.getUint32(p, true) === 0x04034b50) {
      const size = dv.getUint32(p + 18, true), nlen = dv.getUint16(p + 26, true), xlen = dv.getUint16(p + 28, true);
      const name = dec.decode(u8.subarray(p + 30, p + 30 + nlen)); const start = p + 30 + nlen + xlen;
      out[name] = dec.decode(u8.subarray(start, start + size)); p = start + size;
    }
    return out;
  };
  seed({
    invoices: [
      sent({ number: 12, title: 'Deposit', purpose: 'deposit', amount_cents: 100000, status: 'paid', paid_at: '2026-11-20T03:00:00Z', paid_method: 'check', refunded_cents: 50000, created_at: '2026-11-02T18:00:00Z' }),
      sent({ id: INV2, number: 13, title: 'Balance', amount_cents: 52500, late_fee_cents: 2500, status: 'open', due_date: '2026-11-11', created_at: '2026-11-03T18:00:00Z' }),
      invoice({ id: INV3, number: null, title: 'Part payment — Balance', amount_cents: 20000, status: 'paid', paid_at: '2026-11-12T20:00:00Z', paid_method: 'zelle', payment_for: INV2, created_at: '2026-11-12T20:00:00Z' }),
    ],
    costs: [{ id: COST, site_id: STUDIO.id, deal_id: DEAL, label: 'Domain renewal', amount_cents: 1800, spent_on: '2026-11-10', bill: true, invoice_id: INV2, note: 'Namecheap', deleted_at: null, created_at: '2026-11-10T18:00:00Z' }],
  });
  const r = await X.handleSalesExport(site, owner, cors);
  const files = unzip(new Uint8Array(await r.arrayBuffer()));
  const invLines = (files['invoices-and-payments.csv'] || '').split('\r\n');
  ok('233: invoices keep their first seven columns, then the number, how it was paid, refunded, late fee and what a part paid toward', invLines[0].replace(/^﻿/, '') === 'Deal,Invoice,Amount,Status,Due,Paid on,Created,Number,How it was paid,Refunded,Late fee,Part payment toward', invLines[0]);
  ok('233: a half-refunded invoice says so, with its number and how it was paid', invLines.some((l) => /^Website build,Deposit,1000\.00,"paid, part refunded",,2026-11-19,2026-11-02,#0012,Check,500\.00,,$/.test(l)), invLines.join(' | '));
  ok('233: a late fee shows, and a part payment names its invoice', invLines.some((l) => /^Website build,Balance,525\.00,open,2026-11-11,,2026-11-03,#0013,,,25\.00,$/.test(l)) && invLines.some((l) => /,Zelle,,,#0013$/.test(l)), invLines.join(' | '));
  ok('233: costs.csv lists each cost and the invoice it went on', /^﻿?Deal,What,Amount,Paid on,Bill it to them,On invoice,Note,Added\r\nWebsite build,Domain renewal,18\.00,2026-11-10,yes,#0013,Namecheap,2026-11-10\r\n$/.test(files['costs.csv'] || ''), files['costs.csv']);
  ok('233: a payment at 7 pm in Burbank is filed on Burbank’s day, not London’s', invLines.some((l) => /,2026-11-19,2026-11-02,#0012/.test(l)) && !invLines.some((l) => /2026-11-20/.test(l)));
  ok('233: the READ-ME names costs.csv and the day the dates are on', /costs\.csv holds what you paid out for customers/.test(files['READ-ME.txt'] || '') && /Dates are your studio's own day \(America\/Los_Angeles\)/.test(files['READ-ME.txt'] || ''));
  ok('233: invoiceStatusWord: refunded, part refunded, disputed, not sent yet', X.invoiceStatusWord({ status: 'paid', refunded_cents: 100 }, 100) === 'refunded' && X.invoiceStatusWord({ status: 'paid', refunded_cents: 50 }, 100) === 'paid, part refunded' && X.invoiceStatusWord({ status: 'paid', dispute_status: 'open' }, 100) === 'disputed' && X.invoiceStatusWord({ status: 'open', stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null }, 100) === 'not sent yet' && X.invoiceStatusWord({ status: 'open' }, 100) === 'open');
  ok('233: a day helper on the studio’s clock; the pure default stays the plain date', X.studioDayOf('America/Los_Angeles')('2026-11-20T03:00:00Z') === '2026-11-19' && X.utcDay('2026-11-20T03:00:00Z') === '2026-11-20' && X.studioDayOf('America/Los_Angeles')(null) === '');
}

const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.log('FAILED:'); for (const r of results.filter((x) => !x.p)) console.log('  ' + r.n); Deno.exit(1); }
