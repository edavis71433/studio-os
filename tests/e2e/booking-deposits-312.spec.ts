import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, answerAsks, askedSoFar, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';
import { bookingScript, BOOKING_MONTH_JS, BOOKING_MONTH_PATH, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';

// Builder list item 312, part two: a deposit to book, paid straight into the business's own Stripe
// account (Stripe Connect). The owner's Bookings view has a Deposits card: until Stripe Connect is
// switched on, or until the business connects, it says why deposits aren't available, and each
// service's deposit box is shut with the same reason. Connecting goes to Stripe's own pages and back.
// The customer sees the deposit on the site's list of services, pays it on Stripe's page while their
// time is held, and their own booking page shows the held time, the payment settling, and what a
// cancel does with the deposit before they press. Every name and address below is made up.
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)

const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, calendar: { on: false } };
const SAY_OFF = 'Deposits aren’t available yet: Stripe Connect, which lets your business take payments into its own Stripe account, isn’t switched on for Studio OS yet. Bookings come in without a deposit until it is.';
const SAY_CONNECT = 'To take a deposit, connect your business’s own Stripe account first. The money goes straight to it.';
const OFF = { on: false, why: 'connect_off', say: SAY_OFF, connect_ready: false, account: null };
const NOT_CONNECTED = { on: false, why: 'not_connected', say: SAY_CONNECT, connect_ready: true, account: null };
const ON = { on: true, why: null, say: '', connect_ready: true, account: { business_name: 'Marlow Salon', charges_enabled: true, details_submitted: true, payouts_enabled: true, disconnected: false, test: false, checked_at: '2026-11-22T17:00:00Z' } };
const TYPES = [
  { id: 't1', name: 'Haircut', duration_min: 60, price_cents: 8000, price_text: '$80', active: true, pay_url: '', pay_host: '', deposit_cents: 2000, deposit_refund_hours: 24, deposit_text: '$20 deposit', deposit_rule: 'Cancel at least 24 hours before and the deposit is refunded.' },
  { id: 't2', name: 'Color', duration_min: 90, price_cents: 9000, price_text: '$90', active: true, pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '' },
];
const AT = daysFrom(PINNED_NOW, 3);
const HELD = { id: 'a1', type_name: 'Haircut', slot_start: AT, slot_start_local: AT.slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', price_cents: 8000, customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '', note: '', status: 'held', source: 'website', created_at: PINNED_NOW, price_text: '$80', when: 'Wednesday, Nov 25 at 10:00 AM', deposit_state: 'due', deposit_text: 'Waiting for the $20 deposit', hold_until: daysFrom(PINNED_NOW, 0.02) };
const PAID = { ...HELD, id: 'a2', customer_name: 'Sam Rivera', status: 'confirmed', deposit_state: 'paid', deposit_text: '$20 deposit paid', hold_until: undefined };
const editor = (deposits: unknown, appointments: unknown[] = []) => ({
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow Salon', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/settings': { data: { ...SETTINGS, deposits } },
  '/bookings/types': { data: { types: TYPES } },
  '/bookings/appointments': { data: { appointments, scope: 'upcoming', pending: 0 } },
});
const card = (page: Page) => page.locator('#bkDeposits');
const services = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' });

test.describe('deposits in the owner’s Bookings view (item 312)', () => {
  test('Connect not switched on: the card and each service’s deposit box say why, and nothing can be pressed', async ({ page }) => {
    await installApp(page, { api: editor(OFF) as never });
    await page.goto('/presence.html#bookings');
    await expect(card(page)).toContainText(SAY_OFF);
    await expect(card(page).getByRole('button', { name: 'Connect your Stripe' })).toBeHidden();
    await services(page).getByRole('button', { name: 'Edit' }).nth(1).click();   // Color has no deposit
    const form = page.locator('#view-bookings .bk-sform');
    await expect(form.getByLabel('Deposit to book (optional)')).toBeDisabled();
    await expect(form.getByLabel('If they cancel')).toBeDisabled();
    await expect(form).toContainText(SAY_OFF);
  });

  test('not connected yet: the card says so, and Connect goes to Stripe’s own pages', async ({ page }) => {
    await installApp(page, { api: editor(NOT_CONNECTED) as never });
    let pressed = 0;
    await page.route('**/functions/v1/presence/bookings/stripe/connect', (route: Route) => { pressed++; return route.fulfill(json({ url: 'https://connect.stripe.com/setup/e/acct_Fake312/s1' })); });
    await page.route('https://connect.stripe.com/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title><h1>Stripe onboarding</h1>' }));
    await page.goto('/presence.html#bookings');
    await expect(card(page)).toContainText(SAY_CONNECT);
    await card(page).getByRole('button', { name: 'Connect your Stripe' }).click();
    await page.waitForURL('https://connect.stripe.com/setup/e/acct_Fake312/s1');
    expect(pressed).toBe(1);
  });

  test('back from Stripe: the card reads the account, says it’s connected, and takes the mark off the address', async ({ page }) => {
    await installApp(page, { api: editor(NOT_CONNECTED) as never });
    let refreshed = 0;
    await page.route('**/functions/v1/presence/bookings/stripe/refresh', (route: Route) => { refreshed++; return route.fulfill(json(ON)); });
    await page.goto('/presence.html?stripe=back#bookings');
    await expect(card(page)).toContainText('Connected to Marlow Salon. A deposit goes straight to your own Stripe account, and Stripe pays it out to your bank.');
    await expect(card(page).getByRole('link', { name: 'Open your Stripe' })).toHaveAttribute('href', 'https://dashboard.stripe.com/');
    expect(refreshed).toBe(1);
    expect(new URL(page.url()).searchParams.get('stripe')).toBeNull();
    expect(new URL(page.url()).hash).toBe('#bookings');
  });

  test('connected: a service’s deposit and its rule save; the row says it; Disconnect asks first', async ({ page }) => {
    await installApp(page, { api: editor(ON) as never });
    await answerAsks(page, true);
    const patches: any[] = [];
    let off = 0;
    await page.route('**/functions/v1/presence/bookings/types/t2', (route: Route) => { if (route.request().method() !== 'PATCH') return route.fallback(); const b = route.request().postDataJSON(); patches.push(b); return route.fulfill(json({ id: 't2', ...b })); });
    await page.route('**/functions/v1/presence/bookings/stripe/disconnect', (route: Route) => { off++; return route.fulfill(json({ ...NOT_CONNECTED, why: 'disconnected', say: 'Your Stripe account is disconnected, so bookings come in without a deposit. Connect it again to take deposits.' })); });
    await page.goto('/presence.html#bookings');
    await expect(services(page)).toContainText('60 min · $80 · $20 deposit');
    await services(page).getByRole('button', { name: 'Edit' }).nth(1).click();
    const form = page.locator('#view-bookings .bk-sform');
    await expect(form).toContainText('Paid when they book, straight into your Stripe account. Their time is held 30 minutes while they pay.');
    await form.getByLabel('Deposit to book (optional)').fill('25');
    await form.getByLabel('If they cancel').selectOption({ label: 'Refunded if they cancel at least 2 days before' });
    await form.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toEqual({ name: 'Color', duration_min: 90, description: '', price_cents: 9000, deposit_cents: 2500, deposit_refund: 'hours', deposit_refund_hours: 48 });
    await card(page).getByRole('button', { name: 'Disconnect' }).click();
    await expect(card(page)).toContainText('Your Stripe account is disconnected');
    expect(off).toBe(1);
    expect((await askedSoFar(page))[0]).toContain('Stop taking deposits with this Stripe account?');
  });

  test('the appointments: a held time waits for its deposit; cancelling a paid one says it’s refunded', async ({ page }) => {
    await installApp(page, { api: editor(ON, [HELD, PAID]) as never });
    await answerAsks(page, true);
    await page.route('**/functions/v1/presence/bookings/appointments/a2/cancel', (route: Route) => route.fulfill(json({ ok: true, status: 'canceled', deposit: 'refunded', message: 'Canceled. The customer was emailed, and their $20 deposit was refunded.' })));
    await page.goto('/presence.html#bookings');
    const list = page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });
    const held = list.locator('> div > div').filter({ hasText: 'Lee Park' });
    await expect(held).toContainText('Paying the deposit');
    await expect(held).toContainText('Waiting for the $20 deposit');
    await expect(held.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
    const paid = list.locator('> div > div').filter({ hasText: 'Sam Rivera' });
    await expect(paid).toContainText('$20 deposit paid');
    await paid.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'their $20 deposit was refunded' }).first()).toBeVisible();
    expect((await askedSoFar(page))[0]).toBe('Cancel this booking? The customer will be emailed, and their deposit refunded in full.');
  });

  test('678: a paid booking with only a phone number: neither the question nor the answer promises an email', async ({ page }) => {
    await installApp(page, { api: editor(ON, [{ ...PAID, customer_email: '', customer_phone: '(555) 010-2030' }]) as never });
    await answerAsks(page, true);
    const said = 'Canceled, and their $20 deposit was refunded. They left no email, so let them know yourself.';
    await page.route('**/functions/v1/presence/bookings/appointments/a2/cancel', (route: Route) => route.fulfill(json({ ok: true, status: 'canceled', deposit: 'refunded', message: said })));
    await page.goto('/presence.html#bookings');
    const list = page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });
    await list.locator('> div > div').filter({ hasText: 'Sam Rivera' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: said }).first()).toBeVisible();
    expect((await askedSoFar(page))[0]).toBe('Cancel this booking? Their deposit is refunded in full. They left no email, so let them know yourself.');
  });

  // Both are things the studio has to do. They were said as a success, green and gone in three seconds, and the row kept only the refund.
  test('678: an email that didn’t go and a refund Stripe didn’t take: said as failures, and the booking’s row goes on saying both', async ({ page }) => {
    await installApp(page, { api: editor(ON, [PAID]) as never });
    await answerAsks(page, true);
    const told_text = 'Our email to them didn’t go, so let them know yourself.', deposit_text = '$20 deposit: refund it in your Stripe';
    const said = `Canceled. ${told_text} Stripe didn’t take the refund of their $20 deposit: refund it in your Stripe.`;
    await page.route('**/functions/v1/presence/bookings/appointments/a2/cancel', (route: Route) => route.fulfill(json({ ok: true, status: 'canceled', deposit: 'refund_failed', message: said, appointment: { ...PAID, status: 'canceled', deposit_state: 'refund_failed', deposit_text, told_text } })));
    await page.goto('/presence.html#bookings');
    const row = page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' }).locator('> div > div').filter({ hasText: 'Sam Rivera' });
    await row.getByRole('button', { name: 'Cancel' }).click();
    const toast = page.locator('.dds-toast').filter({ hasText: said });
    await expect(toast).toHaveClass(/\berr\b/);
    await expect(toast).toHaveCount(0, { timeout: 15_000 });
    await expect(row.getByText(told_text)).toBeVisible();
    await expect(row.getByText(deposit_text)).toBeVisible();
    await expect(row.getByText('Canceled', { exact: true })).toBeVisible();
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
const CHECKOUT = 'https://checkout.stripe.com/c/pay/cs_test_Fake312';
const HELD_MSG = `One more step: pay the $20 deposit to book Haircut on Wednesday, Nov 25 at 10:00 AM. The time is held for you until 10:31 AM. If it isn’t paid by then, the time goes back and nothing is charged. Cancel at least 24 hours before and the deposit is refunded.`;

test.describe('the deposit on the site’s booking widget (item 312)', () => {
  test('the service says its deposit; booking holds the time and offers Stripe’s page, with no “booked” tick', async ({ page }) => {
    const sent: any[] = [];
    await page.route(`${BK}/ticket`, (route) => answer(route, 200, { data: { ticket: '1800000000.' + 'a'.repeat(32), wait_s: 3 } }));
    await page.route(`${BK}/types`, (route) => answer(route, 200, { data: { enabled: true, timezone: 'UTC', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000312', name: 'Haircut', duration_min: 60, price_text: '$80', description: '', deposit_text: '$20 deposit to book' }] } }));
    await page.route(`${BK}/days?**`, (route) => route.abort('connectionrefused'));
    await page.route(`${BK}/slots?**`, (route) => answer(route, 200, { data: { date: day, duration_min: 60, slots: [`${day}T10:00`] } }));
    await page.route(BK, (route) => { if (route.request().method() === 'OPTIONS') return preflight(route); sent.push(route.request().postDataJSON()); return answer(route, 200, { data: { ok: true, status: 'held', message: HELD_MSG, pay: { url: CHECKOUT, label: 'Pay the $20 deposit', host: 'checkout.stripe.com' } } }); });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: bookingPage }));
    for (const [path, js] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: js }));   // builder item 471: the widget's script is a file of its own
    await page.route(`${SITE}${BOOKING_MONTH_PATH}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_MONTH_JS }));
    await page.goto(`${SITE}/book/`);
    await expect(page.getByRole('button', { name: /Haircut/ })).toContainText('60 min · $80 · $20 deposit to book');
    await page.getByRole('button', { name: /Haircut/ }).click();
    await page.locator('.bk-date').fill(day);
    await page.getByRole('button', { name: '10:00 AM' }).click();
    await page.getByLabel('Your name').fill('Lee Park');
    await page.getByLabel('Email').fill('lee@customer.example');
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(page.locator('.bk-done-msg')).toHaveText(HELD_MSG);
    await expect(page.locator('.bk-done-ic')).toHaveCount(0);
    await expect(page.locator('.bk-done').getByRole('link', { name: 'Pay the $20 deposit' })).toHaveAttribute('href', CHECKOUT);
    expect(sent).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

// ── the customer's own booking page ──────────────────────────────────────────
const PROD = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage';
const T = 'b1000000-0000-4000-8000-000000000312.' + 'a'.repeat(32);
const VIEW = { business: 'Marlow Salon', service: 'Haircut', when: 'Wednesday, Nov 25 at 10:00 AM', date: day, today: '2026-11-22', max_days_ahead: 60, duration_min: 60, price: '$80', reach: { tel: '(555) 123-4567', mail: 'hello@salon.example' }, site_url: 'https://salon.example' };
const HELD_VIEW = { ...VIEW, status: 'held', state: 'held', can_move: false, calendar: null, pay: { url: CHECKOUT, label: 'Pay the $20 deposit', host: 'checkout.stripe.com' }, deposit: { amount: '$20', state: 'due', rule: 'Cancel at least 24 hours before and the deposit is refunded.', held_until: '10:31 AM', on_cancel: null } };
const BOOKED_VIEW = { ...VIEW, status: 'confirmed', state: 'open', can_move: true, calendar: null, pay: null, deposit: { amount: '$20', state: 'paid', rule: 'Cancel at least 24 hours before and the deposit is refunded.', held_until: '', on_cancel: 'If you cancel now, your $20 deposit is refunded.' } };
async function openManage(page: Page, views: unknown[], query = '', onPost: (b: any) => [number, unknown] = () => [200, { data: { ok: true } }]) {
  const posts: any[] = [];
  let n = 0;
  await page.route(`${PROD}?**`, (route) => answer(route, 200, { data: views[Math.min(n++, views.length - 1)] }));
  await page.route(PROD, (route) => { const b = route.request().postDataJSON(); posts.push(b); const [s, body] = onPost(b); return answer(route, s, body); });
  await page.goto(`/booking.html?t=${T}${query}`);
  return posts;
}

test.describe('the deposit on the customer’s booking page (item 312)', () => {
  test('a held time: pay the deposit in this tab, or let it go (asked first; nothing is charged)', async ({ page }) => {
    const posts = await openManage(page, [HELD_VIEW, { ...VIEW, status: 'canceled', state: 'canceled', calendar: null, pay: null, deposit: { ...HELD_VIEW.deposit, state: 'released' } }], '&left=1', () => [200, { data: { ok: true, status: 'canceled', message: 'Let go. Nothing was charged, and the time is free for someone else.' } }]);
    await expect(page.getByRole('heading', { name: 'Pay the deposit to book this time' })).toBeVisible();
    await expect(page.locator('.note')).toHaveText('You left the payment page, so the deposit isn’t paid yet.');
    await expect(page.locator('main')).toContainText('The time is held for you until 10:31 AM. If the deposit isn’t paid by then, the time goes back and nothing is charged.');
    await expect(page.locator('.msg')).toContainText('Deposit: $20, not paid yet');
    const pay = page.getByRole('link', { name: 'Pay the $20 deposit' });
    await expect(pay).toHaveAttribute('href', CHECKOUT);
    expect(await pay.getAttribute('target')).toBeNull();
    await page.getByRole('button', { name: 'Let this time go' }).click();
    await expect(page.getByRole('heading', { name: 'Let this time go?' })).toBeVisible();
    await expect(page.locator('main')).toContainText('Nothing is charged, and the time is free for someone else.');
    expect(posts).toHaveLength(0);
    await page.getByRole('button', { name: 'Yes, let it go' }).click();
    await expect(page.getByRole('heading', { name: 'This booking was canceled' })).toBeVisible();
    await expect(page.locator('.note')).toHaveText('Let go. Nothing was charged, and the time is free for someone else.');
    expect(posts).toEqual([{ t: T, action: 'cancel' }]);
  });

  test('back from Stripe, paid: “confirming” while it settles, then the booking with thanks', async ({ page }) => {
    await openManage(page, [HELD_VIEW, BOOKED_VIEW], '&paid=1');
    await expect(page.getByRole('heading', { name: 'Confirming your payment…' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your booking' })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.note')).toHaveText('Thank you: your deposit is paid and your booking is made. A confirmation is on its way.');
    await expect(page.locator('.msg')).toContainText('Deposit: $20 paid');
  });

  test('cancelling a booking with a paid deposit says first what happens to the deposit', async ({ page }) => {
    const posts = await openManage(page, [{ ...BOOKED_VIEW, deposit: { ...BOOKED_VIEW.deposit, on_cancel: 'If you cancel now, the $20 deposit isn’t refunded. Cancel at least 24 hours before and the deposit is refunded.' } }]);
    await page.getByRole('button', { name: 'Cancel booking' }).click();
    await expect(page.getByRole('heading', { name: 'Cancel this booking?' })).toBeVisible();
    await expect(page.locator('.note')).toHaveText('If you cancel now, the $20 deposit isn’t refunded. Cancel at least 24 hours before and the deposit is refunded.');
    expect(posts).toHaveLength(0);
  });
});
