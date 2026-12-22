import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { API } from './helpers/editor';

// "Building a client's site", the faults of Dec 21 2026: builder items 849, 852, 740, 482, 739, 596, 747, 657.

const PHOTOS = ['m1', 'm2', 'm3'].map((id) => ({ id, thumb: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', alt_text: `Photo ${id}`, used_by: [] }));

type Write = { method: string; path: string; body: any };
/** The editor on Design, with one section: what each save sent, in order. */
async function openEditor(page: Page, block: Record<string, unknown>, inner: string, api: Record<string, unknown> = {}): Promise<Write[]> {
  const type = String(block.type), writes: Write[] = [];
  let settings: Record<string, unknown> = { blocks: [block], pages: [], section_meta: { blocks: [{ sid: type, key: `block_${type}`, src_index: 0 }], pages: {} } };
  await installApp(page, { api: { ...API, ...api, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method: req.method(), path, body });
    if (path === '/settings') settings = { ...settings, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: path === '/settings' ? settings : body || {} }) });
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section id="a" data-dds-sid="${type}" data-dds-key="block_${type}" data-dds-src="0" class="block"><h2 data-dds-field="title">${String(block.title || '')}</h2>${inner}</section></main></body></html>`;
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('/presence.html#design');
  await page.frameLocator('#designPreview').locator('#a h2').waitFor();
  await settled(page);
  return writes;
}
const sections = (writes: Write[]) => writes.filter((w) => w.path === '/settings' && w.method === 'PUT' && Array.isArray(w.body?.blocks));

test.describe('builder 849: a column keeps everything it holds, whatever is changed in its panel', () => {
  test('text, button, width, photo, heading, the component’s own lines and the columns beside it: only what was changed changes', async ({ page }) => {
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
    // "none" takes the component away, and only that
    await card.locator('select').filter({ has: page.locator('option', { hasText: 'none (use the text above)' }) }).first().selectOption('');
    { const { block: _gone, ...rest } = want; want = rest; }
    await saved('after the component is taken out on purpose');
  });
});
