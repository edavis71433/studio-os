// ── Media garbage collection (Presence CMS Phase 1, M6) ───────────────────────
// Deterministic, bounded cleanup of media the site no longer needs. TWO safe
// classes only — no destructive heuristics:
//
//  1. Soft-deleted rows past a retention window: an upload that didn't finish or was
//     refused, a copy nobody kept, and a file Replace or its Undo put away.
//     Not a file in the Trash (trashed_at, item 218): those wait their 30 days and
//     are emptied by ops/file_trash.ts, which keeps one the live site still shows.
//     Builder item 1010 (Dec 22): this said such a file had passed a check that nothing
//     uses it. One put away by Replace never had, and a cost's receipt and the files on
//     messages were deleted for good eight days later. Now everything that can name one
//     is asked first (namedSomewhere). While something names it, or that can't be read,
//     it stays; it is stamped (trash_looked_at, as the Trash does) and asked about again
//     a day later, so the files behind it have their turn. So is one the database won't let go.
//  2. Orphaned never-uploaded rows: createUpload issued a row + signed URL but
//     the object was never PUT (client abandoned). A storage HEAD proves the
//     object is absent (404) — a row pointing at nothing, safe to drop. Round eight
//     (Dec 13 review, L07 #3): only rows the upload check (lib/upload_check.ts) never
//     found in storage are candidates (checked_at, migration 0269), looked at every
//     run. It read the 100 oldest live files of all sites, once a day in a 15-minute
//     window: real files are the oldest, so the same 100 were asked about every day
//     and an abandoned upload behind them was never reached.
//
// Referenced media (deleted_at IS NULL with a real object) is NEVER a candidate
// in either class. Reaping is idempotent, per-row isolated, and bounded per tick.

import { svc, mustRows } from './db.ts';
import { BUCKET } from './media_facts.ts';
import { deleteStoredFile } from './media_trash.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

export const DEFAULT_GC_RETENTION_MS = 7 * 24 * 60 * 60_000; // soft-deleted grace: 7 days (undo window)
export const DEFAULT_GC_ORPHAN_MS = 48 * 60 * 60_000;        // never-uploaded grace: 48h
export function gcRetentionMs(): number { const n = Number(Deno.env.get('MEDIA_GC_RETENTION_MS')); return Number.isFinite(n) && n > 0 ? n : DEFAULT_GC_RETENTION_MS; }
export function gcOrphanMs(): number { const n = Number(Deno.env.get('MEDIA_GC_ORPHAN_MS')); return Number.isFinite(n) && n > 0 ? n : DEFAULT_GC_ORPHAN_MS; }

/** Pure eligibility: is a timestamp older than `graceMs` before now? Absent/unparseable → not eligible (fail-safe: keep). */
export function agedPast(ts: string | null | undefined, nowMs: number, graceMs: number): boolean {
  if (!ts) return false;
  const t = Date.parse(ts);
  return Number.isFinite(t) && nowMs - t >= graceMs;
}

export interface MediaRow { id: string; site_id: string; storage_path: string; deleted_at: string | null; created_at: string; metadata?: Record<string, unknown> | null; }

function objectPathOf(storagePath: string): string { return storagePath.replace(`${BUCKET}/`, ''); }

/** HEAD the object — true if it exists in storage, false on 404/any-non-2xx.
 *  Errs toward "exists" (return true) only on network error, so GC never reaps
 *  an orphan candidate it couldn't actually verify as absent. */
async function objectMissing(storagePath: string): Promise<boolean> {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${objectPathOf(storagePath)}`, {
      method: 'HEAD', headers: { Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE },
    });
    return r.status === 404 || r.status === 400; // storage 400s on an absent key
  } catch { return false; } // couldn't verify → treat as present (do not reap)
}

/** Builder item 1010: does anything still name a file Replace or its Undo put away? The site's draft and its live version,
 *  as the Trash asks (ops/file_trash.ts), and every place off the website's pages (lib/file_places.ts). A read that failed
 *  is a yes. A closed account's stored files went with it (commerce/erase.ts), so nothing of it is asked. */
function namedSomewhere(): (m: MediaRow) => Promise<boolean> {
  const sites = new Map<string, Promise<Set<string> | 'closed' | null>>();   // each site's own part is read once a run
  const usedOn = async (siteId: string): Promise<Set<string> | 'closed' | null> => {
    const s = mustRows<{ status?: string }>(await svc(`presence_sites?id=eq.${siteId}&select=status&limit=1`), 'the site')[0];
    if (!s || s.status === 'deleting') return 'closed';
    const { liveMediaIdsIfRead, draftUses } = await import('../routes/assets.ts');   // the Files routes' own reads, only when a file is due
    const [live, draft] = await Promise.all([liveMediaIdsIfRead({ id: siteId }), draftUses({ id: siteId })]);
    return live && draft.complete ? new Set([...live, ...draft.ids].map((x) => String(x).toLowerCase())) : null;
  };
  return async (m) => {
    try {
      if (!sites.has(m.site_id)) sites.set(m.site_id, usedOn(m.site_id));
      const used = await sites.get(m.site_id);
      if (used === 'closed') return false;
      if (!used || used.has(m.id.toLowerCase())) return true;
      const { filePlaces } = await import('./file_places.ts');
      return (await filePlaces(m.site_id, m.id)).length > 0 || await waitsToGoOut(m);
    } catch (e) { console.error('media clean-up: a file stays, where it is used could not be read:', m.id, (e as Error)?.message); return true; }
  };
}
/** A publish set for later and a staged launch go out with the photos they were kept with: with one of them gone, the whole
 *  publish fails when its time comes. One that went out or was called off keeps nothing here. */
async function waitsToGoOut(m: MediaRow): Promise<boolean> {
  const [later, staged] = await Promise.all([
    svc(`presence_scheduled_publishes?site_id=eq.${m.site_id}&status=eq.pending&snapshot_id=not.is.null&select=snapshot_id&limit=100`),
    svc(`presence_launches?site_id=eq.${m.site_id}&status=in.(draft,approved,scheduled)&snapshot_id=not.is.null&select=snapshot_id&limit=100`),
  ]);
  const ids = new Set([...mustRows<{ snapshot_id: string }>(later, 'what is set to go out later'), ...mustRows<{ snapshot_id: string }>(staged, 'the staged launches')].map((r) => r.snapshot_id));
  return ids.size > 0 && mustRows(await svc(`presence_snapshots?id=in.(${[...ids].join(',')})&media_manifest=cs.${encodeURIComponent(JSON.stringify([{ media_id: m.id }]))}&select=id&limit=1`), 'the versions that wait').length > 0;
}
const KEPT_WAITS_MS = 24 * 60 * 60_000;   // a kept file is asked about once a day
const RUN_MS = 6_000;                     // the rest wait for the next run, so the other chores of this tick have theirs

export interface MediaGcResult {
  ok: true; run_type: 'media_gc';
  soft_scanned: number; soft_reaped: number; soft_kept: number;
  orphan_scanned: number; orphan_reaped: number;
}

/** Run one bounded GC pass across BOTH classes. Global (all sites), oldest-first,
 *  per-row isolated (one failure never stops the rest). */
/** Builder item 412: is `nowMs` inside the one 15-minute window a day (03:00 to 03:15 UTC)
 *  when the never-uploaded check used to run? It asked storage about the same uploaded files every
 *  run (48 times an hour in the logs). Round eight: no longer the default, since the check asks
 *  only about files never found in storage; kept for callers that want the old timing. Pure. */
export function orphanWindow(nowMs: number): boolean {
  const d = new Date(nowMs);
  return d.getUTCHours() === 3 && d.getUTCMinutes() < 15;
}

export async function reapMedia(limit = 100, opts: { orphans?: boolean } = {}): Promise<MediaGcResult> {
  const now = Date.now();
  const orphans = opts.orphans ?? true;   // round eight: every run; the read below names only files never found in storage
  const lim = Math.max(1, Math.min(500, limit));
  const res: MediaGcResult = { ok: true, run_type: 'media_gc', soft_scanned: 0, soft_reaped: 0, soft_kept: 0, orphan_scanned: 0, orphan_reaped: 0 };

  // ── Class 1: soft-deleted past the retention window ──
  const softBefore = new Date(now - gcRetentionMs()).toISOString();
  const askedBefore = new Date(now - KEPT_WAITS_MS).toISOString();
  const soft = await svc(`presence_media?deleted_at=not.is.null&deleted_at=lte.${encodeURIComponent(softBefore)}&trashed_at=is.null&or=(trash_looked_at.is.null,trash_looked_at.lte.${encodeURIComponent(askedBefore)})&select=id,site_id,storage_path,deleted_at,created_at,metadata&order=deleted_at.asc&limit=${lim}`);
  const softRows: MediaRow[] = Array.isArray(soft.json) ? soft.json : [];
  res.soft_scanned = softRows.length;
  const named = namedSomewhere(), kept: string[] = [];
  for (const m of softRows) {
    if (!agedPast(m.deleted_at, now, gcRetentionMs())) continue; // belt-and-suspenders vs the SQL filter
    if (Date.now() - now > RUN_MS) break;
    try {
      // builder item 1010: only Replace and its Undo put away a file something may still name
      if ((m.metadata?.replaced_by || m.metadata?.rolled_back_to) && await named(m)) { kept.push(m.id); continue; }
      // round eight (report L07, small finding 16a): the row goes only once the stored file is gone
      // (already gone counts). A storage delete that failed was swallowed and the row deleted anyway,
      // so the file stayed in storage for good with nothing left pointing at it.
      if (m.storage_path && !(await deleteStoredFile(m.storage_path))) continue;
      const del = await svc(`presence_media?id=eq.${m.id}&deleted_at=not.is.null&trashed_at=is.null`, { method: 'DELETE' });
      if (del.ok) res.soft_reaped += 1; else kept.push(m.id);   // a project's file once taken out of it, say (0076)
    } catch { /* isolated: skip this row */ }
  }
  res.soft_kept = kept.length;
  if (kept.length) await svc(`presence_media?id=in.(${kept.join(',')})&deleted_at=not.is.null&trashed_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ trash_looked_at: new Date(now).toISOString() }) }).catch(() => null);

  // ── Class 2: never-uploaded orphans (row present, object absent, aged out) ──
  const orphanBefore = new Date(now - gcOrphanMs()).toISOString();
  // only files the upload check never found in storage (checked_at is null): a real file is marked
  // the first time it is read back, so it is never asked about here. Before 0269 the read is refused
  // (no checked_at): then no row is a candidate, and nothing is removed.
  const cand = orphans ? await svc(`presence_media?deleted_at=is.null&checked_at=is.null&created_at=lte.${encodeURIComponent(orphanBefore)}&select=id,site_id,storage_path,deleted_at,created_at&order=created_at.asc&limit=${lim}`).catch(() => null) : { ok: true, json: [] as MediaRow[] };
  const candRows: MediaRow[] = cand && cand.ok && Array.isArray(cand.json) ? cand.json : [];
  for (const m of candRows) {
    if (!agedPast(m.created_at, now, gcOrphanMs())) continue;
    if (!(await objectMissing(m.storage_path))) continue; // object EXISTS → a real, uploaded asset → keep
    res.orphan_scanned += 1;
    try {
      // guard the DELETE with deleted_at IS NULL so we never race a concurrent soft-delete, and with
      // checked_at IS NULL so a file the upload check found a moment ago is never taken
      const del = await svc(`presence_media?id=eq.${m.id}&deleted_at=is.null&checked_at=is.null`, { method: 'DELETE' });
      if (del.ok) res.orphan_reaped += 1;
    } catch { /* isolated */ }
  }

  return res;
}
