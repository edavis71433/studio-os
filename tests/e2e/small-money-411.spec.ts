import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Small money faults, Dec 22 2026. Sales 360 (F456): Customers' table never said what a customer owes.
// Sales 360 (F483): Won this month counts a plan's first year and nothing said so. Sales 346: a retainer
// that couldn't be read was left out of the client's portal. Hermetic; every name is made up. The server's
// side is in tests/presence/small_money_411_test.mjs.
const AT = '2026-12-18T20:00:00Z';
const [OAK, PINE, ELM] = [1, 2, 3].map((n) => `cccccccc-4110-4411-8411-00000000000${n}`);
const cust = (client_id: string, name: string) => ({ client_id, name, business_name: name, person_name: '', email: 'x@y.example', project_id: null, project_name: name, status: 'active', customer_site_id: null, open_support: 0, project_count: 1 });
const owes = (client_id: string, amount_cents: number, state: string, due_date: string) => ({ id: `i-${client_id}-${amount_cents}`, client_id, amount_cents, state, status: 'open', due_date });
const table = (page: Page) => page.addInitScript(() => { try { localStorage.setItem('dds-display:customers', 'table'); } catch { /* */ } });

test.describe('Small money faults (sales 346, 360)', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, AT); });

  test('Customers, Table: what each one owes you, what is overdue, and it sorts by amount', async ({ page }) => {
    await table(page);
    await installApp(page, { api: {
      '/studio/customers': { data: [cust(OAK, 'Oak Bakery'), cust(PINE, 'Pine Florist'), cust(ELM, 'Elm Studio')] },
      '/sales/receivables': { data: { items: [owes(OAK, 120000, 'upcoming', '2026-12-30'), owes(OAK, 60000, 'overdue', '2026-12-01'), owes(PINE, 9900, 'overdue', '2026-12-02')] } },
    } });
    await page.goto('/customers.html');
    const cell = (id: string) => page.locator(`tr[data-open="${id}"] td[data-col="owed"]`);
    await expect(page.locator('th[data-col="owed"]')).toHaveText('Owes you');
    await expect(cell(OAK)).toHaveText('$1,800$600 overdue');
    await expect(cell(PINE)).toHaveText('$99overdue');
    await expect(cell(ELM)).toHaveText('—');
    const sort = page.locator('[data-sort="owed"]');
    await sort.click(); await expect(page.locator('tr[data-open]').first()).toHaveAttribute('data-open', ELM);
    await page.locator('[data-sort="owed"]').click(); await expect(page.locator('tr[data-open]').first()).toHaveAttribute('data-open', OAK);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });

  test('Customers, Table: amounts that couldn’t be read say so, never “nothing owed”', async ({ page }) => {
    await table(page);
    await installApp(page, { api: { '/studio/customers': { data: [cust(OAK, 'Oak Bakery')] } } });
    await page.route('**/functions/v1/presence/sales/receivables**', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"read_failed"}' }));
    await page.goto('/customers.html');
    await expect(page.locator(`tr[data-open="${OAK}"] td[data-col="owed"]`)).toHaveText('couldn’t load');
  });

  const SUMMARY = { data: { total: 3, open: { count: 1, value_cents: 500000 }, won_month: { count: 2, value_cents: 195000 }, win_rate: { pct: 67, won: 2, lost: 1 }, by_stage: [], expected: { value_cents: 250000 }, ar: { outstanding_cents: 65000, count: 1, overdue_count: 0 } } };
  test('Won this month says a plan counts its first full year', async ({ page }) => {
    await installApp(page, { role: 'staff', api: { '/sales/summary': SUMMARY, '/sales/deals': { data: [] } } });
    await page.goto('/agency.html');
    await expect(page.locator('#stat-won .ss')).toHaveText('2 deals · plans count a full year');
  });

  test('when the days deals were won can’t be read, Home and Pipeline say so, never “none yet”', async ({ page }) => {
    await installApp(page, { role: 'staff', api: { '/sales/summary': { data: { ...SUMMARY.data, won_month: null } }, '/sales/deals': { data: [] } } });
    await page.goto('/agency.html');
    await expect(page.locator('#stat-won')).toContainText('We couldn’t count it just now');
    await page.goto('/pipeline.html');
    await expect(page.locator('.st', { hasText: 'Won this month' })).toContainText('couldn’t be counted just now');
  });

  test('…and Settings never works out what is left to find from “$0 won” (sales 428)', async ({ page }) => {
    await installApp(page, { role: 'staff', api: { '/sales/summary': { data: { ...SUMMARY.data, won_month: null } }, '/sales/goal-ai': { data: { goal_cents: 800000, ai_on: false, ai_on_at: null } } } });
    await page.goto('/settings.html#goal');
    await expect(page.locator('#goalEx')).toHaveText('We couldn’t count what you won this month just now.');
  });
});
