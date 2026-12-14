// ── Builder item 730: review asks after a booking do what the owner expects ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_review_asks_730_test.mjs
//
// Review Dec 13, L04 #2: a booking the owner marked Complete was never asked, and the read took only
// "confirmed". L04 #3: the reminder went to customers whose ask never went (refused, or asked in the
// last 30 days, or a failed send), under "We won't ask again"; and a failed read of who opened the
// link read as "nobody did". Every email is captured here, never sent. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const ASK_AT = '2026-12-07T19:00:00.000Z';   // 11 AM in Los Angeles, the day after a Dec 6 booking
let restore = pinClock(ASK_AT);
const moveClock = (iso) => { restore(); restore = pinClock(iso); };
Deno.env.set('LINK_SECRET', 'test-link-root-0123456789abcdef');
Deno.env.set('RESEND_KEY', 're_test');
Deno.env.set('APP_URL', 'https://app.studio.example');
Deno.env.set('PUBLIC_API_BASE', 'https://api.studio.example');   // builder item 760: the review link names the server's public address
const db = installFakePostgrest({});
const sent = [];
let monthUsed = new Set(), failOpenRead = false;
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { const b = JSON.parse(String(init.body || '{}')); sent.push({ to: Array.isArray(b.to) ? b.to[0] : b.to, subject: String(b.subject || ''), html: String(b.html || '') }); return new Response(JSON.stringify({ id: 'e' + sent.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/domains')) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  // the once-a-month limit: a bucket is allowed once
  if (new URL(u).pathname === '/rest/v1/rpc/rate_hit') { const b = String(JSON.parse(String(init.body || '{}')).p_bucket || ''); const first = !monthUsed.has(b); monthUsed.add(b); return new Response(first ? 'true' : 'false', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  // a failed read of the opened and reminded marks
  if (failOpenRead && /presence_plan_notices/.test(u) && /bookreview-open|bookreview2/.test(decodeURIComponent(u)) && (!init.method || init.method === 'GET')) return new Response('{"message":"timeout"}', { status: 500 });
  return pg(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/booking_review_asks.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);
const S1 = '11111111-1111-4111-8111-111111111111', OWNER1 = 'c1c1c1c1-0000-4000-8000-000000000001';
const id = (n) => `a${n}a${n}a${n}a${n}-0000-4000-8000-00000000000${n}`;
const appt = (n, over) => ({ id: id(n), site_id: S1, slot_start: '2026-12-06T22:00:00Z', timezone: 'America/Los_Angeles', status: 'confirmed', canceled_at: null, customer_name: 'Jo Rivera', customer_email: `c${n}@customer.example`, ...over });
const fresh = (appts) => {
  db.reset({
    presence_sales_templates: [{ site_id: S1, kind: 'proposal', name: RESERVED_NAMES.bookingOptions, deleted_at: null, updated_at: '2026-12-01T00:00:00Z', body: JSON.stringify({ self_manage: true, review_asks: true }) }],
    presence_sites: [{ id: S1, client_id: OWNER1 }],
    presence_appointments: appts,
    presence_identity: [{ site_id: S1, business_name: 'Bread & Butter', email: 'owner@bread.example' }],
    presence_plan_notices: [],
  });
  sent.length = 0; monthUsed = new Set(); failOpenRead = false;
};
const now = Date.parse(ASK_AT);

// ═══ L04 #2: Complete is asked, No-show never ═══
{
  ok('L04 #2: a booking the owner marked Complete is due its ask', B.bookingAskDue(appt(1, { status: 'completed' }), now));
  ok('L04 #2: one marked No-show never is', !B.bookingAskDue(appt(1, { status: 'no_show' }), now));
  moveClock(ASK_AT);
  fresh([appt(1, { status: 'completed' }), appt(2, { status: 'no_show' }), appt(3, {})]);
  const r = await B.runBookingReviewAsks(20, now);
  const to = sent.map((m) => m.to).sort();
  ok('L04 #2: the run asks the Complete and the unmarked booking, not the No-show', r.asked === 2 && to.join() === 'c1@customer.example,c3@customer.example', JSON.stringify({ r, to }));
  ok('L04 #14 (item 760): the review link names the server’s public address, not the database’s', sent.every((m) => m.html.includes('https://api.studio.example/functions/v1/presence/review-ask?t=')), (/href="([^"]*review-ask[^"]*)"/.exec(sent[0]?.html || '') || [])[1]);
}

// ═══ L04 #3: a reminder only when the ask really went ═══
{
  moveClock(ASK_AT);
  // c4 was asked by hand this month: this booking's ask is held back by the 30-day limit
  fresh([appt(4, {}), appt(5, {})]);
  const { reviewAskBucket, REVIEW_ASK_WINDOW } = await import(`${P}/routes/reviews.ts`);
  const { storedBucket, windowFiledAt } = await import(`${P}/lib/ratelimit.ts`);
  const w = windowFiledAt(REVIEW_ASK_WINDOW);
  monthUsed.add(storedBucket(await reviewAskBucket(S1, 'c4@customer.example'), w));   // c4's month is spent
  const r = await B.runBookingReviewAsks(20, now);
  ok('L04 #3: the customer asked this month gets no second ask', r.asked === 1 && sent.length === 1 && sent[0].to === 'c5@customer.example', JSON.stringify({ r, to: sent.map((m) => m.to) }));
  const later = '2026-12-11T19:00:00.000Z';
  for (const n of db.tables.presence_plan_notices) n.created_at = ASK_AT;
  moveClock(later);
  const r2 = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('L04 #3: four days on, the reminder goes only to the customer who was really asked', r2.reminded === 1 && sent.length === 2 && sent[1].to === 'c5@customer.example', JSON.stringify({ r2, to: sent.map((m) => m.to) }));
}
{
  // a send that fails: no reminder "We won't ask again" for an ask that never arrived
  moveClock(ASK_AT);
  fresh([appt(6, {})]);
  const keep = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).startsWith('https://api.resend.com/emails') ? new Response('{"message":"down"}', { status: 500 }) : keep(url, init));
  const r = await B.runBookingReviewAsks(20, now);
  globalThis.fetch = keep;
  const later = '2026-12-11T19:00:00.000Z';
  for (const n of db.tables.presence_plan_notices) n.created_at = ASK_AT;
  moveClock(later);
  const r2 = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('L04 #3: an ask whose email failed gets no reminder', r.asked === 0 && r2.reminded === 0 && sent.length === 0, JSON.stringify({ r, r2, sent: sent.length }));
}
{
  // a failed read of who opened the link stops the reminders
  moveClock(ASK_AT);
  fresh([appt(7, {})]);
  await B.runBookingReviewAsks(20, now);
  const t = await B.askToken(id(7));
  await B.handleReviewAskOpen(new Request(`https://fn.test/functions/v1/presence/review-ask?t=${t}`), {});
  for (const n of db.tables.presence_plan_notices) n.created_at = ASK_AT;
  const later = '2026-12-11T19:00:00.000Z';
  moveClock(later);
  failOpenRead = true;
  const before = sent.length;
  const r = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('L04 #3: a failed read of the opened links sends no reminder', r.reminded === 0 && sent.length === before, JSON.stringify(r));
  failOpenRead = false;
  const r2 = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('L04 #3: and with the read working, the customer who opened it gets none either', r2.reminded === 0 && sent.length === before, JSON.stringify(r2));
}
{
  // a No-show marked after the ask went: no reminder
  moveClock(ASK_AT);
  fresh([appt(8, {})]);
  await B.runBookingReviewAsks(20, now);
  db.tables.presence_appointments[0].status = 'no_show';
  for (const n of db.tables.presence_plan_notices) n.created_at = ASK_AT;
  const later = '2026-12-11T19:00:00.000Z';
  moveClock(later);
  const r = await B.runBookingReviewAsks(20, Date.parse(later));
  ok('L04 #2: a booking marked No-show after its ask gets no reminder', r.reminded === 0 && sent.length === 1, JSON.stringify(r));
}

restore();
const failed = results.filter((r) => !r.p);
console.log(`\n════ REVIEW ASKS, ITEM 730: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
