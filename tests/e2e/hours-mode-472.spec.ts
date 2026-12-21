import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 472: a business with no set hours had to publish "Closed" seven days a week. The Hours
// card now asks one thing first: Set hours, By appointment or Open 24 hours. The choice shows only once
// the database can save it (0441: the read returns hours_mode). By appointment and Open 24 hours fold
// the week away (kept, unshown) and say what the site shows instead. Hermetic: every write recorded.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day, i) => ({ day, closed: i === 6, intervals: i === 6 ? [] : [{ open: '07:00', close: '19:00' }] }));
const PAGE_API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
};
const SITE = (location: Record<string, unknown>) => ({ data: {
  site: { id: id(1), client_id: id(2), status: 'draft', edition: 'presence', custom_domain: null, template_slug: 'harbor', last_published_at: null, netlify_site_id: null },
  identity: { business_name: 'Greenway Gardens', tagline: '', description: 'Gardens looked after.', short_description: '', phone: '(555) 010-0147', email: 'hi@greenway.example', service_area: 'Burbank, CA' },
  location: { address_line1: '', city: 'Burbank', region: 'CA', postal_code: '', timezone: 'America/Los_Angeles', hours: WEEK, second_location: null, ...location },
  location_fields: ['second_location', 'goes_to_customers'],
  voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
} });

async function open(page: Page, location: Record<string, unknown>, site: unknown = SITE(location)): Promise<Array<Record<string, unknown>>> {
  const puts: Array<Record<string, unknown>> = [];
  await installApp(page, { api: { ...PAGE_API, '/site': site } as never });
  await page.route('**/functions/v1/presence/**', async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (req.method() === 'PUT' && path === '/location') {
      const body = req.postDataJSON() as Record<string, unknown>;
      puts.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: body }) });
    }
    return route.fallback();
  });
  await page.goto('/presence.html#business');
  await expect(page.locator('#view-business')).toBeVisible();
  await expect(page.locator('#f-business_name')).toHaveValue('Greenway Gardens');
  return puts;
}

test.describe('Builder item 472: Set hours, By appointment, Open 24 hours', () => {
  // live checks, Dec 21: the choice never showed on a real site
  test('the choice shows before any address is saved, once the read says the database holds it', async ({ page }) => {
    const site = SITE({});
    await open(page, {}, { ...site, data: { ...site.data, location: null, location_fields: ['second_location', 'goes_to_customers', 'hours_mode'] } });
    await expect(page.locator('#hoursMode')).toBeVisible();
    await expect(page.locator('#hoursMode').getByLabel('Set hours')).toBeChecked();
  });

  test('before 0441 the choice stays hidden and the week shows as always', async ({ page }) => {
    await open(page, {});
    await expect(page.locator('#hoursMode')).toBeHidden();
    await expect(page.locator('#hoursGrid')).toBeVisible();
  });

  test('By appointment folds the week away, says what the site shows, and saves; Set hours brings it back', async ({ page }) => {
    const puts = await open(page, { hours_mode: '' });
    const box = page.locator('#hoursMode');
    await expect(box).toBeVisible();
    await expect(box.getByLabel('Set hours')).toBeChecked();
    await box.getByLabel('By appointment').check();
    await expect(page.locator('#hoursGrid')).toBeHidden();
    await expect(page.locator('#hoursModeHint')).toContainText('By appointment');
    await expect.poll(() => puts.filter((p) => 'hours_mode' in p).map((p) => p.hours_mode)).toEqual(['appointment']);
    await box.getByLabel('Set hours').check();
    await expect(page.locator('#hoursGrid')).toBeVisible();
    await expect.poll(() => puts.filter((p) => 'hours_mode' in p).map((p) => p.hours_mode)).toEqual(['appointment', '']);
  });

  test('a site saved as Open 24 hours opens with that picked and the week folded away', async ({ page }) => {
    await open(page, { hours_mode: 'always' });
    await expect(page.locator('#hoursMode').getByLabel('Open 24 hours')).toBeChecked();
    await expect(page.locator('#hoursGrid')).toBeHidden();
    await expect(page.locator('#hoursModeHint')).toContainText('Open 24 hours, every day');
  });
});
