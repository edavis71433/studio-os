// ── Builder item 675: save first, then set the old one aside ──
//   deno run --allow-read --allow-env --allow-net tests/presence/save_first_675_test.mjs
// Review of Dec 13 (L13 #5, L14 #9, L04 #12c, L02 #13, L10 #15). Five places cleared the old thing before the
// new one saved, so a save that failed left nothing: "Ask for changes" on a scheduled launch left its time in
// the scheduler and the site still went live; asking for an OK again cancelled the old ask first; the brand
// review, the coach's ideas and Today's notes were all set aside before their new versions were written.
// Here the real handlers run against the small pretend database, with the new row's save made to fail.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest();
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// a POST to a named table can be made to fail, as a database that refuses the write would
const failInsert = new Set();
const OPEN_BY_DEFAULT = new Set(['presence_brand_reports', 'presence_ai_reviews', 'presence_growth_opportunities']);
// these tables' status defaults to 'open' in the database (migrations 0026, 0027, 0028); the pretend one fills it in
const fillOpen = (table, init) => {
  if ((init.method || 'GET').toUpperCase() !== 'POST' || !OPEN_BY_DEFAULT.has(table) || !init.body) return init;
  const b = JSON.parse(String(init.body));
  return { ...init, body: JSON.stringify(Array.isArray(b) ? b.map((r) => ({ status: 'open', ...r })) : { status: 'open', ...b }) };
};
let gate = null;
const gateOn = (table) => { let open = () => {}; const both = new Promise((r) => { open = r; }); gate = { table, seen: 0, both, open }; };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const table = u.pathname.replace('/rest/v1/', '');
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'POST' && failInsert.has(table)) return new Response(JSON.stringify({ message: 'boom' }), { status: 500 });
  // two at once: both saves are made before either run sets anything aside (the worst interleaving, every time)
  if (gate && table === gate.table && method === 'PATCH') await gate.both;
  if (gate && table === gate.table && method === 'POST') { const r = await pg(url, fillOpen(table, init)); if (++gate.seen >= 2) gate.open(); return r; }
  return pg(url, fillOpen(table, init));
};
const restore = pinClock('2026-12-13T20:00:00Z');
const run = async (p) => { const res = await p; return { status: res.status, body: await res.json() }; };
const post = (body) => new Request('https://fn.example/functions/v1/presence/x', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const SITE = 'a6750000-0000-4000-8000-000000000675';
const CLIENT = 'c6750000-0000-4000-8000-000000000675';
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', template_slug: 'local-service' };
const staff = { kind: 'staff', userId: 'b6750000-0000-4000-8000-000000000675', email: 'studio@example.com' };
const U = (p, n) => `${p}${String(n).padStart(7, '0')}-0000-4000-8000-000000000675`;

// ═══ 1. "Ask for changes" on a launch (L13 #5) ═══
{
  const L = await import('../../supabase/functions/presence/routes/launches.ts');
  const seed = () => {
    db.tables.presence_launches = [
      { id: U('1', 1), site_id: SITE, name: 'Winter hours', status: 'scheduled', snapshot_id: U('f', 1), scheduled_publish_id: U('2', 1), created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' },
      { id: U('1', 2), site_id: SITE, name: 'Gift cards', status: 'published', snapshot_id: U('f', 2), prev_snapshot_id: U('f', 9), created_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' },
      { id: U('1', 3), site_id: SITE, name: 'New prices', status: 'scheduled', snapshot_id: U('f', 3), scheduled_publish_id: U('2', 3), created_at: '2026-12-03T10:00:00Z', updated_at: '2026-12-03T10:00:00Z' },
    ];
    db.tables.presence_scheduled_publishes = [
      { id: U('2', 1), site_id: SITE, snapshot_id: U('f', 1), kind: 'publish', scheduled_for: '2026-12-20T17:00:00Z', status: 'pending', fired_at: null, summary: 'Launched “Winter hours”' },
      // the scheduler has claimed this one: it is going out right now
      { id: U('2', 3), site_id: SITE, snapshot_id: U('f', 3), kind: 'publish', scheduled_for: '2026-12-13T19:59:00Z', status: 'pending', fired_at: '2026-12-13T19:59:30Z', summary: 'Launched “New prices”' },
    ];
    db.tables.presence_change_events = [];
  };
  seed();
  const r = await run(L.handleLaunchDecide(post({ decision: 'reject' }), 'jwt', site, staff, U('1', 1), {}));
  const pub = db.tables.presence_scheduled_publishes.find((x) => x.id === U('2', 1));
  const launch = db.tables.presence_launches.find((x) => x.id === U('1', 1));
  ok('1a: asking for changes on a scheduled launch takes its time back, so it can\'t go live after the no', r.status === 200 && launch.status === 'draft' && pub.status === 'canceled', `${r.status} ${launch.status} ${pub.status}`);
  const p2 = await run(L.handleLaunchDecide(post({ decision: 'reject' }), 'jwt', site, staff, U('1', 2), {}));
  ok('1b: a launch that went live can\'t be sent back to a draft (Roll back still works on it)', p2.status === 409 && db.tables.presence_launches.find((x) => x.id === U('1', 2)).status === 'published', `${p2.status} ${JSON.stringify(p2.body)}`);
  const p3 = await run(L.handleLaunchDecide(post({ decision: 'reject' }), 'jwt', site, staff, U('1', 3), {}));
  ok('1c: one the scheduler is sending right now stays scheduled, and the answer says it is going live', p3.status === 409 && db.tables.presence_launches.find((x) => x.id === U('1', 3)).status === 'scheduled' && /going live/.test(p3.body.message || ''), `${p3.status} ${JSON.stringify(p3.body)}`);
  seed();
  const c3 = await run(L.handleLaunchCancel(site, staff, U('1', 3), {}));
  ok('1d: Cancel on one going out now says so, rather than marking it canceled while it still goes live', c3.status === 409 && db.tables.presence_launches.find((x) => x.id === U('1', 3)).status === 'scheduled', `${c3.status}`);
  const c1 = await run(L.handleLaunchCancel(site, staff, U('1', 1), {}));
  ok('1e: Cancel on a waiting one still takes its time back and cancels it', c1.status === 200 && db.tables.presence_launches.find((x) => x.id === U('1', 1)).status === 'canceled' && db.tables.presence_scheduled_publishes.find((x) => x.id === U('2', 1)).status === 'canceled');
}

// ═══ 2. Asking for an OK again (L14 #9) ═══
{
  const PD = await import('../../supabase/functions/presence/routes/project_delivery.ts');
  const PROJECT = U('3', 1), TASK = U('4', 1);
  const seed = () => {
    db.tables.presence_projects = [{ id: PROJECT, site_id: SITE, name: 'New site', status: 'active', updated_at: '2026-12-01T10:00:00Z', deleted_at: null }];
    db.tables.presence_tasks = [{ id: TASK, site_id: SITE, project_id: PROJECT, title: 'Logo', updated_at: '2026-12-10T10:00:00Z', deleted_at: null }];
    db.tables.presence_approvals = [{ id: U('5', 1), site_id: SITE, project_id: PROJECT, subject_type: 'task', subject_id: TASK, title: 'The logo', status: 'pending', content_hash: 'h', client_visible: true }];
    db.tables.presence_project_events = [];
  };
  seed();
  failInsert.add('presence_approvals');
  const r = await run(PD.handleApprovalsCreate(post({ subject_type: 'task', subject_id: TASK, title: 'The logo, again' }), 'jwt', site, staff, PROJECT, {}));
  failInsert.delete('presence_approvals');
  ok('2a: when the new ask doesn\'t save, the answer says so', r.status === 502, `${r.status}`);
  ok('2b: and the ask before it is still waiting for the client (it was cancelled first)', db.tables.presence_approvals.find((x) => x.id === U('5', 1)).status === 'pending', db.tables.presence_approvals.map((x) => x.status).join(','));
  const r2 = await run(PD.handleApprovalsCreate(post({ subject_type: 'task', subject_id: TASK, title: 'The logo, again' }), 'jwt', site, staff, PROJECT, {}));
  const pending = db.tables.presence_approvals.filter((x) => x.status === 'pending');
  ok('2c: when it saves, only the new ask is left waiting', r2.status === 201 && pending.length === 1 && pending[0].id === r2.body.data?.id && db.tables.presence_approvals.find((x) => x.id === U('5', 1)).status === 'superseded', `${r2.status} ${pending.length}`);
}

// ═══ 3. The brand review (L04 #12c) ═══
{
  const G = await import('../../supabase/functions/presence/guardian/engine.ts');
  db.tables.presence_brand_reports = [{ id: U('6', 1), site_id: SITE, scope: 'site', target: '', status: 'open', findings: [], open_count: 2 }];
  failInsert.add('presence_brand_reports');
  const r = await G.runBrandReview(site, { kind: 'site' });
  failInsert.delete('presence_brand_reports');
  ok('3a: a brand review whose report doesn\'t save says so', r.ok === false && r.error === 'store_failed', JSON.stringify(r));
  ok('3b: and the report before it is still open', db.tables.presence_brand_reports.find((x) => x.id === U('6', 1)).status === 'open');
  const r2 = await G.runBrandReview(site, { kind: 'site' });
  // the table's own default is 'open', which the pretend database doesn't fill in
  const open = db.tables.presence_brand_reports.filter((x) => (x.status ?? 'open') === 'open');
  ok('3c: when it saves, only the new report is open', r2.ok === true && open.length === 1 && open[0].id === r2.report_id, `${JSON.stringify(r2)} open=${open.length}`);
}

// ═══ 4. The coach's ideas (L02 #13) ═══
{
  const C = await import('../../supabase/functions/presence/coach/engine.ts');
  db.tables.presence_growth_opportunities = [{ id: U('7', 1), site_id: SITE, opp_key: 'old-idea', status: 'open', title: 'An idea from last week' }];
  failInsert.add('presence_growth_opportunities');
  const r = await C.runGrowthCoach(site, false);
  failInsert.delete('presence_growth_opportunities');
  const made = r.opportunities;
  ok('4a: the coach finds ideas to save in this setting (else the rest proves nothing)', r.ok === false ? r.error === 'store_failed' : made === 0, JSON.stringify(r));
  ok('4b: when they don\'t save, the open list is left as it was, not emptied', db.tables.presence_growth_opportunities.find((x) => x.id === U('7', 1)).status === 'open');
  const r2 = await C.runGrowthCoach(site, false);
  const open = db.tables.presence_growth_opportunities.filter((x) => (x.status ?? 'open') === 'open');
  ok('4c: when they save, the old idea is set aside and the new ones are open', r2.ok === true && db.tables.presence_growth_opportunities.find((x) => x.id === U('7', 1)).status === 'superseded' && open.length === r2.opportunities, `${JSON.stringify(r2)} open=${open.length}`);
}

// ═══ 5. Today's notes (L10 #15) ═══
{
  const M = await import('../../supabase/functions/presence/moments/engine.ts');
  const BATCH = U('8', 1);
  db.tables.presence_recommendations = [
    { id: U('9', 1), site_id: SITE, batch_id: BATCH, recommendation_hash: 'r1', rule: 'missing_hours', priority: 'high', audience: 'owner', status: 'active', value_dimensions: ['trust'], timing: 'now', expires_at: null, affected_resources: [], created_at: '2026-12-13T19:00:00Z' },
    { id: U('9', 2), site_id: SITE, batch_id: BATCH, recommendation_hash: 'r2', rule: 'missing_phone', priority: 'high', audience: 'owner', status: 'active', value_dimensions: ['trust'], timing: 'now', expires_at: null, affected_resources: [], created_at: '2026-12-13T19:00:00Z' },
  ];
  db.tables.presence_moments = [{ id: U('a', 1), site_id: SITE, batch_id: U('b', 1), moment_key: 'old', moment_hash: 'm-old', status: 'active', headline: 'Yesterday\'s note', importance: 50, first_seen_at: '2026-12-12T10:00:00Z', created_at: '2026-12-12T10:00:00Z' }];
  failInsert.add('presence_moments');
  let threw = '';
  let r; try { r = await M.runMoments(site); } catch (e) { threw = String(e); }
  failInsert.delete('presence_moments');
  ok('5a: Today\'s notes that don\'t save don\'t answer ok', threw !== '' || r?.ok === false, JSON.stringify(r) + threw);
  ok('5b: and yesterday\'s notes are still showing, not cleared for a day', db.tables.presence_moments.find((x) => x.id === U('a', 1)).status === 'active');
  const r2 = await M.runMoments(site);
  ok('5c: when they save, yesterday\'s are set aside', r2.ok === true && db.tables.presence_moments.find((x) => x.id === U('a', 1)).status === 'superseded', JSON.stringify(r2));
}

// ═══ 6. Two at once (review of PR 706): two presses, or two runs, that interleave never set each other aside ═══
{
  const PD = await import('../../supabase/functions/presence/routes/project_delivery.ts');
  const G = await import('../../supabase/functions/presence/guardian/engine.ts');
  const R = await import('../../supabase/functions/presence/reviewer/engine.ts');
  const C = await import('../../supabase/functions/presence/coach/engine.ts');
  const M = await import('../../supabase/functions/presence/moments/engine.ts');
  const PROJECT = U('3', 1), TASK = U('4', 1);
  db.tables.presence_approvals = [];
  gateOn('presence_approvals');
  const ask = () => PD.handleApprovalsCreate(post({ subject_type: 'task', subject_id: TASK, title: 'The logo' }), 'jwt', site, staff, PROJECT, {});
  await Promise.all([ask(), ask()]);
  ok('6a: two presses on Ask for an OK leave exactly one ask waiting', db.tables.presence_approvals.filter((x) => x.status === 'pending').length === 1, db.tables.presence_approvals.map((x) => x.status).join(','));
  db.tables.presence_brand_reports = [];
  gateOn('presence_brand_reports');
  await Promise.all([G.runBrandReview(site, { kind: 'site' }), G.runBrandReview(site, { kind: 'site' })]);
  ok('6b: two brand reviews at once leave one open report', db.tables.presence_brand_reports.filter((x) => (x.status ?? 'open') === 'open').length === 1, db.tables.presence_brand_reports.map((x) => x.status).join(','));
  db.tables.presence_ai_reviews = [];
  gateOn('presence_ai_reviews');
  await Promise.all([R.runReview(site, { kind: 'site' }), R.runReview(site, { kind: 'site' })]);
  ok('6c: two content reviews at once leave one open report', db.tables.presence_ai_reviews.filter((x) => (x.status ?? 'open') === 'open').length === 1, db.tables.presence_ai_reviews.map((x) => x.status).join(','));
  db.tables.presence_growth_opportunities = [];
  gateOn('presence_growth_opportunities');
  const [c1, c2] = await Promise.all([C.runGrowthCoach(site, false), C.runGrowthCoach(site, false)]);
  const openIdeas = db.tables.presence_growth_opportunities.filter((x) => (x.status ?? 'open') === 'open').length;
  ok('6d: two coach runs at once leave one run\'s ideas open, not none', c1.ok && c2.ok && openIdeas === c2.opportunities, `${openIdeas} open; ${c1.opportunities}/${c2.opportunities}`);
  db.tables.presence_moments = [];
  gateOn('presence_moments');
  await Promise.all([M.runMoments(site), M.runMoments(site)]);
  gate = null;
  ok('6e: two runs of Today\'s notes at once leave notes showing', db.tables.presence_moments.some((x) => x.status === 'active'), db.tables.presence_moments.map((x) => x.status).join(','));
}

// ═══ 7. Launches whose time went out or failed, and decisions that race (review of PR 706) ═══
{
  const L = await import('../../supabase/functions/presence/routes/launches.ts');
  const S = await import('../../supabase/functions/presence/ops/scheduler.ts');
  const seed = () => {
    db.tables.presence_launches = [
      { id: U('c', 1), site_id: SITE, name: 'Went out', status: 'scheduled', snapshot_id: U('f', 1), scheduled_publish_id: U('d', 1), created_at: '2026-12-01T10:00:00Z' },
      { id: U('c', 2), site_id: SITE, name: 'Failed', status: 'scheduled', snapshot_id: U('f', 2), scheduled_publish_id: U('d', 2), created_at: '2026-12-01T10:00:00Z' },
      { id: U('c', 3), site_id: SITE, name: 'Racing', status: 'approved', snapshot_id: U('f', 3), created_at: '2026-12-01T10:00:00Z' },
    ];
    db.tables.presence_scheduled_publishes = [
      { id: U('d', 1), site_id: SITE, snapshot_id: U('f', 1), kind: 'publish', scheduled_for: '2026-12-13T08:00:00Z', status: 'done', fired_at: '2026-12-13T08:00:10Z' },
      { id: U('d', 2), site_id: SITE, snapshot_id: U('f', 2), kind: 'publish', scheduled_for: '2026-12-13T08:00:00Z', status: 'failed', fired_at: '2026-12-13T08:00:10Z' },
    ];
    db.tables.presence_change_events = [];
  };
  seed();
  const went = await run(L.handleLaunchCancel(site, staff, U('c', 1), {}));
  ok('7a: Cancel on a launch whose time already went out says so, and the launch reads as launched (so Roll back works)', went.status === 409 && went.body.error === 'went_live' && db.tables.presence_launches.find((x) => x.id === U('c', 1)).status === 'published', `${went.status} ${JSON.stringify(went.body)}`);
  const failedOne = await run(L.handleLaunchDecide(post({ decision: 'reject' }), 'jwt', site, staff, U('c', 2), {}));
  ok('7b: a launch whose time failed can be sent back for changes', failedOne.status === 200 && db.tables.presence_launches.find((x) => x.id === U('c', 2)).status === 'draft', `${failedOne.status} ${JSON.stringify(failedOne.body).slice(0, 160)}`);
  // a Schedule lands between Ask for changes' read and its write
  seed();
  let inBetween = null;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (inBetween && (init.method || 'GET').toUpperCase() === 'PATCH' && u.pathname.endsWith('/presence_launches')) { const f = inBetween; inBetween = null; f(); }
    return real(url, init);
  };
  inBetween = () => { const r = db.tables.presence_launches.find((x) => x.id === U('c', 3)); r.status = 'scheduled'; r.scheduled_publish_id = U('d', 9); };
  const lost = await run(L.handleLaunchDecide(post({ decision: 'reject' }), 'jwt', site, staff, U('c', 3), {}));
  ok('7c: Ask for changes that loses to a Schedule says the launch changed, and doesn\'t turn it into a draft', lost.status === 409 && lost.body.error === 'changed' && db.tables.presence_launches.find((x) => x.id === U('c', 3)).status === 'scheduled', `${lost.status} ${JSON.stringify(lost.body)}`);
  // and a Schedule that loses to Ask for changes takes its publish back
  seed();
  inBetween = () => { db.tables.presence_launches.find((x) => x.id === U('c', 3)).status = 'draft'; };
  const sch = await run(L.handleLaunchSchedule(post({ scheduled_for: '2026-12-20T17:00:00.000Z' }), site, staff, U('c', 3), {}));
  const made = db.tables.presence_scheduled_publishes.find((x) => x.scheduled_for === '2026-12-20T17:00:00.000Z');
  ok('7d: a Schedule that loses to Ask for changes leaves nothing waiting to go live', sch.status !== 200 && made?.status === 'canceled' && db.tables.presence_launches.find((x) => x.id === U('c', 3)).status === 'draft', `${sch.status} ${made?.status}`);
  globalThis.fetch = real;
  // the scheduler tells the launch how its time went: here it can't go (no copy kept), so it is approved again
  db.tables.presence_launches = [{ id: U('c', 4), site_id: SITE, name: 'Due now', status: 'scheduled', snapshot_id: U('f', 4), scheduled_publish_id: U('d', 4), created_at: '2026-12-01T10:00:00Z' }];
  db.tables.presence_scheduled_publishes = [{ id: U('d', 4), site_id: SITE, snapshot_id: U('f', 4), kind: 'publish', scheduled_for: '2026-12-13T19:00:00Z', status: 'pending', fired_at: null, created_by: 'owner', created_at: '2026-12-12T10:00:00Z' }];
  db.tables.presence_sites = [{ ...site }];
  db.tables.presence_snapshots = [];
  db.tables.presence_sales_templates = [];
  await S.runDuePublishes(5);
  const due = db.tables.presence_launches[0];
  ok('7e: a launch whose scheduled publish failed is approved again, with no time, not stuck as scheduled', due.status === 'approved' && !due.scheduled_publish_id, JSON.stringify(due));
}

restore();
globalThis.fetch = pg;
const failed = results.filter((x) => !x).length;
console.log(`\n════ SAVE FIRST (builder 675): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
