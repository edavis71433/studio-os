// ── The business's one time zone, kept (builder item 998) ──
// The words, and what an address says about its clock, are lib/business_clock.ts, which is pure. Here is what reads and
// writes: Bookings' own record follows the zone picked in Business details, and the owner hears what that did.
import { svc, svcCount } from './db.ts';
import { tableMissing } from './table_missing.ts';
import { zoneWords } from './booking_words.ts';
import { clockAsk, changedWords, type ClockAsk } from './business_clock.ts';

/** The zone Bookings' settings start with on a site that has none yet, when a template or a kit brings the rest: the site's own.
 *  One that can't be read is left to the database's own, and Business details asks when the two differ. */
export const zoneForBookings = (siteId: string): Promise<{ timezone?: string }> => svc(`presence_locations?site_id=eq.${siteId}&select=timezone&order=created_at.asc&limit=1`)
  .then((r) => { const z = r.ok && Array.isArray(r.json) ? r.json[0]?.timezone : null; return z ? { timezone: String(z) } : {}; }, () => ({}));

/** The zone picked in Business details is in (routes/content.ts): Bookings' own record follows it, and the owner reads what that
 *  did. A record that couldn't be read or changed is said, with the same choice to press again. `was`: the zone before. */
export async function zoneSaved(site: { id: string; last_published_at?: string | null }, was: string, place: { timezone?: unknown; city?: unknown; region?: unknown }): Promise<ClockAsk & { said: string }> {
  const zone = String(place.timezone || ''), at = `presence_booking_settings?site_id=eq.${site.id}`, now = encodeURIComponent(new Date().toISOString());
  const q = await svc(`${at}&select=timezone&limit=1`).catch(() => null);
  const row = q?.ok && Array.isArray(q.json) ? q.json[0] as { timezone?: string } | undefined : undefined;
  let done = !!q && (!!q.ok || tableMissing(q));   // no table yet: nothing of Bookings to change
  if (row && row.timezone !== zone) done = !!(await svc(at, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ timezone: zone, updated_at: new Date().toISOString() }) }).catch(() => null))?.ok;
  const ask = clockAsk({ site: zone, bookings: done ? zone : row?.timezone, address: place });
  if (!done) return { ...ask, said: '', say: `Your website is on ${zoneWords(zone)} now, but Bookings couldn’t be changed just now. Press the button to try again.`, offers: [{ zone, label: `Use ${zoneWords(zone)}` }] };
  if ([was, row?.timezone].every((z) => !z || zoneWords(z) === zoneWords(zone))) return { ...ask, said: '' };
  const own = `site_id=eq.${site.id}`, count = (path: string) => svcCount(path).then((n) => n || 0);
  const [b, posts, updates, publishes] = await Promise.all([
    svc(`presence_appointments?${own}&status=in.(pending,confirmed,held)&slot_start=gte.${now}&select=timezone&limit=1000`).catch(() => null),
    count(`presence_posts?${own}&status=eq.scheduled&deleted_at=is.null&published_at=gt.${now}`), count(`presence_broadcasts?${own}&status=eq.scheduled&scheduled_at=gt.${now}`),
    count(`presence_scheduled_publishes?${own}&status=eq.pending&kind=eq.publish&fired_at=is.null&scheduled_for=gt.${now}`)]);
  return { ...ask, said: changedWords(zone, { live: !!site.last_published_at, bookings: (b?.ok && Array.isArray(b.json) ? b.json as Array<{ timezone?: string }> : []).map((x) => String(x.timezone || '')), set: { posts, updates, publishes } }) };
}
