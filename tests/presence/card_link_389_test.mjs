// ── Sales 389: a card link is never left asking for an old amount ───────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/card_link_389_test.mjs
// Send makes the card link at Stripe, then saves it. A payment recorded (or the amount changed) in that moment left a $1,000.00
// link on an invoice with $600.00 left, and emailed it. Now the link is kept only while the amount is still the one it was made
// for; if not, it is switched off and nothing goes. And a payment recorded just after a link was saved sees that link.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_389'); Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00Z', { ticking: true });
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
let mails = 0, off = [], prices = {}, meanwhile = null, n = 0; const byKey = {}, inner = globalThis.fetch;
const jres = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.hostname === 'api.resend.com') { mails++; return jres({ id: 'm' }); }
  if (u.pathname.endsWith('/rpc/rate_hit')) return jres(true);
  if (u.hostname !== 'api.stripe.com') return inner(input, init);
  const body = String(init.body || ''), p = new URLSearchParams(body), path = u.pathname.replace('/v1/', ''), key = new Headers(init.headers).get('idempotency-key') || '';
  if (path.startsWith('payment_links/')) { if (p.get('active') === 'false') off.push(path.split('/')[1]); return jres({ id: path.split('/')[1], active: false }); }
  // Stripe's own rule: the same key answers the same thing, and is refused with other details
  if (byKey[key]) return byKey[key].body === body ? jres(byKey[key].answer) : jres({ error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used with the same parameters they were first used with.' } }, 400);
  let answer;
  if (path === 'prices') { answer = { id: 'price_' + (++n) }; prices[answer.id] = Number(p.get('unit_amount')); }
  else { answer = { id: 'plink_' + (++n), url: 'https://pay.example/' + n }; answer.cents = prices[p.get('line_items[0][price]')]; }
  byKey[key] = { body, answer };
  if (path === 'payment_links' && meanwhile) { const f = meanwhile; meanwhile = null; await f(); }
  return jres(answer);
};
let pass = 0, fail = 0;
const ok = (t, c, note = '') => { if (c) { pass++; console.log('PASS ', t); } else { fail++; console.log('FAIL ', t, typeof note === 'string' ? note : JSON.stringify(note)); } };
const P = '../../supabase/functions/presence';
const [S, PAY, CH] = await Promise.all(['sales', 'invoice_payments', 'invoice_changes'].map((x) => import(`${P}/routes/${x}.ts`)));
const SITE = '11111111-1111-4111-8111-111111111111', DEAL = 'dddddddd-0000-4000-8000-000000000001', PERSON = 'eeeeeeee-0000-4000-8000-000000000001', INV = 'ffffffff-0000-4000-8000-000000000001';
const site = { id: SITE, client_id: 'c0000000-0000-4000-8000-000000000001' }, me = { kind: 'staff', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', jwt: 'j', requestId: 't' };
const seed = (over = {}) => { mails = 0; off = []; for (const k of Object.keys(byKey)) delete byKey[k]; meanwhile = null; db.reset({
  presence_sites: [{ ...site }], presence_settings: [{ site_id: SITE }], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Café', stage: 'won', contact_id: PERSON, converted_client_id: null, deleted_at: null }],
  presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Sam Lee', email: 'sam@client.test', deleted_at: null }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, title: 'Website', description: 'Website', number: 12, amount_cents: 100000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: null, stripe_payment_link_id: null, link_gen: 0, first_sent_at: null, processing_since: null, payment_for: null, lines: null, late_fee_cents: 0, refunded_cents: 0, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over }],
  presence_proposals: [], presence_customer_costs: [], presence_money_returns: [], presence_recurring_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_locations: [], clients: [] }); };
const call = async (fn, b, method = 'POST') => { const r = await fn(new Request('https://fn.test/x?today=2026-12-21', { method, body: JSON.stringify(b) }), site, me, INV, {}); return { status: r.status, body: await r.json() }; };
const send = () => call(S.handleSalesInvoiceSend, {}), record = (dollars) => call(PAY.handleInvoicePayment, { amount_cents: dollars * 100, method: 'check', paid_on: '2026-12-21', email_receipt: false });
const voidIt = async () => { const x = await S.handleSalesInvoiceVoid(site, me, INV, {}); return { status: x.status, body: await x.json() }; };
const row = () => db.tables.presence_invoices.find((i) => i.id === INV);
const linkCents = () => { const a = Object.values(byKey).find((x) => x.answer.id === row().stripe_payment_link_id); return a ? a.answer.cents : null; };

seed(); let rec; meanwhile = async () => { rec = await record(400); };
let r = await send();
ok('a $400.00 check recorded while Send makes the link: the invoice asks for $600.00', rec.status < 300 && row().amount_cents === 60000 && linkCents() === 60000, [rec.status, row().amount_cents, linkCents()]);
ok('…the $1,000.00 link is switched off, nothing is emailed, and it says so', off.length === 1 && mails === 0 && r.status === 409 && /Nothing was sent/.test(r.body.message || ''), [off, mails, r]);
r = await send();
ok('…pressed again it sends the $600.00', r.status === 200 && mails === 1 && r.body.data.amount_cents === 60000 && linkCents() === 60000, r);

seed(); meanwhile = async () => { rec = await call(CH.handleInvoiceChange || CH.handleInvoiceEdit, { amount_cents: 80000 }, 'PATCH'); };
r = await send();
ok('the amount changed to $800.00 while it was being sent: refused, and nothing sent', rec.status === 200 && r.status === 409 && mails === 0 && row().stripe_url === null, [rec, r, row().stripe_url]);
r = await send();
ok('…pressed again it sends the $800.00 (Stripe refuses the old key with a new amount)', r.status === 200 && r.body.warning !== 'link_failed' && mails === 1 && linkCents() === 80000, [r, linkCents()]);

seed(); meanwhile = async () => { await voidIt(); };
r = await send();
ok('voided while it was being sent: the link is switched off and nothing goes', row().status === 'void' && r.status === 409 && mails === 0 && off.length === 1 && !row().stripe_url, [row().status, r, off]);

seed(); const both = await Promise.all([send(), send()]);
ok('two Sends at once share one link and it stays on', both.every((x) => x.status === 200) && off.length === 0 && linkCents() === 100000, [both.map((x) => x.status), off]);

// the other order: the link was saved after Record payment read the invoice
for (const [what, press] of [['a part payment', () => record(400)], ['a payment in full', () => record(1000)], ['a change of amount', () => call(CH.handleInvoiceChange || CH.handleInvoiceEdit, { amount_cents: 80000 }, 'PATCH')], ['a void', () => voidIt()]]) {
  seed();
  const real = globalThis.fetch; let done = false;
  globalThis.fetch = async (input, init = {}) => {   // Send lands between their read of the invoice and their save
    const u = String(typeof input === 'string' ? input : input.url);
    if (!done && init.method === 'PATCH' && u.includes('/presence_invoices?id=eq.' + INV)) { done = true; globalThis.fetch = real; await send(); }
    return real(input, init);
  };
  r = await press(); globalThis.fetch = real;
  const live = Object.values(byKey).filter((x) => x.answer.url && !off.includes(x.answer.id)), wrong = live.filter((x) => row().status !== 'open' || x.answer.cents !== row().amount_cents);
  ok(`${what} just after the link was saved never leaves it live at the old amount`, done && wrong.length === 0 && (r.status < 300 || r.status === 409 && !!r.body.message), [r, row().amount_cents, row().status, live.map((x) => x.answer), off]);
}
console.log(`\n════ CARD LINKS (sales 389): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
