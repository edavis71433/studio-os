// ── A payment plan's later payments, for a list that has only the invoices (sales item 400) ─────
// lib/next_step.ts decides which of a deal's unsent invoices aren't anybody's job yet (partsNotYet). The deal's own
// read has the deal's papers in hand. Home's list and the morning "written but not sent yet" note have the invoices
// alone, so this reads the rest, for the deals those are on, and asks the same rule: the three never disagree.
import { mustRows, readAll, svc } from './db.ts';
import { invoiceNotSent } from './money_state.ts';
import { laterPart, partsNotYet } from './next_step.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Unsent = { id: string; deal_id?: unknown; recurring_id?: unknown; payment_for?: unknown; send_on_due?: unknown };

/** When a website first went live; null when it never did. A read that fails throws. */
export async function firstLiveAt(siteId: string | null | undefined): Promise<string | null> {
  if (!UUID.test(String(siteId || ''))) return null;
  return mustRows<{ created_at?: string }>(await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=created_at&order=created_at.asc&limit=1`), 'when their website went live')[0]?.created_at || null;
}

/** Of these unsent invoices of one studio, the ids of those whose time hasn't come. `today` is the studio's own day.
 *  Nothing is read when none is on a deal, and one read says that none is a plan's later payment. A read that fails
 *  throws. */
export async function partsNotYetAmong(siteId: string, unsent: Unsent[], today: string): Promise<Set<string>> {
  const notYet = new Set<string>(), asked = new Map(unsent.filter((v) => !v.recurring_id && !v.payment_for && v.send_on_due !== true && UUID.test(String(v.deal_id || ''))).map((v) => [String(v.id), String(v.deal_id)]));
  // the studio's own rows of one table, by the ids in one column, a hundred at a time
  const own = async (table: string, column: string, ids: unknown[], sel: string): Promise<any[]> => {
    const list = [...new Set(ids.map((x) => String(x || '')).filter((x) => UUID.test(x)))], reads: Array<Promise<{ rows: any[] }>> = [];
    for (let k = 0; k < list.length; k += 100) reads.push(readAll(`${table}?site_id=eq.${siteId}&deleted_at=is.null&${column}=in.(${list.slice(k, k + 100).join(',')})&select=${sel}`, { order: 'created_at.desc', what: table }));
    return (await Promise.all(reads)).flatMap((r) => r.rows);
  };
  const invoices = (await own('presence_invoices', 'deal_id', [...asked.values()], 'id,deal_id,title,status,purpose,amount_cents,created_by,created_at,due_date,payment_for,recurring_id,processing_since,stripe_url,first_sent_at,link_gen'))
    .map((v) => ({ ...v, not_sent: invoiceNotSent(v) }));
  const of = <T extends { deal_id?: unknown }>(rows: T[], dealId: string): T[] => rows.filter((r) => String(r.deal_id) === dealId);
  const later = invoices.filter((v) => asked.has(String(v.id)) && laterPart(v, of(invoices, String(v.deal_id))));
  if (!later.length) return notYet;
  const deals = await own('presence_deals', 'id', later.map((v) => v.deal_id), 'id,stage,expected_value_cents,converted_client_id,created_project_id,retainer,created_at');
  // still being sold: their papers say whether it waits on them. A customer: their project and their website say
  // whether the work is done, asked only for a payment that has no date
  const selling = deals.filter((d) => !d.converted_client_id).map((d) => d.id), building = deals.filter((d) => d.converted_client_id && of(later, String(d.id)).some((v) => !v.due_date));
  const [proposals, contracts, projects, live] = await Promise.all([
    own('presence_proposals', 'deal_id', selling, 'id,deal_id,status,line_items,expires_at,decided_at,page,created_at'),
    own('presence_contracts', 'deal_id', selling, 'id,deal_id,status,created_at'),
    own('presence_projects', 'id', building.map((d) => d.created_project_id), 'id,status,created_at,updated_at'),
    Promise.all(building.map(async (d) => {
      const s = mustRows<{ id: string; edition: string }>(await svc(`presence_sites?client_id=eq.${d.converted_client_id}&select=id,edition&limit=1`), 'their website')[0];
      return [String(d.id), s && s.edition !== 'monitor' ? await firstLiveAt(s.id) : null] as const;   // hosted elsewhere: we never publish it
    })).then((x) => new Map(x)),
  ]);
  const waitsFor = contracts.some((k) => k.status === 'draft') ? (await import('../routes/sales.ts')).agreementWaitsFor : () => null;
  for (const d of deals) {
    const id = String(d.id), since = live.get(id) || null, props = of(proposals, id);
    const customer = d.converted_client_id ? { customer: { client_id: d.converted_client_id, website: { state: since ? 'ours' : 'none', live_since: since } }, project: projects.find((p) => p.id === d.created_project_id) || null } : {};
    for (const v of partsNotYet({ deal: d, proposals: props, contracts: of(contracts, id).map((k) => (k.status === 'draft' ? { ...k, waits: waitsFor(props, k) } : k)), invoices: of(invoices, id), today, ...customer })) if (asked.has(String(v.id))) notYet.add(String(v.id));
  }
  return notYet;
}

/** Home's read of the invoices not sent yet, less those. When it can't be told, every one stays listed and `cut` says
 *  the list may be off, as for one that was too long to read: an invoice is never dropped on a guess. */
export async function withoutPartsNotYet<T extends Unsent>(siteId: string, got: { rows: T[]; cut: boolean }): Promise<{ rows: T[]; cut: boolean }> {
  if (!got.rows.some((v) => v.deal_id)) return got;
  try {
    const [{ studioZone }, { todayIn }] = await Promise.all([import('./studio_clock.ts'), import('./special_dates.ts')]);
    const zone = await studioZone(siteId).catch(() => ''), notYet = await partsNotYetAmong(siteId, got.rows, todayIn(new Date().toISOString(), zone || null));
    return { ...got, rows: got.rows.filter((v) => !notYet.has(String(v.id))) };
  } catch { return { ...got, cut: true }; }
}
