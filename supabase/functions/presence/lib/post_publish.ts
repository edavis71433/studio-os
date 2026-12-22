// ── One blog post on or off the live site, on its own (builder list item 40) ──
// Publish on a post, and a scheduled post when its time comes, put that post live
// in about a minute WITHOUT the rest of the draft: the live site is drawn again from
// what is live now, with this post added (or taken off). A half-done page in the
// draft never goes out with a post. It is the ONE publish pipeline (runPipeline):
// a new version in Versions, the same failure notice, the same history.
//
// Only a site that is live gets this. A site not live yet, taken offline, paused or
// archived keeps the post in its draft, and it goes out with the next publish.
//
// The post's snapshot entry is built by serializer.ts postEntry, the shape a full
// publish writes, so the changes list never shows a post as changed when it isn't.
import { mustRows, svc } from './db.ts';
import { getTemplate } from './render.ts';
import { blogListsOf, mediaResolver, postEntry, type MediaManifestEntry, type MediaRow } from './serializer.ts';
import { postImageIds } from './blog.ts';
import { PUBLISH_BLOCKED_STATES } from './lifecycle.ts';
import { forwardsInForce } from './forwards.ts';
import type { Snapshot, SnapshotContent } from './render_types.ts';
import type { SiteRow } from './site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: { ok: boolean; json?: unknown }) => (r.ok && Array.isArray(r.json) ? r.json as any[] : []);
const MEDIA_COLS = 'id,storage_path,alt_text,mime,width,height,focal_x,focal_y';

export type LiveState = { live: true; snapshotId: string; began: string } | { live: false; why: 'not_live' | 'offline' | 'blocked' | 'busy' };

/** Can one post go live on its own right now? The live version to build on, and when its publish began, or why not. */
export async function liveStateOf(site: SiteRow): Promise<LiveState> {
  if (PUBLISH_BLOCKED_STATES.includes(site.status) || site.status === 'paused') return { live: false, why: 'blocked' };
  if (site.status !== 'live' || !site.netlify_site_id) return { live: false, why: 'not_live' };
  const [pub, off, inflight] = await Promise.all([
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id,created_at&order=created_at.desc&limit=1`),
    svc(`presence_sites?id=eq.${site.id}&select=offline_at&limit=1`),
    svc(`presence_publishes?site_id=eq.${site.id}&status=in.(queued,deploying)&select=id&limit=1`),
  ]);
  // builder item 701: a read that failed stops here. It counted as "not live yet", and a post whose time had come was
  // marked published on a site it never reached
  const now = mustRows(pub, 'the live version')[0];
  if (!now?.snapshot_id) return { live: false, why: 'not_live' };
  // a site behind its "temporarily offline" page stays there: any publish would lift it
  if (mustRows(off, 'whether the site is offline')[0]?.offline_at) return { live: false, why: 'offline' };
  if (mustRows(inflight, 'the publishes on their way').length) return { live: false, why: 'busy' };
  return { live: true, snapshotId: String(now.snapshot_id), began: now.created_at };
}

/** The live content with `add` posts put in (replacing any copy of them) and `remove`
 *  taken out, newest first like a full publish. Pure. */
export function mergePosts(live: SnapshotContent['posts'], add: SnapshotContent['posts'], remove: string[]): SnapshotContent['posts'] {
  const gone = new Set([...remove, ...add.map((p) => p.id)]);
  const out = [...(live || []).filter((p) => !gone.has(p.id)), ...add];
  return out.sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));
}

/** The live media manifest with `extra` added, one entry per photo. Pure. */
export function mergeManifest(live: MediaManifestEntry[], extra: MediaManifestEntry[]): MediaManifestEntry[] {
  const by = new Map<string, MediaManifestEntry>();
  for (const e of [...(live || []), ...extra]) if (e && e.media_id && !by.has(String(e.media_id).toLowerCase())) by.set(String(e.media_id).toLowerCase(), e);
  return [...by.values()];
}

/** One post, as a line about it needs it. */
export interface PostLine { id: string; title: string; published_at: string }
/** Does this version have the post, as it goes out at that time? A post set for another time since is another send. Pure. */
export function carries(posts: Array<{ id: string; published_at?: unknown }> | null | undefined, p: { id: string; published_at?: unknown }): boolean {
  return (Array.isArray(posts) ? posts : []).some((x) => x.id === p.id && Date.parse(String(x.published_at)) === Date.parse(String(p.published_at)));
}

/** Everything a post-only publish needs, read once: the live version, the posts as they
 *  are in the draft (`due`: those still set for a time that has come by then), the blog's lists, and the photos those
 *  posts show. A post, a list or a photo that can't be read stops it: it isn't sent without (builder item 701). */
async function readPieces(site: SiteRow, snapshotId: string, addIds: string[], due?: string) {
  const snapQ = await svc(`presence_snapshots?id=eq.${snapshotId}&site_id=eq.${site.id}&select=content,media_manifest,content_contract_version,template_slug,template_version,dev_customization,draft_settings&limit=1`);
  let snap = rows(snapQ)[0];
  if (!snap && !snapQ.ok) snap = rows(await svc(`presence_snapshots?id=eq.${snapshotId}&site_id=eq.${site.id}&select=content,media_manifest,content_contract_version,template_slug,template_version,dev_customization&limit=1`))[0];   // before 0169
  if (!snap?.content) return null;
  const none = Promise.resolve({ ok: true, json: [] });
  const [postsQ, setQ] = await Promise.all([
    addIds.length ? svc(`presence_posts?site_id=eq.${site.id}&id=in.(${addIds.join(',')})&deleted_at=is.null&${due ? `status=eq.scheduled&published_at=lte.${encodeURIComponent(due)}` : 'status=eq.published'}&select=*`) : none,
    addIds.length ? svc(`presence_settings?site_id=eq.${site.id}&select=post_categories,post_authors&limit=1`) : none,
  ]);
  const posts = mustRows(postsQ, 'the post');
  const lists = blogListsOf(mustRows(setQ, 'the blog’s categories and authors')[0]);
  const want = new Set<string>();
  for (const p of posts) {
    if (p.hero_media_id) want.add(String(p.hero_media_id).toLowerCase());
    for (const id of postImageIds(p.body_md)) want.add(id);
    const au = lists.authors.find((a) => a.id === String(p.author ?? ''));
    if (au?.photo_media_id) want.add(au.photo_media_id);
  }
  const media = want.size ? mustRows<MediaRow>(await svc(`presence_media?site_id=eq.${site.id}&id=in.(${[...want].join(',')})&deleted_at=is.null&select=${MEDIA_COLS}`), 'the post’s photos') : [];
  return { snap, posts, lists, media };
}

/** Two times, for the dates of the posts' lines in the history (lib/provenance.ts `before`). `began`: when this publish began.
 *  `was`: when the one that made the version live before it did, for the posts that are on the site, or off it, already. Which
 *  publish did that isn't known for certain, but the live version shows it, so nothing waits because of them. */
export type PostPublishOutcome =
  | { done: 'live'; response: Response; sent: PostLine[]; there: PostLine[]; began: string; was: string }   // `there`: on the site already, so not sent again
  | { done: 'nothing'; there: PostLine[]; was: string }   // and nothing to send, or the one to take off is off already
  | { done: 'draft_only'; why: 'not_live' | 'offline' | 'blocked' | 'busy' }
  | { done: 'failed'; message: string };

/** Put `add` posts live and take `remove` posts off, without the rest of the draft. With `due`, the posts to add are
 *  still set for later, and only those whose time has come by then go (builder item 701: they are marked once live).
 *  `run` is routes/publish.ts runPipeline (passed in, so this file never imports a route); `key` is what the publish is
 *  kept under, so a host that finishes late can still finish the post (lib/post_settle.ts). */
export async function publishPostsOnly(
  site: SiteRow, principal: Principal, change: { add?: string[]; remove?: string[]; due?: string }, summary: string | ((sent: PostLine[]) => string), cors: Record<string, string>,
  run: (site: SiteRow, principal: Principal, kind: 'publish', arg: { snapshot: Snapshot; mediaManifest: any[]; draftSettings?: Record<string, unknown> }, summary: string, cors: Record<string, string>, idempotencyKey?: string) => Promise<Response>, key?: string,
): Promise<PostPublishOutcome> {
  const state = await liveStateOf(site);
  if (!state.live) return { done: 'draft_only', why: state.why };
  const addIds = (change.add || []).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const pieces = await readPieces(site, state.snapshotId, addIds, change.due);
  if (!pieces) return { done: 'failed', message: 'We couldn’t read what’s live just now. Nothing changed. Try again in a moment.' };
  // builder item 701: a post set for later that is on the site already (it went live, and marking it failed) isn't sent
  // twice, and with nothing to put on or take off nothing is published
  const lines = (l: any[]): PostLine[] => l.map((p) => ({ id: String(p.id), title: String(p.title || ''), published_at: String(p.published_at || '') }));
  const isThere = (p: any) => !!change.due && carries(pieces.snap.content.posts, p);
  const sending = pieces.posts.filter((p) => !isThere(p)), there = lines(pieces.posts.filter(isThere));
  const off = (change.remove || []).filter((id) => (pieces.snap.content.posts || []).some((p: { id?: string }) => p?.id === id));
  if (!sending.length && !off.length) return { done: 'nothing', there, was: state.began };
  const t = getTemplate(pieces.snap.template_slug, pieces.snap.template_version);
  if (!t) return { done: 'failed', message: 'This site’s design isn’t available. Nothing changed.' };
  const { ref, used } = mediaResolver(pieces.media, t.manifest);
  const entries = sending.map((p) => postEntry(p, pieces.lists, ref));
  const content = { ...pieces.snap.content, posts: mergePosts(pieces.snap.content.posts, entries, change.remove || []) } as SnapshotContent;
  // builder item 963: an update that wasn't at this address on the live site takes it, so a forward left there gives way
  const had = new Set((pieces.snap.content.posts || []).map((p: { id: string; slug: string }) => `${p.id} ${p.slug}`));
  if (content.redirects?.length) content.redirects = forwardsInForce(content.redirects, entries.filter((p) => !had.has(`${p.id} ${p.slug}`)).map((p) => `/updates/${p.slug}/`));
  const snapshot: Snapshot = {
    content, content_contract_version: pieces.snap.content_contract_version,
    template_slug: pieces.snap.template_slug, template_version: pieces.snap.template_version,
    created_at: new Date().toISOString(),
    ...(pieces.snap.dev_customization ? { dev_customization: pieces.snap.dev_customization } : {}),
  } as Snapshot;
  const mediaManifest = mergeManifest(pieces.snap.media_manifest || [], used());
  const asked = new Date().toISOString();
  const response = await run(site, principal, 'publish', { snapshot, mediaManifest, ...(pieces.snap.draft_settings ? { draftSettings: pieces.snap.draft_settings } : {}) }, typeof summary === 'function' ? summary(lines(sending)) : summary, cors, key);
  // its own created_at, found by its key. When that can't be read, the moment it was asked for: a line dated a little early
  // says nothing untrue, and one dated a little late says a change waits that doesn't
  const made = key ? await svc(`presence_publishes?site_id=eq.${site.id}&idempotency_key=eq.${encodeURIComponent(key)}&select=created_at&limit=1`).catch(() => null) : null;
  return { done: 'live', response, sent: lines(sending), there, began: (made && rows(made)[0]?.created_at) || asked, was: state.began };
}
