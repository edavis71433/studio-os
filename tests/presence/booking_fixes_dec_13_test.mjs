// ── The sixth full review (Dec 13 2026), round eight: the booking routes ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_fixes_dec_13_test.mjs
//
//   A · L04 #5: a visitor's service id went into the database filter unchecked, so a "#" after it
//       dropped the site, "not deleted" and "active" parts, and a deleted, switched-off or other
//       business's service could be booked.
//   B · 22 #1: two visitors could book times that overlap (the database refused only the same start),
//       a failed read of what's taken showed every time free, and the month view read at most 1,000.
//   C · 02 #4 and 22 #3: the booking emails were started and not waited for, so the runtime could cut
//       them off: a visitor's booking, the owner's Confirm and the owner's Cancel.
//   D · 23 #4: Add a booking with an email and no phone never made the contact (phone is NOT NULL).
//   E · L11 #2: on a health practice's site, a booking the owner adds kept and emailed the treatment.
// Real handlers against the shared in-memory PostgREST (tests/presence/fake_pgrst.mjs), holding the
// rules the real database holds. Every email is captured, never sent. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T12:00:00Z');   // a Sunday; the bookings below are on Tuesday Dec 15 and later

// The database's own rules: the same start can't be taken twice (migration 0383), and the overlap rule
// the migrations add for review 22 #1, read from them, so the pretend database holds only what a real
// one built from this commit's migrations holds.
function overlapRule() {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  for (const e of [...Deno.readDirSync(dir)].filter((x) => /^\d{4}_.*\.sql$/.test(x.name)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const m = /add\s+constraint\s+\w+\s+exclude\s+using\s+gist\s*\(\s*site_id\s+with\s*=\s*,\s*tstzrange\s*\(\s*slot_start\s*,\s*slot_end\s*(?:,\s*'\[\)'\s*)?\)\s*with\s*&&\s*\)\s*where\s*\(\s*status\s+in\s*\(([^)]*)\)\s*\)/i.exec(Deno.readTextFileSync(new URL(e.name, dir)));
    if (m) return m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
  }
  return null;
}
const TAKEN = ['pending', 'confirmed', 'held'], HELD_BY = overlapRule();
const overlaps = (a, b) => a.site_id === b.site_id && Date.parse(a.slot_start) < Date.parse(b.slot_end) && Date.parse(b.slot_start) < Date.parse(a.slot_end);
const db = installFakePostgrest({ notNull: true,   /* builder item 681: the database's NOT NULL rules */
  unique: { presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => TAKEN.includes(r.status) }] },
  exclude: HELD_BY ? { presence_appointments: [{ where: (r) => HELD_BY.includes(r.status), clash: overlaps }] } : {},
  strict: { presence_contacts: { notNull: ['name', 'email', 'phone'] } },   // presence_contacts (0074): text not null default ''
  maxRows: 1000,   // the project's max-rows: no read gets more than 1,000
});
const pg = globalThis.fetch;
const emails = [], handed = [];
let mailGate = null;     // while set, every email waits for it: what the runtime would cut off is still running
let landsFirst = null;   // another visitor's booking, landing between this one's check and its save
globalThis.EdgeRuntime = { waitUntil: (p) => handed.push(p) };
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = String(init.method || 'GET').toUpperCase();
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/emails')) {
    if (mailGate) await mailGate;
    const b = JSON.parse(String(init.body || '{}'));
    emails.push({ to: [].concat(b.to)[0], subject: String(b.subject || ''), html: String(b.html || '') });
    return new Response(JSON.stringify({ id: 'e' + emails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.startsWith('https://api.resend.com/')) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (landsFirst && (method === 'POST' || method === 'PATCH') && new URL(u).pathname === '/rest/v1/presence_appointments') { db.tables.presence_appointments.push(landsFirst); landsFirst = null; }
  return pg(url, init);
};
const R = await import('../../supabase/functions/presence/routes/booking.ts');
const B = await import('../../supabase/functions/presence/lib/booking.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const SID = 'b1300000-0000-4000-8000-000000000001', OTHER = 'b1300000-0000-4000-8000-000000000002', CLIENT = 'c1300000-0000-4000-8000-000000000001';
const CUT = 'd1300000-0000-4000-8000-000000000001', GONE = 'd1300000-0000-4000-8000-000000000002', OFF = 'd1300000-0000-4000-8000-000000000003', THEIRS = 'd1300000-0000-4000-8000-000000000004';
const DAY = '2026-12-15';
const SITE = { id: SID, client_id: CLIENT, status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@barber.example', jwt: 'x' };
const HOURS = Array.from({ length: 7 }, () => [{ start: '09:00', end: '17:00' }]);
const service = (id, over = {}) => ({ id, site_id: SID, name: 'Classic cut', duration_min: 60, price_cents: 4000, description: '', active: true, sort_order: 0, deleted_at: null, pay_url: '', deposit_cents: null, deposit_refund_hours: null, ...over });
let n = 0;
const appt = (local, over = {}) => {
  const start = `${local}:00.000Z`, end = new Date(Date.parse(start) + (over.duration_min || 60) * 60_000).toISOString();
  return { id: `e1300000-0000-4000-8000-${String(++n).padStart(12, '0')}`, site_id: SID, type_id: CUT, type_name: 'Classic cut', contact_id: null, slot_start: start, slot_end: end, slot_start_local: local, duration_min: 60, timezone: 'UTC', price_cents: 4000, customer_name: 'Ann Cole', customer_email: 'ann@customer.example', customer_phone: '', note: '', status: 'confirmed', source: 'website', ...over };
};
// Each case starts after the last one's handed work is done, so no late email lands in the next case.
async function seed(o = {}) {
  await runHanded();
  db.reset({
    presence_sites: [{ id: SID, client_id: CLIENT, status: 'live' }, { id: OTHER, client_id: 'c1300000-0000-4000-8000-000000000002', status: 'live' }],
    presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: HOURS, closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: o.ahead || 60, timezone: 'UTC', auto_confirm: true }],
    presence_appointment_types: [service(CUT, o.cut || {}), service(GONE, { name: 'Old service', deleted_at: '2026-12-01T00:00:00Z' }), service(OFF, { name: 'Switched off', active: false }), service(THEIRS, { site_id: OTHER, name: 'Their service' })],
    presence_appointments: o.appts || [],
    presence_identity: [{ site_id: SID, business_name: 'Marlow Barbers', email: 'owner@barber.example' }],
    presence_settings: [{ site_id: SID, industry_key: o.industry || 'barber' }],
    presence_contacts: [], presence_plan_notices: [],
  });
  emails.length = 0; handed.length = 0; mailGate = null; landsFirst = null;
}
const FN = 'https://db.test/functions/v1/presence';
const visitor = { 'cf-connecting-ip': '203.0.113.41' };
const get = (path) => new Request(`${FN}${path}`, { headers: visitor });
const post = (path, b, headers = visitor) => new Request(`${FN}${path}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(b) });
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const book = (b = {}) => R.handleBookingCreate(post(`/book/${SID}`, { type_id: CUT, slot_start: `${DAY}T10:00`, name: 'Lee Park', email: 'lee@customer.example', phone: '', note: '', _hp: '', ...b }), SID, {});
const ownerAdd = (b) => R.handleOwnerBookingCreate(post('/bookings/appointments', b, {}), SITE, OWNER, {});
const appts = () => db.tables.presence_appointments || [];
// The work handed to the runtime, and only that, run to its end: anything started bare is still
// waiting at the mail gate when this returns.
async function runHanded() { mailGate = null; while (handed.length) await Promise.allSettled(handed.splice(0)); }
const hold = () => { let open; mailGate = new Promise((r) => { open = r; }); return () => open(); };

// ═══ A · a visitor's service id is a uuid, or nothing is read ═══
{
  const v = (type_id) => B.validateBookingInput({ type_id, slot_start: `${DAY}T10:00`, name: 'Lee', email: 'lee@customer.example' });
  ok('A1: an id with "#" after it, a word, or nothing is refused as "choose a service"', ['choose_service'].includes(v(`${CUT}#`).error) && v('abc').error === 'choose_service' && v(`${CUT}&site_id=eq.${OTHER}`).error === 'choose_service' && v('').error === 'choose_service', JSON.stringify([v(`${CUT}#`), v('abc')]));
  ok('A2: a real id passes, kept lower case', v(CUT.toUpperCase()).ok && v(CUT.toUpperCase()).booking.type_id === CUT);
  await seed();
  for (const [what, id] of [['a deleted service', GONE], ['a switched-off service', OFF], ['another business’s service', THEIRS]]) {
    const r = await out(await book({ type_id: `${id}#`, slot_start: `${DAY}T11:00` }));
    ok(`A3: ${what} with "#" after its id is refused, and nothing is booked`, r.status === 400 && r.body?.error === 'choose_service' && appts().length === 0, `${r.status} ${JSON.stringify(r.body)}; ${appts().length} booked`);
  }
  ok('A4: no read of a service went out without the site in it', db.reads('presence_appointment_types').every((c) => c.url.includes(`site_id=eq.${SID}`)), db.reads('presence_appointment_types').map((c) => c.url).join(' | '));
  const good = await out(await book({ slot_start: `${DAY}T11:00` }));
  ok('A5: the site’s own service still books', good.status === 200 && good.body?.data?.ok === true && appts().length === 1, JSON.stringify(good));
}

// ═══ B · times that overlap, and what's taken when it can't be read ═══
{
  ok('B1: a migration makes the database refuse two waiting, confirmed or held bookings that overlap', !!HELD_BY && TAKEN.every((s) => HELD_BY.includes(s)) && !HELD_BY.includes('canceled'), JSON.stringify(HELD_BY));
  // a 60-minute service on 30-minute steps: one visitor books 10:00 while another is booking 10:30
  await seed();
  landsFirst = appt(`${DAY}T10:00`);
  const r = await out(await book({ slot_start: `${DAY}T10:30` }));
  ok('B2: a 10:30 booking that meets a 10:00 one saved a moment before is told the time was just taken', r.status === 409 && r.body?.error === 'slot_taken', `${r.status} ${JSON.stringify(r.body)}`);
  ok('B3: …and only the first is on the diary', appts().length === 1 && appts()[0].customer_name === 'Ann Cole', JSON.stringify(appts().map((a) => `${a.slot_start_local} ${a.customer_name}`)));
  // the owner moves a booking onto a time another visitor took a moment before
  await seed({ appts: [appt(`${DAY}T13:00`, { customer_name: 'Moved One' })] });
  const mover = appts()[0];
  landsFirst = appt(`${DAY}T15:00`, { customer_name: 'Just Booked' });
  const mv = await out(await R.handleOwnerBookingMove(post(`/bookings/appointments/${mover.id}/move`, { slot: `${DAY}T15:30`, tell: false }, {}), SITE, mover.id, OWNER, {}));
  ok('B4: a move onto a time that now overlaps another booking is refused, and the booking stays where it was', mv.status === 409 && appts().find((a) => a.id === mover.id)?.slot_start_local === `${DAY}T13:00`, `${mv.status} ${JSON.stringify(mv.body)}`);
  // a cancelled booking never holds a time
  await seed({ appts: [appt(`${DAY}T10:00`, { status: 'canceled' })] });
  const free = await out(await book({ slot_start: `${DAY}T10:30` }));
  ok('B5: a time a cancelled booking had is free to book', free.status === 200 && appts().length === 2, `${free.status} ${JSON.stringify(free.body)}`);

  // the bookings can't be read: no time is offered as free, and nothing is booked
  await seed();
  db.failMethod.set('presence_appointments', 'GET');
  const s = await out(await R.handleBookingSlots(get(`/book/${SID}/slots?type=${CUT}&date=${DAY}`), SID, {}));
  ok('B6: the times of a day aren’t offered when the bookings can’t be read', s.status >= 500 && !(s.body?.data?.slots || []).length, `${s.status} ${JSON.stringify(s.body)}`);
  const d = await out(await R.handleBookingDays(get(`/book/${SID}/days?type=${CUT}&from=2026-12-01&to=2026-12-31`), SID, {}));
  ok('B7: nor the open days of a month', d.status >= 500 && !(d.body?.data?.open || []).length, `${d.status} ${JSON.stringify(d.body)}`);
  const c = await out(await book({ slot_start: `${DAY}T10:00` }));
  ok('B8: a booking sent then is told nothing is booked yet, and nothing is', c.status >= 500 && appts().length === 0 && /nothing is booked/i.test(c.body?.message || ''), `${c.status} ${JSON.stringify(c.body)}`);
  db.failMethod.delete('presence_appointments');
  db.failMethod.set('presence_locations', 'GET');
  const noPlace = await out(await book({ slot_start: `${DAY}T11:00` }));
  ok('B8b: when whether the business goes to its customers can’t be read, nothing is booked without the address', noPlace.status >= 500 && appts().length === 0, `${noPlace.status} ${JSON.stringify(noPlace.body)}`);
  db.failMethod.delete('presence_locations');
  db.failMethod.set('presence_appointments', 'GET');
  const o = await out(await ownerAdd({ type_id: CUT, slot: `${DAY}T10:00`, name: 'Walk In', tell: false }));
  ok('B9: the owner’s Add a booking says to try again, and adds nothing', o.status >= 500 && appts().length === 0 && /try again/i.test(o.body?.message || ''), `${o.status} ${JSON.stringify(o.body)}`);

  // a month view far ahead: the booking reach holds more than the 1,000 rows one read gets
  const full = [];
  for (let i = 0; i < 135; i++) {
    const day = new Date(Date.parse(`${DAY}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    for (const h of ['09', '10', '11', '12', '13', '14', '15', '16']) full.push(appt(`${day}T${h}:00`));
  }
  await seed({ ahead: 180, appts: full });
  const late = await out(await R.handleBookingDays(get(`/book/${SID}/days?type=${CUT}&from=2027-04-01&to=2027-04-30`), SID, {}));
  // the 135 full days run to Apr 28; read 1,000 rows at most, the diary looked empty from Apr 19
  ok(`B10: with ${full.length} bookings ahead, a month far off shows open only the days after them`, late.status === 200 && JSON.stringify(late.body?.data?.open) === JSON.stringify(['2027-04-29', '2027-04-30']), `${late.status} ${JSON.stringify(late.body?.data)}`);
}

// ═══ C · the booking emails are handed to the runtime, so it finishes them after the answer ═══
{
  await seed();
  const open = hold();
  const r = await out(await book({ slot_start: `${DAY}T14:00` }));
  open();
  await runHanded();
  const to = (who) => emails.filter((e) => e.to === who);
  ok('C1: a visitor’s booking: the customer’s confirmation and the owner’s alert are both finished by the runtime', r.status === 200 && to('lee@customer.example').length === 1 && to('owner@barber.example').length === 1, `${r.status}; sent ${JSON.stringify(emails.map((e) => [e.to, e.subject]))}`);

  await seed({ appts: [appt(`${DAY}T15:00`, { status: 'pending' })] });
  const waiting = appts()[0];
  const open2 = hold();
  const cf = await out(await R.handleBookingConfirm(SITE, waiting.id, OWNER, {}));
  open2();
  await runHanded();
  ok('C2: the owner’s Confirm: the customer’s confirmation is finished by the runtime', cf.status === 200 && to('ann@customer.example').some((e) => /confirmed/i.test(e.subject)), `${cf.status}; sent ${JSON.stringify(emails.map((e) => [e.to, e.subject]))}`);

  await seed({ appts: [appt(`${DAY}T15:00`)] });
  const booked = appts()[0];
  const open3 = hold();
  const cn = await out(await R.handleBookingCancel(post(`/bookings/appointments/${booked.id}/cancel`, { reason: 'The shop is closed that day.' }, {}), SITE, booked.id, OWNER, {}));
  open3();
  await runHanded();
  ok('C3: the owner’s Cancel: the customer’s cancellation is finished by the runtime', cn.status === 200 && to('ann@customer.example').some((e) => /canceled/i.test(e.subject)), `${cn.status}; sent ${JSON.stringify(emails.map((e) => [e.to, e.subject]))}`);
}

// ═══ D · Add a booking with an email and no phone makes the contact ═══
{
  await seed();
  const r = await out(await ownerAdd({ type_id: CUT, slot: `${DAY}T16:00`, name: 'Sam Lee', email: 'sam@customer.example', tell: false }));
  const c = (db.tables.presence_contacts || []).find((x) => x.email === 'sam@customer.example');
  ok('D1: the customer is in Contacts, with an empty phone', r.status === 201 && !!c && c.phone === '' && db.tables.presence_appointments.find((a) => a.id === r.body?.data?.appointment?.id)?.contact_id === c?.id, `${r.status}; contacts ${JSON.stringify(db.tables.presence_contacts)}`);
}

// ═══ E · a health practice: the owner's booking names no treatment, keeps no note ═══
{
  await seed({ industry: 'dental', cut: { name: 'Root canal', price_cents: 90000 } });
  const r = await out(await ownerAdd({ type_id: CUT, slot: `${DAY}T09:00`, name: 'Pat Rivera', email: 'pat@customer.example', note: 'Crown on the upper left', tell: true }));
  await runHanded();
  const a = r.body?.data?.appointment || {};
  ok('E1: the booking is stored as a visit by its length, with no treatment, note or price', r.status === 201 && a.type_name === '1-hour appointment' && a.note === '' && a.price_cents === null, JSON.stringify({ status: r.status, name: a.type_name, note: a.note, price: a.price_cents }));
  const mail = emails.find((e) => e.to === 'pat@customer.example');
  ok('E2: the customer’s email names no treatment and carries no note', !!mail && !/Root canal|Crown|\$900/.test(mail.subject + mail.html), mail ? mail.subject : 'no email');
  await seed({ cut: { name: 'Beard trim' } });
  const plain = await out(await ownerAdd({ type_id: CUT, slot: `${DAY}T09:00`, name: 'Pat Rivera', note: 'Wants it short', tell: false }));
  ok('E3: any other business keeps its service and the note', plain.status === 201 && plain.body?.data?.appointment?.type_name === 'Beard trim' && plain.body?.data?.appointment?.note === 'Wants it short');
}

const fails = results.filter((r) => !r.p);
console.log(`\n════ BOOKING FIXES (review Dec 13): ${results.length - fails.length}/${results.length} PASSED ════`);
if (fails.length) { for (const f of fails) console.log(' FAIL:', f.n); Deno.exit(1); }
