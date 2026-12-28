import { vocabFor, tradeWords } from '../lib/industry_vocab.ts';   // builder item 583
// ── The Client Room's read model + restore-to-draft (M7) ────────────────────
//   GET  /health           — health sentence + tri-state + the four facts
//   GET  /changes          — the diff engine's sentences (publish sheet + pill)
//   GET  /notes            — ≤3 active concierge notes (rules materialized)
//   POST /notes/{id}/dismiss | /notes/{id}/accept — outcomes (memory substrate)
//   POST /restore-to-draft — the Draft Writer's first caller (reconciliation §3)
//   GET  /media            — the library, with in-use flags
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { draftChangesOnly } from '../lib/provenance.ts';
import { missingColumnSignal } from '../lib/inbound_email.ts';
import { getTemplate } from '../lib/render.ts';
import { serializeDraft } from '../lib/serializer.ts';
import { WIDTH_ONLY_RESIZE, readMediaSettings } from '../lib/media.ts';
import { postImageIds } from '../lib/blog.ts';   // builder item 927
import { hiddenFromPicker } from '../lib/client_files.ts';
import { settingsMediaUses, type LibraryItem } from '../lib/dam.ts';   // builder item 586
import { validateSnapshot } from '../lib/manifest_validate.ts';
import { describeChanges, type Change } from '../lib/diff.ts';
import { computeDraftHash } from '../lib/draft_hash.ts';
import { deriveHealth } from '../lib/health.ts';
import { lockedRestoreMessage } from '../lib/section_lock.ts';
import { draftAsFound } from '../lib/optimistic_lock.ts';
import { getSite as netlifyGetSite, netlifyConfigured } from '../lib/netlify.ts';
import { normalizeSnapshotContent, snapshotContentUsable } from '../lib/render_types.ts';
import { buildContentTree } from '../lib/content_tree.ts';
import type { Snapshot, SnapshotContent } from '../lib/render_types.ts';
import type { SiteRow } from '../lib/site.ts';
import { siteOrigin, siteHosts, waitsForDomain } from '../lib/site.ts';   // builder items 523, 529 and 309
import type { Principal } from '../../_shared/auth.ts';
import { lastPublishDetail } from '../lib/actor_kind.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { addPublishStops } from '../lib/publish_stops.ts';   // items 145, 196 and 680
import { SITE_DEFAULT_TZ } from '../lib/visits.ts';
import { siteDay, keepSafetyCopy, setAsideAnswer, siteZone } from './publish.ts';   // review Dec 13 (01 #4, L14 #6)
import { siteLeft, type LeftList } from '../lib/site_left.ts';   // builder item 809
import { isStandIn } from '../lib/stand_in.ts';


interface RoomState {
  draftContent: SnapshotContent;
  liveContent: SnapshotContent | null;
  draftHash: string;               // M9: the M3 version token for optimistic locking
  asLive: boolean;                 // builder item 979: the draft and the live version are the same, whole: words, pages and look
  blockers: number; warnings: number;
  blockerList: { field: string; message: string; at?: { page: string; index: number }; go?: string }[];   // the same validation, by name, for the publish page
  warningList: { field: string; message: string; at?: { page: string; index: number } }[];   // item 275: what can publish but deserves a look, by name
  changes: ReturnType<typeof describeChanges>;
  lastLive: { id: string; created_at: string; completed_at: string | null; actor_kind: string } | null;
  lastAny: { status: string } | null;
  oldestDraftChangeAt: string | null;
  hostingProblem: boolean;
  liveDomain: string | null;
}

/** One read model for /health, /changes, and /notes — computed identically. */
async function roomState(site: SiteRow): Promise<RoomState | null> {
  const t = getTemplate(site.template_slug, site.template_version);
  if (!t) return null;
  const now = new Date().toISOString();

  const [{ snapshot, mediaManifest }, lastLiveQ, lastAnyQ] = await Promise.all([
    serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now }),
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=id,snapshot_id,created_at,completed_at,actor_kind&order=created_at.desc&limit=1`),
    svc(`presence_publishes?site_id=eq.${site.id}&select=status&order=created_at.desc&limit=1`),
  ]);
  const lastLive = lastLiveQ.json?.[0] ?? null;
  const lastAny = lastAnyQ.json?.[0] ?? null;

  let liveContent: SnapshotContent | null = null, live: Snapshot | null = null;
  if (lastLive?.snapshot_id) {
    const s = await svc(`presence_snapshots?id=eq.${lastLive.snapshot_id}&select=content,dev_customization,content_contract_version,template_slug,template_version&limit=1`);
    live = s.json?.[0]?.content ? s.json[0] : null;
    liveContent = live ? normalizeSnapshotContent(live.content) : null;
  }

  const v = validateSnapshot(snapshot, t.manifest);
  // items 145 and 196: Publish's two stops beyond the template's checks (lib/publish_stops.ts)
  await addPublishStops(site.id, snapshot.content, mediaManifest, v, siteHosts(site), site.template_slug);
  // builder item 515: a site with no email of its own hears about nothing it is sent; the publish
  // check's list says so while it lasts (a warning: it never stops a publish)
  try {
    const { siteAlertRecipient, siteAlertWarning } = await import('../lib/service_bridge.ts');
    const noEmail = siteAlertWarning((await siteAlertRecipient(site.id)).via);
    if (noEmail) v.warnings.push({ field: 'identity.email', message: noEmail });
  } catch { /* best-effort: the list stands without it */ }
  const changes = describeChanges(snapshot.content, liveContent, { template: site.template_slug });
  const draftHash = await computeDraftHash(snapshot); // M9: reuse THIS serialize (no extra work)
  // `changes` leaves out the look (colours, fonts, custom code), so "nothing waits" is asked of the whole version, but for
  // the day a post was last changed, which only a version that went out carries (lib/post_dates.ts, builder item 773). The map
  // drawn of the address is in no draft's version (lib/draft_hash.ts, item 749), and it is in the list: so nothing may be there either
  const asLive = !!live && !changes.count && await computeDraftHash({ ...live, content: { ...live.content, posts: live.content.posts?.map(({ changed_at: _, ...p }) => p) } }) === draftHash;

  // oldest change event since the last live publish (staleness signal)
  let oldest: string | null = null;
  if (changes.count > 0) {
    const since = lastLive?.created_at ? `&created_at=gt.${encodeURIComponent(lastLive.created_at)}` : '';
    const ev = await svc(`presence_change_events?site_id=eq.${site.id}${since}&${draftChangesOnly(['publish', 'restore'])}&select=created_at&order=created_at.asc&limit=1`);
    oldest = ev.json?.[0]?.created_at ?? null;
  }

  // hosting signal — only meaningful once hosting is attached
  let hostingProblem = false;
  let liveDomain: string | null = site.custom_domain;
  if (site.netlify_site_id && netlifyConfigured()) {
    const nf = await netlifyGetSite(site.netlify_site_id);
    hostingProblem = !nf.ok && nf.status === 404;
    if (!liveDomain && nf.ok && nf.site) liveDomain = nf.site.default_domain ?? null;
  }

  return { draftContent: snapshot.content, liveContent, draftHash, asLive, blockers: v.blockers.length, warnings: v.warnings.length, blockerList: v.blockers, warningList: v.warnings, changes, lastLive, lastAny, oldestDraftChangeAt: oldest, hostingProblem, liveDomain };
}

/** Item 282: a date for the bar, on the site's own clock (the Versions list beside it says the same day). Pure. */
export function publishDayLabel(iso: string, tz: string | null | undefined): string {
  try { return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz || SITE_DEFAULT_TZ }); }
  catch { return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: SITE_DEFAULT_TZ }); }
}
export async function handleHealth(site: SiteRow, cors: Record<string, string>) {
  const [st, zoneQ] = await Promise.all([roomState(site), svc(`presence_locations?site_id=eq.${site.id}&select=timezone&limit=1`).catch(() => null)]);
  const tz = zoneQ && zoneQ.ok && Array.isArray(zoneQ.json) && zoneQ.json[0] && typeof zoneQ.json[0].timezone === 'string' ? String(zoneQ.json[0].timezone) : null;
  if (!st) return json({ error: 'template_missing', message: 'This site’s template isn’t available.' }, 500, cors);
  const nowIso = new Date().toISOString();

  const health = deriveHealth({
    businessName: (st.draftContent.identity?.business_name || '').trim(),
    siteStatus: site.status,
    everPublished: !!st.lastLive,
    lastPublishedAt: st.lastLive?.completed_at || st.lastLive?.created_at || null,
    lastPublishFailed: st.lastAny?.status === 'failed',
    hostingProblem: st.hostingProblem,
    draftBlockers: st.blockers,
    draftChanges: st.changes.count,
    oldestDraftChangeAt: st.oldestDraftChangeAt,
    nowIso,
  });

  const domain = site.custom_domain
    ? { label: site.custom_domain, state: st.hostingProblem ? 'attention' : 'ok', detail: st.hostingProblem ? 'being looked at' : 'connected' }
    : { label: 'No custom domain yet', state: 'none', detail: 'your studio can connect one anytime' };

  return json({
    data: {
      state: health.state,
      sentence: health.sentence,
      detail: health.detail,
      first_run: health.first_run,
      facts: {
        website: st.lastLive
          ? { state: st.hostingProblem ? 'attention' : 'live', label: st.hostingProblem ? 'Being looked at' : 'Live', detail: st.liveDomain || '' }
          : { state: 'none', label: 'Not live yet', detail: 'publish when you’re ready' },
        draft: st.changes.count > 0
          ? { state: 'changes', label: `${st.changes.count} change${st.changes.count > 1 ? 's' : ''}`, detail: st.blockers ? `${st.blockers} to fix before publishing` : 'ready to publish' }
          : { state: 'clean', label: 'Up to date', detail: 'no unpublished changes' },
        last_publish: st.lastLive
          ? { label: publishDayLabel(st.lastLive.completed_at || st.lastLive.created_at, tz), detail: lastPublishDetail(st.lastLive.actor_kind) }   // staff OR operator = the studio (audit change 2); item 282: the site's own day
          : { label: '—', detail: 'no publishes yet' },
        domain,
      },
    },
  }, 200, cors);
}

/** Builder item 445: the newest change to the draft, and whether the caller made it. Read only
 *  when the editor asks (`?who=1`): after it stopped a save at its time limit, that save may
 *  still have landed, and its version is the caller's own to take. Never anyone's name or id.
 *  Review Dec 13 (01 #7): "made it" meant the same person, so a laptop took the same person's
 *  change on a phone for its own late save, and its next save wrote over it. An editor tab that
 *  names itself (x-dds-tab) is answered for that tab: a change made with another tab's name, or
 *  none, isn't its own. A caller that names no tab (a page from before) is answered as before. */
export async function newestDraftChange(siteId: string, userId: string | null, tab: string | null = null): Promise<{ mine: boolean; actor_kind: string; at: string } | null> {
  const r = await svc(`presence_change_events?site_id=eq.${siteId}&${draftChangesOnly()}&select=actor_user_id,actor_kind,created_at,detail&order=created_at.desc&limit=1`).catch(() => null);
  const row = r?.ok && Array.isArray(r.json) ? r.json[0] : null;
  if (!row) return null;
  const sameUser = !!userId && String(row.actor_user_id || '') === String(userId);
  const sameTab = !tab || String((row.detail && typeof row.detail === 'object' ? (row.detail as { tab?: unknown }).tab : '') || '') === tab;
  return { mine: sameUser && sameTab, actor_kind: String(row.actor_kind || ''), at: String(row.created_at || '') };
}

/** Builder item 523: a domain change the live pages don't carry yet. Every page names its address
 *  for Google, and a site's domain forwards are written at publish, so a change to either since
 *  the newest live publish waits to go up. A domain change publishes again by itself
 *  (republishForAddress); this is for when that couldn't happen (publishing locked, a publish on
 *  its way, a failure), so Publish has something to say and a button. Null when nothing waits. */
export async function addressWaiting(site: SiteRow): Promise<Change | null> {
  if (!site.last_published_at || site.edition === 'monitor') return null;
  const [ev, live] = await Promise.all([
    svc(`presence_change_events?site_id=eq.${site.id}&entity_type=eq.domain&select=summary,created_at&order=created_at.desc&limit=1`).catch(() => null),
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=created_at&order=created_at.desc&limit=1`).catch(() => null),
  ]);
  const e = ev && ev.ok && Array.isArray(ev.json) ? ev.json[0] : null, l = live && live.ok && Array.isArray(live.json) ? live.json[0] : null;
  if (!e || !l || String(e.created_at) <= String(l.created_at)) return null;
  if (/forwards to|forwarding/i.test(String(e.summary || ''))) return { section: 'site', sentence: 'Your list of domains that forward here goes live.' };
  if (waitsForDomain(site)) return { section: 'site', sentence: 'Every page asks search engines to wait until a domain of your own is connected.' };   // builder item 309
  return { section: 'site', sentence: `Every page gives Google ${siteOrigin(site).replace(/^https:\/\//, '')} as its address.` };
}

// ── Builder item 809: one list of what's left for a site (lib/site_left.ts) ──
// Made from the publish check this read model already ran, so the list and Publish never disagree,
// plus Google's two connections. A connections read that fails leaves the Google row out: the list
// never claims Google is connected, or not, from a read it didn't get.
// Once it is live, a message through its own contact form (the health card's go-live list had it); a read that
// fails leaves that row out too.
type LeftExtras = { google: { console: boolean; listing: boolean } | null; formMessage: boolean | null };
async function leftExtras(site: SiteRow): Promise<LeftExtras> {
  if (site.edition === 'monitor') return { google: null, formMessage: null };
  const [r, f] = await Promise.all([
    svc(`presence_connections?site_id=eq.${site.id}&provider_key=in.(google_search_console,google_business_profile)&select=provider_key,status&limit=10`).catch(() => null),
    site.last_published_at ? svc(`presence_form_submissions?site_id=eq.${site.id}&spam=eq.false&select=id&limit=1`).catch(() => null) : Promise.resolve(null),
  ]);
  const by = r && r.ok && Array.isArray(r.json) ? new Map((r.json as Array<{ provider_key?: string; status?: string }>).map((c) => [String(c.provider_key || ''), String(c.status || '')])) : null;
  return {
    google: by ? { console: by.get('google_search_console') === 'connected', listing: by.get('google_business_profile') === 'connected' } : null,
    formMessage: f && f.ok && Array.isArray(f.json) ? f.json.length > 0 : null,
  };
}
function leftFrom(site: SiteRow, st: RoomState, x: LeftExtras): LeftList {
  const c = st.draftContent, set = (c.settings || {}) as { logo?: unknown; cover?: { alt?: unknown } | null; industry?: string | null };
  return siteLeft({
    blockers: st.blockerList, warnings: st.warningList,
    published: !!st.lastLive || !!site.last_published_at,
    customDomain: site.custom_domain || null,
    google: x.google, formMessage: x.formMessage,
    contactUrl: site.last_published_at && siteOrigin(site) ? `${siteOrigin(site)}/contact/` : null,
    logo: !!set.logo,
    cover: !set.cover ? 'none' : isStandIn(set.cover.alt) ? 'stand_in' : 'photo',
    offerings: Array.isArray(c.offerings) ? c.offerings.length : 0,
    monitor: site.edition === 'monitor',
    industry: set.industry || null, templateSlug: site.template_slug,
  });
}
/** Builder item 809: the one list for a site, for a place that doesn't hold the publish check already (the
 *  client's Do next). Null when the site's template isn't available. */
export async function siteLeftFor(site: SiteRow): Promise<LeftList | null> {
  const [st, x] = await Promise.all([roomState(site), leftExtras(site)]);
  return st ? leftFrom(site, st, x) : null;
}

export async function handleChanges(site: SiteRow, cors: Record<string, string>, opts: { principal?: Principal; who?: boolean } = {}) {
  const [st, last, addr, extras] = await Promise.all([roomState(site), opts.who && opts.principal ? newestDraftChange(site.id, opts.principal.userId, opts.principal.tab || null) : Promise.resolve(null), addressWaiting(site).catch(() => null), leftExtras(site).catch(() => ({ google: null, formMessage: null }))]);
  if (!st) return json({ error: 'template_missing', message: 'This site’s template isn’t available.' }, 500, cors);
  // builder item 979: "your live site already matches" is for a site that stays as it is: not while another version is on its way up, nor behind its offline page
  const up = st.asLive && !addr && !/^(queued|deploying)$/.test(String(st.lastAny?.status || '')) ? await svc(`presence_sites?id=eq.${site.id}&select=offline_at&limit=1`).catch(() => null) : null;
  return json({
    data: {
      count: st.changes.count + (addr ? 1 : 0),
      first_publish: st.changes.first_publish,
      changes: addr && !st.changes.first_publish ? [addr, ...st.changes.changes] : st.changes.changes,
      ...(addr ? { address_waiting: true } : {}),
      blockers: st.blockers, warnings: st.warnings,
      blocker_list: st.blockerList,   // what is holding up the publish, each in plain words
      warning_list: st.warningList,   // item 275: what can publish but deserves a look (sample words), each in plain words
      left: leftFrom(site, st, extras),   // builder item 809: the one list of what's left, in its one order
      draft_hash: st.draftHash,   // M9: review these changes, then publish with If-Match this hash
      ...(up && up.ok && Array.isArray(up.json) && up.json[0] && !up.json[0].offline_at ? { as_live: true } : {}),   // builder item 979: so a message can say the live site has it already
      ...(last ? { last_change: last } : {}),
      tabs: true,   // review Dec 13 (01 #7): this server reads x-dds-tab, so the editor may send it
    },
  }, 200, cors);
}

// ── GET /content-tree (CMS-UX-1) — the read-only Client Content Tree ─────────
// A calm, non-technical map of the site: pages × sections × status × edit links.
// ONE bounded projection: the same draft/live/validate/diff/publish reads the
// room already makes, plus a single scheduled-publish probe, fed to the pure
// buildContentTree adapter. Nothing new is stored; the client-safe shape only.
/** Assemble the Content Tree for a site (the one gather, shared). Returns null
 *  only when the template is unavailable. Reused by /content-tree and the
 *  CMS-UX-3 Attention Center so the validation → customer-safe status mapping
 *  lives in exactly one place. */
export async function siteContentTree(site: SiteRow): Promise<ReturnType<typeof buildContentTree> | null> {
  const t = getTemplate(site.template_slug, site.template_version);
  if (!t) return null;
  const now = new Date().toISOString();

  const [{ snapshot, mediaManifest }, lastLiveQ, lastAnyQ, schedQ] = await Promise.all([
    serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now }),
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id,created_at,completed_at&order=created_at.desc&limit=1`),
    svc(`presence_publishes?site_id=eq.${site.id}&select=status&order=created_at.desc&limit=1`),
    svc(`presence_scheduled_publishes?site_id=eq.${site.id}&status=eq.pending&select=id&limit=1`),
  ]);
  const lastLive = lastLiveQ.json?.[0] ?? null;
  const lastAny = lastAnyQ.json?.[0] ?? null;
  const scheduledPending = Array.isArray(schedQ.json) && schedQ.json.length > 0;

  let liveContent: SnapshotContent | null = null;
  if (lastLive?.snapshot_id) {
    const s = await svc(`presence_snapshots?id=eq.${lastLive.snapshot_id}&select=content&limit=1`);
    liveContent = s.json?.[0]?.content ? normalizeSnapshotContent(s.json[0].content) : null;
  }

  // builder item 680 (review L14 #7): the same stops Publish adds, so the map and Health never say
  // "ready" while Publish refuses
  const validation = await addPublishStops(site.id, snapshot.content, mediaManifest, validateSnapshot(snapshot, t.manifest), siteHosts(site), site.template_slug);
  const changes = describeChanges(snapshot.content, liveContent, { template: site.template_slug });

  return buildContentTree({
    manifest: t.manifest,
    draft: snapshot.content,
    live: liveContent,
    validation,
    changes,
    publish: {
      lastPublishedAt: lastLive?.completed_at || lastLive?.created_at || null,
      lastPublishFailed: lastAny?.status === 'failed',
      scheduledPending,
      everPublished: !!lastLive,
    },
  });
}

export async function handleContentTree(site: SiteRow, cors: Record<string, string>) {
  const tree = await siteContentTree(site);
  if (!tree) return json({ error: 'template_missing', message: 'This site’s template isn’t available.' }, 500, cors);
  return json({ data: tree }, 200, cors);
}

/** POST /restore-to-draft {publish_id} — reconciliation §3. The retained
 *  version is loaded INTO THE DRAFT for review; the live site is untouched
 *  until the client publishes through the normal ritual. */
export async function handleRestoreToDraft(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: { publish_id?: string; snapshot_id?: string } = {};
  try { body = await req.json(); } catch { /* fall through */ }
  const publishId = body?.publish_id || '';
  // Builder item 254: after a restore stopped part-way, "Put my draft back" names the safety
  // copy itself (a kept snapshot of this site), not a publish
  const safetyId = !publishId && body?.snapshot_id ? String(body.snapshot_id) : '';
  if (!UUID_RE.test(publishId) && !UUID_RE.test(safetyId)) return json({ error: 'bad_request', message: 'Which version should we bring back?' }, 400, cors);

  const rec = safetyId ? { snapshot_id: safetyId, created_at: '' } : (await svc(`presence_publishes?id=eq.${publishId}&site_id=eq.${site.id}&select=snapshot_id,created_at&limit=1`)).json?.[0];
  if (!rec) return json({ error: 'not_found', message: 'We couldn’t find that version.' }, 404, cors);
  if (!rec.snapshot_id) return json({ error: 'not_restorable', message: 'That version is no longer restorable (older versions are kept for a limited time).' }, 410, cors);

  const { applySnapshotToDraft, snapshotForRestore, leftOffSentence, detailsSentence, restoreFailedBody } = await import('../lib/draft_writer.ts');   // loaded when a restore runs, not at every wake
  const snap = await snapshotForRestore(site.id, rec.snapshot_id);
  if (!snap) return json({ error: 'not_restorable', message: safetyId ? 'That safety copy isn’t here.' : 'That version is no longer restorable.' }, 410, cors);
  if (!snapshotContentUsable(snap.content)) return json({ error: 'not_restorable', message: 'That version predates the current site format and can’t be restored.' }, 410, cors);

  const when = safetyId ? 'the safety copy' : siteDay(rec.created_at, await siteZone(site.id));   // review Dec 13 (L14 #6): the site's own day
  const res = await applySnapshotToDraft(site, snap, principal, safetyId ? 'Put the draft back from the safety copy' : `Brought the version from ${when} into the draft`, await draftAsFound(req), { settings: true });
  if (res.error === 'section_locked') return json({ error: 'section_locked', message: lockedRestoreMessage(res.locked || [], 'that version'), sections: res.locked }, 403, cors);
  if (!res.ok) return json(restoreFailedBody(res), 502, cors);   // builder item 254: honest about a part-way stop

  // review Dec 13 (01 #4): the draft set aside is kept in Versions, saved automatically, and the
  // answer names it, so the page can offer Put my draft back
  const kept = await keepSafetyCopy(site, principal, res.safety_snapshot_id, safetyId ? 'Your draft before it was put back' : `Your draft before bringing back the version from ${when}`);
  return json({
    data: {
      ok: true,
      message: (safetyId ? 'Your draft is back as it was before the restore.' : `The version from ${when} is now in your draft. Look it over, then publish when you’re happy.`) + (safetyId ? '' : detailsSentence(res.applied?.details, res.applied?.zone)) + leftOffSentence(res.applied?.dropped_media ?? 0, safetyId ? 'that copy' : 'that version'),
      ...setAsideAnswer(res.safety_snapshot_id, kept),
      applied: res.applied,
    },
  }, 200, cors);
}

/** GET /media — the photo library with in-use flags (which entities use each). Every photo, and the pictures
 *  the page asked for (builder item 679, lib/photo_list.ts): `url` carries ?thumbs=. */
export async function handleMediaList(site: SiteRow, cors: Record<string, string>, url?: string) {
  const { sitePhotos, thumbsAsked, thumbsFor, olderPhotos, isPicture, SIGN_AT_ONCE } = await import('../lib/photo_list.ts');
  const { fewAtATime } = await import('../lib/few_at_a_time.ts');
  const asked = thumbsAsked(url);
  if (Array.isArray(asked)) return json({ data: await thumbsFor(site.id, asked) }, 200, cors);
  const mediaRead = sitePhotos(site.id).then((json) => ({ json }));
  // builder item 586: a photo in a section is on the site too. This list read only services,
  // updates and the cover, so a gallery or Image section's photo wasn't marked "On your site" in
  // the editor's Photos panel while Files marked it. The sections, the logo, the share images and
  // the saved sections a page shows are read the way Files reads them (lib/dam.ts settingsMediaUses).
  const SETTINGS_COLS = 'cover_media_id,logo_media_id,og_media_id,blocks,pages,page_seo,industry_key';   // builder item 583: industry_key for the trade's own word
  const [media, offerings, posts, inWords, settings, library] = await Promise.all([
    mediaRead,
    svc(`presence_offerings?site_id=eq.${site.id}&deleted_at=is.null&media_id=not.is.null&select=media_id,name,is_visible`),
    svc(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&hero_media_id=not.is.null&select=id,hero_media_id,title`),
    // builder item 927: an update with a photo on a line inside its words shows it too
    svc(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&body_md=ilike.*media:*&select=id,title,body_md`),
    // the site icon (0184) and the blog's authors (0181) with the rest; a database without one reads the rest
    readMediaSettings(site.id, SETTINGS_COLS),
    svc(`presence_content_library?site_id=eq.${site.id}&select=id,name,payload&limit=500`),
  ]);
  // builder item 583: in the trade's own word ("service “Lawn care”"), not "menu item" on every site
  const one = tradeWords(vocabFor(String(settings.json?.[0]?.industry_key || 'generic'))).one;
  const uses = new Map<string, string[]>();
  const add = (id: string | null, label: string) => { if (!id) return; const a = uses.get(id) || []; a.push(label); uses.set(id, a); };
  for (const o of offerings.json ?? []) add(o.media_id, `${one} “${o.name}”`);
  const inPost = new Set<string>();   // the same photo as its cover and in its words is one place
  for (const pRow of [...(posts.json ?? []), ...(inWords.json ?? [])]) for (const id of [pRow.hero_media_id, ...postImageIds(pRow.body_md)]) {
    if (!id || inPost.has(`${pRow.id} ${id}`)) continue;
    inPost.add(`${pRow.id} ${id}`);
    add(id, `update “${pRow.title}”`);
  }

  // the cover, the logo, the share images and every section on every page, each place once
  const placed = settingsMediaUses(settings.json?.[0] ?? null, { library: library.ok ? (library.json ?? []) as LibraryItem[] : [] });
  for (const [id, refs] of placed) for (const r of refs) if (r.site !== false) add(id, r.label);
  // a read that failed may hide a use: a photo with none is then "not known" (null), never "not used" (builder item 927)
  const known = [offerings, posts, inWords, settings, library].every((r) => r.ok && Array.isArray(r.json));

  // short-lived signed thumbnails for the room's grid (the library is private)
  const SB_URL = Deno.env.get('SUPABASE_URL') || '';
  const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  // Item 88: all at once; one after another, sixty photos was sixty round trips in a row.
  // builder item 337: a file sent for the studio (a Word file, an SVG, a zip…) is never
  // offered to the website: out of the picker by its kind, derived from the mime
  const listed = ((media.json ?? []) as any[]).filter((m) => !hiddenFromPicker(m?.mime));
  const later = asked === 'first' ? await olderPhotos(site.id, listed, uses) : new Set();   // builder item 679: their pictures come when their tiles are seen
  const rows = await fewAtATime(listed, SIGN_AT_ONCE, (async (m: any) => {
    let thumb: string | null = null;
    if (!later.has(m.id) && /^image\//.test(String(m.mime || 'image/'))) try {   // builder item 854: a PDF has no picture to sign, and one was sent that never drew
      const objectPath = m.storage_path.replace(/^presence-media\//, '');
      // expiresIn belongs in the BODY (a query-string expiresIn 400s), and a width-only
      // transform must say how to resize — both as documented in lib/media.ts.
      const r = await fetch(`${SB_URL}/storage/v1/object/sign/presence-media/${objectPath}`, {
        method: 'POST', headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 3600, transform: { width: 320, resize: WIDTH_ONLY_RESIZE, quality: 70 } }),
      });
      const jj = await r.json().catch(() => null);
      if (jj?.signedURL) thumb = `${SB_URL}/storage/v1${jj.signedURL}`;
    } catch { /* thumb optional */ }
    // builder item 577: the type goes with each photo, so the editor knows which ones its photo
    // editor can open (its Edit button showed for none, since no photo here had one)
    return { id: m.id, alt_text: m.alt_text, mime: m.mime, width: m.width, height: m.height, created_at: m.created_at, used_by: uses.get(String(m.id).toLowerCase()) || uses.get(m.id) || (known ? [] : null), thumb };
  }));
  return json({ data: later.size ? rows.map((r) => (later.has(r.id) && isPicture(r) ? { ...r, thumb_later: true } : r)) : rows }, 200, cors);
}
