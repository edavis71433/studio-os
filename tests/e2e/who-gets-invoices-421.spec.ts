import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// After a site changes hands the customer's record asks who gets the invoices, and who left (sales item 421).
// The rules are the server's (tests/presence/who_gets_invoices_421_test.mjs); this is the card. All made up.
const CID = 'cccccccc-4210-4421-8421-cccccccccccc', OLGA = 'aaaaaaaa-4210-4421-8421-000000000001', ANN = 'aaaaaaaa-4210-4421-8421-000000000002';
const T = 'eeeeeeee-4210-4421-8421-000000000001';
const OWNER = { transfer_id: T, owner: { name: 'Nina Park', email: 'nina@oak.example' }, since: '2026-12-11T18:00:00Z' };
const BILLS = [{ id: OLGA, name: 'Olga Reyes', email: 'olga@example.com', jobs: [{ id: 'j1', title: 'Website' }, { id: 'j2', title: 'Website care' }], card: true, ask: true }];
const LISTED = [{ id: OLGA, name: 'Olga Reyes', email: 'olga@example.com' }, { id: ANN, name: 'Ann Lee', email: '' }];

async function open(page: Page, first: unknown, answer: (b: Record<string, unknown>) => { status?: number; body: unknown; next?: unknown }) {
  const sent: Record<string, unknown>[] = []; let now = first, loads = 0;
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/new-owner.js') loads++; });
  await installApp(page, { api: {
    '/crm/record': { data: { identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null, person_id: null }, header: { name: 'Oak Bakery', person: '', company: 'Oak Bakery', email: 'nina@oak.example', phone: '', status: 'customer' }, highlights: {}, sections: { overview: false } } },
    '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } },
    [`/sales/customers/${CID}`]: () => ({ data: { client_id: CID, business_name: 'Oak Bakery', person: null, people: [], open_deals: [], website: { state: 'none' }, portal: { state: 'none', email: '' }, offers: {}, ...(now ? { new_owner: now } : {}) } }),
  } as never });
  await page.route(new RegExp(`/sales/customers/${CID}/owner`), async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const b = r.request().postDataJSON(); sent.push(b); const a = answer(b);
    if (!a.status) now = a.next ?? null;
    await r.fulfill({ status: a.status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(a.body) });
  });
  await pinClock(page, '2026-12-13T18:00:00Z');
  await page.goto('/crm.html?client_id=' + CID);
  return { sent, card: page.locator('#newowner'), loads: () => loads };
}

test.describe('421: who gets the invoices after a site changes hands', () => {
  test('it names the jobs and the address, and one press sends them to the new owner', async ({ page }) => {
    const words = 'Invoices for Website and Website care go to Nina Park, nina@oak.example from now on.';
    const { sent, card } = await open(page, { ...OWNER, bills: BILLS, people: [] }, () => ({ body: { data: { message: words, new_owner: null } } }));
    await expect(card.getByRole('heading')).toHaveText('Who gets the invoices now?');
    await expect(card).toContainText('Nina Park, nina@oak.example, took over the website on Dec 11. No invoice has moved to them yet.');
    await expect(card).toContainText('Invoices for Website and Website care go to Olga Reyes, olga@example.com.');
    await expect(card).toContainText('Their monthly plan stays on the card it’s paid with now, whichever you pick.');
    await card.getByRole('button', { name: 'Send them to Nina Park' }).click();
    await expect(page.getByText(words)).toBeVisible();
    await expect(card).toBeEmpty();
    expect(sent).toEqual([{ payer: OLGA, bills: 'new' }]);
  });

  test('Keep says so, and a press that fails leaves the question there with why', async ({ page }) => {
    let fail = true;
    const { sent, card } = await open(page, { ...OWNER, bills: BILLS, people: [] }, () => fail ? { status: 502, body: { error: 'write_failed', message: 'That didn’t save just now. Please try again.' } } : { body: { data: { message: 'Saved.', new_owner: null } } });
    await card.getByRole('button', { name: 'Keep Olga Reyes' }).click();
    await expect(card.getByRole('alert')).toHaveText('That didn’t save just now. Please try again.');
    await expect(card.getByRole('button', { name: 'Keep Olga Reyes' })).toBeEnabled();
    fail = false;
    await card.getByRole('button', { name: 'Keep Olga Reyes' }).click();
    await expect(card).toBeEmpty();
    expect(sent).toEqual([{ payer: OLGA, bills: 'keep' }, { payer: OLGA, bills: 'keep' }]);
  });

  test('when nobody could tell who left, it lists them; the invoices are asked about once she is off', async ({ page }) => {
    const { sent, card } = await open(page, { ...OWNER, bills: [], people: LISTED }, (b) => ({ next: b.left ? { ...OWNER, bills: BILLS, people: [] } : null, body: { data: { message: 'Olga Reyes is off this customer.', new_owner: { ...OWNER, bills: BILLS, people: [] } } } }));
    await expect(card.getByRole('heading')).toHaveText('Who left with the old owner?');
    await card.getByRole('button', { name: 'Take them off' }).click();
    await expect(card.getByRole('alert')).toHaveText('Tick who left, or press Nobody left.');
    expect(sent).toEqual([]);
    await card.getByLabel('Olga Reyes, olga@example.com').check();
    await card.getByRole('button', { name: 'Take them off' }).click();
    await expect(card.getByRole('heading')).toHaveText('Who gets the invoices now?');
    await expect(card.getByRole('heading')).toBeFocused();
    expect(sent).toEqual([{ left: [OLGA] }]);
  });

  test('a customer with nothing to say never loads the card', async ({ page }) => {
    const { card, loads } = await open(page, null, () => ({ body: {} }));
    await expect(page.locator('#custsteps .cs-card').first()).toBeVisible();
    await expect(card).toBeEmpty();
    expect(loads()).toBe(0);
  });

  test('it couldn’t be checked: it says that, with no button to press @layout', async ({ page }) => {
    const { card } = await open(page, { ...OWNER, owner: { name: 'Nina Park', email: 'nina@oak.example' }, bills: [], people: [], unread: true }, () => ({ body: {} }));
    await expect(card.getByRole('heading')).toHaveText('We couldn’t check who gets the invoices');
    await expect(card.getByRole('button')).toHaveCount(0);
  });
});
