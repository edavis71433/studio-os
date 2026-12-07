import { test, expect, Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 526 (whole-product check of Nov 29 2026, live test of Nov 30): Health's Hosting
// card stayed a green "OK" while its own pace said the credits ran out before the renewal, and
// at zero credits the host pauses every client site, not only publishing. Now the card is amber
// when the week's pace runs out before the renewal (or 75% is used) and red, "Act now", when it
// runs out within a week (or 90% is used, or the credits are gone), and a red card turns the
// page's banner red and names it. The words are the server's own (bad_days_526_test.mjs drives
// the server); this spec checks the page draws them. Fake names only.

const NOW = '2026-11-30T12:00:00Z';
const BILLING = { href: 'https://app.netlify.com/teams/sample-studio/billing/general', words: 'Usage & billing at Netlify' };
const RED = 'Pro, 5,000 credits a period; about 3,705 credits used, counted from the publishes: 247 publishes at the host since Nov 11, at 15 credits each. 98 of them in the last 7 days. Visits spend credits too and aren’t in the count. About 1,295 of 5,000 left, 74% used. At this week’s pace that’s about 6 more days, to Dec 6, before it renews Dec 11. Sites are up and publishing is on for now. At zero credits the host pauses every client site, not only publishing, unless auto recharge is on: turn it on or add credits at the host now.';
const AMBER = 'Pro, 5,000 credits a period; about 3,000 credits used, counted from the publishes: 200 publishes at the host since Nov 11, at 15 credits each. 93 of them in the last 7 days. Visits spend credits too and aren’t in the count. About 2,000 of 5,000 left, 60% used. At this week’s pace that’s about 10 more days, to Dec 10, before it renews Dec 11. Sites are up and publishing is on. At zero credits the host pauses every client site, not only publishing, unless auto recharge is on, so check it at the host.';
const HC = (hosting: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ data: { overall: 'attention', areas: [
  { key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' },
  { key: 'billing', label: 'Billing', state: 'attention', detail: '1 with payment trouble, 0 lapsed.' },
  { key: 'hosting', label: 'Hosting', link: BILLING, ...hosting },
], ...over } });
const hostingCard = (page: Page) => page.locator('.card.area', { has: page.locator('.t', { hasText: /^Hosting$/ }) });
const colour = (page: Page, sel: string, prop: 'borderLeftColor' | 'color') => page.evaluate(([s, p]) => { const el = document.querySelector(s); return el ? getComputedStyle(el)[p as 'color'] : ''; }, [sel, prop] as const);

test.describe('Health Center: the hosting credits turn amber, then red, with the forecast (builder item 526)', () => {
  test('red: "Act now", a red edge, first in its band, and the banner names it', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'attention', urgent: true, detail: RED }, { urgent: true }) } });
    await page.goto('/admin-health.html#behind');
    const card = hostingCard(page);
    await expect(card).toHaveClass(/\battention\b/);
    await expect(card).toHaveClass(/\burgent\b/);
    await expect(card.locator('.pill')).toHaveText('Act now');
    await expect(card).toContainText('At this week’s pace that’s about 6 more days, to Dec 6, before it renews Dec 11.');
    await expect(card).toContainText('At zero credits the host pauses every client site, not only publishing');
    await expect(card.getByRole('link', { name: 'Usage & billing at Netlify' })).toHaveAttribute('href', BILLING.href);
    // red, not the amber of a card that only needs a look
    const red = await colour(page, '.card.area.urgent', 'borderLeftColor');
    const amber = await colour(page, '.card.area.attention:not(.urgent)', 'borderLeftColor');
    expect(red).not.toBe(amber);
    expect(red).toBe(await page.evaluate(() => { const p = document.createElement('i'); p.style.color = 'var(--bad)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; }));
    // the red one leads the money band, before the amber one
    await expect(page.locator('.card.area .t')).toHaveText(['Hosting', 'Billing', 'Platform']);
    const banner = page.locator('.overall');
    await expect(banner).toHaveClass(/\burgent\b/);
    await expect(banner).toHaveText('⚠ Hosting needs you now.');
    await expect(page.locator('.kpi', { hasText: 'Needs a look' })).toContainText('2');
  });

  test('amber: "Needs a look", the forecast, and no red anywhere', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'attention', detail: AMBER }) } });
    await page.goto('/admin-health.html#behind');
    const card = hostingCard(page);
    await expect(card).toHaveClass(/\battention\b/);
    await expect(card).not.toHaveClass(/\burgent\b/);
    await expect(card.locator('.pill')).toHaveText('Needs a look');
    await expect(card).toContainText('At this week’s pace that’s about 10 more days, to Dec 10, before it renews Dec 11.');
    await expect(card).toContainText('so check it at the host.');
    await expect(page.locator('.overall')).not.toHaveClass(/\burgent\b/);
    await expect(page.getByText('Some areas need a look.')).toBeVisible();
    await expect(page.locator('.pill.urgent')).toHaveCount(0);
  });

  test('a red card only counts when the server says it is a card that needs a look', async ({ page }) => {
    await pinClock(page, NOW);
    // an area the server marks urgent but OK is drawn as OK: the colour follows the state
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'ok', urgent: true, detail: 'Pro, 5,000 credits a period; about 1,000 credits used.' }) } });
    await page.goto('/admin-health.html#behind');
    await expect(hostingCard(page).locator('.pill')).toHaveText('OK');
    await expect(page.locator('.overall')).not.toHaveClass(/\burgent\b/);
  });

  test('on a phone the red card and banner fit, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await pinClock(page, NOW);
    await installApp(page, { api: { '/admin/health-center': HC({ state: 'attention', urgent: true, detail: RED }, { urgent: true }) } });
    await page.goto('/admin-health.html#behind');
    await expect(hostingCard(page).locator('.pill')).toHaveText('Act now');
    await expect(page.locator('.overall')).toHaveText('⚠ Hosting needs you now.');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, 'the page must not scroll sideways').toBeLessThanOrEqual(1);
  });
});
