// ── Builder item 749: the business's map, drawn once per address and kept ──────────────────────
// The picture lib/map_picture.ts draws goes into Files like any photo (collection "map"), and this
// note (a reserved row, RESERVED_NAMES.placeMap) says which photo is the map of which address, so the
// draft read (lib/serializer.ts) can draw it on the Contact page and in a Map section without a
// picture of its own. A new address draws a new map; one that can't be found or drawn is tried
// again a day later; two previews at once draw one map (the note is claimed first). A business
// that goes to its customers shows no map of its base. The owner can delete the photo in Files:
// that address is then not drawn again.
import { svc } from './db.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from './reserved_store.ts';
import { rateAllow } from './ratelimit.ts';

/** PR 703 review S3: OpenStreetMap's lookup allows one request a second at most, for everyone; maps are
 *  drawn at most this many an hour across every site (each is one lookup and up to 12 tiles). */
export const MAP_DRAWS_PER_HOUR = 20;
import { drawPlaceMap, mapKey, MAP_W, MAP_H } from './map_picture.ts';

export const PLACE_MAP_RETRY_MS = 24 * 3600 * 1000, PLACE_MAP_CLAIM_MS = 3 * 60 * 1000;
export interface PlaceMapNote { address: string; media_id?: string; lat?: number; lon?: number; drawn_at?: string; failed_at?: string; reason?: string; drawing_at?: string }
type Loc = { address_line1?: string | null; address_line2?: string | null; city?: string | null; region?: string | null; postal_code?: string | null; country?: string | null; goes_to_customers?: boolean | null } | null | undefined;

/** The address the map is drawn on: the main location's street, town, region and postcode; ''
 *  when it has no street, or the business goes to its customers. Pure. */
export function placeMapAddress(loc: Loc): string {
  if (!loc || loc.goes_to_customers === true) return '';
  const street = String(loc.address_line1 || '').trim();
  if (!street) return '';
  return [street, String(loc.city || '').trim(), [loc.region, loc.postal_code].map((x) => String(x || '').trim()).filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

/** Is a map for `address` to be drawn now, given the note kept? Pure. */
export function placeMapDue(note: PlaceMapNote | null | undefined, address: string, nowMs: number): boolean {
  if (!address) return false;
  if (!note || mapKey(note.address) !== mapKey(address)) return true;
  if (note.media_id) return false;
  const drawing = Date.parse(String(note.drawing_at || ''));
  if (Number.isFinite(drawing) && nowMs - drawing < PLACE_MAP_CLAIM_MS) return false;
  const failed = Date.parse(String(note.failed_at || ''));
  return !Number.isFinite(failed) || nowMs - failed >= PLACE_MAP_RETRY_MS;
}

/** Draw and keep the site's map when its main address has none yet. Every read that fails stops
 *  it (nothing is drawn on a guess). Never throws. */
export async function ensurePlaceMap(siteId: string, nowMs = Date.now(), fetcher: typeof fetch = fetch): Promise<'drawn' | 'kept' | 'skipped' | 'failed'> {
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
    if ((Array.isArray(gone.json) ? gone.json : []).some((m: { metadata?: { address?: string } }) => mapKey(String(m?.metadata?.address || '')) === mapKey(address))) return 'kept';
    // claim the drawing, so a second preview at the same moment leaves it
    const stamp = new Date(nowMs).toISOString();
    const claimed = await updateReservedJson(siteId, RESERVED_NAMES.placeMap, (cur) => (placeMapDue(cur as PlaceMapNote | null, address, nowMs) ? { address, drawing_at: stamp } : cur), 'system').catch(() => null) as PlaceMapNote | null;
    if (!claimed || claimed.drawing_at !== stamp || mapKey(claimed.address) !== mapKey(address)) return 'kept';
    // S3: past the hour's draws for every site, wait (the claim lapses in three minutes; a later preview asks again)
    if (!(await rateAllow('osm-map-draws', MAP_DRAWS_PER_HOUR, 3600))) return 'skipped';
    const drawn = await drawPlaceMap(address, fetcher, String(locQ.json[0]?.country || ''));
    const fail = (reason: string) => updateReservedJson(siteId, RESERVED_NAMES.placeMap, () => ({ address, failed_at: new Date(nowMs).toISOString(), reason }), 'system').catch(() => null);
    if ('error' in drawn) { await fail(drawn.error); return 'failed'; }
    const { importImage } = await import('./media.ts');
    const saved = await importImage(siteId, drawn.png, 'image/png', `Map of ${address}`.slice(0, 300), { width: MAP_W, height: MAP_H, collection: 'map', metadata: { source: 'map', address, lat: drawn.lat, lon: drawn.lon } }).catch(() => null);
    const mediaId = saved && !('error' in saved) ? String((saved as { media_id?: string }).media_id || '') : '';
    if (!mediaId) { await fail('files'); return 'failed'; }
    await updateReservedJson(siteId, RESERVED_NAMES.placeMap, () => ({ address, media_id: mediaId, lat: drawn.lat, lon: drawn.lon, drawn_at: new Date(nowMs).toISOString() }), 'system').catch(() => null);
    return 'drawn';
  } catch { return 'failed'; }
}

/** The map the draft can draw: the kept photo's id, when the note is for the main address as it
 *  is now. Pure. */
export function placeMapFor(note: unknown, loc: Loc): { media_id: string; address: string } | null {
  const n = note as PlaceMapNote | null;
  const address = placeMapAddress(loc);
  if (!n || !n.media_id || !address || mapKey(n.address) !== mapKey(address)) return null;
  return { media_id: String(n.media_id), address };
}
