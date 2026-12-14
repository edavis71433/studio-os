// ── Builder item 494: a review ask the day after a booking, and one reminder ───────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_review_asks_494_test.mjs
//
// Behind the switch in the booking options, the day after a confirmed booking (in the daytime where
// the business is) the customer gets the hand-sent ask's email, once; three days later, one
// reminder if the link in it was never opened. The link is the server's own, signed, and notes the
// open before going on to the review. Every email is captured here, never sent. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const ASK_AT = '2026-12-07T19:00:00.000Z';   // 11 AM in Los Angeles, the day after a Dec 6 booking
let restore = pinClock(ASK_AT);
const moveClock = (iso) => { restore(); restore = pinClock(iso); };
Deno.env.set('LINK_SECRET', 'test-link-root-0123456789abcdef');
Deno.env.set('RESEND_KEY', 're_test');
Deno.env.set('APP_URL', 'https://app.studio.example');
const db = installFakePostgrest({});
// the email service: every email is captured here, taken, and never sent
const sent = [], monthsSpent = [];
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body || '{}')); sent.push({ to: Array.isArray(b.to) ? b.to[0] : b.to, subject: String(b.subject || ''), html: String(b.html || '') }); return new Response(JSON.stringify({ id: 'e' + sent.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/domains')) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  // the limiter counts every month it hands out, by bucket
  if (new URL(u).pathname === '/rest/v1/rpc/rate_hit') { const b = JSON.parse(String(init.body || '{}')); monthsSpent.push(String(b.p_bucket || '')); return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return pg(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/booking_review_asks.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

// ═══ 1. the pure rules ═══
{
  const now = Date.parse(ASK_AT);
  const appt = (over) => ({ slot_start: '2026-12-06T22:00:00Z', timezone: 'America/Los_Angeles', status: 'confirmed', canceled_at: null, customer_email: 'jo@customer.example', ...over });
  ok('the day after a confirmed booking, where the business is, it is due', B.bookingAskDue(appt({}), now));
  ok('…and the day after that, so a missed day still asks once', B.bookingAskDue(appt({ slot_start: '2026-12-05T22:00:00Z' }), now));
  ok('not the same day, not one still to come, not three days on', !B.bookingAskDue(appt({ slot_start: '2026-12-07T17:00:00Z' }), now) && !B.bookingAskDue(appt({ slot_start: '2026-12-08T17:00:00Z' }), now) && !B.bookingAskDue(appt({ slot_start: '2026-12-04T22:00:00Z' }), now));
  ok('never a canceled, pending or email-less booking', !B.bookingAskDue(appt({ canceled_at: '2026-12-06T10:00:00Z' }), now) && !B.bookingAskDue(appt({ status: 'pending' }), now) && !B.bookingAskDue(appt({ customer_email: '' }), now));
  ok('its day is the business’s: 10 PM Pacific on Dec 6 is Dec 7 in UTC, still Dec 6 there', B.localDay(Date.parse('2026-12-07T06:00:00Z'), 'America/Los_Angeles') === '2026-12-06');
  const asked = '2026-12-01T19:00:00Z';
  ok('a reminder 3 to 10 days after the ask, only if unopened and not yet sent', B.reminderDue(asked, Date.parse('2026-12-04T19:00:00Z'), false, false) && !B.reminderDue(asked, Date.parse('2026-12-03T19:00:00Z'), false, false)
    && !B.reminderDue(asked, Date.parse('2026-12-12T19:00:00Z'), false, false) && !B.reminderDue(asked, Date.parse('2026-12-05T19:00:00Z'), true, false) && !B.reminderDue(asked, Date.parse('2026-12-05T19:00:00Z'), false, true));
}

// ═══ 2. the link ═══
const A1 = 'a1a1a1a1-0000-4000-8000-000000000001';
{
  const t = await B.askToken(A1);
  ok('a signed link reads back as its booking; a changed one is refused', await B.readAskToken(t) === A1 && await B.readAskToken(t.slice(0, -1) + (t.endsWith('0') ? '1' : '0')) === null && await B.readAskToken('nonsense') === null);
}

// ═══ 3. the run ═══
{
  const S1 = '11111111-1111-4111-8111-111111111111', S2 = '22222222-2222-4222-8222-222222222222', OWNER1 = 'c1c1c1c1-0000-4000-8000-000000000001', OWNER2 = 'c2c2c2c2-0000-4000-8000-000000000002';
  const A2 = 'a2a2a2a2-0000-4000-8000-000000000002', A3 = 'a3a3a3a3-0000-4000-8000-000000000003', A4 = 'a4a4a4a4-0000-4000-8000-000000000004';
  const opts = (site, on) => ({ site_id: site, kind: 'proposal', name: RESERVED_NAMES.bookingOptions, deleted_at: null, updated_at: '2026-12-01T00:00:00Z', body: JSON.stringify({ self_manage: true, review_asks: on }) });
  const appt = (id, site, over) => ({ id, site_id: site, slot_start: '2026-12-06T22:00:00Z', timezone: 'America/Los_Angeles', status: 'confirmed', canceled_at: null, customer_name: 'Jo Rivera', customer_email: `${id.slice(0, 4)}@customer.example`, ...over });
  db.reset({
    presence_sales_templates: [opts(S1, true), opts(S2, false)],
    presence_sites: [{ id: S1, client_id: OWNER1 }, { id: S2, client_id: OWNER2 }],
    presence_appointments: [appt(A1, S1, {}), appt(A2, S1, { canceled_at: '2026-12-06T12:00:00Z' }), appt(A3, S2, {}), appt(A4, S1, { status: 'pending' })],
    presence_identity: [{ site_id: S1, business_name: 'Bread & Butter', email: 'owner@bread.example' }],
    presence_plan_notices: [],
  });
  const mail = () => sent;
  const r1 = await B.runBookingReviewAsks(20, Date.parse(ASK_AT));
  const m1 = mail();
  ok('the switch on, the day after: one ask, to the confirmed booking’s customer only', r1.asked === 1 && m1.length === 1 && m1[0].to === 'a1a1@customer.example' && /How was your experience with Bread &amp; Butter\?|How was your experience with Bread & Butter\?/.test(m1[0].subject), JSON.stringify(r1) + JSON.stringify(m1.map((x) => [x.to, x.subject])));
  ok('…its button is the server’s signed link', /\/functions\/v1\/presence\/review-ask\?t=a1a1a1a1-0000-4000-8000-000000000001\.[0-9a-f]{32}/.test(m1[0].html));
  ok('…and its ledger row is written', db.tables.presence_plan_notices.some((n) => n.period === B.askPeriod(A1) && n.client_id === OWNER1));
  const r2 = await B.runBookingReviewAsks(20, Date.parse(ASK_AT));
  ok('a second run sends nothing more', r2.asked === 0 && r2.reminded === 0 && mail().length === 1);

  // at night where the business is, nothing goes
  db.tables.presence_appointments.push(appt('a5a5a5a5-0000-4000-8000-000000000005', S1, {}));
  const night = await B.runBookingReviewAsks(20, Date.parse('2026-12-08T07:00:00Z'));   // 11 PM Dec 7 there
  ok('at night where the business is, it waits for the morning', night.asked === 0 && mail().length === 1);

  // four days on, the link never opened: one reminder
  // item 730: the reminder is built from the mark that the ask really went (B.sentPeriod)
  for (const n of db.tables.presence_plan_notices) if (n.period === B.askPeriod(A1) || n.period === B.sentPeriod(A1)) n.created_at = ASK_AT;
  const later = '2026-12-11T19:00:00.000Z';
  moveClock(later);
  const r3 = await B.runBookingReviewAsks(20, Date.parse(later));
  const m3 = mail();
  ok('four days on and never opened: one reminder', r3.reminded === 1 && m3.length === 2 && m3[1].to === 'a1a1@customer.example' && /A quick reminder from Bread/.test(m3[1].subject) && /We won’t ask again/.test(m3[1].html), JSON.stringify(r3));
  const r4 = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('…and only one', r4.reminded === 0 && mail().length === 2);

  // a link opened before its reminder: no reminder
  const A6 = 'a6a6a6a6-0000-4000-8000-000000000006';
  db.tables.presence_appointments.push(appt(A6, S1, { slot_start: '2026-12-10T22:00:00Z' }));
  const r5 = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('the next day’s booking is asked', r5.asked === 1 && mail().length === 3);
  const t6 = await B.askToken(A6);
  const res = await B.handleReviewAskOpen(new Request(`https://fn.test/functions/v1/presence/review-ask?t=${t6}`), {});
  ok('opening the link notes it and goes on to the review page', res.status === 302 && /review\.html\?site=11111111-1111-4111-8111-111111111111/.test(res.headers.get('Location') || '') && db.tables.presence_plan_notices.some((n) => n.period === B.openPeriod(A6)), String(res.headers.get('Location')));
  const bad = await B.handleReviewAskOpen(new Request('https://fn.test/functions/v1/presence/review-ask?t=nope'), {});
  ok('a link that isn’t one of ours is a plain 404', bad.status === 404);
  for (const n of db.tables.presence_plan_notices) if (n.period === B.askPeriod(A6) || n.period === B.sentPeriod(A6)) n.created_at = later;
  const later2 = '2026-12-15T19:00:00.000Z';
  moveClock(later2);
  const r6 = await B.runBookingReviewAsks(20, Date.parse(later2));
  ok('an opened link gets no reminder', r6.reminded === 0 && mail().length === 3, JSON.stringify(r6));

  // builder item 638's rule: someone who opted out of this business gets nothing, and their month isn't spent
  const A8 = 'a8a8a8a8-0000-4000-8000-000000000008';
  db.tables.presence_appointments.push(appt(A8, S1, { slot_start: '2026-12-14T21:00:00Z' }));
  db.tables.suppressed_emails = [{ email: 'a8a8@customer.example', reason: 'opt_out', scope: S1 }];
  const spentBefore = monthsSpent.length, mailBefore = mail().length;
  const r8 = await B.runBookingReviewAsks(20, Date.parse(later2));
  ok('a customer who opted out gets no ask, and no month is spent on them', r8.asked === 0 && mail().length === mailBefore && monthsSpent.length === spentBefore && db.tables.presence_plan_notices.some((n) => n.period === B.askPeriod(A8)), JSON.stringify({ r8, spent: monthsSpent.length - spentBefore }));
  db.tables.suppressed_emails = [];

  // switch off: nothing at all
  db.tables.presence_sales_templates = [opts(S1, false), opts(S2, false)];
  db.tables.presence_appointments.push(appt('a7a7a7a7-0000-4000-8000-000000000007', S1, { slot_start: '2026-12-14T22:00:00Z' }));
  const r7 = await B.runBookingReviewAsks(20, Date.parse(later2));
  ok('with the switch off, no ask and no reminder', r7.asked === 0 && r7.reminded === 0 && mail().length === 3);
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ REVIEW ASKS AFTER A BOOKING, ITEM 494: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
