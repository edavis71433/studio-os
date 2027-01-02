import { test, expect, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Builder item 546 (whole-product check of Nov 29 2026): "Deleted" means gone after 30 days,
// an enquiry can come back, and a person can be erased. Recently deleted lists enquiries with
// Restore; the contact record has "Erase this person", which says what goes for good and what
// stays and asks for their email typed in. deleted_means_gone_546_test.mjs covers the server.
// Fake names only.

const NOW = '2026-11-30T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const EQ = 'eeeeeeee-0000-4000-8000-000000000001';
const DELETED = { data: { days: 30, customers: [], deals: [], contacts: [], merged: [], todos: [], logs: [], partial: [],
  enquiries: [{ id: EQ, name: 'Sam Rivera', email: 'sam@example.com', form_kind: 'contact', created_at: '2026-11-20T10:00:00Z', deleted_at: '2026-11-29T09:00:00Z' }] } };

test.describe('Recently deleted: enquiries come back (builder item 546)', () => {
  test('a deleted enquiry is listed with who sent it, and Restore puts it back in the Inbox', async ({ page }) => {
    const sent: string[] = [];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/deleted': DELETED } as never });
    await page.route(/\/functions\/v1\/presence\/sales\/enquiries\/[^/]+\/restore$/, (route: Route) => { sent.push(new URL(route.request().url()).pathname.replace(/^.*\/presence/, '')); return route.fulfill(json(200, { data: { ok: true, restored: true, id: EQ, name: 'Sam Rivera' } })); });
    await page.goto('/recently-deleted.html');
    await expect(page.locator('#phLine')).toHaveText('1 thing deleted in the last 30 days');
    await expect(page.getByRole('button', { name: /^Enquiries/ })).toContainText('1');
    const row = page.locator(`[data-row="enquiry:${EQ}"]`);
    await expect(row).toContainText('Sam Rivera');
    await expect(row).toContainText('Enquiry · sam@example.com · sent Nov 20');
    await row.getByRole('button', { name: 'Restore Sam Rivera' }).click();
    await expect.poll(() => sent).toEqual([`/sales/enquiries/${EQ}/restore`]);
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Sam Rivera is back in the Inbox' }).first()).toBeVisible();
    await expect(page.locator(`[data-row="enquiry:${EQ}"]`)).toHaveCount(0);
  });
  test('the note says what happens after 30 days, and what is kept', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/deleted': DELETED } as never });
    await page.goto('/recently-deleted.html');
    await expect(page.locator('.note')).toContainText('After 30 days things here are deleted for good, apart from a project, and a deal with an invoice or a signed agreement, which are kept for the records.');
    // builder item 1395: a customer's own record stays too, and where somebody who asked to be forgotten is erased
    await expect(page.locator('.note')).toContainText('A customer’s own record is kept too, with their name, business and email, if they have an email address, a website, a portal or an invoice. If someone asked to be forgotten, erase them in Settings, under Someone asks about their data.');
    await expect(page.locator('.note').getByRole('link', { name: 'Someone asks about their data' })).toHaveAttribute('href', '/settings.html#personData');
    await page.screenshot({ path: test.info().outputPath('deleted.png'), fullPage: true });
  });
});

// ── the contact record ──
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const CONTACT_RECORD = { data: {
  identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null },
  header: { name: 'Jordan Ellis', company: 'Larkspur Kitchen', email: 'jordan.ellis@example.com', phone: '(555) 010-2468', status: 'lead' },
  highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: CID },
} };
const DETAIL = { data: { contact: { id: CID, name: 'Jordan Ellis', company: 'Larkspur Kitchen', email: 'jordan.ellis@example.com', phone: '(555) 010-2468', custom: {} }, custom_fields: [], deals: [], timeline: [], last_contacted_at: null } };
const PLAN = { data: { name: 'Jordan Ellis', email: 'jordan.ellis@example.com', confirm_with: 'email',
  goes: ['Jordan Ellis, jordan.ellis@example.com: their record here, with everything written on it', '2 messages they sent, with their files', '1 booking', '1 review'],
  kept: ['1 deal stays, without them on it: it is the business’s own record', '1 invoice stays, as tax rules ask', 'If they unsubscribed, their email stays on the do-not-email list, so they are never emailed again'] } };

test.describe('Erase this person (builder item 546)', () => {
  test('it says what goes and what stays, refuses the wrong email, and erases with the right one', async ({ page }) => {
    const posts: unknown[] = [];
    await installApp(page, { api: { '/crm/record': CONTACT_RECORD, ['/sales/contacts/' + CID]: DETAIL } as never });
    await page.route(new RegExp(`/functions/v1/presence/sales/contacts/${CID}/erase$`), (route: Route) => {
      if (route.request().method() === 'GET') return route.fulfill(json(200, PLAN));
      const b = route.request().postDataJSON(); posts.push(b);
      return b.confirm === 'jordan.ellis@example.com' ? route.fulfill(json(200, { data: { ok: true, erased: true, counts: { enquiries: 2 } } })) : route.fulfill(json(400, { error: 'confirm', message: 'Type their email address exactly, to show it’s the right person.' }));
    });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Erase Jordan Ellis for good?' });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('This can’t be undone. It doesn’t go to Recently deleted.');
    await expect(dlg.locator('ul').first().locator('li')).toHaveText(PLAN.data.goes);
    await expect(dlg.locator('ul').nth(1).locator('li')).toHaveText(PLAN.data.kept);
    await expect(dlg.getByLabel('Type their email address to confirm')).toBeFocused();
    await dlg.getByLabel('Type their email address to confirm').fill('jordan@example.com');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(dlg.locator('#eraseMsg')).toHaveText('Type their email address exactly, to show it’s the right person.');
    await dlg.getByLabel('Type their email address to confirm').fill('jordan.ellis@example.com');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Jordan Ellis is erased.' }).first()).toBeVisible();
    expect(posts).toEqual([{ confirm: 'jordan@example.com' }, { confirm: 'jordan.ellis@example.com' }]);
    await page.waitForURL(/\/contacts\.html/);
  });
  test('Cancel and Escape close it without erasing, and focus goes back to the button', async ({ page }) => {
    const posts: unknown[] = [];
    await installApp(page, { api: { '/crm/record': CONTACT_RECORD, ['/sales/contacts/' + CID]: DETAIL } as never });
    await page.route(new RegExp(`/functions/v1/presence/sales/contacts/${CID}/erase$`), (route: Route) => route.request().method() === 'GET' ? route.fulfill(json(200, PLAN)) : (posts.push(1), route.fulfill(json(200, {}))));
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Erase this person' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Erase this person' })).toBeFocused();
    await page.getByRole('button', { name: 'Erase this person' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(posts).toEqual([]);
  });
  test('on a phone the dialog fits, and its box and buttons are big enough to tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installApp(page, { api: { '/crm/record': CONTACT_RECORD, ['/sales/contacts/' + CID]: DETAIL } as never });
    await page.route(new RegExp(`/functions/v1/presence/sales/contacts/${CID}/erase$`), (route: Route) => route.fulfill(json(200, PLAN)));
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    for (const el of [dlg.getByRole('textbox'), dlg.getByRole('button', { name: 'Erase for good' }), dlg.getByRole('button', { name: 'Cancel' })]) {
      const b = await el.boundingBox();
      expect(b && b.height >= 44, 'a tap target 44px tall').toBe(true);
    }
    const box = await dlg.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
  });
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious/critical axe violations in the dialog (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: { '/crm/record': CONTACT_RECORD, ['/sales/contacts/' + CID]: DETAIL } as never });
      await page.route(new RegExp(`/functions/v1/presence/sales/contacts/${CID}/erase$`), (route: Route) => route.fulfill(json(200, PLAN)));
      await page.goto(`/crm.html?contact=${CID}&tab=details`);
      await page.getByRole('button', { name: 'Edit' }).click();
      await page.getByRole('button', { name: 'Erase this person' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      const r = await new AxeBuilder({ page }).include('#eraseDlg').withTags(['wcag2a', 'wcag2aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ') + ' ' + String(n.any[0]?.message || '').slice(0, 170)).join(' | ')}`);
      expect(bad).toEqual([]);
    });
  }
});
