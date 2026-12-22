// A customer's invoices that don't carry their name yet (sales item 383).
import { svc } from './db.ts';
import { UUID_LOWER_RE as UUID_RE } from './uuid.ts';

const list = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);

/** The jobs (deal → its business) a customer's unstamped invoices can be on. An invoice is stamped with its customer only when its deal is
 *  made into one (Start building), so a sent deposit was in nobody's portal while it waited. The customer is found the
 *  way agency/overdue_sites.ts finds them: the deal's own customer, else the customer its person is linked to. Never an
 *  email or a phone: those can be shared. The person and the deal must be the same business's, and neither removed.
 *  Null when it couldn't be read, so "none" is never a failed read. */
export async function jobsOfCustomer(clientId: string): Promise<Map<string, string> | null> {
  if (!UUID_RE.test(clientId)) return new Map();
  const people = list(await svc(`presence_contacts?client_id=eq.${clientId}&deleted_at=is.null&select=id,site_id&order=created_at.asc&limit=100`).catch(() => null));
  if (!people) return null;
  const siteOf = new Map(people.filter((p) => UUID_RE.test(String(p.id))).map((p) => [String(p.id), String(p.site_id)]));
  const theirs = `converted_client_id.eq.${clientId}`;
  const who = siteOf.size ? `or=(${theirs},contact_id.in.(${[...siteOf.keys()].join(',')}))` : `converted_client_id=eq.${clientId}`;
  const deals = list(await svc(`presence_deals?${who}&deleted_at=is.null&select=id,site_id,contact_id,converted_client_id&order=created_at.desc&limit=200`).catch(() => null));
  if (!deals) return null;
  return new Map(deals.filter((d) => d.converted_client_id ? String(d.converted_client_id) === clientId : siteOf.get(String(d.contact_id || '')) === String(d.site_id))
    .map((d) => [String(d.id), String(d.site_id)]));
}

/** The rows of those invoices, `select` as the caller reads its own. Null when anything couldn't be read. */
export async function waitingInvoicesOf(clientId: string, select: string, limit = 200): Promise<any[] | null> {
  const jobs = await jobsOfCustomer(clientId);
  if (!jobs) return null;
  const ids = [...jobs.keys()], out: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const got = list(await svc(`presence_invoices?customer_client_id=is.null&deal_id=in.(${ids.slice(i, i + 100).join(',')})&deleted_at=is.null&select=deal_id,${select}&order=created_at.desc&limit=${limit}`).catch(() => null));
    if (!got) return null;
    out.push(...got.filter((v) => jobs.get(String(v.deal_id)) === String(v.site_id)));
  }
  return out;
}
