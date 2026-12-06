// ── Bringing in an old website, polish (builder item 617) ────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_import_617_test.mjs
// Seen bringing in a real 20-page Squarespace site (Nov 30 and Dec 6 2026): the page's heading
// showed twice, a small label above a heading or a single figure became a section of its own,
// buttons came in as plain words, cards, questions and steps came in as one long text, a page
// with more than twelve parts lost the rest without a word (seven parts of its terms page), the
// importer stopped at 20 pages though the site holds 40, the old home page landed as a hidden
// page with its old address forwarding to it, an old address in a folder got no forward, and a
// photo shown on six pages came into Files six times. Part A reads pages shaped the way
// Squarespace writes them; part B drives the routes on the in-memory database, the old website
// and the photo store played by a stand-in fetch. Every business here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const L = await import('../../supabase/functions/presence/lib/site_import.ts');
const R = await import('../../supabase/functions/presence/routes/site_import.ts');
const { validateBlocks } = await import('../../supabase/functions/presence/lib/site_blocks.ts');
const { PAGES_MAX } = await import('../../supabase/functions/presence/lib/site_limits.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const OLD = 'old-bakery.example';
const btn = (href, words) => `<div class="sqs-block-button-container"><a href="${href}" class="sqs-block-button-element">  ${words}  </a></div>`;
const label = (words) => `<p class="sqsrte-small"><span><strong>${words}</strong></span></p>`;
// a Squarespace-shaped page: a label over its heading, buttons, a photo; cards; a quote; steps; figures; questions; a closing call
const HOME = `<html><head><title>Willow Bakery | Burbank Bakery</title><meta name="description" content="Bread baked before sunrise in Burbank."></head><body><header><nav><a href="/menu">Menu</a></nav></header><main>
${label('BAKERY · BURBANK')}<h1>Fresh bread, baked before sunrise.</h1><p>We bake small batches every morning in our Burbank kitchen.</p>
${btn('https://order.example/willow', 'Order ahead →')}${btn('/menu', 'See the menu')}<img data-src="https://images.example-cdn.com/hero.jpg" alt="Loaves on a rack">
${label('WHAT WE BAKE')}<h2>Three things we do every day.</h2><p>Everything is made by hand.</p>
<h4>Sourdough</h4><p>A three-day loaf with a dark crust.</p><p><a href="/sourdough">See sourdough →</a></p>
<h4>Croissants</h4><p>Butter from a farm up the coast.</p><p><a href="/pastry">See pastry →</a></p>
<h4>Cakes</h4><p>Order a week ahead for birthdays.</p><p><a href="/cakes">See cakes →</a></p>
<p>Not sure what to pick? Ask at the counter.</p>
${label('★★★★★ GOOGLE REVIEW')}<h3><em>“The best croissant I've had outside Paris, and the people are lovely.”</em></h3><p><strong>Sam P.</strong> · <a href="https://g.example/review/1">Read it on Google →</a></p>
<h2>How catering works.</h2>
<p>01</p><h4>Tell us the date</h4><p>Pick a day at least two days out.</p>
<p>02</p><h4>Pick your trays</h4><p>Mix and match any of our trays.</p>
<p>03</p><h4>Collect or we deliver</h4><p>We deliver within five miles of Burbank.</p>
<h2>Our numbers.</h2><h3>200+</h3><p>LOAVES A DAY</p><h3>12 years</h3><p>ON MAGNOLIA BLVD</p><h3>5 miles</h3><p>DELIVERY RADIUS</p><p>Ask about wholesale for cafés.</p>
<h2>Questions people ask.</h2><h4>Do you deliver?</h4><p>Yes, within five miles.</p><h4>Is everything vegan?</h4><p>No, but the sourdough is.</p><h4>Can I order the same day?</h4><p>Bread yes, cakes no.</p>
${label("LET'S TALK")}<h2>Planning an event?</h2><p>Tell us what you need and we'll make it.</p>${btn('/contact', 'Ask about catering')}${btn('/wholesale', 'Wholesale')}
<div><a href="https://images.example-cdn.com/tray.png">Trays · click to enlarge</a></div>
</main><footer><p>© Willow</p></footer></body></html>`;

// ═══ A. reading and shaping ═══
let k = 0;
const id = () => `${String(++k).padStart(8, '0')}-0000-4000-8000-000000000000`;
{
  const page = L.readOldPage(HOME, `https://${OLD}/home`);
  const buttons = page.nodes.filter((n) => n.kind === 'a');
  ok('A1: a line that is all one link is a button, with where it goes made a full address', buttons.some((b) => b.text === 'Order ahead →' && b.href === 'https://order.example/willow') && buttons.some((b) => b.text === 'See the menu' && b.href === `https://${OLD}/menu`), JSON.stringify(buttons));
  const review = page.nodes.find((n) => /Sam P\./.test(n.text || ''));
  ok('A2: a link to another website inside words is kept in the words', review?.kind === 'p' && review.md === 'Sam P. · [Read it on Google →](https://g.example/review/1)', JSON.stringify(review));
  const known = new Map([['/sourdough', 'sourdough'], ['/pastry', 'pastry']]);
  const made = L.pageSections(page.nodes, id, (h) => L.linkHere(h, OLD, known));
  const secs = made.sections;
  const types = secs.map((s) => s.type).join();
  ok('A3: the page’s own heading is its title only: no section repeats it', page.title === 'Fresh bread, baked before sunrise.' && !secs.some((s) => s.title === page.title || String(s.body || '').includes(page.title)), types);
  ok('A4: its label, words and photo open the page together, its buttons in a row under them', secs[0].type === 'image_text' && secs[0].body === '**BAKERY · BURBANK**\n\nWe bake small batches every morning in our Burbank kitchen.' && !!secs[0].image_id && secs[1].type === 'buttons' && JSON.stringify(secs[1].buttons) === JSON.stringify([{ label: 'Order ahead →', url: 'https://order.example/willow', style: 'primary' }, { label: 'See the menu', url: `https://${OLD}/menu`, style: 'outline' }]), JSON.stringify(secs.slice(0, 2)));
  ok('A5: a small label is never a section of its own', !secs.some((s) => /^(\*\*)?(WHAT WE BAKE|LET'S TALK)(\*\*)?$/.test(String(s.body || '').trim())), types);
  const cards = secs.find((s) => s.type === 'cards');
  ok('A6: a row of headings with a few words and a link each is a row of cards, the links to pages here', cards && cards.cards.length === 3 && cards.cards[0].heading === 'Sourdough' && cards.cards[0].text === 'A three-day loaf with a dark crust.' && cards.cards[0].link === '/sourdough/' && cards.cards[1].link === '/pastry/' && cards.cards[2].link === `https://${OLD}/cakes`, JSON.stringify(cards));
  const intro = secs[secs.indexOf(cards) - 1];
  ok('A7: …under the section’s heading and words; the words after the cards follow them', intro.type === 'richtext' && intro.title === 'Three things we do every day.' && intro.body === 'Everything is made by hand.' && secs[secs.indexOf(cards) + 1].body === 'Not sure what to pick? Ask at the counter.', JSON.stringify(intro));
  const quote = secs.find((s) => s.type === 'richtext' && /^\*\*★/.test(String(s.body)));
  ok('A8: a quote stays a quote, with its label and who said it, the link kept', quote && quote.body === '**★★★★★ GOOGLE REVIEW**\n\n> “The best croissant I\'ve had outside Paris, and the people are lovely.”\n\nSam P. · [Read it on Google →](https://g.example/review/1)', JSON.stringify(quote));
  const steps = secs.find((s) => s.type === 'process');
  ok('A9: numbered steps are a section of steps', steps && steps.title === 'How catering works.' && steps.steps.map((x) => x.step).join('|') === 'Tell us the date|Pick your trays|Collect or we deliver' && steps.steps[2].detail === 'We deliver within five miles of Burbank.', JSON.stringify(steps));
  const stats = secs.find((s) => s.type === 'stats');
  ok('A10: short figures are figures, each with its own line; the paragraph after them follows', stats && stats.title === 'Our numbers.' && JSON.stringify(stats.items) === JSON.stringify([{ value: '200+', label: 'LOAVES A DAY' }, { value: '12 years', label: 'ON MAGNOLIA BLVD' }, { value: '5 miles', label: 'DELIVERY RADIUS' }]) && secs[secs.indexOf(stats) + 1].body === 'Ask about wholesale for cafés.', JSON.stringify(stats));
  const faq = secs.find((s) => s.type === 'accordion');
  ok('A11: questions and their answers open and close', faq && faq.title === 'Questions people ask.' && faq.items.length === 3 && faq.items[0].summary === 'Do you deliver?' && faq.items[0].body === 'Yes, within five miles.', JSON.stringify(faq));
  const last = secs.find((s) => s.type === 'spotlight');
  ok('A12: a heading, a line and buttons are a highlighted line: its label above, its first button in it, the next under it', last && last.eyebrow === "LET'S TALK" && last.title === 'Planning an event?' && last.body === "Tell us what you need and we'll make it." && last.button.url === '/contact/' && secs[secs.indexOf(last) + 1].type === 'buttons' && secs[secs.indexOf(last) + 1].buttons[0].label === 'Wholesale', JSON.stringify(secs.slice(secs.indexOf(last))));
  ok('A13: a link to a photo file ("click to enlarge") is no button and no words', !JSON.stringify(secs).includes('click to enlarge') && !JSON.stringify(secs).includes('tray.png'));
  ok('A14: every section passes the editor’s own section check unchanged, and nothing is left out', validateBlocks(secs).length === secs.length && made.leftOut === 0 && secs.length <= L.SECTIONS_PER_PAGE, `${validateBlocks(secs).length}/${secs.length}`);
}
{
  // a long legal page: twenty parts, then a second heading with its own parts; nothing may be lost
  const parts = Array.from({ length: 20 }, (_, i) => `<h3>${i + 1}. Part ${i + 1}</h3><p>${'Words of part ' + (i + 1) + '. '}${'More words here. '.repeat(20)}</p>`).join('');
  const subs = ['Informational only', 'No warranty', 'What we send', 'Third-party sites', 'Contact'].map((h) => `<h3>${h}</h3><p>${h} words. ${'Plain words. '.repeat(15)}</p>`).join('');
  const page = L.readOldPage(`<main>${label('LEGAL')}<h1>Terms</h1><p>Effective today.</p>${parts}<h2>AI disclaimer</h2><p>Last updated.</p>${subs}</main>`, `https://${OLD}/terms`);
  const made = L.pageSections(page.nodes, id);
  const all = JSON.stringify(made.sections);
  const lost = [...Array.from({ length: 20 }, (_, i) => `Part ${i + 1}`), 'Informational only', 'No warranty', 'What we send', 'Third-party sites', 'AI disclaimer'].filter((h) => !all.includes(h));
  ok('A15: a page with more parts than sections keeps every part’s words, under their headings', !lost.length && made.leftOut === 0 && made.sections.length <= L.SECTIONS_PER_PAGE && validateBlocks(made.sections).length === made.sections.length, `lost: ${lost.join(', ')}; ${made.sections.length} sections`);
  ok('A16: …each text section within what a text section holds', made.sections.every((s) => s.type !== 'richtext' || String(s.body).length <= 4000));
}
{
  const page = L.readOldPage(`<main><h1>Who we bake for</h1><h2>Every kind of table.</h2><p>We bake for:</p>${['Cafés', 'Weddings', 'Offices', 'Schools', 'Markets'].map((w) => btn(`/for/${w.toLowerCase()}`, w)).join('')}</main>`, `https://${OLD}/who`);
  const secs = L.oldPageSections(page.nodes, id, (h) => L.linkHere(h, OLD, new Map()));
  const list = secs.find((s) => s.type === 'link_list');
  ok('A17: more than three buttons in a row are a list of links, so none is left out', list && list.links.length === 5 && list.links[0].label === 'Cafés' && list.links[4].label === 'Markets' && !secs.some((s) => s.type === 'buttons' || s.type === 'spotlight') && secs[0].type === 'richtext' && secs[0].title === 'Every kind of table.', JSON.stringify(secs));
  const long = 'A heading that runs on well past the eighty characters a section’s title can hold, every word of it';
  const p2 = L.readOldPage(`<main><h1>Our way</h1><h2>${long}</h2><p>The words under it.</p></main>`, `https://${OLD}/way`);
  const s2 = L.oldPageSections(p2.nodes, id);
  ok('A18: a heading longer than a section’s title stays whole, as the first line of its words', s2.length === 1 && !s2[0].title && s2[0].body === `## ${long}\n\nThe words under it.`, JSON.stringify(s2));
  const p3 = L.readOldPage(`<main><h1>Our numbers</h1><h2>In numbers</h2><h3>4–6 weeks</h3><p>A TYPICAL BUILD</p><h3>30 days</h3><p>OF SUPPORT</p></main>`, `https://${OLD}/numbers`);
  const s3 = L.oldPageSections(p3.nodes, id);
  ok('A19: a figure’s line between two figures stays with its own figure, not the next', s3.length === 1 && s3[0].type === 'stats' && s3[0].title === 'In numbers' && JSON.stringify(s3[0].items) === JSON.stringify([{ value: '4–6 weeks', label: 'A TYPICAL BUILD' }, { value: '30 days', label: 'OF SUPPORT' }]), JSON.stringify(s3));
  ok('A20: a page title longer than the site keeps is cut at a whole word', L.cutWords('Los Angeles local SEO that puts your business in front of customers already searching.', 80) === 'Los Angeles local SEO that puts your business in front of customers already' && L.readOldPage(`<main><h1>${'Word '.repeat(30)}</h1></main>`, `https://${OLD}/x`).title.length <= 80);
}
{
  const known = new Map([['/cakes', 'cakes'], ['/about', 'about-old-site'], ['/work/willow-cakes', 'willow-cakes']]);
  const here = (h) => L.linkHere(h, OLD, known);
  ok('A21: buttons that went to the old site’s own pages go to the pages here', here(`https://${OLD}/`) === '/' && here(`https://www.${OLD}/home`) === '/' && here(`https://${OLD}/about`) === '/about/' && here(`https://${OLD}/contact#form`) === '/contact/' && here(`https://${OLD}/cakes/`) === '/cakes/' && here(`https://${OLD}/work/willow-cakes`) === '/willow-cakes/');
  ok('A22: …a page not here yet keeps its old address, which forwards once the address moves; other websites, emails and phone numbers stay', here(`https://${OLD}/later?x=1`) === `https://${OLD}/later` && here('https://order.example/x') === 'https://order.example/x' && here('http://insecure.example/x') === null && here('mailto:hi@bakery.example') === 'mailto:hi@bakery.example' && here('tel:+18185550100') === 'tel:+18185550100');
  const pages = [{ slug: 'menu-old-site', title: 'Menu', blocks: [{ type: 'buttons', buttons: [{ label: 'Cakes', url: `https://${OLD}/cakes`, style: 'primary' }, { label: 'Order', url: 'https://order.example/x', style: 'outline' }] }, { type: 'cards', cards: [{ heading: 'Later', link: `https://${OLD}/later` }] }] }, { slug: 'plain', title: 'Plain', blocks: [{ type: 'richtext', body: 'Words.' }] }];
  const r = L.relinkPages(pages, OLD, known);
  ok('A23: pages brought in before point at a page here once it is in; nothing else changes', r.moved === 1 && r.pages[0].blocks[0].buttons[0].url === '/cakes/' && r.pages[0].blocks[0].buttons[1].url === 'https://order.example/x' && r.pages[0].blocks[1].cards[0].link === `https://${OLD}/later` && r.pages[1] === pages[1] && pages[0].blocks[0].buttons[0].url === `https://${OLD}/cakes`);
  const runOn = L.readOldPage('<main><ul><li><strong>One clear offer</strong><span>Three loaves for the price of two.</span></li><li><b>Hi, I’m Sam.</b> I bake.</li><li>Sour<span>dough</span></li></ul></main>', `https://${OLD}/x`);
  ok('A25: a bold lead-in and the words after it keep a space between them, and nothing else gains one', runOn.nodes.map((n) => n.text).join('|') === 'One clear offer Three loaves for the price of two.|Hi, I’m Sam. I bake.|Sourdough', runOn.nodes.map((n) => n.text).join('|'));
  const named = L.readOldPage('<main><p>Read the full case study &rarr; &copy; 2026 &times; 2 &eacute;t&eacute; &unknownthing;</p></main>', `https://${OLD}/x`);
  ok('A26: named characters come in as the characters they name; one not known stays as written', named.nodes[0]?.text === 'Read the full case study → © 2026 × 2 été &unknownthing;', named.nodes[0]?.text);
  ok('A24: the home page is known under the names builders give it', ['/', '/home', '/index.html', '/home/'].every((p) => L.classifyOldAddress(p) === 'home') && L.classifyOldAddress('/homes-we-built') === 'page');
}

// ═══ B. the routes ═══
const SITE = 'bbbb1111-2222-4333-8444-555566667777';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@bakery.example', requestId: 't' };
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', ...x });
const req = (body) => new Request('https://fn.test/functions/v1/presence/import/old-site/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const T = () => db.tables;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)]);
const CAKES = `<html><head><title>Cakes | Willow</title></head><body><main><h1>Cakes for every table</h1><p>Order a week ahead.</p><img data-src="https://images.example-cdn.com/hero.jpg" alt="Loaves on a rack">${btn('/home', 'Back home')}</main></body></html>`;
const PAGES = { '/home': HOME, '/work/willow-cakes': CAKES, '/sourdough': `<html><body><main><h1>Sourdough</h1><p>Three days.</p>${btn('/work/willow-cakes', 'And our cakes')}</main></body></html>` };
const photoGets = [];
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === OLD || u.hostname === 'images.example-cdn.com') {
    if (u.pathname === '/robots.txt') return new Response('', { status: 404 });
    if (u.pathname === '/sitemap.xml') return new Response(`<urlset>${['/home', '/sourdough', '/work/willow-cakes', '/tag/bread/'].map((p) => `<url><loc>https://${OLD}${p}</loc></url>`).join('')}</urlset>`, { status: 200 });
    if (PAGES[u.pathname]) return new Response(PAGES[u.pathname], { status: 200, headers: { 'content-type': 'text/html' } });
    if (/\.(jpg|png)$/.test(u.pathname)) { photoGets.push(u.pathname); return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }); }
    return new Response('not here', { status: 404 });
  }
  if (u.pathname.includes('/upload/sign/') && (init.method || 'GET').toUpperCase() === 'POST') return new Response(JSON.stringify({ url: '/object/upload/sign/x?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) return new Response('{}', { status: 200 });
  return inner(url, init);
};
const seed = (x = {}) => db.reset({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [], page_seo: {}, updated_at: '2026-12-06T10:00:00Z' }],
  presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], ...x,
});
{
  seed();
  const plan = await res(await R.handleImportPlan(req({ from: OLD }), site(), cors));
  const items = plan.body?.data?.items || [];
  ok('B1: the list offers the old home page first, as the home page, and room for 40 pages', plan.status === 200 && items[0]?.path === '/home' && items[0]?.kind === 'home' && plan.body.data.room.pages === PAGES_MAX && PAGES_MAX === 40, JSON.stringify(plan.body));
  const b1 = await res(await R.handleImportBring(req({ from: OLD, urls: [`https://${OLD}/home`, `https://${OLD}/sourdough`] }), site(), owner, cors));
  const st = T().presence_settings[0];
  const home = st.pages.find((p) => p.slug === 'home-old-site');
  ok('B2: the old home page comes in as "Old home page", hidden, its own heading kept as its opening’s', b1.status === 200 && home && home.title === R.OLD_HOME_TITLE && home.hideNav === true && home.blocks[0].type === 'image_text' && home.blocks[0].title === 'Fresh bread, baked before sunrise.', JSON.stringify(home && home.blocks[0]));
  ok('B3: …and its old address forwards to Home, not to the hidden page', T().presence_redirects.some((r) => r.from_path === '/home/' && r.to_path === '/') && !T().presence_redirects.some((r) => r.to_path === '/home-old-site/'), JSON.stringify(T().presence_redirects));
  const homeCards = home.blocks.find((b) => b.type === 'cards');
  ok('B4: its buttons point at the pages brought in with it', homeCards && homeCards.cards[0].link === '/sourdough/' && homeCards.cards[2].link === `https://${OLD}/cakes`, JSON.stringify(homeCards));
  const sour = st.pages.find((p) => p.slug === 'sourdough');
  const before = JSON.stringify(sour.blocks);
  const b2 = await res(await R.handleImportBring(req({ from: OLD, urls: [`https://${OLD}/work/willow-cakes`] }), site(), owner, cors));
  const st2 = T().presence_settings[0];
  const cakes = st2.pages.find((p) => p.slug === 'willow-cakes');
  ok('B5: a page from a folder of the old site comes in, and its old address forwards to it', b2.status === 200 && cakes && T().presence_redirects.some((r) => r.from_path === '/work/willow-cakes/' && r.to_path === '/willow-cakes/'), JSON.stringify(T().presence_redirects));
  ok('B6: a button brought in earlier that pointed at it now points at it here', before.includes(`https://${OLD}/work/willow-cakes`) && JSON.stringify(st2.pages.find((p) => p.slug === 'sourdough').blocks).includes('"/willow-cakes/"'), JSON.stringify(st2.pages.find((p) => p.slug === 'sourdough').blocks));
  ok('B7: its button home goes to Home', JSON.stringify(cakes.blocks).includes('"url":"/"'), JSON.stringify(cakes.blocks));
  const heroes = T().presence_media.filter((m) => m.metadata?.from === 'https://images.example-cdn.com/hero.jpg');
  ok('B8: a photo the old site shows on two pages comes into Files once, and both pages use it', heroes.length === 1 && photoGets.filter((p) => p === '/hero.jpg').length === 1 && cakes.blocks.some((b) => b.image_id === heroes[0].id) && home.blocks.some((b) => b.image_id === heroes[0].id), `${heroes.length} copies, ${photoGets.filter((p) => p === '/hero.jpg').length} fetches`);
  ok('B9: the box hears what came in, the photos new to Files, and that nothing was left out', b2.body?.data?.results?.[0]?.photos_new === 0 && b2.body?.data?.results?.[0]?.left_out === 0 && b1.body?.data?.results?.every((r) => r.state === 'in' && r.left_out === 0), JSON.stringify(b2.body?.data?.results));
  // a site with room for one more page
  seed({ presence_settings: [{ site_id: SITE, pages: Array.from({ length: PAGES_MAX - 1 }, (_, i) => ({ slug: `p${i}`, title: `P${i}`, blocks: [] })), page_seo: {}, updated_at: '2026-12-06T10:00:00Z' }] });
  const last = await res(await R.handleImportBring(req({ from: OLD, urls: [`https://${OLD}/sourdough`, `https://${OLD}/work/willow-cakes`] }), site(), owner, cors));
  ok('B10: a site takes pages up to the 40 it holds, then says it is full', last.body?.data?.results?.[0]?.state === 'in' && last.body?.data?.results?.[1]?.state === 'full' && T().presence_settings[0].pages.length === PAGES_MAX, JSON.stringify(last.body?.data?.results));
}

console.log(`\n════ BRING IN AN OLD WEBSITE, POLISH (item 617): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
