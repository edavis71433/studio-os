// Builder item 749: the map's small pure parts, for the draft read and the drawing (loaded at every
// start; the drawing itself, map_picture.ts and place_map.ts, loads only when a map is drawn).
import { companionKind } from './page_access.ts';
import type { MediaRef, SnapshotContent } from './render_types.ts';

/** The credit OpenStreetMap's licence asks for under a map made from its data. */
export const MAP_CREDIT_HTML = 'Map © <a href="https://www.openstreetmap.org/copyright" rel="noopener" target="_blank">OpenStreetMap</a> contributors';

/** The address, one line, as it is looked up and kept (case and spaces don't make a new map). Pure. */
export const mapKey = (address: string) => String(address || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 300);

/** The note kept for the map drawn of an address (a reserved row, RESERVED_NAMES.placeMap). `tries`: how many times in a row it failed for that reason, when more than once. `last`: the map of the address before, until this one has its own. */
export interface PlaceMapNote { address: string; media_id?: string; lat?: number; lon?: number; drawn_at?: string; failed_at?: string; reason?: string; tries?: number; drawing_at?: string; last?: { address: string; media_id: string; lat?: number; lon?: number } }
export type PlaceMapLoc = { address_line1?: string | null; address_line2?: string | null; city?: string | null; region?: string | null; postal_code?: string | null; country?: string | null; goes_to_customers?: boolean | null } | null | undefined;

/** The address the map is drawn on: the main location's street, town, region and postcode; ''
 *  when it has no street, or the business goes to its customers. Pure. */
export function placeMapAddress(loc: PlaceMapLoc): string {
  if (!loc || loc.goes_to_customers === true) return '';
  const street = String(loc.address_line1 || '').trim();
  if (!street) return '';
  return [street, String(loc.city || '').trim(), [loc.region, loc.postal_code].map((x) => String(x || '').trim()).filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

/** The map the draft can draw: the kept photo's id, when the note is for the main address as it
 *  is now. Pure. */
export function placeMapFor(note: unknown, loc: PlaceMapLoc): { media_id: string; address: string } | null {
  const n = note as PlaceMapNote | null;
  const address = placeMapAddress(loc);
  if (!n || !n.media_id || !address || mapKey(n.address) !== mapKey(address)) return null;
  return { media_id: String(n.media_id), address };
}

/** The map drawn of the address, when a page shows it (lib/template_kit.ts): Contact does, unless its own sections
 *  hold a map, and so does a Map section with no picture of its own. For the list of changes. Pure. */
export function placeMapShown(s: SnapshotContent['settings']): MediaRef | null {
  const map = s?.place_map, pages = (s?.pages || []).filter((p) => p.access !== 'private');
  const maps = (blocks: typeof pages[number]['blocks'] | undefined) => (blocks || []).flatMap((b) => (b?.type === 'map' ? [b] : []));
  const its = [s, ...pages].flatMap((p) => maps(p?.blocks)).some((b) => !b.image && (!b.address || mapKey(b.address) === mapKey(map?.address || '')));
  return map && (its || !pages.some((p) => companionKind(p) === 'contact' && maps(p.blocks).length)) ? map.image : null;
}
