// ── The kinds of activity a person writes on a deal (builder item 761) ─────────────
// In a file of its own because lib/list_filters.ts asks only this, and crm/deal_activity.ts, which still hands it out, brings
// 47 kB with it: the 15-minute job loaded that every time it ran, through the saved lists a broadcast can go to.

export type DealActivityKind = 'call' | 'email' | 'meeting' | 'note';
export const DEAL_ACTIVITY_KINDS: readonly DealActivityKind[] = ['call', 'email', 'meeting', 'note'];
export function isDealActivityKind(k: unknown): k is DealActivityKind {
  return typeof k === 'string' && DEAL_ACTIVITY_KINDS.includes(k as DealActivityKind);
}
