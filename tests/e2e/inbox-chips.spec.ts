import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';

// Bold redesign — the Inbox list (Nov 2026). Under the search, one row of chips, each with
// its count. "Needs reply" is exactly what the line under them calls "waiting for a reply";
// Enquiries counts the open ones (the queue's own default). They switch the view in place.
// Sales item 284: the title's menu listed the same views again, so the chips are now the one
// way to pick a view, every view among them, and the title is the page's name.

const FEED = { data: {
  role: 'business_owner', moments: [], notices: [], last_published: null,
  pending_approvals: [{ id: 'p1', kind: 'infrastructure', title: 'Protect your email', summary: 'Add email authentication.', decide_path: '/foundations/plans/p1/decide' }],
  client_messages: [
    { type: 'message', project: 'Site build', project_id: 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa', client_id: 'c-1', client: 'Juniper Floral Co.', created_at: '2026-07-15T00:00:00Z', needs_reply: true, count: 2, thread_key: 'client:c-1', unread: true, href: '/projects.html' },
    { type: 'message', project: 'Booking page', project_id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', client_id: 'c-2', client: 'Ortiz Photography', created_at: '2026-07-10T00:00:00Z', needs_reply: false, count: 1, thread_key: 'client:c-2', unread: false, href: '/projects.html' },
    { type: 'support', id: 's-1', subject: 'Logo tweak', status: 'open', project: '', client_id: 'c-1', client: 'Juniper Floral Co.', created_at: '2026-07-14T00:00:00Z', thread_key: 'support:s-1', unread: true, href: '/projects.html?support=s-1' },
  ],
  enquiries: [
    { id: 'l-9', form_kind: 'quote', name: 'Priya Shah', email: 'priya@example.com', phone: '', message: 'Could you quote a small shop site?', status: 'new', created_at: '2026-07-13T00:00:00Z', thread_key: 'lead:l-9', unread: true },
  ],
} };
const API = {
  '/portal/feed': FEED,
  '/forms/inbox': { data: { submissions: [
    { id: 'l-9', form_kind: 'quote', name: 'Priya Shah', email: 'priya@example.com', phone: '', message: 'Could you quote a small shop site?', source_page: '/contact/', status: 'new', created_at: '2026-07-13T00:00:00Z' },
    { id: 'l-8', form_kind: 'contact', name: 'Dana Whitfield', email: 'dana@example.com', phone: '', message: 'Do you do logos?', source_page: '/', status: 'not_a_fit', created_at: '2026-07-01T00:00:00Z' },
  ], unread: 1 } },
  '/notifications': { data: [], unread_count: 0 },
};
const chips = (page: import('@playwright/test').Page) => page.locator('#vseg [data-vchip]');

test.describe('Inbox — the list’s chips (bold redesign)', () => {
  test('every view as a chip, each with its own count; All to start', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await expect(page.getByRole('group', { name: 'Show' })).toBeVisible();
    await expect(chips(page)).toHaveText(['Needs reply 4', 'Enquiries 1', 'Messages 2', 'Needs your OK 1', 'Website 2', 'Support 1', 'All 5']);
    await expect(page.locator('#vseg [data-vchip="everything"]')).toHaveAttribute('aria-pressed', 'true');
    // "Needs reply" is the line's "waiting for a reply", to the number
    await expect(page.locator('#lmeta')).toContainText('4 waiting for a reply');
  });

  test('a chip switches the view in place: the list, the title and the pressed chip follow', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await page.locator('#vseg [data-vchip="needs"]').click();
    await expect(page.locator('#vseg [data-vchip="needs"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#vseg [data-vchip="needs"]')).toBeFocused();
    await expect(page.locator('#rows [role=option]')).toHaveCount(4);
    await expect(page.locator('#rows')).not.toContainText('Ortiz Photography');   // you replied — waiting on them, not on you
    await page.locator('#vseg [data-vchip="enquiries"]').click();
    await expect(page.locator('#vseg [data-vchip="enquiries"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-ef="open"]')).toHaveAttribute('aria-pressed', 'true');   // the queue's own Open · New · All
    await expect(page.locator('#rows')).toContainText('Priya Shah');
    await page.locator('#vseg [data-vchip="support"]').click();
    await expect(page.locator('#vseg [data-vchip="support"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#rows [role=option]')).toHaveCount(1);
    await page.locator('#vseg [data-vchip="everything"]').click();
    await expect(page.locator('#rows')).toContainText('Ortiz Photography');
  });

  test('every view is a chip, the one way to pick one, and the title is just the page’s name (sales item 284)', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await expect(chips(page)).toHaveText([/^Needs reply/, /^Enquiries/, /^Messages/, /^Needs your OK/, /^Website/, /^Support/, /^All/]);
    await expect(page.locator('#pagehead')).toHaveText('Inbox');
    await expect(page.locator('#viewBtn, #viewMenu')).toHaveCount(0);
    await page.locator('#vseg [data-vchip="ok"]').click();
    await expect(page.locator('#vseg [data-vchip="ok"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#rows [role=option]')).toHaveCount(1);
    await expect(page.locator('#rows')).toContainText('Protect your email');
  });

  test('a view that doesn’t list the open conversation lets go of it (sales item 284)', async ({ page }, info) => {
    // Builder item 656: below 1024px the Inbox is stacked (a phone, a tablet held upright): an open
    // conversation takes the screen and hides the list and its chips, and ← Inbox lets go of it, so
    // there is nothing for a chip to let go of. This is about the side-by-side Inbox: the tablet runs it
    // held sideways (1080px, an iPad in landscape). Upright, the chip was hidden and every nightly run
    // since Dec 6 timed out on it; a phone is never wide enough.
    test.skip(info.project.name === 'mobile', 'on a phone an open conversation covers the list and its chips');
    if (info.project.name === 'tablet') await page.setViewportSize({ width: 1080, height: 810 });
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await page.locator('#rows [role=option]').filter({ hasText: 'Ortiz Photography' }).click();
    await expect(page.locator('#rpane')).toContainText('Ortiz Photography');
    await page.locator('#vseg [data-vchip="support"]').click();   // Ortiz has no support request
    await expect(page.locator('#rpane')).not.toContainText('Ortiz Photography');
    await expect(page.locator('#rows [aria-selected="true"]')).toHaveCount(0);
  });

  test('the counts follow the client lens; the search narrows the list, not the counts', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await expect(chips(page)).toHaveText(['Needs reply 4', 'Enquiries 1', 'Messages 2', 'Needs your OK 1', 'Website 2', 'Support 1', 'All 5']);
    const lens = page.locator('#lfilters select').first();
    await expect(lens).toBeVisible();
    await lens.selectOption('c-1');
    await expect(chips(page)).toHaveText(['Needs reply 2', 'Enquiries 0', 'Messages 1', 'Needs your OK 0', 'Website 0', 'Support 1', 'All 2']);   // Juniper's message and support thread
    await lens.selectOption('');
    await page.locator('#q').fill('ortiz');
    await expect(page.locator('#rows [role=option]')).toHaveCount(1);
    await expect(chips(page)).toHaveText(['Needs reply 4', 'Enquiries 1', 'Messages 2', 'Needs your OK 1', 'Website 2', 'Support 1', 'All 5']);
  });

  test('#needs opens straight onto Needs reply', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/inbox.html#needs');
    await expect(page.locator('#vseg [data-vchip="needs"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#rows [role=option]')).toHaveCount(4);
  });

  test('a phone: the chips wrap inside the width and nothing spills sideways', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'phone layout under test');
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await expect(chips(page)).toHaveCount(7);   // sales item 284: every view, so they take a second line
    const host = (await page.locator('#vseg').boundingBox())!;
    for (const b of await chips(page).all()) {
      const r = (await b.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(host.x - 1);
      expect(r.x + r.width).toBeLessThanOrEqual(host.x + host.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('no serious/critical axe violations on the list with the chips', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/inbox.html');
    await expect(chips(page)).toHaveCount(7);
    const r = await new AxeBuilder({ page }).include('.lpane').analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', '))).toEqual([]);
  });
});
