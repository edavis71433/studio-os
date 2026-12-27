// ── How long something put away is still kept ──
// For a website in the Trash (lib/site_trash.ts) and a file in it (lib/media_trash.ts). A file of its own: the 15-minute
// job loads the files' Trash each time, and took all of the websites' with it for these two sums (cold_start_size_505_test).
const DAY = 86_400_000;

/** When something put away at `at` goes for good, `days` later. Null for no date. Pure. */
export function goesAt(at: string | null | undefined, days: number): string | null {
  const t = Date.parse(String(at || ''));
  return Number.isFinite(t) ? new Date(t + days * DAY).toISOString() : null;
}

/** Whole days left before `at + days`, never below 0. Null for no date. Pure. */
export function daysLeft(nowIso: string, at: string | null | undefined, days: number): number | null {
  const end = goesAt(at, days);
  if (!end) return null;
  return Math.max(0, Math.ceil((Date.parse(end) - Date.parse(nowIso)) / DAY));
}
