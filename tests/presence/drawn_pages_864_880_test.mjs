// ── Which pages a version of the site draws (builder items 864 and 880, Dec 21 2026) ──
// 864: "Usable by everyone" said "Nothing to fix on any page of your draft" having read Home and the
//   owner's own pages only. Services, FAQ and Updates were never read, nor About and Contact until
//   they had a section added. GET /preview?version=draft&list=1&read=0 hands the check every page a
//   visitor can open, in one go.
// 880: Look on a waiting or an earlier version showed today's draft's row of pages, and today's
//   draft's words at its foot. GET /preview?<that version>&list=1 names the pages that version has,
//   and the line at the foot says which version it is.
//   deno run --allow-read --allow-env tests/presence/drawn_pages_864_880_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-21T20:00:00Z');
const db = installFakePostgrest();
const { TEMPLATES, fixture, fullFixture } = await import('./full_fixture.mjs');   // after the stand-in database: it loads the serializer
const { renderForBuilder } = await import('../../supabase/functions/presence/lib/render.ts');
const { drawnPages, readBatch } = await import('../../supabase/functions/presence/lib/drawn_pages.ts');
const { previewBadgeHtml } = await import('../../supabase/functions/presence/lib/preview_env.ts');
const V = await import('../../supabase/functions/presence/routes/preview.ts');
const P = await import('../../supabase/functions/presence/routes/publish.ts');
const C = await import('../../supabase/functions/presence/routes/commercial.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const pathsIn = (files) => Object.keys(files).filter((k) => /(^|\/)index\.html$/.test(k)).map((k) => (k === 'index.html' ? '/' : '/' + k.replace(/index\.html$/, ''))).sort();
const names = (pages, kind) => pages.filter((p) => !kind || p.kind === kind).map((p) => p.name);

// ═══ every page a visitor can open is on the list, once, in every template ═══
for (const slug of TEMPLATES) {
  const snap = fullFixture(slug), files = await renderForBuilder(structuredClone(snap));
  const list = drawnPages(files, snap.content, snap.template_slug);
  eq(`${slug}: every page that is drawn is listed, once`, list.map((p) => p.path).sort(), pathsIn(files));
  const label = snap.content.settings.nav[1].label;
  eq(`${slug}: the menu’s order and words come first, a dropdown’s pages under it`, names(list, 'page'), ['Home', label, 'About', 'Our work', 'Questions', 'Updates', 'Contact']);
}

const slug = 'business-classic';
{
  const snap = fullFixture(slug), files = await renderForBuilder(structuredClone(snap)), list = drawnPages(files, snap.content, slug);
  eq('a page the menu calls something else keeps its own title too', list.find((p) => p.path === '/faq/'), { path: '/faq/', name: 'Questions', kind: 'page', title: 'FAQ' });
  ok('an update is listed by its title', names(list, 'post').includes('An open house this spring') && list.find((p) => p.name === 'An open house this spring').path === '/updates/open-house/', JSON.stringify(list));
  eq('a list of updates past the first says which', names(list, 'more'), ['Updates: News', 'Updates: Events']);
  eq('and the small pages every site has', names(list, 'small'), ['Privacy', 'Accessibility', 'Search', 'Thank you', 'Message not sent']);
  ok('pages first, then updates, then the lists, then the small ones', list.map((p) => p.kind).join(' ') === [...list].sort((a, b) => ['page', 'post', 'more', 'small'].indexOf(a.kind) - ['page', 'post', 'more', 'small'].indexOf(b.kind)).map((p) => p.kind).join(' '));
}
// a menu of the site's own making, with words that need care, a link out and a page left off it
{
  const snap = fixture(slug); const c = snap.content;
  c.faqs = []; c.posts = [];
  c.settings = { ...c.settings, pages: [{ slug: 'dates', title: 'Dates', blocks: [] }, { slug: 'fish-chips', title: 'Fish & <Chips>', blocks: [] }, { slug: 'my-privacy', title: 'How we keep your details', blocks: [], hideNav: true, serves: 'privacy' }, { slug: 'about-more', title: 'About', blocks: [], hideNav: true, serves: 'about' }],
    nav: [{ label: 'What’s "on" & when', href: '/dates/' }, { label: 'Shop', href: 'https://example.com/shop' }, { label: 'Start', href: '/' }, { label: 'Ask us', href: '/faq/' }, { label: 'Find <us>', href: '/contact/' }] };
  const list = drawnPages(await renderForBuilder(structuredClone(snap)), c, slug);
  eq('the menu’s own words, a link out left alone, then the pages off the menu', list.filter((p) => p.kind === 'page').map((p) => [p.path, p.name]),
    [['/dates/', 'What’s "on" & when'], ['/', 'Start'], ['/contact/', 'Find <us>'], ['/services/', 'Services'], ['/about/', 'About'], ['/fish-chips/', 'Fish & <Chips>'], ['/my-privacy/', 'How we keep your details']]);
  ok('a FAQ with no questions and Updates with none aren’t there to open', !list.some((p) => p.path === '/faq/' || p.path.startsWith('/updates/')));
  ok('the owner’s own privacy page is listed at its own address, not twice', !list.some((p) => p.path === '/privacy/') && list.some((p) => p.path === '/accessibility/'));
  ok('sections added to About are part of About, not a page of their own', !list.some((p) => p.path === '/about-more/'));
}
// long lists of updates
{
  const snap = fixture(slug); const c = snap.content;
  c.posts = Array.from({ length: 45 }, (_, i) => ({ id: `p${i}`, title: `Update ${i}`, slug: `u-${i}`, body_md: 'Hello.', excerpt: '', published_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), ...(i % 2 ? { category: { id: 'news', name: 'News' } } : {}) }));
  const list = drawnPages(await renderForBuilder(structuredClone(snap)), c, slug);
  eq('45 updates, the newest first', [names(list, 'post').length, names(list, 'post')[0], names(list, 'post')[44]], [45, 'Update 44', 'Update 0']);
  eq('and every page of their lists', names(list, 'more'), ['Updates, page 2', 'Updates, page 3', 'Updates: News', 'Updates: News, page 2']);
}

// ═══ the pages themselves, for the check ═══
{
  const snap = fullFixture(slug), files = await renderForBuilder(structuredClone(snap)), list = drawnPages(files, snap.content, slug);
  const all = readBatch(files, list, 0);
  eq('one ask brings a whole site of ordinary size', [all.html.length, all.next], [list.length, null]);
  const home = all.html[list.findIndex((p) => p.path === '/')], whole = all.html.join('\n') + all.css;
  ok('the page’s words, its descriptions and its marks are all there', home.includes('data-dds-src=') && home.includes('alt="A sample photo"') && /<h1[ >]/.test(home) && home.includes('<link rel="stylesheet"'));
  ok('none of the site’s own scripts', !/<script\b/i.test(whole));
  ok('no photo, font or outside player is asked for', !/(?:src|srcset|poster|href)="(?:\/img\/|\/fonts\/|\/files\/[^"]*\.(?:jpg|png|webp|avif))/.test(whole.replace(/<a\b[^>]*>/g, '')) && !/<iframe\b[^>]*\ssrc="http/.test(whole) && [...whole.matchAll(/url\(\s*(?:["']|&quot;|&#39;)?([^)]{0,6})/g)].every((m) => /^(?:data:|#)/.test(m[1])) && !/@font-face/.test(whole), (whole.match(/url\((?!["']?data:)[^)]*\)/) || whole.match(/[^\s]*(?:src|srcset|poster)="\/(?:img|fonts)[^"]*"/) || [''])[0]);
  ok('a photo still stands where it was, with its size', /<img src="data:image\/gif;base64,[^"]+"[^>]*alt="A sample photo"[^>]*width="1600"/.test(home), (home.match(/<img[^>]*>/) || [''])[0]);
  ok('a colour rule is left as it was', all.css.includes('--accent') && all.css.length > 40000, String(all.css.length));
  // a big site comes in parts, each page once, and always moves on
  const got = []; let at = 0, asks = 0;
  while (at !== null && asks < 99) { const b = readBatch(files, list, at, 30000); got.push(...b.html); asks++; at = b.next; }
  ok('a big site comes in parts: every page once, in the list’s order', asks > 3 && got.length === list.length && got.every((h, i) => h === all.html[i]), `${asks} asks, ${got.length} pages`);
  eq('past the end there is nothing more', [readBatch(files, list, 999).html.length, readBatch(files, list, 999).next], [0, null]);
  eq('a start that isn’t a number is the start', readBatch(files, list, NaN).html.length, list.length);
}

// ═══ the route: the draft, a version kept, a publish set for later ═══
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), U = uuid('3'), cors = {};
const site = { id: SITE, client_id: 'client-a', status: 'live', last_published_at: null, template_slug: slug, template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`);
const post = (path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const text = async (path) => (await V.handlePreview(get(path), site, cors)).text();
const listOf = async (door) => { const r = await V.handlePreview(get(`/preview?${door}&list=1`), site, cors); return { status: r.status, body: await r.json().catch(() => null), type: r.headers.get('content-type') || '' }; };
const DATES = { slug: 'dates', title: 'Dates (test)', blocks: [{ type: 'richtext', title: 'Dates', body: 'July.' }] };
db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Corner Cuts', tagline: 'Hair', description: 'Cuts and colour.', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [{ id: uuid('b'), site_id: SITE, label: '', address_line1: '', city: 'Burbank', region: 'CA', postal_code: '', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], temporarily_closed: false, hide_address: true, sort_order: 0 }],
  presence_offerings: [], presence_testimonials: [], presence_faqs: [{ id: uuid('c'), site_id: SITE, question: 'Do you take walk-ins?', answer: 'Yes.', sort_order: 0, is_visible: true, deleted_at: null }],
  presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_media: [],
  presence_settings: [{ site_id: SITE, blocks: [{ type: 'richtext', title: 'Welcome', body: 'We cut hair.' }], pages: [DATES], nav: [] }],
  presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_deleted_pages: [], presence_scheduled_publishes: [], presence_sales_templates: [],
});
const settings = db.tables.presence_settings[0];
{
  const draft = await listOf('version=draft');
  ok('the draft’s list is JSON, not a page', draft.status === 200 && /json/.test(draft.type) && Array.isArray(draft.body?.data?.pages), JSON.stringify(draft).slice(0, 200));
  eq('the draft’s pages', names(draft.body?.data?.pages || [], 'page'), ['Home', 'Services', 'About', 'FAQ', 'Contact', 'Dates (test)']);
  ok('without read, only the list travels', !('html' in (draft.body?.data || {})) && !('css' in (draft.body?.data || {})));
  const read = (await (await V.handlePreview(get('/preview?version=draft&list=1&read=0'), site, cors)).json()).data;
  ok('with read, the pages travel too, in the list’s order', read.html.length === read.pages.length && read.html[read.pages.findIndex((p) => p.path === '/faq/')].includes('Do you take walk-ins?') && read.css.length > 1000 && read.next === null, JSON.stringify(Object.keys(read)));

  // today's draft as a publish set for later and as a version kept, then the draft moves on
  const when = '2026-12-22T17:00:00.000Z';   // 9 in the morning in Burbank
  const sch = await (await C.handleScheduleCreate(post('/schedule', { scheduled_for: when, kind: 'publish', note: '' }), site, owner, cors)).json();
  const row = db.tables.presence_scheduled_publishes.find((x) => x.id === sch.data?.id);
  if (row) { row.status ??= 'pending'; row.created_at = new Date().toISOString(); }
  const kept = await (await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'Before the summer' }), site, owner, cors)).json();
  const cp = db.tables.presence_launches.find((l) => l.id === kept.data?.id);
  settings.pages = [{ slug: 'prices', title: 'Prices', blocks: [{ type: 'richtext', title: 'Prices', body: 'From $20.' }] }];
  db.tables.presence_faqs.length = 0;

  const waiting = await listOf(`scheduled_id=${row?.id}`);
  eq('a publish set for later: its own pages, the one the draft has dropped and not the one added since', names(waiting.body?.data?.pages || [], 'page'), ['Home', 'Services', 'About', 'FAQ', 'Contact', 'Dates (test)']);
  eq('a version kept: its own pages', names((await listOf(`launch_id=${cp?.id}`)).body?.data?.pages || [], 'page'), ['Home', 'Services', 'About', 'FAQ', 'Contact', 'Dates (test)']);
  eq('the draft: today’s', names((await listOf('version=draft')).body?.data?.pages || [], 'page'), ['Home', 'Services', 'About', 'Contact', 'Prices']);
  eq('another look tried on the draft: that look’s own pages (its menu page has another address)', ((await listOf('version=draft&template=restaurant-classic')).body?.data?.pages || []).filter((p) => p.kind === 'page').map((p) => p.path).slice(0, 2), ['/', '/menu/']);
  ok('a version that isn’t there says so, as its picture does', (await listOf(`launch_id=${uuid('9')}`)).status === 410);

  // the words at the foot are about the version being looked at
  const foot = (html) => (html.match(/id="presence-preview-badge"[^>]*>([\s\S]*?)<\/div>/) || ['', ''])[1];
  const wait = foot(await text(`/preview?scheduled_id=${row?.id}&page=/`));
  eq('a publish set for later says when it goes live, in the business’s own time, on a site not live yet', wait, '🔒 This is what goes live on Dec 22 at 9 AM.');
  site.last_published_at = '2026-12-01T00:00:00Z';
  eq('…and what visitors see until then, on one that is', foot(await text(`/preview?scheduled_id=${row?.id}&page=/`)), '🔒 This is what goes live on Dec 22 at 9 AM. Until then, visitors see Corner Cuts as it is now.');
  ok('its page the draft has dropped opens', /July\./.test(await text(`/preview?scheduled_id=${row?.id}&page=/dates/`)));
  const saved = foot(await text(`/preview?launch_id=${cp?.id}&page=/`));
  ok('a version kept says it is one', /^🔒 A saved version of Corner Cuts\. Visitors see your live site, not this\.$/.test(saved), saved);
  const mine = foot(await text('/preview?version=draft&page=/'));
  ok('the draft keeps its own words', /Changes appear here before you publish them\./.test(mine), mine);
  const gone = await V.handlePreview(get(`/preview?launch_id=${cp?.id}&page=/prices/`), site, cors);
  ok('a page that version doesn’t have says so in its own words', gone.status === 404 && (await gone.json()).message === 'This version of your site doesn’t have that page.', String(gone.status));

  // a launch: waiting for a yes, then given a time
  site.last_published_at = null;
  ok('a version kept on a site not live yet doesn’t speak of a live site', /^🔒 A saved version of Corner Cuts\. Visitors don’t see it\.$/.test(foot(await text(`/preview?launch_id=${cp?.id}&page=/`))));
  cp.status = 'approved';
  ok('a launch waiting for its time says so by name', /^🔒 “Before the summer” is waiting to go live\.$/.test(foot(await text(`/preview?launch_id=${cp.id}&page=/`))), foot(await text(`/preview?launch_id=${cp.id}&page=/`)));
  cp.status = 'scheduled'; cp.scheduled_publish_id = row?.id;
  ok('one with a time says when', /This is what goes live on Dec 22 at 9 AM\./.test(foot(await text(`/preview?launch_id=${cp.id}&page=/`))));
  cp.status = 'published';
  ok('one that has gone out isn’t called waiting', !/waiting|goes live/.test(foot(await text(`/preview?launch_id=${cp.id}&page=/`))));
}
ok('a business name can’t break out of the line, whatever it says', previewBadgeHtml('<img src=x>', 'waiting', 'Dec 22 at 9 AM').includes('&lt;img src=x&gt;') && previewBadgeHtml('A', 'launch', '<b>Hi</b>').includes('&lt;b&gt;Hi&lt;/b&gt;'));
restoreClock();
console.log(`\n${fail ? '✗' : '✓'} drawn pages (864, 880): ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
