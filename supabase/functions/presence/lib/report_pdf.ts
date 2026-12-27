// ── The monthly report as a PDF to keep (builder list item 184, Nov 2026) ─────────
// The same report the email carries, on US Letter with lib/pdf.ts: the studio's name
// in its colour, the month, the numbers in boxes, then each part in a sentence or
// two: Google and the searches followed, AI answers with a tick or a cross a
// question, reviews, website health, what people read and what changed. A part that
// couldn't be read is left out, never shown as zero. Pure: same data, same bytes.
import { PdfDoc, rgb, wrapText, type PdfFont, type Rgb } from './pdf.ts';
import type { ReportData, ReportMaps } from '../ops/monthly_report.ts';
import { partsFor, type ReportPart } from './report_choices.ts';
import { watchedLines } from './report_watched.ts';   // builder item 943
import { speedWords } from './visits.ts';
import { speedReportLine } from './speed_score.ts';   // builder item 380
import { ordinalEnd } from './report_words.ts';
import { dayWords } from './day_in.ts';
import { plainLetters } from '../../_shared/letters.ts';
import { leftOutNote } from '../../_shared/pdf_letters.ts';   // sales item 412

const INK: Rgb = [0.09, 0.082, 0.133], SOFT: Rgb = [0.333, 0.322, 0.416], LINE: Rgb = [0.906, 0.902, 0.937];
const GOOD: Rgb = [0.067, 0.455, 0.29], BAD: Rgb = [0.749, 0.208, 0.208], PANEL: Rgb = [0.965, 0.961, 0.98];
// builder list item 185: the map rank grid's bands, on a dark square as on the Search tab
const NIGHT: Rgb = [0.09, 0.082, 0.133];
const BAND: Record<string, Rgb> = { top3: GOOD, top10: [0.949, 0.71, 0.267], top20: [0.925, 0.478, 0.247], out: BAD, gap: [0.29, 0.278, 0.388] };
const L = 54, R = 558, W = R - L, TOP = 742, BOTTOM = 64;
const n1 = (n: number) => n.toLocaleString('en-US');

/** "up 18% on September", "down 12% on September", "the same as September", or ''. Pure. */
export function changeOn(now: number | null, before: number | null, priorLabel: string): string {
  if (now === null || before === null) return '';
  if (before === 0) return now > 0 ? `new since ${priorLabel}` : '';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? `the same as ${priorLabel}` : `${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% on ${priorLabel}`;
}

// ── builder list item 185: the map rank grid's words, shared by the email and this copy ──
export const mapBand = (v: number | null) => (v == null ? 'gap' : v === 0 ? 'out' : v <= 3 ? 'top3' : v <= 10 ? 'top10' : 'top20');
/** The words both copies use. Pure. */
export function mapsSentence(m: ReportMaps): string {
  const change = m.priorTop3 === null ? '' : m.top3 === m.priorTop3 ? ', the same as the month before' : `, ${Math.abs(m.top3 - m.priorTop3)} ${m.top3 > m.priorTop3 ? 'more' : 'fewer'} than the month before`;
  return `For “${m.phrase}”, you came up in Google Maps’ top 3 at ${m.top3} of ${m.total} spots around your business${change}.`;
}
export const mapsFootnote = (m: ReportMaps, tz?: string | null) => `Each square is a spot around your business, ${m.spacing === 0.5 ? 'half a mile' : `${m.spacing} mile${m.spacing === 1 ? '' : 's'}`} apart. Checked by your studio on ${dayWords(m.checkedAt, tz)}.`;   // builder item 735: on the site's own clock, as the rest of the report

/** The file name a client keeps: "Maple-and-Main-Realty-October-2026.pdf". Pure. */
export const reportFileName = (name: string, monthLabel: string) => `${plainLetters(name || 'Website').replace(/&/g, 'and').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Website'}-${monthLabel.replace(/\s+/g, '-')}.pdf`;

export function reportPdf(d: ReportData, o: { studioName: string; accent?: string | null; clientName?: string | null; siteName: string; off?: ReportPart[]; proposal?: string | null }): Uint8Array<ArrayBuffer> {
  const pdf = new PdfDoc(`${o.siteName} · ${d.monthLabel}`);
  const on = (p: ReportPart) => !(o.off || []).includes(p) && partsFor(!!d.watched).includes(p);   // builder list item 160: the parts the studio left out stay out
  let y = TOP;
  const need = (h: number) => { if (y - h < BOTTOM) { pdf.addPage(); y = TOP; } };
  const para = (s: string, size = 10, font: PdfFont = 'R', color: Rgb = INK, indent = 0) => {
    for (const line of wrapText(s, font, size, W - indent)) { need(size * 1.45); if (line) pdf.text(L + indent, y - size, line, { font, size, color }); y -= size * 1.45; }
  };
  const head = (s: string) => { need(34); y -= 8; pdf.line(L, y, R, y, LINE); y -= 6; para(s, 12.5, 'B'); };
  const accent = rgb(o.accent || '#6d3fd4');
  pdf.rect(0, 786, 612, 6, accent);
  pdf.text(L, y - 14, o.studioName, { font: 'B', size: 12, color: accent });
  pdf.textRight(R, y - 14, `${o.siteName} · ${d.monthLabel}`, { size: 9, color: SOFT });
  y -= 40;
  para(`Your website in ${d.monthLabel.replace(/\s\d{4}$/, '')}`, 20, 'B');
  if (d.address) para(d.address.replace(/^https?:\/\//, ''), 10, 'R', SOFT);
  y -= 8;
  // the numbers, in boxes
  const prior = d.priorLabel || 'the month before';
  const boxes: Array<[string, string, string]> = [];
  const watched = d.watched && on('watched') ? watchedLines(d.watched, d.monthLabel) : [];   // builder item 943: a row of its own, above the rest
  if (d.visitors !== null && on('visits')) boxes.push(['Visits', n1(d.visitors), changeOn(d.visitors, d.priorVisitors, prior)]);
  // builder list item 219: the phone and email taps ride the Enquiries switch, as in the email (item 381: taps, never "calls")
  const c = d.contacts;
  if (c && on('enquiries') && (c.calls + c.emails || c.prior)) boxes.push(['Phone and email taps', n1(c.calls + c.emails), c.prior === null ? '' : c.calls + c.emails === c.prior ? 'the same' : `${c.calls + c.emails > c.prior ? 'up' : 'down'} ${n1(Math.abs(c.calls + c.emails - c.prior))} on ${prior}`]);
  if (d.enquiries !== null && on('enquiries')) boxes.push(['Enquiries', n1(d.enquiries), '']);
  if (d.search && on('google')) boxes.push(['Google clicks', n1(d.search.clicks), changeOn(d.search.clicks, d.search.priorClicks, prior)]);
  if (d.ai && on('ai')) boxes.push(['AI answers', `${d.ai.named} of ${d.ai.asked}`, d.ai.priorNamed === null ? '' : d.ai.named === d.ai.priorNamed ? 'the same as before' : `${d.ai.named > d.ai.priorNamed ? 'up' : 'down'} ${Math.abs(d.ai.named - d.ai.priorNamed)}`]);
  for (const row of [watched.map((l): [string, string, string] => [l.label, l.value, '']), boxes]) {
    if (!row.length) continue;
    need(62);
    const gap = 10, bw = (W - gap * (row.length - 1)) / row.length;
    row.forEach(([k, v, c], i) => {
      const x = L + i * (bw + gap);
      pdf.rect(x, y - 56, bw, 56, PANEL);
      pdf.text(x + 10, y - 15, k, { size: 8.5, color: SOFT });
      pdf.text(x + 10, y - 34, v, { font: 'B', size: 16, color: INK });
      if (c) pdf.text(x + 10, y - 48, c, { size: 7.5, color: /^down/.test(c) ? BAD : GOOD });
    });
    y -= 66;
  }
  if (watched.length) { head('What we watched'); for (const l of watched) para(`${l.label}: ${l.say}`); }
  if (d.visits_gone && on('visits')) { para(`We keep visits for six months, so how many people came in ${d.monthLabel.replace(/\s\d{4}$/, '')} isn’t known any more.`, 9.5, 'R', SOFT); y -= 4; }   // builder item 699
  // builder list item 219: why visits fell, under the numbers, when they did
  if (d.drop && d.drop.short && on('visits')) { para(`Why visits fell: ${d.drop.sentence}`, 9.5, 'R', SOFT); y -= 4; }
  if (d.search && on('google')) {
    head('On Google');
    para(`${n1(d.search.clicks)} clicks to your site and ${n1(d.search.impressions)} times seen${changeOn(d.search.clicks, d.search.priorClicks, prior) ? `; clicks ${changeOn(d.search.clicks, d.search.priorClicks, prior)}` : ''}.`);
    for (const f of d.followed) {
      const place = f.position === null ? 'not seen this month' : `${Math.round(f.position)}${ordinal(Math.round(f.position))} on Google`;
      const move = f.position !== null && f.priorPosition !== null ? Math.round(f.priorPosition) - Math.round(f.position) : null;
      para(`“${f.term}”: ${place}${move ? `, ${move > 0 ? 'up' : 'down'} ${Math.abs(move)} place${Math.abs(move) === 1 ? '' : 's'}` : ''}${f.clicks ? ` · ${n1(f.clicks)} click${f.clicks === 1 ? '' : 's'}` : ''}`, 10, 'R', INK, 8);
    }
  }
  if (d.maps && on('maps')) {   // builder list item 185: the grid as squares, then the words
    const m = d.maps, cell = 9, gap = 2, side = m.size * (cell + gap) + gap;
    head('On Google Maps');
    need(side + 12);
    pdf.rect(L, y - side, side, side, NIGHT);
    m.ranks.forEach((v, i) => pdf.rect(L + gap + (i % m.size) * (cell + gap), y - gap - (Math.floor(i / m.size) + 1) * (cell + gap) + gap, cell, cell, BAND[mapBand(v)]));
    y -= side + 10;
    para(mapsSentence(m));
    for (const o of m.others) para(`“${o.phrase}”: top 3 at ${o.top3} of ${o.total} spots`, 10, 'R', INK, 8);
    para(`${mapsFootnote(m, d.timeZone)} Green is the top 3, yellow 4 to 10, orange 11 to 20, red not in the top 20.`, 8.5, 'R', SOFT);
  }
  if (d.ai && on('ai')) {
    head('In AI answers');
    para(`${d.ai.engines || 'Claude'} named you for ${d.ai.named} of the ${d.ai.asked} questions we ask each month${d.ai.priorNamed !== null ? `, ${d.ai.named === d.ai.priorNamed ? 'the same as' : d.ai.named > d.ai.priorNamed ? `up from ${d.ai.priorNamed}` : `down from ${d.ai.priorNamed}`}${d.ai.named === d.ai.priorNamed ? ' the month before' : ''}` : ''}.`);
    for (const q of d.ai.questions) {
      need(16);
      const mark = q.named === true ? 'Yes' : q.named === false ? 'No' : '–';
      pdf.text(L + 8, y - 10, mark, { font: 'B', size: 9.5, color: q.named === true ? GOOD : q.named === false ? BAD : SOFT });
      const lines = wrapText(q.q, 'R', 9.5, W - 40);
      lines.forEach((ln, i) => { if (i) need(14); pdf.text(L + 36, y - 10, ln, { size: 9.5, color: INK }); y -= 14; });
    }
  }
  if (d.reviews && on('reviews')) {
    head('Reviews');
    const parts: string[] = [];
    if (d.reviews.rating !== null && d.reviews.count !== null) parts.push(`${d.reviews.rating.toFixed(1)} stars from ${n1(d.reviews.count)} Google review${d.reviews.count === 1 ? '' : 's'}`);
    if (d.reviews.newGoogle) parts.push(`${d.reviews.newGoogle} new on Google in the last 30 days`);
    if (d.reviews.unreplied) parts.push(`${d.reviews.unreplied} waiting for a reply`);
    if (d.reviews.ownNew) parts.push(`${d.reviews.ownNew} new on your site this month`);
    para(parts.length ? parts.join('. ') + '.' : 'No new reviews this month.');
  }
  if (d.health && on('health')) {
    head('Website health');
    const n = d.health.n;
    para(`${n === 0 ? 'Nothing to look at' : `${n} thing${n === 1 ? '' : 's'} to look at`}${d.health.then !== null ? (d.health.then === n ? ', the same as a month ago' : `, ${Math.abs(d.health.then - n)} ${d.health.then > n ? 'fewer' : 'more'} than a month ago`) : ''}${d.health.fixed ? `. ${d.health.fixed} fixed this month` : ''}.`);
  }
  const fast = speedWords(d.speed);   // builder list item 211: rides the Website health switch
  const scored = speedReportLine(d.googleSpeed ?? null);   // builder item 380: Google's own score, the same switch
  if ((fast || scored) && on('health')) { head('How fast it loads'); if (fast) para(fast); if (scored) para(scored); }
  if (d.topPages.length && on('pages')) {
    head('What people read most');
    d.topPages.forEach((p, i) => para(`${i + 1}. ${p.path === '/' ? 'Home page' : p.path} · ${n1(p.views)} view${p.views === 1 ? '' : 's'}`, 10, 'R', INK, 8));
  }
  if (d.publishes !== null && on('changes')) {
    head('What changed');
    para(d.publishes === 0 ? 'Nothing was published this month. Your site stayed as it was.' : `${d.publishes === 1 ? 'One update went live' : `${n1(d.publishes)} updates went live`}.`);
  }
  // builder list item 176: the month's suggestion, as the email has it
  if (o.proposal && o.proposal.trim()) {
    head('What we suggest next');
    para(o.proposal.trim());
    para('Reply to our email and we’ll set it up.', 10, 'R', SOFT);
  }
  // builder item 699 (review of PR 700): a kept month that was too long to keep whole says so
  if (d.trimmed) { y -= 6; para('Some details of this month were too long to keep, so this copy of the report leaves them out.', 9, 'R', SOFT); }
  if (pdf.leftOut) { y -= 6; para(leftOutNote('in the report’s email'), 9, 'R', SOFT); }
  const total = pdf.pageCount;
  for (let p = 0; p < total; p++) pdf.onPage(p, () => pdf.textRight(R, 40, `${p + 1} of ${total}`, { size: 8, color: SOFT }));
  return pdf.bytes();
}

const ordinal = ordinalEnd;   // builder item 748: the one ordinal (lib/report_words.ts)
