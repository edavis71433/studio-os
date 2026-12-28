// ── A client's yes or no, when an answer of the database gets lost (sales item 458) ──
// Their answer to a proposal or an estimate is saved first, and what follows from it comes after: the deal's value, its history,
// the studio's line. The save could be done with nobody hearing it. The client then read that it hadn't worked, pressed again,
// was told that it stood, and the studio never heard. So a save with no answer is looked up by its own moment, and an answer that
// stands with no line in the deal's history gets everything that belongs to it on the next press of the same link.
import { svc } from './db.ts';
import { isUniqueViolation } from './contact_email.ts';

type Answer = Awaited<ReturnType<typeof svc>> | null;
const list = (r: Answer): any[] => (r?.ok && Array.isArray(r.json) ? r.json as any[] : []);
/** A question asked once more when nobody answered it. */
export async function askTwice(path: string): Promise<Answer> {
  const first = await svc(path).catch(() => null);
  return first?.ok ? first : await svc(path).catch(() => null);
}
/** The write that saves their answer. `one` finds the same row by what was written. Its rows (none: it had been answered or
 *  changed before); null when it isn't saved, or nobody can say. */
export async function saveTheirs(write: () => Promise<Answer>, one: string): Promise<any[] | null> {
  const up = await write().catch(() => null);
  if (up?.ok) return list(up);
  const now = await askTwice(one);
  return list(now).length ? list(now) : null;
}
/** Is there an answer from the last week with nothing in the deal's history about it? Unread is no. */
export async function untoldAnswer(siteId: string, dealId: string, kind: string, about: Record<string, string>, decidedAt: unknown): Promise<boolean> {
  if (!(Date.now() - Date.parse(String(decidedAt || '')) < 7 * 86_400_000)) return false;
  const said = await svc(`presence_deal_events?deal_id=eq.${dealId}&site_id=eq.${siteId}&kind=eq.${kind}${Object.entries(about).map(([k, v]) => `&detail->>${k}=eq.${v}`).join('')}&select=id&limit=1`).catch(() => null);
  return !!said?.ok && Array.isArray(said.json) && !said.json.length;
}
/** The line in the deal's history under its own number, so of two presses the one that writes it does the rest. False when the
 *  other one did. A line that couldn't be written stops nothing. */
export async function tellOnce(row: Record<string, unknown> & { id: string }): Promise<boolean> {
  for (let go = 0; go < 2; go++) {
    const r = await svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }).catch(() => null);
    if (r?.ok) return true;
    if (r && isUniqueViolation(r)) return go > 0;   // on the second go it is this press's own line, whose answer got lost
  }
  return true;
}
