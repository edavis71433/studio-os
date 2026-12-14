// ── Builder item 692: the Google listing's copy is kept 21 days at most, and read daily ──────
//   deno run --allow-read --allow-env tests/presence/listing_copy_692_test.mjs
//
// Dec 13 review, report 06 #1 and #2 (00-all-findings.md F110): Google's terms for the listing connection
// let what it hands back be kept 30 days at most, and item 545's 21-day rule cleared only the ticked
// reviews. The listing's own answer (rating, counts, calls, the newest reviews) sat in
// presence_connected_data with the copy before it, never cleared, and was read only when someone opened
// the Search tab, so the monthly report could call six-week-old numbers "the last 30 days". Now the hourly
// Google chore deletes a listing copy not read again for 21 days and any older copy kept beside a newer
// one, and reads each connected listing once a day, oldest copy first.
// Not here: leaving the table out of the daily outside copy (.github/workflows/database-copy.yml), a
// line in another session's file, named in the hand-over note.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-13T12:00:00.000Z';
pinClock(NOW);
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const G = await import(`${P}/connected/gbp_reviews.ts`);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const daysAgo = (d) => new Date(Date.parse(NOW) - d * 86_400_000).toISOString();
const A = uuid('a'), B = uuid('b'), C = uuid('c'), D = uuid('d');
const row = (site, fetched, prev = null, provider = 'google_business_profile') => ({ site_id: site, provider_key: provider, data: { rating: 4.8 }, fetched_at: fetched, prev: prev ? { rating: 4.7 } : null, prev_fetched_at: prev });

{
  db.reset({
    presence_google_reviews: [],
    presence_connected_data: [row(A, daysAgo(25)), row(B, daysAgo(1), daysAgo(24)), row(C, daysAgo(1), daysAgo(2)), row(D, daysAgo(40), null, 'google_analytics')],
  });
  const r = await G.dropOldCopies(Date.parse(NOW));
  const left = (site) => db.tables.presence_connected_data.find((x) => x.site_id === site);
  ok('a listing copy not read again for 21 days is deleted', r.ok === true && !left(A), JSON.stringify(r));
  ok('a newer copy stays, and the older copy kept beside it past 21 days goes', !!left(B) && left(B).prev === null && left(B).prev_fetched_at === null && left(B).data.rating === 4.8);
  ok('copies inside the 21 days stay as they are', left(C)?.prev?.rating === 4.7);
  ok('other connections\' copies are not the listing\'s: untouched here', !!left(D));
}
{
  // three connected listings: one read an hour ago, one two days ago, one never read
  db.reset({
    presence_connections: [A, B, C].map((s) => ({ site_id: s, provider_key: 'google_business_profile', status: 'connected', health: 'ok' })),
    presence_connected_data: [row(A, daysAgo(0.04)), row(B, daysAgo(2))],
    presence_connection_secrets: [],
  });
  db.log.length = 0;
  const r = typeof G.readListingsDaily === 'function' ? await G.readListingsDaily(Date.parse(NOW)) : null;
  const asked = db.log.filter((l) => l.method === 'GET' && l.url.startsWith('/rest/v1/presence_connection_secrets')).map((l) => l.url);
  ok('the daily read takes each listing whose copy is a day old or missing, not one read an hour ago', !!r && r.failed === 0 && asked.length === 2 && asked.some((u) => u.includes(B)) && asked.some((u) => u.includes(C)) && !asked.some((u) => u.includes(A)), JSON.stringify([r, asked]));
  db.fail.add('presence_connections');
  const f = typeof G.readListingsDaily === 'function' ? await G.readListingsDaily(Date.parse(NOW)) : null;
  db.fail.delete('presence_connections');
  ok('a list of listings that couldn\'t be read is a failure, not "none to read"', !!f && f.failed === 1);
}

{
  // PR 702 review S1: five listings that keep failing (no copy, tried a minute ago) and one healthy listing
  // whose copy is two days old and was last tried yesterday: the healthy one is read, three a run
  const bad = ['1', '2', '3', '4', '5'].map((c) => uuid(c));
  db.reset({
    presence_connections: [...bad.map((s) => ({ site_id: s, provider_key: 'google_business_profile', status: 'error', health: 'down', updated_at: new Date(Date.parse(NOW) - 60_000).toISOString() })),
      { site_id: D, provider_key: 'google_business_profile', status: 'connected', health: 'ok', updated_at: daysAgo(1) }],
    presence_connected_data: [row(D, daysAgo(2))],
    presence_connection_secrets: [],
  });
  db.log.length = 0;
  const r = await G.readListingsDaily(Date.parse(NOW));
  const asked = db.log.filter((l) => l.method === 'GET' && l.url.startsWith('/rest/v1/presence_connection_secrets')).map((l) => l.url);
  ok('listings that keep failing go to the back: the healthy one is read, three a run at most', asked.length === 3 && asked[0].includes(D) && r.failed === 0, JSON.stringify(asked));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ LISTING COPY (builder item 692): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
