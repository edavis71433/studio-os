import { test, expect, Page } from '@playwright/test';
import { drawSite, sampleSite, serveSite, SITE } from './helpers/site';

// The full test site of Dec 27 2026 (builder items 1264 and 1248), with real sites drawn by the renderer.
// 1264: a logo, a long name, Call and Menu in one row left the name 42px on a phone 390 wide: it stood letter by letter in
// sixteen lines, and the bar covered half the screen. A name without room beside its logo goes under it now.
// 1248: "Over the welcome photo" turned the name white and left the folded Menu button, its word and three lines, almost
// black on the dark photo; and the sheet it opens drew its links white on the page's light ground.
const DESIGNS = ['atelier', 'aurora', 'business-classic', 'editorial', 'harbor', 'meadow', 'restaurant-classic', 'slate'];
const LONG = 'New site check r10 (test, safe to delete)', SHORT = 'Linden';
const pic = (width: number, height: number, alt = '') => ({ alt, variants: { w400: '/img/p-400.webp', w800: '/img/p-800.webp', w1600: '/img/p-1600.webp' }, width, height });
/** A logo of this shape, really drawn that wide (the helper's stand-in photo is 3 by 2 whatever the page says). */
const logo = (width: number, height: number) => ({ alt: '', variants: { w400: `/img/logo-${width}-${height}.webp` }, width, height });
const COVER = pic(1600, 1067, 'The shop front');

async function open(page: Page, design: string, o: { name: string; logo?: ReturnType<typeof logo>; settings?: Record<string, unknown>; tokens?: Record<string, string> }) {
  const site = sampleSite(design);
  site.content.identity = { ...site.content.identity, business_name: o.name, phone: '(818) 555-0142' };
  site.content.settings = { ...site.content.settings, logo: o.logo, ...o.settings };
  site.dev_customization = { ...site.dev_customization, theme_tokens: o.tokens || {} };
  const files = await drawSite(site);
  await serveSite(page, () => files);
  await page.route(`${SITE}/img/logo-*`, (route) => { const [w, h] = /logo-(\d+)-(\d+)/.exec(route.request().url())!.slice(1); return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#735"/></svg>` }); });
  await page.goto(`${SITE}/`);
  await page.evaluate(() => document.fonts.ready);
}
/** What the header looks like: its height, how many lines the name takes, whether a word of it is in two pieces, and whether anything stands out of the row. */
const seen = (page: Page) => page.evaluate(() => {
  const h = document.querySelector('header.site')!, name = h.querySelector('.brand-name')!, tops = new Set<number>(), cut: string[] = [];
  const walk = document.createTreeWalker(name, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) for (const m of t.data.matchAll(/\S+/g)) {
    const r = document.createRange(); r.setStart(t, m.index!); r.setEnd(t, m.index! + m[0].length);
    const rows = [...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top));
    if (new Set(rows).size > 1) cut.push(m[0]);
    rows.forEach((y) => tops.add(y));
  }
  const box = (s: string) => { const e = h.querySelector(s) as HTMLElement | null, r = e && e.offsetWidth ? e.getBoundingClientRect() : null; return r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height }; };
  return { height: Math.round(h.getBoundingClientRect().height), lines: tops.size, cut, logo: box('.brandlogo'), name: box('.brand-name'), call: box('.call-btn'), menu: box('.menu-btn'), slides: document.documentElement.scrollWidth - innerWidth };
});

test.describe('builder 1264: a logo beside a long name', { tag: '@layout' }, () => {
  for (const design of DESIGNS) test(design, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const tokens of [{}, { logo_height: '80' }, { font_display: "'Caveat', cursive" }] as Record<string, string>[]) {
      await open(page, design, { name: LONG, logo: logo(1200, 400), tokens });
      for (const width of [430, 390, 360, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const s = await seen(page), at = `${design} ${JSON.stringify(tokens)} at ${width}: ${JSON.stringify(s)}`;
        expect(s.cut, at).toEqual([]);
        expect(s.lines, at).toBeLessThanOrEqual(width > 320 ? 2 : 3);
        expect(s.height, at).toBeLessThanOrEqual(width > 320 ? 96 : 104);
        expect(s.slides, at).toBeLessThanOrEqual(0);
        expect(Math.max(s.name!.right, s.logo!.right), at).toBeLessThanOrEqual(s.call!.left);
      }
    }
    // a short name keeps its place beside the logo
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, design, { name: SHORT, logo: logo(400, 400) });
    const s = await seen(page);
    expect(s.name!.left, JSON.stringify(s)).toBeGreaterThanOrEqual(s.logo!.right);
    expect(s.lines).toBe(1);
  });
});

test.describe('builder 1248: the folded Menu button over the welcome photo', { tag: '@layout' }, () => {
  for (const design of DESIGNS) test(design, async ({ page }) => {
    const nav = ['Home', 'What we do', 'Our finished work', 'Prices and packages', 'Questions people ask', 'About the family', 'Where to find us', 'Contact'].map((label, i) => ({ label, href: ['/', '/about/', '/contact/'][i % 3] }));
    await page.setViewportSize({ width: 1024, height: 800 });
    await open(page, design, { name: LONG, settings: { nav_style: 'over', hero_layout: 'photo', cover: COVER, hero_media: COVER, nav } });
    const button = page.locator('header.site.over .menu-btn');
    await expect(button).toBeVisible();
    const color = (selector: string) => page.locator(selector).first().evaluate((e) => getComputedStyle(e).color);
    expect(await color('header.site.over .menu-btn')).toBe('rgb(255, 255, 255)');
    expect(await color('header.site.over .brand')).toBe('rgb(255, 255, 255)');
    expect(await color('header.site.over .menu-btn > *')).toBe('rgb(255, 255, 255)');
    // the sheet under it lies on the page's own ground: every link there can be read
    await button.click();
    await expect(page.locator('#site-menu')).toBeVisible();
    const low = await page.evaluate(() => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) || []).map(Number), lum = (c: number[]) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= .03928 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const ground = lum(rgb(getComputedStyle(document.querySelector('#site-menu')!).backgroundColor).slice(0, 3));
      return [...document.querySelectorAll('#site-menu nav.primary a')].filter((a) => (a as HTMLElement).offsetWidth).map((a) => { const i = lum(rgb(getComputedStyle(a).color).slice(0, 3)), [x, y] = [i, ground].sort((p, q) => q - p); return { word: a.textContent, ratio: (x + .05) / (y + .05) }; }).filter((l) => l.ratio < 4.5);
    });
    expect(low).toEqual([]);
    await page.keyboard.press('Escape');
    // wide enough for its links, they are white on the photo as before
    await open(page, design, { name: SHORT, settings: { nav_style: 'over', hero_layout: 'photo', cover: COVER, hero_media: COVER, nav: nav.slice(0, 2) } });
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('header.site.over nav.primary a[href="/"]')).toBeVisible();
    expect(await color('header.site.over nav.primary a[href="/"]')).toBe('rgb(255, 255, 255)');
  });
});
