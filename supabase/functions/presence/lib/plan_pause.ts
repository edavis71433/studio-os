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
// Dec 13 2026 review, L07 #2: when Stripe refused to pause the card payments (or didn't answer),
// the plan read paused here while the card kept being charged, and nothing said so or tried again.
// Now the studio gets a Needs you line, and the billing check (runBillingReconcile) sends the pause
// to Stripe again until Stripe takes it, then takes the line down.
import { svc } from './db.ts';

/** The note on a plan the Trash paused. One word: it is matched exactly in filters. */
export const TRASH_PAUSE_NOTE = 'site-in-trash';
/** Was this plan paused because its site went to the Trash? Pure. */
export const isTrashPause = (note: unknown): boolean => String(note ?? '') === TRASH_PAUSE_NOTE;

const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
export type PlanMove = { plan: 'paused' | 'resumed' | 'kept' | 'none'; billing: 'paused' | 'resumed' | 'none' | 'failed' };

/** Stripe's collection paused (voiding each invoice while paused) or resumed. True when Stripe said yes. */
export async function stripeCollection(subId: string, pause: boolean): Promise<boolean> {
  const { stripeConfigured, stripeProbe } = await import('../commerce/stripe.ts');
  if (!stripeConfigured()) return false;
  const r = await stripeProbe('POST', `subscriptions/${encodeURIComponent(subId)}`, pause ? { 'pause_collection[behavior]': 'void' } : { pause_collection: '' });
  return r.status >= 200 && r.status < 300;
}

/** L07 #2: the studio's Needs you line for a plan in the Trash whose card Stripe is still charging.
 *  One per client plan; the money kind, so it sits on top. */
export const TRASH_BILLING_KIND = 'invoice_void_paid';
/** One line per move to the Trash (the day it moved): a later move gets a new key. */
export const trashBillingPeriod = (clientId: string, day: string = new Date().toISOString().slice(0, 10)): string => `trashbill:${clientId}:${day}`;

/** Does Stripe still collect on this subscription (no pause on it, and it is one that charges)? Pure. */
export function stripeStillCollecting(sub: { status?: unknown; pause_collection?: unknown } | null | undefined): boolean {
  if (!sub || typeof sub !== 'object') return false;
  return !sub.pause_collection && ['active', 'trialing', 'past_due', 'unpaid'].includes(String(sub.status || ''));
}

/** The words of that line, for the site's name. Pure. */
export function trashBillingCopy(siteName: string): { headline: string; body: string } {
  const name = String(siteName || '').trim() || 'a site in the Trash';
  return {
    headline: `Still charging for a site in the Trash: ${name}`.slice(0, 200),
    body: 'Its plan is paused here, but Stripe didn’t pause the card payments when it went to the Trash, so the card may still be charged. We try again every 15 minutes and take this line down once Stripe takes the pause. To stop it sooner, pause the subscription’s payments in Stripe.',
  };
}

async function tellStudioStillCharging(clientId: string, siteId: string, studioSiteId: string | null | undefined): Promise<void> {
  if (!studioSiteId) return;
  const [studio, client, site] = await Promise.all([
    svc(`presence_sites?id=eq.${studioSiteId}&select=client_id&limit=1`),
    svc(`clients?id=eq.${clientId}&select=name&limit=1`),
    svc(`presence_sites?id=eq.${siteId}&select=custom_domain&limit=1`),
  ]);
  const studioClient = String(rowsOf<{ client_id?: string }>(studio)[0]?.client_id || '');
  if (!studioClient) return;
  const copy = trashBillingCopy(String(rowsOf<{ name?: string }>(client)[0]?.name || rowsOf<{ custom_domain?: string }>(site)[0]?.custom_domain || ''));
  const { raiseNotice } = await import('./notice.ts');
  await raiseNotice({ siteId: studioSiteId, clientId: studioClient, kind: 'invoice_void_paid', period: trashBillingPeriod(clientId), headline: copy.headline, body: copy.body });   // TRASH_BILLING_KIND
}

/** L07 #2: the line comes down once Stripe pauses the payments, or the site is restored. */
export async function clearTrashBillingLine(clientId: string): Promise<void> {
  await svc(`presence_plan_notices?kind=eq.${TRASH_BILLING_KIND}&period=like.${encodeURIComponent(`trashbill:${clientId}:*`)}&status=eq.active`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => null);
}

/** Move to trash: pause the client's plan, unless another site of theirs is still in a studio's
 *  list. A plan that isn't active (already paused for payment trouble, lapsed, deleted) is left.
 *  `studioSiteId`: the studio's own site, told when Stripe won't pause the payments (L07 #2). */
export async function pausePlanForTrash(clientId: string | null | undefined, siteId: string, studioSiteId?: string | null): Promise<PlanMove> {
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
    const billing = sub ? ((await stripeCollection(sub, true).catch(() => false)) ? 'paused' : 'failed') : 'none';
    // L07 #2: the card may still be charged: the studio hears it, and the billing check tries again
    if (billing === 'failed') await tellStudioStillCharging(clientId, siteId, studioSiteId).catch(() => {});
    return { plan: 'paused', billing };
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
    await clearTrashBillingLine(clientId);   // L07 #2: back from the Trash, its payments are meant to run
    const sub = String(row.stripe_subscription_id || '');
    return { plan: 'resumed', billing: sub ? ((await stripeCollection(sub, false).catch(() => false)) ? 'resumed' : 'failed') : 'none' };
  } catch { return none; }
}
