import { test, expect } from '@playwright/test';
import { installApp, pressButton, ALL_FEATURES, STUDIO_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 214: with a second person on the team, people are named by the name their seat carries,
// never by the start of their email ("info@" read "Info"), and each person sets their own in Settings,
// Team. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-12T20:00:00Z'); });

const ME = 'aaaaaaaa-0000-4000-8000-000000000001', MATE = 'aaaaaaaa-0000-4000-8000-000000000002';
const M1 = 'bbbbbbbb-0000-4000-8000-000000000001', M2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const members = (myName = '') => ({ data: [
  { id: M1, email: 'eric@studio.test', role: 'owner', status: 'active', user_id: ME, created_at: '2026-01-01T00:00:00Z', name: myName, display_name: myName || null },
  { id: M2, email: 'info@studio.test', role: 'account_manager', status: 'active', user_id: MATE, created_at: '2026-02-01T00:00:00Z', name: 'Maya Ortiz', display_name: 'Maya Ortiz' },
] });
const AGENCY_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'agency', upsell: null } };
const ME_ROW = { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'eric@studio.test', member_id: M1 } };

test('the Inbox names a request’s owner by their name, not the start of their email', async ({ page }) => {
  await installApp(page, { api: {
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, enquiries: [], client_messages: [
      { type: 'support', id: 's1', subject: 'Menu photos', status: 'open', priority: 'normal', assigned_to: MATE, project: '', project_id: '', client_id: 'c1', client: 'Corner Café', created_at: '2026-12-12T18:00:00Z', thread_key: 'support:s1', unread: true, needs_reply: true, href: '/crm.html' },
    ] } },
    '/agency/me': ME_ROW, '/agency/members': members(),
  } as never });
  await page.goto('/inbox.html#support');
  const everyone = page.locator('#supOwn [data-supown="all"]');
  await expect(everyone).toBeVisible();   // two people on the team: Mine and Everyone
  await pressButton(everyone);            // a teammate's request sits under Everyone
  await expect(page.locator('#rows .row', { hasText: 'Menu photos' }).locator('.asg')).toHaveText('Maya Ortiz');
  await expect(page.locator('#rows')).not.toContainText('Info');
});

test('Settings, Team: you set your own name; a teammate shows by theirs with their address under it', async ({ page }) => {
  const saved: unknown[] = [];
  await installApp(page, { api: {
    '/portal/context': AGENCY_CTX, '/agency/me': ME_ROW, '/agency/members': members(),
    [`PATCH /agency/members/${M1}`]: (sent: unknown) => { saved.push(sent); return { data: { id: M1, email: 'eric@studio.test', role: 'owner', status: 'active', display_name: 'Sam Rivers' } }; },
  } as never });
  await page.goto('/settings.html#team');
  const mate = page.locator(`#people [data-member="${M2}"]`);
  await expect(mate.locator('.who b')).toHaveText('Maya Ortiz');
  await expect(mate.locator('.who')).toContainText('info@studio.test');
  const mine = page.locator(`#people [data-member="${M1}"]`);
  const box = mine.locator('input[data-myname]');
  await expect(box).toBeVisible();
  await box.fill('Sam Rivers');
  await box.press('Tab');
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toEqual({ display_name: 'Sam Rivers' });
  await expect(mine.locator('.who b')).toHaveText('Sam Rivers');
});

// sales item 335: an owner sets a teammate's name too; someone who doesn't manage the team sets only their own
test('Settings, Team: an owner sets a teammate’s name; someone who doesn’t manage the team can’t', async ({ page }) => {
  const saved: unknown[] = [];
  const open = (me: unknown) => installApp(page, { api: { '/portal/context': AGENCY_CTX, '/agency/me': me, '/agency/members': members('Sam Rivers'),
    [`PATCH /agency/members/${M2}`]: (sent: unknown) => { saved.push(sent); return { data: { id: M2, email: 'info@studio.test', role: 'account_manager', status: 'active', display_name: 'Maya O.' } }; } } as never });
  await open(ME_ROW);
  await page.goto('/settings.html#team');
  const mate = page.locator(`#people [data-member="${M2}"]`), box = mate.getByLabel('Their name, for info@studio.test');
  await expect(box).toHaveValue('Maya Ortiz');
  await box.fill('Maya O.');
  await box.press('Tab');
  await expect.poll(() => saved).toEqual([{ display_name: 'Maya O.' }]);
  await expect(mate.locator('.who b')).toHaveText('Maya O.');
  await open({ data: { ...ME_ROW.data, role: 'support', email: 'info@studio.test', member_id: M2 } });
  await page.reload();
  await expect(page.locator(`#people [data-member="${M2}"] input[data-myname]`)).toHaveCount(1);
  await expect(page.locator(`#people [data-member="${M1}"] input[data-myname]`)).toHaveCount(0);
});
