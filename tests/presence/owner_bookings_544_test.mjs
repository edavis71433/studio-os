// ── Builder item 544: the business adds a booking itself, and moves one ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_bookings_544_test.mjs
//
// A salon takes half its bookings by phone: the diary offered times already taken, and a move meant
// cancelling and asking the customer to book again. POST /bookings/appointments adds a confirmed
// booking (any time, never on top of another booking); POST /bookings/appointments/:id/move moves an
// upcoming one and keeps its status. The customer is emailed only when the owner says so. Real
// handlers against the shared in-memory PostgREST; every email is captured, never sent. Fake names.
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('LINK_SECRET', 'test-link-root-0123456789abcdef');
const db = installFakePostgrest({ unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed'].includes(r.status) }] } });
const pg = globalThis.fetch;
const emails = [], afterResponse = [];
globalThis.EdgeRuntime = { waitUntil: (p) => afterResponse.push(p) };
const settle = async () => { while (afterResponse.length) await Promise.allSettled(afterResponse.splice(0)); };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body || '{}')); emails.push({ to: [].concat(b.to)[0], subject: String(b.subject || ''), html: String(b.html || '') }); return new Response(JSON.stringify({ id: 'e' + emails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/')) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return pg(url, init);
};
const R = await import('../../supabase/functions/presence/routes/booking.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SID = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222', TYPE = '33333333-3333-4333-8333-333333333333', OLD = '44444444-4444-4444-8444-444444444444', GONE = '55555555-5555-4555-8555-555555555555';
const LA = 'America/Los_Angeles', HOURS = Array.from({ length: 7 }, () => [{ start: '09:00', end: '17:00' }]);
const SITE = { id: SID, client_id: CLIENT, status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@salon.example', jwt: 'x' };
const appt = (id, slot, over = {}) => ({ id, site_id: SID, type_id: TYPE, type_name: 'Haircut', slot_start_local: slot, duration_min: 60, timezone: LA, status: 'confirmed', customer_name: 'Pat Rivera', customer_email: 'pat@customer.example', customer_phone: null, source: 'website', ...over });
db.reset({
  presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: HOURS, closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: LA, auto_confirm: true }],
  presence_appointment_types: [{ id: TYPE, site_id: SID, name: 'Haircut', duration_min: 60, price_cents: 4000, description: '', active: true, sort_order: 0, deleted_at: null }],
  presence_appointments: [appt(OLD, '2030-03-12T10:00'), appt(GONE, '2030-03-12T14:00', { status: 'canceled' })],
  presence_identity: [{ site_id: SID, business_name: 'Marlow Salon', email: 'owner@salon.example' }],
  presence_contacts: [], presence_plan_notices: [{ client_id: CLIENT, kind: 'booking_reminder', period: `remind:${OLD}:day`, status: 'dismissed' }],
});
const post = (body) => new Request('https://fn.test/functions/v1/presence/bookings/appointments', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

// ═══ the pure overlap ═══
ok('overlap: touching ends are free, any shared minute is not', !R.overlapsAny('2030-03-12T11:00', '2030-03-12T12:00', [{ start: '2030-03-12T10:00', end: '2030-03-12T11:00' }])
  && R.overlapsAny('2030-03-12T10:30', '2030-03-12T11:30', [{ start: '2030-03-12T10:00', end: '2030-03-12T11:00' }]));

// ═══ adding a booking ═══
{
  const clash = await res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-12T10:30', name: 'Sam Lee' }), SITE, OWNER, {}));
  ok('a time on top of another booking is refused, plainly', clash.status === 409 && clash.body?.error === 'slot_taken' && /overlaps another booking/.test(clash.body?.message || ''), JSON.stringify(clash.body));
  const late = await res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-12T18:30', name: 'Sam Lee', email: 'sam@customer.example', phone: '(818) 555-0100', note: 'Took it by phone' }), SITE, OWNER, {}));
  await settle();
  const made = late.body?.data?.appointment;
  ok('a phone booking after the online hours is the owner’s call: added, confirmed, from the owner', late.status === 201 && made?.status === 'confirmed' && made?.source === 'owner' && made?.slot_start_local === '2030-03-12T18:30' && made?.duration_min === 60, JSON.stringify(late.body));
  ok('…its customer becomes a contact, and is emailed the confirmation', db.tables.presence_contacts.some((c) => c.email === 'sam@customer.example') && emails.length === 1 && emails[0].to === 'sam@customer.example' && late.body?.data?.told === true, JSON.stringify(emails.map((e) => [e.to, e.subject])));
  const quiet = await res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-13T09:00', name: 'Ann Cole', email: 'ann@customer.example', tell: false }), SITE, OWNER, {}));
  await settle();
  ok('with "email them" off, nothing is sent', quiet.status === 201 && quiet.body?.data?.told === false && emails.length === 1);
  const noMail = await res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-13T11:00', name: 'Phone Only', phone: '555-0101' }), SITE, OWNER, {}));
  ok('a booking with only a phone is added, and nobody is emailed', noMail.status === 201 && noMail.body?.data?.told === false && emails.length === 1);
  // builder item 654 (live on Greenway, Dec 12): the email, phone and note are NOT NULL; a blank is stored as ''
  // (the pretend server now holds NOT NULL, so a null refuses as the database did: 502 write_failed)
  ok('654: its blank email and note are stored as empty, not null', noMail.body?.data?.appointment?.customer_email === '' && noMail.body?.data?.appointment?.note === '', JSON.stringify(noMail.body?.data?.appointment && { e: noMail.body.data.appointment.customer_email, n: noMail.body.data.appointment.note }));
  const bare = await res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-13T15:00', name: 'Walk In' }), SITE, OWNER, {}));
  ok('654: a booking with no email, phone or note saves too, and nobody is emailed', bare.status === 201 && bare.body?.data?.told === false && bare.body?.data?.appointment?.customer_phone === '' && emails.length === 1, JSON.stringify(bare.body));
  const caps = await res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-13T13:00', name: 'Sam Lee', email: 'Sam@Customer.Example', tell: false }), SITE, OWNER, {}));
  ok('the same customer in other capitals stays one contact, stored lower-cased (item 110)', caps.status === 201 && db.tables.presence_contacts.length === 2 && db.tables.presence_contacts.filter((c) => c.email === 'sam@customer.example').length === 1 && caps.body?.data?.appointment?.customer_email === 'sam@customer.example', JSON.stringify(db.tables.presence_contacts.map((c) => c.email)));
  const bad = await Promise.all([
    res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '', name: 'X' }), SITE, OWNER, {})),
    res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-14T09:00', name: '' }), SITE, OWNER, {})),
    res(await R.handleOwnerBookingCreate(post({ type_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', slot: '2030-03-14T09:00', name: 'X' }), SITE, OWNER, {})),
    res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2030-03-14T09:00', name: 'X', email: 'not-an-email' }), SITE, OWNER, {})),
    res(await R.handleOwnerBookingCreate(post({ type_id: TYPE, slot: '2020-01-06T10:00', name: 'X' }), SITE, OWNER, {})),
  ]);
  ok('no time, no name, another site’s service or a broken email are each said plainly', bad[0].status === 400 && bad[1].status === 400 && bad[2].status === 404 && bad[3].status === 400, bad.map((b) => b.status).join(','));
  ok('a time already gone is refused, plainly', bad[4].status === 400 && bad[4].body?.error === 'past_slot' && /already passed/.test(bad[4].body?.message || ''), JSON.stringify(bad[4].body));
}

// ═══ moving a booking ═══
{
  const mv = (id, body) => R.handleOwnerBookingMove(new Request(`https://fn.test/functions/v1/presence/bookings/appointments/${id}/move`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), SITE, id, OWNER, {});
  const gone = await res(await mv(OLD, { slot: '2020-01-06T10:00' }));
  ok('a move to a time already gone is refused', gone.status === 400 && gone.body?.error === 'past_slot');
  const onto = await res(await mv(OLD, { slot: '2030-03-12T18:00' }));
  ok('a move onto another booking is refused', onto.status === 409 && onto.body?.error === 'slot_taken');
  emails.length = 0;
  const moved = await res(await mv(OLD, { slot: '2030-03-12T15:00' }));
  await settle();
  const row = db.tables.presence_appointments.find((a) => a.id === OLD);
  ok('a move to a free time: the booking keeps its status, at its new time', moved.status === 200 && row.slot_start_local === '2030-03-12T15:00' && row.status === 'confirmed', JSON.stringify(moved.body));
  ok('…the customer is emailed the new time, and the old time’s reminders are forgotten', emails.length === 1 && emails[0].to === 'pat@customer.example' && !db.tables.presence_plan_notices.some((n) => n.period === `remind:${OLD}:day`), JSON.stringify(emails.map((e) => e.subject)));
  const own = await res(await mv(OLD, { slot: '2030-03-12T15:30' }));
  ok('a booking may move onto part of its own time', own.status === 200);
  const same = await res(await mv(OLD, { slot: '2030-03-12T15:30' }));
  ok('the same time again is said, not saved', same.status === 400 && same.body?.error === 'same_slot');
  const canceled = await res(await mv(GONE, { slot: '2030-03-15T10:00' }));
  ok('a canceled booking can’t be moved', canceled.status === 409 && canceled.body?.error === 'not_open');
  const nobody = await res(await mv('66666666-6666-4666-8666-666666666666', { slot: '2030-03-15T10:00' }));
  ok('a booking that isn’t on this site is not found', nobody.status === 404);
  await settle(); emails.length = 0;   // the move before sent its own email first
  const silent = await res(await mv(OLD, { slot: '2030-03-16T10:00', tell: false }));
  await settle();
  ok('with "email them" off, a move sends nothing', silent.status === 200 && silent.body?.data?.told === false && emails.length === 0);
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ THE OWNER ADDS AND MOVES BOOKINGS, ITEM 544: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
