import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pinClock } from './helpers/clock';

// Builder item 838: the copyright line said the year of the publish ("© 2026 …", builder item 529), so on Jan 1 every
// site published in 2026 still said 2026 until it was published again. The drawn year stays for a visitor with no
// script; the site's own script file (never an inline script, for the site's content rule) raises it to the visitor's
// year and never lowers it. The page is the home page the renderer draws today (the golden copy render_test.mjs keeps).
const SITE = 'https://hour.example';
const GOLDEN = join(__dirname, '..', 'presence', 'golden', 'aurora-1.0.0');

async function open(page: Page, at: string) {
  await pinClock(page, at);
  await page.route('**/*', (route: Route) => route.fulfill({ status: 404, body: '' }));
  await page.route(`${SITE}/assets/**`, (route: Route) => {
    const file = join(GOLDEN, new URL(route.request().url()).pathname);
    if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: file.endsWith('.js') ? 'text/javascript' : 'text/css', body: readFileSync(file, 'utf8') });
  });
  await page.route(`${SITE}/`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: readFileSync(join(GOLDEN, 'index.html'), 'utf8') }));
  await page.goto(`${SITE}/`);
  return page.locator('footer .credit > span').first();
}

test.describe('the copyright year keeps itself current (builder item 838)', () => {
  test('on New Year’s Day, the year is the new one, with no publish', async ({ page }) => {
    const line = await open(page, '2027-01-01T18:00:00Z');
    await expect(line).toHaveText('© 2027 Golden Hour Events');
  });

  test('a visitor whose clock says an earlier year sees the drawn year, never an earlier one', async ({ page }) => {
    const line = await open(page, '2025-06-01T18:00:00Z');
    await page.waitForFunction(() => document.readyState === 'complete');
    await expect(line).toHaveText('© 2026 Golden Hour Events');
  });

  test.describe('with scripts off', () => {
    test.use({ javaScriptEnabled: false });
    test('the year the publish drew stays', async ({ page }) => {
      const line = await open(page, '2027-01-01T18:00:00Z');
      await expect(line).toHaveText('© 2026 Golden Hour Events');
    });
  });
});
