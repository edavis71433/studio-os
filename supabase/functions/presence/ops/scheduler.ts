// ── L2 · Scheduled Operations — the platform keeps watching, unattended ─────
// Iterates active sites and runs the SAME per-site engines the operator runs by
// hand (evidence → judgment → recommendation → moments, + coach), one site's
// failure never stopping another. Every unit of work is recorded in
// presence_scheduled_runs with its outcome, so failures can be retried and an
// operator can see what happened while no one was watching.
//
// No new intelligence — this is orchestration of the frozen pipeline under a
// system (cron) identity. Engines run under the service role and need only a
// SiteRow, exactly as the agency bulk runner already does.

import { lazyRoutes } from '../lib/lazy.ts';   // builder item 761: the publish engine and the checks load when a site is due
import { rateAllow } from '../lib/ratelimit.ts';   // builder item 727: each site's failure is emailed once a day
import { svc } from '../lib/db.ts';
const { runPipeline, takeSiteOffline, holdingPageOnItsWay } = lazyRoutes(() => import('../routes/publish.ts'));
import { reconcileOnePublish, RECONCILE_STALE_MS, type InflightPublish } from '../lib/deploy_reconcile.ts';
import { siteZone, blocksNeedRewindow, nextWindowBoundary, windowedBlocks } from '../lib/content_window.ts';
import type { Principal } from '../../_shared/auth.ts';
const { runEvidence } = lazyRoutes(() => import('../evidence/engine.ts'));
const { runJudgment } = lazyRoutes(() => import('../judgment/engine.ts'));
const { runRecommendation } = lazyRoutes(() => import('../recommendation/engine.ts'));
const { runMoments } = lazyRoutes(() => import('../moments/engine.ts'));
const { runGrowthCoach } = lazyRoutes(() => import('../coach/engine.ts'));
const { sendEmail } = lazyRoutes(() => import('../commerce/account.ts'));
import { SITE_COLS, type SiteRow } from '../lib/site.ts';
import { checkAgainInAnHour, checkDueBefore } from '../lib/check_soon.ts';
import { lockStop } from '../lib/publish_lock.ts';
import { schedulerPrincipal } from '../lib/actor_kind.ts';
import { raiseNotice } from '../lib/notice.ts';
import { asItGoesOut, isResend, newerVersionLiveSince, sameSiteBesidesPosts } from '../lib/held_publish.ts';   // review Dec 13 (01 #2): the held copy as it goes, one rule

// Builder 793, the load rehearsal of Dec 20 2026 (scripts/load-rehearsal.sh): with 50 sites due at once,
// one 15-minute run took 40 of them in a row, went past Supabase's 2 seconds of CPU a request and was
// stopped part way, and every site it had fetched was marked checked whether it ran or not, so the ones
// past the first 40 waited a day. Now a run takes at most CYCLE_LIMIT sites, stops starting new ones once
// its time is used (CYCLE_BUDGET_MS) or the runtime says it is shutting down (its `beforeunload`, which
// names the reason: CPU time, memory or the wall clock), and marks a site only as it starts it. The
// sites it didn't reach stay due, so the next run, 15 minutes later, carries on where it stopped.
// In production a site's check takes about 2.5 s, mostly waiting on the network (Dec 20, last 7 days),
// so the budget usually stops a run at five or six; the cap stops it on a fast machine, where the time
// is all CPU. 96 runs a day still check several hundred sites a day.
export const CYCLE_LIMIT = 10;          // the most sites one 15-minute run starts
export const CYCLE_BUDGET_MS = 15_000;  // a run starts no new site after this long: a tenth of the 150 s request limit
const COACH_LIMIT = 40;                 // the coach run, asked for by hand, keeps its old reach and has no budget
let shutdowns = 0;                      // the runtime's `beforeunload` signals so far; a run notes the count it began with
try { globalThis.addEventListener('beforeunload', () => { shutdowns += 1; }); } catch { /* no event target here */ }
// builder item 759 (review L11 #18k): no personal address in the public code; the other alerts read the
// same setting and send nothing when it is unset (commerce/lifecycle.ts, monitor/heartbeat.ts)
const OPS_ALERT_EMAIL = (Deno.env.get('OPS_ALERT_EMAIL') || '').trim();

export interface SiteRunResult { site_id: string; ok: boolean; steps: Record<string, boolean>; error?: string; }
export interface CycleResult {
  ok: boolean; run_type: string; considered: number; ran: number; failures: number;
  results: SiteRunResult[]; note?: string;
  /** builder 793: sites this run picked but didn't start, and why it stopped ('time', 'shutdown' or ''). They stay due. */
  left?: number; stopped?: '' | 'time' | 'shutdown';
}

// Active sites = serviceable ones: status ready/live, backed by an active
// entitlement. (Monitor sites qualify — observation is their whole point.)
//
// FAIRNESS (0091): ordered by the last_observed_at rotation cursor (nulls
// first), and every site CONSIDERED gets the cursor stamped — a true
// round-robin, so no site starves however many exist. updated_at ordering was
// wrong here: nothing in the cycle bumps it, so the same window repeated
// forever. Falls back to the old ordering until 0091 is applied.
//
// Item 206: only the sites that are DUE. The mark doubles as "last checked": a site
// is due when it has none (new, or a publish just emptied it) or when it is a day
// old (lib/check_soon.ts). Every tick used to take every site, 96 times a day.
// `dueOnly: false` is the coach run, which is asked for by hand and takes every site.
async function activeSites(limit: number, nowMs = Date.now(), dueOnly = true): Promise<SiteRow[]> {
  // svcAll, not a bare select: PostgREST's max-rows cap would silently truncate
  // a NONDETERMINISTIC subset of active clients (~1000), dropping their sites
  // out of observation with zero signal. Paged + ordered + logged at the bound.
  const { svcAll } = await import('../lib/db.ts');
  const er = await svcAll('presence_entitlements?product=eq.presence&status=eq.active&select=client_id', 'client_id');
  const activeClients = new Set(er.map((r: any) => String(r.client_id)));
  if (!activeClients.size) return [];
  let sr = await svc(`presence_sites?status=in.(ready,live)${dueOnly ? `&or=(last_observed_at.is.null,last_observed_at.lt.${checkDueBefore(nowMs)})` : ''}&select=${SITE_COLS}&order=last_observed_at.asc.nullsfirst&limit=${limit * 3}`);
  const fetched = (sr.ok && Array.isArray(sr.json) ? sr.json : []) as SiteRow[];
  const sites = fetched.filter((s: any) => activeClients.has(String(s.client_id))).slice(0, limit);
  // Stamp the rows that will never run here at once: a ready/live site whose client has no active
  // entitlement would otherwise sit unstamped at the nulls-first front of the window forever and
  // (past limit*3 of them) starve the active sites, the defect this cursor exists to fix. Builder
  // 793: an active site is stamped only as the cycle starts it, so one this run doesn't reach (past
  // the limit, or after the run's time ran out) stays due and the next run takes it first.
  const idle = fetched.filter((s: any) => !activeClients.has(String(s.client_id)));
  await stampCursor('presence_sites', 'id', idle.map((s) => s.id), { last_observed_at: new Date(nowMs).toISOString() });
  return sites;
}

/** Stamp a rotation cursor on a set of rows, CHUNKED at 50 ids per PATCH — a
 *  200-UUID in.(...) list brushes the ~8KB URI limit, and a 414 on a
 *  best-effort call would silently stop the cursor advancing (starvation
 *  quietly returns). Exported for the other two sweeps. Best-effort. */
export async function stampCursor(table: string, key: string, ids: string[], body: Record<string, string>, extraFilter = ''): Promise<void> {
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    if (!chunk.length) continue;
    await svc(`${table}?${key}=in.(${chunk.join(',')})${extraFilter}`, {
      method: 'PATCH', body: JSON.stringify(body),
    }).catch(() => {});
  }
}

/** Resolve runs stuck 'running' past any plausible invocation lifetime (the
 *  invocation died before its terminal PATCH). Marking them failed makes them
 *  count toward failures_last_24h — a repeatedly-dying tick now ALARMS instead
 *  of accreting silent forensics rows forever. */
export async function reapStaleRuns(): Promise<{ ok: boolean }> {
  const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
  const r = await svc(`presence_scheduled_runs?status=eq.running&started_at=lt.${encodeURIComponent(twoHoursAgo)}`, {
    method: 'PATCH', body: JSON.stringify({ status: 'failed', finished_at: new Date().toISOString(), last_error: 'interrupted: still running after 2h (invocation died before finishing)' }),
  }).catch(() => ({ ok: false }));
  return { ok: !!(r as { ok?: boolean }).ok };
}

/** Is the site marked offline (G10)? A read that fails is a no: the row goes as before. */
async function markedOffline(siteId: string): Promise<boolean> {
  const r = await svc(`presence_sites?id=eq.${siteId}&select=offline_at&limit=1`).catch(() => null);
  return !!(r?.ok && Array.isArray(r.json) && r.json[0]?.offline_at);
}

// ── FD-1: fire due scheduled publishes/reverts through the ONE publish pipeline.
// A due row loads its frozen snapshot and runs runPipeline (publish or restore),
// exactly as a manual publish would — no second publish path. Each row's outcome
// is recorded; one failure never stops the others.
/** Builder item 249: what a publish set for later records when a newer version went live first. */
export const SKIPPED_NEWER_LIVE = 'skipped: a newer version went live after this was scheduled';
// Builder items 249 and 444: newerVersionLiveSince and sameSiteBesidesPosts live in lib/held_publish.ts
// since the review of Dec 13, so Versions can ask without loading this file; named here as before.
export { newerVersionLiveSince, sameSiteBesidesPosts };
/** How far ahead a waiting publish holds a timed section's re-send: it goes within the next tick,
 *  drawn on its own clock, and carries the flip itself. */
export const HOLD_RESEND_MS = 15 * 60_000;
export async function runDuePublishes(limit = 25): Promise<CycleResult> {
  const nowIso = new Date().toISOString();
  // A publish claimed (fired_at set) but never finalized — the invocation died
  // mid-run — would otherwise sit status=pending FOREVER: unclaimable (the
  // atomic claim filters fired_at=is.null), unledgered, and still shown to the
  // customer as an upcoming change. At-most-once is right for publishes, so we
  // surface it as failed (visible + alertable) rather than silently retrying.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  await svc(`presence_scheduled_publishes?status=eq.pending&fired_at=not.is.null&fired_at=lt.${encodeURIComponent(hourAgo)}`, {
    method: 'PATCH', body: JSON.stringify({ status: 'failed', last_error: 'interrupted: claimed but never finalized (invocation died mid-publish)' }),
  }).catch(() => {});
  // Builder item 733 (review Dec 13, L11 #18b): rows that wait (a locked site, a holding page on its way) stay
  // pending, and reading only the 25 oldest let 25 held rows starve every later one for good. The due rows are
  // read in pages past the held ones, until `limit` have been tried or 1,000 have been looked at; a site
  // found held is asked once a tick.
  const results: SiteRunResult[] = [];
  const heldSite = new Map<string, boolean>();
  const rows: Array<Record<string, any>> = [];
  let tried = 0;
  // review of PR 706: paged by (time, id) past the last row read, not by offset: a row that ran leaves the pending
  // list, and an offset then skipped a row that was still due
  let after: { at: string; id: string } | null = null;
  for (let n = 0; n < 10 && tried < limit; n++) {
    const past = after ? `&or=(scheduled_for.gt.${encodeURIComponent(after.at)},and(scheduled_for.eq.${encodeURIComponent(after.at)},id.gt.${after.id}))` : '';
    const q = await svc(`presence_scheduled_publishes?status=eq.pending&scheduled_for=lte.${encodeURIComponent(nowIso)}${past}&select=id,site_id,snapshot_id,kind,summary,created_by,created_at,scheduled_for&order=scheduled_for.asc,id.asc&limit=100`);
    const page = (q.ok && Array.isArray(q.json)) ? q.json : [];
    for (const row of page) {
      if (tried >= limit) break;
      rows.push(row);
      after = { at: String(row.scheduled_for), id: String(row.id) };
      if (await runOneDue(row, nowIso, heldSite, results)) tried++;
    }
    if (page.length < 100) break;
  }
  const failures = results.filter((r) => !r.ok).length;
  if (failures > 0) await alertFailures('scheduled-publish', failures, results.length, results.filter((r) => !r.ok));
  return { ok: failures === 0, run_type: 'scheduled-publish', considered: rows.length, ran: results.length, failures, results };
}

/** One due row (builder item 733: runDuePublishes reads past the held ones). False when it waits unclaimed
 *  (its site is held) or someone else claimed it; true when it was tried. */
async function runOneDue(row: Record<string, any>, nowIso: string, heldSite: Map<string, boolean>, results: SiteRunResult[]): Promise<boolean> {
  {
    // Item 239: signed as the scheduler on behalf of whoever set the row (created_by), so the
    // publish record keeps who scheduled it; a sweep's own row ('scheduler:rewindow') has nobody
    const sysPrincipal: Principal = schedulerPrincipal('scheduled-publish', row.created_by);
    // Item 214: on a site whose publishing is locked, the row waits unclaimed and goes on the first
    // tick after the lock comes off (a lock that can't be read keeps it waiting too)
    const sid = String(row.site_id);
    if (!heldSite.has(sid)) heldSite.set(sid, !!(await lockStop(sid, 'staff')));
    if (heldSite.get(sid)) return false;
    // G10: while a Take offline's holding page is still on its way to the host, a publish would
    // race it, and runPipeline refuses (409 offline_in_progress), which would fail the row for
    // good. Like a lock, the row waits unclaimed and goes on the first tick after the host has
    // finished or given up on that page. An offline row needs no wait: the site is marked already.
    if (row.kind !== 'offline' && await holdingPageOnItsWay(String(row.site_id))) return false;
    // Builder item 246: the timed-section sweep's own re-send, queued before the site was taken
    // offline, waits too. It would go live over the holding page and bring the site back by itself.
    // Once the site is back, it goes and draws the sections as of then. A publish someone scheduled
    // still goes: that's an ordinary publish, and it brings the site back on purpose.
    if (String(row.created_by || '').startsWith('scheduler:rewindow') && await markedOffline(String(row.site_id))) return false;
    // claim it (pending → running-ish) so a concurrent cycle can't double-fire.
    // fired_at=is.null makes the claim ATOMIC: two overlapping ticks both match
    // status=pending, but only the first PATCH finds fired_at still null.
    const claim = await svc(`presence_scheduled_publishes?id=eq.${row.id}&status=eq.pending&fired_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ fired_at: nowIso }) });
    if (!claim.ok || !claim.json?.[0]) return false;   // someone else took it
    let ok = false, err = '';
    // review of PR 706: a staged launch's own time; what is live now is kept for its Roll back, and however the
    // time ends (sent, failed, set aside) the launch is told
    const launchPrev: string | null | undefined = row.kind === 'publish' && !isResend(row.created_by) ? await launchPrevSnapshot(String(row.id), String(row.site_id)) : undefined;
    try {
      const site = (await svc(`presence_sites?id=eq.${row.site_id}&select=${SITE_COLS}&limit=1`)).json?.[0];
      // G5 "unpublish at": a kind='offline' row carries no snapshot — it takes the
      // site offline via the SAME core the POST /site/offline route uses (G10).
      if (row.kind === 'offline') {
        if (!site) { err = 'site gone'; }
        else {
          const res = await takeSiteOffline(site as SiteRow, sysPrincipal);
          ok = res.ok;
          if (!res.ok) err = `${res.error}: ${res.message}`.slice(0, 200);
        }
        await svc(`presence_scheduled_publishes?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: ok ? 'done' : 'failed', last_error: err }) });
        results.push({ site_id: String(row.site_id), ok, steps: { offline: ok }, error: err || undefined });
        return true;
      }
      let snap = (await svc(`presence_snapshots?id=eq.${row.snapshot_id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization,draft_settings&limit=1`)).json?.[0];
      if (!snap) snap = (await svc(`presence_snapshots?id=eq.${row.snapshot_id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization&limit=1`)).json?.[0];   // before 0169
      // Phase EXP: a boundary-republish row (created_by sentinel) re-emits the CURRENT
      // live snapshot but with its render clock set to the FIRE time, so the pure
      // window filter re-evaluates and ONLY the time-gated sections flip — every other
      // byte is frozen in that snapshot (no unrelated draft edit can ride along).
      const isRewindow = isResend(row.created_by);
      // Builder item 249: a publish set for later holds the draft as it was when it was
      // scheduled. If a newer version went live since (a publish by hand, or another scheduled
      // one), sending it now would put the older site back over it. The row is set aside, and
      // whoever scheduled it is told. A scheduled revert is meant to be older, and the timed-
      // section re-send sends the live copy on purpose, so neither is checked.
      if (site && snap && row.kind === 'publish' && !isRewindow && await newerVersionLiveSince(String(row.site_id), String(row.created_at || ''), String(row.snapshot_id))) {
        await svc(`presence_scheduled_publishes?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'canceled', last_error: SKIPPED_NEWER_LIVE }) });
        await launchOutcome(String(row.id), false, null);
        if ((site as SiteRow).client_id) await raiseNotice({ siteId: String(row.site_id), clientId: String((site as SiteRow).client_id), kind: 'publish_failed', period: `sched:${row.id}`,
          headline: 'A scheduled publish was set aside', body: 'A newer version of your site went live after it was scheduled, so the older copy wasn’t sent. If you still want those changes, schedule them again from the publish panel.' }).catch(() => false);
        results.push({ site_id: String(row.site_id), ok: true, steps: { skipped: true } });
        return true;
      }
      if (!site || !snap) { err = 'site or snapshot gone'; }
      else {
        // Builder item 444: a held publish goes out drawn on today's clock (a special that ended
        // while it waited stays down, and the timed-section sweep reads the live version's clock as
        // its publish time, which is now true) and, for one the owner scheduled, with the blog posts
        // live today (a post that went out while it waited stays up). With posts changed, what goes
        // live is a version of its own, so Versions keeps exactly that.
        let content = snap.content, manifest = snap.media_manifest || [], ownSnapshot = false;
        if (row.kind === 'publish' && !isRewindow) ({ content, manifest, changed: ownSnapshot } = await asItGoesOut(String(row.site_id), content, manifest));
        const snapshot = { content, content_contract_version: snap.content_contract_version, template_slug: snap.template_slug, template_version: snap.template_version, created_at: nowIso, dev_customization: snap.dev_customization ?? null };
        const res = await runPipeline(site as SiteRow, sysPrincipal, row.kind === 'revert' ? 'restore' : 'publish', { snapshot, ...(ownSnapshot ? {} : { snapshotId: row.snapshot_id }), mediaManifest: manifest, ...(ownSnapshot && snap.draft_settings ? { draftSettings: snap.draft_settings } : {}) }, row.summary || 'Scheduled change', {});
        ok = res.status === 200;
        if (!ok) { try { err = (await res.clone().json())?.error || `status ${res.status}`; } catch { err = `status ${res.status}`; } }
      }
    } catch (e) { err = String(e).slice(0, 200); }
    await svc(`presence_scheduled_publishes?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: ok ? 'done' : 'failed', last_error: err }) });
    if (launchPrev !== undefined) await launchOutcome(String(row.id), ok, launchPrev, String(row.site_id));
    results.push({ site_id: String(row.site_id), ok, steps: { [row.kind]: ok }, error: err || undefined });
    return true;
  }
}

// Review of PR 706: the scheduler never told a staged launch how its time went, so it stayed "scheduled": Cancel and
// Ask for changes said it was going live, and Roll back wanted a launch marked as launched. When a launch's scheduled
// publish ends, the launch says so: launched (with what was live before, for Roll back), or back to approved when it
// didn't go out (it can be set for another time, sent back or canceled). Only a launch still marked scheduled changes.
// undefined: this row isn't a staged launch's time (or wasn't read); null: it is, with nothing live before.
async function launchPrevSnapshot(scheduledId: string, siteId: string): Promise<string | null | undefined> {
  const l = await svc(`presence_launches?scheduled_publish_id=eq.${scheduledId}&status=eq.scheduled&select=id&limit=1`).catch(() => null);
  if (!l || !l.ok || !Array.isArray(l.json) || !l.json[0]) return undefined;
  const live = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`).catch(() => null);
  return (live && live.ok && Array.isArray(live.json) && live.json[0]?.snapshot_id) || null;
}
async function launchOutcome(scheduledId: string, ok: boolean, prev: string | null, siteId?: string): Promise<void> {
  const nowIso = new Date().toISOString();
  let patch: Record<string, unknown> = { status: 'approved', scheduled_publish_id: null, updated_at: nowIso };
  if (ok) {
    const latest = siteId ? await svc(`presence_publishes?site_id=eq.${siteId}&select=id&order=created_at.desc&limit=1`).catch(() => null) : null;
    patch = { status: 'published', prev_snapshot_id: prev, published_publish_id: (latest && latest.ok && Array.isArray(latest.json) && latest.json[0]?.id) || null, updated_at: nowIso };
  }
  await svc(`presence_launches?scheduled_publish_id=eq.${scheduledId}&status=eq.scheduled`, { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => null);
}

// ── Phase EXP: auto-expiring content — the boundary-republish sweep ───────────
// A live site whose content carries a section with a show_from/show_until window
// goes stale on its own the instant a boundary passes: the live bytes were rendered
// at the last publish's clock, so a special that just expired (or a banner that just
// went live) wouldn't come down / go up until the next manual publish. This sweep
// detects that and enqueues a re-emit of the CURRENT LIVE snapshot through the SAME
// publish machinery (presence_scheduled_publishes + runDuePublishes). The row's
// created_by sentinel marks it a rewindow, so runDuePublishes re-renders that frozen
// snapshot at the FIRE time — ONLY the time-gated sections flip; every other byte is
// frozen in the snapshot, so no unrelated draft edit can ride along. Idempotent
// (skips a site already publishing or already enqueued) and best-effort (one site's
// failure never stops another). Reuses the ONE pipeline — no second publish path.
// Item 90 (Nov 8 2026): it read every live site's publish and whole snapshot every tick, to
// find the few with a timed section. Each site now carries next_window_at, the next instant
// one of its sections appears or comes down ('infinity' when none will; null when unknown,
// which every live publish sets). A tick reads only the sites whose instant has come or isn't
// known yet, works out the next one, and stores it. A site whose re-emit is needed but can't
// be queued yet keeps its passed instant, so the next tick tries again. Before migration 0142
// the column doesn't exist; the old scan of every live site runs instead.
export async function runWindowExpiries(limit = 40): Promise<{ ok: true; run_type: 'window_expiry'; scanned: number; enqueued: number; site_ids: string[] }> {
  const nowIso = new Date().toISOString();
  // Live sites only — a window can only be stale on a site that's actually published.
  // Builder item 246: and never one taken offline. A re-send would go live over its holding page
  // and bring the site back by itself. Bring back online, or any publish, resets next_window_at,
  // so the first tick after the site is back looks at it again.
  const cap = Math.max(1, Math.min(200, limit));
  const flagged = await svc(`presence_sites?status=eq.live&offline_at=is.null&or=(next_window_at.is.null,next_window_at.lte.${nowIso})&select=id&order=next_window_at.asc.nullsfirst&limit=${cap}`);
  const flags = flagged.ok;
  const sr = flags ? flagged : await svc(`presence_sites?status=eq.live&offline_at=is.null&select=id&order=last_published_at.asc.nullsfirst&limit=${cap}`);
  const sites = (sr.ok && Array.isArray(sr.json)) ? sr.json as Array<{ id: string }> : [];
  const setNext = async (siteId: string, at: string | null) => {
    if (!flags) return;
    await svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ next_window_at: at || 'infinity' }) }).catch(() => {});
  };
  let enqueued = 0; const siteIds: string[] = [];
  for (const s of sites) {
    try {
      // the current live publish → its snapshot content + the clock the live bytes were rendered at: runPipeline
      // (routes/publish.ts) draws the pages as it makes the publish record, so the record's created time is that clock, a
      // minute earlier in case the database's clock and the server's differ. Never when the host was done: pages drawn a
      // moment before midnight and up a moment after it kept what had ended (item 1007). Sent once more for nothing, the
      // files are the same and nothing goes to the host.
      const pub = (await svc(`presence_publishes?site_id=eq.${s.id}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id,created_at,completed_at&order=created_at.desc&limit=1`)).json?.[0];
      if (!pub?.snapshot_id) { await setNext(s.id, null); continue; }   // nothing live to re-emit until the next publish
      const drawn = Date.parse(String(pub.created_at || pub.completed_at || ''));
      if (!Number.isFinite(drawn)) { await setNext(s.id, null); continue; }
      const liveIso = new Date(drawn - 60_000).toISOString();
      const snap = (await svc(`presence_snapshots?id=eq.${pub.snapshot_id}&select=content&limit=1`)).json?.[0];
      const blocks = windowedBlocks(snap?.content?.settings, snap?.content?.locations);   // builder item 475: and each special date's end
      const tz = siteZone(snap?.content?.locations);   // builder item 851: a section's days, and an event's, are the business's own
      if (!blocksNeedRewindow(blocks, liveIso, nowIso, tz)) { await setNext(s.id, nextWindowBoundary(blocks, nowIso, tz)); continue; }
      // idempotent: don't stack a rewindow while a publish is in flight or one is
      // already queued for this site (that publish will carry the flip anyway).
      const inflight = (await svc(`presence_publishes?site_id=eq.${s.id}&status=in.(queued,deploying)&select=id&limit=1`)).json;
      if (Array.isArray(inflight) && inflight.length) continue;
      // Builder item 444: a publish waiting for another day held every re-send until then, so a
      // special that had ended stayed up. Only a re-send already queued, or a publish due within
      // the next tick (it goes on its own clock and carries the flip), holds it now.
      const pendingSched = (await svc(`presence_scheduled_publishes?site_id=eq.${s.id}&status=eq.pending&select=id,scheduled_for,created_by&limit=50`)).json;
      const holdUntil = Date.parse(nowIso) + HOLD_RESEND_MS;
      if (Array.isArray(pendingSched) && pendingSched.some((x: { scheduled_for?: string; created_by?: string }) => String(x.created_by || '').startsWith('scheduler:rewindow') || Date.parse(String(x.scheduled_for || '')) <= holdUntil)) continue;
      const ins = await svc('presence_scheduled_publishes', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ site_id: s.id, snapshot_id: pub.snapshot_id, kind: 'publish', scheduled_for: nowIso, status: 'pending', summary: 'A timed section went live or came down', created_by: 'scheduler:rewindow' }),
      });
      if (ins.ok && ins.json?.[0]?.id) { enqueued++; siteIds.push(s.id); }
    } catch { /* best-effort — the next tick retries this site */ }
  }
  return { ok: true, run_type: 'window_expiry', scanned: sites.length, enqueued, site_ids: siteIds };
}

// ── M5: reconcile STUCK publishes — the recovery process for publishes left
// in-flight (queued/deploying) past the in-request poll window. Reads Netlify's
// authoritative state per record and finalizes it (live/failed), or fails a
// publish interrupted before it ever deployed. NEVER re-deploys → idempotent,
// history-safe. Global (all sites), oldest first, bounded per tick. Reuses the
// SAME reconcileOnePublish the GET /publishes lazy path uses (no second impl).
export async function runReconcileStuckPublishes(limit = 50): Promise<{ ok: true; run_type: 'reconcile'; scanned: number; live: number; failed: number; abandoned: number; pending: number }> {
  const now = Date.now();
  const staleBefore = new Date(now - RECONCILE_STALE_MS).toISOString();
  const q = await svc(`presence_publishes?status=in.(queued,deploying)&created_at=lte.${encodeURIComponent(staleBefore)}&select=id,site_id,netlify_deploy_id,created_at,idempotency_key,snapshot_id,actor&order=created_at.asc&limit=${Math.max(1, Math.min(200, limit))}`);
  const rows: InflightPublish[] = Array.isArray(q.json) ? q.json : [];
  const tally = { ok: true as const, run_type: 'reconcile' as const, scanned: rows.length, live: 0, failed: 0, abandoned: 0, pending: 0 };
  for (const p of rows) {
    const r = await reconcileOnePublish(p, now);
    tally[r] += 1;
  }
  return tally;
}

// Run one site through the observation pipeline, isolated. Evidence gates the
// rest (judgment/recommendation/moments need a fresh evidence run); a failure
// anywhere is captured, never thrown.
export async function runSiteCycle(site: SiteRow, withCoach: boolean): Promise<SiteRunResult> {
  const steps: Record<string, boolean> = {};
  try {
    const ev = await runEvidence(site, 'schedule');
    steps.evidence = !!ev.ok;
    if (ev.ok) {
      const jd = await runJudgment(site); steps.judgment = !!jd.ok;
      if (jd.ok) {
        const rc = await runRecommendation(site); steps.recommendation = !!rc.ok;
        if (rc.ok) { const mo = await runMoments(site); steps.moments = !!mo.ok; }
      }
    }
    if (withCoach) { try { const co = await runGrowthCoach(site); steps.coach = !!co.ok; } catch { steps.coach = false; } }
    const ok = Object.values(steps).every(Boolean);
    return { site_id: site.id, ok, steps };
  } catch (e) {
    return { site_id: site.id, ok: false, steps, error: String((e as Error)?.message || e).slice(0, 300) };
  }
}

async function ledgerOpen(runType: string, siteId: string | null): Promise<string | null> {
  const r = await svc('presence_scheduled_runs', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ run_type: runType, site_id: siteId, status: 'running', started_at: new Date().toISOString(), attempts: 1 }),
  });
  return r.json?.[0]?.id || null;
}
async function ledgerClose(id: string | null, ok: boolean, result: unknown, error = ''): Promise<void> {
  if (!id) return;
  await svc(`presence_scheduled_runs?id=eq.${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: ok ? 'done' : 'failed', finished_at: new Date().toISOString(), result, last_error: error.slice(0, 500) }),
  });
}

// The main cycle: run each active site that is due a check, ledger each, alert on failures.
export async function runOperationsCycle(opts: { limit?: number; withCoach?: boolean; budgetMs?: number; clock?: () => number } = {}): Promise<CycleResult> {
  const withCoach = opts.withCoach ?? false;
  const limit = opts.limit ?? (withCoach ? COACH_LIMIT : CYCLE_LIMIT);
  const budget = withCoach ? Infinity : (opts.budgetMs ?? CYCLE_BUDGET_MS);
  const clock = opts.clock ?? (() => performance.now());
  const began = clock(), signals = shutdowns;
  const sites = await activeSites(limit, Date.now(), !withCoach);
  const results: SiteRunResult[] = [];
  let stopped: '' | 'time' | 'shutdown' = '';
  for (const site of sites) {
    // builder 793: start no new site once the runtime has said it is shutting down, or once this run's
    // time is used (it always starts one); the rest stay due for the next run
    if (shutdowns !== signals) { stopped = 'shutdown'; break; }
    if (results.length > 0 && clock() - began >= budget) { stopped = 'time'; break; }
    await stampCursor('presence_sites', 'id', [site.id], { last_observed_at: new Date().toISOString() });
    const runId = await ledgerOpen('cycle', site.id);
    const res = await runSiteCycle(site, withCoach);
    await ledgerClose(runId, res.ok, { steps: res.steps }, res.error || (res.ok ? '' : 'one or more steps failed'));
    // item 206: a check that failed doesn't wait a day for its next try
    if (!res.ok) await checkAgainInAnHour(site.id, Date.now());
    results.push(res);
  }
  const failures = results.filter((r) => !r.ok).length;
  if (failures > 0) await alertFailures('cycle', failures, results.length, results.filter((r) => !r.ok));
  return { ok: failures === 0, run_type: 'cycle', considered: sites.length, ran: results.length, failures, results, left: sites.length - results.length, stopped };
}

// Retry queue: pick up failed runs still under their attempt ceiling and re-run
// that site. Failure recovery without an operator.
export async function retryFailedRuns(limit = 20): Promise<CycleResult> {
  // PostgREST can't compare two columns, so fetch failed cycle runs and filter
  // attempts < max_attempts in code.
  const fr = await svc(`presence_scheduled_runs?status=eq.failed&run_type=eq.cycle&select=id,site_id,attempts,max_attempts&order=updated_at.asc&limit=${limit * 2}`);
  const rows = ((fr.ok && Array.isArray(fr.json)) ? fr.json : []).filter((r: any) => (r.attempts || 0) < (r.max_attempts || 3)).slice(0, limit);
  const results: SiteRunResult[] = [];
  for (const row of rows) {
    if (!row.site_id) continue;
    const sr = await svc(`presence_sites?id=eq.${row.site_id}&select=${SITE_COLS}&limit=1`);
    const site = sr.json?.[0] as SiteRow | undefined;
    if (!site) { await svc(`presence_scheduled_runs?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'skipped', last_error: 'site gone' }) }); continue; }
    await svc(`presence_scheduled_runs?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'running', attempts: (row.attempts || 1) + 1, started_at: new Date().toISOString() }) });
    const res = await runSiteCycle(site, false);
    await svc(`presence_scheduled_runs?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: res.ok ? 'done' : 'failed', finished_at: new Date().toISOString(), result: { steps: res.steps }, last_error: res.error || (res.ok ? '' : 'retry: steps failed') }) });
    results.push(res);
  }
  const failures = results.filter((r) => !r.ok).length;
  return { ok: failures === 0, run_type: 'retry', considered: rows.length, ran: results.length, failures, results };
}

// Operator alert — best-effort email; the failure is always in the ledger too.
// critical:true — this is OPERATIONAL mail to the platform operator about his
// own platform, not marketing. maySend suppresses non-critical mail for an
// opted-out address silently, so a single unsubscribe click would otherwise kill
// "your scheduled jobs are failing" with no signal anywhere. It still respects a
// bounce/complaint (account.ts:112-116) — a dead address stays dead.
export async function alertFailures(runType: string, failures: number, total: number, failed: SiteRunResult[]): Promise<void> {
  // Builder item 727 (Dec 13 review, L11 #8): the email went out every hour a site kept failing (up to 24 a
  // day for one broken site) and promised an automatic retry nothing runs (the retry task isn't scheduled,
  // supabase/ops/schedule-presence-cron.sql). Now each site is named once a day (fail-open: when the
  // count can't be read, it is named), and the words say what really happens next.
  // builder item 759: with no OPS_ALERT_EMAIL there is nobody to tell; say so in the log before the day's count is spent
  if (!OPS_ALERT_EMAIL) { console.warn('[scheduler] OPS_ALERT_EMAIL is not set, so no failure alert went out; the runs are in presence_scheduled_runs'); return; }
  const fresh: SiteRunResult[] = [];
  for (const f of failed) if (await rateAllow(`scheduler_alert:${runType}:${f.site_id}`, 1, 86_400).catch(() => true)) fresh.push(f);
  if (!fresh.length) return;
  const lines = fresh.slice(0, 20).map((f) => `• ${f.site_id}: ${f.error || Object.entries(f.steps).filter(([, v]) => !v).map(([k]) => k).join(', ') || 'failed'}`).join('<br>');
  const next = runType === 'cycle' ? 'Each of these sites is checked again within the hour.' : 'Each is recorded in presence_scheduled_runs.';
  await sendEmail(OPS_ALERT_EMAIL, `Studio OS: ${failures} of ${total} scheduled ${runType} runs failed`,
    `<p>The scheduled ${runType} had ${failures} ${failures === 1 ? 'failure' : 'failures'} of ${total}. ${next} This email names a site once a day; ${fresh.length === 1 ? 'this one is' : 'these are'} new today.</p><p>${lines}</p>`,
    undefined, { critical: true },
  ).catch(() => {});
}
