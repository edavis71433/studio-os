import { test, expect, Frame, Page } from '@playwright/test';
import { installApp, ALL_FEATURES } from './helpers/app';
import { mountCanvas, API as EDITOR } from './helpers/editor';
import { pinClock } from './helpers/clock';
import { at, asJson, COMPUTER, drawn, editor, frameOf, PHONE, portalDraft, privateLink, WIDTHS, withTheAppsHeader } from './helpers/draft';

// ── Every look at a draft answers a press (builder item 879) ──
// The site's own script (the phone menu, the gallery's zoom view, the slideshow's arrows) never reached a
// draft, so Menu did nothing in the app's Preview, in Look, or on the link a client opens on their phone. In
// the Preview and on the Overview a press on a gallery photo went further: Chrome put an error page where the
// site was. And in the client portal, in Safari, the draft's own links to its other pages did nothing.
// Here a real page, drawn by the site's own renderer, is opened in each of those places with the app's real
// security header on, at a phone's width and a computer's, and pressed as a visitor would. Two of the suite's
// browsers run it whole: Chrome's engine (desktop-chromium) and Safari's (mobile). The server's half, every
// door a draft is opened by, is tests/presence/draft_scripts_879_test.mjs.

// ── the presses (the draft and the places that show it are helpers/draft.ts) ──
/** Menu opens and closes, and a list inside it opens where it is. On a computer the menu is a row, with no button. */
async function pressMenu(f: Frame, width: number) {
  const btn = f.locator('header.site .menu-btn'), contact = f.locator('.site-menu').getByRole('link', { name: 'Contact' });
  if (width === COMPUTER) { await expect(btn).toBeHidden(); return expect(contact).toBeVisible(); }
  await expect(contact).toBeHidden();
  await btn.click();
  await expect(contact).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await openList(f);
  await btn.click();
  await expect(contact).toBeHidden();
}
/** The first press on a list's name opens it; it stays open, and a second press would follow its link, as on the live site. */
async function openList(f: Frame) {
  const list = f.locator('.site-menu li.has-sub');
  if (!/\bopen\b/.test((await list.getAttribute('class')) || '')) await list.locator('> a').click();
  await expect(list).toHaveClass(/\bopen\b/);
  await expect(list.locator('.subnav a')).toBeVisible();
}
/** To the page the menu's list names, as a visitor goes: through Menu on a phone, and by pointing at the list on a computer. */
async function goToOurWork(f: Frame, width: number) {
  if (width === PHONE) { await f.locator('header.site .menu-btn').click(); await openList(f); }
  else await f.locator('.site-menu li.has-sub').hover();
  await f.locator('.site-menu .subnav a').click();
}
const open = (f: Frame) => f.locator('.lb:target');
/** A photo opens, the next one follows, and it closes; by press alone, so it holds where the page's script can't run. */
async function pressPhotos(f: Frame) {
  await f.locator('a.ga-zoom').first().click();
  await expect(open(f)).toHaveAttribute('id', /-1$/);
  await expect(open(f)).toBeVisible();
  await open(f).locator('.lb-next').click();
  await expect(open(f)).toHaveAttribute('id', /-2$/);
  await open(f).locator('.lb-close').click();
  await expect(open(f)).toHaveCount(0);
}
/** …and from the keyboard, with the slideshow's arrows: what the site's own script adds. */
async function pressScripted(page: Page, f: Frame) {
  const shown = async (n: number) => {
    await expect(open(f)).toHaveAttribute('id', new RegExp(`-${n}$`));
    await expect(open(f).locator('.lb-close')).toBeFocused();   // the script has seen it open: a key pressed before that is the page's
  };
  await f.locator('a.ga-zoom').nth(1).click();
  await shown(2);
  await page.keyboard.press('ArrowRight');
  await shown(3);
  // Tab goes round inside the open photo, both ways, and never to the page behind it
  const stops = await open(f).locator('a[href]:not([tabindex="-1"])').count(), at = () => open(f).evaluate((lb) => [...lb.querySelectorAll('a[href]:not([tabindex="-1"])')].indexOf(document.activeElement as HTMLAnchorElement));
  const first = await at(), went: number[] = [];
  for (let n = 0; n < stops; n++) { await page.keyboard.press('Tab'); went.push(await at()); }
  expect(went).toEqual(Array.from({ length: stops }, (_, n) => (first + 1 + n) % stops));
  await page.keyboard.press('Shift+Tab');
  expect(await at()).toBe((first - 1 + stops) % stops);
  await page.keyboard.press('Escape');
  await expect(open(f)).toHaveCount(0);
  await expect(f.locator('a.ga-zoom').nth(2)).toBeFocused();   // back on the photo that was open
  await expect(f.locator('.cr-dot')).toHaveCount(3);
  // builder item 958: they are buttons a finger can press, with a dot in each, by the styles the site ships
  for (const b of await f.locator('.cr-prev, .cr-next, .cr-dot').all()) { const box = (await b.boundingBox())!; expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44); }
  const dots = await f.locator('.cr-dot').evaluateAll((all) => all.map((d) => { const c = getComputedStyle(d, '::before'), words = getComputedStyle(d.closest('.block-carousel')!).color; return `${c.width} ${c.borderTopColor === words ? 'ring' : 'faint'} ${c.backgroundColor === words ? 'full' : 'empty'}`; }));
  expect(dots).toEqual(['10px ring full', '10px ring empty', '10px ring empty']);
  await f.locator('.cr-next').click();
  await expect(f.locator('.cr-dot').nth(1)).toHaveAttribute('aria-current', 'true');
}
/** An open menu shuts by a press on the page beside it, which is dimmed then and goes no further, and by Escape. */
async function pressBesideTheMenu(page: Page, f: Frame) {
  const btn = f.locator('header.site .menu-btn'), menu = f.locator('.site-menu'), at = await f.evaluate(() => location.hash);
  await btn.click();
  await expect(menu).toHaveClass(/\bopen\b/);
  // on whatever is drawn under the open menu, near the foot of the page as it stands
  const spot = await f.evaluate(() => ({ x: innerWidth / 2, y: innerHeight - 30, m: document.querySelector('.site-menu')!.getBoundingClientRect().bottom }));
  expect(spot.m, 'the menu leaves some of the page beside it').toBeLessThan(spot.y - 4);
  const el = await f.frameElement(), box = (await el.boundingBox())!;
  await page.mouse.click(box.x + spot.x, box.y + spot.y);
  await expect(menu).not.toHaveClass(/\bopen\b/);
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  expect(await f.evaluate(() => location.hash)).toBe(at);
  await btn.click();
  await expect(menu).toHaveClass(/\bopen\b/);
  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveClass(/\bopen\b/);
  await expect(btn).toBeFocused();
}
/** A jump down the page moves the page, and does it again when it's pressed again. */
async function pressJump(f: Frame) {
  const top = () => f.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  for (let again = 0; again < 2; again++) {
    await top();
    await f.locator('#main').getByRole('link', { name: 'Slides' }).click();
    await expect(f.locator('#slides h2')).toBeInViewport();
  }
  await top();
}

// Preview and Look show the site as a visitor will see it, so they ask for it with its motion (builder item 941); the
// Overview's picture, the one in Versions and the canvas (preview-motion-941.spec.ts) never do.
const MOVING = '&motion=1';

const VERSIONS = {
  '/publishes': { data: [{ id: 'pub-now', kind: 'publish', status: 'live', summary: 'New photos', label: '', at: '2026-11-20T15:00:00Z', restorable: true }, { id: 'pub-old', kind: 'publish', status: 'live', summary: 'Spring prices', label: '', at: '2026-11-08T15:00:00Z', restorable: true }] },
  '/publishes/checkpoints': { data: [] },
  '/launches': { data: [{ id: 'launch-1', name: 'The new look', status: 'draft', status_label: 'Draft', created_at: '2026-11-18T15:00:00Z', scheduled_for: null }] },
  '/schedule': { data: { scheduled: [{ id: 'sched-1', kind: 'publish', scheduled_for: '2026-12-24T18:00:00Z', summary: 'Holiday hours', created_at: '2026-11-20T10:00:00Z' }] } },
};

test.beforeEach(async ({ page, baseURL }) => { await pinClock(page); await withTheAppsHeader(page, baseURL); });

for (const width of WIDTHS) test.describe(width === PHONE ? 'at a phone’s width' : 'at a computer’s width', () => {
  test('Preview: Menu, the photos, the slideshow and a jump all work, and a page’s link still turns the page', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html#preview');
    let f = await frameOf(page, '#previewFrame');
    expect(asked).toContain(`version=draft${MOVING} /`);
    asked.length = 0;
    await pressMenu(f, width);
    await pressPhotos(f);
    await pressScripted(page, f);
    await pressJump(f);
    expect(asked).toEqual([]);   // nothing above left the page: a list's name in the menu isn't a link to follow there
    await goToOurWork(f, width);
    await expect(page.frameLocator('#previewFrame').getByText('Gardens we planted.')).toBeVisible();
    expect(asked).toEqual([`version=draft${MOVING} /our-work/`]);
    f = await frameOf(page, '#previewFrame');
    await pressMenu(f, width);   // the next page answers too
  });

  test('Look: a publish that waits, a redesign put by and an earlier version', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html#history', VERSIONS);
    for (const [row, door] of [['Holiday hours', 'scheduled_id=sched-1'], ['The new look', 'launch_id=launch-1'], ['Spring prices', 'publish_id=pub-old']]) {
      await page.locator('#pubList .ver-moment', { hasText: row }).click();
      await expect.poll(() => asked, 'its picture in the list stays still').toContain(`${door} /`);
      expect(asked.filter((a) => a.includes(MOVING))).toEqual([]);
      asked.length = 0;
      await page.locator('#verLook').click();
      await expect(page.locator('#stage')).toBeVisible();
      const f = await frameOf(page, '#previewFrame');
      expect(asked).toContain(`${door}${MOVING} /`);
      await pressMenu(f, width);
      await pressPhotos(f);
      await pressScripted(page, f);
      await page.locator('#btnStageClose').click();
      await expect(page.locator('#stage')).toBeHidden();
      if (width === PHONE) await page.locator('#verPicBack').click();   // from the version's own sheet to the list
      asked.length = 0;
    }
  });

  test('the private links: the timed one behind Share and On my phone, and the lasting one', async ({ page, baseURL }) => {
    await at(page, width);
    await installApp(page, { api: {} });
    for (const door of ['s=timed-token', 't=0123456789abcdef0123']) {
      await privateLink(page, baseURL, door);
      const f = page.mainFrame();
      await pressMenu(f, width);
      await pressPhotos(f);
      await pressScripted(page, f);
      await pressJump(f);
      expect(page.url()).toContain('/draft.html?' + door);
    }
  });

  test('the client portal’s draft, full screen: the same presses, its links turn the page, and nothing else on the page can run', async ({ page }) => {
    await at(page, width);
    // what a page could be made to carry, and mustn't run in the portal: a script and an image's error
    const SLIPPED = '<script>window.__ran=1</script><img alt="" src="data:," onerror="window.__ran=2"><a id="away" href="https://elsewhere.example/">Elsewhere</a>';
    const asked = await portalDraft(page, { also: SLIPPED });
    let f = await frameOf(page, '#dfull iframe');
    await pressMenu(f, width);
    await pressPhotos(f);
    await pressScripted(page, f);
    await pressJump(f);
    // a link that leaves the draft goes nowhere: the page is still there, and still answers
    await f.locator('#away').click();
    await pressMenu(f, width);
    // it can't run anything else, or reach the portal it's shown in
    expect(await f.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    expect(await f.evaluate(() => { try { return parent.document.title; } catch { return 'refused'; } })).toBe('refused');
    // and a link to another of the draft's pages turns to it, in Safari too
    await goToOurWork(f, width);
    await expect(page.frameLocator('#dfull iframe').getByText('Gardens we planted.')).toBeVisible();
    await expect(page.locator('#dfull').getByRole('button', { name: 'Our work' })).toHaveAttribute('aria-pressed', 'true');
    expect(asked).toEqual(['', 'our-work']);
    f = await frameOf(page, '#dfull iframe');
    await pressMenu(f, width);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('#dfull')).toBeHidden();
  });

  // None of the page's scripts run in these two (builder item 190), so the editor answers the presses itself: the
  // menu, the photos and a jump since builder item 879, and the rest of what a visitor finds since item 1117.
  test('the Overview’s picture of the site: Menu, the photos, the slideshow and a jump', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html');
    const f = await frameOf(page, '#siteFrame');
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((a) => a.includes(MOVING)), 'a picture of the site stays still').toEqual([]);
    asked.length = 0;
    const folded = await f.locator('header.site .menu-btn').isVisible();   // the picture is narrower than the screen
    if (width === PHONE) expect(folded).toBe(true);
    await pressMenu(f, folded ? PHONE : COMPUTER);
    if (folded) await pressBesideTheMenu(page, f);
    await pressPhotos(f);
    await pressScripted(page, f);
    await pressJump(f);
    if (width === PHONE) {   // the app's own page has room to move here, and a jump inside the picture must leave it be
      const jump = f.locator('#main').getByRole('link', { name: 'Slides' });
      await jump.evaluate((a) => a.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await jump.click();
      await expect(f.locator('#slides h2')).toBeInViewport();
      await page.evaluate(() => new Promise<void>((done) => { let n = 6; const next = () => (n-- ? requestAnimationFrame(next) : done()); next(); }));
      expect(await page.evaluate(() => [document.documentElement.scrollHeight > innerHeight + 40, scrollY])).toEqual([true, 0]);
    }
    expect(asked).toEqual([]);
    if (folded) {   // a part of this page, from the menu: the menu shuts, as the page moves under it
      await f.evaluate(() => { document.querySelector('.site-menu a[href="/contact/"]')!.insertAdjacentHTML('beforebegin', '<a href="#slides" id="to-slides">Our slides</a>'); });
      await f.locator('header.site .menu-btn').click();
      await f.locator('#to-slides').click();
      await expect(f.locator('.site-menu')).not.toHaveClass(/\bopen\b/);
      await expect(f.locator('#slides h2')).toBeInViewport();
      expect(asked).toEqual([]);
      await f.locator('header.site .menu-btn').click();
    }
    await f.locator('.site-menu').getByRole('link', { name: 'Contact' }).click();   // and links still walk the site
    await expect.poll(() => asked.map((a) => a.split(' ')[1])).toEqual(['/contact/']);
  });
});

test('Versions on the canvas: a photo opens in an earlier version, as for a visitor, and never while editing', async ({ page }) => {
  await at(page, COMPUTER);
  await mountCanvas(page, { html: drawn('frame'), beforeGoto: async (p) => {
    // past versions on the canvas are the studio's
    await p.route('**/functions/v1/presence/portal/context', (r) => asJson(r, { ...(EDITOR['/portal/context'] as { data: Record<string, unknown> }).data, edition_features: ALL_FEATURES, is_agency: true }));
    await p.route('**/functions/v1/presence/publishes/checkpoints', (r) => asJson(r, []));
    await p.route('**/functions/v1/presence/publishes', (r) => asJson(r, VERSIONS['/publishes'].data));
  } });
  let f = await frameOf(page, '#designPreview');
  await f.locator('a.ga-zoom').first().click();
  await expect(f.locator('header.site')).toBeVisible();
  await expect(open(f)).toHaveCount(0);   // Edit: a press picks the section
  await page.locator('#dcModeSeg [data-dcmode="timewarp"]').click();
  await page.locator('#dcTwList .dc-tw-v').nth(1).click();
  await expect(page.locator('#dcTwMsg')).toContainText('November 8');
  f = await frameOf(page, '#designPreview');
  await pressPhotos(f);
  await pressScripted(page, f);   // builder item 1117: and the slideshow
  if (await f.locator('header.site .menu-btn').isVisible()) { await pressMenu(f, PHONE); await pressBesideTheMenu(page, f); }
});

// Builder item 1117: what a press does in the picture comes in a file of its own, after the picture
test('the Overview’s picture: a press before that file has come waits for it, and one that can’t come leaves Menu and the links working', async ({ page }) => {
  await at(page, PHONE);
  let go = () => {}; const held = new Promise<void>((yes) => { go = yes; });
  await page.route('**/presence-picture.js*', async (r) => { await held; await r.fallback(); });
  const asked = await editor(page, '/presence.html', {}, {}, false, 'domcontentloaded');
  const f = await frameOf(page, '#siteFrame'), menu = f.locator('.site-menu');
  await f.locator('header.site .menu-btn').click();
  await expect(menu).not.toHaveClass(/\bopen\b/);
  go();
  await expect(menu).toHaveClass(/\bopen\b/);
  asked.length = 0;
  await menu.getByRole('link', { name: 'Contact' }).click();
  await expect.poll(() => asked.map((a) => a.split(' ')[1])).toEqual(['/contact/']);
  // …and gone for good: Menu still opens and shuts, and the links still walk
  await page.unroute('**/presence-picture.js*');
  await page.route('**/presence-picture.js*', (r) => r.abort());
  const again = await editor(page, '/presence.html');
  const g = await frameOf(page, '#siteFrame');
  const button = g.locator('header.site .menu-btn');
  for (const open of ['true', 'false']) { await button.click(); await expect(button).toHaveAttribute('aria-expanded', open); await expect(g.locator('.site-menu')).toBeVisible({ visible: open === 'true' }); }
  again.length = 0;
  await g.locator('footer').getByRole('link', { name: 'Privacy' }).click();
  await expect.poll(() => again.map((a) => a.split(' ')[1])).toEqual(['/privacy/']);
});

test('Versions’ small picture has the slideshow’s buttons a visitor sees, and answers no press', async ({ page }) => {
  await at(page, COMPUTER);
  await editor(page, '/presence.html#history', VERSIONS);
  const f = page.frameLocator('#verFrameDoc');
  await expect(f.locator('.cr-dot')).toHaveCount(3);
  await expect(page.locator('#verFrameDoc')).toHaveJSProperty('inert', true);
});
