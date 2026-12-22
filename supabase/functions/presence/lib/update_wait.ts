// ── A website that is off emails nobody (builder item 925) ────────────────────────────────
// An update set for next week still went to a client's customers after their website had gone to the Trash:
// nothing asked about the site. Now it is asked twice. The moment a site goes off (the Trash, paused, archived,
// its plan paused or ended) its waiting updates go back to the drafts and its owner is told, on the same line
// as an update that ran late; and every update asks again just before it goes, so one door that forgets can't
// send mail nobody can take back. A site handed to a new owner has its waiting updates put in the drafts too.
import { svc } from './db.ts';
import type { BroadcastRow } from './broadcast.ts';

/** Why a site's updates don't go: the website itself is off, its plan isn't active, or it has a new owner. */
export type OffWhy = 'site' | 'plan' | 'owner';
export const SITE_OFF_WORDS = 'This website or its plan is off just now, so nothing goes to its customers. Your update is safe here: send it once the website is back on.';
export const SITE_OFF_UNREAD = 'We couldn’t check that the website is on just now, so nothing was sent. Try again in a moment.';

/** Pure: is a plan one that lets its owner send? The same rule as signing in to work (middleware/entitlement.ts), but a
 *  site with no plan on file (a studio's own) isn't one whose plan ended. */
export const planOff = (status: unknown): boolean => ['paused', 'lapsed', 'deleted'].includes(String(status || ''));

const rowsOf = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);
const read = (path: string) => svc(path).then(rowsOf, () => null);

/** Is this site off? '' when it may email its customers; null when that couldn't be read (wait, never send). */
export async function siteOff(siteId: string): Promise<'' | OffWhy | null> {
  const [sites, trash] = await Promise.all([
    read(`presence_sites?id=eq.${siteId}&select=status,client_id&limit=1`),
    read(`presence_agency_clients?site_id=eq.${siteId}&status=eq.trashed&select=site_id&limit=1`),
  ]);
  if (!sites || !trash) return null;
  if (!sites[0] || trash[0] || ['paused', 'archived', 'deleting'].includes(String(sites[0].status))) return 'site';
  if (!sites[0].client_id) return '';
  const plan = await read(`presence_entitlements?client_id=eq.${sites[0].client_id}&product=eq.presence&select=status&limit=1`);
  return plan && (planOff(plan[0]?.status) ? 'plan' : '');
}

/** Put every update this site has waiting back in the drafts, its owner told. Best-effort and never throws: one it misses is
 *  asked about again when its time comes (siteOff). At a hand-over one going out right now counts as waiting too: nothing
 *  asks again after it, and what is left of a long list would go on in the new owner's name. */
export async function holdWaitingUpdates(siteId: string, why: OffWhy): Promise<number> {
  try {
    const list = () => read(`presence_broadcasts?site_id=eq.${siteId}&status=in.(${why === 'owner' ? 'scheduled,sending' : 'scheduled'})&select=id,site_id,subject,body,audience,status,scheduled_at&order=scheduled_at.asc&limit=100`);
    const waiting = await list() ?? await list();
    if (!waiting) { console.error(`[broadcast] the waiting updates of site ${siteId} couldn't be read`); return 0; }
    if (!waiting.length) return 0;
    const { holdBroadcast } = await import('./broadcast.ts');
    for (const b of waiting) await holdBroadcast(b as BroadcastRow, why, b.status === 'sending' ? 'sending' : 'scheduled');
    return waiting.length;
  } catch (e) { console.error(`[broadcast] the waiting updates of site ${siteId} weren't held: ${String((e as Error)?.message || e)}`); return 0; }
}

/** The same for a plan that stopped: every website of that client. */
export async function holdUpdatesOfClient(clientId: string): Promise<void> {
  for (const s of await read(`presence_sites?client_id=eq.${encodeURIComponent(clientId)}&select=id&limit=20`) || []) await holdWaitingUpdates(String(s.id), 'plan');
}
