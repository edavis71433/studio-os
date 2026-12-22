import { test, expect, Page, Route } from '@playwright/test';
import { pinClock } from './helpers/clock';
import { bookingScript, withBookingData, BOOKING_FILES, ASK_FIRST_MS } from '../../supabase/functions/presence/lib/site_send';

// Builder item 830 (live check, Dec 21): turning online booking off closes it on the server at once, but the live page
// kept the services its publish wrote in, so a visitor picked one and then found no days. The form asks the server
// first, for about a second (ASK_FIRST_MS): an answer by then is drawn as it is; past it, the page's own copy is drawn
// and a later answer still counts. Booking off says so, with the phone number and the contact page, whatever step the
// visitor is on; a service they picked that is still offered is left alone; one that is gone is asked for again.
// The page's clock is pinned and held still, so each second here is moved on by the test, never waited for.
const SITE = 'https://yard.example';
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000830';
const VISIT = { id: 't1', name: 'Yard check-up visit', duration_min: 60, price_text: '$65', description: '' };
const HEDGE = { id: 't2', name: 'Hedge trim visit', duration_min: 90, price_text: '$80', description: '' };
const OFFER = { enabled: true, intro: '', timezone: 'America/Los_Angeles', max_days_ahead: 60, types: [VISIT] };
const OFF = { enabled: false, types: [], intro: '' };
const PAGE = withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Book a visit</title>
<style>body{margin:0;font:16px system-ui}main{padding:0 16px}.bk-service{min-height:40px}</style></head>
<body data-reach-tel="(818) 555-0142" data-reach-dial="+18185550142"><main id="main"><h1>Book a visit</h1><section class="block wrap block-booking" id="book"><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section></main>${bookingScript()}</body></html>`, OFFER);
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const OFF_WORDS = 'Online booking is off right now. To book, call (818) 555-0142. Or send a message from the contact page.';

/** The page, its files, and the server, whose /types answer waits until the test gives it (or answers at once). */
async function serve(page: Page, types?: (r: Route) => unknown, html = PAGE) {
  const asked: string[] = [];
  let held: Route | null = null;
  // the page's clock is held still from its first moment: its timers move only when the test moves them (runFor)
  await pinClock(page, '2026-12-21T18:00:00Z', { ticking: true });
  await page.clock.pauseAt(new Date('2026-12-21T18:01:00Z'));
  await page.route(`${SITE}/**`, (r: Route) => {
    const path = new URL(r.request().url()).pathname;
    if (BOOKING_FILES[path]) return r.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] });
    return r.fulfill({ status: 200, contentType: 'text/html', body: html });
  });
  await page.route(`${BK}/**`, (r: Route) => {
    const u = new URL(r.request().url());
    asked.push(u.pathname.split('/').pop() || '');
    if (u.pathname.endsWith('/types')) { if (types) return types(r); held = r; return; }
    if (u.pathname.endsWith('/ticket')) return r.fulfill(json({ ticket: '1.abc', wait_s: 0 }));
    if (u.pathname.endsWith('/days')) return r.fulfill(json({ today: '2026-12-21', open: ['2026-12-28'], next: '2026-12-28T09:00', last: '2027-02-19' }));
    return r.fulfill(json({}));
  });
  await page.goto(`${SITE}/book-a-visit/`);
  await expect.poll(() => asked.includes('types')).toBe(true);
  return { asked, answer: async (data: unknown) => { await expect.poll(() => !!held).toBe(true); await held!.fulfill(json(data)); } };
}
const service = (page: Page, name: RegExp) => page.getByRole('button', { name });
const stage = (page: Page) => page.locator('.bk-stage');

test.describe('online booking turned off after the publish (builder item 830)', () => {
  test('an answer inside the first second: booking off says so, with the phone number and the contact page, and lists no service', async ({ page }) => {
    await serve(page, (r) => r.fulfill(json(OFF)));
    const said = page.locator('.bk-stage .bk-msg');
    await expect(said).toHaveText(OFF_WORDS);
    await expect(said.getByRole('link', { name: '(818) 555-0142' })).toHaveAttribute('href', 'tel:+18185550142');
    await expect(said.getByRole('link', { name: 'contact page' })).toHaveAttribute('href', '/contact/');
    await expect(page.locator('.bk-service')).toHaveCount(0);
  });

  test('an answer inside the first second: with booking on, the services show once the server has said so', async ({ page }) => {
    const { asked, answer } = await serve(page);
    await page.clock.runFor(ASK_FIRST_MS - 200);
    await expect(stage(page).locator('.bk-msg')).toHaveText('Loading available times…');
    await expect(page.locator('.bk-service')).toHaveCount(0);   // nothing to pick until the server has answered
    expect(asked, 'the time ticket still waits for a touch').not.toContain('ticket');
    await answer({ ...OFFER, types: [VISIT, HEDGE] });
    await expect(service(page, /Hedge trim visit/)).toBeVisible();   // the server's list, not the page's own copy
  });

  test('a server that never answers: the page’s own copy shows after about a second', async ({ page }) => {
    await serve(page);
    await expect(page.locator('.bk-service')).toHaveCount(0);
    await page.clock.runFor(ASK_FIRST_MS);
    await expect(service(page, /Yard check-up visit/)).toBeVisible();
    await expect(stage(page).locator('.bk-msg')).toHaveCount(0);
  });

  test('a server that can’t be asked: the page’s own copy stands in at once', async ({ page }) => {
    await serve(page, (r) => r.abort('failed'));
    await expect(service(page, /Yard check-up visit/)).toBeVisible();
  });

  test('a late answer that booking is off takes over, whatever step the visitor is on', async ({ page }) => {
    const { answer } = await serve(page);
    await page.clock.runFor(ASK_FIRST_MS);
    await service(page, /Yard check-up visit/).click();
    await expect(stage(page).locator('.bk-step')).toHaveText('2. Pick a day for Yard check-up visit');
    await answer(OFF);
    await expect(stage(page).locator('.bk-msg')).toHaveText(OFF_WORDS);
    await expect(stage(page).locator('.bk-step')).toHaveCount(0);
  });

  test('a late answer that is on, with the picked service still offered, changes nothing under their finger', async ({ page }) => {
    const { answer } = await serve(page);
    await page.clock.runFor(ASK_FIRST_MS);
    await service(page, /Yard check-up visit/).click();
    await expect(stage(page).locator('.bk-step')).toHaveText('2. Pick a day for Yard check-up visit');
    await answer({ ...OFFER, intro: 'Pick a visit, then a day.', types: [VISIT, HEDGE] });
    await expect(page.locator('.bk-intro')).toHaveText('Pick a visit, then a day.');   // the answer has been taken in
    await expect(stage(page).locator('.bk-step')).toHaveText('2. Pick a day for Yard check-up visit');
    await expect(stage(page)).not.toContainText('That service has just changed');
  });

  test('a late answer that is on, before any pick, draws the fresh list', async ({ page }) => {
    const { answer } = await serve(page);
    await page.clock.runFor(ASK_FIRST_MS);
    await expect(service(page, /Yard check-up visit/)).toBeVisible();
    await expect(service(page, /Hedge trim visit/)).toHaveCount(0);
    await answer({ ...OFFER, types: [VISIT, HEDGE] });
    await expect(service(page, /Hedge trim visit/)).toBeVisible();
  });

  test('a late answer where the picked service is gone asks them to pick again', async ({ page }) => {
    const { answer } = await serve(page);
    await page.clock.runFor(ASK_FIRST_MS);
    await service(page, /Yard check-up visit/).click();
    await expect(stage(page).locator('.bk-step')).toHaveText('2. Pick a day for Yard check-up visit');
    await answer({ ...OFFER, types: [HEDGE] });
    await expect(stage(page).locator('.bk-msg').first()).toHaveText('That service has just changed. Please pick again.');
    await expect(service(page, /Hedge trim visit/)).toBeVisible();
    await expect(service(page, /Yard check-up visit/)).toHaveCount(0);
  });
});

// Builder item 867 (night checks, Dec 21): with booking off, Book a visit still said "Pick a time that suits you." and
// "Choose a time" above the words that booking is off. The page's ready-made words follow the switch; the owner's own stay.
const BOOK_PAGE = (o: { under?: string; head?: string; intro?: string } = {}) => PAGE
  .replace('<h1>Book a visit</h1>', `<section class="block wrap block-titleonly"><h1>Book a visit</h1><p class="title-sub">${o.under ?? 'Pick a time that suits you.'}</p></section>`)
  .replace('<h2>Choose a time</h2>', `<h2>${o.head ?? 'Choose a time'}</h2>`)
  .replace('<div class="bk-stage"', () => `<p class="bk-intro">${o.intro ?? 'Pick a service, then a time.'}</p><div class="bk-stage"`);
test.describe('the words above it, with booking off (builder item 867)', () => {
  test('the ready-made page no longer asks anyone to pick a time', async ({ page }) => {
    await serve(page, (r) => r.fulfill(json(OFF)), BOOK_PAGE());
    await expect(stage(page).locator('.bk-msg')).toHaveText(OFF_WORDS);
    await expect(page.locator('.block-booking h2')).toHaveText('How to book');
    await expect(page.getByText('Pick a time that suits you.')).toBeHidden();
    await expect(page.getByText('Pick a service, then a time.')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Book a visit' })).toBeVisible();
  });

  test('with no heading typed, the section’s usual one follows it too', async ({ page }) => {
    await serve(page, (r) => r.fulfill(json(OFF)), BOOK_PAGE({ head: 'Book an appointment' }));
    await expect(page.locator('.block-booking h2')).toHaveText('How to book');
  });

  test('a heading and a line the owner wrote stay as they are; the line above the picker goes with it', async ({ page }) => {
    await serve(page, (r) => r.fulfill(json(OFF)), BOOK_PAGE({ under: 'Pick a time that suits you. We come to you.', head: 'Your yard, sorted', intro: 'New here? Pick the check-up.' }));
    await expect(stage(page).locator('.bk-msg')).toHaveText(OFF_WORDS);
    await expect(page.locator('.block-booking h2')).toHaveText('Your yard, sorted');
    await expect(page.getByText('Pick a time that suits you. We come to you.')).toBeVisible();
    await expect(page.getByText('New here? Pick the check-up.')).toBeHidden();
  });

  test('a late answer that booking is off changes them too; with booking on they are as they were', async ({ page }) => {
    const { answer } = await serve(page, undefined, BOOK_PAGE());
    await page.clock.runFor(ASK_FIRST_MS);
    await expect(service(page, /Yard check-up visit/)).toBeVisible();
    await expect(page.locator('.block-booking h2')).toHaveText('Choose a time');
    await expect(page.getByText('Pick a time that suits you.')).toBeVisible();
    await expect(page.getByText('Pick a service, then a time.')).toBeVisible();
    await answer(OFF);
    await expect(page.locator('.block-booking h2')).toHaveText('How to book');
    await expect(page.getByText('Pick a time that suits you.')).toBeHidden();
  });
});
