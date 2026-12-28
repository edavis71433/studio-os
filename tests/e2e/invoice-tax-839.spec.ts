import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder 839: sales tax on an invoice. The sum is the server's (tests/presence/invoice_tax_839_test.mjs);
// here, what the pages offer and send.
test('Settings: a tax rate is saved as typed, blank is off, and it never says what is taxed', async ({ page }) => {
  const saved: Record<string, unknown>[] = [];
  let rate = 0;

  await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Bright Studio' } }, '/settings': () => ({ data: { industry_key: 'generic', late_fee_mode: 'off', late_fee_value: 0, late_fee_days: 7, invoice_tax_rate: rate } }), '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
  await page.route(/\/presence\/settings(\?.*)?$/, async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    const b = route.request().postDataJSON(); saved.push(b); rate = b.invoice_tax_rate;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { industry_key: 'generic', late_fee_mode: 'off', invoice_tax_rate: rate } }) });
  });
  await page.goto('/settings.html');
  const box = page.locator('#f-taxrate');
  await expect(box).toHaveValue('');
  await expect(page.locator('#taxRateHow')).toHaveText('Blank is off. With a rate, you tick which lines it covers on each invoice. Ask your accountant what you need to tax.');
  await box.fill('9.5'); await box.press('Tab');
  await expect.poll(() => saved.map((s) => s.invoice_tax_rate)).toEqual([9.5]);
  await box.fill('45'); await box.press('Tab');
  await expect(page.locator('#fs-f-taxrate')).toContainText('from 0 to 30');
  await box.fill(''); await box.press('Tab');
  await expect.poll(() => saved.map((s) => s.invoice_tax_rate)).toEqual([9.5, 0]);
});

// ── the forms: a tick per line once a rate is set, nothing without one ──
const CLIENT_DEAL = 'dddddddd-8390-4111-8111-dddddddddddd', CID = 'cccccccc-8390-4111-8111-cccccccccccc', INV = 'aaaaaaaa-8390-4111-8111-aaaaaaaaaaaa';
type Body = Record<string, unknown>;
const TAXED = [{ label: 'Sign', qty: 1, amount_cents: 10000, taxed: true }, { label: 'Hours', qty: 1, amount_cents: 5000 }, { label: 'Tax (9.5%)', qty: 1, amount_cents: 950, tax_pct: 9.5 }];
const invoice = (over: Body = {}) => ({ id: INV, title: 'Shop sign', amount_cents: 15950, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/a', due_date: null, created_at: '2026-12-10T10:00:00Z', first_sent_at: '2026-12-10T10:00:00Z', not_sent: false, lines: TAXED, number: 12, link_gen: 1, ...over });
const api = (over: Body = {}, more: Body = {}) => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: CLIENT_DEAL, client_id: null, customer_site_id: null, project_id: null }, header: { name: 'Corner Café', person: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'lead' }, highlights: {}, sections: { overview: false, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'deal', value: CLIENT_DEAL } } },
  [`/sales/deals/${CLIENT_DEAL}`]: { data: {
    deal: { id: CLIENT_DEAL, title: 'Corner Café', stage: 'won', expected_value_cents: 0, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, notes: '', retainer: null },
    contact: { id: CID, name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' },
    proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, studio_tz: 'America/Los_Angeles', tax_rate: 9.5, ...over } },
  [`/sales/deals/${CLIENT_DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/services': { data: [] }, '/sales/templates': { data: [] }, '/identity': { data: { business_name: 'Bright Studio' } }, ...more });
/** What the pages write, recorded; every write is answered as saved. */
async function writes(page: Page) {
  const out: { path: string; body: Body }[] = [];
  await page.route(/\/functions\/v1\/presence\/sales\//, async (route) => {
    const req = route.request(); if (req.method() === 'GET') return route.fallback();
    out.push({ path: req.method() + ' ' + new URL(req.url()).pathname.replace(/^.*\/presence/, ''), body: req.postDataJSON() || {} });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ saved: true, changed: true, words: ['the lines'], data: { id: INV, recurring: { id: 'rec-839' }, sent: null } }) });
  });
  return out;
}
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-13T18:00:00Z', { ticking: true }); });

test('the customer record: tick one of two lines, the tax and the total show, and the send says which', async ({ page }) => {
  await installApp(page, { api: api() as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
  const form = page.locator('#bform');
  await form.locator('.dl-l').fill('Sign'); await form.locator('.dl-a').fill('100');
  await form.getByRole('button', { name: '+ another line' }).click();
  await form.locator('.dl-l').nth(1).fill('Hours'); await form.locator('.dl-a').nth(1).fill('50');
  await expect(form.locator('#bf-total')).toHaveText(/^\$150(\.00)?$/); await expect(form.locator('#bf-tax')).toBeHidden();
  await expect(form.locator('.dl-tax')).toHaveCount(2);
  await form.getByRole('checkbox', { name: 'Tax this line (9.5%)' }).first().check();
  await expect(form.locator('#bf-tax')).toHaveText('Tax (9.5%)$9.50'); await expect(form.locator('#bf-total')).toHaveText('$159.50');
  await form.getByRole('button', { name: 'Save without sending' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ amount_cents: 15000, tax_pct: 9.5, send: false, lines: [{ label: 'Sign', amount_cents: 10000, taxed: true }, { label: 'Hours', amount_cents: 5000 }] });
  expect((sent[0].body.lines as Body[])[1].taxed).toBe(false);   // each line says which it is: a page from before says nothing, and the server can tell
});

test('the customer record: with no rate set, the form is as it was; a deposit has no tick either way', async ({ page }) => {
  await installApp(page, { api: api({ tax_rate: null }) as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
  await expect(page.locator('#bform .dl')).toHaveCount(1); await expect(page.locator('#bform .dl-tax')).toHaveCount(0);
  await page.locator('#bform .dl-l').fill('Sign'); await page.locator('#bform .dl-a').fill('100');
  await page.locator('#bform').getByRole('button', { name: 'Save without sending' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).not.toHaveProperty('tax_pct'); expect(sent[0].body).toMatchObject({ amount_cents: 10000, lines: [{ label: 'Sign', qty: 1, amount_cents: 10000 }] });   // sales item 392: one line goes too
});

test('one proposal taxed and one not, and a hand invoice with tax: the form says what can’t be told and asks for the amount', async ({ page }) => {
  const words = 'One accepted proposal has tax and another doesn’t, and invoice #0012 had tax added by hand. We can’t tell which proposal it was for, so type the amount to bill.';
  const prop = (n: number, total: number) => ({ id: `bbbbbbbb-8390-4111-8111-bbbbbbbbbbb${n}`, title: 'P' + n, status: 'accepted', version: 1, total_cents: total, subtotal_cents: 100000, line_items: [], decided_at: '2026-12-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z' });
  await installApp(page, { api: api({ proposals: [prop(1, 109500), prop(2, 100000)], invoices: [invoice({ status: 'paid', paid_at: '2026-12-11T10:00:00Z', amount_cents: 109500, refunded_cents: 1000, lines: null })], tax_unclear: words }) as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await expect(page.locator('#tabbody')).toContainText(words); await expect(page.locator('#mpUnbilled')).toHaveCount(0);
  await expect(page.locator('#hlpanel')).toContainText('Check what’s left to bill'); await expect(page.locator('#hlpanel')).not.toContainText('All paid up');
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
  await expect(page.locator('#bf-hint')).toHaveText(words);
  await page.locator('#bf-go').click();
  await expect(page.locator('.dds-toast').filter({ hasText: 'Enter the amount to bill.' })).toBeVisible(); expect(sent).toHaveLength(0);
  await page.goto(`/pipeline.html?deal=${CLIENT_DEAL}&dtab=billing`); await page.locator('#sendInvoice').click();
  await expect(page.locator('#invForm label').first()).toHaveText('Amount (USD). ' + words);
});

test('Change on the record: the tax line isn’t a line to edit, and its own rate is used, not the new one', async ({ page }) => {
  await installApp(page, { api: api({ invoices: [invoice()], tax_rate: 11 }) as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('[data-edit-inv]').first().click();
  const form = page.locator('.editform');
  await expect(form.locator('.dl')).toHaveCount(2); await expect(form.locator('#ef-tax')).toHaveText('Tax (9.5%)$9.50'); await expect(form.locator('#ef-total')).toHaveText('$159.50');
  await form.locator('.dl-a').first().fill('200');
  await expect(form.locator('#ef-total')).toHaveText(/^\$269(\.00)?$/);
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ amount_cents: 26900, tax_pct: 9.5 }); expect(sent[0].body.lines).toHaveLength(2);
});

const LIST = { deal_id: CLIENT_DEAL, business: 'Corner Café', person: 'Sam Lee', first: 'Sam', has_email: true, processing: false, returned: [], paid_at: null, paid_method: '', payment_for: null, refunded_cents: 0, status: 'open', state: 'upcoming', not_sent: false, went_out: true, has_link: true, pay_url: 'https://pay.example/a', due_date: '2026-12-28', issued_at: '2026-12-10T10:00:00Z' };
async function change(page: Page, n: string) {
  await page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true').click();
  await page.getByRole('menuitem', { name: 'Change it' }).click();
  return page.getByRole('dialog', { name: 'Change this invoice' });
}
test('Change on Invoices: a taxed one does its sum again, and a plain one opens as a line to tick', async ({ page }) => {
  const items = [{ ...LIST, id: INV, number_label: '#0012', title: 'Shop sign', amount_cents: 15950, lines: TAXED }, { ...LIST, id: INV.replace(/a$/, 'b'), number_label: '#0013', title: 'Logo', amount_cents: 10000, lines: [] }];
  await installApp(page, { api: { '/sales/invoices': { data: { today: '2026-12-13', partial: false, items, tax_rate: 11, repeating: [{ kind: 'recurring', id: 'rec-839', deal_id: CLIENT_DEAL, title: 'Website care', amount_cents: 10000, taxed: true, every: 'month', status: 'active', next_on: '2027-01-01', business: 'Corner Café', person: '' }] } } } as never });
  const sent = await writes(page);
  await page.goto('/invoices.html');
  let dlg = await change(page, '#0012');
  await expect(dlg.locator('.eline')).toHaveCount(2); await expect(dlg.locator('#editTax')).toHaveText('Tax (9.5%): $9.50, in the amount above.');
  await dlg.locator('.el-tax').first().uncheck();
  await expect(dlg.locator('#editAmt')).toHaveValue('150.00'); await expect(dlg.locator('#editTax')).toBeHidden();
  await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body.amount_cents).toBe(15000); expect(sent[0].body).not.toHaveProperty('tax_pct'); expect((sent[0].body.lines as Body[]).map((l) => l.taxed)).toEqual([false, false]);
  dlg = await change(page, '#0013');
  await dlg.getByRole('checkbox', { name: 'Tax this line (11%)' }).check();
  await expect(dlg.locator('#editAmt')).toHaveValue('111.00');
  await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].body).toMatchObject({ amount_cents: 11100, tax_pct: 11, lines: [{ label: 'Logo', amount_cents: 10000, taxed: true }] });
  await page.getByRole('button', { name: /^Repeating/ }).click();
  await expect(page.locator('.amt', { hasText: 'plus tax' }).locator('visible=true')).toHaveText('$100 plus tax every month');
});

test('the deal: one tick taxes the invoice, and a recurring one says its tax is on top', async ({ page }) => {
  const rec = { id: 'rec-839', title: 'Website care', amount_cents: 10000, every: 'month', next_on: '2027-01-01', times: null, sent_count: 0, status: 'active', paused_reason: '', taxed: true };
  await installApp(page, { api: api({ recurring: [rec] }) as never }); const sent = await writes(page);
  const open = async () => { await page.goto(`/pipeline.html?deal=${CLIENT_DEAL}&dtab=billing`); await expect(page.locator('#sendInvoice')).toBeVisible(); };
  // After a save the page reads the deal again. Left in the middle of that, now and then one read went past the answers here to the real
  // address, where the guard refuses it and the whole machine ends red (builder 1217). So it is left once it has finished reading
  const openAgain = async () => { await settled(page); await open(); };
  await open();
  await expect(page.locator('[data-rec="rec-839"]')).toContainText('$100 plus tax every month');
  await page.locator('#sendInvoice').click();
  await page.locator('#inv-tax').check(); await page.getByRole('button', { name: 'Save without sending' }).click();
  await expect(page.locator('.dds-toast').filter({ hasText: 'Type the amount to add tax to it.' })).toBeVisible(); expect(sent).toHaveLength(0);
  await page.locator('#mf-amount').fill('100');
  await expect(page.locator('#inv-tax-say')).toHaveText('Add tax (9.5%): $9.50, $109.50 in all');
  await page.getByRole('button', { name: 'Save without sending' }).click();
  await expect.poll(() => sent.length).toBe(1);
  // sales item 446: the line prints on the client's invoice, so it never says the deal's own title ("Corner Café" here)
  expect(sent[0].body).toMatchObject({ amount_cents: 10000, tax_pct: 9.5, send: false, lines: [{ label: 'Invoice', amount_cents: 10000, taxed: true }] });
  await openAgain(); await page.locator('#setupRecurring').click();
  const form = page.locator('#recForm');
  await form.locator('[data-rf="title"]').fill('Care'); await form.locator('[data-rf="amt"]').fill('50');
  await form.getByRole('checkbox', { name: /Add tax to each one, at the rate in Settings the day it goes out \(9\.5% now\)/ }).check();
  await form.getByRole('button', { name: 'Save, start later' }).click();
  await expect.poll(() => sent.length).toBe(2); expect(sent[1].body).toMatchObject({ amount_cents: 5000, taxed: true, start: false });
  await openAgain(); await page.locator('[data-rec-change="rec-839"]').click();
  await page.locator('#recForm-rec-839 [data-rf="tax"]').uncheck(); await page.locator('#recForm-rec-839').getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => sent.length).toBe(3); expect(sent[2].body).toEqual({ taxed: false });
});

// Second read of the money branches, Dec 21
const UNREAD = 'We couldn’t read your tax rate, so there is no tick to add tax. Close this and open it again to try once more.';
test('a tax rate that couldn’t be read is said where its tick would be, on the record and the deal', async ({ page }) => {
  await installApp(page, { api: api({ tax_rate: null, tax_unread: true, invoices: [invoice({ lines: null, amount_cents: 10000 })] }) as never });
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
  await expect(page.locator('#bform')).toContainText(UNREAD); await expect(page.locator('#bform .dl-tax')).toHaveCount(0);
  await page.locator('[data-edit-inv]').first().click();
  await expect(page.locator('.editform')).toContainText(UNREAD);
  await page.goto(`/pipeline.html?deal=${CLIENT_DEAL}&dtab=billing`); await page.locator('#sendInvoice').click();
  await expect(page.locator('#inv-tax-no')).toHaveText(UNREAD); await expect(page.locator('#inv-tax')).toHaveCount(0);
});

test('Change on Invoices: new words on a one-line invoice are saved, and an unread rate is said', async ({ page }) => {
  const items = [{ ...LIST, id: INV, number_label: '#0013', title: 'Logo', amount_cents: 10000, lines: [] }];
  let rate: Body = { tax_rate: 9.5 };
  await installApp(page, { api: { '/sales/invoices': () => ({ data: { today: '2026-12-13', partial: false, items, repeating: [], ...rate } }), '/identity': { data: { business_name: 'Bright Studio' } } } as never });
  const sent = await writes(page);
  await page.goto('/invoices.html');
  let dlg = await change(page, '#0013');
  await dlg.locator('.el-label').fill('New logo'); await dlg.locator('#editTitle').fill('Sign'); await dlg.locator('#editGo').click();
  await expect(dlg.locator('#editErr')).toHaveText('With one line, its words are the title. Write them in just one of the two.'); expect(sent).toHaveLength(0);
  await dlg.locator('#editTitle').fill('Logo'); await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ title: 'New logo', amount_cents: 10000, lines: null });
  rate = { tax_unread: true }; await page.reload();
  dlg = await change(page, '#0013');
  await expect(dlg.locator('#editAmtH')).toContainText(UNREAD);
});

test('the deal: the total under the amount has the tax and the waiting costs in it, and that is what is sent', async ({ page }) => {
  await installApp(page, { api: api({ costs_waiting_cents: 2500, left_to_bill_cents: null }) as never }); const sent = await writes(page);
  await page.goto(`/pipeline.html?deal=${CLIENT_DEAL}&dtab=billing`); await page.locator('#sendInvoice').click();
  await page.locator('#mf-amount').fill('100');
  await expect(page.locator('#inv-total')).toHaveText(/^Amount due \$125(\.00)?\./);
  await page.locator('#inv-tax').check();
  await expect(page.locator('#inv-total')).toHaveText(/^Amount due \$134\.50\./);
  await page.getByRole('button', { name: 'Save without sending' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ amount_cents: 10000, tax_pct: 9.5, expect_cents: 13450 });
});

test('the record: the same, with the tax and the waiting costs in the total', async ({ page }) => {
  await installApp(page, { api: api({ costs_waiting_cents: 2500, left_to_bill_cents: null }) as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
  const form = page.locator('#bform');
  await form.locator('.dl-l').fill('Sign'); await form.locator('.dl-a').fill('100'); await form.locator('.dl-tax').check();
  await expect(form.locator('#bf-total')).toHaveText('$134.50');
  await form.getByRole('button', { name: 'Save without sending' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ amount_cents: 10000, tax_pct: 9.5, expect_cents: 13450 });
});

// ── Sales item 392: an invoice with one line keeps it. The server's part is tests/presence/one_line_392_test.mjs ──
const PRINTS = { label: 'Photo prints', qty: 3, unit_cents: 1000, amount_cents: 3000 };
test('392, the record: a new invoice with one line of 3 at $10 sends the line, and its words are the title', async ({ page }) => {
  await installApp(page, { api: api({ tax_rate: null }) as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`);
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
  const form = page.locator('#bform');
  await form.locator('.dl-l').fill('Photo prints'); await form.locator('.dl-q').fill('3'); await form.locator('.dl-a').fill('10');
  await form.getByRole('button', { name: 'Save without sending' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ title: 'Photo prints', amount_cents: 3000, lines: [PRINTS] });
});
test('392, the record: Change opens the one line as it was typed, and new words are its title too', async ({ page }) => {
  await installApp(page, { api: api({ tax_rate: null, invoices: [invoice({ title: 'Photo prints', amount_cents: 3000, lines: [PRINTS] })] }) as never }); const sent = await writes(page);
  await page.goto(`/crm.html?deal=${CLIENT_DEAL}&tab=billing`); await page.locator('[data-edit-inv]').first().click();
  const form = page.locator('.editform');
  await expect(form.locator('.dl-q')).toHaveValue('3'); await expect(form.locator('.dl-a')).toHaveValue('10.00');
  await form.locator('.dl-l').fill('Prints for the shop'); await form.locator('#ef-go').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ title: 'Prints for the shop', amount_cents: 3000, lines: [{ ...PRINTS, label: 'Prints for the shop' }] });
});
test('392, Invoices: Change opens the one line, and a title of its own stays apart from it', async ({ page }) => {
  await installApp(page, { api: { '/sales/invoices': { data: { today: '2026-12-13', partial: false, repeating: [], items: [{ ...LIST, id: INV, number_label: '#0014', title: 'December', amount_cents: 3000, lines: [PRINTS] }] } } } as never });
  const sent = await writes(page);
  await page.goto('/invoices.html');
  const dlg = await change(page, '#0014');
  await expect(dlg.locator('.el-qty')).toHaveValue('3');
  await dlg.locator('.el-qty').fill('4'); await dlg.locator('#editTitle').fill('December prints'); await dlg.locator('#editGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ title: 'December prints', amount_cents: 4000, lines: [{ ...PRINTS, qty: 4, amount_cents: 4000 }] });
});
