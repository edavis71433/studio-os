// ── Builder item 1092: "Temporarily closed" stops new bookings ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_closed_1092_test.mjs
// The switch put "We are temporarily closed" on every page while the booking form under it went on offering times and
// taking deposits. Now, while the live site carries the notice, the form says the notice's own words in place of times and
// the server refuses a new booking in the same words, a deposit's included. Bookings already made stay: the customer sees
// theirs and can cancel it, and a move to another time is refused in those words. The live copy of the switch is the one
// that counts, the typed one only while a site was never published. "Keep taking bookings for later", beside the switch,
// lets a business that knows when it opens again go on. The owner is told what their site does now, what waits for a
// publish, and how many bookings are still to come. The owner's own Add and Move are as free as before. Part A drives the
// visitor's routes, part B the customer's page, part C the portal's door, part D what the owner is told.
// Everything runs on the stand-in database, with the live copy made by the real serializer. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z');   // Monday Jan 4 2027, 10 am in Burbank

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('STRIPE_SECRET', 'sk_test_stand_in');
Deno.env.set('RESEND_KEY', 'test-resend-key');    // every email is caught below
for (const k of ['STRIPE_CONNECT_WEBHOOK_SECRET', 'OPS_ALERT_EMAIL']) Deno.env.delete(k);
const db = installFakePostgrest({ notNull: true, parts: true,
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const fake = globalThis.fetch;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let road = null, asked = [], stripe = [], mail = [];   // road: how the database answers some reads, for a check
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), path = decodeURIComponent(u.split('/rest/v1/')[1] || ''), method = (init.method || 'GET').toUpperCase();
  if (path.startsWith('rpc/rate_hit')) return answer(true);
  if (u.startsWith('https://api.resend.com/')) { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'e1' }); }
  if (u.startsWith('https://api.stripe.com/')) { stripe.push(`${method} ${new URL(u).pathname}`); return answer({ id: 'cs_test_Closed1092aaaaaaaa', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_test_Closed1092', status: 'open', payment_status: 'unpaid', payment_intent: null, livemode: false, expires_at: Math.floor(Date.now() / 1000) + 1800 }); }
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
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);
const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
const manifest = JSON.parse(await Deno.readTextFile(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/manifest.json', import.meta.url)));

const LA = 'America/Los_Angeles', TUE = '2027-01-12', WED = '2027-01-13', THU = '2027-01-14';
const NINE = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const nineTo5 = (date) => Array.from({ length: 8 }, (_, i) => `${date}T${String(9 + i).padStart(2, '0')}:00`);
const SITE = '5e000000-0000-4000-8000-000000001092', TYPE = 'a1000000-0000-4000-8000-000000001092', CLIENT = 'c1000000-0000-4000-8000-000000001092';
const PLACE = { address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: LA, hours: NINE, holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' };
/** A version as a publish keeps it, by the real serializer. */
const drawn = (x = {}) => buildSnapshot({ presence_identity: [{ business_name: 'Example Cuts', description: 'Haircuts.' }], presence_locations: [{ ...PLACE, ...x }], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [], presence_redirects: [],
  presence_settings: [{ industry_key: 'salon' }], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [] }, manifest, { templateSlug: 'harbor', templateVersion: '1.0.0', now: '2027-01-01T00:00:00.000Z' }).snapshot;
const version = (x) => drawn(x).content;
const reserved = (name, value) => ({ id: crypto.randomUUID(), site_id: SITE, kind: 'proposal', name, body: JSON.stringify(value), deleted_at: null, updated_at: new Date().toISOString() });
let turn = 0;
function publish(x) {
  const id = crypto.randomUUID(), at = new Date(Date.parse('2027-01-02T00:00:00Z') + ++turn * 60_000).toISOString();
  db.tables.presence_snapshots.push({ id, site_id: SITE, created_at: at, content: version(x) });
  db.tables.presence_publishes.push({ id: crypto.randomUUID(), site_id: SITE, snapshot_id: id, status: 'live', kind: 'publish', created_at: at });
}
/** `typed` is what Business details holds, `live` what the live site has (null: never published); `keep`: the box beside the switch. */
function seed({ typed = {}, live = null, book = {}, keep, type = {} } = {}) {
  road = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: 'Pick a visit.', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: LA, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true, ...book }],
    presence_locations: [{ id: 'f1000000-0000-4000-8000-000000001092', site_id: SITE, created_at: '2026-01-01T00:00:00Z', hours_mode: '', goes_to_customers: false, ...PLACE, ...typed }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0, ...type }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_publishes: [], presence_snapshots: [], presence_stripe_accounts: [],
    presence_sales_templates: keep === undefined ? [] : [reserved(RESERVED_NAMES.bookingOptions, { self_manage: true, calendar_url: '', calendar_host: '', keep_when_closed: keep })],
  });
  if (live) publish(live);
  asked = []; mail = []; stripe = [];
}
const headers = { 'cf-connecting-ip': '203.0.113.92', 'content-type': 'application/json' };
const get = async (fn, path) => { const r = await fn(new Request(`https://x.example/book/${SITE}/${path}`, { headers }), SITE, {}); return { status: r.status, ...(await r.json()) }; };
const types = () => get(R.handleBookingTypes, 'types');
const slots = (date) => get(R.handleBookingSlots, `slots?type=${TYPE}&date=${date}`);
const days = (from, to) => get(R.handleBookingDays, `days?type=${TYPE}&from=${from}&to=${to}`);
const send = async (fn, body, ...rest) => { const r = await fn(new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify(body) }), ...rest, {}); await settled(); return { status: r.status, ...(await r.json()) }; };
const book = async (slot, over = {}) => send(R.handleBookingCreate, { type_id: TYPE, slot_start: slot, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10), ...over }, SITE);
const appts = () => db.tables.presence_appointments;
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' }, SITE_ROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const OURS = 'We are temporarily closed. See you soon.', NOTE = 'Closed for painting. Back on February 1.';
const SHUT = { temporarily_closed: true }, SAID = { temporarily_closed: true, temporarily_closed_note: NOTE };
const wrote = () => asked.filter((x) => /^(POST|PATCH|DELETE) presence_/.test(x));
/** What a visitor meets at each door, in one line. */
const doors = async () => { const t = await types(), s = await slots(TUE), d = await days(TUE, WED), b = await book(`${TUE}T10:00`); return { types: t.data, slots: s.data, days: d.data, book: [b.status, b.error || 'booked', b.message] }; };
const closedDoors = (words) => ({ types: { enabled: false, types: [], intro: '', closed: words }, slots: { slots: [], closed: words }, days: { open: [], next: null, closed: words }, book: [409, 'closed', words] });

// ═══ A. the visitor's doors ═══
{
  seed({ typed: SAID, live: SAID });
  eq('A1: the live site carries the notice: the form is given its words and no service, no time, no day, and a booking is refused in the same words', await doors(), closedDoors(NOTE));
  eq('A2: …with nothing written, nobody added to the list and nobody emailed', [appts().length, db.tables.presence_contacts.length, wrote(), mail.length], [0, 0, [], 0]);
  seed({ typed: SHUT, live: SHUT });
  eq('A3: with no note of its own, the words are the ones the pages show', await doors(), closedDoors(OURS));
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const notice = async (x) => /<div class="notice" role="status">([^<]*)</.exec((await renderSnapshot(drawn(x), { baseUrl: 'https://example.com' }))['index.html'])?.[1];
  eq('A4: …the very ones, as a page drawn from the same version has them', [await notice(SHUT), await notice(SAID), await notice({})], [OURS, NOTE, undefined]);

  seed({ typed: SAID, live: {} });
  eq('A5: switched on and not published: the live site shows no notice, so bookings go on until the publish', [(await types()).data.enabled, (await slots(TUE)).data, (await book(`${TUE}T10:00`)).status], [true, { date: TUE, duration_min: 60, slots: nineTo5(TUE) }, 200]);
  publish(SAID);
  eq('A6: …and stop with it', [(await types()).data, (await book(`${WED}T10:00`, { email: 'sam@example.com' })).message, appts().length], [closedDoors(NOTE).types, NOTE, 1]);
  seed({ typed: {}, live: SAID });
  eq('A7: switched off and not published: the notice is still up, so it stays closed until the publish', await doors(), closedDoors(NOTE));
  publish({});
  eq('A8: …and opens with it', [(await types()).data.enabled, (await book(`${TUE}T10:00`)).status], [true, 200]);
  seed({ typed: { ...SAID, temporarily_closed_note: 'Back in March.' }, live: SAID });
  eq('A9: a note reworded and not published: the words are the live ones', (await types()).data.closed, NOTE);
  seed({ typed: SAID });
  eq('A10: a site never published goes by what is typed', await doors(), closedDoors(NOTE));
  seed({ typed: {} });
  eq('A11: …and one that isn’t closed takes bookings as ever, with no word of it', [(await types()).data.closed, (await slots(TUE)).data.closed, (await days(TUE, WED)).data.closed, (await book(`${TUE}T10:00`)).status], [undefined, undefined, undefined, 200]);

  // "Keep taking bookings for later"
  seed({ typed: SAID, live: SAID, keep: true });
  const on = await doors();
  eq('A12: with “Keep taking bookings for later” ticked, the notice is up and bookings go on', [on.types.enabled, on.types.closed, on.slots.slots, on.slots.closed, on.days.open, on.book.slice(0, 2)], [true, undefined, nineTo5(TUE), undefined, [TUE, WED], [200, 'booked']]);
  seed({ typed: SAID, live: SAID, keep: false });
  eq('A13: …and not when it was ticked off again', await doors(), closedDoors(NOTE));

  // a deposit
  Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', 'whsec_test');
  const ready = () => { db.tables.presence_stripe_accounts = [{ site_id: SITE, account_id: 'acct_Closed1092aaaaaa', charges_enabled: true, payouts_enabled: true, details_submitted: true, disconnected_at: null }]; };
  seed({ typed: {}, live: {}, type: { deposit_cents: 2000 } }); ready();
  const held = await book(`${TUE}T10:00`);
  eq('A14: a deposit, to compare: the time is held and Stripe is asked for its page', [held.status, held.data?.status, stripe.length > 0], [200, 'held', true]);
  const mine = appts()[0]; mine.created_at = new Date().toISOString(); publish(SAID); stripe = [];
  const again = await book(`${TUE}T10:00`), other = await book(`${WED}T10:00`, { email: 'sam@example.com' });
  eq('A15: closed: no new deposit is asked for, and the one already waiting still leads to its payment page', [other.status, other.message, stripe, again.status, again.data?.status, again.data?.pay?.url, appts().length], [409, NOTE, [], 200, 'held', mine.deposit_url, 1]);
  Deno.env.delete('STRIPE_CONNECT_WEBHOOK_SECRET');
  seed({ typed: {}, live: {} }); await book(`${TUE}T10:00`); appts()[0].created_at = new Date().toISOString(); publish(SAID);
  const same = await book(`${TUE}T10:00`);
  eq('A16: a booking sent twice by a slow line hears it went through, though the notice went up in between', [same.status, same.data?.status, appts().length], [200, 'confirmed', 1]);

  // the order of the answers
  seed({ typed: SAID, live: SAID, book: { enabled: false } });
  eq('A17: online booking switched off says that, not the notice', [(await types()).data, (await book(`${TUE}T10:00`)).error], [{ enabled: false, types: [], intro: '' }, 'disabled']);
  seed({ typed: SAID, live: SAID, type: { active: false } });
  eq('A18: a service that has gone, at a business that is closed: the notice', (await book(`${TUE}T10:00`)).message, NOTE);
  seed({ typed: SAID, live: SAID });
  eq('A19: a send the page’s own checks would stop still hears why first', (await book(`${TUE}T10:00`, { name: '' })).error, 'need_name');

  // what can't be read is never guessed at
  const TRY = ['We couldn’t load the services just now. Please try again in a minute.', 'We couldn’t check the open times just now. Please try again in a minute.', 'We couldn’t check that time just now, so nothing is booked yet. Please try again in a minute.'];
  const said = async () => [await types(), await slots(TUE), await days(TUE, WED), await book(`${TUE}T10:00`)].map((x) => [x.status, x.message]);
  seed({ typed: SAID, live: SAID, keep: true }); road = (p) => (p.startsWith('presence_sales_templates?') ? answer({ message: 'busy' }, 500) : null);
  eq('A20: closed, and the box can’t be read: nobody is told it is closed, or open: try again', await said(), [TRY[0], TRY[1], TRY[1], TRY[2]].map((m) => [503, m]));
  seed({ typed: SAID, live: SAID }); road = (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null);
  eq('A21: the live copy can’t be read: the same', await said(), [TRY[0], TRY[1], TRY[1], TRY[2]].map((m) => [503, m]));

  // and it costs no more: the box is read with the other choices, and for the list of services only when the notice is up
  seed({ typed: {}, live: {} }); await types();
  eq('A22: a business that isn’t closed pays nothing for this: the list of services asks nothing more', asked.filter((x) => x.includes('presence_sales_templates')).length, 0);

  // a publish going up
  eq('A23: a publish writes the notice into the pages by the version going up', [await R.bookingTypesData(SITE, version(SAID)), (await R.bookingTypesData(SITE, version({}))).enabled], [closedDoors(NOTE).types, true]);
}

// ═══ B. the customer's own page: the booking stays, and can be canceled ═══
{
  const manage = async (t, fn = R.handleManageGet, q = '') => { const x = await fn(new Request(`https://x.example/book/manage?t=${t}${q}`, { headers }), {}); return { status: x.status, ...(await x.json().catch(() => ({}))) }; };
  const made = async (over = {}) => { seed({ typed: {}, live: {}, ...over }); await book(`${TUE}T10:00`); return await BL.manageToken(appts()[0].id); };
  let t = await made(); publish(SAID); mail = [];
  const seen = (await manage(t)).data, times = await manage(t, R.handleManageSlots, `&date=${WED}`), mv = await send(R.handleManagePost, { t, action: 'move', slot: `${WED}T10:00` });
  eq('B1: the booking stands; no other time is offered, and a move is refused in the notice’s words, nobody told', [seen.state, seen.status, seen.can_move, seen.closed, times.status, times.data, mv.status, mv.error, mv.message, appts()[0].slot_start_local, mail.length],
    ['open', 'confirmed', false, NOTE, 200, { date: WED, slots: [], closed: NOTE }, 409, 'closed', NOTE, `${TUE}T10:00`, 0]);
  const gone = await send(R.handleManagePost, { t, action: 'cancel' });
  eq('B2: …and it can still be canceled', [gone.status, appts()[0].status], [200, 'canceled']);
  t = await made({ keep: true }); publish(SAID);
  const kept = (await manage(t)).data, kt = await manage(t, R.handleManageSlots, `&date=${WED}`), km = await send(R.handleManagePost, { t, action: 'move', slot: `${WED}T10:00` });
  eq('B3: a business that keeps taking bookings lets a booking move too', [kept.can_move, kept.closed, kt.data.slots, kt.data.closed, km.status, appts()[0].slot_start_local], [true, undefined, nineTo5(WED), undefined, 200, `${WED}T10:00`]);
  t = await made(); db.tables.presence_locations[0].temporarily_closed = true;
  eq('B4: switched on and not published, nothing changes for them', [(await manage(t)).data.can_move, (await manage(t, R.handleManageSlots, `&date=${WED}`)).data.slots.length], [true, 8]);
  t = await made({ book: { enabled: false } }).catch(() => '');
  seed({ typed: {}, live: SAID, book: { enabled: false } }); db.tables.presence_appointments = [{ id: 'b1000000-0000-4000-8000-000000001092', site_id: SITE, type_id: TYPE, type_name: 'Haircut', status: 'confirmed', slot_start: '2027-01-12T18:00:00.000Z', slot_end: '2027-01-12T19:00:00.000Z', slot_start_local: `${TUE}T10:00`, duration_min: 60, timezone: LA, customer_name: 'Pat Example', customer_email: 'pat@example.com', customer_phone: '', note: '' }];
  t = await BL.manageToken(appts()[0].id);
  const off = (await manage(t)).data, om = await send(R.handleManagePost, { t, action: 'move', slot: `${WED}T10:00` });
  eq('B5: with online booking off the page says that, as it did', [off.can_move, off.closed, om.error], [false, undefined, 'disabled']);

  // the owner's own hands
  seed({ typed: SAID, live: SAID });
  const add = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: `${THU}T10:00`, name: 'Walk In', tell: false }, SITE_ROW, OWNER);
  const own = await send(R.handleOwnerBookingMove, { slot: `${THU}T12:00`, tell: false }, SITE_ROW, appts()[0].id, OWNER);
  eq('B6: the owner can still add a booking and move one: the notice is for visitors', [add.status, own.status, appts()[0].slot_start_local], [201, 200, `${THU}T12:00`]);
}

// ═══ C. the portal's door to "Book a call" ═══
{
  const { studioTakesBookings } = await import(`${P}/routes/client_delivery.ts`);
  const open = async (o) => { seed(o); return await studioTakesBookings(SITE); };
  eq('C1: a studio that is closed for now reads “Ask for a call” at the door; one that isn’t, or that keeps taking bookings, “Book a call”', [await open({ typed: SAID, live: SAID }), await open({ typed: {}, live: {} }), await open({ typed: SAID, live: SAID, keep: true }), await open({ typed: SAID, live: {} }), await open({ typed: SAID })], [false, true, true, true, false]);
  seed({ typed: SAID, live: SAID }); road = (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null);
  eq('C2: …and when it can’t be told, it isn’t', await studioTakesBookings(SITE), null);
}

// ═══ D. what the owner is told ═══
const settingsNow = async () => { const r = await R.handleBookingSettingsGet(SITE_ROW, {}); return { status: r.status, ...(await r.json()) }; };
{
  const appt = (n, over = {}) => ({ id: `b1000000-0000-4000-8000-0000000010${String(n).padStart(2, '0')}`, site_id: SITE, type_id: TYPE, type_name: 'Haircut', status: 'confirmed', slot_start: `2027-01-${10 + n}T18:00:00.000Z`, slot_end: `2027-01-${10 + n}T19:00:00.000Z`, slot_start_local: `2027-01-${10 + n}T10:00`, duration_min: 60, timezone: LA, customer_name: 'Pat Example', customer_email: '', customer_phone: '', note: '', ...over });
  const told = async (o, list = []) => { seed(o); db.tables.presence_appointments = list; const d = (await settingsNow()).data; return d?.closed_note; };
  const three = [appt(1), appt(2, { status: 'pending' }), appt(3, { status: 'held' }), appt(4, { status: 'canceled' }), appt(5, { slot_start: '2027-01-02T18:00:00.000Z' }), appt(6, { site_id: '5e000000-0000-4000-8000-000000009999' })];
  const NOW = 'You’re marked temporarily closed, so your site takes no new bookings.', WAITS = 'You’re marked temporarily closed. Your site stops taking new bookings when you publish.';
  const LATER = 'You’re marked temporarily closed, and your site goes on taking bookings for every day you have open. Add the days you’re closed to Special dates.';
  const COMING = { 0: 'Nobody has a booking still to come.', 1: '1 booking is still to come. It stays as booked, and nobody is told that you’re closed, so move or cancel it if you can’t keep it.', 3: '3 bookings are still to come. They stay as booked, and nobody is told that you’re closed, so move or cancel the ones you can’t keep.' };
  eq('D1: just switched on: it starts with the publish, and three bookings are still to come', await told({ typed: SHUT, live: {} }, three), `${WAITS} ${COMING[3]}`);
  eq('D2: once live: no new ones are taken', [await told({ typed: SHUT, live: SHUT }, [appt(1)]), await told({ typed: SHUT, live: SHUT })], [`${NOW} ${COMING[1]}`, `${NOW} ${COMING[0]}`]);
  eq('D3: a site never published: the switch counts at once', await told({ typed: SHUT }), `${NOW} ${COMING[0]}`);
  eq('D4: with the box ticked: bookings go on, and which days are for Special dates to say', [await told({ typed: SHUT, live: SHUT, keep: true }, [appt(1)]), await told({ typed: SHUT, live: {}, keep: true })], [`${LATER} ${COMING[1]}`, `${LATER} ${COMING[0]}`]);
  eq('D5: switched off and not published: still closed until the publish', [await told({ typed: {}, live: SHUT }, three), await told({ typed: {}, live: SHUT, keep: true }, three)], ['Your live site still says you’re temporarily closed, so it takes no new bookings until you publish.', '']);
  eq('D6: not closed, or online booking off: nothing to say, and no count is made', [await told({ typed: {}, live: {} }, three), asked.filter((x) => x.startsWith('HEAD')).length, await told({ typed: SHUT, live: SHUT, book: { enabled: false } }, three)], ['', 0, '']);
  seed({ typed: SHUT, live: SHUT }); road = (p, m) => (m === 'HEAD' ? new Response(null, { status: 500 }) : null);
  eq('D7: the count can’t be made: it says so, never “nobody”', (await settingsNow()).data.closed_note, `${NOW} We couldn’t count the bookings still to come just now. Reload to look again.`);
  seed({ typed: SHUT, live: SHUT }); road = (p) => (p.startsWith('presence_publishes?') ? answer({ message: 'busy' }, 500) : null);
  eq('D8: the live site can’t be read: it says it can’t tell', (await settingsNow()).data.closed_note, `You’re marked temporarily closed. We couldn’t check your live site just now, so this can’t say whether it takes bookings. Reload to look again. ${COMING[0]}`);

  // the box
  seed({ typed: SHUT, live: SHUT });
  eq('D9: the box is off to begin with', (await settingsNow()).data.keep_when_closed, false);
  const tick = await send(R.handleBookingSettingsPut, { keep_when_closed: true }, SITE_ROW, OWNER);
  eq('D10: ticked, it is kept with the owner’s other booking choices, and counts at once: no publish', [tick.status, tick.data?.keep_when_closed, (await settingsNow()).data.keep_when_closed, (await types()).data.enabled, db.tables.presence_booking_settings[0].enabled], [200, true, true, true, true]);
  await send(R.handleBookingSettingsPut, { self_manage: false }, SITE_ROW, OWNER);
  eq('D11: …and another choice saved after it leaves it alone', [(await settingsNow()).data.keep_when_closed, (await settingsNow()).data.self_manage], [true, false]);
  await send(R.handleBookingSettingsPut, { keep_when_closed: false }, SITE_ROW, OWNER);
  eq('D12: off again', [(await settingsNow()).data.keep_when_closed, (await types()).data.closed, (await settingsNow()).data.self_manage], [false, OURS, false]);
  const full = await send(R.handleBookingSettingsPut, { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, timezone: LA, auto_confirm: true }, SITE_ROW, OWNER);
  eq('D13: a save from Bookings answers with the line too', full.data?.closed_note, `${NOW} ${COMING[0]}`);
}

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
if (bad) Deno.exit(1);
