import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { bookingScript, withBookingData, ASK_FIRST_MS, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';

// Builder item 1092: a business that is temporarily closed says so on every page, while the booking form under it went on
// offering times and taking deposits. The server's answers carry the notice's own words now (`closed`,
// tests/presence/booking_closed_1092_test.mjs holds them); here, what a visitor, a customer and a client are shown. The
// owner's side is in booking-hours-978.spec.ts. The page's clock is held still, so each second is moved on by the test.
const SITE = 'https://yard.example', BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000001092';
const NOTE = 'We are closed until the paint dries. See you in March!';
const VISIT = { id: 't1', name: 'Yard check-up visit', duration_min: 60, price_text: '$65', description: '' };
const OFFER = { enabled: true, intro: 'Pick a visit and a time that suits you.', timezone: 'America/Los_Angeles', zone: 'Pacific time', today: '2026-12-21', max_days_ahead: 60, types: [VISIT] };
const CLOSED = { enabled: false, types: [], intro: '', closed: NOTE };
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(status < 300 ? { data } : data) });
const page0 = (offer: unknown) => withBookingData(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Book a visit</title>
<style>body{margin:0;font:16px system-ui}main{padding:0 16px}.bk-service,.bk-slot,.bk-day{min-height:40px;min-width:40px}</style></head>
<body data-reach-tel="(818) 555-0142" data-reach-dial="+18185550142"><main id="main"><h1>Book a visit</h1><section class="block wrap block-booking" id="book"><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><p class="bk-intro">Pick a service, then a time.</p><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section></main>${bookingScript()}</body></html>`, offer);

/** The page as its last publish left it, and the server: each part of it says it is closed from the moment named. */
async function visit(page: Page, { written = OFFER as unknown, shut = '' } = {}) {
  const held: Route[] = [], booked: unknown[] = [];
  await pinClock(page, '2026-12-21T18:00:00Z', { ticking: true });
  await page.clock.pauseAt(new Date('2026-12-21T18:01:00Z'));
  await page.route(`${SITE}/**`, (r: Route) => {
    const path = new URL(r.request().url()).pathname;
    return r.fulfill(BOOKING_FILES[path] ? { status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] } : { status: 200, contentType: 'text/html', body: page0(written) });
  });
  await page.route(`${BK}/**`, (r: Route) => {
    const what = new URL(r.request().url()).pathname.split('/').pop();
    if (what === 'types') { if (shut === 'types') return r.fulfill(json(CLOSED)); held.push(r); return; }
    if (what === 'ticket') return r.fulfill(json({ ticket: '1.abc', wait_s: 0 }));
    if (what === 'days') return r.fulfill(json(shut === 'days' ? { open: [], next: null, closed: NOTE } : { today: '2026-12-21', open: ['2026-12-28'], next: '2026-12-28T09:00', last: '2027-02-19' }));
    return r.fulfill(json(shut === 'slots' ? { slots: [], closed: NOTE } : { slots: ['2026-12-28T09:00'] }));
  });
  await page.route(BK, (r: Route) => { booked.push(r.request().postDataJSON()); return r.fulfill(json({ error: 'closed', message: NOTE }, 409)); });
  await page.goto(`${SITE}/book-a-visit/`);
  return { booked, late: async (data: unknown) => { await expect.poll(() => held.length).toBeGreaterThan(0); await held.shift()!.fulfill(json(data)); }, waiting: () => held.length };
}
/** The form with the server's answer still out: the page's own copy, as after a second. */
async function atTheServices(page: Page, shut: string) {
  const v = await visit(page, { shut });
  await expect.poll(v.waiting).toBeGreaterThan(0);
  await page.clock.runFor(ASK_FIRST_MS);
  await expect(page.getByRole('button', { name: /Yard check-up visit/ })).toBeVisible();
  return v;
}
/** Nothing but the notice's words, where the form's steps were: no way in, and no line asking to pick a time. */
async function closedNow(page: Page) {
  await expect(page.locator('.booking-widget')).toHaveText(NOTE);
  await expect(page.locator('.booking-widget').getByRole('button')).toHaveCount(0);
  await expect(page.locator('.booking-widget input')).toHaveCount(0);
  await expect(page.locator('.block-booking h2')).toHaveText('How to book');   // builder item 867: it said "Choose a time" above a notice that there is none
}

test.describe('the booking form while the business is temporarily closed (builder item 1092)', () => {
  test('says the notice’s own words in place of the services, with no line above them that asks to pick a time @layout', async ({ page }) => {
    await visit(page, { shut: 'types' });
    await closedNow(page);
    await page.clock.resume();   // axe waits by the page's clock
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  });

  test('published while closed: the page’s own copy says it too, when the server can’t be heard in time', async ({ page }) => {
    const v = await visit(page, { written: CLOSED });
    await expect.poll(v.waiting).toBeGreaterThan(0);
    await page.clock.runFor(ASK_FIRST_MS);
    await closedNow(page);
    await v.late(OFFER);   // and an answer that comes after all, from a business that is open again
    await expect(page.getByRole('button', { name: /Yard check-up visit/ })).toBeVisible();
    await expect(page.locator('.bk-intro')).toHaveText('Pick a visit and a time that suits you.');
  });

  test('open again after that publish: the services come as soon as the server has said so', async ({ page }) => {
    const v = await visit(page, { written: CLOSED });
    await v.late(OFFER);
    await expect(page.getByRole('button', { name: /Yard check-up visit/ })).toBeVisible();
    await expect(page.locator('.bk-intro')).toHaveText('Pick a visit and a time that suits you.');
  });

  test('an answer that comes late takes over whichever step the visitor is on', async ({ page }) => {
    const v = await atTheServices(page, '');
    await page.getByRole('button', { name: /Yard check-up visit/ }).click();
    await expect(page.locator('.bk-step')).toHaveText('2. Pick a day for Yard check-up visit');
    await v.late(CLOSED);
    await closedNow(page);
  });

  test('closed since the page was opened: the days say it', async ({ page }) => {
    await atTheServices(page, 'days');
    await page.getByRole('button', { name: /Yard check-up visit/ }).click();
    await closedNow(page);
  });

  test('…and so do a day’s times', async ({ page }) => {
    await atTheServices(page, 'slots');
    await page.getByRole('button', { name: /Yard check-up visit/ }).click();
    await page.getByRole('button', { name: /at 9:00 AM$/ }).click();   // Next opening
    await closedNow(page);
  });

  test('…and Confirm booking: nothing is booked, and the form doesn’t send them back to pick another time', async ({ page }) => {
    const v = await atTheServices(page, '');
    await page.getByRole('button', { name: /Yard check-up visit/ }).click();
    await page.getByRole('button', { name: /at 9:00 AM$/ }).click();
    await page.getByRole('button', { name: '9:00 AM', exact: true }).click();
    await page.locator('input[name=name]').fill('Dana');
    await page.locator('input[name=email]').fill('dana@example.com');
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await expect.poll(async () => { await page.clock.runFor(500); return v.booked.length; }).toBe(1);   // the form lets a new ticket settle first
    await closedNow(page);
    await page.clock.runFor(5000);
    await closedNow(page);
    expect(v.booked).toHaveLength(1);
  });
});

test.describe('a booking made before the business closed (builder item 1092)', () => {
  const PROD = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage', T = 'b1000000-0000-4000-8000-000000000001.' + 'a'.repeat(32);
  const BOOKING = { business: 'Marlow Salon', service: 'Haircut', when: 'Tuesday, Jan 5 at 10:00 AM Pacific time', status: 'confirmed', state: 'open', can_move: true, date: '2027-01-05', today: '2026-12-21', max_days_ahead: 60, duration_min: 60, price: '$40', reach: { tel: '(818) 555-0142', mail: '' }, calendar: {} };
  async function mine(page: Page, view: Record<string, unknown>, slots: unknown = { slots: ['2027-01-06T09:00'] }) {
    const posts: any[] = [];
    await page.route(`${PROD}?**`, (r) => r.fulfill(json({ ...BOOKING, ...view })));
    await page.route(`${PROD}/slots?**`, (r) => r.fulfill(json({ date: '2027-01-06', ...(slots as object) })));
    await page.route(PROD, (r) => { const b = r.request().postDataJSON(); posts.push(b); return r.fulfill(b.action === 'move' ? json({ error: 'closed', message: NOTE }, 409) : json({ ok: true, status: 'canceled', message: 'Your booking is canceled. Nothing else to do.' })); });
    await page.goto(`/booking.html?t=${T}`);
    await expect(page.locator('.msg')).toContainText('Tuesday, Jan 5 at 10:00 AM Pacific time');
    return posts;
  }

  test('stays as it was: its page says the notice’s words, offers no other time, and can still cancel @layout', async ({ page }) => {
    const posts = await mine(page, { can_move: false, closed: NOTE });
    await expect(page.locator('.note')).toHaveText(NOTE);
    await expect(page.locator('main')).toContainText('The time can’t be changed here just now. To change it, call (818) 555-0142.');
    const [cancel, note] = [await page.getByRole('button', { name: 'Cancel booking' }).boundingBox(), await page.locator('.note').boundingBox()];
    expect(note!.y - (cancel!.y + cancel!.height), 'room between the button and the notice').toBeGreaterThanOrEqual(12);
    await expect(page.locator('main')).not.toContainText('Online booking is off');
    await expect(page.getByRole('button', { name: 'Pick another time' })).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Cancel booking' }).click();
    await page.getByRole('button', { name: /cancel/i }).last().click();
    await expect.poll(() => posts.map((p) => p.action)).toEqual(['cancel']);
  });

  test('closed since the page was opened: the day’s times say it, and so does a move that is refused', async ({ page }) => {
    await mine(page, {}, { slots: [], closed: NOTE });
    await page.getByRole('button', { name: 'Pick another time' }).click();
    await page.getByLabel('Day').fill('2027-01-06');
    await expect(page.locator('main')).toContainText(NOTE);
    await expect(page.locator('main')).not.toContainText('No open times that day');
  });

  test('a move sent a moment too late is refused in the same words, and the booking stands', async ({ page }) => {
    const posts = await mine(page, {});
    await page.getByRole('button', { name: 'Pick another time' }).click();
    await page.getByLabel('Day').fill('2027-01-06');
    await page.getByRole('button', { name: '9:00 AM' }).click();
    await page.getByRole('button', { name: 'Move my booking' }).click();
    await expect(page.locator('main')).toContainText(NOTE);
    expect(posts.map((p) => p.action)).toEqual(['move']);
  });
});

test('a client’s portal says the studio’s own words, and still hands over “Ask for a call” (builder item 1092)', async ({ page }) => {
  const STUDIO = 'cccccccc-3333-4333-8333-cccccccccccc', PID = '11111111-1111-4111-8111-111111111111';
  await installApp(page, { api: {
    '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: STUDIO }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } } } },
    '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
    [`/client/projects/${PID}/messages`]: { data: [] },
    '/client/book': { data: { site_id: STUDIO, open: true } },
    [`/book/${STUDIO}/types`]: { data: CLOSED },
  } });
  await page.goto('/client.html#messages');
  await page.locator('#mbook').click();
  await expect(page.locator('#main .empty')).toHaveText(NOTE);
  await expect(page.getByRole('button', { name: 'Ask for a call' })).toBeVisible();
});
