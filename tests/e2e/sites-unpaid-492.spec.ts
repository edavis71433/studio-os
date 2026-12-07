import { test, expect } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 492: a client who owes the studio says so on their Sites card: an "Unpaid" mark
// with how many invoices are past due, how much and since when, linking to their record. The mark
// only says it; nothing is ever taken down by itself. Fixtures follow buildSites() in
// agency/sites.ts, as sites-address-361.spec.ts does. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-06T18:00:00Z'); });
const site = (over: Record<string, unknown>) => ({
  site_id: '', name: '', edition: 'presence', state: 'live', state_words: 'Live', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence_site', words: 'Site', status: 'active', term: '', renews: { kind: 'none', at: null } },
  team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
  tags: [], published_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null,
  ...over,
});
const ROWS = [
  site({ site_id: 's1', name: 'Bluebird Bakery', address: 'https://bluebird.example', unpaid: { count: 2, cents: 60000, since: '2026-11-03' } }),
  site({ site_id: 's2', name: 'Pine & Pour', address: 'https://pineandpour.example' }),
];
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };
const api = {
  '/portal/context': ctx,
  '/agency/sites': { data: ROWS, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
};

test('a client who owes the studio has an Unpaid mark on their card, with the invoices behind it', async ({ page }) => {
  await installApp(page, { api: api as never });
  await page.goto('/sites.html');
  const card = page.locator('.scard[data-site="s1"]');
  await expect(card.locator('.sunpaid .umark')).toHaveText('Unpaid');
  await expect(card.locator('.sunpaid a')).toHaveText('2 invoices past due, $600, since Nov 3');
  await expect(card.locator('.sunpaid a')).toHaveAttribute('href', '/crm.html?client=s1');
  await expect(page.locator('.scard[data-site="s2"] .sunpaid')).toHaveCount(0);
});

test('in the table, the name says Unpaid too', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the desktop table');
  await installApp(page, { api: api as never });
  await page.goto('/sites.html');
  await page.locator('#dispTable').click();
  await expect(page.locator('tr[data-row="s1"] td.name .umark')).toHaveText('Unpaid');
  await expect(page.locator('tr[data-row="s2"] td.name .umark')).toHaveCount(0);
});
