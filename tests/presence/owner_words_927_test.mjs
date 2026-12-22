// ── Builder 927 (Dec 22): Replace moves a photo everywhere, and Files names every place ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_words_927_test.mjs
// Replace says "Every place now shows the new version" and puts the old file away, so any use it leaves behind goes off the
// site at the next publish. It left three: the site's own icon, a photo on a line inside an update's words, and a blog
// author's photo. Files and the editor's photo list didn't name the last two either, and the 30 day clean-up of the Trash,
// which asks the same list, would have deleted a photo a brought-back update shows. A read of the settings that failed was
// asked again without the icon whatever went wrong, so on a busy moment the icon's photo read as not used.
// Drives the real routes against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-20T18:00:00Z');
const db = installFakePostgrest({});
db.honourSelect = true;   // a column that wasn't asked for isn't answered, as in the real database: the icon wasn't
const pg = globalThis.fetch;
let missing = [], busyOnce = '', beforePostPatch = null, storeDeletes = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  const say = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/')) { if (method === 'DELETE') storeDeletes.push(u.pathname); return say({}); }
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return say([{ files: 3, bytes: 3000 }]);
  const asked = decodeURIComponent(u.search);
  if (u.pathname === '/rest/v1/presence_settings' && method === 'GET') {
    // a database its migration hasn't reached: it names the first column it doesn't have
    const gone = String(u.searchParams.get('select') || '').split(',').find((c) => missing.includes(c));
    if (gone) return say({ code: '42703', details: null, hint: null, message: `column presence_settings.${gone} does not exist` }, 400);
    if (busyOnce && asked.includes(busyOnce)) { busyOnce = ''; return say({ message: 'canceling statement due to statement timeout' }, 503); }
  }
  // someone saves the update between Replace's read of it and its write
  if (method === 'PATCH' && u.pathname === '/rest/v1/presence_posts' && beforePostPatch) { const f = beforePostPatch; beforePostPatch = null; f(); }
  return pg(url, init);
};
const A = await import('../../supabase/functions/presence/routes/assets.ts');
const { handleMediaList } = await import('../../supabase/functions/presence/routes/room.ts');
const { trashMedia } = await import('../../supabase/functions/presence/lib/media.ts');
const { runFileTrashPurge } = await import('../../supabase/functions/presence/ops/file_trash.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ': ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-00000000abcd`;
const SITE = hex(1, 1), OLD = hex(2, 1), NEW = hex(2, 2), OTHER = hex(2, 3), P1 = hex(4, 1), P2 = hex(4, 2), P3 = hex(4, 3), P4 = hex(4, 4), P5 = hex(4, 5);
const site = { id: SITE, client_id: hex(9, 1), status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@example.test', jwt: 'jwt-owner', member: { site_id: SITE, role: 'business_owner' } };
const file = (id, over = {}) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: `Photo ${id.slice(0, 8)}`, mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, tags: [], collection: '', metadata: {}, asset_status: 'approved', client_private: false, trashed_at: null, deleted_at: null, created_at: '2026-12-01T10:00:00+00:00', ...over });
const post = (id, title, body_md, over = {}) => ({ id, site_id: SITE, title, slug: title.toLowerCase().replace(/\W+/g, '-'), body_md, excerpt: '', status: 'published', hero_media_id: null, deleted_at: null, created_at: '2026-12-02T10:00:00+00:00', updated_at: '2026-12-02T10:00:00.000000+00:00', ...over });
const WORDS = `We lit the oven at dawn.\n\n![Our oven, at five](media:${OLD} "Since 1998")\n\nCome by, or see ![this](media:${OTHER}).\n\n![The front window](media:${OTHER})`;
const world = (over = {}) => ({
  presence_media: [file(OLD), file(NEW), file(OTHER)],
  presence_settings: [{ site_id: SITE, logo_media_id: null, og_media_id: null, cover_media_id: null, icon_media_id: null, blocks: [], pages: [], page_seo: {}, brand_kit: {}, industry_key: 'bakery', post_authors: [], updated_at: '2026-12-13T10:00:00.000000+00:00' }],
  presence_offerings: [], presence_posts: [], presence_deliverables: [], presence_content_library: [], presence_change_events: [],
  presence_publishes: [], presence_snapshots: [], presence_service_links: [],
  presence_entitlements: [{ client_id: hex(9, 1), product: 'presence', plan: 'presence', status: 'active' }],
  presence_customer_costs: [], presence_project_messages: [], presence_support_messages: [],
  ...over,
});
const start = (over) => { db.reset(world(over)); missing = []; busyOnce = ''; beforePostPatch = null; storeDeletes = []; };
const row = (id) => db.tables.presence_media.find((m) => m.id === id);
const settings = () => db.tables.presence_settings[0];
const words = (id) => db.tables.presence_posts.find((p) => p.id === id)?.body_md;
const body = async (res) => ({ status: res.status, json: await res.json().catch(() => null) });
const send = (x) => new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify(x) });
const replace = (id = OLD, withId = NEW) => quiet(async () => body(await A.handleAssetReplace(send({ with: withId }), site, owner, id, {})));
const usage = async (id) => { const r = await quiet(async () => body(await A.handleAssetDetail(site, id, {}))); return { labels: (r.json?.data?.usage || []).map((u) => u.label), complete: r.json?.data?.usage_complete }; };
const moved = (id) => String(words(id)).replaceAll(NEW, OLD);

// ═══ 1. the site's own icon ═══
{
  start(); settings().icon_media_id = OLD;
  const r = await replace();
  ok('927: Replace on the picture that is the site’s icon: the site’s icon is the new picture (was: still the old one, put away, so the next publish had no icon)', r.status === 200 && settings().icon_media_id === NEW && !!row(OLD).deleted_at, `${r.status} icon ${settings().icon_media_id?.slice(0, 8)}`);
  ok('927: …and the answer names the place and says to publish', (r.json?.data?.affects || []).some((a) => /site icon/.test(a)) && r.json?.data?.requires_publish === true, JSON.stringify(r.json?.data));
}

// ═══ 2. a photo inside an update's own words ═══
{
  start({ presence_posts: [
    post(P1, 'Morning bake', WORDS),
    post(P2, 'Winter hours', `Closed Monday.\n![Snow](media:${OLD.toUpperCase()})`, { status: 'draft' }),
    post(P3, 'New year', `![Loaves](media:${OLD})`, { status: 'scheduled', hero_media_id: OLD, published_at: '2027-01-01T15:00:00+00:00' }),
    post(P4, 'No photo of it', `![The front window](media:${OTHER})`),
  ] });
  const untouched = words(P4);
  const r = await replace();
  ok('927: Replace on a photo inside an update’s words: every one of them shows the new photo (was: the old one, put away)', r.status === 200 && [P1, P2, P3].every((p) => words(p).includes(NEW) && !words(p).toLowerCase().includes(OLD)), `${r.status} ${words(P1)}`);
  ok('927: …the description, the caption, the other words and the other photos stay as they were', moved(P1) === WORDS && moved(P3) === `![Loaves](media:${OLD})` && words(P4) === untouched, words(P1));
  const a = r.json?.data?.affects || [];
  ok('927: …each update is named once, one with the photo as its cover too', a.length === 3 && ['Morning bake', 'Winter hours', 'New year'].every((t) => a.filter((x) => x.includes(`“${t}”`)).length === 1), JSON.stringify(a));
  ok('927: …and its cover moved as before', db.tables.presence_posts.find((p) => p.id === P3).hero_media_id === NEW && !!row(OLD).deleted_at);
}

// ═══ 3. a blog author's photo ═══
{
  start(); settings().post_authors = [{ id: 'sam', name: 'Sam Ortiz', bio: 'Bakes.', photo_media_id: OLD }, { id: 'ana', name: 'Ana', photo_media_id: OTHER }];
  const r = await replace();
  ok('927: Replace on an author’s photo: the author has the new one, and the rest is as it was (was: the old one, put away)', r.status === 200 && JSON.stringify(settings().post_authors) === JSON.stringify([{ id: 'sam', name: 'Sam Ortiz', bio: 'Bakes.', photo_media_id: NEW }, { id: 'ana', name: 'Ana', photo_media_id: OTHER }]), JSON.stringify(settings().post_authors));
  ok('927: …and the answer says whose', (r.json?.data?.affects || []).some((x) => /Sam Ortiz’s photo/.test(x)), JSON.stringify(r.json?.data?.affects));
}

// ═══ 4. where it is used: Files, its panel, the editor's photo list, Delete ═══
{
  start({ presence_posts: [post(P1, 'Morning bake', WORDS), post(P2, 'Winter hours', `![Snow](media:${OLD})`, { status: 'draft' }), post(P3, 'Gone', `![x](media:${NEW})`, { deleted_at: '2026-12-10T10:00:00+00:00' })] });
  Object.assign(settings(), { icon_media_id: OLD, post_authors: [{ id: 'sam', name: 'Sam Ortiz', photo_media_id: OLD }] });
  const u = await usage(OLD);
  ok('927: a photo’s own panel names the updates it is inside of, and the author it shows (was: neither)', u.complete === true && u.labels.some((l) => /update “Morning bake”$/.test(l)) && u.labels.some((l) => /update “Winter hours” \(draft\)$/.test(l)) && u.labels.some((l) => /Sam Ortiz’s photo/.test(l)) && u.labels.some((l) => /site icon/.test(l)), JSON.stringify(u));
  ok('927: …and not an update that was removed', !(await usage(NEW)).labels.length);
  const list = await quiet(async () => body(await A.handleAssetsList(new Request('http://stub.local/functions/v1/presence/assets'), site, {})));
  const files = list.json?.data?.assets || list.json?.data || [];
  const used = (id) => (Array.isArray(files) ? files : []).find((f) => f.id === id)?.in_use;
  ok('927: Files lists a photo inside an update as on the site (was: not on your site)', used(OTHER) === true && used(NEW) !== true, JSON.stringify([used(OTHER), used(NEW)]));
  const room = (await quiet(async () => body(await handleMediaList(site, {})))).json?.data || [];
  const by = (id) => room.find((m) => m.id === id)?.used_by || [];
  ok('927: the editor’s photo list names them too (was: Not used on your site yet)', by(OTHER).some((l) => /update “Morning bake”/.test(l)) && by(OLD).some((l) => /Sam Ortiz’s photo/.test(l)) && by(OLD).filter((l) => /Winter hours/.test(l)).length === 1 && !by(NEW).length, JSON.stringify([by(OLD), by(OTHER)]));
  const del = await quiet(async () => body(await A.handleAssetDelete(site, owner, OTHER, {})));
  ok('927: Delete names the update, as before', del.status === 409 && /Morning bake/.test(String(del.json?.message)) && !row(OTHER).deleted_at, `${del.status} ${del.json?.message}`);
}

// ═══ 5. Undo, and approving a staged replacement, take the same road ═══
{
  start({ presence_posts: [post(P1, 'Morning bake', `![Our oven](media:${NEW})`)] });
  Object.assign(settings(), { icon_media_id: NEW, post_authors: [{ id: 'sam', name: 'Sam Ortiz', photo_media_id: NEW }] });
  Object.assign(row(OLD), { deleted_at: '2026-12-12T00:00:00+00:00', metadata: { replaced_by: NEW } });
  Object.assign(row(NEW), { metadata: { replaces: OLD } });
  const r = await quiet(async () => body(await A.handleAssetRollback(site, owner, NEW, {})));
  ok('927: Undo brings the earlier picture back as the icon, inside the update and for the author', r.status === 200 && settings().icon_media_id === OLD && words(P1).includes(OLD) && settings().post_authors[0].photo_media_id === OLD && !!row(NEW).deleted_at, `${r.status} ${words(P1)}`);
}
{
  start({ presence_posts: [post(P1, 'Morning bake', `![Our oven](media:${OLD})`)] });
  Object.assign(settings(), { icon_media_id: OLD, post_authors: [{ id: 'sam', name: 'Sam Ortiz', photo_media_id: OLD }] });
  Object.assign(row(NEW), { asset_status: 'pending', metadata: { replaces: OLD, pending_replace: true } });
  const r = await quiet(async () => body(await A.handleAssetStatus(send({ action: 'approve' }), site, { ...owner, kind: 'staff' }, NEW, {})));
  ok('927: approving a replacement that waited moves the three as well', r.status === 200 && settings().icon_media_id === NEW && words(P1).includes(NEW) && settings().post_authors[0].photo_media_id === NEW && !!row(OLD).deleted_at, `${r.status} ${words(P1)}`);
}

// ═══ 6. when something can't be read or written, nothing is put away ═══
{
  start({ presence_posts: [post(P1, 'Morning bake', `![Our oven](media:${OLD})`)] });
  db.failMethod.set('presence_posts', 'PATCH');
  const r = await replace();
  ok('927: an update that couldn’t be changed: it says so, and the old photo stays in Files', r.status === 502 && !row(OLD).deleted_at && /Morning bake|updates/.test(String(r.json?.message)), `${r.status} ${r.json?.message}`);
}
{
  start(); settings().icon_media_id = OLD; busyOnce = 'icon_media_id';
  const r = await replace();
  ok('927: a busy moment on the read of the settings: nothing is replaced on a guess (was: read again without the icon, and the old picture put away)', r.status === 502 && !row(OLD).deleted_at && settings().icon_media_id === OLD, `${r.status} ${JSON.stringify(r.json)}`);
  busyOnce = 'icon_media_id';
  const u = await usage(OLD);
  ok('927: …the panel says the list may not be whole, rather than “not used” (was: whole)', u.complete === false, JSON.stringify(u));
  busyOnce = 'icon_media_id';
  const room = (await quiet(async () => body(await handleMediaList(site, {})))).json?.data || [];
  ok('927: …the editor’s photo list says it isn’t known (was: an empty list, which reads as not used)', room.length === 3 && room.every((m) => m.used_by === null), JSON.stringify(room.map((m) => m.used_by)));
  busyOnce = 'icon_media_id';
  const t = await quiet(() => trashMedia(site, OLD, owner, 'Eric').catch((e) => ({ threw: String(e) })));
  ok('927: …and Delete keeps the file until it can check (was: the site’s icon went to the Trash)', !row(OLD).deleted_at, JSON.stringify(t));
}
{
  start({ presence_posts: [post(P1, 'Morning bake', `![Our oven](media:${OLD})`)] });
  // the update is saved from the editor between Replace's read and its write
  beforePostPatch = () => { const p = db.tables.presence_posts[0]; p.body_md = `A line written a moment ago.\n\n![Our oven](media:${OLD})`; p.updated_at = '2026-12-13T10:00:09.000000+00:00'; };
  const r = await replace();
  ok('927: words saved in between are kept, and the photo still moves (never written back from the copy read before)', r.status === 200 && words(P1) === `A line written a moment ago.\n\n![Our oven](media:${NEW})` && !!row(OLD).deleted_at, `${r.status} ${words(P1)}`);
}
{
  start({ presence_posts: [post(P1, 'Morning bake', `![Our oven](media:${OLD})`)] });
  // …and saved again each time: it gives up and says so, and the old photo stays
  const again = (n) => () => { const p = db.tables.presence_posts[0]; p.updated_at = `2026-12-13T10:00:1${n}.000000+00:00`; beforePostPatch = again(n + 1); };
  beforePostPatch = again(0);
  const r = await replace();
  ok('927: an update that keeps changing: it stops and says so, and the old photo stays', r.status === 502 && !row(OLD).deleted_at, `${r.status} ${JSON.stringify(r.json)}`);
}

// ═══ 7. a database that hasn't the newer columns yet ═══
for (const [label, gone] of [['the icon', ['icon_media_id']], ['the authors', ['post_authors']], ['either', ['icon_media_id', 'post_authors']]]) {
  start({ presence_posts: [post(P1, 'Morning bake', `![Our oven](media:${OLD})`)] });
  settings().cover_media_id = OLD; missing = gone;
  const u = await usage(OLD), r = await replace();
  ok(`927: a database without ${label} yet: the rest is still read and moved`, u.complete === true && u.labels.length === 2 && r.status === 200 && settings().cover_media_id === NEW && words(P1).includes(NEW), `${r.status} ${JSON.stringify(u)}`);
}

// ═══ 8. the 30 day clean-up asks the same list ═══
{
  const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
  start({ presence_posts: [post(P5, 'Brought back', `![Our oven](media:${OLD})`)] });
  settings().post_authors = [{ id: 'sam', name: 'Sam Ortiz', photo_media_id: OTHER }];
  for (const id of [OLD, OTHER, NEW]) Object.assign(row(id), { deleted_at: day(31), trashed_at: day(31) });
  const r = await quiet(() => runFileTrashPurge(10));
  ok('927: a photo in the Trash that an update or an author shows again comes out of it (was: deleted for good)', row(OLD)?.trashed_at === null && row(OTHER)?.trashed_at === null && r.put_back === 2, JSON.stringify(r));
  ok('927: …and one nothing shows still goes', !row(NEW) && r.deleted === 1 && storeDeletes.length === 1, JSON.stringify(r));
}

const bad = results.filter((r) => !r.p).length;
console.log(`\n════ OWNER WORDS 927: ${results.length - bad}/${results.length} ${bad ? 'FAILED' : 'PASSED'} ════`);
if (bad) Deno.exit(1);
