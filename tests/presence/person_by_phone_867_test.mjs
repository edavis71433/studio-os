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
const message = (id, phone, email, words, over = {}) => ({ id, site_id: SITE, form_kind: 'contact', name: 'Someone', email, phone, message: words, fields: {}, status: 'new', created_at: '2026-12-01T10:00:00Z', ...over });
const booking = (id, phone, email, over = {}) => ({ id, site_id: SITE, contact_id: null, customer_name: 'Someone', customer_email: email, customer_phone: phone, type_name: 'Yard visit', status: 'confirmed', slot_start: '2026-12-10T18:00:00Z', slot_start_local: '2026-12-10T10:00', note: '', created_at: '2026-12-01T10:00:00Z', ...over });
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
const find = async (b, who = OWNER) => answer(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', b), SITEROW, who, {})));
const erase = async (b, who = OWNER) => answer(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', b), 'POST', SITEROW, who, {})));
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

restoreClock();
console.log(`\n${fail ? fail + ' FAILED' : `PERSON-BY-PHONE-867: ALL PASS (${pass})`}`);
Deno.exit(fail ? 1 : 0);
