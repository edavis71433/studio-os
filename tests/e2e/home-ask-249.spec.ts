import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 249 (Dec 2026): "Have a question?" on Home knew only the website, so "Who owes me?"
// got "I don't have anything measured on that yet". A money or sales question is now answered on
// Home from the reads Home, Documents and Invoices already make, each row a link to that row, and
// it only reads: no save of any kind, and no website helper. Anything else asks the website's
// helper as before. The rules and words are tests/presence/home_ask_249_test.mjs; here the page.

const NOW = '2026-12-12T20:00:00Z';
const D1 = 'dddddddd-0000-4000-8000-000000000001', D2 = 'dddddddd-0000-4000-8000-000000000002';
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const RECV = { data: {
  items: [
    { id: 'i1', number: 51, title: 'Website build', amount_cents: 65000, due_date: '2026-12-20', state: 'upcoming', overdue: false, deal_id: D1, deal: 'Juniper website', customer: 'Juniper Floral Co.', client_id: 'c1', customer_site_id: 's1' },
    { id: 'i2', number: 48, title: 'Logo', amount_cents: 30000, due_date: '2026-12-02', state: 'overdue', overdue: true, deal_id: D2, deal: 'Harbor logo', customer: null, client_id: null, customer_site_id: null },
  ],
  paid: [], total_cents: 95000, overdue_cents: 30000, processing_cents: 0,
} };
const DOCS = { data: { partial: false, items: [
  { kind: 'proposal', id: 'pr1', deal_id: D1, deal_title: 'Juniper website', title: 'Proposal', business: 'Juniper Floral Co.', person: 'Ivy Chen', amount_cents: 320000, state: 'opened', sent_at: '2026-12-01T17:00:00Z', opened_at: '2026-12-02T17:00:00Z' },
] } };
const HOME = {
  '/portal/context': STUDIO_CTX,
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: 'All quiet.', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
  '/agency/portfolio': { data: [], counts: { customers: 2, sites: 0 } },
  '/agency/kits': { data: [] },
  '/studio/customers': { data: [{ client_id: 'c1', name: 'Juniper Floral Co.', email: 'ivy@juniper.example', customer_site_id: 's1' }, { client_id: 'c2', name: 'Bakery', email: '', customer_site_id: null }] },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 320000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 95000, count: 2, overdue_count: 1 } } },
  '/sales/deals': { data: [{ id: D1, title: 'Juniper website', stage: 'proposal', expected_value_cents: 320000, next_step: '', next_step_at: null, updated_at: '2026-12-01T00:00:00Z' }] },
  '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
  '/sales/receivables': RECV,
  '/sales/documents': DOCS,
  'POST /concierge/ask': { data: { answer: 'Add your holiday hours first.', source_labels: ['Your website'] } },
};

/** From the moment the page is ready: every save of any kind, and every read of the money and sales
 *  routes or the website helper (the shell's own reads of the bell and the menu don't count). */
function watch(page: Page) {
  const seen: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url()); if (!u.pathname.includes('/functions/v1/presence/')) return;
    const path = u.pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (r.method() !== 'GET' || /^\/(sales|studio|concierge|crm)\//.test(path)) seen.push(`${r.method()} ${path}`);
  });
  return seen;
}
async function ask(page: Page, q: string) {
  const sec = page.locator('#askSec');
  await sec.getByLabel('What do you need to do?').fill(q);   // round ten: the box at the top of Home asks it (Figma 1:2)
  await sec.getByRole('button', { name: 'Go' }).click();
  await expect(page.locator('#askBtn')).toHaveText('Go');   // it has answered
}

test.describe('Home answers money and sales questions (sales item 249)', () => {
  test('"Who owes me?" lists who, how much and how late, each a link to its row; nothing is saved and the website helper isn\'t asked', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: HOME });
    await page.goto('/agency.html');
    await expect(page.locator('#askSec')).toBeVisible();
    await expect(page.locator('#askSec').getByLabel('What do you need to do?')).toHaveAttribute('placeholder', (page.viewportSize()?.width || 0) < 761 ? 'What do you need to do?' : 'Type anything, like “who owes me?”');
    await page.waitForLoadState('networkidle');
    const seen = watch(page);
    await ask(page, 'Who owes me?');
    const box = page.locator('#askAns');
    await expect(box).toContainText('2 invoices are waiting on payment, $950 in all. $300 of it is overdue.');
    const rows = box.locator('.ha-rows a');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Harbor logo');
    await expect(rows.nth(0)).toContainText('#0048 · $300 · 10 days late');
    await expect(rows.nth(0)).toHaveAttribute('href', `/pipeline.html?deal=${D2}&dtab=billing`);
    await expect(rows.nth(1)).toContainText('Juniper Floral Co.');
    await expect(rows.nth(1)).toHaveAttribute('href', `/pipeline.html?deal=${D1}&dtab=billing`);
    await expect(box.locator('.ha-more a')).toHaveText('Open Invoices →');
    await expect(box.locator('.srcs .src')).toHaveText(['Who owes you']);
    expect(seen).toEqual(['GET /sales/receivables']);   // one read, Home's own, and no save
    // the row opens that invoice's deal, on its Billing tab
    await rows.nth(0).click();
    await expect(page).toHaveURL(new RegExp(`/pipeline\\.html\\?deal=${D2}&dtab=billing$`));
  });

  test('proposals still out and how many customers, from Documents\' and Customers\' own reads; other questions still ask the website helper', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: HOME });
    await page.goto('/agency.html');
    await expect(page.locator('#askSec')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const seen = watch(page);
    await ask(page, 'Which proposals are still out?');
    const box = page.locator('#askAns');
    await expect(box).toContainText('1 proposal is out with clients, worth $3,200. It has been opened.');
    await expect(box.locator('.ha-rows a')).toHaveText(['Juniper websiteProposal · Juniper Floral Co. · $3,200 · sent 11 days ago, opened']);
    await expect(box.locator('.ha-more a')).toHaveAttribute('href', '/documents.html');
    // a long line under a row wraps below its name on a phone: the name keeps its room and nothing runs off the edge
    const fit = await box.locator('.ha-rows a').first().evaluate((a) => ({ name: (a.firstElementChild as HTMLElement).getBoundingClientRect().width, over: a.scrollWidth - a.clientWidth }));
    expect(fit.name).toBeGreaterThan(80);
    expect(fit.over).toBeLessThanOrEqual(1);
    await ask(page, 'How many customers do I have?');
    await expect(box).toContainText('You have 2 customers.');
    await expect(box.locator('.ha-rows a').first()).toHaveAttribute('href', '/crm.html?client_id=c2');
    await expect(box.locator('.ha-rows a').last()).toHaveAttribute('href', '/crm.html?client=s1');
    expect(seen).toEqual(['GET /sales/documents']);   // the customers were already on Home
    await ask(page, 'what should I do first?');
    await expect(box).toContainText('Add your holiday hours first.');
    expect(seen).toEqual(['GET /sales/documents', 'POST /concierge/ask']);
  });

  test('a team member whose role doesn\'t read money is told so, and shown nothing', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: HOME });
    await page.route('**/functions/v1/presence/sales/receivables**', (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden', message: 'Not for this role.' }) }));
    await page.goto('/agency.html');
    await expect(page.locator('#askSec')).toBeVisible();
    await ask(page, 'Who owes me?');
    const box = page.locator('#askAns');
    await expect(box).toHaveText('Your role here doesn’t include who owes you, so I can’t answer that. The studio’s owner can.');
    await expect(box.locator('a')).toHaveCount(0);
  });
});
