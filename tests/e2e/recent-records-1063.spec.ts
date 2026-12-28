import { test, expect } from '@playwright/test';
import { installApp, settled } from './helpers/app';

// Builder item 1063 (Dec 27 2026): "Recent records" gave one customer a place for every way in to them, all under one name,
// and kept a name after its record was gone. The list's rules and the read that says which are gone are in
// tests/presence/recent_records_1063_test.mjs; this looks at the two places it is drawn. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const ID = (n: number) => `10630000-0000-4000-8000-00000000000${n}`;
const CLIENT = ID(1), PERSON = ID(2), DEAL_1 = ID(3), DEAL_2 = ID(4), PROJECT = ID(5), IMPORTED = ID(6);
const CTX = { data: { user: { email: 'jo@studio.test', name: 'Jo Lee' }, role_label: 'Owner', role: 'business_owner', active_site_id: ID(9), capabilities: { view: true }, landing: '/today.html', attention_count: 0, support_url: '/help.html',
  nav: [{ key: 'today', label: 'Home', items: [{ key: 'today', label: 'Home', href: '/today.html' }] }, { key: 'customers', label: 'Customers', items: [{ key: 'pipeline', label: 'Pipeline', href: '/pipeline.html' }, { key: 'contacts', label: 'Contacts', href: '/contacts.html' }] }] } };
const kept = (list: unknown[]) => `localStorage.setItem('dds-recent-records', ${JSON.stringify(JSON.stringify(list))})`;
const HARBOR = { label: 'Harbor Bakery', href: `/crm.html?client_id=${CLIENT}`, at: 2, who: `client_id:${CLIENT}` };
const NOTE = { label: 'Dana Reed', href: `/crm.html?contact=${IMPORTED}`, at: 1, who: `contact:${IMPORTED}` };

test('1063: on Home a name goes with its record, and the card goes with the last one', async ({ page }) => {
  let gone = [NOTE.who];
  await installApp(page, { api: { '/portal/context': CTX, '/crm/recent': () => ({ data: { gone } }) } as never });
  await page.goto('/help.html');
  await page.evaluate(kept([HARBOR, NOTE]));
  await page.goto('/today.html');
  const card = page.locator('#rail-recents');
  await expect(card.locator('a')).toHaveText(['Harbor Bakery']);
  expect(await page.evaluate(() => localStorage.getItem('dds-recent-records'))).not.toContain('Dana Reed');
  gone = [HARBOR.who];
  await page.reload();
  await expect(page.locator('.feedcard')).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('#col-rail .rcard')].length === 0 ? (document.getElementById('col-rail') as HTMLElement).hidden : true)).toBe(true);   // no empty column left behind
});

test('1063: a customer opened from two deals and a project is one row under Customers', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'the Customers menu opens beside a computer’s and a tablet’s menu');
  const record = (deal: string) => ({ data: { header: { name: 'Harbor Bakery', status: 'customer' }, sections: { details: true }, identity: { client_id: CLIENT, contact_id: PERSON, deal_id: deal, project_id: PROJECT, customer_site_id: null }, canonical: { key: 'deal', value: deal } } });
  let deal = DEAL_1;
  await installApp(page, { api: { '/portal/context': CTX, '/crm/record': () => record(deal), '/crm/recent': { data: { gone: [] } } } as never });
  const inList = () => page.evaluate(() => (JSON.parse(localStorage.getItem('dds-recent-records') || '[]') as { label: string; href: string }[]).map((r) => r.href));
  for (const [at, d] of [[`deal=${DEAL_1}`, DEAL_1], [`deal=${DEAL_2}`, DEAL_2], [`project=${PROJECT}`, DEAL_1]] as const) {
    deal = d;
    await page.goto('/crm.html?' + at);
    await expect(page.locator('#pagehead')).toHaveText('Harbor Bakery');
    await expect.poll(inList).toEqual(['/crm.html?' + at]);
  }
  await page.goto('/today.html');
  await expect(page.locator('#rail-recents a')).toHaveText(['Harbor Bakery']);
  await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
  await expect(page.locator('.dds-nav .menu a.rec')).toHaveText(['Harbor Bakery']);
});

test('1063: the Customers menu drops a name whose record is gone, and its heading with the last', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'the Customers menu opens beside a computer’s and a tablet’s menu');
  await installApp(page, { api: { '/portal/context': CTX, '/crm/recent': { data: { gone: [NOTE.who] } } } as never });
  await page.goto('/help.html');
  await page.evaluate(kept([NOTE]));
  await page.locator('.dds-nav .sec > button[data-sec="customers"]').click();
  const menu = page.locator('.dds-nav .sec:has(button[data-sec="customers"]) .menu');
  await expect(menu).toContainText('Quick actions');
  await expect(menu.locator('a.rec')).toHaveCount(0);
  await expect(menu).not.toContainText('Recent');
});
