// ── Make customer, for somebody who is already a contact (sales item 407) ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/make_customer_407_test.mjs
// Live check, Dec 22 2026: on a made-up enquiry whose sender was a contact, Save customer answered
// "This email belongs to Erin" and stopped there, because the check that asks "is this someone you
// already have?" never said whether the match is a customer yet. Answering from the Inbox makes the
// sender a contact, so that was the usual case. The enquiry's phone was left out too.
// Drives the real handlers on the in-memory PostgREST, with the question and the save the box sends
// (customer-add.js; the box itself is in tests/e2e/make-customer-407.spec.ts):
//   · the whole walk: an enquiry, its answer, the check, the save, and where she stands afterwards;
//   · who is a customer, who is only a contact, and who was one once, each told apart;
//   · another studio's customer is not this studio's;
//   · a read that failed says "don't know", never "not a customer";
//   · the business name typed is the one they have from then on, and the answer names the one it replaced (sales item 492).
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-22T18:00:00Z', { ticking: true });   // 10 AM in Burbank

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222';
const OTHER = '11111111-1111-4111-8111-111111111112', OTHER_CLIENT = '22222222-2222-4222-8222-222222222223';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const LEAD = 'ffffffff-4070-4407-8407-000000000001', LEAD2 = 'ffffffff-4070-4407-8407-000000000002';
const db = installFakePostgrest({
  users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO },
  unique: {
    presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => r.deleted_at == null && String(r.email || '') !== '', key: (r) => r.site_id + '|' + String(r.email || '').toLowerCase() }],
    presence_service_links: [['project_id']], presence_customer_agency: [['customer_client_id']],
  },
});
const mails = [];
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { mails.push(JSON.parse(String(init.body))); return new Response('{"id":"m1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.pathname.endsWith('/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const Com = await import('../../supabase/functions/presence/routes/commercial.ts');
const C = await import('../../supabase/functions/presence/routes/customers.ts');
const { handleStudioCustomers } = await import('../../supabase/functions/presence/routes/client_delivery.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const T = () => db.tables;
const ERIN = { name: 'Erin Underscore', email: 'erin@underscore.example', phone: '(555) 010-2468' };

// the box's own question and save (customer-add.js, submit)
const check = async (q) => { const r = await S.handlePeopleCheck(req('GET', '/sales/people/check?' + new URLSearchParams(q)), site, cors).then(res); return { ...r, matches: r.body?.data?.matches || [] }; };
const save = (b) => S.handleSalesAddCustomer(req('POST', '/sales/customers', { mode: 'connect', save: true, ...b }), site, owner, cors).then(res);
const answer = (id, body) => Com.handleFormReply(req('POST', `/forms/inbox/${id}/reply`, { body }), 'jwt-owner', site, owner, id, cors).then(res);
const customers = async () => (await handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, cors).then(res)).body?.data || [];
const enquiry = async (id) => ((await Com.handleFormInbox(site, cors).then(res)).body?.data?.submissions || []).find((x) => x.id === id);
const person = (email) => T().presence_contacts.filter((c) => c.site_id === STUDIO && !c.deleted_at && String(c.email).toLowerCase() === email.toLowerCase());
const lead = (id, who) => ({ id, site_id: STUDIO, form_kind: 'contact', name: who.name, email: who.email, phone: who.phone, message: 'Could you redo our menu page?', source_page: '/', status: 'new', spam: false, created_at: new Date(Date.now() - 86_400_000).toISOString(), fields: {} });
const base = (more = {}) => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }, { id: OTHER, client_id: OTHER_CLIENT, edition: 'presence', status: 'live' }],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }, { id: OTHER_CLIENT, name: 'Other Studio', email: 'boss@other.test', status: 'active' }],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: STUDIO }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_contacts: [], presence_projects: [], presence_service_links: [], presence_customer_agency: [], presence_agency_clients: [], presence_entitlements: [],
  presence_deleted_customers: [], presence_customer_endings: [], presence_invoices: [], presence_deals: [], presence_deal_events: [], presence_settings: [],
  presence_plan_notices: [], presence_form_submissions: [lead(LEAD, ERIN)], ...more,
});
/** A customer already on this studio's list, with their person (or another studio's). */
const customer = (n, name, who, o = {}) => {
  const id = `cccccccc-4070-4407-8407-${String(n).padStart(12, '0')}`, project = `bbbbbbbb-4070-4407-8407-${String(n).padStart(12, '0')}`, contact = `dddddddd-4070-4407-8407-${String(n).padStart(12, '0')}`;
  T().clients.push({ id, name, status: 'active' });
  T().presence_projects.push({ id: project, site_id: o.studio || STUDIO, client_id: id, name, status: 'active', deleted_at: null, created_at: '2026-11-01T00:00:00Z' });
  T().presence_service_links.push({ id: `eeeeeeee-4070-4407-8407-${String(n).padStart(12, '0')}`, agency_site_id: o.studio || STUDIO, project_id: project, customer_client_id: id, customer_site_id: null, status: o.link || 'active', created_at: '2026-11-01T00:00:00Z' });
  T().presence_contacts.push({ id: contact, site_id: STUDIO, client_id: id, name: who.name, email: who.email, phone: who.phone || '', company: name, notes: '', deleted_at: null, created_at: '2026-11-01T00:00:00Z' });
  return { id, contact };
};

// ═══ 1. The walk that was seen live: answer an enquiry, then Make customer ═══
db.reset(base());
{
  const sent = await answer(LEAD, 'Happy to help, Erin. Are you free Tuesday?');
  const her = person(ERIN.email);
  ok('walk: answering from the Inbox makes the sender a contact, and only that', sent.status === 200 && mails.length === 1 && her.length === 1 && !her[0].client_id && (await customers()).length === 0, JSON.stringify([sent, her]));
  const c = await check(ERIN);
  ok('walk: the check finds her by her email', c.status === 200 && c.matches[0]?.id === her[0].id && c.matches[0].reasons.includes('same email'), JSON.stringify(c.body));
  ok('walk: …and says she isn’t a customer yet, so the box can go on', c.matches[0]?.customer === false, JSON.stringify(c.matches[0]));
  const s = await save({ ...ERIN, source_submission_id: LEAD });
  const list = await customers();
  ok('walk: Save makes her a customer, once', s.status === 201 && s.body?.data?.created === true && list.length === 1 && list[0].client_id === s.body.data.client_id, JSON.stringify([s, list]));
  ok('walk: she is one person still, and she belongs to the new customer', person(ERIN.email).length === 1 && person(ERIN.email)[0].id === her[0].id && person(ERIN.email)[0].client_id === s.body?.data?.client_id, JSON.stringify(person(ERIN.email)));
  ok('walk: the enquiry has left New, and reads Customer', T().presence_form_submissions[0].status === 'converted' && (await enquiry(LEAD))?.customer === true, JSON.stringify(await enquiry(LEAD)));
  const again = await check(ERIN);
  ok('walk: asked again, the check says she is a customer now', again.matches[0]?.customer === true, JSON.stringify(again.body));
}

// ═══ 2. The enquiry's phone is kept beside its email ═══
db.reset(base());
{
  // she wrote once before with no phone, so her contact has none; this enquiry has one
  T().presence_contacts.push({ id: 'dddddddd-4070-4407-8407-0000000000aa', site_id: STUDIO, client_id: null, name: ERIN.name, email: ERIN.email, phone: '', company: '', notes: '', deleted_at: null, created_at: '2026-12-01T00:00:00Z' });
  await save({ ...ERIN, source_submission_id: LEAD });
  ok('phone: a contact with none gets the enquiry’s', person(ERIN.email)[0]?.phone === ERIN.phone, JSON.stringify(person(ERIN.email)));
}
db.reset(base());
{
  T().presence_contacts.push({ id: 'dddddddd-4070-4407-8407-0000000000aa', site_id: STUDIO, client_id: null, name: ERIN.name, email: ERIN.email, phone: '(555) 777-0000', company: '', notes: '', deleted_at: null, created_at: '2026-12-01T00:00:00Z' });
  await save({ ...ERIN, source_submission_id: LEAD });
  ok('phone: a contact who has one keeps it', person(ERIN.email)[0]?.phone === '(555) 777-0000', JSON.stringify(person(ERIN.email)));
}
db.reset(base());
{
  const s = await save({ ...ERIN, source_submission_id: LEAD });
  ok('phone: somebody new is saved with both', s.status === 201 && person(ERIN.email)[0]?.phone === ERIN.phone, JSON.stringify(person(ERIN.email)));
}

// ═══ 3. Who is a customer, and who isn't ═══
db.reset(base());
{
  const live = customer(1, 'Harbor Cafe', { name: 'Mia Harbor', email: 'mia@harbor.example', phone: '(555) 010-1111' });
  const c = await check({ name: 'Proposal Tester', email: 'MIA@harbor.example' });
  ok('told apart: another customer’s email, whatever its capitals, is a customer’s', c.matches[0]?.id === live.contact && c.matches[0].customer === true, JSON.stringify(c.body));
}
db.reset(base());
{
  // a customer who was deleted, and their person put back in Contacts since: a contact again, not a customer
  const gone = customer(2, 'Old Mill', { name: 'Otto Mill', email: 'otto@mill.example' }, { link: 'ended' });
  const c = await check({ name: 'Otto Mill', email: 'otto@mill.example' });
  ok('told apart: somebody whose link has ended isn’t a customer', c.matches[0]?.id === gone.contact && c.matches[0].customer === false, JSON.stringify(c.body));
}
db.reset(base());
{
  // the record their contact points at is linked to another studio only
  const theirs = customer(3, 'Fern Yoga', { name: 'Lena Fern', email: 'lena@fern.example' }, { studio: OTHER });
  const c = await check({ name: 'Lena Fern', email: 'lena@fern.example' });
  ok('told apart: another studio’s customer isn’t this studio’s', c.matches[0]?.id === theirs.contact && c.matches[0].customer === false, JSON.stringify(c.body));
}
db.reset(base());
{
  // she wrote from a second address: her own contact, and the customer she already is
  const known = customer(4, 'Underscore Books', { name: ERIN.name, email: 'erin@home.example', phone: ERIN.phone });
  await answer(LEAD, 'Happy to help.');
  const c = await check(ERIN);
  const own = c.matches.find((m) => m.reasons.includes('same email')), twin = c.matches.find((m) => m.id === known.contact);
  ok('told apart: with two that look the same, each has its own answer', own?.customer === false && twin?.customer === true && twin.reasons.includes('same phone number'), JSON.stringify(c.body));
  const bare = await check({ name: 'E. U.', email: ERIN.email });
  ok('told apart: …and without the phone, the one she already is was never found', !bare.matches.some((m) => m.id === known.contact), JSON.stringify(bare.body));
}

// ═══ 4. A read that failed is never "not a customer" ═══
for (const table of ['presence_service_links', 'presence_contacts']) {
  db.reset(base());
  customer(5, 'Harbor Cafe', { name: 'Mia Harbor', email: 'mia@harbor.example' });
  let asked = 0; const before = globalThis.fetch;
  // the contacts are read once to find who looks the same and once more to see whose they are: only the second fails
  globalThis.fetch = (url, init) => { const u = String(url); return u.includes(`/${table}?`) && (table !== 'presence_contacts' || (u.includes('id=in.') && ++asked)) ? Promise.resolve(new Response('{"message":"gone away"}', { status: 500, headers: { 'Content-Type': 'application/json' } })) : before(url, init); };
  const c = await check({ name: 'Tester', email: 'mia@harbor.example' }).catch((e) => ({ status: 0, matches: [], e: String(e) }));
  globalThis.fetch = before;
  ok(`a failed read (${table}): the person is still found, and whether they are a customer is "don't know"`, c.status === 200 && c.matches.length === 1 && c.matches[0].customer === null, JSON.stringify(c));
}
db.reset(base());
{
  ok('nobody found: nothing more is read, and nothing is said', JSON.stringify((await check({ name: 'Nobody Here', email: 'nobody@here.example' })).matches) === '[]' && !db.log.some((x) => x.url.includes('presence_service_links')));
}

// ═══ 5. The save's own rule stands behind the check: one customer, whoever asks ═══
db.reset(base());
{
  const live = customer(6, 'Harbor Cafe', { name: 'Mia Harbor', email: 'mia@harbor.example' });
  const s = await save({ name: 'Mia Harbor', email: 'mia@harbor.example' });
  ok('a customer saved again is the same customer', s.status === 200 && s.body?.data?.already === true && s.body.data.client_id === live.id && (await customers()).length === 1, JSON.stringify(s));
  const r = await C.handleCustomerRoute(req('GET', `/sales/customers/${live.id}`), `/sales/customers/${live.id}`, 'GET', site, owner, cors).then(res);
  ok('…and their page opens', r.status === 200, JSON.stringify(r).slice(0, 200));
}

// ═══ 6. The business name just typed is theirs from then on (sales item 492) ═══
// Seen live, Dec 27: the box said "Evening Blooms is on your Customers list", and Customers, their record and Contacts
// went on with the name their contact had before.
const known = (company, o = {}) => T().presence_contacts.push({ id: 'dddddddd-4070-4407-8407-0000000000bb', site_id: STUDIO, client_id: null, name: ERIN.name, email: ERIN.email, phone: ERIN.phone, company, notes: '', deleted_at: null, created_at: '2026-12-01T00:00:00Z', ...o });
const record = async (id) => (await C.handleCustomerRoute(req('GET', `/sales/customers/${id}`), `/sales/customers/${id}`, 'GET', site, owner, cors).then(res)).body?.data;
for (const [how, o, typed] of [['by email', {}, ERIN], ['by phone alone', { email: '' }, { name: ERIN.name, phone: ERIN.phone }]]) {
  db.reset(base()); known('Old Mill Bakery', o);
  const s = await save({ ...typed, business_name: 'Evening Blooms' }), list = await customers(), r = await record(s.body?.data?.client_id), c = T().presence_contacts[0];
  ok(`492, ${how}: Customers, their record and Contacts all have the name just typed`, s.status === 201 && list.length === 1 && list[0].name === 'Evening Blooms' && r?.business_name === 'Evening Blooms' && r?.person?.company === 'Evening Blooms' && c.company === 'Evening Blooms' && T().presence_contacts.length === 1, JSON.stringify([s.body, list, r?.person, c]));
  ok(`492, ${how}: the answer names the one it replaced`, s.body?.data?.replaced === 'Old Mill Bakery', JSON.stringify(s.body));
}
db.reset(base()); known('Old Mill');
ok('492: a longer name is another name, and it says so', (await save({ ...ERIN, business_name: 'Old Mill Bakery' })).body?.data?.replaced === 'Old Mill' && T().presence_contacts[0].company === 'Old Mill Bakery', JSON.stringify(T().presence_contacts[0]));
for (const [how, had, typed, now] of [
  ['no business name typed, so theirs stays', 'Old Mill Bakery', undefined, 'Old Mill Bakery'],
  ['the same name in other capitals is put as typed, and replaces nothing', 'evening  blooms', 'Evening Blooms', 'Evening Blooms'],
  ['the same name with a comma and a full stop in it is the same name', 'Evening Blooms, Inc', 'Evening Blooms Inc.', 'Evening Blooms Inc.'],
  ['a contact with none gets it, and it replaces nothing', '', 'Evening Blooms', 'Evening Blooms'],
]) {
  db.reset(base()); known(had);
  const s = await save({ ...ERIN, business_name: typed });
  ok(`492: ${how}`, s.status === 201 && T().presence_contacts[0].company === now && !('replaced' in (s.body?.data || {})) && (await customers())[0]?.name === now, JSON.stringify([s.body, T().presence_contacts[0]]));
}
db.reset(base());
{
  const live = customer(7, 'Harbor Cafe', { name: 'Mia Harbor', email: 'mia@harbor.example' });
  const s = await save({ name: 'Mia Harbor', email: 'mia@harbor.example', business_name: 'Evening Blooms' });
  ok('492: somebody who is a customer already keeps their name, and the answer says which it is', s.body?.data?.already === true && s.body.data.name === 'Harbor Cafe' && T().presence_contacts[0].company === 'Harbor Cafe' && s.body.data.client_id === live.id, JSON.stringify(s.body));
}
for (const [had, typed] of [['Dr Smith Dental', 'Smith Dental'], ['Miss Rosa', 'Rosa'], ['Blooms Evening', 'Evening Blooms']]) {
  db.reset(base()); known(had);
  const s = await save({ ...ERIN, business_name: typed });
  ok(`492: “${had}” for “${typed}” is another name for a business, and it says so`, T().presence_contacts[0].company === typed && s.body?.data?.replaced === had, JSON.stringify(s.body));
}
db.reset(base()); known('Old Mill Bakery');
{
  // the contact is written, and the answer never comes back: the box says nothing was kept, so nothing is
  const before = globalThis.fetch; let lost = 0;
  globalThis.fetch = async (url, init) => { const r = await before(url, init); if (String(url).includes('/presence_contacts?id=eq.') && init?.method === 'PATCH' && !lost++) throw new TypeError('connection closed'); return r; };
  const s = await save({ ...ERIN, business_name: 'Evening Blooms' }); globalThis.fetch = before;
  ok('492: a save whose answer is lost says nothing was kept, and the name they had is back', lost > 0 && s.status === 502 && /Nothing was kept/.test(s.body?.message || '') && T().presence_contacts[0].company === 'Old Mill Bakery', JSON.stringify([s, T().presence_contacts[0]]));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('FAILED:\n  ' + failed.join('\n  ')); Deno.exit(1); }
