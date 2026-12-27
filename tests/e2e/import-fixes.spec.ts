import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { settled } from './helpers/app';
import { headerAction } from './helpers/page-header';

// List item 97 (Nov 10 bug hunt, B2 · B5 · B6 and two small ones): the CSV importers.
// Contacts, Customers and Pipeline share one importer now (import-sheet.js —
// Contacts had its own copy with every bug twice).
//   B2  a Google or Outlook file: the label/type columns beside each value are never
//       read, and the first column with a value wins (the last one used to, even empty)
//   B5  past 500 rows the panel says how many were left out, before and after
//   B6  Close (Stop, while it runs) stops the run; Import again can't start a second
//   B21 a quote inside a cell ("6" sub") no longer swallows the rows after it, and a
//       "Last activity" column is not a surname
// Every name and address below is made up.

const toastWith = (page: Page, text: string) => page.locator('.dds-toast').filter({ hasText: text });
const csvFile = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });
const openContactsImport = async (page: Page) => {
  await page.goto('/contacts.html');
  await (await headerAction(page, '#importCsv')).click();
  await expect(page.locator('#csvZone input[type=file]')).toBeVisible();
};
// POST /sales/contacts → a new contact each time (deduped:false). With a gate, every answer waits
// until the gate opens, so a run can be caught mid-way however fast or slow the machine is.
// A server from before imports (migration 0168) answers with no import and no counts, so the page
// sends the rows one by one, untagged: the path these tests check row by row (builder item 212:
// planned, not a blanket "ok"). A current server takes every row in that one request.
const OLDER_SERVER = { data: { id: null, undo: false } };
const contactPosts = async (page: Page, gate?: Promise<void>) => {
  const sent: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/sales/contacts', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    sent.push(route.request().postDataJSON());
    if (gate) await gate;
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-' + sent.length } }) });
  });
  return sent;
};

test.describe('item 97 — Google and Outlook files map the right columns (B2)', () => {
  test('Contacts: a Google Contacts export keeps its emails, phones, names and business', async ({ page }) => {
    await installApp(page, { api: { '/sales/contacts': { data: [] }, 'POST /sales/contacts/imports': OLDER_SERVER } });
    const sent = await contactPosts(page);
    await openContactsImport(page);
    // the headings a Google Contacts export writes: a label column beside every value, the
    // phonetic names (empty), the organization's title after its name, a second e-mail
    const google = 'First Name,Middle Name,Last Name,Phonetic First Name,Phonetic Last Name,Labels,E-mail 1 - Label,E-mail 1 - Value,E-mail 2 - Label,E-mail 2 - Value,Phone 1 - Label,Phone 1 - Value,Organization Name,Organization Title\n'
      + 'Ana,,Ruiz,,,* myContacts,* Home,ana@harbor.example,Work,,Mobile,555 0100,Harbor Lane Bakery,Owner\n'
      + 'Bo,,Lee,,,* myContacts,,,Work,bo@northside.example,Home,555 0200,,\n';
    await page.locator('#csvZone input[type=file]').setInputFiles(csvFile('contacts.csv', google));
    // item 86: Contacts matches the columns first; the guesses are what this test pins
    await expect(page.locator('#csvZone .dds-csvmap select[data-col="7"]')).toHaveValue('email');      // E-mail 1 - Value
    await expect(page.locator('#csvZone .dds-csvmap select[data-col="6"]')).toHaveValue('');           // E-mail 1 - Label: not brought in
    await expect(page.locator('#csvZone .dds-csvmap select[data-col="13"]')).toHaveValue('job_title'); // Organization Title
    await page.locator('#csvZone').getByRole('button', { name: 'Import 2' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent).toContainEqual({ name: 'Ana Ruiz', email: 'ana@harbor.example', phone: '555 0100', company: 'Harbor Lane Bakery', job_title: 'Owner' });   // "* myContacts" is Google's label, not a tag
    expect(sent).toContainEqual({ name: 'Bo Lee', email: 'bo@northside.example', phone: '555 0200' });   // his only e-mail is the second one
    await expect(toastWith(page, '2 added.')).toBeVisible();
  });

  test('Customers: an Outlook export — the business is its Company, never its street; the e-mail is the address, not its type', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await page.route('**/functions/v1/presence/sales/customers', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { mode: 'connect', pending: true } }) }); });
    await page.goto('/customers.html');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const outlook = 'First Name,Last Name,Company,Business Street,Business City,Business Phone,E-mail Address,E-mail Type,E-mail Display Name,E-mail 2 Address\n'
      + 'Ana,Ruiz,Harbor Lane Bakery,1 Pier Rd,Seaside,555 0100,ana@harbor.example,SMTP,Ana Ruiz (ana@harbor.example),\n'
      + 'Cy,Moss,,9 Elm St,Hillview,555 0300,,SMTP,,cy@moss.example\n';
    await page.locator('#csvZone input[type=file]').setInputFiles(csvFile('outlook.csv', outlook));
    await expect(page.locator('#csvZone')).toContainText('2 customers found');
    await page.locator('#csvZone').getByRole('button', { name: 'Import 2' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent).toContainEqual({ mode: 'connect', email: 'ana@harbor.example', name: 'Ana Ruiz', business_name: 'Harbor Lane Bakery' });
    expect(sent).toContainEqual({ mode: 'connect', email: 'cy@moss.example', name: 'Cy Moss', business_name: '' });   // no Company: blank, not "9 Elm St"
  });

  test('Deals: a "Last activity date" column is not glued onto the contact’s name (B21)', async ({ page }) => {
    const contacts: unknown[] = [], deals: unknown[] = [];
    await installApp(page, { api: { '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } } });
    await page.route('**/functions/v1/presence/sales/contacts', (route) => { if (route.request().method() !== 'POST') return route.fallback(); contacts.push(route.request().postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-' + contacts.length } }) }); });
    await page.route('**/functions/v1/presence/sales/deals', (route) => { if (route.request().method() !== 'POST') return route.fallback(); deals.push(route.request().postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: '{"data":{}}' }); });
    await page.goto('/pipeline.html');
    if (await page.locator('.dds-ph-dots').isVisible()) await page.locator('.dds-ph-dots').click();   // builder item 165: on a phone Import waits behind the header's ⋯
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.locator('#csvZone input[type=file]').setInputFiles(csvFile('deals.csv', 'Deal,First Name,Last Name,Last activity date,Account Name,Account Owner\nMenu redesign,Ana,Ruiz,2026-11-01,Harbor Lane Bakery,Sam\n'));
    await expect(page.locator('#csvZone')).toContainText('1 deal found');
    await page.locator('#csvZone').getByRole('button', { name: 'Import 1' }).click();
    await expect.poll(() => deals.length).toBe(1);
    expect(contacts).toEqual([{ name: 'Ana Ruiz', company: 'Harbor Lane Bakery' }]);
  });
});

test.describe('item 97 — past 500 rows it says so (B5)', () => {
  test('503 contacts: the preview and the summary both name the 3 left out', async ({ page }) => {
    test.setTimeout(90_000);
    await installApp(page, { api: { '/sales/contacts': { data: [] }, 'POST /sales/contacts/imports': OLDER_SERVER } });
    const sent = await contactPosts(page);
    await openContactsImport(page);
    const rows = Array.from({ length: 503 }, (_, i) => `Person ${i + 1},p${i + 1}@example.com`).join('\n');
    await page.locator('#csvZone input[type=file]').setInputFiles(csvFile('big.csv', 'Name,Email\n' + rows + '\n'));
    await expect(page.locator('#csvZone')).toContainText('503 in the file. This brings in the first 500 now; run it again for the other 3.');   // item 86: said on the matching step
    await page.locator('#csvZone').getByRole('button', { name: 'Import 500' }).click();
    await expect(toastWith(page, '500 added. 3 more in the file weren’t imported — put them in a second file.')).toBeVisible({ timeout: 60_000 });
    expect(sent.length).toBe(500);
    expect(sent.map((s) => s.email)).not.toContain('p501@example.com');
  });
});

test.describe('item 97 — Close stops a running import (B6)', () => {
  // Sales item 122: Contacts sends its whole file in one request now, so there is nothing to stop halfway
  // there (Close waits for it: import-merge-86.spec.ts). The shared importer still runs Customers and
  // Pipeline row by row, and Stop still stops those; this proves it on Customers.
  test('Stop mid-run: the rows after it never go in, and the summary says how far it got', async ({ page }) => {
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const sent: Array<Record<string, unknown>> = [];
    await page.route('**/functions/v1/presence/sales/customers', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent.push(route.request().postDataJSON());
      await gate;   // the first five wait for us
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { connected: true } }) });
    });
    await page.goto('/customers.html');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const rows = Array.from({ length: 40 }, (_, i) => `Business ${i + 1},p${i + 1}@example.com`).join('\n');
    await page.locator('#csvZone input[type=file]').setInputFiles(csvFile('people.csv', 'Business,Email\n' + rows + '\n'));
    await page.locator('#csvZone').getByRole('button', { name: 'Import 40' }).click();
    await expect.poll(() => sent.length).toBe(5);                                                // five at a time, all five on their way
    await expect(page.locator('#csvZone input[type=file]')).toBeDisabled();                     // no second file under a running one
    await (await headerAction(page, '#importCsv')).click();                                                    // Import again: the running panel stays
    await expect(page.locator('#csvZone .dds-csvgo')).toBeDisabled();
    await page.locator('#csvZone').getByRole('button', { name: 'Stop' }).click();
    await expect(page.locator('#csvZone input[type=file]')).toHaveCount(0);
    // focus goes back to what opened it: Customers keeps Import in the list's own toolbar at every width (builder item 165)
    await expect(page.locator('#importCsv')).toBeFocused();
    open();                                                                                      // the five on their way land
    await expect(toastWith(page, 'Stopped after 5 of 40 — 5 already yours')).toBeVisible();
    await settled(page);                                                              // a running import would have sent its next five by now
    expect(sent.length).toBe(5);
  });
});

test.describe('the shared CSV reader (B21)', () => {
  test('a quote inside a cell is an inch mark — the rows after it stay rows', async ({ page }) => {
    await installApp(page);
    await page.goto('/pipeline.html');
    await page.addScriptTag({ url: '/import-sheet.js' });   // builder item 1048: a file of its own, fetched as the sheet opens
    const rows = await page.evaluate(() => (window as unknown as { ddsImportSheet: { parseCsv: (t: string) => string[][] } }).ddsImportSheet.parseCsv('Name,Note\nAna,"6"" sub, extra cheese"\nBo,6" sub\nCy,ok\n'));
    expect(rows).toEqual([['Name', 'Note'], ['Ana', '6" sub, extra cheese'], ['Bo', '6" sub'], ['Cy', 'ok']]);
  });
});
