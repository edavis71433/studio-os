// Builder item 968: a business whose name is its web address ("BurbankPipePros.example") had an opening headline wider than
// a phone, and the whole page slid sideways with it. When a headline holds a word that long, the headline is as wide as its
// column and its words shrink to it; where there's room they keep their size. Any other headline is drawn as it always was.
//
// How wide a word is comes from the font it is drawn in, letter by letter (lib/head_widths.ts). It was guessed until the
// second reading of Dec 27: the guess was too high for most fonts, so an ordinary name like "Golden Hour Photography" shrank
// though it fitted, and too low for a few, and for a look in capitals, so a word was cut before its last letter.
import { FONT_LIBRARY, headingFace } from './fonts.ts';
import { LETTERS, WIDTHS } from './head_widths.ts';

/** How a site draws its headline: the rows of lib/head_widths.ts its font may be, in the order of its list, the room between
 *  letters in ems (null: the site's own CSS sets it), whether it is in capitals, how much larger than usual its letters are, and
 *  whether those rows are its real font (not for one of the site's own, which nobody here has measured). `own`: the site's own
 *  CSS draws it, so it is left as it is. */
export interface HeadFace { rows: string[]; track: number | null; caps: boolean; scale: number; sure: boolean; own?: boolean }

/** Per design, as its own style sheet has it: the room between a headline's letters, and the fonts of a site that chose none. */
const DESIGN: Record<string, [track: number, fonts: string]> = {
  atelier: [-.01, 'Georgia'], aurora: [-.03, 'system-ui'], 'business-classic': [-.015, 'system-ui'], editorial: [-.01, 'Iowan Old Style,Georgia'],
  harbor: [-.015, 'system-ui'], meadow: [-.015, 'Palatino,Georgia'], 'restaurant-classic': [0, 'Georgia'], slate: [-.035, 'system-ui'],
};
/** The designs whose headline is heavier than bold. Only a system's own font has such a face; the rest draw their bold one. */
const HEAVY = new Set(['aurora', 'harbor', 'slate']);
/** The designs that name no font for their headings: they are drawn in the text's own, the one a studio picks under Body text. */
const AS_TEXT = new Set(['aurora', 'business-classic', 'harbor', 'slate']);
/** The fonts a visitor's device may have. Which one of a list it draws, only the device knows. Arial stands for every system's font but Apple's. */
const DEVICE: Array<[RegExp, string[]]> = [[/^georgia/, ['georgia']], [/^iowan/, ['iowan']], [/^palatino/, ['palatino']], [/^trebuchet/, ['trebuchet']], [/^avenir/, []],
  [/^(system-ui|-apple-system|segoe|roboto|helvetica|arial|sans-serif)/, ['system', 'arial']], [/^(courier|ui-monospace|monospace)/, ['ibm-plex-mono']]];   // every fixed-width face gives each letter .6 em

/** What a style sheet says beside its rules, where a brace or a star is only a sign: escapes, notes, words in quotes, addresses. */
const ASIDE = /\\(?:([0-9a-f]{1,6})\s?|([\s\S]))|\/\*[\s\S]*?(?:\*\/|$)|(["'])(?:\\[\s\S]|(?!\3)[^\\\n])*\3?|url\(\s*(?!["'\s])(?:\\[\s\S]|[^)\\])*\)?/gi;
const HEAD = /(?:^|[,\s>+~(])(?:h1|\.hero[\w-]*|\.(?:op-in|h[lc]-words)|body|html|:root|\*|main(?=\s*(?:,|$)))(?![\w-])/i, LETTERS_SET = /font(?!-smoothing)|letter-spacing|text-transform/i;
/** A rule inside another that is about the same element: @media, "&:hover", ".home &". */
const same = (says: string): boolean => /^\s*@(?:media|supports|container|layer|scope)/i.test(says) || says.split(',').some((one) => one.trim().split(/[\s>+~]+/).pop()!.includes('&'));
/** Whether a site's own CSS sets how its headline's letters look: their size, font, room or capitals. How wide a word is then, nobody
 *  here can know. Rule by rule, as a browser reads them, so the longest CSS is read at once. In doubt the answer is yes. */
function ownHead(css: string): boolean {
  const open = [true];   // the rules that are open here: is it about the headline? Outside them all "&" is the page
  const bare = css.replace(ASIDE, (a, hex, sign) => (a[0] !== '\\' ? ' ' : /[\w*-]/.exec(hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : sign)?.[0] || '_'));
  for (const [, says, end] of bare.matchAll(/([^{};]*)([{};]|$)/g)) {
    const here = open[open.length - 1];
    if (end === '{') open.push(HEAD.test(says) || (here && same(says)));
    else if (here && LETTERS_SET.test(says)) return true;
    else if (end === '}' && open.length > 1) open.pop();
  }
  return false;
}
/** The face a site's headline is drawn in, from its design, its style settings and how its home page opens. Pure. */
export function headFace(slug = '', tokens: Record<string, unknown> = {}, opening = '', ownCss = ''): HeadFace {
  const [track, usual] = DESIGN[slug] || [0, 'Georgia,system-ui'], weight = headingFace(slug, tokens);
  const list = (String(tokens.font_display ?? '').trim() || (AS_TEXT.has(slug) && String(tokens.font_body ?? '').trim()) || usual).split(',').map((f) => f.replace(/['"]/g, '').trim().toLowerCase());
  const lib = FONT_LIBRARY.find((f) => f.css.toLowerCase() === list[0]), known = list.map((f) => DEVICE.find(([re]) => re.test(f))?.[1]);
  const names = lib ? [lib.id] : known[0] ? [...new Set(known.flatMap((k) => k || []))] : [], sure = names.length > 0;
  const rows = (sure ? names : ['georgia', 'system', 'arial']).map((n) => `${n}-${lib && !lib.weights.includes(weight) ? lib.weights[0] : n === 'system' && weight === 700 && HEAVY.has(slug) ? 800 : weight}`).filter((r) => WIDTHS[r]);
  const caps = tokens.heading_case === 'upper', scale = Number(tokens.font_scale) || 1, spaced = /letter-spacing/.test(ownCss);
  return { rows, track: spaced ? null : caps ? .01 : opening === 'type' ? -.02 : track, caps, scale, sure: sure && !spaced && !/font-family/.test(ownCss), own: ownHead(ownCss) };
}

/** How wide one letter is, in ems. An accent takes no room of its own; a letter none of the faces has comes from another font. */
function wide(row: string, ch: string): number {
  for (const c of [ch, ch.normalize('NFD')[0]]) { const i = LETTERS.indexOf(c); if (i >= 0) return parseInt(WIDTHS[row].slice(i * 2, i * 2 + 2), 36) / 1000; }
  return /\p{M}|\p{Cf}/u.test(ch) ? 0 : /\p{Extended_Pictographic}/u.test(ch) ? 1.3 : /\p{Lu}/u.test(ch) ? .86 : /\p{L}/u.test(ch) ? .7 : 1;
}
/** A line may start after a space or a dash, and after any letter of the languages written without spaces. */
const BREAKS = /\s+|(?<=[-–—\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}])/u;
/** How wide the longest word is in the widest of these rows, in ems, rounded up. The letters' own widths, and 1.2% for the few pairs a font sets further apart. */
const longest = (t: string, face: HeadFace, rows: string[]): number => Math.ceil(100 * Math.max(0, ...t.split(BREAKS).flatMap((w) => rows.map((row) =>
  [...w].reduce((n, ch) => n + wide(row, ch) * 1.012 + (face.track ?? .02), 0))))) / 100;

/** How much room a name needs in the widest face its site may draw it in, in ems, for the phone's header (lib/site_shell.ts
 *  stackAt): `line` on one line, `two` on two, which is never less than its longest word. Pure. */
export function nameWidth(text: string, face: HeadFace = headFace()): { line: number; two: number } {
  const words = (face.caps ? text.toUpperCase() : text).trim().split(BREAKS).filter(Boolean);
  const of = (some: string[]) => Math.max(0, ...face.rows.map((row) => [...some.join(' ')].reduce((n, ch) => n + wide(row, ch) * 1.012 + (face.track ?? .02), 0)));
  const line = of(words), two = words.reduce((least, _, k) => (k ? Math.min(least, Math.max(of(words.slice(0, k)), of(words.slice(k)))) : least), line);
  return { line, two };
}

/** The narrowest column any opening gives its headline, in ems of the headline: 6.26 beside Editorial's photo, on a small
 *  tablet; 6.3 on a phone 320 wide. A headline whose words are no wider is left alone. */
const ROOM = 6.2;

/** A headline longer than this is drawn smaller in the newer openings (lib/template_openings.ts .op-long), and a first draft's
 *  longer words go under it instead (lib/new_site_answers.ts). */
export const LONG_HEADLINE = 60;

/** What a headline's tag needs, and its words: `<h1${on}>${words}</h1>`. `safe` is the text, already escaped.
 *  - The column beside a photo is still made wide enough for its longest word, as it was before, up to 700 px.
 *  - The words carry the room between their letters with them, or a headline half the size would keep a big one's and its letters touch.
 *  - Where a design names several fonts (Iowan Old Style on a Mac, Georgia elsewhere) the first one sets the size, so it isn't smaller
 *    there than it need be. A wider one may take 20 px of the page's margin, which is 24, and is drawn smaller beyond that. */
export function fitHeadline(text: string, safe: string, face: HeadFace = headFace()): { on: string; words: string } {
  if (face.own) return { on: ' style="overflow-wrap:normal"', words: safe };   // as it was before: a word counted too narrow would be cut inside, where it had its place
  const t = face.caps ? text.toUpperCase() : text, any = longest(t, face, face.rows), first = face.sure ? longest(t, face, face.rows.slice(0, 1)) : any;
  // the color panel's line is 13 figures long (lib/template_openings.ts), and a narrow hand's figures hold less than some words in capitals do
  const panel = 13 * Math.min(...face.rows.map((row) => wide(row, '0')));
  if (any * Math.max(1, face.scale) <= ROOM) return { on: any > panel ? ` style="--e:${any}em"` : '', words: safe };
  return {
    on: ` style="--e:${any}em;width:100%;min-width:min(100%,var(--e));container-type:inline-size;contain-intrinsic-inline-size:min(${any > first ? `max(${first}em,${any}em - 20px)` : `${any}em`},64vw,700px)"`,
    words: `<span style="display:block;${face.sure ? 'overflow-wrap:normal;' : ''}${face.track ? `letter-spacing:${face.track}em;` : ''}font-size:min(1em,calc(100cqw / ${first})${any > first ? `,calc((100cqw + 20px) / ${any})` : ''})">${safe}</span>`,
  };
}

/** Builder item 966, in a table's cell: every word stays whole, so only one longer than words are (an email or web address)
 *  is told where it may wrap: after an @, a dot, a slash, a dash or an underscore, and before a capital inside it, as in
 *  a business named by its web address (item 968). The words themselves never change. `longest` is what a line holds: 20
 *  letters in a cell or a button, more in a sentence, where a shorter one simply starts the next line. */
export const cellWords = (t: string, esc: (s: string) => string, longest = 20): string =>
  t.split(/(\s+)/).map((w) => (w.length > longest ? esc(w).replace(/([@./_-]|[a-z](?=[A-Z]))(?=.)/g, '$1<wbr>') : esc(w))).join('');
