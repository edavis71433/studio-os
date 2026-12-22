import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 382: a note kept about a person (an import's Notes column, a phone enquiry's words) was found by Search and
// shown nowhere. And beside it: a deals import drops no company, can be undone, several deals can be deleted at once,
// and taking a contacts import back asks only about what happened. Made-up names.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd';
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const NOTE = 'Gate code is with the office.\nLikes mornings.';
const row = { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const ivy = { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: NOTE };
const api = () => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: ivy.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: ivy, proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, deposit_next: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...ivy, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: ivy, custom_fields: [], deals: [] } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 8000 } },
});

type Sent = { method: string; path: string; body: Record<string, unknown> | null };
async function spy(page: Page, answer: (s: Sent) => unknown = () => ({ data: {} })) {
  const sent: Sent[] = [];
  await page.route((u) => u.pathname.includes('/functions/v1/presence/sales/'), (r) => {
    const q = r.request(); if (q.method() === 'GET') return r.fallback();
    const one = { method: q.method(), path: new URL(q.url()).pathname.split('/presence')[1], body: q.postData() ? q.postDataJSON() : null }; sent.push(one);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer(one)) });
  });
  return sent;
}
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-10T20:00:00Z'); });

test('the record’s Details show the note, line by line, and Edit changes it', async ({ page }) => {
  await installApp(page, { api: api() });
  const sent = await spy(page);
  await page.goto(`/crm.html?contact=${CID}&tab=details`);
  const note = page.locator('.kv > div', { hasText: 'Gate code is with the office.' });
  await expect(note).toBeVisible();
  expect(await note.innerText()).toBe(NOTE);
  await page.locator('#editContact').click();
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue(NOTE);
  await page.locator('#ec-save').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).not.toHaveProperty('notes');   // not touched, not sent
  await page.locator('#editContact').click();
  await page.getByLabel('Notes', { exact: true }).fill('Likes afternoons.');
  await page.locator('#ec-save').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].body?.notes).toBe('Likes afternoons.');
});

test('Contacts’ Edit has the note too, and a record that couldn’t be read never offers or sends it', async ({ page }) => {
  await installApp(page, { api: api() });
  const sent = await spy(page);
  await page.goto('/contacts.html');
  await page.locator('[data-edit]:visible').first().click();
  await expect(page.locator('#e-notes')).toHaveValue(NOTE);
  await page.locator('#e-notes').fill('');
  await page.locator('#e-save').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body?.notes).toBe('');
  await page.route(`**/functions/v1/presence/sales/contacts/${CID}`, (r) => r.request().method() === 'GET' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : r.fallback());
  await page.locator('[data-edit]:visible').first().click();
  await expect(page.locator('#e-name')).toBeVisible();
  await expect(page.locator('#e-notes')).toBeHidden();
  await page.locator('#e-save').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].body).not.toHaveProperty('notes');
});

test('taking a contacts import back asks only about what happened', async ({ page }) => {
  await installApp(page, { api: api() });
  await page.goto('/contacts.html');
  const asks = (a: number, u: number) => page.evaluate(([x, y]) => (window as unknown as { undoAsks: (a: number, u: number) => string }).undoAsks(x, y), [a, u]);
  expect([await asks(3, 0), await asks(0, 2), await asks(1, 1)]).toEqual(['Take this import back? The 3 added go.', 'Take this import back? The 2 updated go back as they were.', 'Take this import back? The 1 added goes, and the 1 updated goes back as it was.']);
});

test('a deals import keeps a company with no person, once, and Undo takes back what it added', async ({ page }) => {
  await installApp(page, { api: { ...api(), '/sales/deals': { data: [] }, '/sales/summary': { data: { total: 0 } } } });
  let n = 0;
  const sent = await spy(page, (s) => s.method !== 'POST' ? { data: {} } : s.path === '/sales/contacts' && s.body?.email ? { data: { id: 'known' }, deduped: true } : { data: { id: s.path.slice(7) + ++n } });
  await page.goto('/pipeline.html');
  if (await page.locator('.dds-ph-dots').isVisible()) await page.locator('.dds-ph-dots').click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('#csvZone input[type=file]').setInputFiles({ name: 'deals.csv', mimeType: 'text/csv', buffer: Buffer.from('Deal,Company,Contact,Email\nNew sign,Harbor Bakery,,\nMenu,harbor bakery,,\nSite,Juniper,Ivy Chen,ivy@juniper.example\n') });
  await page.locator('#csvZone').getByRole('button', { name: 'Import 3' }).click();
  await expect(page.getByText('Wrong file? Undo takes these 3 deals back out.')).toBeVisible();
  const people = sent.filter((s) => s.path === '/sales/contacts').map((s) => s.body), deals = sent.filter((s) => s.path === '/sales/deals');
  expect(people).toHaveLength(2);
  expect(people).toContainEqual({ name: 'Harbor Bakery', company: 'Harbor Bakery' });
  const by = (t: string) => deals.find((d) => d.body?.title === t)?.body?.contact_id;
  expect(by('New sign')).toBeTruthy(); expect(by('Menu')).toBe(by('New sign')); expect(by('Site')).toBe('known');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Import taken back: 3 deals and the person added with them.')).toBeVisible();
  const gone = sent.filter((s) => s.method === 'DELETE').map((s) => s.path);
  expect(gone.filter((p) => p.startsWith('/sales/deals/'))).toHaveLength(3);
  expect(gone.filter((p) => p.startsWith('/sales/contacts/'))).toEqual([`/sales/contacts/${by('New sign')}`]);   // somebody already here stays
});

test('several deals are deleted at once: it asks, and Undo puts them back', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('dds-display:pipeline', 'table'); } catch { /* denied */ } });
  const two = [row, { ...row, id: 'dddddddd-4444-4444-8444-ddddddddddde', title: 'Second job' }].map((d) => ({ ...d, updated_at: '2026-11-29T12:00:00Z' }));
  await installApp(page, { api: { ...api(), '/sales/deals': { data: two } } });
  const sent = await spy(page);
  await page.goto('/pipeline.html');
  await page.locator('#pickAll').check();
  await page.locator('#bulkDel').click();
  await expect(page.getByText('Delete 2 deals? What’s still out with a client is withdrawn. You can bring them back from Recently deleted for 30 days.')).toBeVisible();
  expect(sent).toHaveLength(0);
  await page.getByRole('button', { name: 'Yes, delete them' }).click();
  await expect(page.getByText('2 deals deleted.')).toBeVisible();
  expect(sent.map((s) => s.method + ' ' + s.path).sort()).toEqual(two.map((d) => 'DELETE /sales/deals/' + d.id).sort());
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('2 deals put back.')).toBeVisible();
  expect(sent.slice(2).map((s) => s.path).sort()).toEqual(two.map((d) => `/sales/deals/${d.id}/restore`).sort());
});

test('a deal that can’t be deleted stays, and the message says why', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('dds-display:pipeline', 'table'); } catch { /* denied */ } });
  const two = [row, { ...row, id: 'dddddddd-4444-4444-8444-ddddddddddde', title: 'Second job' }].map((d) => ({ ...d, updated_at: '2026-11-29T12:00:00Z' }));
  await installApp(page, { api: { ...api(), '/sales/deals': { data: two } } });
  await spy(page);
  await page.route('**/functions/v1/presence/sales/deals/dddddddd-4444-4444-8444-ddddddddddde', (r) => r.request().method() === 'DELETE' ? r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'won_deal', message: 'This deal became a customer.' }) }) : r.fallback());
  await page.goto('/pipeline.html');
  await page.locator('#pickAll').check();
  await page.locator('#bulkDel').click();
  await page.getByRole('button', { name: 'Yes, delete them' }).click();
  await expect(page.getByText('1 deal deleted. 1 couldn’t be: This deal became a customer.')).toBeVisible();
});
