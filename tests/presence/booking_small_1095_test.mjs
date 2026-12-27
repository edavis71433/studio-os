// ── Builder item 1095: small things around booking, the server's part ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_small_1095_test.mjs
// Part A: on the November night the clocks go back, 1 to 2 AM comes twice, and a booking then said "1:30 AM Pacific time"
// without which of the two. Now it says "(before the clocks go back)", and what it says is held here to the moment the
// booking is kept at. Part B: a site published here once and later hosted elsewhere went by its last published copy for
// good, so hours opened since never took a booking; it goes by what is typed, as a site never published does. Part C: the
// sentence about hours that wait for a publish left out a day next to a special date when the hours run past midnight; over
// random weeks it names every day, checked against a second reading of the hours, minute by minute. The pages' own part is
// tests/e2e/booking-small-1095.spec.ts. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2027-11-01T17:00:00Z');   // Monday Nov 1 2027, 10 am in Burbank; the clocks go back on Sunday Nov 7, 2 AM

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('RESEND_KEY', 'test-resend-key');    // every email is caught below
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest({ notNull: true, parts: true,
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const fake = globalThis.fetch;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let road = null, asked = [], mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), path = decodeURIComponent(u.split('/rest/v1/')[1] || ''), get = (init.method || 'GET').toUpperCase() === 'GET';
  if (path.startsWith('rpc/rate_hit')) return answer(true);
  if (u.startsWith('https://api.resend.com/')) { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'e1' }); }
  if (path && get) asked.push(path);
  return (path && get && road && road(path)) || fake(url, init);
};
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };
const settled = async () => { while (later.length) await Promise.allSettled(later.splice(0)); };

const P = '../../supabase/functions/presence';
const W = await import(`${P}/lib/booking_words.ts`);
const B = await import(`${P}/lib/booking.ts`);
const Z = await import(`${P}/lib/zoned_time.ts`);
const { hoursNote } = await import(`${P}/lib/hours_note.ts`);
const { liveCopy } = await import(`${P}/lib/live_hours.ts`);
const R = await import(`${P}/routes/booking.ts`);
const FC = await import(`${P}/lib/form_check.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);

const LA = 'America/Los_Angeles', NY = 'America/New_York', DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], NINE = [['09:00', '17:00']];
const week = (days) => DAYS.map((day) => ({ day, closed: !days[day]?.length, intervals: (days[day] || []).map(([open, close]) => ({ open, close })) }));
const shut = (date) => ({ date, label: 'Closed', closed: true, intervals: [] });
const open = (date, ...iv) => ({ date, label: 'Special', closed: false, intervals: iv.map(([a, b]) => ({ open: a, close: b })) });

// ═══ B. a site that went elsewhere, and the routes for part A ═══
const SITE = '5e000000-0000-4000-8000-000000001095', TYPE = 'a1000000-0000-4000-8000-000000001095', CLIENT = 'c1000000-0000-4000-8000-000000001095';
const place = (x = {}) => ({ address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: LA, hours: week({}), holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', hours_mode: '', goes_to_customers: false, ...x });
function seed({ typed = {}, live = null, edition = 'presence', book = {} } = {}) {
  road = null;
  const snap = 'd1000000-0000-4000-8000-000000001095';
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition, last_published_at: live ? '2027-10-01T00:00:00Z' : null }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: LA, slot_interval_min: 30, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true, ...book }],
    presence_locations: [{ id: 'f1000000-0000-4000-8000-000000001095', site_id: SITE, created_at: '2026-01-01T00:00:00Z', ...place(typed) }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 30, price_cents: null, description: '', active: true, deleted_at: null, sort_order: 0 }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_sales_templates: [],
    presence_snapshots: live ? [{ id: snap, site_id: SITE, created_at: '2027-10-01T00:00:00Z', content: { identity: { business_name: 'Example Cuts', phone: '', email: '' }, locations: [place(live)], settings: { industry: 'salon' } } }] : [],
    presence_publishes: live ? [{ id: crypto.randomUUID(), site_id: SITE, snapshot_id: snap, status: 'live', kind: 'publish', created_at: '2027-10-01T00:00:00Z' }] : [],
  });
  asked = []; mail = [];
}
const headers = { 'cf-connecting-ip': '203.0.113.95', 'content-type': 'application/json' };
const slotsOn = async (date) => { const r = await R.handleBookingSlots(new Request(`https://x.example/book/${SITE}/slots?type=${TYPE}&date=${date}`, { headers }), SITE, {}); const j = await r.json(); return r.status === 200 ? j.data.slots.map((x) => x.slice(11)) : r.status; };
const book = async (slot) => { const r = await R.handleBookingCreate(new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify({ type_id: TYPE, slot_start: slot, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10) }) }), SITE, {}); await settled(); return { status: r.status, ...(await r.json()) }; };
const SUN = '2027-11-14', TUE = '2027-11-16', WEEKDAYS = Object.fromEntries(DAYS.slice(0, 5).map((d) => [d, NINE]));
{
  const typed = { hours: week({ ...WEEKDAYS, sun: NINE }) }, live = { hours: week(WEEKDAYS) };
  seed({ typed, live });
  eq('B1: a site on our host: a Sunday opened since the publish waits for the next one', [await slotsOn(SUN), (await slotsOn(TUE)).length], [[], 16]);
  seed({ typed, live, edition: 'monitor' });
  eq('B2: hosted elsewhere, with a publish of ours long ago: there is no publish to wait for, so Sunday is open', [(await slotsOn(SUN)).length, (await slotsOn(TUE)).length], [16, 16]);
  eq('B3: …it has no live copy here at all, in one read', [await liveCopy(SITE), asked.length > 0, (asked = [], await liveCopy(SITE), asked.length)], [null, true, 1]);
  seed({ typed: { hours: week({ sun: NINE }) }, live, edition: 'monitor' });
  eq('B4: …and a day taken away stops, as everywhere', [(await slotsOn(SUN)).length, await slotsOn(TUE)], [16, []]);
  seed({ typed, live, edition: 'monitor' }); road = (p) => (p.includes('presence_snapshots!') ? answer({ code: 'PGRST200', message: 'no relationship' }, 400) : null);
  eq('B5: the way round, where the joined read isn’t taken, says the same', (await slotsOn(SUN)).length, 16);
  const busy = road; road = (p) => busy(p) || (p.startsWith('presence_sites?') && p.includes('edition') ? answer({ message: 'busy' }, 500) : null);
  eq('B6: …and which host it is on, unread, is no answer: try again', await slotsOn(SUN), 503);
  seed({ typed, live }); road = busy;
  eq('B7: a site on our host, the way round, still waits', await slotsOn(SUN), []);
  road = null;
}

// ═══ A. the hour that comes twice ═══
{
  const say = (x, tz = LA, ms) => W.humanSlot(x, tz, ms);
  eq('A1: 1:30 AM on Nov 7 comes twice in Burbank, and the words say which', [say('2027-11-07T01:30'), say('2027-11-07T01:00'), say('2027-11-07T01:55')].map((x) => x.split(' at ')[1]), ['1:30', '1:00', '1:55'].map((t) => `${t} AM Pacific time (before the clocks go back)`));
  eq('A2: the times beside it come once, and so does 1:30 on any other night', [say('2027-11-07T00:55'), say('2027-11-07T02:00'), say('2027-11-08T01:30'), say('2027-03-14T01:30'), say('2027-11-07T01:30', 'America/Phoenix'), say('2027-11-07T01:30', 'Nowhere/Land')].filter((x) => /clocks/.test(x)), []);
  eq('A3: without a clock to name, as in the owner’s own lists, nothing is added', W.humanSlot('2027-11-07T01:30'), 'Sunday, Nov 7 at 1:30 AM');
  // held to the moment itself, in each zone a business can pick, all through the year: the clock's own short name before and after
  const ZONES = [LA, 'America/Denver', 'America/Chicago', NY, 'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Australia/Sydney'], wrong = []; let twice = 0, seen = 0;
  for (const tz of ZONES) for (let wall = Date.UTC(2027, 0, 1); wall < Date.UTC(2028, 0, 1); wall += 30 * 60_000) {
    const kept = Z.wallToUtc(wall, tz); if (Z.utcToWall(kept, tz) !== wall) continue;   // a time the clocks skip in March
    const w = say(Z.wallString(wall), tz), others = [kept - 3_600_000, kept + 3_600_000].filter((ms) => Z.utcToWall(ms, tz) === wall); seen++;
    const want = !others.length ? '' : others[0] > kept ? ' (before the clocks go back)' : ' (after the clocks go back)'; if (want) twice++;
    if (!w.endsWith(`${W.zoneWords(tz)}${want}`)) wrong.push([tz, Z.wallString(wall), w]);
  }
  eq('A4: in every zone on the picker, all year, the words say which exactly when there are two, and the one that is kept', [wrong.slice(0, 2), twice, seen > 150_000], [[], 14, true]);
  // the moment is known where a payment has to be in by then: it can be the second of the two
  const first = Date.parse('2027-11-07T08:40:00Z'), clockAt = (ms) => say(Z.wallString(Z.utcToWall(ms, LA)), LA, ms).split(' at ')[1];
  eq('A5: a moment says its own: 1:40 AM twice, an hour apart', [clockAt(first), clockAt(first + 3_600_000), clockAt(first + 7_200_000)], ['1:40 AM Pacific time (before the clocks go back)', '1:40 AM Pacific time (after the clocks go back)', '2:40 AM Pacific time']);

  // a booking, end to end: open around the clock, live and typed
  seed({ typed: { hours_mode: 'always' }, live: { hours_mode: 'always' } });
  const b = await book('2027-11-07T01:30'), row = db.tables.presence_appointments[0], WHEN = 'Sunday, Nov 7 at 1:30 AM Pacific time (before the clocks go back)';
  eq('A6: booked: kept at the first of the two, and the page says so', [b.status, row?.slot_start, b.data?.message?.includes(WHEN)], [200, '2027-11-07T08:30:00.000Z', true]);
  const theirs = mail.find((m) => String(m.to).includes('pat@example.com'));
  ok('A7: the customer’s email says it too', !!theirs && theirs.html.includes(WHEN), JSON.stringify(theirs?.html || '').slice(0, 200));
  const own = await R.handleBookingAppointments(new Request('https://x.example/bookings/appointments', { headers }), { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, {}).then((r) => r.json());
  eq('A8: Bookings gets the words beside the booking’s time', own.data?.appointments?.[0]?.clock, 'Pacific time (before the clocks go back)');
  // a time held for its deposit until the second 1:40: after booking, and on the customer's own page
  const UNTIL = '1:40 AM Pacific time (after the clocks go back)', by = first + 3_600_000;
  ok('A9: a time held for a deposit says which 1:40 it is held until', R.heldMessage('Haircut', WHEN, 2000, null, by, LA).includes(`held for you until ${UNTIL}.`), R.heldMessage('Haircut', WHEN, 2000, null, by, LA));
  Object.assign(row, { status: 'held', deposit_cents: 2000, deposit_state: 'due', deposit_url: 'https://checkout.stripe.com/c/pay/x', deposit_refund_hours: null, hold_until: new Date(by + 2 * 60_000).toISOString() });
  const page = await R.handleManageGet(new Request(`https://x.example/book/manage?t=${encodeURIComponent(await BL.manageToken(row.id))}`, { headers }), {}).then((r) => r.json());
  eq('A10: …and so does its own page', [page.data?.state, page.data?.deposit?.held_until], ['held', UNTIL]);
}

// ═══ C. every day that waits is named ═══
{
  let n = 1095; const rnd = (k) => { n = (Math.imul(n ^ (n >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return n % k; };
  const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], TODAY = '2027-11-01', add = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
  const hrs = (x) => ({ ...B.normalizeBookingConfig({ slot_interval_min: 30, lead_time_hours: 0, max_days_ahead: 20, timezone: LA }), ...B.bookingHoursFromBusiness(week(x.days), x.special) });
  const evening = () => [[`${18 + rnd(4)}:00`, ['23:00', '00:00', '01:00', '02:00', '04:00'][rnd(5)]]], small = () => [['00:00', `0${1 + rnd(4)}:00`]];
  const list = () => [[], NINE, evening(), [...small(), ...evening()], [...NINE, ...evening()], small()][rnd(6)];
  const shop = () => ({ days: Object.fromEntries(DAYS.map((d) => [d, list()])), special: Array.from({ length: 14 }, (_, i) => add(TODAY, i)).filter(() => rnd(4) === 0).map((d) => (rnd(2) ? shut(d) : open(d, ...(list().length ? list() : NINE)))).filter((s) => s.closed || s.intervals.length) });
  // half of them say the same week another way: an evening past midnight as two halves, the second on the next day. Only a special date tells those apart
  const halves = (y) => DAYS.forEach((d, i) => { const last = y.days[d].at(-1); if (!last || last[0] < '18:00' || !/^0[1-9]/.test(last[1]) || y.days[DAYS[(i + 1) % 7]].some(([a]) => a === '00:00')) return;
    y.days[DAYS[(i + 1) % 7]] = [['00:00', last[1]], ...y.days[DAYS[(i + 1) % 7]]]; last[1] = '00:00'; });
  const but = (x) => { const y = JSON.parse(JSON.stringify(x)); if (rnd(2)) { halves(y); return y; } if (rnd(3)) y.days[DAYS[rnd(7)]] = list(); if (!rnd(3)) y.special = y.special.filter(() => rnd(3)); return y; };
  /** A second reading, minute by minute, sharing nothing with lib/booking.ts: the day an open minute's opening starts on, or ''. A date marked closed takes nothing after midnight either. */
  const opens = (x, date, m) => { for (const back of [0, -1]) {
    const d = add(date, back), at = m - back * 1440, s = x.special.find((e) => e.date === d);
    if (back && x.special.find((e) => e.date === date)?.closed) continue;
    const pairs = s ? s.intervals.map((i) => [i.open, i.close]) : x.days[DAYS[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]];
    if (pairs.some(([a, z]) => { const [p, q] = [a, z].map((t) => +t.slice(0, 2) * 60 + +t.slice(3)); return p !== q && at >= p && at < (q > p ? q : q + 1440); })) return d; } return ''; };
  const missed = { more: [], less: [] }, idle = [], empty = []; let apart = 0, same = 0;
  for (let i = 0; i < 600; i++) {
    const typed = shop(), live = but(typed), T = hrs(typed), L = hrs(live), says = B.hoursApart(T, L, TODAY, add(TODAY, 13));
    for (const [key, x, y] of [['more', typed, live], ['less', live, typed]]) {
      const need = new Set();
      for (let k = 1; k < 13; k++) for (let m = 0; m < 1440; m += 30) { const at = add(TODAY, k), d = opens(x, at, m); if (d && !opens(y, at, m)) need.add(`${d} ${at}`); }
      const named = (d) => says[key].includes(d) || says[key].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
      if (need.size) apart++; else same++;
      // named by the day its evening starts, or by the date itself, when that is the one that was closed
      const lost = [...need].filter((d) => !d.split(' ').some(named) && d >= TODAY); if (lost.length) missed[key].push([i, lost, says[key]]);
      const extra = says[key].filter((d) => typeof d === 'string' && says[key].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) && ![...typed.special, ...live.special].some((s) => s.date === d)); if (extra.length) idle.push([i, extra]);
      // and a date that is named has something to say: hours of its own, or the end of an evening, that the other one lacks
      const nothing = says[key].filter((d) => typeof d === 'string' && d > add(TODAY, 1) && d < add(TODAY, 12) && ![...need].some((n) => n.split(' ').includes(d))); if (nothing.length) empty.push([i, key, nothing]);
    }
  }
  eq('C1: over 600 random weeks with special dates and late nights, every day that waits is named', [missed.more.length, missed.more[0] ?? null], [0, null]);
  eq('C2: …and every day that has stopped already', [missed.less.length, missed.less[0] ?? null], [0, null]);
  eq('C3: …none twice, as its weekday and again as a date that has no hours of its own', [idle.length, idle[0] ?? null, apart > 200, same > 200], [0, null, true, true]);
  eq('C9: …and no date is named for nothing', [empty.length, empty[0] ?? null], [0, null]);
  // the plainest case, in words: Friday runs to 2 AM as one evening, or as two halves; Friday the 5th is closed, so its second half goes with it
  const one = { days: { fri: [['18:00', '02:00']] }, special: [shut('2027-11-05')] }, two = { days: { fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] }, special: [shut('2027-11-05')] };
  const note = (t, l) => hoursNote({ on: true, own: false, week: week(t.days), typed: hrs(t), live: hrs(l), goes: { typed: false, live: false }, today: TODAY });
  ok('C4: the day after a closed Friday says that its first hours wait', note(two, one).includes('Hours you added start taking bookings when you publish: Nov 6.'), note(two, one));
  ok('C5: …or that they have stopped', note(one, two).includes('Hours you took away have stopped taking bookings already: Nov 6.'), note(one, two));
  // a bar that is open late on Fridays and Saturdays closes Saturday the 6th: that is the day it is told of, not Friday for its two hours past midnight too
  const late = { days: { fri: [['18:00', '02:00']], sat: [['18:00', '02:00']] }, special: [] }, off = { ...late, special: [shut('2027-11-06')] }, FRI = { days: { fri: [['18:00', '02:00']] }, special: [] };
  ok('C6: a day closed in the middle of late nights is named alone', note(off, late).includes('Hours you took away have stopped taking bookings already: Nov 6. '), note(off, late));
  ok('C7: …and so is one that only had the end of Friday’s evening', note({ ...FRI, special: [shut('2027-11-06')] }, FRI).includes('Hours you took away have stopped taking bookings already: Nov 6. '), note({ ...FRI, special: [shut('2027-11-06')] }, FRI));
  ok('C8: …and one opened again says that it waits', note(late, off).includes('Hours you added start taking bookings when you publish: Nov 6.'), note(late, off));
  // Friday's last two hours fall to a Saturday that is closed in both, so they wait for nothing; only the new Sunday does
  const both = { ...FRI, special: [shut('2027-11-06')] }, more = { ...both, days: { ...FRI.days, sun: NINE } };
  ok('C10: an evening cut short by a closed day in both is not a difference', note(more, both).includes('Hours you added start taking bookings when you publish: Sunday.'), note(more, both));
}

const good = results.filter(Boolean).length;
console.log(`\n════ SMALL THINGS AROUND BOOKING (builder item 1095): ${good}/${results.length} PASSED ════`);
if (good !== results.length) Deno.exit(1);
