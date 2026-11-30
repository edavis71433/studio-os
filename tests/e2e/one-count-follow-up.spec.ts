import { test, expect } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Found on the Nov 30 live check of batch three (builder item 517 and sales item 231, follow-up):
// Analytics' "Needs attention 2" was a different set from Home's and Sites' "Needs you 3", and Home's
// greeting chips added up to 6 of 7 (only the first three kinds had a chip). Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });

const studioCtx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', S2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', S3 = 'cccccccc-3333-4333-8333-cccccccccccc';
const row = (key: string, kind: string, site: string | null, name: string, what: string) => ({ key, kind, site_id: site, client_id: null, name, what, when: 'Today', verb: 'Open', href: '/agency.html' });
const needsYou = (rows: Array<Record<string, unknown>>) => ({ data: {
  rows, more: 0, rest: [], total: rows.length, empty_line: '', partial: false, own_site: true,
  next_by_site: Object.fromEntries(rows.filter((r) => r.site_id).map((r) => [r.site_id, { what: r.what, verb: r.verb, href: r.href, kind: r.kind }])),
  next_by_client: {}, client_sites: [],
} });
const NEEDS = needsYou([
  row('enquiry:e1', 'enquiry', S1, 'Alder Plumbing', 'new enquiry from Sam'),
  row('booking:b1', 'booking', S2, 'Birch Bakery', 'Kim asked for a tasting: waiting for a yes'),
  row('publish:s3', 'publish', S3, 'Cedar Dental', 'changes are sitting unpublished'),
  row('enquiry:e2', 'enquiry', S1, 'Alder Plumbing', 'new enquiry from Lee'),
  row('account:crashes', 'account', null, 'The server', '6 things crashed since yesterday'),
]);

test.describe('Analytics counts what needs you from Home’s own list (item 517 follow-up)', () => {
  const site = (id: string, name: string, needs_attention: boolean) => ({ site_id: id, name, draft_live: 'live', site_state: 'live', leads_waiting: 0, needs_attention, plan_status: 'active', visitors: 3 });
  const PF = { data: { headline: 'Across 3 sites, here’s what stands out.', client_count: 3, insights: [], websites: [site(S1, 'Alder Plumbing', true), site(S2, 'Birch Bakery', false), site(S3, 'Cedar Dental', false)] } };
  const ROSTER = { data: [{ site_id: S1, name: 'Alder Plumbing', edition: 'presence', status: 'live' }, { site_id: S2, name: 'Birch Bakery', edition: 'presence', status: 'live' }, { site_id: S3, name: 'Cedar Dental', edition: 'presence', status: 'live' }] };
  const tileOf = (page: import('@playwright/test').Page, title: string) => page.locator('#portfolioStats').locator('.stat, .tile, div').filter({ has: page.getByText(title, { exact: true }) }).first();

  test('the tile names the same sites Home and Sites do', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studioCtx, '/analytics/portfolio': PF, '/agency/portfolio': ROSTER, '/agency/needs-you': NEEDS } as never });
    await page.goto('/analytics.html');
    await expect(page.locator('#portfolioStats')).toContainText('Needs you');
    await expect(tileOf(page, 'Needs you')).toContainText('3');
    await expect(tileOf(page, 'Needs you')).toContainText('sites on Home’s list');
    await expect(page.locator('#portfolioStats')).not.toContainText('Needs attention');
  });

  test('without Home’s list it keeps its own count, under its own name', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studioCtx, '/analytics/portfolio': PF, '/agency/portfolio': ROSTER } as never });
    await page.route(/\/functions\/v1\/presence\/agency\/needs-you/, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/analytics.html');
    await expect(tileOf(page, 'Needs attention')).toContainText('1');
  });
});

test.describe('Home’s greeting chips add up to its total (sales 231 follow-up)', () => {
  test('a chip for every kind, the crash row’s too', async ({ page }) => {
    await installApp(page, { api: {
      '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
      '/agency/portfolio': { data: [], counts: { customers: 3, sites: 3 } },
      '/agency/needs-you': NEEDS,
      '/agency/kits': { data: [] }, '/studio/customers': { data: [] },
    } as never });
    await page.goto('/agency.html');
    await expect(page.locator('#heroSub')).toContainText('5 things need you');
    const chips = page.locator('#heroChips button.hchip');
    await expect(chips).toHaveCount(4);   // to reply to, booking to confirm, site to publish, account item
    const nums = (await chips.locator('.hn').allTextContents()).map(Number);
    expect(nums.reduce((a, b) => a + b, 0)).toBe(5);
  });
});
