// ── The two stops Publish adds to the template's checks, in one place (builder item 680) ──────
// Review L14 #7 (Dec 13): Publish and the publish sheet stop on two things beyond the template's
// own checks: words and photos still exactly as Duplicate or a template copied them in (item 145),
// and a password page with no password on this site (item 196). The content map and the Health
// page ran the template's checks only, so they said "ready" and then Publish listed things to fix.
// Each of the three now adds the stops here. Changes the validation it is given, and returns it.
import { copiedBlockerFor } from './copied_record.ts';
import { pageLockBlockers, lockIdsIn } from './page_access.ts';
import { pageLocksFound } from '../routes/page_locks.ts';

type Validation = { ok: boolean; blockers: unknown[] };

export async function addPublishStops<V extends Validation>(siteId: string, content: unknown, mediaManifest: unknown[], v: V): Promise<V> {
  // item 145: nothing copied from another site goes live untouched unless the studio kept it
  const copied = await copiedBlockerFor(siteId, content as never, mediaManifest as never);
  if (copied) { v.blockers.push(copied); v.ok = false; }
  // item 196: a password page with no password on this site would be left off without a word
  const found = await pageLocksFound(siteId, lockIdsIn(content as never));
  if (found) for (const b of pageLockBlockers(content as never, found)) { v.blockers.push(b); v.ok = false; }
  return v;
}
