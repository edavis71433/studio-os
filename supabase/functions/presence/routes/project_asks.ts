// ── Ask the client: one door, one list (builder item 810, Dec 19 2026) ──────────────────────
// Its own file so it loads when first used, not at every wake of the function
// (tests/presence/cold_start_size_505_test.mjs).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { isStudioSide, loadProject, hiddenFromClient, projectEvent, clearApprovalOverdue } from './projects.ts';
import { handleApprovalsCreate } from './project_delivery.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const clean = (s: unknown, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];

// The Dec 15 whole-app trace found five ways to ask a client for something on a project page, each
// with its own list. One "Ask the client" button now offers the five, and each goes through this one
// door, which makes the very request the old button made (so the client sees it on their Home under
// Needs you, is emailed, and is reminded, exactly as before):
//   POST /projects/:id/asks  { kind: 'question', question }                         a one-question survey
//                            { kind: 'questionnaire' }                               the New website questionnaire
//                            { kind: 'ok', title, summary?, due_date? }              an OK on something
//                            { kind: 'file', deliverable_id, title?, summary?, due_date? }   their OK on a file
//                            { kind: 'website', title?, summary?, due_date? }         the website draft
//   GET  /projects/:id/asks  the one list of what was asked, the answers in it (lib/project_asks.ts)
//   PATCH /projects/:id/asks/:ask  { take_back: true }   one that still waits, asked by mistake (false puts it back)
// Studio side only: a client's seat answers asks in their portal, it doesn't make them.
export async function handleProjectAsks(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  const project = await loadProject(site.id, projectId);
  if (!project) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  if (!(await isStudioSide(jwt, site, principal))) return json({ error: 'forbidden', message: 'Only your studio asks its client for things here.' }, 403, cors);
  const { asksOf, isAskKind, questionSurvey, QUESTION_MAX } = await import('../lib/project_asks.ts');
  if (req.method === 'GET') {
    const { callerToday } = await import('../lib/sales_lifecycle.ts');
    const today = callerToday(new URL(req.url).searchParams.get('today'), nowIso());
    const { surveyAnswersFor } = await import('../lib/survey_answers.ts');   // builder item 863
    const [ap, sv, rs, after] = await Promise.all([
      svc(`presence_approvals?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,subject_type,subject_id,title,status,due_date,requested_at,created_at,decided_at,decision_note,last_reminded_at&order=created_at.desc&limit=200`),
      svc(`presence_surveys?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,questions,status,created_at,updated_at,asked_at,last_reminded_at&order=created_at.desc&limit=200`),
      svc(`presence_survey_responses?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&status=eq.submitted&select=survey_id,answers,status,submitted_at&order=submitted_at.asc&limit=1000`),
      UUID_RE.test(String(project.client_id || '')) ? surveyAnswersFor(site.id, String(project.client_id)) : Promise.resolve([]),
    ]);
    // a read that fails is said, never shown as "nothing asked yet"
    if (!after || !ap.ok || !sv.ok || !rs.ok || !Array.isArray(ap.json) || !Array.isArray(sv.json) || !Array.isArray(rs.json)) return json({ error: 'read_failed', message: 'What you asked them couldn’t be read just now.' }, 502, cors);
    return json({ data: asksOf({ approvals: rows(ap), surveys: rows(sv), responses: rows(rs), after: after.filter((a) => a.project_id === projectId) }, today) }, 200, cors);
  }
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (!isAskKind(b?.kind)) return json({ error: 'validation', message: 'Ask for one of these: a question, a file to look at, an OK on something, the website draft or the questionnaire.' }, 422, cors);
  const hidden = hiddenFromClient(project, cors); if (hidden) return hidden;   // builder 954: they'd be asked for something they can't open
  const kind = b.kind as string;
  // the same request the old buttons made, through their own handlers: every rule, email and reminder stays
  const inner = (body: unknown) => new Request(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const relay = async (r: Response, title: string) => {
    const out = await r.json().catch(() => null) as { data?: { id?: string; title?: string }; emailed?: boolean; error?: string; message?: string } | null;
    if (!r.ok) return json(out ?? { error: 'write_failed', message: 'That didn’t go out. Try again.' }, r.status, cors);
    return json({ data: { kind, id: out?.data?.id || null, title: out?.data?.title || title }, emailed: out?.emailed === true }, 201, cors);
  };
  if (kind === 'question' || kind === 'questionnaire') {
    const { handleProjectSurveys } = await import('./service_intake.ts');
    if (kind === 'questionnaire') return relay(await handleProjectSurveys(inner({ ready: 'new_website' }), jwt, site, principal, projectId, cors), 'New website questionnaire');
    const q = clean(b.question, QUESTION_MAX);
    if (!q) return json({ error: 'validation', message: 'Write the question you want them to answer.' }, 422, cors);
    const made = questionSurvey(q);
    return relay(await handleProjectSurveys(inner({ title: made.title, questions: made.questions }), jwt, site, principal, projectId, cors), made.title);
  }
  const common = { title: clean(b.title, 200) || undefined, summary: clean(b.summary, 2000) || undefined, ...(b.due_date ? { due_date: b.due_date } : {}) };
  if (kind === 'ok') {
    if (!common.title) return json({ error: 'validation', message: 'Say what needs their OK.' }, 422, cors);
    // review of PR 716 (S7): its own ask each time ('custom'), so a second OK never quietly sets the first aside
    // (an approval on the project itself replaced the one before it)
    return relay(await handleApprovalsCreate(inner({ subject_type: 'custom', ...common }), jwt, site, principal, projectId, cors), common.title);
  }
  if (kind === 'file') {
    if (!UUID_RE.test(String(b.deliverable_id || ''))) return json({ error: 'validation', message: 'Pick the file they should look at.' }, 422, cors);
    return relay(await handleApprovalsCreate(inner({ subject_type: 'deliverable', subject_id: b.deliverable_id, ...common }), jwt, site, principal, projectId, cors), common.title || '');
  }
  // the website draft: captured as it stands now (routes/client_drafts.ts), page by page in their portal
  return relay(await handleApprovalsCreate(inner({ subject_type: 'website', ...common }), jwt, site, principal, projectId, cors), common.title || 'Your website draft');
}

// ── Builder item 1062 (seen live Dec 22 2026): an ask made by mistake could not be taken back. It stood in the client's
// portal as overdue, with a reminder by email until a week after its day, and nothing on the project's page to press.
// Taken back, it leaves their portal, no reminder goes, the studio's own "still waiting" line goes, and the project's
// history says so. The client is sent nothing: whoever follows the older email, or has the page open, reads that it isn't
// needed any more. What they answered first always stands. Undo asks it again as it was.
export async function handleProjectAsk(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId) || !UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const project = await loadProject(site.id, projectId);
  if (!project) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  if (!(await isStudioSide(jwt, site, principal))) return json({ error: 'forbidden', message: 'Only your studio takes back what it asked.' }, 403, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (typeof b?.take_back !== 'boolean') return json({ error: 'validation', message: 'Say whether to take it back or ask it again.' }, 422, cors);
  const off = b.take_back === true;
  const [{ takenBack }, { isQuestionnaireTitle }] = await Promise.all([import('../lib/project_asks.ts'), import('../lib/starter_questionnaire.ts')]);
  const here = `site_id=eq.${site.id}&project_id=eq.${projectId}&deleted_at=is.null`, one = `id=eq.${id}&${here}`;
  const unread = () => json({ error: 'read_failed', message: 'That didn’t load just now, so nothing was changed. Try again in a moment.' }, 502, cors);
  const unsaved = () => json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502, cors);
  const answered = () => json({ error: 'answered', message: 'They’ve answered this one, so it stays.' }, 409, cors);
  const again = (what: string) => json({ error: 'asked_again', message: `You’ve asked for ${what} again since, so this one isn’t needed.` }, 409, cors);
  const [ap, sv] = await Promise.all([
    svc(`presence_approvals?${one}&select=id,title,status,decided_at,subject_type,subject_id&limit=1`),
    svc(`presence_surveys?${one}&select=id,title,status&limit=1`),
  ]);
  if (!ap.ok || !sv.ok) return unread();
  const a = rows(ap)[0], s = rows(sv)[0], row = a || s, title = String(row?.title ?? '').trim();
  if (!row) return json({ error: 'not_found', message: 'That isn’t on this project any more.' }, 404, cors);
  const done = json({ data: { id, title, taken_back: off } }, 200, cors);
  if (off ? (a ? takenBack(a) : s.status === 'closed') : row.status === (a ? 'pending' : 'active')) return done;   // pressed twice
  if (a ? (off ? a.status !== 'pending' : !takenBack(a)) : s.status !== (off ? 'active' : 'closed')) return a && a.status === 'superseded' ? again('that') : answered();
  const at = nowIso(), write = (path: string, body: unknown) => svc(path, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  let up;
  if (a) {
    if (!off && (a.subject_type === 'website' || a.subject_id)) {   // one ask at a time for a file and for the draft, as when it was asked
      const same = a.subject_type === 'website' ? '&subject_type=eq.website' : `&subject_type=eq.${a.subject_type}&subject_id=eq.${a.subject_id}`;
      const newer = await svc(`presence_approvals?${here}${same}&status=eq.pending&select=id&limit=1`);
      if (!newer.ok) return unread();
      if (rows(newer).length) return again('that');
    }
    up = await write(`presence_approvals?${one}&status=eq.${off ? 'pending' : 'superseded'}&select=id`, off
      ? { status: 'superseded', decided_at: at, decided_by: String(principal.userId || principal.email || ''), decided_by_kind: principal.kind }
      : { status: 'pending', decided_at: null, decided_by: '', decided_by_kind: '' });
  } else {
    const [got, all] = await Promise.all([
      svc(`presence_survey_responses?survey_id=eq.${id}&site_id=eq.${site.id}&status=eq.submitted&deleted_at=is.null&select=id&limit=1`),
      off || !isQuestionnaireTitle(title) ? null : svc(`presence_surveys?${here}&status=neq.closed&select=title&limit=200`),
    ]);
    if (!got.ok || (all && !all.ok)) return unread();
    if (rows(got).length) return answered();
    if (all && rows(all).some((x) => isQuestionnaireTitle(x.title))) return again('the questionnaire');
    up = await write(`presence_surveys?${one}&status=eq.${off ? 'active' : 'closed'}&select=id`, { status: off ? 'closed' : 'active', updated_at: at });
  }
  if (!up.ok) return unsaved();
  if (!rows(up).length) return off ? answered() : again('that');   // it moved between the read and the press
  await projectEvent(site.id, projectId, 'note', principal, false, { did: off ? 'ask_off' : 'ask_back', [a ? 'approval_id' : 'survey_id']: id, title });
  if (a) await clearApprovalOverdue(site.id, projectId, id, !off);
  return done;
}
