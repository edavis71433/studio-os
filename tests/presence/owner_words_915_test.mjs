// ── Builder item 915: the Reviews page says where an approved review shows ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_words_915_test.mjs
// On Dec 22 2026 the page read "Showing on your site · 5★ from 1", and "3.5★ from 2" the moment a second review was
// approved, though no page had a Reviews wall and nothing had been published since. An approved review shows where a
// page has the wall, from the next publish on. GET /reviews now says which pages hold it, in the draft and on the live
// site, and which reviews a visitor sees there; the page's own words are built from that and claim no more.
// The real route on the in-memory database, and the page's real words. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { editorSource } from './editor_source.mjs';
const P = '../../supabase/functions/presence';
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const SITE = uuid('a'), CLIENT = uuid('a', 1), ONE = uuid('b', 1), TWO = uuid('b', 2), SNAP = uuid('c', 1), OLD = uuid('c', 2), SAVED = uuid('d', 1);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: uuid('a', 9), email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
db.honourSelect = true;   // a row comes back with only the columns the code asked for, as the database gives it
const R = await import(`${P}/routes/reviews.ts`);
const { wallsOn, shapeReviewsForDisplay } = await import(`${P}/lib/reviews.ts`);
const { composeDoNext } = await import(`${P}/lib/do_next.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

const LIVE = { id: SITE, client_id: CLIENT, status: 'live', last_published_at: '2026-12-20T09:00:00Z', edition: 'presence', template_slug: 'bistro', template_version: '1.0.0', custom_domain: null, netlify_site_id: 'n1' };
const NEVER = { ...LIVE, status: 'ready', last_published_at: null, netlify_site_id: null };
const WALL = { type: 'reviews_wall', title: 'Reviews', max: 12 };
const review = (id, over = {}) => ({ id, site_id: SITE, reviewer_name: 'Rae Reviewer', reviewer_email: 'rae@example.com', rating: 5, body: 'Made up for this test.', status: 'approved', owner_reply: '', source: 'website', created_at: '2026-12-10T09:00:00Z', approved_at: '2026-12-12T09:00:00Z', ...over });
// what a publish keeps of a wall: the reviews approved then, as a visitor reads them (lib/serializer.ts)
const heldWall = (...reviews) => ({ type: 'reviews_wall', title: 'Reviews', reviews: shapeReviewsForDisplay(reviews), aggregate: { count: reviews.length, average: 5 } });
const version = (id, blocks, pages) => ({ id, site_id: SITE, content: { settings: { blocks, ...(pages ? { pages } : {}) } } });
const sent = (snapshot_id, created_at, status = 'live') => ({ id: uuid('e', Number(created_at.slice(8, 10))), site_id: SITE, snapshot_id, status, created_at });
async function list({ site = LIVE, reviews = [], blocks = [], pages = [], live = null, more = {}, refused = '' } = {}) {
  db.reset({
    presence_sites: [site], presence_identity: [{ site_id: SITE, business_name: 'Copper Line Cafe' }], presence_reviews: reviews,
    presence_settings: [{ site_id: SITE, blocks, pages }], presence_content_library: [], presence_connections: [], presence_connected_data: [], presence_invoices: [],
    presence_publishes: live ? [sent(SNAP, '2026-12-20T09:00:00Z')] : [], presence_snapshots: live ? [version(SNAP, live.blocks || [], live.pages)] : [], ...more,
  });
  if (refused) db.failMethod.set(refused, 'GET');
  const res = await R.handleReviewsList(new Request('https://fn.test/functions/v1/presence/reviews'), site, {});
  return { status: res.status, ...(await res.json()).data };
}
const by = (d, id) => (d.reviews || []).find((x) => x.id === id) || {};
// one function of the page, as it is written there
const fnBody = (src, name) => {
  const at = src.indexOf(`function ${name}(`); if (at < 0) throw new Error(`the page has no ${name}`);
  const line = src.slice(at, src.indexOf('\n', at)); return /\}\s*(\/\/.*)?$/.test(line) ? line : src.slice(at, src.indexOf('\n}', at) + 2);
};

// ═══ the server: which pages hold the wall, in the draft and on the live site ═══
{
  let d = await list({ reviews: [review(ONE)] });
  eq('no page has a Reviews wall: it says so', d.wall, { on: [], live_on: [], max: 12, published: true });
  ok('…and no review is said to be on the site', !('on_site' in by(d, ONE)));
  d = await list({ reviews: [review(ONE)], blocks: [{ type: 'cta', title: 'Book' }, WALL], live: { blocks: [] } });
  eq('one added to Home since the last publish: in the draft, not on the live site', [d.wall.on, d.wall.live_on], [['Home'], []]);
  d = await list({ site: NEVER, reviews: [review(ONE)], blocks: [WALL] });
  eq('a site never published: in the draft, and not published', [d.wall.on, d.wall.live_on, d.wall.published], [['Home'], [], false]);
  d = await list({ reviews: [review(ONE)], blocks: [], live: { blocks: [heldWall(review(ONE))] } });
  eq('one taken off since: on the live site, not in the draft', [d.wall.on, d.wall.live_on], [[], ['Home']]);
  ok('…where a visitor still sees the review', by(d, ONE).on_site === true);
}
{
  const own = (over) => ({ slug: 'reviews', title: 'Reviews', blocks: [], ...over });
  let d = await list({ pages: [own({ blocks: [WALL] }), own({ slug: 'team', title: 'Our team' })] });
  eq('a page of its own is called by its name', d.wall.on, ['Reviews']);
  d = await list({ blocks: [WALL], pages: [own({ slug: 'about-more', title: 'About sections', serves: 'about', blocks: [WALL] }), own({ slug: 'say', title: '', blocks: [WALL] })] });
  eq('sections under About are About’s; a page with no title goes by its address', d.wall.on, ['Home', 'About', 'say']);
  d = await list({ blocks: [{ type: 'columns', columns: [{ body: 'Words' }, { block: { ...WALL, max: 3 } }] }] });
  eq('a wall inside a column counts, and says how many it shows', [d.wall.on, d.wall.max], [['Home'], 3]);
  const saved = { type: 'linked', ref: SAVED };
  d = await list({ blocks: [saved], more: { presence_content_library: [{ id: SAVED, site_id: SITE, name: 'Our wall', kind: 'block', payload: WALL }] } });
  eq('so does one that is a saved section', d.wall.on, ['Home']);
  d = await list({ blocks: [saved] });
  eq('…unless the saved section is gone', d.wall.on, []);
}

// ═══ the server: which reviews a visitor sees there ═══
{
  const two = review(TWO, { reviewer_name: 'Ty Two', rating: 2, body: 'Made up as well.', approved_at: '2026-12-21T09:00:00Z' });
  let d = await list({ reviews: [review(ONE), two], blocks: [WALL], live: { blocks: [heldWall(review(ONE))] } });
  ok('the one in the live version is on the site', by(d, ONE).on_site === true && by(d, ONE).site_reply === '');
  ok('one approved since isn’t yet', !('on_site' in by(d, TWO)));
  d = await list({ reviews: [review(ONE, { owner_reply: 'Thank you, Rae.' })], blocks: [WALL], live: { blocks: [heldWall(review(ONE, { owner_reply: 'Thanks.' }))] } });
  eq('the reply on the site is the one it was published with', [by(d, ONE).owner_reply, by(d, ONE).site_reply], ['Thank you, Rae.', 'Thanks.']);
  d = await list({ reviews: [review(ONE, { status: 'hidden' })], blocks: [WALL], live: { blocks: [heldWall(review(ONE))] } });
  ok('one hidden since is still there until the next publish', by(d, ONE).on_site === true && by(d, ONE).status === 'hidden');
  d = await list({ reviews: [review(ONE, { approved_at: '2026-12-21T09:00:00Z' })], blocks: [WALL], live: { blocks: [heldWall(review(ONE))] } });
  ok('hidden and approved again: the same words are the same review, whatever day it was approved', by(d, ONE).on_site === true);
  d = await list({ reviews: [review(ONE, { status: 'pending', approved_at: null })], blocks: [WALL], live: { blocks: [heldWall(review(TWO, { body: 'Another one.' }))] } });
  ok('one waiting for a yes never is', !('on_site' in by(d, ONE)));
  d = await list({ reviews: [review(ONE)], blocks: [], live: { blocks: [], pages: [{ slug: 'reviews', title: 'Reviews', blocks: [heldWall(review(ONE))] }] } });
  ok('…on a page of its own as on Home', by(d, ONE).on_site === true && d.wall.live_on[0] === 'Reviews');
  d = await list({ reviews: [review(ONE)], blocks: [WALL], live: { blocks: [heldWall(review(ONE))] }, more: {
    presence_publishes: [sent(OLD, '2026-12-20T09:00:00Z'), sent(SNAP, '2026-12-19T09:00:00Z'), sent(SNAP, '2026-12-21T09:00:00Z', 'failed')], presence_snapshots: [version(SNAP, [heldWall(review(ONE))]), version(OLD, [])] } });
  ok('it goes by the newest version that went live, not one before it nor one that failed', d.wall.live_on.length === 0 && !('on_site' in by(d, ONE)));
}

// ═══ what it can't tell, it doesn't say ═══
{
  let d = await list({ site: { ...LIVE, edition: 'monitor' }, reviews: [review(ONE)] });
  ok('a website hosted elsewhere: no page of ours, and nothing said of one', d.status === 200 && d.wall === null && d.reviews.length === 1);
  for (const [t, name] of [['presence_settings', 'the draft'], ['presence_publishes', 'the last publish'], ['presence_snapshots', 'the live version']]) {
    d = await list({ reviews: [review(ONE)], blocks: [WALL], live: { blocks: [heldWall(review(ONE))] }, refused: t });
    ok(`${name} can’t be read: the list still comes, and nothing is said of where`, d.status === 200 && d.wall === null && d.reviews.length === 1 && !('on_site' in d.reviews[0]), JSON.stringify(d.wall));
  }
}
{
  const w = wallsOn([WALL, { ...WALL, max: 30 }], null);
  eq('two walls on one page are one place, and the longer one counts', [w.on, w.max], [['Home'], 30]);
  eq('nothing, or something else, is no place', [wallsOn(null, 'x').on, wallsOn([{ type: 'reviews', rating: 5, count: 3 }], [null, 7, {}]).on], [[], []]);
}

// ═══ the page's words ═══
{
  const src = editorSource();
  const S = { site: { edition: 'presence' } };
  const make = (names) => new Function('S', `${names.map((n) => fnBody(src, n)).join('\n')}; return { ${names.join(', ')} };`)(S);
  let W = {}; try { W = make(['rvPages', 'rvWhere', 'rvMark', 'rvSaid']); } catch (e) { ok('the page has the words', false, e.message); }
  const wall = (over = {}) => ({ on: ['Home'], live_on: ['Home'], max: 12, published: true, ...over });
  const line = (w, n = 1) => (W.rvWhere ? W.rvWhere(w, n) : '');
  eq('on no page', line(wall({ on: [], live_on: [] })), 'On no page yet. They show once a page has a Reviews wall.');
  eq('…the same on a site never published', line(wall({ on: [], live_on: [], published: false })), 'On no page yet. They show once a page has a Reviews wall.');
  eq('on Home', line(wall()), 'On your Home page.');
  eq('on two pages', line(wall({ on: ['Home', 'About'], live_on: ['Home', 'About'] })), 'On your Home and About pages.');
  eq('on three', line(wall({ on: ['Home', 'About', 'Reviews'], live_on: ['Home', 'About', 'Reviews'] })), 'On your Home, About and Reviews pages.');
  eq('the wall was added since the last publish', line(wall({ live_on: [] })), 'On your Home page after your next publish.');
  eq('never published', line(wall({ live_on: [], published: false })), 'On your Home page once your site is published.');
  eq('the wall was taken off since', line(wall({ on: [] })), 'On your Home page until your next publish. The Reviews wall has been taken off it.');
  eq('…off two pages', line(wall({ on: [], live_on: ['Home', 'About'] })), 'On your Home and About pages until your next publish. The Reviews wall has been taken off them.');
  eq('it moved', line(wall({ on: ['About'] })), 'On your Home page now, and on your About page after your next publish.');
  eq('more than the wall shows', line(wall(), 13), 'On your Home page. The wall shows the newest 12.');
  eq('…exactly as many: nothing to add', line(wall(), 12), 'On your Home page.');
  eq('not known: how it works, and no claim', line(null), 'They show where a page has a Reviews wall, once you publish.');
  S.site.edition = 'monitor';
  eq('a website hosted elsewhere', line(null), 'Your website is hosted somewhere else, so they stay here.');
  S.site.edition = 'presence';

  const mark = (r, w = wall(), place = 0) => (W.rvMark ? W.rvMark({ status: 'approved', owner_reply: '', ...r }, w, place) : 'none');
  eq('one approved since the last publish', mark({}), 'After your next publish');
  eq('one a visitor sees now needs no word', mark({ on_site: true, site_reply: '' }), '');
  eq('a reply written since', mark({ on_site: true, site_reply: '', owner_reply: 'Thank you.' }), 'Your reply shows after your next publish');
  eq('a reply taken off since', mark({ on_site: true, site_reply: 'Thank you.' }), 'Your reply comes off with your next publish');
  eq('one hidden since', mark({ on_site: true, status: 'hidden' }), 'On your site until your next publish');
  eq('…hidden and never up: nothing', mark({ status: 'hidden' }), '');
  eq('one waiting for a yes: nothing', mark({ status: 'pending' }), '');
  eq('no page, or none live yet, or never published: the line over them says it for all', [mark({}, wall({ on: [], live_on: [] })), mark({}, wall({ live_on: [] })), mark({}, wall({ live_on: [], published: false })), mark({ on_site: true }, wall({ on: [] }))], ['', '', '', '']);
  eq('older than the wall shows: no promise', mark({}, wall(), 12), '');
  eq('…and pushed off it by newer ones', mark({ on_site: true, site_reply: '' }, wall(), 12), 'On your site until your next publish');
  eq('not known: nothing', mark({}, null), '');

  const said = (did, r = {}, w = wall()) => (W.rvSaid ? W.rvSaid(did, { status: 'approved', owner_reply: '', ...r }, w) : '');
  eq('Approve says when it shows', [said('approve'), said('approve', {}, wall({ published: false }))], ['Approved. It shows after your next publish.', 'Approved. It shows once your site is published.']);
  eq('…what is missing', said('approve', {}, wall({ on: [], live_on: [] })), 'Approved. It shows once a page has a Reviews wall.');
  eq('…and no more than is known', [said('approve', {}, null), said('approve', { on_site: true })], ['Approved.', 'Approved. It stays on your site.']);
  eq('…a hidden one approved again after the wall was taken off isn’t staying', said('approve', { on_site: true }, wall({ on: [] })), 'Approved. It shows once a page has a Reviews wall.');
  eq('Hide says whether a visitor still reads it', [said('hide'), said('hide', { on_site: true })], ['Hidden. It won’t show on your site.', 'Hidden. It comes off your site with your next publish.']);
  eq('a reply', [said('reply', { owner_reply: 'Thank you.' }), said('reply', { owner_reply: 'Thank you.', status: 'pending' }), said('reply', { owner_reply: 'Thank you.' }, wall({ on: [], live_on: [] }))], ['Reply saved. It shows after your next publish.', 'Reply saved.', 'Reply saved.']);
  eq('…the same words a visitor already reads', said('reply', { on_site: true, owner_reply: 'Thank you.', site_reply: 'Thank you.' }), 'Reply saved.');
  eq('…taken off', [said('reply'), said('reply', { site_reply: 'Thank you.', on_site: true })], ['Reply removed.', 'Reply removed. It comes off your site with your next publish.']);
}

// ═══ the same claim elsewhere ═══
{
  const items = composeDoNext({ siteId: SITE, needs: [], health: null, search: null, ai: null, ideas: [], reviews: { googleUnreplied: 0, pending: 1 } }, { decided: {} }, '2026-12-22T18:00:00Z', '2026-12-22').items;
  const it = items.find((x) => x.key === 'reviews:pending') || {};
  eq('a client’s Do next doesn’t promise it either', [it.title, it.sub], ['Approve a new review', 'None shows on their site until you do.']);
}

console.log(`\n${pass} passed, ${fail} failed${failed.length ? `: ${failed.join('; ')}` : ''}`);
if (fail) Deno.exit(1);
