// ── A due date moved to a day that had already passed (sales item 468) ──────────────────
// An invoice that is out can get another due date, and the client gets it again with that date on it. When the new date was
// over by then, nobody could have paid by it: the late fee went out in the same minute. So the days before a late fee, and those
// before the overdue reminder, count from the day the date was moved, as they do for an invoice that went out after its date.
// The deal's history has each change (routes/invoice_changes.ts). Loaded only when an invoice is past its date, or has none.
// The same for one that went out without a pay link and got its first one later (sales item 481, lib/pay_link.ts firstPayLink).
import { byIds, ids, ms, type Row } from './read_many.ts';
import { localClock } from './studio_clock.ts';

const KEPT_DAYS = 92;   // the longest a late fee can wait is 90 (commerce/lifecycle.ts lateFeeDue)
/** For each invoice, the moment its due date was moved to a day that had passed, or it got its first pay link after its date, or
 *  ''. A read that fails throws ReadFailed. */
export async function dueMoves(invoices: Row[], nowMs: number): Promise<((inv: Row, tz?: string | null) => string) & { linked: (inv: Row) => boolean }> {
  const since = encodeURIComponent(new Date(nowMs - KEPT_DAYS * 86_400_000).toISOString());
  const changed = await byIds(`presence_deal_events?kind=eq.invoice_changed&created_at=gte.${since}&select=id,deal_id,detail,created_at`, 'deal_id', ids(invoices.map((v) => v.deal_id)));
  const last = new Map<string, string>(), link = new Map<string, string>();   // the newest change of each one's date: an older one says nothing of the date it has now
  for (const e of changed) for (const [field, of] of [['due_date', last], ['pay_link', link]] as const) if ((e.detail?.changes || []).some((c: Row) => c?.field === field)) { const id = String(e.detail.invoice_id); if (ms(e.created_at) > ms(of.get(id))) of.set(id, String(e.created_at)); }
  const newest = (inv: Row): string => { const d = last.get(String(inv.id)) || '', l = link.get(String(inv.id)) || ''; return ms(l) > ms(d) ? l : d; };
  return Object.assign((inv: Row, tz?: string | null) => {
    const at = newest(inv), due = String(inv.due_date || '').slice(0, 10);
    return at && ms(at) > ms(inv.first_sent_at) && (due ? localClock(tz || '', Date.parse(at)).ymd > due : link.has(String(inv.id))) ? at : '';
  }, { linked: (inv: Row) => !!newest(inv) && newest(inv) === link.get(String(inv.id)) });
}
/** For the reminder sweep: such an invoice is taken as if it had gone out when its date was moved (`due_moved` changes the
 *  studio's words). False when that couldn't be read: no fee and no reminder then, and the next run asks again. Read once for
 *  the page, and only when one is past its date. */
export function movedFirst(invoices: Row[], nowMs: number): (inv: Row, today: string, tz?: string | null) => Promise<boolean> {
  let read: Promise<Awaited<ReturnType<typeof dueMoves>> | null> | null = null;
  const past = (inv: Row, today: string): boolean => !inv.due_date || String(inv.due_date).slice(0, 10) < today;
  return async (inv, today, tz) => {
    if (!past(inv, today)) return true;
    const of = await (read ??= dueMoves(invoices.filter((v) => past(v, today) || v === inv), nowMs).catch(() => null));
    if (!of) return false;
    const at = of(inv, tz);
    if (at) Object.assign(inv, { first_sent_at: at, due_moved: !of.linked(inv) });
    return true;
  };
}
