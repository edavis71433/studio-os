import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 398: two open deposit requests can both be paid. The question names every open one, never says one closes
// the other, and offers Replace it. What the server does with that is tests/presence/invoice_replace_398_test.mjs.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc', DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const row = { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const ivy = { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' };
const one = { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', title: 'Deposit', amount_cents: 5000, purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example/1', due_date: '2099-12-01', created_at: '2026-11-01T12:00:00Z' };
const two = { ...one, id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaa2', amount_cents: 7500 };
const api = () => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: ivy.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, billing: true, delivery: false, client: true }, related_deals: [], timeline: [], stage_info: null } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: ivy, proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, deposit_next: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...ivy, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: ivy, custom_fields: [], deals: [] } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
});
type Answer = { status: number; body: Record<string, unknown> };
const asked = (list: Array<Record<string, unknown>>): Answer => ({ status: 409, body: { error: 'amount_mismatch', open_invoice: list[0], open_invoices: list, newest_id: list[0].id, amount_cents: 11333, message: 'There is an open one. If you send another, both can be paid.' } });
const check: Answer = { status: 409, body: { error: 'replace_check', amount_cents: 11333, newest_id: one.id, message: 'The deposit request for $50.00 is voided and its link stops working, and a new one for $113.33 is sent.' } };
const sent = (live = false): Answer => ({ status: 201, body: { data: { ...one, id: 'n' }, url: 'https://pay.example/n', emailed: true, amount_cents: 11333, replaced: { id: one.id, amount_cents: 5000, link_live: live } } });
async function route(page: Page, answers: Answer[]) {
  const posted: Array<Record<string, unknown>> = [];
  await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/invoice`, (r) => { const a = answers[Math.min(posted.length, answers.length - 1)]; posted.push(r.request().postDataJSON()); return r.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }); });
  return posted;
}
const PAGES = [
  { name: 'the customer record', url: `/crm.html?client=${CLIENT}&tab=billing`, host: '#bform', another: '#bf-force', ask: async (page: Page) => { await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="deposit"]').click(); await page.locator('#bf-lines .dl-a').first().fill('113.33'); await page.locator('#bf-go').click(); } },
  { name: 'the deal', url: `/pipeline.html?deal=${DEAL}&dtab=billing`, host: '#invForm', another: '#forceNew', ask: async (page: Page) => { await page.locator('#sendDeposit').click(); await page.locator('#mf-amount').fill('113.33'); await page.locator('#invForm').getByRole('button', { name: 'Request deposit' }).click(); } },
];
const dialog = (page: Page) => page.getByRole('dialog').filter({ hasText: 'Replace the open one?' });
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-01T20:00:00Z'); });
for (const p of PAGES) {
  test(`${p.name}: Replace it says both numbers first, then sends the yes with the number shown @touch`, async ({ page }) => {
    await installApp(page, { api: api() });
    const posted = await route(page, [asked([one]), check, sent()]);
    await page.goto(p.url); await p.ask(page);
    const host = page.locator(p.host);
    await expect(host).toContainText('both can be paid'); await expect(host).not.toContainText('until one is paid');
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await host.getByRole('button', { name: 'Replace it' }).click();
    await expect(dialog(page)).toContainText('The deposit request for $50.00 is voided and its link stops working, and a new one for $113.33 is sent.');
    expect([posted.length, posted[1].replace_id, posted[1].newest_id, posted[1].expect_cents, posted[1].force]).toEqual([2, one.id, one.id, undefined, undefined]);
    await dialog(page).getByRole('button', { name: 'Replace it' }).click();
    await expect.poll(() => posted.length).toBe(3);
    expect([posted[2].replace_id, posted[2].expect_cents, posted[2].amount_cents]).toEqual([one.id, 11333, 11333]);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Deposit request sent' })).toBeVisible();
  });
  test(`${p.name}: Not now changes nothing, and the buttons work again`, async ({ page }) => {
    await installApp(page, { api: api() });
    const posted = await route(page, [asked([one]), check, asked([one])]);
    await page.goto(p.url); await p.ask(page);
    await page.locator(p.host).getByRole('button', { name: 'Replace it' }).click();
    await dialog(page).getByRole('button', { name: 'Not now' }).click();
    await expect(page.locator(p.another)).toBeEnabled();
    expect(posted.length).toBe(2);
    await page.locator(p.another).click();
    await expect.poll(() => posted.length).toBe(3);
    expect([posted[2].force, posted[2].replace_id, posted[2].expect_cents]).toEqual([true, undefined, 11333]);
  });
  test(`${p.name}: two open are both offered, and an old link that may still work is said`, async ({ page }) => {
    await installApp(page, { api: api() });
    const posted = await route(page, [asked([two, one]), check, sent(true)]);
    await page.goto(p.url); await p.ask(page);
    const host = page.locator(p.host);
    await expect(host.getByRole('button', { name: /^Resend the \$/ })).toHaveCount(2);
    await host.getByRole('button', { name: /^Replace the \$50(\.00)? one$/ }).click();
    await dialog(page).getByRole('button', { name: 'Replace it' }).click();
    await expect.poll(() => posted.length).toBe(3);
    expect(posted[2].replace_id).toBe(one.id);
    await expect(page.locator('.dds-toast').filter({ hasText: 'its payment link may still work' })).toBeVisible();
  });
  test(`${p.name}: each button names its invoice, none of several leans, and a repeating one has no Replace`, async ({ page }) => {
    await installApp(page, { api: api() });
    const named = (o: Record<string, unknown>, name: string, can_replace = true) => ({ ...o, name, can_replace });
    await route(page, [asked([named(two, 'invoice #0043, Extra page, $75.00'), named(one, 'invoice #0042, Logo, $50.00'), named({ ...one, id: 'm' }, 'invoice #0041, Website care, $150.00', false)])]);
    await page.goto(p.url); await p.ask(page);
    const host = page.locator(p.host), all = host.getByRole('button', { name: /^Replace/ });
    await expect(all).toHaveText(['Replace invoice #0043, Extra page, $75.00', 'Replace invoice #0042, Logo, $50.00']);
    const look = (l: ReturnType<Page['locator']>) => l.evaluate((x) => x.className + getComputedStyle(x).backgroundColor);
    for (const b of [all.first(), all.last()]) expect(await look(b)).toBe(await look(page.locator(p.another)));
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
  test(`${p.name}: someone who can’t void sees no Replace, and can still send another @touch`, async ({ page }) => {
    await installApp(page, { api: api() });
    const posted = await route(page, [asked([one]), sent()]);
    await page.goto(p.url); await p.ask(page);
    await expect(page.locator(p.host).getByRole('button', { name: 'Replace it' })).toBeVisible();
    await page.evaluate(() => document.documentElement.setAttribute('data-dds-lacks', 'owner delete'));   // what shell.js sets for a Staff seat
    await expect(page.locator(p.host).getByRole('button', { name: 'Replace it' })).toBeHidden();
    await page.locator(p.another).click();
    await expect.poll(() => posted.length).toBe(2);
    expect([posted[1].force, posted[1].replace_id]).toEqual([true, undefined]);
  });
}
