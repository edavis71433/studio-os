// ── The live site's own copy of what booking goes by (builder items 978 and 1094) ──
// Booking went by hours nobody had published. A time is offered now only when the business is open both on its live site and
// in what was typed since, so this reads the live site's half: the main location as the version now live has it (its week,
// special dates, "Open 24 hours", "We go to our customers") and the kind of business. Bookings' own settings (their own
// hours, the time zone, how far ahead) have no draft and no part here. Item 1094: and who the business is, as its live pages
// say it (its name, phone and email; the address is the location's), for everything a customer is sent or shown about a booking.
import { mustRows, ReadFailed, svc } from './db.ts';

export interface LiveCopy { place: any; kind: string; who: { name: string; phone: string; email: string } }
const copy = (locations: any, kind: unknown, name: unknown, phone: unknown, email: unknown): LiveCopy => {
  const t = (x: unknown) => String(x || '').trim();
  return { place: locations?.[0] ?? null, kind: t(kind), who: { name: t(name), phone: t(phone), email: t(email) } };
};
/** The same from a version's own content, one about to go up included. */
export const copyOf = (c: any): LiveCopy => copy(c?.locations, c?.settings?.industry, c?.identity?.business_name, c?.identity?.phone, c?.identity?.email);

const PARTS = 'locations:content->locations,kind:content->settings->industry,name:content->identity->>business_name,phone:content->identity->>phone,email:content->identity->>email';
/** The version now live, or null for a site that was never published (or whose live copy was cleared long ago: what is typed is
 *  all there is), and for one hosted elsewhere, which no publish of ours reaches, whatever it had here before (builder item
 *  1095). One read, joined; a database that doesn't take the joins is asked in two steps. A read that fails throws, so nobody is
 *  offered a time on a guess. */
export async function liveCopy(siteId: string): Promise<LiveCopy | null> {
  const newest = (more: string) => svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=snapshot_id${more}&order=created_at.desc&limit=1`);
  let r = await newest(`,site:presence_sites!presence_publishes_site_id_fkey(edition),copy:presence_snapshots!presence_publishes_snapshot_id_fkey(${PARTS})`);
  if (!r.ok && r.status >= 300 && r.status < 500) r = await newest('');
  const up = mustRows(r, 'the live version')[0];
  if (!up?.snapshot_id) return null;
  let { site, copy: c } = up;
  if (c === undefined) {
    const [s, v] = await Promise.all([svc(`presence_sites?id=eq.${siteId}&select=edition&limit=1`), svc(`presence_snapshots?id=eq.${up.snapshot_id}&site_id=eq.${siteId}&select=${PARTS}&limit=1`)]);
    [site, c] = [mustRows(s, 'the site')[0], mustRows(v, 'the live version')[0]];
  }
  if (site?.edition === 'monitor') return null;
  if (!c) throw new ReadFailed('the live version');
  return copy(c.locations, c.kind, c.name, c.phone, c.email);
}
