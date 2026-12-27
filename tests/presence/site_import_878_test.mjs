// ── Bringing in an old website that has no page list (builder item 878) ──────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_import_878_test.mjs
// Seen live, Dec 21 2026: an old site with no sitemap couldn't be brought in at all. The box said its
// pages could be added one at a time by address, and had nowhere to type one. Now the old home page's
// own links are the list, its menu's first, and what the box needs to take an address comes with the
// answer when there is no list. The old websites are played by a stand-in fetch. Every business here
// is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const L = await import('../../supabase/functions/presence/lib/site_import.ts');
const R = await import('../../supabase/functions/presence/routes/site_import.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, String(note).slice(0, 600)); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} wanted ${JSON.stringify(b)}`);

// ═══ A. the links on an old home page ═══
const OLD = 'old-diner.example', HOME = `https://${OLD}/`;
const links = (html, url = HOME) => (L.homePageLinks ? L.homePageLinks(html, url) : []).map((u) => u.replace(`https://${OLD}`, ''));
eq('A1: a menu’s pages come first, in its order, then the rest of the page’s, each once', links(`<html><body>
  <p>Read about <a href="catering.html">our catering</a> or <a href="/about.html">us</a>.</p>
  <nav><ul><li><a href="about.html">About</a></li><li><a href="/menu.html">Menu</a></li><li><a href="https://www.${OLD}/find-us/">Find us</a></li></ul></nav>
  <footer><a href="privacy.html#top">Privacy</a> <a href="about.html">About</a></footer></body></html>`), ['/about.html', '/menu.html', `https://www.${OLD}/find-us/`, '/catering.html', '/privacy.html']);
eq('A2: a hand-made menu that is a plain row of links, or a picture with places to press, is read too', links('<body><table><tr><td><a href=about.htm>About</a> | <a href=\'hours.htm\'>Hours</a></td></tr></table><map name="m"><area shape="rect" coords="0,0,9,9" href="gifts.htm"></map></body>'), ['/about.htm', '/hours.htm', '/gifts.htm']);
eq('A3: the home page itself, other websites, emails, numbers, files’ places on the page and links written in a script are left out', links(`<body><nav><a href="/">Home</a><a href="index.html">Home</a><a href="#menu">Menu</a><a href="/#visit">Visit</a><a href="default.aspx">Start</a>
  <a href="https://facebook.com/olddiner">Facebook</a><a href="https://shop.${OLD}/pies">Shop</a><a href="mailto:hi@${OLD}">Email</a><a href="tel:+18185550142">Call</a><a href="javascript:void(0)">More</a><a>Nowhere</a><a href="">Here</a></nav>
  <!-- <a href="old-news.html">Old news</a> --><script>document.write('<a href="written.html">x</a>')</script></body>`), []);
eq('A4: what follows a “?” stays only where it names the page', links('<body><nav><a href="/index.php?page=about">About</a><a href="index.php?page=menu&amp;utm_source=x">Menu</a><a href="/?page_id=12">Hours</a><a href="/?lang=es">Español</a><a href="/pies?sort=price">Pies</a><a href="visit.php?id=3#map">Visit</a></nav></body>'), ['/index.php?page=about', '/index.php?page=menu', '/?page_id=12', '/pies', '/visit.php?id=3']);
eq('A5: links are read from the folder the page names as its own', links('<head><base href="/site/"></head><body><a href="about.html">About</a></body>'), ['/site/about.html']);
{
  // a page below the top that names a folder of its own: its photos and buttons are where a browser finds them
  const inner = (head) => { const p = L.readOldPage(`<html><head><title>Team</title>${head}</head><body><main><h1>Our team</h1><p>We have baked pies here since 1998.</p><img src="images/shop.jpg" alt="The shop" width="800" height="600"><p><a href="services.html">What we do</a></p></main></body></html>`, HOME + 'about/team.html'); return p.nodes.flatMap((n) => [n.src, n.href]).filter(Boolean).map((u) => u.replace(`https://${OLD}`, '')); };
  eq('A5b: with no folder named, from the page’s own', inner(''), ['/about/images/shop.jpg', '/about/services.html']);
  eq('A5c: with one named, from there', [inner('<base href="/">'), inner('<base href="/site/">'), inner(`<base target="_blank"><BASE HREF='https://${OLD}/a/'>`)], [['/images/shop.jpg', '/services.html'], ['/site/images/shop.jpg', '/site/services.html'], ['/a/images/shop.jpg', '/a/services.html']]);
  eq('A5d: the first one counts, and one in a comment or a script is none', [inner('<base href="/one/"><base href="/two/">'), inner('<!-- <base href="/old/"> --><script>"<base href=/x/>"</script>'), links('<head><base href="/one/"><base href="/two/"></head><body><a href="about.html">About</a></body>')], [['/one/images/shop.jpg', '/one/services.html'], ['/about/images/shop.jpg', '/about/services.html'], ['/one/about.html']]);
}
ok('A6: a page named after the “?” is a page, never the home page; one that is only counted visits is the home page', L.classifyOldAddress('/index.php?page=about') === 'page' && L.classifyOldAddress('/?page_id=12') === 'page' && L.classifyOldAddress('/?utm_source=x') === 'home' && L.classifyOldAddress('/index.php') === 'home' && L.classifyOldAddress('/default.aspx') === 'home');
ok('A7: a sign-in, an email cover and a file are not pages', ['/wp-login.php', '/cdn-cgi/l/email-protection', '/menu.docx', '/tour.mp4', '/events.ics'].every((p) => L.classifyOldAddress(p) === 'skip'), ['/wp-login.php', '/cdn-cgi/l/email-protection', '/menu.docx', '/tour.mp4', '/events.ics'].map((p) => L.classifyOldAddress(p)).join());

// ═══ B. the routes ═══
const SITE = 'dddd1111-2222-4333-8444-555566667777';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@diner.example', requestId: 't' };
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', ...x });
const req = (body) => new Request('https://fn.test/functions/v1/presence/import/old-site/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const T = () => db.tables;
const page = (title, words, more = '') => `<html><head><title>${title} | The Old Diner</title><meta name="description" content="${words}"></head><body><main><h1>${title}</h1><p>${words}</p>${more}</main></body></html>`;
const HOME_HTML = `<html><head><title>The Old Diner</title></head><body><header><nav><a href="index.html">Home</a><a href="about.html">About</a><a href="menu.html">Menu</a><a href="/blog/pie-week">Pie week</a><a href="menu.pdf">Menu to print</a><a href="/index.php?page=hours">Hours</a></nav></header><main><h1>The Old Diner</h1><p>Pie since 1961.</p></main></body></html>`;
const PAGES = {
  '/': HOME_HTML, '/about.html': page('About us', 'A family counter in Burbank.', `<div class="btn"><a href="/index.php?page=hours">See our hours</a></div><div class="btn"><a href="menu.html">See the menu</a></div>`), '/menu.html': page('Our menu', 'Breakfast all day.'),
  '/blog/pie-week': page('Pie week', 'Seven pies in seven days.'), '/index.php?page=hours': page('Our hours', 'Open 7 to 3, every day.'), '/index.php?page=gifts': page('Gift cards', 'Any amount, at the counter.'), '/secret-recipe.html': page('The secret recipe', 'Butter, and more butter.'),
};
// each old website answers its own way: `up` its address, and what is at a path
let world = {}; const asked = [];
let limiter = null;   // Map of what was counted, while a check plays the limiter; null lets everything through
let refuse = 0;       // how many saves of the list of what came in are refused, from now on
const answer = (body, status = 200, headers = { 'content-type': 'text/html' }) => new Response(body, { status, headers });
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname.endsWith('.example')) {
    asked.push(u.href);
    const w = world[u.origin];
    if (!w) throw new TypeError('no one there');
    const r = w(u.pathname + u.search, u);
    return r || answer('not here', 404);
  }
  if (refuse > 0 && /^(?:POST|PATCH)$/.test(init.method || '') && u.pathname.endsWith('/presence_sales_templates')) { refuse--; return answer('{"message":"boom"}', 500, { 'content-type': 'application/json' }); }
  if (limiter && u.pathname.endsWith('/rpc/rate_hit')) {
    const b = JSON.parse(init.body), n = (limiter.get(b.p_bucket) || 0) + 1; limiter.set(b.p_bucket, n);
    return answer(JSON.stringify(n <= b.p_max), 200, { 'content-type': 'application/json' });
  }
  return inner(url, init);
};
const plain = (p) => (p in PAGES ? answer(PAGES[p]) : null);
const seed = () => { asked.length = 0; db.reset({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [], page_seo: {}, updated_at: '2026-12-21T10:00:00Z' }],
  presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], presence_sales_templates: [],
}); };
const plan = async (from) => res(await R.handleImportPlan(req({ from }), site(), cors));
const bring = async (paths, origin = `https://${OLD}`) => res(await R.handleImportBring(req({ from: OLD, urls: paths.map((p) => origin + p) }), site(), owner, cors));
const pages = () => T().presence_settings[0].pages || [];
const list = (r) => (r.body?.data?.items || []).map((i) => `${i.kind} ${i.path}`);

seed(); world = { [`https://${OLD}`]: plain };
{
  const r = await plan(OLD);
  ok('B1: with no page list, the old home page and the pages it links to are the list', r.status === 200, JSON.stringify(r.body));
  eq('B2: …the home page first, then its menu; a file is counted out', [list(r), r.body?.data?.left_out], [['home /', 'page /about.html', 'page /menu.html', 'post /blog/pie-week', 'page /index.php?page=hours'], 1]);
  ok('B3: …and the answer says where the list came from, with the room and the size of a press', r.body?.data?.from_home === true && r.body?.data?.host === OLD && r.body?.data?.origin === `https://${OLD}` && r.body?.data?.room?.pages === 40 && r.body?.data?.batch === 3, JSON.stringify(r.body?.data));
  eq('B4: …each with the address to bring it in by', (r.body?.data?.items || []).map((i) => i.url), [HOME, `${HOME}about.html`, `${HOME}menu.html`, `${HOME}blog/pie-week`, `${HOME}index.php?page=hours`]);

  const b = await bring(['/about.html', '/index.php?page=hours', '/secret-recipe.html']);
  const got = Object.fromEntries((b.body?.data?.results || []).map((x) => [x.path, x]));
  ok('B5: a page typed by its address, in no list, comes in like any other', got['/secret-recipe.html']?.state === 'in' && pages().some((p) => p.slug === 'secret-recipe' && p.hideNav === true), JSON.stringify(b.body));
  ok('B6: a page named after the “?” comes in under its own title, not as the old home page', got['/index.php?page=hours']?.kind === 'page' && pages().some((p) => p.slug === 'our-hours' && p.title === 'Our hours') && !pages().some((p) => p.title === R.OLD_HOME_TITLE), JSON.stringify(pages().map((p) => p.slug)));
  eq('B7: …with no forward, since one for its address would take every page named that way', T().presence_redirects.map((x) => `${x.from_path} ${x.to_path}`).sort(), ['/about.html /about-old-site/', '/secret-recipe.html /secret-recipe/']);
  ok('B8: …and a button that pointed at it points at its page here', JSON.stringify(pages().find((p) => p.slug === 'about-old-site')).includes('"/our-hours/"'), JSON.stringify(pages().find((p) => p.slug === 'about-old-site')));
  const more = await bring(['/index.php?page=gifts', '/index.php?page=hours']);
  eq('B9: another page named the same way is its own page, and one that is in already isn’t brought twice', [(more.body?.data?.results || []).map((x) => `${x.path} ${x.state} ${x.slug}`), more.body?.data?.forwards, T().presence_redirects.length], [['/index.php?page=gifts in gift-cards', '/index.php?page=hours already our-hours'], 0, 2]);
  const again = await plan(OLD);
  eq('B10: the list says what is in already; the home page isn’t', (again.body?.data?.items || []).filter((i) => i.done).map((i) => i.path), ['/about.html', '/index.php?page=hours']);
  const gone = await bring(['/abuot.html']);
  ok('B11: an address with no page there says so, not to try again', gone.body?.data?.results?.[0]?.state === 'unread' && gone.body?.data?.results?.[0]?.gone === true && gone.body?.data?.results?.[0]?.message === 'There is no page at that address.', JSON.stringify(gone.body));
}

// ── an old site with no padlock answers only over http ──
seed(); world = { [`http://${OLD}`]: plain };
{
  const r = await plan(OLD);
  ok('B12: an old site with no padlock is read the way it answers', r.status === 200 && r.body?.data?.origin === `http://${OLD}` && r.body?.data?.items?.[1]?.url === `http://${OLD}/about.html`, JSON.stringify(r.body));
  const b = await bring(['/about.html'], `http://${OLD}`);
  ok('B13: …and its pages come in', b.body?.data?.results?.[0]?.state === 'in', JSON.stringify(b.body));
  asked.length = 0;
  const typed = await plan(`https://${OLD}`);
  ok('B14: …but an address typed with https is read as typed', typed.status === 422 && asked.every((u) => u.startsWith('https:')), JSON.stringify([typed.body, asked]));
}
world = { [`http://${OLD}`]: (p) => (p === '/sitemap.xml' ? answer(`<urlset><url><loc>http://${OLD}/pies</loc></url></urlset>`, 200, { 'content-type': 'application/xml' }) : plain(p)) };
eq('B15: …its own page list too, when it has one', [list(await plan(OLD)), (await plan(OLD)).body?.data?.from_home || false], [['page /pies'], false]);

// ── nothing to list ──
seed(); world = { [`https://${OLD}`]: (p) => (p === '/' ? answer('<html><body><h1>Coming soon</h1></body></html>') : null) };
eq('B16: a home page that links to nothing is still offered', list(await plan(OLD)), ['home /']);
world = { [`https://${OLD}`]: () => answer('<html><body>Forbidden</body></html>', 403) };
{
  const r = await plan(OLD);
  ok('B17: a home page that can’t be read leaves the box for an address, with all it needs', r.status === 422 && r.body?.error === 'no_sitemap' && r.body?.message === `We couldn’t find a list of pages on ${OLD}. Its pages can be added one at a time by address.` && r.body?.host === OLD && r.body?.origin === `https://${OLD}` && r.body?.room?.pages === 40 && r.body?.batch === 3, JSON.stringify(r.body));
}
world = {};
{
  const r = await plan('old-dinner.example');
  ok('B18: an address where nothing answers says so first: it may be a slip of the keys', r.status === 422 && r.body?.error === 'no_sitemap' && r.body?.message === 'Nothing answered at old-dinner.example just now. Check the address, or add its pages one at a time by address.', JSON.stringify(r.body));
}
world = { [`https://${OLD}`]: (p) => new Response(null, { status: 301, headers: { location: `https://new-diner.example${p}` } }), 'https://new-diner.example': (p) => plain(p) };
{
  const r = await plan(OLD);
  ok('B19: an address that sends visitors to another website names it, and lists none of its pages as this one’s', r.status === 422 && r.body?.error === 'moved' && r.body?.message === 'That address sends visitors to new-diner.example. Type that one instead.', JSON.stringify(r.body));
}
world = { [`https://${OLD}`]: (p) => new Response(null, { status: 301, headers: { location: `https://www.${OLD}${p}` } }), [`https://www.${OLD}`]: plain };
eq('B20: …while one that only adds www is the same website', list(await plan(OLD)).slice(0, 2), ['home /', 'page /about.html']);

// ── a page list whose pages are named after the “?” ──
world = { [`https://${OLD}`]: (p) => (p === '/sitemap.xml' ? answer(`<urlset>${['/', '/?page_id=2', '/?page_id=7', '/about/'].map((x) => `<url><loc>https://${OLD}${x}</loc></url>`).join('')}</urlset>`, 200, { 'content-type': 'application/xml' }) : null) };
eq('B21: a page list that names its pages that way lists each one', list(await plan(OLD)), ['home /', 'page /?page_id=2', 'page /?page_id=7', 'page /about/']);

// ═══ C. "Read its pages" on the forwards card reads such a site too (routes/search.ts, routes/old_addresses.ts) ═══
const O = await import('../../supabase/functions/presence/routes/old_addresses.ts');
const fresh = () => { seed(); Object.assign(T(), { presence_old_pages: [], presence_old_sites: [], presence_monitor_connections: [], presence_faqs: [] }); };
const readIts = async (from) => res(await O.handleOldPagesRead(new Request('https://fn.test/functions/v1/presence/redirects/old', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from }) }), site(), owner, cors));
const kept = () => (T().presence_old_pages || []).map((r) => r.path).sort();
const LINKS = ['/about.html', '/blog/pie-week', '/index.php?page=hours', '/menu.html', '/menu.pdf'];
fresh(); world = { [`https://${OLD}`]: (p) => (p === '/' ? answer(HOME_HTML.replace('</nav>', '<a href="/wp-login.php">Staff</a><a href="/cart">Cart</a></nav>')) : plain(p)) };
{
  const r = await readIts(OLD);
  eq('C1: with no page list, the addresses its home page links to are kept, a menu to print among them, a sign-in and a cart not', [r.status, r.body?.data?.found, kept()], [200, 5, LINKS]);
  ok('C2: …and the answer says where they came from, with a suggestion for each', r.body?.data?.from_home === true && r.body?.data?.lines?.some((l) => l.from === '/about.html/' || l.from === '/about.html'), JSON.stringify(r.body));
}
fresh(); world = { [`http://${OLD}`]: plain };
{
  const r = await readIts(OLD);
  eq('C3: a site with no padlock is read the way it answers', [r.status, kept()], [200, LINKS]);
  ok('C4: …and what its home page carries is read there too', T().presence_old_sites?.[0]?.host === OLD && !!T().presence_old_sites?.[0]?.facts, JSON.stringify(T().presence_old_sites));
}
fresh(); world = { [`https://${OLD}`]: (p) => (p === '/sitemap.xml' ? answer(`<urlset><url><loc>https://${OLD}/pies</loc></url></urlset>`, 200, { 'content-type': 'application/xml' }) : plain(p)) };
{ const r = await readIts(OLD); eq('C5: a site with a page list is read from that, as before', [kept(), r.body?.data?.from_home || false], [['/pies'], false]); }
for (const [name, w] of [['a home page with no links', { [`https://${OLD}`]: (p) => (p === '/' ? answer('<html><body>Coming soon</body></html>') : null) }], ['one that can’t be read', { [`https://${OLD}`]: () => answer('<html><body>Forbidden</body></html>', 403) }],
  ['one that sends visitors to another website', { [`https://${OLD}`]: (p) => new Response(null, { status: 301, headers: { location: `https://new-diner.example${p}` } }), 'https://new-diner.example': plain }], ['nothing there', {}]]) {
  fresh(); world = w; const r = await readIts(OLD);
  eq(`C6: ${name}: paste them instead, and nothing is kept`, [r.status, r.body?.message, kept()], [422, `We couldn’t find a list of pages on ${OLD}. Paste the old addresses instead, one per line.`, []]);
}
// the same website is read by the suggestions alone (GET /redirects/suggest), which had no limit at all (review of Dec 22, 17)
fresh(); world = { [`https://${OLD}`]: plain };
{
  const { handleRedirectSuggest } = await import('../../supabase/functions/presence/routes/search.ts');
  const suggest = async (from = OLD) => res(await handleRedirectSuggest(new Request(`https://fn.test/functions/v1/presence/redirects/suggest?from=${from}`), site(), cors));
  limiter = new Map();
  const first = await suggest(), codes = [first.status];
  for (let i = 0; i < 18; i++) codes.push((await suggest()).status);
  eq('C7: the suggestions alone answer as before, nineteen times in an hour', [codes.every((c) => c === 200), first.body?.data?.found, kept()], [true, 5, []]);
  eq('C8: …the twentieth may be Read its pages: the two share one allowance, as they read the same website', (await readIts(OLD)).status, 200);
  asked.length = 0;
  const over = await suggest(), both = await readIts(OLD);
  eq('C9: …and after that neither asks the old website again', [over.status, over.body?.error, over.body?.message, both.status, asked.length], [429, 'rate_limited', 'That was read a lot just now. Try again in an hour.', 429, 0]);
  limiter = null;
}

// ═══ D. only its own pages, each once (review of Dec 22) ═══
const go = (to, status = 302) => new Response(null, { status, headers: { location: to } });
const BOOKER = 'booking-company.example', SOCIAL = 'social.example', FREE = 'homepages.example';
const inOld = (r) => (r.body?.data?.results || []).map((x) => `${x.path} ${x.state}${x.slug ? ' ' + x.slug : ''}`);
const names = () => pages().map((p) => p.slug);
const shop = (extra = {}) => ({ [`https://${OLD}`]: (p) => (extra[p] || plain)(p), [`https://${BOOKER}`]: () => answer(page('Booking Company: salons near you', 'Find a salon in your town.')) });

// ── a menu link that sends visitors to another company ──
seed(); world = shop({ '/': () => answer(HOME_HTML.replace('</nav>', '<a href="/book">Book a table</a><a href="/start">Start</a></nav>')), '/book': () => go(`https://${BOOKER}/salons`), '/start': () => go('/', 301) });
{
  const l = list(await plan(OLD));
  const r = await bring(['/book', '/start']), [book, start] = r.body?.data?.results || [];
  ok('D1: a page that sends visitors to another company’s website isn’t brought in, and says where it goes', l.includes('page /book') && book?.state === 'unread' && book.gone === true && book.why === `sends visitors to ${BOOKER}` && book.message === `That address sends visitors to ${BOOKER}.`, JSON.stringify([l, book]));
  ok('D2: one that leads to the home page now isn’t brought in as a page of another name', start?.state === 'unread' && start.gone === true && start.why === 'leads to the home page', JSON.stringify(start));
  eq('D3: …and neither made a page or a forward', [names(), T().presence_redirects.length], [[], 0]);
}
// ── an old address that only sends visitors to a page on a social site ──
const social = { '/': page('Social', 'Everyone is here.', '<a href="/signup">Sign up</a>'), '/olddiner': `<html><head><title>The Old Diner on Social</title></head><body><nav><a href="/signup">Sign up</a><a href="/about">About Social</a><a href="/jobs">Jobs</a></nav><main><h1>The Old Diner</h1><p>Pies since 1998.</p><a href="/olddiner/photos">Photos</a><a href="/olddiner/">Page</a><a href="/olddinerstore">Another shop</a></main></body></html>`, '/olddiner/photos': page('Photos', 'Pies.') };
world = { [`https://${OLD}`]: () => go(`https://${SOCIAL}/olddiner`, 301), [`https://${SOCIAL}`]: (p) => (social[p.replace(/\/$/, '')] || social[p] ? answer(social[p.replace(/\/$/, '')] || social[p]) : null) };
seed();
{
  const r = await plan(OLD);
  ok('D4: it says which page, and doesn’t send anybody to list the social site', r.status === 422 && r.body?.error === 'moved' && r.body?.message === `That address sends visitors to ${SOCIAL}/olddiner, a page on another website. If that is the old website, type that address instead.`, JSON.stringify(r.body));
  const t = await plan(`${SOCIAL}/olddiner`);
  eq('D5: that address typed: the page and what lies under it, none of the social site’s own', [t.status, list(t), t.body?.data?.under, t.body?.data?.from_home], [200, ['page /olddiner', 'page /olddiner/photos'], `${SOCIAL}/olddiner`, true]);
}
world[`https://${SOCIAL}`] = (p) => (p === '/robots.txt' ? answer(`Sitemap: https://${SOCIAL}/sitemap.xml`, 200, { 'content-type': 'text/plain' }) : p === '/sitemap.xml' ? answer(`<urlset>${[...Array(400)].map((_, i) => `<url><loc>https://${SOCIAL}/shop-${i}</loc></url>`).join('')}<url><loc>https://${SOCIAL}/olddiner/hours</loc></url></urlset>`, 200, { 'content-type': 'application/xml' }) : social[p] ? answer(social[p]) : null);
eq('D6: …with a page list of four hundred others’ pages too', list(await plan(`https://${SOCIAL}/olddiner`)), ['page /olddiner', 'page /olddiner/hours']);
// ── a website in a folder of a free host ──
const smith = { '/': page('Homepages', 'Free pages for all.', '<a href="/plans">Plans</a><a href="/support">Support</a>'), '/~smith/': `<html><head><title>Smith Pottery</title></head><body><nav><a href="index.html">Home</a><a href="about.html">About</a><a href="/~smith/About.html">About us</a><a href="shop/">Shop</a><a href="../plans">Get your own page</a><a href="/~jones/">Next site</a></nav><main><h1>Smith Pottery</h1><p>Bowls.</p></main></body></html>` };
world = { [`https://${FREE}`]: (p) => (p === '/~smith' ? go('/~smith/', 301) : p === '/~smith/index.html' ? answer(smith['/~smith/']) : smith[p] ? answer(smith[p]) : null) };
seed();
for (const [typed, first] of [[`${FREE}/~smith/`, '/~smith/'], [`${FREE}/~smith`, '/~smith/'], [`https://${FREE}/~smith/index.html`, '/~smith/index.html']]) {
  const r = await plan(typed);
  eq(`D7: ${typed}: the Smith pages, not the host’s, each once`, [list(r), r.body?.data?.under], [[`page ${first}`, 'page /~smith/about.html', 'page /~smith/shop/'], `${FREE}/~smith`]);
}
{
  const r = await plan(`${FREE}/~smyth/`);
  ok('D8: no page there says so, with the box for an address', r.status === 422 && r.body?.error === 'no_sitemap' && r.body?.message === `There is no page at ${FREE}/~smyth/. Check the address, or type ${FREE} alone for the whole website.` && r.body?.batch === 3, JSON.stringify(r.body));
}
// ── a closed site on a free host's own name sends visitors to the host ──
world = { 'https://olddiner.homepages.example': (p) => go(`https://www.${FREE}${p}`), [`https://www.${FREE}`]: (p) => (p === '/robots.txt' ? answer(`Sitemap: https://www.${FREE}/sitemap.xml`, 200, { 'content-type': 'text/plain' }) : p === '/sitemap.xml' ? answer(`<urlset><url><loc>https://www.${FREE}/plans</loc></url></urlset>`, 200, { 'content-type': 'application/xml' }) : answer(smith['/'])) };
{
  const r = await plan(`olddiner.${FREE}`);
  ok('D9: the host’s own pages aren’t the closed site’s', r.status === 422 && r.body?.error === 'moved' && r.body?.message === `That address sends visitors to www.${FREE}. If that is the old website, type that address instead.`, JSON.stringify(r.body));
}
// ── a page's own address on the old website ──
world = { [`https://${OLD}`]: (p) => ({ '/about-us': () => answer(page('About us', 'A family counter.', '<a href="/about-us/team">Team</a><a href="/menu.html">Menu</a>')), '/start-here': () => go('/', 301) }[p] || plain)(p) };
seed();
eq('D10: a page’s address: that page and what is under it', [list(await plan(`${OLD}/about-us`)), (await plan(`${OLD}/about-us`)).body?.data?.under], [['page /about-us', 'page /about-us/team'], `${OLD}/about-us`]);
for (const typed of ['about.html', 'index.html', 'index.php?page=hours', '?utm_source=x', 'start-here']) {
  const r = await plan(`${OLD}/${typed}`);
  eq(`D11: ${typed}: the whole website, as before`, [list(r).slice(0, 2), r.body?.data?.under], [['home /', 'page /about.html'], undefined]);
}

// ── one page, whatever its address is written like ──
world = { [`https://${OLD}`]: (p) => ({ '/about-us': 1, '/about-us/': 1, '/About-Us': 1, '/story/': 1, '/story/index.html': 1 }[p] ? answer(page(/story/.test(p) ? 'Our story' : 'About us', 'A family counter.')) : p === '/our-story' ? go('/story/', 301) : p === '/' ? answer('<html><head><title>The Old Diner</title></head><body><nav><a href="/about-us/">About</a><a href="/our-story">Story</a><a href="/story/index.html">Our story</a></nav><main><h1>The Old Diner</h1><p>Pies.</p></main></body></html>') : p === '/index.html' ? answer(page('The Old Diner', 'Pies.')) : null) };
seed();
{
  eq('D12: typed one way…', inOld(await bring(['/about-us'])), ['/about-us in about-us']);
  eq('D13: …the menu’s own way of writing it is that page, already in', (await plan(OLD)).body?.data?.items?.find((i) => i.path === '/about-us/')?.done, true);
  eq('D14: …and brought in again under either name it makes no second one', [inOld(await bring(['/about-us/', '/About-Us'])), names()], [['/about-us/ already about-us', '/About-Us already about-us'], ['about-us']]);
  eq('D15: the home page under two names is one', inOld(await bring(['/', '/index.html'])).map((x) => x.split(' ').slice(0, 2).join(' ')), ['/ in', '/index.html already']);
  const moved = await bring(['/our-story']), twice = await bring(['/story/index.html']);
  eq('D16: an address that leads to another page of the old website is that page', [inOld(moved), inOld(twice), names().filter((x) => /story/.test(x))], [['/our-story in our-story'], ['/story/index.html already our-story'], ['our-story']]);
  eq('D17: …and both addresses forward to it', T().presence_redirects.map((x) => `${x.from_path} ${x.to_path}`).filter((x) => /story/.test(x)).sort(), ['/story/ /our-story/', '/story/index.html /our-story/']);
  world[`https://${OLD}`] = (p) => (p === '/sitemap.xml' ? answer(`<urlset>${['/pies', '/pies/', '/Pies'].map((x) => `<url><loc>https://${OLD}${x}</loc></url>`).join('')}</urlset>`, 200, { 'content-type': 'application/xml' }) : null);
  eq('D18: a page list that names a page three ways lists it once', list(await plan(OLD)), ['page /pies']);
}

// ═══ E. what couldn't be read is never "nothing" ═══
world = { [`https://${OLD}`]: plain };
for (const [table, what, words] of [['presence_sales_templates', 'the list of what came in', 'What came in before couldn’t be read just now, so nothing was brought in. Try again in a moment.'], ['presence_media', 'the photos here', 'How much room this website has couldn’t be read just now, so nothing was brought in. Try again in a moment.'], ['presence_settings', 'the pages here', 'How much room this website has couldn’t be read just now, so nothing was brought in. Try again in a moment.']]) {
  seed(); db.fail.add(table);
  const p = await plan(OLD), b = await bring(['/about.html']);
  db.fail.delete(table);
  eq(`E1: ${what} can’t be read: said so, nothing listed as new and nothing brought in`, [p.status, p.body?.error, p.body?.message, b.status, b.body?.message, names()], [502, 'read_failed', words, 502, words, []]);
}

// ═══ what came in, and the list that says so couldn't be saved (review of Dec 22, 14): a second copy could come in without a word ═══
{
  const listed = () => { const r = (T().presence_sales_templates || [])[0]; return Object.keys(r ? JSON.parse(r.body).done : {}).sort(); };
  seed(); refuse = 2;   // both pages' saves; the one more at the end goes through
  let b = await bring(['/about.html', '/menu.html']);
  eq('E2: a save of the list that fails is made once more at the end, for every page of the press', [inOld(b), listed(), refuse, 'unnoted' in (b.body?.data || {})], [['/about.html in about-old-site', '/menu.html in menu-old-site'], ['/about.html', '/menu.html'], 0, false]);
  eq('E3: …so neither can come in twice', [inOld(await bring(['/about.html', '/menu.html'])), names()], [['/about.html already about-old-site', '/menu.html already menu-old-site'], ['about-old-site', 'menu-old-site']]);
  seed(); refuse = 1;   // the first page's save alone: the second page's carries both
  b = await bring(['/about.html', '/menu.html']);
  eq('E4: one that fails and is followed by one that works needs nothing more', [listed(), 'unnoted' in (b.body?.data || {})], [['/about.html', '/menu.html'], false]);
  seed(); refuse = 99;
  b = await bring(['/about.html']); refuse = 0;
  eq('E5: when it can’t be saved at all the page is in, and the answer says the list doesn’t know', [b.status, inOld(b), names(), listed(), b.body?.data?.unnoted], [200, ['/about.html in about-old-site'], ['about-old-site'], [], true]);
}

// ═══ F. the letters a page was written in ═══
{
  const cp = (t) => new Uint8Array([...t].map((c) => ({ '’': 0x92, 'é': 0xe9, '–': 0x96 }[c] ?? c.charCodeAt(0)))), utf = (t) => new TextEncoder().encode(t);
  const html = (head) => `<html><head>${head}<title>Our café</title></head><body><main><h1>Our café</h1><p>We’ve baked here – since 1998.</p></main></body></html>`;
  const read = async (bytes, type) => { seed(); world = { [`https://${OLD}`]: (p) => (p === '/cafe.html' ? new Response(bytes, { status: 200, headers: { 'content-type': type } }) : null) }; await bring(['/cafe.html']); const p = pages()[0]; return p ? `${p.title}: ${/We.ve baked here . since 1998/.exec(JSON.stringify(p.blocks))?.[0]}` : 'none'; };
  const want = 'Our café: We’ve baked here – since 1998';
  eq('F1: a hand-made page in the old Windows letters that doesn’t say so', await read(cp(html('')), 'text/html'), want);
  eq('F2: one that says so', [await read(cp(html('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">')), 'text/html'), await read(cp(html('')), 'text/html; charset=ISO-8859-1')], [want, want]);
  eq('F3: a page in today’s letters, saying so or not, or with a name nobody knows', [await read(utf(html('<meta charset="utf-8">')), 'text/html'), await read(utf(html('')), 'text/html'), await read(utf(html('')), 'text/html; charset=klingon')], [want, want, want]);
  const [top, end] = html('').split('</main>').map(utf);
  eq('F4: one broken letter in a page of today’s doesn’t spoil the rest', await read(new Uint8Array([...top, ...utf('<p>And our '), 0xe9, ...utf('</p></main>'), ...end]), 'text/html'), want);
  eq('F5: a page that names the letters it can’t be in, and one with a mark at its start', [await read(utf(html('<meta charset="utf-16">')), 'text/html'), await read(new Uint8Array([0xef, 0xbb, 0xbf, ...utf(html(''))]), 'text/html; charset=iso-8859-1')], [want, want]);
}

// ═══ G. a broken page is read once, not over and over ═══
{
  const words = '<h1>Our pies</h1><p>Seven in seven days.</p><!-- old --><p>And a cake.</p>', slow = [];
  for (const [name, bit] of [['links with no end', '<a '], ['comments with no end', '<!-- '], ['details with no end', '<meta '], ['links in quotes with no end', '<a href="'], ['main parts with no end', '<main>'], ['titles with no end', '<title>'], ['dates with no end', '<time datetime='], ['bold words never closed', '<b>word '], ['paragraphs never closed', '<p>word ']]) {
    for (const [end, tail] of [['', ''], [' and a last tag', '</body></html>']]) {
      const html = `<html><head></head><body>${words}${bit.repeat(20000)}${tail}`, t = performance.now();
      L.homePageLinks(html, HOME); const p = L.readOldPage(html, HOME), ms = performance.now() - t;
      if (ms > 4000 || !p.nodes.some((n) => n.text === 'And a cake.')) slow.push(`${name}${end}: ${Math.round(ms)} ms, ${p.nodes.map((n) => n.text).slice(0, 3).join(' / ').slice(0, 80)}`);
    }
  }
  eq('G1: a page broken twenty thousand times is read in a moment, with its words', slow, []);
}

// ── a broken page list, thousands of openings with no end, is read once too ──
seed(); world = { [`https://${OLD}`]: (p) => (p === '/sitemap.xml' ? answer(`<urlset><url><loc>https://${OLD}/about.html</loc></url>${'<url>'.repeat(100000)}`, 200, { 'content-type': 'application/xml' }) : null) };
{
  const t = performance.now(), r = await plan(OLD), ms = Math.round(performance.now() - t);
  ok('G2: a page list with 100,000 openings that never end is answered in a moment', ms < 3000 && list(r).join() === 'page /about.html', `${ms} ms, ${JSON.stringify(r.body).slice(0, 200)}`);
}
// ── and a robots.txt of empty lines, which is read first, here and by the suggestions ──
seed(); world = { [`https://${OLD}`]: (p) => (p === '/robots.txt' ? answer(`  Sitemap: https://${OLD}/list.xml\r\n${'\n'.repeat(70000)}`, 200, { 'content-type': 'text/plain' }) : p === '/list.xml' ? answer(`<urlset><URL><loc>https://${OLD}/about.html</loc></URL></urlset>`, 200, { 'content-type': 'application/xml' }) : null) };
{
  const { handleRedirectSuggest } = await import('../../supabase/functions/presence/routes/search.ts');
  let t = performance.now(); const took = () => { const ms = Math.round(performance.now() - t); t = performance.now(); return ms; };
  const r = await plan(OLD), a = took();
  const s = await res(await handleRedirectSuggest(new Request(`https://fn.test/functions/v1/presence/redirects/suggest?from=${OLD}`), site(), cors)), b = took();
  ok('G3: a robots.txt that ends in 70,000 empty lines is read in a moment, and the list it names is found', a < 3000 && b < 3000 && list(r).join() === 'page /about.html' && s.body?.data?.found === 1, `${a} and ${b} ms, ${JSON.stringify([r.body, s.body]).slice(0, 300)}`);
}

console.log(`\n════ BRING IN AN OLD WEBSITE WITH NO PAGE LIST (item 878): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
