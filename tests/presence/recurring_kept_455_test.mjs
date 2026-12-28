// ── A recurring invoice never stops, pauses or goes twice because one question got no answer (sales items 455, 434) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/recurring_kept_455_test.mjs
//
// recurring_who_423_test.mjs asks for the deal and the person. Here every question of a run and of a press goes wrong once:
//   A  on its day: whichever question gets no answer, the next runs send it. One invoice, one email, and it goes on next month
//   B  it has to pause (two unpaid, no email, off the contact list): it does, and the studio is always told, once
//   C  Start with today as its first day: one schedule and one email, and a page that hears what is so
//   D  Resume, Pause, Stop, Skip and Change: never "isn't here" or "changed a moment ago" when it only couldn't be read
//   E  two runs at once
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, deal, events, everyWay, fault, invoice, iso, lines, mail, mailAnswers, me, person, press, quiet, req, rows, sentOn, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const RI = await import('../../supabase/functions/presence/routes/recurring_invoices.ts');
const OB = await import('../../supabase/functions/presence/lib/email_outbox.ts');
const H = 3_600_000, DAY = 24 * H, T = Date.parse('2026-12-03T18:00:00Z');   // 10 in the morning in Burbank, the day it goes
const plan = (x, more = {}) => ({ id: x.REC, site_id: x.SITE, deal_id: x.DEAL, title: 'Website care', amount_cents: 15000, currency: 'usd', every: 'month', anchor_day: 3, next_on: '2026-12-03', due_days: 14, times: null, sent_count: 0, status: 'active', paused_reason: '', resumed_at: null, taxed: false, deleted_at: null, created_by: 'owner@studio.example', created_at: iso(T - 60 * DAY), updated_at: iso(T - 60 * DAY), ...more });
const world = (more = {}, tables = () => ({})) => (x) => ({ presence_recurring_invoices: [plan(x, more)], ...tables(x) });
const it = () => rows('presence_recurring_invoices')[0], bell = () => lines(/./, 'active');
const run = () => quiet(() => RI.runRecurringInvoices());
const later = [0.25, 1, 2, 24].map((h) => [T + h * H, async () => { await quiet(() => OB.runEmailOutbox()); await run(); }]);
const act = (x, what, body = {}) => press(() => RI.handleRecurringAction(req(body), siteOf(x), me(x), x.REC, what, {}));

// ═══ A ═══
{
  const well = () => { const v = rows('presence_invoices'); return v.length !== 1 ? `${v.length} invoices` : mail.length !== 1 ? `${mail.length} emails` : !v[0].first_sent_at ? 'no sent date' : it().status !== 'active' ? `it is ${it().status}` : it().next_on !== '2027-01-03' ? `next on ${it().next_on}` : it().sent_count !== 1 ? `${it().sent_count} counted` : events('invoice_sent').length > 1 ? 'two lines in the history' : bell().some((l) => l.kind !== 'invoice_upcoming') ? `on the bell: ${bell().map((l) => l.headline)}` : ''; };
  const r = await everyWay({ seed: () => studio(world()), steps: [[T, run], ...later], check: well });
  ok(`A1 whichever of the run’s ${r.requests} questions gets no answer, it goes out once and goes on next month`, r.tried > 40 && !r.bad.length, r.bad);
  // the email service turns it down for good: next month goes on, and the studio is told to send this one
  const t = await everyWay({
    seed: () => { const x = studio(world()); mailAnswers({ status: 422, message: 'Invalid `to` field.' }); return x; }, steps: [[T, run], ...later],
    check: () => (mail.length ? 'an email went' : it().next_on !== '2027-01-03' ? `next on ${it().next_on}` : bell().filter((l) => /didn’t reach Jordan Ellis$|^An email didn’t go out: Website care/.test(l.headline)).length !== 1 ? `on the bell: ${bell().map((l) => l.headline)}` : events('recurring_invoice').length > 1 ? 'two lines in the history' : ''),
  });
  // when the outbox couldn't write down that it was refused, it asks once more itself, and has a line of its own
  const both = t.bad.filter((b) => /: PATCH [^ ]*email_outbox/.test(b) && /didn’t reach Jordan Ellis,An email didn’t go out/.test(b));
  ok(`A2 the email service turns it down: whichever of ${t.requests} questions gets no answer, the studio is told, once`, t.tried > 40 && t.bad.length === both.length && both.length <= 2, t.bad);
}

// ═══ B ═══
{
  const unpaid = (x) => ({ presence_invoices: [['2026-10-03', x.INV], ['2026-11-03', x.INV2]].map(([on, id]) => invoice(x, { id, title: 'Website care', amount_cents: 15000, recurring_id: x.REC, recurring_on: on, due_date: `${on.slice(0, 8)}17`, created_by: 'recurring', ...sentOn(`${on}T18:00:00.000Z`, `https://pay.example/${on}`) })) });
  for (const [name, reason, tables] of [
    ['the last two are unpaid', 'unpaid', unpaid], ['there is no email on the deal', 'no_email', (x) => ({ presence_contacts: [person(x, { email: '' })] })],
    ['they are off the contact list', 'removed', (x) => ({ presence_contacts: [person(x, { deleted_at: iso(T - 2 * DAY) })] })],
  ]) {
    const told = () => (it().status !== 'paused' || it().paused_reason !== reason ? `it is ${it().status} ${it().paused_reason}` : mail.length ? 'an email went' : bell().filter((l) => /^recurpause:/.test(l.period)).length !== 1 ? `${bell().length} lines on the bell` : events('recurring_invoice').length > 1 ? 'two lines in the history' : '');
    const r = await everyWay({ seed: () => studio(world({}, tables)), steps: [[T, run], ...later], check: told });
    ok(`B it pauses because ${name}: whichever of ${r.requests} questions gets no answer, the studio is told, once`, r.tried > 15 && !r.bad.length, r.bad);
  }
}

// ═══ B2: the same date twice, and somebody else at the same moment ═══
{
  const nobody = (q) => ({ presence_contacts: [person(q, { email: '' })] });
  let x = studio(world({}, nobody), T); await run();
  rows('presence_contacts')[0].email = 'jordan@client.example'; const r = await act(x, 'resume');
  ok('B2 their email is there: Resume, and the line is gone', r.status === 200 && it().status === 'active' && !bell().length, [r, bell()]);
  rows('presence_contacts')[0].email = ''; at(T + H); await run();
  ok('B2 …gone again within the hour: it pauses again, and says so again', it().status === 'paused' && bell().length === 1, [it().status, bell().length]);
  for (const first of ['the run', 'the press']) {
    x = studio(world({}, nobody), T);
    const jobs = first === 'the run' ? [run, () => act(x, 'stop')] : [() => act(x, 'stop'), run];
    await Promise.all(jobs.map((f) => f())); at(T + H); await run();
    ok(`B2 Stop is pressed while a run pauses it (${first} first): stopped, and no line says it only paused`, it().status === 'stopped' && !bell().length, [it().status, bell().map((l) => l.headline)]);
  }
}

// ═══ C ═══
{
  const START = { title: 'Website care', amount_cents: 15000, every: 'month', first_on: '2026-12-03' };
  let first = null;
  const start = async (x) => { first = await press(() => RI.handleRecurringStart(req(START), siteOf(x), me(x), x.DEAL, {})); };
  const r = await everyWay({
    seed: () => studio(), steps: [[T, start], [T + 0.02 * H, async (x) => { if (first.status !== 201) await start(x); }], ...later],
    check: () => (rows('presence_recurring_invoices').length !== 1 ? `${rows('presence_recurring_invoices').length} schedules` : rows('presence_invoices').length !== 1 ? `${rows('presence_invoices').length} invoices` : mail.length !== 1 ? `${mail.length} emails` : it().status !== 'active' || it().next_on !== '2027-01-03' ? `it is ${it().status}, next on ${it().next_on}` : ![201, 409].includes(first.status) ? `the page heard ${first.status} ${first.body?.message}` : ''),
  });
  ok(`C1 Start with today as its first day, pressed again when it said no: one schedule, one invoice, one email (${r.requests} questions)`, r.tried > 40 && !r.bad.length, r.bad);
  // what the first press said, against what it did
  const says = [];
  const s = await everyWay({
    seed: () => studio(), steps: [[T, start]],
    check: (x, went) => { const has = rows('presence_recurring_invoices').length; if (went && has && first.status !== 201) says.push(first.status); return first.status === 201 && !has ? 'said it started, and nothing is there' : first.status === 500 ? `broke: ${first.body?.message}` : /no longer here|Add the client/.test(first.body?.message || '') ? first.body.message : ''; },
  });
  ok('C2 …it never says it started when it didn’t, never blames the deal or the email, and never just breaks', !s.bad.length, s.bad);
  ok('C3 …and a started one is said to be started, but for the one save whose answer got lost', says.length <= 2, says);
}

// ═══ D ═══
{
  const ahead = { next_on: '2027-01-03' }, body = { title: 'Website care', amount_cents: 20000 };
  const presses = [
    ['Resume', { ...ahead, status: 'paused', paused_reason: 'manual' }, (x) => act(x, 'resume'), () => it().status === 'active'],
    ['Pause', ahead, (x) => act(x, 'pause'), () => it().status === 'paused'],
    ['Stop', ahead, (x) => act(x, 'stop'), () => it().status === 'stopped'],
    ['Skip', ahead, (x) => act(x, 'skip'), () => it().next_on !== '2027-01-03'],
    ['Change', ahead, (x) => press(() => RI.handleRecurringChange(req(body, 'PATCH'), siteOf(x), me(x), x.REC, {})), () => it().amount_cents === 20000],
  ];
  for (const [name, more, f, was] of presses) {
    let heard = null;
    const r = await everyWay({
      seed: () => studio(world(more)), steps: [[T, async (x) => { heard = await f(x); }]],
      check: () => (/isn’t here|no longer here|changed a moment ago|changed while you|Add the client/.test(heard.body?.message || '') ? `said: ${heard.body.message}` : heard.status === 500 ? `broke: ${heard.body?.message}` : heard.status === 200 && !was() ? 'said yes, and it isn’t so' : heard.status !== 200 && was() ? `did it, and said ${heard.status} ${heard.body?.message}` : ''),
    });
    ok(`D ${name}: whichever of ${r.requests} questions gets no answer, the page hears what is so`, r.tried > 4 && !r.bad.length, r.bad);
  }
  let x = studio(world(ahead), T); fault({ method: 'PATCH', has: 'presence_recurring_invoices', how: 'lost' });
  await act(x, 'skip');
  ok('D Skip, whose answer got lost, has skipped one', it().next_on === '2027-02-03');
  x = studio(world({ next_on: '2026-12-05' }), T); await run();
  ok('D the line three days ahead is up', lines(/^recurnext:/, 'active').length === 1);
  fault({ method: 'PATCH', has: 'presence_recurring_invoices', how: 'lost' }); await act(x, 'stop');
  ok('D Stop, whose answer got lost: the line “Goes out Dec 5” goes with it', it().status === 'stopped' && !lines(/^recurnext:/, 'active').length, lines(/^recurnext:/, 'active'));
}

// ═══ E ═══
{
  studio(world(), T); await Promise.all([run(), run()]); at(T + H); await run();
  ok('E1 two runs at the same moment: one invoice, one email, one month on', rows('presence_invoices').length === 1 && mail.length === 1 && it().next_on === '2027-01-03', [rows('presence_invoices').length, mail.length, it().next_on]);
  studio(world({}, (x) => ({ presence_contacts: [person(x, { email: '' })] })), T); await Promise.all([run(), run()]);
  ok('E2 …and one that has to pause is told about once', it().status === 'paused' && bell().length === 1 && events('recurring_invoice').length === 1, [it().status, bell().length, events('recurring_invoice').length]);
}

// ═══ F: a line that isn't so any more, and a clock that can't be read ═══
{
  // the studio was told it paused, and then neither the pause nor what became of it could be read. By the next run they are back on the list
  const x = studio(world({}, (q) => ({ presence_contacts: [person(q, { deleted_at: iso(T - 2 * DAY) })] })), T);
  fault({ method: 'PATCH', has: 'presence_recurring_invoices', body: 'paused' }); fault({ has: 'select=status,paused_reason' });
  await run(); const said = bell().length, still = it().status;
  rows('presence_contacts')[0].deleted_at = null; at(T + H); await run();
  ok('F1 it was said to have paused and never did: it goes out, and that line goes with it', said === 1 && still === 'active' && mail.length === 1 && !lines(/^recurpause:/, 'active').length, [said, still, mail.length, bell().map((l) => l.headline)]);
  void x;
  // a studio in Honolulu, where it is 8 in the morning. A clock that can't be read is never the Pacific one
  const far = world({}, (q) => ({ presence_locations: [{ id: q.WHERE, site_id: q.SITE, timezone: 'Pacific/Honolulu', address_line1: '1 Pine St', city: 'Honolulu', region: 'HI', postal_code: '96813', created_at: iso(T - 300 * DAY) }] }));
  const r = await everyWay({ seed: () => studio(far), steps: [[T, run], [T + 0.5 * H, run]], check: () => (mail.length || rows('presence_invoices').length ? 'it went before 9 in the morning there' : '') });
  ok(`F2 before the studio’s own morning nothing goes out, whichever of ${r.requests} questions gets no answer`, r.tried > 3 && !r.bad.length, r.bad);
  at(T + 1.5 * H); studio(far, T); at(T + 1.5 * H); await run();
  ok('F2 …and it goes at 9 there', mail.length === 1, mail.length);
  // what mustn't go doesn't, whichever question gets no answer
  for (const [name, more, tables] of [
    ['it adds tax and there is no rate in Settings', { taxed: true }, () => ({})],
    ['its deal was deleted', {}, (q) => ({ presence_deals: [deal(q, { deleted_at: iso(T - DAY) })] })],
    ['it goes tomorrow', { next_on: '2026-12-04' }, () => ({})], ['it is paused', { status: 'paused', paused_reason: 'manual' }, () => ({})],
  ]) {
    const n = await everyWay({ seed: () => studio(world(more, tables)), steps: [[T, run], [T + H, run], [T + 2 * H, run]], check: () => (mail.length ? `went: ${mail.map((m) => m.subject)}` : '') });
    ok(`F3 ${name}: nothing goes, whichever of ${n.requests} questions gets no answer`, n.tried > 0 && !n.bad.length, n.bad);
  }
}
done();
