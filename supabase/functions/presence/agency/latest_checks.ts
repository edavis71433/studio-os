// ── Each website's latest check, however busy the others are (builder item 957) ──
// Home reads the newest 500 checks of all its clients' websites in one go and takes the first it meets for
// each. A site checked less often can lie behind those 500. This asks again, only for the sites still without
// one, until a read comes back short: the ones left then were never checked.
// Loaded only when that first read came back full (agency/routes.ts gather).
import { mustRows, svc } from '../lib/db.ts';

export const CHECKS_PER_READ = 500;

/** Adds the latest finished check of each site still missing from `latest` (by site). A read that fails stops
 *  the page, never leaves a site looking as if it had nothing wrong. */
export async function reachQuietSites(ids: string[], latest: Record<string, string>): Promise<void> {
  for (let left = ids.filter((id) => !latest[id]); left.length; left = left.filter((id) => !latest[id])) {
    const rows = mustRows<{ id: string; site_id: string }>(
      await svc(`presence_evidence_runs?site_id=in.(${left.join(',')})&finished_at=not.is.null&error_text=is.null&select=id,site_id,started_at&order=started_at.desc&limit=${CHECKS_PER_READ}`), 'each website’s latest check');
    for (const r of rows) latest[r.site_id] ??= r.id;
    if (rows.length < CHECKS_PER_READ) return;
  }
}
