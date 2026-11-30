import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder list item 465 (full review of Nov 29 2026, back office finding 4): a domain behind a
// proxy such as Cloudflare's was told its records were wrong for good. Now the page is compared at
// each name whatever its records say, and a name whose page is our latest one "points here through
// a proxy". The answers below are the real routes' (domain_proxy_465_test.mjs drives them: the
// sheet's GET /foundations/domain, and the daily round's lines that GET /agency/domains/:site
// carries); this spec checks what the owner and the studio see. Fake names only.

const NOW = '2026-11-29T20:00:00Z';
const DOMAIN = 'sample-bakery.example', WWW = 'www.sample-bakery.example';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const LINES = [
  { key: `points:${DOMAIN}`, ok: true, words: `${DOMAIN} points here through a proxy` },
  { key: `points:${WWW}`, ok: true, words: `${WWW} points here through a proxy` },
  { key: 'padlock', ok: true, words: 'The padlock covers both names' },
  { key: 'serving', ok: true, words: 'Showing your latest site' },
];
const WHERE = { registrar: 'Registrar B', dns_host: 'Cloudflare', records_at: { company: 'Cloudflare', sign_in: 'https://dash.cloudflare.com/', path: 'your domain, then DNS, then Records' }, renew_at: { company: 'Registrar B', sign_in: '', path: '' } };
const NAMES = [{ name: DOMAIN, points: true, leftovers: [], via: 'proxy' }, { name: WWW, points: true, leftovers: [], via: 'proxy' }];
const RECORDS = [{ type: 'A', host: '@', name: DOMAIN, value: '75.2.60.5' }, { type: 'CNAME', host: 'www', name: WWW, value: 'presence-sample.netlify.app' }];
const SHEET = (over: Record<string, unknown> = {}) => ({ data: {
  custom_domain: DOMAIN, health: 'ok', message: `${DOMAIN} points here through a proxy, and the padlock is on.`, netlify_subdomain: 'presence-sample.netlify.app',
  dns: { ok: true, via: 'proxy', cname: [], a: ['203.0.113.10', '203.0.113.11'], expected_cname: 'presence-sample.netlify.app', expected_apex_ip: ['75.2.60.5'] }, ssl: { state: 'issued', expires_at: '2027-03-01T00:00:00Z' },
  provider: WHERE, changes: [], forwards: [], forward_checks: [], names: NAMES, records: RECORDS, shape: 'pair', wait: 'Usually within an hour of adding the records, sometimes a day or two.',
  serving: 'latest', checklist: LINES, all_ok: true, ...over } });

// ── the owner's Domain & email sheet (presence.html renderFoundations) ──
const PRESENCE_API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Sample Bakery' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'e2e-draft-hash' } },
  '/moments': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: ['accent', 'accent_soft', 'accent_dark', 'soft', 'ink', 'bg', 'radius', 'font_display', 'font_body', 'spacing_scale', 'font_scale'], can_edit_css: false, updated_at: null, updated_by: null } },
  '/schedule': { data: { scheduled: [] } },
  '/content-library': { data: [] },
};
const ownerCtx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };
const FOUNDATIONS = { data: {
  domain: { name: DOMAIN, sentence: `Your address is ${DOMAIN}.` },
  dns: { record_count: 0, records: [], sentence: 'Nothing to read yet.' },
  ssl: { state: 'issued', sentence: 'The padlock is on.' },
  email: { has_mail: false, spf: false, dmarc: false, sentence: 'No email runs on this domain, so there is nothing to protect.' },
  hosting: { managed: true, sentence: 'Hosted here.' },
} };
const SHEET_BASE = { ...PRESENCE_API, '/portal/context': ownerCtx, '/foundations': FOUNDATIONS, '/foundations/plans': { data: [] }, '/launch': { data: { launched: true, sentence: 'Live.', items: [] } } };

test.describe('A domain behind a proxy, on the owner’s domain sheet (builder item 465)', () => {
  test('its page matches ours, so both names point here through a proxy and it is live and secure', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { ...SHEET_BASE, '/foundations/domain': SHEET() } });
    await page.goto('/presence.html#domain');
    const desk = page.locator('#deskResults');
    await expect(desk.locator('[data-domain="live"]')).toHaveText(`✓ ${DOMAIN} is live and secure.`);
    await expect(desk.locator('[data-check="ok"]')).toHaveText([`✓ ${DOMAIN} points here through a proxy`, `✓ ${WWW} points here through a proxy`, '✓ The padlock covers both names', '✓ Showing your latest site']);
    await expect(desk.locator('[data-check="todo"]')).toHaveCount(0);
    // the records steps that said "almost there" for good are gone
    await expect(desk).not.toContainText('almost there');
    await expect(desk.locator('[data-step="records"]')).toHaveCount(0);
  });

  test('through the proxy with the padlock not on yet: no record to add, it waits on the padlock', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { ...SHEET_BASE, '/foundations/domain': SHEET({ health: 'ssl_pending', ssl: { state: 'pending', expires_at: null }, serving: undefined, checklist: undefined, all_ok: undefined }) } });
    await page.goto('/presence.html#domain');
    const desk = page.locator('#deskResults');
    await expect(desk.locator('[data-domain="padlock"]')).toHaveText(`${DOMAIN}: your records are in. The padlock is being switched on. Nothing for you to do.`);
    await expect(desk).not.toContainText('One more to add');
    await expect(desk).not.toContainText('almost there');
  });

  test('on a phone the lines fit, with no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await pinClock(page, NOW);
    await installApp(page, { api: { ...SHEET_BASE, '/foundations/domain': SHEET() } });
    await page.goto('/presence.html#domain');
    await expect(page.locator('#deskResults [data-check="ok"]').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
});

// ── the studio's Domains page: the row and its "What we checked" ──
const studioCtx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null,
} };
const ROW = { domain: DOMAIN, site_id: 's1', name: 'Sample Bakery', own: false, status: 'connected', status_words: 'Connected', tone: 'good', days_left: 200, provider: 'Registrar B', expires_at: '2027-06-19T00:00:00Z', checked_at: '2026-11-29T19:00:00Z',
  record: 'ok', padlock_until: '2027-03-01T00:00:00Z', checks: LINES.map((l) => ({ ok: l.ok, words: l.words })), dns_host: 'Cloudflare', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null, access: null, hosted: true };
const DETAIL = { data: { ...ROW, dns_host_full: 'Cloudflare', statuses: ['active'], records: [], all_checks: LINES, warnings: [], history: [], forwards: [], mail: { words: '' },
  where: { registrar: 'Registrar B', dns_host: 'Cloudflare', records_at: WHERE.records_at, renew_at: null },
  notes: { account: '', renews: 'unknown', renews_confirmed_at: null, note: '', updated_by: null, updated_at: null }, access: null, access_companies: ['Cloudflare'], access_invite: 'hello@studio.example' } };

async function openDomains(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await pinClock(page, NOW);
  await installApp(page, { api: { '/portal/context': studioCtx, '/agency/domains': { data: { domains: [ROW], builtin: [] }, partial: false } } });
  await page.route(/\/functions\/v1\/presence\/agency\/domains\/[^/]+$/, (route: Route) => route.fulfill(json(DETAIL)));
  await page.goto('/domains.html');
  return errors;
}

test.describe('A domain behind a proxy, on the studio’s Domains page (builder item 465)', () => {
  test('the row says Connected, and What we checked names the proxy on both lines', async ({ page }) => {
    const errors = await openDomains(page);
    const row = page.locator(`tr[data-domain="${DOMAIN}"]`);
    await expect(row.locator('.pill')).toHaveText('Connected');
    await expect(row).not.toContainText('Not fully set up');
    await row.locator('[data-detail]').click();
    const panel = page.locator('#dpanel');
    await expect(panel.locator('#dpTitle')).toHaveText(DOMAIN);
    await expect(panel.locator('.dp-list li.ok')).toHaveText([`${DOMAIN} points here through a proxy`, `${WWW} points here through a proxy`, 'The padlock covers both names', 'Showing your latest site']);
    await expect(panel.locator('.dp-list li.todo')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
