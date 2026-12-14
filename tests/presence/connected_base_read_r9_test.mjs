// ── Round nine follow-ups to builder items 692 and 744: the read kept for change, and old figures ──
//   deno run --allow-read --allow-env tests/presence/connected_base_read_r9_test.mjs
//
// From the coordinator, after words-safety-r9's PR 700:
//   1. Item 744 compares a connected read only with one about a period (28 days) before it
//      (evidence/collect.ts priorForChange). Every save rolled the last read into `prev`, so once item
//      692 read the Google listing daily, nothing was ever a period apart. connected/store.ts now keeps
//      the older read as the base until 35 days old. The listing's own copies stay under Google's 21 days.
//   2. connected/evidence.ts said the listing's "waiting for your reply" count from a copy of any age;
//      a copy read more than 21 days ago is not said (each save now stamps read_at on the copy).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, withClock } from './clock.mjs';

pinClock('2026-12-13T12:00:00.000Z');
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const S = await import(`${P}/connected/store.ts`);
const E = await import(`${P}/connected/evidence.ts`);
const DAY = 86_400_000;
const T0 = Date.parse('2026-12-13T12:00:00.000Z');
const iso = (d) => new Date(T0 + d * DAY).toISOString();

// ═══ 1. the base read ═══
if (typeof S.prevToKeep !== 'function') ok('one rule for the read kept beside the newest (connected/store.ts prevToKeep)', false, 'not there');
else {
  const row = (prevAt) => ({ data: { visitors: 120 }, fetched_at: iso(-1), prev: { visitors: 80 }, prev_fetched_at: prevAt });
  ok('Analytics: a base 10 days old is kept, not replaced by yesterday\'s read', S.prevToKeep('google_analytics', row(iso(-10)), T0).prev_fetched_at === iso(-10));
  ok('…a base 36 days old gives way to the last read, which starts the next period', S.prevToKeep('google_analytics', row(iso(-36)), T0).prev_fetched_at === iso(-1));
  ok('…and the first read keeps nothing beside it', S.prevToKeep('google_analytics', null, T0).prev === null);
  ok('the Google listing\'s base is replaced a day before Google\'s 21 days, never kept a period', S.prevToKeep('google_business_profile', row(iso(-19)), T0).prev_fetched_at === iso(-19) && S.prevToKeep('google_business_profile', row(iso(-20)), T0).prev_fetched_at === iso(-1));
}
{
  // thirty daily reads of Analytics: after 28 days the row holds two reads a period apart
  db.reset({ presence_connected_data: [], presence_connections: [{ site_id: 's1', provider_key: 'google_analytics' }] });
  for (let d = 0; d <= 30; d++) await withClock(iso(d), () => S.saveConnectedData('s1', 'google_analytics', { label: 'Google Analytics', visitors: 100 + d }));
  const r = db.tables.presence_connected_data[0];
  const apart = (Date.parse(r.fetched_at) - Date.parse(r.prev_fetched_at)) / DAY;
  ok('daily reads keep a base a period back, so like periods can be compared', apart >= 27 && r.prev?.visitors === 100, JSON.stringify({ apart, prev: r.prev, fetched_at: r.fetched_at, prev_fetched_at: r.prev_fetched_at }));
  ok('each copy says when it was read', r.data.read_at === r.fetched_at);
  db.reset({ presence_connected_data: [], presence_connections: [] });
  for (let d = 0; d <= 30; d++) await withClock(iso(d), () => S.saveConnectedData('s1', 'google_business_profile', { label: 'Google listing', review_count: 40 + d }));
  const g = db.tables.presence_connected_data[0];
  ok('the listing\'s read beside the newest is never older than Google\'s 21 days', (Date.parse(g.fetched_at) - Date.parse(g.prev_fetched_at)) / DAY < 21, JSON.stringify([g.fetched_at, g.prev_fetched_at]));
}

// ═══ 2. an old listing figure isn't said ═══
{
  const emitted = (row) => { const out = []; E.connectedProvider.provide({ connected: [row], connectedPrior: [], now: iso(0) }, (type) => out.push(type)); return out; };
  const listing = (readDaysAgo) => ({ label: 'Google listing', rating: 3.6, review_count: 41, unreplied_reviews: 3, ...(readDaysAgo === null ? {} : { read_at: iso(-readDaysAgo) }) });
  ok('a copy read 2 days ago: waiting for your reply, the rating and the summary are said', ['reviews.connected_unreplied', 'reviews.connected_rating_low', 'reviews.connected_summary'].every((t) => emitted(listing(2)).includes(t)));
  ok('a copy read 25 days ago: none of the three is said', !emitted(listing(25)).some((t) => /^reviews\.connected_(unreplied|rating_low|summary)$/.test(t)), JSON.stringify(emitted(listing(25))));
  ok('a copy from before reads carried their time is judged by the hourly purge, as before', emitted(listing(null)).includes('reviews.connected_unreplied'));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ CONNECTED BASE READ (round nine, items 692 + 744): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
