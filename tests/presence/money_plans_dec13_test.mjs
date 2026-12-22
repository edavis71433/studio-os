// ── Money fixes from the Dec 13 2026 review, part 3: Studio OS plans ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_plans_dec13_test.mjs
//
// Each block failed on main (6a7cfd84) and passes with the fix:
// L07 #2  a site moved to the Trash whose card Stripe keeps charging: the studio is told, the
//         billing check sends the pause again until Stripe takes it, then the line comes down
// L03 #2  a lapsed plan's 60 days count from the day it lapsed, not from the last hourly stamp:
//         the lapse emails stop, the win-back and "two weeks left" go once, the hosting comes
//         down on day 60; and a plan lapsed after its unpaid grace stays lapsed while Stripe
//         still says past due (it flipped back to active, with a welcome-back, every few minutes)
// Stripe, the mail service and the database are fakes. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_dec13p');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

// ═══ the pretend Stripe and mail; the database is the fake above, with its touch trigger on the real clock ═══
const world = { stripe: [], mail: [], refusePause: false, subs: {}, failLapsedRead: false };
const fakeDb = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
    world.stripe.push({ method, path, body });
    const id = path.split('/')[1];
    if (method === 'GET' && path.startsWith('subscriptions/')) return world.subs[id] ? jres(200, world.subs[id]) : jres(404, { error: { message: 'No such subscription', code: 'resource_missing' } });
    if (method === 'POST' && path.startsWith('subscriptions/')) {
      if (world.refusePause) return jres(500, { error: { type: 'api_error', message: 'Stripe is having a moment' } });
      if (world.subs[id]) world.subs[id].pause_collection = body['pause_collection[behavior]'] ? { behavior: body['pause_collection[behavior]'] } : null;
      return jres(200, world.subs[id] || { id });
    }
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); world.mail.push({ to: String(b.to), subject: b.subject }); return jres(200, { id: 'm' }); }
  // a read naming lapsed_at refused once, as before 0550 or on a hiccup
  if (world.failLapsedRead && method === 'GET' && u.pathname === '/rest/v1/presence_entitlements' && u.search.includes('lapsed_at')) { world.failLapsedRead = false; return jres(400, { code: 'PGRST204', message: 'column presence_entitlements.lapsed_at does not exist' }); }
  // the touch trigger (0015) moves updated_at on every update of a plan, to the moment it ran
  if (method === 'PATCH' && u.pathname === '/rest/v1/presence_entitlements') {
    const before = new Map((db.tables.presence_entitlements || []).map((r) => [r, r.updated_at]));
    const r = await fakeDb(input, init);
    for (const [row, was] of before) if (row.updated_at !== was) row.updated_at = new Date().toISOString();
    return r;
  }
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const { pausePlanForTrash, resumePlanFromTrash } = await import(`${P}/lib/plan_pause.ts`);
const { runBillingReconcile } = await import(`${P}/commerce/entitlement_sync.ts`);
const L = await import(`${P}/commerce/lifecycle.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const CLIENT = { id: '66666666-1111-4111-8111-666666666666', client_id: '66666666-2222-4222-8222-666666666666' };
const plan = (over = {}) => ({ client_id: CLIENT.client_id, product: 'presence', status: 'active', note: '', plan: 'presence', term: 'monthly', trial_ends_at: null, stripe_subscription_id: 'sub_plan', stripe_customer_id: 'cus_plan', current_period_end: '2027-01-01T00:00:00Z', cancel_at_period_end: false, grace_until: null, last_swept_at: null, last_synced_at: null, updated_at: '2026-12-01T18:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id, status: 'live' }, { id: CLIENT.id, client_id: CLIENT.client_id, status: 'live', custom_domain: null, netlify_site_id: null, last_published_at: '2026-10-01T00:00:00Z' }],
    clients: [{ id: STUDIO.client_id, name: 'Test Studio', email: 'owner@studio.example' }, { id: CLIENT.client_id, name: 'Juniper Bakery', email: 'jo@juniper.example' }],
    presence_entitlements: [plan(o.plan || {})],
    presence_agency_clients: [], presence_plan_notices: [], presence_settings: [{ site_id: CLIENT.id, google_site_verification: 'abc' }],
  });
  Object.assign(world, { stripe: [], mail: [], refusePause: false, subs: o.subs || {} });
}
const ent = () => db.tables.presence_entitlements[0];
const line = () => db.tables.presence_plan_notices.find((n) => n.period.startsWith(`trashbill:${CLIENT.client_id}:`));
const pauses = () => world.stripe.filter((c) => c.method === 'POST' && c.path === 'subscriptions/sub_plan' && c.body['pause_collection[behavior]'] === 'void');

// ═══ L07 #2 · a Trash pause Stripe refused ═══
{
  seed({ subs: { sub_plan: { id: 'sub_plan', object: 'subscription', status: 'active', pause_collection: null, items: { data: [] } } } });
  world.refusePause = true;
  const move = await quiet(() => pausePlanForTrash(CLIENT.client_id, CLIENT.id, STUDIO.id));
  ok('L07 #2: the plan reads paused, and the answer says Stripe’s pause failed', move.plan === 'paused' && move.billing === 'failed' && ent().status === 'paused' && ent().note === 'site-in-trash', JSON.stringify(move));
  ok('L07 #2: the studio gets a Needs you line that the card may still be charged (was nothing at all)', !!line() && line().client_id === STUDIO.client_id && line().status === 'active' && /Still charging for a site in the Trash: Juniper Bakery/.test(line().headline) && /We try again every 15 minutes/.test(line().body), JSON.stringify(db.tables.presence_plan_notices));
  // the billing check: Stripe is still collecting, so the pause is sent again
  world.refusePause = false; world.stripe = [];
  const r = await quiet(() => runBillingReconcile(40));
  ok('L07 #2: the billing check sends the pause to Stripe again (was skipped for good)', pauses().length === 1 && r.corrected === 1, JSON.stringify({ r, calls: world.stripe }));
  ok('L07 #2: …the plan stays paused by the Trash, and the line comes down once Stripe took it', ent().status === 'paused' && ent().note === 'site-in-trash' && line()?.status === 'dismissed', JSON.stringify({ ent: ent(), line: line() }));
  world.stripe = [];
  await quiet(() => runBillingReconcile(40));
  ok('L07 #2: once Stripe is pausing the payments, the check asks and leaves it', pauses().length === 0 && world.stripe.some((c) => c.method === 'GET'));
}
{
  // Stripe still refusing at the check: the line stays up, and the check tries again next time
  seed({ subs: { sub_plan: { id: 'sub_plan', object: 'subscription', status: 'active', pause_collection: null, items: { data: [] } } } });
  world.refusePause = true;
  await quiet(() => pausePlanForTrash(CLIENT.client_id, CLIENT.id, STUDIO.id));
  const r = await quiet(() => runBillingReconcile(40));
  ok('L07 #2: Stripe still refusing: counted as an error, and the line stays up', r.errors === 1 && line()?.status === 'active', JSON.stringify(r));
  // restored from the Trash: the payments are meant to run, so the line comes down
  world.refusePause = false;
  const back = await quiet(() => resumePlanFromTrash(CLIENT.client_id));
  ok('L07 #2: restoring the site takes the line down', back.plan === 'resumed' && line()?.status === 'dismissed', JSON.stringify({ back, line: line() }));
}

// ═══ L03 #2 · the lapse clock ═══
const DAY = 86_400_000;
{
  const now = Date.parse('2027-02-01T18:00:00Z');
  const lapsedLong = { client_id: 'c', status: 'lapsed', updated_at: '2027-02-01T17:00:00Z', lapsed_at: new Date(now - 61 * DAY).toISOString() };
  ok('L03 #2: lapsed 61 days ago, stamped an hour ago: nothing more is due, the 60 days are over (was "ended" again)', JSON.stringify(L.lifecycleEventsFor(lapsedLong, new Date(now).toISOString())) === '[]', JSON.stringify(L.lifecycleEventsFor(lapsedLong, new Date(now).toISOString())));
  const lapsed31 = { ...lapsedLong, lapsed_at: new Date(now - 31 * DAY).toISOString() };
  ok('L03 #2: lapsed 31 days ago: the win-back is due (was never)', L.lifecycleEventsFor(lapsed31, new Date(now).toISOString()).includes('win_back'));
  ok('L03 #2: a row read before 0550 (no lapsed_at at all) still counts from updated_at', L.lifecycleEventsFor({ client_id: 'c', status: 'lapsed', updated_at: new Date(now - 31 * DAY).toISOString() }, new Date(now).toISOString()).includes('win_back'));
}
{
  // 70 days of sweeps after a plan's grace runs out on Dec 1; the touch trigger moves updated_at each time
  seed({ plan: { status: 'active', grace_until: '2026-11-30T18:00:00Z', stripe_subscription_id: null, last_published_at: null } });
  let restore = pinClock('2026-12-01T18:00:00Z');
  let downOn = null;
  try {
    for (let d = 0; d <= 70; d++) {
      restore(); restore = pinClock(new Date(Date.parse('2026-12-01T18:00:00Z') + d * DAY).toISOString());
      await quiet(() => L.runLifecycleSweep(50));
      if (!downOn && db.tables.presence_sites.find((s) => s.id === CLIENT.id).status === 'archived') downOn = d;
    }
  } finally { restore(); }
  const kinds = (k) => db.tables.presence_plan_notices.filter((n) => n.client_id === CLIENT.client_id && n.kind === k).length;
  ok('L03 #2: the plan lapsed when its grace ran out, and the day is written down', ent().status === 'lapsed' && String(ent().lapsed_at || '').startsWith('2026-12-01'), JSON.stringify(ent()));
  ok('L03 #2: the hosting comes down on day 60 (was never)', downOn === 60, `came down on day ${downOn}`);
  ok('L03 #2: "Your subscription has ended" goes in December and January only, not every month for good', kinds('account_lapsed') === 2, `${kinds('account_lapsed')} sent`);
  ok('L03 #2: the win-back goes once, and "two weeks left" once (were never sent)', kinds('win_back') === 1 && kinds('winddown_reminder') === 1, `win_back ${kinds('win_back')}, winddown ${kinds('winddown_reminder')}`);
}
{
  // lapsed after the unpaid grace; Stripe still says past due
  seed({
    plan: { status: 'lapsed', lapsed_at: '2026-12-01T18:00:00Z', grace_until: '2026-11-30T18:00:00Z', stripe_subscription_id: 'sub_plan' },
    subs: { sub_plan: { id: 'sub_plan', object: 'subscription', status: 'past_due', pause_collection: null, metadata: { plan: 'presence', term: 'monthly' }, items: { data: [{ current_period_end: 1_798_761_600 }] } } },
  });
  const restore = pinClock('2026-12-01T19:00:00Z');
  try {
    await quiet(() => runBillingReconcile(40));
    ok('L03 #2: Stripe still past due: the plan stays lapsed (was set back to active an hour after it lapsed)', ent().status === 'lapsed' && ent().lapsed_at === '2026-12-01T18:00:00Z', JSON.stringify(ent()));
    ok('L03 #2: …and nobody is welcomed back', !db.tables.presence_plan_notices.some((n) => n.kind === 'welcome_back') && !world.mail.length, JSON.stringify(db.tables.presence_plan_notices));
    // they pay: Stripe says active, with no grace
    world.subs.sub_plan.status = 'active';
    await quiet(() => runBillingReconcile(40));
    ok('L03 #2: once Stripe says paid, the plan is active again and its lapse date is cleared', ent().status === 'active' && ent().lapsed_at === null, JSON.stringify(ent()));
  } finally { restore(); }
}

// ═══ PR 696 review · an old lapse date never outlives its lapse; the Trash line when nothing charges ═══
{
  seed({ plan: { status: 'lapsed', lapsed_at: '2026-09-01T18:00:00Z', stripe_subscription_id: null } });
  const { provisionForSignup } = await import(`${P}/commerce/provision.ts`);
  await quiet(() => provisionForSignup({ clientId: CLIENT.client_id, businessName: 'Juniper Bakery', plan: 'presence', patch: { status: 'active', term: 'monthly', founder: false, trial_ends_at: null, stripe_customer_id: 'cus_r', stripe_subscription_id: 'sub_r', current_period_end: '2027-01-13T00:00:00Z', cancel_at_period_end: false, canceled_at: null, grace_until: null }, skipHosting: true }).catch(() => null));
  ok('review: a resubscribe clears the old lapse date (a later lapse counted from September and could take the hosting down at once)', ent().status === 'active' && ent().lapsed_at === null, JSON.stringify(ent()));
}
{
  seed({ plan: { status: 'active', grace_until: '2026-11-30T18:00:00Z', stripe_subscription_id: null } });
  world.failLapsedRead = true;
  const restore = pinClock('2026-12-01T18:00:00Z');
  try { await quiet(() => L.runLifecycleSweep(50)); } finally { restore(); }
  ok('review: a lapse in a run whose first read failed still writes its date', ent().status === 'lapsed' && String(ent().lapsed_at || '').startsWith('2026-12-01'), JSON.stringify(ent()));
}
{
  seed({ subs: { sub_plan: { id: 'sub_plan', object: 'subscription', status: 'active', pause_collection: null, items: { data: [] } } } });
  world.refusePause = true;
  await quiet(() => pausePlanForTrash(CLIENT.client_id, CLIENT.id, STUDIO.id));
  world.refusePause = false; world.subs.sub_plan.status = 'canceled'; world.stripe = [];
  await quiet(() => runBillingReconcile(40));
  ok('review: a subscription that ended in Stripe takes the Trash line down, with no pause sent', line()?.status === 'dismissed' && pauses().length === 0, JSON.stringify(line()));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MONEY FIXES DEC 13, PART 3 (plans: Trash pause, lapse clock): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
