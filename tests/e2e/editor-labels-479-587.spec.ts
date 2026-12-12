import { test, expect, type Page, type Route } from '@playwright/test';
import { onAsk, touchScreen, pointAt } from './helpers/app';
import { mountCanvas, SECTIONS, PAGE_HTML } from './helpers/editor';

// ── Labels and words in the editor (builder items 479 and 587, full review of Nov 29 and full test of Nov 30 2026) ──
// 479 a page's status in the Pages card was cut to "Wor…": it is a coloured dot, its whole words on
//     hover and read out; opening Pages turned the top chip from "Live" to "Worth a look": it keeps
//     to where the page stands live; a section's name tag lost the end of its name mid-phrase: it is
//     cut at a word; the Looks hint lay over the page's own name: it sits in the Styles card.
// 587 Delete asked "Delete this how it works?"; the Forms card said "Forms on “~contact”". The change
//     list's "1 changed on your home page" is tests/presence/blocks_57_test.mjs's.
// Hermetic. Every project runs it; the Looks hint only on a computer, the one place the page shrinks.

const TREE = { data: { pages: [
  { key: 'home', label: 'Home', path: '/', status: 'needs_review', status_label: 'Worth a look', issue_count: 1, editor_link: '/presence.html#design', auto: false, sections: [] },
] } };
const withTree = (p: Page) => p.route('**/functions/v1/presence/content-tree**', (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TREE) }));
const LONG = 'About Review Test Bakery (test, safe to delete)';

test.describe('479: labels that are cut or covered', () => {
  test('a page’s status in the Pages card is a dot with its whole words, and the top chip stays put', async ({ page }) => {
    await mountCanvas(page, { beforeGoto: withTree });
    const top = page.locator('#dcPageCount');
    const before = await top.textContent();
    expect(before).toMatch(/^(Live|Not live yet|\d+ changes?)$/);
    await page.locator('#dcPageSwitch').click();   // opening Pages reads each page's check
    const row = page.locator('#pagesCard .pc-row', { hasText: 'Home' }).first();
    const chip = row.locator('.hb-chip');
    await expect(chip).toHaveClass(/\bpc-dot\b/);
    await expect(chip).toHaveAttribute('title', /^Worth a look: it can go live as it is/);
    await expect(chip.locator('.t')).toHaveText('Worth a look');   // read out, whole
    expect(await chip.locator('.t').evaluate((n) => n.getBoundingClientRect().width)).toBeLessThanOrEqual(1);   // not drawn: the dot says it
    const box = (await chip.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(24);
    await expect(top).toHaveText(before!);   // still where the page stands live, never "Worth a look"
    await expect(row.locator('.pp-name')).toHaveText('Home');
  });

  test('a section’s long name is cut at a word, before a bracket it can’t close', async ({ page }) => {
    const { frame } = await mountCanvas(page, { html: PAGE_HTML(SECTIONS.replace('>Your heading</h2>', '>' + LONG + '</h2>')) });
    const sec = frame.locator('#your-heading');
    if (touchScreen()) await pointAt(sec); else await sec.hover();
    const tag = frame.locator('#dds-dc-chip.on');
    await expect(tag).toBeVisible();
    await expect(tag).toContainText('About Review Test Bakery…');
    expect(await tag.textContent()).not.toMatch(/\(test, safe to\b(?! delete\))/);   // never "(test, safe to" with its end lost
  });

  test('the Looks hint sits in the Styles card, under its words, not over the page', async ({ page }) => {
    test.skip(touchScreen() || page.viewportSize()!.width <= 1180, 'the page shrinks for Looks on a wide computer only');
    await page.setViewportSize({ width: 1440, height: 900 });
    await mountCanvas(page);
    await page.evaluate(() => (window as unknown as { openSettingsPanel: (m: string) => void }).openSettingsPanel('styles'));
    await expect(page.locator('html')).toHaveClass(/dc-zoomout/);
    const note = page.locator('#settingsPanel #dcZoomNote');
    await expect(note).toBeVisible();
    await expect(note).toHaveText('The whole page · back to full size when you leave Looks');
    const n = (await note.boundingBox())!, card = (await page.locator('#settingsPanel').boundingBox())!, frame = (await page.locator('#designPreview').boundingBox())!;
    expect(n.x).toBeGreaterThanOrEqual(card.x);
    expect(n.x + n.width).toBeLessThanOrEqual(card.x + card.width);
    expect(n.x).toBeGreaterThanOrEqual(frame.x + frame.width / 2);   // clear of the shrunk page on the left
  });
});

test.describe('587: small editor words', () => {
  test('Delete names the section by its title, as written', async ({ page }) => {
    await mountCanvas(page);
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return false; });   // "Cancel": nothing is deleted
    await page.evaluate(() => (0, eval)('dcDelete(1)'));   // "Our story"
    await expect.poll(() => asked).toEqual(['Delete “Our story”? Your live site is unchanged until you publish.']);
  });

  test('a section with no title is named by its kind, in its own capitals', async ({ page }) => {
    await mountCanvas(page);
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return false; });
    await page.evaluate(() => (0, eval)('dcDelete(2)'));   // the call-to-action banner has no title
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/^Delete this [A-Z][^?]* section\? Your live site is unchanged until you publish\.$/);
    expect(asked[0]).not.toMatch(/this [a-z]/);
  });

  test('the Forms card names a built-in page by its own name', async ({ page }) => {
    await mountCanvas(page);
    await page.evaluate(() => (0, eval)('dcSwitchPage("~contact")'));
    await expect(page.locator('#dcPageName')).toHaveText('Contact');
    await expect(page.locator('#formsCard label').first()).toHaveText('Forms on “Contact”');
  });
});
