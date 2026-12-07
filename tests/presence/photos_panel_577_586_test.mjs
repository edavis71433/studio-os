// ── The editor's photo list: each photo's type, and every place a photo is at work ──
// Builder item 577 (full test of Nov 30 2026): the photo editor's Edit button never showed in the
// website editor, since GET /media left out each photo's type and the editor opens only JPEG, PNG
// and WebP. Builder item 586: a photo in a section, a gallery or an Image section, wasn't marked
// "On your site" in the editor's Photos panel, though Files marked it; the list read only
// services, updates and the cover. Real handler, in-memory PostgREST, stubbed storage. All names
// made up.
//   deno run --allow-read --allow-env --allow-net tests/presence/photos_panel_577_586_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), CLIENT = uuid('2');
const db = installFakePostgrest({});
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
const pg = globalThis.fetch;
const { handleMediaList } = await import('../../supabase/functions/presence/routes/room.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const COVER = uuid('a'), GALLERY1 = uuid('b'), GALLERY2 = uuid('c'), PAGE_PHOTO = uuid('d'), LOGO = uuid('e'), SPARE = uuid('f'), SAVED = uuid('9'), LOOSE = uuid('8'), SERVICE = uuid('7');
const LIB_ON_PAGE = uuid('6'), LIB_LOOSE = uuid('5');
const photo = (id, mime, alt, at) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, mime, alt_text: alt, client_private: false, created_at: at });
db.reset({
  presence_media: [
    photo(COVER, 'image/jpeg', 'The garden gate', '2026-11-01T00:00:00Z'),
    photo(GALLERY1, 'image/png', 'A new lawn', '2026-11-02T00:00:00Z'),
    photo(GALLERY2, 'image/webp', 'A trimmed hedge', '2026-11-03T00:00:00Z'),
    photo(PAGE_PHOTO, 'image/jpeg', 'The crew at work', '2026-11-04T00:00:00Z'),
    photo(LOGO, 'image/png', 'The logo', '2026-11-05T00:00:00Z'),
    photo(SPARE, 'image/jpeg', 'Not used anywhere', '2026-11-06T00:00:00Z'),
    photo(SAVED, 'image/jpeg', 'In a saved section on a page', '2026-11-07T00:00:00Z'),
    photo(LOOSE, 'image/jpeg', 'In a saved section no page shows', '2026-11-08T00:00:00Z'),
    photo(SERVICE, 'image/jpeg', 'Mowing', '2026-11-09T00:00:00Z'),
  ],
  presence_offerings: [{ site_id: SITE, media_id: SERVICE, name: 'Lawn care', is_visible: true, deleted_at: null }],
  presence_posts: [],
  presence_settings: [{
    site_id: SITE, cover_media_id: COVER, logo_media_id: LOGO,
    blocks: [{ type: 'gallery', title: 'Our work', image_ids: [GALLERY1, GALLERY2, GALLERY1] }, { type: 'linked', ref: LIB_ON_PAGE }],
    pages: [{ slug: 'about-us', title: 'About us', blocks: [{ type: 'image', image_id: PAGE_PHOTO, alt: 'The crew' }] }],
    page_seo: {},
  }],
  presence_content_library: [
    { id: LIB_ON_PAGE, site_id: SITE, name: 'Promise band', payload: { type: 'image', image_id: SAVED } },
    { id: LIB_LOOSE, site_id: SITE, name: 'Old banner', payload: { type: 'image', image_id: LOOSE } },
  ],
});
// the database answers; storage's signing is out of reach here, so every photo has no thumb
globalThis.fetch = (url, init) => (new URL(String(url)).hostname === 'db.test' && !String(url).includes('/storage/') ? pg(url, init) : Promise.resolve(new Response('{}', { status: 404 })));
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: 1 };
const r = await handleMediaList(site, {});
const rows = (await r.json()).data || [];
globalThis.fetch = pg;
const byId = new Map(rows.map((m) => [m.id, m]));
const used = (id) => (byId.get(id) || {}).used_by || [];

// ═══ 577: each photo's type comes with it ═══
ok('GET /media answers, with every photo', r.status === 200 && rows.length === 9);
ok('577: each photo carries its type, as stored', byId.get(COVER).mime === 'image/jpeg' && byId.get(GALLERY1).mime === 'image/png' && byId.get(GALLERY2).mime === 'image/webp');
ok('577: so the photos the photo editor can open are known', rows.every((m) => /^image\/(jpeg|png|webp)$/.test(m.mime || '')));

// ═══ 586: every place on the site counts as in use ═══
ok('586: a gallery’s photos are at work, named by their section and page', used(GALLERY1).length === 1 && /Photo gallery section “Our work” on your Home page/.test(used(GALLERY1)[0]) && used(GALLERY2).length === 1, JSON.stringify(used(GALLERY1)));
ok('586: a photo in an Image section on another page is at work there', used(PAGE_PHOTO).length === 1 && /Image section on your “About us” page/.test(used(PAGE_PHOTO)[0]), JSON.stringify(used(PAGE_PHOTO)));
ok('586: the logo and the cover photo are at work', used(LOGO).some((u) => /logo/.test(u)) && used(COVER).some((u) => /cover photo/.test(u)));
ok('586: a saved section a page shows puts its photo at work', used(SAVED).length === 1 && /saved section “Promise band” on your Home page/.test(used(SAVED)[0]), JSON.stringify(used(SAVED)));
ok('586: a saved section no page shows is not on the site', used(LOOSE).length === 0, JSON.stringify(used(LOOSE)));
ok('586: a service’s photo is still at work, as before', used(SERVICE).length === 1);
ok('586: a photo used nowhere is not', used(SPARE).length === 0);

// ═══ a database without the site icon's column still lists every photo ═══
{
  const db2 = installFakePostgrest({});
  db2.reset({ presence_media: [photo(SPARE, 'image/jpeg', 'Only one', '2026-11-06T00:00:00Z')], presence_offerings: [], presence_posts: [], presence_settings: [{ site_id: SITE, cover_media_id: null, blocks: [], pages: [] }], presence_content_library: [] });
  const pg2 = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    const u = String(url);
    if (u.includes('/storage/')) return Promise.resolve(new Response('{}', { status: 404 }));
    // the icon column is missing: PostgREST answers 400 naming it
    if (u.includes('presence_settings') && u.includes('icon_media_id')) return Promise.resolve(new Response(JSON.stringify({ code: '42703', message: 'column presence_settings.icon_media_id does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } }));
    return pg2(url, init);
  };
  const r2 = await handleMediaList(site, {});
  const rows2 = (await r2.json()).data || [];
  globalThis.fetch = pg2;
  ok('a settings read refused for the icon column reads again without it, and the list still answers', r2.status === 200 && rows2.length === 1 && rows2[0].mime === 'image/jpeg');
}

console.log(`\n════ PHOTOS PANEL 577/586: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
