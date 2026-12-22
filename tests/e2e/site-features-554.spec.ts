import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { mountCanvas, API, SETTINGS } from './helpers/editor';
import { settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 554 in the browser: on a published page, an outside tool shows a button first and the
// tool only once pressed; a gallery titled "From our Instagram" has a Follow button; a Trusted by logo
// links; a weekly night says "Every Tuesday". In the editor: the event card's weekly tick, a logo's
// link, the Instagram photos tile, the studio naming a tool, and a font of the site's own.
// The page is tests/e2e/fixtures/site-features-554/features.html, written by site_features_554_test.mjs.
const FIXTURE = readFileSync(join(__dirname, 'fixtures/site-features-554/features.html'), 'utf8');
const SITE = 'https://shop.example';
const run = (page: Page, code: string) => page.evaluate((c) => (0, eval)(c), code);
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the page holds a date (Dec 8): PINNED_NOW, before any page.goto (item 421)

async function openPage(page: Page) {
  await page.route(`${SITE}/**`, (route) => (new URL(route.request().url()).pathname === '/features/'
    ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE })
    : route.fulfill({ status: 404, body: '' })));
  await page.route('https://tables.example.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Tables</title><h1>Pick a table</h1>' }));
  await page.goto(`${SITE}/features/`);
}

test.describe('the published page (item 554)', () => {
  test('an outside tool: a button first, and the tool in the page only once pressed', async ({ page }) => {
    await openPage(page);
    const box = page.locator('.tool-box');
    await expect(box).toContainText('Pressing it shows Example Tables here');
    await expect(page.locator('iframe')).toHaveCount(0);   // nothing of the tool before the press
    await box.getByRole('link', { name: 'Open Example Tables' }).click();
    const frame = page.locator('iframe.tool-frame');
    await expect(frame).toHaveAttribute('title', 'Example Tables');
    await expect(frame).toHaveAttribute('src', 'https://tables.example.com/widget?venue=42');
    await expect(page.frameLocator('iframe.tool-frame').getByRole('heading', { name: 'Pick a table' })).toBeVisible();
    await expect(page).toHaveURL(`${SITE}/features/`);   // the page stayed where it was
  });

  test('From our Instagram has a Follow button; a logo links; a weekly night says its day', async ({ page }) => {
    await openPage(page);
    await expect(page.getByRole('heading', { name: 'From our Instagram' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Follow us on Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/example.bakery/');
    await expect(page.locator('.partners a')).toHaveCount(1);
    await expect(page.locator('.partners a')).toHaveAttribute('href', 'https://www.bbb.org/us/ca/burbank/profile/example');
    await expect(page.locator('.ev-weekly')).toContainText('Every Tuesday');
    await expect(page.locator('.ev-weekly')).toContainText('from Dec 8');
  });

  test('@layout on a phone nothing runs off the side, the tool open too', async ({ page }) => {
    await openPage(page);
    await page.getByRole('link', { name: 'Open Example Tables' }).click();
    await expect(page.locator('iframe.tool-frame')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    const f = await page.locator('iframe.tool-frame').boundingBox();
    expect(f!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});

test.describe('the editor (item 554)', () => {
  test('an event card has “Repeats every week”, saved as a weekly night', async ({ page }) => {
    const { puts } = await mountCanvas(page, { settings: { ...SETTINGS, blocks: [{ type: 'events', items: [{ name: 'Trivia night', date: '2026-12-08' }] }] } });
    await run(page, 'eeEditBlock(0)');
    const tick = page.locator('#blocksCard').getByLabel('Repeats every week, on this day, event 1');
    await expect(tick).not.toBeChecked();
    await tick.check();
    await expect.poll(() => puts.some((b) => Array.isArray(b.blocks) && (b.blocks as any[])[0]?.items?.[0]?.repeat === 'weekly')).toBe(true);
  });

  test('each Trusted by logo has its own link box', async ({ page }) => {
    const ID = '00000000-0000-4000-8000-000000055401';
    const { puts } = await mountCanvas(page, { settings: { ...SETTINGS, blocks: [{ type: 'partners', image_ids: [ID] }] } });
    await run(page, 'eeEditBlock(0)');
    const box = page.locator('#blocksCard').getByLabel('Link for logo 1 (optional)');
    await box.fill('https://www.bbb.org/us/ca/burbank/profile/example');
    await box.press('Tab');
    await expect.poll(() => puts.some((b) => Array.isArray(b.blocks) && JSON.stringify((b.blocks as any[])[0]?.links) === '["https://www.bbb.org/us/ca/burbank/profile/example"]')).toBe(true);
  });

  test('the Instagram photos tile adds “From our Instagram” with a Follow button to the site’s Instagram', async ({ page }) => {
    await mountCanvas(page, { beforeGoto: (p) => p.route((u) => u.pathname.endsWith('/functions/v1/presence/site'), (r) => json(r, { data: { ...(API['/site'] as any).data, identity: { business_name: 'Marlow’s Kitchen', social: { instagram: 'https://www.instagram.com/marlows.kitchen/' } } } })) });
    await page.locator('#btnTrayOpen').click();
    await page.locator('#designTray .tray-search').fill('instagram');
    await page.locator('#designTray .tray-route[data-route="instagram"]').click();
    const card = page.locator('#blocksCard');
    await expect(card.getByLabel('Follow button: the link to your profile (optional)')).toHaveValue('https://www.instagram.com/marlows.kitchen/');
    expect(await run(page, 'BLOCKS_WORK[BLOCKS_WORK.length - 1].title')).toBe('From our Instagram');
    await expect(card).toContainText('never a live feed');
  });

  test('the studio names an outside tool for the site, then the section picks it', async ({ page }) => {
    let tools: any[] = [];
    const sets: any[] = [];
    const { puts } = await mountCanvas(page, { settings: { ...SETTINGS, outside_tools: [] }, beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/portal/context', (r) => json(r, { data: { ...(API['/portal/context'] as any).data, is_agency: true } }));
    } });
    await page.route('**/functions/v1/presence/settings', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON();
      if (!('outside_tools' in body)) return route.fallback();
      sets.push(body);
      tools = body.outside_tools.map((t: any) => ({ id: t.id || t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: t.name, url: t.url }));
      return json(route, { data: { ...SETTINGS, outside_tools: tools } });
    });
    await run(page, 'dcAddAt("tool", 0)');
    const card = page.locator('#blocksCard');
    await expect(card).toContainText('Tools this site may show (only the studio sees this)');
    await card.getByLabel('The tool’s name').fill('Example Tables');
    await card.getByLabel('The tool’s address').fill('https://tables.example.com/widget?venue=42');
    await card.getByRole('button', { name: 'Add this tool' }).click();
    await expect.poll(() => sets.length).toBe(1);
    expect(sets[0].outside_tools).toEqual([{ name: 'Example Tables', url: 'https://tables.example.com/widget?venue=42' }]);
    await card.getByLabel('Or a tool you named for this site').selectOption({ label: 'Example Tables' });
    await expect.poll(() => puts.some((b) => Array.isArray(b.blocks) && (b.blocks as any[]).some((x) => x.type === 'tool' && x.name === 'Example Tables' && x.url === 'https://tables.example.com/widget?venue=42'))).toBe(true);
  });

  test('an owner is told to ask the studio for any other tool', async ({ page }) => {
    await mountCanvas(page, { settings: { ...SETTINGS, outside_tools: [] } });
    await run(page, 'dcAddAt("tool", 0)');
    const card = page.locator('#blocksCard');
    await expect(card).toContainText('For any other tool, ask your studio. Once they add it, you choose it here.');
    await expect(card).not.toContainText('only the studio sees this');
  });

  test('a font of the site’s own: its name, its file and the licence tick, then it is in the list', async ({ page }) => {
    const sent: any[] = [];
    await mountCanvas(page, { beforeGoto: (p) => p.route('**/functions/v1/presence/dev/customization', (route) => {
      if (route.request().method() !== 'PUT') return json(route, { data: { ...(API['/dev/customization'] as any).data, font_library: [{ id: 'inter', family: 'Inter', css: 'Inter', kind: 'sans', weights: [400, 700], fallback: 'system-ui, sans-serif' }] } });
      const body = route.request().postDataJSON(); sent.push(body);
      return json(route, { data: { ok: true, own_fonts: [{ id: 'f1a2b3c4d5e6f708', family: 'Acme Sans', css: 'Acme Sans Own', weights: [400] }],
        font_library_own: [{ id: 'f1a2b3c4d5e6f708', family: 'Acme Sans', css: 'Acme Sans Own', kind: 'own', own: true, fallback: 'system-ui, sans-serif', weights: [400], src: { 400: 'https://db.example.supabase.co/storage/v1/object/sign/presence-media/fonts/x.woff2?token=t' } }] } });
    }) });
    await page.route('https://db.example.supabase.co/storage/**', (r) => r.fulfill({ status: 404, body: '' }));
    await page.locator('#btnSettingsOpen').click();
    await page.locator('#stylesSeg [data-stab="fonts"]').click();
    const own = page.locator('#settingsPanel details.ownfonts');
    await own.locator('summary').click();
    await own.getByLabel('The font’s name').fill('Acme Sans');
    await own.getByLabel('The regular file').setInputFiles({ name: 'AcmeSans-Regular.woff2', mimeType: 'font/woff2', buffer: Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60)]) });
    await own.getByRole('button', { name: 'Add the font' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Tick that the business may use this font on its website.' }).first()).toBeVisible();
    expect(sent.length).toBe(0);
    await own.getByLabel('The business may use this font on its website: its licence says so.').check();
    await own.getByRole('button', { name: 'Add the font' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].own_font).toMatchObject({ family: 'Acme Sans', weight: '400', licence: true });
    expect(String(sent[0].own_font.data)).toMatch(/^data:font\/woff2;base64,d09GMg/);
    await expect(page.locator('#settingsPanel details.ownfonts')).toContainText('Acme Sans · regular');
    await settled(page);
  });
});
