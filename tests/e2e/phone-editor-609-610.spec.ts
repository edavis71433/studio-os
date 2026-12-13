import { test, expect, devices, Page, Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mountCanvas, PAGE_HTML, SECTIONS } from './helpers/editor';

// ── The website editor on an iPhone, builder items 609 and 610 from the phone pass of Nov 30 ──
// 609: editing the site's own small words zoomed the whole editor in, Safari never zoomed back,
//      and Exit, Undo and Publish went off the screen. On an iPhone or iPad the editor page's
//      viewport line holds the zoom at 1, which stops that zoom and still lets people pinch to
//      zoom there. Every other browser keeps the plain line, since there it would stop pinch zoom.
// 610: on a phone the text bar sits at the foot of the page, and the iPhone's keyboard covers the
//      foot. While the bar is open it follows the part of the screen that can be seen: just above
//      the keyboard while it is up, back over the dock once it has gone. A test can't raise a real
//      keyboard, so these give window.visualViewport a keyboard's shape, the way Safari does.
// 616: typing lower on the page on an iPhone (the iPhone 17 Simulator, Nov 30 and Dec 6). The editor page
//      is exactly the screen, so Safari can't scroll it as a page; the top bar follows the top of what
//      can be seen while the keyboard is up, however far Safari has moved it; the text bar sits just
//      above the foot of what can be seen (Safari's address pill and ^ ∨ ✓ bar stand below that foot);
//      the words being typed go clear of both bars; and the dock steps aside while words are typed.

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

// The visible part of the screen as Safari reports it with the keyboard up: shorter, and moved down
// when Safari scrolls to the words. Own getters on the one visualViewport object stand in for the
// real ones, so the page's listeners on it hear the event; null puts the real ones back. pageTop is
// where the visible part starts on the page: the page's own scroll and offsetTop, as browsers say it.
async function visible(page: Page, part: { height: number; offsetTop: number } | null, event: 'resize' | 'scroll' = 'resize') {
  await page.evaluate(({ part, event }) => {
    const vv = window.visualViewport as VisualViewport & Record<string, unknown>;
    if (part) {
      Object.defineProperty(vv, 'height', { configurable: true, get: () => part.height });
      Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => part.offsetTop });
      Object.defineProperty(vv, 'pageTop', { configurable: true, get: () => window.scrollY + part.offsetTop });
    } else {
      delete vv.height;
      delete vv.offsetTop;
      delete vv.pageTop;
    }
    vv.dispatchEvent(new Event(event));
  }, { part, event });
}

// Counts the page's own listeners on visualViewport as they are added and taken off, so a test can
// see the bar's listeners go when the bar closes. Set before the page loads.
async function countListeners(page: Page) {
  await page.addInitScript(() => {
    const vv = window.visualViewport;
    if (!vv || window.top !== window) return;
    const live = new Set<string>(), ids = new WeakMap<object, number>();
    let n = 0;
    const key = (type: string, fn: unknown) => {
      if (!fn || (typeof fn !== 'function' && typeof fn !== 'object')) return '';
      if (!ids.has(fn as object)) ids.set(fn as object, ++n);
      return type + ':' + ids.get(fn as object);
    };
    const add = vv.addEventListener.bind(vv), remove = vv.removeEventListener.bind(vv);
    vv.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => { const k = key(type, fn); if (k) live.add(k); return add(type, fn, o); }) as typeof vv.addEventListener;
    vv.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => { live.delete(key(type, fn)); return remove(type, fn, o); }) as typeof vv.removeEventListener;
    (window as unknown as { __vvListening: () => number }).__vvListening = () => live.size;
  });
}
const listening = (page: Page) => page.evaluate(() => (window as unknown as { __vvListening: () => number }).__vvListening());
const footOf = async (bar: Locator) => { const b = await bar.boundingBox(); return b ? b.y + b.height : NaN; };
const inlineBottom = (bar: Locator) => bar.evaluate((el) => (el as HTMLElement).style.bottom);
// How far the bar's foot sits above the canvas frame's foot. WebKit scrolls the whole editor a little
// to show the words a tap starts editing, and Safari does the same, so places are read against the
// frame, which moves with it.
const aboveFrameFoot = async (page: Page, bar: Locator) => {
  const f = await page.locator('#designPreview').boundingBox();
  return f ? f.y + f.height - (await footOf(bar)) : NaN;
};

// The devices the page tells apart by what the browser says it is. An iPad says it is a Mac, and
// only its touch screen gives it away. Each case says it in its own words, whatever browser runs it.
const SAYS = [
  { name: 'an iPhone', userAgent: devices['iPhone 13'].userAgent, platform: 'iPhone', touch: 5, held: true },
  { name: 'an iPad that says it is a Mac with a touch screen', userAgent: devices['Desktop Safari'].userAgent, platform: 'MacIntel', touch: 5, held: true },
  { name: 'Chrome on an Android phone', userAgent: devices['Pixel 7'].userAgent, platform: 'Linux armv81', touch: 5, held: false },
  { name: 'Safari on a Mac', userAgent: devices['Desktop Safari'].userAgent, platform: 'MacIntel', touch: 0, held: false },
  { name: 'Chrome on a Windows computer', userAgent: devices['Desktop Chrome'].userAgent, platform: 'Win32', touch: 0, held: false },
];
for (const d of SAYS) {
  test.describe(`609 on ${d.name}`, () => {
    test.use({ userAgent: d.userAgent });
    test(`@layout ${d.held ? 'the editor holds the zoom at 1, so editing small words never zooms in' : 'the editor leaves pinch zoom alone'}`, async ({ page }) => {
      await page.addInitScript(({ platform, touch }) => {
        Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => platform });
        Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => touch });
      }, { platform: d.platform, touch: d.touch });
      await mountCanvas(page);
      const meta = page.locator('meta[name="viewport"]');
      await expect(meta).toHaveCount(1);
      const content = String(await meta.getAttribute('content'));
      const parts = Object.fromEntries(content.split(',').map((p) => p.split('=').map((x) => x.trim())));
      expect(parts['width']).toBe('device-width');
      expect(Number(parts['initial-scale'])).toBe(1);
      expect(parts['viewport-fit']).toBe('cover');
      expect(parts['user-scalable']).toBeUndefined();   // never switched off
      if (d.held) {
        expect(Number(parts['maximum-scale'])).toBe(1);   // Safari's zoom on words under 16px stops here, and pinch zoom still works
      } else {
        expect(parts['maximum-scale']).toBeUndefined();
        const scan = await new AxeBuilder({ page }).withRules(['meta-viewport']).analyze();
        expect(scan.violations.map((v) => v.id)).toEqual([]);   // nothing for the accessibility check to flag
      }
    });
  });
}

// The phone's checks, run in Safari on an iPhone and in Chrome on an Android phone.
async function followsTheKeyboard(page: Page) {
  await countListeners(page);
  const { frame } = await mountCanvas(page);
  const dockEl = page.locator('#dcDock');
  await expect(dockEl).toBeVisible();
  const before = await listening(page);
  await frame.locator('#our-story .prose').dblclick();
  const bar = frame.locator('#dds-ipe-bar.on');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveClass(/ipe-foot/);
  await expect(dockEl).toBeHidden();   // 616: the dock steps aside while words are typed
  expect(await listening(page)).toBe(before + 2);   // the visible part's resize and scroll
  const usual = await aboveFrameFoot(page, bar);   // over the dock
  const dock = (await page.locator('#dcDock').boundingBox())!;
  expect(await footOf(bar)).toBeLessThanOrEqual(dock.y);
  const tall = await page.evaluate(() => window.innerHeight);

  // a strip at the foot that the dock covers anyway leaves the bar where it is
  await visible(page, { height: Math.round(dock.y + dock.height), offsetTop: 0 });
  expect(Math.abs((await aboveFrameFoot(page, bar)) - usual)).toBeLessThanOrEqual(1);
  expect(await inlineBottom(bar)).toBe('');

  // the keyboard comes up over the lower half, and Safari moves the visible part down a little
  const kb = { height: Math.round(tall * 0.5), offsetTop: 40 };
  await visible(page, kb);
  await expect.poll(() => footOf(bar)).toBeLessThanOrEqual(kb.offsetTop + kb.height);
  let b = (await bar.boundingBox())!;
  expect(b.y + b.height).toBeGreaterThanOrEqual(kb.offsetTop + kb.height - 12);   // just above the foot of what can be seen (Safari's own bars stand below it), not up the page
  expect(b.y).toBeGreaterThanOrEqual(kb.offsetTop);   // and all of it in sight

  // the visible part moves while typing, and the bar goes with it
  const moved = { height: kb.height, offsetTop: 90 };
  await visible(page, moved, 'scroll');
  await expect.poll(() => footOf(bar)).toBeLessThanOrEqual(moved.offsetTop + moved.height);
  b = (await bar.boundingBox())!;
  expect(b.y + b.height).toBeGreaterThanOrEqual(moved.offsetTop + moved.height - 12);

  // the colours open upward, still above the keyboard, and the bar's buttons are reached there
  await bar.getByRole('button', { name: /Colour for the words picked/ }).click();   // builder item 477: the colour goes on the words picked
  await expect(bar.locator('.ipe-sw').first()).toBeVisible();
  b = (await bar.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(moved.offsetTop + moved.height);
  expect(b.y + b.height).toBeGreaterThanOrEqual(moved.offsetTop + moved.height - 12);

  // the keyboard goes: the bar is back over the dock
  await visible(page, null);
  await expect.poll(async () => Math.abs((await aboveFrameFoot(page, bar)) - usual)).toBeLessThanOrEqual(1);
  expect(await inlineBottom(bar)).toBe('');

  // the words are let go: the bar closes, and so do its listeners; the dock is back
  await page.keyboard.press('Escape');
  await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);
  expect(await listening(page)).toBe(before);
  await expect(dockEl).toBeVisible();
  await visible(page, kb);   // a keyboard now moves nothing
  const left = frame.locator('#dds-ipe-bar');
  // builder item 753: this was checked only if the bar happened to stay in the page; it does, closed
  await expect(left).toHaveCount(1);
  expect(await inlineBottom(left)).toBe('');
  await visible(page, null);

  // the next words open the bar over the dock, and it follows the keyboard again
  await frame.locator('#our-story h2').dblclick();
  await expect(bar).toBeVisible();
  expect(Math.abs((await aboveFrameFoot(page, bar)) - usual)).toBeLessThanOrEqual(1);
  await visible(page, kb);
  await expect.poll(() => footOf(bar)).toBeLessThanOrEqual(kb.offsetTop + kb.height);
  await visible(page, null);
  await page.keyboard.press('Escape');
  await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);
  expect(await listening(page)).toBe(before);
}

test.describe('610: on a phone the text bar stays above the keyboard', () => {
  test('@layout the bar rides just above the keyboard while it is up, and goes back over the dock when it goes', async ({ page }) => {
    test.skip(!isPhone(page), 'a phone: on wider screens the bar floats beside the words');
    await followsTheKeyboard(page);
  });

  test('@layout on a wider screen the bar stays beside the words and follows no keyboard', async ({ page }) => {
    test.skip(isPhone(page), 'the phone is the test above');
    await countListeners(page);
    const { frame } = await mountCanvas(page);
    const before = await listening(page);
    await frame.locator('#our-story .prose').dblclick();
    const bar = frame.locator('#dds-ipe-bar.on');
    await expect(bar).toBeVisible();
    await expect(bar).not.toHaveClass(/ipe-foot/);
    expect(await listening(page)).toBe(before);
    const usual = await aboveFrameFoot(page, bar);
    const tall = await page.evaluate(() => window.innerHeight);
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: 40 });
    expect(Math.abs((await aboveFrameFoot(page, bar)) - usual)).toBeLessThanOrEqual(1);
    expect(await inlineBottom(bar)).toBe('');
    await visible(page, null);
    await page.keyboard.press('Escape');
    await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);
  });
});

test.describe('616: on a phone the top bar stays in sight while the keyboard is up', () => {
  test('@layout Exit, Undo and Publish follow the top of what can be seen, and go back when the keyboard goes', async ({ page }) => {
    test.skip(!isPhone(page), 'a phone: a wider screen has no keyboard over the page');
    const { frame } = await mountCanvas(page);
    await frame.locator('#our-story .prose').dblclick();
    await expect(frame.locator('#dds-ipe-bar.on')).toBeVisible();
    const top = page.locator('.dc-bar');
    const usual = (await top.boundingBox())!.y;
    const tall = await page.evaluate(() => window.innerHeight);
    // Safari moves what can be seen 120px down the page to the words being typed
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: 120 }, 'scroll');
    await expect.poll(async () => (await top.boundingBox())!.y - usual).toBeGreaterThanOrEqual(119);
    expect((await top.boundingBox())!.y - usual).toBeLessThanOrEqual(121);
    // and further while typing
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: 200 }, 'scroll');
    await expect.poll(async () => (await top.boundingBox())!.y - usual).toBeGreaterThanOrEqual(199);
    // the keyboard goes: the bar is back at the top
    await visible(page, null);
    await expect.poll(async () => Math.abs((await top.boundingBox())!.y - usual)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
  });

  test('@layout on a wider screen the top bar stays where it is', async ({ page }) => {
    test.skip(isPhone(page), 'the phone is the test above');
    await mountCanvas(page);
    const top = page.locator('.dc-bar');
    const usual = (await top.boundingBox())!.y;
    const tall = await page.evaluate(() => window.innerHeight);
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: 120 }, 'scroll');
    expect(Math.abs((await top.boundingBox())!.y - usual)).toBeLessThanOrEqual(1);
    await visible(page, null);
  });

  // The cause, seen in the iPhone 17 Simulator on Dec 6: the editor page was 826 to 918 points tall on a
  // 714-point screen (the phone's tab-bar room at the foot of the body, and the shell's full-height
  // floor), so Safari scrolled the whole page to the words, past the canvas's foot.
  test('@layout the editor page is exactly the screen, so typing never scrolls it as a page', async ({ page }) => {
    const { frame } = await mountCanvas(page);
    const page_ = () => page.evaluate(() => ({ tall: window.innerHeight, page: document.documentElement.scrollHeight, body: document.body.scrollHeight, y: window.scrollY }));
    let m = await page_();
    expect(m.page).toBeLessThanOrEqual(m.tall);
    expect(m.body).toBeLessThanOrEqual(m.tall);
    await frame.locator('#our-story .prose').dblclick();
    await expect(frame.locator('#dds-ipe-bar.on')).toBeVisible();
    m = await page_();
    expect(m.page).toBeLessThanOrEqual(m.tall);
    expect(m.y).toBe(0);   // the browser scrolled the canvas to the words, never the page around it
    await page.keyboard.press('Escape');
    await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);
  });

  // Should anything still move the page itself (Safari did, by 57 points, before the page fitted the
  // screen), the top bar keeps to the top of what can be seen: it is placed against the visible part's
  // place on the page (pageTop), not against offsetTop alone, which leaves the page's own move out.
  test('@layout the top bar keeps to the top of what can be seen even when the page itself has moved', async ({ page }) => {
    test.skip(!isPhone(page), 'a phone: a wider screen has no keyboard over the page');
    const { frame } = await mountCanvas(page);
    await frame.locator('#our-story .prose').dblclick();
    await expect(frame.locator('#dds-ipe-bar.on')).toBeVisible();
    const top = page.locator('.dc-bar');
    const usual = (await top.boundingBox())!.y;
    const tall = await page.evaluate(() => window.innerHeight);
    // something below the editor lets the page move, and it moves 57px
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'e2e-tall'; d.style.height = '400px'; document.body.appendChild(d); window.scrollTo(0, 57); });
    expect(await page.evaluate(() => window.scrollY)).toBe(57);
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: 200 }, 'scroll');
    // what can be seen starts 200px down the page's window, so the bar's top is 200px below its usual place there
    await expect.poll(async () => (await top.boundingBox())!.y - usual).toBeGreaterThanOrEqual(199);
    expect((await top.boundingBox())!.y - usual).toBeLessThanOrEqual(201);
    await visible(page, null);
    await page.evaluate(() => { document.getElementById('e2e-tall')?.remove(); window.scrollTo(0, 0); });
    await expect.poll(async () => Math.abs((await top.boundingBox())!.y - usual)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
  });

  // The text bar sits just above the foot of what can be seen, and the words being typed stay between
  // it and the top bar: the canvas scrolls them clear of either bar, as Safari only clears its keyboard.
  test('@layout the words being typed stay between the top bar and the text bar', async ({ page }) => {
    test.skip(!isPhone(page), 'a phone: a wider screen has no keyboard over the page');
    const { frame } = await mountCanvas(page);
    const words = frame.locator('#our-story .prose');
    const fr = page.locator('#designPreview');
    const tall = await page.evaluate(() => window.innerHeight);
    const between = async () => {
      const f = (await fr.boundingBox())!, w = (await words.boundingBox())!;   // the frame's boxes are on the editor's ruler already
      const t = (await page.locator('.dc-bar').boundingBox())!, b = (await frame.locator('#dds-ipe-bar.on').boundingBox())!;
      return { wordsTop: w.y, wordsFoot: w.y + w.height, topBarFoot: t.y + t.height, textBarTop: b.y, frameTop: f.y };
    };
    // the words sit low on the canvas, where the keyboard will come
    await words.evaluate((el) => { const win = el.ownerDocument.defaultView!; win.scrollTo(0, 0); const r = el.getBoundingClientRect(); win.scrollBy(0, r.top - (win.innerHeight - 200)); });
    await words.dblclick();
    await expect(frame.locator('#dds-ipe-bar.on')).toBeVisible();
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: 0 });
    await expect.poll(async () => { const m = await between(); return m.textBarTop - m.wordsFoot; }).toBeGreaterThanOrEqual(7);
    let m = await between();
    expect(m.wordsTop).toBeGreaterThanOrEqual(m.topBarFoot + 7);
    // Safari moves what can be seen down the page: the top bar follows, and words under it come out
    await visible(page, { height: Math.round(tall * 0.5), offsetTop: Math.round(m.wordsTop - 20) }, 'scroll');
    await expect.poll(async () => { const n = await between(); return n.wordsTop - n.topBarFoot; }).toBeGreaterThanOrEqual(7);
    m = await between();
    expect(m.textBarTop - m.wordsFoot).toBeGreaterThanOrEqual(7);
    await visible(page, null);
    await page.keyboard.press('Escape');
    await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);
  });

  // Business details words (About us, the opening's town line, Good to know) have no text bar: the dock
  // steps aside, the top bar follows, and the words stay between the top bar and the foot of what can be seen.
  test('@layout business details words: the dock steps aside and the words stay in sight between the bars', async ({ page }) => {
    test.skip(!isPhone(page), 'a phone: a wider screen has no keyboard over the page');
    const ABOUT = '<section class="block wrap" data-dds-core="about"><h2>About us</h2><p data-pr="identity.description">Greenway Landscaping looks after lawns, gardens and sprinklers. We mow and keep lawns, plant gardens, and put in and mend sprinklers and drip lines. Call us to talk through what your yard needs.</p></section>';
    const { frame } = await mountCanvas(page, { html: PAGE_HTML(SECTIONS + ABOUT) });
    const words = frame.locator('[data-pr="identity.description"]');
    const tall = await page.evaluate(() => window.innerHeight);
    await words.evaluate((el) => { const win = el.ownerDocument.defaultView!; const r = el.getBoundingClientRect(); win.scrollBy(0, r.top - (win.innerHeight - 220)); });
    // a tap picks the section and brings up its pill; a quick second tap is a double-tap on an iPhone,
    // which starts the typing: the pill sleeps then, as it does for a section's own words
    await words.tap();
    await expect(frame.locator('#dds-dc-bar.on')).toBeVisible();
    await words.dispatchEvent('dblclick');
    await expect(page.locator('html')).toHaveClass(/dc-typing/);
    await expect(frame.locator('#dds-dc-bar.on')).toHaveCount(0);
    await expect(page.locator('#dcDock')).toBeHidden();
    await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);   // these words have no text bar
    const kb = { height: Math.round(tall * 0.5), offsetTop: 0 };
    await visible(page, kb);
    await expect.poll(async () => { const w = (await words.boundingBox())!; return kb.offsetTop + kb.height - (w.y + w.height); }).toBeGreaterThanOrEqual(7);
    const t = (await page.locator('.dc-bar').boundingBox())!, w = (await words.boundingBox())!;
    expect(w.y).toBeGreaterThanOrEqual(t.y + t.height + 7);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await visible(page, null);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveClass(/dc-typing/);
    await expect(page.locator('#dcDock')).toBeVisible();
  });
});

test.describe('610 in Chrome on an Android phone', () => {
  const { defaultBrowserType: _d, ...PIXEL } = devices['Pixel 7'];
  test.use(PIXEL);
  test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'Chrome only'); });
  test('@layout the bar rides just above the keyboard while it is up, and goes back over the dock when it goes', async ({ page }) => {
    await followsTheKeyboard(page);
  });
});
