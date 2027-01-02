import { trashOwnerNotice } from './site_trash.ts';

/** Builder item 1389: what Delete customer says beside "Move it to the Trash", before it is pressed: the same press emails the
 *  owner at once, and bringing the site back doesn't take that back. Who counts as an owner is the email's own rule
 *  (lib/site_transfer.ts hasOwnerFacts): an email on the record, or a sign-in. Pure. */
export function trashTellsWords(site: { last_published_at?: string | null } | null | undefined, c: { email?: unknown; contact_email?: unknown; contact_id?: unknown }): string {
  const owned = [c.email, c.contact_email, c.contact_id].some((v) => String(v || '').trim());
  return site && owned && trashOwnerNotice(site).tell ? ' They’ll get an email right away saying you moved it to your trash, and bringing it back doesn’t undo that.' : '';
}
