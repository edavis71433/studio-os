import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 578: a day held only one opening. Adding Dec 24 again after 8 to 11 turned the form
// into "Change Thursday, Dec 24", and Save would have replaced the morning; the week took one range
// a day too, so a split shift, a lunch closure or a holiday half-day couldn't be entered, and a day
// with two openings from imported data lost its second at the first change. Each weekday and each
// special date now takes up to three openings. Hermetic; the names and dates are made up.
const NOW = '2026-11-23T18:00:00Z';   // a Monday, 10am in Burbank
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const iv = (open: string, close: string) => ({ open, close });
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'mon',
  intervals: day === 'mon' ? [] : day === 'tue' ? [iv('11:30', '14:00'), iv('17:00', '22:00')] : [iv('17:00', '22:00')] }));
const XMAS_EVE = { date: '2026-12-24', label: 'Closing early for Christmas Eve', closed: false, intervals: [iv('09:00', '14:00')] };
const PAGE_API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
  '/site': { data: {
    site: { id: id(1), client_id: id(2), status: 'live', edition: 'presence', custom_domain: 'marlows.example', template_slug: 'restaurant-classic', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' },
    identity: { business_name: 'Marlow’s Kitchen', phone: '(555) 010-0142' },
    location: { address_line1: '12 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', timezone: 'America/Los_Angeles', hours: WEEK, holiday_exceptions: [XMAS_EVE] },
    voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
  } },
};
type Day = { day: string; closed: boolean; intervals: Array<{ open: string; close: string }> };
type Body = { hours?: Day[]; holiday_exceptions?: Array<{ date: string; label: string; closed: boolean; intervals: Array<{ open: string; close: string }> }> };
async function open(page: Page): Promise<Body[]> {
  const puts: Body[] = [];
  await pinClock(page, NOW);
  await installApp(page, { api: PAGE_API as never });
  await page.route('**/functions/v1/presence/location', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON() as Body;
    puts.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: body }) });
  });
  await page.goto('/presence.html#business');
  await expect(page.locator('#hoursGrid .hrow')).toHaveCount(7);
  return puts;
}
const savedDay = (puts: Body[], day: string) => [...puts].reverse().find((b) => b.hours)?.hours?.find((d) => d.day === day);

test.describe('More than one opening a day (builder item 578)', () => {
  test('a weekday takes another opening, kept in the order they open; three is the most; Remove and Closed work @layout', async ({ page }) => {
    const puts = await open(page);
    const wed = page.locator('#hoursGrid .hrow[data-day="wed"]');
    await expect(wed.locator('input[type=time]')).toHaveCount(2);
    await wed.getByRole('button', { name: 'Add another opening on Wednesday' }).click();
    const second = page.getByLabel('Wednesday, second opening, opens');
    await expect(second).toBeFocused();
    await second.fill('11:30');
    await page.getByLabel('Wednesday, second opening, closes').fill('14:00');
    await expect.poll(() => JSON.stringify(savedDay(puts, 'wed'))).toBe(JSON.stringify({ day: 'wed', closed: false, intervals: [iv('11:30', '14:00'), iv('17:00', '22:00')] }));
    // a third, then no more
    await wed.getByRole('button', { name: 'Add another opening on Wednesday' }).click();
    await expect(wed.locator('input[type=time]')).toHaveCount(6);
    await expect(wed.getByRole('button', { name: 'Add another opening on Wednesday' })).toBeHidden();
    // the day still fits a phone: nothing runs off the side
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    // Remove takes one off and saves; Add comes back
    await wed.getByRole('button', { name: 'Remove Wednesday’s third opening' }).click();
    await expect(wed.locator('input[type=time]')).toHaveCount(4);
    await expect(wed.getByRole('button', { name: 'Add another opening on Wednesday' })).toBeFocused();
    await expect.poll(() => savedDay(puts, 'wed')?.intervals.length).toBe(2);
    // Closed: nothing open that day, and nothing to add
    await page.getByLabel('Wednesday closed').check();
    await expect.poll(() => JSON.stringify(savedDay(puts, 'wed'))).toBe(JSON.stringify({ day: 'wed', closed: true, intervals: [] }));
    await expect(wed.getByRole('button', { name: 'Add another opening on Wednesday' })).toBeHidden();
  });

  test('a day that already has two openings shows both, and a change to one keeps the other', async ({ page }) => {
    const puts = await open(page);
    await expect(page.getByLabel('Tuesday opens')).toHaveValue('11:30');
    await expect(page.getByLabel('Tuesday, second opening, opens')).toHaveValue('17:00');
    await page.getByLabel('Tuesday, second opening, closes').fill('23:00');
    await expect.poll(() => JSON.stringify(savedDay(puts, 'tue'))).toBe(JSON.stringify({ day: 'tue', closed: false, intervals: [iv('11:30', '14:00'), iv('17:00', '23:00')] }));
  });

  test('a special date takes another opening; picking a date already on the list shows its saved hours, so Save adds to them @layout', async ({ page }) => {
    const puts = await open(page);
    await page.locator('#btnSdAdd').click();
    await page.locator('#sdDate').fill('2026-12-24');
    await expect(page.locator('#sdFormH')).toHaveText('Change Thursday, Dec 24');
    await expect(page.locator('#sdOpen')).toHaveValue('09:00');
    await expect(page.locator('#sdClose')).toHaveValue('14:00');
    await expect(page.locator('#sdNote')).toHaveValue('Closing early for Christmas Eve');
    await page.getByRole('button', { name: '＋ Add another opening' }).click();
    const again = page.getByLabel('Opens again that day, second opening');
    await expect(again).toBeFocused();
    await again.fill('16:00');
    await page.getByLabel('Closes again that day, second opening').fill('18:00');
    // the form still fits a phone: nothing runs off the side, Remove included
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    const form = await page.locator('#sdForm').boundingBox(), rm = await page.getByRole('button', { name: 'Remove the second opening' }).boundingBox();
    expect(rm && form && rm.x + rm.width <= form.x + form.width + 1).toBe(true);
    await page.locator('#btnSdSave').click();
    await expect.poll(() => JSON.stringify([...puts].reverse().find((b) => b.holiday_exceptions)?.holiday_exceptions)).toBe(JSON.stringify([{ ...XMAS_EVE, intervals: [iv('09:00', '14:00'), iv('16:00', '18:00')] }]));
    await expect(page.locator('#sdList [data-date="2026-12-24"] .sd-hours')).toHaveText('9am to 2pm, 4pm to 6pm');
    // opened again, it shows both openings, and Remove takes the second away before saving
    await page.getByRole('button', { name: 'Change Thursday, Dec 24' }).click();
    await expect(page.getByLabel('Opens again that day, second opening')).toHaveValue('16:00');
    await page.getByRole('button', { name: 'Remove the second opening' }).click();
    await expect(page.getByLabel('Opens again that day, second opening')).toHaveCount(0);
  });
});
