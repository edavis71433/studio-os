import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, pressButton, touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';
import { FONT_LIBRARY } from '../../supabase/functions/presence/lib/fonts';
import { STYLE_LOOKS, LOOK_CLEAR } from '../../supabase/functions/presence/lib/style_looks';

// Builder item 476, its card: a site made before Nov 22 still opens Classic, in the fonts every design
// had then, while a new site on the same design opens its own way. Styles offers such a site that
// opening (the server sends it with the Styles read: tests/presence/try_opening_476_test.mjs). Trying
// it saves the layout, and the design's two fonts when the site has none of its own, to the draft;
// the same card keeps it or puts it back. "Not now", or a try put back, is remembered in this browser.
// Hermetic: every write is recorded and answered as the server does.
const BLOCKS = [{ type: 'title', title: 'Fresh bread, every morning', subtitle: 'Baked in Burbank' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>'
  + '<main id="main"><section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Fresh bread, every morning</h2></section></main></body></html>';
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'n1' };
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/media': { data: [] }, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] }, '/launches': { data: [] },
  '/preview/status': { data: { draft: { unpublished_changes: 0 }, preview: { exists: false }, live: { published: true, last_published_at: '2026-11-10T15:00:00Z' } } },
  '/portal/context': CTX,
};
const FONTS = FONT_LIBRARY.map(({ id, family, css, kind, weights, fallback }) => ({ id, family, css, kind, weights, fallback }));
// what the server offers a bakery on Business Classic (lib/template_openings.ts openingOffer, which
// tests/presence/try_opening_476_test.mjs checks): the colour panel, in Plus Jakarta Sans and Inter.
// Written out rather than imported, so the spec reaches no server file the browser suite isn't run for.
const OFFER = { layout: 'panel', name: 'Split: words on a colour panel', fonts: ['Plus Jakarta Sans', 'Inter'],
  tokens: { font_display: 'Plus Jakarta Sans, system-ui, sans-serif', font_body: 'Inter, system-ui, sans-serif' }, picture: '/thumbs/templates/business-classic/food.jpg' };
const LAYOUT = 'Split: words on a colour panel';
const OWN_FONTS = { font_display: 'Lora, Georgia, serif', font_body: 'Manrope, system-ui, sans-serif' };

type Write = { method: string; path: string; body: any };
const json = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
async function editor(page: Page, o: { tokens?: Record<string, string>; layout?: string; offer?: unknown } = {}) {
  let settings: Record<string, unknown> = { blocks: BLOCKS, section_meta: META, hero_layout: o.layout ?? '' };
  let tokens: Record<string, string> = { ...(o.tokens || {}) };
  const writes: Write[] = [];
  await installApp(page, { api: API as never });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (req.method() === 'GET') {
      if (path === '/settings') return json(route, settings);
      if (path === '/dev/customization') return json(route, { theme_tokens: tokens, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, font_library: FONTS, looks: STYLE_LOOKS, look_clear: LOOK_CLEAR, opening: o.offer === undefined ? OFFER : o.offer });
      return route.fallback();
    }
    const body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method: req.method(), path, body });
    if (path === '/settings') { settings = { ...settings, ...body }; return json(route, settings); }
    if (path === '/dev/customization') { tokens = body.theme_tokens || {}; return json(route, { ...body, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false }); }
    return json(route, body || {});
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
  await pinClock(page);   // the site's last publish below is a date
  await page.goto('/presence.html#design');
  await openStyles(page);
  return { writes, layouts: () => writes.filter((w) => w.path === '/settings').map((w) => w.body.hero_layout), fonts: () => writes.filter((w) => w.path === '/dev/customization').map((w) => [w.body.theme_tokens.font_display || '', w.body.theme_tokens.font_body || '']) };
}
async function openStyles(page: Page) {
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  await page.locator('#btnSettingsOpen').click();
  await expect(page.locator('#stylesSeg [data-stab="looks"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#designCard .st-look')).toHaveCount(13);   // the card is drawn
}
const card = (page: Page) => page.locator('#openingOffer');
const ticked = (page: Page) => page.locator('#designCard .ins-heros').first().getByRole('button', { name: /✓$/ });

test.describe('Builder item 476: Try the new opening', () => {
  test('a site on Classic tries its design’s opening with the design’s fonts, then puts both back', async ({ page }) => {
    const m = await editor(page);
    await expect(card(page)).toBeVisible();
    await expect(card(page).getByRole('heading')).toHaveText('A new opening for your home page');
    await expect(card(page).locator('.hint')).toHaveText(`New sites on your design open with “${LAYOUT}”, headings in Plus Jakarta Sans and text in Inter. Try it on yours. It changes your draft only, and you can put it back here.`);
    const pic = card(page).getByRole('img', { name: `A sample site on your design, opening with “${LAYOUT}”` });
    await expect(pic).toHaveAttribute('src', '/thumbs/templates/business-classic/food.jpg');
    await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(640);   // the picture is in the app
    await expect(ticked(page)).toHaveText('Classic ✓');

    await pressButton(card(page).getByRole('button', { name: 'Try the new opening' }));
    await expect.poll(m.layouts).toEqual(['panel']);
    await expect.poll(m.fonts).toEqual([[OFFER.tokens.font_display, OFFER.tokens.font_body]]);
    await expect(card(page).getByRole('heading')).toHaveText('Trying the new opening');
    await expect(card(page).locator('.hint')).toHaveText(`Your draft opens with “${LAYOUT}”, headings in Plus Jakarta Sans and text in Inter. Look at it in the preview, and publish when you like it.`);
    await expect(card(page).getByRole('img')).toHaveCount(0);
    await expect(ticked(page)).toHaveText(`${LAYOUT} ✓`);
    await expect(page.locator('#designCard')).toHaveCount(1);   // drawn again once, not twice

    await pressButton(card(page).getByRole('button', { name: 'Put it back' }));
    await expect.poll(m.layouts).toEqual(['panel', '']);
    await expect.poll(m.fonts).toEqual([[OFFER.tokens.font_display, OFFER.tokens.font_body], ['', '']]);
    await expect(card(page)).toHaveCount(0);
    await expect(ticked(page)).toHaveText('Classic ✓');
    await expect(page.locator('#designCard')).toHaveCount(1);

    // a try put back is a "Not now": the card doesn't come back on the next visit
    await page.reload();
    await openStyles(page);
    await expect(card(page)).toHaveCount(0);
  });

  test('a site with fonts of its own keeps them: only the layout is tried, and Keep it closes the card', async ({ page }) => {
    const m = await editor(page, { tokens: OWN_FONTS });
    await expect(card(page).locator('.hint')).toHaveText(`New sites on your design open with “${LAYOUT}”. Try it on yours; your fonts stay as you picked them. It changes your draft only, and you can put it back here.`);
    await pressButton(card(page).getByRole('button', { name: 'Try the new opening' }));
    await expect.poll(m.layouts).toEqual(['panel']);
    await expect(card(page).locator('.hint')).toHaveText(`Your draft opens with “${LAYOUT}”. Look at it in the preview, and publish when you like it.`);
    await expect(page.getByText(`Your draft opens with “${LAYOUT}”. Publish to see it live.`)).toBeVisible();
    await pressButton(card(page).getByRole('button', { name: 'Keep it' }));
    await expect(card(page)).toHaveCount(0);
    await expect(ticked(page)).toHaveText(`${LAYOUT} ✓`);
    expect(m.fonts()).toEqual([]);   // the owner's fonts were never touched
    expect(m.layouts()).toEqual(['panel']);
  });

  test('with the keyboard, each press leaves the keyboard on the next thing to do', async ({ page }) => {
    test.skip(touchScreen(), 'a keyboard');
    await editor(page, { tokens: OWN_FONTS });
    await card(page).getByRole('button', { name: 'Try the new opening' }).focus();
    await page.keyboard.press('Enter');
    await expect(card(page).getByRole('button', { name: 'Keep it' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator('#designCard').getByRole('button', { name: `${LAYOUT} ✓` })).toBeFocused();
  });

  test('Not now hides it for good in this browser, and says where the opening still is', async ({ page }) => {
    const m = await editor(page);
    await pressButton(card(page).getByRole('button', { name: 'Not now' }));
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByText('The new opening stays in the Front-page layout row whenever you want it.')).toBeVisible();
    expect(m.writes).toEqual([]);
    await page.reload();
    await openStyles(page);
    await expect(card(page)).toHaveCount(0);
  });

  test('on a touch screen both buttons are a full 44px tap', async ({ page }) => {
    test.skip(!touchScreen(), 'touch screens only: a mouse keeps the compact buttons');
    await editor(page);
    const heights = await card(page).getByRole('button').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().height));
    expect(heights).toHaveLength(2);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
  });

  test('scrolled down to its button, the card that says what was tried comes into view', async ({ page }) => {
    await editor(page);
    const go = card(page).getByRole('button', { name: 'Try the new opening' });
    await page.locator('#settingsPanel .dc-panel-scroll').evaluate((sc) => { sc.scrollTop = 0; });
    await go.scrollIntoViewIfNeeded();   // the panel scrolled until the button shows, the card's picture above it
    await pressButton(go);
    await expect(card(page).getByRole('heading')).toHaveText('Trying the new opening');
    await expect(card(page).getByRole('heading')).toBeInViewport();
    await expect(card(page).getByRole('button', { name: 'Keep it' })).toBeInViewport();
  });

  test('a site on a layout of its own sees no card', async ({ page }) => {
    await editor(page, { layout: 'editorial' });
    await expect(ticked(page)).toHaveText('Centred editorial ✓');
    await expect(card(page)).toHaveCount(0);
  });

  test('a site the server offers nothing sees no card', async ({ page }) => {
    await editor(page, { offer: null });
    await expect(ticked(page)).toHaveText('Classic ✓');
    await expect(card(page)).toHaveCount(0);
  });
});
