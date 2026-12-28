// How wide each letter is in every face a site's headings can be drawn in (builder item 968), written to
// supabase/functions/presence/lib/head_widths.ts, which lib/head_fit.ts adds up.
//
//   node scripts/font-widths.mjs            write the table again from fonts/library (after a font is added or changed)
//   node scripts/font-widths.mjs --check    only say whether it still matches the font files
//   node scripts/font-widths.mjs --device   on a Mac: measure the visitor's own fonts again too (Georgia, the system's)
//
// A library font's widths are read from its file. A site without one is drawn in the first of its design's list that the
// visitor's device has; those fonts are measured in a browser, once, and kept.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
const ROOT = new URL('../', import.meta.url), OUT = new URL('supabase/functions/presence/lib/head_widths.ts', ROOT), DIR = new URL('fonts/library/', ROOT);
const LETTERS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') + '‘’“”–—…·ßæøœÆØŒ';
const pack = (list) => list.map((w) => Math.min(1295, Math.round(w * 1000)).toString(36).padStart(2, '0')).join('');

/** The tables of a woff2 file that hold a letter's width. Only the outlines (glyf, loca) come changed in these files; a file whose
 *  widths do too is refused rather than misread. */
function widthsOf(file) {
  const b = new Uint8Array(readFileSync(file)), v = new DataView(b.buffer, b.byteOffset, b.length);
  if (v.getUint32(0) !== 0x774f4632) throw new Error(`${file} is no woff2 file`);
  const KNOWN = ['cmap', 'head', 'hhea', 'hmtx']; let at = 48;
  const size = () => { for (let x = 0, i = 0; i < 5; i++) { const c = b[at++]; x = x * 128 + (c & 127); if (!(c & 128)) return x; } throw new Error('a length that never ends'); };
  const list = [];
  for (let i = 0; i < v.getUint16(12); i++) {
    const f = b[at++], n = f & 63, how = f >> 6, tag = n === 63 ? String.fromCharCode(...b.subarray(at, at += 4)) : KNOWN[n] || `#${n}`, plain = size();
    list.push([tag, how, (n === 10 || n === 11 ? how !== 3 : how !== 0) ? size() : plain]);
  }
  const all = brotliDecompressSync(b.subarray(at, at + v.getUint32(20))), t = {};
  let o = 0;
  for (const [tag, how, len] of list) { if (KNOWN.includes(tag)) { if (how) throw new Error(`${file}: ${tag} is packed in a way this doesn't read`); t[tag] = new DataView(all.buffer, all.byteOffset + o, len); } o += len; }
  const em = t.head.getUint16(18), wide = t.hhea.getUint16(34), c = t.cmap;
  const map = Array.from({ length: c.getUint16(2) }, (_, i) => c.getUint32(8 + i * 8)).find((p) => c.getUint16(p) === 4);
  if (map === undefined) throw new Error(`${file} has no plain letter map`);
  const half = c.getUint16(map + 6), glyph = (code) => {
    for (let i = 0; i < half; i += 2) {
      if (c.getUint16(map + 14 + i) < code) continue;
      const from = c.getUint16(map + 16 + half + i), add = c.getUint16(map + 16 + half * 2 + i), spot = map + 16 + half * 3 + i, far = c.getUint16(spot);
      if (from > code) return 0;
      const g = far ? c.getUint16(spot + far + (code - from) * 2) : code;
      return g || !far ? (g + add) & 0xffff : 0;
    }
    return 0;
  };
  return [...LETTERS].map((ch) => { const g = glyph(ch.codePointAt(0)); return g ? t.hmtx.getUint16(Math.min(g, wide - 1) * 4) / em : null; });
}

// each at the weight the designs set their headings in: 700 stands for 600 and 700, 400 for 400 and 500
const DEVICE = {
  'georgia-400': [['Georgia', 400]], 'georgia-700': [['Georgia', 700]], 'iowan-700': [['"Iowan Old Style"', 700]], 'palatino-700': [['Palatino', 700]],
  'system-400': [['system-ui', 500]], 'system-700': [['system-ui', 700]], 'system-800': [['system-ui', 800]], 'arial-400': [['Arial', 400]], 'arial-700': [['Arial', 700]],
  'trebuchet-400': [['"Trebuchet MS"', 400]], 'trebuchet-700': [['"Trebuchet MS"', 700]],
};
async function deviceRows() {
  const { webkit } = await import('@playwright/test'), browser = await webkit.launch(), page = await browser.newPage(), out = {};
  for (const [row, fonts] of Object.entries(DEVICE)) out[row] = await page.evaluate(([fonts, letters]) => letters.map((ch) => Math.max(...fonts.flatMap(([family, weight]) => [34, 70].map((px) => {
    const s = document.createElement('span'); s.style.cssText = `position:absolute;white-space:pre;font:${weight} ${px}px ${family}`; s.textContent = ch.repeat(10); document.body.append(s);
    const w = s.getBoundingClientRect().width / px / 10; s.remove(); return w;
  })))), [fonts, [...LETTERS]]);
  await browser.close();
  return out;
}

const before = (() => { try { return readFileSync(OUT, 'utf8'); } catch { return ''; } })();
const kept = Object.fromEntries([...before.matchAll(new RegExp(`'(${Object.keys(DEVICE).join('|')})': '([0-9a-z]+)'`, 'g'))].map((m) => [m[1], m[2]]));
const device = process.argv.includes('--device') || Object.keys(kept).length < Object.keys(DEVICE).length ? Object.fromEntries(Object.entries(await deviceRows()).map(([k, l]) => [k, pack(l)])) : kept;
const rows = Object.fromEntries(readdirSync(DIR).filter((f) => f.endsWith('.woff2')).sort().map((f) => {
  const list = widthsOf(new URL(f, DIR)), usual = list[LETTERS.indexOf('n')];
  return [f.replace('.woff2', ''), pack(list.map((w) => w ?? usual))];
}));
const text = `// Written by scripts/font-widths.mjs, never by hand: how wide each letter is in every face a site's headings can be drawn in
// (builder item 968, lib/head_fit.ts). Two signs a letter, in LETTERS' order: thousandths of the letter size, written in base 36.
// The first rows are the visitor's own fonts, for a site that has none of the library's, as measured on a Mac.

export const LETTERS = ${JSON.stringify(LETTERS)};

export const WIDTHS: Record<string, string> = {
${[...Object.entries(device), ...Object.entries(rows)].map(([k, v]) => `  '${k}': '${v}',`).join('\n')}
};
`;
if (process.argv.includes('--check')) { console.log(text === before ? 'lib/head_widths.ts matches the font files' : 'lib/head_widths.ts is not what the font files say: run node scripts/font-widths.mjs'); process.exit(text === before ? 0 : 1); }
writeFileSync(OUT, text);
console.log(`${Object.keys(rows).length} library faces and ${Object.keys(device).length} of the visitor's own`);
