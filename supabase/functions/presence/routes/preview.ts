// GET /preview?page=/menu/&version=draft|live — render through the exact same
// serializer + renderer that publish uses; return one page's HTML. No files
// written, no deploy. M7 (reconciliation R4): preview renders ANY retained
// snapshot — the draft (default), the live version, or a specific publish
// (?publish_id=…) — always through the ONE renderer, never by iframing the
// live site. The ONLY preview-specific behavior (contract-permitted wrapper):
// image paths are substituted with short-lived signed transform URLs, internal
// links are rewritten to stay inside the preview, and the site's own stylesheet and
// script are written into the page (lib/page_in_one.ts), so a lone HTML response is
// self-contained.
import { runAfterResponse } from '../lib/after_response.ts';
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { getTemplate, renderForBuilder, latestTemplateVersion, withoutMotion } from '../lib/render.ts';
import { serializeDraft, draftSectionHtml } from '../lib/serializer.ts';
import { validateSnapshot } from '../lib/manifest_validate.ts';
import { previewUrlMap } from '../lib/media.ts';
import { snapshotContentUsable } from '../lib/render_types.ts';
import { placeMapAddress } from '../lib/place_map_core.ts';   // builder item 749 (the small pure part)
import { computeDrawnHash } from '../lib/draft_hash.ts';
import { previewCache, previewCacheKey } from '../lib/preview_cache.ts';
import { injectPreviewBadge, signPreviewImages, goesLiveAt, type BadgeKind } from '../lib/preview_env.ts';
import { siteZone } from '../lib/content_window.ts';
import { pageInOne } from '../lib/page_in_one.ts';
import { publishedOnce } from '../lib/site_live.ts';
import { withSampleWords } from '../lib/sample_words.ts';
import type { Snapshot } from '../lib/render_types.ts';
import type { SiteRow } from '../lib/site.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';


/** Builder item 880: which version this is, for the line at its foot: `at` when it has a time, `name` a launch's own. */
interface Shown { what: BadgeKind; at?: string; name?: string }
async function loadSnapshotFor(site: SiteRow, version: string, publishId: string | null, launchId: string | null, scheduledId: string | null = null):
  Promise<{ snapshot: Snapshot; mediaManifest: any[]; shown: Shown } | { error: string; message: string; status: number } | null> {
  let snapId: string | null = null, shown: Shown = { what: 'draft' };
  if (scheduledId && UUID_RE.test(scheduledId)) {
    // review Dec 13 (01 #2): a publish set for later is drawn as it will go out: the copy kept when
    // it was set, on its own day's clock, with the blog posts live today (lib/held_publish.ts)
    const { heldPublish } = await import('../lib/held_publish.ts');   // loaded when first asked, not at every wake
    const held = await heldPublish(site.id, scheduledId);
    if (!held.ok) return { error: held.error, message: held.message, status: held.status };
    if (!snapshotContentUsable(held.snapshot.content)) return { error: 'not_restorable', message: 'That version predates the current site format and can’t be shown.', status: 410 };
    return { snapshot: held.snapshot as Snapshot, mediaManifest: held.mediaManifest, shown: { what: 'waiting', at: held.scheduled_for } };
  }
  if (launchId && UUID_RE.test(launchId)) {
    // FD-T7: preview a staged Launch through the SAME renderer (no new path)
    const l = await svc(`presence_launches?id=eq.${launchId}&site_id=eq.${site.id}&select=snapshot_id,name,status,scheduled_publish_id&limit=1`);
    snapId = l.json?.[0]?.snapshot_id ?? null;
    if (!snapId) return { error: 'not_restorable', message: 'That launch is no longer available to view.', status: 410 };
    const { name, status, scheduled_publish_id: timeId } = l.json[0];
    shown = { what: status === 'scheduled' ? 'waiting' : status === 'draft' || status === 'approved' ? 'launch' : 'saved', name: String(name || '') };
    if (status === 'scheduled' && UUID_RE.test(String(timeId))) {
      const w = await svc(`presence_scheduled_publishes?id=eq.${timeId}&site_id=eq.${site.id}&select=scheduled_for&limit=1`).catch(() => null);
      shown.at = String(w?.json?.[0]?.scheduled_for || '');
    }
  } else if (publishId && UUID_RE.test(publishId)) {
    const p = await svc(`presence_publishes?id=eq.${publishId}&site_id=eq.${site.id}&select=snapshot_id&limit=1`);
    snapId = p.json?.[0]?.snapshot_id ?? null;
    if (!snapId) return { error: 'not_restorable', message: 'That version is no longer available to view.', status: 410 };
  } else if (version === 'preview') {
    // FD-T20: the pinned Preview snapshot (Draft → Preview → Live)
    const pv = await svc(`presence_site_preview?site_id=eq.${site.id}&select=snapshot_id&limit=1`);
    snapId = pv.json?.[0]?.snapshot_id ?? null;
    if (!snapId) return { error: 'no_preview', message: 'No preview yet — update your preview first.', status: 404 };
  } else if (version === 'live') {
    const p = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
    snapId = p.json?.[0]?.snapshot_id ?? null;
    if (!snapId) return { error: 'not_published', message: 'Nothing is live yet — publish first, then compare.', status: 404 };
  } else {
    return null; // caller serializes the draft
  }
  const s = await svc(`presence_snapshots?id=eq.${snapId}&site_id=eq.${site.id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization`);
  const row = s.json?.[0];
  if (!row) return { error: 'not_restorable', message: 'That version is no longer available to view.', status: 410 };
  // degenerate pre-contract snapshots are retained in history but can't be shown
  if (!snapshotContentUsable(row.content)) return { error: 'not_restorable', message: 'That version predates the current site format and can’t be shown.', status: 410 };
  return {
    snapshot: { content: row.content, content_contract_version: row.content_contract_version, template_slug: row.template_slug, template_version: row.template_version, created_at: row.created_at, dev_customization: row.dev_customization ?? null },
    mediaManifest: row.media_manifest || [], shown,
  };
}

export async function handlePreview(req: Request, site: SiteRow, cors: Record<string, string>) {
  const url = new URL(req.url);
  const page = url.searchParams.get('page') || '/';
  const version = url.searchParams.get('version') || 'draft';
  const publishId = url.searchParams.get('publish_id');
  const launchId = url.searchParams.get('launch_id');
  const scheduledId = url.searchParams.get('scheduled_id');   // review Dec 13 (01 #2)

  const t = getTemplate(site.template_slug, site.template_version);
  if (!t) return json({ error: 'template_missing', message: 'This site’s template isn’t available.' }, 500, cors);

  let snapshot: Snapshot, mediaManifest: any[];
  let blockers = 0, warnings = 0;
  let ownName: string | null = null;   // the draft's real name, for the badge, before any sample words
  let mapWhy: Promise<string> | null = null;   // builder item 749: a draft with an address and no map of it says why

  const loaded = await loadSnapshotFor(site, version, publishId, launchId, scheduledId);
  if (loaded && 'error' in loaded) return json({ error: loaded.error, message: loaded.message }, loaded.status, cors);
  if (loaded) {
    ({ snapshot, mediaManifest } = loaded);
  } else {
    const now = new Date().toISOString(); // preview timestamp = "as of right now" (never persisted)
    // item 259: the draft's empty sections draw as placeholders here, and nowhere else
    ({ snapshot, mediaManifest } = await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now, keepEmpty: true }));
    // builder item 749: the map of the business's address is drawn once, after this answer, while it
    // has none (only on the live server: a test or a local run never reaches out to the map's source)
    const address = snapshot.content?.settings?.place_map ? '' : placeMapAddress(snapshot.content?.locations?.[0] as Parameters<typeof placeMapAddress>[0]);
    if (address) {
      const { ensurePlaceMap, mapWhyTag } = await import('../lib/place_map.ts');
      mapWhy = mapWhyTag(site.id, address);   // read while the page is drawn
      if ((globalThis as { EdgeRuntime?: unknown }).EdgeRuntime) runAfterResponse(ensurePlaceMap(site.id));
    }
    // preview is allowed while INVALID — clients need to see drafts — but blockers ride along in headers
    const v = validateSnapshot(snapshot, t.manifest);
    blockers = v.blockers.length; warnings = v.warnings.length;
    // a new site reads like a site while it's being built; only this draft path fills them (lib/sample_words.ts)
    ownName = (snapshot.content as any)?.identity?.business_name || '';
    snapshot = withSampleWords(snapshot);
  }

  // Phase CP-1 (FD-T8): try-another-look — render THIS snapshot with a different
  // template, preview-only (nothing persisted; content untouched by architecture).
  const tryTemplate = url.searchParams.get('template') || '';
  if (tryTemplate && tryTemplate !== snapshot.template_slug) {
    const v = latestTemplateVersion(tryTemplate);
    const cand = v ? getTemplate(tryTemplate, v) : null;
    if (!cand) return json({ error: 'bad_template', message: 'That look isn’t available.' }, 400, cors);
    if (cand.manifest.content_contract_version !== snapshot.content_contract_version) {
      return json({ error: 'incompatible_template', message: 'That look can’t show this content yet.' }, 400, cors);
    }
    snapshot = { ...snapshot, template_slug: tryTemplate, template_version: v! };
  }

  // builder item 941: Preview asks for the site's motion (&motion=1); whatever doesn't, the canvas first, stays still
  if (url.searchParams.get('motion') !== '1') snapshot = withoutMotion(snapshot);

  // M8: cache the deterministic render keyed by the M3 content hash of the FINAL
  // snapshot (captures content + template override + dev layer). Any draft edit
  // changes the hash → a different key → automatic invalidation (never stale).
  // The render is the only cached step; signed image URLs are re-applied per
  // request below, so a cache hit never carries an expired URL. Publish never
  // reads this cache. A cache MISS on a served draft also records blockers/warnings.
  let fileMap: Record<string, string | Uint8Array>;
  let cacheHit = false;
  try {
    const hash = await computeDrawnHash(snapshot);
    const key = previewCacheKey(site.id, 'draft', hash);
    const cached = previewCache.get(key);
    if (cached) {
      fileMap = cached.fileMap;
      if (loaded === null) { blockers = cached.blockers; warnings = cached.warnings; }
      cacheHit = true;
    } else {
      // Phase B1: same renderSnapshot as publish/restore — preview is pixel-identical
      // to production for the same snapshot (incl. the Developer-Mode layer). It keeps
      // every section style (item 106) for the canvas's quick section redraws.
      fileMap = await renderForBuilder(snapshot);
      previewCache.set(key, { fileMap, mediaManifest, blockers, warnings });
    }
  } catch (e) {
    console.error('preview render failed:', (e as Error)?.message);
    return json({ error: 'render_failed', message: 'We couldn’t draw this preview. Your content is safe — your concierge has been notified.' }, 500, cors);
  }
  // builder items 864 and 880: the pages this version draws; with &read=, the pages themselves, for
  // "Usable by everyone" to read (no photo is signed or sent). Loaded when first asked, not at every wake
  if (url.searchParams.get('list') === '1') {
    const { drawnPages, readBatch } = await import('../lib/drawn_pages.ts');
    const pages = drawnPages(fileMap, snapshot.content, snapshot.template_slug), from = url.searchParams.get('read');
    return json({ data: { pages, ...(from === null ? {} : readBatch(fileMap, pages, Number(from))) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  const filePath = page === '/' ? 'index.html' : `${page.replace(/^\/|\/$/g, '')}/index.html`;
  let html = fileMap[filePath] as string | undefined;
  if (!html) return json({ error: 'page_not_found', message: loaded ? 'This version of your site doesn’t have that page.' : `No page at ${page}.` }, 404, cors);

  // the contract-permitted wrapper: signed-image substitution + internal link rewrite
  html = signPreviewImages(html!, await previewUrlMap(mediaManifest));
  // builder item 554: the site's own fonts, from their private copies
  if (html!.includes('url(/fonts/own/')) html = await (await import('../lib/own_fonts_store.ts')).withOwnFontLinks(html!, site.id);
  html = html!.replaceAll('https://preview.invalid', '');
  // builder item 879: the site's own styles and script, inside the page (a lone HTML response can't fetch them)
  html = pageInOne(html, fileMap, 'frame', publishedOnce(site));

  // M8: draft watermark — visible "this is a preview, not the live site" badge on
  // DRAFT/PREVIEW content only. Injected here in the preview wrapper, NEVER inside
  // renderSnapshot → it can never reach a published deploy. (Explicit live/publish
  // comparison views stay clean so the operator sees the true published look.)
  if (version === 'draft' || version === 'preview') {
    const bizName = ownName ?? ((snapshot.content as any)?.identity?.business_name || '');
    // builder item 705 (review Dec 13, 11 d5): a kept version opened from Versions (publish_id) says whether it is
    // the one live now; builder item 880: a version kept or waiting says what it is, and when it goes out
    const shown: Shown = loaded ? loaded.shown : { what: 'draft' };
    let what = shown.what;
    if (loaded && publishId && UUID_RE.test(publishId) && !launchId && !scheduledId) {
      const live = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=id&order=created_at.desc&limit=1`).catch(() => null);
      const liveId = live && live.ok && Array.isArray(live.json) ? String(live.json[0]?.id || '') : '';
      if (liveId) what = liveId === publishId ? 'live' : 'earlier';
    }
    const more = shown.at ? goesLiveAt(shown.at, siteZone(snapshot.content?.locations)) : shown.name;
    html = injectPreviewBadge(html!, bizName, what, more, !!site.last_published_at);
  }
  if (mapWhy) { const tag = await mapWhy; html = html!.replace('</head>', () => `${tag}</head>`); }

  return new Response(html, {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Presence-Draft-Blockers': String(blockers),
      'X-Presence-Draft-Warnings': String(warnings),
      'X-Presence-Preview-Version': loaded ? (publishId ? 'publish' : 'live') : 'draft',
      'X-Presence-Preview-Cache': cacheHit ? 'hit' : 'miss',
    },
  });
}

// Item 26: POST /preview/section {blocks, index} — one section of the page's unsaved list,
// drawn as the draft would draw it, so the canvas can show a change before its save lands.
// The list is the page's own (home or a custom page); photos get the same signed preview
// addresses /preview gives them. Nothing is stored.
export async function handlePreviewSection(req: Request, site: SiteRow, cors: Record<string, string>) {
  let body: { blocks?: unknown; index?: unknown } | null = null;
  try { body = await req.json(); } catch { /* answered below */ }
  const blocks = Array.isArray(body?.blocks) ? (body!.blocks as unknown[]).slice(0, 64) : null;
  const index = Number(body?.index);
  if (!blocks || !Number.isInteger(index) || index < 0 || index >= blocks.length) {
    return json({ error: 'bad_request', message: 'Send the page’s sections and which one to draw.' }, 400, cors);
  }
  const t = getTemplate(site.template_slug, site.template_version);
  if (!t) return json({ error: 'template_missing', message: 'This site’s template isn’t available.' }, 500, cors);
  try {
    const { html, mediaManifest } = await draftSectionHtml(site.id, t.manifest, blocks, index, new Date().toISOString());
    const out = signPreviewImages(html, await previewUrlMap(mediaManifest));
    return json({ data: { html: out } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  } catch (e) {
    console.error('preview section failed:', (e as Error)?.message);
    return json({ error: 'render_failed', message: 'We couldn’t draw that section just now. Your edit is safe and still saving.' }, 500, cors);
  }
}
