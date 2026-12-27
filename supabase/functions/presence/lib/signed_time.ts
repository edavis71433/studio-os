// ── When an agreement was signed, in words: the one place that says it ──────────
// Pure. The page after signing said the reader's own time with no zone, the certificate and the
// emails said UTC, and the signatures a day alone, so one signature read as two times. Now every place prints these
// words: the studio's own time with its zone named, the same for everyone who opens it. Only how a time is shown: the
// stored moment and the agreement's text never change, and a copy already saved or sent is never drawn again.
//   "Dec 21, 2026, 4:12 PM Pacific time"
// No zone on file, or one nobody knows, is Pacific, as for every other day the studio is told (lib/day_in.ts): the
// parts an agreement is paid in are dated by that clock, and "signed on" must be the day they are counted from.
import { RECURRING_DEFAULT_TZ } from './recurring_invoices.ts';

const zoneOf = (tz: unknown): string => {
  const z = String(tz ?? '').trim();
  if (!z) return RECURRING_DEFAULT_TZ;
  try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return z; } catch { return RECURRING_DEFAULT_TZ; }
};
const NAMELESS = /^(?:Etc\/)?(?:UTC|UCT|GMT|Universal|Zulu)$/i;
const at = (t: number, zone: string) => new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t)).replace(/\s/g, ' ');
const nameIn = (t: number, zone: string, style: 'longGeneric' | 'long') => new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: style }).formatToParts(new Date(t)).find((p) => p.type === 'timeZoneName')?.value || zone;

/** The moment in the studio's zone, with the zone named. '' for no moment. Pure. */
export function signedWords(iso: unknown, tz?: string | null): string {
  const t = Date.parse(String(iso ?? ''));
  if (!Number.isFinite(t)) return '';
  const zone = zoneOf(tz), words = at(t, zone);
  if (NAMELESS.test(zone)) return words + ' UTC';
  // the hour that comes twice when the clocks go back names which one it was ("1:30 AM Pacific Daylight time")
  const twice = words === at(t - 3_600_000, zone) || words === at(t + 3_600_000, zone);
  return words + ' ' + nameIn(t, zone, twice ? 'long' : 'longGeneric').replace(/ Time$/, ' time');
}
/** The day it was signed, YYYY-MM-DD, by the same clock as the words. '' for no moment. Pure. */
export function signedOn(iso: unknown, tz?: string | null): string {
  const t = Date.parse(String(iso ?? ''));
  return Number.isFinite(t) ? new Intl.DateTimeFormat('en-CA', { timeZone: zoneOf(tz), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)) : '';
}
/** What a page needs to say it, beside the row's own signed_at; nothing for one not signed. Pure. */
export function signedFacts(c: { signed_at?: unknown; countersigned_at?: unknown } | null | undefined, tz?: string | null): { signed_words?: string; signed_on?: string; countersigned_words?: string } {
  if (!c?.signed_at) return {};
  return { signed_words: signedWords(c.signed_at, tz), signed_on: signedOn(c.signed_at, tz), ...(c.countersigned_at ? { countersigned_words: signedWords(c.countersigned_at, tz) } : {}) };
}
