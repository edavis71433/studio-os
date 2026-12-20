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
    // builder item 810: what was asked comes back as one list (GET /projects/:id/asks, lib/project_asks.ts), the
    // reminder already counted only since it was asked, as the server's asksOf does
    if (path === `/projects/${PROJ}/asks`) return route.fulfill(json({ data: [
      { id: 'cccccccc-0000-4000-8000-000000000001', kind: 'questionnaire', title: 'About your business', state: 'waiting', overdue: false, due_date: null, asked_at: iso(9), answered_at: null, answer: '', reminded_at: iso(2), answers: 0 },
      { id: 'cccccccc-0000-4000-8000-000000000002', kind: 'survey', title: 'Check-in', state: 'waiting', overdue: false, due_date: null, asked_at: iso(1), answered_at: null, answer: '', answers: 0 },
    ] }));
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
  // builder item 810: the steps are one progress list, and what was asked one list beside it
  const logo = page.locator('#stepList .step', { hasText: 'Send your logo' });
  await expect(logo).toBeVisible();
  const when = await page.evaluate((d) => (window as any).ddsDate.short(d), iso(1));
  await expect(logo.locator('.s')).toContainText(`Reminder sent ${when}`);
  await expect(page.locator('#stepList .step', { hasText: 'Pick a colour' })).not.toContainText('Reminder sent');
  await expect(page.locator('#stepList .step', { hasText: 'Write the About page' })).not.toContainText('Reminder sent');
  const survey = page.locator('#askList .ask', { hasText: 'About your business' });
  await expect(survey).toContainText(`Reminder sent ${await page.evaluate((d) => (window as any).ddsDate.short(d), iso(2))}`);
  await expect(page.locator('#askList .ask', { hasText: 'Check-in' })).not.toContainText('Reminder sent');
});
