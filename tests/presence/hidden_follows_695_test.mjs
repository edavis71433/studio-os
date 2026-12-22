// ── Builder item 695, its last part (live check, Dec 21): a page hidden from Google takes what is under it along ──
//   deno run --allow-read --allow-env --allow-net tests/presence/hidden_follows_695_test.mjs
// With Updates hidden from Google (pages_noindex holds 'updates'), /updates/ left the sitemap and said noindex, but its
// posts stayed in the sitemap and in feed.xml, and each post's own page was open to Google. Now everything under a
// hidden page follows: the posts and the category pages leave the sitemap and the feed, and each page says noindex.
// Visitors can still read every one on the site. Made-up businesses only (the shared fixture).
import { installFakePostgrest } from './fake_pgrst.mjs';

installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { fullFixture, TEMPLATES } = await import('./full_fixture.mjs');
const SITE = { baseUrl: 'https://maple.example' };
const NOINDEX = '<meta name="robots" content="noindex">';
const pageOf = (files, path) => String(files[`${path.replace(/^\//, '')}index.html`] || '');

// ═══ Updates hidden: every post and every category page follows ═══
for (const slug of TEMPLATES) {
  const fx = fullFixture(slug);
  fx.content.settings.pages_noindex = ['updates'];
  const posts = fx.content.posts;
  const files = await renderSnapshot(fx, SITE);
  const sitemap = String(files['sitemap.xml']), feed = String(files['feed.xml']);
  const cats = Object.keys(files).filter((k) => k.startsWith('updates/category/') && k.endsWith('index.html'));
  ok(`${slug}: the sample has posts and category pages to hide`, posts.length > 1 && cats.length > 0);
  ok(`${slug}: no post is left in the sitemap`, posts.every((p) => !sitemap.includes(`/updates/${p.slug}/</loc>`)), sitemap);
  ok(`${slug}: nor anything else under /updates/`, !sitemap.includes('/updates/'));
  ok(`${slug}: the feed lists no post`, !feed.includes('<item>'), feed.slice(0, 400));
  ok(`${slug}: each post's own page says noindex`, posts.every((p) => pageOf(files, `/updates/${p.slug}/`).includes(NOINDEX)));
  ok(`${slug}: each category page says noindex`, cats.every((k) => String(files[k]).includes(NOINDEX)));
  ok(`${slug}: visitors can still read each post on the site`, posts.every((p) => pageOf(files, `/updates/${p.slug}/`).includes('<h1')) && pageOf(files, '/updates/').includes(`/updates/${posts[0].slug}/`));
  ok(`${slug}: a post's page says noindex once`, posts.every((p) => pageOf(files, `/updates/${p.slug}/`).split(NOINDEX).length === 2));
}

// ═══ Updates shown: the posts are in the sitemap and the feed, and open to Google, as before ═══
{
  const fx = fullFixture('aurora');
  const posts = fx.content.posts;
  const files = await renderSnapshot(fx, SITE);
  const sitemap = String(files['sitemap.xml']), feed = String(files['feed.xml']);
  ok('shown: each post is in the sitemap', posts.every((p) => sitemap.includes(`/updates/${p.slug}/</loc>`)));
  ok('shown: the feed lists them', (feed.match(/<item>/g) || []).length === posts.length);
  ok('shown: no post page says noindex', posts.every((p) => !pageOf(files, `/updates/${p.slug}/`).includes(NOINDEX)));
  // a post hidden on its own still is, with Updates shown
  const one = fullFixture('aurora');
  one.content.posts[0].noindex = true;
  const f1 = await renderSnapshot(one, SITE);
  ok('shown: a post hidden on its own leaves the sitemap and the feed and says noindex', !String(f1['sitemap.xml']).includes(`/updates/${one.content.posts[0].slug}/</loc>`)
    && !String(f1['feed.xml']).includes(`/updates/${one.content.posts[0].slug}/`) && pageOf(f1, `/updates/${one.content.posts[0].slug}/`).includes(NOINDEX));
  ok('shown: the other posts stay', String(f1['sitemap.xml']).includes(`/updates/${one.content.posts[1].slug}/</loc>`));
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
