import { defineConfig, devices } from '@playwright/test';

// The fixtures are written in UTC (e.g. '2026-07-01T00:00:00Z' is expected to
// render as "Jul 1"), and the pages format dates in the BROWSER's zone. CI runs
// in UTC and passed; a laptop west of Greenwich rendered "Jun 30" and failed
// the same specs. Pin both halves — the Node side (specs that compute "today"
// with the same Intl calls the pages use) and every browser context — so the
// suite is the same suite wherever it runs.
process.env.TZ = 'UTC';
// The Nov 30 speed test, bug 2: every browser goes through tests/e2e/live-guard.setup.ts, which
// refuses the live servers, and live-guard.reporter.ts fails the run naming the test that asked.
// Each parallel slot has its own port (the base, chosen once in the main process and read by the
// workers, plus TEST_PARALLEL_INDEX), so a refusal names the slot and so the test; clear of other
// runs on this Mac. Always under 32768 (builder item 979): Linux gives the ports from there to 60999
// to connections of its own, and when it had given this one, a whole test machine ran nothing.
if (!process.env.LIVE_GUARD_PORT) process.env.LIVE_GUARD_PORT = String(20000 + ((process.pid * 17) % 12000));

// Builder item 843: roughly four in ten phones in the US are Android, and no test ran as one. Chrome at an Android
// phone's size runs these files alone: what a visitor opens, so published pages, booking and forms. The studio's own
// pages stay with the other three devices. tests/workflows/e2e_scope_test.mjs checks that every file named is there.
const VISITOR_SPECS = [
  'blocks-57', 'copyright-year-838', 'google-wall-545', 'header-fold-470', 'join-list', 'looks-473', 'message-bubble',
  'photo-once-nov-30', 'popup', 'published-sites-nov-22', 'published-sites-nov-29', 'site-features-554',
  'site-top-619-623', 'sites-fixes-dec-13', 'website-slips-828',
  'booking-471', 'booking-clock-977', 'booking-closed-1092', 'booking-deposits-312', 'booking-manage', 'booking-off-830',
  'form-check', 'form-files', 'forms-474', 'site-send',
];

// ── Studio OS browser E2E (Phase PW) ─────────────────────────────────────────
// The suite is HERMETIC: a local static server serves the real HTML/JS/CSS, and
// every test stubs the Supabase client + mocks the /functions/v1/presence API
// with fixtures (see tests/e2e/helpers/app.ts). So it exercises the REAL page
// behaviour against controlled data — no backend, no credentials, no data
// mutation. Deterministic, independent, repeatable, fast, CI-ready.
export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/live-guard.setup.ts',
  snapshotDir: './tests/e2e/__screenshots__',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,      // a stray test.only fails the CI gate
  retries: process.env.CI ? 1 : 0,
  // Two workers a machine, measured (builder item 419, Nov 22 2026). GitHub's machines for a
  // public repository have four cores, but four workers ran the phone's WebKit at 1.4 times
  // one worker's speed against 1.95 with two, and timed out a test that two never do; the
  // desktop gained almost nothing (2.1 against 1.9). The speed comes from the parts instead:
  // each device runs on machines of its own (.github/workflows/e2e.yml).
  workers: process.env.CI ? 2 : undefined,
  // On CI the JSON results feed scripts/e2e-summary.mjs, which names each flaky and
  // failed test on the run's summary page; a retried pass is otherwise only in the log.
  // The Nov 30 speed test, bug 2: live-guard.reporter.ts fails a run in which a test asked for a live server.
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }], ['list'], ['json', { outputFile: 'test-results/results.json' }], ['./tests/e2e/live-guard.reporter.ts']]
    : [['html', { open: 'never' }], ['list'], ['./tests/e2e/live-guard.reporter.ts']],
  timeout: 30_000,
  expect: { timeout: 7_000, toHaveScreenshot: { maxDiffPixelRatio: 0.02 } },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // The shell registers the real /sw.js, which calls skipWaiting() +
    // clients.claim() and so controls the page from its FIRST load. In WebKit
    // (the iPhone project) requests from a worker-controlled page bypass
    // page.route — even ones the worker's fetch handler declines — so a
    // cross-origin POST/PATCH reached the real Supabase host (CORS 401) and a
    // reload fetched the real supabase-js instead of the stub, landing on the
    // signed-out view. Chromium instruments worker traffic, which is why the
    // desktop project never saw it. No spec exercises the worker; keep it out
    // of the hermetic harness on every engine.
    serviceWorkers: 'block',
    timezoneId: 'UTC',   // see process.env.TZ above — fixtures are UTC
    // the Nov 30 speed test, bug 2: never the live servers (tests/e2e/live-guard.setup.ts); the
    // test server on this machine is reached directly
    proxy: { server: `http://127.0.0.1:${Number(process.env.LIVE_GUARD_PORT) + Number(process.env.TEST_PARALLEL_INDEX || 0)}`, bypass: '127.0.0.1,localhost' },
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'tablet', use: { ...devices['iPad (gen 7)'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'] } },
    { name: 'android', use: { ...devices['Pixel 7'] }, testMatch: VISITOR_SPECS.map((name) => `**/${name}.spec.ts`) },
  ],
  webServer: {
    command: 'npx http-server . -p 4173 -c-1 --silent',
    url: 'http://127.0.0.1:4173/today.html',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
