import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// ── Builder 969 (review Dec 13, F822): Sharing has one set of words for one thing ──
// "What a reviewer sees" stood over switches that said "Share … with clients", and "Your photos & media" beside
// "their site". The switches are for people with the Reviewer role and nobody else, and the page is read by a
// studio inside a client and by a business owner on their own site, so it says "reviewer" and "the site".
const SITE = '11111111-2222-4333-8444-555555555555';
const PEOPLE = { data: [], owner: { name: 'Sam Reyes', email: 'owner@example.com', signed_in: true, me: true }, studio: null, transfer: null, transfer_ready: true, can_transfer: 'owner' };
const context = (over: Record<string, unknown>) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'agency', upsell: null, ...over } });
const sees = (page: Page) => page.getByRole('group', { name: 'What a reviewer sees' });

for (const who of [
  { reader: 'a studio inside a client', path: `/sharing.html?client=${SITE}`, ctx: context({ is_agency: true, scope: { site_id: SITE, name: 'Bright Bakery' } }) },
  { reader: 'a business owner', path: '/sharing.html', ctx: context({ is_agency: false, scope: null }) },
]) {
  test(`Builder 969 (F822): Sharing says reviewer, and the site, to ${who.reader}`, async ({ page }) => {
    let letGo: () => void = () => {};
    const held = new Promise<void>((done) => { letGo = done; });
    await installApp(page, { api: { '/portal/context': who.ctx, '/portal/members': PEOPLE } });
    await page.route((u) => /\/presence\/portal\/shares$/.test(u.pathname), async (r) => {
      if (r.request().method() === 'GET') await held;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: r.request().method() === 'GET' ? { shares: [] } : { ok: true } }) });
    });
    await page.goto(who.path);
    await expect(page.locator('#phLine')).toHaveText('Who can sign in, each with a role, and what a reviewer sees');   // from the first moment, before anything is read
    letGo();
    await expect(sees(page).getByRole('switch')).toHaveCount(8);
    const said = await sees(page).evaluate((g) => [g.textContent || '', ...[...g.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label') || '')].join(' | '));
    expect(said).not.toMatch(/\bclients?\b|\btheir\b|your photos/i);
    await expect(sees(page).locator('.rowitem').filter({ hasText: 'Photos' })).toContainText('The site’s photos & media');
    await expect(sees(page).locator('.rowitem').filter({ hasText: 'Images made for you' })).toContainText('Pictures made for the site');
    const drafts = sees(page).getByRole('switch', { name: 'Share Drafts with reviewers' });
    await drafts.click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Shared with reviewers.' })).toBeVisible();
    await expect(drafts).toHaveAttribute('aria-checked', 'true');
    await drafts.click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Hidden from reviewers.' })).toBeVisible();
  });
}
