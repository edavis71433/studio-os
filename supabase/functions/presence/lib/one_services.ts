// ── One services list (builder item 740, built in round ten by site-r10) ────────────────────────
// Services were typed three times (the site's list, the booking services, the Book a visit cards), renames followed
// none of them, their order couldn't be chosen, and adding one took only a name and a price. A booking service is now
// a service of the site's own list ticked "Can be booked online" (presence_appointment_types.offering_id, 0633): when a
// version goes live its name, its order and a plain price follow the service, and a removed service stops new bookings;
// unticking stops them at once. Bookings made keep their own name, length and price (presence_appointments copies them).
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

// ── Review of PR 720, M1: a draft edit never changes the live booking form ──
// The live booking form asks the server for its services on every visit, so a booking service changed by a draft save
// changed the live site with no publish. The tick and the untick stay live presses (they are the person's own choice,
// and say so); a service's name, its order, a plain price and its removal reach its booking service only when a
// version goes live, from that version's own services: a publish, a Publish again, a restore, a slow deploy finishing.
type Linked = { id: string; offering_id: string; name?: string | null; sort_order?: number | null; price_cents?: number | null; active?: boolean | null };
type Published = { id?: unknown; name?: unknown; price_text?: unknown; sort_order?: unknown };
/** What each booking service takes from the version going live: its service's name, order and plain price; a service
 *  removed (`removed`: deleted in the draft that went live) stops new bookings. A service the version doesn't show
 *  because it is hidden changes nothing. Only what differs is written. Pure. */
export function followPlan(types: readonly Linked[], published: readonly Published[], removed: ReadonlySet<string>): Array<{ id: string; body: Record<string, unknown> }> {
  const byId = new Map(published.filter((o) => o && o.id).map((o) => [String(o.id), o]));
  const out: Array<{ id: string; body: Record<string, unknown> }> = [];
  for (const t of types) {
    const o = byId.get(String(t.offering_id));
    const body: Record<string, unknown> = {};
    if (o) {
      const f = followFrom({ name: o.name, sort_order: Number.isInteger(o.sort_order) ? o.sort_order : undefined, price_text: o.price_text });
      for (const [k, v] of Object.entries(f)) if ((t as Record<string, unknown>)[k] !== v) body[k] = v;
    } else if (removed.has(String(t.offering_id)) && t.active !== false) body.active = false;
    if (Object.keys(body).length) out.push({ id: String(t.id), body });
  }
  return out;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The booking services follow the version that just went live (its `offerings`). Fenced to the site; best-effort and
 *  never throws: a database before 0633 has no link, and nothing happens. A read that fails acts on nothing it didn't
 *  get: without the services' rows, no booking service is switched off. Returns how many changed. */
export async function followPublished(siteId: string, published: unknown): Promise<number> {
  if (!UUID.test(siteId) || !Array.isArray(published)) return 0;
  const tQ = await svc(`presence_appointment_types?site_id=eq.${siteId}&offering_id=not.is.null&deleted_at=is.null&select=id,offering_id,name,sort_order,price_cents,active&limit=500`).catch(() => null);
  if (!tQ || !tQ.ok || !Array.isArray(tQ.json) || !tQ.json.length) return 0;
  const types = tQ.json as Linked[];
  const shown = new Set((published as Published[]).map((o) => String(o?.id || '')));
  const missing = [...new Set(types.map((t) => String(t.offering_id)).filter((id) => !shown.has(id) && UUID.test(id)))];
  let removed = new Set<string>();
  if (missing.length) {
    const oQ = await svc(`presence_offerings?site_id=eq.${siteId}&id=in.(${missing.join(',')})&select=id,deleted_at&limit=500`).catch(() => null);
    if (oQ && oQ.ok && Array.isArray(oQ.json)) {
      const there = new Map((oQ.json as Array<{ id: string; deleted_at?: string | null }>).map((o) => [String(o.id), o]));
      removed = new Set(missing.filter((id) => !there.has(id) || !!there.get(id)!.deleted_at));
    }
  }
  let n = 0;
  const now = new Date().toISOString();
  for (const p of followPlan(types, published as Published[], removed)) {
    const w = await svc(`presence_appointment_types?id=eq.${p.id}&site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...p.body, updated_at: now }) }).catch(() => null);
    if (w && w.ok) n++;
  }
  return n;
}
/** The same, for a publish that finished later (lib/deploy_reconcile.ts): its version's services, read by its id. */
export async function followPublishedRow(siteId: string, publishId: string): Promise<number> {
  if (!UUID.test(siteId) || !UUID.test(publishId)) return 0;
  const pQ = await svc(`presence_publishes?id=eq.${publishId}&site_id=eq.${siteId}&select=snapshot_id&limit=1`).catch(() => null);
  const snap = pQ && pQ.ok && Array.isArray(pQ.json) ? String(pQ.json[0]?.snapshot_id || '') : '';
  if (!UUID.test(snap)) return 0;
  const sQ = await svc(`presence_snapshots?id=eq.${snap}&site_id=eq.${siteId}&select=content&limit=1`).catch(() => null);
  const content = sQ && sQ.ok && Array.isArray(sQ.json) ? sQ.json[0]?.content : null;
  return followPublished(siteId, content && typeof content === 'object' ? (content as { offerings?: unknown }).offerings : null);
}
