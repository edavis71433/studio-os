import { test, expect, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 543: each form can send its alerts to its own people, up to three addresses,
// from the editor's Forms card ("After they send it"). The addresses are made up.
const FORM_BLOCK = { type: 'form', id: 'careers', title: 'Careers', kind: 'quote', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }], rules: [] };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Marlow’s Kitchen</h1></section></main></body></html>';
const API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Testville' } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/settings': { data: { blocks: [FORM_BLOCK], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
};

test.describe('a form’s own alert addresses (item 543)', () => {
  test.skip(({ viewport }) => !!viewport && viewport.width <= 760, 'phone: the Forms card opens another way');
  test('typed in "After they send it", kept as up to three addresses, and anything else is said', async ({ page }) => {
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
    const saved: unknown[] = [];
    await page.route('**/functions/v1/presence/settings', (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON(); saved.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...body, section_meta: { blocks: [], pages: {} } } }) });
    });
    await page.goto('/presence.html#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.locator('#btnTrayOpen').click();
    await page.locator('.tray-more').getByRole('button', { name: 'Forms' }).click();
    await expect(page.locator('#formsCard')).toBeVisible();
    await page.locator('#formsCard summary', { hasText: 'After they send it' }).click();
    const box = page.locator('#formsCard').getByLabel('Send this form’s alerts to');
    await box.fill('Manager@Testville.example, nope, owner@testville.example');
    await box.press('Tab');
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'Left out, not an email address: nope' }).first()).toBeVisible();
    await expect.poll(() => saved.length, { timeout: 5000 }).toBeGreaterThan(0);
    const last = saved[saved.length - 1] as { blocks?: Array<{ id: string; notify?: string[] }> };
    const form = (last.blocks || []).find((b) => b.id === 'careers');
    expect(form?.notify).toEqual(['Manager@Testville.example', 'owner@testville.example']);   // the server keeps them in lower case (form_alerts_543_test)
  });
});
