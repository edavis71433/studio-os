// ── A booking in words, and when its reminders are due ───────────────────────────────────────
// The small part of booking that code outside it needs: a time as people read it, a price, how long
// a time is held while its deposit is paid, and the rules for the reminders. A file of its own since
// builder item 978: the 15-minute job reads these at every run (commerce/lifecycle.ts,
// commerce/deposits.ts), and it loaded the whole slot engine with them. lib/booking.ts hands the
// same names on. Pure; the time arithmetic (lib/zoned_time.ts) is all it imports.
import { utcToWall, wallToUtc } from './zoned_time.ts';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const LOCAL_DT_RE = /^\d{4}-\d{2}-\d{2}T([01]?\d|2[0-3]):([0-5]\d)$/;
/** 0 = Sunday … 6 = Saturday for a local "YYYY-MM-DD" (deterministic via Date.UTC). */
export function dayOfWeek(dateStr: string): number | null {
  const m = DATE_RE.exec(dateStr); if (!m) return null;
  const [y, mo, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

/** How long Stripe's payment page for a deposit stays open, its shortest: the time is held that long, then goes back. */
export const HOLD_MINUTES = 30;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Builder item 977: whose clock a time is on. The names are the ones the owner picks from in Bookings (presence-core.js
// BK_TZ_WORDS); any other zone goes by its clock's own name, the same in winter and summer ("Eastern time"), and never by
// the state, as some have two. Arizona is the exception: its clock's name is "Mountain Standard Time", which somebody in
// Denver would take for their own in July.
const CLOCKS: Record<string, string> = { 'America/Phoenix': 'Arizona time', 'Pacific/Honolulu': 'Hawaii time', 'Europe/London': 'UK time', 'Australia/Sydney': 'Sydney time' };
/** "America/Los_Angeles" → "Pacific time"; '' for none. */
export function zoneWords(tz?: string | null): string {
  const z = String(tz || '').trim();
  if (!z || CLOCKS[z]) return CLOCKS[z] || '';
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
    if (/^[A-Za-z ]+ Time$/.test(name)) return name.replace(/ Time$/, ' time');
  } catch { /* a zone this server doesn't know: by its town, below */ }
  return `${z.split('/').pop()!.replace(/_/g, ' ')} time`;
}
/** The clock a time is on, and which of the two it is on the night the clocks go back and an hour comes twice: "Pacific time
 *  (before the clocks go back)" (builder item 1095). `ms`: the moment, where it is known; else the one a booking for that time
 *  is kept at. */
export function clockWords(local: string, tz?: string | null, ms?: number): string {
  const zone = zoneWords(tz), z = String(tz || '').trim(), at = ms ?? wallToUtc(Date.parse(`${local}Z`), z), HOUR = 3_600_000;
  if (!zone || !Number.isFinite(at)) return zone;
  const again = (d: number) => utcToWall(at + d, z) === utcToWall(at, z);
  return zone + (again(HOUR) ? ' (before the clocks go back)' : again(-HOUR) ? ' (after the clocks go back)' : '');
}
/** "2026-07-20T14:30" → "Monday, Jul 20 at 2:30 PM" (null when malformed). With the business's zone, as a customer
 *  reads it: "… at 2:30 PM Pacific time" (builder item 977); the owner's own lists and alerts go without. `ms` as above. */
export function humanSlot(local: string, tz?: string | null, ms?: number): string | null {
  if (!LOCAL_DT_RE.test(local)) return null;
  const [date, time] = local.split('T');
  const dow = dayOfWeek(date); if (dow == null) return null;
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const ampm = hh < 12 ? 'AM' : 'PM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const zone = clockWords(`${date}T${time.padStart(5, '0')}`, tz, ms);
  return `${DAYS[dow]}, ${MONTHS[mo - 1]} ${d} at ${h12}:${String(mm).padStart(2, '0')} ${ampm}${zone ? ` ${zone}` : ''}`;
}
/** cents → "$40" / "$39.50" / "$5,000" (null when no price). Pure. */
export function priceText(cents?: number | null): string | null {
  if (cents == null || !Number.isFinite(cents)) return null;
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;   // builder item 1045: with its comma
}

// ═════════ reminders + no-show handling — PURE decision cores (task #164) ═════════
// The data (0099) was made ready; this is the logic the sweeps in commerce/
// lifecycle.ts run against it. Kept here, pure + unit-tested, exactly like the
// slot engine: the sweep supplies the clock, the DB, the notice-ledger dedup, and
// the branded email (all impure), and calls these to DECIDE.
//
// A confirmed appointment earns a calm customer reminder in ONE of two mutually-
// exclusive bands before the slot — so a single appointment is never reminded
// twice at once, and a very-soon booking gets exactly one nudge, not two:
//   (2h, 24h]  → 'day_before'  (the ~24h-out reminder)
//   (0, 2h]    → 'same_day'    (a short "see you soon" nudge)
// The sweep dedups each band once via the ONE notice model (period
// `remind:<id>:<band>`); suppression is inherited from sendEmail's ONE gate.
export const REMINDER_DAY_HRS = 24;      // upper edge of the day-before band
export const REMINDER_SAMEDAY_HRS = 2;   // upper edge of the same-day band

export type ReminderBand = 'day_before' | 'same_day';

/** Which reminder band (if any) is due for a slot right now. Pure + tz-free (both
 *  args are epoch-ms). Mutually exclusive bands; null when past or still too far. */
export function dueReminderBand(slotStartMs: number, nowMs: number): ReminderBand | null {
  if (!Number.isFinite(slotStartMs) || !Number.isFinite(nowMs)) return null;
  const hrs = (slotStartMs - nowMs) / 3600_000;
  if (hrs <= 0) return null;                                   // slot started/past — reminders stop
  if (hrs <= REMINDER_SAMEDAY_HRS) return 'same_day';
  if (hrs <= REMINDER_DAY_HRS) return 'day_before';
  return null;                                                 // too far out yet
}

export interface ReminderPlanInput {
  status?: string;
  slotStartMs: number;
  customer_email?: string;
}
/** The one reminder to send for an appointment now, or null. Encapsulates the
 *  whole customer-reminder decision so it is testable without any I/O:
 *    • only 'confirmed' appointments are reminded,
 *    • only when a band is due (dueReminderBand),
 *    • send-once — a band already in `sent` (from the notice ledger) yields null,
 *    • a phone-only booking (no email) has nothing to send.
 *  The sweep still guards send-once ATOMICALLY via the unique notice insert; this
 *  `sent` pre-filter just avoids a redundant write on the common path. */
export function planReminder(
  a: ReminderPlanInput, nowMs: number, sent: ReadonlySet<string>,
): { band: ReminderBand } | null {
  if (a.status !== 'confirmed') return null;                   // only confirmed appointments
  if (!a.customer_email) return null;                          // phone-only → no email reminder
  const band = dueReminderBand(a.slotStartMs, nowMs);
  if (!band) return null;
  if (sent.has(band)) return null;                             // send-once per band
  return { band };
}

/** Is a no-show / completion nudge due for the OWNER? The slot has fully ELAPSED
 *  and the appointment is still 'confirmed' — i.e. the owner never marked it done,
 *  no-show, or canceled. Pure; the sweep bounds "not ancient" in SQL and dedups
 *  once via the notice ledger. */
export function noShowNudgeDue(a: { status?: string; slotEndMs: number }, nowMs: number): boolean {
  return a.status === 'confirmed' && Number.isFinite(a.slotEndMs) && a.slotEndMs < nowMs;
}
