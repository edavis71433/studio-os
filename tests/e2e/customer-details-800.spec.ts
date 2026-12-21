import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV, CLIENT_NAV, settled } from './helpers/app';

// Builder item 800, after PR 723 (the live check of Dec 20, 3:38 to 3:48 PM Pacific). Search for
// "Customer details" at the studio's level said "Nothing matches": the place was only inside a client.
// Now Customers carries a search-only Customer details place (lib/navigation.ts) that opens Customers
// and says to pick a customer, found by "record", "customer record" and "client details" too; inside a
// client it is still that client's page. The last "Open record" words say Customer details: Customers'
// People tab here; Inbox (inbox.spec), Today's money band (today.spec) and the Needs you money rows
// (tests/presence/needs_you_test.mjs) in their own suites, this one checking the longer button fits.
// The menus are buildNav's own (helpers/nav-fixtures.json); every name here is made up.

const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const studio = (extra: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null, ...extra,
} });
const inClient = () => studio({ nav: CLIENT_NAV, scope: { site_id: CLIENT, name: 'Harbor Labs' } });
const API = { '/identity': { data: { business_name: 'Bright Studio' } }, '/settings': { data: {} } };
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;

async function search(page: Page, ctx: ReturnType<typeof studio>, at = '/settings.html') {
  await installApp(page, { api: { ...API, '/portal/context': ctx } });
  await page.goto(at);
  await page.locator('#dds-search').click();
  return page.locator('.dds-palette input');
}
const first = (page: Page) => page.locator('.dds-palette .res').first();

test.describe('Search finds Customer details at the studio’s level (builder 800)', () => {
  test('“Customer details” finds a place that opens Customers and says to pick a customer', async ({ page }) => {
    const input = await search(page, studio());
    await input.fill('Customer details');
    await expect(first(page).locator('.rl')).toHaveText('Customer details');
    await expect(first(page).locator('.rs')).toHaveText('Pick a customer to see theirs');
    await expect(first(page).locator('.s')).toHaveText('Customers');
    await expect(first(page)).toHaveAttribute('href', '/customers.html');
    await expect(first(page)).toHaveClass(/sel/);
    await expect(page.locator('.dds-palette .none')).toHaveCount(0);   // never "Nothing matches"
    await settled(page);
    await input.press('Enter');
    await page.waitForURL(/\/customers\.html$/);
  });

  test('“record”, “customer record” and “client details” find it first; “Monthly care” still finds its page', async ({ page }) => {
    const input = await search(page, studio());
    for (const q of ['record', 'customer record', 'client details']) {
      await input.fill(q);
      await expect(first(page).locator('.rl')).toHaveText('Customer details');
      await expect(first(page)).toHaveAttribute('href', '/customers.html');
    }
    await input.fill('Monthly care');
    await expect(first(page).locator('.rl')).toHaveText('Monthly care');
    await expect(first(page)).toHaveAttribute('href', '/care.html');
  });

  test('inside a client it still opens that client’s Customer details, with no pick line', async ({ page }) => {
    const input = await search(page, inClient(), `/settings.html?client=${CLIENT}`);   // a client's pages carry ?client=
    for (const q of ['Customer details', 'record', 'client details']) {
      await input.fill(q);
      await expect(first(page).locator('.rl')).toHaveText('Customer details');
      await expect(first(page)).toHaveAttribute('href', `/crm.html?client=${CLIENT}`);
      await expect(first(page).locator('.rs')).toHaveCount(0);
    }
  });
});

// Customers' People tab: a person on a customer opens that customer's page; anyone else their own
const CUSTOMERS = { data: [{ client_id: 'c-harbor', customer_site_id: 's-harbor', name: 'Harbor Labs', email: 'hello@harbor.example', status: 'active', project_id: null }] };
const PEOPLE = { data: [
  { id: 'p-1', name: 'Rhea Stone', email: 'rhea@harbor.example', phone: '', company: 'Harbor Labs', client_id: 'c-harbor' },
  { id: 'p-2', name: 'Theo Marsh', email: 'theo@marsh.example', phone: '', company: '', client_id: null },
], total: 2, limit: 100, offset: 0 };

test.describe('No “Open record” left on Customers (builder 800)', () => {
  test('the People tab: Customer details for someone on a customer, Details for anyone else', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studio(), '/studio/customers': CUSTOMERS, '/sales/contacts': PEOPLE } });
    await page.goto('/customers.html?tab=people');
    const rhea = page.locator('tr[data-person="p-1"] .rowact'), theo = page.locator('tr[data-person="p-2"] .rowact');
    await expect(rhea).toHaveText('Customer details');
    await expect(rhea).toHaveAttribute('href', '/crm.html?client=s-harbor');
    await expect(theo).toHaveText('Details');
    await expect(theo).toHaveAttribute('href', '/crm.html?contact=p-2&tab=details');
    await expect(page.locator('#listZone')).not.toContainText('Open record');
  });
});

test.describe('Help names the customer’s page Customer details (builder 800)', () => {
  test('a call is logged from someone’s Customer details', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studio() } });
    await page.goto('/help.html');
    const todos = page.locator('.body', { hasText: 'Log a call from' });
    await expect(todos).toContainText('Log a call from someone’s Customer details and “Follow up on” adds the to-do in the same step.');
    await expect(page.getByRole('main')).not.toContainText('someone’s record');
  });
});

// Home's Needs you: the money row's button now reads Customer details, longer than Open record
const NEEDS_ROW = { key: 'money:i1', kind: 'money', site_id: 's-harbor', client_id: 'c-harbor', name: 'Harbor Labs', what: 'invoice $1,600 is due today', when: 'Reminder went out today · no payment yet', verb: 'Customer details', href: '/crm.html?deal=d1' };
const HOME_API = {
  '/portal/context': studio(),
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
  '/agency/portfolio': { data: [] },
  '/agency/needs-you': { data: { rows: [NEEDS_ROW], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  '/agency/kits': { data: [] },
  '/studio/customers': CUSTOMERS,
};

test.describe('The longer words fit and read right (axe, light and dark)', () => {
  test('Home: a Needs you money row’s Customer details fits its row', { tag: '@layout' }, async ({ page }) => {
    await installApp(page, { api: HOME_API });
    await page.goto('/agency.html');
    const btn = page.locator('#needs .need .row a.rowact').first();
    await expect(btn).toHaveText('Customer details');
    await expect(btn).toHaveAttribute('href', '/crm.html?deal=d1');
    const box = await btn.boundingBox(), row = await page.locator('#needs .need .row').first().boundingBox();
    const width = page.viewportSize()?.width || 0;
    expect(box && row && box.x >= row.x - 0.5 && box.x + box.width <= row.x + row.width + 0.5 && box.x + box.width <= width).toBe(true);
    expect(await btn.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);   // the words are not cut off
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`search’s pick line, the People tab and Home’s Needs you: no serious findings, ${scheme}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'tablet', 'a computer and a phone');
      await page.emulateMedia({ colorScheme: scheme });
      const check = async (where: string, what: string) => {
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).include(where).analyze();
        const bad = r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(bad.map((v) => `${scheme} ${what} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      };
      const input = await search(page, studio());
      await input.fill('Customer details');
      await expect(first(page).locator('.rs')).toHaveText('Pick a customer to see theirs');
      await settled(page);
      await check('.dds-palette', 'search');
      await page.keyboard.press('Escape');
      await installApp(page, { api: { '/portal/context': studio(), '/studio/customers': CUSTOMERS, '/sales/contacts': PEOPLE } });
      await page.goto('/customers.html?tab=people');
      await expect(page.locator('tr[data-person="p-2"] .rowact')).toHaveText('Details');
      await check('#listZone', 'people');
      await installApp(page, { api: HOME_API });
      await page.goto('/agency.html');
      await expect(page.locator('#needs .need .row a.rowact').first()).toHaveText('Customer details');
      await check('#needs', isPhone(page) ? 'needs you, phone' : 'needs you');
    });
  }
});
