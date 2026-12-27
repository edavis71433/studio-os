// ════════════════════════════════════════════════════════════════════════════
//  STRIPE WEBHOOK — the single source of payment truth.
//
//  Deploy as its own Supabase Edge Function named `stripe-webhook`, with JWT
//  verification DISABLED (Stripe cannot send Supabase auth headers):
//
//      supabase functions deploy stripe-webhook --no-verify-jwt
//
//  Then in Stripe Dashboard → Developers → Webhooks → Add endpoint:
//      URL:    https://<project-ref>.supabase.co/functions/v1/stripe-webhook
//      Version: EXPECTED_STRIPE_VERSION below (the version this file reads)
//      Events: checkout.session.completed, payment_intent.succeeded,
//              payment_intent.payment_failed, payment_intent.processing,
//              checkout.session.async_payment_succeeded,
//              checkout.session.async_payment_failed,
//              customer.subscription.created / updated / deleted,
//              invoice.paid, invoice.payment_failed,
//              charge.refunded, refund.updated,
//              charge.dispute.created / updated / closed / funds_withdrawn / funds_reinstated
//      Builder item 312: a SECOND endpoint, "Events from: Connected accounts", to the same
//      URL, with checkout.session.completed, checkout.session.expired, account.updated,
//      account.application.deauthorized and charge.refunded; its own signing secret goes
//      in STRIPE_CONNECT_WEBHOOK_SECRET (deposits into each business's own Stripe).
//      (payment_intent.processing and the two async events carry the
//      "Processing" money state for delayed methods such as ACH — see
//      markPresenceInvoiceProcessing below; invoice.paid / payment_failed are
//      each retainer charge, sales item 128; the refund and dispute events are
//      sales items 126 and 127)
//  Copy the endpoint's signing secret (whsec_...) into this function's secrets
//  as STRIPE_WEBHOOK_SECRET. SB_URL / SERVICE_ROLE_KEY / (optionally)
//  STRIPE_SECRET must also be present, same values as the other functions.
//
//  WHAT IT DOES (and nothing more):
//    • Verifies the Stripe-Signature header (HMAC-SHA256, v1 scheme, 5-minute
//      timestamp tolerance, constant-time compare). Unverified requests get
//      400 and touch nothing. The browser is never trusted about money.
//    • checkout.session.completed (mode=payment) with metadata.invoice_id →
//      PATCH that invoice: status='paid', paid_at=<Stripe event time>. This is
//      the exact contract invoice_paylink writes into the session, and the
//      exact condition the opportunity won-loop sweeps for — so a payment
//      closes its linked opportunity as WON on the next sync, automatically.
//    • checkout.session.completed with metadata.order_id (public audit
//      checkout) → flips that audit order to paid, completing the promise the
//      checkout route's comment always made.
//    • payment_intent.succeeded with metadata.invoice_id → same invoice flip
//      (belt-and-suspenders; invoice_paylink stamps the intent metadata too).
//    • payment_intent.payment_failed → logged, nothing mutated. A failure is
//      information, not state.
//    • Everything else → 200 + log line. Unknown events must not error, or
//      Stripe retries forever.
//    • OBSERVABILITY: every processed event is recorded in
//      stripe_webhook_events (idempotency — duplicate deliveries are
//      acknowledged without re-processing), and every payment/failure lands a
//      row in stripe_payments — the ledger the admin's "Payments (live from
//      Stripe)" panel reads. Ledger writes are best-effort and never block
//      the invoice flip.
//
//  FAILURE BEHAVIOR: database write fails → 500, so Stripe retries with the
//  same event (the PATCH is idempotent: setting paid twice is setting paid).
//  Signature fails → 400, no retry storm, nothing touched. Every branch logs
//  one structured line: [stripe-webhook] <event> <outcome> <ids>.
// ════════════════════════════════════════════════════════════════════════════

import { fetchT } from '../_shared/fetch_t.ts';   // builder item 726: a call out gives up after its time limit
import { withoutHalves } from '../_shared/half_emoji.ts';
import { paidHeadline } from '../_shared/paid_words.ts';   // sales item 283: the bell's paid line, named as the app names it
const SB_URL = Deno.env.get('SB_URL') || Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';
// Builder item 312: deposits at booking are paid into each business's OWN Stripe account (Stripe
// Connect), and Stripe sends events about those accounts to a second endpoint of their own, "Events
// from: Connected accounts", signed with its own secret. Eric adds it when he switches Connect on
// (section 1b of the builder list) and puts its secret here. An event from it names the business's
// account (event.account) and is only ever handed to the deposits (POST /commerce/connect-event):
// it never reaches a branch below, so nothing in a business's own Stripe can mark the studio's
// invoices paid or touch its plans. Events: checkout.session.completed, checkout.session.expired,
// account.updated, account.application.deauthorized, charge.refunded.
const CONNECT_WEBHOOK_SECRET = Deno.env.get('STRIPE_CONNECT_WEBHOOK_SECRET') || '';
// L1: subscription lifecycle is delegated to the presence function's
// secret-gated billing-sync route (where provisioning + all secrets live), so
// this function stays the thin, single source of PAYMENT truth. Register these
// added events in the Stripe endpoint: checkout.session.completed (already),
// customer.subscription.created / updated / deleted.
const BILLING_SYNC_SECRET = Deno.env.get('BILLING_SYNC_SECRET') || Deno.env.get('SCHEDULER_SECRET') || '';

// Sales item 128: the Stripe version this file (and the presence function, which
// sends it on every call: commerce/stripe_shape.ts STRIPE_API_VERSION) was written
// for. The endpoint in Stripe is set to it. An event in another version is still
// processed (dropping money is never the answer), but the log says so loudly,
// because a field may have moved. tests/presence/stripe_retainer_charges_128_test.mjs
// holds this and STRIPE_API_VERSION together.
const EXPECTED_STRIPE_VERSION = '2026-05-27.dahlia';

// W4 (L3) — livemode guard. A test-mode event must never mutate live billing (or
// vice-versa). Expected mode is derived from the Stripe secret key prefix
// (sk_live_ / sk_test_) or set explicitly via STRIPE_EXPECT_LIVEMODE=true|false.
// If neither is known we FAIL OPEN (process) but log — never silently drop money.
function expectedLivemode(): boolean | null {
  const explicit = (Deno.env.get('STRIPE_EXPECT_LIVEMODE') || '').trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  const key = Deno.env.get('STRIPE_SECRET') || Deno.env.get('STRIPE_SECRET_KEY') || '';
  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) return true;
  if (key.startsWith('sk_test_') || key.startsWith('rk_test_')) return false;
  return null;
}

// Forward a Stripe object to presence /commerce/billing-sync. Best-effort with
// an honest failure: a non-2xx returns false so the caller can 500 → Stripe
// retries (the sync is idempotent). Never throws.
async function forwardBillingSync(type: string, object: unknown): Promise<boolean> {
  if (!BILLING_SYNC_SECRET) { console.error('[stripe-webhook] BILLING_SYNC_SECRET unset — cannot sync subscription; set it on this function'); return false; }
  try {
    const r = await fetch(`${SB_URL}/functions/v1/presence/commerce/billing-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-commerce-secret': BILLING_SYNC_SECRET, apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
      body: JSON.stringify({ type, object }),
    });
    if (!r.ok) { console.error(`[stripe-webhook] billing-sync ${type} returned ${r.status}`); return false; }
    return true;
  } catch (e) { console.error(`[stripe-webhook] billing-sync ${type} threw: ${String(e)}`); return false; }
}

/** Hand a just-paid presence invoice to the presence function so the OPERATOR is
 *  actually told: raiseNotice (bell/Today/Inbox + the Web Push this file could
 *  never fire), the operator email (this file has no Resend key and no recipient
 *  fallback chain), and the delivery-checklist tick for a paid deposit.
 *
 *  Same shape and same secret as forwardBillingSync — no new trust boundary. The
 *  body is an ID ONLY: the route re-reads the invoice from the database, so this
 *  hop can never assert an amount, a payee, or a paid state.
 *
 *  `delivered` is NOT "the route answered 2xx". The route answers 200 with
 *  {ignored} on a transient invoice re-read failure, and 200 with notice:false
 *  when its own insert failed inside — a HOLLOW 200 either way: payment
 *  recorded, operator never told, nothing retries (this idempotent event never
 *  re-runs). So the body's own flags decide: the operator has been told exactly
 *  when `notice` (told just now) or `already` (told on a previous delivery) is
 *  true, and ONLY that skips the caller's in-app floor. Never throws — a
 *  payment must never fail because its echo did. */
async function forwardInvoicePaid(invoiceId: string): Promise<{ delivered: boolean }> {
  if (!BILLING_SYNC_SECRET) { console.warn(`[stripe-webhook] BILLING_SYNC_SECRET unset — cannot send the operator's paid echo for ${invoiceId}; set it on this function`); return { delivered: false }; }
  try {
    const r = await fetch(`${SB_URL}/functions/v1/presence/commerce/invoice-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-commerce-secret': BILLING_SYNC_SECRET, apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
      body: JSON.stringify({ invoice_id: invoiceId }),
    });
    if (!r.ok) { console.warn(`[stripe-webhook] invoice-paid echo for ${invoiceId} returned ${r.status}`); return { delivered: false }; }
    const out = await r.json().catch(() => null);
    const d = out && typeof out === 'object' ? (out as { data?: { notice?: unknown; already?: unknown; ignored?: unknown } }).data : null;
    const delivered = !!d && (d.notice === true || d.already === true);
    if (!delivered) console.warn(`[stripe-webhook] invoice-paid echo for ${invoiceId} answered 200 but did NOT record the operator notice (${JSON.stringify(d || out)}) — falling back to the in-app floor`);
    return { delivered };
  } catch (e) { console.warn(`[stripe-webhook] invoice-paid echo for ${invoiceId} threw: ${String(e)}`); return { delivered: false }; }
}

/** A bank payment bounced (sales item 116): hand the invoice to the presence
 *  function, which makes the fresh pay link, tells the studio (bell, push, email)
 *  and emails the client the new link. An id only, the same secret, the same
 *  honest `delivered` as the paid echo above. Never throws. */
async function forwardInvoiceBounced(invoiceId: string): Promise<{ delivered: boolean }> {
  if (!BILLING_SYNC_SECRET) { console.warn(`[stripe-webhook] BILLING_SYNC_SECRET unset — cannot make a fresh pay link for bounced ${invoiceId}`); return { delivered: false }; }
  try {
    const r = await fetch(`${SB_URL}/functions/v1/presence/commerce/invoice-bounced`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-commerce-secret': BILLING_SYNC_SECRET, apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
      body: JSON.stringify({ invoice_id: invoiceId }),
    });
    if (!r.ok) { console.warn(`[stripe-webhook] invoice-bounced hop for ${invoiceId} returned ${r.status}`); return { delivered: false }; }
    const out = await r.json().catch(() => null);
    const d = out && typeof out === 'object' ? (out as { data?: { notice?: unknown; already?: unknown } }).data : null;
    return { delivered: !!d && (d.notice === true || d.already === true) };
  } catch (e) { console.warn(`[stripe-webhook] invoice-bounced hop for ${invoiceId} threw: ${String(e)}`); return { delivered: false }; }
}

/** A refund or a dispute made in Stripe (sales items 126, 127): hand its Stripe id
 *  to the presence function, which reads it fresh from Stripe, records it on the
 *  invoice, takes it off the money reports and tells the studio and the client. An id
 *  only, the same secret. Delivered only when the route says it was recorded (200);
 *  anything else is false, so the caller answers 500 and Stripe sends it again
 *  (the route is idempotent: a repeat records nothing and tells nobody twice). */
async function forwardChargeEvent(what: { charge?: string; dispute?: string }): Promise<boolean> {
  if (!BILLING_SYNC_SECRET) { console.error('[stripe-webhook] BILLING_SYNC_SECRET unset — cannot record a refund or dispute; set it on this function'); return false; }
  try {
    const r = await fetch(`${SB_URL}/functions/v1/presence/commerce/charge-event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-commerce-secret': BILLING_SYNC_SECRET, apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
      body: JSON.stringify(what),
    });
    if (!r.ok) { console.error(`[stripe-webhook] charge-event ${JSON.stringify(what)} returned ${r.status}`); return false; }
    return true;
  } catch (e) { console.error(`[stripe-webhook] charge-event ${JSON.stringify(what)} threw: ${String(e)}`); return false; }
}

/** Builder item 312: an event from a business's own Stripe account, handed on by its ids only (the
 *  account, the event's type, a payment page or a payment): the presence function reads each fresh
 *  from Stripe. True only when it was recorded, so a failure answers 500 and Stripe sends it again
 *  (the route is idempotent). Never throws. */
async function forwardConnectEvent(what: Record<string, string>): Promise<boolean> {
  if (!BILLING_SYNC_SECRET) { console.error('[stripe-webhook] BILLING_SYNC_SECRET unset — cannot record a deposit event; set it on this function'); return false; }
  try {
    const r = await fetch(`${SB_URL}/functions/v1/presence/commerce/connect-event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-commerce-secret': BILLING_SYNC_SECRET, apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
      body: JSON.stringify(what),
    });
    if (!r.ok) { console.error(`[stripe-webhook] connect-event ${what.type} returned ${r.status}`); return false; }
    return true;
  } catch (e) { console.error(`[stripe-webhook] connect-event ${what.type} threw: ${String(e)}`); return false; }
}

const enc = new TextEncoder();

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Stripe-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]
async function verifyStripeSignature(rawBody: string, header: string | null, secret: string = WEBHOOK_SECRET): Promise<boolean> {
  if (!header || !secret) return false;
  const parts: Record<string, string[]> = {};
  for (const kv of header.split(',')) {
    const [k, v] = kv.split('=', 2).map((s) => (s || '').trim());
    if (!k || !v) continue;
    (parts[k] ||= []).push(v);
  }
  const t = parts['t'] && parts['t'][0];
  const v1s = parts['v1'] || [];
  if (!t || !v1s.length) return false;
  const age = Math.abs(Date.now() / 1000 - Number(t));
  if (!isFinite(age) || age > 300) return false; // 5-minute tolerance
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  return v1s.some((v) => timingSafeEqual(v, expected));
}

async function db(path: string, method: string, payload: unknown): Promise<boolean> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, withoutHalves({
    method,
    headers: {
      apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`,
      'Content-Type': 'application/json', Prefer: 'return=minimal',
    },
    body: JSON.stringify(payload),
  }));
  return r.ok;
}

// POST returning {code, rows}. rows is the inserted row(s) ([] on an ignored
// conflict). code lets the caller tell a conflict (2xx, empty) from a real
// error (4xx/5xx) — e.g. a column that doesn't exist yet (migration not applied).
async function dbInsertReturning(path: string, payload: unknown, prefer: string): Promise<{ code: number; rows: any[] }> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${path}`, withoutHalves({
      method: 'POST',
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', Prefer: prefer },
      body: JSON.stringify(payload),
    }));
    if (!r.ok) return { code: r.status, rows: [] };
    return { code: r.status, rows: await r.json().catch(() => []) };
  } catch { return { code: 0, rows: [] }; }
}

// A read that FAILED is null, never an empty list (Dec 13 2026 review, L16 #1). An empty list
// meant "no such invoice", so a database hiccup while Stripe said "paid" answered Stripe 200
// "unknown invoice", the event was marked done, and the paid invoice stayed open for good.
// Only a read that worked and found nothing is "not there"; a failed one answers 500 so
// Stripe sends the event again.
async function dbGet(path: string): Promise<any[] | null> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
    });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}

// ── OBSERVABILITY (restores the incumbent webhook's behavior) ──
// stripe_webhook_events: one row per processed Stripe event (event_id, type,
// received_at) — the idempotency trail. stripe_payments: the ledger the
// admin's "Payments (live from Stripe)" panel reads. Ledger writes are
// best-effort: a failed observability insert is logged loudly but never
// blocks or fails the money truth (the invoice flip), because a 500 here
// would make Stripe retry an already-applied payment for a logging hiccup.
// W4 — CLAIM-FIRST idempotency. Try to INSERT the event row atomically (PK on
// event_id). Outcomes:
//   'claimed'   → we own this event, process it, then mark it done.
//   'done'      → a prior delivery already applied it; acknowledge, skip.
//   'processing'→ another in-flight delivery owns it; acknowledge (if it fails,
//                 its own 500 makes Stripe retry, which will find 'failed').
//   'retry'     → a prior attempt errored (status 'failed'); re-process (safe —
//                 every downstream action is idempotent).
//   'unknown'   → the row is there but reading it failed: we can't tell done from
//                 failed, so Stripe is asked to send it again later (L16 #1).
async function claimEvent(eventId: string, type: string, livemode: boolean | null): Promise<'claimed' | 'done' | 'processing' | 'retry' | 'unknown'> {
  if (!eventId) return 'claimed'; // no id to dedupe on — process (best-effort)
  const receivedAt = new Date().toISOString();
  const ins = await dbInsertReturning('stripe_webhook_events',
    { event_id: eventId, type, received_at: receivedAt, status: 'processing', livemode },
    'return=representation,resolution=ignore-duplicates');
  if (ins.rows.length > 0) return 'claimed';
  // A 4xx here almost always means the 0083 columns (status/livemode) aren't
  // applied yet on this environment. Fall back to the legacy schema so a deploy
  // that lands before its migration still dedupes (event_id/type/received_at)
  // instead of skipping every event. Zero-downtime-safe in either order.
  if (ins.code >= 400 || ins.code === 0) {
    const legacy = await dbInsertReturning('stripe_webhook_events',
      { event_id: eventId, type, received_at: receivedAt },
      'return=representation,resolution=ignore-duplicates');
    if (legacy.rows.length > 0) return 'claimed';   // fresh row → we own it
    if (legacy.code >= 200 && legacy.code < 300) return 'done';   // 2xx empty = genuine conflict → already recorded
    // Both inserts HARD-failed (transient DB error, code 0/4xx): we can't dedupe.
    // PROCESS rather than drop — dropping a checkout.session.completed here would
    // silently lose a paid signup's provisioning (reconcile only repairs EXISTING
    // entitlements). Downstream is idempotent, so a rare double-process is safe.
    console.error(`[stripe-webhook] claim insert failed for ${eventId} (codes ${ins.code}/${legacy.code}) — processing anyway to avoid dropping the event`);
    return 'claimed';
  }
  // 2xx + empty = a genuine PK conflict; decide by the existing row's status.
  const rows = await dbGet(`stripe_webhook_events?event_id=eq.${encodeURIComponent(eventId)}&select=status,received_at&limit=1`);
  // a failed read is not "done": an earlier try that failed would be acknowledged and lost
  if (rows === null) return 'unknown';
  const row = rows.length ? rows[0] : null;
  const status = row ? String(row.status || 'done') : 'done';
  if (status === 'failed') return 'retry';
  if (status === 'processing') {
    // Reclaim a STALE in-flight claim: a prior isolate likely died after claiming
    // but before settling. Without this, retries read 'processing' forever and the
    // event is never applied. 5-min window >> normal processing time.
    const ageMs = row?.received_at ? (Date.now() - Date.parse(String(row.received_at))) : 0;
    return ageMs > 5 * 60 * 1000 ? 'retry' : 'processing';
  }
  return 'done';
}

// Mark a claimed/retried event done once its side effects have been applied.
async function markEventDone(eventId: string, type: string) {
  if (!eventId) return;
  const ok = await db(`stripe_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`, 'PATCH',
    { type, status: 'done', processed_at: new Date().toISOString() });
  if (!ok) console.error(`[stripe-webhook] could not mark event ${eventId} done (non-fatal)`);
}

// Mark a claim failed so a Stripe retry re-processes it (and it's operator-visible).
async function markEventFailed(eventId: string) {
  if (!eventId) return;
  await db(`stripe_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`, 'PATCH', { status: 'failed' }).catch(() => {});
}

// One row per payment page (stripe_payments is unique on stripe_session_id), and the row
// follows the payment (Dec 13 2026 review, L16 #8). A bank payment's page is recorded
// "unpaid" when it completes; days later its "paid" (or "failed") used to be a second
// insert that the unique rule refused, so the list kept "unpaid" for money that arrived,
// and the receipt's paid amount (lib/paid_amount.ts, status=eq.paid) was never found.
// Now a settled word replaces an unsettled one, and a paid row is never undone: Stripe
// sends no event in order, so a late "unpaid" can't overwrite the "paid" that beat it.
function isSettledPaymentStatus(status: string): boolean { return status === 'paid' || status === 'failed'; }
async function recordPayment(session: any, md: Record<string, string>, status: string) {
  const sid = String(session.id || '');
  const row = {
    stripe_session_id: sid || null,
    stripe_payment_intent: (typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id) || (session.object === 'payment_intent' ? session.id : null),
    stripe_invoice_id: (typeof session.invoice === 'string' ? session.invoice : session.invoice?.id) || null,
    stripe_customer_id: (typeof session.customer === 'string' ? session.customer : session.customer?.id) || null,
    stripe_subscription_id: (typeof session.subscription === 'string' ? session.subscription : session.subscription?.id) || null,
    email: session.customer_details?.email || session.customer_email || null,
    amount: (Number(session.amount_total ?? session.amount ?? 0) || 0) / 100,
    currency: session.currency || 'usd',
    kind: md.kind || (session.mode === 'subscription' ? 'subscription' : 'one_time'),
    status,
    description: md.description || null,
    invoice_id: md.invoice_id || md.presence_invoice_id || null,   // sales item 147: a service invoice's payment keeps the payer's email against that invoice
    client_id: md.client_id || null,
  };
  if (!sid) {
    const ok = await db('stripe_payments', 'POST', row);
    if (!ok) console.error('[stripe-webhook] could not record payment in stripe_payments (non-fatal, no session id)');
    return;
  }
  const ins = await dbInsertReturning('stripe_payments?on_conflict=stripe_session_id', row, 'return=representation,resolution=ignore-duplicates');
  if (ins.code === 0 || ins.code >= 400) { console.error(`[stripe-webhook] could not record payment in stripe_payments (non-fatal, session ${sid}, ${ins.code})`); return; }
  if (ins.rows.length > 0 || !isSettledPaymentStatus(status)) return;   // a new row, or an unsettled word that changes nothing
  // the page was recorded before: its settled outcome replaces "unpaid", never a "paid"
  const ok = await db(`stripe_payments?stripe_session_id=eq.${encodeURIComponent(sid)}&status=neq.paid`, 'PATCH', { status });
  if (!ok) console.error(`[stripe-webhook] could not move stripe_payments ${sid} to ${status} (non-fatal)`);
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!SB_URL || !SB_SERVICE) { console.error('[stripe-webhook] misconfigured: missing SB_URL/SERVICE_ROLE_KEY'); return new Response('misconfigured', { status: 500 }); }

  const raw = await req.text();
  const ok = await verifyStripeSignature(raw, req.headers.get('stripe-signature'));
  // builder item 312: or signed by the Connect endpoint's own secret (events on the businesses' own accounts)
  const viaConnect = !ok && await verifyStripeSignature(raw, req.headers.get('stripe-signature'), CONNECT_WEBHOOK_SECRET);
  if (!ok && !viaConnect) {
    console.error('[stripe-webhook] signature verification FAILED — request rejected, nothing touched');
    return new Response('invalid signature', { status: 400 });
  }

  let event: any = null;
  try { event = JSON.parse(raw); } catch { return new Response('bad payload', { status: 400 }); }
  const type = String(event?.type || '');
  const eventId = String(event?.id || '');
  const obj = event?.data?.object || {};
  const eventTime = event?.created ? new Date(event.created * 1000).toISOString() : new Date().toISOString();
  const livemode = typeof event?.livemode === 'boolean' ? event.livemode : null;
  if (event?.api_version && event.api_version !== EXPECTED_STRIPE_VERSION) {
    console.error(`[stripe-webhook] VERSION MISMATCH event ${String(event?.id || '?')} (${type}) is ${event.api_version}, this code reads ${EXPECTED_STRIPE_VERSION} — processed, but check the endpoint's version in Stripe`);
  }

  // L3 — live/test guard: a signature can be valid yet come from the wrong mode
  // (a test event delivered to the live endpoint). Never mutate billing across
  // the mode boundary. Acknowledge 200 (not 400) so Stripe stops retrying.
  const expect = expectedLivemode();
  if (expect !== null && livemode !== null && livemode !== expect) {
    console.error(`[stripe-webhook] LIVEMODE MISMATCH event ${eventId} (${type}) livemode=${livemode}, expected ${expect} — ignored, nothing touched`);
    return new Response('ignored (livemode mismatch)', { status: 200 });
  }

  // Builder item 312: an event about a business's own account comes only through the Connect
  // endpoint, and that endpoint sends only those. Anything else is acknowledged and dropped, so a
  // crossed wire can't move an event onto the other side.
  const account = typeof event?.account === 'string' ? event.account : '';
  if (viaConnect !== !!account) {
    console.error(`[stripe-webhook] ${type} ${eventId} came through the ${viaConnect ? 'Connect endpoint without' : 'platform endpoint with'} a business's account — ignored, nothing touched`);
    return new Response('ignored (wrong endpoint)', { status: 200 });
  }

  // W4 — claim-first idempotency (atomic on the event_id PK). Stripe retries and
  // can deliver duplicates concurrently; only the delivery that wins the INSERT
  // processes. A completed/in-flight duplicate is acknowledged without re-running.
  const claim = await claimEvent(eventId, type, livemode);
  if (claim === 'unknown') {
    console.error(`[stripe-webhook] could not read event ${eventId} (${type}) back — 503 so Stripe sends it again`);
    return new Response('try again', { status: 503 });
  }
  if (claim === 'done') {
    console.log(`[stripe-webhook] duplicate event ${eventId} (${type}) — done, acknowledged without re-processing`);
    return new Response('ok', { status: 200 });
  }
  // Dec 13 2026 review, 04 #14b and L16 old-c (sales item 338): a repeat of an event another delivery is still
  // working on was answered "ok", so if that worker died Stripe had been told all was well and could stop sending
  // it. It is answered "try again" while the claim is fresh; Stripe's next try finds it done, or the claim stale
  if (claim === 'processing') {
    console.log(`[stripe-webhook] event ${eventId} (${type}) is still being worked on — 409 so Stripe tries again later`);
    return new Response('in progress, try again later', { status: 409 });
  }

  // one idempotent action: flip an invoice to paid, from Stripe truth
  const markInvoicePaid = async (invoiceId: string, via: string): Promise<Response> => {
    // L16 #19a (sales item 338): the write asks for the rows it changed. It asked for none, so an id that matched
    // nothing still read as a success and was logged as paid
    let changed: any[] | null = null;
    try {
      const r = await fetchT(`${SB_URL}/rest/v1/invoices?id=eq.${encodeURIComponent(invoiceId)}&select=id`, {   // builder item 726: a time limit on every call out
        method: 'PATCH', headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'paid', paid_at: eventTime }),
      });
      if (r.ok) { const j = await r.json().catch(() => null); changed = Array.isArray(j) ? j : null; }
    } catch { changed = null; }
    if (changed === null) {
      console.error(`[stripe-webhook] ${type} FAILED to mark invoice ${invoiceId} paid (via ${via}) — returning 500 so Stripe retries`);
      return new Response('db write failed', { status: 500 });
    }
    if (!changed.length) {
      console.warn(`[stripe-webhook] ${type}: no old-style invoice ${invoiceId} (via ${via}), so nothing was marked paid`);
      return new Response('ok', { status: 200 });
    }
    console.log(`[stripe-webhook] ${type} → invoice ${invoiceId} paid (via ${via}); linked opportunity closes as won on next sync`);
    return new Response('ok', { status: 200 });
  };

  // ── TAKE DOWN the "Still unpaid" reminder the paid invoice raised ──────────
  // runInvoiceReminders (commerce/lifecycle.ts) raises deal_followup with period
  // `invremind:<invoice id>`, and money landing is that row's ONLY teardown —
  // an unpaid-invoice reminder is deliberately undismissable by hand
  // (lib/inbox_feed.noticeDismissible) and no route in the platform can void an
  // invoice either. So this clear cannot be allowed to be skipped.
  //
  // It used to be the LAST statement of the paid-echo try{}: a throw at the deal
  // event POST or the site lookup jumped straight past it, and Stripe's retry
  // then short-circuited on `already paid` and never re-ran the echo — money
  // landed, row stranded, forever. It is now (a) its OWN unit that swallows
  // everything, (b) the FIRST thing the echo does, and (c) run on the
  // already-paid path too, so a retry heals a row a previous attempt stranded.
  // Returns the owning client_id so the echo below need not re-read the site.
  // Never throws; its result never affects payment processing.
  //
  // This function has no lib/notice.ts (it is a separate Edge Function with its
  // own db() helper), so the clear mirrors clearNotice's shape here.
  const clearInvoiceReminder = async (inv: any): Promise<string> => {
    try {
      const siteRow = (await dbGet(`presence_sites?id=eq.${encodeURIComponent(String(inv?.site_id ?? ''))}&select=client_id&limit=1`))?.[0];
      const clientId = String(siteRow?.client_id || '');
      if (!clientId) return '';
      await db(
        `presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&status=eq.active&period=eq.${encodeURIComponent(`invremind:${inv.id}`)}`,
        'PATCH', { status: 'dismissed' },
      );
      return clientId;
    } catch (e) {
      console.error(`[stripe-webhook] invremind clear best-effort failed for ${inv?.id}:`, e);
      return '';
    }
  };

  // MONEY AGAINST A WITHDRAWN INVOICE — the one payment outcome the product had
  // no record of. markPresenceInvoicePaid correctly refuses to resurrect a voided
  // invoice (a void invoice stays void), but the ONLY trace of that refusal was a
  // console.log and a stripe_payments row, and neither is inside the app.
  //
  // Two ordinary ways a client still pays one:
  //   · POST /sales/invoices/:id/void deactivates the Stripe Payment Link, and
  //     that call failed silently (Stripe said no, or was unreachable); or
  //   · they already had a Checkout Session open. Deactivating a Payment Link
  //     does NOT kill sessions already minted from it, so a client with the
  //     payment page loaded can complete it afterwards.
  //
  // Either way the studio is holding money on an invoice it withdrew, and has to
  // decide whether to refund it — so it has to SEE it. Raised on the ONE notice
  // model everything else uses (presence_plan_notices, unique on
  // (client_id, kind, period)), so it reaches the bell, Today and the Inbox with
  // no second notification system. The period is the invoice id, so a Stripe
  // retry of the same event re-raises nothing.
  //
  // DISMISSABLE by design (deliberately NOT in NOTICE_PROTECTED_KINDS): the
  // resolution — refund in Stripe, or keep the money and re-raise the invoice —
  // happens outside this application, so nothing here can ever tear the row down.
  // An undismissable row with no automatic teardown is a permanent one.
  //
  // Best-effort and fully swallowed: it can never affect the 200 that stops
  // Stripe retrying a payment we have already accepted. Requires migration 0119
  // (the kind CHECK); pre-migration the insert is rejected, logged, and the
  // payment is processed exactly as before.
  const noticeVoidedInvoicePaid = async (inv: any, via: string): Promise<void> => {
    try {
      const siteRow = (await dbGet(`presence_sites?id=eq.${encodeURIComponent(String(inv?.site_id ?? ''))}&select=client_id&limit=1`))?.[0];
      const clientId = String(siteRow?.client_id || '');
      if (!clientId) return;
      const amount = '$' + ((Number(inv.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      const what = inv.title || (inv.purpose === 'deposit' ? 'Deposit' : 'Invoice');
      await db('presence_plan_notices', 'POST', {
        site_id: inv.site_id, client_id: clientId, kind: 'invoice_void_paid',
        period: `voidpaid:${inv.id}`, status: 'active',
        headline: `Payment received on a withdrawn invoice — ${what} (${amount})`,
        body: 'This invoice was voided, so it has not been marked paid — but the money did arrive. Refund it in Stripe, or raise a fresh invoice if the work is going ahead.',
      });
      console.error(`[stripe-webhook] payment landed on VOIDED presence_invoice ${inv.id} (via ${via}) — invoice left void, operator notice raised`);
    } catch (e) {
      console.error(`[stripe-webhook] could not raise the voided-invoice-paid notice for ${inv?.id}:`, e);
    }
  };

  // ── MONEY THAT WENT WRONG QUIETLY (sales item 116, Nov 12 2026 review) ────
  // Three more payment outcomes that left no trace inside the app. Each raises a
  // Needs you line on the same rail and the same money kind as the voided case
  // above ('invoice_void_paid', 0119: priority, the alert icon, a tap opens the
  // deal), told apart by its period, so no kind list has to change:
  //   paidtwice:<invoice>:<payment>   a second payment landed on a paid invoice
  //   payamount:<invoice>:<payment>   the amount paid is not the amount owed
  //   bounced:<invoice>:g<n>          a bank payment was refused after it started
  // ignore-duplicates on (client_id, kind, period): a Stripe retry re-raises nothing.
  const money = (c: unknown) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  /** The Stripe payment this event is about, and how much it was for. One payment
   *  reaches us as a checkout session AND as its payment intent: both name the intent. */
  const paymentOf = (): { ref: string; cents: number | null } => {
    const ref = String(obj?.object === 'payment_intent' ? (obj?.id || '') : (typeof obj?.payment_intent === 'string' ? obj.payment_intent : (obj?.payment_intent?.id || '')));
    const raw = obj?.object === 'payment_intent' ? (obj?.amount_received ?? obj?.amount) : obj?.amount_total;
    // invoices are in US dollars; a payer shown another currency by Stripe pays a different NUMBER, which is not a wrong amount
    const usd = String(obj?.currency || 'usd').toLowerCase() === 'usd';
    const cents = !usd || raw === undefined || raw === null || !Number.isFinite(Number(raw)) ? null : Math.round(Number(raw));
    return { ref, cents };
  };
  const raiseMoneyNotice = async (inv: any, period: string, headline: string, body: string, clientIdKnown = ''): Promise<void> => {
    try {
      const clientId = clientIdKnown || String((await dbGet(`presence_sites?id=eq.${encodeURIComponent(String(inv?.site_id ?? ''))}&select=client_id&limit=1`))?.[0]?.client_id || '');
      if (!clientId) return;
      await dbInsertReturning('presence_plan_notices?on_conflict=client_id,kind,period', {
        site_id: inv.site_id, client_id: clientId, kind: 'invoice_void_paid', period, status: 'active',
        headline: headline.slice(0, 200), body: body.slice(0, 1000),
      }, 'return=minimal,resolution=ignore-duplicates');
      console.error(`[stripe-webhook] ${type} → ${period}: operator notice raised`);
    } catch (e) { console.error(`[stripe-webhook] could not raise ${period}:`, e); }
  };
  const whatOf = (inv: any) => String(inv.title || (inv.purpose === 'deposit' ? 'Deposit' : 'Invoice'));

  // ── PROCESSING (Oct 2026 benchmark, item 2) ─────────────────────────────
  // A delayed payment method (ACH debit and the like) completes the Checkout
  // session BEFORE the money settles: checkout.session.completed arrives with
  // payment_status 'unpaid', then payment_intent.processing, and only days
  // later payment_intent.succeeded / checkout.session.async_payment_succeeded.
  // Flipping the invoice paid on the first of those was a lie the studio would
  // act on ("the deposit is in — start the work"). Instead the row is stamped
  // processing_since (migration 0132): the client sees "Processing", no Pay
  // button; the studio sees "Processing" on Today and the record; the unpaid
  // reminder skips it. The paid flip (below) clears the stamp; a failed async
  // payment clears it too — the invoice is simply open again, and the failure
  // is logged like every other payment failure. Deploy-order tolerant: before
  // 0132 the column is missing, the PATCH 400s, and the row stays an ordinary
  // open invoice — logged, acknowledged (never a 500: Stripe would retry a
  // stamp that cannot land until the migration runs).
  const markPresenceInvoiceProcessing = async (invoiceId: string, via: string): Promise<Response> => {
    const found = await dbGet(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&select=id,status&limit=1`);
    if (found === null) { console.error(`[stripe-webhook] ${type} → could not read presence_invoice ${invoiceId} (via ${via}) — 500 so Stripe retries`); return new Response('db read failed', { status: 500 }); }
    const inv = found[0];
    if (!inv) { console.error(`[stripe-webhook] ${type} → presence_invoice ${invoiceId} not found (via ${via}) — acking`); return new Response('ok (unknown invoice)', { status: 200 }); }
    if (inv.status !== 'open') { console.log(`[stripe-webhook] ${type} → presence_invoice ${invoiceId} is '${inv.status}', not marking processing (via ${via})`); return new Response('ok (not open)', { status: 200 }); }
    // Dec 13 2026 review, 04 #14a (sales item 338): which payment is settling is kept (processing_ref, 0602), so a
    // card declined in a second tab is never read as this bank payment bouncing
    const settling = paymentOf().ref;
    let ok = await db(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&status=eq.open`, 'PATCH', { processing_since: eventTime, processing_ref: settling, updated_at: eventTime });
    if (!ok) ok = await db(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&status=eq.open`, 'PATCH', { processing_since: eventTime, updated_at: eventTime });   // before 0602
    if (ok) console.log(`[stripe-webhook] ${type} → presence_invoice ${invoiceId} PROCESSING (via ${via})`);
    else console.error(`[stripe-webhook] ${type} → could not stamp presence_invoice ${invoiceId} processing_since (migration 0132 applied?) — the invoice stays open/upcoming until the payment settles`);
    return new Response('ok', { status: 200 });
  };
  const clearPresenceInvoiceProcessing = async (invoiceId: string, via: string): Promise<void> => {
    const ok = await db(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&status=eq.open`, 'PATCH', { processing_since: null, updated_at: eventTime });
    console[ok ? 'log' : 'error'](`[stripe-webhook] ${type} → presence_invoice ${invoiceId} processing ${ok ? 'cleared' : 'NOT cleared (migration 0132 applied?)'} (via ${via}) — the invoice is open again`);
  };
  // A payment that FAILED. Two different things arrive here:
  //   · a card declined on the pay page: nothing was settling, the link is not
  //     spent, the client just tries again. Nothing to tell anyone (as before).
  //   · a BANK payment refused after it started (the invoice was Processing). The
  //     link took its one payment when the session completed and has switched
  //     itself off, so "open again" used to mean an unpaid invoice whose Pay
  //     button, Send and reminders all handed out a dead link, with a log line as
  //     the only record (sales item 116). Now the spent link comes off the row,
  //     link_gen moves on (0188) so the next link is a NEW one, and the presence
  //     function makes that link, tells the studio and emails the client.
  // Stripe sends the bounce twice (the session's async_payment_failed and the
  // intent's payment_failed); the guarded write lets only the first one act.
  // Before 0188 the guarded write is refused and the old clear runs instead.
  // False when the invoice couldn't be read (L16 #1): the caller answers 500 and Stripe sends
  // the bounce again, rather than an "unknown" invoice getting no fresh link and no notice.
  const bouncePresenceInvoice = async (invoiceId: string, via: string): Promise<boolean> => {
    const found = (await dbGet(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&select=id,site_id,deal_id,title,amount_cents,purpose,status,processing_since,processing_ref,link_gen&limit=1`))
      ?? (await dbGet(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&select=id,site_id,deal_id,title,amount_cents,purpose,status,processing_since,link_gen&limit=1`));   // before 0602
    if (found === null) { console.error(`[stripe-webhook] ${type} → could not read presence_invoice ${invoiceId} for a failed payment (via ${via}) — 500 so Stripe retries`); return false; }
    const inv = found[0];
    // 04 #14a (sales item 338): another payment failed (a card declined in a second tab) while the bank payment that
    // is settling goes on: the invoice keeps waiting for it, its link and the client left alone
    const failedRef = paymentOf().ref;
    if (inv && inv.status === 'open' && inv.processing_since && inv.processing_ref && failedRef && String(inv.processing_ref) !== failedRef) {
      console.log(`[stripe-webhook] ${type} → a different payment failed on presence_invoice ${invoiceId} (via ${via}) while ${inv.processing_ref} settles — nothing changed`);
      return true;
    }
    if (!inv || inv.status !== 'open' || !inv.processing_since) { await clearPresenceInvoiceProcessing(invoiceId, via); return true; }
    const gen = Math.max(0, Math.trunc(Number(inv.link_gen) || 0)) + 1;
    let moved: any[] = [];
    try {
      const r = await fetch(`${SB_URL}/rest/v1/presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&status=eq.open&processing_since=not.is.null`, {
        method: 'PATCH',
        headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ processing_since: null, stripe_url: null, stripe_payment_link_id: null, link_gen: gen, updated_at: eventTime }),
      });
      if (!r.ok) { await clearPresenceInvoiceProcessing(invoiceId, via); return true; }
      moved = await r.json().catch(() => []);
    } catch { await clearPresenceInvoiceProcessing(invoiceId, via); return true; }
    if (!Array.isArray(moved) || moved.length === 0) return true;   // the other bounce event got here first
    console.error(`[stripe-webhook] ${type} → bank payment BOUNCED on presence_invoice ${invoiceId} (via ${via}) — open again, spent link removed`);
    const hop = await forwardInvoiceBounced(invoiceId);
    if (!hop.delivered) {
      // THE FLOOR, as for a paid echo that didn't land: the studio is still told, in the app
      await raiseMoneyNotice(inv, `bounced:${inv.id}:g${gen}`, `Bank payment bounced: ${whatOf(inv)} (${money(inv.amount_cents)})`,
        'Their bank refused the payment, so the invoice is unpaid again and its old pay link no longer works. Open the deal and press Send on the invoice to give them a fresh one.');
    }
    return true;
  };

  // Multi-tenant service invoices/deposits (presence_invoices) — same one authority,
  // flipped via metadata.presence_invoice_id (threaded onto the Payment Link's intent).
  const markPresenceInvoicePaid = async (invoiceId: string, via: string): Promise<Response> => {
    // Fetch first: (a) an unknown id must NOT log a false success, (b) only an
    // OPEN invoice may flip (a voided one stays void even if its old link is paid),
    // (c) the row's site/deal ids feed the owner-facing echo below.
    // paid_method (0167) and paid_ref (0188) tell a SECOND payment from Stripe repeating
    // itself; before those migrations the wider read is refused and the old one stands.
    // L16 #1: a read that FAILED answers 500 so Stripe sends the payment again; only a read
    // that worked and found nothing is an unknown invoice.
    const found = (await dbGet(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&select=id,site_id,deal_id,title,amount_cents,purpose,status,paid_method,paid_ref&limit=1`))
      ?? (await dbGet(`presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&select=id,site_id,deal_id,title,amount_cents,purpose,status&limit=1`));
    if (found === null) {
      console.error(`[stripe-webhook] ${type} → could not read presence_invoice ${invoiceId} (via ${via}) — 500 so Stripe retries the payment`);
      return new Response('db read failed', { status: 500 });
    }
    const inv = found[0];
    const pay = paymentOf();
    if (!inv) {
      console.error(`[stripe-webhook] ${type} → presence_invoice ${invoiceId} not found (via ${via}) — acking so Stripe stops retrying`);
      return new Response('ok (unknown invoice)', { status: 200 });
    }
    if (inv.status === 'paid') {
      // The healing path. A retry lands here whenever a previous attempt flipped
      // the row but died before (or during) its echo. The clear is idempotent —
      // it matches only still-ACTIVE invremind rows — so re-running it costs one
      // no-op PATCH and is the only thing that can rescue a stranded reminder.
      const clientId = await clearInvoiceReminder(inv);
      // PAID TWICE (sales item 116). This branch used to end here without a word,
      // whoever was paying. It is a second payment when the invoice was marked paid
      // by hand (Stripe never paid it, so any Stripe money is extra: the studio
      // recorded a check and the client still had the pay page open), or when a
      // DIFFERENT Stripe payment paid it. The same payment again is just Stripe
      // repeating itself, and stays silent.
      const byHand = String(inv.paid_method || '') !== '';
      const other = String(inv.paid_ref || '') !== '' && !!pay.ref && String(inv.paid_ref) !== pay.ref;
      if (pay.ref && (byHand || other)) {
        await raiseMoneyNotice(inv, `paidtwice:${inv.id}:${pay.ref}`, `Paid twice, refund one: ${whatOf(inv)} (${money(inv.amount_cents)})`,
          `This invoice was already paid${byHand ? ', by a payment you recorded by hand' : ''}, and ${pay.cents !== null ? money(pay.cents) : 'another payment'} has now come in for it online. Refund the online one in Stripe${byHand ? ', or keep it and Undo the one you recorded' : ''}.`, clientId);
      }
      return new Response('ok (already paid)', { status: 200 });
    }
    if (inv.status !== 'open') {
      console.log(`[stripe-webhook] ${type} → presence_invoice ${invoiceId} is '${inv.status}', not flipping (via ${via})`);
      // A payment on a VOIDED invoice is money taken against something the studio
      // withdrew — the refusal to flip it is right, but it must be VISIBLE.
      // Only 'void': any other non-open status is not a withdrawal.
      if (inv.status === 'void') await noticeVoidedInvoicePaid(inv, via);
      return new Response('ok (not open)', { status: 200 });
    }
    // return=representation so ONLY the write that actually flipped the row (the
    // race winner) emits the owner echo — a concurrent duplicate matches 0 rows.
    // The flip also clears processing_since (0132). Before that migration the
    // column is unknown and the PATCH 400s — retry the pre-0132 body rather than
    // 500 (a 500 here makes Stripe retry a payment that can never land).
    const flipWith = (body: Record<string, unknown>) => fetch(`${SB_URL}/rest/v1/presence_invoices?id=eq.${encodeURIComponent(invoiceId)}&status=eq.open`, {
      method: 'PATCH',
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
    // paid_ref (0188) remembers WHICH payment paid it; before that migration the column is refused too
    let flipped = await flipWith({ status: 'paid', paid_at: eventTime, updated_at: eventTime, processing_since: null, paid_ref: pay.ref });
    if (!flipped.ok) flipped = await flipWith({ status: 'paid', paid_at: eventTime, updated_at: eventTime, processing_since: null });
    if (!flipped.ok) flipped = await flipWith({ status: 'paid', paid_at: eventTime, updated_at: eventTime });
    if (!flipped.ok) {
      console.error(`[stripe-webhook] ${type} FAILED to mark presence_invoice ${invoiceId} paid (via ${via}) — returning 500 so Stripe retries`);
      return new Response('db write failed', { status: 500 });
    }
    const flippedRows = await flipped.json().catch(() => []);
    if (!Array.isArray(flippedRows) || flippedRows.length === 0) {
      return new Response('ok (already flipped by a concurrent event)', { status: 200 });
    }
    // FIRST, before anything that can throw: take the "Still unpaid" row down.
    // Everything after it is an ADDITION to the owner's view; this is a REMOVAL
    // of a line that now contradicts reality ("Still unpaid — Deposit ($500)"
    // directly above "Paid — Deposit ($500)"), and it is the only clear that row
    // will ever get. Ordering is the whole fix — it is deliberately not inside
    // the echo's try{}, because that try is what used to swallow its turn.
    const clientId = await clearInvoiceReminder(inv);
    // THE WRONG AMOUNT (sales item 116): the amount paid was never compared with
    // the amount owed. A client with the pay page open from before a part payment
    // was recorded pays the old, higher amount; the invoice is paid, and the
    // studio is holding the difference. The row that was flipped is the truth of
    // what was owed at that moment.
    const owed = Math.round(Number(flippedRows[0]?.amount_cents ?? inv.amount_cents) || 0);
    if (pay.cents !== null && pay.cents !== owed) {
      await raiseMoneyNotice(inv, `payamount:${inv.id}:${pay.ref || 'x'}`,
        pay.cents > owed ? `Paid too much, refund the difference: ${whatOf(inv)}` : `Paid less than owed: ${whatOf(inv)}`,
        pay.cents > owed ? `${money(pay.cents)} came in online for an invoice that was down to ${money(owed)}. It is marked paid. Refund ${money(pay.cents - owed)} in Stripe.`
          : `${money(pay.cents)} came in online for an invoice of ${money(owed)}. It is marked paid, so ${money(owed - pay.cents)} is not being asked for: raise an invoice for the rest if it is still owed.`, clientId);
    }
    // The owner-facing echo: a deal event (Pipeline history) + a notice (bell /
    // Today / Inbox) — without these, payment was invisible inside the app.
    try {
      const amount = '$' + ((Number(inv.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      if (inv.deal_id) {
        await db('presence_deal_events', 'POST', {
          site_id: inv.site_id, deal_id: inv.deal_id, kind: 'invoice_paid',
          actor: 'stripe', actor_kind: 'system',
          detail: { invoice_id: inv.id, amount_cents: Number(inv.amount_cents) || 0, purpose: inv.purpose },
        });
      }
      // ── THE OPERATOR ECHO ────────────────────────────────────────────────
      // Eric's client paid a deposit and Eric got NO EMAIL. This raw notice
      // INSERT was the whole of it, and it was two things short of the rest of
      // the product: it bypassed raiseNotice, so it never fired the Web Push
      // every other notice fires; and this function has never contained the
      // string `sendEmail` at all.
      //
      // Both live in the presence function (Resend key, VAPID keys, the brand
      // loader, and studioRecipient's fallback chain — presence_identity.email
      // is blank on the studio's own site, so the naive lookup finds nobody).
      // So the echo is DELEGATED over the same secret-gated hop this file
      // already uses for subscriptions (forwardBillingSync), and this function
      // stays the thin single source of payment truth. The route re-reads the
      // invoice from the database — this call passes an id, never an amount.
      const echoed = await forwardInvoicePaid(String(inv.id));
      if (!echoed.delivered && clientId) {
        // THE FLOOR. If the presence function is unreachable, not yet deployed,
        // OR answered a hollow 200 (its re-read hiccuped / its own insert
        // failed — the body's notice/already flags say so), the operator still
        // gets the in-app row the old code wrote — just without the push, the
        // mail, or the checklist tick. Never silent: a warn says exactly what
        // was lost, because "the payment worked but the studio was never told"
        // is the failure this whole change exists to end. ignore-duplicates on
        // the unique (client_id, kind, period) key, so a floor written after a
        // half-successful echo (or a retry) never errors and never doubles.
        console.warn(`[stripe-webhook] invoice-paid echo hop FAILED for ${invoiceId} — falling back to the in-app notice only (no push, no operator email)`);
        // sales item 283 (Dec 21 live check): this line read "Paid — Deposit ($1.00)", naming no one. It names the payer
        // as the presence route does, the deal's contact, else the deal's title; a read that fails names no one.
        let who = '';
        if (inv.deal_id) {
          const deal = (await dbGet(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${inv.site_id}&select=title,contact_id&limit=1`))?.[0];
          const contact = deal?.contact_id ? (await dbGet(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${inv.site_id}&select=name&limit=1`))?.[0] : null;
          who = String(contact?.name || deal?.title || '');
        }
        await dbInsertReturning('presence_plan_notices?on_conflict=client_id,kind,period', {
          site_id: inv.site_id, client_id: clientId, kind: 'invoice_paid',
          period: `paid:${inv.id}`, status: 'active',
          headline: paidHeadline(inv, amount, who),
          body: inv.purpose === 'deposit' ? 'The deposit landed. You can start the work.' : 'The payment landed — nothing else to do.',
        }, 'return=minimal,resolution=ignore-duplicates');
      }
      // A failure past here must be VISIBLE but never fatal — warn, never a bare
      // catch{}. The payment is already recorded; only its echo can be lost.
    } catch (e) { console.warn(`[stripe-webhook] paid-echo best-effort failed for ${invoiceId}: ${String((e as Error)?.message || e)} (payment stands)`); }
    console.log(`[stripe-webhook] ${type} → presence_invoice ${invoiceId} paid (via ${via})`);
    return new Response('ok', { status: 200 });
  };

  // Dispatch returns the Response; the claim is settled ONCE afterward — done on
  // 200, failed on anything else — so a Stripe retry of a failed event re-runs
  // (claim === 'retry') instead of being swallowed as a duplicate.
  // Builder item 312: an event on a business's own account goes to its deposits and nowhere else.
  // Only a deposit's payment page or payment (metadata.kind booking_deposit, set by Studio OS when it
  // made them) and the account's own news are handed on; the business's other Stripe business is
  // none of ours and is acknowledged untouched.
  const connectedEvent = async (): Promise<Response> => {
    const md = obj?.metadata || {};
    let what: Record<string, string> | null = null;
    if (type.startsWith('checkout.session.') && md.kind === 'booking_deposit') what = { account, type, session: String(obj.id || '') };
    else if (type === 'account.updated' || type === 'account.application.deauthorized') what = { account, type };
    else if (type === 'charge.refunded' && md.kind === 'booking_deposit') what = { account, type, charge: String(obj.id || '') };
    if (!what) { console.log(`[stripe-webhook] ${type} on a business's own account (not a deposit) — acknowledged, nothing touched`); return new Response('ok', { status: 200 }); }
    if (!(await forwardConnectEvent(what))) { console.error(`[stripe-webhook] ${type} deposit event not recorded — 500 so Stripe retries`); return new Response('connect event failed', { status: 500 }); }
    console.log(`[stripe-webhook] ${type} → deposit event recorded`);
    return new Response('ok', { status: 200 });
  };

  const dispatch = async (): Promise<Response> => {
    try {
      if (account) return await connectedEvent();   // builder item 312: never the platform's branches below
      if (type === 'checkout.session.completed') {
        const md = obj.metadata || {};
        await recordPayment(obj, md, String(obj.payment_status || 'paid') === 'paid' ? 'paid' : String(obj.payment_status || ''));
        // L1: a self-serve subscription purchase → provision via billing-sync.
        if (String(obj.mode || '') === 'subscription' || md.kind === 'subscription') {
          const ok = await forwardBillingSync(type, obj);
          if (!ok) { console.error(`[stripe-webhook] ${type} subscription sync failed — 500 so Stripe retries`); return new Response('sync failed', { status: 500 }); }
          console.log(`[stripe-webhook] ${type} → subscription provisioned (client ${md.client_id || '?'}, plan ${md.plan || '?'})`);
          return new Response('ok', { status: 200 });
        }
        if (md.invoice_id) return await markInvoicePaid(String(md.invoice_id), 'checkout.session metadata');
        if (md.order_id) {
          const wrote = await db(`audit_orders?id=eq.${encodeURIComponent(String(md.order_id))}`, 'PATCH', { status: 'paid', paid_at: eventTime });
          if (!wrote) { console.error(`[stripe-webhook] ${type} FAILED to mark audit order ${md.order_id} paid`); return new Response('db write failed', { status: 500 }); }
          console.log(`[stripe-webhook] ${type} → audit order ${md.order_id} paid`);
          return new Response('ok', { status: 200 });
        }
        if (md.presence_invoice_id) {
          // A session can COMPLETE before the money settles (payment_status
          // 'unpaid' — ACH and other delayed methods). That is Processing, not
          // Paid; the async_payment_succeeded / payment_intent.succeeded event
          // flips it later. Only a 'paid' session flips the invoice here.
          const ps = String(obj.payment_status || 'paid');
          // 'no_payment_required' is Stripe's word for a settled $0 session — paid, not processing
          if (ps !== 'paid' && ps !== 'no_payment_required') return await markPresenceInvoiceProcessing(String(md.presence_invoice_id), `checkout.session completed, payment_status ${ps}`);
          return await markPresenceInvoicePaid(String(md.presence_invoice_id), 'checkout.session metadata');
        }
        console.log(`[stripe-webhook] ${type} with no invoice_id/order_id metadata (session ${obj.id || '?'}) — payment recorded, nothing to flip`);
        return new Response('ok', { status: 200 });
      }

      // The settled end of a delayed payment (ACH cleared) — same flip as a card.
      if (type === 'checkout.session.async_payment_succeeded') {
        const md = obj.metadata || {};
        await recordPayment(obj, md, 'paid');
        if (md.presence_invoice_id) return await markPresenceInvoicePaid(String(md.presence_invoice_id), 'async_payment_succeeded');
        if (md.invoice_id) return await markInvoicePaid(String(md.invoice_id), 'async_payment_succeeded');
        console.log(`[stripe-webhook] ${type} with no invoice metadata (session ${obj.id || '?'}) — acknowledged`);
        return new Response('ok', { status: 200 });
      }
      // A delayed payment that FAILED after the session completed: the invoice
      // goes back to plain open (the client can pay again), the failure is logged.
      if (type === 'checkout.session.async_payment_failed') {
        const md = obj.metadata || {};
        await recordPayment(obj, md, 'failed');
        if (md.presence_invoice_id && !(await bouncePresenceInvoice(String(md.presence_invoice_id), 'async_payment_failed'))) return new Response('db read failed', { status: 500 });
        console.error(`[stripe-webhook] delayed payment FAILED${md.presence_invoice_id ? ` for presence_invoice ${md.presence_invoice_id}` : ''} (session ${obj.id || '?'}) — invoice open again, nothing marked paid`);
        return new Response('ok', { status: 200 });
      }
      // Stripe accepted the payment but the bank has not settled it yet.
      if (type === 'payment_intent.processing') {
        const md = obj.metadata || {};
        if (md.presence_invoice_id) return await markPresenceInvoiceProcessing(String(md.presence_invoice_id), 'payment_intent.processing');
        console.log(`[stripe-webhook] ${type} with no presence invoice metadata (${obj.id || '?'}) — acknowledged`);
        return new Response('ok', { status: 200 });
      }

      if (type === 'payment_intent.succeeded') {
        const md = obj.metadata || {};
        if (md.invoice_id) return await markInvoicePaid(String(md.invoice_id), 'payment_intent metadata');
        if (md.presence_invoice_id) return await markPresenceInvoicePaid(String(md.presence_invoice_id), 'payment_intent metadata');
        console.log(`[stripe-webhook] ${type} with no invoice metadata (${obj.id || '?'}) — acknowledged`);
        return new Response('ok', { status: 200 });
      }

      if (type === 'payment_intent.payment_failed') {
        const md = obj.metadata || {};
        await recordPayment(obj, md, 'failed');
        // A processing (ACH) payment that bounced: the stamp comes off so the
        // invoice shows Upcoming/Overdue with its Pay button again.
        if (md.presence_invoice_id && !(await bouncePresenceInvoice(String(md.presence_invoice_id), 'payment_intent.payment_failed'))) return new Response('db read failed', { status: 500 });
        console.error(`[stripe-webhook] payment FAILED${md.invoice_id ? ` for invoice ${md.invoice_id}` : ''} (${obj.id || '?'}): ${obj.last_payment_error?.message || 'no detail'} — invoice state unchanged`);
        return new Response('ok', { status: 200 });
      }

      // REFUNDS AND DISPUTES (sales items 126, 127). A refund made in Stripe, full or
      // part, used to leave the invoice Paid and counted everywhere, and a dispute
      // raised nothing at all. charge.refunded carries the charge, refund.updated a
      // refund that settled or failed, and charge.dispute.* the dispute. Each hands an
      // id to the presence function, which reads the charge or the dispute fresh from
      // Stripe (so these events may come in any order) and does the rest. A charge
      // that isn't Studio OS's own (an audit order, a plan) is recorded nowhere.
      if (type === 'charge.refunded' || type === 'refund.updated') {
        const charge = type === 'charge.refunded' ? String(obj.id || '') : String((typeof obj.charge === 'string' ? obj.charge : obj.charge?.id) || '');
        if (!charge) { console.log(`[stripe-webhook] ${type} names no charge (${obj.id || '?'}) — acknowledged`); return new Response('ok', { status: 200 }); }
        if (!(await forwardChargeEvent({ charge }))) { console.error(`[stripe-webhook] ${type} for ${charge} not recorded — 500 so Stripe retries`); return new Response('sync failed', { status: 500 }); }
        console.log(`[stripe-webhook] ${type} → refunds on ${charge} recorded`);
        return new Response('ok', { status: 200 });
      }
      if (type === 'charge.dispute.created' || type === 'charge.dispute.updated' || type === 'charge.dispute.closed' || type === 'charge.dispute.funds_withdrawn' || type === 'charge.dispute.funds_reinstated') {
        const dispute = String(obj.id || '');
        if (!dispute) { console.log(`[stripe-webhook] ${type} names no dispute — acknowledged`); return new Response('ok', { status: 200 }); }
        if (!(await forwardChargeEvent({ dispute }))) { console.error(`[stripe-webhook] ${type} for ${dispute} not recorded — 500 so Stripe retries`); return new Response('sync failed', { status: 500 }); }
        console.log(`[stripe-webhook] ${type} → dispute ${dispute} recorded (${obj.status || '?'})`);
        return new Response('ok', { status: 200 });
      }

      // SERVICE RETAINER settlement (recurring service charges). SaaS entitlement
      // rides subscription.* + checkout — it never uses invoice.*, so this branch
      // is purely additive and cannot touch SaaS. Forward ONLY when the object is
      // tagged with the service-retainer PURPOSE (on the invoice or its subscription
      // details); billing-sync then updates the retainer and records the settlement,
      // once per Stripe invoice, so invoice.paid and invoice.payment_succeeded for
      // the same charge record it once. (Register invoice.paid and
      // invoice.payment_failed in the Stripe endpoint: without them no charge is
      // recorded; retainer STATUS also stays correct via the always-registered
      // customer.subscription.* events below.)
      // Sales item 128: the endpoint listens for invoice.paid (Stripe's name for a
      // charge that landed; invoice.payment_succeeded is the older one, still read),
      // and since Stripe's 2025-03-31 version an invoice carries its subscription's
      // notes under parent.subscription_details, not subscription_details. Reading
      // only the old place meant no retainer charge was ever recognised.
      if (type === 'invoice.paid' || type === 'invoice.payment_succeeded' || type === 'invoice.payment_failed') {
        const imd = obj.metadata || {};
        const pmd = obj.parent?.subscription_details?.metadata || {};
        const smd = obj.subscription_details?.metadata || {};
        const isRetainer = [imd, pmd, smd].some((m: any) => m.purpose === 'service_retainer' || m.kind === 'service_retainer');
        if (isRetainer) {
          const ok = await forwardBillingSync(type, obj);
          if (!ok) { console.error(`[stripe-webhook] ${type} retainer sync failed — 500 so Stripe retries`); return new Response('sync failed', { status: 500 }); }
          console.log(`[stripe-webhook] ${type} → service retainer settled (sub ${(typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id) || obj.parent?.subscription_details?.subscription || '?'})`);
        } else {
          console.log(`[stripe-webhook] ${type} (not a service retainer) — acknowledged, entitlement unaffected`);
        }
        return new Response('ok', { status: 200 });
      }

      // L1: subscription lifecycle → entitlement sync (renewal, past-due grace,
      // voluntary pause, cancellation). Delegated to billing-sync; a failed sync
      // returns 500 so Stripe retries the (idempotent) event.
      if (type === 'customer.subscription.created' || type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
        const ok = await forwardBillingSync(type, obj);
        if (!ok) { console.error(`[stripe-webhook] ${type} sync failed — 500 so Stripe retries`); return new Response('sync failed', { status: 500 }); }
        console.log(`[stripe-webhook] ${type} → entitlement synced (sub ${obj.id || '?'}, status ${obj.status || '?'})`);
        return new Response('ok', { status: 200 });
      }

      // unhandled event types are acknowledged, never errored
      console.log(`[stripe-webhook] ignoring event type ${type}`);
      return new Response('ok', { status: 200 });
    } catch (e) {
      console.error(`[stripe-webhook] unexpected error on ${type}: ${String(e)} — 500 so Stripe retries`);
      return new Response('error', { status: 500 });
    }
  };

  const res = await dispatch();
  if (res.status === 200) await markEventDone(eventId, type);
  else await markEventFailed(eventId);   // release the claim so the retry re-processes
  return res;
});