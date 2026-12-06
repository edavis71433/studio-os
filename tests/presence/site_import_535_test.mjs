// ── Bringing in an old website (builder item 535) ────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_import_535_test.mjs
// Nov 29 2026 whole-product check, going-live gap 1: nothing brought in an old site's pages,
// words, photos or posts; only its list of addresses. Part A reads old pages shaped the way
// WordPress, Squarespace and Wix write them; part B drives the two routes on the in-memory
// database, with the old website, the photo store and nothing else played by a stand-in fetch.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const L = await import('../../supabase/functions/presence/lib/site_import.ts');
const R = await import('../../supabase/functions/presence/routes/site_import.ts');
const { validateBlocks } = await import('../../supabase/functions/presence/lib/site_blocks.ts');
const { memberWriteNeeds } = await import('../../supabase/functions/presence/lib/site_roles.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

// ═══ A. reading old pages ═══
const WP = `<html><head><title>Our Story | Willow Bakery</title><meta name="description" content="How we started baking in 2009."></head><body><header><nav><a href="/">Home</a></nav></header><main><h1>Our Story</h1><div class="entry-content"><p>We started baking in a small kitchen in <strong>2009</strong>.</p><img src="/wp-content/uploads/oven-300x200.jpg" srcset="/wp-content/uploads/oven-300x200.jpg 300w, /wp-content/uploads/oven.jpg 1200w" alt="Our first oven"><h2>What we bake</h2><ul><li>Sourdough</li><li>Croissants</li></ul><h2>Visit us</h2><img data-src="https://images.example-cdn.com/shop.jpg" alt="The shop"><img src="/inside.jpg" alt="Inside"><form><input></form><script>var x=1</script></div></main><footer>© 2024</footer></body></html>`;
const SQS = `<html><head><title>Catering — Willow Bakery</title><meta property="og:description" content="Trays for offices and parties."></head><body><div class="sqs-layout"><div class="sqs-block html-block"><h1>Catering</h1><p>Trays for offices &amp; parties, ordered two days ahead.</p></div><div class="sqs-block image-block"><img data-src="https://images.squarespace-cdn.com/content/v1/x/tray.jpg" data-image="https://images.squarespace-cdn.com/content/v1/x/tray.jpg" alt="A tray" width="1200"><img src="/s/icon-cart.png" alt="" width="24"><img src="data:image/gif;base64,R0lGOD" alt=""></div></div></body></html>`;
const WIX = `<html><head><title>FAQ | Willow</title></head><body><div data-testid="richTextElement"><h2>Do you deliver?</h2></div><div data-testid="richTextElement"><h2>Do you deliver?</h2></div><div><p>Yes, within five miles.</p></div><div><span>Ask us anything else on the phone.</span></div></body></html>`;
const POST = `<html><head><title>Fresh bread day — Willow Bakery</title><script type="application/ld+json">{"@type":"BlogPosting","datePublished":"2021-03-14T09:00:00+00:00"}</script></head><body><article><h1>Fresh bread day</h1><img src="https://old-bakery.example/hero.jpg" alt="Loaves"><p>Today we baked more bread than ever before, and the line went round the block.</p><h2>The recipe</h2><p>Flour, water, salt.</p></article></body></html>`;
{
  // item 617: the home page is offered too, as the home page, for its words to go on Home
  ok('A1: addresses sort into the home page, pages, posts and the rest', ['/', '/about', '/blog/fresh-bread-day', '/2019/05/oven-story/', '/post/x', '/tag/bread/', '/category/news/', '/menu.pdf', '/services/catering', '/blog/page/2/'].map((p) => L.classifyOldAddress(p)).join() === 'home,page,post,post,post,skip,skip,skip,page,skip');
  ok('A2: WordPress’s post-sitemap.xml says its addresses are posts', L.classifyOldAddress('/fresh-bread-day/', 'post-sitemap.xml') === 'post' && L.classifyOldAddress('/about/', 'page-sitemap.xml') === 'page');
  const wp = L.readOldPage(WP, 'https://old-bakery.example/our-story/');
  ok('A3: a page’s title, its Google headline and its description', wp.title === 'Our Story' && wp.seoTitle === 'Our Story | Willow Bakery' && wp.seoDescription === 'How we started baking in 2009.' && wp.isPost === false && wp.date === null);
  ok('A4: its words in order, the menu, footer, form and script left out', JSON.stringify(wp.nodes.filter((x) => x.kind !== 'img').map((x) => x.text)) === JSON.stringify(['Our Story', 'We started baking in a small kitchen in 2009.', 'What we bake', 'Sourdough', 'Croissants', 'Visit us']));
  ok('A5: its photos at their biggest, lazy ones too, made full addresses', JSON.stringify(wp.nodes.filter((x) => x.kind === 'img').map((x) => x.src)) === JSON.stringify(['https://old-bakery.example/wp-content/uploads/oven.jpg', 'https://images.example-cdn.com/shop.jpg', 'https://old-bakery.example/inside.jpg']));
  const sq = L.readOldPage(SQS, 'https://old-bakery.example/catering');
  ok('A6: Squarespace: the og description, data-src photos, and no icons, tiny pictures or placeholders', sq.seoDescription === 'Trays for offices and parties.' && sq.title === 'Catering' && JSON.stringify(sq.nodes.filter((x) => x.kind === 'img').map((x) => x.src)) === '["https://images.squarespace-cdn.com/content/v1/x/tray.jpg"]' && sq.nodes.some((x) => x.text === 'Trays for offices & parties, ordered two days ahead.'));
  const wx = L.readOldPage(WIX, 'https://old-bakery.example/faq');
  ok('A7: Wix: a heading written twice comes in once, and loose words still come in', wx.nodes.filter((x) => x.text === 'Do you deliver?').length === 1 && wx.nodes.some((x) => x.text === 'Yes, within five miles.') && wx.nodes.some((x) => x.text === 'Ask us anything else on the phone.'));
  const ps = L.readOldPage(POST, 'https://old-bakery.example/blog/fresh-bread-day');
  ok('A8: a post is known by its details, and keeps its date', ps.isPost === true && ps.date === '2021-03-14T09:00:00.000Z' && ps.title === 'Fresh bread day');
  const pt = L.oldPostText(ps.nodes, ps.title);
  ok('A9: a post’s text: no repeated title, headings kept, its first photo its picture', pt.body === 'Today we baked more bread than ever before, and the line went round the block.\n\n## The recipe\n\nFlour, water, salt.' && pt.firstPhoto === 'https://old-bakery.example/hero.jpg' && pt.excerpt.startsWith('Today we baked'));
  let n = 0;
  const secs = L.oldPageSections(wp.nodes, () => String(++n).padStart(8, '0') + '-0000-4000-8000-000000000000');
  ok('A10: the words and photos become this site’s sections: words beside a photo, a list, a gallery', secs.map((s) => s.type).join() === 'image_text,richtext,gallery' && secs[1].title === 'What we bake' && secs[1].body === '- Sourdough\n- Croissants' && secs[2].title === 'Visit us' && secs[2].image_ids.length === 2);
  ok('A11: the sections pass the editor’s own section check unchanged', validateBlocks(secs).length === 3 && validateBlocks(secs)[0].type === 'image_text');
  const long = L.oldPageSections([{ kind: 'p', text: 'x'.repeat(1500) }, { kind: 'p', text: 'y'.repeat(1500) }, { kind: 'img', src: 'https://a.example/p.jpg' }], () => 'a0000000-0000-4000-8000-000000000000');
  ok('A12: words too long to sit beside a photo stand on their own, the photo after', long.map((s) => s.type).join() === 'richtext,image');
  ok('A13: a photo nobody could bring in is left out', L.oldPageSections(wp.nodes, () => null).every((s) => !s.image_id && !(s.image_ids || []).length));
  ok('A14: a page keeps its old address’s last part; a built-in page’s name or a taken one is changed', L.importedPageSlug('/our-story/', 'x', new Set()) === 'our-story' && L.importedPageSlug('/about', 'About', new Set()) === 'about-old-site' && L.importedPageSlug('/Catering/', 'x', new Set(['catering'])) === 'catering-2' && L.importedPageSlug('/', 'Gift Cards & More', new Set()) === 'gift-cards-and-more');
  ok('A15: a post keeps its old address’s last part too', L.importedPostSlug('/blog/fresh-bread-day', 'x', new Set()) === 'fresh-bread-day' && L.importedPostSlug('/blog/fresh-bread-day', 'x', new Set(['fresh-bread-day'])) === 'fresh-bread-day-2');
}

// ═══ B. the routes ═══
const SITE = 'aaaa1111-2222-4333-8444-555566667777', OLD = 'old-bakery.example';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@bakery.example', requestId: 't' };
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', ...x });
const req = (body) => new Request('https://fn.test/functions/v1/presence/import/old-site/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const T = () => db.tables;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)]);
const seen = [];
const inner = globalThis.fetch;
const PAGES = { '/our-story/': WP, '/catering': SQS, '/blog/fresh-bread-day': POST };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === OLD || u.hostname === 'images.example-cdn.com' || u.hostname === 'images.squarespace-cdn.com') {
    seen.push(u.pathname);
    if (u.pathname === '/robots.txt') return new Response(`Sitemap: https://${OLD}/sitemap_index.xml\n`, { status: 200 });
    if (u.pathname === '/sitemap_index.xml') return new Response(`<sitemapindex><sitemap><loc>https://${OLD}/page-sitemap.xml</loc></sitemap><sitemap><loc>https://${OLD}/post-sitemap.xml</loc></sitemap></sitemapindex>`, { status: 200 });
    if (u.pathname === '/page-sitemap.xml') return new Response(`<urlset><url><loc>https://${OLD}/</loc></url><url><loc>https://${OLD}/our-story/</loc></url><url><loc>https://${OLD}/catering</loc></url><url><loc>https://${OLD}/tag/bread/</loc></url></urlset>`, { status: 200 });
    if (u.pathname === '/post-sitemap.xml') return new Response(`<urlset><url><loc>https://${OLD}/blog/fresh-bread-day</loc><lastmod>2021-03-15</lastmod></url></urlset>`, { status: 200 });
    if (PAGES[u.pathname]) return new Response(PAGES[u.pathname], { status: 200, headers: { 'content-type': 'text/html' } });
    if (/\.(jpg|png)$/.test(u.pathname)) return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    return new Response('not here', { status: 404 });
  }
  if (u.pathname.includes('/upload/sign/') && (init.method || 'GET').toUpperCase() === 'POST') return new Response(JSON.stringify({ url: '/object/upload/sign/x?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) return new Response('{}', { status: 200 });
  return inner(url, init);
};
const seed = (x = {}) => db.reset({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [{ slug: 'prices', title: 'Prices', blocks: [] }], page_seo: {}, updated_at: '2026-11-30T10:00:00Z' }],
  presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], ...x,
});
{
  seed();
  const plan = await res(await R.handleImportPlan(req({ from: OLD }), site(), cors));
  const kinds = Object.fromEntries((plan.body?.data?.items || []).map((i) => [i.path, i.kind]));
  ok('B1: the old site’s list is read through its index: its home page, two pages and a post; a tag left out', plan.status === 200 && kinds['/our-story/'] === 'page' && kinds['/catering'] === 'page' && kinds['/blog/fresh-bread-day'] === 'post' && kinds['/'] === 'home' && plan.body.data.items[0].kind === 'home' && !kinds['/tag/bread/'] && plan.body.data.left_out === 1, JSON.stringify(plan.body));
  const caps = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/manifest.json', import.meta.url))).entities;
  // item 617: the site holds 40 pages of its own (lib/site_limits.ts, builder item 527), not 20
  ok('B2: it says how much room the site has left, by the site’s and the template’s own limits', plan.body?.data?.room?.pages === 39 && plan.body?.data?.room?.posts === caps.posts.max && plan.body?.data?.room?.files === caps.media.max, JSON.stringify(plan.body?.data?.room));
  const own = await res(await R.handleImportPlan(req({ from: 'presence-aaaa11112222.netlify.app' }), site(), cors));
  ok('B3: this site’s own address is never read as the old one', own.status === 422 && own.body?.error === 'same_site');
  // the editor saves something while the import runs: the import builds on it
  T().presence_settings[0].pages.push({ slug: 'team', title: 'Team', blocks: [] });
  T().presence_settings[0].updated_at = '2026-11-30T10:05:00Z';
  const b1 = await res(await R.handleImportBring(req({ from: OLD, urls: [`https://${OLD}/our-story/`, `https://${OLD}/blog/fresh-bread-day`, 'https://elsewhere.example/x'] }), site(), owner, cors));
  const got = Object.fromEntries((b1.body?.data?.results || []).map((r) => [r.path, r]));
  const st = T().presence_settings[0];
  const pg = st.pages.find((p) => p.slug === 'our-story');
  ok('B4: the page comes in as a draft page hidden from the menu, its sections from its words and photos', b1.status === 200 && got['/our-story/']?.state === 'in' && pg && pg.hideNav === true && pg.title === 'Our Story' && pg.blocks.map((b) => b.type).join() === 'image_text,richtext,gallery', JSON.stringify(b1.body));
  ok('B5: …with its Google headline and description', st.page_seo['page:our-story']?.title === 'Our Story | Willow Bakery' && st.page_seo['page:our-story']?.description === 'How we started baking in 2009.');
  ok('B6: …and the page the editor saved meanwhile is kept', st.pages.map((p) => p.slug).join() === 'prices,team,our-story');
  ok('B7: its photos are in Files, marked as brought in from the old site', T().presence_media.length >= 3 && T().presence_media.every((m) => m.mime === 'image/png'), String(T().presence_media.length));
  const post = T().presence_posts[0];
  ok('B8: the post comes in with its own date, its words and its picture', post && post.title === 'Fresh bread day' && post.slug === 'fresh-bread-day' && post.status === 'published' && post.published_at === '2021-03-14T09:00:00.000Z' && /## The recipe/.test(post.body_md) && !!post.hero_media_id, JSON.stringify(post));
  ok('B9: the old post address forwards to the new one by itself; the page kept its address, so it needs none', T().presence_redirects.some((r) => r.from_path === '/blog/fresh-bread-day/' && r.to_path === '/updates/fresh-bread-day/') && T().presence_redirects.length === 1 && b1.body?.data?.forwards === 1);
  ok('B10: an address on another website is never fetched', !(b1.body?.data?.results || []).some((r) => /elsewhere/.test(r.url)));
  const again = await res(await R.handleImportBring(req({ from: OLD, urls: [`https://${OLD}/our-story/`] }), site(), owner, cors));
  ok('B11: nothing comes in twice', again.body?.data?.results?.[0]?.state === 'already' && T().presence_settings[0].pages.filter((p) => p.slug.startsWith('our-story')).length === 1);
  const plan2 = await res(await R.handleImportPlan(req({ from: OLD }), site(), cors));
  ok('B12: the list says what is in already', (plan2.body?.data?.items || []).filter((i) => i.done).map((i) => i.path).sort().join() === '/blog/fresh-bread-day,/our-story/');
  // a full site
  seed({ presence_settings: [{ site_id: SITE, pages: Array.from({ length: 40 }, (_, i) => ({ slug: `p${i}`, title: `P${i}`, blocks: [] })), page_seo: {}, updated_at: '2026-11-30T10:00:00Z' }] });
  const full = await res(await R.handleImportBring(req({ from: OLD, urls: [`https://${OLD}/catering`] }), site(), owner, cors));
  ok('B13: a site holding 40 pages of its own takes no more, and says so', full.body?.data?.results?.[0]?.state === 'full' && T().presence_settings[0].pages.length === 40 && /40 pages/.test(full.body?.data?.results?.[0]?.message || ''));
  ok('B14: bringing a site in is an everyday edit for a member', memberWriteNeeds('/import/old-site/plan', 'POST') === 'edit' && memberWriteNeeds('/import/old-site/bring', 'POST') === 'edit');
}

console.log(`\n════ BRING IN AN OLD WEBSITE (item 535): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
