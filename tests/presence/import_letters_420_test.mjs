// ── A list keeps its letters, whatever program saved it (sales item 420) ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/import_letters_420_test.mjs
// Outlook, and Excel's plain "CSV (Comma delimited)", save the older Windows letters, and the import read
// every CSV as UTF-8: "José Núñez" at "Peña Café" came in as "Jos� N��ez" at "Pe�a Caf�", and took the place
// of the right name of someone already there. A list split by semicolons or tabs came in as one column, guessed
// to be the email. Here: the reader (csv-reader.js), picked for the file as the page does (import-sheet.js fileRows,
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
const { fileRows } = liftFrom('import-sheet.js', ['fileRows'], { scope: { addScript: (src, name) => { asked.push(src.replace(/\?.*/, '')); return Promise.resolve(name === 'ddsExcel' ? { read: () => ({ why: 'an Excel file' }) } : globalThis[name]); } } });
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
  const { fileRows: lost } = liftFrom('import-sheet.js', ['fileRows'], { scope: { addScript: () => Promise.reject(new Error('offline')) } });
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
  const cut = await window.ddsCsv.read(new File([new TextEncoder().encode(`Name,Email\n${'a'.repeat(58)}\ufffd🌸 Flowers,a@example.com\n`)], 'l.csv')); ok('…and a long one is never cut in the middle of an emoji', cut.look(['name', 'email']).say.isWellFormed() && cut.look(['name', 'email']).say.includes('🌸'), cut.look(['name', 'email']).say);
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

// ═══ the table of names: who stays and who gives way, each with the answer that has to come ═══
{ const above = (as) => [...new TextDecoder(as).decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128))], MAC = above('macintosh'), WIN = above('windows-1252');
  const swap = (from, to) => (s) => [...s.normalize('NFC')].map((c) => (c < '\x80' ? c : to[from.indexOf(c)] ?? '?')).join(''), as = (kind) => (s) => new TextDecoder(kind).decode(utf8(s.normalize('NFC')));
  // every way letters get broken: a Mac's list read as Windows' (as our own reader does when nothing in it says otherwise), a list an old
  // program on a Mac had opened, today's letters opened by either, and letters that were lost
  const WAYS = { 'a Mac’s, read as Windows’': swap(MAC, WIN), 'Windows’, read as a Mac’s': swap(WIN, MAC), 'UTF-8, read as Windows’': as('windows-1252'), 'UTF-8, read as a Mac’s': as('macintosh'),
    'lost, as “?”': (s) => [...s].map((c) => (c < '\x80' ? c : '?')).join(''), 'lost, as “�”': (s) => [...s].map((c) => (c < '\x80' ? c : '\ufffd')).join('') };
  const RIGHT = ('José Núñez|María García|Ángel Ruiz|Óscar Gómez|Úrsula Díaz|Íñigo Peña|Raúl Muñoz|León Ríos|Sofía Ibáñez|Andrés Iñárritu|Begoña Yáñez|Günther Strauß|Jürgen Müller|Jörg Köhler|Käthe Bäcker|Ömer Öztürk|Übel & Söhne|Ärzte am Ring|Zoë Noël|Chloë|Anaïs Lefèvre|François Lemaître|Éric Bérubé|Émile Çelik|Hélène Prévôt|Benoît Crêpe|Ève Côté|À la Carte|Maison à louer|L’Étoile|L’Oréal|Château d’Œuf|Œuvres & Cie|Sœur Anne|Cœur|João Conceição|Antônio Magalhães|Conceição Simões|Inês Araújo|Søren Kjær|Åse Bjørn|Ægir Þórsson|Þóra Guðmundsdóttir|Øyvind Ødegård|Lærke Skrædder|Håkan Åström|Märta Sjöström|'
    + 'Pizzeria Libertà|Caffè Però|Nicolò Dalmà|Più Forte|Ñuñoa|Año Nuevo|Señor Taco|Piñata Party|Niños|Jalapeño’s|Peña’s Diner|O’Brien|O’Brien’s|D’Angelo & Sons|Tom’s Diner|Women’s Center|Rock ’n’ Roll|Smith – Jones|Smith — Jones|Smith–Jones|The “Big” Shop|“Quoted” Co|Wait… What|Acme™|Bright®|½ Price Books|24° North|5€ Shop|José’s|Zoë’s – Café|Łukasz Wójcik|Žižek|Šárka Nováková|Dvořák|Nguyễn Thị Hạnh|Işık Çağlar|İpek|Gülşen|Müllër|El Niño|Joaõ|Françoise d’Aubigné|Île de Ré|Ça va|Être|Äpfel|Ödön|Österreich').split('|');
  const FORMS = [...new Set(RIGHT.flatMap((n) => [n, n.toUpperCase(), n.toLowerCase(), n.normalize('NFD')]))];
  const run = (here, file) => L.importChanges({ name: here }, { name: file }), takes = (here, file) => run(here, file).patch.name === file, told = (here, file) => run(here, file).unread.join() === 'name';
  const broken = Object.values(WAYS).flatMap((f) => FORMS.map((right) => [right, f(right)]).filter(([right, b]) => b.normalize('NFC') !== right.normalize('NFC')));
  ok(`the table holds ${FORMS.length} forms of a name and ${broken.length} broken ones`, FORMS.length > 350 && broken.length > 1500);
  eq('a right name here never gives way to a broken copy of it, and the import says so', broken.filter(([right, b]) => 'name' in run(right, b).patch || !told(right, b)), []);
  // The other way round the right one takes its name back, unless both read well: then nobody can tell, the one here stays, and it is said.
  // Each of those, as it stands here and as the file has it:
  const EITHER = ('Mar’a Garc’a < María García|çngel Ruiz < Ángel Ruiz|òrsula D’az < Úrsula Díaz|Jšrg Kšhler < Jörg Köhler|Ë la Carte < À la Carte|MAISON Ë LOUER < MAISON À LOUER|Îuvres & Cie < Œuvres & Cie|PIZZERIA LIBERTË < PIZZERIA LIBERTÀ|OÕBRIEN < O’BRIEN|TOMÕS DINER < TOM’S DINER|Smith Ñ Jones < Smith — Jones|WAITÉ WHAT < WAIT… WHAT|5Û Shop < 5€ Shop|ële de RŽ < Île de Ré|ætre < Être|Špfel < äpfel|šsterreich < österreich|'
    + 'MARÕA GARCÕA < MARÍA GARCÍA|¡NGEL RUIZ < ÁNGEL RUIZ|ZOÀ NOÀL < ZOË NOËL|Tomís Diner < Tom’s Diner|Womenís Center < Women’s Center|EL NI—O < EL NIÑO|Smith ó Jones < Smith — Jones|Acmeô < Acme™|Súur Anne < Sœur Anne|Joaı < Joaõ|Áa va < ça va').split('|').map((x) => x.split(' < '));
  eq('…both read well: the name here stays, and the import says so', EITHER.filter(([here, file]) => 'name' in run(here, file).patch || !told(here, file)), []);
  const kept = broken.filter(([right, b]) => !takes(b, right));
  eq('a broken name here takes its letters back from the file, or stays and is said', kept.filter(([right, b]) => !told(b, right)), []);
  ok('…it stays only for the two sets of older letters, and in few: about one in seven of those', kept.length < 120 && kept.every(([right, b]) => [swap(MAC, WIN)(right), swap(WIN, MAC)(right)].includes(b)), String(kept.length));
  const TAKEN = ('JosÈ N˙Òez < José Núñez|SofÌa Ib·Òez < Sofía Ibáñez|BegoÒa Y·Òez < Begoña Yáñez|HÈlËne PrÈvÙt < Hélène Prévôt|ConceiÁ„o Simıes < Conceição Simões|JosŽ Nœ–ez < José Núñez|Ra\u0153l Mu–oz < Raúl Muñoz|Le—n R’os < León Ríos|Zo‘ < Zoë|Mu–oz < Muñoz|S¿ren Holm < Søren Holm|OÕBrien < O’Brien|OíBrien < O’Brien|TomÕs Diner < Tom’s Diner|Smith Ð Jones < Smith – Jones|Smith ñ Jones < Smith – Jones|The ÒBigÓ Shop < The “Big” Shop|¡ngel G·lvez < Ángel Gálvez|JosÃ© < José|Jos√© < José|Jos\ufffd N\ufffd\ufffdez < José Núñez|Nguy?n Th? H?nh < Nguyễn Thị Hạnh|Jos\ufffd N\ufffd\ufffdez < José N\ufffd\ufffdez|'
    // …and a name that is only another name, an accent put right or taken off, a capital: the file's, as always
    + 'Èric Dupont < Éric Dupont|ANDRÈ < ANDRÉ|JOSÈ < José|Òscar < Óscar|Müller < Möller|O\'Brien < O’Brien|Zoe < Zoë|Muńoz < Muñoz|Smith < Smith–Jones|Ana < Aní|Café Luna < Cafe Luna|Guess Who < Guess Who?|Ana Ruiz < José Núñez|Ana-Maria? < Ana-María|Café? < Caf\ufffd Luna').split('|').map((x) => x.split(' < '));
  eq('the file’s name is taken', TAKEN.filter(([here, file]) => !takes(here, file)).filter(([, file]) => file !== 'Caf\ufffd Luna'), []);
  const STAYS = [['José Núñez', 'Jos\ufffd N\ufffd\ufffdez'], ['José Núñez', 'Jos? N??ez'], ['Ana Ruiz', 'Caf\ufffd'], ['Ana Ruiz', 'Nguy?n Th? H?nh'], ['Ana Ruiz', '??? ?????????'], ['Ana Ruiz', 'JosÃ© NÃºÃ±ez'], ['Ana Ruiz', 'JosŽ Nœ–ez'], ['Ana Ruiz', 'TomÕs Diner'], ['José', 'Jos\ufffd\ufffd'], ['José', 'Jose\ufffd'], ['Pizzeria Libertà', 'Pizzeria LibertÃ'], ['Ángel', 'Ãngel'], ['María', 'MarÃa'], ['Łukasz Wójcik', '?ukasz W—jcik'], ['Smith-Jönes', 'Smith-J?nes']];
  eq('a right name stays when the file’s has a broken letter, that person’s or another’s, and the import says so', STAYS.filter(([here, file]) => 'name' in run(here, file).patch || !told(here, file)), []);
  // a list opened and saved in the wrong letters twice ("JosÃƒÂ©"), or in one word of a name only
  const TWICE = { 'Windows’, twice': (s) => as('windows-1252')(as('windows-1252')(s)), 'a Mac’s, then Windows’': (s) => as('windows-1252')(as('macintosh')(s)), 'Windows’, then a Mac’s': (s) => as('macintosh')(as('windows-1252')(s)), 'a Mac’s, twice': (s) => as('macintosh')(as('macintosh')(s)) };
  const PEOPLE = ['José Núñez', 'María García', 'Ángel Ruiz', 'Zoë Noël', 'O’Brien José', 'JOSÉ NÚÑEZ', 'Peña’s Diner', 'Łukasz Wójcik'];
  for (const [how, f] of Object.entries(TWICE)) eq(`a name broken twice (${how}) never takes the place of a right one, its own or another’s, and gives way to it`, PEOPLE.filter((n) => 'name' in run(n, f(n)).patch || !told(n, f(n)) || 'name' in run('Ana Bell', f(n)).patch || !takes(f(n), n)), []);
  eq('…nor one with a broken word beside a right one', ['JosÃ© Núñez', 'José NÃºÃ±ez', 'JosŽ Núñez'].filter((b) => 'name' in run('José Núñez', b).patch || !told('José Núñez', b)), []);
  eq('…nor when that word reads well too: nobody can tell, so the name here stays', ['María García < Mar’a García', 'María García < María Garc’a', 'Mar’a García < María García', 'SOFÍA MARÍN < SOFÍA MARÕN'].map((x) => x.split(' < ')).filter(([here, file]) => 'name' in run(here, file).patch || !told(here, file)), []);
  // UTF-8 read wrongly in a name in capitals, where each sign stands where one can ("Ã‘" is "Ñ"), and an "à" that lost its second half
  eq('a broken name in capitals takes nobody’s place', 'JOSE MUÃ‘OZ|ÃšRSULA BELL|Ãšrsula Bell|NICOLÃ’ FERRI|JÃ–RG|BENOÃŽT|FORÃŠT|LE BÅ’UF|Å’uvres & Cie|Æ’RIC|PIÃ™ FORTE|CittÃ Bella|LibertÃƒÂ|Ëœpera Prima|Maison Ã\xa0 louer'.split('|').filter((b) => 'name' in run('Ana Bell', b).patch || !told('Ana Bell', b)), []);
  eq('a right name with a capital or a sign in an odd place stays beside one that is surely broken, and that is said', ['DeÁngelo Bell', '¡viva méxico!', 'Uñas ñ'].flatMap((n) => Object.values(TWICE).map((f) => [n, f(n)])).concat([['DeÁngelo Bell', 'Nguy\ufffdn Bell'], ['DeÁngelo Bell', 'JosÃ© Bell']]).filter(([here, file]) => 'name' in run(here, file).patch || !told(here, file)), []);
  eq('a right one does, with an accent before an apostrophe, a mark or a dash, with the hard space a web page copies, and with an ª', ['JOSÉ’S DINER', 'IRMÃ’S BAKERY', 'BLÅ’S BAR', 'BLÅ–GUL', 'CAFÉ™', 'CAFÉ–BAR', '“MAÇÔ', 'ANA KRÍŽ', 'JOSÉ\xa0RUIZ', 'José\xa0Ruiz', 'CAFÉ\xa0BAR', 'Groß\xa0Haus', 'Mª José', 'mª josé', 'dª ana'].filter((n) => !takes('Ana Bell', n) || told('Ana Bell', n)), []);
  eq('the same name with a space more or less, or a hard one, is no broken one', [['José\xa0Ruiz', 'José Ruiz'], ['José Ruiz', 'José\xa0Ruiz'], ['José  Ruiz', 'José Ruiz'], ['Ana  Bell?', 'Ana Bell?'], ['Peña’s  Café', 'Peña’s Café']].filter(([here, file]) => !takes(here, file) || told(here, file)), []);
  let pairs = 0; const refused = []; for (const x of FORMS) for (const y of FORMS) { if (x.normalize('NFC') === y.normalize('NFC')) continue; pairs++; if (!takes(x, y) || run(x, y).unread.length) refused.push(x + ' < ' + y); }
  eq(`no right name is ever refused for another right one (${pairs} pairs)`, refused, []);
}
{ // the same in the business, a field of their own, a tag and a note
  const NAMES = ['María García', 'Sofía Muñoz', 'Raúl Peña', 'Ángel Ruiz', 'Søren Holm'];
  const read = (await rowsOf(mac(list([['Name', 'Email'], ...NAMES.map((n, i) => [n, `p${i}@example.com`])])))).slice(1).map((r) => r[0]);
  eq('a Mac’s list of names like María, Muñoz and Ángel comes in as Windows’ letters, which the sheet asks about', read, ['Mar’a Garc’a', 'Sof’a Mu–oz', 'Raœl Pe–a', 'çngel Ruiz', 'S¿ren Holm']);
  const opened = (s) => new TextDecoder('windows-1252').decode(utf8(s));
  const { patch, unread } = L.importChanges(was, { company: 'Pe–a CafŽ', job_title: 'Due–o', address: { street: '12 Ca–on Dr', city: 'Glendale' }, tags: ['ni–os', 'CafŽ', opened('Café')], notes: 'Llam— en mayo', custom: { barrio: 'Pe–a' } });
  eq('nothing of theirs gives way to it: not the business, the address, a tag, a note or a field of their own', [patch, unread], [{}, ['company', 'job_title', 'address', 'custom']]);
  eq('a tag with its letters right joins a broken one, and a new tag joins the rest', L.importChanges({ tags: ['ni–os', 'café'] }, { tags: ['niños', 'caf\ufffd', 'maría'] }).patch.tags, ['ni–os', 'café', 'niños', 'maría']);
  eq('a link with a “?” in it is a value like any other', L.importChanges({ found_via: 'site.example/a?b=1', custom: { link: 'https://a.example/?x=1' } }, { found_via: 'site.example/a?c=2', custom: { link: 'https://a.example/p?y=2' } }).patch, { found_via: 'site.example/a?c=2', custom: { link: 'https://a.example/p?y=2' } });
  eq('a note is no second one when its emoji came back as “??”, as Excel writes one, or as a “�” for each byte', ['Llam? ??', 'Llam\ufffd \ufffd', 'Llam\ufffd\ufffd \ufffd\ufffd\ufffd\ufffd'].filter((f) => 'notes' in L.importChanges({ notes: 'Llamó 😀' }, { notes: f }).patch), []);
  const t0 = performance.now(), many = { tags: Array.from({ length: 12 }, (_, i) => `niños del año ${i}`), notes: 'Habló con María sobre el menú. '.repeat(60) }; for (let i = 0; i < 500; i++) L.importChanges(many, { tags: many.tags.map((t) => t.replace('ñ', 'ã')), notes: many.notes.replace('ó', '?') });
  // a note in Chinese or Thai is one word of hundreds of letters, and a list can bring it back as so many "?"
  for (const [what, text] of [['Chinese', '客户打电话询问新网站的报价并希望在月底之前收到回复'], ['Thai', 'ลูกค้าโทรมาถามเรื่องเว็บไซต์ใหม่และขอใบเสนอราคา']]) { const note = text.repeat(80).slice(0, 2000), words = 'Habló con María sobre el menú. '.repeat(70).slice(0, 2000), took = (n, f) => { let best = 1e9; for (let i = 0; i < 3; i++) { const from = performance.now(); L.importChanges({ notes: n }, { notes: f }); best = Math.min(best, performance.now() - from); } return best; };
    const long = took(note, '?'.repeat(2000)), plain = took(words, words.replace(/ó/g, '?')); ok(`a note of 2,000 letters in ${what} takes about as long as one in Spanish`, long < plain * 60 + 20, `${long.toFixed(1)} ms, and ${plain.toFixed(1)} ms`); }
  const ms = performance.now() - t0; ok('500 people with twelve accented tags and a long note each take no time to speak of', ms < 6000, ms.toFixed(0) + ' ms'); console.log(`        ${ms.toFixed(0)} ms`);
}

// ═══ the table of addresses: one address is one thing, and two are never mixed ═══
{ const HOME = { street: '5 Oak Ave', city: 'Burbank', state: 'CA', zip: '91502' }, CANYON = { street: '12 Cañon Dr', city: 'Glendale', state: 'CA', zip: '91203' }, L_ = '\ufffd', STAY = 'stays, and is said';
  const at = (street, city, state, zip) => Object.fromEntries(Object.entries({ street, city, state, zip }).filter(([, v]) => v));
  const TABLE = [
    ['moved, to a street with a lost letter', HOME, at(`12 Ca${L_}on Dr`, 'Glendale', 'CA', '91203'), STAY],
    ['moved, to a town with one', HOME, at('88 Foothill Blvd', `La Ca${L_}ada`, 'CA', '91011'), STAY],
    ['moved, to a street none of whose letters is left, as long as the one here', { ...HOME, street: '7 Elm Ave' }, at('7 ??? ???', 'Yerevan', '', '0010'), STAY],
    ['moved, from a street in Cyrillic to one that is only “?”', { ...HOME, street: '5 Дуб' }, at('5 ???', 'Yerevan', '', '0010'), STAY],
    ['…with “�” for each', { ...HOME, street: '7 Elm Ave' }, at(`7 ${L_.repeat(3)} ${L_.repeat(3)}`, 'Glendale', 'CA', '91203'), STAY],
    ['moved, to a street one lost letter away from the one here', { ...HOME, street: '9 Ana Way' }, at(`9 A${L_}a Way`, 'Glendale', 'CA', '91203'), STAY],
    ['here a street with a lost letter, there one that may be another, in a town with one', { street: `9 A${L_}a Way`, zip: '91502' }, at('9 Ana Way', `La Ca${L_}ada`), STAY],
    ['moved, the street broken twice', HOME, at('12 CaÃƒÂ±on Dr', 'Glendale', 'CA', '91203'), STAY],
    ['moved, both', HOME, at(`12 Ca${L_}on Dr`, `La Ca${L_}ada`, 'CA', '91011'), STAY],
    ['moved, the letter turned into “?”', HOME, at('12 Ca?on Dr', 'Glendale', 'CA', '91203'), STAY],
    ['moved, read as another program’s letters', HOME, at('12 Ca–on Dr', 'Glendale', 'CA', '91203'), STAY],
    ['only a street, and a letter lost in it', HOME, at(`12 Ca${L_}on Dr`), STAY],
    ['only a town, and a letter lost in it', { ...HOME, city: 'La Cañada' }, at('', `La Ca${L_}ada`, 'CA', '91011'), STAY],
    ['the same street, in another town with a lost letter', HOME, at('5 Oak Ave', `La Ca${L_}ada`, 'CA', '91011'), STAY],
    ['the same address, a letter lost', CANYON, at(`12 Ca${L_}on Dr`, 'Glendale', 'CA', '91203'), STAY],
    ['the same street, and no zip in the file', CANYON, at('12 Ca–on Dr', 'Glendale'), STAY],
    ['the same street but one letter, and it isn’t the lost one', CANYON, at(`14 Ca${L_}on Dr`, 'Glendale', 'CA', '91203'), STAY],
    ['the same street, its zip new', at('12 Cañon Dr', 'Glendale'), at(`12 Ca${L_}on Dr`, 'Glendale', '', '91203'), at('12 Cañon Dr', 'Glendale', '', '91203')],
    ['…its zip another one', CANYON, at('12 Ca?on Dr', 'Glendale', 'CA', '91206'), { ...CANYON, zip: '91206' }],
    ['…in another town: the file’s address, its street with its letters', CANYON, at(`12 Ca${L_}on Dr`, 'Burbank', 'CA', '91502'), at('12 Cañon Dr', 'Burbank', 'CA', '91502')],
    ['…and never this town’s zip beside that town’s name', CANYON, at(`12 Ca${L_}on Dr`, 'Burbank'), at('12 Cañon Dr', 'Burbank')],
    ['the file has the letters right and the one here lost them', at(`12 Ca${L_}on Dr`, 'Glendale'), at('12 Cañon Dr', 'Glendale', 'CA', '91203'), CANYON],
    ['moved, and every letter whole: the file’s, all of it', HOME, at('12 Cañon Dr', 'Glendale', '', '91203'), at('12 Cañon Dr', 'Glendale', '', '91203')],
    ['nothing here yet: the file’s, lost letter and all', {}, at(`12 Ca${L_}on Dr`, 'Glendale'), at(`12 Ca${L_}on Dr`, 'Glendale')],
  ];
  const answer = (here, file) => { const { patch, unread } = L.importChanges({ address: here }, { address: file }); return patch.address || (unread.join() === 'address' ? STAY : 'stays, and nothing is said'); };
  for (const [what, here, file, want] of TABLE) eq(`an address: ${what}`, answer(here, file), want);
  // every mix of two addresses, each part whole, broken or missing: what comes out is one of the two, or the same street's
  const parts = { street: ['5 Oak Ave', '12 Cañon Dr', `12 Ca${L_}on Dr`, '12 Ca–on Dr', ''], city: ['Burbank', 'La Cañada', `La Ca${L_}ada`, ''], zip: ['91502', '91011', ''] }, mixed = [], all = [];
  for (const street of parts.street) for (const city of parts.city) for (const zip of parts.zip) all.push(at(street, city, '', zip));
  const letters = (s) => String(s || '').replace(/Ca.(on|ada)/, 'Cañ$1'), from = (out, one) => ['street', 'city', 'zip'].every((k) => !out[k] || letters(out[k]) === letters(one[k]));
  for (const here of all) for (const file of all) { const out = answer(here, file); if (typeof out !== 'string' && !from(out, file) && !(from(out, { ...here, ...file }) && letters(here.street) === letters(file.street) && ['city', 'zip'].every((k) => !here[k] || !file[k] || letters(here[k]) === letters(file[k])))) mixed.push([here, file, out]); }
  eq(`no import ever puts half of one address beside half of another (${all.length * all.length} tried)`, mixed.slice(0, 5), []);
}
eq('what the import says of it: how many, and whose', [
  L.unreadWords([{ who: 'Ana Bell', what: ['address'] }]),
  L.unreadWords([{ who: 'Ana Bell', what: ['address'] }, { who: 'Marcus Hill', what: ['address'] }]),
  L.unreadWords([{ who: 'Ana Bell', what: ['name', 'company', 'address', 'custom'] }, { who: 'Marcus Hill', what: ['name'] }, { who: 'Bo', what: ['job_title'] }, { who: 'Cy', what: ['name'] }, { who: 'Di', what: ['name'] }]),
], ['1 address had letters we couldn’t read for sure, so it stays as it was: Ana Bell.', '2 addresses had letters we couldn’t read for sure, so they stay as they were: Ana Bell and Marcus Hill.',
  '5 names, 1 address and 2 other details had letters we couldn’t read for sure, so they stay as they were: Ana Bell, Marcus Hill, Bo and 2 more.']);

{ // the whole way: a list from Outlook, then one whose letters were lost before it was saved, over the same two people
  const SITE = '11111111-1111-4111-8111-111111111111', site = { id: SITE, client_id: '22222222-2222-4222-8222-222222222222', status: 'live', edition: 'presence' };
  const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333333', email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  const person = (n, extra) => ({ id: `aaaaaaaa-0000-4000-8000-00000000000${n}`, site_id: SITE, name: '', email: '', phone: '', company: '', notes: '', custom: {}, client_id: null, found_via: '', job_title: '', phone2: '', address: {}, tags: [], deleted_at: null, ...extra });
  db.reset({ presence_contacts: [person(1, { name: 'José Núñez', email: 'jose@example.com', company: 'Peña Café' }), person(2, { name: 'Zoe', email: 'zoe@example.com' })], presence_contact_imports: [], presence_contact_import_rows: [], presence_contact_fields: [] });
  let says; const send = async (bytes) => {
    const [head, ...people] = await rowsOf(bytes), at = (k) => head.indexOf(k);
    const rows = people.map((r) => ({ name: r[at('Name')], email: r[at('Email')], phone: r[at('Phone')], company: r[at('Company')] }));
    const r = await M.handleContactImports(new Request('https://fn.test/functions/v1/presence/sales/contacts/imports', { method: 'POST', body: JSON.stringify({ file_name: 'list.csv', on_existing: 'update', rows }) }), site, owner, {});
    const { data } = await r.json(); says = data?.unread; return data?.counts;
  };
  const names = () => db.tables.presence_contacts.map((c) => [c.name, c.company, c.phone]);
  const first = await send(windows(list(PEOPLE)));
  eq('a list from Outlook updates two people, their names whole', [first, names()], [{ added: 0, updated: 2, existed: 0, failed: 0, notes_cut: 0 }, [['José Núñez', 'Peña Café', '818 555 0142'], ['Zoë O’Brien', 'Café “Ñandú”', '818 555 0143']]]);
  eq('…and nothing is left to say', says, undefined);
  await send(utf8(list([PEOPLE[0], ['Jos\ufffd N\ufffd\ufffdez', 'jose@example.com', '818 555 0177', 'Pe\ufffda Caf\ufffd'], ['Caf\ufffd Nuevo', 'nuevo@example.com', '', '']])));
  eq('a list that lost its letters before it was saved changes the phone and not the name; a new person still comes in', names().filter((_, i) => i !== 1), [['José Núñez', 'Peña Café', '818 555 0177'], ['Caf\ufffd Nuevo', '', '']]);
  eq('…and the answer says what stayed, and whose', says, '2 names had letters we couldn’t read for sure, so they stay as they were: José Núñez.');
}

console.log(`\n════ IMPORT LETTERS 420: ${pass} passed, ${fail} failed ════`);
if (fail) Deno.exit(1);
