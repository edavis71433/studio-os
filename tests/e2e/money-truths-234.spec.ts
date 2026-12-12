import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales item 234 (Nov 29 2026 review), on the Invoices page:
//   a  an invoice paid in parts, with only the last part given back, reads Paid with what was
//      refunded, not Refunded: the refund is compared with the whole invoice
//   c  in Change, a line is its quantity times its price each, so raising the quantity raises the
//      line and the amount (the box beside it was the line's total, and only the printed number moved)
// The server's side (parts_cents, the price each kept with a line) is tests/presence/money_slips_236_test.mjs.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ymd = (ms: number) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const day = (n: number) => ymd(Date.now() + n * 86400000);
const iso = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const I = (n: number) => `eeeeeeee-2340-4000-8000-00000000000${n}`;
const base = { processing: false, has_link: false, deal_id: 'dddddddd-2340-4000-8000-000000000001', business: 'Harbor Yoga', person: 'Sam Ortiz', first: 'Sam', has_email: true, returned: [] };
const INVOICES = { data: { today: day(0), partial: false, items: [
  // $1,000: $400 by check, then $600 online, and the $600 given back. $400 was kept.
  { ...base, id: I(1), number_label: '#0080', title: 'Website build', amount_cents: 60000, status: 'paid', state: 'paid', parts_cents: 40000, due_date: day(-20), issued_at: iso(-40), paid_at: iso(-10), paid_method: 'stripe', payment_for: null, refunded_cents: 60000, returned: [{ cents: 60000, at: iso(-3), kind: 'refund' }] },
  { ...base, id: I(2), number_label: '', title: 'Part payment — Website build', amount_cents: 40000, status: 'paid', state: 'paid', due_date: null, issued_at: iso(-30), paid_at: iso(-30), paid_method: 'check', payment_for: I(1), refunded_cents: 0 },
  // paid once and given back in full: Refunded
  { ...base, id: I(3), number_label: '#0081', title: 'Logo refresh', amount_cents: 50000, status: 'paid', state: 'refunded', due_date: day(-12), issued_at: iso(-20), paid_at: iso(-12), paid_method: 'stripe', payment_for: null, refunded_cents: 50000, returned: [{ cents: 50000, at: iso(-2), kind: 'refund' }] },
  // sent and unpaid, with lines: two design hours at $100, a set-up, and a quarter of an hour at $0.99
  { ...base, id: I(4), number_label: '#0082', title: 'Spring changes', amount_cents: 25025, status: 'open', state: 'upcoming', not_sent: false, due_date: day(10), issued_at: iso(-2), paid_at: null, paid_method: '', payment_for: null, has_link: true, pay_url: 'https://pay.example/0082',
    lines: [{ label: 'Design hours', qty: 2, amount_cents: 20000 }, { label: 'Hosting set-up', qty: 1, amount_cents: 5000 }, { label: 'Copy edits', qty: 0.25, amount_cents: 25, unit_cents: 99 }] },
] } };
type Sent = { method: string; path: string; body: unknown };
async function spy(page: Page, sent: Sent[], match: RegExp, answer: (s: Sent) => unknown) {
  await page.route((u) => u.pathname.includes('/functions/v1/presence/') && match.test(u.pathname), (route: Route) => {
    const r = route.request(); if (r.method() === 'GET') return route.fallback();
    const s = { method: r.method(), path: new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body: r.postDataJSON?.() ?? null };
    sent.push(s);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer(s)) });
  });
}
const menuOf = (page: Page, n: string) => page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true');
const statusOf = (page: Page, n: string) => page.locator('tr:visible, .card:visible').filter({ hasText: n }).locator('.st');

test.describe('Money truths on the Invoices page (sales item 234)', () => {
  test('a: paid in parts with the last part given back reads Paid with what went back; given back in full reads Refunded', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await page.goto('/invoices.html');
    await expect(statusOf(page, '#0080').first()).toHaveText('Paid by card');
    await expect(statusOf(page, '#0080').nth(1)).toHaveText('$600 refunded');
    await expect(statusOf(page, '#0080').filter({ hasText: /^Refunded$/ })).toHaveCount(0);
    await expect(statusOf(page, '#0081')).toHaveText('Refunded');
  });

  test('c: in Change, the quantity times the price each makes the line, and the amount follows', async ({ page }) => {
    const sent: Sent[] = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await spy(page, sent, /\/sales\/invoices\/[^/]+$/, () => ({ data: { id: I(4) }, changed: true, words: ['lines changed', 'amount $250.25 → $350.25'], resent: true, sent_before: true, fresh_link: true, link_deactivated: true }));
    await page.goto('/invoices.html');
    await menuOf(page, '#0082').click();
    await page.getByRole('menuitem', { name: 'Change it' }).click();
    const dlg = page.getByRole('dialog', { name: 'Change this invoice' });
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('.ehead')).toHaveText('What forQtyPrice each');
    const each = dlg.getByRole('textbox', { name: 'Price each' });
    await expect(each).toHaveCount(3);
    await expect(each.nth(0)).toHaveValue('100.00');
    await expect(each.nth(2)).toHaveValue('0.99');   // the price it was sold at, not $1.00 worked back from 25 cents
    await expect(dlg.getByRole('textbox', { name: 'Amount' })).toHaveValue('250.25');
    await expect(dlg).toContainText('Each line is its quantity times its price each.');
    await dlg.getByRole('spinbutton', { name: 'Quantity' }).first().fill('3');
    await expect(dlg.getByRole('textbox', { name: 'Amount' })).toHaveValue('350.25');
    await dlg.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].method).toBe('PATCH');
    expect(sent[0].path).toBe(`/sales/invoices/${I(4)}`);
    expect(sent[0].body).toMatchObject({
      amount_cents: 35025,
      lines: [
        { label: 'Design hours', qty: 3, unit_cents: 10000, amount_cents: 30000 },
        { label: 'Hosting set-up', qty: 1, unit_cents: 5000, amount_cents: 5000 },
        { label: 'Copy edits', qty: 0.25, unit_cents: 99, amount_cents: 25 },
      ],
    });
  });
});
