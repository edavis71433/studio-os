// ── The Trash for files, emptied (builder list item 218, Nov 12 review) ──────
// Once a file has been in a site's Trash for 30 days (lib/media_trash.ts), the hygiene sweep
// deletes it for good, oldest first: the stored file, then its row. Two kinds of file are
// not deleted, so no site breaks:
//   · one the live site still shows waits in the Trash until a publish takes it off, so
//     Back online and Publish again still find it;
//   · one the draft uses again (a restored version or an undo brought it back) comes out of
//     the Trash instead.
// A site whose uses can't all be read is left as it is, and the next run asks again.
//
// Builder item 491 (the Nov 29 review, file 06 finding 9): the run read the 100 oldest files past
// their 30 days, and a file it kept stayed first in line, so once 100 kept files sat at the front,
// nothing behind them was ever deleted, on any site. Now each file it looks at and keeps (the live
// site shows it, its site's uses couldn't be read, or deleting it failed) is stamped
// (presence_media.trash_looked_at, migration 0425), and the queue reads the files never looked at
// first, then the ones looked at longest ago. A kept file waits its turn behind the others.
// Builder item 674: one put back a moment before its turn is left alone, and isn't a failure; and a live site that
// couldn't be read keeps its files, where it read as showing none of them.
import { svc } from '../lib/db.ts';
import { FILE_TRASH_DAYS, deleteFromTrash, putBackUsed } from '../lib/media_trash.ts';

type Due = { id: string; site_id: string; storage_path: string | null; trashed_at: string; trash_looked_at?: string | null };
const rowsOf = <T,>(r: { ok?: boolean; json?: unknown }): T[] => (r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);

/** Delete for good up to `limit` files that have been in a Trash for 30 days. */
export async function runFileTrashPurge(limit = 100): Promise<{ due: number; deleted: number; kept_live: number; put_back: number; failed: number; skipped_unavailable?: true }> {
  const cutoff = new Date(Date.now() - FILE_TRASH_DAYS * 86_400_000).toISOString();
  // item 491: never looked at first, then the ones looked at longest ago, each by its 30 days
  const q = await svc(`presence_media?trashed_at=lte.${encodeURIComponent(cutoff)}&select=id,site_id,storage_path,trashed_at,trash_looked_at&order=trash_looked_at.asc.nullsfirst,trashed_at.asc&limit=${Math.max(1, Math.min(200, limit))}`);
  // before migration 0225 (no Trash) or 0425 (no stamp) the column is missing; round nine (builder item 677,
  // R1): any other failed read is a failed run the watchdog sees, not a quiet skip
  if (!q.ok) return /42703|PGRST204|trashed_at|trash_looked_at/.test(String(q.text || '')) ? { due: 0, deleted: 0, kept_live: 0, put_back: 0, failed: 0, skipped_unavailable: true } : { due: 0, deleted: 0, kept_live: 0, put_back: 0, failed: 1 };
  const due = rowsOf<Due>(q);
  if (!due.length) return { due: 0, deleted: 0, kept_live: 0, put_back: 0, failed: 0 };
  // the Files routes' own reads of what a site uses, loaded only when something is due
  const { liveMediaIdsIfRead, draftUses } = await import('../routes/assets.ts');
  const bySite = new Map<string, Due[]>();
  for (const d of due) bySite.set(d.site_id, [...(bySite.get(d.site_id) || []), d]);
  let deleted = 0, kept_live = 0, put_back = 0, failed = 0;
  const stamp = new Date().toISOString();
  for (const [siteId, files] of bySite) {
    const keep: string[] = [];   // item 491: looked at and kept, so it goes to the back of the line
    try {
      const [live, uses] = await Promise.all([liveMediaIdsIfRead({ id: siteId }), draftUses({ id: siteId })]);
      if (!uses.complete || !live) { failed++; keep.push(...files.map((f) => f.id)); continue; }   // a use, or a photo on the live site, that we couldn't see may be one of these: keep them all for now
      const again = files.filter((f) => uses.ids.has(f.id.toLowerCase()));
      if (again.length) put_back += (await putBackUsed(siteId, again.map((f) => f.id), null, 'the draft uses it again')).length;
      for (const f of files) {
        if (again.includes(f)) continue;
        if (live.has(f.id)) { kept_live++; keep.push(f.id); continue; }
        const done = await deleteFromTrash(siteId, f);
        if (done === 'deleted') {
          deleted++;
          console.log(JSON.stringify({ evt: 'file_trash_deleted', site_id: siteId, media_id: f.id, trashed_at: f.trashed_at }));
        } else if (done === 'failed') { failed++; keep.push(f.id); }
      }
    } catch (e) {
      failed++;
      keep.push(...files.map((f) => f.id));
      console.error('file trash purge failed:', siteId, (e as Error)?.message);
    } finally {
      if (keep.length) await svc(`presence_media?id=in.(${[...new Set(keep)].join(',')})&site_id=eq.${siteId}&trashed_at=not.is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ trash_looked_at: stamp }) }).catch(() => {});
    }
  }
  return { due: due.length, deleted, kept_live, put_back, failed };
}
