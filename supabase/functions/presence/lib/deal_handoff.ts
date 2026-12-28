// ── A won deal's project on the studio's site, and the link that puts its customer on Customers ───────────────
// Asked for by Start building and by a new project from a deal. A file of its own since sales item 471: the 15-minute job
// loads lib/service_bridge.ts every time and never makes one (cold_start_size_505_test).
import { svc } from './db.ts';
import { ensureBridge, projectEventRow, reconcileChecklistFacts, seedProjectChecklist } from './service_bridge.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();

export interface DealForHandoff { id: string; title?: string | null; created_project_id?: string | null; converted_client_id?: string | null; converted_site_id?: string | null; }

/** Idempotently ensure a delivery PROJECT + BRIDGE exist for a converted deal.
 *  Creates the project on the AGENCY site (client_id = the customer), stamps
 *  deal.created_project_id (race-safe), links the bridge, and records a handoff
 *  event. Re-running returns the existing project (never a duplicate). `linked` is false while the customer isn't on
 *  Customers because their link couldn't be saved: call it again (sales item 471). */
export async function ensureProjectForDeal(opts: {
  agencySiteId: string; deal: DealForHandoff; clientId: string | null; customerSiteId: string | null; actor: string; actorKind: string; targetDate?: string | null; customerName?: string;   // the name they were saved under on this press (sales item 495)
}): Promise<{ ok: boolean; project: any | null; idempotent: boolean; conflict?: boolean; linked?: boolean }> {
  const { agencySiteId, deal, clientId, customerSiteId, actor, actorKind } = opts;
  // builder item 868: someone in Recently deleted comes back first, with the project they had. When that can't be done, nothing is made
  if (clientId && !(await (await import('./deleted_customer.ts')).bringBackDeleted(agencySiteId, clientId, customerSiteId).then(() => true, () => false))) return { ok: false, project: null, idempotent: false };

  // already handed off → return the existing project (+ ensure the bridge)
  if (deal.created_project_id) {
    const had = await svc(`presence_projects?id=eq.${deal.created_project_id}&site_id=eq.${agencySiteId}&deleted_at=is.null&select=*&limit=1`);
    if (!had.ok || !Array.isArray(had.json)) return { ok: false, project: null, idempotent: false };   // builder 954: one that couldn't be read isn't gone, so no second one is made
    let existing = rows(had)[0];
    // builder 954: the date asked for at Start building goes on a project that has none; one it has stays
    if (existing && opts.targetDate && !existing.target_date) existing = rows(await svc(`presence_projects?id=eq.${existing.id}&site_id=eq.${agencySiteId}&target_date=is.null&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ target_date: opts.targetDate }) }))[0] || existing;
    if (existing) return { ok: true, project: existing, idempotent: true, linked: (await ensureBridge(agencySiteId, existing.id, clientId, customerSiteId, deal.id)) !== 'failed' };
  }

  // sales item 476: the client reads this name, so it is theirs for the work, never the deal's own title
  const name = await (await import('./client_words.ts')).projectNameForDeal(agencySiteId, deal, clientId, opts.customerName);
  const id = crypto.randomUUID();   // ours, so one whose answer got lost is found again and not made twice (sales item 471)
  const ins = await svc('presence_projects', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ id, site_id: agencySiteId, client_id: clientId, deal_id: deal.id, name, description: '', status: 'active', client_visible: true, ...(opts.targetDate ? { target_date: opts.targetDate } : {}) }) }).catch(() => null);
  const project = ins?.ok ? rows(ins)[0] : rows(await svc(`presence_projects?id=eq.${id}&site_id=eq.${agencySiteId}&select=*&limit=1`).catch(() => ({ json: [] })))[0];
  if (!project) return { ok: false, project: null, idempotent: false };

  // claim the handoff atomically (UNIQUE created_project_id backs this)
  const claim = await svc(`presence_deals?id=eq.${deal.id}&site_id=eq.${agencySiteId}&created_project_id=${deal.created_project_id ? `eq.${deal.created_project_id}` : 'is.null'}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ created_project_id: project.id }) }).catch(() => null);
  const mine = claim?.ok ? !!rows(claim)[0] : rows(await svc(`presence_deals?id=eq.${deal.id}&site_id=eq.${agencySiteId}&created_project_id=eq.${project.id}&select=id&limit=1`).catch(() => ({ json: [] }))).length > 0;   // saved, and only the answer was lost
  if (!mine) { // lost the race → drop our orphan (nameless, so Recently deleted doesn't offer it: builder 954), return the winner
    await svc(`presence_projects?id=eq.${project.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso(), name: '' }) }).catch(() => {});
    const fresh = rows(await svc(`presence_deals?id=eq.${deal.id}&site_id=eq.${agencySiteId}&select=created_project_id&limit=1`).catch(() => ({ json: [] })))[0];
    const won = fresh?.created_project_id ? rows(await svc(`presence_projects?id=eq.${fresh.created_project_id}&site_id=eq.${agencySiteId}&deleted_at=is.null&select=*&limit=1`).catch(() => ({ json: [] })))[0] : null;
    if (won) return { ok: true, project: won, idempotent: true, linked: (await ensureBridge(agencySiteId, won.id, clientId, customerSiteId, deal.id)) !== 'failed' };
    return { ok: false, project: null, idempotent: false, conflict: true };
  }

  const linked = (await ensureBridge(agencySiteId, project.id, clientId, customerSiteId, deal.id)) !== 'failed';
  // A handed-off project is NOT an empty shell. Before this, a converted deal
  // produced a project with zero tasks, so the record page read "PROGRESS 0% ·
  // 0/0 tasks" forever — progress is COMPUTED from tasks (progressOf), so with
  // none there was no number to move. It starts as the studio's ten-step
  // delivery checklist instead; two of those steps then tick themselves off the
  // facts the system already owns (signing, the deposit). Best-effort and
  // self-guarding — the handoff is complete with or without it.
  if (!(await seedProjectChecklist(agencySiteId, project.id))) await seedProjectChecklist(agencySiteId, project.id);   // once more: it never adds to steps already there
  // …and the two self-ticking steps are ALREADY TRUE by the time a project
  // exists: the normal order is sign → pay the deposit → convert, so a freshly
  // seeded checklist that started every step at 'todo' would be lying about two
  // facts nobody would ever go back and tick. Reconcile them from the evidence.
  await reconcileChecklistFacts(agencySiteId, deal.id, project.id);
  await projectEventRow(agencySiteId, project.id, 'project_created', actor, actorKind, true, { name: project.name, from_deal: deal.id });
  return { ok: true, project, idempotent: false, linked };
}
