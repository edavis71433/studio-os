import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 699 (F172), what was left of it: once the connection to a Google listing stops, its last copy stays on
// the Search tab for up to three weeks. It was still called "over the last 30 days", with no date, and its reviews
// "have no reply yet". It carries its own day now; one read lately reads as before. Fake names only.
const API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/health': { data: {} }, '/settings': { data: { blocks: [], section_meta: {}, pages: [] } },
  '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/site': { data: { site: { id: '00000000-0000-4000-8000-000000000001', status: 'live', edition: 'presence', custom_domain: 'marlows.example', template_slug: 'bistro', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
};
const OFF = { status: 'disconnected', health: 'unknown', reason: '', last_sync_at: null, connect_href: '/connections.html' };
const COPY = { label: 'your Google listing', rating: 4.6, review_count: 128, new_reviews: 2, unreplied_reviews: 3, calls: 5, direction_requests: 7, website_clicks: 12, listing_name: 'Marlow’s Kitchen' };
async function listing(page: Page, connection: Record<string, unknown>, as_of: string) {
  await pinClock(page, '2026-12-22T18:00:00Z');
  await installApp(page, { api: { ...API, '/visibility': { data: { state: 'ready', address: { url: 'https://marlows.example/', domain: 'marlows.example', hosted: true }, score: null, ai: null, ai_check_url: 'https://tools.example.com/ai-visibility',
    console: { ...OFF, readiness: 'connect', unavailable: false, has_data: false }, listing: { ...OFF, ...connection, property: null, data: { ...COPY, as_of } } } } } as never });
  await page.goto('/presence.html#search');
  const card = page.locator('#svListing');
  await expect(card).toContainText('128 reviews');
  return card;
}

test.describe('699: the last copy of a Google listing says its own day', () => {
  test('its connection ran out ten days ago: the numbers carry that day, and nothing calls them today’s @layout @touch', async ({ page }) => {
    const card = await listing(page, { status: 'expired', health: 'down', reason: 'Google asked for a new sign-in.' }, '2026-12-12T18:00:00Z');
    await expect(card).toContainText('These are from Dec 12, 2026, the last time we could read your listing.');
    await expect(card).toContainText('direction requests and website clicks from your listing, over the 30 days before that.');
    await expect(card).toContainText('3 of your latest reviews had no reply then.');
    await expect(card).not.toContainText(/last 30 days|no reply yet/);
    await expect(card.getByRole('button', { name: 'Reconnect your listing' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
  });

  test('read this morning: the last 30 days, as before', async ({ page }) => {
    const card = await listing(page, { status: 'connected', health: 'ok' }, '2026-12-22T09:00:00Z');
    await expect(card).toContainText('direction requests and website clicks from your listing, over the last 30 days.');
    await expect(card).toContainText('3 of your latest reviews have no reply yet.');
    await expect(card).not.toContainText('These are from');
  });
});
