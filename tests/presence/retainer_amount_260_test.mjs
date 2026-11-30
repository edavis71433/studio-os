// ── Sales item 260: change what a running retainer charges ──
//   deno run --allow-read --allow-env --allow-net tests/presence/retainer_amount_260_test.mjs
// A price rise meant cancelling the retainer and asking for the card again. Now the studio picks
// the new amount and the day it starts; the client is told 30 days before (at once when sooner);
// Stripe's price changes on the day with nothing charged for the change; the deal keeps a "was,
// now" line; the client's portal says it. Part A is pure, B the route, C the daily step, D the
// Stripe call, E the portal's view. Names and addresses are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-11-30T12:00:00Z');   // the route reads today; every date here is from this moment

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const SITE = '26000000-0000-4000-8000-000000000001';
const DEAL = '26000000-0000-4000-8000-000000000002';
const CONTACT = '26000000-0000-4000-8000-000000000003';
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake');
const db = installFakePostgrest();
const fake = globalThis.fetch;
const emails = [], stripe = [];
let stripeItem = { id: 'si_1', price: { product: 'prod_1', currency: 'usd' } };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.stripe.com/')) {
    stripe.push({ url: u, method: (init.method || 'GET').toUpperCase(), body: String(init.body || ''), idem: new Headers(init.headers).get('Idempotency-Key') });
    const body = (init.method || 'GET').toUpperCase() === 'GET' ? { id: 'sub_1', items: { data: stripeItem ? [stripeItem] : [] } } : { id: 'sub_1' };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const C = await import(`${P}/commerce/retainer_change.ts`);
const { handleSalesRetainerAmount } = await import(`${P}/routes/sales.ts`);
const { changeSubscriptionPrice } = await import(`${P}/commerce/stripe.ts`);
const { retainerPortalView } = await import(`${P}/commerce/retainers.ts`);

const RUNNING = { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
const TODAY = '2026-11-30';

// ═══ A · the rules and the words ═══
{
  ok('a running retainer, a new amount and a later day: fine', C.changeProblem(RUNNING, 35000, '2027-01-01', TODAY) === null);
  ok('only a running one', C.changeProblem({ ...RUNNING, status: 'pending' }, 35000, '2027-01-01', TODAY) === 'Only a running retainer’s amount can be changed.' && C.changeProblem(null, 35000, '2027-01-01', TODAY) !== null);
  ok('an amount from $1 to $100,000, and a different one', C.changeProblem(RUNNING, 50, '2027-01-01', TODAY) === 'Type the new amount, from $1 to $100,000.' && C.changeProblem(RUNNING, 30000, '2027-01-01', TODAY) === 'It’s already $300.');
  ok('a day from tomorrow, within a year', C.changeProblem(RUNNING, 35000, TODAY, TODAY) === 'Pick a day from tomorrow on.' && C.changeProblem(RUNNING, 35000, '2028-01-01', TODAY) === 'Pick a day within a year.' && C.changeProblem(RUNNING, 35000, 'soon', TODAY) === 'Pick the day the new amount starts.');
  ok('the client is told 30 days before', C.tellOn('2027-01-01') === '2026-12-02' && C.AMOUNT_NOTICE_DAYS === 30);
  const ch = { amount_cents: 35000, starts_on: '2027-01-01', asked_at: '2026-11-30T10:00:00Z', by: null };
  ok('before the 30 days: nothing yet', C.changeStep(ch, '2026-12-01') === null);
  ok('on the 30th day before: tell them', C.changeStep(ch, '2026-12-02') === 'tell');
  ok('told, before the day: nothing', C.changeStep({ ...ch, told_at: '2026-12-02T10:00:00Z' }, '2026-12-20') === null);
  ok('the day: change it at Stripe', C.changeStep({ ...ch, told_at: '2026-12-02T10:00:00Z' }, '2027-01-01') === 'apply');
  ok('a day that comes before they were told: tell them first', C.changeStep(ch, '2027-01-03') === 'tell');
  ok('done is done', C.changeStep({ ...ch, told_at: 'x', applied_at: 'y' }, '2027-02-01') === null);
  ok('the history line', C.historyWords({ at: 'x', was_cents: 30000, now_cents: 35000, starts_on: '2027-01-01' }, 'month', '2026-11-30') === 'Was $300, now $350 a month, from January 1, 2027');
  const m = C.changeEmail({ first: 'Pat', studio: 'Example Studio', title: 'Website care', was_cents: 30000, now_cents: 35000, interval: 'month', starts_on: '2027-01-01', today: TODAY });
  ok('the client’s email says the new amount, the day and what it was, and that nothing needs doing', m.subject === 'Your Website care retainer is $350 a month from January 1, 2027' && /From <strong>January 1, 2027<\/strong>, your retainer with Example Studio for <strong>Website care<\/strong> is <strong>\$350 a month<\/strong>\. It was \$300 a month\./.test(m.html) && /nothing for you to do: the same card pays it/.test(m.html));
}

// ═══ B · the route ═══
const seed = (retainer = RUNNING) => {
  db.reset({
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website care', contact_id: CONTACT, stage: 'won', deleted_at: null, retainer, updated_at: '2026-11-30T09:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Pat Example', email: 'pat@client.example', deleted_at: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Studio' }], presence_settings: [], presence_locations: [], suppressed_emails: [], email_outbox: [],
  });
  emails.length = 0; stripe.length = 0;
};
const site = { id: SITE }, who = { email: 'eric@studio.example', userId: 'u1' }, cors = {};
const post = async (body) => { const r = await handleSalesRetainerAmount(new Request('https://x/a', { method: 'POST', body: JSON.stringify(body) }), site, who, DEAL, cors); return { status: r.status, body: await r.json() }; };
const deal = () => db.tables.presence_deals[0];
const iso = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
{
  seed();
  const far = await post({ amount_cents: 35000, starts_on: iso(45) });
  ok('a change 45 days out is kept, and the client hears on its 30th day before', far.status === 200 && deal().retainer.change.amount_cents === 35000 && deal().retainer.change.told_at === null && far.body.data.told === false && far.body.data.tell_on === C.tellOn(iso(45)) && emails.length === 0, JSON.stringify(far.body));
  ok('…the retainer still charges the old amount until then', deal().retainer.amount_cents === 30000 && stripe.length === 0);
  const back = await handleSalesRetainerAmount(new Request('https://x/a', { method: 'DELETE' }), site, who, DEAL, cors);
  ok('Keep the old amount takes the change back', back.status === 200 && deal().retainer.change === null);
  seed();
  const soon = await post({ amount_cents: 32500, starts_on: iso(10) });
  ok('a change 10 days out tells the client at once', soon.status === 200 && soon.body.data.told === true && !!deal().retainer.change.told_at, JSON.stringify(soon.body));
  ok('…by email, in the studio’s name', emails.length === 1 && emails[0].to === 'pat@client.example' && /\$325 a month/.test(emails[0].subject));
  const twice = await post({ amount_cents: 32500, starts_on: iso(10) });
  ok('a change can be replaced while it waits (a new one tells again)', twice.status === 200 && emails.length === 2);
  seed({ ...RUNNING, status: 'pending' });
  const no = await post({ amount_cents: 35000, starts_on: iso(45) });
  ok('a retainer that isn’t running is refused in words', no.status === 422 && no.body.message === 'Only a running retainer’s amount can be changed.');
}

// ═══ C · the daily step ═══
{
  const at = (day) => `${day}T15:00:00Z`;
  const change = { amount_cents: 35000, starts_on: '2027-01-01', asked_at: '2026-11-30T10:00:00Z', by: 'eric@studio.example', told_at: null, applied_at: null, tries: 0, last_error: null };
  seed({ ...RUNNING, change });
  const told = [], applied = [];
  const deps = { tell: async () => { told.push(1); return true; }, apply: async () => { applied.push(1); return { ok: true }; } };
  let r = await C.runRetainerChanges(at('2026-12-01'), deps);
  ok('the day before the 30 days: nothing', r.told === 0 && r.applied === 0 && told.length === 0);
  r = await C.runRetainerChanges(at('2026-12-02'), deps);
  ok('30 days before: the client is told, once', r.told === 1 && !!deal().retainer.change.told_at);
  r = await C.runRetainerChanges(at('2026-12-03'), deps);
  ok('…not again', r.told === 0 && told.length === 1);
  const fail = { ...deps, apply: async () => ({ ok: false, error: 'card declined' }) };
  r = await C.runRetainerChanges(at('2027-01-01'), fail);
  ok('Stripe refusing on the day: kept, said on the deal, tried again tomorrow', r.failed === 1 && deal().retainer.amount_cents === 30000 && /Stripe didn’t take the new amount: card declined/.test(deal().retainer.change.last_error) && deal().retainer.change.tries === 1);
  r = await C.runRetainerChanges(at('2027-01-02'), deps);
  const ret = deal().retainer;
  ok('the next day it goes: the new amount, the change done, the history line', r.applied === 1 && ret.amount_cents === 35000 && ret.change === null && ret.amount_history.length === 1 && ret.amount_history[0].was_cents === 30000 && ret.amount_history[0].now_cents === 35000);
  r = await C.runRetainerChanges(at('2027-01-03'), deps);
  ok('…and nothing more after', r.applied === 0 && applied.length === 1);
}

// ═══ D · the Stripe call ═══
{
  stripe.length = 0;
  const r = await changeSubscriptionPrice('sub_1', { amountCents: 35000, interval: 'month', idem: 'retainer-amount:d:2027-01-01:35000' });
  const post = stripe.find((x) => x.method === 'POST');
  ok('Stripe is asked for the subscription, then given the new price on the same product and item', r.ok && stripe[0].method === 'GET' && !!post && post.url.endsWith('/v1/subscriptions/sub_1'));
  const sent = new URLSearchParams(post.body);
  ok('…the amount, the interval, the currency, and no charge for the change', sent.get('items[0][id]') === 'si_1' && sent.get('items[0][price_data][product]') === 'prod_1' && sent.get('items[0][price_data][unit_amount]') === '35000' && sent.get('items[0][price_data][recurring][interval]') === 'month' && sent.get('items[0][price_data][currency]') === 'usd' && sent.get('proration_behavior') === 'none');
  ok('…once only: a repeat carries the same key', post.idem === 'retainer-amount:d:2027-01-01:35000');
  stripeItem = null;
  ok('a subscription with no price to change says so, never throws', (await changeSubscriptionPrice('sub_1', { amountCents: 1, interval: 'month', idem: 'x' })).ok === false);
  stripeItem = { id: 'si_1', price: { product: 'prod_1', currency: 'usd' } };
}

// ═══ E · the client's portal ═══
{
  const view = (change) => retainerPortalView({ id: DEAL, title: 'Website care', retainer: { ...RUNNING, change } }, []);
  ok('nothing shows before they are told', view({ amount_cents: 35000, starts_on: '2027-01-01', told_at: null }).next_change === null);
  ok('once told: the new amount and its day', JSON.stringify(view({ amount_cents: 35000, starts_on: '2027-01-01', told_at: '2026-12-02T15:00:00Z' }).next_change) === JSON.stringify({ amount: 350, starts_on: '2027-01-01' }));
  ok('once it has started, it is just the amount', view({ amount_cents: 35000, starts_on: '2027-01-01', told_at: 'x', applied_at: 'y' }).next_change === null && view(null).next_change === null);
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ A RUNNING RETAINER'S NEW AMOUNT (sales item 260): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
