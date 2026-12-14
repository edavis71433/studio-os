import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── connections.html + connections-callback.html ─────────────────────────────
// The "Search Console circle": Eric pressed Connect Search Console and came
// back to where he started, three separate times over.
//   • no provider was ever 'read_only', so NO card had a Connect button;
//   • the operator-for-a-client OAuth flow could not complete, because the
//     return leg dropped the client scope the connect leg had signed against;
//   • and every failure collapsed into the same 2.6-second toast, so none of
//     it was legible.
// These tests hold the three doors open.

// One card per state. `availability` mirrors inventory.ts STATUS_PLAIN, which is
// what the page keys off (it is the registry `status`, humanised).
const SURFACE = (over: Record<string, unknown> = {}) => ({ data: {
  edition: 'presence_monitor',
  note: 'Connect the services you already use — read-only, always with your approval, and yours to disconnect any time.',
  groups: {
    'Being found': [
      {
        key: 'google_search_console', label: 'how you show up in Google Search',
        purpose: 'See which searches bring people to you, and whether Google can find your pages.',
        reads: ['the searches that lead to you'], approval: 'You approve access on the provider’s sign-in screen.',
        availability: 'Read-only',
        connection: { status: 'disconnected', health: 'unknown', last_sync_at: null, connected_at: null, reason: '' },
        data: null,
        ...over,
      },
      {
        key: 'bing_webmaster', label: 'how you show up in Bing',
        purpose: 'The same visibility picture for Bing.',
        reads: ['search terms and clicks on Bing'], approval: 'You paste a read-only key you control.',
        availability: 'Planned',
        connection: { status: 'disconnected', health: 'unknown', last_sync_at: null, connected_at: null, reason: '' },
        data: null,
      },
    ],
  },
} });

test.describe('Connections — the Connect button exists at all', () => {
  test('a live provider renders Connect; a planned one honestly says there is nothing to connect yet', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE() } });
    await page.goto('/connections.html');

    // THE bug: this button did not exist for any provider, for any customer.
    const connect = page.locator('#svc-google_search_console button[data-connect]');
    await expect(connect).toBeVisible();
    await expect(connect).toHaveText('Connect');
    await expect(page.locator('#svc-google_search_console .chip.status')).toHaveText('Not connected');

    // and a genuinely-unshipped provider never offers a button that would dead-end. Builder item
    // 372: it isn't a row at all; every such service folds into one line, under Calendar, Email
    // and Ad tags, that asks which service to connect next
    await expect(page.locator('#svc-bing_webmaster')).toHaveCount(0);
    await expect(page.getByText('Not available yet')).toHaveCount(0);
    const more = page.locator('#moreSvc');
    await expect(more).toHaveText('Want another service connected? Tell us which.');
    await expect(more.getByRole('link', { name: 'Tell us which' })).toHaveAttribute('href', /^mailto:support@davisdigitalstudio\.com\?subject=A%20service%20to%20connect$/);
    expect(await page.evaluate(() => !!(document.getElementById('adSec')!.compareDocumentPosition(document.getElementById('moreSvc')!) & Node.DOCUMENT_POSITION_FOLLOWING)), 'the line comes after the sections that work').toBe(true);
  });

  test('builder item 372: a group whose services are all on the way isn’t drawn', async ({ page }) => {
    const s = SURFACE();
    const [live, planned] = s.data.groups['Being found'];
    s.data.groups = { 'Being found': [live], 'Reviews': [{ ...planned, key: 'yelp', label: 'your Yelp reviews' }] };
    await installApp(page, { api: { '/connections': s } });
    await page.goto('/connections.html');
    await expect(page.locator('#svc-google_search_console')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Reviews' })).toHaveCount(0);
    await expect(page.locator('#moreSvc')).toBeVisible();
  });

  test('builder item 372: with nothing on the way there is no line', async ({ page }) => {
    const s = SURFACE();
    s.data.groups = { 'Being found': [s.data.groups['Being found'][0]] };
    await installApp(page, { api: { '/connections': s } });
    await page.goto('/connections.html');
    await expect(page.locator('#svc-google_search_console')).toBeVisible();
    await expect(page.locator('#moreSvc')).toHaveCount(0);
  });

  test('an attention badge carries the REASON it needs attention', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE({
      connection: { status: 'expired', health: 'attention', last_sync_at: null, connected_at: null,
        reason: 'The permission lapsed on the service’s side. Reconnecting takes one tap and fixes it.' },
    }) } });
    await page.goto('/connections.html');
    await expect(page.locator('#svc-google_search_console .chip.status')).toHaveText('Needs a quick reconnect');
    // a badge with no reason beside it leaves "press Connect again and hope"
    await expect(page.locator('#svc-google_search_console .why'))
      .toContainText('The permission lapsed on the service’s side.');
  });
});

// ── the refresh anatomy: trail · title + counts · a warning band · rows · rail ──
test.describe('Connections — the refreshed page says what is connected, and what needs you', () => {
  const MIXED = () => { const s = SURFACE({
    connection: { status: 'expired', health: 'attention', last_sync_at: '2026-10-12T09:00:00Z', connected_at: '2026-08-02T00:00:00Z',
      reason: 'The permission lapsed on the service’s side. Reconnecting takes one tap and fixes it.' },
  }); (s.data.groups as Record<string, unknown[]>)['Your numbers'] = [{
    key: 'google_analytics', label: 'your visitor numbers', purpose: 'Understand how many people visit and what they look at — in plain numbers.',
    reads: ['visitors and page views'], approval: 'You approve access on the provider’s sign-in screen.', availability: 'Read-only',
    connection: { status: 'connected', health: 'ok', last_sync_at: '2026-10-19T16:20:00Z', connected_at: '2026-09-30T00:00:00Z', reason: '' },
    property: { id: '1', name: 'Bacchus Kitchen', auto_selected: true }, data: { visitors: 512, pageviews: 2100, as_of: '2026-10-19T16:20:00Z' },
  }]; return s; };

  test('trail, the header line’s counts and the warning band are derived from the rows — and Reconnect in the band is the row’s own action', async ({ page }) => {
    await installApp(page, { api: { '/connections': MIXED() } });
    await page.goto('/connections.html');
    // builder item 165: the shared header — Settings in its trail, the counts in its one line
    await expect(page.getByRole('navigation', { name: 'Where this page is' }).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Connections' })).toBeVisible();
    // 1 ok + 1 attention + 1 planned → the two counts, nothing invented
    await expect(page.locator('header.dds-ph .dds-ph-line')).toHaveText('Google, your calendar and email sending, in one place · 1 connected · 1 needs attention');
    // the band names the row and the reason, and its button is the SAME connect action
    const band = page.locator('#attention');
    await expect(band).toContainText('How you show up in Google Search needs attention.');
    await expect(band).toContainText('The permission lapsed on the service’s side.');
    await expect(band.locator('button[data-connect="google_search_console"]')).toHaveText('Reconnect');
    // the row itself: icon · sentence-cased name · one-line meaning · chip · action
    const row = page.locator('#svc-google_search_console');
    await expect(row.locator('.t > b')).toHaveText('How you show up in Google Search');
    await expect(row.locator('.t > span').first()).toHaveText('See which searches bring people to you, and whether Google can find your pages.');
    await expect(row.locator('.chip.status')).toHaveText('Needs a quick reconnect');
    await expect(row.locator('button[data-connect]')).toHaveText('Reconnect');
    // grouped exactly as the server groups them
    await expect(page.locator('.col-main .sec-h h2')).toHaveText(['Being found', 'Your numbers']);
  });

  test('a connected row folds Refresh and Disconnect behind Manage; the rail lists what each connection reads and when it was read', async ({ page }) => {
    await installApp(page, { api: { '/connections': MIXED() } });
    await page.goto('/connections.html');
    const row = page.locator('#svc-google_analytics');
    await expect(row.locator('.chip.status')).toHaveText('Connected');
    await expect(row).toContainText('512 recent visitors');
    const manage = row.getByRole('button', { name: 'Manage' });
    await expect(manage).toHaveAttribute('aria-expanded', 'false');
    await expect(row.locator('[data-refresh]')).toBeHidden();
    await manage.click();
    await expect(manage).toHaveAttribute('aria-expanded', 'true');
    await expect(row.locator('[data-refresh]')).toBeVisible();
    await expect(row.locator('[data-disc]')).toBeVisible();
    await expect(row.locator('#more-google_analytics')).toContainText('visitors and page views');
    // the rail: only the CONNECTED rows, with what they read; activity from the rows' own timestamps
    const what = page.locator('.col-rail .card').first();
    await expect(what).toContainText('What connecting does');
    await expect(what.locator('.tl li')).toHaveCount(1);
    await expect(what.locator('.tl li')).toContainText('Your visitor numbers');
    await expect(what.locator('.tl li')).toContainText('Reads visitors and page views.');
    const activity = page.locator('.col-rail .card').nth(1);
    await expect(activity).toContainText('Recent activity');
    await expect(activity.locator('.tl li').first()).toContainText('Read your visitor numbers');
    await expect(activity.locator('.tl li').first()).toContainText('Oct 19');
    await expect(activity).toContainText('Connected your visitor numbers');
  });

  test('nothing connected → no band, an honest header line, and an empty-but-true rail', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE() } });
    await page.goto('/connections.html');
    await expect(page.locator('header.dds-ph .dds-ph-line')).toHaveText('Google, your calendar and email sending, in one place · nothing connected yet');
    await expect(page.locator('#attention')).toHaveCount(0);
    await expect(page.locator('.col-rail .card').first()).toContainText('Nothing is connected yet.');
    await expect(page.locator('.col-rail .card').nth(1)).toContainText('Nothing yet');
    // the concierge still lives on the page (its endpoint and ids unchanged)
    await expect(page.locator('#cq')).toBeVisible();
    await expect(page.locator('#cask')).toHaveText('Ask');
  });

  // builder list item 150: light and dark both
  for (const scheme of ['light', 'dark'] as const) test(`no serious/critical axe violations (desktop, ${scheme})`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await page.emulateMedia({ colorScheme: scheme });
    await installApp(page, { api: { '/connections': MIXED() } });
    await page.goto('/connections.html');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#svc-google_analytics')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(serious.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});

test.describe('Connections — failures say what went wrong, and stay said', () => {
  test('a 503 names the missing secrets inline, and does not evaporate', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE() } });
    await page.route('**/functions/v1/presence/connections/google_search_console/connect', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({
        error: 'not_available',
        message: 'Google Search Console isn’t switched on yet — it needs its Google Search Console app registered and three Supabase Edge Function secrets set.',
        missing: ['CONNECTED_GOOGLE_SEARCH_CONSOLE_CLIENT_ID', 'CONNECTED_GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET', 'CONNECTION_ENC_KEY'],
        redirect_uri: 'https://davisdigitalstudio.com/connections-callback.html',
      }) }));
    await page.goto('/connections.html');
    await page.locator('#svc-google_search_console button[data-connect]').click();

    const prob = page.locator('#prob-google_search_console');
    await expect(prob).toContainText('isn’t switched on yet');
    // the exact secret names — Eric is the owner; he is the one who can set them
    await expect(prob).toContainText('CONNECTED_GOOGLE_SEARCH_CONSOLE_CLIENT_ID');
    await expect(prob).toContainText('CONNECTED_GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET');
    await expect(prob).toContainText('CONNECTION_ENC_KEY');
    await expect(prob).toContainText('https://davisdigitalstudio.com/connections-callback.html');
    // a toast would have been gone by now; an action item must not be (a real wait: a toast lasts up to 3.2 s)
    await page.waitForTimeout(3200);
    await expect(prob).toBeVisible();
    // and the button is usable again, not stuck on "One moment…"
    await expect(page.locator('#svc-google_search_console button[data-connect]')).toBeEnabled();
  });

  test('no_site 404 says "open a client first" and offers the door — not "refresh in a moment"', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/connections', (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'no_site', message: 'No Presence site is set up for this account yet.' }) }));
    await page.goto('/connections.html');
    await expect(page.getByRole('heading', { name: 'Open a client first.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pick a client from Studio →' })).toHaveAttribute('href', '/agency.html');
    // the copy that sent him round the loop — refreshing can never fix a no_site
    await expect(page.getByText('Please refresh in a moment.')).toHaveCount(0);
  });
});

// ── GA4: the property choice ─────────────────────────────────────────────────
// A Google account usually holds SEVERAL GA4 properties; the numbers are
// meaningless until exactly one is chosen. Connected-with-a-choice says which;
// connected-without-one asks, from the account's real list; every failure state
// is inline and honest (the page's problem-panel idiom, never a 2.6s toast).
test.describe('Connections — Google Analytics chooses its property', () => {
  const GA_SURFACE = (over: Record<string, unknown> = {}) => ({ data: {
    edition: 'presence_monitor',
    note: 'Connect the services you already use.',
    groups: { 'Your numbers': [{
      key: 'google_analytics', label: 'your visitor numbers',
      purpose: 'Understand how many people visit and what they look at — in plain numbers.',
      reads: ['visitors and page views'], approval: 'You approve access on the provider’s sign-in screen.',
      availability: 'Read-only',
      connection: { status: 'connected', health: 'ok', last_sync_at: null, connected_at: '2026-08-01T00:00:00Z', reason: '' },
      property: null, data: null,
      ...over,
    }] },
  } });
  const PROPS = (list: Array<{ id: string; name: string; account?: string }>) =>
    ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { properties: list, selected: null, note: list.length ? 'Pick the property that measures this website.' : 'That Google account has no Google Analytics property yet — connect the account that owns this website’s Analytics, or create the property first.' } }) });

  test('the registry flip: Google Analytics renders a Connect button at all', async ({ page }) => {
    await installApp(page, { api: { '/connections': GA_SURFACE({ connection: { status: 'disconnected', health: 'unknown', last_sync_at: null, connected_at: null, reason: '' } }) } });
    await page.goto('/connections.html');
    const connect = page.locator('#svc-google_analytics button[data-connect]');
    await expect(connect).toBeVisible();
    await expect(connect).toHaveText('Connect');
    await expect(page.locator('#svc-google_analytics')).not.toContainText('Nothing to connect yet.');
  });

  test('MANY properties → "Which property is this website?" with the real list; picking one records it', async ({ page }) => {
    let picked = '';
    await installApp(page, { api: { '/connections': GA_SURFACE() } });
    await page.route('**/functions/v1/presence/connections/google_analytics/properties', (route) =>
      route.fulfill(PROPS([{ id: '313646501', name: 'Bacchus Kitchen', account: 'Davis Digital Studio' }, { id: '313646502', name: 'davisdigitalstudio.com', account: 'Davis Digital Studio' }])));
    await page.route('**/functions/v1/presence/connections/google_analytics/property', async (route) => {
      picked = JSON.parse(route.request().postData() || '{}').property_id || '';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { selected: { id: '313646501', name: 'Bacchus Kitchen' }, message: 'Reading Bacchus Kitchen from here on.' } }) });
    });
    await page.goto('/connections.html');
    await expect(page.getByText('Which property is this website?')).toBeVisible();
    const btn = page.locator('#pick-google_analytics button[data-pickprop="313646501"]');
    await expect(btn).toContainText('Bacchus Kitchen');
    await btn.click();
    await expect.poll(() => picked).toBe('313646501');
  });

  test('ONE property (auto-selected server-side) → the card says which, and that it was automatic', async ({ page }) => {
    await installApp(page, { api: { '/connections': GA_SURFACE({ property: { id: '313646501', name: 'Bacchus Kitchen', auto_selected: true }, data: { visitors: 512, pageviews: 2100, as_of: '2026-08-09T07:30:00Z' } }) } });
    await page.goto('/connections.html');
    const card = page.locator('#svc-google_analytics');
    await expect(card).toContainText('Reading the Bacchus Kitchen property');
    await expect(card).toContainText('picked automatically');
    // no picker when the choice is made
    await expect(page.locator('#pick-google_analytics')).toHaveCount(0);
    // and the numbers flow, plainly
    await expect(card).toContainText('512 recent visitors');
  });

  test('ZERO properties → an honest dead-end sentence, nothing to press', async ({ page }) => {
    await installApp(page, { api: { '/connections': GA_SURFACE() } });
    await page.route('**/functions/v1/presence/connections/google_analytics/properties', (route) => route.fulfill(PROPS([])));
    await page.goto('/connections.html');
    await expect(page.locator('#pick-google_analytics'))
      .toContainText('That Google account has no Google Analytics property yet');
    await expect(page.locator('#pick-google_analytics button')).toHaveCount(0);
  });

  test('a failed property list → inline failure that stays put, not a toast', async ({ page }) => {
    await installApp(page, { api: { '/connections': GA_SURFACE() } });
    await page.route('**/functions/v1/presence/connections/google_analytics/properties', (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'We couldn’t list the properties just now.' }) }));
    await page.goto('/connections.html');
    const box = page.locator('#pick-google_analytics');
    await expect(box).toContainText('We couldn’t list that account’s Analytics properties just now');
    await page.waitForTimeout(3200);   // a real wait: a toast (up to 3.2 s) would be gone; this must not be
    await expect(box).toContainText('Nothing changed');
  });

  test('a rejected pick → the server’s reason lands in the problem panel; the button recovers', async ({ page }) => {
    await installApp(page, { api: { '/connections': GA_SURFACE() } });
    await page.route('**/functions/v1/presence/connections/google_analytics/properties', (route) =>
      route.fulfill(PROPS([{ id: '1', name: 'A' }, { id: '2', name: 'B' }])));
    await page.route('**/functions/v1/presence/connections/google_analytics/property', (route) =>
      route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'bad_request', message: 'That property isn’t on the connected Google account. Pick one from the list — or reconnect with the account that owns it.' }) }));
    await page.goto('/connections.html');
    const btn = page.locator('#pick-google_analytics button[data-pickprop="1"]');
    await btn.click();
    await expect(page.locator('#prob-google_analytics')).toContainText('isn’t on the connected Google account');
    await expect(btn).toBeEnabled();
    await expect(btn).toContainText('A');
  });

  test('the 503 names the GA-specific Google Cloud steps (scope + the two APIs)', async ({ page }) => {
    await installApp(page, { api: { '/connections': GA_SURFACE({ connection: { status: 'disconnected', health: 'unknown', last_sync_at: null, connected_at: null, reason: '' } }) } });
    await page.route('**/functions/v1/presence/connections/google_analytics/connect', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({
        error: 'not_available',
        message: 'Google Analytics isn’t switched on yet — it needs its Google Analytics app registered and three Supabase Edge Function secrets set: CONNECTED_GOOGLE_ANALYTICS_CLIENT_ID, CONNECTED_GOOGLE_ANALYTICS_CLIENT_SECRET, CONNECTION_ENC_KEY. The app’s redirect URI must be https://davisdigitalstudio.com/connections-callback.html. The same Google Cloud app Search Console uses works here — add the https://www.googleapis.com/auth/analytics.readonly scope to its consent screen, and enable the Google Analytics Data API and Google Analytics Admin API on the project. Nothing is wrong with your account; this is a one-time setup on the Studio side.',
        missing: ['CONNECTED_GOOGLE_ANALYTICS_CLIENT_ID', 'CONNECTED_GOOGLE_ANALYTICS_CLIENT_SECRET', 'CONNECTION_ENC_KEY'],
        redirect_uri: 'https://davisdigitalstudio.com/connections-callback.html',
      }) }));
    await page.goto('/connections.html');
    await page.locator('#svc-google_analytics button[data-connect]').click();
    const prob = page.locator('#prob-google_analytics');
    await expect(prob).toContainText('CONNECTED_GOOGLE_ANALYTICS_CLIENT_ID');
    await expect(prob).toContainText('analytics.readonly');
    await expect(prob).toContainText('Google Analytics Data API');
    await expect(prob).toContainText('Google Analytics Admin API');
  });
});

test.describe('Connections — the operator connects FOR a client', () => {
  const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

  test('the connect leg scopes the call and remembers which client it was for', async ({ page }) => {
    let sentScope = '';
    await installApp(page, { api: { '/connections': SURFACE() } });
    await page.route('**/functions/v1/presence/connections/google_search_console/connect', (route) => {
      sentScope = route.request().headers()['x-dds-scope-site'] || '';
      // land on the callback WITHOUT a code, so it stops at its early bail and
      // leaves the remembered scope intact for us to inspect (a completed
      // callback deliberately clears it)
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        mode: 'oauth', authorize_url: '/connections-callback.html', state: 'xyz',
      } }) });
    });
    await page.goto(`/connections.html?client=${CLIENT}`);
    await page.evaluate(() => localStorage.setItem('dds-pending-return', '/presence.html#search'));   // builder 720: a trip from Search left and abandoned
    await page.locator('#svc-google_search_console button[data-connect]').click();
    await page.waitForURL(/connections-callback\.html/);

    expect(sentScope).toBe(CLIENT);
    expect(await page.evaluate(() => localStorage.getItem('dds-pending-return'))).toBeNull();   // …doesn't send this one back to Search
    // the state was signed against THIS client's site; the return leg is on a
    // bare redirect URI, so the scope has to survive the round trip
    expect(await page.evaluate(() => localStorage.getItem('dds-pending-scope'))).toBe(CLIENT);
    // even the abandoned path exits back to the CLIENT's page, never the bare
    // /connections.html that 404s for an operator
    await expect(page.getByRole('link', { name: 'Back to your connections' }))
      .toHaveAttribute('href', `/connections.html?client=${CLIENT}`);
  });

  test('the callback replays the scope, and the way out carries ?client= (the loop)', async ({ page }) => {
    let sentScope: string | undefined = undefined;
    await installApp(page);
    await page.addInitScript((c) => {
      localStorage.setItem('dds-pending-connection', 'google_search_console');
      localStorage.setItem('dds-pending-label', 'how you show up in Google Search');
      localStorage.setItem('dds-pending-scope', c as string);
    }, CLIENT);
    await page.route('**/functions/v1/presence/connections/google_search_console/callback', (route) => {
      sentScope = route.request().headers()['x-dds-scope-site'];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { connected: true, message: 'Connected.' } }) });
    });
    await page.goto('/connections-callback.html?code=abc&state=xyz');
    await expect(page.locator('#card h1')).toHaveText('Connected.');

    // without this header the server resolves a DIFFERENT site from the JWT:
    // no_site 404 for an operator who owns none, or bad_state 400 on mismatch
    expect(sentScope).toBe(CLIENT);
    // and the exit must not land on the bare /connections.html that 404s — that
    // was the literal circle
    await expect(page.getByRole('link', { name: 'Back to your connections' }))
      .toHaveAttribute('href', `/connections.html?client=${CLIENT}`);
  });

  test('a client who connected from THEIR portal goes back there (dds-pending-return), never to the studio’s page', async ({ page }) => {
    await installApp(page);
    await page.addInitScript(() => {
      localStorage.setItem('dds-pending-connection', 'google_search_console');
      localStorage.setItem('dds-pending-label', 'how you show up in Google Search');
      localStorage.setItem('dds-pending-return', '/client.html#connections');
    });
    await page.route('**/functions/v1/presence/connections/google_search_console/callback', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { connected: true, message: 'Connected.' } }) }));
    await page.goto('/connections-callback.html?code=abc&state=xyz');
    await expect(page.locator('#card h1')).toHaveText('Connected.');
    await expect(page.getByRole('link', { name: 'Back to your portal' })).toHaveAttribute('href', '/client.html#connections');   // builder 720: named for where it goes
    expect(await page.evaluate(() => localStorage.getItem('dds-pending-return'))).toBeNull();   // used once
  });

  // builder 720 (review 27 #2): the portal keeps a client's sign-in under its own store; this page read only the studio's
  test('a client who connects from their portal finishes with their own sign-in', async ({ page }) => {
    await installApp(page);
    await page.route(/@supabase\/supabase-js|\/vendor\/supabase-js/, (r) => r.fulfill({ contentType: 'application/javascript', body:
      "window.supabase={createClient:function(u,k,o){var key=(o&&o.auth&&o.auth.storageKey)||'';return{auth:{getSession:async function(){return{data:{session:key==='dds-client-auth'?{access_token:'client-token',user:{id:'c1'}}:null}}}}}}};" }));
    await page.addInitScript(() => {
      localStorage.setItem('dds-pending-connection', 'google_search_console');
      localStorage.setItem('dds-pending-label', 'how you show up in Google Search');
      localStorage.setItem('dds-pending-return', '/client.html#connections');
    });
    let jwt = '';
    await page.route('**/functions/v1/presence/connections/google_search_console/callback', (route) => {
      jwt = route.request().headers()['x-dds-user-jwt'] || '';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { connected: true } }) });
    });
    await page.goto('/connections-callback.html?code=abc&state=xyz');
    await expect(page.locator('#card h1')).toHaveText('Connected.');
    expect(jwt).toBe('client-token');
  });

  test('a trip that didn’t finish says so plainly, with no loader spinning under it', async ({ page }) => {
    await installApp(page);
    await page.goto('/connections-callback.html');
    await expect(page.locator('#card h1')).toHaveText('That connection didn’t finish.');
    await expect(page.locator('#card .spin')).toHaveCount(0);
    await expect(page.locator('#card')).not.toContainText('presence');
  });

  test('the return path is same-site only: an off-site value in storage is ignored', async ({ page }) => {
    await installApp(page);
    await page.addInitScript(() => {
      localStorage.setItem('dds-pending-connection', 'google_search_console');
      localStorage.setItem('dds-pending-return', '//evil.example/phish');
    });
    await page.route('**/functions/v1/presence/connections/google_search_console/callback', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { connected: true, message: 'Connected.' } }) }));
    await page.goto('/connections-callback.html?code=abc&state=xyz');
    await expect(page.getByRole('link', { name: 'Back to your connections' })).toHaveAttribute('href', '/connections.html');
  });

  test('the callback renders the SERVER’s reason, not a generic shrug', async ({ page }) => {
    await installApp(page);
    await page.addInitScript(() => {
      localStorage.setItem('dds-pending-connection', 'google_search_console');
      localStorage.setItem('dds-pending-label', 'how you show up in Google Search');
    });
    await page.route('**/functions/v1/presence/connections/google_search_console/callback', (route) =>
      route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({
        error: 'bad_state',
        message: 'That connection couldn’t be verified, so nothing was connected. Usually the approval screen was left open too long (there’s a 10-minute window) — start again from the same client’s Connections page and it will go through.',
      }) }));
    await page.goto('/connections-callback.html?code=abc&state=stale');
    await expect(page.getByText('the approval screen was left open too long')).toBeVisible();
    // the message the page used to show for all four distinct server errors
    await expect(page.getByText('Please try connecting again from your presence.')).toHaveCount(0);
  });
});

// ── Speak as the studio when acting for a client (studio audit Oct 2026, change 2) ──
// The row's "About" panel told a scoped operator "Who owns it: you do. It's your
// account and your permission" — the owner's sentence, in the studio's hands.
// Scoped in, the row now says who is connecting for whom; the owner's own page
// keeps its words.
test.describe('Connections — the row speaks as the studio when scoped into a client', () => {
  const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const SCOPED_CTX = { data: {
    site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
    edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
    capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV,
    scope: { site_id: CLIENT, name: 'Joe’s Plumbing' },
  } };

  test('scoped: "You connect this for <client> with a Google account that has access to their property."', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE(), '/portal/context': SCOPED_CTX } });
    await page.goto(`/connections.html?client=${CLIENT}`);
    await expect(page.locator('#dds-ctxbar')).toContainText('Joe’s Plumbing');
    const row = page.locator('#svc-google_search_console');
    await row.getByRole('button', { name: 'About' }).click();
    const more = row.locator('#more-google_search_console');
    await expect(more).toBeVisible();
    await expect(more).toContainText('You connect this for Joe’s Plumbing with a Google account that has access to their property.');
    await expect(more).not.toContainText('Who owns it: you do');
  });

  test('un-scoped: the owner still reads "Who owns it: you do"', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE() } });
    await page.goto('/connections.html');
    const row = page.locator('#svc-google_search_console');
    await row.getByRole('button', { name: 'About' }).click();
    const more = row.locator('#more-google_search_console');
    await expect(more).toContainText('Who owns it: you do. It’s your account and your permission');
    await expect(more).not.toContainText('You connect this for');
  });
});

// ── Wave 2 doors (Oct 2026 studio audit change 9): "Ask the client to connect their Google" ──
// Scoped into a client, a second door beside the operator's own Connect: one
// email with a signed link into the client's portal. The row's Connect stays.
test.describe('Connections — ask the client to connect their Google', () => {
  const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const SCOPED_CTX = { data: {
    site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
    edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
    capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV,
    scope: { site_id: CLIENT, name: 'Joe’s Plumbing' },
  } };

  test('scoped: the button names the client, confirms, POSTs /connections/ask with the scope, and reports the send', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE(), '/portal/context': SCOPED_CTX,
      '/connections/ask': { data: { asked: ['google_search_console'], emailed: true, to: 'j…@example.com', message: 'Asked — we emailed j…@example.com a link.' } } } });
    const posts: Array<{ method: string; scope: string | undefined }> = [];
    await page.route('**/functions/v1/presence/connections/ask', (route) => {
      posts.push({ method: route.request().method(), scope: route.request().headers()['x-dds-scope-site'] });
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { asked: ['google_search_console'], emailed: true, to: 'j…@example.com', message: 'Asked — we emailed j…@example.com a link.' } }) });
    });
    await page.goto(`/connections.html?client=${CLIENT}`);
    const ask = page.locator('#askClient');
    await expect(ask).toHaveText('Ask Joe’s Plumbing to connect their Google');
    await expect(ask).not.toHaveClass(/primary/);                                   // a second door, not the filled one
    await expect(page.locator('#svc-google_search_console [data-connect]')).toBeVisible();   // the operator path stays
    // builder item 165: it sits in the page header's actions, behind ⋯ on a phone
    if ((page.viewportSize()?.width || 0) < 761) await page.locator('header.dds-ph .dds-ph-dots').click();
    await ask.click();
    await expect(page.getByRole('dialog')).toContainText('Email Joe’s Plumbing a link to connect their Google?');
    await page.getByRole('button', { name: 'Send the email' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0].method).toBe('POST');
    expect(posts[0].scope).toBe(CLIENT);
    await expect(page.locator('.dds-toast')).toContainText('Asked — we emailed j…@example.com a link.');   // the shell's toast
  });

  test('scoped: a pending row reads "Asked the client" and the button becomes "Ask again"', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE({ connection: { status: 'pending', health: 'unknown', last_sync_at: null, connected_at: null, reason: '' } }), '/portal/context': SCOPED_CTX } });
    await page.goto(`/connections.html?client=${CLIENT}`);
    await expect(page.locator('#svc-google_search_console .chip.status')).toContainText('Asked the client');
    await expect(page.locator('#askClient')).toHaveText('Ask again');
  });

  test('un-scoped (the owner’s own page): no ask button at all', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE() } });
    await page.goto('/connections.html');
    await expect(page.locator('#svc-google_search_console [data-connect]')).toBeVisible();
    await expect(page.locator('#askClient')).toHaveCount(0);
  });

  test('scoped, Google already connected: nothing to ask for, no button', async ({ page }) => {
    await installApp(page, { api: { '/connections': SURFACE({ connection: { status: 'connected', health: 'ok', last_sync_at: '2026-08-09T07:30:00Z', connected_at: '2026-08-01T00:00:00Z', reason: '' } }), '/portal/context': SCOPED_CTX } });
    await page.goto(`/connections.html?client=${CLIENT}`);
    await expect(page.locator('#svc-google_search_console .chip.status')).toContainText('Connected');
    await expect(page.locator('#askClient')).toHaveCount(0);
  });
});

// Item 95: the date ran into the last number ("4 from searchas of 2026-11-08"), as a raw date.
// Builder item 101: the date is the shell's one date format, so a day in another year says its year.
test('a connection’s numbers end with a separated, plain-words date', async ({ page }) => {
  await pinClock(page, '2026-11-16T12:00:00Z');   // "Mar 2" is this year's
  await installApp(page);
  await page.goto('/connections.html');
  const words = await page.evaluate(() => {
    const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    const text = (iso: string) => { const div = document.createElement('div'); div.innerHTML = (window as any).dataLine({ search_clicks: 4, as_of: iso }); return div.textContent; };
    return [text(ymd(now)), text(ymd(y)), text('2026-03-02'), text('2025-03-02')];
  });
  expect(words).toEqual(['4 from search · as of today', '4 from search · as of yesterday', '4 from search · as of Mar 2', '4 from search · as of Mar 2, 2025']);
});
