import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales items 224 and 225 (Nov 29 2026 review), on the Invoices page:
//   224  an unpaid invoice that picked up a late fee offers "Waive the late fee" from its row
//   225  money given back by hand, recorded by mistake, has its own Undo on the row
// The server's side (the fee's email, the line, the counts) is tests/presence/money_truths_nov29_test.mjs.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ymd = (ms: number) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const day = (n: number) => ymd(Date.now() + n * 86400000);
const iso = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const I = (n: number) => `eeeeeeee-2222-4000-8000-00000000000${n}`;
const BACK = 'ffffffff-2222-4000-8000-000000000001';
const INVOICES = { data: { today: day(0), partial: false, items: [
  { id: I(1), number_label: '#0070', title: 'Balance at launch', amount_cents: 102500, late_fee_cents: 2500, status: 'open', state: 'overdue', due_date: day(-9), issued_at: iso(-30), paid_at: null, paid_method: '', processing: false, payment_for: null, has_link: true, pay_url: 'https://pay.example/fee', deal_id: 'dddddddd-2222-4000-8000-000000000001', business: 'Harbor Yoga', person: 'Sam Ortiz', first: 'Sam', has_email: true, returned: [] },
  { id: I(2), number_label: '#0071', title: 'Logo refresh', amount_cents: 100000, status: 'paid', state: 'paid', due_date: day(-12), issued_at: iso(-20), paid_at: iso(-10), paid_method: 'check', processing: false, payment_for: null, has_link: false, deal_id: 'dddddddd-2222-4000-8000-000000000002', business: 'Blue Heron Plumbing', person: 'Alex Kim', first: 'Alex', has_email: true, refunded_cents: 10000, returned: [{ cents: 10000, at: iso(-2), kind: 'refund', id: BACK, by_hand: true }] },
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

test.describe('Money truths on the Invoices page (sales items 224, 225)', () => {
  test('224: an invoice with a late fee offers Waive the late fee; it asks first, then takes it off and says so', async ({ page }) => {
    const sent: Sent[] = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await spy(page, sent, /\/sales\/invoices\/[^/]+\/waive-late-fee$/, () => ({ data: { id: I(1), amount_cents: 100000, stripe_url: 'https://pay.example/fresh' }, waived_cents: 2500, amount_cents: 100000, resent: true, link_deactivated: true, fresh_link: true }));
    await page.goto('/invoices.html');
    await menuOf(page, '#0070').click();
    await expect(page.getByRole('menuitem', { name: 'Waive the late fee' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Waive the late fee' }).click();
    const ask = page.getByRole('dialog', { name: 'Waive the $25 late fee on #0070?' });
    await expect(ask).toBeVisible();
    await expect(ask).toContainText('Sam gets it again at the new amount');
    await ask.getByRole('button', { name: 'Waive the fee' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ method: 'POST', path: `/sales/invoices/${I(1)}/waive-late-fee`, body: { resend: true } });
    await expect(page.locator('.dds-toast', { hasText: 'The $25 late fee is off #0070. It now comes to $1,000. Sam got it again with a fresh pay link.' })).toBeVisible();
    // a paid invoice has no fee to waive
    await menuOf(page, '#0071').click();
    await expect(page.getByRole('menuitem', { name: 'Waive the late fee' })).toHaveCount(0);
  });

  test('631: the new copy only waits, because the email service is down: it says so, not that they got it', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await spy(page, [], /\/sales\/invoices\/[^/]+\/waive-late-fee$/, () => ({ data: { id: I(1), amount_cents: 100000, stripe_url: 'https://pay.example/fresh' }, waived_cents: 2500, amount_cents: 100000, resent: true, waiting: true, link_deactivated: true, fresh_link: true }));
    await page.goto('/invoices.html');
    await menuOf(page, '#0070').click();
    await page.getByRole('menuitem', { name: 'Waive the late fee' }).click();
    await page.getByRole('dialog', { name: 'Waive the $25 late fee on #0070?' }).getByRole('button', { name: 'Waive the fee' }).click();
    await expect(page.locator('.dds-toast', { hasText: 'It now comes to $1,000. The corrected copy is waiting to go. We’ll keep trying for a day.' })).toBeVisible();
  });

  test('225: money given back by hand has its own Undo, which asks first', async ({ page }) => {
    const sent: Sent[] = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await spy(page, sent, /\/sales\/invoices\/[^/]+\/money-back\/undo$/, () => ({ data: { undone: true, returned_cents: 10000, refunded_cents: 0 } }));
    await page.goto('/invoices.html');
    await menuOf(page, '#0071').click();
    const undo = page.getByRole('menuitem', { name: /^Undo the \$100 given back on / });
    await expect(undo).toBeVisible();
    await expect(undo).toHaveAttribute('data-needs', 'delete');
    await undo.click();
    const ask = page.getByRole('dialog', { name: 'Undo the $100 given back on #0071?' });
    await expect(ask).toBeVisible();
    await expect(ask).toContainText('off that month’s figures');
    await ask.getByRole('button', { name: 'Undo it' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ method: 'POST', path: `/sales/invoices/${I(2)}/money-back/undo`, body: { return_id: BACK } });
    await expect(page.locator('.dds-toast', { hasText: 'Undone. #0071 reads Paid in full again.' })).toBeVisible();
  });
});
