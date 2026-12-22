import { test, expect, Page, Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Builder item 737: a second press while the first is out sends nothing more ──
// Review of Dec 13: the Sharing switch (27 #20i), the first-run draft (27 #20d, which asked the AI for two
// drafts) and Files Duplicate (21 #7b, two copies; a refusal hid the server's reason). Each press here is
// held at the server until the second press has been made; only one request may have gone.

/** Hold every request to `path` with `method` until release(); count them. */
async function hold(page: Page, path: string, method: string, body: unknown, status = 200) {
  let count = 0, release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route(`**/functions/v1/presence${path}`, async (route: Route) => {
    if (route.request().method() !== method) return route.fallback();
    count++;
    await held;
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return { count: () => count, release: () => release() };
}

test('Sharing: pressing a switch twice before the first save answers sends one save', async ({ page }) => {
  const ME = { name: 'Sam Reyes', email: 'owner@example.com', signed_in: true, me: true };
  await pinClock(page);
  await installApp(page, { api: { '/portal/members': { data: [], owner: ME, studio: null, transfer: null, transfer_ready: true, can_transfer: 'owner' }, '/portal/shares': { data: { shares: [] } } } });
  const h = await hold(page, '/portal/shares', 'POST', { data: { ok: true } });
  await page.goto('/sharing.html');
  const sw = page.locator('[data-surface="drafts"]');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect.poll(h.count).toBe(1);
  await sw.click();
  await page.waitForTimeout(300);
  h.release();
  await expect(page.getByText('Shared with reviewers.')).toBeVisible();
  expect(h.count()).toBe(1);
  await expect(sw).toHaveAttribute('aria-checked', 'true');
});

test('First draft: pressing Draft my website twice asks for one draft, and Review opens the same business', async ({ page }) => {
  await pinClock(page);
  await installApp(page, { api: { '/settings': { data: { industry_key: 'generic' } }, '/offerings': { data: [] }, 'GET /writer/drafts': { data: [] } } });
  // the industry save is where the second press got in: hold it
  const s = await hold(page, '/settings', 'PUT', { data: { ok: true } });
  let generates = 0;
  await page.route('**/functions/v1/presence/writer/generate', async (route: Route) => { generates++; await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'd-1' } }) }); });
  await page.goto('/get-started.html');
  await page.locator('#desc').fill('A barber shop in the middle of town with three chairs.');
  const build = page.locator('#build');
  await build.click();
  await expect.poll(s.count).toBe(1);
  await build.click({ force: true }).catch(() => { /* disabled: the press can't land, which is the point */ });
  s.release();
  await expect(page.getByText('Your website is ready to review.')).toBeVisible();
  expect(s.count()).toBe(1);
  expect(generates).toBe(1);
});

test('Files: Duplicate pressed twice makes one copy, and a refusal says the server\'s reason', async ({ page }) => {
  const SHOP = { id: 'aaaaaaaa-0000-4000-8000-000000000737', name: 'Shop front', kind: 'image', mime: 'image/jpeg', bytes: 120000, width: 1200, height: 800, alt_text: 'The shop front', asset_status: 'approved', state: 'approved', favorite: false, in_use: false, created_at: '2026-12-01T10:00:00Z', tags: [] };
  const detail = { data: { asset: SHOP, usage: [], usage_complete: true, versions: { has_history: false }, summary: { headline: '' } } };
  await pinClock(page);
  await installApp(page, { api: { '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } }, '/assets': { data: { assets: [SHOP], total: 1, shown: 1, policy: 'immediate' } }, [`/assets/${SHOP.id}`]: detail } });
  const d = await hold(page, `/assets/${SHOP.id}/duplicate`, 'POST', { error: 'plan_full', message: 'Your plan’s space is full. Remove a file or move up a plan to add more.' }, 409);
  await page.addInitScript(() => { try { localStorage.setItem('dds-display:files', 'grid'); } catch { /* */ } });
  await page.goto('/files.html');
  await page.getByRole('button', { name: 'Open Shop front' }).first().click();
  await expect(page.locator('#panel .ptitle')).toHaveText('Shop front');
  const dup = page.getByRole('button', { name: 'Duplicate' });
  await dup.click();
  await expect.poll(d.count).toBe(1);
  await dup.click();
  await page.waitForTimeout(300);
  d.release();
  await expect(page.getByText('Your plan’s space is full. Remove a file or move up a plan to add more.')).toBeVisible();
  expect(d.count()).toBe(1);
});
