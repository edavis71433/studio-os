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

console.log(`\n════ BRING IN AN OLD WEBSITE WITH NO PAGE LIST (item 878): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
