// ── A typed price is read as it was written, or said (builder item 987) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/typed_price_987_test.mjs
// In Bookings a price typed as "1,200" was saved as $1 and "$60" as no price at all, both under a green Saved. The
// page reads the box now (tests/e2e/typed-price-987.spec.ts). This half is the server's, asked the same question: the
// words themselves, or an amount past the limit, were saved as no price without a word. Now each save says so and
// writes nothing. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.delete('RESEND_API_KEY');
Deno.env.delete('STRIPE_CONNECT_WEBHOOK_SECRET');
pinClock('2026-12-22T13:00:00Z');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const R = await import('../../supabase/functions/presence/routes/booking.ts');
const SITE = '98700000-0000-4000-8000-000000000987', TYPE = '98700000-0000-4000-8000-0000000000a1', OFF = '98700000-0000-4000-8000-0000000000b1';
const site = { id: SITE, client_id: '98700000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence' };
const P = { kind: 'owner', userId: 'u1', tenantId: null, role: null, email: 'o@example.com', jwt: 'j', requestId: 'r' };
const seed = (type = {}) => db.reset({
  presence_sites: [site],
  presence_offerings: [{ id: OFF, site_id: SITE, name: 'Water heaters', price_text: 'From $400', sort_order: 0, is_visible: true, deleted_at: null }],
  presence_appointment_types: [{ id: TYPE, site_id: SITE, offering_id: null, name: 'Bouquet class', duration_min: 30, price_cents: 4500, description: '', active: true, sort_order: 0, deleted_at: null, ...type }],
  presence_appointments: [],
});
const req = (method, b) => new Request('http://x', { method, body: JSON.stringify(b) });
const heard = async (p) => { const r = await p; return { status: r.status, body: await r.json() }; };
const make = (b) => heard(R.handleBookingTypeCreate(req('POST', { name: 'Leaf clearing', duration_min: 60, ...b }), site, P, {}));
const save = (b) => heard(R.handleBookingTypeUpdate(req('PATCH', { name: 'Bouquet class', duration_min: 30, ...b }), site, TYPE, P, {}));
const tick = (b) => heard(R.handleOfferingBooking(req('PUT', { bookable: true, duration_min: 60, ...b }), site, OFF, P, {}));
const stored = (name) => db.tables.presence_appointment_types.find((t) => t.name === name);

const SAY = 'Write one amount up to $100,000, like 60 or 1,200.';
const said = (r) => r.status === 422 && r.body.error === 'validation' && r.body.field === 'price_cents' && r.body.message === SAY;
// the words an old tab's page could send whole, and numbers that are no price
for (const v of ['1,200', '$60', '60 to 80', 'free', '1.200,50', 1200.5, '12.50', -100, 10_000_001, true]) {
  const w = JSON.stringify(v);
  seed(); let r = await make({ price_cents: v });
  ok(`A new service with the price ${w}: said, and nothing is made`, said(r) && !stored('Leaf clearing'), JSON.stringify([r, stored('Leaf clearing')]).slice(0, 300));
  seed(); r = await save({ price_cents: v });
  ok(`A service saved with the price ${w}: said, and its $45 stays`, said(r) && stored('Bouquet class').price_cents === 4500 && db.writes('presence_appointment_types').length === 0, JSON.stringify([r, stored('Bouquet class')]).slice(0, 300));
  seed({ offering_id: OFF, name: 'Water heaters', price_cents: 40000 }); r = await tick({ price_cents: v });
  ok(`"Price to book online" sent as ${w}: said, and its $400 stays`, said(r) && stored('Water heaters').price_cents === 40000 && db.writes('presence_appointment_types').length === 0, JSON.stringify([r, stored('Water heaters')]).slice(0, 300));
}

// what was right stays right: whole cents, the same as digits, nothing, and the most there is
for (const [v, want] of [[120000, 120000], ['6000', 6000], [0, 0], [10_000_000, 10_000_000], [null, null], ['', null], [undefined, null]]) {
  const w = JSON.stringify(v) || 'left out';
  seed(); let r = await make({ price_cents: v });
  ok(`A new service with the price ${w}: ${want === null ? 'no price' : want + ' cents'}`, r.status === 201 && r.body.data.price_cents === want && stored('Leaf clearing').price_cents === want, JSON.stringify(r).slice(0, 300));
  seed(); r = await save({ price_cents: v });
  ok(`A service saved with the price ${w}: ${want === null ? 'no price' : want + ' cents'}`, r.status === 200 && r.body.data.price_cents === want && stored('Bouquet class').price_cents === want, JSON.stringify(r).slice(0, 300));
  // on the services list a price that isn't named, or is empty, is left as it was; null takes it away
  seed({ offering_id: OFF, name: 'Water heaters', price_cents: 40000 }); r = await tick({ price_cents: v });
  const kept = v === undefined || v === '' ? 40000 : want;
  ok(`"Price to book online" sent as ${w}: ${kept === null ? 'no price' : kept + ' cents'}`, r.status === 200 && r.body.data.type.price_cents === kept && stored('Water heaters').price_cents === kept, JSON.stringify(r).slice(0, 300));
}
{
  seed({ offering_id: OFF, name: 'Water heaters', price_cents: 40000 });
  const r = await heard(R.handleOfferingBooking(req('PUT', { bookable: false, price_cents: '60 to 80' }), site, OFF, P, {}));
  ok('Unticked, booking stops whatever the price box says', r.status === 200 && stored('Water heaters').active === false && stored('Water heaters').price_cents === 40000, JSON.stringify(r).slice(0, 300));
}
// the deposit was already refused in words; it stays so
for (const v of ['1,000', '$20', '20 to 40']) {
  seed(); const r = await save({ price_cents: 4500, deposit_cents: v, deposit_refund: 'any' });
  ok(`A deposit sent as ${JSON.stringify(v)}: said, and nothing is written`, r.status === 422 && r.body.field === 'deposit_cents' && r.body.message === 'A deposit is between $1 and $10,000.' && db.writes('presence_appointment_types').length === 0, JSON.stringify(r).slice(0, 300));
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
