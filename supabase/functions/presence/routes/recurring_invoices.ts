// ── Recurring invoices (sales review item 47, Nov 2026) ─────────────────────
// A fresh invoice — its own Stripe pay link — on a schedule, which the client
// pays themselves. NOT a retainer: a retainer (routes/sales.ts handleSalesRetainer)
// has Stripe charge a card automatically; this sends a bill. Both stay.
//
// How it works, as Eric chose it on Nov 8:
//   • Start (on the deal's Billing tab): what it's for, the amount, every month /
//     3 months / year, the first date, and how many times if not "until I stop
//     it". A first date of today goes out right away.
//   • Each one goes out on its own, around 9 am in the studio's time zone, due 14
//     days later, named for its month. Three days before, a news line under the
//     bell's Updates says what's going out (kind invoice_upcoming).
//   • Pause, Resume, Skip this one, Change and Stop any time. A stopped one never
//     starts again by itself.
//   • It pauses itself, with a Needs-you line, when the last two are unpaid, the
//     contact has no email, or Stripe isn't connected.
//   • Every invoice it sends is an ordinary presence_invoices row: on the deal,
//     in the client's portal, chased by the unpaid reminders if they're on,
//     settled by the one webhook, voidable like any other.
// The schedule math is pure (lib/recurring_invoices.ts); this file reads,
// writes and sends. Studio-gated and site-scoped like every authed /sales/* route.
import { withTax, taxOn, NO_RATE } from '../lib/invoice_tax.ts';   // builder item 839
import { studioTaxRate } from '../lib/tax_rate.ts';
import { json } from '../../_shared/http.ts';
import { svc, mustRows, ReadFailed } from '../lib/db.ts';
import { raiseNotice, raiseNoticeDetailed, clearNoticePrefix } from '../lib/notice.ts';
import { stripeConfigured, createServicePaymentLink } from '../commerce/stripe.ts';
import { stampFirstSent, firstLineId, dropUnheldLink, payWords } from '../lib/pay_link.ts';
import { clientWorkName, withWork } from '../lib/client_words.ts';   // sales item 273: what a client reads for the work, never the deal's title
import {
  localClock, sendDue, headsUpDue, twoUnpaidInARow, afterSend, resumeOn, nextOccurrence,
  validateRecurringStart, validateRecurringChange, recurringInvoiceTitle, monthLabel, dayLabel, addDays,
  pauseNoticeCopy, notOutCopy, headsUpCopy, everyLabel, type PauseReason, type RecurringEvery,
} from '../lib/recurring_invoices.ts';
import { tableMissing } from '../lib/table_missing.ts';
import type { SiteRow } from '../lib/site.ts';
import type { SendResult } from '../commerce/account.ts';
import { whatCame, wroteJustNow } from '../lib/reminder_once.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
// Builder item 505: routes/sales.ts, most of 1 MB with what it loads, is asked for by a press, or by a date that has come, and
// before either saves anything. This file is the 15-minute job's too, and most rounds have no invoice to send. When it can't
// load, the press fails with nothing changed, and so does the chore, which is tried again: never "nothing to do".
const salesCode = () => import('./sales.ts');

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();
const COLS = 'id,site_id,deal_id,title,amount_cents,currency,every,anchor_day,next_on,due_days,times,sent_count,status,paused_reason,resumed_at,created_at,updated_at,taxed';
const SYS: Principal = { kind: 'system', userId: 'recurring-invoice', tenantId: null, role: null, email: null, jwt: null, requestId: 'recurring-invoice' } as Principal;
const needsUpdate = (cors: Record<string, string>) => json({ error: 'unavailable', message: 'Recurring invoices need a one-time database update before they can be set up.' }, 503, cors);

// The notice keys. Each names the deal (so the bell can open it) and the date,
// so a later occurrence gets a key of its own.
export const headsUpPeriod = (dealId: string, id: string, on: string) => `recurnext:${dealId}:${id}:${on}`;
export const pausePeriod = (dealId: string, id: string, on: string) => `recurpause:${dealId}:${id}:${on}`;
export const linkPeriod = (dealId: string, id: string, on: string) => `recurlink:${dealId}:${id}:${on}`;
export const pausePeriodPrefix = (dealId: string, id: string) => `recurpause:${dealId}:${id}:`;

/** One schedule, or null when it isn't there. A read that failed stops the press with "try again" (sales item 455): it said
 *  "That recurring invoice isn't here". */
async function loadSchedule(siteId: string, id: string): Promise<any | null> {
  if (!UUID_RE.test(id)) return null;
  return mustRows<any>(await svc(`presence_recurring_invoices?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${COLS}&limit=1`).catch(() => null), 'this recurring invoice')[0] || null;
}
/** A press's change to one: the row as it is now, or null when it had changed meanwhile. When no answer came to the save, what is
 *  there now says whether it went through, so nobody reads "changed a moment ago" about their own press, or presses Skip twice. */
async function change(siteId: string, id: string, where: string, patch: Record<string, unknown>): Promise<any | null> {
  const r = await svc(`presence_recurring_invoices?id=eq.${id}&site_id=eq.${siteId}&${where}&select=${COLS}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) }).catch(() => null);
  if (r?.ok) return rows(r)[0] || null;
  if (r?.status === 409) return null;   // the same one is there already (0601)
  const now = await loadSchedule(siteId, id).catch(() => { throw new ReadFailed('this recurring invoice', 0, 'We couldn’t tell whether that went through. Reload the page and take a look before you press it again.'); });
  if (now && Object.entries(patch).every(([k, v]) => (k.endsWith('_at') ? Date.parse(now[k]) === Date.parse(String(v)) : now[k] === v))) return now;
  throw new ReadFailed('the save', r?.status ?? 0, 'That didn’t save. Please try again.');
}
/** The deal page's read: every schedule on the deal that hasn't ended, plus
 *  the ended ones from the last 60 days, newest first. [] before APPLY-0145. */
export async function recurringForDeal(siteId: string, dealId: string): Promise<any[]> {
  try {
    return rows(await svc(`presence_recurring_invoices?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=${COLS}&order=created_at.desc&limit=20`))
      .filter((s) => s.status === 'active' || s.status === 'paused' || Date.parse(String(s.updated_at || '')) > Date.now() - 60 * 86400_000);
  } catch { return []; }
}
/** The studio's time zone (the site's location, else Pacific — localClock's default). */
async function zoneOf(siteId: string): Promise<string> {
  return String(mustRows<any>(await svc(`presence_locations?site_id=eq.${siteId}&select=timezone&limit=1`).catch(() => null), 'your time zone')[0]?.timezone || '');
}
/** `known`: the name read a moment ago, for when this read fails. */
async function contactOf(siteId: string, deal: any, known = ''): Promise<{ email: string; who: string }> {
  try {
    const c = deal?.contact_id ? rows(await svc(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${siteId}&select=name,email,company&limit=1`))[0] : null;
    return { email: String(c?.email || ''), who: String(c?.company || c?.name || known || deal?.title || '') };
  } catch { return { email: '', who: String(known || deal?.title || '') }; }
}
/** The deal a schedule is on: null when it was removed, undefined when that couldn't be read just now. One refused read must
 *  never end a schedule for good. */
async function dealOf(siteId: string, dealId: string): Promise<any | null | undefined> {
  const r = await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=*&limit=1`).catch(() => null);
  return r?.ok && Array.isArray(r.json) ? r.json[0] || null : undefined;
}
/** Whether a schedule can send to whoever its deal is with (lib/goes_by_itself.ts): 'removed' is off the contact list, and
 *  'unread' couldn't be read just now, so nobody can say. */
const billedTo = async (siteId: string, dealId: string) => (await import('../lib/goes_by_itself.ts')).whoOn({ site_id: siteId, deal_id: dealId });
const back = async (siteId: string, to: Awaited<ReturnType<typeof billedTo>>, then: string) => (await import('../lib/goes_by_itself.ts')).comesBack(siteId, to, then);
const cantRead = (cors: Record<string, string>) => json({ error: 'read_failed', message: 'We couldn’t read who this deal is with, so nothing changed. Try again.' }, 502, cors);
const noDeal = (deal: null | undefined, cors: Record<string, string>) => deal === undefined ? cantRead(cors) : json({ error: 'not_found', message: 'That deal is no longer here.' }, 404, cors);
/** The same for a press: why it can't start or go on now, or null. Never "add their email" when they couldn't be read. */
async function cantBill(siteId: string, dealId: string, noEmail: string, then: string, cors: Record<string, string>): Promise<Response | null> {
  const to = await billedTo(siteId, dealId);
  if (to.kind === 'unread') return cantRead(cors);
  if (to.deleted) return json({ error: 'removed', message: `You deleted ${to.name || to.email || 'this customer'}, and nothing goes by itself to somebody you deleted. To bill them again, ${await back(siteId, to, `then ${then} it`)}` }, 422, cors);   // sales item 469
  if (to.kind === 'removed') return json({ error: 'removed', message: `${to.name || to.email || 'Your client'} is off your contact list, and nothing goes by itself to somebody you took off it. First ${await back(siteId, to, `then ${then} it`)}` }, 422, cors);
  return to.email ? null : json({ error: 'no_email', message: noEmail }, 422, cors);
}
// The heads-up is news, not an ask: once it's wrong (sent, skipped, paused,
// changed) it is removed outright rather than dismissed, so its key is free and
// the sweep raises a fresh one if that date is still coming (after Resume or Change).
// The line that says its payment link can't be made goes with it, for the same reasons. `went`: and the one that says it paused,
// written by a run whose pause was never saved.
async function clearHeadsUp(clientId: string | null, s: any, went = false): Promise<void> {
  if (!clientId || !s?.next_on) return;
  await svc(`presence_plan_notices?client_id=eq.${clientId}&kind=in.(invoice_upcoming,deal_followup)&period=in.(${encodeURIComponent(`"${headsUpPeriod(s.deal_id, s.id, s.next_on)}","${linkPeriod(s.deal_id, s.id, s.next_on)}"${went ? `,"${pausePeriod(s.deal_id, s.id, s.next_on)}"` : ''}`)})`, { method: 'DELETE' }).catch(() => {});
}

// ═══ SEND ONE (the sweep, and Start with a first date of today) ═══
// Order, so a crash anywhere leaves something the next tick finishes and nothing
// is ever billed or emailed twice:
//   1. the checks that pause it (no Stripe, no email, the last two unpaid);
//   2. the invoice for THIS date — the unique (recurring_id, recurring_on) index
//      means a second attempt finds the first one instead of making another;
//   3. its pay link, saved with stripe_url=is.null so it holds one link;
//   4. its email, which can be written one time only (lib/email_outbox.ts, `once`);
//   5. the schedule moves to its next date, guarded on the date it was on.
// Sales item 423: a date is done only when its invoice went out, or needs no sending (paid,
// withdrawn, sent by hand), or the address refused it for good. When an answer is lost or a
// run is stopped in the middle, the date stays, and the next run goes on from what it finds.
type SendOutcome = { result: 'sent' | 'paused' | 'stopped' | 'failed' | 'skipped'; invoice_id?: string; emailed?: boolean; waiting?: boolean; reason?: PauseReason };   // waiting (sales item 631): kept to go later, not gone
export async function sendRecurringNow(s: any, ctx: { localYmd: string; clientId: string | null }): Promise<SendOutcome> {
  const { dealEvent, emailInvoice } = await salesCode();
  // the round read its list before that code came and before the sends ahead of this one: Stop, Pause, Skip or Change pressed since counts
  const read = await svc(`presence_recurring_invoices?id=eq.${s.id}&site_id=eq.${s.site_id}&status=eq.active&deleted_at=is.null&next_on=eq.${s.next_on}&select=${COLS}&limit=1`).catch(() => null);
  if (!read?.ok) return { result: 'failed' };
  if (!rows(read)[0]) return { result: 'skipped' };
  s = rows(read)[0];
  const deal = await dealOf(s.site_id, s.deal_id);
  if (deal === undefined) return { result: 'failed' };
  if (!deal) {
    // the deal was removed: nothing left to bill for, so the schedule ends
    const up = await svc(`presence_recurring_invoices?id=eq.${s.id}&site_id=eq.${s.site_id}&status=eq.active&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'stopped', next_on: null }) });
    if (rows(up)[0]) await clearHeadsUp(ctx.clientId, s);
    return { result: 'stopped' };
  }
  const pause = async (reason: PauseReason, how = ''): Promise<SendOutcome> => {
    // the studio is told first (sales item 455). Paused, no run looks at it again: when its line couldn't be written after that,
    // the studio stopped billing and never knew. Not written, it isn't paused either, and the next run does both
    const copy = pauseNoticeCopy(reason, String(deal.title || ''), how);
    const told = !ctx.clientId ? 'exists' : await raiseNoticeDetailed({ siteId: s.site_id, clientId: ctx.clientId, kind: 'deal_followup', period: pausePeriod(s.deal_id, s.id, s.next_on), headline: copy.headline, body: copy.body });
    if (told === 'failed') return { result: 'failed' };
    const it = `presence_recurring_invoices?id=eq.${s.id}&site_id=eq.${s.site_id}`;
    const up = await svc(`${it}&status=eq.active&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'paused', paused_reason: reason }) }).catch(() => null);
    if (!up?.ok || !rows(up)[0]) {
      // not saved, saved and not heard, or somebody paused or stopped it a moment ago: how it is now says which, and whether the line is so
      const now = await svc(`${it}&select=status,paused_reason&limit=1`).catch(() => null), is = now?.ok ? rows(now)[0] : null;
      const so = is?.status === 'paused' && is.paused_reason === reason;
      if (now?.ok && !so && told === 'created') await svc(`presence_plan_notices?client_id=eq.${ctx.clientId}&kind=eq.deal_followup&period=eq.${encodeURIComponent(pausePeriod(s.deal_id, s.id, s.next_on))}`, { method: 'DELETE' }).catch(() => {});
      if (up?.ok || !so) return { result: up?.ok ? 'skipped' : 'failed' };
    }
    await clearHeadsUp(ctx.clientId, s);
    await dealEvent(s.site_id, s.deal_id, 'recurring_invoice', SYS, { detail: { action: 'paused', reason, recurring_id: s.id, title: s.title } });
    return { result: 'paused', reason };
  };
  if (!stripeConfigured()) return pause('no_stripe');
  // sales item 417: nothing goes by itself to somebody the studio took off its contact list. And whoever can't be read just
  // now is neither that nor "no email": this date stays, and the next run asks again
  const to = await billedTo(s.site_id, s.deal_id);
  if (to.kind === 'unread') return { result: 'failed' };
  if (to.kind === 'removed') return pause(to.deleted ? 'deleted' : 'removed', await back(s.site_id, to, 'resume it on the deal'));
  if (!to.email) return pause('no_email');
  const { who } = await contactOf(s.site_id, deal, to.name);

  // 2. the invoice for this date (a retry finds the one already made)
  const INV = 'id,title,description,amount_cents,status,processing_since,due_date,recurring_on,stripe_url,first_sent_at,created_at';
  const mine = await svc(`presence_invoices?recurring_id=eq.${s.id}&site_id=eq.${s.site_id}&deleted_at=is.null&select=${INV}&order=recurring_on.desc&limit=6`);
  if (!mine.ok) return { result: 'failed' };
  let inv = rows(mine).find((v) => v.recurring_on === s.next_on) || null;
  const again = !!inv;
  if (!inv && twoUnpaidInARow(rows(mine), ctx.localYmd, s.resumed_at)) return pause('unpaid');
  if (!inv) {
    const title = recurringInvoiceTitle(s.title, s.next_on);
    // builder item 839: tax at the rate in Settings today. A rate that can't be read bills nothing (the next tick
    // tries again), and one that was taken off since pauses the schedule and says so: never a bill with its tax missing
    let billCents = Number(s.amount_cents), taxLines: unknown[] | null = null;
    if (s.taxed === true) {
      const got = await studioTaxRate(String(s.site_id));
      if (!got.ok) return { result: 'failed' };
      if (!got.rate) return pause('no_tax_rate');
      const made = withTax([{ label: title, qty: 1, amount_cents: billCents, taxed: true }], got.rate);
      if (made.length > 1) { taxLines = made; billCents = made.reduce((n, l) => n + l.amount_cents, 0); }
    }
    const ins = await svc('presence_invoices', { method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ site_id: s.site_id, deal_id: s.deal_id, customer_client_id: deal.converted_client_id || null, customer_site_id: deal.converted_site_id || null,
        title, description: withWork(title, await clientWorkName(s.site_id, s.deal_id)), amount_cents: billCents, ...(taxLines ? { lines: taxLines } : {}), currency: s.currency || 'usd', purpose: 'service', status: 'open',
        due_date: addDays(ctx.localYmd, Number(s.due_days ?? 14)), created_by: 'recurring', recurring_id: s.id, recurring_on: s.next_on }) });
    inv = rows(ins)[0] || null;
    if (!inv && ins.status === 409) inv = rows(await svc(`presence_invoices?recurring_id=eq.${s.id}&recurring_on=eq.${s.next_on}&site_id=eq.${s.site_id}&select=${INV}&limit=1`))[0] || null;
    if (!inv) return { result: 'failed' };
  }

  // no link to send it with, or no word of its email: this date stays and the next run tries again. One miss often mends
  // itself; from the second on (the invoice was already here) the studio is told, once for this date
  const notOut = async (id: string, why: 'link' | 'email' | 'unsure'): Promise<SendOutcome> => {
    if (again && ctx.clientId) { const copy = notOutCopy(String(inv.title), who, why); await raiseNotice({ siteId: s.site_id, clientId: ctx.clientId, kind: 'deal_followup', period: linkPeriod(s.deal_id, s.id, s.next_on), headline: copy.headline, body: copy.body }).catch(() => {}); }
    return { result: 'failed', invoice_id: id };
  };

  // 3. its pay link
  if (!inv.stripe_url && inv.status === 'open') {
    let link: { url: string; id: string };
    try {
      link = await createServicePaymentLink({ amountCents: Number(inv.amount_cents), currency: 'usd', ...(await payWords({ ...inv, site_id: s.site_id, deal_id: s.deal_id })), invoiceId: inv.id });
    } catch { return notOut(inv.id, 'link'); }   // the row stands; the next tick finishes it under the same idempotency key
    const claim = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${s.site_id}&stripe_url=is.null&status=eq.open&amount_cents=eq.${Number(inv.amount_cents)}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stripe_url: link.url, stripe_payment_link_id: link.id }) }).catch(() => null);
    if (claim?.ok && rows(claim)[0]) inv = { ...inv, stripe_url: link.url };
    else {
      // sales item 409: a link the invoice didn't take (its amount changed, or it was paid, while Stripe made it) is switched off
      if (claim?.ok) await dropUnheldLink({ id: inv.id, site_id: s.site_id }, link.id);
      // still open with no link (the save was refused, or its amount changed meanwhile): this date isn't done, so the next run sends it for what it asks now
      const v = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${s.site_id}&deleted_at=is.null&select=${INV}&limit=1`).catch(() => null), now = v?.ok ? rows(v)[0] : null;
      if (!v?.ok || (now?.status === 'open' && !now.stripe_url)) return notOut(inv.id, 'link');
      inv = now || { ...inv, status: 'void' };   // the save went through and only its answer was lost, or somebody else's did; or it was paid, withdrawn or removed meanwhile
    }
  }

  // 4. its email, once: whoever saved the link, and whenever. Another run, or a press on Send, may be writing it this second,
  // and only one of them can
  let emailed = false, emailFailed = false, waiting = false;
  if (inv.status === 'open' && !inv.processing_since && !inv.first_sent_at) {
    const kind = s.every === 'year' ? 'yearly' : s.every === 'quarter' ? 'quarterly' : 'monthly';
    const due = inv.due_date ? ` It’s due ${dayLabel(String(inv.due_date))}.` : '';
    const came: SendResult = {}, said: { changed?: boolean; once: boolean; result: SendResult } = { once: true, result: came };
    emailed = await emailInvoice(s.site_id, s.deal_id, String(inv.title), String(inv.stripe_url), Number(inv.amount_cents), inv.id, `This is your ${kind} invoice for ${s.title}.${due}`, said);
    waiting = emailed && came.state === 'queued';
    // it was written a moment ago by somebody else, who writes it down here too; or the invoice changed meanwhile: this date stays
    if (said.changed || wroteJustNow(came)) return { result: 'skipped', invoice_id: inv.id };
    if (!emailed && (!came.state || whatCame(came) !== 'nobody')) return notOut(inv.id, came.state ? 'unsure' : 'email');   // nobody can tell whether it went, or it may go later
    const stamped = emailed && await stampFirstSent(inv.id, s.site_id, came.before || new Date().toISOString());   // sales item 118: reminders count from the day it went out
    // "invoice sent" is written only when the email went. When it didn't, the
    // schedule still moves on (the invoice and its link exist), but the studio is
    // told, on the deal and in Needs you, so they can send it again by hand.
    if (emailed && came.before && !stamped) return { result: 'skipped', invoice_id: inv.id };   // sent by a run that stopped, and written down by another this second
    if (emailed) await dealEvent(s.site_id, s.deal_id, 'invoice_sent', SYS, { id: await firstLineId(inv.id), detail: { invoice_id: inv.id, amount_cents: Number(inv.amount_cents), purpose: 'service', recurring_id: s.id, period: monthLabel(s.next_on) } });
    else {
      emailFailed = true;
      // told first, and only then on to the next date: nothing looks at this one again after that (sales item 455)
      const told = !ctx.clientId ? 'created' : await raiseNoticeDetailed({ siteId: s.site_id, clientId: ctx.clientId, kind: 'deal_followup', period: `recuremail:${s.deal_id}:${s.id}:${s.next_on}`, headline: `${inv.title} didn’t reach ${who || 'the client'}`, body: 'The invoice was made, but the email didn’t go out. Open the deal and send it again.' });
      if (told === 'failed') return { result: 'failed', invoice_id: inv.id };
      if (told === 'created') await dealEvent(s.site_id, s.deal_id, 'recurring_invoice', SYS, { detail: { action: 'email_failed', recurring_id: s.id, invoice_id: inv.id, title: s.title } });
    }
  }

  // 5. the next date (guarded on this one, so a racing tick can't move it twice)
  const next = afterSend({ next_on: s.next_on, anchor_day: Number(s.anchor_day), every: s.every as RecurringEvery, times: s.times == null ? null : Number(s.times), sent_count: Number(s.sent_count) || 0 });
  const adv = await svc(`presence_recurring_invoices?id=eq.${s.id}&site_id=eq.${s.site_id}&next_on=eq.${s.next_on}&status=eq.active&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(next) });
  if (rows(adv)[0]) {
    await clearHeadsUp(ctx.clientId, s, true);
    if (next.status === 'finished') await dealEvent(s.site_id, s.deal_id, 'recurring_invoice', SYS, { detail: { action: 'finished', recurring_id: s.id, title: s.title } });
  }
  return { result: emailFailed ? 'failed' : 'sent', invoice_id: inv.id, emailed, ...(waiting ? { waiting } : {}) };
}

// ═══ THE SWEEP (routes/system.ts, every tick) ═══
// Reads the schedules due within the next few days, works out each studio's own
// day and hour, raises the heads-up three days out, and sends the ones that are
// due. Before APPLY-0145 there is no such table (404) and this is a clean no-op.
export async function runRecurringInvoices(limit = 20): Promise<{ sent: number; paused: number; heads_up: number; failed: number }> {
  const out = { sent: 0, paused: 0, heads_up: 0, failed: 0 };
  const horizon = addDays(new Date().toISOString().slice(0, 10), 4);   // 3 days of heads-up, plus a day for time zones
  const q = await svc(`presence_recurring_invoices?status=eq.active&deleted_at=is.null&next_on=lte.${horizon}&select=${COLS}&order=next_on.asc&limit=${limit * 5}`);
  if (!q.ok) return q.status === 404 ? out : { ...out, failed: 1 };   // a failed read is not "nothing to send": the job hears of it, and the next run asks again
  const due = rows(q);
  if (!due.length) return out;
  const siteIds = [...new Set(due.map((s) => String(s.site_id)))].filter((x) => UUID_RE.test(x));
  const [sitesQ, zonesQ] = await Promise.all([
    svc(`presence_sites?id=in.(${siteIds.join(',')})&select=id,client_id`),
    svc(`presence_locations?site_id=in.(${siteIds.join(',')})&select=site_id,timezone`),
  ]);
  if (!sitesQ.ok || !zonesQ.ok) return { ...out, failed: 1 };   // whom to tell and whose morning it is aren't known
  const clientOf = new Map(rows(sitesQ).map((r) => [String(r.id), r.client_id || null]));
  const zone = new Map(rows(zonesQ).map((r) => [String(r.site_id), String(r.timezone || '')]));
  const nowMs = Date.now();
  // the heads-ups already up, read once (a raised one is never raised again)
  const ahead = due.filter((s) => headsUpDue(s, localClock(zone.get(String(s.site_id)), nowMs).ymd));
  const upQ = ahead.length ? await svc(`presence_plan_notices?kind=eq.invoice_upcoming&period=in.(${ahead.map((s) => `"${headsUpPeriod(s.deal_id, s.id, s.next_on)}"`).join(',')})&select=period,headline,status&limit=${ahead.length}`) : null;
  const up = new Map(rows(upQ || {}).map((n) => [String(n.period), n]));
  if (due.some((s) => sendDue(s, localClock(zone.get(String(s.site_id)), nowMs)))) await salesCode();   // here, where nothing catches it
  let sends = 0;
  for (const s of due) {
    const local = localClock(zone.get(String(s.site_id)), nowMs);
    const clientId = clientOf.get(String(s.site_id)) || null;
    if (headsUpDue(s, local.ymd) && clientId) {
      const period = headsUpPeriod(s.deal_id, s.id, s.next_on), raised = up.get(period);
      // one that's up says what the day will bring: somebody can come off the contact list before it, or be back on it (sales item 494),
      // and so can the rate in Settings, for one with tax. Put away, it stays away
      if (!upQ?.ok || (raised && raised.status !== 'active')) continue;
      try {
        const to = await billedTo(s.site_id, s.deal_id), off = to.kind === 'removed';
        // off the list before there was a line: it pauses on the day and says so then
        if (to.kind === 'unread' || (off && !raised) || (raised && s.taxed !== true && off === /^Won’t/.test(raised.headline))) continue;
        const deal = await dealOf(s.site_id, s.deal_id);
        if (!deal) continue;   // a removed deal: its schedule ends on the day instead
        const { who } = await contactOf(s.site_id, deal, to.name);
        const rate = s.taxed === true ? await studioTaxRate(String(s.site_id)) : null;
        if (rate && !rate.ok) continue;   // the next tick says it, with the right total
        const copy = headsUpCopy({ title: s.title, on: s.next_on, amount_cents: Number(s.amount_cents) + (rate?.ok ? taxOn([{ amount_cents: s.amount_cents, taxed: true }], rate.rate) : 0), who, no_rate: !!rate?.ok && !rate.rate, off: off ? `${to.deleted ? `You deleted ${to.name || to.email || 'this customer'}` : `${to.name || to.email || 'Your client'} is off your contact list`}, so it will pause instead. If it should go, ${await back(s.site_id, to, 'it goes out as planned')}` : '' });
        if (raised) {
          const say = { headline: copy.headline.slice(0, 200), body: copy.body.slice(0, 1000) };
          if (raised.headline !== say.headline) await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.invoice_upcoming&period=eq.${encodeURIComponent(period)}&status=eq.active`, { method: 'PATCH', body: JSON.stringify(say) });
          continue;
        }
        // news, not an ask (UPDATE_NOTICE_KINDS); one per date, cleared once it goes, is skipped or changes
        const fresh = await raiseNotice({ siteId: s.site_id, clientId, kind: 'invoice_upcoming', period, headline: copy.headline, body: copy.body, push: false });
        if (fresh) out.heads_up++;
      } catch { /* the send itself never depends on the heads-up */ }
      continue;
    }
    if (!sendDue(s, local) || sends >= limit) continue;
    sends++;
    try {
      const r = await sendRecurringNow(s, { localYmd: local.ymd, clientId });
      if (r.result === 'sent') out.sent++; else if (r.result === 'paused') out.paused++; else if (r.result === 'failed') out.failed++;
    } catch { out.failed++; }
  }
  return out;
}

// ═══ START ═══
export async function handleRecurringStart(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  const { dealEvent } = await salesCode();
  if (!UUID_RE.test(dealId)) return json({ error: 'bad_request' }, 400, cors);
  if (!stripeConfigured()) return json({ error: 'unavailable', message: 'Connect Stripe before setting up a recurring invoice.' }, 503, cors);
  const deal = await dealOf(site.id, dealId);
  if (!deal) return noDeal(deal, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const local = localClock(await zoneOf(site.id), Date.now());
  const v = validateRecurringStart(b, local.ymd);
  if (!v.ok) return json({ error: 'validation', message: v.error }, 422, cors);
  // sales item 279: "Save, start later" keeps it paused (not_started) until the owner starts it, on the
  // client's yes; nothing goes out, whatever its first date. Starting it is Resume (Start on the page).
  const later = b.start === false;
  const no = later ? null : await cantBill(site.id, dealId, 'Add the client’s email to this deal first — each invoice goes to them by email.', 'start', cors);
  if (no) return no;
  // a double-tap must never start two of the same schedule
  const same = await svc(`presence_recurring_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=in.(active,paused)&deleted_at=is.null&select=${COLS}&limit=20`).catch(() => null);
  if (same && !same.ok && tableMissing(same)) return needsUpdate(cors);
  // builder item 839: a schedule that adds tax needs a rate to add
  if (v.value.taxed) { const no = await taxRefusal(site.id, cors); if (no) return no; }
  const twin = mustRows<any>(same, 'the recurring invoices on this deal').find((s) => s.title === v.value.title && Number(s.amount_cents) === v.value.amount_cents && s.every === v.value.every);
  if (twin) return json({ error: 'exists', recurring: twin, message: 'This deal already has that recurring invoice. Change it, or stop it first.' }, 409, cors);
  const id = crypto.randomUUID();
  const ins = await svc('presence_recurring_invoices', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ id, site_id: site.id, deal_id: dealId, title: v.value.title, amount_cents: v.value.amount_cents, currency: 'usd', every: v.value.every,
      anchor_day: v.value.anchor_day, next_on: v.value.first_on, due_days: v.value.due_days, times: v.value.times, ...(v.value.taxed ? { taxed: true } : {}), sent_count: 0, status: later ? 'paused' : 'active', paused_reason: later ? 'not_started' : '',
      created_by: principal.email || principal.userId || '' }) }).catch(() => null);
  if (ins && !ins.ok && tableMissing(ins)) return needsUpdate(cors);
  // sales item 342 (L14 #15c): two quick presses both passed the read above and started two, so the client was
  // billed twice a month. The database now keeps one live schedule of the same title, amount and term (0601)
  if (ins && !ins.ok && (ins.status === 409 || String((ins.json as any)?.code || '') === '23505')) {
    const won = rows(await svc(`presence_recurring_invoices?deal_id=eq.${dealId}&site_id=eq.${site.id}&status=in.(active,paused)&deleted_at=is.null&select=${COLS}&limit=20`)).find((x) => x.title === v.value.title && Number(x.amount_cents) === v.value.amount_cents && x.every === v.value.every);
    return json({ error: 'exists', ...(won ? { recurring: won } : {}), message: 'This deal already has that recurring invoice. Change it, or stop it first.' }, 409, cors);
  }
  // no answer: it may be started all the same (sales item 455), and then it is said to be, and today's goes out
  let s = ins?.ok ? rows(ins)[0] : await loadSchedule(site.id, id).catch(() => { throw new ReadFailed('this recurring invoice', 0, 'We couldn’t tell whether it started. Reload the page and take a look before you press it again.'); });
  if (!s) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  await dealEvent(site.id, dealId, 'recurring_invoice', principal, { detail: { action: later ? 'saved' : 'started', recurring_id: s.id, title: s.title, amount_cents: s.amount_cents, every: s.every, on: s.next_on, times: s.times } });
  if (later) return json({ data: { recurring: s, sent: null, saved: true } }, 201, cors);
  // "If the first date is today, it goes out right away" — whatever the hour
  let sent: SendOutcome | null = null;
  if (s.next_on === local.ymd) {
    sent = await sendRecurringNow(s, { localYmd: local.ymd, clientId: site.client_id || null }).catch((): SendOutcome => ({ result: 'failed' }));   // it is started: the next run sends this one
    s = (await loadSchedule(site.id, s.id).catch(() => null)) || s;
  }
  return json({ data: { recurring: s, sent } }, 201, cors);
}

async function taxRefusal(siteId: string, cors: Record<string, string>): Promise<Response | null> {
  const got = await studioTaxRate(siteId);
  if (!got.ok) return json({ error: 'read_failed', message: 'We couldn’t read your tax rate, so nothing changed. Try again.' }, 502, cors);
  return got.rate ? null : json({ error: 'validation', message: NO_RATE }, 422, cors);
}

// ═══ CHANGE ═══
export async function handleRecurringChange(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  const { dealEvent } = await salesCode();
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const s = await loadSchedule(site.id, id);
  if (!s) return json({ error: 'not_found', message: 'That recurring invoice isn’t here.' }, 404, cors);
  if (s.status === 'stopped' || s.status === 'finished') return json({ error: 'ended', message: 'This recurring invoice has ended — start a new one instead.' }, 409, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const local = localClock(await zoneOf(site.id), Date.now());
  const v = validateRecurringChange(b, s, local.ymd);
  if (!v.ok) return json({ error: 'validation', message: v.error }, 422, cors);
  if (v.value.taxed === true && s.taxed !== true) { const no = await taxRefusal(site.id, cors); if (no) return no; }
  const row = await change(site.id, id, 'status=in.(active,paused)', v.value as Record<string, unknown>);
  if (!row) return json({ error: 'conflict', message: 'This recurring invoice changed while you were editing it — reload and take another look.' }, 409, cors);
  await clearHeadsUp(site.client_id || null, s);   // the heads-up said the old name, amount or date
  await dealEvent(site.id, s.deal_id, 'recurring_invoice', principal, { detail: { action: 'changed', recurring_id: id, title: row.title, amount_cents: row.amount_cents, ...(v.value.next_on ? { on: row.next_on } : {}) } });
  return json({ data: row }, 200, cors);
}

// ═══ PAUSE · RESUME · SKIP THIS ONE · STOP ═══
export async function handleRecurringAction(_req: Request, site: SiteRow, principal: Principal, id: string, action: string, cors: Record<string, string>): Promise<Response> {
  const { dealEvent } = await salesCode();
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const s = await loadSchedule(site.id, id);
  if (!s) return json({ error: 'not_found', message: 'That recurring invoice isn’t here.' }, 404, cors);
  const clientId = site.client_id || null;
  const ended = s.status === 'stopped' || s.status === 'finished';
  const write = (where: string, patch: Record<string, unknown>) => change(site.id, id, where, patch);
  const conflict = () => json({ error: 'conflict', message: 'This recurring invoice changed a moment ago — reload and take another look.' }, 409, cors);
  if (action === 'stop') {
    if (ended) return json({ data: s, already: true }, 200, cors);
    const row = await write('status=in.(active,paused)', { status: 'stopped', next_on: null, paused_reason: '' });
    if (!row) return conflict();
    await clearHeadsUp(clientId, s);
    if (clientId) await clearNoticePrefix(clientId, 'deal_followup', pausePeriodPrefix(s.deal_id, id));
    await dealEvent(site.id, s.deal_id, 'recurring_invoice', principal, { detail: { action: 'stopped', recurring_id: id, title: s.title } });
    return json({ data: row }, 200, cors);
  }
  if (ended) return json({ error: 'ended', message: 'This recurring invoice has ended — start a new one instead.' }, 409, cors);
  if (action === 'pause') {
    if (s.status === 'paused') return json({ data: s, already: true }, 200, cors);
    const row = await write('status=eq.active', { status: 'paused', paused_reason: 'manual' });
    if (!row) return conflict();
    await clearHeadsUp(clientId, s);
    await dealEvent(site.id, s.deal_id, 'recurring_invoice', principal, { detail: { action: 'paused', reason: 'manual', recurring_id: id, title: s.title } });
    return json({ data: row }, 200, cors);
  }
  if (action === 'resume') {
    if (s.status === 'active') return json({ data: s, already: true }, 200, cors);
    // never resume into an instant re-pause: say what's missing instead
    if (!stripeConfigured()) return json({ error: 'unavailable', message: 'Connect Stripe first — then resume it.' }, 503, cors);
    // a deal in Recently deleted: this stays paused and comes back with it. Resumed, it would end on its day
    const deal = await dealOf(site.id, s.deal_id);
    if (!deal) return noDeal(deal, cors);
    const cant = await cantBill(site.id, s.deal_id, 'Add the client’s email to this deal first — then resume it.', s.paused_reason === 'not_started' ? 'start' : 'resume', cors);
    if (cant) return cant;
    // Dec 21 review: taxed, with the rate since taken out of Settings, it would pause on the day and nothing would go out
    if (s.taxed === true) { const no = await taxRefusal(site.id, cors); if (no) return no; }
    const local = localClock(await zoneOf(site.id), Date.now());
    const row = await write('status=eq.paused', { status: 'active', paused_reason: '', resumed_at: nowIso(), next_on: resumeOn(s.next_on, local.ymd) });
    if (!row) return conflict();
    // its line goes altogether, so that the same date can say it again: put away, it held its key, and a second pause that day told nobody
    if (clientId) await svc(`presence_plan_notices?client_id=eq.${clientId}&kind=eq.deal_followup&period=like.${encodeURIComponent(pausePeriodPrefix(s.deal_id, id))}*`, { method: 'DELETE' }).catch(() => {});
    await dealEvent(site.id, s.deal_id, 'recurring_invoice', principal, { detail: { action: s.paused_reason === 'not_started' ? 'started' : 'resumed', recurring_id: id, title: s.title, on: row.next_on } });   // sales item 279: a saved one starts
    return json({ data: row }, 200, cors);
  }
  if (action === 'skip') {
    if (!s.next_on) return conflict();
    const nextOn = nextOccurrence(s.next_on, Number(s.anchor_day), s.every as RecurringEvery);
    const row = await write(`status=in.(active,paused)&next_on=eq.${s.next_on}`, { next_on: nextOn });
    if (!row) return conflict();
    // an invoice made for the skipped date whose pay link never came (Stripe was down) never reached them: it goes too
    await svc(`presence_invoices?recurring_id=eq.${id}&recurring_on=eq.${s.next_on}&site_id=eq.${site.id}&status=eq.open&stripe_url=is.null&deleted_at=is.null`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso() }) }).catch(() => {});
    await clearHeadsUp(clientId, s);
    await dealEvent(site.id, s.deal_id, 'recurring_invoice', principal, { detail: { action: 'skipped', recurring_id: id, title: s.title, on: s.next_on } });
    return json({ data: row, skipped: s.next_on, next_on: nextOn, every: everyLabel(s.every) }, 200, cors);
  }
  return json({ error: 'bad_request' }, 400, cors);
}
