import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Builder item 544: the business could not add a booking itself, so a phone booking left the time
// open online, and moving a booking meant cancelling it and asking the customer to book again.
// The Bookings tab now has "＋ Add a booking" above the upcoming list and a Move button on each
// upcoming booking. The fixtures follow bookings-dec-6.spec.ts; every name and address is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });

const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: true, calendar: { on: false }, deposits: { on: false, why: 'connect_off', say: 'Deposits aren’t available yet.', connect_ready: false, account: null } };
const VISIT = { id: 't1', name: 'Yard check-up visit', duration_min: 60, price_cents: 6500, price_text: '$65', active: true, pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '' };
const AT = daysFrom(PINNED_NOW, 3);   // Nov 25 2026, 18:00
const PHONE_ONLY = { id: 'a1', type_name: 'Yard check-up visit', slot_start: AT, slot_start_local: AT.slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', customer_name: 'Pat Green', customer_email: '', customer_phone: '(555) 010-2030', status: 'pending', note: '' };
const WITH_MAIL = { ...PHONE_ONLY, id: 'a2', customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '', status: 'confirmed' };
const editor = (appointments: unknown[] = []) => ({
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/settings': { data: SETTINGS },
  '/bookings/types': { data: { types: [VISIT] } },
  '/bookings/appointments': { data: { appointments, scope: 'upcoming', pending: appointments.filter((a) => (a as { status: string }).status === 'pending').length } },
});
const upcoming = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });
const toast = (page: Page) => page.locator('.toast, .dds-toast').first();
const CLASH = 'That time overlaps another booking or a busy time on your calendar. Choose another time.';

test.describe('Adding and moving a booking (builder item 544)', () => {
  test('＋ Add a booking takes a phone booking: what is missing is said, a clash is refused, then it is added', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    let reads = 0;
    await installApp(page, { api: editor([WITH_MAIL]) as never });
    await page.route(/\/functions\/v1\/presence\/bookings\/appointments(\?.*)?$/, (route: Route) => {
      if (route.request().method() !== 'POST') { reads++; return route.fallback(); }
      const b = route.request().postDataJSON(); sent.push(b);
      if (b.slot === '2026-11-25T18:30') return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'slot_taken', message: CLASH }) });
      return route.fulfill(json({ ok: true, appointment: { id: 'n1', status: 'confirmed', source: 'owner' }, told: !!b.email && b.tell === true }, 201));
    });
    await page.goto('/presence.html#bookings');
    const add = upcoming(page).getByRole('button', { name: '＋ Add a booking' });
    await add.click();
    const form = upcoming(page).locator('form.bk-new-booking');
    await expect(form.getByLabel('Service')).toBeFocused();
    await expect(form.getByLabel('Service')).toContainText('Yard check-up visit · 60 min');
    // the form fits a phone: nothing runs off the side
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    // nothing chosen yet: said plainly, and nothing is sent
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect(form.locator('.bk-say')).toHaveText('Choose a day and a time.');
    await form.getByLabel('Day', { exact: true }).fill('2026-11-25');
    await form.getByLabel('Time', { exact: true }).fill('18:30');
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect(form.locator('.bk-say')).toHaveText('Add the customer’s name.');
    await expect(form.getByLabel('Customer’s name')).toBeFocused();
    expect(sent).toEqual([]);
    await form.getByLabel('Customer’s name').fill('Sam Lee');
    await form.getByLabel('Phone (optional)').fill('(555) 010-4040');
    // on top of another booking: the server's own words, in the form, and the form stays
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect(form.locator('.bk-say')).toHaveText(CLASH);
    await expect(form.getByRole('button', { name: 'Add booking' })).toBeEnabled();
    // another time: added, and the list is read again
    await form.getByLabel('Time', { exact: true }).fill('20:00');
    const readsBefore = reads;
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect(toast(page)).toContainText('Booking added. The time is no longer offered online.');
    expect(sent.at(-1)).toEqual({ type_id: 't1', slot: '2026-11-25T20:00', name: 'Sam Lee', email: '', phone: '(555) 010-4040', note: '', tell: true });
    await expect.poll(() => reads).toBeGreaterThan(readsBefore);
  });

  test('＋ Add a booking with an email: the confirmation goes only when the box is ticked, and Close puts the form away', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: editor([]) as never });
    await page.route(/\/functions\/v1\/presence\/bookings\/appointments(\?.*)?$/, (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const b = route.request().postDataJSON(); sent.push(b);
      return route.fulfill(json({ ok: true, appointment: { id: 'n2' }, told: !!b.email && b.tell === true }, 201));
    });
    await page.goto('/presence.html#bookings');
    const add = upcoming(page).getByRole('button', { name: '＋ Add a booking' });
    await add.click();
    await upcoming(page).getByRole('button', { name: 'Close' }).click();
    await expect(upcoming(page).locator('form.bk-new-booking')).toHaveCount(0);
    await expect(add).toBeVisible();
    await add.click();
    const form = upcoming(page).locator('form.bk-new-booking');
    await form.getByLabel('Day', { exact: true }).fill('2026-11-26');
    await form.getByLabel('Time', { exact: true }).fill('09:00');
    await form.getByLabel('Customer’s name').fill('Ann Cole');
    await form.getByLabel('Email (optional)').fill('ann@customer.example');
    await expect(form.getByRole('checkbox', { name: 'Email them a confirmation, when there is an email' })).toBeChecked();
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect(toast(page)).toContainText('Booking added. They’ve been emailed a confirmation.');
    expect(sent.at(-1)).toMatchObject({ slot: '2026-11-26T09:00', name: 'Ann Cole', email: 'ann@customer.example', tell: true });
  });

  test('Move puts the booking’s time in a form; Keep the time closes it, and Move booking sends the new time', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: editor([PHONE_ONLY, WITH_MAIL]) as never });
    await page.route(/\/functions\/v1\/presence\/bookings\/appointments\/a2\/move$/, (route: Route) => {
      const b = route.request().postDataJSON(); sent.push(b);
      return route.fulfill(json({ ok: true, appointment: { ...WITH_MAIL, slot_start_local: b.slot }, told: b.tell === true, when: '' }));
    });
    await page.goto('/presence.html#bookings');
    const move = upcoming(page).getByRole('button', { name: 'Move the booking for Lee Park' });
    await move.click();
    const form = upcoming(page).locator('form.bk-move');
    await expect(form).toHaveCount(1);
    await expect(form.getByLabel('Day', { exact: true })).toHaveValue('2026-11-25');
    await expect(form.getByLabel('Time', { exact: true })).toHaveValue('18:00');
    await expect(form.getByLabel('Day', { exact: true })).toBeFocused();
    await expect(form.getByRole('checkbox', { name: 'Email them the new time' })).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    // Keep the time: the form goes, nothing is sent, and the Move button has the focus again
    await form.getByRole('button', { name: 'Keep the time' }).click();
    await expect(upcoming(page).locator('form.bk-move')).toHaveCount(0);
    await expect(move).toBeFocused();
    expect(sent).toEqual([]);
    await move.click();
    await form.getByLabel('Time', { exact: true }).fill('19:30');
    await form.getByRole('button', { name: 'Move booking' }).click();
    await expect(toast(page)).toContainText('Moved to Wed, Nov 25 · 7:30 PM. They’ve been emailed the new time.');
    expect(sent).toEqual([{ slot: '2026-11-25T19:30', tell: true }]);
  });

  test('a booking with only a phone: Move says to let them know yourself, with no email to tick', async ({ page }) => {
    await installApp(page, { api: editor([PHONE_ONLY, { ...WITH_MAIL, id: 'a3', customer_name: 'Kim Ray', status: 'canceled' }]) as never });
    await page.goto('/presence.html#bookings');
    await upcoming(page).getByRole('button', { name: 'Move the booking for Pat Green' }).click();
    const box = upcoming(page).locator('form.bk-move').getByRole('checkbox', { name: 'They left no email, so let them know yourself' });
    await expect(box).toBeDisabled();
    await expect(box).not.toBeChecked();
    // a canceled or past booking has no Move: only the upcoming ones do
    await expect(upcoming(page).locator('.bk-move-btn')).toHaveCount(1);
  });
});

// Builder item 657 (Dec 12 live check): the empty list said "Once your site is live and a service is set
// up, bookings appear here." on a live site that had a service. It now says only what is still missing.
test.describe('The empty upcoming list says what is missing (builder item 657)', () => {
  const live = (published: boolean, types: unknown[]) => {
    const api = editor([]) as Record<string, unknown>;
    const site = (api['/site'] as { data: Record<string, unknown> }).data;
    return { ...api, '/site': { data: { ...site, live: { published, is_live: published } } }, '/bookings/types': { data: { types } } };
  };
  test('a live site with a service: nothing missing, so nothing is asked for', async ({ page }) => {
    await installApp(page, { api: live(true, [VISIT]) as never });
    await page.goto('/presence.html#bookings');
    await expect(upcoming(page).locator('.hint').last()).toHaveText('Nothing booked yet. Bookings customers make on your site appear here.');
  });
  test('not live yet, with a service: only going live is asked for', async ({ page }) => {
    await installApp(page, { api: live(false, [VISIT]) as never });
    await page.goto('/presence.html#bookings');
    await expect(upcoming(page).locator('.hint').last()).toHaveText('Nothing booked yet. Once your site is live, bookings appear here.');
  });
  test('live, with no service yet: only a service is asked for', async ({ page }) => {
    await installApp(page, { api: live(true, []) as never });
    await page.goto('/presence.html#bookings');
    await expect(upcoming(page).locator('.hint').last()).toHaveText('Nothing booked yet. Once a service is set up, bookings appear here.');
  });
});

// Builder item 828 (live checks, Dec 21): a booking a year away showed no year, and a health practice's Add a booking
// offered a Note that the server then dropped (its bookings keep no note, builder item 555).
test.describe('Small slips in Bookings (builder item 828)', () => {
  test('a booking in another year says its year; one this year doesn’t', async ({ page }) => {
    const NEXT_YEAR = { ...WITH_MAIL, id: 'a3', slot_start: '2027-12-29T17:00:00Z', slot_start_local: '2027-12-29T09:00', customer_name: 'Ray Far' };
    await installApp(page, { api: editor([WITH_MAIL, NEXT_YEAR]) as never });
    await page.goto('/presence.html#bookings');
    await expect(upcoming(page).getByText('Wed, Dec 29, 2027 · 9:00 AM · Yard check-up visit')).toBeVisible();
    await expect(upcoming(page).getByText('Wed, Nov 25 · 6:00 PM · Yard check-up visit')).toBeVisible();
  });

  test('a health practice’s Add a booking asks for no note, and sends none', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { ...editor([]), '/bookings/settings': { data: { ...SETTINGS, health_practice: true } } } as never });
    await page.route(/\/functions\/v1\/presence\/bookings\/appointments(\?.*)?$/, (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent.push(route.request().postDataJSON());
      return route.fulfill(json({ ok: true, appointment: { id: 'n1', status: 'confirmed', source: 'owner' }, told: false }, 201));
    });
    await page.goto('/presence.html#bookings');
    await upcoming(page).getByRole('button', { name: '＋ Add a booking' }).click();
    const form = upcoming(page).locator('form.bk-new-booking');
    await expect(form.getByLabel('Customer’s name')).toBeVisible();
    await expect(form.getByLabel('Note (optional)')).toHaveCount(0);
    await form.getByLabel('Day', { exact: true }).fill('2026-11-25');
    await form.getByLabel('Time', { exact: true }).fill('10:00');
    await form.getByLabel('Customer’s name').fill('Sam Tooth');
    await form.getByRole('button', { name: 'Add booking' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).not.toHaveProperty('note');
  });
});
