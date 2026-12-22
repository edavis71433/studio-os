import { test, expect, type Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 373: Usage stopped at publishes and storage; AI, map scans and emails were known
// elsewhere, and nothing set the cost beside what the client pays. Each client now shows the
// month's cost, its parts, and their retainer beside it (GET /agency/usage's cost, foldCosts in
// supabase/functions/presence/agency/usage.ts; client_cost_373_test.mjs covers the server).
// Fake names only.
const NOW = '2026-11-30T15:00:00Z';
const MB = 1024 ** 2;
const site = (over: Record<string, unknown>) => ({ site_id: '', name: '', edition: 'presence', state: 'live', state_words: 'Live', address: '', domain: null, ...over });
const SITES = [
  site({ site_id: 's1', name: 'Bluebird Bakery', address: 'https://bluebird.example' }),
  site({ site_id: 's2', name: 'Harbor Dental', edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: 'https://harbor.example' }),
];
const cost = (over: Record<string, unknown>) => ({ publishes_cents: 0, ai: { cents: 0 }, scans: { count: 0, cents: 0 }, emails: { count: 0, cents: 0 }, emails_why: null, total_cents: 0, retainer: null, ...over });
const use = (over: Record<string, unknown>) => ({ publishes: 0, restores: 0, skipped: 0, cost_cents: 0, publishes_why: null, burst: null, storage: { bytes: 10 * MB, files: 3 }, visits: { value: 100, prior: 100 }, visits_why: null, ...over });
const USAGE = {
  data: {
    s1: use({ publishes: 4, cost_cents: 40, cost: cost({ publishes_cents: 40, ai: { cents: 192 }, scans: { count: 1, cents: 160 }, emails: { count: 40, cents: 1.6 }, total_cents: 393.6, retainer: { monthly_cents: 25000, currency: 'usd' } }) }),
    s2: use({ publishes: null, publishes_why: 'hosted_elsewhere', visits: null, visits_why: 'hosted_elsewhere', cost: cost({ emails: { count: 12, cents: 0.48 }, total_cents: 0.48 }) }),
  },
  totals: { publishes: 4, restores: 0, skipped: 0, cost_cents: 40, bytes: 20 * MB, files: 6, visits: 100 },
  days: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, publishes: 0 })),
  month: '2026-11', month_label: 'November', visits_month: '2026-10', visits_label: 'October', prior_label: 'September',
  plan: { cost_cents: 10, credits: 15, host: { ok: false, why: 'no_token' } },
  cost_totals: { cost_cents: 394.08, retainer_cents: 25000 },
  partial: false,
};
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }, { key: 'usage', label: 'Usage', href: '/usage.html', hidden: true }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };

async function open(page: import('@playwright/test').Page, usage: unknown) {
  await pinClock(page, NOW);
  await installApp(page, { api: { '/portal/context': ctx, '/agency/sites': { data: SITES, partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/usage(\?.*)?$/, (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(usage) }));
  await page.goto('/usage.html');
  await expect(page.locator('tr[data-site="s1"]')).toBeVisible();
}

test('each client shows what they cost this month, part by part, beside their retainer', async ({ page }) => {
  await open(page, USAGE);
  const s1 = page.locator('tr[data-site="s1"] td.c-cost');
  await expect(s1.locator('.cv')).toHaveText('≈ $3.94');
  await expect(s1.locator('.cd')).toHaveText('Publishes 40¢ · AI words $1.92 · Map scans $1.60 · 40 emails 2¢');
  await expect(s1.locator('.rt')).toHaveText('Retainer $250 a month');
  const s2 = page.locator('tr[data-site="s2"] td.c-cost');
  await expect(s2.locator('.cv')).toHaveText('≈ under 1¢');
  await expect(s2.locator('.rt')).toHaveText('No retainer set up');
  await expect(page.locator('#allCost')).toHaveText('About $3.94 for every client in all, with publishes, AI words and pictures, map scans and emails, beside $250 a month of retainers');
  // sorting by cost puts the costliest first
  await page.locator('#sortSel').selectOption('cost');
  await expect(page.locator('.utable tbody tr').first()).toHaveAttribute('data-site', 's1');
});

test('before the database step, emails say they aren’t counted per client yet, never a zero', async ({ page }) => {
  const before = { ...USAGE, data: { ...USAGE.data, s1: { ...USAGE.data.s1, cost: cost({ publishes_cents: 40, ai: { cents: 192 }, scans: { count: 0, cents: 0 }, emails: null, emails_why: 'not_ready', total_cents: 232, retainer: null }) } } };
  await open(page, before);
  const s1 = page.locator('tr[data-site="s1"] td.c-cost');
  await expect(s1).toContainText('Emails aren’t counted per client yet');
  await expect(s1.locator('.cd').first()).toHaveText('Publishes 40¢ · AI words $1.92');
});

test('on a phone the cost takes the card’s width, with its own label', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'the phone card');
  await open(page, USAGE);
  const cell = page.locator('tr[data-site="s1"] td.c-cost');
  await expect(cell.locator('.ml')).toHaveText('Cost · retainer');
  const row = (await page.locator('tr[data-site="s1"]').boundingBox())!, box = (await cell.boundingBox())!;
  expect(box.width).toBeGreaterThan(row.width * 0.8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
