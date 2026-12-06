// ── How many sites a studio looks after, against its plan (builder item 198) ──
// File 06, finding 44: the limit counted sites in the Trash, was shown nowhere, and only
// + New site checked it. One rule now, the same at every door that adds a site to a
// studio's list: + New site, Add a customer (Home, Customers, Contacts), Convert on a
// won deal, Add to your list (POST /agency/clients) and Restore from the Trash. Every
// site in the list counts (archived ones too: the studio still has them) except the
// ones in the Trash, which are on their way out. Sites shows it as "8 of 25 sites".
// Builder item 615's follow-up (migration 0394): a workspace made only for a customer's
// portal (Invite to their portal, no website anywhere) is on the list so the studio can
// open it, but it isn't a site: Sites leaves it out and it never counts.
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';

/** `near` (builder item 551): 80% or more of the plan is in use and it isn't full yet. */
export interface Room { used: number; limit: number | null; full: boolean; near?: boolean }
export interface ListRow { site_id: string; status: string; portal_only?: boolean | null }

/** Builder item 615: is this row of the studio's list a site? Not a workspace made only for a
 *  customer's portal (presence_agency_clients.portal_only, 0394). Pure. */
export const isSiteRow = (r: { portal_only?: boolean | null } | null | undefined): boolean => !!r && r.portal_only !== true;

/** Builder item 551 (whole-product check of Nov 29 2026, operations gap 15): the plan stopped at
 *  25 sites with no warning and no screen to change it. It now warns from 80% in use (20 of 25),
 *  and the platform's owner changes the number on the Usage page, between these two. */
export const ROOM_WARN_SHARE = 0.8;
export const ROOM_LIMIT_MIN = 1, ROOM_LIMIT_MAX = 1000;

/** Pure: the count from the statuses of the studio's list. A limit that isn't a number
 *  (never so in the database, where it defaults to 25) is no limit, as the old check had it. */
export function roomOf(statuses: ReadonlyArray<string | null | undefined>, limit: unknown): Room {
  const used = statuses.filter((s) => s !== 'trashed').length;
  const n = limit === null || limit === undefined || limit === '' ? NaN : Number(limit);
  if (!Number.isFinite(n)) return { used, limit: null, full: false };
  const max = Math.max(0, Math.trunc(n));
  return { used, limit: max, full: used >= max, near: used < max && used >= Math.ceil(max * ROOM_WARN_SHARE) };
}

/** Pure: the warning from 80%, plain words. Empty when the plan isn't near full. */
export function roomNearWords(room: Room | null | undefined): string {
  if (!room || !room.near || room.limit === null) return '';
  const left = room.limit - room.used;
  return `You’ve used ${room.used} of your ${room.limit} sites, so ${left} ${left === 1 ? 'is' : 'are'} left. At ${room.limit}, adding a site stops until one goes to the Trash or the limit is raised.`;
}

/** What each door says when the plan is full. Plain words; nothing was made. */
export function roomFullMessage(max: number | null, door: 'new' | 'add' | 'convert' | 'restore'): string {
  const limit = max ?? 0;   // only a full room is ever said, and a full room has a number
  const head = `Your plan covers ${limit} site${limit === 1 ? '' : 's'}, and all ${limit} ${limit === 1 ? 'is' : 'are'} in use.`;
  if (door === 'add') return `${head} Move one you no longer need to the Trash on Sites, then add them. Nothing was made.`;
  if (door === 'convert') return `${head} Move one you no longer need to the Trash on Sites, then convert again.`;   // under 160: the deal page shows it whole
  if (door === 'restore') return `${head} Move another you no longer need to the Trash first, then bring this one back.`;
  return `${head} Sites in the Trash don’t count, so moving one you no longer need there makes room.`;
}

/** The studio's list, read once: each site and its status. Null when the read fails; the
 *  door then goes ahead, since a plan limit isn't worth refusing work over a hiccup.
 *  Builder item 615: only the sites, never a workspace made only for a customer's portal, so
 *  every door counts what Sites shows, and making a website from such a workspace adds one
 *  (addsToRoom). Before 0394 there's no such mark, and every row is a site, as it was. */
export async function studioList(agencyId: string): Promise<ListRow[] | null> {
  const all = await studioRows(agencyId);
  return all ? all.filter(isSiteRow) : null;
}

/** Every row of the studio's list, a portal-only workspace too (its `portal_only` says so), for
 *  the doors that need to know a row is there at all. Before 0394 the rows come without the mark.
 *  Null when the read fails. */
export async function studioRows(agencyId: string): Promise<ListRow[] | null> {
  if (!UUID_RE.test(String(agencyId))) return null;
  const read = (cols: string) => svc(`presence_agency_clients?agency_id=eq.${agencyId}&select=${cols}&limit=1000`).catch(() => null);
  let r = await read('site_id,status,portal_only');
  if (!r || !r.ok) r = await read('site_id,status');
  return r && r.ok && Array.isArray(r.json) ? (r.json as ListRow[]) : null;
}

/** Would putting this site in the list add one to the count? Not when it's already
 *  there and out of the Trash. */
export function addsToRoom(list: ReadonlyArray<ListRow>, siteId: string | null | undefined): boolean {
  const row = siteId ? list.find((l) => l.site_id === siteId) : undefined;
  return !row || row.status === 'trashed';
}
