import { test, expect, Route, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyMotion } from '../../supabase/functions/presence/lib/site_motion';
import { SHELL_CSS } from '../../supabase/functions/presence/lib/site_shell';
import { OPENING_CSS } from '../../supabase/functions/presence/lib/template_openings';

// Builder item 940 (the second grading of Dec 22 2026): two of the four motion styles went wrong where
// a visitor could see it. Scale grew a section from its middle, so on a phone a list of twelve services
// left 160px of blank and then jumped 99px, and a link straight to it landed with the heading behind the
// header. Zoom moved the welcome photo of three designs of eight. And a last section of one line, with
// Tight spacing and no footer, never showed on a tall screen. Here a visitor scrolls, follows a link,
// reloads and goes back on pages drawn with lib/site_motion.ts, on a computer (Chromium), a tablet and a
// phone (WebKit), and what they see is measured.

const STYLES = ['gentle', 'slide', 'scale', 'zoom'] as const;
// The site's own landing rule: a header that stays on top, and room kept for it above a link's target.
const CSS = `*{box-sizing:border-box}html{scroll-behavior:auto;scroll-padding-top:84px}body{margin:0;font:16px/1.5 system-ui,sans-serif}header.site{position:sticky;top:0;height:72px;background:#fff;border-bottom:1px solid #ccc;z-index:9}h2{margin:0;font-size:28px;line-height:36px}.block{padding:40px 24px}.tight{padding:12px 24px}p{margin:0}`;
const sec = (id: string, tall: number, words = id) => `<section class="block" id="${id}"><h2>${words}</h2><div style="height:${tall}px"></div></section>`;
const doc = (body: string, foot = '<footer style="height:420px">Copper Line Plumbing</footer>', css = CSS) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Copper Line Plumbing</title><style>${css}</style></head><body><header class="site"><a href="#twelve">Copper Line Plumbing</a></header><main id="main">${body}</main>${foot}</body></html>`;
// The welcome, three short sections, then a list as tall as twelve services on a phone and a very long page of terms.
const LONG = doc(`${sec('welcome', 700)}${sec('hours', 260)}${sec('team', 420)}${sec('twelve', 3300, 'Twelve services')}${sec('questions', 500)}${sec('terms', 16000, 'Our terms')}${sec('find', 300)}`);

async function open(page: Page, html: string, at = '') {
  await page.unroute('**/zz-site/**');
  await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('about:blank');
  await page.goto('/zz-site/' + at);
}
const moving = (style: string, html: string) => applyMotion({ 'index.html': html }, style)['index.html'] as string;

/** Scrolls a section up the screen a little at a time, as a thumb does: how much of the screen is blank
 *  where it should be, and how far its heading moves once it shows. */
const bringUp = (page: Page, id: string) => page.evaluate(async (id) => {
  const frame = () => new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k)));
  const n = document.getElementById(id)!, head = n.querySelector('h2')!;
  let top = 0; for (let x: HTMLElement | null = n; x; x = x.offsetParent as HTMLElement | null) top += x.offsetTop;   // its place on the page, whatever is moving
  let y = top - innerHeight - 40, blank = 0;
  scrollTo(0, y); await frame();
  const waited = getComputedStyle(n).opacity === '0';
  while (getComputedStyle(n).opacity === '0' && y < top + n.offsetHeight) { blank = Math.max(blank, y + innerHeight - top); y += 40; scrollTo(0, y); await frame(); }
  const was = head.getBoundingClientRect().top;
  await Promise.all(n.getAnimations().map((a) => a.finished));
  return { waited, blank: Math.round(blank), moved: Math.round(Math.abs(was - head.getBoundingClientRect().top)), side: Math.round(Math.abs(n.getBoundingClientRect().left)), screen: innerHeight };
}, id);

test.describe('motion: a long section comes in from where it stands (builder item 940)', () => {
  for (const style of STYLES) {
    test(`${style}: no blank gap before a long section, and its words don’t jump @layout`, async ({ page }) => {
      await open(page, moving(style, LONG));
      for (const id of ['twelve', 'terms']) {
        const r = await bringUp(page, id);
        expect(r.waited, `${id}: it waits below the screen`).toBe(true);
        // it comes in once its top is a tenth of the way up; the scroll above goes 40px at a time
        expect(r.blank, `${id}: blank before it shows, on a screen of ${r.screen}px`).toBeLessThanOrEqual(r.screen * 0.1 + 60);
        expect(r.moved, `${id}: how far its heading moves as it comes in`).toBeLessThanOrEqual(20);
        expect(r.side, `${id}: it rests where it belongs`).toBe(0);
      }
    });
  }

  test('a link straight to a long section lands with its heading in sight, just where it lands with no motion @layout', async ({ page }) => {
    // where the heading comes to rest under the header, once the page has stopped
    const lands = (id: string) => page.evaluate(async (id) => {
      const n = document.getElementById(id)!, head = () => Math.round(n.querySelector('h2')!.getBoundingClientRect().top - document.querySelector('header.site')!.getBoundingClientRect().bottom);
      let last = '', same = 0;
      for (let k = 0; k < 60 && same < 5; k++) { const now = `${scrollY} ${head()} ${getComputedStyle(n).opacity}`; same = now === last ? same + 1 : 0; last = now; await new Promise((r) => setTimeout(r, 60)); }
      return { under: head(), shown: getComputedStyle(n).opacity };
    }, id);
    const still: Record<string, unknown> = {};
    for (const [style, html] of [['still', LONG], ...STYLES.map((s) => [s, moving(s, LONG)])]) {
      for (const id of ['twelve', 'terms']) {
        await open(page, html, '#' + id);   // from another page, or an address someone sent
        const opened = await lands(id);
        await page.evaluate(() => scrollTo(0, 0));
        await page.evaluate((id) => { const a = document.createElement('a'); a.href = '#' + id; document.body.appendChild(a); a.click(); }, id);
        const pressed = await lands(id);
        if (style === 'still') { still[id] = opened; expect((opened as { under: number }).under).toBeGreaterThan(0); }
        else expect([opened, pressed], `${style}, ${id}: opened on the link, then a link pressed on the page`).toEqual([still[id], still[id]]);
      }
    }
  });

  test('a reload or Back half way down: what was being read is there from the first frame @layout', async ({ page }) => {
    // the dimmest thing on the upper half of the screen in the first frames once the page is back at its place
    await page.addInitScript(() => {
      const w = window as unknown as { dim: number[] }; w.dim = [];
      const look = () => {
        if (scrollY > 900) w.dim.push(Math.min(1, ...[...document.querySelectorAll('main>section')].filter((n) => { const r = n.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight * 0.5; }).map((n) => Number(getComputedStyle(n).opacity))));
        if (w.dim.length < 12) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const place = () => page.evaluate(() => Math.round(scrollY - document.getElementById('twelve')!.offsetTop));
    for (const style of ['gentle', 'scale'] as const) for (const how of ['reload', 'Back']) {
      await expect(async () => {
        await open(page, moving(style, LONG));
        await page.evaluate(() => scrollTo(0, document.getElementById('twelve')!.offsetTop + 600));
        // WebKit notes the place a moment after a scroll (on a still page too, a reload within 60ms starts at the top): wait until the page has rested there
        await page.evaluate(() => new Promise<void>((rested) => { let still = 0, at = -1; const look = () => { still = scrollY === at ? still + 1 : 0; at = scrollY; if (still > 24) rested(); else requestAnimationFrame(look); }; look(); }));
        if (how === 'reload') await page.reload(); else { await page.goto('/zz-site/about/'); await page.goBack(); }
        expect(await place(), `${style}, ${how}: at the same place`).toBe(600);
      }).toPass({ timeout: 20_000 });
      await page.waitForFunction(() => (window as unknown as { dim: number[] }).dim.length >= 12);
      expect(await page.evaluate(() => Math.min(...(window as unknown as { dim: number[] }).dim)), `${style}, ${how}: never dim`).toBe(1);
    }
  });
});

test.describe('motion: what must stay true (builder item 940)', () => {
  const opacity = (page: Page, id: string) => page.locator('#' + id).evaluate((n) => getComputedStyle(n).opacity);
  const looked = (page: Page) => expect(page.locator('#terms'), 'the browser has had its first look').toHaveClass(/dds-rise/);

  test('a link to a photo held open shows the photo, though its section waits below @layout', async ({ page }) => {
    const css = `${CSS}.lb{display:none}.lb:target{display:block;position:fixed;inset:0;z-index:20;background:#111}`;
    const work = '<section class="block" id="work"><h2>Our work</h2><a href="#lb-2">A new boiler</a><div class="lb" id="lb-2" role="dialog"><p>A new boiler, held open</p></div></section>';
    await open(page, moving('gentle', doc(`${sec('welcome', 900)}${sec('hours', 900)}${work}${sec('terms', 900)}`, undefined, css)), '#lb-2');
    await looked(page);
    expect(await opacity(page, 'work')).toBe('1');
    // and what is under the finger is the photo's own view, seen
    expect(await page.evaluate(() => { const n = document.elementFromPoint(innerWidth / 2, innerHeight / 2)!; let o = 1; for (let x: Element | null = n; x; x = x.parentElement) o *= Number(getComputedStyle(x).opacity); return [n.closest('.lb')?.id, o]; })).toEqual(['lb-2', 1]);
  });

  test('the keyboard never waits: what it goes to is there in the same moment @layout', async ({ page }) => {
    const link = '<section class="block" id="ask"><h2>Ask us</h2><a id="call" href="tel:5550100">Call us</a></section>';
    await open(page, moving('scale', doc(`${sec('welcome', 900)}${sec('hours', 900)}${link}${sec('terms', 900)}`)));
    await looked(page);
    expect(await opacity(page, 'ask')).toBe('0');
    expect(await page.evaluate(() => { document.getElementById('call')!.focus(); return getComputedStyle(document.getElementById('ask')!).opacity; })).toBe('1');
    await expect(page.locator('#ask')).not.toHaveClass(/dds-/);   // it simply shows: nothing runs under the keyboard
    expect(await page.locator('#call').evaluate((n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })).toBe(true);
  });

  test('printed, every section is there; and closing the print window sets nothing moving again @layout', async ({ page }) => {
    await open(page, moving('gentle', LONG));
    await looked(page);
    await bringUp(page, 'hours');
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('main>section').evaluateAll((ss) => ss.map((s) => { const c = getComputedStyle(s); return [c.opacity, c.translate, c.scale].join(' '); }))).toEqual(Array(7).fill('1 none none'));
    await page.emulateMedia({ media: 'screen' });
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await looked(page);   // what waited still waits
  });

  test('a script that fails, a browser that can’t watch, or a visitor who asks for less motion: nothing is hidden @layout', async ({ page }) => {
    const settled = () => page.evaluate(() => new Promise<string[]>((k) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => k([...document.querySelectorAll('main>section')].map((s) => getComputedStyle(s).opacity)), 100)))));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, moving('zoom', LONG));
    expect(await settled(), 'less motion').toEqual(Array(7).fill('1'));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const broken of ['delete window.IntersectionObserver', 'window.IntersectionObserver=function(){throw new Error("no")}', 'window.IntersectionObserver=class{constructor(){}observe(){throw new Error("no")}}', 'window.matchMedia=()=>{throw new Error("no")}']) {
      await open(page, moving('zoom', LONG).replace('<body>', () => `<body><script>${broken}</script>`));
      expect(await settled(), broken).toEqual(Array(7).fill('1'));
    }
  });
});

test.describe('motion: the end of the page (builder item 940)', () => {
  test('a last section of one line shows once the end is reached, on every height of screen @layout', async ({ page }) => {
    test.slow();   // four pages, each scrolled to its end on several heights of screen
    const width = page.viewportSize()!.width;
    const line = (id: string) => `<section class="tight" id="${id}"><p>Call us any time.</p></section>`;
    for (const style of ['gentle', 'scale'] as const) for (const [name, last] of [['one line', ['last']], ['three short ones', ['last-a', 'last-b', 'last']]] as const) {
      const html = moving(style, doc(`${sec('welcome', 900)}${sec('team', 900)}${last.map(line).join('')}`, ''));
      for (const height of [664, 950, 1100, 1300]) {
        await page.setViewportSize({ width, height });
        await open(page, html);
        await page.evaluate(async () => {
          const end = document.documentElement.scrollHeight - innerHeight;
          for (let y = 0; y < end; y += innerHeight * 0.4) { scrollTo(0, y); await new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k))); }
          scrollTo(0, end);
        });
        for (const id of last) await expect.poll(() => page.locator('#' + id).evaluate((n) => getComputedStyle(n).opacity), `${style}, ${name}, a screen ${height}px tall: #${id}`).toBe('1');
      }
    }
  });
});

test.describe('motion: Zoom moves the welcome photo of every opening, inside its frame (builder item 940)', () => {
  const PIC = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR42mPYsmoBSYhhVMPQ1AAALgk+0OxUxMMAAAAASUVORK5CYII=', 'base64');
  const photo = '<picture><img src="/zz-img/front.png" alt="The shop front" width="1600" height="1000"></picture>';
  // the photo and its frame, as lib/template_kit.ts draws each opening
  const WELCOME: Record<string, string> = {
    'Photo beside text': `<section class="hero wrap"><div class="hero-split"><div><h1>Copper Line</h1></div><div class="split-img" style="overflow:hidden">${photo}</div></div></section>`,
    'Words over the photo': `<section class="hero hero-photo veil-dark"><div class="hero-bg">${photo}</div><div class="wrap hero-copy"><h1>Copper Line</h1></div></section>`,
    'Split: words on a colour panel': `<section class="hero op op-panel"><div class="op-words"><div class="op-in"><h1>Copper Line</h1></div></div><div class="op-photo">${photo}</div></section>`,
    'Centred editorial': `<section class="hero op op-editorial"><div class="wrap op-words"><h1>Copper Line</h1></div><div class="wrap op-photos n3"><div class="op-ph">${photo}</div><div class="op-ph">${photo}</div><div class="op-ph">${photo}</div></div></section>`,
  };
  // each photo at the start of its zoom and at the end: how much bigger it is, and what of it can be seen
  const zoomed = (page: Page) => page.evaluate(() => {
    const at = (f: number) => {
      for (const a of document.getAnimations()) { a.pause(); a.currentTime = f * Number(a.effect!.getTiming().duration); }
      return [...document.querySelectorAll<HTMLElement>('.hero img')].map((i) => {
        const r = i.getBoundingClientRect(), seen = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        for (let n = i.parentElement; n && n !== document.body; n = n.parentElement) {
          if (getComputedStyle(n).overflowX === 'visible') continue;
          const q = n.getBoundingClientRect(); seen.left = Math.max(seen.left, q.left); seen.right = Math.min(seen.right, q.right); seen.top = Math.max(seen.top, q.top); seen.bottom = Math.min(seen.bottom, q.bottom);
        }
        return { width: r.width, seen: [Math.round(seen.right - seen.left), Math.round(seen.bottom - seen.top)] };
      });
    };
    const a = at(0), z = at(1);
    return a.map((x, i) => ({ grows: Math.round((z[i].width / x.width) * 100), from: x.seen, to: z[i].seen, wider: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
  });
  const serve = async (page: Page, html: string, css = '') => {
    await page.route('**/zz-img/**', (route: Route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIC }));
    await page.route('**/img/**', (route: Route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIC }));
    await page.route('**/assets/site.css', (route: Route) => route.fulfill({ status: 200, contentType: 'text/css', body: css }));
    await open(page, html);
    await expect.poll(() => page.locator('.hero img').evaluateAll((is) => is.length > 0 && (is as HTMLImageElement[]).every((i) => i.complete && i.getBoundingClientRect().width > 0))).toBe(true);
  };

  for (const [name, welcome] of Object.entries(WELCOME)) {
    test(`${name}: every photo grows by 8%, and nothing outside its frame changes @layout`, async ({ page }) => {
      const css = `${CSS}.wrap{max-width:1080px;margin:0 auto;padding:0 24px}img{max-width:100%}.split-img img{width:100%;height:auto;display:block}${SHELL_CSS}${OPENING_CSS.panel}${OPENING_CSS.editorial}`;
      await serve(page, moving('zoom', doc(`${welcome}${sec('hours', 400)}`, undefined, css)));
      const seen = await zoomed(page);
      expect(seen.length).toBe(name === 'Centred editorial' ? 3 : 1);
      for (const x of seen) { expect(x.grows, 'the photo zooms in').toBe(108); expect(x.to, 'what can be seen of it keeps its size').toEqual(x.from); expect(x.wider).toBe(false); }
    });
  }

  // The restaurant design sets the photo's width and round corners on the photo itself, so with no frame
  // of its size the Classic opening's photo swelled 60px wider and its corners went square.
  test('Classic, in every design: the photo zooms inside its frame, the restaurant design’s too @layout', async ({ page }) => {
    const GOLDEN = join(__dirname, '..', 'presence', 'golden');
    for (const design of ['restaurant-classic', 'business-classic', 'editorial', 'aurora', 'slate', 'meadow', 'atelier', 'harbor']) {
      const file = (f: string) => readFileSync(join(GOLDEN, `${design}-1.0.0`, f), 'utf8');
      await serve(page, applyMotion({ 'index.html': file('index.html') }, 'zoom', { template: design })['index.html'] as string, file('assets/site.css'));
      const [x] = await zoomed(page);
      expect(x.grows, `${design}: the photo zooms in`).toBe(108);
      // a frame's own 1px border is outside what can be seen of a grown photo
      expect(Math.max(Math.abs(x.to[0] - x.from[0]), Math.abs(x.to[1] - x.from[1])), `${design}: seen ${x.from.join(' by ')}, then ${x.to.join(' by ')}`).toBeLessThanOrEqual(3);
      expect(await page.locator('.hero-img').evaluate((n) => { const i = n.querySelector('img')!; const round = (e: Element) => getComputedStyle(e).borderTopLeftRadius; return parseFloat(round(i)) <= parseFloat(round(n)); }), `${design}: the frame keeps the photo’s corners`).toBe(true);
    }
  });
});
