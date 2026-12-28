// ── Phase T-BLOCKS · the structured block library, REALIZED ───────────────────
// site_components.ts is the CATALOG (blocks as data). This file is the single
// place that (a) validates a stored block list into safe, capped, typed instances
// and (b) renders each block to deterministic HTML with its correct schema.org +
// accessibility contract. Every template calls the SAME renderer — there is no
// second block-render path, so a block looks and validates identically everywhere.
//
// Constitution-safe: these are CHOSEN-AND-FILLED structured blocks (typed fields →
// deterministic render), never free-form layout or runtime code. Text-only in v1.
// RECORDED AMENDMENT (G25 reversal, Eric 2026-07-16 — docs/design/
// freeform-canvas-design.md): the `freeform` block NARROWS that law without
// repealing it — owner-chosen x/y/w/h exists ONLY inside that one fenced section
// type, validated/quantized/clamped by this same single boundary and rendered as
// numbers-only inline styles; the page stays a structured block list and the
// output is still never free-form HTML or runtime code.
// Pure: no I/O, no clock, no randomness. The catalog (COMPONENTS) is the authority
// for which block types exist; the test suite asserts this file only realizes keys
// that the catalog declares.

import type {
  SiteBlock, SiteBlockType, SiteBlockFeatures, SiteBlockStats, SiteBlockTeam,
  SiteBlockProcess, SiteBlockPricing, SiteBlockCertifications, SiteBlockServiceAreas, SiteBlockCtaBanner,
  SiteBlockGallery, SiteBlockBeforeAfter, SiteBlockVideo, MediaRef,
  SiteBlockPartners, SiteBlockReviews, SiteBlockReviewsWall, SiteBlockAppointment, SiteBlockBooking,
  SiteBlockNewsletter, SiteBlockSocial, SiteBlockEvents,
  SiteBlockRichText, SiteBlockAccordion, SiteBlockButtons, SiteBlockDivider,
  SiteBlockProgress,
  SiteBlockColumns, SiteBlockCards, SiteBlockDownload, SiteBlockToc,
  SiteBlockTitle, SiteBlockLinkList, SiteBlockTable, SiteBlockSpotlight,
  SiteBlockFreeform, SiteBlockFreeformAspect, SiteBlockFreeformElement,
  SiteBlockStack, SiteBlockStackItem,
  SiteBlockTool,
  BlockLook,
} from './render_types.ts';
import { renderMarkdown } from './markdown.ts';
import { SECTIONS_MAX } from './site_limits.ts';
import { normalizeFormDefinition, renderForm, type FormDefinition, withServiceChoices } from './forms.ts';
import { brandTint } from './palettes.ts';
import { hasSampleWords } from './sample_words_check.ts';
import { mapKey, MAP_CREDIT_HTML } from './place_map_core.ts';   // builder item 749 (the small pure part)
import { parseWindow, isVisibleNow, boundAt } from './content_window.ts';
import { normHex, darken, contrastRatio } from './brand_kit.ts';
import { UUID_RE } from './uuid.ts';
import { cutAt } from './cut_at.ts';
import { UNNAMED_REVIEWER } from './reviews.ts';
import { notWords } from './not_words.ts';   // builder item 776: a file's name in a section gives way to the photo's own words
import { GOOGLE_WALL_CSS, googleReviewsEndpoint, googleWallPart, googleWallScript } from './google_wall.ts';   // builder item 545
import { bookingScript, signupForm, BOOKING_JS } from './site_send.ts';
import { isAnchor, anchorOf, siteLink } from './section_links.ts';
import { capAtTwice, photoSteps } from './photo_files.ts';
import { toolUrl, openWords, toolNote, pastedAddress, playableVideo, shortListTool, SHORT_LIST_WORDS } from './outside_tools.ts';   // builder items 554, 290
import { cellWords } from './head_fit.ts';   // where a long email, address or name may wrap (items 966, 968)

/** The block types this engine realizes (⊆ the site_components catalog keys). */
export const REALIZED_BLOCK_TYPES: readonly SiteBlockType[] = [
  'features', 'stats', 'team', 'process', 'pricing', 'certifications', 'service_areas', 'cta',
  'gallery', 'before_after', 'video',
  'partners', 'reviews', 'reviews_wall', 'appointment', 'booking',
  'newsletter', 'social', 'events', 'map',
  'richtext', 'image', 'image_text', 'accordion', 'tabs', 'carousel', 'progress', 'buttons', 'divider',
  'form',
  'columns', 'cards', 'download', 'toc',
  'title', 'link_list', 'table', 'spotlight',
  'freeform',
  'stack',
  'tool',   // builder item 554: an outside tool the studio named for this site
];

// Per-block item caps — bounded content, never unbounded. Total blocks capped too.
// Most types are one-instance-per-site; the MULTI set (form/columns/cards) may repeat,
// so the total cap is generous headroom rather than the realized-type count.
// Review Dec 13, 25 #5: the same number a page's save takes (lib/site_limits.ts). At 32,
// sections 33 to 64 were saved, shown in the editor as "empty so far" and left off the live page.
export const MAX_BLOCKS = SECTIONS_MAX;
/** Review Dec 13, 25 #3: the Text section's words, in characters. At 4,000 (about 650 words) a pasted
 *  privacy policy or terms page was cut; 20,000 holds about 3,300 words. */
export const TEXT_MAX = 20000;
/** Builder item 667: a link is an address, so cut short it leads nowhere. At 300 a long one (a map's directions, a
 *  booking page with its own settings) reached the page broken; 2,000 is as long as browsers and other sites take. */
export const LINK_MAX = 2000;
// Item 329: a printed price list (pricing 'menu') holds more rows than the four tier cards do.
const CAP = { features: 8, stats: 6, team: 12, process: 10, pricing: 4, menuRows: 16, certifications: 12, service_areas: 40, tierFeatures: 8, gallery: 16, beforeAfter: 8, partners: 12, social: 8, events: 12, accordion: 10, tabs: 6, carousel: 12, progress: 8, buttons: 3, columns: 6, cards: 8, linkList: 16, tableCols: 6, tableRows: 24, freeformElements: 12, freeformSections: 4, stackItems: 20, stackForms: 2 };
// Layout Container: a column's optional width on a 12-unit responsive grid (AEM's
// snap-to-grid column span). Absent = equal widths (the original 2–3 col behavior).
const clampSpan = (v: unknown): number | undefined => {
  const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 12 ? n : undefined;
};
// A progress percentage, clamped to 0..100 (integers only).
const clampPct = (v: unknown): number => {
  const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
};
// G25 freeform: a canvas coordinate — finite-checked like clampSpan, QUANTIZED to
// 0.5% (deterministic Math.round(v*2)/2 — the editor's snap grid is the same
// arithmetic), then clamped to its range. Non-finite → undefined and the CALLER
// drops the whole element (stricter than focal's omit-the-style, because position
// is the element's substance — design doc §2.3).
const ffCoord = (v: unknown, min: number, max: number): number | undefined => {
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n * 2) / 2));
};
// MULTI = types that carry a stable per-instance id (needed to address their nested
// content), so their render key is block_<type>_<id>. Every OTHER type may now also
// repeat freely (a real builder lets you stack several text boxes, feature grids,
// image+text rows…); duplicates are de-collided by a numeric render-key suffix.
const MULTI = new Set<string>(['form', 'columns', 'cards', 'freeform']);
// The few types that are genuinely one-per-page — a second one would be nonsense or
// duplicate a page-wide singleton (the on-this-page contents list; the reviews wall
// that also feeds the page's single AggregateRating schema node). Only THESE dedupe.
const SINGLETON = new Set<string>(['toc', 'reviews_wall']);
// #184: types that may NOT be nested inside a column cell — the containers/multi blocks
// (which would allow container-in-container / id-collision) and the page-level toc.
// Everything else (text AND media: image, video, gallery, carousel, …) is allowed.
// G25: `freeform` joins the set BOTH directions — a canvas never nests inside a
// columns cell, and no block ever nests inside a canvas (its elements are the
// curated kinds only; there is no container channel — design doc §2/§7).
// Item 57: the Blocks section joins it too: a column cell is one small stack already.
const NOT_IN_CELL = new Set<string>(['columns', 'cards', 'form', 'toc', 'freeform', 'stack']);

const s = (x: unknown, max: number): string => cutAt(String(x ?? '').replace(/\s+/g, ' ').trim(), max);
/** Builder item 747 (review Dec 13, 25 #20b): a link as an owner types it in a banner's link box.
 *  "contact" is this site's Contact page, "www.partner.com" or "partner.com/menu" a website over
 *  https, "http://" becomes "https://". The banner's button was dropped without a word for each of
 *  these. Anything else stays as typed, for the drawing to judge. Pure. */
export function typedLink(raw: string): string {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (/^http:\/\//i.test(u)) return 'https://' + u.slice(7);
  if (/^(?:https:|mailto:|tel:|#|\/)/i.test(u)) return u;
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(u)) return `/${u.toLowerCase()}/`;
  if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}(?:[/?#]\S*)?$/i.test(u) && !/\.(?:pdf|jpe?g|png|gif|webp|docx?|xlsx?|txt)$/i.test(u)) return 'https://' + u;
  return u;
}
// Review Dec 13, 25 #3: words past a section's limit were cut wherever the limit fell, mid-word
// ("…what you se"). Words that must be cut now end at the last full sentence (or line) in the last
// two fifths of the limit, else at the last word, with "…"; one long word is cut with "…". Pure.
export function clipWords(t: string, max: number): string {
  if (t.length <= max) return t;
  const cut = cutAt(t, max);
  const end = Math.max(...['. ', '! ', '? ', '.\n', '!\n', '?\n', '\n'].map((m) => cut.lastIndexOf(m)));
  if (end >= max * 0.6) return cut.slice(0, end + 1).trimEnd();
  const sp = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return (sp >= max * 0.6 ? cut.slice(0, sp) : cutAt(t, max - 1)).trimEnd() + '…';
}
// a line of words in a section (a feature's line, a bio, a banner): s() with a clean end
const sw = (x: unknown, max: number): string => clipWords(String(x ?? '').replace(/\s+/g, ' ').trim(), max);
// Prose sanitizer: like s() but PRESERVES newlines (markdown structure) — collapses
// only intra-line runs of spaces/tabs, caps blank runs, length-caps (at a clean end, 25 #3).
// renderMarkdown still escapes-first and strips control chars, so this is a length/shape bound only.
const ml = (x: unknown, max: number): string => clipWords(String(x ?? '')
  .replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(), max);
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const uid = (x: unknown): string => { const v = String(x ?? '').trim(); return UUID_RE.test(v) ? v : ''; };
// A human-ish, storage-safe id for the multi-instance blocks (form/columns/cards) —
// mirrors lib/forms.ts slug(): lowercase, non-alphanumerics → '_', trimmed, capped.
const slugId = (x: unknown): string => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

// ── G13 · server-stamped section keys (docs/design/G13-INPLACE-EDITING.md §1) ──
// The G11 comment-id scheme (`type` | `type#N` | `type:storedId`) is THE section
// identity for the whole editor, canonicalized over the VALIDATED list (Eric's
// D2 decision). ONE implementation lives here: section_comments.sectionIdsFor
// delegates its per-entry id computation to sectionSidsFor, validateBlocksWithMap
// records it for the /settings `section_meta` sidecar, and renderSiteBlocks
// stamps it as `data-dds-sid` — zero client copies. Sids/keys are recomputed
// wherever needed, NEVER stored, so snapshot content and draft hashes don't churn.
/** Canonical section ids for a block list, index-aligned with the input.
 *  Counting rule (byte-compatible with the original sectionIdsFor): every entry
 *  increments its type counter; an own storage-safe id yields `type:id`, else
 *  the first instance is bare `type` and repeats are `type#N`. Pure. */
export function sectionSidsFor(blocks: ReadonlyArray<unknown>): string[] {
  const counts: Record<string, number> = {};
  return blocks.map((b) => {
    const type = String((b as { type?: unknown } | null)?.type || '');
    const n = (counts[type] = (counts[type] || 0) + 1);
    const rawId = (b as { id?: unknown } | null)?.id;
    const own = typeof rawId === 'string' && /^[a-z0-9_-]{1,60}$/i.test(rawId) ? rawId : '';
    return own ? `${type}:${own}` : (n === 1 ? type : `${type}#${n}`);
  });
}
/** The base render key of one block — MULTI blocks key off their stable id
 *  (`block_<type>_<id>`), everything else off its type (`block_<type>`). */
const renderKeyBase = (b: { type: string; id?: string }): string =>
  (b.type === 'form' || b.type === 'columns' || b.type === 'cards' || b.type === 'freeform')
    ? `block_${b.type}_${b.id}`
    : `block_${b.type}`;
/** G13: render keys for a block list, index-aligned — the renderSiteBlocks key
 *  rule (first instance keeps the bare key, duplicates de-dupe `_N`) hoisted so
 *  it is computable PRE-render for the /settings sidecar. Note the render's own
 *  key loop still numbers over blocks that actually rendered, so a block that
 *  renders empty (or is windowed out at the publish clock) can shift a later
 *  duplicate's `_N` there; sids — not keys — are the canvas join. Pure. */
export function blockRenderKeys(blocks: ReadonlyArray<{ type: string; id?: string }>): string[] {
  const used = new Set<string>();
  return blocks.map((b) => {
    const base = renderKeyBase(b);
    let key = base, n = 2;
    while (used.has(key)) key = `${base}_${n++}`;
    used.add(key);
    return key;
  });
}
/** One row of the editor-facing sidecar: the canonical section id, the render
 *  key (the sections_hidden namespace), and the raw-list index the validated
 *  block came from — the exact join between a stamped `data-dds-sid` on the
 *  canvas and an index into the stored (working-copy) block list. */
export interface SectionMapEntry { sid: string; key: string; src_index: number }

// ── Phase T-STYLE: validate a block's optional `look` (per-section style options).
// Enumerated ONLY — any unknown value is dropped (→ the template default), never
// stored. Returns undefined when nothing non-default was chosen, so a default block
// keeps NO `look` key and renders byte-identically (goldens only drift by CSS).
/** Item 225: the shapes a section's bottom edge can take (BLOCK_CSS .block--edge-*). */
export const SECTION_EDGES = ['wave', 'slant', 'curve', 'peak', 'zigzag'] as const;
/** Item 292: the sections that can carry a photo behind them. */
export const PHOTO_BG_TYPES: ReadonlySet<string> = new Set(['cta', 'spotlight', 'title']);
function parseLook(raw: unknown, type = ''): BlockLook | undefined {
  const l = (raw && typeof raw === 'object') ? (raw as any).look : undefined;
  if (!l || typeof l !== 'object') return undefined;
  const out: BlockLook = {};
  if (l.background === 'tinted' || l.background === 'plain' || l.background === 'accent' || l.background === 'dark') out.background = l.background;
  // item 292: a photo behind the section, with a veil so the words read; only with a photo chosen
  else if (l.background === 'photo' && PHOTO_BG_TYPES.has(type) && uid(l.photo_id)) {
    out.background = 'photo'; out.photo_id = uid(l.photo_id);
    out.veil = l.veil === 'light' ? 'light' : 'dark';
  }
  if (l.width === 'full') out.width = 'full';
  if (l.spacing === 'tight' || l.spacing === 'roomy') out.spacing = l.spacing;
  if (l.align === 'center') out.align = 'center';
  if (l.hideOn === 'mobile' || l.hideOn === 'desktop') out.hideOn = l.hideOn;
  if ((SECTION_EDGES as readonly unknown[]).includes(l.edge)) out.edge = l.edge;   // item 225: a shaped bottom edge
  return Object.keys(out).length ? out : undefined;
}

// ── Wave-1 G4: per-block STYLE VARIANTS (Adobe's Style System, translated to the
// curated philosophy). Each entry lists the NON-DEFAULT variants a block type may
// take — 1-2 curated alternate looks rendered by THIS engine, on-brand across every
// template. The default look has no name in storage: absent `variant` = the current
// render, so every existing site stays byte-identical. Unknown values are dropped
// at validation (→ default), never stored; the render branches only on these
// enumerated strings, so a variant can never emit arbitrary markup/CSS. The
// matching rules live in BLOCK_CSS, namespaced .v-<variant>. ──
export const BLOCK_VARIANTS: Record<string, readonly string[]> = {
  reviews_wall: ['quotes', 'strip'],   // testimonials: card grid (default) | big pull-quotes | compact band
  // faq-style: accordion (default) | open Q&A grid | item 329: questions beside the heading | numbered, answers showing
  accordion: ['two-column', 'side', 'numbered'],
  cta: ['card'],                       // banner (default) | boxed, centered card
  // tier cards (default) | atelier-style name—rule—price rows | item 329: a printed price list | three plans
  pricing: ['list', 'menu', 'plans'],
  gallery: ['masonry', 'filmstrip'],   // grid (default) | CSS-columns masonry | horizontal filmstrip
  features: ['numbered', 'tiles'],     // item 329: grid (default) | numbered under thick rules | icon tiles on a dark band
  image_text: ['overlap', 'frame'],    // item 329: photo beside the words (default) | photo off the edge | photo in a colour frame
};
function parseVariant(type: string, raw: unknown): string | undefined {
  const v = (raw && typeof raw === 'object') ? (raw as { variant?: unknown }).variant : undefined;
  if (typeof v !== 'string') return undefined;
  const allowed = BLOCK_VARIANTS[type];
  return allowed && allowed.includes(v) ? v : undefined;
}

// ── G27 reversal · per-element STYLE OVERRIDES (slice 1) ─────────────────────
// A block instance's optional `style` object — owner-chosen per-section colors,
// face, size step, and alignment: the recorded, warned exception to the
// contrast-by-construction defaults (docs/design/per-element-overrides-design.md;
// Eric: "ship with contrast warnings, not blocks"). Validated EXACTLY like theme
// tokens (devmode.ts validateThemeTokens): a deny-by-default allowlist with a
// per-key value shape — unknown keys dropped, malformed values dropped, and an
// absent/empty object stores NO key at all, so a default block renders
// byte-identically (golden-provable). Colors normalize to lowercase 6-hex via
// the brand_kit normHex idiom; `font` can only name the site's TWO faces (the
// font_display/font_body token slots — no third font can enter); `contrast_ack`
// is strict-true only (the G18 `zoom` posture): the stored record that a failing
// contrast warning was seen and deliberately overridden. Bounded by construction
// (7 known keys). Rendering is the HYBRID scheme — see applyStyle below.
export interface BlockStyle {
  text_color?: string;                    // '#rrggbb' → --ov-ink custom property
  bg_color?: string;                      // '#rrggbb' → --ov-bg (mutually exclusive with look.background)
  accent?: string;                        // '#rrggbb' → --ov-accent (+ derived --ov-accent-dark)
  font?: 'display' | 'body';              // the site's two faces only → class ov-font-*
  size?: 's' | 'l' | 'xl';                // one step down, one/two up → class ov-size-*
  align?: 'left' | 'center' | 'right';    // → class ov-align-* (supersedes look.align's single 'center')
  contrast_ack?: true;                    // not rendered — the audit record of an overridden warning
}
function parseStyle(raw: unknown): BlockStyle | undefined {
  const st = (raw && typeof raw === 'object') ? (raw as { style?: unknown }).style : undefined;
  if (!st || typeof st !== 'object') return undefined;
  const s = st as Record<string, unknown>;
  const out: BlockStyle = {};
  const hex = (v: unknown): string | null => (typeof v === 'string' ? normHex(v) : null);
  const tc = hex(s.text_color); if (tc) out.text_color = tc;
  const bg = hex(s.bg_color); if (bg) out.bg_color = bg;
  const ac = hex(s.accent); if (ac) out.accent = ac;
  if (s.font === 'display' || s.font === 'body') out.font = s.font;
  if (s.size === 's' || s.size === 'l' || s.size === 'xl') out.size = s.size;
  if (s.align === 'left' || s.align === 'center' || s.align === 'right') out.align = s.align;
  if (s.contrast_ack === true) out.contrast_ack = true;
  return Object.keys(out).length ? out : undefined;
}

// ── Stored (pre-resolution) shapes for media blocks — carry media by ID; the
//    serializer's resolveBlockMedia() turns IDs into MediaRefs (reusing ref()). ──
interface StoredTeam { type: 'team'; title?: string; members: Array<{ name: string; role?: string; bio?: string; media_id?: string }> }
// Wave-2 G18 (DM-7/DM-11): a gallery may carry per-image captions (index-aligned
// with image_ids — a media-set's per-view label) and an opt-in `zoom` flag that
// turns on the zero-JS :target lightbox. Both are additive: absent → the stored
// shape and the render are byte-identical to before this feature.
// Builder item 554: `follow`, the business's own profile (Instagram, most often) for a Follow button under the
// photos: the gallery titled "From our Instagram", its photos picked by hand. Never a live feed.
interface StoredGallery { type: 'gallery'; title?: string; image_ids: string[]; captions?: string[]; zoom?: true; follow?: string }
interface StoredBeforeAfter { type: 'before_after'; title?: string; items: Array<{ before_id: string; after_id: string; caption?: string }> }
// Builder item 290: `thumb`, the video's own picture, copied into the site's files when the link was saved
// (lib/video_picture.ts): `of` names the video it belongs to, so a link that changes never shows the last one's.
interface VideoThumb { of: string; id: string }
interface StoredVideo { type: 'video'; title?: string; url: string; caption?: string; poster_id?: string; thumb?: VideoThumb }
// Builder item 554: `links`, each logo's own link (a BBB or Angi badge opens the business's profile),
// index-aligned with image_ids like a gallery's captions; absent when none has one.
interface StoredPartners { type: 'partners'; title?: string; image_ids: string[]; links?: string[] }
interface StoredMap { type: 'map'; title?: string; image_media_id?: string; address?: string; directions_url?: string }
// Phase RV: the reviews wall stores only DISPLAY config — its approved reviews +
// honest aggregate are injected at serialize time (resolveBlockMedia extras), never
// stored on the block (so a stale block can't fabricate ratings). `max` bounds how
// many approved reviews are shown; the aggregate always counts ALL approved rows.
interface StoredReviewsWall { type: 'reviews_wall'; title?: string; max: number }
// Text & layout staples: image/image_text carry media by ID (resolved by resolveBlockMedia);
// richtext/accordion/buttons/divider carry no media (pass straight through).
interface StoredImage { type: 'image'; title?: string; image_id?: string; caption?: string; alt?: string; link?: string; decorative?: boolean; size?: 's' | 'm' }
// Item 329: `number` + `number_label`, a big number with a short line beside it ("15" / "years
// planting gardens"), drawn by the 'frame' design when both are filled.
interface StoredImageText { type: 'image_text'; title?: string; image_id?: string; body: string; side: 'left' | 'right'; button?: { label: string; url: string }; number?: string; number_label?: string }
// Layout & utility staples (T-BLOCKS r4). Columns/cards carry media by ID (resolved
// by resolveBlockMedia) + a stable id (multi-instance). Download carries one file id.
// Toc carries no media/id — its list is derived at render from sibling headings.
interface StoredColumns { type: 'columns'; id: string; title?: string; columns: Array<{ body: string; image_id?: string; button?: { label: string; url: string }; span?: number; block?: StoredBlock }> }
interface StoredCards { type: 'cards'; id: string; title?: string; cards: Array<{ heading: string; text?: string; image_id?: string; link?: string }> }
interface StoredTabs { type: 'tabs'; title?: string; tabs: Array<{ label: string; body: string; image_id?: string }> }
// G25 reversal · the freeform canvas, stored shape (docs/design/freeform-canvas-design.md
// §2). MULTI (stable slugId id, like columns/cards). Elements carry media by ID
// (resolved by resolveBlockMedia through the one ref() pipeline). x/y/w/h are
// already quantized (0.5%) + containment-clamped, z is dense 1..N, and the array
// is stored in (y,x) reading order — validateBlocks guarantees all three.
interface StoredFreeformElement {
  id: string;
  kind: 'text' | 'image' | 'button';
  x: number; y: number; w: number; h: number; z: number;
  hide_on_phone?: true;
  text?: { body: string; size?: 's' | 'l' | 'xl'; align?: 'center' | 'right' };
  image?: { image_id: string; alt?: string; decorative?: boolean };
  button?: { label: string; url: string; style: 'primary' | 'outline' };
}
interface StoredFreeform { type: 'freeform'; id: string; title?: string; aspect: SiteBlockFreeformAspect; elements: StoredFreeformElement[] }
// Item 57 · the Blocks section, stored shape: photos by id (resolveBlockMedia turns them
// into MediaRefs through the one ref() pipeline), a form as its whole definition.
type StoredStackItem = { align?: 'left' | 'center' | 'right'; hide_on_phone?: true } & (
  | { kind: 'heading'; text: string; size?: 'm' | 's' }
  | { kind: 'text'; body: string; size?: 'l' }
  | { kind: 'image'; image_id?: string; alt?: string; caption?: string; link?: string; decorative?: true; width?: 's' | 'm' }
  | { kind: 'button'; buttons: Array<{ label: string; url: string; style: 'primary' | 'outline' }> }
  | { kind: 'video'; url: string; caption?: string; poster_id?: string; thumb?: VideoThumb }
  | { kind: 'form'; form?: FormDefinition }
  | { kind: 'spacer'; size?: 's' | 'l' }
  | { kind: 'divider'; width?: 's' }
  | { kind: 'map'; address?: string; directions_url?: string; image_id?: string }
);
interface StoredStack { type: 'stack'; items: StoredStackItem[]; column?: 'narrow' | 'wide'; gap?: 'tight' | 'roomy' }
interface StoredCarousel { type: 'carousel'; title?: string; slides: Array<{ image_id: string; caption?: string }> }
interface StoredDownload { type: 'download'; title?: string; file_id?: string; label?: string }
// Same distributive WithLook as render_types: the owner-chosen per-section style
// (Phase T-STYLE) rides on the stored block, orthogonal to its content. Phase EXP:
// it ALSO carries the optional auto-expiring window (show_from / show_until).
// Wave-1 G4: and the optional, enumerated style `variant` (BLOCK_VARIANTS above).
// G27: and the optional per-element `style` override object (BlockStyle above).
type WithLook<T> = T extends unknown ? T & { look?: BlockLook; style?: BlockStyle; show_from?: string; show_until?: string; variant?: string; anchor?: string } : never;
export type StoredBlock = WithLook<
  | SiteBlockFeatures | SiteBlockStats | StoredTeam | SiteBlockProcess | SiteBlockPricing
  | SiteBlockCertifications | SiteBlockServiceAreas | SiteBlockCtaBanner
  | StoredGallery | StoredBeforeAfter | StoredVideo
  | StoredPartners | SiteBlockReviews | StoredReviewsWall | SiteBlockAppointment | SiteBlockBooking
  | SiteBlockNewsletter | SiteBlockSocial | SiteBlockEvents | StoredMap
  | SiteBlockRichText | StoredImage | StoredImageText | SiteBlockAccordion | StoredTabs | StoredCarousel | SiteBlockProgress | SiteBlockButtons | SiteBlockDivider
  | StoredColumns | StoredCards | StoredDownload | SiteBlockToc
  | SiteBlockTitle | SiteBlockLinkList | SiteBlockTable | SiteBlockSpotlight
  | StoredFreeform
  | StoredStack
  | SiteBlockTool
  | FormDefinition
>;

// Item 57: one block of a Blocks section, validated by its kind with the same caps and
// link rules as the section it's a small version of (links go through safeHref at render).
// Returns null only for a kind that doesn't exist. An empty block comes back empty, so it
// keeps its place: the editor's item numbers on the page never shift under the owner.
/** Item 290: a video's own picture as it is kept, or null. */
const thumbOf = (t: any): VideoThumb | null => {
  const id = uid(t?.id), of = String(t?.of ?? '');
  return id && /^(?:youtube|vimeo):[\w/-]{1,40}$/.test(of) ? { of, id } : null;
};
function stackItem(it: Record<string, any>, keep = false): StoredStackItem | null {
  const base = {
    ...(it.align === 'left' || it.align === 'center' || it.align === 'right' ? { align: it.align as 'left' | 'center' | 'right' } : {}),
    ...(it.hide_on_phone === true ? { hide_on_phone: true as const } : {}),
  };
  const http = (v: unknown, max: number): string => { const u = s(v, max); return /^https?:\/\//i.test(u) ? u : ''; };
  switch (String(it.kind || '')) {
    case 'heading':
      return { kind: 'heading', text: sw(it.text, 160), ...(it.size === 'm' || it.size === 's' ? { size: it.size as 'm' | 's' } : {}), ...base };
    case 'text':
      return { kind: 'text', body: ml(it.body, 4000), ...(it.size === 'l' ? { size: 'l' as const } : {}), ...base };
    case 'image': {
      const image_id = uid(it.image_id), caption = s(it.caption, 200), alt = s(it.alt, 200), link = s(it.link, LINK_MAX);
      return { kind: 'image', ...(image_id ? { image_id } : {}), ...(alt ? { alt } : {}), ...(caption ? { caption } : {}), ...(link ? { link } : {}),
        ...(it.decorative === true ? { decorative: true as const } : {}), ...(it.width === 's' || it.width === 'm' ? { width: it.width as 's' | 'm' } : {}), ...base };
    }
    case 'button':   // one to three in a row; a half-made one keeps its place (it draws nothing)
      return { kind: 'button', buttons: arr(it.buttons).filter((bt) => bt && typeof bt === 'object').slice(0, CAP.buttons)
        .map((bt) => ({ label: s(bt.label, 40), url: s(bt.url, LINK_MAX), style: bt.style === 'outline' ? 'outline' as const : 'primary' as const })), ...base };
    case 'video': {   // a YouTube or Vimeo video plays in the page once pressed (item 290); any other is a link out
      const caption = s(it.caption, 200), poster_id = uid(it.poster_id), thumb = thumbOf(it.thumb);
      return { kind: 'video', url: http(pastedAddress(it.url), LINK_MAX), ...(caption ? { caption } : {}), ...(poster_id ? { poster_id } : {}), ...(thumb ? { thumb } : {}), ...base };
    }
    case 'form': {   // the whole definition, through the same gate as a Form section
      const r = it.form && typeof it.form === 'object' ? normalizeFormDefinition(it.form, keep) : null;
      return { kind: 'form', ...(r && r.ok ? { form: r.form } : {}), ...base };
    }
    case 'spacer':
      return { kind: 'spacer', ...(it.size === 's' || it.size === 'l' ? { size: it.size as 's' | 'l' } : {}), ...base };
    case 'divider':
      return { kind: 'divider', ...(it.width === 's' ? { width: 's' as const } : {}), ...base };
    case 'map': {   // the owner's own picture, the address, a directions link out: no map from another company
      const address = s(it.address, 200), directions_url = http(it.directions_url, LINK_MAX), image_id = uid(it.image_id);
      return { kind: 'map', ...(address ? { address } : {}), ...(directions_url ? { directions_url } : {}), ...(image_id ? { image_id } : {}), ...base };
    }
  }
  return null;
}

/** Validate a raw stored blocks value into safe, capped, typed instances.
 *  Deterministic: drops anything malformed/empty, keeps the FIRST instance of each
 *  type (a site has one Team section, one Pricing section…), preserves owner order.
 *  EXCEPTION: `form` blocks are the one multi-instance type (a site can have a
 *  contact form AND a quote form AND …), each de-collided to a unique id so its
 *  render key + storage never clash. This is the authoritative boundary — the
 *  render trusts only what this returns. `keep` leaves a form's unfinished questions in
 *  their places, for a copy somebody goes on with (builder item 1242). */
export function validateBlocks(raw: unknown, keep = false): StoredBlock[] {
  return validateBlocksTracked(raw, keep).blocks;
}
/** G13: validateBlocks + the editor-facing map — { blocks, map } where map[i]
 *  gives blocks[i]'s canonical sid, its render key, and the RAW-list index it
 *  came from (validateBlocks' drop rules applied by the server, never imitated
 *  by a client). blocks is byte-identical to validateBlocks(raw). Pure. */
export function validateBlocksWithMap(raw: unknown): { blocks: StoredBlock[]; map: SectionMapEntry[] } {
  const { blocks, src } = validateBlocksTracked(raw);
  const sids = sectionSidsFor(blocks);
  const keys = blockRenderKeys(blocks);
  return { blocks, map: blocks.map((_b, i) => ({ sid: sids[i], key: keys[i], src_index: src[i] })) };
}
/** The one validation walk, tracking which raw-list index each KEPT block came
 *  from (`src` is index-aligned with `blocks`). Behavior is exactly the
 *  original validateBlocks — the index bookkeeping is the only addition. */
function validateBlocksTracked(raw: unknown, keep = false): { blocks: StoredBlock[]; src: number[] } {
  const out: StoredBlock[] = [];
  const src: number[] = [];
  const seen = new Set<string>();
  // Per-type id registries for the MULTI blocks — each instance gets a unique id so
  // its render key (block_<type>_<id>) + storage never collide with a sibling.
  const idsByType: Record<string, Set<string>> = { form: new Set(), columns: new Set(), cards: new Set(), freeform: new Set() };
  const uniqueId = (t: string, rawId: unknown, fallback: string): string => {
    let id = slugId(rawId) || fallback;
    const set = idsByType[t];
    while (set.has(id)) id = `${id}_${out.length}`;
    set.add(id); return id;
  };
  const rawList = arr(raw);
  for (let ri = 0; ri < rawList.length; ri++) {
    const b = rawList[ri];
    if (!b || typeof b !== 'object') continue;
    const type = String((b as any).type || '');
    // Only the genuine SINGLETON types (toc / reviews_wall) are one-per-page; every
    // other realized type may repeat, so a dropped second instance is KEPT, not dropped.
    if (!(REALIZED_BLOCK_TYPES as readonly string[]).includes(type) || (SINGLETON.has(type) && seen.has(type))) continue;
    const title = s((b as any).title, 80) || undefined;
    let block: StoredBlock | null = null;
    switch (type as SiteBlockType) {
      case 'features': {
        // item 304: an icon is one of the line icons ("icon:<name>") or, as before, a few typed characters
        const iconOf = (v: unknown) => { const t = s(v, 20); return /^icon:/.test(t) ? (LINE_ICONS[t.slice(5)] ? t : '') : cutAt(t, 12); };
        const items = arr((b as any).items).map((it) => ({ title: s(it?.title, 80), text: sw(it?.text, 240) || undefined, icon: iconOf(it?.icon) || undefined })).filter((it) => it.title).slice(0, CAP.features);
        if (items.length) block = { type: 'features', title, items } as SiteBlockFeatures;
        break;
      }
      case 'stats': {
        const items = arr((b as any).items).map((it) => ({ value: s(it?.value, 24), label: s(it?.label, 60) })).filter((it) => it.value && it.label).slice(0, CAP.stats);
        if (items.length) block = { type: 'stats', title, items } as SiteBlockStats;
        break;
      }
      case 'team': {
        const members = arr((b as any).members).map((m) => {
          const mem: StoredTeam['members'][number] = { name: s(m?.name, 80), role: s(m?.role, 80) || undefined, bio: sw(m?.bio, 300) || undefined };
          const mid = uid(m?.media_id); if (mid) mem.media_id = mid;
          return mem;
        }).filter((m) => m.name).slice(0, CAP.team);
        if (members.length) block = { type: 'team', title, members };
        break;
      }
      case 'process': {
        const steps = arr((b as any).steps).map((st) => ({ step: s(st?.step, 80), detail: sw(st?.detail, 300) || undefined })).filter((st) => st.step).slice(0, CAP.process);
        if (steps.length) block = { type: 'process', title, steps } as SiteBlockProcess;
        break;
      }
      case 'pricing': {
        // item 329: a printed price list keeps up to 16 rows; every other design keeps four, as before
        const tiers = arr((b as any).tiers).map((tr) => ({
          name: s(tr?.name, 60), price_text: s(tr?.price_text, 40) || undefined,
          features: arr(tr?.features).map((f) => s(f, 100)).filter(Boolean).slice(0, CAP.tierFeatures),
        })).filter((tr) => tr.name).slice(0, parseVariant('pricing', b) === 'menu' ? CAP.menuRows : CAP.pricing);
        if (tiers.length) {
          block = { type: 'pricing', title, tiers } as SiteBlockPricing;
          // item 329: which plan the 'plans' design raises, counted from 1 (0 = none). A whole
          // number naming a plan that's there, or nothing (the middle one of three is the default).
          const f = (b as any).featured;
          if (typeof f === 'number' && Number.isInteger(f) && f >= 0 && f <= tiers.length) (block as SiteBlockPricing).featured = f;
        }
        break;
      }
      case 'certifications': {
        const items = arr((b as any).items).map((it) => ({ name: s(it?.name, 100), issuer: s(it?.issuer, 100) || undefined })).filter((it) => it.name).slice(0, CAP.certifications);
        if (items.length) block = { type: 'certifications', title, items } as SiteBlockCertifications;
        break;
      }
      case 'service_areas': {
        const areas = arr((b as any).areas).map((a) => s(a, 60)).filter(Boolean).slice(0, CAP.service_areas);
        if (areas.length) block = { type: 'service_areas', title, areas } as SiteBlockServiceAreas;
        break;
      }
      case 'cta': {
        const text = sw((b as any).text, 160);
        if (text) block = { type: 'cta', text, button: s((b as any).button, 40) || undefined, url: typedLink(s((b as any).url, LINK_MAX)) || undefined } as SiteBlockCtaBanner;
        break;
      }
      case 'gallery': {
        // Wave-2 G18: captions ride index-aligned with the RAW image_ids list, so a
        // dropped junk id drops its caption too (alignment survives the uid filter).
        const rawIds = arr((b as any).image_ids);
        const rawCaps = arr((b as any).captions);
        const image_ids: string[] = [], captions: string[] = [];
        rawIds.forEach((v, i) => {
          const id = uid(v);
          if (!id || image_ids.length >= CAP.gallery) return;
          image_ids.push(id); captions.push(s(rawCaps[i], 160));
        });
        if (image_ids.length) {
          block = { type: 'gallery', title, image_ids };
          if (captions.some(Boolean)) (block as StoredGallery).captions = captions;
          // item 554: the Follow button's link, a secure address only
          const follow = s((b as any).follow, LINK_MAX); if (/^https:\/\//i.test(follow)) (block as StoredGallery).follow = follow;
          // zoom: strict boolean true only (same allowlist posture as `variant` —
          // anything else is dropped, so existing sites store/render byte-identically).
          if ((b as any).zoom === true) (block as StoredGallery).zoom = true;
        }
        break;
      }
      case 'before_after': {
        const items = arr((b as any).items).map((it) => ({ before_id: uid(it?.before_id), after_id: uid(it?.after_id), caption: s(it?.caption, 120) || undefined }))
          .filter((it) => it.before_id && it.after_id).slice(0, CAP.beforeAfter);
        if (items.length) block = { type: 'before_after', title, items };
        break;
      }
      case 'video': {
        const url = s(pastedAddress((b as any).url), LINK_MAX);
        // Only http(s) links. Nothing loads from outside with the page (constitution Part 4): the section
        // is a picture and a link, and a YouTube or Vimeo video plays in its place once pressed (item 290).
        if (/^https?:\/\//i.test(url)) {
          block = { type: 'video', title, url, caption: s((b as any).caption, 160) || undefined };
          const pid = uid((b as any).poster_id); if (pid) (block as StoredVideo).poster_id = pid;
          const thumb = thumbOf((b as any).thumb); if (thumb) (block as StoredVideo).thumb = thumb;
        }
        break;
      }
      case 'partners': {   // "trusted by" logo strip — same media path as gallery
        // item 554: each logo may link; links ride index-aligned with the RAW ids, as a gallery's captions do
        const rawLinks = arr((b as any).links);
        const image_ids: string[] = [], links: string[] = [];
        arr((b as any).image_ids).forEach((v, i) => {
          const id = uid(v);
          if (!id || image_ids.length >= CAP.partners) return;
          image_ids.push(id); links.push(s(rawLinks[i], LINK_MAX));   // safeHref decides at render
        });
        if (image_ids.length) {
          block = { type: 'partners', title, image_ids };
          if (links.some(Boolean)) (block as StoredPartners).links = links;
        }
        break;
      }
      case 'reviews': {    // a rating badge — honest numbers only, bounded 0–5
        const rating = Math.round(Math.min(5, Math.max(0, Number((b as any).rating) || 0)) * 10) / 10;
        const count = Math.min(1000000, Math.max(0, Math.trunc(Number((b as any).count) || 0)));
        if (rating > 0 && count > 0) block = { type: 'reviews', title, rating, count, source: s((b as any).source, 40) || undefined } as SiteBlockReviews;
        break;
      }
      case 'reviews_wall': {   // NATIVE reviews wall — always valid; approved reviews +
        // their honest aggregate are injected at serialize time. Stores only how many
        // to show (bounded); it renders nothing until there are approved reviews.
        const max = Math.min(50, Math.max(1, Math.trunc(Number((b as any).max) || 12)));
        block = { type: 'reviews_wall', title, max } as StoredReviewsWall;
        break;
      }
      case 'appointment': {   // booking button — link-out only (zero external origins)
        const url = s((b as any).url, LINK_MAX);
        if (/^https?:\/\//i.test(url)) block = { type: 'appointment', title, url, text: s((b as any).text, 200) || undefined, button: s((b as any).button, 40) || undefined } as SiteBlockAppointment;
        break;
      }
      case 'booking': {   // NATIVE booking widget — first-party (its data lives in the
        // DB, reached via the site's own /book/:siteId endpoints; zero external origins)
        block = { type: 'booking', title, intro: s((b as any).intro, 400) || undefined } as SiteBlockBooking;
        break;
      }
      case 'newsletter': {   // item 146: the email collected here, into the site's own list (the
        // default), or an ESP sign-up button — the same link-out posture as appointment
        const url = s((b as any).url, LINK_MAX), collect = (b as any).collect === true;
        const text = s((b as any).text, 200) || undefined, button = s((b as any).button, 40) || undefined;
        if (/^https?:\/\//i.test(url) && !collect) block = { type: 'newsletter', title, url, text, button } as SiteBlockNewsletter;
        else if (!url || collect) block = { type: 'newsletter', title, collect: true, text, button } as SiteBlockNewsletter;
        break;   // a link that isn't one, with no choice made: nothing, as before
      }
      case 'social': {   // profile icon strip — links out only, never an embedded feed
        const links = arr((b as any).links)
          .map((l) => ({ network: s(l?.network, 24).toLowerCase(), url: s(l?.url, LINK_MAX) }))
          .filter((l) => /^https?:\/\//i.test(l.url)).slice(0, CAP.social);
        if (links.length) block = { type: 'social', title, links } as SiteBlockSocial;
        break;
      }
      case 'events': {   // upcoming events list — name + date required per item
        const items = arr((b as any).items).map((it) => {
          const ev: SiteBlockEvents['items'][number] = { name: s(it?.name, 100), date: s(it?.date, 40) };
          const time = s(it?.time, 40); if (time) ev.time = time;
          const detail = sw(it?.detail, 240); if (detail) ev.detail = detail;
          const place = s(it?.place, 160); if (place) ev.place = place;   // item 299: where it happens
          const url = s(it?.url, LINK_MAX); if (/^https?:\/\//i.test(url)) ev.url = url;
          // item 554: a weekly night repeats on its date's weekday; it needs a real date to name the day
          if (it?.repeat === 'weekly' && ISO_DATE_RE.test(ev.date) && humanDate(ev.date)) ev.repeat = 'weekly';
          return ev;
        }).filter((it) => it.name && it.date).slice(0, CAP.events);
        if (items.length) block = { type: 'events', title, items } as SiteBlockEvents;
        break;
      }
      case 'map': {   // PRIVACY-SAFE static map: the site's OWN image + address text +
        // a directions LINK-OUT — never a third-party tile/iframe embed (constitution
        // Part 4: zero external origins; embeds would put trackers on customer sites).
        const address = s((b as any).address, 200) || undefined;
        const image_media_id = uid((b as any).image_media_id) || undefined;
        const du = s((b as any).directions_url, LINK_MAX);
        const directions_url = /^https?:\/\//i.test(du) ? du : undefined;
        // builder item 749: a Map section with no address and no picture of its own is kept: it shows the
        // map drawn of the business's address (lib/place_map.ts), with its Directions
        block = { type: 'map', title, address, image_media_id, directions_url } as StoredMap;
        break;
      }
      case 'richtext': {   // a readable prose section — markdown body (rendered safely at output)
        const body = ml((b as any).body, TEXT_MAX);   // review Dec 13, 25 #3: a privacy policy or terms page fits
        if (body) block = { type: 'richtext', title, body } as SiteBlockRichText;
        break;
      }
      case 'image': {   // a single figure from the media library; optional caption/alt/link
        const image_id = uid((b as any).image_id) || undefined;
        if (image_id) block = {
          type: 'image', title, image_id,
          caption: s((b as any).caption, 200) || undefined,
          alt: s((b as any).alt, 200) || undefined,
          link: s((b as any).link, LINK_MAX) || undefined,   // validated by safeHref at render
          ...((b as any).decorative ? { decorative: true } : {}),   // a11y: alt="" + role="presentation"
          ...((b as any).size === 's' || (b as any).size === 'm' ? { size: (b as any).size } : {}),   // builder item 587: small or medium; full width when unset
        } as StoredImage;
        break;
      }
      case 'image_text': {   // image beside prose; stacks on mobile. Optional single button.
        const body = ml((b as any).body, 2000);
        const image_id = uid((b as any).image_id) || undefined;
        if (body || image_id) {
          const side = (b as any).side === 'right' ? 'right' : 'left';
          const st: StoredImageText = { type: 'image_text', title, image_id, body, side };
          const bl = s((b as any).button?.label, 40);
          const bu = s((b as any).button?.url, LINK_MAX);
          if (bl && bu) st.button = { label: bl, url: bu };   // url validated by safeHref at render
          // item 329: the big number and its line, each kept on its own (the 'frame' design shows both)
          const num = s((b as any).number, 12), numLabel = s((b as any).number_label, 60);
          if (num) st.number = num;
          if (numLabel) st.number_label = numLabel;
          block = st;
        }
        break;
      }
      case 'accordion': {   // general expandable content (distinct from FAQ's Q&A + schema)
        const items = arr((b as any).items).map((it) => ({ summary: s(it?.summary, 120), body: ml(it?.body, 1500) }))
          .filter((it) => it.summary).slice(0, CAP.accordion);
        if (items.length) {
          block = { type: 'accordion', title, items } as SiteBlockAccordion;
          const intro = s((b as any).intro, 200);   // item 329: the short line under the heading ('side' design)
          if (intro) (block as SiteBlockAccordion).intro = intro;
        }
        break;
      }
      case 'tabs': {   // tabbed panels — each tab: a label + rich body + optional image
        const tabs = arr((b as any).tabs).map((t) => {
          const tab: StoredTabs['tabs'][number] = { label: s(t?.label, 40), body: ml(t?.body, 1500) };
          const image_id = uid(t?.image_id); if (image_id) tab.image_id = image_id;
          return tab;
        }).filter((t) => t.label && (t.body || t.image_id)).slice(0, CAP.tabs);
        if (tabs.length) block = { type: 'tabs', title, tabs } as StoredTabs;
        break;
      }
      case 'carousel': {   // a swipeable slideshow — each slide needs an image, caption optional
        const slides = arr((b as any).slides).map((sl) => {
          const image_id = uid(sl?.image_id); if (!image_id) return null;
          const slide: StoredCarousel['slides'][number] = { image_id };
          const cap = s(sl?.caption, 160); if (cap) slide.caption = cap;
          return slide;
        }).filter((sl): sl is StoredCarousel['slides'][number] => !!sl).slice(0, CAP.carousel);
        if (slides.length) block = { type: 'carousel', title, slides } as StoredCarousel;
        break;
      }
      case 'progress': {   // labeled progress/skill bars — label + a 0..100 percent
        const items = arr((b as any).items).map((it) => ({ label: s(it?.label, 60), percent: clampPct(it?.percent) }))
          .filter((it) => it.label).slice(0, CAP.progress);
        if (items.length) block = { type: 'progress', title, items } as SiteBlockProgress;
        break;
      }
      case 'buttons': {   // a small row of real links; each label required, url via safeHref at render
        const buttons = arr((b as any).buttons).map((bt) => ({
          label: s(bt?.label, 40), url: s(bt?.url, LINK_MAX),
          style: bt?.style === 'outline' ? 'outline' as const : 'primary' as const,
        })).filter((bt) => bt.label && bt.url).slice(0, CAP.buttons);
        if (buttons.length) block = { type: 'buttons', title, buttons } as SiteBlockButtons;
        break;
      }
      case 'divider': {   // presentational spacer/rule — always valid (no content to be empty)
        const style = (b as any).style === 'space' ? 'space' : 'line';
        const sz = (b as any).size;
        const size = sz === 'small' || sz === 'large' ? sz : 'medium';
        block = { type: 'divider', style, size } as SiteBlockDivider;
        break;
      }
      case 'form': {   // custom form builder — full validation delegated to lib/forms.ts
        const r = normalizeFormDefinition(b, keep);
        if (r.ok) block = { ...r.form, id: uniqueId('form', r.form.id, 'form') };   // unique id → unique render key + storage
        break;
      }
      case 'columns': {   // MULTI: 2–3 equal columns, each a small stack (prose + optional image + button)
        const cols = arr((b as any).columns).map((c) => {
          const col: StoredColumns['columns'][number] = { body: ml(c?.body, 1200) };
          const image_id = uid(c?.image_id); if (image_id) col.image_id = image_id;
          const bl = s(c?.button?.label, 40), bu = s(c?.button?.url, LINK_MAX);
          if (bl && bu) col.button = { label: bl, url: bu };   // url validated by safeHref at render
          const span = clampSpan(c?.span); if (span !== undefined) col.span = span;   // 12-grid width (optional)
          // #184: a cell may instead hold a nested COMPONENT (any block except the
          // container/multi ones + toc, so there's never container-in-container). It's
          // validated by the SAME validateBlocks, so a nested image/video/gallery is a
          // real, safe, media-resolvable block — just like a top-level one.
          if (c?.block && typeof c.block === 'object' && !NOT_IN_CELL.has(String((c.block as any).type))) {
            const nested = validateBlocks([c.block]);
            if (nested[0]) col.block = nested[0];
          }
          return col;
        }).filter((c) => c.body || c.image_id || c.button || c.block).slice(0, CAP.columns);
        // A single-column layout container is valid (Adobe allows 1..N). Only spans
        // are additive: columns with no span keep the original equal-width behavior.
        if (cols.length >= 1) block = { type: 'columns', id: uniqueId('columns', (b as any).id, 'columns'), title, columns: cols };
        break;
      }
      case 'cards': {   // MULTI: a repeatable teaser grid (image + heading + short text + optional link)
        const cards = arr((b as any).cards).map((c) => {
          const card: StoredCards['cards'][number] = { heading: s(c?.heading ?? c?.title, 80) };
          const text = s(c?.text, 240); if (text) card.text = text;
          const image_id = uid(c?.image_id); if (image_id) card.image_id = image_id;
          const link = s(c?.link, LINK_MAX); if (link) card.link = link;   // validated by safeHref at render
          return card;
        }).filter((c) => c.heading || c.text || c.image_id).slice(0, CAP.cards);
        if (cards.length) block = { type: 'cards', id: uniqueId('cards', (b as any).id, 'cards'), title, cards };
        break;
      }
      case 'tool': {   // item 554: an outside tool the studio named for this site, shown when the visitor presses;
        // item 290: or one on the short list (Calendly, OpenTable, a Google map), its link or its own code pasted
        const given = pastedAddress((b as any).url), short = shortListTool(given);
        const name = s((b as any).name, 40) || short?.name, url = (given.length <= 500 && toolUrl(given)) || short?.open || short?.link;
        const h = (b as any).height;
        if (name && url) block = { type: 'tool', title, name, url, intro: s((b as any).intro, 300) || undefined, button: s((b as any).button, 40) || undefined, ...(h === 's' || h === 'l' ? { height: h } : {}) } as SiteBlockTool;
        break;
      }
      case 'download': {   // an accessible download link to one media-library file
        const file_id = uid((b as any).file_id) || undefined;
        if (file_id) block = { type: 'download', title, file_id, label: s((b as any).label, 80) || undefined } as StoredDownload;
        break;
      }
      case 'toc': {   // always valid; the render skips it when the page has no headings to list
        block = { type: 'toc', title } as SiteBlockToc;
        break;
      }
      case 'title': {   // a standalone heading + optional subtitle (no media)
        const heading = s((b as any).title, 120);
        if (heading) block = { type: 'title', title: heading, subtitle: s((b as any).subtitle, 200) || undefined } as SiteBlockTitle;
        break;
      }
      case 'link_list': {   // a titled list of links — each label required, url via safeHref at render
        const links = arr((b as any).links).map((lk) => ({ label: s(lk?.label, 80), url: s(lk?.url, LINK_MAX) }))
          .filter((lk) => lk.label && lk.url).slice(0, CAP.linkList);
        if (links.length) block = { type: 'link_list', title, links } as SiteBlockLinkList;
        break;
      }
      case 'table': {   // a simple data table — capped header row + body rows of plain text
        const headers = arr((b as any).headers).map((h) => s(h, 80)).slice(0, CAP.tableCols);
        const cols = headers.length || Math.min(CAP.tableCols, Math.max(1, arr((b as any).rows)[0] ? arr(arr((b as any).rows)[0]).length : 0));
        const rows = arr((b as any).rows).map((r) => { const cells = arr(r).map((c) => s(c, 200)).slice(0, cols); while (cells.length < cols) cells.push(''); return cells; })
          .filter((r) => r.some((c) => c)).slice(0, CAP.tableRows);
        if (rows.length && cols > 0) block = { type: 'table', title, headers: headers.length ? headers : [], rows } as SiteBlockTable;
        break;
      }
      case 'spotlight': {   // a prominent highlight band — eyebrow + heading + prose + optional button
        const heading = s((b as any).title, 120);
        if (heading) {
          const sp: SiteBlockSpotlight = { type: 'spotlight', title: heading };
          const eyebrow = s((b as any).eyebrow, 60); if (eyebrow) sp.eyebrow = eyebrow;
          const body = ml((b as any).body, 800); if (body) sp.body = body;
          const bl = s((b as any).button?.label, 40), bu = s((b as any).button?.url, LINK_MAX);
          if (bl && bu) sp.button = { label: bl, url: bu };
          block = sp;
        }
        break;
      }
      case 'freeform': {   // G25 reversal: drag-anywhere INSIDE one fenced canvas —
        // x/y exists only here, validated/quantized/clamped by this same boundary
        // (docs/design/freeform-canvas-design.md §2). Slice 1 realizes the
        // text/image/button kinds; 'shape' is slice 2, so it drops like any
        // unknown kind. Caps per Eric (2026-07-16): 12 elements per canvas,
        // 4 canvases per page (and the page's MAX_BLOCKS still applies).
        if (idsByType.freeform.size >= CAP.freeformSections) break;   // 5th canvas → dropped
        const rawAspect = (b as any).aspect;
        const aspect: SiteBlockFreeformAspect = rawAspect === 'banner' || rawAspect === 'tall' ? rawAspect : 'standard';   // enumerated; unknown → 'standard'
        const seenEl = new Set<string>();
        const els: Array<StoredFreeformElement & { _z?: number }> = [];
        for (const e of arr((b as any).elements)) {
          if (els.length >= CAP.freeformElements) break;   // 13th element → dropped
          if (!e || typeof e !== 'object') continue;
          // Coordinates: % of the canvas, 0.5-quantized, clamped (x,y ∈ 0..100;
          // w,h ∈ 4..100). ANY non-finite coordinate drops the element outright.
          const x = ffCoord(e.x, 0, 100), y = ffCoord(e.y, 0, 100);
          let w = ffCoord(e.w, 4, 100), h = ffCoord(e.h, 4, 100);
          if (x === undefined || y === undefined || w === undefined || h === undefined) continue;
          // Containment clamp — an element can never overflow its section.
          w = Math.min(w, 100 - x); h = Math.min(h, 100 - y);
          // Exactly one per-kind payload, reusing the existing primitives; an
          // empty payload drops the element (the features empty-item posture).
          let el: (StoredFreeformElement & { _z?: number }) | null = null;
          const kind = String(e.kind || '');
          if (kind === 'text') {
            const body = ml(e.text?.body, 800);   // short display copy; richtext (4000) stays the prose tool
            if (body) {
              const text: NonNullable<StoredFreeformElement['text']> = { body };
              const sz = e.text?.size; if (sz === 's' || sz === 'l' || sz === 'xl') text.size = sz;   // enumerated steps; default stores no key
              const al = e.text?.align; if (al === 'center' || al === 'right') text.align = al;
              el = { id: '', kind: 'text', x, y, w, h, z: 0, text };
            }
          } else if (kind === 'image') {
            const image_id = uid(e.image?.image_id);
            if (image_id) {
              const image: NonNullable<StoredFreeformElement['image']> = { image_id };
              const alt = s(e.image?.alt, 200); if (alt) image.alt = alt;
              if (e.image?.decorative === true) image.decorative = true;   // a11y: alt="" + role="presentation" at render
              el = { id: '', kind: 'image', x, y, w, h, z: 0, image };
            }
          } else if (kind === 'button') {
            const label = s(e.button?.label, 40), url = s(e.button?.url, LINK_MAX);   // url validated by safeHref at render
            if (label && url) el = { id: '', kind: 'button', x, y, w, h, z: 0, button: { label, url, style: e.button?.style === 'outline' ? 'outline' : 'primary' } };
          }
          if (!el) continue;
          // Element id: slugId, unique within the section (like the MULTI blocks).
          let eid = slugId(e.id) || `e${els.length + 1}`;
          while (seenEl.has(eid)) eid = `${eid}_${els.length + 1}`;
          seenEl.add(eid); el.id = eid;
          el._z = Number.isFinite(Number(e.z)) ? Number(e.z) : 0;   // raw z, for normalization below
          if (e.hide_on_phone === true) el.hide_on_phone = true;    // strict === true only (the G18 zoom posture)
          els.push(el);
        }
        if (els.length) {
          // z normalization: stable-sort by stored z (ties keep input order),
          // reassign dense 1..N — stored z is always bounded, never free numbers.
          els.map((el, i) => ({ el, i }))
            .sort((a, b2) => (a.el._z! - b2.el._z!) || (a.i - b2.i))
            .forEach(({ el }, i) => { el.z = i + 1; delete el._z; });
          // Reading order (a validation INVARIANT): elements are stored — and
          // therefore rendered — sorted by (y, x) ascending, so DOM order = visual
          // reading order and the ≤620px stack reads top-left → bottom-right.
          // z-index alone carries stacking; sort order and stack order stay independent.
          const elements: StoredFreeformElement[] = els.map((el, i) => ({ el, i }))
            .sort((a, b2) => (a.el.y - b2.el.y) || (a.el.x - b2.el.x) || (a.i - b2.i))
            .map(({ el }) => el);
          block = { type: 'freeform', id: uniqueId('freeform', (b as any).id, 'freeform'), title, aspect, elements } as StoredFreeform;
        }
        break;
      }
      case 'stack': {   // item 57 · blocks stacked top to bottom inside one section (stackItem
        // above). Up to 20; a kind that doesn't exist is left out. A form keeps an id unique on
        // the page, shared with the page's Form sections; past two forms, a form block stays
        // in its place empty. No blocks at all, no section.
        const items: StoredStackItem[] = [];
        let forms = 0;
        for (const raw of arr((b as any).items)) {
          if (items.length >= CAP.stackItems) break;
          if (!raw || typeof raw !== 'object') continue;
          const it = stackItem(raw, keep);
          if (!it) continue;
          if (it.kind === 'form' && it.form) {
            if (forms >= CAP.stackForms) delete it.form;
            else { forms++; it.form = { ...it.form, id: uniqueId('form', it.form.id, 'form') }; }
          }
          items.push(it);
        }
        if (items.length) {
          const col = (b as any).column, gap = (b as any).gap;
          block = { type: 'stack', items, ...(col === 'narrow' || col === 'wide' ? { column: col } : {}), ...(gap === 'tight' || gap === 'roomy' ? { gap } : {}) } as StoredStack;
        }
        break;
      }
    }
    if (block) {
      const look = parseLook(b, type);   // Phase T-STYLE: attach validated per-section style (or nothing)
      // G27: attach the validated per-element style override (or nothing). Precedence
      // rule (VALIDATED, not just rendered): style.bg_color and look.background are
      // mutually exclusive — the look bands force light text for contrast
      // (BLOCK_CSS .block--bg-accent/dark), and layering a custom palette over that
      // machinery would silently defeat both systems. When both arrive,
      // style.bg_color wins and look.background is dropped here; the rest of the
      // look (width/spacing/hideOn/…) still composes.
      const style = parseStyle(b);
      if (style) (block as any).style = style;
      if (look) {
        if (style?.bg_color) delete look.background;
        if (Object.keys(look).length) (block as any).look = look;
      }
      // Wave-1 G4: attach the validated style variant (or nothing — the default look
      // stores NO variant key, so a default block stays byte-identical in storage).
      const variant = parseVariant(type, b);
      if (variant) (block as any).variant = variant;
      // Item 225: the owner's link name for the section, tidy or nothing (lib/section_links.ts)
      const anchor = anchorOf((b as { anchor?: unknown }).anchor);
      if (anchor && typeof (b as { anchor?: unknown }).anchor === 'string') (block as any).anchor = anchor;
      // Phase EXP: attach the normalized auto-expiring window (or nothing). Parsing
      // is clockless — WHEN it shows is decided at render against snapshot.created_at.
      const win = parseWindow(b);
      if (win) { if (win.show_from) (block as any).show_from = win.show_from; if (win.show_until) (block as any).show_until = win.show_until; }
      out.push(block); src.push(ri); if (SINGLETON.has(type)) seen.add(type);
    }
    if (out.length >= MAX_BLOCKS) break;
  }
  return { blocks: out, src };
}

/** Resolve stored media IDs → MediaRefs using the serializer's ref() (which also
 *  registers them in the media manifest, so variants are generated — the ONE media
 *  pipeline, reused). A media block whose media can't resolve is dropped; a team
 *  keeps its text even without photos. StoredBlock[] → render-facing SiteBlock[]. */
// Phase RV: the reviews wall's approved reviews + honest aggregate are resolved
// alongside media (both are impure DB reads the serializer performs once). Passed as
// `extras` so the pure block engine never itself reads the DB. Absent/empty → the
// reviews_wall block resolves to nothing (rendered as absent), keeping goldens stable
// and honoring "shown only after approval".
export interface BlockResolveExtras {
  reviewsWall?: { items: import('./render_types.ts').ReviewDisplayItem[]; aggregate: { count: number; average: number } };
  /** Builder item 545: the owner has ticked Google reviews to show (lib/google_wall.ts). The wall then
   *  draws, even with none of its own yet, with a place the live page fills. */
  googleWall?: boolean;
  /** Builder item 554: the outside tools the studio names for this site (lib/outside_tools.ts). When given, an
   *  Outside tool section draws only if its address is one of them, as the site's safety rule allows only those. */
  tools?: Array<{ name: string; url: string }>;
  /** Builder item 749: the business has a street address a Map section with none of its own can show
   *  (lib/place_map.ts placeMapAddress). Without it such a section is empty, as before (item 259's placeholder). */
  hasPlace?: boolean;
}
// Phase T-STYLE: the media-bearing branches rebuild their block object, so carry
// the owner-chosen per-section style across the rebuild (default `out.push(b)` keeps it).
// Phase EXP: the auto-expiring window rides along the same way, so a rebuilt
// media block (team/gallery/image/columns/cards/…) keeps its show_from/show_until.
// unresolveBlockMedia carries the same fields back.
const lk = (b: StoredBlock) => ({
  ...(b.look ? { look: b.look } : {}),
  ...(b.style ? { style: b.style } : {}),   // G27: the per-element style override rides the rebuild too
  ...((b as any).show_from ? { show_from: (b as any).show_from } : {}),
  ...((b as any).show_until ? { show_until: (b as any).show_until } : {}),
  ...(b.variant ? { variant: b.variant } : {}),   // Wave-1 G4: the style variant rides the rebuild too
  ...(isAnchor(b.anchor) ? { anchor: b.anchor } : {}),   // item 225: so does the section's link name
});
// Item 329: an image + text section's big number and its line ride the rebuilds both ways; absent, nothing.
const bigNumber = (b: { number?: unknown; number_label?: unknown }) => ({
  ...(typeof b.number === 'string' && b.number ? { number: b.number } : {}),
  ...(typeof b.number_label === 'string' && b.number_label ? { number_label: b.number_label } : {}),
});
// Item 292: the photo behind a section rides the look. Resolved here like any other photo
// (through the one ref(), so it lands in the media manifest); gone from the library, the
// section falls back to its template's own band.
function lookPhotoIn(b: StoredBlock, ref: MediaRefFn): StoredBlock {
  const look = b.look as BlockLook | undefined;
  if (!look || look.background !== 'photo') return b;
  const { photo_id, ...rest } = look;
  const photo = photo_id ? ref(photo_id) : null;
  if (!photo) { const { background: _bg, veil: _v, ...plain } = rest; return { ...b, look: Object.keys(plain).length ? plain : undefined } as StoredBlock; }
  return { ...b, look: { ...rest, photo } } as StoredBlock;
}
// deno-lint-ignore no-explicit-any
function lookPhotoOut(b: any, idOf: (m: MediaRef) => string | null): any {
  const look = b.look as BlockLook | undefined;
  if (!look || look.background !== 'photo') return b;
  const { photo, ...rest } = look;
  const id = photo && typeof photo === 'object' ? idOf(photo) : null;
  if (!id) { const { background: _bg, veil: _v, ...plain } = rest; return { ...b, look: Object.keys(plain).length ? plain : undefined }; }
  return { ...b, look: { ...rest, photo_id: id } };
}
/** Builder item 667 (review Dec 13, 25 #3): did checking a section cut its words? A string field
 *  of the stored section longer than the same field after the check (spaces aside), in the
 *  section and in lists that kept every item. The drawing cuts at a sentence, silently; the
 *  publish check names such a section from this. Pure. */
export function wordsCut(raw: unknown, clean: unknown, depth = 0): boolean {
  if (depth > 6 || raw === null || raw === undefined || clean === null || clean === undefined) return false;
  const flat = (x: string) => x.replace(/\s+/g, ' ').trim();
  if (typeof raw === 'string') return typeof clean === 'string' && flat(raw).length > flat(clean).length + 1 && flat(clean).length >= 40;
  if (Array.isArray(raw)) return Array.isArray(clean) && raw.length === clean.length && raw.some((x, i) => wordsCut(x, clean[i], depth + 1));
  if (typeof raw === 'object' && typeof clean === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (k === 'url' && /<[a-z!]/i.test(String(v))) continue;   // item 290: a company's code, pasted: read down to its one link, and no words are lost
      if (wordsCut(v, (clean as Record<string, unknown>)[k], depth + 1)) return true;
    }
  }
  return false;
}

/** Item 290: a video's cover: the picture the owner chose, else the video's own (thumb), while it is still
 *  this link's. The video's own says which video it is of (`video`), for the way back: on the picture, not
 *  beside it, so what lists a section's changes sees a new photo and nothing else. */
type VideoCover = MediaRef & { video?: string };
function videoCover(v: { url: string; poster_id?: string; thumb?: VideoThumb }, ref: MediaRefFn): VideoCover | null {
  const chosen = v.poster_id ? ref(v.poster_id) : null;
  if (chosen || !v.thumb || v.thumb.of !== playableVideo(v.url)?.key) return chosen;
  const own = ref(v.thumb.id);
  return own ? { ...own, video: v.thumb.of } : null;
}
/** The publish's photo resolver: `original` asks for the uploaded file too (a Download section's). */
export type MediaRefFn = (id: string, opts?: { original?: boolean }) => MediaRef | null;
export function resolveBlockMedia(blocks: StoredBlock[], ref: MediaRefFn, extras?: BlockResolveExtras): SiteBlock[] {
  const out: SiteBlock[] = [];
  for (const raw of blocks) {
    const b = lookPhotoIn(raw, ref);
    switch (b.type) {
      case 'team':
        out.push({ type: 'team', title: b.title, members: b.members.map((m) => ({ name: m.name, role: m.role, bio: m.bio, media: m.media_id ? ref(m.media_id) : null })), ...lk(b) });
        break;
      case 'gallery': {
        // Wave-2 G18: captions stay index-aligned as unresolvable images drop out;
        // zoom rides the rebuild like look/variant. Both absent → identical output.
        const images: MediaRef[] = [], captions: string[] = [];
        b.image_ids.forEach((id, i) => {
          const m = ref(id); if (!m) return;
          images.push(m); captions.push(b.captions?.[i] || '');
        });
        if (images.length) out.push({ type: 'gallery', title: b.title, images,
          ...(captions.some(Boolean) ? { captions } : {}),
          ...(b.zoom ? { zoom: true as const } : {}), ...(b.follow ? { follow: b.follow } : {}), ...lk(b) } as SiteBlock);
        break;
      }
      case 'before_after': {
        const items: SiteBlockBeforeAfter['items'] = [];
        for (const it of b.items) {
          const before = ref(it.before_id), after = ref(it.after_id);
          if (before && after) items.push({ before, after, ...(it.caption ? { caption: it.caption } : {}) });
        }
        if (items.length) out.push({ type: 'before_after', title: b.title, items, ...lk(b) });
        break;
      }
      case 'video':
        out.push({ type: 'video', title: b.title, url: b.url, caption: b.caption, poster: videoCover(b, ref), ...lk(b) });
        break;
      case 'tool': {   // item 554: a tool the studio no longer names for this site draws nothing
        const origin = (u: string) => { try { return new URL(u).origin; } catch { return ''; } };
        const named = extras?.tools?.some((t) => origin(t.url) === origin(b.url)), list = shortListTool(b.url);
        // item 290: one on the short list needs no naming; it goes by its maker's name (`short`: what a press opens
        // is read off its link when it is drawn). One the studio named itself, this link or by a name of its own, stays the studio's
        const short = named && (b.name !== list?.name || extras!.tools!.some((t) => t.url === b.url)) ? null : list;
        if (short) out.push({ ...b, name: short.name, short: true } as SiteBlock);
        else if (named || !extras?.tools) out.push(b);
        break;
      }
      case 'partners': {   // item 554: links stay index-aligned as logos that are gone drop out
        const logos: MediaRef[] = [], links: string[] = [];
        b.image_ids.forEach((id, i) => { const m = ref(id); if (!m) return; logos.push(m); links.push(b.links?.[i] || ''); });
        if (logos.length) out.push({ type: 'partners', title: b.title, logos, ...(links.some(Boolean) ? { links } : {}), ...lk(b) });
        break;
      }
      case 'reviews_wall': {   // inject approved reviews + honest aggregate; drop when
        // there are none to show (never render an empty wall / fabricate a rating).
        const rw = extras?.reviewsWall;
        const google = extras?.googleWall === true;   // builder item 545: ticked Google reviews, filled in by the live page
        if (rw && rw.aggregate.count > 0 && rw.items.length) {
          out.push({ type: 'reviews_wall', title: b.title, reviews: rw.items.slice(0, b.max || 12), aggregate: rw.aggregate, ...(google ? { google: true } : {}), ...lk(b) });
        } else if (google) {
          out.push({ type: 'reviews_wall', title: b.title, reviews: [], aggregate: { count: 0, average: 0 }, google: true, ...lk(b) });
        }
        break;
      }
      case 'map': {   // an address keeps the block valuable even if the image can't resolve
        const image = b.image_media_id ? ref(b.image_media_id) : null;
        // item 749: one with no address or picture of its own shows the business's, when it has a street address
        if (image || b.address || extras?.hasPlace) out.push({ type: 'map', title: b.title, image, address: b.address, directions_url: b.directions_url, ...lk(b) });
        break;
      }
      case 'image': {   // an image with no resolvable media is nothing to show — drop it
        const image = b.image_id ? ref(b.image_id) : null;
        if (image) out.push({ type: 'image', title: b.title, image, caption: b.caption, alt: b.alt, link: b.link, decorative: b.decorative, ...(b.size ? { size: b.size } : {}), ...lk(b) });
        break;
      }
      case 'columns':   // prose/button ride through; each column's image resolves (or drops to null)
        out.push({ type: 'columns', id: b.id, title: b.title, columns: b.columns.map((c) => {
          const cell: SiteBlockColumns['columns'][number] = { body: c.body, image: c.image_id ? ref(c.image_id) : null, button: c.button, span: c.span };
          // #184: a nested cell component resolves its OWN media through the same ref()
          // (one media pipeline). If it resolves to nothing (e.g. an image whose media is
          // gone), the cell simply falls back to its body/image/button.
          if (c.block) { const rb = resolveBlockMedia([c.block], ref, extras)[0]; if (rb) cell.block = rb; }
          return cell;
        }), ...lk(b) });
        break;
      case 'tabs':   // each tab's body/label ride through; optional image resolves (or null)
        out.push({ type: 'tabs', title: b.title, tabs: b.tabs.map((t) => ({ label: t.label, body: t.body, image: t.image_id ? ref(t.image_id) : null })), ...lk(b) });
        break;
      case 'carousel': {   // each slide's image resolves; a slide whose image is gone is dropped
        const slides = b.slides.map((sl) => ({ image: sl.image_id ? ref(sl.image_id) : null, caption: sl.caption })).filter((sl) => sl.image);
        if (slides.length) out.push({ type: 'carousel', title: b.title, slides, ...lk(b) });
        break;
      }
      case 'cards':
        out.push({ type: 'cards', id: b.id, title: b.title, cards: b.cards.map((c) => ({ heading: c.heading, text: c.text, image: c.image_id ? ref(c.image_id) : null, link: c.link })), ...lk(b) });
        break;
      case 'download': {   // a download with no resolvable file is nothing to offer — drop it
        // builder item 760 (review Dec 13, 25 #16): a photo picked here downloads as the file that was
        // uploaded, not its 1,600 px web copy; the publish ships that file (lib/serializer.ts)
        const file = b.file_id ? ref(b.file_id, { original: true }) : null;
        if (file) out.push({ type: 'download', title: b.title, file, label: b.label, ...lk(b) });
        break;
      }
      case 'image_text': {   // prose keeps the block valuable even if the image can't resolve
        const image = b.image_id ? ref(b.image_id) : null;
        if (image || b.body) out.push({ type: 'image_text', title: b.title, image, body: b.body, side: b.side, button: b.button, ...bigNumber(b), ...lk(b) });
        break;
      }
      case 'freeform': {   // G25: each image element resolves through the SAME ref()
        // (one media pipeline — variants/manifest registration automatic); an element
        // whose image can't resolve is DROPPED (the `image` block posture: its media
        // is its substance). A stored alt override folds into the resolved MediaRef.
        // Text/button elements ride through untouched. Nothing left → block dropped.
        const elements: SiteBlockFreeform['elements'] = [];
        for (const el of b.elements) {
          const base = { id: el.id, kind: el.kind, x: el.x, y: el.y, w: el.w, h: el.h, z: el.z, ...(el.hide_on_phone ? { hide_on_phone: true as const } : {}) };
          if (el.kind === 'image' && el.image) {
            const m = ref(el.image.image_id);
            if (!m) continue;
            const media = notWords(el.image.alt) ? m : { ...m, alt: el.image.alt! };
            elements.push({ ...base, kind: 'image', image: { image: media, ...(el.image.decorative ? { decorative: true as const } : {}) } });
          } else if (el.kind === 'text' && el.text) {
            elements.push({ ...base, kind: 'text', text: el.text });
          } else if (el.kind === 'button' && el.button) {
            elements.push({ ...base, kind: 'button', button: el.button });
          }
        }
        if (elements.length) out.push({ type: 'freeform', id: b.id, title: b.title, aspect: b.aspect, elements, ...lk(b) });
        break;
      }
      case 'stack':   // item 57: each photo resolves through the same ref(); one that can't
        // leaves its block empty, in its place, so the blocks never renumber. A photo's own
        // description folds into it, the free-form way, and stays on the block for the way back.
        out.push({ type: 'stack', items: b.items.map((it): SiteBlockStackItem => { if (it.kind === 'image' && notWords(it.alt)) { const { image_id, ...rest } = it; return { ...rest, image: image_id ? ref(image_id) : null }; }
          if (it.kind === 'image') { const { image_id, ...rest } = it; const m = image_id ? ref(image_id) : null; return { ...rest, image: m && it.alt ? { ...m, alt: it.alt } : m }; }
          if (it.kind === 'video') { const { poster_id: _p, thumb: _t, ...rest } = it; return { ...rest, poster: videoCover(it, ref) }; }
          if (it.kind === 'map') { const { image_id, ...rest } = it; return { ...rest, image: image_id ? ref(image_id) : null }; }
          return it;
        }), ...(b.column ? { column: b.column } : {}), ...(b.gap ? { gap: b.gap } : {}), ...lk(b) });
        break;
      default:
        out.push(b);
    }
  }
  return out;
}

/** resolveBlockMedia + provenance: `src[m]` is the INPUT (validated-list) index
 *  that output block `blocks[m]` came from. resolveBlockMedia is per-block
 *  independent (each input yields 0 or 1 output — a media-less block DROPS, a
 *  reviews_wall with no approved reviews DROPS; nothing ever expands), so probing
 *  it one block at a time reproduces the exact same output, in order, while
 *  recording which input survived. G13: lets the render stamp each block's true
 *  stored index so the canvas never re-derives it from a post-resolve sid.
 *  `blocks` is byte-identical to resolveBlockMedia(blocks, ref, extras). */
export function resolveBlockMediaTracked(blocks: StoredBlock[], ref: MediaRefFn, extras?: BlockResolveExtras): { blocks: SiteBlock[]; src: number[] } {
  const out: SiteBlock[] = [];
  const src: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const one = resolveBlockMedia([blocks[i]], ref, extras);   // 0 or 1 (per-block independent)
    for (const r of one) { out.push(r); src.push(i); }
  }
  return { blocks: out, src };
}

/** The way back from resolveBlockMedia, for a restore from a version kept before its
 *  stored lists were (lib/draft_writer.ts): render-facing blocks → the stored shape,
 *  each MediaRef back to the media id `idOf` finds for it. A photo that's no longer in
 *  the library (null) leaves its place empty: a gallery, a logo row, a carousel or a
 *  before-and-after pair loses that photo, and every other section keeps its words. A
 *  free-form photo's own alt text comes back when it differs from the photo's (`altOf`).
 *  A reviews wall goes back to how many it shows. What the render never had can't come
 *  back: a link to a saved section returns as a copy of it, and a section validateBlocks
 *  left out stays out. Pure. */
export function unresolveBlockMedia(blocks: unknown, idOf: (m: MediaRef) => string | null, altOf?: (id: string) => string | undefined): StoredBlock[] {
  const id = (m: MediaRef | null | undefined): string | null => (m && typeof m === 'object' ? idOf(m) : null);
  const put = (key: string, m: MediaRef | null | undefined): Record<string, string> => { const v = id(m); return v ? { [key]: v } : {}; };
  // item 290: a video's own picture goes back as that, never as one the owner chose
  const cover = (v: { poster?: VideoCover | null }) => { const m = id(v.poster), of = v.poster?.video; return !m ? {} : of ? { thumb: { of, id: m } } : { poster_id: m }; };
  const out: StoredBlock[] = [];
  for (const raw of arr(blocks)) {
    if (!raw || typeof raw !== 'object') continue;
    const b = lookPhotoOut(raw, idOf);
    switch (b.type) {
      case 'team':
        out.push({ type: 'team', title: b.title, members: arr(b.members).map((m) => ({ name: m.name, role: m.role, bio: m.bio, ...put('media_id', m.media) })), ...lk(b) });
        break;
      case 'gallery': {   // captions stay index-aligned as photos that are gone drop out
        const image_ids: string[] = [], captions: string[] = [];
        arr(b.images).forEach((m, i) => { const v = id(m); if (!v) return; image_ids.push(v); captions.push(arr(b.captions)[i] || ''); });
        out.push({ type: 'gallery', title: b.title, image_ids, ...(captions.some(Boolean) ? { captions } : {}), ...(b.zoom ? { zoom: true } : {}), ...(b.follow ? { follow: b.follow } : {}), ...lk(b) } as StoredBlock);
        break;
      }
      case 'before_after': {   // a pair is its two photos
        const items = arr(b.items).map((it) => ({ before_id: id(it.before), after_id: id(it.after), caption: it.caption }))
          .filter((it) => it.before_id && it.after_id) as Array<{ before_id: string; after_id: string; caption?: string }>;
        out.push({ type: 'before_after', title: b.title, items, ...lk(b) });
        break;
      }
      case 'video':
        out.push({ type: 'video', title: b.title, url: b.url, caption: b.caption, ...cover(b), ...lk(b) });
        break;
      case 'tool':   // item 554: no photos in it; it goes back as it was drawn
        out.push({ type: 'tool', title: b.title, name: b.name, url: b.url, ...(b.intro ? { intro: b.intro } : {}), ...(b.button ? { button: b.button } : {}), ...(b.height ? { height: b.height } : {}), ...lk(b) } as StoredBlock);
        break;
      case 'partners': {   // item 554: links stay index-aligned as logos that are gone drop out
        const image_ids: string[] = [], links: string[] = [];
        arr(b.logos).forEach((m, i) => { const v = id(m); if (!v) return; image_ids.push(v); links.push(arr(b.links)[i] || ''); });
        out.push({ type: 'partners', title: b.title, image_ids, ...(links.some(Boolean) ? { links } : {}), ...lk(b) } as StoredBlock);
        break;
      }
      case 'reviews_wall':   // the reviews were the approved ones at the time; the block keeps only how many to show
        out.push({ type: 'reviews_wall', title: b.title, max: Math.min(50, Math.max(12, arr(b.reviews).length)), ...lk(b) });
        break;
      case 'map':
        out.push({ type: 'map', title: b.title, ...put('image_media_id', b.image), address: b.address, directions_url: b.directions_url, ...lk(b) });
        break;
      case 'image':
        out.push({ type: 'image', title: b.title, ...put('image_id', b.image), caption: b.caption, alt: b.alt, link: b.link, decorative: b.decorative, ...lk(b) });
        break;
      case 'columns':
        out.push({ type: 'columns', id: b.id, title: b.title, columns: arr(b.columns).map((c) => {
          const nested = c.block ? unresolveBlockMedia([c.block], idOf, altOf)[0] : undefined;
          return { body: c.body, ...put('image_id', c.image), button: c.button, span: c.span, ...(nested ? { block: nested } : {}) };
        }), ...lk(b) });
        break;
      case 'tabs':
        out.push({ type: 'tabs', title: b.title, tabs: arr(b.tabs).map((t) => ({ label: t.label, body: t.body, ...put('image_id', t.image) })), ...lk(b) });
        break;
      case 'carousel':   // a slide is its photo
        out.push({ type: 'carousel', title: b.title, slides: arr(b.slides).map((sl) => ({ image_id: id(sl.image), caption: sl.caption })).filter((sl) => sl.image_id) as Array<{ image_id: string; caption?: string }>, ...lk(b) });
        break;
      case 'cards':
        out.push({ type: 'cards', id: b.id, title: b.title, cards: arr(b.cards).map((c) => ({ heading: c.heading, text: c.text, ...put('image_id', c.image), link: c.link })), ...lk(b) });
        break;
      case 'download':
        out.push({ type: 'download', title: b.title, ...put('file_id', b.file), label: b.label, ...lk(b) });
        break;
      case 'image_text':
        out.push({ type: 'image_text', title: b.title, ...put('image_id', b.image), body: b.body, side: b.side, button: b.button, ...bigNumber(b), ...lk(b) } as StoredBlock);
        break;
      case 'freeform': {   // a photo element is its photo
        const elements: StoredFreeformElement[] = [];
        for (const el of arr(b.elements)) {
          const base = { id: el.id, kind: el.kind, x: el.x, y: el.y, w: el.w, h: el.h, z: el.z, ...(el.hide_on_phone ? { hide_on_phone: true as const } : {}) };
          if (el.kind === 'image') {
            const m = el.image?.image, v = id(m);
            if (!v) continue;
            const alt = String(m?.alt ?? '');
            elements.push({ ...base, kind: 'image', image: { image_id: v, ...(altOf && alt && alt !== (altOf(v) ?? '') ? { alt } : {}), ...(el.image.decorative ? { decorative: true as const } : {}) } });
          } else if (el.kind === 'text' && el.text) elements.push({ ...base, kind: 'text', text: el.text });
          else if (el.kind === 'button' && el.button) elements.push({ ...base, kind: 'button', button: el.button });
        }
        out.push({ type: 'freeform', id: b.id, title: b.title, aspect: b.aspect, elements, ...lk(b) });
        break;
      }
      case 'stack':   // a block's photo goes back to its id; one that's gone leaves the block empty, in its place
        out.push({ type: 'stack', items: arr(b.items).filter((it) => it && typeof it === 'object').map((it) => {
          if (it.kind === 'image') { const { image, ...rest } = it; return { ...rest, ...put('image_id', image) }; }
          if (it.kind === 'video') { const { poster: _p, ...rest } = it; return { ...rest, ...cover(it) }; }
          if (it.kind === 'map') { const { image, ...rest } = it; return { ...rest, ...put('image_id', image) }; }
          return { ...it };
        }), ...(b.column ? { column: b.column } : {}), ...(b.gap ? { gap: b.gap } : {}), ...lk(b) } as StoredBlock);
        break;
      default:
        out.push({ ...b });
    }
  }
  return out;
}

// ── G27 · server-side contrast recomputation (design doc §3/§5). NEVER a hard
// block, per Eric ("ship with contrast warnings, not blocks"): a failing pair
// still validates, stores, and publishes — this pure helper is what the save
// response and the publish-time warnings channel (manifest validation.warnings
// precedent + the site-health rail) cite, so an ignored warning stays visible,
// not buried. A pair the owner acknowledged (contrast_ack) is STILL reported,
// flagged `acknowledged`, for the "kept" wording ("1 section has a contrast
// warning you chose to keep") — owner-only surfacing per Eric's decision. Uses
// the SAME WCAG math the Brand Kit derivation uses (brand_kit.contrastRatio),
// so the server and the editor's client port can never disagree. Pure.
export interface BlockStyleContrastWarning {
  index: number;          // position in the validated block list
  type: string;           // block type, for the warning sentence
  ratio: number;          // rounded to 1 decimal (the "Contrast 2.8" chip number)
  text_color: string;
  bg_color: string;
  acknowledged: boolean;  // contrast_ack === true was stored with the pair
}
export function styleContrastWarnings(blocks: StoredBlock[], min = 4.5): BlockStyleContrastWarning[] {
  const out: BlockStyleContrastWarning[] = [];
  blocks.forEach((b, index) => {
    const st = b.style;
    if (!st?.text_color || !st.bg_color) return;   // the governing pair needs both ends stored
    const ratio = Math.round(contrastRatio(st.text_color, st.bg_color) * 10) / 10;
    if (ratio < min) out.push({ index, type: b.type, ratio, text_color: st.text_color, bg_color: st.bg_color, acknowledged: st.contrast_ack === true });
  });
  return out;
}

/** A section set to Full width (Layout, Width): its photos and grids run nearly to the page's edges. */
const fullWidth = (b: unknown): boolean => (b as { look?: { width?: unknown } } | null)?.look?.width === 'full';

// AVIF sits beside WebP at the same widths: the deterministic variant path only
// differs by extension (see serializer.variantPath), so we derive the AVIF srcset
// from the WebP one — zero external origins, self-hosted variants only.
const avifOf = (webpPath: string): string => webpPath.replace(/\.webp$/, '.avif');

/** Deterministic responsive image from a resolved MediaRef — mirrors each template's
 *  img(): a <picture> that offers AVIF then WebP (browser picks the first it supports)
 *  with the <img> as the ultimate fallback. Preserves alt, lazy-load, dimensions, and
 *  focal crop. Zero external origins. */
function blockImg(m: MediaRef, esc: (s: string) => string, attr: (s: string) => string, sizes: string, opts?: { decorative?: boolean }): string {
  const v = m.variants || {};
  // a version saved before Nov 30 2026 has no 1,200 px file; review Dec 13, 02 #6: each file at the width it really is
  const order = photoSteps(v, m.width);
  const webpSrcset = order.map(([k, w]) => `${attr(v[k])} ${w}w`).join(', ');
  const src = v.w800 || v.w400 || Object.values(v)[0]; if (!src) return '';
  const dims = m.width && m.height ? ` width="${m.width}" height="${m.height}"` : '';
  // Phase G3 (focal beyond hero): presence_media.focal_x/y ride the MediaRef into every
  // block image (gallery, carousel, cards, columns, team, image, image_text, before/after,
  // video poster, map, teaser) — object-position keeps the chosen point framed wherever
  // the block's CSS cover-crops. Guarded: both coordinates must be finite numbers,
  // clamped to 0-100; anything else omits the style entirely (deterministic + safe).
  const fx = Number(m.focal?.x), fy = Number(m.focal?.y);
  const focal = m.focal && Number.isFinite(fx) && Number.isFinite(fy)
    ? ` style="${attr(`object-position:${Math.min(100, Math.max(0, fx))}% ${Math.min(100, Math.max(0, fy))}%`)}"`
    : '';
  // Decorative → empty alt + role="presentation" (announced by nothing). Otherwise
  // the media's alt describes the image for AT + search.
  const a11y = opts?.decorative ? ` alt="" role="presentation"` : ` alt="${attr(m.alt || '')}"`;
  const imgTag = `<img src="${attr(src)}"${webpSrcset ? ` srcset="${webpSrcset}" sizes="${attr(sizes)}"` : ''}${a11y}${dims} loading="lazy" decoding="async"${focal}>`;
  if (!webpSrcset) return imgTag;   // single-variant edge: nothing to choose between
  const avifSrcset = order.map(([k, w]) => `${attr(avifOf(v[k]))} ${w}w`).join(', ');
  // the Nov 30 speed test: a phone at three pixels a point is sent photos for two (the <img>'s own
  // list is read only by a browser that shows neither format, so it stays as it was)
  const sz = ` sizes="${attr(capAtTwice(sizes))}"`;
  return `<picture><source type="image/avif" srcset="${avifSrcset}"${sz}><source type="image/webp" srcset="${webpSrcset}"${sz}>${imgTag}</picture>`;
}

// ── Render context: the escapers + safe-href a template already has, injected so
//    this module stays free of any template's helper imports. ──
// ── Phase RV: the reviews' HONEST schema.org, folded into the page's ONE business
//    node. A standalone AggregateRating/Review node would create a SECOND, duplicate
//    LocalBusiness on the page (Google merges/ignores duplicates); instead a template
//    spreads this onto its ldBusiness() output, so aggregateRating + review sit on the
//    real business — the correct rich-results shape. Counts only approved rows (the
//    resolved block already carries approved-only data). Returns null when there is
//    nothing approved to show, so a template with no reviews_wall is byte-identical. ──
// Builder item 383: Google reads these reviews but shows no stars in its results for reviews a
// business collects on its own site, so nothing here (or in the builder's words) promises any.
// What is told is only what the wall shows: the reviews on it, each with the name its writer gave
// (one with no name is left out of the list, never given one), and the average and count the
// wall prints.
export function reviewsSchema(blocks: SiteBlock[] | undefined, now?: string, tz?: string): { aggregateRating: object; review?: object[] } | null {
  const rw = (blocks || []).find((b) => b.type === 'reviews_wall'
    // Phase EXP: a reviews wall outside its window isn't shown, so it emits no schema either.
    && (!now || isVisibleNow(b as { show_from?: string; show_until?: string }, now, tz))) as SiteBlockReviewsWall | undefined;
  if (!rw || !rw.aggregate || rw.aggregate.count < 1 || !rw.reviews.length) return null;
  const named = rw.reviews.slice(0, 20).filter((r) => r.author && r.author !== UNNAMED_REVIEWER);
  return {
    aggregateRating: { '@type': 'AggregateRating', ratingValue: rw.aggregate.average, reviewCount: rw.aggregate.count, bestRating: 5, worstRating: 1 },
    ...(named.length ? { review: named.map((r) => ({
      '@type': 'Review',
      reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
      author: { '@type': 'Person', name: r.author },
      reviewBody: r.body,
      ...(r.date ? { datePublished: r.date } : {}),
    })) } : {}),
  };
}

export interface BlockRenderCtx {
  esc: (s: string) => string;
  attr: (s: string) => string;
  safeHref: (s: string) => string | null;
  /** Phase FB: the public submit endpoint for custom form blocks (site.formEndpoint). */
  formEndpoint?: string;
  /** Builder item 589: the site's services, for a quote form's "What do you need?" (lib/forms.ts withServiceChoices). */
  services?: string[];
  /** Phase BK: the public native-booking API base (site.bookEndpoint = …/book/:siteId).
   *  The booking block's first-party enhancer calls /types, /slots, and POSTs here. */
  bookEndpoint?: string;
  /** Phase EXP: the deterministic publish clock (snapshot.created_at). When set,
   *  a section outside its show_from/show_until window is omitted from the output.
   *  When absent (e.g. a direct unit call), every section renders — so no-window
   *  output is byte-identical to before this feature. */
  now?: string;
  /** builder item 851: the business's own time zone, which its sections' days and its events' go by (siteZone) */
  tz?: string;
  /** G13 (internal): set by the columns-cell re-entry so a NESTED block render
   *  emits no data-dds-* stamps — a nested cell isn't a page section and its
   *  fields need a ctx path prefix (a later slice, design doc §4). */
  noDds?: boolean;
  /** G13: per-block STORED-list index (the serializer's blocks_src, index-aligned
   *  with the input list) — stamped as `data-dds-src` so the canvas joins a
   *  clicked section straight to its working-copy index, immune to the resolve
   *  steps that shift the per-type sid counters. Absent (an old snapshot, a
   *  direct unit call) → no attribute; the canvas falls back to the sid join. */
  src?: number[];
  /** Item 299: the business's name and address, the place an event has unless it names its own. */
  place?: { name: string; address: string };
  /** Builder item 749: the map drawn of the business's address (content.settings.place_map), for a Map section with no picture. */
  placeMap?: MediaRef;
  /** Builder item 747 (internal): the page's name counters, carried into a column's nested section. */
  seq?: { tabs: number; zoom: number; signup: number };
}

// G13: a rendered block's ROOT tag — the applyStyle idiom widened one character
// so the space divider's `class="block-divider …"` root is covered too (`[ -]`
// matches `class="block ` and `class="block-`). Group 2 keeps an anchor id that
// the second pass may already have stamped.
// Review Dec 13 (report 25 #1): a section given its own colours is drawn with a style attribute
// before its class (applyStyle), so this matched nothing, the section went unstamped, and the
// editor lost its handles on it. Group 2 now keeps every attribute before the class, as fullBand does.
const DDS_ROOT_RE = /<(section|nav|div)((?:\s+[a-z-]+="[^"]*")*?)\s+class="block([ -])/;

export interface RenderedBlock { key: string; type: SiteBlockType; html: string; ld?: object }

// Item 447: Google reads an Offer's price as one number, its currency apart, so it is told a price
// only when the owner's words are one plain price ("$55", "1,200", "£20.50"). Words around a number
// ("from $1,200", "$45 to $60", "$129 a month", "Call for a quote") tell it none rather than a wrong
// one; the page still shows the words as typed. Used by the pricing section here and by the menu and
// services data in template_kit.ts. Pure.
const PRICE_CURRENCY: Record<string, string> = { '$': 'USD', '£': 'GBP', '€': 'EUR' };
export function plainPrice(p?: string | null): { price: string; priceCurrency: string } | undefined {
  const m = /^\s*([$£€]?)\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s*$/.exec(String(p ?? ''));
  return m ? { price: m[2].replace(/,/g, '') + (m[3] || ''), priceCurrency: PRICE_CURRENCY[m[1]] || 'USD' } : undefined;
}
/** Builder item 959: what a strip that scrolls sideways needs to be moved with the keyboard: a tab stop, as Safari gives
 *  a box that scrolls none of its own, and a name to be read out when the keyboard lands on it (the slideshow has both). */
const stripKeys = (name: string, attr: (s: string) => string): string => ` tabindex="0" role="group" aria-label="${attr(name)}"`;
export { cellWords };
/** Builder item 966: about how wide a figure is, in ems of its bold face, so a card half a phone wide can hold it on one
 *  line. One too long for that ("Over 10 years of care") is measured by its longest word, and wraps between its words. */
const figureEms = (v: string): number => {
  const wide = (t: string) => [...t].reduce((n, c) => n + (/[\s.,:;'’!|iljI]/.test(c) ? .36 : /[MWmw@%&★…—]/.test(c) ? 1 : /[a-z]/.test(c) ? .62 : .7), 0);
  const all = wide(v);
  return all <= 6.6 ? all : Math.max(...v.split(/\s+/).map(wide));
};
// Item 329: a plan's price in the 'plans' design, big up to its first number ("$129", "From $95")
// and the rest small (" a month"). The words are only split, never changed, so the element still
// reads as the owner typed it; a price with no number in it is drawn at one size.
const planPrice = (p: string, esc: (s: string) => string): string => {
  const m = /^(\D{0,12}?\d[\d.,]*)([\s\S]*)$/.exec(p);
  if (!m) return `<span class="pp-word">${esc(p)}</span>`;
  return `<span class="pp-big">${esc(m[1])}</span>${m[2] ? `<span class="pp-per">${esc(m[2])}</span>` : ''}`;
};

// ── Events: dates stay honest — ISO in storage renders human, pure string math
//    (no clock, no timezone). Anything else renders exactly as the owner wrote it. ──
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** Item 299: has this event's day passed at `nowIso`? An event stays listed through its own day in the
 *  business's own time zone (builder item 851: it went by London's, so tonight's event was gone at 4 PM
 *  in Burbank). The sweep's bound, lib/content_window.ts eventDays, is the same instant. Pure. */
export const eventUntil = (ymd: string, tz?: string): string | null => (ISO_DATE_RE.test(ymd) ? boundAt(`${ymd}T23:59:59.999Z`, 'until', tz)! : null);
export function eventPassed(ymd: string, nowIso: string, tz?: string): boolean {
  const until = eventUntil(ymd, tz);
  return !!until && (tz ? until <= nowIso : until < nowIso);
}
/** Item 303: "2026-05-02" → "May 2, 2026" (null when not a plausible ISO date). */
const humanDateLong = (d: string): string | null => {
  const m = ISO_DATE_RE.exec(d); if (!m) return null;
  const short = humanDate(d); return short ? `${short}, ${m[1]}` : null;
};
/** Item 290: the play mark, drawn: the ▶ letter turns into a coloured sticker on an iPhone. */
const PLAY_MARK = (px: number) => `<svg viewBox="0 0 24 24" width="${px}" height="${px}" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8 5v14l11-7z"/></svg>`;
/** Item 554: a Follow button's words, by the site it goes to. */
export function followWords(href: string): string {
  const host = (/^https:\/\/(?:www\.|m\.)?([^/?#]+)/i.exec(href) || [])[1]?.toLowerCase() || '';
  const name = host === 'instagram.com' ? 'Instagram' : host === 'facebook.com' ? 'Facebook' : host === 'tiktok.com' ? 'TikTok' : host === 'pinterest.com' ? 'Pinterest' : '';
  return name ? `Follow us on ${name}` : 'Follow us';
}
/** Item 554: the weekday of an ISO date ("2026-12-08" → "Tuesday"). Pure string and calendar math, no clock. */
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (ymd: string): string => {
  const m = ISO_DATE_RE.exec(ymd); if (!m) return '';
  return WEEKDAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()];
};
/** "2026-07-26" → "Jul 26" (null when not a plausible ISO date). */
const humanDate = (d: string): string | null => {
  const m = ISO_DATE_RE.exec(d); if (!m) return null;
  const mo = Number(m[2]), day = Number(m[3]);
  if (mo < 1 || mo > 12 || day < 1 || day > 31) return null;
  return `${MONTHS[mo - 1]} ${day}`;
};

// ── Social: inline SVG icons — self-hosted markup, zero external origins, one
//    consistent stroke weight. Evocative line icons (not trademark-exact glyphs);
//    unknown networks fall back to a generic link icon. ──
const SOCIAL_ICONS: Record<string, string> = {
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
  facebook: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  x: '<path d="M4 4l16 16"/><path d="M20 4L4 20"/>',
  tiktok: '<path d="M14 4v9.5a3.75 3.75 0 1 1-3.75-3.75"/><path d="M14 4c.4 2.8 2.3 4.7 5 5"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><polygon points="10 9.2 15 12 10 14.8 10 9.2" fill="currentColor" stroke="none"/>',
  linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4V8h4v2"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
  yelp: '<polygon points="12 2 14.6 8.6 21.5 9.3 16.5 13.9 17.9 20.8 12 17.3 6.1 20.8 7.5 13.9 2.5 9.3 9.4 8.6 12 2"/>',
  google: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
};
/** Each network by its own name, here and in the footer (template_kit.ts). */
export const SOCIAL_LABELS: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', x: 'X', twitter: 'X', tiktok: 'TikTok',
  youtube: 'YouTube', linkedin: 'LinkedIn', yelp: 'Yelp', google: 'Google', google_maps: 'Google Maps',
};
const socialIcon = (network: string): string => {
  const key = network === 'twitter' ? 'x' : network;
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${SOCIAL_ICONS[key] || SOCIAL_ICONS.link}</svg>`;
};

// ── Item 304: a small set of line icons for "Why choose us", drawn in the site's accent colour.
//    One stroke weight, 24-unit box, no outside file. The editor offers the same set in a grid;
//    a feature's icon is stored as "icon:<name>". ──
export const LINE_ICONS: Record<string, string> = {
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  heart: '<path d="M12 20s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.4-7 10-7 10z"/>',
  leaf: '<path d="M4 20c0-9 5-14 16-16-1 11-6 16-15 16"/><path d="M4 20l8-8"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  tool: '<path d="M14.7 6.3a4 4 0 0 0 5 5L22 8.5 15.5 2 12.7 4.3a4 4 0 0 0 2 2z"/><path d="M3 21l9.5-9.5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  'map-pin': '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  award: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14L7 22l5-3 5 3-1.5-8"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  truck: '<path d="M1 7h13v9H1z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="5" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  dollar: '<path d="M12 2v20"/><path d="M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.5 5 3 5 1.6 5 3.5-2.2 3.5-5 3.5-5-1.6-5-3.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17" cy="9" r="2.5"/><path d="M22 19c0-2.6-1.8-4.5-4.5-4.8"/>',
  chat: '<path d="M21 12a8 8 0 0 1-8 8H6l-3 3V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2.5 2.5"/>',
  gift: '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M12 9v12M3 14h18"/><path d="M12 9c-2-4-7-4-7-1s5 1 7 1zm0 0c2-4 7-4 7-1s-5 1-7 1z"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
};
export const lineIcon = (name: string): string =>
  `<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${LINE_ICONS[name] || LINE_ICONS.star}</svg>`;

// ── Anchors + Table of contents ──────────────────────────────────────────────
// Blocks whose section ALWAYS shows an <h2> (title or this fallback). The fallback
// text MUST match the render's h2() fallback so the anchor slug matches the shown
// heading. Title-optional blocks (richtext/image/image_text/buttons/columns/cards/
// download/form) get a heading only when the owner set a title; cta/divider/toc none.
const MANDATORY_H2: Record<string, string> = {
  features: 'Why choose us', stats: 'By the numbers', team: 'Meet the team', process: 'How it works',
  pricing: 'Pricing', certifications: 'Credentials & certifications', service_areas: 'Areas we serve',
  gallery: 'Gallery', before_after: 'Before & after', video: 'Video', newsletter: 'Get updates from us',
  social: 'Find us online', events: 'Upcoming events', map: 'Find us', accordion: 'More information',
  partners: 'Trusted by', reviews: 'What customers say', reviews_wall: 'Reviews', appointment: 'Book an appointment',
  booking: 'Book an appointment',
};
/** The effective (displayed) heading of a block, or null when it shows none. */
function effHeading(b: SiteBlock): string | null {
  if (Object.prototype.hasOwnProperty.call(MANDATORY_H2, b.type)) return (b as { title?: string }).title || MANDATORY_H2[b.type];
  if (b.type === 'cta' || b.type === 'divider' || b.type === 'toc') return null;
  if (b.type === 'stack') { const h = b.items.find((it) => it.kind === 'heading' && it.text); return h && h.kind === 'heading' ? h.text : null; }   // item 57: its first heading names it
  return (b as { title?: string }).title || null;   // title-optional blocks
}
/** A stable, human-ish anchor slug (deterministic — same text → same id). */
function slugifyAnchor(t: string): string {
  return t.toLowerCase().replace(/&[a-z]+;/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'section';
}
/** The id each section on a page gets (null for one drawn as no <section>, passed as null).
 *  Item 225: a section's own link name comes first and is never renamed; a second section
 *  with the same name keeps its heading's id instead. Every other section takes its heading's
 *  slug, numbered past any id already used, exactly as before for a page with no link names.
 *  Pure: the render's second pass and the publish check (lib/manifest_validate.ts) share it. */
export function sectionIdsFor(blocks: ReadonlyArray<SiteBlock | null>): Array<string | null> {
  const used = new Set<string>();
  const own = blocks.map((b) => {
    const a = b && (b as { anchor?: unknown }).anchor;
    if (!isAnchor(a) || used.has(a)) return null;
    used.add(a); return a;
  });
  return blocks.map((b, i) => {
    if (!b) return null;
    if (own[i]) return own[i];
    const base = slugifyAnchor(effHeading(b) || b.type);
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  });
}

// ── Phase T-STYLE: an owner-chosen `look` → a small set of deterministic CSS
// classes stamped onto the section's `class="block …"`. Enumerated only (validated
// upstream), so this never emits arbitrary CSS. A block with no `look` (the default)
// gets NO extra class, so its markup is byte-identical to before this feature. The
// matching rules live in BLOCK_CSS. ──
function lookClasses(look?: BlockLook): string {
  if (!look) return '';
  const c: string[] = [];
  if (look.background === 'tinted') c.push('block--bg-tint');
  else if (look.background === 'plain') c.push('block--bg-plain');
  else if (look.background === 'accent') c.push('block--bg-accent');
  else if (look.background === 'dark') c.push('block--bg-dark');
  else if (look.background === 'photo' && look.photo) c.push('block--bg-photo', look.veil === 'light' ? 'veil-light' : 'veil-dark');   // item 292
  if (look.width === 'full') c.push('block--full');
  if (look.spacing === 'tight') c.push('block--space-tight');
  else if (look.spacing === 'roomy') c.push('block--space-roomy');
  if (look.align === 'center') c.push('block--align-center');
  if (look.hideOn === 'mobile') c.push('block--hide-mobile');
  else if (look.hideOn === 'desktop') c.push('block--hide-desktop');
  if (look.edge) c.push('block--edge', `block--edge-${look.edge}`);   // item 225
  return c.join(' ');
}
// Item 259: what the builder's placeholder says for each kind of empty section: its plain
// name, then what fills it. Only the canvas ever shows these (lib/serializer.ts keepEmpty).
const EMPTY_WORDS: Record<string, [string, string]> = {
  gallery: ['Photo gallery', 'Add photos to this gallery from its panel.'],
  video: ['Video', 'Paste a link to your video in this section’s panel.'],
  map: ['Map and directions', 'Add an address, or a picture of your map, in this section’s panel.'],
  team: ['Team', 'Add the people on your team in this section’s panel.'],
  reviews_wall: ['Reviews wall', 'Your approved reviews show here. Approve some under Reviews and they appear.'],
  image: ['Image', 'Choose a photo for this section from its panel.'],
  before_after: ['Before and after', 'Add a before photo and an after photo in this section’s panel.'],
  partners: ['Partners', 'Add the logos in this section’s panel.'],
  tool: ['Outside tool', 'Paste your Calendly, OpenTable or Google Maps link in this section’s panel, or choose a tool your studio added.'],
  carousel: ['Carousel', 'Add slides to this carousel from its panel.'],
};
// ── Item 276: a section's colour theme (tint, accent, dark) or its own background colour
// painted a box in the middle of the page when the section's root also carried `wrap`, the
// width limit: the colour and the limit were on one element, with the page colour either
// side. The colour now goes on the full-width band and the limit on an inner box, the way the
// `alt` sections are built. A section with no colour of its own is untouched. ──
const BAND_CLASS_RE = /(?:^| )(?:block--bg-(?:tint|accent|dark|photo)|ov-bg)(?: |$)/;
function fullBand(html: string): string {
  const m = /^<(section|nav|div)((?:\s+[a-z-]+="[^"]*")*?)\s+class="([^"]*)"([^>]*)>/.exec(html);
  if (!m) return html;
  const classes = m[3];
  if (!/(?:^| )wrap(?: |$)/.test(classes) || !BAND_CLASS_RE.test(classes)) return html;
  const tag = m[1], close = `</${tag}>`;
  if (!html.endsWith(close)) return html;
  const kept = classes.split(' ').filter((c) => c && c !== 'wrap').join(' ');
  const open = `<${tag}${m[2]} class="${kept}"${m[4]}>`;
  return `${open}<div class="wrap">${html.slice(m[0].length, html.length - close.length)}</div>${close}`;
}
/** Inject the look classes into a section's `class="block …"` (first occurrence).
 *  No-op when no non-default look is set — the default render is untouched. */
function applyLook(html: string, look?: BlockLook): string {
  const cls = lookClasses(look);
  if (!cls || !html) return html;
  // builder item 747 (review Dec 13, 25 #20g): the space divider's root is class="block-divider …",
  // with no section box, so its look (hide on phones above all) was saved and never drawn
  if (!html.includes('class="block ') && /^<div[^>]*class="block-divider /.test(html)) return html.replace('class="block-divider ', () => `class="block-divider ${cls} `);
  return html.replace('class="block ', () => `class="block ${cls} `);
}
/** Item 292: the photo behind a section, as the section's first child (after fullBand, so it
 *  spans the band, not the inner box). The veil is drawn by the stylesheet (BLOCK_CSS). */
function withPhoto(html: string, look: BlockLook | undefined, esc: (s: string) => string, attr: (s: string) => string): string {
  if (!look || look.background !== 'photo' || !look.photo || !html) return html;
  const open = /^<(section|nav|div)\b[^>]*>/.exec(html);
  if (!open) return html;
  const pic = `<div class="bg-photo" aria-hidden="true">${blockImg(look.photo, esc, attr, '100vw', { decorative: true })}</div>`;
  return html.slice(0, open[0].length) + pic + html.slice(open[0].length);
}

// ── G27 · per-element style overrides → the HYBRID render (design doc §4). The
// enumerated keys (font/size/align — plus WHICH colors are present) become
// static, pre-enumerated classes, exactly the lookClasses mechanism. The
// unbounded values (owner-picked hex) ride as SCOPED CUSTOM PROPERTIES in the
// section tag's style attribute — the focal-point precedent for owner data in a
// style attr (blockImg above) — printed in a FIXED key order by a
// validated-shape-only printer, so output is deterministic and nothing that
// isn't lowercase 6-hex can ever reach the attribute. ALL matching rules live
// statically in BLOCK_CSS (one-time CSS churn, like G4); after that, content
// changes never touch CSS — per-block styling lives entirely in the HTML like
// every other block field. A block with no `style` emits no class and no style
// attribute: byte-identical, golden-provable. ──
const OV_HEX = /^#[0-9a-f]{6}$/;
function styleClasses(st: BlockStyle): string {
  const c: string[] = [];
  if (st.text_color) c.push('ov-ink');
  if (st.bg_color) c.push('ov-bg');
  if (st.accent) c.push('ov-accent');
  if (st.font === 'display') c.push('ov-font-display');
  else if (st.font === 'body') c.push('ov-font-body');
  if (st.size === 's' || st.size === 'l' || st.size === 'xl') c.push(`ov-size-${st.size}`);
  if (st.align === 'left' || st.align === 'center' || st.align === 'right') c.push(`ov-align-${st.align}`);
  return c.join(' ');
}
/** The scoped custom properties, fixed order (ink, bg, accent, accent-dark, ring).
 *  Values print ONLY when they re-verify as normalized 6-hex — belt-and-braces
 *  beneath parseStyle, so the style attribute is hex-only by construction (no
 *  escaping question can even arise). --ov-accent-dark is DERIVED here with the
 *  deterministic darken() — the same 0.16 step deriveBrandTokens uses for the
 *  site-wide accent_dark — never stored and never accepted from input. */
function styleVars(st: BlockStyle, onAccent = false): string {
  const p: string[] = [];
  if (st.text_color && OV_HEX.test(st.text_color)) p.push(`--ov-ink:${st.text_color}`);
  if (st.bg_color && OV_HEX.test(st.bg_color)) p.push(`--ov-bg:${st.bg_color}`);
  if (st.accent && OV_HEX.test(st.accent)) p.push(`--ov-accent:${st.accent}`, `--ov-accent-dark:${darken(st.accent, 0.16)}`);
  // builder item 981: a ground of the section's own colour names what the keyboard's ring is drawn in on it
  const own = st.bg_color ? ringOn(st.bg_color, st.text_color) : onAccent && st.accent ? ringOn(darken(st.accent, 0.16), '#ffffff') : '';
  if (OV_HEX.test(own)) p.push(`--dds-ring:${own}`);
  return p.join(';');
}
/** The ring's colour on a ground: its words' where that shows, 3 to 1 or better, else whichever of
 *  white and near-black shows more. Pure. */
export function ringOn(ground: string, words?: string): string {
  if (words && contrastRatio(words, ground) >= 3) return words;
  return contrastRatio('#ffffff', ground) >= contrastRatio('#1a1622', ground) ? '#ffffff' : '#1a1622';
}
/** Inject the ov-* classes + scoped custom properties into a rendered block's
 *  root tag (first occurrence — the outer section; a nested cell block was
 *  already styled by its own recursive render). No-op with no style set, so the
 *  default render is untouched. `contrast_ack` deliberately renders nothing. */
function applyStyle(html: string, style?: BlockStyle): string {
  if (!style || !html) return html;
  let out = html;
  const cls = styleClasses(style);
  if (cls) out = out.replace('class="block ', () => `class="block ${cls} `);
  const vars = styleVars(style, html.slice(0, html.indexOf('>')).includes(' block--bg-accent'));
  if (vars) out = out.replace(/<(section|nav|div) class="block /, (_m, tag) => `<${tag} style="${vars}" class="block `);
  return out;
}

// ── G25 · the freeform canvas coordinate printer — the validated printer posture
// (styleVars above): re-verify the shape at print time, belt-and-braces beneath
// validation, so NOTHING but a clamped, 0.5-quantized number can reach the style
// attribute (no escaping question can even arise). Fixed formatting — an integer
// prints "12", a half prints "12.5" (0.5 steps are exact in binary floating
// point, so toFixed(1) is deterministic) — same input always prints the same bytes. ──
const ffPct = (n: number): string => {
  const v = Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 2) / 2)) : 0;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

// Phase BK: the booking widget's first-party enhancer lives in lib/site_send.ts (bookingScript),
// beside the forms' sender, since item 131: a browser test drives both there.

/** Render validated blocks to deterministic HTML sections + optional JSON-LD.
 *  One section each, stable `block_<type>` key (for section order/visibility;
 *  MULTI blocks add their id: `block_<type>_<id>`), reusing the template's existing
 *  classes (.block/.wrap/.cards/.card/.svc-grid). Every rendered <section> gets a
 *  stable, deterministic anchor id (slug of its heading, de-duped) so a Table of
 *  contents block + in-page links resolve. Each block meets the site_components
 *  a11y contract (lists, headings, text-first). */
export function renderSiteBlocks(blocks: SiteBlock[] | undefined, ctx: BlockRenderCtx): RenderedBlock[] {
  const { esc, attr } = ctx;
  // Item 225: a section's buttons and links may also go to the site's own pages and to a named
  // part of a page (lib/section_links.ts); everything else is still ctx.safeHref's call.
  const safeHref = (u: string): string | null => ctx.safeHref(u) ?? siteLink(u);
  // First pass: build each block's HTML/LD (the `toc` block is deferred — it needs
  // every OTHER section's heading + anchor, known only after this pass).
  // G13: `bi` is the block's index in the INPUT list — the final pass stamps
  // data-dds-sid from sids[bi], so windowed-out/empty siblings still count.
  // NOTE the input list here is the RESOLVED list (post linked-resolve + media/
  // reviews drops); the /settings sidecar's sids are computed over the STORED
  // list, so on a page where a resolve step changed the list the per-type #N
  // counters DIVERGE. Canvas index joins therefore come from data-dds-src (the
  // stored-list index, stamped below) — sids are display identity, not an index.
  const built: Array<{ b: SiteBlock; bi: number; html: string; ld?: object }> = [];
  // G13 field stamp: a dot-path into the STORED block (`title`, `items.0.text`,
  // `tiers.1.name`, …) on the text-bearing element the in-place editor will make
  // editable; `md` marks the container of a renderMarkdown-fed field, so the
  // client never keeps its own list of which fields are markdown. Suppressed for
  // a nested cell render (ctx.noDds). Attributes only — never new elements.
  const dds = (path: string, md?: boolean): string =>
    ctx.noDds ? '' : ` data-dds-field="${attr(path)}"${md ? ' data-dds-md="1"' : ''}`;
  const h2 = (t: string | undefined, fallback: string, f?: string) => `<h2${f ? dds(f) : ''}>${esc(t || fallback)}</h2>`;
  // Per-page counters: each tabs block gets a unique radio-group name, each ZOOM gallery its own
  // lightbox ids (lb-0, lb-1, …; wave-2 G18), each "Join our list" box its own field ids (item 146).
  // Builder item 747 (review Dec 13, 25 #20e): a section inside a column re-enters this function, and
  // restarted the counters, so a nested tabs set or zoom gallery shared its names with one on the
  // page; the nested call now carries the page's counters (ctx.seq).
  const seq = ctx.seq || { tabs: 0, zoom: 0, signup: 0 };
  // Item 146: the box posts to the site's form address with form_kind=signup, so the page's
  // sender (lib/site_send.ts) sends it in the page with its time ticket, and a plain post
  // works with scripts off. Without the address (the builder's canvas) it has no action.
  const signupHtml = (b: SiteBlockNewsletter, n: number): string =>
    `<section class="block wrap block-newsletter">${h2(b.title, 'Get updates from us', 'title')}${b.text ? `<p class="nl-text"${dds('text')}>${esc(b.text)}</p>` : ''}` +
    `${signupForm(`nl-${n}`, ctx.formEndpoint, b.button || 'Sign up', dds('button'))}</section>`;
  // Item 290: a video, in a Video section or a Blocks section. Nothing of YouTube or Vimeo loads with the page:
  // it's the site's own picture (or a line, with none) and a link to the video, and on a published page a press
  // plays it right there (PRESS_JS, lib/outside_tools.ts, which reads the player's address off the link). With
  // scripts off, or a video held anywhere else, the link opens it on its own site. The caption shows once, under it.
  const videoHtml = (v: { url: string; title?: string; caption?: string; poster?: VideoCover | null }, sizes: string, capAt: string): string => {
    const play = playableVideo(v.url), href = v.url ? safeHref(play?.page || v.url) : null;
    if (!href) return '';
    const what = v.caption || v.title || '';
    const inner = v.poster
      ? `<span class="v-poster">${blockImg(v.poster, esc, attr, sizes)}<span class="v-play" aria-hidden="true">${PLAY_MARK(30)}</span></span>`
      : `<span class="v-textlink">${PLAY_MARK(18)}Watch the video</span>`;
    // its name for a screen reader starts with the words on it, when it has any
    const name = !what ? (v.poster ? 'Watch the video' : '') : `Watch${v.poster ? '' : ' the video'}: ${what}`;
    return `<a class="v-link${play && v.poster?.video ? ' vid-pic' : ''}${play?.tall ? ' vid-tall' : ''}" href="${attr(href)}" rel="noopener"${name ? ` aria-label="${attr(name)}"` : ''}${play ? ` data-open="${attr(play.player)}" data-from="${play.name}"` : ''}>${inner}</a>`
      + (v.caption ? `<p class="v-cap"${dds(capAt)}>${esc(v.caption)}</p>` : '');
  };
  // Item 57: one block of a Blocks section. Its root carries its place in the section
  // (data-dds-item, the editor's handle for the block toolbar and Layers) and the same field
  // stamps as the section it's a small version of, so typing on the page works the same way.
  // An empty block (no words yet, a photo that can't be found) draws nothing.
  const stackItemHtml = (it: SiteBlockStackItem, i: number, col?: 'narrow' | 'wide'): string => {
    const at = ctx.noDds ? '' : ` data-dds-item="${i}"`;
    // A block may also link to a page of the site itself ("/menu/", "/contact/#hours"):
    // a path on the same site, never "//" (another site). Other sections keep safeHref alone.
    const go = (u: string): string | null => (/^\/(?!\/)[A-Za-z0-9\-._~/#?=&%+]*$/.test(u) ? u : safeHref(u));
    const cls = (own: string) => `stk-b ${own}${it.align ? ` stk-a${it.align[0]}` : ''}${it.hide_on_phone ? ' stk-hide-m' : ''}`;
    const f = `items.${i}.`;
    const wide = col === 'wide' ? '1100px' : col === 'narrow' ? '620px' : '820px';
    switch (it.kind) {
      case 'heading': {
        if (!it.text) return '';
        const tag = it.size === 's' ? 'h4' : it.size === 'm' ? 'h3' : 'h2';
        return `<${tag} class="${cls('stk-h')}"${at}${dds(f + 'text')}>${esc(it.text)}</${tag}>`;
      }
      case 'text': {
        const prose = it.body ? renderMarkdown(it.body) : '';
        return prose ? `<div class="${cls(`prose stk-text${it.size === 'l' ? ' stk-lg' : ''}`)}"${at}${dds(f + 'body', true)}>${prose}</div>` : '';
      }
      case 'image': {
        const pic = it.image ? blockImg(it.image, esc, attr, `(max-width:620px) 100vw, ${it.width === 's' ? '320px' : it.width === 'm' ? '520px' : wide}`, it.decorative ? { decorative: true } : undefined) : '';
        if (!pic) return '';
        const href = it.link ? go(it.link) : null;
        const cap = it.caption ? `<figcaption${dds(f + 'caption')}>${esc(it.caption)}</figcaption>` : '';
        return `<figure class="${cls(`stk-img${it.width ? ` stk-w${it.width}` : ''}`)}"${at}>${href ? `<a class="img-link" href="${attr(href)}" rel="noopener">${pic}</a>` : pic}${cap}</figure>`;
      }
      case 'button': {
        const btns = it.buttons.map((bt, k) => {
          const href = bt.label ? go(bt.url) : null;
          return href ? `<a class="btn${bt.style === 'outline' ? ' btn-outline' : ''}" href="${attr(href)}" rel="noopener"${dds(`${f}buttons.${k}.label`)}>${esc(bt.label)}</a>` : '';
        }).filter(Boolean);
        return btns.length ? `<p class="${cls('stk-btns')}"${at}>${btns.join('')}</p>` : '';
      }
      case 'video': {   // as the Video section draws it
        const video = videoHtml(it, `(max-width:620px) 100vw, ${wide}`, f + 'caption');
        return video ? `<div class="${cls('stk-video')}"${at}>${video}</div>` : '';
      }
      case 'form':
        return it.form ? `<div class="${cls('stk-form')}"${at}>${renderForm(withServiceChoices(it.form, ctx.services || []), { esc, attr, safeHref, formEndpoint: ctx.formEndpoint })}</div>` : '';
      case 'spacer':
        return `<div class="${cls(`stk-space stk-space-${it.size || 'm'}`)}"${at} aria-hidden="true"></div>`;
      case 'divider':
        return `<hr class="${cls(`stk-hr${it.width === 's' ? ' stk-short' : ''}`)}"${at}>`;
      case 'map': {   // as the Map section draws it: the owner's picture, the address, a directions link out
        const dirHref = it.directions_url ? safeHref(it.directions_url)
          : (it.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(it.address)}` : null);
        const img = it.image ? `<div class="map-img">${blockImg(it.image, esc, attr, `(max-width:620px) 100vw, ${wide}`)}</div>` : '';
        const addr = it.address ? `<p class="map-addr"${dds(f + 'address')}>${esc(it.address)}</p>` : '';
        const dir = dirHref ? `<p class="map-dir"><a href="${attr(dirHref)}" rel="noopener" target="_blank">Get directions →</a></p>` : '';
        return img || addr ? `<div class="${cls('stk-map')}"${at}>${img}${addr}${dir}</div>` : '';
      }
    }
    return '';
  };

  const list = blocks || [];
  for (let bi = 0; bi < list.length; bi++) {
    const b = list[bi];
    // Phase EXP: auto-expiring content — a section outside its window at the publish
    // clock is omitted entirely (no HTML, no schema, no anchor, absent from the TOC).
    // No window (the default) → always visible → byte-identical to before.
    if (ctx.now && !isVisibleNow(b as { show_from?: string; show_until?: string }, ctx.now, ctx.tz)) continue;
    let html = '', ld: object | undefined;
    // builder item 722 (review Dec 13, 25 #11): a script that rides after a section (the booking widget's) goes on
    // after the band step; inside `html` it hid the section's closing tag, and a coloured booking section was
    // painted as a box mid-page
    let after = '';
    switch (b.type) {
      case 'features':
        if (b.variant === 'numbered') {
          // Item 329, design F-A: columns numbered 01, 02, 03 under thick rules, each item's title and
          // words under its number. The number rides in the item's heading, so it wears the site's
          // heading face; a screen reader hears the list's own numbering instead.
          html = `<section class="block wrap block-features v-numbered">${h2(b.title, 'Why choose us', 'title')}<ol class="fn-list">${b.items.map((it, i) =>
            `<li class="fn-item"><h3 class="fn-t"><span class="fn-num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><span${dds(`items.${i}.title`)}>${esc(it.title)}</span></h3>${it.text ? `<p class="fn-d"${dds(`items.${i}.text`)}>${esc(it.text)}</p>` : ''}</li>`).join('')}</ol></section>`;
          break;
        }
        if (b.variant === 'tiles') {
          // Item 329, design F-B: each item a tile with its line icon (item 304) in a ring, on a dark
          // band. The band is the design's own colour theme: a theme or colour the owner picks wins.
          const band = !(b as { look?: BlockLook }).look?.background && !(b as { style?: BlockStyle }).style?.bg_color ? ' block--bg-dark' : '';
          html = `<section class="block wrap block-features v-tiles${band}">${h2(b.title, 'Why choose us', 'title')}<ul class="ft-grid">${b.items.map((it, i) => {
            const line = !!it.icon && it.icon.startsWith('icon:') && !!LINE_ICONS[it.icon.slice(5)];
            const ic = it.icon ? `<span class="ft-ic" aria-hidden="true">${line ? lineIcon(it.icon.slice(5)) : esc(it.icon)}</span>` : '';
            return `<li class="ft-tile">${ic}<h3 class="ft-t"${dds(`items.${i}.title`)}>${esc(it.title)}</h3>${it.text ? `<p class="ft-d"${dds(`items.${i}.text`)}>${esc(it.text)}</p>` : ''}</li>`;
          }).join('')}</ul></section>`;
          break;
        }
        html = `<section class="block wrap block-features">${h2(b.title, 'Why choose us', 'title')}<div class="svc-grid">${b.items.map((it, i) =>
          `<div class="svc">${it.icon ? (LINE_ICONS[it.icon.replace(/^icon:/, '')] && it.icon.startsWith('icon:') ? `<div class="svc-ic svc-ic-line" aria-hidden="true">${lineIcon(it.icon.slice(5))}</div>` : `<div class="svc-ic" aria-hidden="true">${esc(it.icon)}</div>`) : ''}<div class="nm"${dds(`items.${i}.title`)}>${esc(it.title)}</div>${it.text ? `<div class="ds"${dds(`items.${i}.text`)}>${esc(it.text)}</div>` : ''}</div>`).join('')}</div></section>`;
        break;
      case 'stats': {
        const fig = Math.max(...b.items.map((it) => figureEms(it.value)));   // the whole set takes the size of its widest; a word no card could hold keeps the old rule
        html = `<section class="block alt block-stats"><div class="wrap">${h2(b.title, 'By the numbers', 'title')}<div class="cards stats${fig <= 8 ? ' stats-fit' : ''}"${fig <= 8 ? ` style="--fig:${fig.toFixed(1)}"` : ''}>${b.items.map((it, i) =>
          `<div class="card stat"><div class="stat-v"${dds(`items.${i}.value`)}>${esc(it.value)}</div><div class="stat-l"${dds(`items.${i}.label`)}>${esc(it.label)}</div></div>`).join('')}</div></div></section>`;
        break;
      }
      case 'team':
        html = `<section class="block wrap block-team">${h2(b.title, 'Meet the team', 'title')}<div class="cards">${b.members.map((m, i) =>
          `<div class="card team-card">${m.media ? `<div class="team-photo">${blockImg(m.media, esc, attr, '(max-width:640px) 100vw, 220px')}</div>` : ''}<div class="nm"${dds(`members.${i}.name`)}>${esc(m.name)}</div>${m.role ? `<div class="pr"${dds(`members.${i}.role`)}>${esc(m.role)}</div>` : ''}${m.bio ? `<p class="ds"${dds(`members.${i}.bio`)}>${esc(m.bio)}</p>` : ''}</div>`).join('')}</div></section>`;
        if (!hasSampleWords(b.members)) ld = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: b.members.map((m, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'Person', name: m.name, jobTitle: m.role || undefined } })) };   // item 275
        break;
      case 'process':
        html = `<section class="block alt block-process"><div class="wrap">${h2(b.title, 'How it works', 'title')}<ol class="process">${b.steps.map((st, i) =>
          `<li><span class="step-t"${dds(`steps.${i}.step`)}>${esc(st.step)}</span>${st.detail ? `<span class="step-d"${dds(`steps.${i}.detail`)}>${esc(st.detail)}</span>` : ''}</li>`).join('')}</ol></div></section>`;
        // builder item 773 (review Dec 13, 02 #11): Google stopped showing HowTo in 2023; the steps are no longer sent
        break;
      case 'pricing':
        if (b.variant === 'list') {
          // Wave-1 G4 variant: atelier-style price rows — name, a quiet dotted
          // rule, price; features as a muted line beneath. Same data, same schema.
          html = `<section class="block wrap block-pricing v-list">${h2(b.title, 'Pricing', 'title')}<div class="price-list">${b.tiers.map((tr, i) =>
            `<div class="pl-row"><div class="pl-head"><span class="pl-name"${dds(`tiers.${i}.name`)}>${esc(tr.name)}</span><span class="pl-rule" aria-hidden="true"></span>${tr.price_text ? `<span class="pl-price"${dds(`tiers.${i}.price_text`)}>${esc(tr.price_text)}</span>` : ''}</div>${tr.features.length ? `<p class="pl-feats">${tr.features.map((f) => esc(f)).join(' · ')}</p>` : ''}</div>`).join('')}</div></section>`;
        } else if (b.variant === 'menu') {
          // Item 329, design PR-A: a printed price list, a dotted line between each name and its price,
          // in two columns past four rows. Each column is its own list, so a phone reads them in order.
          const half = b.tiers.length > 4 ? Math.ceil(b.tiers.length / 2) : b.tiers.length;
          const row = (tr: SiteBlockPricing['tiers'][number], i: number) => `<li class="pm-row"><span class="pm-line"><span class="pm-name"${dds(`tiers.${i}.name`)}>${esc(tr.name)}</span><span class="pm-dots" aria-hidden="true"></span>${tr.price_text ? `<span class="pm-price"${dds(`tiers.${i}.price_text`)}>${esc(tr.price_text)}</span>` : ''}</span>${tr.features.length ? `<span class="pm-note">${tr.features.map((f, k) => `<span${dds(`tiers.${i}.features.${k}`)}>${esc(f)}</span>`).join(' · ')}</span>` : ''}</li>`;
          const cols = [b.tiers.slice(0, half), b.tiers.slice(half)].filter((c) => c.length);
          html = `<section class="block wrap block-pricing v-menu">${h2(b.title, 'Pricing', 'title')}<div class="pm-cols${cols.length > 1 ? ' pm-two' : ''}">${cols.map((c, ci) => `<ul class="pm-col">${c.map((tr, k) => row(tr, ci * half + k)).join('')}</ul>`).join('')}</div></section>`;
        } else if (b.variant === 'plans') {
          // Item 329, design PR-B: plan cards, one raised in the accent colour with a "Most popular"
          // badge (words, so the colour is never the only sign): the plan the owner marked, counted
          // from 1 (0 marks none), else the middle one of three.
          const raised = typeof b.featured === 'number' ? b.featured - 1 : (b.tiers.length === 3 ? 1 : -1);
          html = `<section class="block wrap block-pricing v-plans">${h2(b.title, 'Pricing', 'title')}<ul class="pp-grid">${b.tiers.map((tr, i) =>
            `<li class="pp-card${i === raised ? ' pp-on' : ''}">${i === raised ? '<p class="pp-badge">Most popular</p>' : ''}<h3 class="pp-name"${dds(`tiers.${i}.name`)}>${esc(tr.name)}</h3>${tr.price_text ? `<p class="pp-price"${dds(`tiers.${i}.price_text`)}>${planPrice(tr.price_text, esc)}</p>` : ''}${tr.features.length ? `<ul class="pp-feats">${tr.features.map((f, k) => `<li${dds(`tiers.${i}.features.${k}`)}>${esc(f)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul></section>`;
        } else {
          html = `<section class="block wrap block-pricing">${h2(b.title, 'Pricing', 'title')}<div class="cards">${b.tiers.map((tr, i) =>
            `<div class="card price-tier"><div class="nm"${dds(`tiers.${i}.name`)}>${esc(tr.name)}</div>${tr.price_text ? `<div class="pr"${dds(`tiers.${i}.price_text`)}>${esc(tr.price_text)}</div>` : ''}${tr.features.length ? `<ul class="tier-feats">${tr.features.map((f, k) => `<li${dds(`tiers.${i}.features.${k}`)}>${esc(f)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div></section>`;
        }
        if (!hasSampleWords(b.tiers)) ld = { '@context': 'https://schema.org', '@type': 'ItemList', name: b.title || 'Pricing', itemListElement: b.tiers.map((tr, i) => {   // item 275
          const price = plainPrice(tr.price_text);
          return { '@type': 'ListItem', position: i + 1, item: { '@type': 'Offer', name: tr.name, ...(price || {}), ...(tr.features.length ? { description: tr.features.join('; ') } : {}) } };
        }) };
        break;
      case 'certifications':
        html = `<section class="block alt block-certs"><div class="wrap">${h2(b.title, 'Credentials & certifications', 'title')}<ul class="certs">${b.items.map((it, i) =>
          `<li><strong${dds(`items.${i}.name`)}>${esc(it.name)}</strong>${it.issuer ? ` — ${esc(it.issuer)}` : ''}</li>`).join('')}</ul></div></section>`;
        break;
      case 'service_areas':
        html = `<section class="block wrap block-areas">${h2(b.title, 'Areas we serve', 'title')}<ul class="areas">${b.areas.map((a, i) => `<li${dds(`areas.${i}`)}>${esc(a)}</li>`).join('')}</ul></section>`;
        break;
      case 'cta': {
        const href = b.url ? safeHref(b.url) : null;
        // Wave-1 G4 variant 'card': the same content in a boxed, centered card —
        // the .v-card class switches the layout (rules in BLOCK_CSS); the default
        // ('banner') emits no class, so existing markup stays byte-identical.
        const vc = b.variant === 'card' ? ' v-card' : '';
        html = `<section class="block alt block-cta${vc}"><div class="wrap cta-inner"><p class="cta-text"${dds('text')}>${esc(b.text)}</p>${href ? `<a class="btn" href="${attr(href)}" rel="noopener"${dds('button')}>${esc(b.button || 'Get started')}</a>` : ''}</div></section>`;
        break;
      }
      case 'gallery': {
        // Wave-1 G4 variants: 'masonry' (CSS columns, natural heights) and
        // 'filmstrip' (one horizontal, swipeable row). Same figures either way —
        // only the section's .v-<variant> class changes (rules in BLOCK_CSS);
        // the default ('grid') emits no class → byte-identical markup.
        const vg = b.variant === 'masonry' ? ' v-masonry' : b.variant === 'filmstrip' ? ' v-filmstrip' : '';
        const keys = b.variant === 'filmstrip' ? stripKeys(b.title || 'Gallery', attr) : '';
        // Wave-2 G18 (DM-11): per-image captions + the opt-in ZERO-JS tap-to-zoom
        // lightbox. `zoom` is a FIELD, not a variant, so it composes with every
        // layout (grid/masonry/filmstrip). Absent (every existing site) → the
        // original markup, byte-identical. The lightbox is the CSS :target
        // technique: each thumb is an anchor to a hidden full-screen <figure
        // id="lb-<n>-<i>"> showing the full-resolution rendition (blockImg with
        // sizes 100vw → browsers pick w1600; focal rides along); close links (the
        // big ✕ pill AND the backdrop itself) target the gallery container
        // (#lb-<n>) so the page returns to the grid; prev/next anchors wrap
        // around. All anchors are focusable with visible focus styles; the close
        // pill is the FIRST focusable inside the overlay (one Tab reaches it).
        // HONEST LIMIT: without JavaScript there is no Escape-key close and no
        // focus trap — the close affordance is large (48px pill, top corner) and
        // the whole backdrop closes; documented in BLOCK_CSS too.
        // Item 298: a caption shows only when the owner wrote one; the photo's description is for
        // screen readers (the alt text) and names the photo in the zoom link, not under it.
        const caps = (b as { captions?: string[] }).captions || [];
        const capOf = (_m: MediaRef, i: number) => caps[i] || '';
        const nameOf = (m: MediaRef, i: number) => caps[i] || m.alt || '';
        if ((b as { zoom?: true }).zoom) {
          const gid = `lb-${seq.zoom++}`;
          const n = b.images.length;
          const thumbs = b.images.map((m, i) => {
            const cap = capOf(m, i), nm = nameOf(m, i);
            return `<figure class="ga"><a class="ga-zoom" href="#${gid}-${i + 1}" aria-label="${attr(nm ? `View larger: ${nm}` : `View image ${i + 1} larger`)}">${blockImg(m, esc, attr, '(max-width:640px) 50vw, 320px')}</a>${cap ? `<figcaption${dds(`captions.${i}`)}>${esc(cap)}</figcaption>` : ''}</figure>`;
          }).join('');
          const overlays = b.images.map((m, i) => {
            const cap = capOf(m, i), nm = nameOf(m, i);
            const prev = i === 0 ? n : i, next = i === n - 1 ? 1 : i + 2;   // wrap around
            return `<figure class="lb" id="${gid}-${i + 1}" role="dialog" aria-modal="true" aria-label="${attr(`Image ${i + 1} of ${n}${nm ? `: ${nm}` : ''}`)}">` +
              `<a class="lb-bg" href="#${gid}" aria-hidden="true" tabindex="-1"></a>` +
              `<a class="lb-close" href="#${gid}" aria-label="Close and return to the gallery">✕<span class="lb-close-t">Close</span></a>` +
              `<span class="lb-frame">${blockImg(m, esc, attr, '100vw')}</span>` +
              (cap ? `<figcaption class="lb-cap">${esc(cap)}</figcaption>` : '') +
              (n > 1 ? `<span class="lb-count">${i + 1} / ${n}</span><a class="lb-prev" href="#${gid}-${prev}" aria-label="Previous image">‹</a><a class="lb-next" href="#${gid}-${next}" aria-label="Next image">›</a>` : '') +
              `</figure>`;
          }).join('');
          html = `<section class="block wrap block-gallery${vg} v-zoom">${h2(b.title, 'Gallery', 'title')}<div class="gallery" id="${gid}"${keys}>${thumbs}</div>${overlays}</section>`;
        } else {
          html = `<section class="block wrap block-gallery${vg}">${h2(b.title, 'Gallery', 'title')}<div class="gallery"${keys}>${b.images.map((m, i) =>
            `<figure class="ga">${blockImg(m, esc, attr, '(max-width:640px) 50vw, 320px')}${capOf(m, i) ? `<figcaption${dds(`captions.${i}`)}>${esc(capOf(m, i))}</figcaption>` : ''}</figure>`).join('')}</div></section>`;
        }
        // item 554: a Follow button under the photos, to the business's own profile, when the gallery has one
        const follow = (b as { follow?: string }).follow ? safeHref(String((b as { follow?: string }).follow)) : null;
        if (follow && html) html = html.replace(/<\/section>$/, () => `<p class="gal-follow"><a class="btn" href="${attr(follow)}" rel="noopener">${esc(followWords(follow))}</a></p></section>`);   // a function: a "$&" in the address stays (review Dec 13)
        break;
      }
      case 'before_after':   // review Dec 13, 25 #10: h2() escapes, so its fallback is plain words ("Before &amp;amp; after" once)
        html = `<section class="block alt block-ba"><div class="wrap">${h2(b.title, 'Before & after', 'title')}${b.items.map((it, i) =>
          `<div class="ba-pair">${['Before', 'After'].map((lab, k) => { const m = k ? it.after : it.before; return `<figure class="ba-fig"><span class="ba-lab">${lab}</span>${blockImg(m, esc, attr, '(max-width:640px) 100vw, 340px')}</figure>`; }).join('')}${it.caption ? `<p class="ba-cap"${dds(`items.${i}.caption`)}>${esc(it.caption)}</p>` : ''}</div>`).join('')}</div></section>`;
        break;
      case 'video': {
        const video = videoHtml(b, '(max-width:900px) 100vw, 820px', 'caption');
        if (video) html = `<section class="block wrap block-video">${h2(b.title, 'Video', 'title')}${video}</section>`;
        break;
      }
      case 'newsletter': {   // item 146: the "Join our list" box, else the calm ESP link-out
        if (b.collect) { html = signupHtml(b, ++seq.signup); break; }
        const href = safeHref(b.url || '');
        html = href ? `<section class="block wrap block-newsletter">${h2(b.title, 'Get updates from us', 'title')}${b.text ? `<p class="nl-text"${dds('text')}>${esc(b.text)}</p>` : ''}<p class="nl-cta"><a class="btn" href="${attr(href)}" rel="noopener"${dds('button')}>${esc(b.button || 'Sign up')}</a></p></section>` : '';
        break;
      }
      case 'social': {   // icon strip, link-out only — no live feeds, no external assets
        const links = b.links.map((l) => {
          const href = safeHref(l.url); if (!href) return '';
          const label = SOCIAL_LABELS[l.network] || (l.network ? l.network.charAt(0).toUpperCase() + l.network.slice(1) : 'Website');
          return `<li><a href="${attr(href)}" rel="noopener" target="_blank" aria-label="${attr(label)}" title="${attr(label)}">${socialIcon(l.network)}</a></li>`;
        }).filter(Boolean);
        if (links.length) html = `<section class="block wrap block-social">${h2(b.title, 'Find us online', 'title')}<ul class="social">${links.join('')}</ul></section>`;
        break;
      }
      case 'events': {   // clean list; ISO dates show human ("Jul 26") inside <time>
        // Item 299: an event whose day has passed at publish time is left out (the window sweep,
        // lib/content_window.ts, republishes the day after one passes); a section with none left
        // draws nothing. Each event has a place: its own, else the business's address.
        // Item 554: a weekly event stays: "Every Tuesday", with "from Dec 8" until its first night is over
        // (the sweep republishes once, the day after, as for any event), and never comes off by itself.
        const keep = (it: { date: string; repeat?: string }) => it.repeat === 'weekly' || !ctx.now || !eventPassed(it.date, ctx.now, ctx.tz);
        const items = b.items.filter(keep);
        if (!items.length) break;
        const placeOf = (it: { place?: string }) => it.place || ctx.place?.address || '';
        const rows = b.items.flatMap((it, i) => {   // i is the stored index: the in-place editor's path
          if (!keep(it)) return [];
          const nice = humanDate(it.date);
          const weekly = it.repeat === 'weekly' && nice;
          const upcoming = !ctx.now || !eventPassed(it.date, ctx.now, ctx.tz);
          const when = weekly
            ? `Every ${weekdayOf(it.date)}${upcoming ? `<span class="ev-time">from <time datetime="${attr(it.date)}">${esc(nice)}</time></span>` : ''}`
            : nice ? `<time datetime="${attr(it.date)}">${esc(nice)}</time>` : esc(it.date);
          const href = it.url ? safeHref(it.url) : null;
          const name = href ? `<a href="${attr(href)}" rel="noopener">${esc(it.name)}</a>` : esc(it.name);
          // G13: date is NOT stamped — the shown text ("Jul 26") isn't the stored
          // ISO string, so an in-place read-back would corrupt it. Exact-text fields only.
          const place = it.place ? `<span class="ev-place"${dds(`items.${i}.place`)}>${esc(it.place)}</span>` : placeOf(it) ? `<span class="ev-place">${esc(placeOf(it))}</span>` : '';
          return [`<li class="ev"><span class="ev-when${weekly ? ' ev-weekly' : ''}">${when}${it.time ? `<span class="ev-time"${dds(`items.${i}.time`)}>${esc(it.time)}</span>` : ''}</span><span class="ev-body"><span class="ev-name"${dds(`items.${i}.name`)}>${name}</span>${it.detail ? `<span class="ev-detail"${dds(`items.${i}.detail`)}>${esc(it.detail)}</span>` : ''}${place}</span></li>`];
        });
        html = `<section class="block alt block-events"><div class="wrap">${h2(b.title, 'Upcoming events', 'title')}<ul class="events">${rows.join('')}</ul></div></section>`;
        // Honest Event schema: only items with a machine-readable ISO date, and only
        // the fields actually present (startDate gains a time only when it's HH:MM).
        // builder item 773 (review Dec 13, 02 #11): Google needs an event's place; one with none (a business
        // that goes to its customers, an event with no place of its own) is left out of what Google reads
        const ldEvents = items.filter((it) => humanDate(it.date) !== null && !!placeOf(it)).map((it) => {
          const t24 = it.time ? TIME_24_RE.exec(it.time) : null;
          const where = placeOf(it);   // item 299: Google requires a place
          return {
            '@type': 'Event', name: it.name,
            startDate: t24 ? `${it.date}T${t24[1].padStart(2, '0')}:${t24[2]}` : it.date,
            // item 554: a weekly night says so, its weekday and from when
            ...(it.repeat === 'weekly' ? { eventSchedule: { '@type': 'Schedule', repeatFrequency: 'P1W', byDay: `https://schema.org/${weekdayOf(it.date)}`, startDate: it.date, ...(t24 ? { startTime: `${t24[1].padStart(2, '0')}:${t24[2]}` } : {}) } } : {}),
            ...(where ? { location: { '@type': 'Place', name: it.place ? it.place : (ctx.place?.name || where), address: where } } : {}),
            ...(it.detail ? { description: it.detail } : {}),
            ...(it.url && safeHref(it.url) ? { url: it.url } : {}),
          };
        });
        if (ldEvents.length) ld = { '@context': 'https://schema.org', '@type': 'ItemList', name: b.title || 'Upcoming events', itemListElement: ldEvents.map((ev, i) => ({ '@type': 'ListItem', position: i + 1, item: ev })) };
        break;
      }
      case 'map': {   // PRIVACY-SAFE: self-hosted image + address text + a directions
        // LINK-OUT (built from the address when none given) — never a third-party
        // tile/iframe embed, so no trackers ever load on the customer's site.
        // builder item 749 (review Dec 13, 11 #9, 12 K10): with no picture of its own, a section whose address
        // is the business's, or none, shows the map drawn of that address (ctx.placeMap), credited
        const home = ctx.place?.address || '';
        const same = !b.address || !home || mapKey(b.address) === mapKey(home);
        const address = b.address || home;
        const image = b.image || (same && ctx.placeMap ? ctx.placeMap : null);
        const dirHref = b.directions_url ? safeHref(b.directions_url)
          : (address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null);
        const img = image ? `<div class="map-img">${blockImg(image, esc, attr, '(max-width:900px) 100vw, 820px')}</div>` : '';
        const addr = address ? `<p class="map-addr"${b.address ? dds('address') : ''}>${esc(address)}</p>` : '';
        const dir = dirHref ? `<p class="map-dir"><a href="${attr(dirHref)}" rel="noopener" target="_blank">Get directions →</a></p>` : '';
        const credit = image && !b.image ? `<p class="map-credit">${MAP_CREDIT_HTML}</p>` : '';
        if (img || addr) html = `<section class="block wrap block-map">${h2(b.title, 'Find us', 'title')}${img}${addr}${dir}${credit}</section>`;
        break;
      }
      case 'richtext': {   // readable prose, markdown → safe semantic HTML (escape-first)
        const prose = renderMarkdown(b.body);
        if (prose) html = `<section class="block wrap block-richtext">${b.title ? h2(b.title, '', 'title') : ''}<div class="prose"${dds('body', true)}>${prose}</div></section>`;
        break;
      }
      case 'image': {   // a figure; wrapped in a safe link only when the link is safe
        if (b.image) {
          // builder item 587: a portrait photo was drawn two screens tall at full width; a tall one keeps
          // to most of a screen, and the owner can choose a small or medium width
          // builder item 585: the words typed in the section's "Describe the image" win over the file's own, as a stacked item's do
          const tall = !!(b.image.width && b.image.height && b.image.height > b.image.width);
          const figCls = `img-fig${b.size === 's' || b.size === 'm' ? ` img-${b.size}` : ''}${tall ? ' img-tall' : ''}`;
          const fig = `<figure class="${figCls}">${blockImg(notWords(b.alt) ? b.image : { ...b.image, alt: String(b.alt).trim() }, esc, attr, '(max-width:900px) 100vw, 820px', b.decorative ? { decorative: true } : undefined)}${b.caption ? `<figcaption${dds('caption')}>${esc(b.caption)}</figcaption>` : ''}</figure>`;
          const href = b.link ? safeHref(b.link) : null;
          const inner = href ? `<a class="img-link" href="${attr(href)}" rel="noopener">${fig}</a>` : fig;
          html = `<section class="block wrap block-image">${b.title ? h2(b.title, '', 'title') : ''}${inner}</section>`;
        }
        break;
      }
      case 'image_text': {   // image beside prose; flex row STACKS < 620px (see BLOCK_CSS)
        const prose = b.body ? renderMarkdown(b.body) : '';
        if (b.variant === 'overlap' || b.variant === 'frame') {
          // Item 329, designs IW-A and IW-C. 'overlap': the photo runs off the page's edge on its side
          // and a card with the words sits over it; the section spans the page so the photo can reach
          // the edge, and a box inside keeps the words to the page's width. 'frame': the photo on an
          // offset block of the accent colour, the words beside it, led by a big number and its line
          // when both are filled. Either stacks on a phone, the photo first.
          const over = b.variant === 'overlap';
          const side = b.side === 'right' ? ' it-right' : ' it-left';
          const pic = b.image ? `<div class="iw-media"><div class="iw-pic">${blockImg(b.image, esc, attr, over ? '(max-width:760px) 100vw, 60vw' : '(max-width:760px) 100vw, 520px')}</div></div>` : '';
          const href = b.button ? safeHref(b.button.url) : null;
          const go = !href ? '' : over
            ? `<p class="iw-cta"><a class="btn" href="${attr(href)}" rel="noopener"${dds('button.label')}>${esc(b.button!.label)}</a></p>`
            : `<p class="iw-cta"><a class="iw-link" href="${attr(href)}" rel="noopener"><span${dds('button.label')}>${esc(b.button!.label)}</span><span aria-hidden="true">→</span></a></p>`;
          const num = !over && b.number && b.number_label ? `<p class="iw-num"><span class="iw-big"${dds('number')}>${esc(b.number)}</span><span class="iw-lbl"${dds('number_label')}>${esc(b.number_label)}</span></p>` : '';
          const words = num + (b.title ? h2(b.title, '', 'title') : '') + (prose ? `<div class="iw-body"${dds('body', true)}>${prose}</div>` : '') + go;
          const box = words ? `<div class="${over ? 'iw-card' : 'iw-words'}">${words}</div>` : '';
          const row = `<div class="${over ? 'iw-over' : 'iw-frame'}${side}${pic ? '' : ' iw-solo'}">${pic}${box}</div>`;
          if (pic || prose) html = over
            ? `<section class="block block-imgtext v-overlap"><div class="wrap">${row}</div></section>`
            : `<section class="block wrap block-imgtext v-frame">${row}</section>`;
          break;
        }
        const img = b.image ? `<div class="it-media">${blockImg(b.image, esc, attr, '(max-width:620px) 100vw, 460px')}</div>` : '';
        const href = b.button ? safeHref(b.button.url) : null;
        const btn = href ? `<p class="it-cta"><a class="btn" href="${attr(href)}" rel="noopener"${dds('button.label')}>${esc(b.button!.label)}</a></p>` : '';
        // G13: no dedicated prose wrapper exists here (attributes-only contract —
        // no new elements), so the md stamp rides .it-text; the button inside
        // carries its own field stamp, which the field editor excludes.
        const text = `<div class="it-text"${prose ? dds('body', true) : ''}>${prose}${btn}</div>`;
        if (img || prose) html = `<section class="block wrap block-imgtext">${b.title ? h2(b.title, '', 'title') : ''}<div class="it-row it-${b.side === 'right' ? 'right' : 'left'}">${img}${text}</div></section>`;
        break;
      }
      case 'accordion': {   // native <details>/<summary> — keyboard + a11y for free, zero JS
        if (b.variant === 'two-column') {
          // Wave-1 G4 variant: an OPEN Q&A grid (two columns ≥620px, stacks on
          // phones) — every answer visible, real headings, still zero JS.
          const rows = b.items.map((it, i) => `<div class="qa-item"><h3 class="qa-q"${dds(`items.${i}.summary`)}>${esc(it.summary)}</h3>${it.body ? `<div class="prose"${dds(`items.${i}.body`, true)}>${renderMarkdown(it.body)}</div>` : ''}</div>`).join('');
          html = `<section class="block wrap block-accordion v-two-column">${h2(b.title, 'More information', 'title')}<div class="qa-grid">${rows}</div></section>`;
        } else if (b.variant === 'side') {
          // Item 329, design Q-A: the heading and a short line on the left, the questions on the right,
          // each opening with a plus sign; the first stands open, as drawn. Still <details>, no script.
          const rows = b.items.map((it, i) => `<details class="qs-item"${i === 0 ? ' open' : ''}><summary${dds(`items.${i}.summary`)}>${esc(it.summary)}</summary>${it.body ? `<div class="prose"${dds(`items.${i}.body`, true)}>${renderMarkdown(it.body)}</div>` : ''}</details>`).join('');
          html = `<section class="block wrap block-accordion v-side"><div class="qs-grid"><div class="qs-head">${h2(b.title, 'More information', 'title')}${b.intro ? `<p class="qs-intro"${dds('intro')}>${esc(b.intro)}</p>` : ''}</div><div class="qs-list">${rows}</div></div></section>`;
        } else if (b.variant === 'numbered') {
          // Item 329, design Q-B: numbered questions with the answers showing, in two columns, on a
          // tinted band (the design's own colour theme: a theme or colour the owner picks wins). The
          // number rides in the question's heading, so it wears the site's heading face.
          const band = !(b as { look?: BlockLook }).look?.background && !(b as { style?: BlockStyle }).style?.bg_color ? ' block--bg-tint' : '';
          const rows = b.items.map((it, i) => `<li class="qn-item"><h3 class="qn-q"><span class="qn-num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><span${dds(`items.${i}.summary`)}>${esc(it.summary)}</span></h3>${it.body ? `<div class="prose"${dds(`items.${i}.body`, true)}>${renderMarkdown(it.body)}</div>` : ''}</li>`).join('');
          html = `<section class="block wrap block-accordion v-numbered${band}">${h2(b.title, 'More information', 'title')}<ol class="qn-grid">${rows}</ol></section>`;
        } else {
          const rows = b.items.map((it, i) => `<details class="acc-item"><summary${dds(`items.${i}.summary`)}>${esc(it.summary)}</summary>${it.body ? `<div class="prose"${dds(`items.${i}.body`, true)}>${renderMarkdown(it.body)}</div>` : ''}</details>`).join('');
          html = `<section class="block wrap block-accordion">${h2(b.title, 'More information', 'title')}<div class="accordion">${rows}</div></section>`;
        }
        break;
      }
      case 'tabs': {   // tabbed panels — ZERO JS (CSS radio pattern): keyboard-operable,
        // stacks on phones, no external anything. One tabs section per page (nm fixed).
        const nm = 'site-tabs' + (seq.tabs ? '-' + seq.tabs : '');   // first keeps 'site-tabs' (byte-identical); duplicates get their own group
        seq.tabs++;
        const radios = b.tabs.map((_t, i) => `<input type="radio" name="${nm}" id="${nm}-${i}" class="tab-radio"${i === 0 ? ' checked' : ''}>`).join('');
        const strip = b.tabs.map((t, i) => `<label class="tab-label" for="${nm}-${i}"${dds(`tabs.${i}.label`)}>${esc(t.label)}</label>`).join('');
        const panels = b.tabs.map((t, i) => {
          const img = t.image ? `<div class="col-media">${blockImg(t.image, esc, attr, '(max-width:620px) 100vw, 640px')}</div>` : '';
          const prose = t.body ? `<div class="prose"${dds(`tabs.${i}.body`, true)}>${renderMarkdown(t.body)}</div>` : '';
          return `<div class="tab-panel">${img}${prose}</div>`;
        }).join('');
        html = `<section class="block wrap block-tabs">${b.title ? h2(b.title, '', 'title') : ''}<div class="tabs">${radios}<div class="tab-strip">${strip}</div><div class="tab-panels">${panels}</div></div></section>`;
        break;
      }
      case 'carousel': {   // swipeable slideshow — ZERO JS (CSS scroll-snap). Keyboard-
        // scrollable (the track is focusable); each slide snaps; images are lazy + responsive.
        const slides = b.slides.map((sl, i) => {
          const cap = sl.caption ? `<figcaption class="cr-cap"${dds(`slides.${i}.caption`)}>${esc(sl.caption)}</figcaption>` : '';
          // review of PR 699: in a Full width section the slides run nearly to the page's edges, so ask for that
          return `<figure class="cr-slide">${blockImg(sl.image!, esc, attr, fullWidth(b) ? '100vw' : '(max-width:760px) 100vw, 900px')}${cap}</figure>`;
        }).join('');
        html = `<section class="block wrap block-carousel">${b.title ? h2(b.title, '', 'title') : ''}<div class="carousel" tabindex="0" role="group" aria-roledescription="carousel" aria-label="${attr(b.title || 'Image carousel')}"><div class="cr-track">${slides}</div></div><p class="cr-hint">Swipe or scroll →</p></section>`;
        break;
      }
      case 'progress': {   // labeled progress/skill bars — width via inline style (CSP allows it)
        const rows = b.items.map((it, i) => {
          const p = Math.max(0, Math.min(100, Math.round(it.percent)));
          return `<div class="pgb"><div class="pgb-head"><span class="pgb-lbl"${dds(`items.${i}.label`)}>${esc(it.label)}</span><span class="pgb-pct">${p}%</span></div><div class="pgb-track"><div class="pgb-fill" style="width:${p}%" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100" aria-label="${attr(it.label)}"></div></div></div>`;
        }).join('');
        html = `<section class="block wrap block-progress">${b.title ? h2(b.title, '', 'title') : ''}<div class="pgbars">${rows}</div></section>`;
        break;
      }
      case 'buttons': {   // a small centered row of real links; drop any without a safe href
        const btns = b.buttons.map((bt, i) => {
          const href = safeHref(bt.url); if (!href) return '';
          return `<a class="btn${bt.style === 'outline' ? ' btn-outline' : ''}" href="${attr(href)}" rel="noopener"${dds(`buttons.${i}.label`)}>${esc(bt.label)}</a>`;
        }).filter(Boolean);
        if (btns.length) html = `<section class="block wrap block-buttons">${b.title ? h2(b.title, '', 'title') : ''}<div class="btn-row">${btns.join('')}</div></section>`;
        break;
      }
      case 'divider': {   // presentational only — a hairline rule or plain vertical space
        html = b.style === 'space'
          ? `<div class="block-divider div-space div-${b.size}" aria-hidden="true"></div>`
          : `<div class="block wrap block-divider div-line div-${b.size}"><hr></div>`;
        break;
      }
      case 'empty': {   // item 259: the builder's placeholder for a section with nothing to show yet
        const name = EMPTY_WORDS[b.of]?.[0] || 'This section';
        const note = EMPTY_WORDS[b.of]?.[1] || 'It is empty so far. Open its panel to fill it in.';
        html = `<section class="block wrap block-empty block-empty-${attr(b.of)}" aria-label="${attr(`${name}, not filled in yet`)}"><div class="empty-box"><p class="empty-name">${esc(b.title || name)}</p><p class="empty-note">${esc(note)}</p></div></section>`;
        break;
      }
      case 'form': {   // custom form builder — typed fields → accessible, XSS-safe form
        const inner = renderForm(withServiceChoices(b, ctx.services || []), { esc, attr, safeHref, formEndpoint: ctx.formEndpoint });
        html = `<section class="block wrap block-form">${b.title ? h2(b.title, '', 'title') : ''}${inner}</section>`;
        break;
      }
      case 'booking': {   // NATIVE booking widget — a calm, mobile-first, first-party
        // stepper (service → day → open slot → details → confirm) driven by the site's
        // OWN /book/:siteId endpoints. Zero external origins. Degrades gracefully: with
        // no JS the visitor sees a clear note pointing them to the page's contact
        // details; the server validates every step regardless. The enhancer builds all
        // dynamic UI via createElement + textContent (owner data never interpolated
        // into HTML). Without a bookEndpoint (unpublished/preview) it shows a placeholder.
        const endpoint = ctx.bookEndpoint || '';
        // builder item 471: the layout's own line promised "We confirm by email", though a phone does too; a page still
        // carrying those exact words says the line without the promise
        const said = b.intro === 'Pick a service, then a time. We confirm by email.' ? 'Pick a service, then a time.' : b.intro;
        const intro = said ? `<p class="bk-intro"${dds('intro')}>${esc(said)}</p>` : '';
        const inner = endpoint
          ? `<div class="booking-widget" data-book="${attr(endpoint)}">${intro}<div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p><noscript><p class="bk-msg">Online booking needs JavaScript turned on. Please enable it, or use the contact details on this page to book with us directly.</p></noscript></div></div>`
          : `${intro}<p class="bk-msg">Your booking widget will appear here once your site is published.</p>`;
        html = `<section class="block wrap block-booking">${h2(b.title, 'Book an appointment', 'title')}${inner}</section>`;
        if (endpoint) after = bookingScript();
        // builder item 773 (review Dec 13, 02 #11): a ReserveAction with no target told Google nothing; none is sent
        break;
      }
      case 'reviews_wall': {   // NATIVE reviews wall — real, owner-approved customer
        // reviews (rating + quote + name + optional owner reply). The visible content;
        // the honest schema.org (AggregateRating + Review) is folded into the page's
        // ONE business node by the template (reviewsSchema() below) to avoid a second,
        // duplicate LocalBusiness node — so this block emits NO standalone ld.
        const avg = b.aggregate.average % 1 === 0 ? String(b.aggregate.average) : b.aggregate.average.toFixed(1);
        const summary = b.aggregate.count > 0
          ? `<p class="rw-agg"><span class="rw-agg-stars" aria-hidden="true">${'★'.repeat(Math.min(5, Math.round(b.aggregate.average)))}${'☆'.repeat(Math.max(0, 5 - Math.round(b.aggregate.average)))}</span> <span class="rw-agg-num">${esc(avg)} out of 5</span> <span class="rw-agg-count">· ${esc(String(b.aggregate.count))} review${b.aggregate.count === 1 ? '' : 's'}</span></p>`
          : '';
        const cards = b.reviews.map((r) => {
          const full = Math.min(5, Math.max(0, Math.round(r.rating)));
          const stars = '★'.repeat(full) + '☆'.repeat(5 - full);
          const reply = r.reply
            ? `<div class="rw-reply"><p class="rw-reply-lbl">Response from the owner</p><p class="rw-reply-body">${esc(r.reply)}</p></div>`
            : '';
          const when = r.date ? `<time class="rw-date" datetime="${attr(r.date)}">${esc(humanDateLong(r.date) || r.date)}</time>` : '';
          return `<figure class="rw-card"><p class="rw-stars" aria-label="${attr(r.rating + ' out of 5')}">${stars}</p>` +
            `<blockquote class="rw-body"><p>${esc(r.body)}</p></blockquote>` +
            `<figcaption class="rw-author">${esc(r.author)}${when}</figcaption>${reply}</figure>`;
        }).join('');
        // Wave-1 G4 variants — same honest data, a different curated presentation:
        // 'quotes' = large centered serif pull-quotes (one per row); 'strip' = the
        // SAME cards in one compact, horizontally-scrolling band. Default ('cards')
        // keeps the original grid byte-identically. Schema is unchanged either way
        // (reviewsSchema reads the block data, not the markup).
        if (b.variant === 'quotes') {
          const quotes = b.reviews.map((r) => {
            const full = Math.min(5, Math.max(0, Math.round(r.rating)));
            const stars = '★'.repeat(full) + '☆'.repeat(5 - full);
            const when = r.date ? `<time class="rw-date" datetime="${attr(r.date)}">${esc(humanDateLong(r.date) || r.date)}</time>` : '';
            const reply = r.reply
              ? `<div class="rw-reply"><p class="rw-reply-lbl">Response from the owner</p><p class="rw-reply-body">${esc(r.reply)}</p></div>`
              : '';
            return `<figure class="rw-quote"><p class="rw-stars" aria-label="${attr(r.rating + ' out of 5')}">${stars}</p>` +
              `<blockquote class="rw-quote-body"><p>${esc(r.body)}</p></blockquote>` +
              `<figcaption class="rw-quote-author">${esc(r.author)}${when}</figcaption>${reply}</figure>`;
          }).join('');
          html = `<section class="block alt block-reviews-wall v-quotes"><div class="wrap"><div class="rw-head">${h2(b.title, 'Reviews', 'title')}${summary}</div><div class="rw-quotes">${quotes}</div></div></section>`;
        } else if (b.variant === 'strip') {
          html = `<section class="block alt block-reviews-wall v-strip"><div class="wrap"><div class="rw-head">${h2(b.title, 'Reviews', 'title')}${summary}</div><div class="rw-strip"${stripKeys(b.title || 'Reviews', attr)}>${cards}</div></div></section>`;
        } else {
          html = `<section class="block alt block-reviews-wall"><div class="wrap"><div class="rw-head">${h2(b.title, 'Reviews', 'title')}${summary}</div><div class="rw-grid">${cards}</div></div></section>`;
        }
        // Builder item 545: the ticked Google reviews' place, after the wall's own cards, and the
        // script that fills it on the live page (lib/google_wall.ts). Never in the schema.
        if ((b as { google?: true }).google) {
          const endpoint = googleReviewsEndpoint(ctx.bookEndpoint);
          html = html.replace(/<\/div><\/section>$/, () => `${googleWallPart(String(b.variant || ''), endpoint, attr)}</div></section>`) + (endpoint ? googleWallScript() : '');
        }
        break;
      }
      case 'columns': {   // Layout Container — a responsive grid that stacks < 620px
        const cells = b.columns.map((c, ci) => {
          // #184: a cell holding a nested COMPONENT renders it (recursively, via the
          // SAME engine — never a container, so recursion is bounded). Falls back to the
          // classic body/image/button stack when there's no nested block.
          // G13: the re-entry suppresses stamps (noDds) — a nested cell block is not
          // a page section; its fields need a ctx path prefix (a later slice, §4).
          if (c.block) { const nested = renderSiteBlocks([c.block], { ...ctx, noDds: true, seq }); if (nested[0] && nested[0].html) return { inner: `<div class="col-block">${nested[0].html}</div>`, span: c.span }; }
          const prose = c.body ? renderMarkdown(c.body) : '';
          // review of PR 699: a Full width section's columns share the page's width, so each photo asks for its share
          const img = c.image ? `<div class="col-media">${blockImg(c.image, esc, attr, fullWidth(b) ? `(max-width:620px) 100vw, ${Math.round(100 / Math.max(1, b.columns.length))}vw` : '(max-width:620px) 100vw, 320px')}</div>` : '';
          const href = c.button ? safeHref(c.button.url) : null;
          const btn = href ? `<p class="col-cta"><a class="btn" href="${attr(href)}" rel="noopener"${dds(`columns.${ci}.button.label`)}>${esc(c.button!.label)}</a></p>` : '';
          return { inner: `${img}${prose ? `<div class="prose"${dds(`columns.${ci}.body`, true)}>${prose}</div>` : ''}${btn}`, span: c.span };
        });
        const cnt = b.columns.length;
        const hasSpan = cells.some((c) => c.span !== undefined);
        if (!hasSpan && cnt >= 2 && cnt <= 3) {
          // ORIGINAL equal-width path — kept byte-identical so existing sites (and the
          // render goldens) are unchanged. Spans + 1/4+ columns take the grid path below.
          const cols = cells.map((c) => `<div class="col">${c.inner}</div>`).join('');
          html = `<section class="block wrap block-columns">${b.title ? h2(b.title, '', 'title') : ''}<div class="cols" data-cols="${cnt}">${cols}</div></section>`;
        } else {
          // 12-unit responsive grid (Adobe's Layout Container). Each cell spans its
          // width; a cell with no span takes an equal share. Everything stacks to one
          // column below 620px, so it stays readable on phones automatically.
          const equal = Math.max(1, Math.min(12, Math.round(12 / Math.max(1, cnt))));
          const cols = cells.map((c) => {
            const sp = c.span !== undefined ? Math.max(1, Math.min(12, c.span)) : equal;
            return `<div class="col" data-span="${sp}">${c.inner}</div>`;
          }).join('');
          html = `<section class="block wrap block-columns">${b.title ? h2(b.title, '', 'title') : ''}<div class="cols cols-grid">${cols}</div></section>`;
        }
        break;
      }
      case 'cards': {   // a teaser grid; each card is one link when a safe href is set
        if (!b.cards.length) break;   // builder item 555: a health practice's "What you can book" with no visit left draws nothing
        const cards = b.cards.map((c, ci) => {
          const media = c.image ? `<div class="tc-media">${blockImg(c.image, esc, attr, '(max-width:620px) 100vw, 300px')}</div>` : '';
          const head = c.heading ? `<p class="tc-title"${dds(`cards.${ci}.heading`)}>${esc(c.heading)}</p>` : '';
          const text = c.text ? `<p class="tc-text"${dds(`cards.${ci}.text`)}>${esc(c.text)}</p>` : '';
          const href = c.link ? safeHref(c.link) : null;
          const body = `<div class="tc-body">${head}${text}${href ? `<span class="tc-link" aria-hidden="true">Learn more →</span>` : ''}</div>`;
          return href
            ? `<a class="teaser-card" href="${attr(href)}" rel="noopener">${media}${body}</a>`
            : `<div class="teaser-card">${media}${body}</div>`;
        }).join('');
        html = `<section class="block wrap block-cards">${b.title ? h2(b.title, '', 'title') : ''}<div class="card-grid">${cards}</div></section>`;
        break;
      }
      case 'tool': {   // item 554: the button first; the tool itself only once the visitor presses (PRESS_JS, lib/outside_tools.ts)
        // item 290: one on the short list has an address of its own for the page (`open`; null when its link can only open
        // on the tool's own site) and one for scripts off (`link`). One the studio named has its one address for both.
        const short = (b as { short?: true }).short ? shortListTool(b.url) : null;
        const href = safeHref(short?.link || b.url), show = short ? short.open : href;
        if (!href) break;
        const words = short ? SHORT_LIST_WORDS[b.name] : undefined;
        const size = b.height ? ` tool-${b.height}` : words && show && b.name === 'OpenTable' ? ' tool-t' : '';
        html = `<section class="block wrap block-tool">${h2(b.title, words?.heading || b.name, 'title')}${b.intro ? `<p class="tool-intro"${dds('intro')}>${esc(b.intro)}</p>` : ''}`
          + `<div class="tool-box${size}"><p class="tool-go"><a class="btn" href="${attr(href)}" rel="noopener" target="_blank"${show ? ` data-open="${attr(show)}" data-from="${attr(b.name)}"` : ''}${dds('button')}>${esc(b.button || words?.button || openWords(b.name))}</a></p>`
          + `<p class="tool-note">${esc(show ? toolNote(b.name) : `It opens on ${b.name}’s own website.`)}</p></div></section>`;
        break;
      }
      case 'download': {   // an accessible download link to a first-party file (zero external origins)
        if (b.file) {
          // DL-FILES: a document (PDF) carries `original` — the raw file deployed
          // verbatim, which is what actually serves. An image download falls back to
          // its largest variant. No resolvable target → nothing to offer (dropped
          // upstream in resolveBlockMedia; the href guard is the belt-and-braces).
          const v = b.file.variants || {};
          const href = b.file.original || v.w1600 || v.w800 || v.w400 || Object.values(v)[0];
          if (href) {
            const name = b.label || b.file.alt || 'file', says = /^download\b/i.test(name) ? name : 'Download ' + name;   // builder item 965: once
            const icon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
            html = `<section class="block wrap block-download">${b.title ? h2(b.title, '', 'title') : ''}<p class="dl-row"><a class="dl" href="${attr(href)}" download rel="noopener" aria-label="${attr(says)}">${icon}<span>${esc(says)}</span></a></p></section>`;
          }
        }
        break;
      }
      case 'title': {   // a standalone heading + optional subtitle
        html = `<section class="block wrap block-titleonly"><h2${dds('title')}>${esc(b.title)}</h2>${b.subtitle ? `<p class="title-sub"${dds('subtitle')}>${esc(b.subtitle)}</p>` : ''}</section>`;
        break;
      }
      case 'link_list': {   // a titled list of safe links (safeHref drops anything unsafe)
        const items = b.links.map((lk, i) => { const href = safeHref(lk.url); return href ? `<li><a href="${attr(href)}" rel="noopener"${dds(`links.${i}.label`)}>${esc(lk.label)}</a></li>` : ''; }).filter(Boolean).join('');
        if (items) html = `<section class="block wrap block-linklist">${b.title ? h2(b.title, '', 'title') : ''}<ul class="linklist">${items}</ul></section>`;
        break;
      }
      case 'table': {   // a simple data table; the wrapper scrolls it horizontally on phones
        const head = b.headers.length ? `<thead><tr>${b.headers.map((hd, i) => `<th scope="col"${dds(`headers.${i}`)}>${esc(hd)}</th>`).join('')}</tr></thead>` : '';
        const body = `<tbody>${b.rows.map((r, ri2) => `<tr>${r.map((c, ci) => `<td${dds(`rows.${ri2}.${ci}`)}>${cellWords(c, esc)}</td>`).join('')}</tr>`).join('')}</tbody>`;
        html = `<section class="block wrap block-table">${b.title ? h2(b.title, '', 'title') : ''}<div class="table-wrap"${(b.headers.length || b.rows[0].length) > 2 ? stripKeys(b.title || 'Table', attr) : ''}><table class="site-table">${head}${body}</table></div></section>`;
        break;
      }
      case 'spotlight': {   // a prominent highlight band — eyebrow + heading + prose + optional button
        const href = b.button ? safeHref(b.button.url) : null;
        const btn = href ? `<p class="sp-cta"><a class="btn" href="${attr(href)}" rel="noopener"${dds('button.label')}>${esc(b.button!.label)}</a></p>` : '';
        const eyebrow = b.eyebrow ? `<p class="sp-eyebrow"${dds('eyebrow')}>${esc(b.eyebrow)}</p>` : '';
        const body = b.body ? `<div class="prose sp-body"${dds('body', true)}>${renderMarkdown(b.body)}</div>` : '';
        html = `<section class="block wrap block-spotlight"><div class="sp-inner">${eyebrow}<h2${dds('title')}>${esc(b.title)}</h2>${body}${btn}</div></section>`;
        break;
      }
      case 'freeform': {   // G25 reversal · the fenced canvas — absolute position
        // INSIDE one section, zero JS (docs/design/freeform-canvas-design.md §5).
        // All variable data is NUMBERS-ONLY inside `style` (clamped + quantized at
        // validation, re-verified by the ffPct printer), emitted through attr()
        // exactly like the focal-point precedent; everything else is enumerated
        // classes (ff-aspect-*/ff-size-*/ff-align-*/ff-hide-phone). DOM order is
        // the validation-time (y,x) reading order — the ≤620px stack and screen
        // readers follow it; z-index alone carries stacking. Text through esc();
        // URLs through safeHref; images through blockImg() (AVIF/WebP, lazy,
        // focal-aware), sizes derived from the element's clamped width.
        const els = b.elements.map((el) => {
          const st = ` style="${attr(`left:${ffPct(el.x)}%;top:${ffPct(el.y)}%;width:${ffPct(el.w)}%;height:${ffPct(el.h)}%;z-index:${Math.min(99, Math.max(1, Math.round(el.z) || 1))}`)}"`;
          const hide = el.hide_on_phone ? ' ff-hide-phone' : '';
          if (el.kind === 'text' && el.text) {
            const size = el.text.size ? ` ff-size-${el.text.size}` : '';
            const align = el.text.align ? ` ff-align-${el.text.align}` : '';
            return `<div class="ff-el ff-text${size}${align}${hide}"${st}>${esc(el.text.body)}</div>`;
          }
          if (el.kind === 'image' && el.image) {
            return `<div class="ff-el ff-image${hide}"${st}>${blockImg(el.image.image, esc, attr, `(max-width:620px) 100vw, ${ffPct(el.w)}vw`, el.image.decorative ? { decorative: true } : undefined)}</div>`;
          }
          if (el.kind === 'button' && el.button) {
            const href = safeHref(el.button.url); if (!href) return '';   // unsafe → element dropped
            return `<a class="ff-el btn${el.button.style === 'outline' ? ' btn-outline' : ''}${hide}" href="${attr(href)}" rel="noopener"${st}>${esc(el.button.label)}</a>`;
          }
          return '';
        }).filter(Boolean);
        if (els.length) html = `<section class="block wrap block-freeform">${b.title ? h2(b.title, '') : ''}<div class="ff-canvas ff-aspect-${b.aspect}">${els.join('')}</div></section>`;
        break;
      }
      case 'stack': {   // item 57 · blocks stacked top to bottom in one column (stackItemHtml above)
        const items = b.items.map((it, i) => stackItemHtml(it, i, b.column)).filter(Boolean);
        if (items.length) html = `<section class="block wrap block-stack${b.column ? ` stk-${b.column}` : ''}${b.gap ? ` stk-gap-${b.gap}` : ''}"><div class="stk">${items.join('')}</div></section>`;
        break;
      }
      case 'toc':   // deferred — rendered after anchors are assigned (needs sibling headings)
        html = '';
        break;
    }
    if (b.type === 'partners') {
      // item 554: a logo with a safe link opens it (a badge's profile page); one without stays a picture
      const logo = (m: MediaRef, i: number) => { const img = blockImg(m, esc, attr, '150px'), href = b.links?.[i] ? safeHref(b.links[i]) : null; return href ? `<a href="${attr(href)}" rel="noopener">${img}</a>` : img; };
      html = `<section class="block wrap block-partners">${h2(b.title, 'Trusted by', 'title')}<ul class="partners">${b.logos.map((m, i) => `<li>${logo(m, i)}</li>`).join('')}</ul></section>`;
    }
    if (b.type === 'reviews') {
      const full = Math.round(b.rating);
      const stars = '★'.repeat(Math.min(5, full)) + '☆'.repeat(Math.max(0, 5 - full));
      html = `<section class="block alt block-reviews"><div class="wrap rev-inner">${h2(b.title, 'What customers say', 'title')}<p class="rev-stars" aria-hidden="true">${stars}</p><p class="rev-text">${esc(String(b.rating))} out of 5 — from ${esc(String(b.count))} review${b.count === 1 ? '' : 's'}${b.source ? ` on ${esc(b.source)}` : ''}</p></div></section>`;
    }
    if (b.type === 'appointment') {
      const href = safeHref(b.url);
      html = href ? `<section class="block wrap block-appt">${h2(b.title, 'Book an appointment', 'title')}${b.text ? `<p class="appt-text"${dds('text')}>${esc(b.text)}</p>` : ''}<p class="appt-cta"><a class="btn" href="${attr(href)}" rel="noopener"${dds('button')}>${esc(b.button || 'Book now')}</a></p></section>` : '';
    }
    built.push({ b, bi, html: withPhoto(fullBand(applyStyle(applyLook(html, (b as { look?: BlockLook }).look), (b as { style?: BlockStyle }).style)), (b as { look?: BlockLook }).look, esc, attr) + after, ld });
  }

  // Second pass: stamp a stable, de-duped anchor id onto every rendered <section>,
  // and collect the heading list a Table-of-contents block links to.
  // Item 225: a section's own link name is its id, and is kept first, so a heading's id steps
  // aside for it (sectionIdsFor below gives the same ids before anything is drawn).
  const ids = sectionIdsFor(built.map((e) => (!e.html || e.b.type === 'toc' || !e.html.includes('<section') ? null : e.b)));
  const tocEntries: Array<{ id: string; text: string }> = [];
  built.forEach((e, k) => {
    const id = ids[k];
    if (!id) return;   // divider = <div>, toc = deferred
    const heading = effHeading(e.b);
    e.html = e.html.replace('<section ', `<section id="${attr(id)}" `);   // first section only
    if (heading) tocEntries.push({ id, text: heading });
  });

  // Third pass: render each toc block now that anchors exist (skipped when the page
  // has no headings to list). A labelled <nav> landmark of real in-page jump links.
  for (const e of built) {
    if (e.b.type !== 'toc') continue;
    if (!tocEntries.length) { e.html = ''; continue; }
    const title = (e.b as SiteBlockToc).title || 'On this page';
    e.html = fullBand(applyStyle(applyLook(`<nav class="block wrap block-toc" aria-label="${attr(title)}"><h2${dds('title')}>${esc(title)}</h2><ol class="toc">${
      tocEntries.map((x) => `<li><a href="#${attr(x.id)}">${esc(x.text)}</a></li>`).join('')}</ol></nav>`, (e.b as { look?: BlockLook }).look), (e.b as { style?: BlockStyle }).style));
  }

  const out: RenderedBlock[] = [];
  const usedKeys = new Set<string>();
  // G13: canonical sids over the FULL input list (index-aligned with `bi`), so a
  // windowed-out or empty-rendered sibling still counts. These are the RESOLVED
  // list's sids — they equal the sidecar's stored-list sids only when no resolve
  // step changed the list; the canvas' index join reads data-dds-src instead.
  const sids = ctx.noDds ? null : sectionSidsFor(list);
  for (const e of built) {
    if (!e.html) continue;
    const b = e.b;
    // Every rendered block needs a UNIQUE key: the template keys its parts map by it
    // (parts[key] = html) and the section-order/visibility machinery addresses it by
    // it — two blocks sharing a key silently overwrite each other (a dropped second
    // "rich text"/"features"/etc. would vanish). MULTI blocks (form/columns/cards/freeform)
    // key off their stable id; every other type keys off its type, then de-dupes with
    // a numeric suffix so the FIRST instance keeps `block_<type>` (byte-identical to
    // before) and later duplicates get `block_<type>_2`, `_3`, … — all distinct.
    const baseKey = renderKeyBase(b as { type: string; id?: string });   // G13: the ONE base-key rule (shared with blockRenderKeys)
    let key = baseKey, n = 2;
    while (usedKeys.has(key)) key = `${baseKey}_${n++}`;
    usedKeys.add(key);
    // G13: stamp the canonical section id + the EXACT render key on the root tag
    // (`data-dds-sid` / `data-dds-key`, design doc §1.2) — server truth the editor
    // reads instead of any client mirror. First match only = the outer section;
    // a nested cell render was suppressed (ctx.noDds), so a block carries exactly
    // one sid. Attributes only: stripping ` data-dds-*` restores today's bytes.
    // data-dds-src = the block's TRUE stored-list index (ctx.src, serializer
    // provenance) — printed only when supplied AND a valid non-negative integer
    // (validated-printer posture), so an old snapshot renders byte-identical.
    const sv = ctx.src?.[e.bi];
    const srcAttr = Number.isInteger(sv) && (sv as number) >= 0 ? ` data-dds-src="${sv}"` : '';
    const html = sids ? e.html.replace(DDS_ROOT_RE, (_m, a, b2, c) => `<${a}${b2 || ''} data-dds-sid="${attr(sids[e.bi])}" data-dds-key="${attr(key)}"${srcAttr} class="block${c}`) : e.html;
    out.push({ key, type: b.type, html, ...(e.ld ? { ld: e.ld } : {}) });
  }
  return out;
}

// Phase T-STYLE: the no-`color-mix` fallback for a tinted section background —
// DERIVED from lib/palettes.ts brandTint (contrast-checked), so palettes.ts is the
// single source of the tint. Modern browsers upgrade to a live, brand-adaptive
// color-mix of var(--accent) (see the @supports rule in BLOCK_CSS below).
const TINT_FALLBACK = brandTint('#5b3fa0');

// The sections that carry written words in a .prose box. Their spacing and link rules reach
// only these: :where() adds no weight, so inside a section the rules still win by coming
// last, and a template's own words (a post, the about story, an answer) keep the template's
// spacing. A new section that draws .prose joins the list (section_styles_test checks it).
export const SECTION_PROSE_TYPES = ['block-richtext', 'block-accordion', 'block-tabs', 'block-columns', 'block-spotlight', 'block-stack'];
const SP = `:where(${SECTION_PROSE_TYPES.map((c) => '.' + c).join(',')}) .prose`;

/** The extra CSS the block sections need — appended once to a template's stylesheet,
 *  and trimmed at render to the rules a site's pages use (sectionStyles below, item 106).
 *  Reuses existing tokens (--accent, --line, --soft…); no external assets. */
// ── Item 225: a shaped bottom edge. Each shape is a mask over a strip as wide as the section:
// the section's own background (background:inherit) shows where the shape is, so the edge is
// always in the section's colour, whatever theme, band or custom colour it has. The strip hangs
// over the top of the next section, which makes room with a clear top border its own background
// shows through, so nothing of it is covered. Shorter on phones. Masks are inline SVG (data:),
// which the published pages' rule allows (lib/render.ts PUBLISHED_CSP).
const edgeMask = (d: string) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 10' preserveAspectRatio='none'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`;
const ZIGZAG = 'M0 0H100V3' + Array.from({ length: 20 }, (_, i) => `L${100 - 5 * (i + 1)} ${i % 2 ? 3 : 10}`).join('') + 'Z';
export const EDGE_PATHS: Record<typeof SECTION_EDGES[number], string> = {
  wave: 'M0 0H100V5C87.5 11 62.5 -1 50 5C37.5 11 12.5 -1 0 5Z',
  slant: 'M0 0H100L0 10Z',
  curve: 'M0 0H100Q50 20 0 0Z',
  peak: 'M0 0H100L50 10Z',
  zigzag: ZIGZAG,
};
const EDGE_CSS = '.block.block--edge{position:relative;border-bottom:0}'
  + '.block--edge,.block.block--edge+*{--edge-h:clamp(20px,4vw,48px)}'
  + '.block.block--edge::after{content:"";position:absolute;left:0;right:0;top:calc(100% - 1px);height:calc(var(--edge-h) + 1px);z-index:1;background:inherit;pointer-events:none;-webkit-mask:var(--edge-m) 0 0/100% 100% no-repeat;mask:var(--edge-m) 0 0/100% 100% no-repeat}'
  + '.block.block--edge+*{border-top:var(--edge-h) solid transparent}'
  + 'main>.block--edge:last-child{margin-bottom:var(--edge-h)}'
  + (Object.keys(EDGE_PATHS) as Array<keyof typeof EDGE_PATHS>).map((k) => `.block--edge-${k}{--edge-m:${edgeMask(EDGE_PATHS[k])}}`).join('');
// ── The bold bands: an accent or a dark section, light words throughout (BLOCK_CSS below).
// BAND is the accent band's colour: the darker accent, or the deeper one a template names when
// both its accents are too light for white words (--accent-band, Slate). White words read on it
// at 4.5:1 or better, so it is also what the accent band's buttons and step numbers write in and
// what the dark band fills them with (tests/presence/accent_band_test.mjs).
const BAND = 'var(--accent-band,var(--accent-dark,var(--accent)))';
/** Both bands' copies of a selector, inside the section; `self` adds classes to the section. */
const onBands = (sel: string, self = '') => `.block.block--bg-accent${self} ${sel},.block.block--bg-dark${self} ${sel},.block.block--bg-photo.veil-dark${self} ${sel}`;   // item 292: a photo under a dark veil reads like the dark band
// The tab that's showing: the Tabs section's own rule gives it the accent at (0,7,0); on a band
// these (0,8,0) give it the band's words, and an underline in them that stands out on the strip's
// fainter line.
const BAND_TAB_ON = ['accent', 'dark'].flatMap((b) => Array.from({ length: CAP.tabs }, (_, i) => `.block.block-tabs.block--bg-${b} .tab-radio:nth-of-type(${i + 1}):checked~.tab-strip .tab-label:nth-of-type(${i + 1})`)).join(',');
export const BLOCK_CSS = `.stats{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.card.stat{text-align:center;padding-inline:12px}.stat-v{font-size:2rem;font-weight:800;color:var(--accent-dark,var(--accent))}.stat-l{color:var(--soft);font-size:.95rem;margin-top:4px}
/* builder item 966: a figure keeps to one line, and the set shrinks with its cards when it can't at 2rem (--fig, its widest one in ems) */
@supports (width:1cqw){.stats-fit .card.stat{container-type:inline-size}.stats-fit .stat-v{overflow-wrap:normal;font-size:min(2rem,calc(100cqw / var(--fig)))}}
ol.process{margin:8px 0 0 0;padding:0;list-style:none;counter-reset:step}
ol.process li{counter-increment:step;position:relative;padding:14px 0 14px 46px;border-bottom:1px solid var(--line)}
ol.process li::before{content:counter(step);position:absolute;left:0;top:12px;width:30px;height:30px;border-radius:50%;background:var(--accent);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}
.step-t{display:block;font-weight:700}.step-d{display:block;color:var(--soft);font-size:.95rem;margin-top:2px}
ul.tier-feats,ul.certs,ul.areas{margin:10px 0 0 0;padding-left:18px}
ul.tier-feats li,ul.certs li{margin:4px 0}
ul.areas{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px}
/* builder item 967: a town's pill has a thin line of its own, as the shaded colour it is filled with is a tinted band's in most
   designs and is missing from one; on a tinted band it takes the card's colour */
ul.areas li{background:var(--wash,var(--card,#fff));color:var(--ink);padding:5px 12px;border-radius:999px;font-size:.92rem;box-shadow:inset 0 0 0 1px var(--line,#ddd);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ink,#222) 16%,transparent)}
.block.block--bg-tint ul.areas li{background:var(--card,#fff)}
.block-cta .cta-inner{display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap}
.block-cta .cta-text{font-size:1.2rem;font-weight:700;margin:0}
.team-card .team-photo{margin:-2px 0 10px}
.team-card .team-photo img{width:100%;height:auto;aspect-ratio:1/1;object-fit:cover;border-radius:10px;display:block}
/* builder item 965: a package and a team member wear the look each design gives its services (its .svc .nm, .pr and .ds).
   Their sizes are here, in ems, so a section's own text size moves them with the words under them. */
.price-tier .nm,.team-card .nm{font-size:1.1em;line-height:1.35}
.price-tier .pr{font-size:1.4em;line-height:1.25;margin-top:4px;white-space:normal}
.team-card .pr{font-size:.92em;font-weight:600;margin-top:2px;white-space:normal}
.team-card .ds{font-size:.95em}
.partners{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:26px;align-items:center}
.partners li{margin:0}
.partners img{height:44px;width:auto;max-width:150px;object-fit:contain;display:block}
.block-reviews .rev-inner{text-align:center;--mark-l:auto;--mark-r:auto}
.rev-stars{font-size:1.6rem;letter-spacing:4px;color:var(--accent);margin:6px 0 2px}
.rev-text{color:var(--soft);margin:0;font-size:1.02rem}
.block-reviews-wall .rw-head{text-align:center;margin-bottom:8px}
.rw-agg{margin:6px 0 0;font-size:1.05rem}
.rw-agg-stars{color:var(--accent);letter-spacing:2px}
.rw-agg-num{font-weight:700;color:var(--ink)}
.rw-agg-count{color:var(--soft)}
.rw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;margin-top:18px}
.rw-card{margin:0;background:var(--wash,#faf9fc);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.rw-stars{color:var(--accent);letter-spacing:2px;margin:0 0 8px;font-size:1.05rem}
.rw-body{margin:0;border:0;padding:0;font-size:.98rem;color:var(--ink);line-height:1.55}
.rw-body p{margin:0}
.rw-author{margin-top:10px;font-weight:700;font-size:.92rem;color:var(--ink);display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.rw-date{font-weight:400;color:var(--soft);font-size:.82rem}
.rw-reply{margin-top:10px;padding:10px 12px;border-left:3px solid var(--accent);background:color-mix(in srgb,var(--accent) 6%,transparent);border-radius:0 8px 8px 0}
.rw-reply-lbl{margin:0 0 3px;font-size:.72rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--accent-dark,var(--accent))}
.rw-reply-body{margin:0;font-size:.9rem;color:var(--soft)}
.block-appt{text-align:center;--mark-l:auto;--mark-r:auto}
.appt-text{color:var(--soft);max-width:56ch;margin:8px auto 0}
.appt-cta{margin-top:14px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
@media(max-width:620px){.gallery{grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}}
.block-accordion,.block-areas,.block-cards,.block-certs,.block-columns,.block-cta,.block-events,.block-features,.block-imgtext,.block-linklist,.block-map,.block-pricing,.block-process,.block-progress,.block-reviews,.block-reviews-wall,.block-richtext,.block-spotlight,.block-stack,.block-stats,.block-table,.block-tabs,.block-team,.block-titleonly{overflow-wrap:anywhere}
.gallery .ga{margin:0}
.gallery .ga img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:10px;display:block}
.gallery .ga figcaption{font-size:.85rem;color:var(--soft);margin-top:5px}
.ba-pair{margin-top:12px}
.ba-pair .ba-fig{position:relative;margin:0 0 10px}
/* the Before and After labels sit on the photos: a near-black of their own, as the theme's ink is light on Slate */
.ba-pair .ba-lab{position:absolute;top:8px;left:8px;background:#111;color:#fff;font-size:.72rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:3px 9px;border-radius:999px}
.ba-pair .ba-fig img{width:100%;height:auto;border-radius:10px;display:block}
.ba-cap{color:var(--soft);font-size:.95rem;margin-top:4px}
@media(min-width:620px){.ba-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.ba-pair .ba-cap{grid-column:1/-1}}
.v-link{display:block;text-decoration:none;color:inherit;margin-top:6px}
.v-poster{position:relative;display:block}
.v-poster img{width:100%;height:auto;border-radius:12px;display:block}
.v-play{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;display:flex;align-items:center;justify-content:center}
.v-textlink{display:inline-block;font-weight:700;color:var(--accent-dark,var(--accent));border:2px solid var(--accent);border-radius:999px;padding:10px 20px}
.v-textlink svg{vertical-align:-3px;margin-right:6px}
/* item 290: the cover and the player that takes its place are the same shape, so nothing on the page moves. The video's
   own picture, fetched by us, is cut to the player's; what the owner chose shows whole, and the player takes its shape (PRESS_JS).
   (vid-, not v-: v-frame and the like are the section layouts' own names) */
.vid-pic .v-poster img{aspect-ratio:16/9;min-height:200px;object-fit:cover}
.vid-frame{display:block;width:100%;height:auto;aspect-ratio:16/9;min-height:200px;margin-top:6px;border:0;border-radius:12px;background:#000}
.vid-tall.vid-pic,.vid-frame.vid-tall{max-width:360px}.vid-tall.vid-pic .v-poster img,.vid-frame.vid-tall{aspect-ratio:9/16}.block--align-center .vid-tall,.stk-ac .vid-tall{margin-left:auto;margin-right:auto}
.way-out{display:inline-block;padding:10px 0;font-size:.95rem;color:var(--accent-dark,var(--accent))}
.v-cap{color:var(--soft);font-size:.95rem;margin-top:8px}
.block-newsletter{text-align:center;--mark-l:auto;--mark-r:auto}
.nl-text{color:var(--soft);max-width:56ch;margin:8px auto 0}
.nl-cta{margin-top:14px}
.nl-form{max-width:480px;margin:16px auto 0;text-align:left}
.nl-row{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}
.nl-label{flex:1 0 100%;font-weight:600;font-size:.95rem}
.nl-form .nl-row input{flex:1 1 220px;width:auto;min-width:0;margin-top:0}
.nl-consent{margin:12px 0 0;font-size:.9rem}
/* builder item 967: a sentence to agree to reads as one, where a design writes its fields' names in small capitals */
.nl-form .nl-consent label{display:flex;align-items:flex-start;gap:8px;font-weight:400;font-size:.94rem;letter-spacing:normal;text-transform:none;margin:0}
.nl-form .nl-consent input{width:auto;margin:3px 0 0;flex:none}
ul.social{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:12px}
ul.social a{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;border:2px solid var(--accent);color:var(--accent-dark,var(--accent))}
ul.social svg{display:block}
ul.events{list-style:none;margin:10px 0 0;padding:0}
ul.events .ev{display:flex;gap:16px;padding:12px 0;border-bottom:1px solid var(--line)}
.ev-when{flex:0 0 92px;font-weight:700;color:var(--accent-dark,var(--accent))}
.ev-time{display:block;font-weight:400;color:var(--soft);font-size:.9rem}
.ev-when.ev-weekly{flex-basis:116px}
.gal-follow{margin:18px 0 0}
.tool-intro{margin:6px 0 0}.tool-box{margin:14px 0 0;padding:22px 18px;border:1px dashed var(--line);border-radius:14px;text-align:center}
.tool-box.tool-on{padding:0;border:0}.tool-on .tool-note{display:none}.tool-go{margin:0 0 10px}.tool-note{margin:0 auto;max-width:520px;font-size:.85rem;color:var(--soft)}
.tool-frame{display:block;width:100%;height:640px;border:0;border-radius:12px;background:var(--card,#fff)}.tool-s .tool-frame{height:460px}.tool-l .tool-frame{height:860px}.tool-t .tool-frame{height:301px;max-width:224px;margin:0 auto}
@media (max-width:640px){.tool-frame{height:min(640px,80vh)}}
.ev-name{display:block;font-weight:700}
.ev-detail{display:block;color:var(--soft);font-size:.95rem;margin-top:2px}
.ev-place{display:block;color:var(--soft);font-size:.9rem;margin-top:2px}
.block-map .map-img img{width:100%;height:auto;border-radius:12px;display:block}
.map-addr{margin:10px 0 0;font-size:1.05rem}
.map-dir{margin-top:6px}
.map-dir a{font-weight:700;color:var(--accent-dark,var(--accent))}
.map-credit{margin:4px 0 0;font-size:.78rem;color:var(--soft,#6b6b6b)}.map-credit a{color:inherit}
.block-richtext .prose,.block-imgtext .it-text .prose{max-width:68ch}
${SP}>*:first-child{margin-top:0}${SP}>*:last-child{margin-bottom:0}
${SP} h2,${SP} h3{margin:1.1em 0 .4em}${SP} p{margin:0 0 .8em}
${SP} ul,${SP} ol{margin:0 0 .8em;padding-left:1.3em}${SP} li{margin:.2em 0}
${SP} blockquote{margin:0 0 .8em;padding-left:14px;border-left:3px solid var(--accent);color:var(--soft)}
${SP} a{color:var(--accent-dark,var(--accent))}
/* builder item 477: colour and size on the words picked (lib/markdown.ts WORD_MARKS), in the look's own colours */
.mk-accent{color:var(--accent)}
.mk-dark{color:var(--accent-dark,var(--ink))}
.mk-light{color:color-mix(in srgb,var(--accent) 45%,#fff)}
.mk-s{font-size:.85em}
.mk-l{font-size:1.25em}
.mk-xl{font-size:1.6em;line-height:1.2}
.block-image .img-fig{margin:0}
.block-image .img-fig img{width:100%;height:auto;border-radius:12px;display:block}
.block-image .img-fig.img-tall img{width:auto;max-width:100%;max-height:min(80vh,760px);margin-inline:auto}
.block-image .img-fig.img-m{max-width:680px;margin-inline:auto}
.block-image .img-fig.img-s{max-width:420px;margin-inline:auto}
.block-image figcaption{font-size:.9rem;color:var(--soft);margin-top:6px}
.block-image .img-link{display:block;text-decoration:none;color:inherit}
.it-row{display:flex;flex-direction:column;gap:20px;margin-top:6px}
.it-row .it-media img{width:100%;height:auto;border-radius:12px;display:block}
.it-text{align-self:center}
.it-cta{margin:14px 0 0}
@media(min-width:620px){.it-row{flex-direction:row;align-items:center;gap:32px}.it-row .it-media,.it-row .it-text{flex:1 1 0;min-width:0}.it-row.it-right{flex-direction:row-reverse}}
.accordion{margin-top:8px}
.acc-item{border-bottom:1px solid var(--line);padding:0}
.acc-item summary{cursor:pointer;font-weight:700;padding:14px 0;list-style:none;position:relative;padding-right:28px}
.acc-item summary::-webkit-details-marker{display:none}
.acc-item summary::after{content:"+";position:absolute;right:4px;top:50%;transform:translateY(-50%);font-weight:400;font-size:1.3rem;color:var(--accent)}
.acc-item[open] summary::after{content:"–"}
.acc-item .prose{padding:0 0 14px}
.acc-item summary:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
.btn-row{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:8px}
.btn-outline{background:transparent;color:var(--accent-dark,var(--accent));border:2px solid var(--accent)}
.block-divider{padding-top:0;padding-bottom:0}
.block-divider hr{border:none;border-top:1px solid var(--line);margin:0}
.div-small{--div-gap:16px}.div-medium{--div-gap:36px}.div-large{--div-gap:64px}
.block-divider.div-line{margin-top:var(--div-gap,36px);margin-bottom:var(--div-gap,36px)}
.div-space{height:var(--div-gap,36px)}
.block-columns .cols{display:grid;gap:24px;grid-template-columns:1fr;margin-top:6px}
.block-columns .col-media img{width:100%;height:auto;border-radius:10px;display:block;margin-bottom:10px}
.block-columns .col .prose{max-width:none}
.block-columns .col-block>.block{padding-top:0;padding-bottom:0}
.block-columns .col-block .wrap{padding-left:0;padding-right:0;max-width:none;margin:0}
.block-columns .col-block section:first-child{margin-top:0}
.block-columns .col-block h2{margin-top:0}
.block-columns .col-cta{margin:12px 0 0}
@media(min-width:620px){.block-columns .cols[data-cols="2"]{grid-template-columns:1fr 1fr}.block-columns .cols[data-cols="3"]{grid-template-columns:repeat(3,1fr)}}
/* Layout Container: a 12-unit responsive grid. Each cell spans data-span units on
   desktop and the full width on phones (auto-responsive). Cells wrap to new rows
   when their spans exceed 12 — Adobe's "float to new line". */
@media(min-width:620px){.block-columns .cols-grid{grid-template-columns:repeat(12,1fr)}.block-columns .cols-grid>.col[data-span="1"]{grid-column:span 1}.block-columns .cols-grid>.col[data-span="2"]{grid-column:span 2}.block-columns .cols-grid>.col[data-span="3"]{grid-column:span 3}.block-columns .cols-grid>.col[data-span="4"]{grid-column:span 4}.block-columns .cols-grid>.col[data-span="5"]{grid-column:span 5}.block-columns .cols-grid>.col[data-span="6"]{grid-column:span 6}.block-columns .cols-grid>.col[data-span="7"]{grid-column:span 7}.block-columns .cols-grid>.col[data-span="8"]{grid-column:span 8}.block-columns .cols-grid>.col[data-span="9"]{grid-column:span 9}.block-columns .cols-grid>.col[data-span="10"]{grid-column:span 10}.block-columns .cols-grid>.col[data-span="11"]{grid-column:span 11}.block-columns .cols-grid>.col[data-span="12"]{grid-column:span 12}}
/* Tabs — ZERO-JS tabbed panels via the CSS radio pattern. The radios are visually
   hidden but keyboard-focusable (arrow keys switch tabs); the checked radio reveals
   its panel + marks its label. Stacks fine on phones (the strip wraps). */
.block-tabs .tabs{margin-top:6px}
.block-tabs .tab-radio{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.block-tabs .tab-strip{display:flex;flex-wrap:wrap;gap:2px;border-bottom:2px solid var(--line);margin-bottom:2px}
.block-tabs .tab-label{padding:10px 16px;cursor:pointer;font-weight:600;color:var(--soft);border-bottom:2px solid transparent;margin-bottom:-2px;border-radius:8px 8px 0 0}
.block-tabs .tab-label:hover{color:var(--ink,inherit)}
.block-tabs .tab-panel{display:none;padding:18px 2px}
.block-tabs .tab-panel .col-media img{border-radius:10px;display:block;max-width:100%;height:auto;margin-bottom:12px}
.block-tabs .tab-panel .prose{max-width:none}
.block-tabs .tab-radio:nth-of-type(1):checked~.tab-strip .tab-label:nth-of-type(1),.block-tabs .tab-radio:nth-of-type(2):checked~.tab-strip .tab-label:nth-of-type(2),.block-tabs .tab-radio:nth-of-type(3):checked~.tab-strip .tab-label:nth-of-type(3),.block-tabs .tab-radio:nth-of-type(4):checked~.tab-strip .tab-label:nth-of-type(4),.block-tabs .tab-radio:nth-of-type(5):checked~.tab-strip .tab-label:nth-of-type(5),.block-tabs .tab-radio:nth-of-type(6):checked~.tab-strip .tab-label:nth-of-type(6){color:var(--accent-dark,var(--accent));border-bottom-color:var(--accent)}
.block-tabs .tab-radio:nth-of-type(1):checked~.tab-panels .tab-panel:nth-of-type(1),.block-tabs .tab-radio:nth-of-type(2):checked~.tab-panels .tab-panel:nth-of-type(2),.block-tabs .tab-radio:nth-of-type(3):checked~.tab-panels .tab-panel:nth-of-type(3),.block-tabs .tab-radio:nth-of-type(4):checked~.tab-panels .tab-panel:nth-of-type(4),.block-tabs .tab-radio:nth-of-type(5):checked~.tab-panels .tab-panel:nth-of-type(5),.block-tabs .tab-radio:nth-of-type(6):checked~.tab-panels .tab-panel:nth-of-type(6){display:block}
.block-tabs .tab-radio:nth-of-type(1):focus-visible~.tab-strip .tab-label:nth-of-type(1),.block-tabs .tab-radio:nth-of-type(2):focus-visible~.tab-strip .tab-label:nth-of-type(2),.block-tabs .tab-radio:nth-of-type(3):focus-visible~.tab-strip .tab-label:nth-of-type(3),.block-tabs .tab-radio:nth-of-type(4):focus-visible~.tab-strip .tab-label:nth-of-type(4),.block-tabs .tab-radio:nth-of-type(5):focus-visible~.tab-strip .tab-label:nth-of-type(5),.block-tabs .tab-radio:nth-of-type(6):focus-visible~.tab-strip .tab-label:nth-of-type(6){outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
/* Carousel — ZERO-JS swipeable slideshow via CSS scroll-snap. The track is focusable
   (keyboard scroll) and each slide snaps to center; images stay responsive + lazy. */
.block-carousel .carousel{margin-top:6px;border-radius:12px}
.block-carousel .carousel:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:3px}
.block-carousel .cr-track{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;-webkit-overflow-scrolling:touch;padding-bottom:4px}
.block-carousel .cr-slide{flex:0 0 100%;scroll-snap-align:center;margin:0}
.block-carousel .cr-slide img{width:100%;height:auto;border-radius:12px;display:block}
.block-carousel .cr-cap{margin-top:8px;color:var(--soft);font-size:.95rem;text-align:center}
.block-carousel .cr-hint{margin:8px 0 0;text-align:center;color:var(--soft);font-size:.8rem;letter-spacing:.03em}
@media(min-width:760px){.block-carousel .cr-slide{flex-basis:72%}.block-carousel .cr-hint{display:none}}
/* item 298: arrows and dots, added by the page's script (lib/site_blocks.ts BLOCK_JS); the track still swipes and scrolls */
.block-carousel .cr-nav{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:10px}
.block-carousel .cr-prev,.block-carousel .cr-next{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:var(--card,#fff);color:var(--ink);font-size:1.5rem;line-height:1;cursor:pointer}
.block-carousel .cr-prev:hover,.block-carousel .cr-next:hover{border-color:var(--accent);color:var(--accent-dark,var(--accent))}
.block-carousel .cr-dots{display:flex;gap:0}
.block-carousel .cr-dot{width:44px;height:44px;border:0;background:none;padding:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.block-carousel .cr-dot::before{content:"";box-sizing:border-box;width:10px;height:10px;border:2px solid currentColor;border-radius:50%;opacity:.7}
.block-carousel .cr-dot[aria-current="true"]::before{background:currentColor;opacity:1;transform:scale(1.2)}
.block-carousel .cr-prev:focus-visible,.block-carousel .cr-next:focus-visible,.block-carousel .cr-dot:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
/* Progress bars — labeled, animated-in, width set inline (0..100%). */
.block-progress .pgbars{margin-top:8px;display:flex;flex-direction:column;gap:16px}
.block-progress .pgb-head{display:flex;justify-content:space-between;font-weight:600;margin-bottom:6px}
.block-progress .pgb-pct{color:var(--accent-dark,var(--accent))}
.block-progress .pgb-track{background:color-mix(in srgb,var(--accent) 12%,transparent);border-radius:999px;height:12px;overflow:hidden}
.block-progress .pgb-fill{background:var(--accent);height:100%;border-radius:999px;min-width:2px}
/* optional icon on a feature/highlight item (decorative — aria-hidden in markup) */
.svc-ic{font-size:1.9rem;line-height:1;margin-bottom:8px}
/* item 304: a line icon in the site's accent colour */
.svc-ic-line{color:var(--accent);width:36px;height:36px;margin-bottom:10px}
.svc-ic-line svg{display:block;width:36px;height:36px}
.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;margin-top:8px}
.teaser-card{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--card,#fff)}
a.teaser-card{text-decoration:none;color:inherit}
.teaser-card .tc-media img{width:100%;height:auto;aspect-ratio:16/10;object-fit:cover;display:block}
.teaser-card .tc-body{padding:14px 16px}
.teaser-card .tc-title{font-weight:700;margin:0 0 4px}
.teaser-card .tc-text{color:var(--soft);font-size:.95rem;margin:0}
.teaser-card .tc-link{display:inline-block;margin-top:10px;font-weight:700;color:var(--accent-dark,var(--accent))}
a.teaser-card:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
ol.toc{margin:8px 0 0;padding-left:1.2em}
ol.toc li{margin:.25em 0}
ol.toc a{color:var(--accent-dark,var(--accent))}
.block-download .dl-row{margin:8px 0 0}
.block-download .dl{display:inline-flex;align-items:center;gap:10px;border:2px solid var(--accent);border-radius:12px;padding:12px 18px;text-decoration:none;color:var(--accent-dark,var(--accent));font-weight:700}
.block-download .dl:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
.block-download .dl svg{flex:0 0 auto}
/* ── Item 259: an empty section's placeholder on the builder's canvas (never published) ── */
.block-empty .empty-box{border:2px dashed var(--line,#ccc);border-radius:14px;padding:28px 20px;text-align:center;color:var(--soft)}
.block-empty .empty-name{font-weight:700;color:var(--ink);margin:0 0 6px}
.block-empty .empty-note{margin:0;font-size:.95rem}
/* ── Item 260: real buttons and fields take the page's font and lose the browser's own border. A
   template's own .btn or form.card rule still wins (a class beats a tag), so a template that gives
   its buttons a border keeps it. Text fields stay 16px or more, so an iPhone never zooms on a tap. ── */
button,input,select,textarea{font:inherit;color:inherit}
button{border:0;background:none;cursor:pointer}
input:not([type=checkbox]):not([type=radio]):not([type=file]),select,textarea{font-size:max(16px,1em)}
.nl-form .nl-row input,.presence-form input:not([type=checkbox]):not([type=radio]):not([type=file]),.presence-form select,.presence-form textarea,.bk-date{padding:12px;border:1px solid var(--line,#ddd);border-radius:var(--radius,var(--field-radius,10px));background:var(--card,#fff);color:var(--ink,inherit)}
.nl-form .nl-row input:focus-visible,.presence-form input:focus-visible,.presence-form select:focus-visible,.presence-form textarea:focus-visible,.bk-date:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:1px}
/* ── Phase BK · native booking widget (first-party stepper) ── */
.booking-widget{max-width:560px;margin-top:8px}
.bk-intro{color:var(--soft);margin:0 0 12px}
.bk-step{font-weight:700;margin:0 0 10px}
.bk-msg{color:var(--soft)}
.bk-services{display:grid;gap:10px}
.bk-service{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;width:100%;border:1px solid var(--line);border-radius:12px;background:var(--card,#fff);color:inherit;padding:12px 16px;cursor:pointer}
.bk-service:hover{border-color:var(--accent)}
.bk-service:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
.bk-svc-name{font-weight:700}
.bk-svc-meta{color:var(--soft);font-size:.9rem}
.bk-svc-desc{color:var(--soft);font-size:.9rem;margin-top:2px}
.bk-back{background:none;border:none;color:var(--accent-dark,var(--accent));font-weight:700;cursor:pointer;padding:0 0 10px}
.bk-date{width:100%;max-width:240px;padding:12px;border:1px solid var(--line);border-radius:var(--radius,var(--field-radius,10px))}
.bk-slots{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
.bk-slot{border:1px solid var(--line);border-radius:10px;background:var(--card,#fff);color:inherit;padding:10px 8px;cursor:pointer;font-weight:600}
.bk-slot:hover{border-color:var(--accent)}
.bk-slot:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
.bk-form{display:grid;gap:12px}
.bk-field{display:flex;flex-direction:column;gap:4px;font-weight:600}
.bk-field input,.bk-field textarea{width:100%;padding:12px;border:1px solid var(--line);border-radius:var(--radius,var(--field-radius,10px));background:var(--card,#fff);color:var(--ink,inherit);font:inherit}
.bk-field textarea{min-height:80px}
.bk-hint{font-size:.88rem;color:var(--soft,#555);margin:0}
.bk-hp{position:absolute;left:-9999px;height:1px;overflow:hidden}
.bk-summary{background:var(--wash,#f5f5f5);border-radius:10px;padding:10px 14px;font-weight:600;margin:0}
.bk-submit{justify-self:start}
.bk-err{color:#b42318;margin:0;min-height:1em}
.bk-why{border-left:3px solid #b42318;padding-left:10px;font-weight:400}
.bk-done{text-align:center;padding:14px 0}
.bk-done-ic{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:50%;background:var(--accent);color:#fff;font-size:1.5rem;margin:0 auto 8px}
.bk-done-msg{font-weight:600;margin:0 0 12px}
/* ── Phase T-STYLE · curated per-section style options (owner picks; never raw CSS) ── */
/* background: 'tinted' = a brand-derived, contrast-safe wash; 'plain' = clears the
   auto-alternate band. .block.<class> ties the (0,2,0) specificity of .block.alt and
   wins by source order (BLOCK_CSS is appended after the template's .block.alt rule). */
.block.block--bg-tint{background:${TINT_FALLBACK}}
@supports (background:color-mix(in srgb,red,#fff)){.block.block--bg-tint{background:var(--block-tint,color-mix(in srgb,var(--accent) 8%,var(--paper,#f7f7f5)))}}
.block.block--bg-plain{background:none;border-top:0;border-bottom:0}
/* bold bands — a strong accent or dark section with light words throughout, whatever
   its sections draw. Every element words sit in takes the band's words (the :is() list,
   a form's red required mark among them); every word drawn in the site's grey follows
   them, as --soft only ever colours words; the few coloured more specifically are named
   here. A box with a fill of its own (review cards, the Cards section, a spotlight, area
   pills, the booking steps) takes a darker shade of the band, outlined, so its words read
   at least as well as the band's own; a template whose boxes are darker than its bands
   keeps them (--band-box, Slate). .card keeps its faint white fill. A card-style call to
   action is drawn in the band, on a plain section. Chrome over a photo keeps its own
   white. Buttons and step numbers: BAND above.
   tests/presence/accent_band_test.mjs and band_words_test.mjs */
.block.block--bg-accent{background:${BAND};color:#fff;--soft:currentColor}
.block.block--bg-dark{background:#1a1622;color:#f2eef8;--soft:currentColor}
${onBands(':is(h1,h2,h3,h4,h5,h6,p,li,dt,dd,figcaption,blockquote,strong,em,small,cite,time,span,label,legend,caption,th,td,summary,.nm,.pr,.ds,.stat-v,.stat-l,.bk-back)')}{color:inherit}
${onBands('.rw-quote-body', '.v-quotes')},${onBands('.pl-price', '.v-list')},${onBands('.acc-item summary::after')}{color:inherit}
${BAND_TAB_ON}{color:inherit;border-bottom-color:currentColor}
${onBands('.tab-strip')}{border-bottom-color:rgba(255,255,255,.3)}
${onBands('a:not(.btn)')}{color:#fff;text-decoration:underline}
${onBands('a.teaser-card')}{text-decoration:none}
.block.block--bg-accent .btn{background:#fff;color:${BAND};border-color:#fff}
.block.block--bg-dark .btn{background:${BAND};color:#fff;border-color:${BAND}}
.block.block--bg-accent ol.process li::before,.block.block--bg-accent .bk-done-ic{background:#fff;color:${BAND}}
.block.block--bg-dark ol.process li::before,.block.block--bg-dark .bk-done-ic{background:${BAND};color:#fff}
${onBands('.card')}{background:rgba(255,255,255,.10);border-color:rgba(255,255,255,.22)}
${onBands(':is(.rw-card,.sp-inner,.teaser-card,.bk-service,.bk-slot)')}{background:var(--band-box,rgba(0,0,0,.08));border-color:rgba(255,255,255,.22)}
${onBands('ul.areas li')},${onBands('.bk-summary')}{background:var(--band-box,rgba(0,0,0,.08));box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}
.block.block-cta.v-card.block--bg-accent .cta-inner{background:var(--band-box,${BAND});border-color:transparent}
.block.block-cta.v-card.block--bg-dark .cta-inner{background:var(--band-box,#1a1622);border-color:transparent}
${onBands(':is(.ba-lab,.v-play)')}{color:#fff}
/* review Dec 13, 25 #6: a feature's line icon and a progress bar are drawn in the band's words, the bar's
   track as a faint white: in the plain accent they were the band's own colour, all but invisible */
${onBands('.svc-ic-line')}{color:inherit}
${onBands('.pgb-fill')}{background:currentColor}
${onBands('.pgb-track')}{background:rgba(255,255,255,.22)}
/* builder item 981: the ring round what the keyboard is on. Each design draws it in --dds-ring, its accent on the
   page; a ground of another colour names its own here, the colour of its words (the slideshow's dots are drawn
   that way too), and everything inside follows it. The zoomed photo's screen is dark. */
.block.block--bg-accent,.block.block--bg-photo.veil-dark,.lb{--dds-ring:#fff}
.block.block--bg-dark{--dds-ring:#f2eef8}
.block.block--bg-photo.veil-light{--dds-ring:#1a1622}
.block-carousel .cr-nav :focus-visible{outline-color:var(--dds-ring,var(--accent))}
/* item 292: a photo behind the section, under a dark veil (light words, as on the dark band) or a light one
   (the page's own ink). The photo is the section's first child, cropped to the band around its focal point. */
.block.block--bg-photo{position:relative;isolation:isolate;overflow:hidden;border-top:0;border-bottom:0;background:#1a1622}
.block--bg-photo>.bg-photo{position:absolute;inset:0;z-index:-2}
.block--bg-photo>.bg-photo picture,.block--bg-photo>.bg-photo img{width:100%;height:100%;object-fit:cover;display:block}
.block.block--bg-photo::before{content:"";position:absolute;inset:0;z-index:-1;background:rgba(12,10,16,.58)}
.block.block--bg-photo.veil-dark{color:#fff;--soft:currentColor}
.block.block--bg-photo.veil-light{background:#f4f2ee}
.block.block--bg-photo.veil-light::before{background:rgba(255,255,255,.76)}
.block.block--bg-photo.veil-dark .btn{background:#fff;color:#1a1622;border-color:#fff}
.block.block--bg-photo.veil-dark .btn.ghost,.block.block--bg-photo.veil-dark .btn-outline{background:transparent;color:#fff;border-color:#fff}
.block.block--bg-photo .sp-inner,.block.block-cta.v-card.block--bg-photo .cta-inner{background:rgba(0,0,0,.28);border-color:rgba(255,255,255,.25);backdrop-filter:blur(2px)}
.block.block--bg-photo.veil-light .sp-inner,.block.block-cta.v-card.block--bg-photo.veil-light .cta-inner{background:rgba(255,255,255,.7);border-color:rgba(0,0,0,.08)}
/* spacing: vertical padding, honouring the site's --spacing-scale like .block does */
.block--space-tight{padding-top:calc(28px * var(--spacing-scale,1));padding-bottom:calc(28px * var(--spacing-scale,1))}
.block--space-roomy{padding-top:calc(84px * var(--spacing-scale,1));padding-bottom:calc(84px * var(--spacing-scale,1))}
/* width: Full width (review Dec 13, 25 #8). The section reaches the page's edges: its photos, gallery,
   columns, cards and tables run nearly edge to edge (a gutter, so nothing touches the screen), and its
   heading and words keep a measure at least as wide as a Normal section's on every template (the
   widest template's page is 1,120 px). It once capped everything at 1,000 px, narrower than Normal on
   six of the eight templates. */
.block--full{max-width:none;padding-left:0;padding-right:0}
.block--full>*{max-width:1120px;margin-left:auto;margin-right:auto;padding-left:24px;padding-right:24px}
.block--full>:is(.gallery,.carousel,.cols,.cards,.card-grid,.svc-grid,.rw-grid,.table-wrap,.it-row,.ba-pair,.partners){max-width:none;padding-left:clamp(16px,3vw,40px);padding-right:clamp(16px,3vw,40px)}
/* responsive visibility — hide a section on one device class */
@media(max-width:620px){.block--hide-mobile{display:none!important}}
@media(min-width:621px){.block--hide-desktop{display:none!important}}
/* align: center the section's heading + short text; structured content (grids,
   lists, tables, prose bodies) stays left-aligned so it never turns ragged.
   Builder item 867: --mark-l and --mark-r go with every rule that turns a section's
   words: the line or dots four looks draw by a heading take their sides from them. */
.block--align-center{text-align:center;--mark-l:auto;--mark-r:auto}
.block--align-center .svc-grid,.block--align-center .cards,.block--align-center .card-grid,.block--align-center .cols,.block--align-center .accordion,.block--align-center .prose,.block--align-center ul,.block--align-center ol,.block--align-center table,.block--align-center .it-row{text-align:left}
.block--align-center .btn-row,.block--align-center .cta-inner{justify-content:center}
/* item 225: a shaped bottom edge (EDGE_CSS above) */
${EDGE_CSS}
.block-titleonly .title-sub{color:var(--soft);font-size:1.05rem;margin-top:6px;max-width:60ch}
.block-linklist ul.linklist{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:2px}
.block-linklist ul.linklist li{margin:0}
.block-linklist ul.linklist a{display:inline-block;padding:8px 0;color:var(--accent-dark,var(--accent));text-decoration:none;border-bottom:1px solid transparent}
.block-linklist ul.linklist a:hover{border-bottom-color:var(--accent)}
.block-table .table-wrap{overflow-x:auto;margin-top:12px;-webkit-overflow-scrolling:touch}
/* builder item 966: a word or a price in a cell stays whole, so a table too wide for a phone scrolls in its own box, where
   it used to squeeze "$120" into "$12" over "0" (its section's words may break anywhere) */
table.site-table{border-collapse:collapse;width:100%;min-width:min(100%,480px);font-size:.97rem;overflow-wrap:break-word}
/* while a wide table has more to its right, that edge fades: a cut between two columns would hide that there are others. Once
   the last is in view, and in a table that fits, nothing fades; nor does it round the keyboard's ring, which a mask would hide */
@supports (animation-timeline:scroll()){.block-table .table-wrap{mask:linear-gradient(90deg,#000,transparent) 100%/0 100% no-repeat,linear-gradient(#000,#000) 0/100% 100% no-repeat;animation:tw-more linear both;animation-timeline:scroll(self inline)}.block-table .table-wrap:focus-visible{mask:none}}
@keyframes tw-more{from{mask-size:40px 100%,calc(100% - 40px) 100%}}
table.site-table th,table.site-table td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top}
table.site-table thead th{font-weight:700;color:var(--ink);border-bottom:2px solid var(--line)}
table.site-table tbody tr:last-child td{border-bottom:none}
.block-spotlight .sp-inner{padding:28px 26px;border-radius:16px;background:var(--wash,rgba(0,0,0,.04));border:1px solid var(--line);text-align:center;max-width:760px;margin:0 auto}
.block-spotlight .sp-eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:.78rem;font-weight:700;color:var(--accent-dark,var(--accent));margin:0 0 8px}
.block-spotlight h2{margin:0}
.block-spotlight .sp-body{margin-top:10px;color:var(--soft)}
.block-spotlight .sp-cta{margin-top:18px}
/* ── Wave-1 G4 · per-block STYLE VARIANTS (Adobe Style System, curated). Classes
   are enumerated in BLOCK_VARIANTS; a block with no variant gets NO class, so none
   of these rules can touch a default section. Token-driven (--accent/--line/--wash/
   --ink/--soft/--font-display), so every variant stays on-brand on all templates. */
/* CTA 'card' — boxed + centered. .block.block-cta.v-card (0,3,0) outranks the
   template's .block.alt band; BLOCK_CSS is appended after it, same trick as
   .block--bg-plain. */
.block.block-cta.v-card{background:none;border-top:0;border-bottom:0}
.block-cta.v-card .cta-inner{flex-direction:column;text-align:center;gap:16px;background:var(--wash,rgba(0,0,0,.04));border:1px solid var(--line);border-radius:16px;padding:36px 28px;max-width:640px;margin:0 auto}
/* Gallery 'masonry' — CSS columns; images keep their natural heights (no crop). */
.block-gallery.v-masonry .gallery{display:block;columns:3 220px;column-gap:12px}
.block-gallery.v-masonry .gallery .ga{break-inside:avoid;margin:0 0 12px}
.block-gallery.v-masonry .gallery .ga img{aspect-ratio:auto;height:auto}
/* Gallery 'filmstrip' — one horizontal, swipe/keyboard-scrollable row. */
.block-gallery.v-filmstrip .gallery{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch;padding-bottom:6px}
.block-gallery.v-filmstrip .gallery .ga{flex:0 0 auto;width:min(70vw,320px);scroll-snap-align:start}
/* Accordion 'two-column' — an open Q&A grid (answers always visible, zero JS). */
.block-accordion.v-two-column .qa-grid{display:grid;grid-template-columns:1fr;gap:22px 36px;margin-top:8px}
@media(min-width:620px){.block-accordion.v-two-column .qa-grid{grid-template-columns:1fr 1fr}}
.block-accordion.v-two-column .qa-q{margin:0 0 6px;font-size:1.02rem}
.block-accordion.v-two-column .qa-item .prose{color:var(--soft);max-width:none}
/* Pricing 'list' — atelier-style rows: name, a quiet dotted rule, price. */
.block-pricing.v-list .price-list{margin-top:8px;max-width:720px}
.block-pricing.v-list .pl-row{padding:14px 0;border-bottom:1px solid var(--line)}
.block-pricing.v-list .pl-row:last-child{border-bottom:none}
.block-pricing.v-list .pl-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 12px}
/* builder item 968: a name is as wide as its longest word, then takes the room there is; a price with none left goes under it */
.block-pricing :is(.pl-name,.pm-name){flex:99999 1 auto;width:min-content;min-width:0;max-width:max-content;overflow-wrap:break-word}
.block-pricing :is(.pl-price,.pm-price){margin-left:auto;text-align:right}
.block-pricing.v-list .pl-name{font-weight:700}
.block-pricing.v-list .pl-rule{flex:1;border-bottom:1px dotted var(--line);align-self:center;min-width:24px}
.block-pricing.v-list .pl-price{font-weight:700;color:var(--accent-dark,var(--accent))}
.block-pricing.v-list .pl-feats{margin:6px 0 0;color:var(--soft);font-size:.92rem}
/* Reviews wall 'quotes' — large, centered pull-quotes in the display face. */
.block-reviews-wall.v-quotes .rw-quotes{max-width:720px;margin:18px auto 0;display:flex;flex-direction:column;gap:36px}
.block-reviews-wall.v-quotes .rw-quote{margin:0;text-align:center}
.block-reviews-wall.v-quotes .rw-quote .rw-stars{margin:0 0 10px;letter-spacing:3px}
.block-reviews-wall.v-quotes .rw-quote-body{margin:0;border:0;padding:0;font-family:var(--font-display,Georgia,'Times New Roman',serif);font-size:1.3rem;line-height:1.55;font-style:italic;color:var(--ink)}
.block-reviews-wall.v-quotes .rw-quote-body p{margin:0}
.block-reviews-wall.v-quotes .rw-quote-author{margin-top:12px;font-weight:700;font-size:.92rem;display:inline-flex;align-items:baseline;gap:10px}
.block-reviews-wall.v-quotes .rw-reply{text-align:left;max-width:480px;margin-left:auto;margin-right:auto}
/* Reviews wall 'strip' — the same cards in one compact scrolling band. */
.block-reviews-wall.v-strip .rw-strip{display:flex;gap:14px;overflow-x:auto;margin-top:18px;padding-bottom:6px;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch}
.block-reviews-wall.v-strip .rw-card{flex:0 0 auto;width:min(78vw,300px);scroll-snap-align:start}
/* ── Wave-2 G18 · gallery tap-to-zoom lightbox — the CSS :target technique, ZERO
   JS (platform law: blocks emit no scripts). Additive .v-zoom composes with any
   gallery layout (grid/masonry/filmstrip). The overlay is position:fixed with its
   OWN deliberate scrim/ink (same posture as .v-play/.ba-lab overlay chrome) so it
   reads identically on all 8 template families; interactive states use the brand
   --accent token. HONEST LIMIT: no JS means no Escape-key close and no focus trap
   — mitigations: a large (48px) labelled close pill, first in the overlay's tab
   order, plus the entire backdrop is a close link. Motion only under
   prefers-reduced-motion:no-preference. */
.block-gallery.v-zoom .ga-zoom{display:block;color:inherit;text-decoration:none;cursor:zoom-in;border-radius:10px}
.block-gallery.v-zoom .ga-zoom:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:3px}
.lb{display:none;position:fixed;inset:0;z-index:9999;margin:0;padding:20px;background:rgba(12,10,16,.93);flex-direction:column;align-items:center;justify-content:center}
.lb:target{display:flex}
.lb-bg{position:absolute;inset:0;cursor:zoom-out}
.lb-frame{position:relative;display:flex;align-items:center;justify-content:center;max-width:min(1600px,100%)}
.lb-frame picture,.lb-frame img{display:block;max-width:100%;max-height:76vh}
.lb-frame img{width:auto;height:auto;object-fit:contain;border-radius:8px}
.lb-cap{position:relative;margin-top:14px;color:#fff;text-align:center;font-size:.95rem;max-width:70ch}
.lb-count{position:relative;margin-top:8px;color:rgba(255,255,255,.72);font-size:.8rem;letter-spacing:.08em}
.lb-close{position:absolute;top:16px;right:16px;display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:10px 20px;border-radius:999px;background:rgba(255,255,255,.16);color:#fff;font-weight:700;font-size:1rem;text-decoration:none}
.lb-close:hover{background:rgba(255,255,255,.3)}
.lb-prev,.lb-next{position:absolute;top:50%;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.16);color:#fff;font-size:1.7rem;line-height:1;text-decoration:none}
.lb-prev{left:14px}.lb-next{right:14px}
.lb-prev:hover,.lb-next:hover{background:rgba(255,255,255,.3)}
.lb a:focus-visible{outline:3px solid var(--dds-ring,var(--accent));outline-offset:2px}
@media(max-width:640px){.lb{padding:12px}.lb-close{top:10px;right:10px}.lb-prev{left:6px}.lb-next{right:6px}}
@media(prefers-reduced-motion:no-preference){.lb:target .lb-frame{animation:lb-zoom .16s ease-out}}
@keyframes lb-zoom{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:none}}
/* ── G27 · per-element style overrides (docs/design/per-element-overrides-design.md).
   HYBRID: the owner's unbounded values (validated 6-hex only) arrive as scoped
   custom properties in the section's style attribute (--ov-ink/--ov-bg/--ov-accent/
   --ov-accent-dark); every RULE below is static and enumerated, so per-block styling
   lives entirely in the HTML and content changes never touch this CSS again. A block
   with no style gets NO ov-* class, so none of these rules can reach a default
   section. These colors deliberately override contrast-by-construction (Eric's G27
   reversal) — recorded + warned (styleContrastWarnings), never hard-blocked. */
/* text: the forced-inheritance list the accent/dark bands began with, so the owner's
   ink governs the section's text — which is exactly the pair the contrast warning
   checked. (The bands' list has since grown: labels, spans, the site's grey.)
   .block.ov-ink (0,2,0) sits after the band rules, so an explicit text pick wins over
   a band's forced light text. */
.block.ov-ink{color:var(--ov-ink)}
.block.ov-ink :is(h1,h2,h3,h4,h5,p,li,dt,dd,figcaption,blockquote,strong,em,.nm,.pr,.ds,.stat-v,.stat-l,summary){color:inherit}
/* background: .block.ov-bg ties .block.alt's (0,2,0) and wins by source order (the
   .block--bg-plain trick); border resets match block--bg-plain. Never stacks with a
   look band — validateBlocks drops look.background when style.bg_color arrives. */
.block.ov-bg{background:var(--ov-bg);border-top:0;border-bottom:0}
/* item 981: the section names its ring for its own background or accent (styleVars). A box inside it may keep a fill
   of the design's (a form's card) or not, by the design, so the ring in one is white with near-black round it: one shows */
${['.block.ov-bg', '.block.block--bg-accent.ov-accent', '.block.block--bg-photo.veil-light'].map((s) => `${s} :is(.card,.sp-inner,.iw-card,.cta-inner) :focus-visible`).join(',')}{outline-color:#fff;box-shadow:0 0 0 2px #1a1622,0 0 0 6px #1a1622}
/* accent: re-map the token vocabulary INSIDE the section. Everything a block renders
   reads var(--accent)/var(--accent-dark,…) — buttons, links, stars, process counters,
   progress fills, icons — so one remap restyles them all, identically
   across all 8 template families. Custom properties inherit downward, which is the
   point; a NESTED styled section always sets-or-resets its own --ov-* inline, so an
   inner override never leaks out and an outer one is cleanly shadowed. The accent
   band's colour follows too, so a template's deeper band (Slate's --accent-band) gives
   way to the owner's pick on an accent section, as the darker accent always did. */
.block.ov-accent{--accent:var(--ov-accent);--accent-dark:var(--ov-accent-dark,var(--ov-accent));--accent-band:var(--ov-accent-dark,var(--ov-accent))}
/* font: a pick between the site's TWO faces only (the font_display/font_body token
   slots). Fallback stacks follow the .rw-quote-body precedent: the token when set,
   a face-appropriate system stack when not. The :is() list out-ranks the templates'
   own heading/.nm face rules (0,3,0 vs 0,2,0). */
.block.ov-font-display,.block.ov-font-display :is(h1,h2,h3,h4,h5,h6,.nm){font-family:var(--font-display,Georgia,'Times New Roman',serif)}
.block.ov-font-body,.block.ov-font-body :is(h1,h2,h3,h4,h5,h6,.nm){font-family:var(--font-body,system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif)}
/* size: three enumerated steps (one down, one/two up), FLOORED — the down step can
   never take body copy below ~15px (the freeform-canvas §6 floor posture). Headings
   re-scale in em so the whole section steps together (template headings are
   rem-sized and would otherwise ignore the section's base step). */
.block.ov-size-s{font-size:max(.92em,.95rem)}
.block.ov-size-l{font-size:1.15em}
.block.ov-size-xl{font-size:1.35em}
.block.ov-size-s h2,.block.ov-size-l h2,.block.ov-size-xl h2{font-size:1.5em}
.block.ov-size-s h3,.block.ov-size-l h3,.block.ov-size-xl h3{font-size:1.15em}
/* align: supersedes look.align's single 'center' by specificity + source order
   ((0,2,0) after .block--align-center's (0,1,0)); the SAME guarded child-reset keeps
   structured content (grids, lists, tables, prose bodies) left-aligned so it never
   turns ragged; button rows follow the chosen edge. */
.block.ov-align-left{text-align:left;--mark-l:0;--mark-r:0}
.block.ov-align-center{text-align:center;--mark-l:auto;--mark-r:auto}
.block.ov-align-right{text-align:right;--mark-l:auto;--mark-r:0}
.block.ov-align-center .svc-grid,.block.ov-align-center .cards,.block.ov-align-center .card-grid,.block.ov-align-center .cols,.block.ov-align-center .accordion,.block.ov-align-center .prose,.block.ov-align-center ul,.block.ov-align-center ol,.block.ov-align-center table,.block.ov-align-center .it-row,.block.ov-align-right .svc-grid,.block.ov-align-right .cards,.block.ov-align-right .card-grid,.block.ov-align-right .cols,.block.ov-align-right .accordion,.block.ov-align-right .prose,.block.ov-align-right ul,.block.ov-align-right ol,.block.ov-align-right table,.block.ov-align-right .it-row{text-align:left}
.block.ov-align-center .btn-row,.block.ov-align-center .cta-inner{justify-content:center}
.block.ov-align-left .btn-row,.block.ov-align-left .cta-inner{justify-content:flex-start}
.block.ov-align-right .btn-row,.block.ov-align-right .cta-inner{justify-content:flex-end}
/* ── G25 reversal · freeform canvas (docs/design/freeform-canvas-design.md §4-6).
   One stored layout, two deterministic renders, ZERO JS. ≥621px: the canvas is a
   fenced position:relative box with an enumerated aspect-ratio preset; each
   element is absolutely positioned by its validated, quantized, numbers-only
   inline percentages and scales linearly with viewport width. ≤620px (the block
   layer's phone boundary): ONE static rule flips the canvas to flow — elements
   stack in DOM order, which validation guarantees is (y,x) reading order. The
   flip's width/height need !important to beat the element's inline style (the
   block--hide-mobile posture); left/top/z-index go inert once position:static.
   Text steps are clamp()ed with hard floors — nothing the owner does can render
   body copy below ~15px. Token-driven; no new colors, no external anything. */
.ff-canvas{position:relative;margin-top:6px}
.ff-aspect-banner{aspect-ratio:3/1}
.ff-aspect-standard{aspect-ratio:2/1}
.ff-aspect-tall{aspect-ratio:4/3}
.ff-el{position:absolute;margin:0;min-width:0;min-height:0}
.ff-text{font-size:clamp(1rem,2vw,1.2rem);line-height:1.4;overflow:hidden}
.ff-text.ff-size-s{font-size:clamp(.95rem,1.6vw,1.05rem)}
.ff-text.ff-size-l{font-size:clamp(1.2rem,3vw,1.7rem)}
.ff-text.ff-size-xl{font-size:clamp(1.5rem,4.2vw,2.4rem)}
.ff-align-center{text-align:center}
.ff-align-right{text-align:right}
.ff-image picture,.ff-image img{display:block;width:100%;height:100%}
.ff-image img{object-fit:cover;border-radius:10px}
a.ff-el.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center}
@media(max-width:620px){.ff-canvas{aspect-ratio:auto}.ff-canvas .ff-el{position:static;width:auto!important;height:auto!important;margin:12px 0}.ff-canvas .ff-image img{height:auto}.ff-canvas .ff-hide-phone{display:none!important}}
/* item 57 · the Blocks section: its blocks stack in one column, in reading order, on every
   screen. The column is 820px, 620px when Narrow, the page's width when Wide; the section's
   colour theme, spacing and line-up are the usual section looks. */
.block-stack .stk{max-width:820px}
.block-stack.stk-narrow .stk{max-width:620px}
.block-stack.stk-wide .stk{max-width:none}
.block-stack.block--align-center .stk,.block-stack.ov-align-center .stk{margin-left:auto;margin-right:auto}
.block-stack.ov-align-right .stk{margin-left:auto}
.stk>.stk-b{margin-top:0;margin-bottom:0}
.stk>.stk-b+.stk-b{margin-top:var(--stk-gap,22px)}
.block-stack.stk-gap-tight{--stk-gap:10px}
.block-stack.stk-gap-roomy{--stk-gap:40px}
.block-stack.block--align-center .stk-b,.block-stack.block--align-center .stk-b.prose{text-align:center}
.stk .stk-al{text-align:left}.stk .stk-ac{text-align:center}.stk .stk-ar{text-align:right}
.stk h3.stk-h{font-size:1.35rem}.stk h4.stk-h{font-size:1.1rem}
.stk-text{max-width:68ch}
.stk-text.stk-lg{font-size:1.15rem;line-height:1.55}
.block-stack.block--align-center .stk-text,.stk .stk-text.stk-ac{margin-left:auto;margin-right:auto}
.stk .stk-text.stk-ar{margin-left:auto}
.stk-img{margin-left:0;margin-right:0}
.stk-img img{width:100%;height:auto;border-radius:12px;display:block}
.stk-img figcaption{font-size:.9rem;color:var(--soft);margin-top:6px}
.stk-img .img-link{display:block;text-decoration:none;color:inherit}
.stk-img.stk-ws{max-width:320px}.stk-img.stk-wm{max-width:520px}
.block-stack.block--align-center .stk-img,.stk .stk-img.stk-ac{margin-left:auto;margin-right:auto}
.stk .stk-img.stk-ar{margin-left:auto}
.stk-btns{display:flex;flex-wrap:wrap;gap:12px}
.block-stack.block--align-center .stk-btns,.stk .stk-btns.stk-ac{justify-content:center}
.stk .stk-btns.stk-al{justify-content:flex-start}.stk .stk-btns.stk-ar{justify-content:flex-end}
.stk-video .v-link,.stk-video .vid-frame{margin-top:0}
.stk-video .v-poster img{height:auto}
.stk-space-s{height:12px}.stk-space-m{height:32px}.stk-space-l{height:72px}
.stk-hr{border:0;border-top:1px solid var(--line);height:0;width:100%}
.stk-hr.stk-short{width:96px}
.block-stack.block--align-center .stk-hr.stk-short,.stk .stk-hr.stk-short.stk-ac{margin-left:auto;margin-right:auto}
.stk .stk-hr.stk-short.stk-ar{margin-left:auto}
.stk-map .map-img img{width:100%;height:auto;border-radius:12px;display:block}
.block-stack.block--align-center .stk-form .presence-form,.stk .stk-form.stk-ac .presence-form{margin-left:auto;margin-right:auto;text-align:left}
@media(max-width:620px){.stk-hide-m{display:none!important}}`;

// ── Item 329 · the bold section designs Eric picked in Figma (section C) ──
// Their rules live apart from BLOCK_CSS, so no stylesheet drawn before them changes by a byte: a
// published site gets them through sectionStyles (only the rules its pages' classes can use, and
// every rule here needs a class only these designs draw), and the builder's canvas gets them all
// (lib/render.ts renderSnapshot, allSectionStyles), as it keeps every section style. The site's own
// fonts and colours throughout (--accent, --ink, --soft, --line, --card, --wash, --font-display);
// each stacks on a phone (760px and up draws the wide layout). On the accent and dark bands every
// word follows the band (BLOCK_CSS's forced inheritance), and what these rules colour is named
// below so it follows too (tests/presence/band_words_test.mjs reads them on every template).
const DS_PLUS = 'linear-gradient(currentColor,currentColor) center/100% 2px no-repeat';
export const DESIGN_CSS = `/* IW-A 'overlap': the photo runs off the page's edge, a card with the words over it. The section
   spans the page (its box of words is the .wrap inside), so the photo can reach the edge; overflow-x
   clips the half a scrollbar the 50vw sum can overshoot by, and leaves a shaped edge below alone. */
.block.block-imgtext.v-overlap{overflow-x:clip}
.block-imgtext.v-overlap .iw-over{display:flex;flex-direction:column;margin-top:6px}
.block-imgtext.v-overlap .iw-media{margin:0 calc(50% - 50vw)}
.block-imgtext.v-overlap .iw-pic img{display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover}
.block-imgtext.v-overlap .iw-card{position:relative;z-index:1;margin:-56px 8px 0;padding:28px 24px;border-radius:var(--radius,14px);background:var(--card,#fff);color:var(--ink);box-shadow:0 18px 48px rgba(16,12,8,.16)}
.block-imgtext.v-overlap .iw-solo .iw-card{margin:0 auto;max-width:640px}
.block-imgtext.v-overlap .iw-card h2{margin:0 0 14px;font-size:clamp(1.5rem,2.6vw,2.3rem);line-height:1.12}
.block-imgtext.v-overlap .iw-cta{margin:20px 0 0}
@media(min-width:760px){.block-imgtext.v-overlap .iw-over{flex-direction:row;align-items:center}.block-imgtext.v-overlap .iw-over.it-right{flex-direction:row-reverse}.block-imgtext.v-overlap .iw-media{flex:0 0 auto;width:calc(8% + 50vw);margin:0 0 0 calc(50% - 50vw)}.block-imgtext.v-overlap .it-right .iw-media{margin:0 calc(50% - 50vw) 0 0}.block-imgtext.v-overlap .iw-pic img{aspect-ratio:auto;height:clamp(340px,42vw,620px)}.block-imgtext.v-overlap .iw-card{flex:0 0 50%;margin:0 0 0 -8%;padding:clamp(28px,4vw,56px)}.block-imgtext.v-overlap .it-right .iw-card{margin:0 -8% 0 0}.block-imgtext.v-overlap .iw-solo .iw-card{flex:0 1 640px;margin:0 auto}}
/* IW-C 'frame': the photo on an offset block of the accent colour, the words beside it, led by a big number */
.block-imgtext.v-frame .iw-frame{display:grid;gap:36px;align-items:center;margin-top:6px}
.block-imgtext.v-frame .iw-media{position:relative;padding:0 20px 20px 0}
.block-imgtext.v-frame .iw-media::before{content:"";position:absolute;left:20px;top:20px;right:0;bottom:0;border-radius:var(--radius,6px);background:var(--accent)}
.block-imgtext.v-frame .it-right .iw-media{padding:0 0 20px 20px}
.block-imgtext.v-frame .it-right .iw-media::before{left:0;right:20px}
.block-imgtext.v-frame .iw-pic{position:relative}
.block-imgtext.v-frame .iw-pic img{display:block;width:100%;height:auto;aspect-ratio:7/8;object-fit:cover;border-radius:var(--radius,6px)}
.block-imgtext.v-frame .iw-num{display:flex;align-items:center;gap:16px;margin:0 0 18px}
.block-imgtext.v-frame .iw-big{flex:0 0 auto;font-family:var(--font-display,inherit);font-size:clamp(3.2rem,7vw,5.5rem);font-weight:700;line-height:.9;letter-spacing:-.02em;color:var(--accent-dark,var(--accent))}
.block-imgtext.v-frame .iw-lbl{max-width:14em;line-height:1.35}
.block-imgtext.v-frame .iw-words h2{margin:0 0 14px;font-size:clamp(1.5rem,2.6vw,2.3rem);line-height:1.12}
.block-imgtext.v-frame .iw-body{color:var(--soft)}
.block-imgtext.v-frame .iw-cta{margin:14px 0 0}
.block-imgtext.v-frame .iw-link{display:inline-flex;align-items:center;gap:.4em;min-height:44px;font-weight:700;color:var(--accent-dark,var(--accent));text-decoration:none}
.block-imgtext.v-frame .iw-link:hover{text-decoration:underline}
@media(min-width:760px){.block-imgtext.v-frame .iw-frame{grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:40px 72px}.block-imgtext.v-frame .iw-frame.it-right{grid-template-columns:minmax(0,6fr) minmax(0,5fr)}.block-imgtext.v-frame .it-right .iw-media{order:2}.block-imgtext.v-frame .iw-media{padding:0 40px 40px 0}.block-imgtext.v-frame .iw-media::before{left:40px;top:40px}.block-imgtext.v-frame .it-right .iw-media{padding:0 0 40px 40px}.block-imgtext.v-frame .it-right .iw-media::before{left:0;right:40px}.block-imgtext.v-frame .iw-frame.iw-solo{grid-template-columns:minmax(0,1fr)}}
.block-imgtext:is(.v-overlap,.v-frame) .iw-body>*{margin:0 0 .8em}
.block-imgtext:is(.v-overlap,.v-frame) .iw-body>:last-child{margin-bottom:0}
/* F-A 'numbered': columns numbered 01, 02, 03 under thick rules */
.block-features.v-numbered .fn-list{list-style:none;margin:10px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:36px 48px}
.block-features.v-numbered .fn-item{margin:0;padding-top:22px;border-top:4px solid}
.block-features.v-numbered .fn-t{margin:0 0 8px;font-size:1.3rem;line-height:1.25}
.block-features.v-numbered .fn-num{display:block;margin-bottom:12px;font-size:2.3rem;line-height:1;color:var(--accent-dark,var(--accent))}
.block-features.v-numbered .fn-d{margin:0;color:var(--soft);line-height:1.55}
/* F-B 'tiles': line icons in tiles; the design's own colour theme is the dark band, where each icon is a light
   tint of the accent: at 30% accent it reads on its disc whatever the accent (black reads 5.3:1; 40% read 4.25:1) */
.block-features.v-tiles .ft-grid{list-style:none;margin:10px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px}
.block-features.v-tiles .ft-tile{margin:0;padding:26px 24px;border:1px solid var(--line,rgba(0,0,0,.1));border-radius:var(--radius,12px);background:var(--card,#fff)}
.block-features.v-tiles .ft-ic{display:flex;align-items:center;justify-content:center;width:56px;height:56px;margin:0 0 16px;border-radius:50%;background:var(--wash,rgba(0,0,0,.05));color:var(--accent-dark,var(--accent));font-size:1.5rem;line-height:1}
.block-features.v-tiles .ft-ic svg{display:block;width:28px;height:28px}
.block-features.v-tiles .ft-t{margin:0 0 6px;font-size:1.15rem;line-height:1.3}
.block-features.v-tiles .ft-d{margin:0;color:var(--soft);font-size:.95rem;line-height:1.55}
.block.block-features.v-tiles.block--bg-dark .ft-tile{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.12)}
.block.block-features.v-tiles.block--bg-dark .ft-ic{background:rgba(255,255,255,.1);color:#fff}
@supports (color:color-mix(in srgb,red,#fff)){.block.block-features.v-tiles.block--bg-dark .ft-ic{color:color-mix(in srgb,var(--accent) 30%,#fff)}}
.block.block-features.v-tiles.block--bg-accent .ft-tile{background:var(--band-box,rgba(0,0,0,.08));border-color:rgba(255,255,255,.22)}
.block.block-features.v-tiles.block--bg-accent .ft-ic{background:rgba(255,255,255,.14);color:inherit}
/* PR-A 'menu' and PR-B 'plans' centre their heading, and the little rule some templates draw by it */
.block-pricing:is(.v-menu,.v-plans) h2{text-align:center;--mark-l:auto;--mark-r:auto}
/* PR-A 'menu': a printed price list, dotted lines between each name and its price */
.block-pricing.v-menu .pm-cols{display:grid;gap:0 64px;max-width:560px;margin:14px auto 0}
.block-pricing.v-menu .pm-cols.pm-two{max-width:none}
.block-pricing.v-menu .pm-col{list-style:none;margin:0;padding:6px 0 0;border-top:2px solid}
.block-pricing.v-menu .pm-row{margin:0;padding:10px 0}
.block-pricing.v-menu .pm-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 10px}
.block-pricing.v-menu .pm-name{font-size:1.05rem}
.block-pricing.v-menu .pm-dots{flex:1 1 24px;min-width:24px;border-bottom:2px dotted var(--line,rgba(0,0,0,.25));transform:translateY(-.3em)}
.block-pricing.v-menu .pm-price{font-family:var(--font-display,inherit);font-size:1.15rem;font-weight:700}
.block-pricing.v-menu .pm-note{display:block;margin-top:2px;color:var(--soft);font-size:.9rem}
@media(min-width:760px){.block-pricing.v-menu .pm-two{grid-template-columns:1fr 1fr}}
@media(max-width:759px){.block-pricing.v-menu .pm-two .pm-col+.pm-col{border-top:0;padding-top:0}}
/* PR-B 'plans': plan cards, one raised in the accent colour with a "Most popular" badge */
.block-pricing.v-plans .pp-grid{list-style:none;margin:20px 0 0;padding:0;display:grid;gap:20px}
.block-pricing.v-plans .pp-card{margin:0;padding:30px 28px;border-radius:calc(var(--radius,12px) + 6px);background:var(--wash,rgba(0,0,0,.04));color:var(--ink)}
.block-pricing.v-plans .pp-on{background:${BAND};color:#fff;box-shadow:0 22px 48px rgba(0,0,0,.18)}
.block-pricing.v-plans .pp-on :is(h3,p,li,span){color:inherit}
.block-pricing.v-plans .pp-badge{display:inline-block;margin:0 0 14px;padding:5px 12px;border-radius:999px;background:#fff;color:${BAND};font-size:.75rem;font-weight:700;letter-spacing:.08em;line-height:1.4;text-transform:uppercase}
.block-pricing.v-plans .pp-on .pp-badge{color:${BAND}}
.block-pricing.v-plans .pp-name{margin:0;font-size:1.3rem;line-height:1.25}
.block-pricing.v-plans .pp-price{margin:10px 0 0;line-height:1.1}
.block-pricing.v-plans .pp-big{font-family:var(--font-display,inherit);font-size:clamp(2.2rem,4vw,3.2rem);font-weight:800;letter-spacing:-.02em}
.block-pricing.v-plans .pp-per{font-size:.95rem}
.block-pricing.v-plans .pp-word{font-size:1.3rem;font-weight:700}
.block-pricing.v-plans .pp-feats{list-style:none;margin:18px 0 0;padding:0}
.block-pricing.v-plans .pp-feats li{position:relative;margin:8px 0 0;padding-left:26px;line-height:1.45}
.block-pricing.v-plans .pp-feats li::before{content:"";position:absolute;left:3px;top:.4em;width:10px;height:5px;border:solid var(--accent-dark,var(--accent));border-width:0 0 2px 2px;transform:rotate(-45deg)}
.block-pricing.v-plans .pp-on .pp-feats li::before{border-color:currentColor}
@media(min-width:760px){.block-pricing.v-plans .pp-grid{grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:24px;margin-top:48px}.block-pricing.v-plans .pp-on{margin:-24px 0;padding-top:40px;padding-bottom:40px}}
/* Q-A 'side': the heading and a short line on the left, the questions on the right */
.block-accordion.v-side .qs-grid{display:grid;gap:20px 64px}
.block-accordion.v-side .qs-head h2{margin:0;font-size:clamp(1.5rem,2.6vw,2.2rem);line-height:1.15}
.block-accordion.v-side .qs-intro{margin:14px 0 0;max-width:40ch;color:var(--soft)}
.block-accordion.v-side .qs-list{border-top:1px solid var(--line,rgba(0,0,0,.12))}
.block-accordion.v-side .qs-item{border-bottom:1px solid var(--line,rgba(0,0,0,.12))}
.block-accordion.v-side .qs-item summary{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:44px;padding:14px 0;cursor:pointer;list-style:none;font-family:var(--font-display,inherit);font-weight:700;font-size:1.08rem;line-height:1.35}
.block-accordion.v-side .qs-item summary::-webkit-details-marker{display:none}
.block-accordion.v-side .qs-item summary::after{content:"";flex:0 0 14px;height:14px;background:${DS_PLUS},linear-gradient(currentColor,currentColor) center/2px 100% no-repeat;color:var(--accent-dark,var(--accent))}
.block-accordion.v-side .qs-item[open] summary::after{background:${DS_PLUS}}
.block-accordion.v-side .qs-item summary:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}
.block-accordion.v-side .qs-item .prose{padding:0 0 18px;color:var(--soft)}
@media(min-width:760px){.block-accordion.v-side .qs-grid{grid-template-columns:minmax(0,5fr) minmax(0,7fr);align-items:start}}
/* Q-B 'numbered': numbered questions, the answers showing, in two columns; its own theme is the tinted band */
.block-accordion.v-numbered .qn-grid{list-style:none;margin:24px 0 0;padding:0}
.block-accordion.v-numbered .qn-item{position:relative;margin:0 0 30px;padding-left:3.4rem;break-inside:avoid}
.block-accordion.v-numbered .qn-item:last-child{margin-bottom:0}
.block-accordion.v-numbered .qn-q{margin:0 0 6px;font-size:1.2rem;line-height:1.3}
.block-accordion.v-numbered .qn-num{position:absolute;left:0;top:-.08em;font-size:1.8rem;line-height:1;color:var(--accent-dark,var(--accent))}
.block-accordion.v-numbered .qn-item .prose{color:var(--soft);max-width:none}
@media(min-width:760px){.block-accordion.v-numbered .qn-grid{columns:2;column-gap:64px}.block-accordion.v-numbered .qn-item:last-child{margin-bottom:30px}}
/* on the accent and dark bands: the colours above follow the band's words */
${onBands('.iw-card', '.v-overlap')}{background:var(--band-box,rgba(0,0,0,.08));color:inherit;box-shadow:none;outline:1px solid rgba(255,255,255,.22)}
${onBands('.iw-media::before', '.v-frame')}{background:rgba(255,255,255,.22)}
${onBands('.iw-big', '.v-frame')},${onBands('.fn-num', '.v-numbered')},${onBands('.qn-num', '.v-numbered')},${onBands('.qs-item summary::after', '.v-side')}{color:inherit}
${onBands('.pp-card', '.v-plans')}{background:var(--band-box,rgba(0,0,0,.08));color:inherit;box-shadow:inset 0 0 0 1px rgba(255,255,255,.22)}
${onBands('.pp-feats li::before', '.v-plans')}{border-color:currentColor}
.block.block-pricing.v-plans.block--bg-dark .pp-card{background:rgba(255,255,255,.06)}
.block.block-pricing.v-plans.block--bg-dark .pp-card.pp-on,.block.block-pricing.v-plans.block--bg-photo.veil-dark .pp-card.pp-on{background:${BAND};color:#fff;box-shadow:0 22px 48px rgba(0,0,0,.3)}
.block.block-pricing.v-plans.block--bg-accent .pp-card.pp-on{background:#fff;color:${BAND};box-shadow:0 22px 48px rgba(0,0,0,.2)}
.block.block-pricing.v-plans.block--bg-accent .pp-on .pp-badge{background:${BAND};color:#fff}`;

// Item 298: the gallery's zoom view and the carousel script live in lib/site_block_scripts.ts (a file that
// imports nothing, so the browser spec that presses them reaches only it); the shell appends it.
import { BLOCK_JS } from './site_block_scripts.ts';
export { BLOCK_JS };

// ── Item 106 · a site ships only the section styles it uses ──
// BLOCK_CSS is read once into its rules. A site keeps a rule when one of its selectors can
// match: every class the selector needs is one the site's pages carry, in their markup or in
// a script's words (the booking widget builds its steps in the browser). Classes inside
// :not(), :nth-of-type() and the like are not needed; a :where()/:is() list of plain classes
// needs one of them. A kept rule keeps only the selectors that can match, an @media or
// @supports group stays when a rule inside it does, and @keyframes when a kept rule names it.
// Nothing moves, so the rules that stay meet each other in the order every site had before.
type CssNode = { sel: string[]; body: string } | { at: string; kids: CssNode[] } | { frames: string; text: string };
const listParts = (s: string): string[] => {
  const out: string[] = []; let d = 0, cur = '';
  for (const c of s) { if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; if (!d && c === ',') { out.push(cur.trim()); cur = ''; } else cur += c; }
  out.push(cur.trim());
  return out.filter(Boolean);
};
function cssNodes(css: string): CssNode[] {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (from: number, to: number): CssNode[] => {
    const out: CssNode[] = [];
    for (let i = from; i < to;) {
      const open = s.indexOf('{', i);
      if (open < 0 || open >= to) break;
      let d = 1, j = open + 1;
      while (j < to && d) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
      const head = s.slice(i, open).trim(), inner = s.slice(open + 1, j - 1);
      if (/^@keyframes\s/.test(head)) out.push({ frames: head.split(/\s+/)[1], text: `${head}{${inner}}` });
      else if (head.startsWith('@')) out.push({ at: head, kids: walk(open + 1, j - 1) });
      else out.push({ sel: listParts(head), body: inner });
      i = j;
    }
    return out;
  };
  return walk(0, s.length);
}
/** The classes a selector needs: all of `all`, and one of each `any` list. */
function selectorNeeds(sel: string): { all: string[]; any: string[][] } {
  const all: string[] = [], any: string[][] = [];
  for (let i = 0; i < sel.length;) {
    const c = sel[i];
    if (c === '[') { const j = sel.indexOf(']', i); i = j < 0 ? sel.length : j + 1; continue; }
    if (c === '(') {
      let d = 1, j = i + 1;
      while (j < sel.length && d) { if (sel[j] === '(') d++; else if (sel[j] === ')') d--; j++; }
      const items = listParts(sel.slice(i + 1, j - 1));
      if (/:(?:is|where)$/.test(sel.slice(0, i)) && items.every((x) => /^\.-?[_a-zA-Z][\w-]*$/.test(x))) any.push(items.map((x) => x.slice(1)));
      i = j; continue;
    }
    const m = c === '.' ? /^\.(-?[_a-zA-Z][\w-]*)/.exec(sel.slice(i)) : null;
    if (m) { all.push(m[1]); i += m[0].length; continue; }
    i++;
  }
  return { all, any };
}
const BLOCK_NODES = cssNodes(BLOCK_CSS);
// Item 329: the designs' rules come after BLOCK_CSS's, chosen the same way. Every one needs a class
// only those designs draw, so a site without them keeps exactly the stylesheet it had.
const SECTION_NODES = [...BLOCK_NODES, ...cssNodes(DESIGN_CSS), ...cssNodes(GOOGLE_WALL_CSS)];   // builder item 545: the Google part's few rules, each needing a class only it draws
const NEEDS = new Map<string, { all: string[]; any: string[][] }>();
const canMatch = (sel: string, classes: ReadonlySet<string>): boolean => {
  let n = NEEDS.get(sel);
  if (!n) NEEDS.set(sel, n = selectorNeeds(sel));
  return n.all.every((c) => classes.has(c)) && n.any.every((g) => g.some((c) => classes.has(c)));
};

/** The section styles a site with these classes can use: BLOCK_CSS's rules then DESIGN_CSS's, in
 *  order, less every selector that can't match and every group left empty. Pure and deterministic. */
export function sectionStyles(classes: ReadonlySet<string>): string {
  const draw = (n: CssNode, named: string | null): string => {
    if ('sel' in n) { const s = n.sel.filter((x) => canMatch(x, classes)); return s.length ? `${s.join(',')}{${n.body}}` : ''; }
    if ('at' in n) { const k = n.kids.map((x) => draw(x, named)).join(''); return k ? `${n.at}{${k}}` : ''; }
    return named !== null && named.includes(n.frames) ? n.text : '';
  };
  const named = SECTION_NODES.map((n) => draw(n, null)).join('');   // the rules alone, to see which @keyframes they name
  return SECTION_NODES.map((n) => draw(n, named)).filter(Boolean).join('\n');
}

/** Every class a page carries: its class attributes, and the words of its scripts (a script
 *  that builds part of the page names the classes it gives them). Adds to `into`. */
export function pageClasses(html: string, into: Set<string> = new Set()): Set<string> {
  for (const m of html.matchAll(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) for (const c of (m[1] ?? m[2]).split(/\s+/)) if (c) into.add(c);
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) for (const w of m[1].match(/[\w-]+/g) || []) into.add(w);
  // builder item 471: the booking widget's script is a file of its own, loaded near its section; the classes
  // it gives the steps count here as an inline script's did, so their rules stay in the site's stylesheet
  if (html.includes('<div class="booking-widget" data-book=')) for (const w of BOOKING_JS.match(/[\w-]+/g) || []) into.add(w);
  // builder item 958: a slideshow's arrows and dots are made by the site's own script file, on every site, so the
  // names it gives them count beside a slideshow only
  if (into.has('cr-track')) for (const w of BLOCK_JS.match(/\bcr-\w+/g) || []) into.add(w);
  return into;
}
