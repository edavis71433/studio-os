// ── Builder item 977: whose clock a booking's time is ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_clock_977_test.mjs
// A visitor in New York was offered "9:00 AM", read "Wednesday, Jan 13 at 9:00 AM" beside Confirm booking, in the email and
// on the page for changing it, and was never told that this is Burbank's time. For a haircut that's harmless; for a call the
// customer rings three hours early. Now everything a customer reads names the clock after the time ("at 9:00 AM Pacific
// time"), and the booking form says it when the visitor's own clock reads differently. Part A is the words, the same as the
// owner picked from. Part B drives the visitor's, the customer's and the owner's routes and reads every message, email and
// page they make. Part C is the form's rule, for visitors in many places, on both sides of a clock change. Part D is the
// portal's words. Nobody is emailed: every email is caught here. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, withClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z', { ticking: true });   // Monday Jan 4 2027, 10 am in Burbank

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const HOOK = 'whsec_test_connect977';
Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('STRIPE_SECRET', 'rk_test_fake977');
Deno.env.set('STRIPE_WEBHOOK_SECRET', 'whsec_test_platform977');
Deno.env.set('STRIPE_EXPECT_LIVEMODE', 'false');
for (const k of ['OPS_ALERT_EMAIL', 'STRIPE_CONNECT_WEBHOOK_SECRET']) Deno.env.delete(k);
const db = installFakePostgrest({ notNull: true, parts: true,
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }], presence_plan_notices: [['client_id', 'kind', 'period']] } });
const fake = globalThis.fetch;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let mail = [], stripe = [], paid = false;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return answer(true);
  if (u.startsWith('https://api.resend.com/')) { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'e1' }); }
  if (u.startsWith('https://api.stripe.com/v1/checkout/sessions')) {
    if ((init.method || 'GET').toUpperCase() !== 'GET') stripe.push(Object.fromEntries(new URLSearchParams(String(init.body || ''))));
    return answer({ id: 'cs_test_Clock977aaaaaaaaaa', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_test_Clock977', status: paid ? 'complete' : 'open', payment_status: paid ? 'paid' : 'unpaid', payment_intent: paid ? 'pi_Clock977aaaaaaaaaa' : null, livemode: false, expires_at: Number(stripe[0].expires_at), metadata: { appointment_id: db.tables.presence_appointments[0].id } });
  }
  return fake(url, init);
};
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };
const settled = async () => { while (later.length) await Promise.allSettled(later.splice(0)); };

const P = '../../supabase/functions/presence';
const W = await import(`${P}/lib/booking_words.ts`);
const Z = await import(`${P}/lib/zoned_time.ts`);
const R = await import(`${P}/routes/booking.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const FC = await import(`${P}/lib/form_check.ts`);
const L = await import(`${P}/commerce/lifecycle.ts`);
const SEND = await import(`${P}/lib/site_send.ts`);
const page = (f) => Deno.readTextFile(new URL(`../../${f}`, import.meta.url));

const LA = 'America/Los_Angeles', PHX = 'America/Phoenix', NY = 'America/New_York';

// ═══ A. the words ═══
{
  const core = await page('presence-core.js');
  const owners = new Function(`${core.match(/const BK_TZS = .*;/)[0]}\n${core.match(/const BK_TZ_WORDS = .*;/)[0]}\n${core.match(/const bkTzWords = .*;/)[0]}\nreturn BK_TZS.map((z) => [z, bkTzWords(z)]);`)();
  eq('A1: a customer reads the name the owner picked the time zone by, for every one on the list', owners.map(([z]) => [z, W.zoneWords?.(z)]), owners);
  const wide = ['America/Boise', 'America/Detroit', 'America/Indiana/Indianapolis', 'America/Kentucky/Louisville', 'America/Menominee', 'America/North_Dakota/Center', 'America/Puerto_Rico', 'America/Adak', 'Etc/UTC', 'Nowhere/Some_Town'];
  eq('A2: any other zone by its clock, never by a state (some have two), and one nobody knows by its town', wide.map((z) => W.zoneWords?.(z)), ['Mountain time', 'Eastern time', 'Eastern time', 'Eastern time', 'Central time', 'Central time', 'Atlantic Standard time', 'Adak time', 'UTC time', 'Some Town time']);
  const at = (iso) => withClock(iso, () => ['America/Boise', LA, 'America/Halifax'].map((z) => W.zoneWords?.(z)));
  eq('A3: the same words in January and in July: the clock on the wall, not “PST” or “PDT”', [await at('2027-01-04T18:00:00Z'), await at('2027-07-04T18:00:00Z')], [['Mountain time', 'Pacific time', 'Atlantic time'], ['Mountain time', 'Pacific time', 'Atlantic time']]);
  eq('A4: a time in words, with its clock when one is given, and as before without', [W.humanSlot('2027-01-13T09:00', LA), W.humanSlot('2027-01-13T14:30', PHX), W.humanSlot('2027-01-13T09:00'), W.humanSlot('2027-01-13T09:00', ''), W.humanSlot('soon', LA)], ['Wednesday, Jan 13 at 9:00 AM Pacific time', 'Wednesday, Jan 13 at 2:30 PM Arizona time', 'Wednesday, Jan 13 at 9:00 AM', 'Wednesday, Jan 13 at 9:00 AM', null]);
}

// ═══ B. everything a customer reads ═══
const SITE = '5e000000-0000-4000-8000-000000000977', TYPE = 'a1000000-0000-4000-8000-000000000977', CLIENT = 'c1000000-0000-4000-8000-000000000977';
const NINE = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
function seed({ book = {}, type = {}, rows = {} } = {}) {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }], clients: [{ id: CLIENT, name: 'Example Cuts', email: 'owner@business.example', contact_email: 'owner@business.example', tenant_id: 't1' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: LA, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 365, auto_confirm: true, ...book }],
    presence_locations: [{ id: 'f1000000-0000-4000-8000-000000000977', site_id: SITE, created_at: '2026-01-01T00:00:00Z', hours: NINE, hours_mode: '', holiday_exceptions: [], goes_to_customers: false }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, business_name: 'Example Cuts', email: 'owner@business.example', phone: '' }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Phone call', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0, ...type }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_sales_templates: [], presence_publishes: [], presence_snapshots: [], ...rows,
  });
  mail = []; stripe = []; paid = false;
}
const headers = { 'cf-connecting-ip': '203.0.113.97', 'content-type': 'application/json' };
const said = [];   // every word a customer reads, for the last check of this part
const keep = (what, x) => { said.push([what, String(x)]); return x; };
const send = async (fn, body, ...rest) => { const r = await fn(new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify(body) }), ...rest, {}); await settled(); return { status: r.status, ...(await r.json()) }; };
const book = async (slot, over = {}) => { const r = await send(R.handleBookingCreate, { type_id: TYPE, slot_start: slot, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10), ...over }, SITE); keep(`booking ${slot}`, r.message ?? r.data?.message); keep('its time', r.data?.when); return r; };
const flat = (html) => String(html || '').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, '’').replace(/\s+/g, ' ').trim();
const to = (who) => mail.filter((m) => [].concat(m.to).some((x) => String(x).includes(who)));
const theirs = () => to('pat@example.com').map((m) => { keep('email subject', m.subject); keep('email', flat(m.html)); return { subject: m.subject, text: flat(m.html), files: m.attachments || [] }; });
const owners = () => to('owner@business.example').map((m) => `${m.subject} ${flat(m.html)}`);
const rowOf = (text, name) => (new RegExp(`${name} (.*? (?:AM|PM)(?: [A-Z][A-Za-z]+(?: Standard)? time)?)`).exec(text) || [])[1];
const appt = () => db.tables.presence_appointments[0];
const view = async (id = appt().id) => { const r = await R.handleManageGet(new Request(`https://x.example/book/manage?t=${await BL.manageToken(id)}`, { headers }), {}); const d = (await r.json()).data; keep('page: when', d?.when); if (d?.deposit?.held_until) keep('page: held until', `at ${d.deposit.held_until}`); return d; };
const owner = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' }, siteRow = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const selfManage = () => { db.tables.presence_sales_templates.push({ id: crypto.randomUUID(), site_id: SITE, kind: 'proposal', name: RES.bookingOptions, body: JSON.stringify({ self_manage: true }), deleted_at: null, updated_at: new Date().toISOString() }); };
const { RESERVED_NAMES: RES } = await import(`${P}/lib/reserved_store.ts`);
const WED = '2027-01-13T09:00', SAID = 'Wednesday, Jan 13 at 9:00 AM Pacific time';

{
  seed(); const yes = await book(WED), own = theirs();
  eq('B1: the page after booking says whose clock it is, after the time', [yes.data.message, yes.data.when], [`You’re booked for Phone call — ${SAID}. A confirmation is on its way to pat@example.com.`, SAID]);
  eq('B2: …and so does the confirmation, in its When', [own.length, rowOf(own[0].text, 'When')], [1, SAID]);
  ok('B3: …while the owner reads their own clock’s time as before', owners().length === 1 && owners()[0].includes('Wednesday, Jan 13 at 9:00 AM') && !/Pacific/.test(owners()[0]) && !/Pacific/.test(JSON.stringify(db.tables.presence_plan_notices)), owners().join('\n'));
  appt().created_at = new Date().toISOString();
  const twice = await book(WED);
  eq('B4: the same person pressing twice hears the same', [twice.data?.message, twice.data?.when], [yes.data.message, SAID]);
  seed({ book: { auto_confirm: false } }); const ask = await book(WED), asked = theirs();
  eq('B5: a booking that waits for a yes: the page and the email', [ask.data.message, rowOf(asked[0].text, 'When')], [`Thanks — your Phone call request for ${SAID} was received. You’ll get an email at pat@example.com once it’s confirmed.`, SAID]);
  mail = []; await R.handleBookingConfirm(siteRow, appt().id, owner, {}); await settled(); const ok2 = theirs();
  eq('B5a: …and the email that follows the owner’s yes', [ok2.map((m) => m.subject), rowOf(ok2[0]?.text || '', 'When')], [['Your booking is confirmed — Phone call'], SAID]);
  seed(); const call = await book(WED, { email: '', phone: '(555) 010-0123' });
  eq('B6: one with only a phone number', call.data.message, `You’re booked for Phone call — ${SAID}. No email was left, so none will come: note the day and time. They’ll call (555) 010-0123 if anything changes.`);
}
{
  // the customer's own page, and moving it there
  seed(); selfManage(); await book(WED); mail = [];
  const v = await view();
  eq('B7: the page for changing it: its time, and whose clock the times to move to are', [v.when, v.times_zone, v.can_move], [SAID, 'Pacific time', true]);
  const t = await BL.manageToken(appt().id);
  const moved = await send(R.handleManagePost, { t, action: 'move', slot: '2027-01-14T10:00' });
  keep('moved', moved.data.message); keep('moved: when', moved.data.when);
  const note = theirs();
  eq('B8: moved by the customer: the page, and the email’s When and Was', [moved.data.message, rowOf(note[0].text, 'When'), rowOf(note[0].text, 'Was')], ['Your booking has moved to Thursday, Jan 14 at 10:00 AM Pacific time. A new confirmation is on its way.', 'Thursday, Jan 14 at 10:00 AM Pacific time', SAID]);
  ok('B9: …and the owner is told as before', owners().length === 1 && owners()[0].includes('Thursday, Jan 14 at 10:00 AM') && owners()[0].includes('moved it from Wednesday, Jan 13 at 9:00 AM.') && !/Pacific/.test(owners()[0]), owners().join('\n'));
  mail = []; const c = await send(R.handleManagePost, { t, action: 'cancel' });
  eq('B10: canceled by the customer: the email says which', [c.data.ok, theirs().map((m) => m.text.includes('Phone call — Thursday, Jan 14 at 10:00 AM Pacific time'))], [true, [true]]);
}
{
  // the owner adds one, moves it and cancels it, each with an email to the customer
  seed(); const add = await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: WED, name: 'Pat Example', email: 'pat@example.com', tell: true }, siteRow, owner);
  const a = theirs(); mail = [];
  const mv = await R.handleOwnerBookingMove(new Request('https://x.example/', { method: 'POST', body: JSON.stringify({ slot: '2027-01-15T11:00', tell: true }) }), siteRow, appt().id, owner, {}); await settled();
  const b = theirs(), back = await mv.json(); mail = [];
  eq('B11: a booking the owner adds or moves: the customer’s emails say it, the owner’s own list doesn’t', [add.status, rowOf(a[0].text, 'When'), rowOf(b[0].text, 'When'), rowOf(b[0].text, 'Was'), back.data.when, back.data.appointment.when], [201, SAID, 'Friday, Jan 15 at 11:00 AM Pacific time', SAID, 'Friday, Jan 15 at 11:00 AM', 'Friday, Jan 15 at 11:00 AM']);
  await send(R.handleBookingCancel, { reason: 'We are closed that day.' }, siteRow, appt().id, owner);
  eq('B11a: …and the owner’s cancel', theirs().map((m) => m.text.includes('Phone call — Friday, Jan 15 at 11:00 AM Pacific time We are closed that day.')), [true]);
}
{
  // the reminder, the day before: its subject names the time too
  seed(); await book('2027-01-05T09:00'); mail = [];
  const ran = await withClock('2027-01-04T19:00:00Z', () => L.runBookingReminders(), { ticking: true }); await settled();
  const r = theirs();
  eq('B12: the reminder says it in its subject and in its When', [ran.reminded, r[0]?.subject, rowOf(r[0]?.text || '', 'When')], [1, 'Reminder — Phone call (Tuesday, Jan 5 at 9:00 AM Pacific time)', 'Tuesday, Jan 5 at 9:00 AM Pacific time']);
}
{
  // a deposit: the time held, until when, and Stripe's own page
  Deno.env.set('STRIPE_CONNECT_WEBHOOK_SECRET', HOOK);
  seed({ type: { deposit_cents: 2000, deposit_refund_hours: 24 }, rows: { presence_stripe_accounts: [{ site_id: SITE, account_id: 'acct_Clock977aaaaaaaa', charges_enabled: true, details_submitted: true, payouts_enabled: true, disconnected_at: null }] } });
  selfManage(); const held = await book(WED), v = held.data?.status === 'held' ? await view() : null;
  const until = W.humanSlot(Z.wallString(Z.utcToWall(Date.parse(held.data?.hold_until || '') - 120_000, LA)))?.split(' at ')[1];
  eq('B13: a time held for its deposit: the time, and how long it is held', [held.data?.status, held.data?.message], ['held', `One more step: pay the $20 deposit to book Phone call on ${SAID}. The time is held for you until ${until} Pacific time. If it isn’t paid by then, the time goes back and nothing is charged. Cancel at least 24 hours before and the deposit is refunded.`]);
  const paper = stripe[0] || {}, desc = Object.entries(paper).find(([k]) => /description/.test(k))?.[1];
  eq('B14: …Stripe’s payment page says it under the service', keep('Stripe', desc), SAID);
  eq('B15: …and so does the customer’s own page', [v?.when, v?.deposit?.held_until], [SAID, `${until} Pacific time`]);
  paid = true; mail = []; const now = await view(), after = theirs();
  eq('B15a: …and once it is paid, the page and the confirmation', [now?.status, now?.when, after.map((m) => m.subject), rowOf(after[0]?.text || '', 'When')], ['confirmed', SAID, ['Your booking is confirmed — Phone call'], SAID]);
  Deno.env.delete('STRIPE_CONNECT_WEBHOOK_SECRET');
}
{
  // the owner changed their time zone after the booking was made: it keeps its own clock, and new times are on the new one
  seed(); selfManage(); await book(WED); mail = [];
  db.tables.presence_booking_settings[0].timezone = PHX;
  const v = await view();
  eq('B16: a booking made on another clock keeps its words; the times to move to say theirs', [v.when, v.times_zone], [SAID, 'Arizona time']);
  const moved = await send(R.handleManagePost, { t: await BL.manageToken(appt().id), action: 'move', slot: '2027-01-14T10:00' });
  const note = theirs();
  eq('B17: …and moved, both are said', [moved.data.message, rowOf(note[0].text, 'When'), rowOf(note[0].text, 'Was')], ['Your booking has moved to Thursday, Jan 14 at 10:00 AM Arizona time. A new confirmation is on its way.', 'Thursday, Jan 14 at 10:00 AM Arizona time', SAID]);
}
{
  const offer = async (timezone) => { seed({ book: { timezone } }); const r = await R.handleBookingTypes(new Request(`https://x.example/book/${SITE}/types`, { headers }), SITE, {}); const d = (await r.json()).data; return [d.timezone, d.zone]; };
  eq('B18: the booking form is told whose clock it is', [await offer(LA), await offer(PHX), await offer('America/Boise')], [[LA, 'Pacific time'], [PHX, 'Arizona time'], ['America/Boise', 'Mountain time']]);
}
{
  // the calendar file was right already, and stays so: the moment itself, on both sides of a clock change
  const got = [];
  for (const day of ['2027-03-12', '2027-03-15', '2027-11-05', '2027-11-08']) {
    seed(); await book(`${day}T09:00`); const m = theirs()[0], file = m.files.find((f) => /ics/.test(f.filename)), ics = new TextDecoder().decode(Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)));
    got.push([rowOf(m.text, 'When'), /DTSTART:(\S+)/.exec(ics)[1], /DTEND:(\S+)/.exec(ics)[1]]);
  }
  eq('B19: 9 AM in Burbank before and after the clocks change: the words, and the moment in the calendar file', got, [
    ['Friday, Mar 12 at 9:00 AM Pacific time', '20270312T170000Z', '20270312T180000Z'], ['Monday, Mar 15 at 9:00 AM Pacific time', '20270315T160000Z', '20270315T170000Z'],
    ['Friday, Nov 5 at 9:00 AM Pacific time', '20271105T160000Z', '20271105T170000Z'], ['Monday, Nov 8 at 9:00 AM Pacific time', '20271108T170000Z', '20271108T180000Z']]);
  const RV = await import(`${P}/routes/reviews.ts`);
  seed(); await RV.sendReviewAsk(SITE, 'pat@example.com', 'Pat Example'); const ask = theirs()[0];
  ok('B20: the email that asks for a review names no time, so it needs no clock', !!ask && !/\d:\d\d|\b(AM|PM)\b/.test(`${ask.subject} ${ask.text}`), ask?.text);
  const bare = said.filter(([, x]) => /\d{1,2}:\d\d (AM|PM)(?! (Pacific|Arizona) time)/.test(x));
  ok(`B21: of everything a customer read above (${said.length}), no time is without its clock`, said.length > 40 && bare.length === 0, JSON.stringify(bare.slice(0, 4)));
}

// ═══ C. the booking form: said when the visitor's own clock reads differently ═══
{
  const js = SEND.BOOKING_JS, src = [/^function far\(.*$/m, /^function zone\(.*$/m].map((x) => (x.exec(js) || [])[0]);
  ok('C1: the form has the rule', src.every(Boolean), JSON.stringify(src));
  /** The form's own two functions, with a clock set to the visitor's place and the business's zone in S. */
  const form = (visitor, tz, zone = 'its time') => {
    class There extends Date { toLocaleString(l, o) { return super.toLocaleString(l, { timeZone: visitor, ...(o || {}) }); } }
    return new Function('Date', 'S', `${src.join('\n')}\nreturn zone;`)(There, { cfg: { timezone: tz, zone } });
  };
  if (src.every(Boolean)) {
    const at = (visitor, tz, ...t) => !!form(visitor, tz)(...t);
    eq('C2: a visitor in New York, Denver, London or Tokyo is told whose time a Burbank business’s is; one in Burbank, Vancouver or Tijuana isn’t', [[NY, 'America/Denver', 'Europe/London', 'Asia/Tokyo'], [LA, 'America/Vancouver', 'America/Tijuana']].map((v) => v.map((z) => at(z, LA, WED))), [[true, true, true, true], [false, false, false]]);
    eq('C3: a visitor in Arizona, whose clock is Burbank’s from March to November: said only when the two differ, to the hour', ['2027-01-13T09:00', '2027-03-13T23:00', '2027-03-14T01:30', '2027-03-14T03:00', '2027-07-14T09:00', '2027-11-07T00:30', '2027-11-07T03:00', '2027-12-01T09:00'].map((t) => at(PHX, LA, t)), [true, true, true, false, false, false, true, true]);
    eq('C4: a state with two clocks: a Boise visitor and a business in Coeur d’Alene; Pensacola and Miami; El Paso and Dallas', [at('America/Boise', LA, WED), at('America/Chicago', NY, WED), at('America/Denver', 'America/Chicago', WED)], [true, true, true]);
    eq('C5: a month is said when any of it differs, and not when none does', [['2027-02', '03'], ['2027-03', '04'], ['2027-04', '05'], ['2027-10', '11'], ['2027-11', '12']].map(([m, n]) => at(PHX, LA, `${m}-01T00:00`, `2027-${n}-01T00:00`)), [true, true, false, false, true]);
    eq('C6: the words come from the server; one that sends none leaves the form as it was', [form(NY, LA, 'Pacific time')(WED), form(NY, LA, null)(WED) || '', form(NY, LA, '')(WED)], ['Pacific time', '', '']);
    eq('C7: a browser that doesn’t know the business’s zone says whose time it is, as that is true either way', form(NY, 'Nowhere/Town', 'Town time')(WED), 'Town time');
    // every pair of clocks, every hour near both changes and one hour a week besides, against the server's own reading
    const zones = [LA, 'America/Denver', PHX, 'America/Chicago', NY, 'America/Halifax', 'Pacific/Honolulu', 'Europe/London', 'Australia/Sydney', 'Australia/Brisbane', 'Asia/Kolkata'];
    const hours = []; const pad = (n) => String(n).padStart(2, '0'), iso = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:00`; };
    for (const day of ['2027-03-14', '2027-11-07']) for (let h = -30; h < 54; h++) hours.push(iso(Date.parse(`${day}T00:00:00Z`) + h * 3600_000));
    for (let w = 0; w < 52; w++) hours.push(iso(Date.parse('2027-01-01T15:00:00Z') + w * 7 * 86_400_000));
    let tried = 0; const wrong = [];
    for (const biz of zones) for (const visitor of zones) { const f = form(visitor, biz); for (const t of hours) {
      const abs = Date.parse(`${t}:00Z`); if (!Z.isWallTime(abs, biz)) continue;   // an hour the business's clock skips is never offered
      const differ = Z.wallString(Z.utcToWall(Z.wallToUtc(abs, biz), visitor)) !== t; tried++;
      if (!!f(t) !== differ) wrong.push([visitor, biz, t, differ]);
    } }
    ok(`C8: ${zones.length} places against ${zones.length}, ${hours.length} hours each: said exactly when the two clocks read differently`, tried > 20000 && wrong.length === 0, `${tried} tried, ${wrong.length} wrong: ${JSON.stringify(wrong.slice(0, 5))}`);
  }
}

// ═══ D. the portal ═══
{
  const html = await page('client.html'), fn = /^function bookZoneWords\(.*$/m.exec(html)[0];
  const words = (BOOK) => new Function('BOOK', `${fn}\nreturn bookZoneWords(BOOK.tz);`)(BOOK);
  eq('D1: the portal says the server’s words, the ones in the email that follows; an older answer without them, its own as before', [words({ tz: PHX, zone: 'Arizona time' }), words({ tz: PHX, zone: '' }), words({ tz: LA, zone: '' }), words({ tz: '', zone: '' })], ['Arizona time', 'Mountain Standard time', 'Pacific time', 'Pacific time']);
}

// ═══ E. the next message somebody writes ═══
// B21 reads what this suite sends, so a sentence added later isn't in it. This one reads the code: a time printed without
// its clock is one that only the business reads, and the function that prints it is named here. If yours is new and a
// visitor or a customer reads it, give humanSlot the booking's own zone as well.
{
  const BUSINESS = ['routes/booking.ts notifyOwnerOfBooking', 'routes/booking.ts notifyOwnerOfChange', 'routes/booking.ts ownerAppt', 'routes/booking.ts handleOwnerBookingMove', 'routes/booking.ts noSuchTime',
    'lib/hours_note.ts clock', 'lib/hours_note.ts daysSaid', 'lib/owner_alerts.ts bookingWaitingCopy', 'commerce/lifecycle.ts runBookingFollowups'];
  const home = new URL('../../supabase/functions/presence/', import.meta.url), alone = new Set();
  const read = (dir) => { for (const e of Deno.readDirSync(new URL(dir, home))) {
    const at = `${dir}${e.name}`; let fn = '';
    if (e.isDirectory) read(`${at}/`);
    else if (at.endsWith('.ts')) for (const line of Deno.readTextFileSync(new URL(at, home)).split('\n')) {
      const m = /^(?:export )?(?:(?:async )?function (\w+)|const (\w+) = (?:async )?\()/.exec(line); if (m) fn = m[1] || m[2];
      for (const call of line.matchAll(/\bhumanSlot\(/g)) {   // up to its own closing bracket: is there a second thing in it?
        let deep = 0, zone = false;
        for (let i = call.index + 9; i < line.length; i++) { if ('([{'.includes(line[i])) deep++; else if (')]}'.includes(line[i])) { if (!--deep) break; } else if (line[i] === ',' && deep === 1) zone = true; }
        if (!zone) alone.add(`${at} ${fn}`);
      }
    }
  } };
  read('');
  eq('E1: a time without its clock is printed only where the business itself reads it', [...alone].sort(), [...BUSINESS].sort());
}

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
if (bad) Deno.exit(1);
