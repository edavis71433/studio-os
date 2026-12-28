// ── Sales item 260: change what a running retainer charges ─────────────────────────────
// A yearly price rise, or a client moving to a bigger care plan, meant cancelling the retainer
// and asking the client for their card again; some never did, and the retainer quietly ended.
// Now "Change the amount" on a running retainer keeps the same subscription and the same card:
//   - the studio picks the new amount and the day it starts (from tomorrow, within a year);
//   - the client is emailed 30 days before that day, or at once when it is sooner;
//   - on that day a daily step (runRetainerChanges, from the operations tick) changes the
//     subscription's price at Stripe, with nothing charged for the change itself: the next
//     charge on or after that day is the new amount;
//   - the deal keeps a history line, "Was $X, now $Y a month, from Jan 1".
// The change lives on the deal's retainer (presence_deals.retainer jsonb), as every retainer
// fact does: no table. Pure rules and words up top; the impure step below.
import { centsSent, amountSays } from '../lib/amount.ts';
import { svc } from '../lib/db.ts';
import { todayIn } from '../lib/special_dates.ts';
import { askTwice } from '../lib/their_answer.ts';   // sales item 458
import { idFrom } from '../lib/one_time_id.ts';
import { studioZones } from '../lib/studio_clock.ts';
import { updateRetainer } from './retainers.ts';
import type { RetainerState } from './retainers.ts';

/** The client hears this many days before the new amount starts. */
export const AMOUNT_NOTICE_DAYS = 30;
const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A change waiting for its day. `told_at`: the client's email went; `applied_at`: Stripe has the new price. */
export interface RetainerChange {
  amount_cents: number; starts_on: string; asked_at: string; by: string | null;
  told_at?: string | null; applied_at?: string | null; tries?: number; last_error?: string | null;
}
/** One line of the retainer's history. */
export interface RetainerAmountLine { at: string; was_cents: number; now_cents: number; starts_on: string }
export type RetainerWithChange = Partial<RetainerState> & { change?: RetainerChange | null; amount_history?: RetainerAmountLine[] };

/** YYYY-MM-DD plus or minus whole days. Pure. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
}
/** "$1,250" or "$1,250.50". Pure. */
export function dollars(cents: number): string {
  const c = Math.round(Number(cents) || 0);
  const whole = Math.floor(Math.abs(c) / 100), part = Math.abs(c) % 100;
  return `${c < 0 ? '-' : ''}$${String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${part ? '.' + String(part).padStart(2, '0') : ''}`;
}
/** "January 1" (with the year when it isn't `today`'s), for a YYYY-MM-DD day. Pure. */
export function dayWords(day: string, today?: string): string {
  const t = Date.parse(String(day).slice(0, 10) + 'T12:00:00Z');
  if (!Number.isFinite(t)) return String(day);
  const sameYear = today && String(today).slice(0, 4) === String(day).slice(0, 4);
  return new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

/** Why this change can't be made, in a sentence, or null when it can. `today` is YYYY-MM-DD. Pure. */
export function changeProblem(r: RetainerWithChange | null | undefined, amountCents: unknown, startsOn: unknown, today: string): string | null {
  if (!r || r.status !== 'active' || !r.stripe_subscription_id) return 'Only a running retainer’s amount can be changed.';
  const n = centsSent(amountCents, 10_000_000);
  if (n === undefined) return amountSays(10_000_000);   // builder item 996
  if (n === null || n < 100) return 'Type the new amount, from $1 to $100,000.';
  if (n === Number(r.amount_cents)) return `It’s already ${dollars(n)}.`;
  const d = String(startsOn ?? '').trim();
  if (!DATE_RE.test(d) || !Number.isFinite(Date.parse(d + 'T00:00:00Z'))) return 'Pick the day the new amount starts.';
  if (d <= today) return 'Pick a day from tomorrow on.';
  if (d > addDays(today, 365)) return 'Pick a day within a year.';
  return null;
}

/** The day the client is told: 30 days before it starts. Pure. */
export function tellOn(startsOn: string): string { return addDays(startsOn, -AMOUNT_NOTICE_DAYS); }

/** What the daily step does today for a change, if anything: tell the client first (also when the
 *  day has come and they haven't heard), then change Stripe on the day. Pure. */
export function changeStep(c: RetainerChange | null | undefined, today: string): 'tell' | 'apply' | null {
  if (!c || c.applied_at) return null;
  if (!c.told_at) return today >= tellOn(c.starts_on) ? 'tell' : null;
  return today >= c.starts_on ? 'apply' : null;
}

/** The history line's words: "Was $300, now $350 a month, from January 1". Pure. */
export function historyWords(l: RetainerAmountLine, interval: string, today?: string): string {
  return `Was ${dollars(l.was_cents)}, now ${dollars(l.now_cents)} a ${interval === 'year' ? 'year' : 'month'}, from ${dayWords(l.starts_on, today)}`;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
/** The client's email, in plain words: the new amount, the day, what it was, and that nothing
 *  needs doing. Pure. */
export function changeEmail(p: { first: string; studio: string; title: string; was_cents: number; now_cents: number; interval: string; starts_on: string; today?: string }): { subject: string; html: string } {
  const per = p.interval === 'year' ? 'year' : 'month';
  const when = dayWords(p.starts_on, p.today);
  return {
    subject: `Your ${p.title ? p.title + ' ' : ''}retainer is ${dollars(p.now_cents)} a ${per} from ${when}`,
    html: `<p>${p.first ? `Hi ${esc(p.first)},` : 'Hello,'}</p>`
      + `<p>From <strong>${esc(when)}</strong>, your retainer with ${esc(p.studio)}${p.title ? ` for <strong>${esc(p.title)}</strong>` : ''} is <strong>${esc(dollars(p.now_cents))} a ${per}</strong>. It was ${esc(dollars(p.was_cents))} a ${per}.</p>`
      + `<p>There’s nothing for you to do: the same card pays it, and the first charge at the new amount is the first one on or after ${esc(when)}.</p>`
      + '<p>If you have a question about it, just reply to this email.</p>',
  };
}

// ═══ the daily step ═══

const rowsOf = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);

export interface ChangeDeps {
  tell?: (deal: any, r: RetainerWithChange, c: RetainerChange, today: string) => Promise<boolean>;
  apply?: (r: RetainerWithChange, c: RetainerChange, dealId: string) => Promise<{ ok: boolean; error?: string }>;
}

/** The client's email, from the studio, in its name. True when it went (or waits in the outbox to go). */
export async function tellClient(deal: any, r: RetainerWithChange, c: RetainerChange, today: string): Promise<boolean> {
  const { sendEmail } = await import('./account.ts');
  const { loadEmailBrand } = await import('../lib/email_brand.ts');
  const contact = deal.contact_id ? rowsOf(await askTwice(`presence_contacts?id=eq.${deal.contact_id}&site_id=eq.${deal.site_id}&select=name,email&limit=1`))[0] : null;
  const to = String(contact?.email || '').trim();
  if (!to) return false;
  const brand = await loadEmailBrand(deal.site_id).catch(() => undefined);
  if (brand?.unread) return false;   // never in the name Studio OS because a question got lost: tried again
  // L15 #6: the client's name for the work (sales item 273), never the deal's title, the studio's own label
  const { clientWorkName } = await import('../lib/client_words.ts');
  const work = await clientWorkName(String(deal.site_id), deal.id).catch(() => '');
  const m = changeEmail({ first: String(contact?.name || '').trim().split(/\s+/)[0] || '', studio: brand?.name || 'your studio', title: work, was_cents: Number(r.amount_cents) || 0, now_cents: c.amount_cents, interval: String(r.interval || 'month'), starts_on: c.starts_on, today });
  // a change to what someone pays always arrives (critical), and its replies come to the studio's Inbox. One time only (sales
  // item 458): when "told" couldn't be written down, the next day's step sent the same email again
  return await sendEmail(to, m.subject, m.html, brand, { critical: true, asBusiness: true, siteId: deal.site_id, keep: 'money', once: await idFrom(`retainer-change:${deal.id}:${c.asked_at || ''}:${c.starts_on}:${c.amount_cents}`) });
}

/** Stripe's subscription takes the new price; nothing is charged for the change itself. */
async function applyAtStripe(r: RetainerWithChange, c: RetainerChange, dealId: string): Promise<{ ok: boolean; error?: string }> {
  const { changeSubscriptionPrice } = await import('./stripe.ts');
  return await changeSubscriptionPrice(String(r.stripe_subscription_id), { amountCents: c.amount_cents, interval: r.interval === 'year' ? 'year' : 'month', idem: `retainer-amount:${dealId}:${c.starts_on}:${c.amount_cents}` });
}

/** The same change: what was asked for, and when. A change taken back or replaced while the
 *  client was being told is not this one. Pure. */
export function sameChange(a: RetainerChange | null | undefined, b: RetainerChange | null | undefined): boolean {
  return !!a && !!b && a.starts_on === b.starts_on && Number(a.amount_cents) === Number(b.amount_cents) && String(a.asked_at || '') === String(b.asked_at || '');
}

/** Sales item 260: each running retainer with a change waiting: tell the client when its day comes,
 *  and change Stripe's price on the day it starts. A failure is tried again the next day and kept
 *  on the change (`last_error`), so the deal can say so.
 *  Dec 13 2026 review, L03 #10: "the day" is the studio's own day (lib/special_dates.ts todayIn).
 *  On the UTC day the new price reached Stripe at 4 PM Pacific the day before the day the client
 *  was promised, so an evening charge was already at the new amount. And what the step did is
 *  written onto the retainer as the deal holds it now: when the deal was saved while the client
 *  was emailed, the "told" mark used to be dropped, and the client was emailed again the next day. */
export async function runRetainerChanges(nowIso = new Date().toISOString(), deps: ChangeDeps = {}): Promise<{ told: number; applied: number; failed: number; failures?: number }> {
  // only retainers with a change waiting (usually none), not every running retainer every run
  const q = await svc(`presence_deals?deleted_at=is.null&retainer->>status=eq.active&retainer->>change=not.is.null&select=id,site_id,title,contact_id,retainer,updated_at&limit=500`);
  if (!q.ok) return { told: 0, applied: 0, failed: 0, ...(q.status !== 400 && q.status !== 404 ? { failures: 1 } : {}) };   // sales item 458: unread is tried again today
  const deals = rowsOf(q);
  const zones = await studioZones(deals.map((d) => String(d.site_id || '')));
  let told = 0, applied = 0, failed = 0;
  for (const deal of deals) {
    const today = todayIn(nowIso, zones.get(String(deal.site_id)) || '');
    const r = deal.retainer as RetainerWithChange;
    const c = r?.change;
    const step = changeStep(c, today);
    if (!c || !step) continue;
    // what happened, as a change to the retainer: applied to whatever the deal holds when it is written
    let finish: (cur: RetainerWithChange) => RetainerWithChange | null;
    if (step === 'tell') {
      const ok = await (deps.tell || tellClient)(deal, r, c, today).catch(() => false);
      // no address to tell, or the email didn't go: try again tomorrow (the change still starts on its day once told)
      if (!ok) failed++; else told++;
      finish = (cur) => sameChange(cur?.change, c) ? { ...cur, change: ok ? { ...cur.change!, told_at: nowIso, last_error: null } : { ...cur.change!, tries: (cur.change!.tries || 0) + 1, last_error: 'The email to the client didn’t go out.' } } : null;
    } else {
      const res = await (deps.apply || applyAtStripe)(r, c, deal.id).catch((e) => ({ ok: false, error: String((e as Error)?.message || e) }));
      if (!res.ok) {
        failed++;
        finish = (cur) => sameChange(cur?.change, c) ? { ...cur, change: { ...cur.change!, tries: (cur.change!.tries || 0) + 1, last_error: `Stripe didn’t take the new amount: ${String(res.error || 'no answer').slice(0, 160)}` } } : null;
      } else {
        applied++;
        // Stripe has the new price now, whatever happened to the deal meanwhile: the deal says so
        finish = (cur) => {
          if (!cur || typeof cur !== 'object') return null;
          const line: RetainerAmountLine = { at: nowIso, was_cents: Number(r.amount_cents) || 0, now_cents: c.amount_cents, starts_on: c.starts_on };   // the price before the change (a webhook may have written the new one first)
          return { ...cur, amount_cents: c.amount_cents, change: sameChange(cur.change, c) ? null : (cur.change ?? null), amount_history: [...(cur.amount_history || []), line].slice(-24), updated_at: nowIso };
        };
      }
    }
    // only while the deal is as it was read; if it was saved meanwhile (the studio, or a Stripe
    // message), read it again and put the outcome on what is there now. A write that fails is done
    // again tomorrow, and Stripe's own key keeps a repeat from changing the price twice.
    // (a change taken back or replaced while this ran gets nothing recorded on it)
    await updateRetainer(String(deal.id), String(deal.site_id), (cur) => finish(cur as RetainerWithChange) as Record<string, unknown> | null, { retainer: r, updated_at: deal.updated_at });
  }
  return { told, applied, failed };
}
