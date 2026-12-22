// ── Builder item 969 (F837): a press on Bookings is answered with the booking as it stands ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/bookings_in_place_969_test.mjs
//
// The Bookings page read its three lists again after every Confirm, Cancel, Move and Add, since the answers didn't say
// how the booking stood. Each answer carries it now, as the list shows it, and so does a refusal: somebody else
// confirmed it, or the customer canceled, a moment before. Real handlers on the shared in-memory PostgREST; every email
// is captured, never sent. Fake names only. (The page's half: tests/e2e/bookings-in-place-969.spec.ts.)
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-22T19:00:00.000Z';   // 11 AM on a Tuesday in Los Angeles
const restore = pinClock(NOW);
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('LINK_SECRET', 'test-link-root-0123456789abcdef');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const db = installFakePostgrest({ unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const pg = globalThis.fetch;
const emails = [], afterResponse = [];
globalThis.EdgeRuntime = { waitUntil: (p) => afterResponse.push(p) };
const settle = async () => { while (afterResponse.length) await Promise.allSettled(afterResponse.splice(0)); };
const jres = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body || '{}')); emails.push({ to: [].concat(b.to)[0], subject: String(b.subject || '') }); return jres({ id: `e${emails.length}` }); }
  if (u.startsWith('https://api.resend.com/')) return jres({ data: [] });
  if (u.includes('/rest/v1/rpc/rate_hit')) return jres(true);
  return pg(url, init);
};
const R = await import('../../supabase/functions/presence/routes/booking.ts');

const LA = 'America/Los_Angeles', SID = '5e000000-0000-4000-8000-000000000969', CLIENT = 'c1000000-0000-4000-8000-000000000969', TYPE = 'a1000000-0000-4000-8000-000000000969';
const SITE = { id: SID, client_id: CLIENT, status: 'live', edition: 'presence' }, OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@salon.example', jwt: 'x' };
const HOURS = Array.from({ length: 7 }, () => [{ start: '08:00', end: '20:00' }]);
const idOf = (n) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** The nth booking: n days from now at 10 AM. A deposit it paid, with what only the server may know of it. */
const appt = (n, over = {}) => ({ id: idOf(n), site_id: SID, type_id: TYPE, type_name: 'Haircut', slot_start: `2026-12-${22 + n}T18:00:00+00:00`, slot_end: `2026-12-${22 + n}T19:00:00+00:00`, slot_start_local: `2026-12-${22 + n}T10:00`, duration_min: 60, timezone: LA, status: 'pending', source: 'website',
  customer_name: `Pat ${n}`, customer_email: `pat${n}@customer.example`, customer_phone: '', note: '', price_cents: 6000, canceled_at: null, created_at: '2026-12-01T00:00:00+00:00', updated_at: '2026-12-01T00:00:00+00:00', deposit_cents: null, deposit_state: '', ...over });
const MONEY = { deposit_cents: 2000, deposit_state: 'paid', deposit_payment: 'pi_Fake969Paid000001', deposit_account: 'acct_Fake969', deposit_session: 'cs_Fake969' };
const world = (appts) => { db.reset({
  presence_sites: [SITE], clients: [{ id: CLIENT, name: 'Marlow Salon', email: 'owner@salon.example' }],
  presence_identity: [{ site_id: SID, business_name: 'Marlow Salon', email: 'owner@salon.example' }],
  presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: HOURS, closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 60, timezone: LA, auto_confirm: false }],
  presence_appointment_types: [{ id: TYPE, site_id: SID, name: 'Haircut', duration_min: 60, price_cents: 6000, description: '', active: true, sort_order: 0, deleted_at: null }],
  presence_appointments: appts, presence_plan_notices: [], presence_contacts: [] }); emails.length = 0; };
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const post = (path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', body: JSON.stringify(body) });
const confirm = async (n) => res(await R.handleBookingConfirm(SITE, idOf(n), OWNER, {}));
const cancel = async (n) => res(await R.handleBookingCancel(post('/x/cancel', {}), SITE, idOf(n), OWNER, {}));
const move = async (n, slot) => res(await R.handleOwnerBookingMove(post('/x/move', { slot, tell: false }), SITE, idOf(n), OWNER, {}));
const given = (r) => r.body?.data?.appointment || {};
/** The booking as the list of upcoming ones has it now. */
const listed = async (id) => (await res(await R.handleBookingAppointments(new Request('https://x.test/bookings/appointments'), SITE, {}))).body.data.appointments.find((a) => a.id === id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ═══ a yes carries the booking, as the list has it ═══
world([appt(1), appt(2, { status: 'confirmed', ...MONEY })]);
let r = await confirm(1); await settle();
ok('A1: Confirm answers with the booking, as the list has it', r.status === 200 && r.body.data.status === 'confirmed' && given(r).status === 'confirmed' && given(r).when === 'Wednesday, Dec 23 at 10:00 AM' && same(given(r), await listed(idOf(1))), JSON.stringify(r.body));
ok('A2: and the customer is emailed once', emails.length === 1 && emails[0].to === 'pat1@customer.example', JSON.stringify(emails));
r = await move(2, '2026-12-26T15:00'); await settle();
ok('A3: Move answers with the booking at its new time, its deposit in words', r.status === 200 && given(r).slot_start_local === '2026-12-26T15:00' && given(r).deposit_text === '$20 deposit paid' && same(given(r), await listed(idOf(2))), JSON.stringify(r.body));
ok('A4: and never with the payment, its page or the business’s account', !/pi_Fake|acct_Fake|cs_Fake|deposit_payment|deposit_session|deposit_account/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await res(await R.handleOwnerBookingCreate(post('/bookings/appointments', { type_id: TYPE, slot: '2026-12-28T09:00', name: 'Sam Lee', email: '', phone: '(818) 555-0100', tell: false }), SITE, OWNER, {})); await settle();
ok('A5: Add a booking answers with it too', r.status === 201 && given(r).customer_name === 'Sam Lee' && given(r).type_name === 'Haircut' && same(given(r), await listed(given(r).id)), JSON.stringify(r.body));
r = await cancel(1); await settle();
ok('A6: Cancel answers with it canceled', r.status === 200 && r.body.data.status === 'canceled' && given(r).status === 'canceled' && given(r).customer_name === 'Pat 1', JSON.stringify(r.body));
world([appt(1, { status: 'held', deposit_cents: 2000, deposit_state: 'due', hold_until: '2026-12-22T19:30:00+00:00' })]);
r = await cancel(1); await settle();
ok('A7: a time held for a deposit nobody paid is let go, and its row stops waiting for the money', r.status === 200 && given(r).status === 'canceled' && given(r).deposit_text === '$20 deposit not paid' && db.tables.presence_appointments[0].status === 'canceled' && !emails.length, JSON.stringify(r.body));

// ═══ a no says how it stands ═══
world([appt(1, { status: 'confirmed' }), appt(2, { status: 'canceled' }), appt(3, { status: 'held', ...MONEY, deposit_state: 'due' }), appt(4, { status: 'completed' })]);
r = await confirm(1);
ok('B1: confirmed already (two people, or an answer that was lost): said, with the booking, and nobody is emailed again', r.status === 409 && r.body.message === 'This booking is already confirmed.' && given(r).status === 'confirmed' && (await settle(), emails.length === 0), JSON.stringify(r.body));
r = await confirm(2);
ok('B2: the customer canceled a moment before: said, with the booking', r.status === 409 && r.body.message === 'This booking was already canceled.' && given(r).status === 'canceled', JSON.stringify(r.body));
r = await cancel(2);
ok('B3: and Cancel says the same', r.status === 409 && r.body.message === 'This booking was already canceled.' && given(r).status === 'canceled', JSON.stringify(r.body));
r = await confirm(3);
ok('B4: a time held for its deposit isn’t confirmed by hand', r.status === 409 && r.body.message === 'This time is only held until its deposit is paid.' && given(r).status === 'held', JSON.stringify(r.body));
r = await cancel(4);
ok('B5: one that has been isn’t canceled: the page says where it is', r.status === 409 && r.body.message === 'This booking has been. How it went is under Past appointments.', JSON.stringify(r.body));
r = await move(2, '2026-12-28T10:00');
ok('B6: a canceled one can’t be moved, and its row is told so', r.status === 409 && r.body.error === 'not_open' && given(r).status === 'canceled', JSON.stringify(r.body));
r = await confirm(99);
ok('B7: one that isn’t on this site is not found', r.status === 404 && !r.body.data, JSON.stringify(r.body));
ok('B8: and not one of them changed a booking', db.tables.presence_appointments.map((a) => a.status).join() === 'confirmed,canceled,held,completed', db.tables.presence_appointments.map((a) => a.status).join());
// what it is now can't be read: that is said, never "it isn't there"
db.failMethod.set('presence_appointments', 'GET');
{
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {};
  r = await confirm(2);
  console.error = e; console.warn = w;
}
db.failMethod.clear();
ok('B9: when the booking can’t be read, it says try again, never that there is none', r.status === 502 && r.body.error === 'try_again' && /Try again in a moment/.test(r.body.message), JSON.stringify(r));

restore?.();
const passed = results.filter(Boolean).length;
console.log(`\n════ BOOKINGS IN PLACE (builder item 969, F837): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
