/** The studio's day a late fee was added, from its own line ("Late fee (added 2026-12-13)"), or null. Pure.
 *  In a file of its own so the 15-minute job needn't bring all of lib/invoice_billing.ts for it. */
export function feeAddedOn(lines: unknown): string | null {
  for (const l of (Array.isArray(lines) ? lines : []) as Array<{ label?: unknown }>) {
    const m = /^Late fee \(added (\d{4}-\d{2}-\d{2})\)$/.exec(String(l?.label ?? '').trim());
    if (m) return m[1];
  }
  return null;
}
