// ── A letter without its accent (sales item 412, builder item 970) ───────────────
// "Nguyễn" as "Nguyen", "Łukasz" as "Lukasz": what a file's name, a PDF and an address fall back to.
// Most accents come off by taking the letter apart (NFKD); these are the letters that don't come apart.
// Another alphabet is left as it is: no spelling is ever made up for it. The pages have a copy in
// letters.js (ddsPlain, ddsAddress); tests/presence/letters_970_test.mjs holds the two together. Pure.
const PAIRS = 'đdðdłløoħhŧtŋnıiəeɛeɔoɓbɗdɖdƙkƴyƶzɣgɩiʋvɠgɲnɨiʉu';
export const PLAIN_LETTER: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };
for (let i = 0; i < PAIRS.length; i += 2) PLAIN_LETTER[PAIRS[i]] = PAIRS[i + 1];

/** The same words with every accent taken off, big letters still big. Pure. */
export function plainLetters(s: unknown): string {
  return String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x00-\x7f]/g, (c) => {
    const low = c.toLowerCase(), p = PLAIN_LETTER[low];
    return !p ? c : c === low ? p : p[0].toUpperCase() + p.slice(1);
  }).normalize('NFC');
}

/** What a search compares, the words and what was typed alike (builder item 973): small letters without their
 *  accents, one kind of apostrophe, and none of the marks Armenian puts inside a word (՛ ՜ ՞). Pure. */
export function bareLetters(s: unknown): string {
  return plainLetters(String(s ?? '').replace(/[‘’ʼ`´]/g, "'")).toLowerCase().replace(/[\u055b\u055c\u055e]/g, '');
}

/** A sign typed in a search is that sign, as on the pages: "jo@" is neither Joan nor Jo Smith. An apostrophe is any kind of it
 *  (O'Brien, O’Brien). The four that would end the brackets or the quotes stand for whatever is no letter and no number. */
const sign = (c: string): string => c === "'" ? "['‘’ʼ`´]" : /["\\\]^]/.test(c) ? '[^a-z0-9À-ɏḀ-ỿ]' : `[${c}]`;

let signs: Record<string, string> | null = null;
/** A name asked of the database with or without its accents, on either side ("jose" and José): a pattern for its `imatch`,
 *  between quotes for an or=(…). '' when nothing typed is from a to z: then the letters as typed are all there is. The
 *  first 18 letters are asked for, so an address never gets too long. Made on the first search (sales item 413). Pure. */
export function letterPattern(typed: unknown): string {
  if (!signs) {
    signs = {};   // each letter's signs, a run of them as its two ends: a → "À-Åà-åĀ-ą…"
    for (let i = 0xc0; i < 0x1f00; i++) {
      if (i === 0x250) i = 0x1e00;
      const c = String.fromCharCode(i), b = bareLetters(c), s = signs[b] || '';
      if (/^[a-z]{1,2}$/.test(b)) signs[b] = s && s.charCodeAt(s.length - 1) === i - 1 ? (s[s.length - 2] === '-' ? s.slice(0, -1) : s + '-') + c : s + c;
    }
  }
  const at = signs, q = bareLetters(typed).slice(0, 18).replace(/[\ud800-\udbff]$/, ''), one = (c: string) => at[c] ? `[${c}${at[c]}][\u0300-\u036f]*` : /[\p{L}\p{N} ]/u.test(c) ? c : sign(c);
  return /[a-z]/.test(q) ? '"' + q.replace(/ss|ae|oe|th|ij|dz|lj|nj|[^]/gu, (c) => c[1] && at[c] ? `(${one(c[0])}${one(c[1])}|[${at[c]}])` : one(c)) + '"' : '';
}

/** An address made of a name: "Niños y piñatas" gives "ninos-y-pinatas", at most `max` long. '' when the name
 *  has letters and none of them is from a to z ("Մեր մասին 2026"): whoever asks says what to do then. Pure. */
export function addressOf(name: unknown, max = 40): string {
  const words = String(name ?? '').replace(/['‘’ʼ`´]/g, '');
  const a = plainLetters(words).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '');
  return /[a-z]/.test(a) || !/\p{L}/u.test(words) ? a.slice(0, max).replace(/-$/, '') : '';
}
