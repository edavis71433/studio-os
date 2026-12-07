import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 239 (Nov 29 2026 review): the four invoice reminders in the studio's own words, on
// Settings, Automations, under "Remind unpaid invoices", the way the enquiry follow-ups take them.
// Each box starts from today's words (its placeholder), saves when it is left, and the overdue
// one's words show in "What they'll read". The server's side is tests/presence/invoice_mail_237_239_test.mjs.
const IDENTITY = { data: { site_id: 's1', business_name: 'Brightline Studio', email: 'hello@example.com', phone: '', service_area: '', updated_at: '2026-10-01T00:00:00Z' } };
const BASE = { industry_key: 'generic', auto_ack_enquiries: false, invoice_reminders: true, invoice_remind_after_days: 2, invoice_overdue_repeat: true, deal_nudges: false, deal_nudge_days: 3, review_requests: false, review_request_after_days: 3 };
const API = (settings: Record<string, unknown> = BASE) => ({ '/identity': IDENTITY, '/settings': { data: settings } });

/** record every PUT /settings and answer it the way the route does: the whole row, patched */
async function puts(page: Page, base: Record<string, unknown>) {
  const out: Array<Record<string, unknown>> = [];
  const row = { ...base };
  await page.route('**/functions/v1/presence/settings*', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON();
    out.push(body); Object.assign(row, body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...row } }) });
  });
  return out;
}

test.describe('Invoice reminders in your own words (sales item 239)', () => {
  test('four boxes start from today’s words, save when left, and the overdue one shows in What they’ll read', async ({ page }) => {
    await pinClock(page);   // the fixture holds a calendar date (the identity's updated_at)
    await installApp(page, { api: API() });
    const sent = await puts(page, BASE);
    await page.goto('/settings.html#automations');
    const row = page.locator('#row-inv');
    await expect(row.getByLabel('A week before it’s due, in your own words (optional)')).toHaveAttribute('placeholder', /^A quick heads-up: the invoice for \$1,250\.00 is due in a few days\./);
    await expect(row.getByLabel('On the day it’s due (optional)')).toHaveAttribute('placeholder', /^Just a friendly nudge: the invoice for \$1,250\.00 is due today\./);
    await expect(row.getByLabel('When it’s overdue (optional)')).toHaveAttribute('placeholder', /^Just a friendly nudge: the invoice for \$1,250\.00 is still open\./);
    await expect(row.getByLabel('The one a week later, in your own words (optional)')).toHaveAttribute('placeholder', /^A second reminder, a week after the last:/);
    await expect(row).toContainText('The amount, the Pay button and a link to the invoice go with them either way');
    const due = page.locator('#w-inv-due');
    await due.fill('Today is the day. Thanks so much!');
    await due.press('Tab');
    await expect.poll(() => sent.at(-1)).toEqual({ invoice_reminder_due_message: 'Today is the day. Thanks so much!' });
    const after = page.locator('#w-inv-after');
    await after.fill('Just checking in on this one.');
    await expect(page.locator('#say-inv')).toHaveText('Just checking in on this one.');
    await after.press('Tab');
    await expect.poll(() => sent.at(-1)).toEqual({ invoice_reminder_after_message: 'Just checking in on this one.' });
    await page.locator('#w-inv-again').fill('One last note from us.');
    await page.locator('#w-inv-again').press('Tab');
    await expect.poll(() => sent.at(-1)).toEqual({ invoice_reminder_again_message: 'One last note from us.' });
    await page.locator('#w-inv-before').fill('Due next week.');
    await page.locator('#w-inv-before').press('Tab');
    await expect.poll(() => sent.at(-1)).toEqual({ invoice_reminder_before_message: 'Due next week.' });
  });

  test('saved words read back into their boxes, and the preview shows the overdue ones', async ({ page }) => {
    const saved = { ...BASE, invoice_reminder_before_message: 'Coming up soon.', invoice_reminder_due_message: 'It’s due today.', invoice_reminder_after_message: 'Still open, no rush.', invoice_reminder_again_message: 'Last nudge.' };
    await pinClock(page);   // the fixture holds a calendar date (the identity's updated_at)
    await installApp(page, { api: API(saved) });
    await page.goto('/settings.html#automations');
    await expect(page.locator('#w-inv-before')).toHaveValue('Coming up soon.');
    await expect(page.locator('#w-inv-due')).toHaveValue('It’s due today.');
    await expect(page.locator('#w-inv-after')).toHaveValue('Still open, no rush.');
    await expect(page.locator('#w-inv-again')).toHaveValue('Last nudge.');
    await expect(page.locator('#say-inv')).toHaveText('Still open, no rush.');
  });
});
