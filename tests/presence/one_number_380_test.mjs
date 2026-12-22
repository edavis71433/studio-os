// ── The amount offered is the amount billed (sales item 380) ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/one_number_380_test.mjs
// $500 left on the proposal, an $18 cost waiting and another invoice open: the blank "+ Invoice" form offered "Send
// another for $518.00", sent that number back, and the server added the cost to it again and billed $536.00. The page
// sends the same form again now, with the number it showed; the server bills that number or nothing. The pages' part is
// tests/e2e/one-number-380.spec.ts. Every name is made up; "Save without sending" is used, so nothing reaches Stripe.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T18:00:00Z', { ticking: true });
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_380');
const db = installFakePostgrest({ columns: true });
const outside = []; const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url); if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) { outside.push(url); return new Response('{}', { status: 500 }); } return inner(u, i); };
const S = await import('../../supabase/functions/presence/routes/sales.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), OPEN = id('c', 1), CLIENT = id('d', 1), PROP = id('e', 1);
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: id('f', 1), email: 'owner@studio.test', requestId: 't' };
const inv = (over) => ({ id: OPEN, site_id: SITE, deal_id: DEAL, title: 'First part', number: 1, amount_cents: 10000, currency: 'usd', purpose: 'service', status: 'open', due_date: null, link_gen: 1, stripe_url: 'https://pay.example/1', stripe_payment_link_id: null, payment_for: null, recurring_id: null, refunded_cents: 0, late_fee_cents: 0, dispute_status: null, processing_since: null, first_sent_at: '2026-12-01T12:00:00Z', sent_at: '2026-12-01T12:00:00Z', lines: null, deleted_at: null, created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', ...over });
const reset = ({ cost = 1800, first = {}, returns = [] } = {}) => { outside.length = 0; db.reset({
  presence_sites: [site], presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'won', deleted_at: null, contact_id: null, converted_client_id: null, converted_site_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Website', status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], subtotal_cents: 60000, decided_at: '2026-11-20T12:00:00Z', created_at: '2026-11-18T12:00:00Z', deleted_at: null }],
  presence_invoices: [inv(first)], presence_money_returns: returns, presence_deal_events: [], presence_plan_notices: [], presence_contracts: [], presence_contacts: [], presence_locations: [], presence_identity: [], presence_settings: [],
  presence_customer_costs: cost ? [{ id: id('7', 1), site_id: SITE, deal_id: DEAL, customer_client_id: null, label: 'Domain', amount_cents: cost, spent_on: '2026-12-10', receipt_media_id: null, bill: true, invoice_id: null, note: '', deleted_at: null, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }] : [],
}); };
const bill = async (b) => { const r = await S.handleSalesInvoice(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ purpose: 'service', ...b }) }), site, owner, DEAL, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
const made = () => db.tables.presence_invoices.filter((r) => r.id !== OPEN);

reset();
let r = await bill({});
ok('the blank form offers $518.00: the $500.00 left and the $18.00 cost', r.status === 409 && r.body?.amount_cents === 51800 && /\$518\.00/.test(r.body?.message || ''), JSON.stringify(r.body));
ok('…and the words say which part is which', /What’s left of the accepted proposal is \$500\.00/.test(r.body?.message || '') && /\$18\.00 in costs/.test(r.body?.message || ''), r.body?.message);
r = await bill({ send: false, force: true, newest_id: OPEN, expect_cents: 51800 });
ok('Send another bills that number, never $536.00', r.status === 201 && made().length === 1 && made()[0].amount_cents === 51800, JSON.stringify([r.status, made().map((x) => x.amount_cents), r.body?.message]));
ok('…with the proposal’s lines, what was billed before, and the cost once', JSON.stringify((made()[0]?.lines || []).map((l) => l.amount_cents)) === '[60000,-10000,1800]', JSON.stringify(made()[0]?.lines));
ok('…and the cost is on that invoice', db.tables.presence_customer_costs[0].invoice_id === made()[0]?.id);

reset();
r = await bill({ amount_cents: 51800, send: false, force: true });
ok('a tab open since before the update sends the total back as an amount: nothing is saved, and it says to reload', r.status === 409 && r.body?.error === 'reload' && /[Rr]eload/.test(r.body?.message || '') && made().length === 0, JSON.stringify([r.status, r.body, made().map((x) => x.amount_cents)]));
r = await bill({ send: false, force: true, newest_id: OPEN, expect_cents: 50000 });
ok('a number that has changed since it was offered: nothing is saved, and it says both', r.status === 409 && r.body?.error === 'amount_changed' && /\$518\.00/.test(r.body?.message || '') && /\$500\.00/.test(r.body?.message || '') && made().length === 0, JSON.stringify(r));

reset();
r = await bill({ amount_cents: 30000 });
ok('an amount typed: the offer has the cost in it', r.status === 409 && r.body?.amount_cents === 31800 && /\$318\.00/.test(r.body?.message || ''), JSON.stringify(r.body));
r = await bill({ amount_cents: 30000, send: false, force: true, newest_id: OPEN, expect_cents: 31800 });
ok('…and is what is billed', r.status === 201 && made()[0]?.amount_cents === 31800, JSON.stringify([r.status, r.body?.message]));

reset({ first: { status: 'paid', paid_at: '2026-12-02T12:00:00Z', refunded_cents: 4000 }, returns: [{ id: id('8', 1), site_id: SITE, deal_id: DEAL, invoice_id: OPEN, kind: 'refund', status: 'succeeded', amount_cents: 4000, counted_cents: 4000, happened_at: '2026-12-05T12:00:00Z', closed_at: null }] });
r = await bill({ send: false });
ok('money that went back: Bill names the number with the cost in it', r.status === 409 && r.body?.error === 'money_went_back' && r.body?.amount_cents === 55800 && /\$18\.00 in costs/.test(r.body?.message || ''), JSON.stringify(r.body));
r = await bill({ send: false, money_back_seen: true, expect_cents: 55800 });
ok('…and bills it', r.status === 201 && made()[0]?.amount_cents === 55800, JSON.stringify([r.status, made().map((x) => x.amount_cents), r.body?.message]));

reset({ cost: 0 });
r = await bill({});
ok('with no cost waiting it reads as before', r.status === 409 && r.body?.amount_cents === 50000 && /or send another for \$500\.00\./.test(r.body?.message || '') && !/costs/.test(r.body?.message || ''), r.body?.message);
r = await bill({ amount_cents: 50000, send: false, force: true });
ok('…and an older page’s press says to reload: it can’t say which invoices it knew of (sales item 387)', r.status === 409 && r.body?.error === 'reload' && !made().length, JSON.stringify(r));
r = await bill({ amount_cents: 50000, send: false, force: true, newest_id: OPEN });
ok('…today’s makes it', r.status === 201 && made()[0]?.amount_cents === 50000, JSON.stringify(r.status));
ok('nothing went to Stripe, the mail service or anyone', outside.length === 0, outside.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
