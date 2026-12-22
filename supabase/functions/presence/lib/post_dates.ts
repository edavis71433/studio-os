// ── When a blog post was changed, for Google (builder item 773) ──────────────
// A post's page tells Google the day it was published. Once its title, its words, its summary or its
// picture differ from the ones that are live, it also says when that change went live, and keeps saying so
// until the next one. Publishing the site for any other reason moves nothing, and neither does a post saved
// again as it was. The date stays with the post in the version kept: an undo brings back the very same page,
// and a publish set for later takes the live posts with theirs. (A row's own updated_at can't say this: a
// restore, an import and a publish all move it.)
// Loaded when a version is made (routes/publish.ts runPipeline), not at every wake.
import { svc } from './db.ts';
import type { MediaRef, SnapshotContent } from './render_types.ts';

type Post = SnapshotContent['posts'][number];

/** Which photo it is, whatever sizes a design shows it in and whatever its description says. */
const photo = (m?: MediaRef | null): string => /\/img\/([^-./]+)/.exec(Object.values(m?.variants || {})[0] || m?.original || '')?.[1] || '';
const words = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim();
const asItReads = (p: Post): string => JSON.stringify([words(p.title), words(p.body_md), words(p.excerpt), photo(p.hero)]);

/** The posts that are live now, by id; empty when nothing has been published yet. */
export async function livePosts(siteId: string): Promise<Map<string, Post>> {
  const pub = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id&order=created_at.desc&limit=1`);
  if (!pub.ok || !Array.isArray(pub.json)) throw new Error(`the live version: ${pub.status}`);
  const id = pub.json[0]?.snapshot_id;
  if (!id) return new Map();
  const snap = await svc(`presence_snapshots?id=eq.${id}&site_id=eq.${siteId}&select=posts:content->posts&limit=1`);
  if (!snap.ok || !Array.isArray(snap.json)) throw new Error(`its posts: ${snap.status}`);
  return new Map(((snap.json[0]?.posts || []) as Post[]).map((p) => [p.id, p]));
}

/** Gives each post of a version about to be kept the moment it was last changed: now when it reads differently
 *  from the one that is live, the date that one has when it doesn't, and none when it is new. When what is live
 *  can't be read no post claims a date, and the publish goes on. */
export async function datePosts(siteId: string, content: SnapshotContent): Promise<void> {
  if (!content.posts?.length) return;
  const live = await livePosts(siteId).catch((e) => { console.error('presence: posts go out without their changed dates', String(e).slice(0, 160)); return null; });
  const now = new Date().toISOString();
  content.posts = content.posts.map(({ changed_at: _, ...p }) => {
    const was = live?.get(p.id), at = !was ? undefined : asItReads(was) === asItReads(p) ? was.changed_at : now;
    return at ? { ...p, changed_at: at } : p;
  });
}
