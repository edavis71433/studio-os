// ── A client's news says what is true now (builder item 1039 part 4, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_news_now_1039_test.mjs
// The bell in the portal is read from the project's log. A to-do hidden from the client after it was asked was still
// named there, and so were a file no longer shared, an ask that was replaced and a phase that was opened again; a typo
// mended on a to-do stayed in the bell. Real handlers against the in-memory PostgREST. Made-up names only.
import { mod, CD, W, ok, done, quiet, fresh, as, row, db, net, rid, req, call, cors, event, BAD, FILE, OK_LATE, OK_OLD, SITE_A } from './harbor_world.mjs';

const T = await mod('routes/timeline.ts');
const TASK = rid('7', 1), PHASE = rid('4', 1), ASKED = rid('4', 5);
const SECRET = 'Chase the late deposit';
const milestone = (extra = {}) => ({ id: PHASE, site_id: SITE_A, project_id: BAD, title: 'Design', status: 'complete', client_visible: true, due_date: null, sort_order: 0, completed_at: '2026-12-21T18:00:00Z', created_at: '2026-12-10T18:00:00Z', updated_at: '2026-12-21T18:00:00Z', deleted_at: null, ...extra });
const survey = (extra = {}) => ({ id: ASKED, site_id: SITE_A, project_id: BAD, title: 'Which day suits you?', questions: [], status: 'active', client_visible: true, created_at: '2026-12-10T18:00:00Z', deleted_at: null, ...extra });
/** Everything the studio put to them on one project, each line with the words it was written with. */
const begin = (change = () => {}) => {
  fresh();
  db.tables.presence_milestones = [milestone()];
  db.tables.presence_surveys = [survey()];
  row('presence_tasks', TASK).title = 'Send your bakery photos';
  db.tables.presence_project_events = [
    event(11, BAD, 'client_action', { task_id: TASK, title: 'Send your bakery photos' }), event(12, BAD, 'milestone_completed', { milestone_id: PHASE, title: 'Design' }),
    event(13, BAD, 'survey_requested', { survey_id: ASKED, title: 'Which day suits you?' }), event(14, BAD, 'deliverable_added', { deliverable_id: FILE, title: 'Logo files' }),
    event(15, BAD, 'approval_requested', { approval_id: OK_LATE, title: 'The home page' }), event(16, BAD, 'status_change', { from: 'on_hold', to: 'active' }),
  ];
  change();
};
const bell = async () => { const w = as('jwt-cust'); return (await call(quiet(() => CD.handleClientNotifications(req('GET', '/client/notifications'), w.site, w.principal, cors)))).body; };
const page = async () => { const w = as('jwt-cust'); return (await call(quiet(() => CD.handleClientProject(req('GET', `/client/projects/${BAD}`), w.site, w.principal, BAD, cors)))).body?.data; };
const feedCount = async () => { const w = as('jwt-cust'); const f = await quiet(() => W.buildPortalFeed('jwt-cust', w.site, w.principal)); return Number(/^(\d+) updates/.exec((f.notices || []).find((n) => n.kind === 'client_updates')?.headline || '')?.[1] || ((f.notices || []).some((n) => n.kind === 'client_updates') ? 1 : 0)); };
const story = async () => JSON.stringify((await call(quiet(() => T.handleWebsiteTimeline(as('jwt-cust').site, cors)))).body);
const kinds = (b) => (b?.data || []).map((i) => i.kind);

// ═══ with nothing changed, all of it is there ═══
begin();
{
  const b = await bell();
  ok('everything put to them is on the bell', b.data?.length === 6 && b.unread_count === 6, JSON.stringify(b));
  ok('…and counted the same in the app’s own bell', (await feedCount()) === 6, await feedCount());
  ok('…and on their project’s page', (await page())?.events?.length === 6);
}

// ═══ what is gone, or not theirs to see, takes its line with it ═══
for (const [what, kind, change] of [
  ['a to-do hidden from them', 'client_action', () => { row('presence_tasks', TASK).client_visible = false; }],
  ['a to-do taken off', 'client_action', () => { row('presence_tasks', TASK).deleted_at = '2026-12-22T18:00:00Z'; }],
  ['a to-do the studio does now', 'client_action', () => { row('presence_tasks', TASK).client_action_required = false; }],
  ['a phase opened again', 'milestone_completed', () => { row('presence_milestones', PHASE).status = 'open'; }],
  ['a phase hidden from them', 'milestone_completed', () => { row('presence_milestones', PHASE).client_visible = false; }],
  ['a question that is closed', 'survey_requested', () => { row('presence_surveys', ASKED).status = 'closed'; }],
  ['a file no longer shared', 'deliverable_added', () => { row('presence_deliverables', FILE).status = 'draft'; }],
  ['an OK that isn’t asked any more', 'approval_requested', () => { row('presence_approvals', OK_LATE).status = 'superseded'; }],
]) {
  begin(change);
  const b = await bell();
  ok(`${what} is not on the bell`, !kinds(b).includes(kind) && b.data.length === 5, JSON.stringify(kinds(b)));
  ok('…nor in the number', b.unread_count === 5 && (await feedCount()) === 5, `${b.unread_count}, ${await feedCount()}`);
  ok('…nor among what happened on their project’s page', !((await page())?.events || []).some((e) => e.kind === kind));
}

// ═══ the name it has now ═══
begin(() => { row('presence_tasks', TASK).title = 'Send your shop photos'; });
{
  const text = JSON.stringify([await bell(), (await page())?.events]);
  ok('a to-do goes by the name it has now', text.includes('Send your shop photos') && !text.includes('bakery photos'), text);
  begin(() => { Object.assign(row('presence_tasks', TASK), { title: SECRET, client_visible: false }); row('presence_milestones', PHASE).deleted_at = '2026-12-22T18:00:00Z'; });
  ok('a hidden one’s new name is nowhere', !JSON.stringify([await bell(), await page()]).includes(SECRET));
  ok('the site’s own history leaves them out too', !/bakery photos|Design/.test(await story()), (await story()).slice(0, 300));
}

// ═══ what can't be looked up ═══
begin();
{
  net.failWhen = (m, u) => m === 'GET' && u.includes('/presence_tasks?id=in.');
  const line = (await bell()).data.find((i) => i.kind === 'client_action');
  ok('a to-do that can’t be looked up keeps its line without its name', !!line && line.detail?.title === undefined, JSON.stringify(line));
  net.failWhen = null;
  begin(() => { db.tables.presence_project_events = [event(21, BAD, 'client_action', { title: 'Send your bakery photos' })]; });
  ok('an old line that names no to-do stays as it is', (await bell()).data[0]?.detail?.title === 'Send your bakery photos');
  begin(() => { db.tables.presence_project_events = Array.from({ length: 160 }, (_, i) => event(200 + i, BAD, 'approval_requested', { approval_id: i % 2 ? OK_LATE : OK_OLD, title: 'The home page' })); });
  const b = await bell();
  ok('a replaced ask’s lines go and the one that waits stays', b.data.length > 0 && b.data.every((i) => i.href.endsWith(OK_LATE)), JSON.stringify(b.data.slice(0, 2)));
}
done('A CLIENT’S NEWS SAYS WHAT IS TRUE NOW (builder item 1039)');
