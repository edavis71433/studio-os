// ── Builder 674, its last part (Dec 22): Delete for good and Put back, at the same moment ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/delete_for_good_674_test.mjs
// Delete for good took the stored file away first and its record second. A Put back in between (another tab, a version
// going live that uses the photo) brought the record back to Files with no file behind it: a photo that never opens again.
// Now the file leaves the Trash first, only while it is still in it, and Put back takes only what is in the Trash: one of
// the two wins whole. When the store won't delete, the file is in the Trash again as it was, with the days it had left.
// Stopped half-way, the record is one the hourly clean-up (lib/media_gc.ts) finishes: its file first, as it always did.
// Drives the real routes and the real clean-ups against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
db.honourSelect = true;
const pg = globalThis.fetch;
let onStoreDelete = null, storeStatus = 200, gone = new Set();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  const say = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/')) {
    if (method !== 'DELETE') return say({});
    if (storeStatus !== 200) return say({ message: 'boom' }, storeStatus);
    gone.add(u.pathname.split('/').pop().replace('.jpg', ''));
    if (onStoreDelete) { const f = onStoreDelete; onStoreDelete = null; await f(); }   // what happens while the file is going
    return say({});
  }
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return say([{ files: 3, bytes: 3000 }]);
  return pg(url, init);
};
const A = await import('../../supabase/functions/presence/routes/assets.ts');
const { putBackUsed, trashedOf } = await import('../../supabase/functions/presence/lib/media_trash.ts');
const { runFileTrashPurge } = await import('../../supabase/functions/presence/ops/file_trash.ts');
const { reapMedia } = await import('../../supabase/functions/presence/lib/media_gc.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ': ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-00000000abcd`;
const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const SITE = hex(1, 1), F1 = hex(2, 1), F2 = hex(2, 2);
const site = { id: SITE, client_id: hex(9, 1), status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@example.test', jwt: 'jwt-owner', member: { site_id: SITE, role: 'business_owner' } };
const trashed = (id, days) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: `Photo ${id.slice(0, 8)}`, mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, tags: [], collection: '', metadata: { trashed_by: 'Eric' }, asset_status: 'approved', client_private: false, trashed_at: day(days), deleted_at: day(days), created_at: day(90), trash_looked_at: null });
const start = (files) => {
  db.reset({
    presence_media: files,
    presence_settings: [{ site_id: SITE, blocks: [], pages: [], page_seo: {}, brand_kit: {}, industry_key: 'bakery', post_authors: [], updated_at: day(1) }],
    presence_offerings: [], presence_posts: [], presence_deliverables: [], presence_content_library: [], presence_change_events: [], presence_publishes: [], presence_snapshots: [],
  });
  onStoreDelete = null; storeStatus = 200; gone = new Set();
};
const row = (id) => db.tables.presence_media.find((m) => m.id === id);
const inFiles = (id) => !!row(id) && row(id).deleted_at === null && row(id).trashed_at === null;
// the one thing that must never be: a file in Files, or in the Trash to be put back, with nothing stored behind it
const hollow = (id) => gone.has(id) && !!row(id) && (row(id).deleted_at === null || row(id).trashed_at !== null);
const body = async (res) => ({ status: res.status, json: await res.json().catch(() => null) });
const putBack = (id) => quiet(async () => body(await A.handleAssetPutBack(site, owner, id, {})));
const forGood = (id) => quiet(async () => body(await A.handleAssetDeleteForGood(site, owner, id, {})));

// ═══ 1. a Put back while the file is going ═══
{
  start([trashed(F1, 2)]);
  let back;
  onStoreDelete = async () => { back = await putBack(F1); };
  const r = await forGood(F1);
  ok('674: a Put back while the file is being deleted doesn’t bring back a photo with nothing behind it (was: back in Files, and it never opened again)', !hollow(F1) && !inFiles(F1), JSON.stringify([back?.status, r.status, row(F1)]));
  ok('674: …it is told the file isn’t in the Trash any more, and Delete for good finishes', back?.status === 404 && r.status === 200 && !row(F1), JSON.stringify([back?.status, r.status]));
}
{
  start([trashed(F1, 2)]);
  let back;
  onStoreDelete = async () => { back = await quiet(() => putBackUsed(SITE, [F1], owner, 'a version going live uses it')); };
  await forGood(F1);
  ok('674: a version going live at that moment doesn’t bring it back either', !hollow(F1) && back?.length === 0, JSON.stringify([back, row(F1)]));
}
{
  start([trashed(F1, 2)]);
  await putBack(F1);
  const r = await forGood(F1);
  ok('674: put back first, Delete for good leaves it and says so', r.status === 404 && inFiles(F1) && !gone.size, JSON.stringify([r.status, r.json]));
}
{
  // put back in the moment between Delete for good's look at the file and its first change
  start([trashed(F1, 2)]);
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const m = (init.method || 'GET').toUpperCase();
    if (/presence_media\?/.test(String(url)) && m !== 'GET' || /\/storage\//.test(String(url)) && m === 'DELETE') { globalThis.fetch = inner; await putBack(F1); }
    return inner(url, init);
  };
  const r = await forGood(F1);
  globalThis.fetch = inner;
  ok('674: put back a moment before it: the photo is back, file and all, and Delete for good says it isn’t in the Trash any more (was: its file deleted)', inFiles(F1) && !gone.size && r.status === 404 && /isn’t in the Trash any more/.test(String(r.json?.message)), JSON.stringify([r.status, r.json, [...gone]]));
}

// ═══ 2. when the store won't delete ═══
{
  start([trashed(F1, 12)]);
  const was = { ...row(F1) };
  storeStatus = 500;
  const r = await forGood(F1);
  ok('674: the store wouldn’t delete it: it says so, and the file is in the Trash as it was, with the days it had left', r.status === 502 && row(F1)?.trashed_at === was.trashed_at && row(F1)?.deleted_at === was.deleted_at && (await trashedOf(SITE)).length === 1, JSON.stringify([r.status, row(F1)]));
  storeStatus = 200;
  ok('674: …so it can still be put back', (await putBack(F1)).status === 200 && inFiles(F1) && !gone.size);
}

// ═══ 3. stopped half-way, the hourly clean-up finishes it ═══
{
  start([trashed(F1, 12)]);
  db.failMethod.set('presence_media', 'DELETE');   // the file is gone, and its record can't be removed just now
  const r = await forGood(F1);
  ok('674: its file gone and its record not removed yet: it is out of the Trash, and nothing says it can be put back (was: still in the Trash, with no file)', r.status === 200 && !hollow(F1) && (await trashedOf(SITE)).length === 0 && (await putBack(F1)).status === 404, JSON.stringify([r.status, row(F1)]));
  db.failMethod.delete('presence_media');
  const g = await quiet(() => reapMedia(10));
  ok('674: …and the clean-up of deleted files takes the record', !row(F1) && g.soft_reaped === 1, JSON.stringify(g));
}

// ═══ 4. the 30 day clean-up ═══
{
  start([trashed(F1, 31), trashed(F2, 31)]);
  let back;
  onStoreDelete = async () => { back = await putBack(F1); };
  const r = await quiet(() => runFileTrashPurge(10));
  ok('674: the 30 day clean-up is held to the same', !hollow(F1) && !hollow(F2) && back?.status === 404 && r.deleted === 2 && r.failed === 0, JSON.stringify([r, back?.status]));
}
{
  // put back, and put in the Trash again, after the clean-up read what is due: its 30 days start over
  start([trashed(F1, 31)]);
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (/presence_settings\?/.test(String(url))) { globalThis.fetch = inner; Object.assign(row(F1), { trashed_at: day(0), deleted_at: day(0) }); }
    return inner(url, init);
  };
  const r = await quiet(() => runFileTrashPurge(10));
  globalThis.fetch = inner;
  ok('674: a file put back and trashed again while it ran keeps its new 30 days (was: deleted for good at once)', !!row(F1)?.trashed_at && !gone.size && r.deleted === 0 && r.failed === 0, JSON.stringify([r, row(F1)?.trashed_at]));
}

// ═══ 5. a read that fails is never "not on your live site" ═══
// The live site's last publish shows F1. Back online and Publish again send that version up once more, so its photos stay.
const LIVE = { presence_publishes: [{ id: hex(5, 1), site_id: SITE, status: 'live', snapshot_id: hex(6, 1), created_at: day(40) }], presence_snapshots: [{ id: hex(6, 1), site_id: SITE, media_manifest: [{ media_id: F1 }] }] };
for (const [what, table] of [['the last publish', 'presence_publishes'], ['its photos', 'presence_snapshots']]) {
  start([trashed(F1, 31)]); Object.assign(db.tables, structuredClone(LIVE));
  ok(`674: with the live site showing it (${what} read): kept, by hand and by the clean-up`, (await forGood(F1)).status === 409 && (await quiet(() => runFileTrashPurge(10))).kept_live === 1 && !gone.size);
  db.failMethod.set(table, 'GET');
  const r = await forGood(F1), s = await quiet(() => runFileTrashPurge(10));
  db.failMethod.delete(table);
  ok(`674: ${what} can’t be read just now: nothing is deleted, and it says it couldn’t check (was: deleted for good, though the live site shows it)`, !gone.size && !!row(F1)?.trashed_at && r.status === 502 && /couldn’t check/.test(String(r.json?.message)) && s.deleted === 0 && s.failed === 1, JSON.stringify([r.status, r.json, s, [...gone]]));
}
{
  start([trashed(F1, 2)]);
  db.failMethod.set('presence_media', 'GET');
  const r = await forGood(F1), b = await putBack(F1);
  db.failMethod.delete('presence_media');
  ok('674: when the Trash can’t be read just now, neither says the file isn’t in it any more (was: both did)', r.status === 502 && b.status === 502 && !/any more/.test(`${r.json?.message} ${b.json?.message}`), JSON.stringify([r.status, r.json, b.status, b.json]));
}

// ═══ 6. the draft shows it again (Undo in the editor), so by hand is held to what the clean-up does ═══
const failing = async (table, fn) => { db.failMethod.set(table, 'GET'); try { return await fn(); } finally { db.failMethod.delete(table); } };
for (const [what, use] of [
  ['the logo', () => { db.tables.presence_settings[0].logo_media_id = F1; }],
  ['a service', () => { db.tables.presence_offerings.push({ id: hex(7, 1), site_id: SITE, media_id: F1, name: 'Birthday cakes', is_visible: true, deleted_at: null }); }],
  ['a saved section', () => { db.tables.presence_content_library.push({ id: hex(8, 1), site_id: SITE, name: 'Our kitchen', kind: 'section', payload: { type: 'gallery', images: [{ media_id: F1 }] } }); }],
]) {
  start([trashed(F1, 2), trashed(F2, 2)]); use();
  const r = await forGood(F1);
  ok(`674: ${what} uses the photo again: Delete for good keeps it and names the place (was: deleted for good)`, r.status === 409 && r.json?.error === 'in_use' && !gone.size && !!row(F1)?.trashed_at && /Put it back/.test(String(r.json?.message)), JSON.stringify([r.status, r.json, [...gone]]));
  ok(`674: …and another file in the Trash still goes`, (await forGood(F2)).status === 200 && !row(F2));
}
{
  start([trashed(F1, 2)]); Object.assign(db.tables, structuredClone(LIVE)); db.tables.presence_settings[0].logo_media_id = F1;
  const r = await forGood(F1);
  ok('674: on the live site and on the draft again: it never says “your draft doesn’t use it”', r.status === 409 && !gone.size && !/draft doesn’t use it/.test(String(r.json?.message)), JSON.stringify(r.json));
}
for (const table of ['presence_settings', 'presence_offerings', 'presence_posts', 'presence_deliverables', 'presence_content_library']) {
  start([trashed(F1, 31)]);
  const r = await failing(table, () => forGood(F1)), s = await failing(table, () => quiet(() => runFileTrashPurge(10)));
  ok(`674: ${table} can’t be read just now: nothing goes for good, by hand or by the clean-up`, r.status === 502 && /couldn’t check/.test(String(r.json?.message)) && s.deleted === 0 && s.failed === 1 && !gone.size && !!row(F1)?.trashed_at, JSON.stringify([r.status, r.json, s, [...gone]]));
}

const bad = results.filter((r) => !r.p).length;
console.log(`\n════ DELETE FOR GOOD 674: ${results.length - bad}/${results.length} ${bad ? 'FAILED' : 'PASSED'} ════`);
if (bad) Deno.exit(1);
