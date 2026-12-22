// ── The editor's photo list, however many there are (builder item 679) ─────────────────────
// GET /media (routes/room.ts) lists a site's photos for the editor: the Photos panel, the photo choosers, and every
// place that shows a photo by its id. Every page of them is read, since the database hands back 1,000 rows at most to one
// read, and a page that can't be read is a failure, never a shorter list.
// A photo's little picture is a signed address from the file store, one request each. A page that asks with
// ?thumbs=first gets those of the photos at work on the site and of the newest sixty; the rest say `thumb_later`, and
// later-photos.js asks for them with ?thumbs=<ids> as their tiles come into view. Loaded when the list is asked for.
import { isReadFailed, readAll, svc } from './db.ts';
import { mediaIdsIn } from './dam.ts';
import { fewAtATime } from './few_at_a_time.ts';
import { missingColumnSignal } from './inbound_email.ts';
import { isImageMime, signThumb } from './media.ts';

export const FIRST_THUMBS = 60;    // what the editor's Photos panel shows (PF_CAP, presence-edit.js), and the most one ask signs
export const SIGN_AT_ONCE = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** This site's photos, the newest first; never one that is private to a client (0131). `only`: these ids. */
export async function sitePhotos(siteId: string, only: string[] = []): Promise<any[]> {
  const at = (mine: string) => `presence_media?site_id=eq.${siteId}&deleted_at=is.null${mine}${only.length ? `&id=in.(${only.join(',')})` : ''}&select=id,storage_path,alt_text,mime,width,height,bytes,created_at`;
  const all = (mine: string) => readAll(at(mine), { order: 'created_at.desc', what: 'your photos' }).then((r) => r.rows);
  try { return await all('&client_private=is.false'); }
  catch (e) {
    // a database that has not run 0131 yet refuses the filter: read bare on that precise signal only
    if (!isReadFailed(e) || e.status !== 400) throw e;
    const why = await svc(`${at('&client_private=is.false')}&limit=1`);
    if (why.ok || !missingColumnSignal(why.json, why.text, 'client_private')) throw e;
    return await all('');
  }
}

/** What a page asked for: 'first', the photos whose pictures it is about to show, or null (every picture, as before). */
export function thumbsAsked(url?: string): 'first' | string[] | null {
  const want = url ? new URL(url).searchParams.get('thumbs') : null;
  if (want === null) return null;
  return want === 'first' ? 'first' : [...new Set(want.toLowerCase().split(','))].filter((id) => UUID.test(id)).slice(0, FIRST_THUMBS);
}

/** Has it a picture to ask for? A PDF kept with the photos has none. A photo of no known type may. */
export const isPicture = (m: any): boolean => isImageMime(String(m?.mime || 'image/jpeg'));

/** The ones whose pictures can wait: older than the newest sixty, not at work on the site, and no blog author's. */
export async function olderPhotos(siteId: string, listed: any[], uses: Map<string, string[]>): Promise<Set<string>> {
  const older = listed.slice(FIRST_THUMBS);
  if (!older.length) return new Set();
  const s = await svc(`presence_settings?site_id=eq.${siteId}&select=post_authors&limit=1`).catch(() => null);   // not read: an author's comes a moment later
  const authors = mediaIdsIn(s?.json?.[0]?.post_authors);
  return new Set(older.filter(({ id }) => !uses.get(String(id).toLowerCase())?.length && !uses.get(id)?.length && !authors.has(String(id).toLowerCase())).map((m) => m.id));
}

/** Those photos' pictures, by photo. One the file store couldn't sign is left out, for the page to ask again. */
export async function thumbsFor(siteId: string, ids: string[]): Promise<Record<string, string>> {
  const rows = ids.length ? await sitePhotos(siteId, ids) : [];
  const pics = await fewAtATime(rows, SIGN_AT_ONCE, (m) => signThumb(m.storage_path, m.mime || 'image/jpeg'));
  return Object.fromEntries(rows.map((m, i) => [m.id, pics[i]]).filter(([, url]) => url));
}
