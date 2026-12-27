// ── What a deal is worth, one sum for every total (sales item 493) ─────────────
// The rule is dealWorth (lib/sales_lifecycle.ts, builder item 812): the value typed on a deal, and with none the total of
// its invoices. Pipeline's numbers followed it and Analytics' did not, so the same open deals were "Expected $1,000" on
// one page and "$600" on the other. Whatever adds deals up, or names what one was won for, passes them through here first.
import { readAll } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { dealWorth, DEAL_WORTH_INVOICES } from './sales_lifecycle.ts';

type Valued = { id?: unknown; expected_value_cents?: unknown };

/** The same deals, each at what it is worth. Only a deal with no value typed has its invoices read, 100 deals at a time
 *  side by side. `siteFilter` is the studio the deals belong to. When the invoices can't be read every deal keeps the
 *  value typed on it, so two pages asked at once still say the same. */
export async function dealsAtWorth<T extends Valued>(deals: T[], siteFilter: string): Promise<T[]> {
  const ids = deals.filter((d) => !dealWorth(d.expected_value_cents, 0).cents).map((d) => String(d.id || '')).filter((x) => UUID_RE.test(x));
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  if (!chunks.length) return deals;
  try {
    const invoiced = new Map<string, number>();
    const reads = await Promise.all(chunks.map((c) => readAll<{ deal_id: string; amount_cents: number }>(
      `presence_invoices?${siteFilter}&deal_id=in.(${c.join(',')})&${DEAL_WORTH_INVOICES}&select=deal_id,amount_cents`, { order: 'created_at.asc', what: 'invoices' })));
    for (const i of reads.flatMap((r) => r.rows)) invoiced.set(String(i.deal_id), (invoiced.get(String(i.deal_id)) || 0) + (Number(i.amount_cents) || 0));
    return deals.map((d) => ({ ...d, expected_value_cents: dealWorth(d.expected_value_cents, invoiced.get(String(d.id))).cents }));
  } catch { return deals; }
}
