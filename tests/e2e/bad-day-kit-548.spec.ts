import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Builder item 548 (whole-product check of Nov 29 2026): a kit for a bad day ──
// One notice at the top of every client's portal, put up on the Health page for a day email
// can't be trusted; and Health's "If I can't work" list: each account Studio OS runs on, the
// second person who can get in and where the recovery codes are kept, never the codes.
// bad_day_kit_548_test.mjs covers the server. Fake names only.

const NOW = '2026-11-30T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

// ── the client's portal ──
const PID = '11111111-1111-4111-8111-111111111111';
const CTX = (notice: unknown) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc' },
  client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
  platform_notice: notice,
} });
const PORTAL = (notice: unknown) => ({
  '/portal/context': CTX(notice),
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/support': { data: [] },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
});
const WORDS = 'Email is running slow today. Your website is fine, and messages to your studio still arrive here.';

test.describe('A notice at the top of every client’s portal (builder item 548)', () => {
  test('a client sees the platform’s notice at the top, in the warning colour, as plain words', async ({ page }) => {
    await installApp(page, { api: PORTAL({ text: WORDS, tone: 'warn' }) as never });
    await page.goto('/client.html');
    const n = page.locator('#pnotice');
    await expect(n).toBeVisible();
    await expect(n).toHaveText(`Notice: ${WORDS}`);
    await expect(n).toHaveClass(/warn/);
    await expect(n).toHaveAttribute('role', 'status');
    // above the portal's own content
    const above = await page.evaluate(() => { const a = document.getElementById('pnotice')!, b = document.getElementById('main')!; return a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top + 1; });
    expect(above).toBe(true);
  });
  test('markup in a notice is shown as words, never run', async ({ page }) => {
    await installApp(page, { api: PORTAL({ text: '<img src=x onerror="window.__ran=1"> Back soon', tone: 'info' }) as never });
    await page.goto('/client.html');
    await expect(page.locator('#pnotice')).toContainText('<img src=x');
    expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    await expect(page.locator('#pnotice img')).toHaveCount(0);
  });
  test('with no notice up, nothing shows', async ({ page }) => {
    await installApp(page, { api: PORTAL(null) as never });
    await page.goto('/client.html');
    await expect(page.locator('#main')).not.toContainText('Loading');
    await expect(page.locator('#pnotice')).toBeHidden();
  });
  test('on a phone: a long notice wraps, nothing scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installApp(page, { api: PORTAL({ text: `${WORDS} ${WORDS} https://status.example/a-very-long-address-that-should-wrap-on-a-phone-screen`, tone: 'info' }) as never });
    await page.goto('/client.html');
    await expect(page.locator('#pnotice')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  });
});

// ── the Health page ──
const HC = { data: { overall: 'ok', areas: [{ key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' }] } };
const NOTICE = (notice: unknown, showing: boolean, canEdit = true) => ({ data: { notice, showing, can_edit: canEdit, max: 300 } });
const UP = { text: WORDS, tone: 'warn', until: null, set_by: 'owner@platform.example', set_at: NOW };
const IC = (github = '', canEdit = true) => ({ data: {
  accounts: [
    { key: 'supabase', name: 'Supabase', runs: 'The database, sign-in and the server.', where: 'https://supabase.example/settings', second_person: '', codes_kept: '', updated_at: null, updated_by: null },
    { key: 'github', name: 'GitHub', runs: 'The code and every release.', where: 'https://github.example/settings', second_person: github, codes_kept: github ? 'In the password manager, vault Studio' : '', updated_at: github ? NOW : null, updated_by: github ? 'owner@platform.example' : null },
    { key: 'passwords', name: 'The password manager', runs: 'Every other sign-in, and where the recovery codes live.', where: '', second_person: '', codes_kept: '', updated_at: null, updated_by: null },
  ],
  covered: github ? 1 : 0, can_edit: canEdit, ready: true, max: 200,
} });
async function openHealth(page: Page, api: Record<string, unknown>) {
  await installApp(page, { api: { '/admin/health-center': HC, '/admin/accounts': { data: { accounts: [], due: 0, every_days: 92, can_tick: true, ready: true } }, ...api } as never });
  await page.goto('/admin-health.html#behind');
}

test.describe('Health: the notice to every client (builder item 548)', () => {
  test('the owner puts a notice up, sees it as clients will, and takes it down', async ({ page }) => {
    const sent: unknown[] = [];
    await openHealth(page, {});
    // one address read and written: the page's route answers each way (the helper answers a write from a read fixture)
    let current = NOTICE(null, false);
    await page.route(/\/functions\/v1\/presence\/admin\/portal-notice$/, (route: Route) => {
      const m = route.request().method();
      if (m === 'PUT') { sent.push(['PUT', route.request().postDataJSON()]); current = NOTICE(UP, true); }
      if (m === 'DELETE') { sent.push(['DELETE']); current = NOTICE(null, false); }
      return route.fulfill(json(200, current));
    });
    await page.reload();
    const card = page.locator('#pnCard');
    await expect(page.getByRole('heading', { name: 'Notice to every client' })).toBeVisible();
    await expect(card).toContainText('No notice up');
    await card.getByLabel('The notice, in plain words').fill(WORDS);
    await card.getByLabel('Kind').selectOption('warn');
    await card.getByRole('button', { name: 'Put it up for every client' }).click();
    await expect(card).toContainText('Every client sees this now');
    expect(sent[0]).toEqual(['PUT', { text: WORDS, tone: 'warn', until: null }]);
    await expect(card.locator('.pn-now')).toHaveText(`Notice: ${WORDS}`);
    await expect(card.locator('#pnMsg')).toHaveText('Every client sees it now.');
    await card.getByRole('button', { name: 'Take it down' }).click();
    await expect(card).toContainText('No notice up');
    expect(sent[1]).toEqual(['DELETE']);
    await expect(card.locator('#pnMsg')).toHaveText('Taken down. Clients no longer see it.');
  });
  // builder 708 (review 27 #9): the form left its end time empty, so fixing a typo took the end away
  test('fixing a typo in a showing notice keeps its end time', async ({ page }) => {
    const until = '2026-12-14T17:00:00.000Z';   // the page runs in UTC here
    const sent: unknown[] = [];
    await openHealth(page, {});
    await page.route(/\/functions\/v1\/presence\/admin\/portal-notice$/, (route: Route) => {
      if (route.request().method() === 'PUT') sent.push(route.request().postDataJSON());
      return route.fulfill(json(200, NOTICE({ ...UP, until }, true)));
    });
    await page.reload();
    const card = page.locator('#pnCard');
    await expect(card.locator('#pnUntil')).toHaveValue('2026-12-14T17:00');
    await card.getByLabel('The notice, in plain words').fill(WORDS + ' Thank you.');
    await card.getByRole('button', { name: 'Put it up for every client' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect((sent[0] as { until: string }).until).toBe(until);
  });

  // builder item 1064: a date and time half typed answers "no date", and the notice went up with no end at all
  test('half an end time is said, and the notice waits for the whole of it', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    const sent: Array<{ until: string | null }> = [];
    await openHealth(page, { '/admin/portal-notice': NOTICE(null, false) });
    await page.route(/\/functions\/v1\/presence\/admin\/portal-notice$/, (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      sent.push(route.request().postDataJSON());
      return route.fulfill(json(200, NOTICE({ ...UP, until: sent[0].until }, true)));
    });
    const card = page.locator('#pnCard'), box = card.getByLabel('Show until'), up = card.getByRole('button', { name: 'Put it up for every client' });
    await card.getByLabel('The notice, in plain words').fill(WORDS);
    // a day with no year, a whole day with no time, and a year of three digits; ArrowRight leaves the year, which may be longer
    for (const [what, day, time] of [['no year', '1214', ''], ['no time', '12142026', ''], ['202 for its year', '1214202', '0500P']]) {
      await box.focus();
      await page.keyboard.type(day, { delay: 40 });
      if (time) { await page.keyboard.press('ArrowRight'); await page.keyboard.type(time, { delay: 40 }); }
      await up.focus();
      await page.keyboard.press('Enter');
      await expect(card.locator('#pnMsg'), what).toHaveText('Type the whole date and time it should end, with the year, or empty that box.');
      await expect(box, what).toBeFocused();
      expect(sent, what).toEqual([]);
    }
    await box.fill('2026-12-14T17:00');
    await up.click();
    await expect(card.locator('#pnMsg')).toHaveText('Every client sees it now.');
    expect(sent.map((x) => x.until)).toEqual(['2026-12-14T17:00:00.000Z']);
  });

  test('a refused notice says why beside the box and keeps the words', async ({ page }) => {
    await openHealth(page, { '/admin/portal-notice': NOTICE(null, false) });
    await page.route(/\/functions\/v1\/presence\/admin\/portal-notice$/, (route: Route) => route.request().method() === 'PUT'
      ? route.fulfill(json(400, { error: 'bad_request', message: 'Plain words only: no < or > in the notice.' })) : route.fallback());
    const card = page.locator('#pnCard');
    await card.getByLabel('The notice, in plain words').fill('Back <soon>');
    await card.getByRole('button', { name: 'Put it up for every client' }).click();
    await expect(card.locator('#pnMsg')).toHaveText('Plain words only: no < or > in the notice.');
    await expect(card.getByLabel('The notice, in plain words')).toHaveValue('Back <soon>');
  });
  test('other staff see the notice but can’t change it', async ({ page }) => {
    await openHealth(page, { '/admin/portal-notice': NOTICE(UP, true, false) });
    const card = page.locator('#pnCard');
    await expect(card).toContainText('Every client sees this now');
    await expect(card.locator('textarea')).toHaveCount(0);
    await expect(card).toContainText('Only the platform’s owner puts up a notice.');
  });
});

test.describe('Health: If I can’t work (builder item 548)', () => {
  test('each account, what stops without it, and the owner writes who else can get in', async ({ page }) => {
    const sent: unknown[] = [];
    await openHealth(page, { '/admin/if-i-cant': IC(''), 'PUT /admin/if-i-cant/github': (b: unknown) => { sent.push(b); return IC('Sam Davis, sam@studio.example'); } });
    const card = page.locator('#icCard');
    await expect(page.getByRole('heading', { name: 'If I can’t work' })).toBeVisible();
    await expect(card).toContainText('0 of 3 accounts have a second person');
    await expect(card).toContainText('The code and every release.');
    await expect(card).toContainText('never the codes themselves');
    await card.getByLabel('Second person who can get in').nth(1).fill('Sam Davis, sam@studio.example');
    await card.getByLabel('Where the recovery codes are kept').nth(1).fill('In the password manager, vault Studio');
    await card.getByRole('button', { name: 'Save GitHub' }).click();
    await expect(card).toContainText('1 of 3 accounts have a second person');
    expect(sent).toEqual([{ second_person: 'Sam Davis, sam@studio.example', codes_kept: 'In the password manager, vault Studio' }]);
    await expect(card.locator('#icm-github')).toHaveText('Saved.');
    await expect(card.getByLabel('Second person who can get in').nth(1)).toBeFocused();
  });
  test('a code is refused with the server’s words, beside that account', async ({ page }) => {
    await openHealth(page, { '/admin/if-i-cant': IC('') });
    await page.route(/\/functions\/v1\/presence\/admin\/if-i-cant\/github$/, (route: Route) => route.fulfill(json(400, { error: 'looks_like_code', message: 'That looks like a code or a password. Write who can get in and where the codes are kept, never a code itself. A phone number reads fine with spaces in it.' })));
    const card = page.locator('#icCard');
    await card.getByLabel('Where the recovery codes are kept').nth(1).fill('a1b2c-3d4e5');
    await card.getByRole('button', { name: 'Save GitHub' }).click();
    await expect(card.locator('#icm-github')).toContainText('That looks like a code or a password.');
    await expect(card).toContainText('0 of 3 accounts have a second person');
  });
  test('other staff read the lines but can’t write them; the list prints on its own', async ({ page }) => {
    await openHealth(page, { '/admin/if-i-cant': IC('Sam Davis, sam@studio.example', false) });
    const card = page.locator('#icCard');
    await expect(card).toContainText('Second person: Sam Davis, sam@studio.example');
    await expect(card.locator('input')).toHaveCount(0);
    await expect(card).toContainText('Only the platform’s owner writes these.');
    await expect(card.getByRole('button', { name: 'Print this list' })).toBeVisible();
  });
  test('on a phone: the list and its boxes fit, and the boxes are big enough to tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openHealth(page, { '/admin/if-i-cant': IC(''), '/admin/portal-notice': NOTICE(null, false) });
    const box = page.locator('#icCard').getByLabel('Second person who can get in').first();
    await expect(box).toBeVisible();
    const b = await box.boundingBox();
    expect(b && b.height >= 44).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  });
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious/critical axe violations in the two new parts (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
      await page.emulateMedia({ colorScheme: scheme });
      await openHealth(page, { '/admin/if-i-cant': IC('Sam'), '/admin/portal-notice': NOTICE(UP, true) });
      await expect(page.locator('#icCard form')).toHaveCount(3);
      await expect(page.locator('#pnCard textarea')).toBeVisible();
      await page.waitForLoadState('networkidle');
      const r = await new AxeBuilder({ page }).include('#pnCard').include('#icCard').withTags(['wcag2a', 'wcag2aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ') + ' ' + String(n.any[0]?.message || '').slice(0, 170)).join(' | ')}`);
      expect(bad).toEqual([]);
    });
  }
});
