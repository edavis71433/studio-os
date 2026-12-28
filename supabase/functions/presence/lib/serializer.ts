// ── Snapshot serializer — the ONE way draft state becomes render input ──────
// Preview serializes in memory; publish persists the same object to
// presence_snapshots. There is no second serialization path, ever.
//
// Reads canonical draft rows (service role — full view incl. hidden rows it
// must EXCLUDE), builds the exact SnapshotContent shape the renderer contract
// consumes, computes the media manifest (deterministic output paths per
// variant), and stamps contract/template versions + timestamp.
import { NAV_MAX, PAGES_MAX } from './site_limits.ts';   // builder items 527 and 1245: the pages of its own a site holds, and its menu
import { normalizePopup } from './popup.ts';
import { normalizeBubble } from './message_bubble.ts';
import { normalizeTools } from './outside_tools.ts';   // builder item 554
import { normalizeOwnFonts } from './own_fonts.ts';   // builder item 554
import { jumpTarget } from './section_links.ts';
import { svc, mustRows } from './db.ts';
import { tableMissing } from './table_missing.ts';
import { isImageMime } from './media.ts';
import type { Snapshot, SnapshotContent, MediaRef, TemplateManifest, SnapshotDevLayer, SiteBlock } from './render_types.ts';
import { RESERVED_NAMES } from './reserved_store.ts';
import { heldQuestions, type HeldQuestion } from './forms.ts';   // builder item 1242
import { sectionTitle } from './section_words.ts';
import type { OffSection } from './section_changes.ts';   // builder item 857
import { placeMapFor, placeMapAddress } from './place_map_core.ts';   // builder item 749 (the small pure part)
import { validateThemeTokens, sanitizeDevCss, sanitizeDevHtml } from './devmode.ts';
import { validateBlocksWithMap, resolveBlockMediaTracked, renderSiteBlocks, REALIZED_BLOCK_TYPES, wordsCut, type BlockResolveExtras, type MediaRefFn } from './site_blocks.ts';
import { siteZone } from './content_window.ts';   // builder item 851
import { esc, attr, safeHref } from './markdown.ts';
import { linkedRefIds, resolveLinkedBlocksTracked } from './linked_sections.ts';
import { RESERVED_PAGE_SLUGS } from './page_ops.ts';
import { pageShowFields, type PageShow } from './page_access.ts';
import { aggregateApproved, shapeReviewsForDisplay } from './reviews.ts';
import { normalizeTags } from './search_index.ts';
import { UUID_RE as SHARE_UUID_RE, UUID_PATTERN } from './uuid.ts';
import { draftSettingsOf, type DraftSettings } from './draft_settings.ts';
import { normalizeAuthors, normalizeCategories, postExtras, type PostAuthor, type PostCategory } from './blog.ts';
import { secondLocationContent } from './second_location.ts';
import { photoMark } from './photo_files.ts';
import { normalizeFooterColumns } from './footer_columns.ts';   // builder item 622
import { forwardsInForce, pageAddresses } from './forwards.ts';   // builder item 963
import { siteVocab } from './industry_vocab.ts';

export const CONTENT_CONTRACT_VERSION = 1;

export interface MediaRow { id: string; storage_path: string; alt_text: string; mime?: string | null; width: number | null; height: number | null; focal_x?: number | null; focal_y?: number | null }

// deterministic variant output path: /img/<fnv(storage_path)>-<width><mark>.<format>, where the
// mark names how the file was made (lib/photo_files.ts: '.v2' since Nov 30 2026, nothing before)
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h = (h ^ s.charCodeAt(i)) >>> 0; h = (h * 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/** The image formats we publish, in ascending preference (browser picks the first
 *  it supports, WebP is the universal fallback). AVIF sits alongside WebP at the
 *  SAME widths — self-hosted variants only, so the render can offer both. The
 *  `original` pseudo-format means "deploy the raw object unchanged" — used for
 *  NON-image files (a PDF download), which have no image transform. */
export type VariantFormat = 'webp' | 'avif' | 'original';
export function variantPath(storagePath: string, width: number, format: VariantFormat = 'webp'): string {
  return `/img/${fnv(storagePath)}-${width}${photoMark()}.${format}`;
}
// DL-FILES: the deterministic served path for a NON-image original (e.g. a PDF the
// owner offers via a Download block). Same fnv(storage_path) keying as variantPath,
// so the render, the manifest, and the deploy all agree on ONE stable path. Served
// verbatim from the deploy — Netlify sets the content-type from the extension.
const ORIGINAL_EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export function originalPath(storagePath: string, mime: string): string {
  const dot = storagePath.lastIndexOf('.');
  const tail = dot >= 0 ? storagePath.slice(dot + 1) : '';
  const ext = ORIGINAL_EXT[mime] || (tail && !tail.includes('/') ? tail : 'bin');
  return `/files/${fnv(storagePath)}.${ext}`;
}

export interface MediaManifestEntry {
  media_id: string;
  storage_path: string;
  variants: Array<{ name: string; width: number; format: VariantFormat; output_path: string }>;
}

function manifestEntry(m: MediaRow, manifest: TemplateManifest, withOriginal = false): MediaManifestEntry {
  // DL-FILES: a NON-image file (a PDF Download) is deployed as its ORIGINAL, byte
  // for byte — NEVER image-transformed (that would fail the deploy). Images keep
  // the exact same variant manifest as before, so their output is byte-identical.
  if (!isImageMime(String(m.mime ?? ''))) {
    return {
      media_id: m.id, storage_path: m.storage_path,
      variants: [{ name: 'original', width: 0, format: 'original' as VariantFormat, output_path: originalPath(m.storage_path, String(m.mime ?? '')) }],
    };
  }
  return {
    media_id: m.id, storage_path: m.storage_path,
    // Emit BOTH formats at every width: WebP (universal) + AVIF (smaller, modern).
    // The render offers both via <picture>; fetchVariants generates both files.
    variants: [...Object.entries(manifest.image_variants).flatMap(([name, v]) => ([
      { name, width: v.width, format: 'webp' as VariantFormat, output_path: variantPath(m.storage_path, v.width, 'webp') },
      { name: `${name}_avif`, width: v.width, format: 'avif' as VariantFormat, output_path: variantPath(m.storage_path, v.width, 'avif') },
    ])),
    // builder item 760: a photo a Download section offers goes up as uploaded too
    ...(withOriginal ? [{ name: 'original', width: 0, format: 'original' as VariantFormat, output_path: originalPath(m.storage_path, String(m.mime ?? '')) }] : [])],
  };
}

/** Did the owner set this photo's focus point? Both parts, each a number. Pure. */
const setNumber = (v: unknown) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const hasFocal = (m: MediaRow) => setNumber(m.focal_x) && setNumber(m.focal_y);

function toRef(m: MediaRow | undefined, manifest: TemplateManifest, withOriginal = false): MediaRef | null {
  if (!m) return null;
  // DL-FILES: a NON-image file (a PDF document) has no image transform — it carries
  // no `variants` and instead points at its ORIGINAL, deployed verbatim. Images are
  // byte-identical to before (variants only, no `original`). This is what lets a
  // Download block's PDF actually serve, and stops the publish from trying to
  // image-transform a document (which fails the whole deploy).
  const isImg = isImageMime(String(m.mime ?? ''));
  const variants: Record<string, string> = {};
  if (isImg) for (const [name, v] of Object.entries(manifest.image_variants)) variants[name] = variantPath(m.storage_path, v.width);
  return {
    alt: m.alt_text, variants, width: m.width ?? undefined, height: m.height ?? undefined,
    ...(isImg && !withOriginal ? {} : { original: originalPath(m.storage_path, String(m.mime ?? '')) }),   // item 760: a Download's photo too
    // Phase CP-2: focal point (0-100 %) — consumed wherever a template crops. Only when the
    // owner set one: a column never set is null, and Number(null) is 0, which cropped every
    // such photo from its top-left corner (Dec 13 review, 02 #2). None means the middle.
    ...(hasFocal(m) ? { focal: { x: Math.min(100, Math.max(0, Number(m.focal_x))), y: Math.min(100, Math.max(0, Number(m.focal_y))) } } : {}),
  };
}

/** Media rows → the ref() a snapshot uses and the manifest of what it used, the same pair
 *  buildSnapshot makes. For a post published on its own (lib/post_publish.ts). Pure. */
export function mediaResolver(media: MediaRow[], manifest: TemplateManifest): { ref: (id: string | null | undefined) => MediaRef | null; used: () => MediaManifestEntry[] } {
  const byId = new Map<string, MediaRow>(media.map((m) => [String(m.id).toLowerCase(), m]));
  const seen = new Set<string>(), originals = new Set<string>();
  const ref = (id: string | null | undefined, opts?: { original?: boolean }): MediaRef | null => {
    const m = id ? byId.get(String(id).toLowerCase()) : undefined;
    if (m) { seen.add(String(m.id).toLowerCase()); if (opts?.original) originals.add(String(m.id).toLowerCase()); }
    return toRef(m, manifest, !!opts?.original);
  };
  return { ref, used: () => [...seen].sort().map((id) => manifestEntry(byId.get(id)!, manifest, originals.has(id))) };
}

/** Build the sanitized dev layer from the raw row, or null when there's nothing
 *  to apply — so the snapshot omits it entirely (byte-identical to no-dev). Pure. */
export function buildDevLayer(row: { theme_tokens?: unknown; custom_css?: unknown; custom_html?: unknown } | undefined): SnapshotDevLayer | null {
  if (!row) return null;
  const theme_tokens = validateThemeTokens(row.theme_tokens).tokens;
  const custom_css = sanitizeDevCss(String(row.custom_css ?? ''));
  const custom_html = sanitizeDevHtml(String(row.custom_html ?? ''));
  if (Object.keys(theme_tokens).length === 0 && !custom_css.trim() && !custom_html.trim()) return null;
  return { theme_tokens, custom_css, custom_html };
}

// G13: the ONE resolve pipeline, provenance-tracked — `blocks` is byte-identical
// to resolveBlockMedia(validateBlocks(resolveLinkedBlocks(raw))) (proven by the
// tracked variants' pins), and `src[j]` is the RAW stored-list index final block
// j came from, composed across all three steps (linked-resolve, validate drops,
// media/reviews drops). The render stamps it as data-dds-src, so the canvas'
// index join can never diverge from what actually rendered. PURE — every read
// arrives through the arguments (`lookup`: library payload by id, `ref`: media,
// `extras`: approved reviews) — and EXPORTED (review follow-up) so the stamp
// gate drives THIS function, not a re-implementation that could stay green
// while the real composition drifts.
export function composeBlocks(
  raw: unknown[],
  lookup: (id: string) => unknown,
  ref: MediaRefFn,
  extras?: BlockResolveExtras,
  keepEmpty = false,
): { blocks: SiteBlock[]; src: number[]; cut: number[]; off: OffSection[]; held: Array<HeldQuestion & { at: number }> } {
  const r1 = resolveLinkedBlocksTracked(raw, lookup);
  const vm = validateBlocksWithMap(r1.blocks);
  const m = resolveBlockMediaTracked(vm.blocks, ref, extras);
  const blocks = m.blocks, src = m.src.map((i) => r1.src[vm.map[i].src_index]);
  // builder item 667: the stored sections whose words the check cut, for the publish check to name
  const cut = vm.blocks.flatMap((b, i) => (wordsCut(r1.blocks[vm.map[i].src_index], b) ? [r1.src[vm.map[i].src_index]] : []));
  // builder item 1242: the questions a form leaves out because they aren't finished, for the publish check to name
  const held = r1.blocks.flatMap((b, i) => heldQuestions(b).map((q) => ({ at: r1.src[i], ...q })));
  // builder item 857: the stored sections that draw nothing as the site stands (a map with no address to show, a
  // gallery with no photos), so the publish check can say one stopped showing, not that it was removed
  const off = (Array.isArray(raw) ? raw : []).flatMap((row, i): OffSection[] => {
    if (src.includes(i)) return [];
    const at = r1.src.indexOf(i), b = at >= 0 ? r1.blocks[at] : row, title = sectionTitle(b).slice(0, 80);
    const type = String((b as { type?: unknown } | null)?.type || '');
    return type ? [{ type, ...(title ? { title } : {}) }] : [];
  });
  if (!keepEmpty) return { blocks, src, cut, off, held };
  // Item 259: for the builder's canvas only, a section that validation or the photo step
  // dropped because it has nothing to show yet comes back as a placeholder in its place, with
  // its stored index, so the owner sees it, finds it in Layers and can fill it in.
  const kept = new Set(src);
  const rows = blocks.map((b, i) => ({ b, i: src[i] }));
  r1.blocks.forEach((rb, j) => {
    const at = r1.src[j];
    if (kept.has(at)) return;
    const type = rb && typeof rb === 'object' ? String((rb as { type?: unknown }).type || '') : '';
    if (!type || !(REALIZED_BLOCK_TYPES as readonly string[]).includes(type) || type === 'toc' || type === 'divider') return;
    const title = String((rb as { title?: unknown }).title || '').trim().slice(0, 80);
    rows.push({ b: { type: 'empty', of: type, ...(title ? { title } : {}) } as SiteBlock, i: at });
  });
  rows.sort((x, y) => x.i - y.i);
  return { blocks: rows.map((r) => r.b), src: rows.map((r) => r.i), cut, off, held };
}

// Wave-1 G7: per-page SHARE image — the owner stores a media ID in
// page_seo[key].share_image; the snapshot must carry a RESOLVED site-relative
// variant path (through the ONE ref() pipeline, so it lands in the media
// manifest and gets variants like every other image). A page_seo with no
// share_image passes through UNTOUCHED — byte-identical snapshots for every
// existing site. An unknown/deleted media id is dropped (never a broken og:).
type PageSeoMap = NonNullable<NonNullable<SnapshotContent['settings']>['page_seo']>;
function resolvePageSeoShare(rawPageSeo: unknown, ref: (id: string | null | undefined) => MediaRef | null): PageSeoMap {
  const raw = (rawPageSeo && typeof rawPageSeo === 'object' && !Array.isArray(rawPageSeo)) ? rawPageSeo as Record<string, unknown> : {};
  const hasShareImage = Object.values(raw).some((v) => !!v && typeof v === 'object' && (v as { share_image?: unknown }).share_image);
  if (!hasShareImage) return raw as PageSeoMap;   // byte-identical passthrough (the common case)
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => {
    const entry = (v && typeof v === 'object') ? v as Record<string, unknown> : null;
    if (!entry || !entry.share_image) return [k, v];
    const out = { ...entry };
    const id = String(entry.share_image);
    const m = SHARE_UUID_RE.test(id) ? ref(id) : null;
    const path = m?.variants?.w1600 || m?.variants?.w800 || Object.values(m?.variants ?? {})[0];
    if (path) out.share_image = path; else delete out.share_image;
    return [k, out];
  })) as PageSeoMap;
}

// The ONE list of what a draft is read from: each table, and its read for one site. They
// all go at once; the library rows its linked sections name, and the photos the draft
// names (readDraftPhotos), are read after them.
const DRAFT_READS: Record<string, (siteId: string) => string> = {
  presence_identity: (s) => `presence_identity?site_id=eq.${s}&limit=1`,
  presence_locations: (s) => `presence_locations?site_id=eq.${s}&order=created_at.asc`,
  // builder item 740: the services in the editor's order (order, then created, then id); the site keeps it for a tie
  presence_offerings: (s) => `presence_offerings?site_id=eq.${s}&deleted_at=is.null&is_visible=is.true&order=sort_order.asc,created_at.asc,id.asc`,
  presence_testimonials: (s) => `presence_testimonials?site_id=eq.${s}&deleted_at=is.null&is_visible=is.true&order=sort_order.asc,created_at.asc`,
  presence_faqs: (s) => `presence_faqs?site_id=eq.${s}&deleted_at=is.null&is_visible=is.true&order=sort_order.asc,created_at.asc`,
  presence_posts: (s) => `presence_posts?site_id=eq.${s}&deleted_at=is.null&status=eq.published&order=published_at.desc`,
  presence_redirects: (s) => `presence_redirects?site_id=eq.${s}&order=from_path.asc&select=from_path,to_path,created_at`,
  presence_settings: (s) => `presence_settings?site_id=eq.${s}&limit=1`,
  // builder item 749: the note of the map drawn of the main address (lib/place_map.ts), only that row
  presence_sales_templates: (s) => `presence_sales_templates?site_id=eq.${s}&kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.placeMap)}&deleted_at=is.null&select=id,name,body&order=updated_at.desc&limit=1`,
  presence_dev_customizations: (s) => `presence_dev_customizations?site_id=eq.${s}&select=theme_tokens,custom_css,custom_html&limit=1`,
  // Phase RV: approved reviews ONLY — baked into the reviews_wall block so the render
  // is pure and the schema.org is honest. Deploy-order-tolerant: pre-0101 this table
  // is absent → q() returns [] → no reviews_wall renders (nothing fabricated).
  presence_reviews: (s) => `presence_reviews?site_id=eq.${s}&status=eq.approved&order=approved_at.desc,created_at.desc&select=reviewer_name,rating,body,owner_reply,status,approved_at,created_at&limit=500`,
  // Builder item 545: whether the owner has ticked any Google reviews to show, and nothing more. Their
  // words are never part of a draft, a version or a published page (lib/google_wall.ts). Before
  // migration 0531 the table is absent, q() returns [], and the wall is as it was.
  presence_google_reviews: (s) => `presence_google_reviews?site_id=eq.${s}&select=id&limit=1`,
};

/** Every table a draft is built from. */
export const DRAFT_TABLES: readonly string[] = [...Object.keys(DRAFT_READS), 'presence_media', 'presence_content_library'];

// ── Round eight (Dec 13 review, L08 #1): a failed read stops the draft ─────────────────────
// Each read used to give "no rows" for any answer that wasn't a list, so one refused read (a
// statement time-out, a busy 503) built a snapshot with no sections, no pages, no menu or no
// photos, and a publish put it live. Now the read stops with ReadFailed (lib/db.ts) and the
// publish or preview answers "try again". Only these two may read as none, and only when the
// database says the table isn't there yet: their migrations (0101, 0531) can land after the code.
const MAY_BE_MISSING = new Set(['presence_reviews', 'presence_google_reviews']);
async function draftRead(path: string): Promise<any[]> {
  const table = path.split('?')[0];
  const r = await svc(path);
  if (!r.ok && MAY_BE_MISSING.has(table) && tableMissing(r)) return [];
  return mustRows(r, `the draft's ${table.replace('presence_', '').replace(/_/g, ' ')}`);
}

// ── Item 208 (review file 06, finding 81): only the photos the draft names ────────
// The draft used to read every live file of the site, with no order. Past the 1,000 rows
// one read returns, a photo the site used could be left out of a publish, and which one
// changed from one publish to the next. Every place a draft names a photo (a section, a
// menu item, a post and the photos in its text, the logo, a page's share image, an
// author) holds its id, so the ids are taken from the other rows and only those are read.
export const MEDIA_COLS = 'id,storage_path,alt_text,mime,width,height,focal_x,focal_y';
const UUID_ALL = new RegExp(UUID_PATTERN, 'gi');
/** At most this many ids in one read, so the address stays well under the gateway's limit. */
export const MEDIA_IDS_PER_READ = 100;

/** The ids a draft's rows could name a photo by: every id written anywhere in them, less
 *  the rows' own ids and the site's. More than the photos (a section's own id, a person),
 *  never fewer; the read keeps only the site's live files among them. Pure. */
export function mediaIdsIn(rows: DraftRows, siteId: string): string[] {
  const own = new Set<string>([String(siteId).toLowerCase()]);
  const found = new Set<string>();
  for (const [table, list] of Object.entries(rows)) {
    if (table === 'presence_media' || !Array.isArray(list)) continue;
    for (const row of list) {
      if (row && typeof row === 'object' && typeof row.id === 'string') own.add(row.id.toLowerCase());
      for (const id of JSON.stringify(row ?? null).match(UUID_ALL) || []) found.add(id.toLowerCase());
    }
  }
  return [...found].filter((id) => !own.has(id)).sort();
}

/** Read the site's live files with these ids, a few reads side by side. */
export async function readMediaByIds(siteId: string, ids: string[], cols = MEDIA_COLS): Promise<any[]> {
  if (!ids.length) return [];
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += MEDIA_IDS_PER_READ) parts.push(ids.slice(i, i + MEDIA_IDS_PER_READ));
  // a refused read stops it (round eight): "none of these photos" would drop each from the site
  const read = await Promise.all(parts.map((p) => draftRead(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&id=in.(${p.join(',')})&select=${cols}`)));
  return read.flat();
}

// The saved sections are read beside the photos, so the ids are taken in two parts: the
// draft's other rows, then the library rows. A read is compared with an earlier one the same way.
const LIBRARY = 'presence_content_library';
const libraryIdsIn = (rows: DraftRows, siteId: string) => mediaIdsIn({ [LIBRARY]: rows[LIBRARY] || [] }, siteId);
const askedIn = (rows: DraftRows, siteId: string) => new Set([...mediaIdsIn({ ...rows, [LIBRARY]: [] }, siteId), ...libraryIdsIn(rows, siteId)]);

/** The photos the draft's rows other than the library name: all read again when `fresh`;
 *  otherwise `prev`'s, with any id `prev` didn't name read and added. `asked`: every id
 *  looked up, for the library's to be compared with. */
async function readDraftPhotos(siteId: string, rows: DraftRows, prev: DraftRows | undefined, fresh: boolean): Promise<{ photos: any[]; asked: Set<string> }> {
  const ids = mediaIdsIn({ ...rows, [LIBRARY]: [] }, siteId);
  if (fresh || !prev || !Array.isArray(prev.presence_media)) return { photos: await readMediaByIds(siteId, ids), asked: new Set(ids) };
  const asked = askedIn(prev, siteId);
  const more = ids.filter((id) => !asked.has(id));
  for (const id of more) asked.add(id);
  return { photos: more.length ? [...prev.presence_media, ...await readMediaByIds(siteId, more)] : prev.presence_media, asked };
}
/** A draft's rows, by table (DRAFT_TABLES). */
export type DraftRows = Record<string, any[]>;

// Multi-page: owner-created pages carry their own block arrays. Collect linked
// refs across the home page AND every custom page so one library query resolves
// them all (a linked section can appear on any page).
function linkedIdsIn(settings: any): string[] {
  const all: unknown[] = Array.isArray(settings.blocks) ? settings.blocks.slice() : [];
  for (const p of Array.isArray(settings.pages) ? settings.pages : []) if (Array.isArray(p?.blocks)) all.push(...p.blocks);
  return linkedRefIds(all);
}

/** Read a site's draft rows. Given `prev`, an earlier read, and `only`, read just the
 *  tables in `only` again and keep the rest of `prev`. The library rows follow the
 *  sections that link to them, so they're read again with the settings, or when the
 *  library itself was written. The photos follow every row that names one (item 208):
 *  read again when the files were written, and otherwise only an id not named before. */
export async function readDraftRows(siteId: string, prev?: DraftRows, only?: ReadonlySet<string>): Promise<DraftRows> {
  const q = draftRead;   // a refused read stops the whole read, and `prev` is left as it was
  const again = (table: string) => !prev || !only || only.has(table);
  const tables = Object.keys(DRAFT_READS).filter(again);
  const read = await Promise.all(tables.map((t) => q(DRAFT_READS[t](siteId))));
  const rows: DraftRows = { ...prev };
  tables.forEach((t, i) => { rows[t] = read[i]; });
  const libraryAgain = again('presence_settings') || again('presence_content_library');
  const refIds = libraryAgain ? linkedIdsIn(rows.presence_settings[0] || {}) : [];
  // the library and the photos named so far go side by side; a linked section's own photos
  // are in its library row, so any of those not read yet follow it
  const [lib, { photos, asked }] = await Promise.all([
    // CL-LINK: no links → no query, byte-identical to before.
    libraryAgain ? (refIds.length ? q(`presence_content_library?site_id=eq.${siteId}&id=in.(${refIds.join(',')})&select=id,payload`) : Promise.resolve([])) : Promise.resolve(rows.presence_content_library ?? []),
    readDraftPhotos(siteId, rows, prev, again('presence_media')),
  ]);
  rows.presence_content_library = lib;
  rows.presence_media = photos;
  const more = libraryIdsIn(rows, siteId).filter((id) => !asked.has(id));
  if (more.length) rows.presence_media = [...photos, ...await readMediaByIds(siteId, more)];
  return rows;
}

export async function serializeDraft(siteId: string, manifest: TemplateManifest, opts: { templateSlug: string; templateVersion: string; now: string; keepEmpty?: boolean }): Promise<{ snapshot: Snapshot; mediaManifest: MediaManifestEntry[]; draftSettings: DraftSettings }> {
  return buildSnapshot(await readDraftRows(siteId), manifest, opts);
}

/** Builder item 529 (0645): the footer's own line and links and the privacy page's own words and page, as
 *  saved (the save checked them, lib/footer_words.ts, which drawing loads to check again), only when set. Pure. */
export function ownFooterWords(s: Record<string, any>) {
  const t = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const links = (Array.isArray(s.footer_links) ? s.footer_links : []).filter((l: any) => l && typeof l === 'object').slice(0, 3).map((l: any) => ({ label: t(l.label), href: t(l.href) }));
  const line = t(s.footer_line), words = t(s.privacy_words), url = t(s.privacy_url);
  return { footer: { ...(line ? { line } : {}), ...(links.length ? { links } : {}) }, privacy: words || url ? { privacy: { ...(words ? { words } : {}), ...(url ? { url } : {}) } } : {} };
}

/** The draft's locations: each row as the contract carries it, then (builder list item 127)
 *  the first row's second location, when it has one. Pure. */
function locationsOf(mapped: SnapshotContent['locations'], rows: Array<{ second_location?: unknown }>): SnapshotContent['locations'] {
  const second = mapped.length ? secondLocationContent(rows[0]?.second_location, mapped[0]) : null;
  return second ? [...mapped, second] : mapped;
}

/** The built-in pages a site can hide from Google (lib/template_kit.ts reads these keys). */
const BUILT_IN_HIDE_KEYS = new Set(['offerings', 'about', 'faq', 'contact', 'updates']);
/** The pages kept off Google, as the snapshot carries them. A list that fits is kept as it is,
 *  to the byte, so no site's version moves; a longer one keeps every key that hides something
 *  (a built-in page, or one of the site's own pages by its slug), so a key left behind by a
 *  deleted page never pushes a real one out. The room holds five built-in pages, every page of
 *  its own (PAGES_MAX) and a few spare. Pure. */
export function hiddenPageKeys(raw: unknown, slugs: ReadonlySet<string>): string[] {
  const all = Array.isArray(raw) ? raw.map(String) : [];
  const room = PAGES_MAX + 8;
  if (all.length <= room) return all;
  return [...new Set(all)].filter((k) => BUILT_IN_HIDE_KEYS.has(k) || (k.startsWith('page:') && slugs.has(k.slice(5)))).slice(0, room);
}

/** The blog's two lists from a settings row (builder list item 40); empty before 0181. Pure. */
export function blogListsOf(settings: Record<string, unknown> | null | undefined): { categories: PostCategory[]; authors: PostAuthor[] } {
  return { categories: normalizeCategories(settings?.post_categories), authors: normalizeAuthors(settings?.post_authors) };
}

/** One published post as a snapshot carries it. The ONE shape: the draft's serializer and
 *  a post published on its own (lib/post_publish.ts) both use it, so the two agree to the
 *  byte and the changes list never shows a post as changed when it isn't. Pure. */
export function postEntry(p: any, lists: { categories: PostCategory[]; authors: PostAuthor[] }, ref: (id: string | null | undefined) => MediaRef | null): SnapshotContent['posts'][number] {
  return { id: p.id, title: p.title, slug: p.slug, body_md: p.body_md, excerpt: p.excerpt || '', hero: ref(p.hero_media_id), published_at: p.published_at || p.updated_at, noindex: p.noindex === true, tags: normalizeTags(p.tags), ...postExtras(p, lists, ref) };
}

/** Build the snapshot from a draft's rows (readDraftRows), with the website's settings as
 *  stored beside it (lib/draft_settings.ts), which a snapshot keeps for a restore. Pure. */
export function buildSnapshot(rows: DraftRows, manifest: TemplateManifest, opts: { templateSlug: string; templateVersion: string; now: string; keepEmpty?: boolean }): { snapshot: Snapshot; mediaManifest: MediaManifestEntry[]; draftSettings: DraftSettings } {
  const { presence_identity: identArr, presence_locations: locArr, presence_offerings: offerings, presence_testimonials: testimonials, presence_faqs: faqs, presence_posts: posts,
    presence_media: media, presence_redirects: redirects, presence_settings: settingsArr, presence_dev_customizations: devArr, presence_reviews: reviewsArr } = rows;
  // Phase RV: resolve the approved reviews → display items + HONEST aggregate (only
  // approved rows, real counts). Passed to resolveBlockMedia as extras so the reviews_wall
  // block can render + carry its schema without the pure engine reading the DB.
  const approvedReviews = reviewsArr as any[];
  const reviewsWall = approvedReviews.length
    ? { items: shapeReviewsForDisplay(approvedReviews, 24, siteZone(locArr)), aggregate: aggregateApproved(approvedReviews) }
    : undefined;
  const googleWall = Array.isArray(rows.presence_google_reviews) && rows.presence_google_reviews.length > 0;   // builder item 545

  const mediaById = new Map<string, MediaRow>((media as MediaRow[]).map((m) => [m.id, m]));
  const usedMedia = new Set<string>(), originals = new Set<string>();   // item 760: a Download's photos
  const ref = (id: string | null | undefined, opts?: { original?: boolean }): MediaRef | null => {
    if (!id) return null;
    const m = mediaById.get(id);
    if (m) { usedMedia.add(m.id); if (opts?.original) originals.add(m.id); }
    return toRef(m, manifest, !!opts?.original);
  };

  const ident = identArr[0] || {};
  const settings = settingsArr[0] || {};

  // CL-LINK: resolve any "linked" sections to the CURRENT content of their library
  // item (single source, update-once). The impure read lives in readDraftRows; the pure
  // engine (validateBlocks → resolveBlockMedia) is unchanged, so a copy-inserted block
  // and a linked one render identically.
  const rawBlocks: unknown[] = Array.isArray(settings.blocks) ? settings.blocks : [];
  const rawPages: any[] = Array.isArray(settings.pages) ? settings.pages : [];
  const libMap = new Map<string, unknown>();
  for (const r of (rows.presence_content_library || []) as Array<{ id: string; payload: unknown }>) libMap.set(r.id, r.payload);
  // G13: home + every custom page run the SAME exported composeBlocks (above)
  // over this request's library lookup / media ref / approved reviews.
  // builder item 554: an Outside tool section draws only with a tool the studio names for this site
  const tools = normalizeTools(settings.outside_tools);
  const hasPlace = !!placeMapAddress((locArr as any[])[0]);   // builder item 749: a Map section with no address shows the business's
  const compose = (raw: unknown[]) => composeBlocks(raw, (id) => libMap.get(id) ?? null, ref, { ...(reviewsWall ? { reviewsWall } : {}), ...(googleWall ? { googleWall } : {}), tools, ...(hasPlace ? { hasPlace } : {}) }, opts.keepEmpty === true);
  const homeBlocks = compose(rawBlocks);
  // Build the custom pages: each page's blocks run through the SAME validate →
  // resolve pipeline as the home blocks, so they're identical structured/safe blocks.
  // Slugs are made URL-safe + unique and can never collide with a template's built-in
  // pages (about/contact/services/faq/updates/…). Capped at PAGES_MAX (builder item 527: 40; it was 20
  // while the save took 40, so page 21 was saved and then silently never published).
  const pageSlug = (raw: unknown): string => String(raw ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const seenSlugs = new Set<string>();
  const customPages = rawPages.slice(0, PAGES_MAX).map((p: any) => {
    const slug = pageSlug(p?.slug || p?.title);
    if (!slug || RESERVED_PAGE_SLUGS.has(slug) || seenSlugs.has(slug)) return null;
    seenSlugs.add(slug);
    const title = (String(p?.title || '').trim().slice(0, 80)) || slug;
    const pc = compose(Array.isArray(p?.blocks) ? p.blocks : []);
    // items 48 and 120: who can see it, and whether it shows the header and footer (absent = as before)
    const base = { slug, title, blocks: pc.blocks, blocks_src: pc.src, ...(pc.cut.length ? { blocks_cut: pc.cut } : {}), ...(pc.off.length ? { blocks_off: pc.off } : {}), ...(pc.held.length ? { blocks_held: pc.held } : {}), ...pageShowFields(p) };
    return p?.hideNav === true ? { ...base, hideNav: true } : base;
  }).filter((p): p is { slug: string; title: string; blocks: SiteBlock[]; blocks_src: number[]; hideNav?: boolean } & PageShow => !!p);

  // Editable GLOBAL nav (the header/footer are global — one edit changes every page).
  // Each item: a trimmed/capped label + a SAFE href — an internal path ("/", "/x/") or
  // an https/mailto/tel URL only (never javascript:/data:/raw markup). A single level
  // of dropdown children is allowed. Empty/all-invalid → absent (template default nav).
  const navHref = (raw: unknown): string | null => {
    const v = String(raw ?? '').trim();
    if (!v) return null;
    if (v === '/' || /^\/[a-z0-9][a-z0-9-]*\/$/.test(v)) return v;              // home or a single-segment internal page
    if (v.startsWith('/') && jumpTarget(v)) return v;                            // item 225: a named part of a page ("/#hours", "/menu/#specials")
    if (/^https:\/\/[^\s<>"']+$/i.test(v)) return v.slice(0, 300);              // external https
    if (/^mailto:[^\s<>"']+$/i.test(v) || /^tel:[+0-9()\-.\s]+$/i.test(v)) return v.slice(0, 300);
    return null;
  };
  const navItem = (it: any): { label: string; href: string } | null => {
    const label = String(it?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const href = navHref(it?.href);
    return label && href ? { label, href } : null;
  };
  const rawNav: any[] = Array.isArray(settings.nav) ? settings.nav : [];
  const customNav = rawNav.slice(0, NAV_MAX).map((it: any) => {
    const kids = (Array.isArray(it?.children) ? it.children : []).slice(0, 8).map(navItem).filter(Boolean) as Array<{ label: string; href: string }>;
    // Builder list item 48: a folder is a heading with no page; it's drawn only with something in it
    if (it?.folder === true) {
      const label = String(it?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      return label && kids.length ? { label, href: '', folder: true as const, children: kids } : null;
    }
    const top = navItem(it); if (!top) return null;
    return kids.length ? { ...top, children: kids } : top;
  }).filter(Boolean) as Array<{ label: string; href: string; folder?: true; children?: Array<{ label: string; href: string }> }>;

  const content: SnapshotContent = {
    identity: {
      business_name: ident.business_name || '', description: ident.description || '',
      phone: ident.phone || '', email: ident.email || '', tagline: ident.tagline || '',
      story: ident.story || '', service_area: ident.service_area || '',
      booking_url: ident.booking_url || '', ordering_url: ident.ordering_url || '',
      social: ident.social || {}, seo_title: ident.seo_title || '', seo_description: ident.seo_description || '',
      // builder list item 127 (0182): only when set, so a business without one is unchanged
      ...(String(ident.short_description || '').trim() ? { short_description: String(ident.short_description).trim().slice(0, 150) } : {}),
      // builder list item 469 (0312): the same, for a trade's emergency line
      ...(String(ident.emergency_line || '').trim() ? { emergency_line: String(ident.emergency_line).replace(/\s+/g, ' ').trim().slice(0, 90) } : {}),
      // builder item 619 (0400): the opening's second line and the booking button's own words, only when set
      ...(String(ident.opening_more || '').trim() ? { opening_more: String(ident.opening_more).replace(/\s+/g, ' ').trim().slice(0, 300) } : {}),
      ...(String(ident.booking_label || '').trim() ? { booking_label: String(ident.booking_label).replace(/\s+/g, ' ').trim().slice(0, 40) } : {}),
    },
    // locations is a LIST by contract (reconciliation §9) — v1 carries one; builder list item
    // 127: the main row's second location follows it (locationsOf)
    locations: locationsOf((locArr as any[]).map((loc) => ({
      address_line1: loc.address_line1 || '', address_line2: loc.address_line2 || '',
      city: loc.city || '', region: loc.region || '', postal_code: loc.postal_code || '',
      country: loc.country || 'US', phone: loc.phone || '', timezone: loc.timezone || 'America/Los_Angeles',
      hours: loc.hours || [], holiday_exceptions: loc.holiday_exceptions || [],
      temporarily_closed: !!loc.temporarily_closed, temporarily_closed_note: loc.temporarily_closed_note || '',
      // builder list item 334 (0255): only when on, so a business with a shopfront is unchanged
      ...(loc.goes_to_customers === true ? { goes_to_customers: true as const } : {}),
      // builder item 472 (0441): only when one is picked, so a site with weekly hours is unchanged
      ...(loc.hours_mode === 'appointment' || loc.hours_mode === 'always' ? { hours_mode: loc.hours_mode as 'appointment' | 'always' } : {}),
    })), locArr as any[]),
    settings: {
      category_order: Array.isArray(settings.category_order) ? settings.category_order : [],
      industry: String(settings.industry_key || 'generic'),   // Phase T3: templates read vocabFor(industry)
      // Phase CP-2 Design Studio: structured layout choices
      hero_layout: String(settings.hero_layout || ''),
      nav_style: String(settings.nav_style || ''),
      sections: {
        hidden: Array.isArray(settings.sections_hidden) ? settings.sections_hidden.map(String).slice(0, 24) : [],
        order: Array.isArray(settings.sections_order) ? settings.sections_order.map(String).slice(0, 24) : [],
      },
      // Phase T-BLOCKS: validated + capped structured blocks (authoritative boundary);
      // FD-T17 resolves any block media IDs → MediaRefs via the SAME ref() (so block
      // photos land in the media manifest and get variants — one media pipeline).
      // G13: blocks_src rides alongside (raw-index provenance → data-dds-src stamps).
      blocks: homeBlocks.blocks,
      blocks_src: homeBlocks.src,
      ...(homeBlocks.cut.length ? { blocks_cut: homeBlocks.cut } : {}),   // builder item 667
      ...(homeBlocks.off.length ? { blocks_off: homeBlocks.off } : {}),   // builder item 857
      ...(homeBlocks.held.length ? { blocks_held: homeBlocks.held } : {}),   // builder item 1242
      // Multi-page: only present when the owner has custom pages (absent = byte-identical).
      ...(customPages.length ? { pages: customPages } : {}),
      // Editable global nav — only present when the owner set one (absent = default nav).
      ...(customNav.length ? { nav: customNav } : {}),
      // builder item 622 (0401): the footer's columns of links, made safe, only when there are some
      footer: { hours: settings.footer_hours !== false, social: settings.footer_social !== false, ...(normalizeFooterColumns(settings.footer_columns).length ? { columns: normalizeFooterColumns(settings.footer_columns) } : {}), ...ownFooterWords(settings).footer },
      ...ownFooterWords(settings).privacy,
      // builder item 749: the map of the main address, when one is drawn for it as it is now
      ...((): { place_map?: { image: MediaRef; address: string } } => {
        let note: unknown = null; try { note = JSON.parse(String((rows.presence_sales_templates || [])[0]?.body || 'null')); } catch { /* none */ }
        const pm = placeMapFor(note, (locArr as any[])[0]);
        const image = pm ? ref(pm.media_id) : null;
        return pm && image ? { place_map: { image, address: pm.address } } : {};
      })(),
      // Item 61 (0139): only present when the owner turned counting off, so an on site's snapshot is unchanged.
      ...(settings.visit_counter === false ? { visit_counter: false } : {}),
      // List item 175 (0159): only present when AI assistants are switched off, the same way.
      ...(settings.ai_crawlers === false ? { ai_crawlers: false } : {}),
      // List item 124 (0171): only present when set, so a site without them is unchanged.
      ...(settings.search_hidden === true ? { search_hidden: true } : {}),
      ...(String(settings.llms_txt || '').trim() ? { llms_txt: String(settings.llms_txt).trim().slice(0, 4000) } : {}),
      // List item 152 (0155): only present when an ad tag is set, so a site without one is unchanged.
      ...(settings.google_tag_id || settings.meta_pixel_id ? { ad_tags: { ...(settings.google_tag_id ? { google: String(settings.google_tag_id) } : {}), ...(settings.meta_pixel_id ? { meta: String(settings.meta_pixel_id) } : {}) } } : {}),
      // Phase SD: per-page search visibility + overrides. Every page the owner hid stays
      // hidden (hiddenPageKeys): a cut of 12 once un-hid pages, and then one of 32 once item 527
      // let a site hold 40 pages of its own (Dec 13 review, L08 #2).
      pages_noindex: hiddenPageKeys(settings.pages_noindex, new Set(customPages.map((p) => p.slug))),
      page_seo: resolvePageSeoShare(settings.page_seo, ref),
      // Phase Z: ownership-verification tokens (emitted as meta tags when set)
      ...(String(settings.google_site_verification || '').trim() || String(settings.bing_site_verification || '').trim()
        ? { verification: { google: String(settings.google_site_verification || '').trim() || undefined, bing: String(settings.bing_site_verification || '').trim() || undefined } }
        : {}),
      // Phase V no-code essentials — through ref() so variants land in the media manifest
      logo: ref(settings.logo_media_id),
      ...(settings.icon_media_id ? { icon: ref(settings.icon_media_id) } : {}),   // builder list item 158 (0184): absent = byte-identical
      og_image: ref(settings.og_media_id),
      cover: ref(settings.cover_media_id),   // the owner's chosen hero image (preferred over an auto-pick)
      ...(String(settings.announcement_text || '').trim()
        ? { announcement: { text: String(settings.announcement_text).trim(), url: String(settings.announcement_url || '').trim() || undefined, expires_at: settings.announcement_expires_at || null } }
        : {}),
      // Builder list item 148 (0161): the pop-up, only when switched on (absent = byte-identical)
      ...(normalizePopup(settings.popup) ? { popup: normalizePopup(settings.popup)! } : {}),
      // Builder item 554 (0390): the outside tools the studio names for this site (absent = byte-identical);
      // the publish adds their addresses to the site's safety rule (lib/site_csp.ts)
      ...(tools.length ? { outside_tools: tools } : {}),
      // Builder item 554 (0390): the site's own fonts, which its style may name (absent = byte-identical)
      ...(normalizeOwnFonts(settings.own_fonts).length ? { own_fonts: normalizeOwnFonts(settings.own_fonts) } : {}),
      // Builder item 514 (0389): the "Message us" button, only when switched on (absent = byte-identical)
      ...(normalizeBubble(settings.message_bubble) ? { message_bubble: normalizeBubble(settings.message_bubble)! } : {}),
    },
    offerings: offerings.map((o: any) => ({ id: o.id, name: o.name, category: o.category, description: o.description || '', price_text: o.price_text || '', media: ref(o.media_id), sort_order: o.sort_order })),
    testimonials: testimonials.map((t: any) => ({ id: t.id, quote: t.quote, author: t.author, source: t.source || '', quote_date: t.quote_date || undefined, sort_order: t.sort_order })),
    faqs: faqs.map((f: any) => ({ id: f.id, question: f.question, answer: f.answer, sort_order: f.sort_order })),
    // Phase SEARCH: flat tags on updates. normalizeTags is the ONE gate; deploy-order
    // tolerant — pre-0102 the `tags` column is absent → p.tags is undefined → [].
    // Builder list item 40 (0181): each post's category, author and the photos inside it,
    // resolved from the site's lists; a post without them is unchanged (postEntry).
    posts: posts.map((p: any) => postEntry(p, blogListsOf(settings), ref)),
    // builder item 963: a forward waits while a page of the site is at its address
    redirects: forwardsInForce(redirects as any[], pageAddresses(customPages, siteVocab(settings.industry_key, opts.templateSlug).offeringPath), posts as any[]).map((r) => ({ from_path: r.from_path, to_path: r.to_path })),
  };

  const mediaManifest: MediaManifestEntry[] = [...usedMedia].sort().map((id) => manifestEntry(mediaById.get(id)!, manifest, originals.has(id)));

  // Phase B1: the Developer-Mode layer rides in the snapshot as a sibling of
  // content. Re-sanitize here so the snapshot always carries inert values even
  // if the row were somehow tampered; omit entirely when empty so a site with no
  // customization produces a byte-identical snapshot (no version churn).
  const devCustomization = buildDevLayer(devArr[0]);

  const snapshot: Snapshot = {
    content,
    content_contract_version: CONTENT_CONTRACT_VERSION,
    template_slug: opts.templateSlug,
    template_version: opts.templateVersion,
    created_at: opts.now,
    ...(devCustomization ? { dev_customization: devCustomization } : {}),
  };
  return { snapshot, mediaManifest, draftSettings: draftSettingsOf(settings) };
}

// ── Item 26: one section of an unsaved list, for the canvas while the save is on its way ──
// The same composition the draft runs (composeBlocks: linked sections, validation, photos,
// reviews) over the page's list as the builder holds it, then only the section renderer, not
// the whole site. The list is needed whole: a section's id and render key depend on its
// neighbours. Reads only what the list needs.
const UUID_G = new RegExp(UUID_PATTERN, 'gi');
export async function draftSectionHtml(siteId: string, manifest: TemplateManifest, rawBlocks: unknown[], index: number, now: string): Promise<{ html: string; mediaManifest: MediaManifestEntry[] }> {
  const q = draftRead;   // round eight: a refused read stops the drawing; the canvas keeps what it shows
  // A linked saved section keeps its photos (and a reviews wall) in its library item, not
  // in the list, so resolve the links first and look up what the resolved sections show.
  // No links: no library read and no extra wait.
  const refIds = linkedRefIds(rawBlocks);
  const libRows = refIds.length ? await q(`presence_content_library?site_id=eq.${siteId}&id=in.(${refIds.join(',')})&select=id,payload`) : [];
  const lib = new Map<string, unknown>((libRows as Array<{ id: string; payload: unknown }>).map((r) => [r.id, r.payload]));
  const text = JSON.stringify(refIds.length ? resolveLinkedBlocksTracked(rawBlocks, (id) => lib.get(id) ?? null).blocks : rawBlocks);
  const ids = [...new Set((text.match(UUID_G) || []).map((x) => x.toLowerCase()))].slice(0, 200);
  const [media, reviewsArr, toolRows, googleRows, places] = await Promise.all([
    ids.length ? q(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&id=in.(${ids.join(',')})&select=id,storage_path,alt_text,mime,width,height,focal_x,focal_y`) : Promise.resolve([]),
    text.includes('"reviews_wall"') ? q(`presence_reviews?site_id=eq.${siteId}&status=eq.approved&order=approved_at.desc,created_at.desc&select=reviewer_name,rating,body,owner_reply,status,approved_at,created_at&limit=500`) : Promise.resolve([]),
    // builder item 554: an Outside tool section draws, as in the whole draft, only with a tool the studio names
    text.includes('"tool"') ? q(`presence_settings?site_id=eq.${siteId}&select=outside_tools&limit=1`) : Promise.resolve([]),
    text.includes('"reviews_wall"') ? q(`presence_google_reviews?site_id=eq.${siteId}&select=id&limit=1`) : Promise.resolve([]),   // builder item 545
    // builder item 851: a section's days, an event's and a review's go by the business's own time zone, as in the whole draft
    /"(show_from|show_until|events|reviews_wall)"/.test(text) ? q(`presence_locations?site_id=eq.${siteId}&select=timezone&order=created_at.asc&limit=1`) : Promise.resolve([]),
  ]);
  const mediaById = new Map<string, MediaRow>((media as MediaRow[]).map((m) => [m.id, m]));
  const used = new Set<string>(), originals = new Set<string>();
  const ref = (id: string | null | undefined, opts?: { original?: boolean }): MediaRef | null => { const m = id ? mediaById.get(id) : undefined; if (m) { used.add(m.id); if (opts?.original) originals.add(m.id); } return toRef(m, manifest, !!opts?.original); };
  const approved = reviewsArr as any[];
  const extras = { ...(approved.length ? { reviewsWall: { items: shapeReviewsForDisplay(approved, 24, siteZone(places)), aggregate: aggregateApproved(approved) } } : {}), ...((googleRows as unknown[]).length ? { googleWall: true } : {}), ...(text.includes('"tool"') ? { tools: normalizeTools((toolRows as Array<{ outside_tools?: unknown }>)[0]?.outside_tools) } : {}) };
  const composed = composeBlocks(rawBlocks, (id) => lib.get(id) ?? null, ref, extras, true);   // item 259: the canvas shows an empty section as a placeholder
  const rendered = renderSiteBlocks(composed.blocks, { esc, attr, safeHref, now, tz: siteZone(places), src: composed.src });
  const hit = rendered.find((r) => r.html.includes(` data-dds-src="${index}"`));
  const html = hit ? hit.html : '';
  // only the photos this section shows: each one's preview address costs a signing call
  const shown = [...used].sort().map((id) => manifestEntry(mediaById.get(id)!, manifest, originals.has(id)))
    .filter((e) => e.variants.some((v) => html.includes(v.output_path)));
  return { html, mediaManifest: shown };
}
