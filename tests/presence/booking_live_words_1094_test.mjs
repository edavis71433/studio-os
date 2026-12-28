// ── Builder item 1094: a customer reads the business as its live site has it ──
//   deno run --allow-read --allow-env --allow-net tests/presence/booking_live_words_1094_test.mjs
// Booking emails, reminders, review asks, the calendar links and the customer's own page took the business's name, phone and
// address from the copy still being typed, so a phone number typed this morning and not published yet went out to customers.
// They read the live site now, and what is typed only while a site was never published, or while the live copy can't be read
// (an email that goes out anyway is worth more than none). What the owner reads about a booking keeps the typed name, and a
// reply still goes to the address in Business details. Every email here is searched whole: its sender, its subject, its words,
// its footer, its links and its calendar file. Everything runs on the stand-in database, with the live copy made by the real
// serializer. Names are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, withClock } from './clock.mjs';
pinClock('2027-01-04T18:00:00Z');   // Monday Jan 4 2027, 10 am in Burbank

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('RESEND_KEY', 'test-resend-key');    // every email is caught below
for (const k of ['STRIPE_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET', 'OPS_ALERT_EMAIL']) Deno.env.delete(k);
const db = installFakePostgrest({ notNull: true, parts: true,
  unique: { presence_plan_notices: ['client_id', 'kind', 'period'], presence_appointments: [{ cols: ['site_id', 'slot_start_local'], where: (r) => ['pending', 'confirmed', 'held'].includes(r.status) }] } });
const fake = globalThis.fetch;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let road = null, mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), path = decodeURIComponent(u.split('/rest/v1/')[1] || ''), method = (init.method || 'GET').toUpperCase();
  if (path.startsWith('rpc/rate_hit')) return answer(true);
  if (u.startsWith('https://api.resend.com/')) { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'e1' }); }
  return (path && road && road(path, method)) || fake(url, init);
};
const later = [];
globalThis.EdgeRuntime = { waitUntil: (p) => later.push(p) };
const settled = async () => { while (later.length) await Promise.allSettled(later.splice(0)); };

const P = '../../supabase/functions/presence';
const R = await import(`${P}/routes/booking.ts`);
const RV = await import(`${P}/routes/reviews.ts`);
const L = await import(`${P}/commerce/lifecycle.ts`);
const BL = await import(`${P}/lib/booking_links.ts`);
const FC = await import(`${P}/lib/form_check.ts`);
const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
const manifest = JSON.parse(await Deno.readTextFile(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/manifest.json', import.meta.url)));

const LA = 'America/Los_Angeles', SITE = '5e000000-0000-4000-8000-000000001094', TYPE = 'a1000000-0000-4000-8000-000000001094', CLIENT = 'c1000000-0000-4000-8000-000000001094';
const NINE = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const PLACE = { address_line1: '12 Elm St', address_line2: 'Suite 3', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: LA, hours: NINE, holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', hours_mode: '', goes_to_customers: false };
const LIVE = { who: { business_name: 'Oakline Cuts', phone: '(555) 010-0111', email: 'hello@oakline.example' }, place: PLACE };
// typed this morning, not published: another name, phone, email and address
const TYPED = { who: { business_name: 'Maple Hair Studio', phone: '(555) 010-0999', email: 'owner@maple.example' }, place: { ...PLACE, address_line1: '99 Harbor Way', address_line2: '', city: 'Glendale', postal_code: '91201' } };
const NEW = ['Maple', '010-0999', '0100999', '99 Harbor Way', 'Glendale', /\b91201\b/];   // the whole number, as shown and as dialed: four digits alone turn up in a booking link's random letters and digits, one link in a thousand
const content = (x) => buildSnapshot({ presence_identity: [{ description: 'Haircuts.', ...x.who }], presence_locations: [x.place], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [], presence_redirects: [],
  presence_settings: [{ industry_key: 'salon' }], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [] }, manifest, { templateSlug: 'harbor', templateVersion: '1.0.0', now: '2027-01-01T00:00:00.000Z' }).snapshot.content;
function seed({ typed = TYPED, live = LIVE, book = {} } = {}) {
  road = null;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live' }], clients: [{ id: CLIENT, name: 'Account Name', email: 'owner@business.example', contact_email: 'owner@business.example', tenant_id: 't1' }],
    presence_booking_settings: [{ site_id: SITE, enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], timezone: LA, slot_interval_min: 60, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 90, auto_confirm: true, ...book }],
    presence_locations: [{ id: 'f1000000-0000-4000-8000-000000001094', site_id: SITE, created_at: '2026-01-01T00:00:00Z', ...typed.place }],
    presence_settings: [{ site_id: SITE, industry_key: 'salon' }],
    presence_identity: [{ site_id: SITE, ...typed.who }],
    presence_appointment_types: [{ id: TYPE, site_id: SITE, name: 'Haircut', duration_min: 60, price_cents: 5000, description: '', active: true, deleted_at: null, sort_order: 0 }],
    presence_appointments: [], presence_contacts: [], email_suppressions: [], presence_plan_notices: [], presence_publishes: [], presence_snapshots: [], presence_stripe_accounts: [], presence_sales_templates: [],
  });
  if (live) {
    db.tables.presence_snapshots.push({ id: 'd1000000-0000-4000-8000-000000001094', site_id: SITE, created_at: '2027-01-02T00:00:00.000Z', content: content(live) });
    db.tables.presence_publishes.push({ id: 'e1000000-0000-4000-8000-000000001094', site_id: SITE, snapshot_id: 'd1000000-0000-4000-8000-000000001094', status: 'live', kind: 'publish', created_at: '2027-01-02T00:00:00.000Z' });
  }
  mail = [];
}
const headers = { 'cf-connecting-ip': '203.0.113.94', 'content-type': 'application/json' };
const post = (body) => new Request('https://x.example/book', { method: 'POST', headers, body: JSON.stringify(body) });
const send = async (fn, body, ...rest) => { const r = await fn(post(body), ...rest, {}); await settled(); return { status: r.status, ...(await r.json()) }; };
const book = async (slot) => send(R.handleBookingCreate, { type_id: TYPE, slot_start: slot, name: 'Pat Example', email: 'pat@example.com', phone: '', _tk: await FC.issueTicket(SITE, Math.floor(Date.now() / 1000) - 10) }, SITE);
const appt = () => db.tables.presence_appointments[0];
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example', jwt: 'x' }, SITE_ROW = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
/** The emails that went to the customer since the last look: everything in each, its calendar file read out and folded lines joined. */
const theirs = () => { const got = mail.filter((m) => [].concat(m.to).some((x) => String(x).includes('pat@example.com'))); mail = []; return got.map(({ reply_to: _r, replyTo: _t, attachments, ...m }) => ({ ...m, all: `${JSON.stringify(m)} ${(attachments || []).map((a) => new TextDecoder().decode(Uint8Array.from(atob(a.content), (c) => c.charCodeAt(0)))).join(' ').replace(/\r\n[ \t]/g, '')}`.replaceAll('%20', ' ').replaceAll('+', ' ') })); };
const typedIn = (text) => NEW.filter((w) => (w instanceof RegExp ? w.test(String(text)) : String(text).includes(w)));
/** One email, as this item wants it: from the live name, nothing typed since in it. */
const fair = (what, mails, extra = () => true) => ok(what, mails.length === 1 && /Oakline Cuts/.test(mails[0].from) && !typedIn(mails[0].all).length && /12 Elm St/.test(mails[0].all) && extra(mails[0].all), `${mails.length} email(s), from ${mails[0]?.from}; typed since and in it: ${typedIn(mails[0]?.all)}`);
const token = async () => encodeURIComponent(await BL.manageToken(appt().id));
const page = async () => (await (await R.handleManageGet(new Request(`https://x.example/book/manage?t=${await token()}`, { headers }), {})).json()).data;
const DAY = '2027-01-13T09:00';

// ═══ A. every email a customer gets about a booking ═══
{
  seed(); const yes = await book(DAY);
  fair('A1: the confirmation: its sender, subject, words, footer, links and calendar file are the live site’s', theirs(), (t) => t.includes('booked with Oakline Cuts') && t.includes('SUMMARY:Haircut') && t.includes('Oakline Cuts'));
  eq('A2: the calendar links on the page after booking, the same', [yes.status, typedIn(decodeURIComponent(JSON.stringify(yes.data))), /12 Elm St/.test(decodeURIComponent(yes.data.links.google))], [200, [], true]);
  await R.handleOwnerBookingMove(post({ slot: '2027-01-14T10:00', tell: true }), SITE_ROW, appt().id, OWNER, {}); await settled();
  fair('A3: moved by the owner', theirs());
  await send(R.handleManagePost, { t: await BL.manageToken(appt().id), action: 'move', slot: '2027-01-15T11:00' });
  fair('A4: moved by the customer', theirs());
  const c = await send(R.handleManagePost, { t: await BL.manageToken(appt().id), action: 'cancel' });
  fair('A5: canceled by the customer', theirs());
  eq('A6: …and what the page says of it', c.data.message, 'Your booking is canceled. Oakline Cuts has been told.');
  seed({ book: { auto_confirm: false } }); await book(DAY);
  fair('A7: a request that waits for the owner’s yes', theirs());
  await R.handleBookingConfirm(SITE_ROW, appt().id, OWNER, {}); await settled();
  fair('A8: the owner’s yes', theirs());
  await send(R.handleBookingCancel, { reason: 'We are closed that day.' }, SITE_ROW, appt().id, OWNER);
  fair('A9: canceled by the owner', theirs());
  seed(); await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: DAY, name: 'Pat Example', email: 'pat@example.com', tell: true }, SITE_ROW, OWNER);
  fair('A10: added by the owner', theirs());
  seed(); await book('2027-01-05T09:00'); mail = [];
  await withClock('2027-01-04T19:00:00Z', () => L.runBookingReminders(), { ticking: true }); await settled();
  fair('A11: the reminder', theirs(), (t) => t.includes('Reminder'));
  seed(); await RV.sendReviewAsk(SITE, 'pat@example.com', 'Pat Example');
  // a review ask is mail people can turn off, so its foot carries the postal address the law asks for: the one the business has now
  // (lib/mailing_address.ts, the same for every such email). Who asks is still the live site's name.
  const ask = (what, words) => { const m = theirs(); ok(what, m.length === 1 && /Oakline Cuts/.test(m[0].from) && !/Maple|010-?0999/.test(m[0].all) && m[0].all.includes(words), JSON.stringify([m[0]?.from, m[0]?.subject, typedIn(m[0]?.all)])); };
  ask('A12: the review ask', 'How was your experience with Oakline Cuts?');
  await RV.sendReviewAsk(SITE, 'pat@example.com', 'Pat Example', undefined, undefined, { reminder: true });
  ask('A13: …and its reminder', 'A quick reminder from Oakline Cuts');
}

// ═══ B. the customer's own page, and what doesn't change ═══
{
  seed(); await book(DAY); const replies = mail.filter((m) => [].concat(m.to).join().includes('pat@')).map((m) => m.reply_to), owners = mail.filter((m) => ![].concat(m.to).join().includes('pat@'));
  const v = await page();
  eq('B1: the page for changing a booking: the business’s name, the phone and the email to reach it by, its frame and its links', [v.business, v.reach?.tel, v.reach?.mail, v.brand?.name, typedIn(decodeURIComponent(JSON.stringify(v)))], ['Oakline Cuts', '(555) 010-0111', 'hello@oakline.example', 'Oakline Cuts', []]);
  const ics = await (await R.handleManageIcs(new Request(`https://x.example/book/manage/calendar.ics?t=${await token()}`, { headers }))).text();
  eq('B2: the calendar file behind “Apple and others”', [typedIn(ics), ics.replace(/\r\n[ \t]/g, '').includes('12 Elm St')], [[], true]);
  eq('B3: a reply still reaches the address in Business details as it is now, and the owner is still told', [replies.flat().map(String), owners.length], [['owner@maple.example'], 1]);

  seed({ live: null }); await book(DAY); let m = theirs();
  ok('B4: never published: what is typed is all there is', m.length === 1 && /Maple Hair Studio/.test(m[0].from) && m[0].all.includes('99 Harbor Way'), JSON.stringify(m).slice(0, 300));
  eq('B5: …on the page too', [(await page()).business, (await page()).reach.tel], ['Maple Hair Studio', '(555) 010-0999']);

  seed(); await book(DAY); mail = [];
  road = (p) => (p.startsWith('presence_publishes?') || p.startsWith('presence_snapshots?') ? answer({ message: 'busy' }, 500) : null);
  await R.handleBookingConfirm(SITE_ROW, appt().id, OWNER, {}); appt().status = 'pending'; await R.handleBookingConfirm(SITE_ROW, appt().id, OWNER, {}); await settled(); m = theirs();
  ok('B6: a live copy that can’t be read stops no email: it goes with what is typed', m.length >= 1 && /Maple Hair Studio/.test(m.at(-1).from), JSON.stringify(m).slice(0, 300));

  // the live site still says they come to the customer, so there is no address to give; the one typed is for later
  seed({ live: { ...LIVE, place: { ...PLACE, goes_to_customers: true } } }); await send(R.handleOwnerBookingCreate, { type_id: TYPE, slot: DAY, name: 'Pat Example', email: 'pat@example.com', tell: true }, SITE_ROW, OWNER);
  m = theirs();
  ok('B7: a business that goes to its customers on its live site gives no address in the calendar', m.length === 1 && !/LOCATION:/.test(m[0].all) && !typedIn(m[0].all).length, JSON.stringify(typedIn(m[0]?.all)));
  seed({ live: { ...LIVE, who: { ...LIVE.who, phone: '' }, place: { ...PLACE, phone: '(555) 010-0222' } } }); await book(DAY);
  eq('B8: the phone on the live site’s address counts before the business’s own, as on its pages', (await page()).reach.tel, '(555) 010-0222');
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
