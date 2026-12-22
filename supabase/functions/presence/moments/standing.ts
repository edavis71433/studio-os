// ── The notes that stand right now (builder item 914) ───────────────────────
// The rule is contract.ts notesNow; this reads what it goes by. The count of what is still missing is asked for only
// before the first publish, and only for a note that goes by it: working it out takes the drawing code
// (lib/unfinished.ts), which Home's notes would otherwise load on every fresh server (item 761).
import { goByCount, notesNow } from './contract.ts';
import { publishedOnce } from '../lib/site_live.ts';
import { lazyRoutes } from '../lib/lazy.ts';
import type { SiteRow } from '../lib/site.ts';
const { unfinishedSectionsOf } = lazyRoutes(() => import('../lib/unfinished.ts'));

/** These notes without the ones that aren't true right now. A count that can't be read promises nothing. */
export async function standingNotes<T extends { moment_key?: unknown }>(site: SiteRow, notes: T[], beside = false): Promise<T[]> {
  const published = publishedOnce(site);
  return notesNow(notes, published, !published && goByCount(notes) ? await unfinishedSectionsOf(site).catch(() => null) : null, beside);
}
