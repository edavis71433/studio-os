import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Round ten money (Dec 19 2026). The server's half is tests/presence/money_r10_test.mjs.
//   329  a proposal priced only by the month ($19.99 a month) read $0 on the client's page after the
//        accept ("Proposal accepted — $0 total") and on the record's Proposals list
// Every name is made up. The clock is pinned to Saturday Dec 19 2026.

test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-19T18:00:00Z'); });

const CARE = { label: 'Website care', cents: 1999, every: 'month' };
const CARE_PAGE = { v: 1, design: 'photo', cover: { eyebrow: '', title: 'Website care', sub: '', photo_id: '' },
  sections: [{ id: 's2', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] }],
  price: { lines: [], packages: [{ id: 'p1', name: 'Website care', blurb: '', cents: 1999, points: [], badge: '', starts: true, every: 'month' }], addons: [] } };
const axe = (page: Page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);

// ── the client's page, after they accept a plan ──
async function signPage(page: Page, proposal: Record<string, unknown>) {
  await page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
    kind: 'flow', brand: { name: 'Test Studio', accent: '#5b3fa0' }, deal: { id: 'd-1', title: 'Monthly care' },
    proposal, proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
    ask: { email: 'm***@example.com', needs_email: false }, client: { name: 'Monty Plan', business: 'Plan Bakery' },
  } }) }));
  await page.goto('/sign.html?t=Zmxvdw.abc123');
}

test.describe('329: a plan priced only by the month reads its price, never $0', () => {
  test('the client’s page after the accept says “$19.99 a month”, and its table names the plan', async ({ page }) => {
    await signPage(page, { id: 'p-1', title: 'Website care', status: 'accepted', version: 1, terms: '', page: CARE_PAGE, line_items: [{ __meta__: { recurring: CARE } }], subtotal_cents: 0, decided_at: '2026-12-14T15:09:00Z' });
    const done = page.locator('details#step-choose');
    await expect(done.locator('summary')).toContainText('Proposal accepted — $19.99 a month');
    await expect(done.locator('summary')).not.toContainText('$0');
    await done.locator('summary').click();
    await expect(done.locator('table.items')).toContainText('Website care');
    await expect(done.locator('table.items .total')).toContainText('$19.99 a month');
    await expect(done).not.toContainText('$0');
    expect((await axe(page).analyze()).violations).toEqual([]);
  });

  test('a one-time price with a plan says both: “$2,400, then $150 a month”', async ({ page }) => {
    await signPage(page, { id: 'p-1', title: 'A new website', status: 'accepted', version: 1, terms: '', line_items: [{ label: 'Design and build', qty: 1, unit_cents: 240000 }, { __meta__: { recurring: { label: 'Care plan', cents: 15000, every: 'month' } } }], subtotal_cents: 240000, decided_at: '2026-12-14T15:09:00Z' });
    const done = page.locator('details#step-choose');
    await expect(done.locator('summary')).toContainText('Proposal accepted — $2,400, then $150 a month');
    await done.locator('summary').click();
    await expect(done.locator('table.items .total')).toContainText('$2,400');
    await expect(done.locator('table.items')).toContainText('Then: Care plan');
    await expect(done.locator('table.items')).toContainText('$150 a month');
  });

  test('a one-time price alone still reads its total', async ({ page }) => {
    await signPage(page, { id: 'p-1', title: 'A new website', status: 'accepted', version: 1, terms: '', line_items: [{ label: 'Design and build', qty: 1, unit_cents: 240000 }], subtotal_cents: 240000, decided_at: '2026-12-14T15:09:00Z' });
    await expect(page.locator('details#step-choose summary')).toContainText('Proposal accepted — $2,400 total');
  });
});

// ── the record's Proposals list ──
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd';
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const PROP = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const record = () => ({ data: {
  identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null },
  header: { name: 'Plan Bakery', person: 'Monty Plan', company: 'Plan Bakery', email: 'monty@plan.example', phone: '', status: 'customer' }, highlights: {},
  sections: { overview: true, messages: true, deal: true, delivery: false, details: true },
  default_tab: 'deal', canonical: { key: 'client', value: CLIENT },
} });
const DEAL_ROW = { id: DEAL, title: 'Monthly care', stage: 'proposal', expected_value_cents: 23988, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null };
const recordApi = (deal: Record<string, unknown> = {}) => ({
  '/crm/record': record(),
  [`/sales/deals/${DEAL}`]: { data: { deal: DEAL_ROW, contact: { id: CID, name: 'Monty Plan', email: 'monty@plan.example' }, proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, ...deal } },
  '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/stages': { data: { chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
  [`/sales/contacts/${CID}`]: { data: { contact: { id: CID, name: 'Monty Plan', company: 'Plan Bakery', email: 'monty@plan.example', phone: '' }, custom_fields: [], deals: [] } },
});
const PLAN_PROP = { id: PROP, title: 'Website care', status: 'accepted', version: 1, total_cents: 0, subtotal_cents: 0, plan: { cents: 1999, every: 'month' }, line_items: [{ __meta__: { recurring: CARE } }], decided_at: '2026-12-14T15:09:00Z', expires_at: '2027-01-13T15:08:00Z' };

test.describe('329: the record’s Proposals list', () => {
  test('a $19.99 a month proposal reads “$19.99 a month” (was $0)', async ({ page }) => {
    await installApp(page, { api: recordApi({ proposals: [PLAN_PROP] }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    const row = page.locator('#tabbody .rrow').filter({ hasText: 'Website care' }).first();
    await expect(row).toContainText('$19.99 a month');
    await expect(row.locator('.s')).not.toHaveText(/^\$0/);
  });
});
