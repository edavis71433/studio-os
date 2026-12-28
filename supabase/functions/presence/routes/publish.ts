// ── POST /publish · POST /restore · GET /publishes ───────────────────────────
// The permanent publishing pipeline (⟐1 status-driven):
//   entitlement (boundary, done) → in-flight check → validate → snapshot →
//   publish record → render → variants → Deploy API → brief poll → record/site
// Restore (business recovery) is the SAME pipeline fed a retained historical
// snapshot with kind=restore. History never lies; clients get plain language.
import { fetchLibraryFonts, libraryFontsIn } from '../lib/fonts.ts';
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { followPublished } from '../lib/one_services.ts';   // builder item 740: booking follows what goes live
import { getTemplate, renderSnapshot } from '../lib/render.ts';
import { publishedCspFor, siteHomes } from '../lib/site_csp.ts';
import { toolOrigins } from '../lib/outside_tools.ts';   // builder item 554
import { normalizeOwnFonts, ownFontsIn, sitePath, FONT_WEIGHTS } from '../lib/own_fonts.ts';   // builder item 554
import { liveContent, lockIdsIn, lockPages } from '../lib/page_access.ts';
import { readPageLocks } from './page_locks.ts';
import { serializeDraft } from '../lib/serializer.ts';
import { validateSnapshot } from '../lib/manifest_validate.ts';
import { fetchVariants } from '../lib/media.ts';
import { eagerFirstPhoto, withoutAvif } from '../lib/photo_files.ts';
import { withBookingData } from '../lib/site_send.ts';   // builder item 602
import { putBackUsed, putBackWhatTheDraftUses } from '../lib/media_trash.ts';
import { deployFileMap, netlifyConfigured, setSitePassword, getSite, digestFiles, sameFiles, listDeploys } from '../lib/netlify.ts';
import type { DeployFile, NetlifySiteInfo } from '../lib/netlify.ts';
import { withForwarding } from '../lib/domain_notify.ts';
import { mergeSecurityHeaders, mergeAssetCaching, isStudioOwnDomain } from '../lib/security_headers.ts';
import { writeChangeEvent, draftChangesOnly } from '../lib/provenance.ts';
import { versionName } from '../lib/change_log.ts';
import type { Snapshot } from '../lib/render_types.ts';
import { PUBLISH_BLOCKED_STATES, publishRefusal } from '../lib/lifecycle.ts';
import { parseIdempotencyKey, cooldownRemainingMs, postKeyKind, replayData } from '../lib/publish_guard.ts';
import { deployCeiling, deployCeilingExceeded, reconcileSitePublishes } from '../lib/deploy_reconcile.ts';
import { computeDraftHash } from '../lib/draft_hash.ts';
import { raiseNotice, clearPublishFailed } from '../lib/notice.ts';
import { publishActorKind, changeActorKind, actorKindCheckViolation, legacyActorKind } from '../lib/actor_kind.ts';
import { describeChanges } from '../lib/diff.ts';
import { normalizeSnapshotContent } from '../lib/render_types.ts';
import { tickChecklistForCustomerSite, emailCustomerSiteLive } from '../lib/service_bridge.ts';
import { readIfMatch, preconditionOutcome, staleConflictBody, draftAsFound } from '../lib/optimistic_lock.ts';
import { describeVersionDiff, resolveTimewarpTarget, normalizeTimewarpDate, cleanCheckpointName, type TimewarpVersion } from '../lib/preview_env.ts';
import { captureDraftSnapshot } from '../lib/staging.ts';
import { lockedRestoreMessage } from '../lib/section_lock.ts';
import { insertSnapshot as insertSnapshotRow, type DraftSettings } from '../lib/draft_settings.ts';
import { readReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { renderOfflinePage, offlineFileMap } from '../lib/offline_page.ts';
import { normalizeComingSoon, renderComingSoonPage, comingSoonFileMap } from '../lib/coming_soon.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { snapshotContentUsable } from '../lib/render_types.ts';
import type { SnapshotContent } from '../lib/render_types.ts';
import type { SiteRow } from '../lib/site.ts';
import { siteOrigin, hostedName, siteHosts, waitsForDomain } from '../lib/site.ts';
import { startCheckingSends } from '../lib/form_check.ts';
import { checkSoon } from '../lib/check_soon.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { addPublishStops } from '../lib/publish_stops.ts';   // items 145, 196 and 680
import { guardedFetch } from '../../_shared/tools/url_guard.ts';   // builder item 204
import { lockStop } from '../lib/publish_lock.ts';
import { hostOutOfCredits, OUT_OF_CREDITS_STUDIO, OUT_OF_CREDITS_CLIENT } from '../lib/host_credits.ts';   // builder item 358
import { rootIconFiles, withTouchIcon } from '../lib/icon_files.ts';   // builder item 528
import { SITE_COLS } from '../lib/site.ts';
import { publicBase } from '../../_shared/public_base.ts';
import { SITE_DEFAULT_TZ } from '../lib/visits.ts';
import { dayEndIn } from '../lib/content_window.ts';


export const CALM = 'We hit a snag updating your site and we’re on it — nothing changed on your live site.';

/** Item 208: the host deploy of the newest live publish, and the files it went up with
 *  (path → SHA-1, migration 0205). Null before the migration, or when the newest live
 *  publish didn't record them. */
export async function liveDeployFiles(siteId: string): Promise<{ deployId: string; files: Record<string, string> } | null> {
  const r = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=netlify_deploy_id,deploy_files&order=created_at.desc&limit=1`).catch(() => null);
  const row = r && r.ok && Array.isArray(r.json) ? r.json[0] : null;
  const files = row?.deploy_files;
  return row?.netlify_deploy_id && files && typeof files === 'object' && !Array.isArray(files) ? { deployId: String(row.netlify_deploy_id), files: files as Record<string, string> } : null;
}

// ── The offline mark follows the host (G10) ──────────────────────────────────
// presence_sites.offline_at says visitors see the "temporarily offline" holding page. Take
// offline sets it once the page is sent; a deploy of a real version going live lifts it.
/** The title Take offline's deploy carries on the host, so it can be found there again. */
export const OFFLINE_PAGE_TITLE = 'offline holding page';
/** Netlify's states for a deploy it hasn't finished: it can still go live. */
const UNFINISHED_DEPLOY = new Set(['new', 'enqueued', 'building', 'uploading', 'uploaded', 'preparing', 'prepared', 'processing', 'processed', 'retrying']);
/** A holding page still unfinished this long after it was sent is taken as stuck for good. */
export const HOLDING_PAGE_WAIT_MS = 15 * 60_000;
export const OFFLINE_IN_PROGRESS = 'Your site is still going offline. Give it a minute, then try again.';

/** Is a Take offline's holding page still on its way? Take offline marks the site once the page
 *  is sent, even when the host hasn't finished it by the time the request stops waiting
 *  (lib/netlify.ts, DEPLOY_POLL_MS), so only a site marked offline can have one. A deploy sent
 *  now would race it: if the holding page landed last, visitors would get it while the site
 *  read online. Any doubt (no mark, no column before 0111, the host's list unreadable) is a no.
 *  By site id, so the scheduler can ask before it claims a due row (ops/scheduler.ts). */
export async function holdingPageOnItsWay(siteId: string, nowMs = Date.now()): Promise<boolean> {
  const cur = await svc(`presence_sites?id=eq.${siteId}&select=offline_at,netlify_site_id&limit=1`).catch(() => null);
  const row = cur?.ok && Array.isArray(cur.json) ? cur.json[0] : null;
  if (!row?.offline_at || !row.netlify_site_id) return false;
  const list = await listDeploys(String(row.netlify_site_id), 10).catch(() => null);
  const page = list?.ok ? list.deploys.find((d) => d.title === OFFLINE_PAGE_TITLE) : undefined;   // the newest: the host lists newest first
  return !!page && UNFINISHED_DEPLOY.has(page.state) && nowMs - Date.parse(page.created_at) < HOLDING_PAGE_WAIT_MS;
}

/** The answer when the live site already had every file: nothing was sent. */
export function unchangedMessage(kind: 'publish' | 'restore'): string {
  return kind === 'restore'
    ? 'Your live site already shows that version, so nothing needed sending.'
    : 'Your live site already shows these changes, so nothing needed sending.';
}

export async function changeSummary(siteId: string): Promise<string> {
  const lastLive = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=created_at&order=created_at.desc&limit=1`);
  const since = lastLive.json?.[0]?.created_at;
  // item 239: a launch's steps and the preview's link are kept in the log but change nothing to publish
  const ev = await svc(`presence_change_events?site_id=eq.${siteId}${since ? `&created_at=gt.${encodeURIComponent(since)}` : ''}&${draftChangesOnly()}&select=entity_type,action,summary,detail&order=created_at.asc&limit=200`);
  const rows: Array<{ entity_type: string; action: string; summary?: string; detail?: { fields?: unknown } | null }> = Array.isArray(ev.json) ? ev.json : [];
  // builder item 456: named by its biggest change in words, not by counts
  return versionName(rows, !since && lastLive.ok);
}

/** Core pipeline shared by publish and restore — ONE path, ever.
 *  Exported for the admin operations (force publish / retry / restore-snapshot),
 *  which are the SAME pipeline with a staff actor — never a second path. */
export async function runPipeline(site: SiteRow, principal: Principal, kind: 'publish' | 'restore', snapshotArg: { snapshot: Snapshot; snapshotId?: string; mediaManifest: any[]; draftSettings?: DraftSettings }, summary: string, cors: Record<string, string>, idempotencyKey?: string, opts?: { changeCount?: number; why?: 'address' }) {
  // Studio audit change 2: 'staff' (platform) · 'operator' (the client's studio,
  // scoped in via ?client=) · 'client' (the owner). The client's room reads this
  // back as "published by your studio" for the first two (lib/actor_kind.ts). Item 239: a
  // publish the scheduler fires is 'system', which the column has taken since 0015.
  let actorKind: string = changeActorKind(principal);
  let snapshotId = snapshotArg.snapshotId;
  // Item 214: while publishing is locked, nothing goes live, by this or any other route
  const locked = await lockStop(site.id, publishActorKind(principal));
  if (locked) return json(locked.body, locked.status, cors);
  // G10: wait for a holding page still on its way, as Take offline waits for a publish in flight
  if (await holdingPageOnItsWay(site.id)) return json({ error: 'offline_in_progress', message: OFFLINE_IN_PROGRESS }, 409, cors);

  // ── M5: per-stage telemetry via structured logging (reuses the logging floor —
  //    no new monitoring system, no DB migration). `st` holds cumulative ms from
  //    t0 per stage; emitted once at the terminal outcome (success or fail). ──
  const t0 = performance.now();
  const st: Record<string, number> = {};
  const at = (k: string) => { st[k] = Math.round(performance.now() - t0); };
  const counts: Record<string, number> = {};   // item 208: photos named by digest, files the host asked for

  // ── M5: global concurrent-deploy ceiling — an operational safeguard ON TOP OF
  //    (never replacing) the per-site one-in-flight index. Counts deploys currently
  //    uploading to Netlify across ALL sites; over the ceiling we shed load with a
  //    retryable 503 BEFORE any snapshot/record is created. Fail-OPEN: a count
  //    hiccup never blocks publishing. The count is a bare number → no tenant leak.
  const ceiling = deployCeiling();
  if (ceiling > 0) {
    const dq = await svc(`presence_publishes?status=eq.deploying&select=id&limit=${ceiling + 1}`);
    if (dq.ok && Array.isArray(dq.json) && deployCeilingExceeded(dq.json.length, ceiling)) {
      console.log(JSON.stringify({ evt: 'deploy_ceiling', site_id: site.id, kind, deploying: dq.json.length, ceiling }));
      return json({ error: 'deploy_busy', message: 'The publishing system is briefly at capacity — please try again in a moment.', retry_after: 10 }, 503, { ...cors, 'Retry-After': '10' });
    }
  }

  // persist snapshot (publish only; restore reuses the retained one)
  if (!snapshotId) {
    if (snapshotArg.snapshot.content.posts?.length) await (await import('../lib/post_dates.ts')).datePosts(site.id, snapshotArg.snapshot.content);   // builder item 773
    const insertSnapshot = (byKind: string) => insertSnapshotRow({
      site_id: site.id, content: snapshotArg.snapshot.content, media_manifest: snapshotArg.mediaManifest,
      content_contract_version: snapshotArg.snapshot.content_contract_version,
      template_slug: snapshotArg.snapshot.template_slug, template_version: snapshotArg.snapshot.template_version,
      dev_customization: snapshotArg.snapshot.dev_customization ?? null,  // Phase B1: capture the dev layer with the snapshot
      created_by: principal.userId, created_by_kind: byKind,
    }, snapshotArg.draftSettings);   // the sections, pages and menu as stored, for a restore
    let ins = await insertSnapshot(actorKind);
    // a database that predates migration 0133 rejects 'operator' (23514) — degrade
    // to 'staff' for the WHOLE pipeline (snapshot + publish record agree), never 502
    if (!ins.ok && actorKind === 'operator' && actorKindCheckViolation(ins.json, ins.text)) { actorKind = legacyActorKind(actorKind); ins = await insertSnapshot(actorKind); }
    if (!ins.ok || !ins.json?.[0]?.id) return json({ error: 'snapshot_failed', message: CALM }, 502, cors);
    snapshotId = ins.json[0].id as string;
  }
  at('snapshot');

  // publish record — the partial unique index IS the race-safe one-in-flight gate.
  // M4: when an idempotency key is present it is stored here, and a second partial
  // unique index on (site_id, idempotency_key) makes a racing same-key insert 409.
  const insertRecord = (byKind: string) => svc('presence_publishes', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, snapshot_id: snapshotId, kind, actor: principal.userId, actor_kind: byKind, change_summary: summary, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) }),
  });
  let rec = await insertRecord(actorKind);
  if (!rec.ok && rec.status !== 409 && actorKind === 'operator' && actorKindCheckViolation(rec.json, rec.text)) { actorKind = legacyActorKind(actorKind); rec = await insertRecord(actorKind); }   // pre-0133 degrade (see above)
  if (rec.status === 409) {
    // Distinguish the two per-site unique gates. With a key, a 409 is (almost
    // always) the idempotency index racing an identical retry → replay the
    // existing publish (never a second deploy). Otherwise it's the one-in-flight
    // gate. The lookup is site-scoped, so one tenant's key can't reach another's.
    if (idempotencyKey) {
      const ex = await svc(`presence_publishes?site_id=eq.${site.id}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=status,change_summary&limit=1`);
      const row = ex.json?.[0];
      if (row) return json({ data: replayData(row) }, 200, cors);
    }
    return json({ error: 'publish_in_progress', message: 'A publish is already in progress — give it a moment to finish.' }, 409, cors);
  }
  if (!rec.ok || !rec.json?.[0]?.id) return json({ error: 'record_failed', message: CALM }, 502, cors);
  const pubId = rec.json[0].id as string;
  at('record');
  // M5: one structured telemetry line per publish at its terminal outcome —
  // stage timings + total; never throws (telemetry must not break a publish).
  const logStages = (outcome: string) => {
    try { console.log(JSON.stringify({ evt: 'publish_stages', pub_id: pubId, site_id: site.id, kind, outcome, ms: st, total_ms: Math.round(performance.now() - t0), files: counts })); } catch { /* */ }
  };
  const fail = async (stage: string, detail: string) => {
    at(stage);
    logStages('failed:' + stage);
    await svc(`presence_publishes?id=eq.${pubId}`, { method: 'PATCH', body: JSON.stringify({ status: 'failed', error_text: `${stage}: ${detail}`.slice(0, 1000), completed_at: new Date().toISOString() }) });
    // P2-F G3 — surface the failure as a website-attention notice on the ONE
    // notice model, so an async/scheduled publish the owner wasn't watching still
    // reaches the card + bell. Idempotent per publish id (no storm on retry).
    // Builder item 701: a post whose time came, or one taken off, has its own line, once however many tries fail.
    if (site.client_id && (postKeyKind(idempotencyKey) ?? 'now') === 'now') await raiseNotice({
      siteId: site.id, clientId: site.client_id, kind: 'publish_failed', period: `pub:${pubId}`,
      headline: 'A publish didn’t go through',
      body: 'Your latest changes couldn’t be published (nothing on your live site changed). Open your website and try publishing again — your work is safe in the draft.',
    });
    // Builder item 358: the host refused it for want of credits. Say so, not "we hit a snag":
    // the studio is told what to do, a client only that it waits on the studio.
    if (stage === 'deploy' && hostOutOfCredits(detail)) return json({ error: 'host_out_of_credits', message: actorKind === 'client' ? OUT_OF_CREDITS_CLIENT : OUT_OF_CREDITS_STUDIO }, 502, cors);
    return json({ error: 'publish_failed', message: CALM }, 502, cors);
  };

  if (!site.netlify_site_id) return await fail('config', 'site has no netlify_site_id (admin has not connected hosting)');
  if (!netlifyConfigured()) return await fail('config', 'NETLIFY_AUTH_TOKEN not configured');

  // render (pure) + variants (EXIF-stripped webp bytes) → one file map.
  // Phase B1: renderSnapshot is the ONE render entry — it applies the snapshot's
  // Developer-Mode layer, so a developer edit publishes identically to any change.
  const t = getTemplate(snapshotArg.snapshot.template_slug, snapshotArg.snapshot.template_version);
  if (!t) return await fail('render', `unknown template ${snapshotArg.snapshot.template_slug}@${snapshotArg.snapshot.template_version}`);
  // Phase F FD-2: activate the site's contact form — the template renders a real
  // <form> posting to the public capture endpoint (was a mailto CTA when absent).
  const fnBase = publicBase();   // builder item 549: a published site's forms and booking name the server's public address
  const siteCfg = {
    baseUrl: siteOrigin(site),
    siteId: site.id,   // AN-2: baked into the injected first-party analytics tracker
    ...(fnBase ? { formEndpoint: `${fnBase}/functions/v1/presence/forms/${site.id}/submit` } : {}),
    // Phase BK: the native-booking API base — the booking block's first-party enhancer
    // reads it to call /types, /slots, and POST a booking (all same-origin to the fn).
    ...(fnBase ? { bookEndpoint: `${fnBase}/functions/v1/presence/book/${site.id}` } : {}),
  };
  let fileMap: Record<string, string | Uint8Array>;
  let csp = '';
  // Items 48 and 120: a private page stays off the live site and a password page goes up
  // sealed (lib/page_access.ts). The snapshot Versions keeps is the draft as it was; only what
  // is drawn for the live site changes. A password page whose key can't be read stays off too.
  const locks = await readPageLocks(site.id, lockIdsIn(snapshotArg.snapshot.content));
  const { content: liveC, sealed } = liveContent(snapshotArg.snapshot.content, new Set(locks.keys()));
  // Builder item 1007: drawn as of now, whatever day the version was kept. Put back up on its own day's clock (Publish
  // again, Back online, a new address, a rollback), a bar, a timed section or a special day that had ended was on the site
  // again, and the job that takes them down (ops/scheduler.ts) goes by when the publish began, so it never looked.
  const liveSnap = { ...snapshotArg.snapshot, content: liveC, created_at: new Date().toISOString() };
  try {
    fileMap = await renderSnapshot(liveSnap, siteCfg);
    // builder item 309: with no domain of its own yet, its pages at the built-in address ask search engines to wait
    if (waitsForDomain(site)) fileMap = (await import('../lib/built_in_address.ts')).waitForDomain(fileMap, siteCfg.baseUrl);
  } catch (e) { return await fail('render', String(e).slice(0, 300)); }
  at('render');
  // Item 208: a photo the live site already has is named by the digest it went up with,
  // and made again only if the host asks for it
  // Item 218: a version going back up that uses a file in the Trash takes it out of the Trash
  // first (the stored file is still there, so its photos come out as before)
  if (kind === 'restore') await putBackUsed(site.id, snapshotArg.mediaManifest.map((m) => String(m.media_id || '')), principal, 'a version going live uses it');
  const lastLive = await liveDeployFiles(site.id);
  // Nov 30 speed test: a photo whose AVIF is no smaller than its WebP goes up as WebP only, and
  // the pages stop naming its AVIF files; that happens before a password page is sealed
  const { files: images, failed, reused, noAvif } = await fetchVariants(snapshotArg.mediaManifest, lastLive?.files ?? null, { smallerOnly: true });
  if (failed.length) return await fail('images', `variant generation failed for: ${failed.join('; ')}`);
  // and each page asks for its first photo at once, by itself (item 308, the same test's bug 4)
  fileMap = Object.fromEntries(Object.entries(fileMap).map(([k, v]) => [k, typeof v === 'string' && k.endsWith('.html') ? eagerFirstPhoto(withoutAvif(v, noAvif)) : v]));
  // builder item 602: a page with the booking form carries what it offers, so a view asks the server for nothing
  // until the visitor touches the form (a read that fails leaves the pages asking, as before)
  if (Object.entries(fileMap).some(([k, v]) => typeof v === 'string' && k.endsWith('.html') && v.includes('<div class="booking-widget" data-book='))) {
    const offer = await (await import('./booking.ts')).bookingTypesData(site.id, snapshotArg.snapshot?.content).catch(() => null);   // item 978: by this version, not the one before it
    if (offer) fileMap = Object.fromEntries(Object.entries(fileMap).map(([k, v]) => [k, typeof v === 'string' && k.endsWith('.html') ? withBookingData(v, offer) : v]));
  }
  try {
    const drawn = fileMap;   // item 144: a sealed page's scripts run once it is opened, so they are named from here
    fileMap = await lockPages(fileMap, sealed.map((p) => ({ ...p, ...locks.get(p.lock)! })));
    csp = await publishedCspFor([drawn, fileMap], fnBase ? new URL(fnBase).origin : '', siteHomes(site), toolOrigins((liveSnap.content as { settings?: { outside_tools?: unknown } })?.settings?.outside_tools), snapshotArg.snapshot?.dev_customization?.custom_css ?? null);   // item 554: the studio's named tools; round eight: the developer's CSS, so its exact block is left out
    // Builder item 528: favicon.ico and the phone's home-screen icon, drawn from the site's own
    // icon; the host answered favicon.ico with its own logo. Best-effort: none drawn, none named.
    const icons = await rootIconFiles(fileMap, (liveSnap.content as { settings?: { icon?: { variants?: Record<string, string> } | null } })?.settings?.icon, snapshotArg.mediaManifest || []).catch(() => ({} as Record<string, Uint8Array>));
    if (icons['apple-touch-icon.png']) fileMap = { ...withTouchIcon(fileMap), ...icons };
  } catch (e) { return await fail('render', String(e).slice(0, 300)); }
  const files: Record<string, DeployFile> = { ...fileMap, ...images };
  at('images');
  // the library fonts the style names, copied into the site so it never loads one from elsewhere
  const { files: fonts, failed: fontsFailed } = await fetchLibraryFonts(libraryFontsIn(snapshotArg.snapshot?.dev_customization?.theme_tokens));
  // Item 89: a font file that still can't be fetched doesn't stop the publish. Its page shows
  // the font's fallback until the next publish copies it; a publish that failed here said
  // "We hit a snag" over a site that would have looked fine.
  if (fontsFailed.length) console.warn(`[publish] font files not copied, the fallback font shows: ${fontsFailed.join('; ')}`);
  Object.assign(files, fonts);
  // Builder item 554: the site's own fonts its style names, copied from the private store to /fonts/own/. One
  // that can't be read is left out, as above: its pages show the fallback until the next publish copies it.
  const own = ownFontsIn(snapshotArg.snapshot?.dev_customization?.theme_tokens, normalizeOwnFonts((snapshotArg.snapshot?.content as { settings?: { own_fonts?: unknown } })?.settings?.own_fonts));
  for (const f of own) for (const w of FONT_WEIGHTS) {
    if (!f.files[w]) continue;
    const bytes = await (await import('../lib/own_fonts_store.ts')).fontBytes(f.files[w]!.path);   // loaded when a site has fonts of its own
    if (bytes) files[sitePath(f, w)] = bytes; else console.warn(`[publish] own font not copied, the fallback font shows: ${f.files[w]!.path}`);
  }
  at('fonts');

  // ── Response-level security headers (parity with the marketing site) ────────
  // The tenant HTML already carries a <meta> CSP (defense-in-depth, kept). Ship a
  // Netlify `_headers` file too, so every published page ALSO returns HSTS,
  // clickjacking (X-Frame-Options DENY + CSP frame-ancestors 'none'), MIME-sniff,
  // referrer, permissions, and a real CSP header. Merged into (never clobbering)
  // the template's asset-cache `_headers`. One source of truth: lib/security_headers.ts.
  // Item 144: the CSP is the one this site's own pages need (publishedCspFor, above).
  // Builder item 390: "HTTPS only" for one year on the site's own name; the strong form only on the studio's own domains.
  files['_headers'] = mergeSecurityHeaders(mergeAssetCaching(typeof files['_headers'] === 'string' ? files['_headers'] as string : undefined), csp, { strongHsts: isStudioOwnDomain(site.custom_domain) });
  // Item 163 (review domains finding 12): an old domain kept on the site when the domain changed
  // forwards to the current one, path and all. Netlify serves an extra name as-is; only a rule at
  // the top of _redirects makes it a permanent move. Netlify's own list of names is the record.
  let nfs: { ok: boolean; site?: NetlifySiteInfo } | null = null;
  if (site.custom_domain && site.netlify_site_id) {
    nfs = await getSite(site.netlify_site_id).catch(() => null);
    const aliases = nfs && nfs.ok && nfs.site ? nfs.site.domain_aliases || [] : [];
    if (aliases.length) files['_redirects'] = withForwarding(typeof files['_redirects'] === 'string' ? files['_redirects'] as string : '', aliases, site.custom_domain);
  }

  // Item 208 (review file 03, findings 1 and 11): every deploy is a paid one, a publish and a
  // restore alike. When the live site already has exactly these files, under the deploy the
  // newest live publish made, nothing is sent: the publish is recorded, and the site is as it was.
  const digests = await digestFiles(files);
  if (lastLive && sameFiles(digests, lastLive.files)) {
    nfs ??= await getSite(site.netlify_site_id).catch(() => null);
    if (nfs?.ok && nfs.site?.published_deploy_id === lastLive.deployId) {
      const done = new Date().toISOString();
      await svc(`presence_publishes?id=eq.${pubId}`, { method: 'PATCH', body: JSON.stringify({ status: 'live', netlify_deploy_id: lastLive.deployId, completed_at: done }) });
      // separate and best-effort: a database without 0205 never fails the status write above
      await svc(`presence_publishes?id=eq.${pubId}`, { method: 'PATCH', body: JSON.stringify({ unchanged: true, deploy_files: digests }) }).catch(() => {});
      await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'live', last_published_at: done }) });
      // builder item 740 (review of PR 720, M1): the booking services follow the version that went live, never a draft
      await followPublished(site.id, (snapshotArg.snapshot.content as { offerings?: unknown } | null)?.offerings).catch(() => 0);
      // Item 243: the host is showing the last live version, so the site isn't Offline, even when
      // it was marked so (an offline page that never went up, or a deploy put back by hand).
      // Before, Bring back online and Publish answered "live" here and left the mark for good.
      // And the timed-section sweep works out this version's next instant, as after any live
      // publish: a section timed to appear later renders the same files today. Both separate
      // and best-effort, like the same writes below.
      await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ offline_at: null }) }).catch(() => {});
      await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ next_window_at: null }) }).catch(() => {});
      if (site.client_id) await clearPublishFailed(site.client_id);
      await tickChecklistForCustomerSite(site.id, 'site_live', 'publish', 'system').catch(() => false)
        .then((fresh) => fresh ? emailCustomerSiteLive(site.id) : false).catch(() => false);
      await writeChangeEvent({ siteId: site.id, entityType: kind, entityId: null, action: kind, summary, principal, provenance: 'human' });
      counts.reused = reused;
      logStages('unchanged');
      return json({ data: { status: 'live', unchanged: true, message: unchangedMessage(kind), summary } }, 200, cors);
    }
  }

  await svc(`presence_publishes?id=eq.${pubId}`, { method: 'PATCH', body: JSON.stringify({ status: 'deploying' }) });
  const dep = await deployFileMap(site.netlify_site_id, files, { title: `${kind} ${pubId}`, digests });
  if (!dep.ok) return await fail('deploy', dep.error || 'unknown');
  at('deploy');
  counts.reused = reused; counts.uploaded = dep.uploaded ?? 0;
  // Item 140: these pages ask for a time ticket before they send, so from now on this
  // site's form sends and bookings must carry one (lib/form_check.ts). Best-effort.
  if (siteCfg.formEndpoint) await startCheckingSends(site.id).catch(() => {});

  const live = dep.state === 'ready';
  await svc(`presence_publishes?id=eq.${pubId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: live ? 'live' : 'deploying', netlify_deploy_id: dep.deployId, ...(live ? { completed_at: new Date().toISOString() } : {}) }),
  });
  // Item 208: what went up, for the next publish to compare with. Separate and best-effort,
  // like offline_at below: a database without 0205 never fails the status write above.
  if (dep.files) await svc(`presence_publishes?id=eq.${pubId}`, { method: 'PATCH', body: JSON.stringify({ deploy_files: dep.files }) }).catch(() => {});
  if (live) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'live', last_published_at: new Date().toISOString() }) });
  // builder item 740 (review of PR 720, M1): the booking services follow the version that went live, never a draft. A deploy
  // the host finishes later follows in lib/deploy_reconcile.ts
  if (live) await followPublished(site.id, (snapshotArg.snapshot.content as { offerings?: unknown } | null)?.offerings).catch(() => 0);
  // G10: a live deploy of real content IS being online — any publish/restore that
  // goes live lifts the offline veil. Separate best-effort PATCH so a database
  // without 0111 applied never fails the main status write above.
  if (live) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ offline_at: null }) }).catch(() => {});
  // Item 206: what visitors see just changed, so the next tick checks the site's health.
  if (live) await checkSoon(site.id);
  // Item 90: the timed-section sweep works out this snapshot's next show-from or show-until
  // instant on its next tick. Separate and best-effort, like offline_at: before 0142 the
  // column doesn't exist, and the status write above must not fail over it.
  if (live) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ next_window_at: null }) }).catch(() => {});
  // G3 — a successful publish clears any lingering publish-failed attention notice.
  if (live && site.client_id) await clearPublishFailed(site.client_id);
  // Studio audit change 2 — the client is TOLD when their studio publishes for
  // them. Operator publishes only (the owner's own publish needs no echo; a
  // platform-staff repair is the admin's business, logged in History). One
  // dismissible row per publish (`pub:<id>`, no teardown → never a once-per-
  // lifetime trap), on the ONE notice model, so it reaches the bell, Today and
  // the client's device like every other notice. Best-effort; never fails a publish.
  // builder 708 (review L14 #15i): only once the host has it live, as the line below; before, the client's
  // bell said "published" while the host was still working, and kept saying it when the deploy failed
  if (live && actorKind === 'operator' && site.client_id) {
    const n = opts?.changeCount;
    const body = opts?.why === 'address'   // builder item 523: the same version, with the new address
      ? 'Your studio connected a new address, and your website went up again with it. Nothing else changed.'
      : kind === 'restore'
      ? 'Your studio brought back an earlier version of your website. Nothing is needed from you — open your website to see what changed.'
      : typeof n === 'number' && n > 0
        ? `Your studio published ${n} change${n === 1 ? '' : 's'} to your website. Nothing is needed from you — open your website to see what changed.`
        : 'Your studio published a change to your website. Nothing is needed from you — open your website to see what changed.';
    await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'studio_published', period: `pub:${pubId}`, headline: 'Your studio published a change', body }).catch(() => false);
  }
  // Builder list item 47: every finished publish is an UPDATE row on the site (any actor,
  // a scheduled one too), so the studio's bell can say "Bacchus Kitchen published 3 changes"
  // and the owner sees a publish they didn't sit through. One row per publish (pub:<id>),
  // no push: it reports, it never asks. Best-effort; never fails a publish.
  if (live && site.client_id) {
    const n = opts?.changeCount;
    const what = opts?.why === 'address' ? 'Published again with the new address' : kind === 'restore' ? 'An earlier version is back online' : typeof n === 'number' && n > 0 ? `Published ${n} change${n === 1 ? '' : 's'}` : 'Published';
    // builder item 459: one "Published" line a site, the newest: the ones before it are old news
    // (a site's Overview listed five, each with "Take care of it")
    await svc(`presence_plan_notices?site_id=eq.${site.id}&kind=eq.site_published&status=eq.active&period=neq.${encodeURIComponent(`pub:${pubId}`)}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => null);
    await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'site_published', period: `pub:${pubId}`, headline: what,
      body: opts?.why === 'address' ? (waitsForDomain(site) ? 'The website is back at its built-in address, so search engines are asked to wait until a domain is connected. Nothing else changed.' : 'Every page now gives Google the new address. Nothing else changed.') : kind === 'restore' ? 'The website was restored to an earlier version and is live.' : 'The website is live with the latest changes. Open it to see them.', push: false }).catch(() => false);
  }
  // "Site live" is step 9 of the studio's delivery checklist, and a live deploy
  // of the customer's site IS that step — so it ticks itself rather than waiting
  // for someone to remember. Resolved through the ACTIVE service link
  // (customer_site_id → the agency's project), so it can never cross tenants,
  // and idempotent: the PATCH matches only a not-yet-done row, so the tenth
  // re-publish writes nothing. A site with no delivery bridge — every ordinary
  // self-serve customer — resolves to no link and this is one cheap read.
  // The FRESH tick (true = the step just transitioned) is also the send-once
  // gate for the client's "your website is live" email — see
  // emailCustomerSiteLive's contract: a re-publish returns false and never
  // re-sends. Both best-effort: neither may fail a publish.
  if (live) await tickChecklistForCustomerSite(site.id, 'site_live', 'publish', 'system').catch(() => false)
    .then((fresh) => fresh ? emailCustomerSiteLive(site.id) : false).catch(() => false);

  await writeChangeEvent({ siteId: site.id, entityType: kind, entityId: null, action: kind, summary, principal, provenance: 'human' });
  logStages(live ? 'live' : 'deploying');   // M5: terminal telemetry (deploying = handed to reconcile)

  return json({
    data: {
      status: live ? 'live' : 'publishing',
      message: live ? 'Your site is live. Every change you made is now published.' : 'Your site is being updated — this usually takes under a minute.',
      summary,
    },
  }, 200, cors);
}

export async function handlePublish(req: Request | null, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // lifecycle guard (M6 §4): archived/deleting sites never publish; a site the
  // studio paused publishes only via an operator (staff), not the client
  const refused = publishRefusal(site.status, principal.kind);
  if (refused) return json(refused, 409, cors);
  const locked = await lockStop(site.id, publishActorKind(principal));   // item 214: said before the draft is read
  if (locked) return json(locked.body, locked.status, cors);

  // ── M4: idempotency + cooldown apply to the CLIENT HTTP /publish path ONLY.
  //    Internal callers (admin force-publish, agency bulk) pass req=null and are
  //    NOT cooldown-gated — they are authoritative/operator actions (requirement
  //    #11: admin behavior unchanged). Concurrency is still guarded for them by
  //    the race-safe one-in-flight index in runPipeline. Precedence (below the
  //    lifecycle guards): replay(same key) → in-flight(409) → cooldown(429). ──
  let idemKey: string | null = null;
  if (req) {
    const parsed = parseIdempotencyKey(req.headers.get('Idempotency-Key'));
    if (!parsed.ok) return json({ error: 'bad_idempotency_key', message: 'That request couldn’t be processed — please try again.' }, 400, cors);
    idemKey = parsed.key;

    // (a) idempotent replay — same key on this site returns the existing result,
    //     creating NO new snapshot/deploy and bypassing the cooldown. Site-scoped.
    if (idemKey) {
      const ex = await svc(`presence_publishes?site_id=eq.${site.id}&idempotency_key=eq.${encodeURIComponent(idemKey)}&select=status,change_summary&limit=1`);
      const row = ex.json?.[0];
      if (row) return json({ data: replayData(row) }, 200, cors);
    }

    // (b) in-flight fast-path — if a publish is already queued/deploying, "in
    //     progress" (409) is more accurate than "cooldown" and takes precedence,
    //     so the one-in-flight semantics are unchanged. The race-safe partial
    //     unique index in runPipeline remains the ultimate concurrency gate.
    const inflight = await svc(`presence_publishes?site_id=eq.${site.id}&status=in.(queued,deploying)&select=id&limit=1`);
    if (Array.isArray(inflight.json) && inflight.json.length) {
      return json({ error: 'publish_in_progress', message: 'A publish is already in progress — give it a moment to finish.' }, 409, cors);
    }

    // (c) 60-second per-site cooldown — authoritative persisted timestamp
    //     (multi-instance safe). Applies to NEW publishes only (a same-key replay
    //     already returned above). Never weakens the one-in-flight protection.
    const remaining = cooldownRemainingMs(site.last_published_at, Date.now());
    if (remaining > 0) {
      const secs = Math.ceil(remaining / 1000);
      return json(
        { error: 'cooldown', message: `Just a moment — you can publish again in about ${secs} second${secs === 1 ? '' : 's'}.`, retry_after: secs },
        429,
        { ...cors, 'Retry-After': String(secs) },
      );
    }
  }

  const t = getTemplate(site.template_slug, site.template_version);
  if (!t) return json({ error: 'template_missing', message: CALM }, 500, cors);

  const now = new Date().toISOString();
  // Item 218: a file in the Trash that the draft names (a restore or an undo brought it back)
  // comes out of the Trash first, so the page doesn't go up without it
  await putBackWhatTheDraftUses(site.id, principal);
  const { snapshot, mediaManifest, draftSettings } = await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now });

  // M9 optimistic lock: if the caller reviewed a specific draft (If-Match), make
  // sure THAT is what publishes — refuse if the draft moved on since the review.
  // Reuses the snapshot just serialized (no extra work); opt-in, internal callers
  // (req === null) skip it.
  if (req) {
    const ifMatch = readIfMatch(req);
    if (ifMatch !== null && ifMatch !== '' && ifMatch !== '*') {
      const current = await computeDraftHash(snapshot);
      if (preconditionOutcome(ifMatch, current) === 'stale') {
        return json({ ...staleConflictBody(current), message: 'Your draft changed since you reviewed it — refresh the change list, take another look, then publish.' }, 409, { ...cors, ETag: `"${current}"` });
      }
    }
  }

  const v = validateSnapshot(snapshot, t.manifest);
  // items 145 and 196: the two stops beyond the template's checks, shared with the content map and
  // Health (lib/publish_stops.ts, builder item 680)
  await addPublishStops(site.id, snapshot.content, mediaManifest, v, siteHosts(site), site.template_slug);
  if (!v.ok) return json({ error: 'validation_failed', message: 'A few things need fixing before your site can publish.', fields: v.blockers, warnings: v.warnings }, 422, cors);

  const summary = await changeSummary(site.id);
  // the client-facing echo of an operator publish quotes the SAME count the
  // ritual's button showed ("Publish these 2 changes" → "published 2 changes"):
  // the diff engine's sentences against the last live snapshot. Read only when
  // the publish is the studio's; the owner's own publish skips the two reads.
  let changeCount: number | undefined;
  if (publishActorKind(principal) === 'operator') {
    try {
      const lastLive = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
      const liveId = lastLive.json?.[0]?.snapshot_id;
      const liveQ = liveId ? await svc(`presence_snapshots?id=eq.${liveId}&select=content&limit=1`) : null;
      const liveContent = liveQ?.json?.[0]?.content ? normalizeSnapshotContent(liveQ.json[0].content) : null;
      changeCount = describeChanges(snapshot.content, liveContent).count;
    } catch { changeCount = undefined; }
  }
  return runPipeline(site, principal, 'publish', { snapshot, mediaManifest, draftSettings }, summary, cors, idemKey ?? undefined, { changeCount });
}

/** Review Dec 13 (L14 #6): a day Versions names is the site's own, not London's. Pure. */
export function siteDay(iso: string, tz: string | null | undefined, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  try { return new Date(iso).toLocaleDateString('en-US', { ...o, timeZone: tz || SITE_DEFAULT_TZ }); }
  catch { return new Date(iso).toLocaleDateString('en-US', { ...o, timeZone: SITE_DEFAULT_TZ }); }
}
/** Review Dec 13 (L14 #6): the site's own time zone ('' when it has none or the read fails: a day's name
 *  then uses the default zone). Read fresh: Versions and a restore are rare, and a zone just changed counts. */
export async function siteZone(siteId: string): Promise<string> {
  const r = await svc(`presence_locations?site_id=eq.${siteId}&select=timezone&limit=1`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) ? String(r.json[0]?.timezone || '') : '';
}
/** Item 214: Versions keeps a version published again as what it is, by its name when it has one,
 *  else by its day, the site's own (review Dec 13, L14 #6). Pure. */
export function publishedAgainSummary(row: { version_label?: string | null; created_at: string }, tz: string | null | undefined): string {
  return `Published again: ${row.version_label ? `“${row.version_label}”` : `the version from ${siteDay(row.created_at, tz)}`}`;
}
/** Review Dec 13 (L14 #6): the instant a picked day ends in the site's zone, for "as it looked on"
 *  that day; anything but a real YYYY-MM-DD is passed on as it came. Pure. */
export function dayEndForTimewarp(raw: string, tz: string | null | undefined): string {
  const day = String(raw || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day + 'T00:00:00Z'))) return normalizeTimewarpDate(day);
  return new Date(Date.parse(dayEndIn(day, tz || SITE_DEFAULT_TZ)) - 1).toISOString();
}

export async function handleRestore(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const refused = publishRefusal(site.status, principal.kind);   // item 196: it goes live, so Publish's rules
  if (refused) return json(refused, 409, cors);
  let body: any = null; try { body = await req.json(); } catch { /* */ }
  const publishId = String(body?.publish_id || '');
  if (!publishId) return json({ error: 'bad_request', message: 'Which version should we restore?' }, 400, cors);
  // builder item 733 (review Dec 13, L14 #15h): an id from the page is checked before it goes in a filter
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(publishId)) return json({ error: 'not_found', message: 'We couldn’t find that version.' }, 404, cors);

  const rec = await svc(`presence_publishes?id=eq.${publishId}&site_id=eq.${site.id}&select=snapshot_id,status,change_summary,version_label,created_at`);
  if (!rec.ok) return json({ error: 'read_failed', message: 'We couldn’t read that version just now. Try again.' }, 502, cors);
  const row = rec.json?.[0];
  if (!row) return json({ error: 'not_found', message: 'We couldn’t find that version.' }, 404, cors);
  // builder item 733 (L14 #15h): only a version that went live can be published again, as Versions shows it
  // (restorable): a publish that failed, or one still on its way, never was the site
  if (row.status !== 'live') return json({ error: 'not_restorable', message: 'That version never went live, so it can’t be published again.' }, 409, cors);
  if (!row.snapshot_id) return json({ error: 'not_restorable', message: 'That version is no longer restorable (older versions are kept for a limited time).' }, 410, cors);
  // Item 214: Publish again on the version that is live already would deploy the same site twice
  const live = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
  if (live.json?.[0]?.snapshot_id === row.snapshot_id) return json({ error: 'already_live', message: 'That version is the one live now.' }, 409, cors);

  const snap = await svc(`presence_snapshots?id=eq.${row.snapshot_id}&site_id=eq.${site.id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization`);
  const s = snap.json?.[0];
  if (!s) return json({ error: 'not_restorable', message: 'That version is no longer restorable.' }, 410, cors);

  const snapshot: Snapshot = { content: s.content, content_contract_version: s.content_contract_version, template_slug: s.template_slug, template_version: s.template_version, created_at: s.created_at, dev_customization: s.dev_customization ?? null };
  // item 214: Versions keeps it as what it is, by its name when it has one
  const summary = publishedAgainSummary(row, await siteZone(site.id));   // review Dec 13 (L14 #6)
  return runPipeline(site, principal, 'restore', { snapshot, snapshotId: row.snapshot_id, mediaManifest: s.media_manifest || [] }, summary, cors);
}

/** Builder item 523 (Nov 29 2026 whole-product check, going-live gap 3): the site's main address
 *  changed (a domain connected, changed, made the main name, or removed). Every page names its
 *  address for Google (the "real address" link, the sitemap, the robots file, the share links,
 *  the business details, the feed), and connecting a domain used to publish nothing, so the pages
 *  kept naming the built-in address until someone edited something and published. Now the
 *  version that is live goes up again, as it is, with the new address. Only that version: the
 *  draft's unpublished changes stay in the draft. A site never published, offline, or not ours to
 *  publish is left: its next publish (or Back online) draws the new address anyway. When it can't
 *  go now (publishing locked, another publish on its way, a failure), Publish shows the address
 *  change as waiting (routes/room.ts addressWaiting). */
export async function republishForAddress(siteId: string, principal: Principal): Promise<{ status: 'live' | 'publishing' | 'skipped' | 'refused'; why?: string }> {
  const sQ = await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`).catch(() => null);
  const s = (sQ && sQ.ok && Array.isArray(sQ.json) ? sQ.json[0] : null) as SiteRow | null;
  if (!s) return { status: 'skipped', why: 'no_site' };
  if (!s.last_published_at || !s.netlify_site_id || s.edition === 'monitor') return { status: 'skipped', why: 'never_published' };
  if (PUBLISH_BLOCKED_STATES.includes(s.status)) return { status: 'skipped', why: 'not_publishable' };
  const off = await svc(`presence_sites?id=eq.${siteId}&select=offline_at&limit=1`).catch(() => null);
  if (off && off.ok && Array.isArray(off.json) && off.json[0]?.offline_at) return { status: 'skipped', why: 'offline' };
  const live = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`).catch(() => null);
  const snapId = live && live.ok && Array.isArray(live.json) ? live.json[0]?.snapshot_id : null;
  if (!snapId) return { status: 'skipped', why: 'no_live_version' };
  const snapQ = await svc(`presence_snapshots?id=eq.${snapId}&site_id=eq.${siteId}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization`).catch(() => null);
  const row = snapQ && snapQ.ok && Array.isArray(snapQ.json) ? snapQ.json[0] : null;
  if (!row) return { status: 'skipped', why: 'no_live_version' };
  const snapshot: Snapshot = { content: row.content, content_contract_version: row.content_contract_version, template_slug: row.template_slug, template_version: row.template_version, created_at: row.created_at, dev_customization: row.dev_customization ?? null };
  const host = siteOrigin(s).replace(/^https:\/\//, '');
  const r = await runPipeline(s, principal, 'restore', { snapshot, snapshotId: String(snapId), mediaManifest: row.media_manifest || [] }, `Published again with the new address, ${host}`, {}, undefined, { why: 'address' });
  const body = await r.json().catch(() => null) as { data?: { status?: string }; error?: string } | null;
  if (!r.ok) return { status: 'refused', why: body?.error || String(r.status) };
  return { status: body?.data?.status === 'live' ? 'live' : 'publishing' };
}

/** GET /publishes — plain-language history; lazily reconciles pending deploys. */
/** The site's kept-version history, with the customer-facing summary fallback +
 *  restorable flag. Shared by GET /publishes and the CMS-UX-8 Snapshot History
 *  so the version wording lives in exactly one place. */
export async function publishHistoryRows(site: SiteRow, page: { before?: string | null; limit?: number } = {}) {
  // M5: reconcile anything left in-flight — the SAME reconcileOnePublish the cron
  // uses (one implementation, never re-deploys). Was inlined here; now shared.
  // Builder item 321: an older page (Show older) holds only settled publishes.
  if (!page.before) await reconcileSitePublishes(site.id);

  const older = page.before ? `&created_at=lt.${encodeURIComponent(page.before)}` : '';
  const r = await svc(`presence_publishes?site_id=eq.${site.id}${older}&select=id,kind,status,change_summary,version_label,created_at,completed_at,snapshot_id,actor_kind&order=created_at.desc&limit=${page.limit || HISTORY_PAGE}`);
  const rows = Array.isArray(r.json) ? r.json : [];
  return rows.map((p: any) => ({
    id: p.id, kind: p.kind,
    status: p.status === 'live' ? 'live' : p.status === 'failed' ? 'failed' : 'publishing',
    summary: p.change_summary || (p.kind === 'restore' ? 'Restored an earlier version' : 'Published your site'),
    label: p.version_label || '',
    at: p.created_at, completed_at: p.completed_at,
    restorable: !!p.snapshot_id && p.status === 'live',
    snapshot_id: p.snapshot_id || null,
    by_kind: p.actor_kind || null,
  }));
}

// ── Builder list item 321: the Versions list, 30 moments at a time ──────────
// Both kept lists (publishes, saved checkpoints) used to stop at the newest 30. Each now takes
// ?before=<the time of the oldest one the page holds> and says whether older ones are kept
// (`more`), so Show older brings the next 30. The page merges the two lists itself.
export const HISTORY_PAGE = 30;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$/;
/** The Show older cursor as the page sent it, or null: a timestamp exactly as the list gave it
 *  (microseconds kept, so a moment a hair older than the cursor isn't skipped). Pure. */
export function olderThan(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  return STAMP.test(s) && Number.isFinite(Date.parse(s)) ? s : null;
}
const beforeOf = (req?: Request | null) => { if (!req) return null; try { return olderThan(new URL(req.url).searchParams.get('before')); } catch { return null; } };

export async function handlePublishHistory(site: SiteRow, cors: Record<string, string>, req?: Request | null) {
  const before = beforeOf(req);
  const [rows, stored] = await Promise.all([publishHistoryRows(site, { before, limit: HISTORY_PAGE + 1 }), readReservedJson(site.id, RESERVED_NAMES.versionStars)]);
  // keep the existing /publishes shape exactly (no snapshot_id in the response); item 158 adds
  // the starred versions beside it (publishes and checkpoints), a failed read none; item 321
  // says whether older ones are kept
  return json({ data: rows.slice(0, HISTORY_PAGE).map(({ snapshot_id: _s, ...pub }) => pub), stars: normalizeStars(stored), more: rows.length > HISTORY_PAGE }, 200, cors);
}

// ── Builder list item 158: star the versions that matter (Wix's Site History stars) ──
// PUT /publishes/stars { id, starred } — any kept version, a publish or a saved checkpoint.
// Kept once per site as reserved JSON (no migration), newest star first, at most 200.
export const VERSION_STARS_MAX = 200;
const STAR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The stored stars, cleaned: real ids, each once, at most 200. Pure. */
export function normalizeStars(raw: unknown): string[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { ids?: unknown }).ids) ? (raw as { ids: unknown[] }).ids : [];
  return [...new Set(list.map((x) => String(x).toLowerCase()).filter((x) => STAR_ID.test(x)))].slice(0, VERSION_STARS_MAX);
}
/** Star or unstar one version; a new star goes first, and the oldest fall off past 200. Pure. */
export function toggleStar(current: unknown, id: string, starred: boolean): { ids: string[] } {
  const rest = normalizeStars(current).filter((x) => x !== id);
  return { ids: starred ? [id, ...rest].slice(0, VERSION_STARS_MAX) : rest };
}
export async function handleVersionStar(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: any = null; try { body = await req.json(); } catch { /* */ }
  const id = String(body?.id || '').toLowerCase();
  if (!STAR_ID.test(id) || typeof body?.starred !== 'boolean') return json({ error: 'bad_request', message: 'Say which version, and whether to star it.' }, 400, cors);
  // only a version this site keeps: one of its publishes, or one of its saved checkpoints
  const [pub, cp] = await Promise.all([
    svc(`presence_publishes?id=eq.${id}&site_id=eq.${site.id}&select=id&limit=1`),
    svc(`presence_launches?id=eq.${id}&site_id=eq.${site.id}&status=eq.checkpoint&select=id&limit=1`),
  ]);
  const known = (pub.ok && Array.isArray(pub.json) && pub.json.length) || (cp.ok && Array.isArray(cp.json) && cp.json.length);
  if (!known) return json({ error: 'not_found', message: 'That version isn’t in your list.' }, 404, cors);
  const saved = await updateReservedJson(site.id, RESERVED_NAMES.versionStars, (cur) => toggleStar(cur, id, body.starred), principal.email || principal.userId || 'member');
  if (!saved) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  return json({ data: { id, starred: body.starred, stars: saved.ids } }, 200, cors);
}

// ── Phase AA (FD-7): name a kept version ─────────────────────────────────────
// POST /publishes/:id/label { label } — set or clear (empty) the human name on
// any of the site's kept versions. Site-scoped; provenance-logged; 60-char cap.
export async function handleVersionLabel(req: Request, site: SiteRow, principal: Principal, publishId: string, cors: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/.test(publishId)) return json({ error: 'bad_request', message: 'Invalid version reference.' }, 400, cors);
  let body: any = null; try { body = await req.json(); } catch { /* */ }
  let label = '';
  for (const ch of String(body?.label ?? '')) { const c = ch.codePointAt(0)!; if (c >= 32) label += ch; }
  label = label.trim().slice(0, 60);
  const r = await svc(`presence_publishes?id=eq.${publishId}&site_id=eq.${site.id}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ version_label: label }),
  });
  if (!r.ok || !Array.isArray(r.json) || !r.json.length) return json({ error: 'not_found', message: 'That version isn’t in your journal.' }, 404, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'publish', entityId: publishId, action: 'update', summary: label ? `Named a kept version “${label}”` : 'Removed a version’s name', principal, provenance: 'human', fields: ['version_label'] });
  return json({ data: { id: publishId, label } }, 200, cors);
}

// ── Version tools (Compare · Timewarp · Checkpoint) ──────────────────────────
// All three are WIRING over engines that already exist:
//   • Compare  → the change-sentence engine (lib/diff.ts describeChanges), which
//     until now only ever saw draft-vs-live; here it is fed ANY two snapshots.
//   • Timewarp → the preview renderer (routes/preview.ts, publish_id door): we
//     resolve which retained version was live on a date, then hand its publish_id
//     to the SAME read-only preview the "Look" button uses.
//   • Checkpoint → captureDraftSnapshot (lib/staging.ts) + the presence_launches
//     named-snapshot substrate (status='checkpoint'); restore reuses the shared
//     draft-writer, preview reuses the existing /preview?launch_id= door. No new
//     store, no migration — GC already retains presence_launches.snapshot_id.

/** Resolve one side of a comparison to its snapshot CONTENT. Accepts a kept
 *  version's publish id, or the tokens 'live' / 'draft'. Site-scoped throughout. */
async function loadVersionContent(site: SiteRow, ref: string):
  Promise<{ content: SnapshotContent; label: string; at: string | null } | { error: string; message: string; status: number }> {
  if (ref === 'draft') {
    const t = getTemplate(site.template_slug, site.template_version);
    if (!t) return { error: 'template_missing', message: 'This site’s template isn’t available.', status: 500 };
    const { snapshot } = await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() });
    return { content: snapshot.content as SnapshotContent, label: 'Your working draft', at: null };
  }
  // review Dec 13 (01 #2): a publish set for later compares as it will go out, not as today's draft
  if (ref.startsWith('scheduled:')) {
    const id = ref.slice('scheduled:'.length);
    if (!UUID_RE.test(id)) return { error: 'bad_request', message: 'Pick two versions to compare.', status: 400 };
    const { heldPublish } = await import('../lib/held_publish.ts');   // loaded when first asked, not at every wake
    const held = await heldPublish(site.id, id);
    if (!held.ok) return { error: held.error, message: held.message, status: held.status };
    if (!snapshotContentUsable(held.snapshot.content)) return { error: 'not_comparable', message: 'That version predates the current site format, so it can’t be compared.', status: 410 };
    return { content: held.snapshot.content as SnapshotContent, label: '', at: held.scheduled_for };
  }
  let snapId: string | null = null, at: string | null = null, label = '';
  if (ref === 'live') {
    const p = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id,created_at,completed_at,version_label&order=created_at.desc&limit=1`);
    const row = p.json?.[0];
    if (!row?.snapshot_id) return { error: 'not_found', message: 'Nothing is live yet — publish first, then you can compare.', status: 404 };
    snapId = row.snapshot_id; at = row.completed_at || row.created_at; label = row.version_label || '';
  } else if (UUID_RE.test(ref)) {
    const p = await svc(`presence_publishes?id=eq.${ref}&site_id=eq.${site.id}&select=snapshot_id,created_at,completed_at,version_label&limit=1`);
    const row = p.json?.[0];
    if (row) {
      if (!row.snapshot_id) return { error: 'not_comparable', message: 'That version is no longer kept, so it can’t be compared.', status: 410 };
      snapId = row.snapshot_id; at = row.completed_at || row.created_at; label = row.version_label || '';
    } else {
      // builder item 321: every moment in Versions has Compare, so a saved checkpoint or a staged
      // launch (both kept as named snapshots of this site) compares too
      const l = await svc(`presence_launches?id=eq.${ref}&site_id=eq.${site.id}&select=snapshot_id,created_at,name&limit=1`);
      const named = l.json?.[0];
      if (!named) return { error: 'not_found', message: 'We couldn’t find that version.', status: 404 };
      if (!named.snapshot_id) return { error: 'not_comparable', message: 'That version is no longer kept, so it can’t be compared.', status: 410 };
      snapId = named.snapshot_id; at = named.created_at; label = named.name || '';
    }
  } else {
    return { error: 'bad_request', message: 'Pick two versions to compare.', status: 400 };
  }
  const s = await svc(`presence_snapshots?id=eq.${snapId}&site_id=eq.${site.id}&select=content&limit=1`);
  const content = s.json?.[0]?.content;
  if (!content || !snapshotContentUsable(content)) return { error: 'not_comparable', message: 'That version predates the current site format, so it can’t be compared.', status: 410 };
  return { content: content as SnapshotContent, label, at };
}

/** GET /publishes/compare?a=<id|live|draft>&b=<id|live|draft> — plain-language
 *  differences going FROM version a TO version b, in the ONE change-sentence
 *  vocabulary the publish sheet uses. */
export async function handleCompareVersions(req: Request, site: SiteRow, cors: Record<string, string>) {
  const url = new URL(req.url);
  const a = (url.searchParams.get('a') || '').trim();
  const b = (url.searchParams.get('b') || '').trim();
  if (!a || !b) return json({ error: 'bad_request', message: 'Pick two versions to compare.' }, 400, cors);
  const A = await loadVersionContent(site, a);
  if ('error' in A) return json({ error: A.error, message: A.message }, A.status, cors);
  const B = await loadVersionContent(site, b);
  if ('error' in B) return json({ error: B.error, message: B.message }, B.status, cors);
  const cs = describeVersionDiff(A.content, B.content);
  // Raw home block lists ride along so the compare UI (snapshot-history.html)
  // can render its structured section-level diff strip (G9) — matched by
  // stable id there; sentences above stay the plain-words summary.
  const blocksOf = (c: unknown) => (((c as any)?.blocks as unknown[]) || []);
  return json({
    data: {
      from: { ref: a, label: A.label, at: A.at, blocks: blocksOf(A.content) },
      to: { ref: b, label: B.label, at: B.at, blocks: blocksOf(B.content) },
      count: cs.count, identical: cs.count === 0, changes: cs.changes,
    },
  }, 200, cors);
}

/** GET /publishes/timewarp?date=<YYYY-MM-DD | ISO> — resolve the retained version
 *  that was live on that date. The client then opens it in the read-only preview
 *  (publish_id door). Honest when the date predates retention. */
export async function handleTimewarp(req: Request, site: SiteRow, cors: Record<string, string>) {
  const url = new URL(req.url);
  const date = url.searchParams.get('date') || '';
  const r = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&snapshot_id=not.is.null&select=id,created_at,completed_at,version_label&order=created_at.desc&limit=60`);
  const rows: any[] = Array.isArray(r.json) ? r.json : [];
  const versions: TimewarpVersion[] = rows.map((p) => ({ publish_id: p.id, effective_at: p.completed_at || p.created_at, label: p.version_label || '' }));
  // review Dec 13 (L14 #6): the picked day ends at midnight where the business is, and is named in its zone
  const zone = await siteZone(site.id);
  const res = resolveTimewarpTarget(versions, dayEndForTimewarp(date, zone));
  const friendly = (iso?: string) => iso ? siteDay(iso, zone, { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  if (!res.ok) {
    const msg = res.reason === 'bad_date' ? 'Pick a date to travel back to.'
      : res.reason === 'no_versions' ? 'Your website has no saved versions yet — publish first, then you can look back in time.'
      : `We don’t keep a version from that far back. The earliest one we still have is from ${friendly(res.earliest_at)}.`;
    return json({ error: res.reason, message: msg, ...(res.earliest_at ? { earliest_at: res.earliest_at } : {}) }, res.reason === 'bad_date' ? 400 : 404, cors);
  }
  return json({
    data: {
      publish_id: res.publish_id, effective_at: res.effective_at, label: res.label, is_current: res.is_current,
      message: res.is_current ? 'That’s how your website looks right now.' : `Here’s your website as it looked on ${friendly(res.effective_at)}.`,
    },
  }, 200, cors);
}

const CHECKPOINT_STATUS = 'checkpoint';   // an off-workflow status on the shared named-snapshot table; never enters the launch state machine

// Builder list item 321: a checkpoint the editor saves by itself (before it deletes or removes a
// page) is "saved automatically" in Versions, apart from the ones a person names. The editor says
// so when it saves one, and the ids are kept per site as reserved JSON (no migration), newest
// first, at most 200, like the stars. Only that note counts, never the name: a person may name a
// checkpoint "Before deleting …" too. Ones saved before the note began are listed as saved by you.
/** Whether a kept checkpoint was saved by the editor rather than named by a person. Pure. */
export function savedAutomatically(cp: { id: string }, autoIds: unknown): boolean {
  return normalizeStars(autoIds).includes(String(cp.id).toLowerCase());
}
/** The kept list with one more id at its head. Pure. */
export function withAutoCheckpoint(current: unknown, id: string): { ids: string[] } {
  return toggleStar(current, id, true);
}
/** Review Dec 13 (01 #4): a restore's safety copy had no door. It is kept as a checkpoint saved
 *  automatically, so it sits in Versions and the cleanup keeps it. The checkpoint's id, or '' (the restore
 *  still stands, and the answer still names the copy for Put my draft back). */
export async function keepSafetyCopy(site: SiteRow, principal: Principal, snapshotId: string | undefined, name: string): Promise<string> {
  if (!snapshotId || !UUID_RE.test(snapshotId)) return '';
  try {
    const ins = await svc('presence_launches', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ site_id: site.id, name: cleanCheckpointName(name), status: CHECKPOINT_STATUS, snapshot_id: snapshotId, created_by: principal.userId }),
    });
    const id = ins.ok && Array.isArray(ins.json) ? String(ins.json[0]?.id || '') : '';
    if (!id) return '';
    await updateReservedJson(site.id, RESERVED_NAMES.autoCheckpoints, (cur) => withAutoCheckpoint(cur, id), principal.email || principal.userId || 'member').catch(() => null);
    return id;
  } catch { return ''; }
}
/** The words and ids a restore's answer carries about the draft it set aside (01 #4). */
export function setAsideAnswer(snapshotId: string | undefined, checkpointId: string): { set_aside: string; safety_snapshot_id?: string; safety_checkpoint_id?: string; put_back?: string } {
  if (!snapshotId) return { set_aside: '' };
  return {
    set_aside: checkpointId ? 'Your draft from before is kept as a safety copy in Versions, under Saved automatically.' : 'Your previous draft was set aside as a safety copy. Nothing was lost.',
    safety_snapshot_id: snapshotId, ...(checkpointId ? { safety_checkpoint_id: checkpointId } : {}), put_back: 'Put my draft back',
  };
}

/** GET /publishes/checkpoints — the site's saved draft checkpoints, 30 at a time (item 321). */
export async function handleCheckpointList(site: SiteRow, cors: Record<string, string>, req?: Request | null) {
  const before = beforeOf(req);
  const older = before ? `&created_at=lt.${encodeURIComponent(before)}` : '';
  const [r, autos] = await Promise.all([
    svc(`presence_launches?site_id=eq.${site.id}&status=eq.${CHECKPOINT_STATUS}&snapshot_id=not.is.null${older}&select=id,name,created_at&order=created_at.desc&limit=${HISTORY_PAGE + 1}`),
    readReservedJson(site.id, RESERVED_NAMES.autoCheckpoints),
  ]);
  const rows: any[] = Array.isArray(r.json) ? r.json : [];
  return json({ data: rows.slice(0, HISTORY_PAGE).map((l) => ({ id: l.id, name: l.name, at: l.created_at, auto: savedAutomatically(l, autos) })), more: rows.length > HISTORY_PAGE }, 200, cors);
}

/** POST /publishes/checkpoints { name } — snapshot the current draft as a named
 *  safety point. Reuses captureDraftSnapshot (the one draft-capture path). */
export async function handleCheckpointSave(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: 'This site can’t save a checkpoint right now.' }, 409, cors);
  let body: any = null; try { body = await req.json(); } catch { /* */ }
  const name = cleanCheckpointName(body?.name);
  const cap = await captureDraftSnapshot(site, principal);
  if ('error' in cap) return json({ error: cap.error, message: cap.message }, cap.status, cors);
  const ins = await svc('presence_launches', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, name, status: CHECKPOINT_STATUS, snapshot_id: cap.snapshotId, created_by: principal.userId }),
  });
  if (!ins.ok || !ins.json?.[0]?.id) return json({ error: 'checkpoint_failed', message: 'We couldn’t save that checkpoint — please try again.' }, 502, cors);
  // item 321: the editor's own safety copy is listed as saved automatically. Not being able to
  // note it is no reason to lose the checkpoint: it is then listed as saved by you.
  const auto = body?.auto === true;
  if (auto) await updateReservedJson(site.id, RESERVED_NAMES.autoCheckpoints, (cur) => withAutoCheckpoint(cur, String(ins.json[0].id)), principal.email || principal.userId || 'member');
  await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: ins.json[0].id, action: 'create', summary: `Saved a checkpoint “${name}”`, principal, provenance: 'human' });
  return json({ data: { id: ins.json[0].id, name, at: ins.json[0].created_at, auto, blockers: cap.blockers, warnings: cap.warnings, message: 'Checkpoint saved — you can look at it or return to it anytime.' } }, 201, cors);
}

/** POST /publishes/checkpoints/:id/restore — bring a checkpoint back into the
 *  draft (a safety point). Reuses the shared draft-writer; the live site is
 *  untouched until the owner publishes. */
export async function handleCheckpointRestore(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad_request', message: 'Which checkpoint should we bring back?' }, 400, cors);
  const l = await svc(`presence_launches?id=eq.${id}&site_id=eq.${site.id}&status=eq.${CHECKPOINT_STATUS}&select=name,snapshot_id&limit=1`);
  const row = l.json?.[0];
  if (!row) return json({ error: 'not_found', message: 'That checkpoint isn’t here.' }, 404, cors);
  if (!row.snapshot_id) return json({ error: 'not_restorable', message: 'That checkpoint is no longer available.' }, 410, cors);
  const { applySnapshotToDraft, snapshotForRestore, leftOffSentence, detailsSentence, restoreFailedBody } = await import('../lib/draft_writer.ts');   // loaded when a restore runs, not at every wake
  const snap = await snapshotForRestore(site.id, row.snapshot_id);
  if (!snap) return json({ error: 'not_restorable', message: 'That checkpoint is no longer available.' }, 410, cors);
  const res = await applySnapshotToDraft(site, snap, principal, `Returned to checkpoint “${row.name}”`, await draftAsFound(req), { settings: true });
  if (res.error === 'section_locked') return json({ error: 'section_locked', message: lockedRestoreMessage(res.locked || [], 'that checkpoint'), sections: res.locked }, 403, cors);
  if (!res.ok) return json(restoreFailedBody(res), 502, cors);   // builder item 254: honest about a part-way stop
  const kept = await keepSafetyCopy(site, principal, res.safety_snapshot_id, `Your draft before returning to “${row.name}”`);   // review Dec 13 (01 #4)
  return json({ data: { ok: true, message: `Checkpoint “${row.name}” is now in your draft.${detailsSentence(res.applied?.details, res.applied?.zone)}${leftOffSentence(res.applied?.dropped_media ?? 0, 'that checkpoint')}`, ...setAsideAnswer(res.safety_snapshot_id, kept), applied: res.applied } }, 200, cors);
}

// ── G10 · Unpublish / take offline — the reversible veil ─────────────────────
// "Offline" NEVER deletes the deploy or any kept version: it deploys a minimal,
// on-brand, noindex holding page over the live site through the SAME Netlify
// deploy machinery every publish uses. Reversible by POST /site/online (restores
// the last live version through the ONE pipeline) or by any ordinary publish
// (runPipeline clears offline_at once the live version is up: a deploy going live,
// or found up already; lib/deploy_reconcile.ts does for a deploy that finished
// after its request, and a staff rollback to a live version does). Provenance-logged.

/** Core take-offline, shared by the route and the scheduler (kind='offline'
 *  rows on presence_scheduled_publishes — G5's "unpublish at" leg). */
export async function takeSiteOffline(site: SiteRow, principal: Principal): Promise<{ ok: true; pending?: boolean } | { ok: false; error: string; message: string; status: number }> {
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return { ok: false, error: 'lifecycle_blocked', message: 'This site is archived and can’t be changed. Contact your studio to reactivate it.', status: 409 };
  if (site.status === 'paused' && principal.kind !== 'staff' && principal.kind !== 'system') return { ok: false, error: 'site_paused', message: 'Your site is currently paused. Contact your studio first.', status: 409 };
  const locked = await lockStop(site.id, publishActorKind(principal));   // item 214: the live site stays as it is
  if (locked) return { ok: false, error: String(locked.body.error), message: String(locked.body.message), status: locked.status };
  if (!site.netlify_site_id || !netlifyConfigured()) return { ok: false, error: 'config', message: 'Hosting isn’t connected for this site yet.', status: 409 };

  // offline only makes sense for a site that has actually gone live
  const lastLive = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=id&order=created_at.desc&limit=1`);
  if (!lastLive.ok) return { ok: false, error: 'read_failed', message: 'We couldn’t check whether the site is live just now. Try again in a moment.', status: 502 };   // sales item 473: not "nothing to take offline"
  if (!lastLive.json?.[0]) return { ok: false, error: 'not_live', message: 'Your site isn’t live yet — there’s nothing to take offline.', status: 409 };
  // never interleave with a publish in flight (the deploy would race it)
  const inflight = await svc(`presence_publishes?site_id=eq.${site.id}&status=in.(queued,deploying)&select=id&limit=1`);
  if (Array.isArray(inflight.json) && inflight.json.length) return { ok: false, error: 'publish_in_progress', message: 'A publish is in progress — let it finish, then take the site offline.', status: 409 };
  // capability + idempotence, checked BEFORE any deploy: if the offline marker
  // column can't be read (migration 0111 not applied yet), refuse up front —
  // never deploy a veil that can't be recorded. Already-offline is a calm no-op.
  const cur = await svc(`presence_sites?id=eq.${site.id}&select=offline_at&limit=1`).catch(() => ({ ok: false, json: null } as any));
  if (!cur.ok) return { ok: false, error: 'unavailable', message: 'Taking the site offline isn’t available on this environment yet.', status: 503 };
  if (cur.json?.[0]?.offline_at) return { ok: false, error: 'already_offline', message: 'Your site is already offline. Publish to bring it back whenever you’re ready.', status: 409 };

  // on-brand holding page: business name + contact (already public on the live
  // site) + the Brand Kit accent (loadEmailBrand = the one brand resolver)
  const [ident, brand] = await Promise.all([
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name,email,phone&limit=1`),
    loadEmailBrand(site.id),
  ]);
  const id0 = ident.json?.[0] || {};
  const html = renderOfflinePage({ businessName: id0.business_name, accent: brand.accent, email: id0.email, phone: id0.phone });
  const dep = await deployFileMap(site.netlify_site_id, offlineFileMap(html, { strongHsts: isStudioOwnDomain(site.custom_domain) }), { title: OFFLINE_PAGE_TITLE });
  if (!dep.ok) return { ok: false, error: 'deploy_failed', message: 'That didn’t go through — your live site is unchanged.', status: 502 };
  // The host hadn't finished the page when the wait ran out: it is on its way, so the site is
  // marked now, publishes wait for it (holdingPageOnItsWay), and if the host gives up on it,
  // the next Bring back online finds the live version still up and lifts the mark.
  const pending = dep.state !== 'ready';

  const mark = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ offline_at: new Date().toISOString() }) });
  if (!mark.ok) {
    // the column exists (pre-checked above), so this is a transient write hiccup
    // AFTER the veil deployed — say so honestly instead of pretending nothing happened.
    console.log(JSON.stringify({ evt: 'offline_mark_failed', site_id: site.id }));
    return { ok: false, error: 'write_failed', message: 'The offline page may be up, but we couldn’t record it. Publish to bring your site back, or try again.', status: 502 };
  }
  await writeChangeEvent({ siteId: site.id, entityType: 'site', entityId: null, action: 'update', summary: `Took the website offline${principal.kind === 'system' ? ' on schedule' : ''} — visitors see a simple “temporarily offline” page. Every version is kept.`, principal, provenance: 'human', fields: ['offline_at'] });
  console.log(JSON.stringify({ evt: 'site_offline', site_id: site.id, deploy_id: dep.deployId || null, state: dep.state || null }));
  return pending ? { ok: true, pending: true } : { ok: true };
}

/** POST /site/offline — take the site offline (holding page over live). */
export async function handleTakeOffline(site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const r = await takeSiteOffline(site, principal);
  if (!r.ok) return json({ error: r.error, message: r.message }, r.status, cors);
  if (r.pending) return json({ data: { ok: true, offline: true, pending: true, message: 'Your site is going offline. The host is still putting up the simple “temporarily offline” page, which can take a minute. Nothing was deleted, and publishing brings everything back.' } }, 200, cors);
  return json({ data: { ok: true, offline: true, message: 'Your site is offline. Visitors see a simple “temporarily offline” page — nothing was deleted, and publishing brings everything back.' } }, 200, cors);
}

/** POST /site/online — bring the site back by restoring the last live version
 *  through the ONE pipeline (same path as /restore; no second deploy path). */
export async function handleBackOnline(site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const refused = publishRefusal(site.status, principal.kind);   // item 196 (finding 35): Publish's rules, paused and archived too
  if (refused) return json(refused, 409, cors);
  const cur = await svc(`presence_sites?id=eq.${site.id}&select=offline_at&limit=1`).catch(() => ({ ok: false, json: null } as any));
  if (!(cur.ok && cur.json?.[0]?.offline_at)) return json({ error: 'not_offline', message: 'Your site is already online.' }, 409, cors);
  const rec = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id,created_at&order=created_at.desc&limit=1`);
  const row = rec.json?.[0];
  if (!row?.snapshot_id) return json({ error: 'not_restorable', message: 'No kept version is available to bring back — publish your draft instead.' }, 410, cors);
  const snap = await svc(`presence_snapshots?id=eq.${row.snapshot_id}&site_id=eq.${site.id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization&limit=1`);
  const s = snap.json?.[0];
  if (!s) return json({ error: 'not_restorable', message: 'No kept version is available to bring back — publish your draft instead.' }, 410, cors);
  const snapshot: Snapshot = { content: s.content, content_contract_version: s.content_contract_version, template_slug: s.template_slug, template_version: s.template_version, created_at: s.created_at, dev_customization: s.dev_customization ?? null };
  // runPipeline clears offline_at once the live version is up (sent now, or found up already),
  // and waits first for a holding page still on its way.
  return runPipeline(site, principal, 'restore', { snapshot, snapshotId: row.snapshot_id, mediaManifest: s.media_manifest || [] }, 'Brought the website back online', cors);
}

// ── Builder list item 158 · A Coming soon page, before the first publish ───────
// Before a site's first publish its address can show something on purpose: the business's
// name, one line, its phone and email, and an optional list box. It goes up through the same
// deploy Take offline uses (lib/coming_soon.ts draws it; noindex, robots shut), the draft is
// never touched, and the first publish replaces it. Its words and switches, and when it went
// up, are kept on the site (reserved JSON), so "Change the page…" opens on them.

/** GET /site/coming-soon — the page's words and switches, and the phone and email it would show. */
export async function handleComingSoonRead(site: SiteRow, cors: Record<string, string>) {
  const [stored, ident, live] = await Promise.all([
    readReservedJson(site.id, RESERVED_NAMES.comingSoon),
    svc(`presence_identity?site_id=eq.${site.id}&select=phone,email&limit=1`),
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=id&limit=1`),
  ]);
  const published = !!(live.ok && Array.isArray(live.json) && live.json.length);
  const cs = normalizeComingSoon(stored);
  const id0 = ident.json?.[0] || {};
  return json({ data: { coming_soon: { ...cs, up_at: published ? null : cs.up_at }, published, contact: { phone: id0.phone || '', email: id0.email || '' } } }, 200, cors);
}

/** POST /site/coming-soon { line, phone, email, list } — put the page up, or change it while it's up. */
export async function handleComingSoon(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: unknown = {}; try { body = await req.json(); } catch { /* an empty body is a missing line */ }
  const cs = normalizeComingSoon(body);
  if (!cs.line) return json({ error: 'line_required', message: 'Write one line for the page first, like when you open.' }, 400, cors);
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: 'This site is archived and can’t be changed. Contact your studio to reactivate it.' }, 409, cors);
  if (site.status === 'paused' && principal.kind !== 'staff' && principal.kind !== 'system') return json({ error: 'site_paused', message: 'Your site is currently paused. Contact your studio first.' }, 409, cors);
  const locked = await lockStop(site.id, publishActorKind(principal));   // item 214: a locked site's address stays as it is
  if (locked) return json(locked.body, locked.status, cors);
  if (!site.netlify_site_id || !netlifyConfigured()) return json({ error: 'config', message: 'Hosting isn’t connected for this site yet.' }, 409, cors);
  // only before the first publish: once the real site is live, there is nothing to stand in for
  const live = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=id&limit=1`);
  if (live.ok && Array.isArray(live.json) && live.json.length) return json({ error: 'already_live', message: 'Your site is already live, so it doesn’t need a Coming soon page.' }, 409, cors);
  const inflight = await svc(`presence_publishes?site_id=eq.${site.id}&status=in.(queued,deploying)&select=id&limit=1`);
  if (Array.isArray(inflight.json) && inflight.json.length) return json({ error: 'publish_in_progress', message: 'Your site is being published right now, so it won’t need a Coming soon page.' }, 409, cors);
  const [ident, brand] = await Promise.all([
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name,email,phone&limit=1`),
    loadEmailBrand(site.id),
  ]);
  const id0 = ident.json?.[0] || {};
  const fnBase = publicBase();   // builder item 549: a published site's forms and booking name the server's public address
  const html = renderComingSoonPage({
    businessName: id0.business_name, accent: brand.accent, line: cs.line,
    phone: cs.phone ? id0.phone : '', email: cs.email ? id0.email : '',
    list: cs.list, formEndpoint: fnBase ? `${fnBase}/functions/v1/presence/forms/${site.id}/submit` : null,
  });
  const dep = await deployFileMap(site.netlify_site_id, comingSoonFileMap(html, { strongHsts: isStudioOwnDomain(site.custom_domain) }), { title: 'coming soon page' });
  if (!dep.ok) return json({ error: 'deploy_failed', message: 'That didn’t go through, and nothing changed. Please try again.' }, 502, cors);
  const upAt = new Date().toISOString();
  const saved = await updateReservedJson(site.id, RESERVED_NAMES.comingSoon, (cur) => ({ ...cs, up_at: normalizeComingSoon(cur).up_at || upAt }), principal.email || principal.userId || 'member');
  if (!saved) {
    console.log(JSON.stringify({ evt: 'coming_soon_mark_failed', site_id: site.id }));
    return json({ error: 'write_failed', message: 'The Coming soon page may be up, but we couldn’t record it. Please try again.' }, 502, cors);
  }
  await writeChangeEvent({ siteId: site.id, entityType: 'site', entityId: null, action: 'update', summary: 'Put up a Coming soon page: visitors see it until the first publish. The draft is unchanged.', principal, provenance: 'human' });
  console.log(JSON.stringify({ evt: 'coming_soon_up', site_id: site.id, deploy_id: dep.deployId || null }));
  return json({ data: { ok: true, coming_soon: saved, message: 'Your Coming soon page is up. Publishing puts your real site there instead.' } }, 200, cors);
}

// ── List item 175 · Site availability: public, a visitor password, or offline ───
// Offline is the holding page above. The password is Netlify's site-wide password:
// Netlify keeps it and asks for it before any page of the site, the holding page
// included; we keep only when it was put on (presence_sites.visitor_password_at, 0159).
// Before telling the owner the site asks for a password, the server asks the site
// itself, the way a stranger would: a protected site answers 401. If it doesn't, the
// password comes straight back off and nothing is claimed, so an owner is never told a
// site is hidden when it isn't.
export const VISITOR_PASSWORD_MIN = 4;
export const VISITOR_PASSWORD_MAX = 64;

/** What a stranger gets from the live site, asked a few times while Netlify applies a
 *  change, until `settled` holds. The last status seen (0 when it couldn't be reached). */
export async function strangerStatus(url: string, settled: (status: number) => boolean, tries = 5, waitMs = 1500): Promise<number> {
  let status = 0;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, waitMs));
    try {
      // builder item 204: the live address may be a typed domain; the guard first, and the first answer as it is
      const r = await guardedFetch(url, { method: 'GET', headers: { 'cache-control': 'no-cache' } }, { follow: false });
      status = r.status;
      await r.body?.cancel().catch(() => {});
    } catch { status = 0; }
    if (settled(status)) return status;
  }
  return status;
}

/** POST /site/password { password } — put a visitor password on the live site, or take
 *  it off with an empty one. */
export async function handleSitePassword(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: { password?: unknown } = {};
  try { body = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }
  const password = typeof body.password === 'string' ? body.password.trim() : '';
  if (password && (password.length < VISITOR_PASSWORD_MIN || password.length > VISITOR_PASSWORD_MAX)) {
    return json({ error: 'bad_password', message: `Use ${VISITOR_PASSWORD_MIN} to ${VISITOR_PASSWORD_MAX} letters, numbers or symbols.` }, 422, cors);
  }
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: 'This site is archived and can’t be changed. Contact your studio to reactivate it.' }, 409, cors);
  if (!site.netlify_site_id || !netlifyConfigured()) return json({ error: 'config', message: 'Hosting isn’t connected for this site yet.' }, 409, cors);
  const lastLive = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=id&order=created_at.desc&limit=1`);
  if (!lastLive.json?.[0]) return json({ error: 'not_live', message: 'Your site isn’t live yet, so only you can see it. A password can go on once it’s published.' }, 409, cors);
  const cur = await svc(`presence_sites?id=eq.${site.id}&select=visitor_password_at&limit=1`).catch(() => ({ ok: false, json: null } as any));
  if (!cur.ok) return json({ error: 'unavailable', message: 'A visitor password isn’t available on this environment yet.' }, 503, cors);
  const had = !!cur.json?.[0]?.visitor_password_at;
  if (!password && !had) return json({ error: 'no_password', message: 'Your site has no visitor password.' }, 409, cors);

  const set = await setSitePassword(site.netlify_site_id, password);
  if (!set.ok) {
    console.log(JSON.stringify({ evt: 'site_password_refused', site_id: site.id, error: set.error }));
    return json({ error: 'host_refused', message: password ? 'Your hosting didn’t accept the password, so your site is unchanged.' : 'The password couldn’t be taken off just now. Please try again.' }, 502, cors);
  }
  const home = `https://${hostedName(site.id)}.netlify.app/`;
  const seen = await strangerStatus(home, password ? (st) => st === 401 : (st) => st !== 401 && st !== 0);
  if (password && seen !== 401) {
    await setSitePassword(site.netlify_site_id, had ? password : '');   // never leave a password the site doesn't show
    console.log(JSON.stringify({ evt: 'site_password_not_shown', site_id: site.id, status: seen }));
    return json({ error: 'not_protected', message: had ? 'Your site didn’t confirm the new password. Give it a minute, then try again.' : 'Your site didn’t start asking for the password, so it wasn’t put on. Your site is unchanged.' }, 502, cors);
  }
  if (!password && seen === 401) {
    return json({ error: 'still_protected', message: 'Your site is still asking for the password. Give it a minute, then try again.' }, 502, cors);
  }
  const mark = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ visitor_password_at: password ? new Date().toISOString() : null }) });
  if (!mark.ok) console.log(JSON.stringify({ evt: 'site_password_mark_failed', site_id: site.id }));
  await writeChangeEvent({
    siteId: site.id, entityType: 'site', entityId: null, action: 'update', principal, provenance: 'human', fields: ['visitor_password_at'],
    summary: password ? (had ? 'Changed the website’s visitor password.' : 'Put a visitor password on the website: visitors type it before they see any page.') : 'Took the visitor password off the website: anyone can visit again.',
  });
  return json({ data: { ok: true, password: !!password, message: password
    ? 'Done. Visitors now type the password before they see any page. Share it with the people you want to let in.'
    : 'Done. Anyone can visit your site again.' } }, 200, cors);
}

/** DELETE /publishes/checkpoints/:id — remove a saved checkpoint (its snapshot is
 *  reclaimed later by the normal GC once unreferenced). */
export async function handleCheckpointDelete(site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad_request', message: 'Which checkpoint?' }, 400, cors);
  const r = await svc(`presence_launches?id=eq.${id}&site_id=eq.${site.id}&status=eq.${CHECKPOINT_STATUS}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  if (!r.ok || !Array.isArray(r.json) || !r.json.length) return json({ error: 'not_found', message: 'That checkpoint is already gone.' }, 404, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'launch', entityId: id, action: 'update', summary: 'Removed a checkpoint', principal, provenance: 'human' });
  return json({ data: { ok: true } }, 200, cors);
}
