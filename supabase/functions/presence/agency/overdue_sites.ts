// Which client site each of the studio's overdue invoices is for (builder item 492). Loaded when Sites opens.
import { readAll } from '../lib/db.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import type { MoneyRow } from '../lib/money_state.ts';
import { customersOfPeopleForStudio } from '../lib/customer_invoices.ts';

/** Builder item 492 (live check Dec 21): the studio's sent invoices past due, each with the client site it is for. Most
 *  carry no site: one made from a deal has it only when the deal became a customer with a website. So the customer is
 *  found the way it was made: the invoice's own, else its deal's, else the deal's person's by the studio's rule
 *  (lib/customer_invoices.ts); then their site here. An invoice for a site that isn't in `sites` marks nothing. Throws when
 *  a read fails, so no mark never means "paid". */
export async function overdueWithSites(ownId: string, sites: Array<{ id: string; client_id?: string | null }>, todayYmd: string): Promise<Array<MoneyRow & { customer_site_id: string }>> {
  const invs = (await readAll<any>(`presence_invoices?site_id=eq.${ownId}&deleted_at=is.null&status=eq.open&payment_for=is.null&due_date=lt.${todayYmd}&select=id,deal_id,customer_client_id,customer_site_id,status,due_date,amount_cents,stripe_url,first_sent_at,link_gen,processing_since,dispute_status`, { order: 'due_date.asc', what: 'invoices past due' })).rows;
  const here = new Set(sites.map((s) => String(s.id))), siteOf = new Map<string, string>();
  for (const s of sites) if (s.client_id && !siteOf.has(String(s.client_id))) siteOf.set(String(s.client_id), String(s.id));
  const byId = async (table: string, sel: string, ids: string[]) => {
    const out = new Map<string, any>(), want = [...new Set(ids)].filter((x) => UUID_RE.test(x));
    for (let k = 0; k < want.length; k += 150) for (const r of (await readAll<any>(`${table}?site_id=eq.${ownId}&id=in.(${want.slice(k, k + 150).join(',')})&select=${sel}`, { order: 'id.asc', what: table })).rows) out.set(String(r.id), r);
    return out;
  };
  const deals = await byId('presence_deals', 'id,converted_client_id,converted_site_id,contact_id', invs.filter((i) => !i.customer_site_id && !i.customer_client_id).map((i) => String(i.deal_id || '')));
  const people = await customersOfPeopleForStudio(ownId, [...deals.values()].filter((d) => !d.converted_client_id && !d.converted_site_id).map((d) => String(d.contact_id || '')));
  if (!people) throw new Error('whose deals couldn’t be read');
  return invs.flatMap((i) => {
    const d = deals.get(String(i.deal_id || '')), direct = String(i.customer_site_id || d?.converted_site_id || '');
    const client = String(i.customer_client_id || d?.converted_client_id || people.get(String(d?.contact_id || '')) || '');
    const site = direct ? (here.has(direct) ? direct : '') : siteOf.get(client) || '';
    return site ? [{ ...i, customer_site_id: site }] : [];
  });
}
