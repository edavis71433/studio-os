// ── Scheduled blog posts go out on time (builder list item 40) ──────────────
// A post scheduled for 9:00 has status 'scheduled' and published_at 9:00 (0181). Each
// 15-minute tick, before the scheduled publishes, this finds the posts whose time has
// come and puts them live on their own site through publishPostsOnly, the path Publish
// on a post uses. A 9:00 post is live by 9:15.
//
// A site whose publish is still going, or that can't publish just now, is left for the
// next tick. A site not live yet, offline or paused keeps the post published in its
// draft; it goes out with the next publish.
// Builder item 701 (Dec 13 review, 22 #5 and L11 #4): a post was marked published first and put back when its publish
// failed, but not when the host couldn't be reached, nor when it failed the publish later: the post read as published, was
// on no page, and was never tried again. Now it stays scheduled until it is on the site (lib/post_settle.ts), and a host
// that finishes later is followed up in lib/deploy_reconcile.ts. A site has one publish on its way at a time, and a post
// the live version already has isn't sent again, so two overlapping ticks can't both send one. After a failure the
// owner is told once, and the site is tried again an hour later: one try an hour, never a deploy every quarter hour.
import { svc } from '../lib/db.ts';
import { lazyRoutes } from '../lib/lazy.ts';   // builder item 761: the publish engine loads when a post is due
import { SITE_COLS, type SiteRow } from '../lib/site.ts';
const { liveStateOf, publishPostsOnly } = lazyRoutes(() => import('../lib/post_publish.ts'));
import { writeChangeEvent } from '../lib/provenance.ts';
const { runPipeline } = lazyRoutes(() => import('../routes/publish.ts'));
import { schedulerPrincipal } from '../lib/actor_kind.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { PostLine, PostPublishOutcome } from '../lib/post_publish.ts';

const rows = (r: { ok: boolean; json?: unknown }) => (r.ok && Array.isArray(r.json) ? r.json as any[] : []);
/** Builder item 701: after a failed publish, a site's scheduled posts are tried again this much later. */
export const RETRY_AFTER_MS = 60 * 60_000;
/** The run ledger's name for a scheduled post's failed try (presence_scheduled_runs.run_type). */
export const POST_RUN = 'scheduled_post';

/** The due posts, grouped by site, in the order they were due. Pure. */
export function groupDue(due: Array<{ id: string; site_id: string; title?: string; published_at?: string }>): Map<string, PostLine[]> {
  const by = new Map<string, PostLine[]>();
  for (const p of due) {
    if (!p?.id || !p?.site_id) continue;
    if (!by.has(p.site_id)) by.set(p.site_id, []);
    by.get(p.site_id)!.push({ id: p.id, title: String(p.title || ''), published_at: String(p.published_at || '') });
  }
  return by;
}

export interface DuePostsResult { ok: boolean; run_type: 'scheduled_posts'; due: number; published: number; live_sites: number; waiting_sites: number; failures: number; errors?: string[] }

export async function runDuePosts(limit = 25, deps: { run?: typeof runPipeline; now?: () => string } = {}): Promise<DuePostsResult> {
  const now = (deps.now || (() => new Date().toISOString()))();
  const run = deps.run || runPipeline;
  const out: DuePostsResult = { ok: true, run_type: 'scheduled_posts', due: 0, published: 0, live_sites: 0, waiting_sites: 0, failures: 0 };
  const q = await svc(`presence_posts?status=eq.scheduled&deleted_at=is.null&published_at=lte.${encodeURIComponent(now)}&select=id,site_id,title,published_at&order=published_at.asc&limit=${Math.max(1, Math.min(100, limit))}`);
  if (!q.ok) return { ...out, ok: false, failures: 1, errors: ['the posts set for later couldn’t be read'] };
  const due = rows(q);
  out.due = due.length;
  if (!due.length) return out;
  const settle = await import('../lib/post_settle.ts');
  // Item 239: a name the database's uuid columns accept. Who scheduled a post is already in the
  // change log (their own save set it to scheduled), so the send itself is the scheduler's alone.
  const system: Principal = schedulerPrincipal('scheduled-posts');
  const errors: string[] = [];
  const wrong = (siteId: string, why: unknown) => { out.failures++; errors.push(`${siteId}: ${String((why as Error)?.message || why)}`.slice(0, 200)); };
  for (const [siteId, posts] of groupDue(due)) {
    try {
      const siteQ = await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`);
      if (!siteQ.ok) throw new Error('the site couldn’t be read');
      const site = rows(siteQ)[0] as SiteRow | undefined;
      if (!site) continue;
      const state = await liveStateOf(site);
      if (!state.live && state.why === 'busy') { out.waiting_sites++; continue; }   // the next tick takes them
      const mark = async (which: PostLine[]) => {
        const n = await settle.markOn(site, which, system);
        if (n === null) wrong(siteId, 'the post couldn’t be marked published');   // the next tick marks it: the site has it, so it isn't sent again
        else out.published += n;
      };
      if (!state.live) { await mark(posts); continue; }   // not live, offline or paused: it goes out with the next publish
      // builder item 701: a publish that failed in the last hour is waited out before the next try. PR 702
      // review S6: also one that failed before the pipeline ran (the live copy unreadable, the design
      // missing), which leaves no publish row: this chore notes its own failed try in the run ledger
      const since = encodeURIComponent(new Date(Date.parse(now) - RETRY_AFTER_MS).toISOString());
      const [lately, tried] = await Promise.all([
        svc(`presence_publishes?site_id=eq.${siteId}&status=eq.failed&created_at=gte.${since}&select=id&limit=1`),
        svc(`presence_scheduled_runs?site_id=eq.${siteId}&run_type=eq.${POST_RUN}&status=eq.failed&created_at=gte.${since}&select=id&limit=1`),
      ]);
      if (!lately.ok || !tried.ok) { wrong(siteId, 'publishes unread'); continue; }
      if (rows(lately).length || rows(tried).length) { out.waiting_sites++; continue; }
      const summary = (sent: PostLine[]) => `Scheduled blog post${sent.length > 1 ? 's' : ''} ${sent.map((p) => `“${p.title.slice(0, 60)}”`).join(', ')} went live`;
      const res = await publishPostsOnly(site, system, { add: posts.map((p) => p.id), due: now }, summary, {}, run, settle.postOnKey())
        .catch((e): PostPublishOutcome => ({ done: 'failed', message: String((e as Error)?.message || e) }));
      const said = res.done === 'live' ? await settle.publishSaid(res.response) : res.done;
      if (res.done === 'live' || res.done === 'nothing') await mark(res.there);   // on the site already: only its mark was missing
      if (res.done === 'live' && said === 'live') { out.live_sites++; await mark(res.sent); }
      else if (said === 'failed') {
        const why = res.done === 'failed' ? res.message : res.done === 'live' ? `status ${res.response.status}` : '';
        wrong(siteId, why);
        await settle.tellNotOn(site, res.done === 'live' ? res.sent : posts);
        // the failed try noted, so the site waits out the hour (PR 702 review S6)
        await svc('presence_scheduled_runs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ run_type: POST_RUN, site_id: siteId, status: 'failed', attempts: 1, created_at: now, started_at: now, finished_at: new Date().toISOString(), last_error: why.slice(0, 500) }) }).catch(() => null);
      } else if (res.done !== 'nothing') out.waiting_sites++;   // on its way (lib/deploy_reconcile.ts finishes it), or it can't publish just now
    } catch (e) {
      wrong(siteId, e);
    }
  }
  if (errors.length) out.errors = errors;
  out.ok = out.failures === 0;
  return out;
}
