import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 380: the blank "+ Invoice" form offered "Send another for $518.00" ($500 left and an $18 cost waiting), sent
// 518 back as an amount, and the server added the cost again: $536.00 billed. A yes sends the same form again now, with
// the number it showed in expect_cents (the server's part is tests/presence/one_number_380_test.mjs). Made-up names.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd';
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const row = { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const ivy = { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' };
const open = { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', title: 'First part', amount_cents: 10000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/1', due_date: '2099-12-01', created_at: '2026-11-01T12:00:00Z' };
const accepted = { id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', title: 'Website refresh', status: 'accepted', version: 1, total_cents: 60000, subtotal_cents: 60000, line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], decided_at: '2026-10-20T17:00:00Z', expires_at: '2099-01-01T00:00:00Z' };
const api = () => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: ivy.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: ivy, proposals: [accepted], contracts: [], events: [], timeline: [], invoices: [open], estimates: [], recurring: [], last_contacted_at: null, deposit_next: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...ivy, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: ivy, custom_fields: [], deals: [] } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
});
/** The invoice route: the first answer is given, then a yes is refused the once, so the buttons can be seen to work again. */
async function route(page: Page, first: Record<string, unknown>) {
  const posted: Array<Record<string, unknown>> = [];
  await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/invoice`, (r) => {
    posted.push(r.request().postDataJSON());
    return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify(posted.length === 1 ? { open_invoice: open, newest_id: open.id, amount_cents: 51800, message: 'Said by the server.', ...first } : { error: 'amount_changed', amount_cents: 51900, message: 'This would bill $519.00 now.' }) });
  });
  return posted;
}
const PAGES = [
  { name: 'the customer record', url: `/crm.html?client=${CLIENT}&tab=billing`, openForm: async (page: Page) => { await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click(); await page.locator('#bf-go').click(); }, force: '#bf-force' },
  { name: 'the deal', url: `/pipeline.html?deal=${DEAL}&dtab=billing`, openForm: async (page: Page) => { await page.locator('#sendInvoice').click(); await page.locator('#invForm').getByRole('button', { name: 'Send invoice' }).click(); }, force: '#forceNew' },
];
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-01T20:00:00Z'); });
for (const p of PAGES) {
  test(`${p.name}: Send another sends the blank form again with the number it showed, never as an amount`, async ({ page }) => {
    await installApp(page, { api: api() });
    const posted = await route(page, { error: 'amount_mismatch' });
    await page.goto(p.url); await p.openForm(page);
    await expect(page.locator(p.force)).toHaveText(/^Send another for \$518(\.00)?$/);
    await page.locator(p.force).click();
    await expect.poll(() => posted.length).toBe(2);
    expect(posted[1].amount_cents).toBeUndefined();
    expect([posted[1].expect_cents, posted[1].force, posted[1].newest_id]).toEqual([51800, true, open.id]);   // sales item 387: and the newest invoice it was said about
    await expect(page.locator('.dds-toast').filter({ hasText: 'This would bill $519.00 now.' })).toBeVisible();
    await expect(page.locator(p.force)).toHaveCount(0);   // that number is old: the form opens again on today's
  });
  test(`${p.name}: a yes after money went back carries the number too`, async ({ page }) => {
    await installApp(page, { api: api() });
    const posted = await route(page, { error: 'money_went_back' });
    await onAsk(page, () => true);
    await page.goto(p.url); await p.openForm(page);
    await expect.poll(() => posted.length).toBe(2);
    expect([posted[1].amount_cents, posted[1].money_back_seen, posted[1].expect_cents]).toEqual([undefined, true, 51800]);
  });
}

// ── Sales item 386: the form's total has the costs waiting in it before the first press, and that number goes with it ──
const waiting = (over: Record<string, unknown>) => { const a = api() as Record<string, { data: Record<string, unknown> }>; const k = `/sales/deals/${DEAL}`; a[k] = { data: { ...a[k].data, costs_waiting_cents: 1800, left_to_bill_cents: 50000, ...over } }; a[`${k}/costs`] = { data: { items: [], unbilled_cents: a[k].data.costs_waiting_cents } }; return a; };
const FORMS = [
  { name: 'the customer record', url: PAGES[0].url, open: async (page: Page) => { await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click(); }, total: '#bf-total', words: '#bf-costs', type: (page: Page, v: string) => page.locator('#bf-lines .dl-a').first().fill(v), send: (page: Page) => page.locator('#bf-go').click() },
  { name: 'the deal', url: PAGES[1].url, open: (page: Page) => page.locator('#sendInvoice').click(), total: '#inv-total b', words: '#inv-total', type: (page: Page, v: string) => page.locator('#mf-amount').fill(v), send: (page: Page) => page.locator('#invForm').getByRole('button', { name: 'Send invoice' }).click() },
];
for (const f of FORMS) {
  test(`${f.name}: the costs waiting are in the total, blank or typed, and the first press sends that total`, async ({ page }) => {
    await installApp(page, { api: waiting({}) });
    const posted = await route(page, { error: 'amount_changed', message: 'This would bill $519.00 now.' });
    await page.goto(f.url); await f.open(page);
    await expect(page.locator(f.total)).toHaveText(/^\$518(\.00)?$/);
    await expect(page.locator(f.words)).toContainText(/With the \$18(\.00)? in costs waiting on this deal/);
    await f.type(page, '300');
    await expect(page.locator(f.total)).toHaveText(/^\$318(\.00)?$/);
    await f.send(page);
    await expect.poll(() => posted.length).toBe(1);
    expect([posted[0].amount_cents, posted[0].expect_cents]).toEqual([30000, 31800]);
  });
  test(`${f.name}: costs that couldn’t be read are said beside the total`, async ({ page }) => {
    const a = waiting({ costs_waiting_cents: null }); delete a[`/sales/deals/${DEAL}/costs`];
    await installApp(page, { api: a });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/costs`, (r) => r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"read_failed"}' }));
    await page.goto(f.url); await f.open(page); await f.type(page, '300');
    await expect(page.locator(f.total)).toHaveText(/^\$300(\.00)?$/);
    await expect(page.locator(f.words)).toContainText('We couldn’t read the costs waiting on this deal, so they aren’t in this total.');
  });
}
test('the deal: a deposit’s total has them too', async ({ page }) => {
  await installApp(page, { api: waiting({}) });
  const posted = await route(page, { error: 'amount_changed' });
  await page.goto(PAGES[1].url); await page.locator('#sendDeposit').click(); await page.locator('#mf-amount').fill('100');
  await expect(page.locator('#inv-total b')).toHaveText(/^\$118(\.00)?$/);
  await page.locator('#invForm').getByRole('button', { name: 'Request deposit' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0].expect_cents).toBe(11800);
});
