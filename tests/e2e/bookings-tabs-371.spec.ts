import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, answerAsks, askedSoFar, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';
import { bookingScript } from '../../supabase/functions/presence/lib/site_send';

// Builder item 371 and part of 490 (Dec 6 2026, backoffice-dec-6, round two): the Bookings tab's on/off
// settings are switches, its days are Business details' hour rows with Closed, and closed days come from
// Special dates (the typed box is gone; days typed before still apply). Older note follows. Builder item 631: a service's Edit form had only
// Save, so the only way out without saving was to leave the page. Builder item 581: the card said
// "the customer is emailed either way" over a booking that had only a phone, and the welcome line
// typed in Bookings never showed on the Book a visit page, which showed the layout's own words.
// The fixtures follow booking-deposits-312.spec.ts; every name and address is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });

const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: true, calendar: { on: false }, deposits: { on: false, why: 'connect_off', say: 'Deposits aren’t available yet.', connect_ready: false, account: null } };
const VISIT = { id: 't1', name: 'Yard check-up visit', duration_min: 60, price_cents: 6500, price_text: '$65', active: true, pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '' };
const AT = daysFrom(PINNED_NOW, 3);
const PHONE_ONLY = { id: 'a1', type_name: 'Yard check-up visit', slot_start: AT, slot_start_local: AT.slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', customer_name: 'Pat Green', customer_email: '', customer_phone: '(555) 010-2030', status: 'pending', note: '' };
const WITH_MAIL = { ...PHONE_ONLY, id: 'a2', customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '' };
const editor = (appointments: unknown[] = [], offerings: unknown[] = []) => ({
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: offerings }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/settings': { data: SETTINGS },
  '/bookings/types': { data: { types: [VISIT] } },
  '/bookings/appointments': { data: { appointments, scope: 'upcoming', pending: appointments.length } },
});

test('371: Bookings has switches and Business details’ hour rows; Closed turns a day off; closed days point to Special dates', async ({ page }) => {
  const puts: Array<Record<string, unknown>> = [];
  const api = editor() as Record<string, unknown>;
  api['/bookings/settings'] = { data: { ...SETTINGS, weekly: [[], [{ start: '09:00', end: '17:00' }], [], [], [], [], []], closed_dates: ['2026-12-25'] } };
  await installApp(page, { api: api as never });
  await page.route(/\/functions\/v1\/presence\/bookings\/settings$/, (route: Route) => { if (route.request().method() === 'PUT') { puts.push(route.request().postDataJSON()); return route.fulfill(json({ ok: true })); } return route.fallback(); });
  await page.goto('/presence.html#bookings');
  const view = page.locator('#view-bookings');
  await expect(view.getByRole('switch', { name: 'Accept bookings on my website' })).toBeVisible();
  await expect(view.locator('.bk-autoconfirm')).toHaveAttribute('role', 'switch');
  // builder item 648: the two settings booking-extras.js draws are switches too, drawn as these are
  const look = (e: Element) => { const c = getComputedStyle(e); return `${c.appearance} ${c.width} ${c.height} ${c.borderRadius}`; };
  const like = await view.getByRole('switch', { name: 'Accept bookings on my website' }).evaluate(look);
  for (const name of ['Let customers pick another time or cancel from their booking emails', 'Ask for a review the day after a booking']) {
    const sw = view.getByRole('switch', { name });
    await expect(sw).toBeVisible();
    expect(await sw.evaluate(look)).toBe(like);
  }
  await view.getByRole('radio', { name: 'Different hours for bookings' }).check();
  const mon = view.locator('.bk-days [data-day="mon"]');
  await expect(mon.getByLabel('Monday closed')).not.toBeChecked();
  await expect(mon.getByLabel('Monday opens')).toBeEnabled();
  await mon.getByLabel('Monday closed').check();
  await expect(mon.getByLabel('Monday opens')).toBeDisabled();
  await expect.poll(() => puts.length).toBeGreaterThan(0);
  expect((puts.at(-1)!.weekly as unknown[][])[1]).toEqual([]);
  expect(puts.at(-1)!.closed_dates).toEqual(['2026-12-25']);   // days typed before are kept
  await expect(view.locator('.bk-closed')).toHaveCount(0);
  await expect(view.locator('.bk-special')).toContainText('come from Special dates in Business details');
  await expect(view.locator('.bk-special')).toContainText('Closed days typed here before still apply: 2026-12-25.');
});
