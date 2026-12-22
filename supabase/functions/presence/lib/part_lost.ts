// ── A part that can't load costs only whoever asked for it (builder item 761) ─────────
// Most files load the first time they are asked for, so one that can't load no longer stops the server, and no alarm says
// so by itself. Whoever asked for it says what it means there, in plain words, and this writes it where a crash is
// (ops_errors, which Health counts and shows), so the alarm rings for it as it did when such a file stopped everything.
import { svc } from './db.ts';
import { BUILD } from './build_stamp.ts';   // builder item 564: the version it happened on

/** For the catch: writes which part was lost, and why, and answers null. Never throws. */
export const partLost = (part: string) => async (e: unknown): Promise<null> => {
  const detail = String((e as Error)?.stack || (e as Error)?.message || e).slice(0, 800);
  console.error(`[presence] ${part}: ${detail}`);
  await svc('ops_errors', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ kind: `presence:${part}`, detail, version: BUILD }) }).catch(() => null);
  return null;
};
/** The same, for a part whoever asked can't do without: writes it, then fails as the load did (builder item 984). */
export const partNeeded = (part: string) => async (e: unknown): Promise<never> => { await partLost(part)(e); throw e; };
