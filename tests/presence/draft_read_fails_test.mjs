// ── Round eight (Dec 13 review): a draft read that fails stops the publish ─────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/draft_read_fails_test.mjs
// L08 #1: the draft is read with eleven reads side by side, and each turned a refused read into
// "no rows". One slow moment on the settings read and a publish went live with no sections, no
// pages of its own and no menu; on the offerings read, an empty menu. The photo read did the same
// to every photo. Now a read that fails stops the snapshot, the publish and the preview, and the
// server answers 503 "try again". Only the two tables that may not exist yet (reviews, Google
// reviews) may read as empty, and only when the database says the table isn't there.
// 02 #2: a photo with no focus point was given the top-left corner (Number(null) is 0).
// L08 #2: hiding more than 32 pages from Google un-hid the rest.
// Drives the real index.ts (std's serve() handed a fake listener, as draft_version_reads_test
// does) and the real serializer. Fake names only.
import { pinClock } from './clock.mjs';
pinClock('2026-12-13T18:00:00Z');   // the fixtures hold dates, and the publish reads the clock
Deno.env.set('SUPABASE_URL', 'http://stub.local');
Deno.env.set('SERVICE_ROLE_KEY', 'SERVICE-KEY');
Deno.env.set('SUPABASE_ANON_KEY', 'ANON-KEY');
Deno.env.delete('RESEND_API_KEY');
Deno.env.delete('OPS_ALERT_EMAIL');
Deno.env.delete('NETLIFY_AUTH_TOKEN');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = uuid('a');
const OWNER = { id: uuid('3'), email: 'owner@example.com' };
const site = { id: SITE, client_id: 'client-a', status: 'draft', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const LIB = hex(6, 1);
const MEDIA = [0, 1, 2].map((i) => hex(1, i));
const OFFER = [0, 1, 2].map((i) => hex(2, i));

let T;
function reset() {
  T = {
    presence_sites: [{ ...site }],
    presence_entitlements: [{ client_id: 'client-a', product: 'presence', plan: 'presence', status: 'active' }],
    clients: [{ id: 'row-a', email: OWNER.email, tenant_id: 'tenant-1', name: 'Account' }],
    contacts: [], memberships: [], presence_site_members: [],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: 'Good food', description: 'A neighbourhood cafe.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: hex(7, 1), site_id: SITE, address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours_mode: 'always', hours: [], holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
    presence_offerings: OFFER.map((id, i) => ({ id, site_id: SITE, name: `Dish ${i}`, category: 'Mains', description: '', price_text: '$9', media_id: MEDIA[i], is_visible: true, sort_order: i, deleted_at: null, created_at: '2026-01-01T00:00:00Z' })),
    presence_testimonials: [{ id: hex(3, 1), site_id: SITE, quote: 'Lovely', author: 'Sam', source: '', is_visible: true, sort_order: 0, deleted_at: null }],
    presence_faqs: [{ id: hex(4, 1), site_id: SITE, question: 'Parking?', answer: 'Yes', is_visible: true, sort_order: 0, deleted_at: null }],
    presence_posts: [{ id: hex(5, 1), site_id: SITE, title: 'News', slug: 'news', body_md: 'Hello', excerpt: '', hero_media_id: MEDIA[1], status: 'published', published_at: '2026-02-01T00:00:00Z', noindex: false, tags: [], deleted_at: null }],
    presence_media: MEDIA.map((id, i) => ({ id, site_id: SITE, storage_path: `${SITE}/photo-${i}.jpg`, alt_text: `Photo ${i}`, mime: 'image/jpeg', width: 1600, height: 1000, focal_x: null, focal_y: null, deleted_at: null, trashed_at: null })),
    presence_redirects: [{ site_id: SITE, from_path: '/old/', to_path: '/menu/' }],
    presence_settings: [{ site_id: SITE, category_order: [], announcement_text: 'Open late', nav: null,
      blocks: [{ id: 'pic-1', type: 'image', title: 'Welcome', image_id: MEDIA[0], caption: 'Our room' }, { type: 'linked', ref: LIB }, { id: 'text-1', type: 'richtext', body: 'We cook.' }],
      pages: [{ slug: 'menu', title: 'Menu', blocks: [{ type: 'linked', ref: LIB }] }, { slug: 'about-us', title: 'About us', blocks: [{ type: 'richtext', body: 'Since 2010.' }] }] }],
    presence_dev_customizations: [{ site_id: SITE, theme_tokens: {}, custom_css: '.hero{color:red}', custom_html: '' }],
    presence_reviews: [{ site_id: SITE, reviewer_name: 'Ann', rating: 5, body: 'Great', owner_reply: '', status: 'approved', approved_at: '2026-03-01T00:00:00Z', created_at: '2026-03-01T00:00:00Z' }],
    presence_google_reviews: [],
    presence_content_library: [{ id: LIB, site_id: SITE, name: 'Opening hours', kind: 'section', payload: { type: 'richtext', body: 'Open every day.' } }],
    presence_change_events: [], presence_publishes: [], presence_snapshots: [], presence_launches: [],
  };
}

// How a read goes wrong: `refuse` answers the service role's reads of a table with a 503, as
// PostgREST does on a busy moment; `missing` answers 404 PGRST205, as it does before the
// table's migration.
let refuse = new Set(), missing = new Set(), writes = [];
function listOf(v) { return v.slice(v.indexOf('(') + 1, -1).split(',').map((s) => s.replace(/^"|"$/g, '')); }
function matches(row, params) {
  for (const [k, v] of params.entries()) {
    if (['select', 'limit', 'order', 'on_conflict', 'offset', 'or'].includes(k)) continue;
    if (v.startsWith('eq.') && String(row[k]) !== v.slice(3)) return false;
    if (v.startsWith('in.') && !listOf(v).includes(String(row[k]))) return false;
    if (v === 'is.null' && row[k] != null) return false;
    if (v === 'not.is.null' && row[k] == null) return false;
    if (v === 'is.true' && row[k] !== true) return false;
  }
  return true;
}
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const headers = new Headers(init.headers);
  const reply = (body, status = 200) => new Response(body === null ? '' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const token = (headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (u.pathname === '/auth/v1/user') return token === 'jwt-owner' ? reply({ email_confirmed_at: '2026-01-01T00:00:00Z', ...OWNER }) : reply({}, 401);
  if (!u.pathname.startsWith('/rest/v1/')) return new Response('', { status: 404 });
  const table = u.pathname.replace('/rest/v1/', '');
  const method = (init.method || 'GET').toUpperCase();
  const role = token === 'SERVICE-KEY' ? 'service' : 'user';
  const body = init.body ? JSON.parse(init.body) : null;
  if (method !== 'GET' && method !== 'HEAD') writes.push(table);
  if (missing.has(table)) return reply({ code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${table}' in the schema cache` }, 404);
  if (method === 'GET' && role === 'service' && refuse.has(table)) return reply({ code: '57014', message: 'canceling statement due to statement timeout' }, 503);
  const visible = (r) => role === 'service' || (table === 'presence_sites' ? r.id : r.site_id) === SITE;
  const rows = () => (T[table] ||= []).filter((r) => visible(r) && matches(r, u.searchParams));
  if (method === 'GET') { const lim = Number(u.searchParams.get('limit')); const r = rows(); return reply(lim ? r.slice(0, lim) : r); }
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${rows().length}` } });
  if (method === 'PATCH') { const hit = rows(); hit.forEach((r) => Object.assign(r, body)); return reply(hit); }
  if (method === 'DELETE') { T[table] = (T[table] ||= []).filter((r) => !(visible(r) && matches(r, u.searchParams))); return reply([]); }
  if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body];
    const made = list.map((b) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...b }));
    (T[table] ||= []).push(...made);
    return (headers.get('Prefer') || '').includes('return=representation') ? reply(made, 201) : reply(null, 201);
  }
  return reply([]);
};

/* ── the real index.ts, with std's serve() handed a fake listener: no socket opens ── */
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((res) => { if (queue.length) res(queue.shift()); else wake = res; }), close() {} });
await import('../../supabase/functions/presence/index.ts');
const S = await import('../../supabase/functions/presence/lib/serializer.ts');
const { getTemplate } = await import('../../supabase/functions/presence/lib/render.ts');
const manifest = getTemplate(site.template_slug, site.template_version).manifest;
const OPTS = { templateSlug: site.template_slug, templateVersion: site.template_version, now: '2026-12-13T18:00:00.000Z' };

function send(request) {
  return new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
}
async function call(method, route, body) {
  const headers = { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' };
  const res = await send(new Request(`http://stub.local/functions/v1/presence${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  let j = null; try { j = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, json: j, text };
}
/** How a promise ended: 'ReadFailed' when it was refused with the read error, else what it was. */
const ending = (p) => p.then(() => 'resolved', (e) => (e && e.name) || String(e));

// ═══ 1. Publish: a refused read stops it, with words that say try again ═══════════════════
{
  reset(); refuse = new Set(['presence_settings']); missing = new Set(); writes = [];
  const r = await call('POST', '/publish', {});
  ok('publish, settings read refused: the server answers 502 "try again" (not 503, which pages read as "not switched on")', r.status === 502, `${r.status} ${r.text.slice(0, 160)}`);
  ok('publish, settings read refused: it says the read failed and to try again', r.json?.error === 'read_failed' && /try again/i.test(String(r.json?.message || '')), r.text.slice(0, 200));
  ok('publish, settings read refused: no version is saved and nothing is sent to the host', !writes.includes('presence_snapshots') && !writes.includes('presence_publishes'), JSON.stringify(writes));
  ok('publish, settings read refused: the answer is not counted as a crash of the server', !writes.includes('ops_errors'), JSON.stringify(writes));
}
{
  reset(); refuse = new Set(['presence_offerings']); writes = [];
  const r = await call('POST', '/publish', {});
  ok('publish, menu read refused: 502, and no version saved', r.status === 502 && !writes.includes('presence_snapshots'), `${r.status} ${JSON.stringify(writes)}`);
}
{
  reset(); refuse = new Set(['presence_media']); writes = [];
  const r = await call('POST', '/publish', {});
  ok('publish, photo read refused: 502, and no version saved', r.status === 502 && !writes.includes('presence_snapshots'), `${r.status} ${JSON.stringify(writes)}`);
}
{
  reset(); refuse = new Set(['presence_offerings']); writes = [];
  const r = await call('GET', '/preview');
  ok('preview, menu read refused: 502, not a page with an empty menu', r.status === 502 && r.json?.error === 'read_failed', `${r.status} ${r.text.slice(0, 120)}`);
}
{
  reset(); refuse = new Set(); missing = new Set(); writes = [];
  const r = await call('GET', '/preview');
  ok('preview, every read working: the page draws (the stop is only for a failed read)', r.status === 200 && r.text.includes('Dish 1'), `${r.status} ${r.text.slice(0, 120)}`);
  // 02 #2, as a visitor sees it: no photo here has a focus point, so none is drawn from its corner
  ok('preview: photos with no focus point are not drawn from their top-left corner (was: object-position:0% 0% on each)', r.status === 200 && !/object-position:\s*0%\s+0%/.test(r.text) && /<img[^>]+\/img\//.test(r.text), (r.text.match(/object-position:[^;"]*/g) || []).slice(0, 3).join(' | '));
}

// ═══ 2. The draft reader itself: every table it needs ══════════════════════════════════════
const NEEDED = ['presence_identity', 'presence_locations', 'presence_offerings', 'presence_testimonials', 'presence_faqs', 'presence_posts', 'presence_redirects', 'presence_settings', 'presence_dev_customizations', 'presence_media', 'presence_content_library'];
for (const table of NEEDED) {
  reset(); refuse = new Set([table]); missing = new Set();
  ok(`draft read: ${table.replace('presence_', '')} refused stops the read (was: read as empty)`, await ending(S.readDraftRows(SITE)) === 'ReadFailed');
}
{
  reset(); refuse = new Set(['presence_reviews']); missing = new Set();
  ok('draft read: approved reviews refused stops it too (the reviews wall would leave the live site)', await ending(S.readDraftRows(SITE)) === 'ReadFailed');
  reset(); refuse = new Set(['presence_google_reviews']);
  ok('draft read: the Google reviews tick refused stops it too', await ending(S.readDraftRows(SITE)) === 'ReadFailed');
}
{
  reset(); refuse = new Set(); missing = new Set(['presence_reviews', 'presence_google_reviews']);
  let rows = null; try { rows = await S.readDraftRows(SITE); } catch (e) { rows = String(e); }
  ok('draft read: before their migrations the two optional tables read as none, and the rest is read', typeof rows === 'object' && rows.presence_reviews?.length === 0 && rows.presence_google_reviews?.length === 0 && rows.presence_settings?.length === 1 && rows.presence_offerings?.length === 3, String(rows).slice(0, 120));
  reset(); missing = new Set(['presence_settings']);
  ok('draft read: a table the draft needs that answers "not there" stops it (only the two optional ones may)', await ending(S.readDraftRows(SITE)) === 'ReadFailed');
}
{
  reset(); refuse = new Set(); missing = new Set();
  const prev = await S.readDraftRows(SITE);
  refuse = new Set(['presence_settings']);
  ok('draft read: reading again only what a save moved, a refused read stops it (was: the empty row kept as the remembered copy)', await ending(S.readDraftRows(SITE, prev, new Set(['presence_settings']))) === 'ReadFailed');
  refuse = new Set();
  const again = await S.readDraftRows(SITE, prev, new Set(['presence_settings']));
  ok('draft read: once the database answers again the same read works', again.presence_settings?.length === 1);
}
{
  reset(); refuse = new Set(['presence_settings']); missing = new Set();
  ok('serializeDraft: a refused read stops the snapshot (was: a snapshot with 0 sections and no pages)', await ending(S.serializeDraft(SITE, manifest, OPTS)) === 'ReadFailed');
  reset(); refuse = new Set(['presence_media']);
  ok('readMediaByIds: a refused photo read stops it (was: no photos)', await ending(S.readMediaByIds(SITE, MEDIA)) === 'ReadFailed');
}

// ═══ 3. One section drawn on the canvas ════════════════════════════════════════════════════
{
  const blocks = [{ id: 'pic-1', type: 'image', title: 'Welcome', image_id: MEDIA[0], caption: 'Our room' }, { id: 'rw', type: 'reviews_wall', title: 'Reviews' }];
  reset(); refuse = new Set(['presence_media']); missing = new Set();
  ok('one section: a refused photo read stops the drawing (was: drawn without its photo)', await ending(S.draftSectionHtml(SITE, manifest, blocks, 0, OPTS.now)) === 'ReadFailed');
  reset(); refuse = new Set(['presence_reviews']);
  ok('one section: a refused reviews read stops it', await ending(S.draftSectionHtml(SITE, manifest, blocks, 1, OPTS.now)) === 'ReadFailed');
  reset(); refuse = new Set(); missing = new Set(['presence_reviews', 'presence_google_reviews']);
  let html = ''; try { html = (await S.draftSectionHtml(SITE, manifest, blocks, 0, OPTS.now)).html; } catch (e) { html = 'threw ' + e; }
  ok('one section: with the optional tables not there yet it still draws', html.includes('Welcome'), html.slice(0, 120));
}

// ═══ 4. 02 #2: a photo with no focus point is drawn from its middle ═════════════════════════
{
  reset(); refuse = new Set(); missing = new Set();
  const rows = await S.readDraftRows(SITE);
  const { snapshot } = S.buildSnapshot(rows, manifest, OPTS);
  const dish = snapshot.content.offerings.find((o) => o.id === OFFER[0]);
  ok('focus point: a photo whose focus was never set has none (was: 0, 0, the top-left corner)', dish?.media && !('focal' in dish.media), JSON.stringify(dish?.media?.focal));
  const pic = snapshot.content.settings.blocks.find((b) => b.type === 'image');
  ok('focus point: the same in a section', !!pic && JSON.stringify(pic).indexOf('"focal"') === -1, JSON.stringify(pic || null).slice(0, 200));
  rows.presence_media = rows.presence_media.map((m, i) => i === 0 ? { ...m, focal_x: 30, focal_y: 70 } : i === 1 ? { ...m, focal_x: 0, focal_y: 0 } : { ...m, focal_x: 40, focal_y: null });
  const set = S.buildSnapshot(rows, manifest, OPTS).snapshot;
  const byMedia = (id) => set.content.offerings.find((o) => o.id === id)?.media;
  ok('focus point: one the owner set is kept', JSON.stringify(byMedia(OFFER[0])?.focal) === JSON.stringify({ x: 30, y: 70 }), JSON.stringify(byMedia(OFFER[0])?.focal));
  ok('focus point: a corner the owner chose on purpose (0, 0) is kept', JSON.stringify(byMedia(OFFER[1])?.focal) === JSON.stringify({ x: 0, y: 0 }), JSON.stringify(byMedia(OFFER[1])?.focal));
  ok('focus point: half of one (y not set) is none', byMedia(OFFER[2]) && !('focal' in byMedia(OFFER[2])), JSON.stringify(byMedia(OFFER[2])?.focal));
}

// ═══ 5. L08 #2: every page the owner hid stays hidden ═════════════════════════════════════
{
  reset();
  const rows = await S.readDraftRows(SITE);
  const pages = Array.from({ length: 40 }, (_, i) => ({ slug: `p${i + 1}`, title: `Page ${i + 1}`, blocks: [{ type: 'richtext', body: `Words ${i + 1}.` }] }));
  // keys left behind by deleted pages come first, as they do in a list that grew over time
  const keys = [...Array.from({ length: 12 }, (_, i) => `page:gone-${i}`), 'about', 'faq', ...pages.map((p) => `page:${p.slug}`)];
  rows.presence_settings = [{ ...rows.presence_settings[0], pages, pages_noindex: keys }];
  const hidden = S.buildSnapshot(rows, manifest, OPTS).snapshot.content.settings.pages_noindex;
  const lost = pages.filter((p) => !hidden.includes(`page:${p.slug}`)).map((p) => p.slug);
  ok('hidden pages: 40 pages hidden, with 12 keys left from deleted pages, all 40 stay hidden (was: 32 keys kept, the rest back on Google)', lost.length === 0, `came back: ${lost.join(',')}`);
  ok('hidden pages: the built-in pages hidden stay hidden', hidden.includes('about') && hidden.includes('faq'));
  ok('hidden pages: past the room, keys that name no page are the ones left out', hidden.every((k) => !k.startsWith('page:gone-')), hidden.filter((k) => k.startsWith('page:gone-')).join(','));
  const whole = [...Array.from({ length: 6 }, (_, i) => `page:gone-${i}`), 'about', 'faq', ...pages.map((p) => `page:${p.slug}`)];
  rows.presence_settings = [{ ...rows.presence_settings[0], pages, pages_noindex: whole }];
  ok('hidden pages: 48 keys fit and are all kept', S.buildSnapshot(rows, manifest, OPTS).snapshot.content.settings.pages_noindex.length === 48);
  const few = ['about', 'page:p1', 'page:gone-1'];
  rows.presence_settings = [{ ...rows.presence_settings[0], pages_noindex: few }];
  ok('hidden pages: a list that fits is kept as it was, to the byte (no change for sites today)', JSON.stringify(S.buildSnapshot(rows, manifest, OPTS).snapshot.content.settings.pages_noindex) === JSON.stringify(few));
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
Deno.exit(0);
