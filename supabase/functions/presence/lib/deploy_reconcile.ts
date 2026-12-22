// ── Deploy reconcile + robustness (Presence CMS Phase 1, M5) ─────────────────
// Recovery for in-flight publishes, the global concurrent-deploy ceiling, and
// the shared tunables. NO second pipeline, NO queue — this only READS Netlify's
// authoritative deploy state and finalizes the existing publish record. It never
// re-deploys, so it can run repeatedly (idempotent) from both the GET /publishes
// lazy path and the cron.
import { svc } from './db.ts';
import { deployState } from './netlify.ts';
import { postKeyKind } from './publish_guard.ts';
import { checkSoon } from './check_soon.ts';

// ── tunables (configurable; sensible defaults) ──
export const DEPLOY_POLL_MS = Number(Deno.env.get('DEPLOY_POLL_MS')) || 30_000;   // in-request poll bound (netlify.ts)
export const DEFAULT_DEPLOY_CEILING = 8;                                          // global simultaneous Netlify deploys
export const RECONCILE_STALE_MS = 90_000;      // in-flight this long past creation → reconcile it (past the 30s poll)
export const ABANDON_MS = 15 * 60_000;         // in-flight with NO deploy id this long → interrupted before deploy → fail
/** Builder item 733 (review Dec 13, L05 #9): a deploy the host never finishes (or a host that can't be asked)
 *  held the site's one-publish-at-a-time gate for good: "A publish is already in progress", with no way out.
 *  After an hour it is failed, whatever the host says, and the site can publish again. */
export const HOST_GIVE_UP_MS = 60 * 60_000;

// ── pure decision helpers (unit-testable) ──
export function deployCeiling(): number {
  const n = Number(Deno.env.get('MAX_CONCURRENT_DEPLOYS'));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DEPLOY_CEILING;
}
export function deployCeilingExceeded(deployingCount: number, ceiling: number): boolean {
  return deployingCount >= ceiling;
}
/** Map Netlify's deploy state to the terminal publish outcome. Pure. */
export function deployStateOutcome(state: string | null): 'live' | 'failed' | 'pending' {
  return state === 'ready' ? 'live' : state === 'error' ? 'failed' : 'pending';
}
export function ageMs(createdAt: string | null | undefined, nowMs: number): number {
  if (!createdAt) return 0;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) ? nowMs - t : 0;
}

// ── I/O: resolve ONE in-flight publish against Netlify's authoritative state.
//    Only reads state + finalizes the record — NEVER re-deploys. Idempotent. ──
export interface InflightPublish { id: string; site_id: string; netlify_deploy_id: string | null; created_at: string | null; idempotency_key?: string | null; snapshot_id?: string | null; actor?: string | null }

/** Builder item 701: a post's own publish ended here, after the request had answered: the post follows (lib/post_settle.ts). */
const postsFollow = async (p: InflightPublish, ended: 'live' | 'failed') => !postKeyKind(p.idempotency_key) || (await import('./post_settle.ts')).finishPosts(p, ended);

export async function reconcileOnePublish(p: InflightPublish, nowMs: number): Promise<'live' | 'failed' | 'pending' | 'abandoned'> {
  const nowIso = new Date(nowMs).toISOString();
  if (!p.netlify_deploy_id) {
    // never reached the deploy stage. If it's ancient, the publish was interrupted
    // before deploying — fail it so it stops holding the per-site one-in-flight gate.
    if (ageMs(p.created_at, nowMs) >= ABANDON_MS) {
      await svc(`presence_publishes?id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'failed', error_text: 'interrupted before deploy (reconciled)', completed_at: nowIso }) });
      await postsFollow(p, 'failed');
      return 'abandoned';
    }
    return 'pending';
  }
  const outcome = deployStateOutcome(await deployState(p.netlify_deploy_id));
  if (outcome === 'live') {
    // the post first, so nothing can be published between the two; not saved, it waits for the next look, for an hour at most
    if (!(await postsFollow(p, 'live')) && ageMs(p.created_at, nowMs) < HOST_GIVE_UP_MS) return 'pending';
    await svc(`presence_publishes?id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'live', completed_at: nowIso }) });
    await svc(`presence_sites?id=eq.${p.site_id}`, { method: 'PATCH', body: JSON.stringify({ status: 'live', last_published_at: nowIso }) });
    // builder item 740 (review of PR 720, M1): the booking services follow the version that just went live, as routes/publish.ts does
    await (await import('./one_services.ts')).followPublishedRow(p.site_id, p.id).catch(() => 0);
    // item 243: a deploy of real content going live is being online, as in routes/publish.ts.
    // A slow Bring back online (or a publish over the offline page) finishes here, and left the
    // site marked Offline for good. Best-effort: a database without 0111 never fails the above.
    await svc(`presence_sites?id=eq.${p.site_id}`, { method: 'PATCH', body: JSON.stringify({ offline_at: null }) }).catch(() => {});
    // item 90: the timed-section sweep works out the new snapshot's next instant (best-effort; see routes/publish.ts)
    await svc(`presence_sites?id=eq.${p.site_id}`, { method: 'PATCH', body: JSON.stringify({ next_window_at: null }) }).catch(() => {});
    await checkSoon(p.site_id);   // item 206: the next tick checks the health of what just went live
    // The OTHER door to "live" — an async deploy that finished after the request
    // returned. The checklist's "Site live" step must tick from both, or a slow
    // deploy silently costs the studio 10%. Same idempotent tick as routes/publish.ts;
    // dynamic import keeps this leaf module import-cycle-free. A FRESH tick
    // (true = the step just transitioned) also sends the client their "your
    // website is live" email — same send-once gate as routes/publish.ts, so
    // whichever door reaches "live" first sends it, and only that door.
    await import('./service_bridge.ts').then(async (m) => {
      const fresh = await m.tickChecklistForCustomerSite(String(p.site_id), 'site_live', 'publish-reconcile', 'system');
      if (fresh) await m.emailCustomerSiteLive(String(p.site_id));
    }).catch(() => false);
  } else if (outcome === 'failed') {
    await svc(`presence_publishes?id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'failed', error_text: 'deploy: netlify reported error (reconciled)', completed_at: nowIso }) });
    await postsFollow(p, 'failed');
  } else if (ageMs(p.created_at, nowMs) >= HOST_GIVE_UP_MS) {
    // builder item 733: still "building" (or unreadable) an hour on; only a row still in flight is failed
    await svc(`presence_publishes?id=eq.${p.id}&status=in.(queued,deploying)`, { method: 'PATCH', body: JSON.stringify({ status: 'failed', error_text: 'deploy: the host never finished it within an hour (reconciled)', completed_at: nowIso }) });
    await postsFollow(p, 'failed');
    return 'abandoned';
  }
  return outcome;
}

/** Per-site lazy reconcile — GET /publishes reuses this (ONE implementation). */
export async function reconcileSitePublishes(siteId: string): Promise<void> {
  const now = Date.now();
  const pend = await svc(`presence_publishes?site_id=eq.${siteId}&status=in.(queued,deploying)&select=id,site_id,netlify_deploy_id,created_at,idempotency_key,snapshot_id,actor`);
  for (const p of (Array.isArray(pend.json) ? pend.json : [])) await reconcileOnePublish(p as InflightPublish, now);
}
