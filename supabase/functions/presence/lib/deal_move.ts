// ── A deal moves on, also when one save doesn't get through (sales item 582) ──
// A deal went to Won with one small save, asked once. When that save, or one of the two reads before it, failed a single time,
// nothing tried again: the customer had their receipt, and the deal stayed at Agreement out for good, out of Won this month and
// in the nudges for open deals. Now every such move is asked twice, and lib/deals_behind.ts looks once a day.
import { svc } from './db.ts';
import { askTwice, tellOnce } from './their_answer.ts';
import { stageAfterDepositPaid } from './sales_lifecycle.ts';
import { OPEN_DEAL_STAGES } from './deal_stages.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null): any[] => (r?.ok && Array.isArray(r.json) ? r.json as any[] : []);
const ms = (t: unknown): number => Date.parse(String(t ?? '')) || 0;
/** Who moved it, and why: what the line in the deal's history says. `at`: when it should have moved, for one moved later. */
export type MoveLine = { actor: string; actor_kind: string; detail?: Record<string, unknown>; at?: string };

/** Moves a deal from one of `from` to `to`, and writes the line about it. True: it moved now. False: it wasn't at one of those
 *  stages. Null: it couldn't be saved, or nobody can say. */
export async function moveDeal(siteId: string, dealId: string, to: string, from: readonly string[], line: MoveLine): Promise<boolean | null> {
  const one = `presence_deals?id=eq.${dealId}&site_id=eq.${siteId}`;
  let moved: boolean | null = null;
  for (let go = 0; go < 2 && moved === null; go++) {
    const up = await svc(`${one}&stage=in.(${from.join(',')})&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stage: to }) }).catch(() => null);
    if (up?.ok && Array.isArray(up.json) && (up.json.length || go === 0)) { moved = up.json.length > 0; break; }
    // no answer, or a no: what does it read now? At the new stage with no line about it, it was this move, whose answer got lost
    const now = await askTwice(`${one}&select=stage&limit=1`), stage = String(rows(now)[0]?.stage || '');
    if (!now?.ok || from.includes(stage)) continue;
    if (stage !== to) { moved = false; break; }
    const last = await askTwice(`presence_deal_events?deal_id=eq.${dealId}&site_id=eq.${siteId}&kind=eq.stage_change&select=to_stage&order=created_at.desc&limit=1`);
    if (last?.ok) moved = String(rows(last)[0]?.to_stage || '') !== to;
  }
  if (moved === null) console.warn(`[deal-move] deal ${dealId} couldn't be moved to ${to}; the daily look tries again`);
  if (moved) await tellOnce({ id: crypto.randomUUID(), deal_id: dealId, site_id: siteId, kind: 'stage_change', actor: line.actor, actor_kind: line.actor_kind, to_stage: to, ...(line.detail ? { detail: line.detail } : {}), ...(line.at ? { created_at: line.at } : {}) });
  return moved;
}

/** A paid deposit wins a deal whose agreement is signed (stageAfterDepositPaid). True: it moved now. Null: couldn't say. */
export async function depositWins(siteId: string, dealId: string, invoiceId: string, line: MoveLine): Promise<boolean | null> {
  const [d, c] = [await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=stage&limit=1`), await askTwice(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.signed&deleted_at=is.null&select=id&limit=1`)];
  if (!d?.ok || !c?.ok) return null;
  const from = String(rows(d)[0]?.stage || ''), to = rows(d)[0] ? stageAfterDepositPaid({ currentStage: from, signed: rows(c).length > 0, purpose: 'deposit' }) : null;
  if (!to) return false;
  // from + invoice_id: so an Undo of this payment can put the deal back where it was (sales item 118)
  const moved = await moveDeal(siteId, dealId, to, OPEN_DEAL_STAGES, { ...line, detail: { because: 'deposit_paid', from, invoice_id: invoiceId } });
  if (moved) await (await import('../routes/sales.ts')).clearStaleNextStep(siteId, dealId, 'won').catch(() => {});   // a won deal retires "Request the deposit" / "Sign contract"
  return moved;
}
