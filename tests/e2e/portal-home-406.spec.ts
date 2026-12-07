import { test, expect, Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder list item 406: the portal's Home in one read. A known client's visit to Home asked the
// server 14 things, one call each (Dec 7 2026, with one project, and one more per project). The
// context read now brings the others beside it (/portal/context?with=…, routes/portal_open.ts) and
// each read takes its part, so a visit is the one read and the domain card's live check. An older
// server answers without parts, and then every read goes out on its own, as before.
const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false };
const TASKS = [
  { id: 'c1', title: 'Send back your project questionnaire', status: 'todo', client_action_required: true, source: 'checklist:questionnaire_returned', derived: {} },
  { id: 'c2', title: 'Send your content and photos', status: 'todo', client_action_required: true, source: 'checklist:content_received', derived: {} },
];
const API: Record<string, unknown> = {
  '/portal/context': { data: {
    site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
    edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
    is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
    nav: [], studio: STUDIO, client_first_name: 'Maria',
  } },
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [{ key: `message-${PID}`, kind: 'message', project_id: PID, read: false, created_at: '2026-11-10T17:00:00Z', title: 'A new message' }], unread_count: 1 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: TASKS, events: [], deliverables: [], approvals: [], surveys: [], progress: { total: 2, done: 0, pct: 0 } } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/billing': { data: { invoices: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/client/website-thumb': { data: { html: '<html><body><h1>Fresh flowers daily</h1></body></html>', version: 'draft' } },
};
const ONE = 'GET /portal/context?with=';

function reads(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'OPTIONS') return;
    const m = r.url().match(/\/functions\/v1\/presence(\/[^?#]*)(\?[^#]*)?/);
    if (m) seen.push(`${r.method()} ${m[1]}${m[2] || ''}`);
  });
  return seen;
}
async function homeShown(page: Page): Promise<string> {
  await expect(page.locator('#needs-h')).toHaveText('Needs you · 2');
  await expect(page.locator('#main')).not.toHaveAttribute('inert', '');
  await page.waitForLoadState('networkidle');
  return page.locator('#main').innerText();
}

test.describe('the portal Home in one read (item 406)', () => {
  test('a first visit and a return visit: the one read, and the domain card’s own check', async ({ page }) => {
    await installApp(page, { api: API, oneRead: true });
    await pinClock(page);
    const seen = reads(page);
    await page.goto('/client.html');
    await homeShown(page);
    const first = [...seen];
    seen.length = 0;
    await page.goto('about:blank');
    await page.goto('/client.html');
    await homeShown(page);
    for (const visit of [first, seen]) {
      expect(visit.filter((r) => r.startsWith(ONE))).toHaveLength(1);
      expect(visit.filter((r) => !r.startsWith(ONE))).toEqual(['GET /client/domain']);
    }
    const asked = new URLSearchParams(first.find((r) => r.startsWith(ONE))!.slice(ONE.length - 'with='.length)).get('with')!.split(',').sort();
    expect(asked).toEqual(['ask', 'billing', 'book', 'documents', 'each_project', 'feed', 'notifications', 'pages', 'projects', 'reports', 'stats', 'thumb']);
  });

  test('Home reads the same from the one read as from an older server’s separate answers', async ({ page }) => {
    await installApp(page, { api: API, oneRead: true });
    await pinClock(page);
    await page.goto('/client.html');
    await homeShown(page);
    await page.goto('about:blank');
    await page.goto('/client.html');
    const one = await homeShown(page);   // a return visit, from the one read
    // an older server answers the context alone: each read goes out on its own, as before
    await page.unroute('**/functions/v1/presence/**');
    await installApp(page, { api: API });
    const seen = reads(page);
    await page.goto('about:blank');
    await page.goto('/client.html');
    expect(await homeShown(page)).toBe(one);   // the same return visit, from the separate answers
    expect(seen.filter((r) => r.startsWith(ONE))).toHaveLength(1);
    for (const r of ['GET /portal/feed', 'GET /client/projects', 'GET /client/notifications', `GET /client/projects/${PID}`, 'GET /client/billing', 'GET /client/website-stats']) expect(seen, r).toContain(r);
  });

  test('a link to a project asks for the reads every view needs, not Home’s own', async ({ page }) => {
    await installApp(page, { api: API, oneRead: true });
    await pinClock(page);
    const seen = reads(page);
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#main h1')).toHaveText('Website build');
    const asked = new URLSearchParams(seen.find((r) => r.startsWith(ONE))!.slice(ONE.length - 'with='.length)).get('with')!.split(',').sort();
    expect(asked).toEqual(['ask', 'feed', 'notifications', 'pages', 'projects']);
    for (const r of ['GET /portal/feed', 'GET /client/projects', 'GET /client/notifications']) expect(seen, r).not.toContain(r);
  });
});
