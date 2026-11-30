import { test, expect, devices, Page, Locator } from '@playwright/test';
import { mountCanvas } from './helpers/editor';

// ── The website editor on an iPhone, builder items 609 and 610 from the phone pass of Nov 30 ──
// 609: editing the site's own small words zoomed the whole editor in, Safari never zoomed back,
//      and Exit, Undo and Publish went off the screen. The editor page's viewport line now holds
//      the zoom at 1, which stops that zoom; an iPhone still lets people pinch to zoom.
// 610: on a phone the text bar sits at the foot of the page, and the iPhone's keyboard covers the
//      foot. While the bar is open it follows the part of the screen that can be seen: just above
//      the keyboard while it is up, back over the dock once it has gone. A test can't raise a real
//      keyboard, so these give window.visualViewport a keyboard's shape, the way Safari does.

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

// The visible part of the screen as Safari reports it with the keyboard up: shorter, and moved down
// when Safari scrolls to the words. Own getters on the one visualViewport object stand in for the
// real ones, so the page's listeners on it hear the event; null puts the real ones back.
async function visible(page: Page, part: { height: number; offsetTop: number } | null, event: 'resize' | 'scroll' = 'resize') {
  await page.evaluate(({ part, event }) => {
    const vv = window.visualViewport as VisualViewport & Record<string, unknown>;
    if (part) {
      Object.defineProperty(vv, 'height', { configurable: true, get: () => part.height });
      Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => part.offsetTop });
    } else {
      delete vv.height;
      delete vv.offsetTop;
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

test.describe('609: the editor never zooms in on the words being edited', () => {
  test('@layout the editor page holds the zoom at 1 and keeps the screen width, with pinch zoom left on', async ({ page }) => {
    await mountCanvas(page);
    const meta = page.locator('meta[name="viewport"]');
    await expect(meta).toHaveCount(1);
    const content = String(await meta.getAttribute('content'));
    const parts = Object.fromEntries(content.split(',').map((p) => p.split('=').map((s) => s.trim())));
    expect(parts['width']).toBe('device-width');
    expect(Number(parts['initial-scale'])).toBe(1);
    expect(Number(parts['maximum-scale'])).toBe(1);   // Safari's zoom on a box with words under 16px stops here
    expect(parts['viewport-fit']).toBe('cover');
    expect(parts['user-scalable']).toBeUndefined();   // never switched off: people can still pinch to zoom
  });
});

// The phone's checks, run in Safari on an iPhone and in Chrome on an Android phone.
async function followsTheKeyboard(page: Page) {
  await countListeners(page);
  const { frame } = await mountCanvas(page);
  const before = await listening(page);
  await frame.locator('#our-story .prose').dblclick();
  const bar = frame.locator('#dds-ipe-bar.on');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveClass(/ipe-foot/);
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
  expect(b.y + b.height).toBeGreaterThanOrEqual(kb.offsetTop + kb.height - 12);   // just above the keyboard, not up the page
  expect(b.y).toBeGreaterThanOrEqual(kb.offsetTop);   // and all of it in sight

  // the visible part moves while typing, and the bar goes with it
  const moved = { height: kb.height, offsetTop: 90 };
  await visible(page, moved, 'scroll');
  await expect.poll(() => footOf(bar)).toBeLessThanOrEqual(moved.offsetTop + moved.height);
  b = (await bar.boundingBox())!;
  expect(b.y + b.height).toBeGreaterThanOrEqual(moved.offsetTop + moved.height - 12);

  // the colours open upward, still above the keyboard, and the bar's buttons are reached there
  await bar.getByRole('button', { name: /A colour for this section/ }).click();
  await expect(bar.locator('.ipe-sw').first()).toBeVisible();
  b = (await bar.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(moved.offsetTop + moved.height);
  expect(b.y + b.height).toBeGreaterThanOrEqual(moved.offsetTop + moved.height - 12);

  // the keyboard goes: the bar is back over the dock
  await visible(page, null);
  await expect.poll(async () => Math.abs((await aboveFrameFoot(page, bar)) - usual)).toBeLessThanOrEqual(1);
  expect(await inlineBottom(bar)).toBe('');

  // the words are let go: the bar closes, and so do its listeners
  await page.keyboard.press('Escape');
  await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);
  expect(await listening(page)).toBe(before);
  await visible(page, kb);   // a keyboard now moves nothing
  const left = frame.locator('#dds-ipe-bar');
  if (await left.count()) expect(await inlineBottom(left)).toBe('');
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

test.describe('610 in Chrome on an Android phone', () => {
  const { defaultBrowserType: _d, ...PIXEL } = devices['Pixel 7'];
  test.use(PIXEL);
  test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'Chrome only'); });
  test('@layout the bar rides just above the keyboard while it is up, and goes back over the dock when it goes', async ({ page }) => {
    await followsTheKeyboard(page);
  });
});
