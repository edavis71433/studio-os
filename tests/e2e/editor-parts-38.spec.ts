import { test, expect, Page, Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { API, PAGE_HTML, SECTIONS, SETTINGS } from './helpers/editor';

// ── Builder item 38: the editor in parts ─────────────────────────────────────
// presence-core.js loads with the page; presence-edit.js (Edit mode) loads the first time Edit
// mode is wanted, or once the page has settled. These hold the part back, or refuse it, to show
// the page doesn't depend on it before then, and that Edit mode waits for it.
const PART = /\/presence-edit\.js(\?|$)/;
// builder item 979: what the Pages card's lower rows open is a part of its own, which that card brings
const PAGES_PART = /\/presence-pages\.js(\?|$)/;
// builder item 1171: and so are the three questions of the search setup sheet, which its button brings
const SETUP_PART = /\/presence-search-setup\.js(\?|$)/;

/** Hold Edit mode's part (or another) until release(); `refuse` answers it with a failure instead. */
async function holdPart(page: Page, how: { refuse?: boolean; part?: RegExp } = {}) {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let asked = 0;
  const state = { refuse: !!how.refuse, hold: !how.refuse };
  await page.route(how.part || PART, async (route: Route) => {
    asked++;
    if (state.refuse) return route.abort('failed');
    if (state.hold) await held;
    return route.fallback();
  });
  return { release, asked: () => asked, allow: () => { state.refuse = false; } };
}
const partIn = (page: Page) => page.evaluate(() => !!((window as unknown as { __ddsParts?: Record<string, boolean> }).__ddsParts || {}).edit);

/** `held`: Edit mode's part, when a test holds it back. Then not until "load": the page asks for the part last of all, once its own
 *  reads are in, which can be before "load", and "load" waits for every script that was asked for, so it would never come. */
async function openEditor(page: Page, hash = '', held?: { asked: () => number }) {
  await installApp(page, { api: { ...API, '/settings': { data: SETTINGS }, 'PUT /identity': (sent: Record<string, unknown>) => ({ data: sent }) } });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML(SECTIONS) }));
  await page.goto('/presence.html' + hash, held ? { waitUntil: 'commit' } : {});
  if (held) await expect.poll(() => held.asked(), { message: 'the page has started, and asks for the part' }).toBeGreaterThan(0);
}

test.describe('the editor in parts (item 38)', () => {
  test('the Overview opens and works while Edit mode’s part is still on its way', async ({ page }) => {
    const part = await holdPart(page);
    const asked: string[] = [];
    page.on('request', (r) => { if (r.url().startsWith(new URL(page.url() === 'about:blank' ? 'http://x' : page.url()).origin) || /\/presence[.-]/.test(r.url())) asked.push(new URL(r.url()).pathname); });
    try {
      await openEditor(page, '', part);
      await expect(page.locator('#ssStatus')).not.toBeEmpty();
      // the page brings its styles and its core, and nothing else of the editor's, with it
      expect(asked).toEqual(expect.arrayContaining(['/presence.html', '/presence.css', '/presence-core.js']));
      await expect(page.frameLocator('#siteFrame').locator('section').first()).toBeVisible();
      await expect.poll(() => part.asked(), { message: 'the part is asked for once the page has settled' }).toBeGreaterThan(0);
      expect(await partIn(page)).toBe(false);
      // the tabs work without it
      await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('business'));
      await expect(page.locator('#f-business_name')).toBeVisible();
    } finally { part.release(); }
    await expect.poll(() => partIn(page)).toBe(true);
  });

  test('Edit site waits for its part, then draws the canvas', async ({ page }) => {
    const part = await holdPart(page);
    try {
      await openEditor(page, '', part);
      await expect(page.locator('#ssStatus')).not.toBeEmpty();
      await page.locator('#btnEditSite').click();
      await expect(page.locator('html')).toHaveClass(/dc-edit/);
      expect(await partIn(page)).toBe(false);
      await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toHaveCount(0);
    } finally { part.release(); }
    await expect(page.frameLocator('#designPreview').locator('#main > section').first()).toBeVisible();
    await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
    await expect(page.locator('#btnPublish')).toHaveText(/Publish/);
  });

  test('a part that doesn’t load says so, and the next try loads it', async ({ page }) => {
    const part = await holdPart(page, { refuse: true });
    await openEditor(page);
    await expect(page.locator('#ssStatus')).not.toBeEmpty();
    await page.locator('#btnEditSite').click();
    await expect(page.locator('.dds-toast, [role="status"], [role="alert"]').filter({ hasText: 'didn’t load' }).first()).toBeVisible();
    expect(await partIn(page)).toBe(false);
    part.allow();
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('design'));
    await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
    expect(await partIn(page)).toBe(true);
  });

  test('closing the tab during an unsaved hours change warns before Edit mode’s part is in', async ({ page }) => {
    // the warning covers the whole editor's unsaved changes, not only Edit mode's (found on the phone in CI)
    const part = await holdPart(page);
    try {
      await openEditor(page, '#business', part);
      await page.locator('#hoursGrid input[type=checkbox]').first().click();
      const warned = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      expect(warned).toBe(true);
      expect(await partIn(page)).toBe(false);
    } finally { part.release(); }
  });

  test('Undo works on the Business tab before Edit mode’s part is in', async ({ page }) => {
    const part = await holdPart(page);
    const saves: Array<Record<string, unknown>> = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && /\/functions\/v1\/presence\/identity$/.test(r.url())) saves.push(r.postDataJSON()); });
    try {
      await openEditor(page, '#business', part);
      const name = page.locator('#f-business_name');
      await expect(name).toHaveValue('Marlow’s Kitchen');
      await name.fill('Marlow’s Kitchen and Bar');
      await name.blur();
      await expect.poll(() => saves.length, { timeout: 6000 }).toBe(1);
      expect(saves[0].business_name).toBe('Marlow’s Kitchen and Bar');
      await settled(page, { requests: false });
      await page.keyboard.press('ControlOrMeta+z');   // the bar's keys: one undo history for the whole editor
      await expect(name).toHaveValue('Marlow’s Kitchen');
      await expect.poll(() => saves.length, { timeout: 6000 }).toBe(2);
      expect(saves[1].business_name).toBe('Marlow’s Kitchen');
      expect(await partIn(page)).toBe(false);
    } finally { part.release(); }
  });

  // builder item 979: Edit mode carried what the Pages card's lower rows open, and few visits open one
  const card = (page: Page) => page.locator('#pagesCard');
  async function openPages(page: Page) {
    await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });   // the one-time tip can sit over the card's last rows
    await openEditor(page, '#design');
    await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  }
  test('the Pages card brings its boxes with it, and a row pressed before they are in opens once', async ({ page }) => {
    const part = await holdPart(page, { part: PAGES_PART });
    try {
      await openPages(page);
      await settled(page, { requests: false });
      expect(part.asked(), 'Edit mode doesn’t ask for them').toBe(0);
      await page.locator('#dcPageSwitch').click();
      await expect(card(page)).toHaveClass(/\bon\b/);
      await expect.poll(() => part.asked()).toBe(1);
      await card(page).locator('#pcEvery').click(); await card(page).locator('#pcEvery').click();
      await expect(card(page).locator('#pcList')).toBeVisible();   // the card stays as it is meanwhile
    } finally { part.release(); }
    const box = card(page).locator('#pcEveryPane');
    await expect(box.getByRole('heading', { name: 'On every page' })).toBeVisible();
    await expect(box.locator('#pcEveryAnn')).toHaveCount(1);
    await box.locator('#pcEveryHF').getByRole('button', { name: 'Open' }).click();
    await expect(card(page).locator('#pcHeadFootPane')).toBeVisible();
    await page.locator('#pcBack').click();
    await expect(card(page).locator('#pcList')).toBeVisible();
    await card(page).locator('#btnPageInfo').click();   // the Page menu is one of them, and the same button puts it away
    await expect(page.locator('#pageInfoMenu')).toBeVisible();
    const slidesUp = await page.locator('#pageInfoMenu').evaluate((m) => m.classList.contains('sheet'));   // on a phone, over that button: there a tap above it does
    if (slidesUp) await page.mouse.click(await page.evaluate(() => innerWidth / 2), await page.locator('#pageInfoMenu').evaluate((m) => m.getBoundingClientRect().top / 2));
    else await card(page).locator('#btnPageInfo').click();
    await expect(page.locator('#pageInfoMenu')).toHaveCount(0);
    expect(part.asked()).toBe(1);
  });

  test('boxes that don’t load say so, and the next press opens one', async ({ page }) => {
    const part = await holdPart(page, { part: PAGES_PART, refuse: true });
    await openPages(page);
    await page.locator('#dcPageSwitch').click();
    await expect.poll(() => part.asked()).toBe(1);
    await expect(card(page)).toHaveClass(/\bon\b/);
    await card(page).locator('#pcNotFound').click();
    await expect(page.locator('.dds-toast, [role="status"], [role="alert"]').filter({ hasText: 'didn’t load' }).first()).toBeVisible();
    await expect(card(page).locator('#pcList')).toBeVisible();
    part.allow();
    await card(page).locator('#pcNotFound').click();
    await expect(card(page).locator('#pcNotFoundPane')).toBeVisible();
  });

  test('the search setup sheet comes with the first press: two presses on a slow line ask once and open it once', async ({ page }) => {
    const part = await holdPart(page, { part: SETUP_PART });
    await openEditor(page, '#search');
    const button = page.locator('#btnSeoSetup'), sheet = page.locator('#seoSetup');
    await expect(button).toBeVisible();
    expect(part.asked(), 'the page itself doesn’t ask for it').toBe(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await button.click();
    await expect(sheet).toBeHidden();
    part.release();
    await expect(sheet).toBeVisible();
    await expect(page.locator('#sw-name')).toBeFocused();
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    expect(part.asked()).toBe(1);
  });

  test('a search setup sheet that can’t come says so in a sentence, and the next press opens it', async ({ page }) => {
    const part = await holdPart(page, { part: SETUP_PART, refuse: true });
    await openEditor(page, '#search');
    await page.locator('#btnSeoSetup').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Part of the editor didn’t load. Check your connection and try again, or refresh the page.' })).toBeVisible();
    await expect(page.locator('#seoSetup')).toBeHidden();
    part.allow();
    await page.locator('#btnSeoSetup').click();
    await expect(page.locator('#seoSetup')).toBeVisible();
    expect(part.asked()).toBe(2);
  });
});
