import { test, expect } from '@playwright/test';
import { installApp } from './helpers/app';

// Found Nov 9 2026 testing the photo cut-out live: the Stock Library found nothing even for
// its own suggestion "coffee". Pexels was refusing the key, and every refusal became an empty
// list, so Files said "No photos match that search". The server now says why, and Files shows it.
const API = {
  '/assets/collections': { data: [] },
  '/assets/health': { data: { findings: [] } },
  '/assets': { data: { assets: [], total: 0, shown: 0, live_count: 0, policy: 'immediate', storage: { used_bytes: 0, files: 0, max_bytes: 1073741824, max_files: 100, level: 'ok' } } },
};

test('a refused stock search says why, never "No photos match"', async ({ page }) => {
  await installApp(page, { api: API });
  const said = 'The stock library’s key for Pexels isn’t being accepted, so no photos came back. Your studio can renew it.';
  await page.route('**/functions/v1/presence/stock/search**', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'provider_failed', provider: 'Pexels', message: said }) }));
  await page.goto('/files.html');
  await page.getByRole('button', { name: 'More filters' }).click();   // bold redesign: Stock Library waits behind More filters
  await page.getByRole('button', { name: 'Stock Library' }).click();
  await expect(page.getByRole('status').filter({ hasText: said })).toBeVisible();
  await expect(page.getByText('No photos match that search.')).toHaveCount(0);
});

test('…and a search that finds nothing still says so', async ({ page }) => {
  await installApp(page, { api: { ...API, '/stock/search': { data: { provider: 'Pexels', license: { name: 'Pexels License' }, images: [] } } } });
  await page.goto('/files.html');
  await page.getByRole('button', { name: 'More filters' }).click();   // bold redesign: Stock Library waits behind More filters
  await page.getByRole('button', { name: 'Stock Library' }).click();
  await page.getByRole('searchbox', { name: 'Search stock photos' }).fill('zzzz');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No photos match that search.')).toBeVisible();
});

// Found Dec 6 2026 (test-reliability): opening the Stock Library starts a search, and when its answer
// came back the page drew the search box again, empty. Words someone had already started typing were
// lost, and the cursor with them; on a slow connection that is most of a search. The test above
// failed this way 14 times on GitHub, Dec 3 to 6.
test('words typed while the library is still opening stay in the box, with the cursor', async ({ page }) => {
  await installApp(page, { api: API });
  let answerFirst!: () => void;
  const firstHeld = new Promise<void>((r) => { answerFirst = r; });
  const asked: string[] = [];
  await page.route('**/functions/v1/presence/stock/search**', async (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') || '';
    asked.push(q);
    if (asked.length === 1) await firstHeld;   // the opening search is slow to answer
    const images = q ? [] : [{ id: 'px-1', thumb: '/thumbs/sections/accordion.jpg', alt: 'A tidy desk', credit: 'Photo by A. Maker' }];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { provider: 'Pexels', license: { name: 'Pexels License' }, images } }) });
  });
  await page.goto('/files.html');
  await page.getByRole('button', { name: 'More filters' }).click();
  await page.getByRole('button', { name: 'Stock Library' }).click();
  const box = page.getByRole('searchbox', { name: 'Search stock photos' });
  await box.fill('bakery');                                            // typed before the first answer
  await expect.poll(() => asked).toEqual(['']);
  answerFirst();
  await expect(page.getByRole('button', { name: 'Add to my files' })).toHaveCount(1);   // that answer is drawn
  await expect(box).toHaveValue('bakery');
  await expect(box).toBeFocused();
  await page.keyboard.type('s');                                       // and the cursor is where it was
  await expect(box).toHaveValue('bakerys');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No photos match that search.')).toBeVisible();
  expect(asked).toEqual(['', 'bakerys']);
});
