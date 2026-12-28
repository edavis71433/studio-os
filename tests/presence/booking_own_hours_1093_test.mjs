// ── Builder item 1093: Bookings' own hours lose nothing ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_own_hours_1093_test.mjs
// Part A: hours typed in Bookings where every opening has a slip in it (9 AM to 9 AM) were saved empty, and bookings quietly
// went over to the business's own hours. The hours stay as they were now, the rest of the card is saved, and the owner reads
// which day has the slip; with every day closed there they read what bookings follow. Two openings a day are kept and offered
// (the form that lost the second one is held by tests/e2e/booking-hours-978.spec.ts).
// Part B: after the owner picks another time zone, bookings made before are compared at the moment they really are, not at
// the hour their own clock showed. Everything runs on the stand-in database. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z');   // Monday Jan 4 2027, 10 am in Burbank, 1 pm in New York

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('RESEND_KEY', 'test-resend-key');    // every email is caught below
for (const k of ['STRIPE_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET', 'OPS_ALERT_EMAIL']) Deno.env.delete(k);
const LA = 'America/Los_Angeles', NY = 'America/New_York';
// the database's two rules (0383: the same start, as written; 0560: no two that share a minute) are the first one's stand-in
const db = installFakePostgrest({ notNull: true, parts: true,
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const fake = globalThis.fetch;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let road = null, asked = [], mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), path = decodeURIComponent(u.split('/rest/v1/')[1] || ''), method = (init.method || 'GET').toUpperCase();
  if (path.startsWith('rpc/rate_hit')) return answer(true);
  if (u.startsWith('https://api.resend.com/')) { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'e1' }); }
  if (path) asked.push(`${method} ${path}`);
  return (path && road && road(path, method)) || fake(url, init);
};
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };
const settled = async () => { while (later.length) await Promise.allSettled(later.splice(0)); };

const P = '../../supabase/functions/presence';
const R = await import(`${P}/routes/booking.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const FC = await import(`${P}/lib/form_check.ts`);

const SITE = '5e000000-0000-4000-8000-000000001093', TYPE = 'a1000000-0000-4000-8000-000000001093', CLIENT = 'c1000000-0000-4000-8000-000000001093';
const MON = '2027-01-11', TUE = '2027-01-12', WED = '2027-01-13';
const NINE = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const NONE = [[], [], [], [], [], [], []];
/** A booking week, Sunday first: `week({ 2: '09:00-12:00 14:00-18:00' })` is Tuesday's two openings. */
const week = (days) => NONE.map((_, i) => (days[i] || '').split(' ').filter(Boolean).map((x) => { const [start, end] = x.split('-'); return { start, end }; }));
const OLD = week({ 3: '10:00-14:00' });
function seed({ weekly = NONE, tz = LA, book = {}, appts = [] } = {}) {
  road = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', weekly, closed_dates: [], timezone: tz, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true, ...book }],
    presence_locations: [{ id: 'f1000000-0000-4000-8000-000000001093', site_id: SITE, created_at: '2026-01-01T00:00:00Z', address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: tz, hours: NINE, hours_mode: '', holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', goes_to_customers: false }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0 }],
    presence_appointments: appts.map((a, i) => ({ id: `b1000000-0000-4000-8000-00000000000${i + 1}`, site_id: SITE, type_id: TYPE, type_name: 'Haircut', status: 'confirmed', source: 'website', duration_min: 60, customer_name: 'Pat Example', customer_email: 'pat@example.com', customer_phone: '', note: '', address: '', ...a })),
    presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_publishes: [], presence_snapshots: [], presence_stripe_accounts: [], presence_sales_templates: [],
  });
  asked = []; mail = [];
}
const headers = { 'cf-connecting-ip': '203.0.113.93', 'content-type': 'application/json' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' }, SITE_ROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const stored = () => db.tables.presence_booking_settings[0];
const appts = () => db.tables.presence_appointments;
/** What Bookings sends when its card changes. */
const save = async (weekly, over = {}) => {
  const r = await R.handleBookingSettingsPut(new Request('https://x.example/', { method: 'PUT', headers, body: JSON.stringify({ enabled: true, intro: '', closed_dates: [], slot_interval_min: 60, buffer_min: 15, lead_time_hours: 0, max_days_ahead: 90, timezone: LA, auto_confirm: true, weekly, hours_from: 'own', ...over }) }), SITE_ROW, OWNER, {});
  await settled(); return { status: r.status, ...(await r.json()) };
};
const slots = async (date) => { const r = await R.handleBookingSlots(new Request(`https://x.example/book/${SITE}/slots?type=${TYPE}&date=${date}`, { headers }), SITE, {}); return { status: r.status, ...(await r.json()) }; };
const times = async (date) => ((await slots(date)).data?.slots || []).map((s) => (s.startsWith(date) ? s.slice(11) : s));
const book = async (slot) => { const r = await R.handleBookingCreate(new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify({ type_id: TYPE, slot_start: slot, name: 'Sam Example', email: 'sam@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10) }) }), SITE, {}); await settled(); return { status: r.status, ...(await r.json()) }; };

// ═══ A. the hours typed in Bookings ═══
{
  const SLIP = week({ 2: '09:00-09:00' });
  seed({ weekly: OLD });
  let r = await save(SLIP);
  eq('A1: every opening typed has a slip: the hours stay as they were, and the rest of the card is saved', [r.status, stored().weekly, stored().buffer_min, r.data.weekly], [200, OLD, 15, OLD]);
  eq('A2: …the owner reads which day it is, and what bookings go on with', r.data.hours_note, 'Tuesday: 9 AM to 9 AM is no time at all. No day here is open, so these hours weren’t saved. Bookings go on with the hours from before.');
  eq('A3: …and visitors are offered the hours from before, not the business’s own', [await times(TUE), await times(WED)], [[], ['10:00', '11:00', '12:00', '13:00']]);

  r = await save(week({ 1: '08:00-08:00', 2: '09:00-09:00 14:00-14:00', 4: '08:00-08:00' }));
  ok('A4: several days are named together, each opening with its own slip', r.data.hours_note.startsWith('Monday and Thursday: 8 AM to 8 AM is no time at all. Tuesday: 9 AM to 9 AM is no time at all. Tuesday: 2 PM to 2 PM is no time at all. No day here is open'), r.data.hours_note);

  seed();
  r = await save(SLIP);
  eq('A5: with no hours of their own before, bookings go on following the business’s hours', [stored().weekly, (await times(TUE)).length], [NONE, 8]);
  eq('A6: …and the owner reads that', r.data.hours_note, 'Tuesday: 9 AM to 9 AM is no time at all. No day here is open, so these hours weren’t saved. Bookings still follow your business hours.');

  seed({ weekly: OLD });
  r = await save(week({ 2: '09:00-09:00', 5: '09:00-12:00' }));
  eq('A7: one good opening among them: the hours are saved, and the day with the slip takes no bookings', [stored().weekly, r.data.hours_note], [week({ 5: '09:00-12:00' }), 'Tuesday: 9 AM to 9 AM is no time at all, so it takes no bookings.']);

  seed({ weekly: OLD });
  r = await save(NONE);
  eq('A8: every day closed there: bookings follow the business’s hours, as before, and the owner is told, with the way to take none', [stored().weekly, r.data.hours_note], [NONE, 'Every day is closed here, so bookings follow your business hours. To take no bookings at all, switch off “Accept bookings on my website”.']);
  r = await save(NONE, { hours_from: 'business' });
  ok('A9: “The same as my business hours” says nothing of the kind', !/Every day is closed/.test(r.data.hours_note), r.data.hours_note);
  r = await save(NONE, { hours_from: undefined });
  ok('A10: nor does a page from before this release, which doesn’t say which was chosen', r.status === 200 && !/Every day is closed/.test(r.data.hours_note), r.data.hours_note);

  seed({ weekly: OLD });
  road = (p, m) => (m === 'GET' && p.startsWith('presence_booking_settings') ? answer({ message: 'down' }, 503) : null);
  r = await save(SLIP);
  eq('A11: hours from before that can’t be read are never written over: nothing is saved and it says to try again', [r.status, asked.filter((x) => x.startsWith('POST presence_booking_settings')).length, stored().weekly], [502, 0, OLD]);

  seed();
  const TWO = week({ 2: '09:00-12:00 14:00-18:00' });
  r = await save(TWO);
  eq('A12: two openings a day are kept, and both offered', [stored().weekly, await times(TUE)], [TWO, ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00']]);
}

// ═══ B. bookings made before the time zone was changed ═══
{
  // 10 AM in Los Angeles, which is 1 PM in New York; both 60 minutes
  const TEN_LA = { slot_start: '2027-01-12T18:00:00.000Z', slot_end: '2027-01-12T19:00:00.000Z', slot_start_local: `${TUE}T10:00`, timezone: LA };
  seed({ tz: LA, appts: [TEN_LA] });
  eq('B1: before the change: 10 AM is taken', await times(TUE), ['09:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']);
  seed({ tz: NY, appts: [TEN_LA] });
  // the database keeps one booking for each start as it is written (0383), so a second "10:00" would be refused at the very end
  eq('B2: after it: 1 PM is the hour that’s taken; the 10:00 the database would refuse isn’t offered, and the times around it are', await times(TUE), ['09:00', '11:00', '12:00', '14:00', '15:00', '16:00']);
  eq('B3: …a booking on that hour is refused before anything is saved', [(await book(`${TUE}T13:00`)).error, asked.filter((x) => x.startsWith('POST presence_appointments')).length], ['slot_taken', 0]);
  eq('B4: …and one beside it goes in', [(await book(`${TUE}T14:00`)).status, appts().length, appts()[1]?.slot_start], [200, 2, '2027-01-12T19:00:00.000Z']);

  seed({ tz: NY, weekly: week({ 2: '13:00-14:00', 3: '01:00-02:00' }), appts: [TEN_LA, { ...TEN_LA, slot_start: '2027-01-13T06:00:00.000Z', slot_end: '2027-01-13T07:00:00.000Z', slot_start_local: `${TUE}T22:00` }] });
  const d = await (await R.handleBookingDays(new Request(`https://x.example/book/${SITE}/days?type=${TYPE}&from=${MON}&to=${WED}`, { headers }), SITE, {})).json();
  eq('B5: the days say the same: one whose only hour is really taken isn’t open, even when the old clock had it the evening before', [d.data.open, await times(WED)], [[], []]);

  seed({ tz: NY, appts: [TEN_LA] });
  const t = await BL.manageToken(appts()[0].id);
  const mine = async (date) => (await (await R.handleManageSlots(new Request(`https://x.example/book/manage/slots?t=${encodeURIComponent(t)}&date=${date}`, { headers }), {})).json()).data.slots.map((s) => s.slice(11));
  eq('B6: the customer’s own page leaves out the hour they really have (1 PM now), not the one their old clock showed', await mine(TUE), ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00']);
  const act = async (slot) => { const r = await R.handleManagePost(new Request('https://x.example/book/manage', { method: 'POST', headers, body: JSON.stringify({ t, action: 'move', slot }) }), {}); await settled(); return { status: r.status, ...(await r.json()) }; };
  eq('B7: …asking for that hour again is “the time you have already”', (await act(`${TUE}T13:00`)).error, 'same_slot');
  mail = [];
  const moved = await act(`${TUE}T10:00`);
  eq('B8: …and 10 AM in New York is a move, three hours earlier', [moved.status, appts()[0].slot_start, appts()[0].timezone], [200, '2027-01-12T15:00:00.000Z', NY]);
  const told = JSON.stringify(mail.find((m) => [].concat(m.to).join().includes('owner@business.example')) || '');   // the customer's own names that address too, to answer to
  ok('B9: …which the owner reads on one clock, from 1:00 PM to 10:00 AM', /from Tuesday, Jan 12 at 1:00 PM/.test(told), told.slice(0, 900));

  // the owner's own Move keeps the booking on the clock it was made on
  const TWO_NY = { slot_start: '2027-01-12T21:00:00.000Z', slot_end: '2027-01-12T22:00:00.000Z', slot_start_local: `${TUE}T16:00`, timezone: NY };   // 4 PM in New York, 1 PM in Los Angeles
  const move = async (slot) => { const r = await R.handleOwnerBookingMove(new Request('https://x.example/', { method: 'POST', headers, body: JSON.stringify({ slot, tell: false }) }), SITE_ROW, appts()[0].id, OWNER, {}); await settled(); return { status: r.status, ...(await r.json()) }; };
  seed({ tz: NY, appts: [TEN_LA, TWO_NY] });
  eq('B10: the owner moves the old booking to 1 PM on its own clock, where another really is: refused', (await move(`${TUE}T13:00`)).error, 'slot_taken');
  eq('B11: …and to 3:30 PM on it, which only looked taken beside the other’s 4 PM: moved', [(await move(`${TUE}T15:30`)).status, appts()[0].slot_start], [200, '2027-01-12T23:30:00.000Z']);
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
