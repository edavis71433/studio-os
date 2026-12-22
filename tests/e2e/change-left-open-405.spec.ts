import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 405: a Change form left open sent back the amount it opened with, so changing the title took a late fee off.
// Each page now says what its form opened with; the server decides (tests/presence/change_left_open_405_test.mjs).
const TWO = [{ label: 'Design', qty: 1, amount_cents: 10000 }, { label: 'Photos', qty: 1, amount_cents: 5000 }];
const FEE = { label: 'Late fee (added 2026-12-13)', qty: 1, amount_cents: 1500 };
const WORDS = 'This invoice changed since you opened it: it’s $165.00 now, not $150.00. Nothing was saved. Press Cancel, then Change, to see it as it is.';
const CLIENT_DEAL = 'dddddddd-4050-4111-8111-dddddddddddd', CID = 'cccccccc-4050-4111-8111-cccccccccccc', INV = 'aaaaaaaa-4050-4111-8111-aaaaaaaaaaaa';
type Body = Record<string, unknown>;
const invoice = (over: Body = {}) => ({ id: INV, title: 'December', amount_cents: 15000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/a', due_date: '2026-12-10', created_at: '2026-12-10T10:00:00Z', first_sent_at: '2026-12-10T10:00:00Z', not_sent: false, lines: TWO, number: 12, link_gen: 1, ...over });
const api = (over: Body = {}, more: Body = {}) => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: CLIENT_DEAL, client_id: null, customer_site_id: null, project_id: null }, header: { name: 'Corner Café', person: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'lead' }, highlights: {}, sections: { overview: false, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'deal', value: CLIENT_DEAL } } },
  [`/sales/deals/${CLIENT_DEAL}`]: { data: {
    deal: { id: CLIENT_DEAL, title: 'Corner Café', stage: 'won', expected_value_cents: 0, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, notes: '', retainer: null },
    contact: { id: CID, name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' },
    proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, studio_tz: 'America/Los_Angeles', tax_rate: null, ...over } },
  [`/sales/deals/${CLIENT_DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/services': { data: [] }, '/sales/templates': { data: [] }, '/identity': { data: { business_name: 'Bright Studio' } }, ...more });
const LIST = { deal_id: CLIENT_DEAL, business: 'Corner Café', person: 'Sam Lee', first: 'Sam', has_email: true, processing: false, returned: [], paid_at: null, paid_method: '', payment_for: null, refunded_cents: 0, status: 'open', state: 'upcoming', not_sent: false, went_out: true, has_link: true, pay_url: 'https://pay.example/a', due_date: '2026-12-28', issued_at: '2026-12-10T10:00:00Z' };
async function change(page: Page, n: string) {
  await page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true').click();
  await page.getByRole('menuitem', { name: 'Change it' }).click();
  return page.getByRole('dialog', { name: 'Change this invoice' });
}
/** The invoice gained a late fee since the page was read: the first change of money is refused. */
async function moved(page: Page, now: Body = { title: 'December', amount_cents: 16500, lines: [...TWO, FEE], late_fee_cents: 1500 }) {
  const sent: Body[] = [];
  await page.route(/\/functions\/v1\/presence\/sales\/invoices\//, async (route) => {
    const req = route.request(); if (req.method() !== 'PATCH') return route.fallback();
    sent.push(req.postDataJSON());
    if (sent.length > 1) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ changed: true, words: ['the lines'], data: { id: INV } }) });
    return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'invoice_moved', message: WORDS, now }) });
  });
  return sent;
}
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-13T18:00:00Z', { ticking: true }); });

test('the customer record: refused, the typing stays, and Change opens on the invoice as it is now', async ({ page }) => {
  await installApp(page, { api: api({ invoices: [invoice()] }) as never }); const sent = await moved(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('[data-edit-inv]').first().click();
  const form = page.locator('.editform');
  await form.locator('.dl-a').first().fill('120'); await form.locator('#ef-go').click();
  await expect(page.getByText(WORDS).first()).toBeVisible();
  expect(sent[0]).toMatchObject({ amount_cents: 17000, opened: { title: 'December', amount_cents: 15000, lines: TWO } });
  await expect(form.locator('.dl-a').first()).toHaveValue('120'); await expect(form.locator('#ef-go')).toBeEnabled();
  await form.locator('#ef-cancel').click(); await page.locator('[data-edit-inv]').first().click();
  await expect(form.locator('#ef-total')).toHaveText(/^\$165(\.00)?$/); await expect(form).toContainText('Its late fee of $15');
  await form.locator('.dl-a').first().fill('120'); await form.locator('#ef-go').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ amount_cents: 18500, opened: { amount_cents: 16500 } });
});
test('Invoices: the same', async ({ page }) => {
  await installApp(page, { api: { '/sales/invoices': { data: { today: '2026-12-13', partial: false, repeating: [], items: [{ ...LIST, id: INV, number_label: '#0014', title: 'December', amount_cents: 15000, lines: TWO }] } } } as never });
  const sent = await moved(page);
  await page.goto('/invoices.html');
  let dlg = await change(page, '#0014');
  await dlg.locator('.el-amt').first().fill('120'); await dlg.locator('#editGo').click();
  await expect(dlg.locator('#editErr')).toHaveText(WORDS);
  expect(sent[0]).toMatchObject({ amount_cents: 17000, opened: { title: 'December', amount_cents: 15000, lines: TWO } });
  await expect(dlg.locator('.el-amt').first()).toHaveValue('120');
  await dlg.locator('#editCancel').click(); dlg = await change(page, '#0014');
  await expect(dlg.locator('#editAmt')).toHaveValue('165.00');
});
test('Pipeline: the same', async ({ page }) => {
  await installApp(page, { api: api({ invoices: [invoice()] }) as never }); const sent = await moved(page);
  await page.goto(`/pipeline.html?deal=${CLIENT_DEAL}&dtab=billing`);
  await page.locator('[data-edit-inv]').first().click();
  const form = page.locator('#invEdit');
  await form.locator('#mf-amount').fill('170'); await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(WORDS).first()).toBeVisible();
  expect(sent[0]).toMatchObject({ amount_cents: 17000, opened: { title: 'December', amount_cents: 15000 } });
  await expect(form.locator('#mf-amount')).toHaveValue('170');
  await form.getByRole('button', { name: 'Cancel' }).click(); await page.locator('[data-edit-inv]').first().click();
  await expect(form.locator('#mf-amount')).toHaveValue('165.00');
});

// Dec 22: $500.00 cut to $400.00 before the one line followed the amount. Change showed the line, and changing only the title billed $500.00.
const CUT = { title: 'Website', amount_cents: 40000, lines: [{ label: 'Website', qty: 1, amount_cents: 50000 }] };
test('the customer record: a line that isn’t the amount never opens, and a new title leaves the money alone', async ({ page }) => {
  await installApp(page, { api: api({ invoices: [invoice(CUT)] }) as never }); const sent = await moved(page, CUT);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('[data-edit-inv]').first().click();
  const form = page.locator('.editform');
  await expect(form.locator('.dl-a').first()).toHaveValue('400.00'); await expect(form.locator('#ef-total')).toHaveText(/^\$400(\.00)?$/);
  await form.locator('#ef-title').fill('New website'); await form.locator('#ef-go').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ title: 'New website' }); expect('amount_cents' in sent[0] || 'lines' in sent[0]).toBe(false);
  await form.locator('.dl-a').first().fill('450'); await form.locator('#ef-go').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ amount_cents: 45000, lines: null });
});
// Sales item 427: with one line left the record sent the amount alone, so a cost on that line went back to waiting and the next invoice billed it again.
test('the customer record: the last line left is sent as a line, so the cost on it stays billed here', async ({ page }) => {
  const COST = { label: 'Cost: Domain renewal', qty: 1, amount_cents: 1323 };
  await installApp(page, { api: api({ invoices: [invoice({ title: 'Extra page', amount_cents: 51323, lines: [{ label: 'Extra page', qty: 1, amount_cents: 50000 }, COST] })] }) as never });
  const sent = await moved(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('[data-edit-inv]').first().click();
  const form = page.locator('.editform');
  await form.locator('.dl-x').first().click(); await form.locator('#ef-go').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ title: 'Extra page', amount_cents: 1323, lines: [COST] });
});
test('the Invoices page: the same', async ({ page }) => {
  await installApp(page, { api: { '/sales/invoices': { data: { today: '2026-12-13', partial: false, repeating: [], items: [{ ...LIST, id: INV, number_label: '#0014', ...CUT }] } } } as never });
  const sent = await moved(page);
  await page.goto('/invoices.html');
  const dlg = await change(page, '#0014');
  await expect(dlg.locator('#editAmt')).toHaveValue('400.00'); await expect(dlg.locator('#editLinesWrap')).toBeHidden();
  await dlg.locator('#editTitle').fill('New website'); await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ title: 'New website' }); expect('amount_cents' in sent[0] || 'lines' in sent[0]).toBe(false);
  await dlg.locator('#editAmt').fill('450'); await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ amount_cents: 45000, lines: null });
});
test('the Invoices page: an invoice’s one line is sent as a line too', async ({ page }) => {
  const COST = { label: 'Cost: Domain renewal', qty: 1, amount_cents: 1323 };
  await installApp(page, { api: { '/sales/invoices': { data: { today: '2026-12-13', partial: false, repeating: [], items: [{ ...LIST, id: INV, number_label: '#0014', title: COST.label, amount_cents: 1323, lines: [COST] }] } } } as never });
  const sent = await moved(page);
  await page.goto('/invoices.html');
  const dlg = await change(page, '#0014');
  await dlg.locator('#editLines .el-amt').first().fill('15'); await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ title: COST.label, amount_cents: 1500, lines: [{ label: COST.label, qty: 1, amount_cents: 1500 }] });
});
