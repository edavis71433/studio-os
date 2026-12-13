// ── Round eight (Dec 13 review, L11 #3, #5, #6 and L06 #5): Files never loses a photo on a bad moment ──
//   deno run --allow-read --allow-env --allow-net tests/presence/files_safety_dec13_test.mjs
// L11 #3: Replace (and approving a staged replacement, and Undo) moved every use of the old file to the
// new one and then retired the old one, checking none of its writes or reads. A move that failed still
// retired the old file and answered ok, so pages pointed at a deleted file; and the sections were
// written back whole from a copy read a moment before, so a save landing in between was undone.
// L11 #5: PATCH /assets/:id copied any `metadata` the page sent, including the keys the server trusts
// (replaces, pending_replace, approved_by): a seat that may only edit could aim Undo at any file, or
// write its own "approved by". L11 #6: Duplicate skipped the file limit, dropped "private to this
// client" and made a copy of a waiting file approved. L06 #5: Delete never asked about a cost's
// receipt or a message's attachment, and a check that failed read as "not used".
// Drives the real routes/assets.ts and lib/media.ts against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
const pg = globalThis.fetch;
let usage = null, beforeSettingsPatch = null;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  if (u.pathname === '/storage/v1/object/copy') return new Response(JSON.stringify({ Key: 'copied' }), { status: 200 });
  if (u.pathname.startsWith('/storage/')) return new Response('{}', { status: 200 });
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return new Response(JSON.stringify(usage ? [usage] : []), { status: 200, headers: { 'Content-Type': 'application/json' } });
  // a section save from an editor tab, landing between the replace's read and its write
  if (method === 'PATCH' && u.pathname === '/rest/v1/presence_settings' && beforeSettingsPatch) { const f = beforeSettingsPatch; beforeSettingsPatch = null; f(); }
  return pg(url, init);
};
const A = await import('../../supabase/functions/presence/routes/assets.ts');
const { trashMedia } = await import('../../supabase/functions/presence/lib/media.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex(1, 1), OLD = hex(2, 1), NEW = hex(2, 2), OTHER = hex(2, 3), DISH = hex(3, 1);
const site = { id: SITE, client_id: hex(9, 1), status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@example.test', jwt: 'jwt-owner', member: { site_id: SITE, role: 'business_owner' } };
const file = (id, over = {}) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: `Photo ${id.slice(0, 4)}`, mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, tags: [], collection: '', metadata: {}, brand: false, asset_status: 'approved', client_private: false, deleted_at: null, trashed_at: null, created_at: '2026-12-01T00:00:00Z', ...over });
const world = () => ({
  presence_media: [file(OLD), file(NEW), file(OTHER)],
  presence_settings: [{ site_id: SITE, cover_media_id: OLD, blocks: [{ id: 'g1', type: 'gallery', images: [{ media_id: OLD }] }, { id: 't1', type: 'richtext', body: 'Hello' }], pages: [], page_seo: {}, updated_at: '2026-12-13T10:00:00.000000+00:00' }],
  presence_offerings: [{ id: DISH, site_id: SITE, name: 'Bread', media_id: OLD, deleted_at: null, is_visible: true }],
  presence_posts: [], presence_deliverables: [], presence_content_library: [], presence_change_events: [],
  presence_entitlements: [{ client_id: hex(9, 1), product: 'presence', plan: 'presence', status: 'active' }],
  presence_customer_costs: [], presence_project_messages: [], presence_support_messages: [],
});
const row = (id) => db.tables.presence_media.find((m) => m.id === id);
const body = async (res) => ({ status: res.status, json: await res.json().catch(() => null) });
const replace = (id, withId) => quiet(async () => body(await A.handleAssetReplace(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ with: withId }) }), site, owner, id, {})));

// ═══ 1. L11 #3: Replace retires the old file only once every use has moved ═══
{
  db.reset(world());
  db.failMethod.set('presence_offerings', 'PATCH');   // moving the menu item's photo is refused
  const r = await replace(OLD, NEW);
  db.failMethod.delete('presence_offerings');
  ok('replace, a move refused: it says it didn\'t finish (was: ok)', r.status >= 500 && r.json?.data?.ok !== true, `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  ok('replace, a move refused: the old file is not retired (was: deleted, so the page pointed at a retired file)', row(OLD)?.deleted_at === null, JSON.stringify(row(OLD)));
}
{
  db.reset(world());
  db.fail.add('presence_offerings');   // the read of which menu items use it fails
  const r = await replace(OLD, NEW);
  db.fail.delete('presence_offerings');
  ok('replace, a read of the uses refused: it stops, and the old file stays', r.status >= 500 && row(OLD)?.deleted_at === null, `${r.status} ${JSON.stringify(row(OLD))}`);
}
{
  db.reset(world());
  // an editor tab saves a new section between the replace's read and its write
  beforeSettingsPatch = () => { const s = db.tables.presence_settings[0]; s.blocks = [...s.blocks, { id: 'new-1', type: 'richtext', body: 'Saved a moment ago' }]; s.updated_at = '2026-12-13T10:00:05.000000+00:00'; };
  const r = await replace(OLD, NEW);
  const s = db.tables.presence_settings[0];
  ok('replace, a save landing in between: it is kept (was: the sections written back from the copy read before it)', s.blocks.some((b) => b.id === 'new-1'), JSON.stringify(s.blocks).slice(0, 200));
  ok('…and the photo still moved everywhere, and the old file retired', r.status === 200 && s.cover_media_id === NEW && JSON.stringify(s.blocks).includes(NEW) && !JSON.stringify(s.blocks).includes(OLD) && db.tables.presence_offerings[0].media_id === NEW && !!row(OLD)?.deleted_at, `${r.status} ${JSON.stringify(s).slice(0, 200)}`);
}
{
  db.reset(world());
  const r = await replace(OLD, NEW);
  ok('replace, everything working: moved and retired, as before', r.status === 200 && r.json?.data?.ok === true && db.tables.presence_settings[0].cover_media_id === NEW && !!row(OLD)?.deleted_at);
}
{
  // approving a staged replacement goes through the same move
  db.reset(world());
  Object.assign(row(NEW), { asset_status: 'pending', metadata: { replaces: OLD, pending_replace: true } });
  db.failMethod.set('presence_settings', 'PATCH');
  const r = await quiet(async () => body(await A.handleAssetStatus(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ action: 'approve' }) }), site, { ...owner, kind: 'staff' }, NEW, {})));
  db.failMethod.delete('presence_settings');
  ok('approving a staged replacement, a move refused: not approved, the old file stays (was: retired, the new one approved)', r.status >= 500 && row(OLD)?.deleted_at === null && row(NEW)?.asset_status === 'pending', `${r.status} ${row(NEW)?.asset_status} ${JSON.stringify(row(OLD)?.deleted_at)}`);
}
{
  // Undo goes through it too: when the move fails part-way, the version brought back stays live
  db.reset(world());
  Object.assign(row(OLD), { deleted_at: '2026-12-12T00:00:00Z', metadata: { replaced_by: NEW } });
  Object.assign(row(NEW), { metadata: { replaces: OLD } });
  db.tables.presence_settings[0].cover_media_id = NEW; db.tables.presence_offerings[0].media_id = NEW;
  db.failMethod.set('presence_offerings', 'PATCH');
  const r = await quiet(async () => body(await A.handleAssetRollback(site, owner, NEW, {})));
  db.failMethod.delete('presence_offerings');
  ok('undo, a move refused: it says so, and retires nothing (was: the current file retired)', r.status >= 500 && row(NEW)?.deleted_at === null && /Undo again/.test(String(r.json?.message || '')), `${r.status} ${JSON.stringify(r.json)} new ${JSON.stringify(row(NEW)?.deleted_at)}`);
  ok('…and the previous version stays live, since the cover already points at it (PR 695 review: it was put away again)', row(OLD)?.deleted_at === null && db.tables.presence_settings[0].cover_media_id === OLD, `old ${JSON.stringify(row(OLD)?.deleted_at)} cover ${db.tables.presence_settings[0].cover_media_id === OLD ? 'OLD' : 'NEW'}`);
  db.failMethod.delete('presence_offerings');
  const again = await quiet(async () => body(await A.handleAssetRollback(site, owner, NEW, {})));
  ok('…and Undo again finishes: every use on the previous version, the newer one retired', again.status === 200 && db.tables.presence_offerings[0].media_id === OLD && !!row(NEW)?.deleted_at, `${again.status} ${JSON.stringify(again.json).slice(0, 160)}`);
}

// ═══ 2. L11 #5: the page can't write the notes the server trusts ═══
{
  db.reset(world());
  const res = await quiet(() => A.handleAssetUpdate(new Request('http://stub.local/x', { method: 'PATCH', body: JSON.stringify({ name: 'Front window', metadata: { replaces: OTHER, pending_replace: true, approved_by: 'me@example.test', approved_at: '2026-12-13T00:00:00Z', edited_from: OLD, edited_from_name: 'Front', edited_at: '2026-12-13T09:00:00Z', edits: ['crop', 'rotate'] } }) }), site, owner, NEW, {}));
  const m = row(NEW)?.metadata || {};
  ok('a file\'s details: the keys the server trusts are not written (was: replaces, pending_replace, approved_by written)', res.status === 200 && !('replaces' in m) && !('pending_replace' in m) && !('approved_by' in m) && !('approved_at' in m), JSON.stringify(m));
  ok('…and the photo editor\'s own notes still are', m.edited_from === OLD && m.edited_from_name === 'Front' && m.edited_at === '2026-12-13T09:00:00Z' && Array.isArray(m.edits) && m.title === 'Front window', JSON.stringify(m));
  const big = await quiet(() => A.handleAssetUpdate(new Request('http://stub.local/x', { method: 'PATCH', body: JSON.stringify({ metadata: { edits: 'x'.repeat(100_000) } }) }), site, owner, NEW, {}));
  ok('…and the notes have a size limit', big.status >= 400 || JSON.stringify(row(NEW)?.metadata || {}).length < 20_000, String(big.status));
}

// ═══ 3. L11 #6: Duplicate keeps the limits, the privacy and the waiting ═══
{
  db.reset(world());
  usage = { files: 500, bytes: 1000 };
  const r = await quiet(async () => body(await A.handleAssetDuplicate(site, owner, OTHER, {})));
  usage = null;
  ok('duplicate at the file limit: refused, as an upload is (was: copied past it)', r.status === 409 && db.tables.presence_media.length === 3, `${r.status} ${db.tables.presence_media.length} files`);
  db.reset(world());
  Object.assign(row(OTHER), { client_private: true });
  const p = await quiet(async () => body(await A.handleAssetDuplicate(site, owner, OTHER, {})));
  const copy = db.tables.presence_media.find((m) => m.id === p.json?.data?.asset?.id);
  ok('duplicate of a file private to its client: the copy is private too (was: shown in the shared views)', p.status === 201 && copy?.client_private === true, `${p.status} ${JSON.stringify(copy)}`);
  db.reset(world());
  Object.assign(row(OTHER), { asset_status: 'pending', metadata: { submitted_by: 'designer@example.test', approved_by: 'nobody' } });
  const w = await quiet(async () => body(await A.handleAssetDuplicate(site, owner, OTHER, {})));
  const copy2 = db.tables.presence_media.find((m) => m.id === w.json?.data?.asset?.id);
  ok('duplicate of a file waiting for approval: the copy waits too (was: an approved twin)', w.status === 201 && copy2?.asset_status === 'pending' && !('approved_by' in (copy2?.metadata || {})), `${w.status} ${JSON.stringify(copy2)}`);
}

// ═══ 4. L06 #5: Delete asks about receipts and attachments, and a failed check keeps the file ═══
for (const [label, table, rowOf] of [
  ['a cost\'s receipt', 'presence_customer_costs', (id) => ({ id: hex(5, 1), site_id: SITE, label: 'Paint', amount_cents: 1000, spent_on: '2026-12-01', receipt_media_id: id, deleted_at: null })],
  ['a project message\'s attachment', 'presence_project_messages', (id) => ({ id: hex(5, 2), site_id: SITE, body: 'Here it is', attachment_media_id: id, deleted_at: null })],
  ['a support message\'s attachment', 'presence_support_messages', (id) => ({ id: hex(5, 3), site_id: SITE, body: 'Photo of the problem', attachment_media_id: id, deleted_at: null })],
]) {
  db.reset(world());
  db.tables[table] = [rowOf(OTHER)];
  const r = await quiet(() => trashMedia(SITE, OTHER, 'owner@example.test'));
  ok(`delete: a file used as ${label} is refused, and says so (was: moved to the Trash)`, r.error === 'in_use' && row(OTHER)?.trashed_at === null, JSON.stringify(r));
}
{
  db.reset(world());
  db.fail.add('presence_content_library');   // one of the checks can't be read
  const r = await quiet(() => trashMedia(SITE, OTHER, 'owner@example.test'));
  db.fail.delete('presence_content_library');
  ok('delete: a check that can\'t be read keeps the file, "couldn\'t check, try again" (was: read as not used, trashed)', r.error === 'usage_unknown' && row(OTHER)?.trashed_at === null, JSON.stringify(r));
  const routed = await quiet(async () => { db.fail.add('presence_customer_costs'); const x = await body(await A.handleAssetDelete(site, owner, OTHER, {})); db.fail.delete('presence_customer_costs'); return x; });
  ok('…and Files\' Delete answers it as try again (502)', routed.status === 502 && row(OTHER)?.trashed_at === null, `${routed.status} ${JSON.stringify(routed.json)}`);
  db.reset({ ...world(), presence_customer_costs: undefined });
  delete db.tables.presence_customer_costs;
  const r2 = await quiet(() => trashMedia(SITE, OTHER, 'owner@example.test'));
  ok('delete: with nothing using it, it goes to the Trash, as before', r2.ok === true && !!row(OTHER)?.trashed_at, JSON.stringify(r2));
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
