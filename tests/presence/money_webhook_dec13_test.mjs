// ── Money fixes from the Dec 13 2026 review, part 1: what Stripe tells us is never lost ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_webhook_dec13_test.mjs
//
// Each block failed on main (6a7cfd84) and passes with the fix:
// L16 #1  a database read that fails while Stripe says "paid" (or "processing", or "bounced")
//         answers 500, so Stripe sends it again, instead of "200 unknown invoice" and a paid
//         invoice left open for good; a repeat whose own record can't be read is not "done"
// L16 #8  the Stripe payments list follows a bank payment: "unpaid" when it starts, then
//         "paid" (or "failed") when it settles, and a late "unpaid" never undoes a "paid"
// L03 #10 a Stripe message about a retainer no longer writes an old copy of the retainer over
//         a change saved while it asked Stripe; the daily amount step keeps its "told" mark
//         when the deal was saved meanwhile, and works on the studio's day, not London's
// Stripe, the presence function's hops and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const HOOK_SECRET = 'whsec_test_dec13';
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_dec13');
Deno.env.set('STRIPE_WEBHOOK_SECRET', HOOK_SECRET);
Deno.env.set('BILLING_SYNC_SECRET', 'test-commerce-secret-dec13');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({
  unique: {
    stripe_webhook_events: [['event_id']],
    stripe_payments: [['stripe_session_id']],
    presence_plan_notices: [['client_id', 'kind', 'period']],
  },
});

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

// ═══ the pretend Stripe and the presence function's hops; the database is the fake above ═══
const world = { stripe: [], hops: [], onSubRead: null, sub: null };
const fakeDb = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    world.stripe.push({ method, path });
    if (method === 'GET' && path.startsWith('subscriptions/')) {
      if (world.onSubRead) await world.onSubRead();   // something else saves the deal while Stripe is asked
      return jres(200, world.sub);
    }
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') return jres(200, { id: 'm' });
  if (u.pathname.startsWith('/functions/v1/')) { world.hops.push(u.pathname.split('/').pop()); return jres(200, { data: { notice: true } }); }
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
let hook = null;
{ const realServe = Deno.serve; Deno.serve = (h) => { hook = h; return {}; }; await import('../../supabase/functions/stripe-webhook/index.ts'); Deno.serve = realServe; }
const { applyRetainerSync } = await import(`${P}/commerce/retainers.ts`);
const C = await import(`${P}/commerce/retainer_change.ts`);

// ═══ the fake world ═══
const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const DEAL = '33333333-3333-4333-8333-333333333333';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const INV = '55555555-5555-4555-8555-555555555555';
const invoice = (over = {}) => ({ id: INV, site_id: STUDIO.id, deal_id: DEAL, number: 21, title: 'Balance at launch', amount_cents: 240000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/live', stripe_payment_link_id: 'plink_live', processing_since: null, paid_at: null, paid_method: '', paid_ref: '', link_gen: 0, first_sent_at: '2026-12-01T18:00:00Z', deleted_at: null, created_at: '2026-12-01T18:00:00Z', updated_at: '2026-12-01T18:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }],
    presence_locations: [{ site_id: STUDIO.id, timezone: 'America/Los_Angeles' }],
    presence_invoices: o.invoices || [invoice()],
    presence_deals: o.deals || [],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Pat Rivera', email: 'pat@client.example' }],
    presence_deal_events: [], presence_plan_notices: [], stripe_payments: [], stripe_webhook_events: o.hooks || [],
  });
  Object.assign(world, { stripe: [], hops: [], onSubRead: null, sub: null });
}
const inv = () => db.tables.presence_invoices.find((x) => x.id === INV);
const hookRow = (id) => db.tables.stripe_webhook_events.find((x) => x.event_id === id);
const payRow = (sid) => db.tables.stripe_payments.find((x) => x.stripe_session_id === sid);

// a Stripe event, signed the way Stripe signs it
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function stripeEvent(id, type, object) {
  const raw = JSON.stringify({ id, type, created: Math.floor(Date.now() / 1000), data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
  const r = await quiet(() => hook(new Request('https://x/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: raw })));
  return { status: r.status, text: await r.text() };
}
const intent = (over = {}) => ({ id: 'pi_dec13', object: 'payment_intent', amount: 240000, amount_received: 240000, currency: 'usd', metadata: { presence_invoice_id: INV }, ...over });
const session = (over = {}) => ({ id: 'cs_dec13', object: 'checkout.session', mode: 'payment', payment_intent: 'pi_dec13', amount_total: 240000, currency: 'usd', payment_status: 'paid', metadata: { presence_invoice_id: INV }, ...over });

// ═══ L16 #1 · "paid" while the invoice read fails ═══
{
  seed();
  db.failMethod.set('presence_invoices', 'GET');
  let r = await stripeEvent('evt_paid_1', 'payment_intent.succeeded', intent());
  ok('L16 #1: Stripe says paid while the invoice read fails: the answer is 500, so Stripe sends it again (was 200 "unknown invoice")', r.status === 500, `${r.status} ${r.text}`);
  ok('L16 #1: …and the event is left for the retry, not marked done', hookRow('evt_paid_1')?.status === 'failed', JSON.stringify(hookRow('evt_paid_1')));
  ok('L16 #1: …and nothing was written to the invoice on a read that failed', inv().status === 'open' && inv().paid_at === null);
  db.failMethod.delete('presence_invoices');
  r = await stripeEvent('evt_paid_1', 'payment_intent.succeeded', intent());
  ok('L16 #1: Stripe’s retry, with the database back, marks the $2,400 invoice paid', r.status === 200 && inv().status === 'paid' && inv().paid_ref === 'pi_dec13', `${r.status} ${r.text} ${inv().status}`);
  ok('L16 #1: …the event is done now, and the studio was told (the paid echo went)', hookRow('evt_paid_1')?.status === 'done' && world.hops.includes('invoice-paid'));
}
{
  // a read that worked and found nothing is still "unknown": Stripe is told ok, nothing retries for ever
  seed({ invoices: [] });
  const r = await stripeEvent('evt_paid_2', 'payment_intent.succeeded', intent());
  ok('L16 #1: an invoice that really isn’t there is still answered 200, unknown invoice', r.status === 200 && /unknown invoice/.test(r.text), `${r.status} ${r.text}`);
}
{
  // a bank payment starting ("processing") while the read fails
  seed();
  db.failMethod.set('presence_invoices', 'GET');
  let r = await stripeEvent('evt_proc_1', 'checkout.session.completed', session({ payment_status: 'unpaid' }));
  ok('L16 #1: a bank payment starting while the read fails: 500, not "unknown invoice"', r.status === 500, `${r.status} ${r.text}`);
  db.failMethod.delete('presence_invoices');
  r = await stripeEvent('evt_proc_1', 'checkout.session.completed', session({ payment_status: 'unpaid' }));
  ok('L16 #1: …the retry marks it Processing', r.status === 200 && !!inv().processing_since && inv().status === 'open', `${r.status} ${JSON.stringify(inv())}`);
}
{
  // a bank payment that bounced while the read fails: no fresh link and no notice was the old outcome
  seed({ invoices: [invoice({ processing_since: '2026-12-08T18:00:00Z' })] });
  db.failMethod.set('presence_invoices', 'GET');
  let r = await stripeEvent('evt_bounce_1', 'checkout.session.async_payment_failed', session({ payment_status: 'unpaid' }));
  ok('L16 #1: a bounce while the read fails: 500, and the invoice is untouched for the retry (was 200, the dead link left on it)', r.status === 500 && inv().processing_since === '2026-12-08T18:00:00Z' && inv().stripe_url === 'https://pay.example/live', `${r.status} ${JSON.stringify(inv())}`);
  db.failMethod.delete('presence_invoices');
  r = await stripeEvent('evt_bounce_1', 'checkout.session.async_payment_failed', session({ payment_status: 'unpaid' }));
  ok('L16 #1: …the retry takes the dead link off, moves its number on and hands it over for a fresh link', r.status === 200 && inv().stripe_url === null && inv().link_gen === 1 && inv().processing_since === null && world.hops.includes('invoice-bounced'), `${r.status} ${JSON.stringify(inv())} ${world.hops}`);
}
{
  // a repeat of an event that failed before, while its own record can't be read
  seed({ hooks: [{ event_id: 'evt_old', type: 'payment_intent.succeeded', status: 'failed', received_at: '2026-12-13T17:00:00Z' }] });
  db.failMethod.set('stripe_webhook_events', 'GET');
  let r = await stripeEvent('evt_old', 'payment_intent.succeeded', intent());
  ok('L16 #1: a repeat whose record can’t be read is not taken as done: Stripe is asked to send it again (was 200 ok, never paid)', r.status !== 200 && inv().status === 'open', `${r.status} ${r.text}`);
  db.failMethod.delete('stripe_webhook_events');
  r = await stripeEvent('evt_old', 'payment_intent.succeeded', intent());
  ok('L16 #1: …the next send is worked on and marks the invoice paid', r.status === 200 && inv().status === 'paid' && hookRow('evt_old')?.status === 'done', `${r.status} ${inv().status}`);
}

// ═══ L16 #8 · the payments list follows a bank payment ═══
{
  seed();
  await stripeEvent('evt_b1', 'checkout.session.completed', session({ id: 'cs_bank', payment_status: 'unpaid' }));
  ok('L16 #8: a bank payment that starts is listed "unpaid", once', payRow('cs_bank')?.status === 'unpaid' && db.tables.stripe_payments.length === 1);
  await stripeEvent('evt_b2', 'checkout.session.async_payment_succeeded', session({ id: 'cs_bank', payment_status: 'paid' }));
  ok('L16 #8: when it clears, the same row reads "paid" (was left "unpaid": the second insert was refused)', payRow('cs_bank')?.status === 'paid' && db.tables.stripe_payments.length === 1, JSON.stringify(db.tables.stripe_payments));
  const { paidCentsFromStripe } = await import(`${P}/lib/paid_amount.ts`);
  ok('L16 #8: …so the receipt finds what was paid: $2,400', await paidCentsFromStripe('pi_dec13') === 240000);
  await stripeEvent('evt_b3', 'checkout.session.completed', session({ id: 'cs_bank', payment_status: 'unpaid' }));
  ok('L16 #8: a late "unpaid" (Stripe sends no event in order) never undoes the "paid"', payRow('cs_bank')?.status === 'paid');
}
{
  seed();
  await stripeEvent('evt_c1', 'checkout.session.completed', session({ id: 'cs_bounce', payment_status: 'unpaid' }));
  await stripeEvent('evt_c2', 'checkout.session.async_payment_failed', session({ id: 'cs_bounce', payment_status: 'unpaid' }));
  ok('L16 #8: a bank payment that bounces reads "failed" on the list (was left "unpaid")', payRow('cs_bounce')?.status === 'failed' && db.tables.stripe_payments.length === 1, JSON.stringify(db.tables.stripe_payments));
}

// ═══ L03 #10 · a Stripe message never writes an old retainer over a newer save ═══
const META = { purpose: 'service_retainer', kind: 'service_retainer', deal_id: DEAL, site_id: STUDIO.id };
const running = (over = {}) => ({ status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_dec13', stripe_customer_id: 'cus_dec13', stripe_payment_link_id: null, checkout_url: null, current_period_end: '2026-12-20T00:00:00.000Z', canceled_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over });
const dealRow = (retainer, over = {}) => ({ id: DEAL, site_id: STUDIO.id, title: 'Care plan', contact_id: CONTACT, stage: 'won', retainer, deleted_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00.000001+00:00', ...over });
const sub = (over = {}) => ({ id: 'sub_dec13', object: 'subscription', customer: 'cus_dec13', status: 'active', metadata: META, items: { object: 'list', data: [{ id: 'si_1', current_period_end: 1_800_000_000, price: { id: 'price_1', unit_amount: 30000, recurring: { interval: 'month' } } }] }, ...over });
const deal = () => db.tables.presence_deals[0];
{
  seed({ deals: [dealRow(running())] });
  world.sub = sub();
  const CHANGE = { amount_cents: 35000, starts_on: '2027-02-01', asked_at: '2026-12-13T18:00:00Z', by: 'owner@studio.example', told_at: null, applied_at: null, tries: 0, last_error: null };
  // while the webhook asks Stripe, the studio saves a new amount waiting for its day (the touch trigger moves updated_at)
  world.onSubRead = async () => { world.onSubRead = null; Object.assign(deal(), { retainer: { ...deal().retainer, change: CHANGE }, updated_at: '2026-12-13T18:00:01.5+00:00' }); };
  const r = await quiet(() => applyRetainerSync('invoice.paid', { id: 'in_dec13', object: 'invoice', subscription: 'sub_dec13', customer: 'cus_dec13', amount_paid: 30000, currency: 'usd', status: 'paid', metadata: META, parent: { subscription_details: { metadata: META, subscription: 'sub_dec13' } } }));
  ok('L03 #10: the charge still syncs', r.synced === true, JSON.stringify(r));
  ok('L03 #10: the $350 change saved while Stripe was asked is still on the retainer (was wiped by the old copy)', deal().retainer.change?.amount_cents === 35000 && deal().retainer.change?.starts_on === '2027-02-01', JSON.stringify(deal().retainer));
  ok('L03 #10: …and the sync’s own facts landed on top of it', deal().retainer.status === 'active' && deal().retainer.current_period_end === new Date(1_800_000_000 * 1000).toISOString());
}
{
  // two retainer messages at once: the second approval (an extra subscription) and "ends at the period's end"
  seed({ deals: [dealRow(running())] });
  world.sub = sub({ id: 'sub_extra' });
  const ENDS = '2027-01-20T00:00:00.000Z';
  let saved = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url);
    // the moment the extra approval is about to be written, the studio ends the retainer at the period's end
    if (!saved && (init.method || 'GET').toUpperCase() === 'PATCH' && u.pathname.endsWith('/presence_deals')) { saved = true; Object.assign(deal(), { retainer: { ...deal().retainer, ends_at: ENDS }, updated_at: '2026-12-13T18:05:00+00:00' }); }
    return realFetch(input, init);
  };
  const r = await quiet(() => applyRetainerSync('checkout.session.completed', { id: 'cs_extra', object: 'checkout.session', mode: 'subscription', subscription: 'sub_extra', customer: 'cus_dec13', payment_status: 'paid', metadata: META }));
  globalThis.fetch = realFetch;
  ok('L03 #10: a second approval is remembered as an extra', r.reason === 'second_approval' && (deal().retainer.extra_subscription_ids || []).includes('sub_extra'), JSON.stringify(r));
  ok('L03 #10: …without wiping "ends at the period’s end", saved a moment before (was lost)', deal().retainer.ends_at === ENDS, JSON.stringify(deal().retainer));
}
{
  // the daily amount step: the client is emailed, then the deal is saved meanwhile
  const change = { amount_cents: 35000, starts_on: '2027-01-15', asked_at: '2026-11-30T10:00:00Z', by: 'owner@studio.example', told_at: null, applied_at: null, tries: 0, last_error: null };
  seed({ deals: [dealRow(running({ change }))] });
  const told = [];
  const deps = { tell: async () => { told.push(1); Object.assign(deal(), { title: 'Care plan, 2027', updated_at: '2026-12-16T17:00:00+00:00' }); return true; }, apply: async () => ({ ok: true }) };
  const restore = pinClock('2026-12-16T18:00:00Z');   // 10 AM Pacific, the 30th day before Jan 15
  try {
    const r = await C.runRetainerChanges(new Date().toISOString(), deps);
    ok('L03 #10: the client is told on the day', r.told === 1 && told.length === 1);
    ok('L03 #10: …and the "told" mark lands although the deal was saved meanwhile (was dropped)', !!deal().retainer.change?.told_at, JSON.stringify(deal().retainer.change));
    ok('L03 #10: …and the studio’s own save is kept', deal().title === 'Care plan, 2027');
    const again = await C.runRetainerChanges('2026-12-17T18:00:00Z', deps);
    ok('L03 #10: so the next day’s run doesn’t email the client a second time', again.told === 0 && told.length === 1);
  } finally { restore(); }
}
{
  // the studio's day: a change starting Jan 15 is not set at Stripe at 4:30 PM Pacific on Jan 14
  const change = { amount_cents: 35000, starts_on: '2027-01-15', asked_at: '2026-11-30T10:00:00Z', by: 'owner@studio.example', told_at: '2026-12-16T18:00:00Z', applied_at: null, tries: 0, last_error: null };
  seed({ deals: [dealRow(running({ change }))] });
  const applied = [];
  const deps = { tell: async () => true, apply: async () => { applied.push(1); return { ok: true }; } };
  let r = await C.runRetainerChanges('2027-01-15T00:30:00Z', deps);   // Jan 14, 4:30 PM in Burbank; Jan 15 in London
  ok('L03 #10: at 4:30 PM Pacific the day before, Stripe still charges the old amount (was changed a day early)', r.applied === 0 && applied.length === 0 && deal().retainer.amount_cents === 30000, JSON.stringify(r));
  r = await C.runRetainerChanges('2027-01-15T17:00:00Z', deps);   // Jan 15, 9 AM in Burbank
  ok('L03 #10: on the studio’s Jan 15 it changes, once', r.applied === 1 && applied.length === 1 && deal().retainer.amount_cents === 35000 && deal().retainer.change === null);
}

{
  // PR 696 review: a Stripe message wrote the new amount first; the history still says what it was
  const change = { amount_cents: 35000, starts_on: '2027-01-15', asked_at: '2026-11-30T10:00:00Z', by: 'owner@studio.example', told_at: '2026-12-16T18:00:00Z', applied_at: null, tries: 0, last_error: null };
  seed({ deals: [dealRow(running({ change }))] });
  const deps = { tell: async () => true, apply: async () => { Object.assign(deal(), { retainer: { ...deal().retainer, amount_cents: 35000 }, updated_at: '2027-01-15T17:00:01+00:00' }); return { ok: true }; } };
  await quiet(() => C.runRetainerChanges('2027-01-15T17:00:00Z', deps));
  const h = deal().retainer.amount_history || [];
  ok('review: the history reads "Was $300, now $350" though Stripe’s message wrote $350 first (was $350 to $350)', h.length === 1 && h[0].was_cents === 30000 && h[0].now_cents === 35000, JSON.stringify(h));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY FIXES DEC 13, PART 1 (Stripe webhook, payments list, retainer writes): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
