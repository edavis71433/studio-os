import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales item 241 (Nov 29 2026 review, files 04, 09 and 12), drawn in Figma beside Invoices (look-refresh
// file, node 509:19): the Documents page gets its own icon, a band with what is out with clients and its
// value, rows titled from their deal, Open showing the document as the client sees it, and old drafts
// folded away. Every name and amount is made up.

const at = (d: number) => daysFrom(PINNED_NOW, d);
const D = (n: number) => `d${n}d${n}d${n}d-2410-4111-8111-00000000000${n}`;
const doc = (n: number, over: Record<string, unknown>) => ({ kind: 'proposal', id: D(n), deal_id: `deal-${n}`, deal_title: 'Website refresh', deal_gone: false, title: 'Proposal', version: 1, business: 'Harbor Yoga', person: 'Sam Ortiz', amount_cents: 480000, state: 'out', replaced_by: null, sent_at: at(-12), opened_at: null, expires_at: at(20), decided_at: null, created_at: at(-12), reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: true, view_url: `https://fn.example/doc/${n}`, ...over });
const ITEMS = [
  doc(1, {}),
  doc(2, { kind: 'contract', title: 'Service agreement', deal_title: 'Booking page add-on', business: 'Blue Heron Plumbing', amount_cents: 195000, state: 'opened', opened_at: at(-1), sent_at: at(-3), created_at: at(-3), expires_at: at(3) }),
  doc(3, { kind: 'estimate', title: 'Estimate', deal_title: 'Spring menu photos', business: 'Corner Café', amount_cents: 65000, state: 'accepted', decided_at: at(0), sent_at: at(-5), created_at: at(-5), can_remind: false }),
  doc(4, { title: 'Logo refresh, two options', deal_title: 'Logo work', business: 'Cedar & Sage Salon', amount_cents: 680000, state: 'draft', sent_at: null, created_at: at(-120), can_remind: false, view_url: null }),
];
async function open(page: Page) {
  await pinClock(page);
  await installApp(page, { api: { '/sales/documents': { data: { items: ITEMS, today: PINNED_NOW.slice(0, 10), partial: false } } } });
  await page.goto('/documents.html');
}
const row = (page: Page, n: number) => page.locator(`[data-doc="${D(n)}"]`).filter({ visible: true });

test.describe('The Documents page, beside Invoices (sales item 241)', () => {
  test('its own icon in the header, where a blank square was', async ({ page }) => {
    await open(page);
    // the shell draws a header icon from its --ph-ic mask (shell.css); with none it was a blank square
    const mask = await page.locator('.dds-ph-ic[data-ic="documents"]').evaluate((el) => getComputedStyle(el).getPropertyValue('--ph-ic'));
    expect(mask).toContain('data:image/svg+xml');
  });

  test('a band says what is out with clients and its value, the oldest one waiting, and what runs out this week', async ({ page }) => {
    await open(page);
    const wall = page.locator('.wall');
    await expect(wall.locator('.tot .l')).toHaveText(['Out with clients', 'Opened', 'Yes this month', 'Expiring this week']);
    await expect(wall.locator('.hero .v')).toHaveText('$6,750');   // 4,800 + 1,950
    await expect(wall.locator('.hero .s')).toHaveText('2 documents waiting on an answer · the oldest 12 days: Website refresh, Harbor Yoga');
    await expect(wall.locator('.tot').nth(1).locator('.v')).toHaveText('1');
    await expect(wall.locator('.tot').nth(2).locator('.v')).toHaveText('$650');
    await expect(wall.locator('.tot.bad .s')).toHaveText('Booking page add-on');
  });

  test('rows are titled from their deal, and Open shows the document as the client sees it', async ({ page }) => {
    await open(page);
    await expect(row(page, 1).locator('.ttl')).toHaveText('Website refresh');
    await expect(row(page, 2).locator('.ttl')).toHaveText('Booking page add-on');
    await expect(row(page, 3).locator('.ttl')).toHaveText('Spring menu photos');
    const view = row(page, 1).getByRole('link', { name: 'Open Website refresh as they see it' });
    await expect(view).toHaveAttribute('href', 'https://fn.example/doc/1');
    await expect(view).toHaveAttribute('target', '_blank');
    await expect(row(page, 1).locator('.ttl')).toHaveAttribute('href', '/pipeline.html?deal=deal-1&dtab=billing');
  });

  test('a draft never sent and untouched for over 30 days folds away, and Show them brings it back', async ({ page }) => {
    await open(page);
    await expect(row(page, 4)).toHaveCount(0);
    const fold = page.locator('#oldDrafts');
    await expect(fold).toContainText('1 old draft, never sent and untouched for over 30 days, folded away: they count nowhere.');
    await page.locator('#oldToggle').click();
    await expect(row(page, 4)).toHaveCount(1);
    await expect(row(page, 4).locator('.ttl')).toHaveText('Logo refresh, two options');   // a title of its own stays
    await expect(row(page, 4).getByRole('link', { name: 'Open the deal for Logo refresh, two options' })).toBeVisible();
    await expect(page.locator('#oldToggle')).toHaveText('Fold them away');
  });
});
