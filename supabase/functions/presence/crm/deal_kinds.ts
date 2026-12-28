// ── The kinds of activity a person writes on a deal (builder item 761) ─────────────
// In a file of its own because lib/list_filters.ts asks only this, and crm/deal_activity.ts, which still hands it out, brings
// 47 kB with it: the 15-minute job loaded that every time it ran, through the saved lists a broadcast can go to.

export type DealActivityKind = 'call' | 'email' | 'meeting' | 'note';
export const DEAL_ACTIVITY_KINDS: readonly DealActivityKind[] = ['call', 'email', 'meeting', 'note'];
export function isDealActivityKind(k: unknown): k is DealActivityKind {
  return typeof k === 'string' && DEAL_ACTIVITY_KINDS.includes(k as DealActivityKind);
}
/** Sales item 454: the kinds that are talking to somebody. A note is the studio's own, so no "last contacted" day counts
 *  one: it made a deal nobody had written to read "last contacted today", and took its first job, to write back, away. */
export const TALK_KINDS: readonly DealActivityKind[] = ['call', 'email', 'meeting'];
export function isTalkKind(k: unknown): boolean { return TALK_KINDS.includes(k as DealActivityKind); }
