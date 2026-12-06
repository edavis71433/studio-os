import { test, expect, Page, Route, Locator } from '@playwright/test';
import { settled, touchScreen } from './helpers/app';
import { PAGE_HTML, SECTIONS, mountCanvas } from './helpers/editor';

// ── Builder item 627, from the phone live check of Dec 6 2026 ──
// On an iPhone, ✓ on a Good to know answer holding a phone number saved it with nothing typed, and
// Publish counted one more change. Safari turns a phone number into a link of its own inside the
// page (an <a href="tel:…" x-apple-data-detectors>), and an answer, which is Markdown, compared its
// words with that link against its plain words, so they never matched. Now:
//  · an answer compares with its words as read when the typing started, as section words do, so ✓
//    with nothing typed saves nothing, whatever links it holds;
//  · a link Safari made on its own isn't the owner's: words typed around it save without it;
//  · the pages the editor draws ask Safari not to make such links at all.
// Playwright's WebKit makes no links of its own, so these pages carry the link as Safari leaves it.
// The made-up business is invented.

const SAFARI_LINK = '<a href="tel:8185550147" x-apple-data-detectors="true" x-apple-data-detectors-type="telephone" x-apple-data-detectors-result="0">(818) 555-0147</a>';
const ANSWER = 'We serve Burbank, CA. If you are unsure whether we cover your street, call us at (818) 555-0147.';
const OWN_LINK_ANSWER = 'See [the map of where we go](https://maps.example.com/greenway).';
const faqPage = (answerHtml: string) => PAGE_HTML(SECTIONS + '<section class="block alt" data-dds-core="faqs"><div class="wrap"><h2>Good to know</h2><dl class="faq">'
  + '<dt data-pr="faq" data-pr-id="f1">What areas do you serve?</dt><dd class="prose"><p>' + answerHtml + '</p></dd></dl></div></section>');

// Mounts the canvas with one answer and records every save of it.
async function mount(page: Page, answerHtml: string, answer: string) {
  const saves: Array<Record<string, unknown>> = [];
  const row = { id: 'f1', question: 'What areas do you serve?', answer, is_visible: true, sort_order: 0 };
  const { frame } = await mountCanvas(page, { html: faqPage(answerHtml), beforeGoto: async (p) => {
    await p.route('**/functions/v1/presence/faqs**', (route: Route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [row] }) }) : route.fallback());
    await p.route('**/functions/v1/presence/faqs/f1', (route: Route) => {
      saves.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...row, ...route.request().postDataJSON() } }) });
    });
  } });
  const dd = frame.locator('dt[data-pr="faq"] + dd');
  await expect(dd).toContainText('(818) 555-0147');
  return { frame, dd, saves };
}
const typing = (dd: Locator) => expect(dd).toHaveAttribute('contenteditable', /true|plaintext-only/);
// ✓ on an iPhone's keyboard lets go of the words: the same as the words losing focus
const check = async (dd: Locator) => { await dd.evaluate((el) => (el as HTMLElement).blur()); await expect(dd).not.toHaveAttribute('contenteditable', /true|plaintext-only/); };
const computerOnly = () => test.skip(touchScreen(), 'the computer’s path; the phone’s is its own test');

test.describe('627: an answer saves nothing that wasn’t typed', () => {
  test('an answer holding Safari’s phone link: ✓ with nothing typed saves nothing', async ({ page }) => {
    computerOnly();
    const { dd, saves } = await mount(page, ANSWER.replace('(818) 555-0147', SAFARI_LINK), ANSWER);
    await dd.dblclick();
    await typing(dd);
    await check(dd);
    await settled(page);
    expect(saves).toEqual([]);
    await expect(page.locator('#topWhisper')).not.toHaveText(/Saved/);
  });

  test('an answer holding the owner’s own link: ✓ with nothing typed saves nothing', async ({ page }) => {
    computerOnly();
    const { dd, saves } = await mount(page, 'See <a href="https://maps.example.com/greenway">the map of where we go</a>. Or call (818) 555-0147.', OWN_LINK_ANSWER + ' Or call (818) 555-0147.');
    await dd.dblclick();
    await typing(dd);
    await check(dd);
    await settled(page);
    expect(saves).toEqual([]);
  });

  test('words typed beside Safari’s phone link save without the link', async ({ page }) => {
    computerOnly();
    const { dd, saves } = await mount(page, ANSWER.replace('(818) 555-0147', SAFARI_LINK), ANSWER);
    await dd.dblclick();
    await typing(dd);
    await page.keyboard.press('End');
    await page.keyboard.type(' Text us any time.');
    await page.keyboard.press('Control+Enter');   // an answer takes paragraphs; Ctrl+Enter saves it
    await expect.poll(() => saves).toEqual([{ answer: ANSWER + ' Text us any time.' }]);
  });

  test('the pages the editor draws ask Safari not to turn phone numbers into links', async ({ page }) => {
    const { frame } = await mount(page, ANSWER, ANSWER);
    await expect(frame.locator('meta[name="format-detection"]')).toHaveAttribute('content', /telephone=no/);
  });

  test('@touch a tap, then a second tap to type, then ✓: nothing saved', async ({ page }) => {
    test.skip(!touchScreen(), 'a touch screen');
    const { frame, dd, saves } = await mount(page, ANSWER.replace('(818) 555-0147', SAFARI_LINK), ANSWER);
    await dd.evaluate((el) => { const win = el.ownerDocument.defaultView!; const r = el.getBoundingClientRect(); win.scrollBy(0, r.top - 120); });
    await dd.tap();
    await expect(frame.locator('#dds-dc-bar.on')).toBeVisible();
    await dd.dispatchEvent('dblclick');   // a quick second tap arrives as a double-click on an iPhone
    await typing(dd);
    await check(dd);
    await settled(page);
    expect(saves).toEqual([]);
  });
});
