// ── Builder item 914: before the first publish, Home says one thing about it, once ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_words_914_test.mjs
// The Home of a site that had never been published read, on Dec 22 2026, one card under the other:
//   "2 sections need filling in before you can publish"
//   "2 basics are missing"                                 the same thing, a second time
//   "10 changes have waited 161 days to go live … It's one button"      of a site nobody could publish yet
//   "Their website is ready when they are. One look, one button …"      the same
// While something stands in the way of the first publish, only the first is said. "Ready when you are" waits until
// Publish would say yes, by Publish's own check; "changes have waited" is for a site that has been live. This drives
// the evidence, the count, the notes' route, the whole feed, the assistant's facts, the studio's list, its week, the
// health line and the health page. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T18:00:00Z');
const P = '../../supabase/functions/presence';
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const SITE = uuid('a'), CLIENT = uuid('a', 1), LOCK = uuid('b', 1), PHOTO = uuid('c', 1);
const JWT = 'jwt-owner', USER = { id: uuid('a', 9), email: 'owner@example.com' };
const db = installFakePostgrest({ users: { [JWT]: USER }, ownSite: { [JWT]: SITE } });
db.honourSelect = true;   // a row comes back with only the columns the code asked for, as the database gives it

const { notesNow, overOnceLive } = await import(`${P}/moments/contract.ts`);
const { unfinishedOf, unfinishedSectionsOf } = await import(`${P}/lib/unfinished.ts`);
const { validateSnapshot } = await import(`${P}/lib/manifest_validate.ts`);
const { getTemplate } = await import(`${P}/lib/render.ts`);
const { svc } = await import(`${P}/lib/db.ts`);
const M = await import(`${P}/routes/moments.ts`);
const W = await import(`${P}/routes/workspace.ts`);
const { buildGrounding } = await import(`${P}/concierge/grounding.ts`);
const { runMoments } = await import(`${P}/moments/engine.ts`);
const { PROVIDERS, runProviders } = await import(`${P}/evidence/providers.ts`);
const { needsYouPayload } = await import(`${P}/agency/needs_you.ts`);
const { coachRead } = await import(`${P}/lib/health_coach.ts`);
const { composeDoNext } = await import(`${P}/lib/do_next.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);
const { applySnapshotToDraft } = await import(`${P}/lib/draft_writer.ts`);
const { serializeDraft } = await import(`${P}/lib/serializer.ts`);
const { buildWeek, thingsFromNeeds } = await import(`${P}/lib/week_plan.ts`);
const { buildWebsiteHealth } = await import(`${P}/lib/website_health.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const TPL = { template_slug: 'restaurant-classic', template_version: '1.0.0' };
const NEVER = { id: SITE, client_id: CLIENT, status: 'ready', last_published_at: null, custom_domain: null, netlify_site_id: null, edition: 'presence', ...TPL };
const LIVE = { ...NEVER, status: 'live', last_published_at: '2026-12-01T09:00:00Z' };
const HOURS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const PLACE = { id: uuid('f', 1), site_id: SITE, address_line1: '12 Main Street', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', timezone: 'America/Los_Angeles', hours: HOURS, holiday_exceptions: [], created_at: '2026-01-01T00:00:00Z' };
const NOTES = [
  ['missing_basics', 'needs_attention', '2 basics are missing.', 5],
  ['first_publish', 'needs_attention', 'Your website is ready when you are.', 4],
  ['draft_waiting', 'reminder', '10 changes have waited 161 days to go live.', 3],
  ['add_photos', 'opportunity', 'Your site could use some photographs.', 1],
].map(([moment_key, moment_type, headline, importance], i) => ({
  id: uuid('9', i + 1), site_id: SITE, batch_id: uuid('9', 90), moment_key, moment_hash: `m_${i}`, moment_type, headline, summary: 'It is said here.', tone: 'encouraging', dismissable: true, importance, status: 'active',
  supporting_recommendation_ids: [], first_seen_at: '2026-12-22T09:00:00Z', created_at: '2026-12-22T09:00:00Z', expires_at: '2027-01-03T00:00:00Z',
}));
/** the site's whole draft, complete unless `over` says otherwise; `kept` is the count kept on the site (null: count it now) */
function world({ site = NEVER, kept = null, identity = {}, place = {}, settings = {}, media = [], notes = NOTES.slice(0, 3), ...more } = {}) {
  db.reset({
    presence_sites: [{ ...site, unfinished_sections: kept, last_change_at: '2026-12-21T08:00:00.123456+00:00' }],
    presence_identity: [{ site_id: SITE, business_name: 'Copper Line Cafe', description: 'A small cafe.', phone: '(818) 555-0142', email: '', ...identity }],
    presence_locations: place ? [{ ...PLACE, ...place }] : [],
    presence_settings: [{ site_id: SITE, blocks: [], pages: [], ...settings }],
    presence_media: media, presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [],
    presence_moments: structuredClone(notes),
    ...more,
  });
}
const principal = { kind: 'client', userId: USER.id, tenantId: 't-1', role: 'client', email: USER.email, jwt: JWT, requestId: '914', scope: null };
const listOf = async (site) => (await (await quiet(() => M.handleMomentsList(svc, site, {}))).json()).data.map((m) => m.headline);
const feedOf = async (site) => (await (await quiet(() => W.handlePortalFeed(JWT, site, principal, {}))).json()).data;
const homeOf = async (site) => {
  const [notes, feed] = [await listOf(site), await feedOf(site)];
  return { needs: (feed.notices || []).filter((n) => n.kind === 'missing_required').map((n) => n.headline), notes, feed: (feed.moments || []).map((m) => m.headline).sort() };
};
const ONE_BUTTON = 'Your website is ready when you are.', BASICS = '2 basics are missing.', WAITED = '10 changes have waited 161 days to go live.', PHOTOS = 'Your site could use some photographs.';

// ═══ 1. Home, on a site never published ═══
{
  world({ kept: 2 });
  const h = await homeOf(NEVER);
  eq('2 sections to fill in: that is said, in Needs you', h.needs, ['2 sections need filling in before you can publish']);
  eq('…and it is all that is said: no card repeats it, and none says one button', h.notes, []);
  eq('…nor does the Inbox', h.feed, []);

  world({ kept: 0 });
  const done = await homeOf(NEVER);
  eq('nothing in the way: "ready when you are" is said, and nothing asks for what is filled in', [done.needs, done.notes, done.feed], [[], [ONE_BUTTON], [ONE_BUTTON]]);

  world({ kept: 2, notes: [NOTES[0], NOTES[3]] });
  eq('a note about something else stays', (await homeOf(NEVER)).notes, [PHOTOS]);

  // the count can't be read (here: a template this server doesn't have): never "one button", and the basics are still
  // asked for, since Needs you says nothing
  world({ kept: null });
  const unknown = await homeOf({ ...NEVER, template_version: '0.0.1' });
  eq('couldn’t tell: no promise, and the basics are still asked for', [unknown.needs, unknown.notes, unknown.feed], [[], [BASICS], [BASICS]]);
}

// ═══ 2. a site that has been live: as before ═══
{
  world({ site: LIVE, kept: 0 });
  const h = await homeOf(LIVE);
  eq('live: what waits is said, "ready when you are" is over', [h.notes, h.feed], [[BASICS, WAITED], [WAITED, BASICS].sort()]);
  db.log = [];
  await listOf(LIVE);
  ok('…and the notes ask nothing more of the database', db.log.length === 1 && /presence_moments/.test(db.log[0].url), db.log.map((c) => c.url).join(' '));
  const off = { ...LIVE, status: 'paused' };
  world({ site: off, kept: 0 });
  eq('live once, taken offline since: the same', (await homeOf(off)).notes, [BASICS, WAITED]);
}

// ═══ 3. the count is what Publish refuses for, wherever it is ═══
{
  const T = getTemplate(TPL.template_slug, TPL.template_version);
  const snap = (identity = {}, loc = {}, settings = {}) => ({ content: { identity: { business_name: 'Cafe', description: 'A cafe.', phone: '555', ...identity }, locations: loc ? [{ ...PLACE, ...loc }] : [], settings, offerings: [], testimonials: [], faqs: [], posts: [], redirects: [] }, content_contract_version: 1, ...TPL, created_at: '2026-12-22T00:00:00Z' });
  const n = (...a) => { const s = snap(...a); return [unfinishedOf(T.manifest, s), validateSnapshot(s, T.manifest).blockers.length > 0]; };
  eq('a complete draft: none, and Publish agrees', n(), [0, false]);
  eq('no name and no place: the two sections, as before', n({ business_name: '' }, null), [2, true]);
  eq('a note left in square brackets in the tagline: one', n({ tagline: 'Lunch near [your street]' }), [1, true]);
  eq('two notes in one section of the home page: one place', n({}, {}, { blocks: [{ type: 'text', title: 'About [your name]', body: 'Since [the year].' }] }), [1, true]);
  eq('…and one on another page: two places', n({}, {}, { blocks: [{ type: 'text', title: 'About [your name]', body: 'We cook.' }], pages: [{ slug: 'team', title: 'Team', blocks: [{ type: 'text', title: 'Meet [the cook]', body: 'Hello.' }] }] }), [2, true]);
  eq('goes to its customers and hasn’t said where: one', n({}, { goes_to_customers: true, address_line1: '', city: '', region: '', postal_code: '' }), [1, true]);
}

// ═══ 4. and so is what Publish adds to the template's checks ═══
{
  const count = async (over) => { world(over); return quiet(() => unfinishedSectionsOf(NEVER)); };
  eq('a complete draft: none, kept', [await count({}), db.tables.presence_sites[0].unfinished_sections], [0, 0]);
  // a page that asks for a password and has none on this site
  const page = { slug: 'menu-for-staff', title: 'For staff', access: 'password', lock: LOCK, blocks: [{ type: 'text', title: 'Hello', body: 'Staff only.' }] };
  eq('a page with no password set: one', [await count({ settings: { pages: [page] } }), db.tables.presence_sites[0].unfinished_sections], [1, 1]);
  eq('…set: none', await count({ settings: { pages: [page] }, presence_page_locks: [{ id: LOCK, site_id: SITE, salt: 's', iterations: 1, key: 'k' }] }), 0);
  // a first client's site started from another one: its words and photos are still that one's
  const copied = (kept) => [{ id: uuid('d', 1), site_id: SITE, kind: 'proposal', name: RESERVED_NAMES.copiedFrom, body: JSON.stringify({ from: 'Fennel Street Bakery', at: '2026-12-20T00:00:00Z', sections: [], media: [PHOTO], kept }), deleted_at: null, updated_at: '2026-12-20T00:00:00Z' }];
  const photo = [{ id: PHOTO, site_id: SITE, storage_path: `${SITE}/front.jpg`, alt_text: 'The front', mime: 'image/jpeg', width: 1200, height: 800, bytes: 90000, metadata: {}, asset_status: 'approved', deleted_at: null, created_at: '2026-12-20T00:00:00Z' }];
  const withPhoto = { media: photo, settings: { cover_media_id: PHOTO } };
  eq('still another business’s photo: one', await count({ ...withPhoto, presence_sales_templates: copied(false) }), 1);
  eq('…"Keep them as they are" pressed: none', await count({ ...withPhoto, presence_sales_templates: copied(true) }), 0);
  world({ ...withPhoto, presence_sales_templates: copied(false) });
  eq('…and Home doesn’t say one button', await homeOf(NEVER), { needs: ['A section needs filling in before you can publish'], notes: [], feed: [] });
}

// ═══ 5. where the notes come from: nothing "waits to go live" on a site that never was ═══
{
  const typesOf = (everPublished) => runProviders({ site: NEVER, now: '2026-12-22T12:00:00.000Z', draft: { identity: {}, locations: [], offerings: [], faqs: [], posts: [] }, live: null, lastLiveAt: null, everPublished, fileMap: {}, fileMapFrom: 'draft', pages: [], mediaRows: [], usedMediaIds: [],
    lastOfferingChangeAt: null, lastLocationChangeAt: null, oldestUnpublishedChangeAt: '2026-07-14T00:00:00Z', unpublishedChangeEvents: 10, liveFetch: null, opt: null, connected: [], connectedPrior: [], industry: null, external: false }, PROVIDERS.filter((p) => p.name === 'freshness')).items.map((x) => x.type);
  eq('ten saves on a site never published: no waiting changes', typesOf(false), []);
  eq('the same on one that has been live', typesOf(true), ['freshness.draft_idle']);

  // the notes are made once a day, so the note is ready for the hour the last thing is filled in
  const rec = (rule, priority, i) => ({ id: uuid('7', i), site_id: SITE, batch_id: uuid('7', 90), recommendation_hash: `h${i}`, rule, priority, audience: 'customer', status: 'active', value_dimensions: [], timing: 'soon', expires_at: '2027-02-01T00:00:00Z', affected_resources: [], created_at: '2026-12-22T09:00:00Z' });
  world({ kept: 2, notes: [], presence_recommendations: [rec('rec_business_facts_incomplete', 'high', 1), rec('rec_site_not_yet_live', 'medium', 2)] });
  const made = await quiet(() => runMoments(NEVER));
  ok('the daily notes: made as before', made.ok === true && made.active === 2, JSON.stringify(made));
  eq('…two sections to go: Home says only that', (await homeOf(NEVER)).notes, []);
  db.tables.presence_sites[0].unfinished_sections = 0;
  eq('…the last one filled in: Home says it is ready, the same hour', (await homeOf(NEVER)).notes, [ONE_BUTTON]);
}

// ═══ 6. the assistant answers from the same facts ═══
{
  const keys = async (site) => (await quiet(() => buildGrounding(site))).moments.map((m) => m.key);
  world({ kept: 2 });
  eq('asked what to do: the basics, never "publish"', await keys(NEVER), ['missing_basics']);
  world({ kept: 0 });
  eq('nothing in the way: publish', await keys(NEVER), ['first_publish']);
  world({ site: LIVE, kept: 0 });
  eq('live: as before', await keys(LIVE), ['missing_basics', 'draft_waiting']);
}

// ═══ 7. the studio's own list, the client's Do next and the health line ═══
/** the site's own line in the studio's Needs you */
const row = (s, scheduled = []) => { const p = needsYouPayload({ nowIso: '2026-12-22T18:00:00Z', today: '2026-12-22', links: [{ site_id: SITE, status: 'active' }], clientNames: { [SITE]: 'Copper Line Cafe' }, sites: [s], lastChange: { [SITE]: '2026-12-21T18:00:00Z' }, scheduled }); return [...(p.rows || []), ...(p.rest || [])].find((r) => r.key === `publish:${SITE}`); };
{
  const never = row(NEVER), live = row(LIVE);
  eq('the studio’s Home: a site never published isn’t live yet; it has no changes waiting', [never.what, never.when, never.verb, never.href], ['the website isn’t live yet', 'Last change yesterday', 'Review', `/presence.html?client=${SITE}#publish`]);
  eq('…one that is live, as before', [live.what, live.verb, live.href], ['changes are sitting unpublished', 'Review', `/presence.html?client=${SITE}#publish`]);
  eq('…its first publish set for later, as before', row(NEVER, [{ site_id: SITE, scheduled_for: '2026-12-22T22:00:00Z', created_at: '2026-12-22T17:00:00Z', tz: 'America/Los_Angeles' }]).what, 'publishes on its own at 2:00 PM');
  const next = composeDoNext({ siteId: SITE, needs: [never], health: null, search: null, reviews: null, ai: null, ideas: [] }, { decided: {} }, '2026-12-22T18:00:00Z', '2026-12-22');
  eq('the client’s Do next: the same line, on its own', next.items[0]?.title, 'The website isn’t live yet');

  const signals = { live: false, lastPublishedAt: null, pendingApprovals: 0, connectedNeedingAttention: 0, searchIssues: 0, leadsWaiting: 0, unpublishedChanges: true, domainExpiringDays: null };
  eq('the health line on a site never published: no edits "not published yet"', [coachRead(signals, '').headline, coachRead(signals, '').suggestions], ['You’re getting set up — nothing needs you yet.', []]);
  eq('…live: said', coachRead({ ...signals, live: true, lastPublishedAt: '2026-12-01T09:00:00Z' }, '').suggestions.map((s) => s.text), ['You have edits that aren’t published yet.']);
  eq('…taken offline: said', coachRead({ ...signals, lastPublishedAt: '2026-12-01T09:00:00Z' }, '').suggestions.map((s) => s.text), ['Publish when you’re ready to be found again.', 'You have edits that aren’t published yet.']);
}

// ═══ 8. a whole version put in the draft: the kept count was of the draft before it ═══
// Bringing a version back, and accepting the words the writer drafted (a new client's first draft), write one line in the
// history, a restore's, and the database leaves the kept count alone for those (0229). So Home went on saying what was
// missing before the words were in, or "ready when you are" of a draft Publish refuses.
{
  const kept = () => db.tables.presence_sites[0].unfinished_sections;
  const T = getTemplate(TPL.template_slug, TPL.template_version);
  /** puts the draft in place with these words changed, as a restore and an accept do; `stuck`: a table that takes no write */
  const put = async (words, stuck) => {
    const { snapshot, mediaManifest } = await serializeDraft(SITE, T.manifest, { templateSlug: TPL.template_slug, templateVersion: TPL.template_version, now: '2026-12-22T18:00:00Z' });
    const content = structuredClone(snapshot.content); Object.assign(content.identity, words);
    if (stuck) db.failMethod.set(stuck, 'POST');
    try { return await quiet(() => applySnapshotToDraft(NEVER, { content, media_manifest: mediaManifest, content_contract_version: 1, ...TPL, dev_customization: null }, principal, 'Accepted a drafted proposal: business copy')); } finally { db.failMethod.clear(); }
  };
  world({ kept: 1, identity: { description: '' } });
  const wrote = await put({ description: 'Coffee by the river, and cake.' });
  ok('the writer’s words are in the draft', wrote.ok === true && db.tables.presence_identity[0].description === 'Coffee by the river, and cake.', JSON.stringify(wrote).slice(0, 200));
  eq('…and the count is worked out again: none is missing', [(await homeOf(NEVER)).needs, kept()], [[], 0]);
  eq('…so Home says it is ready', (await homeOf(NEVER)).notes, [ONE_BUTTON]);

  world({ kept: 0 });
  const back = await put({ description: '' });
  eq('an older version back, from before the description: Home says so, never "ready when you are"', [back.ok, await homeOf(NEVER)], [true, { needs: ['A section needs filling in before you can publish'], notes: [], feed: [] }]);

  world({ kept: 0 });
  const half = await put({ description: '' }, 'presence_settings');
  eq('one that stopped part way changed the draft too', [half.partial, (await homeOf(NEVER)).needs], [true, ['A section needs filling in before you can publish']]);
}

// ═══ 9. a site we only watch has nothing of ours to publish ═══
{
  const WATCHED = { ...NEVER, status: 'draft', edition: 'monitor' };
  world({ site: WATCHED, identity: { business_name: '' }, place: null });
  eq('hosted elsewhere: no section to fill in before a publish', (await homeOf(WATCHED)).needs, []);
  eq('…and nothing is counted for it', [await quiet(() => unfinishedSectionsOf(WATCHED)), db.tables.presence_sites[0].unfinished_sections], [null, null]);
}

// ═══ 10. the studio's week and the health page ═══
{
  const card = (what) => { const w = buildWeek({ today: '2026-12-22', things: thingsFromNeeds([{ key: `publish:${SITE}`, kind: 'publish', site_id: SITE, client_id: null, name: 'Copper Line Cafe', what, verb: 'Review', href: '/presence.html#publish' }], { invoiceDue: {}, stepDue: {} }, '2026-12-22'), names: { [SITE]: 'Copper Line Cafe' } }); return [w.clients[0].why, w.clients[0].items[0].what]; };
  eq('Plan my week, a site never published: no changes to publish over "isn’t live yet"', card(row(NEVER).what), ['A website to finish', 'the website isn’t live yet']);
  eq('…one that is live, as before', card(row(LIVE).what), ['Changes to publish', 'changes are sitting unpublished']);

  const said = (over) => buildWebsiteHealth({ now: '2026-12-22T18:00:00Z', site_status: 'never_published', has_unpublished_changes: true, publish_failed: false, last_published_at: null, missing_count: 2, missing_href: '/presence.html#business', scheduled: false, launch: [], connections: [], contact_form_working: false, ...over }).categories.flatMap((c) => c.checks.map((x) => x.title));
  eq('the health page, never published: not live, and what is missing, once', said({}), ['Your website isn’t published yet', 'No custom domain yet', 'Some content still needs completing']);
  ok('…live, with edits: said', said({ site_status: 'draft_changes', last_published_at: '2026-12-01T09:00:00Z' }).includes('You have unpublished changes'));
}

// ═══ 11. the one rule ═══
{
  const N = (moment_key) => ({ moment_key });
  const left = (published, count, beside) => notesNow([N('missing_basics'), N('first_publish'), N('draft_waiting'), N('add_photos')], published, count, beside).map((m) => m.moment_key);
  eq('never published, something in the way', [left(false, 2, true), left(false, 2, false)], [['add_photos'], ['missing_basics', 'add_photos']]);
  eq('never published, nothing in the way', [left(false, 0, true), left(false, 0, false)], [['first_publish', 'add_photos'], ['first_publish', 'add_photos']]);
  eq('never published, not known', left(false, null, true), ['missing_basics', 'add_photos']);
  eq('live, whatever the count', [left(true, 2, true), left(true, null, false)], [['missing_basics', 'draft_waiting', 'add_photos'], ['missing_basics', 'draft_waiting', 'add_photos']]);
  ok('"ready when you are" is over once it has been live, as before', overOnceLive(N('first_publish'), true) && !overOnceLive(N('first_publish'), false));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
