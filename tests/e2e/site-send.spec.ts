import { test, expect, Page, Route } from '@playwright/test';
import { senderTag, bookingScript, BOOKING_MONTH_JS, BOOKING_MONTH_PATH, SEND_WAIT_MS, TICKET_SETTLE_MS, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';
import { pinClock } from './helpers/clock';

// Builder list item 131: a client's site sends its forms and bookings from the page. The page here is
// a client's contact page on its own address (faked), carrying the very script a publish
// puts on it, and the server is faked at its real kind of address. The visitor never
// leaves the site: Sending…, the thank-you where the form was, and when the server says
// no or nothing at all, a plain sentence with the business's phone and email, and every
// word they typed still in the boxes.
const SITE = 'https://shop.example';
const EP = 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000000001/submit';
const CONTACT_FORM = `<form method="post" action="${EP}" class="card">
<h2>Send us a message</h2>
<input type="hidden" name="form_kind" value="contact">
<input type="hidden" name="source_page" value="/contact/">
<p class="hp" aria-hidden="true"><label for="f-hp">Leave this field empty</label><input id="f-hp" name="_hp" tabindex="-1" autocomplete="off"></p>
<p><label for="f-name">Your name</label><input id="f-name" name="name" required maxlength="120"></p>
<p><label for="f-email">Email or phone</label><input id="f-email" name="contact" required maxlength="254"></p>
<p><label for="f-msg">Message</label><textarea id="f-msg" name="message" required maxlength="2000" rows="5"></textarea></p>
<button class="btn" type="submit">Send</button></form>`;
// the owner's own form, as lib/forms.ts draws it: novalidate, so the sender checks it
const OWN_FORM = `<form id="presence-form-quote" class="card presence-form" method="post" action="${EP}" novalidate>
<input type="hidden" name="form_id" value="quote"><input type="hidden" name="form_kind" value="quote"><input type="hidden" name="source_page" value="/">
<div class="ff" data-field="name"><p><label for="f-quote-name">Your name</label><input type="text" id="f-quote-name" name="name" required></p></div>
<div class="ff" data-field="details"><p><label for="f-quote-details">Tell us more</label><textarea id="f-quote-details" name="details" required></textarea></p></div>
<button class="btn" type="submit">Request a quote</button></form>`;
const pageWith = (form: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Contact</title></head>
<body data-reach-tel="(555) 123-4567" data-reach-dial="5551234567" data-reach-mail="hello@shop.example"><main id="main"><h1>Contact &amp; hours</h1>${form}</main>${senderTag(EP)}</body></html>`;

// item 140: the page asks for a time ticket before it sends (tests/e2e/form-check.spec.ts covers it)
const TICKET = { data: { ticket: '1800000000.' + 'a'.repeat(32), wait_s: 3 } };
async function openSite(page: Page, form = CONTACT_FORM, path = '/contact/') {
  await page.route(EP.replace(/\/submit$/, '/ticket'), (route) => answer(route, 200, TICKET));
  await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: pageWith(form) }));
  for (const [path, js] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: js }));   // builder item 471: the widget's script is a file of its own
  await page.goto(`${SITE}${path}`);
}
const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
async function fillContact(page: Page) {
  await page.getByLabel('Your name').fill('Sam Rivera');
  await page.getByLabel('Email or phone').fill('sam@customer.example');
  await page.getByLabel('Message').fill('Do you fix gutters?');
}

test.describe('a client’s form sends from the page', () => {
  test('a message goes through: Sending…, then the thank-you where the form was, on the same page', async ({ page }) => {
    const sent: { accept: string | null; type: string | null; body: string }[] = [];
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route(EP, async (route) => {
      const req = route.request();
      sent.push({ accept: await req.headerValue('accept'), type: await req.headerValue('content-type'), body: req.postData() || '' });
      await held;
      await answer(route, 200, { data: { ok: true, message: 'Thank you, your message was sent. We’ll get back to you soon.' } });
    });
    await openSite(page);
    await fillContact(page);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    release();
    const thanks = page.getByRole('status').filter({ hasText: 'your message was sent' });
    await expect(thanks).toBeVisible();
    await expect(thanks).toBeFocused();
    await expect(page.locator('form')).toBeHidden();
    expect(page.url()).toBe(`${SITE}/contact/`);
    expect(sent).toHaveLength(1);
    expect(sent[0].accept).toBe('application/json');
    expect(sent[0].type).toContain('multipart/form-data');
    expect(sent[0].body).toContain('Do you fix gutters?');
    expect(sent[0].body).toContain('sam@customer.example');
  });

  test('the server says nothing: after 15 seconds it says the message didn’t send, offers the phone and email, and keeps the words', async ({ page }) => {
    await page.clock.install();
    await page.route(EP, () => { /* never answers */ });
    await openSite(page);
    await fillContact(page);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('button', { name: 'Sending…' })).toBeVisible();
    await page.clock.runFor(6500);
    await expect(page.locator('.ps-note')).toHaveText('Still sending…');
    await page.clock.runFor(SEND_WAIT_MS);
    const note = page.locator('.ps-note');
    await expect(note).toContainText('Your message didn’t send. What you wrote is still here, so you can try again in a minute.');
    await expect(note.getByRole('link', { name: '(555) 123-4567' })).toHaveAttribute('href', 'tel:5551234567');
    await expect(note.getByRole('link', { name: 'hello@shop.example' })).toHaveAttribute('href', 'mailto:hello@shop.example');
    await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
    await expect(page.getByLabel('Message')).toHaveValue('Do you fix gutters?');
    await expect(page.getByLabel('Your name')).toHaveValue('Sam Rivera');
    expect(page.url()).toBe(`${SITE}/contact/`);
  });

  test('the connection drops, or the server fails: the same plain sentence, and a second try sends', async ({ page }) => {
    let n = 0;
    await page.route(EP, (route) => (++n === 1 ? route.abort('internetdisconnected') : n === 2 ? answer(route, 502, { error: 'write_failed' }) : answer(route, 200, { data: { ok: true, message: 'Thanks!' } })));
    await openSite(page);
    await fillContact(page);
    const send = page.getByRole('button', { name: 'Send' });
    await send.click();
    await expect(page.locator('.ps-note')).toContainText('Your message didn’t send.');
    await expect(page.getByLabel('Email or phone')).toHaveValue('sam@customer.example');
    await send.click();
    await expect(page.locator('.ps-note')).toContainText('Your message didn’t send.');
    await expect(page.locator('.ps-note')).toContainText('You can also call (555) 123-4567 or email hello@shop.example.');
    await send.click();
    await expect(page.getByRole('status').filter({ hasText: 'Thanks!' })).toBeVisible();
    expect(n).toBe(3);
  });

  test('too many from here: it says to wait a minute', async ({ page }) => {
    await page.route(EP, (route) => answer(route, 429, { error: 'rate_limited', message: 'That’s a lot of requests in a short time — please wait a minute and try again.' }));
    await openSite(page);
    await fillContact(page);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.ps-note')).toContainText('A lot of messages were sent from here just now. Wait a minute, then send it again.');
  });

  test('the owner’s own form: an empty answer is caught before sending, the server’s sentence shows and its field takes focus', async ({ page }) => {
    let asked = 0;
    await page.route(EP, (route) => { asked++; return answer(route, 400, { error: 'Tell us more is required.', field: 'details', message: 'Tell us more is required.' }); });
    await openSite(page, OWN_FORM, '/our-work/');
    await page.getByLabel('Your name').fill('Ana');
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await expect(page.getByLabel('Tell us more')).toBeFocused();
    expect(asked).toBe(0);
    await page.getByLabel('Tell us more').fill(' ');
    await page.getByLabel('Your name').focus();
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await expect(page.locator('.ps-why')).toHaveText('Tell us more is required.');   // builder item 1183: under its box, not at the foot of the form
    await expect(page.getByLabel('Tell us more')).toBeFocused();
    expect(asked).toBe(1);
  });

  test('the owner’s own form with its own thank-you address goes there, and the page it came from rides along', async ({ page }) => {
    let body = '';
    await page.route(EP, (route) => { body = route.request().postData() || ''; return answer(route, 200, { data: { ok: true, message: 'Got it.', redirect: `${SITE}/thank-you-for-asking/` } }); });
    await openSite(page, OWN_FORM, '/our-work/');
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Tell us more').fill('A new roof');
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await page.waitForURL(`${SITE}/thank-you-for-asking/`);
    expect(body).toMatch(/name="source_page"\r\n\r\n\/our-work\/\r\n/);
  });
});

// The booking widget, as a publish draws it (lib/site_blocks.ts) with its script. Before item
// 131 the server let only the studio's own addresses read its answers, so on a client's
// site the browser refused every booking call and the widget said it couldn't load.
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000001';
const BOOKING = `<section class="block wrap block-booking"><h2>Book online</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section>`;
const bookingPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Book</title></head>
<body data-reach-tel="(555) 123-4567" data-reach-dial="5551234567" data-reach-mail="hello@shop.example"><main id="main"><h1>Book</h1>${BOOKING}${bookingScript()}</main></body></html>`;
const TYPES = { data: { enabled: true, timezone: 'UTC', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000001', name: 'Haircut', duration_min: 30, price_text: '$40', description: '' }] } };

test.describe('booking on a client’s site', () => {
  // Item 291: the month of open days comes from /days, drawn by a file the widget loads at that
  // step; a server without /days (or one that fails) leaves the date box, so the older tests run there.
  async function openBooking(page: Page, days: (route: Route) => unknown = (route) => route.abort('connectionrefused'), body = bookingPage) {
    await page.route(`${BK}/days?**`, days);
    await page.route(`${BK}/ticket`, (route) => answer(route, 200, TICKET));
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body }));
    for (const [path, js] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: js }));   // builder item 471: the widget's script is a file of its own
    await page.route(`${SITE}${BOOKING_MONTH_PATH}`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_MONTH_JS }));
    await page.goto(`${SITE}/book/`);
  }

  test('booking can’t load: it says so, with the phone and email to book instead', async ({ page }) => {
    await page.route(`${BK}/types`, (route) => route.abort('connectionrefused'));
    await openBooking(page);
    const stage = page.locator('.bk-stage');
    await expect(stage).toContainText('Online booking isn’t loading right now. To book, call (555) 123-4567 or email hello@shop.example.');
    await expect(stage.getByRole('link', { name: '(555) 123-4567' })).toHaveAttribute('href', 'tel:5551234567');
  });

  async function toDetails(page: Page, day: string) {
    await page.getByRole('button', { name: /Haircut/ }).click();
    await page.locator('.bk-date').fill(day);
    await page.getByRole('button', { name: '10:00 AM' }).click();
    await page.getByLabel('Your name').fill('Sam Rivera');
    await page.getByLabel('Email').fill('sam@customer.example');
  }
  const day = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const SLOTS = { data: { date: day, duration_min: 30, slots: [`${day}T10:00`, `${day}T10:30`] } };
  const preflight = (route: Route) => route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, accept', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });

  test('a booking that gets no answer: after 15 seconds it says nothing is booked, and keeps the details', async ({ page }) => {
    await page.clock.install();
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES));
    await page.route(`${BK}/slots?**`, (route) => answer(route, 200, SLOTS));
    await page.route(BK, (route) => (route.request().method() === 'OPTIONS' ? preflight(route) : undefined));   // never answers
    await openBooking(page);
    await toDetails(page, day);
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(page.getByRole('button', { name: 'Booking…' })).toBeDisabled();
    await page.clock.runFor(TICKET_SETTLE_MS + SEND_WAIT_MS + 500);
    await expect(page.locator('.bk-err')).toContainText('Your booking didn’t go through, so nothing is booked yet. Please try again. You can also call (555) 123-4567 or email hello@shop.example.');
    await expect(page.getByRole('button', { name: 'Confirm booking' })).toBeEnabled();
    await expect(page.getByLabel('Your name')).toHaveValue('Sam Rivera');
  });

  // Review Dec 13, 11 #1: a send that got no answer at all is tried once more by itself
  // (tests/e2e/sites-fixes-dec-13.spec.ts), so it takes two drops in a row to say so.
  test('a booking whose connection drops twice in a row says so, and a second press books it', async ({ page }) => {
    let posts = 0;
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES));
    await page.route(`${BK}/slots?**`, (route) => answer(route, 200, SLOTS));
    await page.route(BK, (route) => {
      if (route.request().method() === 'OPTIONS') return preflight(route);
      return ++posts <= 2 ? route.abort('connectionreset') : answer(route, 200, { data: { ok: true, message: 'You’re booked for Haircut. A confirmation is on its way.' } });
    });
    await openBooking(page);
    await toDetails(page, day);
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(page.locator('.bk-err')).toContainText('Your booking didn’t go through, so nothing is booked yet.');
    expect(posts, 'sent, then sent once more by itself').toBe(2);
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(page.locator('.bk-done-msg')).toHaveText('You’re booked for Haircut. A confirmation is on its way.');
    expect(posts).toBe(3);
  });

  // Item 291: 5:30 pm on Sunday Nov 22 in Los Angeles is already Monday in UTC, where the old date
  // box started, so a visitor couldn't pick today after 4 pm Pacific.
  const LATE_SUNDAY = '2026-11-23T01:30:00Z';
  const TYPES_LA = { data: { ...TYPES.data, timezone: 'America/Los_Angeles', today: '2026-11-22' } };
  const DAYS = { data: { today: '2026-11-22', last: '2027-01-21', open: ['2026-11-22', '2026-11-24', '2026-11-25'], next: '2026-11-22T17:30' } };

  test('item 291: the month shows the open days, today in the business’s own day, and the next opening', async ({ page }) => {
    await pinClock(page, LATE_SUNDAY);
    const asked: string[] = [];
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES_LA));
    await page.route(`${BK}/slots?**`, (route) => answer(route, 200, { data: { date: '2026-11-22', duration_min: 30, slots: ['2026-11-22T17:30'] } }));
    await openBooking(page, (route) => { asked.push(route.request().url()); return answer(route, 200, DAYS); });
    await page.getByRole('button', { name: /Haircut/ }).click();
    await expect(page.locator('.bk-next')).toHaveText('Next opening: Sun, Nov 22 at 5:30 PM');
    expect(new URL(asked[0]).searchParams.get('from')).toBe('2026-11-01');
    expect(new URL(asked[0]).searchParams.get('to')).toBe('2026-11-30');
    await expect(page.locator('.bk-cal-title')).toHaveText('November 2026');
    await expect(page.getByRole('button', { name: 'Sunday, November 22, today, open' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Monday, November 23, no times' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Tuesday, November 24, open' })).toBeEnabled();
    await expect(page.locator('.bk-day.bk-open')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    // the next month asks for its own days
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.locator('.bk-cal-title')).toHaveText('December 2026');
    expect(new URL(asked[1]).searchParams.get('from')).toBe('2026-12-01');
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('button', { name: 'Sunday, November 22, today, open' }).click();
    await expect(page.getByRole('button', { name: '5:30 PM' })).toBeVisible();
    // back from the times returns to the same month
    await page.getByRole('button', { name: '← Back' }).click();
    await expect(page.locator('.bk-cal-title')).toHaveText('November 2026');
    // the next opening goes straight to its times
    await page.getByRole('button', { name: 'Sun, Nov 22 at 5:30 PM' }).click();
    await expect(page.getByRole('button', { name: '5:30 PM' })).toBeVisible();
  });

  test('item 291: with the site’s own styles every day, both month arrows and the next opening are 44px to tap, and the month fits a phone', async ({ page }) => {
    await pinClock(page, LATE_SUNDAY);
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES_LA));
    // the month brings its own rules; the page has only a site's basics
    await openBooking(page, (route) => answer(route, 200, DAYS), bookingPage.replace('</head>', '<style>:root{--accent:#1b2a4a;--line:#ccc;--soft:#555}body{margin:0;font-family:system-ui,sans-serif}.wrap{padding:0 16px}</style></head>'));
    await page.getByRole('button', { name: /Haircut/ }).click();
    await expect(page.locator('.bk-day')).toHaveCount(30);
    const boxes = await page.locator('.bk-day, .bk-mon, .bk-next-btn').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right }; }));
    expect(boxes.filter((b) => b.w < 44 || b.h < 44)).toEqual([]);
    const width = page.viewportSize()!.width;
    expect(Math.max(...boxes.map((b) => b.right))).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });

  test('item 291: with no open times at all, it says so, with the phone and email', async ({ page }) => {
    await pinClock(page, LATE_SUNDAY);
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES_LA));
    await openBooking(page, (route) => answer(route, 200, { data: { today: '2026-11-22', last: '2027-01-21', open: [], next: null } }));
    await page.getByRole('button', { name: /Haircut/ }).click();
    await expect(page.locator('.bk-next')).toHaveText('No open times right now. To book, call (555) 123-4567 or email hello@shop.example.');
    await expect(page.locator('.bk-day.bk-open')).toHaveCount(0);
  });

  test('item 291: when the month’s file can’t be had, the date box still starts on the business’s today', async ({ page }) => {
    await pinClock(page, LATE_SUNDAY);
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES_LA));
    await openBooking(page, (route) => answer(route, 200, DAYS));
    await page.route(`${SITE}${BOOKING_MONTH_PATH}`, (route) => route.abort('connectionrefused'));
    await page.getByRole('button', { name: /Haircut/ }).click();
    await expect(page.locator('.bk-date')).toHaveAttribute('min', '2026-11-22');
    await expect(page.locator('.bk-cal')).toHaveCount(0);
  });

  test('item 291: on a server with no list of days, the date box starts on the business’s today, not UTC’s', async ({ page }) => {
    await pinClock(page, LATE_SUNDAY);
    await page.route(`${BK}/types`, (route) => answer(route, 200, TYPES_LA));
    await openBooking(page);
    await page.getByRole('button', { name: /Haircut/ }).click();
    await expect(page.locator('.bk-date')).toHaveAttribute('min', '2026-11-22');
    await expect(page.locator('.bk-date')).toHaveAttribute('max', '2027-01-21');
  });
});
