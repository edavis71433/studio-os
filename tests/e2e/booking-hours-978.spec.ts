import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 978: the hours online booking goes by, as the owner reads them. The server hands the hours over in times a
// time box can hold, so an end at midnight comes as 00:00 and a day open around the clock as 00:00 to 00:00: Bookings and
// the Hours card say "to midnight" and "open 24 hours", not "12 AM to 12 AM". Names are made up; nothing is saved.
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const LATE = [[], [], [], [], [], [{ start: '18:00', end: '00:00' }], [{ start: '00:00', end: '00:00' }]];   // Sunday first
const OFF = [[], [], [], [], [], [], []];
async function open(page: Page, hash: string, settings: Record<string, unknown>, location: Record<string, unknown> = {}, site: Record<string, unknown> = {}): Promise<void> {
  await installApp(page, { api: {
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
    '/site': { data: {
      site: { id: 's1', client_id: 'c1', status: 'ready', edition: 'presence', custom_domain: null, template_slug: 'harbor', last_published_at: null, netlify_site_id: null, ...site },
      identity: { business_name: 'Example Towing', phone: '(555) 010-0147', email: 'hi@towing.example' },
      location: { address_line1: '1 Example St', city: 'Burbank', region: 'CA', postal_code: '91502', timezone: 'America/Los_Angeles', hours: WEEK, hours_mode: '', second_location: null, ...location },
      location_fields: ['second_location', 'goes_to_customers', 'hours_mode'], voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
    } },
    '/bookings/settings': { data: { enabled: true, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, weekly: OFF, ...settings } },
    '/bookings/types': { data: { types: [] } }, '/bookings/appointments': { data: { appointments: [], more: 0 } },
  } as never });
  await page.goto(`/presence.html${hash}`);
}

test.describe('hours that reach midnight, in words (builder item 978)', () => {
  test('Bookings says a day that closes at midnight, and one open around the clock', async ({ page }) => {
    await open(page, '#bookings', { hours_from: 'business', business_weekly: LATE });
    await expect(page.locator('#bkHoursCard .bk-biz-hours')).toContainText('Friday, 6 PM to midnight. Saturday, open 24 hours. Bookings follow your business hours.');
  });

  test('and so does the Hours card, for booking hours of the owner’s own', async ({ page }) => {
    await open(page, '#business', { hours_from: 'own', weekly: [[], [], [], [], [], [{ start: '18:00', end: '02:00' }], [{ start: '12:00', end: '00:00' }]] });
    await expect(page.locator('#hoursBooking')).toContainText('Online booking uses its own hours: Friday, 6 PM to 2 AM. Saturday, 12 PM to midnight. A change here doesn’t move them.');
  });
});
