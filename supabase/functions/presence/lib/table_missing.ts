// ── "That table isn't there yet" (builder item 505) ──────────────────────────────
// Moved out of routes/estimates.ts, which loads the whole sales code, so the routes that load at
// every wake (routes/page_locks.ts) can ask this without loading it. routes/estimates.ts re-exports it.

/** Before APPLY-0145 the table isn't there. PostgREST answers 404 with PGRST205
 *  ("could not find the table") — or 42P01 from an older PostgREST. Pure. */
export function tableMissing(r: { status?: number; json?: unknown; text?: string } | null | undefined): boolean {
  if (!r) return false;
  const j = (r.json && typeof r.json === 'object') ? r.json as Record<string, unknown> : {};
  const code = String(j.code ?? '');
  return r.status === 404 || code === 'PGRST205' || code === '42P01' || /could not find the table|relation .* does not exist/i.test(String(j.message ?? r.text ?? ''));
}
