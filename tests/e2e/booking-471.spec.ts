import { test, expect, Route } from '@playwright/test';
import { pinClock } from './helpers/clock';
import { bookingScript, BOOKING_MONTH_JS, BOOKING_MONTH_PATH, withBookingData, BOOKING_FILES, BOOKING_PATH } from '../../supabase/functions/presence/lib/site_send';

// Builder items 471, 580 and 602 (its booking half): a visit booked on a gardener's site, as a
// visitor does it. The page carries what the form offers (a publish writes it in); since builder item 830
// the form asks the server first what can be booked, and the time ticket waits until the form is touched;
// on Nov 27 the calendar opens on December; the times say the
// day; a business that goes to its customers asks where to come; and after Confirm booking the
// thank-you is where the visitor is looking, with the day and the time.
const SITE = 'https://yard.example';
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000471';
const OFFER = { enabled: true, intro: 'Pick a service, then a time.', timezone: 'America/Los_Angeles', max_days_ahead: 60, goes_out: true, types: [{ id: 't1', name: 'Yard check-up visit', duration_min: 60, price_text: '$65', description: '' }] };
const PAGE = withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Book a visit</title>
<style>html{scroll-padding-top:12px}body{margin:0;font:16px system-ui}main{padding:0 16px}.bk-day,.bk-slot,.bk-service,.bk-next-btn{min-height:40px}.below{min-height:1600px;background:#eef}</style></head>
<body><main id="main"><h1>Book a visit</h1><section class="block wrap block-booking"><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><p class="bk-intro">Pick a service, then a time.</p><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section>
<section class="below"><h2>What you can book</h2><p>Lawn care, planting and clean-ups.</p></section></main>${bookingScript()}</body></html>`, OFFER);
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

test('a booking: what can be booked asked first, the ticket on a touch, December opens, the day is named, the address asked, the thank-you in view @layout', async ({ page }) => {
  await pinClock(page, '2026-11-27T18:00:00Z', { ticking: true });   // Friday Nov 27, 10am in Los Angeles: the month's last week
  const asked: string[] = [];
  let booked: Record<string, unknown> | null = null;
  await page.route(`${SITE}/**`, (r: Route) => {
    const path = new URL(r.request().url()).pathname;
    if (BOOKING_FILES[path]) return r.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] });   // the widget's script and its month file
    return r.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
  });
  await page.route(`${BK}/**`, (r: Route) => {
    const u = new URL(r.request().url());
    asked.push(u.pathname.split('/').pop() || '');
    if (u.pathname.endsWith('/ticket')) return r.fulfill(json({ ticket: '1.abc', wait_s: 0 }));
    if (u.pathname.endsWith('/types')) return r.fulfill(json(OFFER));
    if (u.pathname.endsWith('/days')) {
      const from = u.searchParams.get('from') || '';
      return r.fulfill(json({ today: '2026-11-27', open: from.startsWith('2026-12') ? ['2026-12-26', '2026-12-28'] : ['2026-11-30'], next: '2026-11-30T09:00', last: '2027-01-26' }));
    }
    if (u.pathname.endsWith('/slots')) return r.fulfill(json({ slots: ['2026-12-26T10:00', '2026-12-26T11:00'] }));
    return r.fulfill(json({}));
  });
  await page.route(BK, (r: Route) => { booked = JSON.parse(r.request().postData() || '{}'); return r.fulfill(json({ ok: true, status: 'confirmed', message: 'You’re booked for Yard check-up visit — Saturday, Dec 26 at 10:00 AM. A confirmation is on its way to dana@example.com.' })); });
  await page.goto(`${SITE}/book-a-visit/`);

  const service = page.getByRole('button', { name: /Yard check-up visit/ });
  await expect(service).toBeVisible();
  expect(asked, 'before a touch only what can be booked is asked (builder item 830), never the time ticket').toEqual(['types']);

  await service.click();
  await expect.poll(() => asked.includes('ticket')).toBe(true);   // the first touch asks for the ticket
  await expect(page.locator('.bk-cal-title')).toHaveText('December 2026');                    // the month that's nearly over is skipped
  await expect(page.locator('.bk-next-btn')).toContainText('Nov 30');                          // the soonest time is still one tap away

  await page.getByRole('button', { name: /Saturday, December 26/ }).click();
  await expect(page.locator('.bk-step')).toHaveText('3. Choose a time on Saturday, Dec 26');
  await page.getByRole('button', { name: '10:00 AM' }).click();

  await expect(page.locator('.bk-summary')).toHaveText('Yard check-up visit — Saturday, Dec 26 at 10:00 AM');
  await page.locator('input[name=name]').fill('Dana');
  await page.locator('input[name=email]').fill('dana@example.com');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.locator('input[name=address]')).toBeFocused();   // the box is required: the browser points to it
  expect(booked, 'nothing is booked without the address').toBeNull();
  await page.locator('input[name=address]').fill('12 Elm St, Burbank');
  await page.getByRole('button', { name: 'Confirm booking' }).click();

  const done = page.locator('.bk-done');
  await expect(done).toContainText('Saturday, Dec 26 at 10:00 AM');
  await expect(done).toBeFocused();
  await expect(done).toBeInViewport();
  expect(booked).toMatchObject({ address: '12 Elm St, Burbank', email: 'dana@example.com', slot_start: '2026-12-26T10:00' });
});


// The widget's script is a file of its own, loaded only when its section comes near (about a screen away),
// at once for a # or a link pointing at the section, and on any focus or tap inside it: a page with a
// booking form far down starts about 10 kB lighter, and a visitor never meets a dead form.
const FAR = withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Our work</title>
<style>body{margin:0;font:16px system-ui}main{padding:0 16px}.tall{min-height:3200px;background:#eef}.bk-service{min-height:40px}</style></head>
<body><main id="main"><h1>Our work</h1><p><a href="#book" id="to-book">Book a visit</a></p><button type="button" id="before">Read more</button><section class="tall"><p>Gardens we have looked after.</p></section>
<section class="block wrap block-booking" id="book"><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><p class="bk-intro">Pick a service, then a time.</p><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading…</p></div></div></section></main>${bookingScript()}</body></html>`, OFFER);
async function far(page: import('@playwright/test').Page) {
  const loads: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith(BOOKING_PATH)) loads.push(r.url()); });
  await page.route(`${SITE}/**`, (r: Route) => {
    const path = new URL(r.request().url()).pathname;
    if (BOOKING_FILES[path]) return r.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] });
    return r.fulfill({ status: 200, contentType: 'text/html', body: FAR });
  });
  await page.route(`${BK}/**`, (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith('/ticket')) return r.fulfill(json({ ticket: '1.abc', wait_s: 0 }));
    if (u.pathname.endsWith('/types')) return r.fulfill(json(OFFER));
    return r.fulfill(json({}));
  });
  return loads;
}
const service = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /Yard check-up visit/ });

test.describe('the booking form\'s script waits for its section (builder item 471, the page weight)', () => {
  test('nothing loads while the form is far down; near it, the script comes and the form is there', async ({ page }) => {
    const loads = await far(page);
    await page.goto(`${SITE}/our-work/`);
    await page.waitForTimeout(500);
    expect(loads, 'a screen and more away: not loaded').toHaveLength(0);
    await page.locator('#book').scrollIntoViewIfNeeded();
    await expect(service(page)).toBeVisible();
    expect(loads).toHaveLength(1);
  });

  test('arriving by #book: the form is there at once', async ({ page }) => {
    const loads = await far(page);
    await page.goto(`${SITE}/our-work/#book`);
    await expect(service(page)).toBeVisible();
    expect(loads).toHaveLength(1);
  });

  test('a link on the page to the section loads it as the page jumps there', async ({ page }) => {
    const loads = await far(page);
    await page.goto(`${SITE}/our-work/`);
    await page.locator('#to-book').click();
    await expect(service(page)).toBeVisible();
    expect(loads).toHaveLength(1);
  });

  test('tabbing into the form before its script is in: the script comes and the keyboard lands on the first choice', async ({ page }) => {
    const loads = await far(page);
    await page.goto(`${SITE}/our-work/`);
    await page.locator('#before').focus();
    expect(loads).toHaveLength(0);
    await page.keyboard.press('Tab');
    await expect(service(page)).toBeFocused();
    expect(loads).toHaveLength(1);
  });
});
