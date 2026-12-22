import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 771, finding F428: with Publish open over a page, a link to that same page left Publish up: only a different
// page closed it, so the browser's Back, a link and a press in the sidebar all seemed to do nothing. A sheet asked for from
// the sidebar opened under it, out of sight. What is asked for is what shows. Names are made up.

const API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] },
  '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'The phone number changed.' }], blockers: 0, warnings: 0, draft_hash: 'e2e-draft-hash' } },
  '/moments': { data: [] }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, updated_at: null, updated_by: null } },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
    is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
    landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
  '/foundations': { data: { domain: { name: 'bistro.example', sentence: 'Your address is bistro.example.' }, dns: { record_count: 0, records: [], sentence: 'No records yet.' },
    ssl: { state: 'pending', sentence: 'The security certificate is being arranged.' }, email: { has_mail: false, spf: false, dmarc: false, sentence: 'No email runs on this domain.' }, hosting: { managed: true, sentence: 'Hosted here.' } } },
  '/foundations/plans': { data: [] }, '/launch': { data: { launched: false, sentence: 'Getting there.', items: [] } },
  '/foundations/domain': { data: { custom_domain: 'bistro.example', health: 'live', message: '', netlify_subdomain: 'bistro.netlify.app', dns: { ok: true, expected_apex_ip: [], expected_cname: '' }, ssl: { state: 'active' }, provider: null } },
};
const card = (page: Page) => page.locator('#ritualWrap');
const isOpen = (page: Page) => expect(card(page)).toHaveClass(/\bon\b/), isGone = (page: Page) => expect(card(page)).not.toHaveClass(/\bon\b/);
const follow = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h; }, hash);   // what a link on the page, or an address typed in, does
const updates = (page: Page) => page.locator('#view-updates');

async function open(page: Page, at: string): Promise<void> {
  await installApp(page, { api: API as never });
  await page.goto('/presence.html' + at);
}

test('a link to the page already behind Publish shows that page, and so does the browser’s Back', async ({ page }) => {
  await open(page, '#updates');
  await expect(updates(page)).toBeVisible();
  await follow(page, '#publish');
  await isOpen(page);
  await follow(page, '#updates');
  await isGone(page);
  await expect(updates(page).locator('h1').first()).toBeInViewport();
  await follow(page, '#publish');
  await isOpen(page);
  await page.goBack();   // to #updates
  await isGone(page);
  await expect(updates(page)).toBeVisible();
});

test('a press in the sidebar on the page behind Publish shows it, and Domain & email opens where it can be seen', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 761, 'a phone has no sidebar beside Publish');
  await open(page, '#updates');
  await expect(updates(page)).toBeVisible();
  await page.locator('#btnPublish').click();
  await isOpen(page);
  await page.locator('#nav .navitem[data-view="updates"]').click();
  await isGone(page);
  await page.locator('#btnPublish').click();
  await isOpen(page);
  await page.locator('#nav .nav-fold[data-grp="More"] > .grp').click();
  await page.locator('#nav').getByRole('button', { name: 'Domain & email' }).click();
  await expect(page.locator('#deskScrim')).toHaveClass(/\bon\b/);
  expect(await page.locator('#deskTitle').evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + 4, r.top + r.height / 2)); }), 'its title is on top, not under Publish').toBe(true);
});

test('Edit mode’s card sits beside its page and stays when that page is asked for', async ({ page }) => {
  await open(page, '#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await page.locator('#dcBtnPublish').click();
  await expect(page.locator('#ritualWrap.as-card')).toBeVisible();
  await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('design'));
  await isOpen(page);
});
