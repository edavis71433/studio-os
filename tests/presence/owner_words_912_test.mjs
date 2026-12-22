// ── Builder item 912: advice about photos is about what a visitor gets ──────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_words_912_test.mjs
// Seen on the test site on Dec 22 2026, whose Google speed score is 100 on phones: Website health said "Photos
// bigger than they need to be" under Speed, with two raw ids for a place, and Home said "2 heavy photos". Both photos
// were in Files and on no page, and the check had weighed them as uploaded. No page sends an upload: each photo goes
// out as copies 400 to 1,600 pixels wide. So the check weighs the copy a visitor gets, from the host's own list of the
// live site's files, and only for a photo a page shows.
// This runs the real check and the three steps after it against the stand-in database, and reads what the owner reads:
// Website health, Home's note and the line on Files. Every name and size is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T18:00:00Z');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'made-up-token');
const P = '../../supabase/functions/presence';
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const SITE = uuid('a'), CLIENT = uuid('a', 1), SNAP = uuid('b', 1), WALL = uuid('c', 1), SPARE = uuid('c', 2), MENU = uuid('c', 3), TALL = uuid('c', 4);
const db = installFakePostgrest({ ownSite: {} });
db.honourSelect = true;   // a row comes back with only the columns the code asked for, as the database gives it
Object.defineProperty(Deno, 'resolveDns', { configurable: true, value: async () => ['93.184.216.34'] });   // every made-up address is a public one

// the host: the site, the files it holds with what they weigh, and the site itself
const NF = 'nf-912', HOME = 'https://copper-line.netlify.app';
const host = { files: {}, up: true, asked: [] };
const answer = (body, status = 200, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers } });
const database = globalThis.fetch;
globalThis.fetch = Object.assign(async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === 'db.test') return database(url, init);
  if (u.hostname === 'api.netlify.com') {
    const path = u.pathname.replace('/api/v1', ''); host.asked.push(path);
    if (path === `/sites/${NF}`) return answer({ id: NF, name: 'copper-line', default_domain: 'copper-line.netlify.app', url: HOME });
    if (path === `/sites/${NF}/files`) return host.up ? answer(Object.entries(host.files).map(([p, size]) => ({ id: p, path: p, sha: 'a'.repeat(40), mime_type: 'image/avif', size }))) : answer({ message: 'try later' }, 503);
    return answer({}, 404);
  }
  if (u.origin === HOME) return Object.defineProperty(answer('<!doctype html><html lang="en"><title>Copper Line</title></html>'), 'url', { value: String(url) });
  return answer({}, 404);
}, { strict: true });

const { runEvidence } = await import(`${P}/evidence/engine.ts`);
const { runJudgment } = await import(`${P}/judgment/engine.ts`);
const { runRecommendation } = await import(`${P}/recommendation/engine.ts`);
const { runMoments, withEvidence } = await import(`${P}/moments/engine.ts`);
const { momentize } = await import(`${P}/moments/rules.ts`);
const { loadHealthMemory } = await import(`${P}/routes/health_page.ts`);
const { buildHealthMemory } = await import(`${P}/lib/health_memory.ts`);
const { serializeDraft, variantPath } = await import(`${P}/lib/serializer.ts`);
const { getTemplate } = await import(`${P}/lib/render.ts`);
const { assetHealth } = await import(`${P}/lib/dam.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

const TPL = { template_slug: 'restaurant-classic', template_version: '1.0.0' };
const LIVE = { id: SITE, client_id: CLIENT, status: 'live', last_published_at: '2026-12-20T09:00:00Z', custom_domain: null, netlify_site_id: NF, edition: 'presence', ...TPL };
const MB = 1024 * 1024, KB = 1024;
const photo = (id, name, alt_text, over = {}) => ({ id, site_id: SITE, storage_path: `${SITE}/${name}.jpg`, alt_text, bytes: 4 * MB, width: 4032, height: 3024, mime: 'image/jpeg', created_at: '2026-12-01T00:00:00Z', deleted_at: null, focal_x: null, focal_y: null, ...over });
const WALL_ROW = photo(WALL, 'wall', 'The brick wall behind the counter'), SPARE_ROW = photo(SPARE, 'spare', 'The street outside at night'), TALL_ROW = photo(TALL, 'tall', 'A tall stack of cake boxes');
const HOURS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
/** what the live site holds of a photo: its four AVIF copies and its four WebP ones, the widest at the weights given */
const copies = (row, avifKb, webpKb) => Object.fromEntries([400, 800, 1200, 1600].flatMap((w) => [
  ...(avifKb ? [[variantPath(row.storage_path, w, 'avif'), Math.round(avifKb * KB * (w / 1600) ** 2)]] : []),
  ...(webpKb ? [[variantPath(row.storage_path, w, 'webp'), Math.round(webpKb * KB * (w / 1600) ** 2)]] : []),
]));
/** the site, its draft published as it stands (or never published), and the photos on Home's gallery */
async function world({ media = [WALL_ROW, SPARE_ROW], shown = [WALL], offerings = [], live = true, files = {}, up = true } = {}) {
  const site = live ? LIVE : { ...LIVE, status: 'ready', last_published_at: null, netlify_site_id: null };
  db.reset({
    presence_sites: [{ ...site, unfinished_sections: 0, last_change_at: '2026-12-20T08:00:00Z' }],
    presence_identity: [{ site_id: SITE, business_name: 'Copper Line Cafe', tagline: 'Coffee by the river', description: 'A small cafe by the river in Burbank, with coffee, cake and a warm room.', phone: '(818) 555-0142', email: 'hello@example.com' }],
    presence_locations: [{ id: uuid('f', 1), site_id: SITE, address_line1: '12 Main Street', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', timezone: 'America/Los_Angeles', hours: HOURS, holiday_exceptions: [], created_at: '2026-01-01T00:00:00Z' }],
    presence_settings: [{ site_id: SITE, pages: [], blocks: shown.length ? [{ id: 'g1', type: 'gallery', title: 'Our room', image_ids: shown }] : [] }],
    presence_media: media, presence_offerings: offerings, presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [],
    presence_snapshots: [], presence_publishes: [], presence_change_events: [], presence_evidence_runs: [], presence_evidence: [], presence_health_days: [], presence_judgments: [], presence_recommendations: [], presence_moments: [], presence_entitlements: [], presence_connected_data: [],
  });
  if (live) {
    const { snapshot, mediaManifest } = await serializeDraft(SITE, getTemplate(TPL.template_slug, TPL.template_version).manifest, { templateSlug: TPL.template_slug, templateVersion: TPL.template_version, now: '2026-12-20T09:00:00Z' });
    db.tables.presence_snapshots.push({ id: SNAP, site_id: SITE, content: snapshot.content, media_manifest: mediaManifest, content_contract_version: 1, ...TPL, created_at: '2026-12-20T09:00:00Z' });
    db.tables.presence_publishes.push({ id: uuid('d', 1), site_id: SITE, snapshot_id: SNAP, status: 'live', kind: 'publish', created_at: '2026-12-20T09:00:00Z', deploy_files: null });
  }
  host.files = files; host.up = up; host.asked = [];
  return site;
}
/** the 6-hourly round for one site, and what its owner reads after it */
async function round(site) {
  const run = await runEvidence(site, 'schedule');
  await runJudgment(site); await runRecommendation(site); await runMoments(site);
  const rows = db.tables.presence_evidence, of = (type) => rows.filter((r) => r.type === type);
  const memory = (await loadHealthMemory(site, new Date().toISOString())).memory;
  const said = db.tables.presence_moments.filter((m) => m.status === 'active').map((m) => `${m.headline} ${m.summary}`).join(' ');
  // Home puts small notes together in one ("5 small improvements are ready when you are"), so the note about photos is
  // also read on its own, as it stands when nothing else is waiting
  const about = db.tables.presence_recommendations.filter((x) => x.rule === 'rec_media_quality' && x.status === 'active');
  const alone = !about.length ? [] : momentize(await withEvidence(structuredClone(about)), { siteId: SITE, now: new Date().toISOString(), previous: {}, dismissals: {} }).moments.map((m) => `${m.headline} ${m.summary}`);
  return {
    ran: run.ok && run.providers.every((p) => p.ok), why: run.error || JSON.stringify(run.providers.filter((p) => !p.ok)),
    heavy: of('performance.image_oversized'), sizeless: of('performance.image_dimensions_missing'), unused: of('media.unused').map((r) => r.human),
    health: (memory?.issues || []).filter((x) => x.type === 'performance.image_oversized'),
    card: alone, home: (said.match(/\d+ heavy photos?/) || [''])[0],
    asked: host.asked.filter((p) => p.endsWith('/files')).length,
  };
}
const RAW_ID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;

// ═══ 1. the test site: two big uploads, one on Home as a light copy, one on no page ═══
{
  const r = await round(await world({ files: { ...copies(WALL_ROW, 188, 301) } }));
  ok('the check runs', r.ran, r.why);
  eq('a photo on no page, or one whose copy is light, is never called heavy', r.heavy.map((x) => x.human), []);
  eq('…so Website health has nothing to say about photos', r.health.map((x) => x.title), []);
  eq('…and Home has no note about them', [r.card, r.home], [[], '']);
  eq('the photo on Home’s gallery counts as on the site, and only the other as not', r.unused, ['1 photograph is in the collection but not on the site.']);
}

// ═══ 2. a photo that really is heavy as a visitor gets it ═══
{
  const r = await round(await world({ files: { ...copies(WALL_ROW, 812, 1210) } }));
  eq('the copy a browser takes is weighed, not the upload of 4 MB, nor the WebP most browsers never ask for', r.heavy.map((x) => [x.facts.kb, x.facts.page]), [[812, '/']]);
  eq('Website health says which photo and where, and never a raw id', r.health.map((x) => [x.title, x.resources]), [['Photos that are heavy to load', ['/ “The brick wall behind the counter”']]]);
  ok('…and what to do about it, which a smaller upload would not do', r.health.length === 1 && /In the website editor, crop it shorter or choose another photo\./.test(r.health[0].next_action) && !/smaller photograph|source is heavy/i.test(r.health[0].next_action), r.health[0]?.next_action);
  eq('…and so does Home, among its small improvements', r.home, '1 heavy photo');
  eq('…or on its own, about the one photo', r.card, ['1 photo on your site is heavy to load. In the website editor, crop it shorter or choose another one, and its page opens faster on a phone.']);
}
{
  // a live site from before a photo had an AVIF smaller than its WebP holds only the WebP (lib/photo_files.ts avifToDrop)
  const r = await round(await world({ files: { ...copies(WALL_ROW, 0, 703) } }));
  eq('with no AVIF on the live site, the WebP is what a visitor gets', r.heavy.map((x) => x.facts.kb), [703]);
}
{
  const r = await round(await world({ media: [WALL_ROW, SPARE_ROW, photo(TALL, 'tall', '')], shown: [WALL, TALL], files: { ...copies(WALL_ROW, 812, 1210), ...copies(TALL_ROW, 655, 900) } }));
  eq('two on one page are two, a photo with no words among them', r.health.map((x) => [x.n, x.resources]), [[2, ['/ “The brick wall behind the counter”', '/']]]);
  eq('…and Home counts both', [r.home, r.card], ['2 heavy photos', ['2 photos on your site are heavy to load. In the website editor, crop each one shorter or choose another, and their pages open faster on a phone.']]);
}

// ═══ 3. what can't be known isn't said, and the host is asked only when it matters ═══
{
  const r = await round(await world({ up: false }));
  eq('the host can’t say what the files weigh: nothing is said', [r.ran, r.heavy.length, r.health.length, r.card, r.home], [true, 0, 0, [], '']);
  eq('…and it was asked once', r.asked, 1);
}
{
  const r = await round(await world({ media: [{ ...WALL_ROW, bytes: 420 * KB }, SPARE_ROW], files: { ...copies(WALL_ROW, 120, 200) } }));
  eq('a photo that was light when it was uploaded can’t go out heavy: the host isn’t asked', [r.asked, r.heavy.length], [0, 0]);
}
{
  const r = await round(await world({ live: false }));
  eq('a site never published sends nothing to anyone, so no photo of it is heavy', [r.ran, r.asked, r.heavy.length, r.card], [true, 0, 0, []]);
}
{
  // a file that isn't a photo has no width, and a photo on no page moves nothing about
  const menu = photo(MENU, 'menu', 'Winter menu', { storage_path: `${SITE}/menu.pdf`, mime: 'application/pdf', width: null, height: null });
  const r = await round(await world({ media: [{ ...WALL_ROW, width: null, height: null }, { ...SPARE_ROW, width: null, height: null }, menu], files: { ...copies(WALL_ROW, 188, 301) } }));
  eq('only a photo a page shows is asked for its size', r.sizeless.map((x) => x.facts.id), [WALL]);
  eq('…and a PDF isn’t counted among the photographs not on the site', r.unused, ['1 photograph is in the collection but not on the site.']);
  eq('…and none of that is a note on Home', r.card, []);
}

// ═══ 4. an item with no picture is still a note, and so are the two together ═══
{
  const item = (n) => ({ id: uuid('e', n), site_id: SITE, name: `Cake ${n}`, description: 'With cream.', category: 'Cakes', price_text: '$6', is_visible: true, sort_order: n, media_id: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z' });
  const bare = await round(await world({ offerings: [item(1), item(2)], files: { ...copies(WALL_ROW, 188, 301) } }));
  ok('items with no picture yet: said, as before', bare.card.length === 1 && /2 items have no picture yet\./.test(bare.card[0]), JSON.stringify(bare.card));
  const both = await round(await world({ offerings: [item(1)], files: { ...copies(WALL_ROW, 812, 1210) } }));
  ok('…and with a heavy photo, both in one note', both.card.length === 1 && /1 photo on your site is heavy to load\./.test(both.card[0]) && /And 1 item has no picture yet\./.test(both.card[0]), JSON.stringify(both.card));
}

// ═══ 5. what a problem calls its place is never a raw id ═══
{
  const day = (d, fingerprints) => ({ day: d, critical: 0, warning: fingerprints.length, fingerprints, run_id: null });
  const old = `${SITE}|performance.image_oversized|${SPARE}`, page = `${SITE}|seo.description_missing|/about/`;
  const m = buildHealthMemory({ days: [day('2026-12-22', [page]), day('2026-12-14', [old, page])], items: [{ type: 'knowledge.price_mismatch', severity: 'warning', resource: `${MENU}:Flat white`, human: 'x', next_action: 'y' }, { type: 'performance.image_oversized', severity: 'warning', resource: SPARE, human: 'x', next_action: 'y' }], live: true, todayIso: '2026-12-22' });
  eq('last week’s advice, kept under the photo’s id, is listed with no id', m.since.fixed.map((x) => [x.n, x.resources]), [[1, []]]);
  eq('a document’s item is called by its name, and an id alone by nothing', m.issues.map((x) => x.resources), [[], ['Flat white']]);
  ok('…so no raw id is left in what the owner reads', !RAW_ID.test(JSON.stringify([m.since, m.issues])), JSON.stringify([m.since, m.issues]));
}

// ═══ 6. the line on Files: only a file that goes out as it was uploaded can be too large ═══
{
  const file = (id, mime, bytes) => ({ id, storage_path: `${SITE}/${id}`, alt_text: 'Winter menu', mime, bytes, asset_status: 'approved' });
  const large = (rows, used) => assetHealth(rows, used).filter((f) => f.kind === 'oversized').map((f) => f.asset_id);
  eq('a photo of 9 MB, on a page or not, is not a large file', large([file(WALL, 'image/jpeg', 9 * MB), file(SPARE, 'image/webp', 9 * MB)], [WALL]), []);
  eq('a menu of 9 MB on the site is, one that isn’t on the site is not, nor is a small one', large([file(MENU, 'application/pdf', 9 * MB), file(TALL, 'application/pdf', 9 * MB), file(SPARE, 'application/pdf', MB)], [MENU, SPARE]), [MENU]);
  ok('…and it says what a visitor sees', /takes a while to open/i.test(assetHealth([file(MENU, 'application/pdf', 9 * MB)], [MENU]).find((f) => f.kind === 'oversized')?.detail || ''));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log(failed.map((f) => `  ✗ ${f}`).join('\n')); Deno.exit(1); }
