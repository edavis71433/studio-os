import { test, expect, type Page } from '@playwright/test';
import { gzipSync } from 'node:zlib';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import { headerAction } from './helpers/page-header';

// Builder item 795: an Excel file (.xlsx) goes into the import sheet as it is. The sheet that
// Contacts, Customers and Pipeline share (import-sheet.js) took only a .csv, so a person with a
// spreadsheet had to save it as one first. excel-reader.js turns the file into the same rows the CSV
// reader makes; everything after that (the columns, the checks, the preview, the 500-row limit) is
// the sheet's own, unchanged.
// Every workbook here is built in this file, part by part, the way Excel, Google Sheets, Numbers and
// other tools write one. Every name, address and number is made up.

// ── a zip, written by hand ──
// a .gz is the same squeezed bytes between ten bytes of heading and the two numbers a zip wants: its check number, then its size
const squeeze = (b: Buffer) => { const gz = gzipSync(b); return { data: gz.subarray(10, -8), crc: gz.readUInt32LE(gz.length - 8) }; };
const num = (bytes: number, n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.subarray(0, bytes); };
interface ZipHow {
  stored?: boolean;     // kept as it is, not squeezed
  streamed?: boolean;   // written as it was made: the sizes come after each part (Java and .NET tools)
  big?: boolean;        // the long form of every size and place, needed or not (Java's streaming writer)
  says?: number;        // the unpacked size the file claims for every part, true or not
  spoil?: string;       // a part whose words were changed after its check number was worked out
}
function zip(parts: Record<string, string | Buffer | null>, how: ZipHow = {}): Buffer {
  const files: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(parts)) {
    if (body === null) continue;
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8'), { data: tight, crc } = squeeze(raw);
    const kept = name === how.spoil ? Buffer.from(raw.toString('latin1').replace(/7/g, '9'), 'latin1') : raw;
    const data = how.stored ? kept : kept === raw ? tight : squeeze(kept).data, n = Buffer.from(name, 'utf8'), LONG = 0xffffffff;
    const method = num(2, how.stored ? 0 : 8), flags = num(2, how.streamed ? 8 : 0), date = num(4, 0x5c990000), size = how.says ?? raw.length;
    const long = how.big ? Buffer.concat([num(2, 1), num(2, 24), num(8, size), num(8, data.length), num(8, at)]) : Buffer.alloc(0);
    const sizes = (a: number, b: number) => (how.big ? [num(4, LONG), num(4, LONG)] : [num(4, a), num(4, b)]);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), num(2, 20), flags, method, date, num(4, how.streamed ? 0 : crc), ...(how.streamed ? sizes(0, 0) : sizes(data.length, size)), num(2, n.length), num(2, long.length), n, long]);
    const after = how.streamed ? Buffer.concat([Buffer.from('PK\x07\x08', 'latin1'), num(4, crc), num(4, data.length), num(4, size)]) : Buffer.alloc(0);
    dir.push(Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), num(2, 20), num(2, 20), flags, method, date, num(4, crc), ...sizes(data.length, size), num(2, n.length), num(2, long.length), num(2, 0), num(2, 0), num(2, 0), num(4, 0), num(4, how.big ? LONG : at), n, long]));
    files.push(local, data, after); at += local.length + data.length + after.length;
  }
  const list = Buffer.concat(dir);
  // the long form has a second ending of its own, between the list and the usual one
  const longEnd = how.big ? Buffer.concat([Buffer.from('PK\x06\x06', 'latin1'), num(8, 44), num(2, 45), num(2, 45), num(8, 0), num(8, dir.length), num(8, dir.length), num(8, list.length), num(8, at), Buffer.from('PK\x06\x07', 'latin1'), num(4, 0), num(8, at + list.length), num(4, 1)]) : Buffer.alloc(0);
  return Buffer.concat([...files, list, longEnd, Buffer.from('PK\x05\x06', 'latin1'), num(4, 0), num(2, dir.length), num(2, dir.length), num(4, list.length), num(4, at), num(2, 0)]);
}

// ── a workbook, written by hand ──
/** Words, a number, true or false, nothing at all, or a cell spelled out: `v` its saved value as the
 *  file holds it, `f` its formula, `s` its format (a place in `formats`, from 1), `t` its kind,
 *  `si` marked-up words kept in the shared list, `is` the same kept in the cell itself. */
type Cell = string | number | boolean | null | { v?: string | number; f?: string; s?: number; t?: string; si?: string; is?: string; r?: string };
interface Sheet { name: string; rows: Cell[][]; state?: 'hidden' | 'veryHidden' }
interface BookHow { formats?: Array<number | string>; mac1904?: boolean; zip?: ZipHow; parts?: Record<string, string | Buffer | null>; tidy?: (xml: string) => string }   // parts: in place of the usual ones, null for gone
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letters = (i: number): string => (i > 25 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
const PACK = 'http://schemas.openxmlformats.org/package/2006/relationships';
function workbook(what: Sheet[] | Cell[][], o: BookHow = {}): Buffer {
  const sheets: Sheet[] = Array.isArray(what[0]) ? [{ name: 'Sheet1', rows: what as Cell[][] }] : (what as Sheet[]);
  const shared: string[] = [], tidy = o.tidy || ((x: string) => x);
  const words = (si: string) => { const i = shared.indexOf(si); return i < 0 ? shared.push(si) - 1 : i; };
  const cell = (c: Cell, ref: string): string => {
    if (c === null) return '';
    if (typeof c === 'string') return `<c r="${ref}" t="s"><v>${words(`<t xml:space="preserve">${esc(c)}</t>`)}</v></c>`;
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
    if (typeof c === 'boolean') return `<c r="${ref}" t="b"><v>${c ? 1 : 0}</v></c>`;
    const kind = c.t || (c.si !== undefined ? 's' : c.is !== undefined ? 'inlineStr' : '');
    const v = c.si !== undefined ? words(c.si) : c.v;
    return `<c${c.r === '' ? '' : ` r="${c.r || ref}"`}${c.s ? ` s="${c.s}"` : ''}${kind ? ` t="${kind}"` : ''}>${c.f !== undefined ? `<f>${esc(c.f)}</f>` : ''}${c.is !== undefined ? `<is>${c.is}</is>` : ''}${v === undefined ? '' : `<v>${esc(String(v))}</v>`}</c>`;
  };
  const files = sheets.map((sh) => HEAD + tidy(`<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetData>${sh.rows.map((r, y) => `<row r="${y + 1}" spans="1:9">${r.map((c, x) => cell(c, letters(x) + (y + 1))).join('')}</row>`).join('')}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`));
  const formats = o.formats || [], own = formats.map((f, i) => (typeof f === 'string' ? `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>` : '')).join('');
  // the sheets' files are numbered back to front, so only the workbook's own list says which comes first
  const file = (i: number) => `worksheets/sheet${sheets.length - i}.xml`;
  return zip({
    '[Content_Types].xml': HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': HEAD + tidy(`<Relationships xmlns="${PACK}"><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': HEAD + tidy(`<workbook xmlns="${MAIN}" xmlns:r="${REL}"><workbookPr${o.mac1904 ? ' date1904="1"' : ''} defaultThemeVersion="166925"/><sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 4}"${sh.state ? ` state="${sh.state}"` : ''} r:id="rId${i + 11}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': HEAD + tidy(`<Relationships xmlns="${PACK}">${sheets.map((_, i) => `<Relationship Id="rId${i + 11}" Type="${REL}/worksheet" Target="${file(i)}"/>`).join('')}<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/sharedStrings" Target="/xl/sharedStrings.xml"/></Relationships>`),
    'xl/styles.xml': HEAD + tidy(`<styleSheet xmlns="${MAIN}"><numFmts count="${formats.length}">${own}</numFmts><cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs><cellXfs count="${formats.length + 1}"><xf numFmtId="0"/>${formats.map((f, i) => `<xf numFmtId="${typeof f === 'string' ? 164 + i : f}" applyNumberFormat="1"/>`).join('')}</cellXfs><dxfs count="1"><dxf><numFmt numFmtId="164" formatCode="yyyy"/></dxf></dxfs></styleSheet>`),
    'xl/sharedStrings.xml': HEAD + tidy(`<sst xmlns="${MAIN}" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((s) => `<si>${s}</si>`).join('')}</sst>`),
    ...Object.fromEntries(files.map((x, i) => ['xl/' + file(i), x])),
    ...(o.parts || {}),
  }, o.zip);
}
/** The number Excel keeps for a day (days since the end of 1899). */
const serial = (ymd: string) => (Date.parse(ymd + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86_400_000;
/** The container an old .xls, and an .xlsx with a password, is kept in: its mark, then its list of parts. */
const oldContainer = (...names: string[]) => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504), ...['Root Entry', ...names].map((n) => { const e = Buffer.alloc(128); e.write(n, 'utf16le'); return e; }), Buffer.alloc(1024, 7)]);

// ── the pages ──
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const zone = (page: Page) => page.locator('#csvZone');
const pick = (page: Page, name: string, buffer: Buffer | string) => zone(page).locator('input[type=file]').setInputFiles({ name, mimeType: /csv$/.test(name) ? 'text/csv' : XLSX, buffer: Buffer.from(buffer as string) });
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
/** Contacts with its import sheet open. What it sends comes back in `sent`, one entry an import. */
async function contacts(page: Page) {
  const sent: Array<{ file_name: string; rows: Array<Record<string, unknown>> }> = [];
  await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/contacts': { data: [], total: 0 }, '/sales/contacts/fields': { data: [] } } });
  await page.route('**/functions/v1/presence/sales/contacts/imports', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill(json({ data: null }));
    const b = route.request().postDataJSON(); sent.push(b);
    return route.fulfill(json({ data: { id: 'imp-1', undo: true, counts: { added: b.rows.length, updated: 0, existed: 0, failed: 0 } } }, 201));
  });
  await page.goto('/contacts.html');
  await openSheet(page);
  return sent;
}
async function openSheet(page: Page, button = '#importCsv') {
  await (await headerAction(page, button)).click();
  await expect(zone(page).locator('input[type=file]')).toBeVisible();
}
/** What the matching step shows for each column: its heading, then its first value. */
const shown = async (page: Page) => {
  await expect(zone(page).locator('.dds-csvmap')).toBeVisible();
  return Object.fromEntries(await zone(page).locator('.dds-csvmap tbody tr').evaluateAll((trs) => trs.map((tr) => [tr.children[0].textContent, tr.children[1].textContent])));
};
const importAll = async (page: Page, n: number) => {
  await zone(page).getByRole('button', { name: `Import ${n}`, exact: true }).click();
  await expect(zone(page).locator('input[type=file]')).toHaveCount(0);   // the sheet closes when it's done
  await settled(page);   // …and the page reads its list again: a test that ended before that sent the read past its stand-ins
};

test.beforeEach(async ({ page }) => { await pinClock(page); });

test.describe('item 795: an Excel file goes in as it is', () => {
  test('Contacts: the same people come in from an Excel file as from the same list saved as a CSV', async ({ page }) => {
    const sent = await contacts(page);
    // phones and a postcode kept as numbers, the way Excel and Google Sheets keep them, with gaps in the rows
    await pick(page, 'clients.xlsx', workbook([
      ['First Name', 'Last Name', 'Email', 'Phone', 'Company', 'Street', 'City', 'State', 'ZIP', 'Notes'],
      ['Ana', 'Ruiz', 'Ana@Harbor.example', { v: '8185550142' }, 'Harbor Lane Bakery', '12 Elm St', 'Boston', 'MA', { v: '2134', s: 1 }, 'Likes "sourdough", and <b>rye</b>'],
      ['Bo', null, 'bo@northside.example', { v: '8.185550177E9' }, null, null, 'Glendale', null, { v: '91203.0' }],
      [null, null, null],
      ['Cy', 'Moss', null, null, null, null, null, null, null, 'two lines\nof notes'],
    ], { formats: ['00000'] }));
    await expect(zone(page).locator('.dds-csvfile')).toHaveText('clients.xlsx · 3 contacts in the file');
    await importAll(page, 3);
    await openSheet(page);
    await pick(page, 'clients.csv', 'First Name,Last Name,Email,Phone,Company,Street,City,State,ZIP,Notes\r\n'
      + 'Ana,Ruiz,Ana@Harbor.example,8185550142,Harbor Lane Bakery,12 Elm St,Boston,MA,02134,"Likes ""sourdough"", and <b>rye</b>"\r\n'
      + 'Bo,,bo@northside.example,8185550177,,,Glendale,,91203,\r\n,,,,,,,,,\r\nCy,Moss,,,,,,,,"two lines\nof notes"\r\n');
    await importAll(page, 3);
    expect(sent.map((s) => s.file_name)).toEqual(['clients.xlsx', 'clients.csv']);
    expect(sent[0].rows).toEqual(sent[1].rows);
    expect(sent[0].rows).toEqual([
      { name: 'Ana Ruiz', email: 'ana@harbor.example', phone: '8185550142', company: 'Harbor Lane Bakery', notes: 'Likes "sourdough", and <b>rye</b>', address: { street: '12 Elm St', city: 'Boston', state: 'MA', zip: '02134' } },
      { name: 'Bo', email: 'bo@northside.example', phone: '8185550177', address: { street: '', city: 'Glendale', state: '', zip: '91203' } },
      { name: 'Cy Moss', notes: 'two lines\nof notes' },
    ]);
  });

  test('Customers: a file from another tool, its words kept in the cells and its sizes written last', async ({ page }) => {
    const sent: unknown[] = [];
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await page.route('**/functions/v1/presence/sales/customers', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(json({ data: { mode: 'connect', pending: true } })); });
    await page.goto('/customers.html');
    await openSheet(page);
    const say = (s: string): Cell => ({ is: `<t>${s}</t>` });
    await pick(page, 'customers.xlsx', workbook([
      [say('Business'), say('Name'), say('Email')],
      [say('Harbor Lane Bakery &amp; Co'), say('Ana Ruiz'), say('ana@harbor.example')],
      [say('No email here'), say('Bo Lee')],
      [say('Northside Dental'), null, say('new@northside.example')],
    ], { zip: { streamed: true } }));
    await expect(zone(page)).toContainText('2 customers found. First few: Harbor Lane Bakery & Co, Northside Dental');
    await importAll(page, 2);
    expect(sent).toEqual([
      { mode: 'connect', email: 'ana@harbor.example', name: 'Ana Ruiz', business_name: 'Harbor Lane Bakery & Co' },
      { mode: 'connect', email: 'new@northside.example', name: '', business_name: 'Northside Dental' },
    ]);
  });

  test('Pipeline: amounts are the cells’ own numbers, whatever their decimals, and dates come in as days', async ({ page }) => {
    const deals: unknown[] = [];
    await installApp(page, { api: { '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } } });
    await page.route('**/functions/v1/presence/sales/deals', (route) => { if (route.request().method() !== 'POST') return route.fallback(); deals.push(route.request().postDataJSON()); return route.fulfill(json({ data: {} }, 201)); });
    await page.goto('/pipeline.html');
    await openSheet(page, '#importDeals');
    await pick(page, 'deals.xlsx', workbook([
      ['Deal', 'Amount', 'Stage', 'Close date'],
      ['Website rebuild', { v: 2400, s: 1 }, 'Proposal', { v: serial('2026-12-01'), s: 2 }],
      ['Photo day', { v: '298.375', f: 'B2*0.12', s: 1 }, 'Qualified', { v: serial('2027-01-15') + 0.75, s: 3 }],
      ['Menu', { v: '33.333333333333336', f: '100/3' }, null, null],
      ['Sign', '$1,250.50', null, 'March 3, 2027'],
      ['Leaflet', { v: '4.0999999999999996' }],
      ['Mural', '1.200'],   // words, not a number: twelve hundred, as it is in a CSV
    ], { formats: ['"$"#,##0.00', 14, '[$-409]mmmm\\ d\\,\\ yyyy\\ h:mm\\ AM/PM'] }));
    await expect(zone(page)).toContainText('6 deals found');
    await importAll(page, 6);
    const by = (title: string) => deals.find((d) => (d as { title: string }).title === title);
    expect(by('Website rebuild')).toEqual({ title: 'Website rebuild', stage: 'proposal', expected_value_cents: 240000, expected_close: '2026-12-01', source: 'import' });
    expect(by('Photo day')).toEqual({ title: 'Photo day', stage: 'qualified', expected_value_cents: 29838, expected_close: '2027-01-15', source: 'import' });
    expect(by('Menu')).toEqual({ title: 'Menu', stage: 'lead', expected_value_cents: 3333, source: 'import' });
    expect(by('Sign')).toEqual({ title: 'Sign', stage: 'lead', expected_value_cents: 125050, expected_close: '2027-03-03', source: 'import' });
    expect(by('Leaflet')).toEqual({ title: 'Leaflet', stage: 'lead', expected_value_cents: 410, source: 'import' });
    expect(by('Mural')).toEqual({ title: 'Mural', stage: 'lead', expected_value_cents: 120000, source: 'import' });
  });
});

// Builder item 860: 298.375 in a CSV came in as $298,375, and in an Excel file as $298.38. A point with exactly
// three digits after it can be a decimal point or a thousands mark, and only its whole column can tell.
test.describe('item 860: an amount reads the same from a CSV as from an Excel file, and the sheet shows it first', () => {
  type Row = [string, Cell];
  /** Pipeline with its import sheet open; the deals it sends, by name. */
  async function pipeline(page: Page) {
    const sent: Record<string, number> = {};
    await installApp(page, { api: { '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } } });
    await page.route('**/functions/v1/presence/sales/deals', (route) => { if (route.request().method() !== 'POST') return route.fallback(); const b = route.request().postDataJSON(); sent[b.title] = b.expected_value_cents; return route.fulfill(json({ data: {} }, 201)); });
    await page.goto('/pipeline.html');
    await openSheet(page, '#importDeals');
    return sent;
  }
  const book = (rows: Row[]) => workbook([['Deal', 'Amount'], ...rows]);
  const csv = (rows: Array<[string, string]>) => ['Deal,Amount', ...rows.map(([t, v]) => `${t},${/[",]/.test(v) ? `"${v}"` : v}`)].join('\r\n');
  /** The same list as an Excel file, then as the CSV saved from it. What the sheet says, and what is sent, both times. */
  async function bothWays(page: Page, rows: Row[], saved: Array<[string, string]>) {
    const out: Array<{ says: string; sent: Record<string, number> }> = [];
    for (const [name, file] of [['deals.xlsx', book(rows)], ['deals.csv', csv(saved)]] as const) {
      const sent = await pipeline(page);
      await pick(page, name, file);
      await expect(zone(page).getByRole('button', { name: `Import ${rows.length}`, exact: true })).toBeVisible();
      const says = (await zone(page).locator('.dds-csvprev').innerText()).replace(/\s+/g, ' ').trim();
      expect(sent, 'nothing goes in before Import is pressed').toEqual({});
      await importAll(page, rows.length);
      out.push({ says, sent: { ...sent } });
    }
    return out;
  }

  test('298.375 is $298.38 in both, and the sheet says so before anything is sent', async ({ page }) => {
    const [excel, saved] = await bothWays(page,
      [['Website rebuild', 2400], ['Photo day', { v: '298.375', f: 'B2*0.12' }], ['Sign', 950]],
      [['Website rebuild', '2400'], ['Photo day', '298.375'], ['Sign', '950']]);
    expect(saved.sent).toEqual({ 'Website rebuild': 240000, 'Photo day': 29838, Sign: 95000 });
    expect(excel.sent).toEqual(saved.sent);
    for (const s of [excel.says, saved.says]) expect(s).toContain('3 deals found, $3,648.38 in all. First few: Website rebuild $2,400 · Photo day $298.38 · Sign $950');
    expect(saved.says).toContain('Amounts like 298.375 are read as $298.38. If yours means $298,375, write it as 298375 in the file and choose it again.');
    expect(excel.says, 'an Excel number is its own, so there is nothing to ask').not.toContain('Amounts like');
  });

  test('1.200 typed as words is $1,200 in both, beside amounts whose point is a decimal one', async ({ page }) => {
    const [excel, saved] = await bothWays(page,
      [['Website rebuild', 2400], ['Photo day', { v: '298.375', f: 'B2*0.12' }], ['Sign', '$1,250.50'], ['Mural', '1.200']],
      [['Website rebuild', '2400'], ['Photo day', '298.375'], ['Sign', '$1,250.50'], ['Mural', '1.200']]);
    expect(saved.sent).toEqual({ 'Website rebuild': 240000, 'Photo day': 29838, Sign: 125050, Mural: 120000 });
    expect(excel.sent).toEqual(saved.sent);
    for (const s of [excel.says, saved.says]) expect(s).toContain('4 deals found, $5,148.88 in all. First few: Website rebuild $2,400 · Photo day $298.38 · Sign $1,250.50…');
    for (const s of [excel.says, saved.says]) {
      expect(s).toContain('Amounts like 1.200 are read as $1,200. If yours means $1.20, write it as 1.20 in the file and choose it again.');
      expect(s, '$1,250.50 settles what the point in 298.375 is').not.toContain('298.375');
    }
  });

  test('a file that writes every amount with three decimals: 1200.000 is $1,200, and so 1.200 beside it is $1.20', async ({ page }) => {
    const rows: Array<[string, string]> = [['Website rebuild', '1200.000'], ['Photo day', '298.375'], ['Print', '1.200'], ['Stamp', '0.500'], ['Sign', '1,250.500']];
    const [excel, saved] = await bothWays(page, rows, rows);
    expect(saved.sent).toEqual({ 'Website rebuild': 120000, 'Photo day': 29838, Print: 120, Stamp: 50, Sign: 125050 });
    expect(excel.sent).toEqual(saved.sent);
    expect(saved.says, 'the column settles it, so nothing is asked').not.toContain('Amounts like');
  });

  test('a file that marks its thousands with a point keeps them, 1.234 as well as 1.200', async ({ page }) => {
    for (const [asks, rows] of [
      [true, [['Website rebuild', '1.200'], ['Photo day', '1.234'], ['Sign', '950'], ['Fair', '12.500']]],
      [false, [['Website rebuild', '1.200,00'], ['Photo day', '1.234'], ['Sign', '950,00'], ['Fair', '12.500']]],
    ] as Array<[boolean, Array<[string, string]>]>) {
      const [excel, saved] = await bothWays(page, rows, rows);
      expect(saved.sent).toEqual({ 'Website rebuild': 120000, 'Photo day': 123400, Sign: 95000, Fair: 1250000 });
      expect(excel.sent).toEqual(saved.sent);
      for (const s of [excel.says, saved.says]) expect(s.includes('Amounts like 1.200 are read as $1,200.'), 'asked only when nothing in the column settles it').toBe(asks);
    }
  });

  test('two columns of amounts: the first with a value is used, and an Excel number in either is its own', async ({ page }) => {
    const sent = await pipeline(page);
    await pick(page, 'deals.xlsx', workbook([['Deal', 'Budget', 'Amount'], ['Website rebuild', '1.200', { v: '450.125' }], ['Photo day', null, { v: '298.375' }], ['Sign', null, '3.500'], ['Stamp', '05.500', null]]));
    await expect(zone(page).getByRole('button', { name: 'Import 4', exact: true })).toBeVisible();
    await importAll(page, 4);
    // "05.500" can only be five and a half, so Budget's points are decimal ones; Amount's two words and numbers go by their own column
    expect(sent).toEqual({ 'Website rebuild': 120, 'Photo day': 29838, Sign: 350000, Stamp: 550 });
  });

  test('two columns of amounts: “TBD”, “0” or a range in the first gives way to the amount in the second, and the sheet speaks only of a value that stays blank', async ({ page }) => {
    const sent = await pipeline(page), words = zone(page).locator('.dds-csvprev');
    const rows = ['Website rebuild,TBD,6000', 'Photo day,0,"2,500"', 'Sign,$0.00,900', 'Mural,"$5,000 - $8,000",7000', 'Menu,-,"1,200"', 'Card,750,n/a'];
    await pick(page, 'deals.csv', ['Deal,Budget,Amount', ...rows, 'Stamp,n/a,'].join('\r\n'));
    await expect(words).toContainText('7 deals found, $18,350 in all. First few: Website rebuild $6,000 · Photo day $2,500 · Sign $900…');
    await expect(words, 'every range here has its amount beside it, so none is left blank').not.toContainText('is left blank');
    // the same with one deal that has no other amount: that one is named, not the first range in the file
    await pick(page, 'more.csv', ['Deal,Budget,Amount', ...rows, 'Stamp,TBD,"$100 - $200"'].join('\r\n'));
    await expect(words).toContainText('7 deals found, $18,350 in all.');
    await expect(words).toContainText('A cell with more than one number, like $100 - $200, is left blank.');
    await importAll(page, 7);
    expect(sent).toEqual({ 'Website rebuild': 600000, 'Photo day': 250000, Sign: 90000, Mural: 700000, Menu: 120000, Card: 75000, Stamp: 0 });
    await expect(page.locator('.dds-toast, #ddsToast, [role=status]').filter({ hasText: '1 came in without a value' }).first(), 'and it is counted once it is in').toBeVisible();
  });

  test('2.375k is $2,375, never two million', async ({ page }) => {
    const rows: Array<[string, string]> = [['Website rebuild', '2.375k'], ['Photo day', '$1.5k'], ['Sign', '1.250 K']];
    const [excel, saved] = await bothWays(page, rows, rows);
    expect(saved.sent).toEqual({ 'Website rebuild': 237500, 'Photo day': 150000, Sign: 125000 });
    expect(excel.sent).toEqual(saved.sent);
  });

  test('read wrong? The sheet says how to write it, and the file chosen again comes in right', async ({ page }) => {
    const sent = await pipeline(page);
    await pick(page, 'deals.csv', csv([['Website rebuild', '€1.234']]));
    await expect(zone(page)).toContainText('1 deal found, $1.23 in all. First few: Website rebuild $1.23');
    await expect(zone(page)).toContainText('Amounts like €1.234 are read as $1.23. If yours means $1,234, write it as 1234 in the file and choose it again.');
    await pick(page, 'deals.csv', csv([['Website rebuild', '1234']]));
    await expect(zone(page)).toContainText('1 deal found, $1,234 in all. First few: Website rebuild $1,234');
    await expect(zone(page)).not.toContainText('Amounts like');
    await importAll(page, 1);
    expect(sent).toEqual({ 'Website rebuild': 123400 });
  });

  test('won and lost deals stay out, so neither the total nor the button counts them', async ({ page }) => {
    const sent = await pipeline(page), words = zone(page).locator('.dds-csvprev');
    await pick(page, 'deals.csv', 'Deal,Stage,Value\r\nBig job,Closed Won,"30,000"\r\nNew site,Proposal,"1,200"\r\nOld quote,Lost,"4,000"\r\nNew menu,Lead,300\r\n');
    await expect(words).toContainText('2 deals to bring in, $1,500 in all, 2 won or lost skipped. First few: New site $1,200 · New menu $300');
    await expect(words, 'nothing that stays out is listed as going in').not.toContainText(/Big job|Old quote|35,/);
    await importAll(page, 2);
    expect(sent).toEqual({ 'New site': 120000, 'New menu': 30000 });
    await expect(page.locator('.dds-toast, #ddsToast, [role=status]').filter({ hasText: '2 deals added · 2 won or lost skipped.' }).first()).toBeVisible();
    // the same with no amounts, then a file with nothing else in it
    await openSheet(page, '#importDeals');
    await pick(page, 'names.csv', 'Deal,Stage\r\nBig job,Won\r\nNew site,Proposal\r\n');
    await expect(words).toContainText('1 deal to bring in, 1 won or lost skipped. First few: New site');
    await pick(page, 'done.csv', 'Deal,Stage,Value\r\nBig job,Won,"30,000"\r\nOld quote,Lost,"4,000"\r\n');
    await expect(words).toHaveText('2 deals in the file, 2 won or lost skipped.');
    await expect(zone(page).getByRole('button', { name: /^Import/ })).toHaveCount(0);
  });

  test('a file of more than 500 says what the first 500 come to', async ({ page }) => {
    await pipeline(page);
    const rows = Array.from({ length: 522 }, (_, i) => `Job ${i + 1},${i < 2 ? 'Won' : 'Lead'},100`);
    await pick(page, 'deals.csv', ['Deal,Stage,Value', ...rows].join('\r\n'));
    await expect(zone(page).locator('.dds-csvprev')).toContainText('522 deals in the file, 2 won or lost skipped — this imports the first 500, $50,000 in all. Put the other 20 in a second file and import that. First few: Job 3 $100 · Job 4 $100 · Job 5 $100…');
    await expect(zone(page).getByRole('button', { name: 'Import 500', exact: true })).toBeVisible();
  });

  test('two amounts in one cell, “$5,000 - $8,000”: the value is left blank, and the sheet says so', async ({ page }) => {
    const rows: Array<[string, string]> = [['Website rebuild', '$5,000 - $8,000'], ['Photo day', '5-10k'], ['Sign', '$900 to $1k'], ['Mural', '$1,200 + $50 a month'], ['Menu', '1.200 - 1.500'], ['Card', '1 200 – 1 500'], ['Poster', '5,000 (3 pages)'], ['Fair', '2,500'], ['Refund', '-12.5'], ['Banner', '1 200,50 €'], ['Sticker', '']];
    const [excel, saved] = await bothWays(page, rows, rows);
    // they come in as a row with an empty cell does, never as the digits of both numbers run together
    const blank = saved.sent.Sticker;
    expect(blank).toBe(0);
    expect(saved.sent).toStrictEqual({ 'Website rebuild': blank, 'Photo day': blank, Sign: blank, Mural: blank, Menu: blank, Card: blank, Poster: blank, Fair: 250000, Refund: 1250, Banner: 120050, Sticker: blank });
    expect(excel.sent).toStrictEqual(saved.sent);
    for (const s of [excel.says, saved.says]) {
      expect(s).toContain('11 deals found, $3,713 in all. First few: Website rebuild · Photo day · Sign…');
      expect(s).toContain('A cell with more than one number, like $5,000 - $8,000, is left blank. Write one amount there and choose the file again, or add it on the deal later.');
    }
  });

  test('a “2.5k” in the column settles nothing for the rest, so 1.125 beside it is asked about', async ({ page }) => {
    const rows: Array<[string, string]> = [['Website rebuild', '2.5k'], ['Photo day', '1.125']];
    const [excel, saved] = await bothWays(page, rows, rows);
    expect(saved.sent).toEqual({ 'Website rebuild': 250000, 'Photo day': 113 });
    expect(excel.sent).toEqual(saved.sent);
    for (const s of [excel.says, saved.says]) expect(s).toContain('Amounts like 1.125 are read as $1.13. If yours means $1,125, write it as 1125 in the file and choose it again.');
  });

  test('a column whose cents come after a comma: 298,375 there is $298.38, and 1,200 is still $1,200', async ({ page }) => {
    test.slow();   // the page is opened eight times
    for (const [want, ask, rows] of [
      [{ 'Website rebuild': 120050, 'Photo day': 29838, Sign: 95000 }, 'Amounts like 298,375 are read as $298.38. If yours means $298,375, write it as 298375 in the file and choose it again.', [['Website rebuild', '1.200,50'], ['Photo day', '298,375'], ['Sign', '950,00']]],
      [{ 'Website rebuild': 95050, Mural: 120000 }, 'Amounts like 1,200 are read as $1,200. If yours means $1.20, write it as 1.20 in the file and choose it again.', [['Website rebuild', '950,50'], ['Mural', '1,200']]],
      [{ 'Website rebuild': 95050, Mural: 234500 }, 'Amounts like 2,345 are read as $2,345. If yours means $2.35, write it as 2.35 in the file and choose it again.', [['Website rebuild', '950,50'], ['Mural', '2,345']]],   // one slip in an American list
      [{ 'Website rebuild': 120050, 'Photo day': 29837500 }, '', [['Website rebuild', '1,200.50'], ['Photo day', '298,375']]],   // the usual American column: a comma is its thousands
    ] as Array<[Record<string, number>, string, Array<[string, string]>]>) {
      const [excel, saved] = await bothWays(page, rows, rows);
      expect(saved.sent).toEqual(want);
      expect(excel.sent).toEqual(want);
      for (const s of [excel.says, saved.says]) { if (ask) expect(s).toContain(ask); else expect(s).not.toContain('Amounts like'); }
    }
  });

  test('deals with no amounts are listed by name alone', async ({ page }) => {
    await pipeline(page);
    await pick(page, 'deals.csv', 'Deal\r\nWebsite rebuild\r\nPhoto day\r\n');
    await expect(zone(page)).toContainText('2 deals found. First few: Website rebuild, Photo day');
    await expect(zone(page)).not.toContainText('$');
  });
});

test.describe('item 795: every kind of cell comes out as it was typed', () => {
  // each column is one case: its heading, the cell as the file holds it, and what must be shown
  const read = async (page: Page, cases: Array<[string, Cell, string]>, how: BookHow = {}) => {
    await contacts(page);
    await pick(page, 'kinds.xlsx', workbook([['Name', ...cases.map((c) => c[0])], ['Ana Ruiz', ...cases.map((c) => c[1])]], how));
    expect(await shown(page)).toEqual({ Name: 'Ana Ruiz', ...Object.fromEntries(cases.map((c) => [c[0], c[2]])) });
  };

  test('words, numbers, true and false, formulas, and cells with nothing in them', async ({ page }) => {
    await read(page, [
      ['Shared words', 'Tea & <i>cake</i>', 'Tea & <i>cake</i>'],
      ['Half in bold', { si: '<r><rPr><b/></rPr><t>Harbor </t></r><r><t>Lane</t></r>' }, 'Harbor Lane'],
      ['Reading aid left out', { si: '<t>山田</t><rPh sb="0" eb="2"><t>ヤマダ</t></rPh><phoneticPr fontId="1"/>' }, '山田'],
      ['Words in the cell', { is: '<t>Inline</t>' }, 'Inline'],
      ['Marked-up words in the cell', { is: '<r><t>In </t></r><r><t>line</t></r>' }, 'In line'],
      ['Coded characters', { si: '<t>a_x000D_b_x0007_c_x005F_x0041_</t>' }, 'a\nbc_x0041_'],   // a line's end, a bell nobody can see, and words that only look coded
      ['Phone', { v: '8185550142' }, '8185550142'],
      ['Phone from Google Sheets', { v: '8.185550142E9' }, '8185550142'],
      ['Phone with a phone format', { v: '8185550142', s: 1 }, '8185550142'],
      ['Phone typed as words', '(818) 555-0142', '(818) 555-0142'],
      ['Long number', { v: '1234567890123456' }, '1234567890123456'],
      ['Very long number', { v: '1.2345678901234501E+19' }, '12345678901234500000'],
      ['Postcode', { v: '2134', s: 2 }, '02134'],
      ['Postcode with four more', { v: '21340456', s: 3 }, '02134-0456'],
      ['Postcode with words around it', { v: '2134', s: 7 }, 'ZIP; 02134'],
      ['Postcode typed as words', '02134', '02134'],
      ['Whole number', 12, '12'],
      ['Whole number from Google Sheets', { v: '12.0' }, '12'],
      ['Decimal', { v: '4.0999999999999996' }, '4.1'],
      ['Tiny number', { v: '1.0000000000000001E-5' }, '0.00001'],
      ['Below zero', -7.5, '-7.5'],
      ['Money', { v: 2400, s: 4 }, '2400'],
      ['Share', { v: '0.15', s: 5 }, '15%'],
      ['Share with decimals', { v: '0.075', s: 6 }, '7.5%'],
      ['Yes', true, 'TRUE'],
      ['No', false, 'FALSE'],
      ['Sum', { f: 'SUM(A1:A9)', v: '42' }, '42'],
      ['Joined words', { f: 'A2&" "&B2', v: 'Ana Ruiz', t: 'str' }, 'Ana Ruiz'],
      ['Formula with no saved value', { f: 'NOW()' }, ''],
      ['Formula in error', { f: '1/0', v: '#DIV/0!', t: 'e' }, ''],
      ['Colored but empty', { s: 4 }, ''],
      ['Nothing', null, ''],
      ['Last', 'end', 'end'],
    ], { formats: ['[<=9999999]###\\-####;\\(###\\)\\ ###\\-####', '00000', '00000\\-0000', '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', 9, '0.0%', '"ZIP; "00000;"none"'] });
  });

  test('dates come out as year, month, day, in every way a date can be shown', async ({ page }) => {
    const day = serial('2026-03-09');
    await read(page, [
      ['Short date', { v: day, s: 1 }, '2026-03-09'],
      ['Date and time', { v: day + 0.999, s: 2 }, '2026-03-09'],
      ['Year first', { v: day, s: 3 }, '2026-03-09'],
      ['Month in words', { v: day, s: 4 }, '2026-03-09'],
      ['Month and year', { v: day, s: 5 }, '2026-03-09'],
      ['German', { v: day, s: 6 }, '2026-03-09'],
      ['Japanese', { v: day, s: 7 }, '2026-03-09'],
      ['A hair before midnight', { v: `${day - 1}.99999999999`, s: 1 }, '2026-03-09'],
      ['Spelled out', { v: '2026-03-09T00:00:00', t: 'd', s: 1 }, '2026-03-09'],
      ['Leap day', { v: serial('2028-02-29'), s: 1 }, '2028-02-29'],
      ['Before the day that never was', { v: 59, s: 1 }, '1900-02-28'],
      ['After it', { v: 61, s: 1 }, '1900-03-01'],
      ['First day', { v: 1, s: 1 }, '1900-01-01'],
      ['A blank a formula filled in', { f: 'Z9', v: 0, s: 1 }, ''],
      ['Not a day at all', { v: -5, s: 1 }, '-5'],
      ['Time', { v: 0.4375, s: 8 }, '10:30'],
      ['Hours in all', { v: 1.5, s: 9 }, '36:00'],
      ['Same number, no date format', day, String(day)],
      ['Days in words, not a date', { v: 30, s: 10 }, '30'],
      ['Red below zero, not a date', { v: 30, s: 11 }, '30'],
      ['No format named', { v: 30, s: 12 }, '30'],
    ], { formats: [14, 22, 'yyyy\\-mm\\-dd', '[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy', 'mmm\\-yy', 'DD.MM.YYYY', 57, 'h:mm AM/PM', '[h]:mm', '0\\ "days"', '#,##0;[Red]\\-#,##0', 'General'] });
  });

  test('a workbook that counts its days from 1904, as older Macs do', async ({ page }) => {
    const from1904 = (ymd: string) => serial(ymd) - 1462;
    await read(page, [
      ['Date', { v: from1904('2026-03-09'), s: 1 }, '2026-03-09'],
      ['First day', { v: 0, s: 1 }, '1904-01-01'],
    ], { formats: [14], mac1904: true });
  });

  test('cells that don’t say where they are follow the one before, and blank rows are passed over', async ({ page }) => {
    const sent = await contacts(page);
    const next = (s: string): Cell => ({ is: `<t>${s}</t>`, r: '' });
    await pick(page, 'plain.xlsx', workbook([
      [], [next('Name'), next('Email'), next('Phone')],
      [{ s: 1 }, '   '],
      [next('Ana Ruiz'), next('ana@harbor.example'), next('555 0100')],
      [null, 'bo@northside.example'],
      [],
    ], { formats: ['0.00'] }));
    await importAll(page, 2);
    expect(sent[0].rows).toEqual([{ name: 'Ana Ruiz', email: 'ana@harbor.example', phone: '555 0100' }, { email: 'bo@northside.example' }]);
  });

  test('files written in other ways read the same: long sizes, parts left unsqueezed, names with a prefix, Excel’s strict kind', async ({ page }) => {
    await contacts(page);
    const list: Cell[][] = [['Name', 'Since'], ['Ana Ruiz', { v: serial('2026-03-09'), s: 1 }]];
    const prefixed = (x: string) => x.replace(/xmlns="/, 'xmlns:x="').replace(/<(\/?)(?=[a-z])/gi, '<$1x:');
    const strict = (x: string) => x.replaceAll(MAIN, 'http://purl.oclc.org/ooxml/spreadsheetml/main').replaceAll(REL, 'http://purl.oclc.org/ooxml/officeDocument/relationships');
    for (const [what, how] of [['long sizes', { zip: { big: true } }], ['unsqueezed', { zip: { stored: true } }], ['long, and sizes last', { zip: { big: true, streamed: true } }], ['a prefix', { tidy: prefixed }], ['strict', { tidy: strict }]] as Array<[string, BookHow]>) {
      await pick(page, 'other.xlsx', workbook(list, { formats: [14], ...how }));
      expect(await shown(page), what).toEqual({ Name: 'Ana Ruiz', Since: '2026-03-09' });
      await pick(page, 'between.csv', 'Name\nBo Lee\n');
      expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
    }
  });
});

test.describe('item 795: which sheet is read', () => {
  const people = (who: string): Cell[][] => [['Name', 'Email'], [who, 'one@harbor.example']];
  test('the first sheet that has rows: empty ones, a lone title and a hidden list are passed over', async ({ page }) => {
    await contacts(page);
    await pick(page, 'book.xlsx', workbook([
      { name: 'Blank', rows: [[]] },
      { name: 'Cover', rows: [['Our clients']] },
      { name: 'Lists', state: 'hidden', rows: people('Hidden Hal') },
      { name: 'People', rows: people('Ana Ruiz') },
      { name: 'Last year', rows: people('Old Ola') },
    ]));
    expect(await shown(page)).toEqual({ Name: 'Ana Ruiz', Email: 'one@harbor.example' });
  });

  test('the page of notes Numbers puts in front of an exported file is passed over', async ({ page }) => {
    await contacts(page);
    await pick(page, 'from numbers.xlsx', workbook([
      { name: 'Export Summary', rows: [['This document was exported from Numbers.'], ['Numbers Sheet Name', 'Numbers Table Name', 'Excel Worksheet Name'], ['Sheet 1', 'Table 1', 'Sheet 1']] },
      { name: 'Sheet 1', rows: people('Ana Ruiz') },
    ]));
    expect(await shown(page)).toEqual({ Name: 'Ana Ruiz', Email: 'one@harbor.example' });
  });

  test('a workbook with nothing in it, or only a heading row, says so', async ({ page }) => {
    await contacts(page);
    for (const rows of [[[]], [['Name', 'Email']]] as Cell[][][]) {
      await pick(page, 'empty.xlsx', workbook([{ name: 'Sheet1', rows }]));
      await expect(zone(page)).toContainText('That file looks empty (or has only a header row).');
      await expect(zone(page).locator('.dds-csvmap')).toHaveCount(0);
    }
  });
});

test.describe('item 795: a file that can’t be read says why, in one sentence', () => {
  const good = () => workbook([['Name', 'Email'], ['Ana Ruiz', 'ana@harbor.example'], ['Bo Lee', 'bo7@northside.example']]);
  const XLS = 'That’s an older Excel file (.xls), so save it as .xlsx or CSV and choose it again.';
  const NUMBERS = 'That’s a Numbers file, so save it as .xlsx or CSV (File, then Export To) and choose that one.';
  const PASSWORD = 'That file has a password, so save a copy without one as .xlsx or CSV and choose that.';
  const DAMAGED = 'That file looks damaged, so open it in Excel, save it again as .xlsx or CSV, and choose the new one.';
  const KIND = 'That kind of file can’t be read here, so save it as .xlsx or CSV and choose it again.';
  const BIG = 'That file is too big to read here, so copy just the rows you need to a new file and save it as .xlsx or CSV.';
  const says = async (page: Page, name: string, file: Buffer, why: string) => {
    await pick(page, name, file);
    await expect(zone(page).getByRole('status').first(), name).toHaveText(why);
    await expect(zone(page).locator('.dds-csvmap')).toHaveCount(0);
  };

  test('an old .xls, a Numbers file, one with a password, a damaged one, and other kinds; then a good one goes in', async ({ page }) => {
    const sent = await contacts(page);
    const cut = good(); const numbers = zip({ 'Index/Document.iwa': 'x', 'Index/Tables/DataList.iwa': 'x', 'Metadata/Properties.plist': 'x', 'preview.jpg': 'x' });
    await says(page, 'old list.xls', oldContainer('Workbook'), XLS);
    await says(page, 'renamed.xlsx', oldContainer('Workbook'), XLS);                                  // an .xls someone renamed
    await says(page, 'no ending', oldContainer('Workbook'), XLS);
    await says(page, 'web export.xls', Buffer.from('<html><table><tr><td>Name</td></tr></table></html>'), XLS);   // what some websites call an Excel file
    await says(page, 'Clients.numbers', numbers, NUMBERS);
    await says(page, 'renamed too.xlsx', numbers, NUMBERS);
    await says(page, 'older.numbers', zip({ 'Index.zip': 'x', 'preview.jpg': 'x' }), NUMBERS);
    await says(page, 'locked.xlsx', oldContainer('EncryptionInfo', 'EncryptedPackage'), PASSWORD);
    await says(page, 'cut short.xlsx', cut.subarray(0, cut.length - 60), DAMAGED);                    // a download that stopped
    await says(page, 'half.xlsx', Buffer.concat([cut.subarray(0, 300), cut.subarray(700)]), DAMAGED);
    await says(page, 'not a workbook.xlsx', Buffer.from('Name,Email\nAna Ruiz,ana@harbor.example\n'), DAMAGED);
    await says(page, 'nothing.xlsx', Buffer.alloc(0), DAMAGED);
    await says(page, 'one digit off.xlsx', workbook([['Name', 'Phone'], ['Ana Ruiz', '555 0177']], { zip: { stored: true, spoil: 'xl/sharedStrings.xml' } }), DAMAGED);   // never a wrong number, read as if it were right
    const day = [['Name', 'Since'], ['Ana Ruiz', { v: serial('2026-03-09'), s: 1 }]] as Cell[][];
    await says(page, 'words gone.xlsx', workbook(day, { formats: [14], parts: { 'xl/sharedStrings.xml': `<sst xmlns="${MAIN}"/>` } }), DAMAGED);      // never blanks in their place
    await says(page, 'word list gone.xlsx', workbook(day, { formats: [14], parts: { 'xl/sharedStrings.xml': null } }), DAMAGED);
    await says(page, 'formats gone.xlsx', workbook(day, { formats: [14], parts: { 'xl/styles.xml': null } }), DAMAGED);                               // or a date would come in as 46090
    await says(page, 'half a sheet.xlsx', workbook([{ name: 'S', rows: [['Name'], ['Ana']] }], { parts: { 'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData><row><c t="inlineStr"><is><t>Name</t></is></c></row>` } }), DAMAGED);
    await says(page, 'budget.ods', zip({ mimetype: 'application/vnd.oasis.opendocument.spreadsheet', 'content.xml': '<x/>' }), KIND);
    await says(page, 'binary.xlsb', zip({ 'xl/workbook.bin': 'x' }), KIND);
    expect(sent).toEqual([]);
    // the same sheet still takes a good file
    await pick(page, 'clients.xlsx', good());
    await expect(zone(page).getByRole('status').first()).toHaveText('');
    await importAll(page, 2);
    expect(sent[0].rows).toEqual([{ name: 'Ana Ruiz', email: 'ana@harbor.example' }, { name: 'Bo Lee', email: 'bo7@northside.example' }]);
  });

  test('a file put right and saved again under the same name can be picked again', async ({ page }) => {
    // the box is emptied whenever there is nothing to bring in: a browser takes the same name for no change,
    // and the sheet would sit there with its old answer
    const box = zone(page).locator('input[type=file]');
    await contacts(page);
    await says(page, 'clients.xlsx', good().subarray(0, 400), DAMAGED);
    await expect(box).toHaveValue('');
    await pick(page, 'clients.xlsx', good());
    await expect(zone(page).locator('.dds-csvmap')).toBeVisible();
    await expect(box).toHaveValue(/clients\.xlsx$/);
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await page.goto('/customers.html');
    await openSheet(page);
    await pick(page, 'people.xlsx', workbook([['Name', 'Mail'], ['Ana Ruiz', 'ana@harbor.example']]));
    await expect(zone(page)).toContainText('We couldn’t find an email column.');
    await expect(box).toHaveValue('');
  });

  test('a file the browser can’t open says so, whichever kind it is', async ({ page }) => {
    await contacts(page);
    await page.evaluate(() => { Blob.prototype.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError')); });   // moved, or still in the cloud
    for (const [name, body] of [['clients.xlsx', good()], ['clients.csv', Buffer.from('Name\nAna Ruiz\n')]] as Array<[string, Buffer]>) await says(page, name, body, 'That file couldn’t be opened, so check it’s still there and choose it again.');
  });

  test('a tiny file that unpacks to something huge is refused before it is all unpacked, whatever size it claims', async ({ page }) => {
    // count what comes out of every unpacking, so "refused" can't mean "unpacked first"
    await page.addInitScript(() => {
      const w = window as unknown as { unpacked: number; DecompressionStream: typeof DecompressionStream };
      const Real = w.DecompressionStream; w.unpacked = 0;
      w.DecompressionStream = function (kind: CompressionFormat) {
        const real = new Real(kind);
        return { writable: real.writable, readable: real.readable.pipeThrough(new TransformStream({ transform(c: Uint8Array, to) { w.unpacked += c.byteLength; to.enqueue(c); } })) };
      } as unknown as typeof DecompressionStream;
    });
    await contacts(page);
    const MB = 1024 * 1024, blank = Buffer.alloc(60 * MB, ' ');
    const start = `<worksheet xmlns="${MAIN}"><sheetData>`, sheet = Buffer.concat([Buffer.from(start), blank, Buffer.from('</sheetData></worksheet>')]);
    const words = Buffer.concat([Buffer.from(`<sst xmlns="${MAIN}"><si><t>`), blank, Buffer.from('</t></si></sst>')]);
    for (const [name, parts, how] of [
      ['words.xlsx', { 'xl/sharedStrings.xml': words }, {}],
      ['rows, and a small claim.xlsx', { 'xl/worksheets/sheet1.xml': sheet }, { says: 900 }],
    ] as Array<[string, Record<string, Buffer>, ZipHow]>) {
      const file = workbook([['Name'], ['Ana Ruiz']], { parts, zip: how });
      expect(file.length).toBeLessThan(200_000);                                                       // tiny as it comes…
      await page.evaluate(() => { (window as unknown as { unpacked: number }).unpacked = 0; });
      await says(page, name, file, BIG);
      expect(await page.evaluate(() => (window as unknown as { unpacked: number }).unpacked), name).toBeLessThan(40 * MB);   // …and never unpacked whole
    }
  });

  test('a stray cell at the far edge of many rows can’t make a table the browser can’t hold', async ({ page }) => {
    await contacts(page);
    const rows: Cell[][] = [['Name', { v: 1, r: 'XFD1' }], ...Array.from({ length: 6000 }, (): Cell[] => [1])];
    await says(page, 'far apart.xlsx', workbook(rows), BIG);
    await says(page, 'off the edge.xlsx', workbook([['Name', { v: 1, r: 'ZZZ1' }], ['Ana']]), DAMAGED);   // no sheet is that wide
  });

  test('a workbook that defines its own shorthand is refused, not expanded', async ({ page }) => {
    await contacts(page);
    const bomb = '<?xml version="1.0"?><!DOCTYPE sst [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>' + `<sst xmlns="${MAIN}"><si><t>&b;</t></si></sst>`;
    await says(page, 'shorthand.xlsx', workbook([['Name'], ['Ana']], { parts: { 'xl/sharedStrings.xml': bomb } }), DAMAGED);
  });

  test('past 500 rows it says how many are left, as it does for a CSV', async ({ page }) => {
    const sent = await contacts(page);
    await pick(page, 'big.xlsx', workbook([['Name', 'Email'], ...Array.from({ length: 503 }, (_, i): Cell[] => [`Person ${i + 1}`, `p${i + 1}@example.com`])]));
    await expect(zone(page)).toContainText('503 in the file. This brings in the first 500 now; run it again for the other 3.');
    await importAll(page, 500);
    expect(sent[0].rows.length).toBe(500);
    await expect(page.locator('.dds-toast').filter({ hasText: '500 added. 3 more in the file weren’t imported — put them in a second file.' })).toBeVisible();
  });
});

test.describe('item 795: a cell is words to show, never something to run', () => {
  test('HTML and formulas in headings and cells stay as written, on the sheet and in what is sent', async ({ page }) => {
    const sent = await contacts(page);
    const tag = '<img src=x onerror="window.ran=1">', sum = '=HYPERLINK("https://bad.example","Pay")';
    await pick(page, 'tags.xlsx', workbook([['Name', 'Notes', tag], [tag, sum, tag]]));
    expect(await shown(page)).toEqual({ Name: tag, Notes: sum, [tag]: tag });
    await expect(zone(page).locator('img, a')).toHaveCount(0);
    await importAll(page, 1);
    expect(sent[0].rows).toEqual([{ name: tag, notes: sum }]);
    expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined();
  });
});

test.describe('item 795: the reader is its own file, fetched when it is needed', () => {
  const FILE = '**/excel-reader.js*';
  const small = () => workbook([['Name'], ['Ana Ruiz']]);

  test('a CSV doesn’t fetch it; the first Excel file does, once', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => { if (r.url().includes('excel-reader')) asked.push(new URL(r.url()).search); });
    await contacts(page);
    await pick(page, 'a.csv', 'Name\nBo Lee\n');
    expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
    expect(asked).toEqual([]);
    await pick(page, 'a.xlsx', small());
    expect(await shown(page)).toEqual({ Name: 'Ana Ruiz' });
    await pick(page, 'b.xlsx', workbook([['Name'], ['Cy Moss']]));
    expect(await shown(page)).toEqual({ Name: 'Cy Moss' });
    expect(asked.length).toBe(1);
    expect(asked[0]).toMatch(/^\?v=[0-9a-f]{8}$/);   // a changed reader is a new address, so no browser keeps the old one
  });

  test('an Excel file that lost its ending is still known for one', async ({ page }) => {
    await contacts(page);
    await pick(page, 'clients', small());
    expect(await shown(page)).toEqual({ Name: 'Ana Ruiz' });
  });

  test('when the reader doesn’t load the sheet says so, a CSV still goes in, and the next try fetches it again', async ({ page }) => {
    await contacts(page);
    await page.route(FILE, (r) => r.abort());
    await pick(page, 'a.xlsx', small());
    await expect(zone(page).getByRole('status').first()).toHaveText('The Excel reader didn’t load, so check your connection and choose the file again, or save it as CSV.');
    await pick(page, 'a.csv', 'Name\nBo Lee\n');
    expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
    await page.unroute(FILE);
    await pick(page, 'a.xlsx', small());
    await expect(zone(page).locator('.dds-csvfile')).toContainText('a.xlsx');
    expect(await shown(page)).toEqual({ Name: 'Ana Ruiz' });
  });

  test('a browser too old to unpack one says to use a CSV', async ({ page }) => {
    await page.addInitScript(() => { delete (window as unknown as Record<string, unknown>).DecompressionStream; });
    await contacts(page);
    await pick(page, 'a.xlsx', small());
    await expect(zone(page).getByRole('status').first()).toHaveText('This browser can’t read Excel files, so save it as CSV and choose that.');
  });

  test('a second file picked while the first is still being read is the one shown', async ({ page }) => {
    await contacts(page);
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route(FILE, async (r) => { await held; await r.continue(); });
    await pick(page, 'slow.xlsx', small());
    await expect(zone(page).getByRole('status').first()).toHaveText('Reading the file…');
    await pick(page, 'quick.csv', 'Name\nBo Lee\n');
    expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
    const come = page.waitForResponse(FILE); release(); await come;
    await page.waitForFunction(() => !!(window as unknown as { ddsExcel?: unknown }).ddsExcel);
    // the reader has come; the first file's read runs to its end now, and must leave the second one's step alone
    await page.evaluate(async (b64) => { const x = (window as unknown as { ddsExcel: { read: (f: File) => Promise<unknown> } }).ddsExcel; await x.read(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'slow.xlsx')); }, small().toString('base64'));
    await expect(zone(page).locator('.dds-csvfile')).toContainText('quick.csv');
    expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
  });

  test('the box emptied while a file is being read: the sheet stops saying it is, and a list already shown stays', async ({ page }) => {
    // Chrome empties the box when its picker is opened again and cancelled
    await contacts(page);
    const box = zone(page).locator('input[type=file]'), says = zone(page).getByRole('status').first();
    await page.route(FILE, () => { /* never answered */ });
    await pick(page, 'slow.xlsx', small());
    await expect(says).toHaveText('Reading the file…');
    await box.setInputFiles([]);
    await expect(says).toHaveText('');
    await pick(page, 'a.csv', 'Name\nBo Lee\n');
    expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
    await box.setInputFiles([]);
    expect(await shown(page)).toEqual({ Name: 'Bo Lee' });
  });
});

test.describe('item 795: the sheet says what it takes', () => {
  for (const [what, url, button, api] of [
    ['contacts', '/contacts.html', '#importCsv', { '/portal/context': STUDIO_CTX, '/sales/contacts': { data: [], total: 0 }, '/sales/contacts/fields': { data: [] } }],
    ['customers', '/customers.html', '#importCsv', { '/studio/customers': { data: [] } }],
    ['deals', '/pipeline.html', '#importDeals', { '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } }],
  ] as Array<[string, string, string, Record<string, unknown>]>) {
    test(`${what}: an Excel file or a CSV, on the button, the title and the file box`, async ({ page }) => {
      await installApp(page, { api });
      await page.goto(url);
      await expect(await headerAction(page, button)).toHaveText('Import');
      await page.locator(button).click();
      await expect(zone(page).locator('p').first()).toHaveText(`Import ${what} from a spreadsheet`);
      const box = zone(page).getByLabel('Choose an Excel file (.xlsx) or a CSV');
      await expect(box).toBeVisible();
      await expect(zone(page)).toContainText('From an Excel file, the first sheet with rows is read.');
      // its parts stand one under another: Pipeline drew them side by side, the title two letters a line on a phone
      const [title, card, file] = [await zone(page).locator('p').first().boundingBox(), await zone(page).locator('.card').boundingBox(), await box.boundingBox()].map((b) => b!);
      expect(file.y).toBeGreaterThanOrEqual(title.y + title.height);
      expect(title.width).toBeGreaterThan(card.width * 0.8);
      expect(file.x + file.width).toBeLessThanOrEqual(card.x + card.width);
      // .xls and Numbers files can be picked too, so the sheet can say what to do with them; greyed out, they'd say nothing
      expect(((await box.getAttribute('accept')) || '').split(',').sort()).toEqual(['.csv', '.numbers', '.tsv', '.txt', '.xls', '.xlsx', XLSX, 'text/csv', 'text/plain', 'text/tab-separated-values'].sort());
    });
    // on a phone Import waits in the header's ⋯ sheet: Pipeline left that sheet open, over the one it had just
    // opened, and closing the import gave the focus to a button that was no longer there to be seen
    test(`${what}: nothing is left over the import sheet, and closing it gives the focus back`, async ({ page }) => {
      await installApp(page, { api });
      await page.goto(url);
      await (await headerAction(page, button)).click();
      await expect(zone(page).locator('p').first()).toHaveText(`Import ${what} from a spreadsheet`);
      const dots = page.locator('header.dds-ph .dds-ph-dots'), behind = (await dots.isVisible()) && (await page.locator(`header.dds-ph .dds-ph-more ${button}`).count()) > 0;   // Customers keeps Import beside its list
      if (behind) await expect(page.locator(button)).toBeHidden();
      await zone(page).getByRole('button', { name: 'Close', exact: true }).click();
      await expect(zone(page)).toBeEmpty();
      await expect(behind ? dots : page.locator(button)).toBeFocused();
    });
  }
});
