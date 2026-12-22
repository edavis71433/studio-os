import { test, expect } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder 629: Sites' ⋯ menu marks a site as the studio's own, and takes the mark off.
// The server's half is tests/presence/studio_own_629_test.mjs.
const OWN = '0b1c0000-0000-4000-8000-000000000001';
const row = (over = {}) => ({
  site_id: OWN, name: 'Bright Studio main site', edition: 'presence', state: 'not_live', state_words: 'Not live yet', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: null }, team: [], tags: [], published_at: null, updated_at: '2026-12-05T00:00:00Z',
  unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: 'draft', copied: null, no_owner: true, studio_own: false, owner: null, transfer: null, ...over,
});
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };

test('Sites: a site is marked as the studio’s own, and unmarked', async ({ page }) => {
  const sent: unknown[] = [];
  let own = false;
  await installApp(page, { api: { '/portal/context': CTX,
    'GET /agency/sites': () => ({ data: [row({ studio_own: own, no_owner: !own })], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, can_people: true, trash: [], trash_days: 90 }),
    [`PATCH /agency/clients/${OWN}`]: (b: { studio_own: boolean }) => { sent.push(b); own = b.studio_own; return { data: { site_id: OWN, status: 'active', studio_own: own } }; },
  } as never });
  await pinClock(page, '2026-12-13T18:00:00Z');
  await page.goto('/sites.html');
  const card = page.locator(`.scard[data-site="${OWN}"]`), more = card.getByRole('button', { name: /^More for/ }), item = (n: string) => page.getByRole('menuitem', { name: n });
  await expect(card).toContainText('No owner yet');
  await more.click();
  await expect(item('Invite the owner')).toBeVisible();
  await item('This is my own site').click();
  await expect(card).toContainText('Your own site, not a client’s.');
  await expect(card).not.toContainText('No owner yet');
  await more.click();
  for (const gone of ['Invite the owner', 'Customer details', 'Client is leaving', 'This is my own site']) await expect(item(gone)).toHaveCount(0);
  await expect(item('Move to trash')).toBeVisible();
  await item('This is a client’s site').click();
  await expect(card).toContainText('No owner yet');
  expect(sent).toEqual([{ studio_own: true }, { studio_own: false }]);
});
