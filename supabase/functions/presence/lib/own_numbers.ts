// ── The business's own phone numbers (builder item 911) ──
// The site's check, the owner's documents and the brand review each look for a phone number that isn't the business's.
// They compared every digit typed in Business details, so "(818) 555-0142 ext 7" and "+1 818 555 0142" matched no page
// that shows (818) 555-0142, and a number the app has a box for, the emergency line or a location's own, counted as a
// wrong one: a site that shows one number was told it shows two, for good. Both halves of the rule are here: which
// numbers are written, and which are the business's own. Pure.
import { dialNumber } from './phone_bar.ts';

/** A US or Canadian number in a line of words, with or without its 1 or +1. */
export const WRITTEN = /(?<!\d)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .\/-]{0,2}\d{3}[ .-]?\d{4}(?!\d)/g;

/** Every number written in a box or a line of words, by its last ten digits: first the one a Call link dials, which
 *  leaves out an extension and a country code's digits, then any other. Pure. */
export function numbersIn(raw: unknown): string[] {
  const s = String(raw ?? '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\u00a0/g, ' ');
  return [...new Set([dialNumber(s), ...(s.match(WRITTEN) || [])].map((n) => n.replace(/\D/g, '').slice(-10)).filter(Boolean))];
}

interface Boxes { identity?: { phone?: unknown; emergency_line?: unknown } | null; locations?: Array<{ phone?: unknown } | null | undefined> | null }
/** The numbers these details give as the business's own: the main one first, then the emergency line's and each
 *  location's, as each has a box of its own. Pure. */
export const ownNumbers = (...details: Array<Boxes | null | undefined>): string[] =>
  [...new Set(details.flatMap((c) => [c?.identity?.phone, c?.identity?.emergency_line, ...(c?.locations || []).map((l) => l?.phone)]).flatMap(numbersIn))];
