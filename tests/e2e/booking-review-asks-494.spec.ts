import { test, expect, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 494: a business's customers were asked for a review only by hand. The Bookings view
// has a switch, "Ask for a review the day after a booking", kept with the booking options
// (PUT /bookings/settings { review_asks }). The asks themselves are the server's
// (lib/booking_review_asks.ts; booking_review_asks_494_test.mjs). Fake names only.
// the same editor answers as booking-manage.spec.ts
const API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow Salon', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/types': { data: { types: [] } }, '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0 } },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
};

test('the switch: off to begin with, saved on its own, and said back', async ({ page }) => {
  const settings = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, review_asks: false, calendar: { on: false } };
  await installApp(page, { api: { ...API, '/bookings/settings': { data: settings } } });
  const puts: unknown[] = [];
  await page.route('**/functions/v1/presence/bookings/settings', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const b = route.request().postDataJSON(); puts.push(b);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, self_manage: true, review_asks: b.review_asks === true, calendar: { on: false } } }) });
  });
  await page.goto('/presence.html#bookings');
  const card = page.locator('#bkReviewAsksCard');
  await expect(card).toBeVisible();
  await expect(card).toContainText('one reminder three days later if they haven’t opened it');
  await expect(card).toContainText('even when you haven’t said how it went');   // builder item 893: a booking nobody marked is asked too
  await expect(card).toContainText('No-show stops both.');
  const box = card.getByLabel('Ask for a review the day after a booking');
  await expect(box).not.toBeChecked();
  await box.check();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts).toEqual([{ review_asks: true }]);
  await expect(page.locator('.dds-toast, #toast, .toast').first()).toContainText('Customers will be asked for a review the day after their booking.');
});
