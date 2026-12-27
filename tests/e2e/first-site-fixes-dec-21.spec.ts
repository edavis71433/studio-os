import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { API } from './helpers/editor';

// "Building a client's site", the faults of Dec 21 2026: builder items 849, 852, 740, 482, 739, 596, 747, 657.

const PHOTOS = ['m1', 'm2', 'm3'].map((id) => ({ id, thumb: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', alt_text: `Photo ${id}`, used_by: [] }));

type Write = { method: string; path: string; body: any };
/** The editor on Design, with these sections on the home page: what each save sent, in order. */
async function openPage(page: Page, blocks: Array<Record<string, unknown>>, main: string, api: Record<string, unknown> = {}, head = ''): Promise<Write[]> {
  const writes: Write[] = [], n: Record<string, number> = {};
  const meta = blocks.map((b, i) => { const t = String(b.type), at = n[t] = (n[t] || 0) + 1, sid = at > 1 ? `${t}-${at}` : t; return { sid, key: `block_${sid}`, src_index: i }; });
  let settings: Record<string, unknown> = { blocks, pages: [], section_meta: { blocks: meta, pages: {} } };
  await installApp(page, { api: { ...API, ...api, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method: req.method(), path, body });
    if (path === '/settings') settings = { ...settings, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: path === '/settings' ? settings : body || {} }) });
  });
  const html = `<!doctype html><html><head><meta charset="utf-8">${head}</head><body><main id="main">${main}</main></body></html>`;
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('/presence.html#design');
  await page.frameLocator('#designPreview').locator('main h2').first().waitFor();
  await settled(page);
  return writes;
}
/** The same with one section. */
const openEditor = (page: Page, block: Record<string, unknown>, inner: string, api: Record<string, unknown> = {}) =>
  openPage(page, [block], `<section id="a" data-dds-sid="${block.type}" data-dds-key="block_${block.type}" data-dds-src="0" class="block"><h2 data-dds-field="title">${String(block.title || '')}</h2>${inner}</section>`, api);
const sections = (writes: Write[]) => writes.filter((w) => w.path === '/settings' && w.method === 'PUT' && Array.isArray(w.body?.blocks));

test.describe('builder 849: a column keeps everything it holds, whatever is changed in its panel', () => {
  test('text, button, width, photo, heading, the component’s own lines and the columns beside it: only what was changed changes', async ({ page }) => {
    test.slow();   // ten changes, each with its save to wait for
    const table = { type: 'table', title: 'Prices', headers: ['Name', 'Price'], rows: [['Basic', '$10']] };
    // 5 of 12 is a width dragged on the page: the panel's own list doesn't have it
    let want: any = { body: 'Our prices.', image_id: 'm1', button: { label: 'Book', url: 'https://example.com/book' }, span: 5, block: table };
    const writes = await openEditor(page, { type: 'columns', id: 'columns', title: 'Why us', columns: [want, { body: 'Second.', span: 7 }] }, '<p>Our prices.</p>', { '/media': { data: PHOTOS } });
    await page.evaluate(() => (window as any).eeEditBlock(0));
    const card = page.locator('#blocksCard');
    const saved = async (what: string) => { await settled(page); expect.soft(sections(writes).at(-1)?.body.blocks[0].columns[0], what).toEqual(want); };
    const type = async (box: ReturnType<typeof card.getByPlaceholder>, words: string) => { await box.fill(words); await box.blur(); };

    await type(card.getByPlaceholder('This column’s text…').first(), 'Our new prices.');
    want = { ...want, body: 'Our new prices.' };
    await saved('after its text');
    await type(card.getByPlaceholder('Button label (optional)').first(), 'Book a table');
    want = { ...want, button: { ...want.button, label: 'Book a table' } };
    await saved('after its button’s words');
    await type(card.getByPlaceholder('Button link (optional)').first(), 'https://example.com/tables');
    want = { ...want, button: { ...want.button, url: 'https://example.com/tables' } };
    await saved('after its button’s link');
    await type(card.getByPlaceholder('Name | Price').first(), 'Name | Price\nBasic | $12');
    want = { ...want, block: { ...table, rows: [['Basic', '$12']] } };
    await saved('after the table’s own lines');
    await card.locator('select').filter({ has: page.locator('option', { hasText: 'Auto (equal)' }) }).first().selectOption('8');
    want = { ...want, span: 8 };
    await saved('after its width');
    await card.getByRole('button', { name: 'Change image' }).first().click();
    await page.locator('#pickerGrid .mcell').nth(1).click();
    await settled(page);
    want = { ...want, image_id: sections(writes).at(-1)?.body.blocks[0].columns[0].image_id };
    expect(want.image_id, 'the photo picked is the one saved').not.toBe('m1');
    await saved('after its photo');
    await type(card.getByPlaceholder('This column’s text…').nth(1), 'The second one.');
    await saved('after the text of the column beside it');
    // the button goes when its words do, and nothing else goes with it
    await type(card.getByPlaceholder('Button label (optional)').first(), '');
    { const { button: _gone, ...rest } = want; want = rest; }
    await saved('after its button is taken off');
    // "none" takes the component away once the question is answered (review of Dec 22, 11), and only that
    await card.locator('select').filter({ has: page.locator('option', { hasText: 'none (use the text above)' }) }).first().selectOption('');
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Change column 1?' }).getByRole('button', { name: 'Change it' }).click();
    { const { block: _gone, ...rest } = want; want = rest; }
    await saved('after the component is taken out on purpose');
  });
});

// Drawn as the site draws them (lib/site_blocks.ts): a line and an empty space are each a <div>, never a <section>.
const DIVIDERS = {
  blocks: [{ type: 'richtext', title: 'First words' }, { type: 'divider', style: 'line', size: 'medium' }, { type: 'richtext', title: 'Last words' }, { type: 'divider', style: 'space', size: 'medium' }],
  main: '<section data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="0" class="block wrap"><h2>First words</h2></section>'
    + '<div data-dds-sid="divider" data-dds-key="block_divider" data-dds-src="1" class="block wrap block-divider div-line div-medium"><hr></div>'
    + '<section data-dds-sid="richtext-2" data-dds-key="block_richtext-2" data-dds-src="2" class="block wrap"><h2>Last words</h2></section>'
    + '<div data-dds-sid="divider-2" data-dds-key="block_divider-2" data-dds-src="3" class="block-divider div-space div-medium" aria-hidden="true"></div>',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><style>main{padding-bottom:500px}section{padding:60px 0}.block-divider{padding-top:0;padding-bottom:0}.block-divider hr{border:none;border-top:1px solid #999;margin:0}.div-medium{--div-gap:36px}'
    + '.block-divider.div-line{margin-top:var(--div-gap,36px);margin-bottom:var(--div-gap,36px)}.div-space{height:var(--div-gap,36px)}</style>',
};

test.describe('builder 747: a Divider can be picked on the page and in Layers, and hidden on phones', () => {
  test('@touch the pointer beside the line, or a finger, picks it; it can be moved and taken away, and Add section stands on both sides of it', async ({ page, hasTouch }) => {
    const writes = await openPage(page, DIVIDERS.blocks, DIVIDERS.main, {}, DIVIDERS.head);
    const canvas = page.frameLocator('#designPreview'), bar = canvas.locator('#dds-dc-bar'), chip = canvas.locator('#dds-dc-chip');
    // the line itself is one pixel tall: the empty space beside it counts as the Divider
    for (const [what, at, off] of [['the line', '.div-line', -14], ['the empty space', '.div-space', 14]] as const) {
      await canvas.locator(at).evaluate((e) => e.scrollIntoView({ block: 'center' }));   // a phone's dock covers the foot of the page
      await settled(page);
      const box = (await canvas.locator(at).boundingBox())!, x = box.x + box.width * 0.6, y = box.y + off;   // clear of the dock at the left
      if (hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.move(x, y);
      await expect(canvas.locator(at), `${what} is the one picked`).toHaveClass(/dc-hot/);
      await expect(bar, `${what} shows its tools`).toHaveClass(/\bon\b/);
      await expect(chip, `${what} is named`).toContainText('Divider');
    }
    expect(await canvas.locator('.dc-ins').evaluateAll((els) => els.map((e) => e.getAttribute('data-gap'))), 'a place to add before and after every section').toEqual(['0', '1', '2', '3', '4']);
    // the empty space is the one picked now
    const press = async (name: string) => { const b = bar.getByRole('button', { name }); if (hasTouch) await b.tap(); else await b.click(); };
    await press('Duplicate this section');
    await settled(page);
    const kinds = () => sections(writes).at(-1)?.body.blocks.map((b: any) => b.style || b.type);
    expect(kinds(), 'a copy beside it').toEqual(['richtext', 'line', 'richtext', 'space', 'space']);
    await page.evaluate(() => (window as any).dcMove(3, 2));
    await settled(page);
    expect(kinds(), 'moved up').toEqual(['richtext', 'line', 'space', 'richtext', 'space']);
  });
  test('Layers lists it in its place, a press picks it, and its card hides it on phones and keeps that when its size changes', async ({ page }) => {
    test.slow();   // three changes, each with its save to wait for
    const writes = await openPage(page, DIVIDERS.blocks, DIVIDERS.main, {}, DIVIDERS.head);
    await page.evaluate(() => (window as any).openTrayPanel('contents'));
    const rows = page.locator('#designTreeList .dc-tree-row.block');
    await expect(rows.locator('.dc-tree-name')).toHaveText(['First words', 'Divider / space', 'Last words', 'Divider / space']);   // builder item 854: by its heading
    await rows.nth(1).locator('.dc-tree-main').click();
    const canvas = page.frameLocator('#designPreview');
    await expect(canvas.locator('.div-line')).toHaveClass(/dc-hot/);
    await expect(canvas.locator('#dds-dc-bar').getByRole('button', { name: 'Edit this section' })).toBeVisible();

    await page.evaluate(() => (window as any).eeEditBlock(1));
    const card = page.locator('#settingsPanel');
    await expect(card.getByLabel('Heading'), 'a Divider shows no heading, so its card asks for none').toHaveCount(0);
    await card.getByRole('tab', { name: 'When' }).click();
    await card.getByRole('button', { name: 'Desktop only' }).click();
    await settled(page);
    const saved = () => sections(writes).at(-1)?.body.blocks[1];
    expect(saved()).toEqual({ type: 'divider', style: 'line', size: 'medium', look: { hideOn: 'mobile' } });
    await card.getByRole('tab', { name: 'Content' }).click();
    await card.getByLabel('Size').selectOption('large');
    await settled(page);
    expect(saved(), 'a new size keeps it hidden on phones').toEqual({ type: 'divider', style: 'line', size: 'large', look: { hideOn: 'mobile' } });
    await card.getByRole('tab', { name: 'When' }).click();
    await card.getByRole('button', { name: 'All screens' }).click();
    await settled(page);
    expect(saved()).toEqual({ type: 'divider', style: 'line', size: 'large' });
  });
});
