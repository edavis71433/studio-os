// ── Round eight (Dec 13 review, L09 #2 and #3): the version clean-up never deletes on a failed read ──
//   deno run --allow-read --allow-env --allow-net tests/presence/snapshot_gc_reads_test.mjs
// The daily clean-up (lib/snapshot_gc.ts reapSnapshots) deletes every saved version of a site that
// nothing names, past the newest 20. It took a refused read of the publish history, the scheduled
// publishes, the launches or the preview as "names nothing", and a read with no limit as all of it
// (the database answers 1,000 rows at most), so published versions were deleted and could never be
// put back. And it chose its sites from the 200 oldest versions in the whole table, which a publish
// keeps for good, so once those were all kept it looked at the same old sites every day and never
// reached a newer one. Drives the real reapSnapshots against a pretend database that answers at
// most 1,000 rows a read, as PostgREST does. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
const pg = globalThis.fetch;
const MAX_ROWS = 1000;   // PostgREST's max-rows: a read gets at most this many, whatever it asks
globalThis.fetch = async (url, init = {}) => {
  const res = await pg(url, init);
  if ((init.method || 'GET').toUpperCase() !== 'GET' || res.status !== 200) return res;
  const rows = await res.json();
  return new Response(JSON.stringify(Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const { reapSnapshots, siteSliceStart = () => -1 } = await import('../../supabase/functions/presence/lib/snapshot_gc.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const id = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE_A = id('a', 1), SITE_B = id('b', 1);
const at = (base, i) => new Date(Date.parse(base) + i * 60_000).toISOString();
const NOW = Date.parse('2026-12-13T11:00:00Z');

/** A site with `published` versions, each named by a publish (the oldest live), then `drafts`
 *  newer versions that nothing names. */
function siteWith(siteId, k, published, drafts, base) {
  const snaps = [], pubs = [];
  for (let i = 0; i < published; i++) {
    snaps.push({ id: id(k, 0x100000 + i), site_id: siteId, created_at: at(base, i) });
    pubs.push({ id: id(k, 0x200000 + i), site_id: siteId, snapshot_id: id(k, 0x100000 + i), status: i === published - 1 ? 'live' : 'failed', created_at: at(base, i) });
  }
  for (let j = 0; j < drafts; j++) snaps.push({ id: id(k, 0x300000 + j), site_id: siteId, created_at: at(base, published + j) });
  return { snaps, pubs };
}
function seed(...sites) {
  db.reset({
    presence_sites: sites.map((s) => ({ id: s.siteId })),
    presence_snapshots: sites.flatMap((s) => s.snaps),
    presence_publishes: sites.flatMap((s) => s.pubs),
    presence_scheduled_publishes: sites.flatMap((s) => s.sched || []),
    presence_launches: sites.flatMap((s) => s.launches || []),
    presence_site_preview: sites.flatMap((s) => s.preview || []),
  });
}
const left = (siteId) => new Set(db.tables.presence_snapshots.filter((s) => s.site_id === siteId).map((s) => s.id));
const deletes = () => db.writes('presence_snapshots').filter((c) => c.method === 'DELETE').length;

// ═══ 1. L09 #2: a refused read deletes nothing ═══════════════════════════════════════════════
{
  const a = { siteId: SITE_A, ...siteWith(SITE_A, 'a', 250, 20, '2026-01-01T00:00:00Z') };
  seed(a);
  db.fail.add('presence_publishes');
  const r = await reapSnapshots(200, NOW);
  ok('publish history refused: no version is deleted (was: 230 published versions deleted)', deletes() === 0 && left(SITE_A).size === 270, `${deletes()} deletes, ${left(SITE_A).size} left, ${JSON.stringify(r)}`);
  db.fail.delete('presence_publishes');
}
for (const [label, table, extra] of [
  ['scheduled publishes', 'presence_scheduled_publishes', (s) => ({ sched: [{ id: id('c', 1), site_id: s, snapshot_id: id('a', 0x300000), status: 'pending', created_at: '2026-06-01T00:00:00Z' }] })],
  ['launches', 'presence_launches', (s) => ({ launches: [{ id: id('d', 1), site_id: s, snapshot_id: id('a', 0x300000), prev_snapshot_id: id('a', 0x300001), created_at: '2026-06-01T00:00:00Z' }] })],
  ['the preview link', 'presence_site_preview', (s) => ({ preview: [{ site_id: s, snapshot_id: id('a', 0x300000) }] })],
]) {
  // 30 loose versions after 5 published ones: the oldest loose one is named only by `table`
  const a = { siteId: SITE_A, ...siteWith(SITE_A, 'a', 5, 30, '2026-01-01T00:00:00Z'), ...extra(SITE_A) };
  seed(a);
  db.fail.add(table);
  await reapSnapshots(200, NOW);
  ok(`${label} refused: the version it names is kept, and nothing is deleted`, left(SITE_A).has(id('a', 0x300000)) && deletes() === 0, `${deletes()} deletes`);
  db.fail.delete(table);
  await reapSnapshots(200, NOW);
  ok(`${label} answering: the version it names is kept, the other loose ones go`, left(SITE_A).has(id('a', 0x300000)) && !left(SITE_A).has(id('a', 0x300002)) && deletes() > 0);
}
{
  const a = { siteId: SITE_A, ...siteWith(SITE_A, 'a', 5, 30, '2026-01-01T00:00:00Z') };
  seed(a);
  db.fail.add('presence_snapshots');
  await reapSnapshots(200, NOW);
  ok('the versions list refused: nothing is deleted', deletes() === 0);
  db.fail.delete('presence_snapshots');
}

// ═══ 2. L09 #2: more than 1,000 publishes keep every published version ═══════════════════════
{
  const a = { siteId: SITE_A, ...siteWith(SITE_A, 'a', 1200, 20, '2026-01-01T00:00:00Z') };
  seed(a);
  await reapSnapshots(200, NOW);
  const gone = a.pubs.filter((p) => !left(SITE_A).has(p.snapshot_id)).length;
  ok('1,200 publishes: every published version is kept (was: the history read stopped at 1,000 and 200 were deleted)', gone === 0, `${gone} published versions deleted`);
}

// ═══ 3. L09 #3: newer sites are reached ═════════════════════════════════════════════════════
{
  // an old site whose 250 oldest versions are all kept for good, and a newer site with 600 loose ones
  const a = { siteId: SITE_A, ...siteWith(SITE_A, 'a', 250, 0, '2026-01-01T00:00:00Z') };
  const b = { siteId: SITE_B, ...siteWith(SITE_B, 'b', 0, 600, '2026-09-01T00:00:00Z') };
  seed(a, b);
  for (let d = 0; d < 3; d++) await reapSnapshots(200, NOW + d * 86_400_000);
  ok('the newer site is reached: its 580 loose versions past the newest 20 go (was: three runs looked only at the old site, 0 deleted)', left(SITE_B).size === 20, `${left(SITE_B).size} left`);
  ok('the old site keeps every published version', left(SITE_A).size === 250);
}
{
  // more sites than one run takes: the slices go round, a different one each day, and wrap
  const seen = new Set();
  for (let d = 0; d < 3; d++) { const start = siteSliceStart(60, 20441 + d, 25); for (let i = 0; i < 25; i++) seen.add((start + i) % 60); }
  ok('sites in turn: 60 sites, 25 a day, every one reached within three days', seen.size === 60, `${seen.size} reached`);
  ok('sites in turn: fewer sites than a run takes start at the first', siteSliceStart(18, 20441, 25) === 0 && siteSliceStart(0, 20441, 25) === 0);
  const sites = Array.from({ length: 30 }, (_, i) => ({ siteId: id('e', i), ...siteWith(id('e', i), 'f', 0, 21, '2026-03-01T00:00:00Z') }));
  // each site gets its own version ids
  sites.forEach((s, i) => { s.snaps = s.snaps.map((x, j) => ({ ...x, id: id('9', i * 100 + j) })); });
  seed(...sites);
  await reapSnapshots(200, NOW);
  await reapSnapshots(200, NOW + 86_400_000);
  const untouched = sites.filter((s) => left(s.siteId).size !== 20).length;
  ok('sites in turn: 30 sites with a loose version each, two days reach all 30', untouched === 0, `${untouched} not reached`);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
