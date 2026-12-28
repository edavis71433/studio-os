// ── Pages and sections that travel (builder list item 145, Nov 2026 review) ──
// Duplicate site used to start a new site from another one's SETUP only (a
// starter kit: services, FAQs, voice, colors), so "start the next plumber from
// the last plumber" still meant rebuilding every page. Now the pages travel too:
// the sections on Home and on every page, the menu, the section order and the
// header and footer choices, the look's own CSS, saved sections that are linked
// in, and true copies of the photos and files those sections use. A site can
// also be saved as "my template" (a starter kit that carries its pages): new
// sites start from it the same way.
//
// What never travels: business details, hours, reviews, testimonials, posts,
// enquiries, bookings, contacts, the domain, billing, the logo and brand kit, the
// search titles, the announcement bar, and the menu's links to other websites,
// email or phone. The words in the sections come across as they are, with the
// old business's name swapped for the new one. Builder item 512: a form comes
// across without its own alert addresses (item 543) and its thank-you link, which
// belong to the old business (formsForCopy below).
//
// So nothing from one client reaches another's live site by accident, the copy
// is RECORDED on the new site (a reserved row, lib/reserved_store.ts): a print
// of every section and the photos as they arrived. Until each is changed, or the
// studio presses Keep on the site's card, publishing lists them as one thing to
// finish (routes/room.ts and routes/publish.ts read copiedBlocker below).
//
// This module is pure; agency/kit_io.ts does the reads and writes.
import { mediaIdsIn } from './dam.ts';
import { listWords } from './setup_waiting.ts';
import { MAX_LAYOUT_MEDIA } from './site_limits.ts';
export { MAX_LAYOUT_MEDIA };

/** The settings columns that carry a site's pages, sections and menu. */
export const LAYOUT_COLUMNS = ['blocks', 'pages', 'nav', 'sections_order', 'sections_hidden', 'hero_layout', 'nav_style', 'footer_hours', 'footer_social'] as const;
export type LayoutColumn = typeof LAYOUT_COLUMNS[number];

export interface LayoutMedia { id: string; storage_path: string; mime: string; alt_text: string; bytes: number | null; width: number | null; height: number | null; focal_x: number | null; focal_y: number | null; words?: string; owners?: string[] }   // words: what its description was there, when nobody wrote it (item 776); owners: whose it was, customer ids (item 1229, lib/page_photo_owners.ts)
export interface LayoutLibraryItem { id: string; name: string; payload: unknown }
/** A site's pages and sections, ready to land on another site. */
export interface SiteLayout {
  v: 1;
  from_name: string;              // the business the words were written for: swapped for the new name
  from_label: string;             // how the copy is named on the new site ("Bistro Nine", "your Florist template")
  template_slug: string | null;   // the look
  settings: Partial<Record<LayoutColumn, unknown>>;
  custom_css: string;
  library: LayoutLibraryItem[];
  media: LayoutMedia[];
  left?: PhotosLeft;              // the photos and files that didn't come along, when there are any
}

/** The copy, recorded on the new site. */
export interface CopiedRecord {
  from: string;                    // from_label
  at: string;
  sections: string[];              // a print of each section as it arrived
  media: string[];                 // the new site's own copies of the photos and files
  kept: boolean;                   // the studio said "keep them as they are"
  // builder item 1205: what else landed (lib/copied_words.ts), each there only when it holds something
  services?: string[];             // a print of each service
  questions?: string[];            // …of each question and its answer
  setup?: Record<string, string>;  // …of each part of the set-up that holds words, by its key (lib/kit_setup.ts setupBase)
  ways?: string[];                 // …of each phone number, email and address in what was copied, wherever it was
  going?: string;                  // builder item 1231: a copy that hasn't finished: until when it may still be going (lib/copied_record.ts startCopy)
}
/** Builder item 1190: how many photos and files stayed behind, so the page can say it: past the
 *  first MAX_LAYOUT_MEDIA, or one the storage wouldn't copy. A part is there only when it isn't 0. */
export interface PhotosLeft { photos_over?: number; photos_failed?: number }
/** The parts of it that hold something. Pure. */
export function photosLeft(over: number, failed: number): PhotosLeft {
  return { ...(over > 0 ? { photos_over: over } : {}), ...(failed > 0 ? { photos_failed: failed } : {}) };
}
/** The photos and files one copy takes: the first ones as the sections use them (`ids`: Home from
 *  the top, then each page), whatever order they were read in, and how many are past the last. Pure. */
export function firstPhotos<T extends { id: string }>(ids: string[], found: T[]): { media: T[]; over: number } {
  const at = new Map(ids.map((id, i) => [id.toLowerCase(), i]));
  const inOrder = found.slice().sort((a, b) => (at.get(String(a.id).toLowerCase()) ?? ids.length) - (at.get(String(b.id).toLowerCase()) ?? ids.length));
  return { media: inOrder.slice(0, MAX_LAYOUT_MEDIA), over: Math.max(0, inOrder.length - MAX_LAYOUT_MEDIA) };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The menu as it travels: links to the site's own pages only. A link to
 *  another website, an email address or a phone number belongs to the old
 *  business, so it stays behind (and a dropdown keeps only its own pages).
 *  A menu folder (builder item 48) has no page of its own: it travels with the
 *  pages in it, and only when one is left (item 196). Pure. */
export function menuForCopy(nav: unknown): unknown[] {
  // item 225: a jump to a named part of one of its own pages travels too
  const own = (href: unknown) => { const v = String(href ?? '').trim(); return v === '/' || /^\/[a-z0-9][a-z0-9-]*\/$/.test(v) || /^\/(?:[a-z0-9][a-z0-9-]*\/)?#[a-z0-9][a-z0-9-]*$/.test(v); };
  const out: unknown[] = [];
  for (const it of Array.isArray(nav) ? nav : []) {
    const folder = isObj(it) && it.folder === true;
    if (!isObj(it) || (!folder && !own(it.href))) continue;
    const kids = Array.isArray(it.children) ? it.children.filter((c) => isObj(c) && own(c.href)) : [];
    const { children: _drop, ...top } = it;
    if (folder && !kids.length) continue;
    out.push(kids.length ? { ...top, children: kids } : top);
  }
  return out;
}

/** Builder item 512: every form in a value as it travels to another site. A form's own
 *  alert addresses (item 543, never drawn on the page) are the old business's people, so a
 *  copy kept them silently and sent the new site's enquiries to another business; its
 *  thank-you link is the old business's page. Both stay behind: the copy alerts the new
 *  site's usual address and shows its thank-you words. A form is found wherever it sits:
 *  a Form section, a Form block inside a Blocks section (item 57), a saved section.
 *  Returns a copy; the value itself is never changed. Pure. */
export function formsForCopy<T>(value: T, key = '', depth = 0): T {
  if (depth > 14) return value;
  if (Array.isArray(value)) return value.map((x) => formsForCopy(x, key, depth + 1)) as unknown as T;
  if (!isObj(value)) return value;
  const form = Array.isArray(value.fields) && (value.type === 'form' || key === 'form');
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(value)) {
    if (form && (k === 'notify' || k === 'redirect_url')) continue;
    out[k] = formsForCopy(x, k, depth + 1);
  }
  return out as T;
}

/** Every id in `map` (old → new) swapped wherever it sits in a value. Pure. */
export function swapIds<T>(value: T, map: Record<string, string>, depth = 0): T {
  if (depth > 14) return value;
  // builder item 758 (review Dec 13, L09 #11): only the map's own ids. A plain lookup found the object's built-in
  // functions for "constructor", "toString" or "valueOf", and a heading reading "Constructor" saved as {}.
  if (typeof value === 'string') { const k = value.toLowerCase(); const hit = Object.hasOwn(map, k) ? map[k] : undefined; return (typeof hit === 'string' ? hit : value) as unknown as T; }
  if (Array.isArray(value)) return value.map((x) => swapIds(x, map, depth + 1)) as unknown as T;
  if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, swapIds(x, map, depth + 1)])) as T;
  return value;
}

// words only: never an id, a type, a link or a style choice
export const NOT_WORDS: ReadonlySet<string> = new Set(['id', 'ref', 'type', 'href', 'url', 'link', 'directions_url', 'look', 'style', 'variant', 'side', 'aspect', 'kind', 'slug', 'show_from', 'show_until']);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The old business's name swapped for the new one in the words of a value:
 *  whole words, exact case, never inside a link, an id or a style choice. Pure. */
export function swapName<T>(value: T, from: string, to: string): T {
  const f = String(from || '').trim(), t = String(to || '').trim();
  if (f.length < 2 || !t || f === t) return value;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(f)}(?![\\p{L}\\p{N}])`, 'gu');
  const walk = (v: unknown, key: string, depth: number): unknown => {
    if (depth > 14) return v;
    if (typeof v === 'string') return NOT_WORDS.has(key) || /^(https?:|mailto:|tel:|\/)/i.test(v) ? v : v.replace(re, () => t);
    if (Array.isArray(v)) return v.map((x) => walk(x, key, depth + 1));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k, depth + 1)]));
    return v;
  };
  return walk(value, '', 0) as T;
}

/** The photos and files a layout's sections use: every media id in the home and
 *  page sections and in the saved sections they link to (lib/dam.ts mediaIdsIn). Pure. */
export function layoutMediaIds(settings: Partial<Record<LayoutColumn, unknown>>, library: Array<{ payload: unknown }> = []): string[] {
  const ids = new Set<string>();
  mediaIdsIn(settings.blocks, ids);
  for (const p of Array.isArray(settings.pages) ? settings.pages : []) if (isObj(p)) mediaIdsIn(p.blocks, ids);
  for (const it of library) mediaIdsIn(it.payload, ids);
  return [...ids];
}

/** The saved sections a layout links to (blocks of type "linked"). Pure. */
export function layoutLinkedIds(settings: Partial<Record<LayoutColumn, unknown>>): string[] {
  const ids = new Set<string>();
  const scan = (blocks: unknown) => { for (const b of Array.isArray(blocks) ? blocks : []) if (isObj(b) && b.type === 'linked' && typeof b.ref === 'string') ids.add(b.ref.toLowerCase()); };
  scan(settings.blocks);
  for (const p of Array.isArray(settings.pages) ? settings.pages : []) if (isObj(p)) scan(p.blocks);
  return [...ids];
}

/** How much a layout carries, in the words a dialog uses. Pure. */
export function layoutCounts(settings: Partial<Record<LayoutColumn, unknown>>): { pages: number; sections: number; menu: number } {
  const pages = Array.isArray(settings.pages) ? settings.pages.filter(isObj) : [];
  const home = Array.isArray(settings.blocks) ? settings.blocks.length : 0;
  const sections = home + pages.reduce((n, p) => n + (Array.isArray(p.blocks) ? p.blocks.length : 0), 0);
  return { pages: pages.length, sections, menu: Array.isArray(settings.nav) ? settings.nav.length : 0 };
}

// ── the print of a section (as the publish snapshot draws it) ──
// Taken from the SNAPSHOT (lib/serializer.ts): sections as they would publish,
// photos as their paths, so a section prints the same until its words or photos
// change. Its look, colors and timing don't count: restyling isn't rewriting.
const STYLE_KEYS = new Set(['look', 'style', 'show_from', 'show_until', 'bg', 'theme', 'variant']);
// sections that carry nothing of the old business: no words, no photos of theirs
const NOTHING_OF_THEIRS = new Set(['divider', 'toc', 'reviews_wall']);
// a photo prints as its file and its words, not its sizes: a new look (template)
// asks for other sizes, and that isn't a new photo. Nor is a new way of making the files
// (the '.v2' mark, lib/photo_files.ts): a section copied before it still prints the same.
const photoKey = (m: Record<string, unknown>): string => {
  const paths = Object.values(isObj(m.variants) ? m.variants : {}).map((p) => String(p).replace(/-\d+(?:\.v\d+)?\.[a-z0-9]+$/i, '')).sort();
  return JSON.stringify({ alt: m.alt ?? '', file: paths[0] || String(m.original || '') });
};
function canon(v: unknown, depth = 0): string {
  if (depth > 16) return '';
  if (Array.isArray(v)) return `[${v.map((x) => canon(x, depth + 1)).join(',')}]`;
  if (isObj(v) && (isObj(v.variants) || typeof v.original === 'string')) return photoKey(v);
  if (isObj(v)) return `{${Object.keys(v).filter((k) => !STYLE_KEYS.has(k) && v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k], depth + 1)}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
/** cyrb53: a quick 53-bit string hash, as hex. Pure. */
export function print53(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
// `slug` and `index` say where the section sits ('' is Home), so the publish item can open it (item 196)
export interface PrintedSection { print: string; page: string; title: string; slug: string; index: number }
const SECTION_WORD: Record<string, string> = { richtext: 'Text', image_text: 'Image and text', image: 'Image', gallery: 'Gallery', carousel: 'Slideshow', team: 'Team', cards: 'Cards', columns: 'Columns', features: 'Features', stats: 'Numbers', process: 'Steps', pricing: 'Prices', faq: 'FAQ', accordion: 'Questions', tabs: 'Tabs', cta: 'Call to action', title: 'Title', video: 'Video', map: 'Map', events: 'Events', social: 'Social links', partners: 'Logos', before_after: 'Before and after', spotlight: 'Spotlight', form: 'Form', booking: 'Booking', appointment: 'Appointments', newsletter: 'Newsletter', certifications: 'Credentials', service_areas: 'Service areas', reviews: 'Rating', progress: 'Progress', buttons: 'Buttons', download: 'Download', link_list: 'Links', table: 'Table', freeform: 'Free-form', stack: 'Blocks' };
/** What a section is called on the list: its heading, or what kind of section it is. Pure. */
export const sectionName = (b: Record<string, unknown>): string => String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 40) || SECTION_WORD[String(b.type)] || 'A section';
/** Where the editor keeps the snapshot's section `i` (`src`: its list's blocks_src): one that draws nothing here, such as a
 *  reviews wall on a new site, is left out of the snapshot, so counting the rest opened the section before the right one. */
export const keptAt = (src: unknown, i: number): number => (Array.isArray(src) && Number.isInteger(src[i]) ? src[i] : i);
/** Every section of a snapshot, printed, with its page and a name for it. Pure. */
export function printSections(content: unknown): PrintedSection[] {
  const settings = isObj(content) && isObj(content.settings) ? content.settings : {};
  const out: PrintedSection[] = [];
  const add = (blocks: unknown, page: string, slug: string, src: unknown) => {
    (Array.isArray(blocks) ? blocks : []).forEach((b, i) => {
      if (!isObj(b) || NOTHING_OF_THEIRS.has(String(b.type))) return;
      out.push({ print: print53(canon(b)), page, title: sectionName(b), slug, index: keptAt(src, i) });
    });
  };
  add(settings.blocks, 'Home', '', settings.blocks_src);
  for (const p of Array.isArray(settings.pages) ? settings.pages : []) if (isObj(p)) add(p.blocks, String(p.title || p.slug || 'A page').slice(0, 40), String(p.slug || ''), p.blocks_src);
  return out;
}

/** The prints of one page's sections ('' = Home), as printSections makes them: what a
 *  saved page brought when it landed (builder list item 216). Pure. */
export function printPageSections(content: unknown, slug: string): string[] {
  const settings = isObj(content) && isObj(content.settings) ? content.settings : {};
  const page: unknown = slug === '' ? null : (Array.isArray(settings.pages) ? settings.pages : []).find((p) => isObj(p) && p.slug === slug);
  const blocks = slug === '' ? settings.blocks : isObj(page) ? page.blocks : undefined;
  return (Array.isArray(blocks) ? blocks : []).filter((b) => isObj(b) && !NOTHING_OF_THEIRS.has(String(b.type))).map((b) => print53(canon(b)));
}

/** Builder item 1205: one copied thing by name, and where it is changed: a section (`at`), or a place the editor
 *  opens (`go`: a service or a question by its id, a tab of the editor, "/page.html#part" for a page of its own). */
export interface CopiedPlace { words: string; at?: { page: string; index: number }; go?: string; setup?: true }
/** What is left of the words that aren't sections. `ways`: the places that hold a way to reach somebody else; `links`: a link to their website (item 1235). `offering`: what this kind of business sells, one and many. */
export interface CopiedWordsLeft { ways: CopiedPlace[]; links?: CopiedPlace[]; services: CopiedPlace[]; questions: CopiedPlace[]; setup: CopiedPlace[]; offering: [string, string] }
/** The row of the publish list. */
export interface CopiedStop { field: string; message: string; at?: { page: string; index: number }; go?: string }

/** What is still exactly as it was copied: the sections whose print hasn't
 *  changed, and the copied photos still in use. Nothing once the studio kept
 *  them. Pure. */
export function copiedLeftovers(record: CopiedRecord | null | undefined, content: unknown, usedMediaIds: Iterable<string>): { sections: PrintedSection[]; photos: number } {
  if (!record || record.kept) return { sections: [], photos: 0 };
  const prints = new Set(record.sections || []);
  const sections = printSections(content).filter((s) => prints.has(s.print));
  const copied = new Set((record.media || []).map((m) => String(m).toLowerCase()));
  let photos = 0;
  for (const id of new Set([...usedMediaIds].map((x) => String(x).toLowerCase()))) if (copied.has(id)) photos++;
  return { sections, photos };
}

/** The one thing to finish before publishing while copied words or photos are
 *  untouched — never naming the other business, since the site's owner may read
 *  it too. Null when nothing is left. `at` is the first such section, which the
 *  editor's Fix opens; the studio's Keep sits beside it there, and a client is
 *  told to ask their studio (item 196: the old words sent a client to Sites, a
 *  page only the studio has). Pure. */
export function copiedBlocker(left: { sections: PrintedSection[]; photos: number; words?: CopiedWordsLeft }): CopiedStop | null {
  const n = left.sections.length, p = left.photos, w = left.words;
  if (!n && !p && !w) return null;
  const byPage = new Map<string, string[]>();
  for (const s of left.sections) byPage.set(s.page, [...(byPage.get(s.page) || []), s.title]);
  const where = [...byPage].slice(0, 4).map(([page, titles]) => `${page}: ${titles.slice(0, 3).join(', ')}${titles.length > 3 ? '…' : ''}`).join('; ');
  // builder item 1205: first what reaches the other business, last the photos; services, questions and set-up between
  const named = (xs: CopiedPlace[]) => ` (${xs.slice(0, 3).map((x) => x.words).join(', ')}${xs.length > 3 ? '…' : ''})`;
  const many = (k: number, one: string, more: string) => `${k} ${k === 1 ? one : more}`;
  const ways = w?.ways || [];
  // item 1235: a link to the other business's website, where the words around it were rewritten; what still stands as copied is named below with all of it
  const links = (w?.links || []).filter((l) => (l.setup ? !w!.setup.some((x) => x.words === l.words) : !left.sections.some((x) => x.slug === l.at?.page && x.index === l.at?.index)));
  const inPlaces = (l: CopiedPlace[]) => ` in ${many(l.length, 'place', 'places')} (${l.slice(0, 4).map((x) => x.words).join('; ')}${l.length > 4 ? `; and ${l.length - 4} more` : ''})`;
  const what = listWords([
    ways.length ? `a phone number, an email or an address${inPlaces(ways)}` : '',
    links.length ? `a link to another website${inPlaces(links)}` : '',
    n ? `${n} section${n === 1 ? '' : 's'}${where ? ` (${where}${byPage.size > 4 ? '; …' : ''})` : ''}` : '',
    w?.services.length ? many(w.services.length, w.offering[0], w.offering[1]) + named(w.services) : '',
    w?.questions.length ? many(w.questions.length, 'question', 'questions') + named(w.questions) : '',
    w?.setup.length ? 'set-up words' + named(w.setup) : '',
    p ? `${p} photo${p === 1 ? '' : 's'}` : '',
  ].filter(Boolean));
  // the first of those, else the first section, else the first of the rest: what the editor's button opens
  const sec = left.sections[0];
  const first: CopiedPlace | undefined = ways[0] || links[0] || (sec ? { words: '', at: { page: sec.slug, index: sec.index } } : w ? [...w.services, ...w.questions, ...w.setup][0] : undefined);
  return { field: 'copied', message: `Still exactly as copied from another site: ${what}. Change them for this business before publishing.`, ...(first?.at ? { at: first.at } : {}), ...(first?.go ? { go: first.go } : {}) };
}

/** A stored record, read safely: anything malformed is no record. Pure. */
export function normalizeCopied(raw: unknown): CopiedRecord | null {
  if (!isObj(raw)) return null;
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.map(String).filter(Boolean).slice(0, max) : []);
  const more: Partial<CopiedRecord> = {};
  for (const k of ['services', 'questions', 'ways'] as const) { const l = list(raw[k], k === 'ways' ? MAX_PRINTS * 3 : MAX_PRINTS); if (l.length) more[k] = l; }
  const setup = isObj(raw.setup) ? Object.entries(raw.setup).filter(([k, v]) => k && typeof v === 'string' && v).slice(0, MAX_PRINTS) as Array<[string, string]> : [];
  if (setup.length) more.setup = Object.fromEntries(setup);
  if (typeof raw.going === 'string' && raw.going) more.going = raw.going;
  return { from: String(raw.from || '').slice(0, 120), at: String(raw.at || ''), sections: list(raw.sections, MAX_PRINTS), media: list(raw.media, MAX_LAYOUT_MEDIA * 2), kept: raw.kept === true, ...more };
}
const MAX_PRINTS = 400;
/** Is there anything on it? One that was only begun, or that brought no words and no photos, says nothing of a copy. Pure. */
export const holdsCopied = (r: CopiedRecord): boolean => [r.sections, r.media, r.services, r.questions, r.ways, Object.keys(r.setup || {})].some((l) => !!l?.length);
/** What just landed joins the record: an open one keeps its leftovers, one already kept starts again with this. Pure. */
export function joinCopied(was: CopiedRecord | null, from: string, at: string, add: Partial<Omit<CopiedRecord, 'from' | 'at' | 'kept'>>): CopiedRecord {
  const old = was && !was.kept ? was : null;
  const both = (k: 'sections' | 'media' | 'services' | 'questions' | 'ways') => [...new Set([...(old?.[k] || []), ...(add[k] || [])])];
  return normalizeCopied({ from: old && holdsCopied(old) ? old.from : from, at, kept: false, going: was?.going, sections: both('sections'), media: both('media'), services: both('services'), questions: both('questions'), ways: both('ways'), setup: { ...old?.setup, ...add.setup } })!;
}
