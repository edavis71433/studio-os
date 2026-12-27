// ── Builder item 978, first half: a business open 24 hours, to midnight or past it, takes bookings ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_hours_978_test.mjs
// A business set to Open 24 hours offered its visitors no booking times at all: its day was written 00:00 to 24:00, a
// time nothing in lib/booking.ts can read, so every day was empty while Bookings said "at any hour". Part A holds the
// times each way of writing hours gives: open all day (12 AM to 12 AM, to 11:59 PM), every day or some, to midnight, past
// it, split, by special date, by booking hours of the owner's own, and on the two nights the clocks change. Part B drives
// the routes a visitor, a customer and the owner use, on the tests' stand-in database: the day's times, the open days with
// "Next opening", the booking, moving one, the owner's own calendar, what the Bookings page is told, and the owner's own
// Add a booking. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, withClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z');   // Monday Jan 4 2027, 10 am in Burbank

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
for (const k of ['STRIPE_CONNECT_WEBHOOK_SECRET', 'RESEND_KEY']) Deno.env.delete(k);
const TAKES = ['pending', 'confirmed', 'held'];
const overlaps = (a, b) => a.site_id === b.site_id && Date.parse(a.slot_start) < Date.parse(b.slot_end) && Date.parse(b.slot_start) < Date.parse(a.slot_end);
const db = installFakePostgrest({ notNull: true,
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => TAKES.includes(r.status) }] },
  exclude: { presence_appointments: [{ where: (r) => TAKES.includes(r.status), clash: overlaps }] } });   // migration 0560
const fake = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => String(url).includes('/rpc/rate_hit') ? new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } }) : fake(url, init);
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/booking.ts`);
const R = await import(`${P}/routes/booking.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const FC = await import(`${P}/lib/form_check.ts`);
const Z = await import(`${P}/lib/zoned_time.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

const LA = 'America/Los_Angeles';
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const FRI = '2027-01-08', SAT = '2027-01-09', SUN = '2027-01-10', MON = '2027-01-11', TUE = '2027-01-12', WED = '2027-01-13';
const week = (days) => Object.entries(days).map(([day, iv]) => ({ day, closed: false, intervals: iv.map(([open, close]) => ({ open, close })) }));
const every = (iv) => Object.fromEntries(DAYS.map((d) => [d, iv]));
const hours = (from, to, step = 60) => { const out = []; for (let m = from * 60; m <= to * 60; m += step) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return out; };
/** The times offered on a date: `days` are business hours, `own` the owner's own booking hours (Sunday first). */
function times(date, o = {}) {
  const base = B.normalizeBookingConfig({ weekly: o.own || [], closed_dates: o.closed || [], slot_interval_min: o.step || 60, buffer_min: o.gap || 0, lead_time_hours: o.lead || 0, max_days_ahead: 365, timezone: o.tz || LA });
  const config = o.own ? B.withSpecialDates(base, o.special) : { ...base, ...(() => { const b = B.bookingHoursFromBusiness(week(o.days || {}), o.special); return { ...b, closed_dates: [...base.closed_dates, ...b.closed_dates] }; })() };
  return B.generateSlots({ date, config, duration_min: o.long || 60, now_local: o.now || '2027-01-04T10:00', booked: o.booked || [] }).map((x) => x.slice(11));
}
const shut = (date) => ({ date, label: 'Closed', closed: true, intervals: [] });
const open = (date, ...iv) => ({ date, label: 'Special', closed: false, intervals: iv.map(([a, b]) => ({ open: a, close: b })) });

// ═══ A. each way hours are written ═══
{
  for (const [what, close] of [['12 AM to 12 AM', '00:00'], ['12 AM to 11:59 PM, as a time box allows', '23:59'], ['00:00 to 24:00', '24:00']]) {
    eq(`A1: Monday open ${what} is all day: an hour can begin at any hour from midnight to 11 PM`, times(MON, { days: { mon: [['00:00', close]] } }), hours(0, 23));
  }
  eq('A2: open all day on Monday alone: the last hour begins at 11 PM, as Tuesday is closed; with Tuesday open all day too, 11:30 PM is offered', [times(MON, { step: 30, days: { mon: [['00:00', '00:00']] } }).at(-1), times(MON, { step: 30, days: { mon: [['00:00', '00:00']], tue: [['00:00', '00:00']] } }).at(-1), times(TUE, { days: { mon: [['00:00', '00:00']] } })], ['23:00', '23:30', []]);
  for (const close of ['00:00', '24:00', '23:59']) eq(`A3: open 6 PM to midnight (${close}): the last hour begins at 11 PM and ends at midnight`, times(FRI, { days: { fri: [['18:00', close]] } }), hours(18, 23));
  eq('A4: an hour and a half before a midnight close begins at 10:30 PM at the latest', times(FRI, { step: 30, long: 90, days: { fri: [['18:00', '00:00']] } }).at(-1), '22:30');
  const late = { fri: [['18:00', '02:00']] };
  eq('A5: open Friday 6 PM to 2 AM: Friday’s times run to 11 PM, and Saturday’s date has the last two hours', [times(FRI, { days: late }), times(SAT, { days: late })], [hours(18, 23), ['00:00', '01:00']]);
  eq('A6: …at half-hour steps an hour can begin at 11:30 PM on Friday and at 1:00 AM on Saturday at the latest', [times(FRI, { step: 30, days: late }).at(-1), times(SAT, { step: 30, days: late })], ['23:30', ['00:00', '00:30', '01:00']]);
  eq('A7: …and nothing on Sunday, though Saturday was reached', times(SUN, { days: late }), []);
  eq('A8: the steps go on over midnight: every 45 minutes from 6:30 PM', [times(FRI, { step: 45, long: 45, days: { fri: [['18:30', '02:00']] } }), times(SAT, { step: 45, long: 45, days: { fri: [['18:30', '02:00']] } })], [['18:30', '19:15', '20:00', '20:45', '21:30', '22:15', '23:00', '23:45'], ['00:30', '01:15']]);
  eq('A9: split hours, 11 to 2 and 6 PM to 1 AM', [times(FRI, { days: { fri: [['11:00', '14:00'], ['18:00', '01:00']] } }), times(SAT, { days: { fri: [['11:00', '14:00'], ['18:00', '01:00']] } })], [['11:00', '12:00', '13:00', ...hours(18, 23)], ['00:00']]);
  eq('A10: a late night typed as two days (6 PM to midnight, then midnight to 2 AM) is one night: 11:30 PM is offered', [times(FRI, { step: 30, days: { fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] } }).at(-1), times(SAT, { step: 30, days: { fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] } })], ['23:30', ['00:00', '00:30', '01:00']]);
  eq('A11: Friday’s late hours and Saturday’s own that meet: each time once, in order', times(SAT, { step: 30, days: { fri: [['18:00', '02:00']], sat: [['01:00', '04:00']] } }), hours(0, 3, 30));
  eq('A12: two openings that meet by day stay two, as before: no hour runs across noon', times(FRI, { step: 30, days: { fri: [['09:00', '12:00'], ['12:00', '14:00']] } }), ['09:00', '09:30', '10:00', '10:30', '11:00', '12:00', '12:30', '13:00']);
  eq('A13: 9 AM to 9 AM is a slip, not a day: no times, and not 24 hours', times(FRI, { days: { fri: [['09:00', '09:00']] } }), []);
  eq('A14: ordinary hours are as they were', times(FRI, { days: { fri: [['09:00', '17:00']] } }), hours(9, 16));

  // special dates over the week
  const always = every([['00:00', '00:00']]);
  eq('A15: open 24 hours and closed on Wednesday Jan 13: no time that day, the last hour the evening before ends at midnight, and the day after begins at midnight',
    [times(WED, { days: always, special: [shut(WED)] }), times(TUE, { step: 30, days: always, special: [shut(WED)] }).at(-1), times('2027-01-14', { days: always, special: [shut(WED)] })[0]], [[], '23:00', '00:00']);
  eq('A16: a date marked closed takes nothing after midnight either, though Friday’s hours run to 2 AM; Friday keeps its own late time', [times(SAT, { days: late, special: [shut(SAT)] }), times(FRI, { step: 30, days: late, special: [shut(SAT)] }).at(-1)], [[], '23:30']);
  eq('A17: a closed Friday takes its early hours on Saturday with it', times(SAT, { days: late, special: [shut(FRI)] }), []);
  eq('A18: a special date open 8 PM to 2 AM, in place of 9 to 5', [times('2027-01-14', { days: { thu: [['09:00', '17:00']], fri: [['09:00', '17:00']] }, special: [open('2027-01-14', ['20:00', '02:00'])] }), times('2027-01-15', { days: { thu: [['09:00', '17:00']], fri: [['09:00', '17:00']] }, special: [open('2027-01-14', ['20:00', '02:00'])] })], [hours(20, 23), ['00:00', '01:00', ...hours(9, 16)]]);
  eq('A19: a special date that closes at midnight', times(WED, { days: every([['09:00', '17:00']]), special: [open(WED, ['12:00', '00:00'])] }), hours(12, 23));
  eq('A20: a special date with two openings', times(WED, { days: always, special: [open(WED, ['09:00', '12:00'], ['20:00', '00:00'])] }), ['09:00', '10:00', '11:00', ...hours(20, 23)]);
  eq('A21: a special date from 12 AM to 12 AM shows as closed on the site (lib/special_dates.ts), so it takes no bookings', times(WED, { days: always, special: [open(WED, ['00:00', '00:00'])] }), []);
  eq('A22: a day typed closed in Bookings long ago still is, for a business open 24 hours', times(WED, { days: always, closed: [WED] }), []);

  // booking hours of the owner's own (Sunday first)
  const own = (d, ...iv) => { const w = [[], [], [], [], [], [], []]; w[d] = iv.map(([start, end]) => ({ start, end })); return w; };
  eq('A23: own booking hours to midnight, past it, and all day are kept, and give their times', [times(FRI, { own: own(5, ['18:00', '00:00']) }), times(SAT, { own: own(5, ['18:00', '02:00']) }), times(FRI, { own: own(5, ['00:00', '00:00']) }).length], [hours(18, 23), ['00:00', '01:00'], 24]);
  eq('A24: …kept as they were typed, so the page shows them again', ['00:00', '02:00', '23:59'].map((end) => B.normalizeBookingConfig({ weekly: own(5, ['18:00', end]) }).weekly[5]), [[{ start: '18:00', end: '00:00' }], [{ start: '18:00', end: '02:00' }], [{ start: '18:00', end: '23:59' }]]);
  eq('A25: …and inside the business’s special hours of that date, which can run past midnight too', [times(FRI, { own: own(5, ['18:00', '02:00']), special: [open(FRI, ['16:00', '23:00'])] }), times(FRI, { own: own(5, ['18:00', '02:00']), special: [open(FRI, ['20:00', '01:00'])] }), times(SAT, { own: own(5, ['18:00', '02:00']), special: [open(FRI, ['20:00', '01:00'])] })], [hours(18, 22), hours(20, 23), ['00:00']]);
  eq('A26: own hours that overlap are one; the later end, after midnight, is kept', B.normalizeBookingConfig({ weekly: own(5, ['18:00', '23:00'], ['22:00', '02:00']) }).weekly[5], [{ start: '18:00', end: '02:00' }]);
  eq('A27: own hours that overlap past a whole day lose no time and gain none', [times(FRI, { own: own(5, ['08:00', '12:00'], ['10:00', '08:00']) }), times(SAT, { own: own(5, ['08:00', '12:00'], ['10:00', '08:00']) })], [hours(8, 23), hours(0, 7)]);
  eq('A28: 9 AM to 9 AM is dropped there too', B.normalizeBookingConfig({ weekly: own(5, ['09:00', '09:00']) }).weekly[5], []);

  // what is taken either side of midnight, and the notice a booking needs
  const alwaysOn = { days: always, step: 30 };
  eq('A29: a booking at 11:30 PM for an hour takes the next day’s 12:00 AM too', [times(SAT, { ...alwaysOn, booked: [{ start: `${FRI}T23:30`, end: `${SAT}T00:30` }] }).slice(0, 2), times(FRI, { ...alwaysOn, booked: [{ start: `${SAT}T00:00`, end: `${SAT}T01:00` }] }).at(-1)], [['00:30', '01:00'], '23:00']);
  eq('A30: …with a gap of 30 minutes between appointments, 12:30 AM as well', times(SAT, { ...alwaysOn, gap: 30, booked: [{ start: `${FRI}T23:30`, end: `${SAT}T00:30` }] })[0], '01:00');
  eq('A31: at 11:50 PM, with two hours’ notice, the first time is 2:00 AM tomorrow', [times(MON, { ...alwaysOn, lead: 2, now: `${MON}T23:50` }), times(TUE, { ...alwaysOn, lead: 2, now: `${MON}T23:50` })[0]], [[], '02:00']);
  const od = (config, now) => B.openDays({ from: FRI, to: MON, config: { ...B.normalizeBookingConfig({ slot_interval_min: 60, lead_time_hours: 0, max_days_ahead: 60, timezone: LA }), ...B.bookingHoursFromBusiness(week(config), []) }, duration_min: 60, now_local: now, taken: () => [] });
  eq('A32: the open days and the next opening: a Friday bar’s Saturday is open, by its early hours, and at 11:15 PM the next opening is midnight', [od(late, `${FRI}T17:00`).open, od(late, `${FRI}T23:15`).next, od(always, `${FRI}T23:15`).next, od(always, `${FRI}T23:15`).open], [[FRI, SAT], `${SAT}T00:00`, `${SAT}T00:00`, [SAT, SUN, MON]]);
}

// ═══ A. the two nights the clocks change ═══
{
  const always = every([['00:00', '00:00']]), MAR = '2027-03-14', NOV = '2027-11-07';
  const all = { days: always, step: 30, now: '2027-03-01T10:00' };
  eq('A33: on Sunday Mar 14 the clocks go from 2 to 3 AM, so 2:00 and 2:30 AM aren’t offered; the hours around them are', times(MAR, all).slice(0, 8), ['00:00', '00:30', '01:00', '01:30', '03:00', '03:30', '04:00', '04:30']);
  eq('A34: …nor to a business in New York that night, while one in Phoenix, whose clocks stay, keeps them', [times(MAR, { ...all, tz: 'America/New_York' }).includes('02:30'), times(MAR, { ...all, tz: 'America/Phoenix' }).includes('02:30')], [false, true]);
  eq('A35: a bar open to 3 AM: an hour from 1:30 would end at 3:30 by the clock, so 1:00 is the last', times(MAR, { days: { sat: [['20:00', '03:00']] }, step: 30, now: '2027-03-01T10:00' }), ['00:00', '00:30', '01:00']);
  const shows = (from, to, tz = LA) => B.onClock({ start: from, end: to }, tz).end.slice(5);
  eq('A36: a booking from 1:30 for an hour ends at 3:30 on the clock that night, one from 11 PM for five hours at 5:00, and one that ends at 2:00 sharp at 2:00; in Phoenix, on another night and in November they end where their minutes say',
    [shows(`${MAR}T01:30`, `${MAR}T02:30`), shows('2027-03-13T23:00', `${MAR}T04:00`), shows(`${MAR}T01:00`, `${MAR}T02:00`), shows(`${MAR}T01:30`, `${MAR}T02:30`, 'America/Phoenix'), shows('2027-03-15T01:30', '2027-03-15T02:30'), shows(`${NOV}T01:30`, `${NOV}T02:30`), shows(`${NOV}T00:30`, `${NOV}T04:30`)],
    ['03-14T03:30', '03-14T05:00', '03-14T02:00', '03-14T02:30', '03-15T02:30', '11-07T02:30', '11-07T04:30']);
  eq('A37: on Sunday Nov 7 the hour from 1 to 2 AM comes twice and is offered once', times(NOV, { days: always, step: 30, now: '2027-10-25T10:00' }).slice(0, 6), ['00:00', '00:30', '01:00', '01:30', '02:00', '02:30']);
  eq('A38: the day before and the day after have every hour', [times('2027-03-13', all).length, times('2027-03-15', all).length], [48, 48]);
}

// ═══ B. the routes ═══
const SITE = '5e000000-0000-4000-8000-000000000978', TYPE = 'a1000000-0000-4000-8000-000000000978', CLIENT = 'c1000000-0000-4000-8000-000000000978';
const reserved = (name, value) => ({ id: crypto.randomUUID(), site_id: SITE, kind: 'proposal', name, body: JSON.stringify(value), deleted_at: null, updated_at: new Date().toISOString() });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: LA, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true, ...(o.settings || {}) }],
    presence_locations: [{ site_id: SITE, created_at: '2026-01-01T00:00:00Z', timezone: LA, hours: [], hours_mode: 'always', holiday_exceptions: [], ...(o.loc || {}) }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Towing', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Call-out', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0 }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [],
    presence_sales_templates: o.reserved || [],
  });
}
const headers = { 'cf-connecting-ip': '203.0.113.78', 'content-type': 'application/json' };
const get = async (fn, path) => { const r = await fn(new Request(`https://x.example/book/${SITE}/${path}`, { headers }), SITE, {}); return { status: r.status, ...(await r.json()) }; };
const slotsOn = async (date) => ((await get(R.handleBookingSlots, `slots?type=${TYPE}&date=${date}`)).data?.slots || []).map((x) => x.slice(11));
const daysOf = async (from, to) => (await get(R.handleBookingDays, `days?type=${TYPE}&from=${from}&to=${to}`)).data;
const send = async (fn, body, ...rest) => { const r = await fn(new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify(body) }), ...rest, {}); while (later.length) await Promise.allSettled(later.splice(0)); return { status: r.status, ...(await r.json()) }; };
const book = async (slot, over = {}) => send(R.handleBookingCreate, { type_id: TYPE, slot_start: slot, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10), ...over }, SITE);
const appts = () => db.tables.presence_appointments;
/** The first full hour from now on, on the business's clock (the evening run of this file moves every moment by the same hours). */
const nextHour = (tz = LA) => { let t = Math.ceil(Z.utcToWall(Date.now(), tz) / 3_600_000) * 3_600_000; while (!Z.isWallTime(t, tz)) t += 3_600_000; return Z.wallString(t); };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' }, SITE_ROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
{
  seed();
  eq('B1: a business set to Open 24 hours offers every hour of the day', await slotsOn(TUE), hours(0, 23));
  const d = await daysOf('2027-01-01', '2027-01-31');
  eq('B2: every day still to come is open, and the next opening is the next hour', [d.open.length, d.open[0], d.next], [28, '2027-01-04', nextHour()]);
  const b = await book(`${TUE}T23:00`);
  ok('B3: 11 PM can be booked', b.status === 200 && b.data.status === 'confirmed' && appts()[0]?.slot_start_local === `${TUE}T23:00` && appts()[0].slot_end === `${WED}T08:00:00.000Z`, JSON.stringify([b, appts()]));
  eq('B4: …and it’s no longer offered; midnight after it is', [(await slotsOn(TUE)).includes('23:00'), (await slotsOn(WED))[0]], [false, '00:00']);

  seed({ settings: { slot_interval_min: 30 } });
  await book(`${TUE}T23:30`);
  eq('B5: an hour from 11:30 PM takes the next day’s 12:00 AM as well', [appts().length, (await slotsOn(WED)).slice(0, 2)], [1, ['00:30', '01:00']]);
  const over = await book(`${WED}T00:00`, { email: 'sam@example.com', name: 'Sam Example' });
  eq('B6: …and it can’t be booked over', [over.status, over.error, appts().length], [409, 'slot_taken', 1]);
  // the whole of Wednesday taken but for what the evening before holds: the day has no open time left
  seed({ loc: { hours_mode: '', hours: week({ tue: [['18:00', '01:00']] }) } });
  await book(`${TUE}T23:00`);
  const before = (await daysOf(TUE, WED)).open;
  appts()[0].slot_start_local = `${TUE}T23:30`; appts()[0].duration_min = 90;
  eq('B7: the open days count it too: Wednesday’s one early hour is gone once a booking runs over it', [before, (await daysOf(TUE, WED)).open], [[TUE, WED], [TUE]]);

  seed({ loc: { hours_mode: '', hours: week({ fri: [['18:00', '02:00']] }) } });
  eq('B8: weekly hours past midnight: the times after midnight are on the next date', [await slotsOn(FRI), await slotsOn(SAT), (await daysOf(FRI, SUN)).open], [hours(18, 23), ['00:00', '01:00'], [FRI, SAT]]);
  const early = await book(`${SAT}T01:00`);
  ok('B9: …and one can be booked', early.status === 200 && appts()[0].slot_start === `${SAT}T09:00:00.000Z`, JSON.stringify(early));

  seed({ loc: { holiday_exceptions: [shut(WED)] } });
  eq('B10: open 24 hours with Wednesday closed on Special dates: none that day', [await slotsOn(WED), (await daysOf(MON, '2027-01-15')).open], [[], [MON, TUE, '2027-01-14', '2027-01-15']]);

  // what the Bookings page is told: a time box can't hold 24:00
  seed();
  const st = (await (await R.handleBookingSettingsGet(SITE_ROW, {})).json()).data;
  ok('B11: the Bookings page is told every day is open from midnight to midnight, in times a time box can hold', st.hours_from === 'business' && st.business_weekly?.length === 7 && st.business_weekly.every((x) => JSON.stringify(x) === '[{"start":"00:00","end":"00:00"}]') && !JSON.stringify(st).includes('24:00'), JSON.stringify(st.business_weekly));

  // own booking hours, saved from Bookings
  const mine = [[], [], [], [], [], [{ start: '18:00', end: '00:00' }], [{ start: '20:00', end: '03:00' }]];
  const put = await send(R.handleBookingSettingsPut, { enabled: true, weekly: mine, slot_interval_min: 60, timezone: LA, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true }, SITE_ROW, OWNER);
  eq('B12: different hours for bookings, to midnight and past it, are saved as typed', [put.status, db.tables.presence_booking_settings[0].weekly], [200, mine]);
  eq('B13: …and offered', [await slotsOn(FRI), await slotsOn(SAT), await slotsOn(SUN)], [hours(18, 23), hours(20, 23), ['00:00', '01:00', '02:00']]);
}
// moving a booking, from the customer's own page
{
  seed(); await book(`${TUE}T09:00`);
  const t = await BL.manageToken(appts()[0].id);
  const r = await R.handleManageSlots(new Request(`https://x.example/book/manage/slots?t=${t}&date=${WED}`, { headers }), {});
  eq('B14: a customer moving a booking is offered every hour too', ((await r.json()).data.slots || []).map((x) => x.slice(11)), hours(0, 23));
  const mv = await send(R.handleManagePost, { t, action: 'move', slot: `${WED}T00:00` });
  eq('B15: …and can move it to midnight', [mv.status, appts()[0].slot_start_local, appts()[0].slot_start, appts()[0].slot_end], [200, `${WED}T00:00`, `${WED}T08:00:00.000Z`, `${WED}T09:00:00.000Z`]);
}
// the owner's own calendar, and the owner's own Add a booking
{
  const url = 'https://calendar.example/a.ics', key = (await (await import('../../supabase/functions/_shared/hmac.ts')).hmacHex('booking-calendar', url)).slice(0, 16), now = new Date(Date.now() - 60_000).toISOString();
  const busy = (from, to) => [reserved(RESERVED_NAMES.bookingOptions, { self_manage: true, calendar_url: url, calendar_host: 'calendar.example' }), reserved(RESERVED_NAMES.bookingBusy, { for: key, at: now, tried: now, ok: true, ranges: [[Date.parse(from), Date.parse(to)]] })];
  seed({ reserved: busy(`${WED}T07:00:00Z`, `${WED}T09:00:00Z`) });   // 11 PM Tuesday to 1 AM Wednesday in Burbank
  eq('B16: busy on the owner’s own calendar from 11 PM to 1 AM closes the hours on both dates', [(await slotsOn(TUE)).at(-1), (await slotsOn(WED))[0]], ['22:00', '01:00']);
  seed({ reserved: busy(`${WED}T08:00:00Z`, '2027-01-14T08:00:00Z') });
  eq('B17: busy all of Wednesday there: no time that day, and it isn’t an open day', [await slotsOn(WED), (await daysOf(TUE, '2027-01-14')).open], [[], [TUE, '2027-01-14']]);
  seed(); await book(`${WED}T00:00`);
  const add = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${TUE}T23:30`, name: 'Walk In', tell: false }, SITE_ROW, OWNER);
  eq('B18: the owner’s Add a booking at 11:30 PM sees the midnight booking after it', [add.status, add.error, appts().length], [409, 'slot_taken', 1]);
  const addOk = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${TUE}T22:00`, name: 'Walk In', tell: false }, SITE_ROW, OWNER);
  const id = appts().find((a) => a.customer_name === 'Walk In')?.id;
  const mv = await send(R.handleOwnerBookingMove, { slot: `${TUE}T23:30`, tell: false }, SITE_ROW, id, OWNER);
  eq('B19: …and so does moving one there', [addOk.status, mv.status, appts().find((a) => a.id === id)?.slot_start_local], [201, 409, `${TUE}T22:00`]);
}
// the night the clocks go forward: what is stored is as long as the booking is
await withClock('2027-03-12T18:00:00Z', async () => {
  const MAR = '2027-03-14';
  seed({ settings: { slot_interval_min: 30 } });
  const b = await book(`${MAR}T01:30`);
  eq('B20: Mar 14, 1:30 AM for an hour is stored as one hour, not none', [b.status, appts()[0]?.slot_start, appts()[0]?.slot_end], [200, `${MAR}T09:30:00.000Z`, `${MAR}T10:30:00.000Z`]);
  eq('B21: …2:30 AM can’t be booked, as there is no such time, and 3:00 is taken by it', [(await book(`${MAR}T02:30`, { email: 'sam@example.com' })).status, (await slotsOn(MAR)).slice(0, 4)], [409, ['00:00', '00:30', '03:30', '04:00']]);
  const own = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${MAR}T00:30`, name: 'Walk In', tell: false }, SITE_ROW, OWNER);
  eq('B22: the owner’s own booking is as long as it is, too', [own.status, appts().find((a) => a.customer_name === 'Walk In')?.slot_end], [201, `${MAR}T09:30:00.000Z`]);
  // on a day with nothing else booked, so nothing but the clock is in the way
  seed(); const say = 'The clocks go forward that night, so there’s no 2:30 AM. Choose another time.';
  await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${MAR}T00:30`, name: 'Walk In', tell: false }, SITE_ROW, OWNER);
  const add = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${MAR}T02:30`, name: 'Second Walk In', tell: false }, SITE_ROW, OWNER);
  const mv = await send(R.handleOwnerBookingMove, { slot: `${MAR}T02:30`, tell: false }, SITE_ROW, appts()[0].id, OWNER);
  eq('B25: the owner is told there is no 2:30 AM that night, adding one and moving one, and nothing is saved', [add.status, add.message, mv.status, mv.message, appts().map((a) => a.slot_start_local)], [400, say, 400, say, [`${MAR}T00:30`]]);
  const next = await send(R.handleOwnerBookingMove, { slot: '2027-03-15T02:30', tell: false }, SITE_ROW, appts()[0].id, OWNER);
  eq('B26: …and the night after there is one', [next.status, appts()[0].slot_start], [200, '2027-03-15T09:30:00.000Z']);
});
await withClock('2027-11-05T18:00:00Z', async () => {
  const NOV = '2027-11-07';
  seed({ settings: { slot_interval_min: 30 } });
  const b = await book(`${NOV}T01:30`);
  eq('B23: Nov 7, 1:30 AM for an hour is one hour too, not two', [b.status, appts()[0]?.slot_start, appts()[0]?.slot_end], [200, `${NOV}T08:30:00.000Z`, `${NOV}T09:30:00.000Z`]);
});
// the same answers at the ends of the day, here and elsewhere, and either side of the two clock changes
for (const [when, iso, tz = LA] of [['11:59 PM in Burbank', '2027-01-05T07:59:00Z'], ['midnight in Burbank', '2027-01-05T08:00:00Z'], ['midnight in New York', '2027-01-05T05:00:00Z'], ['midnight in London', '2027-01-05T00:00:00Z'],
  ['midnight in New York, for a business there', '2027-01-05T05:00:00Z', 'America/New_York'], ['1:59 AM on Mar 14, a minute before the clocks jump to 3', '2027-03-14T09:59:00Z'], ['3:00 AM on Mar 14', '2027-03-14T10:00:00Z'],
  ['1:59 AM on Mar 14, for a business in Phoenix', '2027-03-14T08:59:00Z', 'America/Phoenix'], ['2:00 AM on Nov 7, after the clocks went back', '2027-11-07T10:00:00Z']]) {
  await withClock(iso, async () => {
    seed({ settings: { timezone: tz } });
    const next = nextHour(tz), [y, m] = next.split('-').map(Number), month = next.slice(0, 7), last = `${month}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`;
    const d = await daysOf(`${month}-01`, last), on = new Date(Date.parse(`${next.slice(0, 10)}T00:00:00Z`) + 5 * 86_400_000).toISOString().slice(0, 10);
    eq(`B24: at ${when} the next opening is the next hour there is, the first open day is its date, and a day that week has every hour`, [d.next, d.open[0], await slotsOn(on)], [next, next.slice(0, 10), hours(0, 23)]);
  });
}

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
if (bad) Deno.exit(1);
