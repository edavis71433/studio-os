import { test, expect, Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 260: "Change the amount" on a running retainer, from the deal. The new amount and
// the day it starts; the waiting change says when the client hears; "Keep the old amount" takes it
// back; the history line says what it was. Names and amounts are made up.
const DEAL = '26000000-0000-4000-8000-0000000000d1';
const past = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
const RUNNING = { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', created_at: '2026-01-01T00:00:00Z' };
const DEALS = { data: [{ id: DEAL, title: 'Website care', stage: 'won', source: 'manual', expected_value_cents: 360000, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: past(1), next_step: null, next_step_at: null, last_contacted_at: null }] };
const detail = (retainer: unknown) => ({ data: {
  deal: { id: DEAL, title: 'Website care', stage: 'won', expected_value_cents: 360000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer },
  contact: { id: 'ct-1', name: 'Pat Example', email: 'pat@client.example', phone: '', company: 'Example Bakery', notes: '' },
  proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: past(3),
} });
const API = (retainer: unknown) => ({
  '/sales/deals': DEALS, [`/sales/deals/${DEAL}`]: detail(retainer), [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  '/sales/summary': { data: { total: 1, open: { count: 0, value_cents: 0 }, won_month: { count: 1, value_cents: 360000 }, win_rate: { pct: null, won: 1, lost: 0 }, by_stage: [] } },
  '/sales/contacts': { data: [{ id: 'ct-1', name: 'Pat Example', email: 'pat@client.example', phone: '', company: 'Example Bakery', updated_at: past(1) }] },
  '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Example Studio' } },
});
const pinTable = (page: import('@playwright/test').Page) => page.addInitScript(() => { try { localStorage.setItem('dds-display:pipeline', 'table'); } catch { /* denied */ } });
async function openDeal(page: import('@playwright/test').Page) {
  await page.goto('/pipeline.html');
  await page.locator(`#table tr[data-id="${DEAL}"]`).click();
  await expect(page.locator('#dtitle')).toContainText('Website care');
}

test.describe('a running retainer’s new amount (sales item 260)', () => {
  test('Change the amount: the new amount and its day go to the server', async ({ page }) => {
    await pinTable(page);
    await pinClock(page, '2026-11-30T18:00:00Z');   // the form's default day follows the clock
    await installApp(page, { api: API(RUNNING) });
    const sent: unknown[] = [];
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/retainer/amount`, (route: Route) => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { told: false, tell_on: '2026-12-31' } }) }); });
    await openDeal(page);
    await page.getByRole('button', { name: 'Change the amount' }).click();
    await expect(page.locator('#retAmountForm')).toContainText('The client is emailed 30 days before it starts, or at once when it’s sooner.');
    await page.getByLabel('New amount (USD)').fill('350');
    await page.getByLabel('Starts on').fill('2027-01-31');
    await page.locator('#ret-new-go').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ amount_cents: 35000, starts_on: '2027-01-31' });
  });
  test('a waiting change says when the client hears, and can be taken back', async ({ page }) => {
    await pinTable(page);
    await pinClock(page, '2026-11-30T18:00:00Z');   // the form's default day follows the clock
    await installApp(page, { api: API({ ...RUNNING, change: { amount_cents: 35000, starts_on: '2027-01-31', told_at: null }, amount_history: [{ at: '2026-01-01T00:00:00Z', was_cents: 25000, now_cents: 30000, starts_on: '2026-01-01' }] }) });
    let taken = 0;
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/retainer/amount`, (route: Route) => { if (route.request().method() === 'DELETE') taken++; return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' }); });
    await openDeal(page);
    await expect(page.locator('#retChange')).toContainText('Changes to $350 every month from January 31. They’ll be told on January 1.');
    await expect(page.getByRole('button', { name: 'Change the amount' })).toHaveCount(0);   // one change at a time
    await expect(page.getByText('Was $250, now $300 a month, from January 1')).toBeVisible();
    await page.getByRole('button', { name: 'Keep the old amount' }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Nothing was sent to the client yet.');
    await dlg.getByRole('button', { name: 'Keep the old amount' }).click();
    await expect.poll(() => taken).toBe(1);
  });
});
