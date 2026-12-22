// ── A letter without its accent (sales item 412, builder item 970) ───────────────
// "Nguyễn" as "Nguyen", "Łukasz" as "Lukasz": what a file's name, a PDF and an address fall back to.
// Most accents come off by taking the letter apart (NFKD); these are the letters that don't come apart.
// Another alphabet is left as it is: no spelling is ever made up for it. The pages have a copy in
// shell-kit.js (ddsPlain, ddsAddress); tests/presence/letters_970_test.mjs holds the two together. Pure.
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

/** An address made of a name: "Niños y piñatas" gives "ninos-y-pinatas", at most `max` long. '' when the name
 *  has letters and none of them is from a to z ("Մեր մասին 2026"): whoever asks says what to do then. Pure. */
export function addressOf(name: unknown, max = 40): string {
  const words = String(name ?? '').replace(/['‘’ʼ`´]/g, '');
  const a = plainLetters(words).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '');
  return /[a-z]/.test(a) || !/\p{L}/u.test(words) ? a.slice(0, max).replace(/-$/, '') : '';
}
