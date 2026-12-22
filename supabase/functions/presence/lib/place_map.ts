// ── Builder item 749: the business's map, drawn once per address and kept ──────────────────────
// The picture lib/map_picture.ts draws goes into Files like any photo (collection "map"), and this
// note (a reserved row, RESERVED_NAMES.placeMap) says which photo is the map of which address, so the
// draft read (lib/serializer.ts) can draw it on the Contact page and in a Map section without a
// picture of its own. A new address draws a new map, and the one before goes to the Trash unless something
// shows it; the same spot written another way (a ZIP code added) keeps its picture. One that can't be found is
// tried again a day later, one that couldn't be asked for sooner (placeMapDue); two previews at once draw one map
// (the note is claimed first). A business that goes to its customers shows no map of its base. The owner can
// delete the photo in Files: that address is then not drawn again. While there is no map, the draft
// tells the editor why (mapWhyTag).
import { svc } from './db.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from './reserved_store.ts';
import { rateAllow } from './ratelimit.ts';
import { attr } from './markdown.ts';

/** PR 703 review S3: OpenStreetMap allows only light use, for everyone; maps are drawn at most this
 *  many an hour across every site (each is one lookup and up to 12 tiles). */
export const MAP_DRAWS_PER_HOUR = 20;
import { drawPlaceMap, mapKey, zipOf, MAP_W, MAP_H } from './map_picture.ts';
/** Who put the map of the address before in the Trash, as Files says it: "Deleted Dec 21 by …". */
export const MAP_MOVED = 'Studio OS, when the address changed';
const altOf = (address: string) => `Map of ${address}`.slice(0, 300);

// a lookup or a tile turned away, or with no answer, says nothing about the address: asked again after an hour (builder item 749)
export const PLACE_MAP_RETRY_MS = 24 * 3600 * 1000, PLACE_MAP_ASK_AGAIN_MS = 3600 * 1000, PLACE_MAP_CLAIM_MS = 3 * 60 * 1000;
import { placeMapAddress, placeMapFor, type PlaceMapNote, type PlaceMapLoc as Loc } from './place_map_core.ts';
export { placeMapAddress, placeMapFor, type PlaceMapNote };


/** Is a map for `address` to be drawn now, given the note kept? Pure. */
export function placeMapDue(note: PlaceMapNote | null | undefined, address: string, nowMs: number): boolean {
  if (!address) return false;
  if (!note || mapKey(note.address) !== mapKey(address)) return true;
  if (note.media_id) return false;
  const drawing = Date.parse(String(note.drawing_at || ''));
  if (Number.isFinite(drawing) && nowMs - drawing < PLACE_MAP_CLAIM_MS) return false;
  const failed = Date.parse(String(note.failed_at || ''));
  if (!Number.isFinite(failed)) return true;
  const reason = String(note.reason || '');
  // the lookup refused us: asked again at the next preview, once; refused again, each hour, never at every preview
  if (reason === 'lookup_403' && (note.tries || 1) < 2) return true;
  return nowMs - failed >= (/^(?:lookup|tiles)_/.test(reason) ? PLACE_MAP_ASK_AGAIN_MS : PLACE_MAP_RETRY_MS);
}

/** Why the draft shows no map of `address`: the reason kept, and the one line the editor shows its owner. `gone`: a
 *  deleted one isn't in the Trash any more. Pure. */
export function placeMapWhy(note: PlaceMapNote | null | undefined, address: string, gone = false): { state: string; line: string } {
  const mine = note && mapKey(note.address) === mapKey(address) ? note : null;
  const state = mine?.media_id ? 'deleted' : mine?.failed_at && mine.reason ? mine.reason : 'drawing';
  const line = ({
    drawing: 'The map of your address is being drawn. It shows the next time this page opens.',
    deleted: gone ? 'The map of your address was deleted for good, so no map shows. You can add your own picture to a Map section.'
      : 'The map of your address was deleted in Files, so no map shows. Put it back from the Trash there to show it.',
    not_found: 'We couldn’t find your address on the map, so no map shows. Check it in Business details, or add your own picture to a Map section.',
    several: `Your address fits more than one place, so no map shows. Add ${zipOf(address) ? 'North, South, East or West to the street' : 'its ZIP code'} in Business details.`,
    full: 'There’s no room left in Files for the map of your address. Remove a few files you no longer need, and it’s drawn within a day.',
  } as Record<string, string>)[state] || 'We couldn’t draw the map of your address just now. It tries again by itself.';
  return { state, line };
}

/** That, as a tag for the draft's head, for the editor to read (only a draft: a version or a live page has none).
 *  One read of the note, and one of its picture when that was deleted; '' when the note can't be read. Never throws. */
export async function mapWhyTag(siteId: string, address: string): Promise<string> {
  const note = await readReservedJsonOrThrow(siteId, RESERVED_NAMES.placeMap).catch(() => undefined) as PlaceMapNote | null | undefined;
  if (note === undefined) return '';
  let { state, line } = placeMapWhy(note, address);
  if (state === 'deleted') {   // 30 days in the Trash and it is gone for good (ops/file_trash.ts): there is nothing to put back
    const row = await svc(`presence_media?id=eq.${note!.media_id}&site_id=eq.${siteId}&select=trashed_at&limit=1`).catch(() => null);
    if (row?.ok && Array.isArray(row.json) && !row.json[0]?.trashed_at) ({ state, line } = placeMapWhy(note, address, true));
  }
  return `<meta name="dds-map" content="${attr(state)}" data-line="${attr(line)}">`;
}

/** Draw and keep the site's map when its main address has none yet. Every read that fails stops
 *  it (nothing is drawn on a guess). Never throws. */
export async function ensurePlaceMap(siteId: string, nowMs = Date.now(), fetcher?: typeof fetch): Promise<'drawn' | 'kept' | 'skipped' | 'failed'> {
  try {
    const locQ = await svc(`presence_locations?site_id=eq.${siteId}&order=created_at.asc&limit=1&select=address_line1,address_line2,city,region,postal_code,country,goes_to_customers`).catch(() => null);
    if (!locQ || !locQ.ok || !Array.isArray(locQ.json)) return 'skipped';
    const address = placeMapAddress(locQ.json[0]);
    if (!address) return 'skipped';
    // PR 703 review S6: a failed read of the note stops here, rather than reading as "no map yet"
    const note = await readReservedJsonOrThrow(siteId, RESERVED_NAMES.placeMap).catch(() => undefined) as PlaceMapNote | null | undefined;
    if (note === undefined) return 'skipped';
    if (!placeMapDue(note, address, nowMs)) return 'kept';
    // the owner deleted this address's map in Files: it isn't drawn again
    const gone = await svc(`presence_media?site_id=eq.${siteId}&collection=eq.map&deleted_at=not.is.null&select=metadata&limit=50`).catch(() => null);
    if (!gone || !gone.ok) return 'skipped';
    if ((Array.isArray(gone.json) ? gone.json : []).some((m: { metadata?: { address?: string; trashed_by?: string } }) => mapKey(String(m?.metadata?.address || '')) === mapKey(address) && m.metadata?.trashed_by !== MAP_MOVED)) return 'kept';
    // claim the drawing, so a second preview at the same moment leaves it; the map there was is kept in mind until there is another
    const stamp = new Date(nowMs).toISOString();
    const claim = (cur: PlaceMapNote | null): PlaceMapNote => {
      const last = cur?.media_id ? { address: cur.address, media_id: cur.media_id, lat: cur.lat, lon: cur.lon } : cur?.last;
      return { address, drawing_at: stamp, ...(last ? { last } : {}) };
    };
    const claimed = await updateReservedJson(siteId, RESERVED_NAMES.placeMap, (cur) => (placeMapDue(cur as PlaceMapNote | null, address, nowMs) ? claim(cur as PlaceMapNote | null) : cur), 'system').catch(() => null) as PlaceMapNote | null;
    if (!claimed || claimed.drawing_at !== stamp || mapKey(claimed.address) !== mapKey(address)) return 'kept';
    // S3: past the hour's draws for every site, wait (the claim lapses in three minutes; a later preview asks again)
    if (!(await rateAllow('osm-map-draws', MAP_DRAWS_PER_HOUR, 3600))) return 'skipped';
    const keep = (what: Partial<PlaceMapNote>) => updateReservedJson(siteId, RESERVED_NAMES.placeMap, () => ({ address, ...what }), 'system').catch(() => null);
    const { last } = claimed, its = last ? `presence_media?id=eq.${last.media_id}&site_id=eq.${siteId}&deleted_at=is.null` : '';
    const was = its ? await svc(`${its}&select=alt_text,metadata&limit=1`).catch(() => null) : null;
    const had = was?.ok && Array.isArray(was.json) ? was.json[0] as { alt_text?: string; metadata?: Record<string, unknown> } | undefined : undefined;   // still in Files
    const drawn = await drawPlaceMap(address, fetcher, String(locQ.json[0]?.country || ''), had ? last : null);
    const fail = (reason: string) => {
      const tries = note?.reason === reason && mapKey(note.address) === mapKey(address) ? (note.tries || 1) + 1 : 1;
      return keep({ failed_at: new Date(nowMs).toISOString(), reason, ...(tries > 1 ? { tries } : {}), ...(last ? { last } : {}) });
    };
    if ('error' in drawn) { await fail(drawn.error); return 'failed'; }
    const at = { lat: drawn.lat, lon: drawn.lon, drawn_at: new Date(nowMs).toISOString() };
    if (!('png' in drawn)) {   // the same spot: its picture stays, under the address as it is written now (a description of the owner's own stays theirs)
      await svc(its, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ metadata: { ...had?.metadata, address }, ...(had?.alt_text === altOf(last!.address) ? { alt_text: altOf(address) } : {}) }) }).catch(() => null);
      await keep({ media_id: last!.media_id, ...at });
      return 'kept';
    }
    const { importImage, trashMedia } = await import('./media.ts');
    const saved = await importImage(siteId, drawn.png, 'image/png', altOf(address), { width: MAP_W, height: MAP_H, collection: 'map', metadata: { source: 'map', address, lat: drawn.lat, lon: drawn.lon } }).catch(() => null);
    const mediaId = saved && !('error' in saved) ? String((saved as { media_id?: string }).media_id || '') : '';
    if (!mediaId) { await fail((saved as { error?: string } | null)?.error === 'quota_exceeded' ? 'full' : 'files'); return 'failed'; }
    if (await keep({ media_id: mediaId, ...at }) && had) await trashMedia(siteId, last!.media_id, MAP_MOVED).catch(() => null);   // refused while something else shows it
    return 'drawn';
  } catch { return 'failed'; }
}

