import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';
import { bookingScript, BOOKING_MONTH_JS, BOOKING_MONTH_PATH, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';

// Builder list item 312, part one: a bookable service can carry a link where its customers pay
// (the business's own Stripe, Square or PayPal payment link). The owner pastes it into the
// service's form; the customer sees a Pay online button once the booking is confirmed, on the
// site's "you're booked" and on their own booking page. Every name and link below is made up.
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
const toast = (page: Page, text: string) => page.locator('.dds-toast, .toast').filter({ hasText: text }).first();
const PAY = 'https://buy.stripe.com/test_haircut';
// builder item 421: the fixtures hold dates, so every page's clock is pinned (a Sunday morning, Pacific)
test.beforeEach(async ({ page }) => { await pinClock(page); });

// ── the owner's service form ─────────────────────────────────────────────────
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const TYPES = [
  { id: 't1', name: 'Haircut', duration_min: 60, price_cents: 4000, price_text: '$40', active: true, pay_url: PAY, pay_host: 'buy.stripe.com' },
  { id: 't2', name: 'Color', duration_min: 90, price_cents: 9000, price_text: '$90', active: true, pay_url: '', pay_host: '' },
];
const EDITOR = {
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow Salon', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/settings': { data: { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, calendar: { on: false } } },
  '/bookings/types': { data: { types: TYPES } },
  '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0 } },
};

test.describe('a service’s pay link, in the owner’s Bookings view (item 312)', () => {
  test('each service says where its link goes, and a link pasted into the form is saved', async ({ page }) => {
    await installApp(page, { api: EDITOR as never });
    const patches: any[] = [];
    await page.route('**/functions/v1/presence/bookings/types/t*', (route: Route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      const b = route.request().postDataJSON(); patches.push(b);
      return route.fulfill(json({ id: 't2', ...b }));
    });
    await page.goto('/presence.html#bookings');
    const rows = page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' });
    await expect(rows).toContainText('60 min · $40 · pay link to buy.stripe.com');
    await expect(rows).toContainText('90 min · $90');
    await expect(rows).not.toContainText('90 min · $90 · pay link');
    // Color has none: paste one in
    await rows.getByRole('button', { name: 'Edit' }).nth(1).click();
    const form = page.locator('#view-bookings .bk-sform');
    const box = form.getByLabel('Pay link (optional)');
    await expect(box).toHaveValue('');
    await expect(form).toContainText('Customers see a Pay online button once their booking is confirmed, on screen and in the confirmation email.');
    await box.fill('https://square.link/u/ColorTime');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toEqual({ name: 'Color', duration_min: 90, description: '', price_cents: 9000, pay_url: 'https://square.link/u/ColorTime' });
  });

  test('an unchanged link isn’t sent again, an emptied one is sent empty, and a refused one says why', async ({ page }) => {
    await installApp(page, { api: EDITOR as never });
    const patches: any[] = [];
    let refuse = false;
    await page.route('**/functions/v1/presence/bookings/types/t1', (route: Route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      const b = route.request().postDataJSON(); patches.push(b);
      if (refuse) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'validation', field: 'pay_url', message: 'A pay link is a web address that starts with https://, like the payment link Stripe, Square or PayPal gives you.' }) });
      return route.fulfill(json({ id: 't1', ...b }));
    });
    await page.goto('/presence.html#bookings');
    const rows = page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' });
    await rows.getByRole('button', { name: 'Edit' }).first().click();
    let form = page.locator('#view-bookings .bk-sform');
    await expect(form.getByLabel('Pay link (optional)')).toHaveValue(PAY);
    await form.getByLabel('Duration (minutes)').fill('45');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).not.toHaveProperty('pay_url');   // the link wasn't touched: left as it is
    await expect(form).toHaveCount(0);   // the answer is in and its row is back: the first Edit is this service's again, not the next one's
    await rows.getByRole('button', { name: 'Edit' }).first().click();
    form = page.locator('#view-bookings .bk-sform');
    await expect(form.getByLabel('Pay link (optional)')).toHaveValue(PAY);   // the next Edit still knows it
    refuse = true;
    await form.getByLabel('Pay link (optional)').fill('http://pay.example/haircut');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(toast(page, 'A pay link is a web address that starts with https://')).toBeVisible();
    await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
    refuse = false;
    await form.getByLabel('Pay link (optional)').fill('');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => patches.length).toBe(3);
    expect(patches[2].pay_url).toBe('');
  });
});

// ── the site's booking widget ────────────────────────────────────────────────
const SITE = 'https://shop.example';
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000312';
const WIDGET = `<section class="block wrap block-booking"><h2>Book online</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section>`;
const bookingPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Book</title></head>
<body data-reach-tel="(555) 123-4567" data-reach-mail="hello@shop.example"><main id="main"><h1>Book</h1>${WIDGET}${bookingScript()}</main></body></html>`;
const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const preflight = (route: Route) => route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, accept', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
const day = daysFrom(PINNED_NOW, 3).slice(0, 10);

async function bookWith(page: Page, booked: unknown) {
  await page.route(`${BK}/ticket`, (route) => answer(route, 200, { data: { ticket: '1800000000.' + 'a'.repeat(32), wait_s: 3 } }));
  await page.route(`${BK}/types`, (route) => answer(route, 200, { data: { enabled: true, timezone: 'UTC', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000312', name: 'Haircut', duration_min: 60, price_text: '$40', description: '' }] } }));
  await page.route(`${BK}/days?**`, (route) => route.abort('connectionrefused'));   // the date box, as when the month can't load
  await page.route(`${BK}/slots?**`, (route) => answer(route, 200, { data: { date: day, duration_min: 60, slots: [`${day}T10:00`] } }));
  await page.route(BK, (route) => (route.request().method() === 'OPTIONS' ? preflight(route) : answer(route, 200, { data: booked })));
  await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: bookingPage }));
  for (const [path, js] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: js }));   // builder item 471: the widget's script is a file of its own
  await page.route(`${SITE}${BOOKING_MONTH_PATH}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_MONTH_JS }));
  await page.goto(`${SITE}/book/`);
  await page.getByRole('button', { name: /Haircut/ }).click();
  await page.locator('.bk-date').fill(day);
  await page.getByRole('button', { name: '10:00 AM' }).click();
  await page.getByLabel('Your name').fill('Sam Rivera');
  await page.getByLabel('Email').fill('sam@customer.example');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
}

test.describe('the pay link on the site’s “you’re booked” (item 312)', () => {
  test('a confirmed booking shows a Pay online button that opens the business’s payment page on its own', async ({ page }) => {
    await bookWith(page, { ok: true, status: 'confirmed', message: 'You’re booked for Haircut. A confirmation is on its way. You can pay online now.', pay: { url: PAY, label: 'Pay online', host: 'buy.stripe.com' } });
    await expect(page.locator('.bk-done-msg')).toHaveText('You’re booked for Haircut. A confirmation is on its way. You can pay online now.');
    const pay = page.locator('.bk-done').getByRole('link', { name: 'Pay online' });
    await expect(pay).toHaveAttribute('href', PAY);
    await expect(pay).toHaveAttribute('target', '_blank');
    await expect(pay).toHaveAttribute('rel', 'noopener');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);   // fits a phone
  });

  test('a link that isn’t https:// is never drawn, and a booking without one shows no button', async ({ page }) => {
    await bookWith(page, { ok: true, status: 'confirmed', message: 'You’re booked for Haircut.', pay: { url: 'javascript:alert(1)', label: 'Pay online' } });
    await expect(page.locator('.bk-done-msg')).toHaveText('You’re booked for Haircut.');
    await expect(page.locator('.bk-done').getByRole('link', { name: 'Pay online' })).toHaveCount(0);
  });
});

// ── the customer's own booking page ──────────────────────────────────────────
const PROD = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage';
const T = 'b1000000-0000-4000-8000-000000000312.' + 'a'.repeat(32);
const BOOKING = { business: 'Marlow Salon', service: 'Haircut', when: 'Tuesday, Nov 17 at 10:00 AM', status: 'confirmed', state: 'open', can_move: true, date: '2026-11-17', today: '2026-11-11', max_days_ahead: 60, duration_min: 60, price: '$40', reach: { tel: '(555) 123-4567', mail: 'hello@salon.example' }, calendar: null, site_url: 'https://salon.example' };

test.describe('the pay link on the customer’s booking page (item 312)', () => {
  test('a confirmed booking’s page has the Pay online button and says where it goes', async ({ page }) => {
    await page.route(`${PROD}?**`, (route) => answer(route, 200, { data: { ...BOOKING, pay: { url: PAY, label: 'Pay online', host: 'buy.stripe.com' } } }));
    await page.goto(`/booking.html?t=${T}`);
    await expect(page.getByRole('heading', { name: 'Your booking' })).toBeVisible();
    const pay = page.getByRole('link', { name: 'Pay online' });
    await expect(pay).toHaveAttribute('href', PAY);
    await expect(pay).toHaveAttribute('target', '_blank');
    await expect(page.locator('main')).toContainText('It opens buy.stripe.com.');
    const box = await pay.boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(44);   // a finger's size
  });

  test('no link, no button', async ({ page }) => {
    await page.route(`${PROD}?**`, (route) => answer(route, 200, { data: { ...BOOKING, pay: null } }));
    await page.goto(`/booking.html?t=${T}`);
    await expect(page.getByRole('button', { name: 'Cancel booking' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pay online' })).toHaveCount(0);
  });
});
