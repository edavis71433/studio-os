import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BLOCK_JS } from '../../supabase/functions/presence/lib/site_block_scripts';

// Builder item 981: somebody who moves through a client's site with the keyboard follows a ring round what
// has it. It was the design's accent everywhere, so on a section in that colour it could not be seen (1.0 to
// 2.3 to 1 in seven of the eight designs), nor on most dark sections, in the dark strip under the welcome or
// in a dark footer. tests/presence/focus_ring_981_test.mjs reads every section of every design on every
// ground, and colours a studio picks itself, without a browser. Here real browsers hold it to pages the
// renderer draws today: the home and contact pages of all eight designs (the golden copies render_test.mjs
// keeps), and a page with a link, buttons, a form and a slideshow on a plain, an accent and a dark section,
// in Harbor and in Aurora with an accent of the studio's own that is too pale for a ring.
const SITE = 'https://shop.example';
const GOLDEN = join(__dirname, '..', 'presence', 'golden');
const DESIGNS = ['restaurant-classic', 'business-classic', 'editorial', 'aurora', 'slate', 'meadow', 'atelier', 'harbor'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR42mPYsmoBSYhhVMPQ1AAALgk+0OxUxMMAAAAASUVORK5CYII=', 'base64');

async function open(page: Page, html: string, css = '') {
  await page.unrouteAll();
  await page.route('**/*', (route: Route) => route.fulfill({ status: 404, body: '' }));   // the last route registered answers first
  await page.route(`${SITE}/img/**`, (route: Route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(`${SITE}/assets/*.css`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/css', body: css }));
  await page.route(`${SITE}/page/`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto(`${SITE}/page/`);
  await page.addScriptTag({ content: BLOCK_JS });   // a slideshow's arrows and dots, as the site's own script makes them
  await page.keyboard.press('Tab');   // from here on the page draws the ring, as it does for somebody on the keyboard
}
/** Each thing the keyboard lands on: its ring against what is behind it. */
const rings = (page: Page) => page.evaluate(() => {
  type C = number[];
  const read = (v: string): C => { const n = (v.match(/[\d.]+/g) || ['0', '0', '0', '0']).map(Number); return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; };
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = (c: C) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a: C, b: C) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const ground = (n: Element | null): C => {
    if (!n) return [255, 255, 255, 1];
    const c = read(getComputedStyle(n).backgroundColor);
    if (c[3] === 1) return c;
    const under = ground(n.parentElement);
    return [0, 1, 2].map((i) => c[i] * c[3] + under[i] * (1 - c[3])).concat(1);
  };
  const out: Array<{ what: string; ratio: number; ring: string; on: string; place: string }> = [];
  for (const n of document.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,summary')) {
    // the search box's ring is round the whole box, and the others are out of sight until somebody opens them
    if (n.closest('.sitesearch,.subnav,.skip') || (n as HTMLInputElement).type === 'hidden' || !n.getClientRects().length) continue;
    n.focus({ preventScroll: true });
    if (document.activeElement !== n || !n.matches(':focus-visible')) continue;
    const s = getComputedStyle(n), on = ground(n.parentElement), ring = read(s.outlineColor), at = (sel: string) => !!n.closest(sel);
    const place = at('footer.site') ? 'the footer' : at('.strip') ? 'the strip' : at('header.site') ? 'the header' : at('.block--bg-accent') ? 'an accent section' : at('.block--bg-dark') ? 'a dark section' : 'the page';
    const what = n.matches('.cr-prev,.cr-next') ? 'an arrow' : n.matches('.cr-dot') ? 'a dot' : n.matches('.btn') ? 'a button' : n.matches('input,textarea,select') ? 'a form’s box' : n.matches('a') ? 'a link' : n.tagName.toLowerCase();
    out.push({ what, place, ratio: s.outlineStyle === 'none' || parseFloat(s.outlineWidth) < 2 ? 0 : ratio(ring, on), ring: s.outlineColor, on: `rgb(${on.slice(0, 3).map(Math.round).join(', ')})` });
  }
  return out;
});
type Found = Awaited<ReturnType<typeof rings>>;
const faint = (l: Found) => l.filter((r) => r.ratio < 3).map((r) => `${r.ratio.toFixed(1)} to 1: ${r.what} in ${r.place}, ${r.ring} on ${r.on}`);
const has = (l: Found, place: string, what?: string) => l.some((r) => r.place === place && (!what || r.what === what));

test.describe('the ring round what the keyboard is on can be seen (builder item 981)', { tag: '@layout' }, () => {
  for (const design of DESIGNS) {
    test(`${design}: on the home page and the contact page, the dark strip and the footer too`, async ({ page }) => {
      const css = readFileSync(join(GOLDEN, `${design}-1.0.0`, 'assets', 'site.css'), 'utf8');
      for (const [path, places] of [['', ['the strip', 'the page', 'the footer']], ['contact', ['the page', 'the footer']]] as const) {
        await open(page, readFileSync(join(GOLDEN, `${design}-1.0.0`, path, 'index.html'), 'utf8'), css);
        const found = await rings(page);
        for (const place of places) expect(has(found, place), `something to land on in ${place} of /${path}`).toBe(true);
        if (path) expect(has(found, 'the page', 'a form’s box'), 'a form’s box among them').toBe(true);
        expect(faint(found), `/${path}`).toEqual([]);
      }
    });
  }
  for (const [name, title] of [['harbor', 'Harbor'], ['aurora-own-accent', 'Aurora, with a pale accent of the studio’s own']]) {
    test(`${title}: a link, a button, a form and a slideshow on a plain, an accent and a dark section`, async ({ page }) => {
      await open(page, readFileSync(join(__dirname, 'fixtures', 'focus-ring-981', `${name}.html`), 'utf8'));
      const found = await rings(page);
      for (const place of ['the page', 'an accent section', 'a dark section']) for (const what of ['a link', 'a button', 'a form’s box', 'an arrow']) expect(has(found, place, what), `${what} to land on in ${place}`).toBe(true);
      expect(faint(found)).toEqual([]);
    });
  }
});
