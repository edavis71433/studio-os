import { test, expect, Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// The Nov 30 speed test: the Needs you list behind the bell takes 1 to 2 s, and pages asked for it
// twice: the Inbox read the whole list and the bell then read its total, and Home's My to-dos and
// the frame's "due today" badge each asked for the same to-dos at the same moment. Now a page
// that reads the list or the to-dos itself hands them to the bell and the badge (shell.js
// bellFromPage and earlyBox, through window.__ddsEarly), and each is asked for once. The context hands back a
// stale total, so the bell would read its own number if nothing handed it one.
const TODOS_NAV = [...STUDIO_LEVEL_NAV.slice(0, 2), { key: 'todos', label: 'To-dos', items: [{ key: 'todos', label: 'To-dos', href: '/todos.html' }] }, ...STUDIO_LEVEL_NAV.slice(2)];
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html',
  attention_count: 7, attention_stale: true, nav: TODOS_NAV, scope: null,
} };
const ymd = (n: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const ROW = { key: 'enquiry:own:e1', kind: 'enquiry', site_id: null, client_id: null, name: 'Harbor Lane Bakery', what: 'a new enquiry through your website', when: 'today', verb: 'Reply', href: '/inbox.html#enquiries?sel=lead:e1' };
const NEEDS = { data: { rows: [ROW], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } };
const TASKS = { data: { partial: false, total: 1, items: [{ kind: 'deal_task', id: 't1', parent_id: 'd1', title: 'Send the quote', due: ymd(-1), context: 'Jordan Lee', href: '/pipeline.html?deal=d1', blocked: false, later: false, order: null }] } };
const HOME = {
  '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], client_messages: [], enquiries: [] } },
  '/agency/needs-you': NEEDS, '/sales/my-tasks': TASKS,
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] },
  '/sales/summary': { data: { total: 0, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/sales/deals': { data: [] }, '/sales/contacts': { data: [] }, '/sales/stages': { data: { labels: {} } },
  '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
};
/** Every call a page makes to one address, counted while it settles. */
function counter(page: Page) {
  const asked: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.includes('/functions/v1/presence/')) asked.push(u.pathname.replace(/^.*\/functions\/v1\/presence/, '') + u.search); });
  return (path: string) => asked.filter((a) => a.split('?')[0] === path);
}

test.describe('each slow list is asked for once on a page (the Nov 30 speed test)', () => {
  test('Home: Needs you and My to-dos once each, and the bell and the due badge show Home’s answers', async ({ page }) => {
    await installApp(page, { api: HOME as never });
    const asked = counter(page);
    await page.goto('/agency.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('1');   // Home's total, not the stale 7
    await expect(page.locator('#dds-due')).toContainText('1 late');
    await page.waitForTimeout(1600);   // past the shell's own 1.2 s read of a stale total
    expect(asked('/agency/needs-you'), 'one read of the list, no second read of its total').toHaveLength(1);
    expect(asked('/sales/my-tasks'), 'one read of the to-dos').toHaveLength(1);
  });

  test('the Inbox: Needs you once, and the bell shows its total', async ({ page }) => {
    await installApp(page, { api: HOME as never });
    const asked = counter(page);
    await page.goto('/inbox.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('1');
    await page.waitForTimeout(1600);
    expect(asked('/agency/needs-you'), 'one read of the list, no second read of its total').toHaveLength(1);
  });

  test('the Inbox: when its read fails the bell still reads its own number', async ({ page }) => {
    await installApp(page, { api: HOME as never });
    // registered after the pretend server, so it answers first: the list fails, its total doesn't
    await page.route('**/functions/v1/presence/agency/needs-you**', (route) => (route.request().url().includes('only=total')
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { total: 2, partial: false } }) })
      : route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom', message: 'That didn’t come through.' }) })));
    await page.goto('/inbox.html');
    await expect(page.locator('#dds-bell .dot')).toHaveText('2');
  });
});
