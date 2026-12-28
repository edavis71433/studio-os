// ── A question that gets no answer never ends in a fee or an email (sales item 460) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/unread_no_go_460_test.mjs
//
// The hourly round asks the database a few dozen questions before it adds a late fee, reminds somebody or sends a payment part. When
// one of them came back refused, it asked an older, shorter one, or took it for "no". So a part that never went out got a late fee,
// a client was asked for the old amount an hour before the fee's own email, and a studio's own words were left out.
// Each case is run once with nothing wrong. Then every request of that round goes wrong in turn, in every way it can, and the next
// two rounds find everything well again. What the client got by the end may be less, never more or other than in the first run.
//   A  the client: no email that doesn't go normally, no fee that isn't due, and the studio's own words in it
//   B  one day: never a reminder for the old amount beside the late fee's email
//   C  the studio: never asked to send a part that goes by itself
//   D  the round's first question: shorter ones are for an older database, never for a busy one
//   E  the job: what waits for an answer is counted, so the run is marked failed and asked again, and a fault that lasts is seen
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, calm, deal, everyWay, fault, inv, invoice, iso, lines, mail, person, quiet, rows, sentOn, settings, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const H = 3_600_000, DAY = 24 * H, T = Date.parse('2027-01-20T18:05:00Z');   // Wednesday Jan 20, 10:05 in the morning in Burbank
const run = () => quiet(() => LC.runInvoiceReminders(20));
const OURS = { invoice_reminder_before_message: 'Our words before.', invoice_reminder_due_message: 'Our words that day.', invoice_reminder_after_message: 'Our words after.', invoice_reminder_again_message: 'Our words again.' };
const on = (x, more = {}) => [settings(x, { invoice_reminders: true, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 5, invoice_overdue_repeat: true, ...OURS, ...more })];
const out = (due, more = {}) => (x) => invoice(x, { due_date: due, ...sentOn(iso(T - 19 * DAY)), ...more });
const one = (make, more = () => ({}), over = {}) => (x) => ({ presence_settings: on(x, over), presence_invoices: [make(x)], ...more(x) });
const off = (x) => ({ presence_contacts: [person(x, { deleted_at: iso(T - DAY) })] });
const agreement = (more) => (x) => ({ presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Agreement', body: 'x', status: 'sent', version: 1, sent_at: iso(T - 20 * DAY), signed_at: null, created_at: iso(T - 20 * DAY), updated_at: iso(T - 20 * DAY), deleted_at: null, terms_snapshot: null, remind_count: 0, reminded_at: null, ...more }] });
const deposit = (x) => out('2027-01-10', { purpose: 'deposit', title: 'Deposit', mint_key: `agreement-deposit:${x.DOC}` })(x);
const trashed = (x) => {
  const their = crypto.randomUUID(), site = crypto.randomUUID(), studios = { id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence', custom_domain: null };
  return { presence_deals: [deal(x, { converted_client_id: their, converted_site_id: site })], presence_contacts: [person(x, { client_id: their })], presence_sites: [studios, { ...studios, id: site, client_id: their }], presence_agency_clients: [{ site_id: site, status: 'trashed' }] };
};
const moved = (x) => ({ presence_deal_events: [{ id: crypto.randomUUID(), site_id: x.SITE, deal_id: x.DEAL, kind: 'invoice_changed', detail: { invoice_id: x.INV, changes: [{ field: 'due_date', from: '2027-02-10', to: '2027-01-10' }] }, created_at: iso(T - H) }] });
const part = (due, more = {}) => (x) => invoice(x, { title: 'Part 2 of 3', send_on_due: true, due_date: due, ...more });
const byHand = { stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old', updated_at: iso(T - 9 * DAY) };

// what the client gets with nothing wrong: [the case, how many emails, the fee, which of the studio's words, its tables, when]
const CASES = [
  ['due today', 1, 0, 'Our words that day.', one(out('2027-01-20'))],
  ['two days over', 1, 0, 'Our words after.', one(out('2027-01-18'))],
  ['the late fee is due today', 1, 2500, '', one(out('2027-01-14'))],
  ['the late fee is due, and they are off the contact list', 0, 2500, '', one(out('2027-01-14'), off)],
  ['due today, and they are off the contact list', 0, 0, '', one(out('2027-01-20'), off)],
  ['the late fee was waived', 0, 0, '', one(out('2027-01-10', { late_fee_waived_at: iso(T - DAY) }), undefined, { invoice_reminders: false })],
  ['they say they paid', 0, 0, '', one(out('2027-01-10', { client_says_paid: { at: iso(T - DAY), how: 'check' } }))],
  ['their payment is on its way', 0, 0, '', one(out('2027-01-10', { processing_since: iso(T - DAY) }))],
  ['its due date was moved to a passed day an hour ago', 0, 0, '', one(out('2027-01-10'), moved)],
  ['a deposit whose agreement isn’t signed', 0, 0, '', one(deposit, agreement({}))],
  ['a deposit whose agreement was signed yesterday', 0, 0, '', one(deposit, agreement({ status: 'signed', signed_at: iso(T - DAY) }))],
  ['a deposit they signed for ten days ago, and its late fee is due today', 1, 2500, '', one((x) => ({ ...deposit(x), due_date: '2027-01-14' }), agreement({ status: 'signed', signed_at: iso(T - 10 * DAY) }))],
  ['the customer is in the Trash', 0, 0, '', one(out('2027-01-14'), trashed)],
  ['a part whose link was made by hand', 0, 0, '', one(part('2027-01-10', byHand))],
  ['a part that goes today', 1, 0, '', one(part('2027-01-22'))],
  ['a part that goes at 9, at 1 in the morning', 0, 0, '', one(part('2027-01-23')), T - 9 * H],
  ['a part with nobody to send it to', 0, 0, '', one(part('2027-01-22'), (x) => ({ presence_contacts: [person(x, { email: '' })] }))],
  ['a part on a deal that was closed', 0, 0, '', one(part('2027-01-22'), (x) => ({ presence_deals: [deal(x, { stage: 'lost' })] }))],
];

// ═══ A, C ═══
const asks = () => lines(/:draft:/, 'active').map((l) => l.headline);
for (const [name, emails, fee, words, tables, t = T] of CASES) {
  let subjects = null;
  const said = () => mail.map((m) => m.subject.replace(' #0101', ''));   // its number rides along when it could be read
  const r = await everyWay({
    seed: () => studio(tables, t), steps: [[t, run], [t + H, run], [t + 2 * H, run]],
    check: (x, went) => {
      if (!went) { subjects = said(); return mail.length !== emails || (inv(x).late_fee_cents || 0) !== fee ? `${mail.length} emails, a fee of ${inv(x).late_fee_cents}` : ''; }
      const more = said().filter((s) => !subjects.includes(s));
      return more.length || mail.length > emails ? `went: ${said().join(', ')}` : (inv(x).late_fee_cents || 0) > fee ? `a fee of ${inv(x).late_fee_cents}`
        : words && mail.some((m) => !m.html.includes(words)) ? 'not in the studio’s own words' : asks().length ? `asked: ${asks()}` : '';
    },
  });
  ok(`A ${name}: ${emails ? 'one email' : 'no email'}${fee ? ', one fee' : ' and no fee'}, whichever of ${r.requests} questions gets no answer`, r.tried > 10 && !r.bad.length, r.bad);
}

// ═══ B ═══
{
  // who it goes to couldn't be read, so the fee waits an hour. The reminder that was due as well waits with it
  for (const [what, has] of [['the fee’s own setting', 'select=late_fee_mode'], ['who it goes to', 'presence_contacts?id=in.'], ['what was paid in parts', 'payment_for=eq.'], ['whose studio it is', 'presence_sites?id=eq.']]) {
    const x = studio(one(out('2027-01-14')), T);
    fault({ has }); await run();
    const first = [mail.length, inv(x).late_fee_cents || 0];
    calm(); at(T + H); await run();
    ok(`B ${what} couldn’t be read: no fee and no reminder that hour, and the next one adds the fee and says so`, !first[0] && !first[1] && inv(x).late_fee_cents === 2500 && mail.length === 1 && /late fee/i.test(mail[0].subject) && lines(/:latefee$/, 'active').length === 1, [first, mail.map((m) => m.subject)]);
  }
  // refused for good (the amount is past what the table takes): the fee can't be added, and its reminder doesn't wait for that
  const x = studio(one(out('2027-01-14')), T);
  const real = globalThis.fetch; globalThis.fetch = (u, i = {}) => (i.method === 'PATCH' && String(i.body).includes('late_fee_cents') ? Promise.resolve(new Response('{"code":"23514"}', { status: 400 })) : real(u, i));
  try { await run(); } finally { globalThis.fetch = real; }
  ok('B a fee the database won’t take: the reminder goes', !inv(x).late_fee_cents && mail.length === 1 && /reminder/i.test(mail[0].subject), mail.map((m) => m.subject));
  // paid by check in the moment the fee was being saved: the save finds nothing to change, and what was read before that asks for nothing
  const y = studio(one(out('2027-01-14')), T);
  globalThis.fetch = (u, i = {}) => { if (i.method === 'PATCH' && String(i.body).includes('late_fee_cents')) Object.assign(inv(y), { status: 'paid', paid_at: iso(T), paid_method: 'check' }); return real(u, i); };
  try { await run(); } finally { globalThis.fetch = real; }
  ok('B paid while the fee was being added: no fee, and no reminder for a bill that is paid', !inv(y).late_fee_cents && inv(y).status === 'paid' && !mail.length, mail.map((m) => m.subject));
}

// ═══ C ═══
{
  // nobody is asked "Send it?" about a part that goes by itself in the morning, and a part that waits for Send is still asked about
  const x = studio(one(part('2027-01-23')), T - 9 * H);
  fault({ has: /stripe_url=is.null.*send_on_due/, times: 9 }); await run();
  ok('C a busy database: a part that goes by itself isn’t called “not sent yet”', !asks().length, asks());
  calm(); at(T); await run();
  ok('C …and it goes in the morning', mail.length === 1 && !!inv(x).first_sent_at);
  studio(one(part('2027-01-23', { send_on_due: false })), T - 9 * H); await run();
  ok('C one that waits for Send is asked about as before', asks().length === 1, asks());
}

// ═══ D ═══
{
  // a database without the newest column answers 400, and is asked the shorter question; a busy one isn't
  const old = (col) => { const real = globalThis.fetch; globalThis.fetch = (u, i = {}) => (decodeURIComponent(String(u)).includes(col) && (i.method || 'GET') === 'GET' ? Promise.resolve(new Response(JSON.stringify({ code: '42703', message: `column ${col} does not exist` }), { status: 400 })) : real(u, i)); return () => { globalThis.fetch = real; }; };
  let x = studio(one(out('2027-01-20')), T), back = old('send_on_due');
  try { await run(); } finally { back(); }
  ok('D a database without the newest invoice column: reminders go as before', mail.length === 1 && !!x);
  x = studio(one(out('2027-01-20')), T); back = old('invoice_reminder_due_message');
  try { await run(); } finally { back(); }
  ok('D …and one without the studio’s own words: the reminder goes in ours', mail.length === 1 && !mail[0].html.includes('Our words'));
  const settingsOf = async () => (await quiet(() => LC.automationSettingsFor(x.SITE)));
  studio(one(out('2027-01-20')), T); x = { SITE: rows('presence_sites')[0].id };
  fault({ has: 'invoice_reminder_due_message' }); const once = await settingsOf();
  fault({ has: 'invoice_reminder_due_message', times: 2 }); const busy = await settingsOf(); calm();   // busy twice: never the shorter question, which leaves their words out
  fault({ has: 'presence_settings', times: 9 }); const never = await settingsOf(); calm();
  ok('D the settings are asked twice, and unread they are all off', once.invoice_reminders === true && once.invoice_reminder_words.due === 'Our words that day.' && busy.invoice_reminders === false && never.invoice_reminders === false, [once.invoice_reminder_words, busy.invoice_reminders, never.invoice_reminders]);
}

// ═══ E ═══
{
  // a bill that waits says nothing to the client or the studio, so the job has to: with `failures` the chore is asked again by the
  // next run, and a fault that lasts reaches the health check (routes/system.ts sweepIssues)
  const { sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');
  const other = (x) => ({ presence_invoices: [out('2027-01-14')(x), out('2027-01-14')(x)].map((v, i) => (i ? { ...v, id: x.INV2, title: 'Hosting', deal_id: x.REC } : v)), presence_deals: [deal(x), deal(x, { id: x.REC, contact_id: x.DOC })], presence_contacts: [person(x), person(x, { id: x.DOC, email: 'robin@client.example' })] });
  const says = (r) => sweepIssues({ invoice_nudges: r }).length;
  for (const [what, has, alone] of [
    ['what was paid in parts', (x) => `payment_for=eq.${x.INV}`, true], ['who it goes to', (x) => new RegExp(`presence_contacts\\?id=in\\.\\(${x.PERSON}`), true],
    ['the fee’s own setting', () => 'select=late_fee_mode'], ['the reminders’ setting', () => 'invoice_reminder_due_message'], ['whose studio it is', () => 'presence_sites?id=eq.'], ['its due date’s history', () => 'kind=eq.invoice_changed'], ['the list of invoices', () => 'presence_invoices?status=eq.open'],
  ]) {
    const x = studio(one(out('2027-01-14'), other), T);
    fault({ has: has(x), times: 999 }); const days = [];
    for (let d = 0; d < 5; d++) { at(T + d * DAY); days.push(says(await run())); }
    const others = !alone || (inv(x, 'INV2').late_fee_cents === 2500 && mail.some((m) => m.to === 'robin@client.example'));
    calm(); at(T + 5 * DAY); const after = says(await run());
    ok(`E ${what} can’t be read for days: the job says so each time${alone ? ', the other bill isn’t held up,' : ''} and is clean once it is answered`, days.every((n) => n === 1) && others && after === 0 && inv(x).late_fee_cents === 2500, [days, others, after, inv(x).late_fee_cents]);
  }
  studio(one(out('2027-01-14')), T); const fine = await run();
  ok('E nothing wrong: the job is clean', says(fine) === 0 && !('failures' in fine), fine);
  // the rest of what waited without a word: the Trash, a deposit's agreement, what was sent before, the studio's name, a line that
  // can't be written, a plan's part, and "Send it?"
  const part = (x) => invoice(x, { due_date: '2027-01-21', send_on_due: true }), draft = (x) => invoice(x, { due_date: '2027-01-21' });
  const signed = agreement({ status: 'signed', signed_at: iso(T - 12 * DAY) }), late = out('2027-01-14');
  for (const [what, of, f, more = {}] of [
    ['who is in the Trash', one(late), { has: 'presence_agency_clients?status=eq.trashed' }],
    ['a deposit’s agreement', one(deposit, signed), { has: 'presence_contracts?' }], ['a deposit’s agreement, with only the late fee on', one(deposit, signed, { invoice_reminders: false }), { has: 'presence_contracts?' }],
    ['what was sent before', one(late, () => ({}), { late_fee_mode: 'off' }), { has: 'kind=eq.deal_followup&period=in.' }], ['the studio’s name', one(late, () => ({}), { late_fee_mode: 'off' }), { has: 'presence_identity?' }],
    ['the reminder’s line, which can’t be written,', one(late, () => ({}), { late_fee_mode: 'off' }), { method: 'POST', has: 'presence_plan_notices' }],
    ['the parts that go by themselves', one(part), { has: 'send_on_due=eq.true' }], ['who a part goes to', one(part), { has: 'presence_contacts?' }], ['a part’s mark, which can’t be written,', one(part), { method: 'POST', has: 'presence_plan_notices' }],
    ['the invoices that weren’t sent', one(draft), { has: /link_gen=eq\.0.*select=[a-z_,]*payment_for,send_on_due&/ }], ['“Send it?”, which can’t be written,', one(draft), { method: 'POST', has: 'presence_plan_notices' }],
  ]) {
    studio(of, T); fault({ ...f, times: 999 }); const held = await run(), then = mail.length;
    calm(); at(T + H / 4); const after = await run(); at(T + H / 2); const later = await run();
    ok(`E ${what} can’t be read or saved: the job says so, nothing goes, and it is made good within the quarter hour`, says(held) === 1 && then === 0 && says(later) === 0 && (mail.length === 1 || lines(/:draft:/).length === 1), [held, then, after, later, mail.map((m) => m.subject), lines(/./).map((l) => l.period)]);
  }
  // and nothing harmless is counted, or the health check would ring for it: records that wait for good reason, ten days long
  const waits = [];
  for (const [what, of] of [
    ['a deposit they haven’t signed for', one(deposit, agreement({}))], ['an agreement taken back', one(deposit, agreement({ status: 'voided' }))], ['somebody off the contact list', one(late, off)], ['no email anywhere', one(late, (x) => ({ presence_contacts: [person(x, { email: '' })] }))],
    ['a deal in Recently deleted', one(late, (x) => ({ presence_deals: [deal(x, { deleted_at: iso(T - DAY) })] }))], ['a customer in the Trash', one(late, trashed)], ['they say they paid', one(out('2027-01-14', { client_says_paid: { at: iso(T - DAY), count: 1 } }))],
    ['a part with no email to go to', one(part, (x) => ({ presence_contacts: [person(x, { email: '' })] }))], ['a part whose link the studio made', one((x) => ({ ...part(x), stripe_url: 'https://pay.example/five', stripe_payment_link_id: 'plink_five' }))], ['a part to somebody off the list', one(part, off)],
    ['an invoice that waits to be sent', one(draft)], ['everything switched off', one(late, () => ({}), { invoice_reminders: false, late_fee_mode: 'off' })], ['a late one with everything on', one(late)],
  ]) { studio(of, T); for (let d = 0; d < 10; d++) { at(T + d * DAY); const r = await run(); if (says(r) || 'failures' in r) waits.push([what, d, r]); } }
  ok('E thirteen records that wait for a good reason, ten days long: none is counted as unanswered', !waits.length, waits);
}
done();
