// ── Which of a customer's projects stands for them (sales items 375, 452) ────────────────────────
// One under way, then one on hold, then a finished one, and one put away (archived) last; the newest of
// those. It was whichever was made last, so a customer with work under way read "Archived". The
// Customers list and "Mark as", their record and its next step, and where an answer to them goes all
// ask here, so no two of them can name a different one. A project a link names is never changed for it.
import { mustRows, svc } from './db.ts';
import { UUID_RE } from './uuid.ts';

const RANK: Record<string, number> = { active: 0, on_hold: 1, complete: 2, archived: 3 };
const rank = (p: { status?: unknown }): number => RANK[String(p.status)] ?? 0;

/** Of these projects, newest first, the one that stands for the customer; null with none. Pure. */
export function leadProject<P extends { status?: unknown }>(newestFirst: P[]): P | null {
  return newestFirst.reduce<P | null>((best, p) => (!best || rank(p) < rank(best) ? p : best), null);
}

/** The same from a studio's links to one customer, newest first, among the projects still there.
 *  Null is "they have none"; a read that fails throws (ReadFailed). */
export async function readLeadProject(studioSiteId: string, links: Array<{ project_id?: unknown }>): Promise<{ id: string; status: string } | null> {
  const ids = [...new Set(links.map((l) => String(l.project_id || '')).filter((x) => UUID_RE.test(x)))];
  if (!ids.length) return null;
  const there = new Map(mustRows<{ id: string; status: string }>(await svc(`presence_projects?id=in.(${ids.join(',')})&site_id=eq.${studioSiteId}&deleted_at=is.null&select=id,status&limit=${ids.length}`), 'their projects').map((p) => [String(p.id), p]));
  return leadProject(ids.flatMap((x) => there.get(x) || []));
}
