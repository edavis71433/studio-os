// ── Deliverables & Approvals routes (Presence CMS Phase 2, P2-D-2) ───────────
// Deliverables = a client-facing OVERLAY on the ONE media store (presence_media),
// downloaded via the existing signed-URL path (no second bucket). Approvals = ONE
// generic decision bound to the exact item + version (content_hash), reusing the
// contract version-integrity idiom. Site-scoped; studio manages; the client
// reviews. No parallel systems.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { signDownload, createUpload, STUDIO_DOOR } from '../lib/media.ts';
import { verifyStoredUpload } from '../lib/upload_check.ts';
import { downloadName } from '../lib/client_files.ts';
import { isStudioSide, studioDenied, loadProject, projectEvent, clearApprovalOverdue } from './projects.ts';
import { isDecision, isSubjectType, canDecideApproval, approvalHash, cleanDueDate, dueDateText } from '../lib/approvals.ts';
import { emailBridgedCustomer } from '../lib/service_bridge.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';

const clean = (s: unknown, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const actor = (p: Principal) => ({ by: p.email || p.userId || 'system', kind: p.kind });

// ═══ DELIVERABLES (overlay on presence_media) ═══
/** Mint a signed upload URL for a deliverable file, reusing the ONE hardened media
 *  store (createUpload = validation + quota + storage path). This is a
 *  RELATIONSHIP-gated entry point so a Business-OS customer with no website can
 *  still share files — same store, same bucket, NOT a second file system. The
 *  client then PUTs the bytes and calls POST …/deliverables with the media_id. */
export async function handleDeliverableUploadUrl(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const project = await loadProject(site.id, projectId);
  if (!project) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  // builder item 337: the studio door (lib/client_files.ts): Word, text, SVG, Illustrator/EPS,
  // HEIC, zips and short videos besides photos and PDFs; checked by their bytes when recorded
  const res = await createUpload(site.id, { mime: String(b?.mime || ''), bytes: Number(b?.bytes || 0), alt_text: clean(b?.alt_text, 200) || clean(b?.title, 200) || 'Deliverable file', width: b?.width, height: b?.height }, STUDIO_DOOR);
  if ('error' in res) return json(res, 422, cors);
  return json({ data: res }, 200, cors); // { media_id, upload_url, storage_path }
}

export async function handleDeliverablesCreate(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const project = await loadProject(site.id, projectId);
  if (!project) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const mediaId = UUID_RE.test(b.media_id || '') ? b.media_id : null;
  if (!mediaId) return json({ error: 'validation', message: 'A deliverable needs a file (media_id).' }, 422, cors);
  const media = rows(await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,alt_text,mime,storage_path&limit=1`))[0];
  if (!media) return json({ error: 'bad_media', message: 'That file isn’t in this workspace.' }, 422, cors);
  // builder item 337: a file not yet shared on any project is checked by its stored bytes
  // first. It is the studio's own file in Files, so a mismatch refuses the share and
  // keeps the file (never thrown away under the studio: it may be in use elsewhere).
  const shared = rows(await svc(`presence_deliverables?site_id=eq.${site.id}&media_id=eq.${mediaId}&deleted_at=is.null&select=id&limit=1`))[0];
  if (!shared) {
    const verdict = await verifyStoredUpload(String(media.storage_path || ''), String(media.mime || ''));
    if (!verdict.ok) return json({ error: 'upload_mismatch', message: verdict.message }, 422, cors);
  }
  const status = b.status === 'draft' ? 'draft' : 'shared';
  const clientVisible = b.client_visible === false ? false : true;
  const ins = await svc('presence_deliverables', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, project_id: projectId, media_id: mediaId,
      title: clean(b.title, 200) || clean(media.alt_text, 200) || 'Deliverable', note: clean(b.note, 2000),
      status, client_visible: clientVisible }) });
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That deliverable didn’t save — please try again.' }, 502, cors);
  const d = rows(ins)[0];
  await projectEvent(site.id, projectId, 'deliverable_added', principal, d.client_visible && status === 'shared', { deliverable_id: d.id, title: d.title });
  return json({ data: d }, 201, cors);
}

export async function handleDeliverable(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, did: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId) || !UUID_RE.test(did)) return json({ error: 'bad_request' }, 400, cors);
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const d = rows(await svc(`presence_deliverables?id=eq.${did}&project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=*&limit=1`))[0];
  if (!d) return json({ error: 'not_found' }, 404, cors);
  if (req.method === 'PATCH') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const patch: Record<string, unknown> = {};
    if (b.title !== undefined) patch.title = clean(b.title, 200);
    if (b.note !== undefined) patch.note = clean(b.note, 2000);
    if (b.client_visible !== undefined) patch.client_visible = !!b.client_visible;
    if (b.status !== undefined) { if (b.status !== 'draft' && b.status !== 'shared') return json({ error: 'bad_status' }, 422, cors); patch.status = b.status; }
    if (!Object.keys(patch).length) return json({ error: 'empty_update' }, 400, cors);
    const up = await svc(`presence_deliverables?id=eq.${did}&site_id=eq.${site.id}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    if (!up.ok || !rows(up)[0]) return json({ error: 'write_failed' }, 502, cors);
    // B2: a file shared after upload (draft→shared, still client-visible) → tell the client
    if (d.status !== 'shared' && rows(up)[0].status === 'shared' && rows(up)[0].client_visible === true) {
      await projectEvent(site.id, projectId, 'deliverable_added', principal, true, { deliverable_id: did, title: rows(up)[0].title });
    }
    return json({ data: rows(up)[0] }, 200, cors);
  }
  if (req.method === 'DELETE') { // soft-delete the OVERLAY only; the underlying media is untouched (delete-protection lives in lib/media.ts)
    const up = await svc(`presence_deliverables?id=eq.${did}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso() }) });
    return up.ok ? json({ data: { ok: true, message: 'Removed from the project. The file itself is kept.' } }, 200, cors) : json({ error: 'write_failed' }, 502, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

/** Signed download — studio always; the client only for a shared, client-visible deliverable. */
export async function handleDeliverableDownload(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, did: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId) || !UUID_RE.test(did)) return json({ error: 'bad_request' }, 400, cors);
  const studio = await isStudioSide(jwt, site, principal);
  const d = rows(await svc(`presence_deliverables?id=eq.${did}&project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,media_id,title,client_visible,status&limit=1`))[0];
  if (!d || (!studio && !(d.client_visible && d.status === 'shared'))) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  if (!studio) { // B6: a non-studio caller must also be able to see the PARENT project
    const proj = await loadProject(site.id, projectId);
    if (!proj || !proj.client_visible) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  }
  const media = rows(await svc(`presence_media?id=eq.${d.media_id}&site_id=eq.${site.id}&deleted_at=is.null&select=storage_path,mime,alt_text&limit=1`))[0];
  if (!media?.storage_path) return json({ error: 'not_found', message: 'That file is no longer available.' }, 404, cors);
  // builder item 337: under its title and the kind's own extension; a studio-only kind
  // always goes out as an attachment (signDownload)
  const url = await signDownload(media.storage_path, downloadName(clean(d.title, 80), media.mime));
  if (!url) return json({ error: 'unavailable', message: 'We couldn’t prepare that download — please try again.' }, 502, cors);
  return json({ data: { url, title: d.title } }, 200, cors);
}

// ═══ APPROVALS (one generic decision bound to the exact item + version) ═══

async function subjectVersion(siteId: string, projectId: string, subjectType: string, subjectId: string | null, title: string, summary: string): Promise<{ ok: true; hash: string; title?: string } | { ok: false }> {
  if (subjectType === 'custom') return { ok: true, hash: await approvalHash('custom', 'text', `${title}\n${summary}`) };
  if (!subjectId || !UUID_RE.test(subjectId)) return { ok: false };
  if (subjectType === 'deliverable') {
    // audit change 8: the file must belong to THIS project (not merely this
    // site) — an approval on a project must never bind a file from another one.
    // Its title rides back as the request's default title.
    const d = rows(await svc(`presence_deliverables?id=eq.${subjectId}&project_id=eq.${projectId}&site_id=eq.${siteId}&deleted_at=is.null&select=media_id,title,updated_at&limit=1`))[0];
    if (!d) return { ok: false };
    const media = rows(await svc(`presence_media?id=eq.${d.media_id}&site_id=eq.${siteId}&select=storage_path&limit=1`))[0];
    return { ok: true, hash: await approvalHash('deliverable', subjectId, `${d.media_id}:${media?.storage_path || ''}`), title: clean(d.title, 200) };
  }
  const table = subjectType === 'task' ? 'presence_tasks' : 'presence_projects';
  const row = rows(await svc(`${table}?id=eq.${subjectId}&site_id=eq.${siteId}&deleted_at=is.null&select=updated_at&limit=1`))[0];
  if (!row) return { ok: false };
  return { ok: true, hash: await approvalHash(subjectType, subjectId, String(row.updated_at || '')) };
}

export async function handleApprovalsCreate(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const project = await loadProject(site.id, projectId);
  if (!project) return json({ error: 'not_found' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (!isSubjectType(b.subject_type)) return json({ error: 'validation', message: 'Say what’s being approved (deliverable, task, project, custom, or website).' }, 422, cors);
  // audit change 8: an optional date for the answer (migration 0135). A bad
  // date is refused outright rather than silently dropped — the studio would
  // otherwise believe a reminder is coming. Checked first, so a website ask
  // with a bad date never captures a draft for nothing.
  if (b.due_date !== undefined && b.due_date !== null && String(b.due_date).trim() !== '' && !cleanDueDate(b.due_date)) return json({ error: 'validation', message: 'The due date needs to be a real date (YYYY-MM-DD).' }, 422, cors);
  const dueDate = cleanDueDate(b.due_date);
  const website = b.subject_type === 'website';
  let subjectId = UUID_RE.test(b.subject_id || '') ? b.subject_id : null;
  let ver: { ok: true; hash: string; title?: string } | { ok: false };
  if (website) {
    // builder list item 179: the client's website draft, captured as it stands
    // now; the approval binds that exact snapshot (routes/client_drafts.ts)
    const { captureWebsiteDraft, WEBSITE_DRAFT_TITLE } = await import('./client_drafts.ts');
    const w = await captureWebsiteDraft(site.id, projectId, principal);
    if (!w.ok) return json({ error: w.error, message: w.message }, w.status, cors);
    subjectId = w.snapshotId;
    ver = { ok: true, hash: w.hash, title: WEBSITE_DRAFT_TITLE };
  } else ver = await subjectVersion(site.id, projectId, b.subject_type, subjectId, clean(b.title, 200), clean(b.summary, 2000));
  if (!ver.ok) return json({ error: 'bad_subject', message: b.subject_type === 'deliverable' ? 'That file isn’t in this project.' : 'That item isn’t in this workspace.' }, 422, cors);
  // a deliverable approval defaults its title to the file's (the studio rarely has a better name for it)
  const title = clean(b.title, 200) || ver.title || '';
  if (!title) return json({ error: 'validation', message: 'An approval request needs a title.' }, 422, cors);
  const { by, kind } = actor(principal);
  const row: Record<string, unknown> = { site_id: site.id, project_id: projectId, subject_type: b.subject_type, subject_id: subjectId,
      title, summary: clean(b.summary, 2000), content_hash: ver.hash, status: 'pending',
      requested_by: by, requested_by_kind: kind, client_visible: b.client_visible === false ? false : true };
  if (dueDate) row.due_date = dueDate;
  let ins = await svc('presence_approvals', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
  // pre-0135 degrade: the column is not there yet → the request still lands, undated
  if (!ins.ok && dueDate && ins.status === 400 && /due_date/.test(ins.text || '')) {
    delete row.due_date;
    ins = await svc('presence_approvals', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
  }
  // pre-0179: the database refuses the 'website' kind until its migration runs
  if (!ins.ok && website && /subject_type/.test(ins.text || '')) return json({ error: 'not_ready', message: 'Sending the website draft for an OK isn’t switched on yet.' }, 503, cors);
  if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That request didn’t save — please try again.' }, 502, cors);
  const a = rows(ins)[0];
  // Builder item 675 (review Dec 13, L14 #9): the older asks are set aside only once the new one has saved,
  // so a save that fails leaves the old ask waiting for the client rather than nothing. Only the latest is
  // decidable: any prior PENDING approval for the same subject, and, as a website draft has a new snapshot
  // every time, the website ask before it on this project (one draft waits for the client at a time).
  // Review of PR 706: only asks older than this one, so two presses that interleave can't set each other aside
  const older = a.created_at ? `&created_at=lt.${encodeURIComponent(String(a.created_at))}` : '';
  if (subjectId) await svc(`presence_approvals?site_id=eq.${site.id}&subject_type=eq.${b.subject_type}&subject_id=eq.${subjectId}&status=eq.pending&id=neq.${a.id}${older}`, { method: 'PATCH', body: JSON.stringify({ status: 'superseded' }) }).catch(() => {});
  if (website) await svc(`presence_approvals?site_id=eq.${site.id}&project_id=eq.${projectId}&subject_type=eq.website&status=eq.pending&id=neq.${a.id}${older}`, { method: 'PATCH', body: JSON.stringify({ status: 'superseded' }) }).catch(() => {});
  await projectEvent(site.id, projectId, 'approval_requested', principal, a.client_visible, { approval_id: a.id, title });
  // An approval that waits on the CLIENT must reach their email — otherwise it
  // can sit unseen until they happen to open the portal. Best-effort, but waited for (builder item 810:
  // an email started and left could be cut off when the answer went), so the page can say whether it went.
  let emailed = false;
  if (a.client_visible) {
    const when = a.due_date ? `<p>They’d like your answer by <strong>${dueDateText(String(a.due_date))}</strong>.</p>` : '';
    emailed = await emailBridgedCustomer(site.id, projectId, `Needs your OK — ${title}`,
      `<p>Your studio has something ready for your review: <strong>${title.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string))}</strong>.</p>${when}<p>Nothing goes ahead without you — take a look when you have a minute.</p>`, { approval: a.id }).catch(() => false);
  }
  return json({ data: a, emailed }, 201, cors);
}

/** Decide an approval. The client reviews; the studio may also decide. Guarded by
 *  status=pending AND content_hash — a superseded/edited version cannot be decided. */
export async function handleApprovalDecide(req: Request, jwt: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (!isDecision(b.decision)) return json({ error: 'bad_decision', message: 'Choose approve, reject, or request changes.' }, 422, cors);
  const a = rows(await svc(`presence_approvals?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=*&limit=1`))[0];
  // B4: an internal (client_visible=false) approval is never a dead-end — a studio role may decide it.
  if (!a || (!a.client_visible && !(await isStudioSide(jwt, site, principal)))) return json({ error: 'not_found', message: 'That request isn’t here.' }, 404, cors);
  if (a.status === b.decision) return json({ data: { status: a.status }, already: true }, 200, cors); // idempotent
  if (!canDecideApproval(a.status)) return json({ error: 'already_decided', message: 'This request has already been decided or replaced.' }, 409, cors);
  const presented = clean(b.presented_hash, 64);
  if (presented && presented !== a.content_hash) return json({ error: 'version_mismatch', message: 'This item was updated — please reload the latest version before deciding.' }, 409, cors);
  const { by, kind } = actor(principal);
  const up = await svc(`presence_approvals?id=eq.${id}&site_id=eq.${site.id}&status=eq.pending&content_hash=eq.${a.content_hash}&select=project_id,status`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: b.decision, decided_by: by, decided_by_kind: kind, decided_at: nowIso(), decision_note: clean(b.note, 1000) }) });
  if (!up.ok || !rows(up)[0]) return json({ error: 'conflict', message: 'This request just changed — reload and try again.' }, 409, cors); // hash+status guard in WHERE
  await projectEvent(site.id, a.project_id, 'approval_decided', principal, true, { approval_id: id, decision: b.decision });
  await clearApprovalOverdue(site.id, a.project_id, id);   // audit change 8: the studio's overdue row ends with the decision
  return json({ data: { status: b.decision } }, 200, cors);
}

// ═══ ASK THE CLIENT: one door, one list (builder item 810) ═══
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
    const [ap, sv, rs] = await Promise.all([
      svc(`presence_approvals?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,subject_type,subject_id,title,status,due_date,requested_at,created_at,decided_at,decision_note,last_reminded_at&order=created_at.desc&limit=200`),
      svc(`presence_surveys?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,questions,status,created_at,asked_at,last_reminded_at&order=created_at.desc&limit=200`),
      svc(`presence_survey_responses?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&status=eq.submitted&select=survey_id,answers,status,submitted_at&order=submitted_at.asc&limit=1000`),
    ]);
    // a read that fails is said, never shown as "nothing asked yet"
    if (!ap.ok || !sv.ok || !rs.ok || !Array.isArray(ap.json) || !Array.isArray(sv.json) || !Array.isArray(rs.json)) return json({ error: 'read_failed', message: 'What you asked them couldn’t be read just now.' }, 502, cors);
    return json({ data: asksOf({ approvals: rows(ap), surveys: rows(sv), responses: rows(rs) }, today) }, 200, cors);
  }
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (!isAskKind(b?.kind)) return json({ error: 'validation', message: 'Ask for one of these: a question, a file to look at, an OK on something, the website draft or the questionnaire.' }, 422, cors);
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
    return relay(await handleApprovalsCreate(inner({ subject_type: 'project', subject_id: projectId, ...common }), jwt, site, principal, projectId, cors), common.title);
  }
  if (kind === 'file') {
    if (!UUID_RE.test(String(b.deliverable_id || ''))) return json({ error: 'validation', message: 'Pick the file they should look at.' }, 422, cors);
    return relay(await handleApprovalsCreate(inner({ subject_type: 'deliverable', subject_id: b.deliverable_id, ...common }), jwt, site, principal, projectId, cors), common.title || '');
  }
  // the website draft: captured as it stands now (routes/client_drafts.ts), page by page in their portal
  return relay(await handleApprovalsCreate(inner({ subject_type: 'website', ...common }), jwt, site, principal, projectId, cors), common.title || 'Your website draft');
}
