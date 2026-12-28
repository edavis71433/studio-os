// ── What couldn't be read is never "none" in a client's portal (builder item 1149, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_page_unread_1149_test.mjs
// A client's project page is seven reads. One the database didn't answer came back as an empty list, so an OK
// that waited, a to-do or a file was simply not there, and Home said "You're all caught up." The buttons on it did
// the same: a step still theirs "isn't on your list any more", a survey already answered was asked again. And the
// bell counted nothing, which marked the news as seen. Real handlers against the in-memory PostgREST. Made-up names.
import { CD, theirs, as, ok, done, quiet, fresh, row, db, net, rid, req, call, cors, event, BAD, FILE, MEDIA, OK_LATE, SITE_A, SITE_C, USERS, T1 } from './harbor_world.mjs';

const TASK = rid('7', 1), PHASE = rid('4', 1), ASKED = rid('4', 5), TALK = rid('3', 1);
const IVY = USERS['jwt-cust'].id;
const QUESTIONS = [{ key: 'day', label: 'Which day suits you?', type: 'text', required: true }];
const begin = () => {
  fresh();
  db.tables.presence_milestones = [{ id: PHASE, site_id: SITE_A, project_id: BAD, title: 'Design', status: 'open', client_visible: true, due_date: null, sort_order: 0, completed_at: null, created_at: T1, deleted_at: null }];
  db.tables.presence_surveys = [{ id: ASKED, site_id: SITE_A, project_id: BAD, title: 'Which day suits you?', questions: QUESTIONS, status: 'active', client_visible: true, created_at: T1, deleted_at: null }];
  db.tables.presence_survey_responses = [{ id: rid('4', 6), site_id: SITE_A, survey_id: ASKED, project_id: BAD, respondent: IVY, answers: { day: 'Friday' }, status: 'submitted', submitted_at: T1, created_at: T1, deleted_at: null }];
  db.tables.presence_project_events.push(event(11, BAD, 'client_action', { task_id: TASK, title: 'Send your bakery photos' }));
  db.tables.presence_support_requests = [{ id: TALK, site_id: SITE_A, client_id: null, project_id: null, requester: IVY, subject: 'A new opening hour', body: 'We open at seven now.', status: 'open', priority: 'normal', resolved_at: null, created_at: T1, updated_at: T1, deleted_at: null }];
  db.tables.presence_support_messages = [{ id: rid('3', 2), site_id: SITE_A, request_id: TALK, body: 'Thanks, it is on the page.', author: 'owner@studio-a.example', author_kind: 'client', created_at: T1, deleted_at: null }];
  db.tables.presence_activity_reads = [{ site_id: SITE_A, reader: `client:${as('jwt-cust').site.client_id}`, last_seen_at: '2026-12-22T19:00:00Z' }];
};
/** The door as a client's page gets its answer: a read that stopped the step is index.ts's 502 "try again". */
const door = (fn) => quiet(() => call(fn()).catch((e) => { if (e?.name === 'ReadFailed') return { status: 502, body: { error: 'read_failed' }, text: 'read_failed' }; throw e; }));
const at = (handler, method, path, ...rest) => { const w = as('jwt-cust', SITE_C); return door(() => handler(req(method, path, rest[1]), w.site, w.principal, ...rest[0], cors)); };
const D = {
  page: () => at(CD.handleClientProject, 'GET', `/client/projects/${BAD}`, [BAD]),
  report: () => at(CD.handleClientReport, 'GET', `/client/projects/${BAD}/report`, [BAD]),
  tick: () => at(CD.handleClientTaskDone, 'POST', `/client/projects/${BAD}/tasks/${TASK}/done`, [BAD, TASK], {}),
  decide: () => at(CD.handleClientApprovalDecide, 'POST', `/client/approvals/${OK_LATE}/decide`, [OK_LATE], { decision: 'approved' }),
  survey: () => at(CD.handleClientSurvey, 'GET', `/client/surveys/${ASKED}`, [ASKED]),
  answer: () => at(CD.handleClientSurveyRespond, 'POST', `/client/surveys/${ASKED}/respond`, [ASKED], { answers: { day: 'Monday' } }),
  file: () => at(CD.handleClientDeliverableDownload, 'GET', `/client/deliverables/${FILE}/download`, [FILE]),
  share: () => at(CD.handleClientUploadCreate, 'POST', `/client/projects/${BAD}/uploads`, [BAD], { media_id: MEDIA, title: 'The menu' }),
  bell: () => at(CD.handleClientNotifications, 'GET', '/client/notifications', []),
  talk: () => at(CD.handleClientSupportOne, 'GET', `/client/support/${TALK}`, [TALK]),
  reply: () => at(CD.handleClientSupportMessage, 'POST', `/client/support/${TALK}/messages`, [TALK], { body: 'Thank you!' }),
};
/** One read the database doesn't answer, the rest as they were: `hit` says it was really asked for. */
let hit = 0;
const unread = (part) => { hit = 0; net.failWhen = (m, u) => m === 'GET' && u.includes(part) && ++hit > 0; };
const refused = (r) => r.status === 502 && !r.body?.data;

// ═══ with every read answered, all of it is there ═══
begin();
{
  const d = (await D.page()).body?.data || {};
  ok('their project’s page has the phase, the step, the file, the OKs and the survey', d.milestones?.length === 1 && d.tasks?.length === 1 && d.deliverables?.length === 1 && d.approvals?.length === 2 && d.surveys?.length === 1 && d.events?.length > 0, JSON.stringify(d));
  ok('…and the survey they answered is marked so', d.surveys?.[0]?.answered === true);
  const n = (await D.bell()).body;
  ok('the bell has what the studio did', n?.data?.length > 0 && n.unread_count === 0, JSON.stringify(n));
  ok('their conversation has the reply', (await D.talk()).body?.data?.messages?.length === 1);
}

// ═══ the page: whichever read failed, it says so, and nothing is told as "none" ═══
for (const [what, part] of [
  ['the phases', '/presence_milestones?project_id='], ['the steps', '/presence_tasks?project_id='], ['what happened', '/presence_project_events?project_id='],
  ['the files', '/presence_deliverables?project_id='], ['the OKs', '/presence_approvals?project_id='], ['the surveys', '/presence_surveys?project_id='],
  ['which surveys they answered', '/presence_survey_responses?project_id='],
]) {
  begin(); unread(part);
  const r = await D.page();
  ok(`${what} couldn’t be read: the page says so, never an empty list`, hit > 0 && refused(r), `${hit} ${r.status} ${r.text}`);
}
for (const [what, part] of [['the steps', '/presence_tasks?project_id='], ['the phases', '/presence_milestones?project_id='], ['the files', '/presence_deliverables?project_id='], ['the OKs', '/presence_approvals?project_id='], ['the last news', '/presence_project_events?project_id=']]) {
  begin(); unread(part);
  const r = await D.report();
  ok(`${what} couldn’t be read: its summary counts nothing wrong`, hit > 0 && refused(r), `${hit} ${r.status} ${r.text}`);
}

// ═══ its buttons: "try again", never "that isn't here" ═══
for (const [what, press, part, still] of [
  ['Mark done', D.tick, `/presence_tasks?id=eq.${TASK}`, () => row('presence_tasks', TASK).status === 'todo'],
  ['Approve', D.decide, `/presence_approvals?id=eq.${OK_LATE}&site_id=`, () => row('presence_approvals', OK_LATE).status === 'pending'],
  ['Open survey', D.survey, `/presence_surveys?id=eq.${ASKED}&site_id=`, () => true],
  ['a survey already answered', D.survey, '/presence_survey_responses?survey_id=', () => true],
  ['sending its answers', D.answer, `/presence_surveys?id=eq.${ASKED}&site_id=`, () => db.tables.presence_survey_responses.length === 1],
  ['sending them a second time', D.answer, '/presence_survey_responses?survey_id=', () => db.tables.presence_survey_responses.length === 1],
  ['a file to open', D.file, `/presence_deliverables?id=eq.${FILE}&site_id=`, () => true],
  ['the file itself', D.file, `/presence_media?id=eq.${MEDIA}`, () => true],
  ['a file they sent', D.share, `/presence_media?id=eq.${MEDIA}`, () => db.tables.presence_deliverables.length === 1],
]) {
  begin(); Object.assign(row('presence_media', MEDIA), { metadata: { client_upload: true, upload_customer: as('jwt-cust').site.client_id, upload_project: BAD } });
  unread(part);
  const r = await press();
  ok(`${what}: try again, and nothing is changed`, hit > 0 && refused(r) && still(), `${hit} ${r.status} ${r.text}`);
}

// ═══ the bell and a conversation ═══
for (const [what, part] of [['the news', '/presence_project_events?site_id='], ['their requests', '/presence_support_requests?site_id='], ['the replies to them', '/presence_support_messages?site_id='], ['when they last looked', '/presence_activity_reads?']]) {
  begin(); unread(part);
  const r = await D.bell();
  ok(`${what} couldn’t be read: the bell says so, so nothing is marked as seen`, hit > 0 && refused(r) && r.body?.unread_count === undefined, `${hit} ${r.status} ${r.text}`);
}
for (const [what, press, part] of [['a conversation', D.talk, `/presence_support_requests?id=eq.${TALK}`], ['its replies', D.talk, '/presence_support_messages?request_id='], ['a reply to it', D.reply, `/presence_support_requests?id=eq.${TALK}`]]) {
  begin(); unread(part);
  const r = await press();
  ok(`${what} couldn’t be read: try again, never gone or without an answer`, hit > 0 && refused(r) && db.tables.presence_support_messages.length === 1, `${hit} ${r.status} ${r.text}`);
}

// ═══ what may go missing without a word that is untrue ═══
begin();
{
  Object.assign(row('presence_deals', rid('d', 2)), { revision_rounds: 2 });
  unread('/presence_deals?id=eq.');
  const r = await D.page();
  ok('a count of rounds that couldn’t be read is left out, and the page still opens', hit > 0 && r.status === 200 && r.body.data.rounds === undefined && r.body.data.tasks.length === 1, r.text);
}
done('WHAT COULDN’T BE READ IS NEVER "NONE" (builder item 1149)');
