// ── Sales item 210: Drafts for your OK ──────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/drafts_210_test.mjs
//
// Follow-ups already written, waiting for the studio's yes: an overdue invoice, a proposal about to
// run out, an enquiry that went quiet. This suite is laid out by what must never happen:
//   A  nothing is sent without a press on that one message, and there is no "send all"
//   B  nobody gets the same nudge twice: two presses, two windows, the automatic reminders (the real
//      sweeps are run here, before and after), Remind now, and two drafts for one person
//   C  Send reads the record again first, and says why it stopped
//   D  do-not-send, bounces, archived and deleted customers, disputes and refunds; and who may see it
//   E  a draft states only what the record holds, and a failed read never reads as "nothing to send"
//   F  what it writes on the record, Skip, and Home's one row
// The database, the email service and Stripe are stand-ins that refuse made-up columns, blanks the
// real tables refuse, and hand back only the columns a read names. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const AG = uuid('a'), STUDIO = uuid('1'), STUDIO_CLIENT = uuid('2'), OTHER = uuid('5'), OTHER_CLIENT = uuid('6');
const users = { owner: 'owner', manager: 'account_manager', designer: 'designer', writer: 'content_strategist', developer: 'developer', helper: 'support', reader: 'readonly' };
const uid = (n) => `0000000${n}-0000-4000-8000-000000000000`;
const USERS = Object.fromEntries(Object.keys(users).map((k, i) => [`jwt-${k}`, { id: uid(i + 1), email: `${k}@studio.test` }]));
USERS['jwt-stranger'] = { id: uid(9), email: 'stranger@else.test' };
USERS['jwt-lena'] = { id: uid(8), email: 'Lena@Ortiz.example' };   // has a sign-in, and is nobody's customer
const db = installFakePostgrest({ users: USERS, ownSite: { 'jwt-owner': STUDIO }, notNull: true, columns: true, unique: { presence_plan_notices: [['client_id', 'kind', 'period']], presence_deal_events: [['id']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-drafts');
Deno.env.set('RESEND_INBOUND_DOMAIN', 'in.example');   // where a customer's reply comes back in (routes/inbound_email.ts)
const INBOUND_SECRET = 'whsec_' + btoa('inbound-secret-of-the-drafts-suite');
Deno.env.set('RESEND_INBOUND_SECRET', INBOUND_SECRET);
Deno.env.set('STRIPE_SECRET', 'sk_test_made_up');   // Resend asks whether Stripe is connected; nothing here ever reaches it

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}`);
// the code's own log lines, held back while a call runs (counted, so calls side by side can't leave it muted)
const say = { error: console.error, warn: console.warn, log: console.log }; let muted = 0;
const quiet = async (fn) => { if (!muted++) console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { if (!--muted) Object.assign(console, say); } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// the email service: takes it, refuses it, never answers, or takes it and then answers badly. `before` runs as a send arrives.
const mail = { mode: 'ok', status: 429, out: [], hold: null };   // hold: a promise each send waits on, so another window can act while one is in the air
const asked = [];   // what the sign-in service was asked
const gate = { before: null, slow: null, missing: '', lost: '', url: '', over: false };   // over: the hour's sends are used up. lost: the next write to this table lands, and its answer doesn't
//   // before: runs as each request lands, for another window's write in between
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'resend.test') {
    if (mail.hold) await mail.hold;
    if (mail.mode === 'refused') return jres(mail.status, { name: 'rate_limit_exceeded' });   // it says itself that it didn't take it
    const m = JSON.parse(String(init.body || '{}'));
    mail.out.push({ to: m.to, subject: m.subject, html: String(m.html || ''), text: String(m.text || ''), headers: m.headers || {}, from: String(m.from || ''), reply_to: String(m.reply_to || '') });
    if (mail.mode === 'no_answer') throw new TypeError('connection reset');   // it may have gone: nobody can say
    if (mail.mode === 'bad_answer') return new Response('<html>Bad gateway</html>', { status: mail.status, headers: { 'content-type': 'text/html' } });   // it has it, and its front door says otherwise
    return jres(200, { id: `em_${mail.out.length}` });
  }
  if (u.hostname === 'api.stripe.com') return jres(500, { error: { message: 'no Stripe in this suite' } });
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, !gate.over);
  if (gate.slow && u.pathname.endsWith(gate.slow)) await new Promise((r) => setTimeout(r, 5));
  const method = String(init.method || 'GET').toUpperCase(), table = u.pathname.replace('/rest/v1/', '');
  if (gate.before) gate.before(method, table);
  if (u.pathname.startsWith('/auth/v1/admin/')) asked.push(u.pathname);
  if (gate.missing === 'sign-ins' && u.pathname.startsWith('/auth/v1/admin/')) return jres(500, { message: 'boom' });
  if (gate.missing === 'sign-ins never' && u.pathname.startsWith('/auth/v1/admin/')) return new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal.reason)));
  if (gate.url && method === 'GET' && decodeURIComponent(u.pathname + u.search) === gate.url) return jres(500, { message: 'boom' });   // that one request
  if (gate.missing === table) return jres(404, { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` });
  if (method === 'GET' || method === 'HEAD' || !db.tables[table]) return pg(url, init);
  // The stand-in stamps what is written from a clock of its own. The real tables stamp it with now(), and
  // presence_invoices has no trigger that moves updated_at: only what the code writes does
  const was = new Map(db.tables[table].map((r) => [r, r.updated_at])), wrote = (col) => String(init.body || '').includes(`"${col}"`);
  let r = await pg(url, init); const now = new Date().toISOString();
  if (gate.lost === table && method === 'POST') { gate.lost = ''; r = jres(504, { message: 'upstream request timeout' }); }
  for (const row of db.tables[table] || []) {
    if (!was.has(row)) for (const col of ['created_at', 'updated_at']) { if (!wrote(col)) row[col] = now; }
    else if (row.updated_at !== was.get(row)) row.updated_at = table === 'presence_invoices' && !wrote('updated_at') ? was.get(row) : now;
  }
  return r;
};

const NOW = '2026-11-20T18:00:00Z';   // 10 am on Friday Nov 20 in Burbank
let restore = pinClock(NOW);
const moveTo = (iso) => { restore(); restore = pinClock(iso); };
const day = (n, hour = 18) => new Date(Date.parse(NOW) + n * 86_400_000 + (hour - 18) * 3_600_000).toISOString();   // n days from today
const ymd = (n) => day(n).slice(0, 10);

const P = '../../supabase/functions/presence';
const D = await import(`${P}/routes/drafts.ts`).catch((e) => ({ missing: String(e && e.message || e) }));
const L = await import(`${P}/lib/drafts.ts`);
const LIFE = await import(`${P}/commerce/lifecycle.ts`);
const AGENCY = await import(`${P}/agency/routes.ts`);
const AUTH = await import(`${P}/agency/auth.ts`);
const INV = await import(`${P}/routes/invoice_changes.ts`);
const DOCS = await import(`${P}/routes/documents_list.ts`);
const COM = await import(`${P}/routes/commercial.ts`);

// ── the made-up studio ──
const studio = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const who = (k) => ({ kind: 'client', userId: USERS[`jwt-${k}`].id, email: USERS[`jwt-${k}`].email, jwt: `jwt-${k}`, requestId: 't' });
const owner = who('owner');
const DA = uuid('b'), CA = uuid('c'), IA = uuid('d');   // Ana: a deal, a contact, an overdue invoice
const DB = '11111111-2222-4333-8444-555555555501', CB = '11111111-2222-4333-8444-555555555502', PB = '11111111-2222-4333-8444-555555555503';   // Ben: a proposal running out
const EL = '11111111-2222-4333-8444-555555555504';   // Lena: an enquiry gone quiet
const SITE_A = '11111111-2222-4333-8444-555555555505', CLIENT_A = '11111111-2222-4333-8444-555555555506', CLIENT_B = '11111111-2222-4333-8444-555555555507';
const deal = (id, contact, more = {}) => ({ id, site_id: STUDIO, contact_id: contact, title: 'Website', stage: 'contract', source: 'website', source_submission_id: null, converted_client_id: null, converted_site_id: null, created_at: day(-60), updated_at: day(-60), deleted_at: null, ...more });
const contact = (id, name, email, more = {}) => ({ id, site_id: STUDIO, name, email, phone: '', company: '', client_id: null, deleted_at: null, created_at: day(-60), updated_at: day(-60), ...more });
const invoice = (id, dealId, more = {}) => ({ id, site_id: STUDIO, deal_id: dealId, customer_client_id: null, customer_site_id: null, title: 'Homepage design', description: '', amount_cents: 65000, currency: 'usd', purpose: 'service', status: 'open',
  stripe_url: `https://pay.example/${id.slice(0, 4)}`, stripe_payment_link_id: 'plink_1', due_date: ymd(-12), number: 42, created_at: day(-19), updated_at: day(-19), first_sent_at: day(-19), processing_since: null, payment_for: null, paid_at: null,
  late_fee_cents: 0, late_fee_waived_at: null, client_says_paid: null, refunded_cents: 0, dispute_status: null, link_gen: 0, lines: null, deleted_at: null, recurring_id: null, send_on_due: false, ...more });
const proposal = (id, dealId, more = {}) => ({ id, site_id: STUDIO, deal_id: dealId, title: 'Website refresh', line_items: [{ label: 'Website', qty: 1, unit_cents: 480000 }], subtotal_cents: 480000, currency: 'usd', status: 'sent', version: 1, page: null,
  sent_at: day(-25), expires_at: day(5), first_viewed_at: day(-24), decided_at: null, reminded_at: null, remind_count: 0, created_at: day(-26), updated_at: day(-25), deleted_at: null, ...more });
const enquiry = (id, name, email, more = {}) => ({ id, site_id: STUDIO, form_kind: 'contact', name, email, phone: '', message: 'Do you redo dental sites? We would like online booking too.', source_page: '/contact', status: 'read', spam: false, fields: {}, created_at: day(-6), ...more });
const agreement = (dealId, status, more = {}) => ({ id: crypto.randomUUID(), site_id: STUDIO, deal_id: dealId, title: 'Agreement', body: 'x', status, version: 1, sent_at: day(-19), signed_at: status === 'signed' ? day(-1) : null, created_at: day(-20), updated_at: day(-19), deleted_at: null, ...more });
const CLIENT_L = '77777777-0000-4000-8000-0000000000c1';
/** The studio's link to a customer (customers.ts studioLinks): active while they are one, ended when it deletes them. */
const link = (customer, status = 'active', more = {}) => ({ id: crypto.randomUUID(), agency_site_id: STUDIO, project_id: crypto.randomUUID(), customer_client_id: customer, customer_site_id: null, deal_id: null, status, created_at: day(-100), updated_at: day(-100), ...more });
/** A customer invited to their portal: the address they sign in with is on the customer record alone (invites write clients.email). */
const signsInAs = (email, status = 'active', more = {}) => { db.tables.clients.push({ id: CLIENT_L, name: 'Ortiz Dental', email, contact_email: null, deleted_at: null, ...more }); db.tables.presence_service_links.push(link(CLIENT_L, status)); };
const signedInNote = (signIn, more = {}) => ({ id: crypto.randomUUID(), site_id: STUDIO, project_id: null, client_id: null, requester: signIn, requester_kind: 'client', subject: 'x', body: 'x', status: 'open', created_at: day(-1), updated_at: day(-1), deleted_at: null, ...more });
const held = (from, at) => ({ id: crypto.randomUUID(), site_id: STUDIO, from_email: from.toLowerCase(), from_name: '', subject: 'Re: your message', body: 'x', reason: 'sender_auth', status: 'held', created_at: at });
// Lena's other address. The studio says whose it is by letting it in from Didn't land, or by merging two records (contacts_more.ts)
const HOME = 'lena@home.example', CL = '11111111-2222-4333-8444-555555555511', CL2 = '11111111-2222-4333-8444-555555555512', CL3 = '11111111-2222-4333-8444-555555555513';
const alsoAt = (email, whose) => ({ id: crypto.randomUUID(), site_id: STUDIO, email: email.toLowerCase(), contact_id: null, client_id: null, added_by: 'owner@studio.test', created_at: day(-1), ...whose });
const letIn = () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_person_emails.push(alsoAt(HOME, { contact_id: CL })); };
// a merge files the address it drops, and says so on the record it sets aside; before sales item 357 it did neither
const merged = (into = {}, kept = true) => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { deleted_at: day(-2), merged_into: CL2, merge_record: { into: CL2, ...(kept ? { kept_email: 'lena@ortiz.example' } : {}) } }), contact(CL2, 'Lena Ortiz', HOME, into)); if (kept) db.tables.presence_person_emails.push(alsoAt('lena@ortiz.example', { contact_id: CL2 })); };
const mergedTwice = (into = {}) => { merged({ deleted_at: day(-2), merged_into: CL3 }, false); db.tables.presence_contacts.push(contact(CL3, 'Lena Ortiz', 'lena@third.example', into)); };
// taken off the contact list, which leaves their deals and their customer where they are; and the empty contact the app files
// by itself for whoever writes in (lib/lead_contact.ts), so having one with their address says nothing of who they are
const aside = (id, email, n, more = {}) => db.tables.presence_contacts.push(contact(id, 'Lena Ortiz', email, { deleted_at: day(-n), ...more }));
/** An import of contacts, and when it was undone: the undo is noted first, and the people go in the seconds after (contacts_more.ts). */
const undoneImport = (at) => db.tables.presence_contact_imports.push({ id: crypto.randomUUID(), site_id: STUDIO, file_name: 'list.csv', started_by: 'owner@studio.test', on_existing: 'skip', created_at: day(-1.5), undone_at: at && new Date(Date.parse(at) - 2000).toISOString(), undone_by: at ? 'owner@studio.test' : '' });
const filed = () => db.tables.presence_contacts.push(contact(CL3, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-6) }));
const wroteFrom = (email) => db.tables.presence_support_requests.push(signedInNote(email));   // an email that landed is kept under its address
// a conversation in the Inbox from before she wrote, moved on yesterday, and what was said in it since: by her, or by the studio
const talk = (requester, lines = [], more = {}) => { const r = signedInNote(requester, { created_at: day(-90), ...more }); db.tables.presence_support_requests.push(r); for (const [author, at] of lines) db.tables.presence_support_messages.push({ id: crypto.randomUUID(), site_id: STUDIO, request_id: r.id, body: 'x', author, author_kind: 'client', created_at: at, deleted_at: null }); };
/** A call, an email or a meeting written down on a deal. */
const logged = (dealId, kind, at, more = {}) => ({ id: crypto.randomUUID(), deal_id: dealId, site_id: STUDIO, kind: 'note', actor: 'x', actor_kind: 'client', created_at: at, detail: { activity_kind: kind, body: 'x', occurred_at: at, ...more } });
/** Someone with a place on a customer's account: the row holds their sign-in and their address. */
const seat = (signIn, email, site_id = SITE_A) => ({ id: crypto.randomUUID(), site_id, email, user_id: signIn, role: 'client_reviewer', status: 'active', created_at: day(-100), updated_at: day(-100) });
const deletedCustomer = (client_id, email, n) => ({ id: crypto.randomUUID(), studio_site_id: STUDIO, client_id, name: 'x', email, deleted_at: day(-n), restored_at: null, closed_at: null });
const notice = (period, at, more = {}) => ({ id: crypto.randomUUID(), site_id: STUDIO, client_id: STUDIO_CLIENT, kind: 'deal_followup', period, headline: 'x', body: 'x', status: 'dismissed', created_at: at, updated_at: at, ...more });
const world = (more = {}) => ({
  presence_sites: [studio, { id: OTHER, client_id: OTHER_CLIENT, status: 'live', edition: 'presence' }, { id: SITE_A, client_id: CLIENT_A, status: 'live', edition: 'presence' }],
  clients: [{ id: STUDIO_CLIENT, name: 'Pine Studio', email: 'owner@studio.test', deleted_at: null }, { id: CLIENT_A, name: 'Ana Ruiz', email: 'ana@juniper.example', deleted_at: null }],
  presence_agencies: [{ id: AG, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: STUDIO }],
  presence_agency_members: Object.entries(users).map(([k, role], i) => ({ id: uid(i + 1).replace('-0000-4000', '-1111-4000'), agency_id: AG, user_id: USERS[`jwt-${k}`].id, email: `${k}@studio.test`, role, status: 'active', created_at: day(-200), last_seen_at: NOW, agency: { id: AG, name: 'Pine Studio', status: 'active', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: STUDIO } })),
  presence_agency_clients: [],
  presence_service_links: [],
  presence_identity: [{ site_id: STUDIO, business_name: 'Pine Studio' }],
  presence_locations: [{ id: uuid('7'), site_id: STUDIO, timezone: 'America/Los_Angeles', address_line1: '1 Pine St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', created_at: day(-300) }],
  presence_settings: [{ site_id: STUDIO, invoice_reminders: false, invoice_remind_after_days: 2, invoice_overdue_repeat: false, quote_expiry_reminders: false, enquiry_followups: false, late_fee_mode: 'off', late_fee_value: 0, late_fee_days: 7 }],
  presence_deals: [deal(DA, CA), deal(DB, CB, { stage: 'proposal' })],
  presence_contacts: [contact(CA, 'Ana Ruiz', 'ana@juniper.example'), contact(CB, 'Ben Cole', 'ben@cole.example')],
  presence_invoices: [invoice(IA, DA)],
  presence_proposals: [proposal(PB, DB)],
  presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example')],
  presence_plan_notices: [notice(`remind:${PB}`, day(-22))],   // the always-on "Still there for you" went out three days after it was sent
  presence_money_returns: [], presence_deleted_customers: [], presence_needs_snoozes: [], suppressed_emails: [], presence_appointments: [], presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_site_members: [], contacts: [], presence_deal_events: [], presence_person_events: [], presence_contracts: [], presence_inbound_held: [], presence_person_emails: [], presence_estimates: [], presence_contact_imports: [], presence_customer_endings: [],
  ...more,
});
// a studio with no name anywhere, neither in Settings nor on its account
const NAMELESS = { presence_identity: [{ site_id: STUDIO, business_name: '' }], clients: [{ id: STUDIO_CLIENT, name: '', email: 'owner@studio.test', deleted_at: null }, { id: CLIENT_A, name: 'Ana Ruiz', email: 'ana@juniper.example', deleted_at: null }] };
const start = (more = {}, at = NOW) => { moveTo(at); AGENCY.forgetKeptNeeds(); AUTH.forgetAgencyMembers(); mail.mode = 'ok'; mail.status = 429; mail.out = []; mail.hold = null; gate.slow = null; gate.before = null; gate.missing = ''; gate.lost = ''; gate.url = ''; gate.over = false; db.reset(world(more)); db.honourSelect = true; };
const call = async (method, route, body, as = owner, site = studio) => {
  if (!D.handleDrafts) return { status: 0, data: null, error: 'the route is not built' };
  const req = new Request('https://x.test' + route, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const r = await quiet(() => D.handleDrafts(req, route, as.jwt, site, as, {}));
  if (method !== 'GET') AGENCY.forgetKeptNeeds();   // as the router does after any write it answers (index.ts)
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const shown = new Map();   // the address and the subject each card showed, which the page sends back with the press
const list = async (as, site) => { const r = await call('GET', '/sales/drafts', undefined, as, site); for (const d of r.data?.drafts || []) shown.set(d.key, [d.to.email, d.subject]); return r; };
const send = (key, body, as, [to, subject] = shown.get(key) || []) => call('POST', '/sales/drafts/send', { key, body, to, subject }, as);
const of = (r, kind) => (r.data?.drafts || []).find((d) => d.kind === kind) || null;
const left = (r, kind) => (r.data?.left_out || []).find((d) => d.kind === kind) || null;
const press = async (kind, as) => { const d = of(await list(as), kind); return d ? await send(d.key, d.body, as) : { status: -1, error: 'no draft to press' }; };
const settings = (patch) => Object.assign(db.tables.presence_settings[0], patch);
const rowIn = (table, id) => db.tables[table].find((r) => r.id === id);
/** The app's own automatic reminders, run now with every switch on. How many emails went. */
const sweeps = async () => {
  settings({ invoice_reminders: true, invoice_overdue_repeat: true, quote_expiry_reminders: true, enquiry_followups: true, enquiry_followup_1_days: 3, enquiry_followup_2_days: 7 });
  const before = mail.out.length;
  await quiet(async () => { await LIFE.runInvoiceReminders(20, Date.now()); await LIFE.runSalesDocReminders(20); await LIFE.runEnquiryFollowups(20); });
  return mail.out.slice(before).map((m) => `${m.to}: ${m.subject}`);
};

// Home: its one row, and Skip, which is its own Snooze
const member = { agency_id: AG, member_id: uid(1), email: 'owner@studio.test', role: 'owner', agency_name: 'Pine Studio', seat_limit: 10, client_limit: 25, plan: 'studio', branding: {}, home_site_id: STUDIO };
const agency = async (method, route, body, m = member, p = owner) => { const r = await quiet(() => AGENCY.handleAgency(new Request('https://x.test' + route, { method, headers: { 'x-dds-user-jwt': p.jwt }, ...(body ? { body: JSON.stringify(body) } : {}) }), route.split('?')[0], method, m, p, {})); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const home = async (role = 'owner', k = 'owner') => { const r = await agency('GET', `/agency/needs-you?today=${ymd(0)}&tzo=480`, null, { ...member, role }, who(k)); return { ...r, row: (r.data?.items || r.data?.rows || []).filter((x) => x.kind === 'drafts') }; };
const homeRow = async () => (await home()).row[0] || null;

ok('the route is there', !!D.handleDrafts, D.missing || '');

// ═══ 0. the three drafts, as the studio reads them ═══
start();
{
  const r = await list();
  eq('three drafts are waiting: the proposal, the invoice, the enquiry', (r.data?.drafts || []).map((d) => `${d.kind} ${d.to.email}`), ['proposal ben@cole.example', 'invoice ana@juniper.example', 'enquiry lena@ortiz.example']);
  ok('each says who it is to, why it is here today, and the whole message', (r.data?.drafts || []).length === 3 && r.data.drafts.every((d) => d.to.name && d.to.email && d.why.length > 10 && d.subject && d.body.length > 60 && d.href));
  ok('nothing failed, and the list says so', JSON.stringify(r.data?.failed) === '[]');
  ok('the invoice links to its deal’s Billing, the enquiry opens in the Inbox', of(r, 'invoice')?.href === `/crm.html?deal=${DA}&tab=billing` && of(r, 'enquiry')?.href === `/inbox.html#enquiries?sel=lead:${EL}`);
}

// ═══ A. nothing without a press on that one message ═══
start();
{
  await list();
  const changed = () => db.log.filter((c) => c.method !== 'GET' && c.method !== 'HEAD' && !c.url.includes('/rpc/') && !c.url.includes('presence_agency_members')).map((c) => `${c.method} ${c.url}`);
  ok('A1 opening the list sends nothing and writes nothing', D.handleDrafts && mail.out.length === 0 && changed().length === 0, changed().join(' | '));
  const all = await list();
  const keys = (all.data?.drafts || []).map((d) => d.key), words = of(all, 'invoice')?.body || 'x';
  for (const [name, body] of [
    ['a list of keys', { key: keys, body: words }], ['every key in one string', { key: keys.join(','), body: words }], ['"all"', { key: 'all', body: words }],
    ['a star', { key: '*', body: words }], ['keys instead of key', { keys, body: words }], ['no key', { body: words }], ['a kind with no record', { key: 'draft:invoice:', body: words }],
  ]) { const r = await call('POST', '/sales/drafts/send', body); ok(`A2 ${name} sends nothing`, r.status === 400 && mail.out.length === 0, `${r.status} ${mail.out.length}`); }
  for (const body of ['', '   \n ', null, 42, ['x']]) { const r = await send(keys[0], body); ok(`A3 no words (${JSON.stringify(body)}) sends nothing`, r.status === 422 && mail.out.length === 0, `${r.status}`); }
  const long = await send(keys[0], 'x'.repeat(4001));
  ok('A4 more than 4,000 characters is refused, nothing sent', long.status === 422 && mail.out.length === 0);
  ok('A5 only a press reaches Send: a GET is refused', (await call('GET', '/sales/drafts/send')).status === 405 && mail.out.length === 0);
  const one = await send(of(all, 'invoice')?.key, words);
  ok('A6 one press sends one email, to that one person', one.status === 200 && mail.out.length === 1 && mail.out[0].to === 'ana@juniper.example', JSON.stringify([one.status, mail.out.map((m) => m.to)]));
  eq('A7 …and the others still wait', (await list()).data?.drafts.map((d) => d.kind), ['proposal', 'enquiry']);
}
start();
{
  const d = of(await list(), 'invoice');
  await send(d?.key, `Hello Ana,\n\nMy own words <b>here</b> & now.`);
  ok('A8 the words sent are the words in the box, as text', mail.out[0]?.html.includes('My own words &lt;b&gt;here&lt;/b&gt; &amp; now.') && !mail.out[0].html.includes('still open on our side'));
  ok('A9 the pay button is the invoice’s own link and amount', mail.out[0]?.html.includes('href="https://pay.example/dddd"') && /Pay \$650\.00 securely/.test(mail.out[0].html));
}
// 60 an hour, so a page gone wrong can't write to everyone
start();
{
  const d = of(await list(), 'invoice'); gate.over = true;
  const s = await send(d?.key, d?.body); gate.over = false;
  ok('A13 past the hour’s limit nothing goes, it says so, and no mark is left', s.status === 429 && /a lot of messages in an hour/.test(s.message || '') && mail.out.length === 0 && !db.tables.presence_plan_notices.some((n) => /Drafts for your OK/.test(n.body)) && !!of(await list(), 'invoice'), JSON.stringify([s.status, s.message]));
}

// what the card shows is what goes: the person, the subject, every line of the words, and the button
for (const [kind, form] of [['invoice', ''], ['proposal', ''], ['enquiry', 'contact'], ['enquiry', 'quote'], ['enquiry', 'booking']]) {
  start(form ? { presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { form_kind: form })] } : {});
  const d = of(await list(), kind), s = await send(d?.key, d?.body), m = mail.out[0];
  const missing = String(d?.body || 'none').split('\n').filter((line) => line && !m?.text.includes(line));
  ok(`A10 ${kind}${form ? ` (${form})` : ''}: the person, subject, words and button on the card are what goes`, s.status === 200 && m?.to === d.to.email && m.subject === d.subject && !missing.length && (!d.button || m.text.includes(d.button)), JSON.stringify([s.status, d?.subject, m?.subject, missing]));
}

// ═══ B. nobody gets the same nudge twice ═══
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const d = of(await list(), kind);
  const first = await send(d?.key, d?.body), second = await send(d?.key, d?.body);
  ok(`B1 ${kind}: a second press sends nothing more, and says why`, first.status === 200 && second.status === 409 && !!second.message && mail.out.length === 1, JSON.stringify([first.status, second.status, second.message, mail.out.length]));
  start();
  const e = of(await list(), kind);
  gate.slow = '/presence_plan_notices';
  const both = await Promise.all([send(e?.key, e?.body), send(e?.key, e?.body), send(e?.key, e?.body)]);
  gate.slow = null;
  ok(`B2 ${kind}: three windows at the same moment send one email`, mail.out.length === 1 && both.filter((r) => r.status === 200).length === 1 && both.filter((r) => r.status === 409).length === 2, JSON.stringify([both.map((r) => r.status), mail.out.length]));
}
// the automatic reminders, still to go: no draft, and the list says it is covered
for (const [kind, patch, words] of [
  ['invoice', { invoice_reminders: true }, /automatic reminders cover/],
  ['proposal', { quote_expiry_reminders: true }, /automatic reminder covers/],
  ['enquiry', { enquiry_followups: true }, /automatic follow-up goes by itself/],
]) {
  start(); settings(patch);
  const r = await list();
  ok(`B3 ${kind}: with its automatic reminder still to go there is no draft, and the list says so`, !of(r, kind) && words.test(left(r, kind)?.why || ''), JSON.stringify(left(r, kind)));
  start();
  const d = of(await list(), kind);
  settings(patch);   // switched on while the list was open
  const s = await send(d?.key, d?.body);
  ok(`B4 ${kind}: switched on while the list was open, Send stops and says so`, s.status === 409 && words.test(s.message || '') && mail.out.length === 0, JSON.stringify([s.status, s.message]));
}
// …and the ones that went: the real sweeps first, then the list
start();
{
  const went = await sweeps();
  ok('B5 the automatic reminders send their three (so this check means something)', went.length === 3, went.join(' | '));
  const r = await list();
  eq('B6 …and then none of the three is drafted', (r.data?.drafts || []).map((d) => d.kind), []);
}
// …and one that went before its switch was turned off still counts
for (const [kind, row, words] of [
  ['invoice', notice(`invremind:${IA}:after`, day(-3), { status: 'active' }), /went on November 17/],
  ['proposal', notice(`expiry:${PB}`, day(-1)), /^Your automatic reminder about it ran on November 19\.$/],
  ['enquiry', notice(`enqfollow:${EL}:1`, day(-2), { kind: 'lead_followup' }), /^Your automatic follow-up went on November 18\.$/],
]) {
  start({ presence_plan_notices: [notice(`remind:${PB}`, day(-22)), row], ...(kind === 'enquiry' ? { presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { fields: { __followups: [{ n: 1, at: day(-2) }] } })] } : {}) });
  const r = await list();
  ok(`B6a ${kind}: one the recipe sent before it was switched off isn’t sent again as a draft`, r.status === 200 && !of(r, kind) && words.test(left(r, kind)?.why || ''), JSON.stringify(left(r, kind)));
}
// …and one that didn’t go. Its own line says what became of it (sales items 416 and 417): one the email service may take later has no line
// left, so with its switch off it is drafted; one it never takes didn’t reach them; and one it gave no answer about may have gone
for (const [kind, name, period, anas] of [
  ['proposal', 'Your automatic reminder about it', `expiry:${PB}`, { presence_deals: [deal(DA, CA), deal(DB, CA, { stage: 'proposal' })] }],
  ['enquiry', 'Your automatic follow-up', `enqfollow:${EL}:1`, { presence_form_submissions: [enquiry(EL, 'Ana Ruiz', 'ana@juniper.example')] }],
]) {
  const why = (r, k = kind) => left(r, k)?.why || '';
  /** The app's own run, its switches turned off after it, and the list: then the same line beside an invoice of the same person's. */
  const after = async (mode, status) => {
    start(); mail.mode = mode; mail.status = status; await sweeps(); const out = mail.out.length; mail.mode = 'ok';
    settings({ invoice_reminders: false, invoice_overdue_repeat: false, quote_expiry_reminders: false, enquiry_followups: false });
    const r = await list(), line = db.tables.presence_plan_notices.find((n) => n.period === period);
    start({ ...anas, presence_plan_notices: [notice(`remind:${PB}`, day(-22)), ...(line ? [line] : [])] });
    return { out, line: line?.headline || '', drafted: !!of(r, kind), why: why(r), beside: why(await list(), 'invoice') };
  };
  const later = await after('refused', 429), never = await after('refused', 422), maybe = await after('no_answer', 429), ELSE = /an email from you about something else/;
  ok(`B37 ${kind}: an automatic one the email service didn’t take just now isn’t said to have gone, there or beside the same person’s invoice, and is drafted`, later.out === 0 && !later.line && later.drafted && !ELSE.test(later.beside), JSON.stringify(later));
  ok(`B37 ${kind}: …one refused for good didn’t reach them, and keeps nothing else from them`, never.out === 0 && !never.drafted && never.why === `${name} didn’t reach them on November 20, so write to them yourself.` && !ELSE.test(never.beside), JSON.stringify(never));
  ok(`B37 ${kind}: …and one it gave no clear answer about may have gone, there and beside the invoice`, !maybe.drafted && maybe.why === `${name} may have gone on November 20. We don’t have a clear answer from the email service.` && /^They may have had an email from you about something else on November 20\./.test(maybe.beside), JSON.stringify(maybe));
}
{
  // the app's always-on note, the same: its line says "Reminder sent" whether or not the email went
  start({ presence_plan_notices: [notice(`remind:${PB}`, day(-1), { headline: 'Reminder sent — Website refresh' })], presence_deals: [deal(DA, CA), deal(DB, CA, { stage: 'proposal' })], presence_proposals: [proposal(PB, DB, { sent_at: day(-10) })] });
  const r = await list();
  ok('B37a …and nor is the always-on note about a proposal', /^Your automatic reminder about it ran on November 19\. The next can go from November 22\.$/.test(left(r, 'proposal')?.why || '') && /^They may have had an email from you about something else on November 19\./.test(left(r, 'invoice')?.why || ''), JSON.stringify([left(r, 'proposal')?.why, left(r, 'invoice')?.why]));
  // one sent by hand is a sure one, whatever ran beside it
  start({ presence_plan_notices: [notice(`remind:${PB}`, day(-22)), notice(`expiry:${PB}`, day(-2))], presence_deals: [deal(DA, CA), deal(DB, CA, { stage: 'proposal' })], presence_proposals: [proposal(PB, DB, { remind_count: 1, reminded_at: day(-1) })] });
  const h = left(await list(), 'invoice')?.why || '';
  ok('B37b …while a reminder sent by hand since is said as one that went', /^They had an email from you about something else on November 19\./.test(h), h);
  // and one drafted here that went is a sure one too, though its marks stand where the automatic ones would
  start({ presence_deals: [deal(DA, CA, { stage: 'lost' }), deal(DB, CB, { stage: 'proposal' })], presence_form_submissions: [enquiry(EL, 'Ana Ruiz', 'ana@juniper.example')], presence_invoices: [invoice(IA, DA, { due_date: ymd(-1) })] });
  const went = await press('enquiry'); moveTo(day(1)); const next = left(await list(), 'invoice')?.why || '';
  ok('B37c …as is a follow-up from this list that went', went.status === 200 && /^They had an email from you about something else on November 20\./.test(next), JSON.stringify([went.status, went.message, next]));
  // a proposal that ran out the day after its note went is off the list, and the note still counts
  start({ presence_deals: [deal(DA, CA), deal(DB, CA, { stage: 'proposal' })], presence_proposals: [proposal(PB, DB, { expires_at: day(1) })] });
  const note = await press('proposal'); moveTo(day(1, 20)); const later = left(await list(), 'invoice')?.why || '';
  ok('B37d …and a note about a proposal that has run out since', note.status === 200 && /^They had an email from you about something else on November 20\. This can go from November 22\./.test(later), JSON.stringify([note.status, note.message, later]));
  // the last day an enquiry can be drafted is its 60th. The day after, it's too old to draft, and its email still counts
  start({ presence_deals: [deal(DA, CA, { stage: 'lost', created_at: day(-200), updated_at: day(-100) }), deal(DB, CB, { stage: 'proposal' })], presence_form_submissions: [enquiry(EL, 'Ana Ruiz', 'ana@juniper.example', { created_at: day(-60, 9), status: 'replied', fields: { __studio_replies: [{ body: 'x', at: day(-10) }] } })], presence_invoices: [invoice(IA, DA, { due_date: ymd(-1) })] });
  const old = await press('enquiry'); moveTo(day(1)); const after = left(await list(), 'invoice')?.why || '';
  ok('B37e …and one about an enquiry on the last day it could go', old.status === 200 && /^They had an email from you about something else on November 20\./.test(after), JSON.stringify([old.status, old.message || old.error, after]));
}
// the other way round: a draft sent, then every switch turned on
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const s = await press(kind);
  const to = mail.out[0]?.to;
  const went = [...(await sweeps())];
  for (const n of [1, 2, 3, 6]) { moveTo(day(n)); went.push(...(await sweeps())); }
  ok(`B7 ${kind}: once a draft went, the automatic one for the same thing never goes on top of it`, s.status === 200 && !!to && went.filter((m) => m.startsWith(to + ':')).length === 0, JSON.stringify([s.status, went]));
}
// the automatic one goes in the moment between Send's own look at the record and its mark
for (const [kind, row] of [['invoice', () => notice(`invremind:${IA}:after`, NOW, { status: 'active' })], ['proposal', () => notice(`expiry:${PB}`, NOW)]]) {
  start();
  const d = of(await list(), kind);
  gate.before = (method, table) => { if (method === 'POST' && table === 'presence_plan_notices') { gate.before = null; db.tables.presence_plan_notices.push(row()); } };
  const s = await send(d?.key, d?.body);
  ok(`B7a ${kind}: the automatic reminder went a moment before, so Send stops and leaves no mark of its own`, s.status === 409 && s.error === 'already_sent' && mail.out.length === 0 && !db.tables.presence_plan_notices.some((n) => /Drafts for your OK/.test(n.body)), JSON.stringify([s.status, s.error, mail.out.length, db.tables.presence_plan_notices.map((n) => n.period)]));
}
// sent, but the email service never answered: it may have gone, so nothing automatic goes on top of it either
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const d = of(await list(), kind);
  mail.mode = 'no_answer'; const s = await send(d?.key, d?.body); mail.mode = 'ok';
  const went = [];
  for (const n of [0, 1, 2, 3, 6]) { moveTo(day(n)); went.push(...(await sweeps())); }
  ok(`B25 ${kind}: one that may have gone is never followed by the automatic one`, s.error === 'may_have_gone' && !went.some((m) => m.startsWith(`${d?.to.email}:`)), JSON.stringify([s.error, went]));
}
// an invoice two days late, then the reminders switched on at seven days: by their count it is still at "due today"
{
  const soon = { presence_invoices: [invoice(IA, DA, { due_date: ymd(-2) })] }, late7 = async () => { settings({ invoice_remind_after_days: 7 }); return (await sweeps()).filter((m) => m.startsWith('ana@')); };
  start(soon);
  const alone = await late7();
  start(soon);
  const s = await press('invoice'), went = await late7();
  ok('B26 switched on at a later day, the recipe doesn’t say "due today" about an invoice just chased', alone.length === 1 && s.status === 200 && went.length === 0, JSON.stringify([alone, s.status, went]));
}
// the mark was written and its answer lost: nothing goes, and nobody is counted as written to
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const d = of(await list(), kind);
  gate.lost = 'presence_plan_notices';
  const s = await send(d?.key, d?.body), sentThen = mail.out.length, again = await press(kind);
  // sales item 478: the mark's own number says it is this press's, so the press goes on (it used to be taken back, for a second press)
  ok(`B27 ${kind}: a mark whose answer was lost is found again, so this press sends it, once`, s.status === 200 && sentThen === 1 && again.status === -1 && mail.out.length === 1, JSON.stringify([s.status, s.error, sentThen, again.status, again.error]));
}
// …and only its own: a mark another press wrote a moment before, under the same key, is that press's proof that it went
for (const [kind, table, period] of [['invoice', 'deal_followup', `invremind:${IA}:now:2026-11-20`], ['proposal', 'deal_followup', `expiry:${PB}`], ['enquiry', 'lead_followup', `enqfollow:${EL}:hand`]]) {
  start();
  const d = of(await list(), kind); let theirs = null;
  gate.lost = 'presence_plan_notices';
  gate.before = (m, t) => { if (!theirs && m === 'POST' && t === 'presence_plan_notices') db.tables.presence_plan_notices.push(theirs = { id: uuid('7'), site_id: STUDIO, client_id: STUDIO_CLIENT, kind: table, period, status: 'dismissed', headline: 'Reminder sent', body: 'Sent from Drafts for your OK, press 1.', created_at: NOW }); };
  const s = await send(d?.key, d?.body); gate.before = null;
  ok(`B29 ${kind}: another press’s mark is never taken off, even when this one’s answer was lost`, !!theirs && s.status === 409 && s.error === 'already_sent' && mail.out.length === 0 && db.tables.presence_plan_notices.includes(theirs), JSON.stringify([s.status, s.error, db.tables.presence_plan_notices.map((n) => n.period)]));
}
{
  start();
  const d = of(await list(), 'proposal'), theirs = { remind_count: 2, reminded_at: day(0, 19) };
  mail.mode = 'refused';
  gate.before = (m, t) => { if (m === 'DELETE' && t === 'presence_plan_notices') Object.assign(rowIn('presence_proposals', PB), theirs); };
  const s = await send(d?.key, d?.body), row = rowIn('presence_proposals', PB); gate.before = null; mail.mode = 'ok';
  ok('B30 a reminder sent from the Documents page while ours was being undone keeps its count and its time', s.status === 502 && row.remind_count === theirs.remind_count && row.reminded_at === theirs.reminded_at, JSON.stringify([s.error, row.remind_count, row.reminded_at]));
}
// the marks themselves: each on a key the automatic reminders or Remind now already use, and nothing personal in one
{
  const form = { invoice: new RegExp(`^invremind:${IA}:(now:2026-11-20|due|after)$`), proposal: new RegExp(`^expiry:${PB}$`), enquiry: new RegExp(`^enqfollow:${EL}:(hand|1|2)$`) }, count = { invoice: 3, proposal: 1, enquiry: 3 };
  for (const kind of ['invoice', 'proposal', 'enquiry']) {
    start();
    const was = new Set(db.tables.presence_plan_notices), s = await press(kind), made = db.tables.presence_plan_notices.filter((n) => !was.has(n));
    ok(`B28 ${kind}: its marks are on the keys the automatic reminders ask, once each, and hold no name, address or words`, s.status === 200 && made.length === count[kind] && new Set(made.map((n) => n.period)).size === made.length && made.every((n) => form[kind].test(n.period) && n.status === 'dismissed' && !/Ana|Ben|Lena|@|\$|Hi /.test(`${n.headline} ${n.body}`)), JSON.stringify([s.status, made.map((n) => [n.period, n.headline, n.body])]));
  }
}
// reminded by hand elsewhere: the draft goes with it
start();
{
  const r1 = await quiet(() => INV.handleInvoiceRemindNow(new Request('https://x.test/', { method: 'POST' }), studio, owner, IA, {}));
  const r = await list();
  ok('B8 Remind now on the invoice takes its draft away for a week', r1.status === 200 && !of(r, 'invoice') && /went on November 20/.test(left(r, 'invoice')?.why || ''), JSON.stringify([r1.status, left(r, 'invoice')]));
  moveTo(day(7));
  ok('B9 …and a week later it may be asked again, once more', !!of(await list(), 'invoice'));
  const r2 = await quiet(() => DOCS.handleDocumentRemind(new Request('https://x.test/', { method: 'POST', body: JSON.stringify({ kind: 'proposal', id: PB }) }), studio, owner, {}));
  start();
  await quiet(() => DOCS.handleDocumentRemind(new Request('https://x.test/', { method: 'POST', body: JSON.stringify({ kind: 'proposal', id: PB }) }), studio, owner, {}));
  ok('B10 Remind on the Documents page takes the proposal’s draft away', !of(await list(), 'proposal') && r2.status !== 500);
}
start();
{
  const d = of(await list(), 'invoice');
  const { handleSalesInvoiceSend } = await import(`${P}/routes/sales.ts`);
  const again = await quiet(() => handleSalesInvoiceSend(new Request('https://x.test/', { method: 'POST' }), studio, owner, IA, {}));
  const sentOnce = mail.out.length, r = await list(), s = await send(d?.key, d?.body);
  ok('B10a Resend on the invoice leaves only the row’s own time, and that is enough to hold the draft for a week', again.status === 200 && sentOnce === 1 && !of(r, 'invoice') && /sent again or changed on November 20\. A reminder can go from November 27/.test(left(r, 'invoice')?.why || '') && s.status === 409 && mail.out.length === 1, JSON.stringify([again.status, sentOnce, left(r, 'invoice'), s.status, s.message]));
}
start();
{
  await press('proposal');
  const p = rowIn('presence_proposals', PB);
  ok('B11 the Documents page counts the draft as a reminder, so its own Remind waits a week', p.remind_count === 1 && p.reminded_at === new Date().toISOString());
}
// a late fee email is about to go by itself: it names the invoice and changes its link
start({ presence_settings: [{ site_id: STUDIO, invoice_reminders: false, invoice_remind_after_days: 2, invoice_overdue_repeat: false, quote_expiry_reminders: false, enquiry_followups: false, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 13 }] });
{
  const r = await list();
  ok('B12 the day before a late fee’s own email, the invoice isn’t drafted, and the list says so', !of(r, 'invoice') && /late fee/i.test(left(r, 'invoice')?.why || ''), JSON.stringify(left(r, 'invoice')));
  // sales item 468: it went out eight days after its due date, so its fee is nine days off, not tomorrow
  db.tables.presence_invoices = [invoice(IA, DA, { first_sent_at: day(-4), updated_at: day(-4) })];
  const q = await list();
  ok('B12a …but one that went out after its due date is: its fee counts from the day it went', !!of(q, 'invoice'), JSON.stringify(left(q, 'invoice')));
  // …and one whose due date was moved, four days ago, to a day that had passed: its days count from the change
  db.tables.presence_invoices = [invoice(IA, DA)];
  db.tables.presence_deal_events = [{ id: crypto.randomUUID(), site_id: STUDIO, deal_id: DA, kind: 'invoice_changed', from_stage: '', to_stage: '', actor: '', actor_kind: '', created_at: day(-4), detail: { invoice_id: IA, changes: [{ field: 'due_date', from: null, to: 'x' }] } }];
  const m = await list();
  ok('B12b …and one whose due date was moved to a passed day four days ago is: its fee counts from the change', !!of(m, 'invoice'), JSON.stringify(left(m, 'invoice')));
}
start({ presence_plan_notices: [notice(`remind:${PB}`, day(-22)), notice(`invremind:${IA}:latefee`, day(-3), { status: 'active' })] });
ok('B13 three days after a late fee’s email, the invoice isn’t drafted', !of(await list(), 'invoice'));
// one person, two things
const ANA2 = { presence_deals: [deal(DA, CA), deal(DB, CA, { stage: 'proposal' })] };   // Ben's proposal is now Ana's
start(ANA2);
{
  const r = await list();
  const anas = (r.data?.drafts || []).filter((d) => d.to.email === 'ana@juniper.example');
  ok('B14 one person with two things due gets one message at a time', anas.length === 1 && anas[0].kind === 'proposal' && /One at a time/.test(left(r, 'invoice')?.why || ''), JSON.stringify([anas.map((a) => a.kind), left(r, 'invoice')]));
  await press('proposal');
  const after = await list();
  ok('B15 …and the other waits two days after the first went', !of(after, 'invoice') && /something else/.test(left(after, 'invoice')?.why || ''), JSON.stringify(left(after, 'invoice')));
  moveTo(day(2));
  ok('B16 …then it is offered', !!of(await list(), 'invoice'));
}
start({ ...ANA2, presence_contacts: [contact(CA, 'Ana Ruiz', 'Ana@Juniper.Example'), contact(CB, 'Ana Ruiz', 'ana@juniper.example ')], presence_deals: [deal(DA, CA), deal(DB, CB, { stage: 'proposal' })] });
eq('B17 the same address in other capitals is the same person', (await list()).data?.drafts.map((d) => d.kind), ['proposal', 'enquiry']);
// the email service: refused is undone, silence is not
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const d = of(await list(), kind);
  mail.mode = 'refused';
  const s = await send(d?.key, d?.body);
  mail.mode = 'ok';
  const again = await press(kind);
  ok(`B18 ${kind}: one the email service refused isn’t used up: it says nothing went, and can go again`, s.status === 502 && /[Nn]othing/.test(s.message || '') && again.status === 200 && mail.out.length === 1, JSON.stringify([s.status, s.message, again.status, mail.out.length]));
  start();
  const e = of(await list(), kind);
  mail.mode = 'no_answer';
  const m = await send(e?.key, e?.body);
  mail.mode = 'ok';
  const more = await press(kind);
  ok(`B19 ${kind}: one that got no answer may have gone, so it says so and is never offered again`, m.status === 502 && /may have gone/.test(m.message || '') && more.status === -1 && mail.out.length === 1, JSON.stringify([m.status, m.message, more.status, mail.out.length]));
  // the email service has it, and its front door answers 502 or 504, or it fell over just after: nobody can say, so it is treated the same
  for (const status of [500, 502, 503, 504]) {
    start();
    const g = of(await list(), kind);
    mail.mode = 'bad_answer'; mail.status = status;
    const bad = await send(g?.key, g?.body); mail.mode = 'ok';
    const next = await press(kind), who = `${g?.to.email}:`, went = [];
    for (const n of [0, 1, 2, 3, 6]) { moveTo(day(n)); went.push(...(await sweeps())); }
    ok(`B39 ${kind}: the email service took it and answered ${status}: it says it may have gone, and no press and no automatic one sends a second`, bad.error === 'may_have_gone' && next.status === -1 && !went.some((x) => x.startsWith(who)) && mail.out.filter((x) => x.to === g?.to.email).length === 1, JSON.stringify([bad.status, bad.error, next.status, mail.out.filter((x) => x.to === g?.to.email).length]));
  }
  // …and one it says it wouldn't take surely didn't go
  for (const status of [401, 403, 422]) {
    start();
    const g = of(await list(), kind);
    mail.mode = 'refused'; mail.status = status;
    const no = await send(g?.key, g?.body); mail.mode = 'ok';
    const next = await press(kind);
    ok(`B40 ${kind}: refused with ${status}, it says nothing went, and can go again`, no.error === 'not_sent' && next.status === 200 && mail.out.length === 1, JSON.stringify([no.status, no.error, next.status, mail.out.length]));
  }
}
// the words say no more than is known: the service may have answered, only not clearly
{
  start(); const d = of(await list(), 'invoice'); mail.mode = 'bad_answer'; mail.status = 502;
  const s = await send(d?.key, d?.body); mail.mode = 'ok';
  const kept = db.tables.presence_deal_events.find((e) => e.deal_id === DA)?.detail || {}, why = left(await list(), 'invoice')?.why || '';
  ok('B41 a bad answer is never called no answer: not on the card, nor on the deal, nor on the list after', s.message === 'We didn’t get a clear answer from the email service, so this may have gone. To be safe, it’s off this list now. Look for a reply before you write to them.'
    && kept.unsure === true && /\(The email service gave no clear answer, so this one may not have arrived\.\)$/.test(kept.body || '') && /may have gone on November 20\. We don’t have a clear answer from the email service\./.test(why), JSON.stringify([s.message, kept.body, why]));
}
// …and a long one says so on the deal, too: the sentence was at its end, and the deal keeps 2,000 characters
{
  start(); const d = of(await list(), 'invoice'), long = 'A line about the invoice. '.repeat(120).trim(); mail.mode = 'bad_answer'; mail.status = 502;
  await send(d?.key, long); mail.mode = 'ok';
  const kept = db.tables.presence_deal_events.find((e) => e.deal_id === DA)?.detail || {};
  ok('B41 a long one that may have gone still ends with that sentence on the deal, inside what the deal keeps', long.length > 2000 && kept.unsure === true && String(kept.body).startsWith(`${d?.subject}\n\nA line about the invoice.`)
    && /\(The email service gave no clear answer, so this one may not have arrived\.\)$/.test(kept.body) && kept.body.length <= 2000, JSON.stringify([long.length, String(kept.body).length, String(kept.body).slice(-90)]));
  start(); const e = of(await list(), 'invoice'); await send(e?.key, long);
  const went = db.tables.presence_deal_events.find((x) => x.deal_id === DA)?.detail || {};
  ok('B41 …and one that surely went keeps its 2,000 characters, with nothing about arriving', went.unsure === undefined && went.body.length === 2000 && !/arrived/.test(went.body), JSON.stringify([went.body?.length, String(went.body).slice(-60)]));
}
// two windows, one press each, and the email service refuses: neither may be told that it went
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const d = of(await list(), kind);
  mail.mode = 'refused'; gate.slow = '/presence_plan_notices';
  const two = await Promise.all([send(d?.key, d?.body), send(d?.key, d?.body)]);
  gate.slow = null; mail.mode = 'ok';
  const said = two.map((r) => String(r.message)).join(' | ');
  ok(`B31 ${kind}: two windows press and the email service refuses: neither is told it went, and it can still go`, two.every((r) => r.status >= 400 && r.message) && mail.out.length === 0 && !/just went|reminder about it went|had this follow-up/i.test(said) && !!of(await list(), kind), said);
  // …and while one is still in the air, the list and another window say no more than that
  start();
  const e = of(await list(), kind); let land;
  mail.hold = new Promise((r) => { land = r; });
  const first = send(e?.key, e?.body);
  for (let i = 0; i < 400 && !db.tables.presence_plan_notices.some((n) => /Drafts for your OK/.test(n.body)); i++) await new Promise((r) => setTimeout(r, 1));
  const meanwhile = left(await list(), kind)?.why || '', second = await send(e?.key, e?.body);
  mail.mode = 'refused'; land(); const f = await first; mail.hold = null; mail.mode = 'ok';
  ok(`B32 ${kind}: while one is in the air, the list and a second window say it may have gone, never that it went`, /may have gone/.test(meanwhile) && second.status === 409 && /may have gone/.test(second.message || '') && f.error === 'not_sent' && !!of(await list(), kind), JSON.stringify([meanwhile, second.message, f.error]));
}
// A reply from the Inbox that may have gone is kept on the enquiry as that (sales item 422). It isn’t chased the next day as if nobody had
// answered, and once it is quiet the card says that it may not have arrived
{
  const at = (d, more) => ({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { status: 'new', fields: { __studio_replies: [{ body: 'Yes, we can.', at: day(d), ...more }] } })] });
  start(at(-1, { unsure: true })); const soon = await list();
  start(at(-6, { unsure: true })); const quietNow = of(await list(), 'enquiry');
  start(at(-6, {})); const sure = of(await list(), 'enquiry');
  ok('B33a a reply that may have gone holds the follow-up back like one that went, and the card says it may not have arrived', soon.status === 200 && !of(soon, 'enquiry') && quietNow?.why === 'You replied November 14, if it arrived. Nothing back in your Inbox since.' && /we wanted to make sure it reached you/.test(quietNow.body) && sure?.why === 'You replied November 14. Nothing back in your Inbox since.', JSON.stringify([soon.status, of(soon, 'enquiry')?.why, quietNow?.why, sure?.why]));
}
// one that got no answer is said as that, wherever the list speaks of it; one that went is said as gone
for (const [kind, went, may] of [['invoice', /A reminder about it went on November 20\./, /A reminder about it may have gone on November 20\./], ['proposal', /had this follow-up already, on November 20/, /This may have gone to them on November 20/], ['enquiry', null, /This may have gone to them on November 20/]]) {
  start(); await press(kind);
  const sure = left(await list(), kind)?.why || '';
  start(); mail.mode = 'no_answer'; await press(kind); mail.mode = 'ok';
  const maybe = left(await list(), kind)?.why || '';
  ok(`B33 ${kind}: one the email service took is said to have gone, one it never answered only that it may have`, (went ? went.test(sure) : sure === '') && may.test(maybe) && !/ went |had this follow-up/.test(maybe), JSON.stringify([sure, maybe]));
}
{
  start(); mail.mode = 'no_answer'; await press('invoice'); mail.mode = 'ok'; moveTo(day(7));
  const may = of(await list(), 'invoice')?.why || '';
  start(); await press('invoice'); moveTo(day(7));
  const sure = of(await list(), 'invoice')?.why || '';
  ok('B34 a week later the next one says so too', /Last reminder November 20, if it arrived\./.test(may) && /Last reminder November 20\./.test(sure), JSON.stringify([may, sure]));
  start(); await press('enquiry'); moveTo(day(9));   // quiet again, nine days on
  const had = left(await list(), 'enquiry')?.why || '';
  ok('B34a an enquiry’s follow-up that went is still said to have gone, days later', /^They’ve had this follow-up already, on November 20\./.test(had), had);
  const both = { presence_deals: [deal(DA, CA), deal(DB, CA, { stage: 'proposal' })] };   // Ana has the overdue invoice and the proposal
  start(both); mail.mode = 'no_answer'; await press('proposal'); mail.mode = 'ok'; const m = left(await list(), 'invoice')?.why || '';
  start(both); await press('proposal'); const w = left(await list(), 'invoice')?.why || '';
  ok('B35 …and so does the other thing waiting for the same person', /may have had an email from you about something else on November 20/.test(m) && /^They had an email from you about something else on November 20/.test(w), JSON.stringify([m, w]));
  // …and beside the invoice on the same deal, whose history holds that email
  const one = { presence_deals: [deal(DA, CA)], presence_proposals: [proposal(PB, DA)] };
  start(one); mail.mode = 'no_answer'; await press('proposal'); mail.mode = 'ok'; moveTo(day(2)); const m2 = of(await list(), 'invoice')?.why || '';
  start(one); await press('proposal'); moveTo(day(2)); const w2 = of(await list(), 'invoice')?.why || '';
  ok('B38 …and so does a card on the same deal', / You emailed them November 20, if it arrived\.$/.test(m2) && / You emailed them November 20\.$/.test(w2), JSON.stringify([m2, w2]));
  start();
  const d = of(await list(), 'invoice'); gate.before = (me, t) => { if (me === 'PATCH' && t === 'presence_plan_notices') db.failMethod.set(t, me); };
  const s = await send(d?.key, d?.body); gate.before = null; db.failMethod.clear();
  ok('B36 it went, and noting so failed: still sent once, and never offered again', s.status === 200 && mail.out.length === 1 && !of(await list(), 'invoice') && /may have gone/.test(left(await list(), 'invoice')?.why || ''), JSON.stringify([s.status, left(await list(), 'invoice')]));
}
// a mark that can't be written means nothing is sent
for (const kind of ['invoice', 'proposal', 'enquiry']) {
  start();
  const d = of(await list(), kind);
  db.failMethod.set('presence_plan_notices', 'POST');
  const s = await send(d?.key, d?.body);
  ok(`B20 ${kind}: when the send-once mark can’t be written, nothing goes`, s.status === 502 && mail.out.length === 0, JSON.stringify([s.status, mail.out.length]));
}
start();
{
  const d = of(await list(), 'proposal');
  db.failMethod.set('presence_proposals', 'PATCH');
  const s = await send(d?.key, d?.body);
  db.failMethod.clear();
  ok('B21 a proposal whose own reminder count can’t be written sends nothing, and gives the mark back', s.status === 502 && mail.out.length === 0 && !db.tables.presence_plan_notices.some((n) => n.period === `expiry:${PB}`) && !!of(await list(), 'proposal'), JSON.stringify([s.status, mail.out.length]));
}
// the email service said no, and then the database won't take the marks back off
for (const [kind, table, method, nth] of [['invoice', 'presence_plan_notices', 'DELETE', 1], ['proposal', 'presence_plan_notices', 'DELETE', 1], ['proposal', 'presence_proposals', 'PATCH', 2], ['enquiry', 'presence_plan_notices', 'DELETE', 1]]) for (const lasting of [false, true]) {
  start();
  const d = of(await list(), kind), before = JSON.stringify([db.tables.presence_plan_notices.map((n) => n.period), rowIn('presence_proposals', PB).remind_count, rowIn('presence_proposals', PB).reminded_at]); let n = 0;
  mail.mode = 'refused';
  gate.before = (m, t) => { if (m === method && t === table) { n++; if (n === nth) db.failMethod.set(table, method); else if (n > nth && !lasting) db.failMethod.delete(table); } };
  const s = await send(d?.key, d?.body);
  gate.before = null; db.failMethod.clear();
  const now = JSON.stringify([db.tables.presence_plan_notices.map((x) => x.period), rowIn('presence_proposals', PB).remind_count, rowIn('presence_proposals', PB).reminded_at]);
  if (!lasting) ok(`B23 ${kind}: refused by the email service, and one hiccup taking back ${table === 'presence_proposals' ? 'the count' : 'the mark'}: it’s tried again, and really nothing changed`, n > nth && s.error === 'not_sent' && now === before, JSON.stringify([n, s.error, before, now]));
  else ok(`B24 ${kind}: …and when ${table === 'presence_proposals' ? 'the count' : 'the mark'} won’t come off, it says so and never that nothing changed`, s.error === 'stopped' && /didn’t go out/.test(s.message || '') && /gone from this list/.test(s.message || '') && !/nothing changed/i.test(s.message || ''), JSON.stringify([s.error, s.message]));
}

start();
{
  // someone presses Remind on the Documents page between this press's check and its email
  const d = of(await list(), 'proposal');
  let once = false;
  gate.before = (method, table) => { if (!once && method === 'PATCH' && table === 'presence_proposals') { once = true; Object.assign(rowIn('presence_proposals', PB), { remind_count: 1, reminded_at: NOW }); } };
  const s = await send(d?.key, d?.body);
  ok('B22 Remind pressed on the Documents page at the same moment: one of the two goes, never both', once && s.status === 409 && mail.out.length === 0 && rowIn('presence_proposals', PB).remind_count === 1 && !db.tables.presence_plan_notices.some((n) => n.period === `expiry:${PB}`), JSON.stringify([once, s.status, s.message, mail.out.length]));
}

// ═══ C. Send reads the record again first ═══
const stops = [
  ['invoice', 'paid', () => Object.assign(rowIn('presence_invoices', IA), { status: 'paid', paid_at: NOW }), /has been paid/],
  ['invoice', 'voided', () => Object.assign(rowIn('presence_invoices', IA), { status: 'void' }), /was voided/],
  ['invoice', 'deleted', () => Object.assign(rowIn('presence_invoices', IA), { deleted_at: NOW }), /isn’t here any more/],
  ['invoice', 'one nobody ever sent', () => Object.assign(rowIn('presence_invoices', IA), { first_sent_at: null }), /hasn’t gone to them yet/],
  ['invoice', 'being paid', () => Object.assign(rowIn('presence_invoices', IA), { processing_since: NOW }), /on its way/],
  ['invoice', 'said to be paid', () => Object.assign(rowIn('presence_invoices', IA), { client_says_paid: { at: NOW } }), /say they’ve paid/],
  ['invoice', 'given a later date', () => Object.assign(rowIn('presence_invoices', IA), { due_date: ymd(9) }), /isn’t late/],
  ['invoice', 'changed by hand', () => Object.assign(rowIn('presence_invoices', IA), { amount_cents: 40000, updated_at: NOW }), /sent again or changed on November 20/],
  ['invoice', 'without a pay link', () => Object.assign(rowIn('presence_invoices', IA), { stripe_url: null }), /no pay link/],
  ['proposal', 'accepted', () => Object.assign(rowIn('presence_proposals', PB), { status: 'accepted', decided_at: NOW }), /accepted this proposal/],
  ['proposal', 'declined', () => Object.assign(rowIn('presence_proposals', PB), { status: 'declined', decided_at: NOW }), /said no/],
  ['proposal', 'withdrawn', () => Object.assign(rowIn('presence_proposals', PB), { status: 'withdrawn' }), /isn’t out with them/],
  ['proposal', 'run out', () => moveTo(day(6)), /has run out/],
  ['proposal', 'replaced by a newer one', () => db.tables.presence_proposals.push(proposal(uuid('8'), DB, { sent_at: day(-1), created_at: day(-1), expires_at: day(29) })), /newer proposal/],
  ['proposal', 'on a deal marked Won, with this proposal still out', () => Object.assign(rowIn('presence_deals', DB), { stage: 'won' }), /marked Won/],
  ['invoice', 'a deposit whose agreement isn’t signed yet', () => { const k = agreement(DA, 'sent'); Object.assign(rowIn('presence_invoices', IA), { purpose: 'deposit', mint_key: `agreement-deposit:${k.id}` }); db.tables.presence_contracts.push(k); }, /haven’t signed/],
  ['enquiry', 'they wrote, and it’s held in Didn’t land', () => db.tables.presence_inbound_held.push(held('Lena@Ortiz.example', day(-1))), /in touch again/],
  ['enquiry', 'they wrote while signed in', () => db.tables.presence_support_requests.push(signedInNote(uid(8))), /in touch again/],
  ['enquiry', 'they wrote in their portal, a customer by the address on their account', () => { db.tables.clients.push({ id: CLIENT_L, name: 'Ortiz Bakery', email: 'office@ortiz.example', contact_email: 'Lena@Ortiz.example', deleted_at: null }); db.tables.presence_support_requests.push(signedInNote(uid(7), { client_id: CLIENT_L })); }, /in touch again/],
  ['enquiry', 'they wrote in the portal of a customer they work for', () => { db.tables.presence_site_members.push(seat(uid(8), 'Lena@Ortiz.example')); db.tables.presence_support_requests.push(signedInNote(uid(8), { client_id: CLIENT_A })); }, /in touch again/],
  ['enquiry', 'they wrote in that customer’s project', () => { db.tables.presence_site_members.push(seat(uid(8), 'Lena@Ortiz.example')); db.tables.presence_project_messages.push({ id: uuid('8'), site_id: STUDIO, project_id: uuid('9'), audience: 'client', body: 'x', author: uid(8), author_kind: 'client', created_at: day(-1), deleted_at: null }); }, /in touch again/],
  ['enquiry', 'they wrote in a conversation from before', () => talk('Lena@ortiz.example', [['Lena@ortiz.example', day(-1)]]), /in touch again/],
  ['enquiry', 'they wrote in one, and moving it on failed', () => talk('Lena@ortiz.example', [['Lena@ortiz.example', day(-1)]], { updated_at: day(-90) }), /in touch again/],
  ['enquiry', 'they wrote in one kept under their sign-in, known from the account it opens', () => { db.tables.contacts.push({ id: uuid('8'), name: 'Lena', email: 'lena@ortiz.example', auth_user_id: uuid('9') }); talk(uuid('9'), [[uuid('9'), day(-1)]]); }, /in touch again/],
  ['enquiry', 'the studio answered in a conversation from before', () => talk('Lena@ortiz.example', [[owner.userId, day(-2)]]), /You were in touch with them on November 18/],
  ['enquiry', 'the studio answered another message of theirs', () => db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-8), status: 'replied', fields: { __studio_replies: [{ body: 'Yes', at: day(-1) }] } })), /You were in touch with them on November 19/],
  ['enquiry', 'the studio answered a message from another address of theirs, sent long before', () => { letIn(); db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Lena Ortiz', HOME, { created_at: day(-200), status: 'replied', fields: { __studio_replies: [{ body: 'Yes', at: day(-1) }] } })); }, /You were in touch with them on November 19/],
  ['enquiry', 'they answered from another address, let in for them', () => { letIn(); wroteFrom(HOME); }, /in touch again/],
  ['enquiry', 'they answered from another address of theirs, and it’s held in Didn’t land', () => { letIn(); db.tables.presence_inbound_held.push(held(HOME, day(-1))); }, /in touch again/],
  ['enquiry', 'they wrote again from another address of theirs', () => { letIn(); db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Lena Ortiz', 'Lena@Home.example', { created_at: day(-1), status: 'new' })); }, /in touch again/],
  ['enquiry', 'they booked from another address of theirs', () => { letIn(); db.tables.presence_appointments.push({ id: uuid('8'), site_id: STUDIO, customer_email: HOME, customer_phone: '', note: '', status: 'confirmed', slot_start: day(3), slot_end: day(3, 19), created_at: day(-1) }); }, /made a booking/],
  ['enquiry', 'they answered from the address on their record, having written from another', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', HOME)); db.tables.presence_person_emails.push(alsoAt('lena@ortiz.example', { contact_id: CL })); wroteFrom(HOME); }, /in touch again/],
  ['enquiry', 'their record was merged into another, and they answered from that one’s address', () => { merged(); wroteFrom(HOME); }, /in touch again/],
  ['enquiry', 'the same, merged before the app kept the old address', () => { merged({}, false); wroteFrom(HOME); }, /in touch again/],
  ['enquiry', 'their record was merged twice, the first time before the app kept the old address, and they answered from the last one’s', () => {
    // the first merge says who by itself; the second filed the address it dropped, and the file leads on
    db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { deleted_at: day(-3), merged_into: CL2, merge_record: { into: CL2 } }), contact(CL2, 'Lena Ortiz', HOME, { deleted_at: day(-2), merged_into: CL3, merge_record: { into: CL3, kept_email: HOME } }), contact(CL3, 'Lena Ortiz', 'lena@third.example'));
    db.tables.presence_person_emails.push(alsoAt(HOME, { contact_id: CL3 })); wroteFrom('lena@third.example'); }, /in touch again/],
  ['enquiry', 'two records were merged into theirs, one after the other, and they answered from the first one’s address', () => {
    db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', HOME, { deleted_at: day(-3), merged_into: CL2, merge_record: { into: CL2 } }), contact(CL2, 'Lena Ortiz', 'lena@third.example', { deleted_at: day(-2), merged_into: CL3, merge_record: { into: CL3, kept_email: 'lena@third.example' } }), contact(CL3, 'Lena Ortiz', 'lena@ortiz.example'));
    db.tables.presence_person_emails.push(alsoAt('lena@third.example', { contact_id: CL3 })); wroteFrom(HOME); }, /in touch again/],
  ['enquiry', 'they answered from a third address, kept on the record theirs was merged into', () => { merged(); db.tables.presence_person_emails.push(alsoAt('lena@third.example', { contact_id: CL2 })); wroteFrom('lena@third.example'); }, /in touch again/],
  ['enquiry', 'merged twice before the app kept old addresses, and they answered from the last one’s', () => { mergedTwice(); wroteFrom('lena@third.example'); }, /in touch again/],
  ['enquiry', 'merged twice, in the end into the record of a customer', () => mergedTwice({ client_id: CLIENT_A }), /deal or a customer record/],
  ['enquiry', 'merged twice, and the last record deleted', () => mergedTwice({ deleted_at: day(-1) }), /was deleted/],
  ['enquiry', 'another record was merged into theirs before the app kept old addresses, and they answered from that one’s', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example'), contact(CL2, 'L. Ortiz', HOME, { deleted_at: day(-20), merged_into: CL })); wroteFrom(HOME); }, /in touch again/],
  ['enquiry', 'two others were merged one after the other into theirs before the app kept old addresses, and they answered from the first', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example'), contact(CL2, 'L. Ortiz', HOME, { deleted_at: day(-40), merged_into: CL }), contact(CL3, 'L', 'lena@third.example', { deleted_at: day(-50), merged_into: CL2 })); wroteFrom('lena@third.example'); }, /in touch again/],
  ['enquiry', 'their deal was closed as Not a fit', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost' })); db.tables.presence_deal_events.push({ id: uuid('9'), deal_id: uuid('8'), site_id: STUDIO, kind: 'stage_change', actor: 'x', actor_kind: 'client', created_at: day(-1), from_stage: 'proposal', to_stage: 'lost', detail: {} }); }, /^Their deal was closed as Not a fit since they wrote\. Nothing was sent\.$/],
  ['enquiry', 'their address was let in for a customer the studio then deleted', () => { db.tables.presence_person_emails.push(alsoAt('lena@ortiz.example', { client_id: CLIENT_A })); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'ana@juniper.example', 1)); }, /was deleted/],
  ['enquiry', 'merged into the record of someone with a deal', () => { merged(); db.tables.presence_deals.push(deal(uuid('8'), CL2, { stage: 'lead' })); }, /deal or a customer record/],
  ['enquiry', 'merged into the record of a customer', () => merged({ client_id: CLIENT_A }), /deal or a customer record/],
  ['enquiry', 'merged into a record the studio then deleted', () => merged({ deleted_at: day(-1) }), /was deleted/],
  ['enquiry', 'merged into a record that has been erased since', () => { merged(); db.tables.presence_contacts = db.tables.presence_contacts.filter((c) => c.id !== CL2); }, /was deleted/],
  ['enquiry', 'phoned, and the call logged on the record theirs was merged into', () => { merged(); db.tables.presence_person_events.push({ id: uuid('9'), site_id: STUDIO, contact_id: CL2, client_id: null, kind: 'call', body: 'Spoke', subject: '', occurred_at: day(-2), created_at: day(-2), deleted_at: null, via: 'log', actor: 'x', actor_kind: 'client' }); }, /in touch with them on November 18/],
  ['enquiry', 'their address let in for a customer', () => db.tables.presence_person_emails.push(alsoAt('lena@ortiz.example', { client_id: CLIENT_A })), /deal or a customer record/],
  ['proposal', 'on a deal closed as Not a fit', () => Object.assign(rowIn('presence_deals', DB), { stage: 'lost' }), /Not a fit/],
  ['enquiry', 'answered in the Inbox', () => Object.assign(rowIn('presence_form_submissions', EL), { status: 'replied', fields: { __studio_replies: [{ body: 'Hello', at: NOW }] } }), /You replied to them on November 20/],
  ['enquiry', 'marked Replied', () => Object.assign(rowIn('presence_form_submissions', EL), { status: 'replied' }), /marked Replied/],
  ['enquiry', 'written again', () => db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Lena Ortiz', 'LENA@ortiz.example', { created_at: day(-1), status: 'new' })), /in touch again/],
  ['enquiry', 'answered by them', () => db.tables.presence_support_requests.push({ id: uuid('8'), site_id: STUDIO, project_id: null, client_id: null, subject: 'Re', body: 'x', status: 'open', requester: 'Lena@ortiz.example', created_at: day(-1), updated_at: day(-1), deleted_at: null }), /in touch again/],
  ['enquiry', 'booked', () => db.tables.presence_appointments.push({ id: uuid('8'), site_id: STUDIO, customer_email: 'lena@ortiz.example', customer_phone: '', note: '', status: 'confirmed', slot_start: day(3), slot_end: day(3, 19), created_at: day(-1) }), /made a booking/],
  ['enquiry', 'made into a deal', () => db.tables.presence_deals.push(deal(uuid('8'), null, { source_submission_id: EL, stage: 'lead' })), /This enquiry is a deal now/],
  ['enquiry', 'made into a deal that was then closed as Not a fit', () => db.tables.presence_deals.push(deal(uuid('8'), null, { source_submission_id: EL, stage: 'lost' })), /This enquiry is a deal now/],
  ['enquiry', 'the studio emailed them from the deal of theirs that was lost long before', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost', created_at: day(-400) })); db.tables.presence_deal_events.push(logged(uuid('8'), 'email', day(-1))); }, /You were in touch with them on November 19/],
  ['enquiry', 'a teammate of theirs wrote for the customer, and the studio answered that', () => { db.tables.clients.push({ id: CLIENT_L, name: 'Ortiz Bakery', email: 'office@ortiz.example', contact_email: 'Lena@Ortiz.example', deleted_at: null }); talk(uid(7), [[owner.userId, day(-1)]], { client_id: CLIENT_L }); }, /You were in touch with them on November 19/],
  ['enquiry', 'marked not a fit', () => Object.assign(rowIn('presence_form_submissions', EL), { status: 'not_a_fit' }), /put away/],
  ['enquiry', 'marked spam', () => Object.assign(rowIn('presence_form_submissions', EL), { spam: true }), /put away/],
  ['enquiry', 'told no follow-ups', () => Object.assign(rowIn('presence_form_submissions', EL), { fields: { __followups_off: true } }), /turned follow-ups off/],
  ['enquiry', 'erased', () => { db.tables.presence_form_submissions = []; }, /isn’t here any more/],
  ['enquiry', 'phoned, and the call logged', () => { db.tables.presence_contacts.push(contact(uuid('8'), 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_person_events.push({ id: uuid('9'), site_id: STUDIO, contact_id: uuid('8'), client_id: null, kind: 'call', body: 'Spoke', subject: '', occurred_at: day(-2), created_at: day(-2), deleted_at: null, via: 'log', actor: 'x', actor_kind: 'client' }); }, /in touch with them on November 18/],
];
for (const [kind, what, change, words] of stops) {
  start();
  const d = of(await list(), kind);
  change();
  const s = await send(d?.key, d?.body);
  ok(`C1 ${kind} ${what} since: not chased, and it says why`, !!d && s.status === 409 && words.test(s.message || '') && /[Nn]othing was sent/.test(s.message) && mail.out.length === 0, JSON.stringify([!!d, s.status, s.message, mail.out.length]));
}
// …and what somebody else wrote says nothing of them
for (const [what, change] of [
  ['another address let in for someone else', () => { db.tables.presence_person_emails.push(alsoAt(HOME, { contact_id: CB })); wroteFrom(HOME); }],
  ['another address of theirs that has been quiet since they wrote', () => { letIn(); db.tables.presence_support_requests.push(signedInNote(HOME, { created_at: day(-9), updated_at: day(-9) })); }],
  ['their record merged into another, and no word from either address', () => merged()],
  // what the studio did to an old conversation is nobody writing: closing one, or giving it to someone, moves its time on too
  ['an old conversation of theirs that the studio closed yesterday', () => talk('lena@ortiz.example', [], { status: 'resolved', resolved_at: day(-1) })],
  ['an old one under their sign-in on a customer’s account, closed yesterday', () => { db.tables.presence_site_members.push(seat(uid(8), 'Lena@Ortiz.example')); talk(uid(8), [], { client_id: CLIENT_A, status: 'resolved', resolved_at: day(-1) }); }],
  ['an old conversation where both wrote long before', () => talk('lena@ortiz.example', [['lena@ortiz.example', day(-80)], [owner.userId, day(-79)]])],
  ['an answer from the studio to someone else, yesterday', () => talk('omar@haddad.example', [[owner.userId, day(-1)]])],
  ['an email from a deal lost long before that the email service never answered for', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost', created_at: day(-400) })); db.tables.presence_deal_events.push(logged(uuid('8'), 'email', day(-3), { unsure: true })); }],
  ['a call logged long before on a deal lost long before', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost', created_at: day(-400) })); db.tables.presence_deal_events.push(logged(uuid('8'), 'call', day(-300)), logged(uuid('8'), 'note', day(-1))); }],
  ['another message of theirs that the studio answered before they wrote this one', () => db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-9), status: 'replied', fields: { __studio_replies: [{ body: 'Yes', at: day(-8) }] } }))],
  // what is long over says nothing of a new message
  ['their address on file for a customer deleted two months ago', () => { db.tables.presence_person_emails.push(alsoAt('lena@ortiz.example', { client_id: CLIENT_A })); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'ana@juniper.example', 60)); }],
  ['their own record as a customer deleted two months ago, its deal still there', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_A, deleted_at: day(-60) })); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won', converted_client_id: CLIENT_A })); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'lena@ortiz.example', 60)); }],
  ['a deal closed as Not a fit long before', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost', created_at: day(-400) })); db.tables.presence_deal_events.push({ id: uuid('9'), deal_id: uuid('8'), site_id: STUDIO, kind: 'stage_change', actor: 'x', actor_kind: 'client', created_at: day(-390), from_stage: 'proposal', to_stage: 'lost', detail: {} }); }],
  ['their record merged into a customer’s by mistake, and the address taken off again', () => { merged({ client_id: CLIENT_A }); db.tables.presence_person_emails = []; }],
  ['their address let in for someone new, once the record it was merged into had been deleted', () => { merged({ deleted_at: day(-1.5) }); db.tables.presence_person_emails = [alsoAt('lena@ortiz.example', { contact_id: CL3 })]; db.tables.presence_contacts.push(contact(CL3, 'Lena Ortiz', 'lena@third.example')); wroteFrom(HOME); }],
  ['the customer they were deleted after they wrote, and a record of their own again since', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_A, deleted_at: day(-3) }), contact(CL2, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-2) })); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'lena@ortiz.example', 3)); }],
  ['the same, merged before the app kept the old address', () => merged({}, false)],
  // a customer deleted for good: their row is gone, and their number stays behind on the record that was set aside with them
  ['a record from when they were a customer, deleted for good since', () => { aside(CL, 'lena@ortiz.example', 50, { client_id: CLIENT_L }); filed(); }],
  ['a contact brought back from Recently deleted by itself, after their customer was deleted for good', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_L })); }],
  ['a record from when they were a customer, deleted for good since, and the deal they became one by', () => { aside(CL, 'lena@ortiz.example', 50, { client_id: CLIENT_L }); filed(); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won' })); }],
  ['their record merged twice, and no word from any of the three', () => mergedTwice()],
  // the address someone signs in with
  ['the address another business’s customer signs in with', () => { db.tables.clients.push({ id: CLIENT_L, name: 'Ortiz Dental', email: 'lena@ortiz.example', contact_email: null, deleted_at: null }); db.tables.presence_service_links.push(link(CLIENT_L, 'active', { agency_site_id: OTHER })); }],
  ['the address on an account that has been closed since', () => signsInAs('lena@ortiz.example', 'active', { deleted_at: day(-3) })],
  ['the address a customer deleted two months ago signed in with', () => { signsInAs('lena@ortiz.example', 'ended'); aside(CL, '', 60, { client_id: CLIENT_L }); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_L, '', 60)); }],
  ['a contact brought back from Recently deleted by itself, while their customer stays there', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_A })); db.tables.presence_service_links.push(link(CLIENT_A, 'ended')); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'lena@ortiz.example', 20)); }],
  ['a contact that only came in with an import, undone since', () => { undoneImport(day(-1)); aside(CL, 'lena@ortiz.example', 1, { came_in: 'import', created_at: day(-1.5) }); }],
  ['someone else’s record merged into another person’s', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example'), contact(CL2, 'Ben', HOME, { deleted_at: day(-2), merged_into: CB })); wroteFrom(HOME); }],
]) {
  start(); change();
  const s = await press('enquiry');
  ok(`C1a an enquiry with ${what}: still drafted, and it goes to the address they wrote from`, s.status === 200 && mail.out.length === 1 && mail.out[0].to === 'lena@ortiz.example', JSON.stringify([s.status, s.message || s.error]));
}
{
  // a form that asked for no name: the greeting takes the one on their record, and the app's own empty contact has none
  start({ presence_form_submissions: [enquiry(EL, '', 'lena@ortiz.example')] }); merged({}, false); db.tables.presence_contacts.push(contact(CL3, '', 'lena@ortiz.example', { created_at: day(-6) }));
  const d = of(await list(), 'enquiry');
  ok('C1h an enquiry with no name on it greets them by the name on their record', d?.to.name === 'Lena Ortiz' && /^Hi Lena,/.test(d.body), JSON.stringify([d?.to, d?.body.slice(0, 30)]));
}
// a message from someone the studio already works with isn't drafted. That is said, so it can't just vanish
for (const [what, change] of [
  ['is a customer known by the address they sign in with, with only a phone number on their card', () => { signsInAs('Lena@Ortiz.example'); db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', '', { phone: '818 555 0100', client_id: CLIENT_L })); }],
  ['is a customer known by the other address on their customer record', () => { signsInAs('office@ortiz.example', 'active', { contact_email: 'lena@ortiz.example' }); db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'front@ortiz.example', { client_id: CLIENT_L })); }],
  ['is a customer known by the address they sign in with, whose card is gone for good', () => signsInAs('lena@ortiz.example')],
  ['has an open deal, whose contact was taken off the list long before they wrote', () => { aside(CL, 'lena@ortiz.example', 20); filed(); db.tables.presence_deals.push(deal(uuid('8'), CL)); }],
  ['has an open deal, whose contact was taken off the list since they wrote', () => { aside(CL, 'lena@ortiz.example', 1); db.tables.presence_deals.push(deal(uuid('8'), CL)); }],
  ['is a customer through a deal, whose contact was taken off the list', () => { aside(CL, 'lena@ortiz.example', 20); filed(); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won', converted_client_id: CLIENT_A })); }],
  ['was a customer the studio deleted long before they wrote, with a deal still open', () => { aside(CL, 'lena@ortiz.example', 50, { client_id: CLIENT_A }); filed(); db.tables.presence_deals.push(deal(uuid('8'), CL)); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'lena@ortiz.example', 50)); }],
  ['has a won deal, whose contact was taken off the list', () => { aside(CL, 'lena@ortiz.example', 20); filed(); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won' })); }],
  ['is on the contact list with a won deal, though the customer record it made was deleted', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won', converted_client_id: CLIENT_A })); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'office@juniper.example', 60)); }],
  ['is a customer through a deal, though another record of a customer with their address was deleted since', () => { aside(CL, 'lena@ortiz.example', 20); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won', converted_client_id: CLIENT_A })); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_B, 'lena@ortiz.example', 1)); }],
  ['is a customer with no deal, whose contact was taken off the list', () => { aside(CL, 'lena@ortiz.example', 20, { client_id: CLIENT_A }); filed(); }],
  ['was merged into a customer’s record before the app kept old addresses, and has a new one since', () => { merged({ client_id: CLIENT_A }, false); filed(); }],
  ['was merged into the record of someone with a deal before the app kept old addresses, and has a new one since', () => { merged({}, false); filed(); db.tables.presence_deals.push(deal(uuid('8'), CL2)); }],
  ['has a deal that came back from Recently deleted onto the record that was merged away', () => { merged(); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'proposal' })); }],
  ['has a won deal on a record merged into theirs', () => { merged(); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'won' })); }],
  ['has a lost deal changed since they wrote, with no note of when it was closed', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost', updated_at: day(-1) })); }],
  ['has a deal', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lead' })); }], ['is a customer', () => db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_A }))], ['writes from an address on file for someone with a deal', () => db.tables.presence_person_emails.push(alsoAt('lena@ortiz.example', { contact_id: CB }))]]) {
  start(); change(); const r = await list();
  ok(`C1c someone who ${what}: no draft, and the list says why`, !of(r, 'enquiry') && /^They have a deal or a customer record, so follow up from there\.$/.test(left(r, 'enquiry')?.why || ''), JSON.stringify([!!of(r, 'enquiry'), left(r, 'enquiry')?.why]));
}
{
  // one the studio has answered since, somewhere else, isn't waiting: nor is one whose deal was made from it. Neither is on the list
  for (const [what, change] of [['a customer the studio answered in the Inbox since', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_A })); talk('lena@ortiz.example', [[owner.userId, day(-1)]]); }], ['someone whose enquiry was made into a deal', () => db.tables.presence_deals.push(deal(uuid('8'), null, { source_submission_id: EL, stage: 'lead' }))],
    ['someone the studio turned down since they wrote', () => { db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(uuid('8'), CL, { stage: 'lost', updated_at: day(-1) })); db.tables.presence_deal_events.push({ id: uuid('9'), deal_id: uuid('8'), site_id: STUDIO, kind: 'stage_change', actor: 'x', actor_kind: 'client', created_at: day(-1), from_stage: 'proposal', to_stage: 'lost', detail: {} }); }],
    ['someone whose customer was deleted since they wrote, on file under another address of theirs', () => { merged({ client_id: CLIENT_A, deleted_at: day(-1) }, false); filed(); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, HOME, 1)); }],
    ['someone whose customer was deleted since they wrote, known only by the number on their record', () => { merged({ client_id: CLIENT_A, deleted_at: day(-1) }, false); filed(); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'office@juniper.example', 1)); }],
    ['someone deleted since they wrote, known only by the address they signed in with', () => { signsInAs('lena@ortiz.example', 'ended'); aside(CL, '', 1, { client_id: CLIENT_L }); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_L, '', 1)); }],
    ['someone added by hand, and taken off again the same day, since they wrote', () => aside(CL, 'lena@ortiz.example', 1, { created_at: day(-1.5) })],
    ['someone from an import the day before, taken off by hand since they wrote', () => { undoneImport(null); aside(CL, 'lena@ortiz.example', 1, { came_in: 'import', created_at: day(-1.5) }); }],
    ['someone from an import, taken off by hand a while before another import was undone', () => { undoneImport(day(-0.5)); aside(CL, 'lena@ortiz.example', 1, { came_in: 'import', created_at: day(-1.5) }); }],
    ['someone from an old import, taken off the contact list since they wrote', () => aside(CL, 'lena@ortiz.example', 1, { came_in: 'import', created_at: day(-40) })],
    ['someone whose customer record was deleted since they wrote, with a deal still open', () => { aside(CL, 'lena@ortiz.example', 1, { client_id: CLIENT_A }); db.tables.presence_deals.push(deal(uuid('8'), CL)); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'lena@ortiz.example', 1)); }]]) {
    start(); change(); const r = await list();
    ok(`C1d ${what}: no draft, and nothing on the list to look at`, r.status === 200 && !of(r, 'enquiry') && !left(r, 'enquiry'), JSON.stringify([!!of(r, 'enquiry'), left(r, 'enquiry')?.why]));
  }
  // the studio trying its own form: nobody is waiting for an answer to that
  for (const [what, email, change] of [['the studio’s own account', 'Owner@Studio.test', null], ['the other address on the studio’s account', 'hello@pine.example', () => Object.assign(rowIn('clients', STUDIO_CLIENT), { contact_email: 'hello@pine.example' })], ['someone who works here', 'manager@studio.test', null], ['the address on the studio’s website', 'Desk@pine.example', () => Object.assign(db.tables.presence_identity.find((x) => x.site_id === STUDIO), { email: 'desk@pine.example' })]]) {
    start({ presence_form_submissions: [enquiry(EL, 'Test', email)] }); change?.();
    const r = await list(), s = await send(`draft:enquiry:${EL}:${Math.floor(Date.parse(day(-6)) / 1000)}`, 'Hi', owner, [email, 'Re: your message']);
    ok(`C1p an enquiry from ${what} is the studio’s own trial: no draft, nothing on the list, and Send says so`, r.status === 200 && r.data.failed.length === 0 && !of(r, 'enquiry') && !left(r, 'enquiry') && s.status === 409 && /^This one came from your own address/.test(s.message || '') && mail.out.length === 0, JSON.stringify([!!of(r, 'enquiry'), left(r, 'enquiry')?.why, s.status, s.message]));
  }
  start({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example')] }); db.tables.presence_agency_members.push({ id: crypto.randomUUID(), agency_id: OTHER, user_id: uid(8), email: 'lena@ortiz.example', role: 'owner', status: 'active', created_at: day(-100) });
  ok('C1q …and someone with a studio of their own is an enquiry like any other', !!of(await list(), 'enquiry'), JSON.stringify(left(await list(), 'enquiry')));
  // Send, from a list opened before: what was deleted may be the customer, with the person on the contact list still
  start(); { const d = of(await list(), 'enquiry'); signsInAs('lena@ortiz.example', 'ended'); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_L, '', 1)); const s = await send(d?.key, d?.body);
    ok('C1l someone deleted since they wrote: Send says it was their customer record or their contact, never that a person was', s.status === 409 && s.message === 'Their customer record or their contact was deleted since they wrote. Nothing was sent.', JSON.stringify([s.status, s.message])); }
  // two messages from one person: which one waits, by who had the last word on it
  const A = EL, B = uuid('8'), replied = (n) => ({ status: 'replied', fields: { __studio_replies: [{ body: 'Yes', at: day(n) }] } }), one = (id, n, more = {}) => enquiry(id, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(n), ...more });
  for (const [what, a, b, want] of [['neither answered', {}, {}, [B]], ['the first answered after the second came', replied(-6), {}, [A]], ['the first answered before the second came', replied(-10), {}, [B]], ['the second answered', {}, replied(-6), [B]], ['the first answered yesterday', replied(-1), {}, []]]) {
    start({ presence_form_submissions: [one(A, -12, a), one(B, -8, b)] });
    const got = (await list()).data?.drafts.filter((d) => d.kind === 'enquiry').map((d) => d.id);
    ok(`C1e two messages from one person, ${what}: ${want.length ? `the ${want[0] === A ? 'first' : 'second'} is drafted, once` : 'neither is drafted'}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  }
  // they wrote in the Inbox too, and then the studio replied to the enquiry: the studio had the last word, so it can go quiet again
  start({ presence_form_submissions: [one(A, -12, replied(-6))], presence_support_requests: [signedInNote('lena@ortiz.example', { created_at: day(-9) })] });
  const quietAgain = await list(), said = of(quietAgain, 'enquiry')?.why || '';
  ok('C1f a message of theirs from before the studio’s reply is no answer to it', /^You replied November 14\. Nothing back in your Inbox since\.$/.test(said), said || JSON.stringify(left(quietAgain, 'enquiry')));
  // nobody can email someone who left only a phone number, so that is said. And they are nobody else who has no address on file
  start(); db.tables.presence_form_submissions.push(enquiry(B, 'Omar Haddad', '', { phone: '818 555 0147' })); letIn();
  db.tables.presence_contacts.push(contact(CL2, 'L. Ortiz', '', { deleted_at: day(-20), merged_into: CL, client_id: CLIENT_A }), contact(CL3, 'Someone Else', '', { phone: '818 555 0147', client_id: CLIENT_A }));
  { const r = await list(), his = (r.data?.left_out || []).find((x) => x.id === B);
    ok('C1m an enquiry with only a phone number is on the list, and says so', his?.why === 'They left no email address.' && his.who === 'Omar Haddad' && !(r.data?.drafts || []).some((x) => x.id === B), JSON.stringify(his)); }
  start({ presence_form_submissions: [enquiry(B, 'Omar Haddad', '', { phone: '818 555 0147' }), enquiry(CL3, 'Sam', '', { status: 'converted' })] }); db.tables.presence_deals.push(deal(uuid('9'), null, { source_submission_id: B, stage: 'lead' }));
  { const r = await list(); ok('C1n …unless it was dealt with: made into a deal, or put away', r.data?.failed.length === 0 && r.data.left_out.filter((x) => x.kind === 'enquiry').length === 0, JSON.stringify([r.data?.failed, r.data?.left_out])); }
  db.tables.presence_deals = db.tables.presence_deals.filter((d) => d.source_submission_id !== B);
  db.log = [];
  { const r = await list(), empty = db.log.map((c) => decodeURIComponent(c.url)).filter((u) => /[?&]or=\(\)|=in\.\(\)|\.ilike\.""/.test(u));   // the real database refuses an empty list, and this one doesn't say
    ok('C1o …and one like that alone is read as well as any, with nobody’s empty address asked for', r.data?.failed.length === 0 && r.data.left_out.filter((x) => x.kind === 'enquiry').map((x) => x.id).join() === B && db.log.length > 5 && !empty.length, JSON.stringify([r.data?.failed, r.data?.left_out, empty])); }
  // …but an email of theirs that waits in Didn't land may never have been seen, so it counts whenever it came
  start({ presence_form_submissions: [one(A, -12, replied(-6))], presence_inbound_held: [held('lena@ortiz.example', day(-9))] });
  ok('C1g …unless it still waits in Didn’t land, where nobody may have seen it', !of(await list(), 'enquiry'));
}
// The same through the app's own doors, with nothing put in the tables by hand: the contact is taken off the list the way the
// Contacts page does it, they write through the website's form, the app thanks them and files its own empty contact, and six days pass
const SALES = await import(`${P}/routes/sales.ts`), LENA_DEAL = uuid('8');
const json = async (fn) => { const r = await quiet(fn); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const writesIn = async () => {
  const r = await quiet(() => COM.handleFormSubmit(new Request('https://x.test/public/form', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ form_kind: 'contact', name: 'Lena Ortiz', email: 'lena@ortiz.example', phone: '', message: 'Could we add online booking to the site too?', _hp: '', _tk: '' }) }), STUDIO, {}));
  // the thank-you and the studio's own notice go on after the answer does. Both are waited for: the second landed in a later check's mail when the signing was slow
  const wentTo = () => mail.out.some((m) => m.to === 'lena@ortiz.example') && mail.out.some((m) => /^New contact from /.test(m.subject));
  for (let i = 0; i < 400 && !wentTo(); i++) await new Promise((x) => setTimeout(x, 5));
  const live = db.tables.presence_contacts.filter((c) => c.email === 'lena@ortiz.example' && !c.deleted_at);
  Object.assign(db.tables.presence_form_submissions[0], { status: 'read' }); const both = wentTo(); mail.out.length = 0;
  return r.status === 200 && both && live.length === 1;
};
const known = (at, stage) => { start({ presence_form_submissions: [] }, at); settings({ auto_ack_enquiries: true }); db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example')); db.tables.presence_deals.push(deal(LENA_DEAL, CL, { stage })); };
{
  known(day(-20), 'proposal');
  const off = await json(() => SALES.handleSalesContact(new Request('https://x.test/c?confirm=1', { method: 'DELETE' }), studio, owner, CL, {})); moveTo(day(-6));
  const wrote = await writesIn(), filedNew = db.tables.presence_contacts.some((c) => c.email === 'lena@ortiz.example' && c.id !== CL && !c.deleted_at); moveTo(NOW);
  const r = await list();
  ok('C1i someone with an open deal, taken off the contact list and writing in again, through the app’s own doors: no draft, and the list says why', off.status === 200 && wrote && filedNew && !of(r, 'enquiry') && /^They have a deal/.test(left(r, 'enquiry')?.why || ''), JSON.stringify([off.status, wrote, filedNew, !!of(r, 'enquiry'), left(r, 'enquiry')?.why]));
}
{
  known(day(-6), 'proposal');
  const wrote = await writesIn(); moveTo(day(-3));
  const no = await json(() => SALES.handleSalesDealStage(new Request('https://x.test/s', { method: 'POST', body: JSON.stringify({ to: 'lost', reason: 'Too small for us' }) }), studio, owner, LENA_DEAL, {})); moveTo(NOW);
  const r = await list();
  ok('C1j someone the studio then turned down, through the app’s own doors: no draft, and nothing on the list to look at', wrote && no.status === 200 && rowIn('presence_deals', LENA_DEAL).stage === 'lost' && !of(r, 'enquiry') && !left(r, 'enquiry'), JSON.stringify([wrote, no.status, !!of(r, 'enquiry'), left(r, 'enquiry')?.why]));
}
{
  // and what they owe: the contact goes the same way, and the invoice stays open
  start(); const off = await json(() => SALES.handleSalesContact(new Request('https://x.test/c?confirm=1', { method: 'DELETE' }), studio, owner, CA, {})), r = await list();
  ok('D1b a customer taken off the contact list through the app’s own door: their overdue invoice is open still, so the list says to look', off.status === 200 && rowIn('presence_invoices', IA).status === 'open' && !of(r, 'invoice') && /^The contact on this deal isn’t in your contacts any more\./.test(left(r, 'invoice')?.why || ''), JSON.stringify([off.status, rowIn('presence_invoices', IA).status, left(r, 'invoice')?.why]));
}
{
  // two people gone quiet, and one of them answered from another address: only that one is left alone
  start(); letIn();
  db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Omar Haddad', 'omar@haddad.example', { created_at: day(-6), status: 'new' }));
  db.tables.presence_contacts.push(contact(CL3, 'Omar Haddad', 'omar@haddad.example')); wroteFrom(HOME);
  const r = await list();
  ok('C1b two people gone quiet, one of them answered from another address: the other is still drafted', (r.data?.drafts || []).filter((x) => x.kind === 'enquiry').map((x) => x.to.email).join() === 'omar@haddad.example', JSON.stringify((r.data?.drafts || []).map((x) => x.to.email)));
}
{
  // …and one of them a customer still, the other only the number of one deleted for good: each is judged by their own
  start();
  db.tables.presence_contacts.push(contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_L }), contact(CL3, 'Omar Haddad', 'omar@haddad.example', { client_id: CLIENT_A }));
  db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Omar Haddad', 'omar@haddad.example', { created_at: day(-6), status: 'new' }));
  const r = await list(), drafted = (r.data?.drafts || []).filter((x) => x.kind === 'enquiry').map((x) => x.to.email).join();
  ok('C1k two people gone quiet, one a customer and one whose customer was deleted for good: only the second is drafted, and the first is said', drafted === 'lena@ortiz.example' && left(r, 'enquiry')?.id === uuid('8'), JSON.stringify([drafted, left(r, 'enquiry')]));
}
{
  // …and one who signs in as a customer, the other nobody's: whose address it is, is asked of each
  start(); signsInAs('lena@ortiz.example');
  db.tables.presence_form_submissions.push(enquiry(uuid('8'), 'Omar Haddad', 'omar@haddad.example', { created_at: day(-6), status: 'new' }));
  const r = await list(), drafted = (r.data?.drafts || []).filter((x) => x.kind === 'enquiry').map((x) => x.to.email).join();
  ok('C1p two people gone quiet, one of them a customer by the address they sign in with: the other is still drafted', drafted === 'omar@haddad.example' && left(r, 'enquiry')?.id === EL, JSON.stringify([drafted, left(r, 'enquiry')]));
}
start();
{
  const d = of(await list(), 'invoice');
  Object.assign(rowIn('presence_invoices', IA), { amount_cents: 40000, stripe_url: 'https://pay.example/new' });
  const s = await send(d?.key, d?.body);
  ok('C2 an amount changed since: nothing goes, and the fresh words come back to read', s.status === 409 && s.error === 'changed' && mail.out.length === 0 && /\$400\.00/.test(s.draft?.body || '') && s.draft?.key !== d?.key, JSON.stringify([s.status, s.error]));
}
{
  // every read Send makes, failed one at a time: nothing goes, and it never says it did
  start();
  const d0 = of(await list(), 'invoice'), p0 = of(await list(), 'proposal'), e0 = of(await list(), 'enquiry');
  for (const d of [d0, p0, e0]) {
    if (!d) { ok('C3 (no draft to try)', false); continue; }
    start();
    db.log = [];
    const pre = await quiet(async () => { mail.mode = 'refused'; const r = await send(d.key, d.body); mail.mode = 'ok'; return r; });
    const read = [...new Set(db.log.filter((c) => c.method === 'GET' && c.url.startsWith('/rest/v1/')).map((c) => c.url.slice('/rest/v1/'.length).split('?')[0]))];
    const bad = [];
    // what the answer can do without: the email's look (name, logo) and the counts beside a send
    // presence_sites and clients: the shared sender asks them where a reply should go, on every email the app sends (C4 fails the one read of presence_sites that is this list's own)
    const looks = new Set(['presence_media', 'presence_entitlements', 'presence_site_members', 'ops_state', 'presence_agency_members', 'presence_sites', 'clients']);
    for (const t of read.filter((x) => !looks.has(x))) {
      start();
      db.fail.add(t);
      const s = await send(d.key, d.body).catch((e) => ({ status: e?.name === 'ReadFailed' ? 502 : 500 }));
      if (mail.out.length || s.status === 200) bad.push(`${t} (${s.status}, ${mail.out.length} sent)`);
    }
    ok(`C3 ${d.kind}: any one of its ${read.length} reads failing stops the send`, pre.status === 502 && read.length >= 6 && bad.length === 0, bad.join(', ') || read.join(', '));
  }
}
{
  // which customer an archived website belongs to is read from presence_sites: unreadable, nobody can be cleared
  const bad = [];
  for (const kind of ['proposal', 'invoice', 'enquiry']) {
    start({ presence_agency_clients: [{ site_id: SITE_A, agency_id: AG, status: 'archived' }] });
    const d = of(await list(), kind);
    db.fail.add('presence_sites');
    const s = await send(d?.key, d?.body), r = await list();
    if (!d || s.status !== 502 || mail.out.length || of(r, kind) || !(r.status === 502 || r.data?.failed.includes(kind))) bad.push(`${kind} (${!!d} ${s.status}, ${mail.out.length} sent, list ${r.status} ${JSON.stringify(r.data?.failed)})`);
  }
  ok('C4 when the archived customers can’t be told apart, nothing is listed or sent, and it says so', bad.length === 0, bad.join(' | '));
}
// the person changed since: the deal's contact is someone else now
start();
{
  const d = of(await list(), 'invoice');
  db.tables.presence_contacts.push(contact(uuid('4'), 'Kim Park', 'kim@juniper.example')); rowIn('presence_deals', DA).contact_id = uuid('4');
  const s = await send(d?.key, d?.body);
  ok('C5 the deal’s contact changed since the list: nothing goes, and the new card is handed back', s.status === 409 && s.error === 'changed' && mail.out.length === 0 && s.draft?.to.email === 'kim@juniper.example' && /^Hi Kim,/.test(s.draft.body), JSON.stringify([s.status, s.error, mail.out.length, s.draft?.to]));
  start();
  const e = of(await list(), 'invoice'), t = await send(e?.key, e?.body, owner, [null]);
  ok('C6 a press that doesn’t say who it was for sends nothing', t.status === 409 && t.error === 'changed' && mail.out.length === 0, JSON.stringify([t.status, t.error, mail.out.length]));
}

// ═══ D. who is never written to, and who may see it ═══
const people = [
  ['unsubscribed from this studio', () => db.tables.suppressed_emails.push({ email: 'ana@juniper.example', reason: 'opt_out', scope: STUDIO, created_at: day(-3) }), /unsubscribed/],
  ['unsubscribed from everyone', () => db.tables.suppressed_emails.push({ email: 'ana@juniper.example', reason: 'opt_out', scope: 'all', created_at: day(-3) }), /unsubscribed/],
  ['whose address bounced', () => db.tables.suppressed_emails.push({ email: 'ana@juniper.example', reason: 'bounce', scope: 'all', created_at: day(-3) }), /bounced/],
  ['who said spam', () => db.tables.suppressed_emails.push({ email: 'ana@juniper.example', reason: 'complaint', scope: 'all', created_at: day(-3) }), /spam/],
  ['with no email', () => Object.assign(rowIn('presence_contacts', CA), { email: '' }), /no email/],
  ['with a payment dispute open', () => db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: null, deal_id: DA, kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 }), /dispute/],
  ['with a dispute open on another of their deals, under another contact', () => { Object.assign(rowIn('presence_deals', DB), { converted_client_id: CLIENT_A }); Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: null, deal_id: DB, kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 }); }, /dispute/],
  ['with a dispute open over their other business', () => { Object.assign(rowIn('presence_invoices', IA), { customer_client_id: CLIENT_B }); Object.assign(rowIn('presence_deals', DB), { converted_client_id: CLIENT_A }); Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: null, deal_id: DB, kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 }); }, /dispute/],
  ['with a dispute open on another of their deals, whose own contact is theirs too', () => { Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); Object.assign(rowIn('presence_contacts', CB), { client_id: CLIENT_A }); db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: null, deal_id: DB, kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 }); }, /dispute/],
  ['with a dispute open over an invoice of theirs that has no deal', () => { Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); db.tables.presence_invoices.push(invoice(uuid('8'), null, { customer_client_id: CLIENT_A, status: 'paid', paid_at: day(-20), number: 44 })); db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: uuid('8'), deal_id: null, kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 }); }, /dispute/],
  ['who won a dispute against the studio', () => db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: IA, deal_id: DA, kind: 'dispute', status: 'lost', happened_at: day(-20), amount_cents: 100 }), /dispute/],
  ['given money back on it', () => db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: IA, deal_id: DA, kind: 'refund', status: 'succeeded', happened_at: day(-50), amount_cents: 100 }), /[Mm]oney was given back/],
  ['with a refund on its way', () => db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: IA, deal_id: DA, kind: 'refund', status: 'pending', happened_at: day(-1), amount_cents: 100 }), /[Mm]oney was given back/],
  ['archived, named by their deal', () => { Object.assign(rowIn('presence_deals', DA), { converted_client_id: CLIENT_A, converted_site_id: SITE_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'archived' }); }, /archived/],
  ['archived, known only by their contact’s customer record', () => { Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'archived' }); }, /archived/],
  ['archived, known by their customer record only', () => { Object.assign(rowIn('presence_deals', DA), { converted_client_id: CLIENT_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'archived' }); }, /archived/],
  ['archived, named only on the invoice', () => { Object.assign(rowIn('presence_invoices', IA), { customer_client_id: CLIENT_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'archived' }); }, /archived/],
  ['archived, whose invoice names only their website', () => { Object.assign(rowIn('presence_invoices', IA), { customer_site_id: SITE_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'archived' }); }, /archived/],
  ['whose website is in the Trash', () => { Object.assign(rowIn('presence_deals', DA), { converted_client_id: CLIENT_A, converted_site_id: SITE_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'trashed' }); }, /website is in your Trash/],
  ['whose website is in the Trash, known by their customer record only', () => { Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'trashed' }); }, /website is in your Trash/],
  // deleted with the website, then added again: the person is a customer, and only the website is in the Trash
  ['deleted, then added again while the old website is still in the Trash', () => { Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'trashed' }); db.tables.presence_deleted_customers.push({ id: uuid('8'), studio_site_id: STUDIO, client_id: CLIENT_A, name: 'Ana', email: 'ana@juniper.example', deleted_at: day(-20), restored_at: null, closed_at: null }); db.tables.presence_service_links.push(link(CLIENT_A, 'ended'), link(CLIENT_A)); }, /website is in your Trash/],
  // taking someone off the contact list leaves their invoices where they are (sales.ts), and the app says so
  ['whose contact was taken off the list', () => Object.assign(rowIn('presence_contacts', CA), { deleted_at: day(-1) }), /^The contact on this deal isn’t in your contacts any more\. Look at it before you write\./],
  ['whose contact was merged into another record while the deal was in Recently deleted', () => Object.assign(rowIn('presence_contacts', CA), { deleted_at: day(-1), merged_into: CB, merge_record: { into: CB } }), /isn’t in your contacts any more/],
  ['who paid part of it this week', () => db.tables.presence_invoices.push(invoice(uuid('8'), DA, { payment_for: IA, status: 'paid', paid_at: day(-2), amount_cents: 20000, number: 43 })), /paid part of it on November 18/],
];
for (const [what, change, words] of people) {
  start(); change();
  const r = await list();
  ok(`D1 a customer ${what} is left out, and the list says why`, r.status === 200 && !of(r, 'invoice') && words.test(left(r, 'invoice')?.why || ''), JSON.stringify(left(r, 'invoice')));
  start();
  const d = of(await list(), 'invoice'); change();
  const s = await send(d?.key, d?.body);
  ok(`D2 …and ${what} after the list was opened, Send stops`, s.status === 409 && words.test(s.message || '') && mail.out.length === 0, JSON.stringify([s.status, s.message]));
}
start(); Object.assign(rowIn('presence_contacts', CB), { deleted_at: day(-1) });
{
  const r = await list();
  ok('D1a …and the same goes for a proposal', !of(r, 'proposal') && /isn’t in your contacts any more/.test(left(r, 'proposal')?.why || ''), JSON.stringify(left(r, 'proposal')));
}
const goneFrom = [
  ['deleted', () => { Object.assign(rowIn('presence_deals', DA), { converted_client_id: CLIENT_A }); db.tables.presence_deleted_customers.push({ id: uuid('8'), studio_site_id: STUDIO, client_id: CLIENT_A, name: 'Ana', email: 'ana@juniper.example', deleted_at: day(-2), restored_at: null, closed_at: null }); }, /deleted/],
  ['deleted with their website', () => { Object.assign(rowIn('presence_invoices', IA), { customer_client_id: CLIENT_A, customer_site_id: SITE_A }); db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'trashed' }); db.tables.presence_deleted_customers.push({ id: uuid('8'), studio_site_id: STUDIO, client_id: CLIENT_A, name: 'Ana', email: 'ana@juniper.example', deleted_at: day(-2), restored_at: null, closed_at: null }); }, /was deleted/],
  ['deleted, and their contact with them', () => { Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A, deleted_at: day(-2) }); db.tables.presence_deleted_customers.push(deletedCustomer(CLIENT_A, 'ana@juniper.example', 2)); }, /was deleted/],
  ['whose deal was deleted', () => Object.assign(rowIn('presence_deals', DA), { deleted_at: day(-1) }), /deleted/],
  ['who is the example', () => Object.assign(rowIn('presence_deals', DA), { source: 'example' }), /example/],
];
for (const [what, change, words] of goneFrom) {
  start(); change();
  const r = await list();
  ok(`D3 a customer ${what} has no draft`, r.status === 200 && !of(r, 'invoice') && !left(r, 'invoice'), JSON.stringify([of(r, 'invoice')?.key, left(r, 'invoice')]));
  start();
  const d = of(await list(), 'invoice'); change();
  const s = await send(d?.key, d?.body);
  ok(`D4 …and ${what} after the list was opened, Send stops and says so`, s.status === 409 && words.test(s.message || '') && mail.out.length === 0, JSON.stringify([s.status, s.message]));
}
// one person, two businesses: the person is linked to the customer they became last, so an archived one says nothing of the other's work
for (const [what, table, id, more] of [['its invoice names the other', 'presence_invoices', IA, { customer_client_id: CLIENT_B }], ['its deal became the other', 'presence_deals', DA, { converted_client_id: CLIENT_B }]]) {
  start(); Object.assign(rowIn('presence_contacts', CA), { client_id: CLIENT_A }); Object.assign(rowIn(table, id), more);
  db.tables.presence_agency_clients.push({ site_id: SITE_A, agency_id: AG, status: 'archived' });
  const r = await list(), s = await press('invoice');
  ok(`D4b someone with two businesses, one of them archived, and ${what}: still drafted, and it goes`, !!of(r, 'invoice') && s.status === 200 && mail.out.length === 1, JSON.stringify([r.status, r.data?.failed, !!of(r, 'invoice'), left(r, 'invoice'), s.status, s.message, mail.out.map((m) => m.subject)]));
}
// two people at one customer. A dispute over the other one's own business, named by its invoice or by its deal, says nothing of this one
for (const [what, bill, dealt] of [['its invoice', { customer_client_id: CLIENT_B }, {}], ['its deal', {}, { converted_client_id: CLIENT_B }], ['its invoice, on a deal that became this customer', { customer_client_id: CLIENT_B }, { converted_client_id: CLIENT_A }]]) {
  start(); for (const c of [CA, CB]) Object.assign(rowIn('presence_contacts', c), { client_id: CLIENT_A });
  Object.assign(rowIn('presence_invoices', IA), { customer_client_id: CLIENT_A }); Object.assign(rowIn('presence_deals', DB), dealt);
  db.tables.presence_invoices.push(invoice(uuid('8'), DB, { status: 'paid', paid_at: day(-20), number: 44, ...bill }));
  db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: uuid('8'), deal_id: DB, kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 });
  const r = await list();
  ok(`D8a a dispute over a colleague’s other business, named by ${what}, holds the colleague’s and not theirs`, !!of(r, 'invoice') && /dispute/.test(left(r, 'proposal')?.why || ''), JSON.stringify([left(r, 'invoice')?.why, left(r, 'proposal')?.why]));
}
start(); db.tables.presence_deleted_customers.push({ id: uuid('8'), studio_site_id: STUDIO, client_id: CLIENT_A, name: 'Lena', email: 'Lena@Ortiz.example', deleted_at: day(-2), restored_at: null, closed_at: null });
ok('D5 a deleted customer’s old enquiry has no draft', !of(await list(), 'enquiry'));
start(); db.tables.presence_contacts.push(contact(uuid('8'), 'Lena Ortiz', 'lena@ortiz.example', { deleted_at: day(-2) }));
ok('D6 …nor one whose person was deleted', !of(await list(), 'enquiry'));
start({ suppressed_emails: [{ email: 'ana@juniper.example', reason: 'opt_out', scope: OTHER, created_at: day(-3) }] });
ok('D7 an unsubscribe from another business is that business’s: this studio may still write', !!of(await list(), 'invoice'));
start(); db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: IA, deal_id: DA, kind: 'dispute', status: 'won', happened_at: day(-20), amount_cents: 100 });
ok('D8 a dispute the studio won stops nothing', !!of(await list(), 'invoice'));
// money given back on another invoice of the same deal, or on its monthly plan: they are likely still talking, for a month. And it isn't said to be this one
for (const [on, bill] of [['another invoice', uuid('8')], ['the monthly plan', null]]) for (const [n, held] of [[5, true], [29, true], [31, false]]) {
  start(); db.tables.presence_invoices.push(invoice(uuid('8'), DA, { status: 'paid', paid_at: day(-60), number: 41 }));
  db.tables.presence_money_returns.push({ id: uuid('8'), site_id: STUDIO, invoice_id: bill, deal_id: DA, kind: 'refund', status: 'succeeded', happened_at: day(-n), amount_cents: 100 });
  const r = await list(), why = left(r, 'invoice')?.why || '';
  ok(`D16 money given back ${n} days ago on ${on} of the deal ${held ? 'holds this one, and the list doesn’t say it was this one' : 'is long enough ago'}`, held ? !of(r, 'invoice') && why === 'Money was given back on this deal lately, so look at that before you ask for this one.' : !!of(r, 'invoice'), JSON.stringify([!!of(r, 'invoice'), why]));
}
// a customer whose work with the studio is ending ("They're leaving", routes/customer_ending.ts)
const ending = (last_day, more = {}) => ({ id: crypto.randomUUID(), studio_site_id: STUDIO, client_id: CLIENT_B, last_day, portal_until: null, steps: {}, started_at: day(-3), started_by: 'x', done_at: null, stopped_at: null, stopped_by: null, updated_at: day(-3), ...more });
for (const [how, change] of [['through their deal', () => Object.assign(rowIn('presence_deals', DB), { converted_client_id: CLIENT_B })], ['through their contact', () => Object.assign(rowIn('presence_contacts', CB), { client_id: CLIENT_B })]]) {
  start(); change(); db.tables.presence_customer_endings.push(ending(ymd(10)));
  const soon = of(await list(), 'proposal');
  ok(`D17 a customer who is leaving, known ${how}: the proposal’s card says their last day, and the email doesn’t`, / Their last day with you is November 30\.$/.test(soon?.why || '') && !/November 30|last day/.test(soon.subject + soon.body), soon?.why || JSON.stringify(left(await list(), 'proposal')));
  start(); change(); db.tables.presence_customer_endings.push(ending(ymd(0)));
  ok(`D17a …on that day too`, / Today is their last day with you\.$/.test(of(await list(), 'proposal')?.why || ''), of(await list(), 'proposal')?.why);
  start(); change(); const d = of(await list(), 'proposal'); db.tables.presence_customer_endings.push(ending(ymd(-1)));
  const r = await list(), s = await send(d?.key, d?.body);
  ok(`D17b …and once it has passed there is no draft: the list says so, and Send stops`, !of(r, 'proposal') && /^Your work with them ended on November 19\./.test(left(r, 'proposal')?.why || '') && s.status === 409 && mail.out.length === 0, JSON.stringify([left(r, 'proposal')?.why, s.status, s.message]));
}
start(); Object.assign(rowIn('presence_deals', DB), { converted_client_id: CLIENT_B }); db.tables.presence_customer_endings.push(ending(ymd(-1), { stopped_at: day(-1), stopped_by: 'x' }), ending(ymd(-1), { studio_site_id: OTHER }));
ok('D17c one who stayed after all, or who left another studio, is drafted as anyone', / They|\. It/.test(of(await list(), 'proposal')?.why || '') && !/last day|ended/.test(of(await list(), 'proposal').why), JSON.stringify([of(await list(), 'proposal')?.why, left(await list(), 'proposal')?.why]));
start(); Object.assign(rowIn('presence_deals', DA), { converted_client_id: CLIENT_B }); db.tables.presence_customer_endings.push(ending(ymd(-30)));
ok('D17d what they still owe is asked for all the same', !!of(await list(), 'invoice'), JSON.stringify(left(await list(), 'invoice')));
start(); Object.assign(rowIn('presence_deals', DB), { converted_client_id: CLIENT_B }); db.fail.add('presence_customer_endings');
{ const r = await list(); ok('D17e when that can’t be read, the proposals are said to be unread', JSON.stringify(r.data?.failed) === '["proposal"]' && !of(r, 'proposal'), JSON.stringify([r.data?.failed, !!of(r, 'proposal')])); }
start({ suppressed_emails: [{ email: 'lena@ortiz.example', reason: 'opt_out', scope: STUDIO, created_at: day(-3) }, { email: 'ben@cole.example', reason: 'bounce', scope: 'all', created_at: day(-3) }] });
eq('D9 the same goes for a proposal and an enquiry', (await list()).data?.drafts.map((d) => d.kind), ['invoice']);
// who may see it: the same people whose Home already shows money, deals and enquiries
for (const k of ['designer', 'writer', 'developer', 'helper', 'reader', 'stranger']) {
  start();
  const d = of(await list(), 'invoice');
  const r = await list(who(k)), s = await send(d?.key, d?.body, who(k));
  ok(`D10 a ${k} is refused, with no names in the answer`, r.status === 403 && s.status === 403 && mail.out.length === 0 && !/Ana|juniper|650/.test(JSON.stringify([r, s])), JSON.stringify([r.status, s.status]));
}
start();
{ const l = await list(who('manager')), went = []; for (const k of ['invoice', 'proposal', 'enquiry']) went.push(await press(k, who('manager')));
  ok('D11 an account manager, who already sees the book, sees the drafts and can send one', l.data?.drafts.length === 3 && went.every((x) => x.status === 200) && mail.out.length === 3, JSON.stringify([l.status, l.data?.drafts.length, l.data?.failed, went.map((x) => [x.status, x.error, x.message]), mail.out.map((m) => m.subject)])); }
start();
{
  const inside = { ...owner, scope: { site_id: SITE_A, name: 'Ana Ruiz' } };
  ok('D12 inside a client’s workspace there are none: they are the studio’s own', (await list(inside, { id: SITE_A, client_id: CLIENT_A, status: 'live' })).status === 403);
  ok('D13 nor on any site that isn’t the studio’s home', (await list(owner, { id: OTHER, client_id: OTHER_CLIENT, status: 'live' })).status === 403);
}
{
  // a studio with no home site on record: only the one site its first Owner owns, the rule Home goes by, never a client's
  const homeless = () => { for (const a of db.tables.presence_agencies) a.home_site_id = null; for (const m of db.tables.presence_agency_members) m.agency.home_site_id = null; };
  start(); homeless();
  ok('D13 …the studio in this one has no home on record', db.tables.presence_agencies.every((a) => !a.home_site_id));
  const client = { id: SITE_A, client_id: CLIENT_A, status: 'live' };
  const [seat, inside] = [await list(owner, client), await list({ ...owner, scope: { site_id: SITE_A, name: 'Ana Ruiz' } }, client)];
  ok('D13a with no home site on record, a client’s site never opens as the studio’s own', seat.status === 403 && inside.status === 403, JSON.stringify([seat.status, inside.status]));
  Object.assign(rowIn('clients', STUDIO_CLIENT), { user_id: owner.userId, email: owner.email });
  ok('D13b …and the one its first Owner owns does', (await list()).status === 200, JSON.stringify(await list()).slice(0, 200));
  AUTH.forgetAgencyMembers(); db.fail.add('presence_agency_members');
  ok('D13c …and when who works here can’t be read, it says so rather than no', (await list()).status === 502);
  start(); homeless(); Object.assign(rowIn('clients', STUDIO_CLIENT), { user_id: owner.userId, email: owner.email }); db.fail.add('contacts');
  const [mine, theirs] = [await list(), await list(owner, client)];
  ok('D13d …and when whose site it is can’t be read, it says so, and opens neither the studio’s own nor a client’s', mine.status === 502 && theirs.status === 502 && mine.error === 'read_failed', JSON.stringify([mine.status, theirs.status, mine.error]));
}
start({ presence_invoices: [invoice(IA, DA), invoice(uuid('8'), uuid('9'), { site_id: OTHER, title: 'Not yours' })], presence_form_submissions: [enquiry(uuid('8'), 'Someone Else', 'else@else.example', { site_id: OTHER })], presence_proposals: [proposal(PB, DB, { site_id: OTHER })] });
{
  const r = await list();
  eq('D14 another business’s records never appear', r.data?.drafts.map((d) => d.id), [IA]);
  const s = await send(`draft:invoice:${uuid('8')}:${ymd(-12)}:65000`, 'hello there');
  ok('D15 …nor can one be sent by its id', s.status === 409 && /isn’t here any more/.test(s.message || '') && mail.out.length === 0, JSON.stringify([s.status, s.message]));
}

// ═══ D2. the days the studio chose, and the names it goes by ═══
// quiet: Settings, "Follow up quiet enquiries after 3 and 7 days", whether or not the app sends them by itself
// Counted in the studio's own days, as the date the Inbox gives for the automatic one is: either side of its midnight. And one day is a whole one
const hoursAgo = (n) => new Date(Date.now() - n * 3_600_000).toISOString();
for (const [first, when, wrote, want] of [[3, 'just after midnight two days ago', '2026-11-18T08:30:00Z', false], [3, 'just before midnight three days ago', '2026-11-18T07:30:00Z', true], [5, 'just after midnight four days ago', '2026-11-16T08:30:00Z', false], [5, 'just before midnight five days ago', '2026-11-16T07:30:00Z', true],
  [14, 'just after midnight thirteen days ago', '2026-11-07T08:30:00Z', false], [14, 'just before midnight fourteen days ago', '2026-11-07T07:30:00Z', true], [1, '19 hours ago', 19, false], [1, '25 hours ago', 25, true]]) {
  start({ presence_form_submissions: [] }); settings({ enquiry_followup_1_days: first, enquiry_followup_2_days: first + 4 });
  db.tables.presence_form_submissions.push(enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { created_at: typeof wrote === 'number' ? hoursAgo(wrote) : wrote }));
  const d = of(await list(), 'enquiry');
  ok(`Q1 the first follow-up set to ${first} day${first > 1 ? 's' : ''}: an enquiry from ${when} is ${want ? '' : 'not '}quiet`, !!d === want && (!want || (Date.parse(d.ready_at) <= Date.now() && Date.parse(d.ready_at) >= Date.parse(rowIn('presence_form_submissions', EL).created_at) + 86_400_000)), JSON.stringify([d?.why, d?.ready_at]));
}
eq('Q1b the rule itself never calls last night quiet this morning, whoever asks it', [19, 25].map((n) => L.enquiryState(enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { created_at: new Date(Date.parse('2026-11-20T18:00:00Z') - n * 3_600_000).toISOString() }), { nowMs: Date.parse('2026-11-20T18:00:00Z'), tz: 'America/Los_Angeles' }, 1)?.why || 'quiet'), ['not_quiet', 'quiet']);
// the automatic one is on, and due later this same day: that one goes first
start({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { created_at: '2026-11-17T22:00:00Z' })] });
{ const d = of(await list(), 'enquiry'); settings({ enquiry_followups: true }); const r = await list();
  ok('Q1a with the automatic follow-up on, and due today, that one goes first and the list says so', !!d && !of(r, 'enquiry') && /goes by itself from November 20\./.test(left(r, 'enquiry')?.why || ''), JSON.stringify([d?.why, left(r, 'enquiry')])); }
for (const [first, ago, want] of [[3, 4, false], [3, 5, true], [9, 8, false], [9, 9, true]]) {
  start({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-20), status: 'replied', fields: { __studio_replies: [{ body: 'Yes', at: day(-ago) }] } })] }); settings({ enquiry_followup_1_days: first, enquiry_followup_2_days: first + 4 });
  ok(`Q2 …and after the studio’s own reply, ${ago} days on with the first set to ${first}: ${want ? 'quiet' : 'not yet'}`, !!of(await list(), 'enquiry') === want);
}
start(); { const d = of(await list(), 'enquiry'); settings({ enquiry_followup_1_days: 10, enquiry_followup_2_days: 14 }); const s = await send(d?.key, d?.body);
  ok('Q3 the day moved on in Settings while the list was open: Send goes by the new one', !!d && s.status === 409 && /isn’t waiting for a follow-up any more/.test(s.message || '') && mail.out.length === 0, JSON.stringify([s.status, s.message])); }
// overdue: Home and the deal's next step say it of a due day that has passed, and of nothing else (lib/next_step.ts)
start({ presence_invoices: [invoice(IA, DA, { due_date: null })], presence_proposals: [], presence_form_submissions: [] });
{ const d = of(await list(), 'invoice'), h = await homeRow();
  ok('Q4 an invoice with no due date is unpaid, never overdue: on its card and in Home’s row', d?.undated === true && h?.when === '1 unpaid invoice', JSON.stringify([d?.undated, h?.when])); }
start(); db.tables.presence_invoices.push(invoice(uuid('8'), DB, { due_date: null, number: 43 })); db.tables.presence_proposals = [];
{ const h = await homeRow(); ok('Q5 …and with one of each, the row calls both what both are', h?.when === '2 unpaid invoices and 1 quiet enquiry', JSON.stringify(h?.when)); }
start(); ok('Q6 one with a due day is overdue as before', of(await list(), 'invoice')?.undated === undefined && /1 overdue invoice/.test((await homeRow())?.when || ''));

// the name it goes out under is on the list, and a reply comes back to the studio's Inbox, on that person
const { handleInboundEmail } = await import(`${P}/routes/inbound_email.ts`);
const comesBack = async (from, to, text) => {
  const payload = JSON.stringify({ type: 'email.received', data: { from, to: [to], subject: 'Re: hello', text, message_id: `<${crypto.randomUUID()}@mail.example>`, dmarc: 'pass', headers: {} } }), id = 'msg_1', ts = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(INBOUND_SECRET.slice(6)), (c) => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${payload}`)))));
  return await quiet(() => handleInboundEmail(new Request('https://x.test/email/inbound', { method: 'POST', body: payload, headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` } })));
};
for (const [kind, whose] of [['invoice', 'ana@juniper.example'], ['proposal', 'ben@cole.example'], ['enquiry', 'lena@ortiz.example']]) {
  start();
  const from = (await list()).data?.from, s = await press(kind), sent = mail.out.at(-1);
  ok(`R1 ${kind}: it goes out under the business’s name, the one the list shows, and a reply is addressed to the studio’s Inbox`, s.status === 200 && from === 'Pine Studio' && /^"Pine Studio" </.test(sent?.from || '') && sent.reply_to === `${STUDIO}@in.example`, JSON.stringify([from, sent?.from, sent?.reply_to]));
  const before = db.tables.presence_support_requests.length, r = await comesBack(whose, sent?.reply_to || '', 'Yes please, Tuesday works.');
  const now = db.tables.presence_support_requests.slice(before), key = kind === 'enquiry' ? uid(8) : whose;   // Lena has a sign-in, so the Inbox keeps hers under that, as their portal reads it
  ok(`R2 …and when they answer it, it lands in the Inbox as theirs, not in Didn’t land`, r.status === 200 && now.length === 1 && now[0].site_id === STUDIO && now[0].requester === key && /Tuesday works/.test(now[0].body || '') && db.tables.presence_inbound_held.length === 0, JSON.stringify([r.status, now.map((x) => [x.requester, x.body]), db.tables.presence_inbound_held.length]));
}
start({ presence_identity: [{ site_id: STUDIO, business_name: '' }] });
{ const from = (await list()).data?.from || ''; await press('invoice'); const sent = /^"?([^"<]+?)"? </.exec(mail.out.at(-1)?.from || '')?.[1];
  ok('R4 with a name on the account and none in Settings, the list names whoever the email goes out under', !!sent && from.split(', because')[0] === sent, JSON.stringify([from, mail.out.at(-1)?.from])); }   // builder 860 sends it under the account's name
start({ ...NAMELESS });
{ const from = (await list()).data?.from || ''; await press('invoice'); const sent = /^"?([^"<]+?)"? </.exec(mail.out.at(-1)?.from || '')?.[1];
  ok('R3 with no business name on file it goes out under the platform’s, and the list says so, and why', !!sent && from === `${sent}, because your business has no name in Settings yet`, JSON.stringify([from, mail.out.at(-1)?.from])); }

// ═══ E. only what the record holds, and a failed read is said ═══
const numbersIn = (t) => [...String(t || '').matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, ''));
start();
{
  const r = await list(), inv = of(r, 'invoice'), pro = of(r, 'proposal'), enq = of(r, 'enquiry');
  ok('E1 the invoice draft: its number, amount, title and due day, and no other figure', /invoice #0042 for \$650\.00 \(Homepage design\) was due on November 8/.test(inv?.body || '') && numbersIn(inv?.body).every((n) => ['0042', '650.00', '8'].includes(n)), inv?.body);
  ok('E2 the proposal draft: its title, the day it went and the day it runs out, and no other figure', /We sent our proposal, “Website refresh”, on October 26\. It’s good until November 25/.test(pro?.body || '') && numbersIn(pro?.body).every((n) => ['26', '25'].includes(n)), pro?.body);
  ok('E3 the enquiry draft: the day they wrote, and no other figure', /On November 14 you sent us a message/.test(enq?.body || '') && numbersIn(enq?.body).every((n) => ['14'].includes(n)), enq?.body);
  ok('E4 it greets by the name on file and signs with the business’s name', [['Ana', inv], ['Ben', pro], ['Lena', enq]].every(([n, d]) => d?.body.startsWith(`Hi ${n},`) && d.body.endsWith('Pine Studio')));
  ok('E5 no agreement, earlier reminder, phone call or apology it can’t know about', (r.data?.drafts || []).length === 3 && r.data.drafts.every((d) => !/as agreed|agreement|remind(ed|er)|we (called|phoned|spoke)|sorry|haven’t (replied|heard|answered)|as promised/i.test(d.body)), r.data?.drafts.map((d) => d.body).join('\n---\n'));
  ok('E6 “opened” only when the page was opened', / It’s been opened\.$/.test(pro?.why || ''), pro?.why);
}
start({ presence_proposals: [proposal(PB, DB, { first_viewed_at: null, title: '' })], presence_contacts: [contact(CA, '', 'ana@juniper.example'), contact(CB, 'Ben Cole', 'ben@cole.example')], presence_invoices: [invoice(IA, DA, { due_date: null, title: 'Invoice', number: null, late_fee_cents: 2500 })], ...NAMELESS });
{
  const r = await list(), inv = of(r, 'invoice'), pro = of(r, 'proposal');
  ok('E7 no due date on file: it says the day it was sent, never a due date', /We sent your invoice for \$650\.00 on November 1,/.test(inv?.body || '') && !/due/.test(inv.body), inv?.body);
  ok('E8 a late fee on it is said, with its amount', /includes a late fee of \$25\.00/.test(inv?.body || ''));
  ok('E9 no name on file: “Hi,”; no business name: no name under “Thank you,”', inv?.body.startsWith('Hi,') && inv.body.endsWith('Thank you,'));
  ok('E10 a proposal with no title and never opened says neither', !!pro && !/“”|undefined|null/.test(pro.subject + pro.body + pro.why) && / It hasn’t been opened yet\.$/.test(pro.why), JSON.stringify([pro?.why, pro?.body]));
}
start({ presence_invoices: [invoice(IA, DA, { amount_cents: 45000 }), invoice(uuid('8'), DA, { payment_for: IA, status: 'paid', paid_at: day(-10), amount_cents: 20000, number: 43 })] });
ok('E11 part of it paid: what is left, said as what is left', /There’s \$450\.00 left to pay on your invoice #0042/.test(of(await list(), 'invoice')?.body || ''));
// The evening run (scripts/evening-suites.txt) moves every moment here on to the evening by itself, so it leaves out the
// two checks that hold a moment of their own: this one, and G1's saved answers
const EVENING = Deno.env.get('PINNED_AT') === 'evening';
start({}, '2026-11-21T06:30:00Z');   // 10:30 pm on Friday in Burbank: already Saturday in London
if (!EVENING) {
  const r = await list();
  ok('E12 late in the evening it is still the studio’s day: twelve days late, not thirteen', /12 days ago/.test(of(r, 'invoice')?.why || '') && /in 5 days/.test(of(r, 'proposal')?.why || ''), JSON.stringify([of(r, 'invoice')?.why, of(r, 'proposal')?.why]));
}
// the subject is on the card, so it is part of what was OKed: one that moved on at midnight isn't sent in its place
if (!EVENING) {
  start({}, '2026-11-25T07:59:00Z');   // 11:59 pm on November 24 in Burbank
  const d = of(await list(), 'proposal'); moveTo('2026-11-25T08:01:00Z');
  const s = await send(d?.key, d?.body);
  ok('E25 the subject changed since the list was opened: nothing goes, and the fresh card comes back', /on November 25/.test(d?.subject || '') && s.status === 409 && s.error === 'changed' && /runs out today/.test(s.draft?.subject || '') && mail.out.length === 0, JSON.stringify([d?.subject, s.status, s.error, s.draft?.subject, mail.out[0]?.subject]));
  const old = await send(d?.key, d?.body, owner, [d?.to.email]);
  ok('E25a …and a page from before this, which sends none, still works', old.status === 200 && mail.out.length === 1, JSON.stringify([old.status, old.message]));
}
start({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { status: 'replied', created_at: day(-12), fields: { __studio_replies: [{ body: 'Yes we do.', at: day(-7) }] } })] });
ok('E13 an enquiry the studio answered a week ago: it says you wrote back, on that day', /On November 13 we wrote back to you about your message/.test(of(await list(), 'enquiry')?.body || ''));
// the studio's own note on the enquiry, which the Inbox keeps there and never sends: whoever presses Send sees it first
const noted = (body, at, more = {}) => ({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { ...more, fields: { ...(more.fields || {}), __studio_note: { body, at } } })] });
start(noted('Called back,\n  wants a quote in March', day(-1)));
{
  const d = of(await list(), 'enquiry');
  ok('E23 the studio’s own note on an enquiry is on its card, with its day', d?.why === 'They wrote November 14. There’s no reply on record. Your note of November 19: “Called back, wants a quote in March”', d?.why);
  await send(d?.key, d?.body);
  ok('E23a …and never in what goes to them', mail.out.length === 1 && !/March|note of/.test(JSON.stringify([d.subject, d.body, d.quote, mail.out[0]])));
}
start(noted('Asked for the logo files', day(-9), { status: 'replied', created_at: day(-12), fields: { __studio_replies: [{ body: 'Yes we do.', at: day(-7) }] } }));
ok('E23b a note from before the studio’s last reply is old news', of(await list(), 'enquiry')?.why === 'You replied November 13. Nothing back in your Inbox since.', of(await list(), 'enquiry')?.why);
start(noted('Rang, no answer', day(-2), { status: 'replied', created_at: day(-12), fields: { __studio_replies: [{ body: 'Yes we do.', at: day(-7) }] } }));
ok('E23c …and one from since is there', / Your note of November 18: “Rang, no answer”$/.test(of(await list(), 'enquiry')?.why || ''), of(await list(), 'enquiry')?.why);
for (const [what, long, end] of [['words', 'They want online booking, a page for each dentist and new photos. '.repeat(5), '…”'], ['pictures', `${'a'.repeat(138)}${'😀'.repeat(10)}`, 'a😀…”']]) {
  start(noted(long, day(-1)));
  const why = of(await list(), 'enquiry')?.why || '', said = why.split(': “')[1] || '';
  ok(`E23d a long note of ${what} is cut short, and between letters`, said.endsWith(end) && [...said].length <= 142 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(why), said);
}
for (const [what, body, at] of [['cleared', '  \n ', day(-1)], ['with no day to it', 'Rang them', '']]) { start(noted(body, at)); ok(`E23e a note that is ${what} says nothing`, of(await list(), 'enquiry')?.why === 'They wrote November 14. There’s no reply on record.', of(await list(), 'enquiry')?.why); }
// nothing on file says who a proposal was sent to, or who opened it or signed: after the deal's contact changes, the new one isn't told it was them
start({ presence_invoices: [invoice(IA, DA, { purpose: 'deposit', title: 'Deposit', due_date: null, mint_key: `agreement-deposit:${uuid('0')}` })], presence_contracts: [agreement(DA, 'signed', { id: uuid('0'), signed_at: day(-12) })] });
{
  db.tables.presence_contacts.push(contact(uuid('4'), 'Kim Park', 'kim@juniper.example'), contact(uuid('5'), 'Jo Bell', 'jo@cole.example')); rowIn('presence_deals', DA).contact_id = uuid('4'); rowIn('presence_deals', DB).contact_id = uuid('5');
  const r = await list(), pro = of(r, 'proposal'), inv = of(r, 'invoice');
  ok('E24 the deal’s contact changed: the new one isn’t told the proposal was sent to them, nor called the one who opened it', pro?.to.email === 'jo@cole.example' && !/sent you|They/.test(pro.body + pro.why), JSON.stringify([pro?.why, pro?.body]));
  ok('E24a …nor that they signed the agreement a deposit goes with', inv?.to.email === 'kim@juniper.example' && !/You signed|They signed/.test(inv.body + inv.why), JSON.stringify([inv?.why, inv?.body]));
  Object.assign(rowIn('presence_invoices', IA), { amount_cents: 45000 }); db.tables.presence_invoices.push(invoice(uuid('8'), DA, { payment_for: IA, status: 'paid', paid_at: day(-9), amount_cents: 20000, number: 43 }));
  const part = of(await list(), 'invoice');
  ok('E24b …and with part of it paid, what is still open is the rest of it', /There’s \$450\.00 left to pay on your deposit invoice #0042\. Our agreement was signed on November 8, and the rest is still open on our side\./.test(part?.body || ''), part?.body);
}
// someone here wrote to them by hand, or called: the card says so, so a follow-up doesn't land on top of it unnoticed
start({ presence_deal_events: [logged(DA, 'email', day(-1)), logged(DA, 'call', day(-9)), logged(DB, 'meeting', day(-3)), logged(DB, 'note', day(-1))] });
{
  const r = await list();
  ok('E16 an email, a call or a meeting logged lately is said beside the draft, the newest one', / You emailed them yesterday\.$/.test(of(r, 'invoice')?.why || '') && / You met with them November 17\.$/.test(of(r, 'proposal')?.why || ''), JSON.stringify([of(r, 'invoice')?.why, of(r, 'proposal')?.why]));
}
start({ presence_deal_events: [logged(DA, 'email', day(-15)), logged(DB, 'removed', day(-1)), logged(DB, 'email', day(-1), { occurred_at: day(-40) })] });
ok('E17 …not one from long ago, however lately it was typed in, nor one taken off', (await list()).data?.drafts.every((d) => !/ You (emailed|called|met)/.test(d.why)) === true);
// a deposit the studio asked for by hand went to them in an email of its own: no agreement holds it, and its days count from that email
const A1 = uuid('0'), A2 = '99999999-0000-4000-8000-000000000001', A3 = '99999999-0000-4000-8000-000000000002', ago = (n) => ({ signed_at: day(-n) }), a = (id, status, more = {}) => agreement(DA, status, { id, ...more });
const deposit = (more = {}) => ({ presence_invoices: [invoice(IA, DA, { purpose: 'deposit', title: 'Deposit', due_date: null, ...more })] });
const wentWith = (invoiceId, detail = { auto: 'contract_send' }) => ({ id: crypto.randomUUID(), deal_id: DA, site_id: STUDIO, kind: 'invoice_sent', actor: 'x', actor_kind: 'client', created_at: day(-19), detail: { invoice_id: invoiceId, amount_cents: 65000, purpose: 'deposit', ...detail } });
for (const [name, rows, events] of [['with no agreement', [], []], ['with an agreement out and not signed', [a(A1, 'sent')], []], ['with an agreement signed yesterday', [a(A1, 'signed', ago(1))], []], ['with an agreement taken back', [a(A1, 'voided')], []],
  ['its own sending on the deal’s history, and another deposit’s beside it', [a(A1, 'sent')], [wentWith(IA, {}), wentWith(uuid('8'))]]]) {
  start({ ...deposit(), presence_contracts: rows, presence_deal_events: events });
  const d = of(await list(), 'invoice');
  ok(`E19 a deposit asked for by hand, ${name}, is asked for, counting from the day it was sent`, /^Sent November 1, with no due date\./.test(d?.why || '') && /^We sent your deposit invoice #0042 for \$650\.00 on November 1,/m.test(d?.body || ''), JSON.stringify([d?.why, left(await list(), 'invoice')?.why]));
}
// a due date that passed while they were still deciding: they get two days with it, then it is asked for by its date
for (const [n, want] of [[1, false], [2, true]]) {
  start({ ...deposit({ due_date: ymd(-12), mint_key: `agreement-deposit:${A1}` }), presence_contracts: [a(A1, 'signed', ago(n))] });
  const d = of(await list(), 'invoice');
  ok(`E19a a deposit past its due date, its agreement signed ${n} day${n > 1 ? 's' : ''} ago, is ${want ? '' : 'not '}asked for`, !!d === want && (!want || /was due on November 8/.test(d.body)), JSON.stringify([d?.why, left(await list(), 'invoice')?.why]));
}
// one the app made as an agreement went out waits for that one, or for the one that took its place. Never one they signed before it was made
{
  const waits = /They haven’t signed the agreement it goes with yet\./, off = /The agreement it came with isn’t out any more/;
  for (const [name, rows, want] of [['signed twelve days ago', [a(A1, 'signed', ago(12))], true], ['signed yesterday, after an earlier one', [a(A2, 'signed', ago(30)), a(A1, 'signed', ago(1))], null], ['signed six days ago', [a(A1, 'signed', ago(6))], null], ['still out, after an earlier one was signed', [a(A2, 'signed', ago(30)), a(A1, 'sent')], waits],
    ['signed twelve days ago, with new work’s agreement out', [a(A1, 'signed', ago(12)), a(A2, 'sent')], true], ['still out, and replaced by a later one signed twelve days ago', [a(A1, 'sent'), a(A2, 'signed', { ...ago(12), created_at: day(-15) })], true], ['still out, and replaced by a later one that is out too', [a(A1, 'sent'), a(A2, 'sent', { created_at: day(-15) })], waits],
    ['taken back', [a(A1, 'voided')], off], ['taken back, and the corrected one signed twelve days ago', [a(A1, 'voided'), a(A2, 'signed', ago(12))], true], ['not there any more', [], off],
    ['taken back, after an earlier one was signed', [a(A2, 'signed', ago(60)), a(A1, 'voided')], off], ['taken back, after an earlier one was signed, with the corrected one out', [a(A2, 'signed', ago(60)), a(A1, 'voided'), a(A3, 'sent')], waits],
    ['taken back, after an earlier one was signed, and the corrected one signed twelve days ago', [a(A2, 'signed', ago(60)), a(A1, 'voided'), a(A3, 'signed', ago(12))], true]]) {
    // the same for one made before the app kept that key: the deal's history says it went with an agreement, though not which
    for (const [how, more, events] of [['', { mint_key: `agreement-deposit:${A1}` }, []], [', known by the deal’s history', { mint_key: null }, [wentWith(IA)]]]) {
      if (how && /new work|yesterday, after/.test(name)) continue;   // without the key, nobody can say which of two is its own
      start({ ...deposit(more), presence_contracts: rows, presence_deal_events: events });
      const r = await list(), d = of(r, 'invoice'), why = left(r, 'invoice')?.why || '';
      ok(`E19b a deposit that came with an agreement ${name}${how} is ${want === true ? '' : 'not '}asked for${want && want !== true ? ', and the list says why' : ''}`, want === true ? !!d : !d && (want ? want.test(why) : why === ''), JSON.stringify([d?.why, why]));
      if (want === true) ok(`E19c …and it counts from the day they signed, never from the day the agreement went out (${name}${how})`, /^Signed November 8, with no due date on this\./.test(d?.why || '') && /Our agreement was signed on November 8, and your deposit invoice #0042 for \$650\.00 is still open on our side\./.test(d?.body || '') && !/We sent/.test(d?.body || ''), JSON.stringify([d?.why, d?.body]));
    }
  }
}
start({ presence_invoices: [invoice(IA, DA, { amount_cents: 1500, late_fee_cents: 2500 }), invoice(uuid('e'), DA, { status: 'paid', payment_for: IA, amount_cents: 11000, paid_at: day(-9), number: null })] });
{ const b = of(await list(), 'invoice')?.body || ''; ok('E20 with part of it paid, what is left isn’t said to include the whole late fee', /\$15\.00 left to pay/.test(b) && !/late fee/.test(b), b); }
start({ presence_deals: [deal(DA, CA), deal(DB, CB, { stage: 'won' })], presence_proposals: [proposal(PB, DB), proposal(uuid('f'), DB, { status: 'accepted', sent_at: day(-50), created_at: day(-51), decided_at: day(-48), expires_at: day(-20) })] });
ok('E21 new work proposed on a deal already won, after they accepted the first, is still drafted', !!of(await list(), 'proposal'));
// deleted, then added again: the old deletion stays on file, and the person is here
start({ presence_deals: [deal(DA, CA, { converted_client_id: CLIENT_A }), deal(DB, CB)], presence_contacts: [contact(CA, 'Ana Ruiz', 'ana@juniper.example', { client_id: CLIENT_A }), contact(CB, 'Ben Cole', 'ben@cole.example')], presence_deleted_customers: [{ id: uuid('3'), studio_site_id: STUDIO, client_id: CLIENT_A, email: 'ana@juniper.example', name: 'Ana Ruiz', deleted_at: day(-30), restored_at: null, closed_at: null }], presence_service_links: [link(CLIENT_A, 'ended'), link(CLIENT_A)] });
ok('E22 a customer deleted and later added again is a customer', !!of(await list(), 'invoice'), JSON.stringify(left(await list(), 'invoice')));
db.tables.presence_service_links = [link(CLIENT_A, 'ended'), link(CLIENT_A, 'active', { agency_site_id: OTHER })];
ok('E22a …and one whose contact alone came back is still deleted, whoever else they are a customer of', !of(await list(), 'invoice'), JSON.stringify(left(await list(), 'invoice')));
// a failed read, one at a time: said, and never an empty list that looks like "nothing to send"
{
  start();
  db.log = [];
  await list();
  const read = [...new Set(db.log.filter((c) => c.method === 'GET' && c.url.startsWith('/rest/v1/')).map((c) => c.url.slice('/rest/v1/'.length).split('?')[0]))].filter((t) => t !== 'presence_agency_members');
  const bad = [];
  for (const t of read) {
    start(); db.fail.add(t);
    const r = await list().catch((e) => ({ status: e?.name === 'ReadFailed' ? 502 : 500 }));
    const said = r.status === 502 || (r.status === 200 && r.data.failed.length > 0 && r.data.failed.every((k) => !r.data.drafts.some((d) => d.kind === k)));
    if (!said) bad.push(`${t} (${r.status} ${JSON.stringify(r.data?.failed)} ${(r.data?.drafts || []).length} drafts)`);
  }
  ok(`E14 each of the ${read.length} tables it reads, failed one at a time, is said`, read.length >= 12 && bad.length === 0, bad.join(' | ') || read.join(', '));
}
// whose sign-in a message is kept under is asked of the sign-in service: one that's gone is nobody, one that can't be asked is a failed read
start({ presence_support_requests: [signedInNote(uuid('8')), signedInNote(uid(9)), signedInNote(uid(7), { client_id: CLIENT_A }), signedInNote(uid(8), { updated_at: day(-9), created_at: day(-9) })] });
ok('E14b a message from someone else’s sign-in, from another customer, from one that’s gone, or from before they wrote, holds nothing back', !!of(await list(), 'enquiry'), JSON.stringify(left(await list(), 'enquiry')));
for (const [name, table] of [['the customer who wrote', 'clients'], ['who has a place on a customer’s account', 'presence_site_members'], ['what was said in the Inbox', 'presence_support_messages'], ['what was said in a project', 'presence_project_messages']]) {
  start({ presence_support_requests: [signedInNote(uid(7), { client_id: CLIENT_A })] }); db.fail.add(table);
  const r = await list();
  ok(`E14c …and when ${name} can’t be read, the enquiries are named as unread, never as quiet`, r.status === 200 && r.data.failed.includes('enquiry') && !of(r, 'enquiry') && !!of(r, 'invoice'), JSON.stringify([r.status, r.data?.failed]));
}
{
  // someone wrote under a sign-in that no row of ours knows, and the sign-in service can't be asked: it may have been her. Nothing else waits for that
  const unknown = { presence_support_requests: [signedInNote('77777777-0000-4000-8000-000000000001')] };
  start(unknown); gate.missing = 'sign-ins';
  const r = await list(), inv = await press('invoice'), pro = await press('proposal');
  ok('E14d when nobody can say whose sign-in a message is under, the enquiry is held and says so, and the other two still go', r.status === 200 && !of(r, 'enquiry') && /^We couldn’t check whether they’ve written to you since\./.test(left(r, 'enquiry')?.why || '') && r.data.failed.join() === 'enquiry' && inv.status === 200 && pro.status === 200 && mail.out.length === 2, JSON.stringify([left(r, 'enquiry')?.why, r.data?.failed, inv.status, pro.status]));
  start(); const d = of(await list(), 'enquiry'); db.tables.presence_support_requests.push(...unknown.presence_support_requests); gate.missing = 'sign-ins';
  const s = await send(d?.key, d?.body); gate.missing = '';
  const again = await press('enquiry');
  ok('E14e …Send on that one stops too, and goes once the answer is that it was someone else', s.status === 409 && /couldn’t check whether they’ve written/.test(s.message || '') && again.status === 200 && mail.out.length === 1, JSON.stringify([s.status, s.message, again.status, again.message]));
  start(unknown); gate.missing = 'sign-ins never';
  const began = performance.now(), slow = await list(), took = performance.now() - began; gate.missing = '';
  ok('E14g a sign-in service that never answers holds the list up for a few seconds at most, and only the enquiry', took < 8000 && slow.data?.drafts.length === 2 && /couldn’t check whether/.test(left(slow, 'enquiry')?.why || ''), JSON.stringify([Math.round(took), slow.data?.drafts?.length]));
  start(unknown); gate.missing = 'sign-ins'; const atHome = await home(); gate.missing = '';
  ok('E14h …and Home counts the two, and says that part of its list couldn’t be read', /2 messages/.test(atHome.row[0]?.what || '') && atHome.data?.partial === true, JSON.stringify([atHome.row[0]?.what, atHome.data?.partial]));
  // the studio answers people every day. Its own team is on record, so that asks nobody anything and holds nothing back
  start(); talk('zed@else.example', [[owner.userId, day(-1)], [who('manager').userId, day(-2)]]); gate.missing = 'sign-ins'; asked.length = 0;
  const team = await list(); gate.missing = '';
  ok('E14i the studio’s own answers to other people ask the sign-in service nothing, and hold nothing back', !!of(team, 'enquiry') && asked.length === 0, JSON.stringify([left(team, 'enquiry')?.why, asked.length]));
  start({ presence_support_requests: Array.from({ length: 25 }, () => signedInNote(crypto.randomUUID())) }); gate.missing = 'sign-ins'; asked.length = 0;
  await list(); gate.missing = '';
  ok('E14j a sign-in service that is down is asked about ten of twenty-five, and not about the rest', asked.length === 10, String(asked.length));
  start({ presence_support_requests: [{ ...unknown.presence_support_requests[0], created_at: day(-8) }], presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', { created_at: day(-12), status: 'replied', fields: { __studio_replies: [{ body: 'x', at: day(-6) }] } })] }); gate.missing = 'sign-ins';
  const earlier = await list(); gate.missing = '';
  ok('E14k a message from before the studio’s own reply is no answer to it, whoever wrote it', !!of(earlier, 'enquiry') && earlier.data.failed.length === 0, JSON.stringify([left(earlier, 'enquiry')?.why, earlier.data?.failed]));
  // sixty people at customers wrote this week. Their rows say who they are, so the sign-in service isn't asked about one of them
  const many = Array.from({ length: 60 }, (_, i) => [crypto.randomUUID(), `p${i}@customer.example`]);
  start({ presence_support_requests: many.map(([n]) => signedInNote(n, { client_id: CLIENT_A })), presence_site_members: many.map(([n, e]) => seat(n, e)) }); asked.length = 0;
  const l = await list();
  ok('E14f sixty customers’ people wrote: their own rows say who they are, and the sign-in service isn’t asked once', !!of(l, 'enquiry') && asked.length === 0, JSON.stringify([!!of(l, 'enquiry'), asked.length]));
}
{
  // and for someone with a whole history: an old merge, another address, a lost deal, a call long ago, another enquiry, and other people's messages, seats, disputes and deletions
  start({ presence_contacts: [contact(CA, 'Ana Ruiz', 'ana@juniper.example'), contact(CB, 'Ben Cole', 'ben@cole.example'), contact(CL, 'Lena Ortiz', 'lena@ortiz.example', { client_id: CLIENT_L, deleted_at: day(-100), merged_into: CL2, merge_record: { into: CL2 } }), contact(CL2, 'Lena Ortiz', HOME)],
    presence_person_emails: [alsoAt('lena@third.example', { contact_id: CL2 })], presence_deals: [deal(DA, CA), deal(DB, CB, { stage: 'proposal' }), deal(uuid('8'), CL2, { stage: 'lost', created_at: day(-400), updated_at: day(-1) }), deal(uuid('9'), CB, { stage: 'won' })],
    presence_deal_events: [{ id: uuid('8'), deal_id: uuid('8'), site_id: STUDIO, kind: 'stage_change', actor: 'x', actor_kind: 'client', created_at: day(-390), from_stage: 'proposal', to_stage: 'lost', detail: {} }],
    presence_deleted_customers: [deletedCustomer(CLIENT_L, 'gone@customer.example', 40)], presence_agency_clients: [{ site_id: SITE_A, agency_id: AG, status: 'archived' }],
    presence_money_returns: [{ id: uuid('8'), site_id: STUDIO, invoice_id: uuid('8'), deal_id: uuid('9'), kind: 'dispute', status: 'open', happened_at: day(-2), amount_cents: 100 }], presence_invoices: [invoice(IA, DA), invoice(uuid('8'), uuid('9'), { status: 'paid', paid_at: day(-20), number: 44 })],
    presence_site_members: [seat(uid(7), 'pat@customer.example')] });
  talk(uid(7), [[uid(7), day(-1)], [owner.userId, day(-1)]], { client_id: CLIENT_A });
  await list(); db.log = []; const whole = await list();
  const urls = [...new Set(db.log.filter((c) => c.method === 'GET' && c.url.startsWith('/rest/v1/') && !c.url.startsWith('/rest/v1/presence_agency_members?agency_id')).map((c) => c.url))], bad = [];
  for (const url of urls) {
    gate.url = url; const r = await list(); gate.url = '';
    if (!(r.status === 502 || (r.status === 200 && r.data.failed.length > 0 && r.data.failed.every((k) => !r.data.drafts.some((d) => d.kind === k))))) bad.push(`${url.slice(9, 170)} (${r.status} ${JSON.stringify(r.data?.failed)})`);
  }
  ok(`E14l someone with a whole history: each of the ${urls.length} requests, failed one at a time, is said`, !!of(whole, 'enquiry') && urls.length > 40 && urls.some((x) => x.startsWith('/rest/v1/clients?select=id&id=in.')) && bad.length === 0, JSON.stringify([left(whole, 'enquiry')?.why, urls.length, bad.slice(0, 4)]));
}
start(); db.fail.add('presence_proposals');
{
  const r = await list();
  ok('E15 proposals that can’t be read are named, and the other two still wait', JSON.stringify(r.data?.failed) === '["proposal"]' && r.data.drafts.length === 2, JSON.stringify(r.data?.failed));
}
// the first day and the last of each case, on the studio's own calendar
{
  const inv = (more) => ({ presence_invoices: [invoice(IA, DA, more)] }), pro = (more, notes) => ({ presence_proposals: [proposal(PB, DB, more)], ...(notes ? { presence_plan_notices: notes } : {}) });
  const enq = (more) => ({ presence_form_submissions: [enquiry(EL, 'Lena Ortiz', 'lena@ortiz.example', more)] }), said = (n) => ({ status: 'replied', fields: { __studio_replies: [{ body: 'x', at: day(n) }] } });
  const went = (n) => [notice(`remind:${PB}`, day(n), { headline: 'Reminder sent: Proposal' })];
  for (const [what, more, kind, there] of [
    ['an invoice one day late, when the studio waits two', inv({ due_date: ymd(-1) }), 'invoice', false],
    ['an invoice two days late', inv({ due_date: ymd(-2) }), 'invoice', true],
    ['an invoice with an old date that only went out yesterday', inv({ first_sent_at: day(-1), updated_at: day(-1) }), 'invoice', false],
    ['an invoice with no due date, eight days after it went', inv({ due_date: null, first_sent_at: day(-8), updated_at: day(-8) }), 'invoice', false],
    ['an invoice with no due date, nine days after it went', inv({ due_date: null, first_sent_at: day(-9), updated_at: day(-9) }), 'invoice', true],
    // recording part of an invoice gives it a pay link, sent or not: only the day it first went out says it was sent
    ['a late invoice nobody ever sent, with part of it paid', { presence_invoices: [invoice(IA, DA, { first_sent_at: null, amount_cents: 45000 }), invoice(uuid('8'), DA, { payment_for: IA, status: 'paid', paid_at: day(-10), amount_cents: 20000, number: 43 })] }, 'invoice', false],
    ['the same with no due date, which would have to say when it went', inv({ first_sent_at: null, due_date: null }), 'invoice', false],
    ['a proposal with eight days left', pro({ expires_at: day(8) }), 'proposal', false],
    ['a proposal with seven days left', pro({ expires_at: day(7) }), 'proposal', true],
    ['a proposal with no end date', pro({ expires_at: null }), 'proposal', false],
    ['a proposal whose automatic note can still go', pro({ sent_at: day(-10) }, []), 'proposal', false],
    ['a proposal whose automatic note went two days ago', pro({ sent_at: day(-10) }, went(-2)), 'proposal', false],
    ['a proposal whose automatic note went three days ago', pro({ sent_at: day(-10) }, went(-3)), 'proposal', true],
    ['a proposal reminded by hand six days ago', pro({ remind_count: 1, reminded_at: day(-6) }), 'proposal', false],
    ['a proposal reminded by hand eight days ago', pro({ remind_count: 1, reminded_at: day(-8) }), 'proposal', true],
    ['a proposal reminded twice already', pro({ remind_count: 2, reminded_at: day(-9) }), 'proposal', false],
    ['an enquiry from two days ago', enq({ created_at: day(-2) }), 'enquiry', false],
    ['an enquiry from three days ago', enq({ created_at: day(-3) }), 'enquiry', true],
    ['an enquiry from thirty days ago', enq({ created_at: day(-30) }), 'enquiry', true],
    ['an enquiry from thirty-one days ago', enq({ created_at: day(-31) }), 'enquiry', false],
    ['an enquiry the studio answered four days ago', enq({ created_at: day(-9), ...said(-4) }), 'enquiry', false],
    ['an enquiry the studio answered five days ago', enq({ created_at: day(-9), ...said(-5) }), 'enquiry', true],
    ['an old enquiry answered lately, sixty-one days after they wrote', enq({ created_at: day(-61), ...said(-8) }), 'enquiry', false],
  ]) { start(more); const r = await list(); ok(`E18 ${what} ${there ? 'has a draft' : 'has none'}`, r.status === 200 && !!of(r, kind) === there, JSON.stringify([of(r, kind)?.why, left(r, kind)?.why])); }
}

// ═══ F. on the record, Skip, and Home's row ═══
start();
{
  await press('invoice'); await press('proposal'); await press('enquiry');
  const onDeal = (id) => db.tables.presence_deal_events.filter((e) => e.deal_id === id);
  const ev = onDeal(DA)[0];
  ok('F1 the invoice’s email is on the deal, as other emails are: subject, words, who and when', onDeal(DA).length === 1 && ev.kind === 'note' && ev.detail.activity_kind === 'email' && ev.detail.via === 'app' && /still open on our side/.test(ev.detail.body) && ev.detail.subject === 'A gentle reminder: Homepage design ($650.00)' && ev.actor === 'owner@studio.test', JSON.stringify(onDeal(DA)));
  ok('F2 the proposal’s too', onDeal(DB).length === 1 && /good until November 25/.test(onDeal(DB)[0].detail.body));
  const e = rowIn('presence_form_submissions', EL);
  ok('F3 the enquiry keeps the reply and is marked Replied', e.status === 'replied' && e.fields.__studio_replies?.length === 1 && /check in/.test(e.fields.__studio_replies[0].body));
  ok('F4 the marks left behind hold no name, address or words', db.tables.presence_plan_notices.filter((n) => n.created_at >= NOW || /:now:|expiry:|:hand/.test(n.period)).every((n) => !/Ana|Ben|Lena|juniper|cole|ortiz/i.test(n.headline + n.body)));
  // an ask can be unsubscribed from, as the automatic ones can: in the email, in its plain-text half and with the mail app's own button. What they owe is no ask
  const to = (who) => mail.out.find((m) => m.to.startsWith(who)), offers = (m) => !!m && /unsubscribe/i.test(m.html) && /unsubscribe/i.test(m.text) && /^<https:/.test(m.headers['List-Unsubscribe'] || '') && m.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click';
  ok('F5 the proposal’s email can be unsubscribed from, like its automatic one, and the invoice’s can’t', offers(to('ben')) && !!to('ana') && !/unsubscribe/i.test(JSON.stringify(to('ana'))));
  ok('F5a so can the enquiry’s follow-up', offers(to('lena')), JSON.stringify(to('lena')?.headers));
  ok('F5b …and both end with the studio’s postal address', ['ben', 'lena'].every((w) => /1 Pine St, Burbank, CA 91502/.test(to(w)?.html || '') && /1 Pine St, Burbank, CA 91502/.test(to(w)?.text || '')), JSON.stringify([to('ben')?.text.slice(-160), to('lena')?.text.slice(-160)]));
  ok('F6 the proposal’s button opens that proposal', /href="https:\/\/app\.example\/sign\.html\?t=/.test(mail.out.find((m) => m.to.startsWith('ben'))?.html || ''));
  ok('F7 the enquiry’s email shows what they wrote', /online booking too/.test(mail.out.find((m) => m.to.startsWith('lena'))?.html || ''));
}
// someone unsubscribes in the moment between Send's own look at the list and the email: the one place that sends has the last word
for (const [kind, email] of [['proposal', 'ben@cole.example'], ['enquiry', 'lena@ortiz.example']]) {
  start();
  const d = of(await list(), kind);
  gate.before = (method, table) => { if (method === 'POST' && table === 'presence_plan_notices') { gate.before = null; db.tables.suppressed_emails.push({ email, reason: 'opt_out', scope: STUDIO, created_at: NOW }); } };
  const s = await send(d?.key, d?.body);
  ok(`F5c ${kind}: someone who unsubscribes as Send is pressed gets nothing, and no mark is left behind`, s.status === 409 && /can’t be emailed\. Nothing was sent/.test(s.message || '') && mail.out.length === 0 && !db.tables.presence_plan_notices.some((n) => /Drafts for your OK/.test(n.body)), JSON.stringify([s.status, s.message, mail.out.length]));
}
// an answer typed in the Inbox is an answer, not an ask, so it goes as it always did: to someone who unsubscribed too
start({ suppressed_emails: [{ email: 'lena@ortiz.example', reason: 'opt_out', scope: STUDIO, created_at: day(-3) }] });
{
  const r = await quiet(() => COM.handleFormReply(new Request('https://x.test/forms/reply', { method: 'POST', body: JSON.stringify({ body: 'Yes, we do.' }) }), owner.jwt, studio, owner, EL, {}));
  ok('F5d an answer from the Inbox still goes to someone who unsubscribed, with no unsubscribe on it', r.status === 200 && mail.out.length === 1 && !/unsubscribe/i.test(JSON.stringify(mail.out[0])), JSON.stringify([r.status, mail.out.length]));
}
start();
{
  const d = of(await list(), 'invoice');
  db.failMethod.set('presence_deal_events', 'POST');
  const s = await send(d?.key, d?.body);
  ok('F8 it went but couldn’t be kept on the record: both are said, and it is not offered again', s.status === 200 && s.data?.sent === true && s.data?.saved === false && /couldn’t/.test(s.message || '') && !of(await list(), 'invoice'), JSON.stringify(s));
}
start();
{
  const d = of(await list(), 'enquiry');
  gate.before = (m, t) => { if (m === 'PATCH' && t === 'presence_form_submissions') throw new TypeError('connection reset'); };
  const s = await send(d?.key, d?.body); gate.before = null;
  const more = await press('enquiry');
  ok('F8a the connection dropped once an enquiry’s email had gone: it says it went, and it is not offered again', s.status === 200 && s.data?.sent === true && s.data?.saved === false && /It went to lena@ortiz\.example/.test(s.message || '') && more.status === -1 && mail.out.length === 1, JSON.stringify([s.status, s.data, s.message, more.status, mail.out.length]));
}
start();
{
  const d = of(await list(), 'invoice');
  gate.lost = 'presence_deal_events';
  const s = await send(d?.key, d?.body), kept = db.tables.presence_deal_events.filter((e) => e.deal_id === DA);
  ok('F8b the record was written and its answer lost: tried again, and still kept once', s.status === 200 && s.data?.saved === true && kept.length === 1, JSON.stringify([s.status, s.data, kept.length]));
}
// Skip is Home's own Snooze: the draft's key, two weeks
start();
{
  const d = of(await list(), 'invoice');
  const s = await agency('POST', '/agency/needs-you/snooze', { key: d?.key, days: L.SKIP_DAYS });
  const r = await list();
  ok('F9 a skipped draft is gone, and the list says when it comes back', s.status === 200 && !of(r, 'invoice') && /^This one was skipped\. It comes back December 4/.test(left(r, 'invoice')?.why || '') && left(r, 'invoice')?.key === d?.key, JSON.stringify([s.status, left(r, 'invoice')]));
  const stop = await send(d?.key, d?.body);
  ok('F10 a skipped one can’t be sent from a window left open', stop.status === 409 && mail.out.length === 0, JSON.stringify([stop.status, stop.message]));
  Object.assign(rowIn('presence_invoices', IA), { amount_cents: 90000 });
  ok('F11 it comes back sooner when something changes', !!of(await list(), 'invoice'));
  Object.assign(rowIn('presence_invoices', IA), { amount_cents: 65000 });
  await agency('POST', '/agency/needs-you/wake', { key: d?.key });
  ok('F12 Undo brings it straight back', !!of(await list(), 'invoice'));
  await agency('POST', '/agency/needs-you/snooze', { key: d?.key, days: L.SKIP_DAYS });
  moveTo(day(15));
  ok('F13 …and so do two weeks', !!of(await list(), 'invoice'));
}
// Home's one row
start();
{
  const h = await home();
  ok('F14 Home has one row for them, with how many and what they are', h.status === 200 && h.row.length === 1 && h.row[0].name === 'Drafts for your OK' && /3 messages/.test(h.row[0].what) && /1 proposal running out, 1 overdue invoice and 1 quiet enquiry/.test(h.row[0].when) && h.row[0].href === '/agency.html#drafts', JSON.stringify([h.status, h.row, Object.keys(h.data || {})]));
  ok('F15 reading Home sends nothing', mail.out.length === 0);
  await press('invoice');
  ok('F16 …and the count follows a send at once', /2 messages/.test((await home()).row[0]?.what || ''));
}
start({ presence_invoices: [], presence_proposals: [], presence_form_submissions: [] });
{ const h = await home(); ok('F17 nothing to OK: no row', h.status === 200 && h.row.length === 0); }
start(); db.fail.add('presence_proposals');
{ const h = await home(); start(); const well = await home(); start(); db.fail.add('suppressed_emails'); const only = await home();
  ok('F18a …and says it for a list only the drafts need, never “nothing” (all well, it doesn’t)', well.data?.partial === false && well.row.length === 1 && only.data?.partial === true && only.row.length === 0, JSON.stringify([well.data?.partial, well.row.length, only.data?.partial, only.row.length]));
  ok('F18 a read that failed: Home says part of its list couldn’t be read', h.status === 200 && h.data?.partial === true && !/3 messages/.test(h.row[0]?.what || ''), JSON.stringify([h.data?.partial, h.row])); }
start(); gate.missing = 'presence_needs_snoozes';
{ const [h, r] = [await home(), await list()];
  ok('F18b a database with no Snooze yet holds nothing back: the drafts are there, and Home’s list is whole', r.status === 200 && r.data?.drafts.length === 3 && h.data?.partial === false && h.row.length === 1, JSON.stringify([r.status, r.data?.drafts?.length, h.data?.partial, h.row.length])); }
start(); db.fail.add('presence_needs_snoozes');
{ const r = await list(); ok('F18c …but skips that couldn’t be read are a failed read, never a skipped message offered again', r.status === 502 && r.error === 'read_failed', JSON.stringify([r.status, r.error])); }
start();
{
  await agency('POST', '/agency/needs-you/snooze', { key: 'drafts:own', days: 7 });
  const asleep = await home();
  // an invoice that is late enough only tomorrow
  db.tables.presence_deals.push(deal(uuid('8'), uuid('9'))); db.tables.presence_contacts.push(contact(uuid('9'), 'Cy Park', 'cy@park.example'));
  db.tables.presence_invoices.push(invoice(uuid('8'), uuid('8'), { due_date: ymd(-1), number: 50 }));
  AGENCY.forgetKeptNeeds();
  const still = await home();
  moveTo(day(1, 16)); AGENCY.forgetKeptNeeds();
  const next = await agency('GET', `/agency/needs-you?today=${ymd(1)}&tzo=480`, null);
  ok('F20 Home’s row can be snoozed, and a newer draft wakes it the morning it is ready', asleep.row.length === 0 && asleep.data?.snoozed?.some((x) => x.key === 'drafts:own') && still.row.length === 0 && (next.data?.rows || []).some((x) => x.kind === 'drafts' && /4 messages/.test(x.what)), JSON.stringify([asleep.row, still.row, (next.data?.rows || []).map((x) => x.key)]));
}
start();
{ const h = await home('designer', 'designer'); ok('F19 a designer’s Home has no such row', h.status === 200 && h.row.length === 0); }

// ═══ G. the browser tests (tests/e2e/drafts-210.spec.ts) answer the page with this route's own words, never made-up ones ═══
{
  const DS = uuid('8'), CS = uuid('9'), IS = '11111111-2222-4333-8444-555555555507', DP = '11111111-2222-4333-8444-555555555508', CP = '11111111-2222-4333-8444-555555555509', IP = '11111111-2222-4333-8444-555555555510';
  // Ana, Ben and Lena each have one ready. Cy says they've paid, and Dee's was skipped yesterday
  const full = async () => {
    start({ presence_deals: [deal(DA, CA), deal(DB, CB, { stage: 'proposal' }), deal(DS, CS), deal(DP, CP)],
      presence_contacts: [contact(CA, 'Ana Ruiz', 'ana@juniper.example'), contact(CB, 'Ben Cole', 'ben@cole.example'), contact(CS, 'Cy Park', 'cy@park.example'), contact(CP, 'Dee Fox', 'dee@fox.example')],
      presence_invoices: [invoice(IA, DA), invoice(IS, DS, { number: 50, client_says_paid: { at: day(-1) } }), invoice(IP, DP, { number: 51, amount_cents: 120000 })] });
    const dee = (await list()).data?.drafts.find((d) => d.id === IP);
    db.tables.presence_needs_snoozes.push({ agency_id: AG, row_key: dee?.key, until: day(13), created_by: 'owner@studio.test', created_at: day(-1) });
    return await list();
  };
  const asSent = ({ status, ...body }) => ({ status, body });
  const say = async (kind, body, first) => { const d = of(await full(), kind); if (first) await first(); return asSent(await send(d.key, body || d.body)); };
  const out = { now: NOW, list: asSent(await full()), home: (await home()).row[0], sent: {}, stopped: {} };
  for (const k of ['proposal', 'invoice', 'enquiry']) out.sent[k] = await say(k);
  out.stopped.paid = await say('invoice', '', () => Object.assign(rowIn('presence_invoices', IA), { status: 'paid', paid_at: NOW }));
  out.stopped.accepted = await say('proposal', '', () => Object.assign(rowIn('presence_proposals', PB), { status: 'accepted', decided_at: NOW }));
  out.changed = await say('invoice', '', () => Object.assign(rowIn('presence_invoices', IA), { amount_cents: 80000 }));
  // the deal's contact is someone else now: Send hands back their card, and the next list has it too
  const kim = () => { db.tables.presence_contacts.push(contact(uuid('4'), 'Kim Park', 'kim@juniper.example')); rowIn('presence_deals', DA).contact_id = uuid('4'); };
  out.someone_else = await say('invoice', '', kim); out.list_someone_else = asSent(await list());
  out.may_have_gone = await say('enquiry', '', () => { mail.mode = 'no_answer'; });
  out.not_sent = await say('invoice', '', () => { mail.mode = 'refused'; });
  out.skip = asSent(await (async () => { const d = of(await full(), 'proposal'); return await agency('POST', '/agency/needs-you/snooze', { key: d.key, days: L.SKIP_DAYS }); })());
  await full(); db.fail.add('presence_proposals'); out.some_failed = asSent(await list());
  await full(); db.fail.add('presence_settings'); out.list_failed = asSent(await list());
  // a studio whose business has no name yet, and an invoice with no due date
  start({ ...NAMELESS, presence_invoices: [invoice(IA, DA, { due_date: null })] }); out.unnamed = asSent(await list());
  start({ presence_invoices: [], presence_proposals: [], presence_form_submissions: [] }); out.none = asSent(await list());
  start(); out.designer = asSent(await list(who('designer')));
  const text = JSON.stringify(out, null, 1) + '\n', file = new URL('../e2e/helpers/drafts-210.json', import.meta.url);
  if (Deno.args.includes('--update')) await Deno.writeTextFile(file, text);
  if (!EVENING) ok('G1 the browser tests’ answers are what this route says now (run this suite with --update and --allow-write after a change to its words)', (await Deno.readTextFile(file).catch(() => '')) === text);
  ok('G2 …and they cover what the screen shows', out.list.body.data.drafts.length === 3 && out.list.body.data.left_out.length === 2 && out.list.body.data.left_out.filter((l) => l.key).length === 1
    && Object.values(out.sent).every((x) => x.status === 200) && Object.values(out.stopped).every((x) => x.body.error === 'stopped') && out.changed.body.draft && out.someone_else.body.draft.to.name === 'Kim Park' && out.someone_else.body.draft.key === out.list.body.data.drafts[1].key && out.may_have_gone.body.error === 'may_have_gone' && out.not_sent.body.error === 'not_sent'
    && out.skip.body.data.until && out.some_failed.body.data.failed.length === 1 && out.list_failed.status === 502 && out.none.body.data.drafts.length === 0 && out.designer.status === 403 && out.home?.href === '/agency.html#drafts',
    JSON.stringify([out.list.body.data.left_out, out.may_have_gone, out.not_sent, out.some_failed.body.data?.failed]).slice(0, 700));
}
void AUTH;

restore();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) { console.log('FAILED:\n' + failed.map((f) => '  ' + f.n).join('\n')); Deno.exit(1); }
