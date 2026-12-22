import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { API } from './helpers/editor';

// Builder item 674 (what a column holds), Dec 21 2026. Every word here is invented.

type Block = Record<string, any>;
const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const MEDIA = ['m1', 'm2'].map((id) => ({ id, thumb: DOT, alt_text: `Photo ${id}`, used_by: [] }));
/** Edit site over these sections, with a server that keeps what it is sent, so a reload shows what was saved. */
async function open(page: Page, blocks: Block[]) {
  const n: Record<string, number> = {};
  const meta = blocks.map((b, i) => { const at = n[b.type] = (n[b.type] || 0) + 1, sid = at > 1 ? `${b.type}-${at}` : b.type; return { sid, key: `block_${sid}`, src_index: i }; });
  const kept: { settings: Block } = { settings: { blocks, pages: [], section_meta: { blocks: meta, pages: {} } } };
  await installApp(page, { api: { ...API, '/settings': { data: kept.settings }, '/media': { data: MEDIA } } as never });
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() === 'PUT') kept.settings = { ...kept.settings, ...route.request().postDataJSON() };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: kept.settings }) });
  });
  const main = meta.map((m, i) => `<section id="${m.sid}" data-dds-sid="${m.sid}" data-dds-key="${m.key}" data-dds-src="${i}" class="block block-${blocks[i].type}"><h2>${m.sid}</h2></section>`).join('');
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main">${main}</main></body></html>` }));
  await page.goto('/presence.html#design');
  await ready(page);
  return kept;
}
async function ready(page: Page) {
  await page.frameLocator('#designPreview').locator('main h2').first().waitFor();
  await settled(page);
}
const edit = (page: Page, bi: number) => page.evaluate((i) => (window as any).eeEditBlock(i), bi);
const card = (page: Page) => page.locator('#blocksCard');

test.describe('builder 674: what a column holds stays in it', () => {
  const table = { type: 'table', headers: ['Job', 'Price'], rows: [['Leak', '$95'], ['Drain', '$40']] };
  test('a table in a column is still there once its width is changed, and after a reload', async ({ page }) => {
    const kept = await open(page, [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: '', block: table }, { body: 'Call us any day.' }] }]);
    await edit(page, 0);
    const lines = card(page).getByPlaceholder('Name | Price').first(), width = card(page).locator('select').filter({ has: page.locator('option', { hasText: 'Auto (equal)' }) }).first();
    await expect(lines).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
    await width.selectOption('6');
    await settled(page);
    await expect(lines).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
    expect(kept.settings.blocks[0].columns[0]).toEqual({ body: '', span: 6, block: table });
    await page.reload();
    await ready(page);
    await edit(page, 0);
    await expect(width).toHaveValue('6');
    await expect(lines).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
  });

  test('fewer columns asks first when the one to go holds only a table', async ({ page }) => {
    const kept = await open(page, [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: 'Call us any day.' }, { body: '', block: table }] }]);
    const before = JSON.stringify(kept.settings.blocks);
    await page.evaluate(() => { void (window as any).dcSetColumns(0, 1); });
    const ask = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'The extra column’s content will be removed' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: /^(Cancel|Keep|No)/ }).first().click();
    await settled(page);
    expect(JSON.stringify(kept.settings.blocks), 'left as it was').toBe(before);
  });
});
