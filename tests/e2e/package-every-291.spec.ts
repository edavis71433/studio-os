import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { PAGE, PAGE_ID, DEAL_ID, PAGE_PROPOSAL, editorRead } from './helpers/proposal-page-fixture';
import { pinClock } from './helpers/clock';

// Sales item 291 (Nov 30 test): a package could only be "one time", so a monthly care plan read
// "one time" to the client. The server's half is tests/presence/package_every_291_test.mjs.
// Made-up names only. The clock is pinned to Monday Nov 30 2026.

test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });

// Growth (the starting package) paid each month; the others one time
const MONTHLY = { ...PAGE, price: { ...PAGE.price, lines: [{ label: 'Set-up', qty: 1, unit_cents: 50000 }], packages: PAGE.price.packages.map((p) => p.id === 'p2' ? { ...p, name: 'Growth care', cents: 15000, every: 'month' } : p) } };
const TOKEN = 'Zmxvdw.abc123';
async function client(page: Page, pg = MONTHLY) {
  const proposal = { ...PAGE_PROPOSAL, page: pg, line_items: [{ label: 'Set-up', qty: 1, unit_cents: 50000 }, { __meta__: { recurring: { label: 'Growth care', cents: 15000, every: 'month' } } }], subtotal_cents: 50000 };
  await page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
    kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: 'd-1', title: 'Corner Café website' },
    proposal, proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
    ask: { email: 's***@example.com', needs_email: false }, client: { name: 'Sam Lee', business: 'Corner Café' },
  } }) }));
  await page.goto(`/sign.html?t=${TOKEN}`);
  await expect(page.locator('.pp-title')).toBeVisible();
}
const pkg = (page: Page, name: string) => page.locator('.pp-pkg').filter({ hasText: name });

test.describe('291: the client sees how often each package is paid', () => {
  test('each package says one time or a month; the card and Accept say what follows the total', async ({ page }) => {
    await client(page);
    await expect(pkg(page, 'Essentials').locator('.pp-amt')).toHaveText('$2,400one time');
    await expect(pkg(page, 'Growth care').locator('.pp-amt')).toHaveText('$150a month');
    const card = page.locator('.pp-project');
    await expect(card.locator('[data-pp-total]').first()).toHaveText('$500');                          // the one-time price: the set-up
    await expect(card.locator('[data-pp-recur]')).toHaveText('Then $150 a month for Growth care.');
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$500, then $150 a month');
    // a one-time package instead: nothing follows, and Accept says its total
    await pkg(page, 'Essentials').click();
    await expect(card.locator('[data-pp-recur]')).toHaveCount(0);
    await expect(card.locator('[data-pp-total]').first()).toHaveText('$2,900');
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$2,900');
  });
});

test.describe('291: the studio picks how often in the editor', () => {
  test('one time, a month or a year on each package; the total and Accept follow', async ({ page }) => {
    const saves: Array<Record<string, any>> = [];
    await installApp(page, { api: {
      [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead(),
      [`PUT /sales/proposals/${PAGE_ID}/page`]: (sent: Record<string, any>) => { saves.push(sent); return { data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }; },
    } as never });
    await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
    await expect(page.locator('.pp')).toBeVisible();
    const every = page.getByLabel('How often Growth is paid');
    await expect(every).toHaveValue('once');
    await every.selectOption('month');
    // sales item 317: a monthly-only pick is the choice: the card names it, with no "Nothing chosen yet, $0"
    await expect(page.locator('.pp-project [data-pp-lines]')).toContainText('Growth');
    await expect(page.locator('.pp-project [data-pp-lines]')).toContainText('$3,900 a month');
    await expect(page.locator('.pp-project')).not.toContainText('Nothing chosen yet');
    await expect(page.locator('.pp-project [data-pp-recur]')).toHaveCount(0);
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$3,900 a month');
    // …and Accept's words are one line of text, not two columns
    expect(await page.locator('.pp-answer .pp-btn.go').evaluate((b) => getComputedStyle(b).display)).toBe('block');
    await expect.poll(() => saves.length, { timeout: 8000 }).toBeGreaterThan(0);
    expect(saves[saves.length - 1].page.price.packages.find((p: { id: string }) => p.id === 'p2').every).toBe('month');
  });
});
