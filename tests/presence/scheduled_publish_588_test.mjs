// ── Builder item 588: two scheduled-publish loose ends (full test of Nov 30 2026) ──
// 1. After the scheduler sent a blog post out, the editor's next save was refused as "changed by
//    an automatic update", though nothing it held had changed. Traced: ops/scheduled_posts.ts marks
//    the post published, which puts it in the draft (the draft holds published posts only) and so
//    moves the draft's version, which the open editor still named from before. A save whose version
//    is the draft as it is but for the posts the scheduler sent out lately goes ahead; anyone
//    else's change still refuses it, and so does a post's own save.
// 2. Needs you, the client's Overview and Do next said "changes are sitting unpublished" beside a
//    publish set for 11:10 PM. A publish set for later that holds every change says when it goes,
//    with Cancel; changes made after it was set still wait, and the row says when it goes.
// Real code, in-memory PostgREST. All names made up.
//   deno run --allow-read --allow-env --allow-net tests/presence/scheduled_publish_588_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-11-30T06:56:00Z');   // 10:56 PM Pacific on the night of the full test: the scheduler's tick and the Needs you rows read this clock
const db = installFakePostgrest({});
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
const { guardStaleDraft, noteDraftBefore, withDraftVersion, DRAFT_VERSION_HEADER } = await import('../../supabase/functions/presence/lib/optimistic_lock.ts');
const { readDraft } = await import('../../supabase/functions/presence/lib/draft_hash.ts');
const { needsYouPayload, publishTimeWords } = await import('../../supabase/functions/presence/agency/needs_you.ts');
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1');
const site = { id: SITE, client_id: uuid('2'), status: 'live', edition: 'presence', template_slug: 'harbor', template_version: '1.0.0' };
const cors = { 'Access-Control-Allow-Origin': 'https://x' };
const put = (route, ifMatch) => new Request('http://x/functions/v1/presence' + route, { method: route.startsWith('/posts') ? 'PATCH' : 'PUT', headers: { 'If-Match': ifMatch } });
const HOURS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '08:00', close: '17:00' }] }));
const post = (c, title, status) => ({ id: uuid(c), site_id: SITE, title, slug: title.toLowerCase().replace(/[^a-z]+/g, '-'), body_md: 'Words.', excerpt: '', status, published_at: '2026-11-29T07:05:00Z', updated_at: '2026-11-29T06:55:00Z', tags: [], noindex: false, deleted_at: null });
const SCHEDULED_SAID = 'A scheduled blog post went out';
const seed = () => db.reset({
  presence_identity: [{ site_id: SITE, business_name: 'Greenway Lawn Co', description: 'Lawn care in Burbank.', phone: '555-0147' }],
  presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles', hours: HOURS, city: 'Burbank' }],
  presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_media: [], presence_reviews: [],
  presence_settings: [{ site_id: SITE, blocks: [{ type: 'richtext', title: 'Welcome', body: 'Hello.' }], pages: [] }],
  presence_dev_customizations: [], presence_content_library: [],
  presence_posts: [post('a', 'Fall lawn care', 'published'), post('b', 'December openings', 'scheduled')],
  presence_change_events: [],
});
// what ops/scheduled_posts.ts does when the post's time comes
const scheduler = (c) => {
  db.tables.presence_posts.find((p) => p.id === uuid(c)).status = 'published';
  db.tables.presence_change_events.push({ id: crypto.randomUUID(), site_id: SITE, entity_type: 'post', entity_id: uuid(c), action: 'update', summary: SCHEDULED_SAID, actor_kind: 'system', created_at: new Date().toISOString() });
};
const versionNow = async () => (await readDraft(site)).hash;

// ═══ 1. the scheduler's own work is nobody's change ═══
{
  seed();
  const before = await versionNow();   // what the open editor named
  scheduler('b');
  const after = await versionNow();
  ok('the scheduled post going out moves the draft’s version (the cause, traced)', before !== after);

  const req = put('/settings', before);
  await noteDraftBefore(req, '/settings', site);
  ok('a save naming the version from before the post went out goes ahead', await guardStaleDraft(req, site, cors) === null);
  await svc(`presence_settings?site_id=eq.${SITE}`, { method: 'PATCH', body: JSON.stringify({ blocks: [{ type: 'richtext', title: 'Welcome', body: 'Hello again.' }] }) });   // the save lands, as a route writes
  const res = await withDraftVersion(req, new Response('{}', { status: 200, headers: cors }));
  ok('…and its answer names the version it left, so the next save is checked against it', res.headers.get(DRAFT_VERSION_HEADER) === await versionNow());
}
{
  seed();
  const before = await versionNow();
  scheduler('b');
  db.tables.presence_identity[0].description = 'Lawn care and hedges in Burbank.';   // someone else's change too
  db.tables.presence_change_events.push({ id: crypto.randomUUID(), site_id: SITE, entity_type: 'identity', action: 'update', summary: 'Changed the description', actor_kind: 'staff', created_at: new Date().toISOString() });
  const req = put('/settings', before);
  await noteDraftBefore(req, '/settings', site);
  const r = await guardStaleDraft(req, site, cors);
  ok('anyone else’s change since still refuses the save', r !== null && r.status === 409);
}
{
  seed();
  const before = await versionNow();
  scheduler('b');
  const req = put(`/posts/${uuid('b')}`, before);
  await noteDraftBefore(req, `/posts/${uuid('b')}`, site);
  const r = await guardStaleDraft(req, site, cors);
  ok('a post’s own save never takes this way: it may hold the post as it was', r !== null && r.status === 409);
}
{
  seed();
  db.tables.presence_posts.push(post('c', 'Holiday hours', 'scheduled'));
  const before = await versionNow();
  scheduler('b'); scheduler('c');
  const req = put('/identity', before);
  await noteDraftBefore(req, '/identity', site);
  ok('two posts sent out since: the save goes ahead', await guardStaleDraft(req, site, cors) === null);
  const middle = await (async () => { seed(); db.tables.presence_posts.push(post('c', 'Holiday hours', 'scheduled')); scheduler('b'); const v = await versionNow(); scheduler('c'); return v; })();
  const req2 = put('/identity', middle);
  await noteDraftBefore(req2, '/identity', site);
  ok('an editor opened between the two goes ahead too', await guardStaleDraft(req2, site, cors) === null);
}
{
  seed();
  const req = put('/settings', 'not-a-version-anyone-had');
  await noteDraftBefore(req, '/settings', site);
  ok('a version nobody had is still refused', (await guardStaleDraft(req, site, cors))?.status === 409);
}

// ═══ 2. Needs you says when the publish set for later goes ═══
{
  ok('the time, in the site’s own zone: tonight', publishTimeWords('2026-11-30T07:10:00Z', 'America/Los_Angeles', '2026-11-30T06:55:00Z') === 'at 11:10 PM');
  ok('tomorrow', publishTimeWords('2026-11-30T17:00:00Z', 'America/Los_Angeles', '2026-11-30T06:55:00Z') === 'tomorrow at 9:00 AM');
  ok('later on', publishTimeWords('2026-12-07T17:00:00Z', 'America/Los_Angeles', '2026-11-30T06:55:00Z') === 'on Mon, Dec 7 at 9:00 AM');
  ok('a zone nobody knows reads as Pacific; a time nobody can read says nothing', publishTimeWords('2026-11-30T07:10:00Z', 'Mars/Olympus', '2026-11-30T06:55:00Z') === 'at 11:10 PM' && publishTimeWords('soon', null, '2026-11-30T06:55:00Z') === '');
  const base = (scheduled) => ({
    nowIso: '2026-11-30T06:56:00Z', today: '2026-11-29', links: [{ site_id: SITE, status: 'active' }], clientNames: { [SITE]: 'Greenway Lawn Co' },
    sites: [{ id: SITE, edition: 'presence', status: 'live', last_published_at: '2026-11-30T06:52:00Z' }],
    lastChange: { [SITE]: '2026-11-30T06:55:00Z' }, scheduled,
  });
  const row = (p) => [...(p.rows || []), ...(p.rest || [])].find((r) => r.key === `publish:${SITE}`);
  const set = { site_id: SITE, scheduled_for: '2026-11-30T07:10:00Z', created_at: '2026-11-30T06:55:30Z', tz: 'America/Los_Angeles' };
  const a = row(needsYouPayload(base([set])));
  ok('a publish set for later that holds every change: "publishes on its own at 11:10 PM", with Cancel', a && a.what === 'publishes on its own at 11:10 PM' && a.verb === 'Cancel' && a.href.endsWith('#publish-scheduled'), JSON.stringify(a));
  const b = row(needsYouPayload(base([{ ...set, created_at: '2026-11-30T06:50:00Z' }])));
  ok('a change made after it was set still waits, and the row says when that publish goes', b && b.what === 'changes are sitting unpublished' && /the publish set for 11:10 PM holds the site as it was before them/.test(b.when) && b.verb === 'Review', JSON.stringify(b));
  const c = row(needsYouPayload(base([])));
  ok('nothing set for later: as before', c && c.what === 'changes are sitting unpublished' && c.when === 'Last change today' && c.verb === 'Review', JSON.stringify(c));
  const d = row(needsYouPayload(base([{ ...set, scheduled_for: '2026-11-30T06:00:00Z' }])));
  ok('a time already gone by is not a publish to wait for', d && d.what === 'changes are sitting unpublished', JSON.stringify(d));
}

console.log(`\n════ SCHEDULED PUBLISH 588: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
