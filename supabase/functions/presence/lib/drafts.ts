// ── Drafts for your OK: the rules and the words (sales item 210, Dec 21 2026) ─────────
// Follow-ups already written, waiting for the studio's yes: a proposal about to run out, an
// overdue invoice, and an enquiry that went quiet. Nothing here sends. Each case answers a
// draft, or why there isn't one, and the same rule decides Home's count, the list, and the
// check made just before an email goes (routes/drafts.ts reads the records and asks here).
//
// The numbers, chosen here:
//   an invoice   once it is late by the studio's own "days after the due date" (Settings,
//                Automations: 2 unless changed). One with no due date counts as due a week after
//                it went out, as the automatic reminders count it. Then 7 days after any reminder,
//                or after it was sent again or changed (a Resend by hand leaves only that mark).
//                A deposit the app made as an agreement went out is seen once they've signed: before
//                that it isn't asked for, and its days count from the signing. One the studio asked for
//                by hand went to them in an email of its own, so no agreement holds it.
//   a proposal   in its last 7 days, the same week the automatic note uses. Not on a deal marked Won,
//                unless they accepted another one on it: then this one is new work.
//   an enquiry   as many days with no reply on record as the studio chose for its first follow-up (Settings,
//                Automations: 3 unless changed), whether or not the app sends those by itself. After the
//                studio's own reply, 5 days, or that first day when it is later. Never more than 30 days
//                after the last word or 60 after they wrote. One drafted follow-up each, ever. Not once the
//                studio logged a call, an email or a meeting with them, or answered them anywhere else, nor
//                once they wrote or booked from any address the studio holds as theirs. Someone with a deal
//                or a customer record is followed up from there; a customer deleted, or a deal lost, before
//                they wrote says nothing of a new enquiry, and a deal closed as Not a fit since is the
//                studio's answer to it.
//   a person     one message at a time, and 2 days between two about different things, unless the first is
//                settled since: paid, decided or closed.
//   Skip         14 days, or sooner when the amount, the date or the conversation changes: the
//                key carries them, so a changed case has a new key and comes back by itself.
//
// What it never does: state something the record doesn't hold. It doesn't tell a customer they
// were reminded before, that nobody answered them (the studio may have phoned), or that a late
// fee was agreed. And it doesn't tell the studio that an email went when the record can't show it:
// an enquiry's automatic follow-up, and the note that a proposal has a week left, keep the same line
// when the email service refused them, so of those it says only that they ran. Pure: no database, no network, no clock.
import { localClock, RECURRING_DEFAULT_TZ } from './recurring_invoices.ts';
import { wallToUtc } from './zoned_time.ts';
import { invoiceNo } from './invoice_no.ts';
import { greetingName } from './customer_names.ts';
import { followupPlan, FOLLOWUP_DEFAULT_DAYS, FOLLOWUP_STOP_STATUSES, QUOTE_EXPIRY_LEAD_DAYS, type FollowupSettings } from './follow_ups.ts';

export const REMIND_GAP_DAYS = 7;          // between two reminders about one invoice
export const JUST_SENT_DAYS = 2;           // an invoice that only just went out isn't chased, however late its date
export const FEE_SOON_DAYS = 2;            // the app's own late fee email this close is the next word on it (it changes the pay link)
export const UNDATED_DUE_DAYS = 7;         // an invoice with no due date: due a week after it went (commerce/lifecycle.ts)
export const PROPOSAL_GAP_DAYS = 3;        // after the automatic "Still there for you" note about it
export const PROPOSAL_AUTO_UNTIL_DAYS = 21;   // that note goes 3 to 21 days after the proposal went
export const QUIET_AFTER_REPLY_DAYS = 5;
export const QUIET_UNTIL_DAYS = 30;
export const QUIET_WROTE_DAYS = 60;
export const PERSON_GAP_DAYS = 2;
export const SKIP_DAYS = 14;
export const TOUCH_DAYS = 14;              // an email, call or meeting logged this lately is said beside the draft
const DAY_MS = 86_400_000;

export type DraftKind = 'proposal' | 'invoice' | 'enquiry';
export const DRAFT_KINDS: readonly DraftKind[] = ['proposal', 'invoice', 'enquiry'];   // the order they're listed in: a proposal has an end date

/** Why a case has no draft. The ones in LISTED are said on the list; the rest are simply not due, or finished. */
export type StopWhy =
  | 'gone' | 'paid' | 'settling' | 'voided' | 'unsent' | 'unsigned' | 'agreement_off' | 'no_link' | 'not_due'   // an invoice's own state
  | 'accepted' | 'declined' | 'withdrawn' | 'replaced' | 'expired' | 'not_soon' | 'closed' | 'won'      // a proposal's
  | 'answered' | 'in_touch' | 'wrote_back' | 'booked' | 'made_deal' | 'customer' | 'marked' | 'not_quiet' | 'too_old' | 'unchecked' | 'yourself'   // an enquiry's
  | 'example' | 'deleted' | 'removed' | 'archived' | 'trashed'                                          // whose it is
  | 'left'                                                                                             // their work with the studio has ended
  | 'says_paid' | 'paid_part' | 'disputed' | 'returned' | 'returned_deal'                              // money talks going on
  | 'no_email' | 'opt_out' | 'bounce' | 'complaint' | 'off'                                             // don't write to them
  | 'auto_next' | 'auto_went' | 'auto_ran' | 'fee_next' | 'had_one' | 'lately' | 'sent_again' | 'twice'              // never the same nudge twice
  | 'person_waiting' | 'person_lately' | 'skipped';
export const LISTED: ReadonlySet<StopWhy> = new Set<StopWhy>(['unsigned', 'agreement_off', 'won', 'removed', 'archived', 'trashed', 'left', 'says_paid', 'paid_part', 'disputed', 'returned', 'returned_deal', 'no_email', 'opt_out', 'bounce', 'complaint', 'off',
  'customer', 'unchecked', 'auto_next', 'auto_went', 'auto_ran', 'fee_next', 'had_one', 'lately', 'sent_again', 'twice', 'person_waiting', 'person_lately', 'skipped']);
export interface Stop { why: StopWhy; at?: string | null; until?: string | null; unsure?: boolean; auto?: boolean; says?: Nudge['says'] }
/** An email about it, and when. `unsure`: the record doesn't say that the email service took it, so it may not have gone.
 *  `auto`: one of the app's own notes, and `says` what its line on the ledger says became of it (goes_by_itself.ts claimSays):
 *  one that never reached them is no email they had. */
export interface Nudge { at: string; unsure?: boolean; auto?: boolean; says?: 'ran' | 'maybe' | 'missed' }

export interface Draft {
  key: string; kind: DraftKind; id: string;
  to: { name: string; email: string };
  why: string;               // why it is here today
  subject: string;
  body: string;              // the words, as plain text: what Edit opens
  button: string | null;     // the button's words, as the email shows it
  link: string | null;       // the line under the button
  quote: string | null;      // what they wrote, under the words
  href: string;              // their record
  ready_at: string;          // when it became ready, so Home's snoozed row wakes on a newer one
  undated?: true;            // an invoice with no due date: unpaid, and never called overdue, as Home and a deal's next step have it
}
/** The newest email, call or meeting the studio logged on the deal. `unsure`: an email the email service gave no clear answer about. */
export interface Touch { kind: 'email' | 'call' | 'meeting'; at: string; unsure?: boolean }
/** One case, looked at: its draft, or what stops it. `nudged` is the last nudge about it, so two about
 *  different things keep their distance for one person. */
export interface Found { kind: DraftKind; id: string; who: string; what: string; email: string; href: string; nudged?: Nudge | null; draft?: Draft; stop?: Stop; key?: string }

/** The studio's day, and the moment, that every case is judged on. */
export interface Day { nowMs: number; tz: string | null }
/** Who it would go to. `stopped` is the do-not-send list's word on the address. */
/** `gone`: 'deleted' with the customer they were; 'removed' only from the contact list, which leaves what they owe where it is. */
export interface Person { name: string; email: string; gone: 'deleted' | 'removed' | 'archived' | 'trashed' | 'example' | null; disputed: boolean; stopped: 'opt_out' | 'bounce' | 'complaint' | null }

// ── small things ──────────────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v: unknown, max = 140) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const msOf = (v: unknown): number | null => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : null; };
const cents = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : 0; };
export const usd = (c: unknown) => '$' + (cents(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The studio's calendar day for a moment; a plain date is already one. '' when it can't be read. */
export function dayOf(v: unknown, tz: string | null): string {
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = msOf(s);
  return t === null ? '' : localClock(tz, t).ymd;
}
const dayNo = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / DAY_MS;
const daysFrom = (a: string, b: string) => Math.round(dayNo(b) - dayNo(a));
const todayOf = (day: Day) => localClock(day.tz, day.nowMs).ymd;
const plusDays = (ymd: string, n: number) => new Date((dayNo(ymd) + n) * DAY_MS).toISOString().slice(0, 10);
/** "December 8", with its year when that isn't this one. */
export function dayWords(ymd: string, todayYmd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}${m[1] !== todayYmd.slice(0, 4) ? `, ${m[1]}` : ''}` : '';
}
const agoWords = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
const inWords = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const iso = (ms: number) => new Date(ms).toISOString();
const latest = (list: Array<Nudge | null>): Nudge | null => list.filter((n): n is Nudge => !!n?.at).sort((a, b) => a.at.localeCompare(b.at)).pop() || null;
/** The newest that reached them, or may have. */
const latestHad = (list: Array<Nudge | null>): Nudge | null => latest(list.filter((n) => n?.says !== 'missed'));
/** The moment the studio's day begins. */
const startOf = (ymd: string, day: Day) => iso(wallToUtc(dayNo(ymd) * DAY_MS, day.tz || RECURRING_DEFAULT_TZ));
/** " You emailed them December 19.", when that is lately and isn't the reminder already named. */
function touchWords(t: Touch | null, today: string, day: Day, not: string): string {
  const on = t ? dayOf(t.at, day.tz) : '', n = on ? daysFrom(on, today) : -1;
  if (!t || n < 0 || n > TOUCH_DAYS || on === not) return '';
  return ` You ${t.kind === 'call' ? 'called' : t.kind === 'meeting' ? 'met with' : 'emailed'} them ${n === 0 ? 'today' : n === 1 ? 'yesterday' : dayWords(on, today)}${t.unsure ? ', if it arrived' : ''}.`;
}
/** "Hi Ana," by the name on file, or "Hi," when there is none to greet them by. */
const hello = (name: string) => { const first = greetingName({ person_name: name }); return first ? `Hi ${first},` : 'Hi,'; };
const signed = (paras: string[], business: string) => [...paras, business ? `Thank you,\n${business}` : 'Thank you,'].join('\n\n');

/** What stops any message to this person, whatever it is about: first who they are, then the do-not-send list. */
function personStop(p: Person): Stop | null {
  if (p.gone) return { why: p.gone };
  if (!EMAIL_RE.test(p.email)) return { why: 'no_email' };
  if (p.stopped) return { why: p.stopped };
  return p.disputed ? { why: 'disputed' } : null;
}

// ── an overdue invoice ────────────────────────────────────────────────────────────────
export interface InvoiceFacts {
  id: string; deal_id?: string | null; number?: unknown; title?: unknown; purpose?: unknown; amount_cents?: unknown; status?: unknown; deleted_at?: unknown;
  due_date?: unknown; updated_at?: unknown; first_sent_at?: unknown; stripe_url?: unknown; processing_since?: unknown; payment_for?: unknown; late_fee_cents?: unknown;
}
export interface InvoiceContext {
  /** the ledger's rows for it that reached them: the leg ('before', 'due', 'after', 'again', 'now:<day>', 'latefee', or
   *  '' for the old once-ever one) and when. `claimed` also holds the ones that found nobody to email: they still
   *  hold their leg, so the automatic reminder won't go again. */
  reminders: Array<Nudge & { leg: string }>;
  claimed: string[];
  parts_cents: number;           // paid toward it already
  part_paid_at: string | null;   // when the newest of those landed
  returned: 'this' | 'deal' | null;   // money went back on it or on a part of it, or lately on something else of the same deal
  says_paid: boolean;            // the client told us they paid another way, and it still pauses the reminders
  fee_on: string | null;         // the day the app adds its late fee and emails them, when that is today or in the next days
  /** the agreement a deposit came with: `waits` while they haven't signed it ('signing') or when it isn't out with them
   *  any more ('off'), and the day they signed. */
  agreement: { waits: 'signing' | 'off' | null; signed_at: string | null };
  touch: Touch | null;
}
export interface InvoiceAuto { on: boolean; after_days: number; again: boolean }

/** How late an invoice is on the studio's day: its due day, or a week after it went out. `signed` is the day they
 *  signed the agreement it came with, when that was later: they saw it then. Null when it never went. Pure. */
export function lateness(inv: InvoiceFacts, day: Day, signedAt: string | null = null): { due: string; dated: boolean; sent: string; signed: string; days: number } | null {
  const today = todayOf(day);
  const sent = dayOf(inv.first_sent_at, day.tz), signedOn = signedAt ? dayOf(signedAt, day.tz) : '';
  const explicit = /^(\d{4}-\d{2}-\d{2})/.exec(String(inv.due_date ?? ''))?.[1] ?? '';
  if (!sent) return null;
  const signed = signedOn > sent ? signedOn : '';
  const due = explicit || plusDays(signed || sent, UNDATED_DUE_DAYS);
  return { due, dated: !!explicit, sent, signed, days: daysFrom(due, today) };
}
/** The invoice's own state, before anything else is read: null when it is late enough to ask about. Pure. */
export function invoiceState(inv: InvoiceFacts, day: Day, afterDays: number): Stop | null {
  if (inv.deleted_at || inv.payment_for) return { why: 'gone' };
  const s = String(inv.status || 'open');
  if (s === 'paid') return { why: 'paid' };
  if (s !== 'open') return { why: 'voided' };
  if (inv.processing_since) return { why: 'settling' };
  // never by its pay link: recording part of an invoice nobody sent gives it one (sales item 376)
  if (!inv.first_sent_at) return { why: 'unsent' };
  if (!/^https:\/\//.test(String(inv.stripe_url || ''))) return { why: 'no_link' };
  const l = lateness(inv, day);
  return !l || l.days < Math.max(1, afterDays) ? { why: 'not_due' } : null;
}
export function invoiceCase(inv: InvoiceFacts, x: InvoiceContext, p: Person, business: string, auto: InvoiceAuto, day: Day): Found {
  const today = todayOf(day), no = invoiceNo(inv.number), amount = usd(inv.amount_cents);
  const last = latest(x.reminders);
  const base = { kind: 'invoice' as const, id: String(inv.id), who: p.name || p.email || 'A customer', email: p.email, what: `invoice${no ? ` ${no}` : ''} for ${amount}`,
    href: inv.deal_id ? `/crm.html?deal=${encodeURIComponent(String(inv.deal_id))}&tab=billing` : '/invoices.html', nudged: last };
  const stop = (s: Stop): Found => ({ ...base, stop: s });
  const own = invoiceState(inv, day, auto.after_days);
  if (own) return stop(own);
  const l = lateness(inv, day, x.agreement.signed_at)!;
  const who = personStop(p);
  if (who) return stop(who);
  if (x.agreement.waits) return stop({ why: x.agreement.waits === 'off' ? 'agreement_off' : 'unsigned' });
  if (l.days < Math.max(1, auto.after_days)) return stop({ why: 'not_due' });
  if (x.says_paid) return stop({ why: 'says_paid' });
  if (x.returned) return stop({ why: x.returned === 'this' ? 'returned' : 'returned_deal' });
  // the automatic reminders: while one is still to go, it goes by itself and nothing is drafted
  const has = (leg: string) => x.claimed.includes(leg);
  if (auto.on && ((!has('after') && !has('')) || (auto.again && !has('again')))) return stop({ why: 'auto_next' });
  if (x.fee_on) return stop({ why: 'fee_next', until: x.fee_on });
  const lastDay = last ? dayOf(last.at, day.tz) : '';
  if (lastDay && daysFrom(lastDay, today) < REMIND_GAP_DAYS) return stop({ why: 'lately', at: lastDay, until: plusDays(lastDay, REMIND_GAP_DAYS), unsure: last?.unsure });
  const partDay = x.part_paid_at ? dayOf(x.part_paid_at, day.tz) : '';
  if (partDay && daysFrom(partDay, today) < REMIND_GAP_DAYS) return stop({ why: 'paid_part', at: partDay, until: plusDays(partDay, REMIND_GAP_DAYS) });
  // sent again, or changed: the row's own mark, which its first send sets too (that one waits two days)
  if (daysFrom(l.signed || l.sent, today) < JUST_SENT_DAYS) return stop({ why: 'not_due' });
  const touched = dayOf(inv.updated_at, day.tz);
  const again = touched > l.sent ? touched : '';
  if (again && daysFrom(again, today) < REMIND_GAP_DAYS) return stop({ why: 'sent_again', at: again, until: plusDays(again, REMIND_GAP_DAYS) });

  const title = text(inv.title), plain = !title || /^(invoice|deposit)$/i.test(title), named = plain ? '' : ` (${title})`;
  const what = `${inv.purpose === 'deposit' ? 'deposit invoice' : 'invoice'}${no ? ` ${no}` : ''}`;
  const due = dayWords(l.due, today), sent = dayWords(l.sent, today), signedOn = l.signed ? dayWords(l.signed, today) : '';
  // said only while none of it is paid: after that, nobody can say how much of what is left is the fee
  const fee = cents(inv.late_fee_cents) > 0 ? ` That includes a late fee of ${usd(inv.late_fee_cents)}.` : '';
  const line = x.parts_cents > 0
    ? `There’s ${amount} left to pay on your ${what}${named}. ${l.dated ? `It was due on ${due}, and it’s` : signedOn ? `Our agreement was signed on ${signedOn}, and the rest is` : `We sent it on ${sent}, and it’s`} still open on our side.`
    : l.dated ? `Your ${what} for ${amount}${named} was due on ${due}, and it’s still open on our side.${fee}`
    : signedOn ? `Our agreement was signed on ${signedOn}, and your ${what} for ${amount}${named} is still open on our side.${fee}`
    : `We sent your ${what} for ${amount}${named} on ${sent}, and it’s still open on our side.${fee}`;
  const key = `draft:invoice:${inv.id}:${l.due}:${cents(inv.amount_cents)}`;
  const ready = [plusDays(l.due, Math.max(1, auto.after_days)), ...[lastDay, partDay, again].filter(Boolean).map((d) => plusDays(d, REMIND_GAP_DAYS))].sort().pop()!;
  return { ...base, key, draft: {
    key, kind: 'invoice', id: String(inv.id), to: { name: p.name, email: p.email },
    why: `${l.dated ? `Due ${due}, ${agoWords(l.days)}` : signedOn ? `Signed ${signedOn}, with no due date on this` : `Sent ${sent}, with no due date`}. ${lastDay ? `Last reminder ${dayWords(lastDay, today)}${last?.unsure ? ', if it arrived' : ''}` : 'No reminder on record'}.${touchWords(x.touch, today, day, lastDay)}`,
    subject: `A gentle reminder: ${plain ? `your ${what}` : title} (${amount})`,
    body: signed([hello(p.name), line,
      'The button below opens a secure page where you can pay it. If you’ve already paid another way, or something is holding it up, just reply to this email and we’ll sort it out.'], business),
    button: `Pay ${amount} securely`, link: 'View the invoice', quote: null, href: base.href,
    ready_at: startOf(ready, day), ...(l.dated ? {} : { undated: true as const }),
  } };
}

// ── a proposal about to run out ───────────────────────────────────────────────────────
export interface ProposalFacts { id: string; deal_id?: string | null; title?: unknown; status?: unknown; deleted_at?: unknown; sent_at?: unknown; expires_at?: unknown; first_viewed_at?: unknown }
export interface ProposalContext {
  replaced: boolean;             // a newer version, a newer one or an accepted one took its place (documents_list.ts replacedBy)
  deal: 'open' | 'lost' | 'won' | 'gone';   // won: marked Won with none of its proposals accepted, so they may have said yes some other way
  reminded: { count: number; at: string | null; next_at: string | null; may: boolean };   // Remind by hand: twice at most, a week apart
  touch: Touch | null;
  auto_note: { spent: boolean; at: string | null };   // the automatic "Still there for you": its one go is used, and when it ran for them
  expiry: Nudge | null;          // the note that it runs out soon, automatic or drafted here
  last_day: string | null;       // their last day with the studio, when they are leaving (routes/customer_ending.ts)
}
export function proposalState(d: ProposalFacts, x: Pick<ProposalContext, 'replaced' | 'deal'>, day: Day): Stop | null {
  if (d.deleted_at || x.deal === 'gone') return { why: 'gone' };
  const s = String(d.status || '');
  if (s === 'accepted') return { why: 'accepted' };
  if (s === 'declined') return { why: 'declined' };
  if (s !== 'sent') return { why: 'withdrawn' };
  if (x.replaced) return { why: 'replaced' };
  if (x.deal === 'lost') return { why: 'closed' };
  if (x.deal === 'won') return { why: 'won' };
  const until = msOf(d.expires_at);
  if (until === null) return { why: 'not_soon' };
  if (until <= day.nowMs) return { why: 'expired' };
  return until - day.nowMs > QUOTE_EXPIRY_LEAD_DAYS * DAY_MS ? { why: 'not_soon' } : null;
}
export function proposalCase(d: ProposalFacts, x: ProposalContext, p: Person, business: string, autoOn: boolean, day: Day): Found {
  const today = todayOf(day), title = text(d.title);
  const base = { kind: 'proposal' as const, id: String(d.id), who: p.name || p.email || 'A customer', email: p.email, what: title ? `proposal “${title}”` : 'proposal',
    href: d.deal_id ? `/crm.html?deal=${encodeURIComponent(String(d.deal_id))}` : '/documents.html',
    // a draft sent here moves the hand count on too, a moment after its own mark, so that moment is no surer than the mark
    nudged: latestHad([x.expiry, x.auto_note.at ? { at: x.auto_note.at, unsure: true } : null, x.reminded.at ? { at: x.reminded.at, unsure: !x.expiry?.auto && x.expiry?.unsure } : null]) };
  const stop = (s: Stop): Found => ({ ...base, stop: s });
  const own = proposalState(d, x, day);
  if (own) return stop(own);
  const who = personStop(p), last = x.last_day;
  if (who) return stop(who);
  if (x.expiry) return stop({ why: x.expiry.auto ? 'auto_ran' : 'had_one', at: dayOf(x.expiry.at, day.tz), unsure: x.expiry.unsure, says: x.expiry.says });
  if (autoOn) return stop({ why: 'auto_next' });
  const sentMs = msOf(d.sent_at);
  // the always-on "Still there for you" note: while it can still go, it goes first
  if (!x.auto_note.spent && x.reminded.count === 0 && sentMs !== null && day.nowMs - sentMs < PROPOSAL_AUTO_UNTIL_DAYS * DAY_MS) return stop({ why: 'auto_next' });
  if (last && last < today) return stop({ why: 'left', at: last });
  const autoDay = x.auto_note.at ? dayOf(x.auto_note.at, day.tz) : '';
  if (autoDay && daysFrom(autoDay, today) < PROPOSAL_GAP_DAYS) return stop({ why: 'lately', at: autoDay, until: plusDays(autoDay, PROPOSAL_GAP_DAYS), auto: true });
  if (!x.reminded.may) return stop(x.reminded.next_at ? { why: 'lately', at: dayOf(x.reminded.at, day.tz), until: dayOf(x.reminded.next_at, day.tz) } : { why: 'twice' });

  const until = dayOf(d.expires_at, day.tz), left = daysFrom(today, until), untilWords = dayWords(until, today), sent = dayOf(d.sent_at, day.tz);
  const called = title ? `our proposal, “${title}”,` : 'our proposal';
  const key = `draft:proposal:${d.id}:${until}`;
  return { ...base, key, draft: {
    key, kind: 'proposal', id: String(d.id), to: { name: p.name, email: p.email },
    why: `${left <= 0 ? 'Runs out today' : `Runs out ${untilWords}, ${inWords(left)}`}. ${d.first_viewed_at ? 'It’s been opened' : 'It hasn’t been opened yet'}.${touchWords(x.touch, today, day, '')}${last ? ` ${last === today ? 'Today is their last day with you' : `Their last day with you is ${dayWords(last, today)}`}.` : ''}`,
    subject: `Your proposal runs out ${left <= 0 ? 'today' : `on ${untilWords}`}${title ? `: ${title}` : ''}`,
    body: signed([hello(p.name),
      `${sent ? `We sent ${called} on ${dayWords(sent, today)}. It’s` : `${called.replace(/^o/, 'O')} is`} good until ${untilWords}, so we wanted to check in before it runs out.`,
      'The button below opens it. If you have a question, would like something changed or need more time, just reply to this email.'], business),
    button: 'Review the proposal', link: null, quote: null, href: base.href,
    // its last week, or when the note or the reminder before it was far enough behind
    ready_at: [iso(msOf(d.expires_at)! - QUOTE_EXPIRY_LEAD_DAYS * DAY_MS), ...(autoDay ? [startOf(plusDays(autoDay, PROPOSAL_GAP_DAYS), day)] : []), ...(x.reminded.next_at && x.reminded.count ? [iso(msOf(x.reminded.next_at) ?? 0)] : [])].sort().pop()!,
  } };
}

// ── an enquiry that went quiet ────────────────────────────────────────────────────────
export interface EnquiryFacts { id: string; form_kind?: unknown; name?: unknown; email?: unknown; message?: unknown; status?: unknown; spam?: unknown; created_at?: unknown; fields?: unknown }
export interface EnquiryContext {
  wrote_back: boolean;          // since the last word on it: another enquiry, or a message, from any address of theirs
  unchecked: boolean;           // someone wrote since then, and nobody can say just now whether it was them
  booked: boolean;              // a booking since they wrote
  yourself: boolean;            // it came from the studio's own address, or a teammate's: someone here trying the form
  made_deal: boolean;           // a deal was made from it
  customer: boolean;            // they have a deal that isn't lost, or a customer record
  closed: boolean;              // a deal of theirs was closed as Not a fit since they wrote: that is the studio's answer
  auto: Array<{ n: number; at: string; says?: Nudge['says'] }>;   // the automatic follow-ups that ran for it, from the ledger
  hand: Nudge | null;           // the one drafted here and approved, from the ledger
  touched_at: string | null;    // the newest call, email or meeting the studio logged with them, or its newest answer to them anywhere else
}
/** The last word on an enquiry, as the record holds it: the studio's newest reply, else when they wrote. `unsure`: that reply may
 *  not have arrived (sales item 422).
 *  Null when it was marked Replied with no reply kept: nobody can say when, so nothing is drafted. Pure. */
export function lastWord(e: EnquiryFacts): { at: number; ours: boolean; unsure?: boolean } | null {
  const f = e.fields && typeof e.fields === 'object' ? e.fields as Record<string, unknown> : {};
  const replies = (Array.isArray(f.__studio_replies) ? f.__studio_replies : []).map((r: any) => ({ at: msOf(r?.at), unsure: r?.unsure === true })).filter((r): r is { at: number; unsure: boolean } => r.at !== null);
  if (replies.length) { const { at, unsure } = replies.sort((a, b) => a.at - b.at).pop()!; return { at, ours: true, ...(unsure ? { unsure } : {}) }; }
  const wrote = msOf(e.created_at);
  return wrote === null || String(e.status || '') === 'replied' ? null : { at: wrote, ours: false };
}
/** " Your note of November 19: “…”": what the studio wrote down for itself since the last word ("called back, wants a quote in
 *  March"). It is on the card, for whoever presses Send, and never in the email. '' when there is none, or it's older. Pure. */
function notedSince(e: EnquiryFacts, since: number, today: string, day: Day): string {
  const n = (e.fields && typeof e.fields === 'object' ? (e.fields as Record<string, unknown>).__studio_note : null) as { body?: unknown; at?: unknown } | null;
  const at = msOf(n?.at), said = [...String(n?.body ?? '').replace(/\s+/g, ' ').trim()];   // by letters, so a cut never lands inside one
  return !said.length || at === null || at <= since ? '' : ` Your note of ${dayWords(dayOf(iso(at), day.tz), today)}: “${said.length > 140 ? `${said.slice(0, 139).join('').trimEnd()}…` : said.join('')}”`;
}
/** How long after the last word it is quiet: `first` is the day the studio chose for its first follow-up (follow_ups.ts). */
const quietAfter = (w: { ours: boolean }, first: number): number => (w.ours ? Math.max(QUIET_AFTER_REPLY_DAYS, first) : first);
export function enquiryState(e: EnquiryFacts, day: Day, first: number = FOLLOWUP_DEFAULT_DAYS[0]): Stop | null {
  if (e.spam === true || FOLLOWUP_STOP_STATUSES.has(String(e.status || 'new'))) return { why: 'marked' };
  const f = e.fields && typeof e.fields === 'object' ? e.fields as Record<string, unknown> : {};
  if (f.example === true) return { why: 'example' };
  const w = lastWord(e);
  if (!w) return { why: 'answered' };
  const today = todayOf(day), n = daysFrom(dayOf(iso(w.at), day.tz), today);
  const wrote = dayOf(e.created_at, day.tz);
  if (n > QUIET_UNTIL_DAYS || (wrote && daysFrom(wrote, today) > QUIET_WROTE_DAYS)) return { why: 'too_old' };
  // the studio's own days, and one day is a whole one, never last night to this morning
  if (n < quietAfter(w, first) || day.nowMs - w.at < DAY_MS) return { why: w.ours ? 'answered' : 'not_quiet', at: dayOf(iso(w.at), day.tz) };
  return EMAIL_RE.test(String(e.email || '').trim()) ? null : { why: 'no_email' };
}
export function enquiryCase(e: EnquiryFacts, x: EnquiryContext, p: Person, business: string, auto: FollowupSettings, day: Day): Found {
  const today = todayOf(day), wroteOn = dayWords(dayOf(e.created_at, day.tz), today);
  const plan = followupPlan(e as Parameters<typeof followupPlan>[0], e.fields, auto, day.nowMs);
  // an automatic follow-up that went is noted on the enquiry too. Of one that only the ledger has, its own line says what it can
  const all: Nudge[] = [...plan.sent.map((s) => ({ at: s.at })), ...x.auto.filter((a) => !plan.sent.some((s) => s.n === a.n)).map((a) => ({ at: a.at, unsure: true, auto: true, says: a.says }))], ran = latest(all);
  const base = { kind: 'enquiry' as const, id: String(e.id), who: p.name || p.email || 'Someone', email: p.email, what: `their ${e.form_kind === 'quote' ? 'quote request' : e.form_kind === 'booking' ? 'booking request' : 'message'} of ${wroteOn}`,
    href: `/inbox.html#enquiries?sel=lead:${encodeURIComponent(String(e.id))}`, nudged: latestHad([x.hand, ...all]) };
  const stop = (s: Stop): Found => ({ ...base, stop: s });
  const w = lastWord(e), state = enquiryState(e, day, auto.days[0]);
  // the one drafted here that may have gone is kept on the enquiry as well, and is no answer to them: it's said below
  const own = state?.why === 'answered' && w?.unsure && x.hand?.unsure ? null : state;
  if (own && own.why !== 'no_email') return stop(own);
  if (x.made_deal) return stop({ why: 'made_deal' });
  if (own || !w) return stop(own || { why: 'answered' });   // with no address, nothing below can say whose it is
  if (x.yourself) return stop({ why: 'yourself' });
  if (x.wrote_back) return stop({ why: 'wrote_back' });
  if (x.booked) return stop({ why: 'booked' });
  const touch = x.touched_at ? msOf(x.touched_at) : null;
  if (touch !== null && touch > w.at) return stop({ why: 'in_touch', at: dayOf(x.touched_at, day.tz) });
  if (x.customer) return stop({ why: 'customer' });
  if (x.closed) return stop({ why: 'closed' });
  const who = personStop(p);
  if (who) return stop(who);
  if (plan.off) return stop({ why: 'off' });
  if (x.hand) return stop({ why: 'had_one', at: dayOf(x.hand.at, day.tz), unsure: x.hand.unsure });
  if (ran) return stop({ why: ran.auto ? 'auto_ran' : 'auto_went', at: dayOf(ran.at, day.tz), says: ran.says });
  if (plan.next) return stop({ why: 'auto_next', until: dayOf(plan.next.at, day.tz) });
  if (x.unchecked) return stop({ why: 'unchecked' });

  const lastDay = dayWords(dayOf(iso(w.at), day.tz), today);
  const asked = e.form_kind === 'quote' ? 'asked us for a quote' : e.form_kind === 'booking' ? 'asked us about a booking' : 'sent us a message';
  const about = e.form_kind === 'quote' ? 'your quote request' : e.form_kind === 'booking' ? 'your booking request' : 'your message';
  const opening = w.ours
    ? `On ${lastDay} we wrote back to you about ${about}, and we wanted to make sure it reached you.`
    : `On ${lastDay} you ${asked}, and we wanted to check in.`;
  const key = `draft:enquiry:${e.id}:${Math.floor(w.at / 1000)}`;
  return { ...base, key, draft: {
    key, kind: 'enquiry', id: String(e.id), to: { name: p.name, email: p.email },
    why: (w.ours ? `You replied ${lastDay}${w.unsure ? ', if it arrived' : ''}. Nothing back in your Inbox since.` : `They wrote ${lastDay}. There’s no reply on record.`) + notedSince(e, w.at, today, day),
    subject: `Re: ${about}`,
    body: signed([hello(p.name), `${opening} If you’d still like a hand, just reply to this email and we’ll pick it up from there.`,
      'If now isn’t the right time, that’s fine too.'], business),
    button: null, link: null, quote: String(e.message || '').trim() || null, href: base.href,
    ready_at: [startOf(plusDays(dayOf(iso(w.at), day.tz), quietAfter(w, auto.days[0])), day), iso(w.at + DAY_MS)].sort().pop()!,
  } };
}

// ── skipped ones, and one message a person ────────────────────────────────────────────
const mail = (e: string) => e.trim().toLowerCase();
/** Take out what was skipped, then leave each person one message: the first in the list's order, and
 *  none for two days after one about something else. Pure. */
export function settle(found: Found[], skips: Map<string, string>, day: Day): Found[] {
  const rank = (f: Found) => DRAFT_KINDS.indexOf(f.kind), today = todayOf(day);
  const ordered = [...found].sort((a, b) => rank(a) - rank(b) || String(a.draft?.ready_at || '').localeCompare(String(b.draft?.ready_at || '')) || a.id.localeCompare(b.id));
  const taken = new Set<string>();
  return ordered.map((f) => {
    if (!f.draft) return f;
    const { draft: _d, ...rest } = f;
    const until = skips.get(f.draft.key);
    if (until && Date.parse(until) > day.nowMs) return { ...rest, stop: { why: 'skipped' as const, until: dayOf(until, day.tz) } };
    const who = mail(f.email);
    const other = latest(found.filter((o) => o !== f && mail(o.email) === who).map((o) => o.nudged || null)), on = dayOf(other?.at, day.tz);
    if (on && daysFrom(on, today) < PERSON_GAP_DAYS) return { ...rest, stop: { why: 'person_lately' as const, at: on, until: plusDays(on, PERSON_GAP_DAYS), unsure: other?.unsure } };
    if (taken.has(who)) return { ...rest, stop: { why: 'person_waiting' as const } };
    taken.add(who);
    return f;
  });
}

// ── in words ──────────────────────────────────────────────────────────────────────────
/** Why there is no draft, in one or two plain sentences: under the list, and when Send stops. Pure. */
export function stopWords(kind: DraftKind, s: Stop, todayYmd: string): string {
  const on = s.at ? ` on ${dayWords(s.at, todayYmd)}` : '', from = s.until ? dayWords(s.until, todayYmd) : '', silent = ' We don’t have a clear answer from the email service.';
  switch (s.why) {
    case 'gone': return kind === 'invoice' ? 'This invoice isn’t here any more.' : kind === 'proposal' ? 'This proposal isn’t here any more.' : 'This enquiry isn’t here any more.';
    case 'paid': return 'This invoice has been paid.';
    case 'settling': return 'Their payment is on its way.';
    case 'voided': return 'This invoice was voided.';
    case 'unsent': return 'This invoice hasn’t gone to them yet. Open it and press Send.';
    case 'unsigned': return 'They haven’t signed the agreement it goes with yet.';
    case 'agreement_off': return 'The agreement it came with isn’t out any more. Look at it before you ask for this.';
    case 'no_link': return 'This invoice has no pay link right now. Open it and press Send.';
    case 'not_due': return 'This invoice isn’t late any more.';
    case 'accepted': return 'They’ve accepted this proposal.';
    case 'declined': return 'They’ve said no to this proposal.';
    case 'withdrawn': return 'This proposal isn’t out with them any more.';
    case 'replaced': return 'A newer proposal took this one’s place.';
    case 'expired': return 'This proposal has run out. Revise it to send them a fresh one.';
    case 'not_soon': return 'This proposal isn’t about to run out any more.';
    case 'closed': return kind === 'enquiry' ? 'Their deal was closed as Not a fit since they wrote.' : 'This deal is closed as Not a fit.';
    case 'won': return 'The deal is marked Won, so they may have said yes already. Look at it before you write.';
    case 'answered': return s.at ? `You replied to them${on}.` : 'This enquiry is marked Replied.';
    case 'in_touch': return `You were in touch with them${on}, so it isn’t waiting.`;
    case 'wrote_back': return 'They’ve been in touch again, so look in your Inbox first.';
    case 'booked': return 'They’ve made a booking since.';
    case 'made_deal': return 'This enquiry is a deal now, so follow up from there.';
    case 'customer': return 'They have a deal or a customer record, so follow up from there.';
    case 'unchecked': return 'We couldn’t check whether they’ve written to you since. Open the list again in a moment.';
    case 'marked': return 'This enquiry has been put away.';
    case 'yourself': return 'This one came from your own address, so there’s nobody to write to.';
    case 'not_quiet': case 'too_old': return 'This enquiry isn’t waiting for a follow-up any more.';
    case 'example': return 'This is the example customer, so nobody gets an email.';
    case 'deleted': return kind === 'enquiry' ? 'Their customer record or their contact was deleted since they wrote.' : 'This customer or their deal was deleted.';
    case 'removed': return 'The contact on this deal isn’t in your contacts any more. Look at it before you write.';
    case 'archived': return 'You archived this customer’s site.';
    case 'trashed': return 'Their website is in your Trash.';
    case 'left': return `Your work with them ended${on}. Look at it before you write.`;
    case 'says_paid': return 'They say they’ve paid this one. Confirm it, or press Not received, first.';
    case 'paid_part': return `They paid part of it${on}.${from ? ` It can come back from ${from}.` : ''}`;
    case 'disputed': return 'There’s a payment dispute with them.';
    case 'returned': return 'Money was given back on this invoice, so look at it before asking again.';
    case 'returned_deal': return 'Money was given back on this deal lately, so look at that before you ask for this one.';
    case 'no_email': return kind === 'enquiry' ? 'They left no email address.' : 'There’s no email address for them.';
    case 'opt_out': return 'They unsubscribed from your emails.';
    case 'bounce': return 'Email to their address bounced.';
    case 'complaint': return 'They marked an earlier email as spam.';
    case 'off': return 'You turned follow-ups off for this enquiry.';
    case 'auto_next': return kind === 'invoice' ? 'Your automatic reminders cover this one.' : kind === 'proposal' ? 'Your automatic reminder covers this one.' : `Your automatic follow-up goes by itself${from ? ` from ${from}` : ''}.`;
    case 'auto_went': return `Your automatic follow-up went${on}.`;
    case 'auto_ran': if (s.says === 'missed' || s.says === 'maybe') return `Your automatic ${kind === 'enquiry' ? 'follow-up' : 'reminder about it'} ${s.says === 'maybe' ? `may have gone${on}.${silent}` : `didn’t reach them${on}, so write to them yourself.`}`;
      return kind === 'enquiry' ? `Your automatic follow-up ran${on}, but the enquiry doesn’t say that it went.` : `Your automatic reminder about it ran${on}.`;
    case 'fee_next': return `Your late fee is added ${from ? `on ${from}` : 'soon'}, and they get an email about it then.`;
    case 'had_one': return s.unsure ? `This may have gone to them${on}.${silent}` : `They’ve had this follow-up already${s.at ? `,${on}` : ''}.`;
    case 'lately': return `${s.auto ? `Your automatic reminder about it ran${on}.` : `A reminder about it ${s.unsure ? `may have gone${on}.${silent}` : `went${on}.`}`}${from ? ` The next can go from ${from}.` : ''}`;
    case 'sent_again': return `It was sent again or changed${on}.${from ? ` A reminder can go from ${from}.` : ''}`;
    case 'twice': return 'You’ve reminded them about it twice.';
    case 'person_waiting': return 'They have another message here. One at a time.';
    case 'person_lately': return `They ${s.unsure ? 'may have had' : 'had'} an email from you about something else${on}.${from ? ` This can go from ${from}.` : ''}`;
    case 'skipped': return `This one was skipped.${from ? ` It comes back ${from}, or sooner if something changes.` : ''}`;
  }
}
const COUNT_WORDS: Record<DraftKind | 'undated', [string, string]> = { proposal: ['proposal running out', 'proposals running out'], invoice: ['overdue invoice', 'overdue invoices'], undated: ['unpaid invoice', 'unpaid invoices'], enquiry: ['quiet enquiry', 'quiet enquiries'] };
/** Home's one row: how many, and what they are. Null when there is nothing to OK. Invoices are overdue when each has a due
 *  date behind it, else unpaid, which is true of them all. Pure. */
export function homeLine(drafts: Array<{ kind: DraftKind; ready_at: string; undated?: true }>): { count: number; what: string; when: string; verb: string; since: string } | null {
  const n = drafts.length;
  if (!n) return null;
  const parts = DRAFT_KINDS.map((k) => { const those = drafts.filter((d) => d.kind === k), c = those.length; return c ? `${c} ${COUNT_WORDS[those.some((d) => d.undated) ? 'undated' : k][c === 1 ? 0 : 1]}` : ''; }).filter(Boolean);
  return {
    count: n, what: n === 1 ? '1 message is written and ready to send' : `${n} messages are written and ready to send`,
    when: parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0],
    verb: n === 1 ? 'Read it' : 'Read them', since: drafts.map((d) => d.ready_at).sort().pop()!,
  };
}
/** A draft's key, read back: which case, which record. Null for anything else, a list included. Pure. */
export function readKey(key: unknown): { kind: DraftKind; id: string } | null {
  const m = typeof key === 'string' ? /^draft:(proposal|invoice|enquiry):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):[0-9:-]{1,40}$/i.exec(key) : null;
  return m ? { kind: m[1] as DraftKind, id: m[2].toLowerCase() } : null;
}
