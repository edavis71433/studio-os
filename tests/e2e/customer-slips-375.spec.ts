import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Ten small slips with customers (sales item 375, Dec 21 2026), the pages' part. The server's part is in
// tests/presence/customer_slips_375_test.mjs; the Inbox after Resolve is in inbox.spec.ts
// and Create's proposal in create.spec.ts. Every name is made up.
type Body = Record<string, unknown>;
const CID = 'cccccccc-3750-4375-8375-cccccccccccc', BC = 'bbbbbbbb-3750-4375-8375-bbbbbbbbbbbb';
const P1 = 'aaaaaaaa-3750-4375-8375-000000000001', P2 = 'aaaaaaaa-3750-4375-8375-000000000002';

test.describe('375: small slips with customers', () => {
  test('Add a customer says only what is ticked happens, with a tick already on', async ({ page }) => {
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await pinClock(page, '2026-12-13T18:00:00Z');
    await page.goto('/customers.html');
    await page.locator('#addCust').click();
    await expect(page.locator('#custDlg .cu-lead').first()).toContainText('Only what’s ticked below is made or sent.');
  });

  test('To-dos: a customer is offered once when a second person has the business’s name', async ({ page }) => {
    await installApp(page, { api: {
      '/sales/tasks': { data: { items: [], done: [], now: 0 } }, '/sales/deals': { data: [] },
      '/studio/customers': { data: [{ client_id: CID, name: 'Harbor Bakery', email: 'ivy@harbor.example' }] },
      '/sales/contacts': { data: [{ id: P2, name: 'Harbor Bakery', email: 'orders@harbor.example', client_id: null }, { id: P1, name: 'Ivy Moss', email: 'ivy@harbor.example', client_id: CID }] },
    } as never });
    await pinClock(page, '2026-12-13T18:00:00Z');
    await page.goto('/todos.html');
    await page.locator('#addWho').focus();
    const offered = page.locator('#whoList option');
    await expect(offered).toHaveCount(1);
    expect(await offered.evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value))).toEqual(['Harbor Bakery']);
  });

  const updates = async (page: Page) => {
    const gone: string[] = [];
    const row = { id: BC, subject: 'Holiday hours', audience: 'list:old-list', status: 'draft', created_at: '2026-11-20T10:00:00Z' };
    await installApp(page, { api: {
      '/broadcasts': () => ({ data: { broadcasts: gone.length ? [] : [row] } }), '/broadcasts/segments': { data: { segments: [{ key: 'contacts', label: 'All contacts', count: 3 }] } },
      [`GET /broadcasts/${BC}`]: { data: { broadcast: { ...row, body: 'We are closed Friday.' }, audience_label: '', recipient_count: 0, suppressed_count: 0, preview_subject: '', preview_html: '' } },
      [`DELETE /broadcasts/${BC}`]: () => { gone.push(BC); return { data: { ok: true } }; },
    } as never });
    await pinClock(page, '2026-12-13T18:00:00Z');
    await page.goto('/broadcasts.html');
    return gone;
  };
  test('a saved update whose list was removed says so', async ({ page }) => {
    await updates(page);
    await page.getByRole('button', { name: 'Edit draft' }).click();
    await expect(page.locator('#whoNeed')).toHaveText('The list this was for isn’t here any more. Pick who gets it.');
    await page.locator('[data-seg="contacts"]').click();
    await expect(page.locator('#whoNeed')).toHaveCount(0);
  });
  test('a saved update can be deleted, after a question, and leaves the composer empty', async ({ page }) => {
    const gone = await updates(page);
    await page.getByRole('button', { name: 'Edit draft' }).click();
    await expect(page.locator('#subj')).toHaveValue('Holiday hours');
    await page.getByRole('button', { name: 'Delete the draft “Holiday hours”' }).click();
    const ask = page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({ hasText: 'Delete this saved update?' });
    await expect(ask).toContainText('“Holiday hours” goes from your saved updates. It can’t be brought back.');
    expect(gone).toEqual([]);
    await ask.getByRole('button', { name: 'Delete it' }).click();
    await expect(page.getByRole('button', { name: 'Edit draft' })).toHaveCount(0);
    await expect(page.locator('#subj')).toHaveValue('');
    expect(gone).toEqual([BC]);
  });

  test('a customer’s page adds a person, and their Good to know box appears', async ({ page }) => {
    const sent: Body[] = [];
    const person = (id: string, name: string) => ({ id, name, email: '', good_to_know: '' });
    await installApp(page, { api: {
      '/crm/record': { data: { identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null, person_id: P1 }, header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'customer' }, highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'client_id', value: CID }, related_projects: [], related_deals: [] } },
      '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } },
      [`/sales/customers/${CID}`]: () => ({ data: { client_id: CID, business_name: 'Harbor Bakery', person: { name: 'Ivy Moss', email: 'ivy@harbor.example', company: '' }, people: [person(P1, 'Ivy Moss'), ...(sent.length ? [person(P2, 'Sam Lee')] : [])], open_deals: [], website: { state: 'none' }, portal: { state: 'none', email: '' }, offers: {} } }),
      [`/sales/contacts/${P1}`]: { data: { contact: { id: P1, name: 'Ivy Moss', good_to_know: '' }, deals: [] } },
      [`POST /sales/customers/${CID}/people`]: (b: Body) => { sent.push(b); return { data: { id: P2, name: b.name, added: true } }; },
    } as never });
    await pinClock(page, '2026-12-13T18:00:00Z');
    await page.goto(`/crm.html?client_id=${CID}`);
    await expect(page.locator('section.gtk')).toHaveCount(1);
    await page.locator('#act-more').click();
    await page.locator('#act-person').click();
    const d = page.locator('#perDlg');
    await expect(d.getByLabel('Their name')).toBeFocused();
    await d.getByRole('button', { name: 'Add them' }).click();
    await expect(d.getByRole('alert')).toHaveText('Type their name.');
    await d.getByLabel('Their name').fill('Sam Lee');
    await d.getByLabel('Email (optional)').fill('sam@harbor.example');
    await d.getByRole('button', { name: 'Add them' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Good to know about Sam' })).toBeVisible();
    expect(sent).toEqual([{ name: 'Sam Lee', email: 'sam@harbor.example', phone: '' }]);
  });
});
