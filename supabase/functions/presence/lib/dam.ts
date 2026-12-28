// ── Phase DAM: Studio Asset Library — pure cores ─────────────────────────────
// Organization + lifecycle + health over the EXISTING presence_media asset rows.
// No I/O here: routes feed already-loaded rows + the set of referenced media ids
// (from offerings/posts/settings). Reuses the platform's approval philosophy for
// the lifecycle; nothing here duplicates storage, permissions, or the pipeline.

import { UUID_RE as MEDIA_UUID, UUID_RE } from './uuid.ts';
import { bareLetters } from '../../_shared/letters.ts';
export interface Asset {
  id: string;
  storage_path: string;
  alt_text: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
  mime?: string;
  tags?: string[] | null;
  collection?: string | null;
  metadata?: Record<string, unknown> | null;
  content_hash?: string | null;
  brand?: boolean | null;
  asset_status?: string | null;   // draft | pending | approved | published | archived
  client_private?: boolean | null;   // 0131: private to the client it was delivered for (see routes/assets.ts)
  created_at?: string;
}

export const ASSET_STATUSES = ['draft', 'pending', 'approved', 'published', 'archived'] as const;
export type AssetStatus = typeof ASSET_STATUSES[number];
export function isAssetStatus(s: unknown): s is AssetStatus { return typeof s === 'string' && (ASSET_STATUSES as readonly string[]).includes(s); }

// ── DAM-15: policy-based approval (never friction where it isn't needed) ──────
export type ApprovalPolicy = 'immediate' | 'optional' | 'required';
export function assetApprovalPolicy(ctx: { isEnterprise?: boolean; isAgency?: boolean }): ApprovalPolicy {
  if (ctx.isEnterprise) return 'required';   // team/enterprise: approval before publish/replace-live
  if (ctx.isAgency) return 'optional';       // agency: approval available, not forced
  return 'immediate';                        // solo owner: immediate availability
}

/** An asset is USABLE in content when the policy allows it at its current status.
 *  immediate → anything not archived; optional → same, but 'pending' is held back;
 *  required → only 'approved'/'published'. Pure. */
export function assetAvailable(status: string | null | undefined, policy: ApprovalPolicy): boolean {
  const s = status || 'approved';
  if (s === 'archived') return false;
  if (policy === 'required') return s === 'approved' || s === 'published';
  if (policy === 'optional') return s !== 'pending';
  return true; // immediate
}

/** Allowed lifecycle transitions (draft→pending→approved→published, ↔ archived).
 *  Under 'immediate' policy, an owner may jump draft→approved directly. Pure. */
export function nextAssetStatus(from: string, action: 'submit' | 'approve' | 'publish' | 'archive' | 'restore' | 'reject', policy: ApprovalPolicy): AssetStatus | null {
  const f = (isAssetStatus(from) ? from : 'approved') as AssetStatus;
  switch (action) {
    case 'submit': return f === 'draft' ? 'pending' : null;
    case 'approve': return (f === 'pending' || (policy === 'immediate' && f === 'draft')) ? 'approved' : null;
    case 'reject': return f === 'pending' ? 'draft' : null;
    case 'publish': return (f === 'approved') ? 'published' : null;
    case 'archive': return f === 'archived' ? null : 'archived';
    case 'restore': return f === 'archived' ? 'approved' : null;
    default: return null;
  }
}

// ── DAM-2: Files Approval — does replacing this file need approval first? Pure.
//  Only an IN-USE file (one that affects the live site) can need approval — an
//  unused/private/temporary file never does (don't over-approve). Under 'required'
//  it always does; under 'optional' only when the owner asks; 'immediate' never. */
export function replaceNeedsApproval(policy: ApprovalPolicy, inUse: boolean, submitRequested: boolean): boolean {
  if (!inUse) return false;
  if (policy === 'required') return true;
  if (policy === 'optional') return submitRequested;
  return false; // immediate
}

/** DAM-2: the customer-facing state badge for a file. Pure. */
export type FileState = 'pending' | 'live' | 'approved' | 'draft' | 'archived';
export function fileState(status: string | null | undefined, inUse: boolean, pendingReplace: boolean): FileState {
  const s = status || 'approved';
  if (s === 'archived') return 'archived';
  if (s === 'pending' || pendingReplace) return 'pending';
  if (inUse) return 'live';
  if (s === 'draft') return 'draft';
  return 'approved';
}

// ── DAM-8: duplicate detection — content hash when present, else a size/dim
//    heuristic (server never sees bytes on signed-URL uploads). Pure. ──────────
export function dupKey(a: Asset): string {
  if (a.content_hash) return `h:${a.content_hash}`;
  if (a.bytes && a.width && a.height) return `s:${a.bytes}x${a.width}x${a.height}`;
  return '';
}
export function detectDuplicates(assets: Asset[]): Array<{ key: string; ids: string[] }> {
  const groups = new Map<string, string[]>();
  for (const a of assets) {
    const k = dupKey(a);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) || []), a.id]);
  }
  return [...groups.entries()].filter(([, ids]) => ids.length > 1).map(([key, ids]) => ({ key, ids }));
}

// ── DAM-1 (Files): file kind + human display name ────────────────────────────
export type FileKind = 'image' | 'document' | 'other';
export function fileKind(mime: string | null | undefined): FileKind {
  const m = (mime || '').toLowerCase();
  // builder item 337: only the website's own photo kinds are photos; an SVG or an
  // iPhone HEIC sent for the studio is a file (no thumbnail, no transform, never placed)
  if (m === 'image/jpeg' || m === 'image/png' || m === 'image/webp') return 'image';
  if (m === 'application/pdf') return 'document';
  return 'other';
}
/** A customer-friendly name, in rungs: the human title they set (metadata.title),
 *  then — ONLY when the caller opts in — the filename the upload actually carried
 *  (alt_text), then a cleaned filename from the storage path, then an optional
 *  caller hint (a deliverable's title), and only then a kind label. Pure.
 *
 *  Why alt_text is a NAME rung at all: createUpload names the storage OBJECT
 *  '<siteId>/<uuid>.<ext>', so the storage-basename rung below is deliberately
 *  blanked by the uuid strip — which used to leave the kind label as the ONLY
 *  name an image could ever have ("Photo", "Photo", "Photo"…). But the real
 *  filename was never lost: every upload door sends it as alt_text (files.html's
 *  picker defaults alt to the filename; client_delivery sends the client's title).
 *  Reading it recovers the names of files already in the library, with no
 *  migration. The callers now also write a durable metadata.title on upload, so
 *  the two decouple going forward: editing a photo's description never renames it.
 *  The literal 'Photo' is skipped on purpose — that is files.html's own fallback
 *  for a too-short filename, so honouring it would only echo the placeholder back.
 *
 *  Why that rung is OPT-IN (`fromAltText`), and must stay opt-in: filenames
 *  routinely carry client identity — "Rivera-Builders-new-logo-FINAL-v3". An
 *  AGENCY site holds EVERY bridged client's uploads in one presence_media table,
 *  and /portal/feed's pending-approval read is site-wide, so a client_reviewer
 *  invited to that site could enumerate the studio's other customers from
 *  filenames alone. Recovering the real name is an OPERATOR affordance; the
 *  privacy-preserving name is therefore the DEFAULT, and a surface that wants the
 *  real one has to ask. Opted in by routes/assets.ts and by the Email box's
 *  file list (lib/file_owners.ts, sales item 391) only: neither GET /assets nor
 *  /sales/email is in reviewerAllowed. No /portal/* or /client/* caller may pass it — pinned by
 *  tests/presence/client_delivery_routes_test.mjs. */
export interface NameOptions {
  /** the deliverable's title — the LAST name rung before a kind label */
  hint?: string | null;
  /** OPERATOR SURFACES ONLY: recover the real filename from alt_text */
  fromAltText?: boolean;
}
export function displayName(a: Asset, opts: NameOptions = {}): string {
  const title = String((a.metadata as Record<string, unknown> | null | undefined)?.title || '').trim();
  if (title) return title.slice(0, 200);
  const alt = String(a.alt_text || '').trim();
  if (opts.fromAltText && alt && alt !== 'Photo') return alt.slice(0, 200);
  const base = (a.storage_path || '').split('/').pop() || '';
  const cleaned = base.replace(/\.[a-z0-9]+$/i, '').replace(/^[0-9a-f-]{20,}$/i, '');
  if (cleaned) return cleaned.slice(0, 200);
  const h = String(opts.hint || '').trim();
  if (h) return h.slice(0, 200);
  return fileKind(a.mime) === 'document' ? 'Document' : fileKind(a.mime) === 'image' ? 'Photo' : 'File';
}
export function isFavorite(a: Asset): boolean {
  return !!(a.metadata as Record<string, unknown> | null | undefined)?.favorite;
}
/** Client-upload provenance (the studio Files roster's "by client" chip). The
 *  client door (routes/client_delivery.ts) stamps the MEDIA row's metadata at
 *  upload time: the explicit `client_upload: true` boolean plus the human note
 *  'Uploaded by the client.'. Detection mirrors the frontend's: the boolean, or
 *  the note PREFIX (so a studio-written note never false-positives). Pure. */
export function isClientUpload(a: Asset): boolean {
  const meta = (a.metadata || {}) as Record<string, unknown>;
  if (meta.client_upload === true) return true;
  return String(meta.note || '').startsWith('Uploaded by the client');
}

// ── Files by client: media → the client whose work it belongs to ─────────────
// "Files should be able to be organized and filtered by client — not all just
// there at once." The linkage already exists and needs no new column: a project
// file is recorded as a DELIVERABLE (presence_deliverables: media_id, project_id,
// title), and the agency↔customer BRIDGE (presence_service_links, UNIQUE per
// project) names the customer that project is being delivered for. Three hops,
// every one on the AGENCY site — which is exactly where a client's uploads land
// (client_delivery.ts calls createUpload(link.agency_site_id, …)).
//
// This is emphatically NOT the ?client= scope switch: that repoints the whole
// request at the client's OWN presence_sites row, whose media is their website's
// — a different, unrelated set of files that would merely LOOK like it worked.
//
// Pure: the route hands over three already-loaded row sets. OPERATOR-ONLY by
// construction — nothing here is reachable from a /client/* response.
export interface DeliverableRef { media_id?: string | null; project_id?: string | null; title?: string | null }
export interface ServiceLinkRef { project_id?: string | null; customer_client_id?: string | null }
export interface ClientRef { id?: string | null; name?: string | null }
export interface MediaClient { client_id: string; client_name: string; project_id: string; title: string }
export function clientsByMedia(
  deliverables: DeliverableRef[],
  links: ServiceLinkRef[],
  clients: ClientRef[],
): Map<string, MediaClient> {
  const clientOfProject = new Map<string, string>();
  for (const l of links || []) {
    const p = String(l?.project_id || ''); const c = String(l?.customer_client_id || '');
    if (p && c && !clientOfProject.has(p)) clientOfProject.set(p, c);
  }
  const nameOfClient = new Map<string, string>();
  for (const c of clients || []) { const id = String(c?.id || ''); if (id) nameOfClient.set(id, String(c?.name || '').trim()); }
  const out = new Map<string, MediaClient>();
  for (const d of deliverables || []) {
    // The rule is "the FIRST deliverable that RESOLVES TO A CLIENT wins" — this
    // guard precedes the no-client `continue` below, so an earlier deliverable on
    // an unlinked project doesn't claim the media and doesn't block a later linked
    // one either. Stable, no flapping, PROVIDED the caller's order is total (the
    // route orders created_at.asc,id.asc — created_at alone is not).
    const media = String(d?.media_id || ''); if (!media || out.has(media)) continue;
    const project = String(d?.project_id || '');
    const client = clientOfProject.get(project) || '';
    if (!client) continue;   // a project with no bridge link has no client to name — never guess
    out.set(media, { client_id: client, client_name: nameOfClient.get(client) || '', project_id: project, title: String(d?.title || '').trim() });
  }
  return out;
}

// ── DAM-1 (Files): "where used" — the website-awareness value-add ─────────────
// A single, complete usage model mirroring exactly what the renderer serializes.
// `live` = the asset is in the CURRENT live site (its id is in the live snapshot's
// media_manifest). The route supplies the labelled refs + the live set.
// `site` (item 115): false for a use that isn't on the website at all — the Brand
// Kit's email logo, a saved section no page shows, a project file. Absent = true.
export interface UsageRef { surface: string; label: string; live: boolean; site?: boolean; holds?: false }   // holds: false, it can be deleted all the same (builder item 1280)
export interface UsageSummary { total: number; live: number; sensitive: boolean; headline: string }

/** Summarize a file's usage into a calm, plain-English headline + a replace-risk
 *  flag (brand logo / anything currently live is replace-sensitive). Pure. */
export function usageSummary(refs: UsageRef[]): UsageSummary {
  const total = refs.length;
  const live = refs.filter((r) => r.live).length;
  const sensitive = refs.some((r) => r.live || r.surface === 'brand');
  let headline: string;
  if (total === 0) headline = 'Not used anywhere yet.';
  else if (total === 1) headline = `Used as ${refs[0].label}.`;
  else headline = `Used in ${total} places${live ? ` — ${live} live on your site` : ''}.`;
  return { total, live, sensitive, headline };
}

// ── Item 115 (Nov 2026): where a file is used, across the WHOLE draft ────────
// Where-used used to read four columns: the logo, the share image, services and
// updates. The renderer resolves media from far more of the settings row: the
// cover photo, every section on the home page and on each of the owner's own
// pages (galleries, team photos, before/after pairs, video posters, map pictures,
// downloads, cards, columns, tabs, slides, free-form pictures), each page's own
// share image, and the saved sections a page links to. So a gallery photo read
// "Not on your site" while it was, and Delete and Replace trusted the same short
// list. This walk reads the row the way the serializer does (home blocks, then
// pages[].blocks, linked sections through their library item) and names each
// place in the owner's words: the section names are presence.html's BLOCK_DEFS.
const SECTION_NAMES: Record<string, string> = {
  gallery: 'Photo gallery', carousel: 'Carousel', before_after: 'Before & after', image: 'Image', image_text: 'Image + text',
  video: 'Video', team: 'Team', partners: 'Trusted by', map: 'Map & directions', download: 'Download', columns: 'Columns',
  cards: 'Feature cards', tabs: 'Tabs', freeform: 'Free-form', spotlight: 'Spotlight', features: 'Features', accordion: 'Accordion',
  stack: 'Blocks',   // builder item 57: a Blocks section's photos, video pictures and map pictures
};
// page_seo's keys for the template's own pages (presence.html PG_SEO_KEY); the
// owner's pages are "page:<slug>". The services page takes the industry's word.
const BUILT_IN_PAGES: Record<string, string> = { about: 'About', faq: 'FAQ', updates: 'Updates', contact: 'Contact' };

/** Every media-id-shaped string inside a value (a block, a saved section's
 *  payload). Media ids sit at many depths — a column's nested block, a free-form
 *  element's image — and a random UUID can't collide with anything else a block
 *  holds, so collecting them all is exact. Bounded depth. Pure. */
export function mediaIdsIn(v: unknown, out: Set<string> = new Set(), depth = 0): Set<string> {
  if (v == null || depth > 12) return out;
  if (typeof v === 'string') { if (MEDIA_UUID.test(v)) out.add(v.toLowerCase()); return out; }
  if (Array.isArray(v)) { for (const x of v) mediaIdsIn(x, out, depth + 1); return out; }
  if (typeof v === 'object') for (const x of Object.values(v as Record<string, unknown>)) mediaIdsIn(x, out, depth + 1);
  return out;
}

export interface SettingsMedia {
  logo_media_id?: string | null; og_media_id?: string | null; cover_media_id?: string | null; icon_media_id?: string | null;
  blocks?: unknown; pages?: unknown; page_seo?: unknown; brand_kit?: unknown; post_authors?: unknown;
}
export interface LibraryItem { id: string; name?: string | null; payload?: unknown }

const clip = (v: unknown, n = 60): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const oneId = (v: unknown): string => (typeof v === 'string' && MEDIA_UUID.test(v) ? v.toLowerCase() : '');

/** Where each media id is used in a site's settings row (plus its saved sections).
 *  Returns id (lowercase) → labelled refs, in page order. Pure. */
export function settingsMediaUses(s: SettingsMedia | null | undefined, opts: { library?: LibraryItem[]; offeringLabel?: string } = {}): Map<string, UsageRef[]> {
  const out = new Map<string, UsageRef[]>();
  if (!s || typeof s !== 'object') return out;
  const add = (id: string, ref: UsageRef) => {
    const list = out.get(id) || [];
    if (!list.some((r) => r.label === ref.label)) list.push(ref);   // two photos of one gallery are one place
    out.set(id, list);
  };
  const lib = new Map((opts.library || []).filter((it) => it && oneId(it.id)).map((it) => [oneId(it.id), it]));
  const placed = new Set<string>();
  const logo = oneId(s.logo_media_id);
  if (logo) add(logo, { surface: 'brand', label: 'your logo (on every page)', live: false });
  const cover = oneId(s.cover_media_id);
  if (cover) add(cover, { surface: 'cover', label: 'your cover photo', live: false });
  const og = oneId(s.og_media_id);
  if (og) add(og, { surface: 'seo', label: 'your social share image', live: false });
  const icon = oneId(s.icon_media_id);   // builder list item 158
  if (icon) add(icon, { surface: 'brand', label: 'your site icon (in the browser tab)', live: false });
  // builder item 927: each blog author's own photo (post_authors, lib/blog.ts)
  for (const a of Array.isArray(s.post_authors) ? s.post_authors as Array<Record<string, unknown> | null> : []) {
    const photo = oneId(a?.photo_media_id);
    if (photo) add(photo, { surface: 'blog', label: `${clip(a?.name) || 'an author'}’s photo on your blog`, live: false });
  }

  const sections = (blocks: unknown, where: string) => {
    if (!Array.isArray(blocks)) return;
    for (const raw of blocks) {
      if (!raw || typeof raw !== 'object') continue;
      const b = raw as Record<string, unknown>;
      if (b.type === 'linked') {
        // a link renders its library item's CURRENT content (serializer, CL-LINK)
        const item = lib.get(oneId(b.ref));
        if (!item) continue;   // a link to a missing item renders nothing
        placed.add(oneId(item.id));
        const label = `the saved section “${clip(item.name) || 'Untitled'}” on ${where}`;
        for (const id of mediaIdsIn(item.payload)) add(id, { surface: 'section', label, live: false });
        continue;
      }
      const name = SECTION_NAMES[String(b.type || '')];
      // a Blocks section has no title of its own: its first heading names it (item 57)
      const heading = b.type === 'stack' && Array.isArray(b.items) ? (b.items as Array<Record<string, unknown>>).find((it) => it && it.kind === 'heading' && it.text) : undefined;
      const title = clip(b.title) || clip(heading?.text);
      const label = `${name ? `the ${name} section` : 'a section'}${title ? ` “${title}”` : ''} on ${where}`;
      for (const id of mediaIdsIn(b)) add(id, { surface: 'section', label, live: false });
    }
  };
  sections(s.blocks, 'your Home page');
  const pageTitle = new Map<string, string>();
  for (const p of Array.isArray(s.pages) ? s.pages : []) {
    if (!p || typeof p !== 'object') continue;
    const pg = p as Record<string, unknown>;
    const title = clip(pg.title) || clip(pg.slug) || 'Untitled';
    if (pg.slug) pageTitle.set(String(pg.slug), title);
    sections(pg.blocks, `your “${title}” page`);
  }
  if (s.page_seo && typeof s.page_seo === 'object') {
    for (const [key, v] of Object.entries(s.page_seo as Record<string, unknown>)) {
      const id = oneId((v as Record<string, unknown> | null)?.share_image);
      if (!id) continue;
      const page = key.startsWith('page:') ? (pageTitle.get(key.slice(5)) || key.slice(5))
        : key === 'offerings' ? (opts.offeringLabel || 'Services') : (BUILT_IN_PAGES[key] || key);
      add(id, { surface: 'page_share', label: `the share image for your “${clip(page)}” page`, live: false });
    }
  }
  // Off the website: the Brand Kit logo rides emails and social cards, and is
  // only its own place when it isn't also the site's logo (dev.ts saves both).
  const kit = oneId((s.brand_kit as Record<string, unknown> | null | undefined)?.logo_media_id);
  if (kit && kit !== logo) add(kit, { surface: 'brand_kit', label: 'your Brand Kit logo (emails and social cards)', live: false, site: false });
  for (const [id, item] of lib) {
    if (placed.has(id)) continue;   // its placements already name it
    const label = `the saved section “${clip(item.name) || 'Untitled'}” (not on a page yet)`;
    for (const m of mediaIdsIn(item.payload)) add(m, { surface: 'library', label, live: false, site: false });
  }
  return out;
}

/** Item 115: point every reference to `fromId` in a settings row at `toId` —
 *  the same places settingsMediaUses reads. Returns only the columns that moved,
 *  so a Replace never rewrites a column it didn't touch. Pure. */
export function repointSettingsMedia(s: SettingsMedia | null | undefined, fromId: string, toId: string): Partial<Record<keyof SettingsMedia, unknown>> {
  const patch: Partial<Record<keyof SettingsMedia, unknown>> = {};
  if (!s || typeof s !== 'object') return patch;
  const from = fromId.toLowerCase();
  const swap = (v: unknown, depth = 0): unknown => {
    if (depth > 12) return v;
    if (typeof v === 'string') return v.toLowerCase() === from ? toId : v;
    if (Array.isArray(v)) return v.map((x) => swap(x, depth + 1));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, swap(x, depth + 1)]));
    return v;
  };
  for (const col of ['logo_media_id', 'og_media_id', 'cover_media_id', 'icon_media_id', 'blocks', 'pages', 'page_seo', 'brand_kit', 'post_authors'] as const) {
    const cur = s[col];
    if (cur == null) continue;
    if (!mediaIdsIn(cur).has(from)) continue;
    patch[col] = swap(cur);
  }
  return patch;
}

// ── Item 115: a photo already in Files, uploaded again ───────────────────────
// The page hashes a file (SHA-256) before it uploads and asks whether the site
// already holds it. A row that carries a hash answers exactly; an older row has
// none (nothing wrote content_hash before this), so it falls back to the same
// size-and-dimensions match dupKey uses — exact bytes AND exact pixels, which a
// different photo practically never shares. Documents have no dimensions, so
// only a hash can match one. Two hashes that differ are two files, whatever
// their sizes. Pure.
export interface RepeatProbe { hash?: string | null; bytes?: number | null; width?: number | null; height?: number | null }
export const HASH_RE = /^[0-9a-f]{64}$/;
export function sameContent(a: Asset, p: RepeatProbe): 'exact' | 'likely' | null {
  const ah = String(a.content_hash || ''), ph = String(p.hash || '');
  if (ah && ph) return ah === ph ? 'exact' : null;
  if (!p.bytes || !p.width || !p.height) return null;
  return Number(a.bytes) === Number(p.bytes) && Number(a.width) === Number(p.width) && Number(a.height) === Number(p.height) ? 'likely' : null;
}
/** The files that hold the same content as the probe, exact matches first,
 *  then oldest first (the original, not the latest copy). Pure. */
export function findRepeats(rows: Asset[], p: RepeatProbe, excludeId = ''): Array<{ asset: Asset; match: 'exact' | 'likely' }> {
  const seen = new Set<string>();
  const out: Array<{ asset: Asset; match: 'exact' | 'likely' }> = [];
  for (const a of rows || []) {
    if (!a || !a.id || a.id === excludeId || seen.has(a.id)) continue;
    seen.add(a.id);
    const match = sameContent(a, p);
    if (match) out.push({ asset: a, match });
  }
  const t = (x: Asset) => Date.parse(x.created_at || '') || 0;
  return out.sort((x, y) => (x.match === y.match ? t(x.asset) - t(y.asset) : x.match === 'exact' ? -1 : 1));
}

// ── Items 56 + 115: the storage meter ────────────────────────────────────────
// The SAME math the upload door refuses on: every live row counts (archived and
// client-private files still take space), bytes summed (createUpload), and the
// smaller of the template's file cap (routes/media.ts) and the site quota
// (media_guard.ts). `level` warns before a refusal, not after one. Pure.
export interface StorageSummary { used_bytes: number; files: number; max_bytes: number; max_files: number; level: 'ok' | 'low' | 'full' }
export function storageSummary(rows: Array<{ bytes?: number | null }>, limits: { maxBytes: number; maxFiles: number }, totals?: { files: number; bytes: number } | null): StorageSummary {
  // item 144: the database's own totals when the list is only the first page of the files
  const files = totals ? totals.files : (rows || []).length;
  const used = totals ? totals.bytes : (rows || []).reduce((n, r) => n + (Number(r?.bytes) || 0), 0);
  const maxB = Math.max(0, Number(limits.maxBytes) || 0), maxF = Math.max(0, Number(limits.maxFiles) || 0);
  const full = (maxB > 0 && used >= maxB) || (maxF > 0 && files >= maxF);
  const low = (maxB > 0 && used >= maxB * 0.85) || (maxF > 0 && files >= maxF * 0.9);
  return { used_bytes: used, files, max_bytes: maxB, max_files: maxF, level: full ? 'full' : low ? 'low' : 'ok' };
}

// ── Item 56: folders ─────────────────────────────────────────────────────────
// A folder is the `collection` a file already carries (0063): no new store, and
// a folder exists while a file is in it. One normalizer for every door that
// names one, so "Brand  photos" and "Brand photos" never split into two. Pure.
export function folderName(raw: unknown): string {
  let s = '';
  for (const ch of String(raw ?? '')) { const c = ch.codePointAt(0)!; if (c >= 32 && c !== 127) s += ch; }
  return s.replace(/\s+/g, ' ').trim().slice(0, 80);
}
/** POST /assets/folders/move: every file in folder `from` moves to `to` —
 *  a rename, a merge into another folder, or (to = '') out of folders. Pure. */
export function normalizeFolderMove(body: unknown): { ok: true; from: string; to: string } | { ok: false; error: string; message: string } {
  const b = (body || {}) as Record<string, unknown>;
  const from = folderName(b.from);
  if (!from) return { ok: false, error: 'no_folder', message: 'Say which folder to change.' };
  if (typeof b.to !== 'string') return { ok: false, error: 'no_target', message: 'Give the folder a name, or choose to take the files out.' };
  const to = folderName(b.to);
  if (to === from) return { ok: false, error: 'same_folder', message: 'That’s the folder’s name already.' };
  return { ok: true, from, to };
}

// ── DAM-1 (Files): replace carry-forward — a new version inherits the old file's
//    organization so nothing is lost in a swap. Pure (returns a patch). ─────────
export function carryForwardMetadata(oldAsset: Asset, newAsset: Asset): {
  collection?: string; tags?: string[]; brand?: boolean; metadata?: Record<string, unknown>;
} {
  const patch: { collection?: string; tags?: string[]; brand?: boolean; metadata?: Record<string, unknown> } = {};
  if (!(newAsset.collection || '').trim() && (oldAsset.collection || '').trim()) patch.collection = oldAsset.collection!;
  const oldTags = (oldAsset.tags || []).map((t) => String(t).toLowerCase());
  const newTags = (newAsset.tags || []).map((t) => String(t).toLowerCase());
  const merged = [...new Set([...newTags, ...oldTags])].slice(0, 40);
  if (merged.length > newTags.length) patch.tags = merged;
  if (oldAsset.brand && !newAsset.brand) patch.brand = true;
  const oldTitle = String((oldAsset.metadata as Record<string, unknown> | null)?.title || '').trim();
  const newTitle = String((newAsset.metadata as Record<string, unknown> | null)?.title || '').trim();
  if (oldTitle && !newTitle) patch.metadata = { ...(newAsset.metadata || {}), title: oldTitle };
  // builder item 290: a video's own picture, replaced: the new one is that video's picture from now on,
  // so the next save of the section keeps it (lib/video_picture.ts)
  const video = (oldAsset.metadata as Record<string, unknown> | null)?.video;
  if (video) patch.metadata = { ...(newAsset.metadata || {}), ...patch.metadata, video };
  return patch;
}

// ── DAM-11: usage — which assets are referenced by content (ids from the route) ─
export function usageMap(assets: Asset[], referencedIds: Iterable<string>): Record<string, boolean> {
  const used = new Set(referencedIds);
  const out: Record<string, boolean> = {};
  for (const a of assets) out[a.id] = used.has(a.id);
  return out;
}

// ── DAM-12: safe delete — never remove an asset that's live in content ────────
export function canDelete(asset: Asset, inUse: boolean): { ok: boolean; reason?: string } {
  if (inUse) return { ok: false, reason: 'in_use' };
  return { ok: true };
}

// ── DAM-13: asset health — plain findings, no scores ──────────────────────────
export interface HealthFinding { kind: string; asset_id: string; detail: string }
/** `needWords`: the photos on the site that need a description (routes/photo_words.ts, builder item 776),
 *  or null when that couldn't be worked out, so nothing is said about it. */
export function assetHealth(assets: Asset[], referencedIds: Iterable<string>, needWords?: ReadonlySet<string> | null): HealthFinding[] {
  const used = new Set(referencedIds);
  const findings: HealthFinding[] = [];
  const dups = detectDuplicates(assets);
  const dupIds = new Set(dups.flatMap((d) => d.ids.slice(1))); // flag all but the first of each group
  for (const a of assets) {
    const missing = needWords === undefined ? (a.alt_text || '').trim().length < 3 : !!needWords?.has(a.id);
    if (missing) findings.push({ kind: 'missing_alt', asset_id: a.id, detail: 'No description — needed for accessibility and search.' });
    if (!used.has(a.id) && a.asset_status !== 'archived') findings.push({ kind: 'unused', asset_id: a.id, detail: 'Not used on the site yet.' });
    // builder item 912: a photo goes out as small copies, however big it was uploaded; a document goes out as it is
    if ((a.bytes || 0) > 3_000_000 && used.has(a.id) && fileKind(a.mime) !== 'image') findings.push({ kind: 'oversized', asset_id: a.id, detail: 'Large file. It takes a while to open, so a smaller one would help.' });
    if (dupIds.has(a.id)) findings.push({ kind: 'duplicate', asset_id: a.id, detail: 'Looks like a duplicate of another asset.' });
    if (used.has(a.id) && a.asset_status === 'pending') findings.push({ kind: 'used_unapproved', asset_id: a.id, detail: 'In use but still awaiting approval.' });
  }
  return findings;
}

// ── DAM (bulk): multi-select actions over the library — pure validation ───────
// As a library grows the owner needs to act on MANY files at once. This is not a
// new capability, only a batch of the EXISTING per-asset moves: add a tag, move to
// a collection, archive, or approve. The route applies each with the same per-asset
// logic (tag/collection normalization, nextAssetStatus); this core only validates +
// bounds the request and partitions requested ids against what the SITE owns (so a
// cross-site id can never be touched — it lands in `missing`). All pure.
export const MAX_BULK_IDS = 200;                                  // bounded: one call never sprawls
export const BULK_ACTIONS = ['tag', 'collection', 'archive', 'approve'] as const;
export type BulkAction = typeof BULK_ACTIONS[number];
export function isBulkAction(a: unknown): a is BulkAction { return typeof a === 'string' && (BULK_ACTIONS as readonly string[]).includes(a); }


export type BulkRequest =
  | { ok: true; action: BulkAction; ids: string[]; tag?: string; collection?: string }
  | { ok: false; error: string; message: string };

/** Validate + normalize a bulk request: whitelisted action, well-formed ids (deduped,
 *  bounded), and the action's own parameter (a normalized tag / collection). Pure. */
export function normalizeBulkRequest(body: unknown): BulkRequest {
  const b = (body || {}) as Record<string, unknown>;
  if (!isBulkAction(b.action)) return { ok: false, error: 'bad_action', message: 'Choose add a tag, move to a collection, archive, or approve.' };
  const rawIds = Array.isArray(b.ids) ? b.ids : [];
  const ids = [...new Set(rawIds.map((x) => String(x)).filter((x) => UUID_RE.test(x)))];
  if (!ids.length) return { ok: false, error: 'no_ids', message: 'Select at least one file first.' };
  if (ids.length > MAX_BULK_IDS) return { ok: false, error: 'too_many', message: `That’s a lot at once — please select ${MAX_BULK_IDS} files or fewer.` };
  const action = b.action as BulkAction;
  if (action === 'tag') {
    // same normalization as the per-asset PATCH: trimmed, lowercased, non-empty, bounded
    const tag = String(b.tag ?? '').trim().toLowerCase().slice(0, 40);
    if (!tag) return { ok: false, error: 'no_tag', message: 'Type the tag you want to add.' };
    return { ok: true, action, ids, tag };
  }
  if (action === 'collection') {
    // item 56: `clear: true` takes the files out of their folders (collection '')
    if (b.clear === true) return { ok: true, action, ids, collection: '' };
    const collection = folderName(b.collection);
    if (!collection) return { ok: false, error: 'no_collection', message: 'Type the folder to move these into.' };
    return { ok: true, action, ids, collection };
  }
  return { ok: true, action, ids };
}

/** Merge a tag into an asset's tags with the same rules the per-asset PATCH uses:
 *  lowercase, de-duplicated, capped at 40. Returns null when nothing changes. Pure. */
export function mergeTag(existing: string[] | null | undefined, tag: string): string[] | null {
  const t = tag.trim().toLowerCase();
  if (!t) return null;
  const cur = (existing || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (cur.includes(t)) return null;                               // already there → no write
  return [...new Set([...cur, t])].slice(0, 40);
}

/** Partition requested ids into those the SITE actually owns vs. missing/foreign.
 *  `owned` is the id set returned by the site-scoped query — anything not in it
 *  (a cross-site or deleted id) is refused (never mutated). Pure. */
export function partitionOwned(requested: string[], owned: Iterable<string>): { present: string[]; missing: string[] } {
  const have = new Set(owned);
  const present: string[] = [], missing: string[] = [];
  for (const id of requested) (have.has(id) ? present : missing).push(id);
  return { present, missing };
}

// ── DAM-3: the collections rollup ─────────────────────────────────────────────
export function collectionsOf(assets: Asset[]): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const a of assets) { const c = (a.collection || '').trim(); if (c) m.set(c, (m.get(c) || 0) + 1); }
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
}

// ── DAM-1/2/6: the library query + on-demand keyword search (no index; ranked) ─
export interface AssetQuery { collection?: string; tag?: string; status?: string; brand?: boolean; q?: string }
export function searchAssets(assets: Asset[], query: AssetQuery): Asset[] {
  let rows = assets.filter((a) => a.asset_status !== 'archived' || query.status === 'archived');
  if (query.collection) rows = rows.filter((a) => (a.collection || '') === query.collection);
  if (query.status) rows = rows.filter((a) => (a.asset_status || 'approved') === query.status);
  if (typeof query.brand === 'boolean') rows = rows.filter((a) => !!a.brand === query.brand);
  if (query.tag) { const t = query.tag.toLowerCase(); rows = rows.filter((a) => (a.tags || []).some((x) => String(x).toLowerCase() === t)); }
  if (query.q && query.q.trim()) {
    const terms = bareLetters(query.q).split(/\s+/).filter(Boolean);   // sales item 413: "cafe" finds the photo of a café
    const scored = rows.map((a) => ({ a, s: assetScore(a, terms) })).filter((x) => x.s > 0);
    scored.sort((x, y) => y.s - x.s);
    return scored.map((x) => x.a);
  }
  return rows;
}
/** On-demand relevance: alt text + tags + metadata + filename. Pure, no index. */
function assetScore(a: Asset, terms: string[]): number {
  const hay = bareLetters([
    a.alt_text || '',
    (a.tags || []).join(' '),
    (a.collection || ''),
    Object.values(a.metadata || {}).map((v) => String(v)).join(' '),
    (a.storage_path || '').split('/').pop() || '',
  ].join(' '));
  let s = 0;
  for (const t of terms) {
    if ((a.tags || []).some((x) => bareLetters(x) === t)) s += 3; // exact tag = strong
    else if (hay.includes(t)) s += 1;
  }
  return s;
}
