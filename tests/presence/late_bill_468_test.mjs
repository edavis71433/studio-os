// ── A bill that goes out after its due date (sales item 468) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/late_bill_468_test.mjs
//
// Part 2 of a payment plan was due Jan 15 and the studio pressed Send on it on Jan 22. With "$25 after 5 days" in Settings the
// customer had the bill, and within the hour a second email: a late fee was added. The next morning a reminder came as well.
// The fee and the overdue reminder now count from the day the bill went out, on the studio's own calendar, when that is later than
// its due date. A bill that went out in time is as it was.
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, db, deal, events, everyWay, fault, inv, invoice, iso, lines, mail, me, person, press, quiet, req, rows, sentOn, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`);
const TZ = 'America/Los_Angeles', DAY = 86_400_000, H = 3_600_000;
const FEE = { late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 5 };
// Friday Jan 22 2027, 10:05 in the morning in Burbank
const SENT = Date.parse('2027-01-22T18:05:00Z');
const run = () => quiet(() => LC.runInvoiceReminders(20));
const fees = () => mail.filter((m) => /late fee/i.test(m.subject + m.html)).length;

// ═══ 1. the rule itself ═══
{
  const bill = { due_date: '2027-01-15', amount_cents: 330000, status: 'open', stripe_url: 'https://pay.example/x', first_sent_at: iso(SENT) };
  const on = (d, over = {}) => LC.lateFeeDue({ ...bill, ...over }, FEE, `2027-01-${d}`, TZ);
  ok('sent a week late: no fee that day, nor on the four after it', ['22', '23', '24', '25', '26'].every((d) => on(d) === 0));
  ok('…and the fee on the fifth day after it went out', on('27') === 2500);
  ok('sent in time: five days after its due date, as it was', on('19', { first_sent_at: '2027-01-05T18:00:00Z' }) === 0 && on('20', { first_sent_at: '2027-01-05T18:00:00Z' }) === 2500);
  ok('sent on its due day: the same', on('19', { first_sent_at: '2027-01-15T18:00:00Z' }) === 0 && on('20', { first_sent_at: '2027-01-15T18:00:00Z' }) === 2500);
  ok('sent at 8 in the evening: it counts from the studio’s own day, not London’s', on('27', { first_sent_at: '2027-01-23T04:00:00Z' }) === 2500 && on('26', { first_sent_at: '2027-01-23T04:00:00Z' }) === 0);
  ok('one from before the app kept that day: from its due date, as it was', on('20', { first_sent_at: null }) === 2500);
}

// ═══ 2. the job: Send on Jan 22, then every hour for a week ═══
const late = (over = {}) => (x) => ({ presence_settings: [settings(x, FEE)], presence_invoices: [invoice(x, { due_date: '2027-01-15', ...sentOn(iso(SENT)), ...over })] });
{
  const x = studio(late(), SENT);
  let first = 0;
  for (let t = SENT + 15 * 60_000; t < SENT + 7 * DAY; t += H) { at(t); await run(); if (!first && inv(x).late_fee_cents) first = t; }
  ok('the fee is added on Jan 27, at the first round of that morning', first && new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric' }).format(first).replace(/\s/g, ' ') === 'Jan 27, 9 AM', first ? iso(first) : 'never');
  ok('…once, for $25, and they hear of it once', inv(x).late_fee_cents === 2500 && inv(x).amount_cents === 332500 && fees() === 1 && mail.length === 1, mail.map((m) => m.subject));
}
// the plan part that waited for its customer's email address goes by itself after its date: the same
{
  const x = studio((y) => ({ presence_settings: [settings(y, FEE)], presence_contacts: [person(y, { email: '' })], presence_invoices: [invoice(y, { due_date: '2027-01-15', send_on_due: true })] }), SENT);
  await run();
  ok('a part that waited: nothing goes while there is no address', !mail.length && !inv(x).first_sent_at);
  rows('presence_contacts')[0].email = 'jordan@client.example';
  at(SENT + H); await run();
  ok('…it goes once there is one', mail.length === 1 && !!inv(x).first_sent_at, mail.map((m) => m.subject));
  for (let t = SENT + 2 * H; t < SENT + 4.5 * DAY; t += 6 * H) { at(t); await run(); }
  ok('…and no fee in the days after it', !inv(x).late_fee_cents && mail.length === 1, mail.map((m) => m.subject));
}

// ═══ 3. a deposit counts from the later of the two: the signing, and the day it went out ═══
{
  const signed = (day) => (x) => ({ presence_settings: [settings(x, FEE)], presence_invoices: [invoice(x, { purpose: 'deposit', title: 'Deposit', due_date: '2027-01-15', mint_key: `contract:${x.DOC}:deposit`, ...sentOn(iso(SENT)) })],
    presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Website agreement', body: 'x', status: 'signed', version: 1, sent_at: '2027-01-10T18:00:00Z', signed_at: day, created_at: '2027-01-10T18:00:00Z', updated_at: day, deleted_at: null, terms_snapshot: null, remind_count: 0, reminded_at: null }] });
  let x = studio(signed('2027-01-18T18:00:00Z'), SENT + 3 * DAY);
  await run();
  ok('a deposit signed before it went out: no fee three days after it went', !inv(x).late_fee_cents && !fees());
  x = studio(signed('2027-01-18T18:00:00Z'), SENT + 5 * DAY);
  await run();
  ok('…and the fee on the fifth', inv(x).late_fee_cents === 2500);
}

// ═══ 4. the reminder: not the next morning ═══
{
  const slot = (d, over = {}, n = 2, again = false) => LC.invoiceReminderSlot({ status: 'open', stripe_url: 'https://pay.example/x', due_date: '2027-01-15', first_sent_at: iso(SENT), created_at: '2026-12-10T18:00:00Z', ...over }, `2027-${d}`, n, again, TZ);
  ok('sent a week late: nothing the next morning', slot('01-23') === null);
  ok('…the overdue reminder two days after it went out, by the studio’s own number of days', slot('01-24') === 'after' && slot('01-26', {}, 5) === null && slot('01-27', {}, 5) === 'after');
  ok('…and the second one a week after that', slot('01-30', {}, 2, true) === 'after' && slot('01-31', {}, 2, true) === 'again');
  ok('sent on its due day: the due day’s reminder the next morning, as it was (sales 416)', slot('01-16', { first_sent_at: '2027-01-15T18:00:00Z' }) === 'due');
  ok('sent in time: as it was', slot('01-14', { first_sent_at: '2027-01-02T18:00:00Z' }) === 'before' && slot('01-15', { first_sent_at: '2027-01-02T18:00:00Z' }) === 'due' && slot('01-17', { first_sent_at: '2027-01-02T18:00:00Z' }) === 'after');
  const by = (d, over = {}) => LC.remindersByDate({ due_date: '2027-01-15', first_sent_at: iso(SENT), created_at: '2026-12-10T18:00:00Z', ...over }, `2027-${d}`, 2, TZ);
  ok('no page says a reminder on the due day is still to come', by('01-22').length === 0 && by('01-23').length === 0 && by('01-10', { first_sent_at: '2027-01-02T18:00:00Z' }).join() === 'before,due');
  const x = studio((y) => ({ presence_settings: [settings(y, { ...FEE, invoice_reminders: true })], presence_invoices: [invoice(y, { due_date: '2027-01-15', ...sentOn(iso(SENT)) })] }), SENT);
  const seen = [];
  for (let t = SENT + H; t < SENT + 6 * DAY; t += H) { at(t); const had = mail.length; await run(); if (mail.length > had) seen.push(new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(t)); }
  ok('all of it together: one reminder on Jan 24, the fee on Jan 27, and never two in one day', seen.join() === 'Jan 24,Jan 27' && mail.length === 2 && /gentle reminder/i.test(mail[0].subject), { seen, mail: mail.map((m) => m.subject) });
  ok('…and the studio’s line doesn’t call the first reminder the third', /automatic reminder/.test(lines(`invremind:${x.INV}:after`)[0].body) && !/third/.test(lines(`invremind:${x.INV}:after`)[0].body), lines(`invremind:${x.INV}:after`)[0].body);
}

// ═══ 5. a question that gets no answer, two rounds at once, the same round twice ═══
for (const [what, t, fee] of [['two days after it went out', SENT + 2 * DAY, 0], ['on the fifth day', SENT + 5 * DAY, 2500]]) {
  const steps = [[t, run], [t + H, run], [t + 2 * H, run]];
  const r = await everyWay({ seed: () => studio(late()), steps, check: (x) => (inv(x).late_fee_cents !== fee ? `the fee is ${inv(x).late_fee_cents}` : inv(x).amount_cents !== 330000 + fee ? `it comes to ${inv(x).amount_cents}` : fees() > (fee ? 1 : 0) ? `${fees()} emails about it` : '') });
  ok(`${what}, whichever of the round’s ${r.requests} questions gets no answer: ${fee ? 'one fee, and never two emails' : 'no fee'}`, r.tried > 5 && !r.bad.length, r.bad);
  const x = studio(late(), t);
  await Promise.all([run(), run()]); await run();
  ok(`${what}, two rounds at once and one more: the same`, inv(x).late_fee_cents === fee && inv(x).amount_cents === 330000 + fee && fees() === (fee ? 1 : 0), { fee: inv(x).late_fee_cents, mail: mail.length });
}
// ═══ 6. a due date moved after it went out ═══
{
  const IC = await import(`${P}/routes/invoice_changes.ts`), S = await import(`${P}/routes/sales.ts`);
  const move = (y, due) => press(() => IC.handleInvoiceEdit(req({ due_date: due }, 'PATCH'), siteOf(y), me(y), y.INV, {}));
  const day = (t) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(t);
  const out = '2027-01-02T18:00:00Z', T = Date.parse('2027-01-20T18:00:00Z');   // it went out on Jan 2; now it is Jan 20
  const bill = (due, more = {}) => (y) => ({ presence_settings: [settings(y, { ...FEE, invoice_reminders: true, ...more })], presence_invoices: [invoice(y, { due_date: due, created_at: out, ...sentOn(out) })] });
  const week = async (from, to) => { const seen = []; for (let t = from; t < to; t += H) { at(t); const had = mail.length; await run(); for (const m of mail.slice(had)) seen.push(`${day(t)} ${/late fee/i.test(m.subject) ? 'fee' : 'reminder'}`); } return seen.join(', '); };
  let x = studio(bill('2027-02-10'), T), r = await move(x, '2027-01-08');
  ok('moved from Feb 10 to Jan 8 on Jan 20: they get it again with that date', r.status === 200 && mail.length === 1 && /Jan(uary)? 8, 2027/.test(mail[0].html), [r.status, mail.map((m) => m.html.match(/Jan[^<]{0,12}/g))]);
  let seen = await week(T + 60_000, T + 8 * DAY);
  ok('…the reminder comes two days after that, and the fee five days after: the days count from the change', seen === 'Jan 22 reminder, Jan 25 fee', seen);
  ok('…and the studio’s line doesn’t count reminders that weren’t', /overdue automatic reminder and the last/.test(lines(`invremind:${x.INV}:after`)[0].body), lines(`invremind:${x.INV}:after`)[0].body);
  x = studio(bill('2027-01-15'), T); await move(x, '2027-01-28'); seen = await week(T + 60_000, T + 15 * DAY);
  ok('moved to a day ahead: everything goes by the new date, as before', seen === 'Jan 21 reminder, Jan 28 reminder, Jan 30 reminder, Feb 2 fee', seen);
  x = studio(bill('2027-02-10'), T); await move(x, '2027-01-08'); at(T + H); await move(x, '2027-01-25'); seen = await week(T + 2 * H, T + 11 * DAY);
  ok('moved back, and then ahead: only the last change counts', seen === 'Jan 20 reminder, Jan 25 reminder, Jan 27 reminder, Jan 30 fee', seen);
  // Resend is the same bill again: they have had it all along, so nothing starts over
  x = studio(bill('2027-01-17'), T); at(T); const again = await press(() => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {})); seen = await week(T + H, T + 4 * DAY);
  ok('Resend three days after its date: the fee still comes five days after the date', again.status === 200 && seen === 'Jan 20 reminder, Jan 22 fee' && String(inv(x).first_sent_at) === out, [again.status, seen]);
  // the change's own line in the history is what the days count from: a lost answer never leaves the bill without it, or with two
  const w = await everyWay({ seed: () => studio(bill('2027-02-10', { invoice_reminders: false })), steps: [[T, (y) => move(y, '2027-01-08')], [T + 60_000, run], [T + H, run], [T + 4.9 * DAY, run]],
    check: (y) => (inv(y).late_fee_cents ? `a fee of ${inv(y).late_fee_cents} before its days were over` : events('invoice_changed').length > 1 ? 'two lines in the history' : '') });
  ok(`a change, whichever of its ${w.requests} questions gets no answer: no fee before the five days are over, one line in the history`, w.tried > 10 && !w.bad.length, w.bad);
  const v = await everyWay({ seed: () => { const y = studio(bill('2027-02-10')); return y; }, steps: [[T + 60_000, run]], check: () => (mail.length ? 'an email went' : '') });
  ok('not late yet: nothing goes, whatever gets no answer', !v.bad.length, v.bad);
  const moved = (y) => ({ ...bill('2027-01-08')(y), presence_deal_events: [{ id: y.DOC, deal_id: y.DEAL, site_id: y.SITE, kind: 'invoice_changed', from_stage: '', to_stage: '', actor: '', actor_kind: '', detail: { invoice_id: y.INV, changes: [{ field: 'due_date', from: '2027-02-10', to: '2027-01-08' }] }, created_at: iso(T) }] });
  const q = await everyWay({ seed: () => studio(moved), steps: [[T + H, run], [T + 2 * H, run]], check: (y) => (mail.length || inv(y).late_fee_cents ? `${mail.map((m) => m.subject)} ${inv(y).late_fee_cents}` : '') });
  ok(`the round after it, whichever of its ${q.requests} questions gets no answer: when the change can’t be read, the fee and the reminder wait`, q.tried > 5 && !q.bad.length, q.bad);
}

// ═══ 7. the last evening of a month: the studio is in Burbank, the customer in New York, the server in London ═══
{
  const both = (y) => settings(y, { ...FEE, invoice_reminders: true });
  const when = async (y, from, to) => { const seen = []; for (let t = from; t < to; t += H) { at(t); const had = mail.length; await run(); if (mail.length > had) seen.push(new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric' }).format(t).replace(/\s/g, ' ')); } return seen.join('; '); };
  // Jan 31 2027, 10:30 in the evening in Burbank: Feb 1 in New York and in London
  const eve = Date.parse('2027-02-01T06:30:00Z'), morning = '2027-01-10T18:00:00Z';
  let x = studio((y) => ({ presence_settings: [both(y)], presence_invoices: [invoice(y, { due_date: '2027-01-31', ...sentOn(morning) })] }), eve);
  await run();
  ok('a bill due Jan 31, at 10:30 that evening: it says “due today”, never late', mail.length === 1 && /due today/i.test(mail[0].subject), mail.map((m) => m.subject));
  let seen = await when(x, eve + H, eve + 7 * DAY);
  ok('…the overdue one is on Feb 2 and the fee on Feb 5, in the studio’s morning', seen === 'Feb 2, 9 AM; Feb 5, 9 AM', seen);
  x = studio((y) => ({ presence_settings: [both(y)], presence_invoices: [invoice(y, { due_date: '2027-01-31', created_at: iso(eve - H), ...sentOn(iso(eve)) })] }), eve);
  seen = await when(x, eve + H, eve + 7 * DAY);
  ok('one sent at 10:30 on the evening it is due went out in time: the fee counts from Jan 31', seen === 'Feb 1, 9 AM; Feb 2, 9 AM; Feb 5, 9 AM' && inv(x).late_fee_cents === 2500, seen);
  const past = eve + 2 * H;   // 12:30 at night: Feb 1 in Burbank too
  x = studio((y) => ({ presence_settings: [both(y)], presence_invoices: [invoice(y, { due_date: '2027-01-31', created_at: iso(eve), ...sentOn(iso(past)) })] }), past);
  seen = await when(x, past + H, past + 7 * DAY);
  ok('…and one sent at half past midnight went out a day late: a day more for both', seen === 'Feb 3, 9 AM; Feb 6, 9 AM', seen);
  // what the customer's own page says: late from the day after the due date where the customer is. It names no day for a fee
  const page = Deno.readTextFileSync(new URL('../../client.html', import.meta.url)), fn = /function moneyState\(i,todayYmd,pending\)\{[\s\S]*?\n\}/.exec(page)[0];
  const state = new Function(`${fn}; return moneyState;`)();
  ok('the customer’s page: due Jan 31 is “upcoming” on Jan 31 and “overdue” on Feb 1, by the calendar where they are', state({ status: 'open', due_date: '2027-01-31' }, '2027-01-31') === 'upcoming' && state({ status: 'open', due_date: '2027-01-31' }, '2027-02-01') === 'overdue');
}
// ═══ its date moved twice: the last change counts ═══
{
  const START = Date.parse('2026-12-28T18:00:00Z'), DAYS = 86_400_000;
  const change = (q, day, to) => ({ id: crypto.randomUUID(), site_id: q.SITE, deal_id: q.DEAL, kind: 'invoice_changed', detail: { invoice_id: q.INV, changes: [{ field: 'due_date', to }] }, created_at: iso(START - day * DAYS) });
  const x = studio((q) => ({ presence_settings: [settings(q, { late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 5 })], presence_invoices: [invoice(q, { due_date: '2026-12-20', ...sentOn(iso(START - 60 * DAYS)) })], presence_deal_events: [change(q, 20, '2026-12-05'), change(q, 2, '2026-12-20')] }), START);
  const feeAfter = async (d) => { at(START + d * DAYS); await quiet(() => LC.runInvoiceReminders(20)); return inv(x).late_fee_cents || 0; };
  ok('its date moved to a passed day twice: the days before a fee count from the last change', (await feeAfter(0)) === 0 && (await feeAfter(2)) === 0 && (await feeAfter(3)) === 2500, inv(x).late_fee_cents);
}
void db; void deal; void fault;
done();
