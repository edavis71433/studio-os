import { test, expect } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 516 (the Nov 29 live test): a booking waiting for the owner's yes on a client's
// site counted as news only. Home said "Nothing, all quiet" for that customer, and Customers'
// Needs you filter left them out. The server now makes it a Needs you row (agency/needs_you.ts);
// here, the pages: Home shows the row with its Booking chip, and the Customers filter follows
// Home's own list as well as open support requests.

const pinTable = (page: import('@playwright/test').Page) =>
  page.addInitScript(() => { try { if (!localStorage.getItem('dds-display:customers')) localStorage.setItem('dds-display:customers', 'table'); } catch { /* denied */ } });
const CUSTOMERS = { data: [
  { client_id: 'c-plumb', name: 'Review Test Plumber', email: '', project_id: 'p1', project_name: 'Site', status: 'active', customer_site_id: 'site-plumb', open_support: 0, project_count: 1 },
  { client_id: 'c-acme', name: 'Acme Bakery', email: 'a@acme.example', project_id: 'p2', project_name: 'Site', status: 'active', customer_site_id: 'site-acme', open_support: 1, project_count: 1 },
  { client_id: 'c-zeta', name: 'Zeta Gym', email: 'z@zeta.example', project_id: 'p3', project_name: 'Site', status: 'active', customer_site_id: 'site-zeta', open_support: 0, project_count: 1 },
] };
const ROW = { key: 'booking:a1', kind: 'booking', site_id: 'site-plumb', client_id: null, name: 'Review Test Plumber', what: 'Live Test asked for Home plumbing visit: waiting for a yes', when: 'For Wed, Dec 2 at 10:00 AM · asked yesterday', verb: 'Confirm', href: '/presence.html?client=site-plumb#bookings', at: null, since: null };
const NEEDS = { data: { rows: [ROW], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, snooze_ready: false, snoozed: [], old: { count: 0, items: [] },
  next_by_site: { 'site-plumb': { what: ROW.what, verb: 'Confirm', href: ROW.href, kind: 'booking' } }, next_by_client: {} } };

test('Customers: Needs you lists the customer whose booking waits for a yes, beside one with an open request', async ({ page }) => {
  await pinTable(page);
  await installApp(page, { api: { '/studio/customers': CUSTOMERS, '/agency/needs-you': NEEDS } });
  await page.goto('/customers.html');
  await page.locator('#viewBtn').click();
  await page.locator('#viewMenu [data-view="attention"]').click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await expect(page.locator('tbody')).toContainText('Review Test Plumber');
  await expect(page.locator('tbody')).toContainText('Acme Bakery');
  await expect(page.locator('tbody')).not.toContainText('Zeta Gym');
  // sales item 299: each row says why, in Home's words
  await expect(page.locator('tbody tr').filter({ hasText: 'Review Test Plumber' })).toContainText('Needs you: Live Test asked for Home plumbing visit: waiting for a yes');
  await expect(page.locator('tbody tr').filter({ hasText: 'Acme Bakery' })).toContainText('Needs you: a support request waiting');
});

test('Customers: when Home\'s list can\'t be read, open requests still decide', async ({ page }) => {
  await pinTable(page);
  await installApp(page, { api: { '/studio/customers': CUSTOMERS, '/agency/needs-you': { status: 500, body: { error: 'boom' } } } });
  await page.goto('/customers.html');
  await page.locator('#viewBtn').click();
  await page.locator('#viewMenu [data-view="attention"]').click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText('Acme Bakery');
});

test('Home: the waiting booking is a row with its Booking chip and one verb', async ({ page }) => {
  await installApp(page, { api: { '/agency/needs-you': NEEDS, '/agency/portfolio': { data: [] }, '/studio/customers': { data: [] }, '/sales/deals': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } } } });
  await page.goto('/agency.html');
  const row = page.locator('#needs [data-need="booking:a1"]');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Review Test Plumber');
  await expect(row.locator('.kchip')).toHaveText('Booking');
  await expect(row).toContainText('waiting for a yes');
});
