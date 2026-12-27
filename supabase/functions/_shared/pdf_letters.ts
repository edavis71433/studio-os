// ── The letters a PDF can print (sales item 412) ─────────────────────────────────
// Every PDF here is set in the fonts all readers carry (Helvetica, Times), so no font travels in
// the file. Those hold the letters of Western Europe and a few signs ("WinAnsi"); anything else
// used to print as "?", so a signed agreement read "Signed by: Nguy?n Th? H?nh".
//   • a letter with an accent they lack prints as its plain letter: Nguyen Thi Hanh, Lukasz;
//   • a sign they lack prints as the nearest they have ("−" as "-", "✓" as "v", "₱5" as "PHP 5");
//   • emoji, right-to-left marks and other signs with no print of their own leave nothing behind;
//   • words in another alphabet (Armenian, Korean, Russian) can't be written: they print as
//     "(see note)", and leftOutNote() says once, in plain words, where to read them in full. A
//     spelling is never made up.
// Only what is printed changes. The words themselves, the page online and an agreement's
// fingerprint are never touched. Pure; loaded with the PDFs, not when the server starts.
import { PLAIN_LETTER } from './letters.ts';

/** Stands in the text for words the fonts can't write; it prints as SEE_NOTE. */
export const LEFT_OUT = '\ue000';
export const SEE_NOTE = '(see note)';

// WinAnsi's signs above 127 that differ from Latin-1, and their byte
const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
/** The byte the fonts hold for a letter or sign, or 0 when they have none. */
function byteOf(ch: string): number {
  const c = ch.codePointAt(0) || 0;
  if (c >= 32 && c <= 126) return c;
  return WIN_ANSI[ch] || (c > 0xa0 && c <= 0xff && c !== 0xad ? c : 0);
}

// "−:-" is a sign and what stands for it; a space comes between two pairs, and "_" is a space in one
const table = (pairs: string): Record<string, string> => Object.fromEntries(pairs.split(' ').map((p) => { const [sign, , ...rest] = [...p]; return [sign, rest.join('').replace('_', ' ')]; }));
// signs the fonts lack, as the nearest they have
const SIGNS = table('−:- ‐:- ‑:- ‒:- ―:— ′:\' ″:" ‵:\' ‛:‘ ‟:“ ʻ:‘ ʼ:’ ʾ:’ ʿ:‘ ʹ:\' ʺ:" 、:, 。:. 「:“ 」:” 『:“ 』:” 《:« 》:» 〈:‹ 〉:› ⁄:/ ∕:/ ∶:: '
  + '●:• ◦:• ▪:• ▫:• ■:• □:• ◆:• ◇:• ○:• ‣:• ⁃:• ►:• ▶:• ▸:• ➤:• ➢:• ❖:• ✦:• ✧:• ∙:· ⋅:· ・:· ☐:[_] ☑:[x] ☒:[x] ✓:v ✔:v √:v ✅:v ✗:× ✘:× ✕:× ✖:× ❌:× ❎:× ★:* ☆:* ⭐:* ✩:* ✪:* '
  + '\uf0b7:• \uf0a7:• \uf0d8:• \uf076:• \uf0fc:v '   // the bullets and the tick Word pastes
  + '→:-> ➔:-> ➜:-> ➡:-> ⇒:-> ←:<- ⬅:<- ⇐:<- ↔:<-> ⇔:<-> ≥:>= ≤:<= ≠:=/= ≈:~ μ:µ ẞ:SS');
// signs written as a word, set apart from the letters and numbers beside them
const WORDS = table('₱:PHP ₩:KRW ₫:VND ֏:AMD ₽:RUB ₹:INR ₪:ILS ₺:TRY ₴:UAH ₸:KZT ₾:GEL ₼:AZN ₦:NGN ₡:CRC ₲:PYG ₵:GHS ₭:LAK ₮:MNT ៛:KHR ฿:THB ₿:BTC ↑:up ↓:down');
const WORD_SIGN = `[${Object.keys(WORDS).join('')}]`;
const APART = new RegExp(`(?<=[\\p{L}\\p{N}])(?=${WORD_SIGN})|(?<=${WORD_SIGN})(?=[\\p{L}\\p{N}])|(?<=\\p{N})(?=[⅐-⅞↉])`, 'gu');
// an emoji, a flag's half, a music note: a picture with no words, which goes with the space it took
const PICTURE = /[\p{So}\p{Co}\p{Extended_Pictographic}\u{1f3fb}-\u{1f3ff}]/gu;
// both patterns start at the first of a run only: tried again from each of ten thousand blanks in a row, one took seconds
const GONE = '\ue001', GONES = /(?<![^\S\n])([^\S\n]*)(?:\ue001[\u200d\ufe0e\ufe0f\u20e3\u{e0020}-\u{e007f}]*([^\S\n]*))+/gu;
const POWER = /(?<![⁰¹²³⁴-⁹⁺⁻])[⁰¹²³⁴-⁹⁺⁻]*[⁰⁴-⁹⁺⁻][⁰¹²³⁴-⁹⁺⁻]*/g;
const RUN = /\ue000(?:[^\p{L}\p{N}\n()[\]{}\ue000]*\ue000)+/gu;
const SEEN = /[^\s\p{Cc}\p{Cf}\p{Cs}\p{M}\ufffd]/u;   // something a reader would see
const READY = /^[\n\x20-\x7e\u00a0-\u00ac\u00ae-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

/** One letter or sign as the fonts can print it, or LEFT_OUT. */
function one(ch: string): string {
  if (byteOf(ch) || ch === '\n' || ch === '\u00a0') return ch;
  if (ch === '\u202f' || ch === '\u2007') return '\u00a0';
  if (ch === '\t' || /\p{Zs}/u.test(ch)) return ' ';
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{M}\ufffd]/u.test(ch)) return '';   // no print of its own
  if (WORDS[ch] !== undefined) return WORDS[ch];
  if (SIGNS[ch] !== undefined) return SIGNS[ch];
  const low = ch.toLowerCase(), p = PLAIN_LETTER[low];
  if (p) return ch === low ? p : p.toUpperCase();
  // taken apart: "ễ" is an e with two accents, "№" an N and an o. What says "not" over a sign is no accent
  const apart = ch.normalize('NFKD');
  if (apart === ch || (apart.includes('\u0338') && !/\p{L}/u.test(ch))) return LEFT_OUT;
  let out = '';
  for (const c of apart) { const got = one(c); if (got.includes(LEFT_OUT)) return LEFT_OUT; out += got; }
  return out;
}

/** The words as the fonts can print them: only letters and signs they hold, "\n", and LEFT_OUT where words
 *  in another alphabet stood. A letter typed as one sign or as a letter and its accent comes out the same,
 *  and what is printed prints as itself. Pure. */
export function printed(s: unknown): string {
  const typed = String(s ?? '').normalize('NFC').replace(/\r\n?|[\u000b\u000c\u0085\u2028\u2029]/g, '\n');
  if (READY.test(typed)) return typed;
  let t = typed.replace(PICTURE, (c) => c === LEFT_OUT || byteOf(c) || SIGNS[c] || WORDS[c] || c.normalize('NFKD') !== c ? c : GONE).replace(GONES, (m, a, b, at, all) => {
    const before = all.slice(0, at), after = all.slice(at + m.length);
    if (!before || before.endsWith('\n') || !after || after.startsWith('\n') || /^[.,;:!?)\]]/.test(after)) return '';
    return a || b || (/[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(after)) ? ' ' : '';
  }).replace(POWER, (m) => '^' + m.normalize('NFKD')).replace(APART, ' ');
  t = [...t].map(one).join('')
    .replace(RUN, LEFT_OUT).replace(/[([{]\s*\ue000\s*[)\]}]/g, LEFT_OUT).replace(RUN, LEFT_OUT)
    .replace(/(?<=[\p{L}\p{N}])\ue000/gu, ` ${LEFT_OUT}`).replace(/\ue000(?=[\p{L}\p{N}])/gu, `${LEFT_OUT} `);
  return t.trim() || !SEEN.test(typed) ? t : LEFT_OUT;   // a line that was only an emoji is never an empty line
}
/** Are all its words written, none left out? Pure. */
export const canPrint = (s: unknown): boolean => !printed(s).includes(LEFT_OUT);
/** Does a letter of it lose an accent (or its own shape) in print? Pure. */
export const losesAccent = (s: unknown): boolean => [...String(s ?? '').normalize('NFC')].some((c) => /\p{L}/u.test(c) && !byteOf(c) && one(c) !== LEFT_OUT);
/** The letter for a business's mark: the first letter or number of its name, as a capital; '' when it can't be printed. Pure. */
export function markLetter(name: unknown): string {
  const first = (String(name ?? '').normalize('NFC').match(/[\p{L}\p{N}]/u) || [''])[0];
  const big = printed(first.toUpperCase());
  return canPrint(big) ? big.slice(0, 1) : '';
}

/** Printed words (see printed()) as the fonts' own bytes. Pure. */
export function printedBytes(p: string): number[] {
  const out: number[] = [];
  for (const ch of p) {
    if (ch === LEFT_OUT) for (const c of SEE_NOTE) out.push(c.charCodeAt(0));
    else out.push(ch === '\n' || ch === '\u00a0' ? 32 : byteOf(ch) || 32);
  }
  return out;
}

/** What a document says, once, when words in another alphabet were left out. `where` ends the sentence:
 *  "on the page online". Without it there is nowhere to send the reader. Pure. */
export const leftOutNote = (where = ''): string => 'Note: this PDF can’t show every alphabet. ' + (where
  ? `Where it says ${SEE_NOTE}, the name or words are in full ${where}.`
  : `${SEE_NOTE} stands for a name or words it can’t show.`);

// Advance widths (thousandths of the font size) for codes 32–126, from the
// standard Helvetica and Helvetica-Bold metrics.
const W_R = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// widths for the bytes above 127 that aren't as wide as their plain letter (an i with an accent is wider than an i)
const HIGH_W: Record<number, [number, number]> = {
  0x80: [556, 556], 0x82: [222, 278], 0x84: [333, 500], 0x85: [1000, 1000], 0x86: [556, 556], 0x87: [556, 556], 0x88: [333, 333], 0x89: [1000, 1000], 0x8a: [667, 667], 0x8b: [333, 333],
  0x8c: [1000, 1000], 0x8e: [611, 611], 0x91: [222, 278], 0x92: [222, 278], 0x93: [333, 500], 0x94: [333, 500], 0x95: [350, 350], 0x96: [556, 556], 0x97: [1000, 1000], 0x98: [333, 333], 0x99: [1000, 1000],
  0x9a: [500, 556], 0x9b: [333, 333], 0x9c: [944, 944], 0x9e: [500, 500], 0x9f: [667, 667],
  0xa0: [278, 278], 0xa1: [333, 333], 0xa2: [556, 556], 0xa3: [556, 556], 0xa5: [556, 556], 0xa6: [260, 280], 0xa7: [556, 556], 0xa8: [333, 333], 0xa9: [737, 737], 0xaa: [370, 370], 0xab: [556, 556], 0xac: [584, 584],
  0xae: [737, 737], 0xaf: [333, 333], 0xb0: [400, 400], 0xb1: [584, 584], 0xb2: [333, 333], 0xb3: [333, 333], 0xb4: [333, 333], 0xb5: [556, 611], 0xb6: [537, 556], 0xb7: [278, 278], 0xb8: [333, 333], 0xb9: [333, 333],
  0xba: [365, 365], 0xbb: [556, 556], 0xbc: [834, 834], 0xbd: [834, 834], 0xbe: [834, 834], 0xbf: [611, 611], 0xc6: [1000, 1000], 0xd0: [722, 722], 0xd7: [584, 584], 0xd8: [778, 778], 0xde: [667, 667],
  0xdf: [611, 611], 0xe6: [889, 889], 0xec: [278, 278], 0xed: [278, 278], 0xee: [278, 278], 0xef: [278, 278], 0xf0: [556, 611], 0xf7: [584, 584], 0xf8: [611, 611], 0xfe: [556, 611],
};
/** How wide Helvetica (or its bold) prints a byte, in thousandths of the font size. Pure. */
export function byteWidth(b: number, bold = false): number {
  const W = bold ? W_B : W_R;
  if (b >= 32 && b <= 126) return W[b - 32];
  const hw = HIGH_W[b];
  if (hw) return hw[bold ? 1 : 0];
  if (b >= 0xc0) {   // a letter with an accent: its plain letter's width
    const bc = String.fromCharCode(b).normalize('NFD').charCodeAt(0);
    if (bc >= 32 && bc <= 126) return W[bc - 32];
  }
  return 556;
}
