// ── "End our work together", on a customer's record (sales list item 262) ──────────────────
// The Nov 29 whole-product check (18-holistic-operations.md, gap 7): a client leaving was five
// separate chores in five places, and nothing checked that the billing had stopped, so a client who
// left could keep being charged or keep getting "your monthly report". Now the studio picks the
// last day on the customer's record and works through one list:
//   invoice    the final invoice sent: one sent since the list began, or "Nothing more to bill"
//   retainer   every retainer on their deals cancelled at the end of the period already paid for;
//              one they never approved has its link switched off
//   recurring  every recurring invoice stopped
//              (either of these two: a job of one of their other people is named with that person, and
//              ended or left running by a press of its own, never by the first press, sales item 453)
//   report     their monthly report off, and the reminders about what waits for them off
//   pack       their hand-over pack emailed (routes/handover_pack.ts), or handed over another way
//   site       their website stays up until the day: builder item 534's "Client is leaving" on
//              Sites, without its email (the pack is its own step), so its daily watch says when
//              their domain moves and when the day comes
//   portal     their portal stays open for the pack 30 days past the day; Delete customer waits
// Each step is a button the studio presses. Nothing is sent or cancelled by itself, nothing here
// runs on a schedule, and a step with nothing to do (no retainer, no website) is done already.
// Once the day has passed and every step is done, the customer reads "Past client" (their record
// and Customers); until then "Leaving Dec 31", then "Ended Dec 31, 2 steps left". "They're staying"
// calls it off: the list goes and the website's last day is cleared, and nothing that was cancelled
// starts again by itself.
//   GET    /sales/customers/:id/ending          the list (?today= the page's own day)
//   POST   /sales/customers/:id/ending          { last_day } begin, or move the day
//   DELETE /sales/customers/:id/ending          they're staying
//   POST   /sales/customers/:id/ending/:step    { how } press one step's button
// Before migration 0395 there's nowhere to keep it, and it says so.
import { json } from '../../_shared/http.ts';
import { dealsOfCustomer, dealsOfCustomerForStudio, nobodySignsIn } from '../lib/customer_invoices.ts';
import { ownPeople } from '../lib/own_person.ts';
import { mustRows, ReadFailed, svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing as missingTable } from '../lib/table_missing.ts';   // builder item 868
import { can, studioMember } from '../agency/auth.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { normalizePortal, applyClientChange, forgetPortalOff } from '../lib/portal_settings.ts';
import { callerToday } from '../lib/sales_lifecycle.ts';
import { shortDay, longDay } from '../lib/client_leaving.ts';
import { TRASH_DAYS } from '../lib/site_trash.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { stripeConfigured, cancelSubscriptionAtPeriodEnd, deactivatePaymentLink } from '../commerce/stripe.ts';
import { mergeRetainerState, retainerSubscriptionIds, cancelRetainerSubscriptions, updateRetainer, type RetainerState } from '../commerce/retainers.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { studioZone } from '../lib/studio_clock.ts';
import { dayWords } from '../lib/day_in.ts';   // builder item 735
import { remindWordsAll, type InTrash, type RemindersHeld } from '../lib/next_step.ts';
import { customerInTrash, heldReminders, remindersOn } from '../lib/reminders_go.ts';   // builder item 750

export const ENDING_STEPS = ['invoice', 'retainer', 'recurring', 'report', 'pack', 'site', 'portal'] as const;
export type EndingStepKey = typeof ENDING_STEPS[number];
/** Their portal stays open this many days past the last day, so they can fetch the pack. */
export const PORTAL_MORE_DAYS = 30;
/** The furthest a last day can be set. */
export const ENDING_MAX_DAYS = 365;
const DAY_MS = 86_400_000;

export const STEP_TITLES: Readonly<Record<EndingStepKey, string>> = Object.freeze({
  invoice: 'Final invoice sent',
  retainer: 'Retainer cancelled at the period’s end',
  recurring: 'Recurring invoices stopped',
  report: 'Report and reminders off',
  pack: 'Hand-over pack sent',
  site: 'Website up until their last day',
  portal: 'Portal open for the pack for 30 more days',
});

export interface StepMark { at: string; by?: string | null; how?: string; [k: string]: unknown }
export interface EndingRow {
  id: string; last_day: string; portal_until?: string | null; steps?: Partial<Record<EndingStepKey, StepMark>> | null;
  started_at: string; started_by?: string | null; done_at?: string | null;
}
export interface EndingFacts {
  /** the studio's zone (builder item 735): a moment on the list is said as its day there */
  tz?: string;
  /** whose, on any of these three: the name of one of their people whose own job it is on (sales item 453), '' for theirs */
  /** their invoices: on their deals, or naming them */
  invoices: Array<{ id: string; number?: number | null; title?: string | null; amount_cents?: number | null; status?: string | null; first_sent_at?: string | null; stripe_url?: string | null; link_gen?: number | null; processing_since?: string | null; deal_id?: string | null; whose?: string }>;
  /** the deal a final invoice goes on (their newest that made them a customer, else their newest), null: they have none */
  bill_deal: string | null;
  retainers: Array<{ deal_id: string; title: string; status: string; amount_cents: number; interval: string; ends_at?: string | null; extras: number; whose?: string }>;
  recurring: Array<{ id: string; deal_id: string; title: string; status: string; whose?: string }>;
  /** their workspace (one per customer record): a website of ours (hosted), or not */
  workspace: { id: string; hosted: boolean; published?: boolean; offline?: boolean } | null;
  /** their workspace on the studio's Sites list, and its last day there (builder item 534); null: not on it */
  on_list: { status: string; leaving_until: string | null } | null;
  /** the studio's switch for invoice reminders, and whether they are in the Trash, where none goes: null when not read */
  invoice_reminders?: boolean | null;
  in_trash?: InTrash;
  /** what else keeps an open invoice's reminders back, by its id (lib/reminders_go.ts heldReminders) */
  reminders_held?: Record<string, RemindersHeld | null>;
  report_on: boolean | null;
  reminders_on: boolean | null;
  pack: { sent_at: string | null; can_email: boolean } | null;
  /** the steps whose read failed: they are never ticked, or pressed, on a guess (sales item 388) */
  unread?: Partial<Record<EndingStepKey, true>>;
}
/** `day`: the button wants a day picked beside it, sent as `until` (sales item 467). */
export interface StepButton { how: string; label: string; href?: string; confirm?: string; day?: boolean }
export interface StepView { key: EndingStepKey; title: string; done: boolean; none: boolean; words: string; buttons: StepButton[] }

const money = (cents: unknown) => '$' + ((Number(cents) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: (Number(cents) || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });
const invNo = (n: unknown) => { const v = Math.trunc(Number(n)); return v > 0 ? '#' + String(v).padStart(4, '0') : ''; };
const invName = (i: { number?: unknown; title?: unknown }) => { const no = invNo(i.number), t = String(i.title || '').trim(); return no ? (t && t.toLowerCase() !== 'invoice' ? `${no} · ${t}` : `Invoice ${no}`) : (t || 'An invoice'); };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** A day `n` days after a YYYY-MM-DD day. Pure. */
export function addDays(day: string, n: number): string {
  const t = Date.parse(String(day).slice(0, 10) + 'T12:00:00Z');
  return Number.isFinite(t) ? new Date(t + n * DAY_MS).toISOString().slice(0, 10) : String(day);
}
const sentInvoice = (i: { status?: string | null; first_sent_at?: string | null; stripe_url?: string | null; link_gen?: number | null; processing_since?: string | null }) =>
  !!(i.first_sent_at || i.stripe_url || Number(i.link_gen) > 0 || i.processing_since);

const OFF = 'Their website is offline.', SITES_SAYS = 'Sites says so, and tells you when their domain moves to its new host.';

/** Why a last day can't be kept, in a sentence, or null when it can. `today` is YYYY-MM-DD. Pure. */
export function lastDayProblem(day: unknown, today: string): string | null {
  const d = String(day ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d + 'T00:00:00Z')) || new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d) return 'Pick their last day.';
  if (d < today) return 'Pick a day from today on.';
  if (Date.parse(d + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z') > ENDING_MAX_DAYS * DAY_MS) return 'Pick a day within a year.';
  return null;
}

// Sales item 453: somebody else's plan or recurring invoice, told apart from theirs and pressed by its own id
/** What was left running on a step, by id. */
const keptOn = (m?: StepMark | null) => new Set((Array.isArray(m?.kept) ? m!.kept as unknown[] : []).map(String));
const brief = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
/** "Robin Helper’s Side job", short enough for a button. */
const theirsBrief = (r: { whose?: string; title?: string }, none: string) => `${brief(r.whose || '', 26)}’s ${brief(r.title || none, 30)}`;
const own = (r: { whose?: string }) => (r.whose ? `${r.whose}’s own, ` : '');
const leftWords = (rs: Array<{ whose?: string; title?: string }>, none: string) => rs.map((r) => `${own(r)}${r.title || none}, keeps running, as you said.`);
const runsOn = (r: EndingFacts['retainers'][number]) => (r.status !== 'canceled' && !r.ends_at) || r.extras > 0;
const goesOut = (r: EndingFacts['recurring'][number]) => r.status === 'active' || r.status === 'paused';

/** The list, one line per step: done or not, nothing to do, its words and its buttons. Pure. */
export function endingSteps(e: EndingRow, f: EndingFacts, today = ''): StepView[] {   // `today`: the studio's own day, which tells a last day still ahead from one gone by
  const marks = e.steps || {};
  const when = shortDay(e.last_day), over = !!today && today > e.last_day;
  const view = (key: EndingStepKey, done: boolean, none: boolean, words: string, buttons: StepButton[] = []): StepView => ({ key, title: STEP_TITLES[key], done, none, words, buttons: done ? [] : buttons });
  const out: StepView[] = [];
  const unread = f.unread || {}, UNREAD = 'We couldn’t read this just now, so we can’t say if it’s done. Refresh to check again.';

  // ── the final invoice ──
  if (unread.invoice) out.push(view('invoice', false, false, UNREAD));
  else {
    const theirs = f.invoices.filter((i) => !i.whose);   // one on another person's own job isn't their final invoice, though it is in what they owe
    const since = theirs.filter((i) => i.first_sent_at && String(i.first_sent_at) >= String(e.started_at)).sort((a, b) => String(b.first_sent_at).localeCompare(String(a.first_sent_at)))[0];
    // sales item 393: a payment on its way isn't waiting to be paid; it is said on its own, as the portal does
    const open = f.invoices.filter((i) => String(i.status || 'open') === 'open' && sentInvoice(i) && !i.processing_since);
    const way = f.invoices.filter((i) => String(i.status || 'open') === 'open' && i.processing_since).reduce((n, i) => n + (Number(i.amount_cents) || 0), 0);
    const draft = theirs.find((i) => String(i.status || 'open') === 'open' && !sentInvoice(i));
    const owed = (open.length ? ` ${plural(open.length, 'invoice is', 'invoices are')} still waiting to be paid, ${[money(open.reduce((n, i) => n + (Number(i.amount_cents) || 0), 0)) + '.', remindWordsAll(f.invoice_reminders, f.in_trash, open.map((i) => (f.reminders_held ? f.reminders_held[i.id] ?? null : '')))].filter(Boolean).join(' ')}` : '') + (way > 0 ? ` A payment of ${money(way)} is on its way.` : '');
    if (since) out.push(view('invoice', true, false, `${invName(since)} went ${dayWords(since.first_sent_at, f.tz)}.${owed}`));
    else if (marks.invoice?.how === 'nothing') out.push(view('invoice', true, false, `You said there’s nothing more to bill.${owed}`));
    else {
      const buttons: StepButton[] = [];
      if (f.bill_deal) buttons.push(draft && draft.deal_id
        ? { how: 'link', label: 'Open the draft', href: `/crm.html?deal=${encodeURIComponent(String(draft.deal_id))}&tab=billing` }
        : { how: 'link', label: 'Make the final invoice', href: `/crm.html?deal=${encodeURIComponent(f.bill_deal)}&tab=billing&act=invoice` });
      buttons.push({ how: 'nothing', label: 'Nothing more to bill' });
      const lead = draft ? `${invName(draft)} is a draft nobody has sent.` : f.bill_deal ? 'No invoice has gone since you began this list.' : 'They have no deal to bill on.';
      out.push(view('invoice', false, false, `${lead}${owed}`, buttons));
    }
  }

  // ── the retainer ──
  if (unread.retainer) out.push(view('retainer', false, false, UNREAD));
  else {
    const live = f.retainers.filter((r) => r.status !== 'canceled' || r.extras > 0);
    const left = keptOn(marks.retainer), ends = live.filter(runsOn), running = ends.filter((r) => !r.whose), apart = ends.filter((r) => r.whose && !left.has(r.deal_id));
    const ending = live.filter((r) => !!r.ends_at && r.status !== 'canceled' && !r.extras);
    const per = (r: { interval: string }) => (r.interval === 'year' ? 'a year' : 'a month');
    if (!live.length) out.push(view('retainer', true, true, f.retainers.length ? 'Every retainer is cancelled.' : 'No retainer.'));
    else {
      const endWords = [...ending.map((r) => `${r.title || 'Their retainer'} ends ${dayWords(r.ends_at, f.tz)}, then nothing more is charged.`), ...leftWords(ends.filter((r) => r.whose && left.has(r.deal_id)), 'a retainer')].join(' ');
      if (!running.length && !apart.length) out.push(view('retainer', true, false, endWords));
      else {
        const runWords = [...running, ...apart].map((r) => `${own(r)}${r.title || 'Their retainer'}, ${money(r.amount_cents)} ${per(r)}${r.status === 'pending' ? ', waiting for their approval' : r.status === 'past_due' ? ', its last charge failed' : ''}${r.extras > 0 ? (r.status === 'canceled' || r.ends_at ? ', a second approval of it still charging' : ', and a second approval of it') : ''}`).join('; ');
        const ask = (onlyLinks: boolean) => (onlyLinks ? 'Their approval link stops working, so it can never start charging. Nothing has been charged.' : 'It stops at the end of the period they’ve already paid for: nothing more is charged, and nothing is refunded. It can’t be undone; a new retainer would need their approval again.');
        const onlyLinks = running.every((r) => r.status === 'pending'), named = apart.length ? (running.length === 1 ? brief(running[0].title || 'their retainer', 40) : 'their own') : '';
        out.push(view('retainer', false, false, `Still running: ${runWords}.${endWords ? ' ' + endWords : ''}`, [
          ...(running.length ? [{ how: `end:${running.map((r) => r.deal_id)}`, label: onlyLinks ? `Switch the approval link off${named ? ` for ${named}` : ''}` : `Cancel ${named ? named + ' ' : ''}at the period’s end`, confirm: ask(onlyLinks) }] : []),
          ...apart.flatMap((r) => [
            { how: `end:${r.deal_id}`, label: r.status === 'pending' ? `Switch off the link for ${theirsBrief(r, 'retainer')}` : `Cancel ${theirsBrief(r, 'retainer')}${running.length ? ' too' : ''}`, confirm: `This one is ${r.whose}’s own. ${ask(r.status === 'pending')}` },
            { how: `keep:${r.deal_id}`, label: `Leave ${theirsBrief(r, 'retainer')} running` },
          ]),
        ]));
      }
    }
  }

  // ── recurring invoices ──
  if (unread.recurring) out.push(view('recurring', false, false, UNREAD));
  else {
    const left = keptOn(marks.recurring), going = f.recurring.filter(goesOut), running = going.filter((r) => !r.whose), apart = going.filter((r) => r.whose && !left.has(r.id));
    const stopped = !!marks.recurring && marks.recurring.how !== 'keep', stay = leftWords(going.filter((r) => r.whose && left.has(r.id)), 'a recurring invoice').join(' ');
    if (!running.length && !apart.length) out.push(view('recurring', true, !stopped && !stay, stay ? `${stopped ? 'Stopped. ' : ''}${stay}` : stopped ? 'Stopped. No more invoices go out on a schedule.' : 'No recurring invoices.'));
    else out.push(view('recurring', false, false, `${plural(running.length + apart.length, 'recurring invoice still runs', 'recurring invoices still run')}: ${apart.length ? [...running, ...apart].map((r) => `${own(r)}${r.title || 'Recurring invoice'}`).join('; ') : running.map((r) => r.title || 'Recurring invoice').join(', ')}.${stay ? ' ' + stay : ''}`, [
      ...(running.length ? [{ how: `stop:${running.map((r) => r.id)}`, label: running.length > 1 ? (apart.length ? 'Stop their own' : 'Stop them') : apart.length ? `Stop ${brief(running[0].title || 'their own', 40)}` : 'Stop it', confirm: 'No more invoices go out on a schedule. Invoices already sent stay as they are.' }] : []),
      ...apart.flatMap((r) => [
        { how: `stop:${r.id}`, label: `Stop ${theirsBrief(r, 'recurring invoice')}${running.length ? ' too' : ''}`, confirm: `This one is ${r.whose}’s own. No more invoices go out on its schedule. Invoices already sent stay as they are.` },
        { how: `keep:${r.id}`, label: `Leave ${theirsBrief(r, 'recurring invoice')} running` },
      ]),
    ]));
  }

  // ── the monthly report and the reminders ── (the portal's step is unread only when their workspace is)
  const nothingHere = !f.workspace && !unread.portal;
  if (nothingHere) out.push(view('report', true, true, 'They have no website or portal here, so there’s no report and no reminders.'));
  else if (unread.report) out.push(view('report', false, false, UNREAD));
  else {
    const off = f.report_on === false && f.reminders_on === false;
    const words = `Their monthly report is ${f.report_on ? 'on' : 'off'}, and reminders about what waits for them are ${f.reminders_on ? 'on' : 'off'}.`;
    out.push(view('report', off, false, off ? 'Both off. They get no report and no reminders.' : words, [{ how: 'off', label: 'Turn both off' }]));
  }

  // ── the hand-over pack ──
  if (nothingHere) out.push(view('pack', true, true, 'No website or portal here, so there’s no pack.'));
  else if (unread.pack || !f.workspace || !f.pack) out.push(view('pack', false, false, UNREAD));
  else {
    const sent = f.pack.sent_at && String(f.pack.sent_at) >= String(e.started_at) ? String(f.pack.sent_at) : '';
    if (sent) out.push(view('pack', true, false, `Emailed ${dayWords(sent, f.tz)}. They download it from Account in their portal.`));   // builder 803: the pack moved to the portal's Account page
    else if (marks.pack?.how === 'by_hand') out.push(view('pack', true, false, 'You handed it over yourself.'));
    else {
      const buttons: StepButton[] = [];
      if (f.pack.can_email) buttons.push({ how: 'email', label: 'Email them the pack' });
      buttons.push({ how: 'by_hand', label: 'I handed it over myself' });
      out.push(view('pack', false, false, f.pack.can_email ? `Not sent yet. ${f.workspace.hosted ? 'It’s drawn from their live website, with their' : 'It has their'} files, domain, customers and invoices.` : 'There’s no email on their record, so download it with Hand-over pack and give it to them.', buttons));
    }
  }

  // ── the website stays up until the day (builder item 534) ──
  // a website taken offline on Sites already is never said to be up, or to stay up
  const made = f.workspace?.published !== false, off = made && !!f.workspace?.offline, up = made && !off;
  if (nothingHere || f.workspace?.hosted === false) out.push(view('site', true, true, 'No website of yours to keep up.'));
  else if (unread.site) out.push(view('site', false, false, UNREAD));
  else if (!f.on_list) out.push(view('site', true, true, 'Their website isn’t on your Sites list, so there’s nothing to keep up from here.'));
  else if (f.on_list.status === 'trashed') out.push(view('site', true, true, 'Their website is already in the Trash.'));
  // sales item 467: once the day has passed there is nothing left to keep up until; the step asks what becomes of the
  // website, and each answer finishes it. It asked for the day gone by, which Sites refuses, for good.
  else if (over && f.on_list.leaving_until && f.on_list.leaving_until >= e.last_day) out.push(view('site', true, false, f.on_list.leaving_until >= today
    ? `${off ? OFF : `It stays up until ${shortDay(f.on_list.leaving_until)}.`} ${SITES_SAYS}`
    : `${off ? OFF : `It stayed up until ${shortDay(f.on_list.leaving_until)}.`} Sites tells you when it can go to the Trash.`));
  else if (over && marks.site?.how === 'leave' && marks.site.for === e.last_day) out.push(view('site', true, false, up ? 'You left it up as it is.' : 'You left it as it is.'));
  else if (over) {
    out.push(view('site', false, false, up ? 'Their website is still up. Move it to the Trash, keep it up until a later day, or leave it as it is.' : `Their website ${made ? 'is offline' : 'was never published'}, and it’s still on Sites. Move it to the Trash, or leave it as it is.`, [
      { how: 'trash', label: 'Move it to the Trash', confirm: `${up ? 'It goes offline now: visitors see a short “temporarily offline” page, and its owner is emailed. ' : made ? 'Its owner is emailed. ' : ''}You can restore it from the Trash on Sites for ${TRASH_DAYS} days. After that it’s deleted for good.` },
      ...(up ? [{ how: 'keep', label: 'Keep it up until then', day: true }] : []),
      { how: 'leave', label: 'Leave it as it is' },
    ]));
  }
  else if (f.on_list.leaving_until === e.last_day) out.push(view('site', true, false, `${off ? OFF : `It stays up until ${when}.`} ${SITES_SAYS}`));
  else if (off) out.push(view('site', true, true, 'Their website is offline already, so there’s nothing to keep up.'));
  else out.push(view('site', false, false, f.on_list.leaving_until ? `Sites has ${shortDay(f.on_list.leaving_until)} as its last day.` : 'Sites doesn’t know their last day yet, so nothing keeps it up for them.', [{ how: 'keep', label: `Keep it up until ${when}` }]));

  // ── their portal, open for the pack ──
  if (nothingHere) out.push(view('portal', true, true, 'They have no portal.'));
  else if (unread.portal) out.push(view('portal', false, false, UNREAD));
  else {
    const want = addDays(e.last_day, PORTAL_MORE_DAYS), until = e.portal_until && e.portal_until >= want ? e.portal_until : want;
    if (over && until < today) out.push(view('portal', true, !e.portal_until, `It closed after ${shortDay(until)}.`));   // sales item 467: nor is it asked to stay open until a day gone by
    else if (e.portal_until && e.portal_until >= want) out.push(view('portal', true, false, `Open until ${shortDay(e.portal_until)} for their pack. Delete customer waits until then.`));
    else out.push(view('portal', false, false, `Keep it open until ${shortDay(want)} so they can download their pack.`, [{ how: 'keep', label: `Keep it open until ${shortDay(want)}` }]));
  }
  return out;
}

/** What the customer reads: Leaving until the day, then Ended while steps are left, then Past client. Pure. */
export function endingStatus(e: EndingRow | null | undefined, left: number | null, today: string): { key: 'customer' | 'leaving' | 'ended' | 'past'; words: string } {
  if (!e) return { key: 'customer', words: 'Customer' };
  if (today <= e.last_day) return { key: 'leaving', words: `Leaving ${shortDay(e.last_day)}` };
  // the row alone (Customers, the record's header): done_at says the list was last seen all done
  const n = left === null ? (e.done_at ? 0 : -1) : left;
  if (n === 0) return { key: 'past', words: 'Past client' };
  return { key: 'ended', words: `Ended ${shortDay(e.last_day)}` };   // builder item 909: said one way everywhere; the next step names what is left
}

// ═══ the reads ═══════════════════════════════════════════════════════════════════════════
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
const one = (r: { ok?: boolean; json?: unknown } | null | undefined): any => rows(r)[0] || null;
const nowIso = () => new Date().toISOString();
const notYours = (cors: Record<string, string>) => json({ error: 'not_found', message: 'That customer isn’t one of yours.' }, 404, cors);
const unavailable = (cors: Record<string, string>) => json({ error: 'unavailable', message: 'Ending your work together needs one database step first.' }, 503, cors);

async function isStudioCustomer(studioSiteId: string, clientId: string): Promise<boolean> {
  if (!UUID_RE.test(String(studioSiteId)) || !UUID_RE.test(String(clientId))) return false;
  // builder 888: unread isn't "not yours"; it stops, and index.ts says try again
  return mustRows(await svc(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&status=eq.active&select=id&limit=1`), 'their links').length > 0;
}
/** The open list for a customer, or null; `missing` before 0395, `failed` when it couldn't be read. */
export async function openEnding(studioSiteId: string, clientId: string): Promise<{ row: EndingRow | null; missing: boolean; failed: boolean }> {
  const q = await svc(`presence_customer_endings?studio_site_id=eq.${studioSiteId}&client_id=eq.${clientId}&stopped_at=is.null&select=*&limit=1`).catch(() => null);
  if (!q || !q.ok) return { row: null, missing: missingTable(q), failed: !missingTable(q) };
  return { row: one(q) as EndingRow | null, missing: false, failed: false };
}

/** Every job the studio's own pages count as this customer's, newest change first (sales item 453), with `whose` on one that is
 *  one of their other people's: their name, else their address. Surely the customer's: what was made into them; when somebody
 *  signs in, what the client's own rule gives (lib/customer_invoices.ts); while nobody does, their main contact's
 *  (lib/own_person.ts), when it isn't only a guess who that is, or that rule gives it too.
 *  Null when any of it couldn't be read: whose a job is, is never a guess where a press can stop a charge. */
async function jobsToEnd(studioSiteId: string, clientId: string): Promise<any[] | null> {
  const [jobs, sure] = await Promise.all([dealsOfCustomerForStudio(studioSiteId, clientId, { select: 'title,retainer,updated_at' }), dealsOfCustomer(clientId, { siteId: studioSiteId })]);
  if (!jobs || !sure) return null;
  const theirs = new Set(sure.map((d) => String(d.id))), made = (d: any) => String(d.converted_client_id || '') === clientId;
  if (jobs.every(made)) return jobs;
  const [who, quiet] = await Promise.all([ownPeople(studioSiteId, [clientId]).catch(() => null), nobodySignsIn(clientId)]);
  if (!who || quiet === null) return null;
  const main = who.of.get(clientId), lead = String(main?.own?.id || ''), given = (d: any) => theirs.has(String(d.id));
  const own = (d: any) => made(d) || (quiet ? String(d.contact_id) === lead && (!!main?.sure || given(d)) : given(d)), called = (p: any) => String(p?.name || p?.email || '').trim() || 'One of their people';
  return jobs.map((d) => (own(d) ? d : { ...d, whose: called(who.byId.get(String(d.contact_id))) }));
}

/** Everything the list asks about one customer, read side by side. A step whose read failed says so: "none" would tell
 *  the studio there is nothing to stop while a monthly invoice keeps going out (sales item 388), and four chores ticked
 *  themselves on one lost read of their workspace, "Past client", with the pack not sent and their reminders on. */
export async function endingFacts(studioSiteId: string, clientId: string, principal: Principal): Promise<EndingFacts> {
  const first = (path: string) => svc(path).then((r) => mustRows(r, 'their list')[0] || null).catch(() => undefined);   // undefined: not read
  const [theirDeals, wsRead, client, am] = await Promise.all([
    jobsToEnd(studioSiteId, clientId),
    first(`presence_sites?client_id=eq.${clientId}&select=id,client_id,edition,last_published_at,offline_at&limit=1`),
    first(`clients?id=eq.${clientId}&select=id,email,contact_email&limit=1`),
    principal.jwt ? studioMember(principal, { stopOnFail: true }).catch(() => undefined) : Promise.resolve(null),
  ]);
  const deals = theirDeals || [], ws = wsRead || null, unread: NonNullable<EndingFacts['unread']> = {};
  const lose = (...steps: EndingStepKey[]): null => { for (const s of steps) unread[s] = true; return null; };
  if (!theirDeals) lose('invoice', 'retainer', 'recurring');
  if (wsRead === undefined) lose('report', 'pack', 'site', 'portal');
  if (ws && client === undefined) lose('pack');
  if (ws && am === undefined) lose('site');
  const read = (step: 'invoice' | 'recurring') => (r: { ok?: boolean; json?: unknown } | null) => { if (!r || !r.ok || !Array.isArray(r.json)) unread[step] = true; return rows(r); };
  const dealIds = deals.map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
  const zone = studioZone(studioSiteId).catch(() => '');   // read beside the rest
  const invPath = dealIds.length ? `or=(deal_id.in.(${dealIds.join(',')}),customer_client_id.eq.${clientId})` : `customer_client_id=eq.${clientId}`;
  const theirInvoices = svc(`presence_invoices?site_id=eq.${studioSiteId}&deleted_at=is.null&${invPath}&select=id,number,title,amount_cents,status,first_sent_at,stripe_url,link_gen,processing_since,deal_id,customer_client_id,client_says_paid,due_date,created_at,send_on_due&order=created_at.desc&limit=200`).catch(() => null).then(read('invoice'));
  const [invoices, recurring, onList, report, portal, pack, invoice_reminders, in_trash, reminders_held] = await Promise.all([
    theirInvoices,
    dealIds.length ? svc(`presence_recurring_invoices?site_id=eq.${studioSiteId}&deal_id=in.(${dealIds.join(',')})&deleted_at=is.null&select=id,deal_id,title,status&limit=1000`).catch(() => null).then(read('recurring')) : Promise.resolve([] as any[]),
    ws && am ? first(`presence_agency_clients?site_id=eq.${ws.id}&agency_id=eq.${am.agency_id}&select=status,leaving_until&limit=1`).then((r) => (r === undefined ? lose('site') : r)) : Promise.resolve(null),
    ws ? Promise.all([import('../ops/monthly_report.ts'), readReservedJsonOrThrow(String(ws.id), RESERVED_NAMES.monthlyReport)]).then(([m, kept]) => m.normalizeReportSetting(kept).enabled).catch(() => lose('report')) : Promise.resolve(null),
    ws ? readReservedJsonOrThrow(studioSiteId, RESERVED_NAMES.portalSettings).then((kept) => !normalizePortal(kept).reminders_off.includes(String(ws.id).toLowerCase())).catch(() => lose('report')) : Promise.resolve(null),
    ws ? readReservedJsonOrThrow(String(ws.id), RESERVED_NAMES.handoverPack).then((p: any) => (p && p.sent_at ? String(p.sent_at) : null)).catch(() => lose('pack')) : Promise.resolve(null),
    remindersOn(studioSiteId), customerInTrash(clientId, studioSiteId),
    theirInvoices.then((all) => heldReminders(studioSiteId, all.filter((i) => String(i.status || 'open') === 'open' && !i.processing_since))),
  ]);
  // the final invoice goes on a job of theirs, or on any when they have none (sales item 453)
  const whose = new Map(deals.map((d) => [String(d.id), String(d.whose || '')])), theirs = deals.filter((d) => !d.whose), bill = theirs.length ? theirs : deals;
  return {
    invoices: invoices.map((i) => ({ ...i, whose: theirs.length && i.customer_client_id !== clientId ? whose.get(String(i.deal_id)) || '' : '' })), unread, invoice_reminders, in_trash, reminders_held,
    bill_deal: String((bill.find((d) => d.converted_client_id) || bill[0])?.id || '') || null,
    retainers: deals.filter((d) => d.retainer && typeof d.retainer === 'object' && d.retainer.status).map((d) => ({
      deal_id: String(d.id), title: String(d.title || ''), status: String(d.retainer.status), amount_cents: Number(d.retainer.amount_cents) || 0,
      interval: String(d.retainer.interval || 'month'), ends_at: d.retainer.ends_at ? String(d.retainer.ends_at) : null,
      // L12 #4: a second approval Stripe hasn't stopped (sales item 117) still charges, whatever the retainer reads
      extras: Array.isArray(d.retainer.extra_subscription_ids) ? d.retainer.extra_subscription_ids.filter(Boolean).length : 0,
      whose: String(d.whose || ''),
    })),
    recurring: recurring.map((r) => ({ id: String(r.id), deal_id: String(r.deal_id), title: String(r.title || ''), status: String(r.status || ''), whose: whose.get(String(r.deal_id)) || '' })),
    workspace: ws ? { id: String(ws.id), hosted: ws.edition !== 'monitor', published: !!ws.last_published_at, offline: !!ws.offline_at } : null,
    on_list: onList ? { status: String(onList.status || ''), leaving_until: onList.leaving_until ? String(onList.leaving_until).slice(0, 10) : null } : null,
    report_on: report, reminders_on: portal,
    pack: ws ? { sent_at: pack, can_email: !!String(client?.contact_email || client?.email || '').trim() } : null,
    tz: await zone,
  };
}

/** Builder item 909: what lib/next_step.ts needs to know of somebody leaving, their next chore not done yet. Null when
 *  nobody is; a list that couldn't be read throws, since "not leaving" would be a guess. */
export async function leavingFacts(studioSiteId: string, clientId: string, principal: Principal, today: string): Promise<{ ended: boolean; last_day: string; chore: { key: string; words: string } | null } | null> {
  const { row, failed } = await openEnding(studioSiteId, clientId);
  if (failed) throw new Error('read failed');
  if (!row) return null;
  const next = endingSteps(row, await endingFacts(studioSiteId, clientId, principal), today).find((s) => !s.done);
  return { ended: today > row.last_day, last_day: row.last_day, chore: next ? { key: next.key, words: next.words } : null };
}

/** The list's answer, with the row's done_at kept true to what it shows (Customers reads it). */
async function listAnswer(studioSiteId: string, clientId: string, row: EndingRow | null, principal: Principal, today: string, extra: Record<string, unknown> = {}) {
  if (!row) return { ending: null, status: endingStatus(null, null, today), steps: [] as StepView[], left: 0, today, ...extra };
  const facts = await endingFacts(studioSiteId, clientId, principal);
  const steps = endingSteps(row, facts, today);
  const left = steps.filter((s) => !s.done).length;
  const doneAt = left === 0 ? (row.done_at || nowIso()) : null;
  if (!Object.keys(facts.unread || {}).length && (doneAt || null) !== (row.done_at || null)) await svc(`presence_customer_endings?id=eq.${row.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ done_at: doneAt }) }).catch(() => null);
  return {
    ending: { last_day: row.last_day, last_day_words: longDay(row.last_day), portal_until: row.portal_until || null, started_at: row.started_at, started_by: row.started_by || null },
    status: endingStatus(row, left, today), steps, left, today, ...extra,
  };
}

// ═══ the routes ══════════════════════════════════════════════════════════════════════════
/** The /sales/customers/:id/ending routes, or null when the route isn't one of them. */
export async function handleCustomerEnding(req: Request, route: string, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response | null> {
  const m = route.match(/^\/sales\/customers\/([0-9a-f-]{36})\/ending(?:\/(invoice|retainer|recurring|report|pack|site|portal))?$/);
  if (!m) return null;
  const [, clientId, step] = m;
  if (!UUID_RE.test(clientId)) return notYours(cors);
  if (!(await isStudioCustomer(site.id, clientId))) return notYours(cors);
  let b: Record<string, unknown> = {};
  if (method === 'POST') { try { b = await req.json(); } catch { b = {}; } }
  const today = callerToday(new URL(req.url).searchParams.get('today') || b.today, nowIso());
  const { row, missing, failed } = await openEnding(site.id, clientId);
  if (missing) return unavailable(cors);
  if (failed) return json({ error: 'read_failed', message: 'Their list couldn’t load just now. Try again in a moment.' }, 502, cors);
  const answer = async (r: EndingRow | null, extra: Record<string, unknown> = {}, status = 200) => json({ data: await listAnswer(site.id, clientId, r, principal, today, extra) }, status, { ...cors, 'Cache-Control': 'no-store' });

  if (!step && method === 'GET') return answer(row);
  if (!step && method === 'POST') return begin(site, principal, clientId, row, b, today, answer, cors);
  if (!step && method === 'DELETE') return stop(site, principal, clientId, row, today, cors);
  if (step && method === 'POST') {
    if (!row) return json({ error: 'not_started', message: 'Pick their last day first.' }, 409, cors);
    return press(step as EndingStepKey, site, principal, clientId, row, b, today, answer, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

type Answer = (r: EndingRow | null, extra?: Record<string, unknown>, status?: number) => Promise<Response>;
const nameOf = async (clientId: string) => String(one(await svc(`clients?id=eq.${clientId}&select=name&limit=1`).catch(() => null))?.name || '').trim() || 'A customer';
const history = (site: SiteRow, clientId: string, summary: string, principal: Principal) =>
  writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary, principal, provenance: 'human' }).catch(() => {});

/** Begin the list with a last day, or move the day. Sends and cancels nothing. */
async function begin(site: SiteRow, principal: Principal, clientId: string, row: EndingRow | null, b: Record<string, unknown>, today: string, answer: Answer, cors: Record<string, string>): Promise<Response> {
  const day = String(b.last_day ?? '').trim();
  const problem = lastDayProblem(day, today);
  if (problem) return json({ error: 'validation', message: problem, fields: [{ field: 'last_day', message: problem }] }, 422, cors);
  const by = String(principal.email || '').slice(0, 200);
  if (row) {
    if (row.last_day === day) return answer(row);
    // a new day: the portal's 30 days count from it, so an old date short of them asks again
    const portal = row.portal_until && row.portal_until >= addDays(day, PORTAL_MORE_DAYS) ? row.portal_until : null;
    const up = await svc(`presence_customer_endings?id=eq.${row.id}&stopped_at=is.null&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ last_day: day, portal_until: portal, updated_at: nowIso() }) });
    const next = one(up) as EndingRow | null;
    if (!up.ok || !next) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
    await history(site, clientId, `${await nameOf(clientId)}: our last day together moved to ${shortDay(day)}`, principal);
    return answer(next, { moved: true });
  }
  const ins = await svc('presence_customer_endings', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ studio_site_id: site.id, client_id: clientId, last_day: day, started_at: nowIso(), started_by: by, steps: {} }) });
  if (!ins.ok && ins.status === 409) {   // two presses at once: the one already begun, written in the history by the press that began it
    const begun = (await openEnding(site.id, clientId)).row;
    if (begun) return answer(begun, { begun: true });
  }
  if (missingTable(ins)) return unavailable(cors);
  const made = one(ins) as EndingRow | null;
  if (!made) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  await history(site, clientId, `Began ending our work with ${await nameOf(clientId)}: their last day is ${shortDay(day)}`, principal);
  return answer(made, { begun: true }, 201);
}

/** They're staying: the list goes, and the website's last day on Sites with it (when it is the
 *  list's day). A retainer that was set to end still ends; nothing starts again by itself. */
async function stop(site: SiteRow, principal: Principal, clientId: string, row: EndingRow | null, today: string, cors: Record<string, string>): Promise<Response> {
  if (!row) return json({ data: { stopped: false, already: true, status: endingStatus(null, null, today) } }, 200, cors);
  const up = await svc(`presence_customer_endings?id=eq.${row.id}&stopped_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ stopped_at: nowIso(), stopped_by: String(principal.email || '').slice(0, 200), updated_at: nowIso() }) });
  if (!up.ok || !rows(up).length) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  const notes: string[] = [];
  const facts = await endingFacts(site.id, clientId, principal).catch(() => null);
  if (!facts || facts.unread?.site) notes.push('We couldn’t read their website’s last day on Sites just now. If it still stands there, clear it with They’re staying.');
  // the list's own day there, or the later one picked once that had passed (sales item 467)
  if (facts?.workspace && facts.on_list?.leaving_until && [row.last_day, row.steps?.site?.until].includes(facts.on_list.leaving_until)) {
    const am = principal.jwt ? await studioMember(principal).catch(() => null) : null;
    if (am && can(am.role, 'manage_clients')) {
      const { leavingRoute } = await import('../agency/client_leaving.ts');
      const r = await leavingRoute(new Request('https://local/leaving', { method: 'DELETE' }), 'DELETE', facts.workspace.id, am, principal, { id: site.id }, {});
      notes.push(r.ok ? 'Sites no longer has a last day for their website.' : 'Sites still has their website’s last day: clear it there with They’re staying.');
    } else notes.push('Sites still has their website’s last day: someone who looks after your clients’ sites can clear it there.');
  }
  if (facts?.retainers.some((r) => r.status !== 'canceled' && r.ends_at)) notes.push('A retainer set to end still ends. Set one up again on their deal if they keep paying you every month.');
  const stops = row.steps?.recurring;   // 'keep': only one was left running; a count: some were stopped here, and another may still run (sales item 453)
  if (facts && !facts.unread?.recurring && stops && stops.how !== 'keep' && (Number(stops.count) > 0 || !facts.recurring.some((r) => !r.whose && goesOut(r)))) notes.push('Stopped recurring invoices stay stopped. Start a new one on their deal if you need it.');
  await history(site, clientId, `${await nameOf(clientId)} is staying: we called off ending our work together`, principal);
  return json({ data: { stopped: true, notes, status: endingStatus(null, null, today) } }, 200, cors);
}

/** Keep what a step's button did on the row. */
async function mark(row: EndingRow, key: EndingStepKey, m: Omit<StepMark, 'at'>, patch: Record<string, unknown> = {}): Promise<EndingRow | null> {
  const steps = { ...(row.steps || {}), [key]: { ...m, at: nowIso() } };
  const up = await svc(`presence_customer_endings?id=eq.${row.id}&stopped_at=is.null&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ steps, ...patch, updated_at: nowIso() }) });
  return up.ok ? (one(up) as EndingRow | null) : null;
}
const refused = (cors: Record<string, string>, status: number, error: string, message: string) => json({ error, message }, status, cors);

/** Press one step's button. Each does exactly what its own page's button does, through that code. */
async function press(key: EndingStepKey, site: SiteRow, principal: Principal, clientId: string, row: EndingRow, b: Record<string, unknown>, today: string, answer: Answer, cors: Record<string, string>): Promise<Response> {
  const by = String(principal.email || '') || null;
  const how = String(b.how || '');
  const facts = await endingFacts(site.id, clientId, principal);
  const kept = async (next: EndingRow | null, said: string) => next ? answer(next, { said }) : refused(cors, 502, 'write_failed', 'It was done, but the list didn’t save that. Refresh to see it.');

  // a step whose read failed is never marked done: it would say "none was still running"
  if (facts.unread?.[key]) return refused(cors, 502, 'read_failed', `We couldn’t read ${['invoice', 'retainer', 'recurring'].includes(key) ? 'what’s still running' : 'this'} just now, so nothing changed. Try again in a moment.`);

  // sales item 453: "end:<jobs>" and "stop:<invoices>" are for the ones the button named, whoever is their main contact by now, and
  // "keep:<either>" for one that is somebody else's. An older page's bare "end" or "stop" is for what is surely theirs
  const [act, only = ''] = how.split(':'), named = only ? new Set(only.split(',')) : null, before = keptOn(row.steps?.[key]), left = before.size ? { kept: [...before] } : {};
  const changed = 'This list has changed since you opened it, so nothing was done. Look at what’s still running.';
  const leave = async (r: { whose?: string; title?: string } | undefined, none: string) => (r
    ? kept(await mark(row, key, { ...(row.steps?.[key] || { how: 'keep' }), by, kept: [...new Set([...before, only])] }), `Noted: ${own(r)}${r.title || none}, keeps running.`)
    : answer(row, { said: changed }));

  if (key === 'invoice') {
    if (how !== 'nothing') return refused(cors, 400, 'bad_request', 'Make the final invoice on their deal; this button says there’s nothing more to bill.');
    return kept(await mark(row, 'invoice', { by, how: 'nothing' }), 'Noted: nothing more to bill.');
  }

  if (key === 'retainer') {
    // L12 #4: one set to end, or cancelled, whose second approval Stripe didn't stop is still charging
    if (act === 'keep') return leave(facts.retainers.find((r) => r.whose && r.deal_id === only && runsOn(r)), 'a retainer');
    const live = facts.retainers.filter((r) => runsOn(r) && (named ? named.has(r.deal_id) : !r.whose));
    if (!live.length) return answer(row, { said: facts.retainers.some(runsOn) ? changed : 'No retainer is still running.' });
    if (!stripeConfigured()) return refused(cors, 503, 'unavailable', 'Stripe isn’t connected here, so the retainer can’t be cancelled from here.');
    const done: string[] = [], stillCharging: string[] = [], mainCharging: string[] = [];
    for (const r of live) {
      const got = await svc(`presence_deals?id=eq.${r.deal_id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,retainer,updated_at&limit=1`).catch(() => null);
      // sales item 410: a plan that couldn't be read isn't "none running": it charges on, and the step stays open
      if (!got || !got.ok || !Array.isArray(got.json)) return refused(cors, 502, 'read_failed', `We couldn’t read ${r.title || 'their retainer'} just now, so it hasn’t been cancelled${done.length ? ` (${done.join(' and ')} went through)` : ''}. Try again in a moment.`);
      const deal = one(got);
      const prior: Partial<RetainerState> & { ends_at?: string | null; change?: unknown } | null = deal?.retainer && typeof deal.retainer === 'object' ? deal.retainer : null;
      const main = String(prior?.stripe_subscription_id || '');
      const extras = retainerSubscriptionIds(prior).filter((id) => id !== main);
      if (!prior || (prior.status === 'canceled' && !extras.length)) continue;
      const now = nowIso();
      // what to save, as a change to the retainer as it is when it's written (a Stripe message may land meanwhile)
      let change: (cur: Record<string, any>) => Record<string, unknown>;
      let stopped: string[] = [], failed: string[] = [];
      if (prior.status === 'canceled' || prior.ends_at) {
        // already ended, or set to end: only its second approval is left to stop
        ({ stopped, failed } = await cancelRetainerSubscriptions(extras));
        change = (cur) => ({ ...cur, extra_subscription_ids: ((cur.extra_subscription_ids || []) as unknown[]).map(String).filter((id) => !stopped.includes(id)), updated_at: now });
      } else if (main && (prior.status === 'active' || prior.status === 'past_due')) {
        const end = await cancelSubscriptionAtPeriodEnd(main, `end-${main}-${today}`);
        if (!end.ok) return refused(cors, 502, 'cancel_failed', `Stripe didn’t take the cancel for ${r.title || 'their retainer'} just now, so it is still running${done.length ? ` (${done.join(' and ')} went through)` : ''}. Try again in a moment.`);
        // a second approval of the same link is a mistake that charges twice (sales item 117): it stops now,
        // and one Stripe refuses stays on the deal (it used to be emptied, and kept charging unseen)
        ({ stopped, failed } = await cancelRetainerSubscriptions(extras));
        const endsAt = end.ends_at || prior.current_period_end || null;
        change = (cur) => ({ ...mergeRetainerState(cur, {}, now), extra_subscription_ids: ((cur.extra_subscription_ids || []) as unknown[]).map(String).filter((id) => !stopped.includes(id)), ends_at: endsAt, ending_by: by, change: null });
      } else {
        // never approved: its link is switched off, so it can never start charging (the deal's Cancel retainer, sales item 140)
        if (prior.stripe_payment_link_id && !(await deactivatePaymentLink(String(prior.stripe_payment_link_id)))) return refused(cors, 502, 'cancel_failed', `Stripe didn’t switch off the approval link for ${r.title || 'their retainer'} just now, so it is still live. Try again in a moment.`);
        ({ stopped, failed } = await cancelRetainerSubscriptions(retainerSubscriptionIds(prior)));
        // PR 696 review: its own subscription Stripe won't stop keeps the retainer as it was (not cancelled), so it is still on record
        const mainLeft = !!main && failed.includes(main);
        change = (cur) => ({ ...(mainLeft ? mergeRetainerState(cur, {}, now) : mergeRetainerState(cur, { status: 'canceled', canceled_at: cur.canceled_at || now }, now)), extra_subscription_ids: ((cur.extra_subscription_ids || []) as unknown[]).map(String).filter((id) => !stopped.includes(id) && id !== main) });
        if (mainLeft) mainCharging.push(r.title || 'their retainer');
      }
      const saved = await updateRetainer(r.deal_id, site.id, change, deal);
      if (!saved.ok || !saved.retainer) return refused(cors, 502, 'write_failed', `Stripe took it for ${r.title || 'their retainer'}, but the deal didn’t save that. Refresh, then press again.`);
      const next = saved.retainer;
      if (failed.some((id) => id !== main)) stillCharging.push(r.title || 'their retainer');   // a second approval still charging
      if (!failed.length) done.push(r.title || 'their retainer');
      if (prior.status !== 'canceled' && !prior.ends_at) {
        const { dealEvent } = await import('./sales.ts');
        await dealEvent(site.id, r.deal_id, 'recurring_invoice', principal, { detail: { of: 'retainer', action: 'ending', text: next.status === 'canceled' ? 'Retainer link switched off: we’re ending our work together' : `Retainer set to end ${next.ends_at ? dayWords(next.ends_at, facts.tz) : 'at the period’s end'}: we’re ending our work together` } }).catch(() => {});
      }
    }
    // the step is done only when nothing is left charging: a press again stops what Stripe refused
    if (mainCharging.length || stillCharging.length) return refused(cors, 502, 'cancel_failed', `${done.length ? `Done for ${done.join(' and ')}. ` : ''}${mainCharging.length ? `Stripe didn’t stop the subscription of ${mainCharging.join(' and ')} just now, so it may still charge. ` : ''}${stillCharging.length ? `Stripe didn’t stop the second approval of ${stillCharging.join(' and ')} just now, so it is still charging. ` : ''}Press again in a moment.`);
    return kept(await mark(row, 'retainer', { by, how: 'end', deals: live.map((r) => r.deal_id), ...left }), done.length ? `Done for ${done.join(' and ')}. Nothing more is charged after the period they’ve paid for.` : 'No retainer is still running.');
  }

  if (key === 'recurring') {
    if (act === 'keep') return leave(facts.recurring.find((r) => r.whose && r.id === only && goesOut(r)), 'a recurring invoice');
    const running = facts.recurring.filter((r) => goesOut(r) && (named ? named.has(r.id) : !r.whose));
    if (!running.length && facts.recurring.some(goesOut)) return answer(row, { said: changed });
    const { handleRecurringAction } = await import('./recurring_invoices.ts');
    let stopped = 0;
    for (const r of running) {
      const res = await handleRecurringAction(new Request('https://local/stop', { method: 'POST' }), site, principal, r.id, 'stop', {});
      if (!res.ok) { const j = await res.json().catch(() => ({})); return refused(cors, res.status === 409 ? 409 : 502, 'stop_failed', `${r.title || 'A recurring invoice'} didn’t stop: ${(j && j.message) || 'try again in a moment.'}${stopped ? ` ${plural(stopped, 'other one', 'others')} did.` : ''}`); }
      stopped++;
    }
    return kept(await mark(row, 'recurring', { by, how: 'stop', count: stopped, ...left }), stopped ? `Stopped ${plural(stopped, 'recurring invoice', 'recurring invoices')}.` : 'None was still running.');
  }

  if (key === 'report') {
    if (!facts.workspace) return answer(row, { said: 'They have no website or portal here.' });
    const wsId = facts.workspace.id;
    const { handleReportPut } = await import('../ops/monthly_report.ts');
    const rep = await handleReportPut(new Request('https://local/report/monthly', { method: 'PUT', body: JSON.stringify({ enabled: false }) }), { id: wsId, client_id: clientId } as SiteRow, principal, {});
    if (!rep.ok) { const j = await rep.json().catch(() => ({})); return refused(cors, 502, 'write_failed', (j && j.message) || 'Their monthly report didn’t switch off just now. Try again.'); }
    const ps = await updateReservedJson(site.id, RESERVED_NAMES.portalSettings, (cur) => applyClientChange(normalizePortal(cur), wsId, { reminders: false }), principal.email || 'studio');
    if (!ps) return refused(cors, 502, 'write_failed', 'Their report is off, but their reminders didn’t switch off just now. Try again.');
    forgetPortalOff();
    return kept(await mark(row, 'report', { by, how: 'off' }), 'Their monthly report and their reminders are off.');
  }

  if (key === 'pack') {
    if (!facts.workspace) return answer(row, { said: 'They have no website or portal here.' });
    if (how === 'by_hand') return kept(await mark(row, 'pack', { by, how: 'by_hand' }), 'Noted: you handed it over yourself.');
    if (how !== 'email') return refused(cors, 400, 'bad_request', 'Say whether to email it, or that you handed it over yourself.');
    const { handleHandoverPack } = await import('./handover_pack.ts');
    const wsId = facts.workspace.id;
    const r = await handleHandoverPack(new Request('https://local/handover/notify', { method: 'POST' }), { id: wsId, client_id: clientId } as SiteRow, { ...principal, scope: { site_id: wsId, name: '' } } as Principal, {});
    const j = await r.json().catch(() => ({})) as { data?: { to?: string }; message?: string; error?: string };
    if (!r.ok) return refused(cors, r.status === 422 || r.status === 409 ? r.status : 502, j.error || 'send_failed', j.message || 'That email didn’t go out. Try again.');
    return kept(await mark(row, 'pack', { by, how: 'email', to: j.data?.to || null }), `Sent to ${j.data?.to || 'them'}. They download it from Account in their portal.`);
  }

  if (key === 'site') {
    if (!facts.workspace || !facts.workspace.hosted || !facts.on_list || facts.on_list.status === 'trashed') return answer(row, { said: 'There’s no website of yours to keep up.' });
    const over = today > row.last_day;   // sales item 467
    if (over && how === 'leave') return kept(await mark(row, 'site', { by, how: 'leave', for: row.last_day }), 'Noted: their website stays as it is.');
    const am = principal.jwt ? await studioMember(principal).catch(() => null) : null;
    if (!am || !can(am.role, 'manage_clients')) return refused(cors, 403, 'forbidden', how === 'trash' ? 'Only someone who looks after your clients’ sites can move one to the Trash.' : 'Only someone who looks after your clients’ sites can set a website’s last day.');
    if (over && how === 'trash') {   // Sites' own Move to trash
      const { trashClientSite } = await import('../agency/sites.ts');
      const t = await trashClientSite(facts.workspace.id, am, principal, { id: site.id });
      if (!t.ok) return refused(cors, t.status, t.error, t.message);
      return kept(await mark(row, 'site', { by, how: 'trash' }), `Their website is in the Trash${t.data.offline ? ' and offline' : ''}. Restore it from Sites within ${TRASH_DAYS} days.`);
    }
    if (over && b.until === undefined) return answer(row, { said: 'Their last day has passed, so this step asks something else now.' });   // a page opened before the day
    const until = over ? String(b.until).trim() : row.last_day;
    const { leavingRoute } = await import('../agency/client_leaving.ts');
    // builder item 534's own route, without its email: the pack is its own step here
    const r = await leavingRoute(new Request('https://local/leaving', { method: 'POST', body: JSON.stringify({ until, pack: false }) }), 'POST', facts.workspace.id, am, principal, { id: site.id }, {});
    if (!r.ok) { const j = await r.json().catch(() => ({})); return refused(cors, r.status, (j && j.error) || 'write_failed', (j && j.message) || 'That didn’t save. Try again.'); }
    return kept(await mark(row, 'site', { by, how: 'keep', until }), `Their website stays up until ${shortDay(until)}. Sites says so, and its daily watch tells you when their domain moves.`);
  }

  // portal
  if (!facts.workspace) return answer(row, { said: 'They have no portal.' });
  const until = addDays(row.last_day, PORTAL_MORE_DAYS);
  return kept(await mark(row, 'portal', { by, how: 'keep', until }, { portal_until: until }), `Their portal stays open until ${shortDay(until)} for the pack.`);
}

/** Builder item 241's Delete customer waits while a customer's portal is promised open for their
 *  pack. The words to refuse with, or null when Delete may go ahead. A list that couldn't be read throws: on
 *  one lost read the customer was deleted, and their website sent to the Trash, before the day they were promised. */
export async function deleteWaitsFor(studioSiteId: string, clientId: string, today: string): Promise<string | null> {
  const { row, failed } = await openEnding(studioSiteId, clientId);
  if (failed) throw new ReadFailed('their leaving list', 0, 'We couldn’t check whether their portal is promised open just now, so nothing was deleted. Try again in a moment.');
  if (!row || !row.portal_until || row.portal_until < today) return null;
  return `Their portal stays open for their hand-over pack until ${shortDay(row.portal_until)}, as their list promises. Delete them after that, or press They’re staying first.`;
}

/** Customers and the record read each customer's status from their row alone. */
export async function endingStatuses(studioSiteId: string, clientIds: string[], today: string | Promise<string>): Promise<Record<string, { key: string; words: string; last_day: string }>> {
  const ids = clientIds.filter((x) => UUID_RE.test(String(x)));
  if (!ids.length || !UUID_RE.test(String(studioSiteId))) return {};
  const [q, day] = await Promise.all([svc(`presence_customer_endings?studio_site_id=eq.${studioSiteId}&client_id=in.(${ids.join(',')})&stopped_at=is.null&select=client_id,last_day,done_at,started_at,id&limit=1000`).catch(() => null), today]);
  const out: Record<string, { key: string; words: string; last_day: string }> = {};
  for (const r of rows(q)) out[String(r.client_id)] = { ...endingStatus(r as EndingRow, null, day), last_day: String(r.last_day) };
  return out;
}
