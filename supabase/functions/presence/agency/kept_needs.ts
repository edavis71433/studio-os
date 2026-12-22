// ── What a worker keeps of the studio's Needs you list ──────────────────────────
// The Nov 30 speed test: a run of the list is kept a minute, its rows two seconds and its count for the bell, in this
// worker's memory (agency/routes.ts keeps and reads them). A file of its own (builder item 761): after every write the
// router forgets them, and it must not load the studio's routes to do that. Where they never loaded, nothing is kept.
import type { PortfolioInput } from './portfolio.ts';
import { homeReach, type AgencyRole } from './auth.ts';

export const gathers = new Map<string, { at: number; p: Promise<PortfolioInput> }>();
export const needsTotals = new Map<string, { at: number; total: number }>();
export const needsRuns = new Map<string, { at: number; p: Promise<any> }>();
/** The Nov 30 speed test: every kept Needs-you run and shared gather in this worker, forgotten
 *  after any write it answers (index.ts), whoever made it: the list reads many tables, and a
 *  visitor's enquiry or a client's publish changes it as surely as the studio's own writes do. */
export function forgetKeptNeeds(): void { needsRuns.clear(); gathers.clear(); needsTotals.clear(); }   // Dec 21: the kept count too, or the bell counted a site moved to the Trash for up to 30 minutes

export const NEEDS_TOTAL_TTL_MS = 60_000;
export const NEEDS_TOTAL_KEEP_MS = 30 * 60_000;
/** Builder 783c: a kept total is per studio and per reach, so the badge never counts rows a teammate's role
 *  doesn't see (a Designer's Home has no money or deal rows). Builder 806 (round ten): and per reader, since the
 *  list holds the reader's own to-dos, so a teammate's total is theirs. The bell passes the role and the reader. */
export const needsKey = (agencyId: string, role: AgencyRole | string | null | undefined, reader: string | null | undefined) => `${agencyId}|${homeReach(String(role || '') as AgencyRole)}|${String(reader || '')}`;
/** The kept total for a page boot — never computed here. Null when none is kept. */
/** The count kept for the next page boot, as the route keeps it after each run (a seam for tests/presence/home_trash_nag_test.mjs). */
export function keepNeedsTotal(agencyId: string, role: AgencyRole | string | null | undefined, reader: string, total: number): void { needsTotals.set(needsKey(agencyId, role, reader), { at: Date.now(), total: Number(total) || 0 }); }
export function keptStudioNeedsTotal(agencyId: string, role: AgencyRole | string | null = 'owner', reader = ''): { total: number; fresh: boolean } | null {
  const hit = needsTotals.get(needsKey(agencyId, role, reader));
  if (!hit) return null;
  const age = Date.now() - hit.at;
  return age > NEEDS_TOTAL_KEEP_MS ? null : { total: hit.total, fresh: age < NEEDS_TOTAL_TTL_MS };
}
