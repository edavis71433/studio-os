// ── /assets/* — the Files experience (internally the DAM) ────────────────────
// A lens + lifecycle + usage-awareness over the EXISTING presence_media rows
// (private bucket, EXIF strip, variant pipeline, RLS by site — all reused). This
// is NOT a second store, approval engine, or publisher. Usage is derived from the
// SAME content references the renderer serializes, so "where used" is exactly what
// publishes to the live site. Replace/rollback reuse the media rows + change events
// + the publish/snapshot pipeline; nothing here is duplicated.
//   GET   /assets                 — the library (?collection=&tag=&status=&brand=&q=&limit=)
//   GET   /assets/collections     — collections + counts
//   GET   /assets/health          — plain findings (missing alt, unused, oversized, dupes)
//   GET   /assets/match           — is this file already here? (?hash=&bytes=&width=&height=)
//   POST  /assets/folders/move    — { from, to } rename a folder, or ('' ) take its files out
//   GET   /assets/:id             — one file: metadata + complete where-used + versions
//   GET   /assets/:id/download    — signed original download URL
//   PATCH /assets/:id             — { tags, collection, metadata, brand, alt_text }  (rename/move/favorite)
//   POST  /assets/:id/status      — { action: submit|approve|reject|publish|archive|restore }
//   POST  /assets/:id/replace     — { with } swap a file for a new version, repoint every use; what went out keeps its own (keeps)
//   POST  /assets/:id/rollback    — undo the last replace (restore the prior version)
//   POST  /assets/:id/duplicate   — copy a file
//   DELETE /assets/:id            — move to the Trash (refused while in use; item 218)
//   GET   /assets/trash           — the Trash: each file, when it goes for good, whether the live site still shows it
//   POST  /assets/:id/put-back    — take a file out of the Trash
//   DELETE /assets/:id/forever    — delete a file in the Trash for good (not while the live site shows it)
import { json } from '../../_shared/http.ts';
import { mustRows, svc, svcCount, svcPages } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { trashMedia, signThumb, signDownload, signOriginalImage, copyObject, isImageMime, signSocialCrop, signCutoutSource, mediaUsage, readMediaSettings, STILL_OPENS } from '../lib/media.ts';
import { filePlaces, movePlaces, placesFor, OFF_WEBSITE, readMap, mapUse } from '../lib/file_places.ts';   // builder items 1010 and 1280
import { originalsOf } from '../lib/file_copies.ts';   // builder item 1229
import { readAll } from '../lib/db.ts';
import { postImageIds, swapPostImage } from '../lib/blog.ts';   // builder item 927
import { trashRow, trashedBy, putBack, putBackRefusal, deleteFromTrash, FILE_TRASH_DAYS } from '../lib/media_trash.ts';
import { cutoutConfigured, startCutout, checkCutout, jobFor, idFromJob, isPng, cutoutFailWords, CUTOUT_MODEL, CUTOUT_MAX_SIDE, CUTOUT_MAX_BYTES, type CutoutState } from '../lib/cutout.ts';
import { rateAllow, tooMany } from '../lib/ratelimit.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { editionFromPlan, editionFromSite } from '../commerce/editions.ts';
import { anthropicVisionModel } from '../writer/vision.ts';
import { suggestFromImage } from '../lib/media_suggest.ts';
import { aboutSite, smallCopy } from '../lib/photo_look.ts';   // builder item 776
import { photosNeedingWords, postsFollow } from './photo_words.ts';
import { afterResponseOrNow } from '../lib/after_response.ts';
import { partLost } from '../lib/part_lost.ts';
import { checkAiCeiling, ceilingDenial, recordUsage, recordImageUsage } from '../commerce/metering.ts';
import { loadPlan, draftingDenial } from '../commerce/enforce.ts';
import { imageEditModel, editSizeFor } from '../visual/model.ts';
import { pictureRefused, pictureWorked } from '../visual/refusal.ts';
import type { VisualPlan, PictureSource } from '../visual/contract.ts';
import { saveVisualPlan, attachVariations, getVisualPlan, withPreviews } from '../visual/store.ts';
import {
  searchAssets, collectionsOf, assetHealth, usageMap,
  canDelete, nextAssetStatus, assetApprovalPolicy, displayName, usageSummary, carryForwardMetadata,
  fileKind, isFavorite, isClientUpload, replaceNeedsApproval, fileState, clientsByMedia,
  normalizeBulkRequest, mergeTag, partitionOwned, type Asset, type ApprovalPolicy, type UsageRef, type MediaClient,
  settingsMediaUses, repointSettingsMedia, mediaIdsIn, findRepeats, storageSummary, normalizeFolderMove, folderName, HASH_RE,
  type LibraryItem, type RepeatProbe, type StorageSummary,
} from '../lib/dam.ts';
import { vocabFor } from '../lib/industry_vocab.ts';
import { mediaQuota } from '../lib/media_guard.ts';
import { getTemplate } from '../lib/render.ts';
import { limitFor } from '../lib/site_limits.ts';   // builder item 527
import { socialCropList } from '../lib/social_crops.ts';
import { composeSocialCards, HEADLINE_MAX } from '../lib/social_card.ts';
import { brandFromKit } from '../lib/email_brand.ts';
import { resolveSiteRoleCached } from '../lib/workspace.ts';
import { seesFullWorkspace } from '../lib/site_roles.ts';
import { notifyOwnerOfReviewerDecision } from '../lib/notice.ts';
import { missingColumnSignal } from '../lib/inbound_email.ts';

const ASSET_COLS_BASE = 'id,storage_path,alt_text,width,height,bytes,mime,tags,collection,metadata,content_hash,brand,asset_status,focal_x,focal_y,created_at';
// 0131 adds client_private. Deploy-order tolerance (the 0130 idiom): the wide
// select 400s on a database that has not run the apply pack yet, so the read
// retries the base column list on that precise missing-column signal only —
// files keep flowing, nothing is private until the column exists.
const ASSET_COLS = `${ASSET_COLS_BASE},client_private`;
const LIST_THUMB_CAP = 160;   // sign at most this many thumbnails per list call (bounded latency)

const arr = (r: { json?: unknown }): any[] => (Array.isArray((r as { json?: unknown[] }).json) ? (r as { json: any[] }).json : []);

// ── Round eight (Dec 13 review, L11 #5 and #6): the notes the server trusts on a file ──────────
// Replace, Undo and approval read these from a file's metadata, so only the server writes them:
// PATCH /assets/:id never takes them from the page, and Duplicate never copies them.
const SERVER_META_KEYS = new Set(['replaces', 'replaced_by', 'replaced_at', 'pending_replace', 'submitted_at', 'submitted_by',
  'approved_by', 'approved_at', 'rejected_by', 'rejected_at', 'rolled_back_to', 'rolled_back_at', 'trashed_by', 'upload_check', 'video']);
/** What the page may add to a file's notes beside its name, favourite, caption and description:
 *  the photo editor's record of an edited copy (files.html saveEdited). */
const PAGE_META_KEYS = new Set(['edited_from', 'edited_from_name', 'edited_at', 'edits']);
const PAGE_META_BYTES = 8_000;
SERVER_META_KEYS.add('copy_of').add('words_were').add('copy_from');   // builder item 776: whose words a copied photo has; 1231: the photo a site copy took it from
SERVER_META_KEYS.add('original_owners').add('may_go_to').add('made_from');   // sales items 518 and 529, builder item 1229: what it was made from, whose that was, and who it may go to (lib/file_owners.ts)
/** A copy's notes with that written in, from its own notes and what the file it is made of kept (`was`). */
async function withOriginalOwners(siteId: string, meta: Record<string, unknown>, was: unknown = meta.original_owners): Promise<Record<string, unknown>> {
  const { original_owners: _, ...rest } = meta;
  const { originalOwners } = await import('../lib/file_owners.ts');
  const who = await originalOwners(siteId, { ...rest, original_owners: was });
  return Object.keys(who).length ? { ...rest, original_owners: who } : rest;
}
/** The page's own notes from a PATCH, or null when they are too big. Pure. */
export function pageMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([k]) => PAGE_META_KEYS.has(k)));
  return JSON.stringify(out).length > PAGE_META_BYTES ? null : out;
}
/** A file's notes without the server's own. Pure. */
const withoutServerMeta = (meta: unknown): Record<string, unknown> => Object.fromEntries(Object.entries((meta && typeof meta === 'object' ? meta : {}) as Record<string, unknown>).filter(([k]) => !SERVER_META_KEYS.has(k)));

// ── file naming on the OPERATOR side ─────────────────────────────────────────
// displayName's alt_text rung — the one that recovers a file's REAL uploaded
// filename — is opt-in, because filenames routinely carry client identity and an
// agency site holds every bridged client's uploads in one table. /assets is
// operator-only (not in reviewerAllowed, routes/workspace.ts), so this file
// opts in, and beside it only the Email box's file list (lib/file_owners.ts, sales item 391). A /portal/* or /client/* surface must call
// displayName() plain, which is why the flag lives here and not at the default.
const fileName = (a: Asset, hint?: string | null): string => displayName(a, { hint, fromAltText: true });

/** One presence_media read with the 0131 column, retried on the base list when
 *  the column is not there yet (never on any other failure). */
async function readMedia(pathFor: (cols: string) => string) {
  let r = await svc(pathFor(ASSET_COLS));
  if (!r.ok && missingColumnSignal(r.json, r.text, 'client_private')) r = await svc(pathFor(ASSET_COLS_BASE));
  return r;
}
const ASSET_PAGE = 1000;
async function loadAssets(siteId: string): Promise<Asset[]> {
  const r = await readMedia((cols) => `presence_media?site_id=eq.${siteId}&deleted_at=is.null&select=${cols}&order=created_at.desc&limit=${ASSET_PAGE}`);
  return arr(r) as Asset[];
}
async function loadAsset(siteId: string, id: string, includeDeleted: boolean | 'opens' = false): Promise<Asset | null> {
  const del = includeDeleted === 'opens' ? `&${STILL_OPENS}` : includeDeleted ? '' : '&deleted_at=is.null';
  const r = await readMedia((cols) => `presence_media?id=eq.${id}&site_id=eq.${siteId}${del}&select=${cols}&limit=1`);
  return (arr(r)[0] as Asset) || null;
}

// ── the complete, authoritative usage graph — mirrors serializer.ts exactly ───
// Item 115: every place the RENDERER resolves a media id — the logo, cover and
// share image, every section on every page (a linked saved section through its
// library item) and each page's own share image (settingsMediaUses) — plus
// services and updates (the cover, and a photo inside the words: item 927); and, off
// the website, the Brand Kit logo, saved sections no page shows, and project files.
// Returns labelled refs per media id.
// `complete` is false when a read that could name a use failed: Delete then
// refuses instead of trusting a list with a hole in it, and nothing in the Trash
// goes for good (builder item 674). The saved sections count too: a photo only one
// of them shows was deleted on a day they couldn't be read.
const SETTINGS_MEDIA_COLS = 'logo_media_id,og_media_id,cover_media_id,blocks,pages,page_seo,brand_kit,industry_key';
interface Refs { map: Map<string, UsageRef[]>; complete: boolean; library: LibraryItem[]; offeringLabel: string; settings: Record<string, unknown> | null }
async function referencedRefs(site: Pick<SiteRow, 'id'>): Promise<Refs> {
  const [settingsR, offs, posts, inWords, dels, libR] = await Promise.all([
    // item 158 (0184): with the site icon, and the blog's authors (0181); a database without one reads the rest
    readMediaSettings(site.id, SETTINGS_MEDIA_COLS),
    svc(`presence_offerings?site_id=eq.${site.id}&deleted_at=is.null&media_id=not.is.null&select=media_id,name,is_visible`),
    svc(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&hero_media_id=not.is.null&select=id,hero_media_id,title,status`),
    // builder item 927: the updates with a photo on a line inside their words. Delete looked for these; this list didn't
    readAll(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&body_md=ilike.*media:*&select=id,title,status,body_md`, { order: 'created_at.asc' }).then((g) => ({ ok: !g.cut, json: g.rows }), () => ({ ok: false, json: null })),
    // round eight (report L11 #17): every project file, a page at a time; the read asked for 2,000 and the database gives 1,000
    svcPages(`presence_deliverables?site_id=eq.${site.id}&deleted_at=is.null&select=media_id,title`, 'created_at.asc,id').then((g) => (g && !g.truncated ? { ok: true, json: g.rows } : { ok: false, json: null })),
    svc(`presence_content_library?site_id=eq.${site.id}&select=id,name,payload&limit=500`),
  ]);
  const settings = (arr(settingsR)[0] as Record<string, unknown> | undefined) || null;
  const library = libR.ok ? (arr(libR) as LibraryItem[]) : [];
  const offeringLabel = vocabFor(settings?.industry_key as string | undefined).offeringLabel;
  const map = settingsMediaUses(settings, { library, offeringLabel });
  const add = (id: string | null | undefined, ref: UsageRef) => { if (!id) return; const k = String(id).toLowerCase(); map.set(k, [...(map.get(k) || []), ref]); };
  for (const o of arr(offs)) add(o.media_id, { surface: 'services', label: `“${o.name}” on your ${offeringLabel} page${o.is_visible === false ? ' (hidden)' : ''}`, live: false });
  const inPost = new Set<string>();   // an update that shows one photo as its cover and in its words is one place
  for (const p of [...arr(posts), ...arr(inWords)]) for (const id of [p.hero_media_id, ...postImageIds(p.body_md)]) {
    const one = `${p.id} ${String(id || '').toLowerCase()}`;
    if (!id || inPost.has(one)) continue;
    inPost.add(one);
    add(id, { surface: 'blog', label: `the update “${p.title}”${p.status !== 'published' ? ' (draft)' : ''}`, live: false });
  }
  for (const d of arr(dels)) add(d.media_id, { surface: 'project', label: `the project file “${String(d.title || '').trim() || 'Untitled'}”`, live: false, site: false });
  return { map, complete: settingsR.ok && offs.ok && posts.ok && inWords.ok && dels.ok && libR.ok, library, offeringLabel, settings };
}
/** Ids used ON THE WEBSITE — the "On your site" column, health's "not on your
 *  site", and whether a Replace touches the live site. Builder item 1280: with the map drawn of the address (mapOf), which
 *  is never in `map` itself: what is there can't be deleted, and the sweep would put a deleted one back (draftUses). */
function siteRefs(map: Map<string, UsageRef[]>, drawn?: ReturnType<typeof mapUse>): Set<string> {
  return new Set([...[...map].filter(([, refs]) => refs.some((r) => r.site !== false)).map(([id]) => id), ...(drawn ? [drawn.id] : [])]);
}
/** The map drawn of the address where a page shows it, null when none does, undefined when that couldn't be read. */
const mapOf = async (site: Pick<SiteRow, 'id'>, uses: Promise<Refs>) => { const [read, u] = await Promise.all([readMap(site.id), uses]); return read ? mapUse(read, u.settings, u.library) : undefined; };

/** The media ids actually on the CURRENT live site — the live snapshot's manifest.
 *  Lets "where used" distinguish live vs pending-next-publish. */
export async function liveMediaIds(site: Pick<SiteRow, 'id'>): Promise<Set<string>> {
  return (await liveMediaIdsIfRead(site)) ?? new Set();
}
/** The same, or null when it couldn't be read. Builder item 674: what deletes for good asks this one. A read that failed
 *  gave an empty list, which said the live site shows none of them, and a photo it does show was deleted for good. */
export async function liveMediaIdsIfRead(site: Pick<SiteRow, 'id'>): Promise<Set<string> | null> {
  try {
    const pub = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
    if (!pub.ok || !Array.isArray(pub.json)) return null;
    const snapId = arr(pub)[0]?.snapshot_id;
    if (!snapId) return new Set();
    const snap = await svc(`presence_snapshots?id=eq.${snapId}&select=media_manifest&limit=1`);
    if (!snap.ok || !Array.isArray(snap.json)) return null;
    const mm = arr(snap)[0]?.media_manifest;
    return new Set(Array.isArray(mm) ? mm.map((m: any) => m.media_id).filter(Boolean) : []);
  } catch { return null; }
}

// ── the CLIENT dimension: which of my clients does this file belong to? ──────
// "Files should be able to be organized and filtered by client — not all just
// there at once." No migration: the linkage already exists as three indexed
// reads, ALL on this same site — a project file is recorded as a deliverable
// (presence_deliverables: media_id, project_id, title; 0076), and the
// agency↔customer bridge (presence_service_links, UNIQUE per project; 0079)
// names the customer that project is delivered for.
//
// This is deliberately NOT the ?client= / x-dds-scope-site path. That switches
// TENANT to the client's own presence_sites row, whose media is their WEBSITE's
// — a different, unrelated set of files. The files a client sent this studio
// live here, on the agency site (client_delivery.ts uploads to agency_site_id).
//
// OPERATOR-ONLY. GET /assets is not in reviewerAllowed (routes/workspace.ts), so a
// client_reviewer gets 403 before reaching this; and this map is built HERE, in
// the operator handler, so no /client/* response can ever carry it.
//
// DEGRADATION CONTRACT — read this before touching the hops below. The client
// dimension is an ORGANIZER over a file list that must ALWAYS render, so no
// failure here may cost the owner their files. But svc() does NOT throw on a
// non-2xx: it returns { ok:false, json:null }, so a bare try/catch never sees a
// failed read — it just yields []. Each hop is therefore checked EXPLICITLY, and
// any failure degrades to an EMPTY map (no client dimension at all) plus one log
// line naming the hop. Never a HALF map: a file whose client we resolved but
// whose NAME we lost is precisely the row a consumer would mislabel.
const DELIVERABLE_CAP = 2000;   // rows hop 1 reads (see the saturation warning below)
const IN_CHUNK = 100;   // ids per `in.()`. 100 uuids ≈ 3.7KB of query string — inside the
                        // ~8KB request-line limit typical of the proxy in front of PostgREST.
                        // The 2000 ids hop 1 can yield are ~74KB unchunked: a hard failure.

/** Read an `in.(…)` filter in bounded chunks, in parallel. `pathFor` receives one
 *  comma-joined id list and returns the FULL PostgREST path (so each call site keeps
 *  its own scoping filters literal and greppable). Returns null if ANY chunk failed —
 *  the caller must then degrade wholesale, never to a partial, mislabelling map. */
async function svcInChunks(pathFor: (ids: string) => string, ids: string[]): Promise<any[] | null> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) chunks.push(ids.slice(i, i + IN_CHUNK));
  const reads = await Promise.all(chunks.map((c) => svc(pathFor(c.join(',')))));
  if (reads.some((r) => !r.ok)) return null;
  return reads.flatMap((r) => arr(r));
}

/** Builder item 1229: the empty map a failed read gives, told apart from "no file is a client's" (couldNotRead). */
const UNREAD = new WeakSet<Map<string, MediaClient>>();
const unreadMap = (): Map<string, MediaClient> => { const none = new Map<string, MediaClient>(); UNREAD.add(none); return none; };
/** Builder item 1229: whose the copies are, and what a client sent that is on no project now. The join above sees only the
 *  files on a client's project, so a copy of one read "Studio", was offered for another client's proposal, and could be made the studio's own
 *  share picture. Adds them to `byClient`; `unknown` holds the ones nobody can tell, or couldn't be read, never called the
 *  studio's own; `unread`: whose any of them is couldn't be read (a website with no clients of its own has nothing to say
 *  about that). Never costs the list: it only ever adds to it. */
async function andCopies(site: SiteRow, files: Asset[], byClient: Map<string, MediaClient>): Promise<{ unknown: Set<string>; unread: boolean }> {
  if (UNREAD.has(byClient)) {
    const any = await svc(`presence_service_links?agency_site_id=eq.${site.id}&select=project_id&limit=1`).catch(() => null);
    return { unknown: new Set(), unread: !any?.ok || arr(any).length > 0 };
  }
  const ask = files.filter((f) => !byClient.has(f.id) && (originalsOf(f.metadata).length || isClientUpload(f)));
  if (!ask.length) return { unknown: new Set(), unread: false };
  try {
    const { ownersToShow } = await import('../lib/file_owners.ts');
    const { by, unknown } = await ownersToShow(site.id, ask);
    for (const [id, c] of by) byClient.set(id, { ...c, project_id: '', title: '' });
    return { unknown, unread: false };
  } catch (e) {
    console.error(`[assets] whose the copies are: ${String((e as Error)?.message || e)}`);
    return { unknown: new Set(ask.map((f) => f.id)), unread: false };
  }
}

/** Whose work each file is; with `only`, that one file's (builder item 596: its own panel asks too). */
async function clientByMedia(site: SiteRow, only?: string): Promise<Map<string, MediaClient>> {
  // one log, naming the hop — the silence this replaces made a whole-library
  // mislabel look exactly like a studio that simply has no client files
  const bail = (hop: string): Map<string, MediaClient> => {
    console.error(`[assets] client dimension unavailable — ${hop} failed. The file list is unaffected; files are simply not grouped by client this read.`);
    return unreadMap();
  };
  try {
    // Hop 1 — this site's LIVE deliverables. `deleted_at=is.null` is load-bearing:
    // a deleted deliverable must never attribute its media to that client, and being
    // OLDER it would outrank a live one under the first-wins rule in clientsByMedia.
    // `id` is the tiebreaker, not decoration: rows written in one transaction share
    // created_at and PostgREST's order between them is undefined, so without it
    // "first wins" is not a total order and two reads can attribute differently.
    const dlR = await svc(`presence_deliverables?site_id=eq.${site.id}&deleted_at=is.null${only ? `&media_id=eq.${only}` : ''}&select=media_id,project_id,title,created_at&order=created_at.asc,id.asc&limit=${DELIVERABLE_CAP}`);
    if (!dlR.ok) return bail('hop 1 (deliverables)');
    const dl = arr(dlR);
    if (!dl.length) return new Map();
    // F9: the cap is ASCENDING, so saturating it drops the NEWEST deliverables —
    // the recent work most likely to be looked at. Those files stay in the list,
    // they simply lose their client label. Not silent any more; raising the cap
    // properly needs a keyset page on (created_at,id), which is a change of its own.
    if (dl.length >= DELIVERABLE_CAP) console.warn(`[assets] client dimension: the ${DELIVERABLE_CAP}-deliverable read SATURATED — the most recent deliverables are not attributed this read.`);
    const projectIds = [...new Set(dl.map((d) => String(d.project_id || '')).filter(Boolean))];
    if (!projectIds.length) return new Map();
    // Hop 2 — the agency↔customer bridge. DELIBERATELY WITHOUT `status=eq.active`,
    // and it is the only presence_service_links read in the codebase that omits it.
    // Every sibling read (service_bridge.ts, workspace.ts, crm.ts, client_delivery.ts,
    // project_comms.ts, inbound_email.ts) is answering "may this customer act NOW?",
    // where an ended relationship must not grant access. This read answers a
    // different, historical question — "whose work is this file?" — and a file
    // delivered to a client three years ago is still THEIR work. Filtering to active
    // would silently re-file a former client's whole body of work under "Studio",
    // which is a false claim of authorship, not a safety win. No access is granted
    // here: the map only ever labels rows in the operator's own file list.
    // Pinned by tests/presence/client_delivery_routes_test.mjs — do not "fix" this
    // into active-only without changing that test on purpose.
    const links = await svcInChunks(
      (ids) => `presence_service_links?agency_site_id=eq.${site.id}&project_id=in.(${ids})&select=project_id,customer_client_id&limit=${IN_CHUNK}`,
      projectIds,
    );
    if (!links) return bail('hop 2 (service links)');
    const clientIds = [...new Set(links.map((l) => String(l.customer_client_id || '')).filter(Boolean))];
    if (!clientIds.length) return new Map();
    // Hop 3 — the names. Chunked for the same reason, and checked for the same one:
    // a failure here used to leave every client file with client_name:'' — which the
    // roster then read as "no client at all" and labelled "Studio".
    const clients = await svcInChunks((ids) => `clients?id=in.(${ids})&select=id,name&limit=${IN_CHUNK}`, clientIds);
    if (!clients) return bail('hop 3 (client names)');
    return clientsByMedia(dl, links, clients);
  } catch (e) {
    // the client dimension is an ORGANIZER — its failure must never cost the owner their file list
    console.error(`[assets] client dimension unavailable — ${String((e as Error)?.message || e)}. The file list is unaffected.`);
    return unreadMap();
  }
}

async function policyFor(site: SiteRow): Promise<ApprovalPolicy> {
  try {
    const ent = await svc(`presence_entitlements?client_id=eq.${encodeURIComponent(site.client_id)}&product=eq.presence&select=plan&limit=1`);
    const plan = arr(ent)[0]?.plan;
    const ed = plan ? editionFromPlan(String(plan)) : editionFromSite(site.edition, {});
    return assetApprovalPolicy({ isEnterprise: ed === 'enterprise', isAgency: ed === 'agency' });
  } catch { return 'immediate'; }
}

/** Shape one asset for the UI (calm, customer-facing fields). */
function present(a: Asset, opts: { in_use?: boolean; thumb?: string | null; client?: MediaClient | null; whose_unknown?: boolean } = {}) {
  const meta = (a.metadata || {}) as Record<string, unknown>;
  const c = opts.client || null;
  return {
    ...a,
    // the deliverable's title is the LAST name rung — it only speaks for a file
    // that has no title, no alt text and no readable storage basename of its own
    name: fileName(a, c?.title),
    kind: fileKind(a.mime),
    favorite: isFavorite(a),
    in_use: opts.in_use,
    thumb: opts.thumb ?? undefined,
    // client-upload provenance (the "by client" chip): the client door stamps the
    // media row's metadata; surface the explicit boolean here so the UI contract
    // never depends on string-matching the note. Additive; omitted when false.
    client_upload: isClientUpload(a) ? true : undefined,
    // WHICH client's work this file belongs to, from the delivery graph. Additive
    // and optional in exactly the same way — omitted entirely when the file was
    // never delivered on a linked project (the studio's own brand marks and site
    // photography), which the roster groups under "Studio". Operator-only: only
    // handleAssetsList and handleAssetDetail pass `client`, and /assets is never reviewer-reachable.
    client_id: c?.client_id || undefined,
    client_name: c?.client_name || undefined,
    project_id: c?.project_id || undefined,
    // builder item 1229: nobody can tell whose it is (a copy whose first file is gone, with nothing written down), so it is
    // never shown as the studio's own. Additive like the three above.
    whose_unknown: opts.whose_unknown ? true : undefined,
    // 0131: private to that client — out of the shared views and the site picker.
    // Additive like the two above: omitted when false, absent pre-migration.
    client_private: a.client_private === true ? true : undefined,
    // DAM-2: approval state + who/when, from reused metadata (no new columns)
    state: fileState(a.asset_status, !!opts.in_use, !!meta.pending_replace),
    approval: { approved_by: meta.approved_by || null, approved_at: meta.approved_at || null, submitted_by: meta.submitted_by || null, submitted_at: meta.submitted_at || null, pending_replace: !!meta.pending_replace },
  };
}

// ── the library ──────────────────────────────────────────────────────────────
export async function handleAssetsList(req: Request, site: SiteRow, cors: Record<string, string>) {
  const url = new URL(req.url);
  const uses = referencedRefs(site);
  const [assets, refInfo, live, byClient, trash, drawn] = await Promise.all([loadAssets(site.id), uses, liveMediaIds(site), clientByMedia(site),
    svcCount(`presence_media?site_id=eq.${site.id}&trashed_at=not.is.null`), mapOf(site, uses)]);   // item 218: the Trash chip's count; null before 0225
  const refs = siteRefs(refInfo.map, drawn);
  const rows = searchAssets(assets, {
    collection: url.searchParams.get('collection') || undefined,
    tag: url.searchParams.get('tag') || undefined,
    status: url.searchParams.get('status') || undefined,
    brand: url.searchParams.has('brand') ? url.searchParams.get('brand') === 'true' : undefined,
    q: url.searchParams.get('q') || undefined,
  });
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '160', 10) || 160, 1), 500);
  const page = rows.slice(0, limit);
  // sign thumbnails for the visible page only (bounded), in parallel
  const [thumbs, copies] = await Promise.all([Promise.all(page.slice(0, LIST_THUMB_CAP).map((a) => signThumb(a.storage_path, a.mime || ''))), andCopies(site, page, byClient)]);
  const used = usageMap(page, refs);
  return json({ data: {
    assets: page.map((a, i) => present(a, { in_use: used[a.id], thumb: i < LIST_THUMB_CAP ? thumbs[i] : null, client: byClient.get(a.id), whose_unknown: copies.unknown.has(a.id) })),
    ...(copies.unread ? { whose_unread: true } : {}),   // builder item 1229: whose each file is couldn't be read, so no page takes one for the studio's own
    total: assets.length, shown: page.length,
    live_count: [...live].length,
    policy: await policyFor(site),
    storage: await storageFor(site, assets),
    trash,
  } }, 200, cors);
}

// Items 56 + 115: the storage meter reads the rows and the limits the upload
// door refuses on — the template's file cap (routes/media.ts) and the site quota
// (createUpload). loadAssets is every live row, archived and private included, up to
// its 1,000-row page; a full page may not be all of them, so then the database counts
// and sums them (item 144), the way the upload door does.
async function storageFor(site: SiteRow, assets: Asset[]): Promise<StorageSummary> {
  const q = mediaQuota();
  const cap = limitFor(getTemplate(site.template_slug, site.template_version)?.manifest, 'media');   // builder item 527: 500 a site, as the upload door
  const totals = assets.length >= ASSET_PAGE ? await mediaUsage(site.id) : null;
  return storageSummary(assets, { maxBytes: q.maxBytes, maxFiles: Math.min(cap, q.maxFiles) }, totals);
}

export async function handleAssetsCollections(site: SiteRow, cors: Record<string, string>) {
  // item 56: a folder's count is what opening it shows — an archived file sits in
  // Archive, and a client-private one only under its client, never a shared view
  const rows = (await loadAssets(site.id)).filter((a) => a.asset_status !== 'archived' && a.client_private !== true);
  return json({ data: collectionsOf(rows) }, 200, cors);
}
export async function handleAssetsHealth(site: SiteRow, cors: Record<string, string>) {
  // builder item 776: "need a description" is the photo words screen's own count (was: words under three
  // letters, which the database refuses, so it never showed); one that couldn't be made is left out
  const uses = referencedRefs(site);
  const [assets, refInfo, needWords, drawn] = await Promise.all([loadAssets(site.id), uses, photosNeedingWords(site.id), mapOf(site, uses)]);
  return json({ data: { findings: assetHealth(assets, siteRefs(refInfo.map, drawn), needWords) } }, 200, cors);
}

// ── item 115: is this file already here? ─────────────────────────────────────
// The page hashes a file before it uploads it and asks first, so a photo already
// in Files is named instead of quietly stored twice. Two narrow reads: the hash
// (indexed since 0063), and the exact size and dimensions for rows from before
// any door wrote a hash. findRepeats decides what counts as the same file.
async function sameContentRows(siteId: string, p: RepeatProbe): Promise<Asset[]> {
  const reads: Array<Promise<{ ok: boolean; json?: unknown }>> = [];
  if (p.hash && HASH_RE.test(p.hash)) reads.push(readMedia((cols) => `presence_media?site_id=eq.${siteId}&deleted_at=is.null&content_hash=eq.${p.hash}&select=${cols}&order=created_at.asc&limit=10`));
  if (p.bytes && p.width && p.height) reads.push(readMedia((cols) => `presence_media?site_id=eq.${siteId}&deleted_at=is.null&bytes=eq.${p.bytes}&width=eq.${p.width}&height=eq.${p.height}&select=${cols}&order=created_at.asc&limit=10`));
  return (await Promise.all(reads)).flatMap((r) => arr(r)) as Asset[];
}
function probeOf(url: URL): RepeatProbe {
  const int = (k: string) => { const n = Number(url.searchParams.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
  const hash = String(url.searchParams.get('hash') || '').toLowerCase();
  return { hash: HASH_RE.test(hash) ? hash : null, bytes: int('bytes'), width: int('width'), height: int('height') };
}
export async function handleAssetsMatch(req: Request, site: SiteRow, cors: Record<string, string>) {
  const probe = probeOf(new URL(req.url));
  const best = findRepeats(await sameContentRows(site.id, probe), probe)[0];
  if (!best) return json({ data: { match: null } }, 200, cors);
  const a = best.asset;
  return json({ data: { match: {
    id: a.id, name: fileName(a), kind: fileKind(a.mime), exact: best.match === 'exact', created_at: a.created_at,
    folder: a.collection || '', archived: a.asset_status === 'archived', client_private: a.client_private === true ? true : undefined,
    thumb: await signThumb(a.storage_path, a.mime || ''),
  } } }, 200, cors);
}

// ── item 56: rename a folder, fold it into another, or take its files out ────
// A folder is the `collection` its files carry, so this is ONE site-scoped write
// over every live file in it — archived ones too, or restoring one would bring
// the old name back.
export async function handleAssetsFolderMove(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: unknown = {}; try { body = await req.json(); } catch { /* */ }
  const norm = normalizeFolderMove(body);
  if (!norm.ok) return json({ error: norm.error, message: norm.message }, 400, cors);
  const r = await svc(`presence_media?site_id=eq.${site.id}&deleted_at=is.null&collection=eq.${encodeURIComponent(norm.from)}&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ collection: norm.to }),
  });
  if (!r.ok) return json({ error: 'write_failed', message: 'That didn’t save — try again.' }, 502, cors);
  const moved = arr(r).length;
  if (moved) {
    const files = `${moved} file${moved === 1 ? '' : 's'}`;
    await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: arr(r)[0].id, action: 'update', summary: norm.to ? `Moved ${files} from the folder “${norm.from}” to “${norm.to}”` : `Took ${files} out of the folder “${norm.from}”`, principal, provenance: 'human', fields: ['collection'] });
  }
  return json({ data: { ok: true, from: norm.from, to: norm.to, moved } }, 200, cors);
}

// ── bulk actions — one move applied to a SELECTION (add a tag / move to a
//    collection / archive / approve) ─────────────────────────────────────────
// As the library grows the owner needs to act on many files at once. This is a
// BATCH of the existing per-asset moves, not a parallel system: tag/collection use
// the same normalization as the PATCH; archive/approve use the same nextAssetStatus
// lifecycle + policy + approve stamp. Bounded (≤ MAX_BULK_IDS), site-scoped (a single
// site-scoped load — any id the site doesn't own lands in `missing`, never touched),
// and returns a per-id result summary. One summary change event, not N.
export async function handleAssetsBulk(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: unknown = {}; try { body = await req.json(); } catch { /* */ }
  const norm = normalizeBulkRequest(body);
  if (!norm.ok) return json({ error: norm.error, message: norm.message }, 400, cors);
  const { action, ids } = norm;

  // A client reviewer may only approve; anything else is an owner/editor move.
  const role = await resolveSiteRoleCached(principal, principal.jwt || '', site.id);
  if (role === 'client_reviewer' && action !== 'approve') {
    return json({ error: 'forbidden', message: 'A reviewer can approve — nothing else.' }, 403, cors);
  }

  // Site-scoped load: the ONLY rows we can touch are this site's, live (not deleted).
  const loaded = await svc(`presence_media?id=in.(${ids.join(',')})&site_id=eq.${site.id}&deleted_at=is.null&select=id,tags,collection,asset_status,metadata`);
  const rows = arr(loaded) as Array<{ id: string; tags?: string[] | null; collection?: string | null; asset_status?: string | null; metadata?: Record<string, unknown> | null }>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const { missing } = partitionOwned(ids, byId.keys());

  const policy = action === 'approve' ? await policyFor(site) : 'immediate';
  const now = new Date().toISOString();
  const who = principal.email || principal.userId || '';
  const results: Array<{ id: string; ok: boolean; status?: string; reason?: string }> = [];
  let applied = 0;

  for (const id of ids) {
    const row = byId.get(id);
    if (!row) { results.push({ id, ok: false, reason: 'not_found' }); continue; }
    try {
      if (action === 'tag') {
        const next = mergeTag(row.tags, norm.tag!);
        if (!next) { results.push({ id, ok: true, reason: 'unchanged' }); continue; }
        const r = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null`, { method: 'PATCH', body: JSON.stringify({ tags: next }) });
        if (r.ok) { applied++; results.push({ id, ok: true }); } else results.push({ id, ok: false, reason: 'write_failed' });
      } else if (action === 'collection') {
        if ((row.collection || '') === norm.collection) { results.push({ id, ok: true, reason: 'unchanged' }); continue; }
        const r = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null`, { method: 'PATCH', body: JSON.stringify({ collection: norm.collection }) });
        if (r.ok) { applied++; results.push({ id, ok: true }); } else results.push({ id, ok: false, reason: 'write_failed' });
      } else {
        // archive | approve — the SAME lifecycle transition + policy as the per-asset route
        const to = nextAssetStatus(row.asset_status || 'approved', action, policy);
        if (!to) { results.push({ id, ok: true, reason: 'not_applicable' }); continue; }   // e.g. already approved/archived
        const stamp: Record<string, unknown> = { asset_status: to };
        if (action === 'approve') stamp.metadata = { ...((row.metadata as Record<string, unknown>) || {}), approved_by: who, approved_at: now };
        const r = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null`, { method: 'PATCH', body: JSON.stringify(stamp) });
        if (r.ok) { applied++; results.push({ id, ok: true, status: to }); } else results.push({ id, ok: false, reason: 'write_failed' });
      }
    } catch { results.push({ id, ok: false, reason: 'write_failed' }); }
  }

  if (applied > 0) {
    const label = action === 'tag' ? `Tagged ${applied} file${applied === 1 ? '' : 's'} “${norm.tag}”`
      : action === 'collection' ? (norm.collection ? `Moved ${applied} file${applied === 1 ? '' : 's'} to “${norm.collection}”` : `Took ${applied} file${applied === 1 ? '' : 's'} out of their folders`)
      : action === 'archive' ? `Archived ${applied} file${applied === 1 ? '' : 's'}`
      : `Approved ${applied} file${applied === 1 ? '' : 's'}`;
    await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: rows[0]?.id || site.id, action: 'update', summary: label, principal, provenance: 'human', fields: ['bulk', action] });
  }
  return json({ data: { ok: true, action, applied, requested: ids.length, missing, results } }, 200, cors);
}

// ── social sizes: focal-aware crops for one image (square / portrait / story / OG)
// The DIMENSIONS come from visual/contract.ts (Visual Studio's specs). Each URL is a
// short-lived signed transform from the SAME self-hosted Supabase image pipeline used
// for the width variants — width + height + cover (a real height crop), never an
// external origin. object_position gives a faithful focal preview; the focal geometry
// is exposed for any consumer that crops by rect. To USE one as the share image, point
// settings.og_media_id at this asset (the existing assignment) — the published site
// then serves it as the link-preview image. */
export async function handleAssetSocial(site: SiteRow, id: string, cors: Record<string, string>) {
  const asset = await loadAsset(site.id, id);
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  if (!isImageMime(asset.mime || '')) {
    return json({ error: 'not_an_image', message: 'Social sizes are for photos — this file isn’t an image.' }, 400, cors);
  }
  const focal = { x: Number((asset as any).focal_x), y: Number((asset as any).focal_y) };
  const list = socialCropList(focal, { width: asset.width, height: asset.height });
  // Sign each crop from the private bucket, in parallel (bounded: 4 ratios) — plus
  // ONE untransformed URL for the same object. All four crops share it: a transform
  // that can't be served fails the same way for every ratio, and the original is the
  // one thing that still shows the owner their photo. A fifth sign, not four more.
  const [urls, fallback] = await Promise.all([
    Promise.all(list.map((c) => signSocialCrop(asset.storage_path, asset.mime || '', { width: c.width, height: c.height }))),
    signOriginalImage(asset.storage_path, asset.mime || ''),
  ]);
  const crops = list.map((c, i) => ({ ...c, url: urls[i] }));
  const used = await currentUses(site, id);
  return json({ data: { crops, fallback_url: fallback, focal: list[0]?.object_position || '50% 50%', is_share_image: used.og, is_site_icon: used.icon } }, 200, cors);
}
// Is this picture the share image, or (builder list item 158) the site's tab icon? Before 0184
// there is no icon column, so the read steps down and the share image still answers.
async function currentUses(site: SiteRow, id: string): Promise<{ og: boolean; icon: boolean }> {
  try {
    let s = await svc(`presence_settings?site_id=eq.${site.id}&select=og_media_id,icon_media_id&limit=1`);
    const row = arr(s)[0] || {};
    return { og: row.og_media_id === id, icon: row.icon_media_id === id };
  } catch { return { og: false, icon: false }; }
}

// ── G31: branded social cards — one photo → many platform formats, COMPOSED ──
// A step beyond /assets/:id/social (bare crops): each card re-lays out the photo
// PLUS the owner's brand — accent bar (Brand Kit, contrast-derived exactly like
// the email shell), logo, business name, optional headline — per platform preset
// (Instagram / story / Facebook / X / Pinterest). The composer is pure SVG
// (lib/social_card.ts): the photo and logo ride short-lived signed variant URLs
// from the SAME self-hosted pipeline as everything else — never an external
// origin, nothing rasterized server-side, everything entity-escaped. Drafting-
// class plan gate (same boundary as the other drafting quick actions): Monitor
// watches, it doesn't produce collateral.
const CARD_SOURCE_WIDTH = 1600;   // one uncropped variant feeds every preset
const CARD_LOGO_WIDTH = 320;      // the logo rides small in the brand bar

export async function handleAssetCards(req: Request, site: SiteRow, id: string, cors: Record<string, string>) {
  const asset = await loadAsset(site.id, id);
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  if (!isImageMime(asset.mime || '')) {
    return json({ error: 'not_an_image', message: 'Branded cards are for photos — this file isn’t an image.' }, 400, cors);
  }
  const denied = draftingDenial(await loadPlan(site.client_id), cors);
  if (denied) return denied;

  const url = new URL(req.url);
  const headline = String(url.searchParams.get('headline') || '').replace(/\s+/g, ' ').trim().slice(0, HEADLINE_MAX);

  // The brand: Brand Kit + business name (the same two reads the email shell
  // makes) + the logo the kit/site points at. All existing rows — nothing new.
  const [settingsR, identityR] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=brand_kit,logo_media_id&limit=1`),
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`),
  ]);
  const settings = arr(settingsR)[0] || {};
  const kit = (settings.brand_kit && typeof settings.brand_kit === 'object' ? settings.brand_kit : null) as { primary?: string; logo_media_id?: string } | null;
  const businessName = String(arr(identityR)[0]?.business_name || '').trim();
  const brand = brandFromKit(kit, null);   // accent + accentDark only — the card shows the OWNER's name, never a default
  const logoId = String(kit?.logo_media_id || settings.logo_media_id || '');

  // Sign the uncropped photo variant + (when set and an image) the logo — the
  // same private-bucket transform pipeline as thumbnails and crops.
  const logoAsset = /^[0-9a-f-]{36}$/.test(logoId) ? await loadAsset(site.id, logoId) : null;
  const [photoUrl, logoUrl] = await Promise.all([
    signThumb(asset.storage_path, asset.mime || '', CARD_SOURCE_WIDTH),
    logoAsset && isImageMime(logoAsset.mime || '') ? signThumb(logoAsset.storage_path, logoAsset.mime || '', CARD_LOGO_WIDTH) : Promise.resolve(null),
  ]);
  if (!photoUrl) return json({ error: 'image_unreadable', message: 'We couldn’t prepare that photo just now — try again in a moment.' }, 502, cors);

  const cards = composeSocialCards({
    media: {
      url: photoUrl, width: asset.width, height: asset.height,
      focal: { x: Number((asset as any).focal_x), y: Number((asset as any).focal_y) },
      alt: asset.alt_text || '',
    },
    brand: { accent: brand.accent, accent_dark: brand.accentDark, logo_url: logoUrl },
    business_name: businessName,
    headline,
  });
  return json({ data: { cards, business_name: businessName, headline } }, 200, cors);
}

// ── one file: the detail panel (metadata + complete where-used + versions) ────
export async function handleAssetDetail(site: SiteRow, id: string, cors: Record<string, string>, websiteSeat = false) {
  const asset = await loadAsset(site.id, id);
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  const probe: RepeatProbe = { hash: asset.content_hash || null, bytes: asset.bytes, width: asset.width, height: asset.height };
  const uses = referencedRefs(site);
  const [refInfo, live, byClient, thumb, thumbFallback, download, twins, places, drawn] = await Promise.all([
    // builder item 596: whose file it is. Without it the panel took a client's photo for the studio's own: no name, no
    // "private" switch, and buttons that set the studio's own website's share picture and icon
    uses, liveMediaIds(site), clientByMedia(site, asset.id),
    signThumb(asset.storage_path, asset.mime || ''),
    // the untransformed original, so the panel's big preview has somewhere honest
    // to go when the transformed one won't load (see lib/media.ts signOriginal)
    signOriginalImage(asset.storage_path, asset.mime || ''),
    signDownload(asset.storage_path, `${fileName(asset)}`),
    sameContentRows(site.id, probe),
    filePlaces(site.id, id).catch(() => null),   // builder item 1010: the email, the portal, the proposal, the receipt, the messages
    mapOf(site, uses),
  ]);
  // `live` is the file's own fact (it's in the live snapshot), so it only speaks
  // for its places ON the website — never the Brand Kit or a project file
  const usage = [...[...(refInfo.map.get(id) || []), ...(drawn?.id === id ? [{ surface: 'map', label: drawn.label, live: false, holds: false } as UsageRef] : [])].map((r) => ({ ...r, live: r.site !== false && live.has(id) })),
    ...placesFor((places || []).filter((p) => p.holds && !p.hidden), websiteSeat).map((p) => ({ surface: p.surface, label: p.label, live: false, site: false, ...(p.sent ? { sent: true } : {}), ...(p.at ? { at: p.at } : {}) }))];
  // item 115: the same photo stored more than once — named, so the owner can keep one
  const repeats = findRepeats(twins, probe, id).slice(0, 3).map((x) => ({ id: x.asset.id, name: fileName(x.asset), exact: x.match === 'exact', archived: x.asset.asset_status === 'archived' }));
  // versions: the immediate prior (what this replaced) + whether a newer exists
  const meta = (asset.metadata || {}) as Record<string, unknown>;
  let prior: { id: string; name: string; created_at?: string } | null = null;
  if (typeof meta.replaces === 'string') {
    const p = await loadAsset(site.id, meta.replaces, true);
    if (p) prior = { id: p.id, name: fileName(p), created_at: p.created_at };
  }
  const supersededBy = typeof meta.replaced_by === 'string' ? String(meta.replaced_by) : null;
  const copies = await andCopies(site, [asset], byClient);
  return json({ data: {
    asset: present(asset, { in_use: usage.some((u) => u.site !== false), thumb, client: byClient.get(asset.id), whose_unknown: copies.unread || copies.unknown.has(asset.id) }),
    usage, summary: usageSummary(usage), usage_complete: refInfo.complete && !!places && drawn !== undefined, repeats,
    on_live: live.has(id),   // item 218: Delete says the live site keeps it until the next publish
    versions: { prior, superseded_by: supersededBy, has_history: !!prior },
    thumb_fallback: thumbFallback,
    download_url: download,
    policy: await policyFor(site),
    cutout_available: cutoutConfigured() && isImageMime(asset.mime || ''),   // items 39 + 117: the editor's "Cut out the subject"
  } }, 200, cors);
}

// ── AI suggestion: PROPOSE alt text + tags + caption for a photo (never applied) ──
// Turns the required-alt chore into one tap: the vision model looks at the image
// and proposes alt + a few tags + a caption; the owner accepts or edits before
// anything saves. This handler NEVER writes to the media row — it returns a
// proposal only; the UI applies it (PATCH /assets/:id, PUT /media/:id) on accept.
// Gated on ANTHROPIC_KEY (honest 503 without it), cost-ceiling enforced BEFORE the
// call, and metered afterward. We send a bounded, EXIF-stripped thumbnail (not the
// full original) so latency + token cost stay small and predictable.
// The copy, what is said about the business and the rules for the words are the photo words
// screen's (lib/photo_look.ts, lib/photo_words.ts; builder item 776).
export async function handleAssetSuggest(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const asset = await loadAsset(site.id, id);
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  if (!isImageMime(asset.mime || '')) {
    return json({ error: 'not_an_image', message: 'AI descriptions are for photos — this file isn’t an image.' }, 400, cors);
  }
  // Gate: no key → the feature is honestly dark; the manual description always works.
  const vision = anthropicVisionModel();
  if (!vision) {
    return json({ error: 'suggest_unavailable', message: 'AI descriptions aren’t switched on right now — you can still write the description yourself, which always works.' }, 503, cors);
  }
  // HARD cost ceiling — enforced BEFORE the provider call (a dismissed notice can't bypass it).
  const ceil = await checkAiCeiling(site.client_id);
  if (!ceil.allowed) { const d = ceilingDenial(cors); return json(d.body, d.status, d.cors); }
  // Send a small, EXIF-stripped copy (bounded cost/latency), not the original.
  const kind = mustRows(await svc(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`), 'the site’s settings')[0]?.industry_key;
  const [copy, about] = await Promise.all([smallCopy(asset), aboutSite(site.id, kind)]);
  if (!copy) return json({ error: 'image_unreadable', message: 'We couldn’t open that photo to describe it — try again in a moment.' }, 502, cors);

  const res = await suggestFromImage(vision, copy.bytes, copy.mime, about);
  // Meter the generative op after the reply; a bare promise can be cut off when the worker winds down.
  if (res.usage) await afterResponseOrNow(recordUsage({ siteId: site.id, clientId: site.client_id, agent: 'media_suggest' }, res.usage.model, res.usage.input_tokens ?? null, res.usage.output_tokens ?? null));
  void principal; // media RLS + site scope enforce ownership; the router already authed
  if (!res.ok || !res.suggestion) {
    return json({ error: 'suggest_failed', message: 'The description didn’t come through — nothing was changed. Try again, or write it yourself.' }, 502, cors);
  }
  // A PROPOSAL only — the owner accepts or edits before anything is saved.
  return json({ data: { proposal: res.suggestion, note: 'A suggestion — look it over, edit anything, and it only saves when you accept.' } }, 200, cors);
}

// ── G32: background removal quick action — instruction-guided edit of ONE photo ──
// Uses the SAME metered image machinery as AI Visual Studio, and the SAME
// approval-gated plan lifecycle: the result is a PROPOSED visual plan the owner
// decides on (POST /visual/plans/:id/decide). Approving promotes it into the
// library as a NEW file beside the original — the original is never touched.
// Honest gate (no provider key → 503), HARD cost ceiling BEFORE the call,
// metered after it, drafting-class plan gate like /visual/generate.
const REMOVE_BG_PROMPT =
  'Remove the background completely. Keep the subject exactly as it is — same colors, same details, same edges; add nothing and change nothing else. Place the subject on a fully transparent background.';
const REMOVE_BG_MAX_BYTES = 12 * 1024 * 1024;   // originals are capped at 10MB on upload; defensive headroom

async function fetchOriginalBytes(url: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.byteLength > 0 && buf.byteLength <= REMOVE_BG_MAX_BYTES ? buf : null;
  } catch { return null; }
}

/** Builder item 1229: the photo a picture is made from, and whose it is now, for the file it may be saved as later. */
async function pictureSource(siteId: string, asset: Asset): Promise<PictureSource> {
  const { originalOwners } = await import('../lib/file_owners.ts');
  const who = await originalOwners(siteId, { made_from: asset.id });
  return { made_from: asset.id, ...(Object.keys(who).length ? { original_owners: who } : {}), ...(asset.client_private === true ? { client_private: true as const } : {}) };
}

export async function handleAssetRemoveBackground(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const asset = await loadAsset(site.id, id);
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  if (!isImageMime(asset.mime || '')) {
    return json({ error: 'not_an_image', message: 'Background removal is for photos — this file isn’t an image.' }, 400, cors);
  }
  // Honest gate: no provider key → the quick action is dark, never faked.
  const edit = imageEditModel();
  if (!edit) return json({ error: 'not_available', message: 'Background removal isn’t switched on for your studio yet. Your photo is untouched — everything else here works exactly as always.' }, 503, cors);
  // Drafting-class gate (same boundary /visual/generate honors) + HARD cost
  // ceiling — both enforced BEFORE the expensive provider call.
  const denied = draftingDenial(await loadPlan(site.client_id), cors);
  if (denied) return denied;
  const ceil = await checkAiCeiling(site.client_id);
  if (!ceil.allowed) { const d = ceilingDenial(cors); return json(d.body, d.status, d.cors); }

  const dl = await signDownload(asset.storage_path);
  const bytes = dl ? await fetchOriginalBytes(dl) : null;
  if (!bytes) return json({ error: 'image_unreadable', message: 'We couldn’t open that photo just now — nothing was changed. Try again in a moment.' }, 502, cors);

  const dims = editSizeFor(asset.width, asset.height);
  const name = fileName(asset);
  const plan: VisualPlan = {
    kind: 'general',
    title: `Background removed: ${name.slice(0, 60)}`,
    summary: `We’ll prepare a copy of “${name}” with the background removed (transparent). Nothing is saved to your library until you approve it — the original stays exactly as it is either way.`,
    risk: 'Low. This is a draft — it doesn’t touch the original photo, your library, or your website until you approve it.',
    reversible: true,
    rollback: 'Discard the draft, or remove the stored copy from your library any time. The original photo is never changed.',
    requires_approval: true,
    brief: `Remove the background from “${name}”`,
    prompt: REMOVE_BG_PROMPT,
    brand_snapshot: { palette: [], personality: '', vocabulary: [], avoid: [], industry: '', source: await pictureSource(site.id, asset) },
    width: dims.width,
    height: dims.height,
    variations: [],
    provenance: 'ai',
  };
  const row = await saveVisualPlan(site.id, plan);
  if (!row) return json({ error: 'save_failed', message: 'We couldn’t start that — nothing was made. Please try again.' }, 502, cors);

  const run = await edit({ image: bytes, mime: asset.mime || 'image/png', prompt: REMOVE_BG_PROMPT, size: dims.size, count: 1, transparent: true });
  if (!run.ok || !run.images.length) {
    await svc(`presence_visual_plans?id=eq.${row.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'failed' }) });
    return await pictureRefused(site, run.refusal, 'cut', cors);   // builder item 1091
  }
  await pictureWorked(site);
  await attachVariations(site.id, row.id, run.images, run.model, dims.width, dims.height);
  recordImageUsage({ siteId: site.id, clientId: site.client_id, agent: 'visual' }, run.model, run.images.length).catch(() => {});   // meter cost
  void principal;   // site scope + RLS enforce ownership; the router already authed
  return json({ data: {
    plan: await withPreviews(await getVisualPlan(site.id, row.id)),
    source_asset_id: id,
    note: 'A draft — approve it to save a new file beside the original, or discard it. The original photo is never changed.',
  } }, 200, cors);
}

// ── items 39 + 117: cut out the subject (lib/cutout.ts) ───────────────────────
// The photo editor's way to take a person or a product off a busy background.
// Answers the PNG itself, or 202 with a job to ask after while a quiet model
// starts up. Nothing is stored here: the editor puts the picture on its canvas,
// and saving makes a new file through the ordinary upload door. Each one costs a
// fraction of a cent, so the guard is volume (60 an hour, 300 a day per site),
// not the AI spending ceiling, whose $0.04-per-image estimate would overcount it a
// hundred times. It is logged as a zero-cost operation so usage still shows it.
export async function handleAssetCutout(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const asset = await loadAsset(site.id, id);
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  if (!isImageMime(asset.mime || '')) return json({ error: 'not_an_image', message: 'Cutting out is for photos — this file isn’t an image.' }, 400, cors);
  if (!cutoutConfigured()) return json({ error: 'not_available', message: 'Cutting out isn’t switched on yet. The plain-background tool still works.' }, 503, cors);
  if (!(await rateAllow(`cutout:${site.id}`, 60, 3600)) || !(await rateAllow(`cutout-day:${site.id}`, 300, 86400))) return tooMany(cors, 300);
  const src = await signCutoutSource(asset.storage_path, asset.mime || '', asset.width, asset.height, CUTOUT_MAX_SIDE);
  if (!src) return json({ error: 'image_unreadable', message: 'We couldn’t open that photo just now, so nothing changed. Try again in a moment.' }, 502, cors);
  const st = await startCutout(src);
  if (st.state !== 'failed') recordUsage({ siteId: site.id, clientId: site.client_id, agent: 'cutout' }, CUTOUT_MODEL, 0, 0).catch(() => {});
  void principal;   // site scope + the role gate (edit) already ran
  return cutoutAnswer(site, st, cors);
}

export async function handleCutoutJob(site: SiteRow, job: string, cors: Record<string, string>) {
  if (!cutoutConfigured()) return json({ error: 'not_available', message: 'Cutting out isn’t switched on yet.' }, 503, cors);
  const pid = await idFromJob(site.id, job);
  if (!pid) return json({ error: 'not_found', message: 'That cut-out isn’t here.' }, 404, cors);
  return cutoutAnswer(site, await checkCutout(pid), cors);
}

async function cutoutAnswer(site: SiteRow, st: CutoutState, cors: Record<string, string>): Promise<Response> {
  if (st.state === 'waiting') {
    return json({ data: { pending: true, job: await jobFor(site.id, st.id), note: 'Starting up. The first cut-out after a quiet spell can take a minute or two.' } }, 202, cors);
  }
  const failed = () => json({ error: 'cutout_failed', message: 'The cut-out didn’t come through, so nothing changed. Try again in a moment.' }, 502, cors);
  if (st.state === 'failed') { console.warn(`[cutout] site=${site.id} failed: ${st.why}`); await afterResponseOrNow(partLost('cutting out a photo')(`the cut-out service: ${st.why}`));   // builder item 1091: in the error log too
    return json({ error: 'cutout_failed', message: cutoutFailWords(st.status) }, 502, cors); }
  try {
    const r = await fetch(st.output, { signal: AbortSignal.timeout(30000) });   // replicate.delivery only (readPrediction)
    if (!r.ok || Number(r.headers.get('content-length') || 0) > CUTOUT_MAX_BYTES) { await r.body?.cancel(); console.warn(`[cutout] site=${site.id} result HTTP ${r.status}`); return failed(); }
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!isPng(bytes) || bytes.byteLength > CUTOUT_MAX_BYTES) { console.warn(`[cutout] site=${site.id} result is not a PNG (${bytes.byteLength} bytes)`); return failed(); }
    return new Response(bytes, { status: 200, headers: { ...cors, 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
  } catch (e) { console.warn(`[cutout] site=${site.id} result fetch: ${String(e).slice(0, 200)}`); return failed(); }
}

export async function handleAssetDownload(site: SiteRow, id: string, cors: Record<string, string>) {
  const asset = await loadAsset(site.id, id, 'opens');   // builder item 1010: a message keeps the file it was sent with, replaced since or not
  if (!asset) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  const url = await signDownload(asset.storage_path, fileName(asset));
  return url ? json({ data: { url } }, 200, cors) : json({ error: 'download_failed', message: 'Could not prepare that download — try again.' }, 502, cors);
}

// ── metadata / tags / collection / brand / alt / rename / favorite (PATCH) ────
export async function handleAssetUpdate(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  const cur = await loadAsset(site.id, id);
  if (!cur) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  const patch: Record<string, unknown> = {};
  const meta: Record<string, unknown> = { ...(cur.metadata || {}) };
  let metaTouched = false;
  if (Array.isArray(b.tags)) patch.tags = b.tags.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 40);
  if (typeof b.collection === 'string') patch.collection = folderName(b.collection);   // item 56: the one folder-name rule
  if (typeof b.brand === 'boolean') patch.brand = b.brand;
  // 0131: "Private to this client" — only meaningful for a file the delivery graph
  // ties to a client; the roster shows the switch only there, the server just
  // stores the flag (it never grants or removes access — present() is operator-only).
  if (typeof b.client_private === 'boolean') patch.client_private = b.client_private;
  // builder item 776: the Files page sends the words with every save. Only a real change is kept and named in the
  // change log: naming them each time made a file's name look like a description someone wrote.
  let sameWords = false;
  if (typeof b.alt_text === 'string' && b.alt_text.trim().length >= 3) {
    const words = b.alt_text.trim().slice(0, 500);
    if (words === cur.alt_text) sameWords = true; else { patch.alt_text = words; meta.alt_ok = words; metaTouched = true; }   // alt_ok: a person's words, on the photo itself (routes/photo_words.ts)
  }
  // rename → metadata.title; favorite → metadata.favorite; caption/description → metadata
  if (typeof b.name === 'string' && b.name.trim()) { meta.title = b.name.trim().slice(0, 200); metaTouched = true; }
  if (typeof b.favorite === 'boolean') { meta.favorite = b.favorite; metaTouched = true; }
  if (typeof b.caption === 'string') { meta.caption = b.caption.slice(0, 500); metaTouched = true; }
  if (typeof b.description === 'string') { meta.description = b.description.slice(0, 2000); metaTouched = true; }
  if (b.metadata && typeof b.metadata === 'object') {
    // round eight (L11 #5): only the page's own notes, never the keys the server trusts, and not too many
    const own = pageMetadata(b.metadata);
    if (own === null) return json({ error: 'too_large', message: 'Those notes are too long to save.' }, 413, cors);
    if (Object.keys(own).length) { Object.assign(meta, own); metaTouched = true; }
  }
  if (metaTouched) patch.metadata = b.metadata?.edited_from ? await withOriginalOwners(site.id, meta) : meta;
  if (!Object.keys(patch).length) return sameWords ? json({ data: { ok: true, asset: present(cur) } }, 200, cors) : json({ error: 'bad_request', message: 'Nothing to update.' }, 400, cors);
  // builder item 776: with no word from the database, new words may have landed. Pressed again they'd be the same, and a post would keep the old ones for good
  const landed = async () => { const now = patch.alt_text ? await loadAsset(site.id, id).catch(() => null) : null; return now && now.alt_text === patch.alt_text ? { ok: true, status: 200, json: [now], text: '' } : null; };
  const r = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) })
    .then(async (w) => (w.status >= 500 && await landed()) || w, async (e) => { const w = await landed(); if (w) return w; throw e; });
  // pre-0131 database: say so, instead of a generic "isn't here" for a file that is
  if (!r.ok && 'client_private' in patch && missingColumnSignal(r.json, r.text, 'client_private')) return json({ error: 'needs_migration', message: 'Private files need the 0131 database update first — nothing was changed.' }, 503, cors);
  if (!r.ok) return json({ error: 'write_failed', message: 'That didn’t save, so nothing was changed. Try again.' }, 502, cors);   // builder item 1013: the file is there
  if (!arr(r)[0]) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'update', summary: 'client_private' in patch ? (patch.client_private ? 'Made a file private to its client' : 'Made a file visible in the library again') : 'Updated file details', principal, provenance: 'human', fields: Object.keys(patch) });
  // builder item 776: a blog post keeps its own copy of a photo's words, and it follows
  const note = typeof patch.alt_text === 'string' ? await postsFollow(site, principal, id, cur.alt_text, patch.alt_text) : '';
  return json({ data: { ok: true, asset: present(arr(r)[0]), ...(note ? { note } : {}) } }, 200, cors);
}

// ── lifecycle (policy-based, reuses the approval philosophy) ──────────────────
export async function handleAssetStatus(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  // Accept the reviewer/plan decide shape ({decision}) as well as {action}, so the
  // ONE reviewer surface (client.html) approves a file exactly like any other plan.
  const raw = b.action || (b.decision === 'approve' ? 'approve' : ['abandon', 'decline', 'reject'].includes(b.decision) ? 'reject' : '');
  const action = ['submit', 'approve', 'reject', 'publish', 'archive', 'restore'].includes(raw) ? raw : null;
  if (!action) return json({ error: 'bad_request', message: 'Choose submit, approve, reject, publish, archive, or restore.' }, 400, cors);
  // DAM-2: a client reviewer may ONLY approve or reject (never submit/publish/archive)
  const role = await resolveSiteRoleCached(principal, principal.jwt || '', site.id);
  if (role === 'client_reviewer' && !['approve', 'reject'].includes(action)) {
    return json({ error: 'forbidden', message: 'A reviewer can approve or ask for changes — nothing else.' }, 403, cors);
  }
  // Nov 2026 review (client portal finding 5): a reviewer is tied to a site, not to a
  // project, so on a studio's shared site they could decide any client's file. There
  // the studio decides; a reviewer's seat belongs on the client's own site.
  if (role === 'client_reviewer') {
    const { isSharedStudioSite } = await import('../lib/workspace.ts');
    if ((await isSharedStudioSite(site.id)) !== false) {
      return json({ error: 'forbidden', message: 'Files on your studio’s shared site are approved by the studio. Ask them to share this one with you on your own site.' }, 403, cors);
    }
  }
  const cur = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=asset_status,metadata&limit=1`);
  const row = arr(cur)[0];
  if (!row) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  const from = row.asset_status;
  const meta = (row.metadata || {}) as Record<string, unknown>;
  const policy = await policyFor(site);
  const now = new Date().toISOString();
  const who = principal.email || principal.userId || '';

  // ── DAM-2: approving/rejecting a STAGED replacement completes or discards it ──
  if (meta.pending_replace && (action === 'approve' || action === 'reject')) {
    const oldId = String(meta.replaces || '');
    if (action === 'approve') {
      const stays = oldId ? await ifDelivered(site.id, oldId, 'The file this would replace was delivered in a project since, so that one stays and nothing was changed. Upload the new version to the project instead.', cors) : null;
      if (stays) return stays;
      // now the approved version goes live: repoint references, retire the old one
      // round eight (L11 #3): every use moves first; the old version is retired and this one approved only then
      const moved: Repointed = oldId ? await repointReferences(site, oldId, id, !seesFullWorkspace(role)) : { ok: true, affected: [], keeps: [], publish: false };
      if (!moved.ok) return notMoved(moved.why, cors);
      const affected = moved.affected;
      if (oldId) {
        const oldA = await loadAsset(site.id, oldId, true);
        const retired = await svc(`presence_media?id=eq.${oldId}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: now, metadata: { ...((oldA?.metadata as any) || {}), replaced_by: id, replaced_at: now } }) });
        if (!retired.ok) return json({ error: 'write_failed', message: 'Every place now shows the new version, but the old one couldn’t be put away and this one isn’t approved yet. Try again.' }, 502, cors);
      }
      const { pending_replace: _pr, ...rest } = meta;
      const approved = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ asset_status: 'approved', metadata: { ...rest, approved_by: who, approved_at: now } }) });
      if (!approved.ok) return json({ error: 'write_failed', message: 'Every place now shows the new version, but it couldn’t be marked approved. Try again.' }, 502, cors);
      await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'update', summary: `Approved and applied a replacement`, principal, provenance: 'human', fields: ['asset_status', 'storage_path'] });
      await notifyOwnerOfReviewerDecision(site, principal, 'File replacement approved', `file:${id}:approve`);   // staged replacements are the ONE file shape reviewers see
      return json({ data: { ok: true, status: 'approved', applied: true, affects: affected, keeps: moved.keeps, requires_publish: moved.publish } }, 200, cors);
    }
    // reject: discard the proposed replacement; the old version stays live untouched
    const { pending_replace: _pr, ...rest } = meta;
    await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ asset_status: 'archived', metadata: { ...rest, rejected_by: who, rejected_at: now } }) });
    await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'update', summary: `Declined a proposed replacement`, principal, provenance: 'human', fields: ['asset_status'] });
    await notifyOwnerOfReviewerDecision(site, principal, 'File replacement declined', `file:${id}:reject`);
    return json({ data: { ok: true, status: 'archived', applied: false } }, 200, cors);
  }

  // ── ordinary lifecycle (DAM-1) ──
  const to = nextAssetStatus(from, action, policy);
  if (!to) return json({ error: 'not_allowed', message: `Can’t ${action} a file that’s ${from}.` }, 409, cors);
  const stamp: Record<string, unknown> = { asset_status: to };
  if (action === 'approve') stamp.metadata = { ...meta, approved_by: who, approved_at: now };
  const r = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(stamp) });
  if (!(r.ok && arr(r)[0])) return json({ error: 'write_failed', message: 'That didn’t save — try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'update', summary: `File ${action} → ${to}`, principal, provenance: 'human', fields: ['asset_status'] });
  if (action === 'approve' || action === 'reject') await notifyOwnerOfReviewerDecision(site, principal, `File ${action === 'approve' ? 'approved' : 'declined'}`, `file:${id}:${action}`);
  return json({ data: { ok: true, status: to, policy } }, 200, cors);
}

// ── replace safely — swap a file for a new version, repoint EVERY use ─────────
// Reuses: the new file was already uploaded via /media/upload-url. We repoint the
// same reference columns the renderer reads, carry forward organization, link the
// version chain (in metadata — no new table), retain the old file as the prior
// version (soft-deleted, not purged), and record one change event. Going live is
// the existing publish action (the approval-gated pipeline for team/enterprise).
// Round eight (Dec 13 review, L11 #3): every use is moved, or the answer says it wasn't, and the
// caller retires the old file only after every use moved. Each read has to work (a failed one hid a
// use), each write has to land, and the settings row is written only over the copy it was worked out
// from: a section save landing in between is read again and kept, not written over.
// Builder item 1010: then the places off the website's pages (lib/file_places.ts): an email waiting to go out, the client
// portal, a draft proposal, a receipt. `keeps` names what went out with the old file and stays with it, and `publish` says
// whether anything on the website changed. A seat that never sees the business (`websiteSeat`: a Designer's, a Developer's,
// a client's reviewer approving one) moves them the same, as it moves the Brand Kit's email logo, and reads only that
// something outside the website uses the file.
type Repointed = { ok: true; affected: string[]; keeps: string[]; publish: boolean } | { ok: false; why: string };
async function repointReferences(site: SiteRow, fromId: string, toId: string, websiteSeat = false): Promise<Repointed> {
  const onSite = await repointSite(site, fromId, toId);
  if (!onSite.ok) return onSite;
  const rest = await movePlaces(site.id, fromId, toId);
  if (!rest.ok) return websiteSeat ? { ok: false, why: OFF_WEBSITE } : rest;
  const names = (list: typeof rest.moved) => placesFor(list, websiteSeat).map((p) => p.label);
  return { ok: true, affected: [...onSite.affected, ...names(rest.moved)], keeps: names(rest.keeps), publish: onSite.affected.length > 0 || rest.moved.some((p) => p.site) };
}
async function repointSite(site: SiteRow, fromId: string, toId: string): Promise<{ ok: true; affected: string[] } | { ok: false; why: string }> {
  const affected: string[] = [];
  // Item 115: the SAME places where-used names — the cover, every section on every
  // page, each page's share image, the Brand Kit logo — not just the logo and the
  // share image. A section left pointing at the retired version lost its photo.
  // Builder item 927: the site's icon and the blog's authors too, asked for by the same read.
  let library: LibraryItem[] = [];
  let offeringLabel = '';
  for (let attempt = 0; ; attempt++) {
    const [st, libR] = await Promise.all([
      readMediaSettings(site.id, `${SETTINGS_MEDIA_COLS},updated_at`),
      svc(`presence_content_library?site_id=eq.${site.id}&select=id,name,payload&limit=500`),
    ]);
    if (!st.ok || !Array.isArray(st.json) || !libR.ok || !Array.isArray(libR.json)) return { ok: false, why: 'the read of where it is used' };
    const s = (arr(st)[0] as Record<string, unknown> | undefined) || null;
    library = arr(libR) as LibraryItem[];
    offeringLabel = vocabFor(s?.industry_key as string | undefined).offeringLabel;
    const setPatch = repointSettingsMedia(s, fromId, toId);
    if (!Object.keys(setPatch).length) break;
    const stamp = s?.updated_at ? `&updated_at=eq.${encodeURIComponent(String(s.updated_at))}` : '';
    const w = await svc(`presence_settings?site_id=eq.${site.id}${stamp}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(setPatch) });
    if (!w.ok) return { ok: false, why: 'the website’s sections' };
    if (Array.isArray(w.json) && w.json.length) {
      for (const r of settingsMediaUses(s, { library, offeringLabel }).get(fromId.toLowerCase()) || []) affected.push(r.label);
      break;
    }
    if (attempt >= 2) return { ok: false, why: 'the website’s sections (they kept changing)' };   // saved again in between: read again
  }
  // a saved section keeps its own copy of a photo's id, and every page linking it shows that copy
  for (const it of library) {
    if (!mediaIdsIn(it.payload).has(fromId.toLowerCase())) continue;
    const moved = repointSettingsMedia({ blocks: [it.payload] }, fromId, toId).blocks as unknown[] | undefined;
    if (moved) {
      const w = await svc(`presence_content_library?id=eq.${it.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ payload: moved[0] }) });
      if (!w.ok) return { ok: false, why: `the saved section “${String(it.name || 'Untitled')}”` };
    }
  }
  const offs = await svc(`presence_offerings?site_id=eq.${site.id}&media_id=eq.${fromId}&deleted_at=is.null&select=name`);
  if (!offs.ok || !Array.isArray(offs.json)) return { ok: false, why: 'the read of the menu' };
  for (const o of arr(offs)) affected.push(`“${o.name}” on your ${offeringLabel} page`);
  if (arr(offs).length) {
    const w = await svc(`presence_offerings?site_id=eq.${site.id}&media_id=eq.${fromId}`, { method: 'PATCH', body: JSON.stringify({ media_id: toId }) });
    if (!w.ok) return { ok: false, why: `the ${offeringLabel} page` };
  }
  const posts = await svc(`presence_posts?site_id=eq.${site.id}&hero_media_id=eq.${fromId}&deleted_at=is.null&select=id,title`);
  if (!posts.ok || !Array.isArray(posts.json)) return { ok: false, why: 'the read of the updates' };
  for (const p of arr(posts)) affected.push(`the update “${p.title}”`);
  if (arr(posts).length) {
    const w = await svc(`presence_posts?site_id=eq.${site.id}&hero_media_id=eq.${fromId}`, { method: 'PATCH', body: JSON.stringify({ hero_media_id: toId }) });
    if (!w.ok) return { ok: false, why: 'the updates' };
  }
  // Builder item 927: a photo on a line inside an update's words. Each is written only over the words it was worked out
  // from: one saved in between is read again and kept, as the sections are. Done when no update names the old photo.
  const named = new Set(arr(posts).map((p) => p.id));   // its cover named it already
  for (let attempt = 0; ; attempt++) {
    const inWords = await svc(`presence_posts?site_id=eq.${site.id}&body_md=ilike.*media:${fromId}*&deleted_at=is.null&select=id,title,body_md,updated_at`);
    if (!inWords.ok || !Array.isArray(inWords.json)) return { ok: false, why: 'the read of the updates' };
    if (!inWords.json.length) return { ok: true, affected };
    if (attempt >= 3) return { ok: false, why: 'the updates (they kept changing)' };
    for (const p of arr(inWords)) {
      const stamp = p.updated_at ? `&updated_at=eq.${encodeURIComponent(String(p.updated_at))}` : '';
      const w = await svc(`presence_posts?id=eq.${p.id}&site_id=eq.${site.id}${stamp}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ body_md: swapPostImage(p.body_md, fromId, toId) }) });
      if (!w.ok) return { ok: false, why: `the update “${p.title}”` };
      if (arr(w).length && !named.has(p.id)) { named.add(p.id); affected.push(`the update “${p.title}”`); }
    }
  }
}
/** The answer when a move didn't finish: both versions stay, nothing was retired. */
const notMoved = (why: string, cors: Record<string, string>, again = 'Please try again.') => json({ error: 'repoint_failed', message: `That didn’t finish: ${why} couldn’t be changed just now, so both versions stay in Files and nothing was retired. Some places may already show the other one. ${again}` }, 502, cors);

export async function handleAssetReplace(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>, websiteSeat = false) {
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  const withId = String(b.with || '');
  if (!/^[0-9a-f-]{36}$/.test(withId)) return json({ error: 'bad_request', message: 'Upload the replacement first, then confirm.' }, 400, cors);
  if (withId === id) return json({ error: 'bad_request', message: 'A file can’t replace itself.' }, 400, cors);
  const [oldA, newA] = await Promise.all([loadAsset(site.id, id), loadAsset(site.id, withId)]);
  if (!oldA || !newA) return json({ error: 'not_found', message: 'One of those files isn’t here.' }, 404, cors);
  const now = new Date().toISOString();
  // carry the old file's organization forward onto the new version
  const cf = carryForwardMetadata(oldA, newA);
  const carried: Record<string, unknown> = { ...(newA.metadata || {}), ...(cf.metadata || {}), replaces: id };
  // builder item 776: a person stood by these words, and says so on the new version too while they are still its words. Left
  // behind, the mark was missed at the next Replace, which took them for the old file's name
  const stood = String(((oldA.metadata || {}) as Record<string, unknown>).alt_ok || '').trim();
  if (stood && [oldA, newA].every((a) => String(a.alt_text || '').trim() === stood)) carried.alt_ok = stood;
  const newPatch: Record<string, unknown> = {};
  if (cf.collection) newPatch.collection = cf.collection;
  if (cf.tags) newPatch.tags = cf.tags;
  if (cf.brand) newPatch.brand = cf.brand;

  // Item 115: a project file stays the version that was delivered. Retiring it here
  // broke the project's download at once (project_delivery.ts reads live rows only),
  // and storage cleanup removed the file itself a week later. Round eight (L11 #17):
  // asked about this one file too, and a check that can't be read stops the replace.
  const uses = referencedRefs(site);
  const [refInfo, deliveredQ, newMeta, drawn] = await Promise.all([
    uses,
    svc(`presence_deliverables?site_id=eq.${site.id}&media_id=eq.${id}&deleted_at=is.null&select=id&limit=1`),
    withOriginalOwners(site.id, carried),
    mapOf(site, uses),
  ]);
  if (!refInfo.complete || !deliveredQ.ok || !Array.isArray(deliveredQ.json)) return json({ error: 'usage_unknown', message: 'We couldn’t check where this file is used just now, so nothing was replaced. Try again in a moment.' }, 502, cors);
  if (deliveredQ.json.length || (refInfo.map.get(id) || []).some((r) => r.surface === 'project')) {
    return json({ error: 'in_project', message: 'This file was delivered in a project, so it stays as it is. Upload the new version to the project instead.' }, 409, cors);
  }
  // ── DAM-2: does this replacement need approval before it can go live? ──
  const inUse = siteRefs(refInfo.map, drawn).has(id);
  const policy = await policyFor(site);
  if (replaceNeedsApproval(policy, inUse, b.submit_for_approval === true)) {
    // STAGED: the old (approved) version stays live; the new one waits as pending.
    // References are NOT repointed until an approver says yes — so the live site
    // never shows an unapproved file, and the publish pipeline is untouched.
    newMeta.pending_replace = true;
    newMeta.submitted_at = now;
    newMeta.submitted_by = principal.email || principal.userId || '';
    await svc(`presence_media?id=eq.${withId}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ ...newPatch, metadata: newMeta, asset_status: 'pending' }) });
    await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: withId, action: 'update', summary: `Submitted a replacement for ${fileName(oldA)} — awaiting approval`, principal, provenance: 'human', fields: ['asset_status'] });
    return json({ data: { ok: true, pending: true, status: 'pending_approval', replaces: fileName(oldA), message: 'Sent for approval — it goes live once someone approves it.' } }, 200, cors);
  }

  // IMMEDIATE: repoint now (solo owner, or an unused file, or optional-not-submitted)
  // round eight (L11 #3): each step checked; the old version is retired only once every use has moved
  const linked = await svc(`presence_media?id=eq.${withId}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ ...newPatch, metadata: newMeta }) });
  if (!linked.ok) return json({ error: 'write_failed', message: 'That didn’t save, so nothing was changed. Try again.' }, 502, cors);
  const moved = await repointReferences(site, id, withId, websiteSeat);
  if (!moved.ok) return notMoved(moved.why, cors);
  const affected = moved.affected;
  const retired = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: now, metadata: { ...(oldA.metadata || {}), replaced_by: withId, replaced_at: now } }) });
  if (!retired.ok) return json({ error: 'write_failed', message: 'Every place now shows the new version, but the old one couldn’t be put away. Try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: withId, action: 'update', summary: `Replaced ${fileName(oldA)}`, principal, provenance: 'human', fields: ['storage_path'] });
  return json({ data: { ok: true, pending: false, replaced: fileName(oldA), affects: affected, keeps: moved.keeps, requires_publish: moved.publish } }, 200, cors);
}

/** Builder item 1010: a file delivered in a project is never put away under the client's download, by Undo or by a yes to a
 *  replacement either (Replace asks the same itself, item 115). The refusal, or null; one that can't be checked is refused too. */
async function ifDelivered(siteId: string, mediaId: string, words: string, cors: Record<string, string>): Promise<Response | null> {
  const r = await svc(`presence_deliverables?site_id=eq.${siteId}&media_id=eq.${mediaId}&deleted_at=is.null&select=id&limit=1`);
  if (!r.ok || !Array.isArray(r.json)) return json({ error: 'usage_unknown', message: 'We couldn’t check where this file is used just now, so nothing was changed. Try again in a moment.' }, 502, cors);
  return r.json.length ? json({ error: 'in_project', message: words }, 409, cors) : null;
}

export async function handleAssetRollback(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>, websiteSeat = false) {
  const cur = await loadAsset(site.id, id);
  if (!cur) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  const priorId = String((cur.metadata as Record<string, unknown> | null)?.replaces || '');
  if (!/^[0-9a-f-]{36}$/.test(priorId)) return json({ error: 'no_history', message: 'This file has no previous version to restore.' }, 409, cors);
  const prior = await loadAsset(site.id, priorId, true);
  if (!prior) return json({ error: 'no_history', message: 'The previous version is no longer retained.' }, 410, cors);
  const stays = await ifDelivered(site.id, id, 'This version was delivered in a project, so it stays. To use the earlier one on your site, upload it again and pick it where you want it.', cors);
  if (stays) return stays;
  const now = new Date().toISOString();
  // bring the prior version back BEFORE repointing (so references resolve)
  const back = await svc(`presence_media?id=eq.${priorId}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: null, metadata: { ...(prior.metadata || {}), replaced_by: null } }) });
  if (!back.ok) return json({ error: 'write_failed', message: 'The previous version couldn’t be brought back just now, so nothing was changed. Try again.' }, 502, cors);
  // round eight (L11 #3, and PR 695's review): a move that didn't finish retires nothing and leaves the
  // previous version live, since some uses may already point at it; Undo again finishes the move
  const moved = await repointReferences(site, id, priorId, websiteSeat);
  if (!moved.ok) return notMoved(moved.why, cors, 'Press Undo again to finish.');
  const affected = moved.affected;
  const retired = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: now, metadata: { ...(cur.metadata || {}), rolled_back_to: priorId, rolled_back_at: now } }) });
  if (!retired.ok) return json({ error: 'write_failed', message: 'Every place shows the previous version again, but the newer one couldn’t be put away. Try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: priorId, action: 'restore', summary: `Restored previous version of ${fileName(prior)}`, principal, provenance: 'human', fields: ['storage_path'] });
  return json({ data: { ok: true, restored: fileName(prior), affects: affected, keeps: moved.keeps, requires_publish: moved.publish } }, 200, cors);
}

export async function handleAssetDuplicate(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const src = await loadAsset(site.id, id);
  if (!src) return json({ error: 'not_found', message: 'That file isn’t here.' }, 404, cors);
  // round eight (L11 #6): a copy counts toward the site's files and space, as an upload and Put back do
  const q = mediaQuota();
  const cap = limitFor(getTemplate(site.template_slug, site.template_version)?.manifest, 'media');
  const full = putBackRefusal(await mediaUsage(site.id), Number(src.bytes) || 0, { maxFiles: Math.min(cap, q.maxFiles), maxBytes: q.maxBytes });
  if (full) return json({ error: 'full', message: full === 'files' ? `Files holds ${Math.min(cap, q.maxFiles)} files and it’s full. Move one you don’t need to the Trash, then duplicate this.` : 'Files is out of space. Move a file you don’t need to the Trash, then duplicate this.' }, 409, cors);
  // the server's own notes (a replacement's links, who approved it) never travel to a copy
  const own = { ...withoutServerMeta(src.metadata), title: `${fileName(src)} (copy)`, copy_of: id };   // copy_of: whose words it has (item 776)
  const [newPath, meta] = await Promise.all([copyObject(site.id, src.storage_path, src.mime || 'image/jpeg'), withOriginalOwners(site.id, own, src.metadata?.original_owners)]);
  if (!newPath) return json({ error: 'copy_failed', message: 'Could not duplicate that file — try again.' }, 502, cors);
  const ins = await svc('presence_media', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      site_id: site.id, storage_path: newPath, alt_text: src.alt_text, mime: src.mime, bytes: src.bytes,
      width: src.width ?? null, height: src.height ?? null, tags: src.tags || [], collection: src.collection || '',
      // round eight (L11 #6): a copy of a file private to its client is private too, and one waiting for approval waits
      metadata: meta, brand: false, asset_status: src.asset_status || 'approved', ...(src.client_private === true ? { client_private: true } : {}),
    }),
  });
  if (!(ins.ok && arr(ins)[0])) return json({ error: 'copy_failed', message: 'Could not save the duplicate — try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: arr(ins)[0].id, action: 'create', summary: `Duplicated ${fileName(src)}`, principal, provenance: 'human', fields: ['storage_path'] });
  return json({ data: { ok: true, asset: present(arr(ins)[0]) } }, 201, cors);
}

// ── safe delete — never remove a live file ────────────────────────────────────
// Item 218: Delete moves the file to the Trash (lib/media_trash.ts says what a published
// page then does). Still refused while anything uses it.
export async function handleAssetDelete(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const refInfo = await referencedRefs(site);
  // a read that failed may be hiding the one place this file is used — say so, keep the file
  if (!refInfo.complete) return json({ error: 'usage_unknown', message: 'We couldn’t check where this file is used just now, so it wasn’t deleted. Try again in a moment.' }, 503, cors);
  const uses = refInfo.map.get(id) || [];
  const check = canDelete({ id } as Asset, uses.length > 0);
  if (!check.ok) return json({ error: 'in_use', message: `This file is in use: ${uses.slice(0, 2).map((u) => u.label).join(' and ')}${uses.length > 2 ? ` and ${uses.length - 2} more` : ''}. Remove it there first, or archive it instead.` }, 409, cors);
  const [r, live] = await Promise.all([trashMedia(site.id, id, trashedBy(principal)), liveMediaIds(site)]);
  if ('error' in r) return json(r, r.error === 'in_use' ? 409 : r.error === 'not_found' ? 404 : r.error === 'trash_unavailable' ? 503 : 502, cors);   // its own check found a use: say which, not "try again"
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'delete', summary: 'Moved a file to the Trash', principal, provenance: 'human' });
  return json({ data: { ok: true, trashed: true, goes_at: r.goes_at, days: FILE_TRASH_DAYS, on_live: live.has(id) } }, 200, cors);
}

// ── the Trash (item 218) ──────────────────────────────────────────────────────
const TRASH_COLS = 'id,storage_path,alt_text,mime,bytes,width,height,collection,metadata,created_at,trashed_at';
/** GET /assets/trash — every file in the Trash, newest first, with when it goes for good
 *  and whether the live site still shows it (then it waits past its days). */
export async function handleAssetsTrash(site: SiteRow, cors: Record<string, string>) {
  const [r, live] = await Promise.all([
    svc(`presence_media?site_id=eq.${site.id}&trashed_at=not.is.null&select=${TRASH_COLS}&order=trashed_at.desc&limit=500`),
    liveMediaIds(site),
  ]);
  if (!r.ok) {
    if (missingColumnSignal(r.json, r.text, 'trashed_at')) return json({ data: { files: [], days: FILE_TRASH_DAYS, available: false } }, 200, cors);   // before 0225: an empty Trash, said as not on yet
    return json({ error: 'read_failed', message: 'The Trash didn’t load just now. Try again in a moment.' }, 502, cors);
  }
  const now = new Date().toISOString();
  const rows = arr(r) as Array<Asset & { trashed_at: string }>;
  const thumbs = await Promise.all(rows.slice(0, LIST_THUMB_CAP).map((a) => signThumb(a.storage_path, a.mime || '')));
  const files = rows.map((a, i) => ({ ...trashRow(a, now, live.has(a.id)), name: fileName(a), thumb: i < LIST_THUMB_CAP ? thumbs[i] : null }));
  return json({ data: { files, days: FILE_TRASH_DAYS, available: true } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** POST /assets/:id/put-back — out of the Trash and back in Files, in the folder it was in.
 *  Refused when the site is full, as an upload would be. */
export async function handleAssetPutBack(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const rowQ = await svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&trashed_at=not.is.null&select=id,bytes,storage_path,alt_text,mime,metadata&limit=1`);
  if (!rowQ.ok) return json({ error: 'put_back_failed', message: 'That didn’t come back. Try again.' }, 502, cors);   // a failed read isn't "not in the Trash"
  const row = arr(rowQ)[0] as Asset | undefined;
  if (!row) return json({ error: 'not_in_trash', message: 'That file isn’t in the Trash any more.' }, 404, cors);
  const q = mediaQuota();
  const cap = limitFor(getTemplate(site.template_slug, site.template_version)?.manifest, 'media');   // builder item 527: 500 a site, as the upload door
  const full = putBackRefusal(await mediaUsage(site.id), Number(row.bytes) || 0, { maxFiles: Math.min(cap, q.maxFiles), maxBytes: q.maxBytes });
  if (full) return json({ error: 'full', message: full === 'files' ? `Files holds ${Math.min(cap, q.maxFiles)} files and it’s full. Move one you don’t need to the Trash, then put this back.` : 'Files is out of space. Move a file you don’t need to the Trash, then put this back.' }, 409, cors);
  const back = await putBack(site.id, [id]);
  if (!back.length) return json({ error: 'put_back_failed', message: 'That didn’t come back. Try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'restore', summary: 'Put a file back from the Trash', principal, provenance: 'human' });
  const asset = await loadAsset(site.id, id);
  return json({ data: { ok: true, asset: asset ? present(asset) : { id, name: fileName(row) } } }, 200, cors);
}

/** DELETE /assets/:id/forever — gone for good, stored file and all. Not while the live site
 *  still shows it: publishing first takes it off, and Back online keeps working until then. */
export async function handleAssetDeleteForGood(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  const [rowQ, live, draft] = await Promise.all([
    svc(`presence_media?id=eq.${id}&site_id=eq.${site.id}&trashed_at=not.is.null&select=id,storage_path,alt_text,mime,metadata,trashed_at&limit=1`),
    liveMediaIdsIfRead(site),
    referencedRefs(site),
  ]);
  if (!rowQ.ok || !live || !draft.complete) return json({ error: 'usage_unknown', message: 'We couldn’t check whether your site still shows it, so it wasn’t deleted. Try again in a moment.' }, 502, cors);
  const row = arr(rowQ)[0] as (Asset & { trashed_at?: string | null }) | undefined;
  const gone = () => json({ error: 'not_in_trash', message: 'That file isn’t in the Trash any more.' }, 404, cors);
  if (!row) return gone();
  // builder item 674: the draft shows it again, as after an Undo in the editor. The 30 day clean-up puts such a photo back; by hand it was deleted
  const uses = draft.map.get(String(id).toLowerCase()) || [];
  if (uses.length) return json({ error: 'in_use', message: `“${fileName(row)}” is in use again: ${uses.slice(0, 2).map((u) => u.label).join(' and ')}${uses.length > 2 ? ` and ${uses.length - 2} more` : ''}. Put it back to keep it, or remove it there first.` }, 409, cors);
  if (live.has(id)) return json({ error: 'still_live', message: `“${fileName(row)}” is still on your live site. Publish your site first: your draft doesn’t use it, so the next publish takes it off. Then it can be deleted for good.` }, 409, cors);
  const done = await deleteFromTrash(site.id, row);
  if (done === 'not_in_trash') return gone();   // builder item 674: put back a moment ago
  if (done === 'failed') return json({ error: 'delete_failed', message: 'That didn’t delete just now. It’s still in the Trash; try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'delete', summary: 'Deleted a file for good', principal, provenance: 'human' });
  return json({ data: { ok: true } }, 200, cors);
}

/** For the daily sweep (ops/file_trash.ts): the ids the site's draft uses anywhere, and
 *  whether every read that could name one answered. */
export async function draftUses(site: Pick<SiteRow, 'id'>): Promise<{ ids: Set<string>; complete: boolean }> {
  const refs = await referencedRefs(site);
  return { ids: new Set([...refs.map.keys()]), complete: refs.complete };
}
