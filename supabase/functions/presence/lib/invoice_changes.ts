// ── Changing an unpaid invoice, and giving money back by hand (sales items 162, 165) ──
// Pure rules, no I/O: routes/invoice_changes.ts reads the rows and asks these, and
// tests/presence/money_polish_nov22_test.mjs pins them.
//
// 162  An invoice could only be sent, voided or paid: a wrong due date, a typo or a missing
//      line meant void it and make a new one with a new number. Now the title, the note
//      and the due date can change while it is unpaid, and the amount and the lines while
//      nothing has been paid toward it. The number is kept. A changed amount gets a fresh pay
//      link (the old one was for the old amount), the deal's history keeps each change, and
//      one that was already sent is sent again as corrected.
// 165  A payment taken by hand could only be undone whole. "Give money back" records an
//      amount, a day, how and a note against a paid invoice: it reads "Paid, $100 refunded",
//      comes off the month it went back, and shows on the receipt.
import { PAY_METHODS, type PayMethod } from './invoice_billing.ts';
import { quarterQty } from './sales_lifecycle.ts';   // sales item 185
import { centsSent, amountSays } from './amount.ts';   // builder item 996: the pages' own words for what isn't one amount
import { dayLabel } from './documents.ts';
import { invoiceNotSent } from './money_state.ts';   // sales item 238
import { typedNote } from './invoice_note.ts';   // sales item 438
import { withTax, taxOn, taxRate, taxRateOf, isTaxLine, NO_RATE, RATE_MOVED } from './invoice_tax.ts';   // builder item 839

export interface InvoiceLineIn { label: string; qty: number; amount_cents: number; unit_cents?: number; taxed?: boolean; tax_pct?: number }   // unit_cents: the price each (sales items 234, 236); taxed, tax_pct: lib/invoice_tax.ts
export interface InvoiceEdit { title?: string; description?: string; due_date?: string | null; amount_cents?: number; lines?: InvoiceLineIn[] | null }
export interface InvoiceChange { field: 'title' | 'description' | 'due_date' | 'amount_cents' | 'lines' | 'send_on_due' | 'late_fee_cents'; from: unknown; to: unknown }

const tidy = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const okYmd = (s: string) => YMD.test(s) && Number.isFinite(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
export const MAX_INVOICE_CENTS = 100_000_000;
export const MIN_INVOICE_CENTS = 50;

/** The lines as the invoice will store them, or a sentence about what's wrong. Labels 1 to
 *  200 characters, a quantity from 0.25 to 999 in whole numbers, halves or quarters (sales item 185), whole cents (a minus line is allowed: a
 *  discount, "Less deposit"), up to 40 lines, and they must add up to more than nothing. Pure. */
export function cleanLines(raw: unknown): { ok: true; lines: InvoiceLineIn[] } | { ok: false; message: string } {
  if (!Array.isArray(raw)) return { ok: false, message: 'The lines didn’t come through. Try again.' };
  if (raw.length > 40) return { ok: false, message: 'An invoice can have up to 40 lines.' };
  const lines: InvoiceLineIn[] = [];
  for (const l of raw) {
    const label = tidy(l?.label, 200);
    if (!label) return { ok: false, message: 'Every line needs a few words saying what it is for.' };
    const qty = quarterQty(l?.qty ?? 1);
    if (qty === null || qty < 0.25 || qty > 999) return { ok: false, message: `The quantity on “${label}” must be from 0.25 to 999: a whole number, a half or a quarter, like 2, 2.5 or 0.25.` };
    const less = Number(l?.amount_cents) < 0, sent = centsSent(less ? -Number(l.amount_cents) : l?.amount_cents, MAX_INVOICE_CENTS);
    if (sent == null) return { ok: false, message: amountSays(MAX_INVOICE_CENTS, label) };   // a line that names no amount was $0
    const cents = less ? -sent : sent;
    // sales items 234, 236: a line priced as a quantity times a price each keeps that price each, when
    // the two make its total; a line typed as a total (or a minus line) keeps none
    const unit = Math.trunc(Number(l?.unit_cents));
    lines.push({ label, qty, amount_cents: cents, ...(l?.unit_cents !== undefined && l?.unit_cents !== null && Number.isFinite(unit) && Math.round(qty * unit) === cents ? { unit_cents: unit } : {}), ...(l?.taxed === true ? { taxed: true } : {}) });
  }
  if (!lines.length) return { ok: false, message: 'Keep at least one line.' };
  return { ok: true, lines };
}
/** The lines as the client reads them: words, quantity and amount. A price each that rides along
 *  changes none of those, so it is no change on its own (sales item 234). Pure. */
export function linesSay(lines: unknown): string {
  return JSON.stringify(Array.isArray(lines) ? lines.map((l: any) => [String(l?.label ?? ''), Number(l?.qty) || 1, Math.round(Number(l?.amount_cents) || 0), ...(l?.taxed === true ? ['taxed'] : [])]) : null);
}

// Sales item 405: a Change form left open sends the amount and the lines it opened with, whatever was typed, so changing
// only the title took off a late fee added since and emailed the client the old amount. Each page now says what its form
// opened with (`opened`: title, amount_cents, lines). When the invoice has moved since, money nobody touched is left as it
// is stored, and money that was changed is refused. A page from before says nothing of it, and works as it did.
const moneySays = (lines: unknown, title: unknown, cents: unknown): string => {
  const l = Array.isArray(lines) && lines.length ? lines.filter((x: any) => x && x.tax_pct === undefined) : [{ label: title, qty: 1, amount_cents: cents }];
  return linesSay(l.map((x: any) => ({ ...x, label: tidy(x.label, 200) === tidy(title, 200) ? '' : tidy(x.label, 200) })));   // '': the title, which its line follows
};
function movedSince(b: any, inv: { title?: unknown; amount_cents?: unknown; lines?: unknown }): { b: any } | { message: string } {
  const o = b?.opened, was = Math.round(Number(o?.amount_cents)), now = Math.round(Number(inv.amount_cents) || 0);
  if (!o || typeof o !== 'object' || !Number.isFinite(was)) return { b };
  const linesToo = o.lines !== undefined, first = moneySays(o.lines, o.title, was);
  const { amount_cents: _a, lines: _l, tax_pct: _t, ...rest } = b;
  // Lines that never added up to the amount ($400 with its one line at $500, changed before the line followed it): a page
  // that showed those lines sends their sum back when only the title was changed. Nobody touched the money
  const sum = Array.isArray(o.lines) && o.lines.length ? o.lines.reduce((n: number, l: any) => n + Math.round(Number(l?.amount_cents) || 0), 0) : was;
  if (sum !== was && b.lines !== undefined && Math.round(Number(b.amount_cents)) === sum && first === moneySays(b.lines, b.title ?? o.title, sum)) return { b: rest };
  if (was === now && (!linesToo || first === moneySays(inv.lines, inv.title, now))) return { b };
  const sent = b.amount_cents === undefined || b.amount_cents === null || b.amount_cents === '' ? was : Math.round(Number(b.amount_cents));
  if (sent === was && (b.lines === undefined || first === moneySays(b.lines, b.title ?? o.title, sent))) {
    return { b: rest };
  }
  const usd = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return { message: `This invoice changed since you opened it: ${was === now ? 'its lines are different now' : `it’s ${usd(now)} now, not ${usd(was)}`}. Nothing was saved. Press Cancel, then Change, to see it as it is.` };   // under 160 characters: pipeline.html nice() hides a longer one
}

/** What may change on this invoice, and what it changes to. `inv` is the row as stored;
 *  `partsPaidCents` is what has been paid toward it in parts (0 = nothing). Pure.
 *    not open, settling, or a part payment's own row  → refused (bad_state)
 *    amount or lines while something was paid toward it → refused (part_paid)
 *    nothing different                                 → ok with no changes */
export function validateInvoiceEdit(b: any, inv: { status?: unknown; processing_since?: unknown; payment_for?: unknown; title?: unknown; description?: unknown; due_date?: unknown; amount_cents?: unknown; lines?: unknown; stripe_url?: unknown; first_sent_at?: unknown; link_gen?: unknown; send_on_due?: unknown } | null, partsPaidCents: number, todayYmd: string, rate: number | null = null): { ok: true; patch: Record<string, unknown>; changes: InvoiceChange[] } | { ok: false; error: string; message: string } {
  if (!inv) return { ok: false, error: 'not_found', message: 'That invoice is no longer here.' };
  if (inv.payment_for) return { ok: false, error: 'bad_state', message: 'That’s a payment, not an invoice. Undo it and record it again if it was wrong.' };
  const s = String(inv.status || 'open');
  if (s === 'paid') return { ok: false, error: 'already_paid', message: 'A paid invoice is a record and stays as it is. To correct it, give money back on it or send a new one.' };
  if (s !== 'open') return { ok: false, error: 'bad_state', message: 'This invoice was voided, so there is nothing to change. Send a new one.' };
  if (inv.processing_since) return { ok: false, error: 'processing', message: 'The client has already paid this and the payment is on its way, so it can’t change now.' };
  const moved = movedSince(b, inv);   // sales item 405
  if ('message' in moved) return { ok: false, error: 'invoice_moved', message: moved.message };
  b = moved.b;
  const patch: Record<string, unknown> = {};
  const changes: InvoiceChange[] = [];
  if (b?.title !== undefined) {
    const title = tidy(b.title, 200);
    if (!title) return { ok: false, error: 'validation', message: 'Give the invoice a title.' };
    if (title !== String(inv.title || '')) { patch.title = title; changes.push({ field: 'title', from: String(inv.title || ''), to: title }); }
  }
  // Sales item 438: the note box is empty when the words kept there are the server's own, so an empty box says nothing of
  // them (a page from before sends them back as they are). Its title changed, those words follow it: an old title left
  // there would print as a note
  const kept0 = String(inv.description || ''), t0 = String(inv.title || '');
  if (b?.description !== undefined) {
    const d = tidy(b.description, 1000), had = typedNote(inv);
    if (d !== had && d !== kept0) { patch.description = d; changes.push({ field: 'description', from: had, to: d }); }
  }
  if (patch.title !== undefined && patch.description === undefined && t0 && (kept0 === t0 || kept0.startsWith(t0 + ' — '))) patch.description = (patch.title + kept0.slice(t0.length)).slice(0, 1000);
  if (b?.due_date !== undefined) {
    const raw = b.due_date === null ? '' : String(b.due_date || '').trim();
    if (raw && !okYmd(raw)) return { ok: false, error: 'validation', message: 'Enter the due date as a day (YYYY-MM-DD), or leave it blank for “on receipt”.' };
    if (raw && todayYmd && raw < '2000-01-01') return { ok: false, error: 'validation', message: 'That due date is too far back.' };
    const was = /^\d{4}-\d{2}-\d{2}/.test(String(inv.due_date || '')) ? String(inv.due_date).slice(0, 10) : '';
    if (raw !== was) { patch.due_date = raw || null; changes.push({ field: 'due_date', from: was || null, to: raw || null }); }
  }
  let lines: InvoiceLineIn[] | null | undefined = undefined;
  if (b?.lines !== undefined) {
    if (b.lines === null) {
      // sales item 427: the customer's record said one amount and no lines when one of several was left, and a cost on that
      // line went back to waiting and was billed again. The line with that amount stays, so the cost stays on this invoice
      const its = Array.isArray(inv.lines) && inv.lines.length > 1 ? (inv.lines as any[]).filter((l) => l && l.tax_pct === undefined && Math.round(Number(l.amount_cents) || 0) === Math.round(Number(b.amount_cents))) : [];
      const c = its.length === 1 ? cleanLines(its) : null;
      lines = c?.ok ? c.lines : null;
    }
    else { const c = cleanLines(b.lines); if (!c.ok) return { ok: false, error: 'validation', message: c.message }; lines = c.lines; }
  }
  // builder item 839: the tax is worked out here from the ticked lines, never taken from the page. The pages say of every
  // line whether it is taxed; a tab open since before that update says nothing and sends the old tax back as a plain line,
  // so $100 changed to $200 kept the $9.50 (Dec 21 review): nothing is saved
  const hadTax = taxRateOf(inv.lines) !== null;
  if (hadTax && lines !== undefined && !(Array.isArray(b.lines) && b.lines.some((l: any) => typeof l?.taxed === 'boolean'))) return { ok: false, error: 'reload', message: 'This invoice has tax, and this page is from before an update. Nothing was saved. Reload the page and change it again.' };
  if (lines && lines.some((l) => l.taxed)) {
    if (lines.some((l) => isTaxLine(l.label))) return { ok: false, error: 'validation', message: 'This invoice already has a tax line. Take that line off first, then tick the lines to tax.' };
    const pct = taxRateOf(inv.lines) ?? rate;
    if (!pct) return { ok: false, error: 'validation', message: NO_RATE };
    if (b.tax_pct !== undefined && taxRate(b.tax_pct) !== pct) return { ok: false, error: 'rate_changed', message: RATE_MOVED };
    if (!taxOn(lines, pct)) return { ok: false, error: 'validation', message: 'The lines you ticked come to nothing, so there is no tax to add. Untick them.' };
    lines = withTax(lines, pct) as InvoiceLineIn[];
  }
  let amount: number | undefined = undefined;
  if (b?.amount_cents !== undefined && b.amount_cents !== null && b.amount_cents !== '') {
    amount = centsSent(b.amount_cents, MAX_INVOICE_CENTS) ?? undefined;
    if (amount === undefined) return { ok: false, error: 'validation', message: amountSays(MAX_INVOICE_CENTS) };
  }
  // Sales item 392: a page that changes only the title or the amount says nothing about the lines. The one line an invoice
  // has follows them: its words when they are the title, its amount when it is one of something. Not with a part paid,
  // when the amount is only what's left.
  let follows: InvoiceLineIn[] | null = null;
  const kept = lines === undefined && partsPaidCents === 0 && Array.isArray(inv.lines) && inv.lines.length === 1 ? cleanLines(inv.lines) : null;
  if (kept?.ok) {
    const l = kept.lines[0], cents = amount ?? (l.qty === 1 ? Math.round(Number(inv.amount_cents) || 0) : l.amount_cents), label = patch.title !== undefined && l.label === String(inv.title || '') ? String(patch.title) : l.label;
    if (l.qty === 1 || cents === l.amount_cents) follows = [{ ...l, label, amount_cents: cents, ...(l.unit_cents !== undefined && l.qty === 1 ? { unit_cents: cents } : {}) }];
  }
  // …and the same line with a late fee or its tax under it, when the title is all that changes (sales item 405)
  else if (patch.title !== undefined && lines === undefined && amount === undefined && partsPaidCents === 0 && Array.isArray(inv.lines)) {
    const own = (inv.lines as any[]).filter((l) => l && l.tax_pct === undefined && !/^late fee\b/i.test(String(l.label || '').trim()));
    if (own.length === 1 && own[0].label === String(inv.title || '')) follows = (inv.lines as any[]).map((l) => (l === own[0] ? { ...l, label: String(patch.title) } : l));
  }
  if (lines && lines.length) {
    const sum = lines.reduce((n, l) => n + l.amount_cents, 0);
    if (amount === undefined) amount = sum;
    else if (amount !== sum) return { ok: false, error: 'validation', message: 'The lines don’t add up to the amount. Fix one or the other.' };
  }
  if (amount !== undefined) {
    if (amount < MIN_INVOICE_CENTS) return { ok: false, error: 'validation', message: 'An invoice is at least $0.50.' };
    if (amount > MAX_INVOICE_CENTS) return { ok: false, error: 'validation', message: 'That amount is over $1,000,000. Double-check it and try again.' };   // the lines added up
  }
  // unticked, one line that says no more than the title and the amount is a plain amount again
  if (hadTax && lines && lines.length === 1 && lines[0].qty === 1 && lines[0].label === String(patch.title ?? inv.title ?? '')) lines = null;
  const was = Math.round(Number(inv.amount_cents) || 0);
  const wasLines = linesSay(Array.isArray(inv.lines) ? inv.lines : null);
  const amountChanges = amount !== undefined && amount !== was;
  // Dec 13 2026 review, L06 #9 (sales item 341): a new amount with no lines, on an invoice whose lines add up to
  // the old one, left lines for $1,500 under a total of $900 on the invoice, its PDF and the bookkeeper file
  if (amountChanges && lines === undefined && !follows && Array.isArray(inv.lines) && inv.lines.length > 0) {
    const stored = (inv.lines as Array<{ amount_cents?: unknown }>).reduce((n, l) => n + Math.round(Number(l?.amount_cents) || 0), 0);
    if (stored !== amount) return { ok: false, error: 'validation', message: 'This invoice has lines, and they don’t add up to that amount. Change the lines, and the amount follows them.' };
  }
  const linesChange = lines !== undefined && linesSay(lines) !== wasLines;
  if ((amountChanges || linesChange) && partsPaidCents > 0) return { ok: false, error: 'part_paid', message: 'Something has already been paid toward this invoice, so its amount and lines can’t change. The title, the note and the due date still can.' };
  if (amountChanges) { patch.amount_cents = amount; changes.push({ field: 'amount_cents', from: was, to: amount }); }
  if (follows && linesSay(follows) !== wasLines) patch.lines = follows;   // said by the title or the amount it follows
  if (linesChange) { patch.lines = lines; changes.push({ field: 'lines', from: Array.isArray(inv.lines) ? inv.lines : null, to: lines }); }
  // Sales item 438: a note typed on an invoice for one plain amount is printed under its line, so it gets that line: its
  // title, for the whole amount. The note used to take its place
  const title = String(patch.title ?? inv.title ?? '') || 'Invoice', has = 'lines' in patch ? patch.lines : inv.lines;
  // (the same when the note was there already and it is the lines that went, as when the tax is unticked)
  if (('lines' in patch || changes.some((c) => c.field === 'description')) && typedNote({ title, description: patch.description ?? inv.description }) && !(Array.isArray(has) && has.length)) patch.lines = [{ label: title, qty: 1, amount_cents: (amount ?? was) + partsPaidCents }];
  // Dec 13 2026 review, 04 #4: the stored late fee follows its line. Taking the "Late fee" line off
  // (or changing it) with Change left late_fee_cents as it was: the balance invoice billed the fee
  // again, Waive took a second fee off, and every reminder still said a late fee was in the amount.
  const feeWas = Math.max(0, Math.round(Number((inv as { late_fee_cents?: unknown }).late_fee_cents) || 0));
  if (linesChange && feeWas > 0) {
    const feeLine = (lines || []).find((l) => /^late fee\b/i.test(String(l.label || '').trim()));
    const feeNow = feeLine ? Math.max(0, Math.round(Number(feeLine.amount_cents) || 0)) : 0;
    if (feeNow !== feeWas) { patch.late_fee_cents = feeNow; changes.push({ field: 'late_fee_cents', from: feeWas, to: feeNow }); }
  }
  // Sales item 238: a payment plan's part that hasn't gone out can be set to go by itself a few days
  // before its date (APPLY-0452), or to wait for Send again. Only one that has a date.
  if (b?.send_on_due !== undefined) {
    if (typeof b.send_on_due !== 'boolean') return { ok: false, error: 'validation', message: 'Say whether it goes by itself.' };
    const on = b.send_on_due, was2 = inv.send_on_due === true;
    if (on && !invoiceNotSent(inv)) return { ok: false, error: 'bad_state', message: 'This invoice already went out, so there is nothing to send by itself.' };
    const dated = 'due_date' in patch ? !!patch.due_date : /^\d{4}-\d{2}-\d{2}/.test(String(inv.due_date || ''));
    if (on && !dated) return { ok: false, error: 'validation', message: 'Give it a due date first: a part goes by itself a few days before its date.' };
    if (on !== was2) { patch.send_on_due = on; changes.push({ field: 'send_on_due', from: was2, to: on }); }
  }
  return { ok: true, patch, changes };
}

/** Each change in words, for the deal's history and the corrected email. Pure. */
export function changeWords(changes: InvoiceChange[], currency = 'usd'): string[] {
  const money = (c: unknown) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  void currency;
  return changes.map((c) => {
    if (c.field === 'title') return `title: “${c.from}” to “${c.to}”`;
    if (c.field === 'description') return c.to ? `note changed` : 'note removed';
    if (c.field === 'due_date') return `due ${c.from ? dayLabel(c.from) : 'on receipt'} to ${c.to ? dayLabel(c.to) : 'on receipt'}`;
    if (c.field === 'amount_cents') return `amount ${money(c.from)} to ${money(c.to)}`;
    if (c.field === 'send_on_due') return c.to ? 'set to go by itself a few days before its date' : 'set to wait for your Send';   // sales item 238
    if (c.field === 'late_fee_cents') return c.to ? `late fee ${money(c.from)} to ${money(c.to)}` : `late fee of ${money(c.from)} taken off`;   // 04 #4
    return 'lines changed';
  });
}

export interface MoneyBack { amount_cents: number; on: string; method: PayMethod; note: string }
/** Money given back by hand on a paid invoice (sales item 165): the invoice must be paid by
 *  hand (an online payment is refunded in Stripe, which reaches here by itself), the amount
 *  more than nothing and no more than what is still kept, the day not in the future, one of
 *  the five ways. Pure. */
export function validateMoneyBack(b: any, inv: { status?: unknown; paid_method?: unknown; payment_for?: unknown; amount_cents?: unknown; refunded_cents?: unknown } | null, partsPaidCents: number, todayYmd: string): { ok: true; value: MoneyBack; kept_cents: number } | { ok: false; error: string; message: string } {
  if (!inv) return { ok: false, error: 'not_found', message: 'That invoice is no longer here.' };
  if (inv.payment_for) return { ok: false, error: 'bad_state', message: 'Give money back on the invoice itself, not on a part payment.' };
  if (String(inv.status || '') !== 'paid') return { ok: false, error: 'bad_state', message: 'Only a paid invoice can have money given back.' };
  if (!String(inv.paid_method || '')) return { ok: false, error: 'online', message: 'This was paid online. Refund it in Stripe and the invoice will show it by itself.' };
  const paid = Math.round(Number(inv.amount_cents) || 0) + Math.max(0, Math.round(partsPaidCents) || 0);
  const back = Math.max(0, Math.round(Number(inv.refunded_cents) || 0));
  const kept = paid - back;
  const amount = centsSent(b?.amount_cents);
  const usd = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (amount === undefined) return { ok: false, error: 'validation', message: amountSays() };
  if (amount === null || amount < 1) return { ok: false, error: 'validation', message: 'Enter the amount you gave back.' };
  if (amount > kept) return { ok: false, error: 'validation', message: kept > 0 ? `That’s more than the ${usd(kept)} still kept from this invoice.` : 'Everything paid on this invoice has already gone back.' };
  const on = String(b?.on || b?.paid_on || todayYmd).trim();
  if (!okYmd(on) || on < '2000-01-01') return { ok: false, error: 'validation', message: 'Enter the day you gave it back.' };
  if (on > todayYmd) return { ok: false, error: 'validation', message: 'The day can’t be in the future.' };
  const method = String(b?.method || '') as PayMethod;
  if (!(PAY_METHODS as readonly string[]).includes(method)) return { ok: false, error: 'validation', message: 'Pick how you gave it back: check, cash, bank transfer, Zelle or other.' };
  return { ok: true, value: { amount_cents: amount, on, method, note: tidy(b?.note, 300) }, kept_cents: kept };
}

/** Which reminder words Remind now uses: overdue → the gentle "still open" nudge, due today →
 *  "due today", not yet due → "coming up". Pure. */
export function remindNowSlot(dueYmd: unknown, todayYmd: string): 'before' | 'due' | 'after' {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(dueYmd || ''));
  if (!m) return 'after';
  return m[1] < todayYmd ? 'after' : m[1] === todayYmd ? 'due' : 'before';
}
