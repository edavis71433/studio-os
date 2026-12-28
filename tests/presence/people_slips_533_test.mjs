// ── Sales 533: four small truths about the people on a record ───────────────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/people_slips_533_test.mjs
//   1  a customer who closed their account: the studio's own pages go by the person and the business it knows, and say the
//      account is closed; no address stands there that nobody reads
//   2  somebody known only from a job of theirs can be made the main contact
//   3  "Add a person" fills the company in with the business, never with somebody's own name
//   4  somebody who isn't a customer yet and has two deals: their record shows both, as a customer's does (462)
// Every name is made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-533'); Deno.env.set('STRIPE_SECRET', ''); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-27T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OTHER = id('a', 3), OAK = id('c', 1), ELM = id('c', 2), WS = id('b', 1), UID = id('9', 1), AG = id('8', 1), PRJ = id('5', 1);
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO }, unique: { presence_sales_templates: [{ cols: ['site_id', 'kind', 'name'], where: (r) => /^__.*__$/.test(r.name) && !r.deleted_at }] } });
const P = '../../supabase/functions/presence';
const [N, C, CRM, MAIL, S] = await Promise.all(['lib/customer_names', 'routes/customers', 'routes/crm', 'routes/record_email', 'routes/sales'].map((f) => import(`${P}/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 900)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const rq = (path, method = 'GET', b) => new Request('https://fn.test/functions/v1/presence' + path, { method, headers: { 'x-dds-user-jwt': 'jwt-o' }, body: b ? JSON.stringify(b) : undefined });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

const MADE = '2026-10-01T00:00:00Z', DANA = id('d', 1), KIM = id('d', 4), ROBIN = id('d', 5);
const contact = (n, name, o = {}) => ({ id: id('d', n), site_id: STUDIO, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, phone: '', company: '', notes: '', client_id: null, tags: [], custom: {}, good_to_know: '', job_title: '', phone2: '', address: {}, found_via: '', merged_into: null, came_in: '', deleted_at: null, created_at: MADE, updated_at: MADE, ...o });
const deal = (n, person, title, o = {}) => ({ id: id('e', n), site_id: STUDIO, title, stage: 'proposal', contact_id: person, converted_client_id: null, converted_site_id: null, converted_at: null, created_project_id: null, source_submission_id: null, expected_value_cents: 10000 * n, retainer: null, next_step: null, next_step_at: null, deleted_at: null, created_at: `2026-11-0${n}T18:00:00Z`, updated_at: `2026-12-0${n}T18:00:00Z`, ...o });
const EMPTY = ['presence_deal_tasks', 'presence_person_events', 'presence_person_emails', 'presence_deal_events', 'presence_support_requests', 'presence_support_messages', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_broadcasts', 'presence_project_events', 'presence_project_messages', 'presence_proposals', 'presence_contracts', 'presence_estimates', 'presence_invoices', 'presence_recurring_invoices', 'presence_sales_templates', 'presence_site_transfers', 'presence_locations', 'presence_entitlements', 'presence_monitor_connections', 'presence_email_suppressions', 'presence_deal_stages'];
const seed = (over = {}) => { db.fail.clear(); db.failMethod.clear(); db.reset({
  ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  presence_sites: [{ ...site }],
  clients: [{ id: OAK, name: 'Oak Bakery', email: null, contact_email: null, contact_id: null, status: 'active', deleted_at: null, created_at: MADE }, { id: ELM, name: 'Elm Cafe', email: null, contact_email: null, contact_id: null, status: 'active', deleted_at: null, created_at: MADE }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test', status: 'active', deleted_at: null }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', home_site_id: STUDIO }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }], presence_agency_clients: [],
  presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: PRJ, customer_client_id: OAK, customer_site_id: null, status: 'active', deal_id: null, created_at: MADE }],
  presence_projects: [{ id: PRJ, site_id: STUDIO, name: 'Oak Bakery', status: 'active', client_id: OAK, client_visible: true, deal_id: null, deleted_at: null, created_at: MADE }],
  presence_identity: [], presence_contacts: [], presence_deals: [],
  ...structuredClone(over) }); };
const record = (q) => CRM.handleCrmRecord(rq('/crm/record?' + q), 'jwt-o', site, owner, {}).then(res);
const people = `/sales/customers/${OAK}/people`;
const press = (b) => C.handleCustomerRoute(rq(people, 'POST', b), people, 'POST', site, owner, {}).then(res);
const customer = () => C.handleCustomerRoute(rq(`/sales/customers/${OAK}`), `/sales/customers/${OAK}`, 'GET', site, owner, {}).then(res).then((r) => r.data);
const known = (pid) => db.tables.presence_contacts.find((p) => p.id === pid);

// ═══ 1. a closed account ═══
const GONE = { id: OAK, name: 'Deleted account', email: `deleted-${OAK}@deleted.invalid`, contact_email: null, contact_id: null, status: 'deleted', deleted_at: null, created_at: MADE };
const D = id('e', 1), won = (o) => deal(1, DANA, 'Menu pages', { stage: 'won', converted_client_id: OAK, converted_at: MADE, ...o });
const dana = (o) => contact(1, 'Dana Ortiz', { client_id: OAK, phone: '(818) 555-0110', ...o });
const closed = (o = {}) => seed({ clients: [GONE], presence_service_links: [], presence_projects: [], presence_contacts: [dana(o.person)], presence_deals: [won(o.deal)], ...o.over });
const head = (r) => { const h = r.data?.header || {}; return [h.name, h.person || '', h.email, h.phone, h.status, h.closed === true]; };
for (const [how, q] of [['its deal', `deal=${D}`], ['their person', `contact=${DANA}`]]) {
  closed(); let r = await record(q);
  ok(`opened from ${how}, a closed account goes by the person the studio knows, and says it is closed`, r.status === 200 && same(head(r), ['Dana Ortiz', '', 'dana@example.com', '(818) 555-0110', 'customer', true]), r.data?.header);
  closed({ person: { company: 'Oak Bakery' } }); r = await record(q);
  ok(`…by the business when there is one, with the person beside it (${how})`, same(head(r), ['Oak Bakery', 'Dana Ortiz', 'dana@example.com', '(818) 555-0110', 'customer', true]), r.data?.header);
}
closed({ person: { email: '' } }); let r = await record(`deal=${D}`);
ok('a person with no address of their own: none is shown', same(head(r), ['Dana Ortiz', '', '', '(818) 555-0110', 'customer', true]), r.data?.header);
for (const b of [{ deal_id: D }, { contact_id: DANA }, { deal_id: D, contact_id: DANA }]) { const to = await MAIL.recipientFor(STUDIO, b); ok(`…and Email has nobody to write to (${Object.keys(b).join(', ')})`, to.email === '' && to.name === 'Dana Ortiz', to); }
closed({ deal: { contact_id: null }, over: { presence_contacts: [] } }); r = await record(`deal=${D}`);
ok('nobody on file: it says what it is', same(head(r), ['Deleted account', '', '', '', 'customer', true]), r.data?.header);
r = await MAIL.recipientFor(STUDIO, { deal_id: D }); ok('…and Email has no address and no name', r.email === '' && r.name === '', r);
closed({ over: { presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: PRJ, customer_client_id: OAK, customer_site_id: null, status: 'active', deal_id: D, created_at: MADE }] } });
const listed = (await N.loadCustomerNames(STUDIO, [{ clientId: OAK, clientName: 'Deleted account' }]))[OAK];
ok('while they are still on Customers, the lists call them the same', listed.name === 'Dana Ortiz' && listed.person_name === '', listed);
const CD = await import(`${P}/routes/client_delivery.ts`); r = await CD.handleStudioCustomers(rq('/studio/customers'), 'jwt-o', site, owner, {}).then(res); const row = (r.data || []).find((x) => x.client_id === OAK);
ok('…on Customers too, with no address there that nobody reads', row?.name === 'Dana Ortiz' && row.email === '', row || r);
const own = await customer();
ok('…and on their own page: no stand-in address, no email promised', own.portal.email === '' && own.portal.gets_email === false && own.business_name === '', own.portal);
ok('…and nothing is offered to an account that is gone: no website, no invite, no next step', !own.offers.create_website && !own.offers.move_here && !own.offers.invite && !own.offers.invite_again && own.offers.delete === true && own.next_job === null, [own.offers, own.next_job]);
ok('…by one rule: that name is never anybody’s', same(N.customerNames({ clientName: 'Deleted account', contactName: 'Dana Ortiz' }), { name: 'Dana Ortiz', business_name: '', person_name: '' }) && same(N.customerNames({ clientName: 'Deleted account', siteBusinessName: 'Oak Bakery' }), { name: 'Oak Bakery', business_name: 'Oak Bakery', person_name: '' }) && N.customerNames({ clientName: 'Deleted account' }).name === 'Deleted account', [N.customerNames({ clientName: 'Deleted account', siteBusinessName: 'Oak Bakery' })]);
// (that it is the name closing an account leaves: tests/presence/account_close_205_test.mjs, which really closes one)
seed({ clients: [{ ...GONE, name: 'Oak Bakery', email: 'oak@example.com', status: 'active' }], presence_service_links: [], presence_projects: [], presence_contacts: [dana()], presence_deals: [won()] }); r = await record(`deal=${D}`);
ok('an account that is open reads as before', same(head(r).slice(0, 2), ['Oak Bakery', 'Dana Ortiz']) && r.data.header.closed === undefined, r.data?.header);

// ═══ 2. known only from a job ═══
// Oak Bakery was saved with Dana. Kim is on a job that was made into them, and was never put on the customer
const byJob = (kim = {}, jobs = []) => seed({ presence_contacts: [dana({ created_at: '2026-10-01T00:00:01Z' }), contact(4, 'Kim Vale', { phone: '(818) 555-0144', created_at: '2026-06-01T00:00:00Z', ...kim })], presence_deals: [deal(2, KIM, 'Photo day', { stage: 'won', converted_client_id: OAK, converted_at: '2026-11-20T00:00:00Z' }), ...jobs] });
byJob(); let c = await customer();
ok('Dana is their main contact, and Kim is offered beside their own people', c?.main_contact?.id === DANA && same(c.people.map((p) => p.id), [DANA]) && same(c.job_people, [{ id: KIM, name: 'Kim Vale', email: 'kim@example.com' }]), c);
r = await press({ contact_id: KIM, main: true }); c = await customer();
ok('one press makes Kim the main contact, and one of their people', r.status === 200 && r.data?.main === true && r.data.name === 'Kim Vale' && c.main_contact?.id === KIM && known(KIM).client_id === OAK && same(c.people.map((p) => p.id).sort(), [DANA, KIM]) && same(c.job_people, []), [r, c?.main_contact]);
r = await record('client_id=' + OAK); ok('…and the record is about Kim', r.data?.header?.person === 'Kim Vale' && r.data.header.phone === '(818) 555-0144' && r.data.header.email === 'kim@example.com', r.data?.header);
byJob({ client_id: ELM }, []); db.tables.presence_service_links.push({ id: id('6', 2), agency_site_id: STUDIO, project_id: id('5', 2), customer_client_id: ELM, customer_site_id: null, status: 'active', deal_id: null, created_at: MADE });
c = await customer(); r = await press({ contact_id: KIM, main: true });
ok('somebody who is with another customer isn’t offered, and the press says so', same(c.job_people, []) && r.status === 409 && r.message === 'Kim Vale is with another of your customers.' && known(KIM).client_id === ELM && (await customer()).main_contact?.id === DANA, [c?.job_people, r]);
r = await press({ name: 'Kim Vale', email: 'kim@example.com', main: true });
ok('…and when their email was typed, it says whose that email is', r.status === 409 && r.message === 'That email belongs to Kim Vale, who is with another of your customers.' && known(KIM).client_id === ELM, r);
byJob({ deleted_at: MADE }); c = await customer(); r = await press({ contact_id: KIM, main: true });
ok('…nor somebody who was deleted', same(c.job_people, []) && r.status === 404, [c?.job_people, r]);
byJob(); db.tables.presence_deals[0].converted_client_id = null; r = await press({ contact_id: KIM, main: true });
ok('somebody on no job of theirs still isn’t with this customer', r.status === 404 && known(KIM).client_id === null, r);
byJob({ client_id: OAK }); db.tables.presence_deals[0].deleted_at = MADE; r = await press({ contact_id: KIM, main: true });
ok('one of their own people is as before', r.status === 200 && (await customer()).main_contact?.id === KIM, r);
byJob(); db.fail.add('presence_deals'); r = await press({ contact_id: KIM, main: true }).catch((e) => ({ threw: e?.name })); db.fail.clear();
ok('their jobs can’t be read: nothing is changed, and it is never “isn’t with this customer”', (r.threw || r.status >= 500) && known(KIM).client_id === null, r);
byJob(); db.fail.add('presence_sales_templates'); r = await press({ contact_id: KIM, main: true }).catch((e) => ({ threw: e?.name })); db.fail.clear(); c = await customer();
ok('what was said before can’t be read: Kim isn’t put on either', (r.threw || r.status >= 500) && known(KIM).client_id === null && c.main_contact?.id === DANA, [r, known(KIM).client_id]);
byJob(); db.failMethod.set('presence_sales_templates', 'POST'); r = await press({ contact_id: KIM, main: true }); db.failMethod.clear(); c = await customer(); const again = await press({ contact_id: KIM, main: true });
ok('it can’t be saved: it says so, Dana still is, and the same press works after', r.status === 502 && c.main_contact?.id === DANA && again.status === 200 && (await customer()).main_contact?.id === KIM, [r, c.main_contact, again]);

// ═══ 3. the company a new person gets ═══
const adds = async (b, over) => { seed(over); const a = await press(b); return known(a.data?.id)?.company; };
const named = (name, o = {}) => ({ clients: [{ id: OAK, name, email: null, contact_email: null, contact_id: null, status: 'active', deleted_at: null, created_at: MADE }, { id: STUDIO_CLIENT, name: 'Studio', status: 'active', deleted_at: null }], presence_contacts: [dana(o.dana)], ...o.over });
const site1 = (business) => ({ presence_sites: [{ ...site }, { id: WS, client_id: OAK, status: 'live', edition: 'presence' }], presence_identity: [{ site_id: WS, business_name: business }], presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: PRJ, customer_client_id: OAK, customer_site_id: WS, status: 'active', deal_id: null, created_at: MADE }] });
const HELPER = { name: 'Robin Helper', phone: '(818) 555-0172', main: false };
for (const [what, want, over] of [
  ['a customer with a business’s name: that business', 'Oak Bakery', named('Oak Bakery')],
  ['a customer who is a person: no company', '', named('Dana Ortiz')],
  ['…written another way', '', named('dana  ortiz')],
  ['…with a business name on their website: that one', 'Oak Bakery', named('Dana Ortiz', { over: site1('Oak Bakery') })],
  ['…with her own name on their website, as a won deal leaves it: none', '', named('Dana Ortiz', { over: site1('Dana Ortiz') })],
  ['…with the business on her own record: that one', 'Oak Bakery', named('Dana Ortiz', { dana: { company: 'Oak Bakery' } })],
  ['…known only from the job that made them a customer: none', '', named('Dana Ortiz', { dana: { client_id: null }, over: { presence_deals: [won()] } })],
  ['a contact kept under the business’s name: that business', 'Oak Bakery', named('Oak Bakery', { dana: { name: 'Oak Bakery' } })],
  ['nobody on file, and a business’s name: that business', 'Fennel Yoga', named('Fennel Yoga', { over: { presence_contacts: [] } })],
]) { const got = await adds(HELPER, over); ok(what, got === want, [got, want]); }
ok('the customer herself, the first person put on: no company, never her own name', await adds({ name: 'Dana Ortiz', main: true }, named('Dana Ortiz', { over: { presence_contacts: [] } })) === '');
seed(named('Dana Ortiz')); db.fail.add('presence_identity'); r = await press(HELPER); db.fail.clear();
ok('a person is put on whatever can’t be read about the business', r.status === 201 && known(r.data.id)?.client_id === OAK, r);
seed(named('Dana Ortiz', { over: { presence_contacts: [dana(), contact(5, 'Robin Helper', { company: 'Helper Co' })] } })); r = await press({ ...HELPER, email: 'robin@example.com' });
ok('somebody already in Contacts keeps their own company', known(ROBIN).company === 'Helper Co' && known(ROBIN).client_id === OAK, known(ROBIN));

// two copies kept by hand, one on the pages and one here: the words themselves are what has to match (text_checks_allowed.json)
const page = await Deno.readTextFile(new URL('../../shell-kit.js', import.meta.url)), T = await import(`${P}/lib/their_business.ts`);
ok('what reads as a business’s name is the same here as on the pages', page.includes(`var BUSINESS_WORD = ${T.BUSINESS_WORD};`), String(T.BUSINESS_WORD));

// ═══ 4. two deals and no customer yet ═══
const VIC = id('d', 3), D1 = id('e', 1), D2 = id('e', 2), REBUILD = 'Shop website', LOGO = 'Logo';
const event = (n, dealId, kind, detail, at) => ({ id: id('1', n), site_id: STUDIO, deal_id: dealId, kind, from_stage: null, to_stage: null, detail, actor: 'owner@studio.test', created_at: at });
const bill = (n, dealId, title, cents, o) => ({ id: id('f', n), site_id: STUDIO, deal_id: dealId, customer_client_id: null, customer_site_id: null, title, description: '', amount_cents: cents, currency: 'usd', purpose: 'service', status: 'open', due_date: '2026-12-20', number: n, first_sent_at: '2026-12-05T00:00:00Z', link_gen: 1, stripe_url: 'https://pay.example/' + n, processing_since: null, paid_at: null, lines: [], deleted_at: null, created_at: `2026-12-0${n}T00:00:00Z`, ...o });
const two = (over = {}) => seed({ presence_contacts: [contact(3, 'Vic Stone', { came_in: 'form' }), contact(7, 'Fay Reed')],
  presence_deals: [deal(1, VIC, REBUILD, { source_submission_id: id('0', 1), next_step: 'Send the proposal', next_step_at: '2026-12-22' }), deal(2, VIC, LOGO, { next_step: 'Ring Vic', next_step_at: '2026-12-29' }), deal(5, id('d', 7), 'Fay’s site', { next_step: 'Fay only', next_step_at: '2026-12-21' })],
  presence_form_submissions: [{ id: id('0', 1), site_id: STUDIO, form_kind: 'contact', message: 'I need a shop website', created_at: '2026-11-01T17:00:00Z' }],
  presence_deal_events: [event(1, D1, 'note', { activity_kind: 'call', body: 'Talked about the shop' }, '2026-12-02T18:00:00Z'), event(2, D2, 'note', { activity_kind: 'call', body: 'Talked about the logo' }, '2026-12-03T18:00:00Z'), event(3, id('e', 5), 'note', { activity_kind: 'call', body: 'Fay called' }, '2026-12-04T18:00:00Z')],
  presence_deal_tasks: [{ id: id('2', 1), site_id: STUDIO, deal_id: D1, contact_id: null, client_id: null, title: 'Price the shop', due_date: '2026-12-28', status: 'open', completed_at: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z' }],
  presence_invoices: [bill(1, D1, 'Shop deposit', 30000), bill(2, D2, 'Logo deposit', 20000), bill(3, id('e', 5), 'Fay’s deposit', 7700)],
  ...over });
const activity = (q) => CRM.handleCrmActivity(rq(`/crm/activity?today=2026-12-27&${q}`), 'jwt-o', site, owner, {}).then(res);
const lines = (x) => (x.data?.items || []).map((i) => [String(i.body || i.title || i.subject || ''), i.job || '']);
const has = (x, w, job) => lines(x).some(([t, j]) => t.includes(w) && (job === undefined || j === job));
for (const [how, q] of [['the person', `contact=${VIC}`], ['one deal', `deal=${D1}&contact=${VIC}`], ['the other', `deal=${D2}&contact=${VIC}`], ['a deal alone', `deal=${D1}`]]) {
  two(); r = await activity(q);
  ok(`opened by ${how}: what was said on both, each with its job`, has(r, 'Talked about the shop', REBUILD) && has(r, 'Talked about the logo', LOGO) && has(r, 'I need a shop website', REBUILD) && !has(r, 'Fay called'), lines(r));
  const up = JSON.stringify(r.data?.upcoming || []);
  ok('…and what is coming up or late on both', ['Send the proposal', 'Ring Vic', 'Price the shop', 'Shop deposit', 'Logo deposit'].every((w) => up.includes(w)) && !/Fay/.test(up), up);
}
for (const [how, q, at, more] of [['the person', `contact=${VIC}`, D2, 30000], ['one deal', `deal=${D1}`, D1, 20000]]) {
  two(); r = await record(q);
  ok(`the record opened by ${how} names both deals`, r.data?.identity?.deal_id === at && same((r.data.related_deals || []).map((d) => [d.name, d.owed_cents]).sort(), [[LOGO, 20000], [REBUILD, 30000]]), r.data?.related_deals);
  ok('…and counts what both wait on, with how much is on the other', r.data?.highlights?.owed_cents === 50000 && r.data.highlights.other_owed_cents === more && r.data.header.status === 'contact', r.data?.highlights);
}
two(); db.tables.presence_deals[1].contact_id = id('d', 7); r = await activity(`deal=${D1}`); let rec = await record(`deal=${D1}`);
ok('with one deal it is as before: that deal, and no job’s name', has(r, 'Talked about the shop', '') && !has(r, 'logo') && rec.data.highlights.owed_cents === 30000 && rec.data.highlights.other_owed_cents === undefined && (rec.data.related_deals || []).length < 2, [lines(r), rec.data?.highlights]);
two(); db.tables.presence_deals[1].deleted_at = MADE; r = await activity(`deal=${D1}`); ok('…a deleted deal isn’t one', !has(r, 'logo') && has(r, 'Talked about the shop', ''), lines(r));
two(); Object.assign(db.tables.presence_deals[1], { converted_client_id: OAK, stage: 'won' }); r = await activity(`deal=${D1}`); rec = await record(`deal=${D1}`);
ok('…nor one that was made into a customer: that is theirs', !has(r, 'logo') && !(rec.data.related_deals || []).some((d) => d.id === D2), [lines(r), rec.data?.related_deals]);
two(); db.tables.presence_deals.push(deal(6, VIC, 'Elsewhere', { site_id: OTHER })); r = await record(`deal=${D1}`); ok('…nor another studio’s', !(r.data.related_deals || []).some((d) => d.name === 'Elsewhere'), r.data?.related_deals);
two({ presence_contacts: [] , presence_deals: [deal(1, null, REBUILD), deal(2, null, LOGO)] }); r = await activity(`deal=${D1}`); rec = await record(`deal=${D1}`);
ok('a deal with nobody on it is alone', r.status === 200 && !has(r, 'logo') && rec.status === 200 && (rec.data.related_deals || []).length < 2, [lines(r), rec.data?.related_deals]);
two(); db.fail.add('presence_deals'); r = await activity(`contact=${VIC}`); db.fail.clear(); ok('their deals can’t be read: it couldn’t load, never one deal alone', r.status === 502, [r.status, lines(r)]);
two(); r = await CRM.handleCrmMessages(rq(`/crm/messages?deal=${D1}`), 'jwt-o', site, owner, {}).then(res);
ok('the plain conversation has both too', (r.data?.items || []).some((i) => /the logo/.test(i.body) && i.job === LOGO) && (r.data?.items || []).some((i) => /the shop/.test(i.body) && i.job === REBUILD), r.data?.items);

console.log(`\n${pass} passed, ${fail} failed`); if (fail) Deno.exit(1);
