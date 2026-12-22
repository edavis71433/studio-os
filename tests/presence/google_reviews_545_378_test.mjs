// ── Google reviews on the site (builder item 545) and replies to them (builder item 378) ───
// The owner ticks which Google reviews show on the reviews wall; each is kept only as a short-lived
// copy read from Google (Google's terms for the listing connection: 30 days at most, never changed
// or combined), the live wall asks for them, and the stars never join the site's own average or its
// search markup. Under each Google review the Reviews page has a Reply box, sent to Google only when
// Send is pressed, and a studio replying for a business must say the business asked.
// Nothing reaches Google: a stand-in answers only the documented v4 paths (the Review shape is the
// published one), and the database is the in-memory PostgREST. All names are made up.
//   deno run --allow-read --allow-env --allow-net tests/presence/google_reviews_545_378_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('CONNECTION_ENC_KEY', 'a-long-enough-key-for-the-tests-0123456789');
Deno.env.set('CONNECTED_GOOGLE_BUSINESS_PROFILE_CLIENT_ID', 'cid');
Deno.env.set('CONNECTED_GOOGLE_BUSINESS_PROFILE_CLIENT_SECRET', 'sec');
const db = installFakePostgrest();
const restoreClock = pinClock('2026-12-12T20:00:00Z');   // the fixtures hold dates (builder item 421): the whole run is at Dec 12, 8 pm UTC
// the limiter counts for real here (the in-memory database would always say yes)
const pg = globalThis.fetch;
let rate = {};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname === '/rest/v1/rpc/rate_hit') { const b = JSON.parse(String(init.body)); const k = `${b.p_bucket}|${b.p_window}`; rate[k] = (rate[k] || 0) + 1; return new Response(JSON.stringify(rate[k] <= b.p_max), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return pg(url, init);
};

const P = '../../supabase/functions/presence';
const L = await import(`${P}/lib/google_reviews.ts`);
const W = await import(`${P}/lib/google_wall.ts`);
const { renderSiteBlocks, reviewsSchema, sectionStyles, pageClasses } = await import(`${P}/lib/site_blocks.ts`);
const { buildSnapshot, composeBlocks } = await import(`${P}/lib/serializer.ts`);
const { getTemplate } = await import(`${P}/lib/render.ts`);
const { publishedCspFor } = await import(`${P}/lib/site_csp.ts`);
const { PUBLISHED_CSP_RESPONSE } = await import(`${P}/lib/security_headers.ts`);
const R = await import(`${P}/routes/google_reviews.ts`);
const { gbpReviewDeps } = await import(`${P}/connected/gbp_reviews.ts`);
const { runGoogleReviewsRefresh } = await import(`${P}/ops/google_reviews.ts`);
const { disconnect } = await import(`${P}/connected/store.ts`);
const { seal } = await import(`${P}/connected/crypto.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };
const SITE = '54500000-0000-4000-8000-000000000001', CLIENT = '54500000-0000-4000-8000-000000000002';

// ── Google's Review, as the v4 reference shapes it ──
const review = (id, over = {}) => ({
  name: `accounts/456/locations/1/reviews/${id}`, reviewId: id,
  reviewer: { displayName: 'Pat Example', profilePhotoUrl: 'https://lh3.example/p', isAnonymous: false },
  starRating: 'FIVE', comment: 'Lovely work on our porch.\nWould hire again.', createTime: '2026-11-20T18:00:00Z', updateTime: '2026-11-20T18:00:00Z',
  ...over,
});

// ═══ 1. pure ═══
{
  const g = L.parseGoogleReview(review('AbCdEfGh123'), 'accounts/456', 'locations/1');
  ok('review: Google\'s fields, as given (the words untouched, line break kept)', g.review_id === 'AbCdEfGh123' && g.review_name === 'accounts/456/locations/1/reviews/AbCdEfGh123' && g.reviewer === 'Pat Example' && g.rating === 5 && g.comment === 'Lovely work on our porch.\nWould hire again.' && g.reply === null);
  const r = L.parseGoogleReview(review('Zz-9_x', { starRating: 'TWO', reviewer: { displayName: 'A Google User', isAnonymous: true }, comment: undefined, reviewReply: { comment: 'Thanks, we fixed it.', updateTime: '2026-11-22T00:00:00Z', reviewReplyState: 'PENDING' } }), 'accounts/456', 'locations/1');
  ok('review: stars, an anonymous reviewer, a review of stars alone, a reply and its state', r.rating === 2 && r.anonymous === true && r.comment === '' && r.reply.comment === 'Thanks, we fixed it.' && r.reply.state === 'PENDING');
  ok('review: an id that isn\'t one Google writes never becomes a path', L.parseGoogleReview({ reviewId: '../../x' }, 'accounts/456', 'locations/1') === null && L.reviewPath('accounts/456', 'locations/1', 'a/b') === null && L.reviewPath('accounts/x', 'locations/1', 'abcd') === null);
  ok('reply: trimmed, control characters out, line ends plain', JSON.stringify(L.cleanReply('  Thank you!\r\nSee you soon.\u0007 ')) === JSON.stringify({ ok: true, text: 'Thank you!\nSee you soon.' }));
  ok('reply: empty is refused', L.cleanReply('   ').ok === false && L.cleanReply('   ').error === 'empty');
  ok('reply: Google\'s limit is 4096 bytes, counted as bytes (a letter like é is two)', L.cleanReply('é'.repeat(2048)).ok === true && L.cleanReply('é'.repeat(2049)).error === 'too_long' && L.cleanReply('a'.repeat(4096)).ok && !L.cleanReply('a'.repeat(4097)).ok);
  ok('reply state: in plain words', L.replyStateWords('PENDING') === 'Waiting for Google’s check' && L.replyStateWords('REJECTED') === 'Google didn’t accept this reply' && L.replyStateWords('APPROVED') === '');
  const now = Date.parse('2026-12-12T20:00:00Z');
  const rows = [
    { reviewer: 'Old Copy', rating: 5, comment: 'x', written_at: '2026-12-01T00:00:00Z', read_at: '2026-11-20T00:00:00Z' },   // 22 days since Google gave it
    { reviewer: 'Sam', rating: 4, comment: 'Good', written_at: '2026-10-01T00:00:00Z', read_at: '2026-12-12T08:00:00Z', reply: 'Thanks Sam' },
    { reviewer: 'Hidden Name', anonymous: true, rating: 5, comment: 'Great', written_at: '2026-11-01T00:00:00Z', read_at: '2026-12-12T08:00:00Z' },
  ];
  const wall = L.wallReviews(rows, now, 'UTC');
  ok('wall: a copy older than 21 days is never shown', !wall.some((x) => x.author === 'Old Copy') && wall.length === 2);
  ok('limit: 21 days, so with Supabase\'s own backups kept 7 days no copy outlives Google\'s 30', L.GOOGLE_COPY_DAYS === 21 && L.GOOGLE_COPY_DAYS + 7 < 30);
  const withReply = (comment, state) => ({ reply: comment === null ? null : { comment, changed_at: null, state } });
  ok('published reply: one Google approved shows', L.publishedReply(withReply('Thanks!', 'APPROVED')) === 'Thanks!');
  ok('published reply: one waiting for Google\'s check, turned down, or in a state Google adds later shows nothing, even if shown before', ['PENDING', 'REJECTED', 'SOMETHING_NEW'].every((st) => L.publishedReply(withReply('Thanks!', st), 'Thanks!') === ''));
  ok('published reply: a read that gives no state keeps a reply already shown only while its words are the same', L.publishedReply(withReply('Thanks!', ''), 'Thanks!') === 'Thanks!' && L.publishedReply(withReply('Thanks!', 'REVIEW_REPLY_STATE_UNSPECIFIED'), 'Thanks!') === 'Thanks!'
    && L.publishedReply(withReply('Thanks again!', ''), 'Thanks!') === '' && L.publishedReply(withReply('Thanks!', '')) === '' && L.publishedReply(withReply(null, 'APPROVED'), 'Thanks!') === '');
  const g2 = L.parseGoogleReview(review('Kept0001', { reviewReply: { comment: 'Waiting words', reviewReplyState: 'PENDING' } }), 'accounts/456', 'locations/1');
  ok('kept row: Google\'s words, and the reply only once published', L.keptRow(SITE, g2, '2026-12-12T20:00:00Z').reply === '' && L.keptRow(SITE, g2, '2026-12-12T20:00:00Z').comment === 'Lovely work on our porch.\nWould hire again.'
    && L.keptRow(SITE, { ...g2, reply: { ...g2.reply, state: 'APPROVED' } }, '2026-12-12T20:00:00Z').reply === 'Waiting words');
  ok('wall: newest written first; the name Google gives, or "A Google user" when anonymous; the reply under it', wall[0].author === 'A Google user' && wall[1].author === 'Sam' && wall[1].reply === 'Thanks Sam' && wall[1].date === '2026-10-01');
  ok('wall: at most 24', L.wallReviews(Array.from({ length: 30 }, (_, i) => ({ reviewer: 'R' + i, rating: 5, comment: 'c', written_at: `2026-11-${String(i % 28 + 1).padStart(2, '0')}T00:00:00Z`, read_at: '2026-12-12T00:00:00Z' })), now).length === 24);
}

// ═══ 2. the live wall's part ═══
{
  ok('endpoint: made from the booking address every published site has', W.googleReviewsEndpoint(`https://abc.supabase.co/functions/v1/presence/book/${SITE}`) === `https://abc.supabase.co/functions/v1/presence/google-reviews/${SITE}`);
  ok('endpoint: none without one (the canvas), and never from a stranger\'s address', W.googleReviewsEndpoint('') === '' && W.googleReviewsEndpoint('http://x/presence/book/' + SITE) === '' && W.googleReviewsEndpoint('https://x/presence/book/nope') === '');
  ok('part: on the canvas it says where they will show', /Your ticked Google reviews show here on your live site/.test(W.googleWallPart('cards', '', (s) => s)));
  const tpl = getTemplate('business-classic', '1.0.0');
  ok('the template used below is there', !!tpl);
  const native = [{ author: 'Lee', rating: 5, body: 'Our own review', date: '2026-11-02' }];
  const wallBlock = [{ type: 'reviews_wall', title: 'What people say', max: 12 }];
  const compose = (extras) => composeBlocks(wallBlock, () => null, () => null, extras, false).blocks;
  const ctx = { esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), attr: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), safeHref: (s) => s, bookEndpoint: `https://abc.supabase.co/functions/v1/presence/book/${SITE}`, now: '2026-12-12T00:00:00Z' };
  const draw = (blocks) => renderSiteBlocks(blocks, ctx).map((r) => r.html).join('');
  const plain = compose({ reviewsWall: { items: native, aggregate: { count: 1, average: 5 } } });
  const withG = compose({ reviewsWall: { items: native, aggregate: { count: 1, average: 5 } }, googleWall: true });
  ok('compose: no ticked Google review, the wall is exactly as before (no flag)', !('google' in plain[0]) && JSON.stringify(compose({ reviewsWall: { items: native, aggregate: { count: 1, average: 5 } }, googleWall: false })) === JSON.stringify(plain));
  ok('compose: ticked ones flag the wall, and add nothing of Google\'s to it', withG[0].google === true && withG[0].reviews.length === 1 && withG[0].aggregate.count === 1);
  const onlyG = compose({ googleWall: true });
  ok('compose: a wall with only Google reviews draws, with none of its own and no average', onlyG.length === 1 && onlyG[0].reviews.length === 0 && onlyG[0].aggregate.count === 0);
  ok('compose: no reviews of any kind, no wall (as before)', compose({}).length === 0);
  const htmlPlain = draw(plain), htmlG = draw(withG), htmlOnly = draw(onlyG);
  ok('draw: without the flag, no Google part and no script', !htmlPlain.includes('rw-google') && !htmlPlain.includes('<script'));
  ok('draw: with it, the place inside the wall after its own cards, then the script', /<div class="rw-grid">.*<\/div><div class="rw-google" data-dds-greviews="https:\/\/abc\.supabase\.co\/functions\/v1\/presence\/google-reviews\/[0-9a-f-]+" data-variant="cards"><\/div><\/div><\/section><script>/s.test(htmlG));
  ok('draw: the site\'s own average stays its own (1 review, not Google\'s count)', /1 review/.test(htmlG) && !/rw-agg/.test(htmlOnly));
  const canvas = renderSiteBlocks(onlyG, { ...ctx, bookEndpoint: undefined }).map((r) => r.html).join('');
  ok('draw: on the canvas, the note and no script', canvas.includes('rw-gnote') && !canvas.includes('<script'));
  const quotes = draw(composeBlocks([{ type: 'reviews_wall', title: 'R', max: 12, variant: 'quotes' }], () => null, () => null, { googleWall: true }, false).blocks);
  ok('draw: the quotes design tells the script so', quotes.includes('data-variant="quotes"'));
  ok('search markup: a wall of Google reviews only says nothing to search engines', reviewsSchema(onlyG) === null);
  const schema = reviewsSchema(withG);
  ok('search markup: with its own reviews, only those count (Google\'s rules)', schema && schema.aggregateRating.reviewCount === 1);
  // the content rule: the script is named by its fingerprint, and names no other address
  const page = `<html><head></head><body>${htmlG}</body></html>`;
  const csp = await publishedCspFor([{ 'index.html': page }], 'https://abc.supabase.co');
  ok('content rule: the page keeps the tight rule, its script named by fingerprint', csp !== PUBLISHED_CSP_RESPONSE && /script-src 'self' 'sha256-/.test(csp) && /connect-src 'self' https:\/\/abc\.supabase\.co/.test(csp));
  // the styles: the Google part's rules come only with the Google part
  const withCss = sectionStyles(pageClasses(page)), withoutCss = sectionStyles(pageClasses(`<html><body>${htmlPlain}</body></html>`));
  ok('styles: a page with the part gets its rules, one without gets none of them', withCss.includes('.rw-src{') && withCss.includes('.rw-gmore{') && !withoutCss.includes('.rw-src') && !withoutCss.includes('rw-gmore'));
  // the serializer: only whether anything is ticked, never Google's words
  const rows = (g) => ({ presence_identity: [{ business_name: 'A business' }], presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [], presence_redirects: [], presence_settings: [{ blocks: wallBlock }], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [], presence_google_reviews: g });
  const snap = (g) => buildSnapshot(rows(g), tpl.manifest, { templateSlug: 'business-classic', templateVersion: '1.0.0', now: '2026-12-12T00:00:00Z' }).snapshot;
  const s1 = snap([{ id: 7 }]), s0 = snap([]);
  ok('draft: one ticked review flags the wall in the draft', JSON.stringify(s1.content.settings.blocks).includes('"google":true'));
  ok('draft: none, and the draft has no wall (no reviews at all), as before', !JSON.stringify(s0.content.settings.blocks).includes('reviews_wall') && !JSON.stringify(s0).includes('google'));
  ok('draft: no Google words in a version, ever', !JSON.stringify(s1).includes('Pat Example'));
}

// ═══ 2b. the browser fixture: the live wall as the renderer draws it (tests/e2e/google-wall-545.spec.ts) ═══
{
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const { fixture } = await import('./full_fixture.mjs');
  const fx = fixture('business-classic');
  const wall = (variant, extras) => composeBlocks([{ type: 'reviews_wall', title: 'What people say', max: 12, ...(variant ? { variant } : {}) }], () => null, () => null, extras, false);
  const both = wall('', { reviewsWall: { items: [{ author: 'Lee Own', rating: 5, body: 'Collected on our own site.', date: '2026-11-02' }], aggregate: { count: 1, average: 5 } }, googleWall: true });
  const only = wall('quotes', { googleWall: true });
  fx.content.settings = { ...fx.content.settings, pages: [
    { slug: 'reviews', title: 'Reviews', blocks: both.blocks, blocks_src: both.src },
    { slug: 'more-reviews', title: 'More reviews', blocks: only.blocks, blocks_src: only.src },
  ] };
  fx.created_at = '2026-12-12T18:00:00Z';
  const drawn = await renderSnapshot(fx, { baseUrl: 'https://shop.example', bookEndpoint: `https://fn.example/functions/v1/presence/book/${SITE}` });
  const cssPath = Object.keys(drawn).find((k) => /^assets\/site-[0-9a-f]+\.css$/.test(k));
  const forBrowser = (path) => String(drawn[path]).replace(`<link rel="stylesheet" href="/${cssPath}">`, () => `<style>${drawn[cssPath]}</style>`).replace(/<script src="\/assets\/site-[0-9a-f]+\.js" defer><\/script>\n?/, '');
  const pages = { 'reviews.html': forBrowser('reviews/index.html'), 'more-reviews.html': forBrowser('more-reviews/index.html') };
  ok('fixture: each page has its wall\'s Google part, its script and its styles', Object.values(pages).every((h) => h.includes('data-dds-greviews="https://fn.example/functions/v1/presence/google-reviews/') && h.includes('rw-src') && h.includes('.rw-gmore{')));
  for (const [name, html] of Object.entries(pages)) {
    const url = new URL(`../e2e/fixtures/google-wall-545/${name}`, import.meta.url);
    if (Deno.args.includes('--update-fixtures')) { Deno.mkdirSync(new URL('.', url), { recursive: true }); Deno.writeTextFileSync(url, html); }
    let onDisk = ''; try { onDisk = Deno.readTextFileSync(url); } catch { /* missing */ }
    ok(`fixture ${name} is what the renderer draws today (regenerate: --update-fixtures)`, onDisk === html);
  }
}

// ═══ 3. the routes, against the stand-in Google ═══
const token = async () => { const s = await seal(JSON.stringify({ access_token: 'tok-1', refresh_token: 'ref-1', expires_at: null })); return { site_id: SITE, provider_key: 'google_business_profile', ciphertext: s.ciphertext, iv: s.iv }; };
let google = { list: [], have: new Map(), status: 200 }, calls = [];
gbpReviewDeps.fetch = async (url, init = {}) => {
  const u = new URL(url), method = init.method || 'GET';
  calls.push({ method, path: u.pathname, search: u.search, auth: new Headers(init.headers).get('Authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
  const reply = (status, body) => new Response(JSON.stringify(body ?? {}), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.host !== 'mybusiness.googleapis.com') return reply(404, { error: 'not a documented host' });
  if (google.status !== 200) return reply(google.status, { error: { code: google.status, message: 'nope' } });
  if (method === 'GET' && /^\/v4\/accounts\/456\/locations\/1\/reviews$/.test(u.pathname)) {
    // google.pages: pages of 50 served by their tokens (P1, P2, ...); else the one list, offering google.next
    if (google.pages) { const i = Number((u.searchParams.get('pageToken') || 'P0').slice(1)) || 0; return reply(200, { reviews: google.pages[i] || [], ...(i + 1 < google.pages.length ? { nextPageToken: `P${i + 1}` } : {}) }); }
    return reply(200, { reviews: google.list, averageRating: 4.8, totalReviewCount: google.list.length, ...(google.next ? { nextPageToken: google.next } : {}) });
  }
  let m = /^\/v4\/accounts\/456\/locations\/1\/reviews\/([A-Za-z0-9_-]+)$/.exec(u.pathname);
  // the one-review read leaves the reply's state out, as Google's guide says it does today
  if (method === 'GET' && m) { if (!google.have.has(m[1])) return reply(404, { error: { code: 404 } }); const r = structuredClone(google.have.get(m[1])); if (r.reviewReply) { delete r.reviewReply.reviewReplyState; delete r.reviewReply.policyViolation; } return reply(200, r); }
  m = /^\/v4\/accounts\/456\/locations\/1\/reviews\/([A-Za-z0-9_-]+)\/reply$/.exec(u.pathname);
  if (method === 'PUT' && m) return google.have.has(m[1]) ? reply(200, { comment: JSON.parse(String(init.body)).comment, updateTime: '2026-12-12T20:01:00Z', reviewReplyState: google.replyState ?? 'PENDING' }) : reply(404, {});
  return reply(404, { error: 'not a documented path' });
};
const world = async (over = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
    presence_connections: [{ site_id: SITE, provider_key: 'google_business_profile', status: 'connected', health: 'ok', scopes_granted: ['https://www.googleapis.com/auth/business.manage'], config: { location_id: 'locations/1', account: 'accounts/456' } }],
    presence_connection_secrets: [await token()],
    // a listing read today (builder item 692: the hourly chore reads a listing whose copy is a day old)
    presence_connected_data: [{ site_id: SITE, provider_key: 'google_business_profile', data: { listing_maps_uri: 'https://maps.google.com/?cid=77' }, fetched_at: new Date().toISOString() }],
    presence_google_reviews: [],
    presence_agency_clients: [],
    ...over,
  });
  const a = review('AbCdEfGh123'), b = review('ZzYyXx987', { reviewer: { displayName: 'Sam Lee' }, starRating: 'FOUR', comment: 'Good, a little late.', createTime: '2026-11-10T00:00:00Z', reviewReply: { comment: 'Sorry for the wait!', updateTime: '2026-11-11T00:00:00Z', reviewReplyState: 'APPROVED' } });
  google = { list: [a, b], have: new Map([['AbCdEfGh123', a], ['ZzYyXx987', b]]), status: 200 };
  calls = []; rate = {};
};
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@example.com', jwt: 'j', requestId: 't' };
const studio = { kind: 'client', userId: 'u2', email: 'studio@example.com', jwt: 'j2', requestId: 't', scope: { site_id: SITE } };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) });
const res = async (r) => ({ status: r.status, headers: r.headers, body: await r.json().catch(() => null) });
const list = async (who = owner, q = '') => (await res(await R.handleGoogleReviewsList(req('GET', '/reviews/google' + q), site, who, {}))).body.data;
const show = async (id, on) => res(await R.handleGoogleReviewShow(req('POST', `/reviews/google/${id}/show`, { show: on }), site, id, {}));
const replyTo = async (id, body, who = owner) => res(await R.handleGoogleReviewReply(req('POST', `/reviews/google/${id}/reply`, body), site, id, who, {}));
const kept = () => db.tables.presence_google_reviews;
const googleWrites = () => calls.filter((c) => c.method !== 'GET');

{
  await world({ presence_connections: [] , presence_connection_secrets: [] });
  const d = await list();
  ok('list: not connected says so, and asks Google nothing', d.state === 'not_connected' && /Connect it under Connections/.test(d.message) && calls.length === 0);
  await world({ presence_connections: [{ site_id: SITE, provider_key: 'google_business_profile', status: 'connected', health: 'ok', config: {} }] });
  ok('list: no listing chosen yet says so', (await list()).state === 'not_chosen');
}
{
  await world();
  const d = await list();
  ok('list: read from Google as the page opens, newest first, the bearer token only to Google', d.state === 'ok' && d.reviews.length === 2 && calls.length === 1 && calls[0].auth === 'Bearer tok-1' && calls[0].search.includes('pageSize=50'));
  ok('list: each with its words, stars, name, reply and the reply\'s state', d.reviews[1].author === 'Sam Lee' && d.reviews[1].rating === 4 && d.reviews[1].reply.text === 'Sorry for the wait!' && d.reviews[0].reply === null && d.reviews[0].shown === false);
  ok('list: nothing of Google\'s is kept by reading it', kept().length === 0 && googleWrites().length === 0);
  ok('list: the owner is not the studio; the limits are said', d.studio === false && d.show_max === 24 && d.can_show === true);
  ok('list: the studio scoped in is told it is the studio', (await list(studio)).studio === true);
  google.next = 'NEXT_PAGE_2';
  ok('list: the next page is offered, and asked for with Google\'s token', (await list()).next === 'NEXT_PAGE_2' && (await list(owner, '?page=NEXT_PAGE_2')) && calls.at(-1).search.includes('pageToken=NEXT_PAGE_2'));
  google.status = 429;
  const busy = await list();
  ok('list: Google waiting on the studio\'s approval says so, never "try again"', busy.state === 'google_error' && /approved the studio’s access/.test(busy.message));
  google.status = 401;
  await list();
  ok('list: a lapsed permission marks the connection for a reconnect', db.tables.presence_connections[0].status === 'expired');
}
{
  await world();
  const r = await show('AbCdEfGh123', true);
  ok('tick: shown, and the copy kept is Google\'s own words, read from Google this moment (the list read, which has it)', r.status === 200 && r.body.data.shown === true && kept().length === 1 && kept()[0].comment === 'Lovely work on our porch.\nWould hire again.' && kept()[0].reviewer === 'Pat Example' && calls.length === 1 && calls[0].method === 'GET' && calls[0].path === '/v4/accounts/456/locations/1/reviews');
  ok('tick: the list now marks it', (await list()).reviews.find((x) => x.id === 'AbCdEfGh123').shown === true);
  ok('tick: again is no second copy', (await show('AbCdEfGh123', true)).status === 200 && kept().length === 1);
  await show('ZzYyXx987', true);
  ok('tick: a reply Google has published shows under it on the wall', kept().find((k) => k.review_id === 'ZzYyXx987')?.reply === 'Sorry for the wait!');
  const pend = review('Pend0001', { reviewReply: { comment: 'Waiting for Google', updateTime: '2026-12-12T00:00:00Z', reviewReplyState: 'PENDING' } });
  const rej = review('Rej00001', { reviewReply: { comment: 'Turned down', updateTime: '2026-12-12T00:00:00Z', reviewReplyState: 'REJECTED', policyViolation: 'OFFENSIVE' } });
  google.list.push(pend, rej); google.have.set('Pend0001', pend); google.have.set('Rej00001', rej);
  await show('Pend0001', true); await show('Rej00001', true);
  ok('tick: a reply waiting for Google\'s check, or one Google turned down, never shows on the wall', kept().find((k) => k.review_id === 'Pend0001')?.reply === '' && kept().find((k) => k.review_id === 'Rej00001')?.reply === '' && kept().find((k) => k.review_id === 'Pend0001')?.comment === 'Lovely work on our porch.\nWould hire again.');
  // a review past the newest pages: read on its own, which leaves the reply's state out
  const deep = review('Deep0001', { reviewReply: { comment: 'Old thanks', updateTime: '2026-01-02T00:00:00Z', reviewReplyState: 'APPROVED' } });
  google.have.set('Deep0001', deep); google.pages = [[google.list[0]], [google.list[1]], [deep]];
  calls = [];
  await show('Deep0001', true);
  ok('tick: one past the list\'s first two pages is read on its own, and its reply waits for the daily read', calls.length === 3 && calls[2].path.endsWith('/reviews/Deep0001') && calls.slice(0, 2).every((c) => c.path.endsWith('/reviews')) && kept().find((k) => k.review_id === 'Deep0001')?.reply === '' && kept().find((k) => k.review_id === 'Deep0001')?.comment === 'Lovely work on our porch.\nWould hire again.');
  delete google.pages;
  db.tables.presence_google_reviews = db.tables.presence_google_reviews.filter((k) => k.review_id === 'AbCdEfGh123');
  google.have.delete('ZzYyXx987'); google.list = google.list.filter((x) => x.reviewId !== 'ZzYyXx987');
  const gone = await show('ZzYyXx987', true);
  ok('tick: a review Google took down is refused, nothing kept', gone.status === 404 && /no longer has that review/.test(gone.body.message) && kept().length === 1);
  ok('tick: an id that isn\'t Google\'s never reaches Google', (await show('../../etc', true)).status === 404);
  const un = await show('AbCdEfGh123', false);
  ok('untick: the copy is deleted at once', un.status === 200 && un.body.data.shown === false && kept().length === 0);
  ok('tick and untick never write to Google', googleWrites().length === 0);
  await world({ presence_google_reviews: Array.from({ length: 24 }, (_, i) => ({ site_id: SITE, review_id: `Full${String(i).padStart(4, '0')}`, review_name: 'x', read_at: new Date().toISOString() })) });
  const full = await show('AbCdEfGh123', true);
  ok('tick: 24 shown is the most; the 25th is refused in a sentence', full.status === 409 && /24 Google reviews at most/.test(full.body.message) && calls.length === 0);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/rest/v1/presence_google_reviews') ? new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table' }), { status: 404 }) : realFetch(url, init));
  const early = await show('AbCdEfGh123', true);
  globalThis.fetch = realFetch;
  ok('tick: before migration 0531, refused plainly and Google isn\'t asked', early.status === 503 && /database update/.test(early.body.message));
}
{
  await world();
  let r = await replyTo('AbCdEfGh123', { comment: '   ' });
  ok('reply: empty is refused, nothing sent', r.status === 400 && r.body.message === 'Write your reply first.' && googleWrites().length === 0);
  r = await replyTo('AbCdEfGh123', { comment: 'x'.repeat(4097) });
  ok('reply: over Google\'s limit is refused, nothing sent', r.status === 400 && /longer than Google takes/.test(r.body.message) && googleWrites().length === 0);
  r = await replyTo('AbCdEfGh123', { comment: 'Thank you, Pat!' }, studio);
  ok('reply: the studio without the business\'s go-ahead is refused, and Google is never asked', r.status === 409 && r.body.error === 'needs_business_ok' && /Nothing was posted/.test(r.body.message) && calls.length === 0);
  r = await replyTo('AbCdEfGh123', { comment: 'Thank you, Pat!\nSee you in spring.' });
  const put = googleWrites();
  ok('reply: Send by the owner is one PUT to the review\'s reply, with only the words', r.status === 200 && put.length === 1 && put[0].method === 'PUT' && put[0].path === '/v4/accounts/456/locations/1/reviews/AbCdEfGh123/reply' && JSON.stringify(put[0].body) === JSON.stringify({ comment: 'Thank you, Pat!\nSee you in spring.' }));
  ok('reply: the page hears Google checks it first', r.body.data.reply.state === 'PENDING' && r.body.data.reply.state_words === 'Waiting for Google’s check');
  const ev = db.tables.presence_connection_events || [];
  ok('reply: a record of the public write: who sent it, by their email, and its length, never its words', ev.length === 1 && ev[0].action === 'review_reply' && ev[0].actor_kind === 'customer' && !ev[0].detail.includes('Pat') && !ev[0].detail.includes('spring')
    && ev[0].detail === 'replied to a Google review (34 characters), sent by owner@example.com', ev[0]?.detail);
  r = await replyTo('AbCdEfGh123', { comment: 'Thanks from your studio, on your behalf.', on_behalf: true }, studio);
  const sev = (db.tables.presence_connection_events || []).at(-1);
  ok('reply: with the tick, the studio\'s reply goes, recorded as the studio\'s, with the member who sent it', r.status === 200 && googleWrites().length === 2 && sev.actor_kind === 'operator' && sev.detail === 'replied to a Google review (40 characters), sent by studio@example.com for the business, with its go-ahead', sev?.detail);
  // a shown review: the new reply shows once Google has published it, and none while Google checks it
  await show('AbCdEfGh123', true);
  db.tables.presence_google_reviews[0].reply = 'Earlier thanks, published.';
  await replyTo('AbCdEfGh123', { comment: 'Updated thanks.' });
  ok('reply: while Google checks a new reply, the wall shows none (the old one is replaced on Google)', kept()[0].reply === '');
  google.replyState = 'APPROVED';
  r = await replyTo('AbCdEfGh123', { comment: 'Updated thanks, again.' });
  ok('reply: one Google says is published shows on the wall at once, and the page hears so', kept()[0].reply === 'Updated thanks, again.' && r.body.data.reply.state === 'APPROVED' && r.body.data.reply.state_words === '');
  delete google.replyState;
  google.have.delete('AbCdEfGh123');
  r = await replyTo('AbCdEfGh123', { comment: 'Hello?' });
  ok('reply: to a review Google took down, refused with nothing posted', r.status === 404 && /Nothing was posted/.test(r.body.message));
  google.status = 400;
  r = await replyTo('ZzYyXx987', { comment: 'Hello' });
  ok('reply: Google turning the words down says so, nothing posted', r.status === 502 && /turned the reply down/.test(r.body.message));
  google.status = 200;
  rate = {};
  for (let i = 0; i < 30; i++) await replyTo('ZzYyXx987', { comment: 'Again ' + i });
  r = await replyTo('ZzYyXx987', { comment: 'One too many' });
  ok('reply: thirty an hour per site, then a wait', r.status === 429);
}
{
  await world();
  const now = Date.now();
  db.tables.presence_google_reviews = [
    { site_id: SITE, review_id: 'Fresh0001', review_name: 'x', reviewer: 'Pat Example', anonymous: false, rating: 5, comment: 'Fresh words', reply: '', written_at: '2026-11-20T00:00:00Z', read_at: new Date(now - 3_600_000).toISOString() },
    { site_id: SITE, review_id: 'Stale0001', review_name: 'x', reviewer: 'Old', anonymous: false, rating: 5, comment: 'Old words', reply: '', written_at: '2026-11-25T00:00:00Z', read_at: new Date(now - 29 * 86_400_000).toISOString() },
  ];
  const r = await res(await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE));
  ok('public: the wall gets only copies read within 21 days, as Google wrote them', r.status === 200 && r.body.data.reviews.length === 1 && r.body.data.reviews[0].text === 'Fresh words' && r.body.data.reviews[0].author === 'Pat Example');
  ok('public: and the listing\'s page, to read every review on Google', r.body.data.listing_url === 'https://maps.google.com/?cid=77');
  ok('public: any site\'s page may ask; browsers keep it ten minutes', r.headers.get('Access-Control-Allow-Origin') === '*' && /max-age=600/.test(r.headers.get('Cache-Control')));
  ok('public: never asks Google', calls.length === 0);
  const live = db.tables.presence_sites[0];
  for (const [label, over] of [['taken offline', { offline_at: '2026-12-10T00:00:00Z' }], ['paused', { status: 'paused' }], ['archived', { status: 'archived' }], ['being deleted', { status: 'deleting' }]]) {
    db.tables.presence_sites = [{ ...live, ...over }];
    const x = await res(await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE));
    ok(`public: a site ${label} is not found, and its Google reviews aren't given`, x.status === 404 && !JSON.stringify(x.body).includes('Fresh words'), JSON.stringify(x.body));
  }
  db.tables.presence_sites = [live];
  db.tables.presence_agency_clients = [{ site_id: SITE, agency_id: 'ag-1', status: 'trashed' }];
  const binned = await res(await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE));
  ok('public: a site in a studio\'s Trash is not found either', binned.status === 404 && !JSON.stringify(binned.body).includes('Fresh words'));
  db.tables.presence_agency_clients = [{ site_id: SITE, agency_id: 'ag-1', status: 'active' }];
  ok('public: on a studio\'s list and live, it answers', (await res(await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE))).body.data.reviews.length === 1);
  db.tables.presence_sites = [];
  ok('public: a site that isn\'t there is not found', (await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE)).status === 404);
  db.tables.presence_sites = [live];
  db.failMethod.set('presence_sites', 'GET');
  const blip = await res(await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE));
  db.failMethod.delete('presence_sites');
  ok('public: a read that failed is a moment\'s trouble, never kept by browsers, and gives no reviews', blip.status === 503 && blip.headers.get('Cache-Control') === 'no-store' && !JSON.stringify(blip.body).includes('Fresh words'));
  db.tables.presence_google_reviews = [];
  const none = await res(await R.handleGoogleReviewsPublic(req('GET', `/google-reviews/${SITE}`), SITE));
  ok('public: a site showing none gets none, and no link', none.body.data.reviews.length === 0 && none.body.data.listing_url === null);
  ok('public: a malformed id is not found', (await R.handleGoogleReviewsPublic(req('GET', '/google-reviews/x'), 'x')).status === 404);
}

// ═══ 4. the daily read ═══
{
  await world();
  const now = Date.now();
  const copy = (id, hours, words = 'Old words') => ({ site_id: SITE, review_id: id, review_name: `accounts/456/locations/1/reviews/${id}`, reviewer: 'Pat Example', anonymous: false, rating: 5, comment: words, reply: '', written_at: '2026-11-20T00:00:00Z', read_at: new Date(now - hours * 3_600_000).toISOString() });
  db.tables.presence_google_reviews = [copy('AbCdEfGh123', 26), copy('ZzYyXx987', 2), copy('GoneGone01', 30), copy('Ancient001', 22 * 24)];
  google.have.get('AbCdEfGh123').comment = 'Edited on Google: even better.';
  const r = await runGoogleReviewsRefresh(10, now);
  const ids = kept().map((k) => k.review_id).sort();
  ok('daily: a copy 22 days old is deleted (21 days: Google\'s 30, less the 7 Supabase keeps its backups)', !ids.includes('Ancient001'));
  ok('daily: the list read comes first, and gives each reply with its state: a published one shows', calls[0]?.path === '/v4/accounts/456/locations/1/reviews' && kept().find((k) => k.review_id === 'ZzYyXx987').reply === 'Sorry for the wait!');
  ok('daily: a review edited on Google shows its new words', kept().find((k) => k.review_id === 'AbCdEfGh123').comment === 'Edited on Google: even better.');
  ok('daily: one Google took down goes', !ids.includes('GoneGone01'));
  ok('daily: only GETs reach Google', googleWrites().length === 0 && calls.length > 0);
  ok('daily: the counts, and no failure of ours', r.sites === 1 && r.refreshed >= 2 && r.removed === 1 && !r.failed, JSON.stringify(r));
  const again = () => { db.tables.presence_google_reviews.forEach((k) => { k.read_at = new Date(now - 25 * 3_600_000).toISOString(); }); return runGoogleReviewsRefresh(10, now); };
  google.have.get('ZzYyXx987').reviewReply = { comment: 'Sorry for the wait! We have changed our hours.', updateTime: '2026-12-12T00:00:00Z', reviewReplyState: 'PENDING' };
  await again();
  ok('daily: a reply changed on Google and waiting for its check comes off the wall', kept().find((k) => k.review_id === 'ZzYyXx987').reply === '');
  google.have.get('ZzYyXx987').reviewReply.reviewReplyState = 'APPROVED';
  await again();
  ok('daily: once Google publishes it, it shows', kept().find((k) => k.review_id === 'ZzYyXx987').reply === 'Sorry for the wait! We have changed our hours.');
  // a ticked review past the list's ten pages is read on its own, which gives no state
  google.pages = [...Array.from({ length: 10 }, () => []), [google.have.get('ZzYyXx987')]];
  calls = [];
  await again();
  ok('daily: past the list\'s ten pages, a review is read on its own, and its published reply stays while its words are the same', calls.filter((c) => c.path.endsWith('/reviews')).length === 10 && calls.some((c) => c.path.endsWith('/reviews/ZzYyXx987')) && kept().find((k) => k.review_id === 'ZzYyXx987').reply === 'Sorry for the wait! We have changed our hours.');
  google.have.get('ZzYyXx987').reviewReply = { comment: 'New words nobody has checked.', updateTime: '2026-12-12T00:00:00Z', reviewReplyState: 'PENDING' };
  await again();
  ok('daily: …and comes off once the words change, as nothing says the new ones are published', kept().find((k) => k.review_id === 'ZzYyXx987').reply === '');
  delete google.pages;
  calls = [];
  google.status = 401;
  const lapsed = await again();
  ok('daily: a lapsed permission stops the read, marks the connection, keeps the copies until their 21 days', lapsed.waiting === 1 && !lapsed.failed && db.tables.presence_connections[0].status === 'expired' && kept().length === 2 && calls.length === 1);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/rest/v1/presence_google_reviews') ? new Response(JSON.stringify({ code: 'PGRST205' }), { status: 404 }) : realFetch(url, init));
  const early = await runGoogleReviewsRefresh(10, now);
  globalThis.fetch = realFetch;
  ok('daily: before migration 0531 it skips and says so', early.skipped_unmigrated === true);
}
{
  await world({ presence_google_reviews: [{ site_id: SITE, review_id: 'AbCdEfGh123', review_name: 'x', read_at: new Date().toISOString() }, { site_id: '54500000-0000-4000-8000-000000000099', review_id: 'Other00001', review_name: 'x', read_at: new Date().toISOString() }] });
  await disconnect(SITE, 'google_business_profile');
  ok('disconnecting the listing deletes this site\'s copies at once, and only this site\'s', kept().length === 1 && kept()[0].review_id === 'Other00001');
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ GOOGLE REVIEWS, ITEMS 545 + 378: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
