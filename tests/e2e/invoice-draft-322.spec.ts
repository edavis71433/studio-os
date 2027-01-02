import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales item 322 (Dec 7 2026 live check, #0011): a draft nobody sent stays one. The server half (a
// Change raises no link count, the reminder sweep makes no link for a draft, a plan's first payment
// can be kept back) is tests/presence/plan_parts_238_test.mjs. Here, on the pages:
//   Change's "Send the corrected copy" starts ticked only for an invoice that went to the client
//   the deal's payment plan can keep its first payment to send later
// Every name and amount is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ymd = (ms: number) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const day = (n: number) => ymd(Date.now() + n * 86400000);
const iso = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const I = (n: number) => `eeeeeeee-3220-4000-8000-00000000000${n}`;
const base = { processing: false, deal_id: 'dddddddd-3220-4000-8000-000000000001', business: 'Harbor Yoga', person: 'Sam Ortiz', first: 'Sam', has_email: true, returned: [], paid_at: null, paid_method: '', payment_for: null, refunded_cents: 0, status: 'open', state: 'upcoming', not_sent: false };
const INVOICES = { data: { today: day(0), partial: false, items: [
  // a draft the sweep once made a link for: it has a link, but it never went to the client
  { ...base, id: I(1), number_label: '#0090', title: 'Brochure site', amount_cents: 70000, due_date: day(13), issued_at: iso(-1), has_link: true, pay_url: 'https://pay.example/0090', went_out: false },
  // one that went out
  { ...base, id: I(2), number_label: '#0091', title: 'Logo refresh', amount_cents: 50000, due_date: day(10), issued_at: iso(-5), has_link: true, pay_url: 'https://pay.example/0091', went_out: true },
] } };
const menuOf = (page: Page, n: string) => page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true');
async function changeOf(page: Page, n: string) {
  await menuOf(page, n).click();
  await page.getByRole('menuitem', { name: 'Change it' }).click();
  const dlg = page.getByRole('dialog', { name: 'Change this invoice' });
  await expect(dlg).toBeVisible();
  return dlg.getByRole('checkbox', { name: /Send the corrected copy/ });
}

const DEAL = 'dddddddd-3220-4111-8111-dddddddddddd';
const API = {
  [`/sales/deals/${DEAL}`]: { data: {
    deal: { id: DEAL, title: 'Corner Café — site', stage: 'qualified', expected_value_cents: 120000, contact_id: 'c1', converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null },
    contact: { id: 'c1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' },
    proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null,
  } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  '/sales/services': { data: [] },
  '/sales/templates': { data: [] },
  '/identity': { data: { business_name: 'Brightline Studio' } },
};

test.describe('A draft nobody sent stays one (sales item 322)', () => {
  test('Change: the corrected copy starts unticked for a draft that only has a link, ticked for one that went out', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await page.goto('/invoices.html');
    let box = await changeOf(page, '#0090');
    await expect(box).toBeVisible();
    await expect(box).not.toBeChecked();
    await page.reload();
    box = await changeOf(page, '#0091');
    await expect(box).toBeChecked();
  });

  test('the deal’s payment plan can keep its first payment to send later', async ({ page }) => {
    await installApp(page, { api: API });
    const bodies: Array<Record<string, unknown>> = [];
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/schedule`, (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { stages: [], count: 2, linked: false, emailed: false } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL}#schedule`);
    await expect(page.locator('#pl-create')).toBeVisible();
    const first = page.getByLabel('Email the first payment now, with its pay link');
    await expect(first).toBeChecked();   // as before: part one goes now unless the studio says not
    await first.uncheck();
    await page.locator('#pl-create').click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].send_first).toBe(false);
    await expect(page.locator('.dds-toast').last()).toContainText('nothing was sent');
  });

  test('a payment plan whose first payment’s email only waits says so, never that it was emailed (sales item 631)', async ({ page }) => {
    await installApp(page, { api: API });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/schedule`, (route: Route) => route.request().method() !== 'POST' ? route.fallback()
      : route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { stages: [], count: 2, linked: true, emailed: true, waiting: true } }) }));
    await page.goto(`/pipeline.html?deal=${DEAL}#schedule`);
    await page.locator('#pl-create').click();
    await expect(page.locator('.dds-toast').last()).toContainText('Payment plan created. The first payment’s email is waiting to go. We’ll keep trying for a day.');
  });
});
