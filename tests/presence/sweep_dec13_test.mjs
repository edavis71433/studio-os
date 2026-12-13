// ── Round eight (Dec 13 review): the same faults in the rest of data-safety's files ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/sweep_dec13_test.mjs
// Four more places the review names in these files, each a failure or a cut taken as "nothing there":
//   report 22 #19: svcAll (lib/db.ts) returned the pages before a failed one as if they were all;
//   report L07 small 16a: the clean-up (lib/media_gc.ts) swallowed a failed storage delete and deleted
//     the row anyway, so the stored file stayed for good with nothing pointing at it;
//   report L11 #17: Replace (routes/assets.ts) knew a file was delivered in a project only from a read
//     of every project file that asked for 2,000 rows and got 1,000, so past that a delivered file
//     could be retired; and a read of the uses that failed didn't stop it;
//   report L01 #14: a template's pages that failed to save (agency/kit_io.ts) left the saved sections
//     it had copied, and a second try added a second set.
// Drives the real code against the pretend PostgREST, which here answers at most 1,000 rows a read,
// as the real one does. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({});
const pg = globalThis.fetch;
let storageDeleteFails = false;
const MAX_ROWS = 1000;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  if (u.pathname === '/storage/v1/object/copy') return new Response(JSON.stringify({ Key: 'copied' }), { status: 200 });
  if (u.pathname.startsWith('/storage/')) return new Response('{}', { status: method === 'DELETE' && storageDeleteFails ? 500 : 200 });
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return new Response('[]', { status: 200 });
  const res = await pg(url, init);
  if (method !== 'GET' || res.status !== 200) return res;
  const rows = await res.json();
  return new Response(JSON.stringify(Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex(1, 1);

// ═══ 1. report 22 #19: svcAll and a page that fails ═══
{
  const { svcAll } = await import('../../supabase/functions/presence/lib/db.ts');
  db.reset({ presence_tasks: Array.from({ length: 1500 }, (_, i) => ({ id: hex(2, i), site_id: SITE })) });
  const pages = [];
  const before = globalThis.fetch;
  globalThis.fetch = (url, init) => { const u = new URL(String(url)); if (u.pathname === '/rest/v1/presence_tasks') { pages.push(u.searchParams.get('offset')); if (u.searchParams.get('offset') === '1000') return Promise.resolve(new Response('{"message":"busy"}', { status: 503 })); } return before(url, init); };
  const got = await quiet(() => svcAll(`presence_tasks?site_id=eq.${SITE}&select=id`, 'id').then((r) => `${r.length} rows`, (e) => e?.name || String(e)));
  globalThis.fetch = before;
  ok('svcAll: the second page fails, and the read stops (was: the first 1,000 of 1,500 returned as all)', got === 'ReadFailed', got);
}

// ═══ 2. report L07 16a: a file whose stored copy can't be removed keeps its row ═══
{
  const restore = pinClock('2026-12-13T18:00:00Z');
  const { reapMedia } = await import('../../supabase/functions/presence/lib/media_gc.ts');
  db.reset({ presence_media: [{ id: hex(3, 1), site_id: SITE, storage_path: `presence-media/${SITE}/gone.jpg`, deleted_at: '2026-11-01T00:00:00Z', trashed_at: null, checked_at: '2026-10-01T00:00:00Z', created_at: '2026-10-01T00:00:00Z' }] });
  storageDeleteFails = true;
  await quiet(() => reapMedia(100, { orphans: false }));
  storageDeleteFails = false;
  ok('clean-up: storage refused to remove the file, so its row stays for the next run (was: row deleted, file kept for good)', db.tables.presence_media.length === 1);
  await quiet(() => reapMedia(100, { orphans: false }));
  ok('clean-up: once storage removes it, the row goes', db.tables.presence_media.length === 0);
  restore();
}

// ═══ 3. report L11 #17: a file delivered in a project is never replaced ═══
{
  const A = await import('../../supabase/functions/presence/routes/assets.ts');
  const site = { id: SITE, client_id: hex(9, 1), status: 'live', template_slug: 'atelier', template_version: '1', edition: 'presence' };
  const owner = { kind: 'client', userId: 'u1', email: 'owner@example.test', jwt: 'jwt', member: { site_id: SITE, role: 'business_owner' } };
  const OLD = hex(4, 1), NEW = hex(4, 2);
  const file = (id) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: 'A photo', mime: 'image/jpeg', bytes: 10, metadata: {}, asset_status: 'approved', client_private: false, deleted_at: null, trashed_at: null, created_at: '2026-12-01T00:00:00Z' });
  const world = () => ({
    presence_media: [file(OLD), file(NEW)],
    // 1,000 other project files first, then the one delivered with this photo
    presence_deliverables: [...Array.from({ length: 1000 }, (_, i) => ({ id: hex(5, i), site_id: SITE, media_id: hex(6, i), title: `File ${i}`, deleted_at: null, created_at: '2026-01-01T00:00:00Z' })),
      { id: hex(5, 5000), site_id: SITE, media_id: OLD, title: 'The final logo', deleted_at: null, created_at: '2026-12-01T00:00:00Z' }],
    presence_settings: [{ site_id: SITE, updated_at: '2026-12-01T00:00:00Z' }], presence_offerings: [], presence_posts: [], presence_content_library: [], presence_change_events: [],
    presence_entitlements: [{ client_id: hex(9, 1), product: 'presence', plan: 'presence', status: 'active' }],
  });
  db.reset(world());
  const res = await quiet(() => A.handleAssetReplace(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ with: NEW }) }), site, owner, OLD, {}));
  ok('replace: a file delivered in a project, past the first 1,000 project files, is not replaced (was: retired, the project\'s download broken)', res.status === 409 && db.tables.presence_media.find((m) => m.id === OLD)?.deleted_at === null, String(res.status));
  db.reset(world());
  db.tables.presence_deliverables = [];
  db.fail.add('presence_deliverables');
  const res2 = await quiet(() => A.handleAssetReplace(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ with: NEW }) }), site, owner, OLD, {}));
  db.fail.delete('presence_deliverables');
  ok('replace: the project-file check can\'t be read, so nothing is replaced (was: taken as "not in a project")', res2.status === 502 && db.tables.presence_media.find((m) => m.id === OLD)?.deleted_at === null, String(res2.status));
}

// ═══ 4. report L01 #14: a template's pages that fail to save take their saved sections back out ═══
{
  const kitIo = await import('../../supabase/functions/presence/agency/kit_io.ts');
  const LIB = hex(7, 1);
  const layout = { v: 1, from_name: 'Old Shop', from_label: 'Old Shop', template_slug: null, custom_css: '', media: [],
    library: [{ id: LIB, name: 'Opening hours', payload: { type: 'richtext', body: 'Open daily.' } }],
    settings: { blocks: [{ type: 'linked', ref: LIB }], pages: [], nav: [] } };
  db.reset({ presence_settings: [{ site_id: SITE }], presence_identity: [{ site_id: SITE, business_name: 'New Shop' }], presence_content_library: [], presence_media: [], presence_dev_customizations: [], presence_change_events: [] });
  db.failMethod.set('presence_settings', 'POST');   // the pages' write is refused
  const out = await quiet(() => kitIo.applyLayoutTo(layout, SITE, { kind: 'staff', userId: 'u1', email: 'studio@example.test' }, { label: 'a template' }));
  db.failMethod.delete('presence_settings');
  ok('template pages refused: the saved sections it copied are taken back out (was: left behind, doubled on a retry)', out.applied === false && db.tables.presence_content_library.length === 0, `${out.applied} ${db.tables.presence_content_library.length} left`);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
