import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Builder item 828 (live checks, Dec 21): on a phone, the published site's header held a long business name to two
// lines and cut the rest off. The whole name shows now, on as many lines as it needs. The page is the home page the
// renderer draws today (the golden copy render_test.mjs keeps), with a long made-up name in its header.
const SITE = 'https://hour.example';
const GOLDEN = join(__dirname, '..', 'presence', 'golden', 'aurora-1.0.0');
const LONG = 'Golden Hour Events and Celebrations of the Greater Burbank Area';

async function open(page: Page) {
  await page.route('**/*', (route: Route) => route.fulfill({ status: 404, body: '' }));
  await page.route(`${SITE}/assets/**`, (route: Route) => {
    const file = join(GOLDEN, new URL(route.request().url()).pathname);
    if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: file.endsWith('.js') ? 'text/javascript' : 'text/css', body: readFileSync(file, 'utf8') });
  });
  const html = readFileSync(join(GOLDEN, 'index.html'), 'utf8').replace('<span class="brand-name">Golden Hour Events</span>', `<span class="brand-name">${LONG}</span>`);
  await page.route(`${SITE}/`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto(`${SITE}/`);
  return page.locator('header.site .brand-name');
}

test.describe('the phone header shows the whole business name (builder item 828)', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('a long name wraps onto more lines, and none of it is cut off', async ({ page }) => {
    const name = await open(page);
    await expect(name).toHaveText(LONG);
    const box = await name.evaluate((n) => ({ lines: Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)), hidden: n.scrollHeight - n.clientHeight, right: n.getBoundingClientRect().right }));
    expect(box.lines, 'it needs more than two lines here').toBeGreaterThan(2);
    expect(box.hidden, 'nothing of it is hidden').toBeLessThanOrEqual(1);
    expect(box.right, 'it stays on the screen').toBeLessThanOrEqual(375);
    const menu = await page.locator('header.site .menu-btn').boundingBox();
    expect(menu && menu.x + menu.width, 'the menu button stays on the screen').toBeLessThanOrEqual(375);
  });
});
