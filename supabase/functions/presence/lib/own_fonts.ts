// ── Builder item 554: a client's own brand font ─────────────────────────────────
// A studio that also does branding hands over a logo and a typeface. A site picks from the
// curated library (lib/fonts.ts), and now may add up to two families of its own: a name, the
// regular file and, if there is one, the bold, each a web font file (WOFF2, WOFF, TTF or OTF) of
// at most 2 MB, with a tick that the client holds a licence to use it on their website. The
// files are kept privately (lib/own_fonts_store.ts); a publish copies the ones the site's style
// names to the site at /fonts/own/, so a live site still loads nothing from anyone else, and the
// builder shows them through links that last an hour. A family is chosen like a library one:
// its css name starts the font tokens' stack (font_display, font_body).
//
// Pure: no I/O, no clock.

export type FontExt = 'woff2' | 'woff' | 'ttf' | 'otf';
export type FontWeight = '400' | '700';
export interface OwnFontFile { path: string; ext: FontExt }
/** One family of the site's own. `css` is the name the style's stack uses: the family's name and
 *  "Own", so it never meets a library family or a font on the visitor's device of the same name. */
export interface OwnFont { id: string; family: string; css: string; files: Partial<Record<FontWeight, OwnFontFile>> }

export const MAX_OWN_FONTS = 2;
export const MAX_FONT_BYTES = 2 * 1024 * 1024;
export const FONT_WEIGHTS: readonly FontWeight[] = ['400', '700'];
export const FONT_MIME: Record<FontExt, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
const FORMAT: Record<FontExt, string> = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };
/** The words a refusal and the upload box say. */
export const FONT_TYPE_WORDS = 'A web font file: WOFF2, WOFF, TTF or OTF, up to 2 MB.';

/** A family's name, as typed: letters, numbers and spaces, starting with a letter, 2 to 40 long; null if not. */
export function familyName(raw: unknown): string | null {
  const v = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return /^[A-Za-z][A-Za-z0-9 ]{1,39}$/.test(v) ? v : null;
}
export const cssName = (family: string) => `${family} Own`;

/** The kind of font a file is, from its first bytes; null for anything else. */
export function fontKind(b: Uint8Array): FontExt | null {
  if (b.length < 12) return null;
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'wOFF') return 'woff';
  if (tag === 'OTTO') return 'otf';
  if ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || tag === 'true') return 'ttf';
  return null;
}

const ID = /^[a-z0-9]{8,32}$/;
const PATH = /^fonts\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(woff2|woff|ttf|otf)$/;
/** The stored list, made safe: real families, their files only under fonts/<site>/, at most two. */
export function normalizeOwnFonts(raw: unknown): OwnFont[] {
  const out: OwnFont[] = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    if (!f || typeof f !== 'object' || out.length >= MAX_OWN_FONTS) continue;
    const id = String((f as { id?: unknown }).id ?? ''), family = familyName((f as { family?: unknown }).family);
    if (!ID.test(id) || !family || out.some((x) => x.id === id || x.family.toLowerCase() === family.toLowerCase())) continue;
    const files: OwnFont['files'] = {};
    const raws = (f as { files?: Record<string, unknown> }).files || {};
    for (const w of FONT_WEIGHTS) {
      const r = raws[w] as { path?: unknown; ext?: unknown } | undefined;
      const path = String(r?.path ?? ''), m = PATH.exec(path);
      if (m && m[1] === r?.ext) files[w] = { path, ext: m[1] as FontExt };
    }
    if (files['400'] || files['700']) out.push({ id, family, css: cssName(family), files });
  }
  return out;
}

/** The families of the site's own a style's font tokens name (by the first family in each stack). */
export function ownFontsIn(tokens: Record<string, unknown> | null | undefined, fonts: OwnFont[]): OwnFont[] {
  const out: OwnFont[] = [];
  for (const k of ['font_display', 'font_body']) {
    const first = String((tokens || {})[k] ?? '').split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
    const f = first && fonts.find((x) => x.css.toLowerCase() === first);
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
}

/** Where a published site keeps a family's file. */
export const sitePath = (f: OwnFont, w: FontWeight) => `fonts/own/${f.id}-${w}.${f.files[w]!.ext}`;
/** One @font-face rule per file, loading from the site's own copy (or, in the builder, from `src`). */
export function ownFontFaceCss(fonts: OwnFont[], src: (f: OwnFont, w: FontWeight) => string = (f, w) => `/${sitePath(f, w)}`): string {
  return fonts.flatMap((f) => FONT_WEIGHTS.filter((w) => f.files[w]).map((w) =>
    `@font-face{font-family:'${f.css}';src:url(${src(f, w)}) format('${FORMAT[f.files[w]!.ext]}');font-weight:${w};font-style:normal;font-display:swap}`)).join('');
}

/** Item 554: the pages carry the rules for the families of the site's own that its style names, beside
 *  the library's (lib/render.ts). Other sites' files come back as they were, the same object. */
export function injectOwnFonts(fileMap: Record<string, string | Uint8Array>, raw: unknown, tokens: Record<string, unknown> | null | undefined): Record<string, string | Uint8Array> {
  const named = ownFontsIn(tokens, normalizeOwnFonts(raw));
  if (!named.length) return fileMap;
  const tag = `<style id="presence-own-fonts">${ownFontFaceCss(named)}</style>`;
  const out: Record<string, string | Uint8Array> = {};
  for (const [path, body] of Object.entries(fileMap)) {
    out[path] = typeof body === 'string' && path.endsWith('.html') && body.includes('</head>') && !body.includes('id="presence-own-fonts"') ? body.replace('</head>', () => `${tag}</head>`) : body;
  }
  return out;
}
