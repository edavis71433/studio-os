import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 206 (full review, Nov 22): the Inbox was the slowest page, and opening it marked every
// notice read. Now the list draws once the feed and the enquiries are in (the client sites' two reads,
// the slowest, join when they land), it asks for no /notifications list and marks no notice as it opens,
// and a "Worth a look" notice is read only when it is opened or scrolled past. The bell's "seen" mark
// (client messages, approvals, uploads) still moves once the list is on screen, to the moment the list
// was read. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-12T20:00:00Z'); });

const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', C1 = 'cccccccc-1111-4111-8111-cccccccccccc';
const nid = (n: number) => `a0000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const notice = (n: number, extra: Record<string, unknown> = {}) => ({ id: nid(n), kind: 'deal_followup', period: `p:${n}`, dismissible: true, tier: 'needs_you', priority: false, headline: `Follow up on deal ${n}`, body: '', href: '/pipeline.html', created_at: `2026-12-1${n % 2}T10:00:00Z`, unread: true, ...extra });
const studioCtx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 2, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const LIST_READ_AT = '2026-12-12T19:59:30.000Z';   // the feed's seen_through: when the list was read
const feed = (notices: unknown[]) => ({ data: { role: 'business_owner', seen_through: LIST_READ_AT, moments: [], notices, pending_approvals: [], last_published: null, client_messages: [
  { type: 'message', project: 'Site build', project_id: 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee', client_id: 'c-own', client: 'Cedar Dental', created_at: '2026-12-11T00:00:00Z', needs_reply: true, count: 1, thread_key: 'client:c-own', unread: true, href: '/crm.html' },
], enquiries: [] } });
const SITE_ENQ = { data: { enquiries: [{ id: 'se-1', site_id: S1, client_id: C1, customer_name: 'Alder Plumbing', form_kind: 'contact', name: 'Live Visitor', email: 'visitor@example.com', phone: '', message: 'Can you fix a leak?', status: 'new', waits: true, created_at: '2026-12-12T09:00:00Z', replies: [], files: [] }], more: false } };

// a read the test answers when it chooses (the slow ones)
function hold(page: Page, path: string) {
  let answer: ((body: unknown) => void) | null = null;
  const seen = new Promise<void>((asked) => {
    page.route(`**/functions/v1/presence${path}**`, async (route: Route) => {
      asked();
      const body = await new Promise<unknown>((r) => { answer = r; });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => { /* the page moved on */ });
    });
  });
  return { seen, release: (body: unknown) => { const a = answer; answer = null; if (a) a(body); } };
}
// every mark the page sends, every /notifications read it makes, and each time it moves the bell's seen mark
function watch(page: Page) {
  const marks: string[][] = [], notifications: string[] = [], seen: unknown[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!u.pathname.includes('/functions/v1/presence/')) return;
    if (/\/notifications$/.test(u.pathname)) notifications.push(`${r.method()} ${u.pathname}`);
    if (u.pathname.endsWith('/notifications/read') && r.method() === 'POST') seen.push(r.postDataJSON());
    if (u.pathname.endsWith('/threads/read') && r.method() === 'POST') { const b = r.postDataJSON() || {}; marks.push(b.thread_keys || (b.thread_key ? [b.thread_key] : [])); }
  });
  return { marks, notifications, seen };
}

test.describe('sales item 206: the Inbox draws sooner, and a notice is read only when it is seen', () => {
  test('the list draws before the client sites’ reads land; they join later; no /notifications list, no notice marked on opening', async ({ page }) => {
    const w = watch(page);
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': feed([notice(1)]), '/forms/inbox': { data: { submissions: [], unread: 0 } } } as never });
    const needs = hold(page, '/agency/needs-you'), site = hold(page, '/agency/site-enquiries');
    await page.goto('/inbox.html');
    await Promise.all([needs.seen, site.seen]);
    // both slow reads are still unanswered, and the list is already there
    await expect(page.locator('#rows .row', { hasText: 'Cedar Dental' })).toBeVisible();
    await expect(page.locator('#rows .row', { hasText: 'Alder Plumbing' })).toHaveCount(0);
    site.release(SITE_ENQ);
    needs.release({ data: { rows: [], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } });
    await expect(page.locator('#rows .row', { hasText: 'Alder Plumbing' })).toBeVisible();
    await expect(page.locator('#fClient option', { hasText: 'Alder Plumbing' })).toHaveCount(1);   // the filter offers them too
    await page.waitForTimeout(900);   // past the marks' 0.7 s gathering, so a mark made by opening would have gone
    expect(w.notifications, 'no /notifications list as the Inbox opens').toEqual([]);
    expect(w.marks.flat().filter((k) => k.startsWith('notice:')), 'no notice is marked just by opening the Inbox').toEqual([]);
    await expect(page.locator('#rows .row.sysrow', { hasText: 'Follow up on deal 1' })).not.toHaveClass(/isread/);
    expect(w.seen, 'the bell’s seen mark moves once, to when the list was read').toEqual([{ through: LIST_READ_AT }]);
  });

  test('a list read in a tab nobody is looking at moves the bell’s seen mark only once the tab is shown', async ({ page }) => {
    await page.addInitScript(() => {
      let state = 'hidden';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => state !== 'visible' });
      (window as unknown as { __showTab: () => void }).__showTab = () => { state = 'visible'; document.dispatchEvent(new Event('visibilitychange')); };
    });
    const w = watch(page);
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': feed([notice(1)]), '/forms/inbox': { data: { submissions: [], unread: 0 } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
      '/agency/site-enquiries': { data: { enquiries: [], more: false } } } as never });
    await page.goto('/inbox.html');
    await expect(page.locator('#rows .row', { hasText: 'Cedar Dental' })).toBeAttached();
    await page.waitForTimeout(600);
    expect(w.seen, 'nothing moves while the tab is hidden').toEqual([]);
    await page.evaluate(() => (window as unknown as { __showTab: () => void }).__showTab());
    await expect.poll(() => w.seen).toEqual([{ through: LIST_READ_AT }]);
  });

  test('an empty list waits for the client sites before it says all caught up', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, client_messages: [], enquiries: [] } }, '/forms/inbox': { data: { submissions: [], unread: 0 } } } as never });
    const needs = hold(page, '/agency/needs-you'), site = hold(page, '/agency/site-enquiries');
    await page.goto('/inbox.html');
    await Promise.all([needs.seen, site.seen]);
    await expect(page.locator('#rows .lempty')).toHaveText('Looking at your customers’ websites too…');
    site.release({ data: { enquiries: [], more: false } });
    needs.release({ data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } });
    await expect(page.locator('#rows .lempty')).toHaveText('✓ You’re all caught up.');
  });

  test('a notice scrolled past is marked read; the ones still in view are not', async ({ page }) => {
    const w = watch(page);
    const many = Array.from({ length: 30 }, (_, i) => notice(i + 1));
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': feed(many), '/forms/inbox': { data: { submissions: [], unread: 0 } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
      '/agency/site-enquiries': { data: { enquiries: [], more: false } } } as never });
    await page.goto('/inbox.html');
    const first = page.locator('#rows .row.sysrow', { hasText: 'Follow up on deal 1' }).first();
    await expect(first).toBeVisible();
    // scroll the list (its own box on a computer, the page on a phone or tablet) to the end, past the first notices
    await page.evaluate(() => {
      const r = document.getElementById('rows')!, st = getComputedStyle(r);
      if (st.overflowY === 'auto' || st.overflowY === 'scroll') r.scrollTop = r.scrollHeight; else window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await expect.poll(() => w.marks.flat().filter((k) => k.startsWith('notice:')).length, { timeout: 5000 }).toBeGreaterThan(0);
    const marked = new Set(w.marks.flat());
    expect(marked.has(`notice:${nid(1)}`), 'the first notice, scrolled off the top, is read').toBe(true);
    expect(marked.has(`notice:${nid(30)}`), 'the last one, still in view, is not').toBe(false);
    expect(w.marks.every((keys) => keys.length <= 50), 'sent together, at most 50 a call').toBe(true);
    await expect(first).toHaveClass(/isread/);
    await expect(first.locator('.rname')).toHaveText(/^✓ /);
  });

  test('a notice opened is marked read as the page leaves for it', async ({ page }) => {
    const w = watch(page);
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': feed([notice(7, { href: '/pipeline.html?deal=d1' })]), '/forms/inbox': { data: { submissions: [], unread: 0 } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
      '/agency/site-enquiries': { data: { enquiries: [], more: false } } } as never });
    await page.goto('/inbox.html');
    const row = page.locator('#rows .row.sysrow', { hasText: 'Follow up on deal 7' });
    await expect(row).toBeVisible();
    const sent = page.waitForRequest((r) => r.url().includes('/threads/read') && r.method() === 'POST' && JSON.stringify(r.postDataJSON() || {}).includes(nid(7)));
    await row.click();
    const req = await sent;
    expect(req.postDataJSON()).toEqual({ thread_keys: [`notice:${nid(7)}`] });
    await expect(page).toHaveURL(/\/pipeline\.html\?deal=d1/);
    expect(w.notifications, 'no /notifications list').toEqual([]);
  });

  test('a notice already read shows as read, and isn’t marked again', async ({ page }) => {
    const w = watch(page);
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': feed([notice(3, { unread: false }), notice(4)]), '/forms/inbox': { data: { submissions: [], unread: 0 } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
      '/agency/site-enquiries': { data: { enquiries: [], more: false } } } as never });
    await page.goto('/inbox.html');
    await expect(page.locator('#rows .row.sysrow', { hasText: 'Follow up on deal 3' })).toHaveClass(/isread/);
    await expect(page.locator('#rows .row.sysrow', { hasText: 'Follow up on deal 4' })).not.toHaveClass(/isread/);
    await page.waitForTimeout(900);
    expect(w.marks.flat()).toEqual([]);
  });

  // sales item 332 with 206: the money row's week is the server's own count, which takes in payments recorded by hand
  // and retainer charges. Those raise no paid notice, so a week no paid notice backs has nothing to mark: it shows as read
  const QUIET = { '/forms/inbox': { data: { submissions: [], unread: 0 } },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
    '/agency/site-enquiries': { data: { enquiries: [], more: false } } };
  const paid = (n: number, extra: Record<string, unknown> = {}) => notice(n, { kind: 'invoice_paid', period: `paid:i-${n}`, tier: 'update', headline: `Paid — Website ($100.00) from Fake Person ${n}`, href: '/invoices.html', created_at: '2026-12-11T10:00:00Z', ...extra });
  const weekFeed = (notices: unknown[], cents: number, count: number) => { const f = feed(notices); return { data: { ...f.data, money_week: { cents, count, at: '2026-12-11T18:00:00Z' } } }; };
  const moneyRow = (page: Page) => page.locator('#rows .row.sysrow', { hasText: 'Money in this week' });

  test('a money week no paid notice backs, a payment recorded by hand, shows as read and marks nothing', async ({ page }) => {
    const w = watch(page);
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': weekFeed([], 5000, 1), ...QUIET } as never });
    await page.goto('/inbox.html');
    await expect(moneyRow(page)).toContainText('Money in this week: $50 from 1 payment');
    await expect(moneyRow(page)).toHaveClass(/isread/);
    await page.waitForTimeout(900);
    expect(w.marks.flat()).toEqual([]);
  });

  test('a money week with a paid notice behind it stays unread until every one is read', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': weekFeed([paid(7, { unread: false }), paid(8)], 25000, 3), ...QUIET } as never });
    await page.goto('/inbox.html');
    await expect(moneyRow(page)).toContainText('Money in this week: $250 from 3 payments');
    await expect(moneyRow(page)).not.toHaveClass(/isread/);
  });

  test('a money week whose paid notices are all read shows as read', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studioCtx, '/portal/feed': weekFeed([paid(7, { unread: false }), paid(8, { unread: false })], 25000, 3), ...QUIET } as never });
    await page.goto('/inbox.html');
    await expect(moneyRow(page)).toContainText('Money in this week: $250 from 3 payments');
    await expect(moneyRow(page)).toHaveClass(/isread/);
  });
});
