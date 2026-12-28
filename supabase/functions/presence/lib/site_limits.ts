// ── Builder item 527: the size limits a real site reaches, said before they are reached ─────
// The whole-product check of Nov 29 2026 ran the real publish code: page 21 was saved and then
// silently never published; post 51, review 13, question 21, service 81 or location 3 stopped
// the WHOLE site from publishing with a message about "this template"; a site held 100 files. A
// law office posting weekly gets there in a year, and from that day a change of opening hours
// can't go live. Now:
//   - the numbers are raised where the site can carry them: 40 pages of its own, the newest 200
//     updates, 200 services or menu items, 50 typed reviews (the home page shows three), 60
//     questions, 500 files. Two locations stay: the templates draw two, and the editor keeps two.
//   - the editor shows the count before each limit ("38 of 40 pages", from 75% on) and refuses
//     the one past it with a sentence; the server refuses it at save with the same sentence.
//   - one long list never stops a publish: the site draws the first ones (the newest updates) and
//     the publish says which list is over and what comes off.
// The template's manifest keeps each list's number; these are the defaults it is checked against
// and the numbers the eight manifests carry. Pure.
import type { SnapshotContent, TemplateManifest } from './render_types.ts';

/** The pages of its own a site holds. The save refuses one more, and the publish draws this many. */
export const PAGES_MAX = 40;
/** Builder item 1245: the items at the top of a menu. More than the menu a site builds by itself can have (its six pages
 *  and PAGES_MAX of its own), so nothing is cut from one: the save refuses one more, the publish draws every one. */
export const NAV_MAX = 60;
/** The sections one page holds, Home or a page of its own: what the save takes (routes/content.ts), what the
 *  site draws (lib/site_blocks.ts) and what a page saved to the studio keeps (lib/saved_pages.ts). One number
 *  since builder item 1193: a saved page kept the first 32 of 64 and said nothing. */
export const SECTIONS_MAX = 64;
/** The sentence for a page with more, by its name. Pure. */
export const tooManySections = (title: string): string => `“${title}” has more than ${SECTIONS_MAX} sections, the most a page holds. Take one out, then save again.`;
/** The photos and files that come along with one site's pages, a template or a saved page (lib/site_layout.ts). sites.html
 *  and presence-edit.js say it too. */
export const MAX_LAYOUT_MEDIA = 80;
/** Each list's number, as the eight templates' manifests carry it. */
export const LIST_LIMITS = { posts: 200, offerings: 200, testimonials: 50, faqs: 60, locations: 2, media: 500 } as const;
export type ListKey = keyof typeof LIST_LIMITS;
/** The count shows from this share of the limit on: "30 of 40 pages". */
export const NEAR_SHARE = 0.75;

/** The limit for a list: the template's own number, else the default. Pages are the site's own. */
export function limitFor(manifest: Pick<TemplateManifest, 'entities'> | null | undefined, key: ListKey | 'pages'): number {
  if (key === 'pages') return PAGES_MAX;
  const own = Number(manifest?.entities?.[key]?.max);
  return Number.isFinite(own) && own > 0 ? own : LIST_LIMITS[key];
}

/** Every list's limit, for the editor (GET /site `limits`). */
export function limitsFor(manifest: Pick<TemplateManifest, 'entities'> | null | undefined): Record<ListKey | 'pages', number> {
  return { pages: PAGES_MAX, posts: limitFor(manifest, 'posts'), offerings: limitFor(manifest, 'offerings'), testimonials: limitFor(manifest, 'testimonials'),
    faqs: limitFor(manifest, 'faqs'), locations: limitFor(manifest, 'locations'), media: limitFor(manifest, 'media') };
}

/** Is the count close enough to its limit to say it? */
export function nearLimit(n: number, max: number): boolean {
  return max > 0 && n >= Math.ceil(max * NEAR_SHARE);
}

/** "18 of 20 pages". Pure. */
export function countWords(n: number, max: number, many: string): string {
  return `${Math.max(0, Math.round(n)).toLocaleString('en-US')} of ${max.toLocaleString('en-US')} ${many}`;
}

/** The sentence that refuses the one past the limit, in the list's own words ("pages of its
 *  own", "questions"). Pure. */
export function fullSentence(max: number, many: string): string {
  return `Your site holds up to ${max.toLocaleString('en-US')} ${many}. Remove one before adding another.`;
}

// builder item 740: a tie keeps the order the list was read in, which the serializer reads as the editor does
// (order, then created, then id); an id order here drew two services tied at 0 the other way round from the editor
const bySort = <T extends { sort_order?: number; id?: string }>(arr: readonly T[]): T[] =>
  [...arr].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
const newestFirst = <T extends { published_at?: string | null }>(arr: readonly T[]): T[] =>
  [...arr].sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));

/** The lists as the site draws them: each cut to its limit, the first ones in their order (the
 *  newest updates). Nothing is cut when nothing is over, and the snapshot itself is never changed:
 *  the draft and the kept version keep every item. Pure. */
export function withinLimits(c: SnapshotContent, manifest: Pick<TemplateManifest, 'entities'> | null | undefined): SnapshotContent {
  const over = (key: ListKey, n: number) => n > limitFor(manifest, key);
  const posts = c.posts || [], offerings = c.offerings || [], testimonials = c.testimonials || [], faqs = c.faqs || [], locations = c.locations || [];
  if (!over('posts', posts.length) && !over('offerings', offerings.length) && !over('testimonials', testimonials.length) && !over('faqs', faqs.length) && !over('locations', locations.length)) return c;
  const keepFirst = <T extends { sort_order?: number; id?: string }>(key: ListKey, arr: readonly T[]): T[] => {
    if (!over(key, arr.length)) return arr as T[];
    const kept = new Set(bySort(arr).slice(0, limitFor(manifest, key)));
    return arr.filter((x) => kept.has(x));
  };
  const keptPosts = over('posts', posts.length) ? new Set(newestFirst(posts).slice(0, limitFor(manifest, 'posts'))) : null;
  return {
    ...c,
    posts: keptPosts ? posts.filter((p) => keptPosts.has(p)) : posts,
    offerings: keepFirst('offerings', offerings),
    testimonials: keepFirst('testimonials', testimonials),
    faqs: keepFirst('faqs', faqs),
    locations: over('locations', locations.length) ? locations.slice(0, limitFor(manifest, 'locations')) : locations,
  };
}

/** The publish's warnings for lists over their limits: which list, how many show, and what comes
 *  off, in the trade's own words. Never a blocker. Pure. */
export function overLimitWarnings(c: SnapshotContent, manifest: Pick<TemplateManifest, 'entities'> | null | undefined, words: { one: string; many: string; page: string }): Array<{ field: string; message: string }> {
  const out: Array<{ field: string; message: string }> = [];
  const n = (x: number) => x.toLocaleString('en-US');
  const posts = (c.posts || []).length, off = (c.offerings || []).length, tes = (c.testimonials || []).length, faq = (c.faqs || []).length, loc = (c.locations || []).length;
  const L = (k: ListKey) => limitFor(manifest, k);
  if (posts > L('posts')) out.push({ field: 'posts', message: `Your site shows the newest ${n(L('posts'))} of your ${n(posts)} updates, so the oldest ${n(posts - L('posts'))} come off it when you publish. Unpublish old ones you can let go, so you choose which stay.` });
  if (off > L('offerings')) out.push({ field: 'offerings', message: `Your ${words.page} shows the first ${n(L('offerings'))} of your ${n(off)} ${words.many}. The last ${n(off - L('offerings'))} aren’t on the site until you take some off.` });
  if (tes > L('testimonials')) out.push({ field: 'testimonials', message: `Your site keeps the first ${n(L('testimonials'))} of your ${n(tes)} reviews. The last ${n(tes - L('testimonials'))} aren’t on the site until you take some off.` });
  if (faq > L('faqs')) out.push({ field: 'faqs', message: `Your Questions page shows the first ${n(L('faqs'))} of your ${n(faq)} questions. The last ${n(faq - L('faqs'))} aren’t on the site until you take some off.` });
  if (loc > L('locations')) out.push({ field: 'locations', message: `Your site shows ${n(L('locations'))} locations. The other ${n(loc - L('locations'))} ${loc - L('locations') === 1 ? 'isn’t' : 'aren’t'} on the site.` });
  return out;
}
