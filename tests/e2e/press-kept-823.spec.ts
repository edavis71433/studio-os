import { test, expect, type Page } from '@playwright/test';
import { answerAsks } from './helpers/app';
import { mountCanvas, mountPages, selectInBody, openPages, pill, PAGED, CONTACT, BLOCKS } from './helpers/editor';

// Builder item 823: a press on the editor could do nothing. Safari sends no click when what was pressed is drawn
// again, or only has its words written again, before the press ends; every browser sends none when the button itself
// is replaced. Two tests failed now and then on GitHub's phone that way (g13-editor-undo, g13-editor-editing), and so
// did a person's tap: the page switcher while a save's news came in, a page's ⋯ while the list filled in, and Bold
// just after picking words. A redraw waits now for the press to end. Each test here redraws during one press.
const call = (page: Page, fn: string) => page.evaluate((f) => { (0, eval)(f); }, fn);
/** Press down on the middle of a control, do something, let go. */
async function pressAcross(page: Page, sel: ReturnType<Page['locator']>, during: () => Promise<unknown>) {
  await sel.hover(); await page.mouse.down(); await during(); await page.mouse.up();
}

test.describe('a press is kept while the editor redraws under it (builder item 823)', () => {
  test('the page switcher opens the Pages card though its name is written again during the press', async ({ page }) => {
    await mountPages(page);
    await expect(page.locator('#dcPageName')).toHaveText('Home');
    await pressAcross(page, page.locator('#dcPageSwitch'), () => call(page, 'dcSyncPageSwitch()'));
    await expect(page.locator('#dcPageSwitch')).toHaveAttribute('aria-expanded', 'true');
  });

  test('…and when the news it brings changes what the switcher says', async ({ page }) => {
    await mountPages(page);
    const chip = page.locator('#dcPageCount');
    await expect(chip).toHaveText('Not live yet');
    await pressAcross(page, page.locator('#dcPageSwitch'), () => call(page, 'S.changes = { changes: [{ section: "blocks", sentence: "You changed a section on your home page." }], first_publish: false }; S.live = { published: true, is_live: true }; dcSyncPageSwitch()'));
    await expect(page.locator('#dcPageSwitch')).toHaveAttribute('aria-expanded', 'true');
    await expect(chip).toHaveText('1 change');   // the news still arrives, once the press is over
  });

  test('a page’s ⋯ opens its menu though the list is drawn again during the press', async ({ page }) => {
    await mountPages(page, '', [...PAGED.pages, CONTACT]);
    await answerAsks(page);
    await openPages(page);
    await pressAcross(page, pill(page, 'Contact').locator('.pp-menu'), () => call(page, 'renderPagesList()'));
    await expect(page.locator('.pp-pop-item', { hasText: 'Delete page' })).toBeVisible();
  });

  test('the list still draws again once the press is over, and at once with no press', async ({ page }) => {
    await mountPages(page, '', [...PAGED.pages, CONTACT]);
    await openPages(page);
    const mark = () => page.evaluate(() => { document.querySelector('#pcMenu .pc-row')!.setAttribute('data-e2e-old', ''); });
    const old = page.locator('#pcMenu .pc-row[data-e2e-old]');
    await mark();
    await pressAcross(page, page.locator('#pagesSub'), () => call(page, 'renderPagesList()'));
    await expect(old).toHaveCount(0);
    await mark();
    await call(page, 'renderPagesList()');
    expect(await old.count()).toBe(0);
  });

  test('Bold is kept when the text bar redraws for the words just picked', async ({ page }) => {
    const { frame, puts } = await mountCanvas(page);
    const prose = frame.locator('[data-dds-field="body"]');
    await prose.dblclick();
    await expect(prose).toHaveAttribute('contenteditable', 'true');
    await selectInBody(frame, 'Hello');
    await frame.locator('#dds-ipe-bar button[aria-label="Bold"]').click({ delay: 250 });   // the bar redraws 120 ms after words are picked
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => puts.length, { timeout: 6000 }).toBe(1);
    expect((puts[0].blocks as typeof BLOCKS)[1].body).toBe('**Hello** **world**\n\n- first\n- second');
  });
});
