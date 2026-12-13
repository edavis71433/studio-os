import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, settled } from './helpers/app';

// ── The editor's fixes from the sixth full review (Dec 13 2026), round eight ──
// Each test failed on main 6a7cfd84 and passes with its fix. Hermetic: the pretend server answers
// every read and save. The made-up business is invented.

const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Greenway Lawn Co</h1></section></main></body></html>';
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Greenway Lawn Co' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: [], plan_key: 'presence', upsell: null } },
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const MEDIA = [{ id: 'm1', alt_text: 'The front lawn', mime: 'image/jpeg', thumb: PNG, used_by: [] }];
const run = (page: Page, code: string) => page.evaluate((c) => (0, eval)(c), code);

let PUTS: Array<Record<string, unknown>> = [];   // every settings save the page sent, since the last mount
async function mount(page: Page, hash: string, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  let settings: Record<string, unknown> = { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [], nav: [], ...over };
  PUTS = [];
  await installApp(page, { api: { ...API, '/media': { data: MEDIA }, ...extra, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
    const body = route.request().postDataJSON();
    PUTS.push(body);
    settings = { ...settings, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.goto('/presence.html' + hash);
}
const blockSaves = () => PUTS.filter((b) => 'blocks' in b);
const lastBlocks = () => (blockSaves().at(-1)?.blocks || []) as Array<Record<string, unknown>>;

// ── 01 #1: the Image + text panel threw the section's button away ──
// A note added on Dec 8 ran on into the line that keeps the button, so the panel's save never
// carried one: a button typed there was never saved, and a section that had one lost it at the
// first change made in the panel. The bar said Saved, and the next publish took it off the site.
test.describe('01 #1: an Image + text section keeps its button', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'the section panel on a computer'); });
  const WITH_BUTTON = { type: 'image_text', title: 'Our yard', body: 'Words beside it.', image_id: 'm1', button: { label: 'Get a quote', url: '/contact/' } };
  async function openPanel(page: Page, blk: Record<string, unknown>) {
    await mount(page, '#design', { blocks: [blk] });
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await settled(page);
    await run(page, 'eeEditBlock(0)');
    const words = page.locator('#blocksCard textarea[data-k="body_md"]');
    await expect(words).toBeVisible();
    return words;
  }

  test('changing the words keeps the button that was there', async ({ page }) => {
    const words = await openPanel(page, WITH_BUTTON);
    await words.fill('New words typed in the panel');
    await words.dispatchEvent('change');
    await expect.poll(() => blockSaves().length).toBe(1);
    expect(lastBlocks()[0]).toMatchObject({ type: 'image_text', body: 'New words typed in the panel', button: { label: 'Get a quote', url: '/contact/' } });
  });

  test('a button typed in the panel is saved', async ({ page }) => {
    await openPanel(page, { type: 'image_text', title: 'Our yard', body: 'Words beside it.', image_id: 'm1' });
    await page.locator('#blocksCard input[placeholder="Button label (optional)"]').fill('Book a visit');
    const link = page.locator('#blocksCard input[placeholder="Button link (optional)"]');
    await link.fill('/book-a-visit/');
    await link.dispatchEvent('change');
    await expect.poll(() => blockSaves().length).toBe(1);
    expect(lastBlocks()[0].button).toEqual({ label: 'Book a visit', url: '/book-a-visit/' });
  });

  test('pressing Change image keeps the button too', async ({ page }) => {
    await openPanel(page, WITH_BUTTON);
    await page.locator('#blocksCard textarea[data-k="body_md"]').fill('Other words');
    await page.locator('#blocksCard').getByRole('button', { name: 'Change image', exact: true }).click();
    await expect.poll(() => blockSaves().length).toBe(1);
    expect(lastBlocks()[0].button).toEqual({ label: 'Get a quote', url: '/contact/' });
  });
});
