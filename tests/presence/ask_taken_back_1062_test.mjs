// ── Something asked by mistake, taken back (builder item 1062, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/ask_taken_back_1062_test.mjs
// An OK asked by mistake stood in the client's portal as overdue, with a reminder by email until a week after its day,
// and the project's page had nothing to press. Now each ask that still waits can be taken back, with Undo, whatever it
// is. Real handlers against the in-memory PostgREST. Made-up names only.
import { mod, AS, CD, ok, done, quiet, fresh, A, as, H, theirs, row, db, net, rid, req, call, cors, project, BAD, RUN, SITE_A, CLIENT_A, FILE, OK_LATE, OK_DRAFT, NEWS, event } from './harbor_world.mjs';

const R = await mod('lib/client_reminders.ts'), N = await mod('lib/notifications.ts'), DP = await mod('routes/dispute_proof.ts'), AP = await mod('lib/approvals.ts'), L = await mod('commerce/lifecycle.ts'), DR = await mod('routes/client_drafts.ts');
const QUESTION = rid('3', 1), FORM = rid('3', 2), OK_FILE = rid('f', 4), T = '2026-12-10T18:00:00Z';
const survey = (id, title, questions) => ({ id, site_id: SITE_A, project_id: BAD, title, questions, status: 'active', client_visible: true, asked_at: '2026-12-19T16:00:00Z', last_reminded_at: null, created_at: T, updated_at: T, deleted_at: null });
const PERIOD = AP.approvalOverduePeriod(BAD, OK_LATE);
const begin = (change = () => {}) => {
  fresh();
  db.tables.presence_tasks = [];
  db.tables.presence_surveys = [survey(QUESTION, 'What time do you open?', [{ key: 'question', label: 'What time do you open?', type: 'text' }]), survey(FORM, 'New website questionnaire', [{ key: 'about', label: 'What do you do?', type: 'text' }])];
  db.tables.presence_survey_responses = [];
  db.tables.presence_approvals.push({ ...row('presence_approvals', OK_LATE), id: OK_FILE, subject_type: 'deliverable', subject_id: FILE, title: 'Logo files', due_date: null });
  db.tables.presence_plan_notices = [{ id: rid('2', 1), site_id: SITE_A, client_id: CLIENT_A, kind: 'approval_overdue', period: PERIOD, headline: 'Still waiting', body: '', status: 'active', created_at: NEWS }];
  db.tables.presence_project_events = [event(1, BAD, 'approval_requested', { approval_id: OK_LATE, title: 'The home page' }), event(2, BAD, 'survey_requested', { survey_id: QUESTION, title: 'What time do you open?' })];
  change();
};
const press = (id, take_back, w = A(), p = BAD) => (AS.handleProjectAsk ? quiet(() => call(AS.handleProjectAsk(req('PATCH', `/projects/${p}/asks/${id}`, { take_back }), w.jwt, w.site, w.principal, p, id, cors))) : Promise.resolve({ status: 0, body: {}, text: 'there is no way to take one back' }));
const list = async (today = '2026-12-27') => ((await call(AS.handleProjectAsks(req('GET', `/projects/${BAD}/asks?today=${today}`), A().jwt, A().site, A().principal, BAD, cors))).body?.data) || [];
const state = async (id) => (await list()).find((a) => a.id === id)?.state;
const portal = async () => { const d = (await theirs().open(BAD)).body?.data || {}; return { oks: (d.approvals || []).map((a) => a.id), forms: (d.surveys || []).map((s) => s.id) }; };
const look = (id) => { const me = as('jwt-cust', db.tables.presence_sites[2].id); return call(CD.handleClientSurvey(req('GET', `/client/surveys/${id}`), me.site, me.principal, id, cors)); };
const answer = (id) => { const me = as('jwt-cust', db.tables.presence_sites[2].id); return quiet(() => call(CD.handleClientSurveyRespond(req('POST', `/client/surveys/${id}/respond`, { answers: { question: 'Seven', about: 'Bread' } }), me.site, me.principal, id, cors))); };
const line = () => db.tables.presence_plan_notices[0].status;
const history = () => db.tables.presence_project_events.filter((e) => e.kind === 'note').map((e) => DP.projectEventText(e.kind, e.detail, N.notifLabel));

// ═══ 1. an OK, overdue ═══
begin();
{
  ok('it stands overdue, for both', (await list()).find((a) => a.id === OK_LATE)?.overdue === true && (await portal()).oks.includes(OK_LATE));
  const r = await press(OK_LATE, true);
  ok('an OK asked by mistake is taken back', r.status === 200 && r.body?.data?.taken_back === true && r.body.data.title === 'The home page', r.text);
  ok('…and leaves their portal, their bell and their number', !(await portal()).oks.includes(OK_LATE) && !((await theirs().bell()).body?.data || []).some((e) => e.kind === 'approval_requested'), JSON.stringify(await portal()));
  const mine = (await list()).find((a) => a.id === OK_LATE);
  ok('…the studio reads it was taken back, and when', mine?.state === 'taken_back' && !!mine.answered_at && !mine.overdue && mine.answer === '', JSON.stringify(mine));
  ok('…after what still waits', (await list()).findIndex((a) => a.id === OK_LATE) > (await list()).filter((a) => a.state === 'waiting').length - 1);
  const job = await quiet(() => L.runApprovalReminders(50));
  ok('…no reminder goes', job.reminded === 0 && net.emails.length === 0, JSON.stringify(job));
  ok('…the studio’s own line about it goes', line() === 'dismissed');
  ok('…and they are told nothing by it', net.emails.length === 0 && db.tables.presence_project_events.filter((e) => e.client_visible).length === 2);
  ok('…the project’s history says so', JSON.stringify(history()) === JSON.stringify(['What was asked of the client was taken back: The home page']), JSON.stringify(history()));
  const late = await theirs().decide(OK_LATE);
  ok('a client whose page was open, or who follows the older email, is told in words', late.status === 409 && late.body?.error === 'not_needed' && /doesn’t need this any more/.test(late.body.message) && row('presence_approvals', OK_LATE).status === 'superseded', late.text);
  ok('a second press is no error', (await press(OK_LATE, true)).status === 200 && history().length === 1);
  const back = await press(OK_LATE, false), a = row('presence_approvals', OK_LATE);
  ok('Undo asks it again, as it was', back.status === 200 && a.status === 'pending' && a.decided_at === null && a.decided_by === '' && a.due_date === '2026-12-21' && (await portal()).oks.includes(OK_LATE) && (await state(OK_LATE)) === 'waiting', back.text + JSON.stringify(a));
  ok('…the studio’s line with it, and nothing sent', line() === 'active' && net.emails.length === 0);
  ok('…and they can answer it', (await theirs().decide(OK_LATE)).status === 200 && (await state(OK_LATE)) === 'approved');
}

// ═══ 2. every other kind ═══
begin();
for (const [what, id] of [['a question', QUESTION], ['the questionnaire', FORM]]) {
  const r = await press(id, true);
  ok(`${what} is taken back`, r.status === 200 && (await state(id)) === 'taken_back' && !(await portal()).forms.includes(id), r.text);
  const seen = await look(id), sent = await answer(id);
  ok('…whoever has it open is told in words, and nothing is kept', seen.status === 404 && sent.status === 404 && /doesn’t need this any more/.test(seen.body?.message || '') && /doesn’t need this any more/.test(sent.body?.message || '') && db.tables.presence_survey_responses.length === 0, seen.text + sent.text);
  const reminders = await quiet(() => R.runClientReminders(50, '2026-12-22T20:00:00Z'));
  ok('…no reminder names it', !JSON.stringify(net.emails).includes(id === FORM ? 'questionnaire' : 'What time do you open'), JSON.stringify([reminders, net.emails]).slice(0, 400));
  net.emails.length = 0;
  await press(id, false);
  ok('…and Undo asks it again', (await state(id)) === 'waiting' && (await portal()).forms.includes(id));
}
begin();
{
  for (const id of [OK_FILE, OK_DRAFT]) await press(id, true);
  ok('a file’s OK and the website draft go the same way', (await state(OK_FILE)) === 'taken_back' && (await state(OK_DRAFT)) === 'taken_back' && !(await portal()).oks.includes(OK_FILE) && !(await portal()).oks.includes(OK_DRAFT));
  ok('…the file itself stays shared', ((await theirs().open(BAD)).body?.data?.deliverables || []).some((f) => f.id === FILE));
  const me = as('jwt-cust', db.tables.presence_sites[2].id);
  ok('…the draft can’t be opened by its older link', (await quiet(() => call(DR.handleClientDraft(req('GET', `/client/approvals/${OK_DRAFT}/draft`), me.site, me.principal, OK_DRAFT, cors)))).status === 404);
  const file = { ...row('presence_approvals', OK_FILE), id: rid('f', 5), status: 'pending', decided_at: null };
  db.tables.presence_approvals.push(file);
  const no = await press(OK_FILE, false);
  ok('Undo never leaves two asks for one file', no.status === 409 && /again since/.test(no.body?.message || '') && (await state(OK_FILE)) === 'taken_back', no.text);
  db.tables.presence_approvals.push({ ...row('presence_approvals', OK_DRAFT), id: rid('f', 6), subject_id: rid('f', 8), status: 'pending', decided_at: null });
  ok('…or two drafts', (await press(OK_DRAFT, false)).status === 409);
}

// ═══ 3. the questionnaire can be sent again ═══
begin();
{
  const no = await H.ask(A(), BAD, { kind: 'questionnaire' });
  ok('(a project has one)', no.status === 409, no.text);
  await press(FORM, true);
  const again = await quiet(() => H.ask(A(), BAD, { kind: 'questionnaire' }));
  ok('one taken back can be sent again', again.status === 201, again.text);
  ok('…and then Undo of the first says so', (await press(FORM, false)).status === 409);
}

// ═══ 4. what they answered stands ═══
begin();
{
  await theirs().decide(OK_LATE); await answer(QUESTION);
  const a = await press(OK_LATE, true), q = await press(QUESTION, true);
  ok('one they have answered isn’t taken back', a.status === 409 && q.status === 409 && /answered/.test(a.body?.message || '') && (await state(OK_LATE)) === 'approved' && (await state(QUESTION)) === 'answered', a.text + q.text);
  const old = await press(rid('f', 2), true);
  ok('nor one a newer ask replaced', old.status === 409 && row('presence_approvals', rid('f', 2)).decided_at == null, old.text);
  begin(); net.failWhen = null;
  const real = globalThis.fetch; let once = true;
  globalThis.fetch = async (u, i = {}) => { if (once && (i.method === 'PATCH') && String(u).includes('/presence_approvals')) { once = false; Object.assign(row('presence_approvals', OK_LATE), { status: 'approved', decided_at: NEWS }); } return real(u, i); };
  const race = await press(OK_LATE, true); globalThis.fetch = real;
  ok('an answer that came as the button was pressed is kept', race.status === 409 && row('presence_approvals', OK_LATE).status === 'approved' && line() === 'active', race.text);
}

// ═══ 5. who, and what fails ═══
begin();
{
  const rev = await press(OK_LATE, true, as('jwt-rev')), next = await press(OK_LATE, true, as('jwt-b')), wrong = await press(OK_LATE, true, A(), RUN);
  ok('a client’s own seat, another studio and another project’s address take nothing back', rev.status === 403 && next.status === 404 && wrong.status === 404 && row('presence_approvals', OK_LATE).status === 'pending', JSON.stringify([rev.status, next.status, wrong.status]));
  for (const [what, fails] of [['a read', (m, u) => m === 'GET' && u.includes('/presence_surveys?')], ['the save', (m, u) => m === 'PATCH' && u.includes('/presence_approvals?')]]) {
    begin(); net.failWhen = fails; const r = await press(OK_LATE, true); net.failWhen = null;
    ok(`${what} that fails changes nothing, and says to try again`, r.status === 502 && /try again/i.test(r.body?.message || '') && row('presence_approvals', OK_LATE).status === 'pending' && history().length === 0, r.text);
  }
  begin(); net.failWhen = (m, u) => m === 'GET' && u.includes('/presence_survey_responses?'); const r = await press(QUESTION, true); net.failWhen = null;
  ok('nor when their answers can’t be read', r.status === 502 && row('presence_surveys', QUESTION).status === 'active', r.text);
}
done('AN ASK TAKEN BACK (builder item 1062)');
