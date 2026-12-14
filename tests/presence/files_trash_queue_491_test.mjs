// ── Builder item 491: the Files Trash clean-up reads its queue by a stamp ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/files_trash_queue_491_test.mjs
// The daily clean-up (ops/file_trash.ts) read the oldest files past their 30 days and kept any
// the live site still shows. A kept file stayed first in line, so once a run's worth of kept
// files sat at the front, nothing behind them was ever deleted, on any site. Now each file it
// looks at and keeps is stamped (presence_media.trash_looked_at, migration 0425), and the queue
// reads the files never looked at first, then the ones looked at longest ago. This drives the
// real clean-up on the in-memory PostgREST, which honours order and limit:
//   1  kept files are stamped, deleted ones are gone, and the next run reaches the file behind them
//   2  a site whose uses can't be read, and a file whose stored copy won't delete, are stamped too
//   3  before the database step (no stamp column) the run skips, as before
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const l = console.log, e = console.error; console.log = () => {}; console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };

const DAY = 86_400_000;
const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
const SITE = '49100000-0000-4000-8000-000000000001', SNAP = '49100000-0000-4000-8000-0000000000aa';
const id = (n) => `49100000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const trashed = (n, days, over = {}) => ({ id: id(n), site_id: SITE, storage_path: `presence-media/${SITE}/${n}.jpg`, mime: 'image/jpeg', bytes: 1000, metadata: {}, created_at: ago(90), deleted_at: ago(days), trashed_at: ago(days), ...over });

const fake = globalThis.fetch;
let storeDown = new Set();
const storeDeletes = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/storage/v1/')) {
    if ((init.method || 'GET').toUpperCase() === 'DELETE') {
      storeDeletes.push(u);
      return [...storeDown].some((n) => u.endsWith(`/${n}.jpg`)) ? new Response('{"message":"boom"}', { status: 500 }) : new Response('{}', { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }
  return fake(url, init);
};
const { runFileTrashPurge } = await import('../../supabase/functions/presence/ops/file_trash.ts');
const row = (n) => db.tables.presence_media.find((m) => m.id === id(n));
const seed = (media, liveIds) => db.reset({
  presence_media: media,
  presence_publishes: [{ id: 'p1', site_id: SITE, status: 'live', snapshot_id: SNAP, created_at: ago(20) }],
  presence_snapshots: [{ id: SNAP, site_id: SITE, media_manifest: liveIds.map((n) => ({ media_id: id(n) })) }],
  presence_settings: [{ site_id: SITE, blocks: [], pages: [] }],
});

// ═══ 1. a kept file goes to the back of the line ═══
{
  // two files the live site shows sit at the front (the oldest), an unused one behind them
  seed([trashed(1, 60), trashed(2, 50), trashed(3, 31), trashed(8, 10)], [1, 2]);   // and one only 10 days in
  const first = await quiet(() => runFileTrashPurge(2));
  ok('the first run reads the two oldest, both kept: the live site shows them', first.due === 2 && first.kept_live === 2 && first.deleted === 0, JSON.stringify(first));
  ok('each kept file is stamped with when it was looked at', !!row(1).trash_looked_at && !!row(2).trash_looked_at && !row(3).trash_looked_at);
  const second = await quiet(() => runFileTrashPurge(2));
  ok('the next run reaches the file behind them first, and deletes it for good', second.deleted === 1 && !row(3) && storeDeletes.some((u) => u.endsWith('/3.jpg')), JSON.stringify(second));
  ok('…while the kept files wait their turn, still in the Trash, never deleted', !!row(1) && !!row(2) && !!row(1).trashed_at && !storeDeletes.some((u) => u.endsWith('/1.jpg') || u.endsWith('/2.jpg')));
  ok('a file not yet 30 days in is never in the queue', (await quiet(() => runFileTrashPurge(10))).due === 2 && !!row(8) && !row(8).trash_looked_at);
}

// ═══ 2. kept for another reason: stamped all the same ═══
{
  storeDown = new Set(['4']);
  seed([trashed(4, 45), trashed(5, 31)], []);
  const r = await quiet(() => runFileTrashPurge(10));
  ok('a file whose stored copy won\'t delete is kept, counted as failed, and stamped', r.failed === 1 && !!row(4) && !!row(4).trash_looked_at && !row(5), JSON.stringify(r));
  storeDown = new Set();
  seed([trashed(6, 45)], []);
  db.fail.add('presence_settings');   // the draft's uses can't be read: keep every file of the site for now
  const u = await quiet(() => runFileTrashPurge(10));
  db.fail.delete('presence_settings');
  ok('a site whose uses can\'t be read keeps its files, and they are stamped', u.failed >= 1 && !!row(6) && !!row(6).trash_looked_at, JSON.stringify(u));
}

// ═══ 3. before migration 0425 ═══
{
  seed([trashed(7, 45)], []);
  // builder item 677 (round nine): "before the database step" is the database's own answer for a missing
  // column; any other failed read is a failed run the watchdog sees (failed_reads_chores_677_test)
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/\/rest\/v1\/presence_media\?trashed_at/.test(decodeURIComponent(String(url))) && (init?.method || 'GET') === 'GET' ? new Response(JSON.stringify({ code: '42703', message: 'column presence_media.trash_looked_at does not exist' }), { status: 400 }) : realFetch(url, init));
  const before = await quiet(() => runFileTrashPurge(10));
  globalThis.fetch = realFetch;
  ok('a queue it can\'t read (before the database step) is skipped, nothing deleted', before.skipped_unavailable === true && !!row(7));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ FILES TRASH QUEUE, ITEM 491: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
