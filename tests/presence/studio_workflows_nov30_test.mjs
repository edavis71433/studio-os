// ── Simpler studio workflows from the hands-on test of Nov 30 2026 (builder 569, 570; sales 274) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_workflows_nov30_test.mjs
//
// 569: Plan my week put every booking under Today and left out confirmed ones, so Wednesday read 0
//      with two visits on it. Each booking now sits on its own day; a waiting one is "a booking to confirm".
// 570: "Actions taken 0" beside 1 enquiry and 2 booking requests. Each enquiry sent and booking asked
//      for is an action, said first (lib/site_asks.ts, read by Analytics and the portal).
// 274: a customer made with Add a customer showed only Activity, and their person's own record said
//      "Prospect". Both ways in (the customer, or their person) now name the same customer, person and
//      project, so the record shows the Customer label, Good to know, the summary and the project.
// Drives the real code against the stand-in database (fake_pgrst.mjs); names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
pinClock();
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// ═══ 569: bookings on their own days ═══
{
  const W = await import('../../supabase/functions/presence/lib/week_plan.ts');
  const S1 = 'aaaaaaaa-0000-4000-8000-000000000001', S2 = 'aaaaaaaa-0000-4000-8000-000000000002';
  const today = '2026-11-30';
  const rows = [
    { id: 'b1', site_id: S1, type_name: 'Yard check-up visit', slot_start_local: '2026-12-02T10:00', customer_name: 'Pat Visitor', status: 'pending' },
    { id: 'b2', site_id: S2, type_name: 'Drain cleaning', slot_start_local: '2026-12-03T14:30', customer_name: 'Sam Rivera', status: 'confirmed' },
    { id: 'b3', site_id: S2, type_name: 'Old visit', slot_start_local: '2026-11-28T09:00', customer_name: 'Gone', status: 'confirmed' },
    { id: 'b4', site_id: S2, type_name: 'Cancelled', slot_start_local: '2026-12-01T09:00', customer_name: 'No', status: 'cancelled' },
  ];
  const things = W.thingsFromBookings(rows, today);
  ok('W1: a waiting and a confirmed booking this week; one past and one cancelled leave nothing', things.length === 2 && things.map((t) => t.key).join() === 'booking:b1,visit:b2', things.map((t) => t.key).join());
  ok('W2: each on its own day, with its time, a waiting one "to confirm"', things[0].day === '2026-12-02' && things[0].what === 'Pat Visitor asked for Yard check-up visit at 10:00 AM: a booking to confirm' && things[0].short === 'a booking to confirm Wed' && things[0].verb === 'Confirm'
    && things[1].day === '2026-12-03' && things[1].what === 'Sam Rivera is booked for Drain cleaning at 2:30 PM' && things[1].short === 'a booking Thu');
  // Home's own row for the waiting booking has no day and read "a notice to read"
  const home = W.thingsFromNeeds([{ key: 'booking:b1', kind: 'booking', site_id: S1, client_id: null, name: 'Greenleaf', what: 'Pat Visitor asked for Yard check-up visit: waiting for a yes', verb: 'Confirm', href: '/presence.html#bookings' }], { invoiceDue: {}, stepDue: {} }, today);
  ok('W3: Home\'s row for a waiting booking reads "a booking to confirm", not "a notice to read"', home[0].short === 'a booking to confirm', home[0].short);
  const plan = W.buildWeek({ today, things: [...home, ...things], names: { [S1]: 'Greenleaf Gardens', [S2]: 'Alder Plumbing' } });
  const count = (d) => plan.days.find((x) => x.day === d)?.count;
  ok('W4: the week: nothing under Today, Wednesday 1 and Thursday 1 (Home\'s row and the booking are one thing)', count(today) === 0 && count('2026-12-02') === 1 && count('2026-12-03') === 1 && plan.total === 2, JSON.stringify(plan.days));
  const green = plan.clients.find((c) => c.name === 'Greenleaf Gardens');
  ok('W5: the client\'s line says what it is', !!green && green.why === 'A booking to confirm Wed' && green.items[0].when === 'day', green && green.why);
  ok('W6: the time words', W.slotTime('2026-12-02T00:05') === '12:05 AM' && W.slotTime('2026-12-02T12:00') === '12:00 PM' && W.slotTime('2026-12-02') === '' && W.slotTime(null) === '');
}

// ═══ 570 + 274: against the stand-in database ═══
const S = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222', U = '33333333-3333-4333-8333-333333333333';
const AG = '44444444-4444-4444-8444-444444444444', CUST = '77777777-7777-4777-8777-777777777777', PERSON = 'c0000000-0000-4000-8000-000000000004';
const PROJ = 'b0000000-0000-4000-8000-000000000001', PLUMBER = '66666666-6666-4666-8666-666666666666';
const ago = (days) => daysFrom(PINNED_NOW, -days);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } } });
Object.assign(db.tables, {
  presence_agency_members: [{ id: '55555555-5555-4555-8555-555555555555', agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: U }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
  presence_sites: [{ id: S, client_id: CLIENT, status: 'live', edition: 'presence' }, { id: PLUMBER, client_id: '88888888-8888-4888-8888-888888888888', status: 'live', edition: 'presence' }],
  clients: [{ id: CLIENT, name: 'Larkspur Studio', email: 'owner@studio.test' }, { id: CUST, name: 'Walk Test Customer', email: null, contact_email: null }],
  // Add a customer: the customer, their person (linked by client_id), and the bridge project; no deal, no website
  presence_contacts: [{ id: PERSON, site_id: S, client_id: CUST, name: 'Wren Walker', email: '', phone: '(818) 555-0100', company: 'Walk Test Customer', good_to_know: 'Calls after 3.', created_at: ago(2), updated_at: ago(1), deleted_at: null }],
  presence_service_links: [{ id: '5e5e5e5e-0000-4000-8000-000000000001', agency_site_id: S, customer_client_id: CUST, customer_site_id: null, project_id: PROJ, status: 'active', created_at: ago(2) }],
  presence_projects: [{ id: PROJ, site_id: S, name: 'Walk Test Customer', status: 'active', created_at: ago(2), deleted_at: null }],
  presence_deals: [],
  // 570: the plumber's week: one enquiry, two booking requests, and one of each before the window
  presence_form_submissions: [
    { id: 'f1', site_id: PLUMBER, spam: false, status: 'new', created_at: ago(1) },
    { id: 'f2', site_id: PLUMBER, spam: true, status: 'new', created_at: ago(1) },
    { id: 'f3', site_id: PLUMBER, spam: false, status: 'read', created_at: ago(40) },
  ],
  presence_appointments: [
    { id: 'a1', site_id: PLUMBER, source: 'website', status: 'pending', created_at: ago(1) },
    { id: 'a2', site_id: PLUMBER, source: 'website', status: 'confirmed', created_at: ago(2) },
    { id: 'a3', site_id: PLUMBER, source: 'website', status: 'confirmed', created_at: ago(40) },
    // builder item 744: one the owner typed in and one cancelled, which the site didn't bring in
    { id: 'a4', site_id: PLUMBER, source: 'owner', status: 'confirmed', created_at: ago(1) },
    { id: 'a5', site_id: PLUMBER, source: 'website', status: 'canceled', created_at: ago(1) },
  ],
});

// ═══ 570 ═══
{
  const A = await import('../../supabase/functions/presence/lib/site_asks.ts');
  const since = Date.parse(ago(7));
  const asks = await A.readSiteAsks(PLUMBER, since);
  ok('A1: one enquiry (never spam) and two booking requests in the window', !!asks && asks.enquiries === 1 && asks.bookings === 2, JSON.stringify(asks));
  ok('A2: they count as actions with the taps, each kind kept apart', JSON.stringify(A.actionsOf(0, asks)) === JSON.stringify({ actions: 3, taps: 0, enquiries: 1, bookings: 2 }) && A.actionsOf(4, asks).actions === 7);
  ok('A3: unread, the taps alone, said as such', JSON.stringify(A.actionsOf(5, null)) === JSON.stringify({ actions: 5, taps: 5, enquiries: null, bookings: null }));
  const ended = await A.readSiteAsks(PLUMBER, Date.parse(ago(60)), Date.parse(ago(30)));
  ok('A4: a window that ended counts only inside it', !!ended && ended.enquiries === 1 && ended.bookings === 1, JSON.stringify(ended));
  ok('A5: a bad site id reads nothing', (await A.readSiteAsks('nope', since)) === null);
}

// ═══ 274 ═══
{
  const C = await import('../../supabase/functions/presence/routes/crm.ts');
  const site = { id: S, client_id: CLIENT, status: 'live', edition: 'presence' };
  const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  const record = async (q) => { const r = await C.handleCrmRecord(new Request(`https://fn.test/functions/v1/presence/crm/record?${q}`), 'jwt-owner', site, owner, {}); return { status: r.status, d: (await r.json().catch(() => null))?.data }; };
  const byCustomer = await record(`client_id=${CUST}`), byPerson = await record(`contact=${PERSON}`);
  const ids = (x) => JSON.stringify({ client_id: x?.identity?.client_id, contact_id: x?.identity?.contact_id, project_id: x?.identity?.project_id, person_id: x?.identity?.person_id });
  const want = JSON.stringify({ client_id: CUST, contact_id: PERSON, project_id: PROJ, person_id: PERSON });
  ok('R1: opened as the customer: their person and their project come with them', byCustomer.status === 200 && ids(byCustomer.d) === want, ids(byCustomer.d));
  ok('R2: opened as their person: the same customer, person and project', byPerson.status === 200 && ids(byPerson.d) === want, ids(byPerson.d));
  ok('R3: both say Customer, never Prospect', byCustomer.d?.header?.status === 'customer' && byPerson.d?.header?.status === 'customer', `${byCustomer.d?.header?.status} / ${byPerson.d?.header?.status}`);
  ok('R4: both have the project, the messages (replies open) and the person\'s details', ['delivery', 'messages', 'details'].every((k) => byCustomer.d?.sections?.[k] === true && byPerson.d?.sections?.[k] === true), JSON.stringify([byCustomer.d?.sections, byPerson.d?.sections]));
  ok('R5: one address for both, so the summary is the same one ("Where things stand")', JSON.stringify(byCustomer.d?.canonical) === JSON.stringify({ key: 'contact', value: PERSON }) && JSON.stringify(byPerson.d?.canonical) === JSON.stringify(byCustomer.d?.canonical));
  const stranger = await record(`contact=c0000000-0000-4000-8000-0000000000ff`);
  ok('R6: a person who isn\'t this studio\'s finds no customer', stranger.d?.identity?.client_id === null || stranger.status !== 200);
}

const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
