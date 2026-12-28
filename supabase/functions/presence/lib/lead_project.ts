// ── Which of a customer's projects stands for them (sales items 375, 452) ────────────────────────
// One under way, then one on hold, then a finished one, and one put away (archived) last; the newest of
// those. It was whichever was made last, so a customer with work under way read "Archived". The
// Customers list and "Mark as", their record and its next step, and where an answer to them goes all
// ask here, so no two of them can name a different one. A project a link names is never changed for it. An email of
// theirs lands on it as well, and what happens to their website goes to the project that is about it (sales item 532).
import { mustRows, svc } from './db.ts';
import { UUID_RE } from './uuid.ts';

const RANK: Record<string, number> = { active: 0, on_hold: 1, complete: 2, archived: 3 };
const rank = (p: { status?: unknown }): number => RANK[String(p.status)] ?? 0;

/** Of these projects, newest first, the one that stands for the customer; null with none. Pure. */
export function leadProject<P extends { status?: unknown }>(newestFirst: P[]): P | null {
  return newestFirst.reduce<P | null>((best, p) => (!best || rank(p) < rank(best) ? p : best), null);
}

/** A studio's projects behind these links, in their order, among those still there. A read that fails throws (ReadFailed). */
async function projectsOf(studioSiteId: string, links: Array<{ project_id?: unknown }>): Promise<Array<{ id: string; status: string }>> {
  const ids = [...new Set(links.map((l) => String(l.project_id || '')).filter((x) => UUID_RE.test(x)))];
  if (!ids.length) return [];
  const there = new Map(mustRows<{ id: string; status: string }>(await svc(`presence_projects?id=in.(${ids.join(',')})&site_id=eq.${studioSiteId}&deleted_at=is.null&select=id,status&limit=${ids.length}`), 'their projects').map((p) => [String(p.id), p]));
  return ids.flatMap((x) => there.get(x) || []);
}
/** The same from a studio's links to one customer, newest first, among the projects still there.
 *  Null is "they have none"; a read that fails throws (ReadFailed). */
export async function readLeadProject(studioSiteId: string, links: Array<{ project_id?: unknown }>): Promise<{ id: string; status: string } | null> {
  return leadProject(await projectsOf(studioSiteId, links));
}

/** Sales item 532: the project a customer's website is about when something happened to it (it went live, it got its domain):
 *  the one under way or on hold with that step on its list, else the one that stands for them. It was the newest, so a logo
 *  asked for after a website took the website's news. Null when no project of theirs is linked. */
export async function projectOfSite(customerSiteId: string, step: string): Promise<{ project_id: string; agency_site_id: string; customer_client_id: string } | null> {
  const links = mustRows<{ project_id: string; agency_site_id: string; customer_client_id: string }>(await svc(`presence_service_links?customer_site_id=eq.${customerSiteId}&status=eq.active&select=project_id,agency_site_id,customer_client_id&order=created_at.desc&limit=50`), 'their link');
  const newest = links[0], studio = String(newest?.agency_site_id || ''), mine = links.filter((l) => String(l.agency_site_id) === studio);
  if (!newest?.project_id || !studio) return null;
  if (mine.length < 2) return newest;
  const all = await projectsOf(studio, mine), open = all.filter((p) => rank(p) < 2), { checklistSource } = await import('./project_checklist.ts');
  const has = new Set(!open.length ? [] : mustRows<{ project_id: string }>(await svc(`presence_tasks?project_id=in.(${open.map((p) => p.id).join(',')})&site_id=eq.${studio}&source=eq.${encodeURIComponent(checklistSource(step))}&deleted_at=is.null&select=project_id&limit=100`), 'their steps').map((t) => String(t.project_id)));
  const it = leadProject(open.filter((p) => has.has(String(p.id)))) || leadProject(all);
  return mine.find((l) => String(l.project_id) === String(it?.id)) || newest;
}
