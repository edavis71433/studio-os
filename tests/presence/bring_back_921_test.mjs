// ── A removed blog post comes back whole (builder item 921) ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/bring_back_921_test.mjs
// Live check, Dec 22 2026: Remove on a post began to work that night (item 903), and nothing brought one back:
// "Removed" came with no Undo, the post wasn't in Recently deleted, and Services, reviews and questions said the
// same bare word. The row was only ever marked as deleted. Now it is listed for 30 days and comes back as it was.
//   A  the whole walk, asked of the real router: a live post removed, listed, brought back, and the draft is the one it was;
//   B  what comes with it: its photo out of the Trash, its time to go out (or a draft, when that has passed), its own
//      address, and whether the live site still shows it;
//   C  Services, reviews and questions, shown or hidden as they were, in their place, within the site's number;
//   D  what must not happen: another site's post, one past its 30 days, a read that failed read as "nothing there";
//   E  who may, and what the history says;
//   F  the publish list says which post is new to the live site, so a card never says Live before it is.
import { askServer } from './fresh_server.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const NOW = '2026-12-22T18:00:00Z';
const restoreClock = pinClock(NOW);   // 10 AM in Burbank

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 700)}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const days = (n) => new Date(Date.parse(NOW) + n * 86_400_000).toISOString();

const id = (k, n) => `${k}000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const SITE = id('5a', 1), OTHER = id('5a', 2), CLIENT = id('cc', 1), OWNER = id('0e', 1), COOWNER = id('0e', 2), STAFF = id('0e', 3), SNAP = id('5b', 1), PHOTO = id('ff', 1), INLINE = id('ff', 2);
const POST = id('b1', 1), DRAFT = id('b1', 2), LATER = id('b1', 3), OLDER = id('b1', 4);
const post = (pid, over = {}) => ({ id: pid, site_id: SITE, title: 'Summer patio is open', slug: 'summer-patio-is-open', body_md: `Come by.\n\n![Our patio](media:${INLINE})`, excerpt: 'Come by.', hero_media_id: PHOTO, status: 'published', published_at: '2026-12-10T17:00:00Z',
  noindex: false, tags: ['patio', 'summer'], category: 'news', author: 'maria', created_at: '2026-12-09T17:00:00Z', updated_at: '2026-12-10T17:00:00Z', deleted_at: null, ...over });
const photo = (mid, over = {}) => ({ id: mid, site_id: SITE, storage_path: `presence-media/${SITE}/${mid}.jpg`, alt_text: 'Our patio', mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, metadata: {}, deleted_at: null, trashed_at: null, created_at: '2026-12-01T00:00:00Z', ...over });
const base = (over = {}) => ({
  clients: [{ id: CLIENT, name: 'Marlow Kitchen', email: 'owner@marlow.example', user_id: OWNER }], memberships: [], tenants: [],
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', last_published_at: '2026-12-15T00:00:00Z' }],
  presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', plan: 'studio_os' }],
  presence_site_members: [{ id: id('5e', 1), site_id: SITE, email: 'co@marlow.example', user_id: COOWNER, role: 'business_owner', status: 'active', can_publish: false }, { id: id('5e', 2), site_id: SITE, email: 'staff@marlow.example', user_id: STAFF, role: 'business_staff', status: 'active', can_publish: false }],
  presence_identity: [{ site_id: SITE, business_name: 'Marlow Kitchen', tagline: '', email: 'hello@marlow.example' }],
  presence_settings: [{ site_id: SITE, post_categories: [{ id: 'news', name: 'News' }], post_authors: [{ id: 'maria', name: 'Maria Lopez' }], blocks: [], pages: [] }],
  presence_posts: [post(OLDER, { title: 'We are hiring', slug: 'we-are-hiring', published_at: '2026-12-01T17:00:00Z' }), post(POST), post(DRAFT, { title: 'New menu', slug: 'new-menu', status: 'draft', published_at: null }), post(LATER, { title: 'Winter hours', slug: 'winter-hours', status: 'scheduled', published_at: days(3) })],
  presence_media: [photo(PHOTO), photo(INLINE)], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_locations: [], presence_redirects: [], presence_change_events: [],
  presence_publishes: [{ id: id('9b', 1), site_id: SITE, status: 'live', kind: 'publish', snapshot_id: SNAP, created_at: '2026-12-15T00:00:00Z', completed_at: '2026-12-15T00:00:05Z' }],
  presence_snapshots: [], ...over,
});

const db = installFakePostgrest({ unique: { presence_posts: [['site_id', 'slug']] } });

// ═══ A. the whole walk, through the router ═══
{
  // the live site is the draft as it stands: one publish, nothing waiting
  const { readDraft } = await import('../../supabase/functions/presence/lib/draft_hash.ts');
  db.reset(base());
  const { snapshot, mediaManifest } = await readDraft(db.tables.presence_sites[0]);
  const tables = base({ presence_snapshots: [{ id: SNAP, site_id: SITE, content: JSON.parse(JSON.stringify(snapshot.content)), posts: JSON.parse(JSON.stringify(snapshot.content.posts)), media_manifest: mediaManifest, content_contract_version: snapshot.content_contract_version, template_slug: 'business-classic', template_version: '1.0.0' }] });
  const world = { users: { 'jwt-owner': { id: OWNER, email: 'owner@marlow.example' }, 'jwt-co': { id: COOWNER, email: 'co@marlow.example' }, 'jwt-staff': { id: STAFF, email: 'staff@marlow.example' } }, ownSite: { 'jwt-owner': SITE }, tables, at: NOW };
  const by = (jwt) => (method, route, body) => ({ method, route, body, jwt }), q = by('jwt-co');
  const [posts0, changes0, removed, posts1, changes1, list, back, posts2, changes2, list2, twice] = await askServer([
    q('GET', '/posts'), q('GET', '/changes'), q('DELETE', `/posts/${POST}`), q('GET', '/posts'), q('GET', '/changes'), q('GET', '/posts/deleted'),
    q('POST', `/posts/${POST}/restore`, {}), q('GET', '/posts'), q('GET', '/changes'), q('GET', '/posts/deleted'), q('POST', `/posts/${POST}/restore`, {}),
  ], world);
  const saw = (r) => (r.body?.data || []).map((p) => p.id), row = (r) => (r.body?.data || []).find((p) => p.id === POST);
  ok('A1 four posts, nothing waiting to be published', posts0.status === 200 && saw(posts0).length === 4 && changes0.body?.data?.count === 0, [posts0.error, posts0.status, changes0.body?.data?.changes]);
  ok('A2 Remove takes it off the list, and its page off the site with the next publish', removed.status === 200 && !saw(posts1).includes(POST) && same((changes1.body?.data?.changes || []).map((c) => c.sentence), ['The blog post “Summer patio is open” comes off your site.']), [removed.status, changes1.body?.data?.changes]);
  const l = list.body?.data?.[0] || {};
  ok('A3 it is listed among what was deleted, by name, with the day, the 30 days left, and that the live site still shows it', list.status === 200 && list.body?.data?.length === 1 && l.id === POST && l.title === 'Summer patio is open' && l.status === 'published' && l.days_left === 30 && !!l.deleted_at && l.on_live === true, [list.status, list.body]);
  ok('A4 brought back, the answer is the post itself', back.status === 200 && back.body?.data?.id === POST && same({ ...row(posts0), updated_at: 0 }, { ...back.body.data, updated_at: 0, on_live: undefined }), [back.status, back.body, row(posts0)]);
  ok('A5 …with its picture, date, tags, category and author', same([row(posts2)?.hero_media_id, row(posts2)?.published_at, row(posts2)?.tags, row(posts2)?.category, row(posts2)?.author], [PHOTO, '2026-12-10T17:00:00Z', ['patio', 'summer'], 'news', 'maria']), row(posts2));
  ok('A6 …and in its place: the draft is the one it was, to the last letter, and nothing waits', !!changes0.body?.data?.draft_hash && changes2.body?.data?.draft_hash === changes0.body.data.draft_hash && changes1.body?.data?.draft_hash !== changes0.body.data.draft_hash && changes2.body?.data?.count === 0, [changes0.body?.data?.draft_hash, changes2.body?.data]);
  ok('A7 it is on the list of deleted posts no more', list2.status === 200 && same(list2.body?.data, []), list2.body);
  ok('A8 a second press finds it back already: no fault, and nothing written twice', twice.status === 200 && twice.body?.data?.id === POST && twice.tables.presence_change_events.length === back.tables.presence_change_events.length, [twice.status, twice.body]);
  const line = back.tables.presence_change_events.at(-1) || {};
  ok('A9 the history has a line for it, and one that counts as a change to the site', line.entity_type === 'post' && line.entity_id === POST && !['publish', 'restore', 'launch', 'preview'].includes(line.entity_type) && /^Put back/.test(line.summary || ''), line);
}

{
  // the owner by their own sign-in, and a Staff seat, which can't delete but can put back
  const { readDraft } = await import('../../supabase/functions/presence/lib/draft_hash.ts');
  db.reset(base()); const { snapshot, mediaManifest } = await readDraft(db.tables.presence_sites[0]);
  const tables = base({ presence_snapshots: [{ id: SNAP, site_id: SITE, content: JSON.parse(JSON.stringify(snapshot.content)), posts: JSON.parse(JSON.stringify(snapshot.content.posts)), media_manifest: mediaManifest, content_contract_version: snapshot.content_contract_version, template_slug: 'business-classic', template_version: '1.0.0' }] });
  const own = (method, route, body) => ({ method, route, body, jwt: 'jwt-owner' }), staff = (method, route, body) => ({ method, route, body, jwt: 'jwt-staff' });
  const [gone, l1, back, l2, no, gone2, staffBack] = await askServer([
    own('DELETE', `/posts/${POST}`), own('GET', '/posts/deleted'), own('POST', `/posts/${POST}/restore`, {}), own('GET', '/posts/deleted'),
    staff('DELETE', `/posts/${POST}`), own('DELETE', `/posts/${POST}`), staff('POST', `/posts/${POST}/restore`, {}),
  ], { users: { 'jwt-owner': { id: OWNER, email: 'owner@marlow.example' }, 'jwt-staff': { id: STAFF, email: 'staff@marlow.example' } }, ownSite: { 'jwt-owner': SITE }, tables, at: NOW });
  const at = (r) => (r.tables.presence_posts || []).find((p) => p.id === POST)?.deleted_at;
  ok('A10 the owner’s own sign-in does the same', gone.status === 200 && !!at(gone) && l1.body?.data?.length === 1 && back.status === 200 && !at(back) && same(l2.body?.data, []), [gone.status, l1.body, back.body]);
  ok('A11 Staff can’t remove one, and can put one back', no.status === 403 && !at(no) && gone2.status === 200 && staffBack.status === 200 && !at(staffBack), [no.status, no.body, staffBack.status, staffBack.body]);
}

// ═══ the rest, on the real handlers ═══
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');
const { handleCollection } = await import('../../supabase/functions/presence/routes/content.ts');
const { handleDeletedPosts, handleItemRestore } = await import('../../supabase/functions/presence/routes/deleted_pages.ts');
const site = base().presence_sites[0], owner = { kind: 'client', userId: OWNER, email: 'owner@marlow.example', jwt: 'j', requestId: 't' };
const req = (method, route, body) => new Request(`https://fn.test/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const T = () => db.tables, rowOf = (table, rid) => T()[table].find((r) => r.id === rid);
const call = (method, kind, rid, body) => handleCollection(req(method, `/${kind}${rid ? '/' + rid : ''}`, body), svc, site, owner, kind, rid || null, {}).then(res);
const remove = (kind, rid) => call('DELETE', kind, rid);
const restore = (kind, rid, body) => handleItemRestore(req('POST', `/${kind}/${rid}/restore`, body || {}), svc, site, owner, kind, rid, {}).then(res);
const listed = async () => (await handleDeletedPosts(site, {}).then(res));

// ═══ B. what comes with it ═══
{
  db.reset(base()); await remove('posts', POST);
  rowOf('presence_media', PHOTO).deleted_at = rowOf('presence_media', PHOTO).trashed_at = days(0); rowOf('presence_media', PHOTO).metadata = { trashed_by: 'Maria' };
  rowOf('presence_media', INLINE).deleted_at = rowOf('presence_media', INLINE).trashed_at = days(0);
  const r = await restore('posts', POST);
  ok('B1 a photo of it that went in the Trash meanwhile comes out with it, the cover and the one in its words', r.status === 200 && !rowOf('presence_media', PHOTO).trashed_at && !rowOf('presence_media', INLINE).trashed_at, T().presence_media);

  db.reset(base()); await remove('posts', LATER);
  let b = await restore('posts', LATER);
  ok('B2 a scheduled post whose time is still ahead keeps it', b.status === 200 && b.body.data.status === 'scheduled' && b.body.data.published_at === days(3) && !b.body.data.time_passed, b.body);
  db.reset(base({ presence_posts: [post(LATER, { title: 'Winter hours', slug: 'winter-hours', status: 'scheduled', published_at: days(-1), deleted_at: days(-2) })] }));
  b = await restore('posts', LATER);
  ok('B3 …and one whose time has passed comes back as a draft, never straight onto the site', b.status === 200 && b.body.data.status === 'draft' && b.body.data.published_at === null && b.body.data.time_passed === true && rowOf('presence_posts', LATER).status === 'draft', b.body);

  // its address stays its own: the live site shows it until the next publish, and older versions name it
  db.reset(base()); await remove('posts', POST);
  const fresh = await call('POST', 'posts', null, { title: 'Summer patio is open', status: 'draft' });
  ok('B4 a new post with the title of a removed one is saved, under the next free address', fresh.status === 201 && fresh.body.data.slug === 'summer-patio-is-open-2' && rowOf('presence_posts', POST).slug === 'summer-patio-is-open', fresh.body);
  b = await restore('posts', POST);
  ok('B5 …and the old one comes back beside it under its own', b.status === 200 && b.body.data.slug === 'summer-patio-is-open' && !rowOf('presence_posts', POST).deleted_at && !rowOf('presence_posts', fresh.body.data.id).deleted_at, b.body);
  await remove('posts', POST);
  const asks = [await call('PATCH', 'posts', DRAFT, { slug: 'summer-patio-is-open' }), await call('POST', 'posts', null, { title: 'Another', status: 'draft', slug: 'summer-patio-is-open' })];
  ok('B6 asked for by its address, the answer says a removed post had it and names a free one; nothing is saved', asks.every((r) => r.status === 409 && r.body.error === 'address_taken' && r.body.free === 'summer-patio-is-open-3' && /^A post you removed had that web address/.test(r.body.message)) && rowOf('presence_posts', DRAFT).slug === 'new-menu' && !T().presence_posts.some((p) => p.title === 'Another'), asks.map((r) => r.body));
  db.reset(base());
  const clash = await call('PATCH', 'posts', DRAFT, { slug: 'summer-patio-is-open' });
  ok('B7 …and one another post on the site has, that another post has it', clash.status === 409 && clash.body.error === 'address_taken' && clash.body.free === 'summer-patio-is-open-2' && /^Another post already has that web address/.test(clash.body.message) && rowOf('presence_posts', DRAFT).slug === 'new-menu', clash.body);
  const own = await call('PATCH', 'posts', POST, { slug: 'summer-patio-is-open', excerpt: 'Come by soon.' });
  ok('B8 a post keeps its own address', own.status === 200 && own.body.data.excerpt === 'Come by soon.', own.body);

  // is it on the live site? Never guessed
  const snap = (posts) => ({ presence_snapshots: [{ id: SNAP, site_id: SITE, content: { posts }, posts }] });
  const says = async (over) => { db.reset(base(over)); await remove('posts', POST); return [(await listed()).body.data[0].on_live, (await restore('posts', POST)).body.data.on_live]; };
  ok('B9 it says whether the live site shows it: yes, no after a publish without it, and no on a site never published', same([await says(snap([{ id: POST }])), await says(snap([{ id: OLDER }])), await says({ ...snap([]), presence_publishes: [] })], [[true, true], [false, false], [false, false]]));
  db.reset(base(snap([{ id: POST }]))); await remove('posts', POST); db.fail.add('presence_snapshots');
  const dark = [(await listed()).body, (await restore('posts', POST)).body]; db.fail.delete('presence_snapshots');
  ok('B10 …and when that can’t be read it says nothing about it, and the post still comes back', dark[0].data[0].on_live === null && dark[1].data.id === POST && !('on_live' in dark[1].data) && !rowOf('presence_posts', POST).deleted_at, dark);
}

// ═══ C. services, reviews and questions ═══
for (const [kind, table, seed] of [
  ['offerings', 'presence_offerings', { name: 'Drain cleaning', category: 'Services', description: 'Same day.', price_text: '$120', media_id: PHOTO }],
  ['testimonials', 'presence_testimonials', { quote: 'Quick and tidy.', author: 'Sam', source: 'Google', quote_date: '2026-11-01' }],
  ['faqs', 'presence_faqs', { question: 'Do you come to me?', answer: 'Yes.' }],
]) {
  const rows = () => [1, 2, 3].map((n) => ({ id: id('d1', n), site_id: SITE, ...seed, is_visible: n !== 2, sort_order: n, created_at: `2026-12-0${n}T00:00:00Z`, updated_at: '2026-12-01T00:00:00Z', deleted_at: null }));
  db.reset(base({ [table]: rows() }));
  const before = (await call('GET', kind)).body.data;
  await remove(kind, id('d1', 1)); await remove(kind, id('d1', 2));
  const shown = await restore(kind, id('d1', 1), { is_visible: true }), hidden = await restore(kind, id('d1', 2), { is_visible: false });
  const after = (await call('GET', kind)).body.data;
  ok(`C1 ${kind}: one that was shown comes back shown, one that was hidden stays hidden, each in its place`, shown.status === 200 && hidden.status === 200 && same(after.map((r) => ({ ...r, updated_at: 0 })), before.map((r) => ({ ...r, updated_at: 0 }))), { shown: shown.body, hidden: hidden.body, after });
}
{
  // the site's number (builder item 527): no list goes over it by the back way
  const { limitFor } = await import('../../supabase/functions/presence/lib/site_limits.ts');
  const { getTemplate } = await import('../../supabase/functions/presence/lib/render.ts');
  const max = limitFor(getTemplate('business-classic', '1.0.0').manifest, 'faqs');
  const faq = (n, over = {}) => ({ id: `d2000000-0000-4000-8000-${String(n).padStart(12, '0')}`, site_id: SITE, question: 'Q' + n, answer: 'A', is_visible: true, sort_order: n, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null, ...over });
  db.reset(base({ presence_faqs: [...Array.from({ length: max }, (_, i) => faq(i + 1)), faq(999, { is_visible: false, deleted_at: days(0) })] }));
  const r = await restore('faqs', faq(999).id, { is_visible: true });
  ok('C2 a full list refuses one more with its own sentence, and the row stays where it was', max > 0 && r.status === 422 && r.body.error === 'list_full' && !!rowOf('presence_faqs', faq(999).id).deleted_at, [max, r.body]);
  const h = await restore('faqs', faq(999).id, { is_visible: false });
  ok('C3 …and takes it back hidden, which shows nothing more', h.status === 200 && h.body.data.is_visible === false, h.body);
}

// ═══ D. what must not happen ═══
{
  db.reset(base({ presence_posts: [post(POST, { deleted_at: days(-31) }), post(DRAFT, { slug: 'a', deleted_at: days(-29) }), post(OLDER, { slug: 'b', site_id: OTHER, deleted_at: days(-1) })] }));
  const l = await listed();
  ok('D1 the list has only this site’s, from the last 30 days, with the days left', l.status === 200 && same(l.body.data.map((x) => [x.id, x.days_left]), [[DRAFT, 1]]) && l.body.keep_days === 30, l.body);
  const old = await restore('posts', POST), theirs = await restore('posts', OLDER);
  ok('D2 past its days it isn’t kept any more, and another site’s post is not this site’s to bring back', old.status === 404 && theirs.status === 404 && /kept/.test(old.body.message) && !!rowOf('presence_posts', POST).deleted_at && !!rowOf('presence_posts', OLDER).deleted_at, [old.body, theirs.body]);
  db.reset(base()); await remove('posts', POST);
  db.fail.add('presence_posts');
  const lf = await listed(), rf = await restore('posts', POST);
  db.fail.delete('presence_posts');
  ok('D3 when the posts can’t be read, both say so and nothing is taken for "none"', lf.status === 502 && rf.status === 502 && !!rowOf('presence_posts', POST).deleted_at, [lf, rf]);
  const bad = await restore('posts', 'nope');
  ok('D4 a reference that isn’t one is refused', bad.status === 400);
}

// ═══ E. who may, and what the history says ═══
{
  const R = await import('../../supabase/functions/presence/lib/site_roles.ts');
  ok('E1 bringing one back is an edit, as with a page; taking one away still asks for delete', ['offerings', 'testimonials', 'faqs', 'posts'].every((k) => R.contentWriteNeeds(`/${k}/${POST}/restore`, 'POST') === 'edit' && R.contentWriteNeeds(`/${k}/${POST}`, 'DELETE') === 'delete'));
  ok('E2 a Designer sees what was deleted and brings it back, as with pages', ['GET /posts/deleted', `POST /posts/${POST}/restore`, `POST /offerings/${POST}/restore`].every((x) => R.siteSeatAllowed('designer', x.split(' ')[1], x.split(' ')[0])));
  const { describeEvent } = await import('../../supabase/functions/presence/lib/change_log.ts');
  db.reset(base({ presence_offerings: [{ id: id('d1', 1), site_id: SITE, name: 'Drain cleaning', category: 'Services', is_visible: true, sort_order: 1, deleted_at: null }] }));
  await remove('posts', POST); await restore('posts', POST); await remove('offerings', id('d1', 1)); await restore('offerings', id('d1', 1), { is_visible: true });
  const said = T().presence_change_events.map((e) => describeEvent({ ...e, id: '', at: '', source: 'event', actor: null, fields: e.detail?.fields || [] }, undefined, new Map([[POST, 'Summer patio is open'], [id('d1', 1), 'Drain cleaning']]))?.text);
  ok('E3 the Changes page says removed, then put back, by name', same(said, ['removed “Summer patio is open”', 'put back “Summer patio is open”', 'removed “Drain cleaning”', 'put back “Drain cleaning”']), said);
}

// ═══ F. the publish list marks a post the live site hasn't got, and no other ═══
{
  const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
  const content = { identity: { business_name: 'Marlow Kitchen', description: '', phone: '', email: '' }, locations: [], settings: {}, offerings: [], testimonials: [], faqs: [], posts: [], redirects: [] };
  const one = (pid, over = {}) => ({ id: pid, title: 'Summer patio is open', slug: 'summer-patio-is-open', body_md: 'Come by.', excerpt: '', published_at: days(-12), ...over });
  const about = (draft, live) => describeChanges({ ...content, posts: draft }, { ...content, posts: live }).changes.filter((c) => c.section === 'updates').map((c) => [c.entity_id, c.new_post === true]);
  ok('F1 one that is back after a publish went without it is new to the site', same(about([one(POST), one(DRAFT, { slug: 'a' })], [one(DRAFT, { slug: 'a' })]), [[POST, true]]), about([one(POST)], []));
  ok('F2 an edit, one that comes off, and one that came back unchanged aren’t', same(about([one(POST, { title: 'Now open late' })], [one(POST), one(DRAFT, { slug: 'a' })]), [[POST, false], [DRAFT, false]]) && about([one(POST)], [one(POST)]).length === 0,
    about([one(POST, { title: 'Now open late' })], [one(POST), one(DRAFT, { slug: 'a' })]));
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ A REMOVED POST COMES BACK, ITEM 921: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
