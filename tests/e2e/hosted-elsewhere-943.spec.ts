import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV } from './helpers/app';

// Builder items 943 to 947 (the Dec 22 grades): what the app says about a client whose website is on somebody
// else's host. The words and numbers themselves are held on the real routes in
// tests/presence/report_elsewhere_943_test.mjs and its neighbours; here, what the pages do with them.
// Fake names only.

const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', NONE = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', TWO = 'cccccccc-3333-4333-8333-cccccccccccc';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const toast = (page: Page) => page.locator('.dds-toast').last();
const noSideScroll = async (page: Page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'the page must not scroll sideways').toBeLessThanOrEqual(1);
};
// an ordinary customer's plan carries no website here (commerce/editions.ts business_os_only)
const NO_WEBSITE_PLAN = ['connected', 'ai', 'relationship', 'reports', 'client_portal'];
const SCOPED = { data: { site_role: 'business_owner', edition: 'monitor', edition_key: 'business_os_only', edition_name: 'Business OS', edition_features: NO_WEBSITE_PLAN, is_agency: true, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV, scope: { site_id: CLIENT, name: 'Harbor Bakery' } } };
const REPORT = {
  enabled: true, note: '', last_month: null, last_result: null, tries: null, blocked: null, updated_by: null, updated_at: null, note_max: 600, next_month: '2026-12',
  pdf: true, ai_checks: false, ai_month: null, ai_result: null, ai_tries: null, ai_questions: 7, ai_cost: 'About 42 cents a month for 7 questions',
  parts_off: [], cc: [], copy_to: null, quiet_min: null, propose: { mode: 'off', text: '', pick: null, log: [] },
  to: 'jo@harborbakery.example', client_name: 'Jo Ortiz', me: 'eric@studio.example', cc_max: 4, cc_blocked: {}, quiet_default: 30, propose_max: 400, propose_next: null, propose_options: [],
  parts: [['watched', 'What we watched'], ['google', 'On Google'], ['maps', 'On Google Maps'], ['ai', 'AI answers'], ['reviews', 'Reviews'], ['health', 'Website health']].map(([key, words]) => ({ key, words })), watched: true, live: true,
};

async function openReport(page: Page, state: Record<string, unknown> = {}) {
  const puts: unknown[] = [];
  await installApp(page, { api: { '/identity': { data: { site_id: CLIENT, business_name: 'Harbor Bakery', email: 'hello@harborbakery.example' } }, '/settings': { data: { industry_key: 'generic' } }, '/portal/context': SCOPED } as never });
  await page.route(/\/functions\/v1\/presence\/report\/monthly$/, (route) => {
    if (route.request().method() !== 'PUT') return route.fulfill(json({ data: { ...REPORT, ...state } }));
    const b = route.request().postDataJSON() as { parts_off?: string[] }; puts.push(b);
    if ((b.parts_off || []).includes('watched')) return route.fulfill(json({ error: 'bad_request', message: 'Leave “What we watched” in: some months the other parts have nothing to say.' }, 400));
    return route.fulfill(json({ data: { ...REPORT, ...state, ...b } }));
  });
  await page.route(/\/functions\/v1\/presence\/report\/monthly\/preview$/, (route) => route.fulfill(json({ data: { sent_to: 'eric@studio.example' } })));
  await page.goto(`/settings.html?client=${CLIENT}#report`);
  await expect(page.locator('#report')).toBeVisible();
  return puts;
}

test.describe('Settings, Monthly report for a website on its own host (builder item 943)', () => {
  test('the card is there on a plan with no website here, with what is watched and its preview @layout', async ({ page }) => {
    const puts = await openReport(page);
    const sec = page.locator('#report');
    await expect(page.locator('#cards [data-card="report"]')).toHaveCount(1);
    await expect(sec.locator('#reportHow')).toContainText('the days their website answered, its padlock, and when its domain renews');
    await expect(sec.locator('#reportQuietRow')).toBeHidden();      // nothing counts its visits, so no month is quiet
    await expect(sec.locator('#reportNext')).toHaveText('Next one: January 4 to 6 · to 1 person');
    await expect(sec.locator('#reportIn button')).toHaveText(['What we watched', 'On Google', 'On Google Maps, off', 'AI answers, off', 'Reviews', 'Website health']);
    // the one part that always has something to say stays: the server's answer, and the part goes back in
    await sec.getByRole('button', { name: 'What we watched' }).click();
    await expect(toast(page)).toContainText('Leave “What we watched” in');
    await expect(sec.getByRole('button', { name: 'What we watched' })).toHaveAttribute('aria-pressed', 'true');
    await sec.getByRole('button', { name: 'On Google', exact: true }).click();
    await expect(toast(page)).toContainText('On Google is left out of the report.');
    expect(puts).toEqual([{ parts_off: ['watched'] }, { parts_off: ['google'] }]);
    await sec.getByRole('button', { name: 'Send me a preview' }).click();
    await expect(sec.locator('#reportMsg')).toContainText('Sent to eric@studio.example');
    await noSideScroll(page);
  });

  test('a customer with no website: the card says so, and names nobody it would go to', async ({ page }) => {
    await openReport(page, { blocked: 'no_website' });
    const sec = page.locator('#report');
    await expect(sec.locator('#reportWarn')).toHaveText('This client can’t get the report: there’s no website address on their record. If they have one, add it there.');
    await expect(sec.locator('#reportNext')).toHaveText('');
    await expect(sec.locator('#reportTo li.main')).toContainText('jo@harborbakery.example · on their record');   // their email is fine
  });
});

test.describe('Settings, Monthly reports for every client (builder item 943)', () => {
  test('a customer with no website is left out of “everyone”, and the card says so @layout', async ({ page }) => {
    const row = (site_id: string, name: string, blocked: string | null) => ({ site_id, name, who: 'Jo', email: 'jo@client.example', enabled: false, blocked, more: 0, copy: false, propose: 'off', last: null, live: true });
    const asked: Array<string | null> = [];
    await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Studio', email: 'hello@example.com' } }, '/settings': { data: { industry_key: 'generic' } }, '/portal/context': { data: { ...SCOPED.data, edition: 'presence', edition_features: [...NO_WEBSITE_PLAN, 'website'], scope: null } } } as never });
    await page.route(/\/functions\/v1\/presence\/agency\/monthly-reports$/, (route) => route.fulfill(json({ data: { rows: [row(CLIENT, 'Harbor Bakery', null), row(TWO, 'Hill Florist', null), row(NONE, 'Pat Logo', 'no_website')], can_change: true } })));
    await page.route(/\/functions\/v1\/presence\/report\/monthly$/, (route) => { asked.push(route.request().headers()['x-dds-scope-site'] || null); return route.fulfill(json({ data: { enabled: true } })); });
    await page.goto('/settings.html#reports');
    const sec = page.locator('#reports'), none = sec.locator(`[data-report="${NONE}"]`);
    await expect(none.locator('.rpill')).toHaveText('No website address');
    await expect(none.locator('.rgo')).toHaveText('Add it →');
    await expect(none.locator('.rgo')).toHaveAttribute('href', new RegExp('/crm.html\\?client=' + NONE));
    await expect(sec.locator('#reportsNote')).toContainText('1 client has no website address on their record, so they’re left out.');
    await none.locator('.sw').dispatchEvent('click');   // the switch is marked off-limits, so press it past Playwright's own check
    await expect(toast(page)).toContainText('It can’t go out: there’s no website address on their record.');
    await sec.getByRole('button', { name: 'Switch on everyone who can get it' }).click();
    await expect(toast(page)).toContainText('On for 2 more clients. 1 client has no website address on their record, so they’re left out.');
    expect(asked).toEqual([CLIENT, TWO]);
    await noSideScroll(page);
  });
});
