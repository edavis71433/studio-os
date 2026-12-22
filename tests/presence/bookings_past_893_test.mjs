// ── Builder item 893: how a booking went can be said, seen and changed ──────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/bookings_past_893_test.mjs
//
// Home asked "Did …'s appointment happen?" and no screen had an answer to press: every past booking
// stayed Confirmed for good, a customer who never came was asked for a review the next day, and a
// no-show's deposit never read "kept". Real handlers on the shared in-memory PostgREST; every email
// is captured, never sent. Fake names only.
//   A  the past list: newest first, a page at a time, each booking once; a failed read says so
//   B  "They came" and "No-show": both words of a row change together, and can be changed again
//   C  two people at once, a double press, a lost answer: the answer is what is true
//   D  what can't be marked, and what is said when something fails
//   E  the question on Home: gone once answered, canceled or moved, and asked again after a move
//   F  the studio's Home knows which booking a question is about
//   G  the review email the day after: a No-show gets none, even one marked while the emails go out
//   H  the customer's record, the calendar link and the open times go by the mark
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
import { askServer } from './fresh_server.mjs';

const NOW = '2026-12-22T19:00:00.000Z';   // 11 AM on a Tuesday in Los Angeles
let restore = pinClock(NOW);
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('PUBLIC_API_BASE', 'https://api.example');
Deno.env.set('LINK_SECRET', 'test-link-root-0123456789abcdef');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const db = installFakePostgrest({ maxRows: 1000, unique: { presence_plan_notices: [['client_id', 'kind', 'period']], presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const pg = globalThis.fetch;
const emails = [], afterResponse = [];
let onSend = null, meddle = null;
globalThis.EdgeRuntime = { waitUntil: (p) => afterResponse.push(p) };
const quiet = async () => { while (afterResponse.length) await Promise.allSettled(afterResponse.splice(0)); };
const jres = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body || '{}')); emails.push({ to: [].concat(b.to)[0], subject: String(b.subject || '') }); if (onSend) onSend(); return jres({ id: `e${emails.length}` }); }
  if (u.startsWith('https://api.resend.com/')) return jres({ data: [] });
  if (u.includes('/rest/v1/rpc/rate_hit')) return jres(true);
  if (meddle) { const m = meddle; if (m.when(u, String(init.method || 'GET').toUpperCase())) { meddle = null; m.then(); } }
  return pg(url, init);
};
const P = '../../supabase/functions/presence';
const R = await import(`${P}/routes/booking.ts`);
const LC = await import(`${P}/commerce/lifecycle.ts`);
const WS = await import(`${P}/routes/workspace.ts`);
const NY = await import(`${P}/agency/needs_you.ts`);
const RA = await import(`${P}/lib/booking_review_asks.ts`);
const CAL = await import(`${P}/routes/calendar.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

const LA = 'America/Los_Angeles';
const SID = '5e000000-0000-4000-8000-000000000893', OTHER = '5e000000-0000-4000-8000-000000000894', CLIENT = 'c1000000-0000-4000-8000-000000000893';
const SITE = { id: SID, client_id: CLIENT, status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@salon.example', jwt: 'x' };
const idOf = (n) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// a moment as the database gives it back
const stamp = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
const at = (hours) => Date.parse(NOW) + hours * 3600_000;
const wall = (ms, tz) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms)).replace(' ', 'T');
const appt = (n, hours, over = {}) => { const tz = over.timezone || LA; return { id: idOf(n), site_id: SID, type_id: 'a1000000-0000-4000-8000-000000000893', type_name: 'Haircut', slot_start: stamp(at(hours)), slot_end: stamp(at(hours + 1)), slot_start_local: wall(at(hours), tz), duration_min: 60, timezone: tz, status: 'confirmed', source: 'website',
  customer_name: `Pat ${n}`, customer_email: `pat${n}@customer.example`, customer_phone: '', note: '', price_cents: 6000, canceled_at: null, created_at: stamp(at(-24 * 30)), updated_at: stamp(at(-24 * 30)), deposit_cents: null, deposit_state: '', deposit_told_at: null, ...over }; };
const paid = (over = {}) => ({ deposit_cents: 2000, deposit_state: 'paid', deposit_payment: 'pi_Fake893Paid000001', deposit_paid_at: stamp(at(-30)), deposit_told_at: stamp(at(-30)), ...over });
const HOURS = Array.from({ length: 7 }, () => [{ start: '08:00', end: '20:00' }]);
const world = (appts, over = {}) => { db.reset({
  presence_sites: [{ id: SID, client_id: CLIENT, status: 'live', edition: 'presence' }], clients: [{ id: CLIENT, name: 'Marlow Salon', email: 'owner@salon.example' }],
  presence_identity: [{ site_id: SID, business_name: 'Marlow Salon', email: 'owner@salon.example' }], presence_locations: [{ site_id: SID, timezone: LA }],
  presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: HOURS, closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 60, timezone: LA, auto_confirm: true }],
  presence_appointments: appts, presence_plan_notices: [], ...over }); emails.length = 0; };
const row = (n) => db.tables.presence_appointments.find((a) => a.id === idOf(n));
const read = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const past = async (from = '') => read(await R.handleBookingAppointments(new Request(`https://x.test/bookings/appointments?scope=past${from ? `&from=${encodeURIComponent(from)}` : ''}`), SITE, {}));
const mark = async (n, how, was, site = SITE) => read(await R.handleBookingMark(site, idOf(n), how, OWNER, {}, new Request('https://x.test/mark', { method: 'POST', ...(was === undefined ? {} : { body: JSON.stringify({ was }) }) })));
const muted = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

// ═══ A · the past list ═══
{
  // 47 that have been, three of them at one time across the edge of a page; one going on now; two to come; one held,
  // one whose deposit was never paid, one canceled with its deposit kept; one of another business
  const list = Array.from({ length: 47 }, (_, i) => appt(i + 1, -2 - i * 5));
  list[18].slot_start = list[17].slot_start; list[18].slot_start_local = list[17].slot_start_local; list[17].status = 'completed';   // two at once: more than one place, or one after a cancel
  list[19].slot_start = list[17].slot_start; list[19].slot_start_local = list[17].slot_start_local; list[19].status = 'no_show';
  world([...list, appt(60, -0.5, { customer_name: 'Here Now' }), appt(61, 3), appt(62, 30), appt(63, -0.2, { status: 'held', ...paid({ deposit_state: 'due' }) }),
    appt(64, -6, { status: 'canceled', ...paid({ deposit_state: 'released' }) }), appt(65, -7, { status: 'canceled', ...paid({ deposit_state: 'kept' }) }), appt(66, -8, { site_id: OTHER })]);
  const seen = [], sizes = [];
  let from = '', turns = 0, first = null, dates = [];
  do { const p = await past(from); first ||= p; const d = p.body?.data || {}; sizes.push((d.appointments || []).length); seen.push(...(d.appointments || []).map((a) => a.id)); dates.push(...(d.appointments || []).map((a) => Date.parse(a.slot_start))); from = d.next || ''; } while (from && ++turns < 9);
  ok('A1: a page at a time (20), with the way to the next one', first.status === 200 && first.body?.data?.scope === 'past' && sizes[0] === 20 && typeof first.body.data.next === 'string', JSON.stringify([sizes, first.body?.data?.next]));
  const three = [18, 19, 20].map((n) => seen.indexOf(idOf(n)));   // rows 1 to 20 are the first page: the three are on both sides of its edge
  ok('A2: every past booking once, across the pages, the ones at the same time too', seen.length === 49 && new Set(seen).size === 49 && Math.min(...three) < 20 && Math.max(...three) >= 20, `${seen.length} rows, ${new Set(seen).size} different, the three at ${three}`);
  ok('A3: newest first, the one going on now at the top', seen[0] === idOf(60) && dates.every((d, i) => !i || d <= dates[i - 1]));
  ok('A4: none still to come, none only held, none let go unpaid, none of another business', ![61, 62, 63, 64, 66].some((n) => seen.includes(idOf(n))));
  ok('A5: a canceled one is there, with what became of its deposit', seen.includes(idOf(65)));
  const row1 = first.body.data.appointments.find((a) => a.id === idOf(1));
  ok('A6: a row says when in the business’s own time, and never the payment’s own numbers', row1?.when === 'Tuesday, Dec 22 at 9:00 AM' && !('deposit_payment' in row1), JSON.stringify(row1));
  world([appt(1, -10, { timezone: 'Pacific/Honolulu' })]);
  ok('A7: …a business elsewhere reads its own day, not London’s and not the reader’s', (await past()).body?.data?.appointments?.[0]?.when === 'Monday, Dec 21 at 11:00 PM', JSON.stringify((await past()).body?.data?.appointments?.[0]?.when));
  db.fail.add('presence_appointments');
  const down = await muted(() => past());
  db.fail.clear();
  ok('A8: a read that fails says so, and is never an empty list', down.status >= 500 && !down.body?.data && /couldn’t read your past appointments/i.test(down.body?.message || ''), JSON.stringify(down.body));
  const odd = await past('yesterday|x');
  ok('A9: a made-up place in the list is refused, plainly', odd.status === 400 && /^[A-Z].*\.$/.test(odd.body?.message || ''), JSON.stringify(odd.body));
  world([]);
  const none = await past();
  ok('A10: a business with none yet hears "none", not an error', none.status === 200 && none.body.data.appointments.length === 0 && none.body.data.next === null);
}

// ═══ B · the two answers ═══
{
  world([appt(1, -3, paid()), appt(2, -3.5, { customer_name: '' }), appt(3, -0.25)]);
  let r = await mark(1, 'no_show', 'confirmed');
  ok('B1: No-show is saved, and the paid deposit reads kept in the same write', r.status === 200 && row(1).status === 'no_show' && row(1).deposit_state === 'kept' && db.writes('presence_appointments').length === 1, JSON.stringify([r.body, db.writes('presence_appointments').map((w) => w.body)]));
  ok('B2: the answer brings the row as it is now, and says what happened in words', r.body?.data?.appointment?.id === idOf(1) && r.body.data.appointment.status === 'no_show' && r.body.data.appointment.deposit_text === '$20 deposit kept' && r.body.data.message === 'Saved: Pat 1 didn’t come. Their $20 deposit is kept.', JSON.stringify(r.body?.data));
  r = await mark(1, 'complete', 'no_show');
  ok('B3: pressed by mistake: it can be changed, and the deposit reads paid again', r.status === 200 && row(1).status === 'completed' && row(1).deposit_state === 'paid' && r.body.data.appointment.deposit_text === '$20 deposit paid' && r.body.data.message === 'Saved: Pat 1 came.', JSON.stringify(r.body?.data));
  await muted(() => import(`${P}/commerce/deposits.ts`).then((d) => d.runDepositHolds(20, Date.parse(NOW))));
  ok('B4: …and that never sends them the confirmation again', emails.length === 0);
  r = await mark(2, 'complete', 'confirmed');
  ok('B5: a booking with no name is said without one', r.body?.data?.message === 'Saved: they came.', r.body?.data?.message);
  r = await mark(3, 'complete', 'confirmed');
  ok('B6: a customer who is here now can be marked as soon as it starts', r.status === 200 && row(3).status === 'completed');
  await quiet();
  ok('B7: neither press sends anyone anything', emails.length === 0, JSON.stringify(emails));
  // told_at never written (the confirmation failed, and the sweep hasn't tried again): the way back must not send it now
  world([appt(1, -3, paid({ deposit_state: 'kept', deposit_told_at: null })), ]); row(1).status = 'no_show';
  await mark(1, 'complete', 'no_show');
  await muted(() => import(`${P}/commerce/deposits.ts`).then((d) => d.runDepositHolds(20, Date.parse(NOW))));
  await quiet();
  ok('B8: …not even when their confirmation never went at the time', emails.length === 0 && row(1).deposit_state === 'paid', JSON.stringify(emails));
  // a deposit already given back stays given back, whatever is pressed
  world([appt(1, -3, paid({ deposit_state: 'refunded' }))]);
  r = await mark(1, 'no_show', 'confirmed');
  ok('B9: a deposit you gave back stays given back', row(1).status === 'no_show' && row(1).deposit_state === 'refunded' && r.body?.data?.message === 'Saved: Pat 1 didn’t come.', JSON.stringify([row(1).deposit_state, r.body?.data?.message]));
  world([appt(1, -24 * 300)]);
  r = await mark(1, 'no_show', 'confirmed');
  ok('B10: there is no last day to say it: one from ten months ago is taken', r.status === 200 && row(1).status === 'no_show');
  world([appt(1, -5, { status: 'pending' })]);
  r = await mark(1, 'complete', 'pending');
  ok('B11: one you never confirmed can still be marked: they may have come', r.status === 200 && row(1).status === 'completed');
}

// ═══ C · two at once, twice, and an answer that was lost ═══
{
  world([appt(1, -3, paid())]);
  await mark(1, 'no_show', 'confirmed');
  const writes = db.writes('presence_appointments').length;
  let r = await mark(1, 'no_show', 'confirmed');
  ok('C1: pressed twice, or again after a lost answer: the same yes, and nothing written twice', r.status === 200 && r.body?.data?.appointment?.status === 'no_show' && db.writes('presence_appointments').length === writes, JSON.stringify(r.body));
  r = await mark(1, 'complete', 'confirmed');
  ok('C2: someone else said No-show meanwhile: this press doesn’t undo it unseen, and shows what is true', r.status === 409 && r.body?.error === 'changed' && row(1).status === 'no_show' && r.body?.data?.appointment?.status === 'no_show' && /no-show/i.test(r.body?.message || ''), JSON.stringify(r.body));
  r = await mark(1, 'complete', 'no_show');
  ok('C3: …and pressed again, knowing it, it changes', r.status === 200 && row(1).status === 'completed' && row(1).deposit_state === 'paid');
  // both at the very same moment: the other one's answer lands between this one's look and its save
  world([appt(1, -3, paid())]);
  meddle = { when: (u, m) => m === 'PATCH' && u.includes('presence_appointments'), then: () => Object.assign(row(1), { status: 'completed' }) };
  r = await mark(1, 'no_show', 'confirmed');
  ok('C4: at the same moment, the first one stands, and the second is told', r.status === 409 && row(1).status === 'completed' && row(1).deposit_state === 'paid' && r.body?.data?.appointment?.status === 'completed', JSON.stringify([r.body, row(1).status, row(1).deposit_state]));
  world([appt(1, -3, paid())]);
  meddle = { when: (u, m) => m === 'PATCH' && u.includes('presence_appointments'), then: () => Object.assign(row(1), { deposit_state: 'refunded' }) };
  r = await mark(1, 'no_show', 'confirmed');
  ok('C5: a refund landing at that moment is never written over with "kept"', row(1).deposit_state === 'refunded', JSON.stringify([r.body, row(1).deposit_state]));
  // an older half-done one: marked, but the deposit's word never followed
  world([appt(1, -3, { status: 'no_show', ...paid() })]);
  r = await mark(1, 'no_show', 'no_show');
  ok('C6: a no-show whose deposit still read paid is put right by the same press', r.status === 200 && row(1).deposit_state === 'kept' && r.body?.data?.appointment?.deposit_text === '$20 deposit kept');
}

// ═══ D · what can't be marked, and what is said when it fails ═══
{
  world([appt(1, 2), appt(2, -3, { status: 'canceled' }), appt(3, -0.2, { status: 'held', ...paid({ deposit_state: 'due' }) }), appt(4, -3, { site_id: OTHER }), appt(5, -3)]);
  const soon = await mark(1, 'no_show', 'confirmed'), off = await mark(2, 'complete', 'canceled'), held = await mark(3, 'complete', 'held'), theirs = await mark(4, 'complete', 'confirmed');
  ok('D1: one still to come can’t be marked yet, and it says when', soon.status === 409 && row(1).status === 'confirmed' && /still to come/i.test(soon.body?.message || ''), JSON.stringify(soon.body));
  ok('D2: a canceled one never can', off.status === 409 && row(2).status === 'canceled' && /canceled/i.test(off.body?.message || ''), JSON.stringify(off.body));
  ok('D3: nor a time only held for its deposit', held.status === 409 && row(3).status === 'held' && /deposit/i.test(held.body?.message || ''), JSON.stringify(held.body));
  ok('D4: nor another business’s booking, which isn’t even said to be there', theirs.status === 404 && row(4).status === 'confirmed' && !theirs.body?.data, JSON.stringify(theirs.body));
  db.failMethod.set('presence_appointments', 'PATCH');
  const unsaved = await muted(() => mark(5, 'no_show', 'confirmed'));
  db.failMethod.clear();
  ok('D5: a save that fails says so in plain words: no code, no database', unsaved.status >= 500 && row(5).status === 'confirmed' && /didn’t save/i.test(unsaved.body?.message || '') && !/database|0100|_/.test(unsaved.body?.message || ''), JSON.stringify(unsaved.body));
  db.fail.add('presence_appointments');
  const blind = await muted(() => mark(5, 'no_show', 'confirmed'));
  db.fail.clear();
  ok('D6: a look that fails is never "no such booking"', blind.status >= 500 && blind.status !== 404 && /couldn’t/i.test(blind.body?.message || ''), JSON.stringify(blind.body));
}

// ═══ E · the question on Home ═══
const asks = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'booking_followup');
const feed = async (principal = { kind: 'operator', userId: 'op-1', email: 'ops@example.com' }) => ((await (await WS.handlePortalFeed('', SITE, principal, {})).json()).data?.notices || []).filter((n) => n.kind === 'booking_followup');
{
  world([appt(1, -3), appt(2, -4), appt(3, -5), appt(4, -6, { status: 'pending' })]);
  await muted(() => LC.runBookingFollowups(50));
  const q = (await feed()).find((n) => n.period === `noshow:${idOf(1)}`);
  ok('E1: the question is asked once per booking that has been, and names the two answers', asks().length === 3 && /They came/.test(q?.body || '') && /No-show/.test(q?.body || '') && !/Mark it done/.test(q?.body || ''), JSON.stringify(q));
  ok('E2: …its words open Past appointments', q?.href === '/presence.html#bookings-past', q?.href);
  await mark(1, 'complete', 'confirmed'); await quiet();
  ok('E3: answered: it leaves Home, the bell and the Inbox', !(await feed()).some((n) => n.period === `noshow:${idOf(1)}`) && asks().find((n) => n.period === `noshow:${idOf(1)}`)?.status === 'dismissed');
  // canceled or taken off without its question being cleared (the clearing save failed)
  row(2).status = 'canceled'; db.tables.presence_appointments = db.tables.presence_appointments.filter((a) => a.id !== idOf(3));
  await muted(() => LC.runBookingFollowups(50));
  ok('E4: a canceled booking never asks, nor one that is no longer kept', (await feed()).length === 0, JSON.stringify(await feed()));
  ok('E5: …and their old questions are cleared for good', asks().every((n) => n.status === 'dismissed'));
}
{
  // it was moved to a new day after its first one had passed: no question now, and one after the new time
  world([appt(1, -3)]);
  await muted(() => LC.runBookingFollowups(50));
  const slot = wall(at(24), LA);
  const mv = await read(await R.handleOwnerBookingMove(new Request('https://x.test/move', { method: 'POST', body: JSON.stringify({ slot, tell: false }) }), SITE, idOf(1), OWNER, {}));
  await quiet();
  ok('E6: a booking moved to a new day doesn’t ask about the old one', mv.status === 200 && (await feed()).length === 0, JSON.stringify([mv.body, await feed()]));
  restore(); restore = pinClock(new Date(at(27)).toISOString());
  await muted(() => LC.runBookingFollowups(50));
  ok('E7: …and asks once the new time has passed', (await feed()).length === 1, JSON.stringify(asks().map((n) => [n.period, n.status])));
  restore(); restore = pinClock(NOW);
}
{
  world([appt(1, -3)]);
  await muted(() => LC.runBookingFollowups(50));
  db.fail.add('presence_appointments');
  const kept = await muted(() => feed());
  db.fail.clear();
  ok('E8: when the bookings can’t be read, the question stays: a failed read is never "answered"', kept.length === 1);
}

// ═══ F · the studio's own Home ═══
{
  const notice = { id: 'd0000000-0000-4000-8000-000000000001', kind: 'booking_followup', period: `noshow:${idOf(1)}`, headline: 'Did Pat 1’s appointment happen?', body: 'Haircut on Tue, Dec 22 at 8:00 AM.', href: '/presence.html#bookings-past', tier: 'needs_you' };
  const rows = NY.buildNeedsYou({ nowIso: NOW, today: '2026-12-22', links: [], clientNames: {}, own: { site_id: SID, enquiries: [], messages: [], notices: [notice, { ...notice, id: 'd0000000-0000-4000-8000-000000000002', kind: 'reminder_email_failed', period: 'x', headline: 'A reminder didn’t send' }], deals: {} } });
  const r = rows.find((x) => x.name === notice.headline), o = rows.find((x) => x.name === 'A reminder didn’t send');
  ok('F1: the row says which booking it asks about, so Home can answer it there', r?.booking === idOf(1), JSON.stringify(r));
  ok('F2: …and no other row does', !!o && !('booking' in o), JSON.stringify(o));
}

// ═══ G · the review email the day after ═══
{
  const asking = { presence_sales_templates: [{ site_id: SID, kind: 'proposal', name: RESERVED_NAMES.bookingOptions, deleted_at: null, updated_at: stamp(at(-99)), body: JSON.stringify({ self_manage: true, review_asks: true }) }] };
  world([appt(1, -20), appt(2, -21), appt(3, -22)], asking);
  await mark(2, 'no_show', 'confirmed'); await mark(3, 'complete', 'confirmed'); await quiet();
  await RA.runBookingReviewAsks(20, Date.parse(NOW));
  ok('G1: marked No-show in time: no review email; marked "They came", or not marked at all: one, as the switch says', emails.map((m) => m.to).sort().join() === 'pat1@customer.example,pat3@customer.example', JSON.stringify(emails));
  // marked while the emails are going out: the second one's No-show lands as the first one's email goes
  world([appt(1, -20.5), appt(2, -20)], asking);
  onSend = () => { row(2).status = 'no_show'; };
  await RA.runBookingReviewAsks(20, Date.parse(NOW));
  onSend = null;
  ok('G2: marked No-show while the emails are going out: that one still isn’t asked', emails.length === 1 && emails[0].to === 'pat1@customer.example', JSON.stringify(emails));
  await mark(2, 'complete', 'no_show');
  await RA.runBookingReviewAsks(20, Date.parse(NOW));
  ok('G3: …and put back to "They came" the same day, they are asked after all', emails.length === 2 && emails[1].to === 'pat2@customer.example', JSON.stringify(emails));
}

// ═══ H · everywhere else a booking shows ═══
{
  // the calendar link the owner's own calendar app reads
  const token = 'a'.repeat(40);
  world([appt(1, -3, { status: 'completed' }), appt(2, -5, { status: 'no_show' }), appt(3, 5), appt(4, -7, { status: 'canceled' })], { presence_sales_templates: [{ id: 'e0000000-0000-4000-8000-000000000001', site_id: SID, kind: 'proposal', name: RESERVED_NAMES.calendarFeed, deleted_at: null, body: JSON.stringify({ token, user_id: 'u-owner' }) }] });
  const ics = await (await CAL.handleCalendarFeed(token)).text();
  ok('H1: a marked booking stays on the calendar it was on; a no-show says so; a canceled one is off it', /Haircut — Pat 1\r\n/.test(ics) && /Haircut — Pat 2 \(no-show\)/.test(ics) && /Pat 3/.test(ics) && !/Pat 4/.test(ics), ics.split('\r\n').filter((l) => /^SUMMARY/.test(l)).join(' | '));
  // the open times: a customer marked "They came" who is still in the chair keeps their hour; a no-show's is free
  const slots = async () => (await read(await R.handleBookingSlots(new Request(`https://x.test/book/slots?type=a1000000-0000-4000-8000-000000000893&date=2026-12-22`), SID, {}))).body?.data?.slots || [];
  const TYPES = { presence_appointment_types: [{ id: 'a1000000-0000-4000-8000-000000000893', site_id: SID, name: 'Haircut', duration_min: 30, price_cents: 6000, description: '', active: true, sort_order: 0, deleted_at: null }] };
  world([appt(1, -0.25)], TYPES);   // 10:45 to 11:45, and it is 11:00
  const before = await slots();
  await mark(1, 'complete', 'confirmed');
  const came = await slots();
  await mark(1, 'no_show', 'completed');
  const missed = await slots();
  ok('H2: marked "They came" while they are still here: their time isn’t offered to someone else', !before.includes('2026-12-22T11:30') && !came.includes('2026-12-22T11:30') && came.includes('2026-12-22T12:00'), JSON.stringify([before.slice(0, 3), came.slice(0, 3)]));
  ok('H3: a no-show’s time is free again', missed.includes('2026-12-22T11:30'), JSON.stringify(missed.slice(0, 3)));
}
{
  // the customer's record: how it went, and what became of the deposit (it was never on an invoice: it is paid
  // straight into the business's own Stripe, so the record and the Bookings row are where it is written)
  const BP = await import(`${P}/lib/booking_past.ts`);
  const line = (over) => BP.bookingLine(appt(1, -3, over));
  const said = [{}, { status: 'completed' }, { status: 'completed', ...paid() }, { status: 'no_show', ...paid({ deposit_state: 'kept' }) }, { status: 'canceled', ...paid({ deposit_state: 'refunded' }) }, { status: 'canceled' }, { status: 'canceled', ...paid({ deposit_state: 'released' }) }].map(line);
  ok('H4: the customer’s record says how it went and what became of the deposit', JSON.stringify(said) === JSON.stringify(['Booked: Haircut · 2026-12-22 08:00', 'Booked: Haircut · 2026-12-22 08:00 · They came', 'Booked: Haircut · 2026-12-22 08:00 · They came · $20 deposit paid',
    'Booked: Haircut · 2026-12-22 08:00 · No-show · $20 deposit kept', 'Canceled: Haircut · 2026-12-22 08:00 · $20 deposit refunded', '', '']), JSON.stringify(said));
  // and the spreadsheets people keep: the client's pack, and the copy of what is kept about one person
  const HP = await import(`${P}/lib/handover_pack.ts`), PC = await import(`${P}/lib/person_copy.ts`);
  const all = ['pending', 'confirmed', 'completed', 'no_show', 'canceled', 'held'].map((status, i) => appt(i + 1, -3 - i, { status }));
  const pack = HP.customerCsvs({ submissions: [], appointments: all, reviews: [] }).find((f) => /bookings/.test(f.name)).text;
  const copy = new TextDecoder().decode(PC.copyFiles({ business: 'Marlow Salon', made: NOW, name: 'Pat 1', email: 'pat1@customer.example', emails: [], phone: '', contact: null, bookings: all, doNotEmail: null, more: false,
    ...Object.fromEntries(['merged', 'enquiries', 'deletedEnquiries', 'reviews', 'sentEmails', 'heldEmails', 'newsletters', 'threads', 'outbox', 'timeline', 'todos', 'deals', 'dealNotes', 'invoices', 'agreements', 'signing', 'surveys', 'reviewAsks'].map((k) => [k, []])) }).find((f) => /booking/i.test(f.name)).data);
  const words = ['Not confirmed', 'Confirmed', 'Came', 'No-show', 'Canceled', 'Waiting for the deposit'];
  ok('H5: a spreadsheet says it in the same words, never no_show', words.every((w) => pack.includes(`,${w},`) && copy.includes(`,${w},`)) && !/no_show|completed/.test(pack + copy), pack);
}

// ═══ I · through the front door: the router hands on what the page showed when the button was pressed ═══
// Without it a page that still said Confirmed turned somebody else's No-show into They came.
{
  const OWNER_ID = '0e000000-0000-4000-8000-000000000893';
  const [r] = await askServer([{ route: `/bookings/appointments/${idOf(1)}/complete`, method: 'POST', jwt: 'jwt-owner', body: { was: 'confirmed' } }], {
    at: NOW, users: { 'jwt-owner': { id: OWNER_ID, email: 'owner@salon.example' } }, ownSite: { 'jwt-owner': SID },
    tables: { memberships: [], tenants: [], clients: [{ id: CLIENT, name: 'Marlow Salon', email: 'owner@salon.example', user_id: OWNER_ID }], presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', plan: 'studio_os' }],
      presence_sites: [{ id: SID, client_id: CLIENT, status: 'live', edition: 'presence' }], presence_identity: [{ site_id: SID, business_name: 'Marlow Salon' }], presence_locations: [{ site_id: SID, timezone: LA }],
      presence_appointments: [appt(1, -3, { status: 'no_show' })], presence_plan_notices: [] } });
  ok('I1: a page that still said Confirmed is told it is a No-show already, and nothing changes', r.status === 409 && r.body?.error === 'changed' && r.tables?.presence_appointments?.[0]?.status === 'no_show', JSON.stringify([r.status, r.body, r.error]));
}

const failed = results.filter((p) => !p).length;
console.log(`\n════ PAST BOOKINGS (builder item 893): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
restore();
if (failed) Deno.exit(1);
