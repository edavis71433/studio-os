// ── Data retention sweep — keep the analytics stores bounded ─────────────────
// Privacy-first + cost-conscious: raw first-party visits and GSC term detail are
// only useful recent; we prune the long tail on the ops cron. Aggregate rollups
// (signals) and business records are NOT touched here — only the high-volume,
// recency-only detail tables. Idempotent: a DELETE with a date floor removes only
// what's already past retention. Fail-safe: errors are swallowed (never block the
// cycle). Retention windows match the comments on the table definitions.
import { svc } from '../lib/db.ts';
import { clearOldSpam, SPAM_KEEP_DAYS } from '../lib/form_files.ts';

export const VISITS_DAYS = 180; // presence_visits — 6 months of first-party traffic (a report older than this says so: ops/monthly_report.ts)
const SEARCH_TERM_MONTHS = 13;  // presence_search_terms — 13 months (year-over-year headroom)
const SCHEDULED_RUNS_DAYS = 90; // presence_scheduled_runs — ops forensics window
const OPS_ERRORS_DAYS = 90;     // ops_errors — request-path error ledger
const THREAD_READS_DAYS = 180;  // presence_thread_reads — the Inbox's read marks (sales item 359; they were never cleared)
const INBOUND_HELD_DAYS = 30;  // presence_inbound_held — email that didn't land (sales item 202; lib/inbound_held.ts HELD_DAYS says the same)
const PAGE_ERRORS_DAYS = 30;    // ops_page_errors — a page's script errors (builder item 510; routes/page_errors.ts says the same)
export const SCOPED_ACCESS_DAYS = 90;   // builder item 605: presence_scoped_access_events — a row per studio call inside a client (4,272 by Nov 30, read 3 times ever), with the caller's address
const RATE_LIMIT_DAYS = 1;      // rate_limit_state — rows filed more than a day ago; a window longer than a day is filed under its end (lib/ratelimit.ts windowFiledAt, item 518)
const EVIDENCE_DAYS = 180;      // presence_evidence_runs, before migration 0193 — the old one-statement prune
const HEALTH_HISTORY_DAYS = 30; // item 206: findings, judgments and recommendations — readers use the latest per site
const HEALTH_PRUNE_RUNS = 500;  // item 206: runs cleared per tick at most, so one call stays well inside the API's 8 seconds
const HEALTH_DAYS = 400;        // presence_health_days — one small row per site per day; a year of trend lines
// Builder item 766: four that only grew. Who an update went to (presence_broadcast_sends) is the studio's own record and stays.
const STRIPE_EVENTS_DAYS = 90;  // stripe_webhook_events — what Stripe sent; it sends an event again for a month at most
const SCAN_CACHE_DAYS = 30;     // tool_scan_cache — a free tool's kept scan, counted from when it ran out
const TOOL_USAGE_MONTHS = 13;   // tool_usage_log — what each scan and AI answer cost, some with a visitor's address
const UPTIME_MONTHS = 25;       // presence_uptime_days — one small row per site per day; two whole years side by side
// Builder item 408: history nobody reads. Each site keeps its newest MOMENTS_KEEP moments (every
// reader takes 300 at most) and every dismissed one; audit_log keeps AUDIT_DAYS. Bites of
// HISTORY_BITE rows a table a tick, so the 130,000-row backlog goes over a day, never in one statement.
export const MOMENTS_KEEP = 500;
export const AUDIT_DAYS = 90;
export const HISTORY_BITE = 2000;

export async function runRetentionSweep(now: Date = new Date()): Promise<Record<string, boolean | number | null>> {
  const out: Record<string, boolean | number | null> = {};
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  const prune = async (key: string, path: string) => {
    try { const r = await svc(path, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); out[key] = r.ok; }
    catch { out[key] = false; }
  };

  await prune('visits', `presence_visits?ts=lt.${daysAgo(VISITS_DAYS)}`);

  // presence_search_terms older than 13 months (period is 'YYYY-MM')
  try {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - SEARCH_TERM_MONTHS, 1));
    const cutoffPeriod = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const r = await svc(`presence_search_terms?period=lt.${cutoffPeriod}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    out.search_terms = r.ok;
  } catch { out.search_terms = false; }

  // Growth-forever tables (round-5 audit): the ops ledger, the request-error
  // ledger, and the per-minute rate-limit windows all accumulated unbounded.
  await prune('scheduled_runs', `presence_scheduled_runs?created_at=lt.${daysAgo(SCHEDULED_RUNS_DAYS)}&status=in.(done,failed,skipped)`);
  await prune('ops_errors', `ops_errors?created_at=lt.${daysAgo(OPS_ERRORS_DAYS)}`);
  await prune('page_errors', `ops_page_errors?created_at=lt.${daysAgo(PAGE_ERRORS_DAYS)}`);   // builder item 510 (0500)
  await prune('inbound_held', `presence_inbound_held?created_at=lt.${daysAgo(INBOUND_HELD_DAYS)}`);   // sales item 202 (0520)
  await prune('thread_reads', `presence_thread_reads?last_seen_at=lt.${daysAgo(THREAD_READS_DAYS)}`);   // sales item 359: a read mark untouched this long goes
  await prune('scoped_access', `presence_scoped_access_events?created_at=lt.${daysAgo(SCOPED_ACCESS_DAYS)}`);   // builder item 605: the studio-visit record keeps 90 days
  await prune('rate_limit_state', `rate_limit_state?window_start=lt.${daysAgo(RATE_LIMIT_DAYS)}`);

  // Item 203: a message in Spam goes after SPAM_KEEP_DAYS (as long as the Inbox's Spam
  // shows it), and the files a visitor sent with it go first.
  try { out.spam_messages = await clearOldSpam(daysAgo(SPAM_KEEP_DAYS)); } catch { out.spam_messages = false; }

  // Dismissed notices: nothing ever DELETEd from presence_plan_notices, and a
  // dismissed row is both invisible AND the permanent holder of its unique
  // (client_id, kind, period) key — which is exactly the send-once ledger, so
  // pruning must be conservative. 400 days is deliberately longer than every
  // send-once window that matters (invoices remind on a 7-day floor, docs on a
  // 21-day window, wind-down completes at 60 days, booking slots are in the
  // past): deleting a dismissed row this old can re-enable at most a once-ever
  // nudge whose condition has genuinely persisted for 13+ months — which may
  // honestly speak again. With the recurrence fix, weekly-bucketed kinds
  // (support/deal/conn/site/retainer/task) now accrete one dismissed row per
  // active week; this is what keeps that table bounded. ACTIVE rows are never
  // touched — an unhandled ask has no expiry date.
  await prune('plan_notices', `presence_plan_notices?status=eq.dismissed&created_at=lt.${daysAgo(400)}`);

  // Free-tool submissions: the privacy policy promises inquiry/tool data is
  // "cleared out periodically" — this is the mechanism behind that sentence.
  // A lead that hasn't turned into a conversation in a year has no basis left.
  await prune('audit_leads', `audit_leads?created_at=lt.${daysAgo(365)}`);

  // Builder item 191: a fresh code is good for ten minutes; a day on, it goes. Before
  // migration 0197 there is no table (404): that is a skip, not a failure.
  try {
    const r = await svc(`presence_fresh_codes?expires_at=lt.${daysAgo(1)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (r.status === 404) out.skipped_fresh_codes = true; else out.fresh_codes = r.ok;
  } catch { out.fresh_codes = false; }

  // Health by day (0170): a pre-0170 environment 404s → recorded false, never throws.
  await prune('health_days', `presence_health_days?day=lt.${daysAgo(HEALTH_DAYS).slice(0, 10)}`);

  // Builder item 766. Months run from the first of one, so nothing newer than that many months ever goes.
  const monthsAgo = (m: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1)).toISOString().slice(0, 10);
  await prune('stripe_events', `stripe_webhook_events?received_at=lt.${daysAgo(STRIPE_EVENTS_DAYS)}`);
  await prune('scan_cache', `tool_scan_cache?expires_at=lt.${daysAgo(SCAN_CACHE_DAYS)}`);
  await prune('tool_usage', `tool_usage_log?created_at=lt.${monthsAgo(TOOL_USAGE_MONTHS)}`);
  await prune('uptime_days', `presence_uptime_days?day=lt.${monthsAgo(UPTIME_MONTHS)}`);

  // Builder item 408: moments past each site's newest 500 and audit rows past 90 days, in
  // bites, through presence_prune_history (0246). Before 0246 the function isn't there
  // (404): that is a skip, not a failure. A refused or failed call is a failed sweep.
  try {
    const r = await svc('rpc/presence_prune_history', { method: 'POST', body: JSON.stringify({ keep_moments: MOMENTS_KEEP, keep_audit_days: AUDIT_DAYS, max_rows: HISTORY_BITE }) });
    if (r.ok) { out.moments = Number(r.json?.moments ?? 0); out.audit_log = Number(r.json?.audit ?? 0); }
    else if (r.status === 404) out.skipped_history = true;
    else out.history = false;
  } catch { out.history = false; }

  // Evidence: needs "all but each site's latest run" — SQL, not REST.
  // Item 206: presence_prune_health (0193) clears health-check history older than 30
  // days: the runs (their findings and judgments go with them) and the recommendations,
  // which nothing ever cleared. It takes a bounded bite per call, so a backlog is worked
  // off over the next ticks and never as one long statement. Before 0193 the function
  // isn't there (404): the 0091 prune runs as it always has, on its old 180 days, since
  // its single statement couldn't clear a 30-day backlog inside the API's time limit.
  // A pre-0091 environment 404s on both → recorded false, never throws.
  try {
    const r = await svc(`rpc/presence_prune_health`, { method: 'POST', body: JSON.stringify({ keep_days: HEALTH_HISTORY_DAYS, max_runs: HEALTH_PRUNE_RUNS }) });
    if (r.ok) {
      out.evidence_runs = Number(r.json?.runs ?? 0);
      out.recommendations = Number(r.json?.recommendations ?? 0);
    } else if (r.status === 404) {
      const old = await svc(`rpc/prune_evidence_runs`, { method: 'POST', body: JSON.stringify({ keep_days: EVIDENCE_DAYS }) });
      out.evidence_runs = old.ok ? Number(old.json ?? 0) : false;
    } else out.evidence_runs = false;
  } catch { out.evidence_runs = false; }

  return out;
}
