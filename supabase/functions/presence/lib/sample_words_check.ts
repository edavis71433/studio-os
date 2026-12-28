// ── Item 275: sample words that can go live ──────────────────────────────────
// A new section arrives with short sample words so it draws at once (presence-edit.js
// emptyBlock): "Your heading", a price that is only a dash, a link to example.com. Until
// Nov 22 2026 the publish check said "Everything needed is in place" while such lines went
// live on a test site. This is the one list of those words, read by the publish check
// (lib/manifest_validate.ts: a warning for each section, never a block) and by the drawing
// (lib/site_blocks.ts: a section still carrying them is left out of what Google reads).
// Pure. The words here must match presence-edit.js emptyBlock exactly.
import { sectionWords } from './section_words.ts';
import type { SiteBlock, SnapshotContent } from './render_types.ts';
import { LAYOUT_SAMPLE_LINES, LAYOUT_SAMPLE_NUMBERS } from './layout_sample_lines.ts';

/** Whole sample lines, as the editor seeds them. Matched whole, after trimming. */
export const SAMPLE_LINES: readonly string[] = [
  // Only lines no owner would keep: the ones that tell the owner what to write, or stand in for
  // a thing ("A second strength"). A seeded line an owner might really mean ("Get in touch",
  // "Starter", "Happy customers") is left out, so a real site is never told it has sample words.
  'Your heading', 'Say a little more here: who you help and how.',
  'A little about this.', 'And a little about this.',
  'A highlight', 'A short line about it.', 'One more short line.',
  'Ready to get started? Add your phone, email or a booking link.',
  'Write your text here — tell visitors who you are and what you do, in a friendly sentence or two.',
  'Write the text that sits beside your image.',
  'Something worth highlighting', 'A sentence or two that draws the eye.',
  'A common question', 'Answer it here.',
  'What goes in the first tab.', 'And the second.',
  'A strength',
  'Your area', 'A nearby town',
  'What makes you great', 'Say it in a clear line.', 'A second strength', 'Keep it specific.', 'A third reason', 'Something true about you.',
  'The easy first step.', 'What happens next.', 'The outcome.',
  'A second line', 'The best value', 'Key benefits',
  'Your state',
  'An upcoming event', 'Add the details.',
  'A useful link', 'Another link',
  // builder item 703 (review Dec 13, 25 #12): the Columns, Table and Tabs seeds, and the Contact
  // layout's promise nobody made (a warning, so an owner who does reply within a day can keep it)
  'Column one', 'Column two', 'Column A', 'Column B', 'Tab one', 'Tab two',
  'We usually reply within a day.',
];
/** Builder item 703: seeds that are sample words only where the editor puts them. "What's included"
 *  is a plan's first line in a new Pricing section and a fair heading of the owner's own anywhere
 *  else; "Row 1" and "Detail" are a new Table's cells. Keyed by the field that holds them. */
const KEYED_LINES: Readonly<Record<string, readonly string[]>> = {
  features: ["What's included"],
  rows: ['Row 1', 'Row 2', 'Detail'],
};
/** The editor's own made-up figures in a new Stats section, with their labels (a warning only;
 *  the layouts' figures, LAYOUT_SAMPLE_NUMBERS, refuse the publish). */
const EDITOR_NUMBERS: ReadonlyArray<readonly [string, string]> = [['100+', 'Happy customers'], ['10 yrs', 'In business']];

/** Builder item 703: one form of a line for matching. Apostrophes and quotes typed either way are
 *  the same (a layout seeds "What’s", an owner's keyboard types "What's"), as are runs of spaces. */
export function sampleKey(t: string): string {
  return t.replace(/[\u2018\u2019\u201B\u0060\u00B4]/g, "'").replace(/[\u201C\u201D\u201F]/g, '"').replace(/[ \t\u00A0]+/g, ' ').trim().toLowerCase();
}
/** Builder item 703: a box's own lines, each without the marks around it ("**Column one**",
 *  "## A heading", "- A line"), so a seed line is found inside a box the owner half rewrote. Pure. */
function boxLines(t: string): string[] {
  if (!/\n/.test(t)) return [];
  return t.split(/\n+/).map((l) => l.trim()
    .replace(/^(?:#{1,6}\s+|[-*+]\s+|\d{1,3}[.)]\s+|>\s*)/, () => '')
    .replace(/^(\*\*|__|\*|_)([\s\S]*)\1$/, (_m: string, _mark: string, inner: string) => inner)
    .trim()).filter(Boolean);
}
// builder item 439: the ready-made pages' starter lines count too (lib/layout_sample_lines.ts)
const LINES = new Set([...SAMPLE_LINES, ...LAYOUT_SAMPLE_LINES].map(sampleKey));
const KEYED = new Map(Object.entries(KEYED_LINES).map(([k, v]) => [k, new Set(v.map(sampleKey))]));
const NUMBERS = new Set(LAYOUT_SAMPLE_NUMBERS.map(([v, l]) => sampleKey(`${v}\u0000${l}`)));
const ALL_NUMBERS = new Set([...NUMBERS, ...EDITOR_NUMBERS.map(([v, l]) => sampleKey(`${v}\u0000${l}`))]);
/** True when a string, or one of its lines, is on this list. */
const lineOn = (set: ReadonlySet<string>, t: string) => set.has(sampleKey(t)) || boxLines(t).some((l) => set.has(sampleKey(l)));
/** A price that is only a dash, however it was typed. */
const DASH_PRICE = /^\$?\s*[-–—]+\s*$/;
/** A link that points at nobody: example.com, or a social page for "yourbusiness". */
const SAMPLE_LINK = /^https?:\/\/(?:www\.)?(?:example\.(?:com|org|net)(?:\/|$)|[a-z.]+\/yourbusiness\/?$)/i;

/** True when this one string is a sample line, a dash price or a sample link. A box of several
 *  lines counts when any one of its lines is (item 703). Pure. */
export function isSampleText(x: unknown): boolean {
  if (typeof x !== 'string') return false;
  const t = x.trim();
  if (!t) return false;
  return lineOn(LINES, t) || DASH_PRICE.test(t) || SAMPLE_LINK.test(t);
}

/** True when any string anywhere in this value (a block, a list, a row) is sample text. `key` is
 *  the field the value sits in, for the seeds that count only there (KEYED_LINES). Pure. */
export function hasSampleWords(v: unknown, depth = 0, key = ''): boolean {
  if (depth > 6 || v === null || v === undefined) return false;
  if (typeof v === 'string') { const k = KEYED.get(key); return isSampleText(v) || (!!k && lineOn(k, v)); }
  if (Array.isArray(v)) return v.some((x) => hasSampleWords(x, depth + 1, key));
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    // a numbers section's made-up figure, value and label as it arrived (items 439, 703)
    if (typeof o.value === 'string' && typeof o.label === 'string' && ALL_NUMBERS.has(sampleKey(`${o.value.trim()}\u0000${o.label.trim()}`))) return true;
    return Object.entries(o).some(([k, x]) => k !== 'type' && k !== 'kind' && k !== 'id' && hasSampleWords(x, depth + 1, k));
  }
  return false;
}

export interface SampleSection { page: string; pageTitle: string; index: number; title: string; type: string }

/** Every section on the home page and the owner's pages that still carries sample words, in
 *  page order: the page's slug ('' for home), the section's index in that page's list, its
 *  title or type. Pure. */
export function sampleSections(c: SnapshotContent): SampleSection[] {
  const settings = (c.settings || {}) as NonNullable<SnapshotContent['settings']>;
  const out: SampleSection[] = [];
  // the index is the one the editor keeps (blocks_src), so Fix opens the section even when the
  // publish left out one before it
  const walk = (page: string, pageTitle: string, blocks: SiteBlock[] | undefined, src: number[] | undefined) => {
    (blocks || []).forEach((b, j) => {
      if (!b || typeof b !== 'object' || b.type === 'toc' || b.type === 'divider') return;
      const index = Number.isInteger(src?.[j]) ? Number(src![j]) : j;
      if (hasSampleWords(b)) out.push({ page, pageTitle, index, title: String((b as { title?: unknown }).title || '').trim(), type: b.type });
    });
  };
  walk('', 'Home', settings.blocks, settings.blocks_src);
  for (const p of settings.pages || []) if (p && p.slug) walk(p.slug, p.title || p.slug, p.blocks, p.blocks_src);
  return out;
}

/** The field the publish sheet's Fix button reads for a section: `blocks.<index>` on the home
 *  page, `page:<slug>.blocks.<index>` on the owner's pages. Pure. */
const sectionField = (page: string, index: number) => (page ? `page:${page}.blocks.${index}` : `blocks.${index}`);

/** The publish check's warnings for those sections: one line that counts them, then one per
 *  section the editor can open (`field` is `blocks.<index>` for the home page and
 *  `page:<slug>.blocks.<index>` for the owner's pages, the shape its Fix button reads).
 *  `except` names sections already refused for something else (item 575), left out here. Pure. */
export function sampleWordWarnings(c: SnapshotContent, opts: { except?: ReadonlySet<string> } = {}): Array<{ field: string; message: string; at?: { page: string; index: number } }> {
  const found = sampleSections(c).filter((f) => !opts.except?.has(sectionField(f.page, f.index)));
  if (!found.length) return [];
  const out: Array<{ field: string; message: string; at?: { page: string; index: number } }> = [];
  out.push({ field: 'sample_words', message: found.length === 1 ? '1 section still has sample words. It can publish as it is, but visitors will read them.' : `${found.length} sections still have sample words. They can publish as they are, but visitors will read them.` });
  for (const f of found) {
    const name = f.title ? `“${f.title}”` : sectionWords(f.type);
    out.push({ field: sectionField(f.page, f.index), message: `${name} on ${f.page ? `the ${f.pageTitle} page` : 'your home page'} still has sample words.`, at: { page: f.page, index: f.index } });
  }
  return out;
}

// ── Builder item 575: a ready-made page's own starter lines never go live ─────────────────
// Greenway's live Prices page said "One thing you charge for", with a dash for its price, and
// "List the ways you take payment"; its Book a visit page "A service", "Another service" and "One
// more", each "How long it takes, and the price." The publish check had named all four as worth a
// look that could publish as they were, the way item 275 treats a new section's few sample words.
// A layout's own starter lines (layout_sample_lines.ts) tell the owner what to write, or stand in
// for a thing, so they now refuse the publish, as a note in square brackets does
// (owner_notes_check.ts), with the same Fix. A new section's sample words stay a warning.
const LAYOUT_LINES = new Set(LAYOUT_SAMPLE_LINES.map(sampleKey));

/** Every starter line a layout seeded that is still in this value, as it is written, each once and in order.
 *  A made-up number counts with its label, as "500+ Happy customers". Apostrophes match either
 *  way, and a line inside a box of several counts on its own (item 703). Pure. */
function layoutLinesIn(v: unknown, depth = 0): string[] {
  if (depth > 6 || v === null || v === undefined) return [];
  if (typeof v === 'string') {
    const t = v.trim();
    return (LAYOUT_LINES.has(sampleKey(t)) ? [t] : boxLines(t)).filter((l) => LAYOUT_LINES.has(sampleKey(l)));
  }
  let all: string[] = [];
  if (Array.isArray(v)) all = v.flatMap((x) => layoutLinesIn(x, depth + 1));
  else if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const figure = typeof o.value === 'string' && typeof o.label === 'string' && NUMBERS.has(sampleKey(`${o.value.trim()}\u0000${o.label.trim()}`));
    all = figure ? [`${String(o.value).trim()} ${String(o.label).trim()}`] : [];
    for (const [k, x] of Object.entries(o)) if (!['type', 'kind', 'id', ...(figure ? ['value', 'label'] : [])].includes(k)) all.push(...layoutLinesIn(x, depth + 1));
  }
  return [...new Map(all.map((l) => [sampleKey(l), l] as const).reverse()).values()].reverse();
}
/** The first of them, or ''. Pure. */
export const layoutLineIn = (v: unknown): string => layoutLinesIn(v)[0] || '';

/** The publish check's refusals for a layout's starter lines: one for each section still holding any, in page order,
 *  naming them all up to three, so the second isn't news once the first is put right (item 969), with the place the Fix
 *  button opens. Pure. */
export function layoutLineBlockers(c: SnapshotContent): Array<{ field: string; message: string; at: { page: string; index: number } }> {
  const settings = (c.settings || {}) as NonNullable<SnapshotContent['settings']>;
  const out: Array<{ field: string; message: string; at: { page: string; index: number } }> = [];
  const short = (t: string) => (t.length > 64 ? t.slice(0, 62).trimEnd() + '…' : t);
  // builder item 643: a line that already ends with a full stop keeps it inside the quote, and
  // no second one is added after it
  const quoted = (t: string) => { const s = short(t.replace(/\s+/g, ' ')); return /[.!?]$/.test(s) ? `“${s}”` : `“${s}”.`; };
  const walk = (page: string, pageTitle: string, blocks: SiteBlock[] | undefined, src: number[] | undefined) => {
    (blocks || []).forEach((b, j) => {
      if (!b || typeof b !== 'object' || b.type === 'toc' || b.type === 'divider') return;
      const left = layoutLinesIn(b), n = left.length; if (!n) return;
      const named = left.slice(0, 3).map((l) => `“${short(l.replace(/\s+/g, ' '))}”`);
      const list = n > 3 ? `${named.join(', ')} and ${n - 3} more.` : `${named.slice(0, -1).join(', ')}${n > 1 ? ' and ' : ''}${quoted(left[n - 1])}`;
      const index = Number.isInteger(src?.[j]) ? Number(src![j]) : j;
      const title = String((b as { title?: unknown }).title || '').trim();
      const name = title && !layoutLineIn(title) ? `“${title}”` : sectionWords(b.type);
      out.push({ field: sectionField(page, index), message: `${name} on ${page ? `the ${pageTitle} page` : 'your home page'} still has ${n > 1 ? `${n} lines` : 'a line'} from its layout: ${list} Write your own words there, or delete the line${n > 1 ? 's' : ''}.`, at: { page, index } });
    });
  };
  walk('', 'Home', settings.blocks, settings.blocks_src);
  for (const p of settings.pages || []) if (p && p.slug) walk(p.slug, p.title || p.slug, p.blocks, p.blocks_src);
  return out;
}
