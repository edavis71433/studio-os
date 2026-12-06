import { test, expect, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// The client portal from the full review of Nov 29 2026, builder items 450, 451 and 452:
//   450  Book a call: "Ask for a call" when the studio has opened no times; the public booking
//        page's time words, its month of open days and "Pacific time"; the booking carries a
//        time ticket and asks for a fresh one once when the server refuses it.
//   451  "See it" only for a client linked to a project; a preview that can't open keeps its
//        strip and its way back, and says what is wrong.
//   452  "I paid another way" shows in place of Pay, and the invoice leaves Needs you and the
//        "You owe" total.

const SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', S2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: SITE };
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
// the page's clock is held at the studio's Dec 1 (the booking fixtures' "today"), so every date below means the same on any day
const NOW = '2026-12-01T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
const API = (over: Record<string, unknown> = {}) => ({
  '/portal/context': CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/support': { data: [] },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: null },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/client/services': { data: [] },
  '/portal/members': { data: [] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  ...over,
});

// ── item 450 ──
test.describe('item 450 — Book a call', () => {
  test('with no times open, the doors say Ask for a call and open a message asking for one', async ({ page }) => {
    await installApp(page, { api: API({ '/client/book': { data: { site_id: SITE, open: false } } }) });
    await page.goto('/client.html');
    await expect(page.locator('#stud-book')).toHaveText('Ask for a call');
    await page.locator('#tabnav [data-tab="messages"]').click();
    const door = page.locator('#mbook');
    await expect(door).toContainText('Ask for a call');
    await expect(door).toContainText('Your studio will find a time');
    await expect(door).not.toContainText('Book a call');
    await door.click();
    await expect(page.getByRole('heading', { name: 'Message your studio' })).toBeVisible();
    await expect(page.locator('#sup-subj')).toHaveValue('A call');
    await expect(page.locator('#sup-body')).toHaveValue('I’d like to book a call. Times that work for me: ');
    await expect(page.getByText('hasn’t opened any times', { exact: false })).toHaveCount(0);
  });

  test('times open: the month of open days, the public page’s time words in Pacific time, and the booking carries a time ticket', async ({ page }) => {
    const tickets: string[] = [], posts: Array<Record<string, unknown>> = [], days: string[] = [];
    await installApp(page, { api: API({
      '/client/book': { data: { site_id: SITE, open: true } },
      [`/book/${SITE}/types`]: { data: { enabled: true, intro: '', timezone: 'America/Los_Angeles', today: '2026-12-01', max_days_ahead: 60, types: [{ id: 'bt1', name: 'Intro call', duration_min: 30, price_text: '', description: '' }] } },
    }) });
    await page.route(`**/functions/v1/presence/book/${SITE}/**`, (route: Route) => {
      const u = new URL(route.request().url()), path = u.pathname.replace(/^.*\/presence/, '');
      if (path.endsWith('/ticket')) { tickets.push(`${1764600000 + tickets.length}.${'a'.repeat(32)}`); return route.fulfill(json(200, { data: { ticket: tickets[tickets.length - 1], wait_s: 3 } })); }
      if (path.endsWith('/days')) {
        const from = u.searchParams.get('from') || ''; days.push(from);
        return route.fulfill(json(200, { data: { today: '2026-12-01', last: '2027-01-30', next: '2026-12-02T10:00', open: from.startsWith('2026-12') ? ['2026-12-02', '2026-12-04'] : ['2027-01-05'] } }));
      }
      if (path.endsWith('/slots')) {
        const date = u.searchParams.get('date');
        return route.fulfill(json(200, { data: { date, duration_min: 30, slots: date === '2026-12-02' ? ['2026-12-02T10:00', '2026-12-02T14:30'] : date === '2026-12-04' ? ['2026-12-04T09:00'] : ['2027-01-05T11:00'] } }));
      }
      return route.fallback();
    });
    await page.route(`**/functions/v1/presence/book/${SITE}`, (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posts.push(route.request().postDataJSON());
      return route.fulfill(posts.length === 1 ? json(400, { error: 'check', message: 'That didn’t go through. Please try again.' }) : json(200, { data: { ok: true, message: 'Thanks' } }));
    });
    await page.goto('/client.html#messages');
    await expect(page.locator('#mbook')).toContainText('Book a call');
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.getByRole('heading', { name: 'Intro call', level: 1 })).toBeVisible();
    await expect(page.locator('#main header .sub')).toHaveText('Pick a day, then a time. Times are Pacific time.');
    // the month: open days marked, the next opening picked, its times in the public page's words
    await expect(page.locator('.bk-cal-title')).toHaveText('December 2026');
    await expect(page.locator('#bk-nextb')).toHaveText('Wed, Dec 2 at 10:00 AM');
    await expect(page.locator('[data-bkday="2026-12-02"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-bkday="2026-12-03"]')).toBeDisabled();
    await expect(page.locator('[data-bkday="2026-12-04"]')).toBeEnabled();
    await expect(page.locator('#bk-prev')).toBeDisabled();
    await expect(page.locator('#bk-slots').getByRole('button')).toHaveText(['10:00 AM', '2:30 PM']);
    await page.locator('[data-bkday="2026-12-04"]').click();
    await expect(page.locator('#bk-slots').getByRole('button')).toHaveText(['9:00 AM']);
    // more than seven days ahead: the next month, by keyboard; the focus stays on the arrows
    // (January is the last month open, so its Next is off and the focus goes to Previous)
    await page.locator('#bk-nextm').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.bk-cal-title')).toHaveText('January 2027');
    await expect(page.locator('#bk-nextm')).toBeDisabled();
    await expect(page.locator('#bk-prev')).toBeFocused();
    await expect(page.locator('#bk-slots').getByRole('button')).toHaveText(['11:00 AM']);
    expect(days).toEqual(['2026-12-01', '2027-01-01']);
    await page.locator('#bk-nextb').click();   // Next opening goes back to it
    await expect(page.locator('.bk-cal-title')).toHaveText('December 2026');
    await expect(page.locator('[data-bkday="2026-12-02"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#bk-slots').getByRole('button', { name: '2:30 PM' }).click();
    await expect(page.locator('#main header .sub')).toHaveText('Intro call · Wednesday, December 2 · 2:30 PM Pacific time');
    await page.locator('#bk-name').fill('Maria Lopez');
    await page.locator('#bk-email').fill('maria@example.com');
    await page.getByRole('button', { name: 'Book it' }).click();
    await expect(page.getByRole('heading', { name: 'You’re booked.' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#main header .sub')).toContainText('2:30 PM Pacific time. Your studio will confirm by email.');
    // the ticket was asked for when the times opened; refused once, a fresh one went with the second try
    expect(tickets.length).toBe(2);
    expect(posts.map((p) => p._tk)).toEqual([tickets[0], tickets[1]]);
    expect(posts[1]).toEqual({ type_id: 'bt1', slot_start: '2026-12-02T14:30', name: 'Maria Lopez', email: 'maria@example.com', _tk: tickets[1] });
  });

  test('a month that can’t be read falls back to the next days and the date box, in the same time words', async ({ page }) => {
    await installApp(page, { api: API({
      '/client/book': { data: { site_id: SITE, open: true } },
      [`/book/${SITE}/types`]: { data: { enabled: true, timezone: 'America/Los_Angeles', today: '2026-12-01', max_days_ahead: 30, types: [{ id: 'bt1', name: 'Intro call', duration_min: 30 }] } },
      [`/book/${SITE}/slots`]: { data: { slots: ['2026-12-02T13:15'] } },
    }) });
    await page.route(`**/functions/v1/presence/book/${SITE}/days**`, (route: Route) => route.fulfill(json(500, { error: 'boom' })));
    await page.goto('/client.html#messages');
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.locator('[data-bkday]')).toHaveCount(7);
    await expect(page.locator('#bk-date')).toBeVisible();
    await expect(page.locator('#bk-slots').getByRole('button')).toHaveText(['1:15 PM']);
    await expect(page.locator('#main header .sub')).toHaveText('Pick a day, then a time. Times are Pacific time.');
  });
});

// ── item 451 ──
const AGENCY_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, attention_stale: false, scope: null,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV,
} };
const OVERVIEW = (clients: unknown[]) => ({ data: {
  address: `https://app.example/portal.html?studio=${SITE}`, counts: { active: clients.length, waiting: 0, expired: 0, recent: 0 }, clients,
  setup: [{ key: 'logo', done: true }, { key: 'parts', done: true }, { key: 'welcome', done: true }, { key: 'preview', done: false }, { key: 'invite', done: true }], can_edit: true,
} });

test.describe('item 451 — See it', () => {
  test('See it only for a client with a project; one without says so', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': AGENCY_CTX, '/agency/portal/overview': OVERVIEW([
      { site_id: S1, name: 'Bacchus Kitchen', state: 'joined', invited_at: null, seen_at: null, linked: true },
      { site_id: S2, name: 'Review Bakery', state: 'none', invited_at: null, seen_at: null, linked: false },
    ]) } });
    await page.goto('/client-portal.html');
    await page.locator('#seeOne').click();
    const pick = page.locator('#pick');
    await expect(pick.getByRole('link', { name: 'See Bacchus Kitchen’s portal' })).toBeVisible();
    await expect(pick.getByRole('link', { name: 'See Review Bakery’s portal' })).toHaveCount(0);
    await expect(pick.locator('li', { hasText: 'Review Bakery' })).toContainText('Not linked to a project yet, so there’s no portal to see');
  });

  test('with no client linked, See a client’s portal opens the list, which offers to link one (builder item 595)', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': AGENCY_CTX, '/agency/portal/overview': OVERVIEW([
      { site_id: S2, name: 'Review Bakery', state: 'none', invited_at: null, seen_at: null, linked: false },
    ]) } });
    await page.goto('/client-portal.html');
    await expect(page.locator('[data-step="preview"] [data-see]')).toBeEnabled();
    await page.locator('#seeOne').click();
    await expect(page.locator('#pick').getByText('Not linked to a project yet, so there’s no portal to see')).toBeVisible();
    await expect(page.locator('#pick').getByRole('button', { name: 'Link Review Bakery to a customer' })).toBeVisible();
    await expect(page.locator('#pick').getByRole('link', { name: /^See / })).toHaveCount(0);
  });

  test('a preview of a customer with no project keeps the strip and Back, and says why', async ({ page }) => {
    await installApp(page, { api: API() });
    await page.route('**/functions/v1/presence/portal/context', (route: Route) => route.fulfill(json(409, { error: 'not_a_client', preview: { site_id: S2, name: 'Review Bakery' }, message: 'Review Bakery isn’t linked to a project with you yet, so there’s no portal to show. It opens once they have one.' })));
    await page.goto(`/client.html?preview=${S2}&back=%2Fclient-portal.html`);
    const bar = page.locator('#pvbar');
    await expect(bar).toContainText('You’re seeing Review Bakery’s portal');
    await expect(bar.getByRole('link', { name: 'Back to Client portal' })).toHaveAttribute('href', '/client-portal.html');   // builder item 595: named for where it goes
    await expect(page.getByRole('heading', { name: 'Review Bakery has no portal yet.' })).toBeVisible();
    await expect(page.getByText('isn’t linked to a project with you yet', { exact: false })).toBeVisible();
    await expect(page.getByText('signing in again', { exact: false })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('a preview that fails for another reason keeps the strip and offers Try again', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: API() });
    await page.route('**/functions/v1/presence/portal/context', (route: Route) => { calls++; return route.fulfill(json(502, { error: 'boom' })); });
    await page.goto(`/client.html?preview=${S1}&back=%2Fclient-portal.html`);
    await expect(page.locator('#pvbar').getByRole('link', { name: 'Back to Client portal' })).toHaveAttribute('href', '/client-portal.html');   // builder item 595
    await expect(page.getByRole('heading', { name: 'We couldn’t load this portal just now.' })).toBeVisible();
    await expect(page.getByText('signing in again', { exact: false })).toHaveCount(0);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => calls).toBe(2);
  });
});

// ── item 452 ──
test('item 452 — “I paid another way” shows in place of Pay, and the invoice leaves Needs you and the total', async ({ page }) => {
  const invoices = [
    { id: 'i1', name: 'Website build, second half', number: '#0012', amount: 450, status: 'open', due_date: '2026-11-28', created_at: '2026-11-04T15:00:00Z', pay_url: 'https://pay.example/i1', view_url: 'https://docs.example/i1', said_paid: { on: '2026-11-20', how: 'by Zelle', pauses: true, words: 'You told us you paid by Zelle on Nov 20, 2026. Thank you; reminders pause while it is checked.' } },
    { id: 'i2', name: 'Hosting', number: '#0013', amount: 90, status: 'open', due_date: '2026-12-06', created_at: '2026-11-05T15:00:00Z', pay_url: 'https://pay.example/i2', view_url: 'https://docs.example/i2' },
  ];
  await installApp(page, { api: API({ '/client/billing': { data: { invoices } } }) });
  await page.goto('/client.html');
  const needs = page.locator('#needs-body');
  await expect(needs).toContainText('Hosting');
  await expect(needs).not.toContainText('Website build, second half');
  await page.locator('#tabnav [data-tab="documents"]').click();
  await expect(page.locator('#inv-unpaid')).toContainText('You owe $90');
  const told = page.locator('.frow', { hasText: 'Website build, second half' });
  await expect(told).toContainText('You told us you paid by Zelle on Nov 20, 2026. Thank you; reminders pause while it is checked.');   // the invoice page's own words, sent by the server
  await expect(told.locator('.fst')).toHaveText('Checking');
  await expect(told.getByRole('link', { name: /Pay/ })).toHaveCount(0);
  await expect(page.locator('.frow', { hasText: 'Hosting' }).getByRole('link', { name: 'Pay — Hosting' })).toBeVisible();
});
