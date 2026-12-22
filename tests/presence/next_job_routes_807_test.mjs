// ── Round ten: the next job on the deal read and the customer read, and the one box's save ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/next_job_routes_807_test.mjs
// Builder items 807, 808 and 812, sales item 369. The client's page and Pipeline's deal read their one
// next step from GET /sales/deals/:id (next_job) and, for a customer with no deal, GET /sales/customers/:id;
// both come from lib/next_step.ts with the facts only the server has: whether the enquiry still waits
// for a reply, the studio's reminder switch, and for a customer their website and project. The one box
// (customer-add.js) saves with mode 'save'; from the Inbox it names the enquiry, which then leaves the
// queue. Everything drives the real routes; the database is tests/presence/fake_pgrst.mjs; the clock is pinned.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.set('STRIPE_SECRET', 'sk_test_stub');
Deno.env.delete('OPS_ALERT_EMAIL');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
const restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), PROP = uuid('6'), CON = uuid('7'), DEP = uuid('8'), SUB = uuid('9'), CUST = uuid('a'), CSITE = uuid('b'), PROJ = uuid('c');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [];
const answer = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'em_' + mail.length }); }
  if (u.hostname === 'api.stripe.com') return answer({ id: 'x', url: 'https://pay.example.test/x' });
  return pg(url, init);
};
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const CU = await import('../../supabase/functions/presence/routes/customers.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d), ahead = (d) => daysFrom(PINNED_NOW, d);
const T = (name) => db.tables[name] || [];
const lines = (cents) => [{ label: 'Website', qty: 1, unit_cents: cents }];
const DEAL_ROW = { id: DEAL, site_id: SITE, title: 'Juniper Floral shop', stage: 'lead', contact_id: CT, expected_value_cents: 0, retainer: null, converted_client_id: null, converted_site_id: null, created_project_id: null, source: 'website_form', source_submission_id: SUB, deleted_at: null, created_at: ago(3) };
const world = (extra = {}, deal = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_deals: [{ ...DEAL_ROW, ...deal }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Juniper Floral', deleted_at: null }],
    presence_form_submissions: [{ id: SUB, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', status: 'new', created_at: ago(3) }],
    presence_settings: [{ site_id: SITE, invoice_reminders: true }],
    presence_proposals: [], presence_contracts: [], presence_invoices: [], presence_deal_events: [], presence_projects: [], presence_service_links: [], presence_agency_clients: [],
    ...extra,
  });
  db.fail.add('rpc/rate_hit');
};
const nextJob = async () => (await res(await SALES.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors))).body?.data?.next_job;

// ── the enquiry: Reply while nobody answered it ──
world();
{
  const n = await nextJob();
  ok('a deal from a website enquiry nobody answered: Reply', n?.step === 'enquiry' && n?.button?.act === 'reply', JSON.stringify(n));
  T('presence_form_submissions')[0].status = 'replied';
  ok('…once the Inbox reply went: Write the proposal', (await nextJob())?.button?.act === 'write_proposal');
  T('presence_form_submissions')[0].status = 'new';
  T('presence_deal_events').push({ id: uuid('d'), site_id: SITE, deal_id: DEAL, kind: 'note', detail: { activity_kind: 'call', body: 'Called', occurred_at: ago(1) }, created_at: ago(1) });
  ok('…or a call was logged on the deal: Write the proposal', (await nextJob())?.button?.act === 'write_proposal');
  db.fail.add('presence_form_submissions');
  T('presence_deal_events').length = 0;
  ok('a read of the enquiry that fails never asks for a Reply', (await nextJob())?.button?.act === 'write_proposal');
  db.fail.delete('presence_form_submissions');
}

// ── sales item 369: accepted, no agreement yet ──
world({ presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(300000), status: 'accepted', version: 1, sent_at: ago(4), decided_at: ago(1), expires_at: ahead(26), created_at: ago(5), deleted_at: null }] }, { stage: 'proposal', expected_value_cents: 300000 });
{
  const n = await nextJob();
  ok('369: the deal read says Write the agreement, with Check and send', /Write the agreement/.test(n?.title) && n?.button?.label === 'Check and send' && n?.button?.act === 'write_agreement' && n?.button?.id === PROP, JSON.stringify(n));
  ok('369: …and no tips fit (the Proposal sent ones said follow up)', n?.note_stage === null);
}

// ── builder item 812: the agreement is out, and sending it made the deposit ──
world({
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(300000), status: 'accepted', version: 1, sent_at: ago(4), decided_at: ago(2), expires_at: ahead(26), created_at: ago(5), deleted_at: null }],
  presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'A deposit of 50% is due when you sign.', content_hash: 'c0'.repeat(32), terms_snapshot: {}, status: 'sent', sent_at: ago(1), created_at: ago(1), deleted_at: null }],
  presence_invoices: [{ id: DEP, site_id: SITE, deal_id: DEAL, title: 'Deposit', amount_cents: 150000, currency: 'usd', purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example.test/d', first_sent_at: ago(1), due_date: null, created_at: ago(1), deleted_at: null }],
}, { stage: 'contract', expected_value_cents: 300000 });
{
  const n = await nextJob();
  ok('812: the agreement is with them, and the deposit invoice went with it', n?.state === 'waiting' && n?.title === 'The agreement is with them.' && /\$1,500 deposit right there/.test(n?.words) && n?.button?.act === 'see_invoice' && n?.button?.id === DEP, JSON.stringify(n));
  ok('812: never "request the deposit"', !/request the deposit|ask for the deposit/i.test(JSON.stringify(n)));
  T('presence_contracts')[0].status = 'signed';
  const s = await nextJob();
  ok('812: signed: the deposit invoice waits, and the studio’s switch says reminders go on their own', s?.step === 'deposit' && /Reminders go to them on their own/.test(s?.words), JSON.stringify(s));
  T('presence_settings')[0].invoice_reminders = false;
  ok('…with the switch off it says so', /Reminders are off/.test((await nextJob())?.words));
  db.fail.add('presence_settings');
  ok('…and a settings read that fails names no reminders at all', !/Reminders/.test((await nextJob())?.words));
  db.fail.delete('presence_settings');
}

// ── builder item 812: an invoice on a New lead deal ──
world({ presence_invoices: [{ id: DEP, site_id: SITE, deal_id: DEAL, title: 'Website work', amount_cents: 260000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example.test/w', first_sent_at: ago(2), due_date: ahead(10), created_at: ago(2), deleted_at: null }] }, { source_submission_id: null, source: 'manual' });
{
  const n = await nextJob();
  ok('812: a New lead deal with an invoice is worth what it bills, at Deposit', n?.value_cents === 260000 && n?.step === 'deposit', JSON.stringify(n));
}

// ── after the sale: their website and project ──
world({
  presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }, { id: CSITE, client_id: CUST, status: 'ready', edition: 'presence', last_published_at: null, custom_domain: null, netlify_site_id: null }],
  presence_projects: [{ id: PROJ, site_id: SITE, client_id: CUST, deal_id: DEAL, name: 'Juniper Floral shop', status: 'active', deleted_at: null }],
  presence_service_links: [{ id: uuid('e'), agency_site_id: SITE, project_id: PROJ, customer_client_id: CUST, customer_site_id: CSITE, deal_id: DEAL, status: 'active', created_at: ago(1) }],
  clients: [{ id: CUST, name: 'Juniper Floral', email: null, contact_email: null, contact_id: null }],
}, { stage: 'won', converted_client_id: CUST, converted_site_id: CSITE, created_project_id: PROJ, expected_value_cents: 300000 });
{
  const n = await nextJob();
  ok('a customer whose website isn’t live yet: Go live, on their website', n?.step === 'golive' && n?.button?.act === 'finish_site' && n?.button?.id === CSITE, JSON.stringify(n));
  T('presence_sites')[1].last_published_at = ago(1); T('presence_sites')[1].status = 'live';
  const live = await nextJob();
  ok('live: Set up monthly care', live?.step === 'lookafter' && live?.button?.act === 'monthly_care', JSON.stringify(live));
  T('presence_deals')[0].retainer = { status: 'active', amount_cents: 15000, interval: 'month' };
  ok('…a retainer running: nothing waits', (await nextJob())?.state === 'done');
  // the customer read, for a record with no deal on it
  const c = await res(await CU.handleCustomerRead(site, owner, CUST, cors));
  ok('379: a customer who came through a deal keeps the steps they took', c.body?.data?.next_job?.done?.join() === 'enquiry,proposal,agreement,deposit,build,golive,lookafter', JSON.stringify(c.body?.data?.next_job?.done));
  ok('the customer read carries their next job too', c.status === 200 && c.body?.data?.next_job?.step === 'lookafter', JSON.stringify(c.body?.data?.next_job));
}
world({
  presence_projects: [{ id: PROJ, site_id: SITE, client_id: CUST, deal_id: null, name: 'Juniper Floral', status: 'active', deleted_at: null }],
  presence_service_links: [{ id: uuid('e'), agency_site_id: SITE, project_id: PROJ, customer_client_id: CUST, customer_site_id: null, deal_id: null, status: 'active', created_at: ago(1) }],
  clients: [{ id: CUST, name: 'Juniper Floral', email: null, contact_email: null, contact_id: null }],
});
{
  const c = await res(await CU.handleCustomerRead(site, owner, CUST, cors));
  ok('379: …and nothing is ticked on their path: none of it happened', JSON.stringify(c.body?.data?.next_job?.done) === '[]', JSON.stringify(c.body?.data?.next_job?.done));
  ok('a customer added with no website: Start building, the one box', c.body?.data?.next_job?.step === 'build' && c.body?.data?.next_job?.button?.act === 'start_building', JSON.stringify(c.body?.data?.next_job));
}

// ── builder item 808: the one box saves; from the Inbox the enquiry leaves the queue ──
world({ presence_deals: [], clients: [] });
{
  const r = await res(await SALES.handleSalesAddCustomer(req('POST', '/sales/customers', { mode: 'connect', save: true, name: 'Sam Lee', business_name: 'Juniper Floral', email: 'sam@example.org', source_submission_id: SUB }), site, owner, cors));
  ok('808: the box saves the customer (mode save)', r.status === 201 && r.body?.data?.mode === 'save' && !!r.body?.data?.client_id, JSON.stringify(r.body));
  ok('808: …the enquiry it came from leaves the queue', T('presence_form_submissions')[0].status === 'converted');
  ok('808: …no website is made and nobody is emailed', !T('presence_sites').some((s) => s.client_id === r.body?.data?.client_id) && mail.length === 0, JSON.stringify(mail.map((m) => m.subject)));
}
world({ presence_deals: [], clients: [] });
{
  const r = await res(await SALES.handleSalesAddCustomer(req('POST', '/sales/customers', { mode: 'connect', save: true, name: 'Sam Lee', email: 'sam@example.org' }), site, owner, cors));
  ok('808: Add a customer with no enquiry leaves the queue alone', r.status === 201 && T('presence_form_submissions')[0].status === 'new');
}

// ── review M4: a read that fails is never taken for "none" ──
world({
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Shop website', line_items: lines(300000), status: 'accepted', version: 1, sent_at: ago(4), decided_at: ago(2), expires_at: ahead(26), created_at: ago(5), deleted_at: null }],
  presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'A deposit of 50% is due when you sign.', content_hash: 'c0'.repeat(32), terms_snapshot: {}, status: 'sent', sent_at: ago(1), created_at: ago(1), deleted_at: null }],
}, { stage: 'contract', expected_value_cents: 300000 });
{
  ok('M4: with the agreement read, the agreement is with them', (await nextJob())?.title === 'The agreement is with them.');
  db.fail.add('presence_contracts');
  const n = await nextJob();
  ok('M4: the agreement read fails: no next job, never "Write the agreement" with Check and send', n === null, JSON.stringify(n));
  db.fail.delete('presence_contracts');
  db.fail.add('presence_invoices');
  ok('M4: the invoices read fails: no next job either', (await nextJob()) === null);
  db.fail.delete('presence_invoices');
  db.fail.add('presence_proposals');
  ok('M4: the proposals read fails: no next job either', (await nextJob()) === null);
  db.fail.delete('presence_proposals');
}
world({
  presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }, { id: CSITE, client_id: CUST, status: 'live', edition: 'presence', last_published_at: ago(3), custom_domain: null, netlify_site_id: null }],
  presence_projects: [{ id: PROJ, site_id: SITE, client_id: CUST, deal_id: null, name: 'Juniper Floral', status: 'active', deleted_at: null }],
  presence_service_links: [{ id: uuid('e'), agency_site_id: SITE, project_id: PROJ, customer_client_id: CUST, customer_site_id: CSITE, deal_id: null, status: 'active', created_at: ago(1) }],
  clients: [{ id: CUST, name: 'Juniper Floral', email: null, contact_email: null, contact_id: null }],
}, { stage: 'won', converted_client_id: CUST, converted_site_id: CSITE, retainer: { status: 'active', amount_cents: 15000, interval: 'month' } });
{
  const ok1 = await res(await CU.handleCustomerRead(site, owner, CUST, cors));
  ok('M4: a customer with monthly care running: nothing waits', ok1.body?.data?.next_job?.state === 'done' && ok1.body?.data?.next_job?.key === 'lookafter:care', JSON.stringify(ok1.body?.data?.next_job));
  db.fail.add('presence_deals');
  const bad = await res(await CU.handleCustomerRead(site, owner, CUST, cors));
  ok('M4: the deals read fails: never "Set up monthly care"', bad.status === 200 && bad.body?.data?.next_job?.button?.act !== 'monthly_care' && bad.body?.data?.next_job?.key === 'lookafter:unknown', JSON.stringify(bad.body?.data?.next_job));
  db.fail.delete('presence_deals');
  // review S9: an accepted plan names the retainer on the customer's own page too
  T('presence_deals')[0].retainer = null;
  T('presence_proposals').push({ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Care', status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 300000 }, { __meta__: { recurring: { label: 'Care', cents: 15000, every: 'month' } } }], created_at: ago(9), deleted_at: null });
  const plan = await res(await CU.handleCustomerRead(site, owner, CUST, cors));
  ok('S9: a customer’s own page names the plan they accepted: Set up the retainer', plan.body?.data?.next_job?.button?.label === 'Set up the retainer' && /\$150 a month/.test(plan.body?.data?.next_job?.words), JSON.stringify(plan.body?.data?.next_job));
}

// ── review M1: a request that names no mode saves the customer; only mode 'provision' sets one up ──
world({ presence_deals: [], clients: [] });
{
  const authBefore = (db.tables.auth_users || db.tables.users || []).length;
  const r = await res(await SALES.handleSalesAddCustomer(req('POST', '/sales/customers', { email: 'sam@example.org', name: 'Sam Lee', business_name: 'Juniper Floral', source_submission_id: SUB }), site, owner, cors));
  const made = r.body?.data?.client_id;
  ok('M1: a POST with no mode (the old Inbox page, any direct call) saves the customer', (r.status === 201 || r.status === 200) && r.body?.data?.mode === 'save' && !!made, JSON.stringify(r.body));
  ok('M1: …no website or workspace is made for them', !T('presence_sites').some((x) => x.client_id === made), JSON.stringify(T('presence_sites').map((x) => x.client_id)));
  ok('M1: …nobody is emailed and no sign-in is made', mail.length === 0 && (db.tables.auth_users || db.tables.users || []).length === authBefore, JSON.stringify(mail.map((m) => m.subject)));
  ok('M1: …and its enquiry leaves the queue', T('presence_form_submissions')[0].status === 'converted');
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
