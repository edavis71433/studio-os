// ── The studio's own clock, for money (sales item 152, Nov 22 2026 review) ─────
// Money ran on three clocks: the invoice reminder sweep took "today" from the
// server's UTC day (so "Due today" went out at about 4 pm the day before in
// Burbank), revenue by month cut months on the UTC day, and the Invoices page used
// the studio's own day. One rule now: the studio's own day, read from its location
// (presence_locations.timezone), Pacific when it has none, the same default the
// recurring invoices already used. Reads are best-effort: a failed read is the
// default zone, never a missing number.
import { svc } from './db.ts';
import { localClock, RECURRING_DEFAULT_TZ, RECURRING_SEND_HOUR } from './recurring_invoices.ts';
import { dayIn } from './day_in.ts';

export { localClock, RECURRING_DEFAULT_TZ as STUDIO_DEFAULT_TZ, RECURRING_SEND_HOUR as STUDIO_MORNING_HOUR };


// Builder item 747 (review Dec 13, L09 #13): the main location's zone, read in the order the draft
// reads locations (lib/serializer.ts: the first row by created_at is the main one; a second location's
// facts ride on that row, second_location), so two rows never take turns. A read that fails throws
// (PR 703 review M2): the caller decides, rather than every clock quietly using the default zone.
const ZONE_ORDER = 'order=created_at.asc,id.asc';
function zoneRows(r: { ok?: boolean; json?: unknown } | null | undefined): any[] {
  if (!r || !r.ok || !Array.isArray(r.json)) throw new Error('studio zone: the locations read failed');
  return r.json as any[];
}
/** One site's time zone ('' when it has none: localClock then uses the default). Throws on a failed read. */
export async function studioZone(siteId: string): Promise<string> {
  return String(zoneRows(await svc(`presence_locations?site_id=eq.${siteId}&select=timezone&${ZONE_ORDER}&limit=1`))[0]?.timezone || '');
}
/** Several sites' zones in one read: site id → zone ('' for none). Throws on a failed read. */
export async function studioZones(siteIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(siteIds.filter(Boolean))];
  if (!ids.length) return out;
  for (const r of zoneRows(await svc(`presence_locations?site_id=in.(${ids.join(',')})&select=site_id,timezone&${ZONE_ORDER}`))) if (!out.has(String(r.site_id))) out.set(String(r.site_id), String(r.timezone || ''));
  return out;
}

/** Builder item 735: today (YYYY-MM-DD) where this business is. The server's own day is London's, already tomorrow in
 *  Burbank from 4 PM. A zone that can't be read is Pacific, never a missing day. */
export async function studioDay(siteId: string, nowIso: string = new Date().toISOString()): Promise<string> {
  return dayIn(nowIso, await studioZone(siteId).catch(() => ''));
}

/** "2026-11" for a moment, on the studio's day in `tz`. A missing or bad zone means the
 *  default; `null` means UTC (the pure reports keep UTC unless told a zone). Pure. */
export function monthIn(iso: unknown, tz: string | null | undefined): string {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return '';
  if (tz === null) return new Date(t).toISOString().slice(0, 7);
  return localClock(tz || undefined, t).ymd.slice(0, 7);
}
/** The month a call to the AI is counted in, and read back by. Builder item 1013: by world time it turned at 4 PM Pacific on
 *  the last day, so what was made that evening stood in the next month's Usage and the limit began again. Now it turns at
 *  midnight on the default clock: the counter knows the client, not the studio, so a studio in another zone is off by the
 *  hours between them. */
export const aiMonth = (now: Date): string => monthIn(now.toISOString(), RECURRING_DEFAULT_TZ);
/** Is it the studio's morning yet (9 or later, its time)? Reminders go out then, not at
 *  the first tick after midnight. Pure. */
export function morningYet(local: { hour: number }): boolean { return local.hour >= RECURRING_SEND_HOUR; }
