import { test, expect, Page, Route } from '@playwright/test';
import { API, BLOCKS, META, PAGE_HTML, SECTIONS, editHome, lastPut, mountCanvas, typeOver, undo } from './helpers/editor';
import { touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Undo and Versions (builder list items 443 and 456, full review of Nov 29 2026) ──
// 443 one Undo took a whole section away with six edits in it and said only "Undone". Now the
//     words typed and each press on the text bar are steps of their own, and Undo names each.
//     After "Load the latest", Undo starts again: no older copy of a page goes back over
//     someone else's newer change.
// 456 the editor's Versions card called every past version "Live now"; versions were named by
//     counts. Now one is "Live now", the others "Was live", each named by its biggest change.
// Hermetic: the pretend server answers every save.

const toastSaid = (page: Page, text: string) => expect(page.locator('.dds-toast, #toast').filter({ hasText: text }).first()).toBeVisible();
type Blk = { title?: string; body?: string; style?: Record<string, string> };
const first = (puts: Array<Record<string, unknown>>) => (lastPut(puts) as { blocks?: Blk[] } | undefined)?.blocks?.[0];
const second = (puts: Array<Record<string, unknown>>) => (lastPut(puts) as { blocks?: Blk[] } | undefined)?.blocks?.[1];
const press = (frame: ReturnType<Page['frameLocator']>, label: string | RegExp) => frame.locator('#dds-ipe-bar.on button', { hasText: label }).first().dispatchEvent('mousedown');

test.describe('443: a step for each change, each named', () => {
  test.beforeEach(() => { test.skip(touchScreen(), 'the computer’s path: the bar is the same on a tablet'); });

  test('the words typed, Centre and a colour are three steps: Undo takes them back one at a time and says which', async ({ page }) => {
    const { frame, puts } = await mountCanvas(page);
    const h2 = frame.locator('#your-heading h2');
    await typeOver(page, h2, 'Fresh bread');
    await press(frame, 'Centre');
    await press(frame, 'Colour');
    await frame.locator('#dds-ipe-bar .ipe-sw:not(.ipe-none)').first().dispatchEvent('mousedown');
    await page.keyboard.press('Escape');
    await expect.poll(() => first(puts)?.style?.text_color).toBeTruthy();
    expect(first(puts)?.title).toBe('Fresh bread');
    expect(first(puts)?.style?.align).toBe('center');
    const n = puts.length;
    await undo(page);
    await toastSaid(page, 'Undone: the colour of the words in “Fresh bread”.');
    await expect.poll(() => puts.length).toBe(n + 1);
    expect(first(puts)).toMatchObject({ title: 'Fresh bread', style: { align: 'center' } });
    expect(first(puts)?.style?.text_color).toBeUndefined();
    await undo(page);
    await toastSaid(page, 'Undone: the line-up of “Fresh bread”.');
    await expect.poll(() => puts.length).toBe(n + 2);
    expect(first(puts)?.title).toBe('Fresh bread');
    expect(first(puts)?.style).toBeUndefined();
    await undo(page);
    await toastSaid(page, 'Undone: your words in “Your heading”.');
    await expect.poll(() => puts.length).toBe(n + 3);
    expect(first(puts)?.title).toBe(BLOCKS[0].title);   // and the section is still there
    expect((lastPut(puts) as { blocks?: Blk[] }).blocks?.length).toBe(BLOCKS.length);
    // Redo says it too, and brings the words back
    await page.evaluate(() => (window as unknown as { dcRedo: () => void }).dcRedo());
    await toastSaid(page, 'Redone: your words in “Your heading”.');
    await expect.poll(() => first(puts)?.title).toBe('Fresh bread');
  });

  test('a list made with the bar is its own step: the first Undo takes back the list, the next the words', async ({ page }) => {
    // one plain paragraph, so the words typed and the list are all there is to see
    const blocks = [BLOCKS[0], { type: 'richtext', title: 'Our story', body: 'Fresh bread' }, BLOCKS[2], BLOCKS[3]];
    const html = PAGE_HTML(SECTIONS.replace(/<div class="prose" data-dds-field="body" data-dds-md="1">[\s\S]*?<\/div><\/section>/, '<div class="prose" data-dds-field="body" data-dds-md="1"><p>Fresh bread</p></div></section>'));
    const { frame, puts } = await mountCanvas(page, { settings: { blocks, section_meta: META }, html });
    const p = frame.locator('#our-story .prose p').first();
    await expect(p).toHaveText('Fresh bread');
    await p.dblclick();
    await expect(frame.locator('#dds-ipe-bar.on')).toBeVisible();
    await page.keyboard.press('End');
    await page.keyboard.type(' every morning.');
    await press(frame, /^List$/);
    await page.keyboard.press('Control+Enter');
    await expect.poll(() => second(puts)?.body).toBe('- Fresh bread every morning.');
    const n = puts.length;
    await undo(page);
    await toastSaid(page, 'Undone: the list in “Our story”.');
    await expect.poll(() => puts.length).toBe(n + 1);
    expect(second(puts)?.body).toBe('Fresh bread every morning.');
    await undo(page);
    await toastSaid(page, 'Undone: your words in “Our story”.');
    await expect.poll(() => puts.length).toBe(n + 2);
    expect(second(puts)?.body).toBe('Fresh bread');
  });

  test('a section added is a step named by what it is', async ({ page }) => {
    const { puts } = await mountCanvas(page);
    await page.evaluate(() => (0, eval)('dcAddAt("cta", 0)'));
    await expect.poll(() => (lastPut(puts) as { blocks?: unknown[] } | undefined)?.blocks?.length).toBe(BLOCKS.length + 1);
    await undo(page);
    await toastSaid(page, 'Undone: adding');
    await expect.poll(() => (lastPut(puts) as { blocks?: unknown[] }).blocks?.length).toBe(BLOCKS.length);
  });

  test('after Load the latest, Undo starts again: nothing older goes back over someone else’s change', async ({ page }) => {
    let saves = 0;
    const { frame, puts } = await mountCanvas(page, { beforeGoto: (p) => p.route('**/functions/v1/presence/settings**', (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      saves++;
      if (saves === 2) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'stale_draft', current_hash: 'theirs', last_change: { summary: 'Edited the page sections', actor_kind: 'staff', at: '2026-11-29T10:00:00Z' } }) });
      return route.fallback();
    }) });
    await editHome(page, frame, 'My first words');
    await expect.poll(() => puts.length).toBe(1);   // a step that Undo could take back
    await expect(page.locator('#btnUndo')).toBeEnabled();
    await editHome(page, frame, 'Words someone else beat');
    const load = page.locator('.dds-toast').getByRole('button', { name: 'Load the latest' });
    await expect(load).toBeVisible();
    await load.click();
    await toastSaid(page, 'Undo starts again from here.');
    await expect(page.locator('#btnUndo')).toBeDisabled();
    await undo(page);
    await toastSaid(page, 'Nothing to undo');
    expect(puts.length).toBe(1);   // no older copy was saved over the latest
  });
});

test.describe('456: the editor’s Versions card', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test.beforeEach(async ({ page }) => { await pinClock(page); });
  const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  // as production keeps them: every publish that went live stays "live"; the old ones were named by counts
  const PUBS = [
    { id: 'pub-new', at: '2026-11-20T18:00:00Z', status: 'live', summary: 'Changed the opening hours, and more' },
    { id: 'pub-mid', at: '2026-11-16T17:00:00Z', status: 'live', summary: '1 site change, 31 settings changes, 1 restore change, 5 business details changes' },
    { id: 'pub-old', at: '2026-11-12T17:00:00Z', status: 'live', summary: '2 FAQs changes' },
  ];

  test('only the newest says Live now, the others Was live, and each is named in words', async ({ page }) => {
    await mountCanvas(page, { beforeGoto: async (p) => {
      // past versions on the canvas are the studio's (site-home.spec: a client's dock has Notes only)
      await p.route('**/functions/v1/presence/portal/context', (r) => json(r, { data: { ...(API['/portal/context'] as { data: Record<string, unknown> }).data, is_agency: true } }));
      await p.route('**/functions/v1/presence/publishes/checkpoints', (r) => json(r, { data: [] }));
      await p.route('**/functions/v1/presence/publishes', (r) => json(r, { data: PUBS }));
    } });
    if (page.viewportSize()!.width <= 720) await page.locator('#dkMore').click();
    await page.locator('#dcModeSeg [data-dcmode="timewarp"]').click();
    const chips = page.locator('#dcTwList .dc-tw-v');
    await expect(chips).toHaveCount(3);
    await expect(chips.nth(0).locator('small').first()).toHaveText('Live now');
    await expect(chips.nth(1).locator('small').first()).toHaveText('Was live');
    await expect(chips.nth(2).locator('small').first()).toHaveText('Was live');
    await expect(page.locator('#dcTwList')).toContainText('Live now', { useInnerText: true });
    expect(await page.locator('#dcTwList .dc-tw-v', { hasText: 'Live now' }).count()).toBe(1);
    await expect(chips.nth(0).locator('.dc-tw-says')).toHaveText('Changed the opening hours, and more');
    await expect(chips.nth(1).locator('.dc-tw-says')).toHaveText('Changed your pages and sections, and more');   // was "31 settings changes"
    await expect(chips.nth(2).locator('.dc-tw-says')).toHaveText('Changed your questions');
    await expect(page.locator('#dcTwList')).not.toContainText(/\d+ \w+ changes?/);
  });
});
