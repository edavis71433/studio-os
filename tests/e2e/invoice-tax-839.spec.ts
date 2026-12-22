import { test, expect } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder 839: sales tax on an invoice. The sum is the server's (tests/presence/invoice_tax_839_test.mjs);
// here, what the pages offer and send.
test('Settings: a tax rate is saved as typed, blank is off, and it never says what is taxed', async ({ page }) => {
  const saved: Record<string, unknown>[] = [];
  let rate = 0;
  await pinClock(page, '2026-12-13T18:00:00Z');
  await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Bright Studio' } }, '/settings': () => ({ data: { industry_key: 'generic', late_fee_mode: 'off', late_fee_value: 0, late_fee_days: 7, invoice_tax_rate: rate } }), '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
  await page.route(/\/presence\/settings(\?.*)?$/, async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    const b = route.request().postDataJSON(); saved.push(b); rate = b.invoice_tax_rate;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { industry_key: 'generic', late_fee_mode: 'off', invoice_tax_rate: rate } }) });
  });
  await page.goto('/settings.html');
  const box = page.locator('#f-taxrate');
  await expect(box).toHaveValue('');
  await expect(page.locator('#taxRateHow')).toHaveText('Blank is off. With a rate, you tick which lines it covers on each invoice. Ask your accountant what you need to tax.');
  await box.fill('9.5'); await box.press('Tab');
  await expect.poll(() => saved.map((s) => s.invoice_tax_rate)).toEqual([9.5]);
  await box.fill('45'); await box.press('Tab');
  await expect(page.locator('#fs-f-taxrate')).toContainText('from 0 to 30');
  await box.fill(''); await box.press('Tab');
  await expect.poll(() => saved.map((s) => s.invoice_tax_rate)).toEqual([9.5, 0]);
});
