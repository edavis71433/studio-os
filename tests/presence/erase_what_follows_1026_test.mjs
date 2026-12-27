// ── What the readers of the erase and of the look-up by phone left open (builder item 1026, Dec 26 2026) ──
// A. her own record, deleted before she wrote again, counted as somebody else with her number: nothing of hers went
// B. more than 500 messages or visits that stay on one number: the erase went round and round, erased nothing and never ended
// C. a number written with an extension, with "(cell)" after it, in pairs or two in one box was not found, and "Nothing is
//    kept" was said of it
// D. a visit or a review on somebody else's record that carries her address went with her, whoever signed it
// E. with no record, two people who left one number were shown as one, and nothing said who signed
// F. a record merged twice stayed behind, hidden, with its name and number
// G. more bookings than one web address can name: they go a hundred at a time
// H. after a restore, somebody who had come back as a customer since wasn't found by Erase again
// The real routes run against the stand-in database. Every name and number is invented.
//   deno run --allow-read --allow-env tests/presence/erase_what_follows_1026_test.mjs
import { pinClock } from './clock.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
const restoreClock = pinClock('2026-12-26T20:00:00Z');
const db = installFakePostgrest({ columns: true, maxRows: 1000 });
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');
const { eraseMarks, markOf } = await import('../../supabase/functions/presence/lib/person_copy.ts');
const unzip = (b) => {   // stored, not packed (lib/zip_csv.ts): each file's name and length stand in front of its bytes
  const out = {}, v = new DataView(b.buffer), t = new TextDecoder();
  for (let i = 0; i + 30 < b.length && v.getUint32(i, true) === 0x04034b50;) { const size = v.getUint32(i + 18, true), nl = v.getUint16(i + 26, true), at = i + 30 + nl + v.getUint16(i + 28, true); out[t.decode(b.slice(i + 30, i + 30 + nl))] = t.decode(b.slice(at, at + size)); i = at + size; }
  return out;
};
const { linkKey } = await import('../../supabase/functions/_shared/link_keys.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const uuid = (c, n = 0) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SITE = uuid('a'), ANN = uuid('c', 1), ANN_GONE = uuid('c', 2), BOB = uuid('c', 3), BOB_GONE = uuid('c', 4), DEE = uuid('c', 5), OLD = uuid('c', 6), OLDER = uuid('c', 7);
const M = (n) => uuid('e', n), B = (n) => uuid('b', n), R = (n) => uuid('d', n);
const HOME = '(818) 555-0142', DEES = '(747) 555-0133';
const contact = (id, name, phone, over = {}) => ({ id, site_id: SITE, name, email: '', phone, phone2: '', company: '', merged_into: null, deleted_at: null, created_at: '2026-11-01T10:00:00Z', ...over });
const message = (id, name, phone, over = {}) => ({ id, site_id: SITE, form_kind: 'contact', name, email: '', phone, message: 'Hello', fields: {}, status: 'new', created_at: '2026-12-01T10:00:00Z', ...over });
const booking = (id, name, phone, over = {}) => ({ id, site_id: SITE, contact_id: null, customer_name: name, customer_email: '', customer_phone: phone, type_name: 'Yard visit', status: 'confirmed', slot_start: '2026-12-30T18:00:00Z', slot_start_local: '2026-12-30T10:00', note: '', created_at: '2026-12-01T10:00:00Z', ...over });
const review = (id, name, over = {}) => ({ id, site_id: SITE, contact_id: null, reviewer_name: name, reviewer_email: '', rating: 5, body: 'Lovely', status: 'pending', created_at: '2026-12-01T10:00:00Z', ...over });
const world = (over = {}) => ({ presence_identity: [{ site_id: SITE, business_name: 'Greenway Yards' }], presence_contacts: [], presence_form_submissions: [], presence_appointments: [], presence_reviews: [], ...over });
const SITEROW = { id: SITE, client_id: uuid('1'), status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example' };
const req = (path, method = 'POST', b) => new Request(`http://stub.local/functions/v1/presence${path}`, { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } });
const answer = async (res) => ({ status: res.status, body: await res.json() });
const stopped = (e) => { if (e.name !== 'ReadFailed') throw e; return new Response(JSON.stringify({ error: 'read_failed', message: e.say }), { status: 502 }); };
const find = async (b) => answer(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', b), SITEROW, OWNER, {}).catch(stopped)));
const erase = async (b) => answer(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', b), 'POST', SITEROW, OWNER, {}).catch(stopped)));
const again = async (id, b) => answer(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${id}/again`, b ? 'POST' : 'GET', b), b ? 'POST' : 'GET', SITEROW, OWNER, id, {}).catch(stopped)));
const copied = async (b) => { const res = await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', b), 'POST', SITEROW, OWNER, {}).catch(stopped)); return res.status === 200 ? unzip(new Uint8Array(await res.arrayBuffer())) : {}; };
const look = async (b) => (await find(b)).body.data || {};
/** The line of the erase just made, dated by the clock as the database does it. */
const line = () => { const l = db.tables.presence_erasures.at(-1); l.erased_at = '2026-12-26T20:00:00Z'; return l.id; };
const ids = (t) => (db.tables[t] || []).map((r) => String(r.id)).sort();
const left = () => ({ people: ids('presence_contacts'), messages: ids('presence_form_submissions'), visits: ids('presence_appointments') });

// ═══ A. her own record, deleted before she wrote again ═══
// lib/lead_contact.ts finds somebody who left only a number by its digits and their name; a deleted record isn't found, so she gets a second one
const twice = (over = {}) => world({
  presence_contacts: [contact(ANN_GONE, 'Ann Bell', '818-555-0142', { created_at: '2026-10-01T10:00:00Z', deleted_at: '2026-12-05T10:00:00Z', ...over }), contact(ANN, 'ann bell', HOME)],
  presence_form_submissions: [message(M(1), 'Ann Bell', HOME), message(M(2), '', '818.555.0142')],
});
{
  db.reset(twice());
  const d = await look({ contact: ANN });
  ok('A1: both her messages are in the list, and nobody else is said to have the number', (d.goes || []).includes('2 messages they sent, with their files') && !(d.stays || []).length, JSON.stringify([d.goes, d.stays]));
  ok('A2: the record she had before is named with it', (d.goes || []).includes('Also Ann Bell, already deleted'), JSON.stringify(d.goes));
  eq('A3: looked up by the number she is one person', [(await look({ phone: HOME })).name, (await look({ phone: HOME })).several], ['ann bell', undefined]);
  const r = await erase({ phone: HOME, confirm: 'erase' });
  eq('A4: and all of it goes', [r.status, left()], [200, { people: [], messages: [], visits: [] }]);
}
{
  // the other way round: the deleted one picked from a list, the live one is hers too
  db.reset(twice());
  await erase({ contact: ANN_GONE, confirm: 'erase' });
  eq('A5: from the deleted record it is the same', left(), { people: [], messages: [], visits: [] });
}
{
  const w = twice(); w.presence_contacts.push(contact(BOB_GONE, 'Bob Bell', HOME, { deleted_at: '2026-12-06T10:00:00Z' })); w.presence_form_submissions.push(message(M(3), 'Bob Bell', HOME));
  db.reset(w);
  const d = await look({ contact: ANN });
  ok('A6: somebody else’s deleted record is still somebody else: what isn’t signed with her name stays', (d.goes || []).includes('1 message they sent, with its files') && (d.stays || []).includes('2 messages and bookings left with (818) 555-0142 and no email stay: someone else here has that number too'), JSON.stringify([d.goes, d.stays]));
  await erase({ contact: ANN, confirm: 'erase' });
  eq('A7: and Bob’s record with it', left(), { people: [BOB_GONE], messages: [M(2), M(3)], visits: [] });
}
{
  db.reset(twice({ email: 'ann.b@example.com' }));
  const d = await look({ contact: ANN });
  ok('A8: a deleted record with an address of its own is nobody we know to be her: it stays, and with it what the number left', !(d.goes || []).some((x) => x.startsWith('Also ')) && (d.stays || []).length === 1, JSON.stringify([d.goes, d.stays]));
}

{
  const w = twice(); w.presence_contacts.push(contact(uuid('c', 8), 'Ann Bell', HOME, { created_at: '2026-11-20T10:00:00Z' }));
  db.reset(w);
  eq('A9: two living people of one name on the number: a deleted record of that name is nobody’s for certain, so it is a third to pick', ((await look({ phone: HOME })).several || []).length, 3);
  const d = await look({ contact: ANN });
  ok('A10: and it stays when one of the two is erased', !(d.goes || []).some((x) => x.startsWith('Also ')) && (d.stays || []).length === 1, JSON.stringify([d.goes, d.stays]));
  await erase({ contact: ANN, confirm: 'erase' });
  eq('A11: with the other one', ids('presence_contacts'), [ANN_GONE, uuid('c', 8)]);
}
{
  // she has an email now, and the record from before has none
  const w = twice(); w.presence_contacts[1].email = 'ann.b@example.com';
  db.reset(w);
  const d = await look({ email: 'ann.b@example.com' });
  ok('A12: found by her email, the record she had before is named with it', (d.goes || []).includes('Also Ann Bell, already deleted'), JSON.stringify(d.goes));
  const words = await copied({ email: 'ann.b@example.com' });
  ok('A13: and is in her copy, as the look-up says', JSON.parse(words['everything.json']).older_records.some((x) => x.id === ANN_GONE), words['everything.json'].slice(0, 300));
  // a number that only ends the same is not hers, whoever has the name
  const v = twice({ phone: '(213) 555-0142' }); v.presence_contacts[1].phone = '555-0142';
  db.reset(v);
  ok('A14: a deleted record with another area code is not taken for hers', !((await look({ contact: ANN })).goes || []).some((x) => x.startsWith('Also ')));
}

// ═══ B. more than one page of rows that stay ═══
{
  const w = world({ presence_contacts: [contact(ANN, 'Ann Bell', HOME), contact(BOB, 'Bob Bell', HOME)], presence_form_submissions: [message(M(9999), 'Ann Bell', HOME)] });
  for (let i = 1; i <= 1040; i++) w.presence_form_submissions.push(message(M(i), 'Bob Bell', HOME));
  for (let i = 1; i <= 520; i++) w.presence_appointments.push(booking(B(i), 'Walk-in', HOME));
  db.reset(w);
  const d = await look({ contact: ANN });
  ok('B1: what stays is counted whole, past one page', (d.goes || []).includes('1 message they sent, with its files') && (d.stays || []).includes('1560 messages and bookings left with (818) 555-0142 and no email stay: someone else here has that number too'), JSON.stringify([d.goes, d.stays]));
  const r = await erase({ contact: ANN, confirm: 'erase' });
  eq('B2: the erase ends, with her gone and the rest there', [r.status, r.body.data?.erased, ids('presence_contacts'), ids('presence_form_submissions').length, ids('presence_form_submissions').includes(M(9999)), ids('presence_appointments').length], [200, true, [BOB], 1040, false, 520]);
}
{
  // a page that fails on the way is never the end of the list
  const w = world({ presence_contacts: [contact(ANN, 'Ann Bell', HOME)] });
  for (let i = 1; i <= 1010; i++) w.presence_form_submissions.push(message(M(i), '', HOME));
  db.reset(w);
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => (/presence_form_submissions\?.*offset=1000/.test(String(url)) ? Promise.resolve(new Response('{"message":"boom"}', { status: 500 })) : real(url, init));
  const r = await erase({ contact: ANN, confirm: 'erase' });
  globalThis.fetch = real;
  eq('B3: a second page that can’t be read stops it before anything goes', [r.status, ids('presence_form_submissions').length, ids('presence_contacts')], [502, 1010, [ANN]]);
}
{
  // the look-up reads to the end too: somebody who left the number late on a long list is one of those who have it
  const w = world({ presence_contacts: [contact(ANN, 'Ann Bell', HOME)] });
  for (let i = 1; i <= 1040; i++) w.presence_form_submissions.push(message(M(i), '', HOME));
  w.presence_form_submissions.push(message(M(9999), 'Bob Bell', HOME, { email: 'bob@example.com' }));
  db.reset(w);
  eq('B4: a second person past the first page is listed', ((await look({ phone: HOME })).several || []).map((x) => x.label), ['Ann Bell', 'bob@example.com']);
}

// ═══ C. a number, however it was written ═══
{
  const w = world({
    presence_contacts: [contact(ANN, 'Ann Bell', '(818) 555-0142 ext. 5')],
    presence_form_submissions: [message(M(1), '', '(818) 555-0142 (cell)'), message(M(2), '', '818 555 01 42'), message(M(3), '', '+1 818-555-0142 x12'), message(M(4), '', '747-555-0133 or 818-555-0142'), message(M(5), '', '(213) 555-0142')],
    presence_appointments: [booking(B(1), '', '818/555-0142 ask for Ann')],
  });
  db.reset(w);
  const d = await look({ phone: HOME });
  eq('C1: she is found by the number, though her record has an extension after it', [d.name, d.nothing], ['Ann Bell', false]);
  ok('C2: with everything left with it, whatever stands around it', (d.goes || []).includes('4 messages they sent, with their files') && (d.goes || []).includes('1 booking'), JSON.stringify(d.goes));
  eq('C3: and by the number as she writes it herself', (await look({ phone: '(818) 555-0142 ext. 5' })).name, 'Ann Bell');
  eq('C4: a box that holds two numbers is found by the other one too', (await look({ phone: DEES })).nothing, false);
  await erase({ phone: HOME, confirm: 'erase' });
  eq('C5: the erase takes them, and not the number that only ends the same', left(), { people: [], messages: [M(5)], visits: [] });
}
{
  // the fingerprint of a number with an extension, as an erase made it before this: a restore is still recognised
  const key = linkKey('erase_mark');
  const was = markOf(key, SITE, 'p:1855501425');   // the last ten of every digit typed, the extension's too
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '(818) 555-0142 ext. 5')], presence_erasures: [{ id: uuid('f', 1), site_id: SITE, erased_at: '2026-12-20T10:00:00Z', erased_by: 'x', counts: { record: 1 }, marks: [was], again_of: null }] }));
  const r = await again(uuid('f', 1));
  eq('C6: an erase from before finds them again after a restore', [r.status, (r.body.data?.people || []).map((x) => x.id)], [200, [`c:${ANN}`]]);
  eq('C7: and one made now is marked by the number itself', eraseMarks(SITE, [], '(818) 555-0142 ext. 5'), [markOf(key, SITE, 'p:8185550142')]);
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', 'Cell 1: (818) 555-0142')] }));
  eq('C8: one with a label and a digit in front of it is found too', (await look({ phone: '818-555-0142' })).name, 'Ann Bell');
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '818-555-0142 \u2022 cell 818-555-0199')] }));
  eq('C9: and by the second of two numbers with a dot between them', (await look({ phone: '818-555-0199' })).name, 'Ann Bell');
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '+61\u00b7412\u00b7345\u00b7678')] }));
  eq('C10: and by one from abroad with dots between its parts', (await look({ phone: '+61 412 345 678' })).name, 'Ann Bell');
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '#2 818-555-0142 (cell)')] }));
  eq('C11: and in a box where no part reads as a number', (await look({ phone: '818-555-0142' })).name, 'Ann Bell');
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '#2 818-555-0142 ext 55')] }));
  eq('C11b: with an extension behind it too', [(await look({ phone: '818-555-0142' })).name, (await look({ phone: '855-501-4255' })).nothing], ['Ann Bell', true]);
  // an area code with a dot after it: the seven digits behind it alone are other people's too
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '818 \u2022 555-0142')], presence_form_submissions: [message(M(1), 'Bob Bell', '747 \u2022 555-0142'), message(M(2), 'Dee Bell', '555-0142')] }));
  eq('C12: an area code with a dot after it is part of the number', (await look({ phone: '818-555-0142' })).name, 'Ann Bell');
  db.reset(world({ presence_contacts: [contact(BOB, 'Bob Bell', '747 \u2022 555-0142')], presence_form_submissions: [message(M(1), '', '555-0142')] }));
  eq('C13: and somebody with another area code, or none, is never found by it', (await look({ phone: '818 \u2022 555-0142' })).nothing, true);
  // the same whatever mark stands there: a slash, a colon, a comma, a bar, a line of its own
  const reach = [];
  for (const mark of [' / ', '/ ', ': ', ', ', '; ', ' | ', '\n']) {
    db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', `818${mark}555-0142`)], presence_form_submissions: [message(M(1), 'Bob Bell', `747${mark}555-0142`), message(M(2), 'Dee Bell', '555-0142')] }));
    reach.push([JSON.stringify(mark), (await look({ phone: '818-555-0142' })).name]);
    db.reset(world({ presence_contacts: [contact(BOB, 'Bob Bell', `747${mark}555-0142`)], presence_form_submissions: [message(M(1), '', '555-0142')] }));
    reach.push([JSON.stringify(mark), (await look({ phone: `818${mark}555-0142` })).nothing]);
  }
  eq('C14: the same with any other mark after the area code', reach.filter(([, x]) => x !== 'Ann Bell' && x !== true).map((x) => x.join(' ')), []);
  db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', '818-555-0142 x212, 555-0199')] }));
  eq('C15: but an extension is no area code for the number after it', (await look({ phone: '555-0199' })).name, 'Ann Bell');
  const abroad = [];
  for (const [box, number] of [['Suite 500 \u2022 020 7946 0958 (cell)', '020 7946 0958'], ['+61 412 345 678, 555-0199', '+61 412 345 678'], ['+61 412 345 678, 555-0199', '555-0199'], ['818 / 555 / 0142 (cell)', '818-555-0142']]) {
    db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', box)] }));
    if ((await look({ phone: number })).name !== 'Ann Bell') abroad.push(`${number} in ${box}`);
  }
  eq('C16: and the end of a number from abroad is none either', abroad, []);
  const both = [];
  for (const box of ['818-555-0142 (cell) 747-555-0133 (home)', '818-555-0142, line 2 747-555-0133', '818 / 555-0142\n747 / 555-0133']) for (const number of ['818-555-0142', '747-555-0133']) {
    db.reset(world({ presence_contacts: [contact(ANN, 'Ann Bell', box)] }));
    if ((await look({ phone: number })).name !== 'Ann Bell') both.push(`${number} in ${JSON.stringify(box)}`);
  }
  eq('C17: two numbers in one box, whatever stands between them', both, []);
  const front = [];
  for (const typed of ['1818 / 555-0142', '+1818 / 555-0142', '#12 818 \u2022 555-0142', '2026 818: 555-0142']) {
    db.reset(world({ presence_form_submissions: [message(M(1), 'Dee Bell', '555-0142')] }));
    if (!(await look({ phone: typed })).nothing) front.push(typed);
  }
  eq('C18: digits in front of the area code don\'t cut it off', front, []);
}

// ═══ D. on somebody else's record, with an address of hers ═══
{
  const w = world({
    presence_contacts: [contact(ANN, 'Ann Bell', '', { email: 'home@example.com' }), contact(BOB, 'Bob Bell', '', { email: 'bob@example.com' })],
    presence_appointments: [booking(B(1), 'Bob Bell', '', { contact_id: BOB, customer_email: 'home@example.com' }), booking(B(2), 'Ann Bell', '', { contact_id: ANN, customer_email: 'home@example.com' }), booking(B(3), 'Ann Bell', '', { customer_email: 'Home@example.com' })],
    presence_reviews: [review(R(1), 'Bob', { contact_id: BOB, reviewer_email: 'home@example.com' })],
  });
  db.reset(w);
  const d = await look({ email: 'home@example.com' });
  ok('D1: what is on Bob’s record isn’t in the list of what goes, and is named under what stays', (d.goes || []).includes('2 bookings') && !(d.goes || []).some((x) => /review/.test(x)) && (d.stays || []).includes('1 booking and 1 review left with an address of theirs are on the record of Bob Bell, bob@example.com, and stay there'), JSON.stringify([d.goes, d.stays]));
  const r = await erase({ email: 'home@example.com', confirm: 'home@example.com' });
  eq('D2: and the erase leaves it', [r.status, ids('presence_contacts'), ids('presence_appointments'), ids('presence_reviews')], [200, [BOB], [B(1)], [R(1)]]);
}
{
  // a company's record that let her address in (sales item 202) has the visits she booked herself: those are hers
  const ACME = BOB, DAD = uuid('c', 9), PARK = uuid('c', 10);
  const w = world({
    presence_contacts: [contact(ANN, 'Ann Bell', '', { email: 'home@example.com' }), contact(ACME, 'Acme Office', '', { email: 'office@acme.example' }), contact(DAD, 'Ann Bell', '', { email: 'annie@example.com' }), contact(PARK, 'Ann Park', '', { email: 'park@example.com' })],
    presence_appointments: [booking(B(1), 'Ann Bell', '', { contact_id: ACME, customer_email: 'home@example.com' }), booking(B(2), 'Ann', '', { contact_id: ACME, customer_email: 'home@example.com' }), booking(B(3), 'Lou Vance', '', { contact_id: ACME, customer_email: 'home@example.com' }), booking(B(4), '', '', { contact_id: ACME, customer_email: 'home@example.com' }), booking(B(5), 'Ann Bell', '', { contact_id: DAD, customer_email: 'home@example.com' }), booking(B(6), 'Ann', '', { contact_id: PARK, customer_email: 'home@example.com' })],
    presence_reviews: [review(R(1), 'Ann Bell', { contact_id: ACME, reviewer_email: 'home@example.com' })],
  });
  db.reset(w);
  const d = await look({ email: 'home@example.com' });
  ok('D3: what she signed herself goes, on whoever’s record it is', (d.goes || []).includes('2 bookings') && (d.goes || []).includes('1 review'), JSON.stringify(d.goes));
  eq('D4: what somebody else signed, what nobody signed, and what is on the record of another person the name fits stay, each record named', d.stays, ['2 bookings left with an address of theirs are on the record of Acme Office, office@acme.example, and stay there',
    '1 booking left with an address of theirs is on the record of Ann Bell, annie@example.com, and stays there', '1 booking left with an address of theirs is on the record of Ann Park, park@example.com, and stays there']);
  const words = await copied({ email: 'home@example.com' });
  ok('D5: her copy has what goes, and says that something was left out', words['bookings.csv'].trim().split('\r\n').length === 3 && words['READ-ME.txt'].includes('A booking or review with an address of theirs that is on another record here is left out: it may be someone else’s.'), words['READ-ME.txt']);
  await erase({ email: 'home@example.com', confirm: 'home@example.com' });
  eq('D6: and the erase does the same', [ids('presence_contacts'), ids('presence_appointments'), ids('presence_reviews')], [[ACME, DAD, PARK].sort(), [B(3), B(4), B(5), B(6)], []]);
}
{
  // an address with no record of its own: whose visit it is, is all there is to say
  const w = () => world({ presence_contacts: [contact(BOB, 'Bob Bell', '', { email: 'bob@example.com' })], presence_appointments: [booking(B(1), 'Bob Bell', '', { contact_id: BOB, customer_email: 'home@example.com' })] });
  db.reset(w());
  const d = await look({ email: 'home@example.com' });
  eq('D7: an address with no record: nothing of its own is here, and the visit on Bob’s record is named', [d.nothing, d.goes, d.stays], [true, [], ['1 booking left with an address of theirs is on the record of Bob Bell, bob@example.com, and stays there']]);
  const r = await erase({ email: 'home@example.com', confirm: 'home@example.com' });
  eq('D8: an erase of that address takes nothing', [r.status, left()], [404, { people: [BOB], messages: [], visits: [B(1)] }]);
  // the look-up named the visit, and the erase and the download of the same address said "Nothing is kept about that address here."
  const c = await answer(await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', { email: 'home@example.com' }), 'POST', SITEROW, OWNER, {}).catch(stopped)));
  const said = 'Nothing is kept about that address here by itself. 1 booking left with an address of theirs is on the record of Bob Bell, bob@example.com, and stays there.';
  eq('D8b: …and says what stays and where, as the look-up does; so does the download', [r.body.message, c.status, c.body.message], [said, 404, said]);
  const v = w(); v.presence_contacts = [];
  db.reset(v);
  eq('D9: with that record gone, the visit is the address’s own again', (await look({ email: 'home@example.com' })).goes?.includes('1 booking'), true);
}
// Settings says it too, in the line under the box: tests/e2e/person-data-794.spec.ts looks up old@example.com

// ═══ E. nobody has a record with the number: who signed is said ═══
{
  db.reset(world({ presence_form_submissions: [message(M(1), 'Ann Bell', HOME), message(M(2), 'Bob Bell', HOME), message(M(3), ' ann bell', HOME)] }));
  const d = await look({ phone: HOME });
  ok('E1: two names on one number: both are said, and that it may be two people', (d.goes || []).includes('Signed Ann Bell and Bob Bell. If they are two people, both are in this'), JSON.stringify(d.goes));
  db.reset(world({ presence_form_submissions: [message(M(1), 'Ann', HOME)], presence_appointments: [booking(B(1), 'Ann Bell', HOME)] }));
  ok('E2: a first name and the whole of it are one person', ((await look({ phone: HOME })).goes || []).includes('Signed Ann and Ann Bell'), JSON.stringify((await look({ phone: HOME })).goes));
  db.reset(world({ presence_form_submissions: ['Ann', 'Bob', 'Cy', 'Dee', 'Eve', 'Flo', 'Gus'].map((n, i) => message(M(i + 1), n, HOME)) }));
  ok('E3: a long row of names is cut short, and says how many more', ((await look({ phone: HOME })).goes || []).includes('Signed Ann, Bob, Cy, Dee, Eve and 2 more. If they are different people, all of them are in this'), JSON.stringify((await look({ phone: HOME })).goes));
  db.reset(world({ presence_form_submissions: [message(M(1), '', HOME)] }));
  ok('E4: with no name on it, nothing is said', !((await look({ phone: HOME })).goes || []).some((x) => x.startsWith('Signed')));
  // after a restore, by the number alone: the offer to tick says it too
  db.reset(world({ presence_form_submissions: [message(M(1), '', HOME)] }));
  await erase({ phone: HOME, confirm: 'erase' });
  db.tables.presence_form_submissions.push(message(M(1), '', HOME), message(M(2), 'Cy Park', HOME), message(M(3), 'Bob Bell', HOME));
  const a = await again(line());
  eq('E5: Erase again names who signed what the number brings back', (a.body.data?.people || []).map((x) => x.who), ['Someone who left the phone number ending 0142, signed Cy Park and Bob Bell']);
}

// ═══ F. a record merged into one that was merged into another ═══
const chain = () => world({
  presence_contacts: [contact(DEE, 'Dee Park', DEES, { email: 'dee@example.com' }),
    contact(OLD, 'D. Park', '(626) 555-0107', { merged_into: DEE, deleted_at: '2026-11-20T10:00:00Z' }),
    contact(OLDER, 'Dee P', '(213) 555-0119', { email: 'dee.old@example.com', merged_into: OLD, deleted_at: '2026-11-10T10:00:00Z' })],
  presence_form_submissions: [message(M(1), 'Dee P', '(213) 555-0119')],
});
{
  db.reset(chain());
  const d = await look({ contact: DEE });
  ok('F1: both are counted, and what was left with the oldest one’s number', (d.goes || []).includes('2 older records of theirs merged into this one') && (d.goes || []).includes('1 message they sent, with its files'), JSON.stringify(d.goes));
  eq('F2: looked up by the oldest one’s number, or its address, she is who it leads to', [(await look({ phone: '213 555 0119' })).email, (await look({ email: 'dee.old@example.com' })).email], ['dee@example.com', 'dee@example.com']);
  const from = db.log.length;
  await erase({ contact: DEE, confirm: 'dee@example.com' });
  eq('F3: nothing of the three is left', left(), { people: [], messages: [], visits: [] });
  // the farthest first: one that stops part way can still find the rest by what they were merged into
  eq('F4: the farthest goes first', db.log.slice(from).filter((x) => x.method === 'DELETE' && x.url.includes('/presence_contacts?')).map((x) => (/[?&]id=eq\.([0-9a-f-]{36})/.exec(x.url) || [])[1]), [OLDER, OLD, DEE]);
}

{
  // two records that name each other: nothing goes round for ever
  const w = chain(); w.presence_contacts[0].merged_into = OLDER;
  db.reset(w);
  const d = await look({ contact: DEE }), r = await erase({ contact: DEE, confirm: d.confirm_with === 'email' ? d.email : 'erase' });
  eq('F5: records merged in a ring end too', [r.status, ids('presence_contacts')], [200, []]);
}

// ═══ H. a restore brings the old rows back, and she has come back as a customer since ═══
{
  const was = [message(M(1), 'Ann Bell', HOME)], since = () => { db.tables.presence_contacts.push(contact(uuid('c', 8), 'Ann Bell', HOME, { created_at: '2026-12-27T10:00:00Z' })); db.tables.presence_form_submissions.push(message(M(9), 'Ann Bell', HOME, { created_at: '2026-12-27T10:00:00Z' })); };
  db.reset(world({ presence_form_submissions: [...was] }));
  await erase({ phone: HOME, confirm: 'erase' });
  since(); db.tables.presence_form_submissions.push(...was);
  const id = line(), a = await again(id);
  eq('H1: with no record then: the old message is found, though a record of hers has her name now', (a.body.data?.people || []).map((x) => [x.who, x.what]), [['Someone who left the phone number ending 0142, signed Ann Bell', '1 message.']]);
  const r = await again(id, { confirm: 'erase', people: (a.body.data?.people || []).map((x) => x.id) });
  eq('H2: Erase again takes it, and nothing from since', [r.status, ids('presence_contacts'), ids('presence_form_submissions')], [200, [uuid('c', 8)], [M(9)]]);
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => String(url).includes('presence_erasures?id=eq.') ? Promise.resolve(new Response('{"message":"busy"}', { status: 500 })) : real(url, init);
  const lost = await again(id); globalThis.fetch = real;
  eq('H2b: when the erase itself can’t be read, it says so, not that they can’t be found again', [lost.status, lost.body.error], [502, 'read_failed']);
  // the same with a record then, which was in Recently deleted: the record she has now is not taken with it
  const w = twice(); w.presence_contacts = [w.presence_contacts[0]];
  db.reset(w);
  await erase({ contact: ANN_GONE, confirm: 'erase' });
  since(); db.tables.presence_contacts.push(twice().presence_contacts[0]); db.tables.presence_form_submissions.push(...twice().presence_form_submissions);
  const id2 = line(), a2 = await again(id2);
  const r2 = await again(id2, { confirm: 'erase', people: (a2.body.data?.people || []).map((x) => x.id) });
  eq('H3: a record that came back goes with its messages, and the one made since stays', [r2.status, ids('presence_contacts'), ids('presence_form_submissions')], [200, [uuid('c', 8)], [M(9)]]);
}

// ═══ G. more bookings than one web address can name ═══
{
  const w = world({ presence_contacts: [contact(DEE, 'Dee Park', '', { email: 'dee@example.com' })] });
  for (let i = 1; i <= 260; i++) { w.presence_appointments.push(booking(B(i), 'Dee Park', '', { customer_email: 'dee@example.com' })); w.presence_reviews.push(review(R(i), 'Dee', { reviewer_email: 'dee@example.com' })); }
  db.reset(w);
  const real = globalThis.fetch; let longest = 0;
  globalThis.fetch = (url, init) => { if (init?.method === 'DELETE') longest = Math.max(longest, String(url).length); return real(url, init); };
  const r = await erase({ email: 'dee@example.com', confirm: 'dee@example.com' });
  globalThis.fetch = real;
  eq('G1: every one goes', [r.status, r.body.data?.counts?.bookings, r.body.data?.counts?.reviews, ids('presence_appointments').length, ids('presence_reviews').length], [200, 260, 260, 0, 0]);
  ok('G2: a hundred at a time, never one address the database refuses', longest > 0 && longest < 5000, String(longest));
}

restoreClock();
console.log(`\n${fail ? fail + ' FAILED' : `ERASE-WHAT-FOLLOWS-1026: ALL PASS (${pass})`}`);
Deno.exit(fail ? 1 : 0);
