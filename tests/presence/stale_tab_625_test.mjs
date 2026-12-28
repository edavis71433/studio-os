// ── A save from a tab that didn't see the latest pages (builder item 625) ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/stale_tab_625_test.mjs
// Seen on the main-site draft, Dec 6 2026: pages changed outside the editor, by an import or in
// another tab, didn't show in an editor tab already open until it was reloaded. The question the
// item asks: can a save from that tab put the old pages back? A page save carries the whole page
// list, so it would, if it got through. It doesn't: the tab names the draft version it loaded
// (If-Match), an import moves that version like any other change, and the save is refused with
// the version that's there now, so the page can load the latest. Driven on the in-memory
// database with the REAL import and the REAL settings save; the old website is a stand-in
// fetch. Every business here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T18:00:00Z');   // the day it was seen: a removed row comes back for 30 days
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const R = await import('../../supabase/functions/presence/routes/site_import.ts');
const { handleSettings, handleLocation, handleCollection } = await import('../../supabase/functions/presence/routes/content.ts');
const { handlePutIdentity } = await import('../../supabase/functions/presence/routes/identity.ts');
const { handleItemRestore } = await import('../../supabase/functions/presence/routes/deleted_pages.ts');
const { draftHashForSite } = await import('../../supabase/functions/presence/lib/draft_hash.ts');
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

const SITE = '62562562-5625-4625-8625-625625625625';
const OLD = 'old-bakery.example';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@bakery.example', jwt: 'jwt', requestId: 't' };
const site = { id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0' };
const ABOUT = { slug: 'about-us', title: 'About us', blocks: [{ type: 'richtext', title: 'About us', body: 'Bread baked before dawn.' }] };
const PAGES = {
  '/our-bread': '<html><head><title>Our bread | Rise and Crumb</title></head><body><main><h1>Our bread</h1><p>Sourdough, rye and a seeded loaf.</p></main></body></html>',
};
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === OLD) {
    if (u.pathname === '/robots.txt') return new Response('', { status: 404 });
    if (u.pathname === '/sitemap.xml') return new Response(`<urlset>${Object.keys(PAGES).map((p) => `<url><loc>https://${OLD}${p}</loc></url>`).join('')}</urlset>`, { status: 200 });
    if (PAGES[u.pathname]) return new Response(PAGES[u.pathname], { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response('not here', { status: 404 });
  }
  return inner(url, init);
};
const seed = () => db.reset({
  presence_sites: [{ ...site }],
  presence_settings: [{ site_id: SITE, pages: [structuredClone(ABOUT)], page_seo: {}, blocks: [], nav: null, updated_at: '2026-12-06T10:00:00Z' }],
  presence_identity: [{ site_id: SITE, business_name: 'Rise and Crumb', tagline: 'A small bakery', description: '', story: '' }],
  presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [],
  presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], presence_sales_templates: [], presence_content_library: [],
});
const T = () => db.tables;
const pages = () => T().presence_settings[0].pages || [];
const slugs = () => pages().map((p) => p.slug).sort().join(',');
const dbFn = (path, init) => svc(path, init);
// a page save as the editor sends it: the whole page list, naming the version the tab loaded
const save = async (version, list) => {
  const r = await handleSettings(new Request('https://fn.test/functions/v1/presence/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': version }, body: JSON.stringify({ pages: list }) }), dbFn, site, owner, cors);
  return { status: r.status, body: await r.json().catch(() => null), etag: r.headers.get('ETag') };
};
// the tab's own copy of the pages, with the words typed into it since
const typedOver = (list) => list.map((p) => (p.slug === 'about-us' ? { ...p, blocks: [{ ...p.blocks[0], body: 'Typed in the tab that was left open.' }] } : p));

// ═══ A. an import in another tab ═══
{
  seed();
  const loaded = await draftHashForSite(site);              // the tab opens the editor here
  const tabPages = structuredClone(pages());
  const b = await R.handleImportBring(new Request('https://fn.test/functions/v1/presence/import/old-site/bring', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: OLD, urls: [`https://${OLD}/our-bread`] }) }), site, owner, cors);
  ok('A1: the import brings a page in', b.status === 200 && slugs() === 'about-us,our-bread', slugs());
  const now = await draftHashForSite(site);
  ok('A2: the import moves the draft version, as any change does', !!loaded && !!now && now !== loaded);
  const s = await save(loaded, typedOver(tabPages));
  ok('A3: a page save from the tab left open is refused', s.status === 409 && s.body?.error === 'stale_draft', `${s.status} ${JSON.stringify(s.body)}`);
  ok('A4: …so the imported page stays, and About keeps its words', slugs() === 'about-us,our-bread' && pages().find((p) => p.slug === 'about-us').blocks[0].body === 'Bread baked before dawn.', JSON.stringify(pages()));
  ok('A5: the refusal names the version there now, for Load the latest', s.body?.current_hash === now && s.etag === `"${now}"`, `${s.body?.current_hash} ${s.etag}`);
  const after = await save(now, typedOver(structuredClone(pages())));
  ok('A6: once the tab has loaded the latest, the same change saves, imported page and all', after.status === 200 && slugs() === 'about-us,our-bread' && pages().find((p) => p.slug === 'about-us').blocks[0].body === 'Typed in the tab that was left open.', `${after.status} ${slugs()}`);
}

// ═══ B. a save in another tab ═══
{
  seed();
  const loaded = await draftHashForSite(site);              // both tabs open on the same version
  const tabA = structuredClone(pages()), tabB = structuredClone(pages());
  const b = await save(loaded, [...tabB, { slug: 'opening-times', title: 'Opening times', blocks: [{ type: 'richtext', title: 'Opening times', body: 'Early every day.' }] }]);
  ok('B1: the other tab adds a page', b.status === 200 && slugs() === 'about-us,opening-times', slugs());
  const a = await save(loaded, typedOver(tabA));
  ok('B2: the tab that didn\'t see it is refused', a.status === 409 && a.body?.error === 'stale_draft', `${a.status}`);
  ok('B3: …and the other tab\'s page is still there', slugs() === 'about-us,opening-times', slugs());
}

// ═══ C. every save the page counts as checked (presence-core.js, CHECKED_WRITE) ═══
// Builder item 1171: a save that got no answer is taken for this tab's own later only because the server turns such a save down when it
// comes from behind. So each of them is sent from behind here, and must change nothing; then as it is now, and must land.
{
  const checked = new Function('return ' + Deno.readTextFileSync(new URL('../../presence-core.js', import.meta.url)).match(/const CHECKED_WRITE = (\/.+\/);/)[1])();
  const ROW = '62562562-0000-4625-8625-625625625625', LISTS = { offerings: ['Sourdough', 'name', { category: 'Bread' }], testimonials: ['Best rye in town', 'quote', { author: 'A regular' }], faqs: ['Do you bake on Sundays?', 'question', { answer: 'Yes.' }], posts: ['A new oven', 'title', {}] };
  const list = (entity, id) => (r) => handleCollection(r, dbFn, site, owner, entity, id, cors);
  const saves = [
    ['PUT', '/settings', { privacy_url: 'https://bakery.example/privacy' }, (r) => handleSettings(r, dbFn, site, owner, cors)],
    ['PUT', '/identity', { tagline: 'Bread before dawn' }, (r) => handlePutIdentity(r, dbFn, site, owner, cors)],
    ['PUT', '/location', { city: 'Burbank' }, (r) => handleLocation(r, dbFn, site, owner, cors)],
    ...Object.entries(LISTS).flatMap(([entity, [words, field, more]]) => [
      ['POST', '/' + entity, { [field]: words + ', too', ...more }, list(entity, null)],
      ['PUT', `/${entity}/${ROW}`, { [field]: words + ', as it is now' }, list(entity, ROW)],
      ['DELETE', `/${entity}/${ROW}`, undefined, list(entity, ROW)],
      ['POST', `/${entity}/${ROW}/restore`, { is_visible: true }, (r) => handleItemRestore(r, dbFn, site, owner, entity, ROW, cors)],   // Undo after Remove
    ]),
  ];
  const rows = () => { seed(); T().presence_locations.push({ id: ROW, site_id: SITE, city: 'Glendale' });
    for (const [entity, [words, field, more]] of Object.entries(LISTS)) T()['presence_' + entity].push({ id: ROW, site_id: SITE, [field]: words, ...more, deleted_at: null, ...(entity === 'posts' ? { slug: 'a-new-oven', status: 'draft' } : { is_visible: true, sort_order: 0 }) }); };
  const stands = () => JSON.stringify(Object.entries(T()).filter(([name]) => name !== 'presence_change_events'));
  const go = async (method, route, body, handler, version) => { const r = await handler(new Request('https://fn.test/functions/v1/presence' + route, { method, headers: { 'Content-Type': 'application/json', 'If-Match': version }, ...(body ? { body: JSON.stringify(body) } : {}) })); return { status: r.status, body: await r.json().catch(() => null) }; };
  for (const [method, route, body, handler] of saves) {
    rows(); if (route.endsWith('/restore')) T()['presence_' + route.split('/')[1]][0].deleted_at = '2026-12-06T17:59:00Z';
    const loaded = await draftHashForSite(site); T().presence_identity[0].story = 'Written in the other tab.';
    const before = stands(), behind = await go(method, route, body, handler, loaded);
    ok(`C: ${method} ${route.replace(ROW, '1')} counts as checked, and from behind it is refused and changes nothing`, checked.test(route) && behind.status === 409 && behind.body?.error === 'stale_draft' && stands() === before, `${behind.status} ${JSON.stringify(behind.body)}`);
    const now = await go(method, route, body, handler, await draftHashForSite(site));
    ok('  …and it lands with the version there now', now.status < 300 && stands() !== before, `${now.status} ${JSON.stringify(now.body)}`);
  }
}

console.log(`\n════ A SAVE FROM A TAB LEFT OPEN (item 625): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
