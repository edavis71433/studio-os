import { test, expect, type Page } from '@playwright/test';
import { mountCanvas } from './helpers/editor';

// Builder item 1398: a see-through logo saved as WebP was made smaller as a JPEG, which has no see-through, so everything
// clear came out black. It stays see-through as a PNG now, and what must be a JPEG gets white under it, with a line that
// says so. The pictures are drawn here; a browser goes by a picture's bytes, so a PNG named a WebP stands in where a
// browser can't make a WebP (Safari's).
type Out = { mime: string; width: number; height: number; flat: boolean; corner: number[]; middle: number[] };
async function shrink(page: Page, o: { type: string; w: number; h: number; clear: boolean; noisy?: boolean; jpeg?: boolean }): Promise<Out> {
  return await page.evaluate(async (o) => {
    const c = document.createElement('canvas'); c.width = o.w; c.height = o.h;
    const g = c.getContext('2d')!;
    if (!o.clear) { g.fillStyle = '#eeddcc'; g.fillRect(0, 0, o.w, o.h); }
    g.fillStyle = '#228844'; g.fillRect(o.w / 4, o.h / 4, o.w / 2, o.h / 2);
    if (o.noisy) {   // colours that don't pack, so the PNG stays over 10 MB
      const d = g.getImageData(0, 0, o.w, o.h / 4); let n = 7;
      for (let i = 0; i < d.data.length; i += 4) { n = (Math.imul(n, 1103515245) + 12345) >>> 0; d.data[i] = n >>> 24; d.data[i + 1] = (n >>> 16) & 255; d.data[i + 2] = (n >>> 8) & 255; d.data[i + 3] = i % 400 < 40 ? 0 : 255; }
      for (let y = 0; y < o.h; y += o.h / 4) g.putImageData(d, 0, y);
      g.clearRect(0, 0, 60, 60); g.fillRect(o.w / 2 - 40, o.h / 2 - 40, 80, 80);
    }
    const as = (t: string) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), t, 1));
    const made = await as(o.type), blob = made.type === o.type ? made : await as('image/png');
    const step = await (window as unknown as { dcPhotoStep(): Promise<{ shrink(f: File, x: unknown): Promise<{ blob: Blob; mime: string; width: number; height: number; flat?: boolean }> }> }).dcPhotoStep();
    const out = await step.shrink(new File([blob], 'logo', { type: o.type }), o.jpeg ? { jpeg: true } : null);
    const bmp = await createImageBitmap(out.blob), t = document.createElement('canvas'); t.width = bmp.width; t.height = bmp.height;
    const tg = t.getContext('2d')!; tg.drawImage(bmp, 0, 0);
    const at = (x: number, y: number) => [...tg.getImageData(x, y, 1, 1).data];
    return { mime: out.mime, width: bmp.width, height: bmp.height, flat: !!out.flat, corner: at(5, 5), middle: at(bmp.width / 2, bmp.height / 2) };
  }, o);
}
const white = (c: number[]) => c.length === 4 && c.every((x) => x > 245), green = (c: number[]) => c[1] > 110 && c[0] < 70 && c[3] === 255;

test('a see-through WebP made smaller stays see-through, as a PNG', async ({ page }) => {
  await mountCanvas(page, {});
  const out = await shrink(page, { type: 'image/webp', w: 2600, h: 1300, clear: true });
  expect(out).toMatchObject({ mime: 'image/png', width: 2400, height: 1200, flat: false });
  expect(out.corner[3], 'the corner is clear').toBe(0);
  expect(green(out.middle), String(out.middle)).toBe(true);
});
test('a WebP with nothing see-through is a JPEG, as before: a photo stays small', async ({ page }) => {
  await mountCanvas(page, {});
  expect(await shrink(page, { type: 'image/webp', w: 2600, h: 1300, clear: false })).toMatchObject({ mime: 'image/jpeg', width: 2400, flat: false });
});
test('a see-through picture that must be a JPEG has white under it, never black', async ({ page }) => {
  await mountCanvas(page, {});
  const out = await shrink(page, { type: 'image/png', w: 2600, h: 1300, clear: true, jpeg: true });
  expect(out).toMatchObject({ mime: 'image/jpeg', flat: true });
  expect(white(out.corner), String(out.corner)).toBe(true);
  expect(green(out.middle), String(out.middle)).toBe(true);
});
test('a see-through PNG still over 10 MB goes on white, and the editor says so', async ({ page }) => {
  test.slow();
  await mountCanvas(page, {});
  const out = await shrink(page, { type: 'image/png', w: 2400, h: 2400, clear: true, noisy: true });
  expect(out).toMatchObject({ mime: 'image/jpeg', width: 2400, flat: true });
  expect(white(out.corner), String(out.corner)).toBe(true);
  // through the editor's own door
  const sent: string[] = [];
  await page.route('**/functions/v1/presence/media/upload-url', (r) => { sent.push(r.request().postDataJSON().mime); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { media_id: 'm-logo', upload_url: new URL('/__up__', page.url()).toString() } }) }); });
  await page.route('**/__up__', (r) => r.fulfill({ status: 200, body: '' }));
  await page.evaluate(async () => {
    const w = window as unknown as { dcPhotoStep(): Promise<{ shrink: unknown }>; dcUploadPhotos(f: File[], o: unknown): Promise<unknown> };
    (await w.dcPhotoStep()).shrink = async () => ({ blob: new Blob(['x']), mime: 'image/jpeg', width: 2400, height: 2400, shrunk: true, flat: true });
    await w.dcUploadPhotos([new File(['x'], 'logo.webp', { type: 'image/webp' })], { quiet: true });
  });
  expect(sent).toEqual(['image/jpeg']);
  await expect(page.getByText('1 photo in your collection, one made smaller for the web. “logo.webp” was too big to keep its see-through parts, so they’re white now')).toBeVisible();
});
