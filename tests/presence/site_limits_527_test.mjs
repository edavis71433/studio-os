// ── Builder item 527: size limits a real site reaches, said before they are reached ────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_limits_527_test.mjs
//
// The whole-product check of Nov 29 2026 ran the real publish code: page 21 was saved and then
// silently never published; post 51, review 13, question 21, service 81 or location 3 stopped the
// WHOLE site from publishing, with a message about "this template"; a site held 100 files. Now:
//   1  the numbers: 40 pages of its own, 200 updates, 200 services, 50 reviews, 60 questions and
//      500 files, in every template; two locations stay
//   2  the publish check: every case the review ran now publishes; a list over its new number is a
//      warning that says what comes off, never a blocker
//   3  the drawing: the pages a site saved are the pages it draws; a list over its number draws the
//      first ones (the newest updates), and the snapshot keeps every item
//   4  the refusals, through the real routes: page 41, question 61, review 51 and service 201 are
//      refused at save with a sentence (services in the trade's own words); a hidden item doesn't
//      count; an update is never refused; the upload past 500 files says so; GET /site carries
//      each list's number for the editor
// The database is fake_pgrst; the templates are the real ones. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-11-30T12:00:00.000Z';
const restoreClock = pinClock(NOW);
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const eq = (n, got, want) => { const g = JSON.stringify(got), x = JSON.stringify(want); ok(n, g === x, `got ${g}, want ${x}`); };
const plain = (s) => !/[—–]/.test(s) && !/this template/i.test(s);
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const P = '../../supabase/functions/presence';
const L = await import(`${P}/lib/site_limits.ts`);
const { validateSnapshot } = await import(`${P}/lib/manifest_validate.ts`);
const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
const { renderSnapshot, getTemplate } = await import(`${P}/lib/render.ts`);
const { duplicatePageInSettings } = await import(`${P}/lib/page_ops.ts`);
const { handleCollection, handleSettings } = await import(`${P}/routes/content.ts`);
const { handleMediaUpload } = await import(`${P}/routes/media.ts`);
const { handleGetSite } = await import(`${P}/routes/site.ts`);
const { svc } = await import(`${P}/lib/db.ts`);
const TEMPLATES = ['atelier', 'aurora', 'business-classic', 'editorial', 'harbor', 'meadow', 'restaurant-classic', 'slate'];
const manifest = getTemplate('business-classic', '1.0.0').manifest;

// ═══ 1. the numbers ═══
{
  eq('1: the defaults: 40 pages, 200 updates, 200 services, 50 reviews, 60 questions, 2 locations, 500 files',
    [L.PAGES_MAX, L.LIST_LIMITS.posts, L.LIST_LIMITS.offerings, L.LIST_LIMITS.testimonials, L.LIST_LIMITS.faqs, L.LIST_LIMITS.locations, L.LIST_LIMITS.media], [40, 200, 200, 50, 60, 2, 500]);
  const bad = TEMPLATES.filter((t) => { const m = getTemplate(t, '1.0.0').manifest; return ['posts', 'offerings', 'testimonials', 'faqs', 'locations', 'media'].some((k) => L.limitFor(m, k) !== L.LIST_LIMITS[k]); });
  ok('1: every template carries the same raised numbers', bad.length === 0, bad.join(', '));
  eq('1: the editor’s numbers, from one place', L.limitsFor(manifest), { pages: 40, posts: 200, offerings: 200, testimonials: 50, faqs: 60, locations: 2, media: 500 });
  ok('1: a manifest without a number falls back to the default', L.limitFor({ entities: {} }, 'faqs') === 60 && L.limitFor(null, 'media') === 500);
  ok('1: the count shows from 75% on', !L.nearLimit(29, 40) && L.nearLimit(30, 40) && L.nearLimit(40, 40) && L.countWords(38, 40, 'pages') === '38 of 40 pages' && L.countWords(1500, 2000, 'files') === '1,500 of 2,000 files');
  eq('1: the refusing sentence', L.fullSentence(40, 'pages of its own'), 'Your site holds up to 40 pages of its own. Remove one before adding another.');
}

// ═══ 2. the publish check ═══
const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => ({ day: d, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const base = () => ({
  identity: { business_name: 'Sample Law Office', description: 'A test.', phone: '555-0100', email: 'office@example.com', seo_title: 't', seo_description: 'd', booking_url: 'https://example.com' },
  locations: [{ address_line1: '1 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', timezone: 'America/Los_Angeles', hours }],
  settings: {}, offerings: [{ id: 'o1', name: 'Wills', category: 'Estate' }], testimonials: [], faqs: [{ id: 'f', question: 'q', answer: 'a' }], posts: [], redirects: [],
});
const snap = (content) => ({ content, content_contract_version: manifest.content_contract_version, template_slug: 'business-classic', template_version: '1.0.0', created_at: NOW });
const posts = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, title: 'Post ' + i, slug: 'post-' + i, body_md: 'Hello', published_at: new Date(Date.parse('2026-01-01T00:00:00Z') + i * 86_400_000).toISOString() }));
const check = (mut) => { const c = base(); mut(c); return validateSnapshot(snap(c), manifest); };
{
  const cases = {
    '51 posts': (c) => { c.posts = posts(51); },
    '13 reviews': (c) => { c.testimonials = Array.from({ length: 13 }, (_, i) => ({ id: 't' + i, quote: 'Great', author: 'A' + i })); },
    '21 questions': (c) => { c.faqs = Array.from({ length: 21 }, (_, i) => ({ id: 'f' + i, question: 'Q' + i, answer: 'A' })); },
    '81 services': (c) => { c.offerings = Array.from({ length: 81 }, (_, i) => ({ id: 'o' + i, name: 'Item ' + i, category: 'Mains' })); },
    '3 locations': (c) => { c.locations = [c.locations[0], { ...c.locations[0], label: 'Two' }, { ...c.locations[0], label: 'Three' }]; },
  };
  const stopped = Object.entries(cases).filter(([, m]) => !check(m).ok).map(([k]) => k);
  ok('2: every case the review ran now publishes (51 posts, 13 reviews, 21 questions, 81 services, 3 locations)', stopped.length === 0, stopped.join(', '));
  const over = check((c) => { c.posts = posts(205); c.faqs = Array.from({ length: 61 }, (_, i) => ({ id: 'f' + i, question: 'Q' + i, answer: 'A' })); c.offerings = Array.from({ length: 203 }, (_, i) => ({ id: 'o' + i, name: 'Item ' + i, category: 'Main' })); c.testimonials = Array.from({ length: 52 }, (_, i) => ({ id: 't' + i, quote: 'Great', author: 'A' + i })); c.locations = [c.locations[0], { ...c.locations[0], label: 'Two' }, { ...c.locations[0], label: 'Three' }]; });
  ok('2: over every new number it still publishes: no blocker', over.ok && !over.blockers.some((b) => /posts|faqs|offerings|testimonials|locations/.test(b.field)), JSON.stringify(over.blockers));
  const said = (field) => (over.warnings.find((w) => w.field === field) || {}).message || '';
  ok('2: …the updates warning says which show and what comes off', said('posts') === 'Your site shows the newest 200 of your 205 updates, so the oldest 5 come off it when you publish. Unpublish old ones you can let go, so you choose which stay.', said('posts'));
  ok('2: …services in the trade’s own words, and questions, reviews and locations too', /^Your Services page shows the first 200 of your 203 services\. The last 3 aren’t on the site/.test(said('offerings'))
    && /first 60 of your 61 questions/.test(said('faqs')) && /first 50 of your 52 reviews/.test(said('testimonials')) && said('locations') === 'Your site shows 2 locations. The other 1 isn’t on the site.', JSON.stringify(over.warnings.map((w) => w.message)));
  ok('2: no warning ever names "this template" or uses a dash for a word', over.warnings.every((w) => plain(w.message)));
}

// ═══ 3. the drawing ═══
const rowsFor = (settings, more = {}) => ({
  presence_identity: [{ business_name: 'Sample Office', description: 'A test business for a page count.', phone: '555-0100', email: 'office@example.com' }],
  presence_locations: [{ address_line1: '1 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', timezone: 'America/Los_Angeles', hours }],
  presence_offerings: [{ id: 'o1', name: 'A service', category: 'Main', sort_order: 1 }], presence_testimonials: [], presence_faqs: [], presence_posts: [],
  presence_media: [], presence_redirects: [], presence_settings: [settings], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [], ...more,
});
const opts = { templateSlug: 'business-classic', templateVersion: '1.0.0', now: NOW };
const ownPages = (n) => Array.from({ length: n }, (_, i) => ({ slug: `area-${i + 1}`, title: `Area ${i + 1}`, blocks: [{ type: 'richtext', title: `Area ${i + 1}`, body: 'Some words about this place and what we do there.' }] }));
const drawnOwn = (files) => Object.keys(files).filter((k) => /^area-\d+\/index\.html$/.test(k)).length;
{
  let b = buildSnapshot(rowsFor({ pages: ownPages(25) }), manifest, opts);
  let files = await quiet(() => renderSnapshot(b.snapshot, { baseUrl: 'https://example.test' }));
  ok('3: 25 pages saved are 25 pages drawn (page 21 was saved and then never published)', b.snapshot.content.settings.pages.length === 25 && drawnOwn(files) === 25 && 'area-21/index.html' in files);
  b = buildSnapshot(rowsFor({ pages: ownPages(41) }), manifest, opts);
  files = await quiet(() => renderSnapshot(b.snapshot, { baseUrl: 'https://example.test' }));
  ok('3: a site holds 40 pages of its own (the save refuses the 41st, below)', drawnOwn(files) === 40 && !('area-41/index.html' in files));

  const many = posts(205).map((p) => ({ ...p, status: 'published', updated_at: p.published_at }));
  b = buildSnapshot(rowsFor({}, { presence_posts: [...many].reverse() }), manifest, opts);
  files = await quiet(() => renderSnapshot(b.snapshot, { baseUrl: 'https://example.test' }));
  const postPages = Object.keys(files).filter((k) => /^updates\/post-\d+\/index\.html$/.test(k));
  ok('3: 205 updates: the site draws the newest 200, and the publish isn’t stopped', postPages.length === 200 && 'updates/post-204/index.html' in files && !('updates/post-4/index.html' in files) && 'updates/post-5/index.html' in files, String(postPages.length));
  ok('3: …and the version kept still holds all 205', b.snapshot.content.posts.length === 205);

  const faqs = Array.from({ length: 61 }, (_, i) => ({ id: `f${String(i).padStart(2, '0')}`, question: `Question number ${i}?`, answer: 'An answer.', sort_order: i }));
  b = buildSnapshot(rowsFor({}, { presence_faqs: faqs }), manifest, opts);
  files = await quiet(() => renderSnapshot(b.snapshot, { baseUrl: 'https://example.test' }));
  const faqPage = String(files['faq/index.html'] || '');
  ok('3: 61 questions: the Questions page shows the first 60', faqPage.includes('Question number 59?') && !faqPage.includes('Question number 60?'));

  const c = { ...base(), posts: posts(203) };
  const cut = L.withinLimits(c, manifest);
  ok('3: the cut never changes the snapshot it was given', c.posts.length === 203 && cut.posts.length === 200 && cut !== c);
  const small = base();
  ok('3: nothing over: the very same content, so every other site draws byte for byte as before', L.withinLimits(small, manifest) === small);
}

// ═══ 4. the refusals, through the real routes ═══
const SITE = { id: '11111111-1111-4111-8111-111111111111', template_slug: 'business-classic', template_version: '1.0.0', status: 'live', edition: 'presence', custom_domain: null, netlify_site_id: 'nf-1', last_published_at: NOW };
const principal = { kind: 'staff', userId: '22222222-2222-4222-8222-222222222222', email: 'owner@studio.test', jwt: 'x', requestId: 't' };
const sdb = (path, init) => svc(path, init);
const req = (method, body) => new Request('https://fn.test/x', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const rows = (table, n, over = {}) => Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), site_id: SITE.id, deleted_at: null, is_visible: true, sort_order: i, ...over }));
{
  db.reset({ presence_faqs: rows('faqs', 60, { question: 'Q', answer: 'A' }), presence_settings: [{ site_id: SITE.id, industry_key: 'restaurant' }] });
  let r = await quiet(() => handleCollection(req('POST', { question: 'One more?', answer: 'Yes.' }), sdb, SITE, principal, 'faqs', null, {}));
  let body = await r.json();
  ok('4: question 61 is refused at save, with a sentence', r.status === 422 && body.error === 'list_full' && body.message === 'Your site holds up to 60 questions. Remove one before adding another.' && plain(body.message), JSON.stringify(body));
  db.tables.presence_faqs[0].is_visible = false; db.tables.presence_faqs[1].deleted_at = NOW;
  r = await quiet(() => handleCollection(req('POST', { question: 'One more?', answer: 'Yes.' }), sdb, SITE, principal, 'faqs', null, {}));
  ok('4: a hidden or deleted question doesn’t count against it', r.status === 201, String(r.status));
  r = await quiet(() => handleCollection(req('POST', { question: 'Hidden one?', answer: 'Yes.', is_visible: false }), sdb, SITE, principal, 'faqs', null, {}));
  ok('4: …and one added hidden is never refused', r.status === 201, String(r.status));

  db.reset({ presence_testimonials: rows('t', 50, { quote: 'Great', author: 'A' }) });
  r = await quiet(() => handleCollection(req('POST', { quote: 'Lovely', author: 'B' }), sdb, SITE, principal, 'testimonials', null, {}));
  body = await r.json();
  ok('4: review 51 is refused with a sentence', r.status === 422 && body.message === 'Your site holds up to 50 reviews. Remove one before adding another.', JSON.stringify(body));

  db.reset({ presence_offerings: rows('o', 200, { name: 'Dish', category: 'Mains' }), presence_settings: [{ site_id: SITE.id, industry_key: 'restaurant' }] });
  r = await quiet(() => handleCollection(req('POST', { name: 'One more', category: 'Mains' }), sdb, SITE, principal, 'offerings', null, {}));
  body = await r.json();
  ok('4: service 201 is refused in the trade’s own words (a restaurant’s menu items)', r.status === 422 && body.message === 'Your site holds up to 200 menu items. Remove one before adding another.', JSON.stringify(body));

  db.reset({ presence_posts: rows('p', 250, { title: 'T', slug: 's', status: 'published', body_md: 'x' }) });
  r = await quiet(() => handleCollection(req('POST', { title: 'Another', slug: 'another', status: 'draft' }), sdb, SITE, principal, 'posts', null, {}));
  ok('4: an update is never refused (the site shows the newest ones, and says so)', r.status === 201, String(r.status));

  db.reset({ presence_settings: [{ site_id: SITE.id, pages: ownPages(40) }] });
  r = await quiet(() => handleSettings(req('PUT', { pages: ownPages(41) }), sdb, SITE, principal, {}));
  body = await r.json();
  ok('4: page 41 is refused at save, with a sentence', r.status >= 400 && r.status < 500 && JSON.stringify(body).includes('Your site holds up to 40 pages of its own. Remove one before adding another.'), JSON.stringify(body));
  r = await quiet(() => handleSettings(req('PUT', { pages: ownPages(40) }), sdb, SITE, principal, {}));
  ok('4: …and page 40 saves', r.status === 200, String(r.status));
  const dup = duplicatePageInSettings({ blocks: [], pages: ownPages(40) }, 'area-1');
  ok('4: Duplicate page says the same sentence at 40', dup.error === 'page_limit' && dup.message === 'Your site holds up to 40 pages of its own. Remove one before adding another.', JSON.stringify(dup));
  ok('4: …and duplicates at 39', !('error' in duplicatePageInSettings({ blocks: [], pages: ownPages(39) }, 'area-1')));

  db.reset({ presence_media: rows('m', 500, { bytes: 1000, mime: 'image/png' }) });
  r = await quiet(() => handleMediaUpload(req('POST', { mime: 'image/png', bytes: 1000, alt_text: 'x' }), SITE, principal, {}));
  body = await r.json();
  ok('4: the upload past 500 files says so in a sentence', r.status === 422 && body.message === 'Your site holds up to 500 files. Delete some you aren’t using, then add this one.' && plain(body.message), JSON.stringify(body));

  db.reset({ presence_sites: [{ ...SITE }], presence_identity: [{ site_id: SITE.id, business_name: 'Sample Office' }] });
  r = await quiet(() => handleGetSite(sdb, SITE, {}));
  body = await r.json();
  eq('4: GET /site carries each list’s number, for the editor’s counts', body.data && body.data.limits, { pages: 40, posts: 200, offerings: 200, testimonials: 50, faqs: 60, locations: 2, media: 500 });
}

restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.n).join(' | ')); Deno.exit(1); }
