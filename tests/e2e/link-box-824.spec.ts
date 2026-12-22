import { test, expect, Page, Route } from '@playwright/test';
import { settled } from './helpers/app';
import { mountCanvas, selectInBody, lastPut, PAGE_HTML, SECTIONS } from './helpers/editor';

// Builder item 824 (live checks, Dec 21 2026): a link could be lost. In a Text section a word was
// picked, Link pressed, and a few seconds spent on the address. The box takes the focus, so the words
// just typed saved behind it, and the save drew the section's card again: the link went into the box
// of words that had just been replaced, nothing on the page held it, and the bar said "Everything saved".
const run = (page: Page, js: string) => page.evaluate(js);
const TEXT2 = '<section id="our-story" data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="1" class="block wrap block-richtext"><h2 data-dds-field="title">Our story, again</h2><div class="prose" data-dds-field="body" data-dds-md="1"><p>Hello <strong>world</strong></p>\n<ul><li>first</li><li>second</li></ul></div></section>';
type Put = { blocks?: Array<{ title?: string; body?: string }> };
const bodyOf = (p: unknown) => (p as Put | undefined)?.blocks?.[1]?.body;
const linkBox = (page: Page) => page.getByRole('dialog', { name: 'Add a link' });
const drawn = (page: Page, html: string) => page.route('**/functions/v1/presence/preview/section', (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { html } }) }));
// The words are typed into the panel's text box as a person does, then one word picked in it
async function typeAndPick(page: Page) {
  await run(page, 'eeEditBlock(1)');
  const ta = page.locator('#blocksCard textarea[data-k="body_md"]');
  await ta.click();
  await ta.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await ta.pressSequentially(' Read the guide');
  await ta.evaluate((el: HTMLTextAreaElement) => { el.dataset.old = '1'; const i = el.value.indexOf('guide'); el.setSelectionRange(i, i + 5); });
  return ta;
}

test.describe('824: a link lands on the words picked, whatever was drawn again behind its box', () => {
  test('the section’s card: a save lands while the box is open, and the link is on the page and saved', async ({ page }) => {
    const { puts } = await mountCanvas(page);
    await drawn(page, TEXT2);
    const ta = await typeAndPick(page);
    await page.locator('#blocksCard .rtbtn[aria-label="Add a link"]').click();
    await expect(linkBox(page)).toBeVisible();
    // the words typed save, and the save draws the card again, all behind the box
    await expect.poll(() => bodyOf(lastPut(puts))).toContain('Read the guide');
    await settled(page);
    await linkBox(page).getByRole('textbox').fill('example.com/guide');
    await linkBox(page).getByRole('button', { name: 'Add link' }).click();
    await expect(ta).toHaveValue(/Read the \[guide\]\(https:\/\/example\.com\/guide\)$/);
    await expect(ta).toBeFocused();
    await expect.poll(() => bodyOf(lastPut(puts))).toMatch(/Read the \[guide\]\(https:\/\/example\.com\/guide\)$/);
    await expect(page.locator('#dcWhisper')).toContainText('saved');
  });

  // builder item 850: "/book/" became "https:///book/", an address nothing opens, and a post dropped such a link
  test('850: an address like /book/ is a page of their own, saved as it was typed', async ({ page }) => {
    const { puts } = await mountCanvas(page);
    await drawn(page, TEXT2);
    const ta = await typeAndPick(page);
    await page.locator('#blocksCard .rtbtn[aria-label="Add a link"]').click();
    await linkBox(page).getByRole('textbox').fill('/book/');
    await linkBox(page).getByRole('button', { name: 'Add link' }).click();
    await expect(ta).toHaveValue(/Read the \[guide\]\(\/book\/\)$/);
    await expect.poll(() => bodyOf(lastPut(puts))).toMatch(/Read the \[guide\]\(\/book\/\)$/);
  });

  test('words that changed behind the box: the link isn’t added, and the bar isn’t left to say it was', async ({ page }) => {
    const { puts } = await mountCanvas(page);
    await drawn(page, TEXT2);
    const ta = await typeAndPick(page);
    await page.locator('#blocksCard .rtbtn[aria-label="Add a link"]').click();
    await expect(linkBox(page)).toBeVisible();
    await expect.poll(() => bodyOf(lastPut(puts))).toContain('Read the guide');
    await settled(page);
    // someone else's version comes in while the box is open
    await run(page, 'BLOCKS_WORK[1] = { ...BLOCKS_WORK[1], body: "All new words" }; renderBlocksCard()');
    const n = puts.length;
    await linkBox(page).getByRole('textbox').fill('example.com/guide');
    await linkBox(page).getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByText('That link wasn’t added')).toBeVisible();
    await settled(page);
    expect(puts.slice(n).some((p) => /example\.com/.test(String(bodyOf(p))))).toBe(false);
    await expect(ta).toHaveValue('All new words');
  });

  test('on the page: a section drawn again from its panel no longer ends the typing, and the link lands', async ({ page }) => {
    test.skip(page.viewportSize()!.width < 800, 'a phone’s panel covers the page, so the two are never open side by side');
    const { frame, puts } = await mountCanvas(page);
    let release = () => {}, asked = 0;
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/preview/section', async (r: Route) => { asked++; await held; await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { html: TEXT2 } }) }); });
    await run(page, 'eeEditBlock(1)');
    const title = page.locator('#blocksCard input').first();
    await title.fill('Our story, again');   // the panel asks for the section to be drawn as it's typed
    await expect.poll(() => asked).toBe(1);
    const body = frame.locator('[data-dds-field="body"]');
    await body.locator('strong').dblclick();
    await expect(body).toHaveAttribute('contenteditable', 'true');
    await selectInBody(frame, 'first');
    await frame.locator('#dds-ipe-bar').getByRole('button', { name: 'Add a link' }).click();
    await expect(linkBox(page)).toBeVisible();
    release();                              // …and the drawing lands while the box is open
    await settled(page);
    await linkBox(page).getByRole('textbox').fill('https://example.com/first');
    await linkBox(page).getByRole('button', { name: 'Add link' }).click();
    await expect(body.locator('a[href="https://example.com/first"]')).toHaveText('first');
    await body.press('Escape');
    await expect.poll(() => bodyOf(lastPut(puts))).toContain('- [first](https://example.com/first)');
  });

  test('on the page: the whole page drawn again behind the box keeps the link', async ({ page }) => {
    const { frame, puts } = await mountCanvas(page);
    const body = frame.locator('[data-dds-field="body"]');
    await body.locator('strong').dblclick();
    await expect(body).toHaveAttribute('contenteditable', 'true');
    await selectInBody(frame, 'second');
    await frame.locator('#dds-ipe-bar').getByRole('button', { name: 'Add a link' }).click();
    await expect(linkBox(page)).toBeVisible();
    // a drawing already on its way when the words were opened arrives now
    await page.evaluate((html) => { (document.getElementById('designPreview') as HTMLIFrameElement).srcdoc = (window as unknown as { frameWall: (h: string) => string }).frameWall(html); }, PAGE_HTML(SECTIONS));
    await expect(body).not.toHaveAttribute('contenteditable', 'true');
    await settled(page);
    await linkBox(page).getByRole('textbox').fill('https://example.com/second');
    await linkBox(page).getByRole('button', { name: 'Add link' }).click();
    await expect.poll(() => bodyOf(lastPut(puts))).toContain('- [second](https://example.com/second)');
    expect(bodyOf(lastPut(puts))).toContain('Hello **world**');
  });
});
