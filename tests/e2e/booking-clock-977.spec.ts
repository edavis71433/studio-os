import { test, expect, Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pinClock } from './helpers/clock';
import { bookingScript, withBookingData, BOOKING_FILES, BOOKING_MONTH_PATH } from '../../supabase/functions/presence/lib/site_send';

// Builder item 977: a visitor in New York was offered "9:00 AM" by a business in Burbank and never told whose nine o'clock
// it is, so a call they booked was made three hours early. Now the booking form says "Times are Pacific time" above the days
// and above the times, and "at 9:00 AM Pacific time" beside Confirm booking, when the visitor's own clock reads differently.
// The page for moving or canceling always says it. Each part has its browser in another place. Names are made up.
const SITE = 'https://calls.example', BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000977';
const OFFER = { enabled: true, intro: '', timezone: 'America/Los_Angeles', zone: 'Pacific time', today: '2027-03-05', max_days_ahead: 60, types: [{ id: 't1', name: 'Phone call', duration_min: 30, price_text: null, description: '' }] };
const page0 = (offer: unknown) => withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Book a call</title>
<style>:root{--soft:#555;--accent:#5b3fa0;--line:#ccc}body{margin:0;font:16px system-ui}p{margin:0}main{padding:0 16px}.bk-slots{display:flex;flex-wrap:wrap;gap:8px}.bk-service,.bk-slot,.bk-back{min-height:44px;padding:8px 14px}</style></head>
<body><main id="main"><h1>Book a call</h1><section class="block wrap block-booking"><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section></main>${bookingScript()}</body></html>`, offer);
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

/** The booking page on Friday, March 5: the clocks go forward on Sunday the 14th. */
async function visit(page: Page, offer: Record<string, unknown> = OFFER, { month = true, times = async (d: string): Promise<string[] | null> => [`${d}T09:00`, `${d}T14:30`] } = {}) {
  await pinClock(page, '2027-03-05T18:00:00Z', { ticking: true });
  const booked: Array<Record<string, unknown>> = [];
  await page.route(`${SITE}/**`, (r: Route) => {
    const path = new URL(r.request().url()).pathname;
    if (path === BOOKING_MONTH_PATH && !month) return r.fulfill({ status: 503, body: '' });
    return BOOKING_FILES[path] ? r.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] }) : r.fulfill({ status: 200, contentType: 'text/html', body: page0(offer) });
  });
  await page.route(`${BK}/**`, async (r: Route) => {
    const u = new URL(r.request().url()), q = (k: string) => u.searchParams.get(k) || '';
    if (u.pathname.endsWith('/types')) return r.fulfill(json(offer));
    if (u.pathname.endsWith('/ticket')) return r.fulfill(json({ ticket: '1.abc', wait_s: 0 }));
    if (u.pathname.endsWith('/days')) return r.fulfill(json({ today: '2027-03-05', open: ['2027-03-08', '2027-03-20', '2027-04-06'].filter((d) => d >= q('from') && d <= q('to')), next: '2027-03-08T09:00', last: '2027-05-04' }));
    const slots = await times(q('date'));
    return r.fulfill(slots ? json({ slots }) : { status: 503, body: '' });
  });
  await page.route(BK, (r: Route) => { booked.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill(json({ ok: true, status: 'confirmed', message: 'You’re booked for Phone call — Monday, Mar 8 at 9:00 AM Pacific time. A confirmation is on its way to dana@example.com.' })); });
  await page.goto(`${SITE}/book/`);
  await page.getByRole('button', { name: /Phone call/ }).click();
  await expect(page.locator('.bk-step')).toHaveText('2. Pick a day for Phone call');
  return booked;
}
const said = (page: Page) => page.getByText('Times are Pacific time.', { exact: true });
const day = (page: Page, name: RegExp) => page.getByRole('button', { name });
/** The line is above that part of the form, with room between them. */
const above = async (page: Page, b: string) => { const line = (await said(page).boundingBox())!; return (await page.locator(b).boundingBox())!.y - line.y - line.height >= 10; };

test.describe('a visitor in New York', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('hears whose clock the times are on: above the days, above the times, and beside Confirm booking @layout', async ({ page }) => {
    const booked = await visit(page);
    await expect(page.locator('.bk-cal-title')).toHaveText('March 2027');
    await expect(said(page)).toBeVisible();
    expect(await above(page, '.bk-next') && await above(page, '.bk-cal'), 'above “Next opening” and the days').toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

    await day(page, /^Mon, Mar 8 at 9:00 AM$/).click();   // Next opening: straight to that day's times
    await expect(page.locator('.bk-step')).toHaveText('3. Choose a time on Monday, Mar 8');
    await expect(day(page, /^2:30 PM$/)).toBeVisible();
    await expect(said(page)).toBeVisible();
    expect(await above(page, '.bk-slots'), 'above the times').toBe(true);

    await day(page, /^9:00 AM$/).click();
    await expect(page.locator('.bk-summary')).toHaveText('Phone call — Monday, Mar 8 at 9:00 AM Pacific time');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'fits the screen').toBe(true);
    await page.locator('input[name=name]').fill('Dana');
    await page.locator('input[name=email]').fill('dana@example.com');
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(page.locator('.bk-done')).toContainText('Monday, Mar 8 at 9:00 AM Pacific time');
    expect(booked.map((b) => b.slot_start), 'what is booked is the business’s own nine o’clock').toEqual(['2027-03-08T09:00']);
  });

  test('hears it above the date box too, when the month can’t be loaded', async ({ page }) => {
    await visit(page, OFFER, { month: false });
    await expect(page.locator('input.bk-date')).toBeVisible();
    await expect(said(page)).toBeVisible();
    expect(await said(page).evaluate((p) => !!(p.compareDocumentPosition(document.querySelector('input.bk-date')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  });

  test('reads it once, and only with times: not over a day that has none, and not again when the times of a day they left come late', async ({ page }) => {
    let come = () => {}, answer: string[] | null = ['2027-03-08T09:00'];
    await visit(page, OFFER, { times: async (d) => { if (d !== '2027-03-08') return []; await new Promise<void>((r) => { come = r; }); return answer; } });
    for (const what of ['the times', 'that they couldn’t be read']) {
      await day(page, /^Monday, March 8, open$/).click();
      await expect(page.getByText('Finding open times…')).toBeVisible();
      await expect(said(page), 'no times yet').toHaveCount(0);
      await day(page, /Back/).click();
      await expect(page.locator('.bk-cal-title')).toHaveText('March 2027');
      const late = page.waitForResponse(/\/slots\?/);
      come();
      await (await late).finished();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect(page.locator('.booking-widget .bk-slots, .booking-widget .bk-slot'), `${what}, come late`).toHaveCount(0);
      await expect(page.locator('.booking-widget'), `${what}, come late`).not.toContainText('couldn’t load');
      await expect(said(page), 'above the days, once').toHaveCount(1);
      answer = null;
    }
    await day(page, /^Saturday, March 20, open$/).click();
    await expect(page.getByText('No open times that day — try another.')).toBeVisible();
    await expect(said(page), 'a day with no times').toHaveCount(0);
  });

  test('sees the form as it was while the server sends no words for the clock', async ({ page }) => {
    await visit(page, { ...OFFER, zone: undefined });
    await day(page, /^Mon, Mar 8 at 9:00 AM$/).click();
    await day(page, /^9:00 AM$/).click();
    await expect(page.locator('.bk-summary')).toHaveText('Phone call — Monday, Mar 8 at 9:00 AM');
    await expect(page.locator('.booking-widget')).not.toContainText('Times are');
  });
});

test.describe('a visitor in Burbank', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('is told nothing they know: the times are on their own clock', async ({ page }) => {
    await visit(page);
    await expect(page.locator('.bk-cal-title')).toHaveText('March 2027');
    await expect(page.locator('.booking-widget .bk-stage')).not.toContainText('Pacific');
    await day(page, /^Monday, March 8, open$/).click();
    await expect(day(page, /^9:00 AM$/)).toBeVisible();
    await expect(page.locator('.booking-widget .bk-stage')).not.toContainText('Pacific');
    await day(page, /^9:00 AM$/).click();
    await expect(page.locator('.bk-summary')).toHaveText('Phone call — Monday, Mar 8 at 9:00 AM');
  });
});

test.describe('a visitor in Arizona, whose clock is Burbank’s from March to November', () => {
  test.use({ timezoneId: 'America/Phoenix' });

  test('is told for a day before the clocks go forward, and not for one after', async ({ page }) => {
    await visit(page);
    await expect(page.locator('.bk-cal-title')).toHaveText('March 2027');
    await expect(said(page), 'part of March differs').toBeVisible();
    await day(page, /^Monday, March 8, open$/).click();
    await expect(day(page, /^9:00 AM$/)).toBeVisible();
    await expect(said(page)).toBeVisible();
    await day(page, /^9:00 AM$/).click();
    await expect(page.locator('.bk-summary')).toHaveText('Phone call — Monday, Mar 8 at 9:00 AM Pacific time');

    await day(page, /Back/).click();
    await expect(day(page, /^9:00 AM$/)).toBeVisible();
    await day(page, /Back/).click();
    await day(page, /^Saturday, March 20, open$/).click();   // after Sunday the 14th
    await expect(day(page, /^9:00 AM$/)).toBeVisible();
    await expect(said(page)).toHaveCount(0);
    await day(page, /^9:00 AM$/).click();
    await expect(page.locator('.bk-summary')).toHaveText('Phone call — Saturday, Mar 20 at 9:00 AM');

    await day(page, /Back/).click();
    await expect(day(page, /^9:00 AM$/)).toBeVisible();
    await day(page, /Back/).click();
    await day(page, /^Next month$/).click();
    await expect(page.locator('.bk-cal-title')).toHaveText('April 2027');
    await expect(said(page), 'all of April agrees').toHaveCount(0);
  });
});

// booking.html, opened from the link in a customer's email: it always says whose clock, wherever they are
const MANAGE = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage', T = 'b1000000-0000-4000-8000-000000000977.' + 'a'.repeat(32);
const BOOKING = { business: 'Example Cuts', service: 'Phone call', when: 'Monday, Mar 8 at 9:00 AM Pacific time', times_zone: 'Arizona time', status: 'confirmed', state: 'open', can_move: true, date: '2027-03-08', today: '2027-03-05', max_days_ahead: 60, duration_min: 30, price: null, reach: {}, calendar: null, site_url: '' };
for (const [who, zone] of [['in New York', 'America/New_York'], ['next door', 'America/Los_Angeles']]) test.describe(`a customer ${who}, changing their booking`, () => {
  test.use({ timezoneId: zone });

  test('reads whose clock each time is on, their own and the ones to move to', async ({ page }) => {
    const answer = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ data }) });
    await page.route(`${MANAGE}?**`, (r) => answer(r, BOOKING));
    await page.route(`${MANAGE}/slots?**`, (r) => answer(r, { slots: ['2027-03-10T10:00', '2027-03-10T15:30'] }));
    await page.goto(`/booking.html?t=${T}`);
    await expect(page.locator('.msg')).toContainText('Monday, Mar 8 at 9:00 AM Pacific time');
    await page.getByRole('button', { name: 'Pick another time' }).click();
    await expect(page.locator('main')).toContainText('You have Monday, Mar 8 at 9:00 AM Pacific time now.');
    await expect(page.getByText('Times are Arizona time.')).toHaveCount(0);   // no times shown yet
    await page.getByLabel('Day').fill('2027-03-10');
    await expect(page.getByRole('button', { name: '3:30 PM' })).toBeVisible();
    const line = (await page.getByText('Times are Arizona time.', { exact: true }).boundingBox())!, first = (await page.getByRole('button', { name: '10:00 AM' }).boundingBox())!;
    expect(line.y, 'above the times').toBeLessThan(first.y);
    await page.getByRole('button', { name: '10:00 AM' }).click();
    await expect(page.locator('main')).toContainText('From Monday, Mar 8 at 9:00 AM Pacific time to Wednesday, Mar 10 at 10:00 AM Arizona time.');
  });
});
