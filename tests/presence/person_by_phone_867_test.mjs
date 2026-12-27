// ── Someone asks about their data, and only their phone number is known (builder item 867, Dec 21 2026) ──
// Settings' "Someone asks about their data" took an email address and nothing else, so a customer who rang, used the
// call back form or booked without an address couldn't be looked up, downloaded or erased. A phone number now names
// the one person who has it here; when several do, the owner picks which; when nobody does, it is what was left with
// the number and no email. The real routes run against the stand-in database. Every name and number is invented.
//   deno run --allow-read --allow-env tests/presence/person_by_phone_867_test.mjs
import { pinClock } from './clock.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
const restoreClock = pinClock('2026-12-21T20:00:00Z');
const db = installFakePostgrest({ columns: true });
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const uuid = (c, n = 0) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SITE = uuid('a'), DANA = uuid('c', 1), DANA_OLD = uuid('c', 2), OTHER = uuid('c', 3), PAT = uuid('c', 4), JO = uuid('c', 5), KIT = uuid('c', 6), SAM = uuid('c', 7), SAM_GONE = uuid('c', 8);
const M = (n) => uuid('e', n), B = (n) => uuid('b', n);
const contact = (id, name, phone, email = '', over = {}) => ({ id, site_id: SITE, name, email, phone, company: '', merged_into: null, deleted_at: null, created_at: '2026-11-01T10:00:00Z', ...over });
// not signed: one signed with a name that isn't theirs is somebody else's (builder 989, tests/presence/erase_shared_number_test.mjs)
const message = (id, phone, email, words, over = {}) => ({ id, site_id: SITE, form_kind: 'contact', name: '', email, phone, message: words, fields: {}, status: 'new', created_at: '2026-12-01T10:00:00Z', ...over });
const booking = (id, phone, email, over = {}) => ({ id, site_id: SITE, contact_id: null, customer_name: '', customer_email: email, customer_phone: phone, type_name: 'Yard visit', status: 'confirmed', slot_start: '2026-12-10T18:00:00Z', slot_start_local: '2026-12-10T10:00', note: '', created_at: '2026-12-01T10:00:00Z', ...over });
const world = () => ({
  presence_identity: [{ site_id: SITE, business_name: 'Greenway Yards' }],
  presence_contacts: [
    contact(DANA, 'Dana Reyes', '(818) 555-0142'), contact(DANA_OLD, 'D. Reyes', '818.555.0142', '', { merged_into: DANA }),
    contact(OTHER, 'Morgan Bell', '(213) 555-0142', 'morgan@example.com'),   // the same last four digits, someone else
    contact(PAT, 'Pat Lee', '555-010-4410', 'pat@example.com'), contact(JO, 'Jo Lee', '(555) 010-4410'),   // one household
    contact(KIT, 'Kit Moreno', '', 'kit@example.com'),
    contact(SAM, 'Sam Rivera', '747 555 0133', 'sam@example.com'), contact(SAM_GONE, 'Sam Rivera', '747 555 0133', 'Sam@Example.com', { deleted_at: '2026-10-01T00:00:00Z' }),   // one person, two records
  ],
  presence_form_submissions: [
    message(M(1), '818-555-0142', '', 'Please ring me about the gate'), message(M(2), '213-555-0142', 'morgan@example.com', 'Morgan’s own question'),
    message(M(3), '626.555.0107', '', 'Ring me back, mornings are best'), message(M(4), '555 010 4410', '', 'One of the Lees rang'),
  ],
  presence_appointments: [booking(B(1), '+1 818 555 0142', ''), booking(B(2), '(747) 555-0199', 'kit@example.com')],
});
const SITEROW = { id: SITE, client_id: uuid('1'), status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example' };
const seat = (role) => ({ kind: 'client', userId: 'u-' + role, email: role + '@business.example', member: { site_id: SITE, role } });
const req = (path, method = 'POST', b) => new Request(`http://stub.local/functions/v1/presence${path}`, { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } });
const answer = async (res) => ({ status: res.status, body: await res.json() });
// a place that couldn't be looked through is a ReadFailed, which index.ts answers with 502 and its words (erase_looks_685_test.mjs)
const stopped = (e) => { if (e.name !== 'ReadFailed') throw e; return new Response(JSON.stringify({ error: 'read_failed', message: e.say }), { status: 502 }); };
const find = async (b, who = OWNER) => answer(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', b), SITEROW, who, {}).catch(stopped)));
const erase = async (b, who = OWNER) => answer(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', b), 'POST', SITEROW, who, {}).catch(stopped)));
const copy = (b, who = OWNER) => quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', b), 'POST', SITEROW, who, {}));
/** The stored entries of a zip (lib/zip_csv.ts writes them uncompressed). */
async function unzip(res) {
  const b = new Uint8Array(await res.arrayBuffer()), dv = new DataView(b.buffer), out = {};
  for (let o = 0; o + 30 <= b.length && dv.getUint32(o, true) === 0x04034b50;) {
    const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true);
    const name = new TextDecoder().decode(b.slice(o + 30, o + 30 + nl)), at = o + 30 + nl + xl;
    out[name] = new TextDecoder().decode(b.slice(at, at + size)); o = at + size;
  }
  return out;
}
const ids = (t) => (db.tables[t] || []).map((r) => String(r.id)).sort();
const wrote = () => db.log.filter((x) => x.method !== 'GET' && x.method !== 'HEAD').length;

// ═══ A. one person has the number ═══
db.reset(world());
{
  const r = await find({ phone: '(818) 555-0142' }), d = r.body.data || {};
  eq('A1: the person who has it, found by their record', [r.status, d.name, d.has_record, d.nothing], [200, 'Dana Reyes', true, false]);
  ok('A2: with what they left by phone and no email: the call back request and the booking', (d.goes || []).includes('1 message they sent, with its files') && (d.goes || []).includes('1 booking'), JSON.stringify(d.goes));
  eq('A3: no address to type, so the word erase confirms it', d.confirm_with, 'word');
  ok('A4: someone whose number only ends the same isn’t in it', !JSON.stringify(r.body).includes('Morgan'), JSON.stringify(r.body));
  for (const typed of ['8185550142', '+1 818 555 0142', '818.555.0142', '1-818-555-0142']) eq(`A5: typed as ${typed}`, (await find({ phone: typed })).body.data?.name, 'Dana Reyes');
  eq('A6: one person with a deleted record and a live one is one person', [(await find({ phone: '(747) 555-0133' })).body.data?.name, (await find({ phone: '(747) 555-0133' })).body.data?.email], ['Sam Rivera', 'sam@example.com']);
  const k = (await find({ phone: '747-555-0199' })).body.data || {};
  eq('A7: a booking left with the number and an address leads to that address’s person', [k.name, k.email, k.has_record], ['Kit Moreno', 'kit@example.com', true]);
  ok('A8: looking wrote nothing', wrote() === 0);
}

// ═══ B. nobody has a record with it: what was left with the number ═══
{
  const r = await find({ phone: '626 555 0107' }), d = r.body.data || {};
  eq('B1: named by the number, with no record', [r.status, d.name, d.email, d.has_record, d.nothing, d.confirm_with], [200, '(626) 555-0107', '', false, false, 'word']);
  eq('B2: what is kept, said by the number', (d.goes || []).slice(0, 2), ['Everything kept here under (626) 555-0107', '1 message they sent, with its files']);
  const n = (await find({ phone: '626 555 0199' })).body.data || {};
  eq('B3: a number nothing was left with: nothing is kept', [n.nothing, n.goes], [true, []]);
  for (const bad of ['555-01', 'ring me', '']) { const x = await find({ phone: bad }); ok(`B4: “${bad}” isn’t a number: asked for either`, x.status === 400 && x.body.message === 'Type the email address or phone number they use, like name@example.com or (818) 555-0142.', JSON.stringify(x)); }
  ok('B5: a box with half an address in it asks for either too', (await find({ email: 'not-an-address' })).body.message === 'Type the email address or phone number they use, like name@example.com or (818) 555-0142.');
}

// ═══ C. several people share it: the owner picks ═══
{
  const r = await find({ phone: '(555) 010-4410' });
  eq('C1: each of them by name, nothing about either yet', r.body, { data: { several: [{ contact: JO, label: 'Jo Lee' }, { contact: PAT, label: 'Pat Lee, pat@example.com' }], number: '(555) 010-4410' } });
  eq('C2: the one picked is looked up as before', (await find({ contact: JO })).body.data?.name, 'Jo Lee');
  const e = await erase({ phone: '(555) 010-4410', confirm: 'erase' });
  eq('C3: an erase by a shared number takes nobody', [e.status, e.body.error, ids('presence_contacts').length, wrote()], [409, 'several', world().presence_contacts.length, 0]);
  const c = await copy({ phone: '(555) 010-4410' });
  eq('C4: nor does a download', [c.status, (await c.json()).message], [409, 'More than one person here has that number. Look them up again and pick one.']);
  db.tables.presence_contacts.push(contact(uuid('c', 9), 'Jo Lee', '555 010 4410', '', { created_at: '2026-12-03T20:00:00Z' }));
  eq('C5: two of the same name come with the day each was added, to tell them apart', (await find({ phone: '5550104410' })).body.data?.several?.map((x) => [x.label, x.added || '']), [['Jo Lee', '2026-11-01T10:00:00Z'], ['Jo Lee', '2026-12-03T20:00:00Z'], ['Pat Lee, pat@example.com', '']]);
}

// ═══ D. who may ═══
db.reset(world());
{
  for (const role of ['designer', 'client_reviewer']) { const r = await find({ phone: '(555) 010-4410' }, seat(role)); ok(`D1: a ${role} seat is refused, and hears no name`, r.status === 403 && !/Lee/.test(JSON.stringify(r.body)), JSON.stringify(r)); }
  eq('D2: a staff seat looks', (await find({ phone: '818 555 0142' }, seat('business_staff'))).body.data?.name, 'Dana Reyes');
  eq('D3: and can’t erase', [(await erase({ phone: '818 555 0142', confirm: 'erase' }, seat('business_staff'))).status, wrote()], [403, 0]);
  const g = await answer(await quiet(() => E.handlePeopleErase(req('/people/erase?phone=8185550142', 'GET'), 'GET', SITEROW, OWNER, {})));
  const g2 = await quiet(() => E.handlePeopleCopy(req('/people/data?phone=8185550142', 'GET'), 'GET', SITEROW, OWNER, {}));
  eq('D4: a number in the web address is refused, so no log keeps it', [g.status, g.body.error, g2.status], [400, 'bad_request', 400]);
}

// ═══ E. a read that fails is never “nothing” ═══
for (const table of ['presence_contacts', 'presence_form_submissions', 'presence_appointments']) {
  db.reset(world()); db.fail.add(table);
  const r = await find({ phone: '626 555 0107' });
  ok(`E1: ${table} can’t be read: said so`, r.status === 502 && !r.body.data, JSON.stringify(r));
}

// ═══ F. erased by the number ═══
db.reset(world());
{
  eq('F1: the wrong word: nothing goes', [(await erase({ phone: '818-555-0142', confirm: 'yes' })).status, wrote()], [400, 0]);
  const r = await erase({ phone: '818-555-0142', confirm: 'erase' });
  eq('F2: the word erase: their record, the older one, their message and their booking', [r.status, r.body.data?.erased, ids('presence_contacts').includes(DANA) || ids('presence_contacts').includes(DANA_OLD), ids('presence_form_submissions'), ids('presence_appointments')], [200, true, false, [M(2), M(3), M(4)], [B(2)]]);
  eq('F3: everybody else’s record stays', ids('presence_contacts'), [OTHER, PAT, JO, KIT, SAM, SAM_GONE].sort());
  const w = await erase({ phone: '(626) 555-0107', confirm: 'erase' });
  eq('F4: what was left with a number and no record goes, and no record does', [w.status, ids('presence_form_submissions'), ids('presence_contacts').length], [200, [M(2), M(4)], 6]);
  ok('F5: its line on the list of erases says no person', (db.tables.presence_erasures || []).length === 2 && !/626|0107|818|0142|Dana/.test(JSON.stringify(db.tables.presence_erasures.map((x) => ({ ...x, marks: [], id: '' })))), JSON.stringify(db.tables.presence_erasures));
  const again = await erase({ phone: '(626) 555-0107', confirm: 'erase' });
  eq('F6: pressed again: nothing is kept about that number', [again.status, again.body.message], [404, 'Nothing is kept about that number here.']);
}

// ═══ G. downloaded by the number ═══
db.reset(world());
{
  const LEFT_OUT = 'A message or booking that shares only their phone number, with no email, is left out: it may be someone else’s.';
  const CHECK = 'Messages and bookings left with their phone number and no email are in it. Check they are theirs: people can share a number.';
  const a = await copy({ phone: '(626) 555-0107' }), z = await unzip(a);
  ok('G1: one zip, named by the number', a.status === 200 && /filename="what-we-keep-626-555-0107-2026-12-21\.zip"/.test(a.headers.get('content-disposition') || ''), a.headers.get('content-disposition'));
  ok('G2: with the message, and the READ-ME says how it was found', z['messages.csv']?.includes('mornings are best') && z['READ-ME.txt'].startsWith('What Greenway Yards keeps about (626) 555-0107.') && z['READ-ME.txt'].includes(CHECK) && !z['READ-ME.txt'].includes(LEFT_OUT), z['READ-ME.txt']);
  const d = await unzip(await copy({ phone: '818 555 0142' }));
  ok('G3: a person known by phone alone: their call back request and booking are in the copy', d['messages.csv']?.includes('about the gate') && d['bookings.csv']?.includes('Yard visit') && d['READ-ME.txt'].includes(CHECK), d['READ-ME.txt']);
  const same = await unzip(await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${DANA}`, 'GET'), 'GET', SITEROW, OWNER, {})));
  ok('G4: and from their own record’s Download too', same['messages.csv']?.includes('about the gate') && same['READ-ME.txt'].includes(CHECK), same['READ-ME.txt']);
  const jo = await unzip(await copy({ contact: JO }));
  ok('G5: someone whose number another person here has: what only shares it stays out, and the READ-ME says so', !jo['messages.csv']?.includes('One of the Lees') && jo['READ-ME.txt'].includes(LEFT_OUT) && !jo['READ-ME.txt'].includes(CHECK), jo['READ-ME.txt']);
  const pat = await unzip(await copy({ email: 'pat@example.com' }));
  ok('G6: someone with an address: as before', !pat['messages.csv']?.includes('One of the Lees') && pat['READ-ME.txt'].includes(LEFT_OUT), pat['READ-ME.txt']);
  eq('G7: nothing kept about the number: no zip', (await copy({ phone: '626 555 0199' })).status, 404);
}

// ═══ H. a person with two numbers ═══
const TWO = uuid('c', 21), LEE = uuid('c', 22);
const two = (over = {}, more = {}) => { const w = world(); w.presence_contacts.push(contact(TWO, 'Ana Cruz', '(310) 555-0111', '', { phone2: '(310) 555-0122', ...over })); w.presence_form_submissions.push(message(M(5), '310 555 0122', '', 'Ana, from my work phone'), message(M(6), '310 555 0111', '', 'Ana, from home')); w.presence_appointments.push(booking(B(3), '310.555.0122', '')); return { ...w, ...more }; };
db.reset(two());
{
  for (const n of ['310-555-0122', '310-555-0111']) { const d = (await find({ phone: n })).body.data || {}; ok(`H1: found by ${n}: what they left with either number is listed`, d.name === 'Ana Cruz' && (d.goes || []).includes('2 messages they sent, with their files') && (d.goes || []).includes('1 booking'), JSON.stringify(d.goes)); }
  const z = await unzip(await copy({ phone: '310 555 0122' }));
  ok('H2: and is in their download', z['messages.csv']?.includes('from my work phone') && z['messages.csv']?.includes('from home') && z['bookings.csv']?.includes('Yard visit'), z['messages.csv']);
  const r = await erase({ phone: '310 555 0122', confirm: 'erase' });
  eq('H3: and goes with the erase', [r.status, ids('presence_form_submissions').filter((x) => [M(5), M(6)].includes(x)), ids('presence_appointments').includes(B(3))], [200, [], false]);
  // a restore brings their rows back: Erase again finds them by either number
  const line = db.tables.presence_erasures[0], back = message(M(5), '310 555 0122', '', 'Ana, from my work phone', { created_at: '2026-12-01T10:00:00Z' });
  db.tables.presence_form_submissions.push(back);
  const a = await answer(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${line.id}/again`, 'GET'), 'GET', SITEROW, OWNER, line.id, {})));
  ok('H4: Erase again finds what a restore brought back under the second one', a.status === 200 && a.body.data?.found === 1, JSON.stringify(a.body));
  db.tables.presence_contacts.push(contact(TWO, 'Ana Cruz', '(310) 555-0111', '', { phone2: '(310) 555-0122' }));
  const both = await answer(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${line.id}/again`, 'GET'), 'GET', SITEROW, OWNER, line.id, {})));
  eq('H4b: with their record back too, they are listed once', [both.body.data?.found, (both.body.data?.people || []).map((x) => x.id)], [1, [`c:${TWO}`]]);
}
db.reset(two({ email: 'ana@example.com' }));
{
  const r = await erase({ email: 'ana@example.com', confirm: 'ana@example.com' });
  eq('H5: found by their address, the erase takes what both numbers left', [r.status, ids('presence_form_submissions').filter((x) => [M(5), M(6)].includes(x)), ids('presence_appointments').includes(B(3))], [200, [], false]);
}
{
  const w = two(); w.presence_contacts.push(contact(LEE, 'Lee Cruz', '(310) 555-0111', 'lee@example.com')); db.reset(w);
  const z = await unzip(await copy({ contact: TWO }));
  ok('H6: a number somebody else here has too: only what the other one left is in the download, and the READ-ME says so', z['messages.csv']?.includes('from my work phone') && !z['messages.csv']?.includes('from home') && z['READ-ME.txt'].includes('Messages and bookings left with one of their phone numbers and no email are in it.') && z['READ-ME.txt'].includes('What was left with another number of theirs is left out: it may be someone else’s.') && !/Lee|here has/.test(z['READ-ME.txt']), z['READ-ME.txt'] + (z['messages.csv'] || ''));
}
{
  // an erase can't be undone: a second number that is somebody else's too takes nothing of theirs, and the list says so
  const w = two(); w.presence_contacts.push(contact(LEE, 'Lee Cruz', '(310) 555-0122', 'lee@example.com')); db.reset(w);
  const d = (await find({ contact: TWO })).body.data || {}, stays = '2 messages and bookings left with (310) 555-0122 and no email stay: someone else here has that number too';
  ok('H7: what was left with a second number that someone else has too isn’t in the list of what goes, and is named under what stays', (d.goes || []).includes('1 message they sent, with its files') && !(d.goes || []).some((x) => x.includes('booking')) && (d.kept || []).includes(stays), JSON.stringify([d.goes, d.kept]));
  const r = await erase({ contact: TWO, confirm: 'erase' });
  eq('H8: and the erase leaves it', [r.status, ids('presence_form_submissions').filter((x) => [M(5), M(6)].includes(x)), ids('presence_appointments').includes(B(3)), ids('presence_contacts').includes(LEE)], [200, [M(5)], true, true]);
}
{
  // the number typed is on no record, only on a booking of theirs: what was left with it and no email is still in the list
  const w = world(); w.presence_form_submissions.push(message(M(7), '747 555 0199', '', 'Kit, from the road'), message(M(8), '(925) 555-0166', 'ray@example.com', 'Ray, with an address'), message(M(9), '925-555-0166', '', 'Ray, in a hurry')); db.reset(w);
  const kit = (await find({ phone: '(747) 555-0199' })).body.data || {}, ray = (await find({ phone: '(925) 555-0166' })).body.data || {};
  eq('H10: someone found by a number on a booking of theirs, and an address found by one', [kit.name, (kit.goes || []).includes('1 message they sent, with its files'), ray.email, (ray.goes || []).includes('2 messages they sent, with their files')], ['Kit Moreno', true, 'ray@example.com', true]);
  const r = await erase({ phone: '747 555 0199', confirm: 'kit@example.com' }), y = await erase({ phone: '925 555 0166', confirm: 'ray@example.com' });
  eq('H11: and it goes with the erase', [r.status, y.status, ids('presence_form_submissions').filter((x) => [M(7), M(8), M(9)].includes(x))], [200, 200, []]);
  const again = await find({ phone: '747 555 0199' });
  eq('H12: looked up again by the number: nothing is kept', again.body.data?.nothing, true);
}
{
  const w = two(); w.presence_contacts.push(contact(LEE, 'Lee Cruz', '(310) 555-0122', 'lee@example.com')); w.presence_form_submissions = w.presence_form_submissions.filter((x) => x.id !== M(5)); w.presence_appointments = []; db.reset(w);
  const d = (await find({ contact: TWO })).body.data || {};
  ok('H9: with nothing left under it, nothing is said of it', !JSON.stringify(d.kept || []).includes('555-0122'), JSON.stringify(d.kept));
}

// ═══ I. a household, one of them picked from the list (review of Dec 22) ═══
// The one picked used to take everything left with the number they were listed by, the other's coming visit included.
{
  const w = world(), by = (id, name, phone) => message(id, phone, '', 'Hello', { name });
  w.presence_form_submissions.push(by(M(10), 'Jo Lee', '555 010 4410'), by(M(11), 'Pat Lee', '555 010 4410'));
  w.presence_appointments.push(booking(B(5), '555.010.4410', '', { contact_id: PAT, customer_name: 'Pat Lee' }));
  db.reset(w);
  const listed = (await find({ phone: '(555) 010-4410' })).body.data?.several?.map((x) => x.label);
  const d = (await find({ contact: JO })).body.data || {}, line = '3 messages and bookings left with (555) 010-4410 and no email stay: someone else here has that number too';
  ok('I1: picked from the list: what Jo signed goes, the rest is named under what stays', listed?.length === 2 && (d.goes || []).includes('1 message they sent, with its files') && !(d.goes || []).some((x) => x.includes('booking')) && (d.stays || []).includes(line), JSON.stringify([listed, d.goes, d.stays]));
  const r = await erase({ contact: JO, confirm: 'erase' });
  eq('I2: and the erase does what the list said', [r.status, ids('presence_form_submissions').filter((x) => [M(4), M(10), M(11)].includes(x)), ids('presence_appointments').includes(B(5)), ids('presence_contacts').includes(PAT)], [200, [M(4), M(11)], true, true]);
  const p = (await find({ phone: '(555) 010-4410' })).body.data || {};
  ok('I3: with Jo gone the number is Pat’s alone, and so is what was left with it', p.name === 'Pat Lee' && (p.goes || []).includes('2 messages they sent, with their files') && (p.goes || []).includes('1 booking') && !(p.stays || []).length, JSON.stringify([p.name, p.goes, p.stays]));
}
{
  // a second number that is somebody else's too: what is signed with their own name goes, as under the main one
  const w = two(); w.presence_contacts.push(contact(LEE, 'Lee Cruz', '(310) 555-0122', 'lee@example.com'));
  w.presence_form_submissions = w.presence_form_submissions.map((x) => (x.id === M(5) ? { ...x, name: ' ana cruz' } : x)); db.reset(w);
  const d = (await find({ contact: TWO })).body.data || {};
  ok('I4: under a second number too', (d.goes || []).includes('2 messages they sent, with their files') && (d.stays || []).includes('1 message or booking left with (310) 555-0122 and no email stays: someone else here has that number too'), JSON.stringify([d.goes, d.stays]));
  const z = await unzip(await copy({ contact: TWO }));
  ok('I5: but the download, which goes to the person, leaves out all that came under a number two people have', !z['messages.csv']?.includes('from my work phone') && z['messages.csv']?.includes('from home'), z['messages.csv']);
}

// ═══ J. a message of theirs that was deleted waits in Recently deleted for 30 days, whole (review of Dec 22) ═══
// It was looked for by an email address only, so with a number alone “Nothing is kept” was said of it, and an erase left it.
{
  const deleted = (n, phone, email, over = {}) => ({ id: uuid('f', n), site_id: SITE, kind: 'enquiry', row_id: M(100 + n), row: message(M(100 + n), phone, email, 'Before I moved', over), files: [`forms/${SITE}/${n}.pdf`], deleted_at: '2026-12-15T10:00:00Z', deleted_by: 'owner@business.example' });
  const bin = () => ids('presence_deleted_rows'), NEW = '(925) 555-0177';
  const gone = (...xs) => { const w = world(); w.presence_deleted_rows = [deleted(1, '(213) 555-0177', ''), ...xs]; db.reset(w); };   // the first is somebody else's: the same last four digits
  const only = '1 message they sent, in Recently deleted, with its files', real = globalThis.fetch, files = [];
  globalThis.fetch = (url, init) => (/\/storage\/v1\/object\//.test(String(url)) && init?.method === 'DELETE' ? (files.push(...(JSON.parse(init.body).prefixes || [])), Promise.resolve(new Response('[]', { status: 200 }))) : real(url, init));

  gone(deleted(2, '925.555.0177', ''));
  const d = (await find({ phone: NEW })).body.data || {};
  eq('J1: the only thing kept is in Recently deleted: it is found, and named as that', [d.nothing, (d.goes || []).includes(only)], [false, true]);
  const z = await unzip(await copy({ phone: NEW }));
  ok('J2: it is in the download', z['messages.csv']?.includes('Before I moved') && z['messages.csv']?.includes('Deleted lately'), z['messages.csv']);
  const r = await erase({ phone: NEW, confirm: 'erase' });
  eq('J3: and it goes with the erase, its file too; somebody else’s stays', [r.status, r.body.data?.counts?.enquiries, bin(), files], [200, 1, [uuid('f', 1)], [`forms/${SITE}/2.pdf`]]);
  eq('J4: then nothing is kept, truly', (await find({ phone: NEW })).body.data?.nothing, true);

  gone(deleted(2, NEW, 'ray@example.com', { name: 'Ray' }));
  const e = (await find({ phone: NEW })).body.data || {};
  eq('J5: an address left beside the number in a deleted message says whose it is', [e.name, (e.goes || []).includes(only)], ['ray@example.com', true]);

  gone(deleted(2, '818 555 0142', '', { name: 'Dana Reyes' }), deleted(3, '818 555 0142', ''));
  const f = (await find({ contact: DANA })).body.data || {};
  ok('J6: from a record: those in Recently deleted are counted with the rest, and told apart', (f.goes || []).includes('3 messages they sent, with their files, 2 of them in Recently deleted'), JSON.stringify(f.goes));
  await erase({ contact: DANA, confirm: 'erase' });
  eq('J7: and go with them', bin(), [uuid('f', 1)]);

  // the number is somebody else's too: what isn't signed with their name stays, there as in the Inbox
  gone(deleted(2, '555 010 4410', '', { name: 'Jo Lee' }), deleted(3, '555 010 4410', '', { name: 'Pat Lee' }));
  const g = (await find({ contact: JO })).body.data || {};
  ok('J8: on a number two people have, the other one’s stays, and is counted under what stays', (g.goes || []).includes(only) && (g.stays || []).includes('2 messages and bookings left with (555) 010-4410 and no email stay: someone else here has that number too'), JSON.stringify([g.goes, g.stays]));
  await erase({ contact: JO, confirm: 'erase' });
  eq('J9: and the erase does that', bin(), [uuid('f', 1), uuid('f', 3)]);
  gone(deleted(2, '818 555 0142', 'lou@example.com', { name: 'Lou' }));
  const h = (await find({ contact: DANA })).body.data || {};
  ok('J10: an address of somebody else’s beside the number, in a deleted message, is somebody else with it', (h.stays || []).some((x) => x.startsWith('2 messages and bookings left with (818) 555-0142')), JSON.stringify([h.goes, h.stays]));

  // a read that fails is never “nothing”, whatever the database says about why (builder item 685: the place is named)
  gone(deleted(2, NEW, '')); db.fail.add('presence_deleted_rows');
  const t = await erase({ phone: NEW, confirm: 'erase' }), t2 = await find({ email: 'pat@example.com' }); db.fail.clear();
  eq('J11: Recently deleted can’t be read: said so, by number and by address, and nothing is erased', [t.status, t2.status, bin().length], [502, 502, 2]);
  ok('J11b: from an address the place is named; from a number, that the number couldn’t be looked up', /look through Recently deleted/.test(t2.body.message) && /look that number up/.test(t.body.message), JSON.stringify([t.body, t2.body]));
  const now = globalThis.fetch;
  globalThis.fetch = (url, init) => (/presence_deleted_rows/.test(String(url)) ? Promise.resolve(new Response('{"code":"PGRST205","message":"Could not find the table"}', { status: 404 })) : now(url, init));
  const old = await find({ phone: '(626) 555-0107' }), old2 = await erase({ email: 'pat@example.com', confirm: 'pat@example.com' }); globalThis.fetch = now;
  eq('J12: a database that says it knows no such list, as it does for a moment while it reads its own lists again, is a failed read too', [old.status, old2.status, ids('presence_contacts').includes(PAT)], [502, 502, true]);

  // Erase again after a restore: what came back in Recently deleted is found by the number, and by the address
  gone(deleted(2, NEW, '')); await erase({ phone: NEW, confirm: 'erase' });
  const line = db.tables.presence_erasures[0], again = async () => (await answer(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${line.id}/again`, 'GET'), 'GET', SITEROW, OWNER, line.id, {})))).body.data || {};
  db.tables.presence_deleted_rows.push(deleted(2, NEW, ''));
  eq('J13: Erase again finds it by the number', (await again()).found, 1);
  db.reset({ ...world(), presence_deleted_rows: [deleted(2, '', 'ray@example.com')] }); await erase({ email: 'ray@example.com', confirm: 'ray@example.com' });
  const line2 = db.tables.presence_erasures[0]; db.tables.presence_deleted_rows.push(deleted(2, '', 'ray@example.com'));
  const b = await answer(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${line2.id}/again`, 'GET'), 'GET', SITEROW, OWNER, line2.id, {})));
  eq('J14: and by the address', b.body.data?.found, 1);
  globalThis.fetch = real;
}

restoreClock();
// ═══ builder item 989, for a second number too: what somebody with no record signed stays ═══
{
  const w = two(); w.presence_form_submissions.push(message(M(12), '310 555 0122', '', 'Is Saturday free?', { name: 'Bob Cruz' })); db.reset(w);
  const d = (await find({ contact: TWO })).body.data || {};
  ok('the window says that something left with her second number stays', (d.stays || []).some((x) => /left with \(310\) 555-0122 and no email stay/.test(x)), JSON.stringify(d.stays));
  await erase({ contact: TWO, confirm: 'erase' });
  ok('…and what Bob signed is still there', ids('presence_form_submissions').includes(M(12)) && !ids('presence_contacts').includes(TWO), JSON.stringify([ids('presence_form_submissions'), ids('presence_contacts')]));
}

console.log(`\n${fail ? fail + ' FAILED' : `PERSON-BY-PHONE-867: ALL PASS (${pass})`}`);
Deno.exit(fail ? 1 : 0);
