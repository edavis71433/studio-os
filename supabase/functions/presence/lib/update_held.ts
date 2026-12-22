// ── When "“Spring hours” didn’t go out" has nothing left to do (builder item 905) ──
// An update goes back to the drafts when there is no mailing address for its foot, or when the time it was
// set for passed long ago, and its owner is told (lib/broadcast.ts). That line is done once the update was
// sent, set to go again, canceled or deleted; and, when an address was all it waited for, once there is one,
// wherever it comes from: its own in Settings, Business details, the studio that looks after it, or the
// platform's. Both places that list the lines ask here: the bell and the Inbox (routes/workspace.ts), and
// Home's news of the clients' sites (agency/routes.ts). Anything that can't be read keeps its line.
import { svc } from './db.ts';
import { clearNotice, heldUpdateOf } from './notice.ts';
import { mailingAddressOf } from './mailing_address.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The lines among these rows that are done, already put away for good (`clientOf` gives the client a
 *  site's notices are kept under). With no update held it reads nothing. */
export async function settledUpdates<T extends { site_id?: unknown; kind?: unknown; period?: unknown }>(rows: T[], clientOf: (siteId: string) => unknown, ofSite?: string): Promise<Set<T>> {
  const settled = new Set<T>();
  const held = rows.flatMap((n) => {
    const u = n?.kind === 'update_held' ? heldUpdateOf(n.period) : null, site = String(ofSite || n?.site_id || '').toLowerCase();
    return u && UUID.test(site) ? [{ n, ...u, site }] : [];
  }).slice(0, 100);
  if (!held.length) return settled;
  const each = (k: 'site' | 'id') => [...new Set(held.map((h) => h[k]))].join(',');
  const r = await svc(`presence_broadcasts?site_id=in.(${each('site')})&id=in.(${each('id')})&select=id,site_id,status&limit=${held.length}`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return settled;
  const drafts = new Set((r.json as Array<{ id: string; site_id: string; status: string }>).filter((b) => b.status === 'draft').map((b) => `${b.site_id}|${b.id}`.toLowerCase()));
  // one ask a site, and only for a site with a draft that waits for one
  const asked = new Map<string, Promise<boolean>>();
  const hasAddress = (site: string) => {
    if (!asked.has(site)) asked.set(site, mailingAddressOf(site, { askAgain: true }).then((m) => !!m?.line, () => false));
    return asked.get(site)!;
  };
  for (const h of held) if (!drafts.has(`${h.site}|${h.id}`) || (!h.late && await hasAddress(h.site))) settled.add(h.n);
  await Promise.all([...settled].map((n) => { const client = clientOf(String(ofSite || n.site_id)); return client ? clearNotice(String(client), 'update_held', String(n.period)) : null; }));
  return settled;
}
