import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import { headerAction } from './helpers/page-header';

// Sales item 420, by hand: a list saved by Outlook, by Excel's plain "CSV (Comma delimited)" or by its
// "Unicode Text" goes into the import sheet with every name whole, whatever splits its columns; a list
// that came in as one column says so instead of being taken for the email; and one read as older letters
// asks for a look first. tests/presence/import_letters_420_test.mjs reads every kind of file and proves
// the server's own rule. Every name and address is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const windows = (text: string) => Buffer.from(text, 'latin1');                                                    // é, ñ and ú are one byte each, as Outlook writes them
const unicodeText = (text: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);   // Excel's "Unicode Text"
const zone = (page: Page) => page.locator('#csvZone');
const said = (page: Page) => zone(page).locator('.dds-csvsay');
const pick = (page: Page, name: string, buffer: Buffer) => zone(page).locator('input[type=file]').setInputFiles({ name, mimeType: /txt$/.test(name) ? 'text/plain' : 'text/csv', buffer });
async function openSheet(page: Page, button = '#importCsv') {
  await (await headerAction(page, button)).click();
  await expect(zone(page).locator('input[type=file]')).toBeVisible();
}
const importAll = async (page: Page, n: number) => {
  await zone(page).getByRole('button', { name: `Import ${n}`, exact: true }).click();
  await expect(zone(page).locator('input[type=file]')).toHaveCount(0);   // the sheet closes when it's done
};
/** Contacts with its import sheet open; the rows it sends come back. */
async function contacts(page: Page) {
  const sent: Array<{ on_existing: string; rows: Array<Record<string, unknown>> }> = [];
  await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/contacts': { data: [], total: 0 }, '/sales/contacts/fields': { data: [] } } });
  await page.route('**/functions/v1/presence/sales/contacts/imports', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill(json({ data: null }));
    const b = route.request().postDataJSON(); sent.push(b);
    return route.fulfill(json({ data: { id: 'imp-1', undo: true, counts: { added: 0, updated: b.rows.length, existed: 0, failed: 0 } } }, 201));
  });
  await page.goto('/contacts.html');
  await openSheet(page);
  return sent;
}
/** Where the matching step means to put each column. */
const goesTo = (page: Page) => zone(page).locator('.dds-csvmap select').evaluateAll((all) => all.map((s) => (s as HTMLSelectElement).value));

test.beforeEach(async ({ page }) => { await pinClock(page); });

test.describe('a list keeps its letters (sales item 420)', () => {
  test('Contacts: a list from Outlook, its names whole, with one to check first @touch', async ({ page }) => {
    const sent = await contacts(page);
    await pick(page, 'outlook.csv', windows('First Name,Last Name,Company,E-mail Address\r\nAna,Ruiz,Harbor Lane,ana@example.com\r\nJosé,Núñez,Peña Café,jose@example.com\r\n'));
    await expect(said(page)).toHaveText('This file was saved in an older way. Check that this reads right: “José”. If not, save the list as .xlsx and choose that one.');
    expect(await goesTo(page)).toEqual(['first', 'last', 'company', 'email']);
    await expect(zone(page).getByText('Update them with what this file has')).toBeVisible();
    await importAll(page, 2);
    expect(sent[0].on_existing).toBe('update');
    expect(sent[0].rows).toEqual([{ name: 'Ana Ruiz', email: 'ana@example.com', company: 'Harbor Lane' }, { name: 'José Núñez', email: 'jose@example.com', company: 'Peña Café' }]);
  });

  test('Contacts: semicolons split the columns too, and a UTF-8 list has nothing to check', async ({ page }) => {
    const sent = await contacts(page);
    await pick(page, 'people.csv', Buffer.from('Name;Email;Phone;Company\nJosé Núñez;jose@example.com;818 555 0142;"Peña; Café"\nԱնի Պետրոսյան;ani@example.com;;\nNguyễn Thị Hạnh;hanh@example.com;;\n', 'utf8'));
    await expect(zone(page).locator('.dds-csvfile')).toHaveText('people.csv · 3 contacts in the file');
    await expect(said(page)).toHaveText('');
    expect(await goesTo(page)).toEqual(['name', 'email', 'phone', 'company']);
    await importAll(page, 3);
    expect(sent[0].rows).toEqual([{ name: 'José Núñez', email: 'jose@example.com', phone: '818 555 0142', company: 'Peña; Café' }, { name: 'Անի Պետրոսյան', email: 'ani@example.com' }, { name: 'Nguyễn Thị Hạnh', email: 'hanh@example.com' }]);
  });

  test('Contacts: one column only is said, and never taken for the email', async ({ page }) => {
    const sent = await contacts(page);
    await pick(page, 'odd.csv', Buffer.from('Name|Email|Phone\nJosé Núñez|jose@example.com|818 555 0142\n'));
    await expect(said(page)).toHaveText('Only one column was found. The first row needs a heading for each column, like Name and Email. If yours has them, save the file as .xlsx and choose that one.');
    expect(await goesTo(page)).toEqual(['']);
    await zone(page).getByRole('button', { name: 'Import 1', exact: true }).click();
    await expect(zone(page).locator('.dds-csvwhy')).toHaveText('Pick a column for the name or the email — an import needs one of them.');
    expect(sent).toEqual([]);
  });

  test('Contacts: names whose letters were lost before the list was saved are said, with one of them', async ({ page }) => {
    await contacts(page);
    await pick(page, 'plain.csv', Buffer.from('Name,Email\r\nAna Ruiz,ana@example.com\r\n??? ?????????,ani@example.com\r\n'));
    await expect(said(page)).toHaveText('Some letters were already lost when this file was saved, as in “??? ?????????”. Save the list again as .xlsx and choose that one.');
  });

  test('Contacts: a photo renamed to .csv is refused in a sentence, and the next file is read', async ({ page }) => {
    await contacts(page);
    await pick(page, 'photo.csv', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF'), Buffer.alloc(400, 7)]));
    await expect(said(page)).toHaveText('That file isn’t a list that can be read here, so choose an Excel file (.xlsx) or a CSV.');
    await expect(zone(page).locator('.dds-csvprev')).toBeEmpty();
    await pick(page, 'people.csv', Buffer.from('Name,Email\nJosé Núñez,jose@example.com\n', 'utf8'));
    await expect(zone(page).locator('.dds-csvfile')).toHaveText('people.csv · 1 contact in the file');
    await expect(said(page)).toHaveText('');
  });

  test('Contacts: when the reader of CSV files doesn’t load the sheet says so, and the next pick fetches it again', async ({ page }) => {
    await contacts(page);
    const asked: string[] = [];
    page.on('request', (r) => { const p = new URL(r.url()).pathname; if (/reader\.js$/.test(p)) asked.push(p); });
    await page.route('**/csv-reader.js', (r) => r.abort());
    await pick(page, 'people.csv', Buffer.from('Name,Email\nJosé Núñez,jose@example.com\n', 'utf8'));
    await expect(said(page)).toHaveText('The CSV reader didn’t load, so check your connection and choose the file again.');
    await page.unroute('**/csv-reader.js');
    for (const name of ['people.csv', 'again.csv']) {
      await pick(page, name, Buffer.from('Name,Email\nJosé Núñez,jose@example.com\n', 'utf8'));
      await expect(zone(page).locator('.dds-csvfile')).toHaveText(`${name} · 1 contact in the file`);
      await expect(said(page)).toHaveText('');
    }
    expect(asked).toEqual(['/csv-reader.js', '/csv-reader.js']);   // the lost one and the one that came; the third pick had it, and none asked for Excel's
  });

  test('Customers: Excel’s own semicolons and older letters', async ({ page }) => {
    const sent: unknown[] = [];
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await page.route('**/functions/v1/presence/sales/customers', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(json({ data: { mode: 'connect', pending: true } })); });
    await page.goto('/customers.html');
    await openSheet(page);
    await pick(page, 'clientes.csv', windows('Business;Name;Email\r\nPeña Café;José Núñez;jose@example.com\r\n'));
    await expect(zone(page)).toContainText('1 customer found — first few: Peña Café');
    await expect(said(page)).toContainText('Check that this reads right: “Peña Café”.');
    await importAll(page, 1);
    expect(sent).toEqual([{ mode: 'connect', email: 'jose@example.com', name: 'José Núñez', business_name: 'Peña Café' }]);
  });

  test('Pipeline: Excel’s “Unicode Text”, split by tabs', async ({ page }) => {
    const people: unknown[] = [], deals: unknown[] = [];
    await installApp(page, { api: { '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } } });
    await page.route('**/functions/v1/presence/sales/contacts', (route) => { if (route.request().method() !== 'POST') return route.fallback(); people.push(route.request().postDataJSON()); return route.fulfill(json({ data: { id: 'c-1' } }, 201)); });
    await page.route('**/functions/v1/presence/sales/deals', (route) => { if (route.request().method() !== 'POST') return route.fallback(); deals.push(route.request().postDataJSON()); return route.fulfill(json({ data: {} }, 201)); });
    await page.goto('/pipeline.html');
    await openSheet(page, '#importDeals');
    await pick(page, 'deals.txt', unicodeText('Deal\tContact\tValue\r\nՆոր կայք\tԱնի Պետրոսյան\t1.200,50\r\n'));
    await expect(zone(page)).toContainText('1 deal found — first few: Նոր կայք');
    await expect(said(page)).toHaveText('');
    await importAll(page, 1);
    expect(people).toEqual([{ name: 'Անի Պետրոսյան' }]);
    expect(deals).toMatchObject([{ title: 'Նոր կայք', expected_value_cents: 120050 }]);
  });
});
