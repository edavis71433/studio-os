import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, daysFrom, PINNED_NOW } from './helpers/clock';

// Builder item 774's smaller parts (Dec 21 2026): Sites said a domain renews "in -3 days", and in
// dark mode the Saved message and the skip link were white on a pale colour. Names are made up.

test.beforeEach(({ page }) => pinClock(page));
const site = (id: string, name: string, days: number) => ({
  site_id: id, name, edition: 'presence', state: 'live', state_words: 'Live', address: `https://${id}.example`, domain: `${id}.example`, domain_registrar: null,
  domain_expires_at: daysFrom(PINNED_NOW, days), plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'none', at: null } },
  team: [], tags: [], published_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-05T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null,
});
const context = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
async function openSites(page: Page, rows: unknown[]) {
  await installApp(page, { api: { '/portal/context': context, '/agency/sites': { data: rows, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } } } });
  await page.goto('/sites.html');
}

test.describe('Sites says when a domain renews in words that are true', () => {
  for (const [days, words] of [[-3, 'Expired 3 days ago · bakery.example'], [-1, 'Expired 1 day ago · bakery.example'], [0, 'Today · bakery.example'], [1, 'In 1 day · bakery.example'], [12, 'In 12 days · bakery.example']] as Array<[number, string]>) {
    test(`${days} days: “${words}”`, async ({ page }) => {
      await openSites(page, [site('bakery', 'Corner Bakery', days), site('florist', 'Juniper Floral', 200)]);
      const box = page.locator('.sband .kpi[data-filter="domains"]');
      await expect(box.locator('.v')).toHaveText('1');
      await expect(box.locator('.n')).toHaveText(words);
      await expect(page.locator('.sband')).not.toContainText('-');
    });
  }
  test('the filter is named for what it finds, an ended domain too', async ({ page }) => {
    await openSites(page, [site('bakery', 'Corner Bakery', -3), site('florist', 'Juniper Floral', 200)]);
    await page.locator('.sband .kpi[data-filter="domains"]').click();
    await expect(page.getByText('Domain renews soon')).toHaveCount(0);
    await expect(page.locator('[data-filter="domains"]')).toContainText(['Domains to renew', 'Domains to renew']);   // the number in the band, and its pill
    await expect(page.getByText('Corner Bakery').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Juniper Floral').filter({ visible: true })).toHaveCount(0);
  });
});

/** The contrast of an element's words on its own background, 1 to 21. */
const contrast = (page: Page, sel: string, on = sel) => page.evaluate(([a, b]) => {
  const rgb = (c: string) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const lum = (c: number[]) => { const [r, g, z] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * z; };
  const x = lum(rgb(getComputedStyle(document.querySelector(a)!).color)), y = lum(rgb(getComputedStyle(document.querySelector(b)!).backgroundColor));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}, [sel, on]);
for (const scheme of ['light', 'dark'] as const) {
  test(`the Saved message, its Undo and the skip link read well (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openSites(page, [site('bakery', 'Corner Bakery', 200)]);
    await expect(page.locator('.sband')).toBeVisible();
    await page.evaluate(() => (window as unknown as { ddsToast: (m: string, k: string, a: unknown) => void }).ddsToast('Saved.', 'ok', { label: 'Undo', onClick() {} }));
    await expect(page.locator('.dds-toast.ok')).toContainText('Saved.');
    expect(await contrast(page, '.dds-toast.ok')).toBeGreaterThanOrEqual(4.5);
    expect(await contrast(page, '.dds-toast.ok .act', '.dds-toast.ok')).toBeGreaterThanOrEqual(4.5);
    expect(await contrast(page, '.dds-skip')).toBeGreaterThanOrEqual(4.5);
    await page.evaluate(() => (window as unknown as { ddsToast: (m: string, k: string) => void }).ddsToast('That didn’t save.', 'err'));
    await expect(page.locator('.dds-toast.err')).toBeVisible();
    expect(await contrast(page, '.dds-toast.err')).toBeGreaterThanOrEqual(4.5);
  });
}
