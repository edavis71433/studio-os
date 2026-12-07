import { test, expect, type Page, type Route } from '@playwright/test';
import { mountCanvas } from './helpers/editor';

// ── The editor's photos, from the full test of Nov 30 2026 ──
// 480 an iPhone photo (HEIC) dragged in from a Mac was turned away as "not a JPEG, PNG or WebP
//     photo". Where the browser can read it, it goes in as a JPEG; where it can't, the editor
//     says so plainly. The old "describe it first, then upload" panel, which nothing could open,
//     is gone.
// 577 the photo editor's Edit button: each photo in the Photos panel that the editor can open has
//     its pencil (the list now carries each photo's type, tests/presence/photos_panel_577_586_test.mjs).
// 586 a stock search's words stayed in the box on Yours, hiding a photo just uploaded: each tab
//     keeps its own words, and an upload shows on Yours at once.
// Hermetic: the photo list and the uploads are this file's own. Every project runs it.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const THUMB = 'data:image/png;base64,' + PNG.toString('base64');
type Photo = { id: string; alt_text: string; thumb: string; mime?: string; used_by: string[] };
interface World { media: Photo[]; ups: Array<Record<string, unknown>>; puts: Array<{ type: string; bytes: number }>; stock: string[]; assets: string[] }

async function mount(page: Page, media: Photo[]): Promise<World> {
  const w: World = { media: media.slice(), ups: [], puts: [], stock: [], assets: [] };
  await mountCanvas(page, { beforeGoto: async (p) => {
    await p.route('**/functions/v1/presence/media**', (route: Route) => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() === 'GET' && /\/media$/.test(path)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: w.media }) });
      if (req.method() === 'POST' && /\/media\/upload-url$/.test(path)) {
        const b = req.postDataJSON(); w.ups.push(b);
        const id = 'up' + w.ups.length;
        w.media = [{ id, alt_text: String(b.alt_text), thumb: THUMB, mime: String(b.mime), used_by: [] }, ...w.media];
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { upload_url: new URL('/e2e-up/' + id, p.url()).toString(), media_id: id } }) });
      }
      return route.fallback();
    });
    await p.route('**/e2e-up/**', (route: Route) => { const r = route.request(); w.puts.push({ type: r.headers()['content-type'] || '', bytes: (r.postDataBuffer() || Buffer.alloc(0)).length }); return route.fulfill({ status: 200, body: '' }); });
    await p.route('**/functions/v1/presence/stock/search**', (route: Route) => {
      w.stock.push(new URL(route.request().url()).searchParams.get('q') || '');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { images: [{ id: 'px1', thumb: THUMB, alt: 'A green lawn', credit: 'A photographer' }], provider: 'Pexels' } }) });
    });
    // a search on Yours asks the library which files match: none of these do
    await p.route('**/functions/v1/presence/assets?**', (route: Route) => { w.assets.push(new URL(route.request().url()).searchParams.get('q') || ''); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { assets: [] } }) }); });
  } });
  await page.locator('#dkPhotos').click();
  await expect(page.locator('#panelFilesGrid')).toBeVisible();
  return w;
}
const PHOTOS: Photo[] = [
  { id: 'm1', alt_text: 'The garden gate', thumb: THUMB, mime: 'image/jpeg', used_by: ['your cover photo'] },
  { id: 'm2', alt_text: 'A new lawn', thumb: THUMB, mime: 'image/png', used_by: [] },
];
const tab = (page: Page, name: string) => page.locator('#designFilesWrap .pf-chips [data-col]').filter({ hasText: name });
const box = (page: Page) => page.locator('#pfSearch');
const cells = (page: Page) => page.locator('#panelFilesGrid .mcell');
const toastSays = (page: Page, words: RegExp) => expect(page.locator('.dds-toast').filter({ hasText: words }).first()).toBeVisible();
// a file the way a Mac hands it over: its own name and kind, these bytes
const pick = (page: Page, files: Array<{ name: string; mimeType: string; buffer: Buffer }>) => page.locator('#pfFile').setInputFiles(files);

test.describe('577: the photo editor’s Edit button shows in the Photos panel', () => {
  test('each photo the editor can open has its pencil', async ({ page }) => {
    await mount(page, PHOTOS.concat([{ id: 'm3', alt_text: 'No kind known', thumb: THUMB, used_by: [] }]));
    await expect(cells(page)).toHaveCount(3);
    const edits = page.locator('#panelFilesGrid .medit');
    await expect(edits).toHaveCount(2);
    await expect(edits.first()).toHaveAttribute('aria-label', 'Edit The garden gate');
  });
});

test.describe('586: a search on one tab never hides photos on another', () => {
  test('a stock search’s words stay with Stock; Yours shows every photo, and Stock gets its words back', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    await expect(cells(page)).toHaveCount(2);
    await tab(page, 'Stock').click();
    await expect(box(page)).toHaveAttribute('placeholder', 'Search stock photos');
    await box(page).fill('lawn');
    await box(page).press('Enter');
    await expect.poll(() => w.stock.includes('lawn')).toBe(true);
    await expect(page.locator('#panelFilesGrid .mcell[aria-label^="Use this stock photo"]')).toHaveCount(1);
    await tab(page, 'Yours').click();
    await expect(box(page)).toHaveValue('');
    await expect(box(page)).toHaveAttribute('placeholder', 'Search your photos');
    await expect(cells(page)).toHaveCount(2);
    expect(w.assets).toEqual([]);   // nothing narrowed Yours
    await tab(page, 'Stock').click();
    await expect(box(page)).toHaveValue('lawn');
  });

  test('a photo uploaded while words narrow Yours shows at once, the words cleared', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    await box(page).fill('hedge');
    await expect(page.locator('#panelFilesGrid')).toContainText('No files match that search.');
    await pick(page, [{ name: 'trimmed-hedge.png', mimeType: 'image/png', buffer: PNG }]);
    await expect.poll(() => w.ups.length).toBe(1);
    await expect(box(page)).toHaveValue('');
    await expect(cells(page)).toHaveCount(3);
    await expect(cells(page).first()).toContainText('Trimmed hedge');
  });

  test('a photo uploaded from the Stock tab shows on Yours', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    await tab(page, 'Stock').click();
    await box(page).fill('lawn');
    await pick(page, [{ name: 'front-yard.png', mimeType: 'image/png', buffer: PNG }]);
    await expect.poll(() => w.ups.length).toBe(1);
    await expect(tab(page, 'Yours')).toHaveAttribute('aria-selected', 'true');
    await expect(box(page)).toHaveValue('');
    await expect(cells(page)).toHaveCount(3);
  });
});

test.describe('480: iPhone photos', () => {
  test('an iPhone photo the browser can read goes in as a JPEG', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    // the bytes are a PNG the browser reads; the name and kind are an iPhone's
    await pick(page, [{ name: 'IMG_4021.HEIC', mimeType: 'image/heic', buffer: PNG }]);
    await expect.poll(() => w.ups.length).toBe(1);
    expect(w.ups[0]).toMatchObject({ mime: 'image/jpeg', alt_text: 'Photo', width: 1, height: 1 });
    await expect.poll(() => w.puts.map((x) => x.type)).toEqual(['image/jpeg']);
    await toastSays(page, /1 photo in your collection, one iPhone photo saved as a JPEG/);
  });

  test('a .heic file a Mac hands over with no kind is taken the same way', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    await pick(page, [{ name: 'IMG_4022.heic', mimeType: '', buffer: PNG }]);
    await expect.poll(() => w.ups.length).toBe(1);
    expect(w.ups[0]).toMatchObject({ mime: 'image/jpeg' });
  });

  test('an iPhone photo the browser can’t read is named, with what to do; nothing is sent', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    await pick(page, [{ name: 'IMG_4023.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not a picture this browser can draw') }]);
    await toastSays(page, /“IMG_4023\.HEIC” is an iPhone photo this browser can’t open\. Save it as a JPEG first: in Photos, choose File, then Export\. Or add it from Safari, which can open it\./);
    expect(w.ups).toEqual([]);
  });

  test('a file that is no photo at all is still left out, in words that name the four kinds', async ({ page }) => {
    const w = await mount(page, PHOTOS);
    await pick(page, [{ name: 'price-list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') }]);
    await toastSays(page, /One file isn’t a JPEG, PNG, WebP or iPhone photo, so it was left out\./);
    expect(w.ups).toEqual([]);
  });

  test('the photo boxes offer iPhone photos, and the old describe-first panel is gone', async ({ page }) => {
    await mount(page, PHOTOS);
    for (const id of ['#pfFile', '#fileInput', '#pickUploadIn']) await expect(page.locator(id)).toHaveAttribute('accept', /image\/heic/);
    await expect(page.locator('#uploadPrep')).toHaveCount(0);
    await expect(page.locator('#btnUploadGo')).toHaveCount(0);
  });
});
