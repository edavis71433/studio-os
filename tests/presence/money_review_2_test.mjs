// ── Second read of the money branches (sales items 386, 387 and four beside them) ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/money_review_2_test.mjs
// The number on the form is the number billed, from the first press; "Send another" pressed again after a lost answer
// bills nothing more; costs that couldn't be read are said; an alert whose teammate's address is refused reaches the
// business; and a receipt never says "still due" about an invoice nobody sent. Fakes only, every name made up. The
// pages' part is tests/e2e/one-number-380.spec.ts.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T18:00:00Z', { ticking: true });
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_386'); Deno.env.set('RESEND_KEY', 'test-resend-key');
const db = installFakePostgrest({ columns: true });
let links = 0, linkDown = false, mails = []; const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => {
  const url = String(typeof u === 'string' ? u : u.url);
  if (url.includes('/rest/v1/') || url.includes('/auth/v1/')) return inner(u, i);
  if (url.includes('api.stripe.com')) { if (/payment_links$/.test(url)) { if (linkDown) return new Response('{"error":{"message":"down"}}', { status: 500 }); links++; return Response.json({ id: 'plink_' + links, url: 'https://buy.example/' + links }); } return Response.json({ id: 'price_1' }); }
  if (url.includes('resend')) { mails.push(JSON.parse(i.body)); return Response.json({ id: 'm' }); }
  return new Response('{}', { status: 500 });
};
const F = '../../supabase/functions/presence/';
const S = await import(F + 'routes/sales.ts'), P = await import(F + 'routes/invoice_payments.ts'), B = await import(F + 'lib/service_bridge.ts'), C = await import(F + 'routes/costs.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), OPEN = id('c', 1), CLIENT = id('d', 1), PROP = id('e', 1), WHO = id('f', 2), MATE = id('f', 3), STUDIO = id('9', 1);
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: id('f', 1), email: 'owner@studio.test', requestId: 't' };
const inv = (over = {}) => ({ id: OPEN, site_id: SITE, deal_id: DEAL, title: 'First part', number: 1, amount_cents: 10000, currency: 'usd', purpose: 'service', status: 'open', due_date: null, link_gen: 1, first_sent_at: '2026-12-01T00:00:00Z', stripe_url: 'https://pay.example/1', stripe_payment_link_id: null, payment_for: null, recurring_id: null, refunded_cents: 0, late_fee_cents: 0, dispute_status: null, lines: null, processing_since: null, paid_at: null, customer_client_id: null, deleted_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', ...over });
const reset = ({ cost = 1800, invoices = [], proposal = true, more = {} } = {}) => { links = 0; linkDown = false; mails = []; db.fail.clear(); db.reset({
  presence_sites: [site], clients: [{ id: CLIENT, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'proposal', assigned_to: null, deleted_at: null, contact_id: WHO, converted_client_id: null, converted_site_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_contacts: [{ id: WHO, site_id: SITE, name: 'Pat Baker', email: 'pat@bakery.test', phone: '', company: '', notes: '', deleted_at: null }],
  presence_proposals: proposal ? [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Website', status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], subtotal_cents: 60000, decided_at: '2026-11-20T12:00:00Z', created_at: '2026-11-18T12:00:00Z', deleted_at: null }] : [],
  presence_invoices: invoices, presence_money_returns: [], presence_deal_events: [], presence_plan_notices: [], presence_contracts: [], presence_locations: [], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_settings: [], suppressed_emails: [], presence_estimates: [], presence_recurring_invoices: [], presence_sales_templates: [], presence_retainer_payments: [], presence_email_outbox: [], presence_email_months: [],
  presence_customer_costs: cost ? [{ id: id('7', 1), site_id: SITE, deal_id: DEAL, customer_client_id: null, label: 'Domain', amount_cents: cost, spent_on: '2026-12-10', receipt_media_id: null, bill: true, invoice_id: null, note: '', deleted_at: null, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }] : [], ...more,
}); };
const bill = async (b) => { const r = await S.handleSalesInvoice(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ purpose: 'service', ...b }) }), site, owner, DEAL, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
const deal = async () => (await (await S.handleSalesDeal(new Request('https://fn.test/x'), site, owner, DEAL, {})).json()).data;
const made = () => db.tables.presence_invoices.filter((r) => r.id !== OPEN).map((r) => r.amount_cents);
const show = (r) => JSON.stringify([r.status, r.body?.error, r.body?.message, r.body?.amount_cents, made()]);

// ═══ 1. sales 386: the first press bills the number the form showed ═══
reset({ invoices: [inv({ status: 'paid', paid_at: '2026-12-02T00:00:00Z' })] });
let d = await deal();
ok('the deal says what waits and what is left, so the form can add them', d?.costs_waiting_cents === 1800 && d?.left_to_bill_cents === 50000, JSON.stringify([d?.costs_waiting_cents, d?.left_to_bill_cents]));
let r = await bill({ amount_cents: 50000, expect_cents: 50000 });
ok('a form that showed $500.00 with $18.00 waiting: nothing is billed or sent, and it says $518.00', r.status === 409 && r.body?.error === 'amount_changed' && /\$518\.00/.test(r.body?.message) && !made().length && !mails.length, show(r));
r = await bill({ expect_cents: 51800 });
ok('the blank form that showed $518.00 bills $518.00, once', r.status === 201 && JSON.stringify(made()) === '[51800]' && mails.length === 1, show(r));
d = await deal();
ok('…and then nothing waits, nothing is left', d?.costs_waiting_cents === 0 && d?.left_to_bill_cents === 0, JSON.stringify([d?.costs_waiting_cents, d?.left_to_bill_cents]));
reset({ proposal: false }); linkDown = true;
r = await bill({ amount_cents: 50000, expect_cents: 51800 });
ok('a pay link that fails keeps the $518.00 invoice', r.body?.warning === 'link_failed' && JSON.stringify(made()) === '[51800]', show(r));
linkDown = false;
d = await deal();
ok('…and the deal says what that invoice carries in costs, so the form can show its amount', d?.invoices?.[0]?.cost_cents === 1800, JSON.stringify(d?.invoices?.[0]?.cost_cents));
r = await bill({ amount_cents: 50000, expect_cents: 50000 });
ok('…a form that shows $500.00 finishes nothing: it says $518.00', r.status === 409 && r.body?.error === 'amount_changed' && r.body?.amount_cents === 51800 && !mails.length, show(r));
r = await bill({ amount_cents: 50000, expect_cents: 51800 });
ok('…the same press again, from a form that still shows $518.00, finishes that one', r.status === 200 && JSON.stringify(made()) === '[51800]' && mails.length === 1, show(r));

// ═══ 2. sales 387: "Send another" whose answer was lost ═══
reset({ cost: 0, proposal: false, invoices: [inv()] });
r = await bill({ amount_cents: 50000, expect_cents: 50000 });
ok('an open invoice is there: it asks, and says which is the newest', r.status === 409 && r.body?.newest_id === OPEN, show(r));
const again = { amount_cents: 50000, expect_cents: 50000, force: true, newest_id: r.body?.newest_id };
r = await bill(again);
ok('Send another makes one', r.status === 201 && JSON.stringify(made()) === '[50000]' && mails.length === 1, show(r));
r = await bill(again);
ok('the same press again makes nothing, emails nobody, and names the one just made', r.status === 409 && r.body?.error === 'already_open' && /\$500\.00 was made on this deal a moment ago/.test(r.body?.message) && r.body?.open_invoice?.amount_cents === 50000 && made().length === 1 && mails.length === 1, show(r));
const newer = r.body?.newest_id;
Object.assign(db.tables.presence_invoices.find((x) => x.id === newer), { status: 'paid', paid_at: '2026-12-21T18:01:00Z' });
r = await bill(again);
ok('…nor when that one is already paid', r.status === 409 && /it’s paid/.test(r.body?.message) && made().length === 1, show(r));
r = await bill({ ...again, newest_id: r.body?.newest_id });
ok('a yes said after seeing it does make another', r.status === 201 && made().length === 2, show(r));
r = await bill({ amount_cents: 50000, force: true });
ok('a tab from before the update: nothing, and it says to reload', r.status === 409 && r.body?.error === 'reload' && made().length === 2, show(r));
db.fail.add('presence_invoices');
r = await bill({ amount_cents: 7000 });
ok('when the invoices can’t be read, none is made on a guess', r.status === 502 && made().length === 2, show(r));

// ═══ 3. costs that couldn't be read ═══
reset(); db.fail.add('presence_customer_costs');
r = await bill({ amount_cents: 50000 });
ok('nothing is billed, and it says why', r.status === 502 && /couldn’t read the costs/.test(r.body?.message) && !made().length && !mails.length, show(r));
d = await deal();
ok('the deal says they couldn’t be read, not that there are none', d?.costs_waiting_cents === null && d?.left_to_bill_cents === null, JSON.stringify([d?.costs_waiting_cents, d?.left_to_bill_cents]));
const g = await C.handleDealCosts(new Request('https://fn.test/x'), site, owner, DEAL, {});
ok('…and the Costs card gets an error, not "nothing here yet"', g.status === 502, String(g.status));

// ═══ 4. an alert whose teammate's address is refused ═══
const team = { presence_agencies: [{ id: STUDIO, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }], presence_agency_members: [
  { id: id('8', 1), agency_id: STUDIO, email: 'owner@studio.test', user_id: owner.userId, role: 'owner', status: 'active', display_name: null, created_at: '2026-01-01T00:00:00Z' },
  { id: id('8', 2), agency_id: STUDIO, email: 'maya@studio.test', user_id: MATE, role: 'account_manager', status: 'active', display_name: 'Maya', created_at: '2026-02-01T00:00:00Z' }] };
const to = () => mails.map((m) => [].concat(m.to).join()).join(' ');
reset({ more: team }); db.tables.presence_deals[0].assigned_to = MATE;
let sent = await B.emailOperator(SITE, 'Payment received', '<p>x</p>', 'invoice_paid', undefined, { deal: DEAL });
ok('a teammate’s payment goes to them alone', sent === true && to() === 'maya@studio.test', to());
mails = []; db.tables.suppressed_emails = [{ id: id('6', 1), email: 'maya@studio.test', reason: 'bounce', site_id: null, created_at: '2026-12-01T00:00:00Z' }];
sent = await B.emailOperator(SITE, 'Payment received', '<p>x</p>', 'invoice_paid', undefined, { deal: DEAL });
ok('their address bounced before: the business gets it', sent === true && to() === 'hello@studio.test', JSON.stringify([sent, to()]));
mails = [];
await B.emailOperator(SITE, 'A dispute', '<p>x</p>', 'dispute_opened', undefined, { deal: DEAL, business: true });
ok('what goes to the business anyway goes once', to() === 'hello@studio.test', to());

// ═══ 5. the receipt for part of an invoice nobody sent ═══
const pay = async (over) => { reset({ cost: 0, proposal: false, invoices: [inv({ number: null, amount_cents: 60000, ...over })] }); await P.handleInvoicePayment(new Request('https://fn.test/x?today=2026-12-21', { method: 'POST', body: JSON.stringify({ amount_cents: 20000, paid_on: '2026-12-21', method: 'check' }) }), site, owner, OPEN, {}); return mails.map((m) => m.html).join(''); };
let html = await pay({ stripe_url: null, link_gen: 0, first_sent_at: null });
ok('never sent: the receipt is for $200.00 and says nothing about the rest', /\$200\.00/.test(html) && !/still due|\$400|paid in full/.test(html), html.slice(0, 900));
html = await pay({});
ok('sent: it still says what is due', /\$400\.00 is still due on it/.test(html), html.slice(0, 900));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
