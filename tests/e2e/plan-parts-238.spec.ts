import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales item 238 (Nov 29 2026 review): a payment plan's later parts can send themselves.
//   the proposal's parts:  "Send each dated part by itself, 3 days before its date", saved on each dated part
//   the deal's own plan:   "Send each later payment by itself, 3 days before its date"
//   the Invoices page:     a part set to go by itself says when; its menu turns it on or off
// The sending itself, once and never skipped, is tests/presence/plan_parts_238_test.mjs. Fake data only.

const DEAL = 'dddddddd-2380-4111-8111-dddddddddddd';
const DETAIL = { data: {
  deal: { id: DEAL, title: 'Corner Café — site', stage: 'qualified', expected_value_cents: 480000, contact_id: 'c1', converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null },
  contact: { id: 'c1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' },
  proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null,
} };
const AUTO_TEMPLATE = { id: 'tttttttt-2380-4111-8111-tttttttttttt', kind: 'proposal', name: 'Website, three parts, by themselves', title: 'Website refresh',
  line_items: [{ label: 'Design of 6 pages', qty: 1, unit_cents: 240000 }, { __meta__: { schedule: [{ pct: 34, when: 'sign' }, { pct: 33, when: 'days', days: 30, auto: true }, { pct: 33, when: 'done' }] } }] };
const API = (templates: unknown[] = []) => ({
  [`/sales/deals/${DEAL}`]: DETAIL,
  [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  '/sales/services': { data: [{ id: 's1', name: 'Website build', price_cents: 300000 }] },
  '/sales/templates': { data: templates },
  '/identity': { data: { business_name: 'Brightline Studio' } },
});
async function openEditor(page: Page) {
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  await page.locator('#addProp').click();
  await page.locator('#ppPlain').click();
  await expect(page.locator('#propForm #plPay')).toBeVisible();
}
async function capture(page: Page, path: string, status = 201) {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route(`**/functions/v1/presence${path}`, (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ data: { id: 'p-1', stages: [], count: 0 } }) });
  });
  return bodies;
}

test.describe('A payment plan’s parts can send themselves (sales item 238)', () => {
  test('the proposal’s parts: the switch shows when a part has a date, and goes on each dated part', async ({ page }) => {
    await installApp(page, { api: API() });
    const bodies = await capture(page, `/sales/deals/${DEAL}/proposals`);
    await openEditor(page);
    await page.locator('#propForm [data-svc="0"]').click();
    await page.locator('#plPay').selectOption('half');   // when they sign, and when it's done: no dated part
    await expect(page.locator('#ppAuto')).toHaveCount(0);
    await page.locator('#plPay').selectOption('thirds');   // a third in 30 days: a dated part
    const box = page.getByLabel('Send each dated part by itself, 3 days before its date');
    await expect(box).not.toBeChecked();
    await box.check();
    await page.locator('#plSave').click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].schedule).toEqual([{ pct: 34, when: 'sign' }, { pct: 33, when: 'days', days: 30, auto: true }, { pct: 33, when: 'done' }]);
  });

  test('a saved proposal whose parts go by themselves fills the editor with the switch on, still a ready-made split', async ({ page }) => {
    await installApp(page, { api: API([AUTO_TEMPLATE]) });
    const bodies = await capture(page, `/sales/deals/${DEAL}/proposals`);
    await openEditor(page);
    await page.locator('#propForm [data-tpl-fill]').click();
    await expect(page.locator('#plPay')).toHaveValue('thirds');
    await expect(page.locator('#ppAuto')).toBeChecked();
    await page.locator('#ppAuto').uncheck();
    await page.locator('#plSave').click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].schedule).toEqual([{ pct: 34, when: 'sign' }, { pct: 33, when: 'days', days: 30 }, { pct: 33, when: 'done' }]);
  });

  test('the deal’s own payment plan: the switch goes with Create the plan', async ({ page }) => {
    await installApp(page, { api: API() });
    const bodies = await capture(page, `/sales/deals/${DEAL}/schedule`);
    await page.goto(`/pipeline.html?deal=${DEAL}#schedule`);
    await expect(page.locator('#pl-create')).toBeVisible();
    await page.getByLabel('Send each later payment by itself, 3 days before its date').check();
    await page.locator('#pl-create').click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].send_on_date).toBe(true);
    expect(Array.isArray(bodies[0].stages)).toBe(true);
  });
});

// ── the Invoices page ──
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ymd = (ms: number) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const day = (n: number) => ymd(Date.now() + n * 86400000);
const iso = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const I = (n: number) => `eeeeeeee-2380-4000-8000-00000000000${n}`;
const base = { status: 'open', state: 'draft', not_sent: true, processing: false, has_link: false, payment_for: null, paid_at: null, paid_method: '', deal_id: DEAL, business: 'Corner Café', person: 'Sam Lee', first: 'Sam', has_email: true, returned: [], amount_cents: 160000, issued_at: iso(-10) };
const INVOICES = { data: { today: day(0), partial: false, items: [
  { ...base, id: I(1), number_label: '#0090', title: 'Part 2 of 3', due_date: day(13), send_on_due: true },
  { ...base, id: I(2), number_label: '#0091', title: 'Part 3 of 3', due_date: day(40), send_on_due: false },
  { ...base, id: I(3), number_label: '#0092', title: 'Part 4 of 4', due_date: day(2), send_on_due: true },
] } };
const menuOf = (page: Page, n: string) => page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true');
const statusOf = (page: Page, n: string) => page.locator('tr:visible, .card:visible').filter({ hasText: n }).locator('.st');

test.describe('The Invoices page: parts that go by themselves (sales item 238)', () => {
  test('a part set to go by itself says the day it goes; one that has come says today', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await page.goto('/invoices.html');
    const on = new Date(Date.now() + 10 * 86400000);
    const words = on.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    await expect(statusOf(page, '#0090')).toHaveText(new RegExp(`^Goes by itself ${words}`));
    await expect(statusOf(page, '#0091')).toHaveText('Not sent yet');
    await expect(statusOf(page, '#0092')).toHaveText('Goes by itself today');
  });

  test('its menu turns it off, and on for one that waits for Send', async ({ page }) => {
    const sent: Array<{ id: string; body: unknown }> = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } });
    await page.route((u) => /\/functions\/v1\/presence\/sales\/invoices\/[^/]+$/.test(u.pathname), (route: Route) => {
      const r = route.request(); if (r.method() !== 'PATCH') return route.fallback();
      sent.push({ id: new URL(r.url()).pathname.split('/').pop()!, body: r.postDataJSON() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {}, changed: true, words: ['set to wait for your Send'] }) });
    });
    await page.goto('/invoices.html');
    await menuOf(page, '#0090').click();
    await page.getByRole('menuitem', { name: 'Don’t send it by itself' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ id: I(1), body: { send_on_due: false } });
    await expect(page.locator('.dds-toast', { hasText: '#0090 waits for you to press Send.' })).toBeVisible();
    await menuOf(page, '#0091').click();
    await page.getByRole('menuitem', { name: 'Send it by itself before its date' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual({ id: I(2), body: { send_on_due: true } });
  });
});
