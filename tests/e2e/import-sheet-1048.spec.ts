import { test, expect, type Locator, type Page } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { headerAction } from './helpers/page-header';

// Builder item 1048: the import sheet that Contacts, Customers and Pipeline share was in shell.js, so every visit to
// every studio page carried it, and the shared files had no room left. It is a file of its own now, import-sheet.js,
// fetched the first time somebody opens the sheet. What a person sees may not change: one press opens it, on a slow line
// too, a press while it loads isn't lost, and when it can't come the page says so and the next press tries again.
// It opens on the screen: on a phone its place on Contacts is below the filters, so a press seemed to do nothing.
// What the sheet does with a file is in import-fixes, import-merge-86, excel-import-795 and typed-money-996.
// Every name and address below is made up.

const STUDIO = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const PAGES = [
  { what: 'Contacts', at: '/contacts.html', button: '#importCsv', title: 'Import contacts from a spreadsheet', file: 'Name,Email\nAna Ruiz,ana@harbor.example\n', says: '1 contact in the file',
    api: { '/portal/context': STUDIO, '/sales/contacts': { data: [], total: 0 }, '/sales/contacts/fields': { data: [] } } },
  { what: 'Customers', at: '/customers.html', button: '#importCsv', title: 'Import customers from a spreadsheet', file: 'Business,Email\nHarbor Lane Bakery,ana@harbor.example\n', says: '1 customer found',
    api: { '/studio/customers': { data: [] } } },
  { what: 'Pipeline', at: '/pipeline.html', button: '#importDeals', title: 'Import deals from a spreadsheet', file: 'Deal,Value\nWebsite rebuild,2400\n', says: '1 deal found',
    api: { '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } } },
];
const FILE = '**/import-sheet.js*';
const SORRY = 'The import didn’t open. Check your connection and try again.';
const zone = (page: Page) => page.locator('#csvZone');
const box = (page: Page) => zone(page).locator('input[type=file]');
const press = async (page: Page, button: string) => (await headerAction(page, button)).click();
/** On the screen as it stands, with nothing over it: a phone's bars, at the top and at the foot, cover what is under them. */
const seen = (what: Locator) => expect.poll(() => what.evaluate((n) => {
  const r = n.getBoundingClientRect(), at = document.elementFromPoint(r.left + Math.min(r.width, 60) / 2, r.top + r.height / 2);
  return !!at && n.contains(at);
})).toBe(true);
const sorry = (page: Page) => page.locator('.dds-toast').filter({ hasText: SORRY });
/** The page drawn, with nothing of the sheet asked for yet. `asked` gets the address of every time it is. */
async function visit(page: Page, p: typeof PAGES[number]) {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/import-sheet.js')) asked.push(new URL(r.url()).pathname + new URL(r.url()).search); });
  await installApp(page, { api: p.api });
  await page.goto(p.at);
  await page.locator(p.button).first().waitFor({ state: 'attached' });
  return asked;
}
/** The list read and drawn again, as the ↻ does it: on Contacts and Customers the whole page under the header is new. */
async function drawnAgain(page: Page, p: typeof PAGES[number]) {
  await page.locator(p.button).first().evaluate((b) => b.setAttribute('data-before', ''));
  const read = page.waitForResponse((r) => r.url().includes(Object.keys(p.api).filter((k) => k !== '/portal/context')[0]));
  await press(page, '#refreshBtn');
  await read;
  if (p.what !== 'Pipeline') await expect(page.locator(p.button + '[data-before]')).toHaveCount(0);
}
/** The sheet, open once, in the page as it stands, and working: it reads a file. */
async function works(page: Page, p: typeof PAGES[number]) {
  await expect(box(page)).toBeVisible();
  await expect(zone(page).getByText(p.title, { exact: true })).toHaveCount(1);
  await box(page).setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(p.file) });
  await expect(zone(page)).toContainText(p.says);
}

for (const p of PAGES) {
  test.describe(`item 1048: ${p.what}`, () => {
    test('no visit carries the import sheet; the first press opens it, and it comes once', async ({ page }) => {
      const asked = await visit(page, p);
      await settled(page);
      expect(asked).toEqual([]);
      await press(page, p.button);
      await expect(box(page)).toBeVisible();
      for (const part of [zone(page).getByText(p.title, { exact: true }), box(page), zone(page).getByRole('button', { name: 'Close' })]) await seen(part);
      await works(page, p);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatch(/^\/import-sheet\.js\?v=[0-9a-f]{8}$/);   // a changed file is a new address, so no browser keeps the old one
      // Close gives the focus back to what opened it: the button, or on a phone the header's ⋯ it sits behind
      await zone(page).getByRole('button', { name: 'Close' }).click();
      await expect(zone(page)).toBeEmpty();
      const dots = page.locator('header.dds-ph .dds-ph-dots');
      await expect((await page.locator(p.button).isVisible()) ? page.locator(p.button) : dots).toBeFocused();
      await press(page, p.button);
      await works(page, p);
      expect(asked).toHaveLength(1);
    });

    test('on a slow line the page says it is opening, and neither a list drawn again nor a second press loses it', async ({ page }) => {
      const asked = await visit(page, p);
      let come!: () => void;
      const line = new Promise<void>((r) => { come = r; });
      await page.route(FILE, async (r) => { await line; await r.continue(); });
      await press(page, p.button);
      await expect(zone(page)).toHaveText('Opening the import…');
      await seen(zone(page).getByRole('status'));
      await drawnAgain(page, p);
      await expect(zone(page)).toHaveText('Opening the import…');   // the same press, still waiting
      await press(page, p.button);
      come();
      await works(page, p);
      expect(asked).toHaveLength(1);
      await zone(page).getByRole('button', { name: 'Close' }).click();
      await expect(zone(page)).toBeEmpty();                          // one sheet, not two
    });

    test('when it can’t come the page says so, and the next press tries again', async ({ page }) => {
      const asked = await visit(page, p);
      let away = true;
      await page.route(FILE, (r) => (away ? r.abort() : r.continue()));
      await press(page, p.button);
      await expect(sorry(page)).toBeVisible();
      await expect(zone(page)).toBeEmpty();
      const before = asked.length;
      expect(before).toBeGreaterThan(0);
      away = false;
      await press(page, p.button);
      await works(page, p);
      expect(asked.length).toBeGreaterThan(before);
    });
  });
}

test.describe('item 1048: a line that never answers', () => {
  const p = PAGES[1];
  test('one press asks a second time by an address of its own, and the sheet opens', async ({ page }) => {
    // a browser joins a second request for the same address to the one that hangs, so only a new address asks again
    await page.clock.install();
    const asked = await visit(page, p);
    let first = true;
    await page.route(FILE, (r) => { if (!first) return r.continue(); first = false; return undefined; });
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    await expect.poll(() => asked.length).toBe(1);
    await page.clock.fastForward(10_500);
    await works(page, p);
    expect(asked).toHaveLength(2);
    expect(asked[1]).toMatch(/^\/import-sheet\.js\?/);
    expect(asked[1]).not.toBe(asked[0]);
    await expect(sorry(page)).toHaveCount(0);
  });

  test('when nothing answers at all, the page says so instead of waiting for ever', async ({ page }) => {
    await page.clock.install();
    const asked = await visit(page, p);
    let away = true;
    await page.route(FILE, (r) => (away ? undefined : r.continue()));
    await press(page, p.button);
    await expect.poll(() => asked.length).toBe(1);
    await page.clock.fastForward(10_500);
    await expect.poll(() => asked.length).toBe(2);
    await page.clock.fastForward(10_500);
    await expect(sorry(page)).toBeVisible();
    await expect(zone(page)).toBeEmpty();
    away = false;
    await press(page, p.button);
    await works(page, p);
  });
});

test.describe('item 1048: Contacts reads your own fields first', () => {
  const p = PAGES[0];
  test('a press while they are read isn’t lost, though the list is drawn again', async ({ page }) => {
    // the place for the sheet was looked up before that read; a list drawn again meanwhile threw it away while it was
    // empty, and the sheet opened where nobody could see it
    await visit(page, p);
    let come!: () => void;
    const line = new Promise<void>((r) => { come = r; });
    await page.route('**/functions/v1/presence/sales/contacts/fields*', async (r) => { await line; await r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[]}' }); });
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    await seen(zone(page).getByRole('status'));
    await drawnAgain(page, p);
    come();
    await works(page, p);
  });

  test('Import pressed again leaves an open sheet with its file until the new one is there', async ({ page }) => {
    await visit(page, p);
    await press(page, p.button);
    await works(page, p);
    let come!: () => void;
    const line = new Promise<void>((r) => { come = r; });
    await page.route('**/functions/v1/presence/sales/contacts/fields*', async (r) => { await line; await r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[]}' }); });
    await press(page, p.button);
    await expect(zone(page)).toContainText(p.says);
    come();
    await expect(zone(page)).not.toContainText(p.says);
    await expect(box(page)).toBeVisible();
  });
});
