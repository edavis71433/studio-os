import { test, expect, Frame, Locator, Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { at, COMPUTER, editor, frameOf, PHONE, portalDraft, privateLink, WIDTHS, withTheAppsHeader } from './helpers/draft';

// ── What a press does in a draft that has nothing behind it yet (builder item 918) ──
// On a private link Send, Sign up and the search box took a client's words to the app's own address: the draft was
// gone, nobody got what they wrote, and nothing said so. A file to download was saved as a page of the app, and a
// menu item that goes to a part of a page left the draft. In the app's Preview and in the portal the same presses
// did nothing at all. Now each one stays where it is, and one line beside it says why.
// The server's half, what each door hands over, is tests/presence/draft_presses_918_test.mjs.

const NOT_YET = 'This works once your site is live.', ONCE_LIVE = 'This works once it’s on your live site.';
const line = (f: Frame, words = NOT_YET) => f.getByText(words, { exact: true });

/** Whatever the draft sends or opens from here on: a page of the app, a form's words, a file. Empty is right. */
function leaves(page: Page, f: Frame) {
  const out: string[] = [];
  page.on('request', (r) => { if (r.frame() === f && !/^(data|blob|about):/.test(r.url())) out.push(`${r.method()} ${r.url()}`); });
  page.on('download', (d) => out.push('a file: ' + d.suggestedFilename()));
  return out;
}
/** The line shows beside what was pressed: whole, on top of everything, over neither the thing itself nor off the screen. */
async function says(f: Frame, pressed: Locator, words = NOT_YET) {
  await expect(line(f, words)).toHaveCount(1);
  await expect(line(f, words)).toHaveRole('alert');   // read out, to somebody who can't see it
  const box = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const [it, by, view] = [await line(f, words).evaluate(box), await pressed.evaluate(box), await f.evaluate(() => ({ w: document.documentElement.clientWidth, h: innerHeight }))];
  expect(it.l).toBeGreaterThanOrEqual(8); expect(it.r).toBeLessThanOrEqual(view.w - 8);
  expect(it.t).toBeGreaterThanOrEqual(0); expect(it.b).toBeLessThanOrEqual(view.h);
  expect(it.t >= by.b || it.b <= by.t, `the line (${it.t} to ${it.b}) is over what was pressed (${by.t} to ${by.b})`).toBe(true);
  expect(Math.min(Math.abs(it.t - by.b), Math.abs(by.t - it.b))).toBeLessThanOrEqual(24);
  expect(await line(f, words).evaluate((el) => { const r = el.getBoundingClientRect(); return [0.05, 0.5, 0.95].every((x) => el.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2))); })).toBe(true);
}
/** Send, Enter, Sign up, the search box and a file: each says why, one line at a time, and what was typed is still there. */
async function pressWhatCannotWork(page: Page, f: Frame, width: number, words = NOT_YET) {
  const form = f.locator('#presence-form-ask'), name = form.getByLabel('Your name'), email = form.getByLabel('Email');
  await name.fill('Rosa');
  await form.getByRole('button', { name: 'Send' }).click();
  await says(f, form.getByRole('button', { name: 'Send' }), words);
  await email.click();
  await expect(line(f, words)).toHaveCount(0);   // the next press takes it away
  await email.fill('rosa@example.com');
  await email.press('Enter');
  await says(f, email, words);
  await expect(name).toHaveValue('Rosa');
  await expect(email).toHaveValue('rosa@example.com');
  const list = f.locator('.nl-form');
  await list.getByRole('button', { name: 'Sign up' }).click();   // with nothing typed: it can't be sent, so it isn't asked for
  await says(f, list.getByRole('button', { name: 'Sign up' }), words);
  await list.getByRole('textbox').fill('rosa@example.com');
  await list.getByRole('textbox').press('Enter');
  await says(f, list.getByRole('textbox'), words);
  const file = f.getByRole('link', { name: 'Download Get the price list' });
  await file.click();
  await says(f, file, words);
  if (width === PHONE) await f.locator('header.site .menu-btn').click();
  const search = f.locator('.sitesearch').getByRole('searchbox');
  await search.fill('hedges');
  await search.press('Enter');
  await says(f, search, words);
  await expect(search).toHaveValue('hedges');
  if (width === PHONE) await f.locator('header.site .menu-btn').click(); else await email.click();
  await expect(line(f, words)).toHaveCount(0);   // and Menu, a button of the page's own, still only opens and shuts the menu
}
/** A menu item, as a visitor gets to it: through Menu on a phone. */
async function pick(f: Frame, width: number, name: string) {
  if (width === PHONE) await f.locator('header.site .menu-btn').click();
  await f.locator('.site-menu').getByRole('link', { name, exact: true }).click();
}
/** The page has opened at that part: the part is on the screen, near its top. */
const opensAt = async (part: Locator) => { await expect(part).toBeVisible(); await expect.poll(() => part.evaluate((el) => { const t = el.getBoundingClientRect().top; return t > -40 && t < 260; })).toBe(true); };
/** A form in a box of its own, over the page: Send says why inside the box, and × closes it. */
async function pressTheBox(f: Frame, words = NOT_YET) {
  const box = f.getByRole('dialog', { name: 'Ask us' });
  await expect(box).toBeHidden();
  await f.getByRole('link', { name: 'Ask about a price' }).click();
  await expect(box).toBeVisible();
  await box.getByRole('button', { name: 'Send' }).click();
  await says(f, box.getByRole('button', { name: 'Send' }), words);
  await box.getByRole('button', { name: 'Close' }).click();
  await expect(box).toBeHidden();
  await expect(line(f, words)).toHaveCount(0);
}

test.beforeEach(async ({ page, baseURL }) => { await pinClock(page); await withTheAppsHeader(page, baseURL); });

for (const width of WIDTHS) test.describe(width === PHONE ? 'at a phone’s width' : 'at a computer’s width', () => {
  for (const [name, door] of [['the lasting private link', 't=0123456789abcdef0123'], ['the timed private link', 's=timed-token']]) {
    test(`${name}: nothing typed is lost or sent, and a link to a part of a page stays in the draft`, async ({ page, baseURL }) => {
      await at(page, width);
      await installApp(page, { api: {} });
      const asked = await privateLink(page, baseURL, door), f = page.mainFrame(), out = leaves(page, f), home = page.url();
      await pressWhatCannotWork(page, f, width);
      expect(page.url()).toBe(home);
      expect(out).toEqual([]);
      await pick(f, width, 'Prices');
      await expect(page.getByText('From $40 a visit.')).toBeVisible();
      await opensAt(page.locator('#prices'));
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(`/draft.html?${door}&page=%2Four-work%2F`);
      await pressTheBox(f);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      asked.length = 0;
      await pick(f, width, 'Prices');   // on the page it is on, it's a jump down it
      await opensAt(page.locator('#prices'));
      expect(asked).toEqual([]);
      await page.getByRole('link', { name: 'See the slides' }).click();
      await opensAt(page.locator('#slides h2'));
      expect(asked).toEqual(['/']);
    });
  }

  test('the app’s Preview: the same presses say why, and a link to a part of another page opens it there', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html#preview');
    let f = await frameOf(page, '#previewFrame');
    asked.length = 0;
    const out = leaves(page, f), home = page.url();
    await pressWhatCannotWork(page, f, width);
    expect(out).toEqual([]);
    await pick(f, width, 'Prices');
    await opensAt(page.frameLocator('#previewFrame').locator('#prices'));
    expect(asked).toEqual(['version=draft&motion=1 /our-work/']);   // as a visitor will see it, so with its motion (item 941)
    f = await frameOf(page, '#previewFrame');
    await pressTheBox(f);
    await f.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await pick(f, width, 'Prices');
    await opensAt(f.locator('#prices'));
    expect(asked).toEqual(['version=draft&motion=1 /our-work/']);   // the page it is on: it isn't asked for again
    await f.getByRole('link', { name: 'See the slides' }).click();
    await opensAt(page.frameLocator('#previewFrame').locator('#slides h2'));
    expect(asked).toEqual(['version=draft&motion=1 /our-work/', 'version=draft&motion=1 /']);
    expect(page.url()).toBe(home);
    if (width === PHONE) return;   // the pages by name are a computer's
    await page.locator('#pageWords').getByRole('button', { name: 'Our work' }).click();   // a page picked by name opens at its top
    await expect(page.frameLocator('#previewFrame').getByText('Gardens we planted.')).toBeVisible();
    expect(await (await frameOf(page, '#previewFrame')).evaluate(() => scrollY)).toBe(0);
  });

  test('the client portal, full screen: the same, and every page the draft has opens from its links', async ({ page }) => {
    await at(page, width);
    const asked = await portalDraft(page, {
      pages: [{ slug: '', title: 'Home' }, { slug: 'services', title: 'Services' }, { slug: 'about', title: 'About' }, { slug: 'faq', title: 'FAQ' }, { slug: 'updates', title: 'Updates' }, { slug: 'contact', title: 'Contact' }, { slug: 'our-work', title: 'Our work' }],
      also: '<p><a href="tel:8185550143">Call us</a> <a href="#dds-draft-page=%2Fupdates%2Fbefore-the-frost%2F">Before the frost</a> <a href="#dds-draft-page=%2Fshop%2F">Shop</a></p>',
      drawAs: { 'updates/before-the-frost': 'our-work' },
    });
    const FRAME = '#dfull iframe', full = page.locator('#dfull'), pressed = full.locator('button[aria-pressed="true"]');
    let f = await frameOf(page, FRAME);
    const out = leaves(page, f);
    await pressWhatCannotWork(page, f, width);
    await f.getByRole('link', { name: 'Call us' }).click();   // what leaves the draft: a phone, a map, another site
    await says(f, f.getByRole('link', { name: 'Call us' }));
    expect(out).toEqual([]);
    await pick(f, width, 'Contact');
    await expect(pressed).toHaveText('Contact');
    await expect(page.frameLocator(FRAME).getByRole('heading', { level: 1 })).toContainText('Contact');
    f = await frameOf(page, FRAME);
    await pick(f, width, 'Prices');
    await opensAt(page.frameLocator(FRAME).locator('#prices'));
    await expect(pressed).toHaveText('Our work');
    f = await frameOf(page, FRAME);
    await pressTheBox(f);
    await f.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await pick(f, width, 'Prices');
    await opensAt(f.locator('#prices'));
    expect(asked).toEqual(['', 'contact', 'our-work']);
    // an update has no button of its own: it opens, no other page's button is marked, and the frame says what it is
    await f.getByRole('link', { name: 'Before the frost' }).click();
    await expect.poll(() => asked.at(-1)).toBe('updates/before-the-frost');
    await expect(page.frameLocator(FRAME).getByText('Gardens we planted.')).toBeVisible();
    await expect(pressed).toHaveCount(0);
    await expect(page.locator(FRAME)).not.toHaveAttribute('title', /Home/);
    f = await frameOf(page, FRAME);
    await f.getByRole('link', { name: 'Shop' }).click();
    await expect(page.frameLocator(FRAME).getByText('That page isn’t in this draft.')).toBeVisible();
    await full.getByRole('button', { name: 'Home' }).click();
    await expect(page.frameLocator(FRAME).locator('#slides h2')).toBeVisible();
    // the buttons leave the draft itself most of the screen
    const [bar, whole] = await Promise.all([full.locator('.dfullbar').boundingBox(), full.boundingBox()]);
    expect(bar!.height).toBeLessThan(whole!.height * 0.2);
    await expect(full.getByRole('button', { name: 'Close' })).toBeInViewport();
  });
});

test('a site that has been live before: the line says it’s this change that waits', async ({ page, baseURL }) => {
  await at(page, COMPUTER);
  await installApp(page, { api: {} });
  await privateLink(page, baseURL, 's=timed-token', true);
  await pressWhatCannotWork(page, page.mainFrame(), COMPUTER, ONCE_LIVE);
});

test('the line goes by itself after a few seconds', async ({ page, baseURL }) => {
  await at(page, PHONE);
  await installApp(page, { api: {} });
  await privateLink(page, baseURL, 's=timed-token');
  const send = page.locator('#presence-form-ask').getByRole('button', { name: 'Send' });
  await send.click();
  await says(page.mainFrame(), send);
  await expect(line(page.mainFrame())).toHaveCount(0, { timeout: 12_000 });
});
