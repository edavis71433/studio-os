import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Builder item 594: Home's "Waiting on them" lists the projects that wait on their client too, by the rule Projects
// goes by (GET /sales/waiting, tests/presence/waiting_on_them_594_test.mjs), and says how many of each it counts.
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const DEAL = '11111111-1111-4111-8111-000000000001', P1 = 'cccccccc-0000-4000-8000-000000000001', P2 = 'cccccccc-0000-4000-8000-000000000002', P3 = 'cccccccc-0000-4000-8000-000000000003';
const WAITING = { data: { total: 3, cut: false, projects: [
  { id: P1, name: 'Website redesign', customer: 'Maple Street Bakery', kind: 'approval', title: 'Logo options', approvals: 1, todos: 2, since: day(-6) },
  { id: P2, name: 'Menu page', customer: 'Pat Lee', kind: 'approval', title: 'Menu draft', approvals: 1, todos: 0, since: day(-4) },
  { id: P3, name: 'Class sign-up', customer: '', kind: 'task', title: 'Share your logo', approvals: 0, todos: 1, since: day(-2) },
] } };
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const HOME: Record<string, unknown> = {
  '/portal/context': STUDIO_CTX,
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] },
  '/agency/needs-you': { data: { rows: [], rest: [], more: 0, total: 0, empty_line: '', partial: false, next_by_site: {}, next_by_client: {}, snoozed: [], snooze_ready: true } },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 500000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/deals': { data: [{ id: DEAL, title: 'Cedar Garage website', stage: 'proposal', expected_value_cents: 500000, converted_client_id: null, contact_name: 'Sam Cole', created_at: day(-9), updated_at: day(-3) }] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
  '/sales/waiting': WAITING,
};
const open = async (page: Page, over: Record<string, unknown> = {}) => { await installApp(page, { api: { ...HOME, ...over } }); await page.goto('/agency.html'); };
const row = (page: Page, id: string) => page.locator(`#waitList .row[data-wait="wait:project:${id}"]`);

test.describe('Home: Waiting on them counts the projects too (builder item 594)', () => {
  test('a file waiting for their OK and their to-dos are rows, beside the proposal', async ({ page }) => {
    await open(page);
    await expect(page.locator('#qt-wait')).toHaveText('Waiting on them 4');
    await page.locator('#qt-wait').click();
    await expect(page.locator('#waitMade')).toHaveText('1 proposal and 3 projects');
    await expect(page.locator('#waitList .row b')).toHaveText(['Maple Street Bakery', 'Pat Lee', 'Sam Cole', 'Class sign-up']);   // waiting longest first
    await expect(row(page, P1)).toContainText('Website redesign · 1 to approve and 2 to-dos of theirs');
    await expect(row(page, P2)).toContainText('Menu page · waiting for their OK on “Menu draft”');
    await expect(row(page, P3)).toContainText('their to-do: “Share your logo”');       // a project with no customer leads with its own name
    await expect(row(page, P3).locator('.what')).not.toContainText('Class sign-up');
    await expect(row(page, P1).locator('a.rowact')).toHaveAttribute('href', `/projects.html?project=${P1}`);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme }); await animationsDone(page);
      expect((await new AxeBuilder({ page }).include('#queue').analyze()).violations.map((v) => v.id), scheme).toEqual([]);
    }
  });

  test('projects only: the tab is there, with their number', async ({ page }) => {
    await open(page, { '/sales/deals': { data: [] }, '/sales/waiting': { data: { ...WAITING.data, total: 1, projects: [WAITING.data.projects[1]] } } });
    await expect(page.locator('#qt-wait')).toHaveText('Waiting on them 1');
    await page.locator('#qt-wait').click();
    await expect(page.locator('#waitList .row')).toHaveCount(1);
    await expect(page.locator('#waitMade')).toHaveCount(0);   // one row says it itself
  });

  test('projects that can’t be read are said, and never "nothing is waiting"', async ({ page }) => {
    await installApp(page, { api: { ...HOME, '/sales/deals': { data: [] } } });
    await page.route('**/functions/v1/presence/sales/waiting', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'The projects couldn’t be read just now.' }) }));
    await page.goto('/agency.html');
    await page.locator('#qt-wait').click();
    await expect(page.locator('#qp-wait')).toContainText('Your projects couldn’t be checked just now');
    await expect(page.locator('#qp-wait')).not.toContainText('Nothing is waiting on a customer');
  });

  test('a server without the read yet: the list is as it was', async ({ page }) => {
    await installApp(page, { api: HOME });
    await page.route('**/functions/v1/presence/sales/waiting', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' }));
    await page.goto('/agency.html');
    await expect(page.locator('#qt-wait')).toHaveText('Waiting on them 1');
    await page.locator('#qt-wait').click();
    await expect(page.locator('#waitList .row')).toHaveCount(1);
    await expect(page.locator('#waitNoProjects')).toHaveCount(0);
  });

  test('Projects says it counts projects', async ({ page }) => {
    const list = [P1, P2, P3].map((id, i) => ({ id, name: ['Website redesign', 'Menu page', 'Class sign-up'][i], status: 'active', client_visible: true, client_id: null, target_date: null }));
    const facts = (over: Record<string, unknown>) => ({ progress: { done: 1, total: 4, pct: 25 }, pending_approvals: 0, stage: 'design', next: null, waiting: null, overdue: 0, ...over });
    await installApp(page, { api: { '/projects': { data: list, is_studio_view: true }, '/studio/customers': { data: [] }, '/support': { data: [] },
      '/projects/progress': { data: { [P1]: facts({ pending_approvals: 1, waiting: { kind: 'approval', title: 'Logo options' } }), [P2]: facts({ pending_approvals: 1, waiting: { kind: 'approval', title: 'Menu draft' } }), [P3]: facts({}) } } } });
    await page.goto('/projects.html');
    await expect(page.locator('#phLine')).toHaveText('3 projects running · 2 waiting on them');
  });
});
