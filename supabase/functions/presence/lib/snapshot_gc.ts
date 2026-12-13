// ── Snapshot retention & GC (Presence CMS Phase 1, M7) ────────────────────────
// The CANONICAL retention algorithm. presence_snapshots is immutable + write-once
// and accrues a tail (mostly the safety snapshots draft_writer takes before every
// restore). This bounds that growth WITHOUT ever dropping a snapshot needed for
// recovery, publishing, or history.
//
// The decision is a PURE function (classifySnapshots) — no DB writes inside it —
// so every retention rule is unit-testable. reapSnapshots gathers the inputs and
// applies the decision. It errs toward RETENTION at every ambiguous point.
//
// A snapshot is KEPT when it is any of:
//   • the current live snapshot (latest live publish)
//   • among the most-recent N per site (recency floor; default 20 — covers the
//     working draft's safety snapshots + recent published versions)
//   • referenced by publish/rollback history (presence_publishes.snapshot_id)
//   • referenced by a scheduled publish (presence_scheduled_publishes.snapshot_id)
//   • referenced by a launch (presence_launches.snapshot_id / prev_snapshot_id)
//   • referenced by a preview share (presence_site_preview.snapshot_id)
//   • carrying an unparseable/absent created_at (can't classify → keep)
// Everything else — an OLD, wholly-unreferenced safety snapshot — is deletable.
//
// Defense in depth: the launch + preview FKs are RESTRICT and would refuse a
// referenced-snapshot delete even if the selector erred; publishes is set-null;
// scheduled has no FK and is protected solely here.

import { svc, svcPages, svcCount, mustRows } from './db.ts';

export const DEFAULT_SNAPSHOT_KEEP = 20;
export function snapshotKeepRecent(): number {
  const n = Number(Deno.env.get('SNAPSHOT_KEEP_RECENT'));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_SNAPSHOT_KEEP;
}

export interface SnapshotRow { id: string; site_id: string; created_at: string; }
export interface RetentionContext { liveIds: Set<string>; referencedIds: Set<string>; keepRecent: number; }
export interface RetentionDecision { keep: string[]; deletable: string[]; }

const stamp = (r: SnapshotRow): number => { const v = Date.parse(r.created_at); return Number.isFinite(v) ? v : -Infinity; };

/** PURE canonical retention decision. Accepts snapshots (may span sites — the
 *  recency floor is computed PER SITE) + the protected id sets. Returns which
 *  ids to keep vs. delete. Never reads or writes the DB. */
export function classifySnapshots(snapshots: SnapshotRow[], ctx: RetentionContext): RetentionDecision {
  const bySite = new Map<string, SnapshotRow[]>();
  for (const s of snapshots) {
    const arr = bySite.get(s.site_id); if (arr) arr.push(s); else bySite.set(s.site_id, [s]);
  }
  const keep: string[] = [];
  const deletable: string[] = [];
  for (const rows of bySite.values()) {
    // recency floor: the most-recent keepRecent by created_at (unparseable sink to
    // the bottom so they never steal a recent slot — they're kept anyway below).
    const recent = new Set([...rows].sort((a, b) => stamp(b) - stamp(a)).slice(0, Math.max(0, ctx.keepRecent)).map((r) => r.id));
    for (const r of rows) {
      const classifiable = Number.isFinite(Date.parse(r.created_at));
      if (!classifiable || ctx.liveIds.has(r.id) || ctx.referencedIds.has(r.id) || recent.has(r.id)) keep.push(r.id);
      else deletable.push(r.id);
    }
  }
  return { keep, deletable };
}

export interface SnapshotGcResult {
  ok: boolean; run_type: 'snapshot_gc';
  sites_scanned: number; considered: number; kept: number; deleted: number;
  /** a site left for another day because one of its reads failed or came back cut short */
  sites_unread?: number;
  error?: string;
}

const DELETE_CHUNK = 100;      // ids per DELETE request
const MAX_SITES_PER_TICK = 25; // bound a single cron tick
const DAY_MS = 86_400_000;

/** Round eight (Dec 13 review, L09 #3): where in the sites, ordered by id, a run's slice of
 *  `per` starts on day `dayIndex` (days since 1970, UTC). Each day takes the next slice and wraps,
 *  so every one of `total` sites is reached within ceil(total / per) days. Pure. */
export function siteSliceStart(total: number, dayIndex: number, per = MAX_SITES_PER_TICK): number {
  if (!Number.isFinite(total) || total <= per) return 0;
  const slices = Math.ceil(total / per);
  return (((Math.floor(dayIndex) % slices) + slices) % slices) * per;
}

/** One reference list, every row of it, or null. Ordered by when the rows were made, so a row
 *  added while the pages are read lands at the end and never shifts one out of the reading. */
const allRefs = async (path: string): Promise<any[] | null> => {
  const got = await svcPages(path, 'created_at.asc,id');
  return got && !got.truncated ? got.rows : null;
};

/** One bounded GC pass over a slice of the sites, a different slice each day (siteSliceStart).
 *  For each site it runs the canonical selector over that site's full snapshot list and every
 *  reference to it, and deletes only when every one of those reads came back whole: a read that
 *  failed or was cut short is the ambiguous point this file errs toward keeping at (L09 #2).
 *  Per-site isolated. `limit` caps the sites a run takes (never more than MAX_SITES_PER_TICK). */
export async function reapSnapshots(limit = 200, now = Date.now()): Promise<SnapshotGcResult> {
  const keepRecent = snapshotKeepRecent();
  const per = Math.max(1, Math.min(MAX_SITES_PER_TICK, limit));
  const res: SnapshotGcResult = { ok: true, run_type: 'snapshot_gc', sites_scanned: 0, considered: 0, kept: 0, deleted: 0 };

  // The sites in turn. It used to take the sites of the 200 oldest snapshots in the table, and a
  // publish keeps its snapshot for good, so once the oldest were all kept every run looked at the
  // same old sites and never reached a newer one (L09 #3).
  const total = await svcCount('presence_sites').catch(() => null);
  const start = siteSliceStart(total ?? 0, now / DAY_MS, per);
  const slice = async (offset: number, n: number) => mustRows<{ id: string }>(await svc(`presence_sites?select=id&order=id.asc&limit=${n}&offset=${offset}`), 'the sites');
  let sites: string[];
  try {
    const first = await slice(start, per);
    const wrap = start > 0 && first.length < per ? await slice(0, per - first.length) : [];
    sites = [...new Set([...first, ...wrap].map((r) => String(r.id)))];
  } catch { return { ...res, ok: false, error: 'the list of sites couldn’t be read' }; }   // nothing looked at, and the run says so
  res.sites_scanned = sites.length;

  for (const siteId of sites) {
    try {
      const [pubs, sched, launch, preview, snapsGot] = await Promise.all([
        allRefs(`presence_publishes?site_id=eq.${siteId}&snapshot_id=not.is.null&select=snapshot_id,status`),
        allRefs(`presence_scheduled_publishes?site_id=eq.${siteId}&snapshot_id=not.is.null&select=snapshot_id`),
        allRefs(`presence_launches?site_id=eq.${siteId}&select=snapshot_id,prev_snapshot_id`),
        svc(`presence_site_preview?site_id=eq.${siteId}&snapshot_id=not.is.null&select=snapshot_id`).then((r) => mustRows(r, 'the preview link')),
        svcPages(`presence_snapshots?site_id=eq.${siteId}&select=id,site_id,created_at`, 'created_at.asc,id'),
      ]);
      // every list whole, or this site waits for another day (counted, so the run's record says so)
      if (!pubs || !sched || !launch || !snapsGot || snapsGot.truncated) { res.sites_unread = (res.sites_unread || 0) + 1; continue; }

      const liveIds = new Set<string>(pubs.filter((p) => p.status === 'live').map((p) => String(p.snapshot_id)));
      const referencedIds = new Set<string>();
      for (const p of pubs) if (p.snapshot_id) referencedIds.add(String(p.snapshot_id));          // all publish/rollback history
      for (const s of sched) if (s.snapshot_id) referencedIds.add(String(s.snapshot_id));         // scheduled publishes
      for (const l of launch) { if (l.snapshot_id) referencedIds.add(String(l.snapshot_id)); if (l.prev_snapshot_id) referencedIds.add(String(l.prev_snapshot_id)); } // launches + rollback targets
      for (const v of preview) if (v.snapshot_id) referencedIds.add(String(v.snapshot_id));       // preview share

      const rows = snapsGot.rows as SnapshotRow[];
      res.considered += rows.length;
      const { keep, deletable } = classifySnapshots(rows, { liveIds, referencedIds, keepRecent });
      res.kept += keep.length;

      for (let i = 0; i < deletable.length; i += DELETE_CHUNK) {
        const chunk = deletable.slice(i, i + DELETE_CHUNK);
        // site-scoped DELETE (tenant guard); id-list bounded per request
        const del = await svc(`presence_snapshots?site_id=eq.${siteId}&id=in.(${chunk.join(',')})`, { method: 'DELETE' });
        if (del.ok) res.deleted += chunk.length;
      }
    } catch { res.sites_unread = (res.sites_unread || 0) + 1; }   // per-site isolated: one site's failure never stops the rest
  }

  return res;
}
