// ── /commerce/* — plans, billing and the account (L1) ─────────────────────────
// A public-safe bounded context, handled (like /agency) BEFORE the client/staff
// 401: the price list and the Stripe echoes need no sign-in. Self-serve sign-up
// is closed (builder item 199): its routes answer one fixed reply. The authed
// routes inside (subscription, billing portal, first-run) require a signed-in
// caller and resolve their own site via RLS.
//
// Flow:
//   GET  /commerce/plans            (public)  the catalog + prices
//   POST /commerce/signup           (public)  closed: one fixed "sign-up is closed" reply (item 199)
//   POST /commerce/verify           (public)  closed, the same reply
//   GET  /commerce/checkout-status  (public)  closed, the same reply
//   GET  /commerce/subscription     (authed)  the caller's plan/status/renewal
//   POST /commerce/portal           (authed)  Stripe billing portal (manage/cancel/change)
//   GET  /commerce/first-run        (authed)  has the owner hidden their welcome list?
//   POST /commerce/first-run/dismiss(authed)  dismiss the welcome
//   GET  /commerce/example-data     (authed)  are the trial's example rows still here? (benchmark 12)
//   POST /commerce/example-data/remove (authed) delete exactly those rows
//
// handleCommerce answers for the CALLER. A signed-in route asked in a client's
// context (?client=) never reaches it: index.ts sends it through the scope gate to
// routes/commerce_scoped.ts instead. Only the public routes ignore a scope.
import { paidHeadline } from '../../_shared/paid_words.ts';   // sales item 283
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { timingSafeEqual } from '../../_shared/hmac.ts';   // builder item 397: secrets compared the careful way
import { svc, asUser } from '../lib/db.ts';
import { paidCentsFromStripe } from '../lib/paid_amount.ts';   // sales item 236
import { raiseNotice, raiseNoticeDetailed } from '../lib/notice.ts';
import { noticeDismissible } from '../lib/inbox_feed.ts';
import { resolveSite } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import {
  PLANS, planByKey, isPlanKey, isTerm, displayPrice, grantFounder, editionFor, FOUNDERS_OPEN, planWords,
} from '../commerce/catalog.ts';
import { supportFor } from '../commerce/support.ts';
import { sendEmail } from '../commerce/account.ts';
import { provisionForSignup } from '../commerce/provision.ts';
import { exampleDataCounts, removeExampleData } from '../commerce/example_data.ts';
import { entitlementPatchFromSubscription } from '../commerce/subscriptions.ts';
import type { EntitlementPatch } from '../commerce/subscriptions.ts';
import { stripeConfigured, createBillingPortal } from '../commerce/stripe.ts';
import { requestDeletion, cancelDeletion, coolingOffDays } from '../commerce/deletion.ts';
import { applyEntitlementPatch } from '../commerce/entitlement_sync.ts';
import { isServiceRetainerMeta, applyRetainerSync } from '../commerce/retainers.ts';
import { checkAiCeiling } from '../commerce/metering.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { requireFresh } from '../lib/fresh_code.ts';   // builder item 191
import { studioZone, localClock } from '../lib/studio_clock.ts';
import { dayLabel } from '../lib/recurring_invoices.ts';

const TRIAL_DAYS = 14;

// ── PUBLIC: the catalog ─────────────────────────────────────────────────────
function planPayload(founder: boolean) {
  return PLANS.map((p) => {
    const price = p.selfServe && p.monthly != null ? {
      founder,
      monthly: displayPrice(p.key, 'monthly', founder),
      annual: displayPrice(p.key, 'annual', founder),
      list_monthly: displayPrice(p.key, 'monthly', false),
      list_annual: displayPrice(p.key, 'annual', false),
    } : null;
    return {
      key: p.key, name: p.name, tagline: p.tagline, edition: p.edition,
      self_serve: p.selfServe, trial_eligible: p.trialEligible, features: p.features, price,
    };
  });
}

function handlePlans(cors: Record<string, string>) {
  // Phase P: every plan ships its SERVICE tier (onboarding/support/AI/implementation/
  // training/maintenance) so software and service packages can never drift apart.
  const plans = planPayload(grantFounder()).map((p: any) => ({ ...p, support: supportFor(p.key) }));
  // builder item 412: public and the same for everyone, so a browser keeps it five minutes
  return json({ data: { founders_open: FOUNDERS_OPEN, trial_days: TRIAL_DAYS, plans } }, 200, { ...cors, 'Cache-Control': 'public, max-age=300' });
}

// ── PUBLIC: self-serve sign-up is closed (builder item 199, Nov 15 2026) ──────
// Studios add their clients and invite them, and the studio publishes no prices,
// so nobody makes an account by themselves. The three routes that served the old
// sign-up pages (signup.html, and welcome.html's email confirm and checkout poll)
// answer one fixed reply. It is the same for every request: nothing is read from
// the body and no email is looked up, so the answer can't tell whether an email
// has an account. Invites (lib/workspace.ts), Add a customer and + New site make
// accounts the studio's way, and no checkout starts here any more.
const SIGNUP_CLOSED = { error: 'signup_closed', message: 'Studio OS accounts are made by the studio that looks after your website. Ask them to invite you.' };
function signupClosed(cors: Record<string, string>) {
  return json(SIGNUP_CLOSED, 410, cors);
}

// ── AUTHED: subscription summary ────────────────────────────────────────────
async function handleSubscription(jwt: string, cors: Record<string, string>) {
  const site = await resolveSite(jwt);
  if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
  const r = await svc(`presence_entitlements?client_id=eq.${encodeURIComponent(site.client_id)}&product=eq.presence&select=plan,status,term,founder,trial_ends_at,current_period_end,cancel_at_period_end,grace_until&limit=1`);
  const ent = r.json?.[0];
  if (!ent) return json({ error: 'no_subscription', message: 'No subscription found for this account.' }, 404, cors);
  const def = planByKey(String(ent.plan));
  // The customer's AI position for the month — a calm true/false, NEVER a number
  // or a dollar figure (Law 13). Lets the billing surface say "AI generation for
  // this month is used up — resets next month" honestly.
  // Bug hunt I2 (Nov 10): is a closing of the account already asked for? Settings shows it on
  // every visit, with its real date and the Cancel button; the open request was kept
  // (commerce/deletion.ts) but nothing read on load carried it. Read alongside the rest; a
  // failed read leaves the field out rather than claim there is none.
  const delP = svc(`presence_account_deletions?client_id=eq.${encodeURIComponent(site.client_id)}&status=in.(pending,executing)&select=scheduled_for,status&order=requested_at.desc&limit=1`).catch(() => null);
  const ceiling = await checkAiCeiling(site.client_id);
  const aiPooled = ceiling.ceiling_usd == null;   // pooled-by-contract plan → no hard cap
  const aiAtLimit = ceiling.allowed === false;
  // Does this customer ALSO have agency SERVICE billing (invoices), which is
  // billed SEPARATELY from this software subscription? Keep the two distinct.
  // sales item 360: Studio OS's own invoices (presence_invoices, by the customer); it read the old
  // pre-Studio OS table, so a client billed here never saw the line
  let invCount = (await svc(`presence_invoices?customer_client_id=eq.${encodeURIComponent(site.client_id)}&deleted_at=is.null&select=id&limit=1`)).json;
  // sales item 383: a first deposit waiting on a job that isn't theirs in name yet is on their portal's list too
  if (Array.isArray(invCount) && !invCount.length) invCount = (await (await import('../lib/customer_invoices.ts')).waitingInvoicesOf(String(site.client_id), 'id,site_id', 1)) || [];
  const del = await delP;
  const open = del && del.ok && Array.isArray(del.json) ? (del.json[0] || null) : undefined;
  return json({ data: {
    billing_type: 'saas',   // this is the Studio OS SOFTWARE subscription (distinct from agency service invoices)
    plan: ent.plan, plan_name: planWords(ent.plan) || def?.name || ent.plan, status: ent.status, term: ent.term,   // item 426: the Sites words ("Website + tools"), never the catalog's "Presence"
    founder: ent.founder === true, trial_ends_at: ent.trial_ends_at, current_period_end: ent.current_period_end,
    cancel_at_period_end: ent.cancel_at_period_end === true, in_grace: !!ent.grace_until, grace_until: ent.grace_until,
    can_manage_billing: !!ent.plan && (def?.selfServe ?? false),
    ai_pooled: aiPooled, ai_at_limit: aiAtLimit,   // calm position, no numbers
    has_service_billing: Array.isArray(invCount) && invCount.length > 0,   // → see /client/billing
    ...(open === undefined ? {} : { deletion: open ? { scheduled_for: open.scheduled_for, status: open.status } : null }),
  } }, 200, cors);
}

// ── AUTHED: Stripe billing portal (manage / cancel / change plan) ───────────
async function handlePortal(jwt: string, cors: Record<string, string>) {
  const site = await resolveSite(jwt);
  if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
  if (!stripeConfigured()) return json({ error: 'billing_unavailable', message: 'Billing management isn’t available on this environment.' }, 503, cors);
  const r = await svc(`presence_entitlements?client_id=eq.${encodeURIComponent(site.client_id)}&product=eq.presence&select=stripe_customer_id&limit=1`);
  const customerId = r.json?.[0]?.stripe_customer_id;
  if (!customerId) return json({ error: 'no_billing', message: 'This account isn’t on a paid subscription — there’s nothing to manage yet.' }, 409, cors);
  try {
    // bug hunt I9: back to where "Manage billing" was pressed, on the app's own address (the
    // marketing domain's forward to the app is not promised for every page)
    const app = (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
    const portal = await createBillingPortal(String(customerId), `${app}/settings.html#billing`);
    return json({ data: { url: portal.url } }, 200, cors);
  } catch (e) {
    return json({ error: 'portal_failed', message: 'We couldn’t open billing management just now.', detail: String((e as Error).message || e) }, 502, cors);
  }
}

// ── AUTHED: has the owner hidden their welcome list? ────────────────────────
// The builder draws the list's steps itself (presence.html, renderTodoLine) and
// reads only `dismissed` here, so this is one read of the owner's own row.
async function handleFirstRun(jwt: string, cors: Record<string, string>) {
  const site = await resolveSite(jwt);
  if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
  const fr = await asUser(jwt, `presence_first_run?site_id=eq.${site.id}&select=dismissed&limit=1`);
  return json({ data: { dismissed: fr.json?.[0]?.dismissed === true } }, 200, cors);
}

// ── AUTHED: the commercial capacity notice (the calm "outgrown your plan" card) ──
async function handleNotices(jwt: string, cors: Record<string, string>) {
  const site = await resolveSite(jwt);
  if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
  // R-fix F2: the four client-portal kinds (0116) are BELL items, not plan items.
  // The card renders `notices[0]` when nothing matches its priority list, so they
  // showed up as a plum "outgrown your plan" card with a See-plans → pricing CTA.
  // The card filters them too (presence.html PLAN_CARD_EXCLUDE); excluding them
  // HERE additionally stops a chatty client from crowding a real billing notice
  // out of this read's top-3 window. This endpoint has exactly one consumer (that
  // card) — the bell rail reads its notices from /portal/feed, unfiltered.
  // R-fix F3: this card is the THIRD dismiss surface, and it was the one that
  // LIED — it swallowed the route's 409 and removed the card anyway, so the
  // operator watched a protected notice vanish and found it back on reload.
  // NOTICE_PRIORITY can surface protected kinds, so the card needs the same
  // `dismissible` truth Today's list gets: read `period` (the only thing that can
  // tell an unpaid-invoice reminder from an ordinary deal follow-up) and derive
  // the flag from the ONE shared rule — never a second copy of the list.
  const r = await asUser(jwt, `presence_plan_notices?site_id=eq.${site.id}&status=eq.active&kind=not.in.(client_message,client_upload,client_request,client_approval)&select=id,kind,period,headline,body,created_at&order=created_at.desc&limit=3`);
  const notices = (r.ok && Array.isArray(r.json)) ? r.json.map((n: any) => ({
    id: n.id, kind: n.kind, headline: n.headline, body: n.body,
    dismissible: noticeDismissible(n.kind, n.period),
    actions: ['upgrade', 'learn_more', 'dismiss'], // the only three, ever
  })) : [];
  return json({ data: { notices } }, 200, cors);
}

// M2 — dismiss the ONE notice the customer clicked, not every active notice.
// The card can surface several notices over time (capacity, trial, lapse); the
// old dismiss-all silently cleared unseen lifecycle notices whose send-once had
// already fired, so they never reappeared. Scope the PATCH to {id} AND the
// caller's own client_id (svc bypasses RLS, so the ownership check is explicit).
//
// This is also the route behind Today's "Done" button on the Needs-you list, so
// it is now the enforcement point for WHAT MAY NOT BE HIDDEN. The client already
// declines to draw the button for a protected row (the feed ships a `dismissible`
// flag derived from the same rule), but a hand-rolled POST must not be able to
// hide an unpaid invoice, a failed payment, a lapsed account, a pending deletion,
// a site that is down, or a failed publish. The row is READ first — the kind and
// period are what decide, and only the row itself can be trusted for those.
async function handleNoticeDismiss(req: Request, jwt: string, cors: Record<string, string>) {
  const site = await resolveSite(jwt);
  if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
  let body: any = null;
  try { body = await req.json(); } catch { body = null; }
  const id = body && typeof body.id === 'string' ? body.id.trim() : '';
  if (id) {
    const q = await svc(`presence_plan_notices?id=eq.${encodeURIComponent(id)}&client_id=eq.${encodeURIComponent(site.client_id)}&status=eq.active&select=id,kind,period&limit=1`);
    if (!q.ok || !Array.isArray(q.json)) return json({ error: 'read_failed', message: 'We couldn’t check that one just now. Nothing changed. Try again in a moment.' }, 502, cors);
    const row = q.json[0];
    // not the caller's own active notice → nothing to dismiss (never leak whose it is)
    if (!row) return json({ error: 'not_found', message: 'That item isn’t on your list.' }, 404, cors);
    if (!noticeDismissible(row.kind, row.period)) {
      return json({
        error: 'not_dismissable',
        message: 'This one can’t be cleared by hand — it clears itself the moment it’s genuinely resolved.',
      }, 409, cors);
    }
  }
  const scope = id
    ? `id=eq.${encodeURIComponent(id)}&client_id=eq.${encodeURIComponent(site.client_id)}&status=eq.active`
    // no id (legacy caller): fall back to dismissing this client's capacity card
    // only — never the lifecycle notices, which must run their course.
    : `client_id=eq.${encodeURIComponent(site.client_id)}&kind=eq.capacity&status=eq.active`;
  // builder item 677 (F369): "dismissed" only once it is, in the scoped route's words
  const up = await svc(`presence_plan_notices?${scope}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) });
  if (!up.ok) return json({ error: 'unavailable', message: 'We couldn’t clear that just now. Nothing changed.' }, 502, cors);
  return json({ data: { dismissed: true } }, 200, cors);
}

async function handleFirstRunDismiss(jwt: string, cors: Record<string, string>) {
  const site = await resolveSite(jwt);
  if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
  const up = await svc('presence_first_run?on_conflict=site_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ site_id: site.id, dismissed: true }),
  });
  if (!up.ok) return json({ error: 'write_failed', message: 'That didn’t save, so the list is still here. Try again in a moment.' }, 502, cors);   // builder item 677 (F388)
  return json({ data: { dismissed: true } }, 200, cors);
}

// ── SYSTEM: billing-sync (called by the stripe-webhook, secret-gated) ───────
// The webhook owns Stripe signature verification (the payment truth); it then
// delegates the business action here, where every secret already lives (service
// role, Netlify). This keeps provisioning in ONE place (commerce/provision.ts)
// instead of duplicating it into the webhook's bundle. Idempotent: the webhook
// already dedups by event id, and provisioning itself is rerunnable.
const BILLING_SYNC_SECRET = Deno.env.get('BILLING_SYNC_SECRET') || Deno.env.get('SCHEDULER_SECRET') || '';

async function businessNameFor(clientId: string): Promise<string> {
  const r = await svc(`clients?id=eq.${encodeURIComponent(clientId)}&select=name&limit=1`);
  return String(r.json?.[0]?.name || '').slice(0, 120);
}

// ── SYSTEM: invoice-paid echo (called by the stripe-webhook, secret-gated) ──
// WHY A ROUTE AND NOT A RESEND CALL IN THE WEBHOOK. When a service invoice or
// deposit is paid, three things must happen for the operator, and the webhook
// function can do NONE of them properly:
//
//   1. the notice must go through raiseNotice — the webhook wrote it with a raw
//      db() POST, which skips the Web Push at lib/notice.ts, so the one event
//      most worth buzzing a phone for was the only notice that never did;
//   2. the operator must be EMAILED (`grep -c sendEmail` in stripe-webhook: 0);
//   3. the recipient must come from studioRecipient's fallback chain, because
//      presence_identity.email is blank on the studio's own site.
//
// The webhook is a deliberately thin, single-purpose function: no lib/ imports,
// no Resend key, no VAPID keys, no brand loader. Inlining a "minimal Resend
// call" there would buy an UNBRANDED email that still has no push, still has no
// fallback recipient, and would put the platform's mail credentials into a
// second function's secret set. Everything needed already lives here, and the
// webhook already has a paved path for exactly this delegation
// (forwardBillingSync → /commerce/billing-sync, same secret, same shape). So the
// echo is a route, and the webhook stays the source of PAYMENT truth only.
//
// The body carries an id, never facts: the invoice is re-read from the database,
// so a leaked secret cannot forge an amount or a payee.
async function handleInvoicePaidEcho(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!BILLING_SYNC_SECRET || !timingSafeEqual(req.headers.get('x-commerce-secret') || '', BILLING_SYNC_SECRET)) {
    return json({ error: 'forbidden' }, 403, cors);
  }
  let body: any = null;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const invoiceId = String(body?.invoice_id || '');
  if (!UUID_RE.test(invoiceId)) {
    return json({ error: 'bad_request' }, 400, cors);
  }
  return json({ data: await invoicePaidEcho(invoiceId) }, 200, cors);
}

// ── The client's receipt goes out once (sales item 130) ─────────────────────
// It used to ride the studio's notice: sent only when that notice was new. When the
// main server was down while the webhook worked, the webhook wrote the notice itself
// (its floor), so when the echo finally ran the notice was old and the receipt never
// went out. Now whoever claims presence_invoices.receipt_sent_at first sends it, the
// echo here or the daily check (commerce/stripe_check.ts) for one the echo missed.
// 'unknown': the column isn't there yet (before APPLY-0235), so the receipt rides the
// notice as before.
async function claimReceipt(invoiceId: string): Promise<{ gate: 'claimed' | 'taken' | 'unknown'; at: string }> {
  const at = new Date().toISOString();
  const r = await svc(`presence_invoices?id=eq.${invoiceId}&status=eq.paid&receipt_sent_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ receipt_sent_at: at }) }).catch(() => ({ ok: false, json: null }));
  if (!r.ok) return { gate: 'unknown', at };
  return { gate: Array.isArray(r.json) && r.json.length ? 'claimed' : 'taken', at };
}
/** A receipt that didn't go out lets go of its claim, so the daily check tries again. */
async function releaseReceipt(invoiceId: string, at: string): Promise<void> {
  await svc(`presence_invoices?id=eq.${invoiceId}&receipt_sent_at=eq.${encodeURIComponent(at)}`, { method: 'PATCH', body: JSON.stringify({ receipt_sent_at: null }) }).catch(() => {});
}

/** Everything a paid invoice owes the people around it: the studio's line, push and email
 *  (once, on the line's created flag), the client's receipt (once, on its own claim), the
 *  deposit's checklist tick and the deal's move to Won (both safe to repeat). The webhook
 *  reaches it through POST /commerce/invoice-paid; the daily check calls it directly for a
 *  payment whose message never came, and for a receipt that never went out. An id only:
 *  the invoice is re-read here, so no caller can assert an amount or a payee. */
/** Sales item 147: the email the payer gave Stripe at checkout, as the webhook recorded it
 *  (stripe_payments.email): by the payment that paid the invoice (paid_ref, APPLY-0188), else the
 *  newest paid record for the invoice. '' when there is none. */
export async function payerEmailFromStripe(invoiceId: string, paidRef: string): Promise<string> {
  const ok = (v: unknown) => { const s = String(v || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ''; };
  if (paidRef && /^[A-Za-z0-9_]+$/.test(paidRef)) {
    const r = await svc(`stripe_payments?stripe_payment_intent=eq.${encodeURIComponent(paidRef)}&select=email&order=created_at.desc&limit=1`).catch(() => ({ ok: false, json: [] }));
    const hit = r.ok && Array.isArray(r.json) ? ok(r.json[0]?.email) : '';
    if (hit) return hit;
  }
  const r = await svc(`stripe_payments?invoice_id=eq.${encodeURIComponent(invoiceId)}&select=email&order=created_at.desc&limit=1`).catch(() => ({ ok: false, json: [] }));
  return r.ok && Array.isArray(r.json) ? ok(r.json[0]?.email) : '';
}

/** Sales item 350 (review L12 #15): how long after the paid line a retry may still send the studio's email. */
export const PAID_MAIL_RETRY_MS = 2 * 86400_000;
/** PR 712 review S2: when the paid email's own claim first ran, written once in presence_stripe_checks (APPLY-0235).
 *  A line older than it was told by the old code. Infinity when it can't be read: no retry is claimed then. */
async function paidMailSince(): Promise<number> {
  const r = await svc('presence_stripe_checks?subject=eq.paidmail:since&select=checked_at&limit=1').catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return Infinity;
  const at = Date.parse(String((r.json[0] as { checked_at?: unknown } | undefined)?.checked_at || ''));
  if (Number.isFinite(at)) return at;
  const now = new Date().toISOString();
  await svc('presence_stripe_checks?on_conflict=subject', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ subject: 'paidmail:since', checked_at: now, outcome: 'same' }) }).catch(() => null);
  return Date.parse(now);
}
export async function invoicePaidEcho(invoiceId: string): Promise<Record<string, unknown>> {
  // paid_ref (APPLY-0188) names the Stripe payment, which is where the payer's email is (sales item 147)
  const inv = (await svc(`presence_invoices?id=eq.${invoiceId}&status=eq.paid&select=id,site_id,deal_id,title,amount_cents,purpose,paid_ref,stripe_payment_link_id&limit=1`).then((r) => r.ok ? r : svc(`presence_invoices?id=eq.${invoiceId}&status=eq.paid&select=id,site_id,deal_id,title,amount_cents,purpose&limit=1`))).json?.[0];
  if (!inv) return { ignored: true, reason: 'not_paid_or_unknown' };
  const clientId = (await svc(`presence_sites?id=eq.${encodeURIComponent(String(inv.site_id))}&select=client_id&limit=1`)).json?.[0]?.client_id;
  if (!clientId) return { ignored: true, reason: 'no_owner_client' };
  // Sales item 227 (Nov 29 2026 review): a paid invoice takes no more money. When an older link
  // that was replaced paid it (a late fee or a change made a new one, and the client had the old
  // page open), the link the invoice holds now stayed live, and the button in the corrected email
  // could take a second payment. Whatever paid it, the stored link is switched off here; when the
  // stored link is the one that paid, Stripe has already closed it and this changes nothing.
  // Every paid echo comes here: the webhook's, and the daily check's for a payment it found.
  let linkOff: boolean | null = null;
  if (inv.stripe_payment_link_id) {
    const { deactivatePaymentLink } = await import('../commerce/stripe.ts');
    linkOff = await deactivatePaymentLink(String(inv.stripe_payment_link_id)).catch(() => false);
    if (linkOff === false) console.warn(`[invoice-paid] the stored pay link of paid invoice ${inv.id} may still be live (Stripe didn't confirm it off)`);
  }
  // Sales item 226: the client's word that they paid another way is answered now
  {
    const { clearSaidPaid } = await import('./invoice_changes.ts');
    await clearSaidPaid({ id: String(inv.site_id), client_id: String(clientId) }, String(inv.id)).catch(() => {});
  }

  // A DEPOSIT IS NOT A SEPARATE FLOW — it is presence_invoices.purpose='deposit'
  // (0086). It is, however, a different SENTENCE: "Deposit — $500 from Jordan
  // Ellis" is the thing Eric actually wants to read, and "Invoice paid" is not.
  const isDeposit = inv.purpose === 'deposit';
  // sales item 236: what was paid, which on a rare day is not what the invoice asked
  const paidCents = (await paidCentsFromStripe(String(inv.paid_ref || '')).catch(() => null)) ?? (Number(inv.amount_cents) || 0);
  const amount = '$' + (paidCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const what = String(inv.title || (isDeposit ? 'Deposit' : 'Invoice'));
  // WHO paid — the deal's contact, so the subject line names a person. Purely
  // decorative: every line below degrades to a correct, less specific sentence.
  // The same read also carries the two facts the sends below need: whether the
  // deal has been CONVERTED yet (audit #10 — a paid, unconverted deal means
  // "Start building now"), and the payer's EMAIL (the client receipt).
  let who = '';
  let payerEmail = '';
  let unconverted = false;   // true only when a deal exists and is NOT yet a customer
  let signedDeal = false;    // sales item 350 (review 04 #13a): an agreement on the deal is signed
  let contactId = '';
  let contactHadEmail = true;
  try {
    if (inv.deal_id) {
      const deal = (await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&select=title,contact_id,converted_client_id&limit=1`)).json?.[0];
      if (deal) unconverted = !deal.converted_client_id;
      if (deal && unconverted) signedDeal = ((await svc(`presence_contracts?deal_id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&status=eq.signed&deleted_at=is.null&select=id&limit=1`)).json || []).length > 0;
      if (deal?.contact_id) {
        const contact = (await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${inv.site_id}&select=name,email&limit=1`)).json?.[0];
        who = String(contact?.name || '').slice(0, 80);
        payerEmail = String(contact?.email || '').trim();
        contactId = String(deal.contact_id);
        contactHadEmail = !!payerEmail;
      }
      if (!who) who = String(deal?.title || '').slice(0, 80);
    }
  } catch { /* the money landed either way */ }
  // Sales item 147 (Nov 22 2026 review): no email on the deal's contact (the studio copied the
  // pay link and texted it) meant no receipt, though the thank-you page promised one. Stripe
  // collected the payer's email at checkout and the webhook kept it (stripe_payments.email); it
  // is used for the receipt, and saved on a contact that has none, so the next email reaches
  // them too. The studio's line says so (savedEmail below).
  let stripeEmail = '';
  let savedEmail = false;
  if (!payerEmail) {
    stripeEmail = await payerEmailFromStripe(String(inv.id), String(inv.paid_ref || '')).catch(() => '');
    if (stripeEmail) {
      payerEmail = stripeEmail;
      if (contactId && !contactHadEmail) {
        const saved = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${inv.site_id}&or=(email.is.null,email.eq.)&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ email: stripeEmail }) }).catch(() => ({ ok: false, json: [] }));
        savedEmail = !!(saved.ok && Array.isArray(saved.json) && saved.json[0]);
      }
    }
  }

  const headline = paidHeadline(inv, amount, who);   // sales item 283: the payment hook's own line says the same
  // raiseNoticeDetailed, not a raw insert: same unique (client_id, kind, period)
  // row the webhook wrote before, PLUS the Web Push it was silently skipping,
  // PLUS the created-flag that is the send-once gate for the email below.
  // period is the invoice id, so a Stripe retry re-raises nothing and re-sends
  // nothing. The THREE-WAY outcome matters to the caller: 'created' and
  // 'exists' both mean the operator has been (or already was) told, but
  // 'failed' means they have NOT — and the webhook must be able to tell the
  // difference, because it skips its own in-app floor whenever this route
  // answers 2xx. A hollow 200 ("notice":false, nobody told, nothing retries)
  // was exactly how a recorded payment stayed invisible.
  const outcome = await raiseNoticeDetailed({
    siteId: String(inv.site_id), clientId: String(clientId), kind: 'invoice_paid', period: `paid:${inv.id}`,
    headline,
    // Item 115: a paid invoice is the best moment to ASK for a review — an offer in
    // words, never an automatic send (a deposit isn't: the work hasn't happened yet).
    body: (isDeposit ? 'The deposit landed. You can start the work.' : 'The payment landed — nothing else to do. A good moment to ask them for a review, from your Reviews tab.')
      + (stripeEmail ? ` There was no email on the deal’s contact, so the receipt went to ${stripeEmail}, the address they gave Stripe${savedEmail ? ', and it is now on their contact' : ''}.` : ''),
  });
  const fresh = outcome === 'created';

  let emailed = false;
  let receipted = false;
  // Sales item 350 (review L12 #15): the studio's email has a once-only claim of its own, a hidden ledger row
  // (`paidmail:<invoice>`), taken just before the send and let go when it fails. It went only when the line
  // above was new, so a run cut between the line and the email (Stripe's retry, or the daily check, finds the
  // line) never sent it; the client's receipt was given its own claim for the same reason (sales item 130).
  // A line already there is claimed only while it is young: a payment told before this change isn't told again.
  const mailPeriod = `paidmail:${inv.id}`;
  let mailClaimed = false;
  if (outcome !== 'failed') {
    const young = fresh || await (async () => {
      const ln = (await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(String(clientId))}&kind=eq.invoice_paid&period=eq.${encodeURIComponent(`paid:${inv.id}`)}&select=created_at&limit=1`).catch(() => ({ ok: false, json: [] }))).json?.[0];
      const at = Date.parse(String(ln?.created_at || ''));
      // PR 712 review S2: only a line made after this change first ran (`paidmail:since`), so a payment already told by the
      // old code, which kept no claim, isn't told again
      return Number.isFinite(at) && Date.now() - at < PAID_MAIL_RETRY_MS && at >= await paidMailSince();
    })();
    if (young) mailClaimed = await raiseNotice({ siteId: String(inv.site_id), clientId: String(clientId), kind: 'invoice_paid', period: mailPeriod, status: 'dismissed', push: false,
      headline: `The studio’s email about ${what} (${amount})`, body: 'Sent once, when the payment landed.' }).catch(() => false);
  }
  if (mailClaimed) {
    const { emailOperator } = await import('../lib/service_bridge.ts');
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const base = appBase();
    const link = inv.deal_id ? `${base}/pipeline.html?deal=${inv.deal_id}` : `${base}/today.html`;
    // Audit #10 — convert-aware: a deal that has SIGNED AND PAID but was never
    // converted has no portal, no project, no checklist. The money email is the
    // exact moment the operator is already looking, so it says so.
    // Sales item 350 (review 04 #13a): "signed" only when an agreement on the deal is signed
    const convertLine = unconverted
      ? `<p><b>${signedDeal ? 'They’ve signed and paid' : 'They’ve paid'}. Start building now.</b> Their project starts, and you tick whether to make their website and invite them to their portal.</p>`
      : '';
    emailed = await emailOperator(String(inv.site_id),
      `${isDeposit ? 'Deposit' : 'Payment'} received — ${amount}${who ? ` from ${who}` : ''}`,
      `<p><b>${esc(amount)}</b> just landed${who ? ` from <b>${esc(who)}</b>` : ''}.</p>` +
      `<table style="margin:8px 0;border-collapse:collapse">` +
      `<tr><td style="padding:2px 12px 2px 0;color:#666">${isDeposit ? 'Deposit' : 'Invoice'}</td><td><b>${esc(what)}</b></td></tr>` +
      `<tr><td style="padding:2px 12px 2px 0;color:#666">Amount</td><td><b>${esc(amount)}</b></td></tr>` +
      (who ? `<tr><td style="padding:2px 12px 2px 0;color:#666">From</td><td>${esc(who)}</td></tr>` : '') +
      `</table>` +
      convertLine +
      `<p>${isDeposit ? 'The deposit is in — the work can start.' : 'Nothing else to do; the invoice is marked paid.'}</p>` +
      // Item 115: the offer, as a link — nothing sends unless the operator presses the button there.
      (isDeposit ? '' : `<p style="color:#555">A customer who just paid is the best person to ask for a review — <a href="${base}/presence.html#reviews">open Reviews to send the ask</a>${who ? ` to ${esc(who)}` : ''}.</p>`),
      isDeposit ? 'deposit_paid' : 'invoice_paid', { label: unconverted ? 'Start building in your workspace' : 'Open it in your workspace', href: link }, { deal: inv.deal_id });
    // it didn't go: the claim comes off, so the next echo for this payment (a retry, the daily check) sends it
    if (!emailed) await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(String(clientId))}&kind=eq.invoice_paid&period=eq.${encodeURIComponent(mailPeriod)}`, { method: 'DELETE' }).catch(() => {});
  }

  // ── THE CLIENT'S RECEIPT (audit long-tail) ────────────────────────────────
  // payment-success.html promises "a receipt is on its way to your email" —
  // and until now only Eric got mail. This is the biggest trust moment in the
  // client's whole engagement; it must not be silence. Branded on the studio's
  // own brand, transactional (their own payment → critical), send-once on its own
  // claim (sales item 130: claimReceipt above), and honest when it can't send:
  // no resolvable client email → a loud warn, never a quiet skip.
  {
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const claim = payerEmail ? await claimReceipt(String(inv.id)) : { gate: 'taken' as const, at: '' };
    try {
      if (payerEmail && (claim.gate === 'claimed' || (claim.gate === 'unknown' && fresh))) {
        const [{ sendEmail }, { loadEmailBrand, EMAIL_BRAND_DEFAULT, emailBand, emailFacts }] = await Promise.all([
          import('../commerce/account.ts'),
          import('../lib/email_brand.ts'),
        ]);
        const brand = await loadEmailBrand(String(inv.site_id)).catch(() => undefined);
        // sales item 92: the studio by name, where it used to say only "your studio"
        const told = brand && brand.name !== EMAIL_BRAND_DEFAULT.name ? `${esc(brand.name)} has been told` : 'We have been told';
        // Sales items 81 and 82: the receipt names the invoice's number and carries the
        // receipt as a PDF (best-effort: without it the email goes as before)
        let no = '';
        let attachments: Array<{ filename: string; content: Uint8Array }> | undefined;
        try {
          const [{ docRow }, { docContextFor }, { documentPdf, pdfFileName }, { invoiceNo }] = await Promise.all([
            import('./sales.ts'), import('../lib/doc_context.ts'), import('../lib/doc_pdf.ts'), import('../lib/documents.ts'),
          ]);
          const row = await docRow('invoice', String(inv.id), String(inv.site_id));
          if (row) {
            no = invoiceNo(row.number);
            const ctx = await docContextFor(String(inv.site_id), 'invoice', row);
            const { deal_id: _d, ...data } = row;
            attachments = [{ filename: pdfFileName('invoice', row), content: documentPdf('invoice', data, brand, ctx) }];
          }
        } catch { attachments = undefined; }
        // The payer is the deal's own contact, so siteId lands their answer in the Inbox,
        // like the invoice email's (item 72: it used to reach the platform's mailbox,
        // whichever site sent it).
        receipted = await sendEmail(payerEmail, `Payment received — thank you${no ? ` (${no})` : ''}`,
          emailBand(`Receipt${no ? ' · ' + (isDeposit ? 'Deposit ' : 'Invoice ') + no : ''}`, 'Payment received. Thank you.') +
          `<p>Your payment went through securely.</p>` +
          emailFacts([[isDeposit ? 'Deposit' : 'Invoice', `${what}${no ? ` ${no}` : ''}`], ['Amount paid', amount]], { big: true, tone: 'good' }) +
          `<p>${isDeposit ? 'The deposit is in and the work can begin.' : 'The invoice is settled — nothing else is needed from you.'} ${told}, and everything updates on its own.</p>` +
          `<p style="color:#666;font-size:.9rem">${attachments ? 'Your receipt is attached as a PDF. ' : ''}Keep this email for your records.</p>`,
          brand, { critical: true, asBusiness: true, siteId: String(inv.site_id), keep: 'money', about: { invoice_id: String(inv.id), status: 'paid' }, ...(attachments ? { attachments } : {}) });   // sales item 237: a receipt goes only while it is paid
      } else if (!payerEmail) {
        console.warn(`[invoice-paid] no client email resolvable for invoice ${inv.id} (deal ${inv.deal_id || 'none'}) — the payer gets no receipt; add an email to the deal's contact`);
      }
    } catch (e) { console.warn(`[invoice-paid] client receipt failed for ${inv.id}: ${String((e as Error)?.message || e)} (non-fatal)`); }
    // a receipt that didn't go out lets go of its claim: the daily check sends it later
    if (claim.gate === 'claimed' && !receipted) await releaseReceipt(String(inv.id), claim.at);
  }

  // A paid DEPOSIT is checklist step 2, and it ticks itself. Idempotent (the
  // PATCH matches only a not-yet-done row) and independent of `fresh`, so a
  // retry that arrives after the notice already exists still repairs a tick that
  // was missed the first time.
  let ticked = false;
  if (isDeposit && inv.deal_id) {
    const { tickChecklistForDeal } = await import('../lib/service_bridge.ts');
    ticked = await tickChecklistForDeal(String(inv.site_id), String(inv.deal_id), 'deposit_paid', 'stripe', 'system');
  }
  // DEPOSIT PAID MOVES THE DEAL (studio audit 2026-10, change 7): a signed deal
  // that was waiting on its deposit lands on Won the moment the deposit lands.
  // Pure rule (stageAfterDepositPaid): deposit + signed agreement + an open
  // stage → Won; anything else leaves the stage alone. Idempotent (the PATCH
  // matches only a still-open stage) and independent of `fresh`, like the tick.
  let moved = false;
  if (isDeposit && inv.deal_id) {
    try {
      const { stageAfterDepositPaid } = await import('../lib/sales_lifecycle.ts');
      const deal = (await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&select=stage&limit=1`)).json?.[0];
      const signed = ((await svc(`presence_contracts?deal_id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&status=eq.signed&deleted_at=is.null&select=id&limit=1`)).json || []).length > 0;
      const to = deal ? stageAfterDepositPaid({ currentStage: String(deal.stage || ''), signed, purpose: inv.purpose }) : null;
      if (to) {
        const up = await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&stage=in.(lead,qualified,proposal,contract)&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stage: to }) });
        moved = up.ok && Array.isArray(up.json) && up.json.length > 0;
        // a deposit that wins the deal also retires "Request the deposit" / "Sign contract" (sales review B4)
        if (moved && to === 'won') { try { const { clearStaleNextStep } = await import('./sales.ts'); await clearStaleNextStep(inv.site_id, inv.deal_id, 'won'); } catch { /* best-effort */ } }
        if (moved) await svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ deal_id: inv.deal_id, site_id: inv.site_id, kind: 'stage_change', actor: 'stripe', actor_kind: 'system', to_stage: to, detail: { because: 'deposit_paid' } }) }).catch(() => {});   // to_stage is a COLUMN (pipeline.html / deal_activity.ts read it) — never only inside detail
      }
    } catch { /* the payment stands; the stage move is best-effort */ }
  }
  // `notice` = told just now; `already` = a retry, the operator was told before.
  // notice:false + already:false means the operator has NOT been told — the
  // webhook reads exactly these flags and writes its own in-app floor then.
  return { notice: fresh, already: outcome === 'exists', emailed, receipted, ticked, moved, link_off: linkOff };
}

/** PR 704 review, S4: a subscription Stripe took money for, with nothing here to set up, is raised on the platform
 *  studio's Needs you (AGENCY_SITE_ID), once per Stripe id, not only written to the log: with Stripe told "ok" it
 *  would never be heard of again. */
async function raiseStraySubscription(stripeId: string, what: string): Promise<void> {
  try {
    const own = String(Deno.env.get('AGENCY_SITE_ID') || '').trim();
    if (!/^[0-9a-f-]{36}$/.test(own) || !stripeId) { console.error(`[billing-sync] a stray subscription (${stripeId || '?'}) could not be raised on Needs you (no AGENCY_SITE_ID)`); return; }
    const st = await svc(`presence_sites?id=eq.${own}&select=client_id&limit=1`);
    const clientId = String((st.json as any[] | null)?.[0]?.client_id || '');
    if (!clientId) return;
    await raiseNotice({ siteId: own, clientId, kind: 'invoice_void_paid', period: `straysub:${stripeId}`.slice(0, 200),
      headline: 'A subscription was paid, and nothing was set up for it',
      body: `${what} Self-serve sign-up is closed, so Studio OS set nothing up for it. Look it up in Stripe (${stripeId.slice(0, 80)}): refund it, or set the client up by hand.` });
  } catch { /* the log line stands */ }
}

async function handleBillingSync(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!BILLING_SYNC_SECRET || !timingSafeEqual(req.headers.get('x-commerce-secret') || '', BILLING_SYNC_SECRET)) {
    return json({ error: 'forbidden' }, 403, cors);
  }
  let body: any = null;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const type = String(body?.type || '');
  const obj = body?.object || {};

  try {
    // ── SERVICE RETAINER rail (frozen boundary) ──────────────────────────────
    // Routed by PURPOSE METADATA, BEFORE any SaaS branch, so a service retainer's
    // recurring lifecycle NEVER reaches applyEntitlementPatch / provisioning
    // (both scoped product=eq.presence). invoice.* events (recurring-charge
    // settlement) also route here — they resolve a retainer by subscription id and
    // no-op otherwise, so a SaaS renewal invoice can never touch entitlement.
    if (isServiceRetainerMeta(obj.metadata) || type.startsWith('invoice.')) {
      const r = await applyRetainerSync(type, obj);
      // sales item 128: a retainer or a charge that didn't save answers 502, so the
      // webhook answers Stripe 500 and Stripe sends the event again. It used to be a
      // 200 whatever happened, and the change was simply lost.
      return json({ data: { rail: 'service_retainer', ...r } }, r.retry ? 502 : 200, cors);
    }

    // Dec 13 2026 review, L12 opt-c (sales item 362): self-serve sign-up is closed (builder item 199), so a paid
    // subscription checkout provisions nothing here any more: workspaces are made by the studio. Its provisioning and
    // example-data branch is gone; the event is acknowledged and said in the log.
    if (type === 'checkout.session.completed' && String(obj.mode || '') === 'subscription') {
      console.warn(`[billing-sync] a subscription checkout completed (session ${String(obj.id || '?')}), but self-serve sign-up is closed: nothing provisioned`);
      await raiseStraySubscription(String(obj.subscription?.id || obj.subscription || obj.id || ''), 'A subscription checkout was paid.');   // PR 704 review, S4
      return json({ data: { ignored: true, reason: 'signup_closed' } }, 200, cors);
    }

    // Ongoing lifecycle → sync the entitlement (renewal, past-due, pause, cancel).
    if (type.startsWith('customer.subscription.')) {
      const patch = entitlementPatchFromSubscription(obj, new Date());
      const md = obj.metadata || {};
      let clientId = String(md.client_id || '');
      if (!clientId && patch.stripe_subscription_id) {
        const r = await svc(`presence_entitlements?stripe_subscription_id=eq.${encodeURIComponent(patch.stripe_subscription_id)}&select=client_id&limit=1`);
        clientId = String(r.json?.[0]?.client_id || '');
      }
      if (!clientId) { console.error(`[billing-sync] ${type} could not resolve a client (sub=${patch.stripe_subscription_id || '?'}) — ignored`); return json({ data: { ignored: true, reason: 'no_client' } }, 200, cors); }
      const applied = await applyEntitlementPatch(clientId, patch);
      let reprovisioned = false;
      if (patch.plan && isPlanKey(patch.plan)) {
        // sales item 346: what set-up did decides the answer. A set-up that failed answered "synced", so
        // the webhook told Stripe all was well and the change was never tried again.
        const setUpFailed = (error?: string) => { console.error(`[billing-sync] ${type} re-provision FAILED client=${clientId} plan=${patch.plan}: ${error || 'unknown'}`); return json({ error: 'provision_failed', detail: error || 'unknown' }, 502, cors); };
        if (!applied) {
          // a subscription for a client with no plan row: with sign-up closed nothing makes one here (sales item 362);
          // the studio's own New site does. Said in the log, never a workspace made on the side
          console.error(`[billing-sync] ${type} for client=${clientId}, who has no plan row: nothing provisioned (self-serve sign-up is closed)`);
          await raiseStraySubscription(String(patch.stripe_subscription_id || ''), 'A subscription is running in Stripe for a client with no plan here.');   // PR 704 review, S4
        } else {
          // Upgrade/downgrade that CHANGES edition → re-provision (idempotent):
          // Monitor→Presence provisions hosting + flips edition; Presence→Monitor
          // flips edition but PRESERVES data (nothing is torn down) — capability is
          // removed by the edition gate, content and hosting stay.
          const sr = await svc(`presence_sites?client_id=eq.${encodeURIComponent(clientId)}&select=edition&limit=1`);
          if (!sr.ok) return setUpFailed('site_read_failed');   // never "same edition" on a read that failed
          const curEd = sr.json?.[0]?.edition;
          if (curEd && curEd !== editionFor(patch.plan)) {
            const businessName = await businessNameFor(clientId);
            const prov = await provisionForSignup({ clientId, businessName, plan: patch.plan, patch, actorEmail: null });
            if (!prov.ok) return setUpFailed(prov.error);
            reprovisioned = true;
          }
        }
      }
      console.log(`[billing-sync] ${type} client=${clientId} → status=${patch.status}${patch.plan ? ` plan=${patch.plan}` : ''}${reprovisioned ? ' reprovisioned' : ''}`);
      return json({ data: { synced: true, status: patch.status, reprovisioned } }, 200, cors);
    }

    return json({ data: { ignored: true } }, 200, cors);
  } catch (e) {
    return json({ error: 'sync_error', detail: String((e as Error).message || e) }, 502, cors);
  }
}

/** The routes with no account behind them. Only these ignore a client scope. An
 *  exact list on purpose: delete-request and delete-cancel sit among the public
 *  routes below but act on the signed-in caller, so they are not on it. */
const PUBLIC_ROUTES: ReadonlySet<string> = new Set([
  'GET /commerce/plans', 'POST /commerce/signup', 'POST /commerce/verify', 'GET /commerce/checkout-status',
  'POST /commerce/billing-sync', 'POST /commerce/invoice-paid', 'POST /commerce/invoice-bounced',
  'POST /commerce/charge-event',   // sales items 126, 127: a refund or a dispute (stripe-webhook, secret-gated)
  'POST /commerce/connect-event',   // builder item 312: a business's own Stripe account (stripe-webhook's Connect endpoint, secret-gated)
]);
export function isPublicCommerceRoute(route: string, method: string): boolean {
  return PUBLIC_ROUTES.has(`${method} ${route}`);
}

// ── dispatcher ──────────────────────────────────────────────────────────────
// Public routes need no principal; authed routes require a client/staff caller.
export async function handleCommerce(req: Request, route: string, method: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  // public
  if (route === '/commerce/plans' && method === 'GET') return handlePlans(cors);
  if (route === '/commerce/delete-request' && method === 'POST') {
    // CP-10: self-serve deletion REQUEST → a cancelable cooling-off; the scheduled
    // executor (commerce/deletion.ts runDeletionSweep) actually completes it.
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    const site = jwt ? await resolveSite(jwt) : null;
    if (!site || !site.client_id) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    // builder item 191: closing the account asks for a fresh code first (their app's, or one we email them)
    let cb: { fresh_code?: unknown } = {}; try { cb = await req.json(); } catch { /* none sent */ }
    const fresh = await requireFresh(principal, cb, 'close_account', await businessNameFor(site.client_id).catch(() => ''), cors);
    if (fresh instanceof Response) return fresh;
    const days = coolingOffDays();
    const reqd = await requestDeletion(site.client_id, site.id, 'customer');
    // ── THE WRITE HAS TO HAVE HAPPENED ──────────────────────────────────────
    // `reqd.ok` was never read. When the presence_account_deletions insert
    // failed, this route still told the customer "Your deletion request is
    // recorded", still returned {ok:true}, and still raised the notice — under
    // the `reqd.id ? … : 'once'` fallback, because there was no row to key on.
    // `deletion_requested` is a PROTECTED kind (lib/inbox_feed.ts): the operator
    // cannot dismiss it by hand. So a failed insert could strand an ACTIVE,
    // undismissable "your account will be deleted" row with no deletion behind
    // it and no way to take it down — cancelDeletion finds no pending row, so it
    // returns false and the dismiss below never runs.
    //
    // Refuse instead. Nothing was written, so nothing is claimed: the notice is
    // not raised, no confirmation goes out, and the customer is told plainly
    // that nothing changed. 502 rather than 500 — the failure is the upstream
    // write, not this route. A deletion the customer believes is scheduled and
    // which is not is the worst way for this to fail.
    if (!reqd.ok) return json({ error: 'unavailable', message: 'We couldn’t record your deletion request just now — nothing has changed on your account. Please try again in a moment.' }, 502, cors);
    const name = await businessNameFor(site.client_id);
    // ── PERIOD = THIS REQUEST, not 'once' ────────────────────────────────────
    // The notice model dedupes on (client_id, kind, period) with
    // `resolution=ignore-duplicates`, and the cancel path below DISMISSES the row
    // rather than deleting it. With a literal 'once' the dismissed row kept the
    // key forever, so every LATER deletion request returned created=false: no
    // notice, no bell, no Today row, no push — silently. That is the worst
    // possible flow to lose, and `deletion_requested` is in
    // NOTICE_PROTECTED_KINDS precisely because it must never go unseen.
    //
    // The dedupe scope is therefore the open request's own row id — exactly what
    // lib/notice.ts documents `period` to be ("a stable event id"). 'once' was
    // only ever correct if an account could be deleted once ever; cancel exists
    // because it cannot. This keeps every property that mattered:
    //   · an idempotent re-click resolves to the SAME open request → the SAME
    //     period → still one row, still no second push or email;
    //   · a CANCELLED request's notice stays dismissed under its OWN period and
    //     can never be resurrected — a re-raise mints a different key;
    //   · nothing is hard-deleted, so the dismissed rows remain the history of
    //     what was asked and withdrawn.
    // `id` is null only if the insert itself failed (in which case there is no
    // request to announce); fall back to the old key rather than raise under an
    // empty period.
    await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'deletion_requested', period: reqd.id ? `del:${reqd.id}` : 'once',
      headline: 'Your deletion request is recorded',
      body: `Your account and data will be deleted after ${days} days. Until then you can still download everything you own — or cancel this request.` });
    // Email the confirmation ONCE — only when this POST actually created a new
    // request, not on an idempotent re-click of an already-pending one.
    let emailed = false;
    if (reqd.created) {
      // builder item 735 (review F478): the day it closes where the business is, as Settings says it; London's is a day
      // late for whoever asks after 4 PM in Burbank. No day when its clock can't be read
      const day = await studioZone(site.id).then((tz) => ` (on or after ${dayLabel(localClock(tz, Date.parse(reqd.scheduled_for)).ymd)})`, () => '');
      const cl = await svc(`clients?id=eq.${encodeURIComponent(site.client_id)}&select=email&limit=1`);
      if (cl.json?.[0]?.email) emailed = await sendEmail(cl.json[0].email, 'Your deletion request is recorded',
        `<p>We’ve recorded your request to delete the account for <strong>${name}</strong>.</p><p>Deletion completes after ${days} days${day}. Until then, everything you own is still downloadable from your workspace — and if you change your mind, you can cancel the request from your account.</p>`,
        undefined, { critical: true }).catch(() => false);   // deletion confirmation = transactional; survives an opt-out
      const ops = Deno.env.get('OPS_ALERT_EMAIL') || '';
      if (ops) sendEmail(ops, `[Studio OS ops] Deletion requested: ${name}`, `<p>Client ${site.client_id} (${name}) requested account deletion${day}. The executor completes it after the cooling-off.</p>`, undefined, { critical: true }).catch(() => {});   // operator-directed: the executor purges data after the cooling-off
    }
    return json({ data: { ok: true, completes_within_days: days, scheduled_for: reqd.scheduled_for, already_pending: !reqd.created, emailed } }, 200, cors);
  }
  if (route === '/commerce/delete-cancel' && method === 'POST') {
    const jwt = req.headers.get('x-dds-user-jwt') || '';
    const site = jwt ? await resolveSite(jwt) : null;
    if (!site || !site.client_id) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    const done = await cancelDeletion(site.client_id);
    // Dismiss EVERY active deletion notice for this client, whatever its period —
    // the period is now per-request, and this is the one teardown the protected
    // kind has (lib/inbox_feed.ts). Dismiss, never delete: the row is the record
    // that a request was raised and withdrawn, and the next request raises its
    // own row under its own key rather than reviving this one.
    if (done) await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(site.client_id)}&kind=eq.deletion_requested&status=eq.active`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) }).catch(() => {});
    return json({ data: { ok: true, canceled: done, message: done ? 'Your deletion request was canceled — your account stays active.' : 'There was no pending deletion request.' } }, 200, cors);
  }
  if ((route === '/commerce/signup' || route === '/commerce/verify') && method === 'POST') return signupClosed(cors);
  if (route === '/commerce/checkout-status' && method === 'GET') return signupClosed(cors);
  if (route === '/commerce/billing-sync' && method === 'POST') return handleBillingSync(req, cors);
  if (route === '/commerce/invoice-paid' && method === 'POST') return handleInvoicePaidEcho(req, cors);
  // sales item 116: a bank payment bounced (called by the stripe-webhook, secret-gated like the echo above)
  if (route === '/commerce/invoice-bounced' && method === 'POST') { const { handleInvoiceBounced } = await import('./invoice_bounced.ts'); return handleInvoiceBounced(req, BILLING_SYNC_SECRET, cors); }
  // sales items 126, 127: a refund or a dispute made in Stripe (called by the stripe-webhook, secret-gated the same way)
  if (route === '/commerce/charge-event' && method === 'POST') { const { handleChargeEvent } = await import('./charge_events.ts'); return handleChargeEvent(req, BILLING_SYNC_SECRET, cors); }
  // builder item 312: a deposit's page, a business's account, or a deposit it refunded itself (stripe-webhook's Connect endpoint, secret-gated the same way)
  if (route === '/commerce/connect-event' && method === 'POST') { const { handleConnectEvent } = await import('./connect_events.ts'); return handleConnectEvent(req, BILLING_SYNC_SECRET, cors); }

  // authed
  const authed = principal.kind === 'client' || principal.kind === 'staff';
  const jwt = principal.jwt || '';
  if (route === '/commerce/subscription' && method === 'GET') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    return handleSubscription(jwt, cors);
  }
  if (route === '/commerce/portal' && method === 'POST') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    return handlePortal(jwt, cors);
  }
  if (route === '/commerce/first-run' && method === 'GET') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    return handleFirstRun(jwt, cors);
  }
  if (route === '/commerce/first-run/dismiss' && method === 'POST') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    return handleFirstRunDismiss(jwt, cors);
  }
  if (route === '/commerce/notices' && method === 'GET') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    return handleNotices(jwt, cors);
  }
  if (route === '/commerce/notices/dismiss' && method === 'POST') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    return handleNoticeDismiss(req, jwt, cors);
  }
  // Benchmark 12: the example rows a new trial was seeded with — are any still
  // here (Today's card), and remove exactly those (the card's one action).
  if (route === '/commerce/example-data' && method === 'GET') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    const site = await resolveSite(jwt);
    if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
    const counts = await exampleDataCounts(String(site.id));
    return json({ data: { present: counts.contacts + counts.deals + counts.enquiries > 0, counts } }, 200, cors);
  }
  if (route === '/commerce/example-data/remove' && method === 'POST') {
    if (!authed) return json({ error: 'unauthorized', message: 'Please sign in.' }, 401, cors);
    const site = await resolveSite(jwt);
    if (!site) return json({ error: 'no_site', message: 'No workspace is set up for this account yet.' }, 404, cors);
    const removed = await removeExampleData(String(site.id), site.client_id ? String(site.client_id) : null);
    return json({ data: { ok: true, removed, message: 'The example customer, deal and enquiry are gone.' } }, 200, cors);
  }
  return json({ error: 'not_found', message: `No commerce route for ${method} ${route}.` }, 404, cors);
}
