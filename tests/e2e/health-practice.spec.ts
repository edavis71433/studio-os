import { test, expect, Route } from '@playwright/test';
import { mountCanvas, SETTINGS } from './helpers/editor';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 555 in the editor: a health practice's Contact form tile adds the call back form
// (a name, a phone and the best time to call, no box to type in), and its Bookings view says its
// visitors pick a visit by its length. Builder item 514's card is in message-bubble.spec.ts.
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('a health practice in the editor (item 555)', () => {
  test('the Contact form tile adds the call back form, with no box to type in', async ({ page }) => {
    const { puts } = await mountCanvas(page, { settings: { ...SETTINGS, health_practice: true } });
    await page.locator('#btnTrayOpen').click();
    await page.locator('#designTray .tray-search').fill('contact form');
    await page.locator('#designTray .tray-route[data-route="contact_form"]').click();
    await expect(page.locator('#settingsPanel')).toHaveAttribute('data-mode', 'forms');
    await expect.poll(() => puts.flatMap((b) => (Array.isArray(b.blocks) ? b.blocks as Array<Record<string, any>> : [])).find((x) => x.type === 'form')?.title).toBe('Request a call back');
    const form = puts.flatMap((b) => (Array.isArray(b.blocks) ? b.blocks as Array<Record<string, any>> : [])).find((x) => x.type === 'form')!;
    expect(form.fields.map((f: { key: string; type: string }) => `${f.key}:${f.type}`)).toEqual(['name:text', 'phone:phone', 'best_time:radio']);
    await expect(page.getByText('A call back form is at the end of this page.')).toBeVisible();
  });

  test('any other site’s tile still adds the contact form', async ({ page }) => {
    const { puts } = await mountCanvas(page);
    await page.locator('#btnTrayOpen').click();
    await page.locator('#designTray .tray-search').fill('contact form');
    await page.locator('#designTray .tray-route[data-route="contact_form"]').click();
    await expect.poll(() => puts.flatMap((b) => (Array.isArray(b.blocks) ? b.blocks as Array<Record<string, any>> : [])).find((x) => x.type === 'form')?.title).toBe('Contact us');
  });

  test('“Request a call back” is one of the forms to start from, on any site', async ({ page }) => {
    await mountCanvas(page);
    await page.locator('#btnTrayOpen').click();
    await page.locator('#designTray .tray-search').fill('contact form');
    await page.locator('#designTray .tray-route[data-route="contact_form"]').click();
    await expect(page.locator('#formsCard').getByRole('button', { name: 'Request a call back' })).toBeVisible();
  });

  const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
  const EDITOR = (health: boolean) => ({
    '/portal/context': CTX,
    '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Example Smiles', description: 'Hello' }, location: { city: 'Burbank' } } },
    '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [], ...(health ? { health_practice: true } : {}) } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
    '/bookings/settings': { data: { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, calendar: { on: false }, ...(health ? { health_practice: true } : {}) } },
    '/bookings/types': { data: { types: [{ id: 't1', name: 'Cleaning', duration_min: 30, price_cents: 12000, price_text: '$120', active: true }] } },
    '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0 } },
  });
  test('the Bookings view says visitors pick a visit by its length, and bookings keep no treatment', async ({ page }) => {
    await installApp(page, { api: EDITOR(true) as never });
    await page.goto('/presence.html#bookings');
    await expect(page.locator('#bkHealthLine')).toHaveText('Your site is a health practice’s, so visitors pick a visit by its length (“30-minute appointment”), never a treatment, and leave no note. Each booking keeps only that, so no treatment is tied to a patient. Your service names stay here for you.');
  });
  test('…and another site’s Bookings view doesn’t', async ({ page }) => {
    await installApp(page, { api: EDITOR(false) as never });
    await page.goto('/presence.html#bookings');
    await expect(page.locator('#view-bookings')).toContainText('Cleaning');
    await expect(page.locator('#bkHealthLine')).toHaveCount(0);
  });
});
