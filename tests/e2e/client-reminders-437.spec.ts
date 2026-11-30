import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 437 (the full review of Nov 29 2026): the studio's project page says when a
// client was last reminded about a to-do or a questionnaire, counted only since it was last
// put to them (asked_at). A reminder from an earlier time it was put to them says nothing.

const DAY = 86_400_000;
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();
const PROJ = 'bbbbbbbb-0000-4000-8000-000000000437';
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const task = (id: string, title: string, over: Record<string, unknown>) => ({ id, title, detail: '', status: 'todo', priority: 'normal', client_visible: true, client_action_required: true, assigned_to: null, milestone_id: null, due_date: null, sort_order: 10, completed_at: null, source: 'manual', derived: {}, ...over });

async function studio(page: Page) {
  await installApp(page, { api: { '/studio/customers': { data: [] }, '/support': { data: [] } } });
  await page.route((u) => /\/presence\/projects(\/|$)/.test(u.pathname), (route) => {
    const u = new URL(route.request().url()), path = u.pathname.replace(/^.*\/presence/, '');
    if (path === '/projects') return route.fulfill(json({ data: [{ id: PROJ, name: 'Website build', status: 'active', client_visible: true, client_id: null }], is_studio_view: true }));
    if (path === '/projects/progress') return route.fulfill(json({ data: {} }));
    if (path === `/projects/${PROJ}/report`) return route.fulfill(json({ data: { summary: { progress: { done: 0, total: 3, pct: 0 }, pending_approvals: 0 } } }));
    if (path === `/projects/${PROJ}/surveys`) return route.fulfill(json({ data: [
      { id: 'cccccccc-0000-4000-8000-000000000001', title: 'About your business', status: 'active', client_visible: true, created_at: iso(9), asked_at: iso(9), last_reminded_at: iso(2) },
      { id: 'cccccccc-0000-4000-8000-000000000002', title: 'Check-in', status: 'active', client_visible: true, created_at: iso(1), asked_at: iso(1), last_reminded_at: null },
    ], is_studio_view: true }));
    if (path === `/projects/${PROJ}`) return route.fulfill(json({ data: { project: { id: PROJ, name: 'Website build', status: 'active', client_visible: true, client_id: null, description: '' }, milestones: [], deliverables: [], approvals: [], is_studio_view: true,
      tasks: [
        task('dddddddd-0000-4000-8000-000000000001', 'Send your logo', { asked_at: iso(4), last_reminded_at: iso(1) }),
        // reminded 30 days ago about an earlier time it was put to them; asked again 2 days ago
        task('dddddddd-0000-4000-8000-000000000002', 'Pick a colour', { asked_at: iso(2), last_reminded_at: iso(30) }),
        task('dddddddd-0000-4000-8000-000000000003', 'Write the About page', { client_visible: false, client_action_required: false, asked_at: null, last_reminded_at: null }),
      ] } }));
    return route.fulfill(json({ data: [] }));
  });
}

test('a to-do and a questionnaire say when the client was reminded, only since it was put to them', async ({ page }) => {
  await studio(page);
  await page.goto(`/projects.html?project=${PROJ}`);
  const logo = page.locator('.titem', { hasText: 'Send your logo' });
  await expect(logo).toBeVisible();
  const when = await page.evaluate((d) => (window as any).ddsDate.short(d), iso(1));
  await expect(logo.locator('.row2')).toContainText(`Reminder sent ${when}`);
  await expect(page.locator('.titem', { hasText: 'Pick a colour' }).locator('.row2')).not.toContainText('Reminder sent');
  await expect(page.locator('.titem', { hasText: 'Write the About page' }).locator('.row2')).not.toContainText('Reminder sent');
  const survey = page.locator('#svList .item', { hasText: 'About your business' });
  await expect(survey).toContainText(`Reminder sent ${await page.evaluate((d) => (window as any).ddsDate.short(d), iso(2))}`);
  await expect(page.locator('#svList .item', { hasText: 'Check-in' })).not.toContainText('Reminder sent');
});
