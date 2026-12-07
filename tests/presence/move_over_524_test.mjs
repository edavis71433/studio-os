// ── Moving a website here: its old addresses on launch day (builder items 522 and 524) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/move_over_524_test.mjs
// Nov 29 2026 whole-product check, going-live gap 4. The old site's page list was read live
// and never kept, so after the switch it couldn't be read; nothing asked each old address
// whether it lands on a real page; nothing listed the addresses visitors tried that weren't
// there; an address with a "?" couldn't be forwarded; every old blog post needed its own line.
// Part A holds the pure rules (lib/old_addresses.ts and the forwards' own, lib/redirect_import.ts),
// part B the publish check, part C drives the real routes on the in-memory PostgREST with the
// old website and the live site played by a stand-in fetch, part D the wiring and the words.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-11-30T15:00:00Z');   // the routes count "last week" from now

const db = installFakePostgrest({ unique: { presence_old_pages: [['site_id', 'path']], presence_old_sites: [['site_id']], presence_redirects: [['site_id', 'from_path']] } });
const { fixture } = await import('./full_fixture.mjs');   // after the stand-in database: it loads the presence code
const L = await import('../../supabase/functions/presence/lib/old_addresses.ts');
const R = await import('../../supabase/functions/presence/lib/redirect_import.ts');
const { validateSnapshot } = await import('../../supabase/functions/presence/lib/manifest_validate.ts');
const { trackerScript } = await import('../../supabase/functions/presence/lib/visits.ts');
const { injectAnalytics, renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { handleCollect } = await import('../../supabase/functions/presence/routes/collect.ts');
const O = await import('../../supabase/functions/presence/routes/old_addresses.ts');
const { handleRedirectCreate } = await import('../../supabase/functions/presence/routes/search.ts');

const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));
let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

// ═══ A. the rules ═══
{
  // keeping an old address
  ok('A1: an old address is kept as the old site wrote it: capital letters, its ? part, no fragment', L.keptAddress('https://old.example/About-Us') === '/About-Us' && L.keptAddress('/index.php?page_id=12#top') === '/index.php?page_id=12' && L.keptAddress('blog/first-post') === '/blog/first-post');
  ok('A2: the old home page and things that aren’t addresses are never kept', L.keptAddress('https://old.example/') === null && L.keptAddress('/') === null && L.keptAddress('mailto:x@y.example') === null && L.keptAddress('/a b') === null && L.keptAddress('') === null);

  // what an old address does on the new site, on paper
  const own = new Set(['/', '/about/', '/menu/', '/contact/', '/updates/', '/updates/fresh-bread/']);
  const fw = [{ from_path: '/about-us/', to_path: '/about/' }, { from_path: '/?p', to_path: '/updates/' }, { from_path: '/blog/*', to_path: '/updates/*' }, { from_path: '/gallery/', to_path: 'https://photos.example/' }];
  const st = (a) => L.paperState(a, own, fw).state;
  ok('A3: a page here, a forward, or nowhere', st('/about') === 'page' && st('/about-us') === 'forward' && st('/careers') === 'none');
  ok('A4: capital letters count, as the host counts them: /About is not the page /about/', st('/About') === 'none');
  ok('A5: a ? address is caught by its ? forward, else answers as its path would', st('/?p=12') === 'forward' && L.paperState('/?p=12', own, fw).to === '/updates/' && st('/menu?utm_source=x') === 'page' && st('/careers?x=1') === 'none');
  ok('A6: a folder rule catches what’s under its folder, not the folder itself', st('/blog/old-post') === 'forward' && st('/blog') === 'none');
  ok('A7: a forward to another website counts as a forward', st('/gallery') === 'forward');

  // the live check's verdict, from the answers it got
  const H = ['presence-abc.netlify.app', 'bakery.example', 'www.bakery.example'];
  const v = (hops) => L.checkVerdict(hops, H);
  ok('A8: a page that answers at once is a page', JSON.stringify(v([{ url: 'https://bakery.example/about/', status: 200, location: null }])) === JSON.stringify({ state: 'page', lands_at: '/about/' }));
  ok('A9: an answer after a forward lands where it stopped', JSON.stringify(v([{ url: 'https://bakery.example/about-us', status: 301, location: '/about/' }, { url: 'https://bakery.example/about/', status: 200, location: null }])) === JSON.stringify({ state: 'forwards', lands_at: '/about/' }));
  ok('A10: a forward to another website lands there, and that site is never fetched', JSON.stringify(v([{ url: 'https://bakery.example/gallery', status: 301, location: 'https://photos.example/' }])) === JSON.stringify({ state: 'forwards', lands_at: 'https://photos.example/' }));
  ok('A11: not found is a miss, even after a forward; a server error or no answer is said as such', v([{ url: 'https://bakery.example/careers', status: 404, location: null }]).state === 'missing' && v([{ url: 'https://bakery.example/x', status: 301, location: '/y/' }, { url: 'https://bakery.example/y/', status: 404, location: null }]).lands_at === '/y/' && v([{ url: 'https://bakery.example/x', status: 500, location: null }]).state === 'error' && v([]).state === 'error');

  // the addresses people tried
  ok('A12: robots’ guesses are not old pages; an old file or index.php is', ['/wp-login.php', '/.env', '/wp-admin/', '/xmlrpc.php', '/shell.php', '/.git/config', '/backup.sql'].every((p) => L.isProbe(p)) && !['/index.php', '/menu.pdf', '/our-team', '/wp-content/uploads/2019/05/menu.pdf'].some((p) => L.isProbe(p)));
  const visits = [
    { path: '/careers', visitor_hash: 'a', ts: '2026-11-25T10:00:00Z' }, { path: '/careers', visitor_hash: 'b', ts: '2026-11-26T10:00:00Z' }, { path: '/careers', visitor_hash: 'a', ts: '2026-11-27T10:00:00Z' },
    { path: '/old-specials', visitor_hash: 'c', ts: '2026-11-28T10:00:00Z' },
    { path: '/about-us', visitor_hash: 'd', ts: '2026-11-28T11:00:00Z' },   // forwarded since: left out
    { path: '/wp-login.php', visitor_hash: 'e', ts: '2026-11-28T12:00:00Z' },   // a robot's guess: left out
  ];
  const m = L.missedAddresses(visits, own, fw);
  ok('A13: one line an address, the most people first, with tries and people', m.length === 2 && m[0].path === '/careers' && m[0].people === 2 && m[0].tries === 3 && m[0].last_at === '2026-11-27T10:00:00Z' && m[1].path === '/old-specials', JSON.stringify(m));
  ok('A14: an address forwarded since, and a robot’s guess, are left out', !m.some((x) => x.path === '/about-us' || x.path === '/wp-login.php'));

  // what the old home page carries
  const f = L.oldHomeFacts('<head><meta name="google-site-verification" content="abc123XYZ_-"><meta name="msvalidate.01" content="0A1B2C3D4E"><meta name="google-site-verification" content="abc123XYZ_-"><script async src="https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF"></script><script>(function(w,d,s,l,i){})(window,document,"script","dataLayer","GTM-K9X7Z2");</script><meta name="description" content="Fresh bread"></head>');
  ok('A15: Google’s and Bing’s proof codes, once each, and the analytics tags', JSON.stringify(f.google) === '["abc123XYZ_-"]' && JSON.stringify(f.bing) === '["0A1B2C3D4E"]' && f.tags.includes('G-AB12CD34EF') && f.tags.includes('GTM-K9X7Z2') && f.tags.length === 2, JSON.stringify(f));
  ok('A16: a home page with none says none', JSON.stringify(L.oldHomeFacts('<p>hi</p>')) === JSON.stringify({ google: [], bing: [], tags: [] }));

  // many old blog posts become one folder rule
  const lines = [...Array.from({ length: 6 }, (_, i) => ({ from: `/blog/post-${i}/`, to: '/updates/', sure: false })), { from: '/about-us/', to: '/about/', sure: true }, ...Array.from({ length: 3 }, (_, i) => ({ from: `/news/n${i}/`, to: '/updates/', sure: false }))];
  const folded = L.foldFolders(lines, own);
  ok('A17: six old posts under /blog/ that all go to Updates become one folder rule, looked at before it comes in', folded.some((l) => l.from === '/blog/*' && l.to === '/updates/' && l.folds === 6 && l.sure === false) && !folded.some((l) => /^\/blog\/post-/.test(l.from)));
  ok('A18: a short folder stays line by line, and other lines are kept in place', folded.filter((l) => /^\/news\//.test(l.from)).length === 3 && folded.some((l) => l.from === '/about-us/'));
  ok('A19: a folder that holds a page here is never folded', L.foldFolders(Array.from({ length: 6 }, (_, i) => ({ from: `/menu/item-${i}/`, to: '/menu/', sure: false })), own).length === 6);
  ok('A20: a folder whose addresses go to different places stays line by line', L.foldFolders(Array.from({ length: 6 }, (_, i) => ({ from: `/shop/p${i}/`, to: i % 2 ? '/menu/' : '/', sure: false })), own).length === 6);

  // the steps of a move
  const base = { host: 'bakery.example', kept: 0, keptAt: null, paperNone: 0, published: false, domain: null, switched: false, checkedAt: null, checkMissing: 0, checkedAfterSwitch: false, missedWeek: 0 };
  const steps = (x) => L.moveSteps({ ...base, ...x });
  const s0 = steps({});
  ok('A21: six steps in the order they happen', s0.steps.map((s) => s.key).join() === 'list,forwards,publish,switch,check,tried' && s0.total === 6 && s0.done === 0);
  ok('A22: first, keep the page list while the old domain still shows the old site', s0.steps[0].state === 'todo' && /while bakery\.example still shows the old site/.test(s0.steps[0].words));
  const s1 = steps({ kept: 42, keptAt: '2026-11-30T10:00:00Z', paperNone: 4 });
  ok('A23: kept, and four old addresses have nowhere to go yet', s1.steps[0].state === 'done' && /42 page addresses kept on Nov 30/.test(s1.steps[0].words) && s1.steps[1].state === 'todo' && /^4 old addresses have nowhere to go yet/.test(s1.steps[1].words));
  const s2 = steps({ kept: 42, published: true, domain: 'bakery.example', switched: true, checkedAt: '2026-12-01T10:00:00Z', checkedAfterSwitch: true, missedWeek: 0 });
  ok('A24: switched, checked after the switch, nobody missed: every step done', s2.done === 6, JSON.stringify(s2.steps.map((s) => s.state)));
  const s3 = steps({ kept: 42, published: true, checkedAt: '2026-11-30T12:00:00Z' });
  ok('A25: a check before the switch asks for another on the day', s3.steps[4].state === 'todo' && /Check again on the day of the switch/.test(s3.steps[4].words));
  const s4 = steps({ published: true, domain: 'bakery.example', switched: true, missedWeek: 3 });
  ok('A26: after the switch with no list kept, paste the old addresses instead; and the tried ones show', /can’t be read any more/.test(s4.steps[0].words) && s4.steps[5].state === 'todo' && /^3 addresses people tried last week aren’t here/.test(s4.steps[5].words));
  ok('A27: a site on another domain than the old one hasn’t switched', /answers on new\.example, not bakery\.example/.test(steps({ published: true, domain: 'new.example' }).steps[3].words));
  ok('A28: the same site name with or without www.', L.sameSiteName('www.bakery.example', 'bakery.example') && L.sameSiteName('Bakery.example', 'https://bakery.example/') && !L.sameSiteName('bakery.example', 'shop.bakery.example') && !L.sameSiteName('', ''));
  ok('A29: the steps’ words have no long dashes or brackets', [s0, s1, s2, s3, s4].every((x) => x.steps.every((s) => !/[—()]/.test(s.title + s.words))));
}

// ═══ A, the forwards' own rules ═══
{
  ok('A30: a forward’s parts: its path, the names after ?, its folder', JSON.stringify(R.forwardShape('/page/?id&tag')) === JSON.stringify({ path: '/page/', names: ['id', 'tag'], folder: null }) && R.forwardShape('/blog/*').folder === '/blog/' && R.forwardShape('/about/').folder === null);
  ok('A31: a folder holds what’s under it, not itself', R.folderHolds('/blog/', '/blog/a/') && R.folderHolds('/blog/', '/blog/a?x=1') && !R.folderHolds('/blog/', '/blog/') && !R.folderHolds('/blog/', '/blogs/a/'));
  ok('A32: the host’s own lines: plain as before, ? names, a folder to one page or to the same name', R.forwardLine('/about-us/', '/about/') === '/about-us/  /about/  301!' && R.forwardLine('/index.php?page_id&lang', '/about/') === '/index.php  page_id=:q1 lang=:q2  /about/  301!' && R.forwardLine('/blog/*', '/updates/') === '/blog/*  /updates/  301!' && R.forwardLine('/blog/*', '/updates/*') === '/blog/*  /updates/:splat  301!');
  const order = R.orderForwards([{ from_path: '/blog/*' }, { from_path: '/b/' }, { from_path: '/blog/2019/*' }, { from_path: '/?p' }, { from_path: '/a/' }]).map((r) => r.from_path);
  ok('A33: the host reads ? forwards first, then plain ones in their order, then folders, the deepest first', order.join(' ') === '/?p /b/ /a/ /blog/2019/* /blog/*', order.join(' '));
  ok('A34: a list of plain forwards keeps its order exactly (the published file is the same as before)', R.orderForwards([{ from_path: '/z/' }, { from_path: '/a/' }]).map((r) => r.from_path).join() === '/z/,/a/');
  const own = ['/', '/about/', '/menu/', '/contact/', '/updates/'];
  const plan = (text, existing = []) => R.planImport({ ...R.parseRedirectList(text), existing, ownPages: own });
  const row = (p, line) => p.rows.find((r) => r.line === line);
  const p1 = plan(['/blog/* /updates/*', '/news/* /updates/', '/menu/* /about/', '/updates/* /about/', '/old/* /old/new/', '/x/ /blog/a/', '/?p /', '/?p=3 /about/', '/gifts/ /shop/*'].join('\n'));
  ok('A35: folder rules come in, to the same name or to one page', row(p1, 1).verdict === 'add' && row(p1, 1).to === '/updates/*' && row(p1, 2).verdict === 'add');
  ok('A36: a folder rule over a page or folder of this site is refused, saying which', row(p1, 3).verdict === 'skip' && /\/menu\//.test(row(p1, 3).reason) && row(p1, 4).verdict === 'skip' && /\/updates\//.test(row(p1, 4).reason));
  ok('A37: a folder rule landing inside its own folder is refused as a circle', row(p1, 5).verdict === 'skip' && /circle/.test(row(p1, 5).reason));
  ok('A38: a forward landing under a folder rule would be forwarded again: refused, saying so', row(p1, 6).verdict === 'skip' && /folder rule \/blog\/\*/.test(row(p1, 6).reason), JSON.stringify(row(p1, 6)));
  ok('A39: a ? forward back to its own page is refused; the first ?p line wins over a second', row(p1, 7).verdict === 'skip' && /same address/.test(row(p1, 7).reason) && row(p1, 8).verdict === 'add' && row(p1, 8).from === '/?p');
  ok('A40: only a folder rule may send to the same name in another folder', row(p1, 9).verdict === 'skip' && /folder rule/.test(row(p1, 9).reason));
  const p2 = plan('/blog/* /updates/', [{ id: 'e1', from_path: '/old/', to_path: '/blog/x/' }]);
  ok('A41: a folder rule over where an old forward already lands is refused, so nothing forwards twice', row(p2, 1).verdict === 'skip' && /1 forward already sends visitors into \/blog\//.test(row(p2, 1).reason));
  const p3 = plan('/About-Us /about/\n/about /contact/');
  ok('A42: /About-Us forwards to /about/ (capital letters are another address); /about is the page itself', row(p3, 1).verdict === 'add' && row(p3, 1).from === '/About-Us/' && row(p3, 2).verdict === 'skip');
}

// ═══ B. the publish check ═══
{
  const manifest = JSON.parse(read('supabase/functions/presence/templates/harbor/1.0.0/manifest.json'));
  const snap = (redirects) => ({ content: { identity: { business_name: 'Willow Bakery' }, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], settings: {}, redirects }, content_contract_version: manifest.content_contract_version, template_slug: 'harbor', template_version: '1.0.0', created_at: '2026-11-30T00:00:00Z' });
  const blk = (redirects) => validateSnapshot(snap(redirects), manifest).blockers.filter((b) => b.field === 'redirects').map((b) => b.message);
  ok('B1: ? forwards and folder rules publish', blk([{ from_path: '/?p', to_path: '/updates/' }, { from_path: '/index.php?page_id&lang', to_path: '/about/' }, { from_path: '/blog/*', to_path: '/updates/*' }, { from_path: '/news/*', to_path: '/updates/' }]).length === 0, JSON.stringify(blk([{ from_path: '/?p', to_path: '/updates/' }])));
  ok('B2: a ? part that isn’t plain names, or a * anywhere but a folder’s end, does not', blk([{ from_path: '/x?a=1', to_path: '/' }]).length === 1 && blk([{ from_path: '/x*', to_path: '/' }]).length === 1 && blk([{ from_path: '/x/', to_path: '/y/*' }]).length === 1);
  ok('B3: a ? forward back to its own page, and a forward into a folder rule, do not', blk([{ from_path: '/menu/?id', to_path: '/menu/' }]).length === 1 && /lands inside the folder rule “\/blog\/\*”/.test(blk([{ from_path: '/blog/*', to_path: '/updates/' }, { from_path: '/x/', to_path: '/blog/y/' }]).join(' ')) && blk([{ from_path: '/blog/*', to_path: '/blog/new/' }]).length === 1);
  ok('B4: plain forwards are judged as before', blk([{ from_path: '/a/', to_path: '/b/' }, { from_path: '/b/', to_path: '/c/' }]).some((m) => /chains into another redirect/.test(m)) && blk([{ from_path: '/a/', to_path: '/a/' }]).some((m) => /points at itself/.test(m)));
}

// ═══ C. the routes, on the in-memory database ═══
const SITE = 'aaaa1111-2222-4333-8444-555566667777', NF = 'nf-site-1';
const builtIn = `presence-${SITE.replace(/-/g, '').slice(0, 12)}.netlify.app`;
const OLD = 'old-bakery.example';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@bakery.example', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
// the old website and the live site, played by a stand-in fetch
const seen = [];
let GONE = false;   // before migration 0327: the two tables answer as PostgREST does for a table it doesn't know, and a missed visit is refused
const collected = [];
const inner = globalThis.fetch;
const LIVE = { '/about-us': [301, '/about/'], '/about/': [200], '/careers': [404], '/blog/fresh-bread': [301, '/updates/fresh-bread/'], '/updates/fresh-bread/': [200], '/gallery': [301, 'https://photos.example/'] };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (GONE && /^\/rest\/v1\/presence_old_(pages|sites)/.test(u.pathname)) return new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table in the schema cache' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/rest/v1/presence_visits' && (init.method || 'GET').toUpperCase() === 'POST') {
    const row = JSON.parse(String(init.body || '{}')); collected.push(row);
    if (GONE && row.kind === 'missing') return new Response(JSON.stringify({ code: '23514', message: 'new row for relation "presence_visits" violates check constraint "presence_visits_kind_check"' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    return new Response(null, { status: 201 });
  }
  if (u.hostname === OLD) {
    seen.push('old ' + u.pathname);
    if (u.pathname === '/robots.txt') return new Response(`User-agent: *\nSitemap: https://${OLD}/pages.xml\n`, { status: 200 });
    if (u.pathname === '/pages.xml') return new Response(`<?xml version="1.0"?><urlset><url><loc>https://${OLD}/</loc></url><url><loc>https://${OLD}/about-us</loc></url><url><loc>https://${OLD}/careers</loc></url><url><loc>https://${OLD}/blog/fresh-bread</loc></url><url><loc>https://${OLD}/gallery</loc></url><url><loc>https://${OLD}/?p=12</loc></url></urlset>`, { status: 200 });
    if (u.pathname === '/') return new Response('<html><head><meta name="google-site-verification" content="old-proof-1"><script src="https://www.googletagmanager.com/gtag/js?id=G-OLD1234567"></script><link href="https://static1.squarespace.com/x.css"></head></html>', { status: 200 });
    return new Response('not found', { status: 404 });
  }
  if (u.hostname === builtIn) {
    seen.push('live ' + u.pathname + u.search);
    const a = LIVE[u.pathname + u.search] || LIVE[u.pathname] || [404];
    return new Response(a[0] === 200 ? '<html>page</html>' : 'x', { status: a[0], headers: a[1] ? { location: a[1] } : {} });
  }
  if (u.hostname === 'photos.example') { seen.push('outside ' + u.href); return new Response('x', { status: 200 }); }
  return inner(url, init);
};
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'live', netlify_site_id: NF, custom_domain: null, last_published_at: null, ...x });
const T = () => db.tables;
const base = () => ({
  presence_sites: [site()], presence_settings: [{ site_id: SITE, pages: [], nav: [], industry_key: 'bakery' }],
  presence_posts: [{ id: 'p1', site_id: SITE, slug: 'fresh-bread', status: 'published', deleted_at: null }], presence_faqs: [],
  presence_redirects: [], presence_old_pages: [], presence_old_sites: [], presence_visits: [], presence_change_events: [],
  presence_monitor_connections: [{ site_id: SITE, url: `https://${OLD}/`, domain: OLD, status: 'pending' }],
});
{
  db.reset(base());
  const mv0 = await res(await O.handleMove(site(), cors));
  ok('C1: a site with an old address on file is moving, and its first step is the page list', mv0.status === 200 && mv0.body?.data?.moving === true && mv0.body?.data?.host === OLD && mv0.body?.data?.steps?.[0]?.key === 'list' && mv0.body?.data?.steps?.[0]?.state === 'todo', JSON.stringify(mv0.body));
  const kept = await res(await O.handleOldPagesRead(req('POST', '/redirects/old', {}), site(), owner, cors));
  ok('C2: reading the old site keeps its page list, the home page left out, the ? address kept whole', kept.status === 200 && kept.body?.data?.kept === 5 && T().presence_old_pages.map((r) => r.path).sort().join() === ['/about-us', '/careers', '/blog/fresh-bread', '/gallery', '/?p=12'].sort().join(), JSON.stringify(kept.body));
  ok('C3: the old address on file is read when none is typed, and its home page’s codes are kept', T().presence_old_sites[0]?.host === OLD && JSON.stringify(T().presence_old_sites[0]?.facts?.google) === '["old-proof-1"]' && T().presence_old_sites[0]?.facts?.tags?.includes('G-OLD1234567') && T().presence_old_sites[0]?.facts?.platform === 'squarespace');
  ok('C4: it answers with the suggestions, as Read its pages did', Array.isArray(kept.body?.data?.lines) && kept.body.data.lines.some((l) => l.from === '/about-us/' && l.to === '/about/') && kept.body.data.lines.some((l) => l.from === '/?p'));
  const again = await res(await O.handleOldPagesRead(req('POST', '/redirects/old', {}), site(), owner, cors));
  ok('C5: read again, nothing is kept twice', again.status === 200 && again.body?.data?.kept_now === 0 && T().presence_old_pages.length === 5);
  const own = await res(await O.handleOldPagesRead(req('POST', '/redirects/old', { from: builtIn }), site(), owner, cors));
  ok('C6: this site’s own address is never read as the old one', own.status === 422 && own.body?.error === 'same_site');
  const list = await res(await O.handleOldPagesList(site(), cors));
  const byPath = Object.fromEntries((list.body?.data?.pages || []).map((p) => [p.path, p]));
  ok('C7: the kept list says where each goes now: /?p=12 answers as the home page, the rest nowhere yet', list.status === 200 && list.body?.data?.total === 5 && byPath['/?p=12']?.now === 'page' && byPath['/blog/fresh-bread']?.now === 'none' && byPath['/careers']?.now === 'none' && list.body?.data?.counts?.none === 4, JSON.stringify(list.body?.data?.counts));
  // forwards made the usual way, a folder rule and a ? forward among them
  const add = (from_path, to_path) => handleRedirectCreate(req('POST', '/redirects', { from_path, to_path }), site(), owner, cors).then(res);
  const a1 = await add('/about-us', '/about/'), a2 = await add('/blog/*', '/updates/*'), a3 = await add('/?p=12', '/updates/fresh-bread/'), a4 = await add('/gallery', 'https://photos.example/');
  ok('C8: Forward it takes a plain address, a folder rule and a ? address', [a1, a2, a3, a4].every((r) => r.status === 200) && T().presence_redirects.map((r) => r.from_path).sort().join() === ['/about-us/', '/blog/*', '/?p', '/gallery/'].sort().join(), JSON.stringify([a1, a2, a3, a4].map((r) => r.body)));
  const a5 = await add('/menu/*', '/about/');
  ok('C9: …and refuses a folder rule over one of the site’s pages, saying why', a5.status === 422 && /\/menu\//.test(a5.body?.message || ''), JSON.stringify(a5.body));
  const a6 = await add('/about-us', '/contact/');
  ok('C10: …and an old address already forwarded, saying so', a6.status === 409 && a6.body?.error === 'exists');
  const list2 = await res(await O.handleOldPagesList(site(), cors));
  ok('C11: on paper, only /careers has nowhere to go now', list2.body?.data?.counts?.none === 1 && list2.body?.data?.pages?.find((p) => p.now === 'none')?.path === '/careers', JSON.stringify(list2.body?.data?.counts));
  const early = await res(await O.handleOldPagesCheck(req('POST', '/redirects/old/check', { paths: ['/careers'] }), site(), cors));
  ok('C12: the check waits for a first publish', early.status === 409 && early.body?.error === 'not_live');
  const live = site({ last_published_at: '2026-11-30T09:00:00Z' });
  seen.length = 0;
  const chk = await res(await O.handleOldPagesCheck(req('POST', '/redirects/old/check', { paths: ['/about-us', '/careers', '/blog/fresh-bread', '/gallery', '/not-on-the-list'] }), live, cors));
  const got = Object.fromEntries((chk.body?.data?.checked || []).map((c) => [c.path, c]));
  ok('C13: each kept address is asked for on the live site: a forward, a miss, a forward to a page', chk.status === 200 && got['/about-us']?.check === 'forwards' && got['/about-us']?.lands_at === '/about/' && got['/careers']?.check === 'missing' && got['/blog/fresh-bread']?.lands_at === '/updates/fresh-bread/', JSON.stringify(chk.body));
  ok('C14: a forward to another website lands there unread, and an address not on the list isn’t asked for', got['/gallery']?.check === 'forwards' && got['/gallery']?.lands_at === 'https://photos.example/' && !seen.some((s) => s.startsWith('outside')) && !got['/not-on-the-list'] && !seen.includes('live /not-on-the-list'));
  ok('C15: what it found is kept on each address', T().presence_old_pages.find((r) => r.path === '/careers')?.check_state === 'missing' && !!T().presence_old_pages.find((r) => r.path === '/about-us')?.checked_at);
  // after the switch: the domain points here; people try old addresses
  const switched = site({ last_published_at: '2026-11-30T09:00:00Z', custom_domain: OLD });
  T().presence_change_events.push({ id: 'e1', site_id: SITE, entity_type: 'domain', action: 'create', summary: `Attached domain ${OLD}`, created_at: '2026-11-30T12:00:00Z' });
  const recent = '2026-11-29T15:00:00Z';
  T().presence_visits.push(
    { site_id: SITE, kind: 'missing', path: '/careers', visitor_hash: 'v1', ts: recent }, { site_id: SITE, kind: 'missing', path: '/careers', visitor_hash: 'v2', ts: recent },
    { site_id: SITE, kind: 'missing', path: '/wp-login.php', visitor_hash: 'v3', ts: recent }, { site_id: SITE, kind: 'pageview', path: '/menu/', visitor_hash: 'v1', ts: recent },
    { site_id: SITE, kind: 'missing', path: '/old-specials', visitor_hash: 'v4', ts: '2026-11-21T15:00:00Z' },
  );
  const missed = await res(await O.handleMissedAddresses(switched, cors));
  ok('C16: the addresses people tried last week that aren’t here, robots and older visits left out', missed.status === 200 && missed.body?.data?.rows?.length === 1 && missed.body.data.rows[0].path === '/careers' && missed.body.data.rows[0].people === 2 && typeof missed.body.data.rows[0].suggest === 'string', JSON.stringify(missed.body));
  const mv = await res(await O.handleMove(switched, cors));
  const stOf = (k) => mv.body?.data?.steps?.find((s) => s.key === k)?.state;
  ok('C17: after the switch: the list kept, switched, the check before the switch asks again, and the tried address shows', stOf('list') === 'done' && stOf('switch') === 'done' && stOf('check') === 'todo' && stOf('tried') === 'todo' && mv.body?.data?.switched === true, JSON.stringify(mv.body?.data?.steps));
  const blocked = await res(await O.handleOldPagesRead(req('POST', '/redirects/old', {}), switched, owner, cors));
  ok('C18: after the switch the old address is this site’s own, so it is never read again (the kept list stays)', blocked.status === 422 && blocked.body?.error === 'same_site' && T().presence_old_pages.length === 5);
  db.reset({ ...base(), presence_monitor_connections: [] });
  const none = await res(await O.handleMove(site(), cors));
  ok('C19: a site with no old website on file isn’t moving, and the card stays away', none.body?.data?.moving === false);
  ok('C20: a watched site (Hosted elsewhere) has no move card', (await res(await O.handleMove(site({ edition: 'monitor' }), cors))).body?.data?.moving === false);
  // before the database step
  db.reset(base()); GONE = true;
  const before = await res(await O.handleOldPagesList(site(), cors));
  ok('C21: before migration 0327 the list says it isn’t ready, and nothing breaks', before.status === 200 && before.body?.data?.ready === false, JSON.stringify(before.body));
  const keepBefore = await res(await O.handleOldPagesRead(req('POST', '/redirects/old', {}), site(), owner, cors));
  ok('C22: …and keeping the list says it needs one database step, keeping nothing', keepBefore.status === 503 && keepBefore.body?.error === 'needs_database_step');
  const mvBefore = await res(await O.handleMove(site(), cors));
  ok('C23: …and the move card still shows its steps, saying the list isn’t ready', mvBefore.body?.data?.moving === true && mvBefore.body?.data?.ready === false);
  GONE = false;
}

// ═══ D. the published site, the visit counter, and the database change ═══
{
  // the forwards file, from a real template's draw
  const fx = fixture('harbor');
  fx.content.redirects = [{ from_path: '/blog/*', to_path: '/updates/*' }, { from_path: '/about-us/', to_path: '/about/' }, { from_path: '/index.php?page_id', to_path: '/about/' }, { from_path: '/blog/2019/*', to_path: '/updates/' }];
  const files = await renderSnapshot(fx, { baseUrl: 'https://bakery.example', siteId: SITE });
  ok('D1: the published forwards file: ? forwards first, then plain ones, then folders, deepest first, in the host’s own words', String(files['_redirects']) === ['/index.php  page_id=:q1  /about/  301!', '/about-us/  /about/  301!', '/blog/2019/*  /updates/  301!', '/blog/*  /updates/:splat  301!', ''].join('\n'), JSON.stringify(files['_redirects']));
  // the visit counter on the "not found" page
  const drawn = injectAnalytics({ '404.html': '<html><body>Not here</body></html>', 'index.html': '<html><body>Home</body></html>' }, SITE);
  ok('D2: the "not found" page sends its visit as a miss; every other page as a page view', /k:'missing'/.test(String(drawn['404.html'])) && !/k:'pageview'/.test(String(drawn['404.html'])) && /k:'pageview'/.test(String(drawn['index.html'])) && /k:'missing'/.test(trackerScript('s1', 'https://fn.test', 'missing')));
  const beacon = (k, p) => handleCollect(new Request('https://fn.test/functions/v1/presence/px/' + SITE, { method: 'POST', headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', origin: 'https://presence-aaaa11112222.netlify.app' }, body: JSON.stringify({ k, p }) }), SITE, cors);   // builder item 377: from the site's own address
  db.reset(base()); collected.length = 0;
  await beacon('missing', '/careers?x=1');
  ok('D3: a missed visit is kept as one, with its address and no ? part', collected.length === 1 && collected[0].kind === 'missing' && collected[0].path === '/careers', JSON.stringify(collected));
  GONE = true; collected.length = 0;
  await beacon('missing', '/careers');
  ok('D4: before migration 0327 a missed visit is kept as the page view it always was', collected.length === 2 && collected[0].kind === 'missing' && collected[1].kind === 'pageview' && collected[1].path === '/careers', JSON.stringify(collected));
  GONE = false;
  // the database change: the SQL is the contract, in the migration and its apply pack alike
  const mig = read('supabase/migrations/0327_move_over.sql'), pack = read('docs/presence/APPLY-0327-prod.sql');
  ok('D5: the database change: two server-only tables, the two rules widened, the ledger note last', ['create table if not exists public.presence_old_pages', 'create table if not exists public.presence_old_sites', 'revoke all on table public.presence_old_pages from anon, authenticated, public', 'revoke all on table public.presence_old_sites from anon, authenticated, public', "check (kind in ('pageview','phone','email','cta','download','outbound','button','leave','missing'))", "from_path ~ '^/[^?*]*/\\*$'"].every((x) => mig.includes(x) && pack.includes(x)) && /select public\.presence_ledger_note\(327, 'move_over'\);\s*$/.test(mig) && /select public\.presence_ledger_note\(327, 'move_over'\);\s*$/.test(pack));
  ok('D6: the database’s rule for a ? forward is the code’s own (two copies that must match)', mig.includes("from_path ~ '^/[^?*]*\\?[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+){0,3}$'") && R.QUERY_NAMES_MAX === 4 && R.normalizeOldPath('/x?a=1&b=2&c=3&d=4').ok && !R.normalizeOldPath('/x?a=1&b=2&c=3&d=4&e=5').ok);
}

restoreClock();
console.log(`\n════ MOVING OVER, OLD ADDRESSES (items 522, 524): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
