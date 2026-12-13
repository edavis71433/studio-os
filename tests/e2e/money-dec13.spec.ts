import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Money fixes from the Dec 13 2026 review, the page halves (the server halves are in
// tests/presence/money_docs_dec13_test.mjs). Each failed on main (6a7cfd84):
//   26 #3, 04 #9  the late fee card: picking "A percent" or "A flat amount" empties the amount (it was in
//                 the other kind) and asks for one; a part of a percent is refused out loud, not cut to a
//                 whole one under a Saved tick
//   04 #8         Documents: a proposal and its agreement out together count once in "Out with clients";
//                 a proposal priced only by the month reads "$150 a month", not $0
// Every name and amount is made up. The clock is pinned.

const PATIENT = { timeout: 20_000 };
const at = (d: number) => daysFrom(PINNED_NOW, d);

test.describe('the late fee card (26 #3, 04 #9)', () => {
  async function open(page: Page, puts: Array<Record<string, unknown>>) {
    await pinClock(page);
    const SETTINGS = { industry_key: 'generic', stage_stale_days: { lead: 7, qualified: 10, proposal: 14, contract: 7 }, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 };
    await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Brightline Studio' } }, '/settings': { data: SETTINGS }, '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
    await page.route((u) => u.pathname.endsWith('/presence/settings'), async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON(); puts.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...SETTINGS, ...body } }) });
    });
    await page.goto('/settings.html');
    await expect(page.locator('#f-latevalue')).toHaveValue('25.00', PATIENT);
  }

  test('picking "A percent" empties the $25.00 and asks for the percent, so $25 can never become 25%', async ({ page }) => {
    const puts: Array<Record<string, unknown>> = [];
    await open(page, puts);
    await page.locator('#f-latemode').selectOption('percent');
    const value = page.locator('#f-latevalue');
    await expect(value).toHaveValue('');   // was left at 25.00, then saved as 25%
    await expect(page.locator('#fs-f-latevalue')).toContainText('Enter a percent from 0 to 100', PATIENT);   // was silent: nothing saved, nothing said
    expect(puts.length).toBe(0);
    await value.fill('2');
    await value.press('Tab');
    await expect.poll(() => puts.length, PATIENT).toBe(1);
    expect(puts[0]).toMatchObject({ late_fee_mode: 'percent', late_fee_value: 2 });
  });

  test('a percent of 1.5 is refused out loud, never saved as 1 under a Saved tick', async ({ page }) => {
    const puts: Array<Record<string, unknown>> = [];
    await open(page, puts);
    await page.locator('#f-latemode').selectOption('percent');
    const value = page.locator('#f-latevalue');
    await value.fill('1.5');
    await value.press('Tab');
    await expect(page.locator('#fs-f-latevalue')).toContainText('Use a whole percent, like 2 or 5', PATIENT);
    expect(puts.filter((p) => p.late_fee_mode === 'percent').length).toBe(0);   // was saved as 1
  });
});

test.describe('the Documents band and rows (04 #8)', () => {
  const D = (n: number) => `d${n}d${n}d${n}d-1213-4111-8111-00000000000${n}`;
  const doc = (n: number, over: Record<string, unknown>) => ({ kind: 'proposal', id: D(n), deal_id: `deal-${n}`, deal_title: 'Website refresh', deal_gone: false, title: 'Proposal', version: 1, business: 'Harbor Yoga', person: 'Sam Ortiz', amount_cents: 480000, plan: null, value_cents: 480000, state: 'out', replaced_by: null, sent_at: at(-12), opened_at: null, expires_at: at(20), decided_at: null, created_at: at(-12), reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: true, view_url: `https://fn.example/doc/${n}`, ...over });
  const ITEMS = [
    doc(1, {}),   // a $4,800 proposal…
    doc(2, { kind: 'contract', deal_id: 'deal-1', title: 'Service agreement', amount_cents: 480000, plan: undefined, value_cents: undefined, sent_at: at(-2), created_at: at(-2) }),   // …and its agreement, out together
    doc(3, { deal_id: 'deal-3', deal_title: 'Care plan', business: 'Corner Café', amount_cents: 0, plan: { cents: 15000, every: 'month' }, value_cents: 180000, sent_at: at(-3), created_at: at(-3) }),   // priced only by the month
  ];
  async function open(page: Page) {
    await pinClock(page);
    await installApp(page, { api: { '/sales/documents': { data: { items: ITEMS, today: PINNED_NOW.slice(0, 10), partial: false } } } });
    await page.goto('/documents.html');
  }
  const row = (page: Page, n: number) => page.locator(`[data-doc="${D(n)}"]`).filter({ visible: true });

  test('a proposal and its agreement out together count once; a monthly plan counts its first year', async ({ page }) => {
    await open(page);
    // $4,800 once for deal 1 (was $9,600 with its agreement) + $1,800, a year of $150 a month (was $0)
    await expect(page.locator('.wall .hero .v')).toHaveText('$6,600', PATIENT);
  });

  test('the monthly-only proposal reads "$150 a month", not $0', async ({ page }) => {
    await open(page);
    await expect(row(page, 3).locator('.amt')).toHaveText('$150 a month', PATIENT);
    await expect(row(page, 1).locator('.amt')).toHaveText('$4,800');
  });
});
