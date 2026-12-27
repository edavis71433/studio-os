// ── Deposits at booking, into the business's own Stripe (builder list item 312, part two) ──
// A client's site couldn't take money when someone booked. Now one service can ask for a
// deposit, paid when the customer books, straight into the business's OWN Stripe account:
//
//   connect   the owner presses Connect in Bookings. Stripe makes the business an account of
//             its own (Stripe's full dashboard: the business pays Stripe's fees and Stripe pays
//             it out; refunds and disputes are between the business and Stripe) and shows its
//             own pages for the business's details. The platform never holds the money and
//             takes no fee. presence_stripe_accounts keeps which account is the business's.
//   book      a booking for a service with a deposit is HELD, not booked: its time is taken
//             (the no-double-book index counts held times) and the customer gets Stripe's
//             payment page, open HOLD_MINUTES. Nothing is sent to anyone until it's paid.
//   paid      the booking becomes what the owner's rule says (confirmed, or waiting for their
//             yes) and the usual confirmation and owner alert go out, with the deposit in them.
//             Three roads lead here, each reading Stripe fresh, never trusting a message:
//             Stripe's message (stripe-webhook → POST /commerce/connect-event), the customer's
//             own page when Stripe sends them back (GET /book/manage), and the sweep below.
//   let go    unpaid when the page closes: the time goes back. A time is only ever let go once
//             Stripe says its page can't be paid any more (expired, or closed by us first), so
//             a payment can't land on a time someone else then books.
//   cancel    the business cancelling gives the deposit back in full; the customer cancelling
//             gets it back only under the service's own rule (lib/booking.ts depositRefundable),
//             which they saw before booking and see again before they press; a no-show keeps it.
//
// Until Eric switches Stripe Connect on (section 1b of the builder list), connectReady() is
// false: nothing here calls Stripe, a service's deposit shows as not available with the reason,
// and every booking goes through as before, without one.
import { svc } from '../lib/db.ts';
import { tableMissing } from '../lib/table_missing.ts';
import { appBase } from '../../_shared/app_url.ts';
import { raiseNotice } from '../lib/notice.ts';
import { manageToken } from '../lib/booking_links.ts';
import { priceText, HOLD_MINUTES } from '../lib/booking_words.ts';
import {
  stripeConfigured, connectedIdOk, createConnectedAccount, createOnboardingLink, retrieveConnectedAccount,
  createDepositSession, retrieveDepositSession, expireDepositSession, refundDeposit as stripeRefund, retrieveConnectedCharge, StripeError,
} from './stripe.ts';

const rows = (r: unknown) => (Array.isArray((r as { json?: unknown } | null)?.json) ? (r as { json: any[] }).json : []);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SESSION_RE = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
const PI_RE = /^pi_[A-Za-z0-9]{10,100}$/;
/** After the payment page closes, a minute or two for Stripe's message to land first. */
export const HOLD_GRACE_S = 120;
/** A held time Stripe couldn't be asked about for this long is let go anyway: its page closed
 *  long before, so nobody can pay it, and the owner is told to look in their Stripe. */
export const HOLD_GIVE_UP_MS = 6 * 3600_000;

/** Stripe Connect is on for the platform: the key is set, and Eric has added the Connect
 *  webhook's secret, the last of his steps (docs/presence/STRIPE-KEY.md, section 1b). */
export function connectReady(): boolean {
  return stripeConfigured() && !!String(Deno.env.get('STRIPE_CONNECT_WEBHOOK_SECRET') || '').trim();
}

// ═══ the business's own account ═══
export interface StripeAccountRow {
  site_id: string; account_id: string; livemode: boolean | null;
  charges_enabled: boolean; details_submitted: boolean; payouts_enabled: boolean;
  business_name: string; disabled_reason: string;
  started_by: string | null; started_at: string; checked_at: string | null; disconnected_at: string | null;
}
/** The site's account row; null for none; 'missing' before the database step (0383); 'failed' when
 *  the read didn't work. Sales item 344 (L02 #14b): any failed read was 'missing', so a passing
 *  database blip told the owner "Deposits need a one-time database update", and a booking made
 *  during it went through with no deposit. */
export async function accountRow(siteId: string): Promise<StripeAccountRow | null | 'missing' | 'failed'> {
  if (!UUID.test(siteId)) return null;
  const r = await svc(`presence_stripe_accounts?site_id=eq.${siteId}&select=*&limit=1`).catch(() => null);
  if (!r) return 'failed';
  if (!(r as { ok?: boolean }).ok) return tableMissing(r as any) ? 'missing' : 'failed';
  return (rows(r)[0] as StripeAccountRow) || null;
}

export type DepositsWhy = 'connect_off' | 'needs_update' | 'not_connected' | 'unfinished' | 'disconnected' | 'read_failed';
export type DepositsState = { on: true; account: StripeAccountRow } | { on: false; why: DepositsWhy; account: StripeAccountRow | null };
/** Why a deposit can't be asked for yet, in the owner's words. */
export const DEPOSITS_SAY: Record<DepositsWhy, string> = {
  connect_off: 'Deposits aren’t available yet: Stripe Connect, which lets your business take payments into its own Stripe account, isn’t switched on for Studio OS yet. Bookings come in without a deposit until it is.',
  needs_update: 'Deposits need a one-time database update before they can be switched on.',
  not_connected: 'To take a deposit, connect your business’s own Stripe account first. The money goes straight to it.',
  unfinished: 'Stripe still needs a few details from you before it can take payments. Until then, bookings come in without a deposit.',
  disconnected: 'Your Stripe account is disconnected, so bookings come in without a deposit. Connect it again to take deposits.',
  read_failed: 'We couldn’t check your Stripe account just now. Nothing was changed. Reload the page in a minute.',
};
const ready = (a: StripeAccountRow | null): a is StripeAccountRow => !!a && !a.disconnected_at && a.charges_enabled === true && connectedIdOk(a.account_id);
/** Can this business ask for a deposit right now, and if not, why not. */
export async function depositsState(siteId: string): Promise<DepositsState> {
  if (!connectReady()) return { on: false, why: 'connect_off', account: null };
  const a = await accountRow(siteId);
  if (a === 'missing') return { on: false, why: 'needs_update', account: null };
  if (a === 'failed') return { on: false, why: 'read_failed', account: null };
  if (!a) return { on: false, why: 'not_connected', account: null };
  if (a.disconnected_at) return { on: false, why: 'disconnected', account: a };
  return ready(a) ? { on: true, account: a } : { on: false, why: 'unfinished', account: a };
}
/** What the owner's Bookings view shows about their Stripe. Never the account's id. */
export function accountView(st: DepositsState): Record<string, unknown> {
  const a = st.account;
  return {
    on: st.on, why: st.on ? null : st.why, say: st.on ? '' : DEPOSITS_SAY[st.why],
    connect_ready: connectReady(),
    account: a ? { business_name: a.business_name || '', charges_enabled: !!a.charges_enabled, details_submitted: !!a.details_submitted, payouts_enabled: !!a.payouts_enabled, disconnected: !!a.disconnected_at, test: a.livemode === false, checked_at: a.checked_at } : null,
  };
}

/** What Stripe says about an account, as the row keeps it. Pure. */
export function accountFacts(a: any): Partial<StripeAccountRow> {
  const name = String(a?.settings?.dashboard?.display_name || a?.business_profile?.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return {
    charges_enabled: a?.charges_enabled === true, details_submitted: a?.details_submitted === true, payouts_enabled: a?.payouts_enabled === true,
    business_name: name, disabled_reason: String(a?.requirements?.disabled_reason || '').slice(0, 80),
    livemode: typeof a?.livemode === 'boolean' ? a.livemode : null,
  };
}

export type StartConnect = { ok: true; url: string } | { ok: false; status: number; error: string; message: string };
const stripeSaysNo = (e: unknown): StartConnect => {
  const code = e instanceof StripeError ? e.code : 'unreachable';
  const status = e instanceof StripeError ? e.status : 0;
  console.warn(`[deposits] Stripe refused a Connect step: ${status} ${code}`);
  return { ok: false, status: 502, error: `stripe_${code}`.slice(0, 60), message: status === 403
    ? 'Stripe refused this step: the studio’s Stripe key isn’t allowed to connect accounts yet. Davis Digital Studio needs to finish switching Stripe Connect on.'
    : 'Stripe didn’t answer just now, so nothing was changed. Please try again in a minute.' };
};
/** The owner presses Connect (or Finish with Stripe): the business's account, made once and
 *  kept, and a fresh address for Stripe's own pages. `back` is where Stripe sends them after.
 *  Sales item 344 (L02 #14a): Connect again after Disconnect brings the kept account back; it made a
 *  second account, and the business filled in Stripe's identity and bank pages all over again. Only
 *  an account Stripe no longer lets the platform reach (the business took the access away in their
 *  own Stripe) is replaced by a new one. */
export async function startConnect(siteId: string, by: string, back: { returnUrl: string; refreshUrl: string }): Promise<StartConnect> {
  if (!connectReady()) return { ok: false, status: 409, error: 'connect_off', message: DEPOSITS_SAY.connect_off };
  const row = await accountRow(siteId);
  if (row === 'missing') return { ok: false, status: 503, error: 'unavailable', message: DEPOSITS_SAY.needs_update };
  if (row === 'failed') return { ok: false, status: 502, error: 'read_failed', message: 'We couldn’t check your Stripe account just now, so nothing was changed. Please try again in a minute.' };
  if (row && row.disconnected_at && connectedIdOk(row.account_id)) {
    let url = '';
    try { url = (await createOnboardingLink(row.account_id, back.returnUrl, back.refreshUrl)).url; }
    catch (e) { if (!(e instanceof StripeError) || e.status < 400 || e.status > 403) return stripeSaysNo(e); }   // 400 to 403: not ours to reach any more
    if (url) {
      const now = new Date().toISOString();
      const up = await svc(`presence_stripe_accounts?site_id=eq.${siteId}&account_id=eq.${row.account_id}`, { method: 'PATCH', body: JSON.stringify({ disconnected_at: null, started_by: by.slice(0, 200), updated_at: now }) }).catch(() => null);
      if (!up || !(up as { ok?: boolean }).ok) return { ok: false, status: 502, error: 'write_failed', message: 'That didn’t save. Please try again.' };
      return { ok: true, url };
    }
  }
  let account = row && !row.disconnected_at ? row.account_id : '';
  if (!account) {
    // one account per press, however many times it's pressed in a day: Stripe hands the same one back for the same key
    const idem = `connect-account-${siteId}-${row?.disconnected_at ? Date.parse(row.disconnected_at) : 'first'}`;
    try { account = (await createConnectedAccount(siteId, idem)).id; } catch (e) { return stripeSaysNo(e); }
    const now = new Date().toISOString();
    const up = await svc('presence_stripe_accounts?on_conflict=site_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ site_id: siteId, account_id: account, charges_enabled: false, details_submitted: false, payouts_enabled: false, business_name: '', disabled_reason: '', started_by: by.slice(0, 200), started_at: now, checked_at: null, disconnected_at: null, updated_at: now }),
    }).catch(() => null);
    if (!up || !(up as { ok?: boolean }).ok) return { ok: false, status: 502, error: 'write_failed', message: 'That didn’t save. Please try again.' };
  }
  try { return { ok: true, url: (await createOnboardingLink(account, back.returnUrl, back.refreshUrl)).url }; } catch (e) { return stripeSaysNo(e); }
}

/** Read an account from Stripe and keep what it says (after the owner comes back from Stripe's
 *  pages, and on Stripe's account.updated message). `gone`: the business took the platform's
 *  access away in their own Stripe (account.application.deauthorized). True when kept. */
export async function syncAccount(accountId: string, opts: { gone?: boolean } = {}): Promise<boolean> {
  if (!connectedIdOk(accountId)) return true;   // not an account: nothing to do
  const now = new Date().toISOString();
  if (opts.gone) {
    const r = await svc(`presence_stripe_accounts?account_id=eq.${accountId}&disconnected_at=is.null`, { method: 'PATCH', body: JSON.stringify({ disconnected_at: now, charges_enabled: false, updated_at: now }) }).catch(() => null);
    return !!r && (r as { ok?: boolean }).ok === true;
  }
  let a: any;
  try { a = await retrieveConnectedAccount(accountId); } catch { return false; }
  const r = await svc(`presence_stripe_accounts?account_id=eq.${accountId}&disconnected_at=is.null`, { method: 'PATCH', body: JSON.stringify({ ...accountFacts(a), checked_at: now, updated_at: now }) }).catch(() => null);
  return !!r && (r as { ok?: boolean }).ok === true;
}

/** The owner stops taking deposits with this account. Their Stripe account stays theirs, as it
 *  is: nothing in Stripe is touched, deposits already paid stay paid, and a time being held
 *  keeps its own payment page until it closes. */
export async function disconnect(siteId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const r = await svc(`presence_stripe_accounts?site_id=eq.${siteId}&disconnected_at=is.null`, { method: 'PATCH', body: JSON.stringify({ disconnected_at: now, updated_at: now }) }).catch(() => null);
  return !!r && (r as { ok?: boolean }).ok === true;
}

// ═══ a booking's deposit ═══
/** The deposit a booking for this service asks for now, with the account it goes to; null when
 *  the service has none or the business can't take one (the booking then goes through without). */
export async function depositFor(siteId: string, type: { deposit_cents?: number; deposit_refund_hours?: number | null }): Promise<{ cents: number; refund_hours: number | null; account: string } | null> {
  if (!type.deposit_cents) return null;
  const st = await depositsState(siteId);
  // sales item 344 (L02 #14b): a failed read never books the time without its deposit; the caller refuses
  if (!st.on && st.why === 'read_failed') throw new Error('deposit_unreadable');
  return st.on ? { cents: type.deposit_cents, refund_hours: type.deposit_refund_hours ?? null, account: st.account.account_id } : null;
}

/** Stripe's payment page for a held booking. On success the booking keeps the page's id and
 *  address (a second try by the same person gets the same page) and when its hold ends. */
export async function openDepositPage(appt: any, p: { service: string; when: string; email: string }): Promise<{ ok: true; url: string; holdUntil: string; payBy: number } | { ok: false }> {
  // sales item 344 (L03 #12): a booking that already has its page open gets that page, never a second ask
  const keptUntil = Date.parse(String(appt.hold_until || '')) || 0;
  if (SESSION_RE.test(String(appt.deposit_session || '')) && /^https:\/\//.test(String(appt.deposit_url || '')) && keptUntil - HOLD_GRACE_S * 1000 > Date.now()) {
    return { ok: true, url: String(appt.deposit_url), holdUntil: String(appt.hold_until), payBy: keptUntil - HOLD_GRACE_S * 1000 };
  }
  const token = await manageToken(String(appt.id));
  if (!token) { console.warn('[deposits] no booking link key: no page to come back to, so no deposit page'); return { ok: false }; }
  const back = `${appBase()}/booking.html?t=${encodeURIComponent(token)}`;
  // a minute over Stripe's shortest, for the trip there, on a whole minute: a second try in the same minute is
  // the same ask under the same key (commerce/stripe.ts puts the minute in it), and one a minute later a new key
  // (sales item 344, L03 #12: the time in seconds changed, so Stripe refused the second try for a day)
  const expiresAt = Math.floor(Date.now() / 60_000) * 60 + (HOLD_MINUTES + 2) * 60;   // PR 704 review N1: two minutes over, so the whole-minute floor never comes under Stripe's 30
  try {
    const s = await createDepositSession({
      account: String(appt.deposit_account), appointmentId: String(appt.id), siteId: String(appt.site_id),
      amountCents: Number(appt.deposit_cents), name: `Deposit for ${p.service}`.slice(0, 120), description: p.when, email: p.email,
      successUrl: `${back}&paid=1`, cancelUrl: `${back}&left=1`, expiresAt,
    });
    const holdUntil = new Date((s.expires_at + HOLD_GRACE_S) * 1000).toISOString();
    const up = await svc(`presence_appointments?id=eq.${appt.id}&status=eq.held`, { method: 'PATCH', body: JSON.stringify({ deposit_session: s.id, deposit_url: s.url, hold_until: holdUntil, updated_at: new Date().toISOString() }) }).catch(() => null);
    if (!up || !(up as { ok?: boolean }).ok) { await expireDepositSession(String(appt.deposit_account), s.id).catch(() => {}); return { ok: false }; }
    return { ok: true, url: s.url, holdUntil, payBy: s.expires_at * 1000 };
  } catch (e) {
    console.warn(`[deposits] Stripe didn't open a deposit page for booking ${appt.id}: ${e instanceof StripeError ? `${e.status} ${e.code}` : 'unreachable'}`);
    return { ok: false };
  }
}

const sessionPi = (s: any) => String((typeof s?.payment_intent === 'string' ? s.payment_intent : s?.payment_intent?.id) || '');
export type Settled = 'paid' | 'open' | 'released' | 'error' | 'none';

/** Where a held booking's deposit stands at Stripe, acted on: paid → the booking is made; the
 *  page closed unpaid → the time goes back. Safe to run any number of times, from anywhere. */
export async function settleDeposit(appt: any): Promise<Settled> {
  if (!SESSION_RE.test(String(appt?.deposit_session || '')) || !connectedIdOk(appt?.deposit_account)) return 'none';
  let s: any;
  try { s = await retrieveDepositSession(String(appt.deposit_account), String(appt.deposit_session)); } catch { return 'error'; }
  return applySession(appt, s);
}

async function applySession(appt: any, s: any): Promise<Settled> {
  if (String(s?.metadata?.appointment_id || '') !== String(appt.id)) {
    console.error(`[deposits] a payment page that isn't booking ${appt.id}'s was read for it; nothing changed`);
    return 'error';
  }
  if (s.status === 'complete' && s.payment_status === 'paid') return (await markPaid(appt, s)) ? 'paid' : 'error';
  if (s.status === 'expired') return (await letGoNow(appt)) ? 'released' : 'error';
  return 'open';
}

/** A paid deposit: a held booking becomes a booking, once, and the confirmation and the owner's
 *  alert go out. Money that lands on a booking already let go (it can't, by the rule above, but
 *  if it ever did) goes back to the customer at once, and the owner is told. */
async function markPaid(appt: any, s: any): Promise<boolean> {
  const pi = sessionPi(s);
  if (appt.deposit_state === 'paid' || appt.deposit_state === 'refunded' || appt.deposit_state === 'kept') return true;   // already settled
  if (appt.status !== 'held') {
    console.error(`[deposits] a deposit was paid for booking ${appt.id}, which is ${appt.status}: refunding it`);
    const back = PI_RE.test(pi) ? await stripeRefund(String(appt.deposit_account), pi, `deposit-refund-${appt.id}`).then(() => true, () => false) : false;
    const now = new Date().toISOString();
    await svc(`presence_appointments?id=eq.${appt.id}`, { method: 'PATCH', body: JSON.stringify({ deposit_state: back ? 'refunded' : 'refund_failed', deposit_payment: pi, deposit_paid_at: now, ...(back ? { deposit_refunded_at: now } : {}), updated_at: now }) }).catch(() => {});
    const clientId = await clientOf(appt);
    if (clientId) await raiseNotice({ siteId: String(appt.site_id), clientId, kind: 'new_booking', period: `depositlate:${appt.id}`,
      headline: `A deposit came in after its time was let go: ${appt.type_name}`.slice(0, 140),
      body: back ? `${appt.customer_name || 'A customer'} paid ${priceText(appt.deposit_cents)} after the time was given back, so it was refunded to them in full.`
        : `${appt.customer_name || 'A customer'} paid ${priceText(appt.deposit_cents)} after the time was given back, and the refund didn't go through. Refund it in your Stripe.` }).catch(() => {});
    return true;
  }
  const settings = rows(await svc(`presence_booking_settings?site_id=eq.${appt.site_id}&select=auto_confirm&limit=1`).catch(() => null))[0];
  const status = settings?.auto_confirm ? 'confirmed' : 'pending';
  const now = new Date().toISOString();
  const up = await svc(`presence_appointments?id=eq.${appt.id}&status=eq.held&select=*`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status, deposit_state: 'paid', deposit_payment: pi, deposit_paid_at: now, hold_until: null, updated_at: now }),
  }).catch(() => null);
  if (!up || !(up as { ok?: boolean }).ok) return false;
  const row = rows(up)[0];
  if (row) await tellPaid(row);
  return true;
}

/** Sales item 344 (L02 #19g): the booking's confirmation and the owner's alert after a paid deposit,
 *  told once. A confirmation that threw was logged and never tried again, so the booking stood with
 *  no email. Now the told mark (deposit_told_at, 0600) is claimed first and comes off again when the
 *  telling throws, and the sweep below tries once more. True when told (or told before). */
export async function tellPaid(row: any): Promise<boolean> {
  const now = new Date().toISOString();
  const claim = await svc(`presence_appointments?id=eq.${row.id}&deposit_state=eq.paid&deposit_told_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deposit_told_at: now }) }).catch(() => null);
  const before0600 = !!claim && !(claim as { ok?: boolean }).ok && /deposit_told_at/.test(JSON.stringify((claim as { json?: unknown }).json ?? (claim as { text?: string }).text ?? ''));
  if (!before0600) {
    if (!claim || !(claim as { ok?: boolean }).ok) return false;   // a blip: the sweep tries again
    if (!rows(claim)[0]) return true;   // told already
  }
  try {
    const { afterDepositPaid } = await import('../routes/booking.ts');   // the booking's emails and alert (a lazy import: that file imports this one)
    await afterDepositPaid(row);
    return true;
  } catch (e) {
    console.warn(`[deposits] the confirmation for ${row.id} didn't go, so it is tried again: ${String(e)}`);
    if (!before0600) await svc(`presence_appointments?id=eq.${row.id}&deposit_told_at=eq.${encodeURIComponent(now)}`, { method: 'PATCH', body: JSON.stringify({ deposit_told_at: null }) }).catch(() => {});
    return false;
  }
}

/** Let a held time go now, once Stripe has said its page can't be paid. */
async function letGoNow(appt: any): Promise<boolean> {
  if (appt.status !== 'held') return true;
  const now = new Date().toISOString();
  const r = await svc(`presence_appointments?id=eq.${appt.id}&status=eq.held`, { method: 'PATCH', body: JSON.stringify({ status: 'canceled', deposit_state: 'released', canceled_at: now, hold_until: null, updated_at: now }) }).catch(() => null);
  return !!r && (r as { ok?: boolean }).ok === true;
}

/** Let a held booking go before its page closes (the customer chose not to pay, or the owner
 *  canceled it): the page is closed first, so it can't be paid after. If Stripe says it was
 *  paid meanwhile, the booking is made instead ('paid'). `force` lets it go even when Stripe
 *  can't be asked (only for a page that closed hours ago). */
export async function letGo(appt: any, force = false): Promise<Settled> {
  if (appt.status !== 'held') return 'none';
  if (SESSION_RE.test(String(appt.deposit_session || '')) && connectedIdOk(appt.deposit_account)) {
    await expireDepositSession(String(appt.deposit_account), String(appt.deposit_session)).catch(() => {});   // refused when it's paid or closed already: read it next
    let s: any = null;
    try { s = await retrieveDepositSession(String(appt.deposit_account), String(appt.deposit_session)); } catch { /* Stripe unreachable */ }
    if (s) {
      const r = await applySession(appt, s);
      if (r !== 'open') return r;
      if (!force) return 'open';   // still open somehow: keep holding it
    } else if (!force) return 'error';
  }
  return (await letGoNow(appt)) ? 'released' : 'error';
}

export type DepositOnCancel = 'refunded' | 'kept' | 'refund_failed' | 'none';
/** What happens to a paid deposit when its booking is canceled: the business cancelling gives
 *  it all back; the customer gets it back only under the service's rule (`refundable`, decided
 *  by the caller from the rule they booked with). A refund Stripe refuses is kept as
 *  refund_failed, and the owner is told to make it in their own Stripe. */
export async function depositOnCancel(appt: any, refundable: boolean): Promise<DepositOnCancel> {
  if (appt.deposit_state !== 'paid') return 'none';
  const now = new Date().toISOString();
  const set = (body: Record<string, unknown>) => svc(`presence_appointments?id=eq.${appt.id}&deposit_state=eq.paid`, { method: 'PATCH', body: JSON.stringify({ ...body, updated_at: now }) }).catch(() => null);
  if (!refundable) { await set({ deposit_state: 'kept' }); return 'kept'; }
  try {
    if (!PI_RE.test(String(appt.deposit_payment || '')) || !connectedIdOk(appt.deposit_account)) throw new Error('no_payment');
    await stripeRefund(String(appt.deposit_account), String(appt.deposit_payment), `deposit-refund-${appt.id}`);
    await set({ deposit_state: 'refunded', deposit_refunded_at: now });
    return 'refunded';
  } catch (e) {
    console.warn(`[deposits] refund for booking ${appt.id} didn't go through: ${e instanceof StripeError ? `${e.status} ${e.code}` : String(e)}`);
    await set({ deposit_state: 'refund_failed' });
    const clientId = await clientOf(appt);
    if (clientId) await raiseNotice({ siteId: String(appt.site_id), clientId, kind: 'new_booking', period: `depositfail:${appt.id}`,
      headline: `Refund the deposit by hand: ${appt.type_name}`.slice(0, 140),
      body: `${appt.customer_name || 'A customer'}’s booking was canceled and their ${priceText(appt.deposit_cents)} deposit should go back to them, but Stripe didn’t take the refund. Refund it in your Stripe dashboard.` }).catch(() => {});
    return 'refund_failed';
  }
}

/** Builder item 893: what "They came" or "No-show" writes about the deposit, with the mark itself: a no-show's
 *  paid deposit is kept, and one marked by mistake is paid again. Only the word changes: the money went into the
 *  business's own Stripe when it was paid, and one given back stays given back. Its confirmation counts as told
 *  from then on, so the sweep below never confirms a booking that has been. Pure. */
export function depositOnMark(appt: any, status: 'completed' | 'no_show', now = new Date().toISOString()): Record<string, string> {
  const state = String(appt?.deposit_state || '');
  if (state !== 'paid' && state !== 'kept') return {};
  const next = status === 'no_show' ? 'kept' : 'paid';
  return { ...(next !== state ? { deposit_state: next } : {}), ...(appt.deposit_told_at === null ? { deposit_told_at: now } : {}) };
}

/** A refund the business made in its own Stripe (charge.refunded): the booking says so. Reads
 *  the payment fresh; only a full refund of a deposit changes anything. True when handled. */
export async function noteOwnRefund(account: string, chargeId: string): Promise<boolean> {
  if (!connectedIdOk(account) || !/^(ch|py)_[A-Za-z0-9]{10,100}$/.test(chargeId)) return true;
  let c: any;
  try { c = await retrieveConnectedCharge(account, chargeId); } catch { return false; }
  const pi = String((typeof c?.payment_intent === 'string' ? c.payment_intent : c?.payment_intent?.id) || '');
  if (c?.metadata?.kind !== 'booking_deposit' || !PI_RE.test(pi)) return true;
  if (!(Number(c.amount_refunded) >= Number(c.amount) && Number(c.amount) > 0)) return true;
  const now = new Date().toISOString();
  const r = await svc(`presence_appointments?deposit_account=eq.${account}&deposit_payment=eq.${pi}&deposit_state=in.(paid,kept,refund_failed)`, { method: 'PATCH', body: JSON.stringify({ deposit_state: 'refunded', deposit_refunded_at: now, updated_at: now }) }).catch(() => null);
  return !!r && (r as { ok?: boolean }).ok === true;
}

/** Stripe's message about a deposit's page: the booking it's for, settled from Stripe's own
 *  word. True when handled (or not ours); false sends Stripe back to try again. */
export async function noteSession(account: string, sessionId: string): Promise<boolean> {
  if (!connectedIdOk(account) || !SESSION_RE.test(sessionId)) return true;
  const appt = rows(await svc(`presence_appointments?deposit_session=eq.${sessionId}&deposit_account=eq.${account}&select=*&limit=1`).catch(() => null))[0];
  if (!appt) return true;
  return (await settleDeposit(appt)) !== 'error';
}

/** The owner's account the site belongs to, for a bell notice; '' when it can't be read. */
async function clientOf(appt: any): Promise<string> {
  const site = rows(await svc(`presence_sites?id=eq.${appt.site_id}&select=client_id&limit=1`).catch(() => null))[0];
  return String(site?.client_id || '');
}

// ═══ the sweep: held times whose payment page has closed ═══
/** Each tick: every held booking past its hold is settled from Stripe's word (paid after all, or
 *  let go). One that Stripe hasn't answered about for six hours is let go anyway, and the owner
 *  is told to look in their Stripe for a payment from that customer. */
export async function runDepositHolds(limit = 20, nowMs = Date.now()): Promise<{ checked: number; paid: number; released: number; waiting: number; errors: number; told: number }> {
  const out = { checked: 0, paid: 0, released: 0, waiting: 0, errors: 0, told: 0 };
  // sales item 344 (L02 #19g): a paid deposit whose confirmation didn't go, from the last two days, is told now
  const untold = await svc(`presence_appointments?deposit_state=eq.paid&deposit_told_at=is.null&deposit_paid_at=lt.${encodeURIComponent(new Date(nowMs - 120_000).toISOString())}&deposit_paid_at=gt.${encodeURIComponent(new Date(nowMs - 2 * 86400_000).toISOString())}&select=*&order=deposit_paid_at.asc&limit=20`).catch(() => null);
  if (untold && (untold as { ok?: boolean }).ok) for (const appt of rows(untold)) if (await tellPaid(appt)) out.told++;
  const r = await svc(`presence_appointments?status=eq.held&hold_until=lt.${encodeURIComponent(new Date(nowMs).toISOString())}&select=*&order=hold_until.asc&limit=${Math.max(1, Math.min(100, limit))}`).catch(() => null);
  if (!r || !(r as { ok?: boolean }).ok) return out;   // before 0383: nothing is ever held
  for (const appt of rows(r)) {
    out.checked++;
    const stale = nowMs - (Date.parse(String(appt.hold_until || '')) || nowMs) > HOLD_GIVE_UP_MS;
    let res = await settleDeposit(appt);
    if (res === 'open' || res === 'none') res = await letGo(appt, stale || res === 'none');
    if (res === 'error' && stale) {
      res = await letGo(appt, true);
      const clientId = res === 'released' ? await clientOf(appt) : '';
      if (clientId) await raiseNotice({ siteId: String(appt.site_id), clientId, kind: 'new_booking', period: `depositunknown:${appt.id}`,
        headline: `Check one deposit in your Stripe: ${appt.type_name}`.slice(0, 140),
        body: `Stripe didn’t answer about ${appt.customer_name || 'a customer'}’s ${priceText(appt.deposit_cents)} deposit for hours, so the time they held was given back. If their payment is in your Stripe, refund it or book them in by hand.` }).catch(() => {});
    }
    if (res === 'paid') out.paid++; else if (res === 'released') out.released++; else if (res === 'open') out.waiting++; else out.errors++;
  }
  return out;
}
