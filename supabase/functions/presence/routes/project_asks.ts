// ── Ask the client: one door, one list (builder item 810, Dec 19 2026) ──────────────────────
// Its own file so it loads when first used, not at every wake of the function
// (tests/presence/cold_start_size_505_test.mjs).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { isStudioSide, loadProject, hiddenFromClient } from './projects.ts';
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
      svc(`presence_surveys?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,questions,status,created_at,asked_at,last_reminded_at&order=created_at.desc&limit=200`),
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
