// ── Sales item 417: what goes by itself, and to whom ──────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/auto_emails_417_test.mjs
//
// A. A deposit is made as its agreement goes out, and the client first sees it once they've signed. Its reminders and its
//    late fee wait for the signing and count from it. One the studio asked for by hand waits for nothing.
// B. A follow-up on a quiet enquiry looks for an answer under every address of that person, in every place one can land.
// C. A follow-up, or the note that a proposal has a week left, that the email service refused isn't noted as sent.
// D. Nothing goes by itself to somebody who was taken off the contact list. What they owe stays owed, and the studio is told
//    once, with where to send it by hand and how to bring them back. A failed read of the person is never "removed". Somebody
//    who is on the list again under a new record (they wrote, or were added) is on it: one address is one person there.
// The email service, the sign-in service and the database are stand-ins; every name here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const id = (n) => `11111111-2222-4333-8444-${String(n).padStart(12, '0')}`;
const LENA_SIGN_IN = id(901), STRANGER = id(902), UNKNOWN = id(903);
const db = installFakePostgrest({ users: { lena: { id: LENA_SIGN_IN, email: 'lena@home.example' }, stranger: { id: STRANGER, email: 'someone@else.example' } }, notNull: true, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-417');
Deno.env.set('STRIPE_SECRET', 'sk_test_made_up');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// the email service: takes it, is down (503), refuses this one for good (422), or never answers
const mail = { mode: 'ok', out: [], tries: 0 };
const signIns = { down: false };
const lost = { read: null };   // the reads whose address this matches get no answer worth having
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'resend.test') {
    const m = JSON.parse(String(init.body || '{}'));
    mail.tries++;
    if (mail.mode === 'down') return jres(503, { name: 'internal_server_error' });
    if (mail.mode === 'bad') return jres(422, { name: 'validation_error', message: 'Invalid `to` field' });
    if (mail.mode === 'never') throw new TypeError('connection reset');
    mail.out.push({ to: String(m.to), subject: m.subject, html: String(m.html || ''), text: String(m.text || '').replace(/\s+/g, ' ') });
    return jres(200, { id: `em_${mail.out.length}` });
  }
  if (u.hostname === 'api.stripe.com') return jres(200, u.pathname === '/v1/payment_links' ? { id: `plink_${mail.tries}`, url: 'https://pay.example/new' } : { id: 'x_1', active: false });
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  if (signIns.down && u.pathname.startsWith('/auth/v1/admin/')) return jres(500, { message: 'boom' });
  if (lost.read?.test(decodeURIComponent(u.href))) return jres(500, { message: 'boom' });
  return pg(url, init);
};

const NOW = '2026-12-22T18:00:00Z';   // 10 am on a Tuesday in Burbank
let restore = pinClock(NOW);
const at = (iso) => { restore(); restore = pinClock(iso); };
const day = (n) => new Date(Date.parse(NOW) + n * 86_400_000).toISOString();   // n days from now
const ymd = (n) => day(n).slice(0, 10);

const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`);
const { noticeHrefFor } = await import(`${P}/routes/workspace.ts`);
const { sweepIssues } = await import(`${P}/routes/system.ts`);
const { clearLeadFollowup } = await import(`${P}/lib/notice.ts`);
const { buildNeedsYou } = await import(`${P}/agency/needs_you.ts`);
const { freshEnquiries } = await import(`${P}/lib/inbox_feed.ts`);

// ── the made-up studio, and Jordan, who owes it something ──
const STUDIO = uuid('a'), STUDIO_CLIENT = uuid('b'), DEAL = uuid('c'), JORDAN = uuid('d'), INV = uuid('e'), CON = uuid('f');
const contact = (cid, name, email, more = {}) => ({ id: cid, site_id: STUDIO, name, email, phone: '', company: '', client_id: null, came_in: null, merged_into: null, merge_record: null, deleted_at: null, created_at: day(-90), updated_at: day(-90), ...more });
const deal = (did, who, more = {}) => ({ id: did, site_id: STUDIO, contact_id: who, title: 'Website build', stage: 'contract', source: 'website', source_submission_id: null, converted_client_id: null, converted_site_id: null, deleted_at: null, created_at: day(-60), updated_at: day(-60), ...more });
const invoice = (more = {}) => ({ id: INV, site_id: STUDIO, deal_id: DEAL, customer_client_id: null, number: 21, title: 'Website build', description: 'Website build', amount_cents: 120000, currency: 'usd', purpose: 'service', status: 'open', mint_key: null, stripe_url: 'https://pay.example/first', stripe_payment_link_id: 'plink_first', processing_since: null, paid_at: null, payment_for: null, link_gen: 0, first_sent_at: day(-20), due_date: ymd(-3), lines: null, client_says_paid: null, late_fee_cents: 0, late_fee_waived_at: null, refunded_cents: 0, dispute_status: null, deleted_at: null, created_at: day(-20), updated_at: day(-20), recurring_id: null, send_on_due: false, ...more });
const agreement = (status, more = {}) => ({ id: CON, site_id: STUDIO, deal_id: DEAL, title: 'Website agreement', body: 'x', status, version: 1, sent_at: day(-8), signed_at: null, created_at: day(-8), updated_at: day(-8), deleted_at: null, terms_snapshot: null, remind_count: 0, reminded_at: null, ...more });
const proposal = (more = {}) => ({ id: id(5), site_id: STUDIO, deal_id: DEAL, title: 'Website proposal', line_items: [{ label: 'Website', qty: 1, unit_cents: 480000 }], subtotal_cents: 480000, currency: 'usd', status: 'sent', version: 1, page: null, sent_at: day(-5), expires_at: day(25), first_viewed_at: null, decided_at: null, reminded_at: null, remind_count: 0, created_at: day(-6), updated_at: day(-5), deleted_at: null, ...more });
const estimate = (more = {}) => ({ id: id(6), site_id: STUDIO, deal_id: DEAL, title: 'Website estimate', line_items: [{ label: 'Website', qty: 1, unit_cents: 480000 }], status: 'sent', sent_at: day(-5), expires_at: day(25), decided_at: null, created_at: day(-6), updated_at: day(-5), deleted_at: null, remind_count: 0, reminded_at: null, ...more });
const EL = id(1);   // Lena's enquiry, four days old: its first follow-up is due
const enquiry = (eid, name, email, more = {}) => ({ id: eid, site_id: STUDIO, form_kind: 'contact', name, email, phone: '', message: 'Do you redo dental sites?', source_page: '/contact', status: 'read', spam: false, fields: {}, created_at: day(-4), ...more });
const settings = (more = {}) => ({ site_id: STUDIO, invoice_reminders: true, invoice_remind_after_days: 2, invoice_overdue_repeat: false, quote_expiry_reminders: true, enquiry_followups: true, enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, late_fee_mode: 'off', late_fee_value: 0, late_fee_days: 7, ...more });
const start = (more = {}, when = NOW) => {
  at(when); mail.mode = 'ok'; mail.out = []; mail.tries = 0; signIns.down = false; lost.read = null;
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }],
    clients: [{ id: STUDIO_CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, deleted_at: null }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Pine Studio', email: 'owner@studio.example' }],
    presence_locations: [{ id: id(90), site_id: STUDIO, timezone: 'America/Los_Angeles', address_line1: '1 Pine St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', created_at: day(-300) }],
    presence_settings: [settings()], presence_deals: [deal(DEAL, JORDAN)], presence_contacts: [contact(JORDAN, 'Jordan Ellis', 'jordan@client.example')],
    presence_invoices: [], presence_contracts: [], presence_proposals: [], presence_estimates: [], presence_form_submissions: [], presence_appointments: [], presence_plan_notices: [], presence_deal_events: [],
    presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_person_events: [], presence_person_emails: [], presence_inbound_held: [], presence_contact_imports: [], presence_deleted_customers: [], presence_service_links: [],
    presence_site_members: [], presence_agencies: [], presence_agency_members: [], presence_agency_clients: [], contacts: [], suppressed_emails: [], email_outbox: [], presence_media: [], ...more,
  });
};
const row = (table, rid) => db.tables[table].find((r) => r.id === rid);
const ledger = (re) => db.tables.presence_plan_notices.filter((n) => re.test(n.period));
const bell = () => db.tables.presence_plan_notices.filter((n) => n.status === 'active');
const say = (n) => `${n?.headline} | ${n?.body}`;
const seen = () => JSON.stringify({ mails: mail.out.map((m) => `${m.to}: ${m.subject}`), notes: db.tables.presence_plan_notices.map((n) => `${n.status} ${n.period}: ${n.headline}`) });
/** Each sweep, run now. What it answered, or {} when it threw. */
const invoices = () => quiet(() => LC.runInvoiceReminders(20, Date.now()));
const papers = () => quiet(() => LC.runSalesDocReminders(20));
const follow = () => quiet(() => LC.runEnquiryFollowups(20));
const sent = () => mail.out.length;

// ═══ A. a deposit waits for its agreement ═══════════════════════════════════════════════════════
const deposit = (more = {}) => invoice({ purpose: 'deposit', title: 'Deposit', description: 'Deposit', amount_cents: 65000, due_date: null, mint_key: `agreement-deposit:${CON}`, first_sent_at: day(-8), created_at: day(-8), ...more });
const withKey = (contracts, more = {}, rest = {}) => start({ presence_invoices: [deposit(more)], presence_contracts: contracts, ...rest });
{
  withKey([agreement('sent')]);
  await invoices();
  ok('A1 a deposit whose agreement isn’t signed gets no reminder', sent() === 0, seen());
  ok('A2 …and none is noted as gone', ledger(/^invremind:/).length === 0, seen());
  // they sign the next day; the deposit's week starts there
  Object.assign(row('presence_contracts', CON), { status: 'signed', signed_at: day(1) });
  at(day(2)); await invoices();
  ok('A3 the day after they sign, still none: they have only just seen it', sent() === 0, seen());
  at(day(8)); await invoices();
  const m = mail.out[0];
  ok('A4 a week after they sign, one goes', sent() === 1 && m.to === 'jordan@client.example' && ledger(/:due$/).length === 1, seen());
  ok('A5 …and it says what it goes with, never that we sent it last week', /the deposit for \$650\.00 that goes with the agreement you signed is still open/.test(m?.text || '') && !/we sent last week/.test(m?.text || ''), m?.text?.slice(0, 260));
  at(day(8.5)); await invoices();
  ok('A6 …once', sent() === 1, seen());
  at(day(11)); await invoices();
  ok('A7 the overdue one comes two days after that, and the studio hears', sent() === 2 && bell().some((n) => n.period === `invremind:${INV}:after`), seen());
}
{
  withKey([agreement('voided')]);
  await invoices();
  ok('A8 taken back, with no other agreement out: no reminder', sent() === 0 && ledger(/^invremind:/).length === 0, seen());
  withKey([agreement('sent')], { due_date: ymd(-3) });
  await invoices();
  ok('A9 with a due date of its own that has passed, it still waits for the signing', sent() === 0 && ledger(/^invremind:/).length === 0, seen());
  withKey([agreement('signed', { signed_at: day(-1) })], { due_date: ymd(-3) });
  await invoices();
  const early = sent();
  at(day(1)); await invoices();
  ok('A9a …and once they sign, the days your settings give count from then: none the next morning, one the day after', early === 0 && sent() === 1 && ledger(/:after$/).length === 1, `${early} ${seen()}`);
  const went = { id: id(20), deal_id: DEAL, site_id: STUDIO, kind: 'invoice_sent', actor: 'x', actor_kind: 'client', created_at: day(-8), detail: { invoice_id: INV, amount_cents: 65000, purpose: 'deposit', auto: 'contract_send' } };
  withKey([agreement('sent')], { mint_key: null }, { presence_deal_events: [went] });
  await invoices();
  ok('A10 one from before the app kept that key waits too: the deal’s history says it went with an agreement', sent() === 0 && ledger(/^invremind:/).length === 0, seen());
  withKey([agreement('sent')], { mint_key: null });
  await invoices();
  ok('A11 a deposit asked for by hand waits for nothing: it went in an email of its own', sent() === 1 && /we sent last week is still open/.test(mail.out[0].text), seen());
  withKey([agreement('sent')]);
  db.tables.presence_invoices.push(invoice({ id: id(21), number: 22 }));
  await invoices();
  ok('A12 the other invoices on the deal are reminded as ever', sent() === 1 && ledger(new RegExp(id(21))).length === 1, seen());
}
{
  // whether it's signed can't be read: nothing is claimed, and the next run asks again
  withKey([agreement('signed', { signed_at: day(-8) })]);
  db.fail.add('presence_contracts'); await invoices();
  ok('A13 when the agreements can’t be read nothing goes and nothing is noted', sent() === 0 && ledger(/^invremind:/).length === 0, seen());
  db.fail.clear(); await invoices();
  ok('A14 …and the next run sends it', sent() === 1, seen());
}
{
  const fee = { presence_settings: [settings({ late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 })] };
  withKey([agreement('sent')], { due_date: ymd(-10) }, fee);
  await invoices();
  ok('A15 no late fee is added to a deposit they haven’t signed for', row('presence_invoices', INV).amount_cents === 65000 && sent() === 0, seen());
  withKey([agreement('signed', { signed_at: day(-2) })], { due_date: ymd(-10) }, fee);
  await invoices();
  ok('A16 …nor days after they sign, when its due date passed while they were still deciding', row('presence_invoices', INV).amount_cents === 65000, seen());
  withKey([agreement('signed', { signed_at: day(-8) })], { due_date: ymd(-10) }, fee);
  await invoices();
  ok('A17 the days your settings give count from the signing', row('presence_invoices', INV).amount_cents === 67500 && mail.out.some((m) => /late fee/i.test(m.subject)), seen());
  withKey([agreement('signed', { signed_at: day(-8) })], { due_date: ymd(-10) }, fee);
  db.fail.add('presence_contracts'); await invoices();
  ok('A18 when that can’t be read, no fee is added', row('presence_invoices', INV).amount_cents === 65000 && sent() === 0, seen());
}

// ═══ B. an answer from any address of theirs, wherever it landed ═══════════════════════════════
const HOME = 'lena@home.example', L1 = id(31), L2 = id(32), LENA_DEAL = id(33);
const lena = (more = {}) => start({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example')], ...more });
const talk = (requester, more = {}) => ({ id: crypto.randomUUID(), site_id: STUDIO, project_id: null, client_id: null, requester, requester_kind: 'client', subject: 'x', body: 'x', status: 'open', created_at: day(-1), updated_at: day(-1), deleted_at: null, ...more });
const line = (request, author, when) => ({ id: crypto.randomUUID(), site_id: STUDIO, request_id: request.id, body: 'x', author, author_kind: 'client', created_at: when, deleted_at: null });
const alsoAt = (email, who) => ({ id: crypto.randomUUID(), site_id: STUDIO, email, contact_id: null, client_id: null, added_by: 'owner@studio.example', created_at: day(-30), ...who });
const push = (table, ...rows) => db.tables[table].push(...rows);
const AGENCY = uuid('8'), from = (email) => { row('presence_form_submissions', EL).email = email; };
/** The studio holds a second address for her, on her contact. */
const alsoHome = () => { push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-4) })); push('presence_person_emails', alsoAt(HOME, { contact_id: L1 })); };
const closedDeal = (when) => { alsoHome(); push('presence_deals', deal(LENA_DEAL, L1, { stage: 'lost', created_at: day(-30) })); push('presence_deal_events', { id: id(34), deal_id: LENA_DEAL, site_id: STUDIO, kind: 'stage_change', actor: 'x', actor_kind: 'client', created_at: when, from_stage: 'proposal', to_stage: 'lost', detail: {} }); };
lena(); await follow();
ok('B1 nothing heard since: the first follow-up goes, once', sent() === 1 && mail.out[0].to === 'lena@ortiz.example' && ledger(/^enqfollow:.*:1$/).length === 1, seen());
await follow();
ok('B1a …and not again an hour later', sent() === 1, seen());
for (const [name, make] of [
  ['she wrote to the Inbox from her other address', () => { alsoHome(); push('presence_support_requests', talk(HOME)); }],
  ['she answered, from her other address, in a conversation from before', () => { alsoHome(); const t = talk(HOME, { created_at: day(-90) }); push('presence_support_requests', t); push('presence_support_messages', line(t, HOME, day(-1))); }],
  ['her two records were merged, and she wrote from the one that was kept', () => { push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { deleted_at: day(-3), merged_into: L2, merge_record: { into: L2, kept_email: 'lena@ortiz.example' } }), contact(L2, 'Lena Ortiz', HOME)); push('presence_person_emails', alsoAt('lena@ortiz.example', { contact_id: L2 })); push('presence_support_requests', talk(HOME)); }],
  ['she booked with her other address', () => { alsoHome(); push('presence_appointments', { id: id(35), site_id: STUDIO, customer_name: 'Lena', customer_email: HOME, customer_phone: '', note: '', status: 'confirmed', slot_start: day(3), created_at: day(-1), updated_at: day(-1) }); }],
  ['she sent the form again with her other address', () => { alsoHome(); push('presence_form_submissions', enquiry(id(36), 'Lena O', HOME, { created_at: day(-1) })); }],
  ['she wrote in a project, signed in', () => { push('contacts', { id: id(37), email: 'lena@ortiz.example', auth_user_id: LENA_SIGN_IN }); push('presence_project_messages', { id: id(38), site_id: STUDIO, project_id: id(39), body: 'x', author: LENA_SIGN_IN, author_kind: 'client', audience: 'client', created_at: day(-1), deleted_at: null }); }],
  ['an email from her other address is waiting in Didn’t land', () => { alsoHome(); push('presence_inbound_held', { id: id(40), site_id: STUDIO, from_email: HOME, from_name: '', subject: 'Re', body: 'x', reason: 'sender_auth', status: 'held', created_at: day(-1) }); }],
  ['the studio wrote down a call with her', () => { alsoHome(); push('presence_person_events', { id: id(41), site_id: STUDIO, contact_id: L1, kind: 'call', body: 'x', occurred_at: day(-1), created_at: day(-1), deleted_at: null }); }],
  ['the studio answered an earlier enquiry of hers since', () => { alsoHome(); push('presence_form_submissions', enquiry(id(42), 'Lena Ortiz', HOME, { created_at: day(-60), status: 'replied', fields: { __studio_replies: [{ body: 'x', at: day(-1) }] } })); }],
  ['the studio closed her deal as Not a fit since', () => closedDeal(day(-1))],
  ['she has an open deal', () => { alsoHome(); push('presence_deals', deal(LENA_DEAL, L1)); }],
  ['she is a customer', () => { push('clients', { id: id(43), name: 'Ortiz Dental', email: 'lena@ortiz.example', contact_email: null, deleted_at: null }); push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { client_id: id(43) })); }],
  ['a deal was made from her enquiry', () => push('presence_deals', deal(LENA_DEAL, null, { source_submission_id: EL }))],
  ['the studio took her off its contact list since', () => push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-4), deleted_at: day(-1) }))],
  // sales item 210: an import's Undo lets nobody go, and is told from a hand on the list by the undo itself, not by a day having passed
  ['she came in with an import the day before, and was taken off by hand', () => { push('presence_contact_imports', { id: id(46), site_id: STUDIO, file_name: 'list.csv', started_by: 'owner@studio.example', on_existing: 'skip', created_at: day(-1.6), undone_at: null, undone_by: '' }); push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { came_in: 'import', created_at: day(-1.5), deleted_at: day(-1) })); }],
  ['the studio deleted her as a customer since', () => push('presence_deleted_customers', { id: id(44), studio_site_id: STUDIO, client_id: id(43), name: 'x', email: 'lena@ortiz.example', deleted_at: day(-1), restored_at: null, closed_at: null })],
  // sales item 480: the studio's own note says they're on it, and nobody here is chased about their own test of the form
  ['the studio wrote a note on her enquiry', () => { row('presence_form_submissions', EL).fields = { __studio_note: { body: 'Spoke at the fair. She calls in March.', at: day(-3) } }; }],
  ['it came from the address the studio signs in with', () => from(' Owner@Studio.example ')],
  ['it came from the address on the studio’s website', () => { db.tables.presence_identity[0].email = 'hello@studio.example'; from('hello@studio.example'); }],
  ['it came from somebody who works at the studio', () => { push('presence_agencies', { id: AGENCY, name: 'Pine Studio', home_site_id: STUDIO, created_at: day(-100) }); push('presence_agency_members', { id: id(48), agency_id: AGENCY, email: 'dana@studio.example', user_id: null, role: 'designer', status: 'active', created_at: day(-100) }); from('dana@studio.example'); }],
  ['it came from the studio that looks after this website', () => { push('presence_agency_clients', { agency_id: AGENCY, site_id: STUDIO, status: 'active' }); push('presence_agency_members', { id: id(48), agency_id: AGENCY, email: 'dana@studio.example', user_id: null, role: 'owner', status: 'active', created_at: day(-100) }); from('dana@studio.example'); }],
  ['it came from somebody who has a seat on this website', () => { push('presence_site_members', { id: id(49), site_id: STUDIO, email: 'sam@studio.example', user_id: null, role: 'business_staff', status: 'active', created_at: day(-100) }); from('sam@studio.example'); }],
  ['it was sent from a shared draft of the website', () => { row('presence_form_submissions', EL).source_page = '/draft.html'; }],
]) {
  lena(); make(); await follow();
  ok(`B2 no follow-up when ${name}`, sent() === 0 && ledger(/^enqfollow:/).length === 0, seen());
}
for (const [name, make] of [
  ['somebody else wrote, booked and called', () => { push('presence_support_requests', talk('someone@else.example')); push('presence_appointments', { id: id(35), site_id: STUDIO, customer_name: 'Sam', customer_email: 'someone@else.example', customer_phone: '', note: '', status: 'confirmed', slot_start: day(3), created_at: day(-1), updated_at: day(-1) }); push('presence_project_messages', { id: id(38), site_id: STUDIO, project_id: id(39), body: 'x', author: STRANGER, author_kind: 'client', audience: 'client', created_at: day(-1), deleted_at: null }); }],
  ['the only record of her is the empty contact the app files for whoever writes in', () => push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-4) }))],
  ['the studio closed an old conversation of hers yesterday, and nobody said anything', () => push('presence_support_requests', talk('lena@ortiz.example', { created_at: day(-90), updated_at: day(-1), status: 'closed' }))],
  ['she came in with an import that was undone since', () => { push('presence_contact_imports', { id: id(46), site_id: STUDIO, file_name: 'list.csv', started_by: 'owner@studio.example', on_existing: 'skip', created_at: day(-1.6), undone_at: new Date(Date.parse(day(-1)) - 2000).toISOString(), undone_by: 'owner@studio.example' }); push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { came_in: 'import', created_at: day(-1.5), deleted_at: day(-1) })); }],
  ['she was taken off the list long before she wrote again', () => push('presence_contacts', contact(L1, 'Lena Ortiz', 'lena@ortiz.example', { deleted_at: day(-50) }))],
  ['her deal was closed as Not a fit long before she wrote again', () => closedDeal(day(-29))],
  ['the studio’s note on it was cleared', () => { row('presence_form_submissions', EL).fields = { __studio_note: { body: ' ', at: day(-3) } }; }],
  ['somebody who used to work at the studio wrote', () => { push('presence_agencies', { id: AGENCY, name: 'Pine Studio', home_site_id: STUDIO, created_at: day(-100) }); push('presence_agency_members', { id: id(48), agency_id: AGENCY, email: 'lena@ortiz.example', user_id: null, role: 'designer', status: 'revoked', created_at: day(-100) }); }],
  ['the website has a page of its own called Draft', () => { row('presence_form_submissions', EL).source_page = '/draft/'; }],
]) {
  lena(); make(); await follow();
  ok(`B3 it still goes when ${name}`, sent() === 1 && ledger(/^enqfollow:.*:1$/).length === 1, seen());
}
{
  // a read that fails is never "she didn't answer": each table it asks, failed one at a time
  lena(); alsoHome(); db.log = []; await follow();
  const asked = [...new Set(db.log.filter((c) => c.method === 'GET' && c.url.startsWith('/rest/v1/')).map((c) => c.url.slice('/rest/v1/'.length).split('?')[0]))].filter((t) => !['presence_identity', 'presence_locations', 'suppressed_emails', 'presence_media', 'presence_sites', 'presence_service_links'].includes(t));
  const bad = [];
  for (const t of asked) {
    lena(); alsoHome(); db.fail.add(t); await follow();
    const failed = [sent(), ledger(/^enqfollow:/).length];
    db.fail.clear(); await follow();
    if (failed[0] || failed[1] || sent() !== 1) bad.push(`${t}: ${failed.join('/')} then ${sent()}`);
  }
  ok(`B4 with any of the ${asked.length} tables it asks unreadable nothing goes and nothing is noted, and the next run sends it`, asked.length >= 12 && bad.length === 0, bad.join(' | ') || asked.join(', '));
  // sales item 480: the Inbox promises none of these, and says why. With their addresses unread it shows what it showed before
  const C = await import(`${P}/routes/commercial.ts`), shown = async (more = {}, fail = '') => {
    lena(); Object.assign(row('presence_form_submissions', EL), { created_at: day(-1), ...more });
    if (fail) db.fail.add(fail);
    const r = await quiet(async () => (await C.handleFormInbox({ id: STUDIO, client_id: STUDIO_CLIENT }, {})).json()), f = r?.data?.submissions?.[0]?.followups;
    db.fail.clear();
    return [!!f?.next, f?.held || ''];
  };
  const NOTE = { fields: { __studio_note: { body: 'Called back, wants a quote in March.', at: day(-1) } } }, MINE = { email: 'owner@studio.example' };
  for (const [name, more, fail, want] of [
    ['a stranger', {}, '', [true, '']], ['one with the studio’s own note on it', NOTE, '', [false, 'Follow-ups stopped: you wrote a note on this one.']],
    ['the studio’s own test', MINE, '', [false, 'No follow-ups: this one came from your own address.']],
    ['one sent from a draft', { source_page: '/draft.html' }, '', [false, 'No follow-ups: this one was sent from a draft of the website.']],
    ['the studio’s own test, its addresses unread', MINE, 'presence_site_members', [true, '']],
    ['one with a note that was answered', { ...NOTE, status: 'replied' }, '', [false, '']],
  ]) { const got = await shown(more, fail); ok(`B7 the Inbox: ${name}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got)); }
  // someone wrote under a sign-in nobody here knows, and the sign-in service can't be asked: it may have been her
  lena(); push('presence_support_requests', talk(UNKNOWN)); signIns.down = true; await follow();
  const waited = sent() === 0 && ledger(/^enqfollow:/).length === 0;
  signIns.down = false; await follow();
  ok('B5 a message nobody can place just now holds it until somebody can', waited && sent() === 1, seen());
  lena(); db.fail.add('presence_support_messages');
  const heard = await quiet(() => LC.runLeadFollowups(20));
  ok('B6 …and the 15-minute job hears that a read failed, so a follow-up held for good is noticed', sent() === 0 && sweepIssues({ x: heard }).length === 1, JSON.stringify(heard));
  db.fail.clear();
}

// ═══ C. an email the service refused isn't noted as sent ════════════════════════════════════════
const soon = (more = {}) => start({ presence_proposals: [proposal({ sent_at: day(-24), created_at: day(-25), expires_at: day(6), remind_count: 2, reminded_at: day(-15) })], ...more });
for (const [what, setUp, run, kind, key] of [
  ['the follow-up', () => lena(), async () => quiet(() => LC.runLeadFollowups(20)), 'lead_followup', new RegExp(`^enqfollow:${EL}:1$`)],
  ['the note that a proposal has a week left', () => soon(), papers, 'deal_followup', new RegExp(`^expiry:${id(5)}$`)],
]) {
  setUp(); mail.mode = 'down';
  const first = await run(), tries = mail.tries;
  ok(`C1 ${what}: when the email service is down it isn’t noted as sent`, tries === 1 && ledger(key).length === 0, seen());
  ok(`C2 ${what}: the studio is told it didn’t go, and that it is tried again`, bell().length === 1 && bell()[0].kind === kind && /didn’t send/.test(bell()[0].headline) && /try again/.test(bell()[0].body), JSON.stringify(bell().map(say)));
  ok(`C3 ${what}: the 15-minute job hears that it failed, so it comes back for it`, sweepIssues({ x: first }).length === 1, JSON.stringify(first));
  await run();
  ok(`C4 ${what}: told once, however many tries`, mail.tries === 2 && bell().length === 1, seen());
  mail.mode = 'ok';
  const went = await run();
  ok(`C5 ${what}: the next run sends it, once, and the line goes`, sent() === 1 && ledger(key).length === 1 && bell().length === 0 && sweepIssues({ x: went }).length === 0, seen());
  await run();
  ok(`C6 ${what}: and never again`, sent() === 1, seen());
  setUp(); await Promise.all([run(), run()]);
  ok(`C15 ${what}: two rounds at the same moment send it once`, sent() === 1 && ledger(key).length === 1, seen());

  setUp(); mail.mode = 'bad'; const refused = await run(); await run();
  ok(`C7 ${what}: refused for good (a bad address), it isn’t tried again, and nothing says it was sent`, mail.tries === 1 && ledger(key).length === 1 && !/^(Follow-up \d|Reminder) sent/.test(ledger(key)[0].headline) && !/went out/.test(ledger(key)[0].body), seen());
  ok(`C8 ${what}: …the studio is told once, and the job isn’t called back for it`, bell().length === 1 && /address/.test(bell()[0].body) && !/try again/.test(bell()[0].body) && sweepIssues({ x: refused }).length === 0, JSON.stringify([bell().map(say), refused]));

  setUp(); mail.mode = 'never'; await run(); mail.mode = 'ok'; await run();
  ok(`C9 ${what}: with no answer from the email service it may have gone, so it never goes twice, and its words say so`, mail.tries === 1 && ledger(key).length === 1 && /may have/.test(ledger(key)[0].body), JSON.stringify(ledger(key).map(say)));

  setUp(); push('suppressed_emails', ...['lena@ortiz.example', 'jordan@client.example'].map((email, i) => ({ id: id(50 + i), email, reason: 'opt_out', scope: null, created_at: day(-40) })));
  const stopped = await run(); await run();
  ok(`C10 ${what}: to somebody who unsubscribed nothing goes, nothing says it did, and nobody is troubled`, mail.tries === 0 && ledger(key).length === 1 && !/^(Follow-up \d|Reminder) sent/.test(ledger(key)[0].headline) && bell().length === 0 && sweepIssues({ x: stopped }).length === 0, seen());
}
{
  // sales item 532: the second follow-up is the first one's second. When the first never reached them, no second goes to the same address
  const second = async (mode, more = () => {}) => {
    lena(); more(); mail.mode = mode; await follow();
    const first = mail.tries; mail.mode = 'ok';
    row('presence_form_submissions', EL).created_at = day(-8); for (const n of db.tables.presence_plan_notices) if (n.kind === 'lead_followup') n.created_at = day(-4);
    await follow(); await follow();
    return [first, mail.tries - first];
  };
  eq('C16 a first follow-up that went, or may have, has its second a few days on', [await second('ok'), await second('never')], [[1, 1], [1, 1]]);
  eq('C17 …one their address refused for good has none', await second('bad'), [1, 0]);
  ok('C18 …and the studio still reads that it never reached them, once', bell().length === 1 && /didn’t send/.test(bell()[0].headline), JSON.stringify(bell().map(say)));
  eq('C19 …nor has one to somebody who unsubscribed', await second('ok', () => push('suppressed_emails', { id: id(50), email: 'lena@ortiz.example', reason: 'opt_out', scope: null, created_at: day(-40) })), [0, 0]);
  ok('C20 …and nothing more is written about them', ledger(/^enqfollow:/).length === 1, seen());
}
{
  lena(); mail.mode = 'down'; await follow();
  ok('C11 the enquiry’s own list doesn’t show a follow-up that didn’t go', !(row('presence_form_submissions', EL).fields.__followups || []).length, JSON.stringify(row('presence_form_submissions', EL).fields));
  const up = bell().length === 1, line = bell()[0];
  ok('C13 …it opens that enquiry, and hides no new one from the bell’s count: this one was read days ago', !!line && noticeHrefFor(line) === `/inbox.html#enquiries?sel=lead:${EL}` && freshEnquiries(1, bell()) === 1, line && `${noticeHrefFor(line)} ${freshEnquiries(1, bell())}`);
  await clearLeadFollowup(STUDIO, EL);
  ok('C12 answering the enquiry takes the line down', up && bell().length === 0, seen());
}
{
  // a document that was taken back or answered: its "didn't send" line has nothing left to say
  const S = await import(`${P}/routes/sales.ts`), E = await import(`${P}/routes/estimates.ts`);
  const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'client', userId: id(910), email: 'owner@studio.example', jwt: 'x', requestId: 't' };
  const answer = async (t, doc) => new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ token: await S.signSalesToken({ t, id: doc, site_id: STUDIO, exp: Math.floor(Date.now() / 1000) + 9999 }, S.linkSecret()), decision: 'declined' }) });
  for (const [what, doc, more, end] of [
    ['a proposal you withdrew', id(5), { presence_proposals: [proposal()] }, () => S.handleSalesProposalWithdraw(site, owner, id(5), {})],
    ['an agreement you took back', CON, { presence_contracts: [agreement('sent')] }, () => S.handleSalesContractWithdraw(site, owner, CON, {})],
    ['a proposal they passed on', id(5), { presence_proposals: [proposal()] }, async () => S.handleSalesProposalDecide(await answer('proposal', id(5)), id(5), {})],
    ['an estimate they passed on', id(6), { presence_estimates: [estimate()] }, async () => E.handleEstimateDecide(await answer('estimate', id(6)), id(6), {})],
  ]) {
    start({ presence_plan_notices: [{ id: id(77), site_id: STUDIO, client_id: STUDIO_CLIENT, kind: 'deal_followup', period: `remindfail:${doc}`, status: 'active', headline: 'Reminder didn’t send: x', body: 'x', created_at: day(-1) }], ...more });
    const r = await quiet(end);
    ok(`C14 its line goes with the document: ${what}`, r.status === 200 && !bell().some((n) => n.period === `remindfail:${doc}`), `${r.status} ${JSON.stringify(await r.json().catch(() => null)).slice(0, 200)} ${seen()}`);
  }
}

// ═══ D. somebody who was taken off the contact list ═════════════════════════════════════════════
const off = (more = {}) => Object.assign(row('presence_contacts', JORDAN), { deleted_at: day(-2), ...more });
const back = () => Object.assign(row('presence_contacts', JORDAN), { deleted_at: null });
const told = () => bell().filter((n) => /Jordan Ellis/.test(n.headline + n.body));
{
  start({ presence_invoices: [invoice()] }); off(); await invoices();
  ok('D1 no invoice reminder goes to them, and none is noted as gone', sent() === 0 && ledger(/^invremind:/).length === 0, seen());
  const n = told()[0];
  ok('D2 the studio is told: who, that it stopped, that they still owe it, and both ways on', told().length === 1 && bell().length === 1 && /^Reminders to Jordan Ellis have stopped$/.test(n.headline) && /off your contact list/.test(n.body) && /Website build/.test(n.body) && /still owed/.test(n.body) && /Send it yourself/.test(n.body) && /bring them back/.test(n.body) && /Recently deleted/.test(n.body) && /January 19/.test(n.body), JSON.stringify(bell().map(say)));
  ok('D3 …in plain words, no dash, and never that the reminder went', !!n && !/[—–]/.test(say(n)) && !/no client email|sent/i.test(say(n)), say(n));
  ok('D4 …and the line opens their deal', !!n && noticeHrefFor(n) === `/pipeline.html?deal=${DEAL}`, n && noticeHrefFor(n));
  const home = n ? buildNeedsYou({ nowIso: new Date().toISOString(), today: ymd(0), invoices: [], own: { notices: [{ ...n, href: noticeHrefFor(n), tier: 'needs_you' }], deals: {} }, clients: [] }).filter((r) => /Jordan Ellis/.test(r.name + r.what)) : [];
  ok('D5 …and it is on Home', home.length === 1 && home[0].href === `/pipeline.html?deal=${DEAL}`, JSON.stringify(home));
  at(day(1)); await invoices(); at(day(2)); await invoices();
  ok('D6 told once, however many runs', bell().length === 1 && sent() === 0, seen());
  for (const x of bell()) x.status = 'dismissed'; await invoices();
  ok('D7 …and not again once the studio has put it away', !!n && bell().length === 0, seen());
  back(); await invoices();
  ok('D8 brought back, the reminder goes: what they owe was owed all along', sent() === 1 && mail.out[0].to === 'jordan@client.example', seen());
}
{
  start({ presence_invoices: [invoice()] }); off(); await invoices(); back(); await invoices();
  ok('D9 bringing them back takes the line down', told().length === 0 || !told().some((n) => /have stopped/.test(n.headline)), seen());
  start({ presence_invoices: [invoice()] }); off(); await invoices();
  back(); await invoices(); at(day(1)); off({ deleted_at: day(0.5) }); Object.assign(row('presence_invoices', INV), { due_date: ymd(-1) });
  db.tables.presence_plan_notices = db.tables.presence_plan_notices.filter((n) => !n.period.startsWith('invremind:')); await invoices();
  ok('D10 taken off again later, it is said again', told().filter((n) => /have stopped/.test(n.headline)).length === 1, seen());
  start({ presence_invoices: [invoice()] }); off(); await invoices();
  const up = told().length; Object.assign(row('presence_invoices', INV), { status: 'paid', paid_at: day(0) }); await invoices();
  ok('D11 once nothing waits for them any more the line goes', up === 1 && told().length === 0, seen());
  start({ presence_invoices: [invoice()] }); off(); await invoices();
  db.fail.add('presence_contacts'); await invoices(); db.fail.clear();
  ok('D12 a read that fails takes no line down', told().length === 1, seen());
}
{
  // a failed read of the person is never "removed", nor "no email"
  start({ presence_invoices: [invoice()] }); db.fail.add('presence_contacts'); await invoices();
  ok('D13 when the person can’t be read nothing goes, nothing is noted and nothing is said', sent() === 0 && db.tables.presence_plan_notices.length === 0, seen());
  db.fail.clear(); db.fail.add('presence_deals'); await invoices();
  ok('D14 …the same when their deal can’t be', sent() === 0 && db.tables.presence_plan_notices.length === 0, seen());
  db.fail.clear(); await invoices();
  ok('D15 …and the next run sends it', sent() === 1, seen());
  start({ presence_invoices: [invoice()] }); push('presence_contacts', contact(id(60), 'Jordan Ellis', 'jordan@new.example')); off({ merged_into: id(60) }); await invoices();
  ok('D16 a record merged into another is the same person: it goes to the one that was kept', sent() === 1 && mail.out[0].to === 'jordan@new.example' && told().every((n) => !/have stopped/.test(n.headline)), seen());
  start({ presence_invoices: [invoice()] }); row('presence_contacts', JORDAN).email = ''; await invoices();
  ok('D17 a contact with no email is told as before', sent() === 0 && bell().length === 1 && /no client email/.test(bell()[0].body), seen());
}
{
  // invoices nobody can be written to about don't hold the run's places
  start({ presence_invoices: Array.from({ length: 24 }, (_, i) => invoice({ id: id(100 + i), number: 100 + i, deal_id: i < 23 ? id(200) : DEAL, first_sent_at: day(-21 + i / 100), created_at: day(-21 + i / 100) })) });
  push('presence_deals', deal(id(200), id(201), { title: 'Other work' })); push('presence_contacts', contact(id(201), 'Robin Vale', 'robin@client.example', { deleted_at: day(-2) }));
  await invoices();
  ok('D18 twenty-three invoices of somebody taken off don’t hold back the next customer’s reminder, and are said once', sent() === 1 && mail.out[0].to === 'jordan@client.example' && bell().filter((n) => /Robin Vale/.test(say(n))).length === 1, seen());
}
{
  const fee = { presence_settings: [settings({ late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 })] };
  start({ presence_invoices: [invoice({ due_date: ymd(-10) })], ...fee }); off(); await invoices();
  const n = bell().find((x) => /Late fee/.test(x.headline));
  ok('D19 a late fee your settings add is added, and they aren’t emailed', row('presence_invoices', INV).amount_cents === 122500 && sent() === 0, seen());
  ok('D20 …and its line says they weren’t told, why, and how to tell them', !!n && /off your contact list/.test(n.body) && /wasn’t told/.test(n.body) && /Resend/.test(n.body) && !/no email/.test(n.body), say(n));
  start({ presence_invoices: [invoice({ due_date: ymd(-10) })], ...fee }); db.fail.add('presence_contacts'); await invoices();
  ok('D21 when the person can’t be read the fee waits for the next run, since nobody could be told', row('presence_invoices', INV).amount_cents === 120000 && sent() === 0 && db.tables.presence_plan_notices.length === 0, seen());
  db.fail.clear(); await invoices();
  ok('D22 …which adds it and tells them', row('presence_invoices', INV).amount_cents === 122500 && sent() === 1 && /late fee/i.test(mail.out[0].subject), seen());
}
{
  const part = { title: 'Payment 2 of 3', stripe_url: null, stripe_payment_link_id: null, first_sent_at: null, link_gen: 0, send_on_due: true, due_date: ymd(1), created_at: day(-30) };
  start({ presence_invoices: [invoice(part)] }); off(); await invoices();
  const n = bell()[0];
  ok('D23 a payment part set to go by itself doesn’t go to them, and no pay link is made', sent() === 0 && row('presence_invoices', INV).stripe_url === null, seen());
  ok('D24 …the studio is told, with both ways on', bell().length === 1 && /Payment 2 of 3/.test(n.headline) && /Jordan Ellis/.test(n.body) && /off your contact list/.test(n.body) && /press Send/i.test(n.body) && /bring them back/.test(n.body) && !/[—–]/.test(say(n)), JSON.stringify(bell().map(say)));
  await invoices();
  ok('D25 …once', bell().length === 1, seen());
  back(); await invoices();
  ok('D26 brought back, it goes by itself, and the line comes down', sent() === 1 && row('presence_invoices', INV).stripe_url !== null && bell().length === 0, seen());
  start({ presence_invoices: [invoice(part)] }); off(); await invoices();
  const held = bell().length; Object.assign(row('presence_invoices', INV), { stripe_url: 'https://pay.example/hand', first_sent_at: day(0) }); await invoices();
  ok('D26a sent by hand instead, the line about the part goes too', held === 1 && !bell().some((x) => /didn’t go by itself/.test(x.headline)), seen());
  start({ presence_invoices: [invoice(part)] }); db.fail.add('presence_contacts'); await invoices();
  ok('D27 when the person can’t be read it waits, with nothing said', sent() === 0 && row('presence_invoices', INV).stripe_url === null && db.tables.presence_plan_notices.length === 0, seen());
}
for (const [what, more, key] of [
  ['an agreement', { presence_contracts: [agreement('sent', { sent_at: day(-5), created_at: day(-5) })] }, `remind:${CON}`],
  ['a proposal', { presence_proposals: [proposal()] }, `remind:${id(5)}`],
  ['an estimate', { presence_estimates: [estimate()] }, `remind:${id(6)}`],
  ['a proposal with a week left', { presence_proposals: [proposal({ sent_at: day(-24), created_at: day(-25), expires_at: day(6), remind_count: 2, reminded_at: day(-15) })] }, `expiry:${id(5)}`],
]) {
  start(more); off(); await papers();
  ok(`D28 no reminder about ${what} goes to them, and none is noted as gone`, sent() === 0 && ledger(/^(remind|expiry):/).length === 0, seen());
  ok(`D29 …the studio is told once: ${what}`, told().length === 1 && bell().length === 1 && /have stopped/.test(bell()[0].headline) && /still/.test(bell()[0].body) && !/owe/.test(bell()[0].body), JSON.stringify(bell().map(say)));
  await papers();
  const once = bell().length === 1; back(); await papers();
  ok(`D30 …and brought back, it goes: ${what}`, once && sent() === 1 && ledger(new RegExp(`^${key}$`)).length === 1, seen());
  start(more); db.fail.add('presence_contacts'); await papers();
  ok(`D31 …a failed read of the person waits for the next run: ${what}`, sent() === 0 && db.tables.presence_plan_notices.length === 0, seen());
}
{
  // two of theirs on one deal: one line. A booking of theirs is another thing: they made it, and they hear about it
  start({ presence_invoices: [invoice()], presence_proposals: [proposal()] }); off(); await invoices(); await papers();
  ok('D32 an invoice and a proposal on one deal make one line', bell().length === 1 && sent() === 0, seen());
  start({ presence_appointments: [{ id: id(70), site_id: STUDIO, type_name: 'Call', customer_name: 'Jordan Ellis', customer_email: 'jordan@client.example', customer_phone: '', note: '', status: 'confirmed', slot_start: day(0.9), slot_end: day(0.92), slot_start_local: '2026-12-23 07:36', duration_min: 30, price_cents: null, created_at: day(-10), updated_at: day(-10) }] }); off();
  await quiet(() => LC.runBookingReminders(50));
  ok('D33 a booking’s own reminder still goes', sent() === 1 && mail.out[0].to === 'jordan@client.example', seen());
}
{
  // on the list again under a new record: they wrote through the website, or somebody added them. The deal keeps the old one
  const again = (more = {}) => push('presence_contacts', contact(id(61), 'Jordan Ellis', 'Jordan@Client.example', { created_at: day(-1), ...more }));
  const stopped = () => bell().some((n) => /have stopped|off your contact list/.test(say(n)));
  start({ presence_invoices: [invoice()] }); off(); again(); await invoices();
  ok('D34 on the list again under a new record, the reminder goes, and nobody is told that they stopped', sent() === 1 && mail.out[0].to === 'jordan@client.example' && !stopped(), seen());
  start({ presence_invoices: [invoice()] }); off(); await invoices();
  const up = stopped(); again(); await invoices();
  ok('D35 …and the line that was up comes down', up && sent() === 1 && !stopped(), seen());
  start({ presence_contracts: [agreement('sent', { sent_at: day(-5), created_at: day(-5) })] }); off(); again(); await papers();
  ok('D36 …the same for a document’s reminder', sent() === 1 && !stopped(), seen());
  start({ presence_invoices: [invoice({ title: 'Payment 2 of 3', stripe_url: null, stripe_payment_link_id: null, first_sent_at: null, link_gen: 0, send_on_due: true, due_date: ymd(1), created_at: day(-30) })] }); off(); again(); await invoices();
  ok('D37 …and for a payment part set to go by itself', sent() === 1 && !stopped(), seen());
  start({ presence_invoices: [invoice()] }); off(); again({ site_id: uuid('9') }); await invoices();
  ok('D38 another studio’s contact with that address isn’t on this list', sent() === 0 && stopped(), seen());
  start({ presence_invoices: [invoice()] }); off(); again({ deleted_at: day(-1) }); await invoices();
  ok('D39 nor is a second record that was taken off too', sent() === 0 && stopped(), seen());
  start({ presence_invoices: [invoice()] }); off(); again({ email: 'jordanXellis@client.example' }); row('presence_contacts', JORDAN).email = 'jordan_ellis@client.example'; await invoices();
  ok('D40 nor somebody whose address only looks like it', sent() === 0 && stopped(), seen());
  start({ presence_invoices: [invoice()] }); off(); again(); lost.read = /presence_contacts\?.*ilike/; await invoices();
  ok('D41 when that can’t be read nothing goes and nothing is said', sent() === 0 && db.tables.presence_plan_notices.length === 0, seen());
  lost.read = null; await invoices();
  ok('D42 …and the next run sends it', sent() === 1 && !stopped(), seen());
}

restore();
const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.log('FAILED: ' + results.filter((r) => !r.p).map((r) => r.n).join(' | ')); Deno.exit(1); }
