import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV, STUDIO_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import { say, smallTargets } from './helpers/tap-walk';

// Builder item 944 (the Dec 22 grades): a domain about to end, for a website on somebody else's host. Home's Fix opened
// the card for connecting a domain here, with records that would have taken the working website off its host. Home, the
// Domains panel and the Domain & email sheet now say who the domain is with and link there. The words come from the
// server (tests/presence/domain_elsewhere_944_test.mjs); this is what the pages do with them. Fake names only.
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', NAME = 'Harbor Bakery', DOMAIN = 'harborbakery.example';
const OUT = { href: 'https://sso.godaddy.com/', words: 'Sign in to GoDaddy' };
const context = (over: Record<string, unknown> = {}) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null, ...over } });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
/** Nothing on the page may offer to point the domain here. */
const NEVER = /Two quick steps|records exactly|built-in address|Connect it|75\.2\.60\.5|The records (my|this) site needs/;

const ROW = { key: `broken:domain:${CLIENT}`, kind: 'broken', site_id: CLIENT, client_id: 'c1', name: NAME, what: `${DOMAIN} expires in 12 days`, when: 'It’s with GoDaddy', verb: 'Fix', href: `/domains.html?domain=${CLIENT}`, out: OUT };
const PANEL = { domain: DOMAIN, site_id: CLIENT, name: NAME, own: false, status: 'expiring', status_words: 'Expires in 12 days', tone: 'warn', days_left: 12, provider: 'GoDaddy.com, LLC', expires_at: '2027-01-03T20:00:00Z', expires_on: '2027-01-03',
  checked_at: '2026-12-22T12:00:00Z', record: 'ok', padlock_until: null, checks: [], padlock_blocked: '', forward_checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null, access: null, mail_words: null, hosted: false,
  dns_host_full: 'GoDaddy', where: { registrar: 'GoDaddy.com, LLC', dns_host: 'GoDaddy', records_at: { company: 'GoDaddy', sign_in: 'https://sso.godaddy.com/', path: 'your domain, then DNS' }, renew_at: { company: 'GoDaddy', sign_in: 'https://sso.godaddy.com/', path: 'Renewals & Billing' } },
  forwards: [], mail: null, history: [], statuses: [], all_checks: [], records: [], notes: {}, access_companies: [], can_manage: true };

test.describe('944: from Home’s Fix to the company the domain is with', () => {
  test('Home says who it is with and links there; Fix opens that domain on Domains @layout @touch', async ({ page }) => {
    await pinClock(page, '2026-12-22T20:00:00Z');
    await installApp(page, { api: { '/portal/context': context(), '/agency/needs-you': { data: { rows: [ROW], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
      '/agency/domains': { data: { domains: [PANEL], builtin: [] }, partial: false }, [`/agency/domains/${CLIENT}`]: { data: PANEL } } } as never);
    await page.goto('/agency.html');
    const row = page.locator(`#needs .row[data-need="${ROW.key}"]`);
    await expect(row.locator('.what')).toHaveText('harborbakery.example expires in 12 days · It’s with GoDaddy');   // an address keeps its small letters
    const link = row.getByRole('link', { name: 'Sign in to GoDaddy ↗' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', OUT.href);
    await expect(link).toHaveAttribute('target', '_blank');
    await noSideScroll(page);
    // one at a time: the same way in, beside Fix
    await page.locator('#goThrough').click();
    await expect(page.locator('#focusDlg .fwhat')).toHaveText('harborbakery.example expires in 12 days.');
    await expect(page.locator('#focusDlg').getByRole('link', { name: 'Sign in to GoDaddy ↗' })).toHaveAttribute('href', OUT.href);
    await page.keyboard.press('Escape');
    await expect(page.locator('#focusDlg')).toBeHidden();
    // Fix: Domains, with that domain's panel already open
    await row.getByRole('link', { name: 'Fix' }).click();
    await expect(page).toHaveURL(new RegExp(`/domains\\.html\\?domain=${CLIENT}$`));
    const panel = page.locator('#dpanel');
    await expect(panel.locator('#dpTitle')).toHaveText(DOMAIN);
    const first = panel.locator('#dpRenewAt');
    await expect(first).toHaveText('Renew it at GoDaddy, under Renewals & Billing. Sign in to GoDaddy ↗');
    await expect(first.getByRole('link')).toHaveAttribute('href', OUT.href);
    await expect(panel).toContainText('Their host looks after it');            // the padlock isn't ours to know
    await expect(panel).not.toContainText(NEVER);
    await noSideScroll(page);
    // closed: back on that domain's row, and it doesn't open again on Refresh
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator(`tr[data-domain="${DOMAIN}"] button.dom`)).toBeFocused();
    await expect(panel).toBeHidden();
  });

  test('on a touch screen a finger can’t miss anything in the row, nor in the one at a time box @touch', async ({ page }) => {
    test.skip(!test.info().project.use.hasTouch, 'touch screens only: a mouse keeps the compact sizes');
    await pinClock(page, '2026-12-22T20:00:00Z');
    await installApp(page, { api: { '/portal/context': context(), '/agency/needs-you': { data: { rows: [ROW], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } } } } as never);
    await page.goto('/agency.html');
    await expect(page.locator('#needs').getByRole('link', { name: 'Sign in to GoDaddy ↗' })).toBeVisible();
    const row = await smallTargets(page, '#needs');
    expect(row, say(row)).toEqual([]);
    await page.locator('#goThrough').click();
    await expect(page.locator('#focusDlg').getByRole('link', { name: 'Sign in to GoDaddy ↗' })).toBeVisible();
    const box = await smallTargets(page, '#focusDlg');
    expect(box, say(box)).toEqual([]);
  });

  test('a domain hosted here, or one far from its day, says nothing new in its panel', async ({ page }) => {
    const row = { ...PANEL, hosted: true }, far = { ...PANEL, days_left: 200, status: 'elsewhere', status_words: 'Hosted elsewhere', tone: 'quiet' };
    let now: Record<string, unknown> = row;
    await installApp(page, { api: { '/portal/context': context(), '/agency/domains': { data: { domains: [PANEL], builtin: [] }, partial: false } } } as never);
    await page.route(new RegExp(`/functions/v1/presence/agency/domains/${CLIENT}$`), (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: now }) }));
    await page.goto('/domains.html?domain=not-one-of-ours');
    await expect(page.locator('tr[data-domain]')).toHaveCount(1);
    await expect(page.locator('#dpanel')).toBeHidden();                        // a site that isn't on the list opens nothing
    for (now of [row, far]) {
      await page.locator(`tr[data-domain="${DOMAIN}"] button.dom`).click();
      await expect(page.locator('#dpRegH')).toBeVisible();
      await expect(page.locator('#dpRenewAt')).toHaveCount(0);
      await page.locator('#dpClose').click();
    }
  });
});

// ── the Domain & email sheet ──
const SHEET = (elsewhere: Record<string, unknown> | null, over: Record<string, unknown> = {}) => ({ data: {
  domain: { name: DOMAIN, sentence: '' }, dns: { record_count: 1, records: [{ type: 'A', name: DOMAIN, value: '198.51.100.7', plain: 'where the website answers' }], sentence: `1 record answers for ${DOMAIN} right now, each said below in plain words.` },
  ssl: { state: 'n/a', sentence: 'The company that hosts your site looks after the padlock. We check it stays on.' }, email: { has_mail: false, spf: false, dmarc: false, missing: [], provider: null, sentence: 'No email runs on this domain, so there is nothing to protect.' },
  hosting: { managed: false, sentence: 'Your website stays where it is hosted now. We watch it and tell you what we find.' }, cleared_plans: [], ...(elsewhere ? { elsewhere } : {}), ...over } });
async function openSheet(page: Page, elsewhere: Record<string, unknown>) {
  await installApp(page, { api: {
    '/portal/context': context({ edition: 'monitor', edition_key: 'monitor', nav: STUDIO_NAV, landing: '/today.html', scope: { site_id: CLIENT, name: NAME } }),
    '/site': { data: { site: { id: CLIENT, edition: 'monitor', status: 'ready', template_slug: 'business-classic', template_version: 1, custom_domain: DOMAIN }, identity: { business_name: NAME }, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'e2e' } }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
    '/foundations': SHEET(elsewhere), '/foundations/plans': { data: [] },
    '/foundations/domain': { data: { custom_domain: null, hosted_elsewhere: true, provider: null, forwards: [], changes: [{ at: '2026-10-02T18:00:00Z', words: 'Their address is harborbakery.example, by your studio' }] } },
  } } as never);
  await page.goto(`/presence.html?client=${CLIENT}#domain`);
  await expect(page.locator('#deskResults [data-away="0"]')).toBeVisible();
  return page.locator('#deskResults');
}

test.describe('944: the Domain & email sheet for a website on its own host', () => {
  test('it says who the domain is with and links there, and never offers a record to add @layout @touch', async ({ page }) => {
    const desk = await openSheet(page, { host: DOMAIN, lines: [`The website is at ${DOMAIN}, on its own host. Nothing here changes where it points.`, 'The domain is with GoDaddy and runs out on January 3, 2027, in 12 days.', 'Renew it there, under Renewals & Billing.'], sign_in: OUT });
    await expect(desk.locator('[data-away]')).toHaveCount(3);
    await expect(desk).toContainText('The domain is with GoDaddy and runs out on January 3, 2027, in 12 days.');
    await expect(desk.getByRole('link', { name: 'Sign in to GoDaddy ↗' })).toHaveAttribute('href', OUT.href);
    await expect(desk).not.toContainText(NEVER);
    await expect(desk.locator('.dnsrec, [data-forwards], [data-main]')).toHaveCount(0);
    await expect(desk.locator('[data-goal]')).toHaveText(['Make sure it renews by itself', 'Move my domain']);
    await expect(desk).toContainText('Recent changes');
    // the email part goes by their own name, not by one connected here
    await expect(desk).toContainText(`Want an address like you@${DOMAIN}?`);
    await expect(desk).not.toContainText('Once your domain is connected above');
    await noSideScroll(page);
  });

  test('no website address: one card says so, and nothing is said about records, a padlock or email', async ({ page }) => {
    const desk = await openSheet(page, { host: '', lines: ['There’s no website address on record, so there’s no domain to look after here.'], sign_in: null });
    await expect(desk.locator('.dol')).toHaveText(['your domain', 'yours to take']);
    await expect(desk).toContainText('There’s no website address on record');
    await expect(desk.locator('[data-goal]')).toHaveCount(0);
    await expect(desk).not.toContainText(NEVER);
  });
});
