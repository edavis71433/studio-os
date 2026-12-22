// ── A page and the forward at its address (builder item 963) ──
// A page whose address changes leaves a forward at the old one, and the host answers a forward before any page
// there. So a forward waits while a page of the site is at its address, and works again when that page is gone.
// The page of what they offer has its address from the kind of business and the design (/menu/, /services/), so
// a change of either moves it, and its old address forwards when it was live.
// The real settings save, the real publish and the files it sends; a stand-in database and a stand-in host that
// answers an address the way the real one does. Made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/forward_gives_way_963_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']] } });
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const keep = [console.error, console.warn, console.log]; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { [console.error, console.warn, console.log] = keep; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex('a', 1), SPRING = hex('d', 1), LATER = hex('d', 2);

const sha1 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const nf = { bytes: new Map(), deploys: [], live: null };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    if (method === 'GET' && /^\/sites\/[^/]+$/.test(p)) return json({ id: 'nf1', name: 'presence-a', default_domain: 'presence-a.netlify.app', custom_domain: null, state: 'current', published_deploy: nf.live ? { id: nf.live } : null });
    if (method === 'POST' && /^\/sites\/[^/]+\/deploys$/.test(p)) { const b = JSON.parse(init.body), id = `dep${nf.deploys.length + 1}`; nf.deploys.push({ id, files: b.files }); return json({ id, required: [...new Set(Object.values(b.files))].filter((d) => !nf.bytes.has(d)) }); }
    if (method === 'PUT' && /^\/deploys\/[^/]+\/files\//.test(p)) { const bytes = new Uint8Array(await new Response(init.body).arrayBuffer()); nf.bytes.set(await sha1(bytes), bytes); return json({}); }
    if (method === 'GET' && /^\/deploys\/[^/]+$/.test(p)) { nf.live = p.split('/').pop(); return json({ id: nf.live, state: 'ready' }); }
    return json({}, 404);
  }
  if (u.pathname.startsWith('/storage/v1/')) return new Response(new TextEncoder().encode(`img:${u.pathname}`), { status: 200 });
  // the stand-in database answers whole rows; the real one answers the part of the column that was asked for
  if (u.searchParams.get('select') === 'posts:content->posts') return json((await (await pg(url, init)).json()).map((r) => ({ posts: r.content?.posts ?? null })));
  // a forward and a kept version are made at the test's own time, as the real database makes them at the real one
  if (method === 'POST' && /\/presence_(redirects|snapshots)$/.test(u.pathname)) { const made = [JSON.parse(init.body)].flat().map((row) => ({ created_at: new Date().toISOString(), ...row })); init = { ...init, body: JSON.stringify(made) }; }
  return pg(url, init);
};
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');
const { handleSettings, handleCollection } = await import('../../supabase/functions/presence/routes/content.ts');
const { handlePublish, runPipeline } = await import('../../supabase/functions/presence/routes/publish.ts');
const { publishPostsOnly } = await import('../../supabase/functions/presence/lib/post_publish.ts');
const { handleRedirectCreate } = await import('../../supabase/functions/presence/routes/search.ts');
const { handlePutTemplate } = await import('../../supabase/functions/presence/routes/site.ts');

const DAY = 86_400_000, START = Date.parse('2026-11-02T18:00:00Z');
let restoreClock = pinClock(START), day = 0;
const nextDay = () => { day++; restoreClock(); restoreClock = pinClock(START + day * DAY); return new Date(START + day * DAY).toISOString(); };
const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => ({ day: d, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const OWNER = { kind: 'staff', userId: 'u1', email: 'studio@example.com' };
const page = (slug, title, words, more = {}) => ({ slug, title, blocks: [{ id: `b-${slug}`, type: 'richtext', title, body: words }], ...more });
const post = (id, slug, words, more = {}) => ({ id, site_id: SITE, title: words, slug, body_md: `${words}.`, excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-10-01T17:00:00+00:00', created_at: '2026-10-01T17:00:00+00:00', noindex: false, tags: [], category: '', author: '', deleted_at: null, ...more });
const start = (over = {}) => {
  nf.deploys.length = 0; nf.live = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: 'client-a', status: 'ready', last_published_at: null, template_slug: 'business-classic', template_version: '1.0.0', custom_domain: 'sample-studio.example', netlify_site_id: 'nf1', edition: 'presence', ...(over.site || {}) }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Studio', tagline: 'Good work', description: 'A neighborhood studio.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: hex('f', 1), site_id: SITE, address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
    presence_offerings: [{ id: hex('c', 1), site_id: SITE, name: 'The usual', category: 'All', description: '', price_text: '$9', media_id: null, is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
    presence_testimonials: [], presence_faqs: [], presence_dev_customizations: [], presence_reviews: [], presence_media: [],
    presence_redirects: (over.forwards || []).map(([from_path, to_path, created_at = '2026-10-15T00:00:00Z'], i) => ({ id: hex('e', i + 1), site_id: SITE, from_path, to_path, created_at })),
    presence_posts: over.posts || [],
    presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: over.pages || [], industry_key: over.kind || 'generic', post_categories: [], post_authors: [], updated_at: '2026-10-01T00:00:00Z' }],
    presence_content_library: [], presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [], presence_scheduled_publishes: [],
  });
};
const siteRow = () => ({ ...db.tables.presence_sites[0] });
const said = async (r) => ({ status: r.status, body: await r.json() });
const publish = () => { nextDay(); return quiet(async () => said(await handlePublish(null, siteRow(), OWNER, {}))); };
const save = (body) => quiet(async () => said(await handleSettings(new Request('http://x/settings', { method: 'PUT', body: JSON.stringify(body) }), svc, siteRow(), OWNER, {})));
const fileOf = (path) => { const d = nf.deploys[nf.deploys.length - 1]; return d?.files[path] ? new TextDecoder().decode(nf.bytes.get(d.files[path])) : null; };
/** What a visitor of an address gets, as the host answers: the first forced forward from it, else the page there. */
const visit = (path) => {
  for (const line of (fileOf('/_redirects') || '').split('\n')) { const [from, to, how] = line.trim().split(/\s+/); if (from === path && how === '301!') return `on to ${to}`; }
  return fileOf(`${path}index.html`) ?? 'nothing there';
};
const shows = (path, words) => { const v = visit(path); return !/^on to /.test(v) && v.includes(words); };
const short = (path) => { const v = visit(path); return v.length > 200 ? `a page (${(/<title>([^<]*)/.exec(v) || [])[1]})` : v; };
const forwards = () => db.tables.presence_redirects.map((r) => `${r.from_path} to ${r.to_path}`).sort().join(', ');
const FIRST = page('gallery', 'Gallery', 'Photos from the first year'), SAME = { ...FIRST, slug: 'pics' };
const SECOND = page('gallery', 'Gallery', 'Photos from the second year');

// ═══ a new page at the address a renamed page left ═══
start({ pages: [FIRST] });
await publish();
await save({ pages: [{ ...SAME, prev_slug: 'gallery' }] });
let r = await publish();
ok('a renamed page: its old address forwards to it', r.status === 200 && visit('/gallery/') === 'on to /pics/' && shows('/pics/', 'the first year'), `${short('/gallery/')} ; ${short('/pics/')}`);

await save({ pages: [SAME, SECOND] });
r = await publish();
ok('a new page put at the old address is what its visitors see', r.status === 200 && shows('/gallery/', 'the second year'), `${JSON.stringify(r).slice(0, 200)} ; ${short('/gallery/')}`);
ok('…and the renamed page is still at its own', shows('/pics/', 'the first year'), short('/pics/'));
ok('…the forward is kept, for when that page goes', forwards() === '/gallery/ to /pics/', forwards());

await save({ pages: [SAME] });
r = await publish();
ok('that page taken away again: the old address forwards as before', r.status === 200 && visit('/gallery/') === 'on to /pics/', short('/gallery/'));

await save({ pages: [SAME, SECOND] }); await publish();
await save({ pages: [SAME, { ...SECOND, slug: 'shots', prev_slug: 'gallery' }] });
r = await publish();
ok('the page that took the address is renamed too: the address follows the page that was there last', r.status === 200 && visit('/gallery/') === 'on to /shots/' && shows('/shots/', 'the second year') && shows('/pics/', 'the first year'), `${JSON.stringify(r).slice(0, 160)} ; ${short('/gallery/')} ; ${forwards()}`);

await save({ pages: [SAME, { ...SECOND, access: 'private' }] });
r = await publish();
ok('a private page is not on the site, so a forward from its address goes on working', r.status === 200 && /^on to /.test(visit('/gallery/')), short('/gallery/'));

start({ pages: [FIRST] });
await publish();
await save({ pages: [{ ...SAME, prev_slug: 'gallery' }] });
await save({ pages: [SAME, SECOND] });
await save({ pages: [SAME, { ...SECOND, slug: 'shots', prev_slug: 'gallery' }] });
r = await publish();
ok('a page made there and renamed before it was ever live: the address still leads to the page that was live', r.status === 200 && visit('/gallery/') === 'on to /pics/', `${short('/gallery/')} ; ${forwards()}`);

start({ pages: [FIRST] });
await publish();
await save({ pages: [{ ...SAME, prev_slug: 'gallery' }] });
await publish();
await save({ pages: [SAME, SECOND] });
await save({ pages: [SAME, { ...SECOND, slug: 'shots', prev_slug: 'gallery' }] });
r = await publish();
ok('…also when that forward is live already: the page made there was never seen there', r.status === 200 && visit('/gallery/') === 'on to /pics/' && shows('/shots/', 'the second year'), `${short('/gallery/')} ; ${forwards()}`);

// ═══ a page renamed to an address that forwards ═══
start({ pages: [page('team', 'Team', 'The people here'), page('work', 'Work', 'What we have made')], forwards: [['/projects/', '/team/']] });
await publish();
await save({ pages: [page('team', 'Team', 'The people here'), page('projects', 'Projects', 'What we have made', { prev_slug: 'work' })] });
r = await publish();
ok('a page renamed to an address that forwards: the site publishes, and the page is there', r.status === 200 && r.body?.data?.status === 'live' && shows('/projects/', 'What we have made'), `${JSON.stringify(r).slice(0, 300)} ; ${short('/projects/')}`);
ok('…and its own old address leads to it', visit('/work/') === 'on to /projects/', short('/work/'));
const add = (from_path, to_path) => quiet(async () => said(await handleRedirectCreate(new Request('http://x/redirects', { method: 'POST', body: JSON.stringify({ from_path, to_path }) }), siteRow(), OWNER, {})));
r = await add('/our-projects', '/projects/');
ok('a forward added to that page goes to that page', r.status === 200 && r.body?.data?.to_path === '/projects/', JSON.stringify(r).slice(0, 240));
r = await quiet(async () => said(await handleRedirectCreate(new Request('http://x/redirects', { method: 'POST', body: JSON.stringify({ list: '/what-we-do, /projects/' }) }), siteRow(), OWNER, {})));
ok('…and so does one in a whole list', r.status === 200 && forwards().includes('/what-we-do/ to /projects/'), JSON.stringify(r).slice(0, 240));
await save({ pages: [page('team', 'Team', 'The people here')] });
r = await publish();
ok('that page taken away: its address forwards as it did before, the ones that led to it go straight there, and the site still publishes', r.status === 200 && ['/projects/', '/work/', '/our-projects/', '/what-we-do/'].every((p) => visit(p) === 'on to /team/'), `${JSON.stringify(r).slice(0, 260)} ; ${short('/work/')}`);

// ═══ the kind of business moves the page of what they offer ═══
start({ kind: 'cafe' });
await publish();
ok('a cafe\'s page is at /menu/', shows('/menu/', 'The usual') && visit('/services/') === 'nothing there', `${short('/menu/')} ; ${short('/services/')}`);
r = await save({ industry_key: 'salon' });
await publish();
ok('the kind of business changed: the page is at /services/, and /menu/ forwards to it', r.status === 200 && shows('/services/', 'The usual') && visit('/menu/') === 'on to /services/', `${short('/services/')} ; ${short('/menu/')} ; ${forwards()}`);
await save({ industry_key: 'florist' }); await publish();
ok('changed again: both old addresses go straight to the page', shows('/products/', 'The usual') && visit('/services/') === 'on to /products/' && visit('/menu/') === 'on to /products/', `${short('/menu/')} ; ${short('/services/')} ; ${forwards()}`);
await save({ industry_key: 'cafe' }); r = await publish();
ok('and back to the first: the page is at /menu/ again, and the others go there', r.status === 200 && shows('/menu/', 'The usual') && visit('/services/') === 'on to /menu/' && visit('/products/') === 'on to /menu/', `${JSON.stringify(r).slice(0, 160)} ; ${short('/menu/')} ; ${forwards()}`);

start({ kind: 'cafe' });
await save({ industry_key: 'salon' });
ok('a site that was never live leaves no forward', forwards() === '', forwards());
await save({ industry_key: 'cafe' }); await publish();
await save({ industry_key: 'salon' }); await save({ industry_key: 'florist' });
ok('changed twice before a publish: one forward, straight to the last', forwards() === '/menu/ to /products/', forwards());
await save({ industry_key: 'cafe' });
ok('changed back before a publish: none', forwards() === '', forwards());
await save({ industry_key: 'bakery' });
ok('a kind with its page at the same address: none', forwards() === '', forwards());
db.failMethod.set('presence_settings', 'GET');
r = await save({ industry_key: 'salon' }); db.failMethod.clear();
ok('the present kind can\'t be read: nothing is saved, and it says so', r.status === 502 && r.body?.error === 'read_failed' && db.tables.presence_settings[0].industry_key === 'bakery', `${JSON.stringify(r)} ; ${db.tables.presence_settings[0].industry_key}`);

start({ kind: 'cafe', forwards: [['/menu/', '/services/']] });
r = await add('/our-menu', '/menu/');
ok('a forward left at the page of what they offer waits too, so one added to that page goes to that page', r.status === 200 && r.body?.data?.to_path === '/menu/', JSON.stringify(r).slice(0, 240));

// ═══ so does the design, when it always draws a menu ═══
start({ kind: 'salon', site: { template_slug: 'restaurant-classic' } });
await publish();
ok('Restaurant Classic has it at /menu/, whatever the kind of business', shows('/menu/', 'The usual'), short('/menu/'));
const design = (slug) => quiet(async () => said(await handlePutTemplate(new Request('http://x/site/template', { method: 'PUT', body: JSON.stringify({ slug }) }), '', siteRow(), OWNER, {})));
db.fail.add('presence_settings'); r = await design('business-classic'); db.fail.clear();
ok('the kind of business can\'t be read: the design stays, and it says so', r.status === 502 && db.tables.presence_sites[0].template_slug === 'restaurant-classic', `${JSON.stringify(r)} ; ${db.tables.presence_sites[0].template_slug}`);
r = await design('business-classic'); await publish();
ok('another design moves it to /services/, and /menu/ forwards to it', r.status === 200 && shows('/services/', 'The usual') && visit('/menu/') === 'on to /services/', `${JSON.stringify(r).slice(0, 160)} ; ${short('/services/')} ; ${short('/menu/')}`);

// ═══ updates ═══
const put = (id, body) => quiet(async () => said(await handleCollection(new Request(`http://x/posts/${id}`, { method: 'PUT', body: JSON.stringify(body) }), svc, siteRow(), OWNER, 'posts', id, {})));
start({ posts: [post(SPRING, 'spring', 'Spring hours, the first year')] });
await publish();
nextDay(); await svc('presence_redirects', { method: 'POST', body: JSON.stringify({ site_id: SITE, from_path: '/updates/spring/', to_path: '/updates/spring-2025/', created_at: nextDay() }) });
db.tables.presence_posts[0].slug = 'spring-2025';
await publish();
ok('an update whose address changed: the old one forwards', visit('/updates/spring/') === 'on to /updates/spring-2025/', short('/updates/spring/'));
{ const at = nextDay(); db.tables.presence_posts.push(post(LATER, 'spring', 'Spring hours, the second year', { published_at: at, created_at: at })); }
r = await publish();
ok('a new update at that address is what its visitors see', r.status === 200 && shows('/updates/spring/', 'the second year') && shows('/updates/spring-2025/', 'the first year'), short('/updates/spring/'));
r = await put(LATER, { slug: 'spring-2026' });
await publish();
ok('…and when its address changes too, the old one leads to it, the last that was there', r.status === 200 && visit('/updates/spring/') === 'on to /updates/spring-2026/' && shows('/updates/spring-2026/', 'the second year'), `${short('/updates/spring/')} ; ${forwards()}`);

start({ posts: [post(SPRING, 'spring', 'Spring hours')], forwards: [['/updates/spring/', '/contact/', '2026-10-20T00:00:00Z']] });
r = await publish();
ok('a forward somebody added from an update that was there already stays: it was made on purpose', r.status === 200 && visit('/updates/spring/') === 'on to /contact/', short('/updates/spring/'));

start({ posts: [post(SPRING, 'spring', 'Spring hours, the first year')], forwards: [['/updates/summer/', '/updates/spring/', '2026-10-20T00:00:00Z']] });
await publish();
{ const at = nextDay(); db.tables.presence_posts.push(post(LATER, 'summer', 'Summer hours', { published_at: at, created_at: at })); }
await quiet(() => publishPostsOnly(siteRow(), OWNER, { add: [LATER] }, 'Published the update', {}, runPipeline));
ok('one update put live alone, at an address that forwards, is there', shows('/updates/summer/', 'Summer hours'), short('/updates/summer/'));

start({ posts: [post(SPRING, 'spring', 'Spring hours, the first year'), post(LATER, 'may', 'May hours')], forwards: [['/updates/spring-2025/', '/contact/', '2026-10-20T00:00:00Z']] });
await publish();
r = await put(SPRING, { slug: 'spring-2025' });
await publish();
ok('an update moved to an address that forwards is there too', r.status === 200 && shows('/updates/spring-2025/', 'the first year') && visit('/updates/spring/') === 'on to /updates/spring-2025/', `${JSON.stringify(r).slice(0, 200)} ; ${short('/updates/spring-2025/')} ; ${forwards()}`);

// an update that isn't on the live site at an address gives nothing up by leaving it: one that waits for its day, and one never sent
start({ posts: [post(SPRING, 'spring-2025', 'Spring hours, the first year'), post(LATER, 'spring', 'Spring hours, the second year', { status: 'scheduled', published_at: '2027-03-01T17:00:00+00:00', created_at: '2026-10-28T17:00:00+00:00' })], forwards: [['/updates/spring/', '/updates/spring-2025/', '2026-10-20T00:00:00Z']] });
await publish();
r = await put(LATER, { slug: 'spring-2026' });
await publish();
ok('an update that waits for its day gets another address first: the forward from the old one leads on as before', r.status === 200 && visit('/updates/spring/') === 'on to /updates/spring-2025/', `${JSON.stringify(r).slice(0, 200)} ; ${short('/updates/spring/')}`);

start({ posts: [post(SPRING, 'spring', 'Spring hours, the first year')] });
await publish();
await put(SPRING, { slug: 'spring-2025' });
{ const at = nextDay(); db.tables.presence_posts.push(post(LATER, 'spring', 'Spring hours, the second year', { published_at: at, created_at: at })); }
r = await put(LATER, { slug: 'spring-2026' });
await publish();
ok('…so does the one from the address of an update that was live there, when another was written there and moved on before it was sent', r.status === 200 && visit('/updates/spring/') === 'on to /updates/spring-2025/' && shows('/updates/spring-2026/', 'the second year'), `${short('/updates/spring/')} ; ${forwards()}`);

// an update that isn't out yet leaves the forward at the address it is given in force, until it is out
const GOES_ON = ['/updates/spring/', '/updates/spring-2025/', '2026-10-20T00:00:00Z'];
start({ posts: [post(SPRING, 'spring-2025', 'Spring hours, the first year'), post(LATER, 'march', 'Spring hours, the second year', { status: 'scheduled', published_at: '2027-03-01T17:00:00+00:00', created_at: '2026-10-28T17:00:00+00:00' })], forwards: [GOES_ON] });
await publish();
r = await put(LATER, { slug: 'spring' });
await publish();
ok('an update that waits for its day is given an address that forwards: the forward leads on until that day', r.status === 200 && visit('/updates/spring/') === 'on to /updates/spring-2025/', `${JSON.stringify(r).slice(0, 200)} ; ${short('/updates/spring/')} ; ${forwards()}`);
Object.assign(db.tables.presence_posts.find((p) => p.id === LATER), { status: 'published' });   // its day has come (ops/scheduled_posts.ts)
await publish();
ok('…and on that day the update is there', shows('/updates/spring/', 'the second year') && shows('/updates/spring-2025/', 'the first year'), short('/updates/spring/'));

start({ posts: [post(SPRING, 'spring-2025', 'Spring hours, the first year'), post(LATER, 'may', 'May hours', { status: 'draft' })], forwards: [GOES_ON] });
await publish();
r = await put(LATER, { slug: 'spring' });
await publish();
ok('one that was taken off the site is given that address: the forward leads on', r.status === 200 && visit('/updates/spring/') === 'on to /updates/spring-2025/', `${JSON.stringify(r).slice(0, 200)} ; ${short('/updates/spring/')} ; ${forwards()}`);
r = await put(LATER, { status: 'published' });
await publish();
ok('…and once it is put on the site again, with the date it had, the update is there', r.status === 200 && shows('/updates/spring/', 'May hours'), `${JSON.stringify(r).slice(0, 200)} ; ${short('/updates/spring/')} ; ${forwards()}`);
start({ posts: [post(SPRING, 'spring', 'Spring hours')], forwards: [['/updates/spring/', '/contact/', '2026-10-20T00:00:00Z']] });
r = await put(SPRING, { status: 'published', title: 'Spring hours, once more' });
await publish();
ok('an update that is out and saved again leaves a forward somebody added from it', r.status === 200 && visit('/updates/spring/') === 'on to /contact/', `${JSON.stringify(r).slice(0, 200)} ; ${short('/updates/spring/')} ; ${forwards()}`);

// two updates that aren't out trade addresses, through a name in between: the forward from each leads to the other's address,
// round and round. It leads nobody anywhere, so it isn't on the site until one of them is out
const THIRD = hex('d', 3), WEEKS = ['/updates/week-1/', '/updates/week-2/', '/updates/week-x/'];
const WAITS = { status: 'scheduled', published_at: '2027-03-01T17:00:00+00:00', created_at: '2026-10-28T17:00:00+00:00' }, TAKEN_OFF = { status: 'draft' };
const went = (x) => x.status === 200 && x.body?.data?.status === 'live';
const comesOut = (id, how) => (how === WAITS ? Object.assign(db.tables.presence_posts.find((p) => p.id === id), { status: 'published' }) : put(id, { status: 'published' }));   // its day has come, or its owner puts it on
for (const [what, how] of [['wait for their day', WAITS], ['were taken off the site', TAKEN_OFF]]) {
  for (const [first, second, says] of [[SPRING, LATER, 'the one that had the first address'], [LATER, SPRING, 'the other']]) {
    start({ posts: [post(SPRING, 'week-1', 'First letter', how), post(LATER, 'week-2', 'Second letter', how)] });
    await publish();
    await put(SPRING, { slug: 'week-x' }); await put(LATER, { slug: 'week-1' }); await put(SPRING, { slug: 'week-2' });
    r = await publish();
    ok(`two updates that ${what} trade addresses: the site still publishes`, went(r), JSON.stringify(r).slice(0, 420));
    ok('…nobody is sent round in a circle, and the forwards are kept for later', WEEKS.every((p) => visit(p) === 'nothing there') && forwards() === '/updates/week-1/ to /updates/week-2/, /updates/week-2/ to /updates/week-1/, /updates/week-x/ to /updates/week-2/', `${WEEKS.map(short).join(' ; ')} ; ${forwards()}`);
    await comesOut(first, how); r = await publish();
    ok(`…${says} is out first: it is at its new address`, went(r) && (first === SPRING ? shows(WEEKS[1], 'First letter') : shows(WEEKS[0], 'Second letter')), `${JSON.stringify(r).slice(0, 200)} ; ${WEEKS.map(short).join(' ; ')}`);
    await comesOut(second, how); r = await publish();
    ok('…then the other: each is at its own address, and the name in between leads to the one that had it', went(r) && shows(WEEKS[0], 'Second letter') && shows(WEEKS[1], 'First letter') && visit(WEEKS[2]) === `on to ${WEEKS[1]}`, `${JSON.stringify(r).slice(0, 200)} ; ${WEEKS.map(short).join(' ; ')} ; ${forwards()}`);
  }
}
start({ posts: [post(SPRING, 'week-1', 'First letter', WAITS), post(LATER, 'week-2', 'Second letter', WAITS), post(THIRD, 'week-3', 'Third letter', WAITS)] });
await publish();
await put(SPRING, { slug: 'week-x' }); await put(LATER, { slug: 'week-1' }); await put(THIRD, { slug: 'week-2' }); await put(SPRING, { slug: 'week-3' });
r = await publish();
ok('three updates move round one place each: the site still publishes', went(r), JSON.stringify(r).slice(0, 420));
r = await add('/letters', '/updates/week-1/');
ok('a forward added by hand to one of those addresses is taken as it was typed', r.status === 200 && r.body?.data?.to_path === '/updates/week-1/', JSON.stringify(r).slice(0, 240));
for (const id of [SPRING, LATER, THIRD]) await comesOut(id, WAITS);
r = await publish();
ok('…and leads there once the updates are out', went(r) && shows('/updates/week-1/', 'Second letter') && visit('/letters/') === 'on to /updates/week-1/', `${JSON.stringify(r).slice(0, 200)} ; ${short('/letters/')} ; ${forwards()}`);
r = await add('/around', '/back-again/'); r = await add('/back-again', '/around/');
ok('a circle typed by hand is still refused', r.status === 422 && /round in a circle/.test(r.body?.message || ''), JSON.stringify(r).slice(0, 240));

// ═══ new prices set for later, and an update that takes its address while they wait (items 249 and 444) ═══
{
  const { runDuePosts } = await import('../../supabase/functions/presence/ops/scheduled_posts.ts');
  const { runDuePublishes } = await import('../../supabase/functions/presence/ops/scheduler.ts');
  const { handleScheduleCreate, handleScheduleList } = await import('../../supabase/functions/presence/routes/commercial.ts');
  const { handlePostPublish } = await import('../../supabase/functions/presence/routes/blog.ts');
  const iso = (d) => new Date(START + d * DAY).toISOString(), until = (d) => { while (day < d) nextDay(); };
  const price = () => (/\$\d+/.exec(fileOf('/services/index.html') || '') || ['no price'])[0];
  const waiting = async (from) => {   // set for six days after `from`, as Versions sets it
    const w = await quiet(async () => said(await handleScheduleCreate(new Request('http://x/schedule', { method: 'POST', body: JSON.stringify({ kind: 'publish', scheduled_for: iso(from + 6) }) }), siteRow(), OWNER, {})));
    for (const row of db.tables.presence_scheduled_publishes) { row.created_at ||= new Date().toISOString(); row.status ||= 'pending'; }
    return w.status;
  };
  const aside = () => db.tables.presence_plan_notices.filter((n) => /set aside/.test(n.headline)).length;
  const GOES_ON = ['/updates/spring/', '/updates/spring-2025/', '2026-10-20T00:00:00Z'];   // last year's was renamed
  for (const how of ['its day comes', 'Publish now']) {
    const at = how === 'Publish now' ? { status: 'draft', published_at: null } : { status: 'scheduled', published_at: iso(day + 4), created_at: iso(day) };
    start({ posts: [post(SPRING, 'spring-2025', 'Spring hours, the first year'), post(LATER, 'spring', 'Spring hours, the second year', at)], forwards: [GOES_ON] });
    await publish(); const first = day; nextDay();
    db.tables.presence_offerings[0].price_text = '$12';
    const set = await waiting(first); until(first + 5);
    await quiet(async () => (how === 'Publish now' ? handlePostPublish(siteRow(), OWNER, LATER, {}) : runDuePosts(25)));
    ok(`this year's update goes out first (${how}): it is at its address, and the prices are the old ones`, set === 200 && shows('/updates/spring/', 'Spring hours, the second year') && price() === '$9', `${set} ; ${short('/updates/spring/')} ; ${price()}`);
    const list = JSON.stringify((await quiet(async () => said(await handleScheduleList(siteRow(), {})))).body);
    ok('…Versions doesn’t say the prices were set aside', !/"set_aside":true/.test(list), list.slice(0, 300));
    until(first + 7); await quiet(() => runDuePublishes(25));
    ok('…on their day the prices go out, and nobody is told they were set aside', price() === '$12' && aside() === 0, `${price()} ; ${db.tables.presence_scheduled_publishes.map((x) => x.status + ' ' + (x.last_error || '')).join(', ')} ; ${db.tables.presence_plan_notices.map((n) => n.headline).join(' | ')}`);
    ok('…and the update is still at its address', shows('/updates/spring/', 'Spring hours, the second year') && shows('/updates/spring-2025/', 'Spring hours, the first year'), short('/updates/spring/'));
  }
  // an address changed by hand and the whole site published by hand meanwhile: that is a newer site, so the one that waits is set aside
  start({ posts: [post(SPRING, 'spring', 'Spring hours, the first year')] });
  await publish(); const first = day; nextDay(); db.tables.presence_offerings[0].price_text = '$12';
  await waiting(first); db.tables.presence_offerings[0].price_text = '$9'; nextDay();
  await put(SPRING, { slug: 'spring-2025' }); await publish(); until(first + 7); await quiet(() => runDuePublishes(25));
  ok('the whole site published by hand meanwhile, with an update’s new address: the one that waits is set aside, as before', price() === '$9' && visit('/updates/spring/') === 'on to /updates/spring-2025/' && aside() === 1, `${price()} ; ${short('/updates/spring/')} ; ${aside()}`);
}

// ═══ a site with many forwards ═══
start({ pages: [FIRST], forwards: Array.from({ length: 60 }, (_, i) => [`/old-${i}/`, '/contact/']) });
await publish();
await save({ pages: [{ ...SAME, prev_slug: 'gallery' }] });
r = await publish();
ok('a site with sixty forwards gets one for a renamed page as well: a site keeps up to 500', r.status === 200 && visit('/gallery/') === 'on to /pics/', short('/gallery/'));
restoreClock();

const passed = results.filter(Boolean).length;
console.log(`\n════ A PAGE AND THE FORWARD AT ITS ADDRESS, ITEM 963: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
