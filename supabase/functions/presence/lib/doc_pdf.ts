// ── The documents as real PDFs (sales item 82) ───────────────────────────────
// The same invoice, receipt, proposal, estimate and agreement lib/documents.ts
// draws as a page, laid out on US Letter with lib/pdf.ts. Sales item 125, the new
// look: a band in the studio's colour opens the first page with its mark and name,
// the title and the number that matters; then who it's from and who it's billed to,
// the lines and totals, and for a signed agreement the signatures and the
// certificate of record. Later pages carry a small running head. Pure: the caller (routes/sales.ts)
// loads the row, the brand and the context; same input, same bytes.
import { signedWords } from './signed_time.ts';
import { PdfDoc, rgb, textWidth, wrapText, type PdfFont, type Rgb } from './pdf.ts';
import {
  money, invoiceNo, dayLabel, paidLine, partyLines, invoiceLines, invoiceDocLabel, mixHex, invoiceReturnWords, payOtherLines, signedFromLines, yesLine, estimateDetails, planOnlyOf,
  type DocBrand, type DocContext, type DocKind, replacedNote,
} from './documents.ts';
import { splitLineItems, computeProposalTotals, subtotalOf } from './sales_lifecycle.ts';
import { typedNote } from './invoice_note.ts';   // sales item 438
import { agreementBlocks } from './agreement_layout.ts';   // sales item 88: the agreement as a document
import { partName, scheduleView } from './proposal_schedule.ts';   // sales item 106: paid in parts
import { plainLetters } from '../../_shared/letters.ts';
import { LEFT_OUT, canPrint, leftOutNote, losesAccent, markLetter } from '../../_shared/pdf_letters.ts';   // sales item 412

const INK: Rgb = [0.106, 0.082, 0.145];
const SOFT: Rgb = [0.42, 0.392, 0.471];
const LINE: Rgb = [0.914, 0.894, 0.863];
const PANEL: Rgb = [0.965, 0.957, 0.945];
const GOOD: Rgb = [0.173, 0.361, 0.259];
const GOOD_BG: Rgb = [0.906, 0.945, 0.918];
const L = 54, R = 558, W = R - L, TOP = 736, BOTTOM = 72;

/** A cursor that flows down the page and starts a new one when it runs out. */
class Flow {
  y = TOP;
  constructor(readonly pdf: PdfDoc) {}
  need(h: number): void { if (this.y - h < BOTTOM) { this.pdf.addPage(); this.y = TOP; } }
  gap(h: number): void { this.y -= h; }
  /** Wrapped text from the left edge (plus `indent`), `width` wide. */
  para(s: unknown, o: { font?: PdfFont; size?: number; color?: Rgb; indent?: number; width?: number; lead?: number } = {}): void {
    const size = o.size || 10, font = o.font || 'R', lead = o.lead || size * 1.45;
    for (const line of wrapText(s, font, size, (o.width || W) - (o.indent || 0))) {
      this.need(lead);
      if (line) this.pdf.text(L + (o.indent || 0), this.y - size, line, { font, size, color: o.color || INK });
      this.y -= lead;
    }
  }
  rule(color: Rgb = LINE): void { this.pdf.line(L, this.y, R, this.y, color, 0.75); }
}

function newPdf(title: string): PdfDoc { return new PdfDoc(title); }

const WHITE: Rgb = [1, 1, 1];
/** The band's colours for a brand: the colour itself, a soft white for small words on it, and a pale tint for boxes. */
function tones(brand: DocBrand): { band: Rgb; onBand: Rgb; mark: Rgb; tint: Rgb; deep: Rgb } {
  return { band: rgb(brand.accent), onBand: rgb(mixHex(brand.accent, '#ffffff', 0.8)), mark: rgb(mixHex(brand.accent, '#ffffff', 0.22)), tint: rgb(mixHex(brand.accent, '#ffffff', 0.9)), deep: rgb(brand.accentDark, rgb(brand.accent)) };
}
/** The letters' size that keeps a text inside `max`: `size` when it fits, smaller down to `min` when it doesn't. */
const sizeFor = (s: string, font: PdfFont, size: number, min: number, max: number): number => { while (size > min && textWidth(s, font, size) > max) size -= 0.5; return size; };
/** A text on one line of `max`, its end left off when even that is too long: for a place where the whole of it stands elsewhere. */
const cutTo = (s: string, font: PdfFont, size: number, max: number): string => { if (textWidth(s, font, size) <= max) return s; while (s && textWidth(s + '…', font, size) > max) s = s.slice(0, -1); return s.trimEnd() + '…'; };
/** A name as it was signed, whole (sales item 574): on one line, smaller when it has to be, else on two. */
function signedName(name: string, max: number): { lines: string[]; size: number } {
  const size = sizeFor(name, 'B', 15, 10, max);
  if (textWidth(name, 'B', size) <= max) return { lines: [name], size };
  let small = 10, lines = wrapText(name, 'B', small, max);
  while (lines.length > 2 && small > 5) { small -= 0.5; lines = wrapText(name, 'B', small, max); }
  return { lines, size: small };
}

/** The first page's top: a band in the studio's colour with its mark and name, what
 *  the document is, its title and a line under it, and on the right the number that
 *  matters with its state. Returns the flow below it. */
function head(pdf: PdfDoc, brand: DocBrand, o: { label: string; who?: string; no?: string; title: string; sub?: string; figureLabel?: string; figure?: string; state?: string }): Flow {
  const t = tones(brand);
  const rightW = o.figure ? Math.max(textWidth(o.figure, 'B', 26), 90) + 8 : o.state ? textWidth(o.state, 'B', 9) + 8 : 0;
  const titleLines = wrapText(o.title, 'B', 20, W - rightW - 16).slice(0, 3);
  const bandH = 96 + titleLines.length * 24 + (o.sub ? 16 : 0);
  pdf.rect(0, 792 - bandH, 612, bandH, t.band);
  // the mark and the name
  const letter = markLetter(brand.name);
  if (letter) { pdf.rect(L, 742, 20, 20, t.mark); pdf.text(L + 10 - textWidth(letter, 'B', 11) / 2, 748, letter, { font: 'B', size: 11, color: WHITE }); }
  // sales item 575: the two share one line. When the client's name doesn't fit beside the studio's, the kind and the number
  // stand alone: the name is under Billed to, right below
  const nameX = L + (letter ? 28 : 0), kind = (who: string) => `${o.label}${who ? ` for ${who}` : ''}${o.no ? '  ' + o.no : ''}`.toUpperCase();
  const beside = (s: string) => R - textWidth(s, 'B', 9) - 18 - nameX;
  const right = o.who && textWidth(brand.name, 'B', 12.5) <= beside(kind(o.who)) ? kind(o.who) : kind('');
  const nameSize = sizeFor(brand.name, 'B', 12.5, 8, beside(right));
  pdf.text(nameX, 747.5, cutTo(brand.name, 'B', nameSize, beside(right)), { font: 'B', size: nameSize, color: WHITE });
  pdf.textRight(R, 748, right, { font: 'B', size: 9, color: WHITE });
  // the title, and the line under it
  let y = 742 - 34;
  for (const line of titleLines) { pdf.text(L, y, line, { font: 'B', size: 20, color: WHITE }); y -= 24; }
  if (o.sub) pdf.text(L, y + 6, o.sub, { size: 9.5, color: t.onBand });
  // the number that matters, bottom right of the band
  const base = 792 - bandH + 22;
  if (o.figure) {
    pdf.textRight(R, base + (o.state ? 14 : 0), o.figure, { font: 'B', size: 26, color: WHITE });
    if (o.figureLabel) pdf.textRight(R, base + (o.state ? 14 : 0) + 28, o.figureLabel.toUpperCase(), { font: 'B', size: 8, color: t.onBand });
    if (o.state) pdf.textRight(R, base, o.state, { font: 'B', size: 9, color: WHITE });
  } else if (o.state) pdf.textRight(R, base, o.state, { font: 'B', size: 9, color: WHITE });
  const f = new Flow(pdf);
  f.y = 792 - bandH - 26;
  return f;
}

/** Side-by-side columns ("From", "Billed to", "Details"), each a small label and its lines, the first in bold. */
function boxes(f: Flow, cols: Array<{ title: string; lines: string[] }>): void {
  const live = cols.filter((c) => c.lines.length);
  if (!live.length) return;
  const gapX = 18, bw = (W - gapX * (live.length - 1)) / live.length, size = 9.5, lead = 13.5;
  // a name and a business that both can't be written stand as one "(see note)", not two under each other
  const wrapped = live.map((c) => c.lines.flatMap((l) => wrapText(l, 'R', size, bw)).filter((l, i, all) => l !== LEFT_OUT || all[i - 1] !== LEFT_OUT));
  const h = 18 + Math.max(...wrapped.map((w) => w.length)) * lead;
  f.need(h + 16);
  live.forEach((c, i) => {
    const x = L + i * (bw + gapX);
    f.pdf.text(x, f.y - 8, c.title.toUpperCase(), { font: 'B', size: 8, color: SOFT });
    wrapped[i].forEach((l, j) => f.pdf.text(x, f.y - 24 - j * lead, l, { font: j === 0 ? 'B' : 'R', size, color: j === 0 ? INK : SOFT }));
  });
  f.y -= h + 10; f.rule(); f.gap(16);
}

/** The lines table: Description · Qty · Amount, then totals (bold last). */
function table(f: Flow, rows: Array<{ label: string; qty?: string; amount: string; soft?: boolean }>, totals: Array<{ label: string; amount: string; bold?: boolean }>, tint: Rgb = PANEL, first = 'DESCRIPTION'): void {
  const qtyRight = R - 110, size = 10, lead = 14;
  f.need(24);
  f.pdf.text(L, f.y - 10, first, { font: 'B', size: 8, color: SOFT });
  f.pdf.textRight(qtyRight, f.y - 10, 'QTY', { font: 'B', size: 8, color: SOFT });
  f.pdf.textRight(R, f.y - 10, 'AMOUNT', { font: 'B', size: 8, color: SOFT });
  f.gap(16); f.rule(INK);
  for (const r of rows) {
    const lines = wrapText(r.label, 'R', size, qtyRight - L - 60);
    const h = lines.length * lead + 10;
    f.need(h);
    lines.forEach((l, i) => f.pdf.text(L, f.y - 14 - i * lead, l, { size, color: r.soft ? SOFT : INK }));
    if (r.qty) f.pdf.textRight(qtyRight, f.y - 14, r.qty, { size, color: SOFT });
    f.pdf.textRight(R, f.y - 14, r.amount, { size, color: r.soft ? SOFT : INK });
    f.gap(h); f.rule();
  }
  for (const t of totals) {
    if (t.bold) {   // the amount that matters, in a tinted box on the right
      f.need(36); f.gap(4);
      const bw = Math.min(W, Math.max(250, textWidth(t.label, 'B', 11) + textWidth(t.amount, 'B', 14) + 48));
      f.pdf.rect(R - bw, f.y - 28, bw, 28, tint);
      f.pdf.text(R - bw + 12, f.y - 18, t.label, { font: 'B', size: 11, color: INK });
      f.pdf.textRight(R - 12, f.y - 19, t.amount, { font: 'B', size: 14, color: INK });
      f.gap(32);
      continue;
    }
    f.need(20);
    f.pdf.text(L, f.y - 14, t.label, { size: 10, color: SOFT });
    f.pdf.textRight(R, f.y - 14, t.amount, { size: 10, color: SOFT });
    f.gap(20);
  }
  f.gap(6);
}

/** A tinted panel holding a few wrapped lines. */
function panel(f: Flow, lines: string[], o: { bg?: Rgb; color?: Rgb; bold?: boolean } = {}): void {
  const size = 10, lead = 14;
  const wrapped = lines.flatMap((l) => wrapText(l, 'R', size, W - 28));
  const h = wrapped.length * lead + 16;
  f.need(h);
  f.pdf.rect(L, f.y - h, W, h, o.bg || PANEL);
  wrapped.forEach((l, i) => f.pdf.text(L + 14, f.y - 18 - i * lead, l, { font: o.bold && i === 0 ? 'B' : 'R', size, color: o.color || INK }));
  f.y -= h + 12;
}

/** Every page's foot: what it is and "Page 1 of 2", once the count is known. */
function feet(pdf: PdfDoc, left: string, run?: { name: string; what: string; color: Rgb }): void {
  const n = pdf.pageCount;
  for (let i = 0; i < n; i++) {
    pdf.onPage(i, () => {
      pdf.line(L, 50, R, 50, LINE, 0.5);
      pdf.text(L, 36, cutTo(left, 'R', 8, W - (n > 1 ? 70 : 0)), { size: 8, color: SOFT });
      if (i > 0 && run) {   // a small running head: the studio, what this is, and a rule in its colour
        const name = cutTo(run.name, 'B', 9, W / 2);
        pdf.text(L, 764, name, { font: 'B', size: 9, color: INK });
        pdf.textRight(R, 764, cutTo(run.what.toUpperCase(), 'B', 7.5, W - textWidth(name, 'B', 9) - 18), { font: 'B', size: 7.5, color: SOFT });
        pdf.line(L, 756, R, 756, run.color, 1.5);
      }
      if (n > 1) pdf.textRight(R, 36, `Page ${i + 1} of ${n}`, { size: 8, color: SOFT });
    });
  }
}
/** Sales item 412: once, at the end, when a name or words are in an alphabet the PDF can't write (or `also` has
 *  something to say): where they are in full, and a link to that page. */
function fullNames(f: Flow, where: string, url: string | null | undefined, color: Rgb, also = ''): void {
  const say = f.pdf.leftOut ? leftOutNote(url || !where.startsWith('on the page online') ? where : '') : also;
  if (!say) return;
  const label = 'Open the page online', size = 9.5;
  f.gap(8);
  f.para(say, { size, color: INK });
  if (!url || !say.includes('page online')) return;
  f.para(label, { font: 'B', size, color });
  f.pdf.link(L, f.y, textWidth(label, 'B', size), size * 1.45, url);
}
const fromLines = (ctx: DocContext | null | undefined, brand: DocBrand) => partyLines(ctx?.studio ? { ...ctx.studio, name: brand.name } : null);
const forWhom = (ctx?: DocContext | null) => { const who = String(ctx?.billTo?.company || ctx?.billTo?.name || '').trim(); return canPrint(who) ? who : ''; };   // a heading says "for" only when it can say who
const brandOf = (b?: Partial<DocBrand> | null): DocBrand => ({ name: (b?.name || '').trim() || 'Studio OS', accent: b?.accent || '#5b3fa0', accentDark: b?.accentDark || '#3a2470' });

// ── INVOICE / DEPOSIT REQUEST / RECEIPT ──────────────────────────────────────
export function invoicePdf(v: any, brandIn?: Partial<DocBrand> | null, ctx?: DocContext | null): Uint8Array<ArrayBuffer> {
  const brand = brandOf(brandIn), tz = ctx?.tz || null, currency = String(v?.currency || 'usd');
  const paid = v?.status === 'paid', voided = v?.status === 'void';
  const label = invoiceDocLabel(v), no = invoiceNo(v?.number);
  const title = String(v?.title || (v?.purpose === 'deposit' ? 'Deposit' : 'Invoice'));
  const pdf = newPdf(`${label}${no ? ' ' + no : ''} — ${title}`);
  const t = tones(brand);
  const settling = !paid && !voided && !!v?.processing_since;   // sales item 118: a bank payment on its way, no pay link
  const details: string[] = [];
  if (no) details.push(`${paid ? 'Receipt for invoice' : 'Invoice no.'} ${no}`);
  if (v?.created_at) details.push('Issued ' + dayLabel(v.created_at, tz));
  if (!paid && !voided) details.push(settling ? 'Payment on its way' : v?.due_date ? 'Due ' + dayLabel(v.due_date, tz) : 'Due on receipt');
  if (paid) details.push(paidLine(v, tz));
  const back = invoiceReturnWords(v, ctx);   // sales item 145: a refund or a dispute after the payment
  if (back.state) details.push(back.line);
  if (voided) details.push('Voided: no longer payable');
  if (ctx?.forWhat) details.push('For ' + ctx.forWhat);
  const payments = (Array.isArray(ctx?.payments) ? ctx!.payments! : []).filter((p) => Number(p?.amount_cents) > 0);
  const amount = Math.round(Number(v?.amount_cents) || 0);
  const billed = amount + payments.reduce((n, p) => n + Math.round(Number(p.amount_cents) || 0), 0);
  const sub = [v?.created_at ? 'Issued ' + dayLabel(v.created_at, tz) : '', paid ? (dayLabel(v?.paid_at, tz) ? 'Paid ' + dayLabel(v.paid_at, tz) : '') : voided ? 'Voided' : settling ? 'Payment on its way' : (v?.due_date ? 'Due ' + dayLabel(v.due_date, tz) : 'Due on receipt')].filter(Boolean).join('  ·  ');
  const f = head(pdf, brand, { label, who: forWhom(ctx), no, title, sub, figureLabel: paid ? 'Total paid' : voided ? 'Total (voided)' : settling ? 'Payment on its way' : 'Amount due', figure: money(paid ? billed : amount, currency), state: paid ? 'PAID IN FULL' : voided ? 'VOIDED' : settling ? 'PAYMENT ON ITS WAY' : '' });
  boxes(f, [{ title: 'From', lines: fromLines(ctx, brand) }, { title: paid ? 'Paid by' : 'Billed to', lines: partyLines(ctx?.billTo) }, { title: 'Details', lines: details }]);
  const lines = invoiceLines(v, billed);
  const fmt = (c: number) => (c < 0 ? '-' + money(-c, currency) : money(c, currency));
  const rows = lines.map((l) => ({ label: l.label, qty: l.qty !== 1 ? String(l.qty) : '', amount: fmt(l.amount_cents), soft: l.amount_cents < 0 }));
  // a part payment reads under the total it came off: Total, Paid Nov 8 by Zelle, Amount due
  const totals = [
    ...(payments.length && !paid ? [{ label: 'Total', amount: money(billed, currency) }, ...payments.map((p) => ({ label: paidLine(p, tz), amount: fmt(-Math.round(Number(p.amount_cents) || 0)) }))] : []),
    { label: paid ? 'Total paid' : voided ? 'Total (voided)' : settling ? 'Payment on its way' : 'Amount due', amount: money(paid ? billed : amount, currency), bold: true },
  ];
  table(f, rows, totals, paid ? GOOD_BG : t.tint, 'WHAT THIS COVERS');
  const typed = typedNote(v, ctx?.forWhat, lines);   // sales item 438: the studio's note, under the lines
  if (typed) { f.para('Note', { font: 'B', size: 10 }); f.para(typed, { size: 9.5, color: SOFT }); f.gap(6); }
  if (paid && back.state && back.state !== 'part') panel(f, [back.pill + '. ' + back.line, paidLine(v, tz)], { bg: [0.953, 0.933, 0.941], color: [0.639, 0.259, 0.227], bold: true });
  else if (paid) panel(f, [paidLine(v, tz), ...payments.map((p) => 'Earlier part payment: ' + paidLine(p, tz)), ...(back.state === 'part' ? [back.line] : [])], { bg: GOOD_BG, color: GOOD, bold: true });
  if (!paid && !voided && !settling && v?.stripe_url) {
    const url = String(v.stripe_url);
    f.para('Pay securely online:', { font: 'B', size: 10 });
    const before = f.y;
    f.para(url, { size: 9.5, color: t.deep });
    pdf.link(L, f.y, Math.min(W, textWidth(url, 'R', 9.5)), before - f.y, url);
    f.gap(6);
  }
  const other = !paid && !voided ? payOtherLines(ctx?.payOther) : [];   // sales item 168
  if (other.length) { f.para('Other ways to pay:', { font: 'B', size: 10 }); for (const l of other) f.para(l, { size: 9.5, color: SOFT }); f.gap(6); }
  f.para(paid ? 'Thank you. This is your receipt of payment.'
    : voided ? 'This request was voided and is no longer payable.'
    : `${no ? `Please quote ${no} with any payment by check or transfer. ` : ''}Keep this document for your records.`, { size: 9, color: SOFT });
  fullNames(f, 'on the page online', ctx?.pageUrl, t.deep);
  feet(pdf, `${brand.name}${no ? ' · ' + label + ' ' + no : ''}`, { name: brand.name, what: `${label}${no ? ' ' + no : ''}`, color: t.band });
  return pdf.bytes();
}

// ── STATEMENT (sales item 171) ────────────────────────────────────────────────
export interface StatementLine { day: string; what: string; ref: string; owed: string; paid: string; balance: string }
export interface StatementIn { from: string; to: string; opening: string; closing: string; lines: StatementLine[]; who: string; studio: { name?: string; email?: string; phone?: string; address?: string; taxId?: string }; billTo: { name?: string; company?: string; email?: string; address?: string } | null; issued: string }
/** One page (more when it must): the customer, the days, every invoice, payment, charge and
 *  refund with its day, and the balance as it went. Pure. */
export function statementPdf(s: StatementIn, brandIn?: Partial<DocBrand> | null): Uint8Array<ArrayBuffer> {
  const brand = brandOf(brandIn);
  const pdf = newPdf(`Statement — ${s.who}`);
  const t = tones(brand);
  const f = head(pdf, brand, { label: 'Statement', who: canPrint(s.who) ? s.who : '', title: `${s.from.slice(5, 7)}/${s.from.slice(8, 10)}/${s.from.slice(0, 4)} to ${s.to.slice(5, 7)}/${s.to.slice(8, 10)}/${s.to.slice(0, 4)}`, sub: `Issued ${s.issued}`, figureLabel: 'Balance', figure: s.closing });
  boxes(f, [{ title: 'From', lines: partyLines({ ...s.studio, name: brand.name }) }, { title: 'For', lines: partyLines(s.billTo) }, { title: 'Days', lines: [`Opening balance ${s.opening}`, `Closing balance ${s.closing}`, `${s.lines.length} line${s.lines.length === 1 ? '' : 's'}`] }]);
  // the table: Day · What · No. · Owed · Paid · Balance. Sales item 418: each column of numbers is as wide as its
  // widest one, so the invoice's number is never printed on the amount owed
  const size = 9.5, lead = 13;
  const wide = (cells: string[], least: number, font: PdfFont = 'R') => cells.reduce((w, c) => Math.max(w, textWidth(c, font, size)), least);
  const paid = R - wide([s.opening, ...s.lines.map((l) => l.balance)], 56, 'B') - 18, owed = paid - wide(s.lines.map((l) => l.paid), 50) - 18;
  const col = { day: L, what: L + 70, ref: owed - wide(s.lines.map((l) => l.owed), 42) - 18 - wide(s.lines.map((l) => l.ref), 26), owed, paid, bal: R };
  const names = () => {
    const y = f.y - 10, o = { font: 'B' as PdfFont, size: 8, color: SOFT };
    f.pdf.text(col.day, y, 'DAY', o); f.pdf.text(col.what, y, 'WHAT', o); f.pdf.text(col.ref, y, 'NO.', o);
    f.pdf.textRight(col.owed, y, 'OWED', o); f.pdf.textRight(col.paid, y, 'PAID', o); f.pdf.textRight(col.bal, y, 'BALANCE', o);
    f.gap(16); f.rule(INK);
  };
  f.need(44); names();
  f.need(20); f.pdf.text(col.what, f.y - 13, 'Balance before these days', { size, color: SOFT }); f.pdf.textRight(col.bal, f.y - 13, s.opening, { size, color: SOFT }); f.gap(lead + 6); f.rule();
  for (const l of s.lines) {
    const what = wrapText(l.what, 'R', size, col.ref - col.what - 12);
    const h = what.length * lead + 8, page = f.pdf.pageCount;
    f.need(h);
    if (f.pdf.pageCount !== page) names();   // a new page names its columns again
    f.pdf.text(col.day, f.y - 13, l.day, { size, color: SOFT });
    what.forEach((w, i) => f.pdf.text(col.what, f.y - 13 - i * lead, w, { size, color: INK }));
    f.pdf.text(col.ref, f.y - 13, l.ref, { size, color: SOFT });
    if (l.owed) f.pdf.textRight(col.owed, f.y - 13, l.owed, { size, color: INK });
    if (l.paid) f.pdf.textRight(col.paid, f.y - 13, l.paid, { size, color: GOOD });
    f.pdf.textRight(col.bal, f.y - 13, l.balance, { size, font: 'B', color: INK });
    f.gap(h); f.rule();
  }
  if (!s.lines.length) { f.need(20); f.pdf.text(col.what, f.y - 13, 'Nothing in these days.', { size, color: SOFT }); f.gap(lead + 6); }
  f.gap(10);
  panel(f, [`Balance at the end of these days: ${s.closing}`], { bg: t.tint, bold: true });
  f.para('A statement, not an invoice: each invoice has its own pay link. Have a question about it? Reply to the email it came with.', { size: 9, color: SOFT });
  fullNames(f, 'on each invoice’s page online', null, t.deep);
  feet(pdf, `${brand.name} · Statement${canPrint(s.who) ? ` for ${s.who}` : ''}`, { name: brand.name, what: 'Statement', color: t.band });
  return pdf.bytes();
}

// ── PROPOSAL and ESTIMATE ─────────────────────────────────────────────────────
function linesPdf(p: any, brandIn: Partial<DocBrand> | null | undefined, ctx: DocContext | null | undefined, o: { label: string; note: string; state?: string; stateColor?: Rgb; details?: string[] }): Uint8Array<ArrayBuffer> {
  const brand = brandOf(brandIn), currency = String(p?.currency || 'usd');
  const title = String(p?.title || o.label);
  const pdf = newPdf(`${o.label} — ${title}`);
  const tn = tones(brand);
  const { items, meta } = splitLineItems(p?.line_items);
  const t = computeProposalTotals(items, meta);
  const only = planOnlyOf(meta, t.total_cents);   // sales item 329: a plan with nothing to pay once leads with the plan, never $0.00
  const f = head(pdf, brand, { label: o.label, who: forWhom(ctx), title, figureLabel: 'Total', figure: only ? only.words(currency) : money(t.total_cents, currency), state: o.state });
  boxes(f, [{ title: 'From', lines: fromLines(ctx, brand) }, { title: 'Prepared for', lines: partyLines(ctx?.billTo) }, ...(o.details?.length ? [{ title: 'Details', lines: o.details }] : [])]);   // sales item 296: an estimate's number, date and term
  const rows = items.map((i) => ({ label: i.label, qty: i.qty !== 1 ? String(i.qty) : '', amount: money(subtotalOf([i]), currency) }));
  if (!rows.length) rows.push(only ? { label: only.label, qty: '', amount: only.words(currency) } : { label: 'No line items.', qty: '', amount: '', soft: true } as any);
  const totals: Array<{ label: string; amount: string; bold?: boolean }> = [];
  if (t.discount_cents > 0 || t.tax_cents > 0) {
    totals.push({ label: 'Subtotal', amount: money(t.subtotal_cents, currency) });
    if (t.discount_cents > 0) totals.push({ label: meta.discount?.mode === 'percent' ? `Discount (${Number(meta.discount.value)}%)` : 'Discount', amount: '-' + money(t.discount_cents, currency) });
    if (t.tax_cents > 0) totals.push({ label: meta.tax_pct != null ? `Tax (${Number(meta.tax_pct)}%)` : 'Tax', amount: '+' + money(t.tax_cents, currency) });
  }
  totals.push({ label: 'Total', amount: only ? only.words(currency) : money(t.total_cents, currency), bold: true });
  if (meta.recurring && !only) totals.push({ label: 'Then: ' + (meta.recurring.label || 'Ongoing'), amount: money(meta.recurring.cents, currency) + (meta.recurring.every === 'year' ? ' a year' : ' a month') });   // sales item 291
  table(f, rows, totals, tn.tint, 'WHAT’S INCLUDED');
  // sales item 106: how they'll pay, part by part
  const parts = scheduleView(meta.schedule ?? null, t.total_cents);
  if (parts) { f.para('How you’ll pay', { font: 'B', size: 10 }); table(f, parts.map((r) => ({ label: `${partName(r.n, r.of)} · ${r.words}`, amount: money(r.amount_cents, currency) })), [], tn.tint, 'PART'); }
  if (p?.terms) { f.para('Good to know', { font: 'B', size: 10 }); f.para(p.terms, { size: 9.5, color: SOFT }); f.gap(6); }
  f.para(o.note, { size: 9, color: SOFT });
  fullNames(f, 'on the page online', ctx?.pageUrl, tn.deep);
  feet(pdf, `${brand.name} · ${o.label}`, { name: brand.name, what: `${o.label} · ${title}`.slice(0, 70), color: tn.band });
  return pdf.bytes();
}
export function proposalPdf(p: any, brand?: Partial<DocBrand> | null, ctx?: DocContext | null): Uint8Array<ArrayBuffer> {
  const gone = replacedNote('proposal', p);
  const note = gone ? [gone, p?.status === 'accepted' ? yesLine(p, 'Accepted', ctx?.tz) : ''].filter(Boolean).join(' ') : p?.status === 'accepted' ? ['Accepted. Thank you.', yesLine(p, 'Accepted', ctx?.tz)].filter(Boolean).join(' ') : p?.status === 'declined' ? 'This proposal was declined.' : p?.status === 'withdrawn' ? 'Your studio withdrew this proposal, so it can no longer be accepted.' : 'This is a proposal. Nothing is final until you accept.';
  return linesPdf(p, brand, ctx, { label: 'Proposal', note, state: gone ? 'REPLACED' : p?.status === 'accepted' ? 'ACCEPTED' : p?.status === 'declined' ? 'DECLINED' : p?.status === 'withdrawn' ? 'WITHDRAWN' : '', stateColor: p?.status === 'accepted' && !gone ? GOOD : SOFT });
}
export function estimatePdf(e: any, brand?: Partial<DocBrand> | null, ctx?: DocContext | null): Uint8Array<ArrayBuffer> {
  const gone = replacedNote('estimate', e);
  const note = gone ? [gone, e?.status === 'approved' ? yesLine(e, 'Approved', ctx?.tz) : ''].filter(Boolean).join(' ') : e?.status === 'approved' ? ['Approved. Thank you.', yesLine(e, 'Approved', ctx?.tz)].filter(Boolean).join(' ') : e?.status === 'declined' ? 'You chose not now on this estimate.' : e?.status === 'withdrawn' ? 'Your studio withdrew this estimate, so it can no longer be approved.'
    : 'This is an estimate, not a final price. Nothing is charged until you get an invoice.';   // its term is in Details now (sales item 296)
  const no = invoiceNo(e?.number);
  return linesPdf(e, brand, ctx, { label: no ? 'Estimate ' + no : 'Estimate', note, state: gone ? 'REPLACED' : e?.status === 'approved' ? 'APPROVED' : '', stateColor: gone ? SOFT : GOOD, details: estimateDetails(e, ctx?.tz) });
}

// ── AGREEMENT (a signed one carries its certificate of record) ───────────────
export function contractPdf(c: any, brandIn?: Partial<DocBrand> | null, ctx?: DocContext | null): Uint8Array<ArrayBuffer> {
  const brand = brandOf(brandIn);
  const signed = c?.status === 'signed';
  const title = String(c?.title || 'Service agreement');
  const pdf = newPdf(`${signed ? 'Signed agreement' : 'Agreement'} — ${title}`);
  const tn = tones(brand);
  const f = head(pdf, brand, { label: signed ? 'Signed agreement' : 'Agreement', title,
    sub: signed ? 'Executed copy: this is the signed document of record.' : c?.replaced ? replacedNote('contract', c) : c?.status === 'sent' ? 'Sent for signature, not yet signed.' : 'Draft, not yet sent for signature.',
    state: signed ? (c?.countersigned_name ? 'SIGNED BY BOTH' : 'SIGNED') : c?.replaced ? 'REPLACED' : c?.status === 'sent' ? 'AWAITING SIGNATURE' : 'DRAFT' });
  // sales item 88: a title, numbered headings, paragraphs and list items (lib/agreement_layout.ts)
  const accent = rgb(brand.accentDark, rgb(brand.accent));
  for (const b of agreementBlocks(c?.body)) {
    if (b.t === 'title') { f.para(b.text.toUpperCase(), { font: 'B', size: 8.5, lead: 14, color: SOFT }); f.gap(6); continue; }
    if (b.t === 'heading') { f.need(44); f.gap(6); f.para((b.n ? b.n + '.  ' : '') + b.text, { font: 'B', size: 11, lead: 16, color: tn.deep }); f.gap(2); continue; }
    if (b.t === 'item') { f.para(b.mark + '  ' + b.text, { size: 10, lead: 15, indent: 14 }); continue; }
    for (const line of b.text.split('\n')) f.para(line, { size: 10, lead: 15 });
    f.gap(5);
  }
  f.gap(10);
  let typed: unknown[] = [];   // sales item 412: what the signatures and the certificate print, for the note about accents
  if (signed) {
    // both signatures, side by side: the client's as they typed it, the studio's added at the same moment
    const tz = ctx?.tz || null;
    const clientName = String(ctx?.billTo?.company || ctx?.billTo?.name || '').trim();
    const cols: Array<{ k: string; name: string; who: string[] }> = [{ k: clientName ? `For ${clientName}` : 'For the client', name: String(c?.signer_name || ''), who: [c?.signer_email ? String(c.signer_email) : '', signedWords(c?.signed_at, tz)] }];
    if (c?.countersigned_name) cols.push({ k: `For ${brand.name}`, name: String(c.countersigned_name), who: [c?.countersigned_title ? String(c.countersigned_title) : '', signedWords(c?.countersigned_at || c?.signed_at, tz), 'Countersigned'] });
    // each on a line of its own: the moment and its zone don't fit beside an email in half a page
    const whos = cols.map((col) => col.who.filter(Boolean).flatMap((w) => wrapText(w, 'R', 8.5, (W - 24) / 2)));
    const whoH = Math.max(...whos.map((w) => w.length)) * 11;
    f.need(73 + whoH); f.rule(); f.gap(14);
    f.para('SIGNATURES', { font: 'B', size: 8.5, color: SOFT });
    f.gap(6);
    const colW = (W - 24) / 2, top = f.y;
    cols.forEach((col, i) => {
      const x = L + i * (colW + 24);
      const k = (canPrint(col.k) ? col.k : i ? 'For the studio' : 'For the client').toUpperCase(), kSize = sizeFor(k, 'B', 8, 6, colW), said = signedName(col.name, colW);
      pdf.text(x, top - 10, cutTo(k, 'B', kSize, colW), { font: 'B', size: kSize, color: SOFT });
      said.lines.forEach((l, j) => pdf.text(x, top - 32 - (j - said.lines.length + 1) * (said.size + 1), l, { font: 'B', size: said.size, color: accent }));
      pdf.line(x, top - 38, x + colW, top - 38, INK, 0.75);
      whos[i].forEach((w, n) => pdf.text(x, top - 50 - n * 11, w, { size: 8.5, color: SOFT }));
    });
    f.y = top - 55 - whoH;
    const ev = (c?.signed_evidence && typeof c.signed_evidence === 'object') ? c.signed_evidence : {};
    const rows: string[] = [`Signed by: ${String(c?.signer_name || '')}`];
    if (c?.signer_email) rows.push(`Signer email: ${String(c.signer_email)}`);
    if (c?.countersigned_name) rows.push(`Countersigned by: ${String(c.countersigned_name)}${c?.countersigned_title ? ', ' + String(c.countersigned_title) : ''} for ${brand.name}`);
    rows.push(`Signed at: ${signedWords(c?.signed_at || ev?.at, tz)}`);
    rows.push(`Document fingerprint (SHA-256): ${String(c?.content_hash || ev?.hash || '')}`);
    for (const [k, v] of signedFromLines(c?.sign_evidence)) rows.push(`${k}: ${v}`);   // sales item 184
    typed = [...cols.flatMap((col) => [canPrint(col.k) ? col.k : '', col.name, ...col.who]), ...rows];
    // the certificate: a box in the studio's colour, a title, then its rows
    const cw = rows.flatMap((r) => wrapText(r, 'R', 9.5, W - 32));
    const ch = 40 + cw.length * 14 + 10;
    f.need(ch + 30);
    f.pdf.rect(L, f.y - ch, W, ch, tn.tint);
    f.pdf.rect(L, f.y - ch, 3, ch, tn.band);
    f.pdf.text(L + 16, f.y - 22, 'Certificate of record', { font: 'B', size: 12, color: tn.deep });
    cw.forEach((l, i) => f.pdf.text(L + 16, f.y - 42 - i * 14, l, { size: 9.5, color: INK }));
    f.y -= ch + 10;
    f.para('Typing a name to sign is an electronic signature. The fingerprint identifies the exact text that was signed; it changes if even one character does, so this copy shows any change.', { size: 8.5, color: SOFT });
  } else {
    f.para('This copy is not an executed agreement until it is signed.', { size: 9, color: SOFT });
  }
  fullNames(f, `on the page online${signed ? ', exactly as it was signed' : ''}`, ctx?.pageUrl, tn.deep,
    signed && ctx?.pageUrl && [title, c?.body, brand.name, ...typed].some(losesAccent) ? 'This PDF can’t show every accent, so some letters are plain here. The page online has it exactly as it was signed.' : '');
  feet(pdf, `${brand.name} · ${signed ? 'Signed agreement' : 'Agreement'}`, { name: brand.name, what: `${signed ? 'Signed agreement' : 'Agreement'} · ${title}`.slice(0, 70), color: tn.band });
  return pdf.bytes();
}

/** Dispatch by kind, like renderDocument. Pure. */
export function documentPdf(kind: DocKind, data: any, brand?: Partial<DocBrand> | null, ctx?: DocContext | null): Uint8Array<ArrayBuffer> {
  if (kind === 'invoice' || kind === 'charge') return invoicePdf(data, brand, ctx);
  if (kind === 'proposal') return proposalPdf(data, brand, ctx);
  if (kind === 'estimate') return estimatePdf(data, brand, ctx);
  return contractPdf(data, brand, ctx);
}
/** The file name a document downloads as: "Invoice-0013.pdf", "Receipt-0013.pdf",
 *  "Proposal-Website-refresh.pdf". Pure. */
export function pdfFileName(kind: DocKind, data: any): string {
  const slug = (s: unknown) => plainLetters(s || '').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  if (kind === 'charge') return `Receipt-${slug(data?.title) || 'retainer'}.pdf`;   // sales item 163
  if (kind === 'invoice') {
    const label = invoiceDocLabel(data).replace(/ /g, '-');
    const no = invoiceNo(data?.number).replace('#', '');
    return `${label}-${no || slug(data?.title) || 'invoice'}.pdf`;
  }
  const label = kind === 'contract' ? (data?.status === 'signed' ? 'Signed-agreement' : 'Agreement') : kind === 'estimate' ? 'Estimate' : 'Proposal';
  return `${label}${slug(data?.title) ? '-' + slug(data?.title) : ''}.pdf`;
}
