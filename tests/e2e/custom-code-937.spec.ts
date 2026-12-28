import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, pressButton, settled } from './helpers/app';
import { mountCanvas, API } from './helpers/editor';

// Builder item 937 (Dec 22 2026). A color picked in the editor by the studio or a Developer wiped the
// site's own CSS and HTML: the page sends the colors alone, and the server wrote what it wasn't sent as
// empty (tests/presence/custom_code_kept_937_test.mjs drives that). Here, the pages: each sends only what
// was changed on it, and a look that couldn't be read is never shown as an empty one, which a save would
// write over what the site has. The site and its code are made up.

const CSS = '.hero h1 { letter-spacing: -.02em; }', HTML = '<p class="note">Open late on Fridays.</p>';
const TOKENS = { accent: '#225588', radius: '6px' };
const EVERGREEN = { accent: '#23635a', accent_dark: '#17453f', ink: '#1c2430', soft: '#5b6572' };
type Look = { theme_tokens: Record<string, string>; custom_css: string; custom_html: string };
type Site = { stored: Look; puts: Array<Partial<Look>>; refuse: boolean; saveFails?: boolean };
/** The site's own look as the server keeps it (routes/dev.ts): a save writes the fields it was sent, no others. */
async function lookServer(page: Page, refuse = false): Promise<Site> {
  const site: Site = { stored: { theme_tokens: { ...TOKENS }, custom_css: CSS, custom_html: HTML }, puts: [], refuse };
  await page.route('**/functions/v1/presence/dev/customization', (route: Route) => {
    const answer = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      if (site.saveFails) return answer(502, { error: 'write_failed', message: 'That didn’t save. Please try again.' });
      site.puts.push(body); site.stored = { ...site.stored, ...body };
      return answer(200, { data: { ok: true, saved: site.stored, rejected_tokens: [], sanitized: { css: false, html: false } } });
    }
    if (site.refuse) return answer(502, { error: 'read_failed', message: 'We couldn’t load everything we needed just now, so we stopped there. Please try again in a moment.' });
    return answer(200, { data: { ...(API['/dev/customization'] as { data: object }).data, allowed_tokens: ['accent', 'radius'], ...site.stored, can_edit_css: true } });
  });
  return site;
}

test.describe('the editor: a pick keeps the site’s own code (builder item 937)', () => {
  const open = async (page: Page, refuse = false) => {
    let site!: Site;
    await mountCanvas(page, { beforeGoto: async (p) => { site = await lookServer(p, refuse); } });
    await page.locator('#btnSettingsOpen').click();
    await expect(page.locator('#designCard')).toBeVisible();
    return site;
  };
  const tab = (page: Page, name: string) => page.locator(`#stylesSeg [data-stab="${name}"]`).click();
  const evergreen = (page: Page) => page.locator('#designCard').getByRole('button', { name: 'Evergreen', exact: true });

  test('a color picked, undone and brought back sends the colors alone, and Save custom CSS the CSS alone', async ({ page }) => {
    const site = await open(page);
    await tab(page, 'colours');
    await evergreen(page).click();
    await expect.poll(() => site.puts).toEqual([{ theme_tokens: { ...TOKENS, ...EVERGREEN } }]);
    await page.locator('#btnUndo').click();
    await expect.poll(() => site.puts.at(-1)).toEqual({ theme_tokens: TOKENS });
    await page.locator('#btnRedo').click();
    await expect.poll(() => site.puts.at(-1)).toEqual({ theme_tokens: { ...TOKENS, ...EVERGREEN } });
    await tab(page, 'looks');
    const code = page.locator('#devCssCard'), box = code.getByRole('textbox', { name: 'Custom CSS' });
    await code.locator('summary').click();
    await expect(box).toHaveValue(CSS);
    await box.fill('.hero h1 { color: red; }');
    // builder item 1005: the door to Developer tools, where a block of HTML is; it doesn't leave CSS behind that isn't saved
    const door = code.getByRole('link', { name: 'Developer tools' });
    await expect(door).toHaveAttribute('href', '/developer.html');
    await door.click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Save your custom CSS first' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/presence.html');
    await code.getByRole('button', { name: 'Save custom CSS' }).click();
    await expect.poll(() => site.puts.at(-1)).toEqual({ custom_css: '.hero h1 { color: red; }' });
    await settled(page);
    // saving the CSS changed no colors, so it left no "colors and fonts" step: the next Undo is the color's
    await page.locator('#btnUndo').click();
    await expect.poll(() => site.puts.at(-1)).toEqual({ theme_tokens: TOKENS });
    expect(site.stored).toEqual({ theme_tokens: TOKENS, custom_css: '.hero h1 { color: red; }', custom_html: HTML });
  });

  test('a look that couldn’t be read says so, with nothing to pick, and Try again reads it', async ({ page }) => {
    const site = await open(page, true);
    const card = page.locator('#designCard');
    await expect(card).toHaveText('Your site’s look couldn’t load just now. Nothing has changed.Try again');
    await expect(page.locator('#devCssCard')).toHaveCount(0);
    for (const rest of ['#sectionsCard', '#blocksCard', '#formsCard']) await expect(page.locator(rest)).toBeAttached();   // the rest of the editor is there
    // an Undo of something else draws the card again: never from colors nobody read
    await page.evaluate(() => (window as unknown as { settingsPut: (v: object) => Promise<unknown> }).settingsPut({ footer_hours: false }));
    await page.locator('#btnUndo').click();
    await settled(page);
    await expect(evergreen(page)).toHaveCount(0);
    await expect(card.getByRole('button')).toHaveText(['Try again']);
    // still refused: still said, and the button still has the keyboard (pressed with it: Safari gives a clicked button no focus)
    await card.getByRole('button', { name: 'Try again' }).focus();
    await page.keyboard.press('Enter');
    await settled(page);
    await expect(card.getByRole('button', { name: 'Try again' })).toBeFocused();
    site.refuse = false;
    await card.getByRole('button', { name: 'Try again' }).click();
    await tab(page, 'colours');
    await expect(evergreen(page)).toBeVisible();
    // the logo and brand color stay above it, as on any other day (builder item 979)
    const order = () => page.locator('#brandKitCard, #designCard').evaluateAll((cards) => cards.map((c) => c.id));
    await expect.poll(order).toEqual(['brandKitCard', 'designCard']);
    expect(site.puts).toEqual([]);
    await evergreen(page).click();
    await expect.poll(() => site.puts).toEqual([{ theme_tokens: { ...TOKENS, ...EVERGREEN } }]);   // the corners the site had stay
    await tab(page, 'looks');
    await expect(page.locator('#devCssCard')).toHaveCount(1);
  });
});

// Builder item 979: a header set back to the one the live site has leaves nothing to publish, and the message still said
// "publish to apply". The server compares the draft with the live version after each save (tests/presence/nothing_to_publish_979_test.mjs).
test('a header put back as the live site has it says so, in place of “publish to apply” (builder item 979)', async ({ page }) => {
  let now: 'as it opens' | 'one waits' | 'as live' = 'as it opens';   // nothing waits when the editor opens
  await mountCanvas(page, { beforeGoto: async (p) => {
    await lookServer(p);
    await p.route('**/functions/v1/presence/changes**', (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...(API['/changes'] as { data: object }).data, ...(now === 'as live' ? { as_live: true } : now === 'as it opens' ? {} : { count: 1, changes: [{ section: 'site', sentence: 'Your menu changes.' }] }) } }) }));
  } });
  await page.locator('#btnSettingsOpen').click();
  await page.locator('#stylesSeg [data-stab="looks"]').click();
  // a message is up for 3.2 seconds and the draft is read after 1.2: here it stays longer, so a slow test machine sees both
  await page.evaluate(() => { const wait = window.setTimeout; window.setTimeout = ((f: () => void, ms?: number) => wait(f, ms === 3200 ? 20_000 : ms)) as typeof window.setTimeout; });
  const row = page.locator('#designCard [data-stab="looks"]').filter({ hasText: /^Header/ });   // "Text size" has a Standard too
  const header = (name: string) => row.getByRole('button', { name, exact: true }), said = (words: string) => page.locator('.dds-toast').filter({ hasText: words });
  now = 'one waits';
  await header('Centered').click();
  await expect(said('Header: Centered — publish to apply')).toBeVisible();
  await settled(page);   // read by now
  await expect(said('Header: Centered — publish to apply')).toBeVisible();   // it waits: the words stay
  now = 'as live';
  await header('Standard').click();
  await expect(said('Header: Standard. Your live site already matches.')).toBeVisible();
  await expect(said('Header: Standard — publish to apply')).toHaveCount(0);
});

// Builder item 979: the Custom CSS box is drawn once, and kept the CSS it opened with. After "Load the latest", or
// a version brought back to the draft, Save then put the older CSS over what the site had by then.
test.describe('the Custom CSS box follows the site (builder item 979)', () => {
  const NEWER = '.hero h1 { letter-spacing: .04em; }', TYPED = '.hero h1 { color: red; }';
  const open = async (page: Page) => {
    let site!: Site;
    await mountCanvas(page, { beforeGoto: async (p) => { site = await lookServer(p); } });
    await page.locator('#btnSettingsOpen').click();
    await page.locator('#stylesSeg [data-stab="looks"]').click();
    const code = page.locator('#devCssCard'), box = code.getByRole('textbox', { name: 'Custom CSS' });
    await code.locator('summary').click();
    await expect(box).toHaveValue(CSS);
    return { site, code, box, save: code.getByRole('button', { name: 'Save custom CSS' }) };
  };
  // what the toast's button, and a version brought back to the draft, both do: the editor reads everything again
  const loadTheLatest = (page: Page) => page.evaluate(() => (window as unknown as { loadLatest: () => Promise<void> }).loadLatest());

  test('it shows the CSS the site has now, so Save never puts the older one back', async ({ page }) => {
    const { site, box, save } = await open(page);
    site.stored.custom_css = NEWER;   // saved in another window, or brought back with an earlier version
    await loadTheLatest(page);
    await expect(box).toHaveValue(NEWER);
    await save.click();
    await expect.poll(() => site.puts).toEqual([{ custom_css: NEWER }]);
    // and what was saved here is what it goes on from: a color picked after it draws nothing older
    await box.fill(TYPED);
    await save.click();
    await expect.poll(() => site.puts.at(-1)).toEqual({ custom_css: TYPED });
    await settled(page);
    await page.locator('#stylesSeg [data-stab="colours"]').click();
    await page.locator('#designCard').getByRole('button', { name: 'Evergreen', exact: true }).click();
    await expect.poll(() => site.puts.at(-1)).toEqual({ theme_tokens: { ...TOKENS, ...EVERGREEN } });
    await settled(page);
    await page.locator('#stylesSeg [data-stab="looks"]').click();
    await expect(box).toHaveValue(TYPED);
  });

  test('words typed there and not saved stay, and it says the site’s CSS changed', async ({ page }) => {
    const { site, code, box, save } = await open(page);
    await box.fill(TYPED);
    await loadTheLatest(page);   // nothing changed: nothing to say
    await expect(box).toHaveValue(TYPED);
    await expect(code).not.toContainText('changed');
    site.stored.custom_css = NEWER;
    await loadTheLatest(page);
    await expect(box).toHaveValue(TYPED);
    await expect(code).toContainText('Your site’s CSS changed since you opened this. Save puts what’s in this box in its place.');
    await save.click();
    await expect.poll(() => site.puts).toEqual([{ custom_css: TYPED }]);
    await expect(code).not.toContainText('changed since');
  });

  test('words typed while a save is on its way stay when its answer comes', async ({ page }) => {
    const { site, box, save } = await open(page);
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/dev/customization', async (route: Route) => { if (route.request().method() === 'PUT') await held; return route.fallback(); });
    await box.fill(NEWER);
    await save.click();
    await box.fill(TYPED);
    release();
    await expect(save).toBeEnabled();
    await expect(box).toHaveValue(TYPED);
    await save.click();
    await expect.poll(() => site.puts).toEqual([{ custom_css: NEWER }, { custom_css: TYPED }]);
  });

  test('when the look can’t be read again there is no older box to save from, until Try again reads it', async ({ page }) => {
    const { site, code, box } = await open(page);
    site.stored.custom_css = NEWER;
    site.refuse = true;
    await loadTheLatest(page);
    await expect(page.locator('#designCard')).toContainText('Your site’s look couldn’t load just now.');
    await expect(code).toHaveCount(0);
    site.refuse = false;
    await page.locator('#designCard').getByRole('button', { name: 'Try again' }).click();
    await expect(code).toHaveCount(1);
    await code.locator('summary').click();
    await expect(box).toHaveValue(NEWER);
    expect(site.puts).toEqual([]);
  });
});

test.describe('Developer tools: only what you change is saved (builder item 937)', () => {
  const FILES = { data: { files: [
    { path: 'theme/tokens.json', kind: 'theme', editable: true },
    { path: 'styles/custom.css', kind: 'css', editable: true },
    { path: 'blocks/custom.html', kind: 'html', editable: true },
  ], template: { slug: 'harbor', version: '1.0.0' } } };

  test('a read that was refused shows no boxes, which could be saved over the site’s code', async ({ page }) => {
    await installApp(page, { api: { '/dev/files': FILES } });
    const site = await lookServer(page, true);
    await page.goto('/developer.html');
    await expect(page.getByRole('heading', { name: 'We couldn’t load Developer tools just now.' })).toBeVisible();
    await expect(page.locator('#css, #html, [data-tok]')).toHaveCount(0);
    site.refuse = false;
    await pressButton(page.getByRole('button', { name: 'Try again' }));
    await expect(page.locator('[data-tok="accent"]')).toHaveValue('#225588');
    await pressButton(page.locator('[data-path="styles/custom.css"]'));
    await expect(page.locator('#css')).toHaveValue(CSS);
    await settled(page);
    expect(site.puts).toEqual([]);
  });

  test('the CSS saves alone, so a color picked in the editor meanwhile stays', async ({ page }) => {
    await installApp(page, { api: { '/dev/files': FILES } });
    const site = await lookServer(page);
    await page.goto('/developer.html');
    await expect(page.locator('[data-tok="accent"]')).toHaveValue('#225588');
    await pressButton(page.locator('[data-path="styles/custom.css"]'));
    site.stored.theme_tokens = { ...EVERGREEN };   // picked in another tab, after this one read
    await page.locator('#css').fill('.hero h1 { color: red; }');
    await page.locator('#css').blur();
    await expect(page.locator('#devSaved')).toHaveText('Saved');
    expect(site.puts).toEqual([{ custom_css: '.hero h1 { color: red; }' }]);
    // leaving the file has nothing more to send, and the HTML box then saves alone too
    await pressButton(page.locator('[data-path="blocks/custom.html"]'));
    await expect(page.locator('#html')).toHaveValue(HTML);
    await page.locator('#html').fill('<p>Closed Mondays.</p>');
    await page.locator('#html').blur();
    await expect.poll(() => site.puts.length).toBe(2);
    await settled(page);
    expect(site.puts[1]).toEqual({ custom_html: '<p>Closed Mondays.</p>' });
    expect(site.stored).toEqual({ theme_tokens: EVERGREEN, custom_css: '.hero h1 { color: red; }', custom_html: '<p>Closed Mondays.</p>' });
  });

  test('the pages that carry the HTML, chosen in an old tab, leave the colors picked meanwhile (builder item 979)', async ({ page }) => {
    await installApp(page, { api: { '/dev/files': FILES } });
    const site = await lookServer(page);
    await page.goto('/developer.html');
    await expect(page.locator('[data-tok="accent"]')).toHaveValue('#225588');
    await pressButton(page.locator('[data-path="blocks/custom.html"]'));
    site.stored.theme_tokens = { ...EVERGREEN };   // picked in another tab, after this one read
    await page.getByLabel('Which pages carry the HTML block').selectOption('home');
    await expect(page.locator('#devSaved')).toHaveText('Saved');
    expect(site.stored).toEqual({ theme_tokens: { ...EVERGREEN, html_pages: 'home' }, custom_css: CSS, custom_html: HTML });
    // the colors' own boxes show them too, so the next change here doesn't put the old ones back either
    await pressButton(page.locator('[data-path="theme/tokens.json"]'));
    await expect(page.locator('[data-tok="accent"]')).toHaveValue(EVERGREEN.accent);
    await page.locator('[data-tok="radius"]').fill('10px');
    await page.locator('[data-tok="radius"]').blur();
    await expect.poll(() => site.stored.theme_tokens).toEqual({ ...EVERGREEN, html_pages: 'home', radius: '10px' });
  });

  test('words typed while a save is on its way are saved after it, even when that file has been left', async ({ page }) => {
    await installApp(page, { api: { '/dev/files': FILES } });
    const site = await lookServer(page);
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/dev/customization', async (route: Route) => { if (route.request().method() === 'PUT') await held; return route.fallback(); });
    await page.goto('/developer.html');
    await pressButton(page.locator('[data-path="styles/custom.css"]'));
    const box = page.locator('#css');
    await box.fill('.a { color: red; }');
    await box.blur();                                                             // the first save is on its way
    await box.fill('.a { color: red; } .b { color: blue; }');
    await pressButton(page.locator('[data-path="blocks/custom.html"]'));          // and the file is left before it's answered
    await expect(page.locator('#html')).toHaveValue(HTML);
    release();
    await expect.poll(() => site.puts).toEqual([{ custom_css: '.a { color: red; }' }, { custom_css: '.a { color: red; } .b { color: blue; }' }]);
    await settled(page);
    await pressButton(page.locator('[data-path="styles/custom.css"]'));
    await expect(box).toHaveValue('.a { color: red; } .b { color: blue; }');
    // a save that didn't go, then the words put back as they were saved: nothing waits, so it stops saying so
    site.saveFails = true;
    await box.fill('.c { color: green; }');
    await box.blur();
    await expect(page.locator('#devSaved')).toHaveText('Couldn’t save · Try again');
    await box.fill('.a { color: red; } .b { color: blue; }');
    await box.blur();
    await expect(page.locator('#devSaved')).toBeEmpty();
    expect(site.puts).toHaveLength(2);
  });
});
