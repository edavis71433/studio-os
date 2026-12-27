// ── Round eight: "Erase this person" and closing an account leave nobody behind ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/erase_and_closing_test.mjs
// The sixth full review (Dec 13 2026) found:
//   L13 #1  Erase found none of a person's messages when their email had an underscore in it
//   07 #4   Erase left their other addresses, emails sent to them, email from them that didn't
//           land, and messages they sent with a phone number and no email
//   07 #5   closing an account missed the tables made since item 205
//   L02 #1  after one failed write, the closing run's retry forgot the email, skipped four tables
//           and was still marked completed
//   L02 #9  a closing run that died part-way was stuck for good, and a failed sign-in lookup was
//           read as "no sign-in"
// Drives the real routes/erase_person.ts and commerce/deletion.ts on the in-memory PostgREST, which
// reads ilike as Postgres does (an underscore is any one letter).
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c, n = 1) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const SITE = uuid('a'), OTHER = uuid('b'), STUDIO = uuid('d'), CLIENT = uuid('c'), C1 = uuid('e', 1), C2 = uuid('e', 2), SIGNIN = uuid('f', 9);
const users = { 'jwt-owner': { id: SIGNIN, email: 'owner@bloom.example' } };
const db = installFakePostgrest({ users });
// the store answers every removal; a sign-in deleted is written down
const deletedSignIns = [];
let lookupFails = false;
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  if (u.pathname.startsWith('/storage/v1/')) return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/auth/v1/admin/users' && lookupFails) return new Response(JSON.stringify({ message: 'busy' }), { status: 503 });
  if (u.pathname.startsWith('/auth/v1/admin/users/') && method === 'DELETE') { deletedSignIns.push(u.pathname.split('/').pop()); return new Response(null, { status: 200 }); }
  return inner(url, init);
};
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');
const { runDeletionSweep, DELETION_CLAIM_MS } = await import('../../supabase/functions/presence/commerce/deletion.ts');
const { ERASE_TABLES, ERASE_OTHER_KEYS, KEPT_TABLES, eraseDeps } = await import('../../supabase/functions/presence/commerce/erase.ts');
eraseDeps.list = async () => [];
eraseDeps.remove = async () => true;
const T = (t) => db.tables[t] || [];
const SITEROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@bloom.example' };
const req = (method, b) => new Request('https://fn.test/functions/v1/presence/sales/contacts/x/erase', { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const call = async (method, b, id = C1) => { const r = await E.handleErasePerson(req(method, b), method, SITEROW, OWNER, id, {}); return { status: r.status, body: await r.json() }; };
const at = (d) => `2026-11-${String(d).padStart(2, '0')}T10:00:00Z`;
const enquiry = (id, email, phone = '', over = {}) => ({ id, site_id: SITE, form_kind: 'contact', name: 'Someone', email, phone, message: 'Hello', fields: {}, status: 'new', spam: false, created_at: at(20), ...over });

// ═══ 1. L13 #1 and 07 #4: everything of theirs goes, exactly theirs ═══
{
  db.reset({
    presence_contacts: [{ id: C1, site_id: SITE, name: 'John Doe', email: 'john_doe@example.com', phone: '(555) 123-4567' }, { id: C2, site_id: SITE, name: 'Someone Else', email: 'johnxdoe@example.com', phone: '' }],
    presence_person_emails: [{ id: uuid('1', 1), site_id: SITE, email: 'jd@work.example', contact_id: C1 }],
    presence_form_submissions: [
      enquiry(uuid('2', 1), 'john_doe@example.com'), enquiry(uuid('2', 2), 'JOHN_DOE@example.com'),
      enquiry(uuid('2', 3), 'johnxdoe@example.com'),                 // another person, whom the underscore also matches
      enquiry(uuid('2', 4), 'jd@work.example'),                      // under their other address
      enquiry(uuid('2', 5), '', '555-123-4567', { name: 'John Doe' }),   // a phone number and no email, signed: theirs, though the neighbour below has the number too
      enquiry(uuid('2', 6), '', '555-999-4567'),                     // the same last four, another number: not theirs
      enquiry(uuid('2', 7), 'neighbour@example.com', '5551234567'),  // their number, but someone else's email: not theirs
    ],
    presence_deleted_rows: [{ id: uuid('3', 1), site_id: SITE, kind: 'enquiry', row_id: uuid('2', 9), row: { email: 'john_doe@example.com' }, files: [] }, { id: uuid('3', 2), site_id: SITE, kind: 'enquiry', row_id: uuid('2', 8), row: { email: 'johnxdoe@example.com' }, files: [] }],
    presence_appointments: [{ id: uuid('4', 1), site_id: SITE, contact_id: null, customer_email: 'john_doe@example.com', customer_phone: '', note: '' }, { id: uuid('4', 2), site_id: SITE, contact_id: null, customer_email: 'johnxdoe@example.com', customer_phone: '', note: '' }, { id: uuid('4', 3), site_id: SITE, contact_id: null, customer_name: 'John Doe', customer_email: '', customer_phone: '+1 555 123 4567', note: '' }],
    presence_reviews: [{ id: uuid('5', 1), site_id: SITE, contact_id: null, reviewer_email: 'john_doe@example.com' }, { id: uuid('5', 2), site_id: SITE, contact_id: null, reviewer_email: 'johnxdoe@example.com' }],
    presence_sent_emails: [{ id: uuid('6', 1), site_id: SITE, contact_id: C1, to_email: 'john_doe@example.com', subject: 'Your quote' }, { id: uuid('6', 2), site_id: SITE, contact_id: null, to_email: 'jd@work.example', subject: 'Following up' }, { id: uuid('6', 3), site_id: SITE, contact_id: C2, to_email: 'johnxdoe@example.com', subject: 'Theirs' }],
    presence_inbound_held: [{ id: uuid('7', 1), site_id: SITE, from_email: 'john_doe@example.com', subject: 'Hi', body: 'words' }, { id: uuid('7', 2), site_id: SITE, from_email: 'johnxdoe@example.com', subject: 'Hi', body: 'theirs' }],
    presence_deals: [{ id: uuid('8', 1), site_id: SITE, contact_id: C1, title: 'Patio' }],
    presence_deal_tasks: [], presence_person_events: [], presence_invoices: [], presence_erasures: [], presence_plan_notices: [],
  });
  const look = await call('GET');
  ok('the dialog finds their messages though their email has an underscore', look.status === 200 && look.body.data.goes.some((g) => /^5 messages they sent/.test(g)), JSON.stringify(look.body.data?.goes));
  ok('…and names what the first erase left: their other address, emails sent to them, email in Didn’t land', ['1 other email address of theirs', '2 emails sent to them from here, with what they linked', '1 email from them waiting in Didn’t land'].every((w) => look.body.data.goes.includes(w)), JSON.stringify(look.body.data?.goes));
  ok('…and says plainly that a signed agreement keeps the name they signed with', look.body.data.kept.some((k) => /agreement they signed.*keeps the name and email they signed with/.test(k)), JSON.stringify(look.body.data?.kept));
  const done = await call('POST', { confirm: 'john_doe@example.com' });
  ok('erased', done.status === 200 && done.body.data.erased === true, JSON.stringify(done.body));
  const ids = (t) => T(t).map((r) => r.id).sort();
  ok('their enquiries go: both cases of the address, their other address, and the one with only their phone', JSON.stringify(ids('presence_form_submissions')) === JSON.stringify([uuid('2', 3), uuid('2', 6), uuid('2', 7)].sort()), JSON.stringify(ids('presence_form_submissions')));
  ok('…the one in Recently deleted, their booking (and the one with their phone), their review', JSON.stringify(ids('presence_deleted_rows')) === JSON.stringify([uuid('3', 2)]) && JSON.stringify(ids('presence_appointments')) === JSON.stringify([uuid('4', 2)]) && JSON.stringify(ids('presence_reviews')) === JSON.stringify([uuid('5', 2)]), JSON.stringify([ids('presence_deleted_rows'), ids('presence_appointments'), ids('presence_reviews')]));
  ok('…the emails sent to them, the email from them that didn’t land, their other address, and the person', JSON.stringify(ids('presence_sent_emails')) === JSON.stringify([uuid('6', 3)]) && JSON.stringify(ids('presence_inbound_held')) === JSON.stringify([uuid('7', 2)]) && !T('presence_person_emails').length && JSON.stringify(ids('presence_contacts')) === JSON.stringify([C2]));
  ok('the other person, whom the underscore also matched, keeps everything', T('presence_form_submissions').some((r) => r.email === 'johnxdoe@example.com') && T('presence_reviews').length === 1 && T('presence_inbound_held').length === 1);
  const rec = T('presence_erasures')[0];
  ok('the record of the erasure counts them, and names no one', rec && rec.counts.enquiries === 5 && rec.counts.sent_emails === 2 && rec.counts.held_emails === 1 && !JSON.stringify(rec).includes('john'), JSON.stringify(rec));
}

// ═══ 2. more than one read's worth of messages: all of them go ═══
{
  const many = Array.from({ length: 503 }, (_, i) => enquiry(uuid('9', i + 1), 'sam@example.com'));
  db.reset({ presence_contacts: [{ id: C1, site_id: SITE, name: 'Sam', email: 'sam@example.com', phone: '' }], presence_form_submissions: many, presence_person_emails: [], presence_erasures: [] });
  const done = await call('POST', { confirm: 'sam@example.com' });
  ok('503 messages: every one goes, then the person', done.status === 200 && !T('presence_form_submissions').length && !T('presence_contacts').length && done.body.data.counts.enquiries === 503, `${done.status} left=${T('presence_form_submissions').length}`);
}

// ═══ 3. 07 #5: closing an account names every table with a site id ═══
{
  // every table the migrations give a site_id (ignoring comments), read from the migrations themselves
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const withSite = new Set();
  for (const f of [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => /^\d{4}_.*\.sql$/.test(n))) {
    const sql = Deno.readTextFileSync(new URL(f, dir)).split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
    for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/gi)) if (/\bsite_id\b/.test(m[2])) withSite.add(m[1]);
    for (const m of sql.matchAll(/alter table (?:if exists )?(?:public\.)?(\w+)\s+add column (?:if not exists )?site_id\b/gi)) withSite.add(m[1]);
  }
  const named = new Set([...ERASE_TABLES, ...Object.keys(KEPT_TABLES)]);
  const missing = [...withSite].filter((t) => !named.has(t)).sort();
  ok(`every table with a site id (${withSite.size}) is cleared or kept with a reason`, withSite.size > 100 && missing.length === 0, missing.join(', '));
  const both = ERASE_TABLES.filter((t) => t in KEPT_TABLES);
  ok('…and none is both', both.length === 0, both.join(', '));
  const gone = [...named].filter((t) => !withSite.has(t));
  ok('…and every name on the lists is a real table with a site id', gone.length === 0, gone.join(', '));
  ok('the review\'s seven are cleared: Google reviews, Recently deleted, AI drafts, costs, the team, portal questions', ['presence_google_reviews', 'presence_deleted_rows', 'presence_sales_ai', 'presence_customer_costs', 'presence_site_members'].every((t) => ERASE_TABLES.includes(t)) && ERASE_OTHER_KEYS.some(([t]) => t === 'presence_portal_asks'));
  ok('of a customer a studio deleted, only that it did stays (builder item 750), until the studio closes too', 'presence_deleted_customers' in KEPT_TABLES && ERASE_OTHER_KEYS.some(([t, k]) => t === 'presence_deleted_customers' && k === 'studio_site_id'));
}

// ═══ 3b. builder item 863: the tables kept by client, with no site id ═══
// The walk above reads tables with a site id, so survey_responses, filed under a client alone, was never
// seen by it and closing an account left it. Every table that names a client and no site is now either in
// the closing run or on this list. The old server's tables are listed as they stand, not as settled.
{
  const { schemaFromMigrations } = await import('./schema_from_migrations.mjs');
  const run = Deno.readTextFileSync(new URL('../../supabase/functions/presence/commerce/deletion.ts', import.meta.url));
  const NOT_IN_THE_RUN = {
    presence_customer_agency: 'which studio looks after a client: ids only', presence_service_links: 'which project is for which client: ids only',
    presence_ai_usage: 'what the AI cost: counts only', presence_search_terms: 'words the website was found by',
    presence_terms_acceptances: 'the record of what was agreed, kept as evidence', presence_customer_endings: 'the studio’s record of the last day',
    stripe_payments: 'money: payments stay, as tax law asks', invoices: 'money: the old server’s invoices', approvals: 'the old server’s', files: 'the old server’s',
    messages: 'the old server’s', notifications: 'the old server’s', opportunities: 'the old server’s', partnerships: 'the old server’s', signals: 'the old server’s', timeline: 'the old server’s',
  };
  const byClient = Object.entries(schemaFromMigrations()).filter(([, c]) => !('site_id' in c) && ['client_id', 'customer_client_id'].some((k) => k in c)).map(([t]) => t);
  const missed = byClient.filter((t) => !new RegExp(`[\`']${t}\\?`).test(run) && !(t in NOT_IN_THE_RUN));
  ok(`every table that names a client and no site (${byClient.length}) is in the closing run or listed`, byClient.includes('survey_responses') && missed.length === 0, missed.join(', '));
  const stale = Object.keys(NOT_IN_THE_RUN).filter((t) => !byClient.includes(t));
  ok('…and the list names only tables there are', stale.length === 0, stale.join(', '));
}

// ═══ 4. 07 #5, L02 #1, L02 #9: the closing run ═══
const past = new Date(Date.now() - 86_400_000).toISOString();
const old = new Date(Date.now() - 400 * 86_400_000).toISOString(), recent = new Date(Date.now() - 30 * 86_400_000).toISOString();
const seed = (over = {}) => db.reset({
  clients: [{ id: CLIENT, name: 'Bloom Salon', email: 'owner@bloom.example', contact_email: 'desk@bloom.example', contact_id: uuid('6', 6), status: 'active' }],
  contacts: [{ id: uuid('6', 6), name: 'Pat Owner', email: 'owner@bloom.example', phone: '555-0100', owner_notes: 'x', auth_user_id: null }],
  presence_entitlements: [{ client_id: CLIENT, product: 'presence', status: 'active', stripe_subscription_id: null }],
  presence_sites: [{ id: SITE, client_id: CLIENT, netlify_site_id: null, status: 'live' }, { id: OTHER, client_id: uuid('c', 2), netlify_site_id: null, status: 'live' }],
  presence_account_deletions: [{ id: uuid('d', 1), client_id: CLIENT, site_id: SITE, status: 'pending', scheduled_for: past, attempts: 0, updated_at: past }],
  presence_google_reviews: [{ id: 1, site_id: SITE, reviewer: 'A reviewer', comment: 'words' }, { id: 2, site_id: OTHER, reviewer: 'Theirs', comment: 'words' }],
  presence_site_members: [{ id: uuid('1', 3), site_id: SITE, email: 'helper@bloom.example' }],
  presence_customer_costs: [{ id: uuid('1', 4), site_id: SITE, label: 'Photos for Sam', amount_cents: 100 }],
  presence_deleted_customers: [{ id: uuid('1', 5), site_id: null, studio_site_id: SITE, name: 'Sam', email: 'sam@example.com' }],
  presence_portal_asks: [{ id: uuid('1', 6), studio_site_id: STUDIO, client_site_id: SITE, question: 'When is it live?', created_at: recent }, { id: uuid('1', 7), studio_site_id: STUDIO, client_site_id: OTHER, question: 'Theirs', created_at: recent }, { id: uuid('1', 8), studio_site_id: STUDIO, client_site_id: OTHER, question: 'Old', created_at: old }],
  presence_sales_ai: [{ id: uuid('1', 9), site_id: OTHER, kind: 'draft', body: 'a year and more ago', created_at: old }, { id: uuid('2', 0), site_id: OTHER, kind: 'draft', body: 'this month', created_at: recent }],
  presence_stripe_accounts: [{ id: uuid('3', 3), site_id: SITE, account_id: 'acct_1', disconnected_at: null }],
  presence_signups: [], presence_push_subscriptions: [], audit_leads: [],
  ...over,
});
const deletion = () => T('presence_account_deletions')[0];
{
  seed();
  deletedSignIns.length = 0;
  const res = await runDeletionSweep(5);
  ok('the run completes', res.completed === 1 && deletion().status === 'completed', JSON.stringify({ res, d: deletion() }));
  ok('07 #5: Google reviews, the team, costs, Recently deleted customers and the portal\'s questions go for this site', !T('presence_google_reviews').some((r) => r.site_id === SITE) && !T('presence_site_members').length && !T('presence_customer_costs').length && !T('presence_deleted_customers').length && !T('presence_portal_asks').some((r) => r.client_site_id === SITE));
  ok('…another business keeps its own', T('presence_google_reviews').some((r) => r.site_id === OTHER) && T('presence_portal_asks').some((r) => r.question === 'Theirs'));
  ok('…the business\'s Stripe link is marked disconnected', !!T('presence_stripe_accounts')[0]?.disconnected_at);
  ok('07 #5: the AI drafts and portal questions over a year old go, on every site; this year\'s stay', !T('presence_sales_ai').some((r) => r.body === 'a year and more ago') && T('presence_sales_ai').some((r) => r.body === 'this month') && !T('presence_portal_asks').some((r) => r.question === 'Old'));
  ok('the sign-in is deleted', deletedSignIns.includes(SIGNIN), JSON.stringify(deletedSignIns));
}
{
  // L02 #1: the older contacts table refuses once; the next run must still find the real address
  seed();
  db.failMethod.set('contacts', 'PATCH');
  await runDeletionSweep(5);
  const first = deletion().status;
  db.failMethod.delete('contacts');
  await runDeletionSweep(5);
  const left = T('contacts')[0];
  ok('L02 #1: one failed write, then a second run: completed, and the person is not still on file', first === 'pending' && deletion().status === 'completed' && left.name === 'Deleted account' && left.email !== 'owner@bloom.example' && left.phone === null, JSON.stringify({ first, d: deletion(), left }));
}
{
  // builder item 750: the row that says a studio deleted them stays and names nobody. A write that failed there isn't passed over
  const row = { id: uuid('1', 5), site_id: SITE, studio_site_id: STUDIO, client_id: CLIENT, name: 'Bloom Salon', email: 'owner@bloom.example', closed_at: null };
  seed({ presence_deleted_customers: [row] });
  db.failMethod.set('presence_deleted_customers', 'PATCH');
  await runDeletionSweep(5);
  const first = deletion().status, still = T('presence_deleted_customers')[0]?.name;
  db.failMethod.delete('presence_deleted_customers');
  await runDeletionSweep(5);
  const left = T('presence_deleted_customers')[0];
  ok('750: the name on that row not taken off, then a second run: completed only when it is, and the row stays', first === 'pending' && still === 'Bloom Salon' && deletion().status === 'completed' && !!left && left.name === '' && left.email === '' && !!left.closed_at, JSON.stringify({ first, d: deletion(), left }));
}
{
  // L02 #9 (b): the sign-in lookup fails: never read as "no sign-in"
  seed();
  deletedSignIns.length = 0;
  lookupFails = true;
  await runDeletionSweep(5);
  lookupFails = false;
  ok('L02 #9: a sign-in lookup that fails stops the run; it isn\'t completed with the sign-in left', deletion().status === 'pending' && /auth_lookup/.test(deletion().error) && T('clients')[0].email === 'owner@bloom.example', JSON.stringify(deletion()));
  // the sign-in linked to the account's contact goes, though no email search finds it
  seed({ contacts: [{ id: uuid('6', 6), name: 'Pat Owner', email: 'other@bloom.example', phone: null, owner_notes: '', auth_user_id: uuid('f', 7) }] });
  deletedSignIns.length = 0;
  await runDeletionSweep(5);
  ok('…the sign-in the account\'s contact is linked to is deleted too', deletedSignIns.includes(uuid('f', 7)), JSON.stringify(deletedSignIns));
}
{
  // the coordinator's review of PR 697: a sign-in used elsewhere is kept, the account still closes
  seed({ presence_agency_members: [{ id: uuid('a', 9), agency_id: uuid('a', 8), user_id: SIGNIN, email: 'owner@bloom.example', status: 'active' }] });
  deletedSignIns.length = 0;
  await runDeletionSweep(5);
  ok('a sign-in that is on a studio\'s team is kept, and the account still closes', !deletedSignIns.includes(SIGNIN) && deletion().status === 'completed', JSON.stringify({ d: deletion(), deletedSignIns }));
  seed({ clients: [{ id: CLIENT, name: 'Bloom Salon', email: 'owner@bloom.example', contact_email: null, contact_id: null, status: 'active' }, { id: uuid('c', 7), name: 'Bloom Two', email: 'owner@bloom.example', status: 'active' }] });
  deletedSignIns.length = 0;
  await runDeletionSweep(5);
  ok('…so is one another live account signs in with', !deletedSignIns.includes(SIGNIN) && deletion().status === 'completed', JSON.stringify({ d: deletion(), deletedSignIns }));
}
{
  // L02 #9 (a): a run that died part-way, two hours ago; and one running right now
  seed({ presence_account_deletions: [{ id: uuid('d', 1), client_id: CLIENT, site_id: SITE, status: 'executing', scheduled_for: past, attempts: 1, updated_at: new Date(Date.now() - 2 * DELETION_CLAIM_MS).toISOString() }] });
  const res = await runDeletionSweep(5);
  ok('L02 #9: a request left executing by a run that died is taken back and finished', res.retaken === 1 && deletion().status === 'completed', JSON.stringify({ res, d: deletion() }));
  seed({ presence_account_deletions: [{ id: uuid('d', 1), client_id: CLIENT, site_id: SITE, status: 'executing', scheduled_for: past, attempts: 1, updated_at: new Date(Date.now() - 60_000).toISOString() }] });
  await runDeletionSweep(5);
  ok('…one claimed a minute ago is left to the run that has it', deletion().status === 'executing');
}

const passed = results.filter(Boolean).length;
console.log(`\n════ ERASE AND CLOSING (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
