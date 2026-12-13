// ── Versions: one list of moments, 30 at a time (builder list item 321, Dec 2026) ──
// Figma "Studio OS design directions, Dec 2026" (gLRFwXuM1IgNlTNIWeeEZL), direction A, approved by
// Eric on Dec 12 ("Yes, build the A's"). Both kept lists, the publishes and the saved checkpoints,
// stopped at the newest 30; each now takes ?before=<the oldest moment the page holds> and says
// whether older ones are kept. The editor's own safety copy before it removes a page is listed as
// saved automatically, and Compare works on a checkpoint or a staged launch as on a publish.
// Real handlers against the shared in-memory PostgREST. The page's half is
// tests/e2e/versions-list-321.spec.ts.
//   deno run --allow-read --allow-env --allow-net tests/presence/versions_list_321_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = uuid('a'), OTHER = uuid('b'), U = uuid('3');
const db = installFakePostgrest();
const P = await import('../../supabase/functions/presence/routes/publish.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: 'client-a', status: 'draft', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'GET' });
const post = (path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
// moments a minute apart, newest first, written the way the database gives them back
const stamp = (i, micro = 0) => new Date(Date.UTC(2026, 11, 12, 20, 0, 0) - i * 60000).toISOString().replace('Z', '').replace(/\.\d+$/, '') + '.' + String(micro).padStart(6, '0') + '+00:00';
const pubRow = (i, siteId = SITE, extra = {}) => ({ id: hex(2, i + (siteId === SITE ? 0 : 500)), site_id: siteId, kind: 'publish', status: 'live', change_summary: 'Version ' + i, version_label: '', created_at: stamp(i), completed_at: stamp(i), snapshot_id: null, actor_kind: 'client', ...extra });
const cpRow = (i, name, siteId = SITE) => ({ id: hex(3, i + (siteId === SITE ? 0 : 500)), site_id: siteId, name, status: 'checkpoint', snapshot_id: hex(4, i), created_by: U, created_at: stamp(i), updated_at: stamp(i) });
const reserved = (siteId, name, value) => ({ id: hex(5, Math.floor(Math.random() * 1e6)), site_id: siteId, kind: 'proposal', name, body: JSON.stringify(value), deleted_at: null, created_at: stamp(0), updated_at: stamp(0), created_by: 'x' });

// ═══ 1. the cursor is a timestamp as the list gave it, or nothing ═══
{
  const micro = '2026-12-12T19:00:00.123456+00:00';
  ok('cursor: a timestamp with microseconds and an offset passes as it is (none rounded away)', P.olderThan(micro) === micro);
  ok('cursor: the Z form passes too', P.olderThan('2026-12-12T19:00:00Z') === '2026-12-12T19:00:00Z');
  ok('cursor: anything else is no cursor, so never part of a database filter',
    [null, undefined, '', '2026-12-12', 'yesterday', '2026-12-12T19:00:00Z&site_id=eq.' + OTHER, '2026-13-45T99:00:00Z', ' 2026-12-12T19:00:00Z ,x'].every((x) => P.olderThan(x) === null));
  ok('a page holds 30', P.HISTORY_PAGE === 30);
}

// ═══ 2. GET /publishes: the newest 30, then the next, with this site's alone ═══
{
  const mine = Array.from({ length: 35 }, (_, i) => pubRow(i));
  mine[31].snapshot_id = hex(6, 31);   // a kept one: restorable, never sent as its snapshot
  db.reset({ presence_publishes: [...mine, pubRow(3, OTHER), pubRow(33, OTHER)], presence_sales_templates: [reserved(SITE, RESERVED_NAMES.versionStars, { ids: [mine[2].id] })] });
  const one = await res(await P.handlePublishHistory(site, cors, get('/publishes')));
  const ids1 = (one.body?.data || []).map((p) => p.id);
  ok('first page: the newest 30 of this site’s, newest first', one.status === 200 && ids1.length === 30 && ids1.join() === mine.slice(0, 30).map((p) => p.id).join(), JSON.stringify(ids1.slice(0, 3)));
  ok('first page: says older ones are kept', one.body?.more === true);
  ok('first page: the stars ride beside it, and no snapshot ids leave the server', JSON.stringify(one.body?.stars) === JSON.stringify([mine[2].id]) && (one.body?.data || []).every((p) => !('snapshot_id' in p)));
  const last = one.body.data[29].at;
  const two = await res(await P.handlePublishHistory(site, cors, get('/publishes?before=' + encodeURIComponent(last))));
  const ids2 = (two.body?.data || []).map((p) => p.id);
  ok('Show older: the next ones, straight on from the first page, none twice', ids2.join() === mine.slice(30).map((p) => p.id).join() && !ids2.some((id) => ids1.includes(id)), JSON.stringify(ids2));
  ok('Show older: says when nothing older is kept', two.body?.more === false);
  ok('Show older: a kept version is restorable there as on the first page', two.body.data.find((p) => p.id === mine[31].id)?.restorable === true);
  ok('another site’s versions never show, on either page', ![...ids1, ...ids2].some((id) => id.startsWith('2') && Number.parseInt(id.slice(1, 8), 16) >= 500));
  const odd = await res(await P.handlePublishHistory(site, cors, get('/publishes?before=' + encodeURIComponent('2026-12-12T19:00:00Z&site_id=eq.' + OTHER))));
  ok('a cursor that isn’t one reads as the first page', (odd.body?.data || []).map((p) => p.id).join() === ids1.join());
}

// ═══ 3. two moments a microsecond apart on either side of a page's edge both show ═══
{
  const rows = Array.from({ length: 31 }, (_, i) => pubRow(i));
  rows[29].created_at = '2026-12-12T19:30:00.000002+00:00';
  rows[30].created_at = '2026-12-12T19:30:00.000001+00:00';
  db.reset({ presence_publishes: rows });
  const one = await res(await P.handlePublishHistory(site, cors, get('/publishes')));
  const two = await res(await P.handlePublishHistory(site, cors, get('/publishes?before=' + encodeURIComponent(one.body.data[29].at))));
  ok('the one a hair older than the edge is on the next page', (two.body?.data || []).map((p) => p.id).join() === rows[30].id, JSON.stringify(two.body));
}

// ═══ 4. GET /publishes/checkpoints: 30 at a time, the automatic ones marked ═══
{
  const cps = Array.from({ length: 31 }, (_, i) => cpRow(i, 'Checkpoint ' + i));
  cps[1].name = 'Before removing “About”';    // the editor's own words, but a person may type them too
  cps[2].name = 'Before deleting “Prices and plans”';
  db.reset({ presence_launches: [...cps, cpRow(4, 'Someone else’s', OTHER), { ...cpRow(40, 'A launch'), status: 'approved' }], presence_sales_templates: [reserved(SITE, RESERVED_NAMES.autoCheckpoints, { ids: [cps[5].id] })] });
  const one = await res(await P.handleCheckpointList(site, cors, get('/publishes/checkpoints')));
  const rows = one.body?.data || [];
  ok('first page: the newest 30 checkpoints, only this site’s, and no launches', rows.length === 30 && rows[0].id === cps[0].id && rows.every((c) => c.id.startsWith('3') && Number.parseInt(c.id.slice(1, 8), 16) < 500), JSON.stringify(rows.slice(0, 2)));
  ok('first page: says one more is kept', one.body?.more === true);
  const auto = rows.filter((c) => c.auto).map((c) => c.id);
  ok('saved automatically: only the ones the editor noted as it saved them, never by their words', JSON.stringify(auto) === JSON.stringify([cps[5].id]), JSON.stringify(auto));
  const two = await res(await P.handleCheckpointList(site, cors, get('/publishes/checkpoints?before=' + encodeURIComponent(rows[29].at))));
  ok('Show older: the last one, and nothing more', (two.body?.data || []).map((c) => c.id).join() === cps[30].id && two.body?.more === false);
  ok('a person’s own name is never taken for the editor’s, even in the editor’s words', P.savedAutomatically({ id: cps[0].id, name: 'Before the spring menu' }, null) === false && P.savedAutomatically({ id: cps[0].id, name: 'Before deleting “Prices and plans”' }, { ids: [] }) === false && P.savedAutomatically({ id: cps[0].id, name: 'Before removing “About”' }, { ids: [cps[5].id] }) === false);
}

// ═══ 5. saving: the editor's own copy says so, a person's doesn't ═══
{
  db.reset({
    presence_sites: [{ ...site }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: 'Good food', description: 'A neighbourhood cafe.', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social_links: {} }],
    presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_media: [],
    presence_settings: [{ site_id: SITE, blocks: [{ type: 'richtext', title: 'Hours', body: 'Open every day.' }], pages: [{ slug: 'about', title: 'About', blocks: [] }], nav: [] }],
    presence_content_library: [], presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_deleted_pages: [], presence_sales_templates: [],
  });
  const own = await res(await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'Before the new photos' }), site, owner, cors));
  ok('a person’s checkpoint saves as before, and isn’t noted as automatic', own.status === 201 && own.body?.data?.auto === false && !db.tables.presence_sales_templates.some((r) => r.name === RESERVED_NAMES.autoCheckpoints), JSON.stringify(own.body));
  const auto = await res(await P.handleCheckpointSave(post('/publishes/checkpoints', { name: 'Before removing “About”', auto: true }), site, owner, cors));
  const noted = db.tables.presence_sales_templates.find((r) => r.name === RESERVED_NAMES.autoCheckpoints && r.site_id === SITE);
  ok('the editor’s copy is noted, under its own name for this site', auto.status === 201 && auto.body?.data?.auto === true && JSON.parse(noted?.body || '{}').ids?.[0] === auto.body.data.id, JSON.stringify(noted));
  const list = (await res(await P.handleCheckpointList(site, cors, get('/publishes/checkpoints')))).body?.data || [];
  ok('the list marks it saved automatically, and the person’s not', list.find((c) => c.id === auto.body.data.id)?.auto === true && list.find((c) => c.id === own.body.data.id)?.auto === false);
  ok('the note keeps at most 200, newest first', P.withAutoCheckpoint({ ids: Array.from({ length: 200 }, (_, i) => hex(7, i)) }, own.body.data.id).ids.length === 200 && P.withAutoCheckpoint({ ids: [hex(7, 1)] }, own.body.data.id).ids[0] === own.body.data.id);

  // ═══ 6. Compare: a checkpoint (or a staged launch) compares like a publish ═══
  const cmp = await res(await P.handleCompareVersions(get(`/publishes/compare?a=${own.body.data.id}&b=draft`), site, cors));
  ok('a checkpoint compares with the draft, named by its own name', cmp.status === 200 && cmp.body?.data?.from?.label === 'Before the new photos' && typeof cmp.body?.data?.count === 'number', JSON.stringify(cmp.body).slice(0, 300));
  db.tables.presence_launches.push({ ...db.tables.presence_launches.find((l) => l.id === own.body.data.id), id: hex(8, 1), name: 'Summer look', status: 'approved' });
  const launch = await res(await P.handleCompareVersions(get(`/publishes/compare?a=${hex(8, 1)}&b=draft`), site, cors));
  ok('a staged launch compares too, named by its own name', launch.status === 200 && launch.body?.data?.from?.label === 'Summer look', JSON.stringify(launch.body).slice(0, 300));
  const theirs = { ...db.tables.presence_launches.find((l) => l.id === own.body.data.id), id: hex(8, 2), site_id: OTHER };
  db.tables.presence_launches.push(theirs);
  const no = await res(await P.handleCompareVersions(get(`/publishes/compare?a=${theirs.id}&b=draft`), site, cors));
  ok('another site’s checkpoint is never found', no.status === 404, JSON.stringify(no.body));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
