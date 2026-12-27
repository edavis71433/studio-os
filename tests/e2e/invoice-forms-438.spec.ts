import { test, expect, type Locator, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales items 438 and 439, as the studio sees them. "Note on the invoice" opened in Change with the server's own words for
// the work, as if somebody had typed them; it holds a typed note or nothing. The new invoice form said "From your studio"
// where the studio's name goes. The Note of a cost, and the private note of a payment, were bare browser boxes. What the
// client gets of the note, and Stripe's page, is tests/presence/invoice_note_438_test.mjs. Every name is made up.
const DEAL = '43800000-0000-4000-8000-000000000001', CT = '43800000-0000-4000-8000-000000000002', CLIENT = '43800000-0000-4000-8000-000000000003', PLAIN = '43800000-0000-4000-8000-000000000004', NOTED = '43800000-0000-4000-8000-000000000005';
const at = '2026-12-10T18:00:00Z', WORDS = 'Balance at launch — A new website for Corner Café', THANKS = 'Thank you for choosing us';
type Body = Record<string, unknown>;
const PERSON = { id: CT, name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '', updated_at: at };
const DEAL_ROW = { id: DEAL, title: 'Corner Café site', stage: 'won', contact_id: CT, expected_value_cents: 600000, expected_close: null, source: 'manual', converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null, last_contacted_at: at, created_at: at, updated_at: at };
const inv = (id: string, number: number, over: Body = {}): Body => ({ id, number, number_label: '#' + String(number).padStart(4, '0'), title: 'Balance at launch', description: WORDS, note: '', amount_cents: 200000, purpose: 'service', status: 'open', state: 'upcoming', stripe_url: 'https://pay.example/b', has_link: true, went_out: true, due_date: '2027-01-15', issued_at: at, sent_at: at, first_sent_at: at, created_at: at, paid_at: null, paid_method: null, lines: null, deal_id: DEAL, deal_title: 'Corner Café site', who: 'Sam Lee', who_email: 'sam@example.com', reminders: 0, ...over });
const INVOICES = [inv(PLAIN, 13), inv(NOTED, 14, { description: THANKS, note: THANKS, lines: [{ label: 'Balance at launch', qty: 1, amount_cents: 200000 }] })];
async function sales(page: Page, where: string, name = 'Example Studio') {
  await installApp(page, { api: {
    '/sales/deals': { data: [DEAL_ROW] }, [`/sales/deals/${DEAL}/tasks`]: { data: [] }, [`/sales/deals/${DEAL}/costs`]: { data: { items: [], unbilled_cents: 0 } },
    [`/sales/deals/${DEAL}`]: { data: { deal: DEAL_ROW, contact: PERSON, proposals: [], contracts: [], events: [], timeline: [], invoices: INVOICES, estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
    '/sales/contacts': { data: [PERSON] }, '/sales/services': { data: [] }, '/sales/templates': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/sales/invoices': { data: { today: '2026-12-22', partial: false, items: INVOICES } },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 600000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], expected: { value_cents: 0 }, ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } }, '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
    '/brand/studio': { data: { name: name || 'Studio OS', logo_url: null, accent: '#5b3fa0', is_default: !name } }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
    '/crm/record': { data: { identity: { contact_id: CT, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Corner Café', person: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal' } },
  } as never });
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'crm-notes': 1 })); } catch { /* storage may be denied */ } });
  await page.goto(where);
}
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-22T18:00:00Z', { ticking: true }); });
const RECORD = `/crm.html?client=${CLIENT}&tab=billing`, row = (page: Page, id: string) => page.locator(`#tabbody tr[data-inv-row="${id}"]`);
const look = (box: Locator) => box.evaluate((e) => { const s = getComputedStyle(e); return [s.borderTopWidth, s.borderTopStyle, s.borderTopColor, s.borderTopLeftRadius, s.backgroundColor, s.color, s.fontFamily, s.fontSize, s.paddingLeft, s.paddingTop]; });
const caption = (box: Locator) => box.evaluate((e) => { const s = getComputedStyle(e.closest('label')!); return [s.fontSize, s.fontWeight, s.color]; });

test('a new invoice says whose it is: the studio’s name, as its papers print it @layout', async ({ page }) => {
  await sales(page, RECORD);
  await page.locator('#act-invoice').click();
  await expect(page.locator('#bform .docf-head')).toContainText('From Example Studio · Billed to Corner Café');
  await page.locator('#bf-cancel').click();
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="estimate"]').click();
  await expect(page.locator('#bform .docf-head')).toContainText('From Example Studio · Prepared for Corner Café');
});
test('a studio with no name yet still reads as a sentence', async ({ page }) => {
  await sales(page, RECORD, '');
  await page.locator('#act-invoice').click();
  await expect(page.locator('#bform .docf-head')).toContainText('From your studio · Billed to Corner Café');
});

test('the Note of a cost and the private note of a payment look like the boxes beside them @layout', async ({ page }) => {
  await sales(page, RECORD);
  await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="cost"]').click();
  await page.locator('#co-cancel').focus();   // no box has the keyboard's ring
  expect(await look(page.locator('#co-note'))).toEqual(await look(page.locator('#co-label')));
  expect(await caption(page.locator('#co-note'))).toEqual(await caption(page.locator('#co-label')));
  await page.locator('#co-cancel').click();
  await row(page, PLAIN).locator('[data-pay-inv]').click();
  await page.locator('#pf-cancel').focus();
  expect(await look(page.locator('#pf-private'))).toEqual(await look(page.locator('#pf-note')));
});

test('Change opens with the note somebody typed, and with nothing when nobody did, on all three pages', async ({ page }) => {
  await sales(page, RECORD);
  for (const [id, note] of [[PLAIN, ''], [NOTED, THANKS]]) {
    await row(page, id).locator('[data-edit-inv]').click();
    await expect(page.locator('#ef-note')).toHaveValue(note);
    await page.locator('#ef-cancel').click();
  }
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  const change = page.locator('#detailInner [data-edit-inv]'), form = page.locator('#invEdit');
  await expect(change).toHaveCount(2);
  const seen: string[] = [];
  for (const i of [0, 1]) { await change.nth(i).click(); seen.push(await form.getByLabel(/^Note/).inputValue()); await form.getByRole('button', { name: 'Cancel' }).click(); }
  expect(seen.sort()).toEqual(['', THANKS]);
  await page.goto('/invoices.html');
  for (const [n, note] of [['#0013', ''], ['#0014', THANKS]]) {
    await page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true').click();
    await page.getByRole('menuitem', { name: 'Change it' }).click();
    await expect(page.locator('#editNote')).toHaveValue(note);
    await page.keyboard.press('Escape');
    await expect(page.locator('#editNote')).toBeHidden();
  }
});

// The server keeps 1,000 letters of a note, so every box takes as many, and no more than that: none is cut without a word.
const FORMS: Array<[string, (page: Page) => Promise<Locator>]> = [
  ['a new invoice', async (page) => { await sales(page, RECORD); await page.locator('#act-invoice').click(); return page.locator('#bf-note'); }],
  ['Change on their record', async (page) => { await sales(page, RECORD); await row(page, NOTED).locator('[data-edit-inv]').click(); return page.locator('#ef-note'); }],
  ['Change on the deal', async (page) => { await sales(page, `/pipeline.html?deal=${DEAL}&dtab=billing`); await page.locator('#detailInner [data-edit-inv]').first().click(); return page.locator('#invEdit').getByLabel(/^Note/); }],
  ['Change on Invoices', async (page) => { await sales(page, '/invoices.html'); await page.getByRole('button', { name: 'More for invoice #0014' }).locator('visible=true').click(); await page.getByRole('menuitem', { name: 'Change it' }).click(); return page.locator('#editNote'); }],
];
for (const [name, open] of FORMS) test(`a note of 1,000 letters fits, and no more goes in: ${name}`, async ({ page }) => {
  const box = await open(page), long = 'A long note. '.repeat(90);
  await box.fill(''); await page.keyboard.insertText(long);
  await expect(box).toHaveValue(long.slice(0, 1000));
});
