import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// The small fixes of Dec 20 2026, the pages' halves (builder item 818's eight are small-slips-818.spec.ts):
//   sales 324    a customer whose website is in the Trash, or who was deleted, opens on their own page
//   builder 652  Sites and Home say a watched site is down, as Health does
//   sales 326    a deal's payment plan has a total, filled with the accepted price, that the owner can change
// The server's halves are client_record_test, small_slips_818_test and one_truth_live_458_459_test.
// Every name is made up. The clock is pinned to Sunday Dec 20 2026.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-20T18:00:00Z'); });

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const STUDIO = (over: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null, ...over,
} });
const violations = async (page: Page, where: string) => {
  await animationsDone(page);
  return (await new AxeBuilder({ page }).include(where).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations;
};

// ── sales 324 ──
const TRASHED = 'aaaaaaaa-3240-4111-8111-aaaaaaaaaaaa', CUSTOMER = 'cccccccc-3240-4111-8111-cccccccccccc', PERSON = 'dddddddd-3240-4111-8111-dddddddddddd';
const record = (identity: Record<string, unknown>, canonical: Record<string, unknown>, name = 'Harbor Labs') => ({ data: {
  identity: { contact_id: PERSON, deal_id: null, client_id: null, customer_site_id: null, project_id: null, person_id: PERSON, ...identity }, header: { name, person: 'Rhea Stone', company: name, email: 'rhea@harbor.example', phone: '', status: identity.client_id ? 'customer' : '' }, highlights: {},
  sections: { overview: false, messages: !!identity.client_id, deal: false, delivery: false, details: true }, default_tab: 'details', canonical, related_projects: [], related_deals: [],
} });
/** The server as it answers for a website off the studio's list: its own address is refused, whatever asks inside it;
 *  the studio is told whose it is. `whose` is that answer. */
async function closedSite(page: Page, whose: unknown) {
  await installApp(page, { api: { '/portal/context': STUDIO(), '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } } } as never });
  const asked: string[] = [];
  await page.route('**/functions/v1/presence/**', async (route) => {
    const q = route.request(), u = new URL(q.url()), scope = q.headers()['x-dds-scope-site'] || '';
    if (scope === TRASHED) return route.fulfill(json({ error: 'scope_denied', message: 'You don’t have access to that client.' }, 403));
    if (/\/crm\/record$/.test(u.pathname)) { asked.push(u.search); return route.fulfill(json(whose)); }
    return route.fallback();
  });
  return asked;
}
test.describe('sales 324: a customer whose website can’t be opened opens on their own page', () => {
  test('an old link to a website in the Trash goes to the customer, on the tab it named, and stays there', async ({ page }) => {
    const asked = await closedSite(page, record({ client_id: CUSTOMER }, { key: 'client_id', value: CUSTOMER }));
    await page.goto(`/crm.html?client=${TRASHED}&tab=details`);
    await expect(page).toHaveURL(new RegExp(`/crm\\.html\\?client_id=${CUSTOMER}&tab=details$`));
    await expect(page.locator('#pagehead')).toHaveText('Harbor Labs');
    await expect(page.locator('#main')).not.toContainText('You don’t have access to that client');
    expect(asked[0]).toBe(`?client_site=${TRASHED}`);
    expect(asked.filter((q) => q.includes('client_id=')).length).toBeGreaterThanOrEqual(1);   // read once more as the customer, and no hop back
    await expect(page).toHaveURL(new RegExp(`client_id=${CUSTOMER}`));
  });

  test('one who was deleted: the person the studio kept opens as themself', async ({ page }) => {
    await closedSite(page, record({}, { key: 'contact', value: PERSON }, 'Rhea Stone'));
    await page.goto(`/crm.html?client=${TRASHED}`);
    await expect(page).toHaveURL(new RegExp(`/crm\\.html\\?contact=${PERSON}$`));
    await expect(page.locator('#pagehead')).toHaveText('Rhea Stone');
  });

  test('refused for another reason, a role’s: the same words as before, and no hop', async ({ page }) => {
    await closedSite(page, record({ contact_id: null, person_id: null }, { key: 'contact', value: '' }));
    await page.goto(`/crm.html?client=${TRASHED}`);
    await expect(page.locator('#main')).toContainText('You don’t have access to that client.');
    await expect(page).toHaveURL(new RegExp(`client=${TRASHED}$`));
  });

  test('Customers: Customer details opens their own page, and there is no website to open; People does the same', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO(),
      '/studio/customers': { data: [
        { client_id: CUSTOMER, name: 'Harbor Labs', business_name: 'Harbor Labs', person_name: 'Rhea Stone', email: 'rhea@harbor.example', project_id: null, project_name: '', status: 'active', customer_site_id: null, site_words: 'In the Trash', open_support: 0, project_count: 1 },
        { client_id: 'c-quill', name: 'Quill Books', business_name: 'Quill Books', person_name: '', email: 'hi@quill.example', project_id: null, project_name: '', status: 'active', customer_site_id: 's-quill', site_words: 'Live', open_support: 0, project_count: 1 }] },
      '/sales/contacts': { data: [
        { id: PERSON, name: 'Rhea Stone', email: 'rhea@harbor.example', phone: '', company: 'Harbor Labs', client_id: CUSTOMER },
        { id: 'p-gone', name: 'Theo Marsh', email: 'theo@gone.example', phone: '', company: '', client_id: 'c-deleted' }], total: 2 },
    } as never });
    await page.goto('/customers.html');
    const open = page.locator(`[data-rec="${CUSTOMER}"]`).locator('visible=true').first();
    await expect(open).toBeVisible();
    // builder 845: the middle of the row, where the website's word is, goes at 900px and under (customers.html): an iPad held upright, a phone
    await expect(page.getByText('Website: In the Trash').locator('visible=true')).toHaveCount((page.viewportSize()?.width || 0) > 900 ? 1 : 0);
    await expect(page.locator(`[data-web="${CUSTOMER}"]`)).toHaveCount(0);   // no "Their website" on theirs
    await expect(page.locator('[data-web="c-quill"]').first()).toBeAttached();
    await open.click();
    await expect(page).toHaveURL(new RegExp(`/crm\\.html\\?client_id=${CUSTOMER}`));
    await page.goto('/customers.html?tab=people');
    const link = (id: string) => page.locator(`[data-person="${id}"] a.rowact`);
    await expect(link(PERSON)).toHaveAttribute('href', `/crm.html?client_id=${CUSTOMER}`);
    await expect(link('p-gone')).toHaveAttribute('href', '/crm.html?contact=p-gone&tab=details');   // their customer was deleted
    await expect(link('p-gone')).toHaveText('Details');
  });
});

test('sales 324: Home’s client list leaves out a customer whose website is in the Trash, as it did', async ({ page }) => {
  const row = { site_id: 's-quill', name: 'Quill Books', edition: 'presence', status: 'live', last_published_at: '2026-12-01T00:00:00Z', attention: 0, leads_waiting: 0, search_issues: 0, billing_issue: false, tags: [], state: 'live', state_words: 'Live' };
  await installApp(page, { api: { '/portal/context': STUDIO(), '/agency/portfolio': { data: [row], archived_site_ids: [TRASHED] }, '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
    '/studio/customers': { data: [{ client_id: CUSTOMER, name: 'Harbor Labs', email: '', status: 'active', customer_site_id: null, trashed_site_id: TRASHED, site_words: 'In the Trash', open_support: 0, project_count: 1 }, { client_id: 'c-quill', name: 'Quill Books', email: '', status: 'active', customer_site_id: 's-quill', open_support: 0, project_count: 1 }] } } as never });
  await page.goto('/agency.html');
  await expect(page.getByText('Quill Books').locator('visible=true').first()).toBeVisible();
  await expect(page.getByText('Harbor Labs')).toHaveCount(0);
});

// ── builder 652 ──
const site = (over: Record<string, unknown>) => ({
  site_id: '', name: '', edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'monitor', words: 'Watching', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2027-01-11T00:00:00Z' } }, team: [], tags: [], published_at: null, updated_at: '2026-12-01T00:00:00Z', unpublished_changes: false, billing_issue: false,
  opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null, ...over,
});
const DOWN = 'eeeeeeee-6520-4111-8111-eeeeeeeeeeee';
const WATCHED = [site({ site_id: DOWN, name: 'Garage Ten', address: 'https://garage.example', domain: 'garage.example', state_words: 'Not answering, hosted elsewhere', down: true }), site({ site_id: 'k2', name: 'Kestrel Cycles', address: 'https://kestrel.example', domain: 'kestrel.example' })];
async function sites(page: Page) {
  await installApp(page, { api: { '/portal/context': STUDIO(), '/agency/sites': { data: WATCHED, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 } } as never });
  await page.goto('/sites.html');
  return page.locator(`.scard[data-site="${DOWN}"]`);
}
test.describe('builder 652: a watched site that is down says so', () => {
  test('on Sites, in the colour an outage has; the one that answers reads Hosted elsewhere', async ({ page }) => {
    const card = await sites(page);
    const word = card.getByText('Not answering, hosted elsewhere', { exact: true });
    await expect(word).toBeVisible();
    await expect(word).toHaveClass(/\bbad\b/);
    const other = page.locator('.scard[data-site="k2"]').getByText('Hosted elsewhere', { exact: true });
    await expect(other).toBeVisible();
    await expect(other).not.toHaveClass(/\bbad\b/);
  });

  test('on Home’s client list, and on that client’s own Home', async ({ page }) => {
    const row = { site_id: DOWN, name: 'Garage Ten', edition: 'monitor', status: 'ready', last_published_at: null, attention: 0, leads_waiting: 0, search_issues: 0, billing_issue: false, tags: [], state: 'elsewhere', state_words: 'Not answering, hosted elsewhere', down: true };
    await installApp(page, { api: { '/portal/context': STUDIO(), '/agency/portfolio': { data: [row] }, '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } } } as never });
    await page.goto('/agency.html');
    const pill = page.getByText('Not answering, hosted elsewhere', { exact: true }).locator('visible=true').first();
    await expect(pill).toBeVisible();
    await expect(pill).toHaveClass(/\bdown\b/);

    await installApp(page, { api: { '/portal/context': STUDIO({ edition: 'monitor', scope: { site_id: DOWN, name: 'Garage Ten' }, site_state: { key: 'elsewhere', words: 'Not answering, hosted elsewhere', down: true } }), '/crm/record': { data: { identity: { customer_site_id: DOWN } } } } as never });
    await page.route(/\/functions\/v1\/presence\/agency\/sites(\/|$|\?)/, (route) => route.fulfill(json({ data: [WATCHED[0]], partial: false })));
    await page.goto(`/today.html?client=${DOWN}`);
    await expect(page.locator('#cf-site .hl-v')).toHaveText('Not answering');
    await expect(page.locator('#cf-site .hl-s')).toHaveText('Hosted elsewhere. It missed its last checks');
    await expect(page.locator('#wstate')).toHaveText('Not answering, hosted elsewhere');
    await expect(page.locator('#wstate')).toHaveClass(/\bbad\b/);
  });
});

// ── sales 326 ──
const DEAL = 'dddddddd-3260-4111-8111-dddddddddddd';
const dealApi = (deal: Record<string, unknown>, proposals: unknown[], more: Record<string, unknown> = {}) => ({
  '/portal/context': STUDIO(),
  [`/sales/deals/${DEAL}`]: { data: { deal: { id: DEAL, title: 'Corner Café site', stage: 'qualified', expected_value_cents: null, contact_id: 'c1', converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null, ...deal },
    contact: { id: 'c1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' }, proposals, contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/services': { data: [] }, '/sales/templates': { data: [] }, '/identity': { data: { business_name: 'Bright Studio' } }, ...more,
});
const ACCEPTED = { id: 'p1', title: 'Café site', status: 'accepted', version: 1, line_items: [{ label: 'Build', qty: 1, unit_cents: 240000 }], subtotal_cents: 240000, decided_at: '2026-12-10T00:00:00Z' };
async function planForm(page: Page, deal: Record<string, unknown>, proposals: unknown[], more: Record<string, unknown> = {}) {
  await installApp(page, { api: dealApi(deal, proposals, more) as never });
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  await page.locator('#setupPlan').click();
  return page.getByRole('textbox', { name: 'Total to schedule' });
}
test.describe('sales 326: a payment plan’s total is the owner’s to change', () => {
  test('it is filled with the price they accepted; changed, the parts split the new one and that is what is made', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    const total = await planForm(page, { expected_value_cents: 999900 }, [ACCEPTED], { [`POST /sales/deals/${DEAL}/schedule`]: (b: Record<string, unknown>) => { sent.push(b); return { data: { stages: [], emailed: false, linked: false } }; } });
    await expect(total).toHaveValue('2400');
    await expect(page.locator('#pl-total-why')).toHaveText('From the proposal they accepted.');
    await expect(page.locator('#pl-preview')).toContainText('$2,400 / $2,400');
    await total.fill('1000');
    await expect(page.locator('#pl-total-why')).toHaveText('They accepted $2,400.');
    await expect(page.locator('#pl-preview')).toContainText('$1,000 / $1,000');
    await expect(page.locator('#pl-preview')).toContainText('$500');
    await page.locator('#pl-first').uncheck();
    await page.locator('#pl-create').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].total_cents).toBe(100000);
    expect((sent[0].stages as Array<{ amount_cents: number }>).map((x) => x.amount_cents)).toEqual([50000, 50000]);
    expect(sent[0].send_first).toBe(false);
  });

  test('sales 349: an emptied total goes back to the price they accepted, and that is the plan made', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    const total = await planForm(page, {}, [ACCEPTED]);
    await page.route(/\/sales\/deals\/[^/]+\/schedule/, (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, contentType: 'application/json', body: '{"data":{}}' }); });
    await total.fill('1000'); await total.fill('');
    await expect(page.locator('#pl-total-why')).toHaveText('From the proposal they accepted.');
    await expect(page.locator('#pl-preview')).toContainText('$2,400 / $2,400');
    await page.locator('#pl-create').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].total_cents).toBe(240000);
  });

  test('no proposal: the deal’s value; neither: it is typed here, and nothing is made until it is', async ({ page }) => {
    await expect(await planForm(page, { expected_value_cents: 124950 }, [])).toHaveValue('1249.50');
    await expect(page.locator('#pl-total-why')).toHaveText('From the deal’s value.');
    const total = await planForm(page, {}, []);
    await expect(total).toHaveValue('');
    await expect(page.locator('#pl-preview')).toHaveText('Type the total to split.');
    await page.locator('#pl-create').click();
    await expect(page.locator('#invForm .dds-why')).toHaveText('Type the total first.');   // builder item 996: beside its box
    await expect(total).toBeFocused();
    await total.fill('300');
    await page.getByRole('radio', { name: 'Installments' }).check();
    await expect(page.locator('#pl-preview')).toContainText('Payment 3 of 3');
    await expect(page.locator('#pl-preview')).toContainText('$300 / $300');
  });

  test('sales 400: before it is made, a later payment with no date is for when the work is done, as the next step says; only the first is due now', async ({ page }) => {
    await planForm(page, {}, [ACCEPTED]);
    const rows = page.locator('#pl-preview .row2');
    await expect(rows.nth(0)).toHaveText('Deposit · due now$1,200');
    await expect(rows.nth(1)).toHaveText('Balance · when the work is done$1,200');
    await page.locator('#pl-baldue').fill('2027-01-15');
    await expect(rows.nth(1)).toHaveText('Balance · due Jan 15, 2027$1,200');
    await page.getByRole('radio', { name: 'Installments' }).check();
    await expect(rows.nth(0)).toHaveText('Payment 1 of 3 · due now$800');
    await expect(rows.nth(2)).toHaveText('Payment 3 of 3 · when the work is done$800');
    await page.locator('#pl-firstdue').fill('2027-01-15');
    await expect(rows.nth(0)).toHaveText('Payment 1 of 3 · due Jan 15, 2027$800');
    await expect(page.locator('#pl-preview')).not.toContainText(/due now|when the work is done/);
  });
});

for (const scheme of ['light', 'dark'] as const) test.describe(`axe, ${scheme}`, () => {
  test.use({ colorScheme: scheme });
  test('a watched site that is down, on Sites', async ({ page }) => { await sites(page); await expect(page.locator('.scard')).toHaveCount(2); expect(await violations(page, `.scard[data-site="${DOWN}"]`)).toEqual([]); });
  test('the payment plan’s total', async ({ page }) => { await planForm(page, {}, [ACCEPTED]); expect((await violations(page, '#invForm')).filter((v) => v.nodes.some((n) => n.html.includes('pl-total')))).toEqual([]); });
});
