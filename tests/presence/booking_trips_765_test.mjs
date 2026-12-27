// ── Builder item 765, the booking part: a visitor's booking waits on few trips to the database ────
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_trips_765_test.mjs
// Part A counts, for the list of services, the free times, the open days and the booking itself, the
// trips one after another (each wave of calls is held until the code goes quiet, then let go together,
// so the count is the longest line of waits and not how busy the machine is) and the calls in all.
// The most allowed is in MOST: a change that puts reads back in a line fails here. Part B: running the
// reads together kept every guard, in its order, and a read that failed is said, never taken as empty.
// Part C (builder item 774): the customer's own page is told whose it is, and a made-up link is told nothing.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock(undefined, { ticking: true });

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const KEY = 'test-approval-secret';
Deno.env.set('APPROVAL_SECRET', KEY);
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('STRIPE_SECRET', 'sk_test_stand_in');   // read as the code loads; deposits stay off until the Connect secret is set too
for (const k of ['STRIPE_CONNECT_WEBHOOK_SECRET', 'RESEND_KEY']) Deno.env.delete(k);
const db = installFakePostgrest({ notNull: true, parts: true, unique: {
  presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }],
} });
const fake = globalThis.fetch;

// ── the counter ──
let counting = false, waves = 0, calls = [], held = [], refuse = null, limiter = () => true;
const QUIET_MS = 25;
let last = 0, pump = null;
async function letGo() {
  while (held.length) {
    const n = held.length, at = last;
    await new Promise((r) => setTimeout(r, QUIET_MS));
    if (held.length !== n || last !== at) continue;   // still starting calls: they belong to this wave
    waves++;
    for (const go of held.splice(0)) go();
    await new Promise((r) => setTimeout(r, 0));
  }
  pump = null;
}
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), path = u.split('/rest/v1/')[1] || u, method = (init.method || 'GET').toUpperCase();
  if (counting) {
    calls.push(`${method} ${decodeURIComponent(path)}`);
    last = performance.now();
    await new Promise((go) => { held.push(go); pump ||= letGo(); });
  }
  if (path.startsWith('rpc/rate_hit')) {
    return new Response(String(limiter(JSON.parse(String(init.body || '{}')))), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (refuse && refuse(path, method)) return new Response('{"message":"stand-in: the database is busy"}', { status: 500, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };
/** One request: its answer, the waits in a row before it, and what it called (work left for after the answer isn't in it). */
async function count(run) {
  waves = 0; calls = []; counting = true;
  const res = await run();
  const got = { status: res.status, body: await res.json(), waits: waves, calls: calls.slice() };
  counting = false;
  while (held.length) held.shift()();
  while (later.length) await Promise.allSettled(later.splice(0));
  return got;
}

const P = '../../supabase/functions/presence';
const R = await import(`${P}/routes/booking.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const FC = await import(`${P}/lib/form_check.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

const SITE = '5e000000-0000-4000-8000-000000000765', TYPE = 'a1000000-0000-4000-8000-000000000765';
const LA = 'America/Los_Angeles';
const week = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const reserved = (name, value) => ({ id: crypto.randomUUID(), site_id: SITE, kind: 'proposal', name, body: JSON.stringify(value), deleted_at: null, updated_at: new Date().toISOString() });
function seed(o = {}) {
  refuse = null; limiter = () => true;
  for (const k of Object.keys(db.tables)) delete db.tables[k];
  Object.assign(db.tables, {
    presence_sites: [{ id: SITE, client_id: 'c1000000-0000-4000-8000-000000000765', status: 'live' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', timezone: LA, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 60, auto_confirm: true, ...(o.settings || {}) }],
    presence_locations: [{ site_id: SITE, created_at: '2026-01-01T00:00:00Z', hours: week, holiday_exceptions: [], ...(o.loc || {}) }],
    presence_settings: [{ site_id: SITE, industry_key: o.kind || 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0, ...(o.type || {}) }],
    // the site is live with the hours it has now (item 978): what a visitor is offered is read from both
    presence_publishes: [{ id: 'b0000000-0000-4000-8000-000000000765', site_id: SITE, status: 'live', snapshot_id: 'f0000000-0000-4000-8000-000000000765', created_at: '2026-12-01T00:00:00Z' }],
    presence_snapshots: [{ id: 'f0000000-0000-4000-8000-000000000765', site_id: SITE, content: { identity: { business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }, locations: [{ hours: week, holiday_exceptions: [], ...(o.loc || {}) }], settings: { industry: o.kind || 'salon' } } }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [],
    presence_sales_templates: [reserved(RESERVED_NAMES.formCheck, { since: '2026-01-01T00:00:00Z', short_since: '2026-01-01T00:00:00Z' }), ...(o.reserved || [])],
  });
}
const headers = { 'cf-connecting-ip': '203.0.113.9', 'content-type': 'application/json' };
const types = () => R.handleBookingTypes(new Request(`http://x/book/${SITE}/types`, { headers }), SITE, {});
const slots = () => R.handleBookingSlots(new Request(`http://x/book/${SITE}/slots?type=${TYPE}&date=${day}`, { headers }), SITE, {});
const days = () => R.handleBookingDays(new Request(`http://x/book/${SITE}/days?type=${TYPE}&from=${day}&to=${day}`, { headers }), SITE, {});
const ticket = () => FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10);
const book = async (over = {}) => {
  const body = JSON.stringify({ type_id: TYPE, slot_start: `${day}T10:00`, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await ticket(), ...over });
  return R.handleBookingCreate(new Request(`http://x/book/${SITE}`, { method: 'POST', headers, body }), SITE, {});
};

// ═══ Part A: the count ═══
// [waits in a row, calls in all]. Before item 765, counted the same way on main of Dec 21: see WAS.
const WAS = { services: [3, 6], 'free times': [6, 7], 'free times, own calendar connected': [7, 8], 'open days': [6, 7], 'booking, new customer': [16, 32], 'booking, known customer': [15, 31], 'booking, phone only': [13, 19], 'the customer’s own page': [5, 10] };
// Builder item 978 (Dec 26): one call more in each but the last, and not one wait more. The live site's hours are read beside
// the typed ones, in the first wave, in one joined read, as a time is offered only when both have it open.
// Builder item 1094 (Dec 27): who the business is comes with that same read, for the emails and the customer's page, so the typed
// name and address aren't asked for: three calls fewer in a booking, two in the customer's page.
const MOST = { services: [2, 6], 'free times': [2, 7], 'free times, own calendar connected': [2, 7], 'open days': [3, 7], 'booking, new customer': [6, 19], 'booking, known customer': [5, 18], 'booking, phone only': [4, 12], 'the customer’s own page': [4, 9] };
const seen = {};
const within = (name, g) => {
  seen[name] = [g.waits, g.calls.length];
  const m = MOST[name];
  ok(`${name}: ${g.waits} waits in a row, ${g.calls.length} calls${WAS[name] ? ` (was ${WAS[name][0]} and ${WAS[name][1]})` : ''}`, m && g.waits <= m[0] && g.calls.length <= m[1], `the most is ${m}; it called\n    ${g.calls.map((c) => c.slice(0, 150)).join('\n    ')}`);
};
{
  seed(); let g = await count(types);
  ok('the services come back', g.status === 200 && g.body.data.enabled === true && g.body.data.types.length === 1, JSON.stringify(g.body)); within('services', g);
  seed(); g = await count(slots);
  ok('the free times come back', g.status === 200 && g.body.data.slots.includes(`${day}T10:00`), JSON.stringify(g.body)); within('free times', g);
  seed({ reserved: [reserved(RESERVED_NAMES.bookingOptions, { self_manage: true, calendar_url: 'https://calendar.example/a.ics', calendar_host: 'calendar.example' })] });
  {
    // a kept copy read a minute ago: nothing is fetched
    const key = (await (await import('../../supabase/functions/_shared/hmac.ts')).hmacHex('booking-calendar', 'https://calendar.example/a.ics')).slice(0, 16);
    const now = new Date(Date.now() - 60_000).toISOString();
    db.tables.presence_sales_templates.push(reserved(RESERVED_NAMES.bookingBusy, { for: key, at: now, tried: now, ok: true, ranges: [[Date.parse(`${day}T00:00:00Z`), Date.parse(`${day}T00:00:00Z`) + 48 * 3600_000]] }));
  }
  g = await count(slots);
  ok('with the owner’s own calendar busy that day, no time is free', g.status === 200 && g.body.data.slots.length === 0, JSON.stringify(g.body)); within('free times, own calendar connected', g);
  seed(); g = await count(days);
  ok('the open days come back', g.status === 200 && g.body.data.open.includes(day), JSON.stringify(g.body)); within('open days', g);
  seed(); g = await count(() => book({ email: 'Pat@Example.com' }));
  ok('a new customer’s booking is made, their email kept lower-cased', g.status === 200 && g.body.data.status === 'confirmed' && db.tables.presence_appointments.length === 1 && !!db.tables.presence_appointments[0].contact_id && db.tables.presence_contacts[0].email === 'pat@example.com' && !!g.body.data.links?.manage, JSON.stringify(g.body)); within('booking, new customer', g);
  seed(); db.tables.presence_contacts.push({ id: 'd1000000-0000-4000-8000-000000000765', site_id: SITE, name: 'Pat', email: 'pat@example.com', phone: '', deleted_at: null });
  g = await count(() => book());
  ok('a known customer’s booking is theirs', g.status === 200 && db.tables.presence_appointments[0].contact_id === 'd1000000-0000-4000-8000-000000000765' && db.tables.presence_contacts.length === 1, JSON.stringify(g.body)); within('booking, known customer', g);
  seed(); g = await count(() => book({ email: '', phone: '(555) 010-0123' }));
  ok('a booking with only a phone number is made', g.status === 200 && db.tables.presence_contacts.length === 1, JSON.stringify(g.body)); within('booking, phone only', g);
  seed(); await count(() => book());
  const appt = db.tables.presence_appointments[0].id, t = await BL.manageToken(appt);
  g = await count(() => R.handleManageGet(new Request(`http://x/book/manage?t=${t}`, { headers }), {}));
  ok('the customer’s own page reads their booking', g.status === 200 && g.body.data.state === 'open' && g.body.data.business === 'Example Cuts', JSON.stringify(g.body)); within('the customer’s own page', g);
}

// ═══ Part B: the guards, in their order ═══
const made = () => db.tables.presence_appointments.length;
const NOT = 'We couldn’t check that time just now, so nothing is booked yet. Please try again in a minute.';
{
  // a read that fails is said, and nothing is written
  for (const [what, table] of [['the booking settings', 'presence_booking_settings'], ['the location', 'presence_locations'], ['the service', 'presence_appointment_types'], ['the bookings already made', 'presence_appointments'], ['the stored choices', 'presence_sales_templates'], ['the live site’s hours', 'presence_publishes']]) {
    const down = (path, method) => method === 'GET' && path.startsWith(`${table}?`);
    seed(); refuse = down; let g = await count(() => book());
    ok(`booking: ${what} can’t be read, so it’s refused and nothing is written`, g.status === 503 && g.body.message === NOT && made() === 0 && db.tables.presence_contacts.length === 0, JSON.stringify(g));
    seed(); refuse = down; g = await count(slots);
    ok(`free times: ${what} can’t be read, so it says so and offers none`, g.status === 503 && !g.body.data && /couldn’t check the open times/.test(g.body.message), JSON.stringify(g.body));
    seed(); refuse = down; g = await count(days);
    ok(`open days: ${what} can’t be read, so it says so`, g.status === 503 && !g.body.data, JSON.stringify(g.body));
    if (/settings|location|service$|live site/.test(what)) {
      seed(); refuse = down; g = await count(types);
      ok(`services: ${what} can’t be read, so it says so, not that booking is off`, g.status === 503 && !g.body.data && /couldn’t load the services/.test(g.body.message), JSON.stringify(g.body));
    }
  }
  seed(); refuse = (p, m) => m === 'GET' && p.startsWith('presence_settings?'); let g = await count(() => book({ note: 'root canal' }));
  ok('the kind of business can’t be read: kept as a health practice’s, with no service name and no note', g.status === 200 && made() === 1 && db.tables.presence_appointments[0].type_name === '1-hour appointment' && db.tables.presence_appointments[0].note === '', JSON.stringify(db.tables.presence_appointments));

  // the limits come first, and stop everything after them
  seed(); limiter = () => false; g = await count(() => book());
  ok('over the limit: refused before anything is read', g.status === 429 && g.calls.length === 1 && made() === 0, JSON.stringify(g));
  seed(); let asked = null; limiter = (b) => { asked ||= b; return true; }; await count(() => book());
  ok('the booking’s two limits are as they were: 8 a minute from one address, 40 for the site', asked.p_first_max === 8 && asked.p_second_max === 40 && asked.p_first.startsWith('book:submit:ip:') && asked.p_second === `book:submit:site:${SITE}`, JSON.stringify(asked));

  // the time ticket is judged before the rest; without one a send costs one read
  seed(); g = await count(() => book({ _tk: '' }));
  ok('no time ticket: refused after one read, nothing else asked', g.status === 400 && g.body.error === 'check' && g.calls.length === 2 && made() === 0, JSON.stringify(g));
  seed(); g = await count(async () => book({ _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 3600) }));
  ok('an hour-old ticket on pages that ask every 20 minutes: refused', g.status === 400 && g.body.error === 'check' && made() === 0, JSON.stringify(g.body));
  seed(); db.tables.presence_sales_templates = [reserved(RESERVED_NAMES.formCheck, { since: '2026-01-01T00:00:00Z' })];
  g = await count(async () => book({ _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 3600) }));
  ok('the same ticket on pages published before that still books', g.status === 200 && made() === 1, JSON.stringify(g.body));

  // the answers keep their order: off, gone, taken
  seed({ settings: { enabled: false }, type: { active: false } }); g = await count(() => book());
  ok('booking switched off is said first', g.status === 409 && g.body.error === 'disabled' && made() === 0, JSON.stringify(g.body));
  seed({ settings: { enabled: false } }); refuse = (p, m) => m === 'GET' && p.startsWith('presence_appointments?'); g = await count(slots);
  ok('booking switched off offers no times, even when another read failed', g.status === 200 && g.body.data.slots.length === 0, JSON.stringify(g.body));
  seed({ type: { deleted_at: '2026-12-01T00:00:00Z' } }); g = await count(() => book());
  ok('a service that has gone is refused', g.status === 400 && g.body.error === 'choose_service' && made() === 0 && db.tables.presence_contacts.length === 0, JSON.stringify(g.body));
  seed({ loc: { goes_to_customers: true } }); g = await count(() => book());
  ok('a business that goes out still needs the address', g.status === 400 && g.body.error === 'need_address' && made() === 0, JSON.stringify(g.body));
  seed(); db.tables.presence_appointments.push({ id: crypto.randomUUID(), site_id: SITE, status: 'held', slot_start_local: `${day}T10:00`, duration_min: 60, created_at: new Date().toISOString() });
  g = await count(() => book());
  ok('a time held for someone else’s deposit is taken, and the person isn’t added to the list', g.status === 409 && g.body.error === 'slot_taken' && made() === 1 && db.tables.presence_contacts.length === 0, JSON.stringify(g.body));

  // two people press at the same moment: both see it open, one gets it
  seed(); const two = await count(async () => {
    const both = await Promise.all([book(), book({ name: 'Sam Example', email: 'sam@example.com' })]);
    const st = both.map((r) => r.status).sort();
    return new Response(JSON.stringify({ st, says: await Promise.all(both.map((r) => r.json())) }));
  });
  ok('two people press at once: one is booked, the other hears it was just taken', JSON.stringify(two.body.st) === '[200,409]' && made() === 1 && two.body.says.some((x) => x.error === 'slot_taken'), JSON.stringify(two.body));

  // the deposit: a business whose Stripe can't be read never books without it
  Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', 'whsec_test');
  seed({ type: { deposit_cents: 2000 } }); refuse = (p, m) => m === 'GET' && p.startsWith('presence_stripe_accounts?'); g = await count(() => book());
  ok('a deposit that can’t be checked: nothing is booked', g.status === 503 && g.body.error === 'deposit_unavailable' && made() === 0, JSON.stringify(g.body));
  Deno.env.delete('STRIPE_CONNECT_WEBHOOK_SECRET');

  // a save that broke off part-way never claims nothing was booked
  seed(); const before = globalThis.fetch;
  globalThis.fetch = (u, i = {}) => String(u).includes('/presence_appointments') && i.method === 'POST' ? Promise.reject(new TypeError('connection reset')) : before(u, i);
  let threw = null; try { await count(() => book()); } catch (e) { threw = e; } finally { globalThis.fetch = before; counting = false; while (held.length) held.shift()(); }
  ok('a save that broke off isn’t called “nothing is booked”', threw instanceof TypeError, String(threw));
}

// ═══ Part C: the customer's own page wears the business it's with (builder item 774) ═══
{
  const manage = (t) => R.handleManageGet(new Request(`http://x/book/manage?t=${t}`, { headers }), {});
  seed(); await count(() => book());
  const id = db.tables.presence_appointments[0].id, t = await BL.manageToken(id);
  db.tables.presence_settings = [{ site_id: SITE, industry_key: 'salon', brand_kit: { primary: '#0a5c4a' }, logo_media_id: null }];
  let g = await count(() => manage(t));
  ok('page: the business’s name and colour, and no logo when it has none', g.body.data.brand?.name === 'Example Cuts' && g.body.data.brand.accent === '#0a5c4a' && g.body.data.brand.logo_url === null, JSON.stringify(g.body.data.brand));
  db.tables.presence_identity = []; db.tables.presence_snapshots[0].content.identity.business_name = '';
  g = await count(() => manage(t));
  ok('page: with no business name anywhere it’s plain, never the platform’s name', g.status === 200 && g.body.data.brand === null && !JSON.stringify(g.body).includes('Studio OS'), JSON.stringify(g.body.data.brand));
  seed(); await count(() => book());
  const mine = db.tables.presence_appointments[0].id, real = await BL.manageToken(mine);
  const gone = await BL.manageToken('b1000000-0000-4000-8000-0000000000ff');
  const answers = [];
  for (const x of [`${mine}.${'0'.repeat(32)}`, `${SITE}.${'0'.repeat(32)}`, gone, 'junk', '']) { const r = await count(() => manage(x)); answers.push(`${r.status} ${JSON.stringify(r.body)}`); }
  ok('page: a made-up link, one for a booking that’s gone and no link all hear the same words, with no name', new Set(answers).size === 1 && answers[0].startsWith('404 ') && !/Example Cuts|brand/.test(answers[0]), JSON.stringify(answers));
  refuse = (p, m) => m === 'GET' && p.startsWith('presence_appointments?');
  let said = null; try { await count(() => manage(real)); } catch (e) { said = e; } finally { counting = false; while (held.length) held.shift()(); refuse = null; }
  ok('page: a read that failed is “try again” (index.ts), never “that link didn’t work”', said?.name === 'ReadFailed', String(said));
}
console.log('counted: ' + JSON.stringify(seen));

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
if (bad) Deno.exit(1);
