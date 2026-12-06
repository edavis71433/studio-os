import { test, expect } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 377: "Don't count my visits on this device", on a hosted site's ⋯ menu on Sites. It
// opens the site with ?dds-nocount=1, and the site's own counter (lib/visits.ts) keeps that browser
// out of its numbers from then on. A site on its own host has no counter of ours, so no item.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-06T18:00:00Z'); });
const base = { edition: 'presence', state: 'live', state_words: 'Live', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2027-01-01T00:00:00Z' } },
  team: [], tags: [], published_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-05T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null };
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };

test('377: a hosted site’s menu offers to stop counting this device’s visits; a site on its own host doesn’t', async ({ page }) => {
  await installApp(page, { api: {
    '/portal/context': ctx,
    '/agency/sites': { data: [{ ...base, site_id: 's1', name: 'Bistro Nine', address: 'https://bistro.example/' }, { ...base, site_id: 's2', name: 'Garage Ten', edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: 'https://garage.example' }], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  } });
  await page.goto('/sites.html');
  await page.locator('.scard[data-site="s1"] [data-menu="s1"]').click();
  const item = page.getByRole('menuitem', { name: 'Don’t count my visits on this device' });
  await expect(item).toHaveAttribute('href', 'https://bistro.example/?dds-nocount=1');
  await expect(item).toHaveAttribute('target', '_blank');
  await page.keyboard.press('Escape');
  await page.locator('.scard[data-site="s2"] [data-menu="s2"]').click();
  await expect(page.getByRole('menuitem', { name: 'Don’t count my visits on this device' })).toHaveCount(0);
});
