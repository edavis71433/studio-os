// ── The alarm check's two outside answers, kept on the ops row (builder item 501) ─────────
// The Nov 29 review (file 15, finding 6): the 5-minute alarm check took 1.7 s though its database
// part took a hundredth of a second, because it asked the host for the plan and the photo library
// whether its key works. Both answers were kept "once per worker" (lib/netlify.ts, lib/stock/
// health.ts), and almost every check met a new worker, so nearly all 294 checks a day called out
// twice. Now a daily chore asks both and keeps the answers on the platform's one ops row
// (presence_ops_state.outside_reads, migration 0426), and the 5-minute check reads them there, in
// the one read of that row it already made for Health's readings (ops/limits_watch.ts), so it costs
// no trip of its own. The Health page still asks both fresh, waiting for the host's count, as before.
// When nothing is kept yet, or what is kept is more than OUTSIDE_STALE_MS old (the daily chore
// failing), the check asks fresh as it did before, and keeps that: it never goes blind. When
// neither service is set up there is nothing outside to ask, and nothing is read or kept.
// Neither answer decides the alarm itself (routes/system.ts judgeHealth reads only the database's
// counts); they fill the Health page's Hosting and Stock photos lines and the health answer.
import { SLOT_GRACE_MS } from './chore_cadence.ts';   // builder item 751
import { readHostCredits, HOST_COUNT_WAIT_MS, type HostCredits } from '../lib/host_credits.ts';
import { netlifyConfigured } from '../lib/netlify.ts';
import { stockHealth, type StockHealth } from '../lib/stock/health.ts';
import { stockProvider } from '../lib/stock/registry.ts';
import { readOpsState, writeOpsState } from '../lib/ops_state.ts';

/** The daily chore asks again once this long has passed since the kept answers. */
export const OUTSIDE_READS_EVERY_MS = 24 * 3_600_000;
/** Past this, the 5-minute check stops trusting the kept answers and asks fresh. */
export const OUTSIDE_STALE_MS = 26 * 3_600_000;

export interface OutsideReads { at: string; host: HostCredits | null; stock: StockHealth | null }

/** The kept answers, if the value is one. Pure. */
export function keptOutsideReads(v: unknown): OutsideReads | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.at !== 'string' || !Number.isFinite(Date.parse(r.at))) return null;
  const obj = (x: unknown) => (x && typeof x === 'object' ? x : null);
  return { at: r.at, host: obj(r.host) as HostCredits | null, stock: obj(r.stock) as StockHealth | null };
}

/** Builder items 754 and 1210: what GitHub said about the daily copies and the nightly run is kept beside these
 *  (ops/outside_copies.ts), so writing fresh answers keeps it. Pure. */
function keepingGithub(fresh: OutsideReads, was: unknown): OutsideReads {
  const { github, files } = (was && typeof was === 'object' ? was : {}) as { github?: unknown; files?: unknown };
  return { ...fresh, ...(github === undefined ? {} : { github }), ...(files === undefined ? {} : { files }) } as OutsideReads;
}

/** How old the kept answers are, in ms; Infinity when there are none. Pure. */
export function outsideAge(r: OutsideReads | null, nowMs: number): number {
  return r ? Math.max(0, nowMs - Date.parse(r.at)) : Infinity;
}

/** Is either outside service set up (a host token, a photo key)? Without one there is nothing to ask. */
export function outsideConfigured(): boolean {
  return netlifyConfigured() || stockProvider().available();
}

/** Ask both outside services now, side by side (the host's count waited for up to `waitMs`). */
export async function readOutsideNow(nowIso: string, waitMs: number): Promise<OutsideReads> {
  const [host, stock] = await Promise.all([
    netlifyConfigured() ? readHostCredits(nowIso, { waitMs }).catch(() => null) : Promise.resolve(null),
    stockHealth().catch(() => null),
  ]);
  return { at: nowIso, host, stock };
}

/** The outside calls; tests swap them. */
export const outsideDeps = { readNow: readOutsideNow };

/** The 5-minute check's answers, from what the ops row holds (`row`: the kept value as read, or
 *  null when the row couldn't be read, as before migration 0426): the kept ones while they are under
 *  a day and a bit old, else fresh (without waiting on the host's count, as before), kept for the
 *  next check when the row can hold them. Never throws. */
export async function outsideForCheck(nowIso: string, row: { outside_reads?: unknown } | null): Promise<{ host: HostCredits | null; stock: StockHealth | null; kept: boolean }> {
  if (!outsideConfigured()) return { host: null, stock: await stockHealth().catch(() => null), kept: false };   // nothing set up: no call goes out
  const kept = row ? keptOutsideReads(row.outside_reads) : null;
  if (kept && outsideAge(kept, Date.parse(nowIso)) < OUTSIDE_STALE_MS) return { host: kept.host, stock: kept.stock, kept: true };
  const fresh = await outsideDeps.readNow(nowIso, 0);
  if (row) await writeOpsState({ outside_reads: keepingGithub(fresh, row.outside_reads) }).catch(() => false);   // before 0426 the row can't hold it: asked fresh each time, as before
  return { host: fresh.host, stock: fresh.stock, kept: false };
}

/** The daily chore: ask both once a day and keep the answers. Counts only. */
export async function runOutsideReads(nowIso = new Date().toISOString(), given?: { outside_reads?: unknown } | null): Promise<{ read?: number; kept?: boolean; skipped_not_due?: true; skipped_unmigrated?: true }> {
  const row = given === undefined ? await readOpsState('outside_reads').catch(() => null) : given;   // `given`: the hourly job's own read of the row (ops/outside_copies.ts)
  if (!row) return { skipped_unmigrated: true };   // before migration 0426 (no column): the check asks fresh, as before
  // builder item 751: a few minutes' grace, so the daily read keeps its hour
  if (outsideAge(keptOutsideReads(row.outside_reads), Date.parse(nowIso)) < OUTSIDE_READS_EVERY_MS - SLOT_GRACE_MS) return { skipped_not_due: true };
  const fresh = await outsideDeps.readNow(nowIso, HOST_COUNT_WAIT_MS);
  const value = keepingGithub(fresh, row.outside_reads), kept = await writeOpsState({ outside_reads: value });
  if (given && kept) given.outside_reads = value;   // what the row holds now, for the rest of the same job
  return { read: 1, kept };
}
