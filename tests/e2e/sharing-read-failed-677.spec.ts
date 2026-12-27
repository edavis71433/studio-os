import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// ── Builder 677 (review Dec 13, F466): Sharing never draws switches it couldn't read ──
// When the server answered with a fault, every switch was drawn at its default as if that were what is
// saved, on the page about who sees what. Any read that failed says so, and Try again reads it again.
const PEOPLE = { data: [], owner: { name: 'Sam Reyes', email: 'owner@example.com', signed_in: true, me: true }, studio: null, transfer: null, transfer_ready: true, can_transfer: 'owner' };
const SAVED = { data: { shares: [{ surface: 'drafts', item_id: null, shared: true }, { surface: 'media', item_id: null, shared: false }] } };   // both the other way from their defaults
type Says = 'fault' | 'gateway' | 'dropped' | 'odd' | 'saved';

async function open(page: Page, says: Says) {
  const read = { says, asked: 0 };
  await installApp(page, { api: { '/portal/members': PEOPLE } });
  await page.route((u) => /\/presence\/portal\/shares$/.test(u.pathname), async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    read.asked++;
    if (read.says === 'dropped') return r.abort('connectionreset');
    if (read.says === 'gateway') return r.fulfill({ status: 503, contentType: 'text/html', body: '<html>unavailable</html>' });
    if (read.says === 'fault') return r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'Your sharing choices couldn’t be read just now. Try again in a moment.' }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(read.says === 'odd' ? { data: null } : SAVED) });
  });
  await page.goto('/sharing.html');
  return read;
}
const main = (page: Page) => page.locator('#main');
const state = (page: Page, t: string) => page.locator('[role="group"] .rowitem').filter({ hasText: t }).locator('.state');

test.describe('Builder 677 (F466): Sharing, when what is saved couldn’t be read', () => {
  for (const says of ['fault', 'gateway', 'dropped', 'odd'] as Says[]) {
    test(`${says}: it says so, with no switch drawn`, async ({ page }) => {
      await open(page, says);
      await expect(main(page).getByRole('heading', { name: 'Couldn’t load this just now.' })).toBeVisible();
      await expect(page.getByRole('switch')).toHaveCount(0);
      await expect(main(page)).not.toContainText(/Visible|Hidden/);
      await expect(main(page).getByRole('button', { name: 'Try again' })).toBeVisible();
    });
  }

  test('Try again reads it again, and what comes is what is saved', async ({ page }) => {
    const read = await open(page, 'fault');
    const again = main(page).getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible();
    await again.press('Enter');
    await expect.poll(() => read.asked).toBe(2);
    await expect(again).toBeVisible();
    await expect(again).toBeFocused();   // the server is still out: the keyboard stays where it was
    await expect(page.getByRole('switch')).toHaveCount(0);
    read.says = 'saved';
    await again.press('Enter');
    await expect(state(page, 'Drafts')).toHaveText('Visible');
    await expect(state(page, 'Photos')).toHaveText('Hidden');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    expect(read.asked).toBe(3);
  });
});
