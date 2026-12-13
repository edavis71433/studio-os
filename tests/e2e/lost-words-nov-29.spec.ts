import { test, expect, Page, Route } from '@playwright/test';
import { installApp, settled, pressButton, touchScreen } from './helpers/app';
import { API, BLOCKS, META, SECTIONS, PAGE_HTML, editHome, homeLine, mountCanvas, markCanvas, canvasReplaced } from './helpers/editor';
import { pinClock } from './helpers/clock';

// ── No lost words (builder list items 442, 445 and 466, full review of Nov 29 2026) ──
// 442 a save that fails keeps what was typed: a question typed on the page stays there, marked
//     not saved, through a redraw; every kind of save (the hours, a special date, a switch, a
//     card's words) sends itself again from "Not saved · Try again"; the bar says "Not saved"
//     when nothing is left to send, never "Saving…" for good; the close-tab warning counts them;
//     Escape saves a card's words before it closes it.
// 445 the publish review stops when a change hasn't saved, and says so; a save stopped at the
//     time limit that landed after all doesn't make the next save read as someone else's change.
// 466 in a locked section the item cards don't drag and "Type them as lines" can't change the list.
// Hermetic: the pretend server answers every save, and fails the ones a test says.

const run = (page: Page, code: string) => page.evaluate((c) => (0, eval)(c), code);
const bar = (page: Page) => page.locator('#dcWhisper');
const top = (page: Page) => page.locator('#topWhisper');
const fails = (route: Route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'down', message: 'The database blinked.' }) });
const closeTabAsks = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const computerOnly = () => test.skip(touchScreen(), 'the computer’s path: a finger types on the page the same way');

const FAQ_HTML = PAGE_HTML('<section class="block wrap"><h1>Frequently asked questions</h1><dl class="faq"><dt data-pr="faq" data-pr-id="f1">Do you deliver?</dt><dd class="prose"><p>Yes, nearby.</p></dd></dl></section>');
const FAQS = [{ id: 'f1', question: 'Do you deliver?', answer: 'Yes, nearby.', is_visible: true, sort_order: 0 }];

test.describe('442: a save that fails keeps what was typed', () => {
  test('a question typed on the page whose save fails stays there, marked not saved, through a redraw; Try again sends it', async ({ page }) => {
    computerOnly();
    let fail = true;
    const patches: Array<Record<string, unknown>> = [];
    const { frame } = await mountCanvas(page, { beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/faqs**', (route: Route) => route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: FAQS }) }) : route.fallback());
      await p.route('**/functions/v1/presence/faqs/f1', (route: Route) => {
        if (fail) { fail = false; return fails(route); }
        patches.push(route.request().postDataJSON());
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...FAQS[0], ...route.request().postDataJSON() } }) });
      });
      await p.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: new URL(route.request().url()).searchParams.get('page') === '/faq/' ? FAQ_HTML : PAGE_HTML(SECTIONS) }));
    } });
    await run(page, 'dcSwitchPage("~faq")');
    await expect(page.locator('#dcPageName')).toHaveText('FAQ');
    const dt = frame.locator('dt[data-pr="faq"]');
    await expect(dt).toHaveText('Do you deliver?');
    await dt.dblclick();
    await expect(dt).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.press('End');
    await page.keyboard.type(' Anywhere in town?');
    await page.keyboard.press('Enter');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    // the typed words stay on the page, marked, where they used to go back to the old ones
    await expect(dt).toHaveText('Do you deliver? Anywhere in town?');
    await expect(dt).toHaveClass(/dds-unsaved/);
    expect(await closeTabAsks(page)).toBe(true);
    // a redraw of the page draws what's saved, and the words still waiting go back over it
    await markCanvas(frame);
    await run(page, 'refreshDesignPreview()');
    await canvasReplaced(frame);
    await expect(frame.locator('dt[data-pr="faq"]')).toHaveText('Do you deliver? Anywhere in town?');
    await expect(frame.locator('dt[data-pr="faq"]')).toHaveClass(/dds-unsaved/);
    await bar(page).click();
    await expect.poll(() => patches).toEqual([{ question: 'Do you deliver? Anywhere in town?' }]);
    await expect(bar(page)).not.toHaveText(/Not saved/);
    await expect(page.locator('#faqList')).toContainText('Do you deliver? Anywhere in town?');   // the Questions tab agrees
    await expect(frame.locator('dt[data-pr="faq"].dds-unsaved')).toHaveCount(0);
    await expect.poll(() => closeTabAsks(page)).toBe(false);   // once its answer is in
  });

  test('a failed hours save waits: the close-tab warning asks, and Try again sends the week (it said "Saving…" for good)', async ({ page }) => {
    let fail = true;
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { ...API, '/settings': { data: { blocks: BLOCKS, section_meta: META } } } });
    await page.route('**/functions/v1/presence/location**', (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      if (fail) { fail = false; return fails(route); }
      sent.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: route.request().postDataJSON() }) });
    });
    await page.goto('/presence.html#business');
    const monday = page.locator('#hoursGrid .hrow[data-day="mon"]');
    await expect(monday).toBeVisible();
    await monday.locator('input[type=checkbox]').uncheck();   // open on Monday
    await expect(top(page)).toHaveText('Not saved · Try again');
    expect(await closeTabAsks(page)).toBe(true);
    await top(page).click();
    await expect.poll(() => sent.length).toBe(1);
    const mon = (sent[0].hours as Array<{ day: string; closed: boolean }>).find((d) => d.day === 'mon');
    expect(mon).toEqual({ day: 'mon', closed: false, intervals: [{ open: '09:00', close: '17:00' }] });
    await expect(top(page)).not.toHaveText(/Saving|Not saved/);
    await expect.poll(() => closeTabAsks(page)).toBe(false);   // once its answer is in
  });

  test('a special date that fails to save keeps its form; Try again adds it and closes the form', async ({ page }) => {
    await pinClock(page, '2026-11-20T18:00:00Z');
    let fail = true;
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { ...API, '/settings': { data: { blocks: BLOCKS, section_meta: META } } } });
    await page.route('**/functions/v1/presence/location**', (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      if (fail) { fail = false; return fails(route); }
      sent.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: route.request().postDataJSON() }) });
    });
    await page.goto('/presence.html#business');
    await pressButton(page.locator('#btnSdAdd'));
    await page.locator('#sdDate').fill('2026-12-25');
    await page.locator('#sdNote').fill('Closed for Christmas');
    await pressButton(page.locator('#btnSdSave'));
    await expect(top(page)).toHaveText('Not saved · Try again');
    await expect(page.locator('#sdForm')).toBeVisible();   // what was typed is still there
    await expect(page.locator('#sdDate')).toHaveValue('2026-12-25');
    expect(await closeTabAsks(page)).toBe(true);
    await top(page).click();
    await expect.poll(() => sent).toEqual([{ holiday_exceptions: [{ date: '2026-12-25', label: 'Closed for Christmas', closed: true, intervals: [] }] }]);
    await expect(page.locator('#sdForm')).toBeHidden();
    await expect(page.locator('#sdList')).toContainText('Friday, Dec 25');
    await expect(page.locator('.dds-toast').last()).toContainText('Friday, Dec 25 is on your special dates');
    await expect.poll(() => closeTabAsks(page)).toBe(false);   // once its answer is in
  });

  test('a switch whose save failed goes back, and Try again switches it again', async ({ page }) => {
    let fail = true;
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { ...API, '/settings': { data: { blocks: BLOCKS, section_meta: META } } } });
    await page.route('**/functions/v1/presence/location**', (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      if (fail) { fail = false; return fails(route); }
      sent.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: route.request().postDataJSON() }) });
    });
    await page.goto('/presence.html#business');
    await page.locator('#closedSwitch').click();
    await expect(top(page)).toHaveText('Not saved · Try again');
    await expect(page.locator('#closedSwitch')).not.toBeChecked();   // item 81: it shows what's saved
    await top(page).click();
    await expect.poll(() => sent).toEqual([{ temporarily_closed: true }]);
    await expect(page.locator('#closedSwitch')).toBeChecked();
  });

  test('with nothing left to send, Try again says "Not saved", not "Saving…" for good', async ({ page }) => {
    computerOnly();
    await mountCanvas(page);
    await run(page, 'whisper("topWhisper", "failed")');   // a save of a kind that keeps nothing to send again
    await expect(bar(page)).toHaveText('Not saved · Try again');
    await bar(page).click();
    await expect(bar(page)).toHaveText('Not saved');
    await expect(bar(page)).not.toHaveAttribute('role', 'button');
    await expect(page.locator('.dds-toast').last()).toContainText('Nothing is waiting to send. Make that change again and it saves.');
  });
});

// The Escape part of item 442 needed a browser to settle: Escape removed every open card at once,
// and a field only saves on its change event, which a browser may not send for a field taken away
// with the cursor in it. This runs on the computer (Chrome) and the tablet (Safari's engine).
test.describe('442: Escape in a service’s card saves its words before it closes', () => {
  const OFFERINGS = [{ id: 'o1', name: 'Drain cleaning', category: 'Services', description: 'Any drain.', price_text: '$95', is_visible: true, sort_order: 0 }];
  async function mountServices(page: Page, failFirst: boolean) {
    let fail = failFirst;
    const patches: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { ...API, '/settings': { data: { blocks: BLOCKS, section_meta: META } }, '/offerings': { data: OFFERINGS } } });
    await page.route('**/functions/v1/presence/offerings/o1', (route: Route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      if (fail) { fail = false; return fails(route); }
      patches.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...OFFERINGS[0], ...route.request().postDataJSON() } }) });
    });
    await page.goto('/presence.html#offerings');
    const row = page.locator('button.dish', { hasText: 'Drain cleaning' });
    await expect(row).toBeVisible();
    await pressButton(row);
    const card = page.locator('.editor').first();
    await expect(card).toBeVisible();
    return { patches, card };
  }

  test('typed into the description, then Escape: the words are saved, then the card closes', async ({ page }) => {
    const { patches, card } = await mountServices(page, false);
    const desc = card.locator('textarea[data-k="description"]');
    await desc.click();
    await desc.fill('Any drain, any time of day.');
    await page.keyboard.press('Escape');   // the cursor is still in the field
    await expect.poll(() => patches.at(-1)?.description).toBe('Any drain, any time of day.');
    await expect(page.locator('.editor')).toHaveCount(0);
    await expect(page.locator('button.dish', { hasText: 'Drain cleaning' })).toContainText('Any drain, any time of day.');   // drawn again from what saved
  });

  test('a save that fails on Escape keeps the card open with its words; Try again sends them', async ({ page }) => {
    const { patches, card } = await mountServices(page, true);
    const desc = card.locator('textarea[data-k="description"]');
    await desc.click();
    await desc.fill('Any drain, any time of day.');
    await page.keyboard.press('Escape');
    await expect(top(page)).toHaveText('Not saved · Try again');
    await expect(card).toBeVisible();
    await expect(desc).toHaveValue('Any drain, any time of day.');
    expect(await closeTabAsks(page)).toBe(true);
    await top(page).click();
    await expect.poll(() => patches.at(-1)?.description).toBe('Any drain, any time of day.');
    await expect.poll(() => closeTabAsks(page)).toBe(false);   // once its answer is in
  });
});

test.describe('445: the editor says what’s true after a failed or late save', () => {
  test('the publish review stops when a change hasn’t saved, and says so; Try again sends it, then reviews', async ({ page }) => {
    computerOnly();
    let failing = 2;   // the edit's own save, then the send that opening Publish makes first
    const { frame, puts } = await mountCanvas(page, { beforeGoto: (p) => p.route('**/functions/v1/presence/settings**', (route: Route) => {
      if (route.request().method() === 'PUT' && failing > 0) { failing--; return fails(route); }
      return route.fallback();
    }) });
    await editHome(page, frame, 'Typed before publishing');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    await run(page, 'openRitual()');
    await expect(page.locator('#ritTitle')).toHaveText('One change hasn’t saved yet.');
    await expect(page.locator('#ritSub')).toContainText('Try again before publishing');
    await expect(page.locator('#ritualWrap')).not.toContainText('already on your website');
    await expect(page.locator('#ritActions .pubbtn')).toHaveText('Try again');
    expect(puts.length).toBe(0);
    await page.locator('#ritActions .pubbtn').click();
    await expect.poll(() => puts.map((p) => (p.blocks as Array<{ subtitle?: string }> | undefined)?.[0]?.subtitle)).toContain('Typed before publishing');
    await expect(page.locator('#ritTitle')).not.toHaveText('One change hasn’t saved yet.');
  });

  for (const mine of [true, false]) {
    test(mine
      ? 'a save stopped at the time limit that landed after all: the next save takes its own version, not "changed by someone else"'
      : '…but when the newest change is someone else’s, the next save is still refused and offers Load the latest', async ({ page }) => {
      computerOnly();
      let stalled: Route | null = null;
      const matches: string[] = [];
      let reads = 0;
      const { frame } = await mountCanvas(page, { beforeGoto: async (p) => {
        await p.addInitScript(() => { (window as unknown as { DDS_SAVE_LIMIT_MS: number }).DDS_SAVE_LIMIT_MS = 1500; });
        await p.route('**/functions/v1/presence/changes**', (route: Route) => {
          if (new URL(route.request().url()).searchParams.get('who') !== '1') return route.fallback();
          reads++;
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { count: 1, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'after-the-late-save', last_change: { mine, actor_kind: 'client', at: '2026-11-29T10:00:00Z' } } }) });
        });
        await p.route('**/functions/v1/presence/settings**', (route: Route) => {
          if (route.request().method() !== 'PUT') return route.fallback();
          if (!stalled) { stalled = route; return; }   // never answered: stopped at the limit (it "landed" on the server)
          const named = String(route.request().headers()['if-match'] || '');
          matches.push(named);
          if (named !== 'after-the-late-save') return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'stale_draft', current_hash: 'after-the-late-save', last_change: { summary: 'Edited a section', actor_kind: 'staff', at: '2026-11-29T10:00:00Z' } }) });
          return route.fallback();
        });
      } });
      await editHome(page, frame, 'Typed on a weak line');
      await expect(bar(page)).toHaveText('Not saved · Try again', { timeout: 6000 });
      await bar(page).click();
      await expect.poll(() => matches.length, { timeout: 8000 }).toBe(1);
      // read once before the write; review Dec 13 (01 #7): a refusal soon after a timed-out save reads once more,
      // in case that save landed after the first read
      await expect.poll(() => reads).toBe(mine ? 1 : 2);
      if (mine) {
        expect(matches).toEqual(['after-the-late-save']);
        await expect(bar(page)).not.toHaveText(/Not saved/);
        await expect(page.locator('.dds-toast').filter({ hasText: 'changed by' })).toHaveCount(0);
      } else {
        expect(matches[0]).not.toBe('after-the-late-save');
        await expect(page.locator('.dds-toast').getByRole('button', { name: 'Load the latest' })).toBeVisible();
      }
      try { await (stalled as unknown as Route).abort(); } catch { /* already gone */ }
    });
  }
});

test.describe('466: a locked section’s list keeps its items and order', () => {
  test('the client can change the words on the cards, but the cards don’t drag and the lines box is read-only', async ({ page }) => {
    const LOCKED = { type: 'features', title: 'Why choose us', items: [{ title: 'Fast', text: 'Very fast' }, { title: 'Kind', text: 'Very kind' }], lock: { id: 'lk-0123456789', words: true } };
    const blocks = [BLOCKS[0], BLOCKS[1], BLOCKS[2], LOCKED];
    const { puts } = await mountCanvas(page, { settings: { blocks, section_meta: META } });
    await run(page, 'eeEditBlock(3)');
    const card = page.locator('#blocksCard');
    await expect(card.locator('#insLock')).toBeVisible();
    const cards = card.locator('.rw-card');
    await expect(cards).toHaveCount(2);
    for (const c of await cards.all()) await expect(c).toHaveJSProperty('draggable', false);
    await expect(card.locator('.rw-grip:visible')).toHaveCount(0);
    const lines = card.locator('textarea[aria-label="The features, one per line"]');
    await expect(lines).toHaveJSProperty('readOnly', true);
    await expect(card.locator('.rw-card input[aria-label="Title, feature 1"]')).toHaveJSProperty('readOnly', false);   // its words are open
    // a drag that still arrives (from a stale card) and a changed lines box change nothing
    await cards.nth(0).dispatchEvent('dragstart');
    await cards.nth(1).dispatchEvent('drop');
    await lines.evaluate((t: HTMLTextAreaElement) => { t.value = 'Fast | Very fast\nKind | Very kind\nCheap | Very cheap'; t.dispatchEvent(new Event('change', { bubbles: true })); });
    await settled(page);
    expect(puts.length).toBe(0);
    await expect(card.locator('.rw-card input[aria-label="Title, feature 1"]')).toHaveValue('Fast');
    await expect(cards).toHaveCount(2);
  });
});

void homeLine;
