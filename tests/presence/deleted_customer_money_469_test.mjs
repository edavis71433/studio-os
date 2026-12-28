// ── Money and a customer the studio deletes (sales item 469) ─────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/deleted_customer_money_469_test.mjs
//
// Delete customer went through while a card was charged every month, and bills went on to somebody the studio had deleted.
//   A  Delete asks first: a retainer, a recurring invoice, a plan part set to go by itself, a bill that is out. Whichever
//      question gets no answer, nobody is deleted while money runs
//   B  the recurring invoice of a deleted customer pauses, says why and the way back; only a website in the Trash changes nothing
//   C  the same for a reminder, a plan part and a document's reminder: none goes, and the studio is told once
//   D  what the deal says of it, and the press that would start it again
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, calm, deal, everyWay, fault, invoice, iso, lines, mail, me, person, press, quiet, req, rows, sentOn, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const { handleCustomerDelete, handleCustomerRestore } = await import(`${P}/routes/customers.ts`);
const RI = await import(`${P}/routes/recurring_invoices.ts`);
const L = await import(`${P}/commerce/lifecycle.ts`);
const { dealInTrash, heldReminders } = await import(`${P}/lib/reminders_go.ts`);
const { remindWords } = await import(`${P}/lib/next_step.ts`);
const H = 3_600_000, DAY = 24 * H, T = Date.parse('2026-12-03T18:00:00Z');   // 10 in the morning in Burbank
const u = (k) => `11111111-1111-4111-8111-${String(k).padStart(12, '0')}`;
const THEM = u(1), PROJECT = u(2), LINK = u(3), DEAL2 = u(4), THEIR_SITE = u(5), AGENCY = u(6), OTHER = u(7);
const plan = (x, more = {}) => ({ id: x.REC, site_id: x.SITE, deal_id: x.DEAL, title: 'Website care', amount_cents: 15000, currency: 'usd', every: 'month', anchor_day: 3, next_on: '2026-12-03', due_days: 14, times: null, sent_count: 0, status: 'active', paused_reason: '', resumed_at: null, taxed: false, deleted_at: null, created_by: 'owner@studio.example', created_at: iso(T - 60 * DAY), updated_at: iso(T - 60 * DAY), ...more });
const link = (x, more = {}) => ({ id: LINK, agency_site_id: x.SITE, customer_client_id: THEM, customer_site_id: null, project_id: PROJECT, status: 'active', created_at: iso(T - 90 * DAY), ...more });
const cut = (x, more = {}) => ({ id: u(9), studio_site_id: x.SITE, client_id: THEM, name: 'Wanda Works', email: 'jordan@client.example', site_id: null, site_to_trash: false, ended_links: [LINK], deleted_projects: [PROJECT], deleted_contacts: [], deleted_by: 'owner@studio.example', deleted_at: iso(T - 2 * DAY), restored_at: null, closed_at: null, ...more });
/** Wanda Works, a customer with one deal made into them. */
const world = (tables = () => ({})) => (x) => ({
  clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, contact_id: null, deleted_at: null }, { id: THEM, name: 'Wanda Works', email: '', contact_email: null, contact_id: null, deleted_at: null }],
  presence_contacts: [person(x, { client_id: THEM })], presence_deals: [deal(x, { converted_client_id: THEM, converted_at: iso(T - 60 * DAY) })],
  presence_projects: [{ id: PROJECT, site_id: x.SITE, name: 'New website', deal_id: x.DEAL, status: 'active', deleted_at: null, created_at: iso(T - 60 * DAY), updated_at: iso(T - 60 * DAY) }],
  presence_service_links: [link(x)], ...tables(x),
});
/** The same after Delete customer, for one whose person is still on the contact list (never tied to them, or there again since). */
const deleted = (tables = () => ({}), more = {}) => world((x) => ({ presence_contacts: [person(x)], presence_service_links: [link(x, { status: 'ended' })], presence_deleted_customers: [cut(x, more)], ...tables(x) }));
const del = (x) => press(() => handleCustomerDelete(req({}), siteOf(x), me(x), THEM, {}));
const whole = (x) => !rows('presence_deleted_customers').some((r) => !r.restored_at) && rows('presence_service_links')[0].status === 'active' && !rows('presence_contacts').some((p) => p.id === x.PERSON && p.deleted_at) && !rows('presence_projects')[0].deleted_at;
const LIVE = { status: 'active', amount_cents: 9900, interval: 'month', stripe_subscription_id: 'sub_1' };

// ═══ A ═══
const RUNS = [
  ['a retainer charges their card', (x) => ({ presence_deals: [deal(x, { converted_client_id: THEM, retainer: LIVE })] }), 'cancel the retainer'],
  ['a retainer waits for their approval', (x) => ({ presence_deals: [deal(x, { converted_client_id: THEM, retainer: { ...LIVE, status: 'pending' } })] }), 'cancel the retainer that is waiting for approval'],
  ['a second approval still charges, though the retainer is set to end', (x) => ({ presence_deals: [deal(x, { converted_client_id: THEM, retainer: { ...LIVE, ends_at: iso(T + 9 * DAY), extra_subscription_ids: ['sub_2'] } })] }), 'cancel the retainer'],
  ['a recurring invoice runs', (x) => ({ presence_recurring_invoices: [plan(x)] }), 'stop the recurring invoice “Website care”'],
  ['a plan part is set to go by itself', (x) => ({ presence_invoices: [invoice(x, { send_on_due: true, due_date: '2027-02-15' })] }), 'stop “Second payment” from going by itself'],
  ['a bill is out and unpaid', (x) => ({ presence_invoices: [invoice(x, sentOn(iso(T - 5 * DAY)))] }), 'void invoice #0101 or mark it paid'],
  ['a part is out whose pay link is off for now', (x) => ({ presence_invoices: [invoice(x, { first_sent_at: iso(T - 5 * DAY), link_gen: 1 })] }), 'void invoice #0101 or mark it paid'],
  ['it runs on a second deal of theirs', (x) => ({ presence_deals: [deal(x, { converted_client_id: THEM }), deal(x, { id: DEAL2, title: 'Care plan', stage: 'proposal', retainer: LIVE })] }), 'cancel the retainer', 'Care plan'],
];
for (const [name, tables, todo, on = 'New website'] of RUNS) {
  const x = studio(world(tables), T), r = await del(x);
  ok(`A1 ${name}: nobody is deleted, and it says what to do`, r.status === 409 && r.body.error === 'money_running' && whole(x) && r.body.message === `Wanda Works still has money running. On “${on}”, ${todo}. Then you can delete them.`, r);
  const e = await everyWay({ seed: () => studio(world(tables)), steps: [[T, del]], check: (y) => (whole(y) ? '' : 'they were deleted') });
  ok(`A1 …whichever of its ${e.requests} questions gets no answer`, e.tried >= 8 && !e.bad.length, e.bad);
}
{
  const x = studio(world((q) => ({ presence_deals: [deal(q, { converted_client_id: THEM, retainer: LIVE })], presence_recurring_invoices: [plan(q)], presence_invoices: [invoice(q, sentOn(iso(T - 5 * DAY))), invoice(q, { id: q.INV2, number: 102, ...sentOn(iso(T - 4 * DAY), 'https://pay.example/six') })] })), T), r = await del(x);
  ok('A2 all of it at once, in one sentence', r.body?.message === 'Wanda Works still has money running. On “New website”, cancel the retainer, stop the recurring invoice “Website care” and void its 2 unpaid invoices or mark them paid. Then you can delete them.', r);
}
for (const [name, tables] of [
  ['nothing runs', () => ({})],
  ['the retainer is set to end, so nothing more is charged', (x) => ({ presence_deals: [deal(x, { converted_client_id: THEM, retainer: { ...LIVE, ends_at: iso(T + 9 * DAY) } })] })],
  ['the retainer is cancelled', (x) => ({ presence_deals: [deal(x, { converted_client_id: THEM, retainer: { ...LIVE, status: 'canceled' } })] })],
  ['the recurring invoice is paused or stopped', (x) => ({ presence_recurring_invoices: [plan(x, { status: 'paused', paused_reason: 'manual' }), plan(x, { id: u(20), status: 'stopped' })] })],
  ['a bill was made and never sent, or is paid or void', (x) => ({ presence_invoices: [invoice(x), invoice(x, { id: x.INV2, number: 102, status: 'paid', paid_at: iso(T - DAY), ...sentOn(iso(T - 5 * DAY)) }), invoice(x, { id: u(21), number: 103, status: 'void', ...sentOn(iso(T - 5 * DAY)) })] })],
]) {
  const x = studio(world(tables), T), r = await del(x);
  ok(`A3 ${name}: they are deleted, as before`, r.status === 200 && rows('presence_deleted_customers').length === 1 && rows('presence_service_links')[0].status === 'ended', r);
}
{
  // a database without the newer invoice columns is asked again; one that is only busy is not a customer who owes nothing
  const x = studio(world((q) => ({ presence_invoices: [invoice(q, { first_sent_at: iso(T - 5 * DAY), link_gen: 1 })] })), T);
  const S = await import(`${P}/routes/sales.ts`);
  fault({ method: 'GET', has: /presence_invoices\?deal_id/, how: 'refused' });
  const said = await quiet(() => S.moneyStillRunning(x.SITE, x.DEAL, null)); calm();
  ok('A4 deleting a deal: a bill that couldn’t be read once isn’t taken for one that never went out', /wasn’t deleted/.test(said), said);
}

// ═══ B ═══
const run = () => quiet(() => RI.runRecurringInvoices()), it = () => rows('presence_recurring_invoices')[0], bell = () => lines(/./, 'active');
const act = (x, what, body = {}) => press(() => RI.handleRecurringAction(req(body), siteOf(x), me(x), x.REC, what, {}));
const care = (x) => ({ presence_recurring_invoices: [plan(x)] });
const later = [1, 2, 24, 24 * 31].map((h) => [T + h * H, run]);
for (const [name, more, back] of [
  ['two days ago', {}, 'To go on with it, bring them back and resume it on the deal: Recently deleted keeps them until December 31. Or stop it there.'],
  ['two days ago, and their website stays on Sites', { site_id: THEIR_SITE }, 'To go on with it, bring them back and resume it on the deal: Recently deleted keeps them until December 31. Or stop it there.'],
  ['last summer', { deleted_at: iso(T - 160 * DAY), closed_at: iso(T - 130 * DAY) }, 'To go on with it, start it on a new deal for them. Or stop it there.'],
]) {
  studio(deleted(care, more), T); await run(); at(T + H); await run();
  ok(`B1 deleted ${name}: it pauses, no bill is made, and the studio reads why and the way on, once`, it().status === 'paused' && it().paused_reason === 'deleted' && !rows('presence_invoices').length && !mail.length && bell().length === 1
    && bell()[0].body === `You deleted this customer, and nothing goes by itself to somebody you deleted, so the invoice didn’t go out. ${back}`, [it().status, it().paused_reason, bell().map((l) => l.body)]);
}
{
  const r = await everyWay({ seed: () => studio(deleted(care)), steps: [[T, run], ...later], check: () => (it().status !== 'paused' || it().paused_reason !== 'deleted' ? `it is ${it().status} ${it().paused_reason}` : rows('presence_invoices').length || mail.length ? 'a bill was made or went' : bell().filter((l) => /^recurpause:/.test(l.period)).length !== 1 ? `${bell().length} lines on the bell` : '') });
  ok(`B2 whichever of ${r.requests} questions gets no answer: never a bill, and always told, once`, r.tried > 15 && !r.bad.length, r.bad);
  studio(deleted(care), T); await Promise.all([run(), run()]);
  ok('B2 two runs at once: one line, no bill', it().status === 'paused' && bell().length === 1 && !mail.length && !rows('presence_invoices').length, bell().length);
}
const theirs = (x, state) => ({ presence_sites: [...rows('presence_sites'), { id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence' }, { id: THEIR_SITE, client_id: THEM, status: 'live', edition: 'presence' }].filter((s, i, a) => a.findIndex((t) => t.id === s.id) === i), presence_agencies: [{ id: AGENCY, name: 'Pine Studio', home_site_id: x.SITE }], presence_agency_clients: [{ agency_id: AGENCY, site_id: THEIR_SITE, status: state }] });
for (const [name, seed] of [
  ['only their website is in the Trash', world((x) => ({ ...care(x), presence_service_links: [link(x, { customer_site_id: THEIR_SITE })], ...theirs(x, 'trashed') }))],
  ['they were deleted and brought back', world((x) => ({ ...care(x), presence_deleted_customers: [cut(x, { restored_at: iso(T - DAY) })] }))],
  ['they were deleted for good, and are a customer again', world((x) => ({ ...care(x), presence_deleted_customers: [cut(x, { deleted_at: iso(T - 160 * DAY), closed_at: iso(T - 130 * DAY) })] }))],
  ['another studio deleted them', world((x) => ({ ...care(x), presence_deleted_customers: [cut(x, { studio_site_id: OTHER })] }))],
  ['it is on a new deal of theirs, not made into the deleted customer', deleted((x) => ({ ...care(x), presence_deals: [deal(x)] }))],
]) {
  studio(seed, T); await run();
  ok(`B3 ${name}: the bill goes as it should`, it().status === 'active' && mail.length === 1 && rows('presence_invoices').length === 1, [it().status, it().paused_reason, mail.length, bell().map((l) => l.headline)]);
}

// ═══ D: the days before it, and the presses ═══
{
  let x = studio(deleted((q) => ({ presence_recurring_invoices: [plan(q, { next_on: '2026-12-05', anchor_day: 5 })] })), T); await run();
  const said = bell().map((l) => `${l.headline} ${l.body}`)[0] || '';
  ok('D1 the days before, nothing is promised', !/^Goes out/.test(said) && !mail.length, said);
  x = studio(world((q) => ({ presence_recurring_invoices: [plan(q, { next_on: '2026-12-05', anchor_day: 5 })], presence_contacts: [person(q)] })), T); await run();
  const was = bell()[0]?.headline || '';
  rows('presence_service_links')[0].status = 'ended'; rows('presence_deleted_customers').push(cut(x)); at(T + H); await run();
  ok('D1 a line that said when it goes says it won’t, and why', /^Goes out/.test(was) && /^Won’t go out/.test(bell()[0]?.headline) && bell()[0].body.startsWith('You deleted Jordan Ellis, so it will pause instead. If it should go, bring them back and it goes out as planned: '), [was, bell()[0]]);
  x = studio(deleted((q) => ({ presence_recurring_invoices: [plan(q, { status: 'paused', paused_reason: 'deleted' })] })), T);
  let r = await act(x, 'resume');
  ok('D2 Resume while they are deleted: it stays paused, and says how to bring them back', r.status === 422 && it().status === 'paused' && r.body.message === 'You deleted Jordan Ellis, and nothing goes by itself to somebody you deleted. To bill them again, bring them back and then resume it: Recently deleted keeps them until December 31.', r);
  const back = await press(() => handleCustomerRestore(siteOf(x), me(x), THEM, {})); r = await act(x, 'resume');
  ok('D2 …brought back, Resume works', back.status === 200 && r.status === 200 && it().status === 'active', [back, r]);
  x = studio(deleted((q) => ({ presence_recurring_invoices: [] })), T);
  r = await press(() => RI.handleRecurringStart(req({ title: 'Website care', amount_cents: 15000, every: 'month', first_on: '2026-12-10' }), siteOf(x), me(x), x.DEAL, {}));
  ok('D3 a new one on the deleted customer’s deal isn’t started either', r.status === 422 && /^You deleted Jordan Ellis/.test(r.body.message) && !rows('presence_recurring_invoices').length, r);
}

// ═══ C ═══
const ON = (x, more) => ({ presence_settings: [settings(x, { invoice_reminders: true, late_fee_mode: 'off', ...more })] });
{
  const owed = (x) => ({ ...ON(x), presence_invoices: [invoice(x, { ...sentOn(iso(T - 20 * DAY)), due_date: '2026-11-30' })] });
  const remind = () => quiet(() => L.runInvoiceReminders());
  let x = studio(world((q) => ({ ...owed(q), presence_contacts: [person(q)] })), T); await remind();
  ok('C1 a customer who is one still: the reminder goes', mail.length === 1, mail.map((m) => m.subject));
  x = studio(deleted(owed), T); await remind(); at(T + DAY); await remind();
  ok('C1 deleted, and their person is on the contact list: none goes, and the studio is told once', !mail.length && bell().length === 1 && bell()[0].headline === 'Reminders to Jordan Ellis have stopped'
    && bell()[0].body === 'You deleted them as a customer, so our reminders about New website have stopped. What they owe is still owed. Send it yourself from the deal, or bring them back and the reminders go on: Recently deleted keeps them until December 31.', bell());
  const inv = rows('presence_invoices')[0], held = (await heldReminders(x.SITE, [inv]))[inv.id], inTrash = await dealInTrash(rows('presence_deals')[0], x.SITE);
  ok('C1 the deal says it too', held === 'removed' && inTrash === 'deleted' && remindWords(true, inTrash, held) === 'You deleted this customer, so nothing goes to them unless you press Remind now.', [held, inTrash]);
  const e = await everyWay({ seed: () => studio(deleted(owed)), steps: [[T, remind], [T + H, remind], [T + DAY, remind]], check: () => (mail.length ? 'a reminder went' : bell().length !== 1 ? `${bell().length} lines on the bell` : '') });
  ok(`C1 …whichever of ${e.requests} questions gets no answer`, e.tried > 10 && !e.bad.length, e.bad);
  studio(deleted(owed, { deleted_at: iso(T - 160 * DAY), closed_at: iso(T - 130 * DAY) }), T); await remind();
  ok('C1 deleted last summer: no way back is promised', !mail.length && bell()[0]?.body.endsWith('What they owe is still owed. Send it yourself from the deal.'), bell()[0]);
}
{
  const part = (x) => ({ presence_invoices: [invoice(x, { send_on_due: true, due_date: '2026-12-04' })] }), parts = () => quiet(() => L.runPlanPartsByThemselves());
  studio(world((q) => ({ ...part(q), presence_contacts: [person(q)] })), T); await parts();
  ok('C2 a plan part of a customer who is one still goes', mail.length === 1, mail.length);
  studio(deleted(part), T); await parts(); at(T + H); await parts();
  ok('C2 deleted: it waits for the studio, told once', !mail.length && !rows('presence_invoices')[0].stripe_url && bell().length === 1 && bell()[0].body === 'It was set to go a few days before its date, but you deleted Jordan Ellis as a customer. Press Send on it on the deal, or bring them back and it goes by itself: Recently deleted keeps them until December 31.', bell());
}
{
  // a late fee: nobody would tell them that they owe more, so it stays off and the studio reads it
  const FEES = { invoice_reminders: false, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 3 };
  const late = (x) => ({ ...ON(x, FEES), presence_invoices: [invoice(x, { ...sentOn(iso(T - 20 * DAY)), due_date: '2026-11-28' })] }), bill = () => rows('presence_invoices')[0], round = () => quiet(() => L.runInvoiceReminders());
  studio(world((q) => ({ ...late(q), presence_contacts: [person(q)] })), T); await round();
  ok('C4 a customer who is one still: the late fee goes on and they are told, as before', bill().late_fee_cents === 2500 && mail.length === 1, [bill(), mail.length]);
  studio(deleted(late), T); await round(); at(T + H); await round(); at(T + 3 * DAY); await round();
  const off = !bill().late_fee_cents && bill().amount_cents === 330000 && bill().stripe_url === 'https://pay.example/five' && !mail.length;
  ok('C4 deleted: none goes on, their link stays as it is, nobody is emailed, and the studio reads it once', off && bell().length === 1 && bell()[0].headline === 'Late fee left out: Second payment'
    && bell()[0].body === 'A late fee of $25.00 was due, as your settings say, but you deleted Jordan Ellis as a customer, so it wasn’t added and nobody was emailed. It won’t be added by itself later. To ask for it, change the invoice and add a line for it.', [bill(), mail.length, bell()]);
  rows('presence_deleted_customers')[0].restored_at = iso(T + 3 * DAY); at(T + 4 * DAY); await round();
  ok('C4 …brought back: it doesn’t come after all, beside one the studio may have added', !bill().late_fee_cents && !mail.length, bill());
  const e = await everyWay({ seed: () => studio(deleted(late)), steps: [[T, round], [T + H, round], [T + DAY, round]], check: () => (bill().late_fee_cents || bill().amount_cents !== 330000 ? 'a fee went on' : mail.length ? 'an email went' : bell().length !== 1 ? `${bell().length} lines on the bell` : '') });
  ok(`C4 …whichever of ${e.requests} questions gets no answer`, e.tried > 10 && !e.bad.length, e.bad);
  const back = () => { const x = studio(deleted(late), T); return x; };
  back(); await round(); rows('presence_deleted_customers')[0].restored_at = iso(T); at(T + H); fault({ has: 'latefee%3Aoff', times: 9 }); await round(); calm();
  ok('C4 …and when nobody can say whether it was left out, none goes on', !bill().late_fee_cents && !mail.length, bill());
}
done();
