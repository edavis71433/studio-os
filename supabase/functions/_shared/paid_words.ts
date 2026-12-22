/** Sales item 283: the bell's line when an invoice or a deposit is paid, one sentence for the presence route that
 *  tells the studio and for the payment hook's own line when that route can't be reached: "Deposit — Deposit
 *  ($500.00) from Jordan Ellis", "Paid — Website ($1,000.00) from Ana". The payer is the deal's contact, else the
 *  deal's title; with neither it says what was paid and nothing more. Live on Dec 21 the hook's line read
 *  "Paid — Deposit ($1.00)", naming no one. Pure. */
export function paidHeadline(inv: { purpose?: unknown; title?: unknown } | null | undefined, amount: string, who: unknown): string {
  const isDeposit = inv?.purpose === 'deposit';
  const what = String(inv?.title || (isDeposit ? 'Deposit' : 'Invoice'));
  const name = String(who || '').trim().slice(0, 80);
  return `${isDeposit ? 'Deposit' : 'Paid'} — ${what} (${amount})${name ? ` from ${name}` : ''}`;
}
