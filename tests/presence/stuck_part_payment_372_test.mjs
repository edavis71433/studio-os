// ── A part payment recorded by hand never gets stuck (sales item 372) ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/stuck_part_payment_372_test.mjs
// $300 of a $600 invoice was recorded by hand, the rest was voided, and the $300 could never be taken out again: Undo
// refused it, a void can't be undone, and it stayed in Paid this month and Paid this year for good. Undo takes it out
// now when the rest was voided; when the rest was paid it refuses, as before. And Void says first that part of the
// invoice is paid, and what happens to that money. Nothing here moves any money: these are the studio's own records.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock();   // Nov 22 2026, 10 am Pacific: the part payments fall in that month and year
const db = installFakePostgrest({ columns: true });
const outside = []; const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => { const url = String(u); if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) { outside.push(`${(i.method || 'GET')} ${url}`); return new Response('{}', { status: 500 }); } return inner(u, i); };
const P = await import('../../supabase/functions/presence/routes/invoice_payments.ts');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), INV = id('c', 1), CLIENT = id('d', 1);
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: id('e', 1), email: 'owner@studio.test', requestId: 't' };
const today = new Date().toISOString().slice(0, 10);
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const req = (b) => new Request(`https://fn.test/x?today=${today}`, { method: 'POST', body: JSON.stringify(b || {}) });
const reset = () => { outside.length = 0; db.reset({
  presence_sites: [site], presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'won', deleted_at: null, contact_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, title: 'Website', number: 42, amount_cents: 60000, currency: 'usd', purpose: 'service', status: 'open', due_date: today, link_gen: 1, stripe_url: null, stripe_payment_link_id: null, payment_for: null, refunded_cents: 0, processing_since: null, paid_method: '', deleted_at: null, created_at: '2026-12-01T00:00:00Z', first_sent_at: '2026-12-01T00:00:00Z' }],
  presence_deal_events: [], presence_plan_notices: [], presence_contracts: [], presence_contacts: [], presence_customer_costs: [], presence_sales_templates: [], presence_proposals: [], presence_retainer_payments: [],
}); };
const inv = (x = INV) => db.tables.presence_invoices.find((r) => r.id === x);
const parts = () => db.tables.presence_invoices.filter((r) => r.payment_for === INV && !r.deleted_at);
const record = async (dollars, more = {}) => (await res(await P.handleInvoicePayment(req({ amount_cents: dollars * 100, paid_on: today, method: 'check', email_receipt: false, ...more }), site, owner, INV, {}))).body?.data;
const undo = async (x) => res(await P.handleInvoicePaymentUndo(req(), site, owner, x, {}));
const look = async () => (P.handleInvoiceVoidLook ? res(await P.handleInvoiceVoidLook(site, INV, {})) : { status: 0, body: null });
const voidIt = async (ack) => res(await S.handleSalesInvoiceVoid(site, owner, INV, {}, ack));
const moneyIn = async () => (await res(await S.handleSalesSummary(new Request(`https://fn.test/sales/summary?today=${today}`), site, owner, {}))).body?.data?.money_in?.cents;

// ═══ 1. the rest voided: Undo takes the part payment out ═══
reset();
const first = await record(300);
ok('$300 of $600 recorded by hand: $300 left, and $300 in this month’s money', first?.part === true && inv().amount_cents === 30000 && parts().length === 1 && await moneyIn() === 30000, JSON.stringify([first?.left_cents, inv().amount_cents, await moneyIn()]));
const said = await look();
ok('Void is asked first: part of it is paid, how much, and how much is still owed', said.status === 200 && said.body?.data?.part_paid_cents === 30000 && said.body?.data?.left_cents === 30000, JSON.stringify(said));
ok('…in words that say what happens to that money', /\$300\.00/.test(said.body?.data?.message || '') && /stays in your paid totals/.test(said.body?.data?.message || '') && /nothing is sent back/.test(said.body?.data?.message || ''), said.body?.data?.message);
ok('…and asking changes nothing', inv().status === 'open' && parts().length === 1);
const blunt = await voidIt();
ok('a void that hasn’t said so first is refused, and nothing changes', blunt.status === 409 && blunt.body?.error === 'part_paid' && /\$300\.00/.test(blunt.body?.message || '') && inv().status === 'open', JSON.stringify(blunt));
const voided = await voidIt(true);
ok('said and pressed: the rest is void, and the $300 is still in the totals', voided.status === 200 && inv().status === 'void' && parts().length === 1 && await moneyIn() === 30000, JSON.stringify([voided.status, inv().status]));
const out = await undo(parts()[0]?.id);
ok('Undo takes the part payment out', out.status === 200 && out.body?.data?.undone === true && out.body?.data?.part === true && parts().length === 0, JSON.stringify(out));
ok('…it comes off this month’s money', await moneyIn() === 0, String(await moneyIn()));
ok('…the invoice stays void, at the amount it was for, with no pay link and nothing due', inv().status === 'void' && inv().amount_cents === 60000 && !inv().stripe_url && out.body?.data?.invoice_void === true && !out.body?.data?.fresh_link, JSON.stringify([inv().status, inv().amount_cents, out.body?.data]));
ok('…the deal’s history says so, and that the invoice was void', db.tables.presence_deal_events.some((e) => e.kind === 'payment_undone' && e.detail?.part === true && e.detail?.void === true && e.detail?.amount_cents === 30000), JSON.stringify(db.tables.presence_deal_events.map((e) => e.kind)));
ok('nothing went to Stripe, the mail service or anyone', outside.length === 0, outside.join(' | '));
ok('…and it can’t be taken out twice', (await undo(out.body?.data?.payment_id || first?.payment?.id)).status === 404);

// ═══ 2. the rest paid: Undo keeps refusing ═══
reset();
const a = await record(300); await record(300);
ok('the rest paid by hand: the invoice is paid', inv().status === 'paid');
const no = await undo(a.payment.id);
ok('Undo of the part payment refuses, and says the rest was paid', no.status === 409 && /rest of that invoice was paid/.test(no.body?.message || '') && !/void/i.test(no.body?.message || '') && parts().length === 1 && inv().status === 'paid', JSON.stringify(no));

// ═══ 3. two part payments, and only one was a mistake ═══
reset();
await record(100); const two = await record(200); await voidIt(true);
await undo(two.payment.id);
ok('one of two taken out: the other stays, and the void invoice gets that one’s amount back', parts().length === 1 && parts()[0].amount_cents === 10000 && inv().amount_cents === 50000 && await moneyIn() === 10000, JSON.stringify([parts().map((p) => p.amount_cents), inv().amount_cents]));

// ═══ 4. what was already right ═══
reset();
const plain = await look();
ok('nothing paid on it: there is nothing to say first', plain.status === 200 && plain.body?.data?.part_paid_cents === 0 && plain.body?.data?.message === null, JSON.stringify(plain));
ok('…and it voids on the one press, as before', (await voidIt()).status === 200 && inv().status === 'void');
reset();
const b = await record(300); await undo(b.payment.id);
ok('a part payment undone while the invoice is open goes back on it as due', inv().status === 'open' && inv().amount_cents === 60000 && parts().length === 0);
ok('…and an undone one isn’t "part of it is paid"', (await look()).body?.data?.part_paid_cents === 0 && (await voidIt()).status === 200);
reset();
const c = await record(300); parts()[0].refunded_cents = 10000; await voidIt(true);
ok('money given back on it still comes off first, on its own line', (await undo(c.payment.id)).body?.error === 'money_back_first' && parts().length === 1);
ok('…and what Void says counts what was kept', P.voidSaysFirst && /\$200\.00/.test(P.voidSaysFirst(20000, 30000)));

// ═══ 5. a write that fails half way leaves it as it was ═══
reset();
const d = await record(300); await voidIt(true);
{ const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (u, i = {}) => (String(u).includes('/rest/v1/presence_invoices') && i.method === 'PATCH' && ++n === 2 ? new Response('{"message":"boom"}', { status: 500 }) : real(u, i));
  const r = await undo(d.payment.id); globalThis.fetch = real;
  ok('the invoice can’t be written: the part payment is put back, and it says nothing was undone', r.status === 409 && parts().length === 1 && inv().amount_cents === 30000 && await moneyIn() === 30000, JSON.stringify(r)); }
{ const real = globalThis.fetch;
  globalThis.fetch = async (u, i = {}) => (String(u).includes('payment_for=eq.') ? new Response('{"message":"boom"}', { status: 500 }) : real(u, i));
  reset(); await record(300);
  const l = await look(), v = await voidIt(); globalThis.fetch = real;
  ok('whether part of it is paid can’t be read: nothing is voided on a guess', l.status === 502 && v.status === 502 && inv().status === 'open', JSON.stringify([l.status, v.status, inv().status])); }

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
