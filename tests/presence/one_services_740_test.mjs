// ── One services list (builder item 740) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/one_services_740_test.mjs
// Services were typed three times and renames followed none of them. A booking service is now a service of the site's
// own list ticked "Can be booked online" (presence_appointment_types.offering_id, migration 0633). Part A: the price
// rule, pure. Part B: the tick, through the real route against the in-memory database. Part C: renames, a plain price,
// the order and a removal follow, through the real services route. Part D: a database before 0633.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-19T20:00:00Z');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 200); } ok(n, p, why); };

let OS = null, BK = null;
try { OS = await import('../../supabase/functions/presence/lib/one_services.ts'); } catch (e) { ok('the rule exists (lib/one_services.ts)', false, String(e).slice(0, 120)); }
BK = await import('../../supabase/functions/presence/routes/booking.ts');
const { handleCollection } = await import('../../supabase/functions/presence/routes/content.ts');
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');

const SITE = '74074074-0000-4000-8000-000000000740', OFF = '74000000-0000-4000-8000-0000000000a1', OFF2 = '74000000-0000-4000-8000-0000000000a2';
const site = { id: SITE, client_id: '74000000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' };
const P = { kind: 'owner', userId: 'u1', tenantId: null, role: null, email: 'o@example.com', jwt: 'j', requestId: 'r' };
const body = async (r) => { try { return await r.json(); } catch { return null; } };
function seed(over = {}) {
  db.reset({
    presence_sites: [site],
    presence_offerings: [
      { id: OFF, site_id: SITE, name: 'Leak repair', category: 'Services', description: '', price_text: '$95', is_visible: true, sort_order: 0, deleted_at: null },
      { id: OFF2, site_id: SITE, name: 'Water heaters', category: 'Services', description: '', price_text: 'From $400', is_visible: true, sort_order: 1, deleted_at: null },
    ],
    presence_appointment_types: [], presence_appointments: [], presence_change_events: [],
    ...over,
  });
}
const tick = async (id, b) => { const r = await BK.handleOfferingBooking(new Request('http://x', { method: 'PUT', body: JSON.stringify(b) }), site, id, P, {}); return { status: r.status, body: await body(r) }; };
const types = () => (db.tables.presence_appointment_types || []).filter((t) => t.site_id === SITE && !t.deleted_at);
const svcDb = (path, init) => svc(path, init);
const collection = async (method, id, b) => { const r = await handleCollection(new Request('http://x/offerings/' + id, { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } }), svcDb, site, P, 'offerings', id, {}); return { status: r.status, body: await body(r) }; };

// ═══ A. the price a booking can take as it is ═══
if (OS) {
  ok('A1: a plain amount is taken as it is', [OS.plainCents('$95'), OS.plainCents('95'), OS.plainCents('$1,200'), OS.plainCents(' $95.50 '), OS.plainCents('$0')].join() === '9500,9500,120000,9550,0');
  ok('A2: a price in words is asked for, never guessed', [OS.plainCents('From $95'), OS.plainCents('$95 an hour'), OS.plainCents('MP'), OS.plainCents('Free'), OS.plainCents(''), OS.plainCents('$95-120'), OS.plainCents('$12,34')].every((x) => x === null));
  ok('A3: a change follows by name, order and a plain price; words keep the booking’s own price', JSON.stringify(OS.followFrom({ name: ' Drain cleaning ', sort_order: 3, price_text: '$120', description: 'x' })) === JSON.stringify({ name: 'Drain cleaning', sort_order: 3, price_cents: 12000 })
    && JSON.stringify(OS.followFrom({ price_text: 'From $120' })) === '{}');
}

// ═══ B. the tick ═══
await check('B1: ticked, the service becomes bookable: its name, its order, its plain price and an hour to start', async () => {
  seed();
  const r = await tick(OFF, { bookable: true });
  const t = types()[0];
  return r.status === 201 && t && t.offering_id === OFF && t.name === 'Leak repair' && t.price_cents === 9500 && t.duration_min === 60 && t.active === true && t.sort_order === 0 && r.body.data.type.offering_id === OFF && r.body.data.price_asked === false;
});
await check('B2: a price in words keeps its words on the site, and the booking takes the number asked', async () => {
  seed();
  const r = await tick(OFF2, { bookable: true, duration_min: 90, price_cents: 40000 });
  const t = types()[0], o = db.tables.presence_offerings.find((x) => x.id === OFF2);
  return r.status === 201 && t.price_cents === 40000 && t.duration_min === 90 && o.price_text === 'From $400' && r.body.data.price_asked === true;
});
await check('B3: ticked again, the same booking service, never a second', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const r = await tick(OFF, { bookable: true, duration_min: 45 });
  return r.status === 200 && types().length === 1 && types()[0].duration_min === 45;
});
await check('B4: unticked, no new bookings, every booking made stays, and it says how many are still to come', async () => {
  seed();
  await tick(OFF, { bookable: true });
  const T = types()[0].id;
  db.tables.presence_appointments.push(
    { id: 'a1', site_id: SITE, type_id: T, type_name: 'Leak repair', status: 'confirmed', slot_start: '2026-12-22T17:00:00Z', slot_end: '2026-12-22T18:00:00Z', duration_min: 60, price_cents: 9500 },
    { id: 'a2', site_id: SITE, type_id: T, type_name: 'Leak repair', status: 'pending', slot_start: '2026-12-23T17:00:00Z', slot_end: '2026-12-23T18:00:00Z', duration_min: 60, price_cents: 9500 },
    { id: 'a3', site_id: SITE, type_id: T, type_name: 'Leak repair', status: 'completed', slot_start: '2026-12-01T17:00:00Z', slot_end: '2026-12-01T18:00:00Z', duration_min: 60, price_cents: 9500 },
  );
  const r = await tick(OFF, { bookable: false });
  return r.status === 200 && types()[0].active === false && r.body.data.future === 2 && db.tables.presence_appointments.length === 3;
});
await check('B5: a service of another site, or none, is not found', async () => {
  seed();
  const r = await tick('74000000-0000-4000-8000-0000000000ff', { bookable: true });
  const bad = await tick('not-a-uuid', { bookable: true });
  return r.status === 404 && bad.status === 404 && types().length === 0;
});

// ═══ C. the booking service follows its service ═══
await check('C1: a rename follows, and the bookings already made keep the name they were made with', async () => {
  seed();
  await tick(OFF, { bookable: true });
  db.tables.presence_appointments.push({ id: 'a1', site_id: SITE, type_id: types()[0].id, type_name: 'Leak repair', status: 'confirmed', slot_start: '2026-12-22T17:00:00Z', slot_end: '2026-12-22T18:00:00Z', duration_min: 60, price_cents: 9500 });
  const r = await collection('PATCH', OFF, { name: 'Leak fixing' });
  return r.status === 200 && types()[0].name === 'Leak fixing' && db.tables.presence_appointments[0].type_name === 'Leak repair' && db.tables.presence_appointments[0].price_cents === 9500;
});
await check('C2: a plain price follows; words keep the booking’s own', async () => {
  seed();
  await tick(OFF, { bookable: true });
  await collection('PATCH', OFF, { price_text: '$110' });
  const a = types()[0].price_cents;
  await collection('PATCH', OFF, { price_text: 'From $110' });
  return a === 11000 && types()[0].price_cents === 11000;
});
await check('C3: the order follows: one order for the site, Bookings and the booking form', async () => {
  seed();
  await tick(OFF, { bookable: true });
  await collection('PATCH', OFF, { sort_order: 5 });
  return types()[0].sort_order === 5;
});
await check('C4: the service removed takes no new bookings; its bookings stay', async () => {
  seed();
  await tick(OFF, { bookable: true });
  db.tables.presence_appointments.push({ id: 'a1', site_id: SITE, type_id: types()[0].id, type_name: 'Leak repair', status: 'confirmed', slot_start: '2026-12-22T17:00:00Z', slot_end: '2026-12-22T18:00:00Z', duration_min: 60, price_cents: 9500 });
  const r = await collection('DELETE', OFF);
  return r.status === 200 && types()[0].active === false && db.tables.presence_appointments.length === 1;
});
await check('C5: a service that isn’t bookable changes nothing in Bookings', async () => {
  seed();
  const r = await collection('PATCH', OFF2, { name: 'Tankless heaters' });
  return r.status === 200 && types().length === 0;
});

// ═══ D. a database before 0633 ═══
await check('D1: before the link column, the tick says it needs one database step and changes nothing', async () => {
  seed();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('/rest/v1/presence_appointment_types') && String(url).includes('offering_id')
    ? new Response(JSON.stringify({ code: '42703', message: 'column presence_appointment_types.offering_id does not exist' }), { status: 400 }) : realFetch(url, init));
  const r = await tick(OFF, { bookable: true });
  const p = await collection('PATCH', OFF, { name: 'Leak fixing' });
  globalThis.fetch = realFetch;
  return r.status === 503 && r.body.error === 'needs_update' && types().length === 0 && p.status === 200;
});

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
