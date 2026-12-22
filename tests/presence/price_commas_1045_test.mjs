// ── A booking price of $1,000 or more has its comma (builder item 1045) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/price_commas_1045_test.mjs
// A $5,000 service read “60 min · $5000” in Bookings, on the booking form and in its emails. Four places wrote that price,
// each by itself: the server's words (lib/booking.ts priceText), the cards of Book a visit as the first draft writes them
// and as the editor does, and the review of a studio's template. This asks the real routes on the pretend database, and
// holds the four to one another. That a card written before the comma still follows its service: editor_slips_test.mjs.
// Every name and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 400) : ''}`); };
const restore = pinClock('2026-12-22T18:00:00Z');
for (const [k, v] of [['RESEND_KEY', 'test-resend-key'], ['APPROVAL_SECRET', 'test-approval-secret'], ['APP_URL', 'https://app.example']]) Deno.env.set(k, v);
const db = installFakePostgrest(), inner = globalThis.fetch, emails = [], after = [];
globalThis.fetch = (url, init = {}) => {
  if (!String(url).startsWith('https://api.resend.com/')) return inner(url, init);
  emails.push(JSON.parse(String(init.body || '{}')));
  return Promise.resolve(new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
};
globalThis.EdgeRuntime = { waitUntil: (p) => after.push(p) };
const ROOT = '../../supabase/functions/presence/', read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url));
const { priceText } = await import(ROOT + 'lib/booking.ts');
const B = await import(ROOT + 'routes/booking.ts');

// ═══ 1. the words ═══
const WORDS = [[0, '$0'], [500, '$5'], [3950, '$39.50'], [99999, '$999.99'], [100000, '$1,000'], [120050, '$1,200.50'], [500000, '$5,000'], [1234567, '$12,345.67'], [10000000, '$100,000']];
const off = WORDS.filter(([c, w]) => priceText(c) !== w).map(([c, w]) => `${c}: ${priceText(c)}, not ${w}`);
ok('a price reads as the rest of the app writes one: $5, $39.50, $5,000, $12,345.67', !off.length, off.join('; '));
ok('…and no price still reads as none', priceText(null) === null && priceText(undefined) === null && priceText(NaN) === null);

// ═══ 2. where people read them ═══
const SITE = '10450000-0000-4000-8000-000000000001', TYPE = '10450000-0000-4000-8000-0000000000a1', APPT = '10450000-0000-4000-8000-0000000000d1';
const site = { id: SITE, client_id: '10450000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence' };
const P = { kind: 'client', userId: '10450000-0000-4000-8000-0000000000e1', email: 'owner@example.com' };
db.reset({
  presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', timezone: 'America/Los_Angeles' }],
  presence_appointment_types: [{ id: TYPE, site_id: SITE, offering_id: null, name: 'Garden plan', duration_min: 60, price_cents: 500000, deposit_cents: 100000, deposit_refund_hours: 24, description: '', active: true, sort_order: 0, deleted_at: null }],
  presence_appointments: [{ id: APPT, site_id: SITE, type_id: TYPE, type_name: 'Garden plan', slot_start: '2026-12-28T18:00:00Z', slot_start_local: '2026-12-28T10:00', slot_end: '2026-12-28T19:00:00Z', duration_min: 60, timezone: 'America/Los_Angeles', price_cents: 500000, status: 'pending', source: 'site', customer_name: 'Sam Lee', customer_email: 'sam@example.com', customer_phone: '', created_at: '2026-12-22T17:00:00Z' }],
});
const said = async (r) => (await r.json()).data;
const form = await B.bookingTypesData(SITE);
ok('the booking form on the site: $5,000', form.types?.[0]?.price_text === '$5,000', form);
const mine = (await said(await B.handleBookingTypesList(site, {}))).types?.[0] || {};
ok('Bookings, the service: 60 min · $5,000 · $1,000 deposit', mine.price_text === '$5,000' && mine.deposit_text === '$1,000 deposit', mine);
const booked = (await said(await B.handleBookingAppointments(new Request('http://stub.local/bookings/appointments'), site, {}))).appointments?.[0] || {};
ok('Bookings, the booking itself: $5,000', booked.price_text === '$5,000', booked);
await B.handleBookingConfirm(site, APPT, P, {}); await Promise.all(after);
const mail = emails.find((e) => [e.to].flat().join().includes('sam@example.com')) || {};
ok('the customer’s confirmation email: $5,000', /Price<\/td><td>\$5,000</.test(String(mail.html || '')), String(mail.html || 'no email').slice(0, 300));
ok('the words that ask for a deposit: $1,000', B.heldMessage('Garden plan', '2026-12-28T10:00', 100000, 24, 0, 'America/Los_Angeles').includes('pay the $1,000 deposit to book Garden plan'));

// ═══ 3. the four say the same ═══
const { bookingPageBlocks } = await import(ROOT + 'lib/new_site_answers.ts'), { siteParts } = await import(ROOT + 'lib/kit_changes.ts');
globalThis.window ??= globalThis; await import('../../shell-kit.js');
const core = read('presence-core.js'), from = core.indexOf('function bkLength('), line = core.indexOf('const bkCardText =');
const cardText = new Function('ddsMoney', core.slice(from, core.indexOf('\n}', from) + 2) + '\n' + core.slice(line, core.indexOf('\n', line)) + '\nreturn bkCardText;')(globalThis.ddsMoney);
const apart = [];
for (const [cents, words] of WORDS) {
  const t = { id: TYPE, name: 'Garden plan', duration_min: 60, price_cents: cents, description: '', active: true, sort_order: 0 };
  const draft = bookingPageBlocks([t]).find((b) => b.type === 'cards')?.cards?.[0]?.text, editor = cardText(t);
  const kit = siteParts({ name: 'Maple Lane Gardens', settings: {}, types: [t], booking: null, todo_lists: [], project_templates: [], proposals: [] }).get('booking:types')?.lines?.[0];
  if (draft !== `1 hour · ${words}` || editor !== draft || kit !== `Garden plan, 60 min, ${words}`) apart.push([draft, editor, kit].join(' / '));
}
ok('the first draft’s card, the editor’s card and the review of a template write every price as the booking form does', !apart.length, apart.join('; '));
ok('a service with no price has none on its card', cardText({ duration_min: 90, price_cents: null }) === '1 hour 30 minutes' && cardText({ duration_min: 15 }) === '15 minutes');
const byHand = ['lib/booking.ts', 'lib/booking_past.ts', 'lib/new_site_answers.ts', 'lib/kit_changes.ts', 'routes/booking.ts'].filter((f) => /\/ 100\)\.toFixed\(/.test(read('supabase/functions/presence/' + f)));
ok('and none of them puts a price together without its comma', !byHand.length, byHand.join(', '));

restore();
const bad = results.filter((x) => !x).length;
console.log(`\n════ A BOOKING PRICE HAS ITS COMMA (builder 1045): ${results.length - bad}/${results.length} PASSED ════`);
if (bad) Deno.exit(1);
