// ── Once a day: the deals a lost save left behind (sales item 582) ──
// Still open, with the agreement signed and the deposit paid, or never asked for: moved to Won after all. One somebody moved by
// hand since stays where they put it. What moves a deal (lib/deal_move.ts) loads only when there is one.
import { readAll } from './db.ts';
import { byIds, ids } from './read_many.ts';
import { depositStillOpen } from './sales_lifecycle.ts';
import { OPEN_DEAL_STAGES } from './deal_stages.ts';

const ms = (t: unknown): number => Date.parse(String(t ?? '')) || 0;
/** A paid deposit given back whole keeps its "paid": it wins nothing. */
const givenBack = (v: any): boolean => (Number(v.refunded_cents) || 0) > 0 && Number(v.refunded_cents) >= Number(v.amount_cents);
/** Once a day: open deals that should have been won by a signature, or by the deposit after it. */
export async function runDealsBehind(): Promise<{ looked: number; moved: number; failed: number }> {
  const out = { looked: 0, moved: 0, failed: 0 };
  const signed = (await readAll<any>('presence_contracts?status=eq.signed&deleted_at=is.null&select=id,deal_id,signed_at,created_at', { order: 'id.asc' })).rows;
  const deals = await byIds(`presence_deals?stage=in.(${OPEN_DEAL_STAGES.join(',')})&deleted_at=is.null&select=id,site_id,stage,created_at`, 'id', ids(signed.map((c) => c.deal_id)));
  if (!deals.length) return out;
  const open = ids(deals.map((d) => d.id));
  const [waiting, deposits, lines] = await Promise.all([
    byIds('presence_contracts?status=eq.sent&deleted_at=is.null&select=id,deal_id,created_at', 'deal_id', open),
    byIds('presence_invoices?purpose=eq.deposit&deleted_at=is.null&payment_for=is.null&select=id,deal_id,status,purpose,processing_since,paid_at,amount_cents,refunded_cents,created_at', 'deal_id', open),
    byIds('presence_deal_events?kind=in.(stage_change,invoice_paid)&select=id,deal_id,kind,actor_kind,detail,created_at', 'deal_id', open),
  ]);
  for (const d of deals) {
    out.looked++;
    const mine = (list: any[]) => list.filter((r) => r.deal_id === d.id), dep = mine(deposits), paid = dep.filter((v) => v.status === 'paid' && !givenBack(v));
    if (mine(waiting).length) continue;   // another agreement is with them: what was signed before doesn't win this one
    if (dep.some((v) => depositStillOpen(v) || v.processing_since) || (dep.length && !paid.length)) continue;   // still asked for, on its way, or taken back
    const told = mine(lines), at = Math.max(...signed.filter((c) => c.deal_id === d.id).map((c) => ms(c.signed_at)), ...paid.map((v) => {
      const said = told.filter((e) => e.kind === 'invoice_paid' && String(e.detail?.invoice_id) === v.id).map((e) => ms(e.created_at));
      return said.length ? Math.max(...said) : ms(v.paid_at);
    }));
    if (!at || Date.now() - at < 3_600_000) continue;   // just now: the signature or the payment may still be at it
    // somebody put it where it is, after that
    if (told.some((e) => e.kind === 'stage_change' && ms(e.created_at) > at && !e.detail?.because && !['public', 'system'].includes(String(e.actor_kind)))) continue;
    const { depositWins, moveDeal } = await import('./deal_move.ts');
    const line = { actor: 'system', actor_kind: 'system', at: new Date(at).toISOString() };   // won on the day it was, so that month counts it
    const moved = paid.length ? await depositWins(d.site_id, d.id, String(paid[0].id), line) : await moveDeal(d.site_id, d.id, 'won', OPEN_DEAL_STAGES, { ...line, detail: { because: 'signed', from: d.stage } });
    if (moved === null) out.failed++;
    if (moved) { out.moved++; if (!paid.length) await (await import('../routes/sales.ts')).clearStaleNextStep(d.site_id, d.id, 'won').catch(() => {}); }
  }
  return out;
}
