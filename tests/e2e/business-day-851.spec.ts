import { test, expect, type Page, type Route } from '@playwright/test';
import { pinClock } from './helpers/clock';
import { mountCanvas, API, BLOCKS, META } from './helpers/editor';

// Builder item 851 (Dec 21 2026 live check): at 5:44 PM in Burbank a section shown "until" today read Expired in the
// editor, and once past its dates it left Layers, so nothing in the editor opened it again; an Events section whose
// events had passed did the same. The editor goes by the business's own day now, and Layers keeps both, saying why.
// (The page a visitor gets, and the sweep, are tests/presence/business_day_851_test.mjs.)
const EXTRA = [
  { type: 'cta', text: 'Ends today', show_until: '2026-12-21T23:59:59.999Z' },
  { type: 'cta', text: 'Ended yesterday', show_until: '2026-12-20T23:59:59.999Z' },
  { type: 'events', title: 'Coming up', items: [{ name: 'Carols', date: '2026-12-20' }] },
  { type: 'cta', text: 'Starts tomorrow', show_from: '2026-12-22T00:00:00.000Z' },
];
const open = async (page: Page, at: string, timezone: string) => {
  await pinClock(page, at);
  await mountCanvas(page, { settings: { blocks: [...BLOCKS, ...EXTRA], section_meta: META }, beforeGoto: async (p) => {
    await p.route(/\/functions\/v1\/presence\/site(\?.*)?$/, (route: Route) => route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...API['/site'].data, location: { timezone } } }) }) : route.fallback());
  } });
  await page.evaluate(() => (window as unknown as { openTrayPanel: (n: string) => void }).openTrayPanel('contents'));
  return page.locator('#designTreeList');
};
const off = (page: Page) => page.locator('#designTreeList .dc-tree-row.off .dc-tree-meta');
const EVENING = '2026-12-22T01:44:00Z', MORNING = '2026-12-21T17:00:00Z';   // 5:44 PM and 9 AM on Dec 21 in Burbank

test.describe('851: Layers keeps a section that isn’t on the page because of its dates', () => {
  for (const [name, at] of [['5:44 PM', EVENING], ['9 AM', MORNING]]) test(`${name} in Burbank: each one is listed with why, and the one until today isn’t ended`, async ({ page }) => {
    const list = await open(page, at, 'America/Los_Angeles');
    await expect(list).toContainText('Not on the page now');
    await expect(off(page)).toHaveText(['Ended Dec 20', 'All its events have passed', 'Starts Dec 22']);
  });
  test('for a New York business at 1:30 AM on the 22nd, the one until the 21st has ended and the one from the 22nd is on', async ({ page }) => {
    await open(page, '2026-12-22T06:30:00Z', 'America/New_York');
    await expect(off(page)).toHaveText(['Ended Dec 21', 'Ended Dec 20', 'All its events have passed']);
  });
  test('an ended section opens on its dates, which say it ended by the business’s own day', async ({ page }) => {
    await open(page, EVENING, 'America/Los_Angeles');
    await page.locator('#designTreeList .dc-tree-row.off', { hasText: 'Ended Dec 20' }).locator('button').first().click();
    const card = page.locator('#blocksCard');
    await expect(card.locator('input[type="date"]').nth(1)).toHaveValue('2026-12-20');
    await expect(card).toContainText('Expired — ended Dec 20');   // builder item 873: not 2026-12-20
    await page.evaluate((i) => (window as unknown as { eeEditBlock: (i: number, t: string) => void }).eeEditBlock(i, 'when'), BLOCKS.length);
    await expect(card).toContainText('Showing until Dec 21');
    await page.evaluate((i) => (window as unknown as { eeEditBlock: (i: number, t: string) => void }).eeEditBlock(i, 'when'), BLOCKS.length + 3);
    await expect(card).toContainText('Scheduled — starts Dec 22');
    // a day in another year says so
    await card.locator('input[type="date"]').first().fill('2027-01-04');
    await expect(card).toContainText('Scheduled — starts Jan 4, 2027');
  });
});
