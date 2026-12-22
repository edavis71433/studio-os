// ── Sales item 346 (and 357's merge and let-in parts): a failed read or write on the sales side
//    stops and says so, never "none" or "done" ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_reads_346_test.mjs
// The full review of Dec 13 found reads that failed shown as "no invoices" or an empty Documents
// shelf in the client portal, a customer saved with no person, Delete saying deleted when half done,
// a studio reply sent and its record thrown away, an import offering an Undo that removes nobody, an
// undone merge that stops half way, Let it in putting an address on the wrong person, a Stripe plan
// change answering "synced" whatever set-up did, and a deleted customer whose check hiccups never
// cleaned up. Each is driven here on the in-memory PostgREST, with the database made to fail.
// The hand-over pack and the bookkeeper's zip are in their own suites (handover_pack_93_test,
// bookkeeper_export_105_test). Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-13T20:00:00Z', { ticking: true });   // noon in Burbank

Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('BILLING_SYNC_SECRET', 'sync-secret-346');
Deno.env.set('SITE_URL', 'https://app.example');
const db = installFakePostgrest({ unique: { presence_person_emails: [['site_id', 'email']], presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => !r.deleted_at && !!r.email }] } });

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
// a route that stopped on a failed read: a 502, or the ReadFailed it threw for index.ts to answer 502
const ending = (p) => p.then(async (r) => ({ status: r.status, body: await r.clone().json().catch(() => null) }), (e) => ({ status: e && e.name === 'ReadFailed' ? 502 : 500, body: { error: String(e && e.name) } }));

// the email service, the rate limiter and one write made to fail, beside the in-memory database
const inner = globalThis.fetch;
const mail = [];
let refuse = null;   // (method, url) => true for the one call to refuse
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase();
  if (refuse && refuse(method, u)) return new Response(JSON.stringify({ message: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('api.resend.com')) { mail.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};

const P = '../../supabase/functions/presence';
const CD = await import(`${P}/routes/client_delivery.ts`);
const CU = await import(`${P}/routes/customers.ts`);
const CM = await import(`${P}/routes/commercial.ts`);
const CMO = await import(`${P}/routes/contacts_more.ts`);
const H = await import(`${P}/routes/inbound_held.ts`);
const COM = await import(`${P}/routes/commerce.ts`);
const TR = await import(`${P}/ops/customer_trash.ts`);

const STUDIO = '11111111-1111-4111-8111-111111111111', CUSTOMER = '22222222-2222-4222-8222-222222222222';
const KEEP = '33333333-3333-4333-8333-333333333331', AWAY = '33333333-3333-4333-8333-333333333332', OTHER = '33333333-3333-4333-8333-333333333333';
const DEAL = '44444444-4444-4444-8444-444444444441', LEAD = '55555555-5555-4555-8555-555555555551', HELD = '66666666-6666-4666-8666-666666666661';
const PROJECT = '77777777-7777-4777-8777-777777777771', LINK = '88888888-8888-4888-8888-888888888881';
const studio = { id: STUDIO, client_id: '99999999-9999-4999-8999-999999999999', status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', jwt: 'jwt', requestId: 't' };
const req = (method, body) => new Request('https://fn.test/functions/v1/presence/x', { method, headers: { 'Content-Type': 'application/json', 'x-commerce-secret': 'sync-secret-346' }, body: body === undefined ? undefined : JSON.stringify(body) });
// a person's row with the columns a merge reads, blank as the database keeps them (never null)
const person = (x) => ({ phone: '', phone2: '', company: '', job_title: '', address: {}, found_via: '', notes: '', custom: {}, tags: [], good_to_know: '', client_id: null, ...x });
const reset = (extra = {}) => { refuse = null; mail.length = 0; db.reset({ presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_settings: [], ...extra }); };

// ═══ 1. the client portal: a read that failed is never "no invoices" or an empty shelf ═══
{
  const portal = { id: 'bbbbbbbb-0000-4000-8000-000000000001', client_id: CUSTOMER, status: 'live', edition: 'presence' };
  reset({ presence_invoices: [{ id: 'cccccccc-0000-4000-8000-000000000001', customer_client_id: CUSTOMER, site_id: STUDIO, title: 'Website build', amount_cents: 150000, status: 'open', due_date: '2026-12-20', created_at: '2026-12-01T00:00:00Z', deleted_at: null, first_sent_at: '2026-12-01T00:00:00Z' }] });
  db.failMethod.set('presence_invoices', 'GET');
  const r = await quiet(() => ending(CD.handleClientBilling(req('GET'), portal, owner, {})));
  ok('portal billing: invoices that couldn\'t be read answer 502 (was 200, no invoices, 0 open)', r.status === 502, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  reset({ presence_deals: [{ id: DEAL, converted_client_id: CUSTOMER, deleted_at: null }] });
  db.failMethod.set('presence_deals', 'GET');
  const d = await quiet(() => ending(CD.handleClientDocuments(req('GET'), portal, owner, {})));
  ok('portal documents: deals that couldn\'t be read answer 502 (was an empty shelf)', d.status === 502, String(d.status));
  reset({ presence_deals: [{ id: DEAL, converted_client_id: CUSTOMER, deleted_at: null }], presence_proposals: [{ id: 'dddddddd-0000-4000-8000-000000000001', deal_id: DEAL, status: 'sent', title: 'Website', subtotal_cents: 100, created_at: '2026-12-01T00:00:00Z', deleted_at: null, site_id: STUDIO }] });
  db.failMethod.set('presence_contracts', 'GET');
  const c = await quiet(() => ending(CD.handleClientDocuments(req('GET'), portal, owner, {})));
  ok('portal documents: agreements that couldn\'t be read answer 502 (was the shelf without them)', c.status === 502, String(c.status));
}

// ═══ 2. Add a customer: never "saved" with no person on it ═══
{
  reset({ clients: [], presence_service_links: [], presence_projects: [], presence_contacts: [] });
  refuse = (m, u) => m === 'POST' && u.includes('/rest/v1/presence_contacts');   // the person can't be added
  const r = await quiet(() => ending(CU.saveNewCustomer(studio, { email: 'ivy@juniper.test', name: 'Ivy Chen', businessName: 'Juniper Floral', label: 'Juniper Floral' }, {})));
  refuse = null;
  ok('Add a customer: the person not saved answers 502 (was 201 "saved" with contact_id null)', r.status === 502, `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  ok('…and the customer made for them is taken back, so Save can be pressed again', !(db.tables.clients || []).length, JSON.stringify(db.tables.clients));
  reset({ clients: [], presence_service_links: [], presence_projects: [], presence_contacts: [] });
  db.failMethod.set('presence_contacts', 'GET');   // who has this email can't be read
  const r2 = await quiet(() => ending(CU.saveNewCustomer(studio, { email: 'ivy@juniper.test', name: 'Ivy Chen', businessName: 'Juniper Floral', label: 'Juniper Floral' }, {})));
  ok('Add a customer: who has this email unreadable stops before anything is made', r2.status === 502 && !(db.tables.clients || []).length, `${r2.status} ${(db.tables.clients || []).length}`);
}

// ═══ 3. Delete a customer: never "deleted" when half done ═══
{
  const world = () => ({
    clients: [{ id: CUSTOMER, name: 'Juniper Floral', email: null, contact_email: null }],
    presence_service_links: [{ id: LINK, agency_site_id: STUDIO, customer_client_id: CUSTOMER, project_id: PROJECT, customer_site_id: null, status: 'active', created_at: '2026-01-01T00:00:00Z' }],
    presence_projects: [{ id: PROJECT, site_id: STUDIO, client_id: CUSTOMER, deleted_at: null }],
    presence_contacts: [{ id: KEEP, site_id: STUDIO, client_id: CUSTOMER, name: 'Ivy Chen', email: 'ivy@juniper.test', deleted_at: null }],
    presence_sites: [], presence_deleted_customers: [],
  });
  reset(world());
  refuse = (m, u) => m === 'PATCH' && u.includes('/rest/v1/presence_contacts?id=in.');   // the people can't be set aside
  const r = await quiet(() => ending(CU.handleCustomerDelete(req('DELETE', {}), studio, owner, CUSTOMER, {})));
  refuse = null;
  ok('Delete: the people not set aside answers 502 (was "deleted: true")', r.status === 502, `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  ok('…and everything is put back: the link is active, the project and person are not deleted, no Recently deleted row',
    db.tables.presence_service_links[0].status === 'active' && !db.tables.presence_projects[0].deleted_at && !db.tables.presence_contacts[0].deleted_at && !(db.tables.presence_deleted_customers || []).length,
    JSON.stringify({ link: db.tables.presence_service_links[0].status, p: db.tables.presence_projects[0].deleted_at, c: db.tables.presence_contacts[0].deleted_at, rec: (db.tables.presence_deleted_customers || []).length }));
  reset(world());
  db.failMethod.set('presence_contacts', 'GET');
  const r2 = await quiet(() => ending(CU.handleCustomerDelete(req('DELETE', {}), studio, owner, CUSTOMER, {})));
  ok('Delete: their people unreadable stops before anything changes (they stayed on Contacts while Recently deleted said they went)', r2.status === 502 && db.tables.presence_service_links[0].status === 'active' && !(db.tables.presence_deleted_customers || []).length, `${r2.status}`);
}

// ═══ 4. A studio reply to an enquiry: sent, and its record checked ═══
{
  reset({ presence_form_submissions: [{ id: LEAD, site_id: STUDIO, form_kind: 'contact', name: 'Lena Park', email: 'lena@example.test', phone: '', message: 'Do you build shops?', status: 'new', fields: {} }], presence_contacts: [], presence_deals: [] });
  refuse = (m, u) => m === 'PATCH' && u.includes('/rest/v1/presence_form_submissions?id=eq.');
  const r = await quiet(() => ending(CM.handleFormReply(req('POST', { body: 'Yes, we do. When can we talk?' }), 'jwt', studio, owner, LEAD, {})));
  refuse = null;
  ok('reply: the email went (one email, never a "nothing went out" that invites a second send)', r.status === 200 && mail.length === 1, `${r.status} ${mail.length}`);
  ok('reply: the record that didn\'t save is said (was "sent" and Replied, with the enquiry still new)', r.body?.data?.saved === false && r.body?.data?.status === 'new' && /couldn’t keep a copy/.test(String(r.body?.message || '')), JSON.stringify(r.body).slice(0, 200));
}

// ═══ 5. An import's Undo: never offered when it would remove nobody ═══
{
  reset({ presence_contacts: [], presence_contact_imports: [], presence_contact_import_rows: [] });
  db.failMethod.set('presence_contact_import_rows', 'POST');   // what the import did can't be kept
  const r = await quiet(() => ending(CMO.handleContactImports(req('POST', { file_name: 'people.csv', on_existing: 'skip', rows: [{ name: 'Ana Ruiz', email: 'ana@example.test' }, { name: 'Ben Ode', email: 'ben@example.test' }] }), studio, owner, {})));
  ok('import: the people are added', r.status === 201 && r.body?.data?.counts?.added === 2, JSON.stringify(r.body).slice(0, 200));
  ok('import: no Undo is offered when its notes didn\'t save (was undo: true, and Undo then removed nobody)', r.body?.data?.undo === false && !(db.tables.presence_contact_imports || []).length, JSON.stringify({ undo: r.body?.data?.undo, imports: (db.tables.presence_contact_imports || []).length }));
}

// ═══ 6. Undoing a merge: all of it, or nothing ═══
{
  const record = { at: '2026-12-12T20:00:00Z', by: 'owner@studio.test', into: KEEP, moved: { deals: [DEAL], appointments: [], reviews: [], history: [], todos: [] }, keep_before: { name: 'Bob Shop', email: 'bob@shop.test', phone: '' }, keep_after: { name: 'Bob Shop', email: 'bob@shop.test', phone: '555 0100' } };
  const world = () => ({
    presence_contacts: [
      person({ id: KEEP, site_id: STUDIO, name: 'Bob Shop', email: 'bob@shop.test', phone: '555 0100', deleted_at: null }),
      person({ id: AWAY, site_id: STUDIO, name: 'Bobby', email: 'bobby@home.test', phone: '555 0100', deleted_at: '2026-12-12T20:00:00Z', merged_into: KEEP, merge_record: record }),
    ],
    presence_deals: [{ id: DEAL, site_id: STUDIO, contact_id: KEEP, deleted_at: null }],
    presence_appointments: [], presence_reviews: [], presence_person_events: [], presence_deal_tasks: [], presence_person_emails: [],
  });
  reset(world());
  refuse = (m, u) => m === 'PATCH' && u.includes(`/rest/v1/presence_contacts?id=eq.${AWAY}`);   // the merged-away record can't come back
  const r = await quiet(() => ending(CMO.handleContactUnmerge(req('POST', {}), studio, owner, AWAY, {})));
  refuse = null;
  const keep = db.tables.presence_contacts.find((c) => c.id === KEEP);
  ok('undo a merge: the merged-away record unable to come back answers 502', r.status === 502, String(r.status));
  ok('…and the kept record still holds the merged values: nothing changed (was: the kept record lost them, deals stayed)', keep.phone === '555 0100' && db.tables.presence_deals[0].contact_id === KEEP, JSON.stringify({ phone: keep.phone, deal: db.tables.presence_deals[0].contact_id }));
  reset(world());
  db.failMethod.set('presence_contacts', 'GET');
  const r2 = await quiet(() => ending(CMO.handleContactUnmerge(req('POST', {}), studio, owner, AWAY, {})));
  ok('undo a merge: a record that can\'t be read stops before anything changes', r2.status !== 200 && db.tables.presence_contacts.find((c) => c.id === AWAY).deleted_at, String(r2.status));
  reset(world());
  const r3 = await quiet(() => ending(CMO.handleContactUnmerge(req('POST', {}), studio, owner, AWAY, {})));
  ok('undo a merge: the plain case still works, the deal goes back with the person', r3.status === 200 && db.tables.presence_deals[0].contact_id === AWAY && !db.tables.presence_contacts.find((c) => c.id === AWAY).deleted_at, `${r3.status} ${db.tables.presence_deals[0].contact_id}`);
}

// ═══ 7. A merge keeps the other email and the addresses let in for them (sales item 357) ═══
{
  reset({
    presence_contacts: [
      person({ id: KEEP, site_id: STUDIO, name: 'Bob Shop', email: 'bob@shop.test', deleted_at: null }),
      person({ id: AWAY, site_id: STUDIO, name: 'Bobby', email: 'bobby@home.test', deleted_at: null }),
    ],
    presence_person_emails: [{ id: 'eeeeeeee-0000-4000-8000-000000000001', site_id: STUDIO, email: 'bob.work@else.test', contact_id: AWAY, client_id: null, added_by: 'owner@studio.test' }],
    presence_deals: [], presence_appointments: [], presence_reviews: [], presence_person_events: [], presence_deal_tasks: [],
  });
  const r = await quiet(() => ending(CMO.handleContactMerge(req('POST', { from: AWAY, confirm: true }), studio, owner, KEEP, {})));
  const pe = db.tables.presence_person_emails;
  ok('merge: done', r.status === 200 && r.body?.data?.merged === true, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  ok('merge: the address let in for the merged-away person moves to the kept one (it was stuck on a deleted record)', pe.find((x) => x.email === 'bob.work@else.test')?.contact_id === KEEP, JSON.stringify(pe));
  ok('merge: the email the merge didn\'t keep stays theirs as another address (it was dropped, and their mail went to Didn\'t land)', pe.some((x) => x.email === 'bobby@home.test' && x.contact_id === KEEP), JSON.stringify(pe));
  const u = await quiet(() => ending(CMO.handleContactUnmerge(req('POST', {}), studio, owner, AWAY, {})));
  ok('undo that merge: both addresses go back with the record', u.status === 200 && pe.length >= 0 && db.tables.presence_person_emails.find((x) => x.email === 'bob.work@else.test')?.contact_id === AWAY && !db.tables.presence_person_emails.some((x) => x.email === 'bobby@home.test'), JSON.stringify(db.tables.presence_person_emails));
}

// ═══ 8. Let it in: a check that failed never puts the address on the person picked ═══
{
  const world = (extra = {}) => ({
    presence_sites: [{ id: STUDIO, client_id: null }],
    clients: [], presence_service_links: [],
    presence_contacts: [{ id: KEEP, site_id: STUDIO, name: 'Bob Shop', email: 'bob@shop.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' }, { id: OTHER, site_id: STUDIO, name: 'Cara Vance', email: 'cara@vance.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' }],
    presence_inbound_held: [{ id: HELD, site_id: STUDIO, from_email: 'bob.home@mail.test', from_name: 'Bob', subject: 'Re: your proposal', body: 'Looks good.', reason: 'unknown_sender', external_id: '<m-1@mail.test>', refs: [], status: 'held', created_at: '2026-12-13T10:00:00Z' }],
    presence_person_emails: [],
    presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_project_events: [], presence_projects: [],
    ...extra,
  });
  reset(world({ presence_person_emails: [{ id: 'eeeeeeee-0000-4000-8000-000000000002', site_id: STUDIO, email: 'bob.home@mail.test', contact_id: OTHER, client_id: null, added_by: 'x' }] }));
  db.failMethod.set('presence_person_emails', 'GET');   // whose address this is can't be read
  const r = await quiet(() => ending(H.handleHeldLetIn(req('POST', { kind: 'contact', id: KEEP }), studio, owner, HELD, {})));
  ok('let it in: whose address it is unreadable answers 502 and says nothing changed', r.status === 502 && /Nothing changed/.test(String(r.body?.message || '')), `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  ok('…and the email is still held', db.tables.presence_inbound_held[0].status === 'held');
  reset(world());
  db.failMethod.set('presence_person_emails', 'GET');
  const r2 = await quiet(() => ending(H.handleHeldLetIn(req('POST', { kind: 'contact', id: KEEP }), studio, owner, HELD, {})));
  ok('let it in, a new address: the read failing adds no row for the person picked (was: added, then 502, and the row stayed)', r2.status === 502 && !db.tables.presence_person_emails.length, `${r2.status} ${JSON.stringify(db.tables.presence_person_emails)}`);
  // sales item 357: the address filed under someone deleted since moves to the person picked
  reset(world({ presence_contacts: [{ id: KEEP, site_id: STUDIO, name: 'Bob Shop', email: 'bob@shop.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' }, { id: AWAY, site_id: STUDIO, name: 'Bobby', email: 'bobby@x.test', deleted_at: '2026-12-01T00:00:00Z', created_at: '2026-01-02T00:00:00Z' }],
    presence_person_emails: [{ id: 'eeeeeeee-0000-4000-8000-000000000003', site_id: STUDIO, email: 'bob.home@mail.test', contact_id: AWAY, client_id: null, added_by: 'x' }] }));
  const r3 = await quiet(() => ending(H.handleHeldLetIn(req('POST', { kind: 'contact', id: KEEP }), studio, owner, HELD, {})));
  ok('let it in: an address stuck on a deleted person moves to the one picked, and the email lands (was 502 every time, blaming a passing fault)', r3.status === 200 && db.tables.presence_person_emails[0].contact_id === KEEP && db.tables.presence_inbound_held[0].status === 'let_in', `${r3.status} ${JSON.stringify(r3.body).slice(0, 200)}`);
}

// ═══ 9. A Stripe plan change: "synced" only when set-up did what it had to ═══
{
  const CLIENT = 'ffffffff-0000-4000-8000-000000000001';
  reset({ presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'monitor', status: 'active', stripe_subscription_id: 'sub_1' }], presence_sites: [{ id: 'ffffffff-0000-4000-8000-000000000002', client_id: CLIENT, edition: 'monitor' }], clients: [{ id: CLIENT, name: 'Juniper Floral' }] });
  db.failMethod.set('presence_sites', 'GET');   // the site's edition can't be read
  const r = await quiet(() => ending(COM.handleCommerce(req('POST', { type: 'customer.subscription.updated', object: { id: 'sub_1', status: 'active', metadata: { client_id: CLIENT, plan: 'presence' }, items: { data: [{ price: { metadata: { plan: 'presence' } } }] } } }), '/commerce/billing-sync', 'POST', { kind: 'system' }, {})));
  ok('plan change: the site unreadable answers 502, so Stripe sends it again (was 200 "synced")', r.status === 502 && !r.body?.data?.synced, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
}

// ═══ 10. The 30-day let-go: a hiccup never leaves a record closed for good ═══
{
  const ID = 'abababab-0000-4000-8000-000000000001';
  reset({ presence_deleted_customers: [{ id: ID, client_id: CUSTOMER, deleted_at: '2026-10-01T00:00:00Z', restored_at: null, closed_at: null }], clients: [{ id: CUSTOMER, email: '', contact_email: null, contact_id: null }], presence_sites: [], presence_service_links: [] });
  db.failMethod.set('presence_invoices', 'GET');
  const s = await quiet(() => TR.runCustomerTrashSweep(5));
  ok('let-go: a check that failed takes the claim back, so the next run looks again (was closed and never looked at again)', db.tables.presence_deleted_customers[0].closed_at === null && s.failed === 1, JSON.stringify({ s, closed: db.tables.presence_deleted_customers[0].closed_at }));
  reset({ presence_deleted_customers: [{ id: ID, client_id: CUSTOMER, deleted_at: '2026-10-01T00:00:00Z', restored_at: null, closed_at: null }], clients: [{ id: CUSTOMER, email: '', contact_email: null, contact_id: null }], presence_sites: [], presence_service_links: [], presence_invoices: [] });
  const s2 = await quiet(() => TR.runCustomerTrashSweep(5));
  ok('let-go: a bare record whose email is empty text is removed, and counted only when it was (was counted, and kept)', s2.removed === 1 && !db.tables.clients.length, JSON.stringify({ s2, clients: db.tables.clients.length }));
}

// ═══ 11. sales item 357: Didn't land can be cleared, counts known senders, and keeps held mail on a passing fault ═══
{
  const L = await import(`${P}/lib/inbound_held.ts`);
  const held = (id, over = {}) => ({ id, site_id: STUDIO, from_email: 'x@y.test', from_name: '', subject: 's', body: 'b', reason: 'unknown_sender', external_id: `<${id}>`, refs: [], status: 'held', created_at: '2026-12-13T10:00:00Z', ...over });
  reset({ presence_inbound_held: [held(HELD), held('66666666-6666-4666-8666-666666666662', { from_email: 'bob@shop.test', reason: 'sender_auth' }), held('66666666-6666-4666-8666-666666666663', { from_email: 'spam@else.test', reason: 'sender_auth' })],
    presence_contacts: [{ id: KEEP, site_id: STUDIO, name: 'Bob Shop', email: 'Bob@Shop.test', deleted_at: null }], presence_person_emails: [] });
  ok('357: the count takes a failed sender check from someone on file (a client with a badly set-up domain), not from a stranger', (await L.heldCount(STUDIO)) === 2, String(await L.heldCount(STUDIO)));
  const d = await quiet(() => ending(H.handleHeldDismiss(studio, owner, HELD, {})));
  ok('357: "Not someone I know" takes it off the list', d.status === 200 && db.tables.presence_inbound_held.find((x) => x.id === HELD).status === 'dismissed' && (await L.listHeld(STUDIO)).length === 2, JSON.stringify(d));
  const again = await quiet(() => ending(H.handleHeldDismiss(studio, owner, HELD, {})));
  ok('357: …twice is a plain "not here any more"', again.status === 404);
  reset({ presence_person_emails: [{ id: 'eeeeeeee-0000-4000-8000-000000000009', site_id: STUDIO, email: 'bob.home@mail.test', contact_id: KEEP, client_id: null, added_by: 'x' }] });
  const rm = await quiet(() => ending(CMO.handleContactOtherEmailRemove(studio, KEEP, 'eeeeeeee-0000-4000-8000-000000000009', {})));
  ok('357: an address let in by mistake comes off their record', rm.status === 200 && !db.tables.presence_person_emails.length, JSON.stringify(rm));
  const other = await quiet(() => ending(CMO.handleContactOtherEmailRemove(studio, OTHER, 'eeeeeeee-0000-4000-8000-000000000009', {})));
  ok('357: …and only from the person it is on', other.status === 404);
  // held mail is dropped only for a database without the table, never on another "does not exist"
  reset({ presence_inbound_held: [] });
  refuse = (m, u) => m === 'GET' && u.includes('/rest/v1/presence_inbound_held');
  const inner2 = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('/rest/v1/presence_inbound_held') && (init.method || 'GET') === 'GET') ? new Response(JSON.stringify({ code: '42883', message: 'function public.lower_trim(text) does not exist' }), { status: 404, headers: { 'Content-Type': 'application/json' } }) : inner2(url, init);
  const kept = await L.holdInbound(STUDIO, { from_email: 'jane@home.test', from_name: 'Jane', subject: 'Hi', body: 'Hello', reason: 'unknown_sender', external_id: '<m-9>', refs: [] });
  globalThis.fetch = inner2; refuse = null;
  ok('357: a passing fault that says "does not exist" is tried again (failed), never dropped as an old database', kept === 'failed', kept);
}

// ═══ PR 707 review S9: Let it in never takes an address from a live person ═══
{
  reset({ presence_sites: [{ id: STUDIO, client_id: null }], presence_service_links: [],
    clients: [{ id: CUSTOMER, name: 'Juniper Floral', email: 'office@juniper.test', contact_email: null, contact_id: null, deleted_at: null }],
    presence_contacts: [{ id: KEEP, site_id: STUDIO, name: 'Bob Shop', email: 'bob@shop.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' }],
    presence_inbound_held: [{ id: HELD, site_id: STUDIO, from_email: 'bob.home@mail.test', from_name: 'Bob', subject: 'Hi', body: 'Hello', reason: 'unknown_sender', external_id: '<m-2@mail.test>', refs: [], status: 'held', created_at: '2026-12-13T10:00:00Z' }],
    presence_person_emails: [{ id: 'eeeeeeee-0000-4000-8000-000000000004', site_id: STUDIO, email: 'bob.home@mail.test', contact_id: null, client_id: CUSTOMER, added_by: 'x' }],
    presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_project_events: [], presence_projects: [] });
  const r = await quiet(() => ending(H.handleHeldLetIn(req('POST', { kind: 'contact', id: KEEP }), studio, owner, HELD, {})));
  ok('S9: an address on a customer whose link ended stays theirs: 409, never moved without a word', r.status === 409 && r.body?.error === 'someone_else' && db.tables.presence_person_emails[0].client_id === CUSTOMER, JSON.stringify(r).slice(0, 200));
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
