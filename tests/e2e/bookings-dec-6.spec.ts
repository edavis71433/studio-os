import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, answerAsks, askedSoFar, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';
import { bookingScript, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';

// The Bookings tab, Dec 6 2026 (backoffice-dec-6). Builder item 631: a service's Edit form had only
// Save, so the only way out without saving was to leave the page. Builder item 581: the card said
// "the customer is emailed either way" over a booking that had only a phone, and the welcome line
// typed in Bookings never showed on the Book a visit page, which showed the layout's own words.
// The fixtures follow booking-deposits-312.spec.ts; every name and address is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });

const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: true, calendar: { on: false }, deposits: { on: false, why: 'connect_off', say: 'Deposits aren’t available yet.', connect_ready: false, account: null } };
const VISIT = { id: 't1', name: 'Yard check-up visit', duration_min: 60, price_cents: 6500, price_text: '$65', active: true, pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '' };
const AT = daysFrom(PINNED_NOW, 3);
const PHONE_ONLY = { id: 'a1', type_name: 'Yard check-up visit', slot_start: AT, slot_start_local: AT.slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', customer_name: 'Pat Green', customer_email: '', customer_phone: '(555) 010-2030', status: 'pending', note: '' };
const WITH_MAIL = { ...PHONE_ONLY, id: 'a2', customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '' };
const editor = (appointments: unknown[] = [], offerings: unknown[] = []) => ({
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: offerings }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/settings': { data: SETTINGS },
  '/bookings/types': { data: { types: [VISIT] } },
  '/bookings/appointments': { data: { appointments, scope: 'upcoming', pending: appointments.length } },
});
const services = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' });
const upcoming = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });

test.describe('Bookings, Dec 6 (builder items 631, 581)', () => {
  test('631: a service’s Edit form has Cancel, which puts the row back with nothing saved', async ({ page }) => {
    const saves: string[] = [];
    await installApp(page, { api: editor() as never });
    await page.route(/\/functions\/v1\/presence\/bookings\/types\/t1$/, (route: Route) => { saves.push(route.request().method()); return route.fulfill(json({ ok: true })); });
    await page.goto('/presence.html#bookings');
    await services(page).getByRole('button', { name: 'Edit' }).click();
    const form = page.locator('#view-bookings .bk-sform');
    await form.getByPlaceholder('Service name (e.g. Consultation)').fill('Something else');
    await expect(form.getByRole('button', { name: 'Save' })).toBeVisible();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#view-bookings .bk-sform')).toHaveCount(0);
    await expect(services(page)).toContainText('Yard check-up visit');
    await expect(services(page)).not.toContainText('Something else');
    await expect(services(page).getByRole('button', { name: 'Edit' })).toBeFocused();
    expect(saves).toEqual([]);
  });

  test('631: ＋ Add a service and Use this close with Cancel too', async ({ page }) => {
    await installApp(page, { api: editor([], [{ id: 'o1', name: 'Lawn feed', price_text: '$40', description: 'Spring feed', is_visible: true }]) as never });
    await page.goto('/presence.html#bookings');
    const add = services(page).getByRole('button', { name: '＋ Add a service' });
    await add.click();
    await services(page).locator('.bk-sform').getByRole('button', { name: 'Cancel' }).click();
    await expect(services(page).locator('.bk-sform')).toHaveCount(0);
    await expect(add).toBeFocused();
    const use = services(page).getByRole('button', { name: 'Use Lawn feed as a booking service' });
    await use.click();
    await services(page).locator('.bk-sform').getByRole('button', { name: 'Cancel' }).click();
    await expect(services(page).locator('.bk-sform')).toHaveCount(0);
    await expect(use).toBeFocused();
  });

  test('581: a booking with only a phone says it isn’t emailed, and Confirm and Cancel say so too', async ({ page }) => {
    await installApp(page, { api: editor([PHONE_ONLY, WITH_MAIL]) as never });
    await page.route(/\/functions\/v1\/presence\/bookings\/appointments\/a1\/confirm$/, (route: Route) => route.fulfill(json({ ok: true, status: 'confirmed' })));
    await answerAsks(page, false);
    await page.goto('/presence.html#bookings');
    await expect(upcoming(page)).toContainText('Confirm the ones waiting, or cancel if plans change. A customer who left an email is emailed either way.');
    await expect(upcoming(page)).not.toContainText('the customer is emailed either way');
    const pat = upcoming(page).locator('div').filter({ hasText: /^Pat Green/ }).first();
    await expect(upcoming(page).locator('.bk-no-email')).toHaveCount(1);
    await expect(upcoming(page).locator('.bk-no-email')).toHaveText('They left no email, so they aren’t emailed when you confirm or cancel. Call or text them on (555) 010-2030.');
    await expect(pat).toBeVisible();
    // Cancel asks in plain words (answered No: nothing sent)
    await upcoming(page).getByRole('button', { name: 'Cancel' }).first().click();
    await expect.poll(() => askedSoFar(page)).toContain('Cancel this booking? They left no email, so let them know yourself.');
    await upcoming(page).getByRole('button', { name: 'Confirm' }).first().click();
    await expect(page.locator('.toast, .dds-toast').first()).toContainText('Confirmed. They left no email, so let them know yourself.');
  });

  test('581: the welcome line typed in Bookings shows on the Book a visit page, in place of the layout’s', async ({ page }) => {
    const SITE = 'https://yard.example';
    const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000581';
    const widget = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book a visit</title></head>
<body><main id="main"><h1>Book a visit</h1><section class="block wrap block-booking"><div class="booking-widget" data-book="${BK}"><p class="bk-intro">Pick a service, then a time. We confirm by email.</p><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section>${bookingScript()}</main></body></html>`;
    let intro = 'Pick a time for a yard check-up';
    await page.route(`${SITE}/**`, (route: Route) => route.fulfill({ status: 200, contentType: 'text/html', body: widget }));
    for (const [path, js] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: js }));   // builder item 471: the widget's script is a file of its own
    await page.route(`${BK}/ticket`, (route: Route) => route.fulfill(json({ ticket: '', wait_s: 0 })));
    await page.route(`${BK}/types`, (route: Route) => route.fulfill(json({ enabled: true, intro, timezone: 'America/Los_Angeles', max_days_ahead: 60, types: [{ id: 't1', name: 'Yard check-up visit', duration_min: 60, price_text: '$65', description: '' }] })));
    await page.goto(`${SITE}/book/`);
    await expect(page.getByRole('button', { name: /Yard check-up visit/ })).toBeVisible();
    await expect(page.locator('.bk-intro')).toHaveText('Pick a time for a yard check-up');
    await expect(page.locator('.bk-intro')).toHaveCount(1);
    // nothing typed in Bookings: the section's own line stays
    intro = '';
    await page.reload();
    await expect(page.getByRole('button', { name: /Yard check-up visit/ })).toBeVisible();
    await expect(page.locator('.bk-intro')).toHaveText('Pick a service, then a time. We confirm by email.');
  });
});
