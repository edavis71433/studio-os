// ── The live site's own copy of what booking goes by (builder item 978) ──
// Booking went by hours nobody had published. A time is offered now only when the business is open both on its live site and
// in what was typed since, so this reads the live site's half: the main location as the version now live has it (its week,
// special dates, "Open 24 hours", "We go to our customers") and the kind of business. Bookings' own settings (their own
// hours, the time zone, how far ahead) have no draft and no part here.
import { mustRows, ReadFailed, svc } from './db.ts';

export interface LiveCopy { place: any; kind: string }
/** The same two from a version's own content, one about to go up included. */
export const copyOf = (content: any): LiveCopy => ({ place: content?.locations?.[0] ?? null, kind: String(content?.settings?.industry || '') });

const PARTS = 'locations:content->locations,kind:content->settings->industry';
/** The version now live, or null for a site that was never published (or whose live copy was cleared long ago: what is typed is
 *  all there is). One read, joined; a database that doesn't take the join is asked in two. A read that fails throws, so nobody
 *  is offered a time on a guess. */
export async function liveCopy(siteId: string): Promise<LiveCopy | null> {
  const newest = (more: string) => svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=snapshot_id${more}&order=created_at.desc&limit=1`);
  let r = await newest(`,copy:presence_snapshots!presence_publishes_snapshot_id_fkey(${PARTS})`);
  if (!r.ok && r.status >= 300 && r.status < 500) r = await newest('');
  const up = mustRows(r, 'the live version')[0];
  if (!up?.snapshot_id) return null;
  const copy = up.copy !== undefined ? up.copy : mustRows(await svc(`presence_snapshots?id=eq.${up.snapshot_id}&site_id=eq.${siteId}&select=${PARTS}&limit=1`), 'the live version')[0];
  if (!copy) throw new ReadFailed('the live version');
  return { place: copy.locations?.[0] ?? null, kind: String(copy.kind || '') };
}
