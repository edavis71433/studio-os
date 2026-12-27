// ── Does a client's website answer right now, and has their studio been told? (builder item 946) ──
// The portal said "Your website is live", with a green tag, while the 15-minute check was getting no
// answer from it: only the studio's own pages read "Not answering". Two small things, loaded only when
// one of them is asked for:
//   howItStands  what the client's portal is told, by the one rule Sites and Home use (lib/site_live.ts);
//   keepTold     what the 15-minute rounds keep about an outage: whether the studio's email about it went.
//                The portal says the studio has been told only when it has.
import { svc } from './db.ts';
import { siteState } from './site_live.ts';
import { RESERVED_NAMES, readReservedJson, writeReservedJson } from './reserved_store.ts';

/** `down`: two checks in a row got no answer. `told`: the studio's email about this outage went out.
 *  `offline`: taken offline, or paused, on purpose. None of them: nothing against calling it live. */
export interface HowItStands { down?: true; told?: boolean; offline?: true }

/** Null when it can't be read, for the caller to say so: a website nobody could look up is never called live. */
export async function howItStands(siteId: string): Promise<HowItStands | null> {
  const q = await svc(`presence_sites?id=eq.${siteId}&select=edition,status,last_published_at,offline_at,uptime_fail_streak&limit=1`).catch(() => null);
  const row = q && q.ok && Array.isArray(q.json) ? q.json[0] : null;
  if (!row) return null;
  const s = siteState(row, row);
  if (s.key === 'offline' || s.key === 'paused') return { offline: true };
  if (!s.down && s.key !== 'down') return {};
  const kept = await readReservedJson(siteId, RESERVED_NAMES.downTold) as { told?: boolean } | null;
  return { down: true, told: kept?.told === true };
}

/** Kept by the rounds: false as an outage is confirmed and again when it ends, true once the studio's email
 *  went. A site nobody was ever told about has nothing to put back, and nothing is written for it. */
export async function keepTold(siteId: string, told: boolean): Promise<void> {
  if (!told && ((await readReservedJson(siteId, RESERVED_NAMES.downTold)) as { told?: boolean } | null)?.told !== true) return;
  await writeReservedJson(siteId, RESERVED_NAMES.downTold, { told, at: new Date().toISOString() }, 'system');
}
