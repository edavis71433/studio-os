// ── Builder item 978, second half: a time is offered only when the live site and the typed hours both have it open ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_live_978_test.mjs
// Booking went by hours nobody had published: a Sunday just typed could be booked while the live page still said Closed.
// Now a day marked closed stops at once, and a day opened starts with the publish. The same for special dates, "We go to
// our customers" (the address is asked for while either says so) and the kind of business (a health practice's bookings
// name no treatment while either is one). A site never published goes by what is typed. When the live copy can't be read
// no time is offered, booked or moved to, and the visitor is asked to try again. Part A holds the slot engine to it, with
// random weeks checked against a second reading of the hours. Part B drives the visitor's, the customer's and the owner's
// routes on the stand-in database, with the live copy made by the real serializer. Part C is what the owner is told, on
// the Hours card and in Bookings. Part D is the calendar entry of a booking the business travels to. Part E is a publish
// writing what the booking form offers into the pages. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z');   // Monday Jan 4 2027, 10 am in Burbank

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');   // part E publishes to a stand-in host
Deno.env.set('RESEND_KEY', 'test-resend-key');    // and every email is caught below
for (const k of ['STRIPE_CONNECT_WEBHOOK_SECRET', 'OPS_ALERT_EMAIL']) Deno.env.delete(k);
const db = installFakePostgrest({ notNull: true, parts: true,
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const fake = globalThis.fetch;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let road = null, asked = [], host = null, mail = [];   // road: how the database answers some reads, for a check; host: the stand-in for Netlify
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), path = decodeURIComponent(u.split('/rest/v1/')[1] || ''), get = (init.method || 'GET').toUpperCase() === 'GET';
  if (path.startsWith('rpc/rate_hit')) return answer(true);
  if (u.startsWith('https://api.resend.com/')) { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'e1' }); }
  if (host && u.startsWith('https://api.netlify.com/')) return host(new URL(u).pathname.replace('/api/v1', ''), init);
  if (path && get) asked.push(path);
  return (path && get && road && road(path)) || fake(url, init);
};
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };
const settled = async () => { while (later.length) await Promise.allSettled(later.splice(0)); };

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/booking.ts`);
const R = await import(`${P}/routes/booking.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const FC = await import(`${P}/lib/form_check.ts`);
const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
const manifest = JSON.parse(await Deno.readTextFile(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/manifest.json', import.meta.url)));

const LA = 'America/Los_Angeles';
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const FRI = '2027-01-08', SAT = '2027-01-09', SUN = '2027-01-10', MON = '2027-01-11', TUE = '2027-01-12', WED = '2027-01-13', THU = '2027-01-14';
const week = (days) => Object.entries(days).map(([day, iv]) => ({ day, closed: !iv.length, intervals: iv.map(([open, close]) => ({ open, close })) }));
const on = (days, iv) => Object.fromEntries(days.map((d) => [d, iv]));
const NINE = [['09:00', '17:00']], WEEKDAYS = on(DAYS.slice(0, 5), NINE);
const hours = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${String(from + i).padStart(2, '0')}:00`);
const shut = (date) => ({ date, label: 'Closed', closed: true, intervals: [] });
const open = (date, ...iv) => ({ date, label: 'Special', closed: false, intervals: iv.map(([a, b]) => ({ open: a, close: b })) });

// ═══ A. the slot engine: open in both ═══
{
  const hrs = (days, special = []) => ({ ...B.normalizeBookingConfig({ slot_interval_min: 60, lead_time_hours: 0, max_days_ahead: 365, timezone: LA }), ...B.bookingHoursFromBusiness(week(days), special) });
  const times = (date, config, o = {}) => B.generateSlots({ date, config: { ...config, slot_interval_min: o.step || 60 }, duration_min: o.long || 60, now_local: '2027-01-04T10:00', booked: [] }).map((x) => x.slice(11));
  const both = (date, typed, live, o) => times(date, { ...typed, also: live }, o);
  eq('A1: Monday marked closed stops at once, though the live site has it open', both(MON, hrs({ ...WEEKDAYS, mon: [] }), hrs(WEEKDAYS)), []);
  eq('A2: a Sunday just opened waits: the live site has it closed. Once both have it, it is offered', [both(SUN, hrs({ sun: NINE }), hrs(WEEKDAYS)), both(SUN, hrs({ sun: NINE }), hrs({ sun: NINE }))], [[], hours(9, 16)]);
  eq('A3: hours made shorter count at once, hours made longer wait', [both(MON, hrs({ mon: [['10:00', '15:00']] }), hrs(WEEKDAYS)), both(MON, hrs({ mon: [['08:00', '20:00']] }), hrs(WEEKDAYS))], [hours(10, 14), hours(9, 16)]);
  eq('A4: hours moved from 10 to 6 to 8 to 2: what is in both', both(MON, hrs({ mon: [['08:00', '14:00']] }), hrs({ mon: [['10:00', '18:00']] })), hours(10, 13));
  eq('A5: a lunch break typed in, or typed out: no hour runs over it', [both(MON, hrs({ mon: [['09:00', '12:00'], ['13:00', '17:00']] }), hrs(WEEKDAYS)), both(MON, hrs(WEEKDAYS), hrs({ mon: [['09:00', '12:00'], ['13:00', '17:00']] }))], [[...hours(9, 11), ...hours(13, 16)], [...hours(9, 11), ...hours(13, 16)]]);
  const to2 = { fri: [['18:00', '02:00']] }, to12 = { fri: [['18:00', '00:00']] };
  eq('A6: Friday made longer, from midnight to 2 AM, waits; made shorter, it counts at once', [both(FRI, hrs(to2), hrs(to12)), both(SAT, hrs(to2), hrs(to12)), both(SAT, hrs(to12), hrs(to2))], [hours(18, 23), [], []]);
  eq('A7: the same evening written two ways is no change', [both(FRI, hrs({ fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] }), hrs(to2), { step: 30 }).at(-1), both(SAT, hrs({ fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] }), hrs(to2)), both(SAT, hrs(to2), hrs({ fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] }))], ['23:30', ['00:00', '01:00'], ['00:00', '01:00']]);
  eq('A8: after midnight each time comes once, whichever half cuts the evening', both(SAT, hrs({ fri: [['18:00', '03:00']], sat: [['02:00', '10:00']] }), hrs({ sat: [['01:00', '05:00']] }), { step: 30 }), ['01:00', '01:30', '02:00', '02:30', '03:00', '03:30', '04:00']);
  eq('A8b: …and they go on in step with the evening both have, not with the one typed', [both(FRI, hrs(to2), hrs({ fri: [['18:30', '02:00']] })).at(-1), both(SAT, hrs(to2), hrs({ fri: [['18:30', '02:00']] }))], ['23:30', ['00:30']]);
  eq('A9: a special date typed closed stops at once, one typed open waits, and shorter hours typed for it count at once',
    [both(WED, hrs(WEEKDAYS, [shut(WED)]), hrs(WEEKDAYS)), both(SAT, hrs(WEEKDAYS, [open(SAT, ['10:00', '14:00'])]), hrs(WEEKDAYS)), both(WED, hrs(WEEKDAYS, [open(WED, ['12:00', '15:00'])]), hrs(WEEKDAYS))], [[], [], hours(12, 14)]);
  eq('A10: a special date taken off the list again waits too: the live site still says Closed that day', both(WED, hrs(WEEKDAYS), hrs(WEEKDAYS, [shut(WED)])), []);
  eq('A11: a date closed on the live site takes nothing after midnight either, as one typed closed doesn’t', [both(SAT, hrs(to2), hrs(to2, [shut(SAT)])), both(SAT, hrs(to2, [shut(SAT)]), hrs(to2))], [[], []]);
  const od = (typed, live) => B.openDays({ from: MON, to: SUN.replace('10', '17'), config: { ...typed, also: live }, duration_min: 60, now_local: `${SAT}T12:00`, taken: () => [] });
  eq('A12: the open days and the next opening go by both', [od(hrs({ ...WEEKDAYS, mon: [], sat: NINE, sun: NINE }), hrs(WEEKDAYS)).open, od(hrs({ ...WEEKDAYS, mon: [], sat: NINE, sun: NINE }), hrs(WEEKDAYS)).next], [[TUE, WED, THU, '2027-01-15'], `${TUE}T09:00`]);

  // random weeks, the same ones at every run
  let n = 978; const rnd = (k) => { n = (Math.imul(n ^ (n >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return n % k; };
  const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const list = (grid) => Array.from({ length: rnd(3) }, () => { const a = rnd(1440 / grid) * grid, len = (1 + rnd(16 * 60 / grid)) * grid; return [hm(a), hm(a + len)]; });
  const DATES = [FRI, SAT, SUN, MON, TUE, WED, THU];
  const business = (grid) => ({ days: Object.fromEntries(DAYS.map((d) => [d, list(grid)])), special: DATES.filter(() => rnd(5) === 0).map((d) => (rnd(2) ? shut(d) : open(d, ...list(grid)))) });
  /** A second reading of the hours, minute by minute, that shares nothing with lib/booking.ts: is the minute `m` of `date` open? */
  const isOpen = (x, date, m) => [0, -1].some((back) => {
    const at = new Date(Date.parse(`${date}T00:00:00Z`) + back * 86_400_000), d = at.toISOString().slice(0, 10), minute = m - back * 1440;
    const s = x.special.find((e) => e.date === d), pairs = s ? s.intervals.map((i) => [i.open, i.close]) : x.days[DAYS[(at.getUTCDay() + 6) % 7]];
    return pairs.some(([a, z]) => { const [p, q] = [a, z].map((t) => +t.slice(0, 2) * 60 + +t.slice(3)); return p !== q ? minute >= p && minute < (q > p ? q : q + 1440) : p === 0 && !s && minute < 1440; });
  });
  let same = 0, and = 0, inside = 0, offered = 0; const wrong = [];
  for (let i = 0; i < 400; i++) {
    const x = business(30), y = business(30), u = business(5), v = business(5), long = [30, 60, 90, 240][rnd(4)];
    for (const d of DATES) {
      const X = hrs(x.days, x.special), Y = hrs(y.days, y.special), U = hrs(u.days, u.special), V = hrs(v.days, v.special), o = { step: 30, long };
      if (JSON.stringify(both(d, U, U, o)) === JSON.stringify(times(d, U, o))) same++; else wrong.push(['same', d, u]);
      const alone = [times(d, X, o), times(d, Y, o)];
      if (JSON.stringify(both(d, X, Y, o)) === JSON.stringify(alone[0].filter((t) => alone[1].includes(t)))) and++; else wrong.push(['and', d, x, y, long]);
      const got = both(d, U, V, o); offered += got.length;
      if (got.every((t) => { const m = +t.slice(0, 2) * 60 + +t.slice(3); return Array.from({ length: long }, (_, k) => m + k).every((k) => (k < 1440 ? [u, v].every((w) => isOpen(w, d, k)) : [u, v].every((w) => isOpen(w, new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), k - 1440)))); })) inside++; else wrong.push(['inside', d, u, v, long, got]);
    }
  }
  eq('A13: over 400 random weeks, typed the same as live gives the times it always gave', [same, wrong.filter((w) => w[0] === 'same').slice(0, 1)], [2800, []]);
  eq('A14: …two different ones give just the times both would give alone', [and, wrong.filter((w) => w[0] === 'and').slice(0, 1)], [2800, []]);
  eq('A15: …and every minute of every time offered is open in both, by a second reading of the hours', [inside, offered > 1000, wrong.filter((w) => w[0] === 'inside').slice(0, 1)], [2800, true, []]);
}

// ═══ B. the routes ═══
const SITE = '5e000000-0000-4000-8000-000000009782', TYPE = 'a1000000-0000-4000-8000-000000009782', CLIENT = 'c1000000-0000-4000-8000-000000009782';
const PLACE = { address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: LA, hours: week({ ...on(DAYS, []), ...WEEKDAYS }), holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' };
const place = ({ days, ...x } = {}) => ({ ...PLACE, ...(days ? { hours: week({ ...on(DAYS, []), ...days }) } : {}), ...x });   // all seven days, as the page keeps them
/** A version as a publish keeps it, by the real serializer. */
const version = ({ kind = 'salon', ...x } = {}) => buildSnapshot({ presence_identity: [{ business_name: 'Example Cuts', description: 'Haircuts.' }], presence_locations: [place(x)], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [], presence_redirects: [],
  presence_settings: [{ industry_key: kind }], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [] }, manifest, { templateSlug: 'harbor', templateVersion: '1.0.0', now: '2027-01-01T00:00:00.000Z' }).snapshot.content;
let turn = 0;
/** A publish of that version, the newest so far. */
function publish(x, over = {}, content = version(x)) {
  const id = crypto.randomUUID(), at = new Date(Date.parse('2027-01-02T00:00:00Z') + ++turn * 60_000).toISOString();
  (db.tables.presence_snapshots ||= []).push({ id, site_id: SITE, created_at: at, content });
  (db.tables.presence_publishes ||= []).push({ id: crypto.randomUUID(), site_id: SITE, snapshot_id: id, status: 'live', kind: 'publish', created_at: at, ...over });
}
/** `typed` is what Business details holds, `live` what the live site has (none: never published); `book` is Bookings' own card. */
function seed({ typed = {}, live = null, book = {} } = {}) {
  road = null;
  const { kind = 'salon', ...x } = typed;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: LA, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true, ...book }],
    presence_locations: [{ id: 'f1000000-0000-4000-8000-000000009782', site_id: SITE, created_at: '2026-01-01T00:00:00Z', hours_mode: '', goes_to_customers: false, ...place(x) }],
    presence_settings: [{ site_id: SITE, industry_key: kind }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 60, price_cents: 5000, description: 'Wash and cut.', active: true, deleted_at: null, sort_order: 0 }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_sales_templates: [], presence_publishes: [], presence_snapshots: [],
  });
  if (live) publish(live);
  asked = []; mail = [];
}
const headers = { 'cf-connecting-ip': '203.0.113.79', 'content-type': 'application/json' };
const get = async (fn, path) => { const r = await fn(new Request(`https://x.example/book/${SITE}/${path}`, { headers }), SITE, {}); return { status: r.status, ...(await r.json()) }; };
const types = () => get(R.handleBookingTypes, 'types');
const slots = (date) => get(R.handleBookingSlots, `slots?type=${TYPE}&date=${date}`);
const days = (from, to) => get(R.handleBookingDays, `days?type=${TYPE}&from=${from}&to=${to}`);
const slotsOn = async (date) => ((await slots(date)).data?.slots || []).map((x) => x.slice(11));
const send = async (fn, body, ...rest) => { const r = await fn(new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify(body) }), ...rest, {}); await settled(); return { status: r.status, ...(await r.json()) }; };
const book = async (slot, over = {}) => send(R.handleBookingCreate, { type_id: TYPE, slot_start: slot, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10), ...over }, SITE);
const appts = () => db.tables.presence_appointments;
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' }, SITE_ROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const TRY = { types: 'We couldn’t load the services just now. Please try again in a minute.', times: 'We couldn’t check the open times just now. Please try again in a minute.', book: 'We couldn’t check that time just now, so nothing is booked yet. Please try again in a minute.', move: 'We couldn’t check that time just now, so your booking hasn’t moved. Please try again in a minute.' };
{
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE } } });
  eq('B1: a site never published goes by what is typed', [await slotsOn(SUN), (await days(SAT, MON)).data.open], [hours(9, 16), [SUN, MON]]);

  // a day closed, a day opened
  seed({ typed: { days: { ...WEEKDAYS, mon: [], sun: NINE } }, live: {} });
  const d = (await days(FRI, TUE)).data;
  eq('B2: a published site: Monday, just marked closed, is offered no more; Sunday, just opened, not yet; the other days as before', [await slotsOn(MON), await slotsOn(SUN), await slotsOn(TUE), d.open], [[], [], hours(9, 16), [FRI, TUE]]);
  const no = [await book(`${MON}T10:00`), await book(`${SUN}T10:00`)];
  eq('B3: …and neither can be booked by a page that still shows it', [no.map((x) => [x.status, x.error]), appts().length], [[[409, 'slot_taken'], [409, 'slot_taken']], 0]);
  publish({ days: { ...WEEKDAYS, mon: [], sun: NINE } });
  const opened = await slotsOn(SUN), b = await book(`${SUN}T10:00`);
  eq('B4: once that is published Sunday can be booked, and Monday stays closed', [opened, b.status, appts()[0]?.slot_start_local, await slotsOn(MON)], [hours(9, 16), 200, `${SUN}T10:00`, []]);
  seed({ typed: { days: { ...WEEKDAYS, mon: [] } }, live: {} });
  eq('B5: the next opening passes over the day just closed', [(await days(MON, FRI.replace('08', '15'))).data.open, (await days(MON, MON)).data.next], [[TUE, WED, THU, '2027-01-15'], '2027-01-05T09:00']);

  // the other ways hours are kept
  seed({ typed: { hours_mode: 'always' }, live: {} });
  eq('B6: Open 24 hours, chosen and not published: the hours the live site shows', [await slotsOn(TUE), await slotsOn(SAT)], [hours(9, 16), []]);
  publish({ hours_mode: 'always' });
  eq('B7: …and all day once it is', [await slotsOn(TUE), await slotsOn(SAT)], [hours(0, 23), hours(0, 23)]);
  seed({ typed: {}, live: { hours_mode: 'always' } });
  eq('B8: back from Open 24 hours to a week: the week counts at once', [await slotsOn(TUE), await slotsOn(SAT)], [hours(9, 16), []]);
  seed({ typed: { holiday_exceptions: [shut(WED), open(SAT, ['10:00', '13:00'])] }, live: { holiday_exceptions: [shut(THU)] } });
  eq('B9: special dates: one typed closed stops at once, one typed open waits, and one just taken off the list is still closed on the live site', [await slotsOn(WED), await slotsOn(SAT), await slotsOn(THU), await slotsOn(TUE)], [[], [], [], hours(9, 16)]);
  const own = [[], [{ start: '08:00', end: '12:00' }], [], [], [], [], [{ start: '10:00', end: '14:00' }]];
  seed({ typed: { days: {}, holiday_exceptions: [shut(MON)] }, live: {}, book: { weekly: own } });
  eq('B10: booking hours of their own have no draft, so they count at once, whatever the site’s own week says; the special dates go by both', [await slotsOn(SAT), await slotsOn(MON), await slotsOn('2027-01-18')], [hours(10, 13), [], hours(8, 11)]);
  seed({ typed: { hours_mode: 'appointment', days: { ...WEEKDAYS, mon: [] } }, live: { hours_mode: 'appointment' } });
  eq('B11: By appointment: bookings follow the weekly hours kept under it, live and typed', [await slotsOn(MON), await slotsOn(TUE)], [[], hours(9, 16)]);

  // which version is the live one
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE } }, live: {} });
  publish({ days: { ...WEEKDAYS, sun: NINE } }, { status: 'deploying' });
  const up = await slotsOn(SUN); db.tables.presence_publishes.at(-1).status = 'failed'; const failed = await slotsOn(SUN); db.tables.presence_publishes.at(-1).status = 'live';
  eq('B12: a publish still going up, or one that failed, opens nothing; one that is live does', [up, failed, await slotsOn(SUN)], [[], [], hours(9, 16)]);
  publish({});   // an earlier version put back: it says Closed on Sunday, while what is typed stays as it was
  eq('B13: an earlier version published again: Sunday stops again', await slotsOn(SUN), []);
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE } } }); publish({}, { status: 'deploying' });
  eq('B14: the first publish still going up: what is typed, as before it', await slotsOn(SUN), hours(9, 16));
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE } }, live: {} }); db.tables.presence_publishes[0].snapshot_id = null;
  eq('B15: a live version whose copy was cleared long ago is no read that failed: what is typed is all there is', [await slotsOn(SUN), (await types()).status], [hours(9, 16), 200]);
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE } }, live: {} });
  const old = db.tables.presence_snapshots[0].content; for (const k of ['hours_mode', 'goes_to_customers', 'holiday_exceptions', 'timezone']) delete old.locations[0][k]; delete old.settings.industry;
  eq('B16: a version from before those choices were kept: its week counts, and nothing else is on', [await slotsOn(SUN), await slotsOn(TUE), (await types()).data.goes_out, (await types()).data.no_note], [[], hours(9, 16), undefined, undefined]);
  seed({ typed: {}, live: {} }); db.tables.presence_snapshots[0].content.locations = [];
  eq('B17: a live version with no location shows no hours, so times start with the publish', await slotsOn(TUE), []);
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE, mon: [] } }, live: {} });
  db.tables.presence_sites[0].offline_at = '2027-01-03T00:00:00Z';
  eq('B18: a site taken offline for a while goes by both as well: Bring back online puts that same version up again', [await slotsOn(SUN), await slotsOn(MON), await slotsOn(TUE)], [[], [], hours(9, 16)]);

  // the joined read, and the way round it
  seed({ typed: { days: { ...WEEKDAYS, sun: NINE } }, live: {} });
  await slots(TUE); const joined = asked.filter((p) => /^presence_(publishes|snapshots)\?/.test(p));
  road = (p) => (p.includes('presence_snapshots!') ? answer({ code: 'PGRST200', message: 'Could not find a relationship' }, 400) : null); asked = [];
  eq('B19: the live copy is one read, joined; a database that doesn’t take the join is asked in two, with the same answer', [joined.length, await slotsOn(SUN), await slotsOn(TUE), asked.filter((p) => p.startsWith('presence_snapshots?')).length], [1, [], hours(9, 16), 2]);
  // what the stand-in says to a joined read, so that the check above means something (tests/isolation/db_rules_test.mjs asks the real one)
  road = null; db.refusedOnPurpose = true;
  const { svc } = await import(`${P}/lib/db.ts`), RULE = 'presence_publishes_snapshot_id_fkey';
  const say = async (sel) => { const r = await svc(`presence_publishes?site_id=eq.${SITE}&select=${sel}`); return r.ok ? r.json : [r.status, r.json?.code || r.json?.message]; };
  const had = [await say(`status,copy:presence_snapshots!${RULE}(kind:content->settings->industry,none:content->nope->x)`), await say(`copy:presence_snapshots!no_such_rule(id)`), await say(`copy:presence_snapshots!${RULE}(made_up)`)];
  db.fail.add('presence_snapshots'); had.push(await say(`copy:presence_snapshots!${RULE}(id)`)); db.fail.delete('presence_snapshots');
  db.tables.presence_snapshots = []; had.push(await say(`copy:presence_snapshots!${RULE}(id)`)); db.refusedOnPurpose = false;
  eq('B19b: the stand-in database answers a join as the real one: parts by their names, none as null, a wrong rule or column refused', had, [[{ status: 'live', copy: { kind: 'salon', none: null } }], [400, 'PGRST200'], [400, '42703'], [500, 'boom'], [{ copy: null }]]);
}
// "We go to our customers"
{
  const at = '12 Example Ave, Burbank';
  const ask = async (typed, live) => { seed({ typed: { goes_to_customers: typed }, live: live === null ? null : { goes_to_customers: live } }); const t = (await types()).data.goes_out === true, no = await book(`${TUE}T10:00`), yes = await book(`${TUE}T10:00`, { address: at }); return [t, no.status === 400 ? no.error : no.status, yes.status, appts().at(-1)?.customer_address || '']; };
  eq('B20: just switched on: the address is asked for at once, and a booking without one isn’t taken', await ask(true, false), [true, 'need_address', 200, at]);
  eq('B21: just switched off: asked for until the publish, as the live site still says they come', await ask(false, true), [true, 'need_address', 200, at]);
  eq('B22: off in both, no address is asked for or kept', (await ask(false, false)).slice(0, 2), [false, 200]);
  eq('B23: never published: as it is typed', [(await ask(true, null)).slice(0, 2), (await ask(false, null)).slice(0, 2)], [[true, 'need_address'], [false, 200]]);
}
// the kind of business: a health practice's bookings name no treatment
{
  const kept = async (typed, live) => { seed({ typed: { kind: typed }, live: live === null ? null : { kind: live } }); const t = (await types()).data; await book(`${TUE}T10:00`, { note: 'A private note.' }); return [t.types[0].name, t.no_note === true, appts()[0]?.type_name, appts()[0]?.note]; };
  const private_ = ['1-hour appointment', true, '1-hour appointment', ''], named = ['Haircut', false, 'Haircut', 'A private note.'];
  eq('B24: just made a dental practice: no service name and no note, at once', await kept('dental', 'salon'), private_);
  eq('B25: just made a salon again: the same until the publish', await kept('salon', 'dental'), private_);
  eq('B26: a salon in both, or never published, keeps its names and notes', [await kept('salon', 'salon'), await kept('salon', null)], [named, named]);
  eq('B27: a dental practice never published', await kept('dental', null), private_);
  seed({ typed: { kind: 'salon' }, live: { kind: 'dental' } });
  const add = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${SUN}T07:00`, name: 'Walk In', note: 'A private note.', tell: false }, SITE_ROW, OWNER);
  eq('B28: the owner’s own Add a booking keeps to that rule too, and is still free to use any hour of any day', [add.status, appts()[0]?.type_name, appts()[0]?.note, appts()[0]?.slot_start_local], [201, '1-hour appointment', '', `${SUN}T07:00`]);
  const mv = await send(R.handleOwnerBookingMove, { slot: `${SUN}T20:00`, tell: false }, SITE_ROW, appts()[0].id, OWNER);
  eq('B29: …and so is moving one', [mv.status, appts()[0].slot_start_local], [200, `${SUN}T20:00`]);
}
// the time zone: bookings have their own, in Bookings, with no draft
{
  seed({ typed: {}, live: {}, book: { timezone: 'America/New_York' } });
  const t = (await types()).data, first = (await days('2027-01-04', '2027-01-04')).data;
  eq('B30: a time zone picked in Bookings counts at once, for what is live and what is typed: 9 to 5 there, and 1 PM is the next opening at 1 PM', [t.timezone, t.today, first.next.slice(0, 11), await slotsOn(TUE)], ['America/New_York', new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10), first.next.slice(0, 11), hours(9, 16)]);
  seed({ typed: { timezone: 'America/New_York' }, live: { timezone: 'Pacific/Honolulu' } });
  eq('B31: the location’s own time zone is no part of booking, live or typed', [(await types()).data.timezone, await slotsOn(TUE)], [LA, hours(9, 16)]);
}
// the live copy can't be read
{
  const roads = {
    'the database is busy': (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null),
    'the line drops': (p) => { if (p.startsWith('presence_publishes?')) throw new TypeError('connection reset'); return null; },
    'the join isn’t taken and the second read fails': (p) => (p.includes('presence_snapshots!') ? answer({ code: 'PGRST200', message: 'no relationship' }, 400) : p.startsWith('presence_snapshots?') ? answer({ message: 'busy' }, 500) : null),
    'its copy isn’t where the publish says': (p) => (p.includes('presence_snapshots!') ? answer({ code: 'PGRST200', message: 'no relationship' }, 400) : p.startsWith('presence_snapshots?') ? answer([]) : null),
  };
  for (const [what, r] of Object.entries(roads)) {
    seed({ typed: {}, live: {} }); const had = await book(`${TUE}T09:00`), t = await BL.manageToken(appts()[0].id);
    road = r;
    const manage = async (fn, q = '') => { const x = await fn(new Request(`https://x.example/book/manage?t=${t}${q}`, { headers }), {}); return { status: x.status, ...(await x.json().catch(() => ({}))) }; };
    const got = [await types(), await slots(TUE), await days(TUE, WED), await book(`${WED}T10:00`, { email: 'sam@example.com' }), await manage(R.handleManageSlots, `&date=${WED}`), await send(R.handleManagePost, { t, action: 'move', slot: `${WED}T10:00` })];
    eq(`B32: ${what}: the services, the times, the open days, a booking, the times to move to and a move all say to try again, and nothing is offered or changed`,
      [had.status, got.map((x) => [x.status, x.message, x.data]), appts().map((a) => a.slot_start_local)], [200, [TRY.types, TRY.times, TRY.times, TRY.book, TRY.times, TRY.move].map((m) => [503, m, undefined]), [`${TUE}T09:00`]]);
    const seen = await manage(R.handleManageGet), ics = await R.handleManageIcs(new Request(`https://x.example/book/manage/calendar.ics?t=${t}`, { headers })), gone = await send(R.handleManagePost, { t, action: 'cancel' });
    eq('B33: …while the customer still sees their booking, takes it into a calendar and cancels it', [seen.status, seen.data.state, ics.status, gone.status, appts()[0].status], [200, 'open', 200, 200, 'canceled']);
    seed({ typed: {}, live: {}, book: { enabled: false } }); road = r;
    eq('B34: …and booking that is switched off still says so', [(await types()).data, (await slots(TUE)).data.slots, (await days(TUE, WED)).data.open, (await book(`${TUE}T10:00`)).error], [{ enabled: false, types: [], intro: '' }, [], [], 'disabled']);
  }
  seed({ typed: {}, live: {} }); road = roads['the database is busy'];
  const add = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${TUE}T10:00`, name: 'Walk In', note: 'A private note.', tell: false }, SITE_ROW, OWNER);
  eq('B35: the owner can still add a booking, kept as a health practice’s would be, since nobody can say it isn’t one', [add.status, appts()[0]?.type_name, appts()[0]?.note], [201, '1-hour appointment', '']);
}
// the customer's own page: moving a booking
{
  seed({ typed: { days: { ...WEEKDAYS, wed: [], sun: NINE } }, live: {} });
  await book(`${TUE}T09:00`);
  const t = await BL.manageToken(appts()[0].id), to = async (date) => ((await (await R.handleManageSlots(new Request(`https://x.example/book/manage/slots?t=${t}&date=${date}`, { headers }), {})).json()).data.slots || []).map((x) => x.slice(11));
  const mv = [await send(R.handleManagePost, { t, action: 'move', slot: `${WED}T10:00` }), await send(R.handleManagePost, { t, action: 'move', slot: `${SUN}T10:00` }), await send(R.handleManagePost, { t, action: 'move', slot: `${THU}T10:00` })];
  eq('B36: a customer moving a booking is offered, and can take, only what is open in both', [await to(WED), await to(SUN), await to(THU), mv.map((x) => x.status), appts()[0].slot_start_local], [[], [], hours(9, 16).filter((x) => x !== '10:00'), [409, 409, 200], `${THU}T10:00`]);
}

// ═══ C. what the owner is told: the line on the Hours card and in Bookings ═══
const PUTS = { enabled: true, intro: '', closed_dates: [], slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, timezone: LA, auto_confirm: true };
const settingsNow = async () => { const r = await R.handleBookingSettingsGet(SITE_ROW, {}); return { status: r.status, ...(await r.json()) }; };
const save = (weekly, over = {}) => send(R.handleBookingSettingsPut, { ...PUTS, weekly, ...over }, SITE_ROW, OWNER);
{
  const RULE = 'A day you close stops taking bookings at once. A day you open starts when you publish.';
  const note = async (typed, live, bookOver) => { seed({ typed, live, book: bookOver }); return (await settingsNow()).data?.hours_note; };
  const added = (d) => `Hours you added start taking bookings when you publish: ${d}.`, gone = (d) => `Hours you took away have stopped taking bookings already: ${d}. Your site shows them until you publish.`;
  eq('C1: never published: nothing to say', await note({}, null), '');
  eq('C2: published, with nothing waiting: how it goes', await note({}, {}), RULE);
  eq('C3: …with booking hours of their own, only the special dates wait', await note({}, {}, { weekly: [[], [{ start: '08:00', end: '12:00' }], [], [], [], [], []] }), 'A special date you close stops taking bookings at once. One you open starts when you publish.');
  eq('C4: Sunday opened', await note({ days: { ...WEEKDAYS, sun: NINE } }, {}), added('Sunday'));
  eq('C5: Monday closed', await note({ days: { ...WEEKDAYS, mon: [] } }, {}), gone('Monday'));
  eq('C6: Monday’s hours moved: some were added, some taken away', await note({ days: { ...WEEKDAYS, mon: [['10:00', '18:00']] } }, {}), `${added('Monday')} ${gone('Monday')}`);
  eq('C7: Open 24 hours, chosen and not published', await note({ hours_mode: 'always' }, {}), added('every day'));
  eq('C8: three days in a row are said as one, two are not', [await note({ days: {} }, { days: { ...WEEKDAYS, sun: NINE } }), await note({ days: on(['sat', 'sun'], NINE) }, { days: on(['sat'], []) })], [gone('Monday to Friday and Sunday'), added('Saturday and Sunday')]);
  eq('C9: special dates by their date, after the days', await note({ days: { ...WEEKDAYS, sat: NINE }, holiday_exceptions: [shut(WED)] }, { holiday_exceptions: [shut(THU)] }), `${added('Saturday and Jan 14')} ${gone('Jan 13')}`);
  eq('C10: a date that has been, or is past the last day anyone can book, isn’t said', await note({ holiday_exceptions: [shut('2027-01-02'), shut('2027-12-24')] }, {}), RULE);
  eq('C11: at most five, then how many more', await note({ holiday_exceptions: ['05', '06', '07', '08', '11', '12', '13'].map((d) => shut(`2027-01-${d}`)) }, {}), gone('Jan 5, Jan 6, Jan 7, Jan 8, Jan 11 and 2 more'));
  eq('C12: the same evening written two ways is no change', await note({ days: { fri: [['18:00', '00:00']], sat: [['00:00', '02:00']] } }, { days: { fri: [['18:00', '02:00']] } }), RULE);
  eq('C13: …and neither is midnight typed as 11:59 PM', await note({ days: { fri: [['18:00', '23:59']] } }, { days: { fri: [['18:00', '00:00']] } }), RULE);
  eq('C14: hours that run past midnight are said, so 9 AM to 5 AM is seen for the slip it may be', [await note({ days: { mon: [['09:00', '05:00']] } }, null), await note({ days: { fri: [['18:00', '02:00']], sat: [['18:00', '02:00']] } }, null), await note({ days: { ...on(['mon', 'tue', 'wed', 'thu'], [['18:00', '01:00']]), fri: [['18:00', '02:30']] } }, null), await note({ days: on(DAYS, [['18:00', '02:00']]) }, null)],
    ['Monday runs past midnight, to 5 AM.', 'Friday and Saturday run past midnight, to 2 AM.', 'Monday to Thursday run past midnight, to 1 AM. Friday runs past midnight, to 2:30 AM.', 'Every day runs past midnight, to 2 AM.']);
  eq('C15: …to midnight, or all day, they don’t', [await note({ days: { fri: [['18:00', '00:00']], sat: [['00:00', '00:00']] } }, null), await note({ hours_mode: 'always' }, null)], ['', '']);
  eq('C16: a special date’s own late hours are said by its date', await note({ days: { ...WEEKDAYS, fri: [['18:00', '02:00']] }, holiday_exceptions: [open(FRI, ['18:00', '02:00']), open(WED, ['20:00', '01:00'])] }, null), 'Friday runs past midnight, to 2 AM. Jan 13 runs past midnight, to 1 AM.');
  eq('C17: an opening that starts and ends at the same time takes no bookings, and is named', [await note({ days: { mon: [['09:00', '09:00']] } }, null), await note({ days: on(['mon', 'tue'], [['09:00', '09:00']]) }, null), await note({ days: { mon: [['00:00', '00:00']] } }, null), await note({ hours_mode: 'always', days: { mon: [['09:00', '09:00']] } }, null)],
    ['Monday: 9 AM to 9 AM is no time at all, so it takes no bookings.', 'Monday and Tuesday: 9 AM to 9 AM is no time at all, so it takes no bookings.', '', '']);
  const goes = { on: 'Bookings ask for the customer’s address now, as you go to them. Your site says so when you publish.', off: 'Bookings ask for the customer’s address until you publish, as your live site says you go to them.' };
  eq('C18: “We go to our customers”, just switched on or off', [await note({ goes_to_customers: true }, {}), await note({}, { goes_to_customers: true }), await note({ goes_to_customers: true }, { goes_to_customers: true })], [`${RULE} ${goes.on}`, `${RULE} ${goes.off}`, RULE]);
  eq('C19: with online booking off, only what is wrong or unusual about the hours', await note({ days: { mon: [], fri: [['18:00', '02:00']] }, goes_to_customers: true }, {}, { enabled: false }), 'Friday runs past midnight, to 2 AM.');
  seed({ typed: { kind: 'salon' }, live: { kind: 'dental' } }); const was = (await settingsNow()).data.health_practice;
  seed({ typed: { kind: 'dental' }, live: { kind: 'salon' } }); const is = (await settingsNow()).data.health_practice;
  seed({ typed: {}, live: {} }); const none = (await settingsNow()).data.health_practice;
  eq('C20: Bookings is told of a health practice, and when only the live site is one still', [was, is, none], ['live', true, undefined]);

  const UNREAD = 'We couldn’t check your hours against your live site just now, so this can’t say what waits for a publish. Reload to look again.';
  seed({ typed: { days: { fri: [['18:00', '02:00']] } }, live: {} }); road = (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null);
  const blind = await settingsNow();
  eq('C21: the live copy can’t be read: Bookings still opens, and says it can’t tell', [blind.status, blind.data?.hours_note, blind.data?.business_weekly?.[5]], [200, `Friday runs past midnight, to 2 AM. ${UNREAD}`, [{ start: '18:00', end: '02:00' }]]);
  seed({ typed: {}, live: {} }); road = (p) => (p.startsWith('presence_locations?') ? answer({ message: 'busy' }, 500) : null);
  const lost = await settingsNow();
  eq('C22: the typed hours can’t be read: Bookings says to try again, not that they “aren’t set yet”', [lost.status, lost.error, lost.data], [502, 'try_again', undefined]);
  seed({ typed: {}, live: {}, book: { weekly: [[], [{ start: '09:00', end: '05:00' }], [], [], [], [], []] } }); road = (p) => (p.startsWith('presence_locations?') ? answer({ message: 'busy' }, 500) : null);
  const kept = await settingsNow();
  eq('C22b: …but booking hours of their own don’t wait for that read: they open, and it says it can’t tell', [kept.status, kept.data?.hours_from, kept.data?.weekly?.[1], kept.data?.hours_note], [200, 'own', [{ start: '09:00', end: '05:00' }], `Monday runs past midnight, to 5 AM. ${UNREAD}`]);

  // saved from Bookings, the answer has it at once
  const W = (d, start, end) => { const w = [[], [], [], [], [], [], []]; w[d] = [{ start, end }]; return w; };
  seed({ typed: {}, live: {} });
  const slip = await save(W(1, '09:00', '09:00')), late = await save(W(1, '09:00', '05:00')), fine = await save(W(1, '09:00', '17:00')), back = await save([[], [], [], [], [], [], []]);
  const SP = 'A special date you close stops taking bookings at once. One you open starts when you publish.';
  eq('C23: a save from Bookings answers with it: a slip, a late night, plain hours, and back to the business hours', [slip, late, fine, back].map((r) => [r.status, r.data.hours_note]),
    [[200, `Monday: 9 AM to 9 AM is no time at all. No day here is open, so these hours weren’t saved. Bookings still follow your business hours. ${RULE}`], [200, `Monday runs past midnight, to 5 AM. ${SP}`], [200, SP], [200, RULE]]);
  road = (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null); const s1 = await save(W(2, '09:00', '17:00'));
  road = (p) => (p.startsWith('presence_locations?') ? answer({ message: 'busy' }, 500) : null); const s2 = await save(W(3, '09:00', '17:00'));
  eq('C24: a save goes through whatever can’t be read after it', [s1.status, s1.data.hours_note, s2.status, s2.data.hours_note, db.tables.presence_booking_settings[0].weekly[3]], [200, UNREAD, 200, UNREAD, [{ start: '09:00', end: '17:00' }]]);
}

// ═══ D. a booking the business travels to isn't at the shop ═══
{
  const place_ = (url) => new URL(url).searchParams.get('location');
  const made = async (typed, live) => { seed({ typed, live }); const r = await book(`${TUE}T10:00`, { address: '12 Example Ave, Burbank' }), ics = await (await R.handleManageIcs(new Request(`https://x.example/book/manage/calendar.ics?t=${await BL.manageToken(appts()[0].id)}`, { headers }))).text(); return [place_(r.data.links.google), place_(r.data.links.outlook), /^LOCATION:/m.test(ics)]; };
  eq('D1: “We go to our customers” switched off and not published: the customer’s calendar entry doesn’t send them to the shop', await made({}, { goes_to_customers: true }), [null, null, false]);
  eq('D2: a visit to the shop still names it', await made({}, {}), ['12 Main St, Burbank, CA 91502', '12 Main St, Burbank, CA 91502', true]);
  const { runBookingReminders } = await import(`${P}/commerce/lifecycle.ts`);
  const reminded = async (address, live) => {
    seed({ typed: {}, live });
    db.tables.presence_appointments = [{ id: 'b1000000-0000-4000-8000-000000009782', site_id: SITE, type_id: TYPE, type_name: 'Haircut', slot_start: '2027-01-05T18:00:00.000Z', slot_end: '2027-01-05T19:00:00.000Z', slot_start_local: `2027-01-05T10:00`, duration_min: 60, timezone: LA, status: 'confirmed', customer_name: 'Pat Example', customer_email: 'pat@example.com', customer_address: address, updated_at: '2027-01-02T00:00:00.000Z' }];
    const sent = (await runBookingReminders()).reminded, one = mail[0] || {}, file = atob(one.attachments?.[0]?.content || '');
    return [sent, /Main(%20|\+)St/.test(one.html || ''), /^SUMMARY:/m.test(file), /^LOCATION:/m.test(file)];
  };
  eq('D3: the reminder keeps to that: no shop address in the entry of a visit they come to, and the shop’s in any other', [await reminded('12 Example Ave, Burbank', { goes_to_customers: true }), await reminded('12 Example Ave, Burbank', {}), await reminded('', {})], [[1, false, true, false], [1, false, true, false], [1, true, true, true]]);
  // (a live site that goes to its customers shows no address, so none is given: booking_live_words_1094_test.mjs, B7)
}

// ═══ E. a publish writes what the booking form offers into the pages, by the version going up ═══
{
  const PUB = await import(`${P}/routes/publish.ts`);
  let files = {}, sent = {};
  host = async (path, init) => {
    const m = (init.method || 'GET').toUpperCase();
    if (m === 'POST' && /\/deploys$/.test(path)) { const f = JSON.parse(String(init.body)).files || {}; files = f; return answer({ id: 'dep1', required: [...new Set(Object.values(f))] }); }
    if (m === 'PUT') { sent[decodeURIComponent(path.split('/files/')[1] || '').replace(/^\/?/, '/')] = typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body); return answer({}); }
    if (/^\/deploys\//.test(path)) return answer({ id: 'dep1', state: 'ready' });
    return answer({ id: 'nf1', name: 'x', default_domain: 'x.netlify.app', custom_domain: null, state: 'current', published_deploy: { id: 'dep1' } });
  };
  const quiet = async (fn) => { const keep = { ...console }; for (const k of ['log', 'warn', 'error']) console[k] = () => {}; try { return await fn(); } finally { Object.assign(console, keep); } };
  const P0 = { kind: 'owner', userId: 'u1', tenantId: null, role: null, email: 'o@example.com', jwt: 'j', requestId: 'r' };
  const baked = () => { const page = Object.entries(sent).filter(([k, v]) => /\.html$/.test(k) && v.includes('class="bk-data"')).map(([, v]) => JSON.parse(/class="bk-data">([\s\S]*?)<\/script>/.exec(v)[1])); return page[0]; };
  const up = async (typed, live, go) => {
    seed({ typed, live }); sent = {};
    const site = { ...SITE_ROW, status: 'ready', template_slug: 'harbor', template_version: '1.0.0', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, offline_at: null, next_window_at: null };
    Object.assign(db.tables, { presence_sites: [site], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_posts: [], presence_media: [], presence_content_library: [], presence_change_events: [], presence_page_locks: [] });
    db.tables.presence_identity[0] = { ...db.tables.presence_identity[0], description: 'Haircuts in Burbank.', phone: '555-0100', service_area: 'Serving Burbank', social: {}, tagline: '', story: '' };
    db.tables.presence_settings[0] = { ...db.tables.presence_settings[0], category_order: [], nav: null, pages: [], blocks: [{ type: 'booking', id: 'booking', heading: 'Book a visit' }] };
    const r = await quiet(() => go(PUB, { ...site })); await quiet(settled);
    return [r.status, baked()];
  };
  const first = await up({ goes_to_customers: true }, { goes_to_customers: false }, (X, site) => X.handlePublish(null, site, P0, {}));
  eq('E1: “We go to our customers” switched on and published: the pages ask for the address, by the version going up', [first[0], first[1]?.goes_out, first[1]?.enabled], [200, true, true]);
  const second = await up({ goes_to_customers: false }, { goes_to_customers: true }, (X, site) => X.handlePublish(null, site, P0, {}));
  eq('E2: switched off and published: they no longer do, though the version before it still did', [second[0], second[1]?.enabled, second[1]?.goes_out], [200, true, undefined]);
  const data = await R.bookingTypesData(SITE, version({ kind: 'dental' }));
  eq('E3: an earlier version of a health practice going up again: its pages name no service, whatever is typed now', [data.types[0].name, data.no_note], ['1-hour appointment', true]);
  road = (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null);
  eq('E4: …and it waits on no read of the version before it', (await R.bookingTypesData(SITE, version({}))).types[0].name, 'Haircut');
}

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
if (bad) Deno.exit(1);
