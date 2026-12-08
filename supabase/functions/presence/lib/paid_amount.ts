// ── What a payment actually was (sales item 236, Nov 29 2026 review, file 04 finding 20) ──
// The receipt email and the thank-you page said the invoice's amount. On the rare day a client pays
// a different amount (through an older pay page, flagged "Paid too much" or "Paid less than owed" by
// the webhook), they now say what was paid. Small on purpose: the public thank-you page reads it.
import { svc } from './db.ts';

/** Sales item 236: what the payment that paid an invoice actually was, in cents, as the webhook
 *  recorded it (stripe_payments.amount, dollars, by the payment named in paid_ref). null when it
 *  isn't known (no paid_ref, no record, another currency): the invoice's own amount stands then.
 *  On the rare day they differ (a client paid through an older page, flagged "Paid too much" or
 *  "Paid less than owed"), the receipt says what was paid, not what the invoice asked. */
export async function paidCentsFromStripe(paidRef: string): Promise<number | null> {
  if (!paidRef || !/^[A-Za-z0-9_]+$/.test(paidRef)) return null;
  const r = await svc(`stripe_payments?stripe_payment_intent=eq.${encodeURIComponent(paidRef)}&status=eq.paid&select=amount,currency&order=created_at.desc&limit=1`).catch(() => ({ ok: false, json: [] }));
  const p = r.ok && Array.isArray(r.json) ? r.json[0] : null;
  if (!p || String(p.currency || 'usd').toLowerCase() !== 'usd') return null;
  const cents = Math.round(Number(p.amount) * 100);
  return Number.isFinite(cents) && cents > 0 ? cents : null;
}
