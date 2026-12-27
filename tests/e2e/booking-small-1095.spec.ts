import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { bookingScript, withBookingData, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';
import { BLOCK_CSS } from '../../supabase/functions/presence/lib/site_blocks';

// Builder item 1095: small things around booking, each seen where it is met. What the server says (which of the two hours in
// November, a site hosted elsewhere, the days beside a special date) is in tests/presence/booking_small_1095_test.mjs, and the
// line under the hours in booking-hours-978.spec.ts. Names are made up.
const SITE = 'https://salon.example', BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000001095';
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ data }) });
const OFFER = { enabled: true, intro: '', timezone: 'America/Los_Angeles', zone: 'Pacific time', today: '2026-12-21', max_days_ahead: 60, types: [{ id: 't1', name: 'Haircut', duration_min: 60, price_text: '$80', description: '' }] };
const PAY = 'https://checkout.stripe.com/c/pay/cs_test_Fake1095';
test.beforeEach(({ page }) => pinClock(page, '2026-12-21T18:00:00Z', { ticking: true }));

test('the booking form: its trap is there for a robot and nobody else, and the Pay button has room above it', async ({ page }) => {
  const sent: Array<Record<string, unknown>> = [];
  const html = withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Book</title>
<style>:root{--soft:#555;--accent:#5b3fa0;--line:#ccc}body,p{margin:0;font:16px/1.5 system-ui}main{padding:0 16px}.btn{display:inline-block;padding:12px 20px;background:#5b3fa0;color:#fff}${BLOCK_CSS}</style></head>
<body><main id="main"><h1>Book</h1><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"></div></div></main>${bookingScript()}</body></html>`, OFFER);
  await page.route(`${SITE}/**`, (r: Route) => { const js = BOOKING_FILES[new URL(r.request().url()).pathname]; return r.fulfill({ status: 200, contentType: js ? 'text/javascript' : 'text/html', body: js || html }); });
  await page.route(`${BK}/**`, (r: Route) => {
    const what = new URL(r.request().url()).pathname.split('/').pop();
    return r.fulfill(json(what === 'types' ? OFFER : what === 'ticket' ? { ticket: '1.abc', wait_s: 0 } : what === 'days' ? { today: '2026-12-21', open: ['2026-12-28'], next: '2026-12-28T09:00', last: '2027-02-19' } : { slots: ['2026-12-28T09:00'] }));
  });
  await page.route(BK, (r: Route) => { sent.push(r.request().postDataJSON()); return r.fulfill(json({ ok: true, status: 'held', message: 'One more step: pay the $20 deposit to book Haircut. The time is held for you until 10:31 AM.', pay: { url: PAY, label: 'Pay the $20 deposit' } })); });
  await page.goto(`${SITE}/book/`);
  await page.getByRole('button', { name: /Haircut/ }).click();
  await page.getByRole('button', { name: /at 9:00 AM$/ }).click();   // Next opening
  await page.getByRole('button', { name: '9:00 AM', exact: true }).click();
  // everything a screen reader can reach there has a name; the trap is still in the form, off the keyboard's way
  const names = await page.locator('.bk-form').ariaSnapshot();
  expect(names.match(/- textbox.*/g)!.map((l) => l.replace(/^- textbox ?|:$/g, ''))).toEqual(['"Your name"', '"Email"', '"Phone"', '"Anything we should know?"']);
  await expect(page.locator('.bk-form input[name=_hp]')).toHaveAttribute('tabindex', '-1');
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.getByLabel('Your name').fill('Lee Park');
  await page.getByLabel('Email').fill('lee@customer.example');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  const pay = page.getByRole('link', { name: 'Pay the $20 deposit' });
  await expect(pay).toBeVisible();
  expect(sent.map((b) => b._hp)).toEqual(['']);
  const line = (await page.locator('.bk-done-msg').boundingBox())!, button = (await pay.boundingBox())!;
  expect(button.y - line.y - line.height, 'room between the words and the button').toBeGreaterThanOrEqual(12);
});

// ── the customer's own page for a booking ──
const PROD = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage', T = 'b1000000-0000-4000-8000-000000001095.' + 'a'.repeat(32);
async function mine(page: Page): Promise<void> {
  await page.route(`${PROD}?**`, (r) => r.fulfill(json({ business: 'Marlow Salon', service: 'Haircut', when: 'Tuesday, Jan 5 at 10:00 AM Pacific time', status: 'confirmed', state: 'open', can_move: true, date: '2027-01-05', today: '2026-12-21', max_days_ahead: 60, duration_min: 60, price: '$40', reach: {}, calendar: null })));
  await page.route(`${PROD}/slots?**`, (r) => r.fulfill(json({ date: '2027-01-06', slots: ['09:00', '10:00', '11:30', '12:00', '13:30', '16:30'].map((t) => `2027-01-06T${t}`) })));
  await page.goto(`/booking.html?t=${T}`);
  await page.getByRole('button', { name: 'Pick another time' }).click();
}
const scheme = (l: Locator) => l.evaluate((e) => getComputedStyle(e).colorScheme);

test('moving a booking: every time stands on one line in its button @layout', async ({ page }) => {
  await mine(page);
  await page.getByLabel('Day').fill('2027-01-06');
  const times = page.locator('.slots button');
  await expect(times).toHaveText(['9:00 AM', '10:00 AM', '11:30 AM', '12:00 PM', '1:30 PM', '4:30 PM']);
  // as wide as the device, and 360 wide, a common phone: there three columns leave the least room, whatever the font
  for (const width of [page.viewportSize()!.width, 360]) {
    await page.setViewportSize({ width, height: 740 });
    const lines = await times.evaluateAll((all) => all.map((b) => { const r = document.createRange(); r.selectNodeContents(b); const box = b.getBoundingClientRect(), t = r.getBoundingClientRect(); return [r.getClientRects().length, t.left >= box.left + 2 && t.right <= box.right - 2, box.height >= 44]; }));
    expect(lines, `${width} wide`).toEqual(lines.map(() => [1, true, true]));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} wide: fits the screen`).toBe(true);
  }
});

// ── the app in dark ──
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: [{ open: '09:00', close: '17:00' }] }));
const NINE = [{ start: '09:00', end: '17:00' }];
async function editor(page: Page, hash: string): Promise<void> {
  await installApp(page, { api: {
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
    '/site': { data: {
      site: { id: 's1', status: 'ready', edition: 'presence', custom_domain: null, template_slug: 'harbor', last_published_at: null, netlify_site_id: null },
      identity: { business_name: 'Marlow Salon' }, location: { address_line1: '1 Example St', city: 'Burbank', region: 'CA', postal_code: '91502', timezone: 'America/Los_Angeles', hours: WEEK, hours_mode: '', second_location: null },
      location_fields: ['second_location', 'goes_to_customers', 'hours_mode'], voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
    } },
    '/bookings/settings': { data: { enabled: true, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, hours_from: 'own', weekly: [[], NINE, NINE, NINE, NINE, NINE, []] } },
    '/bookings/types': { data: { types: [] } }, '/bookings/appointments': { data: { appointments: [], more: 0 } },
  } as never });
  await page.goto(`/presence.html${hash}`);
}
/** How bright the brightest thing drawn inside a box is, 0 to 255. Safari on a computer draws a switched-off box's words in a
 *  colour of its own, which no style says, so it is read off a picture of it. (An iPhone keeps the page's colour: seen in the
 *  iPhone 17 Simulator, iOS 27.) */
async function brightest(page: Page, box: Locator): Promise<number> {
  await box.scrollIntoViewIfNeeded();
  const png = (await box.screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const e = Math.ceil(4 * devicePixelRatio), d = g.getImageData(e, e, img.width - 2 * e, img.height - 2 * e).data;   // inside the border
    let top = 0; for (let i = 0; i < d.length; i += 4) top = Math.max(top, 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    return Math.round(top);
  }, png);
}

test.describe('in dark', () => {
  test.use({ colorScheme: 'dark' });

  test('a closed day’s times can be read, in the Hours card and in Bookings', async ({ page, browserName }) => {
    test.skip(browserName !== 'webkit', 'Safari’s own way with a switched-off box');
    await editor(page, '#business');
    const card = page.locator('#hoursGrid .hrow[data-day=sun] input[type=time]').first();
    await expect(card).toBeDisabled();
    expect(await brightest(page, card)).toBeGreaterThan(110);
    await page.goto('about:blank'); await page.goto('/presence.html#bookings');
    const own = page.locator('#bkHoursCard .hrow[data-day=sun] input[type=time]').first();
    await expect(own).toBeDisabled();
    expect(await brightest(page, own)).toBeGreaterThan(110);
  });

  test('the little clock and calendar are drawn for a dark page, and the rest of it is left alone', async ({ page }) => {
    await editor(page, '#business');
    const time = page.locator('#hoursGrid input[type=time]').first();
    await expect(time).toBeVisible();
    expect(await scheme(time)).toBe('dark');
    // a page that is dark by choice, and one that is light by choice on a computer in dark
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    expect(await scheme(time)).toBe('light');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await scheme(time)).toBe('dark');
    // nothing else: scroll bars, menus and boxes of words keep the look they have
    expect(await page.evaluate(() => [...document.querySelectorAll('html, body, select, textarea, button, input:not([type^=date]):not([type=time])')].filter((e) => getComputedStyle(e).colorScheme !== 'normal').length)).toBe(0);
    await mine(page);
    expect(await scheme(page.getByLabel('Day'))).toBe('dark');
  });
});

test('in light the little icons stay as they were', async ({ page }) => {
  await editor(page, '#business');
  const time = page.locator('#hoursGrid input[type=time]').first();
  await expect(time).toBeVisible();
  expect(['normal', 'light']).toContain(await scheme(time));
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  expect(await scheme(time)).toBe('dark');
});

// ── the client's portal ──
test('the portal has a main part a screen reader can go to, with the page in it, and its day box in dark', async ({ page }) => {
  const STUDIO = 'cccccccc-3333-4333-8333-cccccccccccc', PID = '11111111-1111-4111-8111-111111111111';
  await page.emulateMedia({ colorScheme: 'dark' });
  await installApp(page, { api: {
    '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null } } },
    '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
    [`/client/projects/${PID}/messages`]: { data: [] },
    '/client/book': { data: { site_id: STUDIO, open: true } },
    [`/book/${STUDIO}/types`]: { data: { enabled: true, timezone: 'America/Los_Angeles', today: '2026-12-21', max_days_ahead: 30, types: [{ id: 'bt1', name: 'Intro call', duration_min: 30 }] } },
  } as never });
  await page.goto('/client.html#messages');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('main').locator('#mbook')).toBeVisible();
  await expect(page.getByRole('main').getByRole('navigation')).toHaveCount(0);
  await page.route(`**/functions/v1/presence/book/${STUDIO}/days**`, (r) => r.fulfill({ status: 500, body: '' }));
  await page.route(`**/functions/v1/presence/book/${STUDIO}/slots**`, (r) => r.fulfill(json({ slots: [] })));
  await page.locator('#mbook').click();
  await page.getByRole('button', { name: 'Choose' }).click();
  await settled(page);
  expect(await scheme(page.locator('#bk-date'))).toBe('dark');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  expect(await scheme(page.locator('#bk-date'))).toBe('normal');
});
