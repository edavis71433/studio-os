import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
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
// Builder item 819: axe reads colours as they are drawn. A button the test has just pressed still has the pointer on
// it, and its hover colour takes 120 ms to come in: read part-way, its words looked unreadable, in light and in dark,
// now and then. So the page's fades end first; no fixed wait.
const violations = async (page: Page) => { await animationsDone(page); return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations; };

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
    expect(await violations(page)).toEqual([]);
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

// ── 370: the money words on a plan-only deal ──
const ACCEPTED_PLAN = { ...PLAN_PROP };
test.describe('370: a plan-only deal says the plan isn’t set up, and the retainer comes filled', () => {
  test('the record: not “All paid up”, Agreed reads the plan, and the next step sets up the retainer, filled', async ({ page }) => {
    await installApp(page, { api: recordApi({ proposals: [ACCEPTED_PLAN] }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=overview`);
    const owed = page.locator('#hlpanel .hl').filter({ has: page.locator('.hl-k', { hasText: /^Outstanding$/ }) });
    await expect(owed).toContainText('The $19.99 a month plan isn’t set up yet');
    await expect(owed).not.toContainText('All paid up');
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    const agreed = page.locator('#moneyPanel .mp-f').filter({ has: page.locator('.mp-k', { hasText: /^Agreed$/ }) });
    await expect(agreed.locator('.mp-v')).toHaveText('$19.99 a month');
    await expect(page.locator('#moneyPanel .mp-why')).toContainText('They accepted a plan of $19.99 a month');
    await expect(page.locator('#moneyNext')).toHaveText('Set up the retainer');
    await page.locator('#moneyNext').click();
    await expect(page.locator('#rform #bf-amt')).toHaveValue('19.99');
    await expect(page.locator('#rform')).toContainText('From the plan they accepted: Website care.');
    await expect(page.locator('#rform #bf-amt')).toBeFocused();
    expect(await violations(page)).toEqual([]);
  });

  // builder item 819: the page gave this button a flat hover colour, which replaced the shared gradient and faded in
  // from see-through, so its words all but vanished for a moment under the pointer
  for (const scheme of ['light', 'dark'] as const) test(`the button stays filled while the pointer is on it (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installApp(page, { api: recordApi({ proposals: [ACCEPTED_PLAN] }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    const btn = page.locator('#moneyNext');
    const fill = () => btn.evaluate((el) => { const c = getComputedStyle(el); return { on: el.matches(':hover'), gradient: c.backgroundImage.startsWith('linear-gradient('), flat: c.backgroundColor }; });
    await expect(btn).toBeVisible();
    await expect.poll(async () => (await fill()).gradient).toBe(true);   // the shared styles are in
    await btn.hover();
    await animationsDone(page);
    expect(await fill()).toEqual({ on: true, gradient: true, flat: 'rgba(0, 0, 0, 0)' });
  });

  test('once the retainer runs, the record is back to “All paid up” and the usual next step', async ({ page }) => {
    await installApp(page, { api: recordApi({ proposals: [ACCEPTED_PLAN], deal: { ...DEAL_ROW, retainer: { amount_cents: 1999, interval: 'month', status: 'active' } } }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=overview`);
    const owed = page.locator('#hlpanel .hl').filter({ has: page.locator('.hl-k', { hasText: /^Outstanding$/ }) });
    await expect(owed).toContainText('All paid up');
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await expect(page.locator('#moneyNext')).not.toHaveText('Set up the retainer');
  });

  test('Pipeline: Set up a retainer opens with the plan’s $19.99 a month (it opened empty with a 500 placeholder)', async ({ page }) => {
    const PDEAL = '11111111-1111-4111-8111-111111111111';
    await installApp(page, { api: {
      '/sales/deals': { data: [{ id: PDEAL, title: 'Monthly care', stage: 'proposal', source: 'manual', expected_value_cents: 23988, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: '2026-12-14T15:09:00Z', next_step: null, next_step_at: null, last_contacted_at: null, agreement_signed: false }] },
      [`/sales/deals/${PDEAL}`]: { data: { deal: { id: PDEAL, title: 'Monthly care', stage: 'proposal', expected_value_cents: 23988, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
        contact: { id: 'ct-1', name: 'Monty Plan', email: 'monty@plan.example', phone: '', company: 'Plan Bakery', notes: '' },
        proposals: [{ ...ACCEPTED_PLAN, id: 'p-plan' }], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null } },
      [`/sales/deals/${PDEAL}/tasks`]: { data: [] },
      '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 23988 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: {} } },
      '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
      '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Test Studio' } },
    } as never });
    await page.goto(`/pipeline.html?deal=${PDEAL}&dtab=billing`);
    await page.locator('#setupRetainer').click();
    await expect(page.locator('#ret-amt')).toHaveValue('19.99');
    await expect(page.locator('#ret-int')).toHaveValue('month');
    await expect(page.locator('#retForm')).toContainText('From the plan they accepted: Website care.');
  });
});

// ── sales item 371: on Pipeline, two proposals agreed on one deal add up ──
test.describe('371: a payment plan and a retainer count every proposal agreed', () => {
  const PDEAL = '11111111-1111-4111-8111-111111111371';
  const prop = (id: string, cents: number, meta: Record<string, unknown> | null, day: string) => ({ id, title: 'Proposal', status: 'accepted', version: 1, line_items: [...(cents ? [{ label: 'Work', qty: 1, unit_cents: cents }] : []), ...(meta ? [{ __meta__: meta }] : [])], created_at: `2026-12-${day}T10:00:00Z`, decided_at: `2026-12-${day}T12:00:00Z` });
  const deal = (proposals: unknown[]) => ({ api: {
    '/sales/deals': { data: [{ id: PDEAL, title: 'Bakery site', stage: 'contract', source: 'manual', expected_value_cents: 65000, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: '2026-12-14T15:09:00Z', next_step: null, next_step_at: null, last_contacted_at: null, agreement_signed: false }] },
    [`/sales/deals/${PDEAL}`]: { data: { deal: { id: PDEAL, title: 'Bakery site', stage: 'contract', expected_value_cents: 65000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
      contact: { id: 'ct-1', name: 'Monty Plan', email: 'monty@plan.example', phone: '', company: 'Plan Bakery', notes: '' },
      proposals, contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null } },
    [`/sales/deals/${PDEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 65000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: {} } },
    '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Test Studio' } },
  } as never });
  // newest first, as the deal read lists them: the extra, the job, and the version of the job it replaced
  const TWO = [prop('p-extra', 5000, { recurring: { label: 'Extra care', cents: 1000, every: 'month' } }, '15'), prop('p-job', 60000, { recurring: { label: 'Website care', cents: 2500, every: 'month' } }, '12'), prop('p-old', 99900, { superseded_by: 'p-job', recurring: { label: 'Old care', cents: 9900, every: 'month' } }, '10')];
  test('the payment plan starts from both, $650 (it started from the newest, $50)', async ({ page }) => {
    await installApp(page, deal(TWO));
    await page.goto(`/pipeline.html?deal=${PDEAL}&dtab=billing`);
    await page.locator('#setupPlan').click();
    await expect(page.locator('#invForm')).toContainText('From the 2 proposals they accepted.');
    await expect(page.locator('#pl-total')).toHaveValue('650');
  });
  test('the retainer opens with both plans, $35 a month (it opened with the newest, $10)', async ({ page }) => {
    await installApp(page, deal(TWO));
    await page.goto(`/pipeline.html?deal=${PDEAL}&dtab=billing`);
    await page.locator('#setupRetainer').click();
    await expect(page.locator('#ret-amt')).toHaveValue('35.00');
    await expect(page.locator('#retForm')).toContainText('From the plans they accepted.');
  });
});

// ── builder 811: Invoices shows the repeating bills; Not sent yet; Refund in Stripe; the late fee tick ──
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const IV = (n: number) => `eeeeeeee-8110-4000-8000-00000000000${n}`;
const ibase = { processing: false, deal_id: 'dddddddd-8110-4000-8000-000000000001', business: 'Harbor Yoga', person: 'Sam Ortiz', first: 'Sam', has_email: true, returned: [], paid_at: null, paid_method: '', payment_for: null, refunded_cents: 0, status: 'open', state: 'upcoming', not_sent: false, has_link: true, went_out: true };
const INVOICES = { data: { today: '2026-12-19', partial: false, items: [
  { ...ibase, id: IV(1), number_label: '#0090', title: 'Brochure site', amount_cents: 70000, due_date: '2027-01-02', issued_at: '2026-12-18T10:00:00Z', pay_url: 'https://pay.example/0090' },
  { ...ibase, id: IV(2), number_label: '', title: 'Part 2 of 2', amount_cents: 50000, due_date: '2027-01-10', issued_at: '2026-12-17T10:00:00Z', has_link: false, went_out: false, not_sent: true, state: 'draft' },
  { ...ibase, id: IV(3), number_label: '#0088', title: 'Logo', amount_cents: 30000, due_date: '2026-12-01', issued_at: '2026-11-20T10:00:00Z', status: 'paid', state: 'paid', paid_at: '2026-12-02T10:00:00Z', stripe_payment: 'pi_r10card' },
], repeating: [
  { kind: 'retainer', id: 'dddddddd-8110-4000-8000-000000000009', deal_id: 'dddddddd-8110-4000-8000-000000000009', title: 'Care plan', amount_cents: 15000, every: 'month', status: 'active', next_on: '2027-01-03', business: 'Plan Bakery', person: 'Monty Plan', deal_title: 'Care plan' },
  { kind: 'recurring', id: 'eeeeeeee-8110-4000-8000-0000000000aa', deal_id: 'dddddddd-8110-4000-8000-000000000001', title: 'Hosting', amount_cents: 4000, every: 'month', status: 'paused', next_on: null, business: 'Harbor Yoga', person: 'Sam Ortiz', deal_title: 'Harbor Yoga site' },
] } };
const chipOf = (page: Page, name: RegExp) => page.locator('[data-show]').filter({ hasText: name });

test.describe('811: Invoices', () => {
  test('Repeating lists the retainer and the recurring invoice, each opening its deal; a draft is Not sent yet, never Unpaid', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } as never });
    await page.goto('/invoices.html');
    await expect(chipOf(page, /^Unpaid/)).toContainText('1');
    await expect(chipOf(page, /^Not sent yet/)).toContainText('1');
    await chipOf(page, /^Not sent yet/).click();
    await expect(page.locator('#ilist').getByText('Part 2 of 2').locator('visible=true').first()).toBeVisible();
    await expect(page.locator('#ilist')).not.toContainText('Brochure site');
    await chipOf(page, /^Unpaid/).click();
    await expect(page.locator('#ilist')).not.toContainText('Part 2 of 2');
    await expect(chipOf(page, /^Repeating/)).toContainText('2');
    await chipOf(page, /^Repeating/).click();
    const list = page.locator('#ilist');
    await expect(list.getByText('$150 every month').locator('visible=true').first()).toBeVisible();
    await expect(list).toContainText('Next charge');
    await expect(list).toContainText('Paused');
    const open = list.getByRole('link', { name: 'Open the deal for Care plan' }).locator('visible=true').first();
    await expect(open).toHaveAttribute('href', '/pipeline.html?deal=dddddddd-8110-4000-8000-000000000009&dtab=billing');
    expect(await violations(page)).toEqual([]);
  });

  test('a card payment Stripe took: the row says “Refund a card payment in Stripe” and opens it there', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } as never });
    await page.addInitScript(() => { (window as unknown as { __opened: string[] }).__opened = []; window.open = ((u: string) => { (window as unknown as { __opened: string[] }).__opened.push(String(u)); return null; }) as typeof window.open; });
    await page.goto('/invoices.html');
    await page.getByRole('button', { name: 'More for invoice #0088' }).locator('visible=true').click();
    await page.getByRole('menuitem', { name: 'Refund a card payment in Stripe' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['https://dashboard.stripe.com/payments/pi_r10card']);
  });
});

test.describe('811: the invoice form’s late fee tick', () => {
  test('it starts ticked with the Settings fee, and unticked the invoice goes without one', async ({ page }) => {
    const posted: Array<Record<string, unknown>> = [];
    await installApp(page, { api: recordApi({ late_fee: { mode: 'flat', value: 2500, days: 7 } }) as never });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/invoice`, (route) => { posted.push(route.request().postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'inv-new', status: 'open', amount_cents: 50000 }, emailed: false }) }); });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
    const tick = page.locator('#bf-late');
    await expect(tick).toBeChecked();
    await expect(page.locator('.bf-late')).toContainText('$25 after 7 days, from Settings');
    await tick.uncheck();
    await page.locator('#bf-lines .dl-a').first().fill('500');
    await page.locator('#bf-go').click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0].late_fee).toBe(false);
  });
});

// ── sales item 234 (Dec 21 live check): on the record, the box beside Qty is the price each, and Qty multiplies it ──
test.describe('234: a line is its quantity times its price each', () => {
  test('a new invoice of 0.75 at $100 bills $75 (it billed $100)', async ({ page }) => {
    const posted: Array<Record<string, unknown>> = [];
    await installApp(page, { api: recordApi() as never });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/invoice`, (route) => { posted.push(route.request().postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'inv-new', status: 'open', amount_cents: 7500 }, emailed: false }) }); });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
    await expect(page.locator('#bf-lines .dl-a').first()).toHaveAttribute('aria-label', 'Price each');
    await page.locator('#bf-lines .dl-q').first().fill('0.75');
    await page.locator('#bf-lines .dl-a').first().fill('100');
    await expect(page.locator('#bf-total')).toHaveText('$75');
    await page.locator('#bf-go').click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0].amount_cents).toBe(7500);
  });
  test('Change on an invoice: Qty 3 at $100 saves $300 (Qty was ignored)', async ({ page }) => {
    const INV = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee';
    const patched: Array<Record<string, unknown>> = [];
    const inv = { id: INV, deal_id: DEAL, number: 12, title: 'Logo refresh', description: '', amount_cents: 10000, currency: 'usd', status: 'open', purpose: 'service', due_date: '2026-12-31', stripe_url: null, first_sent_at: null, link_gen: 0, lines: null, payment_for: null, recurring_id: null, late_fee_cents: 0, created_at: '2026-12-18T18:00:00Z' };
    await installApp(page, { api: recordApi({ invoices: [inv] }) as never });
    await page.route(`**/functions/v1/presence/sales/invoices/${INV}**`, (route) => { if (route.request().method() !== 'PATCH') return route.fallback(); patched.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...inv, amount_cents: 30000 } }) }); });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await page.locator(`[data-edit-inv="${INV}"]`).first().click();
    await expect(page.locator('#ef-lines .dl-a').first()).toHaveValue('100.00');
    await page.locator('#ef-lines .dl-q').first().fill('3');
    await expect(page.locator('#ef-total')).toHaveText('$300');
    await page.locator('#ef-go').click();
    await expect.poll(() => patched.length).toBe(1);
    expect(patched[0].amount_cents).toBe(30000);
  });
});

// ── the changed views in dark mode, with axe ──
test.describe('round ten money: dark mode', () => {
  test.use({ colorScheme: 'dark' });
  test('the accepted plan on the client’s page', async ({ page }) => {
    await signPage(page, { id: 'p-1', title: 'Website care', status: 'accepted', version: 1, terms: '', page: CARE_PAGE, line_items: [{ __meta__: { recurring: CARE } }], subtotal_cents: 0, decided_at: '2026-12-14T15:09:00Z' });
    await page.locator('details#step-choose summary').click();
    await expect(page.locator('details#step-choose table.items .total')).toContainText('$19.99 a month');
    expect(await violations(page)).toEqual([]);
  });
  test('the record’s money panel for a plan not set up, and its retainer form', async ({ page }) => {
    await installApp(page, { api: recordApi({ proposals: [ACCEPTED_PLAN] }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await page.locator('#moneyNext').click();
    await expect(page.locator('#rform #bf-amt')).toHaveValue('19.99');
    expect(await violations(page)).toEqual([]);
  });
  test('Invoices: Repeating', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': INVOICES } as never });
    await page.goto('/invoices.html');
    await chipOf(page, /^Repeating/).click();
    await expect(page.locator('#ilist').getByText('$150 every month').locator('visible=true').first()).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
});

// PR 712 review S6 and S1: no late fee in Settings, no tick; a Settings read that failed still offers it
test.describe('811: the late fee tick, when Settings has none or couldn’t be read', () => {
  test('no late fee set: the invoice form has no tick, and nothing is sent about one', async ({ page }) => {
    const posted: Array<Record<string, unknown>> = [];
    await installApp(page, { api: recordApi({ late_fee: null }) as never });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/invoice`, (route) => { posted.push(route.request().postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'inv-new', status: 'open', amount_cents: 50000 }, emailed: false }) }); });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
    await expect(page.locator('#bf-go')).toBeVisible();
    await expect(page.locator('#bf-late')).toHaveCount(0);
    await page.locator('#bf-lines .dl-a').first().fill('500');
    await page.locator('#bf-go').click();
    await expect.poll(() => posted.length).toBe(1);
    expect('late_fee' in posted[0]).toBe(false);
  });
  test('a late fee setting that couldn’t be read: the tick is still offered', async ({ page }) => {
    await installApp(page, { api: recordApi({ late_fee: null, late_fee_unread: true }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await page.locator('#sendMore').click(); await page.locator('#sendMoreMenu [data-bform="invoice"]').click();
    await expect(page.locator('#bf-late')).toBeChecked();
    await expect(page.locator('.bf-late')).toContainText('the one in Settings');
  });
});
