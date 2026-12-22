import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 853 (Dec 21 2026 live check): at 5:44 PM in Burbank a client's Home said "Yesterday" for lines the
// studio's Home called "Today". It read Home's list without saying which day it was, and so did Plan my week (no clock)
// and Sites (neither). Each asks by this device's own day and clock now, as Home does. The stand-ins say today's words
// only to a page that does; the server's half is tests/presence/home_day_853_test.mjs. Every name is made up.
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', NAME = 'Harbor Lane Bakery';
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const STUDIO = (over: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, scope: null, ...over,
} });
const SITE = { site_id: CLIENT, name: NAME, edition: 'presence', status: 'live', archived: false, tags: [], owner: 'owner@studio.example', assigned: [], domain: null, unpublished_changes: false, last_published_at: '2026-11-01T00:00:00Z', last_change_at: null, state: 'live', state_words: 'Live' };

/** Home's list as the server answers it: by the day and clock on the address, and by London's day without them. */
async function open(page: Page, path: string, right: string, over: Record<string, unknown> = {}) {
  const asked: string[] = [];
  await pinClock(page, '2026-12-22T01:44:00Z');   // 5:44 PM on Dec 21 in Burbank, 8:44 PM in New York
  await installApp(page, { api: { '/portal/context': STUDIO(over), '/crm/record': { data: { identity: { customer_site_id: CLIENT } } } } as never });
  const say = (route: Route) => { const q = new URL(route.request().url()).search.slice(1); asked.push(q); return q === right; };
  const money = (on: boolean) => (on ? 'invoice $600 is due today' : 'invoice $600 is overdue by 1 day');
  await page.route(/\/functions\/v1\/presence\/agency\/sites(\/|$|\?)/, (route) => route.fulfill(json({ data: [SITE], partial: false, can_open: true })));
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/[^/]+\/do-next(\/decide)?(\?|$)/, (route) => {
    const on = say(route), done = route.request().method() === 'POST';
    const items = [{ key: 'message:1', source: 'needs', title: 'Sent you a message', sub: on ? 'Today' : 'Yesterday', verb: 'Reply', href: '/inbox.html', home: true },
      ...(done ? [] : [{ key: 'reviews:pending', source: 'reviews', title: 'Approve a new review', sub: 'None shows on their site until you do.', verb: 'Review', href: `/presence.html?client=${CLIENT}#reviews` }])];
    return route.fulfill(json({ data: { items, more: 0, needs: 1, decided: [] } }));
  });
  await page.route(/\/functions\/v1\/presence\/agency\/week(\?|$)/, (route) => {
    const days = [0, 1, 2, 3, 4, 5, 6].map((n) => ({ day: `2026-12-${21 + n}`, count: n ? 0 : 1 }));
    return route.fulfill(json({ data: { today: '2026-12-21', end: '2026-12-27', late: 0, total: 1, partial: false, text: '', on_home: 1, days: [{ day: 'late', count: 0 }, ...days], clients: [{ key: `site:${CLIENT}`, site_id: CLIENT, client_id: 'c1', name: NAME, own: false, first: true, why: 'An invoice due today', items: [{ key: 'money:1', kind: 'money', what: money(say(route)), verb: 'Resend', href: '/crm.html', day: '2026-12-21', when: 'today', late_days: 0 }] }] } }));
  });
  await page.route(/\/functions\/v1\/presence\/agency\/needs-you(\?|$)/, (route) => {
    if (route.request().url().includes('only=total')) return route.fulfill(json({ data: { total: 1, partial: false } }));   // the bell's number
    const row = { key: 'money:1', kind: 'money', site_id: CLIENT, client_id: 'c1', name: NAME, what: money(say(route)), when: 'No payment yet', verb: 'Resend', href: '/crm.html' };
    return route.fulfill(json({ data: { rows: [row], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, next_by_site: { [CLIENT]: row }, next_by_client: {} } }));
  });
  await page.goto(path);
  return asked;
}

for (const [where, timezoneId, right] of [['Burbank', 'America/Los_Angeles', 'today=2026-12-21&tzo=480'], ['New York', 'America/New_York', 'today=2026-12-21&tzo=300']] as const) {
  test.describe(`853: the evening of Dec 21, from ${where}`, () => {
    test.use({ timezoneId });

    test('a client’s Home says Today, and still does once something is marked done', async ({ page }) => {
      const asked = await open(page, `/today.html?client=${CLIENT}`, right, { scope: { site_id: CLIENT, name: NAME } });
      const line = page.locator('#do-next .dn-list li').first();
      await expect(line).toContainText('Today');
      await page.getByRole('button', { name: 'Done: Approve a new review' }).click();
      await expect(page.locator('#do-next .dn-list li')).toHaveCount(1);
      await expect(line).toContainText('Today');
      expect(asked).toEqual([right, right]);
    });

    test('Plan my week and Sites call an invoice due today due today', async ({ page }) => {
      const week = await open(page, '/week.html', right);
      await expect(page.locator('.thing .what')).toHaveText('invoice $600 is due today');
      expect(week).toEqual([right]);
      const sites = await open(page, '/sites.html', right);
      await expect(page.locator('#needsHost .tw')).toHaveText('invoice $600 is due today');
      expect(new Set(sites)).toEqual(new Set([right]));
    });
  });
}
