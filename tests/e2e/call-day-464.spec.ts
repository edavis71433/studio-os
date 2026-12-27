import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 464 (seen live Dec 27 2026): a call logged just after midnight on a page opened before it was saved under
// yesterday, because "When" is filled in with the day the form was drawn. A day nobody changed means now; one picked by
// hand is kept. The three places a call is logged: a record, a deal, and Log a call under New. Made-up names.
test.use({ timezoneId: 'America/Los_Angeles' });
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const BEFORE = '2026-11-10T07:40:00Z', AFTER = '2026-11-10T08:02:00Z';   // 11:40 pm on Nov 9, 12:02 am on Nov 10
const CID = 'cccccccc-0464-4464-8464-cccccccccccc', DEAL = 'dddddddd-0464-4464-8464-dddddddddddd';
type Row = Record<string, unknown>;
const dealRow = { id: DEAL, title: 'Harbor Bakery site', stage: 'proposal', source: 'manual', expected_value_cents: 100000, expected_close: null, contact_id: CID, converted_client_id: null, updated_at: '2026-11-01T00:00:00Z', next_step: '', next_step_at: null, last_contacted_at: null, agreement_signed: false };
const PERSON = { id: CID, name: 'Ivy Moss', email: 'ivy@harbor.example', phone: '', company: 'Harbor Bakery', notes: '', updated_at: '2026-11-01T00:00:00Z' };

// a studio's own menu: New is there only for one
const CTX = { data: { user: { email: 'jo@studio.test', name: 'Jo Lee' }, role_label: 'Agency owner', role: 'agency_admin', active_site_id: 'aaaaaaaa-0464-4464-8464-aaaaaaaaaaaa', is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  nav: [{ key: 'today', label: 'Home', items: [{ key: 'today', label: 'Home', href: '/today.html' }] }, { key: 'customers', label: 'Customers', items: [{ key: 'pipeline', label: 'Pipeline', href: '/pipeline.html' }, { key: 'contacts', label: 'Contacts', href: '/contacts.html' }] }],
  landing: '/today.html', attention_count: 0, support_url: '/help.html', capabilities: { view: true, edit_draft: true, publish: true } } };
async function open(page: Page, url: string) {
  await pinClock(page, BEFORE);
  const sent: Row[] = [];
  await installApp(page, { api: {
    '/portal/context': CTX,
    '/crm/record': { data: { identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null }, header: { name: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'lead' }, highlights: {}, sections: { overview: false, messages: false, deal: false, delivery: false, details: true }, default_tab: 'details', canonical: { key: 'contact', value: CID }, related_projects: [], related_deals: [] } },
    '/crm/activity': { data: { items: [], upcoming: [] } }, '/sales/stages': { data: { labels: {}, chances: {} } },
    '/sales/deals': { data: [dealRow] }, '/sales/contacts': { data: [PERSON] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
    [`/sales/deals/${DEAL}`]: { data: { deal: { ...dealRow, notes: '', retainer: null }, contact: PERSON, proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 100000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: {} } }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
  } as never });
  await page.route(/\/functions\/v1\/presence\/sales\/(people|deals\/[0-9a-f-]+)\/activity$/, (r) => { sent.push(r.request().postDataJSON() as Row); return r.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { item: { id: 'ev-1' }, last_contacted_at: AFTER } }) }); });
  await page.goto(url);
  return sent;
}
const midnight = (page: Page) => pinClock(page, AFTER);

test('464: a record left open overnight: the first call is today’s, and the box says so once you write', async ({ page }) => {
  const sent = await open(page, `/crm.html?contact=${CID}&tab=activity`);
  await page.locator('#composer [data-ct="logcall"]').click();
  await expect(page.locator('#logDate')).toHaveValue('2026-11-09');
  await midnight(page);
  await page.locator('#logBody').focus();
  await expect(page.locator('#logDate')).toHaveValue('2026-11-10');
  await expect(page.locator('#logDate')).toHaveAttribute('max', '2026-11-10');
  await page.locator('#logBody').fill('Rang about the menu');
  await page.locator('#logGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ kind: 'call', body: 'Rang about the menu' });
  expect(sent[0].occurred_at).toBeUndefined();
});

test('464: with no word written either, one press after midnight is today’s', async ({ page }) => {
  const sent = await open(page, `/crm.html?contact=${CID}&tab=activity`);
  await page.locator('#composer [data-ct="logcall"]').click();
  await expect(page.locator('#logDate')).toHaveValue('2026-11-09');
  await midnight(page);
  await page.evaluate(() => (document.getElementById('logGo') as HTMLButtonElement).click());   // no focus moves: only the press can ask the clock
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].occurred_at).toBeUndefined();
});

test('464: a day picked by hand is kept, over midnight and over a change of tab', async ({ page }) => {
  const sent = await open(page, `/crm.html?contact=${CID}&tab=activity`);
  await page.locator('#composer [data-ct="logcall"]').click();
  await page.locator('#logDate').fill('2026-11-06');   // Chrome focuses the box again as its day is set: that once put today back
  await expect(page.locator('#logDate')).toHaveValue('2026-11-06');
  await page.locator('#composer [data-ct="task"]').click();
  await page.locator('#composer [data-ct="logcall"]').click();
  await midnight(page);
  await page.locator('#logBody').fill('Rang on Friday');
  await expect(page.locator('#logDate')).toHaveValue('2026-11-06');
  await page.locator('#logGo').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].occurred_at).toBe('2026-11-06T20:00:00.000Z');   // that day at noon in Los Angeles
});

test('464: the deal’s own box: today after midnight, and a picked day kept', async ({ page }) => {
  const sent = await open(page, `/pipeline.html?deal=${DEAL}`);
  await page.locator('#detailInner .tabs [data-dtab="activity"]').click();
  await expect(page.locator('#qlDate')).toHaveValue('2026-11-09');
  await midnight(page);
  await page.locator('#qlBody').focus();
  await expect(page.locator('#qlDate')).toHaveValue('2026-11-10');
  await page.locator('#qlSave').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].occurred_at).toBeUndefined();
  await expect(page.locator('#qlSave')).toBeEnabled();
  await expect(page.locator('#qlDate')).toHaveValue('2026-11-10');
  await page.locator('#qlDate').fill('2026-11-05');
  await page.locator('#qlSave').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].occurred_at).toBe('2026-11-05T20:00:00.000Z');
});

test('464: Log a call under New, opened before midnight and saved after it', async ({ page }) => {
  const sent = await open(page, '/pipeline.html');
  const phone = (page.viewportSize()?.width || 0) < 761;
  await page.locator(phone ? '#dds-mbar-create' : '#dds-create').click();
  const dlg = page.locator('dialog#dds-cr');
  await dlg.locator('.cr-item', { hasText: 'Log a call' }).click();
  await dlg.locator('#cr-who').fill('harbor');
  await dlg.locator('#cr-who').press('Enter');
  await expect(dlg.locator('#cr-picked')).toContainText('Harbor Bakery');
  await expect(dlg.locator('#cr-when')).toHaveValue('2026-11-09');
  await midnight(page);
  await dlg.locator('.cr-go').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].occurred_at).toBeUndefined();
});
