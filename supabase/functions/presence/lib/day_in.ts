// ── A moment's day, on the clock of the business it is about (builder item 735) ──
// The server's own day is London's: from 4 PM in Burbank (5 in summer) it is already tomorrow there. A day cut from a
// moment's text, or worded in UTC, was tomorrow's every evening: a to-do due that day read "Overdue", and a site put in
// the Trash on the 21st was written to its owner as the 22nd. These say the day where the business is. Pure: the zone
// comes from lib/studio_clock.ts (studioZone, or studioDay for "today"). No zone, or one nobody knows, is Pacific.
// tests/presence/london_clock_test.mjs refuses a new cut on London's clock; the ones that are right are listed there.
import { localClock, RECURRING_DEFAULT_TZ } from './recurring_invoices.ts';

const PLAIN_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day (YYYY-MM-DD) a moment falls on in `tz`. A plain day is itself; '' when it isn't a moment. */
export function dayIn(iso: unknown, tz?: string | null): string {
  const s = String(iso ?? '');
  if (PLAIN_DAY.test(s)) return s;
  const t = Date.parse(s);
  return Number.isFinite(t) ? localClock(tz, t).ymd : '';
}

/** The same day in words: "Dec 21", or what `o` asks for. '' when it isn't a moment. */
export function dayWords(iso: unknown, tz?: string | null, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  const d = dayIn(iso, tz);
  return d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }) : '';
}
/** "December 21, 2026", for a letter or a file. */
export const LONG_DAY: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', year: 'numeric' };

/** "2026-12-21 18:05": a moment on the clock in `tz`, for a spreadsheet. A plain day is itself; '' when it isn't a moment. */
export function clockIn(iso: unknown, tz?: string | null): string {
  const s = String(iso ?? '');
  if (PLAIN_DAY.test(s)) return s;
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return '';
  const f = (zone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t));
  try { return f(String(tz || '') || RECURRING_DEFAULT_TZ); } catch { return f(RECURRING_DEFAULT_TZ); }
}
/** "Pacific Time": the clock's own name, said once beside times like those. */
export function zoneWords(tz?: string | null): string {
  const f = (zone: string) => new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || zone;
  try { return f(String(tz || '') || RECURRING_DEFAULT_TZ); } catch { return f(RECURRING_DEFAULT_TZ); }
}
