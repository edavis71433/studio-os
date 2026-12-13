import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder list item 448 (full review of Nov 29 2026, back office findings 1 and 6, live finding
// 11): the host's API says 0 credits used, and the pages believed it. Now the credits used are
// counted from the host's own deploy lists (lib/host_credits.ts readHostCredits), a figure that
// isn't known is a grey "Not known" on the Health Center, never a green OK, and both pages link
// the host's Usage & billing page, where the real balance is. The details are the server's own
// words (host_credits_count_448_test.mjs drives the server); this spec checks the pages draw them.
// Fake names only.

const NOW = '2026-11-29T20:00:00Z';
const BILLING = { url: 'https://app.netlify.com/teams/sample-studio/billing/general', words: 'Usage & billing at Netlify' };
const NOT_KNOWN = 'Pro, 5,000 credits a period, renews Dec 11. Credits used: not known. The host reports 0, which it does even when credits were spent, and its publishes couldn’t be counted just now. At zero credits the host pauses every site, so check its Usage & billing page.';
const COUNTED = 'Pro, 5,000 credits a period; about 3,900 credits used, counted from the publishes: 260 publishes at the host since Nov 11, at 15 credits each. About 1,100 of 5,000 left, 78% used. At this pace that’s about 5 more days, to Dec 4, before it renews Dec 11. Publishing is on.';
const HC = (hosting: Record<string, unknown>, overall = 'ok') => ({ data: { overall, areas: [
  { key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' },
  { key: 'billing', label: 'Billing', state: 'ok', detail: '1 Studio OS plan active, all paid up.' },
  { key: 'hosting', label: 'Hosting', ...hosting },
] } });
const hostingCard = (page: Page) => page.locator('.card.area', { has: page.locator('.t', { hasText: /^Hosting$/ }) });
const noSideScroll = async (page: Page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'the page must not scroll sideways').toBeLessThanOrEqual(1);
};

test.describe('Health Center: the hosting credits, counted or not known (builder item 448)', () => {
  test('credits used not known: a grey "Not known" card, never a green OK, with the host’s billing page', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'unknown', detail: NOT_KNOWN, link: { href: BILLING.url, words: BILLING.words } }) } });
    await page.goto('/admin-health.html#behind');
    const card = hostingCard(page);
    await expect(card).toHaveClass(/\bunknown\b/);
    await expect(card).not.toHaveClass(/\bok\b/);
    await expect(card.locator('.pill')).toHaveText('Not known');
    await expect(card).toContainText('Credits used: not known.');
    await expect(card).not.toContainText('Publishing is on');
    // grey: the same neutral as an area that is off, not the green of one that is OK
    const colours = await page.evaluate(() => {
      const css = (sel: string) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).borderLeftColor : ''; };
      const probe = document.createElement('section'); probe.className = 'card area off'; document.body.appendChild(probe);
      const off = getComputedStyle(probe).borderLeftColor; probe.remove();
      return { hosting: css('.card.area.unknown'), ok: css('.card.area.ok'), off };
    });
    expect(colours.hosting).toBe(colours.off);
    expect(colours.hosting).not.toBe(colours.ok);
    const bill = card.getByRole('link', { name: 'Usage & billing at Netlify' });
    await expect(bill).toHaveAttribute('href', BILLING.url);
    await expect(bill).toHaveAttribute('target', '_blank');
    await expect(bill).toHaveAttribute('rel', /noopener/);
    await expect(card.getByRole('link', { name: /Open Usage/ })).toHaveAttribute('href', '/usage.html');
    // Money & usage puts the one that couldn't be judged before the one that is fine; Notices follows
    await expect(page.locator('.card.area .t')).toHaveText(['Hosting', 'Billing', 'Platform']);
    // the honest counts: the grey one is "off or not known", and the page as a whole is calm
    await expect(page.locator('.kpi', { hasText: 'Off or not known' })).toContainText('1');
    await expect(page.locator('.kpi', { hasText: 'Running clean' })).toContainText('2');
    await expect(page.getByText('Everything is running normally.')).toBeVisible();
  });

  test('counted at the host: about N credits, counted from the publishes, and the billing page', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'attention', detail: COUNTED, link: { href: BILLING.url, words: BILLING.words } }, 'attention') } });
    await page.goto('/admin-health.html#behind');
    const card = hostingCard(page);
    await expect(card).toHaveClass(/\battention\b/);
    await expect(card.locator('.pill')).toHaveText('Needs a look');
    await expect(card).toContainText('about 3,900 credits used, counted from the publishes');
    await expect(card).toContainText('260 publishes at the host since Nov 11, at 15 credits each');
    await expect(card.getByRole('link', { name: 'Usage & billing at Netlify' })).toHaveAttribute('href', BILLING.url);
    await expect(page.locator('.kpi', { hasText: 'Off / not set up' })).toContainText('0');
  });

  test('on a phone the grey card and its two links fit, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'unknown', detail: NOT_KNOWN, link: { href: 'https://app.netlify.com/', words: 'Open Netlify, then Usage & billing' } }) } });
    await page.goto('/admin-health.html#behind');
    const card = hostingCard(page);
    await expect(card.getByRole('link', { name: 'Open Netlify, then Usage & billing' })).toHaveAttribute('href', 'https://app.netlify.com/');
    await expect(card.getByRole('link', { name: /Open Usage/ })).toBeVisible();
    await noSideScroll(page);
  });

  test('an area’s own link must be a web address: anything else is left out', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'unknown', detail: NOT_KNOWN, link: { href: 'javascript:alert(1)', words: 'Bad link' } }) } });
    await page.goto('/admin-health.html#behind');
    await expect(hostingCard(page).getByRole('link', { name: 'Bad link' })).toHaveCount(0);
    await expect(hostingCard(page).getByRole('link', { name: /Open Usage/ })).toBeVisible();
  });
});

// ── Usage: the gauge reads the counted figure ──
const site = (over: Record<string, unknown>) => ({ site_id: '', name: '', edition: 'presence', state: 'live', state_words: 'Live', address: '', domain: null, ...over });
const SITES = [site({ site_id: 's1', name: 'Bluebird Bakery', address: 'https://bluebird.example' })];
const days = Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, publishes: i === 19 ? 1 : 0 }));
const PLAN = { ok: true, team: 'Sample Studio', plan: 'Pro', credits_included: 5000, period_start: '2026-11-11T00:00:00Z', next_period_start: '2026-12-11T00:00:00Z', exceeded: false, read_at: NOW, why: null, account_id: 'team-1', slug: 'sample-studio', billing: BILLING };
const COUNT = { publishes: 260, credits: 3900, since: '2026-11-11T00:00:00.000Z', projects: 2, complete: true, counted_at: NOW };
const usage = (host: Record<string, unknown>) => ({
  data: { s1: { publishes: 1, restores: 0, skipped: 0, cost_cents: 10, publishes_why: null, burst: null, storage: { bytes: 10 * 1024 ** 2, files: 3 }, visits: { value: 100, prior: 90 }, visits_why: null } },
  totals: { publishes: 1, restores: 0, skipped: 0, cost_cents: 10, bytes: 10 * 1024 ** 2, files: 3, visits: 100 }, days,
  month: '2026-11', month_label: 'November', visits_month: '2026-10', visits_label: 'October', prior_label: 'September',
  plan: { cost_cents: 10, credits: 15, host }, storage_limit: 1024 ** 3, partial: false,
});
const USAGE_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }, { key: 'usage', label: 'Usage', href: '/usage.html', hidden: true }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const studioContext = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: USAGE_NAV, plan_key: 'agency', upsell: null } };
async function openUsage(page: Page, host: Record<string, unknown>) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await pinClock(page, NOW);
  await installApp(page, { api: { '/portal/context': studioContext, '/agency/sites': { data: SITES, partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/usage(\?.*)?$/, (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(usage(host)) }));
  await page.goto('/usage.html');
  await expect(page.locator('.uband .gauge .gl')).toBeVisible();
  return errors;
}

test.describe('Usage: the host’s credits, counted from its own deploy lists (builder item 448)', () => {
  test('counted: "about N of M credits used, counted from the publishes", the bar, and the billing page', async ({ page }) => {
    const errors = await openUsage(page, { ...PLAN, credits_used: 3900, used_from: 'count', counted: COUNT, count_why: null });
    const g = page.locator('.uband .gauge');
    await expect(g.locator('.gl')).toContainText('About 3,900 of 5,000 credits used, counted from the publishes, renews Dec 11');
    await expect(g.locator('.gl')).toContainText('78%');
    await expect(g.locator('.fill')).toHaveAttribute('style', 'width:78%');
    await expect(g.locator('.gc')).toContainText('260 publishes at the host since Nov 11, your app’s own updates included, at 15 credits each.');
    const bill = g.getByRole('link', { name: 'Usage & billing at Netlify' });
    await expect(bill).toHaveAttribute('href', BILLING.url);
    await expect(bill).toHaveAttribute('target', '_blank');
    await expect(g).not.toContainText('not known');
    expect(errors).toEqual([]);
  });

  test('a count that couldn’t read every list says "at least", and that the real figure may be higher', async ({ page }) => {
    await openUsage(page, { ...PLAN, credits_used: 1620, used_from: 'count', counted: { ...COUNT, publishes: 108, credits: 1620, complete: false }, count_why: null });
    const g = page.locator('.uband .gauge');
    await expect(g.locator('.gl')).toContainText('At least 1,620 of 5,000 credits used, counted from the publishes');
    await expect(g.locator('.gc')).toContainText('Some projects there couldn’t be read, so the real figure may be higher.');
  });

  test('still being counted: "not known" says so, and links the host’s front door when the team isn’t known', async ({ page }) => {
    await openUsage(page, { ...PLAN, slug: null, billing: { url: 'https://app.netlify.com/', words: 'Open Netlify, then Usage & billing' }, credits_used: null, used_from: null, counted: null, count_why: 'counting' });
    const g = page.locator('.uband .gauge');
    await expect(g.locator('.gl')).toContainText('How much of the host’s plan is used: not known');
    await expect(g.locator('.gc')).toContainText('The host reports 0 credits used, which it does even when credits were spent, and its publishes are still being counted. Look again in a minute.');
    await expect(g.getByRole('link', { name: 'Open Netlify, then Usage & billing' })).toHaveAttribute('href', 'https://app.netlify.com/');
    await expect(g.locator('.track')).toHaveCount(0);
  });

  test('on a phone the counted gauge and its link fit, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openUsage(page, { ...PLAN, credits_used: 3900, used_from: 'count', counted: COUNT, count_why: null });
    await expect(page.locator('.uband .gauge').getByRole('link', { name: 'Usage & billing at Netlify' })).toBeVisible();
    await noSideScroll(page);
  });
});
