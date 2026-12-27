// ── Does an invoice's reminder really go? ─────────────────────────────────────────────────────
// The studio's pages promise a reminder only where the jobs send one: the switch in Settings is on, and the customer
// isn't in the Trash (lib/trash_quiet.ts, builder item 750). A file of its own, because only pages ask: the 15-minute
// job loads the Trash's rules every time and has no use for these (cold_start_size_505_test).
import { readAll, svc } from './db.ts';
import { ids, rowsOf } from './trash_quiet.ts';

/** Are the reminders for unpaid invoices switched on here? Null when it couldn't be read. */
export async function remindersOn(studioSiteId: string): Promise<boolean | null> {
  const r = await svc(`presence_settings?site_id=eq.${studioSiteId}&select=invoice_reminders&limit=1`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) ? r.json[0]?.invoice_reminders === true : null;
}
/** Is this customer in the Trash, by the same rule (every website of theirs is)? For what the studio reads about their
 *  reminders, which must be what the jobs do. Null when it couldn't be read: then nothing is promised either way. */
export async function customerInTrash(clientId: string): Promise<boolean | null> {
  try {
    const sites = ids((await rowsOf('presence_sites', 'client_id', ids([clientId]), 'id')).map((r) => r.id));
    if (!sites.length) return false;
    const gone = new Set((await readAll(`presence_agency_clients?site_id=in.(${sites.join(',')})&status=eq.trashed&select=site_id`, { order: 'site_id.asc', tiebreak: null })).rows.map((r) => String(r.site_id)));
    return sites.every((x) => gone.has(x));
  } catch { return null; }
}
/** The same for a deal: the customer it was made into, or, not made into anyone yet, the one its person is with. */
export async function dealInTrash(deal: { converted_client_id?: unknown; contact_id?: unknown } | null | undefined): Promise<boolean | null> {
  try {
    const client = deal?.converted_client_id || (await rowsOf('presence_contacts', 'id', ids([deal?.contact_id]), 'id,client_id'))[0]?.client_id;
    return client ? await customerInTrash(String(client)) : false;
  } catch { return null; }
}
