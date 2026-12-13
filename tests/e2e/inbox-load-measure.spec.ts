import { test } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 206: how soon the Inbox shows its list, measured on a local preview of the page, with each
// read answered after the time it took on production (function_edge_logs, an Inbox load at 3:48 PM
// Pacific on Dec 12: /portal/feed 643 ms, /forms/inbox 572 ms, /notifications 536 ms,
// /agency/site-enquiries 727 ms, /agency/needs-you 1097 ms, /portal/context 546 ms). Off unless asked:
//   MEASURE_INBOX=1 npx playwright test tests/e2e/inbox-load-measure.spec.ts --project=desktop-chromium
// INBOX_MS overrides the times as path=ms pairs ("/portal/feed=480,/forms/inbox=290"); INBOX_RUNS sets
// the runs (median taken); INBOX_KEPT=1 opens it as from another page of the app (the shell's menu kept
// from that page, so the page draws without waiting for it). Run it on main and on the branch with the
// same times, and compare.
test.skip(!process.env.MEASURE_INBOX, 'a measurement, not a test: MEASURE_INBOX=1 runs it');

const LIVE: Record<string, number> = { '/portal/context': 546, '/portal/feed': 643, '/forms/inbox': 572, '/notifications': 536, '/agency/site-enquiries': 727, '/agency/needs-you': 1097 };
for (const pair of String(process.env.INBOX_MS || '').split(',').filter(Boolean)) { const [p, ms] = pair.split('='); LIVE[p] = Number(ms); }
const RUNS = Number(process.env.INBOX_RUNS || 7);
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 2, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const feed = { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, enquiries: [], client_messages: [
  { type: 'message', project: 'Site build', project_id: 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee', client_id: 'c-own', client: 'Cedar Dental', created_at: '2026-12-11T00:00:00Z', needs_reply: true, count: 1, thread_key: 'client:c-own', unread: true, href: '/crm.html' },
] } };

{
  // the page asks for its reads as it starts (the shell's menu read runs beside them), so one case covers both
  test('the list shows', async ({ page }) => {
    test.setTimeout(120_000);
    await pinClock(page, '2026-12-12T20:00:00Z');
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await installApp(page, { api: { '/portal/context': ctx, '/portal/feed': feed, '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
        '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
        '/agency/site-enquiries': { data: { enquiries: [], more: false } } } as never });
      // each read answers after its production time (the pretend server answers the body)
      for (const [path, ms] of Object.entries(LIVE)) {
        await page.route(`**/functions/v1/presence${path}*`, async (route) => { await new Promise((r) => setTimeout(r, ms)); await route.fallback(); });
      }
      if (process.env.INBOX_KEPT) await page.addInitScript((c) => { try { sessionStorage.setItem('dds-ctx:e2e-owner:-', JSON.stringify({ at: Date.now(), data: c })); } catch { /* storage may be off */ } }, ctx.data);
      // the time the first row is on the page, from the page's own start (performance.now), not the test's clock
      await page.addInitScript(() => { new MutationObserver(() => { const w = window as unknown as { __rowAt?: number }; if (!w.__rowAt && document.querySelector('#rows .row')) w.__rowAt = performance.now(); }).observe(document, { childList: true, subtree: true }); });
      await page.goto('/inbox.html', { waitUntil: 'commit' });
      await page.locator('#rows .row', { hasText: 'Cedar Dental' }).waitFor({ state: 'visible', timeout: 20_000 });
      times.push(Math.round(await page.evaluate(() => (window as unknown as { __rowAt: number }).__rowAt)));
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
    const s = [...times].sort((a, b) => a - b);
    console.log(`INBOX: first row on the page after ${s[Math.floor(s.length / 2)]} ms (median of ${RUNS}: ${times.join(', ')})`);
  });
}
