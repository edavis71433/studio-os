// ── Sales tax on an invoice: the one place that does the sum (builder item 839) ──
// Pure, imports nothing. Everything else reads what this wrote: an invoice's `lines` hold the tax as
// a line of its own, and its amount is what the lines add up to, so its page, its PDF, the emails,
// part payments, refunds, late fees, Owed, the statement and the accounting export already agree.
//
//   a line the tax covers carries `taxed: true`
//   the tax line reads "Tax (9.5%)" and carries `tax_pct: 9.5`, so a later change does the sum again at
//   the rate the invoice was made with, never at a newer one
//
// Tax billed from a proposal or an estimate (lib/invoice_billing.ts linesFromProposal) is a tax line
// with no `tax_pct`: its sum was the proposal's, and it is never worked out again here.
// The app never says what is or isn't taxed: the studio ticks the lines.

export const MAX_TAX_PCT = 30;
/** A rate as kept: up to three decimals, over 0 and up to 30. Null for none, or for one we can't use. Pure. */
export function taxRate(v: unknown): number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Math.round(Number(v) * 1000) / 1000;
  return Number.isFinite(n) && n > 0 && n <= MAX_TAX_PCT ? n : null;
}
/** Sales item 175: a tax line is not income. Sales item 236: only a line that IS the tax: the words
 *  Studio OS writes for one ("Tax", "Tax (8.5%)") or "Sales tax", with or without its rate. Any line
 *  starting "Tax" was taken, so "Tax form page design" went in as tax. Pure. */
export const isTaxLine = (label: unknown) => /^(?:sales\s+)?tax(?:\s*\(?\s*\d+(?:\.\d+)?\s*%\s*\)?)?$/i.test(String(label || '').trim());

type Line = { label: string; qty: number; amount_cents: number; unit_cents?: number; taxed?: boolean; tax_pct?: number };
const list = (lines: unknown): any[] => (Array.isArray(lines) ? lines : []).filter((l) => l && typeof l === 'object');

/** The tax on these lines at this rate, in whole cents: the rate on the taxed lines' total, rounded
 *  once (a cent never goes missing between lines). A taxed total of nothing or less has none. The
 *  rate goes in as thousandths, so 7.375% of $10.00 is worked out in whole numbers. Pure. */
export function taxOn(lines: unknown, pct: unknown): number {
  const rate = taxRate(pct);
  if (!rate) return 0;
  const base = list(lines).reduce((n, l) => n + (l.taxed === true ? Math.round(Number(l.amount_cents) || 0) : 0), 0);
  return base > 0 ? Math.round((base * Math.round(rate * 1000)) / 100_000) : 0;
}
/** The lines with their tax line worked out: any earlier one of ours comes off, and the new one goes
 *  last, before a late fee. With no taxed line the lines come back as they were. Pure. */
export function withTax<T extends Line>(lines: T[], pct: unknown): Array<T | Line> {
  const bare = (lines || []).filter((l) => l && l.tax_pct === undefined);
  const cents = taxOn(bare, pct), rate = taxRate(pct);
  if (!cents || !rate) return bare;
  const fee = bare.findIndex((l) => /^late fee\b/i.test(String(l.label || '').trim()));
  const at = fee < 0 ? bare.length : fee;
  return [...bare.slice(0, at), { label: `Tax (${rate}%)`, qty: 1, amount_cents: cents, tax_pct: rate }, ...bare.slice(at)];
}
/** The rate an invoice was made with, or null when none of its tax was worked out here. Pure. */
export const taxRateOf = (lines: unknown): number | null => taxRate(list(lines).find((l) => l.tax_pct !== undefined)?.tax_pct);
/** The tax worked out here on an invoice (never a proposal's own). Pure. */
export const taxAdded = (lines: unknown): number => list(lines).reduce((n, l) => n + (l.tax_pct !== undefined ? Math.max(0, Math.round(Number(l.amount_cents) || 0)) : 0), 0);
export const NO_RATE = 'Set your tax rate in Settings first, under On every invoice.';
export const RATE_MOVED = 'Your tax rate in Settings changed since this form opened. Reload the page and check the total.';
