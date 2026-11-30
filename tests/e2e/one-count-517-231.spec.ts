import { test, expect, Page } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 517 and sales item 231 (full review, Nov 29 2026): one rule for what needs you, one
// count of customers and of sites.
// 517: the studio's Inbox lists every enquiry and booking waiting on the client sites it looks
// after, with the customer's name, counts them as waiting (as Home does), finds them under the
// customer's filter, and opens each where it is answered. Customers' Needs you filter finds a
// customer by their record. 231: Home says the card's own total for "need you", and every page
// names its number for what it counts. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });

const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', S2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const C1 = 'cccccccc-1111-4111-8111-cccccccccccc', C2 = 'dddddddd-2222-4222-8222-dddddddddddd';
const ENQ = { key: 'enquiry:e1', kind: 'enquiry', site_id: S1, client_id: C1, name: 'Alder Plumbing', what: 'new enquiry from Live Visitor', when: 'Yesterday · contact form', verb: 'Reply',
  href: `/inbox.html?client=${S1}#enquiries?sel=lead:e1`, at: '2026-11-29T19:36:00Z' };
const BOOK = { key: 'booking:b1', kind: 'booking', site_id: S2, client_id: C2, name: 'Birch Bakery', what: 'Sam asked for a cake tasting: waiting for a yes', when: 'For Thu, Dec 3 at 2:00 PM · asked today', verb: 'Confirm',
  href: `/presence.html?client=${S2}#bookings`, at: '2026-11-30T10:00:00Z' };
const needsYou = (rows: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) => ({ data: {
  rows, more: 0, rest: [], total: rows.length, empty_line: '', partial: false, own_site: true,
  next_by_site: Object.fromEntries(rows.filter((r) => r.site_id).map((r) => [r.site_id, { what: r.what, verb: r.verb, href: r.href, kind: r.kind }])),
  next_by_client: Object.fromEntries(rows.filter((r) => r.client_id).map((r) => [r.client_id, { what: r.what, verb: r.verb, href: r.href, kind: r.kind }])),
  client_sites: rows.filter((r) => r.kind === 'enquiry' || r.kind === 'booking'), ...extra,
} });
const studioCtx = (nav = STUDIO_LEVEL_NAV) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 2, nav, plan_key: 'agency', upsell: null } });

// ── the studio's Inbox ──
const OWN_FEED = { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, client_messages: [
  { type: 'message', project: 'Site build', project_id: 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee', client_id: 'c-own', client: 'Cedar Dental', created_at: '2026-11-28T00:00:00Z', needs_reply: true, count: 1, thread_key: 'client:c-own', unread: true, href: '/crm.html' },
], enquiries: [] } };

async function inbox(page: Page, rows: Array<Record<string, unknown>>) {
  await installApp(page, { api: {
    '/portal/context': studioCtx(), '/portal/feed': OWN_FEED, '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
    '/agency/needs-you': needsYou(rows),
  } as never });
  await page.goto('/inbox.html');
}

test.describe('the studio’s Inbox lists what waits on its clients’ sites (item 517)', () => {
  test('a client site’s enquiry and booking, with the customer’s name, counted as waiting like Home counts them', async ({ page }) => {
    await inbox(page, [ENQ, BOOK]);
    const row = (name: string) => page.locator('#rows .row', { hasText: name });
    await expect(row('Alder Plumbing')).toContainText('New enquiry from Live Visitor');
    await expect(row('Alder Plumbing').locator('.rchip')).toHaveText('Enquiry');
    await expect(row('Birch Bakery')).toContainText('Sam asked for a cake tasting: waiting for a yes');
    await expect(row('Birch Bakery').locator('.rchip')).toHaveText('Booking');
    await expect(page.locator('#lmeta')).toContainText('3 waiting for a reply');   // the client's message, the enquiry and the booking
    await expect(page.locator('#vseg [data-vchip="enquiries"] .n')).toHaveText('1');
    await expect(page.locator('#vseg [data-vchip="needs"] .n')).toHaveText('3');
    // the customer's filter finds their rows
    const filter = page.locator('#fClient');
    await expect(filter.locator('option')).toContainText(['All clients', 'Alder Plumbing', 'Birch Bakery', 'Cedar Dental']);
    await filter.selectOption({ label: 'Alder Plumbing' });
    await expect(page.locator('#rows .row')).toHaveCount(1);
    await expect(page.locator('#rows .row')).toContainText('Alder Plumbing');
    // it opens where it is answered: that client's own Inbox, on that enquiry
    await row('Alder Plumbing').click();
    const open = page.locator('#rpane').getByRole('link', { name: /Open and reply/ });
    await expect(open).toHaveAttribute('href', ENQ.href);
    await expect(page.locator('#rpane')).toContainText('It waits in Alder Plumbing’s own Inbox');
  });

  test('the Enquiries view lists them too, as new', async ({ page }) => {
    await inbox(page, [ENQ]);
    await page.locator('#vseg [data-vchip="enquiries"]').click();
    await expect(page.locator('#rows .row')).toHaveCount(1);
    await expect(page.locator('#lmeta')).toContainText('1 enquiry · 1 new');
  });
});

// ── Home: the card's own total, and the two counts by their words (sales item 231) ──
const row = (over: Record<string, unknown>) => ({ site_id: '', name: '', edition: 'presence', status: 'live', archived: false, tags: [], owner: 'owner@studio.example', assigned: [], has_notes: false,
  domain: null, domain_registrar: null, domain_expires_at: null, moments: 0, criticals: 0, open_opportunities: 0, plans_waiting: 0, drafts_waiting: 0, leads_waiting: 0, files_pending: 0,
  search_issues: 0, billing_issue: false, attention: 0, review_open: false, migration: null, last_published_at: '2026-11-01T00:00:00Z', unpublished_changes: false, last_change_at: null, ...over });

test.describe('Home says one count each, and the card’s own total (sales item 231)', () => {
  test('“6 customers you look after · 3 things need you”, and its list names sites and customers', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:agency', 'table'); } catch { /* denied */ } });
    const MONEY = { key: 'money:i1', kind: 'money', site_id: S1, client_id: C1, name: 'Alder Plumbing', what: 'invoice $400 is overdue by 3 days', when: 'Sent Nov 20', verb: 'Resend', href: '/crm.html' };
    await installApp(page, { api: {
      '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
      '/agency/portfolio': { data: [row({ site_id: S1, name: 'Alder Plumbing' }), row({ site_id: S2, name: 'Birch Bakery' })], counts: { customers: 6, sites: 8 } },
      '/agency/needs-you': needsYou([MONEY, ENQ, BOOK]),   // two customers, three things
      '/agency/kits': { data: [] }, '/studio/customers': { data: [] },
    } as never });
    await page.goto('/agency.html');
    await expect(page.locator('#phLine')).toHaveText('6 customers you look after · 3 things need you');
    await expect(page.locator('#lmeta')).toContainText('8 sites · 6 customers');
    await page.locator('#search').fill('alder');
    await expect(page.locator('#lmeta')).toContainText('1 shown');
  });
});

// ── Customers: Needs you finds a customer by their record (item 517) ──
test.describe('Customers’ Needs you follows Home’s list (item 517)', () => {
  test('a customer whose waiting enquiry names their record is in Needs you', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': studioCtx(),
      '/studio/customers': { data: [
        { client_id: C1, customer_site_id: null, project_id: 'p1', name: 'Alder Plumbing', email: 'hello@alder.example', status: 'active', open_support: 0, project_count: 1 },
        { client_id: 'eeeeeeee-9999-4999-8999-eeeeeeeeeeee', customer_site_id: null, project_id: 'p2', name: 'Quiet Quarry', email: 'hi@quarry.example', status: 'active', open_support: 0, project_count: 1 },
      ] },
      '/sales/receivables': { data: { items: [] } },
      '/agency/needs-you': needsYou([ENQ]),
    } as never });
    await page.goto('/customers.html');
    await expect(page.locator('[data-chip="attention"] .n')).toHaveText('1');
  });
});

// ── the Client portal page says where clients stand (sales item 231) ──
test.describe('Client portal: its numbers say what they count (sales item 231)', () => {
  test('in their portal, waiting, ran out and not invited, adding up to the sites', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': studioCtx(),
      '/agency/portal/overview': { data: { address: 'https://app.example/portal/bright', slug: 'bright', counts: { active: 8, joined: 2, waiting: 0, expired: 2, none: 4, recent: 1 }, clients: [], setup: [], can_edit: true } },
    } as never });
    await page.goto('/client-portal.html');
    const counts = page.locator('.counts');
    for (const [k, v] of [['In their portal', '2'], ['Waiting to join', '0'], ['Invite ran out', '2'], ['Not invited yet', '4']]) {
      await expect(counts.locator('div', { hasText: k }).locator('b')).toHaveText(v);
    }
    await expect(counts).not.toContainText('Active clients');
    await expect(counts.locator('.how')).toContainText('8 client sites in all; 1 came in during the last 30 days.');
  });
});

// ── Send an update: an audience counts people (sales item 231) ──
test.describe('Send an update: an audience says people (sales item 231)', () => {
  test('Your customers 5 people, beside Customers’ 6 customers (one has no email)', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': studioCtx(),
      '/broadcasts/segments': { data: { segments: [{ key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts.', count: 12 }, { key: 'customers', label: 'Your customers', description: 'Everyone you work for — each customer on your Customers page.', count: 5 }, { key: 'enquiries_30d', label: 'Recent enquiries (30 days)', description: 'People who enquired in the last month.', count: 1 }] } },
      '/broadcasts': { data: { broadcasts: [] } },
    } as never });
    await page.goto('/broadcasts.html');
    await expect(page.locator('[data-seg="customers"] .n')).toHaveText('5 people');
    await expect(page.locator('[data-seg="enquiries_30d"] .n')).toHaveText('1 person');
  });
});
