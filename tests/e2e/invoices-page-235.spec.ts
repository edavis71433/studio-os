import { test, expect } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales item 235 (Nov 29 2026 review, files 09 and 12), on the Invoices page:
//   the Stripe card read "Paid online", "Stripe's fees", "Reached your bank" as if they were one sum,
//     and the third is the payouts that landed this month: "You kept" sits under the fees, and the
//     payouts have their own lines, saying they aren't the sum above
//   the month chart's tallest bar ran down over its own label: bars stay above the label row
//   the header counted void invoices in "N invoices sent": only invoices that went out count

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: true, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ymd = (ms: number) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const day = (n: number) => ymd(Date.now() + n * 86400000);
const iso = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const I = (n: number) => `abababab-2350-4000-8000-00000000000${n}`;
const row = (n: number, over: Record<string, unknown>) => ({ id: I(n), number_label: `#00${70 + n}`, title: 'Website work', amount_cents: 100000, status: 'open', state: 'upcoming', not_sent: false, due_date: day(6), issued_at: iso(-8), paid_at: null, paid_method: '', processing: false, payment_for: null, has_link: true, pay_url: 'https://pay.example/x', deal_id: null, business: 'Harbor Yoga', person: 'Sam Ortiz', first: 'Sam', has_email: true, returned: [], ...over });
const INVOICES = { data: { today: day(0), partial: false, items: [
  row(1, {}),
  row(2, { status: 'paid', state: 'paid', paid_at: iso(-2), paid_method: 'check', has_link: false, pay_url: null }),
  row(3, { status: 'void', state: '', has_link: false, pay_url: null }),
  row(4, { state: 'draft', not_sent: true, has_link: false, pay_url: null, title: 'Part 2 of 3' }),
] } };
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// eleven quiet months and one big one, so a bar runs the full height of the chart
const months = () => { const out = []; const now = new Date(); for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); out.push({ month: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, cents: i === 1 ? 565100 : 2000, retainer_cents: 0 }); } return out; };
const HOME = { data: { today: day(0), months: months(), total_12_cents: 587100, stripe_books: true, stripe_failed: false, stripe: { month: day(0).slice(0, 7), paid_online_cents: 195000, fee_cents: 5716, net_cents: 189284, reached_bank_cents: 187334, next_payout: { cents: 40000, arrival: day(2) }, more: false } } };

test.describe('The Invoices page (sales item 235)', () => {
  test('the Stripe card: You kept under the fees, and the payouts on their own lines', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES, '/sales/money-home': HOME } });
    await page.goto('/invoices.html');
    const card = page.locator('.mcard.stripe');
    await expect(card.locator('.tot .l')).toHaveText(['Paid online', 'Stripe’s fees', 'You kept', 'Payouts this month', 'Next payout']);
    await expect(card.locator('.tot.kept .v')).toHaveText('$1,892.84');   // 1,950 less 57.16
    await expect(card.locator('.payouts .tot').first().locator('.v')).toHaveText('$1,873.34');
    await expect(card.locator('.payouts .note')).toHaveText('What reached your bank. Stripe pays out a few days after each payment, so this isn’t the sum above.');
    await expect(card).not.toContainText('Reached your bank');
  });

  test('the month chart keeps every bar above its own label, the tallest too', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES, '/sales/money-home': HOME } });
    await page.goto('/invoices.html');
    const bars = page.locator('.mcard.wide .bar');
    await expect(bars).toHaveCount(12);
    for (let n = 0; n < 12; n++) {
      const bar = await bars.nth(n).locator('i').boundingBox();
      const label = await bars.nth(n).locator('small').boundingBox();
      expect(bar && label, `bar ${n} and its label are drawn`).toBeTruthy();
      expect(bar!.y + bar!.height, `bar ${n} ends above its label`).toBeLessThanOrEqual(label!.y + 0.5);
    }
  });

  test('the header counts only invoices that went out: not a void one, not one never sent', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES, '/sales/money-home': HOME } });
    await page.goto('/invoices.html');
    await expect(page.locator('#phLine')).toHaveText(/^2 invoices sent · \$1,000 owed to you$/);
  });
});
