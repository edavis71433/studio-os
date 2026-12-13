// ── Round eight (Dec 13 review, L05 #4): Bring back to draft brings everything back, or says it stopped ──
//   deno run --allow-read --allow-env --allow-net tests/presence/restore_honest_test.mjs
// lib/draft_writer.ts applySnapshotToDraft puts a kept version into the draft. It wrote back a fixed
// list of Business details that left out the emergency line, the opening's second line and the
// booking button's words (items 469 and 619), so "The version from Dec 3 is now in your draft" kept
// today's words for those three. A post that failed to write was skipped without a word, and the
// newer post holding its address was then stepped back to a draft, so the Updates page lost both.
// Hiding what the version lacks, stepping posts back and restoring the style layer were never
// checked, and the reads they rest on were taken as "nothing there"; the answer was still "ok". A
// version kept without its photo list read the library a page at a time and took a page that
// failed as "these photos are gone", leaving them off. Now every one of those is the part-way stop
// steps 3 to 6 already were, with the safety copy named to put the draft back from, and a read that
// fails before the safety copy stops with the draft unchanged.
// Drives the real applySnapshotToDraft against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
// a refused read of one exact query, as PostgREST answers a busy moment
const pg = globalThis.fetch;
let refuseRead = null;
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url));
  if (refuseRead && (init.method || 'GET').toUpperCase() === 'GET' && decodeURIComponent(u.pathname + u.search).includes(refuseRead)) return Promise.resolve(new Response(JSON.stringify({ message: 'busy' }), { status: 503 }));
  return pg(url, init);
};
const W = await import('../../supabase/functions/presence/lib/draft_writer.ts');
const { variantPath } = await import('../../supabase/functions/presence/lib/serializer.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex(1, 1), PHOTO = hex(2, 1), DISH = hex(3, 1), DISH_NEW = hex(3, 2), POST_OLD = hex(4, 1), POST_NEW = hex(4, 2);
const site = { id: SITE, client_id: 'c1', status: 'live', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const studio = { kind: 'staff', userId: 'u1', email: 'studio@example.test' };

// today's draft: the three Business details set, a newer dish and a newer post
const today = () => ({
  presence_identity: [{ site_id: SITE, business_name: 'Maple Bakery', phone: '555-0100', email: '', tagline: 'Today', description: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '', short_description: '', emergency_line: 'Call us any time, day or night', opening_more: 'Fresh bread every morning', booking_label: 'Book a table now' }],
  presence_locations: [{ id: hex(5, 1), site_id: SITE, address_line1: '1 Sample Way', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], created_at: '2026-01-01T00:00:00Z' }],
  presence_offerings: [{ id: DISH, site_id: SITE, name: 'Old dish', category: 'Mains', is_visible: true, deleted_at: null, sort_order: 0 }, { id: DISH_NEW, site_id: SITE, name: 'New dish', category: 'Mains', is_visible: true, deleted_at: null, sort_order: 1 }],
  presence_testimonials: [], presence_faqs: [],
  presence_posts: [{ id: POST_NEW, site_id: SITE, title: 'Holiday hours', slug: 'news', body_md: 'New', status: 'published', published_at: '2026-12-01T00:00:00Z', deleted_at: null }],
  presence_media: [{ id: PHOTO, site_id: SITE, storage_path: `${SITE}/bread.jpg`, alt_text: 'Bread', mime: 'image/jpeg', width: 1200, height: 800, deleted_at: null, trashed_at: null }],
  presence_settings: [{ site_id: SITE, blocks: [], pages: [] }],
  presence_dev_customizations: [{ site_id: SITE, theme_tokens: { accent: '#225588' }, custom_css: '', custom_html: '' }],
  presence_redirects: [], presence_reviews: [], presence_google_reviews: [], presence_content_library: [],
  presence_snapshots: [], presence_change_events: [],
});
// the version from Dec 3: no emergency line, no second opening line, no booking words; one dish, one
// post whose address today's newer post now holds
const photoRef = { alt: 'Bread', variants: { w400: variantPath(`${SITE}/bread.jpg`, 400), w800: variantPath(`${SITE}/bread.jpg`, 800) } };
const version = (withManifest = true) => ({
  content: {
    identity: { business_name: 'Maple Bakery', description: '', phone: '555-0100', email: '', tagline: 'Then', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' },
    locations: [{ address_line1: '1 Sample Way', address_line2: '', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' }],
    settings: { category_order: [], industry: 'generic', hero_layout: '', nav_style: '', sections: { hidden: [], order: [] }, blocks: [{ type: 'richtext', body: 'Then.' }], footer: { hours: true, social: true }, pages_noindex: [], page_seo: {}, logo: null, og_image: null, cover: null },
    offerings: [{ id: DISH, name: 'Old dish', category: 'Mains', description: '', price_text: '$9', media: photoRef, sort_order: 0 }],
    testimonials: [], faqs: [],
    posts: [{ id: POST_OLD, title: 'Our news', slug: 'news', body_md: 'Old', excerpt: '', hero: null, published_at: '2026-11-01T00:00:00Z', noindex: false, tags: [] }],
    redirects: [],
  },
  media_manifest: withManifest ? [{ media_id: PHOTO, storage_path: `${SITE}/bread.jpg`, variants: [{ output_path: photoRef.variants.w400 }, { output_path: photoRef.variants.w800 }] }] : [],
  content_contract_version: 1, template_slug: 'restaurant-classic', template_version: '1.0.0',
  dev_customization: { theme_tokens: { accent: '#aa3300' }, custom_css: '', custom_html: '' },
});
const restore = (snap = version()) => quiet(() => W.applySnapshotToDraft(site, snap, studio, 'Brought the version from Dec 3 into the draft', null, { settings: true }));
const ident = () => db.tables.presence_identity[0];
const post = (id) => db.tables.presence_posts.find((p) => p.id === id);

// ═══ 1. the three Business details come back as the version had them ═══
{
  db.reset(today()); refuseRead = null;
  const r = await restore();
  ok('a clean restore answers ok', r.ok === true, JSON.stringify(r));
  ok('the emergency line, the second opening line and the booking words are the version\'s (was: today\'s words kept)', ident().emergency_line === '' && ident().opening_more === '' && ident().booking_label === '', JSON.stringify({ e: ident().emergency_line, o: ident().opening_more, b: ident().booking_label }));
  const v = version(); Object.assign(v.content.identity, { emergency_line: 'Burst pipe? Call now', opening_more: 'Since 1990', booking_label: 'Reserve' });
  db.reset(today());
  await restore(v);
  ok('a version that had them brings them back', ident().emergency_line === 'Burst pipe? Call now' && ident().opening_more === 'Since 1990' && ident().booking_label === 'Reserve', JSON.stringify(ident()));
}
// ═══ 2. a post that can't come back stops it, before any newer post is stepped back ═══
{
  db.reset(today()); refuseRead = null;
  db.failMethod.set('presence_posts', 'POST');   // e.g. its address is held by today's newer post
  const r = await restore();
  db.failMethod.delete('presence_posts');
  ok('a post that fails to write: the restore says it stopped part-way (was: ok)', r.ok === false && r.partial === true && !!r.safety_snapshot_id, JSON.stringify(r));
  ok('…and today\'s newer post is still published (was: stepped back to a draft, so the Updates page lost both)', post(POST_NEW)?.status === 'published', post(POST_NEW)?.status);
}
// ═══ 3. hiding, stepping back and the style layer are checked ═══
for (const [label, setUp] of [
  ['hiding a dish the version lacks fails', () => db.failMethod.set('presence_offerings', 'PATCH')],
  ['the read of which dishes are showing fails', () => { refuseRead = `presence_offerings?site_id=eq.${SITE}&deleted_at=is.null&is_visible=is.true&select=id`; }],
  ['the read of which posts are published fails', () => { refuseRead = `presence_posts?site_id=eq.${SITE}&deleted_at=is.null&status=eq.published&select=id`; }],
  ['stepping a newer post back fails', () => db.failMethod.set('presence_posts', 'PATCH')],
  ['bringing back the style layer fails', () => db.failMethod.set('presence_dev_customizations', 'POST')],
]) {
  db.reset(today()); refuseRead = null;
  setUp();
  const r = await restore();
  db.failMethod.clear(); refuseRead = null;
  ok(`${label}: it says it stopped part-way and names the safety copy (was: ok)`, r.ok === false && r.partial === true && !!r.safety_snapshot_id, JSON.stringify(r));
}
// ═══ 4. a version kept without its photo list: a library page that fails is not "these photos are gone" ═══
{
  db.reset(today()); refuseRead = `presence_media?site_id=eq.${SITE}&deleted_at=is.null&select=id,storage_path,alt_text`;
  const r = await restore(version(false));
  refuseRead = null;
  ok('library read fails: the restore stops with the draft unchanged (was: the dish\'s photo called gone and left off)', r.ok === false && !r.partial, JSON.stringify(r));
  ok('…nothing was written: today\'s newer dish is still showing and the tagline is today\'s', db.tables.presence_offerings.find((o) => o.id === DISH_NEW)?.is_visible === true && ident().tagline === 'Today');
  db.reset(today());
  const r2 = await restore(version(false));
  ok('library read works: the photo comes back with the dish', r2.ok === true && db.tables.presence_offerings.find((o) => o.id === DISH)?.media_id === PHOTO, JSON.stringify(db.tables.presence_offerings.find((o) => o.id === DISH)));
}
// ═══ 5. the version's own read ═══
{
  db.reset({ ...today(), presence_snapshots: [{ id: hex(9, 1), site_id: SITE, ...version() }] });
  refuseRead = `presence_snapshots?id=eq.${hex(9, 1)}`;
  const got = await quiet(() => W.snapshotForRestore(SITE, hex(9, 1)).then(() => 'resolved', (e) => e?.name || String(e)));
  refuseRead = null;
  ok('reading the version fails: it stops with "try again" (was: "That version is no longer restorable")', got === 'ReadFailed', got);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
