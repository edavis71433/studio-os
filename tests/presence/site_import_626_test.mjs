// ── Bringing in an old website: www and the bare name are one site (builder item 626) ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_import_626_test.mjs
// Seen on the live app, Dec 6 2026: a test site had three pages brought in from the old site's
// www name on Nov 30. Read again from the name without www, the list offered all three as new,
// so a press would have brought each in a second time, and the list of what came in would have
// started again. Both directions are driven here on the in-memory database, with the old website
// and its photos played by a stand-in fetch that answers on both names. Every business here is
// made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const L = await import('../../supabase/functions/presence/lib/site_import.ts');
const R = await import('../../supabase/functions/presence/routes/site_import.ts');
const { sameSiteName } = await import('../../supabase/functions/presence/lib/old_addresses.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

// ═══ A. the rule ═══
const BARE = 'old-florist.example', WWW = 'www.old-florist.example', OTHER = 'other-florist.example';
ok('A1: www and the bare name are one old site, either way round', sameSiteName(WWW, BARE) && sameSiteName(BARE, WWW) && sameSiteName('WWW.Old-Florist.example.', BARE));
ok('A2: …but a different site, or a part of the site on its own name, is not', !sameSiteName(OTHER, BARE) && !sameSiteName(`shop.${BARE}`, BARE) && !sameSiteName('', '') && !sameSiteName(undefined, BARE));
ok('A3: one photo read from either name has one key', L.photoKey(`https://${WWW}/img/shop.jpg?w=1200`) === L.photoKey(`https://${BARE}/img/shop.jpg?w=1200`) && L.photoKey(`https://${BARE}/img/shop.jpg`) === `https://${BARE}/img/shop.jpg`);
ok('A4: …while other photos keep theirs: another name, another path, a photo service, words that aren’t an address',
  L.photoKey(`https://${OTHER}/img/shop.jpg`) !== L.photoKey(`https://${BARE}/img/shop.jpg`) && L.photoKey(`https://${BARE}/img/door.jpg`) !== L.photoKey(`https://${BARE}/img/shop.jpg`)
  && L.photoKey('https://images.example-cdn.com/a/shop.jpg') === 'https://images.example-cdn.com/a/shop.jpg' && L.photoKey('not an address') === 'not an address');

// ═══ B. the routes, both ways round ═══
const SITE = 'cccc1111-2222-4333-8444-555566667777';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@florist.example', requestId: 't' };
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'ready', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', ...x });
const req = (body) => new Request('https://fn.test/functions/v1/presence/import/old-site/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const T = () => db.tables;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)]);
const btn = (href, words) => `<div class="sqs-block-button-container"><a href="${href}" class="sqs-block-button-element">${words}</a></div>`;
const shop = '<img src="/img/shop.jpg" alt="The shop front on a spring morning">';
// the buttons name the old site one way or the other, as old sites do
const PAGES = {
  '/our-story': `<html><head><title>Our story | Fern and Fig Flowers</title></head><body><main><h1>Our story</h1><p>Flowers arranged by hand since 2009.</p>${shop}${btn(`https://${BARE}/weddings`, 'Wedding flowers')}</main></body></html>`,
  '/weddings': `<html><head><title>Weddings | Fern and Fig Flowers</title></head><body><main><h1>Wedding flowers</h1><p>Bouquets, arches and tables.</p>${btn(`https://${WWW}/our-story`, 'Meet the florists')}</main></body></html>`,
  '/work/spring-wedding': `<html><head><title>A spring wedding | Fern and Fig Flowers</title></head><body><main><h1>A spring wedding</h1><p>Peonies and sweet peas for ninety guests.</p>${shop}</main></body></html>`,
  '/visit-us': `<html><head><title>Visit us | Fern and Fig Flowers</title></head><body><main><h1>Visit us</h1><p>Open every day but Monday.</p>${shop}</main></body></html>`,
};
const photoGets = [];
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if ([BARE, WWW, OTHER].includes(u.hostname)) {
    if (u.pathname === '/robots.txt') return new Response('', { status: 404 });
    // each name lists its pages under its own name, as a site does
    if (u.pathname === '/sitemap.xml') return new Response(`<urlset>${Object.keys(PAGES).map((p) => `<url><loc>https://${u.hostname}${p}</loc></url>`).join('')}</urlset>`, { status: 200 });
    if (PAGES[u.pathname]) return new Response(PAGES[u.pathname], { status: 200, headers: { 'content-type': 'text/html' } });
    if (/\.(jpg|png)$/.test(u.pathname)) { photoGets.push(u.hostname + u.pathname); return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }); }
    return new Response('not here', { status: 404 });
  }
  if (u.pathname.includes('/upload/sign/') && (init.method || 'GET').toUpperCase() === 'POST') return new Response(JSON.stringify({ url: '/object/upload/sign/x?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) return new Response('{}', { status: 200 });
  return inner(url, init);
};
const seed = () => db.reset({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [], page_seo: {}, updated_at: '2026-12-06T10:00:00Z' }],
  presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], presence_sales_templates: [],
});
const plan = async (name) => res(await R.handleImportPlan(req({ from: name }), site(), cors));
const bring = async (name, paths) => res(await R.handleImportBring(req({ from: name, urls: paths.map((p) => `https://${name}${p}`) }), site(), owner, cors));
const kept = () => { const row = (T().presence_sales_templates || []).find((r) => r.name === RESERVED_NAMES.siteImport && !r.deleted_at); try { return row ? JSON.parse(row.body) : null; } catch { return null; } };
const pages = () => T().presence_settings[0].pages || [];
const states = (r) => (r.body?.data?.results || []).map((x) => `${x.path} ${x.state}`).join(', ');

for (const [first, then, way] of [[WWW, BARE, 'www first'], [BARE, WWW, 'without www first']]) {
  seed(); photoGets.length = 0;
  const b1 = await bring(first, ['/our-story', '/work/spring-wedding']);
  ok(`B1 (${way}): two pages come in from ${first}, the folder page with its forward`, b1.status === 200 && states(b1) === '/our-story in, /work/spring-wedding in'
    && T().presence_redirects.some((r) => r.from_path === '/work/spring-wedding/' && r.to_path === '/spring-wedding/'), states(b1));
  const redirectsBefore = T().presence_redirects.length;

  // the list, read from the other name, knows what came in
  const p = await plan(then);
  const done = Object.fromEntries((p.body?.data?.items || []).map((i) => [i.path, i.done]));
  ok(`B2 (${way}): read from ${then}, the two pages are "Already in" and the other two are not`, p.status === 200 && done['/our-story'] === true && done['/work/spring-wedding'] === true && done['/weddings'] === false && done['/visit-us'] === false, JSON.stringify(done));

  // a press from the other name brings nothing in twice, and what is new comes in
  const b2 = await bring(then, ['/our-story', '/weddings', '/visit-us']);
  ok(`B3 (${way}): a page already in answers "already", and the new ones come in`, b2.status === 200 && states(b2) === '/our-story already, /weddings in, /visit-us in', states(b2));
  // the list of what came in is kept, not started again: the folder page this press didn't name is still on it
  const mid = kept();
  ok(`B4 (${way}): a press from ${then} keeps the list made from ${first}`, mid && mid.host === then && !!(mid.done || {})['/work/spring-wedding'] && !!(mid.done || {})['/our-story'], JSON.stringify(mid));
  const b3 = await bring(then, ['/work/spring-wedding']);
  const slugs = pages().map((x) => x.slug).sort();
  ok(`B5 (${way}): no page comes in twice`, b3.body?.data?.results?.[0]?.state === 'already' && JSON.stringify(slugs) === JSON.stringify(['our-story', 'spring-wedding', 'visit-us', 'weddings']), JSON.stringify(slugs));
  ok(`B6 (${way}): the old address keeps its one forward, still to the first page`, T().presence_redirects.length === redirectsBefore
    && T().presence_redirects.filter((r) => r.from_path === '/work/spring-wedding/').length === 1 && T().presence_redirects.find((r) => r.from_path === '/work/spring-wedding/').to_path === '/spring-wedding/', JSON.stringify(T().presence_redirects));
  const st = kept();
  ok(`B7 (${way}): the list of what came in holds all four, under ${then}`, st && st.host === then && JSON.stringify(Object.keys(st.done || {}).sort()) === JSON.stringify(['/our-story', '/visit-us', '/weddings', '/work/spring-wedding'])
    && st.done['/our-story'].slug === 'our-story' && st.done['/work/spring-wedding'].slug === 'spring-wedding', JSON.stringify(st));

  // buttons naming the old site either way point at the pages here
  const story = JSON.stringify(pages().find((x) => x.slug === 'our-story')?.blocks || []);
  const weddings = JSON.stringify(pages().find((x) => x.slug === 'weddings')?.blocks || []);
  ok(`B8 (${way}): a button to a page brought in before, under the other name, points at it here`, weddings.includes('"/our-story/"') && !weddings.includes('old-florist.example'), weddings);
  ok(`B9 (${way}): …and a button brought in earlier now points at the page that just came in`, story.includes('"/weddings/"') && !story.includes('old-florist.example'), story);

  // one photo, whichever name it was read from
  const imported = T().presence_media.filter((m) => m.collection === 'import');
  const shopId = imported[0]?.id;
  const usesShop = (slug) => (pages().find((x) => x.slug === slug)?.blocks || []).some((b) => b.image_id === shopId);
  ok(`B10 (${way}): the shop photo, shown on three pages read from both names, comes into Files once`, imported.length === 1 && photoGets.length === 1 && ['our-story', 'spring-wedding', 'visit-us'].every(usesShop), `${imported.length} in Files, fetched ${photoGets.length}: ${photoGets.join(', ')}`);
  ok(`B11 (${way}): the box hears the photo was already in Files`, b2.body?.data?.results?.find((r) => r.path === '/visit-us')?.photos_new === 0, JSON.stringify(b2.body?.data?.results));
}

// a different old website still has its own list
{
  const p = await plan(OTHER);
  ok('B12: a different old website starts its own list: nothing is "Already in"', p.status === 200 && (p.body?.data?.items || []).length === 4 && (p.body.data.items || []).every((i) => i.done === false), JSON.stringify(p.body?.data?.items));
}

console.log(`\n════ BRING IN AN OLD WEBSITE, WWW OR NOT (item 626): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
