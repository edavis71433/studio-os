// ── A list keeps its letters, whatever program saved it (sales item 420) ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/import_letters_420_test.mjs
// Outlook, and Excel's plain "CSV (Comma delimited)", save the older Windows letters, and the import read
// every CSV as UTF-8: "José Núñez" at "Peña Café" came in as "Jos� N��ez" at "Pe�a Caf�", and took the place
// of the right name of someone already there. A list split by semicolons or tabs came in as one column, guessed
// to be the email. Here: the reader (csv-reader.js), picked for the file as the page does (shell.js fileRows,
// lifted from it), what the sheet says about the rows, and the server's rule for a value that lost its letters
// (lib/contact_merge.ts), with a real import on the pretend database. tests/e2e/import-letters-420.spec.ts
// does the same by hand in Contacts, Customers, Pipeline and the list of old addresses. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { liftFrom } from './page_fns.mjs';

globalThis.window = globalThis;
await import('../../csv-reader.js');
const db = installFakePostgrest({ unique: { presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => r.deleted_at == null && String(r.email || '') !== '', key: (r) => r.site_id + '|' + String(r.email || '').toLowerCase() }] } });
const M = await import('../../supabase/functions/presence/routes/contacts_more.ts');
const L = await import('../../supabase/functions/presence/lib/contact_merge.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);

// ═══ the files, byte by byte as each program writes them ═══
const utf8 = (s) => new TextEncoder().encode(s);
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const utf16 = (s, big) => { const out = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[i * 2 + (big ? 1 : 0)] = c & 255; out[i * 2 + (big ? 0 : 1)] = c >> 8; } return out; };
/** One byte a letter: the ones a program's own table has, and "?" for any other, as Excel writes it. */
const older = (table) => { const at = new Map(); for (let b = 255; b >= 0; b--) at.set(new TextDecoder(table).decode(new Uint8Array([b])), b); return (s) => new Uint8Array([...s].map((c) => at.get(c) ?? 63)); };
const windows = older('windows-1252'), mac = older('macintosh');
const file = (bytes, name = 'list.csv') => new File([bytes], name, { type: 'text/csv' });

const asked = [];   // which reader each file was read with
const { fileRows } = liftFrom('shell.js', ['fileRows'], { scope: { addScript: (src, name) => { asked.push(src.replace(/\?.*/, '')); return Promise.resolve(name === 'ddsExcel' ? { read: () => ({ why: 'an Excel file' }) } : globalThis[name]); } } });
const rowsOf = async (bytes, name) => (await fileRows(file(bytes, name))).rows;

const PEOPLE = [['Name', 'Email', 'Phone', 'Company'], ['José Núñez', 'jose@example.com', '818 555 0142', 'Peña Café'], ['Zoë O’Brien', 'zoe@example.com', '818 555 0143', 'Café “Ñandú”']];
const line = (r, sep) => r.map((c) => (c.includes(sep) || /["\n]/.test(c) ? '"' + c.replaceAll('"', '""') + '"' : c)).join(sep);
const list = (rows, sep = ',', end = '\r\n') => rows.map((r) => line(r, sep)).join(end) + end;

for (const [how, bytes] of [
  ['UTF-8 without its mark (Google Sheets, most tools)', utf8(list(PEOPLE))],
  ['UTF-8 with its mark (Excel’s “CSV UTF-8”)', utf8('\ufeff' + list(PEOPLE))],
  ['the older Windows letters (Outlook, Excel’s “CSV (Comma delimited)”)', windows(list(PEOPLE))],
  ['the same with semicolons (Excel in much of the world)', windows(list(PEOPLE, ';'))],
  ['the same with tabs (Excel’s “Text (Tab delimited)”)', windows(list(PEOPLE, '\t'))],
  ['UTF-16, its mark first, tabs (Excel’s “Unicode Text”)', join(new Uint8Array([0xff, 0xfe]), utf16(list(PEOPLE, '\t')))],
  ['UTF-16 the other way round, commas', join(new Uint8Array([0xfe, 0xff]), utf16(list(PEOPLE), true))],
  ['a Mac’s own letters (Excel on a Mac, “Comma Separated Values”)', mac(list(PEOPLE))],
  ['…with the line ends an older Mac writes', mac(list(PEOPLE, ',', '\r'))],
  ['UTF-8 with semicolons and only line feeds', utf8(list(PEOPLE, ';', '\n'))],
  ['a first line that names the separator (sep=;)', windows('sep=;\r\n' + list(PEOPLE, ';'))],
  ['…even one that isn’t looked for (sep=|)', utf8('\ufeffsep=|\r\n' + list(PEOPLE, '|'))],
]) eq(how, await rowsOf(bytes), PEOPLE);

const OTHERS = [['Name', 'Email'], ['Անի Պետրոսյան', 'ani@example.com'], ['Nguyễn Thị Hạnh', 'hanh@example.com'], ['김민준', 'min@example.com'], ['Łukasz Wójcik', 'lukasz@example.com']];
eq('Armenian, Vietnamese, Korean and Polish names in UTF-8', await rowsOf(utf8(list(OTHERS))), OTHERS);
eq('…and in Excel’s “Unicode Text”', await rowsOf(join(new Uint8Array([0xff, 0xfe]), utf16(list(OTHERS, '\t'))), 'list.txt'), OTHERS);

// ═══ quotes, commas and the separator ═══
const HARD = [['Name', 'Email', 'Address'], ['Núñez, José “Pepe”', 'jose@example.com', '12 Elm St, Glendale, CA'], ['Ana "Ani" Ruiz', 'ana@example.com', 'Line one\nline two; and three']];
for (const sep of [',', ';', '\t']) eq(`a name with a quote and a comma in it, split by ${{ ',': 'commas', ';': 'semicolons', '\t': 'tabs' }[sep]}`, await rowsOf(windows(list(HARD, sep))), HARD);
eq('amounts with a decimal comma stay in their own column', await rowsOf(windows('Deal;Value;Stage\r\nPágina nueva;1.200,50;Lead\r\nMenú;950,00;Lead\r\n')), [['Deal', 'Value', 'Stage'], ['Página nueva', '1.200,50', 'Lead'], ['Menú', '950,00', 'Lead']]);
eq('a comma in one heading doesn’t split a list of tabs', await rowsOf(utf8('Name\tCity, State\tEmail\nAna\tGlendale, CA\tana@example.com\nBo\tBurbank, CA\tbo@example.com\n')), [['Name', 'City, State', 'Email'], ['Ana', 'Glendale, CA', 'ana@example.com'], ['Bo', 'Burbank, CA', 'bo@example.com']]);
eq('a list of one column is never split at a comma inside a name', await rowsOf(utf8('Name\nNúñez, José\nRuiz, Ana\n')), [['Name'], ['Núñez, José'], ['Ruiz, Ana']]);
eq('rows shorter than the headings are still that list’s', await rowsOf(utf8('Name,Email,Phone\nAna,ana@example.com\nBo\n')), [['Name', 'Email', 'Phone'], ['Ana', 'ana@example.com'], ['Bo']]);
eq('the shared reader by itself: a mark, "" inside quotes, a line break in a cell', ddsCsv.rows('\ufeffName,Note\r\n"Ana ""Ani"" Ruiz","line one\nline two"\r\nBo,\r'), [['Name', 'Note'], ['Ana "Ani" Ruiz', 'line one\nline two'], ['Bo', '']]);

// ═══ a file that can't be read, or only half ═══
eq('an empty file has no rows', await rowsOf(new Uint8Array()), []);
{ const jpeg = join(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), utf8('JFIF'), new Uint8Array(Array.from({ length: 900 }, (_, i) => (i * 37) % 256)));
  const png = join(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), utf8('IHDR'), new Uint8Array(Array.from({ length: 900 }, (_, i) => (i * 91) % 256)));
  for (const [what, bytes] of [['a photo renamed to .csv', jpeg], ['…and a picture', png]]) { const got = await fileRows(file(bytes)); ok(`${what} is refused in a sentence, with no rows`, !got.rows && /isn’t a list/.test(got.why || ''), JSON.stringify(got).slice(0, 200)); } }
{ // one name cut in the middle of a letter by the program that saved it: the rest of the file is still UTF-8
  const cut = join(utf8('Name,Email\nJosé Núñez,jose@example.com\nPeña'.slice(0, -1)), new Uint8Array([0xc3]), utf8(',pena@example.com\nZoë,zoe@example.com\nAndré,andre@example.com\n'));
  const got = await rowsOf(cut);
  ok('a single letter cut in half breaks one name, never the whole list', got[1]?.[0] === 'José Núñez' && got[3]?.[0] === 'Zoë' && /\ufffd/.test(got[2]?.[0] || ''), JSON.stringify(got)); }
eq('a file that already holds “�” is read as it is', (await rowsOf(utf8('Name,Email\nJos\ufffd,jose@example.com\n')))[1], ['Jos\ufffd', 'jose@example.com']);
eq('“O’Brien™ Bakery” alone doesn’t make a Windows list a Mac’s', (await rowsOf(windows('Company,Email\r\nO’Brien™ Bakery,ob@example.com\r\nAleš Novák,ales@example.com\r\n'))).map((r) => r[0]), ['Company', 'O’Brien™ Bakery', 'Aleš Novák']);

// ═══ each file goes to its own reader, and one that doesn't load says so ═══
{ const zip = join(new Uint8Array([0x50, 0x4b, 3, 4]), utf8('…')), old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), plain = utf8('Name\nAna\n');
  const FILES = [[plain, 'list.csv', 'csv'], [plain, 'list.txt', 'csv'], [plain, 'list', 'csv'], [plain, 'list.xlsx', 'excel'], [plain, 'list.numbers', 'excel'], [zip, 'list.csv', 'excel'], [old, 'list.csv', 'excel']];
  asked.length = 0; for (const [bytes, name] of FILES) await fileRows(file(bytes, name));
  eq('which reader each file is read with', asked.map((src) => src.replace(/^\/|-reader\.js$/g, '')), FILES.map(([, , want]) => want));
  const { fileRows: lost } = liftFrom('shell.js', ['fileRows'], { scope: { addScript: () => Promise.reject(new Error('offline')) } });
  eq('a reader that doesn’t load says so, each in its own words', [(await lost(file(plain))).why, (await lost(file(plain, 'list.xlsx'))).why],
    ['The CSV reader didn’t load, so check your connection and choose the file again.', 'The Excel reader didn’t load, so check your connection and choose the file again, or save it as CSV.']); }

// ═══ what the sheet says beside the list ═══
{ // each list saved as a file and read back, as the sheet does before the columns are matched: in UTF-8, or as Windows saves it
  const look = async (rows, guess, old) => { const got = await fileRows(file((old ? windows : utf8)(list(rows)))); return { ...got.look(guess), rows: got.rows }; };
  const one = await look([['Name|Email|Phone'], ['José Núñez|jose@example.com|818 555 0142']], ['email'], false);
  ok('one column: it says so, and guesses nothing', /^Only one column was found/.test(one.say) && one.guess[0] === null, JSON.stringify(one));
  const mails = await look([['Email'], ['jose@example.com'], ['ana@example.com']], ['email'], false);
  ok('…a list of emails and nothing else keeps its guess, and is told the same', /^Only one column was found/.test(mails.say) && mails.guess[0] === 'email', JSON.stringify(mails));
  const names = await look([['Name'], ['José Núñez']], ['name'], false);
  ok('…and so does a list of names', /^Only one column was found/.test(names.say) && names.guess[0] === 'name', JSON.stringify(names));
  const old = await look([['Name', 'Email'], ['Ana Ruiz', 'ana@example.com'], ['José Núñez', 'jose@example.com']], ['name', 'email'], true);
  ok('older letters: it asks to check one name that has some', /^This file was saved in an older way\. Check that this reads right: “José Núñez”/.test(old.say) && old.guess.join() === 'name,email', JSON.stringify(old));
  ok('…and says nothing about a list without any', (await look([['Name'], ['Ana']].map((r) => [...r, 'x']), ['name', null], true)).say === '');
  const lost = await look([['Name', 'Email', 'Notes'], ['Ana', 'ana@example.com', 'really??'], ['Nguy?n Th? H?nh', 'hanh@example.com', '']], ['name', 'email', 'notes'], false);
  ok('letters Excel had already turned into “?” are said, with the name they are in', /already lost/.test(lost.say) && /“Nguy\?n Th\? H\?nh”/.test(lost.say), JSON.stringify(lost));
  ok('…a question in a note is only a question', (await look([['Name', 'Notes'], ['Ana', 'what?? why?no']], ['name', 'notes'], false)).say === '');
  ok('…and a “�” anywhere is', /already lost.*“Caf�”/.test((await look([['Name', 'Notes'], ['Ana', 'Caf\ufffd']], ['name', 'notes'], false)).say)); }

// ═══ the server: a right name never gives way to one that lost its letters ═══
const was = { name: 'José Núñez', company: 'Peña Café', job_title: 'Dueño', phone: '818 555 0142', address: { street: '12 Cañon Dr', city: 'Glendale' }, tags: ['café', 'niños'], notes: 'Llamó en mayo', custom: { barrio: 'Peña' } };
{ const broken = { name: 'Jos\ufffd N\ufffd\ufffdez', company: 'Pe\ufffda Caf\ufffd', job_title: 'Due\ufffdo', phone: '818 555 0199', address: { street: '12 Ca\ufffdon Dr', city: 'Glendale' }, tags: ['caf\ufffd', 'ni\ufffdos', 'vip'], notes: 'Llam\ufffd en mayo', custom: { barrio: 'Pe\ufffda', size: '5' } };
  const { patch, changes } = L.importChanges(was, broken);
  eq('a file of “Jos�” changes only what it has whole: the phone, a new tag, a new field', patch, { phone: '818 555 0199', tags: ['café', 'niños', 'vip'], custom: { barrio: 'Peña', size: '5' } });
  eq('…and Undo knows just those', Object.keys(changes), ['phone', 'tags', 'custom']); }
eq('a name whose letters Excel turned into “?” gives way too', L.importChanges({ name: 'Nguyễn Thị Hạnh', company: 'Անի' }, { name: 'Nguy?n Th? H?nh', company: '???' }).patch, {});
eq('…but a real question mark is a name like any other', L.importChanges({ name: 'Guess Who' }, { name: 'Guess Who?' }).patch, { name: 'Guess Who?' });
eq('a right name takes the place of a broken one', L.importChanges({ name: 'Jos\ufffd N\ufffd\ufffdez', company: 'Pe?a Caf?' }, { name: 'José Núñez', company: 'Peña Café' }).patch, { name: 'José Núñez', company: 'Peña Café' });
eq('someone with no company gets what the file has, whole or not', L.importChanges({ name: 'Ana', company: '' }, { name: 'Ana', company: 'Caf\ufffd' }).patch, { company: 'Caf\ufffd' });

{ // a list read as another program's. A Mac's own letters with nothing in it that says so come in as Windows'; and UTF-8 that was
  // opened as Windows' letters, or as an older Excel on a Mac opens it, and saved again, holds what came of that
  const NAMES = ['María García', 'Sofía Muñoz', 'León Ríos', 'Raúl Peña', 'Jörg Köhler', 'Zoë', 'Ángel Ruiz', 'Óscar Gomez', 'Úrsula Bell', 'Søren Holm', 'Anna Strauß', 'GARCÍA', 'JOÃO', 'Peña’s Diner'];
  const reads = (as) => (s) => new TextDecoder(as).decode(utf8(s)), opened = reads('windows-1252'), onMac = reads('macintosh');
  const read = (await rowsOf(mac(list([['Name', 'Email'], ...NAMES.map((n, i) => [n, `p${i}@example.com`])])))).slice(1).map((r) => r[0]);
  eq('a Mac’s list of names like María, Muñoz and Ángel comes in as Windows’ letters, which the sheet asks about', [read[0], read[1], read[6], read[9]], ['Mar’a Garc’a', 'Sof’a Mu–oz', 'çngel Ruiz', 'S¿ren Holm']);
  const over = (files) => NAMES.filter((name, i) => 'name' in L.importChanges({ name }, { name: files[i] }).patch);
  eq('…and not one of them takes the place of the right name', over(read), []);
  eq('…nor “JosÃ©”, what Windows shows for UTF-8, nor a Mac’s “Jos√©”', [over(NAMES.map(opened)), over(NAMES.map(onMac))], [[], []]);
  eq('…nor one whose last sign was a space, or had no print, and was dropped', [['Pizzeria Libertà', 'Pizzeria LibertÃ'], ['Ángel', 'Ãngel'], ['María', 'MarÃa']].filter(([name, file]) => 'name' in L.importChanges({ name }, { name: file }).patch), []);
  eq('…nor a Mac’s with a letter it hasn’t got', L.importChanges({ name: 'Łukasz Wójcik' }, { name: '?ukasz W—jcik' }).patch, {});
  eq('…nor in the business, the address, a tag, a note or a field of their own', L.importChanges(was, { company: 'Pe–a CafŽ', address: { street: '12 Ca–on Dr', city: 'Glendale' }, tags: ['ni–os', 'CafŽ', opened('Café')], notes: 'Llam— en mayo', custom: { barrio: 'Pe–a' } }).patch, {});
  eq('an address that lost a letter in one part and is new in another changes only that other part', ['12 Ca–on Dr', '12 Ca?on Dr', '12 Ca\ufffdon Dr'].map((street) => L.importChanges(was, { address: { street, city: 'Glendale', zip: '91203' } }).patch.address), Array(3).fill({ street: '12 Cañon Dr', city: 'Glendale', zip: '91203' }));
  eq('the same people brought in again, right this time, take their names back', NAMES.filter((name, i) => [read[i], opened(name), onMac(name)].some((there) => L.importChanges({ name: there }, { name }).patch.name !== name)), []);
  const RIGHT = [['Müller', 'Möller'], ["O'Brien", 'O’Brien'], ['OíBrien', 'O’Brien'], ['Zoe', 'Zoë'], ['JosÈ MarÌa', 'José María'], ['¡ngel G·lvez', 'Ángel Gálvez'], ['Muńoz', 'Muñoz'], ['Smith ñ Jones', 'Smith – Jones'], ['Smith', 'Smith–Jones'], ['Ana', 'Aní'], ['Café Luna', 'Cafe Luna']];
  eq('a name put right in the file is still taken, its accents too', RIGHT.map(([a, b]) => L.importChanges({ name: a }, { name: b }).patch.name), RIGHT.map(([, b]) => b));
  const t0 = performance.now(), many = { tags: Array.from({ length: 12 }, (_, i) => `niños del año ${i}`) }; for (let i = 0; i < 500; i++) L.importChanges(many, { tags: many.tags.map((t) => t.replace('ñ', 'ã')) });
  console.log(`        500 people with twelve accented tags each: ${(performance.now() - t0).toFixed(0)} ms`);
}

{ // the whole way: a list from Outlook, then one whose letters were lost before it was saved, over the same two people
  const SITE = '11111111-1111-4111-8111-111111111111', site = { id: SITE, client_id: '22222222-2222-4222-8222-222222222222', status: 'live', edition: 'presence' };
  const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333333', email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  const person = (n, extra) => ({ id: `aaaaaaaa-0000-4000-8000-00000000000${n}`, site_id: SITE, name: '', email: '', phone: '', company: '', notes: '', custom: {}, client_id: null, found_via: '', job_title: '', phone2: '', address: {}, tags: [], deleted_at: null, ...extra });
  db.reset({ presence_contacts: [person(1, { name: 'José Núñez', email: 'jose@example.com', company: 'Peña Café' }), person(2, { name: 'Zoe', email: 'zoe@example.com' })], presence_contact_imports: [], presence_contact_import_rows: [], presence_contact_fields: [] });
  const send = async (bytes) => {
    const [head, ...people] = await rowsOf(bytes), at = (k) => head.indexOf(k);
    const rows = people.map((r) => ({ name: r[at('Name')], email: r[at('Email')], phone: r[at('Phone')], company: r[at('Company')] }));
    const r = await M.handleContactImports(new Request('https://fn.test/functions/v1/presence/sales/contacts/imports', { method: 'POST', body: JSON.stringify({ file_name: 'list.csv', on_existing: 'update', rows }) }), site, owner, {});
    return (await r.json()).data?.counts;
  };
  const names = () => db.tables.presence_contacts.map((c) => [c.name, c.company, c.phone]);
  const first = await send(windows(list(PEOPLE)));
  eq('a list from Outlook updates two people, their names whole', [first, names()], [{ added: 0, updated: 2, existed: 0, failed: 0, notes_cut: 0 }, [['José Núñez', 'Peña Café', '818 555 0142'], ['Zoë O’Brien', 'Café “Ñandú”', '818 555 0143']]]);
  await send(utf8(list([PEOPLE[0], ['Jos\ufffd N\ufffd\ufffdez', 'jose@example.com', '818 555 0177', 'Pe\ufffda Caf\ufffd'], ['Caf\ufffd Nuevo', 'nuevo@example.com', '', '']])));
  eq('a list that lost its letters before it was saved changes the phone and not the name; a new person still comes in', names().filter((_, i) => i !== 1), [['José Núñez', 'Peña Café', '818 555 0177'], ['Caf\ufffd Nuevo', '', '']]);
}

console.log(`\n════ IMPORT LETTERS 420: ${pass} passed, ${fail} failed ════`);
if (fail) Deno.exit(1);
