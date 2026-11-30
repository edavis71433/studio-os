import { test, expect, Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 464, the editor's half: restaurant words never show on other trades. A plumber's
// Business details doesn't ask for an "Online ordering link", its empty Blog, Questions and
// Reviews show a plumber's kind of example (not "Summer patio is open."), and a bakery's editor
// calls its list a Menu, as its site does. The server's half is tests/presence/trade_words_464_test.mjs.
const HEALTH = { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Nov 8', detail: 'published by you' }, domain: { label: 'x.example', state: 'ok', detail: '' } } } };
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };

async function mount(page: Page, industry: string, hash: string, identity: Record<string, string> = {}) {
  const site = { id: 's1', edition: 'presence', status: 'live', template_slug: industry === 'bakery' ? 'meadow' : 'harbor', template_version: 1, custom_domain: 'x.example', last_published_at: '2026-11-08T12:00:00Z' };
  await installApp(page, { api: {
    '/site': { data: { site, identity: { business_name: 'Copper Line', ...identity }, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/health': HEALTH, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/settings': { data: { industry_key: industry } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } }, '/brand/profile': { data: null },
    '/portal/context': ctx,
  } });
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await pinClock(page);   // the fixtures hold dates (a last publish), so the page's clock is held too
  await page.goto('/presence.html' + hash);
}
const ordering = (page: Page) => page.locator('#f-ordering_url').locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " field ")][1]');

test.describe('every trade speaks its own words in the editor (builder item 464)', () => {
  test('a plumber’s Business details doesn’t ask for an online ordering link', async ({ page }) => {
    await mount(page, 'plumber', '#business');
    await expect(page.locator('#f-business_name')).toHaveValue('Copper Line');
    await expect(ordering(page)).toBeHidden();
    await expect(page.locator('#f-booking_url')).toBeVisible();
    await expect(page.locator('.navitem[data-view="offerings"]').first()).toHaveText('Services');   // the page's words were read for this trade
  });

  test('a plumber who already set an ordering link still sees it', async ({ page }) => {
    await mount(page, 'plumber', '#business', { ordering_url: 'https://order.example/copper' });
    await expect(page.locator('#f-ordering_url')).toHaveValue('https://order.example/copper');
    await expect(ordering(page)).toBeVisible();
  });

  test('a bakery is asked for one, and its list is a Menu, as on its site', async ({ page }) => {
    await mount(page, 'bakery', '#business');
    await expect(page.locator('#f-business_name')).toHaveValue('Copper Line');
    await expect(ordering(page)).toBeVisible();
    await expect(page.locator('.navitem[data-view="offerings"]').first()).toHaveText('Menu');
  });

  test('a plumber’s empty Blog, Questions and Reviews show a plumber’s kind of example', async ({ page }) => {
    await mount(page, 'plumber', '#updates');
    await expect(page.locator('#postList .estate .eq, #postList .estate').first()).toContainText('We are now open on Saturdays.');
    await expect(page.locator('#postList')).not.toContainText('patio');
    await page.goto('/presence.html#faqs');
    await expect(page.locator('#faqList')).toContainText('“How soon can you fit me in?”');
    await expect(page.locator('#faqList')).not.toContainText('walk-ins');
    await page.goto('/presence.html#testimonials');
    await expect(page.locator('#tesList')).toContainText('“Friendly, quick and fair. We’ll be back.”');
    await expect(page.locator('#tesList')).not.toContainText('gnocchi');
  });

  test('a bakery’s empty Blog keeps its own example', async ({ page }) => {
    await mount(page, 'bakery', '#updates');
    await expect(page.locator('#postList')).toContainText('Summer patio is open.');
  });
});
