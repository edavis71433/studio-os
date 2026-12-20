// ── One services list (builder item 740, built in round ten by site-r10) ────────────────────────
// Services were typed three times (the site's list, the booking services, the Book a visit cards), renames followed
// none of them, their order couldn't be chosen, and adding one took only a name and a price. A booking service is now
// a service of the site's own list ticked "Can be booked online" (presence_appointment_types.offering_id, 0633): its
// name, its order and a plain price follow the service; removing the service, or unticking it, stops new bookings and
// keeps the ones made. Past bookings keep their own name, length and price (presence_appointments copies them).
import { svc } from './db.ts';

/** The length a newly bookable service starts at, and the lengths a booking may have. */
export const BOOKING_MIN = { start: 60, min: 5, max: 480 } as const;

/** A price a booking can take as it is: "$95", "95", "$1,200", "$95.00" give cents; a price in words ("From $95",
 *  "$95 an hour", "MP", "Free") gives null, and the tick asks for the number. Pure. */
export function plainCents(priceText: unknown): number | null {
  const s = String(priceText ?? '').trim();
  const m = /^\$?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?$/.exec(s);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, '')) * 100 + (m[2] ? Number(m[2]) : 0);
  return Number.isFinite(v) && v <= 10_000_000 ? v : null;
}

/** What a service's booking service takes from a change to the service: its name, its place in the order, and its price
 *  when the price is a plain amount (words keep the booking's own). Pure. */
export function followFrom(changed: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof changed.name === 'string' && changed.name.trim()) out.name = changed.name.trim().slice(0, 120);
  if (Number.isInteger(changed.sort_order)) out.sort_order = changed.sort_order;
  if ('price_text' in changed) { const c = plainCents(changed.price_text); if (c !== null) out.price_cents = c; }
  return out;
}

/** The booking service follows its service: a change (name, order, a plain price), or the service removed, which
 *  stops new bookings. Best-effort and never throws: a database before 0633 has no link, and nothing happens. */
export async function followService(siteId: string, offeringId: string, change: Record<string, unknown> | 'removed'): Promise<void> {
  const body = change === 'removed' ? { active: false } : followFrom(change);
  if (!Object.keys(body).length) return;
  await svc(`presence_appointment_types?site_id=eq.${siteId}&offering_id=eq.${offeringId}&deleted_at=is.null`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...body, updated_at: new Date().toISOString() }),
  }).catch(() => null);
}
