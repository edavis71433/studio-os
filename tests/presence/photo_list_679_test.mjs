// ── Every photo of a site is listed, and pictures are signed for what is shown (builder item 679) ──
// GET /media is the editor's photo list: the Photos panel, the photo choosers and every "which photo is
// this" in the editor read it. The database hands back 1,000 rows at most to one read, so the list reads
// every page. Each photo's little picture is a signed address from the file store, one request each:
// ?thumbs=first signs those of the photos at work on the site and of the newest sixty, the rest say
// `thumb_later`, and ?thumbs=<ids> gives the pictures of the photos a page is about to show. Real
// index.ts, the strict stand-in database with the real 1,000 cap, a stand-in file store. Made-up names.
//   deno run --allow-read --allow-env --allow-net --allow-run tests/presence/photo_list_679_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const idOf = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const SITE = uuid('a'), OTHER = uuid('b'), CLIENT = uuid('c'), OWNER = uuid('1'), REVIEWER = uuid('2');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
const db = installFakePostgrest({ maxRows: 1000, users: { 'jwt-owner': { id: OWNER, email: 'owner@garden.example' }, 'jwt-reviewer': { id: REVIEWER, email: 'reviewer@garden.example' } }, ownSite: { 'jwt-owner': SITE, 'jwt-reviewer': SITE } });

// the file store: how many pictures were signed, for what, and how many were on their way at once
const S = { paths: [], now: 0, most: 0, fail: false };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (!u.pathname.includes('/storage/v1/object/sign/')) return inner(url, init);
  S.now++; S.most = Math.max(S.most, S.now); S.paths.push(decodeURIComponent(u.pathname.split('/presence-media/')[1]));
  await new Promise((r) => setTimeout(r, 1)); S.now--;
  return S.fail ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ signedURL: `/object/sign/presence-media/${u.pathname.split('/presence-media/')[1]}?token=t` }), { status: 200 });
};
const signed = () => { const p = S.paths, most = S.most; S.paths = []; S.most = 0; return { p, most, n: p.length }; };

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

/* ── the real index.ts, with std's serve() handed a fake listener: no socket opens ── */
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
await import('../../supabase/functions/presence/index.ts');
const { forgetWhoAsks } = await import('../../supabase/functions/_shared/auth.ts');
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => resolve(await r) }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
async function get(route, jwt = 'jwt-owner') {
  forgetWhoAsks();
  const r = await send(new Request(`http://stub.local/functions/v1/presence${route}`, { headers: { 'x-dds-user-jwt': jwt } }));
  const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { /* */ }
  return { status: r.status, body };
}

// 1,250 photos, seven to a moment, so the thousand falls inside a tie. The oldest are at work: a service's, a post's,
// one in a section, the logo, and an author's.
const N = 1250;
const at = (i) => new Date(Date.parse('2026-12-01T00:00:00Z') - Math.floor(i / 7) * 60_000).toISOString();
const photo = (i, more = {}) => ({ id: idOf(i), site_id: SITE, storage_path: `presence-media/${SITE}/${idOf(i)}.jpg`, mime: 'image/jpeg', alt_text: `Photo ${i}`, width: 800, height: 600, bytes: 1000, client_private: false, deleted_at: null, created_at: at(i), ...more });
const SERVICE = 1240, HERO = 1241, SECTION = 1242, LOGO = 1243, AUTHOR = 1244;
const world = (photos = Array.from({ length: N }, (_, i) => photo(i))) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', netlify_site_id: null, custom_domain: null, last_published_at: null }],
    presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'presence', status: 'active' }],
    clients: [{ id: CLIENT, email: 'owner@garden.example', tenant_id: 'tenant-1', name: 'Garden' }],
    presence_site_members: [{ id: uuid('5'), site_id: SITE, email: 'reviewer@garden.example', user_id: REVIEWER, role: 'client_reviewer', status: 'active' }],
    presence_media: [...photos,
      photo(5001, { client_private: true }), photo(5002, { deleted_at: '2026-12-02T00:00:00Z' }), photo(5003, { site_id: OTHER, storage_path: `presence-media/${OTHER}/x.jpg` })],
    presence_offerings: [{ id: uuid('6'), site_id: SITE, media_id: idOf(SERVICE), name: 'Lawn care', is_visible: true, deleted_at: null }],
    presence_posts: [{ id: uuid('7'), site_id: SITE, hero_media_id: idOf(HERO), title: 'Spring', deleted_at: null }],
    presence_settings: [{ site_id: SITE, cover_media_id: null, logo_media_id: idOf(LOGO), og_media_id: null, icon_media_id: null, page_seo: {}, industry_key: 'landscaping',
      blocks: [{ type: 'image', image_id: idOf(SECTION), alt: 'The crew' }], pages: [], post_authors: [{ id: 'a1', name: 'Pat', photo_media_id: idOf(AUTHOR) }] }],
    presence_content_library: [],
  });
};
const nameOf = (p) => p.split('/').pop().replace('.jpg', '');

// ═══ every photo is there ═══
{
  world(); signed();
  const r = await get('/media?thumbs=first'), rows = r.body?.data || [];
  ok(`all ${N} photos are listed, past the thousand one read gives`, r.status === 200 && rows.length === N, `${r.status}: ${rows.length}`);
  ok('…each once, the newest first', new Set(rows.map((m) => m.id)).size === N && rows.every((m, i) => i === 0 || rows[i - 1].created_at >= m.created_at), String(new Set(rows.map((m) => m.id)).size));
  ok('…none that is private to a client, deleted, or another site\'s', !rows.some((m) => [5001, 5002, 5003].map(idOf).includes(m.id)));

  // ═══ pictures for what is shown first ═══
  const s = signed(), byId = new Map(rows.map((m) => [m.id, m]));
  ok('pictures are signed for the newest sixty and the photos at work, and for no others', s.n === 65, `${s.n} signed`);
  ok('…the newest sixty have theirs', rows.slice(0, 60).every((m) => m.thumb && !m.thumb_later));
  for (const [what, i] of [['a service\'s', SERVICE], ['a post\'s', HERO], ['a section\'s', SECTION], ['the logo', LOGO], ['an author\'s', AUTHOR]])
    ok(`…and so does ${what}, however old`, !!byId.get(idOf(i))?.thumb && !byId.get(idOf(i))?.thumb_later, JSON.stringify(byId.get(idOf(i))));
  ok('every other photo says its picture comes later', rows.filter((m) => !m.thumb).length === N - 65 && rows.every((m) => !!m.thumb !== (m.thumb_later === true)), String(rows.filter((m) => !m.thumb).length));
  ok('…with the rest of what the editor reads from it', (() => { const m = byId.get(idOf(900)); return !!m && m.alt_text === 'Photo 900' && m.mime === 'image/jpeg' && Array.isArray(m.used_by) && m.width === 800; })());
}

// ═══ the pictures a page is about to show ═══
{
  world(); signed();
  const want = [700, 701, 702].map(idOf);
  const r = await get(`/media?thumbs=${want.join(',')}`), s = signed();
  ok('the pictures asked for come by photo', r.status === 200 && !Array.isArray(r.body?.data) && want.every((id) => String(r.body?.data?.[id] || '').includes(`/storage/v1/object/sign/presence-media/${SITE}/${id}.jpg`)) && Object.keys(r.body?.data || {}).length === 3, JSON.stringify(r.body).slice(0, 200));
  ok('…and nothing else is signed', s.n === 3 && s.p.map(nameOf).sort().join() === want.join(), JSON.stringify(s.p.slice(0, 5)));
  const no = await get(`/media?thumbs=${[5001, 5002, 5003].map(idOf).join(',')}`), sn = signed();
  ok('a photo private to a client, a deleted one and another site\'s have no picture here', no.status === 200 && Object.keys(no.body?.data || { x: 1 }).length === 0 && sn.n === 0, JSON.stringify(no.body).slice(0, 200));
  const many = await get(`/media?thumbs=${Array.from({ length: 90 }, (_, i) => idOf(100 + i)).join(',')}`), sm = signed();
  ok('sixty at most to one ask', many.status === 200 && Object.keys(many.body?.data || {}).length === 60 && sm.n === 60, `${sm.n}`);
  const junk = await get('/media?thumbs=nonsense,1)or(1'), sj = signed();
  ok('an ask that names no photo gets none, and never the whole list', junk.status === 200 && !Array.isArray(junk.body?.data) && Object.keys(junk.body?.data || { x: 1 }).length === 0 && sj.n === 0, JSON.stringify(junk.body).slice(0, 120));
  const rev = await get(`/media?thumbs=${want.join(',')}`, 'jwt-reviewer'), sr = signed();
  ok('someone who may not open the photo list gets no picture either', rev.status === 403 && sr.n === 0, `${rev.status} ${sr.n}`);
  S.fail = true; const down = await get(`/media?thumbs=${want.join(',')}`); S.fail = false; signed();
  ok('a picture the file store couldn\'t sign is left out, so the page can ask again', down.status === 200 && Object.keys(down.body?.data || { x: 1 }).length === 0, JSON.stringify(down.body).slice(0, 120));
}

// ═══ a page that doesn't ask that way gets every picture, as before, and never all at once ═══
{
  world(Array.from({ length: 300 }, (_, i) => photo(i))); signed();
  const r = await get('/media'), s = signed(), rows = r.body?.data || [];
  ok('without ?thumbs= every photo comes with its picture', rows.length === 300 && rows.every((m) => m.thumb && !m.thumb_later) && s.n === 300, `${rows.length} ${s.n}`);
  ok('…asked of the file store a few at a time', s.most <= 40, `${s.most} at once`);
  const f = await get('/media?thumbs=first'); const sf = signed();
  ok('…and the first ones too', (f.body?.data || []).length === 300 && sf.most <= 40, `${sf.most} at once`);
}

// ═══ a file that is no picture ═══
{
  world(Array.from({ length: 80 }, (_, i) => photo(i, i === 70 ? { mime: 'application/pdf' } : {}))); signed();
  const r = await get('/media?thumbs=first'), s = signed(), m = (r.body?.data || []).find((x) => x.id === idOf(70));
  ok('an older PDF kept with the photos is listed, with no picture to wait for', !!m && m.thumb === null && !('thumb_later' in m) && s.n === 60, `${JSON.stringify(m)} ${s.n}`);
}

// ═══ opening the editor: the list comes with the site, the same way ═══
{
  world(); signed();
  const r = await get('/site?with=media&thumbs=first'), rows = r.body?.parts?.media?.data || [], s = signed();
  ok('GET /site?with=media&thumbs=first lists every photo, with the first pictures', r.status === 200 && rows.length === N && s.n === 65, `${rows.length} listed, ${s.n} signed`);
}

// ═══ a page of the list that can't be read is a failure, never a shorter list ═══
{
  world(); signed();
  const real = globalThis.fetch; let pages = 0;
  globalThis.fetch = (url, init = {}) => { const u = decodeURIComponent(String(url)); if (u.includes('/rest/v1/presence_media?') && (init.method || 'GET') === 'GET' && ++pages === 2) return Promise.resolve(new Response('{"message":"boom"}', { status: 500 })); return real(url, init); };
  const r = await get('/media?thumbs=first'); globalThis.fetch = real; signed();
  ok('the second thousand couldn\'t be read: the answer says so, and lists nothing', r.status === 502 && r.body?.error === 'read_failed' && !r.body?.data, `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
}

// ═══ the editor reads its photos one way ═══
{
  // A part that read them by itself, without ?thumbs=first, had every photo's picture signed at once, and the older photos'
  // pictures already on the page were lost (the video's cover, and a page added from the studio, both read them so).
  const parts = [...Deno.readDirSync(new URL('../../', import.meta.url))].map((f) => f.name).filter((f) => /^presence-[\w-]+\.js$/.test(f));
  const bare = parts.flatMap((f) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url)).split('\n').flatMap((l, i) => (/["'`]\/media["'`]/.test(l) ? [`${f}:${i + 1}`] : [])));
  ok('no part of the editor asks for the whole list with every picture', parts.includes('presence-core.js') && parts.includes('presence-edit.js') && !bare.length, bare.join());
}

const passed = results.filter(Boolean).length;
console.log(`\n════ EVERY PHOTO, ITEM 679: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
