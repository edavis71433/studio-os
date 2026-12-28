// ── WHO WAS TAKEN OFF THE CONTACT LIST (sales item 480) ─────────────────────────────────
// Nobody the business took off its contact list is asked for a review by itself, after a project (commerce/lifecycle.ts) or after a
// booking (lib/booking_review_asks.ts). What hangs on a deal asks lib/goes_by_itself.ts instead; a booking's own reminder still goes.
import { normEmail } from './contact_email.ts';
import { byEmails, byIds, ids, type Row } from './read_many.ts';

export interface OneAsk { site_id: string; email: string; client_id?: string | null }
/** Read together: is this one off the list? Told by the address the ask goes to: its record is off, and no other holds it (they wrote
 *  again, or somebody added them). Where no record has that address, by their customer: everybody of theirs is off. A record merged into
 *  another isn't off. A read that fails throws ReadFailed. */
export async function offTheList(asks: OneAsk[]): Promise<(a: OneAsk) => boolean> {
  const sites = ids(asks.map((a) => a.site_id));
  if (!sites.length) return () => false;
  const PEOPLE = `presence_contacts?site_id=in.(${sites.join(',')})&select=id,site_id,email,client_id,deleted_at,merged_into`;
  const [mail, theirs] = await Promise.all([
    byEmails(PEOPLE, 'email', [...new Set(asks.map((a) => normEmail(a.email)).filter(Boolean))]),
    byIds(PEOPLE, 'client_id', ids(asks.map((a) => a.client_id))),
  ]);
  const off = (list: Row[]) => list.length > 0 && list.every((p) => p.deleted_at && !p.merged_into);
  return (a) => {
    const here = (p: Row) => String(p.site_id) === String(a.site_id), same = mail.filter((p) => here(p) && normEmail(p.email) === normEmail(a.email));
    return same.length ? off(same) : off(theirs.filter((p) => here(p) && !!a.client_id && String(p.client_id) === String(a.client_id)));
  };
}
