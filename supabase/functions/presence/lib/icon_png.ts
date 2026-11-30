// ── favicon.ico and the phone's home-screen icon, drawn at publish (builder item 528) ──────
// Nov 29 2026 whole-product check (site features, gap 9): a publish wrote one icon, favicon.svg,
// a letter in a coloured square. Anything that asks a site for /favicon.ico (older Safari, some
// link previews, bookmark and password tools) got the host's own logo, since there was no such
// file; and a phone saving the site to its home screen had no icon unless the owner picked one.
// Now every publish writes favicon.ico (16, 32 and 48 pixels) and apple-touch-icon.png (180
// pixels, a full square: the phone rounds its corners itself), drawn from the site's own letter
// icon, colours and all, or from the owner's own picture when it is a PNG (lib/icon_files.ts).
//
// Pure, and needs nothing from outside: the letter's outline comes from lib/icon_glyphs.ts, it
// is filled with smooth edges row by row, and the PNG and ICO files are written here, squeezed
// with the runtime's own deflate.
import { SANS_GLYPHS, SERIF_GLYPHS, type GlyphSet } from './icon_glyphs.ts';
import { crc32 } from './zip_csv.ts';

export interface IconSpec {
  bg: [number, number, number];
  rx: number;                 // corner radius, in the icon's 64-unit box
  ring: { color: [number, number, number]; inset: number; width: number; rx: number } | null;
  ink: [number, number, number];
  letter: string;
  serif: boolean;
  fontSize: number;           // in the 64-unit box
  baseline: number;           // in the 64-unit box
}

const hex = (h: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h || '').trim());
  if (!m) return null;
  const s = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};
const attrOf = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1] ?? '';
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** What the template's letter icon draws, read from its favicon.svg (after the site's accent was
 *  put on it): the square's colour and corners, Slate's ring, the letter, its colour and kind of
 *  type. Null when it isn't one of the templates' letter icons. Pure. */
export function iconSpecFromSvg(svg: string): IconSpec | null {
  const s = String(svg || '');
  const rects = [...s.matchAll(/<rect\b[^>]*>/gi)].map((m) => m[0]);
  const text = /<text\b([^>]*)>([^<]*)<\/text>/i.exec(s);
  const first = rects[0];
  const bg = first ? hex(attrOf(first, 'fill')) : null;
  if (!bg || !text) return null;
  const ringTag = rects.find((r) => attrOf(r, 'fill') === 'none' && attrOf(r, 'stroke'));
  const ringColor = ringTag ? hex(attrOf(ringTag, 'stroke')) : null;
  const ink = hex(attrOf(text[1], 'fill')) || [255, 255, 255];
  const fam = attrOf(text[1], 'font-family').toLowerCase();
  return {
    bg, rx: Number(attrOf(first, 'rx')) || 0,
    ring: ringTag && ringColor ? { color: ringColor, inset: Number(attrOf(ringTag, 'x')) || 0, width: Number(attrOf(ringTag, 'stroke-width')) || 1, rx: Number(attrOf(ringTag, 'rx')) || 0 } : null,
    ink, letter: unescape(text[2]).trim().slice(0, 2),
    serif: /georgia|serif/.test(fam) && !/sans-serif/.test(fam),
    fontSize: Number(attrOf(text[1], 'font-size')) || 34, baseline: Number(attrOf(text[1], 'y')) || 44,
  };
}

/** The outline to draw for a letter: itself, or the letter under its accent (É is E); none for
 *  one the set doesn't have (the square is drawn alone). Pure. */
export function glyphFor(letter: string, set: GlyphSet): [number, string] | null {
  const ch = String(letter || '').toUpperCase().charAt(0);
  if (set.glyphs[ch]) return set.glyphs[ch];
  const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return set.glyphs[plain] || null;
}

type Pt = [number, number];
/** An outline's path (M, L, H, V, Q and Z, as fontTools writes them) as closed lines, each curve
 *  cut into short straight pieces, through `map` (font units to pixels). Pure. */
export function outlineEdges(d: string, map: (x: number, y: number) => Pt, pieces = 10): Pt[][] {
  const toks = String(d).match(/[MLHVQZ]|-?\d+(?:\.\d+)?/gi) || [];
  const out: Pt[][] = [];
  let cur: Pt[] = [], x = 0, y = 0, sx = 0, sy = 0, cmd = '', i = 0;
  const num = () => Number(toks[i++]);
  const close = () => { if (cur.length > 2) out.push(cur); cur = []; };
  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++].toUpperCase();
    if (cmd === 'Z') { close(); x = sx; y = sy; continue; }
    if (cmd === 'M') { close(); x = num(); y = num(); sx = x; sy = y; cur.push(map(x, y)); cmd = 'L'; continue; }
    if (cmd === 'L') { x = num(); y = num(); cur.push(map(x, y)); continue; }
    if (cmd === 'H') { x = num(); cur.push(map(x, y)); continue; }
    if (cmd === 'V') { y = num(); cur.push(map(x, y)); continue; }
    if (cmd === 'Q') {
      const cx = num(), cy = num(), ex = num(), ey = num();
      for (let k = 1; k <= pieces; k++) { const t = k / pieces, u = 1 - t; cur.push(map(u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey)); }
      x = ex; y = ey; continue;
    }
    i++;   // a stray token: skipped
  }
  close();
  return out;
}

/** How much of each pixel the closed lines cover (0 to 1), by the non-zero rule, with smooth
 *  edges: five rows a pixel, each crossing measured exactly along the row. Pure. */
export function coverage(contours: Pt[][], size: number): Float32Array {
  const cov = new Float32Array(size * size);
  const edges: Array<[number, number, number, number, number]> = [];
  for (const c of contours) for (let k = 0; k < c.length; k++) {
    const [x0, y0] = c[k], [x1, y1] = c[(k + 1) % c.length];
    if (y0 !== y1) edges.push(y0 < y1 ? [x0, y0, x1, y1, 1] : [x1, y1, x0, y0, -1]);
  }
  const SUB = 5;
  for (let row = 0; row < size; row++) {
    for (let j = 0; j < SUB; j++) {
      const y = row + (j + 0.5) / SUB;
      const xs: Array<[number, number]> = [];
      for (const [x0, y0, x1, y1, w] of edges) if (y >= y0 && y < y1) xs.push([x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), w]);
      if (xs.length < 2) continue;
      xs.sort((a, b) => a[0] - b[0]);
      let wind = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        wind += xs[k][1];
        if (!wind) continue;
        const a = Math.max(0, xs[k][0]), b = Math.min(size, xs[k + 1][0]);
        for (let px = Math.floor(a); px < b && px < size; px++) {
          const part = Math.min(b, px + 1) - Math.max(a, px);
          if (part > 0) cov[row * size + px] += part / SUB;
        }
      }
    }
  }
  for (let k = 0; k < cov.length; k++) if (cov[k] > 1) cov[k] = 1;
  return cov;
}

// how much of a pixel a rounded square covers, from its signed distance, with a one-pixel soft edge
const roundRectCover = (px: number, py: number, x0: number, y0: number, x1: number, y1: number, r: number) => {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2 - r, hh = (y1 - y0) / 2 - r;
  const qx = Math.abs(px - cx) - hw, qy = Math.abs(py - cy) - hh;
  const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return Math.max(0, Math.min(1, 0.5 - d));
};

/** The icon at one size, as RGBA pixels: the square (with its rounded corners, or, for the phone,
 *  `full` to the edges with none: the phone rounds them itself), Slate's ring, then the letter.
 *  Pure. */
export function drawIcon(spec: IconSpec, size: number, full = false): Uint8Array {
  const k = size / 64;
  const set = spec.serif ? SERIF_GLYPHS : SANS_GLYPHS;
  const g = glyphFor(spec.letter, set);
  let ink: Float32Array | null = null;
  if (g) {
    const em = spec.fontSize * k, scale = em / 1000;
    const x0 = 32 * k - (g[0] * scale) / 2, base = spec.baseline * k;
    ink = coverage(outlineEdges(g[1], (x, y) => [x0 + x * scale, base - y * scale], size >= 64 ? 12 : 6), size);
  }
  const out = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const cx = px + 0.5, cy = py + 0.5;
    const a0 = full ? 1 : roundRectCover(cx, cy, 0, 0, size, size, spec.rx * k);
    let [r, gg, b] = spec.bg;
    const mix = (c: [number, number, number], t: number) => { r += (c[0] - r) * t; gg += (c[1] - gg) * t; b += (c[2] - b) * t; };
    if (spec.ring) {
      const ins = spec.ring.inset * k, hw = (spec.ring.width * k) / 2, rr = spec.ring.rx * k;
      const outer = roundRectCover(cx, cy, ins - hw, ins - hw, size - ins + hw, size - ins + hw, rr + hw);
      const inner = roundRectCover(cx, cy, ins + hw, ins + hw, size - ins - hw, size - ins - hw, Math.max(0, rr - hw));
      mix(spec.ring.color, Math.max(0, outer - inner));
    }
    if (ink) mix(spec.ink, ink[py * size + px]);
    const o = (py * size + px) * 4;
    out[o] = Math.round(r); out[o + 1] = Math.round(gg); out[o + 2] = Math.round(b); out[o + 3] = Math.round(a0 * 255);
  }
  return out;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');   // zlib's own wrapping, as PNG wants it
  const copy = new Uint8Array(bytes.length); copy.set(bytes);   // a plain ArrayBuffer behind it, as Blob wants
  const stream = new Blob([copy.buffer]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = new TextEncoder().encode(type);
  const body = new Uint8Array(t.length + data.length); body.set(t); body.set(data, t.length);
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length)); out.set(body, 4); out.set(u32(crc32(body)), 8 + data.length);
  return out;
}
/** RGBA pixels as a PNG file (8 bits a channel, no filter). */
export async function encodePng(width: number, height: number, rgba: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const ihdr = new Uint8Array([...u32(width), ...u32(height), 8, 6, 0, 0, 0]);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** PNG pictures in one .ico file (the kind every browser since 2007 reads). */
export function encodeIco(images: Array<{ size: number; png: Uint8Array }>): Uint8Array {
  const head = 6 + 16 * images.length;
  const total = head + images.reduce((n, i) => n + i.png.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(0, 0, true); v.setUint16(2, 1, true); v.setUint16(4, images.length, true);
  let at = head;
  images.forEach((im, n) => {
    const e = 6 + 16 * n;
    out[e] = im.size >= 256 ? 0 : im.size; out[e + 1] = im.size >= 256 ? 0 : im.size; out[e + 2] = 0; out[e + 3] = 0;
    v.setUint16(e + 4, 1, true); v.setUint16(e + 6, 32, true); v.setUint32(e + 8, im.png.length, true); v.setUint32(e + 12, at, true);
    out.set(im.png, at); at += im.png.length;
  });
  return out;
}
/** Is this a PNG file? (its first eight bytes) */
export const isPng = (b: Uint8Array | null | undefined) => !!b && b.length > 8 && b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71;

/** The two files, from the letter icon's favicon.svg: favicon.ico with 16, 32 and 48 pixel
 *  pictures, and the 180 pixel home-screen icon. Null when the SVG isn't a letter icon. */
export async function letterIconFiles(svg: string): Promise<{ ico: Uint8Array; touch: Uint8Array } | null> {
  const spec = iconSpecFromSvg(svg);
  if (!spec) return null;
  const sizes = [16, 32, 48];
  const pngs = await Promise.all(sizes.map((s) => encodePng(s, s, drawIcon(spec, s))));
  return { ico: encodeIco(sizes.map((size, i) => ({ size, png: pngs[i] }))), touch: await encodePng(180, 180, drawIcon(spec, 180, true)) };
}
