import { test, expect, type Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Small back-office words, Dec 6 2026 (backoffice-dec-6). Builder item 598: Changes said "8:08 PM to
// 8:08 PM", and "97 changes" over a list of "76 changes shown"; Health showed a crash today as
// "12:27 AM" with no day. Builder item 635: a save that failed on a dropped request showed the
// browser's own words, "Failed to fetch". Every name below is made up.
const NOW = '2026-11-15T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const S1 = '11111111-1111-4111-8111-111111111111';
const item = (over: Record<string, unknown>) => ({ id: '', at: NOW, from: null, site_id: S1, area: 'website', who: 'Eric', who_note: '', side: 'studio', text: 'changed the opening hours', detail: '', where: 'Website', go: null, count: 1, key: 'k', site: 'Bluebird Bakery', ...over });
const DAYS = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'].map((day) => ({ day, studio: 2, client: 1, auto: 0 }));
const WEEK = (total: number) => ({ days: DAYS, total, went_live: 1, by_side: { studio: total, client: 0, auto: 0 }, people: [{ who: 'Eric', who_note: '', side: 'studio', count: total }], site_count: 1, sites: [{ site_id: S1, count: total, name: 'Bluebird Bakery' }] });
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }, { key: 'changes', label: 'Changes', href: '/changes.html', hidden: true }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const studioContext = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };

async function openChanges(page: import('@playwright/test').Page, items: unknown[], total: number) {
  await installApp(page, { api: { '/portal/context': studioContext, '/agency/sites': { data: [], partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/change-log(\?.*)?$/, (route: Route) => {
    const area = new URL(route.request().url()).searchParams.get('area');
    return route.fulfill(json({ data: { items: area ? items.filter((i) => (i as { area: string }).area === area) : items, next_before: null, sites: { [S1]: 'Bluebird Bakery' }, week: WEEK(total), can_people: true } }));
  });
  await page.goto('/changes.html');
}

test.describe('Back-office words, Dec 6 (builder items 598, 635)', () => {
  test('598: Changes says “at 8:08 PM” for a run within a minute, and how many of the week’s changes are shown', async ({ page }) => {
    await openChanges(page, [
      item({ id: 'event:1', at: '2026-11-15T16:08:40Z', from: '2026-11-15T16:08:05Z', count: 3 }),
      item({ id: 'event:2', at: '2026-11-15T15:20:00Z', from: '2026-11-15T15:10:00Z', count: 2, area: 'photos', text: 'added 2 photos' }),
      item({ id: 'event:3', at: '2026-11-14T09:00:00Z' }),
    ], 9);
    const rows = page.locator('li.ch');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).locator('.s')).toHaveText('Website · at 4:08 PM');
    await expect(rows.nth(1).locator('.s')).toHaveText('Website · 3:10 PM to 3:20 PM');
    await expect(rows.nth(2).locator('.s')).toHaveText('Website · 9:00 AM');
    await expect(page.locator('.fbar .count')).toHaveText('6 of this week’s 9 changes shown');
    // with a filter on, the week's number isn't the list's: it says only what is shown
    await page.locator('.fbar [data-area="photos"]').click();
    await expect(page.locator('li.ch')).toHaveCount(1);
    await expect(page.locator('.fbar .count')).toHaveText('2 changes shown');
  });

  test('598: every one of the week’s changes shown says All', async ({ page }) => {
    await openChanges(page, [item({ id: 'event:1', at: '2026-11-15T16:08:00Z', count: 2 }), item({ id: 'event:2', at: '2026-11-15T10:00:00Z' })], 3);
    await expect(page.locator('.fbar .count')).toHaveText('All this week’s 3 changes shown');
  });

  test('598: Health dates a crash from today too', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': { data: { overall: 'attention', areas: [{ key: 'crashes', label: 'Server crashes', state: 'attention', detail: '2 crashes.' }],
      recent_crashes: [{ what: 'POST /site', said: 'TypeError: x', at: '2026-11-15T17:58:00Z' }, { what: 'GET /portal/context', said: 'RangeError: y', at: '2026-11-14T09:15:00Z' }] } } } });
    await page.goto('/admin-health.html');
    // builder item 360 (PR 651): the crash list is behind the scenes, on Health's second tab
    await page.getByRole('tab', { name: /Behind the scenes/ }).click();
    const list = page.getByRole('region', { name: 'Newest crashes' });
    await expect(list.locator('li .when')).toHaveText(['Today, 5:58 PM', 'Nov 14, 9:15 AM']);
  });

  test('635: a save on a dropped request says so in plain words, never the browser’s', async ({ page }) => {
    const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
    const SETTINGS = { enabled: false, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, calendar: { on: false }, deposits: { on: false, why: 'connect_off', say: 'Deposits aren’t available yet.', connect_ready: false, account: null } };
    await installApp(page, { api: {
      '/portal/context': CTX,
      '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Harbor Test', description: 'Hello' }, location: { city: 'Burbank' } } },
      '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
      '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
      '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
      '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
      '/bookings/settings': { data: SETTINGS }, '/bookings/types': { data: { types: [] } }, '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0 } },
    } as never });
    let dropped = 0;
    await page.route(/\/functions\/v1\/presence\/bookings\/settings$/, (route: Route) => {
      if (route.request().method() === 'PUT') { dropped++; return route.abort('failed'); }
      return route.fallback();
    });
    await page.goto('/presence.html#bookings');
    await page.locator('#view-bookings .bk-enabled').check();
    await expect.poll(() => dropped).toBeGreaterThan(0);
    const toast = page.locator('.toast, .dds-toast').filter({ hasText: 'Check your connection' }).first();
    await expect(toast).toHaveText(/This change didn’t reach Studio OS, so it isn’t saved yet\. Check your connection and try again\./);
    await expect(page.locator('body')).not.toContainText(/Failed to fetch|Load failed|NetworkError/);
  });
});
