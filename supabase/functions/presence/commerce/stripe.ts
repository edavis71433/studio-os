// ── L1 · Stripe API helper ──────────────────────────────────────────────────
// Thin, honest wrapper over the Stripe REST API, mirroring the pattern already
// used in clever-api (form-encoded POST, Idempotency-Key, error surfaced). No
// pre-created Stripe Price IDs are needed: the payment links use inline
// price_data, so the amount comes from our own records and the whole flow works
// with just STRIPE_SECRET configured. (The self-serve plan checkout went with
// sign-up, builder item 199; the billing portal still manages a plan already paid.)
//
// When STRIPE_SECRET is absent the caller gets a clear "billing not configured"
// signal (never a crash, never a fake success) — the route turns that into a
// calm 503 so a mis-provisioned environment is obvious, not silently broken.
//
// Every call names the Stripe version this code reads (sales item 128): without
// it a call gets the account's default of the day, and one press of "Upgrade" in
// Stripe's Workbench would change the shape of every answer with nobody told.
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { STRIPE_API_VERSION, subscriptionPeriodEnd } from './stripe_shape.ts';
import { stripeKeyKind } from './stripe_key.ts';

const STRIPE_SECRET = Deno.env.get('STRIPE_SECRET') || '';
const SITE_URL = appBase();

export function stripeConfigured(): boolean { return !!STRIPE_SECRET; }
/** Restricted or full-power, live or test, read from the key's prefix (sales item 131).
 *  The key itself stays in this file. */
export const heldKeyKind = () => stripeKeyKind(STRIPE_SECRET);

/** No call to Stripe waits longer than this (builder item 397). Without a limit a stalled
 *  answer held the request until the platform cut it. Stripe answers in a second or two;
 *  a call that ran out is an error the caller already handles (a network failure). Every
 *  write here is either kept safe by its Idempotency-Key or is harmless to make again. */
export const STRIPE_TIMEOUT_MS = 20_000;

/** The one place this file talks to Stripe, so every call names the version (sales
 *  item 128) and has a time limit (builder item 397). Answers the status and Stripe's
 *  JSON; a network failure or a call that ran out of time throws. */
async function stripeFetch(path: string, params: Record<string, string>, method: 'POST' | 'GET' | 'DELETE', idem?: string, timeoutMs: number = STRIPE_TIMEOUT_MS, account?: string): Promise<{ status: number; body: any; again: boolean }> {
  const h: Record<string, string> = { Authorization: `Bearer ${STRIPE_SECRET}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': STRIPE_API_VERSION };
  if (idem) h['Idempotency-Key'] = idem;
  // builder item 312: a call made on a business's own Stripe account (Connect) names it; the
  // money it takes or gives back is that business's, never the platform's
  if (account) h['Stripe-Account'] = account;
  const qs = (method === 'GET' || method === 'DELETE') && Object.keys(params).length ? '?' + new URLSearchParams(params).toString() : '';
  const r = await fetch(`https://api.stripe.com/v1/${path}${qs}`, { method, headers: h, body: method === 'POST' ? new URLSearchParams(params).toString() : undefined, signal: AbortSignal.timeout(timeoutMs) });
  return { status: r.status, body: await r.json().catch(() => null), again: r.headers.get('Idempotent-Replayed') === 'true' };
}

/** Stripe's own words for an answer that isn't a success: its error code and its message,
 *  with anything that could be part of the key, the account or an email taken out (a 403
 *  quotes part of the key and the account). Pure. */
export function stripeSaid(status: number, body: any): { code: string; message: string } {
  const e = (body && typeof body === 'object' && body.error) || {};
  const code = String(e.code || e.type || '').replace(/[^a-z0-9_]/gi, '').slice(0, 60) || `http_${status}`;
  const message = String(e.message || '')
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9*]+/g, '[key]')
    .replace(/\bacct_[A-Za-z0-9]+/g, '[account]')
    .replace(/[^\s'"@]+@[^\s'"@]+\.[A-Za-z]{2,}/g, '[email]')
    .slice(0, 400);
  return { code, message };
}

/** Stripe said no: its code (e.g. more_permissions_required) rides along, so a caller can
 *  show which refusal it was without Stripe's message. */
export class StripeError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.name = 'StripeError'; this.status = status; this.code = code; }
}

async function stripeReq(path: string, params: Record<string, string>, idem?: string, method: 'POST' | 'GET' | 'DELETE' = 'POST', account?: string, seen?: { again?: boolean }): Promise<any> {
  const { status, body: j, again } = await stripeFetch(path, params, method, idem, STRIPE_TIMEOUT_MS, account);
  if (seen) seen.again = again;
  if (status < 200 || status >= 300) {
    const said = stripeSaid(status, j);
    // the log keeps Stripe's own code and words (never the key), so the next refusal names itself
    console.warn(`[stripe] ${method} ${path} answered ${status} ${said.code}: ${said.message}`);
    throw new StripeError(status, said.code, said.message || `stripe ${status}`);
  }
  if (!j) throw new Error(`stripe ${status}: an answer that couldn’t be read`);
  return j;
}

/** One question to Stripe whose answer is only its status (sales item 131, the key
 *  check in commerce/stripe_key.ts). A 403 from Stripe names the permission the key
 *  lacks ("Having the 'rak_payout_write' permission would allow this request"); that
 *  name is the only thing kept from the answer. Stripe's message also quotes part of
 *  the key and the account, so neither is ever passed on. Never throws: a network
 *  failure is status 0. */
export async function stripeProbe(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string> = {}): Promise<{ status: number; lacks: string | null }> {
  if (!STRIPE_SECRET) return { status: 0, lacks: null };
  try {
    const { status, body } = await stripeFetch(path, params, method, undefined, 10_000);
    const said = String((body && body.error && body.error.message) || '');
    const m = status === 403 ? said.match(/'(rak_[a-z_]+)'/) : null;
    return { status, lacks: m ? m[1] : null };
  } catch { return { status: 0, lacks: null }; }
}

/** Cancel a subscription immediately (stops future billing). Keeps the Stripe
 *  customer + past invoices for tax/audit. Idempotent-ish: canceling an already-
 *  canceled sub returns ok. Never throws to the caller. */
export async function cancelSubscription(subId: string): Promise<{ ok: boolean; error?: string }> {
  if (!STRIPE_SECRET) return { ok: false, error: 'not_configured' };
  if (!subId) return { ok: true };
  try { await stripeReq(`subscriptions/${encodeURIComponent(subId)}`, {}, undefined, 'DELETE'); return { ok: true }; }
  catch (e) { const m = String((e as Error).message || e); if (/no such subscription|already canceled|resource_missing/i.test(m)) return { ok: true }; return { ok: false, error: m }; }
}

/** Sales item 262 (End our work together): the subscription stops at the end of the period already
 *  paid for, so nothing more is charged and nothing is refunded; until then it runs as it was. The
 *  answer says when it stops, from Stripe's own answer (null when Stripe didn't say). `idem` makes a
 *  second press the same request at Stripe. A subscription already gone is nothing more to charge.
 *  Never throws. */
export async function cancelSubscriptionAtPeriodEnd(subId: string, idem: string): Promise<{ ok: boolean; ends_at: string | null; error?: string }> {
  if (!STRIPE_SECRET) return { ok: false, ends_at: null, error: 'not_configured' };
  if (!subId) return { ok: true, ends_at: null };
  try {
    const sub = await stripeReq(`subscriptions/${encodeURIComponent(subId)}`, { cancel_at_period_end: 'true' }, idem);
    const at = Number(sub?.cancel_at) || subscriptionPeriodEnd(sub) || 0;
    return { ok: true, ends_at: at > 0 ? new Date(at * 1000).toISOString() : null };
  } catch (e) {
    const m = String((e as Error)?.message || e);
    if (/no such subscription|resource_missing|canceled subscription/i.test(m)) return { ok: true, ends_at: null };
    return { ok: false, ends_at: null, error: m.slice(0, 200) };
  }
}

/** The ways a client can pay (sales item 132, the Nov 15 2026 Stripe review, finding 6).
 *  A link that names none offers whatever is switched on in Stripe's settings, which on
 *  a dollar invoice was card, Link, bank, Klarna, Cash App Pay and Amazon Pay. Klarna
 *  costs about twice a card and no client has used it, so every link now names exactly:
 *    card             a card, and the wallets switched on in Stripe's settings, which come
 *                     under card (Apple Pay is on; Google Pay was off when this was written, Nov 16 2026)
 *    link             Link, Stripe's saved-details checkout
 *    us_bank_account  a US bank payment (ACH); dollars only, so it is left off any other currency
 *  A method switched on in Stripe for something else can't appear on an invoice by
 *  surprise. Adding one later means adding it here. */
export function payMethodTypes(currency?: string): string[] {
  return String(currency || 'usd').toLowerCase() === 'usd' ? ['card', 'link', 'us_bank_account'] : ['card', 'link'];
}
const payMethodParams = (currency?: string): Record<string, string> =>
  Object.fromEntries(payMethodTypes(currency).map((t, i) => [`payment_method_types[${i}]`, t]));

/** A one-time SERVICE invoice payment link (a deposit / project charge). A Payment
 *  Link (NOT a 24h Checkout session), so it never expires — a customer can pay
 *  whenever. Inline price_data → no pre-created Price needed. The webhook flips the
 *  invoice to paid via metadata.presence_invoice_id, threaded onto both the link and
 *  the PaymentIntent (payment_intent.succeeded + checkout.session.completed).
 *  Idempotent per invoice (re-sending returns the same price + link).
 *
 *  `gen` (sales item 116) is presence_invoices.link_gen: which link the invoice is
 *  on. Stripe hands the SAME link back for the same key, so a link that is spent
 *  (it takes one payment; a bank payment that bounced used it up) or was made for
 *  another amount (a part payment, an Undo) could never be replaced, and the same
 *  key with a new amount is refused outright. Whoever clears the stored link adds
 *  one to link_gen; a link made under the new number is a new one. 0 keeps the
 *  keys every invoice had before, so a retry of an old send still lands on its link. */
export const payLinkKey = (invoiceId: string, gen?: unknown): string => {
  const g = Math.max(0, Math.trunc(Number(gen) || 0));
  return g ? `${invoiceId}-g${g}` : invoiceId;
};
/** `was` (sales item 438): the words an earlier version asked in, when they were others (the studio's note, as the name of
 *  what is paid for). Stripe refuses a key used with other words, and a new key would make a second link for an invoice that
 *  has one there: so the same key is asked again in the words it was first used with, and Stripe hands that very link back. */
type LinkAsk = { amountCents: number; currency?: string; description: string; was?: string; invoiceId: string; gen?: unknown };
export async function createServicePaymentLink(p: LinkAsk): Promise<{ url: string; id: string }> {
  const key = payLinkKey(p.invoiceId, p.gen), words = p.was && p.was !== p.description ? [p.description, p.was] : [p.description];
  // sales item 389: a draft's amount changed after a Send that never went through. Its count stays (raising it would make
  // the draft read as sent), so the old key is refused with the new amount: the new amount gets a key of its own
  const asks = [key, `${key}-a${Math.max(1, Math.round(p.amountCents))}`].flatMap((k) => words.map((description) => ({ k, description })));
  for (let i = 0; ; i++) {
    try { return await linkUnder(asks[i].k, { ...p, description: asks[i].description }); }
    catch (e) { if (i === asks.length - 1 || !(e instanceof StripeError && e.status === 400 && /idempotent/i.test(e.message))) throw e; }
  }
}
async function linkUnder(key: string, p: LinkAsk): Promise<{ url: string; id: string }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const price = await stripeReq('prices', {
    'unit_amount': String(Math.max(1, Math.round(p.amountCents))),
    'currency': (p.currency || 'usd').toLowerCase(),
    'product_data[name]': (p.description || 'Invoice').slice(0, 250),
  }, `price-${key}`);
  const seen: { again?: boolean } = {};
  const link = await stripeReq('payment_links', {
    'line_items[0][price]': String(price.id),
    'line_items[0][quantity]': '1',
    ...payMethodParams(p.currency),
    'metadata[presence_invoice_id]': p.invoiceId,
    'metadata[kind]': 'service_invoice',
    'payment_intent_data[metadata][presence_invoice_id]': p.invoiceId,
    'payment_intent_data[metadata][kind]': 'service_invoice',
    // ONE payment per invoice — after it completes, Stripe deactivates the link,
    // so a client double-clicking the email can never pay the same invoice twice.
    'restrictions[completed_sessions][limit]': '1',
    // Oct 2026 benchmark (item 1): land the payer back on THEIR Invoices tab,
    // naming the invoice, so the row can say "Paid — confirming" while the
    // webhook catches up (client.html reads ?paid=). A payer with no portal
    // sign-in is forwarded on by client.html to payment-success.html?paid=…,
    // the branded thank-you this used to send everyone to. A Payment Link's
    // after_completion redirect is the only return hook Stripe's hosted page
    // offers — it fires once the session COMPLETES, which for a delayed method
    // (ACH) is before the money settles; hence "confirming", never "paid".
    // No #fragment here: Stripe validates the URL and client.html opens the
    // tab itself from ?paid=. Links minted BEFORE this deploy keep their old
    // redirect (Stripe does not re-read the function) — see the PR's steps.
    'after_completion[type]': 'redirect',
    'after_completion[redirect][url]': `${SITE_URL}/client.html?paid=${encodeURIComponent(p.invoiceId)}`,
  }, `plink-${key}`, 'POST', undefined, seen);
  // sales item 389: Stripe gives the same link back for the same key, as it was when it was made. One switched off since (the
  // amount changed while it was being sent, then changed back) would be saved and emailed dead, so it is switched on again
  if (seen.again) await stripeReq(`payment_links/${encodeURIComponent(String(link.id))}`, { active: 'true' });
  return { url: String(link.url), id: String(link.id) };
}

/** A recurring SERVICE-RETAINER authorization link (a Payment Link, NOT a 24h
 *  Checkout session, so it never expires — the client authorizes whenever). It is
 *  a SEPARATE service-purpose subscription, DISTINCT from a Studio OS plan
 *  subscription (the billing portal's): it carries NO plan/term/founder,
 *  and metadata.purpose='service_retainer' on BOTH the link and the subscription
 *  so the ONE webhook routes every later customer.subscription.* / invoice.* by
 *  purpose to the service rail and NEVER to SaaS entitlement. Inline recurring
 *  price_data → no pre-created Price. Idempotent per (deal, amount, interval, the
 *  moment this retainer was asked for): a retry of the same request returns the
 *  same price + link; a changed amount, or a retainer set up again after a cancel,
 *  mints a fresh one (the cancelled one's link is switched off, and Stripe would
 *  otherwise hand that dead link straight back).
 *
 *  ONE approval per link (sales item 117): it had no limit, so a client who opened
 *  the email twice started two monthly charges. */
export async function createServiceRetainerLink(p: { productName: string; amountCents: number; interval: 'month' | 'year'; dealId: string; siteId: string; successUrl?: string; askedAt?: string }): Promise<{ url: string; id: string; priceId: string }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const asked = Date.parse(String(p.askedAt || ''));
  const key = `${p.dealId}-${Math.max(1, Math.round(p.amountCents))}-${p.interval}${Number.isFinite(asked) ? '-' + asked : ''}`;
  const price = await stripeReq('prices', {
    'unit_amount': String(Math.max(1, Math.round(p.amountCents))),
    'currency': 'usd',
    'recurring[interval]': p.interval,
    'product_data[name]': (p.productName || 'Retainer').slice(0, 250),
  }, `retainer-price-${key}`);
  const link = await stripeReq('payment_links', {
    'line_items[0][price]': String(price.id),
    'line_items[0][quantity]': '1',
    ...payMethodParams('usd'),   // the same ways to pay as an invoice; each later charge uses the one approved here
    'metadata[purpose]': 'service_retainer',
    'metadata[kind]': 'service_retainer',
    'metadata[deal_id]': p.dealId,
    'metadata[site_id]': p.siteId,
    // Threaded onto the SUBSCRIPTION so every later lifecycle event carries the purpose.
    'subscription_data[metadata][purpose]': 'service_retainer',
    'subscription_data[metadata][kind]': 'service_retainer',
    'subscription_data[metadata][deal_id]': p.dealId,
    'subscription_data[metadata][site_id]': p.siteId,
    'restrictions[completed_sessions][limit]': '1',
    'after_completion[type]': 'redirect',
    // its own thank-you: the page used to tell someone who had just approved a retainer that their invoice was paid
    'after_completion[redirect][url]': `${p.successUrl || `${SITE_URL}/payment-success.html?retainer=1`}`,
  }, `retainer-plink-${key}`);
  return { url: String(link.url), id: String(link.id), priceId: String(price.id) };
}

/** Deactivate a Payment Link so it can no longer be used (a pending retainer the
 *  studio canceled before the client ever authorized; an invoice the studio
 *  withdrew). Best-effort — it never throws — but it now REPORTS.
 *
 *  It used to return `void` and swallow both a throw and a non-2xx, so "Stripe
 *  confirmed the link is dead", "Stripe said no" (revoked key, no such link, rate
 *  limit) and "Stripe was unreachable" were byte-identical to every caller. The
 *  void handler therefore told the operator a flat "Invoice voided" in all three
 *  cases, and a client paying through a link the studio believes is switched off
 *  is exactly what that route exists to prevent. `true` means Stripe CONFIRMED
 *  the link is inactive; anything else is `false` and the caller must say so.
 *
 *  Even `true` is not a guarantee that nobody can pay: deactivating a Payment
 *  Link does NOT kill Checkout Sessions already minted from it, so a client who
 *  had the payment page open can still complete it. That case is caught on the
 *  other side — stripe-webhook refuses to flip a voided invoice and raises an
 *  `invoice_void_paid` operator notice. */
export async function deactivatePaymentLink(linkId: string): Promise<boolean> {
  if (!STRIPE_SECRET || !linkId) return false;
  try { await stripeReq(`payment_links/${encodeURIComponent(linkId)}`, { active: 'false' }); return true; }
  catch (e) {
    console.error(`[stripe] could not deactivate payment link ${linkId}: ${String((e as Error)?.message || e)} — it may still be live`);
    return false;
  }
}

// A Billing Portal session — the customer manages payment method, cancels,
// or changes plan through Stripe's own hosted surface. Requires a customer id.
export async function createBillingPortal(customerId: string, returnUrl?: string): Promise<{ url: string }> {
  const session = await stripeReq('billing_portal/sessions', {
    customer: customerId,
    return_url: returnUrl || `${SITE_URL}/presence.html`,
  });
  return { url: String(session.url) };
}

/** Sales item 260: a running subscription's price becomes `amountCents` per `interval`, on the same
 *  product, currency and card, with nothing charged for the change itself (no proration): the next
 *  charge is the new amount. `idem` makes a repeat a no-op at Stripe. Never throws. */
export async function changeSubscriptionPrice(subId: string, p: { amountCents: number; interval: 'month' | 'year'; idem: string }): Promise<{ ok: boolean; error?: string }> {
  try {
    const sub = await stripeReq(`subscriptions/${encodeURIComponent(subId)}`, {}, undefined, 'GET');
    const item = sub?.items?.data?.[0];
    const product = typeof item?.price?.product === 'string' ? item.price.product : item?.price?.product?.id;
    if (!item?.id || !product) return { ok: false, error: 'the subscription has no price to change' };
    await stripeReq(`subscriptions/${encodeURIComponent(subId)}`, {
      'items[0][id]': String(item.id),
      'items[0][price_data][currency]': String(item.price?.currency || 'usd'),
      'items[0][price_data][product]': String(product),
      'items[0][price_data][unit_amount]': String(Math.round(p.amountCents)),
      'items[0][price_data][recurring][interval]': p.interval,
      proration_behavior: 'none',
    }, p.idem);
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e as Error)?.message || e).slice(0, 200) }; }
}

export async function retrieveSubscription(subId: string): Promise<any> {
  return await stripeReq(`subscriptions/${encodeURIComponent(subId)}`, {}, undefined, 'GET');
}

export async function retrieveCheckoutSession(sessionId: string): Promise<any> {
  return await stripeReq(`checkout/sessions/${encodeURIComponent(sessionId)}`, { 'expand[0]': 'subscription' }, undefined, 'GET');
}

// ── Refunds and disputes (sales items 126, 127) ─────────────────────────────
// Read-only. A refund or a dispute made in Stripe reaches Studio OS as an event;
// commerce/charge_returns.ts reads the charge and its refunds, or the dispute, fresh
// from here rather than trusting what the event carried, so events that arrive late
// or out of order still land on Stripe's latest word. Each throws on a Stripe error
// (the caller answers "try again" and Stripe sends the event again).

/** One charge: its payment intent, amounts (amount, amount_captured, amount_refunded),
 *  refunded / disputed, how it was paid (payment_method_details.type). */
export async function retrieveCharge(id: string): Promise<any> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  return await stripeReq(`charges/${encodeURIComponent(id)}`, {}, undefined, 'GET');
}

/** Every refund on one charge, newest first (a charge holds far fewer than 100). */
export async function listChargeRefunds(chargeId: string): Promise<any[]> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const r = await stripeReq('refunds', { charge: chargeId, limit: '100' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

/** One dispute: amount, status, reason, evidence_details.due_by, and the balance
 *  transactions that took the money (and Stripe's fee) and gave it back. */
export async function retrieveDispute(id: string): Promise<any> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  return await stripeReq(`disputes/${encodeURIComponent(id)}`, {}, undefined, 'GET');
}

/** The disputes on one charge (a charge can be disputed once). */
export async function listChargeDisputes(chargeId: string): Promise<any[]> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const r = await stripeReq('disputes', { charge: chargeId, limit: '10' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

/** One payment intent: its metadata (presence_invoice_id, set on every pay link's
 *  payment) and latest_charge. */
export async function retrievePaymentIntent(id: string): Promise<any> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  return await stripeReq(`payment_intents/${encodeURIComponent(id)}`, {}, undefined, 'GET');
}

/** The Stripe invoice a payment intent paid, or '' when it paid none (a pay link's
 *  payment). Since 2025-03-31.basil a charge no longer names its invoice; Stripe's
 *  invoice payments list does. This is how a retainer charge is found. */
export async function invoiceForPaymentIntent(paymentIntentId: string): Promise<string> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const r = await stripeReq('invoice_payments', { 'payment[type]': 'payment_intent', 'payment[payment_intent]': paymentIntentId, limit: '1' }, undefined, 'GET');
  const first = Array.isArray(r?.data) ? r.data[0] : null;
  const inv = first?.invoice;
  return String((typeof inv === 'string' ? inv : inv?.id) || '');
}

// ── What reached the bank: fees and payouts, for the bookkeeper file (sales item 133) ──
// Read only. Stripe keeps its fee from each payment and pays the rest out in batches,
// so each payment has a balance transaction (amount, fee, net) and each payout lists
// the balance transactions it carried. These reads feed lib/stripe_ledger.ts.

/** Every page of a Stripe list, up to `maxPages` of 100; `more` says Stripe had more
 *  than that. Throws when Stripe can't be read, so a short list is never taken for a
 *  whole one. */
async function listAll(path: string, params: Record<string, string>, maxPages: number): Promise<{ data: any[]; more: boolean }> {
  const data: any[] = [];
  let after = '';
  for (let page = 0; page < maxPages; page++) {
    const res = await stripeReq(path, { ...params, limit: '100', ...(after ? { starting_after: after } : {}) }, undefined, 'GET');
    const got = Array.isArray(res?.data) ? res.data : [];
    data.push(...got);
    after = String(got.length ? got[got.length - 1]?.id || '' : '');
    if (!res?.has_more || !after) return { data, more: false };
  }
  return { data, more: true };
}

/** Each payment Stripe took between two moments (unix seconds), with the charge it came
 *  from: a charge carries its PaymentIntent's notes, so presence_invoice_id names the
 *  invoice. A card is type charge, a bank payment type payment. */
export async function listPaymentBalanceTransactions(fromSec: number, toSec: number, maxPages = 10): Promise<{ data: any[]; more: boolean }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const span = { 'created[gte]': String(Math.floor(fromSec)), 'created[lt]': String(Math.floor(toSec)), 'expand[]': 'data.source' };
  const [cards, banks] = await Promise.all(['charge', 'payment'].map((type) => listAll('balance_transactions', { ...span, type }, maxPages)));
  return { data: [...cards.data, ...banks.data], more: cards.more || banks.more };
}

/** Payouts due to arrive between two moments (unix seconds). */
export async function listPayouts(fromSec: number, toSec: number, maxPages = 5): Promise<{ data: any[]; more: boolean }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  return await listAll('payouts', { 'arrival_date[gte]': String(Math.floor(fromSec)), 'arrival_date[lt]': String(Math.floor(toSec)) }, maxPages);
}

/** What one automatic payout carried: its balance transactions, each naming its source. */
export async function listPayoutTransactions(payoutId: string, maxPages = 5): Promise<{ data: any[]; more: boolean }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  return await listAll('balance_transactions', { payout: String(payoutId) }, maxPages);
}

/** The PaymentIntent that paid a Stripe invoice (a retainer's monthly charge), or ''. */
export async function paymentIntentForInvoice(stripeInvoiceId: string): Promise<string> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const res = await stripeReq('invoice_payments', { invoice: String(stripeInvoiceId), limit: '10' }, undefined, 'GET');
  const rows = Array.isArray(res?.data) ? res.data : [];
  const paid = rows.find((x: any) => x?.status === 'paid' && x?.payment?.type === 'payment_intent') || rows.find((x: any) => x?.payment?.type === 'payment_intent');
  const pi = paid?.payment?.payment_intent;
  return String((typeof pi === 'string' ? pi : pi?.id) || '');
}

// ── Retainer cards (sales item 129) ──────────────────────────────────────────
/** Stripe's own page for a client to put in a new card (sales item 129): the
 *  customer portal, opened on "update your payment method" and nothing else, which
 *  Stripe's own guide sends a subscriber to when a charge fails. They come back to
 *  `doneUrl` once a card is saved, or to `returnUrl` if they leave first. A session
 *  lives a short while, so every press makes a new one. Stripe refuses until the
 *  customer portal has been saved once in its settings, and then this throws. */
export async function createCardUpdateSession(p: { customerId: string; returnUrl: string; doneUrl: string }): Promise<{ url: string }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const s = await stripeReq('billing_portal/sessions', {
    customer: p.customerId,
    return_url: p.returnUrl,
    'flow_data[type]': 'payment_method_update',
    'flow_data[after_completion][type]': 'redirect',
    'flow_data[after_completion][redirect][return_url]': p.doneUrl,
  });
  if (!/^https:\/\//.test(String(s?.url || ''))) throw new Error('no_session_url');
  return { url: String(s.url) };
}

// ── The daily check against Stripe (sales item 130) ──────────────────────────
// Reads only. Stripe sends each change as a message, and one that never lands (our
// server down for more than the three days Stripe keeps trying, a retry dropped) was
// never noticed. commerce/stripe_check.ts asks Stripe directly, once a day for each
// open invoice and each retainer, with these.

/** Every payment Stripe holds for one of our invoices, whichever link it came through:
 *  the pay link puts presence_invoice_id on the payment it makes. Stripe's search can
 *  lag a new payment by a minute, which a daily check never minds. */
export async function searchInvoicePayments(invoiceId: string): Promise<any[]> {
  const r = await stripeReq('payment_intents/search', { query: `metadata['presence_invoice_id']:'${invoiceId.replace(/'/g, '')}'`, limit: '10' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

/** A subscription's paid invoices since a moment (unix seconds): a retainer's charges. */
export async function listSubscriptionPaidInvoices(subId: string, sinceSec: number): Promise<any[]> {
  const r = await stripeReq('invoices', { subscription: subId, status: 'paid', 'created[gte]': String(Math.max(0, Math.floor(sinceSec))), limit: '24' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

/** The finished checkouts of one pay link: a retainer's approval, when its message was lost. */
export async function listLinkCompletedSessions(linkId: string): Promise<any[]> {
  const r = await stripeReq('checkout/sessions', { payment_link: linkId, status: 'complete', limit: '10' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

/** Refunds Stripe made since a moment (unix seconds), newest first: the daily check hands
 *  each one's charge to commerce/charge_returns.ts, for a refund whose message was lost. */
export async function listRecentRefunds(sinceSec: number): Promise<any[]> {
  const r = await stripeReq('refunds', { 'created[gte]': String(Math.max(0, Math.floor(sinceSec))), limit: '100' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

/** Disputes opened since a moment (unix seconds), newest first: the same, for a dispute. */
export async function listRecentDisputes(sinceSec: number): Promise<any[]> {
  const r = await stripeReq('disputes', { 'created[gte]': String(Math.max(0, Math.floor(sinceSec))), limit: '100' }, undefined, 'GET');
  return Array.isArray(r?.data) ? r.data : [];
}

// ── Deposits at booking, into the business's own Stripe (builder item 312) ──────
// A business connects a Stripe account of its own (Stripe Connect, the account's full
// dashboard is theirs: they pay Stripe's fees, Stripe pays them out, and refunds and
// disputes are between them and Stripe). A deposit is a charge made on that account, so
// the money goes straight to the business and never through the platform's Stripe. The
// platform takes no fee from it. commerce/deposits.ts decides when each call is made.
// Every call below that touches money names the business's account (Stripe-Account), and
// commerce/stripe_key.ts CONNECT_NEEDS lists what the key needs for each.

/** A connected account id, as Stripe writes them: acct_ and letters and digits. Pure. */
export const connectedIdOk = (id: unknown): id is string => /^acct_[A-Za-z0-9]{6,64}$/.test(String(id ?? ''));
/** Every call below that touches a deposit names a business's account, or isn't made: one can never
 *  land on the platform's own Stripe by mistake. */
const onAccount = (account: unknown): string => {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  if (!connectedIdOk(account)) throw new Error('no_account');
  return account;
};

/** A new Stripe account for a business, set up the way Stripe's own Standard accounts are:
 *  the business has Stripe's full dashboard, pays Stripe's fees itself, and Stripe asks it for
 *  its details and takes on what a payment loses (the platform is never on the hook). Only
 *  a site id rides in its notes. `idem` keeps a repeat press from making a second one. */
export async function createConnectedAccount(siteId: string, idem: string): Promise<{ id: string }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const a = await stripeReq('accounts', {
    'controller[stripe_dashboard][type]': 'full',
    'controller[fees][payer]': 'account',
    'controller[losses][payments]': 'stripe',
    'controller[requirement_collection]': 'stripe',
    'metadata[site_id]': String(siteId),
    'metadata[made_by]': 'studio_os',
  }, idem);
  if (!connectedIdOk(a?.id)) throw new Error('no_account_id');
  return { id: String(a.id) };
}

/** Stripe's own pages where the business gives Stripe its details (or finishes giving them).
 *  The address works once and for a few minutes; `refreshUrl` is where Stripe sends someone
 *  whose address ran out, `returnUrl` where it sends them when they're done. */
export async function createOnboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  const l = await stripeReq('account_links', { account: accountId, type: 'account_onboarding', return_url: returnUrl, refresh_url: refreshUrl });
  if (!/^https:\/\//.test(String(l?.url || ''))) throw new Error('no_link_url');
  return { url: String(l.url) };
}

/** A business's account as Stripe sees it now: whether it can take payments yet. */
export async function retrieveConnectedAccount(accountId: string): Promise<any> {
  if (!STRIPE_SECRET) throw new Error('not_configured');
  return await stripeReq(`accounts/${encodeURIComponent(accountId)}`, {}, undefined, 'GET');
}

/** Stripe's payment page for one booking's deposit, made on the business's account. It
 *  takes a card (paid at once, so the booking is settled while the customer waits), stops
 *  taking payment at `expiresAt` (Stripe's shortest is 30 minutes), and names the booking in
 *  its notes and on the payment, which is how the payment finds its booking again. */
export async function createDepositSession(p: { account: string; appointmentId: string; siteId: string; amountCents: number; name: string; description?: string; email?: string; successUrl: string; cancelUrl: string; expiresAt: number }): Promise<{ id: string; url: string; expires_at: number }> {
  const account = onAccount(p?.account);
  const tag = { kind: 'booking_deposit', appointment_id: p.appointmentId, site_id: p.siteId };
  const params: Record<string, string> = {
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(Math.max(1, Math.round(p.amountCents))),
    'line_items[0][price_data][product_data][name]': (p.name || 'Deposit').slice(0, 250),
    'payment_method_types[0]': 'card',
    expires_at: String(Math.floor(p.expiresAt)),
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    ...Object.fromEntries(Object.entries(tag).map(([k, v]) => [`metadata[${k}]`, v])),
    ...Object.fromEntries(Object.entries(tag).map(([k, v]) => [`payment_intent_data[metadata][${k}]`, v])),
  };
  if (p.description) params['line_items[0][price_data][product_data][description]'] = p.description.slice(0, 500);
  if (p.description) params['payment_intent_data[description]'] = `${p.name}: ${p.description}`.slice(0, 1000);
  if (p.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) params.customer_email = p.email;
  const s = await stripeReq('checkout/sessions', params, `deposit-${p.appointmentId}-${Math.floor(Number(p.expiresAt) / 60)}`, 'POST', account);   // sales item 344 (L03 #12): the hold's minute in the key
  if (!/^https:\/\//.test(String(s?.url || '')) || !s?.id) throw new Error('no_session_url');
  return { id: String(s.id), url: String(s.url), expires_at: Number(s.expires_at) || Math.floor(p.expiresAt) };
}

/** One deposit's payment page, read fresh: open, complete (and whether paid) or expired. */
export async function retrieveDepositSession(account: string, sessionId: string): Promise<any> {
  return await stripeReq(`checkout/sessions/${encodeURIComponent(sessionId)}`, {}, undefined, 'GET', onAccount(account));
}

/** Closes a deposit's payment page before its time, so nobody can pay it once the booking
 *  is let go. Stripe refuses for a page already paid (the caller reads it again). */
export async function expireDepositSession(account: string, sessionId: string): Promise<any> {
  return await stripeReq(`checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {}, `deposit-expire-${sessionId}`, 'POST', onAccount(account));
}

/** Gives a deposit back in full, from the business's account to the customer's card. `idem`
 *  makes a repeat the same refund. */
export async function refundDeposit(account: string, paymentIntentId: string, idem: string): Promise<{ id: string; status: string }> {
  const r = await stripeReq('refunds', { payment_intent: paymentIntentId, 'metadata[kind]': 'booking_deposit' }, idem, 'POST', onAccount(account));
  return { id: String(r?.id || ''), status: String(r?.status || '') };
}

/** A payment on a business's account: which deposit it paid, and how much went back. */
export async function retrieveConnectedCharge(account: string, chargeId: string): Promise<any> {
  return await stripeReq(`charges/${encodeURIComponent(chargeId)}`, {}, undefined, 'GET', onAccount(account));
}
