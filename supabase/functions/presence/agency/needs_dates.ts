// ── The dates and windows Home's Needs you shares with Sites and Health (round ten, home-r10) ──
// They lived in agency/needs_you.ts, which made Sites and the health round load the whole list builder
// (66 kB) at every wake for three small helpers. Now the list builder loads when Home's list is asked for
// (agency/routes.ts), and these stay small. needs_you.ts re-exports them, so nothing that imported them
// from there changes. Pure.
import { todayIn } from '../lib/special_dates.ts';

export const DOMAIN_SOON_DAYS = 30;
/** item 134: Home asks when a padlock ends within this, or has been stuck this long (lib/domain_health.ts) */
export const PADLOCK_SOON_DAYS = 14, PADLOCK_STUCK_HOURS = 24;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ymdOf = (s: unknown): string | null => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? '')); return m ? m[0] : null; };
/** Builder item 853: the day a moment falls on where the reader is. `tzo` is their page's getTimezoneOffset(), the minutes
 *  they are behind London (480 in Burbank in winter). Without it, London's day, as an older page gets; a plain date has
 *  no hour, so no clock moves it. Pure. */
export function dayFor(s: unknown, tzo?: number | null): string | null {
  const raw = String(s ?? ''), at = typeof tzo === 'number' && /^\d{4}-\d{2}-\d{2}T\d/.test(raw) ? Date.parse(raw) : NaN;
  return Number.isNaN(at) ? ymdOf(raw) : new Date(at - (tzo as number) * 60_000).toISOString().slice(0, 10);
}
const utcDay = (ymd: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd)!; return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
/** whole days from a → b (y-m-d text, UTC); null when either is not a date */
export function daysBetween(a: unknown, b: unknown): number | null {
  const x = ymdOf(a), y = ymdOf(b);
  if (!x || !y) return null;
  return Math.round((utcDay(y) - utcDay(x)) / 86400000);
}
/** Builder item 860: the day a domain (or its padlock) ends and the whole days left, both on one calendar: the studio's own,
 *  Pacific when it has none. The day was read here and the days counted from London's, so from 4 PM in Burbank "Jan 4"
 *  sat beside "In 13 days" on Dec 21. Null when there's no date. Pure. */
export function endOn(at: unknown, nowIso: string, zone?: string | null): { on: string; days: number } | null {
  const on = todayIn(String(at ?? ''), zone), days = daysBetween(todayIn(nowIso, zone), on);
  return days === null ? null : { on, days };
}
/** The same count for a reminder, a card or a line on Health: below zero once its moment has passed, that same day too, for
 *  it no longer works. Null when there's no date. Pure. */
export function daysLeft(at: unknown, nowIso: string, zone?: string | null): number | null {
  const e = endOn(at, nowIso, zone);
  return !e ? null : Date.parse(String(at)) < Date.parse(nowIso) ? Math.min(e.days, -1) : e.days;
}
/** "Nov 3". Builder item 650: a moment, not a plain calendar date, is dated on the studio's clock,
 *  Pacific unless a zone is given, as Domains dates it: example.com's renewal at 4 AM UTC on Aug 13
 *  read "Aug 13" here and "Aug 12" there. A date with no time, like an invoice's due date, stays. */
export function shortDate(s: unknown, tz = 'America/Los_Angeles'): string {
  const raw = String(s ?? '');
  let y = ymdOf(raw); if (!y) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d/.test(raw) && !Number.isNaN(Date.parse(raw))) {
    try { y = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(raw)); } catch { /* an unknown zone keeps the written day */ }
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(y)!;
  return `${MONTHS[+m[2] - 1]} ${+m[3]}`;
}
