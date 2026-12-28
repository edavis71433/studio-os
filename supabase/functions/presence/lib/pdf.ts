// ── A small PDF writer (sales item 82: a real PDF instead of the print box) ──────
// Writes a plain PDF 1.4 file with the two fonts every PDF reader carries
// (Helvetica and Helvetica-Bold, so nothing is embedded), filled boxes, lines,
// wrapped text and link boxes. Pure: no I/O, no clock, no randomness, so the same
// layout gives the same bytes and tests can read the file back. The documents
// themselves are laid out in lib/doc_pdf.ts.
//
// Text is written in WinAnsi, the encoding those fonts use: Latin letters with
// accents, curly quotes, dashes, the euro sign and the like print as typed. What
// becomes of any other letter or sign (never a "?") is _shared/pdf_letters.ts.
import { LEFT_OUT, byteWidth, printed, printedBytes } from '../../_shared/pdf_letters.ts';

export type PdfFont = 'R' | 'B';
export type Rgb = [number, number, number];

/** A string as the bytes the fonts print (_shared/pdf_letters.ts says what prints for what). Pure. */
export const winAnsi = (s: unknown): number[] => printedBytes(printed(s));
/** The width in points of words already as they print. */
function widthOf(p: string, font: PdfFont, size: number): number {
  let w = 0;
  for (const b of printedBytes(p)) w += byteWidth(b, font === 'B');
  return (w * size) / 1000;
}
/** The width of `s` in points at `size`, as it prints. Pure. */
export const textWidth = (s: unknown, font: PdfFont, size: number): number => widthOf(printed(s), font, size);
/** Break `s` into lines no wider than `max` points: at spaces, and inside a
 *  word only when the word alone is wider than a line. Keeps the text's own
 *  line breaks; an empty line stays an empty line. The lines are the letters
 *  that print. Pure. */
export function wrapText(s: unknown, font: PdfFont, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of printed(s).split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    let line = '';
    for (const word of para.split(/ +/)) {
      if (!word) continue;
      const tryLine = line ? line + ' ' + word : word;
      if (widthOf(tryLine, font, size) <= max) { line = tryLine; continue; }
      if (line) { out.push(line); line = ''; }
      if (widthOf(word, font, size) <= max) { line = word; continue; }
      let piece = '';   // a word longer than the line (a long link, a fingerprint): break it
      for (const ch of word) {
        if (widthOf(piece + ch, font, size) > max && piece) { out.push(piece); piece = ''; }
        piece += ch;
      }
      line = piece;
    }
    out.push(line);
  }
  return out;
}

/** "#5b3fa0" → [r, g, b] in 0–1; a bad colour is ink. Pure. */
export function rgb(hex: unknown, fallback: Rgb = [0.106, 0.082, 0.145]): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const col = (c: Rgb) => c.map((v) => num(Math.max(0, Math.min(1, v)))).join(' ');
/** A PDF string literal for WinAnsi bytes: ( ) \ escaped, bytes above 126 as
 *  octal, so the whole file stays plain ASCII and its byte offsets are its length. */
function pdfString(bytes: number[]): string {
  let s = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += '\\' + String.fromCharCode(b);
    else if (b >= 32 && b <= 126) s += String.fromCharCode(b);
    else s += '\\' + b.toString(8).padStart(3, '0');
  }
  return s + ')';
}

/** The file's own title (a reader's tab): plain letters as they are, any other alphabet as UTF-16, whole. */
const titleString = (t: string): string => /^[\x20-\x7e]*$/.test(t) ? pdfString(winAnsi(t)) : '<FEFF' + Array.from({ length: t.length }, (_, i) => t.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('') + '>';
/** A link's address in plain signs: a letter with an accent written the way addresses write it. */
const plainUrl = (u: string): string => { if (/^[\x20-\x7e]*$/.test(u)) return u; try { return new URL(u).href; } catch { return encodeURI(u); } };

interface Page { ops: string[]; links: Array<{ x: number; y: number; w: number; h: number; url: string }> }

/** The page is US Letter (612 × 792 points); y counts up from the bottom, as in PDF. */
export class PdfDoc {
  readonly width = 612;
  readonly height = 792;
  /** Were words left out of what was drawn, because the fonts can't write them? (leftOutNote says what to say) */
  leftOut = false;
  private pages: Page[] = [];
  private title: string;
  constructor(title = '') { this.title = title; this.addPage(); }
  get pageCount(): number { return this.pages.length; }
  private get cur(): Page { return this.pages[this.pages.length - 1]; }
  addPage(): void { this.pages.push({ ops: [], links: [] }); }
  /** Draw on an earlier page (the footer, once the page count is known). */
  onPage(i: number, fn: () => void): void {
    const keep = this.pages;
    const target = keep[i];
    if (!target) return;
    const rest = keep.slice();
    this.pages = [target];
    try { fn(); } finally { this.pages = rest; }
  }
  rect(x: number, y: number, w: number, h: number, fill: Rgb): void {
    this.cur.ops.push(`${col(fill)} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`);
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb, width = 0.75): void {
    this.cur.ops.push(`${col(stroke)} RG ${num(width)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }
  text(x: number, y: number, s: unknown, o: { font?: PdfFont; size?: number; color?: Rgb } = {}): void {
    const p = printed(s), bytes = printedBytes(p);
    if (!bytes.length) return;
    if (p.includes(LEFT_OUT)) this.leftOut = true;
    const f = o.font === 'B' ? 'F2' : 'F1';
    this.cur.ops.push(`BT ${col(o.color || [0.106, 0.082, 0.145])} rg /${f} ${num(o.size || 10)} Tf ${num(x)} ${num(y)} Td ${pdfString(bytes)} Tj ET`);
  }
  /** Text whose right edge sits at `right`. */
  textRight(right: number, y: number, s: unknown, o: { font?: PdfFont; size?: number; color?: Rgb } = {}): void {
    this.text(right - textWidth(s, o.font || 'R', o.size || 10), y, s, o);
  }
  /** A clickable area that opens `url` (http or https only). */
  link(x: number, y: number, w: number, h: number, url: string): void {
    if (/^https?:\/\/[^\s()<>\\]+$/i.test(url)) this.cur.links.push({ x, y, w, h, url });
  }
  /** The finished file. */
  bytes(): Uint8Array<ArrayBuffer> {
    const objs: string[] = [];   // objs[i] is object i+1
    const add = (body: string) => { objs.push(body); return objs.length; };
    const catalog = add('');   // filled once the page tree's number is known
    const pagesId = add('');
    const fR = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const fB = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const info = add(`<< /Producer (Studio OS)${this.title ? ` /Title ${titleString(this.title)}` : ''} >>`);
    const kids: number[] = [];
    for (const p of this.pages) {
      const content = p.ops.join('\n');
      const cId = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      const annots = p.links.map((l) => add(`<< /Type /Annot /Subtype /Link /Rect [${num(l.x)} ${num(l.y)} ${num(l.x + l.w)} ${num(l.y + l.h)}] /Border [0 0 0] /A << /S /URI /URI ${pdfString(winAnsi(plainUrl(l.url)))} >> >>`));
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 ${fR} 0 R /F2 ${fB} 0 R >> >> /Contents ${cId} 0 R${annots.length ? ` /Annots [${annots.map((a) => a + ' 0 R').join(' ')}]` : ''} >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(out);   // every byte is ASCII, so the offsets above are byte offsets
  }
}
