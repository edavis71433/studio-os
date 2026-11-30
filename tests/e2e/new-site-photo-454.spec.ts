import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 454, the editor's half: "Choose a photo" on a new site's ready card opens the editor
// at #cover, which opens the photo chooser for the photo the home page opens with, and the photo
// picked is saved as it (cover_media_id). The publish sheet's stand-in warning opens the same chooser.
const HEALTH = { data: { state: 'healthy', sentence: 'Your website is ready.', detail: '', first_run: false, facts: { website: { state: 'draft', label: 'Not live yet', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Never', detail: '' }, domain: { label: 'x.example', state: 'ok', detail: '' } } } };
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'harbor', template_version: 1, custom_domain: null, last_published_at: null };
const PHOTO = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const TINY = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#888"/></svg>');
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };
const STAND_IN = 'The photo at the top of your home page is a stand-in picture. Swap it for a photo of the business before people see it.';

async function mount(page: Page, hash: string) {
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: { business_name: 'Copper Line' }, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/media': { data: [{ id: PHOTO, alt_text: 'A plumber under a sink', mime: 'image/jpeg', thumb: TINY, used_by: [] }] },
    '/health': HEALTH, '/settings': { data: { industry_key: 'plumber' } },
    '/changes': { data: { count: 1, first_publish: true, changes: [{ section: 'site', sentence: 'Your website goes live for the first time.' }], blockers: 0, warnings: 1, warning_list: [{ field: 'settings.cover', message: STAND_IN }], draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } },
    '/portal/context': ctx,
  } });
  const puts: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    if (path === '/settings') puts.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { industry_key: 'plumber', ...(body || {}) } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line</h1></section></main></body></html>' }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html' + hash);
  return { puts };
}

test.describe('the photo a new site opens with (builder item 454)', () => {
  test('#cover opens the photo chooser, and the photo picked opens the home page', async ({ page }) => {
    const { puts } = await mount(page, '#cover');
    const picker = page.locator('#pickerScrim');
    await expect(picker).toBeVisible();
    await expect(page.locator('#pickTitle')).toHaveText('Choose a photograph');
    await page.locator('#pickerGrid .mcell').first().click();
    await expect.poll(() => puts.some((b) => b && b.cover_media_id === PHOTO)).toBe(true);
    await expect(page.locator('body')).toContainText('That photo now opens your home page. Publish to show it on your live site.');
  });

  test('the publish sheet’s stand-in warning opens the same chooser', async ({ page }) => {
    await mount(page, '#publish');
    const row = page.locator('#ritWorth li', { hasText: 'stand-in picture' });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: /^Fix/ }).click();
    await expect(page.locator('#pickerScrim')).toBeVisible();
  });
});
