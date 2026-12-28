// ── A client's next job: one rule (round ten, builder items 807 and 812, sales item 369) ─────
// Eric, Dec 15: "i want this whole thing to be intuitive and have them not need help as much as
// possible." Drawn in Figma (PC6veAy1hwHicCZCP5SS47, frames 2:2, 2:233 and 2:466): a client's
// page shows one path, Enquiry, Proposal, Agreement, Deposit, Build, Go live, Look after, and
// ONE next step with one button named for the job. Before this, the page showed three next
// steps that could disagree: the deal stage's tips, the Next step tile and the money panel, and
// after the agreement went out it said "Request the deposit" though sending it had made one.
//
// This module is the one place that decides it, from what is already known: the deal, its
// proposals, agreements and invoices, whether an enquiry waits for a reply, and for a customer
// their project, website and monthly care. The client's page (crm.html, through the deal read
// and the customer read) and Home's Needs you (agency/needs_you.ts) both call it, so they never
// disagree. Pure: no database, no network, no clock (today is an input).
//
//   nextStep(facts) → { step, done, state, key, title, words, button, after, note_stage, value_cents }
//
// state says whose move it is: 'todo' a job for the studio (Home lists these), 'waiting' the
// client's move (nothing to do but look), 'done' nothing left, 'closed' the deal is not a fit.
// button.act says what the page does when it is pressed (PAGE_ACTS below). Sending is never
// done by this rule or by the press alone: every send keeps its own confirm on the page.
import { splitLineItems, proposalTotals } from './sales_lifecycle.ts';
import { proposalsOfAgreement, recordedCovers, toAgree } from './agreement_covers.ts';   // sales item 373

export const PATH = ['enquiry', 'proposal', 'agreement', 'deposit', 'build', 'golive', 'lookafter'] as const;
export type PathStep = typeof PATH[number];
/** The words on the path, the same everywhere it is drawn. */
export const PATH_LABEL: Record<PathStep, string> = {
  enquiry: 'Enquiry', proposal: 'Proposal', agreement: 'Agreement', deposit: 'Deposit',
  build: 'Build', golive: 'Go live', lookafter: 'Look after',
};

/** What a press does on the client's page. An id rides along when the job is about one
 *  document or invoice. */
export type NextAct =
  | 'reply'             // write back: the composer opens (email when there is an address)
  | 'write_proposal'    // start the proposal from what they asked for
  | 'send_proposal'     // a drafted proposal: open it to check, then Send (its own confirm)
  | 'see_proposal'      // it is with them: the proposal's row (Copy link, View)
  | 'revise_proposal'   // declined or expired: revise it
  | 'write_agreement'   // they accepted: the agreement is drafted on the page from it, to check and send
  | 'send_agreement'    // a drafted agreement: open it to check, then Send (its own confirm)
  | 'see_agreement'     // it is with them and there is no deposit invoice to show
  | 'see_invoice'       // the invoice that waits on them
  | 'send_invoice'      // an invoice written and not sent yet
  | 'remind_invoice'    // an invoice past its due day: one reminder now (the row's Remind now)
  | 'request_deposit'   // signed, and the deposit the agreement asks for isn't on the deal: the deposit form
  | 'start_building'    // the one box: project, website, portal invite, each a tick
  | 'finish_site'       // their website, where what is left before publishing is listed
  | 'monthly_care'      // set up their monthly plan
  | 'change_retainer'   // sales item 374: the retainer's amount, changed on the deal's Billing tab
  | 'open_project'      // their project, where the work is
  | 'open_trash'        // their website is in the Sites Trash, where it can be restored
  | 'open_leaving';     // builder item 909: the leaving list on their page
export const PAGE_ACTS: readonly NextAct[] = ['reply', 'write_proposal', 'send_proposal', 'see_proposal', 'revise_proposal', 'write_agreement', 'send_agreement', 'see_agreement', 'see_invoice', 'send_invoice', 'remind_invoice', 'request_deposit', 'start_building', 'finish_site', 'monthly_care', 'change_retainer', 'open_project', 'open_trash', 'open_leaving'];

export type NextState = 'todo' | 'waiting' | 'done' | 'closed';
export interface NextButton { label: string; act: NextAct; id?: string | null }
export interface NextStep {
  step: PathStep;
  /** the steps behind it that happened, drawn with a tick */
  done: PathStep[];
  /** sales item 401: the steps behind it that didn't, each with a word or two on where it stands ("Not signed"), drawn
   *  with no tick. Absent when every one happened, or when there are no papers to go by */
  skipped?: Partial<Record<PathStep, string>>;
  state: NextState;
  /** stable for one job: '<step>:<act or state>[:<id>]'. Home keys its row on the deal and this,
   *  so a snooze wakes when the job changes. */
  key: string;
  title: string;
  words: string;
  button: NextButton | null;
  /** What happens after, in order: what runs by itself once this job is done */
  after: string[];
  /** the deal stage whose own tips (lib/stage_notes.ts) fit this moment, else null. After they
   *  accept, the deal is still at Proposal sent and its tips said "Follow up two days after it
   *  goes out" (sales item 369): they fit only while the facts are still that stage's. */
  note_stage: 'lead' | 'qualified' | 'proposal' | 'contract' | 'won' | 'lost' | null;
  /** what the deal is worth, for the page's header: the deal's value, else the accepted
   *  proposal's, else what its invoices add up to (builder item 812: never $0 with an invoice on it) */
  value_cents: number;
}

// ── the facts ───────────────────────────────────────────────────────────────
export interface NextProposal { id?: unknown; status?: unknown; line_items?: unknown; expires_at?: unknown; first_viewed_at?: unknown; total_cents?: unknown; deleted_at?: unknown; plan?: unknown; created_at?: unknown; decided_at?: unknown }
export interface NextContract { id?: unknown; status?: unknown; deleted_at?: unknown; waits?: { error?: unknown } | null; body?: unknown; created_at?: unknown; terms_snapshot?: unknown }
export interface NextInvoice { id?: unknown; number?: unknown; status?: unknown; purpose?: unknown; amount_cents?: unknown; not_sent?: unknown; processing_since?: unknown; due_date?: unknown; payment_for?: unknown; deleted_at?: unknown; recurring_id?: unknown; created_at?: unknown; title?: unknown; created_by?: unknown; send_on_due?: unknown }
export interface NextFacts {
  /** the deal, when there is one (a customer added on their own has none) */
  deal?: {
    id?: unknown; stage?: unknown; expected_value_cents?: unknown; converted_client_id?: unknown;
    created_project_id?: unknown; retainer?: { status?: unknown; amount_cents?: unknown; interval?: unknown; ends_at?: unknown; change?: { amount_cents?: unknown; applied_at?: unknown } | null } | null;
  } | null;
  /** newest first, as the deal read sends them */
  proposals?: NextProposal[] | null;
  contracts?: NextContract[] | null;
  invoices?: NextInvoice[] | null;
  /** when their work was last finished, for a payment that waits for it (lib/parts_later.ts workDoneAt, sales item 400) */
  work_done_at?: string | null;
  /** recurring invoices on the deal (lib/recurring_invoices.ts) */
  recurring?: Array<{ status?: unknown; every?: unknown; amount_cents?: unknown; deleted_at?: unknown }> | null;
  /** they wrote (a website enquiry) and nobody has answered yet: no reply sent from the
   *  Inbox, no call, email or meeting logged on the deal */
  awaiting_reply?: boolean;
  /** the studio's "reminders for unpaid invoices" switch; null or absent when not known */
  invoice_reminders?: boolean | null;
  /** their customer is in the Trash, where no reminder goes (lib/reminders_go.ts); null when that couldn't be read */
  in_trash?: InTrash;
  /** what else keeps an open invoice's reminders back, by its id (lib/reminders_go.ts heldReminders); absent: nothing known of */
  reminders_held?: Record<string, RemindersHeld | null>;
  /** for a customer: their website and project (GET /sales/customers/:id, the project read) */
  customer?: {
    client_id?: unknown;
    website?: { state?: unknown; live?: unknown; site_id?: unknown; in_trash?: unknown; left?: unknown } | null;
  } | null;
  project?: { id?: unknown; status?: unknown } | null;
  /** sales item 379: the customer never came through a deal (added by hand), so no step of a sale happened */
  by_hand?: boolean;
  /** a monthly plan already running for them (a retainer, a recurring invoice, a care plan); null when the
   *  read that would say failed, and then the rule says nothing about monthly care */
  care_active?: boolean | null;
  /** builder item 909: their work with the studio is ending (routes/customer_ending.ts leavingFacts); null when it isn't */
  leaving?: { ended: boolean; last_day: string; chore: { key: string; words: string } | null } | null;
  /** the studio's day, YYYY-MM-DD: an expired proposal is one whose day has passed */
  today?: string;
  /** this moment (ISO), from the caller: a proposal whose last moment is behind it has run out. Without it, its day decides */
  now?: string;
}

// ── small readers ───────────────────────────────────────────────────────────
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const cents = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
const money = (c: number): string => {
  const d = Math.round(c) / 100;
  return '$' + (Number.isInteger(d) ? d.toLocaleString('en-US') : d.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
};
const live = <T extends { deleted_at?: unknown }>(list: T[] | null | undefined): T[] => (Array.isArray(list) ? list : []).filter((x) => !!x && typeof x === 'object' && !x.deleted_at);
const replaced = (p: NextProposal): boolean => !!splitLineItems(p.line_items).meta.superseded_by;
const dayOf = (v: unknown): string => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(str(v)); return m ? m[1] : ''; };
const before = (step: PathStep): PathStep[] => PATH.slice(0, PATH.indexOf(step)) as PathStep[];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 3", from a day (no clock, no zone: a due date is a plain day). */
const shortDay = (ymd: string): string => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}` : ''; };
/** "Invoice #0012", the way every page names an invoice; "An invoice" with no number. */
const invoiceName = (i: NextInvoice, start = true): string => { const n = Math.trunc(Number(i.number)); return n > 0 ? `Invoice #${String(n).padStart(4, '0')}` : (start ? 'An invoice' : 'the invoice'); };

/** The plan an accepted proposal set (sales items 291, 329): its price each month or year. The deal read
 *  gives it as `plan` ({ cents, every }); before that, it rides the proposal's line items. Null with none. */
function planOf(p: NextProposal | null): { cents: number; every: 'month' | 'year' } | null {
  if (!p) return null;
  const raw = (p.plan && typeof p.plan === 'object' ? p.plan : splitLineItems(p.line_items).meta.recurring) as { cents?: unknown; every?: unknown } | null | undefined;
  const c = cents(raw?.cents), every = raw?.every === 'year' ? 'year' : raw?.every === 'month' ? 'month' : null;
  return c && every ? { cents: c, every } : null;
}
/** Sales item 371: the plan every agreed proposal set, added up: an extra one's plan adds to the first's, and a
 *  revision's old version is left out. The monthly total when there is one, else the yearly. Null with none. */
export function agreedPlan(list: NextProposal[] | null | undefined): { cents: number; every: 'month' | 'year' } | null {
  let month = 0, year = 0;
  for (const p of live(list)) {
    if (str(p.status) !== 'accepted' || replaced(p)) continue;
    const pl = planOf(p);
    if (pl) { if (pl.every === 'year') year += pl.cents; else month += pl.cents; }
  }
  return month ? { cents: month, every: 'month' } : year ? { cents: year, every: 'year' } : null;
}
const planWords = (pl: { cents: number; every: 'month' | 'year' }): string => `${money(pl.cents)} a ${pl.every}`;
/** A retainer set up on the deal: running, behind on a payment, or waiting for their yes. */
const retainerSet = (d: NextFacts['deal']): boolean => ['active', 'past_due', 'trialing', 'pending'].includes(str(d?.retainer?.status));

/** Sales item 374: the retainer bills less than they agreed to. A second monthly plan accepted while a retainer runs
 *  can't start a second one, so it was never billed and nothing said so. Every agreed plan is added up and set beside
 *  what the retainer charges (its new amount when a change is saved) and any recurring invoice on the deal, by the
 *  year, so a yearly plan counts too. Null when nothing is short, or when the retainer is set to end. It only says so:
 *  the amount changes when the studio changes it. Pure. */
export interface PlanShort { agreed: string; bills: string; words: string; fix: string; amount_cents: number; every: 'month' | 'year'; status: string; key: string }
export function planShort(proposals: NextProposal[] | null | undefined, retainer: NonNullable<NextFacts['deal']>['retainer'], recurring?: NextFacts['recurring']): PlanShort | null {
  if (!retainerSet({ retainer }) || retainer?.ends_at) return null;
  const pls = live(proposals).filter((p) => str(p.status) === 'accepted' && !replaced(p)).map(planOf).filter((p) => !!p) as Array<{ cents: number; every: 'month' | 'year' }>;
  const sum = (e: string) => pls.filter((p) => p.every === e).reduce((a, p) => a + p.cents, 0);
  const month = sum('month'), year = sum('year');
  const every = retainer?.interval === 'year' ? 'year' as const : 'month' as const, times = every === 'year' ? 1 : 12;
  const change = retainer?.change && !retainer.change.applied_at ? cents(retainer.change.amount_cents) : 0;
  const amount = change || cents(retainer?.amount_cents);
  const other = live(recurring as Array<{ status?: unknown; every?: unknown; amount_cents?: unknown; deleted_at?: unknown }> | null).filter((r) => str(r.status) === 'active')
    .reduce((a, r) => a + cents(r.amount_cents) * (r.every === 'year' ? 1 : r.every === 'quarter' ? 4 : 12), 0);
  const gap = month * 12 + year - amount * times - other;
  if (!amount || gap < 100) return null;   // under a dollar a year is rounding
  const agreed = [month ? `${money(month)} a month` : '', year ? `${money(year)} a year` : ''].filter(Boolean).join(' and ');
  const bills = agreed === `${money(every === 'month' ? month : year)} a ${every}` ? money(amount) : `${money(amount)} a ${every}`;
  const status = str(retainer?.status), to = amount + Math.round(gap / times);
  return { agreed, bills, amount_cents: to, every, status, key: `${month}-${year}-${amount}${every}${other ? '-' + other : ''}`,
    words: `They agreed to ${agreed}. ${other ? `The retainer bills ${bills}, and recurring invoices don’t cover the rest.` : `The retainer ${change ? 'will bill' : 'bills'} ${bills}.`}`,
    fix: status === 'pending' ? `They haven’t said yes to it yet, so cancel it and set it up again at ${money(to)} a ${every}.`
      : status === 'past_due' ? `Its last charge didn’t go through. Once it has, change the amount to ${money(to)} a ${every}.`
      : change ? `To bill it all, press Keep the old amount, then change the amount to ${money(to)} a ${every}.`
      : `Nothing changes by itself. To bill it all, change the amount to ${money(to)} a ${every}: the client is emailed first, and the same card pays it.` };
}

/** A proposal's one-time total, after discount and tax. */
function proposalCents(p: NextProposal): number {
  const t = Number(p.total_cents);
  return Number.isFinite(t) && t >= 0 ? Math.round(t) : proposalTotals(p.line_items).total_cents;
}

/** The invoices that count: not voided or cancelled, and not the rows that record part payments. */
function liveInvoices(list: NextInvoice[] | null | undefined): NextInvoice[] {
  return live(list).filter((i) => { const s = str(i.status || 'open'); return s !== 'void' && s !== 'canceled' && !i.payment_for; });
}
const heldOf = (f: NextFacts, i: NextInvoice): RemindersHeld | null => (f.reminders_held ? f.reminders_held[str(i.id)] ?? null : '');
const waitsOnThem = (i: NextInvoice): boolean => str(i.status || 'open') === 'open' && !i.processing_since && i.not_sent !== true;

// ── a payment plan's later payments (sales item 400) ────────────────────────
/** Days before its date that one comes up: the day one set to go by itself goes, and the day the studio is asked
 *  about one that isn't (commerce/lifecycle.ts PLAN_PART_LEAD_DAYS and DRAFT_NUDGE_DAYS). */
export const PART_DAYS = 3;
/** One for when the work is done, whose work nobody marked done here, comes up this long after it was written, so it
 *  is never forgotten. */
export const PART_ASK_DAYS = 30;
const plusDays = (ymd: string, n: number): string => (ymd ? new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10) : '');
/** Did a payment plan write this invoice ahead, for later? "Part 2 of 3" made as they signed (its writer is
 *  'payment-plan'), or the Balance beside a deposit: a plan set up on the deal is written in one go, so its payments
 *  carry the same moment, and nothing else writes two at once. The plan's own first payment isn't one, nor is a cost
 *  or an invoice written by hand, whatever it is called. `all` is the deal's invoices, voided ones too. Pure. */
export function laterPart(i: NextInvoice, all: NextInvoice[] | null | undefined): boolean {
  if (i.payment_for || i.recurring_id || str(i.purpose) === 'deposit') return false;
  if (str(i.created_by) === 'payment-plan') return true;
  const first = (x: NextInvoice): boolean => str(x.purpose) === 'deposit' || /^(Part|Payment) 1 of \d/.test(str(x.title));
  const made = str(i.created_at);
  return !!made && !first(i) && live(all).some((x) => x !== i && !x.payment_for && str(x.created_at) === made && (first(x) || x.not_sent !== true));
}
/** The later payments not sent yet whose time hasn't come: nobody's job, so the next step, Home and the morning note
 *  leave them out. None comes up while the deal waits for their signature, or on one marked not a fit. Up to building,
 *  and until a payment of that plan is in, none does while they are still deciding or while a deposit is open, and one
 *  with no date doesn't at all: one press would have asked a new client for the last payment on day one. After that,
 *  one with a date comes up PART_DAYS before it, and one for when the work is done once their project is marked done,
 *  or their website first goes live, since it was written. One set to go by itself is never asked about, and the one
 *  the path itself says to send always is. `at` is the path's own step. Pure. */
export function partsNotYet(f: NextFacts, at: NextStep | null = pathStep(f)): NextInvoice[] {
  const today = dayOf(f.today), all = live(f.invoices), step = at && at.state !== 'done' ? at.step : '', early = ['proposal', 'agreement', 'deposit'].includes(step);
  const depositOwed = all.some((x) => str(x.purpose) === 'deposit' && str(x.status || 'open') === 'open');
  const begun = (i: NextInvoice): boolean => all.some((x) => !x.payment_for && str(x.status) === 'paid' && (str(x.purpose) === 'deposit' || str(x.created_at) === str(i.created_at)));
  const held = (i: NextInvoice): boolean => at?.state === 'closed' || (step === 'agreement' && at?.state === 'waiting') || (early && !begun(i) && (step === 'proposal' || depositOwed || !dayOf(i.due_date)));
  const workDone = (i: NextInvoice): boolean => !!f.work_done_at && !(Date.parse(str(f.work_done_at)) < Date.parse(str(i.created_at)));
  const due = (i: NextInvoice): boolean => {
    const day = dayOf(i.due_date);
    if (at?.button?.act === 'send_invoice' && at.button.id === str(i.id)) return true;
    if (held(i) || (i.send_on_due === true && day)) return false;
    return !today || (day ? day <= plusDays(today, PART_DAYS) : workDone(i) || plusDays(dayOf(i.created_at), PART_ASK_DAYS) <= today);
  };
  return liveInvoices(f.invoices).filter((i) => str(i.status || 'open') === 'open' && i.not_sent === true && !i.processing_since && laterPart(i, all) && !due(i));
}

/** What the deal is worth, for the header (builder item 812). */
export function dealWorth(f: NextFacts): number {
  const v = cents(f.deal?.expected_value_cents);
  if (v) return v;
  // sales item 371: what was agreed is every accepted proposal on the deal, added up (a revision's old version left out)
  const agreed = live(f.proposals).filter((p) => str(p.status) === 'accepted' && !replaced(p)).reduce((a, p) => a + proposalCents(p), 0);
  if (agreed) return agreed;
  return liveInvoices(f.invoices).reduce((a, i) => a + cents(i.amount_cents), 0);
}

function make(step: PathStep, state: NextState, keyTail: string, title: string, words: string, button: NextButton | null, after: string[], note: NextStep['note_stage'], f: NextFacts, done?: PathStep[]): NextStep {
  return { step, done: done || before(step), state, key: `${step}:${keyTail}`, title, words, button, after, note_stage: note, value_cents: dealWorth(f) };
}

const AFTER_SIGN = 'They sign: you get told, and the deposit invoice is waiting for them.';
const AFTER_PAY = 'They pay: you get told, and the button becomes Start building.';
const AFTER_BOX = 'Start building asks what to make: their project, their website, a portal invite. You tick which.';

/** What keeps an invoice's reminders back beside the switch and the Trash: no address on its deal, the last one gone, their
 *  word that they paid, that the studio took them off its contact list, or its agreement: not signed yet, or not out any more. */
export type RemindersHeld = '' | 'nobody' | 'done' | 'claim' | 'removed' | 'unsigned' | 'agreement_off' | 'unsent';
/** Is the customer in the Trash, or 'deleted' by the studio and gone from there too (lib/reminders_go.ts)? Null when not read. */
export type InTrash = boolean | 'deleted' | null;
const GOES = 'Reminders go to them on their own.';
/** The words about the reminders of an unpaid invoice, one sentence wherever the studio reads of them: true to its switch
 *  and to the Trash, since nothing scheduled is emailed to a customer in it (builder item 750), and promised only while
 *  one is still to come. Of reminders only, but for the Trash: a late fee is emailed whatever they do. Nothing is said when
 *  what it hangs on couldn't be read. */
export function remindWords(on: boolean | null | undefined, inTrash: InTrash = false, held: RemindersHeld | null = ''): string {
  if (held === 'nobody') return 'There’s no email address on the deal, so no reminder can go.';
  if (on === false) return 'Reminders are off, so none goes to them unless you press Remind now.';
  if (on !== true) return '';
  if (inTrash) return `${inTrash === 'deleted' ? 'You deleted this customer' : 'Their website is in the Trash'}, so nothing goes to them unless you press Remind now.`;
  if (inTrash === null || held === null) return '';
  return held === 'unsent' ? 'Nothing shows that it was ever emailed to them, so no reminder goes until it has gone.'
    : held === 'done' ? 'No more reminders are planned, so none goes to them unless you press Remind now.'
    : held === 'claim' ? 'They say they paid, so no reminder goes until you press Confirm or Not received.'
    : held === 'removed' ? 'They’re off your contact list, so nothing goes to them unless you press Remind now.'
    : held === 'unsigned' ? 'They haven’t signed the agreement it goes with yet, so no reminder goes until they do.'
    : held === 'agreement_off' ? 'The agreement it came with isn’t out any more, so nothing goes to them unless you press Remind now.' : GOES;
}
/** The same for all the invoices a customer still owes, on their leaving list. */
export function remindWordsAll(on: boolean | null | undefined, inTrash: InTrash | undefined, held: Array<RemindersHeld | null>): string {
  const each = held.map((h) => remindWords(on, inTrash, h)), n = each.filter((w) => w === GOES).length;
  if (new Set(each).size < 2) return each[0] || '';
  if (each.includes('') || n) return n && !each.includes('') ? `Reminders go to them on their own for ${n} of these.` : '';
  const none = held.filter((h) => h === 'nobody').length;   // sales item 481: Remind now can't reach those either
  return `No reminder goes to them about these unless you press Remind now.${none ? ` For ${none} of them there’s no email address on the deal.` : ''}`;
}

// ── the steps behind them, as they went (sales item 401) ────────────────────
/** A step is ticked when it happened, never by its place in the row: Start building can be pressed before anyone signs
 *  or pays, and the path then said "Agreement, done". One that didn't happen says where it stands. "Not used" is how
 *  some studios work, with no agreement or no deposit, so it reads as a choice and never as something missing. What
 *  couldn't be read is "Not checked". A customer with no deal has no papers to go by and keeps the ticks they had. Pure. */
function ticked(f: NextFacts, s: NextStep): NextStep {
  if (!f.deal || s.state === 'closed') return s;
  const is = (list: Array<{ status?: unknown }>, status: string): boolean => list.some((x) => str(x.status || 'open') === status);
  const props = live(f.proposals).filter((p) => !replaced(p)), cons = live(f.contracts), inv = liveInvoices(f.invoices);
  // with no deposit asked for, their first payment is what lets building start: an invoice, or a monthly plan that is all they buy
  const deposits = inv.filter((i) => str(i.purpose) === 'deposit'), pays = deposits.length ? deposits : inv, open = pays.filter((i) => str(i.status || 'open') === 'open');
  const yes = props.find((p) => str(p.status) === 'accepted'), monthly = !deposits.length && !!yes && !!agreedPlan(props) && !proposalCents(yes) ? str(f.deal.retainer?.status) : '';
  const w = f.customer?.website || null, ours = str(w?.state) === 'ours' && !w?.in_trash, project = str(f.project?.status);
  const stands: Partial<Record<PathStep, string>> = {
    proposal: yes ? '' : is(props, 'sent') ? 'No answer yet' : is(props, 'declined') ? 'Declined' : is(props, 'draft') ? 'Not sent' : 'Not used',
    agreement: is(cons, 'signed') ? '' : is(cons, 'sent') ? 'Not signed' : is(cons, 'draft') ? 'Not sent' : 'Not used',
    deposit: is(pays, 'paid') || ['active', 'past_due', 'trialing'].includes(monthly) ? '' : open.some((i) => i.processing_since) ? 'On its way'
      : open.some((i) => i.not_sent !== true) || monthly === 'pending' ? 'Not paid' : deposits.length ? 'Not sent' : 'Not used',
    build: ours || project === 'complete' || project === 'archived' ? '' : project ? 'In progress' : f.deal.created_project_id ? 'Not checked' : 'Not used',
    golive: !f.customer ? 'Not checked' : ours && w?.live ? '' : str(w?.state) === 'elsewhere' ? 'Hosted elsewhere' : 'Not used',
  };
  const not = s.done.filter((p) => stands[p]);
  return not.length ? { ...s, done: s.done.filter((p) => !stands[p]), skipped: Object.fromEntries(not.map((p) => [p, stands[p]])) } : s;
}

// ── the rule ────────────────────────────────────────────────────────────────
/** A client's next job. Null when there is nothing to say (no deal and no customer). Pure.
 *  The path decides the job; while the path waits on the client or has nothing left, money
 *  that needs the studio comes first: an invoice past its due day, then one written and not
 *  sent. (The Invoices tab had its own "What's next" for these, a second next step.) */
export function nextStep(f: NextFacts): NextStep | null {
  const at = pathStep(f), s = at && ticked(f, at);
  if (!s || s.state === 'todo' || s.state === 'closed') return s;
  return moneyFirst(f, s) || s;
}

/** An overdue or unsent invoice, as the one job, on the path's current step. */
function moneyFirst(f: NextFacts, s: NextStep): NextStep | null {
  const today = dayOf(f.today);
  const inv = liveInvoices(f.invoices);
  const late = inv.filter((i) => waitsOnThem(i) && !!dayOf(i.due_date) && !!today && dayOf(i.due_date) < today)
    .sort((a, b) => (dayOf(a.due_date) < dayOf(b.due_date) ? -1 : 1))[0];
  if (late) {
    const amt = cents(late.amount_cents), held = heldOf(f, late), id = str(late.id) || null;
    return { ...s, state: 'todo', key: `${s.step}:overdue:${str(late.id)}`, title: `${invoiceName(late)} is overdue.`,
      words: [`${amt ? money(amt) + ' was' : 'It was'} due ${shortDay(dayOf(late.due_date))}.`, remindWords(f.invoice_reminders, f.in_trash, held)].filter(Boolean).join(' '),
      // nobody to remind, or something to look at or wait for first: the invoice's own row has both
      button: held && ['nobody', 'claim', 'unsigned', 'agreement_off', 'unsent'].includes(held) ? { label: 'See the invoice', act: 'see_invoice', id } : { label: 'Remind now', act: 'remind_invoice', id }, after: ['They pay: you get told.'] };
  }
  const notYet = partsNotYet(f, s);   // sales item 400
  const unsent = inv.find((i) => str(i.status || 'open') === 'open' && i.not_sent === true && !i.processing_since && !notYet.includes(i));
  if (unsent) {
    const amt = cents(unsent.amount_cents), day = shortDay(dayOf(unsent.due_date));
    const what = laterPart(unsent, f.invoices) ? (day ? `, due ${day}` : ', for when the work is done') : '';
    return { ...s, state: 'todo', key: `${s.step}:unsent:${str(unsent.id)}`, title: `${invoiceName(unsent)} is written and not sent yet.`,
      words: `${amt ? money(amt) + what + '. ' : ''}Check it, then send it.`, button: { label: 'Send the invoice', act: 'send_invoice', id: str(unsent.id) || null }, after: ['They pay: you get told.'] };
  }
  // sales item 374: a plan they agreed to that the retainer doesn't bill
  const short = planShort(f.proposals, f.deal?.retainer, f.recurring);
  if (short) return { ...s, state: 'todo', key: `${s.step}:planshort`, title: 'The retainer bills less than they agreed to.', words: `${short.words} ${short.fix}`,
    button: short.status === 'active' || short.status === 'trialing' ? { label: 'Change the amount', act: 'change_retainer' } : { label: 'See the retainer', act: 'monthly_care' }, after: [] };
  return null;
}

function pathStep(f: NextFacts): NextStep | null {
  const deal = f.deal && typeof f.deal === 'object' ? f.deal : null;
  if (!deal && !f.customer) return null;
  const stage = str(deal?.stage);
  const today = dayOf(f.today);

  if (deal && stage === 'lost') {
    return make('enquiry', 'closed', 'closed', 'Marked not a fit.', 'Their record stays, so you can pick it up again. Move it back under More.', null, [], 'lost', f, []);
  }

  // ── after the sale: they are a customer ──
  const converted = !!str(deal?.converted_client_id) || (!deal && !!f.customer);
  if (converted) {
    const s = f.by_hand && !deal ? onlyDone(f, afterSale(f)) : afterSale(f);
    return f.leaving ? leavingStep(f, f.leaving, s) : s;   // builder item 909
  }

  // ── the sale ──
  const props = live(f.proposals).filter((p) => !replaced(p));
  const cons = live(f.contracts).filter((c) => str(c.status) !== 'voided');
  const inv = liveInvoices(f.invoices);
  const deposit = inv.find((i) => str(i.purpose) === 'deposit') || null;
  const signed = cons.some((c) => str(c.status) === 'signed');
  const sentCon = cons.find((c) => str(c.status) === 'sent') || null;
  const draftCon = cons.find((c) => str(c.status) === 'draft') || null;
  const accepted = props.find((p) => str(p.status) === 'accepted') || null;
  // sales item 373: the accepted proposals the agreement here is for: the ones it recorded, else the ones one written
  // now starts with (never work already billed)
  const agreement = cons.find((c) => str(c.status) === 'signed') || draftCon, said = props.filter((p) => str(p.status) === 'accepted');
  const forIds = said.length > 1 && !signed && !recordedCovers(draftCon).length ? toAgree(live(f.proposals), said, live(f.invoices)).ids : null;
  const yes = forIds ? said.filter((p) => forIds.includes(str(p.id))) : said.length > 1 && recordedCovers(agreement).length ? proposalsOfAgreement(live(f.proposals), agreement) : said;
  // sales item 371: Needs you and the bell list this step in place of the notice, so a second yes says it is one here too
  const saidYes = said.length > 1 ? 'They accepted another proposal. Write the agreement.' : 'They said yes. Write the agreement.';
  const yesCents = yes.reduce((a, p) => a + proposalCents(p), 0);
  const fromYes = yes.length > 1 ? `It’s drafted from the ${yes.length} proposals they accepted.` : 'It’s drafted from the proposal they accepted.';
  const reminders = (i: NextInvoice): string => remindWords(f.invoice_reminders, f.in_trash, heldOf(f, i));

  // signed: the deposit, then building
  if (signed) {
    if (deposit && str(deposit.status || 'open') === 'open') {
      const amt = cents(deposit.amount_cents);
      if (deposit.processing_since) return make('deposit', 'waiting', 'paying', 'They signed. Their deposit payment is on its way.', `${amt ? money(amt) + ' is' : 'It is'} being paid now. Card and bank payments can take a few days to land.`, { label: 'See the invoice', act: 'see_invoice', id: str(deposit.id) || null }, [AFTER_PAY, AFTER_BOX], null, f);
      return make('deposit', 'waiting', 'deposit', 'They signed. The deposit invoice is waiting for them.', [`It’s for ${amt ? money(amt) : 'the deposit'}, and they were asked to pay it right after signing.`, reminders(deposit)].filter(Boolean).join(' '), { label: 'See the invoice', act: 'see_invoice', id: str(deposit.id) || null }, [AFTER_PAY, AFTER_BOX], null, f);
    }
    // a plan with no one-time price (sales item 329): the retainer is how they start paying
    const plan = agreedPlan(props);   // sales item 371: every agreed proposal's plan
    if (plan && !proposalCents(accepted as NextProposal) && !retainerSet(deal)) {
      return make('deposit', 'todo', 'retainer', 'They signed. Set up their monthly plan.', `They accepted ${planWords(plan)} in the proposal. Nothing is charged until they agree to it on Stripe’s page.`, { label: 'Set up the retainer', act: 'monthly_care' }, ['They agree to it: you get told, and the button becomes Start building.'], null, f);
    }
    // review S5: the agreement asks for a deposit and none is on the deal (it was voided, or never made): say so.
    // As the server decides it (depositPlanFor): a schedule's first part when they sign, else the signed words
    // asking for a deposit, and a one-time price to take it from.
    const signedCon = cons.find((c) => str(c.status) === 'signed') || null;
    const scheds = yes.filter((p) => proposalCents(p) > 0).map((p) => splitLineItems(p.line_items).meta.schedule);
    const asks = scheds.some((s) => Array.isArray(s) && s.length > 0 && str((s[0] as { when?: unknown })?.when) === 'sign')
      || ((!scheds.length || scheds.some((s) => !Array.isArray(s) || !s.length)) && /deposit/i.test(str(signedCon?.body)) && !/\bno deposit\b/i.test(str(signedCon?.body)));
    const priced = accepted ? yesCents > 0 : cents(deal?.expected_value_cents) > 0;
    if (!deposit && asks && priced) {
      return make('deposit', 'todo', 'missing', 'They signed. No deposit invoice is on this deal.', 'Their agreement asks for a deposit. Request it, or start building without one.', { label: 'Request a deposit', act: 'request_deposit' }, [AFTER_PAY, AFTER_BOX], null, f);
    }
    const paidDeposit = deposit && str(deposit.status) === 'paid';
    return make('build', 'todo', 'start', paidDeposit ? 'They paid the deposit. Start building.' : 'They signed. Start building.', 'Make their project and their website, and invite them to their portal. Only what’s ticked in the box is made or sent.', { label: 'Start building', act: 'start_building' }, ['Their project gets the usual steps, ready to work through.', 'A website is made only if you tick it, and nothing is published until you press Publish.'], 'won', f);
  }

  // won by hand or by the signature rule, not a customer yet: building is next
  if (stage === 'won' || stage === 'converted') {
    return make('build', 'todo', 'start', 'They’re ready. Start building.', 'Make their project and their website, and invite them to their portal. Only what’s ticked in the box is made or sent.', { label: 'Start building', act: 'start_building' }, ['A website is made only if you tick it, and nothing is published until you press Publish.'], 'won', f);
  }

  // the agreement is with them
  if (sentCon) {
    const amt = deposit ? cents(deposit.amount_cents) : 0;
    const words = deposit && waitsOnThem(deposit)
      ? `When they sign, they pay the ${amt ? money(amt) + ' ' : ''}deposit right there. The invoice went out with the agreement.`
      : 'You’ll be told when they sign.';
    const btn: NextButton = deposit ? { label: 'See the invoice', act: 'see_invoice', id: str(deposit.id) || null } : { label: 'See the agreement', act: 'see_agreement', id: str(sentCon.id) || null };
    return make('agreement', 'waiting', 'out', 'The agreement is with them.', words, btn, deposit ? [AFTER_SIGN, AFTER_PAY] : ['They sign: you get told.', AFTER_BOX], 'contract', f);
  }

  // a drafted agreement
  if (draftCon) {
    const why = str(draftCon.waits?.error);
    if (why === 'choose_first') {
      // the proposal lets them choose, so the agreement waits for their answer (sales item 178)
      const out = props.find((p) => str(p.status) === 'sent') || null;
      return make('proposal', 'waiting', 'choosing', 'The proposal is with them.', 'They choose first. The agreement you drafted goes out after they accept, priced from what they chose.', out ? { label: 'See the proposal', act: 'see_proposal', id: str(out.id) || null } : null, ['They accept: the next step is to send the agreement.'], 'proposal', f);
    }
    const remake = why === 'agreement_before_choice';
    return make('agreement', 'todo', remake ? 'remake' : 'send', accepted ? saidYes : 'The agreement is written. Check it, then send it.',
      remake ? 'The draft was written before they chose, so it is made again from what they accepted. Check it, then send. The deposit invoice goes with it.'
        : accepted ? `${fromYes} Check it, then send. The deposit invoice goes with it.` : 'Check it, then send. The deposit invoice goes with it.',
      { label: 'Check and send', act: remake ? 'write_agreement' : 'send_agreement', id: str(draftCon.id) || null }, [AFTER_SIGN, AFTER_PAY], null, f);
  }

  // they accepted: the agreement is next (sales item 369: never the Proposal sent tips)
  if (accepted) {
    const once = yesCents;
    return make('agreement', 'todo', 'write', saidYes,
      once ? `${fromYes} Check it, then send. The deposit invoice goes with it.` : `${fromYes} Check it, then send.`,
      { label: 'Check and send', act: 'write_agreement', id: str(accepted.id) || null }, once ? [AFTER_SIGN, AFTER_PAY] : ['They sign: you get told.', AFTER_BOX], null, f);
  }

  // the proposal
  const newest = props.find((p) => ['sent', 'declined', 'draft', 'withdrawn'].includes(str(p.status))) || null;
  if (newest && str(newest.status) === 'declined') {
    return make('proposal', 'todo', 'declined', 'They declined the proposal.', 'Revise it and send it again, or close the deal as not a fit on the Pipeline.', { label: 'Revise the proposal', act: 'revise_proposal', id: str(newest.id) || null }, ['You send the new version: they get the same link, now showing it.'], null, f);
  }
  const sent = props.find((p) => str(p.status) === 'sent') || null;
  if (sent) {
    // its link closes at a moment, not a day. The day was cut from it on London's clock, so one sent after 4 PM in Burbank was
    // still "with them" here, and missing from Home, for a day after its link had closed (builder item 735)
    if (Date.parse(str(sent.expires_at)) < Date.parse(str(f.now) || `${today}T00:00:00Z`)) {
      return make('proposal', 'todo', 'expired', 'The proposal expired before they answered.', 'Its link no longer opens. Revise it and send it again.', { label: 'Revise the proposal', act: 'revise_proposal', id: str(sent.id) || null }, ['You send the new version: they get the same link, now showing it.'], null, f);
    }
    const seen = dayOf(sent.first_viewed_at);
    return make('proposal', 'waiting', 'out', 'The proposal is with them.', seen ? 'They have opened it. You’ll be told when they answer.' : 'They haven’t opened it yet. You’ll be told when they answer.', { label: 'See the proposal', act: 'see_proposal', id: str(sent.id) || null }, ['They accept: you get told, and the agreement is written from it for you to check.', 'They decline: you get told what would make it a yes.'], 'proposal', f);
  }
  const draft = props.find((p) => str(p.status) === 'draft') || null;
  if (draft) {
    return make('proposal', 'todo', 'send', 'The proposal is written. Check it, then send it.', 'They get a link to read it and accept it online.', { label: 'Check and send', act: 'send_proposal', id: str(draft.id) || null }, ['They accept: you get told, and the agreement is written from it for you to check.'], null, f);
  }

  // money on a deal with no paperwork (builder item 812: not New lead, not $0)
  if (inv.length) {
    // sales item 400: a plan's later payment waits its turn here too, unless it is all the money there is on the deal
    const now = inv.filter((i) => i.not_sent !== true || !laterPart(i, f.invoices)), counts = now.length ? now : inv;
    const unsent = counts.find((i) => str(i.status || 'open') === 'open' && i.not_sent === true) || null;
    if (unsent) return make('deposit', 'todo', 'unsent', 'An invoice is written and not sent yet.', `${cents(unsent.amount_cents) ? money(cents(unsent.amount_cents)) + ', n' : 'N'}ot sent yet. Check it, then send it.`, { label: 'Send the invoice', act: 'send_invoice', id: str(unsent.id) || null }, ['They pay: you get told.'], null, f);
    const open = counts.find((i) => str(i.status || 'open') === 'open') || null;
    if (open) return make('deposit', 'waiting', 'invoice', 'An invoice is with them.', [`${cents(open.amount_cents) ? money(cents(open.amount_cents)) + ' is' : 'It is'} waiting to be paid.`, open.processing_since ? '' : reminders(open)].filter(Boolean).join(' '), { label: 'See the invoice', act: 'see_invoice', id: str(open.id) || null }, [AFTER_PAY], null, f);
    return make('build', 'todo', 'start', 'They paid. Start building.', 'Make their project and their website, and invite them to their portal. Only what’s ticked in the box is made or sent.', { label: 'Start building', act: 'start_building' }, ['A website is made only if you tick it, and nothing is published until you press Publish.'], null, f);
  }

  // the enquiry
  if (f.awaiting_reply && (stage === 'lead' || !stage)) {
    return make('enquiry', 'todo', 'reply', 'They wrote to you. Reply.', 'A quick answer the same day wins most work.', { label: 'Reply', act: 'reply' }, ['You reply: the next step is the proposal, started from what they asked for.'], 'lead', f);
  }
  // builder item 818: the tips are for writing it (what's in, the budget, send it while it's fresh). A deal still at New
  // lead showed the New lead ones, "Reply the same day", under a step with nothing to reply to
  return make('proposal', 'todo', 'write', 'Write the proposal.', 'Start it from what they asked for. They can read it and accept it online.', { label: 'Write the proposal', act: 'write_proposal' }, ['You send it: they get a link to read it and accept it.', 'They accept: the agreement is written from it for you to check.'], 'qualified', f);
}

/** Sales item 379: a customer added by hand showed Enquiry, Proposal, Agreement and Deposit ticked, though none of it
 *  happened. Their path ticks only what is there: a website made here (or a finished project), live, and care running. */
function onlyDone(f: NextFacts, s: NextStep): NextStep {
  const w = f.customer?.website, ours = str(w?.state) === 'ours' && !w?.in_trash, project = str(f.project?.status);
  const real: Partial<Record<PathStep, boolean>> = { build: ours || project === 'complete' || project === 'archived', golive: ours && !!w?.live, lookafter: true };
  return { ...s, done: s.done.filter((p) => !!real[p]) };
}

/** Builder item 909: each chore on the leaving list (routes/customer_ending.ts), as the job to do. */
const CHORE: Record<string, string> = {
  invoice: 'Send their final invoice.', retainer: 'Cancel their retainer.', recurring: 'Stop their recurring invoices.', report: 'Turn off their report and reminders.',
  pack: 'Send their hand-over pack.', site: 'Keep their website up until their last day.', portal: 'Keep their portal open for the pack.',
};
/** Somebody is leaving: the next step is the next chore on their leaving list, and with none left it asks for nothing.
 *  It said "Finish their website and publish it." for a customer whose last day had passed. */
function leavingStep(f: NextFacts, l: NonNullable<NextFacts['leaving']>, s: NextStep): NextStep {
  const day = shortDay(dayOf(l.last_day)), when = l.ended ? `Your work together ended ${day}.` : `Their last day is ${day}.`;
  const on = { ...s, after: [], note_stage: null };
  if (l.chore) return { ...on, state: 'todo', key: `${s.step}:leaving:${l.chore.key}`, title: l.ended && l.chore.key === 'site' ? 'Say what becomes of their website.' : CHORE[l.chore.key] || 'Finish their leaving list.', words: `${when} ${l.chore.words}`.trim(), button: { label: 'See their leaving list', act: 'open_leaving' } };
  return { ...on, state: 'done', key: `${s.step}:leaving:done`, title: l.ended ? when : 'Their leaving list is done.', words: l.ended ? 'Everything on their leaving list is done.' : when, button: null };
}

/** After the sale: building, going live, looking after. */
function afterSale(f: NextFacts): NextStep {
  const deal = f.deal && typeof f.deal === 'object' ? f.deal : null;
  const w = f.customer?.website || null;
  const wState = str(w?.state);
  const siteId = str(w?.site_id) || null;
  const proj = f.project || null;
  const projDone = str(proj?.status) === 'complete' || str(proj?.status) === 'archived';
  const care = !!f.care_active || ['active', 'past_due', 'trialing'].includes(str(deal?.retainer?.status)) || live(f.recurring as Array<{ status?: unknown; deleted_at?: unknown }> | null).some((r) => str(r.status) === 'active');
  // sales item 329: the plan they accepted in the proposal, when there is one, is the monthly care to set up
  const plan = agreedPlan(f.proposals);   // sales item 371
  const careUnknown = f.care_active === null && !care;   // review M4: never "set up monthly care" from a read that failed
  const lookAfter = (): NextStep => care
    ? make('lookafter', 'done', 'care', 'Their monthly care is running.', 'Nothing waits on you right now.', proj?.id ? { label: 'Open their project', act: 'open_project', id: str(proj.id) } : null, [], 'won', f, [...PATH])
    : careUnknown
      ? make('lookafter', 'done', 'unknown', 'Looking after them.', 'Their monthly plan couldn’t be checked just now.', proj?.id ? { label: 'Open their project', act: 'open_project', id: str(proj.id) } : null, [], 'won', f)
    : str(deal?.retainer?.status) === 'pending'
      ? make('lookafter', 'waiting', 'care', 'Their monthly plan is waiting for their yes.', 'They agree to it on Stripe’s page, and you get told when they do.', { label: 'See the plan', act: 'monthly_care' }, [], 'won', f)
      : plan
        ? make('lookafter', 'todo', 'care', 'Set up their monthly plan.', `They accepted ${planWords(plan)} in the proposal. Nothing is charged until they agree to it.`, { label: 'Set up the retainer', act: 'monthly_care' }, ['They agree to it: you get told, and it runs each ' + plan.every + '.'], 'won', f)
        : make('lookafter', 'todo', 'care', 'Set up their monthly care.', 'A monthly plan keeps their site looked after and paid for, with a report each month.', { label: 'Set up monthly care', act: 'monthly_care' }, ['Nothing is charged until they agree to the plan.'], 'won', f);

  // no customer facts (a caller with the deal alone): their page has the rest
  if (!f.customer) {
    if (projDone) return lookAfter();
    return make('build', 'todo', 'project', 'They’re your customer. Build their project.', 'Their project, website and portal are on their page.', proj?.id || str(deal?.created_project_id) ? { label: 'Open their project', act: 'open_project', id: str(proj?.id || deal?.created_project_id) || null } : { label: 'Start building', act: 'start_building' }, [], 'won', f);
  }
  // their website, ours and not live yet: go live
  if (wState === 'ours' && !w?.in_trash && !w?.live) {
    const left = Number(w?.left);
    const known = Number.isFinite(left) && left >= 0 && w?.left !== null && w?.left !== undefined && w?.left !== '';
    if (known && left > 0) return make('golive', 'todo', 'finish', `Finish ${left} thing${left === 1 ? '' : 's'} on their website.`, 'Then the button turns into Publish.', { label: `Finish ${left} thing${left === 1 ? '' : 's'}`, act: 'finish_site', id: siteId }, ['You publish: it goes live, and you can undo it from the receipt.'], 'won', f);
    if (known) return make('golive', 'todo', 'publish', 'Their website is ready to publish.', 'Have a last look, then press Publish on their website.', { label: 'Publish', act: 'finish_site', id: siteId }, ['You publish: it goes live, and you can undo it from the receipt.'], 'won', f);
    return make('golive', 'todo', 'site', 'Finish their website and publish it.', 'It shows what’s left before it can go live.', { label: 'Open their website', act: 'finish_site', id: siteId }, ['You publish: it goes live, and you can undo it from the receipt.'], 'won', f);
  }
  // live, or their website lives on its own host: look after them
  if ((wState === 'ours' && !!w?.live && !w?.in_trash) || wState === 'elsewhere') return lookAfter();
  // their website went to the Trash on Sites
  if (w?.in_trash) return make('build', 'todo', 'trash', 'Their website is in the Trash.', 'Restore it from the Trash on Sites to carry on, for 90 days after it went there.', { label: 'Open the Trash', act: 'open_trash' }, [], 'won', f);
  // no website yet
  if (projDone) return lookAfter();
  return make('build', 'todo', 'website', 'Make their website when you’re ready.', 'Their name and business are filled in. Nothing is published, and nobody is emailed.', { label: 'Start building', act: 'start_building' }, ['You tick what to make: their website, a portal invite.', 'Nothing is published until you press Publish.'], 'won', f);
}

/** Where Home's row for this job goes: the client's page, which opens on the next step. */
export function nextHref(f: { deal?: { id?: unknown } | null; customer?: { client_id?: unknown } | null }): string {
  const d = str(f.deal?.id), c = str(f.customer?.client_id);
  if (/^[0-9a-f-]{36}$/i.test(d)) return `/crm.html?deal=${encodeURIComponent(d)}&next=1`;
  if (/^[0-9a-f-]{36}$/i.test(c)) return `/crm.html?client_id=${encodeURIComponent(c)}&next=1`;
  return '/customers.html';
}
