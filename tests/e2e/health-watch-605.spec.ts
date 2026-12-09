import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 605: the Website health answer says how often the site is watched ("We check it
// every 15 minutes, around the clock", or when it was last checked once the stamp is over 75
// minutes old: lib/website_health.ts uptimeWords), but the card on the Search tab showed a check
// only when it needed a look, so the words never reached the screen. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)
const PAGE_API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Oct 5', detail: 'published by you' }, domain: { label: 'maple.example', state: 'ok', detail: '' } } } },
  '/settings': { data: { blocks: [], section_meta: {}, pages: [] } },
  '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/site': { data: { site: { id: '00000000-0000-4000-8000-000000000001', status: 'live', edition: 'presence', custom_domain: 'maple.example', template_slug: 'bistro', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' }, identity: { business_name: 'Maple & Main Realty' }, location: {}, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [] } },
  '/foundations/domain': { data: { custom_domain: 'maple.example', health: 'ok' } },
};
const EVERY = 'We check it every 15 minutes, around the clock. Visitors can reach it.';
const LATE = 'We check it around the clock — last checked 3 hours ago. Visitors can reach it.';
const HEALTH = (online: Record<string, unknown>) => ({ data: {
  overall: 'healthy', headline: 'Your website is in good shape', summary: 'Everything we check is working.', ok_count: 3, attention_count: online.state === 'attention' ? 1 : 0,
  categories: [
    { key: 'website_status', label: 'Website status', checks: [online, { title: 'Online 100% of the last 30 days', why: '', state: 'ok', status_label: 'Working' }] },
    { key: 'speed', label: 'Speed', checks: [{ title: 'Fast for most visitors: the home page shows in 1.4 s', why: '', state: 'ok', status_label: 'Working' }] },
  ],
  content_performance: null,
} });
const up = (why: string) => ({ title: 'Your website is online right now', why, state: 'ok', status_label: 'Working' });
async function openSearch(page: Page, health: unknown) {
  await installApp(page, { api: { ...PAGE_API, '/website-health': health as never } as never });
  await page.goto('/presence.html#search');
  await expect(page.locator('#healthCard')).toBeVisible();
  return page.locator('#healthCard');
}

test.describe('Website health says how often the site is watched (builder item 605)', () => {
  test('while it is up: every 15 minutes, around the clock, under the two figures', async ({ page }) => {
    const card = await openSearch(page, HEALTH(up(EVERY)));
    await expect(card.locator('.hb-facts')).toHaveText('Online 100% of the last 30 days · Fast for most visitors: the home page shows in 1.4 s');
    await expect(card.locator('.hb-watch')).toHaveText(EVERY);
    await expect(card.locator('.hb-watch')).toHaveCount(1);
  });

  test('once the check runs late, it says when it last looked', async ({ page }) => {
    const card = await openSearch(page, HEALTH(up(LATE)));
    await expect(card.locator('.hb-watch')).toHaveText(LATE);
  });

  test('a site not answering says so in the list, and no "every 15 minutes" line claims it is fine', async ({ page }) => {
    const card = await openSearch(page, HEALTH({ title: 'Your website isn’t responding right now', why: 'We just checked and it didn’t answer.', state: 'attention', status_label: 'Needs a look' }));
    await expect(card.locator('.hb-watch')).toHaveCount(0);
    await expect(card.locator('.hb-checks')).toContainText('Your website isn’t responding right now');
  });
});
