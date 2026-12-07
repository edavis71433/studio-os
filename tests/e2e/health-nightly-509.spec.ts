import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 509's last part: the Health Center shows the nightly browser run (e2e.yml on its
// schedule), read from GitHub's public API in the operator's browser, with no key and no server
// part. GitHub is answered here, so nothing reaches it; the failed tests' names are made up.
test.use({ timezoneId: 'America/Los_Angeles' });
test.beforeEach(async ({ page }) => { await pinClock(page); });   // Sunday Nov 22 2026, 10:00 AM Pacific

const HC = { data: { overall: 'ok', areas: [{ key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' }] } };
const REPO = '/repos/edavis71433/studio-os';
const RUN = 'https://github.com/edavis71433/studio-os/actions/runs/';
const ALL_RUNS = 'https://github.com/edavis71433/studio-os/actions/workflows/e2e.yml?query=event%3Aschedule';
const RUNS_ASK = REPO + '/actions/workflows/e2e.yml/runs?event=schedule&branch=main&per_page=1';
const run = (over: Record<string, unknown> = {}) => ({ id: 901, status: 'completed', conclusion: 'success', html_url: RUN + '901', run_started_at: '2026-11-22T11:23:00Z', created_at: '2026-11-22T11:23:00Z', updated_at: '2026-11-22T11:58:00Z', ...over });
// one failed test as Playwright's GitHub reporter writes it: once for the first try, once for its retry
const fail = (device: string, file: string, line: number, name: string) => ({ annotation_level: 'failure', path: file, start_line: line, title: `[${device}] › ${file}:${line}:7 › ${name}`, message: `1) [${device}] › ${file}:${line}:7 › ${name}\n\n    Error: expect(locator).toHaveText(expected) failed` });
type Answer = { runs?: unknown[] | number; jobs?: unknown[]; notes?: Record<string, unknown[]> };

/** GitHub's public API, answered here (after installApp, so it wins). Returns what the page asked. */
async function github(page: Page, answer: Answer): Promise<string[]> {
  const asked: string[] = [];
  await page.route('https://api.github.com/**', (route: Route) => {
    const u = new URL(route.request().url());
    asked.push(u.pathname + u.search);
    const send = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === REPO + '/actions/workflows/e2e.yml/runs') return typeof answer.runs === 'number' ? send({ message: 'API rate limit exceeded' }, answer.runs) : send({ total_count: (answer.runs || []).length, workflow_runs: answer.runs || [] });
    if (/\/actions\/runs\/\d+\/jobs$/.test(u.pathname)) return send({ total_count: (answer.jobs || []).length, jobs: answer.jobs || [] });
    const notes = /\/check-runs\/(\d+)\/annotations$/.exec(u.pathname);
    if (notes) return send((answer.notes || {})[notes[1]] || []);
    return send({ message: 'Not Found' }, 404);
  });
  return asked;
}
const card = (page: Page) => page.locator('#nrCard');
// since PR 651 the card is on Health's second tab, Behind the scenes, so a test opens that tab
async function open(page: Page) {
  await page.goto('/admin-health.html');
  await page.getByRole('tab', { name: /Behind the scenes/ }).click();
}
const A = 'tests/e2e/invoices-made-up.spec.ts', B = 'tests/e2e/bookings-made-up.spec.ts';
const NAME_A = 'The Invoices page › four totals on your day', NAME_B = 'Bookings › a moved booking keeps its status';
const FAILED: Answer = {
  runs: [run({ conclusion: 'failure' })],
  jobs: [
    { id: 11, name: 'browser on mobile (5 of 5)', conclusion: 'failure' },
    { id: 12, name: 'browser on desktop-chromium (3 of 3)', conclusion: 'failure' },
    { id: 13, name: 'browser on tablet (1 of 3)', conclusion: 'success' },
    { id: 14, name: 'browser', conclusion: 'failure' },
  ],
  notes: {
    '11': [
      { annotation_level: 'warning', path: '.github', start_line: 2, title: '', message: 'Node.js 20 is deprecated.' },
      { annotation_level: 'failure', path: '.github', start_line: 1614, title: '', message: 'Process completed with exit code 1.' },
      { annotation_level: 'notice', path: '.github', start_line: 946, title: '🎭 Playwright Run Summary', message: '  1 failed' },
      fail('mobile', A, 146, NAME_A), fail('mobile', A, 146, NAME_A),
    ],
    '12': [fail('desktop-chromium', A, 146, NAME_A), fail('desktop-chromium', B, 40, NAME_B)],
  },
};

test.describe('Health: the nightly browser run (builder item 509)', () => {
  test('a passed run says when it finished, on all three devices, with a link to it', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } as never });
    const asked = await github(page, { runs: [run()] });
    await open(page);
    await expect(page.locator('#nrH')).toHaveText('Nightly browser run');
    await expect(card(page).locator('.t')).toHaveText('Passed');
    await expect(card(page).locator('.pill')).toHaveText('Passed');
    await expect(card(page)).toHaveClass(/\bok\b/);
    await expect(card(page)).toContainText('The nightly browser run finished today at 3:58 AM: every test passed on the desktop, the tablet and the phone.');
    await expect(card(page).getByRole('link', { name: /Open the run on GitHub/ })).toHaveAttribute('href', RUN + '901');
    expect(asked).toEqual([RUNS_ASK]);
  });

  test('a failed run names each failed test once, with the devices it failed on, and asks only the failed parts @layout', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } as never });
    const asked = await github(page, FAILED);
    await open(page);
    await expect(card(page).locator('.t')).toHaveText('Failed: 2 tests');
    await expect(card(page).locator('.pill')).toHaveText('Failed');
    await expect(card(page)).toHaveClass(/\battention\b/);
    await expect(card(page)).toContainText('The nightly browser run finished today at 3:58 AM. These tests fail on main:');
    const items = card(page).locator('li');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).locator('.tn')).toHaveText(NAME_A);
    await expect(items.nth(0).locator('.tw')).toHaveText('On the phone and the desktop · ' + A);
    await expect(items.nth(1).locator('.tn')).toHaveText(NAME_B);
    await expect(items.nth(1).locator('.tw')).toHaveText('On the desktop · ' + B);
    await expect(card(page).getByRole('link', { name: /Open the run on GitHub/ })).toHaveAttribute('href', RUN + '901');
    // only the parts that failed were asked for their tests: not the tablet's passed part, nor the verdict job
    expect(asked.filter((a) => a.includes('/annotations')).sort()).toEqual([REPO + '/check-runs/11/annotations?per_page=100', REPO + '/check-runs/12/annotations?per_page=100']);
    // the card fits a phone: nothing runs off the side
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('no nightly run for two days: the card says so, and needs a look', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } as never });
    await github(page, { runs: [run({ run_started_at: '2026-11-19T11:23:00Z', created_at: '2026-11-19T11:23:00Z', updated_at: '2026-11-19T12:00:00Z' })] });
    await open(page);
    await expect(card(page).locator('.t')).toHaveText('Passed');
    await expect(card(page)).toContainText('finished Nov 19 at 4:00 AM');
    await expect(card(page)).toContainText('No nightly run since then. GitHub starts this repository’s scheduled runs late, and some days not at all.');
    await expect(card(page)).toHaveClass(/\battention\b/);
  });

  test('a run still going says it is running, since when', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } as never });
    await github(page, { runs: [run({ status: 'in_progress', conclusion: null, updated_at: '2026-11-22T11:40:00Z' })] });
    await open(page);
    await expect(card(page).locator('.t')).toHaveText('Running now');
    await expect(card(page).locator('.pill')).toHaveText('Running');
    await expect(card(page)).toContainText('The nightly browser run started today at 3:23 AM.');
  });

  test('when GitHub asks the page to wait, it says so plainly and links the runs', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } as never });
    await github(page, { runs: 403 });
    await open(page);
    await expect(card(page).locator('.t')).toHaveText('GitHub asked this page to wait');
    await expect(card(page)).toContainText('GitHub answers a browser 60 times an hour without a sign-in');
    await expect(card(page).getByRole('link', { name: /See the nightly runs on GitHub/ })).toHaveAttribute('href', ALL_RUNS);
  });

  test('the answer is kept for 10 minutes, a finished run’s tests are never asked twice, and a later miss shows the kept one', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } as never });
    const answer: Answer = { ...FAILED };
    const asked = await github(page, answer);
    await open(page);
    await expect(card(page).locator('.t')).toHaveText('Failed: 2 tests');
    const first = asked.length;   // the runs, the jobs and the two failed parts
    expect(first).toBe(4);
    // within 10 minutes: nothing asked again
    await page.reload();
    await expect(card(page).locator('.t')).toHaveText('Failed: 2 tests');
    expect(asked.length).toBe(first);
    // 11 minutes on: only the list of runs is asked; the same finished run keeps its named tests
    const age = () => page.evaluate(() => { const k = JSON.parse(localStorage.getItem('dds-nightly-run') || 'null'); k.at -= 11 * 60 * 1000; localStorage.setItem('dds-nightly-run', JSON.stringify(k)); });
    await age();
    await page.reload();
    await expect(card(page).locator('.t')).toHaveText('Failed: 2 tests');
    expect(asked.slice(first)).toEqual([RUNS_ASK]);
    // GitHub not answering later: the kept answer, said as such
    await age();
    answer.runs = 502;
    await page.reload();
    await expect(card(page).locator('.t')).toHaveText('Failed: 2 tests');
    await expect(card(page)).toContainText('GitHub didn’t answer just now, so this is what it said before.');
  });
});
