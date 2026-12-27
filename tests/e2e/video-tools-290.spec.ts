import { test, expect, type Page, type Route, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pinClock } from './helpers/clock';
import { newPageLock, gatePage, sealPage } from '../../supabase/functions/presence/lib/page_gate';

// Builder item 290 in the browser, pressed for real in Chrome and Safari's engine: on a published page
// a visitor presses a video's cover and it plays right there; Calendly, OpenTable and a Google map open
// in place the same way. Nothing of any other company loads before the press; with scripts off, or when
// the player can't load, the link still opens the video on its own site. The pages are the renderer's own
// (tests/e2e/fixtures/video-tools-290, written by video_tools_290_test.mjs), served with the headers a
// publish sends, the site's safety rule among them; the players are stand-ins, so nothing leaves this machine.
const DIR = join(__dirname, 'fixtures/video-tools-290');
const read = (name: string) => readFileSync(join(DIR, name), 'utf8');
const PAGES: Record<string, string> = { '/watch/': read('watch.html'), '/book/': read('book.html'), '/members/': read('members.html') };
const HEADERS = Object.fromEntries(read('_headers').split('\n').filter((l) => /^\s+\S/.test(l)).map((l) => { const at = l.indexOf(':'); return [l.slice(0, at).trim(), l.slice(at + 1).trim()]; }));
const SITE = 'https://shop.example';
const BUNNY = 'aqz-KE-bpKQ', YT = `https://www.youtube.com/watch?v=${BUNNY}`;
const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#7aa"/></svg>';
/** A company's page, standing in: it says which one it is, and who the visitor came from. */
const standIn = (name: string) => `<!doctype html><html lang="en"><title>${name}</title><body style="margin:0;font:16px sans-serif"><h1 style="font-size:16px">${name}</h1><button>Pause</button><p id="from"></p><script>document.getElementById('from').textContent='from '+document.referrer</script></body></html>`;

test.beforeEach(async ({ page }) => { await pinClock(page); });

/** The published site, and everything the browser asked of anyone else. */
async function visit(page: Page, path: string, opts: { blocked?: boolean; pages?: Record<string, string> } = {}): Promise<string[]> {
  const outside: string[] = [];
  await page.context().route(/^https:\/\//, (route: Route) => {
    const u = new URL(route.request().url());
    if (u.origin === SITE) {
      const html = (opts.pages || PAGES)[u.pathname];
      if (html) return route.fulfill({ status: 200, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8' }, body: html });
      if (u.pathname === '/assets/site.css') return route.fulfill({ status: 200, contentType: 'text/css', body: read('site.css') });
      if (u.pathname.startsWith('/img/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO });
      return route.fulfill({ status: 404, contentType: 'text/plain', body: '' });
    }
    outside.push(u.href);
    if (opts.blocked && /youtube-nocookie|player\.vimeo/.test(u.host)) return route.abort();
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: standIn(u.host) });
  });
  await page.goto(SITE + path);
  return outside;
}
/** A press, as this device makes one: a finger on the phone and the tablet, a mouse on the desktop. */
const press = async (at: Locator) => { await at.scrollIntoViewIfNeeded(); if (test.info().project.use.hasTouch) await at.tap(); else await at.click(); };
const cover = (page: Page, name: string) => page.getByRole('link', { name: `Watch: ${name}`, exact: true });
const box = async (at: Locator) => (await at.boundingBox())!;
/** The page's own accessibility faults (not the stand-in players', which are nobody's real page; each frame's name is checked beside this). */
const faultsOn = async (page: Page) => (await new AxeBuilder({ page }).include('main').exclude('iframe').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze())
  .violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('a video on a published page', () => {
  test('nothing is asked of any other company until a press @touch', async ({ page }) => {
    for (const path of ['/watch/', '/book/']) {
      const outside = await visit(page, path);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(page.locator('a[data-open]').last()).toBeVisible();
      expect(outside, path).toEqual([]);
      await expect(page.locator('iframe')).toHaveCount(0);
      await page.context().unrouteAll();
    }
  });

  test('a press on the cover plays it in its place, on YouTube’s no-cookie player @touch', async ({ page }) => {
    const outside = await visit(page, '/watch/');
    const first = cover(page, 'Two minutes in the workshop');
    await first.scrollIntoViewIfNeeded();
    const before = await box(first), at = await page.evaluate(() => window.scrollY);
    const point = await first.locator('img').evaluate((i) => getComputedStyle(i).objectPosition);
    await press(first);
    const frame = page.locator('iframe');
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${BUNNY}?autoplay=1&playsinline=1&rel=0`);
    await expect(frame).toHaveAttribute('allow', /autoplay/);
    await expect(frame).toHaveAttribute('allowfullscreen', '');
    // it loads, so the site's own rule lets it in; and it is told which site it is on, or YouTube won't play (its error 153)
    await expect(page.frameLocator('iframe').getByText(`from ${SITE}/`)).toBeVisible();
    // in the cover's own place, at its size, and the page stayed where it was
    const after = await box(frame);
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[k] - before[k]), k).toBeLessThanOrEqual(1);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - at)).toBeLessThanOrEqual(1);
    await expect(first).toHaveCount(0);
    // the cover stays behind the player while that loads, cut at the point the owner marked, so the picture doesn't jump
    expect(point).toBe('50% 20%');
    expect(await frame.evaluate((f) => { const c = getComputedStyle(f); return [c.backgroundPosition, c.backgroundSize, /url\(.+\)/.test(c.backgroundImage)]; })).toEqual([point, 'cover', true]);
    expect(page.url()).toBe(`${SITE}/watch/`);
    expect(outside.map((u) => new URL(u).host)).toEqual(['www.youtube-nocookie.com']);
    // the caption still shows once, and the video's own site is one press away
    await expect(page.getByText('Two minutes in the workshop')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Not playing? Watch it on YouTube' })).toHaveAttribute('href', YT);
  });

  test('a Vimeo video in a Blocks section plays on Vimeo’s player, told not to track; one with no picture plays too @touch', async ({ page }) => {
    const outside = await visit(page, '/watch/');
    await press(cover(page, 'From drawing to door'));
    await expect(page.locator('iframe')).toHaveAttribute('src', 'https://player.vimeo.com/video/76979871?dnt=1&autoplay=1');
    await expect(page.frameLocator('iframe').getByRole('heading', { name: 'player.vimeo.com' })).toBeVisible();
    await press(page.getByRole('link', { name: 'Watch the video', exact: true }));
    await expect(page.locator('iframe')).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${BUNNY}?autoplay=1&playsinline=1&rel=0&start=90`);
    expect(new Set(outside.map((u) => new URL(u).host))).toEqual(new Set(['player.vimeo.com', 'www.youtube-nocookie.com']));
  });

  // decided Dec 27: a client who touched nothing must not find their cover cut at the next publish. What the owner chose is
  // shown whole, as it always was; the video's own picture, which we fetched, is cut to the player's shape
  test('a cover the owner chose shows whole, whatever its shape; a picture we fetched is cut to the player’s @touch', async ({ page }) => {
    await visit(page, '/watch/');
    const shape = async (at: Locator) => { await at.scrollIntoViewIfNeeded(); const b = await box(at); return b.width / b.height; };
    const own = cover(page, 'Two minutes in the workshop'), tall = cover(page, 'In a hurry'), fetched = cover(page, 'From drawing to door'), narrow = (await box(fetched)).width < 356;   // the player is never lower than 200 pixels
    expect(await shape(own.locator('img'))).toBeCloseTo(800 / 600, 1);
    expect(await shape(tall.locator('img'))).toBeCloseTo(800 / 600, 1);
    expect(Math.abs((await box(tall)).width - (await box(own)).width), 'a cover of theirs on a tall video is as wide as any').toBeLessThanOrEqual(1);
    if (!narrow) expect(await shape(fetched.locator('img'))).toBeCloseTo(16 / 9, 1);
    // the player of a tall video is tall, on any cover
    await press(tall);
    expect(await shape(page.locator('iframe'))).toBeCloseTo(9 / 16, 1);
  });

  // a tall cover fills a computer's screen twice over, and its player is 640 tall at the cover's top: pressed in the middle, the
  // player stood above the screen, and the visitor heard a video they couldn't see
  test('a tall video under a tall cover of the owner’s own plays on the screen, wherever it was pressed @touch', async ({ page }) => {
    await visit(page, '/watch/');
    const tall = cover(page, 'In a hurry');
    await tall.locator('img').evaluate((i) => { i.style.aspectRatio = '9/16'; });   // the sample's cover is 4 by 3
    const at = await tall.evaluate((a) => { document.documentElement.style.scrollBehavior = 'auto'; const m = a.querySelector('.v-play')!; window.scrollBy(0, m.getBoundingClientRect().top - innerHeight / 2 + 32); const r = m.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
    await expect(page.locator('iframe')).toHaveCount(1);
    const seen = () => page.locator('iframe').evaluate((f) => { const r = f.getBoundingClientRect(); return (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / Math.min(r.height, innerHeight); });
    await expect.poll(seen, 'how much of the player is on the screen').toBeGreaterThan(0.9);
  });

  test('one video plays at a time: a second press puts the first cover back, and it can be pressed again @touch', async ({ page }) => {
    await visit(page, '/watch/');
    const first = cover(page, 'Two minutes in the workshop'), second = cover(page, 'In a hurry');
    await press(first);
    await expect(first).toHaveCount(0);
    await press(second);
    await expect(page.locator('iframe')).toHaveCount(1);
    await expect(page.locator('iframe')).toHaveAttribute('title', 'YouTube video: In a hurry');
    await expect(first).toBeVisible();
    await expect(page.getByRole('link', { name: 'Not playing? Watch it on YouTube' })).toHaveCount(1);
    await press(first);
    await expect(page.locator('iframe')).toHaveAttribute('title', 'YouTube video: Two minutes in the workshop');
    await expect(second).toBeVisible();
  });

  test('with the keyboard: Enter plays it, and the keyboard is then on the player', async ({ page }) => {
    await visit(page, '/watch/');
    await cover(page, 'Two minutes in the workshop').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('iframe')).toHaveCount(1);
    await expect(page.frameLocator('iframe').getByRole('button', { name: 'Pause' })).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
    test.skip(test.info().project.name !== 'desktop-chromium', 'Safari’s engine leaves links and buttons out of the Tab order here');
    await page.keyboard.press('Tab');
    await expect(page.frameLocator('iframe').getByRole('button', { name: 'Pause' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Not playing? Watch it on YouTube' })).toBeFocused();
  });

  test('the keyboard shows where it is on a cover', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop-chromium', 'Safari’s engine leaves links out of the Tab order here');
    await visit(page, '/watch/');
    const first = cover(page, 'Two minutes in the workshop');
    for (let i = 0; i < 40 && !(await first.evaluate((n) => n === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    const ring = await first.evaluate((n) => { const s = getComputedStyle(n); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBeGreaterThanOrEqual(1);
  });

  test('a press meant for a new tab or a new window is left to the browser, and the cover stays', async ({ page }) => {
    test.skip(!!test.info().project.use.hasTouch, 'a mouse and a keyboard together');
    await visit(page, '/watch/');
    // a listener after the page's own: was the press taken over? (Then it stops it, so no window opens in the test)
    await page.evaluate(() => { const seen: boolean[] = []; (window as unknown as { taken: boolean[] }).taken = seen; window.addEventListener('click', (e) => { seen.push(e.defaultPrevented); e.preventDefault(); }); });
    const first = cover(page, 'Two minutes in the workshop');
    for (const key of ['Meta', 'Shift'] as const) await first.click({ modifiers: [key] });
    expect(await page.evaluate(() => (window as unknown as { taken: boolean[] }).taken)).toEqual([false, false]);
    await expect(page.locator('iframe')).toHaveCount(0);
    await first.click();
    expect(await page.evaluate(() => (window as unknown as { taken: boolean[] }).taken)).toEqual([false, false, true]);
    await expect(page.locator('iframe')).toHaveCount(1);
  });

  test('when the player can’t load, the link under it opens the video on its own site @touch', async ({ page }) => {
    await visit(page, '/watch/', { blocked: true });
    await press(cover(page, 'Two minutes in the workshop'));
    const out = page.getByRole('link', { name: 'Not playing? Watch it on YouTube' });
    await expect(out).toBeVisible();
    expect((await box(out)).height, 'easy to press with a thumb').toBeGreaterThanOrEqual(40);
    await press(out);
    await expect.poll(() => page.url()).toBe(YT);
  });

  test('a video held anywhere else opens on its own site @touch', async ({ page }) => {
    await visit(page, '/watch/');
    await press(cover(page, 'Held somewhere else'));
    await expect.poll(() => page.url()).toBe('https://videos.example.org/watch/9');
  });

  test('with less motion asked for, a press still plays, and nothing on the page moves', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await visit(page, '/watch/');
    await press(cover(page, 'Two minutes in the workshop'));
    await expect(page.frameLocator('iframe').getByRole('button', { name: 'Pause' })).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
  });

  test('on a phone everything fits the screen, an upright video too @layout', async ({ page }) => {
    await visit(page, '/watch/');
    if (page.viewportSize()!.width > 720) await page.setViewportSize({ width: 390, height: 664 });
    const width = page.viewportSize()!.width;
    // the player has the shape of the cover it takes the place of: the owner's own is 4 by 3 and shows whole, the fetched one is the video's
    for (const [name, shape] of [['Two minutes in the workshop', 4 / 3], ['From drawing to door', 16 / 9], ['In a hurry', 9 / 16]] as const) {
      await press(cover(page, name));
      const f = await box(page.locator('iframe'));
      expect(f.x, name).toBeGreaterThanOrEqual(0);
      expect(f.x + f.width, name).toBeLessThanOrEqual(width);
      expect(Math.min(f.width, f.height), `${name}: YouTube’s player needs 200 by 200`).toBeGreaterThanOrEqual(200);
      expect(f.width / f.height, name).toBeCloseTo(shape, 1);
      expect(await sideways(page), name).toBeLessThanOrEqual(0);
    }
  });

  test('no accessibility faults, before a press or after, on the dark band too', async ({ page }) => {
    await visit(page, '/watch/');
    expect(await faultsOn(page)).toEqual([]);
    await press(cover(page, 'Two minutes in the workshop'));
    await expect(page.locator('iframe')).toHaveAttribute('title', 'YouTube video: Two minutes in the workshop');
    expect(await faultsOn(page)).toEqual([]);
    await press(cover(page, 'From drawing to door'));
    await expect(page.locator('iframe')).toHaveAttribute('title', 'Vimeo video: From drawing to door');
    expect(await faultsOn(page), 'the way out reads on the dark band').toEqual([]);
  });

  test('on a page behind a password it plays once the page is open', async ({ page }) => {
    const lock = await newPageLock('open sesame');
    const pages = { '/members/': gatePage(PAGES['/members/'], await sealPage(PAGES['/members/'], lock.key), lock, { title: 'Members' }) };
    expect(pages['/members/'], 'sealed: the file says nothing of the video').not.toContain('youtube');
    await visit(page, '/members/', { pages });
    await expect(page.getByRole('link', { name: /^Watch/ })).toHaveCount(0);
    await page.getByLabel('Password').fill('open sesame');
    await page.getByRole('button', { name: 'Open the page' }).click();
    await press(cover(page, 'Two minutes in the workshop'));
    await expect(page.frameLocator('iframe').getByRole('heading', { name: 'www.youtube-nocookie.com' })).toBeVisible();
  });

  test('the site’s safety rule still refuses an address its pages don’t use', async ({ page }) => {
    const outside = await visit(page, '/watch/');
    await page.evaluate(() => {
      (window as unknown as { refused: string[] }).refused = [];
      document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { refused: string[] }).refused.push(`${e.effectiveDirective} ${e.blockedURI}`));
      document.querySelector('a[data-open]')!.setAttribute('data-open', 'https://elsewhere.example.net/player');
    });
    await press(cover(page, 'Two minutes in the workshop'));
    await expect.poll(() => page.evaluate(() => (window as unknown as { refused: string[] }).refused.join())).toContain('frame-src https://elsewhere.example.net');
    expect(outside).toEqual([]);
  });
});

test.describe('the short list of outside tools', () => {
  const TOOLS = [
    { name: 'Calendly', button: 'See open times', src: 'https://calendly.com/example-studio/30min', out: 'https://calendly.com/example-studio/30min' },
    { name: 'OpenTable', button: 'Find a table', src: /^https:\/\/www\.opentable\.com\/widget\/reservation\/canvas\?rid=100000&/, out: 'https://www.opentable.com/restref/client/?rid=100000&restref=100000&lang=en-US' },
    { name: 'Google Maps', button: 'Show the map', src: /^https:\/\/www\.google\.com\/maps\/embed\?pb=/, out: 'https://www.google.com/maps/search/?api=1&query=34.1808,-118.3089' },
    { name: 'Example Tables', button: 'Open Example Tables', src: 'https://tables.example.com/widget?venue=42', out: 'https://tables.example.com/widget?venue=42' },
  ];
  test('each opens in place on a press, the button first; the way out stays under it @touch', async ({ page }) => {
    const outside = await visit(page, '/book/');
    for (const [i, t] of TOOLS.entries()) {
      const button = page.getByRole('link', { name: t.button, exact: true });
      await expect(button).toHaveAttribute('href', t.out);
      await expect(page.getByText(`Pressing it shows ${t.name} here`)).toBeVisible();
      await press(button);
      const frame = page.locator('iframe.tool-frame').nth(i);
      await expect(frame).toHaveAttribute('src', t.src);
      await expect(frame).toHaveAttribute('title', t.name);
      // it may run its own page and open its own windows, and never move this one
      expect(await frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
      await expect(page.frameLocator('iframe.tool-frame').nth(i).getByText(`from ${SITE}/`)).toBeVisible();
      await expect(page.getByText(`Pressing it shows ${t.name} here`)).toBeHidden();
      const out = page.getByRole('link', { name: `Not showing? Open ${t.name} in a new tab` });
      await expect(out).toHaveAttribute('href', t.out);
      await expect(out).toHaveAttribute('target', '_blank');
    }
    expect(outside.map((u) => new URL(u).host)).toEqual(['calendly.com', 'www.opentable.com', 'www.google.com', 'tables.example.com']);
    expect(page.url()).toBe(`${SITE}/book/`);
  });

  test('with the keyboard: Enter opens it, and the keyboard is then in it', async ({ page }) => {
    await visit(page, '/book/');
    await page.getByRole('link', { name: 'See open times' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.frameLocator('iframe').getByRole('button')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('title'))).toBe('Calendly');
  });

  test('on a phone all four fit the screen @layout', async ({ page }) => {
    await visit(page, '/book/');
    if (page.viewportSize()!.width > 720) await page.setViewportSize({ width: 390, height: 664 });
    for (const t of TOOLS) await press(page.getByRole('link', { name: t.button, exact: true }));
    await expect(page.locator('iframe.tool-frame')).toHaveCount(4);
    for (const f of await page.locator('iframe.tool-frame').all()) {
      const b = await box(f);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });

  test('no accessibility faults, before a press or after', async ({ page }) => {
    await visit(page, '/book/');
    expect(await faultsOn(page)).toEqual([]);
    for (const t of TOOLS) await press(page.getByRole('link', { name: t.button, exact: true }));
    await expect(page.locator('iframe.tool-frame')).toHaveCount(4);
    expect(await faultsOn(page)).toEqual([]);
  });
});

test.describe('with scripts off', () => {
  test.use({ javaScriptEnabled: false });
  // a phone's menu can't fold up with scripts off, and stays at the top of the screen: a longer screen than a phone's, to press past it
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: page.viewportSize()!.width, height: 1500 }); });
  test('a cover opens the video on its own site, as before', async ({ page }) => {
    await visit(page, '/watch/');
    await press(cover(page, 'Two minutes in the workshop'));
    await expect.poll(() => page.url()).toBe(YT);
  });
  test('a tool’s button opens the tool on its own site, in a new tab', async ({ page, context }) => {
    await visit(page, '/book/');
    const [tab] = await Promise.all([context.waitForEvent('page'), press(page.getByRole('link', { name: 'Find a table' }))]);
    await expect.poll(() => tab.url()).toBe('https://www.opentable.com/restref/client/?rid=100000&restref=100000&lang=en-US');
  });
});
