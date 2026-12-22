// ── An invoice nobody sent stays "Not sent yet" when part of it is paid (sales item 376) ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/never_sent_part_paid_376_test.mjs
// Save without sending, then Record payment for part of it: that made a pay link for the rest, and everything that goes
// by the link took the invoice for sent. It offered Resend and Remind now, search said "awaiting payment", and a client
// with an email was reminded about an invoice they never got. Whether it was ever sent decides now. Stripe and the mail
// service are fakes; every name and number is made up.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake');
Deno.env.set('RESEND_KEY', 'test-resend-key');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock();   // Nov 22 2026, 10 am Pacific
const db = installFakePostgrest({ columns: true });
let links = [], mails = []; const inner = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => {
  const url = String(u);
  if (url.includes('/rest/v1/') || url.includes('/auth/v1/')) return inner(u, i);
  if (url.includes('api.stripe.com')) {
    if (/payment_links$/.test(url)) { links.push(url); return Response.json({ id: 'plink_' + links.length, url: 'https://buy.example/' + links.length }); }
    return Response.json({ id: 'price_1' });
  }
  if (url.includes('resend')) { mails.push(JSON.parse(i.body)); return Response.json({ id: 'm' }); }
  return new Response('{}', { status: 500 });
};
const F = '../../supabase/functions/presence/';
const P = await import(F + 'routes/invoice_payments.ts');
const S = await import(F + 'routes/sales.ts');
const L = await import(F + 'routes/invoices_list.ts');
const T = await import(F + 'routes/statement.ts');
const { runInvoiceReminders } = await import(F + 'commerce/lifecycle.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), DEAL = id('b', 1), INV = id('c', 1), CLIENT = id('d', 1), WHO = id('f', 1);
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: id('e', 1), email: 'owner@studio.test', requestId: 't' };
const TODAY = new Date().toISOString().slice(0, 10);
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const req = (b) => new Request(`https://fn.test/x?today=${TODAY}`, { method: 'POST', body: JSON.stringify(b || {}) });
const reset = (more = {}) => { links = []; mails = []; db.reset({
  presence_sites: [site], presence_clients: [{ id: CLIENT, name: 'Studio', email: 'owner@studio.test' }],
  presence_settings: [{ site_id: SITE, invoice_reminders: true, invoice_remind_after_days: 2 }],
  presence_contacts: [{ id: WHO, site_id: SITE, name: 'Pat Baker', email: 'pat@bakery.test', deleted_at: null }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'won', deleted_at: null, contact_id: WHO, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, title: 'Website', number: null, amount_cents: 60000, currency: 'usd', purpose: 'service', status: 'open', due_date: '2026-11-10', link_gen: 0, first_sent_at: null, stripe_url: null, stripe_payment_link_id: null, processing_since: null, payment_for: null, paid_method: '', refunded_cents: 0, late_fee_cents: 0, late_fee_waived_at: null, client_says_paid: null, deleted_at: null, created_at: '2026-11-01T18:00:00Z', updated_at: '2026-11-01T18:00:00Z', ...more }],
  presence_deal_events: [], presence_plan_notices: [], presence_contracts: [], presence_customer_costs: [], presence_sales_templates: [], presence_proposals: [], presence_retainer_payments: [], presence_money_returns: [],
}); };
const inv = () => db.tables.presence_invoices.find((r) => r.id === INV);
const part = () => db.tables.presence_invoices.find((r) => r.payment_for === INV && !r.deleted_at);
const record = async (dollars) => (await res(await P.handleInvoicePayment(req({ amount_cents: dollars * 100, paid_on: TODAY, method: 'check', email_receipt: false }), site, owner, INV, {}))).body?.data;
const undo = async (x) => res(await P.handleInvoicePaymentUndo(req(), site, owner, x, {}));
const listed = async () => (await res(await L.handleSalesInvoicesList(new Request(`https://fn.test/x?today=${TODAY}`), site, {}))).body;
const row = async () => { const b = await listed(); return ((b?.data?.items || b?.data || b?.items) || []).find((x) => x.id === INV); };
const statement = async () => (await res(await T.handleStatement(new Request(`https://fn.test/x?deal=${DEAL}&from=2026-11-01&to=2026-11-30&today=${TODAY}&format=json`), site, owner, {}))).body?.data;
const reminded = async () => { mails = []; await runInvoiceReminders(20, Date.now()); return mails.filter((m) => [].concat(m.to).join().includes('pat@bakery.test')).length; };

// ═══ 1. never sent, part of it paid ═══
reset();
const r = await record(200);
ok('$200 of $600 recorded: $400 left', r?.left_cents === 40000 && inv().amount_cents === 40000, JSON.stringify(r));
ok('no pay link is made for an invoice nobody sent', links.length === 0 && !inv().stripe_url && !inv().link_gen && r?.fresh_link === null && r?.not_sent === true, JSON.stringify([links, inv().stripe_url, inv().link_gen, r?.fresh_link]));
const l = await row();
ok('Invoices: still Not sent yet, not Overdue', l?.not_sent === true && l?.state === 'draft', JSON.stringify([l?.not_sent, l?.state]));
ok('…its client gets no reminder about it', await reminded() === 0, JSON.stringify(mails.map((m) => m.subject)));
const s = await statement();
ok('…their statement counts what they paid, and nothing owed on the rest', s?.owed_now_cents === 0 && /isn’t sent yet/.test(JSON.stringify(s?.lines)), JSON.stringify(s));

// ═══ 2. Undo ═══
const u = await undo(part().id);
ok('Undo of the part: the whole $600 again, still never sent, no link', u.status === 200 && inv().amount_cents === 60000 && links.length === 0 && !inv().link_gen && u.body?.data?.not_sent === true && (await row())?.state === 'draft', JSON.stringify([u, links]));
await record(600);
ok('all of it recorded: paid', inv().status === 'paid');
const w = await undo(INV);
ok('…and undone: open, still never sent, no link', w.status === 200 && inv().status === 'open' && links.length === 0 && !inv().link_gen && w.body?.data?.not_sent === true && (await row())?.state === 'draft', JSON.stringify([w, links]));

// ═══ 3. then it is sent ═══
await record(200);
const sent = await res(await S.handleSalesInvoiceSend(req(), site, owner, INV, {}));
ok('Send makes its first link and marks the day', sent.status === 200 && links.length === 1 && !!inv().first_sent_at && (await row())?.state === 'overdue', JSON.stringify([sent, links]));

// ═══ 4. one that was sent: as before ═══
reset({ number: 42, stripe_url: 'https://buy.example/old', stripe_payment_link_id: 'plink_old', first_sent_at: '2026-11-01T18:00:00Z' });
const k = await record(200);
ok('a sent invoice, part paid: a fresh link for the rest', links.length === 1 && k?.fresh_link === true && inv().link_gen === 1 && !!inv().stripe_url && !k?.not_sent, JSON.stringify([links, k?.fresh_link]));
ok('…and its reminders carry on', await reminded() === 1, JSON.stringify(mails.map((m) => m.subject)));
const z = await undo(part().id);
ok('…Undo gives it a fresh link too', z.body?.data?.fresh_link === true && inv().link_gen === 2, JSON.stringify(z));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
