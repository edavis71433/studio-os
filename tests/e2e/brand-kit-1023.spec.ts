import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder 1023: one press of "Build & apply brand kit" could turn a whole site green, though nobody had picked a color. The
// card showed the editor's stand-in until something was saved; a press now asks first, and Undo takes the saved brand back
// too. The colors, the server and every order of events are tests/presence/brand_kit_1023_test.mjs; here, the real presses on
// a site that still has its design's own colors. Every name is made up.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-22T18:00:00Z', { ticking: true }); });
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
type Kit = { primary: string } | null; type Tokens = Record<string, string>;
const BLOCKS = [{ type: 'title', title: 'Fresh bread, every morning', subtitle: 'Baked in Burbank' }];
/** The page as the server draws it: Atelier's bronze, the site's own color over it once there is one. */
const drawn = (t: Tokens) => `<!doctype html><html><head><meta charset="utf-8"><style>:root{--accent:#9a7b4f}</style>${t.accent ? `<style id="presence-dev">:root{--accent:${t.accent}}</style>` : ''}<style>h2{color:var(--accent)}</style></head><body><main id="main"><section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Fresh bread, every morning</h2></section></main></body></html>`;

/** Look, Colours on a site nobody has picked a color for. `late`: the page beside it isn't drawn until `draw()`. */
async function openColors(page: Page, late = false) {
  const site: { kit: Kit; tokens: Tokens; sent: string[] } = { kit: null, tokens: {}, sent: [] };
  let draw = () => {}; const ready = late ? new Promise<void>((r) => { draw = r; }) : Promise.resolve();
  await installApp(page, { api: {
    '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
    '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'atelier', template_version: 1 }, identity: { business_name: 'Juniper Street Bakery' }, location: {} } },
    '/settings': { data: { blocks: BLOCKS, section_meta: { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} }, pages: [] } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  } as never });
  await page.route('**/functions/v1/presence/dev/**', (route: Route) => {
    const req = route.request(), put = req.method() === 'PUT', path = new URL(req.url()).pathname.replace(/^.*\/presence/, ''), body = put ? req.postDataJSON() : null;
    if (put) site.sent.push(path + ' ' + JSON.stringify(body));
    if (path === '/dev/brand-kit') {
      if (!put) return route.fulfill(json({ brand_kit: site.kit }));
      const was = site.kit; site.kit = body.brand_kit; site.tokens = { ...site.tokens, accent: body.brand_kit.primary };   // as routes/dev.ts, less its darkening
      return route.fulfill(json({ ok: true, brand_kit: site.kit, was, applied_tokens: site.tokens }));
    }
    if (put) { site.tokens = body.theme_tokens; if ('brand_kit' in body) site.kit = body.brand_kit; }
    return route.fulfill(json({ theme_tokens: site.tokens, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false }));
  });
  await page.route('**/functions/v1/presence/preview**', async (route: Route) => { await ready; await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: drawn(site.tokens) }); });
  await page.goto('/presence.html#design');
  if (!late) await page.frameLocator('#designPreview').locator('#a h2').waitFor();
  await page.waitForFunction(() => typeof (window as any).openSettingsPanel === 'function');
  await page.evaluate(() => (window as any).openSettingsPanel('styles'));
  await page.locator('#stylesSeg [data-stab="colours"]').click();
  const card = page.locator('#brandKitCard'); await expect(card).toBeVisible();
  return { site, card, draw: () => draw(), code: card.locator('input[type="text"]'), build: card.getByRole('button', { name: 'Build & apply brand kit' }) };
}
const undo = async (page: Page) => { const b = page.locator('#btnUndo'); if (await b.isVisible()) await b.click(); else await page.locator('#btnUndoTop').click(); };
const heading = (page: Page) => page.frameLocator('#designPreview').locator('#a h2');

test('a site with its design’s own colors: the card shows that color, asks before it becomes the brand, and Undo takes the brand back too', async ({ page }) => {
  const { site, card, code, build } = await openColors(page);
  await expect(code).toHaveValue('#9a7b4f');
  await build.click();
  const ask = page.getByRole('dialog').filter({ hasText: 'Make #9a7b4f your brand colour?' });
  await expect(ask).toContainText('You haven’t picked one yet: this is the colour your design came with.');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toHaveCount(0);
  expect(site.sent).toEqual([]);

  await build.click(); await ask.getByRole('button', { name: 'Use #9a7b4f' }).click();
  await expect.poll(() => site.kit).toMatchObject({ primary: '#9a7b4f' });
  // another color, typed: saved at once, and on the page
  await code.fill('#8c3b2e'); await code.press('Enter');
  await expect.poll(() => site.kit?.primary).toBe('#8c3b2e');
  await expect(heading(page)).toHaveCSS('color', 'rgb(140, 59, 46)');
  // the two are one step inside four seconds, two after that; a second press waits until the first has reached the server
  const back = () => site.sent.filter((s) => s.startsWith('/dev/customization')).length;
  await undo(page);
  await expect.poll(back).toBe(1);
  if (site.kit) { await undo(page); await expect.poll(back).toBe(2); }
  expect([site.kit, site.tokens]).toEqual([null, {}]);
  await expect(code).toHaveValue('#9a7b4f');
  await expect(heading(page)).toHaveCSS('color', 'rgb(154, 123, 79)');
  await expect(card.getByRole('button', { name: 'Apply my brand' })).toHaveCount(0);
});

test('the card opened before the page beside it is drawn never shows another color', async ({ page }) => {
  await page.addInitScript(() => {   // every color the card's own boxes show, frame by frame, from its first moment
    const seen: Set<string> = ((window as any).__codes = new Set());
    const look = () => { document.querySelectorAll<HTMLInputElement>('#brandKitCard input').forEach((i) => { if (/^#[0-9a-f]{6}$/i.test(i.value)) seen.add(i.value); }); requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  const { code, draw } = await openColors(page, true);
  await expect(code).toHaveValue('#9a7b4f');
  draw(); await heading(page).waitFor();
  await expect(code).toHaveValue('#9a7b4f');
  expect(await page.evaluate(() => [...(window as any).__codes])).toEqual(['#9a7b4f']);
});
