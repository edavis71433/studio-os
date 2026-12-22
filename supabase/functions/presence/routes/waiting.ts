// ── The projects on Home's "Waiting on them" (builder item 594) ───────────────
// Home listed the proposals, agreements and invoices out with a customer, and left out a project whose file waited for
// their OK, while Projects said "1 waiting on them". GET /sales/waiting gives Home those projects by the rule the board
// goes by (lib/service_delivery.ts projectWaits), so the two never differ. The studio's own rows only, behind the same
// gate as its deals and to-dos (index.ts). A read that fails is said (502), never an empty list. Loaded on first use.
import { json } from '../../_shared/http.ts';
import { ReadFailed, readAll, svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { projectWaits, type BoardApproval, type BoardTask, type ProjectWaits } from '../lib/service_delivery.ts';
import { loadCustomerNames } from '../lib/customer_names.ts';

export const WAITING_MAX = 100;
export type WaitingProject = { id: string; name: string; customer: string } & ProjectWaits;
type Row = { id: string; project_id: string; name?: string | null; client_id?: string | null; status?: string | null };

/** The studio's running projects that wait on their client, the longest wait first. Throws ReadFailed. */
export async function readWaitingProjects(siteId: string): Promise<{ projects: WaitingProject[]; cut: boolean }> {
  const mine = `site_id=eq.${siteId}&deleted_at=is.null`;
  const [projects, tasks, approvals] = await Promise.all([
    // builder 954: one hidden from its client waits on nobody, here and on the board (handleProjectsProgress)
    readAll<Row>(`presence_projects?${mine}&status=eq.active&client_visible=is.true&select=id,name,client_id,status`, { order: 'created_at.asc', what: 'projects' }),
    readAll<Row & BoardTask>(`presence_tasks?${mine}&status=neq.done&project_id=not.is.null&select=id,project_id,status,title,client_action_required,sort_order,created_at`, { order: 'created_at.asc', what: 'project steps' }),
    readAll<Row & BoardApproval>(`presence_approvals?${mine}&status=eq.pending&project_id=not.is.null&select=id,project_id,status,title,created_at`, { order: 'created_at.asc', what: 'approvals' }),
  ]);
  const by = <T extends { project_id: string }>(list: T[]) => { const m = new Map<string, T[]>(); for (const x of list) m.set(x.project_id, [...(m.get(x.project_id) || []), x]); return m; };
  const steps = by(tasks.rows), asks = by(approvals.rows);
  const found = projects.rows.flatMap((p) => { const w = projectWaits(p.status, { tasks: steps.get(p.id) || [], approvals: asks.get(p.id) || [] }); return w ? [{ p, w }] : []; })
    .sort((a, b) => String(a.w.since || '').localeCompare(String(b.w.since || '')));
  // the customer's one name, the business first (sales item 285); one that can't be read leaves the project's own name to lead
  const ids = [...new Set(found.map((x) => String(x.p.client_id || '')).filter(Boolean))];
  const read = (path: string) => svc(path).then((r) => (r.ok && Array.isArray(r.json) ? r.json as any[] : [])).catch(() => [] as any[]);
  const [links, people] = ids.length ? await Promise.all([
    read(`presence_service_links?agency_site_id=eq.${siteId}&customer_client_id=in.(${ids.join(',')})&status=eq.active&select=customer_client_id,customer_site_id`),
    read(`clients?id=in.(${ids.join(',')})&select=id,name,email`),
  ]) : [[], []];
  const siteOf = new Map(links.filter((l) => l.customer_site_id).map((l) => [String(l.customer_client_id), String(l.customer_site_id)]));
  const person = new Map(people.map((c) => [String(c.id), String(c.name || c.email || '')]));
  const names = ids.length ? await loadCustomerNames(siteId, ids.map((clientId) => ({ clientId, clientName: person.get(clientId), customerSiteId: siteOf.get(clientId) || null })), read) : {};
  const nameOf = (cid: string) => { const n = names[cid]?.name || ''; return n && n !== 'Customer' ? n : person.get(cid) || ''; };
  return {
    projects: found.map(({ p, w }) => ({ id: p.id, name: String(p.name || '').trim(), customer: p.client_id ? nameOf(String(p.client_id)) : '', ...w })),
    cut: projects.cut || tasks.cut || approvals.cut,
  };
}

export async function handleSalesWaiting(site: SiteRow, cors: Record<string, string>): Promise<Response> {
  try {
    const { projects, cut } = await readWaitingProjects(site.id);
    return json({ data: { projects: projects.slice(0, WAITING_MAX), total: projects.length, cut } }, 200, cors);
  } catch (e) {
    if (!(e instanceof ReadFailed)) throw e;
    return json({ error: 'read_failed', message: 'The projects couldn’t be read just now.' }, 502, cors);
  }
}
