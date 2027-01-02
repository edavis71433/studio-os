import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock, PINNED_NOW } from './helpers/clock';

// Sales item 580: a payment recorded by hand is never taken twice. Every opened box sends a number of its own and the amount
// it showed, so a second press of the same box, after an answer that never came, meets the first one's payment. The server's
// half is tests/presence/payment_once_580_test.mjs. Every name is made up.
const now = new Date(PINNED_NOW), iso = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const INV = 'eeeeeeee-1111-4000-8000-000000000001', DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc', CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const INVOICE = { id: INV, number: 42, number_label: '#0042', title: 'Website', description: 'Website', amount_cents: 100000, purpose: 'service', status: 'open', state: 'upcoming', due_date: '2099-12-01', issued_at: iso(200), created_at: iso(200), paid_at: null, paid_method: '', paid_note: '', processing: false, payment_for: null, deal_id: null, stripe_url: null, business: 'Harbor Yoga', person: 'Sam Ortiz' };
const STUDIO_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all', 'delete'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } };
const contact = { id: CID, name: 'Sam Ortiz', email: 'sam@harbor.example', phone: '', company: 'Harbor Yoga', address: {} };
const deal = () => ({ data: { deal: { id: DEAL, title: 'Website', stage: 'won', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null }, contact, proposals: [], contracts: [], events: [], timeline: [], invoices: [INVOICE], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null } } });
const RECORD = { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Harbor Yoga', person: 'Sam Ortiz', company: 'Harbor Yoga', email: 'sam@harbor.example', phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } };
const UNSURE = 'We couldn’t tell whether that was saved. Press the button again: it never takes the same payment twice.';

type Box = { open: (page: Page) => Promise<void>; amount: string; go: (page: Page) => Promise<void>; shut: (page: Page) => Promise<void> };
const record = { open: (page: Page) => page.locator(`[data-pay-inv="${INV}"]`).filter({ visible: true }).first().click(), amount: '#pf-amt', go: (page: Page) => page.locator('#pf-go').click(), shut: (page: Page) => page.locator('#pf-cancel').click() };
const pipeline = { open: (page: Page) => page.getByRole('button', { name: 'Record payment' }).filter({ visible: true }).first().click(), amount: 'form.payform [name=amt]', go: (page: Page) => page.locator('form.payform button[type=submit]').click(), shut: (page: Page) => page.locator('form.payform [data-pf-cancel]').click() };
const invoices = { open: async (page: Page) => { await page.locator(`[data-menu="${INV}"]`).filter({ visible: true }).click(); await page.getByRole('menuitem', { name: 'Record a payment' }).click(); }, amount: '#payAmt', go: async (page: Page) => { await page.locator('#payHow').selectOption('check'); await page.getByRole('button', { name: 'Record payment' }).click(); }, shut: (page: Page) => page.locator('#payCancel').click() };

test.beforeEach(async ({ page }) => { await pinClock(page); });
for (const [name, at, box, api] of [
  ['the customer’s record', `/crm.html?client=${CLIENT}&tab=billing`, record, { '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } }, [`/sales/contacts/${CID}`]: { data: { contact: { ...contact, notes: '', custom: {} }, custom_fields: [], deals: [] } } }],
  ['the deal in Pipeline', `/pipeline.html?deal=${DEAL}&dtab=billing`, pipeline, { '/portal/context': STUDIO_CTX, [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/identity': { data: { business_name: 'Example Studio' } }, '/sales/deals': { data: [{ id: DEAL, title: 'Website', stage: 'won', source: 'manual', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, updated_at: iso(9) }] }, '/sales/summary': { data: { total: 1, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } } }],
  ['Invoices', '/invoices.html', invoices, { '/portal/context': STUDIO_CTX, '/sales/invoices': { data: { today: null, partial: false, items: [INVOICE] } } }],
] as Array<[string, string, Box, Record<string, unknown>]>) test(`${name}: pressed again after no answer, the box sends the same number; opened anew, another`, async ({ page }) => {
  await installApp(page, { api: { ...api, [`/sales/deals/${DEAL}`]: deal } });
  const sent: Array<Record<string, unknown>> = [];
  await page.route(`**/functions/v1/presence/sales/invoices/${INV}/payment**`, (route) => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'not_known', message: UNSURE }) }); });
  await page.goto(at);
  await box.open(page);
  await page.locator(box.amount).fill('400');
  await box.go(page);
  await expect(page.getByText(UNSURE).first()).toBeVisible();   // the server's own words, and the box stays open
  await expect.poll(() => sent.length).toBe(1);
  await box.go(page);
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[0]).toMatchObject({ amount_cents: 40000, due_cents: 100000, press: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  expect(sent[1].press).toBe(sent[0].press);
  await box.shut(page);
  await box.open(page);
  await box.go(page);
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2].press).not.toBe(sent[0].press);
});
