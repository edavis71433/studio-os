import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, CLIENT_NAV, ALL_FEATURES, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 374: the site's Analytics shows who read the site last week, from the host's own
// counts (GET /analytics/robots): the AI tools by name, the search engines, the other robots, and
// the addresses people and robots asked for that the site doesn't have, each a link away from a
// forward. The page asks once per visit; the server asks the host at most once a day. A site that
// isn't live here, a server from before and a site on someone else's host show no card.
const CLIENT = 'aaaaaaaa-3743-4374-8374-aaaaaaaaaaaa';
// the page's clock, held an hour after the read the fixtures carry (2026-12-06T16:00Z)
const NOW = '2026-12-06T17:00:00Z';
const scoped = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: CLIENT_NAV, plan_key: 'agency', upsell: null,
} };
const DASH = (external = false) => ({ data: {
  period: 'this_month', generated_at: '2026-12-06T16:00:00Z',
  sales: { pipeline: null, won: null, enquiries: null, support: null, invoices: null, recent_wins: [] },
  website: {
    traffic: { visitors: 120, pageviews: 300, actions: 4, top_pages: [{ path: '/', views: 200 }], top_sources: [{ source: 'Google', visits: 60, share: 50 }], weekly: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], has_data: true },
    search: null,
    ...(external ? { hosting: { external: true, domain: 'their-site.test', visitors_reason: 'x', search_reason: 'y' } } : {}),
  },
} });
const WEEK = { data: {
  state: 'ok', at: '2026-12-06T16:00:00.000Z', from: '2026-11-29T16:00:03.000Z', to: '2026-12-06T16:00:00.000Z', days: 7,
  ai: { total: 46, tools: [{ name: 'Meta AI', n: 23 }, { name: 'ChatGPT', n: 13 }, { name: 'Common Crawl', n: 3 }, { name: 'Claude', n: 2 }, { name: 'Exa', n: 1 }, { name: 'Others', n: 4 }] },
  search: { total: 25, engines: [{ name: 'Bing', n: 12 }, { name: 'Google', n: 12 }, { name: 'Apple', n: 1 }] },
  other_robots: 20, previews: 3, tools: 984,
  missing: [{ path: '/old-menu', people: 4, robots: 5 }, { path: '/blog/spring-specials', people: 0, robots: 11 }, { path: '/reservations', people: 1, robots: 0 }],
  missing_more: 2, partial: false, stale: false, tried_at: '2026-12-06T16:00:00.000Z', ai_allowed: true,
} };
const card = (page: Page) => page.locator('#robotsSlot section.card');
const countAsks = (page: Page) => { const seen: string[] = []; page.on('request', (r) => { if (r.url().includes('/functions/v1/presence/analytics/robots')) seen.push(r.url()); }); return seen; };

test.describe('Robots and AI tools on the site\'s Analytics (builder item 374)', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });

  test('the week: AI tools by name, search engines, other robots, the missing addresses and a way to forward them', async ({ page }) => {
    const asks = countAsks(page);
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(), '/analytics/robots': WEEK } });
    await page.goto(`/analytics.html?view=website&client=${CLIENT}`);
    const c = card(page);
    await expect(c.getByRole('heading', { name: 'Robots and AI tools', level: 3 })).toBeVisible();
    await expect(c.locator('.card-h .s')).toHaveText('Last 7 days');
    await expect(c.locator('#robotsAi')).toHaveText('46reads by AI tools');
    await expect(c.locator('.srcs > span:not(.n)')).toHaveText(['Meta AI', 'ChatGPT', 'Common Crawl', 'Claude', 'Exa', 'Others']);
    await expect(c.locator('.srcs > span.n')).toHaveText(['23', '13', '3', '2', '1', '4']);
    await expect(c.getByText('Search engines read it 25 times: Bing 12 · Google 12 · Apple 1. Other robots, like SEO tools and link checkers: 20 times.')).toBeVisible();
    await expect(c.getByRole('heading', { name: 'Addresses asked for that aren’t here', level: 4 })).toBeVisible();
    const rows = c.locator('#robotsMissing .prow');
    await expect(rows.locator('.t b')).toHaveText(['/old-menu', '/blog/spring-specials', '/reservations']);
    await expect(rows.nth(0)).toContainText('4people');
    await expect(rows.nth(0)).toContainText('5robots');
    await expect(rows.nth(1).locator('.n')).toHaveText(['11robots']);   // nobody's browser: no "0 people"
    await expect(rows.nth(2).locator('.n')).toHaveText(['1person']);
    await expect(c.getByText('And 2 more.')).toBeVisible();
    await expect(c.getByRole('link', { name: 'Old addresses, in Search' })).toHaveAttribute('href', `/presence.html?client=${CLIENT}#search`);
    await expect(c.locator('.fine')).toContainText('Not counted here: 984 times from monitoring tools and scripts, the studio’s own checks among them.');
    await expect(c.locator('.fine')).toContainText(/Read today, 4:00\sPM, and again once a day\./);
    await expect(c.locator('.fine')).not.toContainText('couldn’t be read');
    // the "Let AI assistants read this site" switch is on: no line about it
    await expect(c.getByText('You asked AI assistants not to read this site.', { exact: false })).toHaveCount(0);
    // plain words: no dashes standing in for words
    expect(await c.innerText()).not.toMatch(/[—–]/);
    const axe = await new AxeBuilder({ page }).include('#robotsSlot').analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    // one ask for the visit
    await settled(page);
    expect(asks.length).toBe(1);
  });

  test('a period change keeps the card and asks nothing more', async ({ page }) => {
    const asks = countAsks(page);
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(), '/analytics/robots': WEEK } });
    // the board answers for the period asked (the page drops an answer for another one)
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      const d = DASH();
      d.data.period = new URL(route.request().url()).searchParams.get('period') || 'this_month';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) });
    });
    await page.goto(`/analytics.html?client=${CLIENT}`);
    await expect(card(page).locator('#robotsAi')).toHaveText('46reads by AI tools');
    await page.locator('#period [data-period="last_30"]').click();
    await expect(page.locator('#period [data-period="last_30"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page).locator('#robotsAi')).toHaveText('46reads by AI tools');
    await settled(page);
    expect(asks.length).toBe(1);
  });

  test('the last counts after a failed ask, a partial read, and AI assistants switched off, each said', async ({ page }) => {
    const d = JSON.parse(JSON.stringify(WEEK));
    Object.assign(d.data, { stale: true, partial: true, ai_allowed: false, missing: [], missing_more: 0, ai: { total: 0, tools: [] }, other_robots: 0, tools: 0 });
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(), '/analytics/robots': d } });
    await page.goto(`/analytics.html?view=website&client=${CLIENT}`);
    const c = card(page);
    await expect(c.locator('#robotsAi')).toHaveText('0reads by AI tools');
    await expect(c.getByText('None this week: no AI tool asked for a page.')).toBeVisible();
    await expect(c.getByText('Search engines read it 25 times: Bing 12 · Google 12 · Apple 1.', { exact: true })).toBeVisible();
    await expect(c.getByText(/You asked AI assistants not to read this site\. Most of them respect that/)).toBeVisible();
    await expect(c.getByRole('link', { name: 'Change it in Search' })).toHaveAttribute('href', `/presence.html?client=${CLIENT}#search`);
    await expect(c.getByText('None: every address people and robots asked for is a page or a forward. Robots’ guesses, like wp-login.php, are left out.')).toBeVisible();
    await expect(c.locator('.fine')).toContainText('Some names couldn’t be read this time.');
    await expect(c.locator('.fine')).toContainText('The host couldn’t be read just now, so these are the last counts it gave.');
    await expect(c.locator('.fine')).not.toContainText('Not counted here');
  });

  test('a refusal and a failed read say so, and nothing is wrong with the website', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(), '/analytics/robots': { data: { state: 'refused', tried_at: '2026-12-06T16:00:00.000Z', ai_allowed: true } } } });
    await page.goto(`/analytics.html?view=website&client=${CLIENT}`);
    await expect(card(page).getByText('The host refused to share its counts')).toBeVisible();
    await expect(card(page).getByText(/^Nothing is wrong with the website\./)).toBeVisible();
    await page.route('**/functions/v1/presence/analytics/robots', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { state: 'unavailable', tried_at: null, ai_allowed: true } }) }));
    await page.reload();
    await expect(card(page).getByText('The host’s counts couldn’t be read just now')).toBeVisible();
    await expect(card(page).getByText('Nothing is wrong with the website. Studio OS asks the host again within the hour.')).toBeVisible();
  });

  test('no card for a site that isn\'t live here, or from a server from before', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(), '/analytics/robots': { data: { state: 'not_live' } } } });
    await page.goto(`/analytics.html?view=website&client=${CLIENT}`);
    await expect(page.getByText('120', { exact: true }).first()).toBeVisible();
    await settled(page);
    await expect(page.locator('#robotsSlot')).toBeHidden();
    await expect(page.getByText('Robots and AI tools')).toHaveCount(0);
    // a server from before answers an unknown address with nothing in it
    await page.route('**/functions/v1/presence/analytics/robots', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
    await page.reload();
    await expect(page.getByText('120', { exact: true }).first()).toBeVisible();
    await settled(page);
    await expect(page.locator('#robotsSlot')).toBeHidden();
  });

  test('a site on someone else\'s host: no card, and nothing asked', async ({ page }) => {
    const asks = countAsks(page);
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(true), '/analytics/robots': WEEK } });
    await page.goto(`/analytics.html?view=website&client=${CLIENT}`);
    await expect(page.getByText('their-site.test isn’t hosted by the studio.', { exact: false })).toBeVisible();
    await settled(page);
    await expect(page.locator('#robotsSlot')).toHaveCount(0);
    expect(asks.length).toBe(0);
  });

  test('on a phone the card is one column and the page doesn\'t scroll sideways', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the phone\'s layout');
    await installApp(page, { api: { '/portal/context': scoped, '/analytics/dashboard': DASH(), '/analytics/robots': WEEK } });
    await page.goto(`/analytics.html?view=website&client=${CLIENT}`);
    const c = card(page);
    await expect(c.locator('#robotsMissing')).toBeVisible();
    const [a, b] = await c.locator('.rb > div').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(b).toBeGreaterThan(a);   // the missing addresses sit under the AI tools, not beside them
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });
});
