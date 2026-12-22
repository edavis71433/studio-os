// ── Sales item 283: the bell's paid line names who paid, whichever way it was written ──
//   deno run --allow-read --allow-env --allow-net tests/presence/bell_paid_283_test.mjs
// Live on Dec 21 the bell read "Paid — Deposit ($1.00)", naming no one: the payment hook's own line, written when
// its hand-off to the presence function fails. It now says what that function says (_shared/paid_words.ts):
// "Deposit — Deposit ($1.00) from Robin Hale". The real hook is driven with a signed event; Stripe, the database
// and the presence function are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock();
const HOOK_SECRET = 'whsec_test_bell283';
Deno.env.set('SUPABASE_URL', 'https://db.test');
Deno.env.set('STRIPE_WEBHOOK_SECRET', HOOK_SECRET);
Deno.env.set('STRIPE_SECRET', 'rk_test_fake283');
Deno.env.set('STRIPE_EXPECT_LIVEMODE', 'false');
Deno.env.set('BILLING_SYNC_SECRET', 'test-sync-secret-283');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const fake = globalThis.fetch;
const hops = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(typeof input === 'string' ? input : input.url);
  if (url.includes('/functions/v1/presence/commerce/invoice-paid')) { hops.push(url); return new Response('{"error":"down"}', { status: 503 }); }   // the hand-off fails
  if (url.includes('api.stripe.com')) return new Response('{"object":"list","data":[]}', { status: 200 });
  return fake(input, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const { paidHeadline } = await import('../../supabase/functions/_shared/paid_words.ts');
let hook = null;
{ const realServe = Deno.serve; Deno.serve = (h) => { hook = h; return {}; }; await import('../../supabase/functions/stripe-webhook/index.ts'); Deno.serve = realServe; }

const SITE = '28300000-0000-4000-8000-000000000001', CLIENT = '28300000-0000-4000-8000-000000000002', DEAL = '28300000-0000-4000-8000-000000000003', CT = '28300000-0000-4000-8000-000000000004', INV = '28300000-0000-4000-8000-000000000005';
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function signed(event) {
  const raw = JSON.stringify({ id: `evt_283_${Math.random().toString(36).slice(2)}`, object: 'event', api_version: '2026-05-27.dahlia', livemode: false, created: Math.floor(Date.now() / 1000), ...event });
  const t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
  const log = console.log, err = console.error, warn = console.warn; console.log = console.error = console.warn = () => {};
  try { return await hook(new Request('https://x/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: raw })); } finally { console.log = log; console.error = err; console.warn = warn; }
}
const seed = (deal = true) => db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
  presence_deals: deal ? [{ id: DEAL, site_id: SITE, title: 'Harbor Yoga site', contact_id: CT, deleted_at: null }] : [],
  presence_contacts: [{ id: CT, site_id: SITE, name: 'Robin Hale', email: '', deleted_at: null }],
  presence_invoices: [{ id: INV, site_id: SITE, deal_id: deal ? DEAL : null, title: 'Deposit', amount_cents: 100, purpose: 'deposit', status: 'open', currency: 'usd', deleted_at: null }],
  presence_plan_notices: [], presence_deal_events: [], stripe_webhook_events: [], stripe_payments: [],
});
const paidSession = { type: 'checkout.session.completed', data: { object: { id: 'cs_test_Fake283Paid0001', object: 'checkout.session', status: 'complete', payment_status: 'paid', amount_total: 100, currency: 'usd', payment_intent: 'pi_test_Fake283Paid0001', metadata: { presence_invoice_id: INV } } } };
const line = () => (db.tables.presence_plan_notices || []).find((n) => n.period === `paid:${INV}`);

seed();
let r = await signed(paidSession);
ok('the deposit is marked paid, and the hand-off to the presence function was tried', r.status === 200 && db.tables.presence_invoices[0].status === 'paid' && hops.length === 1, `${r.status} ${db.tables.presence_invoices[0].status} ${hops.length}`);
ok('the hook’s own line names who paid: “Deposit — Deposit ($1.00) from Robin Hale” (was “Paid — Deposit ($1.00)”)', line()?.headline === 'Deposit — Deposit ($1.00) from Robin Hale', line()?.headline);
seed(false);
r = await signed(paidSession);
ok('with no deal to read it says what was paid and nothing more', r.status === 200 && line()?.headline === 'Deposit — Deposit ($1.00)', line()?.headline);
ok('the sentence, for an invoice: “Paid — Website ($1,000.00) from Ana”', paidHeadline({ purpose: 'service', title: 'Website' }, '$1,000.00', 'Ana') === 'Paid — Website ($1,000.00) from Ana');
ok('…an untitled one, and a long name kept to 80 characters', paidHeadline({ purpose: 'service', title: '' }, '$5.00', '') === 'Paid — Invoice ($5.00)' && paidHeadline({ purpose: 'deposit' }, '$1.00', 'x'.repeat(120)).endsWith('from ' + 'x'.repeat(80)));
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
