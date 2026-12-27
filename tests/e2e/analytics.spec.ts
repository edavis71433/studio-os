import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { headerAction } from './helpers/page-header';
import { installIosFocusSemantics } from './helpers/ios-focus';

// Slice 8 — analytics.html is the Business dashboard. Visual refresh (2026-10):
// the approved "Analytics — business dashboard" board — title + "As of", a
// period SEGMENTED CONTROL (role=group, aria-pressed) + Refresh, a strip of
// stat tiles per band (Sales · Your website) and two-column cards. Per-widget
// honesty is unchanged: null aggregates render empty states, never fake zeros.
const dashHead = (page: import('@playwright/test').Page) => page.getByRole('heading', { level: 1, name: 'Analytics' });
const seg = (page: import('@playwright/test').Page) => page.locator('#period');
const tileOf = (page: import('@playwright/test').Page, strip: string, name: string) =>
  page.locator(`${strip} .stat`, { has: page.locator('.kt', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
const DASH = { data: {
  period: 'this_month',
  generated_at: '2026-07-17T14:14:00Z',
  sales: {
    pipeline: { open: { count: 7, value_cents: 1240000 }, stages: [
      { stage: 'lead', label: 'New lead', count: 3, value_cents: 520000 },
      { stage: 'qualified', label: 'Qualified', count: 2, value_cents: 360000 },
      { stage: 'proposal', label: 'Proposal sent', count: 1, value_cents: 240000 },
      { stage: 'contract', label: 'Agreement out', count: 1, value_cents: 120000 },
    ] },
    won: { this_month: { count: 2, value_cents: 385000 }, last_month: { count: 1, value_cents: 145000 } },
    enquiries: { count: 9, unanswered: 3, weekly: [2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7, 6] },
    support: { open: 4, oldest_age_days: 2 },
    invoices: { paid_cents: 270000, sent_cents: 90000, overdue_cents: 25000, outstanding_cents: 115000, paid_count: 3, sent_count: 1, overdue_count: 1 },
    recent_wins: [
      { title: 'Patio rebuild — Sam R.', value_cents: 240000, closed_at: '2026-07-12T00:00:00Z' },
      { title: 'Site refresh — Marlow’s', value_cents: 145000, closed_at: '2026-07-03T00:00:00Z' },
    ],
  },
  website: {
    traffic: {
      visitors: 214, pageviews: 512, actions: 11,
      top_pages: [{ path: '/', views: 231 }, { path: '/services', views: 104 }, { path: '/contact', views: 54 }],
      top_sources: [{ source: 'Google', visits: 88, share: 41 }, { source: 'Direct', visits: 64, share: 30 }, { source: 'Instagram', visits: 34, share: 16 }],
      weekly: [10, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22],
      has_data: true,
    },
    search: { clicks: 38, impressions: 4100, period: '2026-06', top_terms: [
      { term: 'patio builder near me', clicks: 14, impressions: 890 },
      { term: 'davis landscaping', clicks: 11, impressions: 320 },
    ] },
  },
} };

// A visibly different second period, to prove the chip re-fetches + re-renders.
const DASH_30 = JSON.parse(JSON.stringify(DASH));
DASH_30.data.period = 'last_30';
DASH_30.data.sales.pipeline.open = { count: 9, value_cents: 9990000 };   // $99,900
DASH_30.data.website.traffic.visitors = 999;

// Everything-null: the dashboard must render honestly with no data at all.
const DASH_EMPTY = { data: {
  period: 'this_month', generated_at: '2026-07-17T14:14:00Z',
  sales: { pipeline: null, won: null, enquiries: null, support: null, invoices: null, recent_wins: [] },
  website: { traffic: null, search: null },
} };

test.describe('Analytics (Business dashboard)', () => {
  test('renders both bands with KPI values and the stage funnel', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.goto('/analytics.html');
    await expect(page.locator('#dds-shell .dds-nav')).toContainText('Analytics');
    await expect(dashHead(page)).toBeVisible();
    await expect(page.getByText(/^As of /)).toBeVisible();
    // both bands
    await expect(page.getByRole('heading', { name: 'Sales', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your website', exact: true })).toBeVisible();
    // Sales KPIs
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();   // open pipeline
    await expect(page.getByText('7 open deals')).toBeVisible();
    await expect(tileOf(page, '#salesStats', 'Won this month').locator('.v')).toHaveText('$3,850');   // won this month
    await expect(page.getByText('↑ vs last month')).toBeVisible();
    await expect(page.getByText('3 not yet answered')).toBeVisible();
    await expect(page.getByText('oldest waiting 2 days')).toBeVisible();
    // the stage bars: stage labels and values are real SVG text, and the whole
    // series (with counts) is the chart's accessible name
    await expect(page.getByText('New lead', { exact: true })).toBeVisible();
    await expect(page.getByText('$5,200', { exact: true })).toBeVisible();
    const bars = page.locator('section.card', { has: page.getByRole('heading', { name: 'Pipeline by stage' }) }).locator('svg[role="img"]');
    await expect(bars).toHaveAttribute('aria-label', /New lead \$5,200 \(3 deals\)/);
    await expect(bars).toHaveAttribute('aria-label', /Qualified \$3,600 \(2 deals\)/);
    await expect(bars).toHaveAttribute('aria-label', /Won \$3,850 \(2 deals\)/);
    // Website KPIs + tables
    await expect(page.getByText('214', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('512 page views')).toBeVisible();
    await expect(page.getByText('41% of visits')).toBeVisible();
    await expect(page.getByText('patio builder near me')).toBeVisible();
    await expect(page.getByText('Patio rebuild — Sam R.')).toBeVisible();
    // invoices donut hole total is real DOM text
    await expect(page.getByText('$1,150', { exact: true })).toBeVisible();
    await expect(page.getByText('Overdue · $250')).toBeVisible();
    // charts are SVG (no canvas) named for AT — the values are also text elsewhere
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await page.locator('.cb svg[role="img"]').count()).toBeGreaterThan(3);
  });

  test('the period segmented control is a real group of pressed buttons and switches the data (session-only)', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      const period = new URL(route.request().url()).searchParams.get('period');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(period === 'last_30' ? DASH_30 : DASH) });
    });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    const control = seg(page);
    await expect(control).toHaveAttribute('role', 'group');
    await expect(control).toHaveAttribute('aria-label', 'Period');
    // the four quick windows, in order (item 175's other presets sit under More dates, beside it)
    await expect(control.locator('[data-period]')).toHaveText(['This month', 'Last 30 days', 'This quarter', 'All time']);
    await expect(control.locator('[data-period="this_month"]')).toHaveAttribute('aria-pressed', 'true');   // opens unfiltered (default)
    await expect(control.locator('[aria-pressed="true"]')).toHaveCount(1);
    await control.locator('[data-period="last_30"]').click();
    await expect(page.getByText('$99,900', { exact: true })).toBeVisible();  // re-fetched
    await expect(page.getByText('999', { exact: true }).first()).toBeVisible();
    await expect(control.locator('[data-period="last_30"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(control.locator('[data-period="this_month"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(control.locator('[aria-pressed="true"]')).toHaveCount(1);
    // the re-render hands focus back to the pressed segment, not to the page
    await expect(control.locator('[data-period="last_30"]')).toBeFocused();
    // the segmented control itself opens nothing: no menu or listbox of periods (More dates is its own button, tested in analytics-dates-175.spec.ts)
    await expect(page.locator('#periodMenu, #periodBtn, [aria-haspopup="listbox"]')).toHaveCount(0);
  });

  // The segmented control is plain buttons (no popup, no focusout guard), so an
  // iOS tap — which blurs without focusing anything — has nothing to break.
  // Pinned with the iOS focus semantics anyway: see tests/e2e/helpers/ios-focus.ts.
  test('touch: tapping a period segment actually switches the period', { tag: '@touch' }, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop-chromium', 'touch-only behaviour');
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await installIosFocusSemantics(page);
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      const period = new URL(route.request().url()).searchParams.get('period');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(period === 'last_30' ? DASH_30 : DASH) });
    });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await seg(page).locator('[data-period="last_30"]').tap();
    await expect(seg(page).locator('[data-period="last_30"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('$99,900', { exact: true })).toBeVisible();   // re-fetched
  });

  test('Refresh re-fetches the dashboard route', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      calls++;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DASH) });
    });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    expect(calls).toBe(1);
    await (await headerAction(page, '#refreshBtn')).click();   // builder item 165: behind the header’s ⋯ on a phone
    await expect.poll(() => calls).toBe(2);
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
  });

  test('null aggregates render empty states — the invoices card hides, nothing fakes a zero', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH_EMPTY } });
    await page.goto('/analytics.html');
    await expect(dashHead(page)).toBeVisible();
    // invoices: null → the card is not rendered at all
    await expect(page.getByRole('heading', { name: 'Invoices' })).toHaveCount(0);
    // GSC not connected → honest empty state with a connect path, no invented number
    await expect(page.getByText('Not measured yet').first()).toBeVisible();
    await expect(page.getByText('Connect Search Console to see your Google numbers.')).toBeVisible();
    // traffic:null is a FAILED read — the visitors card says so, distinctly
    await expect(page.getByText('Visitor counts hit a hiccup')).toBeVisible();
    // widget empty states are headed (SLDS illustration pattern)
    await expect(page.getByText('No open deals')).toBeVisible();
    await expect(page.getByText('No enquiries yet')).toBeVisible();
    await expect(page.getByText('No visits yet').first()).toBeVisible();
  });

  test('deploy-order tolerance: a 404 from an old function is a calm warming-up state', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
    await page.goto('/analytics.html');
    await expect(page.getByText('This dashboard is warming up.')).toBeVisible();
    await expect(page.getByText('try again shortly')).toBeVisible();
  });

  test('a 500 on first load → the trouble state, distinct from 404-warming', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/analytics.html');
    await expect(page.getByText('We couldn’t load your analytics just now.')).toBeVisible();
    await expect(page.getByText('This dashboard is warming up.')).toHaveCount(0);
  });

  test('a slow older period response can never overwrite a newer render (stale-race guard)', async ({ page }) => {
    const DASH_Q = JSON.parse(JSON.stringify(DASH));
    DASH_Q.data.period = 'quarter';
    DASH_Q.data.sales.pipeline.open = { count: 4, value_cents: 4440000 };   // $44,400
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((r) => { releaseSlow = r; });
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.route('**/functions/v1/presence/analytics/dashboard**', async (route) => {
      const period = new URL(route.request().url()).searchParams.get('period');
      if (period === 'last_30') {   // the OLDER request — held until the newer one has rendered
        await slowGate;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DASH_30) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(period === 'quarter' ? DASH_Q : DASH) });
    });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await seg(page).locator('[data-period="last_30"]').click();   // slow (gated)
    await seg(page).locator('[data-period="quarter"]').click();   // fast, newer
    await expect(page.getByText('$44,400', { exact: true })).toBeVisible();
    await expect(seg(page).locator('[data-period="quarter"]')).toHaveAttribute('aria-pressed', 'true');
    releaseSlow();   // NOW the stale last_30 response lands — it must be discarded
    await page.waitForTimeout(250);
    await expect(page.getByText('$44,400', { exact: true })).toBeVisible();
    await expect(page.getByText('$99,900', { exact: true })).toHaveCount(0);
    await expect(seg(page).locator('[data-period="quarter"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page).locator('[data-period="last_30"]')).toHaveAttribute('aria-pressed', 'false');
  });

  test('a failed period switch rolls back fully — the pressed segment and the board untouched', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      const period = new URL(route.request().url()).searchParams.get('period');
      if (period === 'last_30') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DASH) });
    });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await seg(page).locator('[data-period="last_30"]').click();
    await expect(page.getByText('Couldn’t refresh just now.')).toBeVisible();
    // the board and the control stay exactly as they were — no half-committed press
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await expect(seg(page).locator('[data-period="this_month"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page).locator('[data-period="last_30"]')).toHaveAttribute('aria-pressed', 'false');
  });

  // list item 153: AI assistants are one source row, named underneath
  test('visits from AI assistants: one row in Where visitors come from, and which assistants under it', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic.top_sources = [{ source: 'Google', visits: 88, share: 41 }, { source: 'AI assistants', visits: 12, share: 6 }];
    D.data.website.traffic.ai_sources = [{ name: 'ChatGPT', visits: 9 }, { name: 'Perplexity', visits: 3 }];
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    const card = page.locator('section.card', { has: page.getByRole('heading', { name: 'Where visitors come from' }) });
    await expect(card.locator('.srcs')).toContainText('AI assistants');
    await expect(card.locator('.srcai')).toHaveText('From AI assistants: ChatGPT 9 · Perplexity 3');
  });

  test('no visits from AI assistants: no line for them', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.goto('/analytics.html');
    const card = page.locator('section.card', { has: page.getByRole('heading', { name: 'Where visitors come from' }) });
    await expect(card.locator('.srcs')).toContainText('Google');
    await expect(card.locator('.srcai')).toHaveCount(0);
  });

  test('traffic has_data:false → "Not measured yet" empty states, never zero KPIs', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = { visitors: 0, pageviews: 0, actions: 0, top_pages: [], top_sources: [], weekly: [0,0,0,0,0,0,0,0,0,0,0,0], has_data: false };
    D.data.website.search = null;
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await expect(page.getByText('Not measured yet').first()).toBeVisible();
    await expect(page.getByText('Visitor counts appear once your site is collecting them.')).toBeVisible();
    // a present-but-empty measurement is NOT a hiccup, and never a fake zero
    await expect(page.getByText('Visitor counts hit a hiccup')).toHaveCount(0);
    await expect(page.getByText('0', { exact: true })).toHaveCount(0);
  });

  // sales item 450: a payment on its way is neither owed nor overdue; it has its own line, only while there is one
  test('the invoice box: a payment on its way has a line of its own, and none of its money is “outstanding”', async ({ page }) => {
    const box = page.locator('section.card', { has: page.getByRole('heading', { name: 'Invoices', exact: true }) }), D = JSON.parse(JSON.stringify(DASH));
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(box.locator('.leg li')).toHaveText(['Paid · $2,700', 'Sent · $900', 'Overdue · $250']);
    Object.assign(D.data.sales.invoices, { paid_cents: 0, paid_count: 0, sent_cents: 40000, overdue_cents: 60000, outstanding_cents: 100000, processing_cents: 2000, processing_count: 1 });
    await page.reload();
    await expect(box.locator('.leg li')).toHaveText(['Paid · $0', 'Sent · $400', 'Overdue · $600', 'On its way · $20']);
    await expect(box.locator('.chartnote')).toHaveText('Outstanding · $1,000');
  });

  test('invoices:null → Recent wins spans the row, so the grid has no hole', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.sales.invoices = null;
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Invoices' })).toHaveCount(0);
    // the invoices card is gone, so Recent wins takes both columns — no hole
    await expect(page.locator('section.card', { has: page.getByRole('heading', { name: 'Recent wins' }) })).toHaveClass(/\bspan2\b/);
  });

  test('a failed Search Console read → a quiet catching-its-breath state, never the connect CTA', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.search = { unavailable: true };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await expect(page.getByText('Search data is catching its breath').first()).toBeVisible();
    // the user may well be connected — a hiccuped read never shows the connect path
    await expect(page.getByText('Connect Search Console')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Connect Search Console' })).toHaveCount(0);
  });

  // The scoped board is a DIFFERENT payload from the unscoped one: deals and
  // invoices live on the operator's agency site, so a client drill-in reads them
  // by converted_client_id / customer_client_id and the band is labelled
  // scope:'client'. Serving the rich UNSCOPED fixture here — as this test used to
  // — asserted $12,400 on a board that could only ever have returned zeros, which
  // is precisely why the empty Sales band shipped. The fixture is now scoped.
  const DASH_SCOPED = (() => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.sales.scope = 'client';
    // one converted deal — Juniper-shaped: won, so nothing is open
    D.data.sales.pipeline = { open: { count: 0, value_cents: 0 }, stages: [
      { stage: 'lead', label: 'New lead', count: 0, value_cents: 0 },
      { stage: 'qualified', label: 'Qualified', count: 0, value_cents: 0 },
      { stage: 'proposal', label: 'Proposal sent', count: 0, value_cents: 0 },
      { stage: 'contract', label: 'Agreement out', count: 0, value_cents: 0 },
    ] };
    D.data.sales.won = { this_month: { count: 0, value_cents: 0 }, last_month: { count: 1, value_cents: 480000 } };
    D.data.sales.recent_wins = [{ title: 'Juniper Kitchen + Wine Bar', value_cents: 480000, closed_at: '2026-07-22T00:00:00Z' }];
    D.data.sales.invoices = { paid_cents: 240000, sent_cents: 240000, overdue_cents: 0, outstanding_cents: 240000, paid_count: 1, sent_count: 1, overdue_count: 0 };
    return D;
  })();

  test('forwards the scope header (SC-1) on its dashboard call', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    let sentScope = '';
    await installApp(page, { api: { '/analytics/dashboard': DASH_SCOPED } });
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      sentScope = route.request().headers()['x-dds-scope-site'] || '';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DASH_SCOPED) });
    });
    await page.goto(`/analytics.html?client=${CLIENT}`);
    await expect(page.getByRole('heading', { name: 'Sales' })).toBeVisible();
    expect(sentScope).toBe(CLIENT);
    // drill links carry the scope through to the report surfaces
    await expect(page.getByRole('link', { name: 'View pipeline' }).first()).toHaveAttribute('href', `/pipeline.html?client=${CLIENT}`);
    // the won-deals landing carries the scope on top of its stage param (the tile's View + the card's Won deals)
    await expect(tileOf(page, '#salesStats', 'Won this month').getByRole('link', { name: 'View' }))
      .toHaveAttribute('href', `/pipeline.html?stage=won&client=${CLIENT}`);
    await expect(page.getByRole('link', { name: 'Won deals' })).toHaveAttribute('href', `/pipeline.html?stage=won&client=${CLIENT}`);
    // the insights drills stay ON this page (business-insights.html retired, Oct 2026)
    await expect(page.getByRole('link', { name: 'View website insights' }).first()).toHaveAttribute('href', '#insights');
  });

  test('D1: insights drills land on the Insights section; won-deals footers land on ?stage=won', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.route('**/functions/v1/presence/analytics/dashboard**', (route) => {
      const period = new URL(route.request().url()).searchParams.get('period');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(period === 'last_30' ? DASH_30 : DASH) });
    });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View website insights' }).first()).toHaveAttribute('href', '#insights');
    await expect(page.getByRole('link', { name: 'View search insights' }).first()).toHaveAttribute('href', '#insights');
    // SS5's D1 landing is live: BOTH won-deals drills (the Won-this-month tile's
    // View + Recent wins' "Won deals") target /pipeline.html?stage=won — the view
    // that provably renders won deals. No period: the pipeline's won view isn't
    // windowed (the deals API exposes no won-date filter), and both state their
    // own fixed windows — the discipline keeps period off targets that can't
    // honor it. The open-pipeline drill stays bare.
    await expect(page.getByRole('link', { name: 'View pipeline' }).first()).toHaveAttribute('href', '/pipeline.html');
    const wonTile = tileOf(page, '#salesStats', 'Won this month').getByRole('link', { name: 'View' });
    const wonCard = page.getByRole('link', { name: 'Won deals' });
    await expect(wonTile).toHaveAttribute('href', '/pipeline.html?stage=won');
    await expect(wonCard).toHaveAttribute('href', '/pipeline.html?stage=won');
    // switching the period keeps the drills on this page
    await seg(page).locator('[data-period="last_30"]').click();
    await expect(page.getByText('$99,900', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View website insights' }).first()).toHaveAttribute('href', '#insights');
    await expect(page.getByRole('link', { name: 'View pipeline' }).first()).toHaveAttribute('href', '/pipeline.html');
    // …while the stage=won targets stay stable across periods (not windowed)
    await expect(wonTile).toHaveAttribute('href', '/pipeline.html?stage=won');
    await expect(wonCard).toHaveAttribute('href', '/pipeline.html?stage=won');
  });

  test('D2: the period-windowed tiles say their window, matching their siblings', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    for (const [strip, name] of [['#salesStats', 'New enquiries'], ['#siteStats', 'Visits'], ['#siteStats', 'Actions taken']] as const) {
      await expect(tileOf(page, strip, name).locator('.s .w')).toHaveText(/This month$/);
    }
    // …and the tiles with a FIXED window (this month's wins, open support) carry none
    await expect(tileOf(page, '#salesStats', 'Won this month').locator('.w')).toHaveCount(0);
    await expect(tileOf(page, '#salesStats', 'Open support').locator('.w')).toHaveCount(0);
  });

  test('D3: Won this month speaks expected-deal-value truth', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.goto('/analytics.html');
    await expect(tileOf(page, '#salesStats', 'Won this month').locator('.v')).toHaveText('$3,850');
    await expect(page.getByText('expected value of 2 deals won')).toBeVisible();
  });

  test('mobile: the grid stacks to a single column', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'stacking is a phone-width concern');
    await installApp(page, { api: { '/analytics/dashboard': DASH } });
    await page.goto('/analytics.html');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    const cards = page.locator('.grid2 > .card');
    const first = await cards.nth(0).boundingBox();
    const second = await cards.nth(1).boundingBox();
    expect(first && second && Math.abs(first.x - second.x) < 2).toBeTruthy();   // same left edge → stacked
    expect(second!.y).toBeGreaterThan(first!.y + first!.height - 2);            // below, not beside
  });

  test('stencil loading shows only when the fetch runs >300ms, then cross-fades to data', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'timing probe once, on desktop');
    await installApp(page);
    await page.route('**/functions/v1/presence/analytics/dashboard**', async (route) => {
      await new Promise((r) => setTimeout(r, 900));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DASH_EMPTY) });
    });
    await page.goto('/analytics.html');
    await expect(page.locator('.st').first()).toBeVisible();     // slow fetch → stencil blocks
    await expect(dashHead(page)).toBeVisible();
    await expect(page.locator('.st')).toHaveCount(0);            // replaced by the real board
  });

  // ── the scoped Sales band: real per-client sales, honestly labelled ──────────
  test('scoped, the Sales band says whose sales these are and shows the client’s real win', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: { '/analytics/dashboard': DASH_SCOPED } });
    await page.goto(`/analytics.html?client=${CLIENT}`);
    await expect(page.getByRole('heading', { name: 'Sales' })).toBeVisible();
    // the band is the studio's sales relationship WITH this client — same
    // numbers, different meaning, so it is stated rather than guessed at
    await expect(page.getByText('Your deal and invoices with this customer.')).toBeVisible();
    // and the client's actual invoices are there — not "No invoices yet"
    await expect(page.getByRole('heading', { name: 'Invoices' })).toBeVisible();
    await expect(page.getByText('No wins yet')).toHaveCount(0);
  });

  test('“Won this month” with a win LAST month says so — never a bare $0', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    await installApp(page, { api: { '/analytics/dashboard': DASH_SCOPED } });
    await page.goto(`/analytics.html?client=${CLIENT}`);
    const wonCard = tileOf(page, '#salesStats', 'Won this month');
    // "$0 · none won yet" reads the same for "no wins", "wins last month" and
    // "this band cannot see your wins" — three very different situations
    await expect(wonCard).toContainText('none won yet this month');
    await expect(wonCard).toContainText('most recent win');
    await expect(wonCard).toContainText('$4,800');
  });

  // ── the draft gate: publishing comes before Search Console ───────────────────
  test('a DRAFT site is asked to publish, not to connect Search Console', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.search = { draft: true, publish_href: '/presence.html#publish' };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('Publish the site first').first()).toBeVisible();
    await expect(page.getByText('Google can’t measure a draft').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Publish the site' }).first())
      .toHaveAttribute('href', '/presence.html#publish');
    // the wrong step, asked every week, is what nagging is
    await expect(page.getByRole('link', { name: 'Connect Search Console' })).toHaveCount(0);
  });

  test('the draft publish link carries the scope BEFORE the fragment, not inside it', async ({ page }) => {
    const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.search = { draft: true, publish_href: '/presence.html#publish' };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto(`/analytics.html?client=${CLIENT}`);
    await expect(page.getByRole('link', { name: 'Publish the site' }).first())
      .toHaveAttribute('href', `/presence.html?client=${CLIENT}#publish`);
  });

  test('CONNECTED but with no month yet → the honest lag, and nothing to do', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.search = { waiting: true };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('Connected — waiting on Google').first()).toBeVisible();
    await expect(page.getByText('Google reports on whole past months').first()).toBeVisible();
    // a real connection must stop being nagged to connect
    await expect(page.getByRole('link', { name: 'Connect Search Console' })).toHaveCount(0);
    await expect(page.getByText('Not measured yet')).toHaveCount(0);
  });

  // ── the hosting gate: an established site at THEIR domain is not a draft ────
  // 9d955c6 gated purely on last_published_at, so a client whose website has been
  // live at their own domain for years — and which we do not host, so we will
  // never publish it — was told "Publish the site first". Search Console reports
  // on a verified DOMAIN property whoever serves the pages; there is nothing to
  // publish and the ask was useless. These pin the corrected distinction.
  test('an EXTERNAL client is never told to publish — the ask is for their address', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = { no_domain: true, external: true, record_href: '/presence.html#monitor' };
    D.data.website.hosting = {
      hosted: false, external: true, domain: null, domain_verified: false,
      visitors_measurable: false, visitors_reason: 'Visitor counts can’t come from here — this website isn’t hosted by the studio, so there’s no counter on its pages.',
      search_measurable: true, search_reason: 'Search numbers will work as soon as we know their website address — Google reports on a domain, whoever hosts it.',
    };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    // the wrong advice must be GONE, not merely reworded
    await expect(page.getByText('Publish the site first')).toHaveCount(0);
    await expect(page.getByText('Google can’t measure a draft')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Publish the site' })).toHaveCount(0);
    // and the right one in its place, pointing where the address is recorded
    await expect(page.getByText('Where is their website?').first()).toBeVisible();
    await expect(page.getByText('nothing to publish').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add their website address' }).first())
      .toHaveAttribute('href', '/presence.html#monitor');
  });

  test('an EXTERNAL client with a known domain gets the connect path, not the publish nudge', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = null;                       // ready to connect
    D.data.website.hosting = {
      hosted: false, external: true, domain: 'acmebakery.com', domain_verified: true,
      visitors_measurable: false, visitors_reason: 'Visitor counts can’t come from here — acmebakery.com isn’t hosted by the studio, so there’s no counter on its pages.',
      search_measurable: true, search_reason: 'Search numbers work fine: Google reports on the domain acmebakery.com, whoever hosts it.',
    };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('Publish the site first')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Connect Search Console' }).first())
      .toHaveAttribute('href', '/connections.html');
  });

  test('an EXTERNAL client is told WHICH numbers exist and why the others cannot', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;                      // no beacon ever runs on their pages
    D.data.website.search = { clicks: 38, impressions: 4100, period: '2026-06', top_terms: [] };
    D.data.website.hosting = {
      hosted: false, external: true, domain: 'acmebakery.com', domain_verified: true,
      visitors_measurable: false, visitors_reason: 'Visitor counts can’t come from here — acmebakery.com isn’t hosted by the studio, so there’s no counter on its pages. Their own analytics (or a connected Google Analytics) is where those numbers live.',
      search_measurable: true, search_reason: 'Search numbers work fine: Google reports on the domain acmebakery.com, whoever hosts it.',
    };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    // stated once, up front: what works, what does not, and the domain in question
    const note = page.locator('.bandnote');
    await expect(note).toBeVisible();
    await expect(note).toContainText('acmebakery.com isn’t hosted by the studio');
    await expect(note).toContainText('Search numbers work:');
    await expect(note).toContainText('Visitor numbers can’t:');
    // search still shows its REAL numbers — hosting never blocked it
    await expect(page.getByText('4,100 times seen in search').first()).toBeVisible();
    // and the visitor cards give the cause instead of a lie or a silent zero
    await expect(page.getByText('Not measured here').first()).toBeVisible();
    await expect(page.getByText('none of its pages carry our counter').first()).toBeVisible();
    await expect(page.getByText('Visitor counts appear once your site is collecting them')).toHaveCount(0);
    await expect(page.getByText('Once people start visiting, the trend shows here')).toHaveCount(0);
  });

  // ── the state 4d2e866 promised: "a connected Google Analytics holds these
  // numbers" — now, when GA4 is connected and reporting, the numbers ARRIVE,
  // always with their provenance. Never blended with first-party counts.
  test('an EXTERNAL client with GA4 reporting sees the numbers — labeled "via Google Analytics"', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;                      // no beacon on their pages, ever
    D.data.website.search = { clicks: 38, impressions: 4100, period: '2026-07', top_terms: [] };
    D.data.website.ga = { connected: true, has_data: true, visitors: 512, sessions: 683, pageviews: 2100, period: '2026-07', source: 'google_analytics' };
    D.data.website.hosting = {
      hosted: false, external: true, domain: 'juniperkitchen.example', domain_verified: true,
      visitors_measurable: false, visitors_reason: 'Visitor counts can’t come from here — juniperkitchen.example isn’t hosted by the studio, so there’s no counter on its pages. Their own analytics (or a connected Google Analytics) is where those numbers live.',
      search_measurable: true, search_reason: 'Search numbers work fine: Google reports on the domain juniperkitchen.example, whoever hosts it.',
    };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    // the numbers, with their source on them
    await expect(page.getByText('512').first()).toBeVisible();
    await expect(page.getByText('via Google Analytics').first()).toBeVisible();
    // the visitors tile stopped claiming the numbers can't exist
    const visitorsCard = page.locator('#siteStats .stat', { hasText: 'via Google Analytics' }).first();
    await expect(visitorsCard).not.toContainText('Not measured here');
    // the band note now explains the provenance instead of contradicting the card
    const note = page.locator('.bandnote');
    await expect(note).toContainText('via their connected Google Analytics');
    await expect(note).not.toContainText('Visitor numbers can’t:');
  });

  test('an EXTERNAL client with GA4 connected but NOT reporting keeps the honest explanation', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = null;
    D.data.website.ga = { connected: true, has_data: false };   // connected; first month hasn't landed
    D.data.website.hosting = {
      hosted: false, external: true, domain: 'juniperkitchen.example', domain_verified: true,
      visitors_measurable: false, visitors_reason: 'Visitor counts can’t come from here — juniperkitchen.example isn’t hosted by the studio, so there’s no counter on its pages. Their own analytics (or a connected Google Analytics) is where those numbers live.',
      search_measurable: true, search_reason: 'Search numbers work fine: Google reports on the domain juniperkitchen.example, whoever hosts it.',
    };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    // no fabricated numbers, no provenance label with nothing behind it
    await expect(page.getByText('via Google Analytics')).toHaveCount(0);
    await expect(page.getByText('Not measured here').first()).toBeVisible();
    await expect(page.getByText('none of its pages carry our counter').first()).toBeVisible();
  });

  test('a HOSTED site never blends GA4 into its first-party counts', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    // first-party measuring AND a ga block present: first-party wins, unlabeled
    D.data.website.ga = { connected: true, has_data: true, visitors: 99999, sessions: 1, pageviews: 1, period: '2026-07', source: 'google_analytics' };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('214').first()).toBeVisible();          // the first-party count
    await expect(page.getByText('99,999')).toHaveCount(0);              // GA's number never leaks in
    await expect(page.getByText('via Google Analytics')).toHaveCount(0);
  });

  test('a site WE host keeps the ordinary empty states — no external wording leaks', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = { draft: true, publish_href: '/presence.html#publish' };
    D.data.website.hosting = {
      hosted: true, external: false, domain: null, domain_verified: false,
      visitors_measurable: true, visitors_reason: 'Visitor numbers come from this website itself — every page we publish carries the counter.',
      search_measurable: true, search_reason: 'Search numbers come from Google Search Console once this website is live and connected.',
    };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.locator('.bandnote')).toHaveCount(0);
    await expect(page.getByText('Not measured here')).toHaveCount(0);
    // 9d955c6 REGRESSION GUARD: our own draft still gets the publish nudge
    await expect(page.getByText('Publish the site first').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Publish the site' }).first())
      .toHaveAttribute('href', '/presence.html#publish');
  });

  test('published and genuinely not connected → the connect CTA is finally right', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.search = null;
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByRole('link', { name: 'Connect Search Console' }).first())
      .toHaveAttribute('href', '/connections.html');
  });

  // builder list item 150: light and dark both
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious/critical axe violations on the dashboard (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: { '/analytics/dashboard': DASH } });
      await page.goto('/analytics.html');
      await page.waitForLoadState('networkidle');
      await expect(dashHead(page)).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(serious.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
});

// ── SS7: the AGENCY PORTFOLIO LENS — an unscoped agency operator lands on the
// same dashboard anatomy as the scoped Business dashboard (AN-7 retired).
// KPI band + insight cards come from /analytics/portfolio; the per-client
// rollup comes from /agency/portfolio (the read that carries site_id), and
// each row drills into that client's SCOPED Business dashboard.
const AGENCY_CTX = { data: {
  site_role: 'business_owner', edition: 'presence',
  edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: true, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV,
  plan_key: 'presence', upsell: null,
} };
const PORTFOLIO = { data: {
  headline: 'Across 3 customers, here’s what stands out.',
  client_count: 3,
  insights: [
    { key: 'growing', title: 'New inquiries', sentence: '2 of your 3 clients have new inquiries waiting.', number: 2, detail: 'Marlow’s Kitchen, Beacon Plumbing', tone: 'good' },
    { key: 'attention', title: 'Needs attention', sentence: '1 client needs a look.', number: 1, detail: 'Beacon Plumbing', tone: 'attention' },
    { key: 'search_not_connected', title: 'Connect Search Console', sentence: '1 of 3 clients needs Google Search Console connected.', number: 1, tone: 'neutral', href: '/connections.html?client=s3', cta: 'Connect it for them' },
  ],
  websites: [
    { name: 'Marlow’s Kitchen', draft_live: 'live', leads_waiting: 3, needs_attention: false, plan_status: 'active' },
    { name: 'Beacon Plumbing', draft_live: 'live', leads_waiting: 1, needs_attention: true, plan_status: 'active' },
    { name: 'Cedar Studio', draft_live: 'draft', leads_waiting: 0, needs_attention: false, plan_status: 'active' },
  ],
} };
const AGENCY_ROSTER = { data: [
  { site_id: 's1', name: 'Marlow’s Kitchen', edition: 'presence', status: 'live', plan_words: 'Website + tools', attention: 0, leads_waiting: 3 },
  { site_id: 's2', name: 'Beacon Plumbing', edition: 'monitor', status: 'ready', plan_words: 'Watch', attention: 2, leads_waiting: 1 },
  { site_id: 's3', name: 'Cedar Studio', edition: 'presence', status: 'draft', attention: 0, leads_waiting: 0 },   // an older server: no plan_words
] };
const AGENCY_API = { '/portal/context': AGENCY_CTX, '/analytics/portfolio': PORTFOLIO, '/agency/portfolio': AGENCY_ROSTER };

test.describe('Analytics (Agency portfolio lens)', () => {
  test('wears the dashboard anatomy: header · stat strip · insight cards · rollup · print', async ({ page }) => {
    await installApp(page, { api: AGENCY_API });
    await page.goto('/analytics.html');
    // the same title row as the business dashboard, one h1, an "All clients" chip
    await expect(dashHead(page)).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    // bold redesign: the studio's own numbers lead; the customers' chip and headline head their band
    await expect(page.locator('.bandsub .chip')).toHaveText('All sites');   // sales item 231: the band counts sites
    await expect(page.getByText(/^As of /)).toBeVisible();
    await expect(await headerAction(page, '#refreshBtn')).toBeVisible();   // builder item 165: in the header's row, behind ⋯ on a phone
    await expect(page.getByText('Across 3 customers, here’s what stands out.')).toBeVisible();
    // the stat strip — every number derived from the payload ('Needs attention'
    // is both a tile and an insight title, so tiles are looked up by strip)
    const kpi = (name: string) => tileOf(page, '#portfolioStats', name);
    await expect(kpi('Sites').locator('.v')).toHaveText('3');   // sales item 231: the client sites, as Sites counts them
    await expect(kpi('Sites').getByRole('link', { name: 'Open Sites' })).toHaveAttribute('href', '/sites.html');
    await expect(kpi('Needs attention').locator('.v')).toHaveText('1');
    await expect(kpi('Enquiries waiting').locator('.v')).toHaveText('4');   // 3 + 1 + 0
    await expect(kpi('Sites live').locator('.v')).toHaveText('2');
    await expect(kpi('Sites live')).toContainText('1 still in draft');
    // insight cards in the standard anatomy: title · tone chip · number · sentence · links
    const inquiries = page.locator('section.card.insight', { has: page.getByRole('heading', { name: 'New inquiries' }) });
    await expect(inquiries.locator('.tchip')).toHaveText('Good news');
    await expect(inquiries.locator('.kn')).toHaveText('2');
    await expect(inquiries).toContainText('2 of your 3 clients have new inquiries waiting.');
    await expect(inquiries).toContainText('Marlow’s Kitchen, Beacon Plumbing');
    await expect(page.locator('.tchip.warn')).toHaveText('Needs a look');
    await expect(page.getByRole('link', { name: 'Connect it for them' })).toHaveAttribute('href', '/connections.html?client=s3');
    // the per-client rollup: one row per client, name links drill SCOPED
    const rows = page.locator('.tscroll tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).getByRole('link', { name: 'Marlow’s Kitchen' })).toHaveAttribute('href', '/analytics.html?client=s1');
    await expect(rows.nth(1).getByRole('link', { name: 'Beacon Plumbing' })).toHaveAttribute('href', '/analytics.html?client=s2');
    await expect(rows.nth(1).locator('.pill.wait')).toHaveText('2 waiting');
    await expect(rows.nth(0).locator('.pill.ok')).toHaveText('all clear');
    // the print summary affordance survives the recut
    await expect(page.getByRole('button', { name: 'Print this summary' })).toBeVisible();
  });

  // SS7 item 3: the enriched /analytics/portfolio websites[] (site_id + visitors)
  // feeds a Visitors column in the rollup, joined by site_id. Feature-detected on
  // the payload SHAPE — an older function build renders EXACTLY the shipped table.
  const ENRICHED = { data: { ...PORTFOLIO.data, websites: [
    { site_id: 's1', name: 'Marlow’s Kitchen', draft_live: 'live', leads_waiting: 3, needs_attention: false, plan_status: 'active', visitors: 42 },
    { site_id: 's2', name: 'Beacon Plumbing', draft_live: 'live', leads_waiting: 1, needs_attention: true, plan_status: 'active', visitors: null },
    { site_id: 's3', name: 'Cedar Studio', draft_live: 'draft', leads_waiting: 0, needs_attention: false, plan_status: 'active', visitors: 0 },
  ] } };

  test('enriched websites[] adds the Visitors column, joined by site_id (null → honest dash)', async ({ page }) => {
    await installApp(page, { api: { ...AGENCY_API, '/analytics/portfolio': ENRICHED } });
    await page.goto('/analytics.html');
    await expect(page.getByRole('columnheader', { name: 'Visits (7 days)' })).toBeVisible();
    const rows = page.locator('.tscroll tbody tr');
    await expect(rows.nth(0).locator('td').last()).toHaveText('42');
    // null = the visits read failed server-side — an honest dash, NEVER a fake 0
    await expect(rows.nth(1).locator('td').last()).toHaveText('—');
    // a successful read with no visits is an honest 0
    await expect(rows.nth(2).locator('td').last()).toHaveText('0');
    // the stat strip is unchanged by the extra fields
    await expect(tileOf(page, '#portfolioStats', 'Enquiries waiting').locator('.v')).toHaveText('4');
    // no visitors_truncated marker → numbers presented as exact, no cap notice
    await expect(page.getByText(/hidden rather than shown short/)).toHaveCount(0);
  });

  // Data-honesty item 1: past the 20k visits cap the per-site split is built
  // from a subset — no per-client count is attributable as exact. The function
  // sends a single top-level visitors_truncated marker; the page renders the
  // honest unknown (— across the column) plus one calm notice, instead of
  // presenting possibly-short numbers as truth. Additive both ways: an old
  // function never sends the marker (numbers render as before), an old page
  // ignores it (no worse than today).
  test('visitors_truncated marker → em dashes across the Visitors column + one honest notice', async ({ page }) => {
    const TRUNCATED = { data: { ...ENRICHED.data, visitors_truncated: true } };
    await installApp(page, { api: { ...AGENCY_API, '/analytics/portfolio': TRUNCATED } });
    await page.goto('/analytics.html');
    // the column still exists (the shape is enriched) …
    await expect(page.getByRole('columnheader', { name: 'Visits (7 days)' })).toBeVisible();
    const rows = page.locator('.tscroll tbody tr');
    await expect(rows).toHaveCount(3);
    // … but every value is the honest unknown — including the row that carried 42
    await expect(rows.nth(0).locator('td').last()).toHaveText('—');
    await expect(rows.nth(1).locator('td').last()).toHaveText('—');
    await expect(rows.nth(2).locator('td').last()).toHaveText('—');
    await expect(page.getByText('42', { exact: true })).toHaveCount(0);
    // one calm notice says why
    await expect(page.getByText(/hidden rather than shown short/)).toBeVisible();
    // the rest of the rollup stays exact — enquiries and drill links untouched
    await expect(rows.nth(0).getByRole('link', { name: 'Marlow’s Kitchen' })).toHaveAttribute('href', '/analytics.html?client=s1');
    await expect(tileOf(page, '#portfolioStats', 'Enquiries waiting').locator('.v')).toHaveText('4');
  });

  test('older function payload (no site_id/visitors) renders EXACTLY the shipped table', async ({ page }) => {
    await installApp(page, { api: AGENCY_API });   // the legacy mock — websites[] rows carry neither field
    await page.goto('/analytics.html');
    await expect(page.locator('.tscroll tbody tr')).toHaveCount(3);
    // no Visitors column, no undefined-render — the four shipped columns only
    await expect(page.getByRole('columnheader', { name: /Visit/ })).toHaveCount(0);
    await expect(page.locator('.tscroll thead th')).toHaveCount(4);
    await expect(page.locator('.tscroll tbody tr').nth(0).locator('td')).toHaveCount(4);
  });

  // builder list item 426: the Plan column said "presence · live" and "monitor · ready", the site's
  // edition and status codes; it names the plan the way Sites does, and a dash when it isn't known
  test('the Plan column names each plan as Sites does, never the edition and status codes', async ({ page }) => {
    await installApp(page, { api: AGENCY_API });
    await page.goto('/analytics.html');
    await expect(page.locator('.tscroll tbody tr td:nth-child(2)')).toHaveText(['Website + tools', 'Watch', '—']);
    await expect(page.locator('.tscroll tbody')).not.toContainText(/presence|monitor|ready|live|draft/);
  });

  test('a rollup row click drills into that client’s SCOPED Business dashboard', async ({ page }) => {
    await installApp(page, { api: { ...AGENCY_API, '/analytics/dashboard': DASH } });
    await page.goto('/analytics.html');
    // click the row itself (not the name link) — the drill still fires
    await page.locator('.tscroll tbody tr[data-drill="/analytics.html?client=s2"] td').nth(1).click();
    await expect(page).toHaveURL(/analytics\.html\?client=s2/);
    // and the destination is the scoped Business dashboard (no rollup, no "All clients"), scope carried
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
    await expect(page.locator('.tscroll')).toHaveCount(0);
    await expect(page.locator('#phLine .chip')).toHaveCount(0);
  });

  test('a failed portfolio read is the TROUBLE state — never the all-quiet card', async ({ page }) => {
    await installApp(page, { api: AGENCY_API });
    await page.route('**/functions/v1/presence/analytics/portfolio**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/analytics.html');
    await expect(page.getByText('We couldn’t load your analytics just now.')).toBeVisible();
    await expect(page.getByText('All quiet.')).toHaveCount(0);
    await expect(page.locator('.tscroll')).toHaveCount(0);
  });

  test('a 404 from an older function build is the calm warming state', async ({ page }) => {
    await installApp(page, { api: AGENCY_API });
    await page.route('**/functions/v1/presence/analytics/portfolio**', (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
    await page.goto('/analytics.html');
    await expect(page.getByText('This dashboard is warming up.')).toBeVisible();
  });

  test('a failed ROSTER read degrades only the rollup — the board stands, with an honest line', async ({ page }) => {
    await installApp(page, { api: AGENCY_API });
    await page.route('**/functions/v1/presence/agency/portfolio**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/analytics.html');
    await expect(dashHead(page)).toBeVisible();
    await expect(tileOf(page, '#portfolioStats', 'Sites').locator('.v')).toHaveText('3');
    await expect(page.getByText('The customer-by-customer list wouldn’t load just now')).toBeVisible();
    await expect(page.locator('.tscroll tbody tr')).toHaveCount(0);
  });

  test('soft ↻ refresh keeps the last-good rollup when only the roster read fails', async ({ page }) => {
    let rosterFails = false;
    await installApp(page, { api: AGENCY_API });
    await page.route('**/functions/v1/presence/agency/portfolio**', (route) => {
      if (rosterFails) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(AGENCY_ROSTER) });
    });
    await page.goto('/analytics.html');
    await expect(page.locator('.tscroll tbody tr')).toHaveCount(3);
    // now the roster hiccups while the portfolio read stays fine — ↻ must NOT
    // trade three good rows for the couldn't-load line (loadDash discipline)
    rosterFails = true;
    await (await headerAction(page, '#refreshBtn')).click();   // builder item 165: behind the header’s ⋯ on a phone
    await expect(page.getByText('Couldn’t refresh the customer list just now.')).toBeVisible();
    await expect(page.locator('.tscroll tbody tr')).toHaveCount(3);   // last-good kept
    await expect(page.getByText('The customer-by-customer list wouldn’t load just now')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Marlow’s Kitchen' })).toBeVisible();
  });

  test('all-quiet renders ONLY on a successful empty read', async ({ page }) => {
    await installApp(page, { api: { ...AGENCY_API, '/analytics/portfolio': { data: {
      headline: 'All 3 customers are quiet and current — nothing needs you.',
      client_count: 3, insights: [], websites: PORTFOLIO.data.websites,
    } } } });
    await page.goto('/analytics.html');
    await expect(page.getByText('All quiet.')).toBeVisible();
    await expect(dashHead(page)).toBeVisible();
    await expect(page.locator('.tscroll tbody tr')).toHaveCount(3);   // the rollup still renders
  });

  test('zero clients: never "every client is current" — a calm first-client line instead', async ({ page }) => {
    await installApp(page, { api: { ...AGENCY_API,
      '/analytics/portfolio': { data: { headline: 'No customers yet.', client_count: 0, insights: [], websites: [] } },
      '/agency/portfolio': { data: [] },
    } });
    await page.goto('/analytics.html');
    await expect(dashHead(page)).toBeVisible();
    // the all-quiet wording would contradict an empty portfolio
    await expect(page.getByText('Every customer is current')).toHaveCount(0);
    await expect(page.getByText('Nothing to watch yet.')).toBeVisible();
    await expect(page.getByText('Add your first customer from your Studio tools')).toBeVisible();
    // the rollup keeps its own no-clients empty state
    await expect(page.getByText('No customers yet', { exact: false }).first()).toBeVisible();
  });

  // ── the Search Console band: every CTA lands somewhere that can act ──────────
  test('with several clients needing it, the card links EACH one — never /agency.html', async ({ page }) => {
    const PF = JSON.parse(JSON.stringify(PORTFOLIO));
    PF.data.insights = [{
      key: 'search_not_connected', title: 'Connect Search Console',
      sentence: '2 of 3 published clients need Google Search Console connected.',
      number: 2, tone: 'neutral',
      sites: [
        { id: 's1', name: 'Marlow’s Kitchen', href: '/connections.html?client=s1', cta: 'Connect Marlow’s Kitchen' },
        { id: 's2', name: 'Beacon Plumbing', href: '/connections.html?client=s2', cta: 'Connect Beacon Plumbing' },
      ],
      href: '/connections.html?client=s1', cta: 'Connect the first one',
    }];
    await installApp(page, { api: { ...AGENCY_API, '/analytics/portfolio': PF } });
    await page.goto('/analytics.html');
    // the shipped card fell back to /agency.html whenever >1 client needed it —
    // and `grep -c connections agency.html` is 0, so it landed nowhere that could act
    await expect(page.getByRole('link', { name: 'Connect Marlow’s Kitchen' })).toHaveAttribute('href', '/connections.html?client=s1');
    await expect(page.getByRole('link', { name: 'Connect Beacon Plumbing' })).toHaveAttribute('href', '/connections.html?client=s2');
    await expect(page.getByRole('link', { name: 'Choose a client' })).toHaveCount(0);
  });

  test('draft clients are asked to publish, not to connect Search Console', async ({ page }) => {
    const PF = JSON.parse(JSON.stringify(PORTFOLIO));
    PF.data.insights = [{
      key: 'search_draft', title: 'Publish the site first',
      sentence: '1 of 3 sites is still a draft. Google can’t measure a site it has never been able to visit.',
      number: 1, tone: 'neutral',
      sites: [{ id: 's3', name: 'Cedar Studio', href: '/presence.html?client=s3#publish', cta: 'Publish Cedar Studio' }],
      href: '/presence.html?client=s3#publish', cta: 'Publish Cedar Studio',
    }];
    await installApp(page, { api: { ...AGENCY_API, '/analytics/portfolio': PF } });
    await page.goto('/analytics.html');
    await expect(page.getByRole('heading', { name: 'Publish the site first' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Publish Cedar Studio' }))
      .toHaveAttribute('href', '/presence.html?client=s3#publish');
  });

  test('clients whose site we DON’T host are asked for their address, never to publish', async ({ page }) => {
    const PF = JSON.parse(JSON.stringify(PORTFOLIO));
    PF.data.insights = [{
      key: 'search_no_domain', title: 'Tell us where their website is',
      sentence: '1 of 3 clients has a website you don’t host, and no address on file. Google reports on a domain whoever hosts it — record the address and their search numbers start arriving. Nothing needs publishing.',
      number: 1, tone: 'neutral',
      sites: [{ id: 's3', name: 'Cedar Studio', href: '/presence.html?client=s3#monitor', cta: 'Add the website for Cedar Studio' }],
      href: '/presence.html?client=s3#monitor', cta: 'Add the website for Cedar Studio',
    }];
    await installApp(page, { api: { ...AGENCY_API, '/analytics/portfolio': PF } });
    await page.goto('/analytics.html');
    await expect(page.getByRole('heading', { name: 'Tell us where their website is' })).toBeVisible();
    await expect(page.getByText('Nothing needs publishing.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Publish the site first' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Add the website for Cedar Studio' }))
      .toHaveAttribute('href', '/presence.html?client=s3#monitor');
  });

  test('an older function build (href only, no sites[]) still renders its single link', async ({ page }) => {
    // additive both ways — the page must never depend on the new field
    await installApp(page, { api: AGENCY_API });
    await page.goto('/analytics.html');
    await expect(page.getByRole('link', { name: 'Connect it for them' }))
      .toHaveAttribute('href', '/connections.html?client=s3');
  });

  test('no serious/critical axe violations on the portfolio lens', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: AGENCY_API });
    await page.goto('/analytics.html');
    await page.waitForLoadState('networkidle');
    await expect(dashHead(page)).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(serious.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
  });
});

// ── The DOOR: recording an external website for an EXISTING client ───────────
// Eric's report: the scoped card said "Add their website address →" but the link
// landed on a screen with no visible affordance ("the other screenshot"), and a
// hosted-edition rebuild whose client is already live elsewhere was trapped at
// "Publish the site". Three fixes, end to end:
//   • the draft search state now ALSO names the record-the-address door,
//   • /presence.html#monitor routes to the Business view and shows the card for
//     a NON-monitor client whose site has never published here,
//   • recording a URL round-trips: POST /monitor/connect, then the card shows
//     the pending connection (the readiness flip itself is pinned in
//     tests/presence/external_client_door_test.mjs — pure searchReadinessState).
const PRESENCE_REBUILD_API = {
  // a hosted-edition site that has NEVER published — the rebuild-in-progress
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', last_published_at: null, template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Acme Bakery' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] },
  '/changes': { data: { count: 0, first_publish: true, changes: [], blockers: 0, warnings: 0, draft_hash: 'e2e-draft-hash' } },
  '/moments': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, updated_at: null, updated_by: null } },
  '/schedule': { data: { scheduled: [] } },
  '/content-library': { data: [] },
  '/knowledge/docs': { data: [] },
  '/monitor/connection': { data: null },
};

test.describe('External website door (existing client)', () => {
  test('the draft search state offers BOTH doors — publish here, or record the address elsewhere', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = { draft: true, publish_href: '/presence.html#publish', record_href: '/presence.html#monitor' };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    // the publish nudge survives — for a genuine greenfield it is still right
    await expect(page.getByText('Publish the site first').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Publish the site' }).first()).toBeVisible();
    // …and the alternative is named beside it, pointing where the address is recorded
    await expect(page.getByRole('link', { name: 'Record that website’s address' }).first())
      .toHaveAttribute('href', '/presence.html#monitor');
  });

  test('the record link carries the operator’s client scope, like every CTA on the page', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = { draft: true, publish_href: '/presence.html#publish', record_href: '/presence.html#monitor' };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html?client=site-9');
    await expect(page.getByRole('link', { name: 'Record that website’s address' }).first())
      .toHaveAttribute('href', '/presence.html?client=site-9#monitor');
  });

  test('an older function build (draft without record_href) degrades to publish-only — no dead link', async ({ page }) => {
    const D = JSON.parse(JSON.stringify(DASH));
    D.data.website.traffic = null;
    D.data.website.search = { draft: true, publish_href: '/presence.html#publish' };
    await installApp(page, { api: { '/analytics/dashboard': D } });
    await page.goto('/analytics.html');
    await expect(page.getByText('Publish the site first').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Record that website’s address' })).toHaveCount(0);
  });

  test('#monitor lands a NON-monitor client on a screen that can act: card visible, rebuild wording', async ({ page }) => {
    await installApp(page, { api: PRESENCE_REBUILD_API });
    await page.goto('/presence.html#monitor');
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#monitorCard')).toBeVisible();
    const btn = page.locator('#btnMonitorConnect');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveText('Add the website’s address');   // not the monitor edition’s "Connect my website"
    await expect(page.locator('#monitorCard .docsub')).toContainText('Already live somewhere else?');
  });

  test('a PUBLISHED hosted site keeps the card hidden — no second "website" surface', async ({ page }) => {
    const API = JSON.parse(JSON.stringify(PRESENCE_REBUILD_API));
    (API['/site'] as any).data.site.last_published_at = '2026-06-01T00:00:00Z';
    await installApp(page, { api: API });
    await page.goto('/presence.html#monitor');
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#monitorCard')).toBeHidden();
  });

  test('recording a URL round-trips: POST /monitor/connect, then the pending connection renders', async ({ page }) => {
    await installApp(page, { api: PRESENCE_REBUILD_API });
    // stateful /monitor mock registered AFTER installApp so it wins: GET answers
    // null until the POST lands, then answers the stored row — the real flow.
    let conn: Record<string, unknown> | null = null;
    let postedBody: Record<string, unknown> | null = null;
    await page.route(/\/functions\/v1\/presence\/monitor\//, (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (req.method() === 'POST' && path.endsWith('/monitor/connect')) {
        postedBody = req.postDataJSON();
        conn = { site_id: 's1', url: 'https://acmebakery.com/', domain: 'acmebakery.com', platform: 'custom', method: 'meta', token: 'dds-e2e', status: 'pending', verified_at: null, last_checked_at: null, last_check_note: '', instructions: 'Add this tag inside your homepage’s <head>: <meta name="dds-site-verification" content="dds-e2e">' };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: conn }) });
      }
      if (req.method() === 'GET' && path.endsWith('/monitor/connection')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: conn }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto('/presence.html#monitor');
    await page.locator('#btnMonitorConnect').click();
    await page.getByLabel('Your website’s address').fill('https://acmebakery.com');
    await page.locator('#monitorAddWrap [data-act="add"]').click();
    // the POST carried the URL (the server derives domain + proof token from it)
    await expect.poll(() => postedBody && (postedBody as any).url).toBe('https://acmebakery.com');
    // …and the card now shows the recorded website, waiting on the ownership proof
    await expect(page.locator('#monitorStatus')).toContainText('https://acmebakery.com/');
    await expect(page.locator('#monitorStatus')).toContainText('waiting on verification');
    await expect(page.locator('#btnMonitorConnect')).toBeHidden();
  });
});

// ── Insights: business-insights.html folded into Analytics (Oct 2026 workflow audit, change 1) ──
test.describe('Analytics — Insights section', () => {
  const INS = { data: { groups: [{ label: 'Your website', observations: [
    { icon: '🌐', observation: 'Your website was last updated 90 days ago.', detail: 'Fresh pages help people trust you.', why: 'Visitors notice stale hours.', should_i: 'A quick check of your hours is enough.', action_label: 'Open your website', action_href: '/presence.html' },
  ] }] } };
  test('renders the observations under the boards, with their one action', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH, '/business-insights': INS } });
    await page.goto('/analytics.html');
    const sec = page.locator('#insights');
    await expect(sec.getByRole('heading', { name: 'Insights' })).toBeVisible();
    await expect(sec.getByText('Your website was last updated 90 days ago.')).toBeVisible();
    await expect(sec.getByText('A quick check of your hours is enough.')).toBeVisible();
    await expect(sec.getByRole('link', { name: 'Open your website' })).toHaveAttribute('href', '/presence.html');
  });
  test('an empty read says so calmly; a failed read keeps the board standing', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH, '/business-insights': { data: { groups: [] } } } });
    await page.goto('/analytics.html');
    await expect(page.locator('#insights')).toContainText('Nothing to report just yet.');
    await page.route('**/functions/v1/presence/business-insights**', (r) => r.fulfill({ status: 500, body: '{}' }));
    await page.reload();
    await expect(page.locator('#insights')).toContainText('We couldn’t read your insights just now');
    await expect(page.getByText('$12,400', { exact: true })).toBeVisible();
  });
  test('the retired page forwards here, keeping the client scope', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH, '/business-insights': INS } });
    await page.goto('/business-insights.html?client=marlows');
    await expect(page).toHaveURL(/\/analytics\.html\?client=marlows#insights$/);
    await expect(page.locator('#insights')).toContainText('Your website was last updated 90 days ago.');
  });
});
