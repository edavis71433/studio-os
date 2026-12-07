// ── Builder list item 312, part one: a pay link on a bookable service ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/service_pay_link_312_test.mjs
// A client's site couldn't take money at a booking. Until a business connects its own Stripe,
// a service carries a link where its customers pay (the business's Stripe, Square or PayPal
// payment link), and the confirmation shows it: on the "you're booked" screen, on the customer's
// booking page and in the confirmation email. Never before the business has said yes.
// Part A: the check on a link. Part B: the owner's saves. Part C: a booking, its answer and its
// emails. Part D: the customer's booking page. The database is a fake; every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW } from './clock.mjs';

// builder item 421: a dated suite holds its clock; this one runs on from a Sunday morning, Pacific,
// so the bookings three and four days on are a Wednesday and a Thursday, inside the hours
const restoreClock = pinClock(PINNED_NOW, { ticking: true });
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
const db = installFakePostgrest({ unique: {
  presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed'].includes(r.status) }],
  presence_plan_notices: [['client_id', 'kind', 'period']],
} });
const fake = globalThis.fetch;
const emails = [];
const afterResponse = [];
globalThis.EdgeRuntime = { waitUntil: (p) => afterResponse.push(p) };
const quiet = async () => { while (afterResponse.length) await Promise.race([Promise.allSettled(afterResponse.splice(0)), new Promise((r) => setTimeout(r, 20_000))]); };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (!u.startsWith('https://db.test/')) return new Response('nope', { status: 404 });
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/booking.ts`);
const R = await import(`${P}/routes/booking.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const { wallToUtc, utcToWall, wallString } = await import(`${P}/lib/zoned_time.ts`);

const SID = '5e000000-0000-4000-8000-000000000312';
const CLIENT = 'c1000000-0000-4000-8000-000000000312';
const CUT = 'a1000000-0000-4000-8000-000000000312';
const COLOR = 'a1000000-0000-4000-8000-000000000313';
const APPT = 'b1000000-0000-4000-8000-000000000312';
const LA = 'America/Los_Angeles';
const FN = 'https://db.test/functions/v1/presence';
const PAY = 'https://buy.stripe.com/test_Haircut?ref=site&x=1';
const localAt = (ms) => wallString(utcToWall(ms, LA));
const day = (n) => localAt(Date.now() + n * 86400_000).slice(0, 10);
const instant = (local) => new Date(wallToUtc(Date.parse(local + ':00Z'), LA)).toISOString();
const D3 = day(3), D4 = day(4);
const HOURS = Array.from({ length: 7 }, () => [{ start: '09:00', end: '17:00' }]);
const appt = (over = {}) => {
  const local = over.slot_start_local || `${D3}T10:00`;
  return { id: APPT, site_id: SID, type_id: CUT, type_name: 'Haircut', contact_id: null, slot_start: instant(local), slot_end: new Date(Date.parse(instant(local)) + 3600_000).toISOString(), slot_start_local: local, duration_min: 60, timezone: LA, price_cents: 4000, customer_name: 'Sam Rivera', customer_email: 'sam@customer.example', customer_phone: '', note: '', status: 'confirmed', source: 'website', created_at: '2026-11-08T12:00:00.000Z', updated_at: '2026-11-08T12:00:00.000Z', canceled_at: null, ...over };
};
const seed = async (o = {}) => {
  await quiet();
  db.reset({
    presence_sites: [{ id: SID, client_id: CLIENT, status: 'ready', custom_domain: 'salon.example', netlify_site_id: 'nf-1', last_published_at: '2026-11-01T00:00:00Z' }],
    presence_identity: [{ site_id: SID, business_name: 'Marlow Salon', email: 'hello@salon.example', phone: '(555) 123-4567' }],
    presence_locations: [{ site_id: SID, address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', phone: '' }],
    presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: HOURS, closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: LA, auto_confirm: o.autoConfirm ?? true }],
    presence_appointment_types: [
      { id: CUT, site_id: SID, name: 'Haircut', duration_min: 60, price_cents: 4000, description: '', active: true, sort_order: 0, deleted_at: null, pay_url: o.payUrl ?? PAY },
      { id: COLOR, site_id: SID, name: 'Color', duration_min: 60, price_cents: 9000, description: '', active: true, sort_order: 1, deleted_at: null, pay_url: '' },
    ],
    presence_appointments: o.appts || [],
    presence_plan_notices: [],
  });
  emails.length = 0;
};
const ip = { 'x-forwarded-for': '203.0.113.12' };
const get = (path) => new Request(`${FN}${path}`, { headers: ip });
const post = (path, b) => new Request(`${FN}${path}`, { method: 'POST', headers: { ...ip, 'content-type': 'application/json' }, body: JSON.stringify(b) });
const json = (method, b) => new Request(`${FN}/bookings/types`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const out = async (r) => { try { return await r.json(); } catch { return null; } };
const settle = async (check, ms = 10_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (check()) return true; await new Promise((r) => setTimeout(r, 15)); } return check(); };
const sentTo = (addr) => emails.filter((e) => e.to === addr || (Array.isArray(e.to) && e.to.includes(addr)));
const type = (id) => (db.tables.presence_appointment_types || []).find((t) => t.id === id);
const SITE = { id: SID, client_id: CLIENT };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@salon.example', jwt: 'x' };
const book = (b) => R.handleBookingCreate(post(`/book/${SID}`, { type_id: CUT, slot_start: `${D4}T15:00`, name: 'Lee Park', email: 'lee@customer.example', phone: '', note: '', _hp: '', ...b }), SID, {});

// ═══ A · the check on a link ═══
{
  const good = B.payLinkCheck('  https://buy.stripe.com/test_abc  ');
  ok('check: a Stripe payment link is kept, trimmed, with where it goes', good.ok && good.url === 'https://buy.stripe.com/test_abc' && good.host === 'buy.stripe.com', JSON.stringify(good));
  const pp = B.payLinkCheck('https://www.paypal.com/paypalme/marlow');
  ok('check: "www." is left off the name the customer is shown', pp.ok && pp.host === 'paypal.com');
  ok('check: nothing is fine (no link)', JSON.stringify(B.payLinkCheck('')) === JSON.stringify({ ok: true, url: '', host: '' }) && B.payLinkCheck(null).ok && B.payLinkCheck(undefined).ok);
  const refused = ['http://buy.stripe.com/x', 'javascript:alert(1)', 'buy.stripe.com/x', 'https://user:pw@pay.example/x', 'https://127.0.0.1/pay', 'https://localhost/pay', 'https://pay/x', 'https://pay.example/a b', 'https://pay.example/"><script>', `https://pay.example/${'x'.repeat(500)}`, 'ftp://pay.example/x', 'https://[::1]/x'];
  const bad = refused.filter((x) => B.payLinkCheck(x).ok);
  ok('check: anything but a plain https:// address with a real name is refused', bad.length === 0, bad.join(' | '));
  const said = B.payLinkCheck('http://pay.example');
  ok('check: and the owner is told what a pay link looks like', !said.ok && said.error === B.PAY_URL_SAY && /https:\/\//.test(said.error));
  const kept = B.normalizeAppointmentType({ name: 'Cut', duration_min: 30, pay_url: 'http://old.example/pay' });
  ok('a service whose stored link no longer passes keeps working, without the link', kept.ok && kept.type.name === 'Cut' && kept.type.pay_url === undefined);
  const withLink = B.normalizeAppointmentType({ name: 'Cut', duration_min: 30, pay_url: PAY });
  ok('…and one that passes carries it', withLink.ok && withLink.type.pay_url === PAY);
}

// ═══ B · the owner's saves ═══
{
  await seed();
  const made = await R.handleBookingTypeCreate(json('POST', { name: 'Beard trim', duration_min: 20, pay_url: 'https://square.link/u/BeArD' }), SITE, OWNER, {});
  const m = (await out(made))?.data || {};
  const row = (db.tables.presence_appointment_types || []).find((t) => t.name === 'Beard trim');
  ok('save: a new service keeps its pay link', made.status === 201 && row?.pay_url === 'https://square.link/u/BeArD' && m.pay_url === 'https://square.link/u/BeArD' && m.pay_host === 'square.link', JSON.stringify(m));
  const before = (db.tables.presence_appointment_types || []).length;
  const refused = await R.handleBookingTypeCreate(json('POST', { name: 'Shave', duration_min: 20, pay_url: 'http://pay.example/x' }), SITE, OWNER, {});
  const rb = await out(refused);
  ok('save: a link that isn’t https:// is refused, the service isn’t made, and the owner is told why', refused.status === 422 && rb?.field === 'pay_url' && rb?.message === B.PAY_URL_SAY && (db.tables.presence_appointment_types || []).length === before);
  const plain = await R.handleBookingTypeCreate(json('POST', { name: 'Wash', duration_min: 15 }), SITE, OWNER, {});
  ok('save: a service with no link is made as before, with none', plain.status === 201 && (db.tables.presence_appointment_types || []).find((t) => t.name === 'Wash')?.pay_url === undefined);

  const kept = await R.handleBookingTypeUpdate(json('PATCH', { name: 'Haircut', duration_min: 45, price_cents: 4500 }), SITE, CUT, OWNER, {});
  ok('save: a change that doesn’t name the link (an editor from before it) keeps the link', kept.status === 200 && type(CUT).pay_url === PAY && type(CUT).duration_min === 45);
  const moved = await R.handleBookingTypeUpdate(json('PATCH', { name: 'Haircut', duration_min: 45, pay_url: 'https://checkout.square.site/buy/NEW' }), SITE, CUT, OWNER, {});
  ok('save: a new link replaces the old', moved.status === 200 && type(CUT).pay_url === 'https://checkout.square.site/buy/NEW' && (await out(moved))?.data?.pay_host === 'checkout.square.site');
  const bad = await R.handleBookingTypeUpdate(json('PATCH', { name: 'Haircut', duration_min: 45, pay_url: 'javascript:alert(1)' }), SITE, CUT, OWNER, {});
  ok('save: a bad link in a change is refused and the old one stays', bad.status === 422 && type(CUT).pay_url === 'https://checkout.square.site/buy/NEW');
  const cleared = await R.handleBookingTypeUpdate(json('PATCH', { name: 'Haircut', duration_min: 45, pay_url: '' }), SITE, CUT, OWNER, {});
  ok('save: an emptied box takes the link off', cleared.status === 200 && type(CUT).pay_url === '');
  await seed();
  const list = (await out(await R.handleBookingTypesList(SITE, {})))?.data?.types || [];
  const cut = list.find((t) => t.id === CUT), color = list.find((t) => t.id === COLOR);
  ok('list: each service says whether it has a link and where it goes', cut?.pay_url === PAY && cut?.pay_host === 'buy.stripe.com' && color?.pay_url === '' && color?.pay_host === '', JSON.stringify(list));
}

// ═══ C · a booking, its answer and its emails ═══
{
  await seed({ autoConfirm: true });
  const r = await book();
  const d = (await out(r))?.data || {};
  ok('booked: a confirmed booking’s answer carries the pay link, its words and where it goes', r.status === 200 && d.status === 'confirmed' && d.pay?.url === PAY && d.pay?.label === 'Pay online' && d.pay?.host === 'buy.stripe.com', JSON.stringify(d.pay));
  ok('booked: and the screen’s words say it can be paid now', /^You’re booked for Haircut — .+\. A confirmation is on its way to .+\. You can pay online now\.$/.test(d.message || ''), d.message);
  await settle(() => sentTo('lee@customer.example').length === 1);
  const c = sentTo('lee@customer.example')[0];
  ok('email: the confirmation has a Pay online button to the link, written safely', c?.subject === 'Your booking is confirmed — Haircut' && c.html.includes(`href="https://buy.stripe.com/test_Haircut?ref=site&amp;x=1"`) && c.html.includes('>Pay online</a>'), c?.html);
  ok('email: and says where it goes', c?.html.includes('The link opens buy.stripe.com, where Marlow Salon takes payments.'));
  ok('email: the pay button comes before the calendar and change lines', c && c.html.indexOf('>Pay online</a>') < c.html.indexOf('Add it to your calendar:'));
}
{
  await seed({ autoConfirm: true });
  const r = await book({ type_id: COLOR });
  const d = (await out(r))?.data || {};
  await settle(() => sentTo('lee@customer.example').length === 1);
  const c = sentTo('lee@customer.example')[0];
  ok('no link: a service without one books as before, with no pay words anywhere', r.status === 200 && d.pay === undefined && !/pay online/i.test(d.message || '') && !!c && !/Pay online|takes payments/.test(c.html));
}
{
  await seed({ autoConfirm: false });
  const r = await book();
  const d = (await out(r))?.data || {};
  ok('request: a booking waiting for the owner’s yes shows no pay link yet', r.status === 200 && d.status === 'pending' && d.pay === undefined);
  ok('request: it says the link comes with the confirmation', /You’ll get an email at .+ once it’s confirmed, with a link to pay online\.$/.test(d.message || ''), d.message);
  await settle(() => sentTo('lee@customer.example').length === 1);
  const req = sentTo('lee@customer.example')[0];
  ok('request: the "we got your request" email has no pay link', req?.subject === 'We got your booking request — Haircut' && !req.html.includes('Pay online'));
  const made = (db.tables.presence_appointments || []).find((a) => a.customer_email === 'lee@customer.example');
  emails.length = 0;
  const yes = await R.handleBookingConfirm(SITE, made.id, OWNER, {});
  await settle(() => sentTo('lee@customer.example').length === 1);
  const conf = sentTo('lee@customer.example')[0];
  ok('request: once the owner confirms, the confirmation carries the pay link', yes.status === 200 && conf?.subject === 'Your booking is confirmed — Haircut' && conf.html.includes('>Pay online</a>') && conf.html.includes('buy.stripe.com/test_Haircut'));
}
{
  // the owner fixed the link after the booking was made: the confirmation sends the fixed one
  await seed({ autoConfirm: false, appts: [appt({ status: 'pending' })] });
  type(CUT).pay_url = 'https://buy.stripe.com/test_Fixed';
  await R.handleBookingConfirm(SITE, APPT, OWNER, {});
  await settle(() => sentTo('sam@customer.example').length === 1);
  ok('confirm: the link as it is now goes out, not as it was when booked', sentTo('sam@customer.example')[0]?.html.includes('https://buy.stripe.com/test_Fixed'));
}
{
  // a link that a hand edit in the database broke is never sent
  await seed({ autoConfirm: true, payUrl: 'http://not-safe.example/pay' });
  const r = await book();
  const d = (await out(r))?.data || {};
  await settle(() => sentTo('lee@customer.example').length === 1);
  ok('a stored link that doesn’t pass the check is never shown or sent', r.status === 200 && d.pay === undefined && !/pay online/i.test(d.message || '') && !sentTo('lee@customer.example')[0]?.html.includes('not-safe.example'));
}
{
  // moved by the customer: the note about the new time doesn't ask for money again
  await seed({ autoConfirm: true, appts: [appt()] });
  const T = await BL.manageToken(APPT);
  const mv = await R.handleManagePost(post('/book/manage', { t: T, action: 'move', slot: `${D3}T13:00` }), {});
  await quiet();
  await settle(() => sentTo('sam@customer.example').length === 1);
  const note = sentTo('sam@customer.example')[0];
  ok('moved: the "your booking has moved" email has no pay button', mv.status === 200 && note?.subject === 'Your booking has moved — Haircut' && !note.html.includes('Pay online'));
}

// ═══ D · the customer's booking page ═══
{
  await seed({ appts: [appt(), appt({ id: 'b1000000-0000-4000-8000-000000000399', slot_start_local: `${D3}T12:00`, status: 'pending', customer_email: 'kim@customer.example' })] });
  const view = async (id) => (await out(await R.handleManageGet(get(`/book/manage?t=${encodeURIComponent(await BL.manageToken(id))}`), {})))?.data || {};
  const v = await view(APPT);
  ok('page: a confirmed upcoming booking’s page carries the pay link', v.status === 'confirmed' && v.pay?.url === PAY && v.pay?.label === 'Pay online' && v.pay?.host === 'buy.stripe.com', JSON.stringify(v.pay));
  const w = await view('b1000000-0000-4000-8000-000000000399');
  ok('page: one still waiting for the owner’s yes doesn’t', w.status === 'pending' && w.pay === null);
  (db.tables.presence_appointments || []).find((a) => a.id === APPT).status = 'canceled';
  const x = await view(APPT);
  ok('page: nor does a canceled one', x.state === 'canceled' && x.pay === null);
}

await quiet();
restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ SERVICE PAY LINK (item 312): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
