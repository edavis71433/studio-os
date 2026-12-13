// ── Estimates, pure (sales review item 47, Nov 2026) ─────────────────────────
// An estimate is a price before anything is agreed. It has the proposal's shape
// — line items from the services list, with the reserved discount/tax element
// (lib/sales_lifecycle.ts) — so the same totals, the same printable document and
// the same editor serve it. What differs is what the client may do, chosen by
// Eric on Nov 8: Approve or Not now (with an optional note) on its own page,
// for 30 days. Approving never moves the deal; the studio turns it into a
// proposal or bills it as an invoice, and nothing goes out until they press Send.
//
// Pure: no I/O and no clock (callers pass the time). routes/estimates.ts does the rest.

export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'declined' | 'withdrawn';
export type EstimateDecision = 'approved' | 'declined';

export const ESTIMATE_TTL_DAYS = 30;
export const ESTIMATE_DEFAULT_TITLE = 'Estimate';

export function isEstimateDecision(d: unknown): d is EstimateDecision {
  return d === 'approved' || d === 'declined';
}
/** Only a sent estimate can be answered. Sales item 183: a "Not now" can still become a yes
 *  (approve from declined), never the other way round. */
export function canDecideEstimate(status: unknown, decision: unknown): boolean {
  if (decision === 'approved') return status === 'sent' || status === 'declined';
  return status === 'sent' && decision === 'declined';
}
/** Sales item 183: which estimates Revise can make the next version of: one sent (also past its
 *  date), one they said Not now to, or one withdrawn when its deal closed. Not a draft (Edit it)
 *  and not an approved one (it becomes a proposal or an invoice). Pure. */
export function canReviseEstimate(status: unknown): boolean {
  return status === 'sent' || status === 'declined' || status === 'withdrawn';
}
/** An estimate past its 30 days can't be approved (Not now still works). */
export function estimateExpired(e: { expires_at?: unknown } | null | undefined, nowIso: string): boolean {
  return !!(e && e.expires_at && String(e.expires_at) < nowIso);
}
/** When an estimate stops being good (Dec 13 2026 review, L05 #5): the end of the 30th day after it is
 *  sent, on the studio's clock (`tz`, Pacific when none). It was 30 days to the minute, so one sent at
 *  5:30 PM in Burbank on Dec 1 read "Good until Jan 1, 2027" on its page and PDF (the UTC date), "December
 *  31" in the heads-up email, and Approve stopped at 5:30 PM on Dec 31. Now it is good through the whole
 *  of Dec 31 in Burbank, and every place names Dec 31. Pure. */
export function estimateExpiresAt(nowMs: number, tz?: string | null): string {
  const zone = String(tz || '') || 'America/Los_Angeles';
  const parts = (ms: number, z: string) => new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const wall = (ms: number, z: string) => { const p = parts(ms, z); const g = (k: string) => Number(p.find((x) => x.type === k)?.value || 0); return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')); };
  let z = zone;
  try { parts(nowMs, z); } catch { z = 'America/Los_Angeles'; }
  const today = new Date(wall(nowMs, z)).toISOString().slice(0, 10);                       // the studio's day it was sent
  const last = new Date(Date.parse(today + 'T00:00:00Z') + ESTIMATE_TTL_DAYS * 86400_000).toISOString().slice(0, 10);
  const guess = Date.parse(`${last}T23:59:59.000Z`);                                       // 23:59:59 on that day, as if in UTC
  return new Date(guess - (wall(guess, z) - guess)).toISOString();                          // …moved to the studio's 23:59:59
}
/** Where it stands, in one word the deal page and the client page both use. */
export function estimateState(e: { status?: unknown; expires_at?: unknown } | null | undefined, nowIso: string): 'draft' | 'open' | 'expired' | 'approved' | 'declined' | 'withdrawn' {
  const s = String(e?.status || 'draft');
  if (s === 'approved' || s === 'declined' || s === 'draft' || s === 'withdrawn') return s;
  return estimateExpired(e, nowIso) ? 'expired' : 'open';
}
/** The deal history line. Mirrored by hand in pipeline.html's evtLabel. */
export function estimateEventLine(kind: string, d: Record<string, unknown> | null | undefined): string {
  const x = d && typeof d === 'object' ? d : {};
  const total = Number(x.total_cents) > 0 ? ' — $' + (Number(x.total_cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : '';
  if (kind === 'estimate_sent') return `Estimate sent${total}`;
  if (kind === 'estimate_deleted') return 'Draft estimate removed';
  if (kind === 'estimate_decided') return x.decision === 'approved' ? `Estimate approved${total}` : 'They passed on the estimate (Not now)';
  return 'Estimate';
}
