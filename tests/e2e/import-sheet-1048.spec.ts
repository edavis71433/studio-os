import { test, expect, type Locator, type Page } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV, STUDIO_NAV } from './helpers/app';
import { headerAction } from './helpers/page-header';
import { pinClock } from './helpers/clock';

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
      // the list drawn again under the open sheet makes a new button, and Close finds that one: the focus was left on nothing
      await drawnAgain(page, p);
      await zone(page).getByRole('button', { name: 'Close' }).click();
      await expect(zone(page)).toBeEmpty();
      await expect((await page.locator(p.button).isVisible()) ? page.locator(p.button) : dots).toBeFocused();
    });

    test('on the narrowest phone the open sheet stays inside the screen', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await visit(page, p);
      await press(page, p.button);
      await expect(box(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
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

// somebody with a place in two businesses has a second bar under the first, and the sheet's title opened beneath it
test.describe('item 1048: in a second business', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page); });
  const [B1, B2] = ['aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'];
  const businesses = [{ site_id: B1, name: 'Maple & Main Realty', role: 'business_owner', role_words: 'Co-owner', current: false, default: true }, { site_id: B2, name: 'Juniper Floral Co.', role: 'business_owner', role_words: 'Co-owner', current: true, default: false }];
  const mine = { data: { ...STUDIO.data, is_agency: false, landing: '/today.html', nav: STUDIO_NAV, businesses, business: businesses[1] } };
  const id = (n: number) => '00000000-0000-4000-8000-' + String(100000000000 + n);
  const many = { ...PAGES[0], at: `/contacts.html?client=${B2}`, api: { '/portal/context': mine, '/sales/contacts': { data: Array.from({ length: 40 }, (_, i) => ({ id: id(i), name: `Made Up ${i}`, email: `p${i}@harbor.example`, created_at: '2026-11-20T18:00:00Z', tags: [] })), total: 40 }, '/sales/contacts/fields': { data: [] } } };
  const deals = { ...PAGES[2], at: `/pipeline.html?client=${B2}`, api: { '/portal/context': mine, '/sales/deals': { data: Array.from({ length: 40 }, (_, i) => ({ id: id(i), title: `Deal ${i}`, stage: 'lead', expected_value_cents: 100000, created_at: '2026-11-20T18:00:00Z' })) }, '/sales/summary': { data: { total: 40 } } } };
  for (const p of [many, deals]) for (const on of ['stays', 'scrolls on']) test(`${p.what}: its title is clear of both bars, for somebody who ${on} while it loads`, async ({ page }) => {
    if (test.info().project.name === 'mobile') await page.setViewportSize({ width: 375, height: 553 });
    await visit(page, p as typeof PAGES[number]);
    await expect(page.locator('#dds-ctxbar.biz')).toBeVisible();
    let come!: () => void;
    const line = new Promise<void>((r) => { come = r; });
    await page.route(FILE, async (r) => { await line; await r.continue(); });
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    if (on === 'scrolls on') await page.evaluate(() => window.scrollTo(0, 3000));
    come();
    await expect(box(page)).toBeVisible();
    await seen(zone(page).getByText(p.title, { exact: true }));
  });
});

test.describe('item 1048: Contacts reads your own fields first', () => {
  const p = PAGES[0];
  const FIELDS = '**/functions/v1/presence/sales/contacts/fields*', LEFT_OUT = 'Your own fields didn’t load';
  const answer = (rows: unknown[]) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: rows }) });
  const gate = () => { let open!: () => void; const wait = new Promise<void>((r) => { open = r; }); return { open, wait }; };

  test('a line that never answers isn’t waited for: the sheet opens without them, and says so', async ({ page }) => {
    await page.clock.install();
    await visit(page, p);
    await page.route(FIELDS, () => undefined);
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    await page.clock.fastForward(10_500);
    await expect(zone(page)).toContainText(LEFT_OUT);
    await works(page, p);
  });

  test('when they answer after all, the open sheet still hasn’t their column: it isn’t brought in, and never goes into the names', async ({ page }) => {
    // the heading was matched to a column the sheet doesn't offer, so its box showed the first one, “Full name”, and a
    // birthday was sent as the name of somebody already there
    await page.clock.install();
    await visit(page, p);
    const late = gate(), sent: { rows: unknown[] }[] = [];
    await page.route(FIELDS, async (r) => { await late.wait; await r.fulfill(answer([{ id: 'f1', key: 'birthday', label: 'Birthday' }])); });
    await page.route('**/functions/v1/presence/sales/contacts/imports', (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      sent.push(r.request().postDataJSON());
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'i1', counts: { added: 1, updated: 0, existed: 0, failed: 0 } } }) });
    });
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    await page.clock.fastForward(10_500);
    await expect(zone(page)).toContainText(LEFT_OUT);
    late.open();
    await expect.poll(() => page.evaluate('(FIELD_DEFS || []).length')).toBe(1);
    await box(page).setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('Birthday,Name,Email\n1990-01-02,Ana Ruiz,ana@harbor.example\n') });
    const goes = zone(page).locator('.dds-csvmap select');
    await expect(goes).toHaveCount(3);
    expect(await goes.evaluateAll((all) => all.map((x) => (x as HTMLSelectElement).selectedOptions[0].textContent))).toEqual(['Don’t bring in', 'Full name', 'Email']);
    await zone(page).getByRole('button', { name: 'Import 1', exact: true }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].rows).toEqual([{ name: 'Ana Ruiz', email: 'ana@harbor.example' }]);
  });

  test('when they can’t be read the sheet says so, and the next press has them', async ({ page }) => {
    await visit(page, p);
    let away = true;
    await page.route(FIELDS, (r) => (away ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"read_failed"}' }) : r.fulfill(answer([{ id: 'f1', key: 'birthday', label: 'Birthday' }]))));
    await press(page, p.button);
    await expect(zone(page)).toContainText(LEFT_OUT);
    await works(page, p);
    away = false;
    await press(page, p.button);
    await expect(zone(page)).not.toContainText(LEFT_OUT);
    await works(page, p);
    await expect(zone(page).locator('.dds-csvmap select').first().locator('option', { hasText: 'Birthday' })).toHaveCount(1);
  });

  test('of two presses only the last opens it: a file chosen since isn’t wiped by the first one’s answer', async ({ page }) => {
    await visit(page, p);
    const first = gate(); let n = 0;
    await page.route(FIELDS, async (r) => { if (++n === 1) await first.wait; await r.fulfill(answer([])); });
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    await press(page, p.button);
    await works(page, p);
    const read = page.waitForResponse((r) => r.url().includes('/sales/contacts/fields'));
    first.open();
    await read;
    await settled(page);   // room for a wrong second drawing
    await expect(zone(page)).toContainText(p.says);
  });

  test('a second press shows at once that it opens again: no file is chosen in a sheet about to be thrown away', async ({ page }) => {
    // the sheet itself says “press Import again”. That press showed nothing while the fields were read, and a file chosen
    // meanwhile was wiped when they came
    await visit(page, p);
    let n = 0; const second = gate();
    await page.route(FIELDS, async (r) => { if (++n === 1) return r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"read_failed"}' }); await second.wait; return r.fulfill(answer([{ id: 'f1', key: 'birthday', label: 'Birthday' }])); });
    await press(page, p.button);
    await expect(zone(page)).toContainText(LEFT_OUT);
    await press(page, p.button);
    await expect(zone(page)).toHaveText('Opening the import…');
    second.open();
    await works(page, p);
    await expect(zone(page).locator('.dds-csvmap select').first().locator('option', { hasText: 'Birthday' })).toHaveCount(1);
  });

  test('a second press leaves rows that are going in alone, and doesn’t open the sheet again once they are in', async ({ page }) => {
    await visit(page, p);
    const rows = gate(), later = gate();
    await page.route('**/functions/v1/presence/sales/contacts/imports', async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      await rows.wait;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'i1', counts: { added: 1, updated: 0, existed: 0, failed: 0 } } }) });
    });
    await press(page, p.button);
    await works(page, p);
    await zone(page).getByRole('button', { name: 'Import 1', exact: true }).click();
    await expect(zone(page).getByRole('button', { name: 'Importing 1…' })).toBeVisible();
    await page.route(FIELDS, async (r) => { await later.wait; await r.fulfill(answer([])); });
    await press(page, p.button);
    await expect(zone(page).getByRole('button', { name: 'Importing 1…' })).toBeVisible();
    rows.open();
    await expect(zone(page)).toBeEmpty();
    const read = page.waitForResponse((r) => r.url().includes('/sales/contacts/fields'));
    later.open();
    await read;
    await settled(page);
    await expect(zone(page)).toBeEmpty();
  });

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
