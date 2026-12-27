// ── A booking price of $1,000 or more has its comma (builder item 1045) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/price_commas_1045_test.mjs
// (and sales item 442: the portal's services, a deal's history, the week plan and the facts the writing help reads)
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

// ═══ 4. sales item 442: four more places wrote an amount by themselves ═══
// The portal's “Ask for a service” said $5000; a deal's history, the week plan and the facts the writing help reads said $1,234.5.
const C = await import(ROOT + 'routes/client_delivery.ts'), W = await import(ROOT + 'lib/week_plan.ts');
const { describeSystemEvent } = await import(ROOT + 'crm/deal_activity.ts'), { factsText } = await import(ROOT + 'lib/sales_ai.ts');
const STUDIO = '10450000-0000-4000-8000-000000000002', THEM = '10450000-0000-4000-8000-0000000000c2', DEAL = '10450000-0000-4000-8000-0000000000f1';
const PRICES = [...WORDS.filter(([c]) => c > 0), [123450, '$1,234.50']];
db.reset({
  presence_service_links: [{ project_id: '10450000-0000-4000-8000-0000000000f2', agency_site_id: STUDIO, customer_client_id: THEM, status: 'active', created_at: '2026-12-01T00:00:00Z' }],
  presence_sales_templates: [{ id: '10450000-0000-4000-8000-0000000000f3', site_id: STUDIO, kind: 'proposal', name: '__services_catalog__', deleted_at: null, line_items: [...PRICES, [0, '']].map(([c]) => ({ label: `Service ${c}`, qty: 1, unit_cents: c })) }],
  presence_offerings: [], presence_deals: [], presence_proposals: [], presence_estimates: [],
});
const asks = await said(await C.handleClientServices(new Request('http://stub.local/client/services'), { id: '10450000-0000-4000-8000-0000000000f4', client_id: THEM, status: 'live', edition: 'presence' }, P, {}));
const asked = Object.fromEntries((asks || []).map((x) => [x.name, x.price]));
const wrong = PRICES.filter(([c, w]) => asked[`Service ${c}`] !== w).map(([c, w]) => `${asked[`Service ${c}`]}, not ${w}`);
ok('the portal, Ask for a service: every price as the rest of the app writes it', !wrong.length, wrong.join('; '));
ok('…and a service with no price says none', asked['Service 0'] === '' && asked['Custom request'] === '', asks);
const one = (list) => (list[0] || {}).what, theirs = { [DEAL]: { site_id: SITE, client_id: null } }, facts = { business: 'Example Studio', services: [], person: null, upcoming: [], thread: [], timeline: [] };
const PLACES = {
  'a deal’s history, an estimate sent': [(c) => describeSystemEvent({ kind: 'estimate_sent', detail: { total_cents: c } }), (w) => `Estimate sent — ${w}`],
  'a deal’s history, an estimate approved': [(c) => describeSystemEvent({ kind: 'estimate_decided', detail: { decision: 'approved', total_cents: c } }), (w) => `Estimate approved — ${w}`],
  'the week plan, an estimate that runs out': [(c) => one(W.thingsFromEstimates([{ id: 'e1', deal_id: DEAL, subtotal_cents: c, expires_at: '2026-12-24T20:00:00Z', status: 'sent' }], theirs)), (w) => `Estimate ${w} runs out`],
  'the week plan, a recurring invoice': [(c) => one(W.thingsFromRecurring([{ id: 'r1', deal_id: DEAL, title: 'Website care', amount_cents: c, next_on: '2026-12-24', status: 'active', taxed: true }], theirs)), (w) => `Website care goes out (${w} plus tax)`],
  'the facts the writing help reads, what a deal is worth': [(c) => factsText({ ...facts, deal: { title: 'New website', value_cents: c } }).split('\n').find((l) => l.startsWith('The deal:')), (w) => `The deal: New website, worth ${w}.`],
};
for (const [where, [says, want]] of Object.entries(PLACES)) {
  const off = PRICES.filter(([c, w]) => says(c) !== want(w)).map(([c, w]) => `“${says(c)}”, not “${want(w)}”`);
  ok(`${where}: every amount with its comma and both its cents`, !off.length, off.join('; '));
}
ok('no amount: the history leaves it out, the week plan says $0', describeSystemEvent({ kind: 'estimate_sent', detail: {} }) === 'Estimate sent' && W.money(null) === '$0');

restore();
const bad = results.filter((x) => !x).length;
console.log(`\n════ A PRICE HAS ITS COMMA (builder 1045, sales 442): ${results.length - bad}/${results.length} PASSED ════`);
if (bad) Deno.exit(1);
