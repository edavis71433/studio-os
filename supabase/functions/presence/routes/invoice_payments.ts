// ── Record a payment that came in outside Stripe (sales item 77, Nov 2026 review) ──
// Small businesses pay by check, cash, bank transfer and Zelle. Until now an
// invoice paid that way stayed Overdue, kept sending "still unpaid" reminders and
// stayed in Who owes you: nothing could mark it paid but Stripe. Here the studio
// records the payment — amount, the day, how, a note — on the invoice.
//
//   all of it    the invoice is paid that day, that way: its reminders stop, its card
//                link is switched off (so it can't be paid twice), it counts in Paid and
//                the money reports, and a paid deposit does what a card deposit does
//                (ticks the checklist; wins a signed deal).
//   part of it   the payment gets a paid row of its own (payment_for = the invoice), and
//                the invoice drops by the same amount, so everything that totals invoice
//                rows stays right without knowing about part payments. The old card link
//                was for the old amount: it is switched off, and a fresh one is made for
//                what's left there and then (sales item 116), so the reminders and the
//                client's Pay button keep working. It used to wait for the next Send.
//   by mistake   Undo puts it back: the invoice is open again (a part payment's amount
//                goes back on it) with a fresh card link for what is owed now. An undone
//                deposit also unticks "Deposit paid" and puts the deal back where it was
//                (sales item 118). The deal's history keeps both lines. When the rest of
//                the invoice was voided since, a part payment comes out and the invoice
//                stays void (sales item 372); when the rest was paid, it stays.
// Optionally the client gets a receipt by email, the PDF attached.
// A save whose answer gets lost (sales item 580) is looked up by its own moment before anybody is told anything, and every
// opened box sends a number of its own (`press`) and the amount it showed (`due_cents`): a second press of the same box meets
// the first one's payment and finishes what it began. It never takes the payment twice, and the receipt goes once.
// Studio-gated and site-scoped like every authed /sales/* route; record is an
// 'edit' write and undo a 'delete' one (lib/site_roles.ts).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { sendEmail } from '../commerce/account.ts';
import { loadEmailBrand, EMAIL_BRAND_DEFAULT } from '../lib/email_brand.ts';
import { clearNotice, clearNoticePrefix } from '../lib/notice.ts';
import { deactivatePaymentLink } from '../commerce/stripe.ts';
import { mintPayLink, sameLink } from '../lib/pay_link.ts';
import { invoiceWentOut } from '../lib/money_state.ts';
import { validatePayment, paidAtOf } from '../lib/invoice_billing.ts';
import { callerToday } from '../lib/sales_lifecycle.ts';
import { invoiceNo, dayLabel, payMethodWords } from '../lib/documents.ts';
import { documentPdf, pdfFileName } from '../lib/doc_pdf.ts';
import { docContextFor } from '../lib/doc_context.ts';
import { dealEvent, docRow, firstNameOf, docLinkFor, actorOf } from './sales.ts';
import { askTwice, tellOnce } from '../lib/their_answer.ts';
import { idFrom } from '../lib/one_time_id.ts';
import { isUniqueViolation } from '../lib/contact_email.ts';
import { missingInsertColumns } from '../lib/inbound_email.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();
const usd = (c: unknown) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const escH = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
const INV_COLS = 'id,site_id,deal_id,customer_client_id,customer_site_id,title,description,amount_cents,currency,purpose,status,stripe_url,stripe_payment_link_id,due_date,paid_at,processing_since,created_at,updated_at,number,paid_method,paid_note,payment_for,link_gen,first_sent_at,paid_private_note,refunded_cents';   // refunded_cents (APPLY-0233): sales item 225
const unavailable = (cors: Record<string, string>) => json({ error: 'unavailable', message: 'Recording a payment needs a quick database update first. Nothing changed.' }, 503, cors);

async function loadInvoice(siteId: string, id: string): Promise<{ ok: boolean; row: any | null }> {
  const r = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${INV_COLS}&limit=1`);
  return { ok: r.ok, row: r.ok ? (rows(r)[0] || null) : null };
}
/** The reminder notices of one invoice go, as a void and a card payment take them. */
async function clearReminders(site: SiteRow, id: string): Promise<void> {
  if (!site.client_id) return;
  await clearNotice(site.client_id, 'deal_followup', `invremind:${id}`).catch(() => {});
  await clearNoticePrefix(site.client_id, 'deal_followup', `invremind:${id}:`).catch(() => {});
}
/** The next pay link's number: whoever clears the stored link adds one (see lib/pay_link.ts). */
const nextGen = (row: any) => (Math.max(0, Math.trunc(Number(row?.link_gen) || 0))) + 1;
/** The stored link comes off when the amount changes or the invoice opens again. Sales item 376: only on one that went
 *  out. One nobody has sent has no link to clear, and stays "Not sent yet" until Send makes its first. */
const linkCleared = (row: any) => (invoiceWentOut(row) ? { stripe_url: null, stripe_payment_link_id: null, link_gen: nextGen(row) } : {});
const msOf = (t: unknown): number => Date.parse(String(t ?? '')) || 0;
type Reply = Awaited<ReturnType<typeof svc>>;
/** Sales item 580: a save nobody may have heard. `look` finds its row by the moment it wrote. `row`: it is saved. `refused`: the
 *  database said no. `stopped`: its own guard did (the row isn't as it was read). None of them: nobody can say. The save is only
 *  ever one that can't land twice: it is guarded on what it changes, or carries its own number. */
async function saved(save: () => Promise<Reply>, look: string): Promise<{ row?: any; refused?: Reply; stopped?: boolean }> {
  for (let go = 0; go < 2; go++) {
    const r = await save().catch(() => null);
    if (r?.ok && rows(r)[0]) return { row: rows(r)[0] };
    if (r && !r.ok && r.status <= 500 && !isUniqueViolation(r)) return { refused: r };
    const now = await askTwice(look);
    if (now?.ok && rows(now)[0]) return { row: rows(now)[0] };
    if (now?.ok && (r?.ok || (r && isUniqueViolation(r)))) return { stopped: true };
  }
  return {};
}
const PRESS_AGAIN = 'We couldn’t tell whether that was saved. Press the button again: it never takes the same payment twice.';
const LOOK_FIRST = 'We couldn’t tell whether that was saved. Reload and look at the invoice before you record it again.';
/** The card link stops taking money: true done, false it may still be live, null there was none. */
async function linkOff(row: any): Promise<boolean | null> {
  return row?.stripe_payment_link_id ? await deactivatePaymentLink(String(row.stripe_payment_link_id)).catch(() => false) : null;
}

/** Sales item 372: what is paid toward an invoice still open, by its part payments, less anything given back. Null when
 *  it can't be read, so a void never goes by a guess. */
export async function partPaidOn(siteId: string, id: string): Promise<number | null> {
  const r = await svc(`presence_invoices?payment_for=eq.${id}&site_id=eq.${siteId}&status=eq.paid&deleted_at=is.null&select=amount_cents,refunded_cents&limit=1000`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return null;
  return rows(r).reduce((n, p) => n + Math.max(0, (Number(p.amount_cents) || 0) - (Number(p.refunded_cents) || 0)), 0);
}
/** What Void says first when part of the invoice is paid, and what happens to that money. Pure. */
export function voidSaysFirst(paidCents: number, leftCents: number): string {
  return `Part of this invoice is already paid: ${usd(paidCents)}. Voiding it only withdraws the ${usd(leftCents)} still owed. The ${usd(paidCents)} stays in your paid totals, and nothing is sent back. If it was recorded by mistake, undo it on its own line, before or after.`;
}
export const VOID_UNREAD = 'Couldn’t check whether part of it is paid, so nothing was voided. Try again.';
/** GET /sales/invoices/:id/void: what a void would meet, read before it is asked. Changes nothing. */
export async function handleInvoiceVoidLook(site: SiteRow, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const got = await loadInvoice(site.id, id);
  if (got.ok && !got.row) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  const paid = got.ok ? await partPaidOn(site.id, id) : null;
  if (paid === null) return json({ error: 'read_failed', message: VOID_UNREAD }, 502, cors);
  const left = Number(got.row.amount_cents) || 0;
  return json({ data: { part_paid_cents: paid, left_cents: left, message: paid > 0 && got.row.status === 'open' ? voidSaysFirst(paid, left) : null } }, 200, cors);
}

export async function handleInvoicePayment(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const got = await loadInvoice(site.id, id);
  if (!got.ok) return unavailable(cors);   // before APPLY-0167 and APPLY-0188 the columns aren't there
  const inv = got.row;
  // the caller's own day (the page sends ?today=), so this evening in Los Angeles is "today"
  const today = callerToday(new URL(req.url).searchParams.get('today'), nowIso());
  const press = UUID_RE.test(String(b?.press || '')) ? String(b.press) : null, shown = Number.isInteger(b?.due_cents) ? Number(b.due_cents) : null;
  const payId = press ? await idFrom(`payment:${id}:${press}`) : crypto.randomUUID();
  const unsure = () => json({ error: 'not_known', message: press ? PRESS_AGAIN : LOOK_FIRST }, 502, cors);
  // sales item 580: the invoice isn't what the box showed. It may be this box's own first press, whose answer never came
  if (press && inv && shown !== null && (inv.status !== 'open' || Number(inv.amount_cents) !== shown)) {
    const first = await firstPress(req, site, principal, inv, b, payId, shown, today, cors);
    if (first) return first;
    if (inv.status === 'open') return json({ error: 'conflict', message: `This invoice changed since you opened it: ${usd(inv.amount_cents)} is due on it now. Nothing was recorded. Reload, take another look, then record the payment.` }, 409, cors);
  }
  const v = validatePayment(b, inv, today);
  if (!v.ok) return json({ error: v.error, message: v.message }, v.error === 'not_found' ? 404 : v.error === 'validation' || v.error === 'more_than_due' ? 422 : 409, cors);
  const p = v.value;
  const paidAt = paidAtOf(p.paid_on);
  const who = principal.email || principal.userId || 'system';
  const stamp = nowIso();
  if (!p.part) {
    // all of it: the guard in the WHERE means a card payment landing this second wins, never both
    const up = await saved(() => svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.open&processing_since=is.null&amount_cents=eq.${Number(inv.amount_cents)}&deleted_at=is.null${sameLink(inv)}&select=${INV_COLS}`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'paid', paid_at: paidAt, paid_method: p.method, paid_note: p.note, paid_private_note: p.private_note, updated_at: stamp }) }),
      `presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.paid&updated_at=eq.${encodeURIComponent(stamp)}&select=${INV_COLS}&limit=1`);
    if (up.refused) return missingInsertColumns(up.refused.json, up.refused.text, ['paid_method', 'paid_note', 'paid_private_note']).length ? unavailable(cors) : json({ error: 'conflict', message: 'Couldn’t record it just now. Nothing changed. Try again.' }, 409, cors);
    if (up.stopped) {
      const now = (await loadInvoice(site.id, id)).row;
      return json({ error: now?.status === 'paid' ? 'already_paid' : 'conflict', message: now?.status === 'paid' ? 'This invoice was just paid. Nothing else changed.' : 'This invoice changed while you were recording. Reload and take another look.' }, 409, cors);
    }
    if (!up.row) return unsure();
    return await recorded(site, principal, b, { inv, updated: up.row, payment: null, part: false, at: stamp, left: 0 }, cors);
  }
  // part of it: the payment's own row first (the record), then the invoice drops by
  // the same amount — guarded on the amount it had, so two at once can't both land
  const line = {
    site_id: site.id, deal_id: inv.deal_id, customer_client_id: inv.customer_client_id || null, customer_site_id: inv.customer_site_id || null,
    title: `Part payment — ${String(inv.title || 'Invoice')}`.slice(0, 200),
    description: `Part payment toward ${inv.purpose === 'deposit' ? 'deposit request' : 'invoice'} ${invoiceNo(inv.number)}`.trim(),
    amount_cents: p.amount_cents, currency: inv.currency || 'usd', purpose: 'service', status: 'paid', paid_at: paidAt,
    paid_method: p.method, paid_note: p.note, paid_private_note: p.private_note, payment_for: id, created_by: who, created_at: stamp, updated_at: new Date(msOf(stamp) - 1).toISOString(),   // not off its invoice yet (cameOff)
  };
  const mine = `presence_invoices?id=eq.${payId}&site_id=eq.${site.id}&select=${INV_COLS}`;
  const ins = await saved(() => svc('presence_invoices', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id: payId, ...line }) }), `${mine}&deleted_at=is.null&created_at=eq.${encodeURIComponent(stamp)}&limit=1`);
  if (ins.refused) return missingInsertColumns(ins.refused.json, ins.refused.text, ['paid_method', 'paid_note', 'payment_for', 'paid_private_note']).length ? unavailable(cors) : json({ error: 'write_failed', message: 'That payment didn’t save. Nothing changed. Try again.' }, 502, cors);
  let payment = ins.row || null;
  if (!payment && ins.stopped) {
    // this box's own earlier press is there: one that stands is finished, one that was taken off again is written anew
    const first = await firstPress(req, site, principal, inv, b, payId, shown, today, cors);
    if (first) return first;
    const anew = await saved(() => svc(`${mine}&deleted_at=not.is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...line, deleted_at: null }) }), `${mine}&deleted_at=is.null&created_at=eq.${encodeURIComponent(stamp)}&limit=1`);
    if (anew.refused) return json({ error: 'write_failed', message: 'That payment didn’t save. Nothing changed. Try again.' }, 502, cors);
    payment = anew.row || null;
  }
  if (!payment) return unsure();
  return await comesOff(site, principal, b, inv, payment, stamp, unsure, cors);
}

/** The second half of a part payment: the invoice drops by it, at the payment's own moment (so a second press knows that it did). */
async function comesOff(site: SiteRow, principal: Principal, b: any, inv: any, payment: any, stamp: string, unsure: () => Response, cors: Record<string, string>): Promise<Response> {
  const one = `presence_invoices?id=eq.${inv.id}&site_id=eq.${site.id}`, left = Number(inv.amount_cents) - Number(payment.amount_cents);
  if (left < 1) return unsure();
  const up = await saved(() => svc(`${one}&status=eq.open&processing_since=is.null&amount_cents=eq.${Number(inv.amount_cents)}&deleted_at=is.null${sameLink(inv)}&select=${INV_COLS}`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ amount_cents: left, ...linkCleared(inv), updated_at: stamp }) }),
    `${one}&amount_cents=eq.${left}&updated_at=eq.${encodeURIComponent(stamp)}&select=${INV_COLS}&limit=1`);
  if (up.row) {
    await svc(`presence_invoices?id=eq.${payment.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ updated_at: stamp }) }).catch(() => {});   // it came off (cameOff)
    return await recorded(site, principal, b, { inv, updated: up.row, payment, part: true, at: stamp, left }, cors);
  }
  if (!up.refused && !up.stopped) return unsure();
  // the invoice moved (paid, voided, another payment): take the payment back off. Void, for it never was one: one that stood and
  // was undone stays "paid" in the trash, and only such a one is ever finished by a second Undo
  const back = await saved(() => svc(`presence_invoices?id=eq.${payment.id}&site_id=eq.${site.id}&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'void', deleted_at: nowIso() }) }),
    `presence_invoices?id=eq.${payment.id}&site_id=eq.${site.id}&status=eq.void&deleted_at=not.is.null&select=id&limit=1`);
  if (!back.row) return json({ error: 'not_known', message: `The ${usd(payment.amount_cents)} was written down, but it couldn’t come off the invoice, and taking it back out failed too. Reload, and look at the invoice and the payment before you record it again.` }, 502, cors);
  return json({ error: 'conflict', message: 'This invoice changed while you were recording. Nothing was saved. Reload and take another look.' }, 409, cors);
}

/** Sales item 580: did this part payment come off its invoice? Its own row says so: its two times are the same once it has (see
 *  comesOff). That save can fail, so its line in the deal's history says it too, under the payment's own number. The invoice's time
 *  alone can't: the next payment moves it on, and a late message from Stripe sets it back. One recorded before item 580 did, as
 *  always. Its number has no 8 where idFrom's have one, but nor has a new one from a page opened before the release, which sends no
 *  press: that one has our "not yet" on it, a second time one thousandth before the first. Undefined: nobody can say just now. */
async function cameOff(siteId: string, payment: any, inv: any): Promise<boolean | undefined> {
  const at = msOf(payment.created_at), own = msOf(payment.updated_at);
  if (own === at || msOf(inv.updated_at) === at || (own !== at - 1 && String(payment.id)[14] !== '8')) return true;
  if (!payment.deal_id) return own > at;   // no history to ask. Later than that: money was given back on it since, so it stood
  const r = await askTwice(`presence_deal_events?id=eq.${await idFrom(`invoice_paid:${payment.id}:${new Date(at).toISOString()}`)}&site_id=eq.${siteId}&select=id&limit=1`);
  return r?.ok ? !!rows(r)[0] : undefined;
}

/** Sales item 580: what an earlier press of this same box left behind, finished now. Null: that press saved nothing that stands. */
async function firstPress(req: Request, site: SiteRow, principal: Principal, inv: any, b: any, payId: string, shown: number | null, today: string, cors: Record<string, string>): Promise<Response | null> {
  const r = await askTwice(`presence_invoices?id=eq.${payId}&site_id=eq.${site.id}&deleted_at=is.null&select=${INV_COLS}&limit=1`);
  if (!r?.ok) return json({ error: 'not_known', message: PRESS_AGAIN }, 502, cors);
  const payment = rows(r)[0];
  const v = validatePayment(b, { status: 'open', amount_cents: shown ?? inv.amount_cents }, today);   // the box, as it was when it opened
  if (payment) {
    const at = msOf(payment.created_at), now = msOf(inv.updated_at), stamp = new Date(at).toISOString();
    const same = v.ok && v.value.part && v.value.amount_cents === Number(payment.amount_cents) && v.value.method === payment.paid_method && msOf(paidAtOf(v.value.paid_on)) === msOf(payment.paid_at);
    const came = await cameOff(site.id, payment, inv), moved = shown !== null && Number(inv.amount_cents) !== shown;
    if (came === undefined) return json({ error: 'not_known', message: PRESS_AGAIN }, 502, cors);
    // it comes off now only if the invoice is still as the box showed it, and nothing touched it since. Else there is no telling
    if (!came && (now > at || moved)) return json({ error: 'not_known', message: `Your ${usd(payment.amount_cents)} is written down, but this invoice was changed since, and we can’t tell whether it came off. ${usd(inv.amount_cents)} is due on it now. Reload and check that this is right before you record anything more.` }, 409, cors);
    const said = !came ? await comesOff(site, principal, b, inv, payment, stamp, () => json({ error: 'not_known', message: PRESS_AGAIN }, 502, cors), cors)
      : await recorded(site, principal, b, { inv, updated: inv, payment, part: true, at: stamp, left: inv.status === 'open' ? Number(inv.amount_cents) || 0 : 0, again: true }, cors);
    if (same || !said.ok) return said;
    return json({ error: 'recorded_before', message: `Your first press did go through: ${usd(payment.amount_cents)} is recorded on this invoice, and this second one wasn’t. Reload to see it. If it isn’t right, undo it on its own line, then record the right one.` }, 409, cors);
  }
  // all of it: paid just now, by hand, for what the box showed, on that day, that way, with those notes
  if (!v.ok || v.value.part || inv.status !== 'paid' || Number(inv.amount_cents) !== shown || Date.now() - msOf(inv.updated_at) > 86_400_000) return null;
  const p = v.value;
  if (inv.paid_method !== p.method || msOf(inv.paid_at) !== msOf(paidAtOf(p.paid_on)) || String(inv.paid_note || '') !== p.note || String(inv.paid_private_note || '') !== p.private_note) return null;
  return await recorded(site, principal, b, { inv, updated: inv, payment: null, part: false, at: new Date(msOf(inv.updated_at)).toISOString(), left: 0, again: true }, cors);
}

/** Everything a recorded payment sets going. Each step of it can be done again and lands once: the deal's history has its line
 *  under the payment's own number, and so has the receipt. `again`: an earlier press of the same box saved the payment. */
async function recorded(site: SiteRow, principal: Principal, b: any, w: { inv: any; updated: any; payment: any; part: boolean; at: string; left: number; again?: boolean }, cors: Record<string, string>): Promise<Response> {
  const { inv, payment } = w, id = String(inv.id), paid = payment || w.updated, cents = Number(paid.amount_cents) || 0;
  const who = principal.email || principal.userId || 'system';
  const number = `${paid.id}:${w.at}`;
  let updated = w.updated;
  const wentOut = invoiceWentOut(inv);   // sales item 376: never for one that wasn't sent; its first link comes with Send
  // its card link was for the old amount (or is paid now): it stops taking money. Of a part payment that stood already it is
  // gone from the invoice, and the link there now is the fresh one
  const before = !!w.again && w.part;
  let linkDeactivated = before ? null : await linkOff(inv);
  // …and what is left gets a link of its own now, not at the next Send: reminders and
  // the client's Pay button both need one (sales item 116)
  let payUrl: string | null = before && updated.stripe_url ? String(updated.stripe_url) : null;
  if (w.part && wentOut && !payUrl && updated.status === 'open') { payUrl = await mintPayLink(updated); if (payUrl) updated = { ...updated, stripe_url: payUrl }; }
  if (!w.part) await clearReminders(site, id);
  // sales item 172: the client said they paid; this confirms it, so the claim and its Needs-you line go
  await (await import('./invoice_changes.ts')).clearSaidPaid(site, id).catch(() => {});
  let told = true;
  if (inv.deal_id) told = await tellOnce({ id: await idFrom(`invoice_paid:${number}`), deal_id: inv.deal_id, site_id: site.id, kind: 'invoice_paid', ...actorOf(principal), detail: { invoice_id: id, amount_cents: cents, purpose: String(inv.purpose || 'service'), method: paid.paid_method, recorded: true, ...(w.part ? { part: true, left_cents: w.left } : {}) } });
  if (before && told && wentOut) linkDeactivated = false;   // the first press stopped before its history line, so nobody can say that the old link is off
  // a deposit paid in full does what a card deposit does: the checklist step, and a signed deal is won
  let moved = false;
  if (!w.part && inv.purpose === 'deposit' && inv.deal_id) {
    try {
      const { tickChecklistForDeal } = await import('../lib/service_bridge.ts');
      await tickChecklistForDeal(site.id, String(inv.deal_id), 'deposit_paid', who, 'operator').catch(() => false);
      moved = await (await import('../lib/deal_move.ts')).depositWins(site.id, String(inv.deal_id), id, actorOf(principal)) === true;   // sales item 582
    } catch { /* the payment stands; the daily look moves a deal that this couldn't (sales item 582) */ }
  }
  const receipt = b.email_receipt === false ? false : await emailReceipt(site.id, paid, inv, w.part ? (wentOut && updated.status === 'open' ? w.left : null) : 0, payUrl, await idFrom(`receipt:${number}`)).catch(() => false);
  return json({ data: { invoice: updated, payment, part: w.part, left_cents: w.left, link_deactivated: linkDeactivated, fresh_link: w.part && wentOut ? !!payUrl : null, ...(wentOut ? {} : { not_sent: true }), receipt_emailed: receipt, moved } }, 200, cors);
}

/** Undo a payment recorded by mistake. On the invoice: it is open again. On a part
 *  payment's own row: the row goes and its amount goes back on the invoice. Only a
 *  payment recorded by hand — a card payment is Stripe's, and refunds live there.
 *  Sales item 372: a part payment on an invoice whose rest was voided comes out too.
 *  It used to be refused, a void can't be undone, and the money stayed in Paid this
 *  month and Paid this year for good. The invoice stays void, at the amount it was for. */
export async function handleInvoicePaymentUndo(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const got = await loadInvoice(site.id, id);
  if (!got.ok) return unavailable(cors);
  const row = got.row || await halfOut(site.id, id);
  if (row === undefined) return json({ error: 'read_failed', message: 'We couldn’t check that payment just now. Nothing changed. Try again.' }, 502, cors);
  if (!row) return json({ error: 'not_found', message: 'That payment is no longer here.' }, 404, cors);
  // sales item 580: an Undo that was saved while its answer got lost left the invoice open, and everything after it undone: this
  // press finishes it. Only of an invoice whose last word in the deal's history is that it was paid by hand
  const was = row.status === 'open' && !row.payment_for ? await undoneUntold(site.id, row) : null;
  if (was) return await undone(site, principal, { ...row, paid_method: was.method, amount_cents: was.amount_cents }, row, row.updated_at, cors);
  if (row.status !== 'paid' || !row.paid_method) return json({ error: 'bad_state', message: row.status === 'paid' ? 'That was paid online. Refund it in Stripe if the money needs to go back, and the invoice will show it.' : 'That invoice isn’t marked paid.' }, 409, cors);
  // Sales item 225 (Nov 29 2026 review): Undo used to open the invoice again and leave the money
  // given back on it, so that month's figures counted money out that was never in. The give-back
  // is undone first, on its own line.
  if ((Number(row.refunded_cents) || 0) > 0) return json({ error: 'money_back_first', message: `${usd(row.refunded_cents)} was given back on this payment. Undo that first, on its own line, then undo the payment.` }, 409, cors);
  const unsure = () => json({ error: 'not_known', message: 'We couldn’t tell whether that was undone. Press Undo again: it never comes off twice.' }, 502, cors);
  if (row.payment_for) {
    const pr = await loadInvoice(site.id, String(row.payment_for)), parent = pr.row;
    if (!pr.ok) return json({ error: 'read_failed', message: 'We couldn’t check its invoice just now. Nothing changed. Try again.' }, 502, cors);
    const off = parent?.status === 'void' || parent?.status === 'canceled', halfway = !!row.deleted_at;
    if (!parent || (parent.status !== 'open' && !off)) return json({ error: 'bad_state', message: 'The rest of that invoice was paid since, so this part payment stays. Undo that first.' }, 409, cors);
    const stamp = halfway ? new Date(msOf(row.deleted_at)).toISOString() : nowIso();
    let after: any = null;
    if (halfway && msOf(parent.updated_at) === msOf(stamp)) after = parent;   // it went back on, and only the answer was lost
    else if (halfway && msOf(parent.updated_at) > msOf(stamp)) return json({ error: 'not_known', message: `That part payment is out, but its invoice was changed since, and we can’t tell whether the ${usd(row.amount_cents)} went back on it. ${usd(parent.amount_cents)} is due on it now. Check that this is right.` }, 409, cors);
    if (!halfway) {
      const came = await cameOff(site.id, row, parent);
      if (came === undefined) return json({ error: 'read_failed', message: 'We couldn’t check that payment just now. Nothing changed. Try again.' }, 502, cors);
      // it was written down and never came off its invoice (the save had no answer, and nobody pressed again): the line goes, and nothing goes back on
      if (!came) {
        const gone = await saved(() => svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.paid&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'void', deleted_at: stamp }) }),
          `presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.void&deleted_at=eq.${encodeURIComponent(stamp)}&select=id&limit=1`);
        if (!gone.row) return gone.refused || gone.stopped ? json({ error: 'conflict', message: 'That changed just now. Reload and take another look.' }, 409, cors) : unsure();
        return json({ data: { invoice: parent, undone: true, part: true, ...(off ? { invoice_void: true } : {}), ...(invoiceWentOut(parent) ? {} : { not_sent: true }), payment_id: id, never_off: true, note: `We found no sign that it had come off the invoice, so ${off ? `that stays at ${usd(parent.amount_cents)}` : `${usd(parent.amount_cents)} is due`}, as before. Check that this is right.` } }, 200, cors);
      }
    }
    if (!halfway) {
      const gone = await saved(() => svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.paid&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: stamp }) }),
        `presence_invoices?id=eq.${id}&site_id=eq.${site.id}&deleted_at=eq.${encodeURIComponent(stamp)}&select=id&limit=1`);
      if (!gone.row) return gone.refused || gone.stopped ? json({ error: 'conflict', message: 'That changed just now. Reload and take another look.' }, 409, cors) : unsure();
    }
    if (!after) {
      const one = `presence_invoices?id=eq.${parent.id}&site_id=eq.${site.id}`, full = Number(parent.amount_cents) + Number(row.amount_cents);
      const back = await saved(() => svc(`${one}&status=eq.${off ? parent.status : 'open'}&amount_cents=eq.${Number(parent.amount_cents)}${sameLink(parent)}&select=${INV_COLS}`,
        { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ amount_cents: full, ...linkCleared(parent), updated_at: stamp }) }),
        `${one}&amount_cents=eq.${full}&updated_at=eq.${encodeURIComponent(stamp)}&select=${INV_COLS}&limit=1`);
      if (!back.row && !back.refused && !back.stopped) return unsure();
      if (!back.row) {
        await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: null }) }).catch(() => {});
        return json({ error: 'conflict', message: 'That invoice changed just now. Nothing was undone. Reload and take another look.' }, 409, cors);
      }
      after = back.row;
    }
    const say = (more: Record<string, unknown> = {}) => undoneLine(site.id, principal, parent, row, stamp, { payment_id: id, part: true, ...more });
    if (off) {   // nothing is due again: no pay link, no reminder
      await say({ void: true });
      return json({ data: { invoice: after, undone: true, part: true, invoice_void: true, payment_id: id } }, 200, cors);
    }
    const linkDeactivated = after === parent ? null : await linkOff(parent);   // its link was for the lower amount
    const out = invoiceWentOut(parent);
    const fresh = out ? after.stripe_url || await mintPayLink(after) : null;    // …and the whole amount gets its own (sales item 116), on one that was sent (376)
    await say();
    return json({ data: { invoice: { ...after, ...(fresh ? { stripe_url: fresh } : {}) }, undone: true, part: true, link_deactivated: linkDeactivated, ...(linkDeactivated === false ? { note: 'Its old card link may still be live, so switch it off in Stripe.' } : {}), ...(out ? { fresh_link: !!fresh } : { not_sent: true }) } }, 200, cors);
  }
  // the whole invoice: open again. Its card link was switched off when it was marked
  // paid, so it gets a fresh one here: the question said "its reminders can start
  // again", and without a link they never did (sales item 116).
  const stamp = nowIso();
  const up = await saved(() => svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.paid&paid_method=neq.&or=(refunded_cents.is.null,refunded_cents.eq.0)&deleted_at=is.null&select=${INV_COLS}`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'open', paid_at: null, paid_method: '', paid_note: '', paid_private_note: '', ...linkCleared(row), updated_at: stamp }) }),
    `presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.open&updated_at=eq.${encodeURIComponent(stamp)}&select=${INV_COLS}&limit=1`);
  if (!up.row) return up.refused || up.stopped ? json({ error: 'conflict', message: 'That changed just now. Reload and take another look.' }, 409, cors) : unsure();
  return await undone(site, principal, row, up.row, stamp, cors);
}

/** Everything that follows an invoice being open again: its link, the deal's step and stage, and last the line in the deal's
 *  history, whose absence tells a second press that the first stopped on the way (sales item 580). `row` as it was paid. */
async function undone(site: SiteRow, principal: Principal, row: any, now: any, at: unknown, cors: Record<string, string>): Promise<Response> {
  const out = invoiceWentOut(row);
  const fresh = out ? now.stripe_url || await mintPayLink(now) : null;   // sales item 376: one nobody sent goes back to Not sent yet
  const back = row.purpose === 'deposit' && row.deal_id ? await undoDepositEffects(site, principal, row).catch(() => ({ unticked: false, moved_back: null, note: DEAL_STAYED })) : { unticked: false, moved_back: null };
  if (row.deal_id) await undoneLine(site.id, principal, row, row, at, { title: String(row.title || '') });
  return json({ data: { invoice: { ...now, ...(fresh ? { stripe_url: fresh } : {}) }, undone: true, part: false, ...(out ? { fresh_link: !!fresh } : { not_sent: true }), ...back } }, 200, cors);
}
/** The one line "payment undone" of this Undo, under its own number and at its own moment (so it reads before the deal's move). */
async function undoneLine(siteId: string, principal: Principal, inv: any, paid: any, at: unknown, more: Record<string, unknown>): Promise<void> {
  if (!inv.deal_id) return;
  const stamp = new Date(msOf(at)).toISOString();
  await tellOnce({ id: await idFrom(`payment_undone:${paid.id}:${stamp}`), deal_id: inv.deal_id, site_id: siteId, kind: 'payment_undone', ...actorOf(principal), created_at: stamp, detail: { invoice_id: inv.id, amount_cents: Number(paid.amount_cents) || 0, method: paid.paid_method, ...more } });
}
/** An open invoice whose payment by hand was undone in the last week with no line about it: what was paid, and how. Unread is null. */
async function undoneUntold(siteId: string, inv: any): Promise<{ method: string; amount_cents: number } | null> {
  if (!inv.deal_id || !(Date.now() - msOf(inv.updated_at) < 7 * 86_400_000)) return null;
  const r = await askTwice(`presence_deal_events?deal_id=eq.${inv.deal_id}&site_id=eq.${siteId}&kind=in.(invoice_paid,payment_undone)&detail->>invoice_id=eq.${inv.id}&select=kind,detail,created_at&order=created_at.desc&limit=50`);
  const last = rows(r?.ok ? r : {}).find((e: any) => !e.detail?.part && !e.detail?.refund);
  return last?.kind === 'invoice_paid' && last.detail?.recorded === true ? { method: String(last.detail.method || 'other'), amount_cents: Number(last.detail.amount_cents) || Number(inv.amount_cents) || 0 } : null;
}
/** A part payment that an Undo of the last week took out, with no line about it in the deal's history: this press finishes it.
 *  Null: there is none. Undefined: nobody can say. */
async function halfOut(siteId: string, id: string): Promise<any | null | undefined> {
  const r = await askTwice(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&status=eq.paid&payment_for=not.is.null&deleted_at=not.is.null&select=${INV_COLS},deleted_at&limit=1`);
  if (!r?.ok) return undefined;
  const row = rows(r)[0];
  if (!row?.deal_id || !row.paid_method || !(Date.now() - msOf(row.deleted_at) < 7 * 86_400_000)) return null;
  const said = await askTwice(`presence_deal_events?deal_id=eq.${row.deal_id}&site_id=eq.${siteId}&kind=eq.payment_undone&detail->>payment_id=eq.${id}&select=id&limit=1`);
  return !said?.ok ? undefined : rows(said)[0] ? null : row;
}

/** Recording a deposit ticks "Deposit paid" and wins a signed deal; Undo used to put
 *  the invoice back and leave both standing (sales item 118). With no other paid
 *  deposit on the deal, the step is unticked, and a deal this payment moved goes back
 *  to the stage it was on, if it is still where the payment put it. */
const DEAL_STAYED = 'We couldn’t check the deal it belongs to, so look at its stage and at “Deposit paid” on its project.';
async function undoDepositEffects(site: SiteRow, principal: Principal, row: any): Promise<{ unticked: boolean; moved_back: string | null; note?: string }> {
  const dealId = String(row.deal_id), stayed = (unticked = false) => ({ unticked, moved_back: null, note: DEAL_STAYED });
  const others = await askTwice(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&purpose=eq.deposit&status=eq.paid&payment_for=is.null&deleted_at=is.null&select=id&limit=1`);
  if (!others?.ok) return stayed();
  if (rows(others).length) return { unticked: false, moved_back: null };   // another deposit is paid: the step and the stage still hold
  const { untickChecklistForDeal } = await import('../lib/service_bridge.ts');
  const untick = () => untickChecklistForDeal(site.id, dealId, 'deposit_paid', principal.email || principal.userId || 'system', 'operator').catch(() => false);
  const unticked = await untick() || await untick();   // false is also "couldn't": asked once more, and a step that isn't ticked stays as it is
  // the move this payment made: the newest "because the deposit was paid" line that names
  // this invoice (one written before item 118 names none, and a signed deal came from Contract)
  const read = await askTwice(`presence_deal_events?deal_id=eq.${dealId}&site_id=eq.${site.id}&kind=eq.stage_change&select=to_stage,detail,created_at&order=created_at.desc&limit=20`);
  if (!read?.ok) return stayed(unticked);
  const ev = rows(read).find((e: any) => e?.detail?.because === 'deposit_paid' && (!e.detail.invoice_id || String(e.detail.invoice_id) === String(row.id)));
  if (!ev || !ev.to_stage) return { unticked, moved_back: null };
  const from = ['lead', 'qualified', 'proposal', 'contract'].includes(String(ev.detail.from)) ? String(ev.detail.from) : 'contract';
  const one = `presence_deals?id=eq.${dealId}&site_id=eq.${site.id}`;
  const up = await saved(() => svc(`${one}&stage=eq.${encodeURIComponent(String(ev.to_stage))}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stage: from }) }), `${one}&stage=eq.${from}&select=id&limit=1`);
  if (up.stopped) return { unticked, moved_back: null };   // moved on since: left where it is
  if (!up.row) return stayed(unticked);
  await dealEvent(site.id, dealId, 'stage_change', principal, { to_stage: from, detail: { because: 'payment_undone', invoice_id: String(row.id) } });
  return { unticked, moved_back: from };
}

/** The client's receipt for a payment recorded by hand: what, how much, when and how,
 *  with the receipt as a PDF. Sent only when the deal's person has an email. */
async function emailReceipt(siteId: string, paidRow: any, inv: any, leftCents: number | null, payUrl: string | null, once: string): Promise<boolean> {
  if (!paidRow || !UUID_RE.test(String(inv?.deal_id || ''))) return false;
  const deal = rows(await askTwice(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${siteId}&select=contact_id&limit=1`) || {})[0];
  const contact = deal?.contact_id ? rows(await askTwice(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email&limit=1`) || {})[0] : null;
  if (!contact?.email) return false;
  const brand = await loadEmailBrand(siteId);
  const row = await docRow('invoice', String(paidRow.id), siteId);
  if (!row) return false;
  const ctx = await docContextFor(siteId, 'invoice', row).catch(() => null);
  const no = invoiceNo(inv.number);
  const first = firstNameOf(contact.name);
  const studio = brand.name && brand.name !== EMAIL_BRAND_DEFAULT.name ? escH(brand.name) : 'your studio';
  const how = payMethodWords(row.paid_method);
  const day = dayLabel(row.paid_at, ctx?.tz);
  const what = `${inv.purpose === 'deposit' ? 'deposit request' : 'invoice'}${no ? ' ' + no : ''}${inv.title && !/^(invoice|deposit)$/i.test(String(inv.title).trim()) ? ` (${escH(String(inv.title))})` : ''}`;
  const link = await docLinkFor('invoice', String(paidRow.id), siteId).catch(() => null);
  const { deal_id: _d, ...data } = row;
  let pdf: Uint8Array<ArrayBuffer> | null = null;
  try { pdf = documentPdf('invoice', data, brand, ctx); } catch { pdf = null; }
  const html = `<p>${first ? `Hi ${escH(first)},` : 'Hi there,'}</p>`
    + `<p>Thank you. ${studio === 'your studio' ? 'We have' : studio + ' has'} recorded your payment of <strong>${usd(row.amount_cents)}</strong>${how ? ' ' + how : ''}${day ? ' on ' + day : ''} for ${what}.</p>`
    + (leftCents === null ? '' : leftCents > 0 ? `<p>${usd(leftCents)} is still due on it.</p>` + (payUrl && /^https:\/\//.test(payUrl) ? `<p class="cta"><a href="${escH(payUrl)}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Pay ${usd(leftCents)} securely →</a></p>` : '') : `<p>${inv.purpose === 'deposit' ? 'Your deposit is in.' : 'The invoice is paid in full.'} Nothing else is needed from you.</p>`)
    + `<p style="margin-top:6px">Your receipt is attached as a PDF.${link ? ` <a href="${link}" style="color:${brand.accentDark}">View it online →</a>` : ''}</p>`;
  return await sendEmail(String(contact.email), `Receipt${no ? ' for ' + no : ''} — ${usd(row.amount_cents)} received, thank you`, html, brand,
    { critical: true, asBusiness: true, siteId, keep: 'money', about: { invoice_id: String(paidRow.id), status: 'paid' }, ...(pdf ? { attachments: [{ filename: pdfFileName('invoice', row), content: pdf }] } : {}), once });   // their own payment = transactional; an answer lands in the Inbox; sales item 237: not if the payment was undone meanwhile
}
