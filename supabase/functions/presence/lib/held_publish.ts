// ── A publish set for later, as it will go out (builder items 249 and 444; review Dec 13, 01 #2) ──
// A publish set for later holds the draft as it was when it was scheduled: routes/commercial.ts
// keeps a copy then. At the set time the scheduler sends that copy drawn on that day's clock, with
// the blog posts live then (a post that went out while it waited stays up). The Versions page drew
// today's draft for it instead, said it "goes live from your draft as it is at that time", and its
// Compare set today's draft against the live site, so a typo fixed after scheduling showed as
// fixed in the picture of what goes live, and the copy with the typo went out. The scheduler
// (ops/scheduler.ts), the picture (routes/preview.ts) and Compare (routes/publish.ts) now all read
// the held copy through here, so the three can't disagree.
import { svc } from './db.ts';
import { forwardsInForce } from './forwards.ts';

type Manifest = Array<{ media_id?: string }>;

/** Builder item 963: a version with these updates in place of its own. One that wasn't at its address there takes it, so a
 *  forward left there gives way, as it does when an update goes out by itself (lib/post_publish.ts). Pure. */
export function withPosts(content: any, posts: any[]): any {
  const had = new Set((content?.posts || []).map((p: any) => `${p.id} ${p.slug}`));
  const came = posts.filter((p) => !had.has(`${p.id} ${p.slug}`)).map((p) => `/updates/${p.slug}/`);
  return { ...content, posts, ...(content?.redirects?.length ? { redirects: forwardsInForce(content.redirects, came) } : {}) };
}

/** The blog posts live now, and the photos they show, for a held publish to go out with. Null when
 *  nothing is live (the held copy's own posts go). */
export async function livePostsNow(siteId: string): Promise<{ posts: unknown[]; manifest: Manifest } | null> {
  const pub = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id&order=created_at.desc&limit=1`);
  const id = pub.ok && Array.isArray(pub.json) ? pub.json[0]?.snapshot_id : null;
  if (!id) return null;
  const q = await svc(`presence_snapshots?id=eq.${id}&site_id=eq.${siteId}&select=content,media_manifest&limit=1`);
  const row = q.ok && Array.isArray(q.json) ? q.json[0] : null;
  if (!row?.content) return null;
  return { posts: Array.isArray(row.content.posts) ? row.content.posts : [], manifest: Array.isArray(row.media_manifest) ? row.media_manifest : [] };
}

/** A held copy's content and photos as they go out now: with the blog posts live today. `changed`
 *  when those differ from the copy's own, so what goes live is a version of its own. */
export async function asItGoesOut(siteId: string, content: any, manifest: Manifest): Promise<{ content: any; manifest: Manifest; changed: boolean }> {
  const today = await livePostsNow(siteId);
  if (!today || JSON.stringify(today.posts) === JSON.stringify(content?.posts || [])) return { content, manifest, changed: false };
  const ids = new Set(manifest.map((m) => String(m?.media_id || '').toLowerCase()));
  return {
    content: withPosts(content, today.posts),
    manifest: [...manifest, ...today.manifest.filter((m) => m && m.media_id && !ids.has(String(m.media_id).toLowerCase()))],
    changed: true,
  };
}

/** Builder item 249: did a version other than this row's go live after the row was made?
 *  Builder item 444: a version that only put a blog post on or off the live site (a post going out
 *  by itself, or Publish on a post), or sent the live site again for a timed section, isn't a newer
 *  site: it put the same site back live with only its posts or its clock moved. Counting it set the
 *  owner's scheduled publish aside, so Friday's new prices never went live. */
// Review Dec 13 (01 #3): with `strict`, a read that fails throws rather than reading as an answer,
// so Versions and the box after a publish say only what is known (GET /schedule's set_aside). The
// scheduler's own call is unchanged.
export async function newerVersionLiveSince(siteId: string, since: string, snapshotId: string, o: { strict?: boolean } = {}): Promise<boolean> {
  if (!since) return false;
  const r = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&created_at=gt.${encodeURIComponent(since)}&snapshot_id=neq.${snapshotId}&select=id,snapshot_id,created_at&order=created_at.asc&limit=20`);
  if (o.strict && (!r.ok || !Array.isArray(r.json))) throw new Error('newerVersionLiveSince: the live versions could not be read');
  const rows = r.ok && Array.isArray(r.json) ? r.json as Array<{ snapshot_id: string | null; created_at: string }> : [];
  for (const p of rows) if (!(await onlyPostsOrClock(siteId, p, !!o.strict))) return true;
  return false;
}
/** Is the live version `p` the one before it with only its blog posts, or its clock, moved? */
async function onlyPostsOrClock(siteId: string, p: { snapshot_id: string | null; created_at: string }, strict = false): Promise<boolean> {
  if (!p.snapshot_id) return false;
  const prev = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&created_at=lt.${encodeURIComponent(p.created_at)}&snapshot_id=not.is.null&select=snapshot_id&order=created_at.desc&limit=1`);
  if (strict && (!prev.ok || !Array.isArray(prev.json))) throw new Error('onlyPostsOrClock: the version before could not be read');
  const before = prev.ok && Array.isArray(prev.json) ? prev.json[0]?.snapshot_id : null;
  if (!before) return false;                     // the first version live is a site of its own
  if (before === p.snapshot_id) return true;     // the same version sent again: a timed section's re-send
  const q = await svc(`presence_snapshots?site_id=eq.${siteId}&id=in.(${p.snapshot_id},${before})&select=id,content`);
  if (strict && (!q.ok || !Array.isArray(q.json))) throw new Error('onlyPostsOrClock: the two versions could not be read');
  const by = new Map((q.ok && Array.isArray(q.json) ? q.json : []).map((x: { id: string; content: unknown }) => [x.id, x.content]));
  if (!by.has(p.snapshot_id) || !by.has(before)) return false;   // can't tell: it counts, as before
  const now = by.get(p.snapshot_id) as any;
  return sameSiteBesidesPosts(now, withPosts(by.get(before), now?.posts || []));
}
/** Two versions' content with the blog posts left out, compared key by key. Pure. */
export function sameSiteBesidesPosts(a: unknown, b: unknown): boolean {
  const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
  const strip = (c: unknown) => { const { posts: _p, ...rest } = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>; return JSON.stringify(canon(rest)); };
  return strip(a) === strip(b);
}

/** The timed-section sweep's own rows re-send the live copy; they are not anyone's publish. */
export const isResend = (createdBy: unknown): boolean => String(createdBy || '').startsWith('scheduler:rewindow');

export type HeldCopy =
  | { ok: true; scheduled_for: string; created_at: string; snapshot: { content: any; content_contract_version: any; template_slug: string; template_version: any; created_at: string; dev_customization: any }; mediaManifest: Manifest }
  | { ok: false; status: number; error: string; message: string };

/** A publish of this site that is waiting for its time, as it will go out then: the copy kept when
 *  it was set, drawn on its own day's clock, with today's blog posts. A read that fails says so; it
 *  is never taken for "not waiting". */
export async function heldPublish(siteId: string, id: string): Promise<HeldCopy> {
  const q = await svc(`presence_scheduled_publishes?id=eq.${id}&site_id=eq.${siteId}&kind=eq.publish&status=eq.pending&select=snapshot_id,scheduled_for,created_at,created_by&limit=1`);
  if (!q.ok || !Array.isArray(q.json)) return { ok: false, status: 502, error: 'read_failed', message: 'That waiting publish couldn’t be read just now. Try again in a moment.' };
  const row = q.json[0];
  if (!row?.snapshot_id) return { ok: false, status: 404, error: 'not_waiting', message: 'That publish isn’t waiting any more.' };
  const s = await svc(`presence_snapshots?id=eq.${row.snapshot_id}&site_id=eq.${siteId}&select=content,media_manifest,content_contract_version,template_slug,template_version,dev_customization&limit=1`);
  if (!s.ok || !Array.isArray(s.json)) return { ok: false, status: 502, error: 'read_failed', message: 'That waiting publish couldn’t be read just now. Try again in a moment.' };
  const snap = s.json[0];
  if (!snap?.content) return { ok: false, status: 410, error: 'not_restorable', message: 'The copy kept for that publish is no longer here.' };
  let content = snap.content, manifest: Manifest = Array.isArray(snap.media_manifest) ? snap.media_manifest : [];
  if (!isResend(row.created_by)) ({ content, manifest } = await asItGoesOut(siteId, content, manifest));
  const when = String(row.scheduled_for || '');
  // drawn as of the set time, as the scheduler draws it then; a time already past is drawn as of now
  const clock = Date.parse(when) > Date.now() ? new Date(Date.parse(when)).toISOString() : new Date().toISOString();
  return {
    ok: true, scheduled_for: when, created_at: String(row.created_at || ''),
    snapshot: { content, content_contract_version: snap.content_contract_version, template_slug: snap.template_slug, template_version: snap.template_version, created_at: clock, dev_customization: snap.dev_customization ?? null },
    mediaManifest: manifest,
  };
}
