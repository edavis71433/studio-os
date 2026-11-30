// ── What on a client's site needs the studio: ONE rule, read in ONE place (builder item 516) ──
// The Nov 29 live test: two bookings on a client's site waited for a yes. The site's own bell
// listed them under Needs you (each booking's new_booking notice, raised when it came in and
// taken down when the owner confirms or declines it, routes/booking.ts clearBookingNotices). The
// studio's side did not: its bell listed them under All as news, Home said "Nothing, all quiet",
// and Customers' Needs you filter left the customer out.
//
// The studio's side now follows the same rule, read from the booking itself so it can't drift
// from the Bookings page:
//
//     a booking needs the owner while it waits for a yes (status pending) and its time is
//     still to come.
//
// Who reads it here:
//   · Needs you (agency/needs_you.ts, section b3), and through that one list Home's rows and
//     customer roster, the studio's bell and its count, and Customers' Needs you filter
//     (customers.html reads /agency/needs-you);
//   · the reminder the morning after (lib/owner_alerts.ts runBookingWaitingNudges).
// Builder item 517 (Nov 30): the other half of the rule lives here too, a client site's enquiry
// that waits for a reply, and the studio's Inbox reads the same list Home and the bell do (the
// Needs you payload's `client_sites`), so Home, the bell, the Inbox and Customers can't count three
// ways again. The Nov 29 live test: an enquiry on the plumber's site was a Needs you row on Home,
// Home said "2 to reply to", the studio's Inbox said 1 and showed no enquiry at all.
import { svc } from './db.ts';

/** THE rule for an enquiry: it waits for the studio while it is new (nobody has read, replied to or
 *  filed it) and it isn't spam. The reads ask for exactly this (WAITING_ENQUIRY_QUERY). Pure. */
export function enquiryWaitsForReply(e: { status?: string | null; spam?: boolean | null }): boolean {
  return String(e?.status ?? 'new') === 'new' && e?.spam !== true;
}
/** The rule as a read's filter, for presence_form_submissions. */
export const WAITING_ENQUIRY_QUERY = 'status=eq.new&spam=is.false';

export interface WaitingBooking {
  id: string; site_id: string; type_name?: string | null; slot_start?: string | null; slot_start_local?: string | null;
  customer_name?: string | null; created_at?: string | null; status?: string | null; timezone?: string | null;
}

/** THE rule: waiting for a yes, and its time still to come. A booking whose time has passed is
 *  the no-show follow-up's (commerce/lifecycle.ts runBookingFollowups), not a yes to give. Pure. */
export function bookingWaitsForYes(b: { status?: string | null; slot_start?: string | null }, nowMs: number): boolean {
  const starts = Date.parse(String(b?.slot_start || ''));
  return b?.status === 'pending' && Number.isFinite(starts) && starts > nowMs;
}

/** The columns every reader of the rule needs. */
export const WAITING_BOOKING_SELECT = 'id,site_id,type_name,slot_start,slot_start_local,customer_name,created_at,status,timezone';

/** The bookings on these sites that wait for a yes now, oldest asked first: the rule, read.
 *  `ok: false` when the read failed (the caller says it may be missing rows, never adds wrong ones). */
export async function readWaitingBookings(siteIds: string[], nowIso: string, limit = 200): Promise<{ ok: boolean; rows: WaitingBooking[] }> {
  const ids = [...new Set((siteIds || []).filter((x) => /^[0-9a-f-]{36}$/i.test(String(x))))];
  if (!ids.length) return { ok: true, rows: [] };
  try {
    const q = await svc(`presence_appointments?site_id=in.(${ids.join(',')})&status=eq.pending&slot_start=gt.${encodeURIComponent(nowIso)}&select=${WAITING_BOOKING_SELECT}&order=created_at.asc&limit=${limit}`);
    if (!q.ok || !Array.isArray(q.json)) return { ok: false, rows: [] };
    const nowMs = Date.parse(nowIso);
    return { ok: true, rows: (q.json as WaitingBooking[]).filter((b) => bookingWaitsForYes(b, nowMs)) };
  } catch { return { ok: false, rows: [] }; }
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Wed, Dec 2 at 10:00 AM" from a booking's local "2026-12-02T10:00"; '' when it isn't one. Pure. */
export function slotWords(local: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(local || ''));
  if (!m) return '';
  const dow = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  const h = +m[4], h12 = h % 12 === 0 ? 12 : h % 12;
  return `${DOW[dow]}, ${MON[+m[2] - 1]} ${+m[3]} at ${h12}:${m[5]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** What a waiting booking's row says: who asked for what, and when for. Pure. */
export function waitingBookingWords(b: WaitingBooking): { what: string; slot: string } {
  const who = String(b.customer_name || '').trim() || 'Someone';
  const service = String(b.type_name || '').trim() || 'a booking';
  return { what: `${who} asked for ${service}: waiting for a yes`, slot: slotWords(b.slot_start_local) };
}
