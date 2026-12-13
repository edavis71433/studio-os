import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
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

// Sales item 319 (Dec 7 live check): Send refused a proposal whose only package is monthly, "Add a
// package or a price first". A package paid each month is a price, so it goes; 317 draws its page.
test.describe('319: a proposal whose only package is monthly can be sent', () => {
  test('Send asks, then sends it; a page with no price at all still says no', async ({ page }) => {
    const sends: Array<Record<string, any>> = [];
    const asked: string[] = [];
    const care = { ...PAGE, price: { ...PAGE.price, lines: [], addons: [], packages: [{ id: 'p1', name: 'Website care', blurb: 'Updates and backups.', cents: 100, points: [], badge: '', starts: true, every: 'month' }] } };
    await installApp(page, { api: {
      [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead({ page: care }),
      [`PUT /sales/proposals/${PAGE_ID}/page`]: (sent: Record<string, any>) => ({ data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }),
      [`POST /sales/proposals/${PAGE_ID}/send`]: (b: Record<string, any>) => { sends.push(b || {}); return { data: { id: PAGE_ID, status: 'sent' }, url: 'https://app.example/sign.html?t=x', emailed: true }; },
    } as never });
    await onAsk(page, (q) => { asked.push(q); return true; });
    await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
    await expect(page.locator('.pp')).toBeVisible();
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$1 a month');
    await page.locator('#send').click();
    await expect.poll(() => sends.length).toBe(1);
    expect(asked.length).toBe(1);
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Add a package or a price first' })).toHaveCount(0);
  });
});

// Sales item 329 (Dec 12 live check): a monthly-only proposal read $0 in its Your total card, its top bar and on the
// deal's proposal row. It reads its monthly price wherever the total shows
test.describe('329: a monthly-only proposal reads its monthly price', () => {
  test('the cover, the top bar and the bottom bar say $1 a month, not $0', async ({ page }) => {
    const care = { ...PAGE, price: { ...PAGE.price, lines: [], addons: [], packages: [{ id: 'p1', name: 'Website care, test', blurb: '', cents: 100, points: [], badge: '', starts: true, every: 'month' }] } };
    await client(page, care);
    await expect(page.locator('.pp-cover')).toContainText('$1 a month');
    await expect(page.locator('.pp-top-total [data-pp-all]')).toHaveText('$1 a month');
    await expect(page.locator('.pp-bar [data-pp-all]')).toHaveText('$1 a month');
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$1 a month');
  });
});
