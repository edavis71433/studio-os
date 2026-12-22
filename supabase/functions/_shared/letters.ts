// ── A letter without its accent (sales item 412) ─────────────────────────────────
// "Nguyễn" as "Nguyen", "Łukasz" as "Lukasz": what a file's name and a PDF fall back to. Most
// accents come off by taking the letter apart (NFKD); these are the letters that don't come apart.
// Another alphabet is left as it is: no spelling is ever made up for it. Pure.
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
