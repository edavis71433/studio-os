// A customer's invoices that don't carry their name yet (sales item 383).
import { svc } from './db.ts';
import { UUID_LOWER_RE as UUID_RE } from './uuid.ts';

const list = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);

/** The one rule for "this customer's deals" (sales items 383, 388): their portal, their record, the statement and End our
 *  work together all ask here, so they can't disagree. A deal is theirs when it was made into them (Start building), or, not
 *  made into anyone yet, when its person is linked to them, the way agency/overdue_sites.ts finds them. Never an email or a
 *  phone: those can be shared. The person and the deal must be the same business's, and neither removed. Newest change
 *  first, `select` beside the columns the rule reads. Null when it couldn't be read, so "none" is never a failed read. */
export async function dealsOfCustomer(clientId: string, o: { siteId?: string; select?: string; filter?: string } = {}): Promise<any[] | null> {
  if (!UUID_RE.test(clientId)) return [];
  const site = o.siteId ? `&site_id=eq.${o.siteId}` : '';
  const people = list(await svc(`presence_contacts?client_id=eq.${clientId}${site}&deleted_at=is.null&select=id,site_id&limit=200`).catch(() => null));
  if (!people) return null;
  const siteOf = new Map(people.filter((p) => UUID_RE.test(String(p.id))).map((p) => [String(p.id), String(p.site_id)]));
  const theirs = `converted_client_id.eq.${clientId}`;
  const who = siteOf.size ? `or=(${theirs},contact_id.in.(${[...siteOf.keys()].join(',')}))` : `converted_client_id=eq.${clientId}`;
  const cols = [...new Set(['id', 'site_id', 'contact_id', 'converted_client_id', ...(o.select || '').split(',').filter(Boolean)])].join(',');
  const deals = list(await svc(`presence_deals?${who}${site}&deleted_at=is.null${o.filter ? '&' + o.filter : ''}&select=${cols}&order=updated_at.desc&limit=200`).catch(() => null));
  return deals && deals.filter((d) => d.converted_client_id ? String(d.converted_client_id) === clientId : siteOf.get(String(d.contact_id || '')) === String(d.site_id));
}

/** One of their deals by the same rule: the deal, undefined when it isn't theirs, null when it couldn't be read. */
export async function dealOfCustomer(clientId: string, dealId: string, select: string): Promise<any | null | undefined> {
  if (!UUID_RE.test(dealId)) return undefined;
  const got = await dealsOfCustomer(clientId, { select, filter: `id=eq.${dealId}` });
  return got && got[0];
}

/** The customer a deal belongs to by the same rule: '' for nobody's, null when it couldn't be read. */
export async function customerOfDeal(siteId: string, deal: { converted_client_id?: unknown; contact_id?: unknown }): Promise<string | null> {
  if (deal.converted_client_id) return String(deal.converted_client_id);
  if (!UUID_RE.test(String(deal.contact_id || ''))) return '';
  const p = list(await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&deleted_at=is.null&select=client_id&limit=1`).catch(() => null));
  return p && String(p[0]?.client_id || '');
}

/** The rows of those invoices, `select` as the caller reads its own. Null when anything couldn't be read. */
export async function waitingInvoicesOf(clientId: string, select: string, limit = 200): Promise<any[] | null> {
  const deals = await dealsOfCustomer(clientId);
  if (!deals) return null;
  const jobs = new Map(deals.map((d) => [String(d.id), String(d.site_id)]));   // deal → its business
  const ids = [...jobs.keys()], out: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const got = list(await svc(`presence_invoices?customer_client_id=is.null&deal_id=in.(${ids.slice(i, i + 100).join(',')})&deleted_at=is.null&select=deal_id,${select}&order=created_at.desc&limit=${limit}`).catch(() => null));
    if (!got) return null;
    out.push(...got.filter((v) => jobs.get(String(v.deal_id)) === String(v.site_id)));
  }
  return out;
}
