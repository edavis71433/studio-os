import { test, expect, type Page } from '@playwright/test';
import { PAGE, PAGE_PROPOSAL } from './helpers/proposal-page-fixture';
import { pinClock } from './helpers/clock';

// Sales item 419: a proposal on paper. A browser leaves colored backgrounds out unless asked, so the cover's white words
// came out in light gray over half an empty page. And paper with a printer's margins is narrower than 760, so the phone's
// strip of packages was printed: the first package, half of the second and nothing of the third. Fake data only.

const PHOTO = 'https://photos.example/cafe.jpg';
async function open(page: Page, over: object = {}) {
  await pinClock(page, '2026-12-01T18:00:00Z');
  const proposal = { ...PAGE_PROPOSAL, page: { ...PAGE, ...over } };
  await page.route('https://photos.example/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#c98a4b"/></svg>' }));
  await page.route('**/functions/v1/presence/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: {
    kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: 'd-1', title: 'Corner Café website' }, proposal, proposal_pending: false,
    contract: null, contract_pending: false, contract_withdrawn: false, deposit: null, ask: { email: 's***@example.com', needs_email: false }, client: { name: 'Sam Lee', business: 'Corner Café' } } }) }));
  await page.goto('/sign.html?t=Zmxvdw.abc123');
  await expect(page.locator('.pp-title')).toBeVisible();
}
/** Letter and A4 with a printer's own margins, and Letter with an inch of them. */
const PAPERS = [739, 718, 624];

/** How each piece of text reads on white paper, with no background printed but those that ask for it. */
const onPaper = (page: Page) => page.evaluate(() => {
  const part = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return { rgb: c.startsWith('color(') ? m.slice(0, 3).map((x) => x * 255) : m.slice(0, 3), a: m.length > 3 ? m[3] : 1 }; };
  const light = (rgb: number[]) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const over = (rgb: number[], a: number, under: number[]) => rgb.map((v, i) => v * a + under[i] * (1 - a));
  const out: Array<{ words: string; reads: number }> = [], walk = document.createTreeWalker(document.querySelector('.pp')!, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode as Text, e = t.parentElement!;
    if (!t.data.trim() || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest('.pp-sr')) continue;
    let ground = [255, 255, 255], seen = 1;
    const up: Element[] = []; for (let x: Element | null = e; x; x = x.parentElement) up.unshift(x);
    for (const x of up) { const s = getComputedStyle(x), bg = part(s.backgroundColor); if (s.printColorAdjust === 'exact' && bg.a) ground = over(bg.rgb, bg.a, ground); seen *= Number(s.opacity); }
    const ink = part(getComputedStyle(e).color), a = light(over(ink.rgb, ink.a * seen, ground)), b = light(ground);
    out.push({ words: t.data.trim().slice(0, 40), reads: Math.round((Math.max(a, b) + .05) / (Math.min(a, b) + .05) * 10) / 10 });
  }
  return out;
});

for (const [name, over] of Object.entries({
  'a photo on the cover': { cover: { ...PAGE.cover, photo_url: PHOTO } }, 'no photo': {}, 'the studio’s color': { design: 'colour' }, 'a letter': { design: 'letter' },
  'a long title': { cover: { ...PAGE.cover, photo_url: PHOTO, title: 'A new website, online ordering and a year of care for Corner Café and Bakery on Magnolia Boulevard' } },
})) test(`a printed proposal reads and is whole: ${name}`, async ({ page }) => {
  await open(page, over);
  await page.emulateMedia({ media: 'print' });
  for (const width of PAPERS) {
    await page.setViewportSize({ width, height: 960 });
    const read = await onPaper(page);
    expect(read.map((r) => r.words), 'the headline is among them').toContain(((over as any).cover || PAGE.cover).title.slice(0, 40));
    expect(read.filter((r) => r.reads < 4.5), `${width}: words too pale to read on paper`).toEqual([]);
    // the cover is as tall as its words, with the photo as a plain picture over them
    const cover = await page.locator('.pp-cover').evaluate((c) => {
      const band = getComputedStyle(c, '::before'), words = [...c.querySelectorAll('.pp-cover-in > *')].reduce((h, x) => h + x.getBoundingClientRect().height, 0);
      return { spare: Math.round(c.getBoundingClientRect().height - words - (band.display === 'none' || band.content === 'none' ? 0 : parseFloat(band.height))), photo: band.content !== 'none' && band.display !== 'none' && /cafe\.jpg/.test(band.backgroundImage) && band.printColorAdjust === 'exact' && band.position === 'static' };
    });
    expect(cover.spare, `${width}: empty paper on the cover`).toBeLessThan(90);
    expect(cover.photo, `${width}: the photo`).toBe(!!(over as any).cover?.photo_url);
    // every package whole, side by side or under each other, and none in a strip that slides
    const pack = await page.locator('.pp-pkg').evaluateAll((all) => all.map((p) => { const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 150; }));
    expect(pack, `${width}: three packages on the paper`).toEqual([true, true, true]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: nothing past the paper’s edge`).toBeLessThanOrEqual(width);
  }
  // nothing to press; the one that is chosen says so
  for (const gone of ['.pp-top', '.pp-bar', '.pp-answer', '.pp-live-tag', '#accept']) await expect(page.locator(gone).first(), gone).toBeHidden();
  await expect(page.getByText('Choose Essentials')).toBeHidden();
  await expect(page.locator('.pp-pkg', { hasText: 'Growth' }).first().locator('.pp-pick .on')).toBeVisible();
  // a step, a package, an extra, a part and the total are never cut in two
  const cut = await page.evaluate(() => ['.pp-pkg', '.pp-add', '.pp-card', '.pp-track li', '.pp-parts li', '.pp-project', '.pp-glance'].filter((k) => { const e = document.querySelector(k); return e && getComputedStyle(e).breakInside !== 'avoid'; }));
  expect(cut).toEqual([]);
});

test('on the screen the proposal is as it was', async ({ page }) => {
  await open(page, { cover: { ...PAGE.cover, photo_url: PHOTO } });
  await expect(page.getByText('Choose Essentials')).toBeVisible();
  expect(await page.locator('.pp-title').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 255, 255)');
  expect(await page.locator('.pp-cover').evaluate((e) => getComputedStyle(e, '::before').position)).toBe('absolute');
});
