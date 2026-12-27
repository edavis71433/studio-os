import { test, expect } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 1041 (Dec 27 2026): a studio owner's own words read "Client" in the Inbox and on the project page, since
// a message keeps the kind of sign-in and that is the same for an owner and a customer. The server says whose each one is
// now (m.from), and the pages go by that; an answer without it reads as before. The server's half is driven in
// tests/presence/who_wrote_1041_test.mjs. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const PID = 'aaaaaaaa-1041-4041-8041-aaaaaaaaaaaa';
const said = (id: string, body: string, from: string | null, at: string) => ({ id, body, author_kind: 'client', audience: 'client', ...(from ? { from } : {}), created_at: at });

test('1041: a request in the Inbox says You beside the studio’s own answer', async ({ page }) => {
  await pinClock(page, '2026-12-22T18:00:00Z');
  await installApp(page, { api: {
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], last_published: null, pending_approvals: [], enquiries: [], client_messages: [{ type: 'support', id: 's-1', subject: 'The form', status: 'open', project: '', client_id: 'c-1', client: 'Harbor Bakery', created_at: '2026-12-21T18:00:00Z', thread_key: 'support:s-1', unread: true, needs_reply: false, href: '/projects.html?support=s-1' }] } },
    '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
    '/support/s-1': { data: { request: { id: 's-1', subject: 'The form', status: 'open', body: 'It doesn’t send.', created_at: '2026-12-20T18:00:00Z' }, is_studio_view: true, messages: [
      said('m1', 'Which page is it on?', 'studio', '2026-12-20T19:00:00Z'), said('m2', 'The contact page.', 'client', '2026-12-21T18:00:00Z'), said('m3', 'An older server’s row', null, '2026-12-21T19:00:00Z'),
    ] } },
  } as never });
  await page.goto('/inbox.html#support?sel=sup:s-1');
  const bubble = (words: string) => page.locator('#rpane .bub', { hasText: words });
  await expect(bubble('Which page is it on?').locator('.bwhen')).toContainText('You ·');
  await expect(bubble('The contact page.').locator('.bwhen')).toContainText('Client ·');
  await expect(bubble('An older server’s row').locator('.bwhen')).toContainText('Client ·');
});

test('1041: a project’s messages say You or Client, never the kind of sign-in', async ({ page }) => {
  await pinClock(page, '2026-12-22T18:00:00Z');
  const project = { id: PID, name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: null, deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-20T00:00:00Z' };
  await installApp(page, { api: {
    '/projects': { data: [project], is_studio_view: true }, '/projects/progress': { data: {} }, '/studio/customers': { data: [] }, '/support': { data: [] },
    [`GET /projects/${PID}`]: { data: { project, milestones: [], tasks: [], approvals: [], events: [], checklist: [], steps: [], step_count: { done: 0, total: 0, pct: 0 }, deliverables: [], is_studio_view: true } },
    [`GET /projects/${PID}/messages`]: { data: [said('m2', 'Lovely, thank you.', 'client', '2026-12-21T18:00:00Z'), said('m1', 'The photos are in.', 'studio', '2026-12-20T19:00:00Z')] },
    [`/projects/${PID}/client-messages`]: { data: [], customer: null }, [`/projects/${PID}/asks`]: { data: [] },
    [`/projects/${PID}/report`]: { data: { summary: { progress: { pct: 0, done: 0, total: 0 }, pending_approvals: 0, shared_files: 0 } } },
  } as never });
  await page.goto('/projects.html?project=' + PID);
  const line = (words: string) => page.locator('#msgList .item', { hasText: words }).locator('.mut');
  await expect(line('The photos are in.')).toHaveText('You');
  await expect(line('Lovely, thank you.')).toHaveText('Client');
});
