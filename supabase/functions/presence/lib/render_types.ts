// ── The frozen rendering contract (M3.5 §3 / M3.75) ─────────────────────────
//   render(snapshot, manifest, siteConfig) → FileMap
// The renderer knows nothing about Netlify, HTTP, auth, databases, or users.
// Pure: no network, no clock beyond snapshot timestamps, no randomness.

/** path -> file contents. Text files as strings; binary (none in 1.0.0) as bytes. */
export type FileMap = Record<string, string | Uint8Array>;

export interface SiteConfig {
  /** canonical absolute origin, no trailing slash, e.g. https://bacchuskitchen.com */
  baseUrl: string;
  /** reserved seams (M3.5 ⟐4) — optional now, additive later */
  locale?: string;
  brand?: { credit?: string };
  /** inquiry-form endpoint; when absent the contact page renders a mailto CTA (M5 wires it) */
  formEndpoint?: string;
  /** Phase BK: the public native-booking API base (…/book/:siteId); the booking
   *  block's first-party enhancer reads it to call /types, /slots, and POST a booking. */
  bookEndpoint?: string;
  /** AN-2: the site id, baked into the injected first-party analytics tracker. */
  siteId?: string;
}

/** One editable navigation entry. `href` is an internal path ("/", "/about/", a
 *  "/{slug}/" page) or a safe external URL; `children` (optional) is a single-level
 *  dropdown. Labels/hrefs are validated + capped by the serializer. A `folder` (builder
 *  list item 48) is a heading with no page of its own: its href is empty and it always
 *  has children, which its dropdown lists. */
export interface NavItem { label: string; href: string; folder?: true; children?: Array<{ label: string; href: string }> }

export interface HoursInterval { open: string; close: string }
export interface HoursDay { day: string; closed: boolean; intervals: HoursInterval[] }
export interface HolidayException { date: string; label: string; closed: boolean; intervals?: HoursInterval[] }

export interface LocationContent {
  address_line1: string; address_line2?: string; city: string; region: string;
  postal_code: string; country: string; phone?: string; timezone: string;
  hours: HoursDay[]; holiday_exceptions?: HolidayException[];
  temporarily_closed?: boolean; temporarily_closed_note?: string;
  /** Builder list item 127 (0182): a second location's name for itself ("Glendale"), and
   *  true when it keeps the main location's hours. Only ever on locations[1]. */
  label?: string; same_hours?: true;
  /** Builder list item 334 (0255): the business goes to its customers. Only ever on
   *  locations[0], and only when true, so every other site is unchanged. The site then shows
   *  identity.service_area where the address was and offers no directions. */
  goes_to_customers?: true;
  /** Builder item 472 (0441): By appointment (no hours drawn, no Open now) or Open 24 hours. Absent:
   *  the weekly hours, as always. Only on locations[0]. */
  hours_mode?: 'appointment' | 'always';
}

export interface SnapshotContent {
  identity: {
    business_name: string; description: string; phone: string; email: string;
    tagline?: string; story?: string; service_area?: string;
    booking_url?: string; ordering_url?: string;
    social?: Record<string, string>;
    seo_title?: string; seo_description?: string;
    /** Builder list item 127 (0182): one sentence, 150 characters at most, the line Google, AI
     *  assistants and directories quote. Only present when set. */
    short_description?: string;
    /** Builder list item 469 (0312): a trade's emergency line, 90 characters at most, shown beside
     *  Open now in the strip under the welcome. Only present when set. */
    emergency_line?: string;
    /** Builder item 619: a second line under the first at the top of Home. */
    opening_more?: string;
    /** Builder item 619: the words on the booking button; absent means the kind of business's own. */
    booking_label?: string;
  };
  /** M7 (reconciliation §9): locations is a LIST — v1 carries exactly one.
   *  Multi-location becomes an additive change, not a contract major. Builder list item
   *  127: a second location, when the business has one, is locations[1]. */
  locations: LocationContent[];
  /** M7: presentation settings — offering section (category) display order.
   *  Phase V (additive, all optional): logo (header/favicon/OG fallback), the
   *  chosen share image, and the announcement bar. Old snapshots lack them and
   *  render exactly as before. */
  settings?: {
    category_order?: string[];
    /** Phase T3: the business industry (lib/industry_vocab key) — templates read vocabFor(industry). */
    industry?: string;
    /** Phase Z: search-engine ownership tokens (meta tags at render). */
    verification?: { google?: string; bing?: string };
    logo?: MediaRef | null;
    /** Builder list item 158 (0184): the site's own browser-tab icon; absent = the template's letter (lib/site_icon.ts). */
    icon?: MediaRef | null;
    og_image?: MediaRef | null;
    cover?: MediaRef | null;   // owner-chosen hero image (preferred over the auto-pick)
    announcement?: { text: string; url?: string; expires_at?: string | null };
    /** Builder list item 148 (0161): the site's one pop-up, only present when switched on (lib/popup.ts). */
    popup?: PopupSettings;
    message_bubble?: MessageBubble;   // builder item 514 (0389): the "Message us" button, only when switched on
    outside_tools?: Array<{ id: string; name: string; url: string }>;   // builder item 554 (0390): the tools the studio names for this site
    own_fonts?: import('./own_fonts.ts').OwnFont[];   // builder item 554 (0390): the site's own fonts
    /** Phase CP-2 Design Studio: structured layout choices (all optional/additive). */
    hero_layout?: string;
    nav_style?: string;
    sections?: { hidden: string[]; order: string[] };
    footer?: { hours: boolean; social: boolean; columns?: Array<{ title: string; links: Array<{ label: string; href: string }> }>;   // columns: builder item 622
      line?: string; links?: Array<{ label: string; href: string }> };   // builder item 529, as saved (lib/footer_words.ts)
    privacy?: { words?: string; url?: string };   // builder item 529: own words; own page elsewhere
    /** Builder item 749: the map drawn of the main address (lib/place_map.ts), for the Contact page and a Map section with no picture of its own. */
    place_map?: { image: MediaRef; address: string };
    /** Item 61: false when the owner turned the visit counter off. Absent means on:
     *  the counter is added at publish and the privacy page describes it. */
    visit_counter?: boolean;
    /** List item 175: false when the owner asked AI assistants not to read the site. Absent
     *  means allowed: robots.txt then stays exactly as the template draws it. */
    ai_crawlers?: boolean;
    /** List item 124: true when the owner hid the site from search (every page says noindex). */
    search_hidden?: boolean;
    /** List item 124: the owner's llms.txt, written at /llms.txt; absent when there is none. */
    llms_txt?: string;
    /** List item 152: the site's ad tags (lib/ad_tags.ts), only when the owner set one. They
     *  load behind a cookie notice, and the privacy page describes them. */
    ad_tags?: { google?: string; meta?: string };
    /** Phase SD: page keys hidden from search (noindex + out of the sitemap). */
    pages_noindex?: string[];
    /** Phase SD: per-page search headline/description overrides, keyed by page.
     *  Wave-1 G7 (additive): optional per-page SOCIAL share overrides — share_title /
     *  share_description feed og:/twitter: tags; share_image is the RESOLVED
     *  site-relative variant path (the serializer maps the owner's media id through
     *  the one media pipeline, so it lands in the manifest like any other image). */
    page_seo?: Record<string, { title?: string; description?: string; share_title?: string; share_description?: string; share_image?: string }>;
    /** Phase T-BLOCKS: optional structured content blocks the owner turned on and
     *  filled (validated + capped at serialize time). Rendered deterministically as
     *  home sections; each carries its own schema.org + a11y. Never free-form HTML.
     *  RECORDED AMENDMENT (G25 reversal, Eric 2026-07-16 — docs/design/
     *  freeform-canvas-design.md): the `freeform` block type NARROWS this law
     *  without repealing it — owner-chosen x/y/w/h percentages exist ONLY inside
     *  that one fenced section type, validated/quantized/clamped by the same
     *  single boundary (validateBlocks) and rendered as numbers-only inline
     *  styles. The page remains a structured block list; the output is still
     *  never free-form HTML, raw CSS, or runtime code. */
    blocks?: SiteBlock[];
    /** G13: per-block STORED-list provenance, index-aligned with `blocks` —
     *  blocks_src[j] is the raw presence_settings.blocks index block j came from,
     *  carried through ALL the resolve steps (linked-resolve, validate drops,
     *  media/reviews drops). The render stamps it as `data-dds-src` so the canvas
     *  joins a clicked section straight to its working-copy index; a snapshot
     *  without it (pre-G13 fix) renders without the stamp and the canvas falls
     *  back to the sid join. */
    blocks_src?: number[];
    /** Builder item 667: the stored sections whose words were longer than a section holds (cut when drawn). */
    blocks_cut?: number[];
    /** Builder item 857: the stored sections that draw nothing as the site stands, by kind and heading. */
    blocks_off?: Array<{ type: string; title?: string }>;
    /** Builder item 1242: the forms' unfinished questions, left out by themselves; `at` is the stored section's place. */
    blocks_held?: Array<HeldQuestion & { at: number }>;
    /** Multi-page: owner-created pages, each with its own validated blocks. Rendered
     *  as /{slug}/index.html by the template, sharing its header/nav/footer. Absent
     *  or empty = single-page (byte-identical to before). Slugs are safe + unique and
     *  never collide with a template's built-in pages. `blocks_src` is the same G13
     *  provenance as settings.blocks_src, per page. Items 48 and 120 (lib/page_access.ts):
     *  `access` is who can see it on the live site (absent = everyone), `lock` the key a
     *  password page is sealed with, and noHeader / noFooter leave out the site's header or
     *  footer on that page. Item 121: `notFound` makes the page the one a broken link shows,
     *  and lockTitle / lockNote are the heading and message on its password box. */
    pages?: Array<{ slug: string; title: string; blocks: SiteBlock[]; blocks_src?: number[]; blocks_cut?: number[]; blocks_off?: Array<{ type: string; title?: string }>; blocks_held?: Array<HeldQuestion & { at: number }>; hideNav?: boolean; access?: 'password' | 'private'; lock?: string; noHeader?: true; noFooter?: true; notFound?: true; lockTitle?: string; lockNote?: string; serves?: 'privacy' | 'accessibility' | 'about' | 'contact' }>;
    /** Editable GLOBAL top navigation. When present + non-empty the template renders
     *  THIS header nav on every page (the header/footer are global — one edit changes
     *  all pages) instead of its built-in default. Each item links to an internal path
     *  or a safe external URL; `children` form a single-level dropdown menu. Absent or
     *  empty = the template's default nav (byte-identical to before). */
    nav?: Array<NavItem>;
  };
  offerings: Array<{ id: string; name: string; category: string; description?: string; price_text?: string; media?: MediaRef | null; sort_order?: number; is_visible?: boolean }>;
  testimonials: Array<{ id: string; quote: string; author: string; source?: string; quote_date?: string; sort_order?: number }>;
  faqs: Array<{ id: string; question: string; answer: string; sort_order?: number }>;
  /** Builder list item 40 (0181), all optional: the post's category and author, resolved
   *  from the site's lists, and the photos its text shows on lines of their own, by id
   *  (lib/blog.ts). A post without them is unchanged. */
  posts: Array<{ id: string; title: string; slug: string; body_md: string; excerpt?: string; hero?: MediaRef | null; published_at: string; noindex?: boolean; tags?: string[];
    category?: { id: string; name: string }; author?: { id: string; name: string; bio?: string; photo?: MediaRef }; images?: Record<string, MediaRef>; changed_at?: string }>;   // changed_at: when its last change went live (lib/post_dates.ts, item 773)
  redirects: Array<{ from_path: string; to_path: string }>;
  // voice is present in the snapshot but marked private — the renderer MUST NOT read it.
}

/** Builder item 1405: how wide and tall a photo is. The server fills it in for a photo stored without it, so it is nobody's change. */
export const isPhotoSize = (o: Record<string, unknown>, k: string): boolean => (k === 'width' || k === 'height') && !!o.variants;

/** Upgrade any pre-M7 snapshot content in place: `location` scalar → `locations` list.
 *  Deterministic and idempotent; lets retained staging-era snapshots stay viewable.
 *  Also guarantees every section exists (degenerate pre-contract snapshots are
 *  retained forever in history — reading one must never crash the room). */
export function normalizeSnapshotContent(c: any): SnapshotContent {
  if (c && !Array.isArray(c.locations)) {
    c.locations = c.location ? [c.location] : [];
    delete c.location;
  }
  if (c) {
    if (!c.settings) c.settings = {};
    if (!c.identity || typeof c.identity !== 'object') c.identity = {};
    for (const k of ['offerings', 'testimonials', 'faqs', 'posts', 'redirects']) {
      if (!Array.isArray(c[k])) c[k] = [];
    }
  }
  return c as SnapshotContent;
}

/** True when a retained snapshot carries real contract-shaped content — the
 *  minimum to view or restore it. Pre-contract probe/degenerate snapshots fail. */
export function snapshotContentUsable(c: any): boolean {
  return !!(c && typeof c === 'object' && c.identity && typeof c.identity === 'object'
    && typeof c.identity.business_name === 'string' && c.identity.business_name.trim());
}

// ── Phase T-BLOCKS: structured content blocks (data only; logic in lib/site_blocks.ts) ──
// Each block is a chosen-and-filled entry from the site_components catalog. Text-only
// in v1 (no media plumbing), typed + capped, so the render stays deterministic.
export interface SiteBlockFeatures { type: 'features'; title?: string; items: Array<{ title: string; text?: string; icon?: string }> }
export interface SiteBlockStats { type: 'stats'; title?: string; items: Array<{ value: string; label: string }> }
export interface SiteBlockTeam { type: 'team'; title?: string; members: Array<{ name: string; role?: string; bio?: string; media?: MediaRef | null }> }
export interface SiteBlockProcess { type: 'process'; title?: string; steps: Array<{ step: string; detail?: string }> }
// Item 329: `featured` is the plan the 'plans' design raises, counted from 1 (0 = none; absent = the middle of three).
export interface SiteBlockPricing { type: 'pricing'; title?: string; tiers: Array<{ name: string; price_text?: string; features: string[] }>; featured?: number }
export interface SiteBlockCertifications { type: 'certifications'; title?: string; items: Array<{ name: string; issuer?: string }> }
export interface SiteBlockServiceAreas { type: 'service_areas'; title?: string; areas: string[] }
export interface SiteBlockCtaBanner { type: 'cta'; text: string; button?: string; url?: string }
// FD-T17 media-bearing blocks (render-facing: media already resolved to MediaRef via the serializer's ref()).
export interface SiteBlockGallery { type: 'gallery'; title?: string; images: MediaRef[]; follow?: string }   // follow: builder item 554, a Follow button's link
export interface SiteBlockBeforeAfter { type: 'before_after'; title?: string; items: Array<{ before: MediaRef; after: MediaRef; caption?: string }> }
export interface SiteBlockVideo { type: 'video'; title?: string; url: string; caption?: string; poster?: MediaRef | null }
// Trust/action blocks (previously dormant catalog entries, now realized)
export interface SiteBlockPartners { type: 'partners'; title?: string; logos: MediaRef[]; links?: string[] }   // links: builder item 554, index-aligned with logos
export interface SiteBlockReviews { type: 'reviews'; title?: string; rating: number; count: number; source?: string }
// Phase RV: the NATIVE reviews wall (distinct from `reviews`, which is a static,
// owner-typed rating badge). This block shows REAL customer reviews collected +
// approved through the reputation loop (routes/reviews.ts). The block itself stores
// only display config (an optional heading + how many to show); the approved reviews
// + their HONEST aggregate are baked in at serialize time (approved rows only), so
// the render is pure and the schema.org (AggregateRating + Review) is truthful.
export interface ReviewDisplayItem { author: string; rating: number; body: string; reply?: string; date?: string }
export interface SiteBlockReviewsWall {
  type: 'reviews_wall';
  title?: string;
  reviews: ReviewDisplayItem[];                // resolved at serialize time (approved only)
  aggregate: { count: number; average: number }; // HONEST: only approved rows, real counts
  /** Builder item 545: the owner ticked Google reviews to show here. They are never in the block:
   *  the live page asks for them (lib/google_wall.ts), and they never count in `aggregate`. */
  google?: true;
}
export interface SiteBlockAppointment { type: 'appointment'; title?: string; text?: string; button?: string; url: string }
// Phase BK: the NATIVE booking widget (distinct from `appointment`, which is a
// link-OUT button to a third-party scheduler). This block renders a calm, mobile-
// first, first-party booking widget (pick service → day → open slot → details →
// confirm) driven by the site's own public /book/:siteId endpoints — zero external
// origins. Services + availability live in the DB (not the block), so the block
// itself carries only an optional heading + intro.
export interface SiteBlockBooking { type: 'booking'; title?: string; intro?: string }
// Growth blocks (T-BLOCKS r2) — link-out only, zero external origins on the page.
// Item 146: `collect` — the box takes the email itself, into the site's own list (Send an
// update's "People who joined your list"); otherwise `url` links out to another company's page.
export interface SiteBlockNewsletter { type: 'newsletter'; title?: string; text?: string; button?: string; url?: string; collect?: boolean }
export interface SiteBlockSocial { type: 'social'; title?: string; links: Array<{ network: string; url: string }> }
export interface SiteBlockEvents { type: 'events'; title?: string; items: Array<{ name: string; date: string; time?: string; detail?: string; url?: string; place?: string; repeat?: 'weekly' }> }   // place: item 299, where it happens; repeat: item 554, every week on the date's weekday
// Builder item 554: an outside tool the studio named for this site (lib/outside_tools.ts), shown on a press:
// its name and address are copied from the studio's list when picked; the site's safety rule allows only that list.
export interface SiteBlockTool { type: 'tool'; name: string; url: string; title?: string; intro?: string; button?: string; height?: 's' | 'l' }
export interface SiteBlockMap { type: 'map'; title?: string; image?: MediaRef | null; address?: string; directions_url?: string }
// Text & layout staples (T-BLOCKS r3) — prose bodies render through renderMarkdown
// (escape-first, output-allowlisted); media resolved to MediaRef; links via safeHref.
export interface SiteBlockRichText { type: 'richtext'; title?: string; body: string }
// `decorative`: an explicit a11y choice — a purely decorative image renders alt=""
// + role="presentation" (announced by nothing), instead of carrying its media alt.
export interface SiteBlockImage { type: 'image'; title?: string; image?: MediaRef | null; caption?: string; alt?: string; link?: string; decorative?: boolean; size?: 's' | 'm' }
// Item 329: `number` + `number_label`, the big number beside the photo in the 'frame' design (both filled to show).
export interface SiteBlockImageText { type: 'image_text'; title?: string; image?: MediaRef | null; body: string; side: 'left' | 'right'; button?: { label: string; url: string }; number?: string; number_label?: string }
// Item 329: `intro`, the short line under the heading in the 'side' design.
export interface SiteBlockAccordion { type: 'accordion'; title?: string; items: Array<{ summary: string; body: string }>; intro?: string }
export interface SiteBlockTabs { type: 'tabs'; title?: string; tabs: Array<{ label: string; body: string; image?: MediaRef | null }> }
export interface SiteBlockCarousel { type: 'carousel'; title?: string; slides: Array<{ image: MediaRef | null; caption?: string }> }
export interface SiteBlockProgress { type: 'progress'; title?: string; items: Array<{ label: string; percent: number }> }
export interface SiteBlockButtons { type: 'buttons'; title?: string; buttons: Array<{ label: string; url: string; style: 'primary' | 'outline' }> }
export interface SiteBlockDivider { type: 'divider'; style: 'line' | 'space'; size: 'small' | 'medium' | 'large' }
// Layout & utility blocks (T-BLOCKS r4). Columns + Cards are MULTI-INSTANCE (like
// `form`): each carries its own stable `id` so a site may hold several, keyed by id.
// Columns: 2–3 equal columns, each a small stack (markdown + optional image + button);
// stacks to one column on mobile. Cards: a repeatable teaser grid (image + heading +
// text + optional link). Download: an accessible link to a media-library file. Toc:
// an auto-built "On this page" jump list, computed at render from section headings.
// A column cell holds a small stack (markdown body + optional image + button) OR a
// nested COMPONENT (`block`) dropped into it — the AEM "drop a component into a
// container" idea. A nested block can be almost anything, INCLUDING media (image,
// gallery, video, carousel — their media resolves through the same pipeline). The ONLY
// exclusions are the container/multi blocks (columns, cards, form) and the page-level
// toc, so there is never container-in-container nesting.
export interface SiteBlockColumns { type: 'columns'; id: string; title?: string; columns: Array<{ body: string; image?: MediaRef | null; button?: { label: string; url: string }; span?: number; block?: SiteBlock }> }
export interface SiteBlockCards { type: 'cards'; id: string; title?: string; cards: Array<{ heading: string; text?: string; image?: MediaRef | null; link?: string }> }
export interface SiteBlockDownload { type: 'download'; title?: string; file?: MediaRef | null; label?: string }
export interface SiteBlockToc { type: 'toc'; title?: string }
/** Item 259: a section the owner added that has nothing to show yet (a gallery with no photos,
 *  a video with no link, a map with no address, a team with no people, a reviews wall with no
 *  approved reviews, an image with no photo). Only the builder's canvas draws it, as a clear
 *  placeholder, so the section is on the page and in Layers the moment it is added. A publish
 *  never makes one (lib/serializer.ts composeBlocks keepEmpty). `of` is the stored type. */
export interface SiteBlockEmpty { type: 'empty'; of: string; title?: string }
// AEM-parity staples (r5, text-first — no media, always auto-responsive/accessible):
// Title = a standalone heading + optional subtitle; Link list = a titled list of safe
// links; Table = a simple data table (header row + body rows, scrolls on small screens);
// Spotlight = a prominent highlight band (eyebrow + heading + prose + optional button).
// ── G25 reversal (docs/design/freeform-canvas-design.md): the freeform canvas —
// drag-anywhere placement fenced INSIDE one section of the structured page flow.
// A MULTI block (stable per-instance id, like columns/cards). Elements are curated
// kinds only (slice 1 realizes text/image/button; 'shape' is slice 2); x/y/w/h are
// section-relative percentages, quantized to 0.5 and containment-clamped at
// validation; z is normalized dense 1..N; elements are STORED in (y,x) reading
// order (DOM order = reading order — the phone stack and screen readers follow it;
// z-index alone carries stacking). `hide_on_phone` is strict-true only (the G18
// `zoom` posture). Render-facing: an image element's media is already resolved to
// a MediaRef by the serializer's ref() (the one media pipeline); its stored alt
// override, when set, arrives folded into that MediaRef.
export type SiteBlockFreeformAspect = 'banner' | 'standard' | 'tall';   // 3:1 | 2:1 | 4:3 — the 3 enumerated presets (Eric 2026-07-16)
export interface SiteBlockFreeformElement {
  id: string;
  kind: 'text' | 'image' | 'button';
  x: number; y: number; w: number; h: number;   // % of the canvas box (0.5-quantized, contained)
  z: number;                                    // stacking order, normalized 1..N at validation
  hide_on_phone?: true;
  text?: { body: string; size?: 's' | 'l' | 'xl'; align?: 'center' | 'right' };
  image?: { image: MediaRef; decorative?: boolean };
  button?: { label: string; url: string; style: 'primary' | 'outline' };
}
export interface SiteBlockFreeform { type: 'freeform'; id: string; title?: string; aspect: SiteBlockFreeformAspect; elements: SiteBlockFreeformElement[] }
// ── Builder item 57 (Nov 2026): the Blocks section — small blocks stacked top to
// bottom inside ONE section. No x/y (Eric, Nov 12: no free placement): the items are a
// list, so a phone reads them in order and nothing can overlap. Validated, capped and
// drawn by lib/site_blocks.ts like every section. An item that is empty for now (a
// heading being typed, a photo not picked yet) keeps its place and draws nothing, so an
// item's place is the same in storage, on the page and in the editor (data-dds-item).
// Render-facing: photos arrive resolved to MediaRefs, or null when they can't be.
export type SiteBlockStackKind = 'heading' | 'text' | 'image' | 'button' | 'video' | 'form' | 'spacer' | 'divider' | 'map';
interface SiteBlockStackItemBase { align?: 'left' | 'center' | 'right'; hide_on_phone?: true }
export type SiteBlockStackItem = SiteBlockStackItemBase & (
  | { kind: 'heading'; text: string; size?: 'm' | 's' }   // Big (h2) when no size; Medium h3, Small h4
  | { kind: 'text'; body: string; size?: 'l' }             // markdown; Large
  | { kind: 'image'; image: MediaRef | null; alt?: string; caption?: string; link?: string; decorative?: true; width?: 's' | 'm' }
  | { kind: 'button'; buttons: Array<{ label: string; url: string; style: 'primary' | 'outline' }> }
  | { kind: 'video'; url: string; caption?: string; poster: MediaRef | null }
  | { kind: 'form'; form?: FormDefinition }
  | { kind: 'spacer'; size?: 's' | 'l' }
  | { kind: 'divider'; width?: 's' }
  | { kind: 'map'; address?: string; directions_url?: string; image: MediaRef | null }
);
export interface SiteBlockStack { type: 'stack'; items: SiteBlockStackItem[]; column?: 'narrow' | 'wide'; gap?: 'tight' | 'roomy' }
export interface SiteBlockTitle { type: 'title'; title: string; subtitle?: string }
export interface SiteBlockLinkList { type: 'link_list'; title?: string; links: Array<{ label: string; url: string }> }
export interface SiteBlockTable { type: 'table'; title?: string; headers: string[]; rows: string[][] }
export interface SiteBlockSpotlight { type: 'spotlight'; title: string; eyebrow?: string; body?: string; button?: { label: string; url: string } }
// Custom form builder (Phase FB): a typed, structured, whitelisted form (never a
// code box). The full shape + validation live in lib/forms.ts; a form block is a
// stored FormDefinition. Multiple forms per site are allowed (unlike other block
// types), each keyed by its own id. See lib/forms.ts for the normalization gate.
export type { FormDefinition as SiteBlockForm } from './forms.ts';
import type { PopupSettings } from './popup.ts';
import type { MessageBubble } from './message_bubble.ts';
import type { FormDefinition, HeldQuestion } from './forms.ts';
// ── Phase T-STYLE: curated per-section style options (owner picks from an enumerated
// set; never raw CSS). Optional + orthogonal to a block's content, so a block with no
// `look` renders byte-identically to before. Each field maps to ONE emitted CSS class
// (see lib/site_blocks.ts): background (brand-tint / plain vs the auto-alternate default),
// full-bleed width, vertical spacing, and center alignment. Contrast stays a platform
// guarantee — the tint is derived + contrast-checked (lib/palettes.ts brandTint). ──
export interface BlockLook {
  /** 'tinted' = a brand-derived, contrast-safe light wash; 'plain' = no background
   *  (clears the auto-alternate band); 'accent' = a bold brand-accent band with
   *  light text; 'dark' = a dark band with light text; omitted = template default. */
  background?: 'tinted' | 'plain' | 'accent' | 'dark' | 'photo';
  /** Item 292: with background 'photo', the owner's photo behind the section (a call to action,
   *  a spotlight or a title section): stored as photo_id, resolved to photo at serialize time
   *  (lib/site_blocks.ts resolveBlockMedia), and a veil over it so the words read. */
  photo_id?: string;
  photo?: MediaRef | null;
  veil?: 'dark' | 'light';
  /** 'full' = edge-to-edge section; inner content still capped for readability. */
  width?: 'full';
  /** vertical padding vs the default. */
  spacing?: 'tight' | 'roomy';
  /** 'center' = center the section heading + short text. */
  align?: 'center';
  /** hide this section on one device class (responsive visibility). 'mobile' = hide
   *  on phones (shows on larger screens); 'desktop' = hide on desktop (phones only). */
  hideOn?: 'mobile' | 'desktop';
  /** item 225: the shape of the section's bottom edge, in its own colour, over the next one. */
  edge?: 'wave' | 'slant' | 'curve' | 'peak' | 'zigzag';
}
/** Distributive conditional: adds an optional `look` to EVERY union member while
 *  preserving the `type` discriminant (so `switch (b.type)` narrowing keeps working).
 *  Also carries the optional auto-expiring window (Phase EXP: show_from / show_until,
 *  canonical ISO instants) — the render omits a section outside its window at
 *  snapshot.created_at; a section with no window renders exactly as before.
 *  Wave-1 G4 (Adobe Style System, curated): `variant` is an optional, per-type
 *  enumerated STYLE VARIANT (see lib/site_blocks.ts BLOCK_VARIANTS) — a curated
 *  alternate look for the same content. Absent = the current default look, so a
 *  block with no variant renders byte-identically to before. */
type WithLook<T> = T extends unknown ? T & { look?: BlockLook; show_from?: string; show_until?: string; variant?: string; anchor?: string } : never;   // anchor: item 225, the section's link name
export type SiteBlock = WithLook<
  | SiteBlockFeatures | SiteBlockStats | SiteBlockTeam | SiteBlockProcess
  | SiteBlockPricing | SiteBlockCertifications | SiteBlockServiceAreas | SiteBlockCtaBanner
  | SiteBlockGallery | SiteBlockBeforeAfter | SiteBlockVideo
  | SiteBlockPartners | SiteBlockReviews | SiteBlockReviewsWall | SiteBlockAppointment | SiteBlockBooking
  | SiteBlockNewsletter | SiteBlockSocial | SiteBlockEvents | SiteBlockMap
  | SiteBlockRichText | SiteBlockImage | SiteBlockImageText | SiteBlockAccordion | SiteBlockTabs | SiteBlockCarousel | SiteBlockProgress | SiteBlockButtons | SiteBlockDivider
  | SiteBlockColumns | SiteBlockCards | SiteBlockDownload | SiteBlockToc
  | SiteBlockTitle | SiteBlockLinkList | SiteBlockTable | SiteBlockSpotlight
  | SiteBlockFreeform
  | SiteBlockStack
  | SiteBlockTool
  | SiteBlockEmpty
  | FormDefinition
>;
export type SiteBlockType = SiteBlock['type'];

/** A media reference resolved at snapshot time: deterministic output paths per variant. */
export interface MediaRef {
  alt: string;
  /** variant name -> site-relative output path (e.g. { w800: "/img/ab12cd-800.webp" }) */
  variants: Record<string, string>;
  width?: number; height?: number;
  /** Phase CP-2: focal point (0-100 %) for cropped presentations. */
  focal?: { x: number; y: number };
  /** DL-FILES: a NON-image file (e.g. a PDF) has no image variants — instead it
   *  carries the site-relative path to its ORIGINAL, deployed as-is (no transform).
   *  Set only for documents; the Download block links this so a PDF menu/price list
   *  actually serves on the published site. Absent for images (they use `variants`). */
  original?: string;
}

/** Phase B1: the Developer-Mode presentation layer, a SIBLING of content in the
 *  snapshot (never inside the structured-content contract). Present only when a
 *  site has customization; absent → render is byte-identical to before. Values
 *  are already sanitized (at save AND at serialize time), so the renderer treats
 *  them as inert data. This is what makes a developer edit part of the ONE
 *  snapshot → one render → same bytes → same rollback/restore/preview. */
export interface SnapshotDevLayer {
  theme_tokens: Record<string, string>;
  custom_css: string;
  custom_html: string;
}

export interface Snapshot {
  content: SnapshotContent;
  content_contract_version: number;
  template_slug: string;
  template_version: string;
  created_at: string;
  /** optional presentation layer (Developer Mode); omitted when empty */
  dev_customization?: SnapshotDevLayer | null;
}

export interface TemplateManifest {
  name: string;
  slug: string;
  version: string;
  content_contract_version: number;
  pages: Array<{ path: string; kind: string }>;
  entities: Record<string, { required?: string[]; max?: number }>;
  image_variants: Record<string, { width: number; format: string }>;
  validation: { blockers: string[]; warnings: string[] };
  preview_fixture: string; // module-relative path to the canonical fixture
}

export type RenderFn = (snapshot: Snapshot, manifest: TemplateManifest, site: SiteConfig) => FileMap;
