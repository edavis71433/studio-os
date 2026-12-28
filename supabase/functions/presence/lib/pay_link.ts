// ── A fresh pay link for an open invoice (sales item 116, Nov 12 2026 review) ──
// Each invoice's Stripe link takes ONE payment and then switches itself off, and
// reminders, the client's Pay button and the studio's Send all hand out whatever
// link the row holds. Three things used to leave the row with a dead link or none,
// and so with no reminders and no Pay button until someone pressed Send:
//   a bank payment that bounced   the link was used up the moment the payment started
//   a part payment                the link was for the old amount
//   an Undo                       the link was switched off when the invoice was marked paid
// Whoever clears the stored link adds one to link_gen (migration 0188); this makes
// the next link under that number and stores it, so the invoice is payable again
// straight away. Never throws: null means "no link yet", and the next Send, or the
// reminder sweep, tries again under the same number.
import { svc } from './db.ts';
import { stripeConfigured, createServicePaymentLink, deactivatePaymentLink } from '../commerce/stripe.ts';
import { typedNote } from './invoice_note.ts';
import { idFrom } from './one_time_id.ts';
import { clientWorkName, withWork } from './client_words.ts';

export interface PayLinkRow { id: string; site_id: string; deal_id?: unknown; amount_cents: unknown; currency?: unknown; description?: unknown; title?: unknown; link_gen?: unknown }

/** Sales item 438: what Stripe's page says the money is for. The invoice's title, with the work's name as the client knows it
 *  (sales item 273), and never the note a studio typed: that page asked $500 for "Thank you for choosing us". The server's own
 *  words already say it, an older invoice's too once the client's name stands in them (older_words.ts), and an invoice asked
 *  for twice is asked for in the same words. `was` is what it was asked for in before (commerce/stripe.ts says why Stripe
 *  needs it). */
export async function payWords(inv: { site_id?: unknown; deal_id?: unknown; title?: unknown; description?: unknown }): Promise<{ description: string; was?: string }> {
  const kept = String(inv.description || ''), title = String(inv.title || 'Invoice');
  if (kept && !typedNote(inv)) return { description: String((await (await import('./older_words.ts')).asClientReads(String(inv.site_id || ''), inv)).description), was: kept };
  return { description: withWork(title, await clientWorkName(String(inv.site_id || ''), inv.deal_id)), was: kept || title };
}

/** `first`: what has to be written down once Stripe has made the link, before the invoice holds it. */
export async function mintPayLink(inv: PayLinkRow, first?: () => Promise<void>): Promise<string | null> {
  if (!stripeConfigured() || !inv?.id || !inv?.site_id) return null;
  try {
    const link = await createServicePaymentLink({ amountCents: Number(inv.amount_cents), currency: String(inv.currency || 'usd'), ...(await payWords(inv)), invoiceId: String(inv.id), gen: inv.link_gen });
    if (!/^https:\/\//.test(String(link.url))) return null;   // Stripe's links are https; anything else is no link
    if (first) await first();
    // only onto the row it was made for: still open, still without a link, still this amount
    const it = `presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&status=eq.open&amount_cents=eq.${Math.round(Number(inv.amount_cents))}&deleted_at=is.null&select=id`;
    const save = () => svc(`${it}&stripe_url=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stripe_url: link.url, stripe_payment_link_id: link.id }) }).catch(() => null);
    let up = await save();
    if (!up || up.status >= 500) up = await save();   // sales item 479: no answer, so once more. It is saved only where no link is
    if (up?.ok && Array.isArray(up.json) && up.json[0]) return link.url;
    // sales item 479: saved, and only the answer lost, or saved by another run a moment ago? Then the invoice holds this very link
    const held = await svc(`${it}&stripe_payment_link_id=eq.${encodeURIComponent(link.id)}&limit=1`, { headers: { Prefer: 'return=representation' } }).catch(() => null);
    if (held?.ok && Array.isArray(held.json) && held.json[0]) return link.url;
    if (up?.ok) await dropUnheldLink(inv, link.id);
    return null;
  } catch { return null; }
}

/** Sales item 481: the first pay link of an invoice that went out without one, made by the reminder round. When it went out a day
 *  ago or more, the deal's history says so before the invoice holds it, and the days before a reminder and a late fee count from
 *  then (lib/due_moved.ts): they couldn't pay with a card before, and it may be long overdue. Null when Stripe makes none, and then
 *  nothing is written either; throws when the history couldn't be written, and then the invoice doesn't get it yet. */
export async function firstPayLink(inv: PayLinkRow & { first_sent_at?: unknown; purpose?: unknown }, nowMs: number): Promise<string | null> {
  if (!stripeConfigured()) return null;
  if (!inv.deal_id || nowMs - Date.parse(String(inv.first_sent_at)) < 86_400_000) return mintPayLink(inv);
  const id = await idFrom(`firstlink:${inv.id}`);
  const line = JSON.stringify({ id, deal_id: inv.deal_id, site_id: inv.site_id, kind: 'invoice_changed', actor: 'system', actor_kind: 'system', created_at: new Date(nowMs).toISOString(), detail: { invoice_id: inv.id, purpose: String(inv.purpose || ''), changes: [{ field: 'pay_link' }], words: ['it went out without a pay link, and has one now'] } });
  const write = () => svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: line }).catch(() => null);
  let said: boolean | null = null;
  const url = await mintPayLink(inv, async () => {
    let r = await write();
    if (!r || r.status >= 500) r = await write();
    said = !!r?.ok || r?.status === 409;   // 409: it is there already, under this very number
    if (!said) throw new Error('history_not_saved');
  });
  if (said === false) throw new Error('history_not_saved');
  if (!url && said) await svc(`presence_deal_events?id=eq.${id}`, { method: 'DELETE' }).catch(() => null);   // paid or changed meanwhile
  return url;
}

/** Did an email of ours with a Pay button go for this invoice before? One sent with its agreement has none (the button there signs),
 *  and one that went out before it had a link has none either (sales item 481). Null when that couldn't be read. */
export async function emailedLink(inv: { id: string; deal_id?: unknown; link_gen?: unknown }): Promise<boolean | null> {
  if (!inv.deal_id || Number(inv.link_gen) > 0) return true;   // a link that was replaced before has been with them
  const { reminderLine } = await import('./reminder_once.ts');
  const [sent, lines] = await Promise.all([
    svc(`presence_deal_events?deal_id=eq.${inv.deal_id}&kind=eq.invoice_sent&select=detail&limit=1000`).catch(() => null),
    svc(`presence_plan_notices?kind=eq.deal_followup&period=like.${encodeURIComponent(`invremind:${inv.id}`)}*&select=period,body&limit=100`).catch(() => null),
  ]);
  if (!sent?.ok || !Array.isArray(sent.json) || !lines?.ok || !Array.isArray(lines.json)) return null;
  return sent.json.some((e) => String(e.detail?.invoice_id) === inv.id && e.detail.auto !== 'contract_send') || lines.json.some((l) => !!reminderLine(l.period, l.body));
}

/** A link Stripe made (or handed back and we switched on again) that the save then found no place for: switched off, unless
 *  the invoice holds that very link (two runs at once are given the same one). When that can't be read it is left alone. */
export async function dropUnheldLink(inv: { id: unknown; site_id: unknown }, linkId: string): Promise<void> {
  const held = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&stripe_payment_link_id=eq.${encodeURIComponent(linkId)}&select=id&limit=1`).catch(() => null);
  if (held?.ok && Array.isArray(held.json) && !held.json.length) await deactivatePaymentLink(linkId).catch(() => false);
}

/** Sales item 389: Send's own save of the link it just made. Kept only while the invoice is still open for the amount the
 *  link asks for (two Sends at once hold the same link, and both keep it). False: a payment was recorded, or the amount
 *  changed, while Stripe was making it, so the link is switched off and nobody is asked for the old amount. Throws when it
 *  couldn't be saved, as a link that couldn't be made does: the next press gets the same one back from Stripe. */
export async function keepPayLink(inv: { id: unknown; site_id: unknown; amount_cents: unknown; first_sent_at?: unknown }, link: { url: string; id: string }): Promise<boolean> {
  const up = await svc(`presence_invoices?id=eq.${inv.id}&site_id=eq.${inv.site_id}&status=eq.open&deleted_at=is.null&amount_cents=eq.${Math.round(Number(inv.amount_cents))}&or=(stripe_payment_link_id.is.null,stripe_payment_link_id.eq.${encodeURIComponent(link.id)})&select=id`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stripe_url: link.url, stripe_payment_link_id: link.id, ...(inv.first_sent_at ? {} : { updated_at: new Date().toISOString() }) }) });   // the moment, so a run of the job knows a press is at it (sales item 460). Not for one that went out before: Send reads it as sent a moment ago
  if (!up.ok || !Array.isArray(up.json)) throw new Error('link_not_saved');
  if (up.json[0]) return true;
  await deactivatePaymentLink(link.id).catch(() => false);
  return false;
}
export const CHANGED_WHILE_SENDING = 'This invoice changed while it was being sent (a payment was recorded, or its amount changed). Nothing was sent. Refresh to see it, then press Send again.';
/** The other half: whoever takes a link off a row, or closes the invoice, saves only while the row still holds the link it
 *  read. A link saved in between would stay live at the old amount with nobody knowing to switch it off. */
export const sameLink = (inv: { stripe_payment_link_id?: unknown }): string => `&stripe_payment_link_id=${inv.stripe_payment_link_id == null ? 'is.null' : 'eq.' + encodeURIComponent(String(inv.stripe_payment_link_id))}`;

/** The first time an invoice goes to the client, it remembers the day (sales item
 *  118): reminders count from it. A resend never moves it. Best-effort; before
 *  APPLY-0188 the column is missing and this is a no-op. */
export async function stampFirstSent(invoiceId: string, siteId: string, nowIso: string): Promise<boolean> {
  const it = `presence_invoices?id=eq.${invoiceId}&site_id=eq.${siteId}`;
  const save = () => svc(`${it}&first_sent_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ first_sent_at: nowIso }) }).catch(() => null);
  let r = await save();
  if (!r?.ok) {   // once more: without the day its reminders count from the day it was made. Saved and only not heard, it carries this very moment
    r = await save();
    if (r?.ok && Array.isArray(r.json) && !r.json.length) r = await svc(`${it}&first_sent_at=eq.${encodeURIComponent(nowIso)}&select=id&limit=1`).catch(() => null);
  }
  return !!r?.ok && Array.isArray(r.json) && r.json.length > 0;   // did this call write it? (sales item 423: of two that find one that went, one writes the history)
}
/** The day each of these went out, by the deal's history, for the ones whose own day is missing (sales item 475: its save got no
 *  answer): saved on the invoice, and given back by its id. One that isn't in the history went another way, and isn't here. A
 *  read that fails throws. */
export async function daysTheyWent(list: Array<{ id: string; site_id: string; deal_id: string | null }>): Promise<Map<string, string>> {
  const { byIds, ids } = await import('./read_many.ts');
  const said = await byIds('presence_deal_events?kind=eq.invoice_sent&select=id,deal_id,detail,created_at', 'deal_id', ids(list.map((v) => v.deal_id)));
  const out = new Map<string, string>();
  for (const v of list) {
    const day = said.filter((e) => String(e.detail?.invoice_id) === v.id).map((e) => String(e.created_at || '')).filter(Boolean).sort()[0];
    if (day) { out.set(v.id, day); await stampFirstSent(v.id, v.site_id, day); }
  }
  return out;
}
/** The number of the one line "Invoice sent" that an invoice's first email leaves in its deal's history (sales item 536). Whoever
 *  sends it, or finds that it went, writes the line under this number, so it is there once, whoever comes first. */
export const firstLineId = (invoiceId: string): Promise<string> => idFrom(`invoice_sent:${invoiceId}`);
