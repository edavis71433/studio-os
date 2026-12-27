// ── The one reminder a client gets about a proposal, agreement or estimate (sales item 390) ──
// Three days after one goes out, commerce/lifecycle.ts runSalesDocReminders sends the client one gentle
// reminder. Nothing on a screen said so and nothing turned it off. Settings, Automations now lists it with a
// switch (routes/auto_reminders.ts). On unless the studio turned it off, as it always was; kept in one
// reserved row (lib/reserved_store.ts), no column.
import { readReservedJsonOrThrow, RESERVED_NAMES } from './reserved_store.ts';

/** On unless it was turned off. Pure. */
export const docRemindersOnFrom = (stored: unknown): boolean => !(stored && typeof stored === 'object' && (stored as { on?: unknown }).on === false);

/** Whether this studio's reminders go: null when it can't be read, so a sender waits rather than send for a
 *  studio that turned them off. `seen` keeps one run to one read a studio. */
export async function docRemindersOn(siteId: string, seen?: Map<string, boolean | null>): Promise<boolean | null> {
  if (seen?.has(siteId)) return seen.get(siteId)!;
  const on = await readReservedJsonOrThrow(siteId, RESERVED_NAMES.docReminders).then(docRemindersOnFrom, () => null);
  seen?.set(siteId, on);
  return on;
}
