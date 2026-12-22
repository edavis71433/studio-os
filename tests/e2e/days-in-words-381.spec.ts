import { test, expect } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 381: the deal's Billing tab and Pipeline's Money panel wrote "due 2026-12-18" where every other page says
// "Dec 18", and called a replaced proposal "Superseded" where Documents says "Replaced". Made-up names.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd';
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const row = { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const ivy = { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' };
const open = { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', title: 'First part', amount_cents: 10000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/1', due_date: '2026-12-18', created_at: '2026-12-02T12:00:00Z' };
const sent = { ...open, id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaab', title: 'Second part', amount_cents: 8000, due_date: '2027-01-05', first_sent_at: '2026-12-02T12:00:00Z', link_gen: 1 };
const accepted = { id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', title: 'Website refresh', status: 'accepted', version: 1, total_cents: 60000, subtotal_cents: 60000, line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], decided_at: '2026-10-20T17:00:00Z', expires_at: '2099-01-01T00:00:00Z' };
const replaced = { ...accepted, id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbc', title: 'The first version', status: 'sent', line_items: [...accepted.line_items, { __meta__: { superseded_by: accepted.id } }], decided_at: null };
const api = () => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: ivy.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: ivy, proposals: [accepted, replaced], contracts: [], events: [], timeline: [], invoices: [open, sent], estimates: [], recurring: [], last_contacted_at: null, deposit_next: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...ivy, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: ivy, custom_fields: [], deals: [] } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [{ ...sent, deal: 'Website refresh', deal_id: DEAL }], total_cents: 8000 } },
});
const RAW = /\b20\d\d-\d\d-\d\d\b/;
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-10T20:00:00Z'); });

test('a deal’s Billing tab says days the way every page does, and a replaced proposal is Replaced', async ({ page }) => {
  await installApp(page, { api: api() });
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  await expect(page.locator('body')).toContainText('due Dec 18');
  await expect(page.locator('body')).toContainText('due Jan 5, 2027');
  await expect(page.getByText('Replaced', { exact: true }).first()).toBeVisible();
  const words = await page.locator('#detailInner').innerText();
  expect(words).not.toMatch(RAW);
  expect(words).not.toMatch(/superseded/i);
});

test('Pipeline’s Money panel says the day in words', async ({ page }) => {
  await installApp(page, { api: api() });
  await page.goto('/pipeline.html#outstanding');
  await expect(page.locator('.rcv-row').first()).toContainText('due Jan 5, 2027');
  await expect(page.locator('.rcv-row').first()).not.toContainText(RAW);
});
