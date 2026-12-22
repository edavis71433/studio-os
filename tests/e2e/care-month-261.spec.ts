import { test, expect, Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 261: the "This month" board. One row per running retainer, with their website's
// health, what they asked and "What I did"; Save keeps it, says where it shows, and the row reads
// done. Names are made up.
const D1 = '26100000-0000-4000-8000-0000000000d1', D2 = '26100000-0000-4000-8000-0000000000d2';
const BOARD = (doneAt: string | null) => ({ data: { ready: true, month: '2026-11-01', rows: [
  { deal_id: D1, title: 'Bakery care', client: 'Corner Bakery', amount_cents: 30000, interval: 'month', status: 'active', site_id: 's1', health: { words: '92, 1 to look at', tone: 'warn' }, asked: [{ subject: 'New opening hours', at: '2026-11-05T10:00:00Z', status: 'open' }], what_i_did: doneAt ? 'Updated the hours.' : '', done_at: doneAt, done_by: null, has_project: true },
  { deal_id: D2, title: 'Plumber care', client: 'Pipe Pros', amount_cents: 20000, interval: 'month', status: 'past_due', site_id: null, health: { words: 'No website here', tone: 'none' }, asked: [], what_i_did: '', done_at: null, done_by: null, has_project: false },
] } });

test.describe('This month (sales item 261)', () => {
  test('one row per retainer client, and Save keeps what I did', async ({ page }) => {
    let saved: unknown = null, reads = 0;
    await pinClock(page, '2026-11-12T18:00:00Z');   // the board's month and its "next" button follow the clock
    await installApp(page, { api: {} });
    await page.route('**/functions/v1/presence/sales/care?**', (route: Route) => { reads++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOARD(saved ? '2026-11-12T15:00:00Z' : null)) }); });
    await page.route(`**/functions/v1/presence/sales/care/${D1}`, (route: Route) => { saved = route.request().postDataJSON(); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { portal: true } }) }); });
    await page.goto('/care.html?month=2026-11');
    await expect(page.getByRole('heading', { level: 1, name: 'Monthly care' })).toBeVisible();   // round ten: the page's new name
    await expect(page.locator('#monthWords')).toHaveText('November 2026');
    await expect(page.locator('#sum')).toHaveText('2 of 2 still need something this month.');
    const bakery = page.getByRole('region', { name: 'Corner Bakery' });
    await expect(bakery).toContainText('$300 a month');
    await expect(bakery).toContainText('Website: 92, 1 to look at');
    await expect(bakery).toContainText('Asked: New opening hours');
    await expect(bakery).toContainText('Nothing yet');
    await expect(page.getByRole('region', { name: 'Pipe Pros' })).toContainText('payment overdue');
    await expect(page.getByRole('region', { name: 'Pipe Pros' })).toContainText('They have no project for it to show in their portal.');
    await bakery.getByLabel('What I did').fill('Updated the hours.');
    await bakery.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'Saved. It’s in their portal now, and goes in their next report.' }).first()).toBeVisible();
    expect(saved).toEqual({ month: '2026-11', what_i_did: 'Updated the hours.' });
    await expect(page.getByRole('region', { name: 'Corner Bakery' })).toContainText('Done Nov 12');
    await expect(page.locator('#sum')).toHaveText('1 of 2 still need something this month.');
    expect(reads).toBe(1);   // sales item 348: only that row changes; the board isn't read and redrawn
  });
  test('saving one client keeps what was typed for the others, and a month change asks first (sales item 348)', async ({ page }) => {
    let reads = 0;
    await pinClock(page, '2026-11-12T18:00:00Z');
    await installApp(page, { api: {} });
    await page.route('**/functions/v1/presence/sales/care?**', (route: Route) => { reads++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOARD(null)) }); });
    await page.route(`**/functions/v1/presence/sales/care/${D1}`, (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { row: { deal_id: D1, what_i_did: 'Updated the hours.', done_at: '2026-11-12T18:00:00Z' }, portal: true } }) }));
    await page.goto('/care.html?month=2026-11');
    const bakery = page.getByRole('region', { name: 'Corner Bakery' }), pipes = page.getByRole('region', { name: 'Pipe Pros' });
    await pipes.getByLabel('What I did').fill('Fixed the contact form.');
    await bakery.getByLabel('What I did').fill('Updated the hours.');
    await bakery.getByRole('button', { name: 'Save' }).click();
    await expect(bakery).toContainText('Done Nov 12');
    await expect(pipes.getByLabel('What I did')).toHaveValue('Fixed the contact form.');   // was wiped by the redraw
    await expect(page.locator('#sum')).toHaveText('1 of 2 still need something this month.');
    expect(reads).toBe(1);
    // the month arrows ask before unsaved words go; Stay keeps them
    await page.getByRole('button', { name: 'The month before' }).click();
    const ask = page.getByRole('dialog');
    await expect(ask).toContainText('Leave November 2026 without saving?');
    await expect(ask).toContainText('What you typed for Pipe Pros isn’t saved yet.');
    await ask.getByRole('button', { name: 'Stay' }).click();
    await expect(page.locator('#monthWords')).toHaveText('November 2026');
    await expect(pipes.getByLabel('What I did')).toHaveValue('Fixed the contact form.');
    expect(reads).toBe(1);
    await page.getByRole('button', { name: 'The month before' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Leave without saving' }).click();
    await expect.poll(() => reads).toBe(2);
    await expect(page.locator('#monthWords')).toHaveText('October 2026');
  });
  test('Customers leads to it: beside Add a customer on a computer, behind ⋯ on a phone', async ({ page }) => {
    await pinClock(page, '2026-11-12T18:00:00Z');
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await page.route('**/functions/v1/presence/sales/care?**', (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ready: true, month: '2026-11-01', rows: [] } }) }));
    await page.goto('/customers.html');
    const head = page.locator('header.dds-ph');
    await expect(head.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
    const dots = head.locator('.dds-ph-dots');
    if (await dots.isVisible()) {   // a phone: it waits in the sheet, so it never squeezes the title
      await expect(head.getByRole('link', { name: 'Monthly care' })).toBeHidden();
      await dots.click();
    }
    await head.getByRole('link', { name: 'Monthly care' }).click();
    await expect(page).toHaveURL(/\/care\.html$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Monthly care' })).toBeVisible();   // round ten: the page's new name
  });
  test('no retainers yet says where they come from', async ({ page }) => {
    await pinClock(page, '2026-11-12T18:00:00Z');
    await installApp(page, { api: {} });
    await page.route('**/functions/v1/presence/sales/care?**', (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ready: true, month: '2026-11-01', rows: [] } }) }));
    await page.goto('/care.html?month=2026-11');
    await expect(page.getByRole('heading', { name: 'No retainer clients yet.' })).toBeVisible();
  });
});

// Builder item 735 (review F495): at 4:30 PM on a month's last day in Burbank it is already the next month in London. The
// page asks for, shows and saves the month its reader is in, so that evening's work goes under December, not January.
test.describe('Monthly care on a month’s last evening (builder item 735)', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('4:30 PM on Dec 31 in Burbank: the board is December’s, and so is what is saved', async ({ page }) => {
    let saved: unknown = null;
    const asked: string[] = [];
    await pinClock(page, '2027-01-01T00:30:00Z');
    await installApp(page, { api: {} });
    await page.route('**/functions/v1/presence/sales/care?**', (route: Route) => { asked.push(new URL(route.request().url()).searchParams.get('month') || ''); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOARD(null)) }); });
    await page.route(`**/functions/v1/presence/sales/care/${D1}`, (route: Route) => { saved = route.request().postDataJSON(); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { portal: true } }) }); });
    await page.goto('/care.html');
    await expect(page.locator('#monthWords')).toHaveText('December 2026');
    const bakery = page.getByRole('region', { name: 'Corner Bakery' });
    await bakery.getByLabel('What I did').fill('Updated the hours.');
    await bakery.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => saved).toEqual({ month: '2026-12', what_i_did: 'Updated the hours.' });
    expect(asked).toEqual(['2026-12']);
  });
});
