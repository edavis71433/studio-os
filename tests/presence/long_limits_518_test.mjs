// ── Builder item 518: a limit longer than a day keeps its count for its whole window ──
//   deno run --allow-read --allow-env --allow-net tests/presence/long_limits_518_test.mjs
// The limiter's counts live in rate_limit_state, and the daily clean-up (ops/retention.ts)
// deletes every row filed more than a day ago. The review ask's once-a-month limit (item 73,
// 30 days) and the free tools' two unlocks a week were filed under their window's start, so
// each held for one day: the same customer could be asked for a review again the next day.
// A window longer than a day is now filed under its end (lib/ratelimit.ts windowFiledAt).
// A asks one customer twice in one month through the real route, with the real clean-up run
// between; B starts from the automatic ask; C is the free tools' week; D keeps the table small.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('APP_URL', 'https://app.example');
const db = installFakePostgrest();
const pg = globalThis.fetch;
const emails = [];
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { emails.push(JSON.parse(String(init.body))); return reply({ id: `e${emails.length}` }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') {   // the database's counter (0008): one row per bucket and filing moment
    const b = JSON.parse(String(init.body));
    const rows = (db.tables.rate_limit_state ||= []);
    let row = rows.find((r) => r.bucket_key === b.p_bucket && r.window_start === b.p_window);
    if (!row) { row = { bucket_key: b.p_bucket, window_start: b.p_window, count: 0 }; rows.push(row); }
    row.count++;
    return reply(row.count <= b.p_max);
  }
  return pg(url, init);
};

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const { handleReviewRequest, REVIEW_ASK_WINDOW } = await import('../../supabase/functions/presence/routes/reviews.ts');
const { runRetentionSweep } = await import('../../supabase/functions/presence/ops/retention.ts');
const { rateAllow, windowFiledAt } = await import('../../supabase/functions/presence/lib/ratelimit.ts');
const tools = await import('../../supabase/functions/_shared/tools/guard.ts');

const SITE = 'a5180000-0000-4000-8000-000000000518', CLIENT = 'c5180000-0000-4000-8000-000000000518';
const site = { id: SITE, client_id: CLIENT, edition: 'presence', status: 'live', template_slug: 'harbor', template_version: '1.0.0' };
const DAY = 86_400_000, MONTH = REVIEW_ASK_WINDOW * 1000;
// the 30-day window the asks fall in, and moments inside it and after it
const START = Math.floor(Date.parse('2026-11-29T12:00:00Z') / MONTH) * MONTH;
const at = (days) => START + days * DAY;
const seed = () => {
  db.tables.presence_identity = [{ site_id: SITE, business_name: 'Bright Bakery', email: 'owner@bakery.example' }];
  db.tables.presence_settings = [{ site_id: SITE }];
  db.tables.rate_limit_state = [];
  emails.length = 0;
};
const ask = async (ms, email = 'pat@example.com') => {
  const undo = pinClock(ms);
  try {
    const req = new Request('https://fn.example/functions/v1/presence/reviews/request', { method: 'POST', body: JSON.stringify({ email, name: 'Pat' }), headers: { 'Content-Type': 'application/json' } });
    const res = await quiet(() => handleReviewRequest(req, site, { kind: 'client', userId: 'u1', email: 'owner@bakery.example' }, {}));
    return { status: res.status, body: await res.json() };
  } finally { undo(); }
};
const cleanUp = async (ms) => { const undo = pinClock(ms); try { await quiet(() => runRetentionSweep(new Date(ms))); } finally { undo(); } };

// ═══ A. one customer asked twice in one month, the clean-up run between ═══
{
  seed();
  const first = await ask(at(3));
  ok('A1: the first ask goes out', first.status === 200 && emails.length === 1, JSON.stringify(first));
  await cleanUp(at(5));
  await cleanUp(at(10));
  ok('A2: two clean-ups later the month\'s count is still there', db.tables.rate_limit_state.some((r) => r.bucket_key.startsWith(`reviewask:${SITE}:`)), JSON.stringify(db.tables.rate_limit_state));
  const second = await ask(at(11));
  ok('A3: a second ask in the same month is refused, and says why', second.status === 429 && second.body.error === 'asked_recently' && /in the last month/.test(second.body.message) && emails.length === 1, JSON.stringify(second));
  const other = await ask(at(11), 'sam@example.com');
  ok('A4: another customer can still be asked that day', other.status === 200 && emails.length === 2);
  await cleanUp(at(30) + DAY + 3_600_000);   // a day after the month is over
  ok('A5: once the month is over a day, the clean-up clears its count', !db.tables.rate_limit_state.some((r) => r.bucket_key.startsWith(`reviewask:${SITE}:`)));
  const next = await ask(at(31) + 3_600_000);
  ok('A6: in the next month the customer can be asked again', next.status === 200 && emails.length === 3, JSON.stringify(next));
}

// ═══ B. the automatic ask counts as the month's ask (item 73), through the clean-up too ═══
{
  seed();
  const { reviewAskBucket } = await import('../../supabase/functions/presence/routes/reviews.ts');
  // what commerce/lifecycle.ts does after an automatic ask has gone out
  { const undo = pinClock(at(2)); try { await rateAllow(await reviewAskBucket(SITE, 'pat@example.com'), 1, REVIEW_ASK_WINDOW); } finally { undo(); } }
  await cleanUp(at(4));
  const byHand = await ask(at(20));
  ok('B1: an automatic ask on day 2 still stops a hand-sent one on day 20', byHand.status === 429 && byHand.body.error === 'asked_recently' && emails.length === 0, JSON.stringify(byHand));
}

// ═══ C. the free tools' two unlocks a week, through the clean-up ═══
{
  seed();
  const MON = Date.parse('2026-11-23T09:00:00Z');   // a Monday
  const hit = (ms) => tools.rateHit('tools:unlock:site_review:abc123', 'week', 2, new Date(ms));
  const a = await hit(MON), b = await hit(MON + DAY);
  await cleanUp(MON + 3 * DAY);
  const c = await hit(MON + 4 * DAY);
  ok('C1: the third unlock in one week is refused after the clean-up ran', a === true && b === true && c === false, JSON.stringify({ a, b, c }));
  const d = await hit(MON + 7 * DAY + 3_600_000);
  ok('C2: the next week starts fresh', d === true);
  ok('C3: a week is filed under its end, an hour or a day under its start', tools.windowFiledAt(new Date(MON), 'week').toISOString() === '2026-11-30T00:00:00.000Z' && tools.windowFiledAt(new Date(MON), 'day').toISOString() === '2026-11-23T00:00:00.000Z' && tools.windowFiledAt(new Date(MON), 'hour').toISOString() === '2026-11-23T09:00:00.000Z');
}

// ═══ D. short windows are as they were: filed under their start, gone a day later ═══
{
  seed();
  const T = Date.parse('2026-11-29T12:00:30Z');
  ok('D1: a minute or a day is filed under its start; a month under its end', windowFiledAt(60, T) === '2026-11-29T12:00:00.000Z' && windowFiledAt(86_400, T) === '2026-11-29T00:00:00.000Z' && windowFiledAt(REVIEW_ASK_WINDOW, T) === new Date(Math.floor(T / MONTH) * MONTH + MONTH).toISOString());
  { const undo = pinClock(T); try { await rateAllow('book:types:203.0.113.9', 30, 60); await rateAllow('prospect_discover:x', 5, 86_400); } finally { undo(); } }
  const kept = db.tables.rate_limit_state.length;
  await cleanUp(T + DAY + 60_000);
  ok('D2: a day later the clean-up has cleared the minute\'s and the day\'s rows, so the table stays small', kept === 2 && db.tables.rate_limit_state.length === 0, JSON.stringify(db.tables.rate_limit_state));
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ LONG LIMITS (item 518): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
