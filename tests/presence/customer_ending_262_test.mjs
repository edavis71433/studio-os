// ── End our work together (sales list item 262) ──────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_ending_262_test.mjs
// A client leaving was five chores in five places, and nothing checked that the billing had
// stopped. Drives the real handlers (routes/customer_ending.ts and the routes each step reuses:
// recurring invoices, the monthly report, the portal's settings, the hand-over pack, builder item
// 534's Client is leaving) on the in-memory PostgREST, with stand-ins for Stripe and the mail
// service, so every outside call is seen:
//   · the list begins with a last day and sends and cancels nothing; each step is a press;
//   · each press does exactly its step: the retainer stops at the period's end (never at once),
//     the recurring invoice stops, the report and reminders go off, the pack email goes, Sites
//     keeps the website up until the day without its own email, the portal stays open 30 days;
//   · the customer reads Leaving, then Past client once the day has passed and every step is done;
//   · Delete customer waits while the portal is promised open; They're staying calls it off;
//   · another studio's customer is not yours; before 0395 it says it needs a database step.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
Deno.env.set('STRIPE_SECRET', 'rk_test_ending');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
import { todayIn } from '../../supabase/functions/presence/lib/special_dates.ts';
// the suite holds dates, so its clock stands at one moment (builder item 421): Sunday Dec 6 2026,
// 10 am Pacific, moving on from there so the waits inside still pass
const restoreClock = pinClock('2026-12-06T18:00:00Z', { ticking: true });

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const C1 = 'c1c1c1c1-0000-4000-8000-000000000001', WS1 = 'c1c1c1c1-0000-4000-8000-000000000002', D1 = 'c1c1c1c1-0000-4000-8000-000000000003', P1 = 'c1c1c1c1-0000-4000-8000-000000000004';
const REC1 = 'c1c1c1c1-0000-4000-8000-000000000005';
const C2 = 'c2c2c2c2-0000-4000-8000-000000000001', P2 = 'c2c2c2c2-0000-4000-8000-000000000004';
const C3 = 'c3c3c3c3-0000-4000-8000-000000000001', D3 = 'c3c3c3c3-0000-4000-8000-000000000003', P3 = 'c3c3c3c3-0000-4000-8000-000000000004';
const OTHER = '44444444-4444-4444-8444-444444444444', OTHER_CLIENT = '55555555-5555-4555-8555-555555555555';
const users = { 'jwt-owner': { id: UID, email: 'owner@studio.test' } };
const db = installFakePostgrest({
  users, ownSite: { 'jwt-owner': STUDIO },
  unique: {
    presence_customer_endings: [{ cols: ['studio_site_id', 'client_id'], where: (r) => r.stopped_at == null }],
    presence_agency_clients: [['site_id']], presence_service_links: [['project_id']],
  },
});
const outside = { mails: [], stripe: [] };
const PERIOD_END = Math.floor(Date.parse('2027-01-05T00:00:00Z') / 1000);
let stripeDown = false;
let dealUnread = '';   // sales item 410: one read of this deal fails in the middle of the press
let unreadable = '', dropped = false;   // one read whose address holds this is refused, or never answered
const refuseSub = new Set();   // subscriptions Stripe won't change just now (Dec 13 2026 review, L12 #4)
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const ok = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.resend.com') { const body = JSON.parse(String(init.body || '{}')); outside.mails.push({ to: body.to, subject: body.subject }); return ok({ id: 'mail-' + outside.mails.length }); }
  if (u.hostname === 'api.stripe.com') {
    const params = Object.fromEntries(new URLSearchParams(String(init.body || '')));
    const idem = (init.headers && (init.headers['Idempotency-Key'] || init.headers.get?.('Idempotency-Key'))) || '';
    outside.stripe.push({ method, path: u.pathname, params, idem });
    if (stripeDown) return ok({ error: { type: 'api_error', code: 'boom', message: 'Stripe is having a moment' } }, 500);
    if (u.pathname.startsWith('/v1/subscriptions/') && refuseSub.has(u.pathname.split('/').pop())) return ok({ error: { type: 'api_error', code: 'busy', message: 'Stripe is busy with this subscription' } }, 500);
    if (u.pathname.startsWith('/v1/subscriptions/')) { const id = u.pathname.split('/').pop(); return ok({ id, object: 'subscription', status: method === 'DELETE' ? 'canceled' : 'active', cancel_at_period_end: params.cancel_at_period_end === 'true', cancel_at: params.cancel_at_period_end === 'true' ? PERIOD_END : null, current_period_end: PERIOD_END }); }
    if (u.pathname.startsWith('/v1/payment_links/')) return ok({ id: u.pathname.split('/').pop(), active: false });
    return ok({});
  }
  if (unreadable && method === 'GET' && decodeURIComponent(u.pathname + u.search).includes(unreadable)) { if (dropped) throw new DOMException('Signal timed out.', 'TimeoutError'); return ok({ message: 'boom' }, 503); }
  if (dealUnread && method === 'GET' && u.pathname.endsWith('/presence_deals') && u.searchParams.get('id') === `eq.${dealUnread}`) return ok({ message: 'boom' }, 500);
  return inner(url, init);
};
const C = await import('../../supabase/functions/presence/routes/customers.ts');
const E = await import('../../supabase/functions/presence/routes/customer_ending.ts');
const { handleStudioCustomers } = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const { memberWriteNeeds } = await import('../../supabase/functions/presence/lib/site_roles.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const cors = {};
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const TODAY = day(0), LAST = day(20);
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const route = (method, path, b) => C.handleCustomerRoute(req(method, path, b), path.split('?')[0], method, site, owner, cors).then((r) => r ? res(r) : { status: 0, body: null });
const T = () => db.tables;
const stepOf = (r, k) => (r.body?.data?.steps || []).find((s) => s.key === k);
const report = (siteId) => { const row = (T().presence_sales_templates || []).find((t) => t.site_id === siteId && t.name === '__monthly_report__' && !t.deleted_at); try { return row ? JSON.parse(row.body) : null; } catch { return null; } };
const portalSettings = () => { const row = (T().presence_sales_templates || []).find((t) => t.site_id === STUDIO && t.name === '__portal_settings__' && !t.deleted_at); try { return row ? JSON.parse(row.body) : {}; } catch { return {}; } };
const reserved = (siteId, name, value) => ({ id: crypto.randomUUID(), site_id: siteId, kind: 'proposal', name, body: JSON.stringify(value), deleted_at: null, updated_at: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z' });
const ROSA = '99999999-9999-4999-8999-999999999991';
const base = () => ({
  presence_sites: [
    { id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' },
    { id: WS1, client_id: C1, edition: 'presence', status: 'live', custom_domain: 'oakbakery.example', last_published_at: '2026-11-01T00:00:00Z', netlify_site_id: 'nf-1' },
    { id: OTHER, client_id: OTHER_CLIENT, edition: 'presence', status: 'live' },
  ],
  clients: [
    { id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test' },
    { id: C1, name: 'Oak Street Bakery', email: 'rosa@oak.example' },
    { id: C2, name: 'Lone Tutor' },
    { id: C3, name: 'Pine Florist', email: 'pine@florist.example' },
    { id: OTHER_CLIENT, name: 'Someone Else' },
  ],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: [{ site_id: WS1, agency_id: AG, status: 'active', tags: [], owner_email: 'rosa@oak.example', assigned: [], notes: '', onboarded_at: '2026-11-01T00:00:00Z', leaving_until: null, leaving_told: null }],
  presence_service_links: [
    { id: crypto.randomUUID(), agency_site_id: STUDIO, project_id: P1, customer_client_id: C1, customer_site_id: WS1, status: 'active', created_at: '2026-11-01T00:00:00Z' },
    { id: crypto.randomUUID(), agency_site_id: STUDIO, project_id: P2, customer_client_id: C2, customer_site_id: null, status: 'active', created_at: '2026-11-02T00:00:00Z' },
    { id: crypto.randomUUID(), agency_site_id: STUDIO, project_id: P3, customer_client_id: C3, customer_site_id: null, status: 'active', created_at: '2026-11-03T00:00:00Z' },
  ],
  presence_projects: [{ id: P1, site_id: STUDIO, name: 'Oak Street Bakery', status: 'active', client_id: C1 }, { id: P2, site_id: STUDIO, name: 'Lone Tutor', status: 'active', client_id: C2 }, { id: P3, site_id: STUDIO, name: 'Pine Florist', status: 'active', client_id: C3 }],
  presence_deals: [
    { id: D1, site_id: STUDIO, title: 'Oak care plan', stage: 'won', contact_id: ROSA, converted_client_id: C1, converted_site_id: WS1, deleted_at: null, updated_at: '2026-11-20T00:00:00Z',
      retainer: { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_oak', stripe_customer_id: 'cus_oak', stripe_payment_link_id: 'plink_oak', current_period_end: '2027-01-05T00:00:00.000Z', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', canceled_at: null, change: { amount_cents: 35000, starts_on: '2027-02-01' } } },
    { id: D3, site_id: STUDIO, title: 'Pine retainer', stage: 'won', converted_client_id: C3, converted_site_id: null, deleted_at: null, updated_at: '2026-11-20T00:00:00Z',
      retainer: { status: 'pending', amount_cents: 9900, interval: 'month', stripe_subscription_id: null, stripe_payment_link_id: 'plink_pine', checkout_url: 'https://buy.stripe.test/pine', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', canceled_at: null } },
  ],
  presence_invoices: [
    { id: crypto.randomUUID(), site_id: STUDIO, deal_id: D1, customer_client_id: C1, number: 41, title: 'November care', amount_cents: 30000, status: 'open', first_sent_at: '2026-11-25T00:00:00Z', stripe_url: 'https://pay.test/41', deleted_at: null, created_at: '2026-11-25T00:00:00Z' },
    { id: crypto.randomUUID(), site_id: STUDIO, deal_id: D1, customer_client_id: C1, number: 42, title: 'Website — final', amount_cents: 120000, status: 'open', first_sent_at: null, stripe_url: null, link_gen: 0, deleted_at: null, created_at: '2026-12-01T00:00:00Z' },
  ],
  presence_recurring_invoices: [{ id: REC1, site_id: STUDIO, deal_id: D1, title: 'Hosting', amount_cents: 2500, currency: 'usd', every: 'month', anchor_day: 1, next_on: day(25), due_days: 14, times: null, sent_count: 3, status: 'active', paused_reason: '', created_by: 'owner@studio.test', deleted_at: null }],
  presence_sales_templates: [reserved(WS1, '__monthly_report__', { enabled: true })],
  presence_customer_endings: [], presence_change_events: [], presence_deal_events: [], presence_plan_notices: [], presence_settings: [{ site_id: STUDIO, invoice_reminders: true }],
  presence_contacts: [{ id: ROSA, site_id: STUDIO, client_id: C1, name: 'Rosa Oak', email: 'rosa@oak.example', deleted_at: null }],   // whom the open invoice's reminders go to
  contacts: [],
});
db.reset(base());

// ═══ 1. Before anything: a customer, and nothing ending ═══
{
  const r = await route('GET', `/sales/customers/${C1}/ending`);
  ok('nothing begun: the list is empty and they read as a customer', r.status === 200 && r.body?.data?.ending === null && r.body?.data?.status?.key === 'customer', JSON.stringify(r.body));
  const early = await route('POST', `/sales/customers/${C1}/ending/portal`, {});
  ok('a step before the day is picked is refused', early.status === 409 && early.body?.error === 'not_started');
}

// ═══ 2. Begin: pick the last day; nothing is sent or cancelled ═══
let r0;
{
  const past = await route('POST', `/sales/customers/${C1}/ending`, { last_day: day(-1), today: TODAY });
  ok('a day already gone is refused in plain words', past.status === 422 && past.body?.message === 'Pick a day from today on.');
  const far = await route('POST', `/sales/customers/${C1}/ending`, { last_day: day(400), today: TODAY });
  ok('a day more than a year out is refused', far.status === 422 && /within a year/.test(far.body?.message || ''));
  const junk = await route('POST', `/sales/customers/${C1}/ending`, { last_day: '2026-02-31', today: TODAY });
  ok('a day that isn’t one is refused', junk.status === 422 && junk.body?.message === 'Pick their last day.');
  const mails = outside.mails.length, calls = outside.stripe.length;
  r0 = await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST, today: TODAY });
  ok('begin: the list, with their last day, and they read Leaving', r0.status === 201 && r0.body?.data?.ending?.last_day === LAST && r0.body?.data?.status?.key === 'leaving' && /^Leaving /.test(r0.body?.data?.status?.words || ''), JSON.stringify(r0.body?.data?.status));
  ok('begin: seven steps, in order, none done yet', JSON.stringify((r0.body?.data?.steps || []).map((s) => s.key)) === JSON.stringify(['invoice', 'retainer', 'recurring', 'report', 'pack', 'site', 'portal']) && r0.body?.data?.left === 7, JSON.stringify((r0.body?.data?.steps || []).map((s) => [s.key, s.done])));
  ok('begin: nothing was sent and nothing was cancelled', outside.mails.length === mails && outside.stripe.length === calls && T().presence_recurring_invoices[0].status === 'active' && T().presence_deals[0].retainer.status === 'active' && !T().presence_agency_clients[0].leaving_until);
  ok('begin: the studio’s history says so', T().presence_change_events.some((e) => e.site_id === STUDIO && /Began ending our work with Oak Street Bakery/.test(e.summary || '')));
  const twice = await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST, today: TODAY });
  ok('begin twice: the same list, not a second one', twice.status === 200 && T().presence_customer_endings.filter((x) => x.client_id === C1 && !x.stopped_at).length === 1);
  const inv = stepOf(r0, 'invoice');
  ok('final invoice: a draft nobody sent is named, with Open the draft and Nothing more to bill; what is still owed is said', !inv.done && /#0042 · Website — final is a draft/.test(inv.words) && /still waiting to be paid, \$300/.test(inv.words) && inv.buttons.some((b) => b.label === 'Open the draft' && b.href === `/crm.html?deal=${D1}&tab=billing`) && inv.buttons.some((b) => b.how === 'nothing'), JSON.stringify(inv));
  const ret = stepOf(r0, 'retainer');
  ok('retainer: still running, with Cancel at the period’s end and what it means', !ret.done && /Oak care plan, \$300 a month/.test(ret.words) && /^end:[0-9a-f-]{36}$/.test(ret.buttons[0]?.how || '') && ret.buttons[0]?.label === 'Cancel at the period’s end' && /nothing more is charged, and nothing is refunded/.test(ret.buttons[0]?.confirm || ''), JSON.stringify(ret));
  ok('recurring: Hosting still runs, with Stop it', !stepOf(r0, 'recurring').done && /Hosting/.test(stepOf(r0, 'recurring').words) && stepOf(r0, 'recurring').buttons[0]?.label === 'Stop it');
  ok('report and reminders: both on, with Turn both off', !stepOf(r0, 'report').done && /monthly report is on, and reminders about what waits for them are on/.test(stepOf(r0, 'report').words), JSON.stringify(stepOf(r0, 'report')));
  ok('pack: not sent, with Email them the pack and I handed it over myself', !stepOf(r0, 'pack').done && stepOf(r0, 'pack').buttons.map((b) => b.how).join() === 'email,by_hand');
  ok('website: Sites doesn’t know their last day yet, with Keep it up until the day', !stepOf(r0, 'site').done && /^Keep it up until /.test(stepOf(r0, 'site').buttons[0]?.label || ''));
  ok('portal: Keep it open until 30 days past the day', !stepOf(r0, 'portal').done && stepOf(r0, 'portal').buttons[0]?.label === `Keep it open until ${new Date(Date.parse(E.addDays(LAST, 30) + 'T12:00:00Z')).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`);
}

// sales item 393: a payment on its way isn't waiting to be paid
{
  const inv = (o) => ({ id: crypto.randomUUID(), title: 'Care', status: 'open', amount_cents: 6000, first_sent_at: '2026-11-25T00:00:00Z', processing_since: null, ...o });
  const words = (invoices) => E.endingSteps({ id: 'x', last_day: LAST, started_at: new Date().toISOString(), steps: { invoice: { at: 'x', how: 'nothing' } } }, { invoices, bill_deal: null, retainers: [], recurring: [], workspace: null, on_list: null, report_on: null, reminders_on: null, pack: null })[0].words;
  const way = inv({ processing_since: '2026-12-01T00:00:00Z' });
  ok('393: a payment on its way is said as that, and isn’t in what still waits', /1 invoice is still waiting to be paid, \$975\./.test(words([way, inv({ amount_cents: 97500 })])) && /A payment of \$60 is on its way\./.test(words([way, inv({ amount_cents: 97500 })])), words([way, inv({ amount_cents: 97500 })]));
  ok('393: with only that one, nothing is waiting', !/waiting to be paid/.test(words([way])) && /on its way/.test(words([way])), words([way]));
}

// ═══ 3. Each step, pressed ═══
{
  const a = await route('POST', `/sales/customers/${C1}/ending/invoice`, { how: 'nothing' });
  ok('invoice: Nothing more to bill ticks it; the open invoice keeps its reminders', a.status === 200 && stepOf(a, 'invoice').done && /nothing more to bill/.test(stepOf(a, 'invoice').words) && /Reminders go to them on their own/.test(stepOf(a, 'invoice').words), JSON.stringify(stepOf(a, 'invoice')));

  const before = outside.stripe.length;
  const b = await route('POST', `/sales/customers/${C1}/ending/retainer`, { today: TODAY });
  const calls = outside.stripe.slice(before);
  const deal = T().presence_deals.find((d) => d.id === D1);
  ok('retainer: Stripe is asked to stop it at the period’s end, once, with a key that makes a second press the same', b.status === 200 && calls.length === 1 && calls[0].method === 'POST' && calls[0].path === '/v1/subscriptions/sub_oak' && calls[0].params.cancel_at_period_end === 'true' && calls[0].idem === `end-sub_oak-${TODAY}`, JSON.stringify(calls));
  ok('retainer: never cancelled at once (no DELETE), so the period already paid for runs out', !calls.some((c) => c.method === 'DELETE'));
  ok('retainer: the deal keeps when it ends; it is still active until then, and its planned price rise is dropped', deal.retainer.status === 'active' && deal.retainer.ends_at === '2027-01-05T00:00:00.000Z' && deal.retainer.change === null && deal.retainer.ending_by === 'owner@studio.test', JSON.stringify(deal.retainer));
  // midnight in London on the 5th is 4 PM on the 4th for a studio in Burbank (builder item 735)
  ok('retainer: the step is done and says when it ends', stepOf(b, 'retainer').done && /ends Jan 4, then nothing more is charged/.test(stepOf(b, 'retainer').words), JSON.stringify(stepOf(b, 'retainer')));
  ok('retainer: the deal’s history says so', T().presence_deal_events.some((e) => e.deal_id === D1 && /Retainer set to end/.test(JSON.stringify(e.detail || {}))), JSON.stringify(T().presence_deal_events.slice(-2)));

  const c = await route('POST', `/sales/customers/${C1}/ending/recurring`, {});
  ok('recurring: the schedule stops through its own Stop, and the step is done', c.status === 200 && T().presence_recurring_invoices[0].status === 'stopped' && T().presence_recurring_invoices[0].next_on === null && stepOf(c, 'recurring').done && /Stopped/.test(stepOf(c, 'recurring').words), JSON.stringify(stepOf(c, 'recurring')));

  const d = await route('POST', `/sales/customers/${C1}/ending/report`, {});
  ok('report: their monthly report is off, through the report’s own switch', d.status === 200 && report(WS1)?.enabled === false, JSON.stringify(report(WS1)));
  ok('report: the reminders about what waits for them are off, the portal’s own switch', (portalSettings().reminders_off || []).includes(WS1), JSON.stringify(portalSettings()));
  ok('report: the step is done', stepOf(d, 'report').done);

  const mails = outside.mails.length;
  const e = await route('POST', `/sales/customers/${C1}/ending/pack`, { how: 'email' });
  ok('pack: the hand-over pack email goes to them, the record’s own email', e.status === 200 && outside.mails.length === mails + 1 && outside.mails[mails].to.includes('rosa@oak.example') && /hand-over pack/i.test(outside.mails[mails].subject), JSON.stringify(e.body));
  ok('pack: the step is done and says when', stepOf(e, 'pack').done && /^Emailed /.test(stepOf(e, 'pack').words));

  const mails2 = outside.mails.length;
  const f = await route('POST', `/sales/customers/${C1}/ending/site`, {});
  ok('website: Sites keeps it up until their last day (builder item 534), and no second email goes', f.status === 200 && String(T().presence_agency_clients[0].leaving_until) === LAST && outside.mails.length === mails2, JSON.stringify(f.body));
  ok('website: the step is done', stepOf(f, 'site').done && /stays up until/.test(stepOf(f, 'site').words));

  const g = await route('POST', `/sales/customers/${C1}/ending/portal`, {});
  const row = T().presence_customer_endings.find((x) => x.client_id === C1 && !x.stopped_at);
  ok('portal: open until 30 days past the day, and the step is done', g.status === 200 && row.portal_until === E.addDays(LAST, 30) && stepOf(g, 'portal').done, JSON.stringify(row));
  ok('every step done: none left, and the row says so for Customers', g.body?.data?.left === 0 && !!row.done_at, JSON.stringify((g.body?.data?.steps || []).filter((s) => !s.done)));
  ok('…but until the day has passed they read Leaving, not Past client', g.body?.data?.status?.key === 'leaving');
  const later = await route('GET', `/sales/customers/${C1}/ending?today=${E.addDays(LAST, 1)}`);
  ok('a page’s day far from the real one is not believed (item 65’s rule): still Leaving', later.status === 200 && later.body?.data?.status?.key === 'leaving' && later.body?.data?.today === TODAY, JSON.stringify(later.body?.data?.status));
}

// ═══ 4. What the customer reads elsewhere ═══
{
  const row = T().presence_customer_endings.find((x) => x.client_id === C1 && !x.stopped_at);
  const list1 = await res(await handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, cors));
  const me = (list1.body?.data || []).find((c) => c.client_id === C1);
  ok('Customers: before the day, they read Leaving', me?.ending?.key === 'leaving' && /^Leaving /.test(me?.ending?.words || ''), JSON.stringify(me));
  row.last_day = day(-2);   // the day has passed (written straight in: the route refuses a past day)
  const list2 = await res(await handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, cors));
  ok('Customers: after the day, with every step done, Past client', (list2.body?.data || []).find((c) => c.client_id === C1)?.ending?.words === 'Past client');
  row.done_at = null;
  const list3 = await res(await handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, cors));
  // builder item 909: one way to say it everywhere, "Ended Dec 4"; the next step names what is left
  ok('Customers: after the day with steps left, Ended and the day', (list3.body?.data || []).find((c) => c.client_id === C1)?.ending?.words === `Ended Dec ${Number(day(-2).slice(8))}`, JSON.stringify((list3.body?.data || []).find((c) => c.client_id === C1)?.ending));
  ok('Customers: someone not ending reads nothing new', !(list3.body?.data || []).find((c) => c.client_id === C2)?.ending);
  row.last_day = LAST; row.done_at = '2026-12-06T00:00:00Z';
}

// ═══ 5. Delete customer waits while their portal is promised open ═══
{
  const del = await route('POST', `/sales/customers/${C1}/delete`, { site: 'keep' });
  ok('delete: refused while their portal stays open for the pack, in plain words', del.status === 409 && del.body?.error === 'portal_open' && /stays open for their hand-over pack until/.test(del.body?.message || '') && T().presence_service_links.find((l) => l.customer_client_id === C1).status === 'active', JSON.stringify(del.body));
}

// ═══ 6. Move the day; then They're staying ═══
{
  const moved = await route('POST', `/sales/customers/${C1}/ending`, { last_day: day(60), today: TODAY });
  ok('move the day: the list keeps its steps; the website and portal ask again for the new day', moved.status === 200 && moved.body?.data?.ending?.last_day === day(60) && !stepOf(moved, 'site').done && !stepOf(moved, 'portal').done && stepOf(moved, 'retainer').done && stepOf(moved, 'recurring').done, JSON.stringify((moved.body?.data?.steps || []).map((s) => [s.key, s.done])));
  ok('move the day: the portal date short of 30 days is cleared, so Delete no longer waits on it', T().presence_customer_endings.find((x) => x.client_id === C1 && !x.stopped_at).portal_until === null);
  // Sites still has the old day: They're staying clears it only when it is the list's own day
  await route('POST', `/sales/customers/${C1}/ending/site`, {});
  ok('…and pressing again moves Sites’ last day too', String(T().presence_agency_clients[0].leaving_until) === day(60));
  const stay = await route('DELETE', `/sales/customers/${C1}/ending`);
  ok('They’re staying: the list is called off, and they read as a customer', stay.status === 200 && stay.body?.data?.stopped === true && stay.body?.data?.status?.key === 'customer' && !!T().presence_customer_endings.find((x) => x.client_id === C1).stopped_at);
  ok('They’re staying: Sites no longer has a last day for their website', T().presence_agency_clients[0].leaving_until === null, JSON.stringify(T().presence_agency_clients[0]));
  ok('They’re staying: it says the retainer still ends and stopped invoices stay stopped (nothing starts again by itself)', (stay.body?.data?.notes || []).some((n) => /retainer set to end still ends/.test(n)) && (stay.body?.data?.notes || []).some((n) => /stay stopped/.test(n)) && T().presence_deals[0].retainer.ends_at && T().presence_recurring_invoices[0].status === 'stopped', JSON.stringify(stay.body));
  const after = await route('GET', `/sales/customers/${C1}/ending`);
  ok('…the list is gone; a new one can begin', after.body?.data?.ending === null);
  const again = await route('DELETE', `/sales/customers/${C1}/ending`);
  ok('They’re staying twice: nothing more to call off', again.status === 200 && again.body?.data?.already === true);
}

// ═══ 7. A customer with nothing here: most steps have nothing to do ═══
{
  const r = await route('POST', `/sales/customers/${C2}/ending`, { last_day: LAST, today: TODAY });
  const none = (r.body?.data?.steps || []).filter((s) => s.none).map((s) => s.key);
  ok('nothing here: no retainer, no recurring invoice, no website or portal, so those are done already', r.status === 201 && JSON.stringify(none) === JSON.stringify(['retainer', 'recurring', 'report', 'pack', 'site', 'portal']), JSON.stringify((r.body?.data?.steps || []).map((s) => [s.key, s.done, s.none])));
  const inv = stepOf(r, 'invoice');
  ok('nothing here: the invoice step says there’s no deal to bill on, and offers only Nothing more to bill', !inv.done && /no deal to bill on/.test(inv.words) && inv.buttons.length === 1 && inv.buttons[0].how === 'nothing');
  const done = await route('POST', `/sales/customers/${C2}/ending/invoice`, { how: 'nothing' });
  ok('…one press and the list is done', done.body?.data?.left === 0);
  const pack = await route('POST', `/sales/customers/${C2}/ending/pack`, { how: 'email' });
  ok('a step with nothing to do changes nothing and says so', pack.status === 200 && /no website or portal/i.test(pack.body?.data?.said || ''), JSON.stringify(pack.body));
}

// ═══ 8. A retainer they never approved: its link is switched off ═══
{
  const r = await route('POST', `/sales/customers/${C3}/ending`, { last_day: LAST, today: TODAY });
  ok('never approved: the button switches the approval link off', stepOf(r, 'retainer').buttons[0]?.label === 'Switch the approval link off' && /waiting for their approval/.test(stepOf(r, 'retainer').words));
  stripeDown = true;
  const down = await route('POST', `/sales/customers/${C3}/ending/retainer`, {});
  stripeDown = false;
  ok('Stripe down: refused in plain words, and nothing changed', down.status === 502 && /still live/.test(down.body?.message || '') && T().presence_deals.find((d) => d.id === D3).retainer.status === 'pending', JSON.stringify(down.body));
  const before = outside.stripe.length;
  const off = await route('POST', `/sales/customers/${C3}/ending/retainer`, {});
  ok('never approved: the link is switched off at Stripe and the retainer reads cancelled', off.status === 200 && outside.stripe.slice(before).some((c) => c.path === '/v1/payment_links/plink_pine' && c.params.active === 'false') && T().presence_deals.find((d) => d.id === D3).retainer.status === 'canceled' && stepOf(off, 'retainer').done, JSON.stringify(off.body));
  const step2 = await route('POST', `/sales/customers/${C3}/ending/retainer`, {});
  ok('pressed again: nothing left to cancel, and Stripe isn’t asked', step2.status === 200 && /No retainer is still running/.test(step2.body?.data?.said || ''));
}

// ═══ 9. Not yours ═══
{
  for (const [m, p, b] of [['GET', `/sales/customers/${OTHER_CLIENT}/ending`], ['POST', `/sales/customers/${OTHER_CLIENT}/ending`, { last_day: LAST }], ['DELETE', `/sales/customers/${OTHER_CLIENT}/ending`], ['POST', `/sales/customers/${OTHER_CLIENT}/ending/retainer`, {}], ['POST', `/sales/customers/${OTHER_CLIENT}/ending/portal`, {}]]) {
    const r = await route(m, p, b);
    ok(`another studio’s customer: ${m} ${p.split('/').slice(-2).join('/')} is not yours (404)`, r.status === 404);
  }
  ok('…and nothing was written for them', !T().presence_customer_endings.some((x) => x.client_id === OTHER_CLIENT));
}

// ═══ 10. Before 0395 ═══
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => String(url).includes('/rest/v1/presence_customer_endings')
    ? new Response(JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.presence_customer_endings' in the schema cache" }), { status: 404, headers: { 'Content-Type': 'application/json' } })
    : realFetch(url, init);
  const r = await route('GET', `/sales/customers/${C1}/ending`);
  const del = await route('POST', `/sales/customers/${C2}/delete`, {});
  globalThis.fetch = realFetch;
  ok('before 0395: the list says it needs one database step', r.status === 503 && /one database step/.test(r.body?.message || ''));
  ok('before 0395: Delete customer works as it did', del.status === 200 && del.body?.data?.deleted === true, JSON.stringify(del.body));
}

// ═══ 11. Who may ═══
{
  const id = C1;
  ok('gate: their last day and They’re staying are everyday edits', memberWriteNeeds(`/sales/customers/${id}/ending`, 'POST') === 'edit' && memberWriteNeeds(`/sales/customers/${id}/ending`, 'DELETE') === 'edit');
  ok('gate: nothing more to bill, the pack, the website’s day and the portal are everyday edits', ['invoice', 'pack', 'site', 'portal'].every((s) => memberWriteNeeds(`/sales/customers/${id}/ending/${s}`, 'POST') === 'edit'));
  ok('gate: ending a retainer or recurring invoices needs delete, like Cancel retainer and Stop', ['retainer', 'recurring'].every((s) => memberWriteNeeds(`/sales/customers/${id}/ending/${s}`, 'POST') === 'delete'));
  ok('gate: the report and reminders are a setting', memberWriteNeeds(`/sales/customers/${id}/ending/report`, 'POST') === 'configure');
}

// ═══ 12. Pure rules ═══
{
  ok('pure: a last day from today, within a year', E.lastDayProblem(TODAY, TODAY) === null && E.lastDayProblem(day(365), TODAY) === null && E.lastDayProblem(day(366), TODAY) !== null && E.lastDayProblem('', TODAY) === 'Pick their last day.');
  const row = { id: 'x', last_day: '2026-12-31', started_at: '2026-12-06T00:00:00Z', steps: {}, done_at: null };
  ok('pure: Leaving until the day, on the day too', E.endingStatus(row, 3, '2026-12-31').key === 'leaving' && E.endingStatus(row, 3, '2026-12-31').words === 'Leaving Dec 31');
  ok('pure: after the day with steps left, Ended and the day, however many are left', E.endingStatus(row, 2, '2027-01-01').words === 'Ended Dec 31' && E.endingStatus(row, null, '2027-01-01').words === 'Ended Dec 31' && E.endingStatus(row, 0, '2027-01-01').words === 'Past client');
  ok('pure: after the day with every step done, Past client; the row alone reads its done_at', E.endingStatus(row, 0, '2027-01-01').words === 'Past client' && E.endingStatus({ ...row, done_at: '2027-01-01T00:00:00Z' }, null, '2027-01-02').key === 'past' && E.endingStatus(row, null, '2027-01-02').key === 'ended');
  ok('pure: no list, a customer', E.endingStatus(null, null, '2027-01-01').key === 'customer');
  const facts = { invoices: [], bill_deal: null, retainers: [], recurring: [], workspace: { id: 'w', hosted: false }, on_list: { status: 'active', leaving_until: null }, report_on: false, reminders_on: false, pack: { sent_at: null, can_email: false } };
  const v = E.endingSteps(row, facts);
  ok('pure: a website on another host has nothing to keep up; with no email the pack is handed over another way', v.find((s) => s.key === 'site').none && v.find((s) => s.key === 'pack').buttons.map((b) => b.how).join() === 'by_hand' && /no email on their record/.test(v.find((s) => s.key === 'pack').words));
  const byEmail = (hosted) => E.endingSteps(row, { ...facts, workspace: { id: 'w', hosted }, pack: { sent_at: null, can_email: true } }).find((s) => s.key === 'pack').words;
  ok('pure: the pack is drawn from their live website only when it is one of ours', byEmail(true) === 'Not sent yet. It’s drawn from their live website, with their files, domain, customers and invoices.' && byEmail(false) === 'Not sent yet. It has their files, domain, customers and invoices.', byEmail(false));
  ok('pure: report and reminders already off is done', v.find((s) => s.key === 'report').done);
  const trashed = E.endingSteps(row, { ...facts, workspace: { id: 'w', hosted: true }, on_list: { status: 'trashed', leaving_until: null } });
  ok('pure: a website already in the Trash has nothing to keep up', trashed.find((s) => s.key === 'site').none && /already in the Trash/.test(trashed.find((s) => s.key === 'site').words));
  ok('pure: a pack sent before the list began doesn’t count', !E.endingSteps(row, { ...facts, pack: { sent_at: '2026-11-01T00:00:00Z', can_email: true } }).find((s) => s.key === 'pack').done);
  ok('pure: an invoice sent since the list began ticks the final invoice', E.endingSteps(row, { ...facts, bill_deal: 'd', invoices: [{ id: 'i', number: 7, title: 'Final', amount_cents: 100, status: 'open', first_sent_at: '2026-12-07T09:00:00Z' }] }).find((s) => s.key === 'invoice').done);
  ok('pure: the portal counts 30 days from the last day', E.addDays('2026-12-31', 30) === '2027-01-30');
  // a retainer set to end never renews, so nobody is told it will, and the portal names its end, not a next charge
  const { retainerNoteDue } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
  const { retainerPortalView } = await import('../../supabase/functions/presence/commerce/retainers.ts');
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
  ok('a yearly retainer set to end gets no "renews next week" note; one running still does', retainerNoteDue({ status: 'active', interval: 'year', current_period_end: soon, ends_at: soon }, Date.now()) === false && retainerNoteDue({ status: 'active', interval: 'year', current_period_end: soon }, Date.now()) === true);
  const view = retainerPortalView({ id: 'd', title: 'Care', retainer: { status: 'active', amount_cents: 30000, interval: 'month', current_period_end: soon, ends_at: soon } }, []);
  ok('the portal’s retainer card: no next charge, and when it ends', view.next_charge === null && view.ends_at === soon && retainerPortalView({ id: 'd', title: 'Care', retainer: { status: 'active', amount_cents: 30000, interval: 'month', current_period_end: soon } }, []).next_charge === soon);
}

// ═══ 10b. Sales item 410: one read of the deal fails in the middle of the press ═══
// It said "No retainer is still running", though the monthly charge went on.
{
  db.reset(base()); outside.stripe.length = 0;
  await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST });
  const ret = () => T().presence_deals.find((d) => d.id === D1).retainer;
  dealUnread = D1;
  const r = await route('POST', `/sales/customers/${C1}/ending/retainer`, { today: TODAY });
  dealUnread = '';
  ok('410: a deal that couldn’t be read is not "No retainer is still running": it names the plan and says try again', r.status === 502 && /couldn’t read Oak care plan/.test(r.body?.message || '') && /hasn’t been cancelled\. Try again/.test(r.body?.message || '') && !/No retainer/.test(JSON.stringify(r.body)), JSON.stringify(r.body).slice(0, 300));
  ok('410: …nothing was asked of Stripe, and the plan is as it was', outside.stripe.length === 0 && ret().status === 'active' && !ret().ends_at);
  const list = await route('GET', `/sales/customers/${C1}/ending`);
  ok('410: …the step isn’t ticked', !stepOf(list, 'retainer').done);
  const again = await route('POST', `/sales/customers/${C1}/ending/retainer`, { today: TODAY });
  ok('410: pressed again once it can be read: the plan is set to end', again.status === 200 && /Done for Oak care plan/.test(again.body?.data?.said || '') && !!ret().ends_at, JSON.stringify(again.body).slice(0, 300));
  // two plans, the second unread: the first is done and said so
  db.reset(base()); outside.stripe.length = 0;
  const D9 = 'c1c1c1c1-0000-4000-8000-000000000009';
  T().presence_deals.push({ ...structuredClone(T().presence_deals.find((d) => d.id === D1)), id: D9, title: 'Oak second plan', converted_client_id: C1, updated_at: '2026-10-01T00:00:00Z' });
  T().presence_deals.at(-1).retainer.stripe_subscription_id = 'sub_oak_2nd';
  await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST });
  dealUnread = D9;
  const two = await route('POST', `/sales/customers/${C1}/ending/retainer`, { today: TODAY });
  dealUnread = '';
  ok('410: two plans, the second unread: it says which went through and which didn’t, and isn’t ticked', two.status === 502 && /couldn’t read Oak second plan/.test(two.body?.message || '') && /Oak care plan went through/.test(two.body?.message || '') && !!ret().ends_at && !stepOf(await route('GET', `/sales/customers/${C1}/ending`), 'retainer').done, JSON.stringify(two.body).slice(0, 300));
}

// ═══ 11. A retainer approved twice: a second approval Stripe won't stop stays on the deal (Dec 13 2026 review, L12 #4) ═══
{
  db.reset(base());
  const ret = () => T().presence_deals.find((d) => d.id === D1).retainer;
  T().presence_deals.find((d) => d.id === D1).retainer = { ...ret(), extra_subscription_ids: ['sub_oak_twice'] };
  await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST, today: TODAY });
  refuseSub.add('sub_oak_twice');
  const r = await route('POST', `/sales/customers/${C1}/ending/retainer`, { today: TODAY });
  ok('L12 #4: Stripe won’t stop the second approval: the answer says it is still charging (was "Done", nothing more is charged)', r.status === 502 && /second approval of Oak care plan just now, so it is still charging/.test(r.body?.message || ''), JSON.stringify(r.body));
  ok('L12 #4: …the deal keeps that subscription, so it can still be stopped (was emptied), and the first one still ends Jan 5', (ret().extra_subscription_ids || []).includes('sub_oak_twice') && ret().ends_at === '2027-01-05T00:00:00.000Z', JSON.stringify(ret()));
  const list = await route('GET', `/sales/customers/${C1}/ending`);
  ok('L12 #4: …and the list doesn’t tick the retainer: a second approval of it is still charging', !stepOf(list, 'retainer').done && /a second approval of it still charging/.test(stepOf(list, 'retainer').words), JSON.stringify(stepOf(list, 'retainer')));
  refuseSub.delete('sub_oak_twice');
  const before = outside.stripe.length;
  const again = await route('POST', `/sales/customers/${C1}/ending/retainer`, { today: TODAY });
  const calls = outside.stripe.slice(before);
  ok('L12 #4: pressed again, only the second approval is stopped at Stripe (the first already ends at the period’s end)', again.status === 200 && calls.length === 1 && calls[0].method === 'DELETE' && calls[0].path === '/v1/subscriptions/sub_oak_twice', JSON.stringify({ calls, body: again.body }));
  ok('L12 #4: …nothing is left charging, and now the step is done', (ret().extra_subscription_ids || []).length === 0 && stepOf(again, 'retainer').done && ret().ends_at === '2027-01-05T00:00:00.000Z', JSON.stringify(ret()));
  // PR 696 review: a retainer never approved whose own subscription Stripe won't stop is said plainly and kept
  const pine = () => T().presence_deals.find((d) => d.id === D3).retainer;
  T().presence_deals.find((d) => d.id === D3).retainer = { ...pine(), stripe_subscription_id: 'sub_pine' };
  await route('POST', `/sales/customers/${C3}/ending`, { last_day: LAST, today: TODAY });
  refuseSub.add('sub_pine');
  const p = await route('POST', `/sales/customers/${C3}/ending/retainer`, {});
  refuseSub.delete('sub_pine');
  ok('review: its own subscription refused reads "may still charge", not "a second approval", and it stays on record, not cancelled', p.status === 502 && /didn’t stop the subscription of Pine retainer just now, so it may still charge/.test(p.body?.message || '') && !/second approval/.test(p.body?.message || '') && pine().stripe_subscription_id === 'sub_pine' && pine().status !== 'canceled', JSON.stringify({ body: p.body, ret: pine() }));
}

// ═══ Builder item 909: a customer whose last day has passed is no longer treated as one ═══
{
  db.reset(base());
  const read = async (id = C1) => (await route('GET', `/sales/customers/${id}`)).body?.data?.next_job;
  const was = await read();
  ok('909: before anything, their next step is the usual one', !!was && !/^leaving:|:leaving/.test(was.key), JSON.stringify(was));
  T().presence_sites.find((s) => s.id === WS1).last_published_at = null;   // the website was never finished
  await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST, today: TODAY });
  const row = T().presence_customer_endings.find((x) => x.client_id === C1 && !x.stopped_at);
  const n1 = await read();
  ok('909: leaving: the next step is the first chore on their list, never "Finish their website and publish it."', n1?.title === 'Send their final invoice.' && n1?.state === 'todo' && n1?.button?.act === 'open_leaving' && /#0042/.test(n1?.words || ''), JSON.stringify(n1));
  row.last_day = day(-2);
  await route('POST', `/sales/customers/${C1}/ending/invoice`, { how: 'nothing' });
  const n2 = await read();
  ok('909: ended with steps left: the next chore not done yet', n2?.title === 'Cancel their retainer.' && n2?.button?.label === 'See their leaving list', JSON.stringify(n2));
  const { dealNextJob } = await import('../../supabase/functions/presence/routes/sales.ts');
  const dj = await dealNextJob(site, owner, T().presence_deals.find((d) => d.id === D1), { proposals: [], contracts: [], invoices: [], recurring: [], last_contacted_at: null });
  ok('909: their deal says the same', dj?.title === n2?.title && dj?.button?.act === 'open_leaving', JSON.stringify(dj));
  // every step done
  await route('POST', `/sales/customers/${C1}/ending/retainer`, {});
  await route('POST', `/sales/customers/${C1}/ending/recurring`, {});
  await route('POST', `/sales/customers/${C1}/ending/report`, {});
  await route('POST', `/sales/customers/${C1}/ending/pack`, { how: 'by_hand' });
  T().presence_agency_clients[0].leaving_until = row.last_day;
  row.portal_until = E.addDays(row.last_day, 30);
  const n3 = await read();
  ok('909: past, with nothing left: it says the work has ended and asks for nothing', n3?.state === 'done' && /ended/i.test(n3?.title || '') && !n3?.button, JSON.stringify(n3));
  db.fail.add('presence_customer_endings');
  ok('909: a leaving list that can’t be read is not "not leaving": no next step is said', (await read()) === null);
  db.fail.delete('presence_customer_endings');

  // the preview shows what they see
  const W = await import('../../supabase/functions/presence/routes/workspace.ts');
  const { forgetPortalPhases } = await import('../../supabase/functions/presence/lib/portal_closing.ts');
  const ws = T().presence_sites.find((s) => s.id === WS1);
  const preview = async () => { forgetPortalPhases(); return (await res(await W.handlePortalPreviewContext(ws, { site_id: WS1, name: 'Oak Street Bakery' }, owner, cors))).body?.data?.portal_phase; };
  const ph = await preview();
  ok('909: the portal preview carries the closing words they see', ph?.state === 'read_only' && ph?.until === row.portal_until && !!ph?.studio_name, JSON.stringify(ph));
  row.portal_until = row.last_day;
  ok('909: …and the closed page once it has closed', (await preview())?.state === 'closed');
  row.last_day = day(5); row.portal_until = null;
  ok('909: …and nothing while they are still a customer', (await preview()) === null);

  // an update to Your customers
  const B = await import('../../supabase/functions/presence/lib/broadcast.ts');
  T().clients.find((c) => c.id === C2).email = 'lone@tutor.example';
  const to = async (key) => (await B.resolveSendable(STUDIO, key)).recipients.map((r) => r.email).sort();
  const all3 = ['lone@tutor.example', 'pine@florist.example', 'rosa@oak.example'];
  ok('909: an update to Your customers still goes to one who is leaving', JSON.stringify(await to('customers')) === JSON.stringify(all3), JSON.stringify(await to('customers')));
  row.last_day = day(-2);
  ok('909: …and not to one whose last day has passed', JSON.stringify(await to('customers')) === JSON.stringify(all3.slice(0, 2)), JSON.stringify(await to('customers')));
  ok('909: …unless ticked', B.isAudienceKey('customers_all') && JSON.stringify(await to('customers_all')) === JSON.stringify(all3), JSON.stringify(await to('customers_all')));
  ok('909: a list the studio picked by name still reaches them', (await B.knownEmails(STUDIO)).has('rosa@oak.example'));
  db.fail.add('presence_customer_endings');
  let threw = false; try { await to('customers'); } catch { threw = true; }
  ok('909: when who has left can’t be read, nothing goes', threw);
  db.fail.delete('presence_customer_endings');
  const { handleBroadcastSegments } = await import('../../supabase/functions/presence/routes/broadcasts.ts');
  const seg = (await res(await handleBroadcastSegments(site, cors))).body?.data?.segments || [];
  const cu = seg.find((s) => s.key === 'customers');
  ok('909: the picker counts them apart: 2 customers, 1 past one to tick', cu?.count === 2 && cu?.past === 1 && cu?.past_key === 'customers_all' && !seg.some((s) => s.key === 'customers_all'), JSON.stringify(cu));

  // the day is the studio's own: 6 pm in Burbank on the last day is still that day
  const back = pinClock('2026-12-10T02:00:00Z', { ticking: true });
  // the evening run (PINNED_AT) moves this moment on to 3:30 am, the studio's next day: the last day is whichever it is there
  row.last_day = todayIn(new Date().toISOString(), 'America/Los_Angeles');
  const listed = await res(await handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, cors));
  ok('909: on the evening of their last day they still read Leaving on Customers', (listed.body?.data || []).find((c) => c.client_id === C1)?.ending?.key === 'leaving', JSON.stringify((listed.body?.data || []).find((c) => c.client_id === C1)?.ending));
  back();
}

// ═══ 14. One read that fails ticks nothing, saves nothing and sends nothing ═══
// The list of a customer who has gone, opened while one read of their workspace failed: the report, the pack, the
// website and the portal ticked themselves, the status said Past client, and Customers went on saying so.
{
  const { forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
  const { dealNextJob } = await import('../../supabase/functions/presence/routes/sales.ts');
  const UNREAD = 'We couldn’t read this just now, so we can’t say if it’s done. Refresh to check again.';
  const start = async () => {
    unreadable = ''; dropped = false; forgetAgencyMembers(); db.reset(base()); outside.mails.length = 0;
    await route('POST', `/sales/customers/${C1}/ending`, { last_day: LAST, today: TODAY });
    const row = T().presence_customer_endings[0];
    row.last_day = day(-2); row.steps = { invoice: { at: row.started_at, how: 'nothing' } };
    T().presence_deals[0].retainer = null; T().presence_recurring_invoices[0].status = 'stopped';   // nothing is charged any more
    return row;
  };
  const list = async () => { forgetAgencyMembers(); return route('GET', `/sales/customers/${C1}/ending`); };
  const card = async () => { forgetAgencyMembers(); const j = await dealNextJob(site, owner, T().presence_deals.find((d) => d.id === D1), { proposals: [], contracts: [], invoices: [], recurring: [], last_contacted_at: null }); return j ? `${j.title} ${j.words}` : ''; };
  const four = ['report', 'pack', 'site', 'portal'];
  await start();
  const open = await list();
  ok('one lost read: at first four chores are left', open.body?.data?.left === 4 && four.every((k) => !stepOf(open, k).done && stepOf(open, k).words !== UNREAD), JSON.stringify((open.body?.data?.steps || []).map((x) => [x.key, x.done])));
  for (const way of ['refused', 'never answered']) for (const [what, address, chores] of [
    ['their workspace', `/presence_sites?client_id=eq.${C1}&select=id,client_id,edition`, four],
    ['their place on Sites', `/presence_agency_clients?site_id=eq.${WS1}&agency_id=eq.${AG}&select=status,leaving_until`, ['site']],
    ['who is asking', '/presence_agency_members?', ['site']],
    ['the report’s switch', 'name=eq.__monthly_report__', ['report']],
    ['the reminders’ switch', 'name=eq.__portal_settings__', ['report']],
    ['whether the pack went', 'name=eq.__handover_pack__', ['pack']],
    ['their email', `/clients?id=eq.${C1}&select=id,email,contact_email`, ['pack']],
  ]) {
    const name = `${what}, ${way}:`, row = await start(); unreadable = address; dropped = way !== 'refused';
    const got = await list(), d = got.body?.data;
    ok(`${name} ${chores.join(', ')} can’t be told, and the rest reads as before`, got.status === 200 && four.every((k) => !stepOf(got, k).done && (stepOf(got, k).words === UNREAD) === chores.includes(k)) && chores.every((k) => !stepOf(got, k).buttons.length), JSON.stringify((d?.steps || []).filter((x) => four.includes(x.key)).map((x) => [x.key, x.done, x.words])));
    ok(`${name} nobody is a past client, on the list or on their row`, d?.status?.key === 'ended' && d?.left === 4 && !row.done_at, JSON.stringify([d?.status, row.done_at]));
    const said = await card();
    ok(`${name} their deal doesn’t say everything is done`, !!said && !/Everything on their leaving list is done/.test(said), said);
    for (const k of chores) {
      forgetAgencyMembers();
      const press = await route('POST', `/sales/customers/${C1}/ending/${k}`, { how: 'email' });
      ok(`${name} pressing ${k} does nothing and says so`, press.status === 502 && /nothing changed\. Try again in a moment\./.test(press.body?.message || '') && !row.steps[k] && outside.mails.length === 0, JSON.stringify(press.body));
    }
  }
  // the money steps: "nothing to stop" said of a list nobody could read let a monthly invoice go on (sales item 388)
  const money = ['invoice', 'retainer', 'recurring'];
  for (const way of ['refused', 'never answered']) for (const [what, address, chores] of [
    ['their deals', '/presence_deals?', money],
    ['their invoices', '/presence_invoices?', ['invoice']],
    ['their recurring invoices', '/presence_recurring_invoices?', ['recurring']],
  ]) {
    const name = `${what}, ${way}:`, row = await start(), marks = JSON.stringify(row.steps); unreadable = address; dropped = way !== 'refused';
    const got = await list(), d = got.body?.data;
    ok(`${name} ${chores.join(', ')} can’t be told, and the rest reads as before`, got.status === 200 && money.every((k) => stepOf(got, k).done === !chores.includes(k) && (stepOf(got, k).words === UNREAD) === chores.includes(k)) && chores.every((k) => !stepOf(got, k).buttons.length) && four.every((k) => !stepOf(got, k).done && stepOf(got, k).words !== UNREAD), JSON.stringify((d?.steps || []).map((x) => [x.key, x.done, x.words])));
    ok(`${name} nobody is a past client, on the list or on their row`, d?.status?.key === 'ended' && d?.left === 4 + chores.length && !row.done_at, JSON.stringify([d?.status, d?.left, row.done_at]));
    const said = await card();
    ok(`${name} their deal doesn’t say everything is done`, !!said && !/Everything on their leaving list is done/.test(said), said);
    for (const k of chores) {
      forgetAgencyMembers();
      const was = outside.stripe.length, press = await route('POST', `/sales/customers/${C1}/ending/${k}`, k === 'invoice' ? { how: 'nothing' } : { today: TODAY });
      ok(`${name} pressing ${k} does nothing and says so`, press.status === 502 && /nothing changed\. Try again in a moment\./.test(press.body?.message || '') && JSON.stringify(row.steps) === marks && outside.stripe.length === was && outside.mails.length === 0, JSON.stringify([press.status, press.body, row.steps]));
    }
  }
  // a list that was all done keeps its mark while one read fails
  {
    const row = await start();
    await route('POST', `/sales/customers/${C1}/ending/report`, {});
    await route('POST', `/sales/customers/${C1}/ending/pack`, { how: 'by_hand' });
    T().presence_agency_clients[0].leaving_until = row.last_day; row.portal_until = E.addDays(row.last_day, 30);
    await list();
    const was = row.done_at; unreadable = `/presence_sites?client_id=eq.${C1}&select=id,client_id,edition`;
    await list();
    ok('all done, then one lost read: Customers still says Past client', !!was && row.done_at === was, JSON.stringify([was, row.done_at]));
  }
  // They're staying, while the website's row can't be read: the last day may still stand on Sites, so it says so
  {
    const row = await start();
    T().presence_agency_clients[0].leaving_until = row.last_day; unreadable = `/presence_agency_clients?site_id=eq.${WS1}&agency_id=eq.${AG}&select=status,leaving_until`;
    forgetAgencyMembers();
    const stay = await route('DELETE', `/sales/customers/${C1}/ending`);
    ok('They’re staying, with Sites unreadable: it says the last day may still stand there', stay.status === 200 && (stay.body?.data?.notes || []).some((n) => /last day on Sites/.test(n)), JSON.stringify(stay.body?.data?.notes));
  }
  // Delete customer, while the promise about their portal can't be read
  {
    const row = await start(); row.portal_until = day(20); unreadable = '/presence_customer_endings?';
    let ans; try { ans = await route('POST', `/sales/customers/${C1}/delete`, { site: 'keep' }); } catch (e) { ans = { status: e?.name === 'ReadFailed' ? 502 : 500, body: null }; }
    ok('delete: when we can’t read whether their portal is promised open, nothing is deleted and it asks again', ans.status === 502 && T().presence_service_links.find((l) => l.customer_client_id === C1).status === 'active' && !(T().presence_deleted_customers || []).length, JSON.stringify(ans));
  }
  unreadable = '';
}

// ═══ Sales item 467: the website's step can be finished after the last day ═══
// It went on asking for the list's own day, which had passed, and "Pick a day from today on." was the only answer:
// nobody whose website step was left over could ever read Past client.
{
  const { forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
  const begin = async (over = {}) => {
    forgetAgencyMembers(); db.reset(base()); outside.mails.length = 0;
    await route('POST', `/sales/customers/${C1}/ending`, { last_day: TODAY, today: TODAY });
    const row = T().presence_customer_endings.find((x) => x.client_id === C1 && !x.stopped_at);
    Object.assign(row, { last_day: day(-3) }, over);
    return row;
  };
  const list = () => route('GET', `/sales/customers/${C1}/ending?today=${TODAY}`);
  const onSites = () => T().presence_agency_clients[0];
  const press = (b) => route('POST', `/sales/customers/${C1}/ending/site`, { today: TODAY, ...b });

  await begin();
  let s = stepOf(await list(), 'site');
  ok('467: after the day the step asks what becomes of the website, in three ways', !s.done && s.words === 'Their website is still up. Move it to the Trash, keep it up until a later day, or leave it as it is.' && s.buttons.map((b) => b.how).join() === 'trash,keep,leave', JSON.stringify(s));
  ok('467: …only the later day asks for a day, and only the Trash asks first', s.buttons.map((b) => !!b.day).join() === 'false,true,false' && s.buttons.map((b) => !!b.confirm).join() === 'true,false,false' && /goes offline now/.test(s.buttons[0].confirm) && /emailed/.test(s.buttons[0].confirm) && /90 days/.test(s.buttons[0].confirm), JSON.stringify(s.buttons));
  let r = await press({ how: 'keep' });
  ok('467: a page opened before the day gets the list as it is now, and nothing is saved', r.status === 200 && !stepOf(r, 'site').done && /has passed/.test(r.body?.data?.said || '') && !onSites().leaving_until, JSON.stringify(r.body));
  r = await press({ how: 'keep', until: '' });
  ok('467: a later day with no day picked asks for one, and nothing is saved', r.status === 422 && r.body?.message === 'Pick the last day their website stays up here.' && !onSites().leaving_until, JSON.stringify(r.body));
  r = await press({ how: 'keep', until: day(-2) });   // two back: in the evening London's yesterday is the studio's today
  ok('467: …a day gone by is refused', r.status === 422 && /from today on/.test(r.body?.message || ''), JSON.stringify(r.body));
  r = await press({ how: 'keep', until: day(9) });
  ok('467: kept up until a later day: Sites has it and the step is done', r.status === 200 && onSites().leaving_until === day(9) && stepOf(r, 'site').done && /^It stays up until /.test(stepOf(r, 'site').words) && outside.mails.length === 0, JSON.stringify([stepOf(r, 'site'), onSites()]));
  onSites().leaving_until = day(-1);
  s = stepOf(await list(), 'site');
  ok('467: …and it stays done once that day has passed too, in words that are true then', s.done && /^It stayed up until /.test(s.words), JSON.stringify(s));
  onSites().leaving_until = day(9);
  r = await route('DELETE', `/sales/customers/${C1}/ending`);
  ok('467: They’re staying takes that later day off Sites as well', r.status === 200 && onSites().leaving_until === null && (r.body?.data?.notes || []).some((n) => /no longer has a last day/.test(n)), JSON.stringify([r.body, onSites()]));

  const row2 = await begin();
  r = await press({ how: 'leave' });
  ok('467: left as it is: nothing changes on Sites, and the step is done', r.status === 200 && stepOf(r, 'site').done && stepOf(r, 'site').words === 'You left it up as it is.' && !onSites().leaving_until && onSites().status === 'active', JSON.stringify([stepOf(r, 'site'), onSites()]));
  row2.last_day = day(-1);
  ok('467: …for that last day; one after it asks again', !stepOf(await list(), 'site').done);

  await begin();
  r = await press({ how: 'trash' });
  ok('467: moved to the Trash the way Sites does it, and the step is done', r.status === 200 && onSites().status === 'trashed' && !!onSites().trashed_at && stepOf(r, 'site').done && /in the Trash/.test(stepOf(r, 'site').words), JSON.stringify([r.status, r.body?.message, onSites()]));

  await begin(); T().presence_sites.find((x) => x.id === WS1).last_published_at = null;
  s = stepOf(await list(), 'site');
  ok('467: a website never published isn’t said to be up', !s.done && s.words === 'Their website was never published, and it’s still on Sites. Move it to the Trash, or leave it as it is.' && s.buttons.map((b) => b.how).join() === 'trash,leave' && !/offline|emailed/.test(s.buttons[0].confirm), JSON.stringify(s));

  const offline = () => { T().presence_sites.find((x) => x.id === WS1).offline_at = '2026-12-01T00:00:00Z'; };   // taken offline on Sites before the list was opened
  await begin(); offline(); outside.mails.length = 0;
  s = stepOf(await list(), 'site');
  ok('467: a website taken offline already isn’t said to be up, nor kept up, nor to go offline now', !s.done && s.words === 'Their website is offline, and it’s still on Sites. Move it to the Trash, or leave it as it is.' && s.buttons.map((b) => b.how).join() === 'trash,leave' && !/goes offline/.test(s.buttons[0].confirm), JSON.stringify(s));
  r = await press({ how: 'leave' });
  ok('467: …and left as it is, it isn’t said to be up either', stepOf(r, 'site').done && stepOf(r, 'site').words === 'You left it as it is.', JSON.stringify(stepOf(r, 'site')));
  await begin(); offline(); outside.mails.length = 0;
  const asks = stepOf(await list(), 'site').buttons[0].confirm;
  r = await press({ how: 'trash' });
  ok('467: …and the Trash says before the press that its owner is emailed, who is', onSites().status === 'trashed' && outside.mails.length === 1 && /Its owner is emailed/.test(asks), JSON.stringify([asks, outside.mails.map((m) => m.subject)]));
  await begin(); offline(); onSites().leaving_until = day(9);
  s = stepOf(await list(), 'site');
  ok('467: with a later day on Sites it isn’t said to stay up until then', s.done && s.words === 'Their website is offline. Sites says so, and tells you when their domain moves to its new host.', JSON.stringify(s));
  await begin({ last_day: day(5) }); offline();
  s = stepOf(await list(), 'site');
  ok('467: before their last day there is nothing to keep up of a website that is offline', s.done && s.none && s.words === 'Their website is offline already, so there’s nothing to keep up.', JSON.stringify(s));
  onSites().leaving_until = day(5);
  s = stepOf(await list(), 'site');
  ok('467: …nor is it said to stay up when Sites has the day', s.done && s.words === 'Their website is offline. Sites says so, and tells you when their domain moves to its new host.', JSON.stringify(s));

  await begin(); onSites().leaving_until = day(-3);
  s = stepOf(await list(), 'site');
  ok('467: kept until the last day before it came: done, and not said to be still ahead', s.done && /^It stayed up until /.test(s.words), JSON.stringify(s));

  await begin(); T().presence_agency_members[0].role = 'support';
  forgetAgencyMembers();
  r = await press({ how: 'trash' });
  ok('467: someone who doesn’t look after clients’ sites can’t send one to the Trash from here', r.status === 403 && onSites().status === 'active', JSON.stringify([r.status, r.body]));
  forgetAgencyMembers();

  // the whole list, begun late: every step can be finished and they read as a past client
  await begin(); forgetAgencyMembers();
  for (const [k, b] of [['invoice', { how: 'nothing' }], ['retainer', {}], ['recurring', {}], ['report', {}], ['pack', { how: 'by_hand' }], ['portal', { how: 'keep' }], ['site', { how: 'leave' }]]) await route('POST', `/sales/customers/${C1}/ending/${k}`, { today: TODAY, ...b });
  r = await list();
  ok('467: with every step pressed after the day they read Past client', r.body?.data?.status?.words === 'Past client' && r.body?.data?.left === 0, JSON.stringify((r.body?.data?.steps || []).filter((x) => !x.done)));

  // the portal's thirty days, when they have run out
  await begin({ last_day: day(-40) });
  s = stepOf(await list(), 'portal');
  ok('467: a portal whose thirty days are over isn’t asked to stay open until a day gone by', s.done && /^It closed after /.test(s.words), JSON.stringify(s));
  const title = (ended) => import('../../supabase/functions/presence/lib/next_step.ts').then((m) => m.nextStep({ customer: { client_id: C1, website: { state: 'ours', live: true, site_id: WS1, in_trash: false } }, project: null, proposals: [], by_hand: false, care_active: false, leaving: { ended, last_day: day(ended ? -3 : 3), chore: { key: 'site', words: 'Words.' } }, today: TODAY }).title);
  ok('467: the next step doesn’t ask to keep it up until a day that has passed', await title(false) === 'Keep their website up until their last day.' && await title(true) === 'Say what becomes of their website.', await title(true));
}

restoreClock();
console.log(`\n════ END OUR WORK TOGETHER (sales item 262): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
