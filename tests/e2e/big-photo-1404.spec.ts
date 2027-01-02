import { deflateSync } from 'node:zlib';
import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { senderTag } from '../../supabase/functions/presence/lib/site_send';

// Builder item 1404: the editor made a big photo smaller, while Files, the content form and a website's own form refused the
// same photo as too big and nobody said how to make it smaller. All of them make it smaller on the person's device now, and
// a photo this browser can't open or shrink is named, with what to do. Made-up names.
const MB = 1024 * 1024;
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
const part = (t: string, d: Buffer) => { const l = Buffer.alloc(4), e = Buffer.alloc(4), b = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]); };
/** A real picture of one colour, `w` by `h`, whose file is `bytes` long (the rest follows its end, which every browser skips). */
function picture(w: number, h: number, bytes: number): Buffer {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 0;
  const lines = Buffer.alloc((w + 1) * h, 0x66); for (let y = 0; y < h; y++) lines[y * (w + 1)] = 0;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', head), part('IDAT', deflateSync(lines)), part('IEND', Buffer.alloc(0))]);
  return Buffer.concat([png, Buffer.alloc(Math.max(0, bytes - png.length))]);
}
// an upright phone photo, 3,000 by 4,000 and 12 MB. Its bytes are a PNG's and its name a JPEG's: a browser goes by the bytes
const PHONE = { name: 'shop-front.jpg', mimeType: 'image/jpeg', buffer: picture(3000, 4000, 12 * MB) };
const TORN = { name: 'torn.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(11 * MB, 0xff) };
const IPHONE = { name: 'IMG_0021.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture any browser opens') };
const CANT = '“torn.jpg” is too big, and this browser couldn’t make it smaller. Open it, take a screenshot, and add that.';
const CANT_OPEN = '“IMG_0021.heic” is an iPhone photo this browser can’t open. Add it from your iPhone, or save it as a JPEG first.';
const ok = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ data }) });

test.describe('Files', () => {
  async function files(page: Page) {
    const ups: Array<{ mime: string; bytes: number; width: number; height: number; alt_text: string }> = [], put: string[] = [];
    await installApp(page, { api: { '/assets': { data: { assets: [], total: 0, shown: 0, policy: 'immediate', storage: { used_bytes: 0, limit_bytes: 1024 * MB, files: 0, max_files: 1000 } } }, '/assets/collections': { data: [] } } as never });
    await page.route(/\/presence\/media\/upload-url/, (r) => { ups.push(r.request().postDataJSON()); return ok(r, { media_id: '14040000-0000-4000-8000-000000000001', upload_url: new URL('/__up__', page.url()).toString() }); });
    await page.route(/__up__/, (r) => { put.push(r.request().headers()['content-type']); return r.fulfill({ status: 200, body: '' }); });
    await page.route(/\/presence\/assets\/14040000/, (r) => ok(r, { ok: true }));
    await page.goto('/files.html');
    await settled(page);
    return { ups, put };
  }
  test('a photo over 10 MB goes in, made smaller, with the size it is drawn at', async ({ page }) => {
    const { ups, put } = await files(page);
    await page.setInputFiles('#picker', PHONE);
    await expect(page.getByText('Uploaded 1 file, one made smaller for the web')).toBeVisible({ timeout: 20_000 });
    expect(ups).toHaveLength(1);
    expect(ups[0]).toMatchObject({ mime: 'image/jpeg', width: 1800, height: 2400, alt_text: 'shop-front' });
    expect(ups[0].bytes).toBeLessThan(3 * MB);
    expect(put).toEqual(['image/jpeg']);
  });
  test('one this browser can’t open or make smaller is named, with what to do, and the rest go in', async ({ page }) => {
    const { ups } = await files(page);
    await page.setInputFiles('#picker', IPHONE);
    await expect(page.getByText(CANT_OPEN)).toBeVisible();
    await page.setInputFiles('#picker', [TORN, { name: 'menu.png', mimeType: 'image/png', buffer: picture(30, 40, 0) }]);
    await expect(page.getByText(`Uploaded 1 · 1 failed. ${CANT}`)).toBeVisible({ timeout: 20_000 });
    expect(ups.map((u) => u.alt_text)).toEqual(['menu']);
  });
});

const FORM = { status: 'open', business_name: 'Juniper Floral Co.', studio: { name: 'Bright Studio', logo_url: null, accent: '#5b3fa0' }, questions: [{ id: 'people', label: 'You, your team and your place', hint: '', kind: 'files' }], answers: {}, answered: 0, total: 1, files: 0, sent_at: null, saved_at: null, limits: { text: 4000, files_per_question: 20, files_per_form: 60, kinds: [] } };
test.describe('the content form', () => {
  test('a client’s photo over 10 MB goes in, and one that can’t is named, with what to do', async ({ page }) => {
    const sent: Array<[string, string]> = [];
    await pinClock(page, '2027-01-04T18:00:00Z', { ticking: true });
    await installApp(page);
    await page.route(/\/functions\/v1\/presence\/intake\//, (r) => {
      const u = new URL(r.request().url());
      if (!/\/files$/.test(u.pathname)) return ok(r, FORM);
      sent.push([u.searchParams.get('name') || '', r.request().headers()['content-type']]);
      return ok(r, { file: { id: 'f1', name: u.searchParams.get('name'), mime: 'image/jpeg', thumb_url: '' }, answered: 1, total: 1 });
    });
    await page.goto(`/intake.html?t=${'1'.repeat(32)}${'ab'.repeat(20)}`);
    await expect(page.locator('#main')).toContainText('A very big photo is made smaller first.');
    await page.setInputFiles('#fi-people', [PHONE, TORN, IPHONE]);
    await expect(page.locator('[data-file="f1"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#fe-people')).toHaveText(`${CANT} ${CANT_OPEN}`);
    expect(sent).toEqual([['shop-front.jpg', 'image/jpeg']]);
  });
});

// An iPhone or iPad makes the JPEG itself for a page that doesn't ask for its own kind, and an older one can't open that kind
// in a page. A computer's picker greys out what isn't on the list, so there it is. (A website's own form: form_photos_1404_test.)
test.describe('which photos a picker asks for', () => {
  const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Version/16.6 Mobile/15E148 Safari/604.1';
  const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15';
  for (const [who, ua, touch, asks] of [['an iPhone', IPHONE_UA, 5, false], ['an iPad, which calls itself a Mac', MAC_UA, 5, false], ['a Mac', MAC_UA, 0, true]] as const) {
    test(`${who} is ${asks ? '' : 'not '}asked for an iPhone’s own kind, in Files and in the content form`, async ({ page }) => {
      await page.addInitScript(([a, n]) => { for (const [k, v] of [['userAgent', a], ['maxTouchPoints', n]] as const) Object.defineProperty(navigator, k, { get: () => v, configurable: true }); }, [ua, touch] as const);
      await installApp(page, { api: { '/assets': { data: { assets: [], total: 0, shown: 0, policy: 'immediate', storage: { used_bytes: 0, limit_bytes: 1024 * MB, files: 0, max_files: 1000 } } }, '/assets/collections': { data: [] } } as never });
      await page.goto('/files.html');
      await settled(page);
      const lists = [await page.locator('#picker').getAttribute('accept'), await page.locator('#replacer').getAttribute('accept')];
      await page.route(/\/functions\/v1\/presence\/intake\//, (r) => ok(r, FORM));
      await page.goto(`/intake.html?t=${'1'.repeat(32)}${'ab'.repeat(20)}`);
      lists.push(await page.locator('#fi-people').getAttribute('accept'));
      expect(lists.map((l) => [/image\/jpeg.*application\/pdf/.test(String(l)), /hei[cf]/.test(String(l))])).toEqual(Array(3).fill([true, asks]));
    });
  }
});

test.describe('a website’s own form', () => {
  const SITE = 'https://shop.example', EP = 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000000001/submit';
  const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Quote</title></head><body data-reach-tel="" data-reach-mail=""><main><form method="post" action="${EP}" enctype="multipart/form-data">
<div class="ff" data-field="name"><p><label for="n">Your name</label><input type="text" id="n" name="name" required></p></div><div class="ff" data-field="photos"><p><label for="p">Photos</label><input type="file" id="p" name="photos" accept="image/jpeg,image/png,image/webp,application/pdf" multiple></p></div><button type="submit">Send</button></form></main>${senderTag(EP)}</body></html>`;
  async function form(page: Page) {
    const sent: Array<Buffer | null> = [];
    await page.route(EP.replace('/submit', '/ticket'), (r) => ok(r, { ticket: `1800000000.${'a'.repeat(32)}`, wait_s: 3 }));
    await page.route(EP, (r) => { sent.push(r.request().postDataBuffer()); return ok(r, { ok: true, message: 'Got it.' }); });
    await page.route(`${SITE}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: PAGE }));
    await page.goto(`${SITE}/quote/`);
    await page.getByLabel('Your name').fill('Ana');
    return sent;
  }
  test('a visitor’s photo over 10 MB is made smaller and goes with the form', async ({ page }) => {
    const sent = await form(page);
    await page.getByLabel('Photos').setInputFiles(PHONE);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Got it.' })).toBeVisible({ timeout: 25_000 });
    expect(sent).toHaveLength(1);
    // WebKit doesn't hand a file upload's body to the test; where it does, the small photo is in it, and only that one
    if (sent[0]) { const b = sent[0]; expect(b.length).toBeLessThan(3 * MB); expect(b.toString('latin1').match(/filename="[^"]*"/g)).toEqual(['filename="shop-front.jpg"']); expect(b.toString('latin1')).toContain('name="name"\r\n\r\nAna'); }
  });
  test('one that can’t be made smaller is named by its question, and nothing is sent', async ({ page }) => {
    const sent = await form(page);
    await page.getByLabel('Photos').setInputFiles(TORN);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.ps-why')).toHaveText('“torn.jpg” is bigger than 10 MB, and this browser can’t make it smaller. Open it, take a screenshot, and add that.');
    await page.getByLabel('Photos').setInputFiles(IPHONE);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.ps-why')).toHaveText(CANT_OPEN);
    await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
    expect(sent).toHaveLength(0);
  });
});
