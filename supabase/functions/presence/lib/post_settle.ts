// ── A post's own publish: the post changes once the site has (builder item 701) ─────────────
// Dec 13 review, F179 and F337 (root cause R8, marked done before it happens). A post set for later was marked published
// and then put live; one taken off the site was made a draft and then taken off. When that publish failed, or the host
// failed it minutes later, the post said one thing and the site another, and nothing was left to press or to run again.
// Now the site goes first and the post follows it here: when the publish answers that it is live, or, when the host takes
// longer than a request waits, when lib/deploy_reconcile.ts sees how it ended. Loaded when a post goes on or off.
import { mustRows, svc } from './db.ts';
import { schedulerPrincipal } from './actor_kind.ts';
import { clearNoticePrefix, noticeDayBucket, raiseNotice } from './notice.ts';
import { carries, type PostLine } from './post_publish.ts';
import { writeChangeEvent } from './provenance.ts';
import type { Principal } from '../../_shared/auth.ts';

type Site = { id: string; client_id?: string | null };

/** The key such a publish is kept under (publish_guard.ts postKeyKind): which post it takes off or puts on now, or that it
 *  sends the posts whose time has come, which its own version names. New for every try: a second is never the first. */
export const postOnKey = (): string => `post-on/${crypto.randomUUID()}`;
export const postOffKey = (postId: string): string => `post-off/${postId}/${crypto.randomUUID()}`;
export const postNowKey = (postId: string): string => `post-now/${postId}/${crypto.randomUUID()}`;

/** How a publish answered: 'live'; 'going', the host hasn't finished it; 'later', nothing was sent (another publish, a
 *  lock, a host at its limit) and the next try is as good; or 'failed'. */
export async function publishSaid(r: Response): Promise<'live' | 'going' | 'later' | 'failed'> {
  if (r.status === 409 || r.status === 503) return 'later';
  if (r.status !== 200) return 'failed';
  return (await r.clone().json().catch(() => null))?.data?.status === 'live' ? 'live' : 'going';
}

// ── what the owner is told, once ──
const named = (title: unknown) => `“${String(title || 'Your post').trim().slice(0, 80)}”`;
/** One line per post and the time it was set for, however many tries fail. */
export const postOnPeriod = (id: string, publishedAt: unknown): string => `post-on:${id}:${String(publishedAt || '')}`;
/** One line per post a day, however often the button is pressed. */
export const postOffPeriod = (id: string, nowMs: number): string => `post-off:${id}:${noticeDayBucket(nowMs)}`;

export async function tellNotOn(site: Site, posts: PostLine[]): Promise<void> {
  if (!site.client_id) return;
  for (const p of posts) {
    await raiseNotice({
      siteId: site.id, clientId: site.client_id, kind: 'publish_failed', period: postOnPeriod(p.id, p.published_at),
      headline: `${named(p.title)} isn’t on your site yet`,
      body: 'Its time came, but we couldn’t put it on your site. We try again about once an hour, and nothing else on your site changed. To send it yourself, open the post and choose Publish now instead.',
    });
  }
}
export async function tellNotOff(site: Site, post: { id: string; title?: unknown }): Promise<void> {
  if (!site.client_id) return;
  await raiseNotice({
    siteId: site.id, clientId: site.client_id, kind: 'publish_failed', period: postOffPeriod(post.id, Date.now()),
    headline: `${named(post.title)} is still on your site`,
    body: 'We couldn’t take it off, and nothing on your site changed. To try again, open the post and choose Take it off your site.',
  });
}
/** That line comes down: the post is on the site, or off it, or its owner has other plans for it. */
export async function notWaiting(site: Site, id: string, which: 'post-on' | 'post-off'): Promise<void> {
  if (site.client_id) await clearNoticePrefix(site.client_id, 'publish_failed', `${which}:${id}:`);
}

// ── what the post is, once the site has changed ──
// `began`: when the publish that put them on, or took it off, began. Its line in the history is dated just before that
// (lib/provenance.ts `before`). Left out where there was no publish: the change is in the draft, and waits for the next one.
/** These posts are on the site: published, each with its one line in the history. How many changed, or null when it
 *  couldn't be saved: the site has them all the same, and the next run marks them without sending them again. */
export async function markOn(site: Site, posts: PostLine[], by: Principal, began?: string | null): Promise<number | null> {
  if (!posts.length) return 0;
  const w = await svc(`presence_posts?site_id=eq.${site.id}&id=in.(${posts.map((p) => p.id).join(',')})&status=eq.scheduled&published_at=lte.${encodeURIComponent(new Date().toISOString())}&deleted_at=is.null`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'published' }),
  }).catch(() => null);
  if (!w?.ok || !Array.isArray(w.json)) return null;
  // lib/optimistic_lock.ts knows the scheduler's own change by these words
  for (const p of w.json) await writeChangeEvent({ siteId: site.id, entityType: 'post', entityId: String(p.id), action: 'update', summary: 'A scheduled blog post went out', principal: by, provenance: 'human', fields: ['status'], before: began });
  for (const p of posts) await notWaiting(site, p.id, 'post-on');
  return w.json.length;
}
/** This post is off the site: a draft again. It keeps its date, so publishing it again puts it back where it was. False
 *  when it couldn't be saved, tried twice: until it is, the next publish of everything would put it back on the site. */
export async function markOff(site: Site, id: string, by: Principal, began?: string | null): Promise<boolean> {
  let w: Awaited<ReturnType<typeof svc>> | null = null;
  for (let i = 0; i < 2 && !w?.ok; i++) {
    w = await svc(`presence_posts?id=eq.${id}&site_id=eq.${site.id}&status=eq.published&deleted_at=is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'draft' }),
    }).catch(() => null);
  }
  if (!w?.ok || !Array.isArray(w.json)) return false;
  if (w.json[0]) await writeChangeEvent({ siteId: site.id, entityType: 'post', entityId: id, action: 'update', summary: 'Took a blog post off the site', principal: by, provenance: 'human', fields: ['status'], before: began });
  await notWaiting(site, id, 'post-off');
  return true;
}

// ── the host finished, or gave up, after the request had answered ──
export interface EndedPublish { id: string; site_id: string; created_at: string | null; idempotency_key?: string | null; snapshot_id?: string | null; actor?: string | null }
/** 'live': the posts follow, before the publish itself reads as live, so nothing can be published between the two. False
 *  when that couldn't be saved: it is still on its way until the next look. 'failed': every post is as it was, or waits
 *  to be sent again, and the owner is told. */
export async function finishPosts(p: EndedPublish, ended: 'live' | 'failed'): Promise<boolean> {
  try {
    const site = mustRows<Site>(await svc(`presence_sites?id=eq.${p.site_id}&select=id,client_id&limit=1`), 'the site')[0];
    if (!site) return true;
    const [, kind, id] = /^post-(on|off|now)\/([0-9a-f-]{36})/.exec(String(p.idempotency_key || '')) || [];
    if (kind === 'off') {
      if (ended === 'live') return await markOff(site, id, schedulerPrincipal('post-off', p.actor), p.created_at);   // in the name of whoever pressed
      const post = mustRows(await svc(`presence_posts?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title&limit=1`), 'the post')[0];
      if (post) await tellNotOff(site, post);
      return true;
    }
    if (kind === 'now' && ended === 'live') { await notWaiting(site, id, 'post-on'); return true; }   // it was marked as it was sent
    const sentQ = await svc(`presence_snapshots?id=eq.${p.snapshot_id}&site_id=eq.${site.id}&select=content&limit=1`);
    const sent: PostLine[] = mustRows(sentQ, 'that version')[0]?.content?.posts || [];
    if (kind === 'now') {
      // Publish now, and the host failed it later: it isn't on the site, so it goes again by itself, like one whose time came
      const at = sent.find((x) => x.id === id)?.published_at;
      const w = at ? mustRows<PostLine>(await svc(`presence_posts?id=eq.${id}&site_id=eq.${site.id}&status=eq.published&published_at=eq.${encodeURIComponent(at)}&deleted_at=is.null`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'scheduled' }),
      }), 'the post') : [];
      if (w[0]) await writeChangeEvent({ siteId: site.id, entityType: 'post', entityId: id, action: 'update', summary: 'A blog post didn’t go live, so it’s set to go again', principal: schedulerPrincipal('post-now', p.actor), provenance: 'human', fields: ['status'] });
      await tellNotOn(site, w);
      return true;
    }
    const due = mustRows<PostLine>(await svc(`presence_posts?site_id=eq.${site.id}&status=eq.scheduled&deleted_at=is.null&published_at=lte.${encodeURIComponent(new Date().toISOString())}&select=id,title,published_at&limit=200`), 'the posts set for later');
    const its = due.filter((w) => carries(sent, w));
    if (ended === 'live') return (await markOn(site, its, schedulerPrincipal('scheduled-posts'), p.created_at)) !== null;
    await tellNotOn(site, its);
    return true;
  } catch (e) {
    console.error(`[posts] publish ${p.id} ended ${ended}, and its posts couldn't follow: ${String((e as Error)?.message || e)}`);
    return false;
  }
}
