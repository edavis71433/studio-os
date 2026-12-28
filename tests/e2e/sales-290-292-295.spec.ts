import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { PAGE, PAGE_ID, DEAL_ID, HALF, editorRead } from './helpers/proposal-page-fixture';

// Sales items 290, 292 and 295, from the Nov 30 test (the proposal editor, proposal.html).
// 290 the editor kept old figures until it redrew: Accept read $250 beside a $3,800 total, How
//     they'll pay kept the halves from before a discount, a renamed package kept its old name on the
//     add-ons, and an add-on that starts ticked looked switched off. In Preview, Accept never
//     followed the picks. Each now follows every price change.
// 292 the cover's "From $2,550" ignored the discount and tax; it is the cheapest full total now.
// 295 Undo left the Design menu on the undone design; two packages could both be Most chosen; the
//     cover photo picker listed another client's pictures and a tile that never drew, and couldn't
//     upload; a long "Choose …" ran onto its pill's edge; Tax sat alone under Discount.
// Fake data only.

const READ = `GET /sales/proposals/${PAGE_ID}/page`;
const SAVE = `PUT /sales/proposals/${PAGE_ID}/page`;
type Body = Record<string, any>;
async function open(page: Page, read: unknown = editorRead(), extra: Record<string, unknown> = {}) {
  await installApp(page, { api: {
    [READ]: read,
    [SAVE]: (sent: Body) => ({ data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }),
    ...extra,
  } as never });
  await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
  await expect(page.locator('.pp')).toBeVisible();
}
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;
/** Where each one's top stands, all read in one go: a box that was just typed in is still being scrolled to, and between two reads the page moves on (builder 1108). */
const tops = (page: Page, ...sels: string[]) => page.evaluate((all) => all.map((sel) => Math.round(document.querySelector(sel)!.getBoundingClientRect().top)), sels);
const money = (c: number) => { const v = c / 100; return '$' + v.toLocaleString('en-US', Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

test.describe('290: the editor redraws what a price change moves', () => {
  test('a discount: the Accept button and both payment parts follow the new total', async ({ page }) => {
    await open(page);
    await expect(page.locator('.pp-project [data-pp-total]')).toHaveText('$3,900');
    await page.locator('#edDiscMode').selectOption('percent');
    await page.locator('#edDisc').fill('10');
    await expect(page.locator('.pp-project [data-pp-total]')).toHaveText('$3,510');
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$3,510');
    await expect(page.locator('[data-pp-parts] .pa')).toHaveText([money(175500), money(175500)]);
  });

  test('a renamed package is renamed on the add-ons too', async ({ page }) => {
    await open(page);
    // the caret at the very end of the name (End only reaches the end of a wrapped line)
    await page.locator('[data-path="price.packages.2.name"]').evaluate((el) => { (el as HTMLElement).focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(r); });
    await page.keyboard.type(' Plus');
    await expect(page.locator('[data-act="in-pkg"][data-add="0"][data-pkg="p3"]')).toHaveText('In Signature Plus');
  });

  test('an add-on that starts ticked looks switched on, as it counts', async ({ page }) => {
    const pg = JSON.parse(JSON.stringify(PAGE)); pg.price.addons[2].starts = true;
    await open(page, editorRead({ page: pg }));
    const on = page.locator('.pp-add[data-add="2"]');
    await expect(on).toHaveAttribute('data-starts', '1');
    const colour = (sel: string) => page.locator(sel).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await colour('.pp-add[data-add="2"] .pp-switch')).not.toBe(await colour('.pp-add[data-add="0"] .pp-switch'));
  });

  test('Preview: picking another package moves the Accept button with the total', async ({ page }) => {
    await open(page);
    await page.locator('#preview').evaluate((b) => (b as HTMLElement).click());   // behind ⋯ on smaller screens
    await page.locator('.pp-pkg').filter({ hasText: 'Signature' }).click();
    await expect(page.locator('.pp-project [data-pp-total]')).toHaveText('$5,900');
    await expect(page.locator('.pp-answer [data-pp-accept-total]')).toHaveText('$5,900');
  });
});

test.describe('292: the cover’s From figure is a real total', () => {
  test('with a discount and tax, it is the cheapest package’s full total', async ({ page }) => {
    // Essentials $2,400, less 10% is $2,160, plus 9.5% tax ($205.20) is $2,365.20
    await open(page, editorRead({ pricing: { discount: { mode: 'percent', value: 10 }, tax_pct: 9.5, schedule: HALF } }));
    await expect(page.locator('[data-pp-glance]').first()).toHaveText('From $2,365.20');
  });
});

test.describe('295: small editor faults', () => {
  test('Undo puts the Design menu back with the design', async ({ page }) => {
    test.skip(isPhone(page), 'the Design menu sits behind ⋯ on a phone');
    await open(page);
    await page.locator('#design').selectOption('letter');
    await expect(page.locator('.pp')).toHaveAttribute('data-design', 'letter');
    await page.locator('#undo').click();
    await expect(page.locator('.pp')).toHaveAttribute('data-design', 'photo');
    await expect(page.locator('#design')).toHaveValue('photo');
  });

  test('one package is Most chosen at a time', async ({ page }) => {
    await open(page);
    await page.locator('.pp-pkg[data-pkg="0"] [data-act="badge"]').click();
    await expect(page.locator('.pp-pkg[data-pkg="0"] .pp-badge')).toBeVisible();
    await expect(page.locator('.pp-pkg[data-pkg="1"] .pp-badge')).toBeHidden();
  });

  test('Discount and Tax share a row; How they’ll pay has its own', async ({ page }) => {
    await open(page);
    const [disc, tax, pay] = await tops(page, '#edDiscMode', '#edTax', '#edPay');
    expect(Math.abs(disc - tax)).toBeLessThanOrEqual(2);
    expect(pay).toBeLessThan(tax);
  });

  // builder item 996: on a phone "$1,200.50" was cut beside its kind, so Discount had been given a row of its own
  test('…with an amount in it too: all of the amount shows, and what is said under each can be read', async ({ page }) => {
    await open(page);
    const share = async () => { const [disc, tax] = await tops(page, '#edDiscMode', '#edTax'); expect(Math.abs(disc - tax)).toBeLessThanOrEqual(2); };
    const type = async (sel: string, words: string) => { await page.locator(sel).fill(words); await page.locator(sel).press('Tab'); };
    await page.locator('#edDiscMode').selectOption('fixed');
    await type('#edDisc', '$1,200.50');
    await expect(page.locator('#edDiscSay')).toHaveText('Takes $1,200.50 off.');
    await share();
    expect(await page.locator('#edDisc').evaluate((el) => el.scrollWidth - el.clientWidth), 'the amount is cut').toBeLessThanOrEqual(0);
    await type('#edDisc', '60 to 80');
    await type('#edTax', '8,25');
    const why = page.locator('.ed-cell .dds-why');
    await expect(why).toHaveText([/^Write one amount/, /^Write one percent/]);
    await share();
    for (const w of await why.all()) expect((await w.boundingBox())!.width, 'room for four words a line').toBeGreaterThan(130);
  });

  test('a long Choose wraps inside its pill', async ({ page }) => {
    await open(page);
    await page.locator('#preview').evaluate((b) => (b as HTMLElement).click());
    const pad = await page.locator('.pp-pick').first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
    expect(pad).toBeGreaterThanOrEqual(12);
  });

  test('the cover photo picker: the studio’s own and this customer’s photos, no broken tile, and an upload', async ({ page }) => {
    const ok = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';   // one transparent dot
    const ASSETS = [
      { id: 'own', kind: 'image', name: 'Studio shot', thumb: ok },
      { id: 'theirs', kind: 'image', name: 'Their storefront', thumb: ok, client_id: 'c-mine' },
      { id: 'other', kind: 'image', name: 'Another client’s logo', thumb: ok, client_id: 'c-other' },
      { id: 'pdf', kind: 'document', name: 'Brief', thumb: ok },
      { id: 'broken', kind: 'image', name: 'Gone', thumb: 'http://127.0.0.1:9/never.jpg' },
    ];
    let reads = 0;
    const read = editorRead({ deal: { id: DEAL_ID, title: 'Corner Café website', stage: 'qualified', converted_client_id: 'c-mine' } });
    await open(page, read, {
      'POST /media/upload-url': { data: { upload_url: 'https://uploads.example/put-here', media_id: 'fresh' } },
      'PATCH /assets/fresh': { data: { id: 'fresh' } },
    });
    await page.route('**/functions/v1/presence/assets?*', (route) => {
      reads++;
      const list = reads > 1 ? [...ASSETS, { id: 'fresh', kind: 'image', name: 'New one', thumb: ok }] : ASSETS;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { assets: list, total: list.length, shown: list.length } }) });
    });
    await page.route('https://uploads.example/**', (route) => route.fulfill({ status: 200, body: '' }));
    await page.locator('#photoBtn').click();
    const grid = page.locator('#phGrid');
    await expect(grid.locator('[data-ph]')).toHaveCount(2);   // the broken one leaves once it fails to draw
    await expect(grid.locator('[data-ph="own"]')).toBeVisible();
    await expect(grid.locator('[data-ph="theirs"]')).toBeVisible();
    await expect(grid.locator('[data-ph="other"], [data-ph="pdf"]')).toHaveCount(0);
    await page.locator('#phFile').setInputFiles({ name: 'new-photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    await expect(grid.locator('[data-ph="fresh"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#phUse')).toBeEnabled();
  });
});

// Sales item 329, live check Dec 20: right after one package was switched to monthly, the top bar still said its old total
// and the cover card "$0", though the page said Saved just now; only a reload drew "$19.99 a month". The editor's redraw
// now uses the words the page load uses.
test.describe('329: a package switched to monthly redraws its totals at once', () => {
  test('the cover card and the top bar read the monthly price without a reload', async ({ page }) => {
    const one = { ...PAGE, price: { lines: [], packages: [{ id: 'p1', name: 'Website care', blurb: '', cents: 1999, points: [], badge: '', starts: true }], addons: [] } };
    await open(page, editorRead({ page: one, pricing: { discount: null, tax_pct: null, schedule: null } }));
    await expect(page.locator('[data-pp-glance]')).toHaveText('$19.99');
    await expect(page.locator('.pp-top [data-pp-all]')).toHaveText('$19.99');
    await page.getByLabel('How often Website care is paid').selectOption('month');
    await expect(page.locator('[data-pp-glance]')).toHaveText('$19.99 a month');
    await expect(page.locator('.pp-top [data-pp-all]')).toHaveText('$19.99 a month');
  });
});
