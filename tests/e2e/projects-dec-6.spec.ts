import { test, expect, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 593 (the Nov 30 test, the project page): a new questionnaire's form stayed open after
// it saved, with its words and a greyed Save; a project with one milestone drew it as a whole purple
// band, as if done; and the Board's note about empty projects sat below the first screen and named a
// "Table view" while the switch says List. Fixtures follow projects-board.spec.ts; names are made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
const P = (n: number) => `bbbbbbbb-0000-4000-8000-00000000059${n}`;
const pr = (done: number, total: number) => ({ done, total, pct: total ? Math.round((done * 100) / total) : 0 });
const LIST = { data: [
  { id: P(1), name: 'Website build', status: 'active', client_visible: true, client_id: 'c-maple', target_date: '2026-12-20' },
  { id: P(2), name: 'Maple Lane project', status: 'active', client_visible: true, client_id: 'c-maple', target_date: null },
  { id: P(3), name: 'Copper Kettle project', status: 'active', client_visible: true, client_id: 'c-proof', target_date: null },
  { id: P(4), name: 'Sample Shop project', status: 'active', client_visible: true, client_id: 'c-test', target_date: null },
], is_studio_view: true };
const empty = { progress: pr(0, 0), pending_approvals: 0, stage: null, next: null, waiting: null, overdue: 0, nothing_yet: true };
const PROGRESS = { data: {
  [P(1)]: { progress: pr(1, 4), pending_approvals: 0, stage: 'design', next: { title: 'Home page', theirs: false, due_date: null }, waiting: null, overdue: 0, nothing_yet: false },
  [P(2)]: empty, [P(3)]: empty, [P(4)]: empty,
} };
const CUSTOMERS = { data: [{ client_id: 'c-maple', name: 'Maple Lane Gardens', person_name: 'Gary' }, { client_id: 'c-proof', name: 'Copper Kettle', person_name: '' }, { client_id: 'c-test', name: 'Sample Shop', person_name: '' }] };
const api = () => ({
  '/projects': LIST, '/projects/progress': PROGRESS, '/studio/customers': CUSTOMERS, '/support': { data: [] },
  [`/projects/${P(1)}`]: { data: { project: { ...LIST.data[0], description: '' }, milestones: [{ id: 'm1', title: 'Launch the site', status: 'pending', due_date: null, sort_order: 1 }], tasks: [], deliverables: [], approvals: [], progress: pr(1, 4), is_studio_view: true } },
  [`/projects/${P(1)}/report`]: { data: { summary: { progress: pr(1, 4), pending_approvals: 0 } } },
  [`/projects/${P(1)}/messages`]: { data: [] },
  [`/projects/${P(1)}/client-messages`]: { data: [], customer: null },
});

test.describe('Projects, Dec 6 (builder item 593)', () => {
  // builder item 810: the survey form became Ask the client; item 593's rule holds for it: once it sends, the
  // dialog closes, the list shows what was asked, and focus comes back to the button that opened it
  test('a question sent: the dialog closes, the list shows it, and focus is back on Ask the client', async ({ page }) => {
    let saved = false;
    await installApp(page, { api: api() as never });
    await page.route(new RegExp(`/functions/v1/presence/projects/${P(1)}/asks`), (route: Route) => {
      if (route.request().method() === 'POST') { saved = true; return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { kind: 'question', id: 'sv1', title: 'How did launch go?' }, emailed: true }) }); }
      return route.fulfill(json(saved ? [{ id: 'sv1', kind: 'question', title: 'How did launch go?', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-11-22T18:00:00Z', answered_at: null, answer: '' }] : []));
    });
    await page.goto(`/projects.html?project=${P(1)}`);
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="question"]').click();
    await page.locator('#ask-question').fill('How did launch go?');
    await page.locator('#askSend').click();
    await expect(page.locator('#askDlg')).toBeHidden();
    await expect(page.locator('#askList')).toContainText('How did launch go?');
    await expect(page.locator('.dds-toast')).toContainText('on their Home');
    await expect(page.locator('#askClient')).toBeFocused();
  });

  // builder item 810: the milestones' band is gone with the Path; item 593's point stands in the one list:
  // a milestone under way is a step still to do, never drawn as done
  test('one milestone under way is a step still to do in the one list, not drawn as done', async ({ page }) => {
    await installApp(page, { api: api() as never });
    await page.route(new RegExp(`/functions/v1/presence/projects/${P(1)}/asks`), (route: Route) => route.fulfill(json([])));
    await page.goto(`/projects.html?project=${P(1)}`);
    const step = page.locator('#stepList .step', { hasText: 'Launch the site' });
    await expect(step.locator('.sstate')).toHaveText('To do');
    await expect(step.locator('input[type="checkbox"]')).not.toBeChecked();
    await expect(step).not.toHaveClass(/\bdone\b/);
    await expect(page.locator('ol.path')).toHaveCount(0);
  });

  test('the Board says first, in the switch’s own word, that empty projects are in List, and List opens it', async ({ page }) => {
    await installApp(page, { api: api() as never });
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:projects', 'board'); } catch { /* */ } });
    await page.goto('/projects.html');
    const note = page.locator('#boardWaiting');
    await expect(note).toHaveText('3 projects with nothing in them yet are in List. Add a first step and they join the board.');
    await expect(note).not.toContainText('Table view');
    const noteBox = await note.boundingBox(), boardBox = await page.locator('.pboard').boundingBox();
    expect(noteBox!.y).toBeLessThan(boardBox!.y);             // above the board, where it is seen
    await note.getByRole('button', { name: 'List' }).click();
    await expect(page.locator('#dispTable')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#list')).toContainText('Maple Lane project');
  });
});
