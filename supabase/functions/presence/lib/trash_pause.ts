// ── The Trash's word on a paused plan (builder items 534 and 761) ───────────────────
// In a file of its own so /status and the alarm check, which count by it every few minutes, needn't load the 8 kB that
// pauses and resumes a plan (lib/plan_pause.ts, which still answers with it).

/** The note on a plan the Trash paused. One word: it is matched exactly in filters. */
export const TRASH_PAUSE_NOTE = 'site-in-trash';
