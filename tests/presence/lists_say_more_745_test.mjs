// ── Builder item 745: lists cut at a fixed number say so, and their counts are the whole ──
//   deno run --allow-read --allow-env tests/presence/lists_say_more_745_test.mjs
//
// Dec 13 review, root cause R4b (reports 22 #18, L14 #15e, L16 #13, 26 #13, 01 #12c; 00-all-findings.md
// F490, F502, F513, F383, F433): the owner's Bookings list stopped at 100 with its "waiting for you"
// count taken from those 100; the reviews list's counts and average stopped at 300. Now a full list
// asks the database for the whole count, averages every approved review, and answers how many more
// there are, which the pages say ("And 20 more after these."). The client bell lists the same 100 it
// counts, and the photo and file pickers and Compare's list say when they leave older ones out
// (page lines, held by the browser specs and needs_you_one_list_test).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-13T21:00:00.000Z';
pinClock(NOW);
const db = installFakePostgrest({ maxRows: 1000 });
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const P = '../../supabase/functions/presence';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const idOf = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const SITE = { id: uuid('a'), client_id: uuid('b') };
const inHours = (h) => new Date(Date.parse(NOW) + h * 3600_000).toISOString();

// ═══ the owner's Bookings list ═══
{
  const { handleBookingAppointments } = await import(`${P}/routes/booking.ts`);
  // 120 to come: the first 100 all confirmed, then 20 waiting to be confirmed
  const appts = Array.from({ length: 120 }, (_, i) => ({ id: idOf(i), site_id: SITE.id, type_name: 'Cut', slot_start: inHours(i + 1), slot_start_local: inHours(i + 1).slice(0, 16), duration_min: 30, timezone: 'America/Los_Angeles', status: i < 100 ? 'confirmed' : 'pending', customer_name: `Guest ${i}`, created_at: NOW }));
  db.reset({ presence_appointments: appts });
  const res = await quiet(() => handleBookingAppointments(new Request('https://x.test/bookings/appointments'), SITE, {}));
  const b = (await res.json()).data || {};
  ok('Bookings: the list still shows the next 100', res.status === 200 && b.appointments?.length === 100);
  ok('Bookings: the 20 waiting for you past the first 100 are counted, not 0', b.pending === 20, JSON.stringify({ pending: b.pending }));
  ok('Bookings: …and the answer says 20 more come after these', b.more === 20, JSON.stringify({ more: b.more }));
  db.reset({ presence_appointments: appts.slice(0, 12) });
  const small = (await (await quiet(() => handleBookingAppointments(new Request('https://x.test/bookings/appointments'), SITE, {}))).json()).data || {};
  ok('Bookings: a list that fits asks nothing more and says no more', small.appointments?.length === 12 && small.more === 0 && !db.log.some((l) => l.method === 'HEAD'));
}

// ═══ the reviews list ═══
{
  const { handleReviewsList } = await import(`${P}/routes/reviews.ts`);
  // 350 reviews: the newest 300 are fives, the 50 oldest approved are ones
  const reviews = Array.from({ length: 350 }, (_, i) => ({ id: idOf(1000 + i), site_id: SITE.id, reviewer_name: `R ${i}`, rating: i < 300 ? 5 : 1, body: 'Fine', status: i % 10 === 0 && i < 300 ? 'pending' : 'approved', source: 'site', created_at: new Date(Date.parse(NOW) - i * 60_000).toISOString() }));
  db.reset({ presence_reviews: reviews });
  const res = await quiet(() => handleReviewsList(new Request('https://x.test/reviews'), SITE, {}));
  const d = (await res.json()).data || {};
  const approvedAll = reviews.filter((r) => r.status === 'approved');
  const avg = Math.round((approvedAll.reduce((a, r) => a + r.rating, 0) / approvedAll.length) * 10) / 10;
  ok('reviews: the list still shows the newest 300', res.status === 200 && d.reviews?.length === 300);
  ok('reviews: the counts are the whole, not the 300 shown', d.counts?.approved === approvedAll.length && d.counts?.pending === 30 && d.more === 50, JSON.stringify([d.counts, d.more]));
  ok('reviews: the average takes every approved review, the older ones too', d.aggregate?.average === avg && d.aggregate?.count === approvedAll.length, JSON.stringify([d.aggregate, avg]));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ LISTS SAY MORE (builder item 745): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
