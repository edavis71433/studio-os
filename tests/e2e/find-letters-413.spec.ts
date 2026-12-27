import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 413, by hand: "jose" typed in a list finds José, so a caller called Jose isn't taken for a stranger.
// Contacts, the menu's search, To-dos' "For who?" box, Customers and Invoices, typed into as a person does.
// tests/presence/find_letters_413_test.mjs asks every list and the server's own searches. Every name is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const id = (n: number) => `cccccccc-0000-4000-8000-00000000000${n}`;
const NAMES = ['José Núñez', 'Jose Vega', 'Marcus Bell'];
const PEOPLE = { data: NAMES.map((name, i) => ({ id: id(i + 1), name, email: `p${i + 1}@example.com`, phone: '', company: i ? '' : 'Café Luna', client_id: null, updated_at: '2026-12-01T10:00:00Z' })), total: 3 };
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

test.beforeEach(async ({ page }) => { await pinClock(page); });

test.describe('the studio’s searches find a name with or without its accents (sales item 413)', () => {
  test('Contacts: “jose nunez” finds José, and the name stays as it is written @touch', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/contacts': PEOPLE, '/sales/contacts/fields': { data: [] } } });
    await page.goto('/contacts.html');
    const rows = page.locator('#listZone [data-open]'), box = page.locator('#q');
    await expect(rows).toHaveCount(3);
    await box.fill('jose nunez');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('José Núñez');
    for (const typed of ['jose', 'josé']) { await box.fill(typed); await expect(rows).toHaveCount(2); }
    await box.fill('cafe luna');
    await expect(rows).toHaveCount(1);
    await box.fill('zebra');
    await expect(page.locator('#listZone')).toContainText('No contacts match “zebra”');
  });

  test('the menu’s search: what it found is bold in José too', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/search': { data: { partial: false, results: [
      { kind: 'contact', group: 'people', label: 'Jose Vega', sub: 'Contact', href: `/crm.html?contact=${id(2)}&tab=details` },
      { kind: 'contact', group: 'people', label: 'José Núñez', sub: 'Contact · Café Luna', href: `/crm.html?contact=${id(1)}&tab=details` },
    ] } } } });
    await page.goto('/agency.html');
    await page.locator('#dds-search').click();
    const pal = page.locator('.dds-palette');
    await pal.locator('input').fill('jose');
    await expect(pal.locator('.res:not(.ask) .rl')).toHaveText(['Jose Vega', 'José Núñez']);
    await expect(pal.locator('.res:not(.ask) .rl b')).toHaveText(['Jose', 'José']);
  });

  test('Switch site, on a page that doesn’t carry letters.js: typed before it is in, José is found once it is', async ({ page }) => {
    const sites = NAMES.map((name, i) => ({ site_id: id(i + 1), name, address: '', domain: null, state: 'live', state_words: 'Live', tags: [] }));
    await installApp(page, { api: { '/portal/context': { data: { ...STUDIO_CTX.data, landing: '/today.html', scope: { site_id: id(3), name: 'Marcus Bell' } } }, '/agency/sites': { data: sites } } });
    let send: () => void = () => {}; const held = new Promise<void>((r) => { send = r; });
    await page.route('**/letters.js', async (r) => { await held; await r.fallback(); });
    await page.goto(`/today.html?client=${id(3)}`);
    await page.locator('#dds-site-switch').click();
    const pop = page.locator('#dds-sites-pop'), rows = pop.locator('.list a.row .n');
    await expect(rows).toHaveCount(3);
    await pop.locator('#dds-sites-q').fill('jose');
    await expect(rows).toHaveText(['Jose Vega']);                    // the letters as typed until the file is in…
    send();
    await expect(rows).toHaveText(['José Núñez', 'Jose Vega']);      // …then both, with nothing typed again
    await expect(pop.locator('#dds-sites-q')).toBeFocused();
    await pop.locator('#dds-sites-q').fill('nunez');
    await expect(rows).toHaveText(['José Núñez']);
  });

  test('To-dos: “jose nunez” in the For who? box is José, and it says so before it saves', async ({ page }) => {
    const sent: unknown[] = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/tasks': { data: { items: [], done: [], now: 0 } }, '/sales/contacts': PEOPLE, '/studio/customers': { data: [] }, '/sales/deals': { data: [] } } });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), (route: Route) => {
      if (route.request().method() === 'GET') return route.fallback();
      sent.push(route.request().postDataJSON()); return route.fulfill(json({ data: { id: 't9' } }));
    });
    await page.goto('/todos.html');
    await page.locator('#addTitle').fill('Call back');
    await page.locator('#addWho').focus();
    await expect(page.locator('#whoList option')).toHaveCount(3);
    await page.locator('#addWho').fill('jose nunez');
    await expect(page.locator('#addSays')).toHaveText('Saves as “Call back”, for José Núñez.');
    await page.locator('#addGo').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ title: 'Call back', contact_id: id(1) });
  });

  test('Customers and Invoices: “nunez” leaves José’s row', async ({ page }) => {
    const row = (n: number, person: string) => ({ id: id(n), number_label: `#000${n}`, title: 'Website work', person, business: '', amount_cents: 100000, status: 'open', state: 'upcoming', not_sent: false, due_date: '2026-12-30', issued_at: '2026-12-01T10:00:00Z', paid_at: null, has_link: true });
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': { data: { today: '2026-12-22', partial: false, items: NAMES.map((n, i) => row(i + 1, n)) } },
      '/studio/customers': { data: NAMES.map((name, i) => ({ client_id: id(i + 1), name, email: `p${i + 1}@example.com` })) } } });
    await page.goto('/invoices.html');
    await expect(page.locator('#ilist')).toContainText('Marcus Bell');
    await page.locator('#find').fill('nunez');
    await expect(page.locator('#ilist')).not.toContainText('Marcus Bell');
    await expect(page.locator('#ilist')).toContainText('José Núñez');
    await page.goto('/customers.html');
    await expect(page.getByText('Marcus Bell').first()).toBeVisible();
    await page.getByRole('searchbox').first().fill('nunez');
    await expect(page.getByText('Marcus Bell')).toHaveCount(0);
    await expect(page.getByText('José Núñez').first()).toBeVisible();
  });
});
