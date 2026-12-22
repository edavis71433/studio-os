// ── Erase this person, when somebody else here has the same phone number (review of builder item 867, Dec 22 2026) ──
// A message or a booking left with a phone number and no email was the person's whose main number it was, whoever left
// it. Two people of one household, each with a record and that number: erasing one took the other's message, and their
// coming visit off their own record, without a word, for good. Now what is on somebody else's record stays, and on a
// number another person here is known by (on their record, or beside an email of theirs) only what hangs on the record
// that goes, or is signed with this person's own name, goes with them. The window says how much stays, and why. Asked
// again after a restore by the number alone, what somebody with a record signed still stays.
// The real routes run against the stand-in database. Every name and number is invented.
//   deno run --allow-read --allow-env tests/presence/erase_shared_number_test.mjs
import { pinClock } from './clock.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
const restoreClock = pinClock('2026-12-22T20:00:00Z');
const db = installFakePostgrest({ columns: true });
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const uuid = (c, n = 0) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SITE = uuid('a'), ANN = uuid('c', 1), BOB = uuid('c', 2), DEE = uuid('c', 3), DEE_OLD = uuid('c', 4), SON = uuid('c', 5);
const M = (n) => uuid('e', n), B = (n) => uuid('b', n);
const HOME = '(818) 555-0142', DEES = '(747) 555-0133';
const contact = (id, name, phone, over = {}) => ({ id, site_id: SITE, name, email: '', phone, phone2: '', company: '', merged_into: null, deleted_at: null, created_at: '2026-11-01T10:00:00Z', ...over });
const message = (id, name, phone, email = '') => ({ id, site_id: SITE, form_kind: 'contact', name, email, phone, message: 'Hello', fields: {}, status: 'new', created_at: '2026-12-01T10:00:00Z' });
const booking = (id, name, phone, on = null) => ({ id, site_id: SITE, contact_id: on, customer_name: name, customer_email: '', customer_phone: phone, type_name: 'Yard visit', status: 'confirmed', slot_start: '2026-12-30T18:00:00Z', slot_start_local: '2026-12-30T10:00', note: '', created_at: '2026-12-01T10:00:00Z' });
const SITEROW = { id: SITE, client_id: uuid('1'), status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example' };
const call = async (id, method, b) => {
  const res = await quiet(() => E.handleErasePerson(new Request(`http://stub.local/functions/v1/presence/sales/contacts/${id}/erase`, { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } }), method, SITEROW, OWNER, id, {}));
  return { status: res.status, body: await res.json() };
};
const look = async (id) => (await call(id, 'GET')).body.data || {};
const erase = (id) => call(id, 'POST', { confirm: 'erase' });
const ids = (t) => (db.tables[t] || []).map((r) => String(r.id)).sort();
const left = () => ({ people: ids('presence_contacts'), messages: ids('presence_form_submissions'), visits: ids('presence_appointments') });
const world = (over = {}) => ({ presence_contacts: [], presence_form_submissions: [], presence_appointments: [], ...over });

// ═══ A. a household: two records, one number ═══
const bells = () => world({
  presence_contacts: [contact(ANN, 'Ann Bell', HOME), contact(BOB, 'Bob Bell', '818-555-0142')],
  presence_form_submissions: [message(M(1), 'Ann Bell', '818.555.0142'), message(M(2), 'Bob Bell', HOME), message(M(3), '', HOME)],
  presence_appointments: [booking(B(1), 'Bob Bell', HOME, BOB), booking(B(2), 'Ann', HOME, ANN), booking(B(3), ' ann bell ', HOME)],
});
{
  db.reset(bells());
  const w = await look(ANN);
  ok('A1: the window counts what is hers: the message she signed, the visit on her record and the one in her name', w.goes?.includes('1 message they sent, with its files') && w.goes?.includes('2 bookings'), JSON.stringify(w.goes));
  const line = '3 messages and bookings left with (818) 555-0142 and no email stay: someone else here has that number too';
  ok('A2: and says that the rest stays, and why', w.stays?.includes(line) && w.kept?.includes(line), JSON.stringify(w.stays));
  const r = await erase(ANN);
  eq('A3: Ann goes with what is hers', [r.status, r.body.data?.counts?.enquiries, r.body.data?.counts?.bookings], [200, 1, 2]);
  eq('A4: Bob, his message, his coming visit and the one nobody signed stay', left(), { people: [BOB], messages: [M(2), M(3)], visits: [B(1)] });
  const b = await look(BOB);
  ok('A5: with nobody else on the number, all that was left with it is Bob’s', b.goes?.includes('2 messages they sent, with their files') && b.goes?.includes('1 booking') && !(b.stays || []).length, JSON.stringify([b.goes, b.stays]));
  await erase(BOB);
  eq('A6: and goes with him', left(), { people: [], messages: [], visits: [] });
}

// ═══ B. somebody else is known by an email beside the same number ═══
{
  db.reset(world({
    presence_contacts: [contact(DEE, 'Dee Park', DEES)],
    presence_form_submissions: [message(M(4), 'Dee Park', DEES), message(M(5), 'Cy', DEES), message(M(6), 'Cy Park', DEES, 'cy@example.com')],
  }));
  const w = await look(DEE);
  ok('B1: what isn’t signed with her name stays, and the window says so', w.goes?.includes('1 message they sent, with its files') && w.stays?.includes('1 message or booking left with (747) 555-0133 and no email stays: someone else here has that number too'), JSON.stringify([w.goes, w.stays]));
  await erase(DEE);
  eq('B2: Cy’s two messages are still there', left().messages, [M(5), M(6)]);
}

// ═══ C. a visit on somebody else’s record, booked with this person’s number ═══
{
  db.reset(world({
    presence_contacts: [contact(DEE, 'Dee Park', DEES), contact(SON, 'Lou Park', '(626) 555-0107')],
    presence_form_submissions: [message(M(10), '', DEES)],
    presence_appointments: [booking(B(4), 'Lou Park', DEES, SON), booking(B(5), 'Dee Park', DEES)],
  }));
  const w = await look(DEE);
  ok('C1: it is on his record, so it stays, and with it what nobody signed; the window says so', w.goes?.includes('1 booking') && w.stays?.some((x) => x.startsWith('2 messages and bookings left with (747) 555-0133')), JSON.stringify([w.goes, w.stays]));
  await erase(DEE);
  eq('C2: and it does', left(), { people: [SON], messages: [M(10)], visits: [B(4)] });
}

// ═══ D. nobody else has the number ═══
{
  db.reset(world({
    presence_contacts: [
      contact(DEE, 'Dee Park', DEES, { email: 'dee@example.com' }), contact(DEE_OLD, 'D. Park', DEES, { email: 'Dee@example.com', deleted_at: '2026-10-01T00:00:00Z' }),   // one person, two records
      contact(ANN, 'Ann Bell', '(213) 555-0133'),   // the same last four digits, another number
    ],
    presence_form_submissions: [message(M(7), 'Dee', DEES), message(M(11), '', DEES), message(M(8), 'D. Park', DEES, 'dee@example.com'), message(M(9), 'Ann Bell', '(213) 555-0133')],
  }));
  const w = await look(DEE);
  ok('D1: what was left with it goes, signed with part of her name or not at all, as before', w.goes?.includes('3 messages they sent, with their files') && !(w.stays || []).length, JSON.stringify([w.goes, w.stays]));
  await call(DEE, 'POST', { confirm: 'dee@example.com' });
  eq('D2: a deleted record of their own is not somebody else, nor is a number that only ends the same', left(), { people: [ANN], messages: [M(9)], visits: [] });
}

// ═══ H. somebody else signed with the number, and has no record: a visit the owner adds by hand with a number and no email makes none ═══
{
  db.reset(world({
    presence_contacts: [contact(ANN, 'Ann Bell', HOME, { email: 'ann@example.com' })],
    presence_form_submissions: [message(M(1), 'Ann Bell', HOME), message(M(2), 'Bob Bell', HOME), message(M(3), '', HOME)],
    presence_appointments: [booking(B(1), 'Bob Bell', HOME)],
  }));
  const w = await look(ANN);
  ok('H1: what Bob signed stays, and what nobody signed; the window says so', w.goes?.includes('1 message they sent, with its files') && !w.goes?.some((x) => /booking/.test(x)) && w.stays?.some((x) => x.startsWith('3 messages and bookings left with (818) 555-0142')), JSON.stringify([w.goes, w.stays]));
  await call(ANN, 'POST', { confirm: 'ann@example.com' });
  eq('H2: and his coming visit is still there', left(), { people: [], messages: [M(2), M(3)], visits: [B(1)] });
}

// ═══ E. a second number counts too, and a read that fails is never “nobody” ═══
{
  db.reset(world({
    presence_contacts: [contact(ANN, 'Ann Bell', HOME), contact(BOB, 'Bob Bell', '(626) 555-0107', { phone2: '+1 818 555 0142' })],
    presence_form_submissions: [message(M(1), 'Ann Bell', HOME), message(M(2), 'Bob', HOME)],
  }));
  const w = await look(ANN);
  ok('E1: somebody else has it as their second number: Bob’s message stays', w.goes?.includes('1 message they sent, with its files') && (w.stays || []).length === 1, JSON.stringify([w.goes, w.stays]));
  const before = JSON.stringify(left());
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => (/presence_contacts\?.*[&?]or=/.test(String(url)) ? Promise.resolve(new Response('{"message":"boom"}', { status: 500 })) : real(url, init));
  const r = await erase(ANN);
  globalThis.fetch = real;
  eq('E2: who else has it couldn’t be read: nothing is erased, and it says so', [r.status, r.body.error, JSON.stringify(left()) === before], [502, 'read_failed', true]);
}

// ═══ F. the same name twice, with one number ═══
{
  db.reset(world({
    presence_contacts: [contact(DEE, 'Dee Park', DEES, { email: 'dee@example.com' }), contact(SON, 'Dee Park', DEES, { email: 'dee.junior@example.com' })],
    presence_form_submissions: [message(M(7), 'Dee Park', DEES), message(M(8), 'Dee Park', DEES, 'dee@example.com')],
  }));
  const w = await look(DEE);
  ok('F1: which of the two signed it isn’t known, so it stays, and the window says so', w.goes?.includes('1 message they sent, with its files') && (w.stays || []).length === 1, JSON.stringify([w.goes, w.stays]));
  await call(DEE, 'POST', { confirm: 'dee@example.com' });
  eq('F2: and it does', left().messages, [M(7)]);
}

// ═══ G. Erase again after a restore, found by the number alone ═══
{
  db.reset(world({
    presence_contacts: [contact(BOB, 'Bob Bell', '(626) 555-0107', { phone2: HOME }), contact(SON, 'Lou Park', '(213) 555-0133')],
    presence_form_submissions: [message(M(1), 'Ann Bell', HOME), message(M(2), 'Bob Bell', HOME), message(M(3), '', HOME)],
    presence_appointments: [booking(B(1), 'Ann Bell', HOME, SON)],
  }));
  const p = await quiet(() => E.erasePlanFor(SITE, { phone: '8185550142' }));
  eq('G1: what was left with it goes, but not what somebody with a record signed, or has on it', [(p.enquiries || []).map((x) => x.id), (p.bookings || []).map((x) => x.id || x)], [[M(1), M(3)], []]);
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
