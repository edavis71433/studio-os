// ── Nothing scheduled is emailed to a client in the Trash (builder item 750) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/trash_quiet_750_test.mjs
//
// The decision (lib/site_trash.ts, Dec 13): a workspace in the Trash has no watching, no sign-in and no email to
// anyone. The uptime rounds kept to it; the daily domain round, the monthly report and the reminders didn't. Each
// scheduled job here has two clients alike in everything but the Trash. The one in use is written to. The one in
// the Trash isn't, and nothing of theirs is marked as sent, so once they're restored they get it. When the Trash
// can't be read, nobody is written to and nothing is marked, and the next round does the work.
// One is different on purpose: the note before a yearly retainer. Its card is charged in the Trash too, and nobody
// is charged without a word before it.
// The database, the email service, Stripe, the registry and DNS are stand-ins. Every name is made up.
for (const [k, v] of Object.entries({ APPROVAL_SECRET: 'approval-secret-750', STRIPE_SECRET: 'sk_test_fake_750', FEED_TOKEN_SECRET: 'feed-secret-750' })) Deno.env.set(k, v);
import { client, db, monthOf, out, quiet, settled, stored, STUDIO, STUDIO_CLIENT, tally, world } from './elsewhere_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const L = await import(`${P}/commerce/lifecycle.ts`);
const A = await import(`${P}/lib/owner_alerts.ts`);
const R = await import(`${P}/lib/client_reminders.ts`);
const B = await import(`${P}/lib/booking_review_asks.ts`);
const M = await import(`${P}/ops/monthly_report.ts`);
// how the 15-minute job judges a chore: one that says nothing went wrong is done for its hour or its day
const { sweepIssues } = await import(`${P}/routes/system.ts`);

// 10 in the morning in Burbank on Saturday Dec 5: a send day for the monthly report too
const NOW = '2026-12-05T18:00:00Z', at = Date.parse(NOW);
const ago = (d) => new Date(at - d * 86_400_000).toISOString(), ahead = (d) => ago(-d), day = (d) => ago(-d).slice(0, 10);
const T = () => db.tables, uid = () => crypto.randomUUID();
const add = (table, row) => { (T()[table] ||= []).push(row); return row; };
const settings = (site_id, row) => { const have = (T().presence_settings ||= []).find((s) => s.site_id === site_id); if (have) Object.assign(have, row); else add('presence_settings', { site_id, ...row }); };
const plan = (c, row) => Object.assign(T().presence_entitlements.find((e) => e.client_id === c.cid), row);
const project = (c) => T().presence_projects.find((p) => p.title.startsWith(c.name));
const asker = (c) => `asker-of-${c.cid.slice(0, 8)}@people.example`;
/** The studio's own deal for this client: won, with the client's address on its person. */
const deal = (c, row = {}) => {
  const contact = add('presence_contacts', { id: uid(), site_id: STUDIO, name: c.name, email: c.email, phone: '', deleted_at: null });
  return add('presence_deals', { id: uid(), site_id: STUDIO, title: `Work for ${c.name}`, stage: 'won', contact_id: contact.id, converted_client_id: c.cid, deleted_at: null, created_at: ago(90), updated_at: ago(60), ...row });
};
const enquiry = (c, days) => add('presence_form_submissions', { id: uid(), site_id: c.ws, form_kind: 'contact', name: 'Pat Asker', email: asker(c), phone: '', message: 'Hello', status: 'new', spam: false, fields: {}, created_at: ago(days) });
const booking = (c, row) => add('presence_appointments', { id: uid(), site_id: c.ws, type_name: 'Haircut', status: 'confirmed', slot_start_local: '2026-12-06T10:00', timezone: 'America/Los_Angeles', duration_min: 60, price_cents: null, customer_name: 'Pat Asker', customer_email: asker(c), created_at: ago(3), updated_at: ago(3), canceled_at: null, ...row });
const invoice = (c, d, row) => add('presence_invoices', { id: uid(), site_id: STUDIO, deal_id: d.id, number: 7, title: 'Website work', description: 'Website work', amount_cents: 50000, currency: 'usd', purpose: 'service', status: 'open', due_date: day(0), stripe_url: 'https://pay.test/old', stripe_payment_link_id: 'plink_old', first_sent_at: ago(20), link_gen: 0, late_fee_cents: 0, late_fee_waived_at: null, lines: null, client_says_paid: null, payment_for: null, processing_since: null, send_on_due: false, deleted_at: null, created_at: ago(20), updated_at: ago(20), ...row });

/** Each scheduled job: what is due for a client, the run, who should hear, and whether anything of theirs was marked. */
const JOBS = [
  { name: 'the plan’s own notes', due: (c) => plan(c, { status: 'paused', note: null, trial_ends_at: null, stripe_subscription_id: 'sub_x', updated_at: ago(1), grace_until: null, lapsed_at: null, last_swept_at: null }), run: () => L.runLifecycleSweep() },
  { name: 'the daily domain round', client: (n) => ({ domain: `${n}.example` }), due: (c) => out.registry.set(c.site().custom_domain, { ends: ahead(6.5), registrar: 'Old Names Inc' }), run: () => L.runDomainWatch(), marked: (c) => !!c.site().domain_checked_at },
  { name: 'an enquiry waiting a day', due: (c) => enquiry(c, 2), run: () => L.runLeadFollowups() },
  { name: 'follow-ups to the client’s own enquiries', due: (c) => { settings(c.ws, { enquiry_followups: true }); enquiry(c, 4); }, run: () => L.runEnquiryFollowups(), to: asker },
  { name: 'nudges about the client’s own deals', due: (c) => { settings(c.ws, { deal_nudges: true, deal_nudge_days: 3 }); add('presence_deals', { id: uid(), site_id: c.ws, title: 'Quiet deal', stage: 'proposal', contact_id: null, converted_client_id: null, deleted_at: null, created_at: ago(20), updated_at: ago(6), last_contacted_at: null, next_step_at: null, assigned_to: null }); }, run: () => L.runDealFollowups() },
  { name: 'the client’s own to-dos due', due: (c) => add('presence_deal_tasks', { id: uid(), site_id: c.ws, deal_id: null, contact_id: null, client_id: null, title: 'Order cups', due_date: day(0), status: 'open', assigned_to: null, deleted_at: null, created_at: ago(3) }), run: () => L.runDealTaskReminders() },
  { name: 'a support request waiting', daily: true, due: (c) => add('presence_support_requests', { id: uid(), site_id: c.ws, subject: 'A question', status: 'open', priority: 'normal', updated_at: ago(5), created_at: ago(6), assigned_to: null, deleted_at: null }), run: () => L.runSupportAging() },
  { name: 'invoice reminders', due: (c) => { settings(STUDIO, { invoice_reminders: true, invoice_remind_after_days: 2 }); invoice(c, deal(c)); }, run: () => L.runInvoiceReminders(), studio: true },
  { name: 'a late fee and its email', due: (c) => { settings(STUDIO, { late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 3 }); c.inv = invoice(c, deal(c), { due_date: day(-10) }); }, run: () => L.runInvoiceReminders(), studio: true, marked: (c) => c.inv.late_fee_cents > 0 || c.inv.amount_cents !== 50000 },
  { name: 'a payment plan’s next part', due: (c) => { c.inv = invoice(c, deal(c), { stripe_url: null, stripe_payment_link_id: null, first_sent_at: null, send_on_due: true, due_date: day(1) }); }, run: () => L.runPlanPartsByThemselves(), studio: true, marked: (c) => !!(c.inv.stripe_url || c.inv.first_sent_at) },
  { name: 'the client’s yearly plan renews', daily: true, due: (c) => plan(c, { term: 'annual', cancel_at_period_end: false, current_period_end: ahead(29.5) }), run: () => L.runRenewalReminders() },
  { name: 'the client’s own agreements end', daily: true, due: (c) => add('presence_contracts', { id: uid(), site_id: c.ws, deal_id: null, title: 'Care agreement', status: 'signed', terms_snapshot: { term_end: day(29) }, deleted_at: null, created_at: ago(300) }), run: () => L.runAgreementRenewalReminders() },
  { name: 'an approval due tomorrow', due: (c) => { Object.assign(project(c), { client_visible: true, deleted_at: null }); c.ap = add('presence_approvals', { id: uid(), site_id: STUDIO, project_id: project(c).id, title: 'The new menu', due_date: day(1), last_reminded_at: null, status: 'pending', client_visible: true, deleted_at: null, created_at: ago(4) }); }, run: () => L.runApprovalReminders(), studio: true, marked: (c) => !!c.ap.last_reminded_at },
  { name: 'an agreement not signed yet', daily: true, due: (c) => add('presence_contracts', { id: uid(), site_id: STUDIO, deal_id: deal(c).id, title: 'Website agreement', status: 'sent', sent_at: ago(5), terms_snapshot: {}, deleted_at: null, created_at: ago(5), updated_at: ago(5) }), run: () => L.runSalesDocReminders(), studio: true },
  { name: 'an estimate about to run out', due: (c) => { settings(STUDIO, { quote_expiry_reminders: true }); add('presence_estimates', { id: uid(), site_id: STUDIO, deal_id: deal(c).id, title: 'Spring photos', status: 'sent', sent_at: ago(1), expires_at: ahead(5), line_items: [], deleted_at: null, created_at: ago(1), updated_at: ago(1) }); }, run: () => L.runQuoteExpiryReminders(), studio: true },
  { name: 'reminders of the client’s own bookings', due: (c) => booking(c, { slot_start: ahead(0.8), slot_end: ahead(0.85) }), run: () => L.runBookingReminders(), to: asker },
  { name: '“Did the appointment happen?” (the bell only)', due: (c) => booking(c, { slot_start: ago(1.1), slot_end: ago(1) }), run: () => L.runBookingFollowups(), bell: 'booking_followup' },
  { name: 'a booking waiting for a yes', due: (c) => booking(c, { status: 'pending', slot_start: ahead(4), slot_end: ahead(4.05) }), run: () => A.runBookingWaitingNudges() },
  { name: 'a busy hour’s one summary', due: (c) => add('presence_plan_notices', { id: uid(), site_id: c.ws, client_id: c.cid, kind: 'website_enquiry', period: `flood:${c.ws}:2026-12-05T15:00:00.000Z`, status: 'dismissed', headline: 'A busy hour', body: '', created_at: ago(0.1) }), run: () => A.runOwnerAlertSummaries(), marked: (c) => T().presence_plan_notices.some((n) => n.site_id === c.ws && /:sent$/.test(n.period)) },
  { name: 'records missing on their email', daily: true, due: (c) => { for (const d of [12, 2]) add('presence_evidence', { id: uid(), site_id: c.ws, type: 'infrastructure.spf_missing', observed_at: ago(d), data: {} }); }, run: () => L.runEmailAuthNudges() },
  { name: 'a domain that points elsewhere', client: (n) => ({ hosted: true, domain: `${n}.example` }), due: () => {}, run: () => L.runApexDriftWatch() },
  { name: 'a review after the project', due: (c) => { settings(STUDIO, { review_requests: true, review_request_after_days: 3 }); const p = Object.assign(project(c), { status: 'complete', client_visible: true, client_id: c.cid, name: c.name, deleted_at: null }); add('presence_project_events', { id: uid(), project_id: p.id, site_id: STUDIO, kind: 'status_change', detail: { to: 'complete' }, created_at: ago(4) }); }, run: () => L.runReviewRequests(), studio: true },
  { name: 'to-dos the client owes the studio', daily: true, due: (c) => { Object.assign(project(c), { client_visible: true, deleted_at: null }); c.todo = add('presence_tasks', { id: uid(), site_id: STUDIO, project_id: project(c).id, title: 'Send your logo', status: 'todo', client_visible: true, client_action_required: true, asked_at: ago(4), last_reminded_at: null, deleted_at: null, created_at: ago(4) }); }, run: () => R.runClientReminders(), studio: true, marked: (c) => !!c.todo.last_reminded_at },
  { name: 'a review after a booking of theirs', due: (c) => { add('presence_sales_templates', { id: uid(), site_id: c.ws, kind: 'proposal', name: '__booking_options__', title: '', body: JSON.stringify({ review_asks: true }), deleted_at: null, updated_at: ago(9) }); booking(c, { status: 'completed', slot_start: ago(1.1), slot_end: ago(1.05) }); }, run: () => B.runBookingReviewAsks(), to: asker },
  { name: 'the monthly report', client: (n) => ({ domain: `${n}.example`, days: monthOf('2026-11'), report: { enabled: true, last_month: '2026-10' } }), due: () => {}, run: () => M.runMonthlyReports(), marked: (c) => stored(c.ws).last_month === '2026-11' },
];

const inTrash = (c, yes) => Object.assign(T().presence_agency_clients.find((x) => x.site_id === c.ws), yes ? { status: 'trashed', trashed_at: ago(4) } : { status: 'active', trashed_at: null });
for (const job of JOBS) {
  const to = job.to || ((c) => c.email);
  const start = () => {
    world(NOW);
    T().presence_locations[0].created_at = '2026-01-01T00:00:00+00:00';
    const two = ['in-use', 'in-the-trash'].map((n) => client({ name: n === 'in-use' ? 'In Use Bakery' : 'Trashed Bakery', trashed: n !== 'in-use', ...(job.client ? job.client(n) : {}) }));
    for (const c of two) job.due(c);
    return two;
  };
  const mailsTo = (c) => out.mails.filter((m) => m.to.includes(to(c))).length;
  // what the studio's own record says of this client: their reminder's line, by the client's own or by their documents
  const theirs = (c) => T().presence_plan_notices.filter((n) => (n.client_id === c.cid || n.site_id === c.ws) && !/^flood:.*000Z$/.test(n.period)).length;
  const heard = (c) => (job.bell ? T().presence_plan_notices.some((n) => n.client_id === c.cid && n.kind === job.bell) : mailsTo(c) > 0);
  const marked = (c) => (job.marked ? job.marked(c) : false) || (!job.studio && theirs(c) > 0);
  let said = null;
  const run = async (seen) => { said = await quiet(job.run); await settled(seen); };

  const [used, gone] = start();
  const studioLines = () => T().presence_plan_notices.filter((n) => n.client_id === STUDIO_CLIENT).length;
  await run(() => heard(used));
  ok(`${job.name}: a client in use is written to`, heard(used), JSON.stringify({ mails: out.mails.map((m) => [m.to, m.subject]), notices: T().presence_plan_notices.map((n) => [n.kind, n.period]) }));
  ok(`${job.name}: a client in the Trash isn’t, and nothing of theirs is marked as sent`, !heard(gone) && !marked(gone) && !out.mails.some((m) => m.html.includes('Trashed Bakery') && !m.to.includes('studio.test')), JSON.stringify({ mails: out.mails.map((m) => [m.to, m.subject]), theirs: T().presence_plan_notices.filter((n) => n.client_id === gone.cid) }));
  const before = mailsTo(used);
  inTrash(gone, false);
  await run(() => heard(gone));
  ok(`${job.name}: restored, they get it, and nobody gets two`, heard(gone) && mailsTo(gone) <= 1 && mailsTo(used) === before, JSON.stringify({ mails: out.mails.map((m) => [m.to, m.subject]) }));

  const both = start();
  out.refuse.push({ has: 'presence_agency_clients?status=eq.trashed' });
  const lines = studioLines();
  await run();
  ok(`${job.name}: the Trash can’t be read: nobody is written to and nothing is marked`, !out.mails.length && !both.some((c) => heard(c) || marked(c)) && studioLines() === lines, JSON.stringify({ mails: out.mails.map((m) => [m.to, m.subject]), notices: T().presence_plan_notices.map((n) => [n.kind, n.period]) }));
  // a job that runs once a day and says all is well has had its day: those who wait on it would wait until tomorrow
  if (job.daily) {
    ok(`${job.name}: …and the job says so, so it is tried again in 15 minutes, not tomorrow`, sweepIssues({ job: said }).length > 0, JSON.stringify(said));
    out.refuse.length = 0;
    await run(() => heard(both[0]));
    ok(`${job.name}: …and that next run writes to them, and says all is well`, heard(both[0]) && !heard(both[1]) && !sweepIssues({ job: said }).length, JSON.stringify({ said, mails: out.mails.map((m) => [m.to, m.subject]) }));
  }
}

// ═══ a yearly retainer: the card is charged in the Trash too, so the word before it goes ═══
{
  world(NOW);
  const two = ['In Use Bakery', 'Trashed Bakery'].map((name) => client({ name, trashed: name === 'Trashed Bakery' }));
  for (const c of two) deal(c, { retainer: { status: 'active', interval: 'year', amount_cents: 120000, current_period_end: ahead(5), stripe_subscription_id: 'sub_y', stripe_customer_id: 'cus_y' } });
  const to = (c) => out.mails.filter((m) => m.to.includes(c.email)), lines = () => T().presence_plan_notices.filter((n) => n.client_id === STUDIO_CLIENT && /^retainer:.*:renew:/.test(n.period));
  for (let i = 0; i < 2; i++) { await quiet(() => L.runRetainerRenewalNotes()); await settled(); }
  for (const c of two) ok(`the note before a yearly retainer: ${c.name} gets it once, with the day and the amount`, to(c).length === 1 && /renews on December 10, 2026/.test(to(c)[0].subject) && /\$1,200\.00/.test(to(c)[0].html), JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
  ok('…and the studio has its line for each of the two', lines().length === 2, JSON.stringify(lines().map((n) => n.headline)));
  // the note goes once, a week before: a day that ends in silence can be the last one before the charge
  world(NOW);
  const c = client({ name: 'In Use Bakery' });
  deal(c, { retainer: { status: 'active', interval: 'year', amount_cents: 120000, current_period_end: ahead(1), stripe_subscription_id: 'sub_y', stripe_customer_id: 'cus_y' } });
  out.refuse.push({ has: 'presence_agency_clients?status=eq.trashed' });
  const unread = await quiet(() => L.runRetainerRenewalNotes()); await settled();
  ok('the note before a yearly retainer: the Trash can’t be read, so none goes, and the job says so', !to(c).length && sweepIssues({ job: unread }).length > 0, JSON.stringify({ unread, mails: out.mails.map((m) => m.subject) }));
  out.refuse.length = 0;
  const next = await quiet(() => L.runRetainerRenewalNotes()); await settled();
  ok('…and the next run, 15 minutes later, sends it', to(c).length === 1 && !sweepIssues({ job: next }).length, JSON.stringify({ next, mails: out.mails.map((m) => m.subject) }));
}

// ═══ a recurring invoice is a bill the studio set up, as a retainer is: it goes on its day in the Trash too, and the box says so ═══
{
  world(NOW);
  const { runRecurringInvoices } = await import(`${P}/routes/recurring_invoices.ts`);
  const two = ['In Use Bakery', 'Trashed Bakery'].map((name) => client({ name, trashed: name === 'Trashed Bakery' }));
  for (const c of two) add('presence_recurring_invoices', { id: uid(), site_id: STUDIO, deal_id: deal(c).id, title: 'Monthly care', amount_cents: 15000, currency: 'usd', every: 'month', day_of_month: 5, next_on: day(0), due_days: 14, status: 'active', taxed: false, deleted_at: null, resumed_at: null, paused_reason: null, created_at: ago(30), updated_at: ago(30) });
  const went = await quiet(() => runRecurringInvoices()); await settled(() => out.mails.length >= 2);
  for (const c of two) ok(`a recurring invoice: ${c.name} gets it on its day`, out.mails.filter((m) => m.to.includes(c.email)).length === 1, JSON.stringify({ went, mails: out.mails.map((m) => [m.to, m.subject]) }));
}

// ═══ their next piece of work, not won yet: the deal isn't tied to the customer, its person is ═══
{
  world(NOW);
  settings(STUDIO, { quote_expiry_reminders: true, invoice_reminders: true, invoice_remind_after_days: 2, deal_nudges: true, deal_nudge_days: 3 });
  const two = ['In Use Bakery', 'Trashed Bakery'].map((name) => client({ name, trashed: name === 'Trashed Bakery' }));
  for (const c of two) {
    const d = deal(c, { stage: 'proposal', converted_client_id: null, updated_at: ago(6), last_contacted_at: null, next_step_at: null, assigned_to: null });
    c.deal = d;
    T().presence_contacts.find((p) => p.id === d.contact_id).client_id = c.cid;
    add('presence_contracts', { id: uid(), site_id: STUDIO, deal_id: d.id, title: 'Photo agreement', status: 'sent', sent_at: ago(5), terms_snapshot: {}, deleted_at: null, created_at: ago(5), updated_at: ago(5) });
    add('presence_estimates', { id: uid(), site_id: STUDIO, deal_id: d.id, title: 'Spring photos', status: 'sent', sent_at: ago(1), expires_at: ahead(5), line_items: [], deleted_at: null, created_at: ago(1), updated_at: ago(1) });
    invoice(c, d);
  }
  const [used, gone] = two, to = (c) => out.mails.filter((m) => m.to.includes(c.email)).length;
  const round = async () => { for (const run of [L.runSalesDocReminders, L.runQuoteExpiryReminders, L.runInvoiceReminders]) await quiet(() => run()); await settled(); };
  await round();
  ok('an open deal: a client in use hears of the agreement, the estimate and the invoice', to(used) === 3, JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
  ok('an open deal: a client in the Trash hears of none of them', to(gone) === 0, JSON.stringify(out.mails.filter((m) => m.to.includes(gone.email)).map((m) => m.subject)));
  await quiet(() => L.runDealFollowups()); await settled();
  const nudged = (c) => T().presence_plan_notices.some((n) => n.client_id === STUDIO_CLIENT && n.period.includes(c.deal.id));
  ok('…and the studio is still reminded of its own open deals, theirs too', nudged(used) && nudged(gone), JSON.stringify(T().presence_plan_notices.filter((n) => n.client_id === STUDIO_CLIENT).map((n) => [n.kind, n.period])));
  inTrash(gone, false);
  await round();
  ok('an open deal: restored, they hear of all three', to(gone) === 3 && to(used) === 3, JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
}

// ═══ the note a week before an estimate runs out goes with the documents' reminders, once a day ═══
{
  world(NOW);
  const c = client({ name: 'In Use Bakery' });
  JOBS.find((j) => j.name === 'an estimate about to run out').due(c);
  out.refuse.push({ has: 'presence_agency_clients?status=eq.trashed', times: 1 });   // its own look at the Trash fails; the one for the reminders, a moment later, doesn't
  const first = await quiet(() => L.runSalesDocReminders()); await settled();
  ok('a week-before note whose look at the Trash failed: none goes, and the whole job says so', !out.mails.length && sweepIssues({ job: first }).length > 0, JSON.stringify({ first, mails: out.mails.map((m) => m.subject) }));
  const second = await quiet(() => L.runSalesDocReminders()); await settled(() => out.mails.length > 0);
  ok('…and the next run sends it', out.mails.length === 1 && !sweepIssues({ job: second }).length, JSON.stringify({ second, mails: out.mails.map((m) => m.subject) }));
}

// ═══ one person, two businesses: one is in the Trash, the other is a customer still ═══
{
  world(NOW);
  settings(STUDIO, { quote_expiry_reminders: true, invoice_reminders: true, invoice_remind_after_days: 2 });
  const gone = client({ name: 'Trashed Bakery', trashed: true }), used = client({ name: 'Second Cafe' });
  // the deal was made into the second business; its person's card still names the first
  const d = deal(used);
  T().presence_contacts.find((p) => p.id === d.contact_id).client_id = gone.cid;
  add('presence_contracts', { id: uid(), site_id: STUDIO, deal_id: d.id, title: 'Photo agreement', status: 'sent', sent_at: ago(5), terms_snapshot: {}, deleted_at: null, created_at: ago(5), updated_at: ago(5) });
  add('presence_estimates', { id: uid(), site_id: STUDIO, deal_id: d.id, title: 'Spring photos', status: 'sent', sent_at: ago(1), expires_at: ahead(5), line_items: [], deleted_at: null, created_at: ago(1), updated_at: ago(1) });
  invoice(used, d);
  const to = (c) => out.mails.filter((m) => m.to.includes(c.email));
  for (const run of [L.runSalesDocReminders, L.runInvoiceReminders]) await quiet(() => run());
  await settled(() => to(used).length >= 3);
  ok('a deal made into a customer still in use is theirs, though its person is with one in the Trash: the agreement, the estimate and the invoice are reminded of', to(used).length === 3, JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
  ok('…and nothing goes to the one in the Trash', !to(gone).length);
  // the other way round: made into the one in the Trash, its person with the one in use
  world(NOW);
  settings(STUDIO, { invoice_reminders: true, invoice_remind_after_days: 2 });
  const g2 = client({ name: 'Trashed Bakery', trashed: true }), u2 = client({ name: 'Second Cafe' }), d2 = deal(g2);
  T().presence_contacts.find((p) => p.id === d2.contact_id).client_id = u2.cid;
  invoice(g2, d2);
  await quiet(() => L.runInvoiceReminders()); await settled();
  ok('…and one made into the customer in the Trash stays quiet, whoever its person is with', !out.mails.length, JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
}

// ═══ the Trash empties itself after 90 days: one the studio deleted stays quiet ═══
// Deleted with their website, a customer got everything that had waited at once on day 91: reminders, late fees and
// bills whose dates had passed, though nobody had asked for any of it. The whole story: the studio's own press on
// Delete, the two rounds that clear up, and then each job of the studio's paperwork and money.
{
  const { clock, front, owner, req, site } = await import('./elsewhere_world.mjs');
  const { handleCustomerDelete, handleCustomerRestore } = await import(`${P}/routes/customers.ts`);
  const { runCustomerTrashSweep } = await import(`${P}/ops/customer_trash.ts`);
  const { runSiteTrashPurge } = await import(`${P}/ops/site_trash.ts`);
  const { runDeletionSweep } = await import(`${P}/commerce/deletion.ts`);
  const WORK = JOBS.filter((j) => ['invoice reminders', 'a late fee and its email', 'a payment plan’s next part', 'an agreement not signed yet', 'an estimate about to run out'].includes(j.name));
  const STORIES = [
    { name: 'deleted with their website' },
    { name: 'deleted with their website, and nobody had ever invited them', bare: true },
    { name: 'deleted when their website was in the Trash already', already: true, site: 'keep' },
    // nobody had invited them, so the account closes 30 days after the Trash emptied, and what Recently deleted knew goes with it
    { name: 'deleted, nobody had ever invited them, and their account has closed', bare: true, closed: true },
    { name: 'deleted, and they closed their own account later', closed: true },
    // their website is on another studio's list, or they are its customer: that says nothing about the one that deleted them
    { name: 'deleted, and a customer of another studio now', other: ['link', 'list'] },
    { name: 'deleted, and their website is on another studio’s Sites', other: ['list'] },
    // the Trash has nothing to say of these. Deleted, they went off the contact list too, so nothing goes to them by itself all
    // the same (sales item 417), and here the studio is told: what they owe is still owed
    { name: 'deleted, their website kept on Sites', site: 'keep', told: true },
    { name: 'deleted, and never had a website here', none: true, told: true },
    { name: 'deleted, and on Customers again after the Trash was emptied, nobody on their page yet', again: true, told: true },
    // back on the list, whole or as somebody new with the same address: as before
    { name: 'deleted, and restored within the 30 days', restored: true, hears: true },
    { name: 'deleted, and added again after the Trash was emptied', again: true, person: true, hears: true },
  ];
  // the closing also asks the file store and the sign-in service, which have nothing of theirs
  const rest = globalThis.fetch, nothing = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const closing = async (job) => {
    globalThis.fetch = async (u, init) => (/\/storage\/v1\/object\//.test(String(u)) ? nothing([]) : /\/auth\/v1\/admin\/users/.test(String(u)) ? nothing({ users: [] }) : rest(u, init));
    try { return await quiet(job); } finally { globalThis.fetch = rest; }
  };
  /** One customer in use, and one the studio deleted 92 days ago (123 when their account has closed since): what is due for each today, after the clearing up. */
  const story = async (k, job) => {
    world(k.closed ? '2026-08-04T18:00:00Z' : '2026-09-04T18:00:00Z');
    for (const t of ['presence_deleted_customers', 'presence_account_deletions', 'presence_estimates', 'presence_contracts', 'presence_invoices', 'presence_deal_events', 'survey_responses', 'presence_stripe_accounts', 'presence_media', 'contacts']) T()[t] ||= [];
    const used = client({ name: 'In Use Bakery' }), gone = client({ name: 'Deleted Bakery', domain: 'deleted.example', trashed: !!k.already, ...(k.bare ? { email: null } : {}) });
    gone.email ||= 'dana@deleted.example';
    if (k.already) T().presence_agency_clients.find((x) => x.site_id === gone.ws).trashed_at = '2026-09-03T18:00:00+00:00';
    if (k.none) for (const [t, key] of [['presence_sites', 'id'], ['presence_agency_clients', 'site_id'], ['presence_identity', 'site_id']]) T()[t] = T()[t].filter((x) => x[key] !== gone.ws);
    for (const c of [used, gone]) { job.due(c); T().presence_contacts.find((p) => p.email === c.email).client_id = c.cid; }
    // Delete asks about open money first now (sales item 469), so what is open here was billed after it, or before the app asked
    const money = T().presence_invoices; T().presence_invoices = [];
    const press = await front(() => handleCustomerDelete(req('POST', `/sales/customers/${gone.cid}/delete`, k.none ? {} : { site: k.site || 'trash' }), site, owner, gone.cid, {}));
    T().presence_invoices = money;
    if (k.restored) { clock('2026-09-20T18:00:00Z'); await front(() => handleCustomerRestore(site, owner, gone.cid, {})); }
    clock(k.closed ? '2026-09-10T18:00:00Z' : '2026-10-10T18:00:00Z'); await quiet(() => runCustomerTrashSweep());
    clock(k.closed ? '2026-11-03T18:00:00Z' : NOW); await quiet(() => runSiteTrashPurge()); await settled();
    let closed = true;
    if (k.closed) {
      if (!k.bare) T().presence_account_deletions.push({ id: uid(), client_id: gone.cid, site_id: gone.ws, status: 'pending', reason: 'their own wish', requested_at: '2026-11-03T18:00:00Z', effective_at: '2026-12-03T18:00:00Z', completed_at: null, error: null });
      clock(NOW); await closing(() => runDeletionSweep()); await settled();
      const left = JSON.stringify(T().presence_deleted_customers);
      closed = T().presence_account_deletions.length === 1 && T().presence_account_deletions[0].status === 'completed' && !left.includes(gone.name) && !left.includes(gone.email);
    }
    if (k.other) {   // Oak Studio, with a website list and customers of its own
      const home = '44444444-4444-4444-8444-444444444444', oak = 'aaaaaaaa-0000-4000-8000-000000000009', theirs = '55555555-5555-4555-8555-555555555555';
      T().presence_sites.push({ id: home, client_id: theirs, edition: 'presence', status: 'live', custom_domain: null }); T().clients.push({ id: theirs, name: 'Oak Studio', email: 'oak@oak.example', status: 'active' });
      T().presence_agencies.push({ id: oak, name: 'Oak Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: home });
      if (k.other.includes('link')) T().presence_service_links.push({ id: uid(), agency_site_id: home, customer_client_id: gone.cid, customer_site_id: gone.ws, project_id: uid(), status: 'active', created_at: NOW });
      T().presence_agency_clients.push({ agency_id: oak, site_id: gone.ws, status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '' });
    }
    if (k.again) T().presence_service_links.push({ id: uid(), agency_site_id: STUDIO, customer_client_id: gone.cid, customer_site_id: null, project_id: uid(), status: 'active', created_at: NOW });
    if (k.person) T().presence_contacts.push({ ...T().presence_contacts.find((p) => p.email === gone.email), id: uid(), client_id: gone.cid, deleted_at: null, created_at: NOW });
    out.mails.length = 0;   // the owner's word that the studio let go of their website
    const kept = k.site === 'keep' && !k.already || k.restored, listed = T().presence_agency_clients.some((x) => x.site_id === gone.ws);
    return { used, gone, whole: press.body?.data?.deleted === true && listed === !!(kept || k.other) && closed, press };
  };
  const hears = (c) => out.mails.some((m) => m.to.includes(c.email));
  for (const k of STORIES) for (const job of WORK) {
    const { used, gone, whole, press } = await story(k, job);
    await quiet(job.run); await settled(() => hears(used) && (!k.hears || hears(gone)));
    const lines = T().presence_plan_notices.filter((n) => n.client_id === STUDIO_CLIENT && n.status === 'active' && /off your contact list|[Yy]ou deleted .+ as a customer/.test(n.body));
    ok(`${k.name}: ${job.name}: ${k.hears ? 'they hear as before' : k.told ? 'nothing goes to them, and the studio is told why' : 'nothing goes to them and nothing is marked'}, and one in use hears`,
      whole && hears(used) && hears(gone) === !!k.hears && (!!k.hears || !!k.told || !job.marked?.(gone)) && lines.length === (k.told ? 1 : 0), JSON.stringify({ whole, lines: lines.map((n) => n.headline), mails: out.mails.map((m) => [m.to, m.subject]), press }));
  }
  // …and the other studio's own work with them goes on: the first one's Delete says nothing about it
  {
    const { used, gone } = await story(STORIES.find((k) => k.other?.length === 2), { due: (c) => deal(c) }), home = '44444444-4444-4444-8444-444444444444';
    settings(home, { invoice_reminders: true, invoice_remind_after_days: 2 });
    for (const site_id of [home, STUDIO]) {
      if (site_id === STUDIO) settings(STUDIO, { invoice_reminders: true, invoice_remind_after_days: 2 });
      const person = add('presence_contacts', { id: uid(), site_id, name: 'Dana', email: `dana-of-${site_id.slice(0, 4)}@deleted.example`, phone: '', deleted_at: site_id === STUDIO ? ago(92) : null, client_id: gone.cid });   // Delete took them off its own contact list
      const theirs = add('presence_deals', { id: uid(), site_id, title: 'Menu', stage: 'won', contact_id: person.id, converted_client_id: gone.cid, deleted_at: null, created_at: ago(30), updated_at: ago(20) });
      invoice(gone, theirs, { site_id, due_date: day(0) });
      // and one that isn't made into anyone yet: only its person says whose it is
      const next = add('presence_deals', { id: uid(), site_id, title: 'Photos', stage: 'qualified', contact_id: person.id, converted_client_id: null, deleted_at: null, created_at: ago(30), updated_at: ago(20) });
      invoice(gone, next, { site_id, due_date: day(0) });
    }
    const { theTrash } = await import(`${P}/lib/trash_quiet.ts`), quietDeals = (await theTrash()).deals, by = (site_id) => T().presence_deals.filter((d) => d.site_id === site_id && [d.converted_client_id, T().presence_contacts.find((p) => p.id === d.contact_id)?.client_id].includes(gone.cid)).map((d) => quietDeals.has(d.id));
    await quiet(() => L.runInvoiceReminders()); await settled(() => out.mails.some((m) => m.to.startsWith('dana-of-4444')));
    const to = (who) => out.mails.filter((m) => m.to.startsWith(who)).length;
    ok('deleted by one studio, a customer of another now: the other’s own invoices are reminded of, and none of the first’s', to('dana-of-4444') === 2 && to('dana-of-1111') === 0 && !!used, JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
    ok('…each deal and each person counted with its own studio', by(home).length === 2 && by(home).every((q) => !q) && by(STUDIO).length === 3 && by(STUDIO).every(Boolean), JSON.stringify([by(home), by(STUDIO)]));
  }
  // who was deleted can't be read: as when the Trash can't
  const { used, gone } = await story(STORIES[0], WORK[0]);
  out.refuse.push({ has: 'presence_deleted_customers?', times: 1 });
  await quiet(WORK[0].run); await settled();
  ok('who was deleted can’t be read: nobody is written to', !out.mails.length, JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
  await quiet(WORK[0].run); await settled(() => hears(used));
  ok('…and the next round writes to the one in use only', hears(used) && !hears(gone), JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
  // the studio's line about a part of a payment plan that waits
  const part = WORK.find((j) => j.name === 'a payment plan’s next part'), late = await story(STORIES[0], part);
  await quiet(part.run); await settled(() => hears(late.used));
  const line = T().presence_plan_notices.find((n) => n.client_id === STUDIO_CLIENT && n.period.includes(late.gone.inv.id));
  ok('a payment plan’s part that waits says so to the studio: they deleted them, and Send is on the deal', !!line && /you deleted them/i.test(line.body) && /press Send on it on the deal/.test(line.body), JSON.stringify(line));
}

// ═══ what the app says of an invoice's reminders is what the reminder job does ═══
// The deal's card, the leaving list and the answer to Not received each say whether reminders go. Each case is
// read in all three places, then the job runs, and the words must match what went.
{
  const { front, owner, req, site } = await import('./elsewhere_world.mjs');
  const { handleSalesDeal } = await import(`${P}/routes/sales.ts`);
  const { handleCustomerEnding } = await import(`${P}/routes/customer_ending.ts`);
  const { handleInvoiceNotPaid } = await import(`${P}/routes/invoice_changes.ts`);
  const GOES = /Reminders go to them on their own\./, TRASH = /Their website is in the Trash, so nothing goes to them unless you press Remind now\./, OFF = /Reminders are off, so none goes to them unless you press Remind now/,
    LAST = /No more reminders are planned, so none goes to them unless you press Remind now\./, PAID = /They say they paid, so no reminder goes until you press Confirm or Not received\./, NOBODY = /There’s no email address on the deal, so no reminder can go\./,
    DELETED = /You deleted this customer, so nothing goes to them unless you press Remind now\./, REMOVED = /They’re off your contact list, so nothing goes to them unless you press Remind now\./,
    UNSIGNED = /They haven’t signed the agreement it goes with yet, so no reminder goes until they do\./, TAKEN_BACK = /The agreement it came with isn’t out any more, so nothing goes to them unless you press Remind now\./;
  /** the reminders that went already: the leg, and how many days ago */
  const went = (...legs) => legs.map(([leg, days]) => ({ leg, days }));
  const CASES = [
    { name: 'a customer in use', says: GOES, goes: true },
    { name: 'a customer in the Trash', trashed: true, says: TRASH },
    { name: 'a customer in the Trash, on a new job not made into anyone yet', trashed: true, open: true, says: TRASH },
    { name: 'a customer in use, on a job made into them, whose person is with one in the Trash', person: true, says: GOES, goes: true },
    { name: 'a customer with two websites, one of them in the Trash', trashed: true, two: true, says: GOES, goes: true },
    { name: 'a customer the studio deleted, their website let go from the Trash', deleted: true, says: DELETED },
    { name: '…deleted, their website still in the Trash', trashed: true, deleted: true, says: TRASH },
    { name: '…deleted, on a new job not made into anyone yet', deleted: true, open: true, says: DELETED },
    // sales item 481: Bring back on that one person in Recently deleted, and a new deal with them
    { name: '…deleted, their person brought back alone, on a new job not made into anyone yet', deleted: true, alone: true, open: true, says: GOES, goes: true },
    { name: '…deleted, their person brought back alone, on the job made into them', deleted: true, alone: true, says: DELETED },
    { name: 'a customer the studio deleted, their website kept on Sites', deleted: true, kept: true, off_list: true, says: DELETED },
    { name: 'a customer the studio deleted and brought back', deleted: true, kept: true, again: true, says: GOES, goes: true },
    { name: '…brought back, and nothing links them to the studio any more but what they owe', deleted: true, again: 'only owes', says: GOES, goes: true },
    { name: 'a customer the studio deleted, their website put away on Sites', deleted: true, kept: true, away: true, says: DELETED },
    { name: 'who was deleted can’t be read', unread: 'presence_deleted_customers?', says: null },
    { name: 'reminders switched off', off: true, says: OFF },
    { name: 'the Trash can’t be read', unread: 'status=eq.trashed', says: null },
    // builder item 750 again: said of every overdue invoice for good, though the last one goes two days after the due day
    { name: 'overdue for a month, the last reminder gone', due: -30, went: went(['before', 37], ['due', 30], ['after', 28]), says: LAST },
    { name: '…with a second one a week later switched on, not gone yet', due: -10, repeat: true, went: went(['due', 10], ['after', 8]), says: GOES, goes: true },
    { name: '…and that one gone as well', due: -30, repeat: true, went: went(['after', 28], ['again', 21]), says: LAST },
    { name: 'overdue for a month from before reminders were switched on, so none has gone', due: -30, says: GOES, goes: true },
    // a late fee has a switch of its own and is emailed whatever the reminders do, so the words may speak of reminders only
    { name: 'the last reminder gone, and a late fee still to come', due: -30, went: went(['after', 28]), fee: true, says: LAST },
    { name: 'reminders switched off, and a late fee still to come', due: -30, off: true, fee: true, says: OFF },
    { name: 'a customer in the Trash, late fees on', trashed: true, due: -30, fee: true, says: TRASH, no_fee: true },
    { name: 'the one reminder of long ago has gone', due: -30, went: went(['', 28]), says: LAST },
    // the customer asked for more time, and Change put a later date on it after the last one had gone: the two that go by the date come again
    { name: 'the last one gone, then a later due date: “coming up” is still to come', open: true, due: 5, sent: 40, went: went(['after', 20]), says: GOES, goes: true },
    { name: '…and so is “due today”', open: true, due: 0, sent: 40, went: went(['before', 25], ['after', 20]), says: GOES, goes: true },
    { name: '…both went before the date moved, so nothing more comes', open: true, due: 5, sent: 40, went: went(['before', 29], ['due', 22], ['after', 20]), says: LAST },
    { name: '…with a second one a week later switched on, and that one gone too', open: true, due: 5, sent: 60, repeat: true, went: went(['due', 40], ['after', 38], ['again', 31]), says: GOES, goes: true },
    { name: 'no date on it: due a week after it went out, and the last one gone', open: true, due: null, sent: 30, went: went(['due', 23], ['after', 21]), says: LAST },
    { name: 'the date taken off after the last one had gone, a week after it went out not over yet', open: true, due: null, sent: 8, went: went(['after', 2]), says: GOES, goes: true },
    { name: 'the last one gone, and the days in Settings made longer since: “was due” is still to come', due: -3, days: 5, sent: 40, went: went(['after', 1]), says: GOES, goes: true },
    { name: 'which ones went can’t be read', due: -30, went: went(['after', 28]), unread: 'invremind', says: null },
    { name: 'they say they paid it', claim: { method: 'zelle', on: day(-1), at: ago(1) }, says: PAID, not_received: GOES, back: true },
    { name: 'they say they paid it once more, after two that never came', claim: { method: 'zelle', on: day(-1), at: ago(1), pauses: false }, says: GOES, goes: true },
    { name: 'no email address for them', email: '', says: NOBODY },
    { name: 'nobody on the deal', nobody: true, says: NOBODY },
    // sales item 417: nothing goes by itself to somebody the studio took off its contact list
    { name: 'somebody taken off the contact list', off_list: true, says: REMOVED },
    { name: '…on it again under a new record', off_list: true, again: true, says: GOES, goes: true },
    { name: '…the last reminder gone before they were', off_list: true, due: -30, went: went(['after', 28]), says: LAST },
    { name: '…they say they paid it', off_list: true, claim: { method: 'zelle', on: day(-1), at: ago(1) }, says: PAID, not_received: REMOVED, back: true },
    { name: '…in the Trash as well', off_list: true, trashed: true, says: TRASH },
    { name: '…and that can’t be read', off_list: true, unread: 'presence_contacts?id=in.', says: null },
    // the same words on the cards of an invoice that isn't late
    { name: 'a first invoice, not due yet', open: true, due: 3, says: GOES, goes: true },
    { name: '…they say they paid it', open: true, due: 3, claim: { method: 'zelle', on: day(-1), at: ago(1) }, says: PAID, not_received: GOES, back: true },
    { name: '…no email address for them', open: true, due: 3, email: '', says: NOBODY },
    { name: '…to somebody taken off the contact list', open: true, due: 3, off_list: true, says: REMOVED },
    { name: 'the deposit, not due yet', open: true, deposit: true, due: 3, says: GOES, goes: true },
    { name: '…they say they paid it', open: true, deposit: true, due: 3, claim: { method: 'zelle', on: day(-1), at: ago(1) }, says: PAID, not_received: GOES, back: true },
    { name: '…no email address for them', open: true, deposit: true, due: 3, email: '', says: NOBODY },
    // sales item 417: the app makes a deposit as its agreement goes out, and it is theirs to pay once they've signed
    { name: 'the deposit of an agreement not signed yet, past the day it was due', open: true, deposit: true, unsigned: true, due: -2, says: UNSIGNED },
    { name: '…that agreement was taken back, and no other is out', open: true, deposit: true, unsigned: 'voided', due: -2, says: TAKEN_BACK },
    { name: '…and whether they signed can’t be read', open: true, deposit: true, unsigned: true, due: -2, unread: 'presence_contracts?deleted_at=is.null&select=id,deal_id,status', says: null },
  ];
  for (const k of CASES) {
    world(NOW);
    T().presence_locations[0].created_at = '2026-01-01T00:00:00+00:00';
    settings(STUDIO, { invoice_reminders: !k.off, invoice_remind_after_days: k.days || 2, invoice_overdue_repeat: !!k.repeat, ...(k.fee ? { late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 } : {}) });
    for (const t of ['presence_customer_endings', 'presence_recurring_invoices', 'presence_change_events', 'presence_money_returns', 'presence_estimates', 'presence_proposals', 'presence_contracts', 'presence_deal_tasks', 'presence_deal_events']) T()[t] ||= [];
    const c = client({ name: 'Harbor Bakery', domain: 'harbor-bakery.example', trashed: !!k.trashed });
    if (k.two) { const other = '00000009-9000-4000-8000-000000000000'; T().presence_sites.push({ ...c.site(), id: other }); T().presence_agency_clients.push({ ...T().presence_agency_clients[0], site_id: other, status: 'active', trashed_at: null }); }
    if (k.deleted) {
      T().presence_service_links.find((l) => l.customer_client_id === c.cid).status = 'ended';
      add('presence_deleted_customers', { id: uid(), studio_site_id: STUDIO, client_id: c.cid, name: c.name, email: c.email, site_id: c.ws, site_to_trash: !k.kept, ended_links: [], deleted_projects: [], deleted_contacts: [], deleted_by: 'owner@studio.test', deleted_at: ago(92), restored_at: k.again ? ago(70) : null, closed_at: k.again ? null : ago(62) });
      if (k.again === true) T().presence_service_links.find((l) => l.customer_client_id === c.cid).status = 'active';
      if (k.away) T().presence_agency_clients.find((x) => x.site_id === c.ws).status = 'archived';
      if (!k.kept && !k.trashed) T().presence_agency_clients = T().presence_agency_clients.filter((x) => x.site_id !== c.ws);
    }
    // a job made into them, looked after each month; or a new one with an invoice and no paperwork yet
    const d = k.open ? deal(c, { stage: k.deposit ? 'contract' : 'qualified', converted_client_id: null }) : deal(c, { retainer: { status: 'active', interval: 'month', amount_cents: 15000 } });
    const their = T().presence_contacts.find((p) => p.id === d.contact_id);
    their.client_id = k.person ? client({ name: 'Trashed Bakery', trashed: true }).cid : c.cid;
    if (k.email === '') their.email = '';
    if (k.off_list) their.deleted_at = ago(5);
    if (k.deleted && !k.again && !k.alone) their.deleted_at = ago(92);   // as Delete does with everybody of theirs
    if (k.off_list && k.again) T().presence_contacts.push({ ...their, id: uid(), deleted_at: null, created_at: ago(1) });
    if (k.nobody) d.contact_id = null;
    if (k.deposit) add('presence_contracts', { id: uid(), site_id: STUDIO, deal_id: d.id, proposal_id: null, title: 'Agreement', body: 'A deposit is due at signing.', status: k.unsigned ? (k.unsigned === true ? 'sent' : k.unsigned) : 'signed', signer_name: k.unsigned ? null : 'Ana Bell', signed_at: k.unsigned ? null : ago(38), sent_at: ago(39), version: 1, terms_snapshot: null, created_at: ago(39), deleted_at: null });
    const inv = invoice(c, d, { purpose: k.deposit ? 'deposit' : 'service', due_date: k.due === null ? null : day(k.due ?? -2), ...(k.sent || k.due ? { created_at: ago(k.sent ?? 40 - k.due), first_sent_at: ago(k.sent ?? 40 - k.due) } : {}), client_says_paid: k.claim || null, said_paid_refused: 0, ...(k.unsigned ? { mint_key: `agreement-deposit:${T().presence_contracts.at(-1).id}` } : {}) });
    for (const w of k.went || []) add('presence_plan_notices', { id: uid(), client_id: STUDIO_CLIENT, site_id: STUDIO, kind: 'deal_followup', period: `invremind:${inv.id}${w.leg ? ':' + w.leg : ''}`, headline: '', body: '', status: 'dismissed', created_at: ago(w.days) });
    if (k.unread) out.refuse.push({ has: k.unread });
    const card = await front(() => handleSalesDeal(req('GET', `/sales/deals/${d.id}`), site, owner, d.id, {}));
    const claim = inv.client_says_paid;   // Not received takes it off, and the list is read as it was before that press
    const notPaid = await front(() => handleInvoiceNotPaid(req('POST', `/sales/invoices/${inv.id}/not-paid`), site, owner, inv.id, {}));
    T().presence_invoices.find((x) => x.id === inv.id).client_says_paid = claim;
    add('presence_customer_endings', { id: uid(), studio_site_id: STUDIO, client_id: c.cid, last_day: day(10), portal_until: null, steps: {}, started_at: ago(1), started_by: 'owner@studio.test', done_at: null, stopped_at: null });
    const route = `/sales/customers/${c.cid}/ending`, list = await front(() => handleCustomerEnding(req('GET', route), route, 'GET', site, owner, {}));
    const said = { card: String(card.body?.data?.next_job?.words || ''), list: String(list.body?.data?.steps?.find((s) => s.key === 'invoice')?.words || ''), not_received: String(notPaid.body?.data?.words || '') };
    await quiet(() => L.runInvoiceReminders()); await settled(() => !(k.goes || k.fee && !k.no_fee) || out.mails.length > 0);
    const theirs = out.mails.filter((m) => m.to.includes(c.email)), fees = theirs.filter((m) => /^A late fee was added/.test(m.subject)).length;
    ok(`${k.name}: ${k.goes ? 'the reminder goes' : 'no reminder goes'}${k.fee ? `, and ${k.no_fee ? 'no' : 'the'} late fee’s email` : ''}`, (theirs.length > fees) === !!k.goes && fees === (k.fee && !k.no_fee ? 1 : 0), JSON.stringify(out.mails.map((m) => [m.to, m.subject])));
    for (const [where, words] of Object.entries(said)) {
      if (where === 'list' && k.open && (k.email === '' || k.off_list)) continue;   // a job not made into anyone yet is theirs by the person on it, so without them it isn't on their list
      if (where === 'list' && k.deleted) continue;   // nobody deleted has a leaving list
      const whole = { card: /\$500 (was due|is waiting to be paid|is due)|^It’s for \$500,/, list: /1 invoice is still waiting to be paid, \$500/, not_received: /^Noted: not received\./ }[where].test(words);
      const want = where === 'not_received' && k.back ? k.not_received : k.says;
      ok(`${k.name}: the ${where.replace('_', ' ')} says so`, whole && [GOES, TRASH, DELETED, OFF, LAST, PAID, NOBODY, REMOVED, UNSIGNED, TAKEN_BACK].every((w) => w.test(words) === (w === want)), JSON.stringify(said));
    }
    // nobody to remind, or their word waits for an answer: the card opens the invoice, and never offers to remind them
    const late = !k.open || (k.due === undefined ? -2 : k.due ?? 0) < 0, press = card.body?.data?.next_job?.button;
    ok(`${k.name}: the card’s button fits its words`, press?.act === (late && ![PAID, NOBODY, UNSIGNED, TAKEN_BACK].includes(k.says) ? 'remind_invoice' : 'see_invoice') && press.id === inv.id, JSON.stringify(press));
  }
  // two invoices on one leaving list: a promise is made only for as many as it holds for
  for (const k of [
    { name: 'one to come, one with its last reminder gone', other: {}, says: /still waiting to be paid, \$1,000\. Reminders go to them on their own for 1 of these\./, goes: 1 },
    { name: 'one whose last reminder has gone, one they say they paid', other: { client_says_paid: { method: 'zelle', on: day(-1), at: ago(1) } }, says: /still waiting to be paid, \$1,000\. No reminder goes to them about these unless you press Remind now\.$/, goes: 0 },
    { name: 'one whose last reminder has gone, one with nobody to write to', other: {}, nobody: true, says: /still waiting to be paid, \$1,000\. No reminder goes to them about these unless you press Remind now\. For 1 of them there’s no email address on the deal\.$/, goes: 0 },
    // sales item 460: the job leaves such a part alone, so the page can't promise a reminder about it
    { name: 'one whose last reminder has gone, a part with a pay link that was never emailed', other: { send_on_due: true, first_sent_at: null, link_gen: 0, due_date: day(-3) }, says: /still waiting to be paid, \$1,000\. No reminder goes to them about these unless you press Remind now\./, goes: 0 },
  ]) {
    world(NOW);
    T().presence_locations[0].created_at = '2026-01-01T00:00:00+00:00';
    settings(STUDIO, { invoice_reminders: true, invoice_remind_after_days: 2, invoice_overdue_repeat: false });
    for (const t of ['presence_customer_endings', 'presence_recurring_invoices', 'presence_change_events', 'presence_deal_tasks', 'presence_deal_events']) T()[t] ||= [];
    const c = client({ name: 'Harbor Bakery', domain: 'harbor-bakery.example' }), d = deal(c);
    T().presence_contacts.find((p) => p.id === d.contact_id).client_id = c.cid;
    const old = invoice(c, d, { due_date: day(-30), created_at: ago(70), first_sent_at: ago(70), client_says_paid: null });
    add('presence_plan_notices', { id: uid(), client_id: STUDIO_CLIENT, site_id: STUDIO, kind: 'deal_followup', period: `invremind:${old.id}:after`, headline: '', body: '', status: 'dismissed', created_at: ago(28) });
    invoice(c, k.nobody ? deal(c, { contact_id: null }) : d, { due_date: day(3), client_says_paid: null, ...k.other });
    add('presence_customer_endings', { id: uid(), studio_site_id: STUDIO, client_id: c.cid, last_day: day(10), portal_until: null, steps: {}, started_at: ago(1), started_by: 'owner@studio.test', done_at: null, stopped_at: null });
    const route = `/sales/customers/${c.cid}/ending`, list = await front(() => handleCustomerEnding(req('GET', route), route, 'GET', site, owner, {}));
    const words = String(list.body?.data?.steps?.find((s) => s.key === 'invoice')?.words || '');
    await quiet(() => L.runInvoiceReminders()); await settled(() => out.mails.length >= k.goes);
    ok(`the leaving list, ${k.name}: ${k.goes} reminder goes, and it says so`, out.mails.length === k.goes && k.says.test(words), JSON.stringify([words, out.mails.map((m) => m.subject)]));
  }
  // what is said when several hold at once
  const { remindWords } = await import(`${P}/lib/next_step.ts`), any = [true, 'deleted', false, null];
  ok('no address comes first, whatever the switch and the Trash say', any.every((on) => any.every((away) => NOBODY.test(remindWords(on, away, 'nobody')))));
  ok('then the switch, then the Trash, also when the rest couldn’t be read', ['', 'done', 'claim', null].every((held) => any.every((away) => OFF.test(remindWords(false, away, held))) && TRASH.test(remindWords(true, true, held))));
  ok('nothing is said when the switch, the Trash or the reminders that went couldn’t be read', [remindWords(null), remindWords(true, null), remindWords(true, false, null)].every((w) => w === ''));
}

// ═══ what the studio reads for a payment plan's part that waits ═══
{
  world(NOW);
  const c = client({ name: 'Trashed Bakery', trashed: true });
  const job = JOBS.find((j) => j.name === 'a payment plan’s next part');
  job.due(c);
  await quiet(job.run); await settled();
  const line = T().presence_plan_notices.find((n) => n.client_id === STUDIO_CLIENT);
  ok('a payment plan’s part that waits says it is because they’re in the Trash, and what makes it go', !!line && /in the Trash/.test(line.body) && /once they’re back/.test(line.body), JSON.stringify(line));
}

// ═══ one client, two websites ═══
{
  world(NOW);
  const c = client({ name: 'Two Shops', trashed: true });
  const other = '00000009-9000-4000-8000-000000000000';
  T().presence_sites.push({ ...c.site(), id: other });
  T().presence_agency_clients.push({ ...T().presence_agency_clients[0], site_id: other, status: 'active', trashed_at: null });
  const { theTrash } = await import(`${P}/lib/trash_quiet.ts`).catch(() => ({ theTrash: async () => null }));
  deal(c);
  const t = await theTrash();
  ok('a client with another website still in use isn’t in the Trash: only that website is', !!t && t.sites.has(c.ws) && !t.sites.has(other) && t.clients.size === 0 && t.deals.size === 0 && t.projects.size === 0, JSON.stringify(t && { sites: [...t.sites], clients: [...t.clients] }));
}

// ═══ many in the Trash never keep the others waiting ═══
{
  world(NOW);
  for (let i = 0; i < 12; i++) { const c = client({ name: `Gone ${i}`, domain: `gone-${i}.example`, trashed: true }); out.registry.set(c.site().custom_domain, { ends: ahead(200), registrar: 'Old Names Inc' }); }
  const live = client({ name: 'Still Here', domain: 'still-here.example' });
  out.registry.set('still-here.example', { ends: ahead(6.5), registrar: 'Old Names Inc' });
  await quiet(() => L.runDomainWatch(10)); await settled(() => out.mails.some((m) => m.to.includes(live.email)));
  ok('twelve websites in the Trash hold none of the round’s ten places', out.mails.some((m) => m.to.includes(live.email)) && !out.asked.some((d) => d.startsWith('gone-')), JSON.stringify(out.asked));
}

// ═══ the monthly AI check costs money: none for a client in the Trash ═══
{
  // neither has a town, so the check stops before it asks (and pays for) anything: only the month it takes shows
  const { runAiChecks } = await import(`${P}/ops/ai_checks.ts`);
  Deno.env.set('ANTHROPIC_API_KEY', 'test-key-750');
  const inner = globalThis.fetch;
  globalThis.fetch = (u, init) => (String(u).includes('/rpc/tool_spend_today') ? Promise.resolve(new Response('0', { headers: { 'Content-Type': 'application/json' } })) : inner(u, init));
  world(NOW);
  T().presence_ai_checks = [];
  const setUp = (name, trashed) => client({ name, domain: `${trashed ? 'gone' : 'here'}.example`, trashed, report: { enabled: false, ai_checks: true, ai_month: '2026-11' } });
  const gone = setUp('Trashed Bakery', true), used = setUp('In Use Bakery', false);
  out.refuse.push({ has: 'presence_agency_clients?status=eq.trashed' });
  await quiet(() => runAiChecks(5, NOW));
  ok('the month’s AI check: the Trash can’t be read: nobody’s month is taken', stored(used.ws).ai_month === '2026-11' && stored(gone.ws).ai_month === '2026-11');
  out.refuse.length = 0;
  await quiet(() => runAiChecks(5, NOW));
  ok('the month’s AI check: a client in use has theirs', stored(used.ws).ai_month === '2026-12', JSON.stringify(stored(used.ws)));
  ok('the month’s AI check: a client in the Trash hasn’t, so nothing is paid for them', stored(gone.ws).ai_month === '2026-11', JSON.stringify(stored(gone.ws)));
  globalThis.fetch = inner;
}
done();
