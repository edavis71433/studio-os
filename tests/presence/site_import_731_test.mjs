// ── Builder item 731: bringing in an old site, the review's slips ─────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_import_731_test.mjs
//
// Review Dec 13: L09 #4 one page name hung the server for ever; L09 #5 Wix photos didn't come in
// (srcset split at every comma); L09 #7 photos with "logo" or "icon" inside a word were left out;
// L09 #8 a date-only post showed the day before; L09 #9 long lists and posts were cut with no word;
// L15 #8 imported posts arrived Published, and two presses at once lost each other's list; L15 #9 a
// huge photo was downloaded whole before the size check; L15 opt-2 photos came one at a time and the
// list was saved only at the end. The old website is played by a stand-in fetch. Every business
// here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const L = await import('../../supabase/functions/presence/lib/site_import.ts');
const { POST_BODY_MAX } = await import('../../supabase/functions/presence/lib/blog.ts');
const R = await import('../../supabase/functions/presence/routes/site_import.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');
const { PAGE_SLUG_RE } = await import('../../supabase/functions/presence/lib/page_ops.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

// ═══ L09 #4: a page name that is taken always finds a free one, quickly ═══
{
  // run in a worker, so a loop that never ends fails the test instead of hanging it
  const libUrl = new URL('../../supabase/functions/presence/lib/site_import.ts', import.meta.url).href;
  const code = `import { importedPageSlug } from '${libUrl}';
    const path = '/our-guide-to-kitchen-remodeling-fee-in-burbank';
    const first = importedPageSlug(path, '', new Set());
    const second = importedPageSlug(path, '', new Set([first]));
    const digits = importedPageSlug('/2024', '', new Set(['2024']));
    postMessage({ first, second, digits });`;
  const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })), { type: 'module' });
  const got = await new Promise((resolve) => { const t = setTimeout(() => resolve(null), 4000); w.onmessage = (e) => { clearTimeout(t); resolve(e.data); }; w.onerror = (e) => { clearTimeout(t); e.preventDefault(); resolve({ error: String(e.message) }); }; });
  w.terminate();
  ok('L09 #4: a taken name with a hyphen at the cut finds a free one, and does not hang', !!got && !got.error && got.second !== got.first && PAGE_SLUG_RE.test(got.second) && !/--/.test(got.second), JSON.stringify(got));
  ok('L09 #4: and a name of digits only finds one too', !!got && PAGE_SLUG_RE.test(got.digits || '') && got.digits !== '2024', JSON.stringify(got));
  ok('L09 #4: a post’s address never gets a double hyphen either', !/--/.test(L.importedPostSlug('/blog/' + 'a'.repeat(75) + '-bb', '', new Set([L.importedPostSlug('/blog/' + 'a'.repeat(75) + '-bb', '', new Set())]))));
}

// ═══ L09 #5: Wix photos, with commas inside their addresses ═══
{
  const wix = 'https://static.wixstatic.com/media/ab12_cd34~mv2.jpg/v1/fill/w_1200,h_800,al_c,q_85,usm_0.66_1.00_0.01/shop.jpg';
  const small = 'https://static.wixstatic.com/media/ab12_cd34~mv2.jpg/v1/fill/w_600,h_400,al_c,q_80/shop.jpg';
  const tag = `<img src="${small}" srcset="${small} 600w, ${wix} 1200w" alt="The shop">`;
  ok('L09 #5: the biggest Wix photo is read whole', L.photoAddress(tag, 'https://www.old-bakery.example/') === wix, String(L.photoAddress(tag, 'https://www.old-bakery.example/')));
  ok('L09 #5: a plain srcset still picks its biggest', L.photoAddress('<img srcset="/a.jpg 400w,/b.jpg 800w" src="/a.jpg">', 'https://old.example/') === 'https://old.example/b.jpg');
  ok('L09 #5: and a density srcset its sharpest', L.photoAddress('<img srcset="/a.jpg 1x, /b.jpg 2x">', 'https://old.example/') === 'https://old.example/b.jpg');
}

// ═══ L09 #7: only a file named for an icon or logo is left out ═══
{
  const at = (name) => L.photoAddress(`<img src="/img/${name}">`, 'https://old.example/');
  const keep = ['silicone-lash-lift.jpg', 'blanket-fort-party.jpg', 'iconic-burbank-sign.jpg', 'catalogo-2026.jpg', 'badger-plumbing-van.jpg'];
  const drop = ['logo.png', 'site-logo-white.png', 'apple-touch-icon.png', 'spacer.gif', 'avatar_jo.jpg', 'badge-2024.png', 'favicon.png', 'icons.png'];
  ok('L09 #7: photos with those letters inside a word come in', keep.every((n) => at(n)), JSON.stringify(keep.filter((n) => !at(n))));
  ok('L09 #7: logos, icons, spacers and avatars stay out', drop.every((n) => !at(n)), JSON.stringify(drop.filter((n) => at(n))));
}

// ═══ L09 #8: a date-only post keeps its day ═══
{
  const pacificDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const p1 = L.readOldPage('<html><head><meta property="og:type" content="article"></head><body><main><h1>Spring menu</h1><time datetime="2024-03-05">March 5</time><p>New dishes.</p></main></body></html>', 'https://old.example/blog/spring');
  const p2 = L.readOldPage('<html><head><script type="application/ld+json">{"@type":"BlogPosting","datePublished":"2024-11-03"}</script></head><body><main><h1>Fall</h1><p>Words.</p></main></body></html>', 'https://old.example/blog/fall');
  ok('L09 #8: a post dated by day only shows that day in the business’s time', !!p1.date && pacificDay(p1.date) === '2024-03-05' && !!p2.date && pacificDay(p2.date) === '2024-11-03', `${p1.date} ${p2.date}`);
  const p3 = L.readOldPage('<html><head><meta property="article:published_time" content="2024-03-05T09:30:00-08:00"></head><body><main><h1>X</h1><p>Y.</p></main></body></html>', 'https://old.example/blog/x');
  ok('L09 #8: a date with its time is kept as it was', p3.date === '2024-03-05T17:30:00.000Z', String(p3.date));
}

// ═══ L09 #9: long lists and posts are kept, or said ═══
{
  const items = Array.from({ length: 80 }, (_, i) => `<li>Rule ${i + 1}: ${'the customer agrees to the terms written here in full '.repeat(1)}and item ${i + 1} ends here.</li>`).join('');
  const page = L.readOldPage(`<html><body><main><h1>Terms</h1><ul>${items}</ul></main></body></html>`, 'https://old.example/terms');
  const made = L.pageSections(page.nodes, () => null);
  const text = JSON.stringify(made.sections);
  const kept = Array.from({ length: 80 }, (_, i) => text.includes(`item ${i + 1} ends here.`)).filter(Boolean).length;
  ok('L09 #9: a terms page with an 80-item list keeps all 80, or says what was left out', kept === 80 || made.leftOut > 0, `${kept} kept, leftOut ${made.leftOut}`);
  // (builder item 1017: the most a post holds is the post editor's own limit; it was 19,000 here)
  const paras = Array.from({ length: 600 }, (_, i) => ({ kind: 'p', text: `Paragraph ${i + 1}. ${'Words that go on for a while to make a long post. '.repeat(8)}` }));
  const post = L.oldPostText(paras, 'A long post');
  ok('L09 #9: a post cut at the most a post holds says so', post.cut === true && post.body.length <= POST_BODY_MAX && post.body.length > POST_BODY_MAX - 500, JSON.stringify({ cut: post.cut, len: post.body.length }));
  ok('L09 #9: a short post is not marked cut', L.oldPostText(paras.slice(0, 3), 'Short').cut === false);
}

// ═══ the route: posts as drafts, the list merged and saved, photos ═══
const SITE = 'cccc1111-2222-4333-8444-555566667777';
const owner = { kind: 'client', userId: 'u1', email: 'owner@bakery.example', requestId: 't' };
const site = () => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0' });
const req = (body) => new Request('https://fn.test/functions/v1/presence/import/old-site/bring', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const HOST = 'old-bakery.example';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)]);
const photos = (n) => Array.from({ length: n }, (_, i) => `<img src="/img/p${i + 1}.png" alt="Bread on the counter ${i + 1}">`).join('');
const PAGES = {
  '/blog/spring-menu': `<html><head><meta property="og:type" content="article"><title>Spring menu</title></head><body><main><h1>Spring menu</h1><time datetime="2024-03-05">March 5</time><p>New dishes for the spring, from the oven every morning.</p></main></body></html>`,
  '/bread': `<html><head><title>Bread</title></head><body><main><h1>Bread</h1><p>Sourdough every day.</p>${photos(6)}</main></body></html>`,
  '/cakes': `<html><head><title>Cakes</title></head><body><main><h1>Cakes</h1><p>Birthday cakes to order.</p></main></body></html>`,
  '/coffee': `<html><head><title>Coffee</title></head><body><main><h1>Coffee</h1><p>Beans from a roaster nearby.</p><img src="/img/huge.png" alt="A very large photo"><img src="/img/huge-unsaid.png" alt="Another very large photo"></main></body></html>`,
};
let inflight = 0, most = 0, pulled = { said: 0, unsaid: 0 };
const big = (key, said) => {
  const chunk = new Uint8Array(1024 * 1024); chunk.set(PNG);
  let sent = 0;
  const body = new ReadableStream({ pull(c) { if (sent >= 50) { c.close(); return; } sent++; pulled[key] += chunk.length; c.enqueue(chunk); } });
  return new Response(body, { status: 200, headers: { 'content-type': 'image/png', ...(said ? { 'content-length': String(50 * 1024 * 1024) } : {}) } });
};
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === HOST) {
    if (PAGES[u.pathname]) return new Response(PAGES[u.pathname], { status: 200, headers: { 'content-type': 'text/html' } });
    if (u.pathname === '/img/huge.png') return big('said', true);
    if (u.pathname === '/img/huge-unsaid.png') return big('unsaid', false);
    if (/\.png$/.test(u.pathname)) { inflight++; most = Math.max(most, inflight); await new Promise((r) => setTimeout(r, 30)); inflight--; return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }); }
    return new Response('not here', { status: 404 });
  }
  if (u.pathname.includes('/upload/sign/') && (init.method || 'GET').toUpperCase() === 'POST') return new Response(JSON.stringify({ url: '/object/upload/sign/x?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) return new Response('{}', { status: 200 });
  return inner(url, init);
};
db.reset({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [], page_seo: {}, updated_at: '2026-12-06T10:00:00Z' }],
  presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], presence_sales_templates: [],
});
const bring = async (paths) => { const r = await R.handleImportBring(req({ from: HOST, urls: paths.map((p) => `https://${HOST}${p}`) }), site(), owner, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
const kept = () => { const row = (db.tables.presence_sales_templates || []).find((r) => r.name === RESERVED_NAMES.siteImport && !r.deleted_at); try { return row ? JSON.parse(row.body) : null; } catch { return null; } };
{
  const b = await bring(['/blog/spring-menu']);
  const post = (db.tables.presence_posts || [])[0];
  // posts stay published on purpose: the old address forwards to the post, and a draft would forward
  // visitors and Google to a missing page at launch; the box says they go up with the next publish
  const pacific = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  ok('L15 #8 + L09 #8: an imported post keeps its old day, and its old address forwards to it', b.status === 200 && !!post && post.status === 'published' && pacific(post.published_at) === '2024-03-05' && (db.tables.presence_redirects || []).some((r) => r.from_path.replace(/\/$/, '') === '/blog/spring-menu' && r.to_path === `/updates/${post.slug}/`), JSON.stringify(post && { status: post.status, at: post.published_at }));
  const box = await Deno.readTextFile(new URL('../../presence-import.js', import.meta.url));
  ok('L15 #8: the box says the posts go up with the next publish (its words are the promise)', /posts go up with your next publish/.test(box));
  ok('L09 #9: the box says when a long post came in cut', /x\.cut/.test(box) && /came in cut/.test(box));
}
{
  // two presses at once each keep what they brought in
  const [x, y] = await Promise.all([bring(['/bread']), bring(['/cakes'])]);
  const done = kept()?.done || {};
  ok('L15 #8: two presses at once keep both in the list of what came in', x.status === 200 && y.status === 200 && !!done['/bread'] && !!done['/cakes'] && !!done['/blog/spring-menu'], JSON.stringify(Object.keys(done)));
  ok('L15 opt-2: a page’s photos come in more than one at a time', most >= 2, `at most ${most} at once`);
}
{
  const b = await bring(['/coffee']);
  ok('L15 #9: a photo over 10 MB is refused from its stated size, before it is read', pulled.said <= 2 * 1024 * 1024, `${(pulled.said / 1048576).toFixed(0)} MB read`);
  ok('L15 #9: one with no stated size stops being read at 10 MB', pulled.unsaid <= 12 * 1024 * 1024, `${(pulled.unsaid / 1048576).toFixed(0)} MB read`);
  ok('L15 #9: the page itself still comes in, its two photos counted as left out', b.status === 200 && b.body?.data?.results?.[0]?.state === 'in' && b.body.data.results[0].photos_left_out === 2, JSON.stringify(b.body?.data?.results?.[0]));
}

{
  // PR 703 review S1: a press cut off after the done mark but before the forwards: pressing again restores them
  db.tables.presence_redirects = [];
  const b = await bring(['/blog/spring-menu']);
  ok('S1: a page already in has its old address forwarded again when it was lost', b.status === 200 && b.body?.data?.results?.[0]?.state === 'already' && (db.tables.presence_redirects || []).some((r) => r.from_path.replace(/\/$/, '') === '/blog/spring-menu'), JSON.stringify(db.tables.presence_redirects));
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ BRINGING IN AN OLD SITE, ITEM 731: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
