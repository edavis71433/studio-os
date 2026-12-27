// ── Native booking / appointments — pure cores (Phase BK / MVP) ──────────────
// THE MOAT: a small business's customers book a real appointment online, calm and
// structured — no external calendar, no code. The owner defines bookable
// appointment TYPES + a weekly AVAILABILITY window; a visitor picks a service, a
// day, an open slot, and their details. A booking is a self-serve public
// submission (exactly like a form submit — honeypot + rate-limit + validation +
// escaping live in the route) that creates a pending/confirmed appointment the
// owner sees, is emailed about, and gets a bell notice for.
//
// This module is PURE (no I/O, no clock, no randomness): the availability model,
// the slot-generation engine, and the request validator. The route (routes/
// booking.ts) adds the DB, the honeypot/rate-limit, the emails, the CRM contact,
// and the owner notice — reusing the ONE of each (no parallel systems).
//
// TIME MODEL (MVP, honest + testable): all slot math is done in the business's
// LOCAL wall-clock, as strings "YYYY-MM-DD" + "HH:MM". generateSlots asks for the
// zone's rules only on the nights its clocks change (lib/zoned_time.ts, pure too;
// builder item 978), so it is deterministic and unit-testable. The route converts
// local ↔ UTC once (using the site's configured IANA timezone) purely for storage
// (timestamptz) and the "now / lead-time" boundary. Multi-timezone staff are DEFERRED.
//
// DEFERRED (reserved, NOT half-built): pay-at-booking (Stripe), Google/Calendly
// two-way sync, complex recurrence, group/class bookings, per-staff calendars,
// reminders + no-show handling (separate task #164 — this module only makes the
// data ready). None are stubbed here; each is a clean future addition.

import { UUID_RE } from './uuid.ts';   // pure, like this file
import { isWallTime, tzOffsetMin, wallEnd, wallString } from './zoned_time.ts';   // builder item 978; pure too
import { DATE_RE, dayOfWeek, LOCAL_DT_RE } from './booking_words.ts';
// the words, the hold and the reminder rules have a small file of their own (item 978); the same names from here still
export { clockWords, dayOfWeek, dueReminderBand, HOLD_MINUTES, humanSlot, noShowNudgeDue, planReminder, priceText, REMINDER_DAY_HRS, REMINDER_SAMEDAY_HRS, zoneWords } from './booking_words.ts';
export type { ReminderBand, ReminderPlanInput } from './booking_words.ts';

// ── appointment types ────────────────────────────────────────────────────────
export interface AppointmentType {
  id?: string;
  name: string;
  duration_min: number;         // how long the appointment runs
  price_cents?: number | null;  // optional; null = "no set price"
  description?: string;
  active: boolean;
  sort_order: number;
  pay_url?: string;             // builder item 312: where the customer pays, shown once the booking is confirmed
  deposit_cents?: number;       // builder item 312, part two: paid to book, into the business's own Stripe
  deposit_refund_hours?: number | null;   // its rule: refunded when the customer cancels at least this long before; null never
}

// ── weekly availability + booking window config ──────────────────────────────
export interface TimeRange { start: string; end: string }   // "HH:MM"–"HH:MM", local; the end may be the next day's (item 978)
/** index 0 = Sunday … 6 = Saturday; each day holds 0+ open ranges. */
export type WeeklyHours = TimeRange[][];

export interface BookingConfig {
  weekly: WeeklyHours;
  closed_dates: string[];       // YYYY-MM-DD exceptions (holidays / one-off closures)
  slot_interval_min: number;    // step between offered slot starts (e.g. 15/30/60)
  buffer_min: number;           // gap kept before+after each booked appointment
  lead_time_hours: number;      // earliest bookable = now + this many hours
  max_days_ahead: number;       // latest bookable = today + this many days
  timezone: string;             // IANA name (display + the route's local↔UTC bridge)
  auto_confirm: boolean;        // true → new bookings land 'confirmed'; false → 'pending'
  /** Builder item 291: a date's own hours (a holiday the business keeps shorter hours on),
   *  over the weekly ones. Item 432: with booking hours of their own, the part of that
   *  weekday's booking hours inside the business's special hours (withSpecialDates). */
  date_hours?: Record<string, TimeRange[]>;
  /** Builder item 978: the same business as its live site has it. A time is open only when it is open in both. */
  also?: BookingConfig;
}

// ═════════ builder item 291: booking hours that follow the business hours ═════════
// A week with no booking hours in it took no bookings at all, so it now means "the same as
// my business hours": the owner sets their hours once, on the business details, and sets
// booking hours only when they differ. Pure.
const BIZ_DAY: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
type BizDay = { day?: unknown; closed?: unknown; intervals?: Array<{ open?: unknown; close?: unknown }> };
type BizHoliday = { date?: unknown; closed?: unknown; intervals?: Array<{ open?: unknown; close?: unknown }> };
/** True when the owner has set no booking hours of their own. */
export function followsBusinessHours(weekly: WeeklyHours): boolean {
  return weekly.every((d) => !d.length);
}
/** One business-hours day's open times as booking ranges; one that opens nothing is left out. */
function bizRanges(intervals: unknown): TimeRange[] {
  return (Array.isArray(intervals) ? intervals : []).slice(0, MAX_RANGES_PER_DAY)
    .map((i) => openingOf(s((i as { open?: unknown })?.open, 5), s((i as { close?: unknown })?.close, 5))).filter((r): r is TimeRange => !!r);
}
/** The business hours (lib/render_types HoursDay[] and HolidayException[]) as booking hours:
 *  the week, the days closed for a holiday, and a holiday's own shorter hours. */
export function bookingHoursFromBusiness(hours: unknown, holidays: unknown): { weekly: WeeklyHours; closed_dates: string[]; date_hours: Record<string, TimeRange[]> } {
  const weekly: WeeklyHours = [[], [], [], [], [], [], []];
  for (const d of (Array.isArray(hours) ? hours : []) as BizDay[]) {
    const idx = BIZ_DAY[String(d?.day || '')];
    if (idx == null || d.closed === true) continue;
    weekly[idx] = bizRanges(d.intervals);
  }
  const closed_dates: string[] = [];
  const date_hours: Record<string, TimeRange[]> = {};
  for (const h of ((Array.isArray(holidays) ? holidays : []) as BizHoliday[]).slice(0, MAX_CLOSED_DATES)) {
    const date = s(h?.date, 10);
    if (!DATE_RE.test(date) || dateMin(date, 0) == null) continue;
    // a date from 12 AM to 12 AM shows as closed on the site (lib/special_dates.ts), so it is closed here too
    const r = h.closed === true ? [] : bizRanges(h.intervals).filter((x) => x.start !== x.end);
    if (r.length) date_hours[date] = r; else closed_dates.push(date);
  }
  return { weekly, closed_dates, date_hours };
}
/** Builder item 432: the business's special dates over booking hours of the owner's own. A
 *  date the business is closed takes no bookings, and a date with special hours offers only
 *  the booking hours of its weekday that fall inside them (none left: closed). Pure. */
export function withSpecialDates(config: BookingConfig, holidays: unknown): BookingConfig {
  const biz = bookingHoursFromBusiness([], holidays);
  const closed = new Set([...config.closed_dates, ...biz.closed_dates]);
  const date_hours: Record<string, TimeRange[]> = { ...(config.date_hours || {}) };
  for (const [date, open] of Object.entries(biz.date_hours)) {
    const dow = dayOfWeek(date);
    const both = dow == null ? [] : bothOpen(spansOf(config.weekly[dow]), spansOf(open)).map(([a, z]) => ({ start: minToHHMM(a), end: minToHHMM(z % DAY_MIN) }));
    if (both.length) date_hours[date] = both;
    else { closed.add(date); delete date_hours[date]; }
  }
  return { ...config, closed_dates: [...closed], date_hours };
}

// ═════════ builder item 978: hours that reach midnight, and past it ═════════
// An opening is two times of day, so its end can be the next day's: 6 PM to 2 AM runs past midnight, and 12 AM as an end
// is the midnight that closes the day. 11:59 PM is how people type that midnight, and "24:00" how the code once wrote it,
// which nothing here could read: a business open 24 hours offered no times at all. 12 AM to 12 AM is the whole day; any
// other two equal times are a slip, and open nothing. An opening belongs to the day it starts on, as on the site's own
// Open now line (lib/template_kit.ts), so a date has its own openings and what is left of the evening before.
type Span = [number, number];   // minutes from a date's midnight: under 0 is the day before, past 1440 the day after
const DAY_MIN = 1440;
/** Where an opening that starts at `start` ends, in the same minutes; null when it opens nothing. */
function endsAt(start: number, end: string): number | null {
  const e = end === '24:00' ? DAY_MIN : hhmmToMin(end);
  if (e == null) return null;
  if (e === start) return start === 0 ? DAY_MIN : null;
  return e < start ? e + DAY_MIN : e === DAY_MIN - 1 ? DAY_MIN : e;
}
/** Two typed times as an opening a time box can hold, or null when they open nothing. */
function openingOf(start: string, end: string): TimeRange | null {
  const a = hhmmToMin(start);
  return a == null || endsAt(a, end) == null ? null : { start: minToHHMM(a), end: end === '24:00' ? '00:00' : minToHHMM(hhmmToMin(end)!) };
}
function spansOf(list: TimeRange[] | undefined): Span[] {
  const out: Span[] = [];
  for (const r of list || []) { const a = hhmmToMin(r.start), z = a == null ? null : endsAt(a, r.end); if (a != null && z != null) out.push([a, z]); }
  return out;
}
/** Openings in order, the ones that overlap as one (item 747, review Dec 13, L04 #9: 9 to 12 and 11 to 2 offered 11:00
 *  twice). Two that only meet stay two, so no booking runs over a noon close; at a midnight they are one evening. */
function joined(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, z] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && (a < last[1] || (a === last[1] && a % DAY_MIN === 0))) last[1] = Math.max(last[1], z);
    else out.push([a, z]);
  }
  return out;
}
/** The stretches in both lists, in order. */
function bothOpen(x: Span[], y: Span[]): Span[] {
  return x.flatMap(([a, z]) => y.map(([b, w]): Span => [Math.max(a, b), Math.min(z, w)])).filter(([a, z]) => a < z).sort((p, q) => p[0] - q[0]);
}
/** A date's own openings: its special hours when it has them, else its weekday's; none when it's marked closed. */
function openingsOn(c: BookingConfig, date: string): Span[] {
  const dow = dayOfWeek(date);
  return dow == null || c.closed_dates.includes(date) ? [] : joined(spansOf(c.date_hours?.[date] || c.weekly[dow]));
}
/** When the business is open from the evening before a date to the morning after it, in the date's own minutes. */
function openAround(c: BookingConfig, date: string): Span[] {
  return joined([-1, 0, 1].flatMap((n) => openingsOn(c, addDays(date, n)).map(([a, z]): Span => [a + n * DAY_MIN, z + n * DAY_MIN])));
}
/** A booking's stretch as the wall's clock shows it: over the hour the clocks skip in March it ends an hour later. */
export function onClock<T extends { start: string; end: string }>(r: T, tz: string): T {
  const a = localToMin(r.start), z = localToMin(r.end);
  return a == null || z == null || z <= a ? r : { ...r, end: wallString(wallEnd(a * 60_000, (z - a) * 60_000, tz)) };
}

// What the owner is told about their hours (lib/hours_note.ts). A day is a weekday (0 Sunday) or a special date.
export type HoursDay = number | string;
const WEEK = [1, 2, 3, 4, 5, 6, 7].map((n) => `2023-01-0${n}`);   // a Sunday to a Saturday, to read a week's hours by
const weekOnly = (c: BookingConfig): BookingConfig => ({ ...c, closed_dates: [], date_hours: {} });
/** What waits for a publish. `more`: the days with hours typed that the live site doesn't have. `less`: the days with hours
 *  the live site still shows, that nobody can book. The week first, then the special dates from `from` to `to`. */
export function hoursApart(typed: BookingConfig, live: BookingConfig, from: string, to: string): { more: HoursDay[]; less: HoursDay[] } {
  const within = (d: string) => d >= from && d <= to, uniq = (x: string[]) => [...new Set(x)];
  const dates = uniq([typed, live].flatMap((c) => [...c.closed_dates, ...Object.keys(c.date_hours || {})])).filter(within);
  // builder item 1095: an evening past midnight ends in the next day, so a special date reaches the days on both its sides
  const near = uniq(dates.flatMap((d) => [addDays(d, -1), addDays(d, 1)])).filter((d) => within(d) && !dates.includes(d));
  const minus = (x: Span[], [b, w]: Span): Span[] => x.flatMap(([a, z]): Span[] => [[a, Math.min(z, b)], [Math.max(a, w), z]]).filter(([a, z]) => a < z);
  // a date marked closed takes nothing after midnight either
  const cut = (c: BookingConfig, date: string, x: Span[]) => [-1, 0, 1].filter((n) => c.closed_dates.includes(addDays(date, n))).reduce((l, n) => minus(l, [n * DAY_MIN, (n + 1) * DAY_MIN]), x);
  /** A date's own openings in the one that aren't wholly inside an opening of the other: the day to name for each. It is the
   *  date itself, or the one after it for hours past midnight that only fall away because that one is marked closed. */
  const lacks = (one: BookingConfig, other: BookingConfig, date: string): string[] => {
    const there = cut(other, date, openAround(other, date));
    return cut(one, date, openingsOn(one, date)).filter(([a, z]) => !there.some(([b, w]) => b <= a && z <= w)).flatMap((x) => {
      const gone = there.reduce(minus, [x]);
      return gone.length && gone.every(([a]) => a >= DAY_MIN) && other.closed_dates.includes(addDays(date, 1)) ? [addDays(date, 1)] : [date];
    });
  };
  const apart = (one: BookingConfig, other: BookingConfig): HoursDay[] => {
    const week = WEEK.flatMap((d, i) => lacks(weekOnly(one), weekOnly(other), d).length ? [i] : []);
    // a day beside a special date is named only when its weekday isn't
    return [...week, ...uniq([...dates, ...near].flatMap((d) => lacks(one, other, d))).filter((d) => within(d) && (dates.includes(d) || !week.includes(dayOfWeek(d)!))).sort()];
  };
  return { more: apart(typed, live), less: apart(live, typed) };
}
/** The days whose hours run past midnight, each with its end; a special date only when its weekday doesn't say the same. */
export function nightsIn(c: BookingConfig, from: string, to: string): Array<[HoursDay, string]> {
  const end = (x: BookingConfig, date: string) => { const z = openingsOn(x, date).at(-1)?.[1] || 0; return z > DAY_MIN ? minToHHMM(z - DAY_MIN) : ''; };
  const week = WEEK.map((d) => end(weekOnly(c), d));
  const dates = Object.keys(c.date_hours || {}).filter((d) => d >= from && d <= to && end(c, d) !== week[dayOfWeek(d) ?? 0]).sort();
  return [...week.map((z, i): [HoursDay, string] => [i, z]), ...dates.map((d): [HoursDay, string] => [d, end(c, d)])].filter(([, z]) => z);
}
/** The days with an opening that starts and ends at the same time, which opens nothing. Reads the week as it was typed: the
 *  business hours' rows or the seven days of Bookings' own card. */
export function slipsIn(week: unknown): Array<[HoursDay, string]> {
  return (Array.isArray(week) ? week : []).slice(0, 7).flatMap((d, i): Array<[HoursDay, string]> => {
    const own = Array.isArray(d), day = own ? i : d?.closed === true ? undefined : BIZ_DAY[String(d?.day || '')], list = own ? d : d?.intervals;
    if (day == null || !Array.isArray(list)) return [];
    return list.slice(0, MAX_RANGES_PER_DAY).flatMap((r: any): Array<[HoursDay, string]> => {
      const a = hhmmToMin(s(own ? r?.start : r?.open, 5));
      return a && a === hhmmToMin(s(own ? r?.end : r?.close, 5)) ? [[day, minToHHMM(a)]] : [];   // 12 AM to 12 AM is the whole day
    });
  });
}

// ── caps (bounded, never unbounded) ──────────────────────────────────────────
const MAX_TYPES = 30;
const MAX_RANGES_PER_DAY = 6;
const MAX_CLOSED_DATES = 120;
const CAP = { name: 80, desc: 400, note: 1000, person: 120, email: 200, phone: 40, address: 300 };
const DUR_MIN = 5, DUR_MAX = 8 * 60;               // 5 min … 8 hours
const INTERVAL_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HHMM_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

const s = (x: unknown, n: number): string => {
  let o = ''; for (const ch of String(x ?? '')) { const c = ch.codePointAt(0)!; o += (c < 0x20 || c === 0x7f) ? ' ' : ch; }
  return o.replace(/\s+/g, ' ').trim().slice(0, n);
};
const intIn = (x: unknown, lo: number, hi: number, dflt: number): number => {
  const n = Math.trunc(Number(x));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

// ═════════ pure date/time helpers ═════════
// All arithmetic uses Date.UTC on LOCAL wall-clock components — deterministic and
// timezone-free (no getTimezoneOffset, no Date.parse ambiguity). "local" strings
// are treated as UTC purely for internal comparison; consistency holds because the
// pure module never emits a real UTC instant.
function hhmmToMin(t: string): number | null {
  const m = HHMM_RE.exec(t); if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}
function minToHHMM(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
/** Absolute minutes for a local "YYYY-MM-DD" + minute-of-day, via Date.UTC. */
function dateMin(dateStr: string, minOfDay: number): number | null {
  const m = DATE_RE.exec(dateStr); if (!m) return null;
  const [y, mo, d] = dateStr.split('-').map(Number);
  const ms = Date.UTC(y, mo - 1, d);
  if (!Number.isFinite(ms)) return null;
  // guard against JS rollover (e.g. month 13) — round-trip must match
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.floor(ms / 60000) + minOfDay;
}
/** Absolute minutes for a local "YYYY-MM-DDTHH:MM". */
export function localToMin(local: string): number | null {
  if (!LOCAL_DT_RE.test(local)) return null;
  const [date, time] = local.split('T');
  const mo = hhmmToMin(time); if (mo == null) return null;
  return dateMin(date, mo);
}
/** Add whole days to a local "YYYY-MM-DD" → a new "YYYY-MM-DD" (pure). */
export function addDays(dateStr: string, days: number): string {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d) + days * 86400_000);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}
/** end of a slot as a local "YYYY-MM-DDTHH:MM", duration minutes after start. */
export function slotEndLocal(startLocal: string, durationMin: number): string {
  const [date, time] = startLocal.split('T');
  const mo = hhmmToMin(time) ?? 0;
  const total = mo + Math.max(0, Math.trunc(durationMin));
  if (total < 1440) return `${date}T${minToHHMM(total)}`;
  // crosses midnight (long appointment) — roll the date forward
  return `${addDays(date, Math.floor(total / 1440))}T${minToHHMM(total % 1440)}`;
}

// ═════════ normalizeAppointmentType — the safety gate for a bookable service ═════
export function normalizeAppointmentType(raw: unknown):
  { ok: true; type: AppointmentType } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'An appointment type needs a name.' };
  const r = raw as any;
  const name = s(r.name, CAP.name);
  if (!name) return { ok: false, error: 'Give this appointment a name (e.g. “Haircut”).' };
  const duration_min = intIn(r.duration_min ?? r.duration, DUR_MIN, DUR_MAX, 30);
  const type: AppointmentType = {
    name, duration_min, active: r.active === false ? false : true,
    sort_order: intIn(r.sort_order, 0, 9999, 0),
  };
  if (typeof r.id === 'string' && /^[0-9a-f-]{36}$/i.test(r.id)) type.id = r.id;
  const desc = s(r.description, CAP.desc); if (desc) type.description = desc;
  // price is optional; a finite non-negative cents value or null ("no set price")
  if (r.price_cents != null && r.price_cents !== '') {
    const p = Math.trunc(Number(r.price_cents));
    if (Number.isFinite(p) && p >= 0 && p <= 100_000_00) type.price_cents = p;
  }
  // item 312: a stored link that no longer passes the check is left off, never the whole service
  const pay = payLinkCheck(r.pay_url);
  if (pay.ok && pay.url) type.pay_url = pay.url;
  // item 312, part two: a stored deposit is kept only inside its limits (the database holds the same)
  const dep = Number(r.deposit_cents);
  if (r.deposit_cents != null && Number.isInteger(dep) && dep >= DEPOSIT_MIN_CENTS && dep <= DEPOSIT_MAX_CENTS) {
    type.deposit_cents = dep;
    const h = Number(r.deposit_refund_hours);
    type.deposit_refund_hours = r.deposit_refund_hours == null || !Number.isInteger(h) || h < 0 || h > DEPOSIT_REFUND_HOURS_MAX ? null : h;
  }
  return { ok: true, type };
}

// ═════════ builder item 312: a service's pay link ═════════
// A client's site couldn't take money at a booking. Until a business connects its own Stripe
// (the deposit, routes/booking.ts), a service can carry a link where its customers pay: the
// business's own Stripe, Square or PayPal payment link. The customer sees it once the booking
// is confirmed, on the "you're booked" screen and in the confirmation email, never before the
// business has said yes. Only a web address that starts with https:// is kept, with a real
// name in it (never an address with a password in it, a bare number or this computer).
export const PAY_URL_MAX = 500;

// ═════════ builder item 312, part two: a deposit to book ═════════
// One optional deposit on a service, paid when the customer books, straight into the business's
// own Stripe account (commerce/deposits.ts). The time is held while they pay; Stripe's payment
// page stays open HOLD_MINUTES (its shortest) and then nobody can pay it, so the time goes back.
// Each service carries its own refund rule: the deposit comes back when the customer cancels at
// least `refund_hours` before (0: any time before it starts), or never (null). The business
// cancelling always gives it back; a no-show keeps it.
export const DEPOSIT_MIN_CENTS = 100;            // $1: Stripe takes no less than 50 cents
export const DEPOSIT_MAX_CENTS = 1_000_000;      // $10,000
export const DEPOSIT_REFUND_HOURS_MAX = 720;     // 30 days
export const DEPOSIT_SAY = {
  amount: 'A deposit is between $1 and $10,000.',
  over: 'The deposit can’t be more than the price.',   // builder item 996
  hours: 'Say how many hours before the appointment a customer can cancel and get the deposit back, from 0 to 720.',
};
/** The owner's deposit choice from a save, checked: none, or an amount and its rule. `refund`
 *  is 'never', 'any' (any time before it starts) or 'hours' with `refund_hours`. Pure. */
export function depositChoice(b: any): { ok: true; deposit_cents: number | null; deposit_refund_hours: number | null } | { ok: false; field: string; error: string } {
  const raw = b?.deposit_cents;
  if (raw == null || raw === '' || raw === 0 || raw === '0') return { ok: true, deposit_cents: null, deposit_refund_hours: null };
  const cents = Number(raw);
  if (!Number.isInteger(cents) || cents < DEPOSIT_MIN_CENTS || cents > DEPOSIT_MAX_CENTS) return { ok: false, field: 'deposit_cents', error: DEPOSIT_SAY.amount };
  const refund = String(b?.deposit_refund ?? 'hours');
  if (refund === 'never') return { ok: true, deposit_cents: cents, deposit_refund_hours: null };
  if (refund === 'any') return { ok: true, deposit_cents: cents, deposit_refund_hours: 0 };
  const h = Number(b?.deposit_refund_hours ?? 24);
  if (!Number.isInteger(h) || h < 0 || h > DEPOSIT_REFUND_HOURS_MAX) return { ok: false, field: 'deposit_refund_hours', error: DEPOSIT_SAY.hours };
  return { ok: true, deposit_cents: cents, deposit_refund_hours: h };
}
const hoursWords = (h: number) => h % 24 === 0 && h >= 48 ? `${h / 24} days` : h === 1 ? '1 hour' : `${h} hours`;
/** A service's refund rule in the customer's words. Pure. */
export function depositRuleText(refundHours: number | null | undefined): string {
  if (refundHours == null) return 'The deposit isn’t refunded if you cancel.';
  if (refundHours === 0) return 'If you cancel before the appointment, the deposit is refunded.';
  return `Cancel at least ${hoursWords(refundHours)} before and the deposit is refunded.`;
}
/** Does a customer who cancels now get the deposit back, under the rule they booked with? Pure. */
export function depositRefundable(refundHours: number | null | undefined, slotStartMs: number, nowMs: number): boolean {
  if (refundHours == null || !Number.isFinite(slotStartMs)) return false;
  return nowMs <= slotStartMs - Math.max(0, refundHours) * 3600_000;
}
export const PAY_URL_SAY = 'A pay link is a web address that starts with https://, like the payment link Stripe, Square or PayPal gives you.';
export function payLinkCheck(raw: unknown): { ok: true; url: string; host: string } | { ok: false; error: string } {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: true, url: '', host: '' };
  if (text.length > PAY_URL_MAX || /[\s\u0000-\u001f\u007f<>"'`\\]/.test(text)) return { ok: false, error: PAY_URL_SAY };
  let u: URL;
  try { u = new URL(text); } catch { return { ok: false, error: PAY_URL_SAY }; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[0-9.]+$/.test(host) || /(^|\.)localhost$/.test(host)) {
    return { ok: false, error: PAY_URL_SAY };
  }
  return { ok: true, url: u.href, host: host.replace(/^www\./, '') };
}

// ═════════ normalizeBookingConfig — always returns a safe, render-ready config ═══
// Never rejects: unknown/garbage weekly entries are dropped, numbers are clamped to
// sane bounds, so a half-filled owner form still yields a coherent booking window.
const DEFAULT_WEEKLY: WeeklyHours = [[], [], [], [], [], [], []];
export function normalizeBookingConfig(raw: unknown): BookingConfig {
  const r = (raw && typeof raw === 'object') ? raw as any : {};
  const weekly: WeeklyHours = [[], [], [], [], [], [], []];
  const rawWeekly = Array.isArray(r.weekly) ? r.weekly : DEFAULT_WEEKLY;
  for (let d = 0; d < 7; d++) {
    const day = Array.isArray(rawWeekly[d]) ? rawWeekly[d] : [];
    for (const rg of day.slice(0, MAX_RANGES_PER_DAY)) {
      const r1 = openingOf(s(rg?.start, 5), s(rg?.end, 5));   // builder item 978: one that ends past midnight counts
      if (r1) weekly[d].push(r1);                              // one that opens nothing is dropped
    }
    // keep ranges ordered + non-overlapping (merge is overkill; order + de-overlap)
    weekly[d].sort((x, y) => hhmmToMin(x.start)! - hhmmToMin(y.start)!);
    const merged: TimeRange[] = [];
    for (const rg of weekly[d]) {
      const last = merged[merged.length - 1], [a, z] = spansOf([rg])[0], [la, lz] = last ? spansOf([last])[0] : [0, 0];
      // extend, but never to a whole day or more, which two times of day can't say (generateSlots joins them anyway)
      if (last && a < lz && (z <= lz || z - la < DAY_MIN)) { if (z > lz) last.end = rg.end; }
      else merged.push({ ...rg });
    }
    weekly[d] = merged;
  }
  const closed_dates = (Array.isArray(r.closed_dates) ? r.closed_dates : [])
    .map((x: unknown) => s(x, 10)).filter((x: string) => DATE_RE.test(x) && dateMin(x, 0) != null)   // real calendar dates only
    .slice(0, MAX_CLOSED_DATES);
  const rawInt = intIn(r.slot_interval_min, 5, 120, 30);
  const slot_interval_min = INTERVAL_CHOICES.reduce((best, c) => Math.abs(c - rawInt) < Math.abs(best - rawInt) ? c : best, 30);
  return {
    weekly, closed_dates, slot_interval_min,
    buffer_min: intIn(r.buffer_min, 0, 240, 0),
    lead_time_hours: intIn(r.lead_time_hours, 0, 720, 2),
    max_days_ahead: intIn(r.max_days_ahead, 1, 365, 60),
    timezone: s(r.timezone, 60) || 'America/Los_Angeles',
    auto_confirm: r.auto_confirm === true,
  };
}

// ═════════ generateSlots — the PURE availability engine ═════════
// Open slots on ONE local date = its openings and the evening before's end, stepped by the interval,
// where the appointment (start + duration) fits inside a range, is not inside a
// closed day, is at/after the lead-time boundary, is within the max-days window,
// and does not collide with an already-booked appointment (± buffer). Returns local
// "YYYY-MM-DDTHH:MM" start strings, ascending. Deterministic; no clock.
export interface SlotGenInput {
  date: string;                                    // YYYY-MM-DD (business-local)
  config: BookingConfig;
  duration_min: number;                            // the chosen appointment type's length
  now_local: string;                               // "YYYY-MM-DDTHH:MM" business-local now
  booked: Array<{ start: string; end: string; only?: boolean }>;   // local "YYYY-MM-DDTHH:MM" ranges to avoid; `only`: nothing starts right then (item 1093)
}
export function generateSlots(input: SlotGenInput): string[] {
  const { date, config, duration_min } = input;
  if (!DATE_RE.test(date)) return [];
  const long = Math.max(DUR_MIN, Math.trunc(duration_min || 0));
  const day = dateMin(date, 0);
  if (day == null) return [];
  if ([config, config.also].some((c) => c?.closed_dates.includes(date))) return [];   // nothing starts on it, the end of the evening before included

  // window bounds — the requested date must sit in [todayLocal, todayLocal+maxDays].
  const nowMin = localToMin(input.now_local);
  const todayLocal = LOCAL_DT_RE.test(input.now_local) ? input.now_local.split('T')[0] : null;
  if (nowMin == null || !todayLocal) return [];
  if (date < todayLocal) return [];
  if (date > addDays(todayLocal, config.max_days_ahead)) return [];
  const earliestMin = nowMin + config.lead_time_hours * 60;   // lead-time boundary

  const buffer = config.buffer_min;
  const bookedAbs = input.booked
    .map((b) => ({ a: localToMin(b.start), z: localToMin(b.end), only: b.only }))
    .filter((b): b is { a: number; z: number; only: boolean | undefined } => b.a != null && b.z != null);

  const out: string[] = [];
  // builder item 978: the times step from each opening's own start: the date's, and past midnight the evening before's.
  // Beside a live site (`also`) an opening is what both have of it
  const seen = config.also ? openAround(config.also, date) : null, inBoth = (x: Span[]) => seen ? bothOpen(x, seen) : x;
  const own = inBoth(openingsOn(config, date)), late = inBoth(openingsOn(config, addDays(date, -1)).map(([a, z]): Span => [a - DAY_MIN, z - DAY_MIN])).filter(([, z]) => z > 0);
  if (!own.length && !late.length) return out;
  const doors = inBoth(openAround(config, date)), step = config.slot_interval_min, tz = config.timezone;
  const turns = tzOffsetMin(tz, (day - DAY_MIN) * 60_000) !== tzOffsetMin(tz, (day + 2 * DAY_MIN) * 60_000);   // the clocks change about now
  for (const opening of [...late, ...own]) {
    const [rs, re] = opening;
    for (let m = rs < 0 ? ((rs % step) + step) % step : rs; m < Math.min(re, DAY_MIN); m += step) {
      if (late.includes(opening) && own.some(([a, z]) => a <= m && m < z)) continue;   // a time the date's own opening gives
      const at = (day + m) * 60_000;
      if (turns && !isWallTime(at, tz)) continue;                      // the hour the clocks skip in March
      const dur = turns ? (wallEnd(at, long * 60_000, tz) - at) / 60_000 : long;
      if (!doors.some(([a, z]) => a <= m && m + dur <= z)) continue;   // open for all of it
      const startAbs = dateMin(date, m);
      if (startAbs == null) continue;
      if (startAbs < earliestMin) continue;                       // before lead-time
      const endAbs = startAbs + dur;
      // collide with any booked appointment (buffer separates the two intervals)
      const clash = bookedAbs.some((b) => b.only ? b.a === startAbs : startAbs < b.z + buffer && b.a - buffer < endAbs);
      if (clash) continue;
      out.push(`${date}T${minToHHMM(m)}`);
    }
  }
  return out.sort();
}

// ═════════ builder item 291: the days a visitor can pick ═════════
/** The days from `from` to `to` (business-local, at most six weeks) that still have an open
 *  time for an appointment this long, and the first open time from now on, looked for to the
 *  end of the booking window. Today counts until its last open time has gone, in the
 *  business's own day. `taken` gives one day's booked and busy times. Pure. */
export const DAYS_SPAN_MAX = 42;
export function openDays(input: { from: string; to: string; config: BookingConfig; duration_min: number; now_local: string; taken: (date: string) => SlotGenInput['booked'] }): { today: string; last: string; open: string[]; next: string | null } {
  const today = LOCAL_DT_RE.test(input.now_local) ? input.now_local.split('T')[0] : '';
  if (!today || !DATE_RE.test(input.from) || !DATE_RE.test(input.to)) return { today, last: today, open: [], next: null };
  const last = addDays(today, input.config.max_days_ahead);
  const firstOn = new Map<string, string>();
  const first = (date: string): string => {
    if (!firstOn.has(date)) firstOn.set(date, generateSlots({ date, config: input.config, duration_min: input.duration_min, now_local: input.now_local, booked: input.taken(date) })[0] || '');
    return firstOn.get(date)!;
  };
  const start = input.from > today ? input.from : today;
  const capped = addDays(start, DAYS_SPAN_MAX - 1);
  const end = [input.to, last, capped].sort()[0];
  const open: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (first(d)) open.push(d);
  let next: string | null = null;
  for (let d = today, n = 0; d <= last && n <= 366; d = addDays(d, 1), n++) { const f = first(d); if (f) { next = f; break; } }
  return { today, last, open, next };
}

// ═════════ validateBookingInput — the runtime gate for a public booking ═════════
// Mirrors lib/commercial.validateSubmission: caps every field, requires a reachable
// contact (email or phone), and validates the chosen slot shape. The route re-checks
// the slot is ACTUALLY open (recomputes generateSlots) and enforces the atomic no-
// double-book — this only shapes + sanitizes the request. Honeypot stays in the route.
export interface CleanBooking {
  type_id: string; slot_start: string; name: string; email: string; phone: string; note: string;
  /** Builder item 471: where to come, for a business that goes to its customers ('' otherwise). */
  address: string;
}
export function validateBookingInput(body: any):
  { ok: true; booking: CleanBooking } | { ok: false; error: string } {
  // Review Dec 13, L04 #5: the id goes into the database's filter, so it must be one. A "#" after a
  // real id once cut off the rest of the filter (the site, "not deleted", "active"), and a deleted,
  // switched-off or other business's service could be booked.
  const type_id = s(body?.type_id ?? body?.type, 40).toLowerCase();
  if (!UUID_RE.test(type_id)) return { ok: false, error: 'choose_service' };
  const slot_start = s(body?.slot_start ?? body?.slot, 20);
  if (!LOCAL_DT_RE.test(slot_start)) return { ok: false, error: 'bad_slot' };
  const name = s(body?.name, CAP.person);
  const email = s(body?.email, CAP.email).toLowerCase();
  const phone = s(body?.phone, CAP.phone);
  const note = s(body?.note ?? body?.message, CAP.note);
  const address = s(body?.address, CAP.address);   // builder item 471: where to come (required by the route when the business goes out)
  if (!name) return { ok: false, error: 'need_name' };
  if (!email && !phone) return { ok: false, error: 'need_contact' };
  if (email && !EMAIL_RE.test(email)) return { ok: false, error: 'bad_email' };
  return { ok: true, booking: { type_id, slot_start, name, email, phone, note, address } };
}
