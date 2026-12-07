import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 644: in Files, a client picked in the list while the Trash showed drew that client's
// library, but the page stayed in the Trash, so its chip went on marked on, dark, over the library.
// A client picked there now leaves the Trash for their files. The fixtures follow
// files-dec-6.spec.ts; every name is made up.
const NOW = '2026-12-07T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const id = (n: number) => `eeeeeeee-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const CLIENT = 'c6666666-6666-4666-8666-666666666666';
const base = { tags: [], asset_status: 'approved', state: 'approved', created_at: '2026-11-01T00:00:00Z', favorite: false, in_use: false, kind: 'image', mime: 'image/png', bytes: 620000, width: 1600, height: 1100 };
const OWN = { ...base, id: id(1), name: 'Studio logo', alt_text: 'The studio logo' };
const THEIRS = { ...base, id: id(2), name: 'Cedar Lane porch', alt_text: 'A porch', client_id: CLIENT, client_name: 'Cedar Lane' };
const GONE = { id: id(3), name: 'Old flyer', kind: 'image', bytes: 665, folder: '', trashed_at: '2026-12-07T17:00:00Z', goes_at: '2027-01-06T17:00:00Z', days_left: 30, by: 'Eric', live: false, kept_live: false, thumb: null };

async function openFiles(page: Page) {
  await page.addInitScript(() => { try { localStorage.setItem('dds-display:files', 'grid'); } catch { /* storage may be denied */ } });
  await installApp(page, { api: {
    '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } },
    '/assets/trash': { data: { files: [GONE], days: 30, available: true } },
    '/assets': { data: { assets: [OWN, THEIRS], total: 2, shown: 2, policy: 'immediate', trash: 1 } },
  } as never });
  await page.goto('/files.html');
  await expect(page.locator(`.tile[data-open="${OWN.id}"]`)).toBeVisible();
}
// the list sits in a drawer on a phone; its buttons are pressed as a person would after opening it
const pick = (page: Page, key: string) => page.locator(`#rail [data-client="${key}"]`).evaluate((b) => (b as HTMLElement).click());

test('644: a client picked while the Trash shows leaves the Trash for their files, and the chip goes off', async ({ page }) => {
  await openFiles(page);
  const chip = page.locator('#filters [data-col="trash"]');
  await chip.click();
  await expect(page.locator('.tband h2')).toHaveText('Trash');
  await expect(chip).toHaveAttribute('aria-current', 'true');
  await pick(page, CLIENT);
  await expect(page.locator(`.tile[data-open="${THEIRS.id}"]`)).toBeVisible();
  await expect(page.locator('.tband')).toHaveCount(0);
  await expect(chip).not.toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#filters [data-col="all"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator(`#rail [data-client="${CLIENT}"]`)).toHaveAttribute('aria-current', 'true');
});
