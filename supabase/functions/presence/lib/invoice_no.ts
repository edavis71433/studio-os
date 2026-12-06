// ── An invoice's number as people read it (builder item 505) ──────────────────
// Moved out of lib/documents.ts so the Customers record (routes/crm.ts), which loads at every
// wake, needn't load the whole documents code for one line. lib/documents.ts re-exports it.

/** "#0042" for invoice 42; '' for none. Pure. */
export function invoiceNo(n: unknown): string {
  const v = Math.trunc(Number(n));
  return Number.isFinite(v) && v > 0 ? '#' + String(v).padStart(4, '0') : '';
}
