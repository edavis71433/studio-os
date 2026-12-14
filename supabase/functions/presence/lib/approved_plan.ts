// ── The Approved Plan spine (L4.5) — ONE lifecycle for every approval-gated plan ─
// Studio OS has two executors that change things outside the customer's draft:
//   • Infrastructure Plans   (platform/plans.ts  → presence_infra_plans)
//   • Connected Write Plans   (connected/writes.ts → presence_connection_writes)
// They are DIFFERENT executors (DNS/hosting vs provider APIs) but they share the
// SAME lifecycle. This module is that shared spine — the single place the
// approval law, the decision transition, and the atomic execution claim live, so
// they can never drift apart or be re-implemented per feature.
//
//   Propose → Review → Approve → Atomic Claim → Execute → Verify → Audit → Rollback
//
// The executor may differ; the lifecycle does not.
import { svc } from './db.ts';

/** The canonical stages, for documentation + introspection. Terminal success is
 *  named by each executor ('applied' for infra, 'executed' for connected) — the
 *  spine covers the shared subset up to and including the atomic claim. */
export const APPROVED_PLAN_STAGES = ['proposed', 'approved', 'claimed', 'done', 'failed', 'abandoned'] as const;

/** The constitutional constant. Approval is a law, re-enforced by a DB CHECK on
 *  every plan table (presence_infra_plans, presence_connection_writes). */
export const REQUIRES_APPROVAL = true as const;

/** The plain-language fields EVERY approved plan carries — both InfraPlan and
 *  WritePlan structurally extend this, so "what/risk/reversible/approval" is one
 *  shape the customer reads the same way wherever a plan appears. */
export interface ApprovedPlanBase {
  title: string;
  summary: string;              // what changes and what does not, in sentences
  risk: string;                 // honest, plain words
  reversible: boolean;
  requires_approval: true;      // the constant (schema CHECK re-enforces)
}

/** The shared decision transition: a proposed plan is either approved or
 *  abandoned — nothing else, for any plan, ever. (Each route additionally gates
 *  the PATCH on status=proposed, so only an open plan can be decided.) */
export function decidePlan(decision: string): 'approved' | 'abandoned' | null {
  return decision === 'approve' ? 'approved' : decision === 'abandon' ? 'abandoned' : null;
}

/** The approval law as a predicate — an executor may run only an approved plan. */
export function isApproved(status: string): boolean { return status === 'approved'; }

const DEFAULT_STALE_MS = 2 * 60 * 1000;

/** The shared ATOMIC CLAIM: exactly one caller may execute an approved plan. It is
 *  a compare-and-swap on the executor's claim-timestamp column while the plan is
 *  still 'approved' — the winner gets the row, a concurrent/duplicate caller gets
 *  null (already claimed), and an INTERRUPTED claim becomes reclaimable after a
 *  staleness window so a plan is never wedged. Table-parameterized so every plan
 *  table reuses the identical guarantee.
 *  Returns the claimed row, or null if it could not be claimed. */
export async function claimApprovedPlan(opts: {
  table: string; id: string; siteId: string; claimColumn: string; select: string; staleMs?: number;
  /** Builder item 737 (review Dec 13, L04 #16): whether a claim left over the staleness window may be taken
   *  over. A run that did its outside step (a Google post) and then died before marking the outcome would be
   *  done twice by a press two minutes later. An executor whose step can't safely run twice passes false: a
   *  left-over claim then waits for a person who says to try again (staleClaimSince tells them when). */
  retryStale?: boolean;
}): Promise<any | null> {
  const cutoff = new Date(Date.now() - (opts.staleMs ?? DEFAULT_STALE_MS)).toISOString();
  const free = opts.retryStale === false ? `${opts.claimColumn}=is.null` : `or=(${opts.claimColumn}.is.null,${opts.claimColumn}.lt.${cutoff})`;
  const r = await svc(
    `${opts.table}?id=eq.${encodeURIComponent(opts.id)}&site_id=eq.${encodeURIComponent(opts.siteId)}&status=eq.approved&${free}&select=${opts.select}`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ [opts.claimColumn]: new Date().toISOString() }) },
  );
  return r.ok && Array.isArray(r.json) ? (r.json[0] || null) : null;
}

/** Builder item 737: when an approved plan's claim is older than the staleness window (a run that started and
 *  never finished), the time it was claimed; else null (unclaimed, claimed just now, or not readable). */
export async function staleClaimSince(opts: { table: string; id: string; siteId: string; claimColumn: string; staleMs?: number }): Promise<string | null> {
  const r = await svc(`${opts.table}?id=eq.${encodeURIComponent(opts.id)}&site_id=eq.${encodeURIComponent(opts.siteId)}&status=eq.approved&select=${opts.claimColumn}&limit=1`).catch(() => null);
  const at = r && r.ok && Array.isArray(r.json) ? r.json[0]?.[opts.claimColumn] : null;
  if (!at) return null;
  return Date.parse(String(at)) < Date.now() - (opts.staleMs ?? DEFAULT_STALE_MS) ? String(at) : null;
}

/** Release a claim after a run that didn't complete — the plan returns to
 *  approved-and-retryable (claim column cleared), optionally recording why. */
export async function releaseApprovedPlanClaim(table: string, id: string, claimColumn: string, extra: Record<string, unknown> = {}): Promise<void> {
  await svc(`${table}?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ [claimColumn]: null, ...extra }) });
}
