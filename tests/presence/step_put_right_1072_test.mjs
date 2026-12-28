// ── A project's step put right once it is there (builder item 1072, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/step_put_right_1072_test.mjs
// A step added by mistake stayed on the project for good, in the client's portal too, and its words and day could be
// changed only by the server, which no page asked. Now it can be taken off with Undo and changed, and the client is
// told nothing by either. Real handlers against the in-memory PostgREST. Made-up names only.
import { mod, P, ok, done, quiet, fresh, A, as, H, theirs, row, db, net, rid, req, call, cors, project, BAD, SITE_A, NEWS } from './harbor_world.mjs';

const R = await mod('lib/client_reminders.ts'), N = await mod('lib/notifications.ts'), DP = await mod('routes/dispute_proof.ts');
const PHOTOS = rid('7', 1), DRAFT = rid('7', 11), WORDS = rid('7', 12), LAUNCH = rid('7', 13), STANDARD = rid('7', 14);
const DESIGN = rid('4', 1), GOLIVE = rid('4', 2), TRAIN = rid('4', 3);
const T = '2026-12-10T18:00:00Z';
const step = (id, title, extra = {}) => ({ id, site_id: SITE_A, project_id: BAD, milestone_id: null, title, detail: '', status: 'todo', priority: 'normal', client_visible: false, client_action_required: false, assigned_to: null, due_date: null, sort_order: 0, source: 'manual', completed_at: null, asked_at: null, last_reminded_at: null, created_at: T, updated_at: T, deleted_at: null, ...extra });
const phase = (id, title, n, extra = {}) => ({ id, site_id: SITE_A, project_id: BAD, title, status: 'open', client_visible: true, due_date: null, sort_order: n, completed_at: null, created_at: T, updated_at: T, deleted_at: null, ...extra });
/** Harbor Bakery's second project: their to-do, a phase of two steps, a milestone that is its own step, one with none. */
const begin = (change = () => {}) => {
  fresh();
  db.tables.presence_milestones = [phase(DESIGN, 'Design', 0), phase(GOLIVE, 'Lanch', 1, { due_date: '2027-01-15' }), phase(TRAIN, 'Training call', 2)];
  db.tables.presence_tasks = [
    step(PHOTOS, 'Send your bakery fotos', { client_visible: true, client_action_required: true, asked_at: '2026-12-19T16:00:00Z' }),
    step(DRAFT, 'Draft the home page', { milestone_id: DESIGN, status: 'done', completed_at: T }), step(WORDS, 'Write the about page', { milestone_id: DESIGN, sort_order: 1 }),
    step(LAUNCH, 'Lanch', { milestone_id: GOLIVE, source: 'milestone', due_date: '2027-01-15' }), step(STANDARD, 'Go live', { source: 'checklist:site_live', sort_order: 9 }),
  ];
  db.tables.presence_project_events = []; db.tables.presence_approvals = [];   // nothing else to remind them of
  change();
};
const change = (id, b, w = A(), p = BAD) => quiet(() => call(P.handleTask(req('PATCH', `/projects/${p}/tasks/${id}`, b), w.jwt, w.site, w.principal, p, id, cors)));
const alter = (id, b, w = A()) => quiet(() => call(P.handleMilestone(req('PATCH', `/projects/${BAD}/milestones/${id}`, b), w.jwt, w.site, w.principal, BAD, id, cors)));
const steps = async () => ((await H.get(A(), BAD)).body?.data?.steps || []).map((s) => s.title);
const portal = async () => (await theirs().open(BAD)).body?.data || {};
const path = async () => ((await portal()).milestones || []).map((m) => m.title);
const bell = async () => (await theirs().bell()).body?.data || [];
const toThem = () => db.tables.presence_project_events.filter((e) => e.client_visible);

// ═══ 1. taken off ═══
begin(() => { db.tables.presence_project_events = [{ id: rid('9', 1), site_id: SITE_A, project_id: BAD, kind: 'client_action', actor: 'x', actor_kind: 'staff', client_visible: true, detail: { task_id: PHOTOS, title: 'Send your bakery fotos' }, created_at: NEWS }]; });
{
  ok('it is there to begin with, for both', (await steps()).includes('Send your bakery fotos') && (await portal()).tasks.length === 1 && (await bell()).length === 1);
  const r = await change(PHOTOS, { delete: true });
  ok('a step is taken off the project', r.status === 200 && r.body?.data?.deleted === true && r.body.data.title === 'Send your bakery fotos', r.text);
  ok('…and is not on it any more', !(await steps()).includes('Send your bakery fotos') && (await steps()).length === 5, JSON.stringify(await steps()));
  ok('…nor in the client’s portal, nor on their bell', (await portal()).tasks.length === 0 && (await bell()).length === 0, JSON.stringify([(await portal()).tasks, await bell()]));
  ok('…and nothing says so to them: no email, no news', net.emails.length === 0 && toThem().length === 1, JSON.stringify([net.emails, toThem()]));
  const sent = await quiet(() => R.runClientReminders(50, '2026-12-22T20:00:00Z'));
  ok('…and no reminder goes about it', sent.reminded === 0 && net.emails.length === 0, JSON.stringify(sent));
  const press = await theirs().tick(BAD, PHOTOS);
  ok('a client with the page still open is told in words', press.status === 404 && /nothing to do/.test(press.body?.message || ''), press.text);
  const twice = await change(PHOTOS, { delete: true });
  ok('a second press says it is gone already', twice.status === 404 && /any more/.test(twice.body?.message || ''), twice.text);
  const line = db.tables.presence_project_events.find((e) => !e.client_visible);
  ok('the project’s history says so', !!line && DP.projectEventText(line.kind, line.detail, N.notifLabel) === 'A step was taken off: Send your bakery fotos', JSON.stringify(line));

  const back = await change(PHOTOS, { restore: true });
  ok('Undo puts it back', back.status === 200 && back.body?.data?.restored === true, back.text);
  const t = row('presence_tasks', PHOTOS);
  ok('…as it was: its words and whose it is', t.deleted_at === null && t.title === 'Send your bakery fotos' && t.client_action_required === true && t.status === 'todo', JSON.stringify(t));   // the database counts its reminders from here again (0305)
  ok('…for the client too, with nothing sent again', (await portal()).tasks.length === 1 && (await bell()).length === 1 && net.emails.length === 0 && toThem().length === 1);
  ok('Undo pressed twice is no error', (await change(PHOTOS, { restore: true })).status === 200);
}

begin();
{
  const sent = await quiet(() => R.runClientReminders(50, '2026-12-22T20:00:00Z'));
  ok('(one that is still there is reminded about)', sent.reminded === 1 && net.emails.length === 1, JSON.stringify(sent));
}

// ═══ 2. a phase and its steps ═══
begin();
{
  const r = await change(WORDS, { delete: true });
  ok('the others are done, so the phase is done without it', r.status === 200 && row('presence_milestones', DESIGN).status === 'complete', JSON.stringify(row('presence_milestones', DESIGN)));
  await change(WORDS, { restore: true });
  ok('Undo opens the phase again', row('presence_milestones', DESIGN).status === 'open' && row('presence_milestones', DESIGN).completed_at === null, JSON.stringify(row('presence_milestones', DESIGN)));
  ok('…and the client’s bell doesn’t say it was finished', !(await bell()).some((e) => e.kind === 'milestone_completed'), JSON.stringify(await bell()));
  begin(() => { Object.assign(row('presence_milestones', DESIGN), { status: 'complete', completed_at: '2026-12-15T18:00:00Z' }); });
  await change(WORDS, { delete: true }); await change(WORDS, { restore: true });
  ok('a phase somebody finished by hand stays finished', row('presence_milestones', DESIGN).status === 'complete');

  begin(() => { db.tables.presence_tasks = db.tables.presence_tasks.filter((t) => t.id !== DRAFT); });
  const last = await change(WORDS, { delete: true });
  ok('the last step of a phase takes the phase with it, and says so', last.status === 200 && last.body?.data?.phase === 'Design' && !(await steps()).includes('Design') && !(await path()).includes('Design'), last.text + JSON.stringify(await steps()));
  await change(WORDS, { restore: true });
  ok('…and Undo brings both back', (await steps()).includes('Write the about page') && (await path()).includes('Design') && row('presence_milestones', DESIGN).deleted_at === null);
  begin();
  await change(DRAFT, { delete: true }); await change(WORDS, { delete: true }); await change(DRAFT, { restore: true });
  ok('a step put back after its phase went brings the phase', (await H.get(A(), BAD)).body.data.steps.find((s) => s.id === DRAFT)?.phase?.title === 'Design');
}

// ═══ 3. a milestone that is a step itself ═══
begin();
{
  const r = await alter(TRAIN, { delete: true });
  ok('a milestone with no steps is taken off the same way', r.status === 200 && !(await steps()).includes('Training call') && !(await path()).includes('Training call'), r.text);
  const b = await alter(TRAIN, { restore: true });
  ok('…and put back', b.status === 200 && (await steps()).includes('Training call') && (await path()).includes('Training call'), b.text);
  const no = await alter(DESIGN, { delete: true });
  ok('one that has steps by now isn’t taken from under them', no.status === 409 && row('presence_milestones', DESIGN).deleted_at === null, no.text);
  const own = await change(LAUNCH, { delete: true });
  ok('a step that is a milestone’s own goes from their path too', own.status === 200 && !(await path()).includes('Lanch') && own.body.data.phase === undefined, own.text);
  await change(LAUNCH, { restore: true });
  ok('…and comes back to it', (await path()).includes('Lanch') && (await steps()).includes('Lanch'));
}

// ═══ 4. its words and its day ═══
begin();
{
  const r = await change(PHOTOS, { title: 'Send your bakery photos', due_date: '2027-01-05' });
  ok('its words and its day are changed', r.status === 200 && row('presence_tasks', PHOTOS).title === 'Send your bakery photos' && row('presence_tasks', PHOTOS).due_date === '2027-01-05', r.text);
  ok('the client reads the new ones, and is told nothing', (await portal()).tasks[0]?.title === 'Send your bakery photos' && net.emails.length === 0 && toThem().length === 0, JSON.stringify(toThem()));
  await change(LAUNCH, { title: 'Launch', due_date: '2027-01-20' });
  const m = row('presence_milestones', GOLIVE);
  ok('a typo mended on a milestone’s own step is mended on the client’s path', m.title === 'Launch' && m.due_date === '2027-01-20' && (await path()).includes('Launch'), JSON.stringify(m));
  ok('…so it still reads as one row', (await H.get(A(), BAD)).body.data.steps.filter((s) => /Launch|Lanch/.test(s.title + (s.phase?.title || ''))).every((s) => s.title === s.phase.title));
  await change(LAUNCH, { due_date: null });
  ok('its day cleared is cleared there', row('presence_milestones', GOLIVE).due_date === null);
  row('presence_milestones', GOLIVE).title = 'Go-live week';
  await change(LAUNCH, { title: 'Launch day' });
  ok('a phase that has its own name by now keeps it', row('presence_milestones', GOLIVE).title === 'Go-live week' && row('presence_tasks', LAUNCH).title === 'Launch day');
  await change(WORDS, { title: 'Write About' });
  ok('a step inside a phase leaves the phase’s name alone', row('presence_milestones', DESIGN).title === 'Design');
  begin(); net.failWhen = (method, u) => method === 'PATCH' && u.includes('/presence_milestones');
  const no = await change(LAUNCH, { title: 'Launch' });
  ok('when the client’s path can’t be changed, neither is', no.status === 502 && row('presence_tasks', LAUNCH).title === 'Lanch', no.text);
}

// ═══ 5. a standard step ═══
begin();
{
  const held = async () => (await H.get(A(), BAD)).body.data.checklist.find((s) => s.key === 'site_live');
  await change(STANDARD, { delete: true });
  ok('a standard step taken off is offered again', (await held()).present === false, JSON.stringify(await held()));
  db.tables.presence_tasks.push(step(rid('7', 15), 'Go live', { source: 'checklist:site_live' }));
  const no = await change(STANDARD, { restore: true });
  ok('…and never stands there twice', no.status === 409 && /already/.test(no.body?.message || '') && (await steps()).filter((t) => t === 'Go live').length === 1, no.text);
}

// ═══ 6. who, and what fails ═══
begin();
{
  const rev = await change(PHOTOS, { delete: true }, as('jwt-rev')), next = await change(PHOTOS, { delete: true }, as('jwt-b')), wrong = await change(PHOTOS, { delete: true }, A(), rid('a', 1));
  ok('a client’s own seat, another studio and another project’s address take nothing off', rev.status === 403 && next.status === 404 && wrong.status === 404 && row('presence_tasks', PHOTOS).deleted_at === null, JSON.stringify([rev.status, next.status, wrong.status]));
  ok('nor a phase', (await alter(TRAIN, { delete: true }, as('jwt-rev'))).status === 403 && (await alter(TRAIN, { delete: true }, as('jwt-b'))).status === 404 && row('presence_milestones', TRAIN).deleted_at === null);
  for (const [what, fails] of [['a read', (m, u) => m === 'GET' && u.includes('/presence_tasks?')], ['the save', (m, u) => m === 'PATCH' && u.includes('/presence_tasks?')]]) {
    begin(); net.failWhen = fails; const r = await change(WORDS, { delete: true }); net.failWhen = null;
    ok(`${what} that fails takes nothing off, and says to try again`, r.status === 502 && /try again/i.test(r.body?.message || '') && row('presence_tasks', WORDS).deleted_at === null, r.text);
  }
  begin(() => { db.tables.presence_tasks = db.tables.presence_tasks.filter((t) => t.id !== DRAFT); });
  await change(WORDS, { delete: true });
  net.failWhen = (m, u) => m === 'PATCH' && u.includes('/presence_tasks?'); const r = await change(WORDS, { restore: true }); net.failWhen = null;
  ok('an Undo that fails leaves the phase off with its step', r.status === 502 && !!row('presence_milestones', DESIGN).deleted_at && !!row('presence_tasks', WORDS).deleted_at, r.text);
  ok('…and works the next time', (await change(WORDS, { restore: true })).status === 200 && row('presence_milestones', DESIGN).deleted_at === null);
  db.tables.presence_projects.push(project(rid('a', 5), SITE_A, 'Empty one'));
  ok('a step that never was says so', (await change(rid('7', 99), { restore: true })).status === 404);
}
done('A STEP PUT RIGHT (builder item 1072)');
