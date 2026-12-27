// ── Builder list item 312, part two: a deposit to book, into the business's own Stripe ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_deposits_312_test.mjs
// One service can ask for a deposit, paid when the customer books, straight into the business's
// own Stripe account (Stripe Connect): the studio never holds it. The time is held while they
// pay; unpaid when Stripe's page closes, it goes back. A cancel follows the service's own rule.
// Until Stripe Connect is switched on, and until the business connects, the deposit shows as not
// available with the reason, and every booking goes through as before.
//   A  the rules on their own (amount, refund rule, words)
//   B  Connect not switched on: nothing changes, nothing calls Stripe, the reason is said
//   C  connecting the business's Stripe: owner only, one account, Stripe's own pages, back again
//   D  a booking with a deposit: held, Stripe's page on the business's account, then paid
//   E  three roads to "paid": Stripe's message, the customer's own page, the sweep
//   F  a held time let go: by the sweep, by the customer, by the owner
//   G  cancelling: the service's rule, the owner's cancel, a refund Stripe refuses, a no-show
//   H  the business's own account: a refund made in its Stripe, access taken away
//   I  the webhook: the Connect endpoint's events reach the deposits and nothing else
// Stripe and the database are pretend; no real account is made and no money moves. Every name
// and address below is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW } from './clock.mjs';

// a dated suite holds its clock (builder item 421): a Sunday morning, Pacific, running on
const restoreClock = pinClock(PINNED_NOW, { ticking: true });
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const HOOK_SECRET = 'whsec_test_platform312', CONNECT_SECRET = 'whsec_test_connect312', SYNC = 'test-sync-secret-312';
Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('STRIPE_SECRET', 'rk_test_fake312');
Deno.env.set('STRIPE_WEBHOOK_SECRET', HOOK_SECRET);
Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', CONNECT_SECRET);
Deno.env.set('BILLING_SYNC_SECRET', SYNC);
Deno.env.set('STRIPE_EXPECT_LIVEMODE', 'false');
const connectOn = (on) => (on ? Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', CONNECT_SECRET) : Deno.env.delete('STRIPE_CONNECT_WEBHOOK_SECRET'));

const TAKEN = ['pending', 'confirmed', 'held'];
const db = installFakePostgrest({ unique: {
  presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => TAKEN.includes(r.status) }],
  presence_plan_notices: [['client_id', 'kind', 'period']],
  presence_stripe_accounts: [['site_id']],
} });
const fake = globalThis.fetch;

// ═══ pretend Stripe ═══
const S = { calls: [], accounts: new Map(), sessions: new Map(), charges: new Map(), refunds: [], n: 0, refundFails: false, down: false };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const said = (status, code, message) => jres(status, { error: { type: 'invalid_request_error', code, message } });
function stripeAnswer(method, path, body, account) {
  if (S.down) throw new TypeError('network down');
  const id = (p) => `${p}${String(++S.n).padStart(14, '0')}`;
  if (method === 'POST' && path === 'accounts') {
    if (account) return said(400, 'bad', 'an account is made on the platform');
    const a = { id: `acct_Fake312Biz${String(++S.n).padStart(4, '0')}`, object: 'account', charges_enabled: false, details_submitted: false, payouts_enabled: false, livemode: false, settings: { dashboard: { display_name: '' } }, requirements: { disabled_reason: 'requirements.past_due' } };
    S.accounts.set(a.id, a);
    return jres(200, a);
  }
  if (method === 'POST' && path === 'account_links') return account ? said(400, 'bad', 'platform only') : jres(200, { object: 'account_link', url: `https://connect.stripe.com/setup/e/${body.account}/fake312` });
  if (method === 'GET' && path.startsWith('accounts/')) { const a = S.accounts.get(path.split('/')[1]); return a ? jres(200, a) : said(404, 'resource_missing', 'No such account'); }
  if (method === 'POST' && path === 'checkout/sessions') {
    if (!account) return said(400, 'bad', 'a deposit page is made on the business account');
    const s = { id: id('cs_test_Fake312'), object: 'checkout.session', account, status: 'open', payment_status: 'unpaid', url: '', expires_at: Number(body.expires_at), amount_total: Number(body['line_items[0][price_data][unit_amount]']), currency: 'usd', payment_intent: null, customer_email: body.customer_email || null,
      metadata: { kind: body['metadata[kind]'], appointment_id: body['metadata[appointment_id]'], site_id: body['metadata[site_id]'] }, body };
    s.url = `https://checkout.stripe.com/c/pay/${s.id}`;
    S.sessions.set(s.id, s);
    return jres(200, s);
  }
  const sm = /^checkout\/sessions\/([^/]+)(\/expire)?$/.exec(path);
  if (sm) {
    const s = S.sessions.get(decodeURIComponent(sm[1]));
    if (!s || s.account !== account) return said(404, 'resource_missing', 'No such checkout.session');
    if (sm[2]) { if (s.status !== 'open') return said(400, 'checkout_session_not_open', 'This Checkout Session is not open'); s.status = 'expired'; }
    return jres(200, s);
  }
  if (method === 'POST' && path === 'refunds') {
    if (!account) return said(400, 'bad', 'never on the platform');
    if (S.refundFails) return said(400, 'insufficient_funds', 'not enough in the balance');
    const r = { id: id('re_Fake312'), object: 'refund', status: 'succeeded', payment_intent: body.payment_intent, account };
    S.refunds.push(r);
    return jres(200, r);
  }
  if (method === 'GET' && path.startsWith('charges/')) { const c = S.charges.get(path.split('/')[1]); return c && c.account === account ? jres(200, c) : said(404, 'resource_missing', 'No such charge'); }
  return said(404, 'resource_missing', `unplanned Stripe call ${method} ${path}`);
}
const pay = (sessionId) => { const s = S.sessions.get(sessionId); s.status = 'complete'; s.payment_status = 'paid'; s.payment_intent = `pi_Fake312${sessionId.slice(-10)}`; return s; };

const emails = [], forwarded = [];
const afterResponse = [];
globalThis.EdgeRuntime = { waitUntil: (p) => afterResponse.push(p) };
const quiet = async () => { while (afterResponse.length) await Promise.race([Promise.allSettled(afterResponse.splice(0)), new Promise((r) => setTimeout(r, 20_000))]); };
// A booking's own emails go out after its answer (routes/booking.ts doesn't wait for them): before a
// part resets the world, wait until no email has arrived for a moment, so none lands in the next part.
const drain = async () => { let n = -1; for (let i = 0; i < 40 && n !== emails.length; i++) { n = emails.length; await new Promise((r) => setTimeout(r, 75)); } };
const settle = async (check, ms = 10_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (check()) return true; await new Promise((r) => setTimeout(r, 15)); } return check(); };
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const h = new Headers(init.headers);
    const body = Object.fromEntries(new URLSearchParams(String(init.body || '')));
    const path = u.pathname.replace(/^\/v1\//, '');
    S.calls.push({ method, path, account: h.get('Stripe-Account') || '', idem: h.get('Idempotency-Key') || '', body });
    return stripeAnswer(method, path, body, h.get('Stripe-Account') || '');
  }
  if (u.hostname === 'api.resend.com') { emails.push(JSON.parse(String(init.body || '{}'))); return jres(200, { id: 'e1' }); }
  if (u.pathname.includes('/rest/v1/rpc/rate_hit')) return jres(200, true);
  if (u.pathname === '/functions/v1/presence/commerce/connect-event') { forwarded.push({ secret: new Headers(init.headers).get('x-commerce-secret'), body: JSON.parse(String(init.body)) }); return jres(200, { data: { ok: true } }); }
  if (u.pathname.startsWith('/functions/v1/')) return jres(200, { data: { notice: true } });
  return fake(input, init);
};

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/booking.ts`);
const R = await import(`${P}/routes/booking.ts`);
const RS = await import(`${P}/routes/booking_stripe.ts`);
const CE = await import(`${P}/routes/connect_events.ts`);
const D = await import(`${P}/commerce/deposits.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const { wallToUtc, utcToWall, wallString } = await import(`${P}/lib/zoned_time.ts`);
let hook = null;
{ const realServe = Deno.serve; Deno.serve = (h) => { hook = h; return {}; }; await import('../../supabase/functions/stripe-webhook/index.ts'); Deno.serve = realServe; }

const SID = '5e000000-0000-4000-8000-000000000312';
const CLIENT = 'c1000000-0000-4000-8000-000000000312';
const CUT = 'a1000000-0000-4000-8000-000000000312';
const COLOR = 'a1000000-0000-4000-8000-000000000313';
const LA = 'America/Los_Angeles';
const FN = 'https://db.test/functions/v1/presence';
const localAt = (ms) => wallString(utcToWall(ms, LA));
const day = (n) => localAt(Date.now() + n * 86400_000).slice(0, 10);
const instant = (local) => new Date(wallToUtc(Date.parse(local + ':00Z'), LA)).toISOString();
const D3 = day(3), D4 = day(4), TODAY = day(0);
const HOURS = Array.from({ length: 7 }, () => [{ start: '09:00', end: '17:00' }]);
const SITE = { id: SID, client_id: CLIENT };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@salon.example', jwt: 'x' };
const SEAT = { ...OWNER, userId: 'u-staff', email: 'staff@salon.example', member: { site_id: SID, role: 'business_staff' } };
const STUDIO = { ...OWNER, userId: 'u-studio', email: 'studio@studio.example', scope: { site_id: SID } };
const ACCT = 'acct_Fake312Ready01';
const ready = (over = {}) => ({ site_id: SID, account_id: ACCT, livemode: false, charges_enabled: true, details_submitted: true, payouts_enabled: true, business_name: 'Marlow Salon', disabled_reason: '', started_by: 'owner@salon.example', started_at: '2026-11-20T10:00:00Z', checked_at: '2026-11-20T10:05:00Z', disconnected_at: null, ...over });
const seed = async (o = {}) => {
  await quiet(); await drain();
  db.reset({
    presence_sites: [{ id: SID, client_id: CLIENT, status: 'ready', custom_domain: 'salon.example', netlify_site_id: 'nf-1', last_published_at: '2026-11-01T00:00:00Z' }],
    presence_identity: [{ site_id: SID, business_name: 'Marlow Salon', email: 'hello@salon.example', phone: '(555) 123-4567' }],
    presence_locations: [{ site_id: SID, address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', phone: '' }],
    presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: HOURS, closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: LA, auto_confirm: o.autoConfirm ?? true }],
    presence_appointment_types: [
      { id: CUT, site_id: SID, name: 'Haircut', duration_min: 60, price_cents: 8000, description: '', active: true, sort_order: 0, deleted_at: null, pay_url: '', deposit_cents: o.deposit === undefined ? 2000 : o.deposit, deposit_refund_hours: o.refundHours === undefined ? 24 : o.refundHours },
      { id: COLOR, site_id: SID, name: 'Color', duration_min: 60, price_cents: 9000, description: '', active: true, sort_order: 1, deleted_at: null, pay_url: '', deposit_cents: null, deposit_refund_hours: null },
    ],
    presence_appointments: o.appts || [],
    presence_stripe_accounts: o.account === null ? [] : [o.account || ready()],
    presence_plan_notices: [],
  });
  S.calls.length = 0; S.sessions.clear(); S.refunds.length = 0; S.refundFails = false; S.down = false;
  emails.length = 0; forwarded.length = 0;
};
const ip = { 'x-forwarded-for': '203.0.113.31' };
const get = (path) => new Request(`${FN}${path}`, { headers: ip });
const post = (path, b) => new Request(`${FN}${path}`, { method: 'POST', headers: { ...ip, 'content-type': 'application/json' }, body: JSON.stringify(b) });
const json = (method, path, b) => new Request(`${FN}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b ?? {}) });
const out = async (r) => { try { return await r.json(); } catch { return null; } };
const sentTo = (addr) => emails.filter((e) => e.to === addr || (Array.isArray(e.to) && e.to.includes(addr)));
const appts = () => db.tables.presence_appointments || [];
const appt = (local) => appts().find((a) => a.slot_start_local === local);
const notices = (re) => (db.tables.presence_plan_notices || []).filter((n) => re.test(n.period));
const book = (b) => R.handleBookingCreate(post(`/book/${SID}`, { type_id: CUT, slot_start: `${D3}T10:00`, name: 'Lee Park', email: 'lee@customer.example', phone: '', note: '', _hp: '', ...b }), SID, {});
const hop = (body, secret = SYNC) => CE.handleConnectEvent(new Request(`${FN}/commerce/connect-event`, { method: 'POST', headers: { 'x-commerce-secret': secret, 'content-type': 'application/json' }, body: JSON.stringify(body) }), SYNC, {});
const manage = async (id) => (await out(await R.handleManageGet(get(`/book/manage?t=${encodeURIComponent(await BL.manageToken(id))}`), {})))?.data || {};
const managePost = async (id, b) => R.handleManagePost(post('/book/manage', { t: await BL.manageToken(id), ...b }), {});
const stripeCalls = (re) => S.calls.filter((c) => re.test(`${c.method} ${c.path}`));
const types = async () => (await out(await R.handleBookingTypes(get(`/book/${SID}/types`), SID, {})))?.data?.types || [];
const held = (over = {}) => ({ id: 'b1000000-0000-4000-8000-000000000301', site_id: SID, type_id: CUT, type_name: 'Haircut', contact_id: null, slot_start: instant(`${D3}T10:00`), slot_end: instant(`${D3}T11:00`), slot_start_local: `${D3}T10:00`, duration_min: 60, timezone: LA, price_cents: 8000, customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '', note: '', status: 'held', source: 'website', created_at: '2026-11-22T17:55:00Z', updated_at: '2026-11-22T17:55:00Z', canceled_at: null, deposit_cents: 2000, deposit_refund_hours: 24, deposit_state: 'due', deposit_account: ACCT, deposit_session: '', deposit_url: '', deposit_payment: '', hold_until: new Date(Date.now() + 33 * 60_000).toISOString(), deposit_paid_at: null, deposit_refunded_at: null, ...over });
const paidAppt = (over = {}) => held({ status: 'confirmed', deposit_state: 'paid', deposit_payment: 'pi_Fake312Paid000001', deposit_session: 'cs_test_Fake312Paid00000001', deposit_paid_at: '2026-11-22T17:58:00Z', hold_until: null, ...over });

// ═══ A · the rules on their own ═══
{
  const c = (b) => B.depositChoice(b);
  ok('rule: no deposit is fine, and an empty box or 0 means none', JSON.stringify(c({})) === JSON.stringify({ ok: true, deposit_cents: null, deposit_refund_hours: null }) && c({ deposit_cents: '' }).deposit_cents === null && c({ deposit_cents: 0 }).deposit_cents === null);
  ok('rule: $1 to $10,000 only, in whole cents', !c({ deposit_cents: 99 }).ok && !c({ deposit_cents: 1_000_001 }).ok && !c({ deposit_cents: 20.5 }).ok && c({ deposit_cents: 100 }).ok && c({ deposit_cents: 1_000_000 }).ok && c({ deposit_cents: 'x' }).field === 'deposit_cents');
  ok('rule: refunded at least N hours before (24 unless said), any time before, or never', c({ deposit_cents: 2000 }).deposit_refund_hours === 24 && c({ deposit_cents: 2000, deposit_refund: 'hours', deposit_refund_hours: 48 }).deposit_refund_hours === 48 && c({ deposit_cents: 2000, deposit_refund: 'any' }).deposit_refund_hours === 0 && c({ deposit_cents: 2000, deposit_refund: 'never' }).deposit_refund_hours === null && !c({ deposit_cents: 2000, deposit_refund: 'hours', deposit_refund_hours: 721 }).ok);
  ok('words: the rule as the customer reads it', B.depositRuleText(24) === 'Cancel at least 24 hours before and the deposit is refunded.' && B.depositRuleText(48) === 'Cancel at least 2 days before and the deposit is refunded.' && B.depositRuleText(1) === 'Cancel at least 1 hour before and the deposit is refunded.' && B.depositRuleText(0) === 'If you cancel before the appointment, the deposit is refunded.' && B.depositRuleText(null) === 'The deposit isn’t refunded if you cancel.');
  const start = Date.parse('2026-11-26T18:00:00Z');
  ok('refundable: up to the hour the rule says, and not a minute after; never under "never"', B.depositRefundable(24, start, start - 24 * 3600_000) && !B.depositRefundable(24, start, start - 24 * 3600_000 + 60_000) && B.depositRefundable(0, start, start - 60_000) && !B.depositRefundable(null, start, start - 30 * 86400_000));
  const n = B.normalizeAppointmentType({ name: 'Cut', duration_min: 30, deposit_cents: 2000, deposit_refund_hours: 48 });
  ok('a stored deposit rides on its service; one outside the limits is left off, never the service', n.ok && n.type.deposit_cents === 2000 && n.type.deposit_refund_hours === 48 && B.normalizeAppointmentType({ name: 'Cut', deposit_cents: 50 }).ok && B.normalizeAppointmentType({ name: 'Cut', deposit_cents: 50 }).type.deposit_cents === undefined);
  const f = D.accountFacts({ charges_enabled: true, details_submitted: true, payouts_enabled: false, livemode: false, settings: { dashboard: { display_name: '  Marlow   Salon ' } }, requirements: { disabled_reason: null } });
  ok('account: what Stripe says, as kept (never its id)', f.charges_enabled === true && f.payouts_enabled === false && f.business_name === 'Marlow Salon' && f.disabled_reason === '' && f.livemode === false && !('account_id' in f));
}

// ═══ B · Connect not switched on ═══
{
  connectOn(false);
  await seed({ account: null });
  const s = (await out(await R.handleBookingSettingsGet(SITE, {})))?.data || {};
  ok('off: the Bookings view hears deposits aren’t available, and why', s.deposits?.on === false && s.deposits?.why === 'connect_off' && /Stripe Connect.*isn’t switched on/.test(s.deposits?.say || '') && s.deposits?.connect_ready === false, JSON.stringify(s.deposits));
  const save = await R.handleBookingTypeUpdate(json('PATCH', `/bookings/types/${COLOR}`, { name: 'Color', duration_min: 60, deposit_cents: 2500 }), SITE, COLOR, OWNER, {});
  const sb = await out(save);
  ok('off: a deposit can’t be set on a service, and the owner is told why', save.status === 409 && sb?.error === 'deposits_unavailable' && sb?.why === 'connect_off' && sb?.message === D.DEPOSITS_SAY.connect_off && (db.tables.presence_appointment_types.find((t) => t.id === COLOR).deposit_cents ?? null) === null);
  const take = await R.handleBookingTypeUpdate(json('PATCH', `/bookings/types/${CUT}`, { name: 'Haircut', duration_min: 60, deposit_cents: null }), SITE, CUT, OWNER, {});
  ok('off: one already set can always be taken off', take.status === 200 && db.tables.presence_appointment_types.find((t) => t.id === CUT).deposit_cents === null);
  await seed({ account: null });
  ok('off: the site’s service list says nothing about a deposit', (await types()).every((t) => !t.deposit_text));
  const r = await book();
  const d = (await out(r))?.data || {};
  ok('off: a service with a deposit set still books as before, confirmed, with no deposit', r.status === 200 && d.status === 'confirmed' && !d.pay && appt(`${D3}T10:00`)?.status === 'confirmed' && !appt(`${D3}T10:00`)?.deposit_state);
  const c = await RS.handleStripeConnect(SITE, OWNER, {});
  ok('off: Connect answers with the reason', c.status === 409 && (await out(c))?.error === 'connect_off');
  ok('off: nothing called Stripe at all', S.calls.length === 0, JSON.stringify(S.calls));
  connectOn(true);
}

// ═══ C · connecting the business's own Stripe ═══
{
  await seed({ account: null });
  const v = (await out(await RS.handleStripeGet(SITE, {})))?.data || {};
  ok('connect: until the business connects, deposits say so', v.on === false && v.why === 'not_connected' && v.say === D.DEPOSITS_SAY.not_connected && v.connect_ready === true);
  const refused = await R.handleBookingTypeCreate(json('POST', '/bookings/types', { name: 'Trim', duration_min: 20, deposit_cents: 1000 }), SITE, OWNER, {});
  ok('connect: and a deposit can’t be set yet, with that reason', refused.status === 409 && (await out(refused))?.why === 'not_connected' && !db.tables.presence_appointment_types.some((t) => t.name === 'Trim'));
  const seat = await RS.handleStripeConnect(SITE, SEAT, {});
  ok('connect: a seat on the business can’t connect its money; it’s told who can', seat.status === 403 && /Only the business’s owner/.test((await out(seat))?.message || '') && S.calls.length === 0);
  const r = await RS.handleStripeConnect(SITE, OWNER, {});
  const url = (await out(r))?.data?.url;
  const made = stripeCalls(/^POST accounts$/)[0], link = stripeCalls(/^POST account_links$/)[0];
  const row = (db.tables.presence_stripe_accounts || [])[0];
  ok('connect: the owner gets Stripe’s own pages for their details', r.status === 200 && url === `https://connect.stripe.com/setup/e/${row?.account_id}/fake312`, url);
  ok('connect: Stripe makes the business an account like its Standard ones: its full dashboard, its own fees, Stripe collects its details and carries the losses', made && made.body['controller[stripe_dashboard][type]'] === 'full' && made.body['controller[fees][payer]'] === 'account' && made.body['controller[losses][payments]'] === 'stripe' && made.body['controller[requirement_collection]'] === 'stripe' && made.body['metadata[site_id]'] === SID && !made.account, JSON.stringify(made?.body));
  ok('connect: no fee to the platform, no transfer, nothing about money in it', made && !Object.keys(made.body).some((k) => /fee_percent|application_fee|transfer|payout/.test(k)));
  ok('connect: Stripe sends them back to Bookings: done, or "again" when the address ran out', link?.body.return_url === 'https://app.example/presence.html?stripe=back#bookings' && link?.body.refresh_url === 'https://app.example/presence.html?stripe=again#bookings' && link?.body.type === 'account_onboarding');
  ok('connect: the account is kept as the business’s, not yet able to take payments', row?.site_id === SID && /^acct_/.test(row?.account_id) && row.charges_enabled === false && row.started_by === 'owner@salon.example' && !row.disconnected_at);
  const again = await RS.handleStripeConnect(SITE, OWNER, {});
  ok('connect: pressed again, the same account and a fresh address (never a second account)', again.status === 200 && stripeCalls(/^POST accounts$/).length === 1 && stripeCalls(/^POST account_links$/).length === 2 && (db.tables.presence_stripe_accounts || []).length === 1);
  const st = await RS.handleStripeConnect(SITE, STUDIO, {});
  ok('connect: their studio, sitting with them, comes back inside the client it was in', st.status === 200 && stripeCalls(/^POST account_links$/).at(-1)?.body.return_url === `https://app.example/presence.html?client=${SID}&stripe=back#bookings`);
  const fresh = await out(await RS.handleStripeRefresh(SITE, {}));
  ok('back: Stripe still checking their details: "Finish with Stripe", and still no deposit', fresh?.data?.on === false && fresh?.data?.why === 'unfinished' && fresh?.data?.account?.details_submitted === false);
  const a = S.accounts.get(row.account_id);
  Object.assign(a, { charges_enabled: true, details_submitted: true, payouts_enabled: true, settings: { dashboard: { display_name: 'Marlow Salon' } } });
  const done = await out(await RS.handleStripeRefresh(SITE, {}));
  ok('back: once Stripe lets it take payments, deposits are on, with the account’s name (never its id)', done?.data?.on === true && done?.data?.account?.business_name === 'Marlow Salon' && done?.data?.account?.charges_enabled === true && !JSON.stringify(done).includes(row.account_id));
  const set = await R.handleBookingTypeUpdate(json('PATCH', `/bookings/types/${COLOR}`, { name: 'Color', duration_min: 60, deposit_cents: 2500, deposit_refund: 'hours', deposit_refund_hours: 48 }), SITE, COLOR, OWNER, {});
  const sd = (await out(set))?.data || {};
  ok('set: now a deposit can be set on a service, with its rule, and the list says so', set.status === 200 && sd.deposit_cents === 2500 && sd.deposit_refund_hours === 48 && sd.deposit_text === '$25 deposit' && sd.deposit_rule === 'Cancel at least 2 days before and the deposit is refunded.');
  const bad = await R.handleBookingTypeUpdate(json('PATCH', `/bookings/types/${COLOR}`, { name: 'Color', duration_min: 60, deposit_cents: 50 }), SITE, COLOR, OWNER, {});
  ok('set: an amount outside $1 to $10,000 is refused in words, and the old one stays', bad.status === 422 && (await out(bad))?.message === B.DEPOSIT_SAY.amount && db.tables.presence_appointment_types.find((t) => t.id === COLOR).deposit_cents === 2500);
  const kept = await R.handleBookingTypeUpdate(json('PATCH', `/bookings/types/${COLOR}`, { name: 'Color', duration_min: 45 }), SITE, COLOR, OWNER, {});
  ok('set: a save that doesn’t name the deposit keeps it', kept.status === 200 && db.tables.presence_appointment_types.find((t) => t.id === COLOR).deposit_cents === 2500);
  ok('set: the site’s service list says the deposit up front', (await types()).find((t) => t.id === COLOR)?.deposit_text === '$25 deposit to book');
  const off = await RS.handleStripeDisconnect(SITE, SEAT, {});
  ok('disconnect: a seat can’t', off.status === 403 && !(db.tables.presence_stripe_accounts || [])[0].disconnected_at);
  const gone = await out(await RS.handleStripeDisconnect(SITE, OWNER, {}));
  ok('disconnect: the owner can; deposits stop, with the reason, and nothing in Stripe is touched', gone?.data?.on === false && gone?.data?.why === 'disconnected' && !!(db.tables.presence_stripe_accounts || [])[0].disconnected_at && stripeCalls(/^(POST|DELETE) accounts\//).length === 0);
  ok('disconnect: the site stops asking for one', (await types()).every((t) => !t.deposit_text));
}

// ═══ D · a booking with a deposit ═══
let SESSION = '', ID = '';
{
  await seed();
  const before = Date.now();
  const r = await book();
  const d = (await out(r))?.data || {};
  const a = appt(`${D3}T10:00`);
  SESSION = a?.deposit_session || ''; ID = a?.id || '';
  const page = stripeCalls(/^POST checkout\/sessions$/)[0];
  ok('held: the booking holds the time while the deposit is paid; it isn’t booked yet', r.status === 200 && d.status === 'held' && a?.status === 'held' && a.deposit_state === 'due' && a.deposit_cents === 2000 && a.deposit_refund_hours === 24, JSON.stringify(d));
  ok('held: Stripe’s page is made on the business’s own account, for the deposit, by card', page?.account === ACCT && page.body.mode === 'payment' && page.body['line_items[0][price_data][unit_amount]'] === '2000' && page.body['line_items[0][price_data][currency]'] === 'usd' && page.body['payment_method_types[0]'] === 'card' && !Object.keys(page.body).some((k) => /application_fee|transfer_data|on_behalf_of/.test(k)), JSON.stringify(page?.body));
  ok('held: the page names the booking, on the page and on the payment', page?.body['metadata[kind]'] === 'booking_deposit' && page.body['metadata[appointment_id]'] === ID && page.body['payment_intent_data[metadata][appointment_id]'] === ID && page.body['line_items[0][price_data][product_data][name]'] === 'Deposit for Haircut' && page.idem === `deposit-${ID}-${Number(page.body.expires_at) / 60}`);   // sales item 344: the hold's minute in the key
  const exp = Number(page?.body.expires_at) * 1000;
  ok('held: the page stays open just over Stripe’s shortest, 30 minutes', exp - before >= 30 * 60_000 && exp - before <= 32 * 60_000 && Date.parse(a.hold_until) === exp + 120_000, `${(exp - before) / 60000} minutes`);
  const back = `https://app.example/booking.html?t=${encodeURIComponent(await BL.manageToken(ID))}`;
  ok('held: Stripe sends them back to their own booking page, paid or not', page?.body.success_url === `${back}&paid=1` && page.body.cancel_url === `${back}&left=1` && page.body.customer_email === 'lee@customer.example');
  ok('held: the answer is the pay step: the page, the amount, until when, what if not, and the rule', d.pay?.url === S.sessions.get(SESSION)?.url && d.pay?.label === 'Pay the $20 deposit' && /^One more step: pay the \$20 deposit to book Haircut on .+\. The time is held for you until \d{1,2}:\d\d [AP]M Pacific time\. If it isn’t paid by then, the time goes back and nothing is charged\. Cancel at least 24 hours before and the deposit is refunded\.$/.test(d.message || '') && !d.links, d.message);
  ok('held: nobody is emailed or told until it’s paid', emails.length === 0 && notices(/^appt:/).length === 0, JSON.stringify(emails.map((e) => [e.to, e.subject])));
  const slots = (await out(await R.handleBookingSlots(get(`/book/${SID}/slots?type=${CUT}&date=${D3}`), SID, {})))?.data?.slots || [];
  ok('held: the time is taken for everyone else', !slots.includes(`${D3}T10:00`) && slots.includes(`${D3}T11:00`));
  const other = await book({ name: 'Kim Ito', email: 'kim@customer.example' });
  ok('held: someone else can’t book it meanwhile', other.status === 409 && (await out(other))?.error === 'slot_taken');
  appt(`${D3}T10:00`).created_at = new Date().toISOString();
  const again = await book();
  const ad = (await out(again))?.data || {};
  ok('held: the same person sending again gets the same page, not a second one', again.status === 200 && ad.status === 'held' && ad.pay?.url === d.pay.url && stripeCalls(/^POST checkout\/sessions$/).length === 1);
  const v = await manage(ID);
  ok('held: their booking page offers the page and says until when', v.state === 'held' && v.pay?.url === d.pay.url && v.pay?.label === 'Pay the $20 deposit' && /^\d{1,2}:\d\d [AP]M Pacific time$/.test(v.deposit?.held_until || '') && v.deposit?.state === 'due' && v.calendar === null && v.can_move === false, JSON.stringify(v));
  const owner = (await out(await R.handleBookingAppointments(get('/bookings/appointments'), SITE, {})))?.data || {};
  const row = owner.appointments?.find((x) => x.id === ID);
  ok('held: the owner’s list shows it held, waiting for the deposit, and never the page’s address', row?.status === 'held' && row.deposit_text === 'Waiting for the $20 deposit' && owner.pending === 0 && !JSON.stringify(owner).includes('checkout.stripe.com') && !JSON.stringify(owner).includes(ACCT));
}
{
  // Stripe can't open the page: nothing is booked, the time is free, and they hear so plainly
  await seed();
  S.down = true;
  const r = await book({ slot_start: `${D3}T13:00` });
  S.down = false;
  ok('no page: they hear nothing is booked; the time isn’t kept', r.status === 503 && /nothing is booked/.test((await out(r))?.message || '') && !appt(`${D3}T13:00`) && emails.length === 0);
}

// ═══ E · three roads to "paid" ═══
{
  // 1. Stripe's message, through the webhook's hop
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  pay(a.deposit_session);
  const wrong = await hop({ account: ACCT, type: 'checkout.session.completed', session: a.deposit_session }, 'not-the-secret');
  ok('hop: without the secret, nothing', wrong.status === 403 && appt(`${D3}T10:00`).status === 'held');
  const r = await hop({ account: ACCT, type: 'checkout.session.completed', session: a.deposit_session });
  const b = appt(`${D3}T10:00`);
  ok('paid: Stripe’s word makes it a booking, as the owner’s rule says (confirmed)', r.status === 200 && b.status === 'confirmed' && b.deposit_state === 'paid' && /^pi_/.test(b.deposit_payment) && !!b.deposit_paid_at && b.hold_until === null);
  const c = sentTo('lee@customer.example');
  ok('paid: the confirmation goes, with the deposit and its rule', c.length === 1 && c[0].subject === 'Your booking is confirmed — Haircut' && c[0].html.includes('Deposit</td><td>$20 paid') && c[0].html.includes('Cancel at least 24 hours before and the deposit is refunded.') && c[0].html.includes('Pick another time or cancel'), c[0]?.html);
  ok('paid: the owner hears of a new booking with its deposit paid into their Stripe', notices(/^appt:/)[0]?.body?.includes('paid a $20 deposit') && sentTo('hello@salon.example').some((e) => e.html.includes('They paid a $20 deposit, straight into your Stripe account.')));
  await hop({ account: ACCT, type: 'checkout.session.completed', session: a.deposit_session });
  ok('paid: Stripe saying it twice sends nothing twice', sentTo('lee@customer.example').length === 1 && notices(/^appt:/).length === 1);
  const unknown = await hop({ account: ACCT, type: 'checkout.session.completed', session: 'cs_test_NotOurs000000000001' });
  ok('paid: a page that isn’t one of ours changes nothing', unknown.status === 200);
  const other = await hop({ account: 'acct_SomeoneElse001', type: 'checkout.session.completed', session: a.deposit_session });
  ok('paid: our page named with another business’s account is not found (the account must match)', other.status === 200 && stripeCalls(/^GET checkout\/sessions/).every((x) => x.account === ACCT));
}
{
  // 2. the customer's own page, when Stripe sends them back before its message lands
  await seed({ autoConfirm: false });
  await book();
  const a = appt(`${D3}T10:00`);
  pay(a.deposit_session);
  const v = await manage(a.id);
  ok('back from Stripe: their page settles it from Stripe and shows the booking made', v.state === 'open' && v.status === 'pending' && v.deposit?.state === 'paid' && appt(`${D3}T10:00`).status === 'pending');
  const c = sentTo('lee@customer.example');
  ok('back from Stripe: owner confirms by hand here, so they hear it’s requested, deposit paid, refunded in full if not taken', c.length === 1 && c[0].subject === 'We got your booking request — Haircut' && c[0].html.includes('$20 paid') && c[0].html.includes('If they can’t take the booking, the deposit is refunded in full.'));
  await manage(a.id);
  ok('back from Stripe: reading the page again sends nothing more', sentTo('lee@customer.example').length === 1);
}
{
  // 3. the sweep, when the message was lost and the customer never came back
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  pay(a.deposit_session);
  const r = await D.runDepositHolds(20, Date.parse(a.hold_until) + 60_000);
  ok('sweep: a held time whose page was paid is booked', r.paid === 1 && r.released === 0 && appt(`${D3}T10:00`).status === 'confirmed' && sentTo('lee@customer.example').length === 1, JSON.stringify(r));
}

// ═══ F · a held time let go ═══
{
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  const early = await D.runDepositHolds(20, Date.now());
  ok('sweep: a held time inside its hold is left alone', early.checked === 0 && appt(`${D3}T10:00`).status === 'held');
  S.sessions.get(a.deposit_session).status = 'expired';
  const r = await D.runDepositHolds(20, Date.parse(a.hold_until) + 60_000);
  const b = appt(`${D3}T10:00`);
  ok('sweep: unpaid when Stripe’s page closed, the time goes back; nothing is charged or sent', r.released === 1 && b.status === 'canceled' && b.deposit_state === 'released' && emails.length === 0 && S.refunds.length === 0, JSON.stringify(r));
  const slots = (await out(await R.handleBookingSlots(get(`/book/${SID}/slots?type=${CUT}&date=${D3}`), SID, {})))?.data?.slots || [];
  ok('sweep: and it can be booked again', slots.includes(`${D3}T10:00`));
}
{
  // a page Stripe still shows open after the hold (a clock out of step): closed first, then let go
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  const r = await D.runDepositHolds(20, Date.parse(a.hold_until) + 60_000);
  ok('sweep: a page still open is closed at Stripe before the time goes back', r.released === 1 && stripeCalls(/^POST checkout\/sessions\/.+\/expire$/).length === 1 && S.sessions.get(a.deposit_session).status === 'expired' && appt(`${D3}T10:00`).status === 'canceled');
}
{
  // Stripe can't be asked: kept held for now; after six hours let go, and the owner told to look
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  S.down = true;
  const soon = await D.runDepositHolds(20, Date.parse(a.hold_until) + 60_000);
  ok('sweep: Stripe not answering keeps the time held for now', soon.errors === 1 && appt(`${D3}T10:00`).status === 'held');
  const late = await D.runDepositHolds(20, Date.parse(a.hold_until) + D.HOLD_GIVE_UP_MS + 60_000);
  S.down = false;
  ok('sweep: hours later it’s let go, and the owner is told to check their Stripe for a payment', late.released === 1 && appt(`${D3}T10:00`).status === 'canceled' && /Check one deposit in your Stripe/.test(notices(/^depositunknown:/)[0]?.headline || ''));
}
{
  // the customer won't pay after all
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  const r = await managePost(a.id, { action: 'move', slot: `${D3}T12:00` });
  ok('let go: a held time can’t be moved; they’re told to pay or let it go', r.status === 409 && (await out(r))?.error === 'held');
  const g = await managePost(a.id, { action: 'cancel' });
  ok('let go: Stripe’s page is closed first, then the time goes back, and nothing is charged', g.status === 200 && /^Let go\. Nothing was charged/.test((await out(g))?.data?.message || '') && stripeCalls(/expire$/).length === 1 && appt(`${D3}T10:00`).status === 'canceled' && appt(`${D3}T10:00`).deposit_state === 'released' && emails.length === 0);
}
{
  // they paid in another tab a moment before: it's a booking now, and they see it
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  pay(a.deposit_session);
  const g = await managePost(a.id, { action: 'cancel' });
  const gb = await out(g);
  ok('let go: paid a moment ago, so it’s booked, and the page says so instead', g.status === 409 && gb?.error === 'paid' && gb?.data?.state === 'open' && appt(`${D3}T10:00`).status === 'confirmed' && sentTo('lee@customer.example').length === 1);
}
{
  // the owner lets a held time go from Bookings
  await seed();
  await book();
  const a = appt(`${D3}T10:00`);
  const r = await R.handleBookingCancel(json('POST', `/bookings/appointments/${a.id}/cancel`, {}), SITE, a.id, OWNER, {});
  ok('owner: a held time is let go the same way: page closed, nothing charged, nobody emailed', r.status === 200 && (await out(r))?.data?.status === 'canceled' && appt(`${D3}T10:00`).deposit_state === 'released' && S.sessions.get(a.deposit_session).status === 'expired' && emails.length === 0);
}

// ═══ G · cancelling a booking with a paid deposit ═══
{
  await seed({ appts: [paidAppt()] });
  const id = paidAppt().id;
  const v = await manage(id);
  ok('cancel: before they press, their page says the deposit comes back', v.deposit?.on_cancel === 'If you cancel now, your $20 deposit is refunded.' && v.deposit?.state === 'paid');
  const r = await managePost(id, { action: 'cancel' });
  await quiet();
  const rb = await out(r);
  const refund = stripeCalls(/^POST refunds$/)[0];
  ok('cancel: three days ahead under a 24-hour rule, the deposit goes back in full, on the business’s account', r.status === 200 && rb?.data?.deposit === 'refunded' && refund?.account === ACCT && refund.body.payment_intent === 'pi_Fake312Paid000001' && !refund.body.amount && refund.idem === `deposit-refund-${id}`, JSON.stringify(refund));
  const a = appts()[0];
  ok('cancel: the booking says refunded, and the customer is told how long it takes', a.status === 'canceled' && a.deposit_state === 'refunded' && !!a.deposit_refunded_at && /Your \$20 deposit has been refunded\. It can take 5 to 10 days/.test(rb?.data?.message || '') && sentTo('lee@customer.example')[0]?.html.includes('Your $20 deposit has been refunded.'));
  ok('cancel: the owner hears it was refunded, as their rule gives', sentTo('hello@salon.example').some((e) => e.html.includes('Their $20 deposit was refunded, as your rule gives.')));
}
{
  // later than the rule: kept, said before and after
  const soon = localAt(Date.now() + 6 * 3600_000);
  const P2 = paidAppt({ slot_start_local: soon, slot_start: new Date(Date.now() + 6 * 3600_000).toISOString(), slot_end: new Date(Date.now() + 7 * 3600_000).toISOString() });
  await seed({ appts: [P2] });
  const v = await manage(P2.id);
  ok('cancel: six hours ahead under a 24-hour rule, their page says first that the deposit stays', v.state === 'open' && v.deposit?.on_cancel === 'If you cancel now, the $20 deposit isn’t refunded. Cancel at least 24 hours before and the deposit is refunded.');
  const r = await managePost(P2.id, { action: 'cancel' });
  await quiet();
  ok('cancel: and it does: kept, no refund asked of Stripe, both told', r.status === 200 && (await out(r))?.data?.deposit === 'kept' && appts()[0].deposit_state === 'kept' && stripeCalls(/^POST refunds$/).length === 0 && sentTo('lee@customer.example')[0]?.html.includes('Under Marlow Salon’s cancellation rule, the $20 deposit isn’t refunded.') && sentTo('hello@salon.example').some((e) => e.html.includes('Under your rule, you keep the $20 deposit.')));
}
{
  // a "never refunded" deposit
  const P3 = paidAppt({ deposit_refund_hours: null });
  await seed({ appts: [P3] });
  const r = await managePost(P3.id, { action: 'cancel' });
  await quiet();
  ok('cancel: under "never refunded" it stays, however far ahead', (await out(r))?.data?.deposit === 'kept' && stripeCalls(/^POST refunds$/).length === 0);
}
{
  // the business cancels: always refunded in full
  const soon = localAt(Date.now() + 3 * 3600_000);
  const P4 = paidAppt({ slot_start_local: soon, slot_start: new Date(Date.now() + 3 * 3600_000).toISOString(), deposit_refund_hours: null });
  await seed({ appts: [P4] });
  const r = await R.handleBookingCancel(json('POST', `/bookings/appointments/${P4.id}/cancel`, {}), SITE, P4.id, OWNER, {});
  const rb = await out(r);
  ok('owner cancels: the deposit goes back in full, whatever the rule', r.status === 200 && rb?.data?.deposit === 'refunded' && rb?.data?.message === 'Canceled. The customer was emailed, and their $20 deposit was refunded.' && stripeCalls(/^POST refunds$/).length === 1);
}
{
  // Stripe won't take the refund: canceled anyway, the owner told to refund by hand
  await seed({ appts: [paidAppt()] });
  S.refundFails = true;
  const r = await R.handleBookingCancel(json('POST', `/bookings/appointments/${paidAppt().id}/cancel`, {}), SITE, paidAppt().id, OWNER, {});
  await quiet();
  const rb = await out(r);
  ok('refund refused: the booking is canceled, the deposit marked to refund by hand, the owner told how', r.status === 200 && rb?.data?.deposit === 'refund_failed' && appts()[0].status === 'canceled' && appts()[0].deposit_state === 'refund_failed' && /Refund the deposit by hand/.test(notices(/^depositfail:/)[0]?.headline || '') && /refund it in your Stripe/.test(rb?.data?.message || ''));
  await settle(() => sentTo('lee@customer.example').length === 1);   // the owner's cancel emails after its answer
  ok('refund refused: the customer hears the business will make it', sentTo('lee@customer.example')[0]?.html.includes('The refund didn’t go through by itself, so Marlow Salon will make it.'));
  S.refundFails = false;
  ok('refund refused: the owner’s notice names who and how much', /Lee Park’s booking was canceled and their \$20 deposit should go back to them/.test(notices(/^depositfail:/)[0]?.body || ''));
}
{
  // a no-show keeps it
  const past = paidAppt({ slot_start: new Date(Date.now() - 2 * 3600_000).toISOString(), slot_end: new Date(Date.now() - 3600_000).toISOString(), slot_start_local: localAt(Date.now() - 2 * 3600_000) });
  await seed({ appts: [past] });
  const r = await R.handleBookingMark(SITE, past.id, 'no_show', OWNER, {});
  ok('no-show: marked, and the deposit is kept', r.status === 200 && appts()[0].status === 'no_show' && appts()[0].deposit_state === 'kept' && stripeCalls(/^POST refunds$/).length === 0);
}

// ═══ H · the business's own account ═══
{
  await seed({ appts: [paidAppt()] });
  S.charges.set('ch_Fake312Paid0001', { id: 'ch_Fake312Paid0001', account: ACCT, amount: 2000, amount_refunded: 2000, payment_intent: 'pi_Fake312Paid000001', metadata: { kind: 'booking_deposit' } });
  const r = await hop({ account: ACCT, type: 'charge.refunded', charge: 'ch_Fake312Paid0001' });
  ok('refunded in their own Stripe: the booking says refunded', r.status === 200 && appts()[0].deposit_state === 'refunded');
  S.charges.set('ch_Fake312Part0001', { id: 'ch_Fake312Part0001', account: ACCT, amount: 2000, amount_refunded: 500, payment_intent: 'pi_Fake312Paid000001', metadata: { kind: 'booking_deposit' } });
  appts()[0].deposit_state = 'paid';
  await hop({ account: ACCT, type: 'charge.refunded', charge: 'ch_Fake312Part0001' });
  ok('…and a part refund leaves it as paid', appts()[0].deposit_state === 'paid');
}
{
  await seed();
  const r = await hop({ account: ACCT, type: 'account.application.deauthorized' });
  ok('access taken away in their Stripe: deposits stop, with the reason, and new bookings go through without', r.status === 200 && !!(db.tables.presence_stripe_accounts || [])[0].disconnected_at && (await D.depositsState(SID)).why === 'disconnected');
  const b = await book();
  ok('…a booking after that is made at once, without a deposit', (await out(b))?.data?.status === 'confirmed' && stripeCalls(/checkout/).length === 0);
  await seed({ account: ready({ charges_enabled: false }) });
  S.accounts.set(ACCT, { id: ACCT, charges_enabled: true, details_submitted: true, payouts_enabled: true, livemode: false, settings: { dashboard: { display_name: 'Marlow Salon' } }, requirements: {} });
  await hop({ account: ACCT, type: 'account.updated' });
  ok('account.updated: what Stripe now says is kept', (db.tables.presence_stripe_accounts || [])[0].charges_enabled === true && (await D.depositsState(SID)).on === true);
  const bad = await hop({ account: 'not-an-account', type: 'account.updated' });
  ok('hop: anything but an account id is refused', bad.status === 400);
}

// ═══ I · the webhook: the Connect endpoint's events reach the deposits and nothing else ═══
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function signed(event, secret) {
  const raw = JSON.stringify({ id: `evt_312_${Math.random().toString(36).slice(2)}`, object: 'event', api_version: '2026-05-27.dahlia', livemode: false, created: Math.floor(Date.now() / 1000), ...event });
  const t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
  const log = console.log, err = console.error; console.log = () => {}; console.error = () => {};
  try { return await hook(new Request('https://x/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: raw })); } finally { console.log = log; console.error = err; }
}
{
  await seed();
  const session = { id: 'cs_test_Fake312Hook00000001', object: 'checkout.session', status: 'complete', payment_status: 'paid', metadata: { kind: 'booking_deposit', appointment_id: 'b1000000-0000-4000-8000-000000000301', presence_invoice_id: 'inv-should-never-be-read' } };
  const r = await signed({ type: 'checkout.session.completed', account: ACCT, data: { object: session } }, CONNECT_SECRET);
  ok('webhook: a deposit’s page, signed by the Connect endpoint, goes to the deposits by its ids only', r.status === 200 && forwarded.length === 1 && forwarded[0].secret === SYNC && JSON.stringify(forwarded[0].body) === JSON.stringify({ account: ACCT, type: 'checkout.session.completed', session: session.id }));
  ok('webhook: and nothing else: no invoice is read or written, whatever its notes say', !db.log.some((c) => /presence_invoices|invoices\?|stripe_payments/.test(c.url)));
  forwarded.length = 0;
  const theirs = await signed({ type: 'checkout.session.completed', account: ACCT, data: { object: { id: 'cs_test_TheirOwnShop0000001', object: 'checkout.session', metadata: { presence_invoice_id: 'inv-1' } } } }, CONNECT_SECRET);
  ok('webhook: the business’s other Stripe business is acknowledged and left alone', theirs.status === 200 && forwarded.length === 0 && !db.log.some((c) => /presence_invoices/.test(c.url)));
  for (const [type, object, want] of [['account.updated', { id: ACCT, object: 'account' }, { account: ACCT, type: 'account.updated' }], ['account.application.deauthorized', { id: 'ca_x', object: 'application' }, { account: ACCT, type: 'account.application.deauthorized' }], ['charge.refunded', { id: 'ch_Fake312Hook0001', object: 'charge', metadata: { kind: 'booking_deposit' } }, { account: ACCT, type: 'charge.refunded', charge: 'ch_Fake312Hook0001' }]]) {
    forwarded.length = 0;
    const x = await signed({ type, account: ACCT, data: { object } }, CONNECT_SECRET);
    ok(`webhook: ${type} is handed on the same way`, x.status === 200 && JSON.stringify(forwarded[0]?.body) === JSON.stringify(want), JSON.stringify(forwarded));
  }
  forwarded.length = 0;
  const noAccount = await signed({ type: 'checkout.session.completed', data: { object: session } }, CONNECT_SECRET);
  ok('webhook: from the Connect endpoint without a business’s account: ignored, nothing touched', noAccount.status === 200 && (await noAccount.text()).includes('ignored') && forwarded.length === 0);
  const crossed = await signed({ type: 'checkout.session.completed', account: ACCT, data: { object: session } }, HOOK_SECRET);
  ok('webhook: from the platform endpoint naming a business’s account: ignored, nothing touched', crossed.status === 200 && (await crossed.text()).includes('ignored') && forwarded.length === 0);
  const forged = await signed({ type: 'checkout.session.completed', account: ACCT, data: { object: session } }, 'whsec_someone_else');
  ok('webhook: signed by neither: refused, nothing touched', forged.status === 400 && forwarded.length === 0);
  const plain = await signed({ type: 'customer.created', data: { object: { id: 'cus_x', object: 'customer' } } }, HOOK_SECRET);
  ok('webhook: the platform’s own events still come in as before', plain.status === 200 && forwarded.length === 0);
}

await quiet();
restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ BOOKING DEPOSITS (item 312): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
