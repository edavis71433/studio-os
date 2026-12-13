import { test, expect, Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 405: the app's reads from its own address. A read went to the server's address and
// the browser asked "may I?" before it (6 calls in 10). On the app's own address a read goes to /api
// there instead, which the host passes on to the server (_redirects), and needs no such check. A
// write keeps the direct address: the host gives up on a passed-on call after 26 seconds. On this
// test server every call goes direct, as before; localStorage 'dds-api' = 'same' sends the reads
// to /api here too, which the pretend server answers from the same fixtures.
const PID = '11111111-1111-4111-8111-111111111111';
const CLIENT_API: Record<string, unknown> = {
  '/portal/context': { data: {
    site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
    edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
    is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
    nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false }, client_first_name: 'Maria',
  } },
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [{ key: `message-${PID}`, kind: 'message', project_id: PID, read: false, created_at: new Date(Date.now() - 3_600_000).toISOString(), title: 'A new message' }], unread_count: 1 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], deliverables: [], approvals: [], surveys: [], progress: { total: 0, done: 0, pct: 0 } } },
  '/client/billing': { data: { invoices: [] } },
};

type Call = { method: string; via: 'direct' | 'same'; path: string };
function calls(page: Page): Call[] {
  const seen: Call[] = [];
  page.on('request', (r) => {
    if (r.method() === 'OPTIONS') return;
    const u = new URL(r.url());
    if (u.pathname.startsWith('/functions/v1/presence/')) seen.push({ method: r.method(), via: 'direct', path: u.pathname.replace('/functions/v1/presence', '') });
    else if (u.hostname === '127.0.0.1' && u.pathname.startsWith('/api/')) seen.push({ method: r.method(), via: 'same', path: u.pathname.slice('/api'.length) });
  });
  return seen;
}
const pick = (page: Page, how: 'same' | 'direct') => page.addInitScript((v) => { try { localStorage.setItem('dds-api', v); } catch { /* storage may be denied */ } }, how);

test.describe('the app reads from its own address (item 405)', () => {
  test('on the test server every call goes to the server direct, as before', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    const seen = calls(page);
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(seen.filter((c) => c.method === 'GET').length).toBeGreaterThan(3);
    expect(seen.filter((c) => c.via === 'same')).toEqual([]);
  });

  test('the portal: its reads go to /api on the page’s own address, and a write goes direct', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await pick(page, 'same');
    const seen = calls(page);
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const reads = seen.filter((c) => c.method === 'GET');
    expect(reads.length).toBeGreaterThan(3);
    expect(reads.filter((c) => c.via !== 'same')).toEqual([]);
    // opening What's new marks it seen: a write, which keeps the server's own address
    await page.locator('#navbell:visible, #bell:visible').first().click();
    await expect.poll(() => seen.filter((c) => c.method === 'POST' && c.path === '/client/notifications/read').map((c) => c.via)).toEqual(['direct']);
  });

  test('a studio page: the shell’s reads go to /api; “direct” turns it off in this browser', async ({ page }) => {
    await installApp(page);
    await pick(page, 'same');
    const seen = calls(page);
    await page.goto('/today.html');
    await page.waitForLoadState('networkidle');
    const reads = seen.filter((c) => c.method === 'GET');
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((c) => c.via !== 'same')).toEqual([]);
    await pick(page, 'direct');   // runs after the first on every load, so it wins
    seen.length = 0;
    await page.goto('/today.html');
    await page.waitForLoadState('networkidle');
    expect(seen.filter((c) => c.method === 'GET').length).toBeGreaterThan(0);
    expect(seen.filter((c) => c.via === 'same')).toEqual([]);
  });
});
