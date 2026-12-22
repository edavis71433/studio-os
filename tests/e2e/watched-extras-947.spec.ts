import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 947, for an A. The company that hosts a client's website renews its padlock, and nobody knew when that
// hadn't happened until visitors met a warning. The daily round reads the day off the website itself now
// (tests/presence/padlock_ends_947_test.mjs); this is how Domains says it. And in the client's portal such a website had
// two frames for a picture that nothing here can make: an empty browser window and an empty phone. Fake names only.
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', DOMAIN = 'cedar.example';
const context = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const ROW = { domain: DOMAIN, site_id: CLIENT, name: 'Cedar Salon', own: false, status: 'elsewhere', status_words: 'Hosted elsewhere', tone: 'quiet', days_left: 222, provider: 'GoDaddy.com, LLC', expires_at: '2027-08-01T20:00:00Z', expires_on: '2027-08-01',
  checked_at: '2026-12-22T12:00:00Z', record: 'ok', padlock_until: null as string | null, checks: [], padlock_blocked: '', forward_checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null, access: null, mail_words: null, hosted: false };
const PANEL = { ...ROW, dns_host_full: 'GoDaddy', where: { registrar: 'GoDaddy.com, LLC', dns_host: 'GoDaddy', records_at: null, renew_at: { company: 'GoDaddy', sign_in: 'https://sso.godaddy.com/', path: 'Renewals & Billing' } },
  forwards: [], mail: null, history: [], statuses: [], all_checks: [], records: [], notes: {}, access_companies: [], can_manage: true };
async function open(page: Page, over: Record<string, unknown>) {
  await pinClock(page, '2026-12-22T20:00:00Z');
  await installApp(page, { api: { '/portal/context': context, '/agency/domains': { data: { domains: [{ ...ROW, ...over }], builtin: [] }, partial: false }, [`/agency/domains/${CLIENT}`]: { data: { ...PANEL, ...over } } } } as never);
  await page.goto(`/domains.html?domain=${CLIENT}`);
  await expect(page.locator('#dpRegH')).toBeVisible();
  return { panel: page.locator('#dpanel'), row: page.locator(`tr[data-domain="${DOMAIN}"]`) };
}

test.describe('947: the padlock of a website on its own host is about to end', () => {
  test('Domains says when, who renews it, and what visitors see without one @layout @touch', async ({ page }) => {
    const { panel, row } = await open(page, { status: 'padlock', status_words: 'Padlock ends in 10 days', tone: 'warn', padlock_until: '2027-01-01T20:00:00Z' });
    await expect(panel.locator('#dpPadlock')).toHaveText('Its padlock ends in 10 days. Without one, visitors see a warning in place of the website. The company that hosts the website renews it, usually weeks before, so ask them about it.');
    await expect(panel).toContainText('Padlock ends in 10 days');
    await expect(row).toContainText('Ends in 10 days');
    // it needs attention; the domain itself isn't running out, so it isn't counted among those that are
    await expect(page.locator('[data-filter="attention"]')).toHaveText(/^Needs attention\s*1$/);
    await expect(page.locator('[data-filter="expiring"]')).toHaveText(/^Expiring\s*0$/);
    await expect(page.locator('[data-filter="waiting"]')).toHaveText(/^Waiting on records\s*0$/);
    const top = async (name: string) => Math.round((await panel.getByRole('button', { name, exact: true }).boundingBox())!.y);
    expect(await top('Close'), 'Close stands beside Check now, however long the words before them').toBe(await top('Check now'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
  });

  test('with months to go it has its day, and one that couldn’t be read is their host’s as before', async ({ page }) => {
    let { panel, row } = await open(page, { padlock_until: '2027-03-21T20:00:00Z' });
    await expect(panel.locator('#dpPadlock')).toHaveCount(0);
    await expect(panel.locator('dl.dp-kv')).toContainText('Padlock untilMar 21, 2027');
    await expect(row).toContainText('Mar 21, 2027');
    ({ panel, row } = await open(page, {}));
    await expect(panel.locator('#dpPadlock')).toHaveCount(0);
    await expect(panel.locator('dl.dp-kv')).toContainText('Their host looks after it');
    await expect(row).toContainText('Their host’s');
  });
});

test.describe('947: the portal of a client whose website is on its own host', () => {
  const PID = '11111111-1111-4111-8111-111111111111', STUDIO = 'cccccccc-3333-4333-8333-cccccccccccc';
  async function portal(page: Page, stats: unknown) {
    await pinClock(page, '2026-12-22T20:00:00Z');
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true,
        capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#2f5d8a', is_default: false, site_id: STUDIO, cover_url: null, font: 'fraunces' }, client_first_name: 'Gary',
        portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } } } },
      '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } }, '/client/notifications': { data: [], unread_count: 0 },
      '/client/projects': { data: [{ id: PID, name: 'Your website', status: 'active', target_date: null }] }, [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Your website', status: 'active' }, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
      [`/client/projects/${PID}/messages`]: { data: [] }, '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [] } }, '/client/reports': { data: { reports: [] } }, '/client/support': { data: [] }, '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null },
      '/client/portal-pages': { data: { pages: [], links: [] } }, '/client/website-stats': stats, '/client/book': { data: { site_id: STUDIO } }, '/portal/members': { data: [] }, '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
    } });
    await page.goto('/client.html');
    await expect(page.locator('#hero-site .hline')).toHaveText('Your website is live.');
    return page.locator('#hero-site');
  }
  const elsewhere = { data: { published: true, elsewhere: true, month: null, search: null, site: { url: 'https://harborbakery.example', last_published_at: null } } };
  const here = { data: { published: true, month: null, search: null, site: { url: 'https://harborbakery.example', temporary: false, last_published_at: null } } };

  test('its words, and no empty frames beside them; one hosted here keeps its frames @layout @touch', async ({ page }) => {
    let hero = await portal(page, elsewhere);
    await expect(hero.locator('.hsub')).toHaveText('It’s hosted elsewhere; Marlow & Co keeps an eye on it.');
    await expect(hero.getByRole('link', { name: 'See your site' })).toBeVisible();
    await expect(hero.locator('.hart')).toHaveCount(0);
    await expect(page.locator('.wselse .wsfoot').getByRole('link', { name: 'Visit your site' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
    hero = await portal(page, here);
    await expect(hero.locator('.hart')).toHaveCount(1);
  });
});
