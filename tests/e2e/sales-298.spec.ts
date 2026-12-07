import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { PAGE_PROPOSAL } from './helpers/proposal-page-fixture';
import { pinClock } from './helpers/clock';

// Sales item 298, small fixes on records, deals and to-dos (Nov 30 test, walkers 02 and 03). The server's
// halves (the day's calls in order, deal rows named by their person) are tests/presence/sales_298_test.mjs.
// Made-up names only. The clock is pinned to Sunday Nov 22 2026.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const DEAL = 'dddddddd-2988-4988-8988-dddddddddddd';
const CID = 'cccccccc-2988-4988-8988-cccccccccccc';
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-22T18:00:00Z'); });

// ── the deal page ──────────────────────────────────────────────────────────────
const DEAL_API = {
  '/portal/context': STUDIO_CTX,
  '/sales/deals': { data: [{ id: DEAL, title: 'Corner Café website', stage: 'proposal', source: 'manual', expected_value_cents: 390000, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: '2026-11-20T00:00:00Z', next_step: null, next_step_at: null }] },
  [`/sales/deals/${DEAL}`]: { data: {
    deal: { id: DEAL, title: 'Corner Café website', stage: 'proposal', expected_value_cents: 390000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
    contact: { id: 'ct-1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' },
    proposals: [], contracts: [], events: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, timeline: [],
  } },
  [`PATCH /sales/deals/${DEAL}`]: (sent: Record<string, unknown>) => ({ data: { id: DEAL, ...sent } }),
  [`/sales/deals/${DEAL}/tasks`]: { data: [{ id: 'tk-1', title: 'Send the photo list', status: 'open', due_date: '2026-12-16' }, { id: 'tk-2', title: 'Call them about the menu', status: 'open', due_date: null }] },
  '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/todo-templates': { data: [] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Brightline Studio' } },
};

test.describe('298: the deal page', () => {
  test('a to-do’s tick box sits beside its words, not on a line of its own', async ({ page }) => {
    await installApp(page, { api: DEAL_API as never });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    const row = page.locator('#dealTasks .row2').filter({ hasText: 'Send the photo list' });
    await expect(row).toBeVisible();
    const tick = (await row.locator('input[type=checkbox]').boundingBox())!, words = (await row.getByText('Send the photo list').boundingBox())!;
    expect(tick.width).toBeLessThan(40);                                                       // its own size, not the row's width
    expect(tick.x + tick.width).toBeLessThanOrEqual(words.x + 1);                              // to the left of the words
    expect(Math.abs((tick.y + tick.height / 2) - (words.y + words.height / 2))).toBeLessThan(8);   // on the same line
  });

  test('Deal value’s label sits right above its box, with no empty line between', async ({ page }) => {
    await installApp(page, { api: DEAL_API as never });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await expect(page.locator('#ed-value')).toBeVisible();
    const label = await box(page, 'label[for="ed-value"]'), input = await box(page, '#ed-value');
    expect(input.y - (label.y + label.height)).toBeLessThan(8);
  });

  test('Save details keeps your place on the page, and the cursor on the button', async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
    await installApp(page, { api: DEAL_API as never });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    const save = page.locator('#ed-save');
    await page.locator('#ed-value').fill('4200');
    await save.evaluate((el) => el.scrollIntoView({ block: 'center' }));   // fully in view, so the click itself scrolls nothing
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(100);
    const patched = page.waitForRequest((r) => r.method() === 'PATCH' && new URL(r.url()).pathname.endsWith(`/sales/deals/${DEAL}`));
    await save.click();
    expect((await patched).postDataJSON().expected_value_cents).toBe(420000);
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Saved' }).first()).toBeVisible();
    await expect(page.locator('#ed-save')).toBeEnabled();                                     // the redrawn form
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 30);
    expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThan(30);
    await expect(page.locator('#ed-save')).toBeFocused();
  });
});

// ── To-dos ───────────────────────────────────────────────────────────────────
test.describe('298: a new to-do is seen to arrive', () => {
  test('one due past this week shows in the folded Later group, and the toast says where it went', async ({ page }) => {
    const kept: Array<{ id: string; title: string; due: string | null }> = [{ id: 't0', title: 'Renew the domain', due: '2026-12-10' }];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX } as never });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), async (route: Route) => {
      const r = route.request();
      const answer = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => { /* the test has ended */ });
      if (r.method() === 'POST') { const t = r.postDataJSON() as { title: string; due_date?: string }; const id = 't' + kept.length; kept.push({ id, title: t.title, due: t.due_date || null }); return answer(201, { data: { id } }); }
      return answer(200, { data: { items: kept.map((t) => ({ kind: 'deal_task', id: t.id, title: t.title, due: t.due, for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null })), done: [], now: 0 } });
    });
    await page.goto('/todos.html');
    const later = page.locator('#tlist .ghead').filter({ hasText: 'Later' });
    await expect(later).toContainText('Later · 1');
    await expect(page.locator('#tlist')).not.toContainText('Renew the domain');                // Later is folded on the whole list
    await page.locator('#addTitle').fill('Order the sign');
    await page.locator('#addDue').fill('2026-12-04');
    await page.locator('#addTitle').press('Enter');
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Added under Later: Order the sign' }).first()).toBeVisible();
    await expect(later).toContainText('Later · 2');
    await expect(page.locator('#tlist .trow[data-group="later"]')).toHaveText([/Order the sign/]);   // the new one shows; the rest stay folded
    await expect(later.getByRole('button', { name: /Show/ })).toBeVisible();
  });
});

// ── the record ───────────────────────────────────────────────────────────────
const RECORD = (over: Record<string, unknown> = {}) => ({ data: {
  identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null },
  header: { name: 'Merge Keeper', company: 'Keeper Co', email: 'keeper@example.com', phone: '(818) 555-0181', job_title: 'Owner', status: 'contact' },
  highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: CID }, ...over,
} });
const CALLS = { data: { upcoming: [], items: [
  { id: 'conv:activity:a2', kind: 'activity', type: 'call', title: 'You logged a call', body: 'Second call: they want the menu page first.\nThen the photos.\nThen the blog.', at: '2026-11-21T20:00:00.000Z', meta: 'Logged call', href: null, logged_at: '2026-11-21T22:00:00Z', log: { id: 'a2', kind: 'call', body: 'Second call', at: '2026-11-21T20:00:00.000Z', mine: true, edited_at: null } },
  { id: 'conv:activity:a1', kind: 'activity', type: 'call', title: 'You logged a call', body: 'First call: asked about prices.', at: '2026-11-21T20:00:00.000Z', meta: 'Logged call', href: null, logged_at: '2026-11-21T17:00:00Z', log: { id: 'a1', kind: 'call', body: 'First call', at: '2026-11-21T20:00:00.000Z', mine: true, edited_at: null } },
] } };
const RECORD_API = (over: Record<string, unknown> = {}) => ({
  '/portal/context': STUDIO_CTX, '/crm/record': RECORD(over), '/crm/activity': CALLS,
  [`/sales/contacts/${CID}`]: { data: { contact: { id: CID, name: 'Merge Keeper', company: 'Keeper Co', email: 'keeper@example.com', phone: '8185550181', phone2: '', job_title: 'Owner', address: { street: '12 Elm St', city: 'Burbank', state: 'CA', zip: '91502' }, tags: ['VIP'], found_via: 'Google' }, custom_fields: [], deals: [] } },
  '/sales/contacts': { data: [] },
});

test.describe('298: the record', () => {
  test('the Details card shows the job title and everything else Edit holds', async ({ page }) => {
    await installApp(page, { api: RECORD_API() as never });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    const card = page.locator('#tabbody .kv').first();
    await expect(card).toContainText('Job title');
    await expect(card).toContainText('Owner');
    await expect(card).toContainText('12 Elm St, Burbank, CA 91502');
    await expect(card).toContainText('Found you through');
  });

  test('a logged call’s words show without a click, its first lines; a click shows all of it', async ({ page }) => {
    await installApp(page, { api: RECORD_API() as never });
    await page.goto(`/crm.html?contact=${CID}&tab=activity`);
    const calls = page.locator('.ti.t-call');
    await expect(calls).toHaveCount(2);
    await expect(calls.nth(0).locator('.ti-peek')).toContainText('Second call: they want the menu page first.');   // the later one written, on top
    await expect(calls.nth(1).locator('.ti-peek')).toHaveText('First call: asked about prices.');
    await calls.nth(0).locator('button.ti-head').click();
    await expect(calls.nth(0).locator('.ti-body')).toContainText('Then the blog.');
    await expect(calls.nth(0).locator('.ti-peek')).toHaveCount(0);
  });

  test('the back link goes back to Contacts when you came from Contacts, keeping its search', async ({ page }) => {
    await installApp(page, { api: { ...RECORD_API(), '/sales/contacts': { data: [], total: 0 } } as never });
    await page.goto('/contacts.html?q=keeper');
    await page.evaluate((id) => { location.href = `/crm.html?contact=${id}&tab=details`; }, CID);
    const back = page.locator('a.back');
    await expect(back).toHaveText('← Contacts');
    await expect(back).toHaveAttribute('href', '/contacts.html?q=keeper');
  });

  test('opened some other way: a person with no customer goes back to Contacts, a customer to Customers', async ({ page }) => {
    await installApp(page, { api: RECORD_API() as never });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    await expect(page.locator('a.back')).toHaveText('← Contacts');
    await installApp(page, { api: RECORD_API({ identity: { contact_id: CID, deal_id: null, client_id: 'cl-1', customer_site_id: null, project_id: null }, header: { name: 'Merge Keeper', status: 'customer' } }) as never });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    await expect(page.locator('a.back')).toHaveText('← Customers');
  });
});

// ── the names to call people by ──────────────────────────────────────────────
test.describe('298: a person is called by their name, not the first word of any name', () => {
  test('the one rule', async ({ page }) => {
    await installApp(page, { api: DEAL_API as never });
    await page.goto('/pipeline.html');
    await page.waitForFunction(() => typeof (window as unknown as { ddsCallName?: unknown }).ddsCallName === 'function');
    const names = await page.evaluate(() => {
      const c = (window as unknown as { ddsCallName: (n: string) => string }).ddsCallName;
      return ['Sam Lee', 'Mary-Jane O’Neil', 'Eric, on our call (test)', 'Phone lead (test, safe to delete)', 'Studio Walk Customer (test, safe to delete)', 'Corner Café', 'Acme Plumbing', 'sam@example.com', '  '].map(c);
    });
    expect(names).toEqual(['Sam', 'Mary-Jane', 'Eric', 'Phone lead (test, safe to delete)', 'Studio Walk Customer (test, safe to delete)', 'Corner Café', 'Acme Plumbing', 'sam@example.com', '']);
  });

  test('the proposal’s quote: "Eric, on our call" is E, not EO', async ({ page }) => {
    const said = { ...PAGE_PROPOSAL, page: { ...PAGE_PROPOSAL.page, sections: PAGE_PROPOSAL.page.sections.map((s: { kind: string }) => s.kind === 'asked' ? { ...s, who: 'Eric, on our call (test)' } : s) } };
    await page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
      kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: 'd-1', title: 'Corner Café website' },
      proposal: said, proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
      ask: { email: 's***@example.com', needs_email: false }, client: { name: 'Sam Lee', business: 'Corner Café' },
    } }) }));
    await page.goto('/sign.html?t=Zmxvdw.abc123');
    await expect(page.locator('.pp-ini').first()).toHaveText('E');
  });
});

// ── Home ─────────────────────────────────────────────────────────────────────
test.describe('298: Home names a deal by its person', () => {
  test('Waiting on them: the person where a name goes, their initials, the deal’s title in the line', async ({ page }) => {
    const deals: string[] = [];
    await installApp(page, { api: {
      '/portal/context': STUDIO_CTX,
      '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
      '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] },
      '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 480000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
      '/sales/deals': { data: [{ id: DEAL, title: 'Proposal Tester website', stage: 'proposal', expected_value_cents: 480000, converted_client_id: null, contact_name: 'Riley Park', created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-19T12:00:00Z' }] },
      '/sales/receivables': { data: { items: [], total_cents: 0 } },
      '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
      '/agency/needs-you': { data: { rows: [], rest: [], more: 0, total: 0, counts: {}, empty_line: 'Everything is paid and published.', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, old: { count: 0, items: [] }, snooze_ready: true, snoozed: [] } },
    } as never });
    page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.endsWith('/sales/deals')) deals.push(u.search); });
    await page.goto('/agency.html');
    await page.locator('#qt-wait').click();
    const row = page.locator('#waitList .row').first();
    await expect(row.locator('b')).toHaveText('Riley Park');
    await expect(row.locator('.av')).toHaveText('RP');
    await expect(row).toContainText('Proposal Tester website · Proposal sent · 3 days ago');
    expect(deals.some((s) => s.includes('with=names'))).toBe(true);
  });
});
