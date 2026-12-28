import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Sales items 306 and 307, from the live pass of Dec 6.
// 306 a deal's header said "$700 invoice awaiting payment" for an invoice nobody had sent. It read the
//     first open invoice without the not-sent rule (invoiceNotSent in lib/money_state.ts), which the
//     deal's own Invoice and deposit card already used. Now it says not sent yet.
// 307 the line editor (+ Estimate, and Edit and Revise on a plain proposal) had two number boxes with no
//     names you could see, and no way out but saving or leaving the page. Each box now carries its name,
//     and Cancel closes the editor: at once when nothing changed, after a question when something did.
// Every name, address and amount is made up.

const DEAL = '55555555-5555-4555-8555-555555555555';
const EST = '66666666-6666-4666-8666-666666666666';
const past = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
const dayAhead = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
// invoices as the deal's read ships them: the server decides not_sent (sales item 141)
const UNSENT = { id: 'inv-11', number: '0011', title: 'Website, first half', status: 'open', purpose: 'invoice', amount_cents: 70000, currency: 'usd', due_date: dayAhead(20),
  stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, refunded_cents: 0, not_sent: true, state: 'draft' };
const SENT = { ...UNSENT, id: 'inv-12', number: '0012', stripe_url: 'https://pay.example.com/i/abc', first_sent_at: past(2), link_gen: 1, not_sent: false, state: 'upcoming' };
const DRAFT_EST = { id: EST, title: 'Spring refresh', line_items: [{ label: 'Homepage refresh', qty: 1, unit_cents: 90000 }], subtotal_cents: 90000, currency: 'usd', terms: '',
  status: 'draft', sent_at: null, expires_at: null, first_viewed_at: null, decided_at: null, decided_note: '', version: 1 };

function dealApi(over: { invoices?: unknown[]; estimates?: unknown[] } = {}) {
  return {
    '/sales/deals': { data: [{ id: DEAL, title: 'Juniper Floral website', stage: 'proposal', source: 'manual', expected_value_cents: 250000, expected_close: null, contact_id: 'ct-9', converted_client_id: null, updated_at: past(1), next_step: null, next_step_at: null }] },
    [`/sales/deals/${DEAL}`]: { data: {
      deal: { id: DEAL, title: 'Juniper Floral website', stage: 'proposal', expected_value_cents: 250000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-9', converted_client_id: null, retainer: null },
      contact: { id: 'ct-9', name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' },
      proposals: [], contracts: [], events: [], invoices: over.invoices ?? [], estimates: over.estimates ?? [], recurring: [], last_contacted_at: null, timeline: [],
    } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 250000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [] },
    '/sales/templates': { data: [] },
    '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Example Studio' } },
  };
}

test.describe('306: a deal’s header reads an invoice by the not-sent rule', () => {
  test('an invoice nobody sent says not sent yet, never awaiting payment', async ({ page }) => {
    await installApp(page, { api: dealApi({ invoices: [UNSENT] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    const head = page.locator('.dh-sub');
    await expect(head).toContainText('$700 invoice not sent yet');
    await expect(head).not.toContainText('awaiting payment');
  });

  test('a sent one waits for payment, and leads when an unsent one sits beside it', async ({ page }) => {
    await installApp(page, { api: dealApi({ invoices: [UNSENT, { ...SENT, amount_cents: 50000 }] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    const head = page.locator('.dh-sub');
    await expect(head).toContainText('$500 invoice awaiting payment');
    await expect(head).not.toContainText('not sent yet');
  });
});

test.describe('307: the line editor names its number boxes, and Cancel closes it', () => {
  const openEstimate = async (page: Page) => {
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    const add = page.locator('#estSec').getByRole('button', { name: '+ Estimate' });
    await add.click();
    const form = page.locator('#estForm');
    await expect(form.getByLabel('Line item').first()).toBeVisible();
    return { add, form };
  };

  test('each line’s Quantity and Price each carry their names, above their own boxes', async ({ page }) => {
    await installApp(page, { api: dealApi() });
    const { form } = await openEstimate(page);
    await form.getByRole('button', { name: '＋ another line' }).click();
    for (const name of ['Quantity', 'Price each ($)']) {
      const labs = form.locator('label.pl-num').filter({ hasText: name });
      await expect(labs).toHaveCount(2);   // every line, not just the first
      for (const lab of await labs.all()) {
        const words = (await lab.locator('span').boundingBox())!, box = (await lab.locator('input').boundingBox())!;
        expect(words.y + words.height).toBeLessThanOrEqual(box.y + 1);
        expect(Math.abs(words.x - box.x)).toBeLessThanOrEqual(2);
      }
    }
    await expect(form.getByLabel('Quantity').first()).toHaveValue('1');
    await expect(form.getByLabel('Price each in dollars').first()).toHaveValue('2500');   // the deal's own value, as before
  });

  test('Cancel with nothing changed closes it at once and gives the place back to + Estimate', async ({ page }) => {
    await installApp(page, { api: dealApi() });
    const { add, form } = await openEstimate(page);
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(form).toBeEmpty();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(add).toBeFocused();
  });

  test('Cancel after typing asks first; Close without saving forgets the typing, and nothing is saved', async ({ page }) => {
    await installApp(page, { api: dealApi() });   // a write the test didn't plan fails it, so nothing can be saved
    const { add, form } = await openEstimate(page);
    await form.getByLabel('Line item').first().fill('Logo touch-up');
    await form.getByLabel('Price each in dollars').first().fill('350');
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    const ask = page.locator('dialog[open]');
    await expect(ask).toContainText('Close without saving?');
    await ask.getByRole('button', { name: 'Keep editing' }).click();
    await expect(ask).toHaveCount(0);
    await expect(form.getByLabel('Line item').first()).toHaveValue('Logo touch-up');
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Close without saving' }).click();
    await expect(form).toBeEmpty();
    await add.click();   // opened again: a new line, not the typing that was let go. Its name is "The work": the deal's own title is the studio's, and a client reads this line (sales item 537)
    await expect(form.getByLabel('Line item').first()).toHaveValue('The work');
  });

  test('typing kept from an earlier visit counts as a change, so Cancel asks', async ({ page }) => {
    await installApp(page, { api: dealApi() });
    const { form } = await openEstimate(page);
    await form.getByLabel('Line item').first().fill('Logo touch-up');
    await page.reload();
    const again = await openEstimate(page);
    await expect(again.form.getByLabel('Line item').first()).toHaveValue('Logo touch-up');
    await again.form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('dialog[open]')).toContainText('Close without saving?');
  });

  test('Edit on a draft estimate: Cancel leaves it as it was', async ({ page }) => {
    await installApp(page, { api: dealApi({ estimates: [DRAFT_EST] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator(`[data-est="${EST}"]`).getByRole('button', { name: 'Edit' }).click();
    const form = page.locator('#estForm');
    await expect(form.getByLabel('Price each in dollars').first()).toHaveValue('900');
    await form.getByLabel('Price each in dollars').first().fill('950');
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Close without saving' }).click();
    await expect(form).toBeEmpty();
    await expect(page.locator(`[data-est="${EST}"]`)).toContainText('$900');
  });
});
