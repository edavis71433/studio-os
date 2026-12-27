import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Builder item 1062 (seen live Dec 22 2026): an OK asked by mistake stood overdue in the client's portal, chased by email,
// and the project's page had nothing to press. The pretend studio below keeps what it is sent. Names are made up.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const PID = '10620000-0000-4000-8000-000000000001', FILE = '10620000-0000-4000-8000-00000000000f';
type Ask = { id: string; state: string; [k: string]: unknown };
const ASKS = (): Ask[] => [
  { id: 'a-page', kind: 'ok', title: 'The home page', state: 'waiting', overdue: true, due_date: '2026-12-21', asked_at: '2026-12-10T18:00:00Z', answered_at: null, answer: '' },
  { id: 'a-logo', kind: 'file', title: 'Logo files', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-12-09T18:00:00Z', answered_at: null, answer: '', file_id: FILE },
  { id: 'a-hours', kind: 'question', title: 'What time do you open?', state: 'answered', overdue: false, due_date: null, asked_at: '2026-12-08T18:00:00Z', answered_at: '2026-12-09T18:00:00Z', answer: 'Seven' },
];
async function open(page: Page, o: { refuse?: { status: number; body: unknown }; none?: boolean } = {}) {
  let asks = ASKS(); if (o.none) asks = asks.slice(0, 1);
  const sent: Array<[string, unknown]> = [];
  const project = { id: PID, name: 'Juniper Floral website', status: 'active', client_visible: true, client_id: 'c-juniper', deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-20T00:00:00Z' };
  const api: Record<string, unknown> = {
    '/projects': { data: [project], is_studio_view: true }, '/projects/progress': { data: {} },
    '/studio/customers': { data: [{ client_id: 'c-juniper', name: 'Juniper Floral Co.', person_name: 'Ivy Chen', customer_site_id: null, status: 'active' }] },
    '/sales/customers/c-juniper': { data: { client_id: 'c-juniper', business_name: 'Juniper Floral Co.', portal: { state: 'joined', email: 'ivy@juniper.example' } } },
    '/support': { data: [] },
    ['GET /projects/' + PID]: () => ({ data: { project, milestones: [], tasks: [], events: [], checklist: [], steps: [], step_count: { done: 0, total: 0, pct: 0 }, is_studio_view: true,
      approvals: asks.filter((a) => a.kind === 'file').map((a) => ({ id: a.id, subject_type: 'deliverable', subject_id: FILE, title: a.title, status: a.state === 'waiting' ? 'pending' : 'superseded', content_hash: 'h', client_visible: true, due_date: null })),
      deliverables: [{ id: FILE, title: 'Logo files', status: 'shared', client_visible: true, created_at: '2026-12-09T00:00:00Z' }] } }),
    [`/projects/${PID}/report`]: () => ({ data: { summary: { progress: { done: 0, total: 0, pct: 0 }, pending_approvals: 0, shared_files: 0 } } }),
    [`GET /projects/${PID}/messages`]: { data: [] }, [`/projects/${PID}/client-messages`]: { data: [], customer: null },
    [`GET /projects/${PID}/asks`]: () => ({ data: [...asks.filter((a) => a.state === 'waiting'), ...asks.filter((a) => a.state !== 'waiting')] }),
  };
  for (const a of ASKS()) api[`PATCH /projects/${PID}/asks/${a.id}`] = (b: { take_back: boolean }) => {
    sent.push([a.id, b]);
    asks = ASKS().slice(0, asks.length).map((x) => (x.id !== a.id ? asks.find((y) => y.id === x.id)! : b.take_back ? { ...x, state: 'taken_back', overdue: false, answered_at: '2026-12-27T18:00:00Z' } : x));
    return { data: { id: a.id, title: a.title, taken_back: b.take_back } };
  };
  await pinClock(page, '2026-12-27T18:00:00Z');
  await installApp(page, { api: api as never });
  if (o.refuse) await page.route((u) => u.pathname.endsWith('/functions/v1/presence/projects/' + PID + '/asks/a-page'), (route) => {
    sent.push(['a-page', route.request().postDataJSON()]);
    if (o.refuse!.status === 409) asks = asks.map((a) => (a.id === 'a-page' ? { ...a, state: 'approved', overdue: false, answered_at: '2026-12-27T17:59:00Z' } : a));
    return route.fulfill({ status: o.refuse!.status, contentType: 'application/json', body: JSON.stringify(o.refuse!.body) });
  });
  await page.goto('/projects.html?project=' + PID);
  await expect(page.locator('#askList .ask')).toHaveCount(asks.length);
  return { sent };
}
const row = (page: Page, id: string) => page.locator(`#askList .ask[data-ask-id="${id}"]`);
const back = (page: Page, id: string) => row(page, id).getByRole('button', { name: /^Take it back/ });
const toast = (page: Page, words: string) => page.locator('.dds-toast', { hasText: words });

test('1062: an OK asked by mistake is taken back, with Undo @touch', async ({ page }) => {
  const { sent } = await open(page);
  await expect(row(page, 'a-page')).toContainText('Overdue');
  await expect(page.locator('#askCount')).toHaveText('2 waiting');
  await expect(back(page, 'a-hours')).toHaveCount(0);   // answered: it stays
  if (test.info().project.use.hasTouch) { const small = (await smallTargets(page, '#asksCard')); expect(small, say(small)).toEqual([]); }
  expect((await new AxeBuilder({ page }).include('#asksCard').analyze()).violations.map((v) => v.id)).toEqual([]);
  await back(page, 'a-page').click();
  await expect(toast(page, '“The home page” is taken back. It’s off their portal, and no reminder goes out.')).toBeVisible();
  await expect(row(page, 'a-page')).toContainText('Taken back');
  await expect(row(page, 'a-page')).toContainText(/taken back Dec 27/);
  await expect(row(page, 'a-page')).not.toContainText('Overdue');
  await expect(back(page, 'a-page')).toHaveCount(0);
  await expect(page.locator('#askCount')).toHaveText('1 waiting');
  await expect(back(page, 'a-logo')).toBeFocused();   // on to the next that waits
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await toast(page, 'is taken back').getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page, '“The home page” is asked again.')).toBeVisible();
  await expect(row(page, 'a-page')).toContainText('Overdue');
  await expect(back(page, 'a-page')).toBeFocused();
  expect(sent).toEqual([['a-page', { take_back: true }], ['a-page', { take_back: false }]]);
});

test('1062: a file’s OK taken back leaves its row too; the last one leaves none waiting', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-apchip="' + FILE + '"]')).toHaveText('Awaiting approval');
  await back(page, 'a-logo').click();
  await expect(row(page, 'a-logo')).toContainText('Taken back');
  await expect(page.locator('[data-apchip="' + FILE + '"]')).toHaveCount(0);
  await back(page, 'a-page').click();
  await expect(page.locator('#askCount')).toHaveText('all answered');
  await expect(page.locator('#askClient')).toBeFocused();
});

test('1062: with nothing answered, taking the only one back says none waiting', async ({ page }) => {
  await open(page, { none: true });
  await back(page, 'a-page').click();
  await expect(page.locator('#askCount')).toHaveText('none waiting');
});

test('1062: one they answered first says so and shows it', async ({ page }) => {
  await open(page, { refuse: { status: 409, body: { error: 'answered', message: 'They’ve answered this one, so it stays.' } } });
  await back(page, 'a-page').click();
  await expect(toast(page, 'They’ve answered this one, so it stays.')).toBeVisible();
  await expect(row(page, 'a-page')).toContainText('Approved');
  await expect(back(page, 'a-page')).toHaveCount(0);
});

test('1062: a save that fails leaves it to press again', async ({ page }) => {
  await open(page, { refuse: { status: 502, body: { error: 'write_failed', message: 'That didn’t save. Try again in a moment.' } } });
  await back(page, 'a-page').click();
  await expect(toast(page, 'That didn’t save. Try again in a moment.')).toBeVisible();
  await expect(back(page, 'a-page')).toBeEnabled();
  await expect(row(page, 'a-page')).toContainText('Overdue');
});
