import { test, expect } from '@playwright/test';
import { installApp, pressButton, touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── SS12 — Admin-health ops chrome ───────────────────────────────────────────
// The operator's ONE operational read (/admin/health-center). SS12 gives it the
// SS8 cms-family chrome (as-of freshness · ↻ soft refresh keep-last-good · REQ_SEQ
// · distinct 401/403/404 · honest trouble/Try-again) and the analytics dashboard
// standard (KPI band + banded sections + real drill footers to fixing surfaces).
//
// Payload truth (supabase/functions/presence/lib/health_center.ts, verified —
// NOT invented): { data: { overall:'ok'|'attention', areas:[{key,label,state,
// detail}] } }. Ten fixed area keys, state ∈ ok|attention|off. There is NO
// server timestamp — the "as of" reflects the client read time, honestly.
const HC = { data: { overall: 'attention', areas: [
  { key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' },
  { key: 'cron', label: 'Scheduled operations', state: 'ok', detail: 'Running on schedule.' },
  { key: 'domains', label: 'Domains', state: 'attention', detail: '2 expiring within 30 days.' },
  { key: 'billing', label: 'Billing', state: 'attention', detail: '1 with payment trouble, 0 lapsed.' },
  { key: 'ai', label: 'AI', state: 'off', detail: 'Not configured (AI features degrade gracefully).' },
  { key: 'email', label: 'Email delivery', state: 'ok', detail: 'Configured — notices and receipts can send.' },
  { key: 'usage', label: 'Usage', state: 'ok', detail: '12 sites live.' },
  { key: 'errors', label: 'Errors', state: 'ok', detail: 'No recent failures.' },
  { key: 'alerts', label: 'Alerts', state: 'ok', detail: 'Nothing outstanding.' },
  { key: 'backups', label: 'Backups & recovery', state: 'attention', detail: 'Backups on, but a restore drill hasn’t been confirmed yet.' },
] } };
const HC_OK = { data: { overall: 'ok', areas: [
  { key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' },
  { key: 'usage', label: 'Usage', state: 'ok', detail: '1 site live.' },
] } };

const HEALTH_GLOB = '**/functions/v1/presence/admin/health-center';

// ── Builder item 358: the Hosting card sits in Money & usage, with the credits left, the pace and
//    whether publishing is on (lib/health_center.ts hostingArea), and opens Usage ──
test.describe('Admin Health Center — Hosting (builder item 358)', () => {
  test('Hosting sits in Money & usage, says the credits left and the pace, and opens Usage', async ({ page }) => {
    const detail = 'Pro, 5,000 credits a period; 1,100 of 5,000 credits left (78% used). At this pace that’s about 4 more days (to Nov 27), before it renews Dec 11. Publishing is on.';
    const hc = { data: { ...HC.data, areas: [...HC.data.areas, { key: 'hosting', label: 'Hosting', state: 'attention', detail }] } };
    await installApp(page, { api: { '/admin/health-center': hc } });
    await page.goto('/admin-health.html#behind');
    const card = page.locator('.card.area', { has: page.locator('.t', { hasText: /^Hosting$/ }) });
    // the band heading that comes before the card in the page
    const band = await card.evaluate((el) => { let n: Element | null = el; while (n && !n.matches('h2.band')) n = n.previousElementSibling || n.parentElement; return n ? n.textContent : null; });
    expect(band).toBe('Money & usage');
    await expect(card).toHaveClass(/attention/);
    await expect(card).toContainText('1,100 of 5,000 credits left (78% used)');
    await expect(card).toContainText('Publishing is on.');
    await expect(card.getByRole('link', { name: /Open Usage/ })).toHaveAttribute('href', '/usage.html');
  });
});

// ── Builder item 754: the daily outside copy and the nightly full test run, side by side in Notices ──
//    Builder item 1210: and the daily copy of the uploaded files, a card of its own beside them
test.describe('Admin Health Center — the outside copies and the nightly run (builder items 754 and 1210)', () => {
  test('two late copies and a red nightly run each say so, with a way to the runs', async ({ page }) => {
    const REPO = 'https://github.com/edavis71433/studio-os/actions/workflows/';
    const areas = [...HC.data.areas.filter((a) => a.key !== 'backups'),
      { key: 'backups', label: 'Backups', state: 'attention', detail: 'The newest outside copy of the database is from Dec 19, 1:20 AM Pacific, 2 days ago. One is due every day. A restore has been tried.', link: { href: `${REPO}database-copy.yml`, words: 'See the copies at GitHub' } },
      { key: 'nightly', label: 'Nightly test run', state: 'attention', detail: 'The nightly test run of Dec 21, 12:18 PM Pacific failed.', link: { href: `${REPO}e2e.yml?query=event%3Aschedule`, words: 'See the nightly runs at GitHub' } },
      { key: 'files_copy', label: 'Copy of uploaded files', state: 'attention', detail: 'The newest outside copy of the uploaded files is from Dec 18, 1:00 AM Pacific, 3 days ago. One is due every day.', link: { href: `${REPO}storage-copy.yml`, words: 'See the copies at GitHub' } }];
    await installApp(page, { api: { '/admin/health-center': { data: { ...HC.data, areas } } } });
    await page.goto('/admin-health.html#behind');
    for (const [name, says, link] of [['Backups', '2 days ago', 'See the copies at GitHub'], ['Nightly test run', 'failed.', 'See the nightly runs at GitHub'], ['Copy of uploaded files', '3 days ago', 'See the copies at GitHub']]) {
      const card = page.locator('.card.area', { has: page.locator('.t', { hasText: new RegExp(`^${name}$`) }) });
      const band = await card.evaluate((el) => { let n: Element | null = el; while (n && !n.matches('h2.band')) n = n.previousElementSibling || n.parentElement; return n ? n.textContent : null; });
      expect(band).toBe('Notices');
      await expect(card).toHaveClass(/attention/);
      await expect(card).toContainText(says);
      await expect(card.getByRole('link', { name: link })).toHaveAttribute('href', /^https:\/\/github\.com\/edavis71433\/studio-os\/actions\/workflows\//);
    }
  });
});

// ── Item 3 · Banded dashboard layout + KPI band (analytics standard) ──────────
test.describe('Admin Health Center — banded dashboard', () => {
  test('one area card per area, honest states, banded into sections', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('Some areas need a look.')).toBeVisible();
    await expect(page.locator('.card.area')).toHaveCount(10);
    await expect(page.getByText('Billing', { exact: true })).toBeVisible();
    await expect(page.getByText('a restore drill hasn’t been confirmed yet.')).toBeVisible();
    await expect(page.locator('.area.off')).toContainText('AI'); // unconfigured reads "off", not broken
    // the flat grid is replaced by analytics-style bands
    for (const band of ['Jobs & delivery', 'Reach', 'Money & usage', 'Notices']) {
      await expect(page.getByRole('heading', { name: band })).toBeVisible();
    }
  });

  test('KPI band shows only honest counts derived from the payload states', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    // 3 attention (domains, billing, backups) · 6 ok · 1 off — real, not invented
    await expect(page.locator('.kpi', { hasText: 'Needs a look' })).toContainText('3');
    await expect(page.locator('.kpi', { hasText: 'Running clean' })).toContainText('6');
    await expect(page.locator('.kpi', { hasText: /Off|not set up/ })).toContainText('1');
  });

  test('an all-clear payload reads calmly, not alarming', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC_OK } });
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('Everything is running normally.')).toBeVisible();
    await expect(page.locator('.card.area')).toHaveCount(2);
  });
});

// ── Item 2 · Area cards become real navigations (not dead ends) ───────────────
test.describe('Admin Health Center — drill footers to fixing surfaces', () => {
  test('areas with a fixing surface link to it; areas without stay non-interactive', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    // builder item 360: domains → the Domains page, email → broadcasts, billing → Stripe, usage → Usage (the old Growth page is retired)
    await expect(page.locator('.card.area', { hasText: 'Domains' }).locator('a[href="/domains.html"]')).toBeVisible();
    await expect(page.locator('.card.area', { hasText: 'Email delivery' }).locator('a[href="/broadcasts.html"]')).toBeVisible();
    await expect(page.locator('.card.area', { hasText: 'Billing' }).locator('a[href="https://dashboard.stripe.com/subscriptions"]')).toHaveAttribute('target', '_blank');
    await expect(page.locator('.card.area', { hasText: 'Usage' }).locator('a[href="/usage.html"]')).toBeVisible();
    await expect(page.locator('a[href*="admin-growth"]')).toHaveCount(0);
    // builder item 360: an area that needs a look and has no page of its own links where it is fixed
    await expect(page.locator('.card.area', { hasText: 'Backups & recovery' }).getByRole('link', { name: 'Run the restore drill' })).toHaveAttribute('href', /restore-drill\.yml$/);
    // …and one that is fine stays quiet: nothing to click
    await expect(page.locator('.card.area', { hasText: 'Errors' }).locator('a')).toHaveCount(0);
  });
});

// ── Sales item 131 · the Stripe key: which kind is held, and a check of each permission ──
// The card comes from the payload like any area; its check asks GET /admin/stripe-key
// (commerce/stripe_key.ts keyReport's shape) only when pressed, since it asks Stripe.
const keyLine = (id: string, resource: string, level: string, why: string, verdict: string, ok: boolean) => ({ id, resource, level, why, verdict, ok });
const HC_KEY = { data: { overall: 'attention', areas: [
  { key: 'billing', label: 'Billing', state: 'ok', detail: '1 active, all current.' },
  { key: 'stripe_key', label: 'Stripe key', state: 'attention', detail: 'Studio OS holds a full-power Stripe key. Swap it for a restricted key that can do only what Studio OS needs.' },
] } };
const FULL_KEY = { data: { kind: 'secret', live: true, ok: false, checked_at: '2026-11-16T20:00:00Z',
  summary: 'This key can do 2 things Studio OS never needs, such as refund a payment.',
  needs: [keyLine('plan_write', 'Prices', 'Write', 'make the price behind each invoice and retainer link', 'allowed', true),
    keyLine('balance_read', 'Balance', 'Read', 'Stripe’s fee on each payment, for the bookkeeper file', 'allowed', true)],
  must_not: [keyLine('charge_write', 'Charges', 'Write', 'refund a payment', 'allowed', false),
    keyLine('payout_write', 'Payouts', 'Write', 'send money out of Stripe', 'allowed', false)] } };
const GOOD_KEY = { data: { ...FULL_KEY.data, kind: 'restricted', ok: true, summary: 'A restricted key that can do everything Studio OS needs and nothing it was refused.',
  must_not: FULL_KEY.data.must_not.map((x) => ({ ...x, verdict: 'refused', ok: true })) } };

test.describe('Admin Health Center — the Stripe key (sales item 131)', () => {
  test('the card sits under Money & usage and checks the key only when asked', async ({ page }) => {
    let asked = 0;
    await installApp(page, { api: { '/admin/health-center': HC_KEY, '/admin/stripe-key': () => { asked++; return FULL_KEY; } } });
    await page.goto('/admin-health.html#behind');
    const card = page.locator('#stripeKeyCard');
    await expect(card).toContainText('Studio OS holds a full-power Stripe key');
    await expect(card.locator('.pill')).toHaveText('Needs a look');
    expect(asked).toBe(0);   // opening the page asks Stripe nothing
    const check = card.getByRole('button', { name: 'Check its permissions' });
    if (touchScreen()) expect((await check.boundingBox())!.height).toBeGreaterThanOrEqual(44);   // big enough for a finger
    await pressButton(check);
    await expect(card.locator('#keyRes')).toContainText('can do 2 things Studio OS never needs');
    await expect(card.locator('li.bad')).toHaveCount(2);
    await expect(card.locator('li.bad').first()).toContainText('Refund a payment. This key can do it.');
    await expect(card.locator('li.ok').first()).toContainText('Prices Write: make the price behind each invoice');
    await expect(card).toContainText('Nothing in Stripe was made or changed.');
    await expect(card.getByRole('button', { name: 'Check again' })).toBeVisible();
    expect(asked).toBe(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);   // the list wraps on a phone instead of pushing the page sideways
  });

  test('a restricted key that passes reads as all clear, every line ticked', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': { data: { overall: 'ok', areas: [{ key: 'stripe_key', label: 'Stripe key', state: 'ok', detail: 'A restricted key that can do only what Studio OS needs. Check its permissions to see each one.' }] } }, '/admin/stripe-key': GOOD_KEY } });
    await page.goto('/admin-health.html#behind');
    await pressButton(page.getByRole('button', { name: 'Check its permissions' }));
    await expect(page.locator('#keyRes .ks')).toHaveText('A restricted key that can do everything Studio OS needs and nothing it was refused.');
    await expect(page.locator('#keyRes li.ok')).toHaveCount(4);
    await expect(page.locator('#keyRes li.bad')).toHaveCount(0);
  });

  test('a check pressed too often says so and keeps the card as it was', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC_KEY } });
    await page.route('**/functions/v1/presence/admin/stripe-key', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'rate_limited', message: 'That was checked a moment ago. Try again in a few minutes.' }) }));
    await page.goto('/admin-health.html#behind');
    await pressButton(page.getByRole('button', { name: 'Check its permissions' }));
    await expect(page.locator('.dds-toast.err')).toContainText('checked a moment ago');   // the shell's toast, as a failure (builder item 101)
    await expect(page.locator('#keyRes')).toBeEmpty();
  });

  test('no key set is Off, with nothing to check', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': { data: { overall: 'ok', areas: [{ key: 'stripe_key', label: 'Stripe key', state: 'off', detail: 'No Stripe key is set, so invoices can’t be paid online.' }] } } } });
    await page.goto('/admin-health.html#behind');
    await expect(page.locator('#stripeKeyCard')).toContainText('No Stripe key is set');
    await expect(page.getByRole('button', { name: 'Check its permissions' })).toHaveCount(0);
  });
});

/** Builder item 165: the header's other actions sit in its row on a computer, behind ⋯ on a phone. */
async function openMore(page: import('@playwright/test').Page) {
  const dots = page.locator('header.dds-ph .dds-ph-dots');
  await expect(page.locator('#refreshBtn')).toBeAttached();
  if (await dots.isVisible() && !(await page.locator('#refreshBtn').isVisible())) await dots.click();
}
// ── Item 1 · Family chrome: as-of freshness · ↻ soft refresh keep-last-good ────
test.describe('Admin Health Center — family chrome', () => {
  test('renders an as-of freshness stamp and a refresh control', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    await expect(page.locator('#asof')).toContainText('As of');
    await openMore(page);   // builder item 165: on a phone they wait behind the header's ⋯
    await expect(page.locator('#asof')).toBeVisible();
    await expect(page.locator('#refreshBtn')).toBeVisible();
  });

  test('a failed ↻ soft refresh keeps the last good board and toasts — never wipes it', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    await expect(page.locator('.card.area')).toHaveCount(10);
    // the next read fails — the soft refresh must NOT destroy the good render
    await page.route(HEALTH_GLOB, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await openMore(page);
    await page.locator('#refreshBtn').click();
    await expect(page.locator('.dds-toast.err')).toContainText('Couldn’t refresh');   // the shell's toast, shown as a failure (builder item 101)
    await expect(page.locator('.card.area')).toHaveCount(10); // kept, not wiped
  });
});

// ── Item 1 · Distinct, honest failure states (401/403/404/trouble/empty) ──────
test.describe('Admin Health Center — honest states', () => {
  test('401 tells the operator to sign in', async ({ page }) => {
    await installApp(page);
    await page.route(HEALTH_GLOB, (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) }));
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('Sign in as an operator.')).toBeVisible();
  });

  test('403 is distinct and honest — operators only, never a blank or a fake all-good', async ({ page }) => {
    await installApp(page);
    await page.route(HEALTH_GLOB, (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('Operators only.')).toBeVisible();
    await expect(page.getByText('running normally')).toHaveCount(0); // no fake all-good
    await expect(page.locator('.card.area')).toHaveCount(0);          // not a blank grid of cards either
  });

  test('404 is distinct from a generic hiccup', async ({ page }) => {
    await installApp(page);
    await page.route(HEALTH_GLOB, (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('operations read isn’t available', { exact: false })).toBeVisible();
  });

  test('a generic failure offers Try again, and it recovers in place', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    let fail = true;
    await page.route(HEALTH_GLOB, (r) => fail
      ? r.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(HC) }));
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('Couldn’t load the Health Center.')).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.card.area')).toHaveCount(10);
  });

  test('a 200 with no areas is an honest empty, not a crash', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': { data: {} } } });
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('No health data.')).toBeVisible();
  });
});

// ── Item 5 · Standards: exactly one h1; no horizontal overflow at any width ────
test.describe('Admin Health Center — standards', () => {
  test('there is exactly one h1, and it names the page', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Health Center');
  });

  test('no horizontal overflow at this viewport', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('a normal load logs zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await installApp(page, { api: { '/admin/health-center': HC } });
    await page.goto('/admin-health.html#behind');
    await expect(page.locator('.card.area').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
});

// ── Item 4 · Batch A A11 preserved: the shell theme toggle still flips the page,
//    now re-skinned onto shell.css's canonical --dds-* palette (the hand-copied
//    light values move to the shell's; --off stays the one page-local neutral). ─
test.describe('Admin Health Center — theme blocks (A11, re-skinned onto --dds-*)', () => {
  test('data-theme=dark flips the page tokens; light flips them back', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC_OK } });
    await page.goto('/admin-health.html#behind');
    const read = (name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await read('--bg')).toBe('#131120');   // look refresh E (Nov 2026)
    expect(await read('--ok')).toBe('#7fd3a5');   // = shell --dds-good (dark)
    expect(await read('--attn')).toBe('#e3b06b'); // = shell --dds-warn (dark)
    expect(await read('--off')).toBe('#9a92a6');  // page-local neutral (kept)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    expect(await read('--bg')).toBe('#f3f3f8');
    expect(await read('--ok')).toBe('#11744a');   // = shell --dds-good (light)
    expect(await read('--attn')).toBe('#94530a'); // = shell --dds-warn (light)
    expect(await read('--off')).toBe('#7a7280');  // page-local neutral (kept)
  });
});

// ── Builder items 416 and 420 · crashes and database changes, read where an operator looks ──
// Every request that crashes writes one ops_errors row; the Health Center counts them
// (lib/health_center.ts crashesArea), sends the newest ten with the payload (routes/admin.ts,
// recent_crashes) and compares the database's change ledger with the code (changesArea).
const HC_CRASH = { data: { overall: 'attention', areas: [
  { key: 'cron', label: 'Scheduled operations', state: 'ok', detail: 'Running on schedule.' },
  { key: 'crashes', label: 'Server crashes', state: 'attention', detail: '8 crashes in the last hour: something is broken for someone, and the alarm is sounding. The newest are listed below.' },
  { key: 'changes', label: 'Database changes', state: 'attention', detail: 'The newest database change here is 0259; this code needs 0261. Run the apply packs after 0259, in order, then release.' },
], recent_crashes: [
  { what: 'POST /site', said: 'TypeError: Cannot read properties of undefined (reading \'sections\')', at: '2026-11-22T17:58:00Z' },
  { what: 'GET /portal/context', said: 'RangeError: Invalid time value', at: '2026-11-21T09:15:00Z' },
] } };

test.describe('Admin Health Center — crashes and database changes (builder items 416, 420)', () => {
  test('the crashes area sits with the jobs, the changes area with the notices, and the newest crashes follow', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/admin/health-center': HC_CRASH } });
    await page.goto('/admin-health.html#behind');
    const jobs = page.getByRole('heading', { name: 'Jobs & delivery' });
    await expect(jobs).toBeVisible();
    await expect(page.locator('.card.area', { hasText: 'Server crashes' })).toContainText('the alarm is sounding');
    await expect(page.locator('.card.area', { hasText: 'Server crashes' }).locator('.pill')).toHaveText('Needs a look');
    await expect(page.locator('.card.area', { hasText: 'Database changes' })).toContainText('this code needs 0261');
    const list = page.getByRole('region', { name: 'Newest crashes' });
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list.locator('li').first()).toContainText('POST /site');
    await expect(list.locator('li').first()).toContainText('reading \'sections\'');
    await expect(list.locator('li').nth(1)).toContainText('Nov 21');   // another day says its date
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);   // a long error line wraps on a phone
  });

  test('no crashes on record says so', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/admin/health-center': { data: { ...HC_CRASH.data, recent_crashes: [] } } } });
    await page.goto('/admin-health.html#behind');
    await expect(page.getByRole('region', { name: 'Newest crashes' })).toContainText('No crashes on record');
  });

  test('a payload without the list (a server from before item 416) shows no list', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC_OK } });
    await page.goto('/admin-health.html#behind');
    await expect(page.getByText('Everything is running normally.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Newest crashes' })).toHaveCount(0);
  });
});

// ── Builder item 398 · the accounts Studio OS depends on, ticked each quarter ──
// The card lists what to check at each outside account and where; the platform's owner
// ticks one after looking (POST /admin/accounts/<key>/checked) and it reads as checked.
const ACCT = (supabaseChecked: string | null, canTick = true) => ({ data: {
  accounts: [
    { key: 'supabase', name: 'Supabase', why: 'The database, sign-in and the server.', checks: ['New sign-ups are off.', 'Confirm email is on.'], where: 'https://supabase.example/settings',
      checked_at: supabaseChecked, checked_by: supabaseChecked ? 'owner@platform.example' : null, due: !supabaseChecked },
    { key: 'github', name: 'GitHub', why: 'The code and every release.', checks: ['Two-step sign-in is on for your account.'], where: 'https://github.example/settings',
      checked_at: '2026-08-01T10:00:00Z', checked_by: 'owner@platform.example', due: true },
  ],
  due: supabaseChecked ? 1 : 2, every_days: 92, can_tick: canTick, ready: true,
} });
test.describe('Accounts Studio OS depends on (builder item 398)', () => {
  test('each account says what to check and where; the owner ticks one and it reads as checked', async ({ page }) => {
    let ticked = '';
    await installApp(page, { api: {
      '/admin/health-center': HC_OK, '/admin/accounts': ACCT(null),
      'POST /admin/accounts/supabase/checked': () => { ticked = 'supabase'; return ACCT('2026-11-22T18:00:00Z'); },
    } });
    await page.goto('/admin-health.html#behind');
    const card = page.locator('#acctCard');
    await expect(page.getByRole('heading', { name: 'Accounts Studio OS depends on' })).toBeVisible();
    await expect(card).toContainText('2 of 2 due for a look');
    await expect(card).toContainText('New sign-ups are off.');
    await expect(card).toContainText('Not checked yet');
    await expect(card).toContainText('Due again. Last checked Aug 1, 2026 by owner@platform.example');
    await expect(card.getByRole('link', { name: 'Open Supabase →' })).toHaveAttribute('href', 'https://supabase.example/settings');
    await pressButton(card.getByRole('button', { name: 'I checked Supabase today' }));
    await expect.poll(() => ticked).toBe('supabase');
    await expect(card).toContainText('1 of 2 due for a look');
    await expect(card).toContainText('Checked Nov 22, 2026 by owner@platform.example');
  });

  test('anyone else on the platform\'s staff reads the list but can\'t tick', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HC_OK, '/admin/accounts': ACCT(null, false) } });
    await page.goto('/admin-health.html#behind');
    const card = page.locator('#acctCard');
    await expect(card).toContainText('Supabase');
    await expect(card.getByRole('button', { name: /I checked/ })).toHaveCount(0);
    await expect(card).toContainText('Only the platform’s owner ticks these.');
  });
});

// Builder items 533 and 551: one email card, "Emails this month", among the areas: the email service's own
// count against the plan, with 533's own count by sender under it (lib/usage_meters.ts emailMeter)
test.describe('Admin Health Center — Emails this month (items 533, 551)', () => {
  test('one email card among the areas, its words as the server sends them, and no separate email section', async ({ page }) => {
    const words = '41,000 of 50,000 emails this month, 82% used. Sent by: the platform 9,000, your studio 2,000, client sites 30,000. At the limit every email stops, sign-in codes and invoices included, unless pay-as-you-go is on at the email service.';
    const hc = { data: { ...HC.data, areas: [...HC.data.areas, { key: 'email_use', label: 'Emails this month', state: 'attention', detail: words, link: { href: 'https://resend.com/settings/usage', words: 'Usage at Resend' } }] } };
    await installApp(page, { api: { '/admin/health-center': hc } });
    await page.goto('/admin-health.html#behind');
    const card = page.locator('.card.area', { has: page.locator('.t', { hasText: /^Emails this month$/ }) });
    await expect(card).toContainText('Sent by: the platform 9,000, your studio 2,000, client sites 30,000.');
    await expect(card.getByRole('link', { name: 'Usage at Resend' })).toHaveAttribute('href', 'https://resend.com/settings/usage');
    await expect(page.locator('#emailMonthCard')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /^Email this month$/ })).toHaveCount(0);
  });
});

