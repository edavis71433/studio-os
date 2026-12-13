// ── The draft beside the questions in + New site (builder list item 481) ─────────────────────
// Squarespace shows three finished-looking pages with photos while its questions are still being
// answered, in about 70 seconds; here a believable first draft took 22 presses and 5 to 12 minutes,
// and the first whole page was seen only in the editor. + New site now draws the site its answers
// make, page by page, in the look picked, before Create is pressed: their name, their three services,
// their town, what makes them different in their own words, a Book a visit page and a first post when
// ticked, and photos: their own (from their questionnaire's project) or the kind's stand-in pictures.
//
// It is the site Create makes before any AI (agency/site_start.ts), drawn the way the editor draws a
// new site: any box still empty shows the editor's sample words (lib/sample_words.ts), never another
// business's facts. Nothing is saved and nothing is asked of the AI. Pure, apart from the one render.
import { getTemplate, latestTemplateVersion, renderSnapshot } from './render.ts';
import { startedSnapshot } from './template_openings.ts';
import { kindOpening } from './kind_openings.ts';
import { SAMPLE_WORDS } from './sample_words.ts';
import { standInFor, standInPath } from './stand_in.ts';
import { siteVocab, tradeWords } from './industry_vocab.ts';
import { bookingPageBlocks, ownWordsPlace, startDescription, welcomePost } from './new_site_answers.ts';
import type { StartAbout } from './new_site_answers.ts';
import type { MediaRef, Snapshot, SnapshotContent } from './render_types.ts';

export interface PreviewAsk {
  slug: string; industry: string; opening: string; name: string;
  about: StartAbout; make: { booking: boolean; blog: boolean };
  /** their own photos, already signed for showing: the first opens the home page, the next go on the services */
  photos: Array<{ url: string; alt: string }>;
}
export type PreviewPageKey = 'home' | 'services' | 'about' | 'contact' | 'book' | 'updates';
export interface PreviewPage { key: PreviewPageKey; label: string; file: string }

/** Previews carry no clock, so the same answers always draw the same page. */
export const PREVIEW_CREATED_AT = '2026-12-12T00:00:00.000Z';

const ref = (url: string, alt: string): MediaRef => ({ alt, variants: { w400: url, w800: url, w1600: url } });

/** The pages the draft has, in the menu's order, each with its file and its name in this kind's words. Pure. */
export function previewPages(ask: Pick<PreviewAsk, 'industry' | 'slug' | 'make' | 'about' | 'name'>): PreviewPage[] {
  const v = siteVocab(ask.industry || 'generic', ask.slug);
  const out: PreviewPage[] = [{ key: 'home', label: 'Home', file: 'index.html' }, { key: 'services', label: v.offeringLabel, file: `${v.offeringPath.replace(/^\//, '')}index.html` },
    { key: 'about', label: 'About', file: 'about/index.html' }];
  if (ask.make.blog && welcomePost(ask.name || SAMPLE_WORDS.business_name, ask.about)) out.push({ key: 'updates', label: 'Updates', file: 'updates/index.html' });
  out.push({ key: 'contact', label: 'Contact', file: 'contact/index.html' });
  if (ask.make.booking) out.push({ key: 'book', label: 'Book a visit', file: 'book-a-visit/index.html' });
  return out;
}

/** The site + New site's answers make, as the renderer reads it. Their facts where given, the editor's sample words
 *  where a box is still empty, photos on the opening and the services. Pure. */
export function previewContent(ask: PreviewAsk): SnapshotContent {
  const a = ask.about;
  const kindPhoto = ref(`/${standInPath(standInFor(ask.industry))}`, 'A stand-in picture of this kind of business');
  const photo = (i: number) => (ask.photos[i] ? ref(ask.photos[i].url, ask.photos[i].alt || 'A photo of the business') : kindPhoto);
  const category = tradeWords(siteVocab(ask.industry || 'generic', ask.slug)).category;
  const name = ask.name || SAMPLE_WORDS.business_name;
  const post = ask.make.blog ? welcomePost(name, a) : null;
  return {
    identity: {
      business_name: name, tagline: ownWordsPlace(a.different).tagline || SAMPLE_WORDS.tagline, opening_more: ownWordsPlace(a.different).opening_more || '', description: startDescription(a) || SAMPLE_WORDS.description,
      story: SAMPLE_WORDS.story, service_area: a.town, phone: '', email: '', social: {},
    },
    locations: [],
    offerings: a.services.map((s, i) => ({ id: `p${i + 1}`, name: s, category, description: '', price_text: '', sort_order: i + 1, media: photo(i + 1), is_visible: true })),
    testimonials: [], faqs: [], redirects: [],
    posts: post ? [{ id: 'p-welcome', ...post, published_at: PREVIEW_CREATED_AT }] : [],
    settings: {
      category_order: [], industry: ask.industry || 'generic', cover: photo(0),
      ...(ask.make.booking ? { pages: [{ slug: 'book-a-visit', title: 'Book a visit', blocks: bookingPageBlocks(a.services) }] } : {}),
    },
  } as unknown as SnapshotContent;
}

/** One rendered page made safe for a frame: its style sheet inside it, no scripts, photos and fonts from the app.
 *  The same cleaning "See it full size" uses (lib/kind_samples.ts). Pure. */
export function framePage(files: Record<string, string>, file: string): string | null {
  let html = files[file];
  if (typeof html !== 'string') return null;
  const css = Object.keys(files).find((k) => k.startsWith('assets/') && k.endsWith('.css'));
  if (css) html = html.replace(/<link rel="stylesheet" href="[^"]*">/, () => `<style>${files[css]}</style>`);
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, '')
    .replace(/<link\b[^>]*\brel="(?:preload|prefetch|modulepreload|preconnect|dns-prefetch|manifest|icon|apple-touch-icon|alternate|canonical)"[^>]*>/gi, '')
    .replace(/<source\b[^>]*>/gi, '')
    .replace(/\s(?:srcset|sizes)="[^"]*"/gi, '')
    .replaceAll('https://example.com', '');
}

/** One page of the draft, drawn in the design picked (and the kind's opening, when one is picked), or null for a
 *  design or an opening that isn't offered, or a page the draft doesn't have. */
export async function previewPage(ask: PreviewAsk, page: PreviewPageKey): Promise<{ html: string; pages: PreviewPage[] } | null> {
  const version = latestTemplateVersion(ask.slug);
  if (!version || !getTemplate(ask.slug, version)) return null;
  if (ask.opening && kindOpening(ask.opening)?.design !== ask.slug) return null;
  const pages = previewPages(ask);
  const want = pages.find((p) => p.key === page);
  if (!want) return null;
  const snap: Snapshot = { content: previewContent(ask), content_contract_version: 1, template_slug: ask.slug, template_version: version, created_at: PREVIEW_CREATED_AT };
  const files = await renderSnapshot(startedSnapshot(snap, ask.opening), { baseUrl: 'https://example.com' });
  const html = framePage(files as Record<string, string>, want.file);
  return html ? { html, pages } : null;
}
