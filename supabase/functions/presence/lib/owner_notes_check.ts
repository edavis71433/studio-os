// ── Builder list item 439: notes meant for the owner never go live ──────────────────────
// A first draft wrote "Call [your phone number] or email [your email address]" and an About
// story of "[Your story here: …]", and the publish check said "Everything needed is in place"
// while both went live. Text in square brackets is a note to the owner, never words for a
// visitor, so the publish check refuses it wherever it is: the business details, a service, a
// question, a review, a blog post, any section on any page, the menu, the bars and the pop-up.
// Each note is named once, by the place it is in, with the field the publish sheet's Fix button
// opens (`at` for a section: its page and its place in that page's list, as the editor keeps it).
//
// A markdown link ("[our prices](/prices/)") and a picture ("![a van](media:…)") are not notes,
// and nor are brackets with no letter inside ("[1]"). Pure.
import { sectionWords } from './section_words.ts';
import { siteVocab, tradeWords } from './industry_vocab.ts';
import type { SiteBlock, SnapshotContent } from './render_types.ts';

/** A note: square brackets around words, on one line, not a markdown link's text, nor words with
 *  a colour or a size on them (builder item 477: "[the words]{.accent}"). */
const NOTE = /\[(?=[^\[\]\n]*\p{L})[^\[\]\n]{1,300}\](?![({])/u;

/** The first note in this text, or ''. Pure. */
export function noteIn(text: unknown): string {
  if (typeof text !== 'string' || text.indexOf('[') < 0) return '';
  const m = text.match(NOTE);
  return m ? m[0] : '';
}

/** Every note in this text, in order. Pure. */
export function notesIn(text: unknown): string[] {
  if (typeof text !== 'string' || text.indexOf('[') < 0) return [];
  return [...text.matchAll(new RegExp(NOTE.source, 'gu'))].map((m) => m[0]);
}

/** The words with every sentence that holds a note left out ("Call [your phone number] or
 *  email [your email address]. We reply the same day." keeps "We reply the same day."); words
 *  with no note come back as they were. What the writer drafts goes through this before
 *  anyone sees it. Pure. */
export function dropNotes(text: string): string {
  if (!noteIn(text)) return text;
  const MARK = '\u0001';
  return text.split('\n').map((line) => {
    if (!noteIn(line)) return line;
    // each note becomes one mark first, so a full stop inside a note never splits it in two; a
    // note that ends a sentence of its own ("[Add your hours.]") stays a sentence of its own
    const marked = line.replace(new RegExp(NOTE.source, 'gu'), (n) => (/[.!?…]\]$/.test(n) ? MARK + '.' : MARK));
    return marked.split(/(?<=[.!?…])\s+/).filter((part) => !part.includes(MARK)).join(' ');
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Keys whose strings are never words a visitor reads: kinds, ids, addresses of things, sizes.
const NOT_WORDS = new Set(['type', 'kind', 'id', 'of', 'url', 'href', 'link', 'src', 'variants', 'original', 'network', 'style', 'side',
  'size', 'align', 'aspect', 'column', 'gap', 'veil', 'background', 'edge', 'spacing', 'width', 'format', 'focal', 'directions_url',
  'image_id', 'image_ids', 'media_id', 'poster_id', 'file_id', 'photo_id', 'icon', 'key', 'variant', 'layout', 'lock', 'access']);
const looksLikeAddress = (s: string) => /^(?:https?:|mailto:|tel:|\/|#)/i.test(s.trim());

/** The first note anywhere in a value (a section, a list, a row), or ''. Pure. */
export function noteDeep(v: unknown, depth = 0): string {
  if (depth > 8 || v === null || v === undefined) return '';
  if (typeof v === 'string') return looksLikeAddress(v) ? '' : noteIn(v);
  if (Array.isArray(v)) { for (const x of v) { const n = noteDeep(x, depth + 1); if (n) return n; } return ''; }
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (NOT_WORDS.has(k)) continue;
      const n = noteDeep(x, depth + 1); if (n) return n;
    }
  }
  return '';
}

export interface OwnerNote { field: string; message: string; note: string; at?: { page: string; index: number } }

// a note as the sheet quotes it: whole when short, else its start
const quoted = (note: string) => `“${note.length > 64 ? note.slice(0, 62).trimEnd() + '…]' : note}”`;
const named = (s: unknown, max = 48) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t; };

const IDENTITY_PLACES: ReadonlyArray<[string, string]> = [
  ['business_name', 'Your business name'], ['tagline', 'Your tagline'], ['short_description', 'Your short description'],
  ['description', 'Your description'], ['story', 'Your story on the About page'], ['service_area', 'Where you work'],
  ['emergency_line', 'Your emergency line'], ['opening_more', 'The second line at the top of Home'], ['booking_label', 'The words on your booking button'], ['seo_title', 'Your title on Google'], ['seo_description', 'Your description on Google'],
];

/** Every place on the site that still has a note for the owner, each once, in the order the
 *  site reads: the business details, the hours, what the business offers, the questions, the
 *  reviews, the blog, then each section of the home page and the owner's pages, the menu, the
 *  bars. At most `max`. Pure. */
export function ownerNotes(c: SnapshotContent, opts: { template?: string | null; max?: number } = {}): OwnerNote[] {
  const out: OwnerNote[] = [];
  const max = opts.max ?? 20;
  const add = (field: string, place: string, note: string, at?: OwnerNote['at']) => {
    if (!note || out.length >= max) return;
    out.push({ field, note, message: `${place} has a note to fill in: ${quoted(note)}. Write the words visitors should read instead.`, ...(at ? { at } : {}) });
  };
  const i = (c.identity || {}) as Record<string, unknown>;
  for (const [k, place] of IDENTITY_PLACES) add(`identity.${k}`, place, noteIn(i[k]));
  const loc = c.locations?.[0];
  if (loc) {
    add('location.closednote', 'Your temporarily closed notice', noteIn(loc.temporarily_closed_note));
    for (const h of loc.holiday_exceptions || []) add('location.hours', `The special date ${named(h.date, 12)}`, noteIn(h.label));
  }
  const v = siteVocab(c.settings?.industry, opts.template), tw = tradeWords(v);
  for (const o of c.offerings || []) {
    const n = noteIn(o.name) || noteIn(o.description) || noteIn(o.price_text) || noteIn(o.category);
    add(`offerings.${o.id}`, `${o.name && !noteIn(o.name) ? `“${named(o.name)}”` : `A ${tw.one}`} on your ${tw.page}`, n);
  }
  for (const f of c.faqs || []) add(`faqs.${f.id}`, f.question && !noteIn(f.question) ? `The answer to “${named(f.question)}”` : 'A question on your FAQ page', noteIn(f.question) || noteIn(f.answer));
  for (const t of c.testimonials || []) add(`testimonials.${t.id}`, t.author && !noteIn(t.author) ? `The review from ${named(t.author, 32)}` : 'A review', noteIn(t.quote) || noteIn(t.author));
  for (const p of c.posts || []) add(`posts.${p.id}`, p.title && !noteIn(p.title) ? `The blog post “${named(p.title)}”` : 'A blog post', noteIn(p.title) || noteIn(p.excerpt) || noteIn(p.body_md));
  const s = (c.settings || {}) as NonNullable<SnapshotContent['settings']>;
  const walk = (page: string, pageWords: string, blocks: SiteBlock[] | undefined, src: number[] | undefined) => {
    (blocks || []).forEach((b, j) => {
      if (!b || typeof b !== 'object') return;
      const n = noteDeep(b); if (!n) return;
      const title = String((b as { title?: unknown }).title || '').trim();
      const index = Number.isInteger(src?.[j]) ? Number(src![j]) : j;
      add(page ? `page:${page}.blocks.${index}` : `blocks.${index}`, `${title && !noteIn(title) ? `“${named(title)}”` : sectionWords(b.type)} on ${pageWords}`, n, { page, index });
    });
  };
  walk('', 'your home page', s.blocks, s.blocks_src);
  for (const p of s.pages || []) {
    if (!p || !p.slug) continue;
    const title = String(p.title || p.slug);
    add(`page_settings.${p.slug}`, `The name of the page “${named(title)}”`, noteIn(p.title) || noteIn(p.lockTitle) || noteIn(p.lockNote));
    walk(p.slug, `the ${noteIn(title) ? p.slug : named(title)} page`, p.blocks, p.blocks_src);
  }
  for (const it of s.nav || []) add('nav', noteIn(it.label) ? 'A menu item' : `The menu item “${named(it.label)}”`, noteIn(it.label) || noteDeep((it.children || []).map((k) => k.label)));
  if (s.announcement) add('announcement', 'Your announcement bar', noteIn(s.announcement.text));
  if (s.popup) add('popup', 'Your pop-up', noteDeep(s.popup));
  for (const [key, seo] of Object.entries(s.page_seo || {})) add(`page_seo.${key}`, 'A page’s title or description on Google', noteDeep(seo));
  return out;
}
