// Deals whose retainer bills less than was agreed (sales item 374). Loaded when Home's list is asked for.
import { readAll } from '../lib/db.ts';
import { planShort } from '../lib/next_step.ts';
import { linesWithPlan } from '../lib/proposal_page.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { customersOfDealsForStudio } from '../lib/customer_invoices.ts';

/** Sales item 374: deals whose retainer bills less than the plans they accepted, customers' deals too (a second plan is
 *  most often a customer's). lib/next_step.ts planShort decides, as on the deal. Null when it can't be read. */
export async function readPlansShort(siteId: string): Promise<Array<{ deal_id: string; deal_title: string; contact_id: string | null; client_id: string | null; site_id: string | null; key: string; agreed: string; bills: string; status: string; at: string | null }> | null> {
  try {
    const deals = (await readAll<any>(`presence_deals?site_id=eq.${siteId}&deleted_at=is.null&stage=neq.lost&retainer->>status=in.(active,past_due,trialing,pending)&select=id,title,contact_id,converted_client_id,converted_site_id,retainer`, { order: 'updated_at.desc', what: 'retainers' })).rows;
    const ids = deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
    if (!ids.length) return [];
    const chunks: string[][] = [];
    for (let k = 0; k < ids.length; k += 150) chunks.push(ids.slice(k, k + 150));
    const of = async (path: string, what: string) => (await Promise.all(chunks.map((c) => readAll<any>(`${path}&site_id=eq.${siteId}&deleted_at=is.null&deal_id=in.(${c.join(',')})`, { order: 'created_at.desc', what }).then((r) => r.rows)))).flat();
    const [props, recs, whose] = await Promise.all([
      of('presence_proposals?status=eq.accepted&select=id,deal_id,status,line_items,page,decided_at,created_at,deleted_at', 'proposals'),
      of('presence_recurring_invoices?status=eq.active&select=id,deal_id,status,every,amount_cents,created_at,deleted_at', 'recurring invoices'),
      customersOfDealsForStudio(siteId, deals),   // sales items 395, 453: a job nobody has started is its customer's too
    ]);
    if (!whose) return null;
    return deals.flatMap((d) => {
      const mine = props.filter((p) => p.deal_id === d.id).map((p) => ({ ...p, line_items: linesWithPlan(p) }));
      const s = planShort(mine, d.retainer, recs.filter((r) => r.deal_id === d.id));
      return s ? [{ deal_id: String(d.id), deal_title: String(d.title || ''), contact_id: d.contact_id || null, client_id: whose(d) || null, site_id: d.converted_site_id || null,
        key: s.key, agreed: s.agreed, bills: s.bills, status: s.status, at: mine.map((p) => String(p.decided_at || '')).sort().at(-1) || null }] : [];
    });
  } catch { return null; }
}
