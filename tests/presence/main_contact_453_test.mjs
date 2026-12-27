// ── Sales 453: whose name, phone and "Hi …," a customer has when several people are on them ───────
//   deno run --allow-read --allow-env --allow-net tests/presence/main_contact_453_test.mjs
// Oak Bakery was saved with Dana Ortiz. "Add a person…" put Robin Helper on, and Robin's name and phone stood on the record and
// the lists and "Hi Robin," opened the emails: the newest person with a company won, and Add a person fills the company in. The
// form asks now whether they are the main contact, and what is asked is kept. A customer nobody was asked about goes by who
// signs in, who was on the job that made them, who was saved with them. Somebody added as not the main contact is never the name,
// the phone or the "Hi", and never where a new sign-in or a new website is offered. All made up.
Deno.env.set('PRESENCE_LINK_SECRET', 'test-secret-453'); Deno.env.set('STRIPE_SECRET', ''); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-26T20:00:00.000Z', { ticking: true });
const id = (p, n) => `${p.repeat(8)}-${p.repeat(4)}-4${p.repeat(3)}-8${p.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = id('a', 1), STUDIO_CLIENT = id('a', 2), OTHER = id('a', 3), OAK = id('c', 1), ELM = id('c', 2), WS = id('b', 1), UID = id('9', 1), AG = id('8', 1), PRJ = id('5', 1);
const db = installFakePostgrest({ users: { 'jwt-o': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-o': STUDIO }, unique: { presence_sales_templates: [{ cols: ['site_id', 'kind', 'name'], where: (r) => /^__.*__$/.test(r.name) && !r.deleted_at }] } });
const P = '../../supabase/functions/presence';
let lost = '';   // one read that gets no answer, by the start of its address
const answered = globalThis.fetch;
globalThis.fetch = async (url, init) => (lost && String(url?.url || url).includes(lost) ? new Response('{"message":"upstream"}', { status: 503, headers: { 'Content-Type': 'application/json' } }) : answered(url, init));
const [OWN, REACH, SELL, N, DB, C, CRM, MAIL, MORE, ERASE, D, FD] = await Promise.all(['lib/own_person', 'lib/client_reach', 'lib/site_transfer', 'lib/customer_names', 'lib/db', 'routes/customers', 'routes/crm', 'routes/record_email', 'routes/contacts_more', 'routes/erase_person', 'routes/client_delivery', 'agency/first_draft'].map((f) => import(`${P}/${f}.ts`)));
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, (typeof note === 'string' ? note : JSON.stringify(note) || '').slice(0, 600)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-o', requestId: 't' };
const rq = (path, method = 'GET', b, headers = {}) => new Request('https://fn.test/functions/v1/presence' + path, { method, headers: { 'x-dds-user-jwt': 'jwt-o', ...headers }, body: b ? JSON.stringify(b) : undefined });
const res = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

const MADE = '2026-10-01T00:00:00Z', JUNE = '2026-06-01T00:00:00Z', LATER = '2026-12-26T19:00:00Z';
const contact = (n, o) => ({ id: id('d', n), site_id: STUDIO, name: 'Person ' + n, email: `p${n}@example.com`, phone: '', company: '', notes: '', client_id: null, tags: [], custom: {}, good_to_know: '', job_title: '', phone2: '', address: {}, found_via: '', merged_into: null, came_in: '', deleted_at: null, created_at: MADE, updated_at: MADE, ...o });
const deal = (n, person, o = {}) => ({ id: id('e', n), site_id: STUDIO, title: 'Job ' + n, stage: 'proposal', contact_id: person ? id('d', person) : null, converted_client_id: null, converted_site_id: null, created_project_id: null, expected_value_cents: 70000, retainer: null, next_step: '', next_step_at: null, source_submission_id: null, converted_at: null, deleted_at: null, created_at: MADE, updated_at: `2026-12-0${n}T00:00:00Z`, ...o });
const DANA = contact(1, { name: 'Dana Ortiz', client_id: OAK, email: 'dana@example.com', phone: '(818) 555-0110', created_at: '2026-10-01T00:00:01Z' });
const ROBIN = contact(5, { name: 'Robin Helper', client_id: OAK, email: 'robin@example.com', phone: '(818) 555-0172', company: 'Oak Bakery', created_at: LATER, updated_at: LATER });
const KIM = contact(4, { name: 'Kim Vale', client_id: OAK, email: 'kim@example.com', phone: '(818) 555-0144', created_at: JUNE });
const made = (n, person, o = {}) => deal(n, person, { stage: 'won', converted_client_id: OAK, converted_at: MADE, ...o });
const EMPTY = ['presence_deal_tasks', 'presence_person_events', 'presence_person_emails', 'presence_deal_events', 'presence_support_requests', 'presence_support_messages', 'presence_form_submissions', 'presence_appointments', 'presence_broadcast_sends', 'presence_project_events', 'presence_project_messages', 'presence_proposals', 'presence_contracts', 'presence_estimates', 'presence_invoices', 'presence_recurring_invoices', 'presence_settings', 'presence_sales_templates', 'presence_plan_notices', 'presence_approvals', 'presence_media', 'presence_moments', 'presence_connections', 'presence_customer_endings', 'presence_site_members', 'presence_site_transfers', 'presence_monitor_connections', 'presence_deleted_customers', 'presence_deleted_rows', 'presence_reviews', 'presence_review_requests', 'presence_sent_emails', 'presence_inbound_held', 'email_outbox', 'email_suppressions', 'presence_erasures', 'presence_testimonials', 'presence_google_reviews', 'presence_sales_ai', 'presence_customer_time', 'presence_survey_answers', 'presence_prospects', 'presence_pitch_packs', 'contacts'];
const seed = (people = [DANA], jobs = [], o = {}) => { db.fail.clear(); db.failMethod.clear(); db.reset({
  ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  presence_sites: [{ ...site }, { id: WS, client_id: OAK, status: 'live', edition: 'presence', name: 'Oak Bakery', last_published_at: null }],
  clients: [{ id: OAK, name: 'Oak Bakery', email: null, contact_email: null, contact_id: null, deleted_at: null, created_at: MADE, ...o.client }, { id: ELM, name: 'Elm Cafe', email: null, contact_email: null, contact_id: null, deleted_at: null, created_at: MADE }, { id: STUDIO_CLIENT, name: 'Studio', email: 'owner@studio.test' }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', home_site_id: STUDIO }], presence_agency_members: [{ id: id('8', 2), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }], presence_agency_clients: [{ site_id: WS, agency_id: AG, status: 'active' }],
  presence_service_links: [{ id: id('6', 1), agency_site_id: STUDIO, project_id: PRJ, customer_client_id: OAK, customer_site_id: WS, status: 'active', deal_id: null, created_at: '2026-10-01T00:00:01Z' }],
  presence_projects: [{ id: PRJ, site_id: STUDIO, name: 'Oak Bakery', status: 'active', client_id: OAK, client_visible: true, deleted_at: null, created_at: MADE }],
  presence_identity: [{ site_id: WS, business_name: o.business ?? 'Oak Bakery' }],
  presence_contacts: structuredClone(people), presence_deals: structuredClone(jobs),
}); };
const note = () => { const r = db.tables.presence_sales_templates.find((x) => x.site_id === STUDIO && x.name === '__main_contact__' && !x.deleted_at); return r ? JSON.parse(r.body) : null; };
const said = (n, yes = true) => db.tables.presence_sales_templates.push({ id: id('7', 1), site_id: STUDIO, kind: 'proposal', name: '__main_contact__', title: '', body: JSON.stringify({ [OAK]: { main: n ? id('d', n) : '', said: yes } }), created_by: '', deleted_at: null, created_at: LATER, updated_at: LATER });
const read = (path) => DB.svc(path).then((r) => DB.mustRows(r, 'a read'));
const seedOf = (o = {}) => ({ clientId: OAK, clientName: db.tables.clients[0].name, customerSiteId: WS, ...o });
/** What the lists say: the customer's name, the person beside it, the phone, and who an email says "Hi" to. */
const says = async (o) => { const n = (await N.loadCustomerNames(STUDIO, [seedOf(o)], read))[OAK]; return [n.name, n.person_name, n.phone, await N.personToGreet(STUDIO, seedOf(o), read)]; };
const is = async (what, want, o) => { const got = await says(o); ok(what, same(got, want), { got, want }); };
const AS_DANA = ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', 'Dana'], NOBODY = ['Oak Bakery', '', '', ''];
const press = (b) => { const path = `/sales/customers/${OAK}/people`; return C.handleCustomerRoute(rq(path, 'POST', b), path, 'POST', site, owner, {}).then(res); };
const customer = () => { const path = `/sales/customers/${OAK}`; return C.handleCustomerRoute(rq(path), path, 'GET', site, owner, {}).then(res).then((r) => r.data); };
const record = (q = 'client_id=' + OAK) => CRM.handleCrmRecord(rq('/crm/record?' + q), 'jwt-o', site, owner, {}).then(res).then((r) => r.data);
const head = (r) => [r.header.name, r.header.person || '', r.header.phone || '', r.header.email || ''];

// ═══ a customer nobody was asked about: found from what is there ═══
seed([DANA, ROBIN]);
await is('saved with Dana, and a helper put on later: still Dana', AS_DANA);
seed([DANA, { ...ROBIN, company: 'Helper Co', created_at: JUNE }], [], { business: '' });
await is('…a helper who was in Contacts long before, with a business of his own: still Dana, and still Oak Bakery', AS_DANA);
seed([DANA, ROBIN], [], { client: { name: 'Dana Ortiz' }, business: '' });
await is('the customer is a person: her own name, once, and her phone', ['Dana Ortiz', '', '(818) 555-0110', '']);
seed([DANA, ROBIN], [], { client: { name: 'Dana Ortiz' } });
await is('…with a business name on their website: the business, and Dana', AS_DANA);
seed([{ ...DANA, company: 'Oak Street Bakery' }, ROBIN], [], { client: { name: 'Dana Ortiz' }, business: '' });
await is('…with the business on Dana’s own record: that business, never the helper’s', AS_DANA.with(0, 'Oak Street Bakery'));
seed([KIM, ROBIN], [made(1, 4)]);
await is('a deal made them a customer: the person it was with', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim']);
seed([{ ...KIM, client_id: ELM }, ROBIN], [made(1, 4)]);
await is('…who also has a second business: still theirs here', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim']);
seed([DANA, KIM], [made(2, 4, { converted_at: '2026-11-20T00:00:00Z', created_at: '2026-11-19T00:00:00Z' })]);
await is('somebody else’s job, started months later: still who they were saved with', AS_DANA);
seed([{ ...KIM, created_at: '2026-11-19T00:00:00Z' }, ROBIN], [made(2, 4, { converted_at: '2026-11-20T00:00:00Z', created_at: '2026-11-19T00:00:00Z' })]);
await is('nobody was saved with them: the person on their first job', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim']);
seed([ROBIN]);
await is('one person is on them, and nobody was asked: that person, as today', ['Oak Bakery', 'Robin Helper', '(818) 555-0172', 'Robin']);
seed([]);
await is('nobody is on them: their own name, no phone, and an email says Hello', NOBODY);
seed([], [], { client: { name: 'Dana Ortiz' } });
await is('…and saved under a person’s name: that name beside the business, as today', ['Oak Bakery', 'Dana Ortiz', '', 'Dana']);
seed([{ ...DANA, created_at: '2026-10-20T00:00:00Z' }, ROBIN], [], { client: { email: 'dana@example.com' } });
await is('Dana signs in, and was put on later herself: Dana', AS_DANA);
seed([{ ...DANA, email: 'home@example.com', created_at: '2026-10-20T00:00:00Z' }, ROBIN], [], { client: { contact_email: 'Dana@Example.com' } }); db.tables.presence_person_emails.push({ id: id('2', 1), site_id: STUDIO, contact_id: id('d', 1), email: 'dana@example.com', created_at: LATER });
await is('…with the address she signs in with kept as another one of hers', AS_DANA);
seed([ROBIN, { ...DANA, created_at: '2026-10-20T00:00:00Z' }]);
await is('nobody signs in, and both were put on later: the first of them', AS_DANA);

// ═══ asked: the tick on Add a person ═══
seed([]); let r = await press({ name: 'Dana Ortiz', email: 'dana@example.com', phone: '(818) 555-0110', main: true });
ok('nobody was on them. Dana is added as their main contact, and it is kept', r.status === 201 && r.data?.added === true && r.data.main === true && same(note(), { [OAK]: { main: r.data.id, said: true } }), [r, note()]);
await is('…so she is their name, their phone and the “Hi”', AS_DANA);
r = await press({ name: 'Robin Helper', phone: '(818) 555-0172', main: false });
ok('a helper is added as not their main contact: Dana stays noted', r.status === 201 && r.data?.main === false && same(Object.values(note()), [{ main: db.tables.presence_contacts[0].id, said: true, not: [r.data.id] }]), [r, note()]);
await is('…and nothing the helper has shows', AS_DANA);
seed([]); r = await press({ name: 'Robin Helper', phone: '(818) 555-0172', main: false });
ok('the first person ever put on them is a helper: it is kept that nobody is their main contact', r.status === 201 && same(note(), { [OAK]: { main: '', said: false, not: [r.data?.id] } }), [r, note()]);
await is('…so they keep their own name, no phone shows, and an email says Hello', NOBODY);
r = await press({ name: 'Dana Ortiz', phone: '(818) 555-0110', main: true });
await is('…until Dana is added as their main contact', AS_DANA);
seed([DANA]); r = await press({ name: 'Robin Helper', phone: '(818) 555-0172', main: false });
ok('Dana was there and nobody was asked before: it is kept that it is her', same(note(), { [OAK]: { main: id('d', 1), said: false, not: [r.data?.id] } }), note()); const robin = r.data?.id;
db.tables.clients[0].email = 'kim@example.com'; db.tables.presence_contacts.push(structuredClone(KIM));
await is('…and once somebody of theirs signs in, that one comes before who it was', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim']);
r = await press({ contact_id: id('d', 1), main: true });
ok('the record’s menu makes Dana their main contact', r.status === 200 && r.data?.main === true && r.data.name === 'Dana Ortiz' && same(note(), { [OAK]: { main: id('d', 1), said: true, not: [robin] } }), [r, note()]);
await is('…and what the studio said comes before who signs in', AS_DANA);
await is('…while an email to the address Kim signs in with says “Hi Kim,”', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim'], { to: 'kim@example.com' });
await is('…and one to an address nobody has says it to the main contact', AS_DANA, { to: 'office@example.com' });
seed([DANA, ROBIN]); r = await press({ name: 'Robin Helper', email: 'robin@example.com', main: true });
ok('somebody who is one of theirs already, with the tick on: they become it', r.status === 200 && r.data?.already === true && r.data.main === true && note()?.[OAK]?.main === id('d', 5), [r, note()]);
await is('…name, phone and “Hi”', ['Oak Bakery', 'Robin Helper', '(818) 555-0172', 'Robin']);
seed([DANA, ROBIN]); r = await press({ name: 'Robin Helper', email: 'robin@example.com', main: false });
ok('…with the tick off: nothing changes', r.status === 200 && r.data?.already === true && r.data.main === false && note()?.[OAK]?.main === id('d', 1), [r, note()]);

// ═══ a page that doesn't ask yet still adds a person ═══
seed([]); r = await press({ name: 'Dana Ortiz', phone: '(818) 555-0110' });
ok('an older page, and nobody on them: the person is added', r.status === 201 && r.data?.added === true, r);
await is('…and is who shows, as that page always did', AS_DANA);
r = await press({ name: 'Robin Helper', phone: '(818) 555-0172' });
ok('an older page, and Dana is there: the helper is added', r.status === 201 && r.data?.added === true && db.tables.presence_contacts.length === 2, r);
await is('…and Dana stays', AS_DANA);
seed([]); await press({ name: 'Robin Helper', email: 'robin@example.com', main: false }); await press({ name: 'Robin Helper', email: 'robin@example.com' });
await is('…and it never undoes what was said: the helper stays a helper', NOBODY);

// ═══ who may be made it ═══
seed([DANA, contact(6, { name: 'Vic Stone' }), contact(7, { name: 'Ana Reed', client_id: OAK, deleted_at: LATER }), contact(8, { site_id: OTHER, name: 'Sam Other', client_id: OAK })]);
for (const [what, b, want] of [['a stranger', { contact_id: id('d', 6), main: true }, 404], ['somebody who was deleted', { contact_id: id('d', 7), main: true }, 404], ['another studio’s person', { contact_id: id('d', 8), main: true }, 404], ['nobody at all', { contact_id: 'x', main: true }, 404]]) { r = await press(b); ok(`${what} can’t be made it, and nothing is kept`, r.status === want && !!r.message && note() === null, [r, note()]); }

// ═══ the one it was is taken off, deleted, merged or erased ═══
const DEE = contact(9, { name: 'Dee Marsh', client_id: OAK, email: 'dee@example.com', phone: '(818) 555-0199', created_at: '2026-11-02T00:00:00Z' });
seed([DANA, DEE, ROBIN]); said(9); await is('the studio said Dee: Dee', ['Oak Bakery', 'Dee Marsh', '(818) 555-0199', 'Dee']);
db.tables.presence_contacts[1].client_id = null; await is('Dee comes off them: the next that fits, Dana, never the helper', AS_DANA);
seed([DANA, DEE, ROBIN]); said(9); db.tables.presence_contacts[1].deleted_at = LATER; await is('Dee is deleted: Dana', AS_DANA);
seed([{ ...DEE, deleted_at: LATER }, ROBIN]); said(9); await is('…with nobody else who fits: their own name, never the helper', NOBODY);
db.tables.presence_contacts[0].deleted_at = null; await is('…and Dee is put back: Dee', ['Oak Bakery', 'Dee Marsh', '(818) 555-0199', 'Dee']);
const merge = (keep, from) => { const path = `/sales/contacts/${id('d', keep)}/merge`; return MORE.handleContactMerge(rq(path, 'POST', { from: id('d', from), confirm: true }), site, owner, id('d', keep), {}).then(res); };
seed([DANA, contact(9, { ...DEE, id: id('d', 9), email: '' }), ROBIN, contact(10, { name: 'Dee M. Marsh', email: 'dee@example.com' })]); said(9);
r = await merge(10, 9); await is('Dee’s two records are merged: the one that was kept', ['Oak Bakery', 'Dee M. Marsh', '(818) 555-0199', 'Dee']);
ok('…and the note itself wasn’t written over, so Undo puts it right', r.status === 200 && note()?.[OAK]?.main === id('d', 9), [r.status, r.message, note()]);
r = await MORE.handleContactUnmerge(rq('/x', 'POST'), site, owner, id('d', 9), {}).then(res); await is('…undone: Dee as before', ['Oak Bakery', 'Dee Marsh', '(818) 555-0199', 'Dee']);
seed([contact(9, { ...DEE, id: id('d', 9), deleted_at: LATER, merged_into: id('d', 10) }), contact(10, { ...DEE, id: id('d', 10), deleted_at: LATER, merged_into: id('d', 11) }), contact(11, { ...DEE, id: id('d', 11), name: 'Dee Marsh-Cole' }), ROBIN]); said(9);
await is('…merged twice over: the one that is left', ['Oak Bakery', 'Dee Marsh-Cole', '(818) 555-0199', 'Dee']);
seed([DANA, DEE, ROBIN]); said(9, false);
r = await ERASE.handleErasePerson(rq('/x', 'POST', { confirm: 'dee@example.com' }), 'POST', site, owner, id('d', 9), {}).then(res);
ok('Dee is erased: the note names nobody, and they stay a customer who was asked about', r.status === 200 && !db.tables.presence_contacts.some((c) => c.id === id('d', 9)) && same(note(), { [OAK]: { main: '', said: false } }), [r, note()]);
await is('…so it is Dana, who they were saved with', AS_DANA);
seed([DANA, DEE, ROBIN]); said(1); const noted = note(); noted[OAK].not = [id('d', 9), id('d', 5)]; db.tables.presence_sales_templates[0].body = JSON.stringify(noted);
r = await ERASE.handleErasePerson(rq('/x', 'POST', { confirm: 'dee@example.com' }), 'POST', site, owner, id('d', 9), {}).then(res);
ok('…and somebody noted as not the main contact is erased from the note too, and the rest of it stays', r.status === 200 && same(note(), { [OAK]: { main: id('d', 1), said: true, not: [id('d', 5)] } }), [r, note()]);
seed([DEE, ROBIN]); said(9); await ERASE.handleErasePerson(rq('/x', 'POST', { confirm: 'dee@example.com' }), 'POST', site, owner, id('d', 9), {});
await is('…and with nobody who fits, nobody: never the helper', NOBODY);
seed([DANA, DEE]); said(9); db.failMethod.set('presence_sales_templates', 'PATCH'); db.refusedOnPurpose = true;
r = await ERASE.handleErasePerson(rq('/x', 'POST', { confirm: 'dee@example.com' }), 'POST', site, owner, id('d', 9), {}).then(res); db.refusedOnPurpose = false; db.failMethod.clear();
ok('…and when the note can’t be changed, Erase stops there and says so, with the person still to erase', r.status >= 500 && /main contact/.test(r.message || '') && db.tables.presence_contacts.some((c) => c.id === id('d', 9)), r);

// ═══ two studios with the same customer ═══
seed([DANA, contact(8, { site_id: OTHER, name: 'Sam Other', client_id: OAK, phone: '(818) 555-0188', company: 'Other Studio Client', created_at: MADE })]);
db.tables.presence_sales_templates.push({ id: id('7', 2), site_id: OTHER, kind: 'proposal', name: '__main_contact__', title: '', body: JSON.stringify({ [OAK]: { main: id('d', 8), said: true } }), created_by: '', deleted_at: null, created_at: LATER, updated_at: LATER });
await is('another studio’s person and what that studio said are never read here', AS_DANA);

// ═══ a read that fails names nobody, and is never “nobody” ═══
for (const t of ['presence_contacts', 'presence_deals', 'presence_sales_templates', 'clients', 'presence_service_links']) { seed([ROBIN, DANA]); said(1); if (t === 'clients' || t === 'presence_service_links') db.tables.presence_sales_templates.length = 0; db.fail.add(t); const got = await says(); db.fail.clear(); ok(`${t} can’t be read: the plain name, and nobody beside it`, same(got, NOBODY), got); }
seed([DANA]); db.fail.add('presence_sales_templates'); let c = await customer(); db.fail.clear();
ok('…and the customer’s page isn’t told there is no main contact', !!c && !('main_contact' in c), c);
seed([DANA]); db.fail.add('presence_sales_templates'); r = await press({ name: 'Robin Helper', main: false }); db.fail.clear();
ok('…and a helper isn’t added when it can’t be kept who the main contact is', r.status === 502 && !!r.message && db.tables.presence_contacts.length === 1, r);
seed([]); db.failMethod.set('presence_sales_templates', 'POST'); db.refusedOnPurpose = true; r = await press({ name: 'Dana Ortiz', main: true }); db.refusedOnPurpose = false; db.failMethod.clear();
ok('…while somebody added as their main contact is added, and the page is told that part didn’t save', r.status === 201 && r.data?.added === true && r.data.main === false && /main contact/.test(r.data.message || ''), r);

// ═══ what the record's page is given ═══
seed([DANA, ROBIN]); c = await customer();
ok('the page is told who the main contact is, and everybody else', same(c.main_contact, { id: id('d', 1), name: 'Dana Ortiz' }) && c.people.length === 2, c);
ok('…and the person it goes by is Dana: a new website starts with her, and the invite is addressed to her', c.person?.name === 'Dana Ortiz' && c.person.email === 'dana@example.com' && c.portal.email === 'dana@example.com', [c.person, c.portal]);
seed([{ ...ROBIN, created_at: JUNE }, DANA]); c = await customer();
ok('…a helper who was in Contacts first changes none of it', c.person?.name === 'Dana Ortiz' && c.portal.email === 'dana@example.com', [c.person, c.portal]);
seed([ROBIN]); said(0, false); c = await customer();
ok('only a helper is on them: no main contact, and the helper’s address is never offered as theirs', c.main_contact === null && c.person === null && c.portal.email === '' && c.people.length === 1, [c.main_contact, c.person, c.portal]);
r = await C.handleCustomerRoute(rq(`/sales/customers/${OAK}/invite`, 'POST', {}), `/sales/customers/${OAK}/invite`, 'POST', site, owner, {}).then(res);
ok('…and an invite with no address is refused, not sent to the helper', r.status === 422 && !db.tables.clients[0].email, r);

// ═══ the record itself ═══
seed([DANA, ROBIN]); r = await record();
ok('the record’s head: Oak Bakery, Dana, her phone and her email', same(head(r), ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', 'dana@example.com']) && r.identity.contact_id === id('d', 1) && r.identity.person_id === id('d', 1), [r.header, r.identity]);
seed([{ ...DANA, email: '' }, { ...ROBIN, created_at: JUNE, job_title: 'Assistant', found_via: 'Google' }]); r = await record();
ok('Dana has no email: the helper’s isn’t shown as hers, nor his job title or how he found the studio', same(head(r), ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', '']) && !r.header.job_title && !r.header.found_via, r.header);
seed([ROBIN]); said(0, false); r = await record();
ok('only a helper is on them: the head is the customer alone', same(head(r), ['Oak Bakery', '', '', '']) && r.identity.contact_id === null, [r.header, r.identity]);
ok('…and the helper’s “Good to know” is still there to read and write', r.identity.person_id === id('d', 5), r.identity);
seed([DANA, ROBIN]); r = await record('contact=' + id('d', 5));
ok('opened by the helper’s own address, the record is about the helper', same(head(r), ['Oak Bakery', 'Robin Helper', '(818) 555-0172', 'robin@example.com']) && r.identity.contact_id === id('d', 5), [r.header, r.identity]);
// both have work nobody has started; the helper's is the newest
seed([DANA, ROBIN], [deal(2, 1), deal(3, 5)]); r = await record();
ok('two people with jobs nobody has started: the record opens on Dana’s, not the newest', r.identity.deal_id === id('e', 2) && r.header.person === 'Dana Ortiz' && r.related_deals.length === 2, r.identity);
const talk = await CRM.handleCrmActivity(rq('/crm/activity?today=2026-12-26&client_id=' + OAK), 'jwt-o', site, owner, {}).then(res);
const inside = await CRM.handleCrmProfile('jwt-o', { id: WS, client_id: OAK, status: 'live', edition: 'presence' }, { ...owner, scope: { site_id: WS, name: 'Oak Bakery' } }, {}).then(res);
ok('…its Activity and the way in from their website go by the same job', talk.data?.deal_id === id('e', 2) && inside.data?.context?.deal_id === id('e', 2), [talk.data?.deal_id, inside.data?.context]);
r = await record('deal=' + id('e', 3));
ok('…and the helper’s job, opened by its own address, is about the helper', r.identity.deal_id === id('e', 3) && r.header.person === 'Robin Helper', [r.identity, r.header]);
seed([DANA, KIM], [made(2, 4, { converted_at: '2026-11-20T00:00:00Z' })]); said(1); r = await record();
ok('a job that is under way is with Kim, and Dana is the main contact: the record is Dana’s, and opens on that job', r.identity.deal_id === id('e', 2) && r.identity.contact_id === id('d', 1) && r.header.person === 'Dana Ortiz', [r.identity, r.header]);

// ═══ who an email from the record goes to ═══
const to = (b) => MAIL.recipientFor(STUDIO, b);
r = await to({ deal_id: id('e', 2), contact_id: id('d', 1) });
ok('…so an email written there goes to Dana, and is kept on the job', r.email === 'dana@example.com' && r.name === 'Dana Ortiz' && r.contact_id === id('d', 1) && r.deal_id === id('e', 2), r);
r = await to({ deal_id: id('e', 2) });
ok('…an older page, which names the job alone, writes to the job’s person as it did', r.email === 'kim@example.com' && r.contact_id === id('d', 4), r);
db.tables.presence_contacts.push(contact(6, { name: 'Vic Stone' }), contact(8, { site_id: OTHER, name: 'Sam Other', client_id: OAK }));
for (const [what, n] of [['a stranger', 6], ['another studio’s person', 8]]) { r = await to({ deal_id: id('e', 2), contact_id: id('d', n) }); ok(`…and never to ${what}, or to somebody the box didn’t name: it says so`, r.status === 404 && !r.email && /isn’t with this customer any more/.test(r.message), r); }
db.fail.add('presence_sales_templates'); r = await to({ deal_id: id('e', 2), contact_id: id('d', 1) }); db.fail.clear();
ok('…and when it can’t be told who is theirs, nothing goes, and it says to try again', r.status === 503 && !r.email && /Try again/.test(r.message), r);
// their main contact has no address on file, and the customer has one: the record shows it beside the name, and the email goes there
seed([{ ...DANA, email: '' }, { ...ROBIN, email: '' }], [deal(2, 5)], { client: { contact_email: 'office@example.com' } }); r = await record();
ok('Dana has no address and the customer has: the head shows it', same(head(r), ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', 'office@example.com']), r.header);
const [plain, onJob, helper] = [await to({ contact_id: id('d', 1) }), await to({ deal_id: id('e', 2), contact_id: id('d', 1) }), await to({ contact_id: id('d', 5) })];
ok('…an email from there goes to it', plain.email === 'office@example.com' && plain.name === 'Dana Ortiz' && onJob.email === 'office@example.com' && onJob.contact_id === id('d', 1) && onJob.deal_id === id('e', 2), [plain, onJob]);
ok('…and the helper’s own record never borrows it', helper.email === '', helper);
seed([DANA, KIM], [], { client: { contact_email: 'kim@example.com' } }); said(1); r = await record();
ok('Kim signs in and Dana is the main contact: the head never puts Kim’s address beside Dana’s name', same(head(r), ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', 'dana@example.com']), r.header);
seed([DANA, KIM], [], { client: { contact_email: 'office@example.com' } }); said(1); r = await record();
ok('…while an address that is nobody’s on file is the customer’s own, as before', r.header.email === 'office@example.com', r.header);
seed([DANA, ROBIN], [], { client: { email: 'dana@example.com' } }); said(5);
r = await MAIL.handleRecordEmailInfo(rq('/sales/email?client_id=' + OAK), site, {}).then(res);
ok('a saved reply to the address Dana signs in with says “Hi Dana,” whoever the main contact is', r.data?.to?.email === 'dana@example.com' && r.data.first_name === 'Dana', r.data);

// ═══ a website made for them starts with the main contact's phone and email ═══
seed([{ ...ROBIN, created_at: JUNE }, DANA]);
ok('a new website gets Dana’s phone and email, not the older helper’s', same(await FD.recordContact(OAK, STUDIO), { phone: '(818) 555-0110', email: 'dana@example.com' }), await FD.recordContact(OAK, STUDIO));
seed([ROBIN], [], { client: { contact_email: 'office@example.com' } }); said(0, false);
ok('…only a helper is on them: the customer’s own address, and no phone', same(await FD.recordContact(OAK, STUDIO), { phone: '', email: 'office@example.com' }), await FD.recordContact(OAK, STUDIO));

// ═══ the emails about their website (it is down, their domain renews, the monthly report) ═══
const reach = () => REACH.clientReach(OAK).then((x) => x.email), asOwner = () => SELL.ownerFacts(WS).then((x) => x?.person?.email);
seed([{ ...ROBIN, created_at: JUNE }, DANA]);
ok('nobody signs in: they go to Dana, not to the helper who was in Contacts first', (await reach()) === 'dana@example.com' && (await asOwner()) === 'dana@example.com', [await reach(), await asOwner()]);
seed([{ ...DANA, email: '' }, ROBIN, { ...DEE, created_at: LATER }]);
ok('…Dana has no address: the first of theirs who has one, as before', (await reach()) === 'dee@example.com' || (await reach()) === 'robin@example.com', await reach());
seed([{ ...ROBIN, created_at: JUNE }, DANA], [], { client: { email: 'office@example.com' } });
ok('…their own address comes before anybody’s, as before', (await reach()) === 'office@example.com', await reach());
seed([{ ...ROBIN, created_at: JUNE }, DANA]); db.fail.add('presence_deals'); r = await reach(); db.fail.clear();
ok('…and when it can’t be told whose it is, nobody is written to', r === null, r);

// ═══ said not to be the main contact, and never found to be it by another way ═══
const NEW = '2026-12-26T19:59:30Z', now = { client: { created_at: NEW } };
seed([], [], now); r = await press({ name: 'Robin Helper', phone: '(818) 555-0172', main: false });
Object.assign(db.tables.presence_contacts[0], { created_at: '2026-12-26T20:00:01Z' });
await is('a helper added half a minute after the customer was saved, with the tick off: still not theirs', NOBODY);
seed([], [], now); const dee = (await press({ name: 'Dee Marsh', phone: '(818) 555-0199', main: true })).data.id; await press({ name: 'Robin Helper', phone: '(818) 555-0172', main: false });
db.tables.presence_contacts.forEach((x) => { x.created_at = '2026-12-26T20:00:01Z'; }); db.tables.presence_contacts.find((x) => x.id === dee).deleted_at = LATER;
await is('…nor when the main contact, added in that same minute, is deleted later', NOBODY);
seed([{ ...KIM, client_id: null }], [made(1, 4)]); await press({ name: 'Kim Vale', email: 'kim@example.com', main: false });
await is('…nor is somebody who was on their first job, once they are added as not the main contact, unless they were it already', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim']);
seed([], [], now); r = await press({ name: 'Robin Helper', email: 'robin@example.com', main: false }); await press({ contact_id: r.data.id, main: true });
await is('…and the record’s menu can still make them it', ['Oak Bakery', 'Robin Helper', '', 'Robin']);

seed([DANA, KIM], [], { client: { email: 'kim@example.com' } }); said(1); r = await press({ name: 'Dana Ortiz', email: 'dana@example.com', main: false });
ok('typing in the main contact themself, with the tick off, takes nothing from what the studio said', r.data?.already === true && same(note(), { [OAK]: { main: id('d', 1), said: true } }), [r, note()]);

// ═══ a press that is refused keeps nothing ═══
seed([contact(6, { name: 'Vic Stone', email: 'vic@example.com', client_id: ELM })]); db.tables.presence_service_links.push({ id: id('6', 2), agency_site_id: STUDIO, project_id: id('5', 2), customer_client_id: ELM, customer_site_id: null, status: 'active', deal_id: null, created_at: MADE });
r = await press({ name: 'Vic Stone', email: 'vic@example.com', main: false });
ok('somebody who is another customer’s is refused, and it isn’t kept that these have no main contact', r.status === 409 && note() === null, [r, note()]);
r = await press({ name: 'Robin Helper', email: 'not an address', main: false }); const unnamed = await press({ name: ' ', main: false });
ok('…nor after an email that isn’t one, or no name', r.status === 422 && unnamed.status === 422 && note() === null, [r, unnamed, note()]);

// ═══ the website was sold: the old owner is no longer theirs, though the job that made them was hers ═══
const NEWOWNER = await import(`${P}/lib/new_owner.ts`), sold = () => NEWOWNER.takeOldOwnerOff(OAK, ['dana@example.com'], 'nora@example.com');
const everyone = async () => REACH.allClientEmails(await REACH.clientPlaces(OAK));
const nora = { client: { email: 'nora@example.com' } };
seed([DANA], [made(1, 1)], nora); await sold();
await is('Dana sold to Nora, who isn’t in Contacts: no name, no phone, and an email says Hello', NOBODY);
await is('…to the address Nora signs in with too', NOBODY, { to: 'nora@example.com' });
r = await record(); ok('…and the record’s head has Nora’s address with nobody’s name on it', same(head(r), ['Oak Bakery', '', '', 'nora@example.com']), r.header);
ok('…what goes to everybody at the business goes to Nora alone', same(await everyone(), ['nora@example.com']), await everyone());
seed([{ ...DANA, client_id: null }], [made(1, 1)], nora); await sold();
await is('…so it is when Dana was known only through that job', NOBODY);
seed([DANA, KIM, DEE], [made(1, 1)], nora); said(1); await sold();
ok('…and when the studio had said she was the main contact', !JSON.stringify(await says()).includes('Dana') && !(await everyone()).includes('dana@example.com'), [await says(), await everyone()]);
seed([{ ...DANA, client_id: null }, KIM, DEE], [made(1, 1)], nora);
ok('sold before this was kept: a warning for everybody at the business never goes to Dana', !(await everyone()).includes('dana@example.com') && (await everyone()).includes('nora@example.com'), await everyone());
seed([DANA, KIM], [], { client: { email: 'dana@example.com' } }); await NEWOWNER.takeOldOwnerOff(OAK, ['dana@example.com'], 'kim@example.com'); db.tables.clients[0].email = 'kim@example.com';
await is('…and a new owner who is on file is who they are now', ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'Kim']);

// ═══ one person's name, another's address ═══
const phoneOnly = { ...DANA, email: '' }, kims = { client: { contact_email: 'kim@example.com' } };
seed([phoneOnly, KIM], [made(1, 1), deal(2, 1)], kims); said(1); r = await record();
ok('Dana is the main contact and has no address, and the account’s is Kim’s: the head shows none beside Dana', same(head(r), ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', '']), r.header);
const [byName, onIt, byJob] = [await to({ contact_id: id('d', 1) }), await to({ deal_id: id('e', 1), contact_id: id('d', 1) }), await to({ deal_id: id('e', 1) })];
ok('…and an email to Dana never goes to Kim', [byName, onIt, byJob].every((x) => x.email === '' && x.name === 'Dana Ortiz'), [byName, onIt, byJob]);
seed([DANA, { ...ROBIN, email: '' }], [made(1, 5)], { client: { email: 'dana@example.com' } }); r = await record('deal=' + id('e', 1));
ok('opened by the helper’s job, and the helper has no address: Dana’s isn’t shown as his', same(head(r), ['Oak Bakery', 'Robin Helper', '(818) 555-0172', '']), r.header);
r = await to({ deal_id: id('e', 1) }); ok('…nor written to under his name', r.email === '' && r.name === 'Robin Helper', r);
seed([{ ...KIM, client_id: null, email: '' }], [made(1, 4)], { client: { email: 'office@example.com' } }); r = await to({ deal_id: id('e', 1) });
ok('the person on their job has no address and the customer’s is nobody else’s: it goes there, as before', r.email === 'office@example.com' && r.name === 'Kim Vale', r);
for (const [t, b] of [['presence_deals', { contact_id: id('d', 1) }], ['presence_person_emails', { contact_id: id('d', 1) }]]) { seed([phoneOnly, KIM], [], { client: { contact_email: 'office@example.com' } }); said(1); db.fail.add(t); r = await to(b); db.fail.clear(); ok(`…and when ${t} can’t be read, it says to try again, never that there is no address`, r.status === 503 && !r.email && /Try again/.test(r.message) && !/went out/.test(r.message), r); }

// ═══ two more reads that fail name nobody ═══
seed([ROBIN, DANA]); said(1); db.fail.add('presence_sales_templates'); c = await customer(); db.fail.clear();
ok('who the main contact is can’t be read: the invite is offered nobody’s address', !!c && c.person === null && c.portal.email === '', [c?.person, c?.portal]);
seed([DANA, ROBIN]); said(5); db.tables.presence_person_emails.push({ id: id('2', 1), site_id: STUDIO, contact_id: id('d', 1), email: 'dana.home@example.com', created_at: LATER });
await is('an email to another address of Dana’s says “Hi Dana,”', AS_DANA, { to: 'dana.home@example.com' });
db.fail.add('presence_person_emails'); const greeted = await says({ to: 'dana.home@example.com' }); db.fail.clear();
ok('…and when whose address it is can’t be read it says Hello, never “Hi Robin,”', same(greeted, NOBODY), greeted);

// ═══ a person of theirs, opened beside them, whose newest job is another customer's ═══
const ELMWORK = id('5', 9), forElm = deal(9, 4, { title: 'Elm Cafe website', stage: 'won', converted_client_id: ELM, converted_at: LATER, created_project_id: ELMWORK, updated_at: '2026-12-26T19:30:00Z' });
const elm = () => { db.tables.presence_service_links.push({ id: id('6', 9), agency_site_id: STUDIO, project_id: ELMWORK, customer_client_id: ELM, customer_site_id: null, status: 'active', deal_id: id('e', 9), created_at: LATER }); db.tables.presence_projects.push({ id: ELMWORK, site_id: STUDIO, name: 'Elm Cafe website', status: 'active', client_id: ELM, client_visible: true, deleted_at: null, created_at: LATER }); db.tables.presence_invoices.push({ id: id('f', 9), site_id: STUDIO, deal_id: id('e', 9), customer_client_id: ELM, title: 'Elm deposit', status: 'open', amount_cents: 90000, currency: 'usd', due_date: null, stripe_url: null, first_sent_at: LATER, link_gen: 0, processing_since: null, deleted_at: null, created_at: LATER }); };
const kimAtOak = `client_id=${OAK}&contact=${id('d', 4)}`;
seed([DANA, KIM], [made(1, 4), forElm]); said(1); elm(); r = await record(kimAtOak);
ok('Kim’s record at Oak Bakery opens on her job there, never on her newer one for Elm Cafe', r.identity.client_id === OAK && r.identity.deal_id === id('e', 1) && r.identity.project_id !== ELMWORK && r.header.person === 'Kim Vale' && !r.highlights.owed_cents, [r.identity, r.header, r.highlights]);
seed([DANA, KIM], [forElm]); said(1); elm(); r = await record(kimAtOak);
ok('…and with no job of hers at Oak Bakery it opens on no deal, with their own project', r.identity.client_id === OAK && r.identity.deal_id === null && r.identity.project_id === PRJ, r.identity);

// ═══ an address that names somebody who has since gone ═══
const robinAtOak = `client_id=${OAK}&contact=${id('d', 5)}`, asDana = ['Oak Bakery', 'Dana Ortiz', '(818) 555-0110', 'dana@example.com'];
const goneNow = { deleted: { deleted_at: LATER }, 'merged into Dana': { deleted_at: LATER, merged_into: id('d', 1) }, 'taken off the customer': { client_id: null } };
for (const [what, o] of Object.entries(goneNow)) {
  seed([DANA, { ...ROBIN, ...o }], [made(1, 1)]); said(1); r = await record(robinAtOak);
  ok(`Robin was ${what}: his old address opens the customer’s own record, one person’s name and address`, same(head(r), asDana) && r.identity.contact_id === id('d', 1) && !r.canonical.contact, [r.header, r.identity, r.canonical]);
  const box = await to({ deal_id: r.identity.deal_id, contact_id: r.identity.contact_id });
  ok('…and an email from there goes to Dana', box.email === 'dana@example.com' && box.name === 'Dana Ortiz', box);
}
seed([DANA, KIM, { ...ROBIN, deleted_at: LATER, merged_into: id('d', 4) }], [made(1, 1)]); said(1); r = await record(robinAtOak);
ok('…and merged into Kim: Kim’s record, and the address says Kim', same(head(r), ['Oak Bakery', 'Kim Vale', '(818) 555-0144', 'kim@example.com']) && r.identity.contact_id === id('d', 4) && r.canonical.contact === id('d', 4), [r.header, r.canonical]);
seed([DANA, KIM, { ...ROBIN, deleted_at: LATER, merged_into: id('d', 4) }], [made(1, 1)]); said(1); lost = 'merged_into=not.is.null';
r = await CRM.handleCrmRecord(rq('/crm/record?' + robinAtOak), 'jwt-o', site, owner, {}).then(res); lost = '';
ok('…and when it can’t be read whom he was merged into, the record couldn’t load: never Dana’s in its place', r.status === 502 && !r.data, [r.status, r.data?.header]);
seed([DANA, ROBIN], [made(1, 1)]); said(1); r = await record(robinAtOak);
ok('…while Robin, still theirs, keeps his own', r.header.person === 'Robin Helper' && r.header.email === 'robin@example.com' && r.canonical.contact === id('d', 5), [r.header, r.canonical]);

// ═══ the name a customer was saved with is a person's, and that isn't who they are now ═══
const saved = (o) => ({ client: { name: 'Dana Ortiz', ...o } });
const handedOver = (o = {}) => { db.tables.presence_site_transfers = [{ id: id('3', 1), site_id: WS, client_id: OAK, from_email: 'dana@example.com', to_email: 'nora@example.com', status: 'done', decided_at: LATER, created_at: LATER, ...o }]; };
seed([], [], saved({ email: 'nora@example.com' })); handedOver();
await is('saved as Dana Ortiz with nobody on file, and sold to Nora: nobody is named, and an email says Hello', NOBODY);
r = await record(); ok('…on the record too: Nora’s address with nobody’s name on it', same(head(r), ['Oak Bakery', '', '', 'nora@example.com']), r.header);
r = await to({ client_id: OAK }); ok('…and an email from there is to the address, not to Dana', r.email === 'nora@example.com' && r.name === '', r);
seed([], [], { ...saved({ email: 'nora@example.com' }), business: '' }); handedOver();
ok('…with no business name on their website, the portal and a review request still never say “Hi Dana,”', N.greetingName((await N.loadCustomerNames(STUDIO, [seedOf()], read))[OAK]) === '', await says());
seed([DANA], [made(1, 1)], saved({ email: 'nora@example.com' })); handedOver(); await sold();
await is('…and with Dana on file when it was sold', NOBODY);
seed([], [], saved({ email: 'dana@example.com' })); handedOver({ status: 'cancelled', decided_at: null });
await is('a sale that was called off changes nothing', ['Oak Bakery', 'Dana Ortiz', '', 'Dana']);
seed([], [], saved()); db.fail.add('presence_site_transfers'); const unsold = await says(); db.fail.clear();
ok('…and when it can’t be read whether it was sold, nobody is named', same(unsold, NOBODY), unsold);
for (const t of ['presence_deals', 'presence_sales_templates']) { seed([DANA, ROBIN], [], saved({ email: 'dana@example.com' })); said(1); db.fail.add(t); r = await record(robinAtOak); db.fail.clear(); ok(`${t} can’t be read: Dana’s name never stands beside Robin’s phone and address`, !!r && r.header.person !== 'Dana Ortiz' && r.header.name !== 'Dana Ortiz', r?.header); }

// ═══ a sale whose note doesn't save is asked about again, never passed over ═══
const refuse = async (f, table = 'presence_sales_templates') => { db.failMethod.set(table, 'POST'); db.refusedOnPurpose = true; const out = await f(); db.refusedOnPurpose = false; db.failMethod.clear(); return out; };
const questions = () => NEWOWNER.newOwnerQuestions(STUDIO, OAK), answer = (left) => NEWOWNER.answerNewOwner(site, OAK, { left }, 'owner@studio.test', async () => ({ id: '' }));
const askedAgain = () => db.tables.presence_sales_templates.push({ id: id('7', 9), site_id: STUDIO, kind: 'proposal', name: '__new_owner__', title: '', body: JSON.stringify({ [id('3', 1)]: { people: 'ask' } }), created_by: '', deleted_at: null, created_at: LATER, updated_at: LATER });
seed([DANA], [made(1, 1)], nora); handedOver(); let off = await refuse(sold);
ok('Dana sold, and it couldn’t be kept that she is the main contact no more: the studio is asked who left', off.ask === 'unread', off);
askedAgain(); let left = await questions();
const told = async (o) => { db.tables.presence_plan_notices = []; await NEWOWNER.tellStudioOfNewOwner({ id: id('3', 1) }, OAK, 'nora@example.com', o, 'Oak Bakery'); return db.tables.presence_plan_notices.map((x) => x.headline).filter((x) => /listed/.test(x)); };
ok('…and the question on the record names her, though she is off the customer already', left?.people.length === 1 && left.people[0].id === id('d', 1), left);
const again = await refuse(() => answer([id('d', 1)]).then((x) => x)); left = await questions();
ok('…an answer that doesn’t save says so, and is asked again', again.status >= 500 && left?.people.length === 1, [again, left]);
const done = await answer([id('d', 1)]); left = await questions();
ok('…and once it saves she is their main contact no more, and nothing is asked', /is off this customer/.test(done.message || '') && left === null, [done, left]);
await is('…so nobody is named beside Nora’s address', NOBODY);
seed([{ ...DANA, client_id: null }], [made(1, 1)], nora); handedOver(); lost = `/presence_contacts?id=eq.${id('d', 1)}&select=id,site_id,email`; off = await sold(); lost = '';
ok('…and so when the person on the job that made them can’t be read', off.ask === 'unread', off);

// …and a notice says so only while the record has a question to answer: one that led nowhere could never be cleared
seed([DANA], [made(1, 1)], nora); handedOver(); off = await refuse(sold); let lines = await told(off); left = await questions();
ok('Dana still named by the job she came with: the studio is told, and the record asks', same(lines, ['Check who is listed with Oak Bakery']) && left?.people.length === 1, [lines, left]);
seed([DANA], [], nora); handedOver(); off = await refuse(sold); lines = await told(off); left = await questions();
ok('Dana off the customer, on no job, and nobody else there: nothing is left to ask, so nothing is said', off.ask === 'unread' && !lines.length && left === null, [off, lines, left]);
seed([DANA], [], nora); handedOver(); off = await refuse(sold); lost = `/presence_contacts?site_id=eq.${STUDIO}&client_id=eq.${OAK}&deleted_at=is.null&select=id,site_id,name,email`; lines = await told(off); lost = '';
ok('…and while that can’t be read, it is said', same(lines, ['Check who is listed with Oak Bakery']), lines);

// ═══ a helper merged into the main contact leaves nobody in doubt ═══
seed([DANA, KIM, { ...ROBIN, deleted_at: LATER, merged_into: id('d', 1) }], [made(1, 1)]); said(1, false); { const row = db.tables.presence_sales_templates[0]; row.body = JSON.stringify({ [OAK]: { main: id('d', 1), said: false, not: [id('d', 5)] } }); }
const theirs = (await OWN.ownPeople(STUDIO, [OAK])).of.get(OAK);
ok('Robin was put on as not the main contact, and merged into Dana, who made them a customer: it is surely Dana', theirs.own?.id === id('d', 1) && theirs.sure === true, theirs);

// ═══ an email that can't tell who it goes to never says they are gone ═══
seed([DANA], [made(1, 1)], { client: { contact_email: 'office@example.com' } });
for (const [t, b] of [['presence_deals', { deal_id: id('e', 1) }], ['presence_contacts', { deal_id: id('e', 1) }], ['presence_contacts', { contact_id: id('d', 1) }], ['clients', { client_id: OAK }], ['presence_service_links', { client_id: OAK }]]) { db.fail.add(t); r = await to(b); db.fail.clear(); ok(`${t} can’t be read, and the email names a ${Object.keys(b)[0].split('_')[0]}: it says to try again`, r.status === 503 && /Try again/.test(r.message || ''), r); }

// ═══ a job whose person was deleted ═══
seed([DANA, { ...ROBIN, deleted_at: LATER, address: { line1: '9 Old Lane' }, job_title: 'Helper' }], [made(1, 5)], { client: { email: 'office@example.com' } });
r = await record('deal=' + id('e', 1));
ok('a job with somebody who was deleted since: the record is about Dana, with nothing of his beside her name', r.header.person === 'Dana Ortiz' && r.header.phone === '(818) 555-0110' && r.header.email === 'office@example.com' && r.identity.contact_id === id('d', 1) && r.identity.deal_id === id('e', 1) && !/robin|0172|Old Lane|Helper/i.test(JSON.stringify(r.header)), [r.header, r.identity]);
seed([{ ...ROBIN, deleted_at: LATER }], [made(1, 5)], { client: { email: 'office@example.com' } });
r = await record('deal=' + id('e', 1));
ok('…and with nobody else on file, it names nobody', !r.header.person && r.header.phone === '' && r.header.email === 'office@example.com' && !r.identity.contact_id, [r.header, r.identity]);

// ═══ taken off the customer while the page is open ═══
seed([DANA, { ...ROBIN, client_id: null }], [deal(3, 5)]);   // Robin's own job left with him; the open page still names Dana on it
r = await to({ deal_id: id('e', 3), contact_id: id('d', 1) });
ok('the page named Dana, and the job is no longer that customer’s: it says so, and never writes to Robin instead', r.status === 404 && !r.email && /isn’t with this customer any more/.test(r.message), r);

// ═══ Customers, as the page reads it ═══
seed([DANA, ROBIN]);
r = await D.handleStudioCustomers(rq('/client/studio-customers'), 'jwt-o', site, owner, {}).then(res).catch((e) => ({ threw: String(e) }));
const row = (r.data?.customers || r.data || []).find?.((x) => x.client_id === OAK);
ok('Customers names Dana beside Oak Bakery', row && row.business_name === 'Oak Bakery' && row.person_name === 'Dana Ortiz', row || r);
db.fail.add('presence_service_links');
r = await D.handleStudioCustomers(rq('/client/studio-customers'), 'jwt-o', site, owner, {}).then(res).catch((e) => ({ threw: String(e?.name || e) })); db.fail.clear();
ok('…and when the list itself can’t be read, it never answers that there are none: the page says it couldn’t load, with Try again', r.threw === 'ReadFailed', r);

console.log(`\n════ THE MAIN CONTACT (sales 453): ${pass}/${pass + fail} PASSED ════`);
Deno.exit(fail ? 1 : 0);
