// ── Change an unpaid invoice · Remind now · Give money back by hand (sales items 162, 166, 165) ──
//   PATCH /sales/invoices/:id              the title, note, due date; the amount and lines while
//                                          nothing was paid toward it. The number is kept. A new
//                                          amount gets a fresh pay link; one already sent is sent
//                                          again as corrected (resend: false holds the email).
//   POST  /sales/invoices/:id/remind       one reminder email now, on the invoice's own words for
//                                          where it stands (coming up · due today · still open).
//                                          Once a day per invoice; the deal's history says so.
//   POST  /sales/invoices/:id/money-back   money given back by hand on an invoice paid by hand:
//                                          amount, day, how, note. A presence_money_returns row
//                                          (0233) with stripe_id 'hand:<id>', the invoice's
//                                          refunded_cents up by it, a line on the deal.
//   POST  /sales/invoices/:id/money-back/undo  { return_id }: that money given back by hand was
//                                          recorded by mistake (sales item 225). The row goes,
//                                          refunded_cents comes down by it, a line on the deal.
//   POST  /sales/invoices/:id/waive-late-fee   take the late fee off an unpaid invoice (sales item
//                                          224): the line and the amount, a fresh pay link, and
//                                          the client is sent the invoice again (resend: false
//                                          holds it). A waived fee is never added again.
// Studio-gated and site-scoped like every authed /sales/* route (lib/invoice_changes.ts holds
// the pure rules). Money words come from lib/money_state.ts as before: a part refund still
// reads Paid, a whole one Refunded.
import { taxRateOf } from '../lib/invoice_tax.ts';   // builder item 839
import { studioTaxRate } from '../lib/tax_rate.ts';
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { callerToday } from '../lib/sales_lifecycle.ts';
import { validateInvoiceEdit, changeWords, validateMoneyBack, remindNowSlot } from '../lib/invoice_changes.ts';
import { deactivatePaymentLink } from '../commerce/stripe.ts';
import { mintPayLink, sameLink, stampFirstSent } from '../lib/pay_link.ts';
import { typedNote } from '../lib/invoice_note.ts';
import { invoiceNo } from '../lib/documents.ts';
import { raiseNotice, raiseNoticeDetailed } from '../lib/notice.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { sendEmail, type SendResult } from '../commerce/account.ts';
import { missingInsertColumns } from '../lib/inbound_email.ts';
import { paidAtOf, PAY_METHODS, PAY_METHOD_LABEL, type PayMethod } from '../lib/invoice_billing.ts';
import { readDocToken, saidPaidWords } from '../lib/documents.ts';
import { rateAllow, clientIp, tooMany } from '../lib/ratelimit.ts';
import { studioZone } from '../lib/studio_clock.ts';   // sales item 345
import { dealInTrash, heldReminders, remindersOn } from '../lib/reminders_go.ts';   // builder item 750
import { remindWords } from '../lib/next_step.ts';
import { todayIn } from '../lib/special_dates.ts';
import { clearNotice, clearNoticePrefix } from '../lib/notice.ts';
import { askTwice } from '../lib/their_answer.ts';   // sales item 458
import { dayLabel } from '../lib/documents.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();
const INV_COLS = 'id,site_id,deal_id,customer_client_id,title,description,amount_cents,currency,purpose,status,stripe_url,stripe_payment_link_id,due_date,paid_at,paid_method,paid_note,payment_for,processing_since,created_at,updated_at,number,link_gen,first_sent_at,lines,refunded_cents,dispute_status';
// sales items 224 and 226 (APPLY-0297): the late fee and whether it was waived, what the client said
// they paid, and how often the studio has answered "Not received"
const INV_COLS_0297 = INV_COLS + ',late_fee_cents,late_fee_waived_at,client_says_paid,said_paid_refused';
// sales item 238 (APPLY-0452): whether a plan's part goes by itself
const INV_COLS_0452 = INV_COLS_0297 + ',send_on_due';
const INV_COLS_OLD = 'id,site_id,deal_id,customer_client_id,title,description,amount_cents,currency,purpose,status,stripe_url,stripe_payment_link_id,due_date,paid_at,paid_method,paid_note,payment_for,processing_since,created_at,updated_at,number,link_gen,first_sent_at,lines';
const unavailable = (cors: Record<string, string>, what: string) => json({ error: 'unavailable', message: `${what} needs a quick database update first. Nothing changed.` }, 503, cors);

async function loadInvoice(siteId: string, id: string): Promise<{ ok: boolean; row: any | null; old: boolean; fresh: boolean }> {
  // sales item 458: only a column that isn't there yet asks for fewer. A question that got no answer is asked again, and then it is unread
  const ask = async (cols: string) => (await askTwice(`presence_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${cols}&limit=1`)) || { ok: false, status: 0, json: null };
  const none = (x: { ok: boolean; status: number }) => !x.ok && (x.status === 400 || x.status === 404);
  let r = await ask(INV_COLS_0452), old = false, fresh = true;   // fresh: the APPLY-0297 columns are there
  if (none(r)) r = await ask(INV_COLS_0297);   // before APPLY-0452
  if (none(r)) { fresh = false; r = await ask(INV_COLS); }
  if (none(r)) { r = await ask(INV_COLS_OLD); old = true; }
  return { ok: r.ok, row: r.ok ? (rows(r)[0] || null) : null, old, fresh };
}
/** What was paid toward an invoice in parts (each part is its own paid row). */
async function partsPaid(siteId: string, id: string): Promise<number | null> {
  const r = await svc(`presence_invoices?payment_for=eq.${id}&site_id=eq.${siteId}&status=eq.paid&deleted_at=is.null&select=amount_cents&limit=100`).catch(() => ({ ok: false, json: null }));
  if (!r.ok) return null;
  return rows(r).reduce((n: number, p: any) => n + Math.max(0, Math.round(Number(p.amount_cents) || 0)), 0);
}
/** The deal's person: name and email. Null when they couldn't be read (sales item 458: that isn't "no email"). */
async function dealContact(siteId: string, dealId: unknown): Promise<{ name: string; email: string } | null> {
  if (!UUID_RE.test(String(dealId || ''))) return { name: '', email: '' };
  const dealR = await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=contact_id&limit=1`), deal = rows(dealR || {})[0];
  const cR = deal?.contact_id ? await askTwice(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email&limit=1`) : null, c = rows(cR || {})[0];
  if (!dealR?.ok || (deal?.contact_id && !cR?.ok)) return null;
  return { name: String(c?.name || ''), email: String(c?.email || '').trim() };
}
const wasSent = (inv: any) => !!(inv.stripe_url || inv.first_sent_at || Number(inv.link_gen) > 0);

// ═══ 172. the client says they paid another way; the studio confirms or says not received ═══
// Sales item 226 (Nov 29 2026 review): three loose ends.
//   · The studio's line was keyed by the invoice and the day, and "Not received" keeps the key, so a
//     second claim the same day paused everything again with no new line. Each claim is now its own
//     line, keyed by the moment of the claim (a newer claim replaces the one waiting).
//   · A claim stayed after the invoice was paid online or voided, and its "press Confirm" line
//     invited a second payment record. Paying (by hand, online, or found by the daily check) and
//     voiding now clear it (clearSaidPaid).
//   · Anyone with the invoice's link could pause the reminders and the late fee again and again.
//     After the studio has said "Not received" twice (said_paid_refused, APPLY-0297), a claim is
//     still passed on to the studio but no longer pauses anything ({ pauses: false } on it), and
//     the client's page says so.
// How a claim is stored: presence_invoices.client_says_paid = { method, on, at } (the way, the day
// they say they paid, and the moment they told us), plus `pauses: false` when it pauses nothing.
const SAID_PREFIX = (id: string) => `saidpaid:${id}:`;
/** After this many "Not received", a claim no longer pauses the reminders or the late fee. */
export const SAID_PAID_REFUSALS = 2;
/** Pure: what the client sent, checked. */
export function validateSaidPaid(b: any, todayYmd: string): { ok: true; value: { method: PayMethod; on: string } } | { ok: false; message: string } {
  const method = String(b?.method || '') as PayMethod;
  if (!(PAY_METHODS as readonly string[]).includes(method)) return { ok: false, message: 'Pick how you paid.' };
  const on = String(b?.on || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || !Number.isFinite(Date.parse(on + 'T12:00:00Z')) || on < '2000-01-01') return { ok: false, message: 'Enter the day you paid.' };
  if (on > todayYmd) return { ok: false, message: 'That day hasn’t come yet.' };
  return { ok: true, value: { method, on } };
}
/** POST /sales/doc/:token/said-paid (public, under the invoice's own signed token). */
export async function handleSaidPaid(req: Request, token: string, cors: Record<string, string>): Promise<Response> {
  if (!(await rateAllow(`said_paid:${clientIp(req)}`, 10, 60))) return tooMany(cors);
  const { linkSecret } = await import('./sales.ts');
  const secret = linkSecret();
  if (!secret) return json({ error: 'unavailable', message: 'This isn’t available right now.' }, 503, cors);
  const tok = await readDocToken(token, secret);
  if (!tok || tok.k !== 'invoice') return json({ error: 'invalid_link', message: 'This link isn’t valid.' }, 403, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json', message: 'That didn’t come through. Try again.' }, 400, cors); }
  // sales item 345: the studio's own day. It was the UTC day, which is tomorrow from 4 PM in Burbank, so tomorrow's date
  // was taken. A zone that can't be read keeps the UTC day: nobody is refused because a read of ours failed
  const today = await studioZone(tok.site_id).then((z) => todayIn(nowIso(), z)).catch(() => '') || nowIso().slice(0, 10);
  const v = validateSaidPaid(b, today);
  if (!v.ok) return json({ error: 'validation', message: v.message }, 422, cors);
  const got = await loadInvoice(tok.site_id, tok.id);
  if (!got.ok) return json({ error: 'read_failed', message: 'Something went wrong. Try again in a moment.' }, 502, cors);
  const inv = got.row;
  if (!inv || inv.payment_for) return json({ error: 'not_found', message: 'This invoice is no longer here.' }, 404, cors);
  if (inv.status === 'paid') return json({ data: { words: 'This invoice is already marked paid. Thank you.' } }, 200, cors);
  if (inv.status !== 'open' || inv.processing_since) return json({ error: 'bad_state', message: inv.processing_since ? 'Your payment is already on its way.' : 'This invoice is no longer payable.' }, 409, cors);
  const at = nowIso();
  // sales item 226: twice "Not received" before, and this claim pauses nothing
  const refused = Math.max(0, Math.trunc(Number(inv.said_paid_refused) || 0));
  const pauses = refused < SAID_PAID_REFUSALS;
  const claim: Record<string, unknown> = { method: v.value.method, on: v.value.on, at, ...(pauses ? {} : { pauses: false }) };
  // the studio's Needs-you line, one per claim (keyed by its moment); one waiting from an earlier claim
  // gives way to this one. Recording the payment, paying online, voiding or Not received take it down.
  // Sales item 458: the line first, then the claim. Their word pauses the reminders, so it never stands without the studio
  // knowing: a claim whose line couldn't be written paused them for good, and nobody was told
  const siteR = await askTwice(`presence_sites?id=eq.${tok.site_id}&select=client_id&limit=1`), clientId = String(rows(siteR || {})[0]?.client_id || '');
  const later = () => json({ error: 'write_failed', message: 'We couldn’t tell your studio just now. Try again in a moment.' }, 502, cors);
  if (!siteR?.ok) return later();
  const who = await dealContact(tok.site_id, inv.deal_id);
  const no = invoiceNo(inv.number);
  const first = String(who?.name || '').trim().split(/\s+/)[0] || 'The client';
  const amount = '$' + ((Number(inv.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const period = saidPaidPeriod(inv.id, at);
  if (clientId) {
    const goes = await remindsNow(tok.site_id, inv);
    const line = await raiseNoticeDetailed({ siteId: tok.site_id, clientId, kind: 'client_said_paid', period: saidPaidPeriod(inv.id, at),
      headline: `${first} says they paid ${no || 'the invoice'} (${amount}) by ${v.value.method === 'zelle' ? PAY_METHOD_LABEL.zelle : PAY_METHOD_LABEL[v.value.method].toLowerCase()} on ${dayLabel(v.value.on)}`,
      body: pauses ? (goes ? 'Check your bank. On the invoice, press Confirm to record the payment, or Not received to carry on reminding them. Reminders are paused meanwhile.' : 'Check your bank. On the invoice, press Confirm to record the payment, or Not received if it isn’t there.')
        : `You said Not received ${refused === 1 ? 'once' : refused + ' times'} before, so this time ${goes ? 'the reminders and any late fee carry on' : 'nothing is paused'}. Check your bank. Press Confirm on the invoice if the money is there.` });
    if (line === 'failed') return later();
  }
  const one = `presence_invoices?id=eq.${inv.id}&site_id=eq.${tok.site_id}`;
  let up = await svc(`${one}&status=eq.open&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ client_says_paid: claim, updated_at: at }) }).catch(() => null);
  if (!up || up.status >= 500) {   // saved and not heard: it carries this very moment
    const saved = await askTwice(`${one}&updated_at=eq.${encodeURIComponent(at)}&select=id&limit=1`);
    up = rows(saved || {})[0] ? saved : null;
  }
  if (!up?.ok || !rows(up)[0]) {
    if (clientId) await clearNoticePrefix(clientId, 'client_said_paid', period);
    return !up ? later() : !up.ok ? json({ error: 'unavailable', message: 'This isn’t switched on yet. Reply to the email instead and we will mark it paid.' }, 503, cors)   // before APPLY-0250
      : json({ error: 'conflict', message: 'This invoice just changed. Reload and take another look.' }, 409, cors);
  }
  if (clientId) await clearNoticePrefix(clientId, 'client_said_paid', SAID_PREFIX(inv.id), period);
  return json({ data: { words: saidPaidWords(claim, null), pauses } }, 200, cors);
}
/** Would a reminder about this invoice still go by itself, once their word that they paid is off it? False when that can't be said. */
async function remindsNow(siteId: string, inv: any): Promise<boolean> {
  const [on, away, held] = await Promise.all([remindersOn(siteId), itsInTrash(siteId, inv), heldReminders(siteId, [{ ...inv, client_says_paid: null }]).then((x) => x[String(inv.id)]).catch(() => null)]);
  return on === true && away === false && held === '';
}
/** Is the customer it is for in the Trash? Null when it couldn't be read. */
const itsInTrash = (siteId: string, inv: any) => UUID_RE.test(String(inv.deal_id || '')) ? svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${siteId}&select=converted_client_id,contact_id&limit=1`).then((r) => (r.ok ? dealInTrash(rows(r)[0], siteId) : null)).catch(() => null) : Promise.resolve(false as const);
/** The line for one claim, keyed by the moment the client told us (sales item 226). */
export const saidPaidPeriod = (invoiceId: string, atIso: string): string => `${SAID_PREFIX(invoiceId)}${atIso}`;
/** The claim and its line go: the payment was recorded or landed online, the invoice was voided, or
 *  the studio pressed Not received. */
export async function clearSaidPaid(site: { id: string; client_id?: string | null }, id: string): Promise<void> {
  await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&client_says_paid=not.is.null`, { method: 'PATCH', body: JSON.stringify({ client_says_paid: null }) }).catch(() => {});
  if (site.client_id) await clearNoticePrefix(String(site.client_id), 'client_said_paid', SAID_PREFIX(id)).catch(() => {});
}
/** POST /sales/invoices/:id/not-paid: the money never came; the reminders carry on. Each answer is
 *  counted (said_paid_refused, APPLY-0297): after two, a claim no longer pauses anything. `words` is what the page
 *  says: it promised reminders also with the switch off, or for a customer in the Trash, where none goes. */
export async function handleInvoiceNotPaid(_req: Request, site: SiteRow, _principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const got = await loadInvoice(site.id, id);
  if (!got.ok) return json({ error: 'read_failed', message: 'We couldn’t read that invoice just now. Try again.' }, 502, cors);
  if (!got.row) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  let refused: number | null = null;
  if (got.fresh && got.row.client_says_paid) {
    // counted once per claim: the write is guarded on the claim still being there
    const was = Math.max(0, Math.trunc(Number(got.row.said_paid_refused) || 0));
    const up = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&client_says_paid=not.is.null&said_paid_refused=eq.${was}&select=id,said_paid_refused`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ said_paid_refused: Math.min(1000, was + 1), client_says_paid: null }) }).catch(() => null);
    if (up && up.ok && rows(up)[0]) refused = Number(rows(up)[0].said_paid_refused) || was + 1;
  }
  const [on, away, held] = await Promise.all([remindersOn(site.id), itsInTrash(site.id, got.row), heldReminders(site.id, [{ ...got.row, client_says_paid: null }]).then((x) => x[id]), clearSaidPaid(site, id)]);
  const pauses_next = refused === null ? null : refused < SAID_PAID_REFUSALS;
  const words = ['Noted: not received.', remindWords(on, away, held), on && away === false && held === '' && pauses_next === false ? 'If they say they paid again, the reminders keep going until you find it.' : ''].filter(Boolean).join(' ');
  return json({ data: { ok: true, cleared: true, refused, pauses_next, words } }, 200, cors);
}

// ═══ 162. Change an unpaid invoice ═══
/** Sales item 631: the email service is down, so the corrected copy is kept and tried for a day. */
const waits = (ok: boolean, mail: SendResult) => (ok && mail.state === 'queued' ? { waiting: true } : {});
export async function handleInvoiceEdit(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const got = await loadInvoice(site.id, id);
  if (!got.ok) return unavailable(cors, 'Changing an invoice');
  const inv = got.row;
  if (!inv) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  const parts = await partsPaid(site.id, id);
  if (parts === null) return json({ error: 'read_failed', message: 'We couldn’t check what was paid toward it, so nothing changed. Try again.' }, 502, cors);
  const today = callerToday(new URL(req.url).searchParams.get('today'), nowIso());
  // builder item 839: a ticked line is taxed at the invoice's own rate, or, when it has none yet, the one in Settings
  let rate: number | null = null;
  if (Array.isArray(b?.lines) && b.lines.some((l: any) => l?.taxed === true) && !taxRateOf(inv.lines)) {
    const got2 = await studioTaxRate(site.id);
    if (!got2.ok) return json({ error: 'read_failed', message: 'We couldn’t read your tax rate, so nothing changed. Try again.' }, 502, cors);
    rate = got2.rate;
  }
  const v = validateInvoiceEdit(b, inv, parts, today, rate);
  // sales item 405: an invoice that moved since the form opened says what it is now, so Change opens on that
  const now = !v.ok && v.error === 'invoice_moved' ? { now: { title: inv.title, amount_cents: Math.round(Number(inv.amount_cents) || 0), lines: inv.lines ?? null, late_fee_cents: Math.max(0, Math.round(Number(inv.late_fee_cents) || 0)) } } : {};
  if (!v.ok) return json({ error: v.error, message: v.message, ...now }, v.error === 'not_found' ? 404 : v.error === 'validation' ? 422 : 409, cors);
  if (!v.changes.length) return json({ data: inv, changed: false, changes: [] }, 200, cors);
  // sales item 458: which costs ride on it is read before anything is saved. Unread, a cost whose line comes off was never billed again
  const newLines = 'lines' in v.patch && (inv.lines?.length || v.changes.some((c) => c.field === 'lines')), costs = newLines ? await import('./costs.ts') : null, riding = costs ? await costs.costsOnInvoice(site.id, id) : [];
  if (!riding) return json({ error: 'read_failed', message: 'We couldn’t check which costs are on it, so nothing changed. Try again.' }, 502, cors);
  const amountChanges = 'amount_cents' in v.patch;
  const hadLink = !!inv.stripe_url;
  // the old link was for the old amount: it comes off the row (and is switched off below), and
  // whoever clears the stored link adds one to link_gen (lib/pay_link.ts)
  const patch: Record<string, unknown> = { ...v.patch, updated_at: nowIso() };
  // 04 #4: a late fee taken off with Change is waived, as Waive does (late_fee_waived_at, APPLY-0297);
  // before 0297 there is no stored fee to follow
  if ('late_fee_cents' in patch) { if (!got.fresh) delete patch.late_fee_cents; else if (patch.late_fee_cents === 0) patch.late_fee_waived_at = patch.updated_at; }
  // sales item 322 (Dec 7 live check): only an invoice that went out, or has a link, has a link to
  // replace. A draft nobody sent has none, so its count stays as it is: raising it made the draft read
  // as sent, and the reminder sweep's net then made it a live pay link.
  if (amountChanges && (inv.stripe_url || inv.first_sent_at)) Object.assign(patch, { stripe_url: null, stripe_payment_link_id: null, link_gen: Math.max(0, Math.trunc(Number(inv.link_gen) || 0)) + 1 });
  const guard = `presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.open&processing_since=is.null&deleted_at=is.null${amountChanges || 'lines' in v.patch ? `&amount_cents=eq.${Math.round(Number(inv.amount_cents) || 0)}${sameLink(inv)}` : ''}&select=${got.old ? INV_COLS_OLD : got.fresh ? INV_COLS_0297 : INV_COLS}`;
  let up = await svc(guard, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) }).catch(() => ({ ok: false, status: 0, json: null, text: '' }));
  // sales item 468: saved, and only the answer got lost. "Nothing changed" wasn't so, and the client never heard of the new date. Its moment is this save's own
  if (!up.ok && (up.status === 0 || up.status >= 500)) { const now = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&updated_at=eq.${encodeURIComponent(String(patch.updated_at))}&select=${got.old ? INV_COLS_OLD : got.fresh ? INV_COLS_0297 : INV_COLS}&limit=1`).catch(() => null); if (now?.ok && rows(now)[0]) up = now; }
  if (!up.ok) return missingInsertColumns(up.json, up.text, ['lines', 'link_gen', 'send_on_due']).length ? unavailable(cors, 'Changing an invoice') : json({ error: 'conflict', message: 'Couldn’t change it just now. Nothing changed. Try again.' }, 409, cors);
  let updated = rows(up)[0] || null;
  if (!updated) return json({ error: 'conflict', message: 'This invoice changed while you were editing it (it may have been paid). Reload and take another look.' }, 409, cors);
  let linkDeactivated: boolean | null = null;
  let freshLink: boolean | null = null;
  if (amountChanges) {
    linkDeactivated = inv.stripe_payment_link_id ? await deactivatePaymentLink(String(inv.stripe_payment_link_id)).catch(() => false) : null;
    if (hadLink) { const url = await mintPayLink(updated); freshLink = !!url; if (url) updated = { ...updated, stripe_url: url }; }
    // sales item 224: the studio's "Still unpaid" line shows the amount it has now
    if (site.client_id) await (await import('../commerce/lifecycle.ts')).refreshUnpaidLine(String(site.client_id), inv, Math.round(Number(updated.amount_cents) || 0)).catch(() => {});
  }
  // sales item 220 (Nov 29 2026 review): a cost whose line was taken off is let go, so it waits
  // for the next invoice (it used to stay tied to this one for good, never billed)
  let costsFreed: Array<{ id: string; label: string; amount_cents: number }> = [], stuck: typeof costsFreed = [];
  // (not when all that changed is that a plain amount got its line, for the note under it: sales item 438)
  if (costs) {
    // lines taken down to none: the invoice is one line now, its title for the whole amount
    const after = v.patch.lines === null ? [{ label: String(v.patch.title ?? inv.title ?? ''), amount_cents: Math.round(Number(v.patch.amount_cents ?? inv.amount_cents) || 0) }] : v.patch.lines;
    const drop = costs.droppedCosts(riding, after), freed = drop.length ? await costs.freeCostsOf(site.id, id, drop).catch(() => null) : [];
    if (freed) costsFreed = freed; else stuck = riding.filter((c) => drop.includes(c.id));
  }
  const words = changeWords(v.changes, String(inv.currency || 'usd'));
  const told = [...words, ...costsFreed.map((c) => `cost “${c.label}” taken off, so it waits for the next invoice`), ...stuck.map((c) => `cost “${c.label}” taken off, but we couldn’t set it to wait for the next invoice. Add it to the deal again to bill it`)];   // the deal's history and the page; the client's email keeps `words`
  const no = invoiceNo(inv.number);
  // the deal's history keeps each change, old and new
  const { dealEvent } = await import('./sales.ts');
  // (sales item 468: written again when no answer came, one line under its own id: a late fee's days count from a due date's change)
  const line = { id: crypto.randomUUID(), detail: { invoice_id: id, number: inv.number ?? null, purpose: String(inv.purpose || 'service'), amount_cents: Math.round(Number(updated.amount_cents) || 0), changes: v.changes, words: told } };
  if (inv.deal_id && !(await dealEvent(site.id, inv.deal_id, 'invoice_changed', principal, line))) await dealEvent(site.id, inv.deal_id, 'invoice_changed', principal, line);
  // one already sent goes again, as corrected, with the same number
  let resent = false;
  const mail: SendResult = {};   // sales item 631: kept to go later isn't "sent again"
  if (wasSent(inv) && b.resend !== false && updated.stripe_url && inv.deal_id) {
    const { emailInvoice } = await import('./sales.ts');
    const note = `This replaces the earlier copy of ${inv.purpose === 'deposit' ? 'deposit request' : 'invoice'}${no ? ' ' + no : ''}: ${words.join('; ')}. The number is the same; please use this one.`;
    resent = await emailInvoice(site.id, String(inv.deal_id), String(updated.title || inv.title || 'Invoice'), String(updated.stripe_url), Math.round(Number(updated.amount_cents) || 0), id, note, { result: mail }).catch(() => false);
    if (resent && !inv.first_sent_at) await stampFirstSent(id, site.id, nowIso());   // sales item 423: the monthly job sends one that never went
  }
  return json({ data: updated, changed: true, changes: v.changes, words: told, resent, ...waits(resent, mail), sent_before: wasSent(inv), link_deactivated: linkDeactivated, fresh_link: freshLink, costs_freed: costsFreed.length }, 200, cors);
}

// ═══ 166. Remind now ═══
export async function handleInvoiceRemindNow(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const got = await loadInvoice(site.id, id);
  if (!got.ok) return json({ error: 'read_failed', message: 'We couldn’t read that invoice just now. Try again.' }, 502, cors);
  const inv = got.row;
  if (!inv) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  if (inv.payment_for || inv.status !== 'open') return json({ error: 'bad_state', message: inv.status === 'paid' ? 'This invoice is paid, so there is nothing to remind them about.' : 'This invoice isn’t open.' }, 409, cors);
  if (inv.processing_since) return json({ error: 'processing', message: 'The client has already paid this and the payment is on its way. Nothing to remind them about.' }, 409, cors);
  if (!inv.stripe_url) return json({ error: 'not_sent', message: 'This invoice hasn’t been sent yet. Press Send first; a reminder comes after.' }, 409, cors);
  if (!site.client_id) return json({ error: 'bad_state', message: 'This workspace can’t send reminders.' }, 409, cors);
  const who = await dealContact(site.id, inv.deal_id);
  if (!who) return json({ error: 'read_failed', message: 'We couldn’t read who this goes to, so nothing was sent. Try again in a moment.' }, 502, cors);
  if (!who.email) return json({ error: 'no_email', message: 'There’s no email on this deal’s contact, so nothing can be sent. Add their email on the contact first.' }, 409, cors);
  // Sales item 425: the automatic reminder of the same day is this one. The press takes its line in the ledger, on the
  // studio's own day (the page sent London's), so only one of the two goes (commerce/lifecycle.ts reminderByHand)
  const { invoiceReminderCopy, invoiceReminderMore, reminderByHand, byHandOperatorBody, invoiceReminderPeriod, invoiceReminderFailedPeriod, reminderKey, BY_HAND_GOING, BY_HAND_UNSURE } = await import('../commerce/lifecycle.ts');
  const { cameOf, MAYBE } = await import('../lib/reminder_once.ts');
  const clientId = String(site.client_id), line = (period: string) => `presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.deal_followup&period=eq.${encodeURIComponent(period)}`;
  const plan = await reminderByHand(inv, clientId).catch(() => null);
  if (!plan) return json({ error: 'read_failed', message: 'We couldn’t check what they were already sent, so nothing was sent. Try again in a moment.' }, 502, cors);
  const amount = '$' + ((Number(inv.amount_cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const what: 'deposit' | 'invoice' = inv.purpose === 'deposit' ? 'deposit' : 'invoice';
  // the ledger row is the once-a-day gate, under the automatic reminders' own prefix, so paying or voiding the invoice takes it
  // down with them. In place of the overdue one it is the studio's "Still unpaid" line, as the job writes it
  const late = plan.leg === 'after', byHand = byHandOperatorBody(plan.auto.invoice_overdue_repeat);
  // Sales item 422: the line says that it may have gone until the email service has taken it, so a press that gets no answer, or
  // stops in the middle, never says that nothing went. One from today that stands like that is tried again under its own key, which
  // tells whether it had. `note` changes only a line that says so, and is true when it did
  const period = plan.open?.period || plan.period;
  const note = async (body: string): Promise<boolean> => rows(await svc(`${line(period)}&body=like.${encodeURIComponent(`${MAYBE}*`)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ body }) }).catch(() => ({}))).length > 0;
  const off = () => svc(`${line(period)}&body=like.${encodeURIComponent(`${MAYBE}*`)}`, { method: 'DELETE' }).catch(() => {});
  const claim = plan.open ? 'created' : plan.went ? 'exists' : await raiseNoticeDetailed({ siteId: site.id, clientId, kind: 'deal_followup', period: plan.period, headline: late ? `Still unpaid — ${inv.title || what} (${amount})` : `Reminder sent — ${inv.title || 'invoice'}`, body: BY_HAND_GOING, status: late ? 'active' : 'dismissed', push: false });
  if (claim === 'exists') return json({ error: 'already_today', message: plan.maybe ? 'A reminder about this may already have gone to them today, so nothing more was sent. Give it a day before the next.' : 'A reminder already went to them today. Give it a day before the next.' }, 409, cors);
  if (claim === 'failed') await off();   // it may have been written all the same
  if (claim === 'failed') return json({ error: 'write_failed', message: 'We couldn’t write this reminder down, so nothing was sent. Try again in a moment.' }, 502, cors);
  const { docLinkFor } = await import('./sales.ts');
  const slot = remindNowSlot(inv.due_date, plan.today);
  let sent = false;
  const result: SendResult = {};
  try {
    const brand = await loadEmailBrand(site.id), now = await loadInvoice(site.id, id), v = now.row;
    // sales item 479: read once more, right before it goes. A late fee that went on in this minute has its own amount and link, and the
    // old link is off. Never in the name Studio OS either, because a question got lost
    const held = brand.unread || !now.ok ? 'unread' : !v || v.status !== 'open' || v.processing_since || v.stripe_url !== inv.stripe_url || Number(v.amount_cents) !== Number(inv.amount_cents) ? 'changed' : '';
    if (held && !plan.open) await off();
    if (held === 'unread') return json({ error: 'read_failed', message: 'We couldn’t check it just now, so nothing was sent. Try again in a moment.' }, 502, cors);
    if (held) return json({ error: 'conflict', message: 'This invoice just changed, so nothing was sent. Look at it again, then press Remind now.' }, 409, cors);
    // sales item 239: the studio's own words for this reminder, and a late fee said as the automatic ones say it
    const copy = invoiceReminderCopy(slot, what, amount, String(inv.title || ''), !inv.due_date, Number(inv.late_fee_cents) || 0, plan.auto.invoice_reminder_words);
    const btn = `<a href="${inv.stripe_url}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Pay ${amount} securely →</a>`;
    const doc = await docLinkFor('invoice', id, site.id).catch(() => null);
    // sales item 237: a reminder is not kept in the outbox; one that doesn't go says so, and can be pressed again
    sent = await sendEmail(who.email, copy.subject, `<p>${copy.line}</p><p class="cta">${btn}</p>${invoiceReminderMore(doc, brand.accentDark)}`, brand, { critical: true, asBusiness: true, siteId: site.id, result, key: reminderKey(period, who.email) }).catch(() => false);
  } catch { sent = false; }
  const came = cameOf(sent, result), { dealEvent } = await import('./sales.ts');
  const detail = { invoice_id: id, number: inv.number ?? null, amount_cents: Math.round(Number(inv.amount_cents) || 0), purpose: String(inv.purpose || 'service'), slot };
  if (came === 'unsure' || (plan.open && came === 'not_now')) {
    const first = !plan.open || plan.open.unsaid;
    if (await note(BY_HAND_UNSURE) && first && inv.deal_id) await dealEvent(site.id, inv.deal_id, 'invoice_reminded', principal, { detail: { ...detail, unsure: true } });
    return json({ error: 'may_have_gone', message: 'The email service gave no clear answer, so this reminder may have gone. Press Remind now again to make sure: they never get it twice.' }, 502, cors);
  }
  if (came !== 'sent') {
    // the claim comes off, so it can be tried again
    await off();
    return json({ error: 'send_failed', message: 'The reminder didn’t go out. Nothing changed. Try again in a moment.' }, 502, cors);
  }
  // the job's "Reminder didn’t send, we’ll try again" about the one this stands for is history now, and so is "no client email"
  if (plan.leg) await clearNotice(clientId, 'deal_followup', invoiceReminderFailedPeriod(id, plan.leg));
  if (plan.nobody) await svc(line(invoiceReminderPeriod(id, 'after')), { method: 'PATCH', body: JSON.stringify({ body: byHand }) }).catch(() => {});
  const mine = await note(period === invoiceReminderPeriod(id, 'after') ? byHand : 'You sent a reminder by hand.');
  // of two presses about the one that may have gone, only the first writes it down, and in the place of "may have gone"
  const cleared = plan.open && mine && inv.deal_id ? rows(await svc(`presence_deal_events?site_id=eq.${site.id}&deal_id=eq.${inv.deal_id}&kind=eq.invoice_reminded&detail->>invoice_id=eq.${id}&detail->>unsure=eq.true&created_at=gte.${encodeURIComponent(plan.open.at)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ detail }) }).catch(() => ({}))).length : 0;
  if (inv.deal_id && !cleared && (mine || !plan.open)) await dealEvent(site.id, inv.deal_id, 'invoice_reminded', principal, { detail });
  return json({ data: { sent: true, slot, to_first: String(who.name || '').trim().split(/\s+/)[0] || '' } }, 200, cors);
}

// ═══ 165. Give money back by hand ═══
export async function handleInvoiceMoneyBack(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const got = await loadInvoice(site.id, id);
  if (!got.ok || got.old) return unavailable(cors, 'Giving money back');   // refunded_cents lands with APPLY-0233
  const inv = got.row;
  const parts = inv ? await partsPaid(site.id, id) : 0;
  if (parts === null) return json({ error: 'read_failed', message: 'We couldn’t check what was paid on it, so nothing changed. Try again.' }, 502, cors);
  const today = callerToday(new URL(req.url).searchParams.get('today'), nowIso());
  const v = validateMoneyBack(b, inv, parts, today);
  if (!v.ok) return json({ error: v.error, message: v.message }, v.error === 'not_found' ? 404 : v.error === 'validation' ? 422 : 409, cors);
  const p = v.value;
  const at = paidAtOf(p.on);
  const hand = `hand:${crypto.randomUUID()}`, stamp = nowIso();
  const ret = await svc('presence_money_returns', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
    site_id: site.id, invoice_id: id, deal_id: inv.deal_id || null, kind: 'refund', applies_to: 'invoice', stripe_id: hand,
    amount_cents: p.amount_cents, counted_cents: p.amount_cents, counted_at: at, fee_cents: 0, status: 'succeeded', stripe_status: 'by_hand', reason: p.note, method: p.method, happened_at: at, client_emailed: false, livemode: null,
  }) }).catch(() => null);
  // sales item 458's rule: written and not heard, it is there under its own number. Taken for "didn't save", the money came off that
  // month's figures and stayed on the invoice, and the second press took it off again
  const row = rows(ret?.ok ? ret : await askTwice(`presence_money_returns?stripe_id=eq.${encodeURIComponent(hand)}&site_id=eq.${site.id}&select=*&limit=1`) || {})[0] || null;
  if (!row) return json({ error: 'write_failed', message: 'That didn’t save. Nothing changed. Try again.' }, 502, cors);
  const was = Math.max(0, Math.round(Number(inv.refunded_cents) || 0));
  const up = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.paid&refunded_cents=eq.${was}&deleted_at=is.null&select=${INV_COLS}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ refunded_cents: was + p.amount_cents, updated_at: stamp }) }).catch(() => null);
  const updated = rows(up?.ok ? up : await askTwice(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&updated_at=eq.${encodeURIComponent(stamp)}&refunded_cents=eq.${was + p.amount_cents}&select=${INV_COLS}&limit=1`) || {})[0] || null;
  if (!updated) {
    await svc(`presence_money_returns?id=eq.${row.id}&site_id=eq.${site.id}`, { method: 'DELETE' }).catch(() => {});
    return json({ error: 'conflict', message: 'This invoice changed while you were recording. Nothing was saved. Reload and take another look.' }, 409, cors);
  }
  const { dealEvent } = await import('./sales.ts');
  if (inv.deal_id) await dealEvent(site.id, inv.deal_id, 'money_back', principal, { detail: { invoice_id: id, number: inv.number ?? null, amount_cents: p.amount_cents, method: p.method, note: p.note, on: p.on, purpose: String(inv.purpose || 'service'), full: was + p.amount_cents >= Math.round(Number(inv.amount_cents) || 0) + parts } });
  return json({ data: { invoice: updated, returned_cents: p.amount_cents, refunded_cents: was + p.amount_cents, kept_cents: v.kept_cents - p.amount_cents } }, 200, cors);
}

// ═══ 225. Undo money given back by hand ═══
/** The money given back by hand (sales item 165) was recorded by mistake: $1,000 typed for $100,
 *  or on the wrong invoice. It could not be taken off, so the invoice and that month's figures
 *  stayed wrong for good (sales item 225, Nov 29 2026 review). Only a by-hand row ('hand:' id): a
 *  refund made in Stripe is Stripe's record and comes back by itself. The row goes, the invoice's
 *  refunded_cents comes down by it (guarded on what it was, so two at once can't both land), and
 *  the deal's history says so. */
export async function handleInvoiceMoneyBackUndo(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const rid = String(b?.return_id || '');
  if (!UUID_RE.test(rid)) return json({ error: 'bad_request', message: 'Which money given back?' }, 400, cors);
  const got = await loadInvoice(site.id, id);
  if (!got.ok || got.old) return unavailable(cors, 'Undoing money given back');
  const inv = got.row;
  if (!inv) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  const r = await svc(`presence_money_returns?id=eq.${rid}&site_id=eq.${site.id}&invoice_id=eq.${id}&select=id,kind,stripe_id,amount_cents,counted_cents,method,reason,happened_at,counted_at,deal_id,applies_to,status,stripe_status,fee_cents,client_emailed,livemode&limit=1`).catch(() => ({ ok: false, json: null }));
  if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t read that just now. Nothing changed. Try again.' }, 502, cors);
  const back = rows(r)[0];
  if (!back) return json({ error: 'not_found', message: 'That money given back is no longer here.' }, 404, cors);
  if (!String(back.stripe_id || '').startsWith('hand:')) return json({ error: 'online', message: 'That refund was made in Stripe, so it stays: it is Stripe’s record of money that went back.' }, 409, cors);
  const amount = Math.max(0, Math.round(Number(back.amount_cents) || 0));
  const was = Math.max(0, Math.round(Number(inv.refunded_cents) || 0));
  if (amount > was) return json({ error: 'conflict', message: 'This invoice doesn’t add up with that line. Reload and take another look.' }, 409, cors);
  const stamp = nowIso();
  // the row first (its own record comes back on a clash), then the invoice, guarded on what it had
  const del = await svc(`presence_money_returns?id=eq.${rid}&site_id=eq.${site.id}&stripe_id=like.hand:*`, { method: 'DELETE', headers: { Prefer: 'return=representation' } }).catch(() => null);
  let gone = !!del?.ok && !!rows(del)[0];
  if (!del?.ok) { const still = await askTwice(`presence_money_returns?id=eq.${rid}&site_id=eq.${site.id}&select=id&limit=1`); gone = !!still?.ok && !rows(still)[0]; }   // taken off, and not heard
  if (!gone) return json({ error: 'conflict', message: 'That changed just now. Reload and take another look.' }, 409, cors);
  const up = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&refunded_cents=eq.${was}&deleted_at=is.null&select=${INV_COLS}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ refunded_cents: was - amount, updated_at: stamp }) }).catch(() => null);
  const updated = rows(up?.ok ? up : await askTwice(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&updated_at=eq.${encodeURIComponent(stamp)}&refunded_cents=eq.${was - amount}&select=${INV_COLS}&limit=1`) || {})[0] || null;
  if (!updated) {
    const { id: _id, ...keep } = back;
    await svc('presence_money_returns', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id: rid, site_id: site.id, invoice_id: id, ...keep }) }).catch(() => {});
    return json({ error: 'conflict', message: 'This invoice changed just now. Nothing was undone. Reload and take another look.' }, 409, cors);
  }
  const { dealEvent } = await import('./sales.ts');
  if (inv.deal_id) await dealEvent(site.id, inv.deal_id, 'money_back', principal, { detail: { invoice_id: id, number: inv.number ?? null, amount_cents: amount, method: String(back.method || ''), on: String(back.happened_at || '').slice(0, 10), purpose: String(inv.purpose || 'service'), undone: true, return_id: rid } });
  return json({ data: { invoice: updated, undone: true, returned_cents: amount, refunded_cents: was - amount } }, 200, cors);
}

// ═══ 224. Waive the late fee ═══
/** The words a waive sends the client with the invoice again. Pure. */
export function waiveNote(no: string, purpose: unknown, feeCents: number, nowCents: number): string {
  const usd = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `We took the late fee of ${usd(feeCents)} off ${purpose === 'deposit' ? 'the deposit request' : 'the invoice'}${no ? ' ' + no : ''}, so it now comes to ${usd(nowCents)}. Please use this link: the one in our last email no longer works.`;
}
/** The invoice's lines with its late fee line taken off; null when what is left is one plain line. Pure. */
export function linesWithoutFee(lines: unknown, feeCents: number, inv: { title?: unknown; description?: unknown } | null = null): Array<{ label: string; qty: number; amount_cents: number }> | null {
  const all = Array.isArray(lines) ? (lines as any[]).filter(Boolean) : [];
  let gone = false;
  const left = all.filter((l) => {
    if (!gone && /^late fee\b/i.test(String(l.label || '').trim()) && Math.round(Number(l.amount_cents) || 0) === feeCents) { gone = true; return false; }
    return true;
  });
  // sales item 392: one line typed as a quantity and a price each stays; a plain amount goes back to being one. 427: a
  // cost's own line stays too: without it the cost reads as not billed yet, and the next invoice bills it again
  // 438: and the line a typed note is printed under: with none, the note takes its place
  return left.length > 1 || (left.length === 1 && (Number.isInteger(left[0].unit_cents) || /^cost:/i.test(String(left[0].label || '').trim()) || !!typedNote(inv))) ? left.map((l) => ({ label: String(l.label || ''), qty: Number(l.qty) || 1, amount_cents: Math.round(Number(l.amount_cents) || 0), ...(Number.isInteger(l.unit_cents) ? { unit_cents: l.unit_cents } : {}), ...(l.taxed === true ? { taxed: true } : {}), ...(l.tax_pct !== undefined ? { tax_pct: Number(l.tax_pct) } : {}) })) : null;   // sales item 236: a price each stays
}
export async function handleInvoiceWaiveLateFee(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { b = {}; }
  const got = await loadInvoice(site.id, id);
  if (!got.ok || !got.fresh) return unavailable(cors, 'Waiving a late fee');   // late_fee_waived_at lands with APPLY-0297
  const inv = got.row;
  if (!inv || inv.payment_for) return json({ error: 'not_found', message: 'That invoice is no longer here.' }, 404, cors);
  if (inv.status === 'paid') return json({ error: 'already_paid', message: 'This invoice is paid, fee and all. To hand the fee back, give money back on it.' }, 409, cors);
  if (inv.status !== 'open') return json({ error: 'bad_state', message: 'This invoice was voided, so there is no fee to take off.' }, 409, cors);
  if (inv.processing_since) return json({ error: 'processing', message: 'The client has already paid this and the payment is on its way, so the fee can’t come off now. Give money back on it once it lands.' }, 409, cors);
  const fee = Math.max(0, Math.round(Number(inv.late_fee_cents) || 0));
  if (!fee) return json({ error: 'no_fee', message: 'There is no late fee on this invoice.' }, 409, cors);
  const was = Math.max(0, Math.round(Number(inv.amount_cents) || 0));
  const now = was - fee;
  if (now < 50) return json({ error: 'only_fee', message: 'All that is left to pay on this invoice is the late fee. To take it off, void the invoice: what was paid toward it stays paid.' }, 409, cors);
  const hadLink = !!inv.stripe_url;
  const at = nowIso();
  const up = await svc(`presence_invoices?id=eq.${id}&site_id=eq.${site.id}&status=eq.open&processing_since=is.null&late_fee_cents=eq.${fee}&amount_cents=eq.${was}&deleted_at=is.null${sameLink(inv)}&select=${INV_COLS_0297}`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ amount_cents: now, lines: linesWithoutFee(inv.lines, fee, inv), late_fee_cents: 0, late_fee_waived_at: at, stripe_url: null, stripe_payment_link_id: null, link_gen: Math.max(0, Math.trunc(Number(inv.link_gen) || 0)) + 1, updated_at: at }) });
  let updated = up.ok ? (rows(up)[0] || null) : null;
  if (!updated) return json({ error: 'conflict', message: 'This invoice changed just now (it may have been paid). Nothing changed. Reload and take another look.' }, 409, cors);
  // its link was for the amount with the fee: it comes off, and the amount without it gets its own
  const linkDeactivated = inv.stripe_payment_link_id ? await deactivatePaymentLink(String(inv.stripe_payment_link_id)).catch(() => false) : null;
  let freshLink: boolean | null = null;
  if (hadLink) { const url = await mintPayLink(updated); freshLink = !!url; if (url) updated = { ...updated, stripe_url: url }; }
  const { lateFeeNoticePeriod, refreshUnpaidLine } = await import('../commerce/lifecycle.ts');
  if (site.client_id) {
    await clearNotice(String(site.client_id), 'deal_followup', lateFeeNoticePeriod(id)).catch(() => {});
    await refreshUnpaidLine(String(site.client_id), inv, now).catch(() => {});
  }
  const no = invoiceNo(inv.number);
  const usd = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { dealEvent, emailInvoice } = await import('./sales.ts');
  if (inv.deal_id) await dealEvent(site.id, inv.deal_id, 'invoice_changed', principal, { detail: { invoice_id: id, number: inv.number ?? null, purpose: String(inv.purpose || 'service'), amount_cents: now, late_fee_waived: true, changes: [{ field: 'amount_cents', from: was, to: now }], words: [`late fee of ${usd(fee)} waived`] } });
  // the client was told the fee and its link; the corrected copy goes with the new one
  let resent = false;
  const mail: SendResult = {};
  if (b.resend !== false && updated.stripe_url && inv.deal_id) {
    resent = await emailInvoice(site.id, String(inv.deal_id), String(updated.title || inv.title || 'Invoice'), String(updated.stripe_url), now, id, waiveNote(no, inv.purpose, fee, now), { result: mail }).catch(() => false);
    if (resent && !inv.first_sent_at) await stampFirstSent(id, site.id, nowIso());   // sales item 423
  }
  return json({ data: updated, waived_cents: fee, amount_cents: now, resent, ...waits(resent, mail), link_deactivated: linkDeactivated, fresh_link: freshLink }, 200, cors);
}
