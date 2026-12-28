// ── A way to reach a business, found in words (builder items 1190 and 1205) ─────────────────
// What one business wrote about itself is copied for another one: the voice (lib/kits.ts leaves
// lines with one behind) and the words of pages, services, questions and set-up (lib/copied_words.ts
// names the places that still hold one first, before a publish). Pure.
const digitsOf = (v: unknown) => String(v ?? '').replace(/\D/g, '');
/** The first word of a street that says which it is: "olive" of "E. Olive Ave" and of "East Olive Avenue". */
const streetWord = (v: string) => v.split(/[^\p{L}\p{N}]+/u).find((w) => w.length > 2 && !/^(?:north|south)?(?:east|west)?$/i.test(w));
/** A web address as it stays the same however it is written. */
export const sameWeb = (m: string): string => m.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[^\p{L}\p{N}]+$/u, '');
// each kind, and what makes two of them the same one however they are written. Every run of characters has an end ({1,64}, not +):
// one long line without a space would be read again from each of its characters
const CONTACT: Array<[RegExp, (found: string) => string]> = [
  // an email
  [/[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}/, (m) => m.toLowerCase().replace(/^[^\p{L}\p{N}]+|[?].*$|[^\p{L}\p{N}]+$/gu, '')],
  // a web address
  [/(?:https?:\/\/|\bwww\.)\S+|\b[\w-]{1,63}\.(?:com|net|org|co|biz|info|us|io|shop|store|site|online)\b/i, sameWeb],
  // a phone number: its last seven digits, which people also write alone
  [/\+\d[\d\s().\u00b7\u2022-]{5,24}\d|(?<!\d)(?:\(?[2-9]\d\d\)?[\s.\/\u00b7\u2022\u2010-\u2015-]*)?[2-9]\d\d[\s.\u00b7\u2022\u2010-\u2015-]*\d{4}(?!\d)/, (m) => digitsOf(m).slice(-7)],
  // a street, a PO box: its number and a word of its street; "a 10 minute drive" is none
  [/\b\d{1,6}[a-z]?\s+(?!(?:min(?:ute)?|mile|hour|day|week|year)s?\b)(?:[\p{L}\p{N}.'’-]{1,40}\s+){1,4}(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|way|ct|court|pl|place|pkwy|parkway|hwy|highway|ter|terrace|cir|circle|sq|square)\b|\bp\.?\s?o\.?\s+box\s+\d+/iu, (m) => { const t = m.toLowerCase(); return /^\d/.test(t) ? `${/^\w+/.exec(t)} ${streetWord(t.replace(/^\w+\s+/, '')) || t.replace(/^\w+\s+/, '')}` : `box ${digitsOf(t)}`; }],
  // CA 91502
  [/\b[A-Z]{2}\s+\d{5}\b/, (m) => digitsOf(m)],
];
/** Each way to reach somebody in a line, as one word that stays the same however it is written there. Pure. */
export function waysIn(line: string): string[] {
  const out: string[] = [];
  let rest = line;
  // one kind after the other, each taken out when found: the end of an email isn't a web address too
  for (const [re, same] of CONTACT) rest = rest.replace(new RegExp(re.source, `${re.flags}g`), (m) => { out.push(same(m)); return ' '; });
  return out.filter(Boolean);
}
// where one sentence ends: not after the dot of "P.O. Box", "12 Main St. Suite 4" or "275 E. Olive"
export const SENTENCE = /(?<=[.!?])(?<!(?<!\p{L})(?:p\.\s?o|st|ave|blvd|rd|dr|ln|ct|pl|hwy|no|mr|mrs|ms|[nsew])\.)\s+/iu;
/** The business's own phone numbers, street and ZIP code, as its details hold them. */
export interface OwnPlace { phones?: unknown[]; street?: unknown; zip?: unknown }
/** 275 E Olive Ave, written as "275 Olive" too: its number and a word of its street. Null without a street. */
function streetOf(own: OwnPlace, tail = ''): RegExp | null {
  const [, house, street] = /^\s*(\d+[a-z]?)\s+(.*)$/i.exec(String(own.street ?? '')) || [];
  const word = street && streetWord(street);
  return word ? new RegExp(`(?<![\\p{L}\\p{N}])${house}\\s+(?:\\S+\\s+)?${word}(?![\\p{L}\\p{N}])${tail}`, 'iu') : null;
}
/** Does a line hold a way to reach the business? `own`: its own details, found however they are written. Pure. */
export function reachesThem(line: string, own: OwnPlace = {}): boolean {
  if (CONTACT.some(([re]) => re.test(line))) return true;
  const typed = digitsOf(line);
  if ((own.phones || []).some((p) => digitsOf(p).length >= 7 && typed.includes(digitsOf(p).slice(-7)))) return true;
  if (streetOf(own)?.test(line)) return true;
  const zip = String(own.zip ?? '').trim();
  return /^\d{5}/.test(zip) && new RegExp(`(?<!\\d)${zip.slice(0, 5)}(?!\\d)`).test(line);
}
/** A line without this business's own email, phone numbers, street and ZIP code, however they are written: what is
 *  left of a copied line may still reach somebody else. Pure. */
export function withoutOwn(line: string, own: OwnPlace & { emails?: unknown[] }): string {
  let rest = line;
  for (const e of own.emails || []) if (/@/.test(String(e ?? ''))) rest = rest.replace(new RegExp(String(e).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  for (const p of own.phones || []) {
    const d = digitsOf(p);
    // the whole number first, then the seven digits people also write alone
    for (const n of [d.slice(-10), d.slice(-7)]) if (n.length >= 7) rest = rest.replace(new RegExp(`(?<!\\d)(?:\\+?1\\D{0,3})?\\(?${n.split('').join('\\D{0,3}')}(?!\\d)`, 'g'), ' ');
  }
  const street = streetOf(own, '[^,;\\d]*');
  if (street) rest = rest.replace(street, ' ');
  const zip = String(own.zip ?? '').trim().slice(0, 5);
  return /^\d{5}$/.test(zip) ? rest.replace(new RegExp(`(?<!\\d)${zip}(?:-\\d{4})?(?!\\d)`, 'g'), ' ') : rest;
}
