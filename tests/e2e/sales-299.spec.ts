import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 299, small fixes on Home, Customers, search and Analytics (Nov 30 test, walkers 02 and 03).
// The server's halves (each website's word on the customers list, the quick search finding the studio's
// websites for its owner) are tests/presence/sales_299_test.mjs. Earlier parts: Download my data in its own
// card (settings.spec.ts), the two-step ask once (two-step-191.spec.ts), Needs you's reasons
// (booking-needs-you-516.spec.ts), and the recurring invoice's hint (estimates-recurring.spec.ts).
// Made-up names only. The clock is pinned to Monday Nov 9 2026.

test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-09T18:00:00Z'); });
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;

test.describe('299: Customers says the website’s word, as Home does', () => {
  test('a client hosted elsewhere: the project is complete, the website is hosted elsewhere', async ({ page }) => {
    test.skip(isPhone(page), 'on a phone the row folds this column away; the preview carries it');
    await installApp(page, { api: { '/studio/customers': { data: [
      { client_id: 'c-quill', name: 'Quill Books', email: 'hi@quill.example', project_id: 'p1', project_name: 'Bookshop care', status: 'complete', customer_site_id: 'site-quill', site_words: 'Hosted elsewhere', open_support: 0, project_count: 1 },
      { client_id: 'c-green', name: 'Greenway Gardens', email: 'hi@greenway.example', project_id: 'p2', project_name: 'Garden site', status: 'active', customer_site_id: 'site-green', site_words: 'Live', open_support: 0, project_count: 1 },
      { client_id: 'c-none', name: 'No Site Yet', email: 'hi@nosite.example', project_id: 'p3', project_name: 'Logo', status: 'active', customer_site_id: null, open_support: 0, project_count: 1 },
    ] } } as never });
    await page.goto('/customers.html');
    const row = (id: string) => page.locator(`.cust[data-row="${id}"]`);
    await expect(row('c-quill').locator('.pill')).toHaveText('complete');
    await expect(row('c-quill').locator('.sitew')).toHaveText('Website: Hosted elsewhere');
    await expect(row('c-green').locator('.sitew')).toHaveText('Website: Live');
    await expect(row('c-none').locator('.sitew')).toHaveCount(0);
  });

  test('316: the Table view says it too', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:customers', 'table'); } catch { /* denied */ } });
    await installApp(page, { api: { '/studio/customers': { data: [
      { client_id: 'c-quill', name: 'Quill Books', email: 'hi@quill.example', project_id: 'p1', project_name: 'Bookshop care', status: 'complete', customer_site_id: 'site-quill', site_words: 'Hosted elsewhere', open_support: 0, project_count: 1 },
    ] } } as never });
    await page.goto('/customers.html');
    await expect(page.locator('table tbody tr').filter({ hasText: 'Quill Books' }).locator('.sitew')).toHaveText('Website: Hosted elsewhere');
  });
});

test.describe('299: a phone number reads one way', () => {
  test('the rule', async ({ page }) => {
    await installApp(page);
    await page.goto('/contacts.html');
    await page.waitForFunction(() => typeof (window as unknown as { ddsPhoneWords?: unknown }).ddsPhoneWords === 'function');
    const out = await page.evaluate(() => {
      const w = (window as unknown as { ddsPhoneWords: (p: string) => string }).ddsPhoneWords;
      return ['818-555-0181', '(818) 555-0147', '3105550123', '+1 818 555 0142', '555-0100', '+44 20 7946 0958', '818-555-0181 ext 2', ''].map(w);
    });
    expect(out).toEqual(['(818) 555-0181', '(818) 555-0147', '(310) 555-0123', '(818) 555-0142', '555-0100', '+44 20 7946 0958', '818-555-0181 ext 2', '']);
  });

  test('Contacts shows numbers typed four ways the one way, and still calls them', async ({ page }) => {
    await installApp(page);
    const people = [
      { id: 'eeeeeeee-0000-4000-8000-000000000001', name: 'Ana Ruiz', email: 'ana@example.com', phone: '818-555-0181', company: '', client_id: null, updated_at: '2026-11-08T12:00:00Z' },
      { id: 'eeeeeeee-0000-4000-8000-000000000002', name: 'Ben Ito', email: 'ben@example.com', phone: '3105550123', company: '', client_id: null, updated_at: '2026-11-08T11:00:00Z' },
      { id: 'eeeeeeee-0000-4000-8000-000000000003', name: 'Cal Moss', email: 'cal@example.com', phone: '555-0100', company: '', client_id: null, updated_at: '2026-11-08T10:00:00Z' },
    ];
    await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?|$)/, (route) => route.request().method() !== 'GET' ? route.fallback()
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: people, limit: 100, offset: 0, total: people.length }) }));
    await page.goto('/contacts.html');
    const call = (n: string) => page.locator(`a[href="tel:${n}"]`).first();
    await expect(call('818-555-0181'.replace(/\D/g, ''))).toHaveText('(818) 555-0181');
    await expect(call('3105550123')).toHaveText('(310) 555-0123');
    await expect(call('5550100')).toHaveText('555-0100');   // too short to be sure of: as typed
  });
});

test.describe('299: Analytics names every stage in full', () => {
  test('Pipeline right now: a stage at $0 keeps its whole name at 1,440 px', async ({ page }) => {
    test.skip(isPhone(page), 'the width the test saw it at is a computer’s');
    await page.setViewportSize({ width: 1440, height: 760 });
    const ctx = { data: {
      site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
      is_agency: true, is_operator: true, sees_full_workspace: true, is_client_portal: false,
      capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
    } };
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(2025, 11 + i, 1)); const m = d.toISOString().slice(0, 7); return { month: m, label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }) + ' ' + m.slice(0, 4), this_year: i === 11 ? 195000 : 0, last_year: 0 }; });
    await installApp(page, { api: {
      '/portal/context': ctx, '/agency/portfolio': { data: [] },
      '/analytics/portfolio': { data: { headline: '', client_count: 0, insights: [], websites: [] } },
      '/sales/reports': { data: {
        generated_at: '2026-11-09T16:00:00Z', revenue: { months, total_this_year: 195000, total_last_year: 0 },
        pipeline: { rows: [
          { stage: 'lead', label: 'New lead', count: 0, value_cents: 0, chance: 10, expected_cents: 0 },
          { stage: 'qualified', label: 'Qualified', count: 1, value_cents: 480000, chance: 25, expected_cents: 120000 },
          { stage: 'proposal', label: 'Proposal sent', count: 0, value_cents: 0, chance: 50, expected_cents: 0 },
          { stage: 'contract', label: 'Agreement out', count: 0, value_cents: 0, chance: 75, expected_cents: 0 },
        ], count: 1, value_cents: 480000, expected_cents: 120000, partial: false },
        outcomes: { window_days: 365, won: { count: 1, value_cents: 195000 }, lost: { count: 0, value_cents: 0 }, win_rate_pct: 100, won_by_source: [{ label: 'Added by you', count: 1, value_cents: 195000 }], won_by_found_via: [], lost_by_reason: [], days_to_close: { median_days: 1, count: 1, prior_median_days: null } },
        enquiries: { rows: [], last_30: 0, last_365: 0, became_deals: 0 }, overdue: { rows: [], total_cents: 0 },
      } },
    } as never });
    await page.goto('/analytics.html');
    const rows = page.locator('#glance .gb-pipe');
    await expect(rows).toHaveText([/New lead\s*\$0/, /Qualified · 1\s*\$4,800/, /Proposal sent\s*\$0/, /Agreement out\s*\$0/]);
    const cut = await page.locator('#glance .gb-pipe .gb-l').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    expect(cut).toEqual([]);
  });
});

test.describe('318: a refused Delete customer stays in the middle of the window', () => {
  test('on the record, whose page resets every margin, the dialog keeps its centring', async ({ page }) => {
    await installApp(page);
    await page.goto('/crm.html');
    await page.waitForFunction(() => !!(window as unknown as { ddsCustomerDelete?: unknown }).ddsCustomerDelete);
    await page.evaluate(() => (window as unknown as { ddsCustomerDelete: { open: (o: unknown) => void } }).ddsCustomerDelete.open({
      request: async () => ({ ok: false, status: 409, body: { message: 'This customer still has an invoice out. Void it first.' } }), toast() {},
      customer: { client_id: 'c-1', name: 'Quill Books', website: null, can_manage_sites: false },
    }));
    const dlg = page.locator('#custDelDlg');
    await expect(dlg).toBeVisible();
    await page.locator('#cd-go').click();
    await expect(page.locator('#cd-err')).toHaveText('This customer still has an invoice out. Void it first.');
    const b = (await dlg.boundingBox())!, w = page.viewportSize()!.width;
    if (w > 640) {   // on a phone it is a sheet along the bottom, by design
      expect(Math.abs(b.x - (w - b.x - b.width))).toBeLessThan(4);   // as much room on the left as on the right
      expect(b.y).toBeGreaterThan(8);                                  // not pinned to the top edge
    }
  });
});
