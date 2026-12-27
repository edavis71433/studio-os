import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { clockAsk, changedWords, keptKey } from '../../supabase/functions/presence/lib/business_clock.ts';

// Builder item 998: one time zone for the business. It is picked in the Hours card in Business details, and Bookings goes by
// the same one; Bookings says beside its times whose clock they are on, so an owner in New York reads "Pacific time" before a
// customer does. A business whose two records differ, or whose address is on another clock, is asked, with a button for each
// answer, and nothing moves until one is pressed. The words are the server's own here (lib/business_clock.ts), and what the
// server does with an answer is in tests/presence/business_clock_998_test.mjs. The browser is in New York; names are made up.
test.use({ timezoneId: 'America/New_York' });
test.beforeEach(async ({ page }) => { await pinClock(page, '2027-01-04T18:00:00Z'); });   // Monday, 10 AM in Burbank, 1 PM in New York

const LA = 'America/Los_Angeles', NY = 'America/New_York';
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const DAYS = [[], ...Array(5).fill([{ start: '09:00', end: '17:00' }]), []];
const json = (data: unknown, status = 200, more: Record<string, unknown> = {}) => ({ status, contentType: 'application/json', body: JSON.stringify({ data, ...more }) });
const TYPE = { id: 't1', name: 'Phone call', duration_min: 30, price_text: '', active: true };
/** A booking for 10 AM on Thursday Jan 7 on the clock it was made on. */
const booked = (id: string, name: string, timezone: string, slot_start: string) => ({ id, type_name: 'Phone call', slot_start, slot_start_local: '2027-01-07T10:00', duration_min: 30, timezone,
  clock: timezone === LA ? 'Pacific time' : 'Eastern time', customer_name: name, customer_email: `${id}@customer.example`, customer_phone: '', note: '', status: 'confirmed', source: 'site' });

interface Shop { zone: string; books: string; place: { city: string; region: string }; kept: string; on: boolean; live: boolean; fail: string; appts: Array<Record<string, any>> }
/** The editor with a server that keeps the zone, its Bookings and the address, and answers as the real one does. */
async function shop(page: Page, hash: string, o: Partial<Shop> = {}): Promise<{ has: Shop; sent: Array<[string, any]>; reads: () => number }> {
  const has: Shop = { zone: LA, books: LA, place: { city: 'Burbank', region: 'CA' }, kept: '', on: true, live: true, fail: '', appts: [], ...o }, sent: Array<[string, any]> = []; let reads = 0;
  const clock = () => clockAsk({ site: has.zone, bookings: has.books, address: has.place, kept: has.kept });
  const settings = () => ({ enabled: has.on, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: has.books, auto_confirm: false, self_manage: false,
    review_asks: false, calendar: null, deposits: null, hours_from: 'business', weekly: [[], [], [], [], [], [], []], business_weekly: DAYS, hours_note: '', closed_note: '', clock: clock() });
  await installApp(page, { api: {
    '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
    '/bookings/types': { data: { types: [TYPE] } },
  } as never });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), read = req.method() === 'GET', body = read || !req.postData() ? {} : req.postDataJSON();
    const place = () => ({ address_line1: '1 Example St', postal_code: '10001', hours: WEEK, hours_mode: '', second_location: null, ...has.place, timezone: has.zone });
    if (read && path === '/site') return route.fulfill(json({
      site: { id: 's1', status: 'live', edition: 'presence', custom_domain: null, template_slug: 'harbor', last_published_at: has.live ? '2026-12-01T00:00:00Z' : null, netlify_site_id: null },
      identity: { business_name: 'Example Towing', phone: '(555) 010-0147', email: 'hi@towing.example' }, location: place(), location_fields: ['second_location', 'goes_to_customers', 'hours_mode'],
      voice: {}, offerings: [], faqs: [], testimonials: [], posts: [] }));
    if (read && path === '/bookings/settings') { reads++; return route.fulfill(json(settings())); }
    if (read && path === '/bookings/appointments') return route.fulfill(json({ appointments: has.appts, more: 0 }));
    if (read) return route.fallback();
    if (has.fail === path) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom', message: 'That didn’t save. Please try again.' }) });
    sent.push([path, body]);
    if (path === '/location') {
      const moved = 'timezone' in body && (has.zone !== body.timezone || has.books !== body.timezone);
      if ('timezone' in body) has.zone = has.books = body.timezone;
      for (const k of ['city', 'region'] as const) if (k in body) has.place = { ...has.place, [k]: body[k] };
      return route.fulfill(json(place(), 200, 'timezone' in body ? { clock: { ...clock(), said: moved ? changedWords(has.zone, { live: has.live, bookings: has.appts.map((a) => String(a.timezone)), set: { posts: 0, updates: 0, publishes: 0 } }) : '' } } : {}));
    }
    if (path === '/bookings/settings') { if (body.keep_zone) has.kept = keptKey({ site: has.zone, address: has.place }); return route.fulfill(json({ ok: true, ...settings() })); }
    if (path === '/bookings/appointments') return route.fulfill(json({ ok: true, appointment: { ...booked('n1', body.name, has.zone, '2027-01-08T19:00:00Z'), slot_start_local: body.slot, source: 'owner' }, told: false }, 201));
    const move = /^\/bookings\/appointments\/(.+)\/move$/.exec(path);
    if (move) { const a = has.appts.find((x) => x.id === move[1])!; Object.assign(a, { slot_start_local: body.slot, timezone: has.zone, clock: clock().words }); return route.fulfill(json({ ok: true, appointment: a, told: body.tell === true })); }
    return route.fallback();
  });
  await page.goto(`/presence.html${hash}`);
  return { has, sent, reads: () => reads };
}
const menu = (page: Page) => page.getByLabel('Time zone');
const says = (page: Page) => page.locator('#bizTzSay');
const clean = async (page: Page, at: string) => { await settled(page); expect((await new AxeBuilder({ page }).include(at).analyze()).violations.map((v) => v.id)).toEqual([]); };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'fits the screen').toBe(true);

test.describe('the time zone in Business details (builder item 998)', () => {
  test('the menu shows the business’s zone, and a pick moves Bookings with it and says what that did @layout', async ({ page }) => {
    const { sent, reads } = await shop(page, '#business', { appts: [booked('a1', 'Pat Green', LA, '2027-01-07T18:00:00Z')] });
    await expect(menu(page)).toHaveValue(LA);
    await expect(menu(page).locator('option:checked')).toHaveText('Pacific time');
    await expect(says(page)).toBeHidden();   // Burbank is on Pacific time and Bookings too: nothing to ask
    const before = reads();
    await menu(page).selectOption({ label: 'Eastern time' });
    await expect(says(page)).toHaveText('Your business is on Eastern time now, and so are new bookings. Your live pages change over when you publish. 1 booking still to come was made on Pacific time and keeps it. To change it, press Move in Bookings and set its time again.');
    await expect(menu(page)).toHaveValue(NY);
    await expect(page.locator('#save-hours')).toHaveText('Saved just now');
    expect(sent).toEqual([['/location', { timezone: NY }]]);   // one save, and the server keeps the two together
    await fits(page);
    await clean(page, '.biz-clock');
    // read again a moment later, as after every change: the words stay as they are
    await expect.poll(reads).toBeGreaterThan(before);
    await expect(says(page)).toContainText('Your business is on Eastern time now');
  });

  test('an address on another clock is asked about; Keep is remembered, and Use picks it', async ({ page }) => {
    const { has, sent } = await shop(page, '#business', { place: { city: 'Albany', region: 'NY' } });
    await expect(says(page)).toHaveText('New York is on Eastern time, and your website is set to Pacific time. Use Eastern time Keep Pacific time');
    await clean(page, '.biz-clock');
    await says(page).getByRole('button', { name: 'Keep Pacific time' }).click();
    await expect(says(page)).toBeHidden();
    await expect(menu(page)).toBeFocused();   // the button is gone with its question, and the keyboard goes on from the menu
    expect(sent).toEqual([['/bookings/settings', { keep_zone: true }]]);
    await page.reload();
    await expect(menu(page)).toHaveValue(LA);
    await expect(says(page)).toBeHidden();
    has.kept = '';
    await page.reload();
    await says(page).getByRole('button', { name: 'Use Eastern time' }).click();
    await expect(menu(page)).toHaveValue(NY);
    await expect(menu(page)).toBeFocused();
    expect(sent.at(-1)).toEqual(['/location', { timezone: NY }]);
  });

  test('a state typed for the first time brings the question by itself, and two clocks in a state offer both', async ({ page }) => {
    const { sent } = await shop(page, '#business', { place: { city: '', region: '' }, live: false });
    await expect(menu(page)).toHaveValue(LA);
    await expect(says(page)).toBeHidden();
    await page.locator('#f-region').fill('TN');
    await page.locator('#f-region').blur();
    await expect(says(page)).toHaveText('Tennessee has two time zones, and your website is set to Pacific time. Which one is yours? Use Central time Use Eastern time Keep Pacific time');
    expect(sent.map(([path, body]) => [path, 'timezone' in body])).toEqual([['/location', false]]);   // offered, never set by itself
    await fits(page);
    await says(page).getByRole('button', { name: 'Use Central time' }).click();
    await expect(says(page)).toHaveText('Your business is on Central time now, and so are new bookings.');   // no live site: nothing waits for a publish
  });

  test('a business on two clocks today is asked which one it is on, and nothing has moved until it says', async ({ page }) => {
    const { sent } = await shop(page, '#business', { books: NY, place: { city: 'Albany', region: 'NY' } });
    await expect(menu(page)).toHaveValue(LA);
    await expect(says(page)).toHaveText('Bookings are on Eastern time, and the rest of your website is on Pacific time. Which one is your business on? Use Eastern time Use Pacific time');
    expect(sent).toEqual([]);
    await says(page).getByRole('button', { name: 'Use Eastern time' }).click();
    await expect(says(page)).toContainText('Your business is on Eastern time now, and so are new bookings.');
    expect(sent).toEqual([['/location', { timezone: NY }]]);
  });

  test('a save that fails puts the menu back, and Try again sends it', async ({ page }) => {
    const { has, sent } = await shop(page, '#business', { fail: '/location' });
    await expect(menu(page)).toHaveValue(LA);
    await menu(page).selectOption(NY);
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    await expect(menu(page)).toHaveValue(LA);
    has.fail = '';
    await page.locator('#topWhisper').click();
    await expect(menu(page)).toHaveValue(NY);
    expect(sent).toEqual([['/location', { timezone: NY }]]);
  });

  test('Undo puts the zone back, for Bookings too', async ({ page }) => {
    const { has } = await shop(page, '#business');
    await expect(menu(page)).toHaveValue(LA);
    await menu(page).selectOption(NY);
    await expect(says(page)).toContainText('Your business is on Eastern time now');
    await page.keyboard.press('Escape');
    await page.locator('#bizHoursH').click();   // out of the menu, whose own undo it would be
    await page.keyboard.press('ControlOrMeta+z');
    await expect(menu(page)).toHaveValue(LA);
    expect([has.zone, has.books]).toEqual([LA, LA]);
    await expect(says(page)).toBeHidden();
  });

  test('a business without online booking picks its zone too', async ({ page }) => {
    const { sent } = await shop(page, '#business', { on: false, place: { city: 'Albany', region: 'NY' } });
    await says(page).getByRole('button', { name: 'Use Eastern time' }).click();
    await expect(menu(page)).toHaveValue(NY);
    expect(sent).toEqual([['/location', { timezone: NY }]]);
  });
});

test.describe('whose clock Bookings is on (builder item 998)', () => {
  test('Bookings says it beside its hours and over the list, and leads to the one menu @layout', async ({ page }) => {
    await shop(page, '#bookings', { appts: [booked('a1', 'Pat Green', LA, '2027-01-07T18:00:00Z')] });
    await expect(page.locator('#bkClock')).toHaveText('These times are Pacific time. Change it in Business details');
    await expect(page.locator('#bkComing')).toContainText('Times are Pacific time. Bookings customers have made.');
    await expect(page.locator('#bookingsWrap').getByText('Time zone')).toHaveCount(0);   // one menu, in one place
    await clean(page, '#bkClock');
    await fits(page);
    await page.locator('#bkClock').getByRole('button', { name: 'Change it in Business details' }).click();
    await expect(menu(page)).toBeFocused();
    await expect(menu(page)).toBeInViewport();
  });

  test('two clocks are asked about there as well, and the answer draws the page on the new one', async ({ page }) => {
    const { sent } = await shop(page, '#bookings', { zone: NY, books: LA, place: { city: 'Albany', region: 'NY' }, appts: [booked('a1', 'Pat Green', LA, '2027-01-07T18:00:00Z')] });
    const line = page.locator('#bkClock');
    await expect(line).toHaveText('Bookings are on Pacific time, and the rest of your website is on Eastern time. Which one is your business on? Use Pacific time Use Eastern time');
    await expect(page.locator('#bkComing')).toContainText('Times are Pacific time.');
    await line.getByRole('button', { name: 'Use Eastern time' }).click();
    await expect(line).toHaveText('These times are Eastern time. Change it in Business details');
    await expect(line.getByRole('button')).toBeFocused();
    await expect(page.locator('#bkComing')).toContainText('Times are Eastern time.');
    await expect(page.locator('#bkComing')).toContainText('10:00 AM Pacific time · Phone call');   // made before: it keeps its clock, and says so
    expect(sent).toEqual([['/location', { timezone: NY }]]);
  });

  test('a save of anything else in Bookings leaves the zone alone', async ({ page }) => {
    const { sent } = await shop(page, '#bookings');
    await page.locator('.bk-buffer').fill('15');
    await page.locator('.bk-buffer').blur();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0][0]).toBe('/bookings/settings');
    expect(sent[0][1]).toMatchObject({ buffer_min: 15 });
    expect('timezone' in sent[0][1]).toBe(false);
  });

  test('Move shows a booking made on another clock at its same moment here, says how it was booked, and sends whose clock the time is', async ({ page }) => {
    const { sent } = await shop(page, '#bookings', { zone: NY, books: NY, place: { city: 'Albany', region: 'NY' }, appts: [booked('a1', 'Pat Green', LA, '2027-01-07T18:00:00Z'), booked('a2', 'Lee Park', NY, '2027-01-07T15:00:00Z')] });
    const card = page.locator('#bkComing');
    await expect(card).toContainText('10:00 AM Pacific time · Phone call');
    await expect(card.getByText(/10:00 AM · Phone call/)).toHaveCount(1);   // one on the business's own clock says no more than its time
    await card.getByRole('button', { name: 'Move the booking for Pat Green' }).click();
    const form = card.locator('form.bk-move');
    await expect(form.locator('.bk-whose')).toHaveText('Eastern time. It was booked as Thu, Jan 7 · 10:00 AM Pacific time.');
    await expect(form.getByLabel('Day', { exact: true })).toHaveValue('2027-01-07');
    await expect(form.getByLabel('Time', { exact: true })).toHaveValue('13:00');
    await clean(page, 'form.bk-move');
    await fits(page);
    await form.getByLabel('Time', { exact: true }).fill('10:00');
    await form.getByRole('button', { name: 'Move booking' }).click();
    await expect(card.getByText(/10:00 AM · Phone call/)).toHaveCount(2);
    await expect(card).not.toContainText('10:00 AM Pacific time');
    expect(sent).toEqual([['/bookings/appointments/a1/move', { slot: '2027-01-07T10:00', clock: NY, tell: true }]]);
  });

  test('Add a booking says whose clock the day and time are on, and sends it', async ({ page }) => {
    const { sent } = await shop(page, '#bookings');
    await page.getByRole('button', { name: '＋ Add a booking' }).click();
    const form = page.locator('form.bk-new-booking');
    await expect(form).toContainText('Day and time, Pacific time');
    await form.getByLabel('Day', { exact: true }).fill('2027-01-08');
    await form.getByLabel('Time', { exact: true }).fill('11:00');
    await form.getByLabel('Customer’s name').fill('Sam Lee');
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect(page.locator('#bkComing')).toContainText('Sam Lee');
    expect(sent[0][1]).toMatchObject({ slot: '2027-01-08T11:00', clock: LA });
  });
});

test('fingers get room for the answers and the menu @touch', async ({ page }) => {
  await shop(page, '#business', { place: { city: 'Nashville', region: 'TN' } });
  await expect(says(page).getByRole('button')).toHaveCount(2);
  const small = await page.locator('.biz-clock').evaluate((box) => [...box.querySelectorAll('select,button')].filter((b) => b.getBoundingClientRect().height < (matchMedia('(pointer:coarse)').matches ? 44 : 0)).map((b) => b.textContent));
  expect(small).toEqual([]);
});
