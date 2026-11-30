// ── Builder item 534: a site in the Trash pauses its plan; Restore brings it back ─────────
// Found in the parent's live check of Nov 30 2026: two test sites moved to the Trash at 07:43 UTC
// still counted as active plans, and Health read "11 Studio OS plans active" with them in. A real
// client must never keep paying for a site in the Trash. Now Move to trash pauses the client's
// plan (when no other site of theirs is still in a studio's list), and with a Stripe subscription
// pauses its collection too, so no invoice is charged; Restore resumes both.
// A plan the Trash paused carries the note 'site-in-trash', so it is never taken for a plan
// paused for payment trouble: the client isn't told about payment trouble (commerce/lifecycle.ts),
// Health and the weekly digest count it apart, and Stripe's daily check and its webhook leave it
// paused (commerce/entitlement_sync.ts). Never throws.
import { svc } from './db.ts';

/** The note on a plan the Trash paused. One word: it is matched exactly in filters. */
export const TRASH_PAUSE_NOTE = 'site-in-trash';
/** Was this plan paused because its site went to the Trash? Pure. */
export const isTrashPause = (note: unknown): boolean => String(note ?? '') === TRASH_PAUSE_NOTE;

const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
export type PlanMove = { plan: 'paused' | 'resumed' | 'kept' | 'none'; billing: 'paused' | 'resumed' | 'none' | 'failed' };

/** Stripe's collection paused (voiding each invoice while paused) or resumed. True when Stripe said yes. */
async function stripeCollection(subId: string, pause: boolean): Promise<boolean> {
  const { stripeConfigured, stripeProbe } = await import('../commerce/stripe.ts');
  if (!stripeConfigured()) return false;
  const r = await stripeProbe('POST', `subscriptions/${encodeURIComponent(subId)}`, pause ? { 'pause_collection[behavior]': 'void' } : { pause_collection: '' });
  return r.status >= 200 && r.status < 300;
}

/** Move to trash: pause the client's plan, unless another site of theirs is still in a studio's
 *  list. A plan that isn't active (already paused for payment trouble, lapsed, deleted) is left. */
export async function pausePlanForTrash(clientId: string | null | undefined, siteId: string): Promise<PlanMove> {
  const none: PlanMove = { plan: 'none', billing: 'none' };
  try {
    if (!clientId) return none;
    const sites = rowsOf<{ id: string }>(await svc(`presence_sites?client_id=eq.${clientId}&select=id&limit=20`));
    const others = sites.map((s) => String(s.id)).filter((id) => id !== siteId);
    if (others.length && rowsOf(await svc(`presence_agency_clients?site_id=in.(${others.join(',')})&status=eq.active&select=site_id&limit=1`)).length) return { plan: 'kept', billing: 'none' };
    const w = await svc(`presence_entitlements?client_id=eq.${clientId}&product=eq.presence&status=eq.active&select=stripe_subscription_id`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'paused', note: TRASH_PAUSE_NOTE }),   // actor is a person's id (uuid), so it is left as it is
    });
    const row = rowsOf<{ stripe_subscription_id?: string | null }>(w)[0];
    if (!row) return none;
    const sub = String(row.stripe_subscription_id || '');
    return { plan: 'paused', billing: sub ? ((await stripeCollection(sub, true).catch(() => false)) ? 'paused' : 'failed') : 'none' };
  } catch { return none; }
}

/** Restore: resume a plan the Trash paused, and its Stripe collection. Any other pause is left. */
export async function resumePlanFromTrash(clientId: string | null | undefined): Promise<PlanMove> {
  const none: PlanMove = { plan: 'none', billing: 'none' };
  try {
    if (!clientId) return none;
    const w = await svc(`presence_entitlements?client_id=eq.${clientId}&product=eq.presence&status=eq.paused&note=eq.${TRASH_PAUSE_NOTE}&select=stripe_subscription_id`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'active', note: '' }),   // note is never empty of a value: '' as before
    });
    const row = rowsOf<{ stripe_subscription_id?: string | null }>(w)[0];
    if (!row) return none;
    const sub = String(row.stripe_subscription_id || '');
    return { plan: 'resumed', billing: sub ? ((await stripeCollection(sub, false).catch(() => false)) ? 'resumed' : 'failed') : 'none' };
  } catch { return none; }
}
