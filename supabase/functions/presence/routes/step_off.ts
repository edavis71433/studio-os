// ── A step taken off a project, and put back (builder item 1072, Dec 27 2026) ──
// A step added by mistake stayed for good. PATCH …/tasks/:id and …/milestones/:id take { delete: true } and
// { restore: true }, as a to-do does (PATCH /sales/deal-tasks/:id, sales item 200). It is one column on the row
// (deleted_at): every list, the portal, the reminders and the counts already leave such a row out, and Undo clears
// it. Nobody is told: a to-do that is taken off leaves the client's portal, and their bell with it (lib/news_now.ts).
//   - a phase is the heading over its steps, so the last of them takes it along, and brings it back
//   - a phase whose other steps are all done is done without this one; Undo opens it again
//   - a milestone with no steps of its own is a step itself, and goes the same way
// Its own file, so it loads when it is asked for and not at every wake.
import { json } from '../../_shared/http.ts';
import { svc, mustRows, isReadFailed } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { followPhase, projectEvent } from './projects.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

type Cors = Record<string, string>;
type Kind = 'task' | 'milestone';
const TABLE: Record<Kind, string> = { task: 'presence_tasks', milestone: 'presence_milestones' };
const read = async (path: string, what: string) => mustRows(await svc(path).catch(() => null), what);
const write = (path: string, body: Record<string, unknown>) =>
  svc(`${path}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) }).catch(() => null);
const wrote = (r: { ok?: boolean; json?: unknown } | null) => !!r?.ok && Array.isArray(r.json) && r.json.length > 0;

/** PATCH …/tasks/:id and …/milestones/:id with { delete: true } (`off`) or { restore: true }. The door has already
 *  asked who it is (routes/projects.ts). */
export async function handleStepOff(site: SiteRow, principal: Principal, projectId: string, kind: Kind, id: string, off: boolean, cors: Cors): Promise<Response> {
  const failed = (how: string) => json({ error: how, message: off ? 'We couldn’t take that step off just now. Try again in a moment.' : 'We couldn’t put that step back just now. Try again in a moment.' }, 502, cors);
  try { return off ? await takeOff(site.id, principal, projectId, kind, id, cors, failed) : await putBack(site.id, principal, projectId, kind, id, cors, failed); }
  catch (e) { if (!isReadFailed(e)) throw e; return failed('read_failed'); }
}

const scope = (siteId: string, projectId: string) => `&project_id=eq.${projectId}&site_id=eq.${siteId}`;
const notHere = (message: string, cors: Cors) => json({ error: 'not_found', message }, 404, cors);
/** For the project's own history (routes/dispute_proof.ts reads it); never the client's. */
const note = (siteId: string, projectId: string, principal: Principal, did: 'step_off' | 'step_back', kind: Kind, id: string, title: unknown) =>
  projectEvent(siteId, projectId, 'note', principal, false, { did, [`${kind}_id`]: id, title: String(title ?? '') });

async function takeOff(siteId: string, principal: Principal, projectId: string, kind: Kind, id: string, cors: Cors, failed: (how: string) => Response): Promise<Response> {
  const mine = scope(siteId, projectId);
  const row = (await read(`${TABLE[kind]}?id=eq.${id}${mine}&deleted_at=is.null&select=*&limit=1`, 'the step'))[0];
  if (!row) return notHere('That step isn’t on this project any more.', cors);
  const phaseId = kind === 'milestone' ? id : String(row.milestone_id ?? '');
  const inPhase = UUID_RE.test(phaseId) ? await read(`presence_tasks?milestone_id=eq.${phaseId}${mine}&deleted_at=is.null&select=id&limit=2`, 'the steps beside it') : [];
  if (kind === 'milestone' && inPhase.length) return json({ error: 'has_steps', message: 'This one has steps of its own by now. Take those off first.' }, 409, cors);
  const at = new Date().toISOString();
  const alone = kind === 'task' && UUID_RE.test(phaseId) && inPhase.every((t) => String(t.id) === id);
  const done = await write(`${TABLE[kind]}?id=eq.${id}${mine}&deleted_at=is.null`, { deleted_at: at });
  if (!done?.ok) return failed('write_failed');
  if (!wrote(done)) return notHere('That step isn’t on this project any more.', cors);
  let phase = '';
  if (alone) {
    const m = (await read(`presence_milestones?id=eq.${phaseId}${mine}&deleted_at=is.null&select=title&limit=1`, 'its phase').catch(() => null))?.[0];
    // a phase left behind with nothing in it would stand in the list as a step nobody added
    if (m && wrote(await write(`presence_milestones?id=eq.${phaseId}${mine}&deleted_at=is.null`, { deleted_at: at }))) phase = String(m.title ?? '');
  } else if (kind === 'task') await followPhase(siteId, projectId, row.milestone_id, principal);
  await note(siteId, projectId, principal, 'step_off', kind, id, row.title);
  return json({ data: { deleted: true, id, title: String(row.title ?? ''), ...(phase && phase !== row.title ? { phase } : {}) } }, 200, cors);
}

async function putBack(siteId: string, principal: Principal, projectId: string, kind: Kind, id: string, cors: Cors, failed: (how: string) => Response): Promise<Response> {
  const mine = scope(siteId, projectId);
  const row = (await read(`${TABLE[kind]}?id=eq.${id}${mine}&select=*&limit=1`, 'the step'))[0];
  if (!row) return notHere('That step isn’t here any more, so it couldn’t be put back.', cors);
  const back = () => json({ data: { restored: true, id, title: String(row.title ?? '') } }, 200, cors);
  if (!row.deleted_at) return back();   // on the project already: an Undo whose answer was lost, pressed again
  const again = String(row.source ?? '').startsWith('checklist:')
    ? await read(`presence_tasks?source=eq.${encodeURIComponent(String(row.source))}${mine}&deleted_at=is.null&select=id&limit=1`, 'the standard steps') : [];
  const twice = () => json({ error: 'already_here', message: 'That standard step was added again since, so it is on the project already.' }, 409, cors);
  if (again.length) return twice();
  const phase = kind === 'task' && UUID_RE.test(String(row.milestone_id ?? ''))
    ? (await read(`presence_milestones?id=eq.${row.milestone_id}${mine}&select=id,status,completed_at,deleted_at&limit=1`, 'its phase'))[0] : null;
  // the phase first: it left with this step, or with a later one, and a step back without it would stand in no phase
  const together = !!phase?.deleted_at && Date.parse(String(phase.deleted_at)) >= Date.parse(String(row.deleted_at));
  if (together && !wrote(await write(`presence_milestones?id=eq.${phase!.id}${mine}`, { deleted_at: null }))) return failed('write_failed');
  const done = await write(`${TABLE[kind]}?id=eq.${id}${mine}&deleted_at=not.is.null`, { deleted_at: null });
  if (!wrote(done)) {
    if (together) await write(`presence_milestones?id=eq.${phase!.id}${mine}`, { deleted_at: phase!.deleted_at });
    return done?.status === 409 ? twice() : failed('write_failed');
  }
  // done only because this step was off: open again with it
  if (phase && phase.status === 'complete' && row.status !== 'done' && Date.parse(String(phase.completed_at ?? '')) >= Date.parse(String(row.deleted_at))) {
    await write(`presence_milestones?id=eq.${phase.id}${mine}&status=eq.complete`, { status: 'open', completed_at: null });
  }
  await note(siteId, projectId, principal, 'step_back', kind, id, row.title);
  return back();
}
