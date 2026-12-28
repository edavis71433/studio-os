// ── A reminder is never lost, and never goes twice, because one answer got lost (sales items 478, 457, 472, 479, 458) ──
// Each job that writes to a customer runs with one question or save after another going wrong: refused, never there, done and
// not heard, done and answered too late. The next runs have nothing wrong. The customer has the email once, whatever went
// wrong, and what the studio reads about it is so.
// Run: deno run --allow-read --allow-env --allow-net tests/presence/reminders_kept_478_test.mjs
import { db, studio, at, clock, iso, mail, links, mailAnswers, fault, cutOff, everyWay, quiet, rows, inv, lines, events, settings, person, deal, invoice, sentOn, tally } from './lost_answers_world.mjs';
const L = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const NOTICE = await import('../../supabase/functions/presence/lib/notice.ts');
const { runClientReminders } = await import('../../supabase/functions/presence/lib/client_reminders.ts');
const { loadEmailBrand } = await import('../../supabase/functions/presence/lib/email_brand.ts');
const { runEmailOutbox } = await import('../../supabase/functions/presence/lib/email_outbox.ts');
const { idFrom } = await import('../../supabase/functions/presence/lib/one_time_id.ts');
const { ok, done } = tally();
const T = Date.UTC(2026, 11, 3, 18), HOUR = 3_600_000, DAY = 24 * HOUR;   // 10 AM on December 3 in Burbank
const HIM = 'jordan@client.example';
const toHim = () => mail.filter((m) => m.to === HIM);
const list = (r) => r.bad.join('\n        ');
const show = (r) => (r.bad.length ? `${r.bad.length} of ${r.tried} ways (${r.requests} requests)\n        ${list(r)}` : '');

// ── 1. The line itself (478) ──
const note = (x, over = {}) => ({ siteId: x.SITE, clientId: x.CLIENT, kind: 'deal_followup', period: 'invremind:x:due', headline: 'Reminder sent', body: 'It went.', status: 'dismissed', ...over });
const it = { method: 'POST', has: 'presence_plan_notices' };
for (const how of ['refused', 'never', 'lost', 'late']) {
  const x = studio(undefined, T); fault({ ...it, how });
  const first = await quiet(() => NOTICE.raiseNoticeDetailed(note(x))), again = await NOTICE.raiseNoticeDetailed(note(x));
  ok(`1a a line whose save is ${how} is ours, and there once`, first === 'created' && again === 'exists' && rows('presence_plan_notices').length === 1, [first, again]);
}
{ const x = studio(undefined, T); await NOTICE.raiseNoticeDetailed(note(x)); fault({ ...it, how: 'lost' });
  ok('1b somebody else’s line under the same key is never taken for ours', await quiet(() => NOTICE.raiseNoticeDetailed(note(x))) === 'exists'); }
{ const x = studio(undefined, T); fault({ ...it, how: 'lost', times: 9 }); fault({ has: 'presence_plan_notices', times: 9 });
  ok('1c a database that doesn’t answer at all is a failure, not a yes', await quiet(() => NOTICE.raiseNoticeDetailed(note(x))) === 'failed'); }
{ const x = studio(undefined, T), said = await Promise.all([1, 2, 3].map(() => NOTICE.raiseNoticeDetailed(note(x))));
  ok('1d three at once: one of them made it', said.filter((s) => s === 'created').length === 1 && rows('presence_plan_notices').length === 1, said); }
{ const x = studio(undefined, T); await NOTICE.raiseNoticeDetailed(note(x)); fault({ method: 'PATCH', has: 'presence_plan_notices', how: 'lost' });
  ok('1e news told again on the same line is told, though the answer got lost', await quiet(() => NOTICE.raiseNoticeAgain(note(x, { status: 'active', body: 'Again.' }))) === true && rows('presence_plan_notices')[0].body === 'Again.'); }
{ const x = studio(undefined, T); await NOTICE.raiseNoticeDetailed(note(x)); fault({ method: 'DELETE', has: 'presence_plan_notices', how: 'refused' });
  ok('1f a mark is taken off at the second try', await quiet(() => NOTICE.unclaim(x.CLIENT, 'deal_followup', 'invremind:x:due')) === true && !rows('presence_plan_notices').length);
  ok('1g one name for one thing, always the same', await idFrom('a') === await idFrom('a') && await idFrom('a') !== await idFrom('b') && /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/.test(await idFrom('a'))); }

// ── 2. Every job that writes to a customer ──
// each job at 10 in the studio's morning, then an hour later, and the next two days
const again = (job, hours = [0, 1, 25, 49]) => hours.map((h) => [T + h * HOUR, job]);
// when the service gave no answer, some of these are left alone on purpose: they may have gone, and their line says so
const maybe = () => toHim().length === 0 && rows('presence_plan_notices').some((n) => /may have gone/.test(n.headline));
const once = (what, more = () => '') => (x, went) => (toHim().length !== 1 && !(went && maybe()) ? `${toHim().length} emails, not one (${what})` : more(x, went) || '');
const invoices = () => L.runInvoiceReminders(20, clock());
const late = (over = {}) => (x) => ({ presence_settings: [settings(x, { invoice_reminders: true, ...over })], presence_invoices: [invoice(x, { due_date: '2026-12-01', ...sentOn(iso(clock() - 20 * DAY)) })] });
{
  // the overdue reminder: due December 1, two days after
  const r = await everyWay({ seed: () => studio(late()), steps: again(invoices), check: once('the overdue reminder', (x) => {
    const l = lines(`invremind:${x.INV}:after`)[0]; return l && l.status === 'active' ? '' : 'the studio has no line about it'; }) });
  ok('2a an invoice’s overdue reminder reaches the customer once, whatever got lost', !r.bad.length, show(r));
}
{
  const doc = (x) => ({ presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Our agreement', body: 'Words.', status: 'sent', sent_at: iso(T - 4 * DAY), created_at: iso(T - 5 * DAY), updated_at: iso(T - 4 * DAY), terms_snapshot: null, signature: null, countersignature: null, page: null, content_hash: '', signed_at: null, approved_at: null, deleted_at: null, proposal_id: null, remind_count: 0, reminded_at: null }], presence_deals: [deal(x, { stage: 'contract' })] });
  const r = await everyWay({ seed: () => studio(doc), steps: again(() => L.runSalesDocReminders()), check: once('the agreement’s reminder') });
  ok('2b an agreement’s one reminder reaches the customer once, whatever got lost', !r.bad.length, show(r));
}
{
  const offer = (x) => ({ presence_settings: [settings(x, { quote_expiry_reminders: true })], presence_deals: [deal(x, { stage: 'proposal' })], presence_proposals: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'A new website', body: '', status: 'sent', sent_at: iso(T - DAY), expires_at: iso(T + 6 * DAY), created_at: iso(T - 2 * DAY), updated_at: iso(T - DAY), line_items: [], page: null, deleted_at: null, amount_cents: 300000, decided_at: null, remind_count: 0, reminded_at: null }] });
  const r = await everyWay({ seed: () => studio(offer), steps: again(() => L.runQuoteExpiryReminders(), [0, 0.25, 24]), check: once('the note a week before an offer ends') });
  ok('2c the note a week before an offer ends reaches the customer once', !r.bad.length, show(r));
}
{
  const ask = (x) => ({ presence_settings: [settings(x, { enquiry_followups: true, enquiry_followup_1_days: 3, enquiry_followup_2_days: 20 })], presence_contacts: [], presence_deals: [],
    presence_form_submissions: [{ id: x.DOC, site_id: x.SITE, form_kind: 'contact', name: 'Jordan Ellis', email: HIM, phone: '', message: 'Do you build websites?', status: 'new', spam: false, created_at: iso(T - 4 * DAY), updated_at: iso(T - 4 * DAY), fields: {}, deleted_at: null }] });
  const r = await everyWay({ seed: () => studio(ask), steps: again(() => L.runEnquiryFollowups()), check: once('the first follow-up') });
  ok('2d a follow-up to somebody who asked goes once', !r.bad.length, show(r));
}
{
  const card = (x) => ({ presence_deals: [deal(x, { retainer: { status: 'active', interval: 'year', amount_cents: 240000, current_period_end: iso(T + 6 * DAY) } })] });
  const names = (x) => (toHim()[0].html.includes('Pine Studio') && toHim()[0].html.includes('$2,400.00') ? '' : 'it doesn’t say who charges what');
  // it is a once-a-day job, and one that failed is tried again in 15 minutes
  const r = await everyWay({ seed: () => studio(card), steps: again(async () => { await L.runRetainerRenewalNotes(20, clock()); await runEmailOutbox(); }, [0, 0.5, 24, 48]), check: once('the note before a yearly charge', names) });
  ok('2e nobody is charged for a year without the note a week before', !r.bad.length, show(r));
  const x = studio(card, T); mailAnswers({ status: 422, message: 'Invalid `to` field.' });
  for (const h of [0, 24]) { at(T + h * HOUR); await quiet(() => L.runRetainerRenewalNotes(20, clock())); }
  const say = lines(`retainer:${x.DEAL}:renewfail:2026-12-09`)[0];
  ok('2f0 …and when their address takes no email, the studio is told once to write to them', !mail.length && say?.status === 'active' && /\$2,400\.00 is charged to their card on December 9, 2026/.test(say.body), say);
  studio(card, T); fault({ has: 'presence_locations' });
  const went = await quiet(() => L.runRetainerRenewalNotes(20, clock()));
  ok('2f …and a time zone that can’t be read spends nothing, and says so', went.failures === 1 && !mail.length && !rows('presence_plan_notices').length, [went, rows('presence_plan_notices')]);
}
{
  const slot = iso(T + 20 * HOUR), book = (x) => ({ presence_appointments: [{ id: x.DOC, site_id: x.SITE, type_name: 'First talk', slot_start: slot, slot_end: iso(T + 21 * HOUR), slot_start_local: '2026-12-04T06:00', duration_min: 60, status: 'confirmed', price_cents: null, customer_name: 'Jordan Ellis', customer_email: HIM, customer_phone: '', created_at: iso(T - DAY), updated_at: iso(T - DAY), deleted_at: null }] });
  const r = await everyWay({ seed: () => studio(book), steps: again(() => L.runBookingReminders(), [0, 0.25, 0.5, 1]), check: once('the reminder of a booking') });
  ok('2g the reminder of a booking goes once', !r.bad.length, show(r));
  // the reminder went, and they moved it to later that day (what routes/booking.ts does then: the new time, and the old reminders forgotten)
  studio(book, T); await quiet(() => L.runBookingReminders());
  const a = rows('presence_appointments')[0], n = rows('presence_plan_notices');
  Object.assign(a, { slot_start: iso(T + 23 * HOUR), slot_end: iso(T + 24 * HOUR), slot_start_local: '2026-12-04T09:00' });
  n.splice(0, n.length, ...n.filter((l) => !String(l.period).startsWith(`remind:${a.id}:`)));
  at(T + HOUR); await quiet(() => L.runBookingReminders()); at(T + 2 * HOUR); await quiet(() => L.runBookingReminders());
  ok('2g …and one that moved is reminded about its new time, once', toHim().length === 2 && /9:00/.test(toHim()[1].subject), toHim().map((m) => [iso(m.at), m.subject]));
}

// ── 3. No clear answer from the email service (472) ──
for (const [what, seed, job] of [
  ['an overdue reminder', late(), invoices],
  ['the note before a yearly charge', (x) => ({ presence_deals: [deal(x, { retainer: { status: 'active', interval: 'year', amount_cents: 240000, current_period_end: iso(T + 6 * DAY) } })] }), () => L.runRetainerRenewalNotes(20, clock())],
]) {
  studio(seed, T); fault({ method: 'POST', has: 'resend.test', how: 'lost' });
  for (const h of [0, 1, 24, 48, 72]) { at(T + h * HOUR); await quiet(job); }
  ok(`3 ${what} the service took, and whose answer got lost, isn’t sent again the next day`, toHim().length === 1, toHim().map((m) => [iso(m.at), m.subject]));
}

// ── 4. A late fee (479 (1), 458 (2)) ──
const FEE = { late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 1 };
const live = () => [...links.values()].filter((l) => l.on);
const feeSeed = () => studio((x) => { links.set('five', { id: 'plink_five', url: 'https://pay.example/five', cents: 330000, on: true }); return late({ invoice_reminders: false, ...FEE })(x); });
const feeRight = (x) => {
  const v = inv(x), l = lines(`invremind:${x.INV}:latefee`), fees = (v.lines || []).filter((y) => /^Late fee/.test(y.label));
  if (v.amount_cents !== 332500 || fees.length !== 1) return `the invoice is ${v.amount_cents} with ${fees.length} fees`;
  if (toHim().length !== 1 || !toHim()[0].html.includes(v.stripe_url)) return `${toHim().length} emails, or one with a link that is off`;
  if (live().length !== 1 || live()[0].url !== v.stripe_url || live()[0].cents !== 332500) return `links that work: ${JSON.stringify(live())}`;
  if (l.length !== 1 || !/was emailed the new amount/.test(l[0].body)) return `the studio reads: ${l[0]?.body}`;
  return events('invoice_changed').length === 1 ? '' : `${events('invoice_changed').length} lines in the deal’s history`;
};
{
  const r = await everyWay({ seed: feeSeed, steps: again(invoices), check: feeRight, only: /^(?!.*resend\.test)(?!.*payment_links|.*prices|.*email_outbox)/ });
  ok('4a a late fee goes on once, the old link goes off, and both are told, whatever got lost', !r.bad.length, show(r));
  for (const where of [{ method: 'PATCH', has: 'presence_invoices', body: 'late_fee_cents', after: true }, { method: 'POST', has: 'presence_deal_events' }, { method: 'POST', has: 'resend.test', after: true }, { method: 'POST', has: 'presence_plan_notices', body: ':latefee"' }]) {
    const x = (at(T), feeSeed()); const cut = await cutOff(where, invoices);
    for (const h of [1, 25, 49]) { at(T + h * HOUR); await quiet(invoices); }
    ok(`4b …and when the server stops at ${where.has}`, cut && !feeRight(x), feeRight(x) || 'it never got there');
  }
  at(T); const x = feeSeed(); await Promise.all([quiet(invoices), quiet(invoices)]); at(T + HOUR); await quiet(invoices);
  ok('4c …and when two runs meet', !feeRight(x), feeRight(x));
}

// ── 5. Never in the name of Studio OS (479 (5)) ──
{
  const x = studio(undefined, T); fault({ has: 'presence_identity' });
  const b = await loadEmailBrand(x.SITE); ok('5a a name that can’t be read is asked for again', b.name === 'Pine Studio' && !b.unread, b);
  fault({ has: 'presence_identity', times: 2 }); fault({ has: '/v1/clients?', times: 2 });
  const c = await quiet(() => loadEmailBrand(x.SITE)); ok('5b …and says so when nobody can say it', c.unread === true, c);
  studio((y) => ({ presence_identity: [{ site_id: y.SITE, business_name: '', email: '' }], clients: [{ id: y.CLIENT, name: '', email: 'owner@studio.example' }] }), T);
  const d = await loadEmailBrand(rows('presence_sites')[0].id); ok('5c a studio with no name on file isn’t one that couldn’t be read', d.name === 'Studio OS' && !d.unread, d);
  studio(late(), T); fault({ has: 'presence_identity', times: 2 }); fault({ has: '/v1/clients?', times: 2 });
  await quiet(invoices); const first = toHim().length; at(T + HOUR); await quiet(invoices);
  ok('5d a reminder waits an hour rather than go in our name', first === 0 && toHim().length === 1 && /Pine Studio/.test(toHim()[0].html) && !lines(/:failed$/).length, [first, toHim().map((m) => m.subject)]);
}

// ── 6. A list that can't be read is a failure, one that isn't there yet is not (457 (3)) ──
for (const [what, table, job] of [
  ['yearly notes', 'presence_deals', () => L.runRetainerRenewalNotes(20, clock())], ['support requests gone quiet', 'presence_support_requests', () => L.runSupportAging()],
  ['plan renewals', 'presence_entitlements', () => L.runRenewalReminders()], ['agreements about to end', 'presence_contracts', () => L.runAgreementRenewalReminders()],
  ['approvals', 'presence_approvals', () => L.runApprovalReminders()], ['unsigned agreements', 'presence_contracts', () => L.runSalesDocReminders()],
  ['offers about to end', 'presence_proposals', () => L.runQuoteExpiryReminders()], ['email set-up tips', 'presence_evidence', () => L.runEmailAuthNudges()],
  ['follow-ups', 'presence_settings', () => L.runEnquiryFollowups()], ['a customer’s to-dos', 'presence_tasks', () => runClientReminders(50, iso(clock()))],
]) {
  const seed = () => { studio(undefined, T); for (const t of ['presence_entitlements', 'presence_evidence', 'presence_infra_plans', 'presence_surveys', 'presence_estimates']) db.tables[t] ||= []; };
  seed(); const fine = await quiet(job); seed(); fault({ has: table }); const said = await quiet(job);
  ok(`6 ${what}: a list that can’t be read is said, so it is tried again in 15 minutes`, !(fine.failures > 0) && said.failures > 0, [fine, said]);
}
mailAnswers(null);
done();
