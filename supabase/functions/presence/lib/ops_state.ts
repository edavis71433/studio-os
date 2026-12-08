// ── The platform's one ops row (presence_ops_state, id 1) ─────────────────────
// Migration 0059 made it for the weekly digest (last_digest_at). Builder item 526 (migration
// 0335) keeps three more things on it, each the memory of one platform alarm, so an alarm is
// sent once and not every round:
//   hosting_checked_at, hosting_told   the credits watch (ops/hosting_watch.ts): when it last
//                                      looked, and the level it last emailed about this period
//   traffic_week                       the weekly read of each site's page views, for Health
//   mass_down_seen_at, mass_down_told_at, mass_down
//                                      the uptime round (monitor/heartbeat.ts): the first round in
//                                      a row where most sites failed, when the one alarm went, and
//                                      what that round saw
// Service role only: the table has row-level security on and no policy. Never throws.
import { svc } from './db.ts';

export interface OpsState {
  hosting_checked_at?: string | null;
  hosting_told?: { period?: string | null; level?: string | null; at?: string | null } | null;
  traffic_week?: unknown;
  mass_down_seen_at?: string | null;
  mass_down_told_at?: string | null;
  mass_down?: { checked?: number; failed?: number; at?: string; studios?: string[] } | null;
  /** builder item 551 (0356): the email service's figure for the month, the app's calls this
   *  month, the database's sizes, and the limits watch's memory (ops/limits_watch.ts) */
  email_use?: unknown;
  calls_month?: unknown;
  db_use?: unknown;
  limits_checked_at?: string | null;
  limits_told?: Record<string, { period?: string; level?: string; at?: string }> | null;
  /** builder item 501 (0426): the host's plan and the photo library's answer, read once a day,
   *  for the 5-minute alarm check (ops/outside_reads.ts) */
  outside_reads?: unknown;
  /** builder item 382 (0436): Google's daily allowance is used up until then (ops/rank_grid_scans.ts) */
  places_rest_until?: string | null;
  /** builder item 363 (0435): the studio's own domain as the daily watch saw it (ops/own_domain.ts) */
  own_domain?: unknown;
}

/** The ops row's columns asked for. An empty object when the row isn't there yet; null when the
 *  read failed, which before migration 0335 is every read of its columns (the database answers
 *  400 for a column it doesn't have), so a caller then does what it did before. */
export async function readOpsState(cols: string): Promise<OpsState | null> {
  const r = await svc(`presence_ops_state?id=eq.1&select=${cols}&limit=1`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return null;
  return ((r.json[0] as OpsState | undefined) || {});
}

/** Write these columns onto the ops row, making the row when it isn't there. True when written. */
export async function writeOpsState(cols: Partial<OpsState>): Promise<boolean> {
  const r = await svc('presence_ops_state?on_conflict=id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: 1, ...cols }),
  }).catch(() => null);
  return !!(r && r.ok);
}
