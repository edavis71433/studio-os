// ── The client portal from the full review of Nov 29 2026: builder items 450 and 451, the server half ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_nov_29_test.mjs
// 450: GET /client/book?open=1 also says whether the studio takes bookings now, read the way the
//      public types answer reads it, so the portal's door can say "Ask for a call" from the start.
// 451: the studio's client list says which clients have a project (what a portal opens on), and
//      a preview of one with none answers with their name and the reason, not "not a client".
// Item 452's server half is in portal_shelf_test.mjs (the billing read); the pages are driven in
// tests/e2e/portal-nov-29.spec.ts.
import { installFakePostgrest } from './fake_pgrst.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const STUDIO = uuid('a'), MINE = uuid('b'), BAKERY = uuid('c'), PID = uuid('d');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const CD = await import(`${P}/routes/client_delivery.ts`);
const PP = await import(`${P}/lib/portal_people.ts`);
const WS = await import(`${P}/routes/workspace.ts`);

const type = (over = {}) => ({ id: uuid('e'), site_id: STUDIO, name: 'Intro call', duration_min: 30, price_cents: null, description: '', sort_order: 0, active: true, deleted_at: null, ...over });
const seed = (over = {}) => {
  db.reset({
    presence_service_links: [{ id: uuid('1'), agency_site_id: STUDIO, project_id: PID, customer_client_id: 'client-mine', customer_site_id: MINE, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
    presence_booking_settings: [{ site_id: STUDIO, enabled: true }],
    presence_appointment_types: [type()],
    presence_sites: [{ id: MINE, client_id: 'client-mine' }, { id: BAKERY, client_id: 'client-bakery' }],
    clients: [{ id: 'client-mine', email: 'owner@mine.example', contact_email: null, contact_id: null, portal_seen_at: null }, { id: 'client-bakery', email: 'owner@bakery.example', contact_email: null, contact_id: null, portal_seen_at: null }],
    ...over,
  });
};
const book = async (siteId, clientId, q = '?open=1') => {
  const res = await CD.handleClientBook(new Request(`https://x/functions/v1/presence/client/book${q}`), { id: siteId, client_id: clientId }, { kind: 'client' }, {});
  return { status: res.status, body: await res.json() };
};

// ═══ 450: does the studio take bookings now ═══
{
  seed();
  const open = await book(MINE, 'client-mine');
  ok('450: switched on with a service: open, and the studio’s site as before', open.status === 200 && open.body.data.open === true && open.body.data.site_id === STUDIO, JSON.stringify(open.body));
  const plain = await book(MINE, 'client-mine', '');
  ok('450: without ?open=1 the answer is as it was (the booking flow’s own read)', JSON.stringify(plain.body) === JSON.stringify({ data: { site_id: STUDIO } }));
  seed({ presence_booking_settings: [{ site_id: STUDIO, enabled: false }] });
  ok('450: booking switched off: not open', (await book(MINE, 'client-mine')).body.data.open === false);
  seed({ presence_appointment_types: [type({ active: false }), type({ id: uuid('f'), deleted_at: '2026-11-02T00:00:00Z' })] });
  ok('450: no active service: not open', (await book(MINE, 'client-mine')).body.data.open === false);
  seed({ presence_appointment_types: [type({ name: '  ' })] });
  ok('450: only a service the booking page would drop (no name): not open, as the public types answer says', (await book(MINE, 'client-mine')).body.data.open === false);
  seed({ presence_booking_settings: [] });
  ok('450: no booking settings at all: not open', (await book(MINE, 'client-mine')).body.data.open === false);
  seed();
  const none = await book(BAKERY, 'client-bakery');
  ok('450: no studio to book with: no site, not open', none.body.data.site_id === null && none.body.data.open === false);
  seed(); db.fail.add('presence_booking_settings');
  ok('450: the settings can’t be read: can’t tell (null), so the door stays Book a call', (await book(MINE, 'client-mine')).body.data.open === null);
  seed(); db.fail.add('presence_appointment_types');
  ok('450: the services can’t be read: can’t tell (null)', (await book(MINE, 'client-mine')).body.data.open === null);
}

// ═══ 451: which clients have a project ═══
{
  seed();
  const people = await PP.portalPeople([{ site_id: MINE, name: 'Mine' }, { site_id: BAKERY, name: 'Review Bakery' }], Date.parse('2026-11-29T12:00:00Z'));
  const by = (id) => people.find((p) => p.site_id === id);
  ok('451: a client with a project is linked; one with none is not', by(MINE).linked === true && by(BAKERY).linked === false, JSON.stringify(people.map((p) => [p.name, p.linked])));
  seed({ presence_service_links: [{ id: uuid('1'), agency_site_id: STUDIO, project_id: PID, customer_client_id: 'client-mine', customer_site_id: MINE, status: 'ended' }] });
  ok('451: an ended link counts as none', (await PP.portalPeople([{ site_id: MINE, name: 'Mine' }])).every((p) => p.linked === false));
  seed(); db.fail.add('presence_service_links');
  const unread = await PP.portalPeople([{ site_id: MINE, name: 'Mine' }, { site_id: BAKERY, name: 'Review Bakery' }]);
  ok('451: the links can’t be read: unknown (null), never “no”, and the rest still reads', unread.every((p) => p.linked === null) && unread.length === 2 && unread.every((p) => p.email));
}

// ═══ 451: a preview of a customer with no project ═══
{
  seed();
  const res = await WS.handlePortalPreviewContext({ id: BAKERY, client_id: 'client-bakery', edition: 'presence' }, { site_id: BAKERY, name: 'Review Bakery' }, { kind: 'client', email: 'studio@example.com' }, {});
  const body = await res.json();
  ok('451: a preview with no project answers 409 not_a_client, as before', res.status === 409 && body.error === 'not_a_client');
  ok('451: …naming the customer, so the page keeps its strip and Back', body.preview?.site_id === BAKERY && body.preview?.name === 'Review Bakery');
  ok('451: …and saying why in plain words', body.message === 'Review Bakery isn’t linked to a project with you yet, so there’s no portal to show. It opens once they have one.' && !/—/.test(body.message));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PORTAL NOV 29, ITEMS 450 AND 451: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
