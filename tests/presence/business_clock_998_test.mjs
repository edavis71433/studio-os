// ── Builder item 998: one time zone for the business ──
//   deno run --allow-read --allow-env --allow-net tests/presence/business_clock_998_test.mjs
// Every day and clock goes by the zone kept with the address, which started as Pacific for everybody and which no page could
// change; the menu in Bookings changed Bookings alone. Now the zone is picked in Business details and Bookings goes by the
// same one. The address says which it is, state by state, with the town where a state has two; it is offered, never set by
// itself. A business whose two records differ today is asked which one it is on, and nothing moves until somebody answers.
// What is set for later keeps its moment: bookings keep their clock, posts, updates and publishes theirs. Part A is what an
// address says, part B the words, part C the save, part D Bookings, part E a booking on another clock and the owner's Move,
// part F a restored version, part G who may, part H a new site. The stand-in database, made-up names.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z');   // Monday Jan 4 2027: 10 am in Burbank, 1 pm in New York

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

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
const BC = await import(`${P}/lib/business_clock.ts`);
const { zoneWords } = await import(`${P}/lib/booking_words.ts`);
const { handleLocation } = await import(`${P}/routes/content.ts`);
const R = await import(`${P}/routes/booking.ts`);
const { svc } = await import(`${P}/lib/db.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

const LA = 'America/Los_Angeles', NY = 'America/New_York', CHI = 'America/Chicago', DEN = 'America/Denver';

// ═══ A. what an address says ═══
{
  const says = (city, region) => { const z = BC.zonesOf({ city, region }); return z && [z.place, ...z.zones.map(zoneWords)]; };
  // each state with one clock, by its letters, against the clock its own towns are on
  const ONE = { AL: 'Central', AK: 'Alaska', AR: 'Central', CA: 'Pacific', CO: 'Mountain', CT: 'Eastern', DE: 'Eastern', DC: 'Eastern', GA: 'Eastern', HI: 'Hawaii', IL: 'Central', IA: 'Central', LA: 'Central', ME: 'Eastern', MD: 'Eastern', MA: 'Eastern', MN: 'Central', MS: 'Central', MO: 'Central', MT: 'Mountain', NH: 'Eastern', NJ: 'Eastern', NM: 'Mountain', NY: 'Eastern', NC: 'Eastern', OH: 'Eastern', OK: 'Central', PA: 'Eastern', RI: 'Eastern', SC: 'Eastern', UT: 'Mountain', VT: 'Eastern', VA: 'Eastern', WA: 'Pacific', WV: 'Eastern', WI: 'Central', WY: 'Mountain' };
  const TWO = { AZ: ['Arizona', 'Mountain'], FL: ['Eastern', 'Central'], ID: ['Mountain', 'Pacific'], IN: ['Eastern', 'Central'], KS: ['Central', 'Mountain'], KY: ['Eastern', 'Central'], MI: ['Eastern', 'Central'], NE: ['Central', 'Mountain'], NV: ['Pacific', 'Mountain'], ND: ['Central', 'Mountain'], OR: ['Pacific', 'Mountain'], SD: ['Central', 'Mountain'], TN: ['Central', 'Eastern'], TX: ['Central', 'Mountain'] };
  ok('A1: every state and Washington, DC is there', Object.keys(ONE).length + Object.keys(TWO).length === 51);
  eq('A2: a state with one clock says it, whatever the town', Object.keys(ONE).filter((s) => { const z = BC.zonesOf({ city: 'Sampletown', region: s }); return z?.zones.length !== 1 || zoneWords(z.zones[0]) !== `${ONE[s]} time`; }), []);
  eq('A3: a state with two and no town says both, the larger part first', Object.keys(TWO).filter((s) => JSON.stringify(BC.zonesOf({ city: '', region: s })?.zones.map(zoneWords)) !== JSON.stringify(TWO[s].map((x) => `${x} time`))), []);
  eq('A4: a state is read as people write it', [' new york ', 'N.Y.', 'ny', 'District of Columbia', 'West Virginia', 'D.C.'].map((s) => says('', s)), [['New York', 'Eastern time'], ['New York', 'Eastern time'], ['New York', 'Eastern time'], ['Washington, DC', 'Eastern time'], ['West Virginia', 'Eastern time'], ['Washington, DC', 'Eastern time']]);
  eq('A5: the town settles it where a state has two', [['El Paso', 'TX'], ['Austin', 'Texas'], ['Pensacola', 'FL'], ['St. Petersburg', 'FL'], ['Ft. Lauderdale', 'FL'], ['Coeur d’Alene', 'ID'], ['Boise', 'ID'], ['Evansville', 'IN'], ['South Bend', 'IN'], ['Bowling Green', 'KY'], ['Louisville', 'KY'], ['Knoxville', 'TN'], ['Nashville', 'TN'], ['Rapid City', 'SD'], ['Sioux Falls', 'SD'], ['Ironwood', 'MI'], ['Detroit', 'MI'], ['Ontario', 'OR'], ['Portland', 'OR'], ['Window Rock', 'AZ'], ['Mt. Vernon', 'IN']].map(([c, s]) => says(c, s)?.slice(1).join('|')),
    ['Mountain time', 'Central time', 'Central time', 'Eastern time', 'Eastern time', 'Pacific time', 'Mountain time', 'Central time', 'Eastern time', 'Central time', 'Eastern time', 'Eastern time', 'Central time', 'Mountain time', 'Central time', 'Central time', 'Eastern time', 'Mountain time', 'Pacific time', 'Mountain time', 'Central time']);
  eq('A6: a town nobody listed, where the line runs through the state, is never guessed', [says('Sampletown', 'TN'), says('Sampletown', 'FL')], [['Tennessee', 'Central time', 'Eastern time'], ['Florida', 'Eastern time', 'Central time']]);
  eq('A7: no state, or one that isn’t in the country: nothing to say', [says('Burbank', ''), says('London', 'England'), says('Toronto', 'ON'), BC.zonesOf(null)], [null, null, null, null]);
  ok('A8: every zone it can name is one the clock knows, and one that isn’t is told apart', [...Object.keys(ONE), ...Object.keys(TWO)].every((s) => BC.zonesOf({ region: s }).zones.every(BC.knownZone)) && ![undefined, '', 'Nowhere/Land', 5, 'Pacific time'].some(BC.knownZone));
}
// ═══ B. the words ═══
{
  const ask = (site, bookings, city, region, kept) => BC.clockAsk({ site, bookings, address: { city, region }, kept });
  eq('B1: all on one clock, with the address on it too: nothing is asked', ask(LA, LA, 'Burbank', 'CA'), { zone: LA, words: 'Pacific time', say: '', offers: [] });
  eq('B2: …and two names for one clock are one clock', ask('America/Detroit', NY, 'Detroit', 'MI').say, '');
  eq('B3: an address on another clock is offered it, with a way to say no', ask(LA, LA, 'Albany', 'NY'), { zone: LA, words: 'Pacific time', say: 'New York is on Eastern time, and your website is set to Pacific time.',
    offers: [{ zone: NY, label: 'Use Eastern time' }, { zone: LA, label: 'Keep Pacific time', keep: true }] });
  eq('B4: a state with two asks which, and asks nothing when the business is on one of them', [ask(LA, LA, 'Sampletown', 'KY').say, ask(LA, LA, 'Sampletown', 'KY').offers.map((o) => o.label), ask(CHI, CHI, 'Sampletown', 'KY').say], ['Kentucky has two time zones, and your website is set to Pacific time. Which one is yours?', ['Use Eastern time', 'Use Central time', 'Keep Pacific time'], '']);
  eq('B5: Bookings and the rest on two clocks: which one is it, whatever the address', [ask(LA, NY, 'Albany', 'NY'), ask(LA, NY, 'Austin', 'TX').offers.map((o) => o.label)], [{ zone: NY, words: 'Eastern time', say: 'Bookings are on Eastern time, and the rest of your website is on Pacific time. Which one is your business on?', offers: [{ zone: NY, label: 'Use Eastern time' }, { zone: LA, label: 'Use Pacific time' }] }, ['Use Central time', 'Use Eastern time', 'Use Pacific time']]);
  const no = BC.keptKey({ site: LA, address: { city: 'Albany', region: 'NY' } });
  eq('B6: told no, it isn’t asked again, until the address or the clock is another', [ask(LA, LA, 'Buffalo', 'NY', no).say, !!ask(LA, LA, 'Austin', 'TX', no).say, !!ask(CHI, CHI, 'Albany', 'NY', no).say, !!ask(LA, NY, 'Albany', 'NY', no).say], ['', true, true, true]);
  const said = (o) => BC.changedWords(NY, { live: false, bookings: [], set: { posts: 0, updates: 0, publishes: 0 }, ...o });
  eq('B7: what a pick did', [said({}), said({ live: true }), said({ bookings: [LA, NY] }), said({ bookings: [LA, LA, CHI] }), said({ set: { posts: 1, updates: 2, publishes: 1 } }), said({ set: { posts: 1, updates: 0, publishes: 0 } })], [
    'Your business is on Eastern time now, and so are new bookings.',
    'Your business is on Eastern time now, and so are new bookings. Your live pages change over when you publish.',
    'Your business is on Eastern time now, and so are new bookings. 1 booking still to come was made on Pacific time and keeps it. To change it, press Move in Bookings and set its time again.',
    'Your business is on Eastern time now, and so are new bookings. 3 bookings still to come were made on Pacific time and Central time and keep it. To change one, press Move in Bookings and set its time again.',
    'Your business is on Eastern time now, and so are new bookings. 1 post, 2 updates and 1 publish set for later still go out at the same moment.',
    'Your business is on Eastern time now, and so are new bookings. 1 post set for later still goes out at the same moment.']);
}

// ═══ the business: a salon in Albany, set to Pacific as everybody was ═══
const SITE = '5e000000-0000-4000-8000-000000000998', TYPE = 'a1000000-0000-4000-8000-000000000998', CLIENT = 'c1000000-0000-4000-8000-000000000998', LOC = 'f1000000-0000-4000-8000-000000000998';
const NINE = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const SITE_ROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: null }, OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' };
const TUE = '2027-01-12', THU = '2027-01-14';
const APPT = 'b1000000-0000-4000-8000-000000000998';
const booking = (x = {}) => ({ id: APPT, site_id: SITE, type_id: TYPE, type_name: 'Haircut', duration_min: 60, price_cents: 5000, slot_start: '2027-01-12T18:00:00.000Z', slot_end: '2027-01-12T19:00:00.000Z', slot_start_local: `${TUE}T10:00`, timezone: LA,
  customer_name: 'Pat Example', customer_email: 'pat@example.com', customer_phone: '', note: '', status: 'confirmed', source: 'website', deleted_at: null, created_at: '2027-01-02T00:00:00Z', updated_at: '2027-01-02T00:00:00Z', ...x });
const reserved = (value) => ({ id: crypto.randomUUID(), site_id: SITE, kind: 'proposal', name: RESERVED_NAMES.bookingOptions, body: JSON.stringify(value), deleted_at: null, updated_at: '2027-01-01T00:00:00Z' });
function seed({ zone = LA, book = LA, place = {}, options } = {}) {
  road = null;
  db.reset({
    presence_sites: [{ ...SITE_ROW }], presence_change_events: [],
    presence_booking_settings: book === null ? [] : [{ site_id: SITE, enabled: true, intro: 'Pick a visit.', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: book, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true }],
    presence_locations: zone === null ? [] : [{ id: LOC, site_id: SITE, created_at: '2026-01-01T00:00:00Z', address_line1: '12 Main St', address_line2: '', city: 'Albany', region: 'NY', postal_code: '12207', country: 'US', phone: '', timezone: zone, hours: NINE, hours_mode: '', holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', goes_to_customers: false, second_location: null, ...place }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0 }],
    presence_appointments: [], presence_posts: [], presence_broadcasts: [], presence_scheduled_publishes: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_publishes: [], presence_snapshots: [], presence_stripe_accounts: [],
    presence_sales_templates: options ? [reserved(options)] : [],
  });
  asked = []; mail = [];
}
const T = db.tables, headers = { 'cf-connecting-ip': '203.0.113.98', 'content-type': 'application/json' };
const out = async (r) => { await settled(); return { status: r.status, ...(await r.json()) }; };
const req = (method, body) => new Request('http://stub.local/x', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
const place = async (body, site = SITE_ROW) => out(await quiet(() => handleLocation(req('PUT', body), (p, i) => svc(p, i), site, OWNER, {})));
const settings = async () => out(await quiet(() => R.handleBookingSettingsGet(SITE_ROW, {})));
const saveSettings = async (body) => out(await quiet(() => R.handleBookingSettingsPut(req('PUT', body), SITE_ROW, OWNER, {})));
const loc = () => db.tables.presence_locations[0], bk = () => db.tables.presence_booking_settings[0], appt = () => db.tables.presence_appointments[0];
const writes = (skip = /change_events/) => asked.filter((x) => /^(POST|PATCH|DELETE|PUT) presence_/.test(x) && !skip.test(x)).map((x) => x.split('?')[0]);
const slots = async (date) => (await out(await R.handleBookingSlots(new Request(`https://x.example/book/${SITE}/slots?type=${TYPE}&date=${date}`, { headers }), SITE, {}))).data;

// ═══ C. the pick, saved ═══
{
  seed();
  for (const bad of ['Nowhere/Land', 'Pacific time', '', 'x'.repeat(70)]) {
    const r = await place({ timezone: bad });
    ok(`C1: “${bad.slice(0, 14)}” is no time zone, and nothing is saved`, r.status === 422 && loc().timezone === LA && bk().timezone === LA && !!r.message && !/[_/]/.test(r.message), JSON.stringify(r));
  }
  asked = [];
  const r = await place({ timezone: NY });
  eq('C2: one pick is the zone of the business and of its bookings', [r.status, loc().timezone, bk().timezone, r.data.timezone], [200, NY, NY, NY]);
  eq('C3: …nothing else about either is touched', [loc().city, loc().hours.length, bk().enabled, bk().intro, writes()], ['Albany', 7, true, 'Pick a visit.', ['POST presence_locations', 'PATCH presence_booking_settings']]);
  eq('C4: …and the answer says so, with nothing left to ask', [r.clock.words, r.clock.say, r.clock.said], ['Eastern time', '', 'Your business is on Eastern time now, and so are new bookings.']);
  asked = [];
  const again = await place({ timezone: NY });
  eq('C5: the same one again changes nothing and says nothing', [again.status, again.clock.said, writes()], [200, '', ['POST presence_locations']]);
  const other = await place({ city: 'Troy' });
  eq('C6: a save of the address alone moves no clock and reads nothing of Bookings', [other.status, loc().timezone, 'clock' in other, asked.some((x) => /booking_settings\?.*timezone/.test(x.slice(5)) && /Troy/.test(x))], [200, NY, false, false]);

  seed({ book: null });
  const first = await place({ timezone: NY });
  eq('C7: a site with no booking settings has none made for it', [first.status, db.tables.presence_booking_settings.length, first.clock.words], [200, 0, 'Eastern time']);
  seed({ zone: null, book: LA });
  const none = await place({ timezone: CHI });
  eq('C8: with no address yet, the pick is kept with a blank one', [none.status, loc().timezone, loc().city, bk().timezone], [200, CHI, '', CHI]);

  // what is set for later keeps its moment
  seed();
  const far = '2027-02-01T17:00:00.000Z', gone = '2027-01-01T17:00:00.000Z';
  db.tables.presence_appointments.push(booking(), booking({ id: crypto.randomUUID(), slot_start: '2026-12-30T18:00:00.000Z', slot_start_local: '2026-12-30T10:00' }), booking({ id: crypto.randomUUID(), slot_start: '2027-01-13T18:00:00.000Z', slot_start_local: '2027-01-13T10:00', status: 'canceled' }));
  db.tables.presence_posts.push({ id: crypto.randomUUID(), site_id: SITE, status: 'scheduled', deleted_at: null, published_at: far }, { id: crypto.randomUUID(), site_id: SITE, status: 'published', deleted_at: null, published_at: gone });
  db.tables.presence_broadcasts.push({ id: crypto.randomUUID(), site_id: SITE, status: 'scheduled', scheduled_at: far }, { id: crypto.randomUUID(), site_id: SITE, status: 'scheduled', scheduled_at: far }, { id: crypto.randomUUID(), site_id: SITE, status: 'sent', scheduled_at: gone });
  db.tables.presence_scheduled_publishes.push({ id: crypto.randomUUID(), site_id: SITE, status: 'pending', kind: 'publish', fired_at: null, scheduled_for: far });
  const kept = () => JSON.stringify([db.tables.presence_appointments, db.tables.presence_posts, db.tables.presence_broadcasts, db.tables.presence_scheduled_publishes]);
  const before = kept(), moved = await place({ timezone: NY }, { ...SITE_ROW, last_published_at: '2027-01-02T00:00:00Z' });
  ok('C9: bookings made, posts, updates and a publish set for later are left exactly as they are', moved.status === 200 && kept() === before);
  eq('C10: …and the owner reads which, and how a booking is changed', moved.clock.said, 'Your business is on Eastern time now, and so are new bookings. Your live pages change over when you publish. 1 booking still to come was made on Pacific time and keeps it. To change it, press Move in Bookings and set its time again. 1 post, 2 updates and 1 publish set for later still go out at the same moment.');

  // Bookings can't be read, or can't be changed
  for (const [label, verb] of [['read', 'GET'], ['changed', 'PATCH']]) {
    seed(); road = (path, m) => (m === verb && path.startsWith('presence_booking_settings') ? answer({ message: 'no' }, 500) : null);
    const half = await place({ timezone: NY });
    eq(`C11: Bookings can’t be ${label}: the website’s zone is in, and the owner is told and can press again`, [half.status, loc().timezone, bk().timezone, half.clock.said, half.clock.say, half.clock.offers], [200, NY, LA, '', 'Your website is on Eastern time now, but Bookings couldn’t be changed just now. Press the button to try again.', [{ zone: NY, label: 'Use Eastern time' }]]);
    road = null;
    const next = await place({ timezone: NY });
    eq('C12: …and pressed again, both are on it', [loc().timezone, bk().timezone, /new bookings/.test(next.clock.said)], [NY, NY, true]);
  }
}

// ═══ D. Bookings goes by it ═══
{
  // the first time left today, open 9 to 5, on that clock: none in the evening, when these run once more (scripts/evening-suites.txt)
  const left = (tz) => { const at = new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }); return at < '17:00' ? `2027-01-04T${at}` : undefined; };
  seed({ zone: LA, book: NY });
  const s = await settings();
  if (!Deno.env.get('PINNED_AT')) eq('D0: at 10 am in Burbank the two clocks tell apart', [left(LA), left(NY)], ['2027-01-04T10:00', '2027-01-04T13:00']);
  eq('D1: two clocks today: Bookings says which it is on and asks, and nothing has moved', [s.data.timezone, s.data.clock.words, s.data.clock.say, s.data.clock.offers.map((o) => o.zone), bk().timezone, loc().timezone], [NY, 'Eastern time', 'Bookings are on Eastern time, and the rest of your website is on Pacific time. Which one is your business on?', [NY, LA], NY, LA]);
  eq('D2: …a visitor’s times stay on the one they were on: at 1 pm there, that is the first left today', (await slots('2027-01-04')).slots[0], left(NY));
  const mine = await place({ timezone: NY });
  eq('D3: …and the answer settles both, with nothing said of bookings that never moved', [loc().timezone, bk().timezone, (await settings()).data.clock.say, mine.clock.said], [NY, NY, '', 'Your business is on Eastern time now, and so are new bookings.']);

  seed();
  eq('D4: the address says another clock: both pages offer it', [(await settings()).data.clock.say, (await slots('2027-01-04')).slots[0]], ['New York is on Eastern time, and your website is set to Pacific time.', left(LA)]);
  const no = await saveSettings({ keep_zone: true });
  eq('D5: told no, it stays quiet, on the same clock', [no.status, (await settings()).data.clock.say, bk().timezone, loc().timezone], [200, '', LA, LA]);
  await place({ city: 'Austin', region: 'TX' });
  ok('D6: …until the address is another', /^Texas is on|^Austin is on/.test((await settings()).data.clock.say), (await settings()).data.clock.say);

  const full = { enabled: true, intro: 'Hello', weekly: [[], [], [], [], [], [], []], hours_from: 'business', closed_dates: [], slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 60, auto_confirm: true };
  seed({ zone: NY, book: NY });
  const kept = await saveSettings(full);
  eq('D7: a save of Bookings’ other settings names no zone, and keeps the one there is (was: Pacific)', [kept.status, bk().timezone, kept.data.timezone, bk().intro], [200, NY, NY, 'Hello']);
  seed({ zone: NY, book: null });
  eq('D8: before Bookings was ever set up, it is on the business’s clock (was: Pacific)', [(await settings()).data.timezone, (await settings()).data.clock.say], [NY, '']);
  await saveSettings(full);
  eq('D9: …and starts on it', bk().timezone, NY);
  seed({ zone: NY, book: NY });
  await saveSettings({ ...full, timezone: CHI });
  eq('D10: a page that was open since before, with its own menu, is still heard, and the two are asked about', [bk().timezone, loc().timezone, !!(await settings()).data.clock.say], [CHI, NY, true]);
  seed(); road = (path) => (path.startsWith('presence_locations') ? answer({ message: 'no' }, 500) : null);
  const blind = await settings();
  ok('D11: an address that can’t be read is no reason to ask anything', blind.status !== 200 || !blind.data.clock?.say, JSON.stringify(blind).slice(0, 200));
}

// ═══ E. a booking made on another clock, and the owner's Move ═══
{
  const list = async () => (await out(await R.handleBookingAppointments(new Request('https://x.example/bookings/appointments', { headers }), SITE_ROW, {}))).data.appointments;
  const move = async (body) => out(await quiet(() => R.handleOwnerBookingMove(req('POST', { tell: true, ...body }), SITE_ROW, APPT, OWNER, {})));
  seed({ zone: NY, book: NY });
  db.tables.presence_appointments.push(booking(), booking({ id: crypto.randomUUID(), slot_start: '2027-01-13T15:00:00.000Z', slot_end: '2027-01-13T16:00:00.000Z', slot_start_local: '2027-01-13T10:00', timezone: NY }));
  eq('E1: the owner’s list gives whose clock each time is on, and the business’s own beside it, so the page says the odd one', [...(await list()).map((a) => [a.slot_start_local, a.clock]), (await settings()).data.clock.words], [[`${TUE}T10:00`, 'Pacific time'], ['2027-01-13T10:00', 'Eastern time'], 'Eastern time']);
  let r = await move({ slot: `${TUE}T10:00` });
  ok('E2: an older page’s Move is on the booking’s own clock, as it was: the same time is the same time', r.status === 400 && r.error === 'same_slot', JSON.stringify(r));
  r = await move({ slot: `${TUE}T10:00`, clock: NY });
  eq('E3: Move on the business’s clock: 10 AM Pacific becomes 10 AM Eastern, three hours sooner', [r.status, appt().slot_start, appt().slot_end, appt().slot_start_local, appt().timezone, r.data?.appointment?.clock], [200, '2027-01-12T15:00:00.000Z', '2027-01-12T16:00:00.000Z', `${TUE}T10:00`, NY, 'Eastern time']);
  const words = mail.map((m) => String(m.text || m.html)).join('\n');
  ok('E4: …and the customer reads both, each with its clock', mail.length === 1 && /10:00 AM Pacific time/.test(words) && /10:00 AM Eastern time/.test(words), words.slice(0, 400));
  r = await move({ slot: `${TUE}T10:00`, clock: NY });
  ok('E5: …once there, the same time is the same time', r.status === 400 && r.error === 'same_slot', JSON.stringify(r));
  seed({ zone: NY, book: NY }); db.tables.presence_appointments.push(booking());
  r = await move({ slot: `${TUE}T13:00`, clock: NY });
  ok('E6: …and so is the same moment, written on the other clock', r.status === 400 && r.error === 'same_slot', JSON.stringify(r));
  r = await move({ slot: `${TUE}T11:00`, clock: CHI });
  ok('E7: a clock that isn’t the business’s any more is refused, with the page to be read again', r.status === 409 && r.message === 'Your business is on Eastern time now. Reload the page, then set the time again.' && appt().timezone === LA, JSON.stringify(r));
  const add = async (clock) => out(await quiet(() => R.handleOwnerBookingCreate(req('POST', { type_id: TYPE, slot: `${TUE}T15:00`, name: 'Sam Example', email: '', phone: '555-0100', tell: false, clock }), SITE_ROW, OWNER, {})));
  eq('E7b: …Add a booking the same', [(await add(CHI)).status, (await add(NY)).status, db.tables.presence_appointments.at(-1).slot_start], [409, 201, '2027-01-12T20:00:00.000Z']);
  db.tables.presence_appointments.push(booking({ id: crypto.randomUUID(), slot_start: '2027-01-14T17:00:00.000Z', slot_end: '2027-01-14T18:00:00.000Z', slot_start_local: `${THU}T12:00`, timezone: NY }));
  r = await move({ slot: `${THU}T12:30`, clock: NY });
  ok('E8: a time that runs into another booking is refused, both on one clock', r.status === 409 && appt().slot_start_local === `${TUE}T10:00`, JSON.stringify(r));
}

// ═══ F. a restored version keeps today's zone ═══
{
  const { handleRestoreToDraft } = await import(`${P}/routes/room.ts`);
  const PUB = '7a000000-0000-4000-8000-000000000998', SNAP = '6a000000-0000-4000-8000-000000000998';
  const old = { identity: { business_name: 'Example Cuts', description: '', phone: '', email: '', tagline: 'Then', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' },
    locations: [{ address_line1: '9 Old Rd', address_line2: '', city: 'Albany', region: 'NY', postal_code: '12207', country: 'US', phone: '', timezone: LA, hours: NINE, holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' }],
    settings: { category_order: [], industry: 'salon', sections: { hidden: [], order: [] }, blocks: [] }, offerings: [], testimonials: [], faqs: [], posts: [], redirects: [] };
  const restore = async () => {
    db.tables.presence_publishes.push({ id: PUB, site_id: SITE, snapshot_id: SNAP, created_at: '2026-12-03T18:00:00Z', status: 'live' });
    db.tables.presence_snapshots.push({ id: SNAP, site_id: SITE, content: old, media_manifest: [], content_contract_version: 1, template_slug: 'harbor', template_version: '1.0.0', dev_customization: null, draft_settings: null });
    return out(await quiet(() => handleRestoreToDraft(req('POST', { publish_id: PUB }), { ...SITE_ROW, template_slug: 'harbor', template_version: '1.0.0' }, { kind: 'staff', userId: 'u1', email: 'studio@example.test' }, {})));
  };
  seed({ zone: NY, book: NY });
  const r = await restore();
  eq('F1: a version from before the pick brings back its address, and the business stays on its clock (was: Pacific again)', [r.status, loc().address_line1, loc().timezone, bk().timezone], [200, '9 Old Rd', NY, NY]);
  ok('F1b: …and the answer says so', /Your time zone stays Eastern time\.$/.test(String(r.data?.message)), String(r.data?.message));
  const { describeChanges } = await import(`${P}/lib/diff.ts`);
  const now = { ...old, locations: [{ ...old.locations[0], timezone: NY }] }, lines = (a, b) => describeChanges(structuredClone(a), structuredClone(b)).changes.map((c) => c.sentence);
  eq('F1c: the list of what waits for a publish says it too, and only when it differs', [lines(now, old), lines(old, old), lines({ ...old, locations: [{ ...old.locations[0], timezone: undefined }] }, old)], [['Your site goes by Eastern time.'], [], []]);
  seed({ zone: null, book: NY });
  const bare = await restore();
  eq('F2: with no address kept today, the version’s own is taken', [bare.status, loc()?.address_line1, loc()?.timezone], [200, '9 Old Rd', LA]);
}

// ═══ G. who may ═══
{
  const { contentWriteNeeds, siteCan, SITE_ROLES } = await import(`${P}/lib/site_roles.ts`);
  const { memberWriteGate } = await import(`${P}/lib/member_gate.ts`);
  eq('G1: the zone moves what Bookings offers at once, so it takes what Bookings’ own settings take; the address and the hours are an edit as before', [contentWriteNeeds('/location', 'PUT', ['timezone']), contentWriteNeeds('/location', 'PUT', ['city', 'timezone']), contentWriteNeeds('/location', 'PUT', ['city', 'hours']), contentWriteNeeds('/location', 'PUT')], ['configure', 'configure', 'edit', 'edit']);
  const gate = async (role, body) => { const m = { role }; const r = await memberWriteGate(req('PUT', body), '/location', 'PUT', m, {}); return r ? r.status : m.cleared; };
  const roles = SITE_ROLES.filter((x) => siteCan(x, 'edit'));
  ok('G2: …at the gate too', roles.length > 0 && (await Promise.all(roles.map(async (x) => [(await gate(x, { city: 'Troy' })) === true, (await gate(x, { timezone: NY })) === (siteCan(x, 'configure') ? true : 403)]))).flat().every(Boolean), JSON.stringify(await Promise.all(roles.map(async (x) => [x, await gate(x, { city: 'Troy' }), await gate(x, { timezone: NY })]))));
  const CL = await import(`${P}/lib/change_log.ts`);
  ok('G3: the site’s history says it was the time zone', /the time zone/.test(JSON.stringify(Object.values(CL).filter((f) => typeof f === 'function').map((f) => { try { return f({ entity_type: 'location', action: 'update', fields: ['timezone'], summary: 'Updated hours & location' }); } catch { return null; } }))), 'no words for it');
}

// ═══ H. a new site starts on its town's clock ═══
{
  const { startSite, cleanStart } = await import(`${P}/agency/site_start.ts`);
  const start = async (town, before = []) => {
    db.reset({ presence_sites: [{ ...SITE_ROW }], presence_locations: before, presence_booking_settings: [{ site_id: SITE, enabled: false, timezone: LA }], presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', description: '', phone: '', email: '', tagline: '', opening_more: '', service_area: '' }], presence_settings: [{ site_id: SITE }], presence_offerings: [], presence_change_events: [], presence_media: [], presence_posts: [], presence_appointment_types: [] });
    await quiet(() => startSite({ siteId: SITE, name: 'Example Cuts', industry: 'salon', ask: cleanStart({ about: { services: ['Haircut'], town, tone: 'friendly' } }), principal: OWNER }));
    return [loc()?.city, loc()?.timezone, bk().timezone];
  };
  eq('H1: Albany, NY: Eastern, for the site and for Bookings (was: Pacific)', await start('Albany, NY'), ['Albany', NY, NY]);
  const unknown = await start('Sampletown, TN');
  ok('H2: a town the state can’t settle is not guessed: Pacific as before, and Business details asks', unknown[0] === 'Sampletown' && unknown[1] !== NY && unknown[1] !== CHI && unknown[2] === LA, JSON.stringify(unknown));
  const { applySetupTo } = await import(`${P}/agency/kit_io.ts`), { buildSetup } = await import(`${P}/lib/kit_setup.ts`);
  seed({ zone: NY, book: null });
  const kit = buildSetup({ types: [], booking: { enabled: true, slot_interval_min: 45, buffer_min: 15, lead_time_hours: 24, max_days_ahead: 30, auto_confirm: true, intro: '' }, settings: {}, todo_lists: [], project_templates: [], proposals: [] });
  await quiet(() => applySetupTo(kit, SITE, OWNER, { from: '', to: 'Example Cuts' }, 'a template'));
  eq('H4: a template that brings Bookings’ settings to a site without any starts them on the site’s clock (was: Pacific)', [bk()?.slot_interval_min, bk()?.timezone, bk()?.enabled], [45, NY, false]);
  eq('H3: Burbank stays where it was', (await start('Burbank, CA')).slice(1).filter((z) => z && z !== LA), []);
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
Deno.exit(failed ? 1 : 0);
