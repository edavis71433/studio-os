import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales items 282 and 286, from the Nov 30 test (285 is the server's, in tests/presence/customer_names_test.mjs).
// 282 after Snooze or Done, Home's header kept "8 things need you" while the greeting, the tab and the
//     bell said 7, and the customer's row kept "new enquiry". The header and the row's Next follow the list.
// 286 one customer delete made two rows in Recently deleted, Customer and Contact, each with Restore, and
//     the Contact row stayed after the customer came back. One delete is one row now ("… and their 1
//     person"), and the record's "is deleted" screen links to Recently deleted.
// Every name is made up.

const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const E1 = '55555555-5555-4555-8555-555555555555';
const ago = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const ROWS = [
  { key: `enquiry:${E1}`, kind: 'enquiry', site_id: SITE, client_id: null, name: 'Harbor Dental', what: 'new enquiry from Priya', when: 'Nov 6', verb: 'Reply', href: `/inbox.html?client=${SITE}#enquiries?sel=lead:${E1}`, at: ago(3), clear: { kind: 'enquiry', site_id: SITE, ids: [E1] } },
  { key: `broken:publish:${SITE}`, kind: 'broken', site_id: SITE, client_id: null, name: 'Harbor Dental', what: 'the last publish didn’t finish', when: 'Found by the health check', verb: 'Fix', href: `/presence.html?client=${SITE}#publish` },
  { key: 'money:inv1', kind: 'money', site_id: null, client_id: null, name: 'Maple & Main Realty', what: 'invoice $1,200 is overdue by 4 days', when: 'Sent Oct 28 · no payment yet', verb: 'Resend', href: '/crm.html?tab=billing' },
];
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const HARBOR = { site_id: SITE, name: 'Harbor Dental', edition: 'presence', status: 'ready', archived: false, tags: [], owner: 'owner@studio.example', assigned: [], has_notes: false,
  domain: null, domain_registrar: null, domain_expires_at: null, moments: 0, criticals: 0, open_opportunities: 0, plans_waiting: 0, drafts_waiting: 0,
  leads_waiting: 1, files_pending: 0, search_issues: 0, billing_issue: false, attention: 1, review_open: false, migration: null,
  last_published_at: '2026-07-01T00:00:00Z', unpublished_changes: false, last_change_at: null };
const HOME = {
  '/portal/context': STUDIO_CTX,
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/portfolio': { data: [HARBOR] },
  '/agency/kits': { data: [] },
  '/studio/customers': { data: [{ client_id: 'c-harbor', name: 'Harbor Dental', site_id: SITE }] },
  '/sales/summary': { data: { total: 0, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/deals': { data: [] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
  '/agency/needs-you': { data: { rows: ROWS, more: 0, rest: [], total: ROWS.length, empty_line: '', partial: false, own_site: true,
    next_by_site: { [SITE]: { what: ROWS[0].what, verb: ROWS[0].verb, href: ROWS[0].href, kind: ROWS[0].kind } }, next_by_client: {},
    old: { count: 0, items: [] }, snooze_ready: true, snoozed: [] } },
  [`POST /forms/inbox/${E1}`]: { data: { ok: true } },
};
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;
const needRow = (page: Page, key: string) => page.locator(`#needs .row[data-need="${key}"]`);

test.beforeEach(async ({ page }) => { await pinClock(page); });

test.describe('282: Home’s header and the customer’s Next follow Snooze and Done', () => {
  test('Done, then Snooze: one number in the header, and the row’s Next moves on', async ({ page }) => {
    test.skip(isPhone(page), 'on a phone, Done and Snooze live in Go through them');
    await installApp(page, { api: HOME });
    await page.route(/\/functions\/v1\/presence\/agency\/needs-you\/snooze$/, (route) => {
      const body = route.request().postDataJSON() as { key: string; days?: number };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { key: body.key, until: new Date(Date.now() + 2 * 86400000).toISOString() } }) });
    });
    await page.goto('/agency.html');
    const head = page.locator('#phLine');
    await expect(head).toHaveText('1 customer you look after · 3 things need you');
    await expect(page.locator('#main')).toContainText('new enquiry from Priya');   // the roster's Next for Harbor Dental
    await needRow(page, `enquiry:${E1}`).getByRole('button', { name: 'Done: Harbor Dental' }).click();
    await expect(needRow(page, `enquiry:${E1}`)).toHaveCount(0);
    await expect(head).toHaveText('1 customer you look after · 2 things need you');
    await expect(page.locator('#main')).not.toContainText('new enquiry from Priya');
    await expect(page.locator('#main')).toContainText('the last publish didn’t finish');   // its next row, by the server's rule
    await needRow(page, 'money:inv1').getByRole('button', { name: 'Snooze for 2 days: Maple & Main Realty' }).click();
    await expect(needRow(page, 'money:inv1')).toHaveCount(0);
    await expect(head).toHaveText('1 customer you look after · 1 thing needs you');
    await expect(page.locator('#qt-needs')).toHaveText('Needs you 1');
  });
});

// ── 286: Recently deleted ──
const CUST = 'cccccccc-1111-4111-8111-cccccccccccc';
const PERSON = 'dddddddd-1111-4111-8111-dddddddddddd';
const OTHER = 'dddddddd-2222-4222-8222-dddddddddddd';
const AT = '2026-12-05T18:00:00.000Z';
const deleted = (over: Record<string, unknown> = {}) => ({ data: {
  days: 30, enquiries: [], deals: [], merged: [], todos: [], logs: [],
  customers: [{ id: CUST, name: 'Studio Walk Customer', email: 'walk@example.com', site_went: false, site_kept: false, deleted_at: AT, person_ids: [PERSON], people: 1 }],
  contacts: [{ id: OTHER, name: 'Dana Whitfield', email: 'dana@example.com', company: '', deleted_at: '2026-12-04T10:00:00.000Z' }],
  ...over,
} });

test.describe('286: one delete, one row, in Recently deleted', () => {
  test('a customer and their person are one row; Restore brings both back and the row goes', async ({ page }) => {
    await installApp(page, { api: { '/sales/deleted': deleted(), [`POST /sales/customers/${CUST}/restore`]: { data: { restored: true, client_id: CUST, name: 'Studio Walk Customer', site: null, people_left: 0 } } } as never });
    await page.goto('/recently-deleted.html');
    const rows = page.locator('.drow');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Studio Walk Customer and their 1 person');
    await expect(page.locator('#main')).not.toContainText('Contact · walk@example.com');
    await rows.first().getByRole('button', { name: /Restore/ }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Dana Whitfield');   // someone deleted on their own stays
    await expect(page.locator('.dds-toast').last()).toContainText('Studio Walk Customer is back in Customers, with their people');
  });

  test('from a server before the change: the person deleted in the same moment still rides on the customer’s row', async ({ page }) => {
    const old = deleted();
    const c = (old.data.customers as Array<Record<string, unknown>>)[0]; delete c.person_ids; delete c.people;
    old.data.contacts = [{ id: PERSON, name: 'Studio Walk Customer', email: 'walk@example.com', company: '', deleted_at: AT }, ...(old.data.contacts as unknown[])] as never;
    await installApp(page, { api: { '/sales/deleted': old, [`POST /sales/customers/${CUST}/restore`]: { data: { restored: true, client_id: CUST, name: 'Studio Walk Customer', site: null, people_left: 0 } } } as never });
    await page.goto('/recently-deleted.html');
    const rows = page.locator('.drow');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Studio Walk Customer and their 1 person');
    await rows.first().getByRole('button', { name: /Restore/ }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Dana Whitfield');
  });
});
