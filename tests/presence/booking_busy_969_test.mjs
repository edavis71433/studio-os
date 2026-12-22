// ── Bookings: a busy moment is never "needs a one-time database update" ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_busy_969_test.mjs
// Builder items 677 and 969, finding F827 (review of Dec 13 2026). Any read or save that failed in the owner's booking
// screens was told as a missing database step. The Bookings page turns that answer into "Online booking isn't switched
// on yet. Your studio turns it on once", and ticking "Can be booked online" takes it as a database without the link, and
// makes a second, unlinked service. Only an answer that says the table or the column isn't there is that; anything else
// is worth trying again. Drives the real routes on the pretend database, made to refuse as the real one does.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const restore = pinClock('2026-12-22T18:00:00Z');
for (const k of ['RESEND_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_CONNECT']) Deno.env.delete(k);
const db = installFakePostgrest();
const B = await import('../../supabase/functions/presence/routes/booking.ts');
const { isReadFailed } = await import('../../supabase/functions/presence/lib/db.ts');

const SITE = '96900000-0000-4000-8000-000000000001', TYPE = '96900000-0000-4000-8000-0000000000a1', OFF = '96900000-0000-4000-8000-0000000000b1', OFF2 = '96900000-0000-4000-8000-0000000000b2', APPT = '96900000-0000-4000-8000-0000000000d1';
const site = { id: SITE, client_id: '96900000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence' };
const P = { kind: 'client', userId: '96900000-0000-4000-8000-0000000000e1', email: 'owner@bakery.example' };
const seed = () => db.reset({
  presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', timezone: 'America/Los_Angeles' }],
  presence_offerings: [{ id: OFF, site_id: SITE, name: 'Haircut', price_text: '$40', sort_order: 0, deleted_at: null }, { id: OFF2, site_id: SITE, name: 'Shave', price_text: '$20', sort_order: 1, deleted_at: null }],
  presence_appointment_types: [{ id: TYPE, site_id: SITE, offering_id: OFF, name: 'Haircut', duration_min: 60, price_cents: 4000, description: '', active: true, sort_order: 0, deleted_at: null }],
  presence_appointments: [{ id: APPT, site_id: SITE, type_id: TYPE, type_name: 'Haircut', slot_start: '2026-12-28T18:00:00Z', slot_start_local: '2026-12-28T10:00', duration_min: 60, timezone: 'America/Los_Angeles', status: 'pending', customer_name: 'Jo', customer_email: '' }],
});
const send = (method, body) => new Request('http://stub.local/x', { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const SERVICE = { name: 'Haircut', duration_min: 45, price_cents: 4000, description: '', active: true };
// every place the owner's booking screens can be refused: what, the table and method the database refuses, the press
const PLACES = [
  ['the booking settings, opened', 'presence_booking_settings', 'GET', () => B.handleBookingSettingsGet(site, {})],
  ['the booking settings, saved', 'presence_booking_settings', 'POST', () => B.handleBookingSettingsPut(send('PUT', { enabled: true, weekly: {} }), site, P, {})],
  ['the services, listed', 'presence_appointment_types', 'GET', () => B.handleBookingTypesList(site, {})],
  ['a service, added', 'presence_appointment_types', 'POST', () => B.handleBookingTypeCreate(send('POST', SERVICE), site, P, {})],
  ['a service, changed', 'presence_appointment_types', 'PATCH', () => B.handleBookingTypeUpdate(send('PATCH', SERVICE), site, TYPE, P, {})],
  ['a service, removed', 'presence_appointment_types', 'PATCH', () => B.handleBookingTypeDelete(site, TYPE, P, {})],
  ['“Can be booked online”: the service couldn’t be read', 'presence_offerings', 'GET', () => B.handleOfferingBooking(send('PUT', { bookable: true }), site, OFF, P, {})],
  ['“Can be booked online”: its link couldn’t be read', 'presence_appointment_types', 'GET', () => B.handleOfferingBooking(send('PUT', { bookable: true }), site, OFF, P, {})],
  ['“Can be booked online”, ticked', 'presence_appointment_types', 'POST', () => B.handleOfferingBooking(send('PUT', { bookable: true }), site, OFF2, P, {})],
  ['“Can be booked online”, unticked', 'presence_appointment_types', 'PATCH', () => B.handleOfferingBooking(send('PUT', { bookable: false }), site, OFF, P, {})],
  ['the bookings, listed', 'presence_appointments', 'GET', () => B.handleBookingAppointments(new Request('http://stub.local/bookings/appointments'), site, {})],
  ['a booking, confirmed', 'presence_appointments', 'PATCH', () => B.handleBookingConfirm(site, APPT, P, {})],
  ['a booking, canceled', 'presence_appointments', 'PATCH', () => B.handleBookingCancel(send('POST', {}), site, APPT, P, {})],
];
const STEP = /database (update|step)|switched on/;
const ask = async (press) => { const r = await press(); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
for (const [what, table, method, press] of PLACES) {
  seed(); db.failMethod.set(table, method);
  const seeded = Object.keys(db.tables), now = () => JSON.stringify(seeded.map((t) => db.tables[t])), before = now(), r = await ask(press);
  ok(`busy, ${what}: it says to try again, not that a database step is missing`, r.status === 502 && !STEP.test(r.message || '') && /Try again/.test(r.message || ''), JSON.stringify(r).slice(0, 220));
  if (now() !== before) ok(`busy, ${what}: nothing was changed`, false);
}
// a database that really hasn't had the step says so, as before
const inner = globalThis.fetch;
const older = (table, col) => { globalThis.fetch = (url, init = {}) => {
  const u = String(url), wrote = (init.method || 'GET') !== 'GET';
  if (!u.includes(`/rest/v1/${table}`)) return inner(url, init);
  const [status, code, message] = col ? [400, wrote ? 'PGRST204' : '42703', `column ${table}.${col} does not exist`] : [404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`];
  return Promise.resolve(new Response(JSON.stringify({ code, details: null, hint: null, message }), { status, headers: { 'Content-Type': 'application/json' } }));
}; };
for (const [what, table, , press] of PLACES.filter((p) => !/its link/.test(p[0]) && p[1] !== 'presence_offerings' && p[2] !== 'PATCH' && p[0] !== '“Can be booked online”, ticked' && p[1] !== 'presence_appointments')) {
  seed(); older(table);
  const r = await ask(press);
  globalThis.fetch = inner;
  ok(`a database without the table, ${what}: it still says the step is needed`, r.status === 503 && /one-time database update/.test(r.message || ''), JSON.stringify(r).slice(0, 220));
}
seed(); older('presence_appointment_types', 'pay_url');
const col = await ask(() => B.handleBookingTypeCreate(send('POST', { ...SERVICE, pay_url: 'https://buy.stripe.com/test_abc' }), site, P, {}));
globalThis.fetch = inner;
ok('a table without the column the save names: the step is needed', col.status === 503 && /one-time database update/.test(col.message || ''), JSON.stringify(col).slice(0, 220));
seed(); older('presence_appointment_types', 'offering_id');
const link = await ask(() => B.handleOfferingBooking(send('PUT', { bookable: true }), site, OFF, P, {}));
globalThis.fetch = inner;
ok('a database without the link: ticking says so, so the page adds the service the older way', link.status === 503 && link.error === 'needs_update', JSON.stringify(link).slice(0, 220));
// a booking made by the business reads the settings first: missing is the step, busy is not
seed(); older('presence_booking_settings');
const made = await ask(() => B.handleOwnerBookingCreate(send('POST', { type_id: TYPE, slot: '2026-12-29T10:00', name: 'Jo' }), site, P, {}));
const moved = await ask(() => B.handleOwnerBookingMove(send('POST', { slot: '2026-12-29T10:00' }), site, APPT, P, {}));
globalThis.fetch = inner;
ok('Add a booking and Move, on a database without the settings table: the step is needed', [made, moved].every((r) => r.status === 503 && /one-time database update/.test(r.message || '')), JSON.stringify([made, moved]).slice(0, 300));
seed(); db.failMethod.set('presence_booking_settings', 'GET');
let threw = null;
try { await B.handleOwnerBookingCreate(send('POST', { type_id: TYPE, slot: '2026-12-29T10:00', name: 'Jo' }), site, P, {}); } catch (e) { threw = e; }
ok('…and busy, the read stops there, which the app answers with “try again”', isReadFailed(threw), String(threw));

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ BOOKINGS, A BUSY MOMENT (builder 969, F827): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
