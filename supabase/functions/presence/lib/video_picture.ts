// ── Builder item 290: the video's own picture ─────────────────────────────────
// A YouTube or Vimeo video with no cover the owner chose shows the video's own picture. A visitor's
// browser never asks YouTube or Vimeo for it: it is copied into the site's Files when the section is
// saved, and the page shows that copy. Loaded only by a save that holds such a video (routes/content.ts,
// routes/content_library.ts), so it adds nothing to the server's start.
//
// Only the server says which picture that is (`thumb`: the video it is of, and the picture in Files). What
// a save carries there is looked up again, so nobody can put another picture in by hand, on a section the
// studio locked least of all (lib/section_lock.ts leaves `thumb` out of what it compares).
//
// Three addresses are asked and no others, each through the address guard, with no redirect followed and
// every ask of one save, and the storing of what comes back, inside one time limit: i.ytimg.com (YouTube's pictures), vimeo.com/api/oembed.json
// (which says where a Vimeo video's picture is) and i.vimeocdn.com (Vimeo's pictures). When a picture can't
// be had the save goes ahead without it, the page shows its "Watch" button as it always did, and that video
// isn't asked for again for ten minutes.
import { guardedFetch } from '../../_shared/tools/url_guard.ts';
import { svc } from './db.ts';
import { importImage } from './media.ts';
import { pastedAddress, playableVideo } from './outside_tools.ts';
import type { PlayableVideo } from './outside_tools.ts';
import { imageSizeOf } from './stock/image_size.ts';
import { UUID_LOWER_RE } from './uuid.ts';

/** The time one save may spend asking for pictures, all of them together. */
export const PICTURE_MS = 5_000;
/** The most new videos one save brings a picture for; the next save brings the rest. */
export const AT_ONCE = 4;
const PICTURE_BYTES = 3 * 1024 * 1024;
const WAIT_MS = 10 * 60_000;
/** The folder they are kept under in Files. */
export const PICTURE_FOLDER = 'Video covers';
const UA = 'StudioOS/1.0';
const PICTURE_HOSTS = new Set(['i.ytimg.com', 'i.vimeocdn.com']);
const TAKES = new Set(['image/jpeg', 'image/png', 'image/webp']);

type Obj = Record<string, unknown>;
interface Spot { block: Obj; key: string; video: PlayableVideo; name: string }

/** Every video in what is being saved (a section, a block of a Blocks section, a column) that plays in the
 *  page and has no cover of the owner's own. One with a cover, or whose link plays nowhere, keeps no `thumb`. */
function coverless(v: unknown, out: Spot[] = [], depth = 0): Spot[] {
  if (depth > 14 || v === null || typeof v !== 'object') return out;
  if (Array.isArray(v)) { for (const x of v) coverless(x, out, depth + 1); return out; }
  const b = v as Obj;
  if ((b.type === 'video' || b.kind === 'video') && typeof b.url === 'string') {
    const video = UUID_LOWER_RE.test(String(b.poster_id ?? '').toLowerCase()) ? null : playableVideo(pastedAddress(b.url));
    if (video) out.push({ block: b, key: video.key, video, name: String(b.caption || b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) });
    else delete b.thumb;
    return out;
  }
  for (const x of Object.values(b)) coverless(x, out, depth + 1);
  return out;
}

/** One ask inside the time left (the guard's own look at the name included), or null when it isn't a plain yes. */
async function ask(url: string, accept: string, until: AbortSignal): Promise<Response | null> {
  until.throwIfAborted();
  const late = new Promise<never>((_, no) => until.addEventListener('abort', () => no(until.reason), { once: true }));
  const r = await Promise.race([guardedFetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: until }, { follow: false }), late]);
  if (r.ok) return r;
  await r.body?.cancel().catch(() => {});
  return null;
}

/** An answer's bytes, or null once they pass `max`. */
async function upTo(r: Response, max: number): Promise<Uint8Array | null> {
  if (Number(r.headers.get('content-length') || 0) > max) { await r.body?.cancel().catch(() => {}); return null; }
  const parts: Uint8Array[] = []; let total = 0;
  for await (const p of r.body ?? []) { total += p.length; if (total > max) return null; parts.push(p); }
  const out = new Uint8Array(total); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Where a video's picture may be, best first. A Short's own upright one comes before the wide ones, which show
 *  it between bars. */
async function whereIs(v: PlayableVideo, until: AbortSignal): Promise<string[]> {
  const which = v.key.slice(v.key.indexOf(':') + 1);
  if (v.name === 'YouTube') return [...(v.tall ? ['oardefault'] : []), 'maxresdefault', 'hq720', 'sddefault', 'hqdefault'].map((n) => `https://i.ytimg.com/vi/${which}/${n}.jpg`);
  const r = await ask(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${which}`)}&width=1280`, 'application/json', until);
  const said = r ? await upTo(r, 100_000) : null;
  const at = said ? JSON.parse(new TextDecoder().decode(said))?.thumbnail_url : null;
  return typeof at === 'string' ? [at] : [];
}

async function bring(siteId: string, spot: Spot, until: AbortSignal): Promise<string | null> {
  const from = spot.video.name;
  for (const src of await whereIs(spot.video, until)) {
    const u = new URL(src);
    if (u.protocol !== 'https:' || u.port || u.username || !PICTURE_HOSTS.has(u.hostname)) continue;
    const r = await ask(u.href, 'image/jpeg, image/png;q=0.9', until);
    const mime = String(r?.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r || !TAKES.has(mime)) { await r?.body?.cancel().catch(() => {}); continue; }
    const bytes = await upTo(r, PICTURE_BYTES), size = bytes && imageSizeOf(bytes);
    if (!bytes || !size || size.width < 320) continue;   // a stand-in for a picture it doesn't have is 120 wide
    const alt = spot.name ? `Cover of the video “${spot.name}”` : `Cover of a ${from} video`;
    const saved = await importImage(siteId, bytes, mime, alt, { ...size, collection: PICTURE_FOLDER, metadata: { source: from.toLowerCase(), video: spot.key }, until });
    return 'error' in saved ? null : String(saved.media_id || '') || null;
  }
  return null;
}

/** The pictures these videos already show here, for ones no picture in Files says it is of: a site or a page copied from another
 *  brings its pictures without that note, and a note can fail to save. The site's own draft and saved sections still say which
 *  picture each video shows, and only the server writes that there, so it is kept, and noted again. What a save coming in says
 *  is no proof, and isn't looked at. */
async function shownHere(siteId: string, keys: string[]): Promise<Map<string, string>> {
  const [draft, saved] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=blocks,pages&limit=1`),
    svc(`presence_content_library?site_id=eq.${siteId}&select=payload&limit=100`),
  ]);
  const shows = new Map<string, string>(), out = new Map<string, string>();   // the picture → the video it is of, and back
  for (const x of coverless([draft.json, saved.json])) {
    const t = x.block.thumb as { of?: unknown; id?: unknown } | undefined, id = String(t?.id ?? '').toLowerCase();
    if (t?.of === x.key && keys.includes(x.key) && UUID_LOWER_RE.test(id)) shows.set(id, x.key);
  }
  if (!shows.size) return out;
  const r = await svc(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&id=in.(${[...shows.keys()].slice(0, 120).join(',')})&select=id,collection,metadata`);
  await Promise.all((r.ok && Array.isArray(r.json) ? r.json as Array<{ id: string; collection?: string | null; metadata?: Obj | null }> : []).map(async (m) => {
    const key = shows.get(String(m.id));
    if (!key || m.metadata?.video || out.has(key)) return;
    out.set(key, String(m.id));
    await svc(`presence_media?id=eq.${m.id}&site_id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ ...(m.collection ? {} : { collection: PICTURE_FOLDER }), metadata: { ...m.metadata, source: key.split(':')[0], video: key } }) });
  }));
  return out;
}

const NOT_NOW = new Map<string, number>();   // a site and a video whose picture couldn't be had → when to ask again

/** Puts each coverless video's own picture beside it in what is about to be saved: the one already in this
 *  site's Files, else copied in now. `before` is asked just before anything is copied; an answer from it (the
 *  save is refused, being out of date) comes back as it is, with nothing copied. Never throws. */
export async function ownPictures(siteId: string, saving: unknown, before: () => Promise<Response | null> = () => Promise.resolve(null)): Promise<Response | null> {
  try {
    const spots = coverless(saving);
    if (!spots.length) return null;
    const keys = [...new Set(spots.map((x) => x.key))].slice(0, 120);
    const r = await svc(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&metadata->>video=in.(${encodeURIComponent(keys.map((k) => `"${k}"`).join(','))})&select=id,metadata&order=created_at.asc&limit=300`);
    if (!r.ok || !Array.isArray(r.json)) return null;   // no telling what is there: each keeps what it came with, and nothing is copied twice
    // the first there is the one in use: a replacement still waiting for approval comes after it
    const have = new Map<string, string>();
    for (const m of r.json as Array<{ id: string; metadata?: { video?: string } }>) { const k = String(m.metadata?.video); if (!have.has(k)) have.set(k, String(m.id)); }
    const now = Date.now(), note = (k: string) => `${siteId} ${k}`;
    const lacking = keys.filter((k) => !have.has(k) && !((NOT_NOW.get(note(k)) || 0) > now));
    if (lacking.length) for (const [k, id] of await shownHere(siteId, lacking)) have.set(k, id);
    const missing = lacking.filter((k) => !have.has(k)).slice(0, AT_ONCE);
    if (missing.length) {
      const refused = await before();
      if (refused) return refused;
      if (NOT_NOW.size > 500) NOT_NOW.clear();
      const until = AbortSignal.timeout(PICTURE_MS);
      await Promise.all(missing.map(async (k) => {
        const id = await bring(siteId, spots.find((x) => x.key === k && x.name) || spots.find((x) => x.key === k)!, until).catch(() => null);
        if (id) have.set(k, id); else NOT_NOW.set(note(k), now + WAIT_MS);
      }));
    }
    for (const x of spots) { const id = have.get(x.key); if (id) x.block.thumb = { of: x.key, id }; else delete x.block.thumb; }
  } catch { /* a picture is never why a save fails */ }
  return null;
}
