// ── Builder item 290: the video's own picture, copied into the site's Files on a save ──
//   deno run --allow-read --allow-env --allow-net tests/presence/video_picture_290_test.mjs
// A YouTube or Vimeo video with no cover the owner chose shows its own picture, from the site's own
// files. Real saves (PUT /settings, and a saved section) against a pretend database, storage and pretend
// YouTube and Vimeo: what is asked, of whom, and what is kept (A); every place a video can be (B); when
// nothing is asked (C); Vimeo's two steps (D); every way a picture can't be had, none of which stops the
// save (E); the time limit and the address guard (F); locked sections, stale saves and other people's
// pictures (G); saved sections (H); an owner who puts a better picture in its place in Files (I); and
// the published page, from the save on (J). Nothing here leaves this computer; every business is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, withClock } from './clock.mjs';
pinClock('2026-12-21T19:00:00Z');
const db = installFakePostgrest({ unique: { presence_settings: [['site_id']] } });
const pretendDb = globalThis.fetch;

// ── the pretend outside ──
let OUT = [], ANSWER = () => new Response('', { status: 404 }), PUTS = [];
const jpeg = (w, h, pad = 0) => { const b = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 17, 0, 2, 17, 1, 3, 17, 1, 0xff, 0xd9); const o = new Uint8Array(b.length + pad); o.set(b); return o; };
const pic = (w = 1280, h = 720, init = {}) => new Response(jpeg(w, h), { status: 200, headers: { 'Content-Type': 'image/jpeg' }, ...init });
const J = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url));
  if (u.host === 'db.test' && u.pathname.startsWith('/storage/v1/object/upload/sign/')) {
    if ((init.method || 'GET') === 'PUT') { PUTS.push({ path: u.pathname, type: init.headers['Content-Type'], bytes: init.body.length }); return STORE(init); }
    return (u.pathname.includes('/upload/sign/') && ASKED_STORE) ? ASKED_STORE(init, u) : Promise.resolve(J({ url: u.pathname.replace('/storage/v1', '') + '?token=t' }));
  }
  if (u.host === 'db.test' && u.pathname === '/storage/v1/object/copy') return Promise.resolve(J({}));
  if (u.host === 'db.test' && u.pathname.startsWith('/storage/')) return Promise.resolve(J([]));
  if (u.host === 'db.test') return pretendDb(url, init);
  OUT.push({ url: u.href, redirect: init.redirect, ua: init.headers?.['User-Agent'], signal: !!init.signal, referrer: init.headers?.Referer });
  return Promise.resolve(ANSWER(u, init));
};
let STORE = () => Promise.resolve(J({})), ASKED_STORE = null;   // the file store's answers: to a picture sent, and to where it may go
let NAMES = async (_host, type) => (type === 'A' ? ['142.250.72.14'] : []);
Object.defineProperty(Deno, 'resolveDns', { configurable: true, value: (...a) => NAMES(...a) });

const P = '../../supabase/functions/presence';
const VP = await import(`${P}/lib/video_picture.ts`);
const { handleSettings } = await import(`${P}/routes/content.ts`);
const { handleContentLibrarySave, handleContentLibraryUpdate } = await import(`${P}/routes/content_library.ts`);
const { handleAssetReplace, handleAssetRollback, handleAssetDuplicate } = await import(`${P}/routes/assets.ts`);
const { validateBlocks } = await import(`${P}/lib/site_blocks.ts`);
const { svc } = await import(`${P}/lib/db.ts`);
const { withDraftVersion, DRAFT_VERSION_HEADER } = await import(`${P}/lib/optimistic_lock.ts`);
const { draftHashForSite } = await import(`${P}/lib/draft_hash.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const clone = (x) => JSON.parse(JSON.stringify(x));
const SITE = '29029029-0000-4000-8000-000000000001', OTHER = '29029029-0000-4000-8000-000000000002';
const site = { id: SITE, status: 'ready', edition: 'presence' };
const client = { kind: 'client', userId: 'u1', tenantId: null, role: 'client', email: 'owner@larkspur.example', jwt: 'jwt', requestId: 'r1' };
const studio = { ...client, scope: { site_id: SITE } };
const BUNNY = 'aqz-KE-bpKQ', YT = `https://www.youtube.com/watch?v=${BUNNY}`, KEY = `youtube:${BUNNY}`;
const COVER = '29000000-0000-4000-8000-00000000c0c0';
// eleven letters each, so every video in here is a new one to the server
let n = 0; const fresh = () => `video${String(++n).padStart(6, '0')}`;
const link = (id) => `https://youtu.be/${id}`;

const start = (blocks = [], pages = []) => {
  db.tables.presence_settings = [{ site_id: SITE, blocks: clone(blocks), pages: clone(pages), updated_at: '2026-12-21T18:00:00Z' }];
  db.tables.presence_media = []; db.tables.presence_change_events = []; db.tables.presence_content_library = [];
  db.log.length = 0; OUT = []; PUTS = [];
};
const put = async (payload, who = studio, headers = {}) => {
  const r = await handleSettings(new Request('https://db.test/functions/v1/presence/settings', { method: 'PUT', body: JSON.stringify(payload), headers }), svc, site, who, {});
  return { status: r.status, body: await r.json().catch(() => null) };
};
const kept = () => db.tables.presence_settings[0];
const files = () => db.tables.presence_media;
const asked = () => OUT.map((o) => o.url.replace('https://', ''));
const fileReads = () => db.log.filter((l) => l.method === 'GET' && l.url.includes('/presence_media')).length;
const YOUTUBE = (u) => (u.host === 'i.ytimg.com' && u.pathname.endsWith('/maxresdefault.jpg') ? pic() : new Response('', { status: 404 }));

// a whole draft: it has a version the editor names on each save, and it can be published
const whole = { id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: null, custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0' };
const draft = () => { db.reset({
  presence_sites: [{ ...whole }], presence_settings: [{ site_id: SITE, pages: [], page_seo: {}, blocks: [{ type: 'richtext', body: 'Hi' }], nav: null, updated_at: '2026-12-21T18:00:00Z' }],
  presence_identity: [{ site_id: SITE, business_name: 'Larkspur Joinery', tagline: 'Made by hand', description: '', story: '' }], presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [],
  presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], presence_sales_templates: [], presence_content_library: [],
}); OUT = []; PUTS = []; };

// ═══ A · a new link, saved ═══
{
  start([{ type: 'title', text: 'Hello' }]); ANSWER = YOUTUBE;
  const r = await put({ blocks: [{ type: 'title', text: 'Hello' }, { type: 'video', title: 'See us', url: YT, caption: 'Two minutes in the workshop' }] });
  const v = kept().blocks[1], f = files()[0];
  ok('A1. the save lands, with the video’s own picture beside its link, in the draft and in the answer', r.status === 200 && v.thumb?.of === KEY && v.thumb.id === f?.id && r.body.data.blocks[1].thumb?.id === f.id, JSON.stringify([r.status, v, f]));
  ok('A2. …asked of YouTube’s own picture host, once', asked().join() === `i.ytimg.com/vi/${BUNNY}/maxresdefault.jpg`, asked().join());
  ok('A3. …through the guard’s fetch: a time limit, no redirect followed, and nothing said about whose site it is', OUT[0].redirect === 'manual' && OUT[0].signal && OUT[0].ua === 'StudioOS/1.0' && !OUT[0].referrer, JSON.stringify(OUT[0]));
  ok('A4. it is a picture in the site’s Files like any other: its size, a description, a folder, and which video it is of', f.site_id === SITE && f.width === 1280 && f.height === 720 && f.mime === 'image/jpeg' && f.alt_text === 'Cover of the video “Two minutes in the workshop”' && f.collection === 'Video covers' && f.metadata.video === KEY && f.metadata.source === 'youtube' && PUTS.length === 1, JSON.stringify([f, PUTS]));
  ok('A5. what is kept draws as the section’s cover', validateBlocks(kept().blocks).find((b) => b.type === 'video').thumb.id === f.id);

  // the editor's own form writes the section anew, without the picture it was given
  OUT = [];
  const again = await put({ blocks: [{ type: 'title', text: 'Hi' }, { type: 'video', title: 'See us', url: YT, caption: 'Now three minutes' }] });
  ok('A6. saved again without it: the same picture is put back from Files, and YouTube isn’t asked', again.status === 200 && kept().blocks[1].thumb?.id === f.id && !OUT.length && files().length === 1, asked().join());
  const next = fresh();
  await put({ blocks: [{ type: 'video', title: 'See us', url: link(next), thumb: clone(v.thumb) }] });
  ok('A7. a new link gets the new video’s picture, never the last one’s', kept().blocks[0].thumb?.of === `youtube:${next}` && kept().blocks[0].thumb.id !== f.id && files().length === 2, JSON.stringify(kept().blocks[0].thumb));
}

// ═══ B · every place a video can be ═══
{
  const [a, b, c, d] = [fresh(), fresh(), fresh(), fresh()];
  start(); ANSWER = YOUTUBE;
  await put({
    blocks: [{ type: 'video', url: link(a) }, { type: 'stack', items: [{ kind: 'heading', text: 'Hi' }, { kind: 'video', url: `${link(b)}?t=90` }] }],
    pages: [{ slug: 'work', title: 'Work', blocks: [{ type: 'columns', id: 'cols', columns: [{ body: '', block: { type: 'video', url: link(c) } }, { body: '', block: { type: 'stack', items: [{ kind: 'video', url: link(d) }, { kind: 'video', url: link(a) }] } }] }] }],
  });
  const h = kept().blocks, cols = kept().pages[0].blocks[0].columns;
  const got = [h[0].thumb, h[1].items[1].thumb, cols[0].block.thumb, cols[1].block.items[0].thumb, cols[1].block.items[1].thumb].map((t) => t?.of);
  ok('B1. Home, a Blocks section, an own page, a column, and a Blocks section in a column', got.join() === [a, b, c, d, a].map((x) => `youtube:${x}`).join(), got.join());
  ok('B2. one video in two places is one picture', OUT.length === 4 && files().length === 4 && h[0].thumb.id === cols[1].block.items[1].thumb.id, String(OUT.length));
  start(); const six = Array.from({ length: 6 }, fresh);
  const blocks = six.map((x) => ({ type: 'video', url: link(x) }));
  await put({ blocks });
  const first = kept().blocks.filter((x) => x.thumb).length;
  await put({ blocks: kept().blocks });
  ok(`B3. six new videos at once: ${VP.AT_ONCE} pictures with this save, the rest with the next`, first === VP.AT_ONCE && kept().blocks.every((x) => x.thumb) && OUT.length === 6, `${first} ${OUT.length}`);
}

{
  const [a, b] = [fresh(), fresh()], short = (id) => `https://www.youtube.com/shorts/${id}`;
  start(); ANSWER = (u) => (u.pathname === `/vi/${a}/oardefault.jpg` ? pic(1080, 1920) : YOUTUBE(u));
  await put({ blocks: [{ type: 'video', url: short(a) }, { type: 'video', url: short(b) }] });
  const [one, two] = [a, b].map((x) => files().find((f) => f.metadata.video === `youtube:${x}`));
  ok('B4. a Short gets its own upright picture, or the wide one when it has none', one?.height === 1920 && two?.width === 1280 && asked().filter((x) => x.includes(a)).join() === `i.ytimg.com/vi/${a}/oardefault.jpg` && asked().filter((x) => x.includes(b)).length === 2, asked().join());
}

// ═══ C · when nothing is asked ═══
{
  start(); ANSWER = YOUTUBE;
  await put({ blocks: [{ type: 'video', url: link(fresh()), poster_id: COVER, thumb: { of: KEY, id: OTHER } }] });
  ok('C1. a cover of the owner’s own: nothing is asked, Files isn’t read, and no other picture is kept beside it', !OUT.length && !fileReads() && !('thumb' in kept().blocks[0]) && kept().blocks[0].poster_id === COVER);
  await put({ blocks: [{ type: 'video', url: 'https://cdn.larkspur.example/tour.mp4' }, { type: 'video', url: 'https://www.youtube.com/playlist?list=PL1' }, { type: 'video', url: 'https://www.facebook.com/watch/?v=1' }] });
  ok('C2. a file, a playlist, or a video held elsewhere: nothing', !OUT.length && !fileReads() && !kept().blocks.some((x) => 'thumb' in x));
  await put({ blocks: [{ type: 'richtext', body: 'Words' }] }); await put({ tagline: 'Baked daily' });
  ok('C3. a save with no video in it costs nothing more', !OUT.length && !fileReads());
}

// ═══ D · Vimeo ═══
{
  const VI = (at, id = 22439234) => (u) => (u.host === 'vimeo.com' && u.pathname === '/api/oembed.json' ? J({ type: 'video', video_id: id, thumbnail_url: at }) : u.host === 'i.vimeocdn.com' ? pic() : new Response('', { status: 404 }));
  start(); ANSWER = VI('https://i.vimeocdn.com/video/145027281-cf3e-d_1280?region=us');
  await put({ blocks: [{ type: 'video', url: 'https://vimeo.com/22439234' }] });
  ok('D1. Vimeo is asked where the picture is, then its picture host for it', asked().join(' ') === 'vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F22439234&width=1280 i.vimeocdn.com/video/145027281-cf3e-d_1280?region=us' && kept().blocks[0].thumb?.of === 'vimeo:22439234', asked().join(' '));
  ok('D2. …and with no caption it is described plainly', files()[0].alt_text === 'Cover of a Vimeo video' && files()[0].metadata.source === 'vimeo');
  start(); await put({ blocks: [{ type: 'video', url: 'https://vimeo.com/22439235/abcdef0123' }] });
  ok('D3. an unlisted video is asked for with its code', asked()[0].includes('url=https%3A%2F%2Fvimeo.com%2F22439235%2Fabcdef0123&') && kept().blocks[0].thumb?.of === 'vimeo:22439235/abcdef0123', asked()[0]);
  let id = 30000000;
  for (const [what, at] of [['another company’s address', 'https://pictures.example/x.jpg'], ['a name that only starts like Vimeo’s', 'https://i.vimeocdn.com.pictures.example/x.jpg'], ['an address that isn’t https', 'http://i.vimeocdn.com/x.jpg'], ['a port of its own', 'https://i.vimeocdn.com:8443/x.jpg'], ['this computer', 'https://127.0.0.1/x.jpg'], ['no address at all', null]]) {
    start(); ANSWER = VI(at); id++;
    const r = await put({ blocks: [{ type: 'video', url: `https://vimeo.com/${id}` }] });
    ok(`D4. told the picture is at ${what}: it isn’t asked, and the save lands`, r.status === 200 && OUT.length === 1 && !files().length && !('thumb' in kept().blocks[0]), asked().join(' '));
  }
}

// ═══ E · when the picture can't be had ═══
{
  const v = fresh(); start();
  ANSWER = (u) => (u.pathname.endsWith('/hqdefault.jpg') ? pic(480, 360) : u.pathname.endsWith('/sddefault.jpg') ? pic(120, 90) : new Response('', { status: 404 }));
  await put({ blocks: [{ type: 'video', url: link(v) }] });
  ok('E1. no large picture: the next size down, past a stand-in 120 wide', asked().map((x) => x.split('/').pop()).join() === 'maxresdefault.jpg,hq720.jpg,sddefault.jpg,hqdefault.jpg' && files()[0]?.width === 480, asked().join());
  const says = async (what, answer, want = 1) => {
    start(); ANSWER = answer; const id = fresh();
    const r = await put({ blocks: [{ type: 'video', url: link(id), thumb: { of: `youtube:${id}`, id: OTHER } }] });
    ok(`E2. ${what}: the save lands, with no picture`, r.status === 200 && kept().blocks[0].url === link(id) && !('thumb' in kept().blocks[0]) && !files().filter((f) => !f.deleted_at).length && OUT.length >= want, JSON.stringify([r.status, kept().blocks[0], files().length, OUT.length]));
    return id;
  };
  await says('a video that isn’t there', () => new Response('', { status: 404 }), 4);
  await says('a refusal', () => new Response('no', { status: 403 }), 4);
  await says('a redirect, which isn’t followed', (u) => (u.host === 'i.ytimg.com' ? new Response(null, { status: 302, headers: { Location: 'https://pictures.example/x.jpg' } }) : pic()), 4);
  ok('E3. …(and only YouTube was asked)', OUT.every((o) => o.url.startsWith('https://i.ytimg.com/')));
  await says('a page where a picture should be', () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
  await says('a file that says it is a picture and isn’t', () => new Response('not one', { status: 200, headers: { 'Content-Type': 'image/jpeg' } }));
  await says('a picture that says it is 3 MB or more', () => pic(1280, 720, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '4000000' } }));
  await says('one that doesn’t say, and is', () => new Response(new ReadableStream({ start(c) { c.enqueue(jpeg(1280, 720, 2_000_000)); c.enqueue(new Uint8Array(2_000_000)); c.close(); } }), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }));
  await says('the line dropping', () => Promise.reject(new TypeError('connection reset')));
  // not asked again for ten minutes, then once more
  const id = await says('a video with no picture yet', () => new Response('', { status: 404 }), 4);
  OUT = []; ANSWER = YOUTUBE; await put({ blocks: [{ type: 'video', url: link(id) }] });
  const soon = OUT.length;
  await withClock('2026-12-21T19:11:00Z', () => put({ blocks: [{ type: 'video', url: link(id) }] }));
  ok('E4. it isn’t asked for again on every save, only ten minutes on', soon === 0 && OUT.length === 1 && !!kept().blocks[0].thumb, `${soon} ${OUT.length}`);
  // Files is full
  start(); ANSWER = YOUTUBE; Deno.env.set('MAX_MEDIA_FILES', '1');
  const real = globalThis.fetch; globalThis.fetch = (u, i) => (String(u).includes('/rpc/presence_media_usage') ? Promise.resolve(J([{ files: 5000, bytes: 1 }])) : real(u, i));
  const full = await put({ blocks: [{ type: 'video', url: link(fresh()) }] });
  globalThis.fetch = real; Deno.env.delete('MAX_MEDIA_FILES');
  ok('E5. no room left in Files: the save lands, with no picture', full.status === 200 && !files().length && !kept().blocks[0].thumb, JSON.stringify([full.status, files().length]));
  // the database can't say what is in Files
  start(); const own = { of: KEY, id: COVER };
  globalThis.fetch = (u, i) => (String(u).includes('/presence_media?') ? Promise.resolve(J({ message: 'busy' }, 503)) : real(u, i));
  const busy = await put({ blocks: [{ type: 'video', url: YT, thumb: own }] }); globalThis.fetch = real;
  ok('E6. Files can’t be read just now: the section keeps the picture it came with, and nothing is copied twice', busy.status === 200 && kept().blocks[0].thumb?.id === COVER && !OUT.length, JSON.stringify([busy.status, kept().blocks[0], OUT.length]));
}

// ═══ F · the time limit, and the guard ═══
{
  ok('F1. every ask of one save shares five seconds', VP.PICTURE_MS === 5000);
  const limit = AbortSignal.timeout; AbortSignal.timeout = (ms) => limit.call(AbortSignal, ms === VP.PICTURE_MS ? 60 : ms);
  const took = async (f) => { const t = performance.now(); const r = await f(); return [r, performance.now() - t]; };
  start(); ANSWER = (_u, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason)));
  const [slow, ms] = await took(() => put({ blocks: [{ type: 'video', url: link(fresh()) }, { type: 'video', url: 'https://vimeo.com/41000001' }] }));
  ok('F2. a company that never answers: given up at the limit, once for both videos, and the save lands', slow.status === 200 && ms < 2000 && OUT.length === 2 && !kept().blocks.some((x) => x.thumb), `${slow.status} ${Math.round(ms)}ms ${OUT.length}`);
  start(); ANSWER = YOUTUBE; const names = NAMES; NAMES = () => new Promise(() => {});
  const [deaf, ms2] = await took(() => put({ blocks: [{ type: 'video', url: link(fresh()) }] }));
  ok('F3. a name that can’t be looked up in time: the same', deaf.status === 200 && ms2 < 2000 && !OUT.length && !kept().blocks[0].thumb, `${Math.round(ms2)}ms ${OUT.length}`);
  // the file store itself: slow to say where the picture goes, slow to take it, or the line drops
  NAMES = names;
  const store = async (what, set) => {
    start(); ANSWER = YOUTUBE; set();
    const [r, took3] = await took(() => put({ blocks: [{ type: 'video', url: link(fresh()) }] }));
    STORE = () => Promise.resolve(J({})); ASKED_STORE = null;
    ok(`F5. ${what}: the same, and nothing half-made is left in Files`, r.status === 200 && took3 < 2000 && !kept().blocks[0].thumb && !files().filter((f) => !f.deleted_at).length, `${r.status} ${Math.round(took3)}ms ${JSON.stringify(files())}`);
  };
  const never = (init) => new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal.reason)));
  const orStop = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(J({})), 2500))]);   // a test never hangs on it
  await store('a file store that never takes the picture', () => { STORE = (init) => orStop(never(init)); });
  await store('one that never says where it goes', () => { ASKED_STORE = (init, u) => Promise.race([never(init), new Promise((r) => setTimeout(() => r(J({ url: u.pathname.replace('/storage/v1', '') + '?token=t' })), 2500))]); });
  await store('one whose line drops', () => { STORE = () => Promise.reject(new TypeError('connection reset')); });
  AbortSignal.timeout = limit;
  start(); NAMES = async (_h, t) => (t === 'A' ? ['10.0.0.5'] : []);
  const inside = await put({ blocks: [{ type: 'video', url: link(fresh()) }] }); NAMES = names;
  ok('F4. a name that points inside our own network: the guard stops it, nothing is asked', inside.status === 200 && !OUT.length && !kept().blocks[0].thumb);
}

// ═══ G · locks, stale saves, other people's pictures ═══
{
  const v = fresh(), key = `youtube:${v}`, ours = '29000000-0000-4000-8000-0000000000aa', lock = { id: 'lock-290a', words: false };
  const locked = { type: 'video', title: 'See us', url: link(v), lock, thumb: { of: key, id: ours } };
  const inFiles = () => { db.tables.presence_media = [{ id: ours, site_id: SITE, alt_text: 'Cover of a YouTube video', metadata: { video: key }, deleted_at: null }]; };
  start([locked, { type: 'richtext', body: 'Hi' }]); inFiles(); ANSWER = YOUTUBE;
  const { thumb: _t, ...bare } = locked;
  const r = await put({ blocks: [bare, { type: 'richtext', body: 'Hello' }] }, client);
  ok('G1. a client changes another section beside a locked video, and the form left its picture out: saved, the picture still there', r.status === 200 && kept().blocks[0].thumb?.id === ours && kept().blocks[1].body === 'Hello', JSON.stringify([r.status, r.body?.message, kept().blocks[0]]));
  const forged = await put({ blocks: [{ ...locked, thumb: { of: key, id: COVER } }, { type: 'richtext', body: 'Hello' }] }, client);
  ok('G2. a client can’t put another picture in by hand: the server’s own is written', forged.status === 200 && kept().blocks[0].thumb?.id === ours);
  const other = await put({ blocks: [{ ...bare, url: YT }, { type: 'richtext', body: 'Hello' }] }, client);
  ok('G3. …nor another video: the lock refuses that as it did', other.status === 403 && other.body.error === 'section_locked' && !OUT.length);
  // the same video in another site's Files isn't this site's picture
  const w = fresh(); start(); db.tables.presence_media = [{ id: ours, site_id: OTHER, metadata: { video: `youtube:${w}` }, deleted_at: null }];
  await put({ blocks: [{ type: 'video', url: link(w), thumb: { of: `youtube:${w}`, id: ours } }] });
  ok('G4. a picture in another site’s Files isn’t taken: this site gets its own copy', kept().blocks[0].thumb?.id && kept().blocks[0].thumb.id !== ours && files().filter((f) => f.site_id === SITE).length === 1);
  const x = fresh(); start(); db.tables.presence_media = [{ id: ours, site_id: SITE, metadata: { video: `youtube:${x}` }, deleted_at: '2026-12-20T00:00:00Z' }];
  await put({ blocks: [{ type: 'video', url: link(x) }] });
  ok('G5. one the owner put in the Trash isn’t used: a new copy is made', kept().blocks[0].thumb?.id && kept().blocks[0].thumb.id !== ours && files().length === 2);
  const save = async (version, blocks) => {
    const req = new Request('https://db.test/functions/v1/presence/settings', { method: 'PUT', body: JSON.stringify({ blocks }), headers: { 'If-Match': version } });
    const r = await withDraftVersion(req, await handleSettings(req, svc, whole, studio, {}));
    return { status: r.status, version: r.headers.get(DRAFT_VERSION_HEADER), body: await r.json() };
  };
  draft(); const loaded = await draftHashForSite(whole);
  const stale = await save('an-older-draft', [{ type: 'video', url: link(fresh()) }]);
  ok('G6. a save made from an old copy is refused as before, with nothing asked and nothing copied in', !!loaded && stale.status === 409 && stale.body.error === 'stale_draft' && !OUT.length && !files().length && kept().blocks[0].type === 'richtext', JSON.stringify([stale.status, stale.body?.error, OUT.length]));
  const y = fresh(), one = await save(loaded, [{ type: 'video', url: link(y) }]);
  ok('G7. a save that copies a picture in names the version it left, picture and all', one.status === 200 && files().length === 1 && !!one.version && one.version !== loaded && one.version === await draftHashForSite(whole), JSON.stringify([one.status, loaded, one.version]));
  const two = await save(one.version, [{ type: 'video', url: link(y), title: 'See us' }]);
  ok('G8. …so the owner’s next save isn’t refused', two.status === 200 && kept().blocks[0].title === 'See us' && !!kept().blocks[0].thumb, JSON.stringify([two.status, two.body?.error]));
}

{
  // Two people hold the same version. While my video's picture is being copied in, the other's save lands: mine used to be checked
  // against what was read before the copying, land too, and put their words back without a sound.
  const save = async (version, blocks) => { const r = await handleSettings(new Request('https://db.test/functions/v1/presence/settings', { method: 'PUT', body: JSON.stringify({ blocks }), headers: { 'If-Match': version } }), svc, whole, studio, {}); return { status: r.status, body: await r.json() }; };
  draft(); const loaded = await draftHashForSite(whole), theirs = [{ type: 'richtext', title: 'About', body: 'The other person’s new words' }];
  let mate = null;
  ANSWER = async (u) => { mate ||= await save(loaded, theirs); return YOUTUBE(u); };
  const y = fresh(), mine = await save(loaded, [{ type: 'video', url: link(y) }]);
  ok('G9. somebody else’s save that lands while the picture is copied in is never put back: mine is refused, as it always was', mate?.status === 200 && mine.status === 409 && mine.body.error === 'stale_draft' && kept().blocks[0].body === theirs[0].body, JSON.stringify([mate?.status, mine.status, kept().blocks]));
  ANSWER = YOUTUBE; OUT = [];
  const again = await save(await draftHashForSite(whole), [...theirs, { type: 'video', url: link(y) }]);
  ok('G10. …and saved again on top of theirs it lands, with the picture already copied', again.status === 200 && kept().blocks.length === 2 && !!kept().blocks[1].thumb && !OUT.length && files().length === 1, JSON.stringify([again.status, OUT.length, files().length]));
}

// ═══ H · a saved section ═══
{
  const a = fresh(), b = fresh(); start(); ANSWER = YOUTUBE;
  const req = (block, method = 'POST') => new Request('https://db.test/functions/v1/presence/content-library', { method, body: JSON.stringify({ name: 'Our tour', block }) });
  const made = await handleContentLibrarySave(req({ type: 'video', title: 'Tour', url: link(a) }), site, studio, {});
  const row = db.tables.presence_content_library[0];
  ok('H1. a video in a saved section gets its picture too', made.status === 201 && row.payload.thumb?.of === `youtube:${a}` && files().length === 1, JSON.stringify([made.status, row?.payload]));
  const now = await handleContentLibraryUpdate(req({ type: 'video', title: 'Tour', url: link(b) }, 'PUT'), site, studio, row.id, {});
  ok('H2. …and when it is changed there', now.status === 200 && db.tables.presence_content_library[0].payload.thumb?.of === `youtube:${b}`, String(now.status));
  OUT = []; await handleContentLibraryUpdate(req({ type: 'richtext', body: 'Words' }, 'PUT'), site, studio, row.id, {});
  ok('H3. a saved section with no video asks nothing', !OUT.length);
}

// ═══ I · the owner puts a better picture in its place, in Files ═══
{
  const v = fresh(), key = `youtube:${v}`, better = '29000000-0000-4000-8000-0000000000bb', ask = (body) => new Request('https://db.test/functions/v1/presence/assets/x', { method: 'POST', body: JSON.stringify(body) });
  const own = { ...site, client_id: 'c1', template_slug: 'harbor', template_version: '1.0.0' }, again = () => put({ blocks: [{ type: 'video', url: link(v), title: 'See us' }] });
  const add = (id, more = {}) => db.tables.presence_media.push({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: 'The workshop door', mime: 'image/jpeg', bytes: 1000, width: 1600, height: 900, tags: [], collection: '', metadata: {}, brand: false, asset_status: 'approved', deleted_at: null, created_at: '2026-12-21T19:00:00Z', ...more });
  start(); ANSWER = YOUTUBE; await again(); const first = kept().blocks[0].thumb.id;
  Object.assign(files()[0], { created_at: '2026-12-21T18:30:00Z', tags: [], brand: false, asset_status: 'approved' });
  add(better); OUT = [];
  const r = await handleAssetReplace(ask({ with: better }), own, studio, first, {}), said = await r.json();
  ok('I1. replaced in Files: the section shows the new one', r.status === 200 && kept().blocks[0].thumb.id === better && kept().blocks[0].thumb.of === key, JSON.stringify([r.status, said, kept().blocks[0]]));
  await again();
  ok('I2. …and still does after the section is saved again; YouTube’s isn’t copied back over it', kept().blocks[0].thumb?.id === better && !OUT.length && files().length === 2, JSON.stringify([kept().blocks[0].thumb, OUT.length, files().length]));
  const back = await handleAssetRollback(own, studio, better, {}); await again();
  ok('I3. the replacement undone: the first picture again, and it stays', back.status === 200 && kept().blocks[0].thumb?.id === first && !OUT.length, JSON.stringify([back.status, kept().blocks[0].thumb]));
  const dup = await handleAssetDuplicate(own, studio, first, {}); const copy = files().find((f) => /\(copy\)/.test(String(f.metadata?.title)));
  ok('I4. a copy made in Files is a photo of its own, not the video’s picture', dup.status === 201 && !!copy && !copy.metadata.video, JSON.stringify([dup.status, copy?.metadata]));
  // a replacement waiting for approval: the page keeps the approved one until somebody says yes
  const waiting = '29000000-0000-4000-8000-0000000000dd'; add(waiting, { created_at: '2026-12-21T20:00:00Z' });
  db.tables.presence_entitlements = [{ client_id: 'c1', product: 'presence', plan: 'enterprise', status: 'active' }];
  const asks = await handleAssetReplace(ask({ with: waiting }), own, studio, first, {}); await again();
  ok('I5. one waiting for approval isn’t shown by a save: the approved one stays', asks.status === 200 && (await asks.json()).data.pending === true && files().find((f) => f.id === waiting).metadata.video === key && kept().blocks[0].thumb?.id === first, JSON.stringify([asks.status, kept().blocks[0].thumb]));
  db.tables.presence_entitlements = [];
}

// ═══ J · the published page ═══
{
  const { serializeDraft } = await import(`${P}/lib/serializer.ts`), { renderSnapshot, getTemplate } = await import(`${P}/lib/render.ts`), { unresolveBlockMedia } = await import(`${P}/lib/site_blocks.ts`);
  const publish = async () => { const { snapshot, mediaManifest } = await serializeDraft(SITE, getTemplate('harbor', '1.0.0').manifest, { templateSlug: 'harbor', templateVersion: '1.0.0', now: '2026-12-21T20:00:00Z' }); return { snapshot, mediaManifest, out: await renderSnapshot(snapshot, { baseUrl: 'https://larkspur.example', formEndpoint: 'https://db.test/f' }) }; };
  const covers = (html) => [...String(html).matchAll(/<a\b[^>]*data-open="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ opens: m[1], img: /<img[^>]*src="([^"]+)"/.exec(m[2])?.[1] || '' }));
  const [a, b, c] = [fresh(), fresh(), fresh()];
  draft(); ANSWER = YOUTUBE;
  const kit = await handleContentLibrarySave(new Request('https://db.test/x', { method: 'POST', body: JSON.stringify({ name: 'Our tour', block: { type: 'video', title: 'Tour', url: link(c) } }) }), whole, studio, {});
  await handleSettings(new Request('https://db.test/functions/v1/presence/settings', { method: 'PUT', body: JSON.stringify({ blocks: [{ type: 'video', title: 'See us', url: link(a) }], pages: [{ slug: 'work', title: 'Work', blocks: [{ type: 'stack', items: [{ kind: 'video', url: link(b) }] }, { type: 'linked', ref: (await kit.json()).data.id }] }] }) }), svc, whole, studio, {});
  const { snapshot, mediaManifest, out } = await publish();
  const home = covers(out['index.html']), work = covers(out['work/index.html']), ids = files().map((f) => f.id);
  ok('J1. published: each video has its own picture as its cover, on Home, in a Blocks section and in a saved section', home.length === 1 && work.length === 2 && [...home, ...work].every((x) => x.img.startsWith('/')), JSON.stringify([home, work]));
  ok('J2. …which is the site’s own copy, sent out with the site', ids.length === 3 && ids.every((id) => mediaManifest.some((m) => JSON.stringify(m).includes(id) || JSON.stringify(m).includes(files().find((f) => f.id === id).storage_path))), JSON.stringify(mediaManifest).slice(0, 400));
  ok('J3. …and no page, stylesheet or script says a word of YouTube’s picture host', !Object.values(out).some((x) => typeof x === 'string' && /ytimg|vimeocdn/i.test(x)));
  const own = kept().blocks[0].thumb.id;
  // a published picture's file, found by its name on the site, as a restore finds it
  const fileOf = (img, sent = mediaManifest) => files().find((f) => sent.some((m) => JSON.stringify(m).includes(img) && JSON.stringify(m).includes(f.storage_path)))?.id || null;
  const idOf = (m) => fileOf(Object.values(m.variants)[0]);
  const backAgain = unresolveBlockMedia(snapshot.content.settings.blocks, idOf)[0];
  ok('J4. an earlier version put back keeps the picture, and which video it is of', backAgain.thumb?.of === `youtube:${a}` && backAgain.thumb.id === own && !backAgain.poster_id, JSON.stringify(backAgain));
  kept().blocks[0].thumb = { of: `youtube:${b}`, id: own };
  const other = await publish(), [bare, dressed] = [other, { snapshot }].map((x) => x.snapshot.content.settings.blocks[0]);
  ok('J5. a picture of another video is never shown as this one’s', covers(other.out['index.html'])[0].img === '');
  ok('J7. a version notes which video it is of on the picture itself, so a list of what changed says “the photo” and nothing more', bare.poster === null && dressed.poster.video === `youtube:${a}` && Object.keys(bare).join() === Object.keys(dressed).join(), JSON.stringify([bare, dressed]));
  const chosen = ids.find((x) => x !== own);
  kept().blocks[0] = { type: 'video', title: 'See us', url: link(a), poster_id: chosen, thumb: { of: `youtube:${a}`, id: own } };
  const now = await publish(), mine = covers(now.out['index.html'])[0].img;
  ok('J6. the owner’s own cover comes before the video’s', fileOf(mine, now.mediaManifest) === chosen && fileOf(home[0].img) === own, JSON.stringify([mine, home[0].img]));
}

// ═══ K · a site or a page copied from another, and a note that didn't save ═══
{
  // The copy's picture is a file of its own, without the note of which video it is of. The first save there used to ask YouTube
  // for it again; when YouTube no longer gave it, the cover that was there came off without a word.
  const COPY = '29029029-0000-4000-8000-000000000003', SECTION = '29000000-0000-4000-8000-0000000000c1';
  const { layoutFromSite, applyLayoutTo } = await import(`${P}/agency/kit_io.ts`);
  const { svc: s } = await import(`${P}/lib/db.ts`);
  const on = (id) => ({ ...whole, id });
  const saveOn = async (id, blocks) => { const r = await handleSettings(new Request('https://db.test/functions/v1/presence/settings', { method: 'PUT', body: JSON.stringify({ blocks }) }), s, on(id), { ...client, scope: { site_id: id } }, {}); return r.status; };
  const has = (id) => clone(db.tables.presence_settings.find((x) => x.site_id === id)?.blocks || []), own = (id) => files().filter((f) => f.site_id === id && !f.deleted_at);
  const a = fresh(), b = fresh(), c = fresh(), d = fresh();
  const copied = async () => {
    draft(); db.tables.presence_sites.push(on(COPY)); db.tables.presence_identity.push({ site_id: COPY, business_name: 'Copper Line Plumbing', tagline: '', description: '', story: '' });
    db.tables.presence_content_library = [{ id: SECTION, site_id: SITE, name: 'Our film', kind: 'block', payload: { type: 'video', url: link(d) } }];
    ANSWER = YOUTUBE;
    await saveOn(SITE, [{ type: 'video', title: 'See us', url: link(a) }, { type: 'columns', columns: [{ block: { type: 'stack', items: [{ kind: 'video', url: link(b) }] } }] }, { type: 'video', url: link(c) }, { type: 'linked', ref: SECTION }]);
    const lib = await handleContentLibraryUpdate(new Request('https://db.test/x', { method: 'PATCH', body: JSON.stringify({ block: { type: 'video', url: link(d) } }) }), site, studio, SECTION, {});
    const layout = await layoutFromSite(SITE, { label: 'Larkspur Joinery' });
    const r = await applyLayoutTo(layout, COPY, { ...client, scope: null }, { label: 'Larkspur Joinery' });
    OUT = [];
    return { lib: lib.status, applied: r.applied };
  };
  const covers = (bl) => [bl[0].thumb?.id, bl[1].columns[0].block.items[0].thumb?.id, bl[2].thumb?.id];
  const made = await copied(), before = covers(has(COPY));
  ok('K0. (the copy: four pictures of its own, each on its video, none saying which video it is of)', made.lib === 200 && made.applied && own(COPY).length === 4 && before.every((id) => own(COPY).some((f) => f.id === id)) && own(COPY).every((f) => !f.metadata.video), JSON.stringify([made, before, own(COPY)]));
  const was = await draftHashForSite(on(COPY)); await VP.ownPictures(COPY, has(COPY));
  ok('K1a. noting which video a copied picture is of leaves the draft’s version as it was, so nobody’s next save is refused for it', !!was && was === await draftHashForSite(on(COPY)) && own(COPY).filter((f) => f.metadata.video).length === 3, was);
  await copied();
  let st = await saveOn(COPY, [...has(COPY), { type: 'richtext', body: 'One new sentence' }]);
  ok('K1. the first save on it: each video keeps its picture, YouTube isn’t asked, and no picture is there twice', st === 200 && covers(has(COPY)).every((id) => own(COPY).some((f) => f.id === id)) && !OUT.length && own(COPY).length === 4, JSON.stringify([st, OUT.length, own(COPY).length]));
  ok('K2. …and each says from then on which video it is of, in the folder the others are in', covers(has(COPY)).map((id) => own(COPY).find((f) => f.id === id)).every((f, i) => f.metadata.video === `youtube:${[a, b, c][i]}` && f.metadata.source === 'youtube' && f.metadata.copied_from === 'Larkspur Joinery' && f.collection === VP.PICTURE_FOLDER), JSON.stringify(own(COPY).map((f) => [f.metadata, f.collection])));
  db.log.length = 0; await saveOn(COPY, [...has(COPY)]);
  ok('K3. …so the save after that looks once, as ever', fileReads() === 1 && !db.log.some((l) => l.method === 'PATCH' && l.url.includes('/presence_media')), String(fileReads()));
  await copied(); ANSWER = () => new Response('', { status: 404 });
  const had = covers(has(COPY)); st = await saveOn(COPY, [...has(COPY), { type: 'richtext', body: 'One new sentence' }]);
  ok('K4. YouTube no longer gives the picture: the copy’s covers stay', st === 200 && had.every(Boolean) && covers(has(COPY)).join() === had.join() && own(COPY).length === 4, JSON.stringify(covers(has(COPY))));
  // a saved section on the copy
  await copied(); const sec = db.tables.presence_content_library.find((x) => x.site_id === COPY), pic1 = sec.payload.thumb?.id;
  await handleContentLibraryUpdate(new Request('https://db.test/x', { method: 'PATCH', body: JSON.stringify({ block: { type: 'video', title: 'Our film', url: link(d) } }) }), on(COPY), studio, sec.id, {});
  ok('K5. the same for a saved section changed there', !!pic1 && sec.payload.title === 'Our film' && sec.payload.thumb?.id === pic1 && !OUT.length && own(COPY).length === 4, JSON.stringify([pic1, sec.payload, OUT.length]));
  // what a save says is no proof: only what is stored
  await copied(); const theirs = has(COPY), wrong = theirs[2].thumb.id; theirs[0].thumb.id = wrong;
  await saveOn(COPY, theirs);
  ok('K6. another picture of the site’s put in by hand isn’t taken: the video keeps its own', covers(has(COPY))[0] && covers(has(COPY))[0] !== wrong && !OUT.length, JSON.stringify([wrong, covers(has(COPY))]));
  // a new link on the copy: its own picture, asked for once
  await copied(); const e = fresh(), next = has(COPY); next[0] = { ...next[0], url: link(e) };
  await saveOn(COPY, next);
  ok('K7. a new link there gets the new video’s picture', covers(has(COPY))[0] && has(COPY)[0].thumb.of === `youtube:${e}` && !own(COPY).slice(0, 4).some((f) => f.id === has(COPY)[0].thumb.id) && OUT.length === 1, JSON.stringify([has(COPY)[0], OUT.length]));
  // one the copy's owner put in the Trash isn't brought back
  await copied(); const gone = has(COPY)[0].thumb.id; files().find((f) => f.id === gone).deleted_at = '2026-12-21T18:30:00Z';
  await saveOn(COPY, has(COPY));
  ok('K8. one put in the Trash there isn’t used: a new copy is made', !!gone && has(COPY)[0].thumb?.id && has(COPY)[0].thumb.id !== gone && OUT.length === 1);

  // the small write that says which video a picture is of fails once
  draft(); ANSWER = YOUTUBE; const real = globalThis.fetch, f1 = fresh();
  globalThis.fetch = (u, i = {}) => (i.method === 'PATCH' && String(u).includes('/presence_media?') ? Promise.resolve(J({ message: 'busy' }, 503)) : real(u, i));
  st = await saveOn(SITE, [{ type: 'video', url: link(f1) }]); globalThis.fetch = real;
  const first = has(SITE)[0].thumb?.id; OUT = [];
  const st2 = await saveOn(SITE, has(SITE));
  ok('K9. a picture whose note didn’t save: the next save knows it, and doesn’t bring a second', st === 200 && st2 === 200 && !!first && has(SITE)[0].thumb?.id === first && files().length === 1 && files()[0].metadata?.video === `youtube:${f1}` && !OUT.length, JSON.stringify([first, has(SITE)[0], files().length, OUT.length]));
}

const failed = results.filter((x) => !x).length;
console.log(`${failed ? 'FAIL' : 'PASS'}  a video’s own picture (290) — ${results.length - failed} of ${results.length}`);
if (failed) Deno.exit(1);
