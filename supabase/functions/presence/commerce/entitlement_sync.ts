// ── Entitlement sync + reconciliation (single writer of entitlement truth) ───
// applyEntitlementPatch is the ONE place a Stripe-derived patch is written onto
// presence_entitlements (used by the webhook's billing-sync AND the reconciler,
// so there is no second, drifting copy). runBillingReconcile is the safety net:
// webhooks can be missed (Stripe outage, our 500s exhausting retries, a livemode
// filter, a dropped delivery), and without a reconcile a customer could keep
// access after cancelling — or lose it after paying. It re-derives truth from
// Stripe on a schedule and corrects only real drift.
import { svc } from '../lib/db.ts';
import { raiseNotice } from '../lib/notice.ts';
import { sendEmail } from './account.ts';
import { stripeConfigured, retrieveSubscription } from './stripe.ts';
import { entitlementPatchFromSubscription } from './subscriptions.ts';
import type { EntitlementPatch } from './subscriptions.ts';
import { isTrashPause, stripeCollection, stripeStillCollecting, clearTrashBillingLine } from '../lib/plan_pause.ts';   // builder item 534: Stripe never wakes a plan the Trash paused; L07 #2: and it stops charging

const enc = encodeURIComponent;

/** Dec 13 2026 review, L03 #2: a plan the sweep lapsed because its 14 days of grace ran out stays
 *  lapsed while Stripe still says past due. Stripe's past due maps to active (with a grace date), so
 *  the billing check set it back to active a few minutes after each lapse, welcomed the client back,
 *  and the sweep lapsed it again: back and forth until Stripe cancelled. It comes back when Stripe
 *  says it is paid (no grace date), as before. Pure. */
export function graceRanOutHold(prior: { status?: unknown; grace_until?: unknown }, patch: { status?: unknown; grace_until?: unknown }, nowMs: number): boolean {
  if (String(prior.status || '') !== 'lapsed' || patch.status !== 'active' || !patch.grace_until) return false;
  const anchor = Date.parse(String(prior.grace_until || ''));
  return Number.isFinite(anchor) && anchor <= nowMs;
}

/** PATCH only the defined keys of a patch onto an existing entitlement row.
 *  Detects lapsed/paused → active reactivation and fires a one-per-month
 *  welcome-back (best-effort, never blocks the billing write). */
export async function applyEntitlementPatch(clientId: string, patch: EntitlementPatch): Promise<boolean> {
  // CP-3: reactivation detection — lapsed/paused → active gets a welcome-back.
  // L4: also read the prior grace_until to ANCHOR the grace clock (below).
  let priorStatus = '', priorGrace: string | null = null, priorNote: string | null = null;
  try {
    const pr = await svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence&select=status,grace_until&limit=1`);
    priorStatus = String(pr.json?.[0]?.status || '');
    priorGrace = pr.json?.[0]?.grace_until ?? null;
    // builder item 534: why a paused plan is paused (the Trash, or payment trouble)
    if (priorStatus === 'paused') priorNote = (await svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence&select=note&limit=1`)).json?.[0]?.note ?? null;
  } catch { /* */ }
  // builder item 534: a plan the Trash paused stays paused while its collection is paused at Stripe
  // (Stripe still calls the subscription active); only Restore resumes it (lib/plan_pause.ts)
  const trashHeld = priorStatus === 'paused' && isTrashPause(priorNote) && patch.status === 'active';
  // L03 #2: unpaid past its grace stays lapsed until Stripe says it is paid
  const graceHeld = graceRanOutHold({ status: priorStatus, grace_until: priorGrace }, patch, Date.now());
  const body: Record<string, unknown> = { status: trashHeld ? 'paused' : graceHeld ? 'lapsed' : patch.status };
  const carry: (keyof EntitlementPatch)[] = [
    'plan', 'term', 'founder', 'trial_ends_at', 'stripe_customer_id', 'stripe_subscription_id',
    'current_period_end', 'cancel_at_period_end', 'canceled_at', 'grace_until',
  ];
  for (const k of carry) if (patch[k] !== undefined) body[k] = patch[k] as unknown;
  // L4 — ANCHOR the grace clock to the FIRST past-due event. entitlementPatch-
  // FromSubscription resets grace_until to now+14 on EVERY past_due event, so the
  // 14-day window would slide forward forever and never expire. If we're still in
  // grace (incoming grace_until set) and an earlier anchor exists, keep the
  // earlier one so the window actually ends and enforcement can fire.
  if (patch.grace_until && priorGrace && Date.parse(priorGrace) < Date.parse(patch.grace_until)) {
    body['grace_until'] = priorGrace;
  }
  // L03 #2: the day it lapsed is written once, when it lapses (0550), and cleared when it comes back,
  // so the 60 days count from the lapse and not from the last time anything touched the row
  const willBe = String(body.status);
  if (willBe === 'lapsed' && priorStatus && priorStatus !== 'lapsed') body.lapsed_at = new Date().toISOString();
  else if (willBe !== 'lapsed' && priorStatus === 'lapsed') body.lapsed_at = null;
  const write = (b: Record<string, unknown>) => svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(b),
  });
  let r = await write(body);
  if (!r.ok && 'lapsed_at' in body) { const { lapsed_at: _gone, ...before0550 } = body; r = await write(before0550); }   // before 0550 the column isn't there
  const applied = r.ok && Array.isArray(r.json) && r.json.length > 0;
  // builder item 925: a plan that just stopped sends no more of its updates
  if (applied && priorStatus !== willBe && (willBe === 'lapsed' || willBe === 'paused')) await (await import('../lib/update_wait.ts')).holdUpdatesOfClient(clientId).catch(() => {});
  if (applied && !trashHeld && !graceHeld && patch.status === 'active' && (priorStatus === 'lapsed' || priorStatus === 'paused')) {
    try {
      const [siteQ, clQ] = await Promise.all([
        svc(`presence_sites?client_id=eq.${enc(clientId)}&select=id&limit=1`),
        svc(`clients?id=eq.${enc(clientId)}&select=email,name&limit=1`),
      ]);
      const { lifecycleCopy } = await import('./lifecycle.ts');   // builder item 505: the lifecycle and reminders code loads on first use
      const copy = lifecycleCopy('welcome_back', String(clQ.json?.[0]?.name || ''));
      // L5 — send-once: the welcome-back EMAIL rides the notice insert. Ask for
      // the inserted row back (ignore-duplicates → empty when it already exists
      // this month) and email ONLY when the notice is newly created. Without this
      // a pause→reactivate→pause→reactivate in one month re-emails every time.
      let freshNotice = false;
      if (siteQ.json?.[0]?.id) {
        freshNotice = await raiseNotice({ siteId: siteQ.json[0].id, clientId, kind: 'welcome_back', period: new Date().toISOString().slice(0, 7), headline: copy.headline, body: copy.body });
      }
      if (freshNotice && clQ.json?.[0]?.email) sendEmail(clQ.json[0].email, copy.subject, copy.html).catch(() => {});
    } catch { /* welcome-back is best-effort, never blocks billing truth */ }
  }
  return applied;
}

// Does the stored entitlement disagree with Stripe truth on a field that matters?
function driftsFrom(stored: any, patch: EntitlementPatch): string[] {
  const diffs: string[] = [];
  const norm = (v: unknown) => (v === undefined || v === null ? null : String(v));
  // grace_until is compared by PRESENCE, not exact value: the anchor (an earlier
  // date) is preserved by applyEntitlementPatch, so we only care that "in grace"
  // vs "not in grace" agrees with Stripe. This is the load-bearing check — if a
  // recovery webhook was missed, Stripe now reports active (patch.grace_until =
  // null) while the stored row still has a stale anchor; without this the
  // reconciler sees no drift and the lifecycle sweep would LAPSE a paying
  // customer when that stale anchor passes.
  const graceState = (v: unknown) => (v === undefined || v === null ? '' : 'in_grace');
  if (norm(stored.status) !== norm(patch.status)) diffs.push(`status ${stored.status}→${patch.status}`);
  if (patch.plan && norm(stored.plan) !== norm(patch.plan)) diffs.push(`plan ${stored.plan}→${patch.plan}`);
  if (norm(stored.cancel_at_period_end) !== norm(patch.cancel_at_period_end)) diffs.push('cancel_at_period_end');
  if (graceState(stored.grace_until) !== graceState(patch.grace_until)) diffs.push('grace_until');
  // period end can legitimately advance on renewal — treat only a value change as drift. Compared as moments:
  // the database answers "2026-12-01T00:00:00+00:00" and Stripe's works out as "2026-12-01T00:00:00.000Z", so a
  // string compare "corrected" every subscription on every run (Dec 13 2026 review, L02 #11; sales item 362)
  if (!sameMoment(stored.current_period_end, patch.current_period_end)) diffs.push('current_period_end');
  return diffs;
}
/** Two times as the same moment: both empty, or both readable and equal. Pure. */
export function sameMoment(a: unknown, b: unknown): boolean {
  const none = (v: unknown) => v === undefined || v === null || v === '';
  if (none(a) || none(b)) return none(a) && none(b);
  const ta = Date.parse(String(a)), tb = Date.parse(String(b));
  return Number.isFinite(ta) && Number.isFinite(tb) ? ta === tb : String(a) === String(b);
}

export interface ReconcileResult { checked: number; corrected: number; errors: number; skipped_no_stripe: boolean }

/** Scheduled reconciliation: for entitlements tied to a live Stripe subscription,
 *  re-derive truth from Stripe and correct real drift. Bounded; best-effort;
 *  never throws. A no-Stripe environment is a clean no-op. */
export async function runBillingReconcile(limit = 40): Promise<ReconcileResult> {
  if (!stripeConfigured()) return { checked: 0, corrected: 0, errors: 0, skipped_no_stripe: true };
  const now = new Date();
  // FAIRNESS (0091): order by the last_synced_at rotation cursor and stamp every
  // row considered. updated_at ordering starved subscription #limit+1 forever
  // (non-drifted rows never got PATCHed, so they permanently held the window).
  const COLS = 'client_id,status,plan,current_period_end,cancel_at_period_end,grace_until,stripe_subscription_id,note';   // note: builder item 534
  const lim = Math.max(1, Math.min(100, limit));
  let q = await svc(`presence_entitlements?product=eq.presence&status=in.(active,paused,lapsed)&stripe_subscription_id=not.is.null&select=${COLS}&order=last_synced_at.asc.nullsfirst&limit=${lim}`);
  const rows: any[] = Array.isArray(q.json) ? q.json : [];
  {
    const { stampCursor } = await import('../ops/scheduler.ts');
    await stampCursor('presence_entitlements', 'client_id', rows.map((r) => String(r.client_id)), { last_synced_at: now.toISOString() }, '&product=eq.presence');
  }
  let checked = 0, corrected = 0, errors = 0;
  for (const row of rows) {
    const subId = String(row.stripe_subscription_id || '');
    if (!subId) continue;
    if (row.status === 'paused' && isTrashPause(row.note)) {
      // builder item 534: paused by the Trash, not drift. Dec 13 2026 review, L07 #2: but Stripe must be
      // pausing its payments too. A pause Stripe refused when the site went to the Trash used to be
      // forgotten while the card kept being charged; it is sent again here until Stripe takes it.
      checked++;
      try {
        const sub = await retrieveSubscription(subId);
        if (!sub || sub.error || !sub.id) continue;
        // PR 696 review: paused in Stripe already, or ended: nothing is charging, so the line comes down
        if (!stripeStillCollecting(sub)) { await clearTrashBillingLine(String(row.client_id)); continue; }
        if (await stripeCollection(subId, true).catch(() => false)) {
          corrected++;
          await clearTrashBillingLine(String(row.client_id));
          console.log(`[reconcile] paused Stripe payments for client ${row.client_id} (${subId}): its site is in the Trash`);
        } else {
          errors++;
          console.error(`[reconcile] Stripe still charging client ${row.client_id} (${subId}) whose site is in the Trash; will try again`);
        }
      } catch (e) {
        const msg = String((e as Error)?.message || e);
        // a subscription Stripe no longer has charges nobody
        if (/no such subscription|resource_missing/i.test(msg)) { await clearTrashBillingLine(String(row.client_id)); continue; }
        errors++;
        console.error(`[reconcile] error re-pausing client ${row.client_id} (${subId}): ${msg}`);
      }
      continue;
    }
    checked++;
    try {
      const sub = await retrieveSubscription(subId);
      if (!sub || sub.error || !sub.id) { // a deleted/unreadable sub is not drift we can act on safely
        console.error(`[reconcile] could not read subscription ${subId} for client ${row.client_id} (skipped)`);
        continue;
      }
      const patch = entitlementPatchFromSubscription(sub, now);
      // L03 #2: lapsed after its unpaid grace, and Stripe still past due: that is no drift
      if (graceRanOutHold(row, patch, now.getTime())) continue;
      const diffs = driftsFrom(row, patch);
      if (diffs.length) {
        const ok = await applyEntitlementPatch(String(row.client_id), patch);
        if (ok) { corrected++; console.log(`[reconcile] corrected client ${row.client_id} (${subId}): ${diffs.join(', ')}`); }
        else { errors++; console.error(`[reconcile] FAILED to correct client ${row.client_id} (${subId}): ${diffs.join(', ')}`); }
      }
    } catch (e) {
      errors++;
      console.error(`[reconcile] error on client ${row.client_id} (${subId}): ${String((e as Error)?.message || e)}`);
    }
  }
  if (corrected || errors) console.log(`[reconcile] checked ${checked}, corrected ${corrected}, errors ${errors}`);
  return { checked, corrected, errors, skipped_no_stripe: false };
}
