import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import SAYS from './helpers/next-step-truths.json';

// Sales item 399 (the live checks of Dec 22 2026): Home kept "accepted your proposal — send the agreement" from the
// day the agreement went out until the day it was signed. Its row goes when the agreement does, and a yes to a
// proposal whose agreement went in the same link is news under the bell's Updates, never something that needs them.
// The answers are the server's own (helpers/next-step-truths.json, written by
// tests/presence/next_step_truths_400_test.mjs, which fails when they are not what the server says). Made-up names.
test.use({ timezoneId: 'America/Los_Angeles' });   // the bell says when in the browser's own zone, and GitHub's machines stand in London's
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-19T20:00:00Z', { ticking: true }); });

const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const list = (says: { total: number; rows: unknown[] }, update_notices: unknown[] = []) => ({ data: { rows: says.rows, more: 0, rest: [], total: says.total, empty_line: '', partial: false, own_site: true, snooze_ready: true, next_by_site: {}, next_by_client: {}, snoozed: [], update_notices, news: [] } });
const openHome = async (page: Page, needs: () => unknown) => {
  await installApp(page, { api: {
    '/portal/context': CTX, '/agency/needs-you': needs,
    '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], client_messages: [], enquiries: [], notices: [] } },
    '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
    '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] }, '/sales/deals': { data: [] },
    '/sales/setup': { data: { hidden: true, shows: false, done: 7, total: 7, left: 0, steps: [], next: [] } },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 10000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
    '/sales/my-tasks': { data: { items: [], total: 0, now: 0 } }, '/sales/receivables': { data: { items: [], paid: [], buckets: {}, total_cents: 0, overdue_cents: 0, processing_cents: 0 } },
  } });
  await page.goto('/agency.html');
};

test('399: Home asks for the agreement until it goes out, and then for nothing on that deal @layout', async ({ page }) => {
  let sent = false;
  await openHome(page, () => list(sent ? SAYS.sent : SAYS.accepted));
  const needs = page.locator('#needs');
  await expect(needs.locator('#qt-needs')).toHaveText('Needs you 1');
  await expect(needs).toContainText('They said yes. Write the agreement.');
  await expect(needs.getByRole('link', { name: /Check and send/ }).first()).toHaveAttribute('href', SAYS.accepted.rows[0].href);
  sent = true; await page.reload();
  await expect(needs.locator('#qt-needs')).not.toHaveText(/1/);
  await expect(needs).not.toContainText(/agreement/i);
});

test('399: a yes whose agreement went in the same link is news on the bell, with whose move it is', async ({ page }) => {
  await openHome(page, () => list(SAYS.together, [{ id: '4a1f0c52-7f0e-4c0e-9a3b-6f1f4f6f0399', created_at: '2026-12-19T18:00:00Z', ...SAYS.news }]));
  await expect(page.locator('#needs')).not.toContainText(/agreement/i);
  await page.locator('#dds-bell').click();
  const pop = page.locator('.dds-bell-pop');
  await pop.getByRole('tab', { name: 'Needs you' }).click();
  await expect(pop.locator('.body')).toHaveText('Nothing needs you right now.');
  await pop.getByRole('tab', { name: 'Updates' }).click();
  const row = pop.locator('.body a.row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Proposal accepted — Bakery site');
  await expect(row).toContainText('The client accepted your proposal. The agreement is with them to sign.');
  await expect(row.locator('.when')).toHaveText('Today, 10:00 AM');
  await expect(row).toHaveAttribute('href', SAYS.news.href);
});
