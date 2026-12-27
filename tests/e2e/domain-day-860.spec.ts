import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { headerAction } from './helpers/page-header';

// Builder item 860 (Dec 21 2026): the day a domain ends and the days left beside it are on one calendar. Sites read the
// day on this device and counted 24 hours at a time from now, and Domains counted from London's day, so in the evening
// "renews Jan 4" sat beside "In 13 days" on Dec 21. The server now sends the day and the count on the studio's own
// calendar (tests/presence/domain_day_860_test.mjs); this is what the two pages show. Names are made up.
const EVENING = '2026-12-22T05:30:00Z';   // 9:30 PM on Dec 21 in Burbank
const context = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const site = (over: Record<string, unknown>) => ({
  site_id: 'bakery', name: 'Corner Bakery', edition: 'presence', state: 'live', state_words: 'Live', address: 'https://bakery.example', domain: 'bakery.example', domain_registrar: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'none', at: null } }, team: [], tags: [], published_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-05T00:00:00Z',
  unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null, ...over,
});
async function sites(page: Page, over: Record<string, unknown>) {
  await pinClock(page, EVENING);
  await installApp(page, { api: { '/portal/context': context, '/agency/sites': { data: [site(over)], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } } } });
  await page.goto('/sites.html');
  return { card: page.locator('.sfacts .sfd'), band: page.locator('.sband .kpi[data-filter="domains"] .n') };
}

test.describe('item 860: read in Burbank in the evening', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('Sites: a domain that ends early on Jan 4 is 14 days away, on its card and in the band', async ({ page }) => {
    const { card, band } = await sites(page, { domain_expires_at: '2027-01-04T08:30:00Z' });   // an answer from before the server sent the day
    await expect(card).toHaveText('bakery.example, renews Jan 4, 2027');
    await expect(band).toHaveText('In 14 days · bakery.example');
  });
  test('Sites: one that ended this morning is “Today”, and still in the band', async ({ page }) => {
    const { card, band } = await sites(page, { domain_expires_at: '2026-12-21T15:00:00Z' });
    await expect(card).toHaveText('bakery.example, renews Dec 21');
    await expect(band).toHaveText('Today · bakery.example');
  });
});

test.describe('item 860: read from another part of the world, the studio’s own day still shows', () => {
  test.use({ timezoneId: 'Australia/Sydney' });
  const at = { domain_expires_at: '2027-01-05T04:00:00Z', domain_ends: '2027-01-04', domain_days: 14 };   // 8 PM on Jan 4 in Burbank, already Jan 5 in Sydney
  test('Sites', async ({ page }) => {
    const { card, band } = await sites(page, at);
    await expect(card).toHaveText('bakery.example, renews Jan 4, 2027');
    await expect(band).toHaveText('In 14 days · bakery.example');
  });
  test('Domains: the table, the panel and the download', async ({ page }) => {
    await pinClock(page, EVENING);
    const row = { domain: 'bakery.example', site_id: 'bakery', name: 'Corner Bakery', own: false, status: 'expiring', status_words: 'Expires in 14 days', tone: 'warn', days_left: 14, provider: 'Registrar A', expires_at: at.domain_expires_at, expires_on: at.domain_ends,
      checked_at: '2026-12-21T06:00:00Z', record: 'ok', padlock_until: null, checks: [], padlock_blocked: '', forward_checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null, access: null, mail_words: '', signed: null, hosted: true };
    await installApp(page, { api: { '/portal/context': context, '/agency/domains': { data: { domains: [row], builtin: [] }, partial: false },
      '/agency/domains/bakery': { data: { ...row, dns_host_full: '', where: {}, forwards: [], mail: null, history: [], statuses: [], all_checks: [], records: [], notes: {}, access: null, access_companies: [] } } } });
    await page.goto('/domains.html');
    const cell = page.locator('tr[data-domain="bakery.example"] td.when').first();
    await expect(cell).toContainText('Jan 4, 2027');
    await expect(cell).toContainText('In 14 days');
    const button = await headerAction(page, '#dlBtn'), save = page.waitForEvent('download');
    await button.click();
    const text = (await (await save).createReadStream().then(async (s) => { let t = ''; for await (const c of s) t += c; return t; }));
    expect(text).toContain('"2027-01-04"');
    await page.locator('tr[data-domain="bakery.example"] button.dom').click();
    await expect(page.locator('#dpBody')).toContainText('Jan 4, 2027 (in 14 days)');
  });
});
