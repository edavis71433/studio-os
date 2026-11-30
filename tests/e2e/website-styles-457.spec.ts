import { test, expect, Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, STUDIO_NAV, ALL_FEATURES, pressButton, touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';
import { FONT_LIBRARY } from '../../supabase/functions/presence/lib/fonts';
import { STYLE_LOOKS, LOOK_CLEAR } from '../../supabase/functions/presence/lib/style_looks';

// Builder list item 457 (the Nov 29 review, file 12 finding 6): the Styles tab showed a darker green
// (#17453F, the accent's darker shade) and "Your device's own font" where the editor's Styles panel
// showed the brand colour #23635a and "Modern sans", and kept what it first read after a look was
// saved. It was also a small card in the corner of an empty page. The tab and the panel now name the
// look, the colours and the fonts with the same functions (presence-core.js styleNow and the pieces
// the panel calls), the tab reads again once a save of the look is answered, and it is a page: the
// look drawn beside its name and Change the look, big swatches, and each font drawn in itself.
// tests/presence/styles_tab_457_test.mjs drives the naming itself. The names here are made up.

const FONTS = FONT_LIBRARY.map(({ id, family, css, kind, weights, fallback }) => ({ id, family, css, kind, weights, fallback }));
// the reviewed site: the Evergreen colours, Playfair Display headings, Modern sans text, the Warm background
const REVIEWED = { accent: '#23635a', accent_dark: '#17453f', ink: '#1c2430', soft: '#5b6572', bg: '#faf6ee', font_display: 'Playfair Display, Georgia, serif', font_body: "system-ui, -apple-system, 'Segoe UI', sans-serif" };
const look = (key: string) => ({ ...STYLE_LOOKS.find((l) => l.key === key)!.tokens });
const GOLDEN = look('golden_hour'), GARDEN = look('garden');

const BLOCKS = [{ type: 'title', title: 'Fresh bread, every morning', subtitle: 'Baked in Burbank' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--paper:#faf6ee;--ink:#1c2430;--accent:#23635a;--accent-dark:#17453f;--card:#ffffff}body{margin:0;background:var(--paper)}section{padding:48px 24px;min-height:420px}</style></head><body>'
  + '<main id="main"><section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Fresh bread, every morning</h2><a class="btn" href="/menu/">See the menu</a></section></main></body></html>';
const SITE = { id: '00000000-0000-4000-8000-000000000457', edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'n1', last_published_at: '2026-11-20T15:00:00Z' };
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const API = {
  '/portal/context': CTX,
  '/site': { data: { site: SITE, identity: { business_name: 'Juniper Street Bakery' }, location: {} } },
  '/settings': { data: { blocks: BLOCKS, section_meta: META, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/media': { data: [] }, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] }, '/launches': { data: [] },
  '/preview/status': { data: { draft: { unpublished_changes: 0 }, preview: { exists: false }, live: { published: true, last_published_at: '2026-11-20T15:00:00Z' } } },
  // the brand kit the review's site had saved: its colour is the one its buttons have
  '/dev/brand-kit': { data: { brand_kit: { logo_media_id: null, primary: '#23635a' } } },
};

type Site = { saved: Record<string, string>; puts: Array<Record<string, string>>; release: () => void };
const json = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
/** The site's style as the server keeps it: GET /dev/customization answers what was last saved, with the
 *  font library and the looks (routes/dev.ts). A save of the style is planned here, and held until the
 *  test lets it through when `hold` is set, so the tab can be seen while it is on its way. */
async function openSite(page: Page, hash: string, tokens: Record<string, string>, opts: { hold?: boolean } = {}) {
  const site: Site = { saved: { ...tokens }, puts: [], release: () => {} };
  let gate = Promise.resolve();
  if (opts.hold) gate = new Promise<void>((r) => { site.release = r; });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installApp(page, { api: API as never });
  await page.route('**/functions/v1/presence/dev/customization', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'PUT') {
      const body = req.postDataJSON();
      site.puts.push(body.theme_tokens);
      await gate;
      site.saved = body.theme_tokens || {};
      return json(route, { theme_tokens: site.saved, custom_css: '', custom_html: '' });
    }
    if (req.method() !== 'GET') return route.fallback();
    return json(route, { theme_tokens: site.saved, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, font_library: FONTS, looks: STYLE_LOOKS, look_clear: LOOK_CLEAR });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await pinClock(page);
  await page.goto('/presence.html' + hash);
  return { site, errors };
}
const tab = (page: Page) => page.locator('#stLook');
const swatch = (page: Page, key: string) => tab(page).locator(`.sty-sw[data-color="${key}"]`);
const fontName = (page: Page, which: 'h' | 't') => tab(page).locator(`.sty-font.${which} .sty-fname`);
/** What the tab says: the look, the colours by name and code, the fonts. */
async function tabSays(page: Page) {
  await expect(tab(page)).not.toHaveAttribute('aria-busy', 'true');
  return {
    look: (await tab(page).locator('#styName').innerText()).trim(),
    colors: await tab(page).locator('.sty-sw').evaluateAll((li) => li.map((x) => [x.querySelector('b')!.textContent, x.querySelector('.sty-hex')!.textContent])),
    heading: (await fontName(page, 'h').innerText()).trim(),
    text: (await fontName(page, 't').innerText()).trim(),
    from: (await tab(page).locator('#styColorsH + .sty-chip').innerText()).trim(),
  };
}
/** What the editor's Styles panel shows: its two font rows, its brand colour, the palette and the look it marks. */
async function panelSays(page: Page) {
  const card = page.locator('#designCard');
  await page.locator('#stylesSeg [data-stab="fonts"]').click();
  const fonts = await card.locator('.st-fontrow .v').allInnerTexts();
  await page.locator('#stylesSeg [data-stab="colours"]').click();
  const brand = await page.locator('#brandKitCard input[type="text"]').inputValue();
  const ringed = card.locator('.ins-swatches [aria-pressed="true"]');
  const palette = (await ringed.count()) ? await ringed.first().getAttribute('title') : null;
  await page.locator('#stylesSeg [data-stab="looks"]').click();
  const on = card.locator('.st-look[aria-pressed="true"]');
  return { heading: fonts[0], text: fonts[1], brand, palette, look: (await on.count()) ? await on.first().getAttribute('aria-label') : null };
}
async function openPanelFromTab(page: Page) {
  await pressButton(tab(page).getByRole('button', { name: 'Change the look' }));
  await expect(page.locator('#view-design')).toHaveClass(/\bon\b/);
  await expect(page.locator('#settingsPanel')).toHaveClass(/\bon\b/);
  await expect(page.locator('#designCard')).toBeVisible();
  await expect(page.locator('#brandKitCard')).toBeAttached();
}
/** A face of the library loaded and drawn, at the weight given. */
const faceLoaded = (page: Page, family: string, weights: string[]) => expect.poll(() => page.evaluate(([f, ws]) => [...document.fonts].some((x) => x.family.replace(/["']/g, '') === f && (ws as string[]).includes(x.weight) && x.status === 'loaded'), [family, weights] as const), family).toBe(true);
const firstFamily = (loc: ReturnType<typeof fontName>) => loc.evaluate((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim());

test.describe('The Styles tab shows what the editor’s Styles panel shows (builder item 457)', () => {
  test('the reviewed site: the brand colour and the font names the panel gives, never the darker shade or the browser’s word', async ({ page }) => {
    const { errors } = await openSite(page, '#styles', REVIEWED);
    const says = await tabSays(page);
    expect(says).toEqual({
      look: 'Your own look',   // its own mix: no ready-made look is ringed in the panel either
      colors: [['Brand color', '#23635A'], ['Text', '#1C2430'], ['Lighter text', '#5B6572'], ['Background', '#FAF6EE']],
      heading: 'Playfair Display', text: 'Modern sans', from: 'Evergreen',
    });
    await expect(tab(page)).not.toContainText('#17453F');
    await expect(tab(page)).not.toContainText('Your device’s own font');
    // the panel, opened from the tab, says the same
    await openPanelFromTab(page);
    const panel = await panelSays(page);
    expect(panel).toEqual({ heading: says.heading, text: says.text, brand: says.colors[0][1]!.toLowerCase(), palette: says.from, look: null });
    expect(errors).toEqual([]);
  });

  test('a site on its template’s own look: Original, the template’s brand colour, its own fonts', async ({ page }) => {
    await openSite(page, '#styles', {});
    const says = await tabSays(page);
    // Business Classic's own brand colour is #23635a; #17453f is its darker shade
    expect(says).toEqual({ look: 'Original', colors: [['Brand color', '#23635A'], ['Text', '#1C2430'], ['Lighter text', '#5B6572'], ['Background', '#F7F7F5']], heading: 'Original', text: 'Original', from: 'From your template' });
    await expect(tab(page).locator('.sty-fown')).toHaveText(['Your template’s own font', 'Your template’s own font']);
    await expect(tab(page).locator('.sty-chip').first()).toHaveText('Template');
    await openPanelFromTab(page);
    const panel = await panelSays(page);
    expect(panel).toMatchObject({ heading: 'Original', text: 'Original', brand: '#23635a', look: 'Original' });
  });

  test('a look saved in the editor: the tab never shows the old look on the way back, then shows the new one as the panel does', async ({ page }) => {
    const { site, errors } = await openSite(page, '#styles', REVIEWED, { hold: true });
    expect((await tabSays(page)).look).toBe('Your own look');
    await openPanelFromTab(page);
    await pressButton(page.getByRole('group', { name: 'Ready-made looks' }).getByRole('button', { name: 'Golden hour', exact: true }));
    await expect.poll(() => site.puts.length).toBe(1);
    expect(site.puts[0]).toEqual(GOLDEN);
    // back to the tab while the save is still on its way: every word the tab shows from here is recorded
    await page.locator('#stLook').evaluate((host) => {
      const w = window as unknown as { __seen: string[] };
      w.__seen = [];
      new MutationObserver(() => w.__seen.push(host.textContent || '')).observe(host, { childList: true, subtree: true, characterData: true });
    });
    await page.locator('#btnSettingsClose').click();
    await page.locator('#btnEditExit').click();
    await expect(page.locator('#view-styles')).toBeVisible();
    await expect(tab(page)).toContainText('Reading your site’s look');
    await expect(tab(page)).not.toContainText('#23635A');
    site.release();
    await expect(tab(page).locator('#styName')).toHaveText('Golden hour');
    const says = await tabSays(page);
    expect(says).toEqual({
      look: 'Golden hour',
      colors: [['Brand color', '#B4532A'], ['Text', '#3B2416'], ['Lighter text', '#6F5A4B'], ['Background', '#FBF3E6']],
      heading: 'Fraunces', text: 'Nunito Sans', from: 'Golden hour',
    });
    await expect(tab(page).locator('.sty-about .sty-chip')).toHaveText('Warm');
    const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((t) => t.includes('#23635A') || t.includes('Playfair Display') || t.includes('Your own look'))).toEqual([]);
    // the new fonts drawn in themselves, and the panel says the same as the tab
    await page.evaluate(() => document.fonts.ready);
    expect(await firstFamily(fontName(page, 'h'))).toBe('Fraunces');
    await faceLoaded(page, 'Fraunces', ['700', 'bold']);
    await openPanelFromTab(page);
    expect(await panelSays(page)).toEqual({ heading: 'Fraunces', text: 'Nunito Sans', brand: '#b4532a', palette: null, look: 'Golden hour' });
    expect(errors).toEqual([]);
  });

  test('a look saved while the tab is open (an undo, a retry): the old look goes at once, the new one shows once it is saved', async ({ page }) => {
    const { site } = await openSite(page, '#styles', REVIEWED, { hold: true });
    await expect(tab(page).locator('#styName')).toHaveText('Your own look');
    // the page's own save, as Undo and a retried save send it
    await page.evaluate((t) => { void (window as unknown as { api: (m: string, r: string, b: unknown) => Promise<unknown> }).api('PUT', '/dev/customization', { theme_tokens: t }); }, GARDEN);
    await expect.poll(() => site.puts.length).toBe(1);
    await expect(tab(page)).toContainText('Reading your site’s look');
    await expect(tab(page)).not.toContainText('Playfair Display');
    site.release();
    await expect(tab(page).locator('#styName')).toHaveText('Garden');
    await expect(swatch(page, 'accent').locator('.sty-hex')).toHaveText('#2F5D3A');
    await expect(fontName(page, 'h')).toHaveText('Lora');
    await expect(fontName(page, 't')).toHaveText('Manrope');
  });

  test('a page, not a card in a corner: big swatches in their colours, each font drawn in itself, the width filled, no sideways scroll on a phone @layout', async ({ page }) => {
    const { errors } = await openSite(page, '#styles', REVIEWED);
    await expect(tab(page).locator('#styName')).toHaveText('Your own look');
    const vw = page.viewportSize()!.width;
    // big swatches, each filled with its own colour
    const fills: Record<string, string> = { accent: 'rgb(35, 99, 90)', ink: 'rgb(28, 36, 48)', soft: 'rgb(91, 101, 114)', bg: 'rgb(250, 246, 238)' };
    for (const [key, rgb] of Object.entries(fills)) {
      const c = swatch(page, key).locator('.sty-sw-c');
      await expect(c).toHaveCSS('background-color', rgb);
      const box = (await c.boundingBox())!;
      expect(box.height, key).toBeGreaterThanOrEqual(88);
      expect(box.width, key).toBeGreaterThanOrEqual(140);
    }
    // each font drawn in itself: the headings' name and sample in Playfair Display (its face loaded),
    // the text's in the system sans that Modern sans names
    expect(await firstFamily(fontName(page, 'h'))).toBe('Playfair Display');
    expect(await firstFamily(tab(page).locator('.sty-font.h .sty-fsample'))).toBe('Playfair Display');
    expect(await firstFamily(fontName(page, 't'))).toBe('system-ui');
    await page.evaluate(() => document.fonts.ready);
    await faceLoaded(page, 'Playfair Display', ['700', 'bold']);
    // the look's picture is drawn in the site's own colours and fonts
    const pic = tab(page).locator('.sty-pic');
    await expect(pic).toHaveCSS('background-color', 'rgb(250, 246, 238)');
    await expect(pic.locator('.sty-pic-b')).toHaveCSS('background-color', 'rgb(35, 99, 90)');
    expect(await firstFamily(pic.locator('.sty-pic-h'))).toBe('Playfair Display');
    // the one button, a full finger's height
    await expect(tab(page).getByRole('button')).toHaveCount(1);
    const btn = (await tab(page).getByRole('button', { name: 'Change the look' }).boundingBox())!;
    expect(btn.height).toBeGreaterThanOrEqual(44);
    // the page fills the width it has, and nothing reaches past the screen
    const view = (await page.locator('#view-styles').boundingBox())!;
    for (const sel of ['.sty-hero', '.sty-colors', '.sty-fonts']) {
      const b = (await tab(page).locator(sel).boundingBox())!;
      expect(b.width, sel).toBeGreaterThanOrEqual(view.width - 2);
      expect(b.x + b.width, sel).toBeLessThanOrEqual(vw + 0.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const tops = await tab(page).locator('.sty-sw').evaluateAll((li) => li.map((x) => Math.round(x.getBoundingClientRect().top)));
    if (vw >= 900) {
      expect(new Set(tops).size, 'four swatches in one row').toBe(1);
      expect(view.width).toBeGreaterThan(800);
    } else expect(new Set(tops).size, 'two rows of two on a phone').toBe(2);
    if (touchScreen()) {   // a finger opens the editor's Styles from here
      await tab(page).getByRole('button', { name: 'Change the look' }).tap();
      await expect(page.locator('#view-design')).toHaveClass(/\bon\b/);
    }
    expect(errors).toEqual([]);
  });

  test('a template that keeps its own colours: its colours, said so, whatever palette was saved', async ({ page }) => {
    await installApp(page, { api: { ...API, '/site': { data: { site: { ...SITE, template_slug: 'slate' }, identity: { business_name: 'Juniper Street Bakery' }, location: {} } },
      '/dev/customization': { data: { theme_tokens: { ...REVIEWED }, font_library: FONTS, looks: STYLE_LOOKS, look_clear: LOOK_CLEAR } } } as never });
    await pinClock(page);
    await page.goto('/presence.html#styles');
    const says = await tabSays(page);
    expect(says.colors).toEqual([['Brand color', '#2DD4BF'], ['Text', '#EEF1F5'], ['Lighter text', '#9BA4B5'], ['Background', '#101216']]);
    expect(says.from).toBe('From your template');
    expect(says.heading).toBe('Playfair Display');
    await expect(tab(page).locator('.sty-note')).toHaveText('This template keeps its own dark colors. Fonts and buttons still follow the look.');
  });

  test('every word on the page is plain: no dashes, arrows or brackets', async ({ page }) => {
    await openSite(page, '#styles', GOLDEN);
    await expect(tab(page).locator('#styName')).toHaveText('Golden hour');
    const words = await page.locator('#view-styles').innerText();
    expect(words).not.toMatch(/[—–→←()]/);
    expect(words).not.toMatch(/colour/i);
  });
});

test.describe('The Styles tab reads well for everyone (builder item 457)', () => {
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop'); });
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious accessibility problems on the page, in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openSite(page, '#styles', GOLDEN);
      await expect(tab(page).locator('#styName')).toHaveText('Golden hour');
      // the view fades in: scanned mid-fade, the look picture's sample button read as low contrast
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      const r = await new AxeBuilder({ page }).include('#view-styles').withTags(['wcag2a', 'wcag2aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
      expect(bad).toEqual([]);
    });
  }
});
