// ── An amount or a percent a save names (builder item 996) ──
// The pages read a typed amount one way (shell-kit.js ddsAmount), but the server has the last word: from a tab opened
// before that, a script or a connector, words were saved as $0 or as no discount under a "Saved", and more than the
// limit was cut to it. Now a save that names something that isn't one amount says so, in the pages' own words, and
// nothing is written. Pure.

/** The most one amount in Sales can be: $1,000,000. */
export const MOST_CENTS = 100_000_000;
const none = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && !v.trim());
/** The cents a save names, rounded to whole ones (sales item 349): null when it names none, undefined when it isn't one
 *  amount from 0 to `most`. */
export function centsSent(v: unknown, most = MOST_CENTS): number | null | undefined {
  if (none(v)) return null;
  const n = typeof v === 'number' ? Math.round(v) : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  return n >= 0 && n <= most ? n : undefined;
}
/** The percent a save names, from 0 to 100, the same way. */
export function percentSent(v: unknown): number | null | undefined {
  if (none(v)) return null;
  const n = typeof v === 'number' || (typeof v === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(v)) ? Number(v) : NaN;
  return n >= 0 && n <= 100 ? n : undefined;
}
/** What is said instead; `what` names the line it is about. */
export const amountSays = (most = MOST_CENTS, what = ''): string => `Write one amount${what ? ` for “${what}”` : ''} up to $${(most / 100).toLocaleString('en-US')}, like 60 or ${most < 120_000 ? '12.50' : '1,200'}.`;
export const PERCENT_SAYS = 'Write one percent from 0 to 100, like 10 or 7.25.';
/** What a proposal's or an estimate's discount or tax says when it isn't one; null when both are fine or left out. */
export function pricingSays(b: any): { error: 'validation'; field: 'discount' | 'tax_pct'; message: string } | null {
  const d = b?.discount;
  if (!none(d)) {
    const pct = d?.mode === 'percent';
    if ((!pct && d?.mode !== 'fixed') || (pct ? percentSent(d.value) : centsSent(d.value)) === undefined) return { error: 'validation', field: 'discount', message: pct ? PERCENT_SAYS : amountSays() };
  }
  return percentSent(b?.tax_pct) === undefined ? { error: 'validation', field: 'tax_pct', message: PERCENT_SAYS } : null;
}
