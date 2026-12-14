// ── Small words the reports and the coach print in front of a client (builder item 748) ──
// The full review of Dec 13 (report L02 #12) found "around 21th" on Google, "turns 1 year
// online on 2026-12-20" and "Summer starts 2027-06-21" in the coach. One ordinal and one
// plain date for every place that prints them. Pure, and imports nothing.

/** 1 → "1st", 2 → "2nd", 3 → "3rd", 11 → "11th", 21 → "21st", 112 → "112th". */
export function ordinal(n: number): string {
  const i = Math.trunc(Number(n) || 0);
  const t = Math.abs(i) % 100;
  const end = t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[Math.abs(i) % 10] || 'th';
  return `${i}${end}`;
}

/** Just the ending: "st", "nd", "rd" or "th". */
export const ordinalEnd = (n: number): string => ordinal(n).replace(/^-?\d+/, '');

/** A calendar day, "YYYY-MM-DD", as people say it: "Dec 20". The day is a date, not a
 *  moment, so no clock moves it. Anything else comes back as it was. */
export function plainDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return String(day || '');
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
