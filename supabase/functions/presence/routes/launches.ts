// ── Phase T · Launches (FD-T7) — routes ──────────────────────────────────────
// The named-release workflow: create/recapture (draft) → decide (review/approve)
// → schedule OR promote (atomic) → rollback. Every mutating step reuses an
// EXISTING system: serializeDraft (capture), runPipeline (publish/restore),
// presence_scheduled_publishes + the cron (schedule), the site-role `approve`
// capability + writeChangeEvent (approval + audit). No new pipeline/scheduler.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { runPipeline } from './publish.ts';
import { resolveSiteRoleCached } from '../lib/workspace.ts';
import { siteCan } from '../lib/site_roles.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { PUBLISH_BLOCKED_STATES, publishRefusal } from '../lib/lifecycle.ts';
import { captureDraftSnapshot, loadStagedSnapshot } from '../lib/staging.ts';
import { cleanLaunchName, isValidSchedule, canApprove, canSchedule, canPromote, canRollback, canCancel, canReject, canRecapture, statusAfterRecapture, launchStatusLabel, type LaunchStatus } from '../lib/launches.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { notifyOwnerOfReviewerDecision } from '../lib/notice.ts';

// The one capture/load path, shared with the Preview Environment (lib/staging.ts).
const captureDraft = captureDraftSnapshot;
const loadStaged = loadStagedSnapshot;

async function getLaunch(site: SiteRow, id: string): Promise<any | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const r = await svc(`presence_launches?id=eq.${id}&site_id=eq.${site.id}&limit=1`);
  return (r.ok && r.json?.[0]) || null;
}
const shape = (l: any, scheduledFor: string | null = null) => ({ id: l.id, name: l.name, status: l.status, status_label: launchStatusLabel(l.status as LaunchStatus), scheduled_for: scheduledFor, created_at: l.created_at, updated_at: l.updated_at, approved_at: l.approved_at ?? null });

// ── when a launch goes out (builder item 556) ────────────────────────────────
// A launch keeps no time of its own: presence_launches (0070) points at its
// presence_scheduled_publishes row, which holds scheduled_for. The list asked
// presence_launches for scheduled_for, so the database refused the whole read and
// Launches always looked empty; scheduling wrote it, so a launch never showed as
// scheduled. These read the time where it is kept, once for a whole list.
type ScheduledRow = { id: string; status: string; scheduled_for: string };
async function scheduledFor(site: SiteRow, launches: any[]): Promise<Map<string, ScheduledRow>> {
  const ids = [...new Set(launches.map((l) => String(l?.scheduled_publish_id || '')).filter((x) => /^[0-9a-f-]{36}$/.test(x)))];
  if (!ids.length) return new Map();
  const r = await svc(`presence_scheduled_publishes?id=in.(${ids.join(',')})&site_id=eq.${site.id}&select=id,status,scheduled_for`);
  return new Map((Array.isArray(r.json) ? r.json : []).map((x: ScheduledRow) => [String(x.id), x]));
}
/** One launch as the pages read it, with the time it was scheduled for when it has one. */
async function answer(site: SiteRow, l: any) {
  const when = (await scheduledFor(site, [l])).get(String(l?.scheduled_publish_id || ''));
  return shape(l, when?.scheduled_for ?? null);
}

/** Builder item 675, with the review of PR 706: take back a scheduled launch's time. 'taken' when nothing will go out
 *  (its pending publish is now canceled, or it was canceled, set aside or failed already); 'running' while the
 *  scheduler is sending it; 'went_live' once it has gone out; 'unread' when it couldn't be told. */
type TakeBack = 'taken' | 'running' | 'went_live' | 'unread';
async function takeBackSchedule(site: SiteRow, l: { scheduled_publish_id?: string | null }): Promise<TakeBack> {
  if (!l.scheduled_publish_id) return 'taken';
  const r = await svc(`presence_scheduled_publishes?id=eq.${l.scheduled_publish_id}&site_id=eq.${site.id}&status=eq.pending&fired_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'canceled' }) });
  if (r.ok && Array.isArray(r.json) && r.json[0]) return 'taken';
  const now = await svc(`presence_scheduled_publishes?id=eq.${l.scheduled_publish_id}&site_id=eq.${site.id}&select=status,fired_at&limit=1`);
  if (!now.ok || !Array.isArray(now.json)) return 'unread';
  const st = String(now.json[0]?.status || '');
  if (!now.json[0] || st === 'canceled' || st === 'failed') return 'taken';
  if (st === 'done') return 'went_live';
  return 'running';
}
/** What Cancel and Ask for changes answer when the time couldn't be taken back. A launch that went out is marked
 *  launched here, so Roll back works on it (review of PR 706). Null when the time was taken back. */
async function cantTakeBack(t: TakeBack, l: { id: string }, cors: Record<string, string>): Promise<Response | null> {
  if (t === 'taken') return null;
  if (t === 'went_live') {
    await patchLaunch(l.id, { status: 'published' }, 'scheduled');
    return json({ error: 'went_live', message: 'This launch has gone live already. Roll it back instead.' }, 409, cors);
  }
  if (t === 'running') return json({ error: 'already_going', message: 'This launch is going live now, so it can’t be stopped. Roll it back once it’s live.' }, 409, cors);
  return json({ error: 'read_failed', message: 'We couldn’t check this launch’s time just now. Nothing changed. Try again.' }, 502, cors);
}
/** Review of PR 706: a status write that lost a race (someone else changed the launch since it was read). */
const changedMeanwhile = (cors: Record<string, string>) => json({ error: 'changed', message: 'This launch changed just now. Nothing was done. Look at it again and choose once more.' }, 409, cors);

// review of PR 706: `from` makes the write conditional on the status it read, so two decisions can't both land
async function patchLaunch(id: string, patch: Record<string, unknown>, from?: string) {
  return svc(`presence_launches?id=eq.${id}${from ? `&status=eq.${from}` : ''}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) });
}
const wrote = (r: { ok: boolean; json?: unknown }) => r.ok && Array.isArray(r.json) && r.json.length > 0;

// ── list (with lazy reconcile of scheduled → published) ──────────────────────
export async function handleLaunchList(site: SiteRow, cors: Record<string, string>) {
  const r = await svc(`presence_launches?site_id=eq.${site.id}&select=id,name,status,scheduled_publish_id,created_at,updated_at,approved_at&order=created_at.desc&limit=50`);
  // a refused read says so, rather than showing no launches (item 556)
  if (!r.ok || !Array.isArray(r.json)) return json({ error: 'read_failed', message: 'We couldn’t load your launches just now. Try again in a moment.' }, 502, cors);
  const rows: any[] = r.json;
  const times = await scheduledFor(site, rows);
  // reconcile: a 'scheduled' launch whose scheduled_publishes row is done → published
  for (const l of rows) {
    if (l.status !== 'scheduled') continue;
    const st = times.get(String(l.scheduled_publish_id || ''))?.status;
    if (st === 'done') { await patchLaunch(l.id, { status: 'published' }); l.status = 'published'; }
    else if (st === 'failed') { await patchLaunch(l.id, { status: 'approved' }); l.status = 'approved'; }
  }
  return json({ data: rows.map((l) => shape(l, times.get(String(l.scheduled_publish_id || ''))?.scheduled_for ?? null)) }, 200, cors);
}

export async function handleLaunchGet(site: SiteRow, id: string, cors: Record<string, string>) {
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  return json({ data: await answer(site, l) }, 200, cors);
}

// ── create: stage the current draft as a named launch ───────────────────────
export async function handleLaunchCreate(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: 'This site can’t stage a launch right now.' }, 409, cors);
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const name = cleanLaunchName(body?.name);
  const cap = await captureDraft(site, principal);
  if ('error' in cap) return json({ error: cap.error, message: cap.message }, cap.status, cors);
  const ins = await svc('presence_launches', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, name, status: 'draft', snapshot_id: cap.snapshotId, created_by: principal.userId }),
  });
  if (!ins.ok || !ins.json?.[0]?.id) return json({ error: 'create_failed', message: 'We couldn’t create this launch.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: ins.json[0].id, action: 'create', summary: `Staged a launch “${name}”`, principal, provenance: 'human' });
  return json({ data: { ...shape(ins.json[0]), blockers: cap.blockers, warnings: cap.warnings } }, 201, cors);
}

// ── recapture: refresh the staged snapshot from the current draft ────────────
export async function handleLaunchRecapture(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  if (!canRecapture(l.status)) return json({ error: 'bad_state', message: 'This launch can’t be updated from the current draft.' }, 409, cors);
  const cap = await captureDraft(site, principal);
  if ('error' in cap) return json({ error: cap.error, message: cap.message }, cap.status, cors);
  const re = await patchLaunch(l.id, { snapshot_id: cap.snapshotId, status: statusAfterRecapture(l.status), approved_by: null, approved_at: null }, l.status);
  if (re.ok && !wrote(re)) return changedMeanwhile(cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'update', summary: `Refreshed launch “${l.name}” from the current draft`, principal, provenance: 'human' });
  const g = await getLaunch(site, id);
  return json({ data: { ...shape(g), blockers: cap.blockers, warnings: cap.warnings } }, 200, cors);
}

// ── decide: review / approve (the site-role `approve` capability) ────────────
export async function handleLaunchDecide(req: Request, jwt: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  if (principal.kind !== 'staff' && !siteCan(role, 'approve')) return json({ error: 'forbidden', message: 'Only someone with approval rights can sign off a launch.' }, 403, cors);
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const decision = String(body?.decision || '').toLowerCase();
  if (decision === 'approve') {
    if (!canApprove(l.status)) return json({ error: 'bad_state', message: 'This launch isn’t awaiting approval.' }, 409, cors);
    const yes = await patchLaunch(l.id, { status: 'approved', approved_by: principal.userId || 'owner', approved_at: new Date().toISOString() }, l.status);
    if (!yes.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
    if (!wrote(yes)) return changedMeanwhile(cors);
    await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'approve', summary: `Approved launch “${l.name}”`, principal, provenance: 'human' });
  } else if (decision === 'reject') {
    // builder item 675: a launch that went live can't be sent back (Roll back is the way), and a scheduled
    // one has its time taken back first. If the time can't be taken back it is already going out, so the
    // launch stays as it is and the answer says so.
    if (!canReject(l.status)) return json({ error: 'bad_state', message: 'This launch has gone live already. Roll it back instead.' }, 409, cors);
    if (l.status === 'scheduled') { const stop = await cantTakeBack(await takeBackSchedule(site, l), l, cors); if (stop) return stop; }
    const back = await patchLaunch(l.id, { status: 'draft', approved_by: null, approved_at: null, ...(l.status === 'scheduled' ? { scheduled_publish_id: null } : {}) }, l.status);
    if (!back.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
    if (!wrote(back)) return changedMeanwhile(cors);
    await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'reject', summary: `Asked for changes on launch “${l.name}”`, principal, provenance: 'human' });
  } else {
    return json({ error: 'bad_request', message: 'Decision must be approve or reject.' }, 400, cors);
  }
  await notifyOwnerOfReviewerDecision(site, principal, `${decision === 'approve' ? 'Approved' : 'Asked for changes on'} launch: ${l.name}`, `launch:${id}:${decision}`);
  return json({ data: await answer(site, await getLaunch(site, id)) }, 200, cors);
}

// ── schedule: reuse presence_scheduled_publishes + the existing cron ─────────
export async function handleLaunchSchedule(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  if (!canSchedule(l.status)) return json({ error: 'bad_state', message: 'A launch must be approved before it can be scheduled.' }, 409, cors);
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const when = String(body?.scheduled_for || '');
  if (!isValidSchedule(when, new Date().toISOString())) return json({ error: 'bad_time', message: 'Choose a time in the future for the launch.' }, 422, cors);
  const sp = await svc('presence_scheduled_publishes', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    // item 239: who scheduled it, so the publish the scheduler fires is recorded as theirs
    body: JSON.stringify({ site_id: site.id, snapshot_id: l.snapshot_id, kind: 'publish', summary: `Launched “${l.name}”`, scheduled_for: when, status: 'pending', created_by: principal.userId || 'owner' }),
  });
  if (!sp.ok || !sp.json?.[0]?.id) return json({ error: 'schedule_failed', message: 'We couldn’t schedule this launch.' }, 502, cors);
  // the time lives on the scheduled publish; the launch points at it (item 556)
  const linked = await patchLaunch(l.id, { status: 'scheduled', scheduled_publish_id: sp.json[0].id }, 'approved');   // review of PR 706: only if still approved
  if (!linked.ok || !linked.json?.[0]) {
    // the launch couldn't be marked: take the publish back, so nothing goes out that Launches doesn't show
    await svc(`presence_scheduled_publishes?id=eq.${sp.json[0].id}&site_id=eq.${site.id}&status=eq.pending`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'canceled' }) });
    return json({ error: 'schedule_failed', message: 'We couldn’t schedule this launch.' }, 502, cors);
  }
  await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'schedule', summary: `Scheduled launch “${l.name}”`, principal, provenance: 'human' });
  return json({ data: shape(linked.json[0], when) }, 200, cors);
}

// ── promote: atomic publish of the staged snapshot (runPipeline) ────────────
export async function handleLaunchPromote(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const refused = publishRefusal(site.status, principal.kind);   // item 196: it goes live, so Publish's rules
  if (refused) return json(refused, 409, cors);
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  if (!canPromote(l.status)) return json({ error: 'bad_state', message: 'A launch must be approved before it goes live.' }, 409, cors);
  if (!l.snapshot_id) return json({ error: 'no_snapshot', message: 'This launch has nothing staged.' }, 409, cors);
  const loaded = await loadStaged(l.snapshot_id);
  if (!loaded) return json({ error: 'not_restorable', message: 'The staged version is no longer available.' }, 410, cors);
  // remember the current live snapshot for one-tap rollback
  const live = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
  const prevSnap = live.json?.[0]?.snapshot_id ?? null;
  const res = await runPipeline(site, principal, 'publish', { snapshot: loaded.snapshot, snapshotId: l.snapshot_id, mediaManifest: loaded.mediaManifest }, `Launched “${l.name}”`, cors);
  if (res.status === 200) {
    const latest = await svc(`presence_publishes?site_id=eq.${site.id}&select=id&order=created_at.desc&limit=1`);
    await patchLaunch(l.id, { status: 'published', prev_snapshot_id: prevSnap, published_publish_id: latest.json?.[0]?.id ?? null });
    await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'publish', summary: `Launched “${l.name}”`, principal, provenance: 'human' });
  }
  return res;
}

// ── rollback: restore the pre-promote live snapshot (runPipeline restore) ────
export async function handleLaunchRollback(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const refused = publishRefusal(site.status, principal.kind);   // item 196: it goes live, so Publish's rules
  if (refused) return json(refused, 409, cors);
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  if (!canRollback(l.status)) return json({ error: 'bad_state', message: 'Only a launched release can be rolled back.' }, 409, cors);
  if (!l.prev_snapshot_id) return json({ error: 'no_previous', message: 'There’s no earlier version to roll back to.' }, 409, cors);
  const loaded = await loadStaged(l.prev_snapshot_id);
  if (!loaded) return json({ error: 'not_restorable', message: 'The earlier version is no longer available.' }, 410, cors);
  const res = await runPipeline(site, principal, 'restore', { snapshot: loaded.snapshot, snapshotId: l.prev_snapshot_id, mediaManifest: loaded.mediaManifest }, `Rolled back launch “${l.name}”`, cors);
  if (res.status === 200) {
    await patchLaunch(l.id, { status: 'rolled_back' });
    await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'restore', summary: `Rolled back launch “${l.name}”`, principal, provenance: 'human' });
  }
  return res;
}

// ── cancel: drop a draft/approved/scheduled launch (also cancels its schedule) ─
export async function handleLaunchCancel(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const l = await getLaunch(site, id);
  if (!l) return json({ error: 'not_found', message: 'That launch isn’t here.' }, 404, cors);
  if (!canCancel(l.status)) return json({ error: 'bad_state', message: 'This launch can’t be canceled now.' }, 409, cors);
  // builder item 675: the time is taken back first, and a time that can't be (it is going out now, or the
  // write failed) leaves the launch as it is rather than marking it canceled while it still goes live
  if (l.status === 'scheduled') { const stop = await cantTakeBack(await takeBackSchedule(site, l), l, cors); if (stop) return stop; }
  const done = await patchLaunch(l.id, { status: 'canceled' }, l.status);
  if (!done.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  if (!wrote(done)) return changedMeanwhile(cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: l.id, action: 'update', summary: `Canceled launch “${l.name}”`, principal, provenance: 'human' });
  return json({ data: await answer(site, await getLaunch(site, id)) }, 200, cors);
}
