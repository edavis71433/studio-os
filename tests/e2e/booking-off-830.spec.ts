import { test, expect, Route } from '@playwright/test';
import { bookingScript, withBookingData, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';

// Builder item 830 (live check, Dec 21): turning online booking off closes it on the server at once, but the live page
// kept the services its publish wrote in, so a visitor picked one and then found no days. The form asks the server
// first. With booking off it says so, with the phone number and the contact page; the page's own copy stands in only
// when the server can't be asked.
const SITE = 'https://yard.example';
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000830';
const OFFER = { enabled: true, intro: '', timezone: 'America/Los_Angeles', max_days_ahead: 60, types: [{ id: 't1', name: 'Yard check-up visit', duration_min: 60, price_text: '$65', description: '' }] };
const PAGE = withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Book a visit</title>
<style>body{margin:0;font:16px system-ui}main{padding:0 16px}.bk-service{min-height:40px}</style></head>
<body data-reach-tel="(818) 555-0142" data-reach-dial="+18185550142"><main id="main"><h1>Book a visit</h1><section class="block wrap block-booking" id="book"><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section></main>${bookingScript()}</body></html>`, OFFER);
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

async function serve(page: import('@playwright/test').Page, types: (r: Route) => unknown) {
  const asked: string[] = [];
  await page.route(`${SITE}/**`, (r: Route) => {
    const path = new URL(r.request().url()).pathname;
    if (BOOKING_FILES[path]) return r.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] });
    return r.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
  });
  await page.route(`${BK}/**`, (r: Route) => {
    const u = new URL(r.request().url());
    asked.push(u.pathname.split('/').pop() || '');
    if (u.pathname.endsWith('/types')) return types(r);
    if (u.pathname.endsWith('/ticket')) return r.fulfill(json({ ticket: '1.abc', wait_s: 0 }));
    return r.fulfill(json({}));
  });
  return asked;
}
const service = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /Yard check-up visit/ });

test.describe('online booking turned off after the publish (builder item 830)', () => {
  test('the page says booking is off, with the phone number and the contact page, and lists no service', async ({ page }) => {
    await serve(page, (r) => r.fulfill(json({ enabled: false, types: [], intro: '' })));
    await page.goto(`${SITE}/book-a-visit/`);
    const said = page.locator('.bk-stage .bk-msg');
    await expect(said).toHaveText('Online booking is off right now. To book, call (818) 555-0142. Or send a message from the contact page.');
    await expect(said.getByRole('link', { name: '(818) 555-0142' })).toHaveAttribute('href', 'tel:+18185550142');
    await expect(said.getByRole('link', { name: 'contact page' })).toHaveAttribute('href', '/contact/');
    await expect(page.locator('.bk-service')).toHaveCount(0);
  });

  test('with booking on, the services show once the server has said so', async ({ page }) => {
    let answer: (() => void) | null = null;
    const asked = await serve(page, (r) => { answer = () => r.fulfill(json(OFFER)); });
    await page.goto(`${SITE}/book-a-visit/`);
    await expect.poll(() => asked.includes('types')).toBe(true);
    await expect(page.locator('.bk-stage .bk-msg')).toHaveText('Loading available times…');
    await expect(page.locator('.bk-service')).toHaveCount(0);   // nothing to pick until the server has answered
    expect(asked, 'the time ticket still waits for a touch').not.toContain('ticket');
    answer!();
    await expect(service(page)).toBeVisible();
  });

  test('when the server can’t be asked, the page’s own copy stands in', async ({ page }) => {
    await serve(page, (r) => r.abort('failed'));
    await page.goto(`${SITE}/book-a-visit/`);
    await expect(service(page)).toBeVisible();
  });
});
