// ── Money fixes from the Dec 13 2026 review, part 2: retainers ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_retainers_dec13_test.mjs
//
// Each block failed on main (6a7cfd84) and passes with the fix:
// L12 #4  the client's own Cancel reads Stripe's answer for each subscription of a retainer
//         approved twice: it says which part went through, keeps the id of one Stripe refused,
//         and a cancelled retainer whose second approval still charges can be stopped
// (finding 2's other half, End our work together, is block 11 of customer_ending_262_test.mjs)
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_dec13r');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// ═══ the pretend Stripe and mail; the database is the fake above ═══
const world = { stripe: [], mail: [], refuse: new Set() };
const fakeDb = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    world.stripe.push({ method, path });
    if (world.refuse.has(path)) return jres(500, { error: { type: 'api_error', message: 'Stripe is busy with this one' } });
    if (path.startsWith('subscriptions/')) return jres(200, { id: path.split('/')[1], object: 'subscription', status: method === 'DELETE' ? 'canceled' : 'active' });
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); world.mail.push({ to: String(b.to), subject: b.subject, html: b.html }); return jres(200, { id: 'm' }); }
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const { handleClientRetainerCancel } = await import(`${P}/routes/client_retainers.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const CUSTOMER = { id: '99999999-1111-4111-8111-999999999999', client_id: '99999999-2222-4222-8222-999999999999' };
const DEAL = '33333333-3333-4333-8333-333333333333';
const cors = {};
const portalSite = { id: CUSTOMER.id, client_id: CUSTOMER.client_id, status: 'live', edition: 'presence' };
const client = { kind: 'client', userId: 'u-client', email: 'pat@client.example', tenantId: null, role: 'owner', jwt: 'j', requestId: 'r' };
const twice = (over = {}) => ({ status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_main', extra_subscription_ids: ['sub_twice'], stripe_customer_id: 'cus_1', stripe_payment_link_id: null, checkout_url: null, current_period_end: '2027-01-05T00:00:00.000Z', canceled_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over });
function seed(retainer) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }, { id: CUSTOMER.id, client_id: CUSTOMER.client_id }],
    presence_deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Care plan', stage: 'won', converted_client_id: CUSTOMER.client_id, retainer, deleted_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00.5+00:00' }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_plan_notices: [], presence_deal_events: [],
  });
  Object.assign(world, { stripe: [], mail: [], refuse: new Set() });
}
const ret = () => db.tables.presence_deals[0].retainer;
const cancel = async () => { const r = await handleClientRetainerCancel(new Request('https://x/client/retainers/x/cancel', { method: 'POST', body: '{}' }), portalSite, client, DEAL, cors); return { status: r.status, body: await r.json().catch(() => null) }; };
const deletes = () => world.stripe.filter((c) => c.method === 'DELETE').map((c) => c.path);

// ═══ L12 #4 · the client's own Cancel, on a retainer approved twice ═══
{
  // the retainer's own subscription stops; Stripe refuses the second approval
  seed(twice());
  world.refuse.add('subscriptions/sub_twice');
  const r = await cancel();
  ok('L12 #4: both subscriptions are asked to stop', JSON.stringify(deletes()) === JSON.stringify(['subscriptions/sub_main', 'subscriptions/sub_twice']), JSON.stringify(deletes()));
  ok('L12 #4: the client reads that the retainer is cancelled but a second charge didn’t stop (was "nothing changed", untrue)', r.status === 502 && /Your retainer is cancelled, but a second charge on it didn’t stop/.test(r.body?.message || ''), JSON.stringify(r.body));
  ok('L12 #4: …the deal reads cancelled and keeps the id still charging, so it can be stopped', ret().status === 'canceled' && JSON.stringify(ret().extra_subscription_ids) === '["sub_twice"]', JSON.stringify(ret()));
  const n = db.tables.presence_plan_notices.find((x) => /clientcancel/.test(x.period));
  ok('L12 #4: …and the studio is told one is still charging, not "It won’t charge again"', !!n && /still charging them/.test(n.body) && !/won’t charge again/.test(n.body), JSON.stringify(db.tables.presence_plan_notices));
  // pressed again: only the one still charging is asked
  world.refuse.clear(); world.stripe = [];
  const again = await cancel();
  ok('L12 #4: pressed again, the second charge stops and the answer is plain', again.status === 200 && again.body?.data?.canceled === true && JSON.stringify(deletes()) === '["subscriptions/sub_twice"]', JSON.stringify({ again, d: deletes() }));
  ok('L12 #4: …nothing is left charging', ret().status === 'canceled' && (ret().extra_subscription_ids || []).length === 0, JSON.stringify(ret()));
}
{
  // Stripe refuses the retainer's own subscription; the second approval stops
  seed(twice());
  world.refuse.add('subscriptions/sub_main');
  const r = await cancel();
  ok('L12 #4: the main one refused: the client reads it is still running, and that a second charge did stop', r.status === 502 && /still running\. A second charge on it did stop/.test(r.body?.message || ''), JSON.stringify(r.body));
  ok('L12 #4: …the second approval was asked to stop even so, and the deal knows it stopped (was never asked)', deletes().includes('subscriptions/sub_twice') && ret().status === 'active' && (ret().extra_subscription_ids || []).length === 0, JSON.stringify({ d: deletes(), r: ret() }));
}
{
  // a retainer already cancelled whose second approval still charges (the portal offers Cancel for it, sales item 140)
  seed(twice({ status: 'canceled', canceled_at: '2026-12-02T00:00:00Z', stripe_subscription_id: 'sub_main' }));
  const r = await cancel();
  ok('L12 #4: Cancel on a cancelled retainer still charging stops that charge (was "already cancelled", nothing stopped)', r.status === 200 && JSON.stringify(deletes()) === '["subscriptions/sub_twice"]' && (ret().extra_subscription_ids || []).length === 0, JSON.stringify({ r, d: deletes(), ret: ret() }));
}
{
  // Stripe refuses everything: nothing changed, and that is true now
  seed(twice());
  world.refuse.add('subscriptions/sub_main'); world.refuse.add('subscriptions/sub_twice');
  const r = await cancel();
  ok('L12 #4: when nothing stopped, "nothing changed" is the truth, and the deal is as it was', r.status === 502 && /nothing changed/.test(r.body?.message || '') && ret().status === 'active' && JSON.stringify(ret().extra_subscription_ids) === '["sub_twice"]', JSON.stringify(r.body));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY FIXES DEC 13, PART 2 (retainers): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
