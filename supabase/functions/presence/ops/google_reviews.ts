// ── The daily read of every ticked Google review (builder item 545) ─────────────────
// One hourly chore of the 15-minute job (routes/system.ts, ops/chore_cadence.ts 'google_reviews').
// Google's terms for the listing connection allow a copy of what it hands back to be kept only for
// a short while (30 days at most), so each run first deletes every copy no read has refreshed for
// GOOGLE_COPY_DAYS, then reads again, from Google, the ticked reviews of the sites whose copies are
// a day old (connected/gbp_reviews.ts refreshCopies): an edited review shows its new words, one
// Google took down goes, and the owner's reply on Google shows under it. A few sites a run, so a
// run stays short. Before migration 0531 there is no table: it skips and says so.
import { svc } from '../lib/db.ts';
import { GOOGLE_REFRESH_MS } from '../lib/google_reviews.ts';
import { dropOldCopies, readListingsDaily, refreshCopies, tableMissing } from '../connected/gbp_reviews.ts';

/** `failed` counts our own trouble (a read or a write of ours that didn't work), which marks the
 *  15-minute run failed. Google being busy, or a connection that needs a reconnect, is not ours. */
export async function runGoogleReviewsRefresh(limitSites = 10, nowMs = Date.now()): Promise<{ sites?: number; refreshed?: number; removed?: number; waiting?: number; listings?: number; listings_cut?: true; failed?: number; skipped_unmigrated?: true }> {
  const old = await dropOldCopies(nowMs);
  // builder item 692: each connected listing is read once a day, so its kept copy is never old; after the
  // reviews below, so a read of the listing never stands in the way of theirs
  const daily = () => readListingsDaily(nowMs).catch(() => ({ read: 0, failed: 1 }));
  if (old.missing) { const l = await daily(); return { skipped_unmigrated: true, ...(l.read ? { listings: l.read } : {}) }; }
  let failed = old.ok ? 0 : 1;
  const due = await svc(`presence_google_reviews?read_at=lt.${encodeURIComponent(new Date(nowMs - GOOGLE_REFRESH_MS).toISOString())}&select=site_id&order=read_at.asc&limit=500`).catch(() => null);
  if (tableMissing(due as never)) return { skipped_unmigrated: true };
  if (!due || !due.ok) return { failed: failed + 1 };
  const sites = [...new Set((Array.isArray(due.json) ? due.json : []).map((r: { site_id: string }) => String(r.site_id)))].slice(0, Math.max(1, limitSites));
  let refreshed = 0, removed = 0, waiting = 0;
  for (const id of sites) {
    const r = await refreshCopies(id, nowMs);
    refreshed += r.refreshed; removed += r.removed; failed += r.failed;
    if (r.stopped) waiting++;
  }
  const listings = await daily();
  failed += listings.failed;
  return { sites: sites.length, refreshed, removed, waiting, ...(listings.read ? { listings: listings.read } : {}), ...((listings as { cut?: true }).cut ? { listings_cut: true as const } : {}), ...(failed ? { failed } : {}) };
}
