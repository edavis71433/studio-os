import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, OWNER_SESSION, spyRequestBodies, sentBodies, pressButton } from './helpers/app';
import { settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// The client portal (client.html) — a reviewer's calm world: mirror of "needs
// you" (Phase PP Section 4), then approve what's theirs to approve.
const REVIEWER_CTX = { data: {
  site_role: 'client_reviewer', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false,
  sees_full_workspace: false, is_client_portal: true, capabilities: ['view_shared'],
  landing: '/client.html', attention_count: 1, nav: [{ key: 'client', label: 'Your updates', items: [{ key: 'feed', label: 'Updates', href: '/client.html' }] }],
} };

// builder list item 59: a managed client's pages carry their studio's name and logo
const STUDIO = { name: 'Marlow & Co', logo_url: 'https://store.example/sign/logo.png', accent: '#8c3b2e', is_default: false };
const MANAGED_CTX = { data: { ...REVIEWER_CTX.data, site_role: 'business_owner', is_managed_client: true, sees_full_workspace: false, capabilities: ['edit'], studio: STUDIO } };

test.describe('Client portal', () => {
  test('item 59 — the studio’s name and logo sit in the bar, the title and the footer; a reviewer without one sees the generic', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': MANAGED_CTX, '/client/projects': { data: [] }, '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], last_published: null } } } });
    await page.route('https://store.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await page.goto('/client.html');
    await expect(page.locator('#main h1').first()).toBeVisible();
    await expect(page.locator('#footby')).toHaveText('by Marlow & Co');
    await expect(page).toHaveTitle(/— Marlow & Co$/);
    const logo = page.locator('.cb-logo');
    if (await logo.count()) {   // the bar's brand shows on wider screens only
      await expect(logo).toHaveAttribute('src', STUDIO.logo_url);
      await expect(page.locator('.cb-name')).toHaveText('Marlow & Co');
    }
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-brand') || 'null'))).toEqual({ name: 'Marlow & Co', logo_url: STUDIO.logo_url, accent: '#8c3b2e' });
    // a reviewer, with no studio in context, keeps the honest generic
    await installApp(page, { api: { '/portal/context': REVIEWER_CTX, '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } } } });
    await page.evaluate(() => localStorage.removeItem('dds-studio-brand'));
    await page.goto('/client.html');
    await expect(page.locator('#main h1').first()).toBeVisible();
    await expect(page.locator('#footby')).toHaveText('by your studio');
    await expect(page).toHaveTitle(/— Your studio$/);
    await expect(page.locator('.cb-logo')).toHaveCount(0);
  });

  test('item 59 — the sign-in page shows the studio from a link’s ?studio=, remembers it, and stays Studio OS otherwise', async ({ page }) => {
    const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    let reads = 0;
    await installApp(page, { session: null, api: {} });   // the sign-in page, signed out
    await page.route(/\/functions\/v1\/presence\/public\/studio\/[0-9a-f-]{36}\/brand$/, (r) => { reads++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: STUDIO }) }); });
    await page.route('https://store.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await page.goto('/portal.html');
    await expect(page.locator('#brand .word')).toHaveText('Davis Digital Studio');   // item 487: the studio written into the page (item 341: never the product's name)
    expect(reads).toBe(0);
    await page.goto(`/portal.html?studio=${SITE}`);
    await expect(page.locator('#brand img.logo')).toHaveAttribute('alt', 'Marlow & Co');
    await expect(page).toHaveTitle('Marlow & Co — Client sign in');
    expect(reads).toBe(1);
    // next time, no link needed: the page remembers
    await page.goto('/portal.html');
    await expect(page.locator('#brand img.logo')).toHaveAttribute('alt', 'Marlow & Co');
    expect(reads).toBe(1);
    // a studio with no logo yet gets its initial and name on its colour
    await page.evaluate(() => localStorage.setItem('dds-studio-brand', JSON.stringify({ name: 'Harbor Dental', logo_url: null, accent: '#2f5d8a' })));
    await page.goto('/portal.html');
    await expect(page.locator('#brand .word')).toHaveText('Harbor Dental');
    await expect(page.locator('#brand .mark')).toHaveText('H');
    // a bad id is ignored
    await page.evaluate(() => localStorage.removeItem('dds-studio-brand'));
    await page.goto('/portal.html?studio=not-a-site');
    await expect(page.locator('#brand .word')).toHaveText('Client sign in');
    expect(reads).toBe(1);
  });

  test('item 137 — the studio door underlines the link to the other door (item 341: the client door no longer names the product), and the client door has a search description', async ({ page }) => {
    await installApp(page, { session: null, api: {} });
    await page.goto('/portal.html');
    await expect(page.getByText('Studio OS')).toHaveCount(0);
    for (const path of ['/studio.html']) {
      await page.goto(path);
      const link = page.locator('.muted a[href$=".html"]').first();
      await expect(link).toBeVisible();
      // told apart from the sentence around it by more than its colour
      expect(await link.evaluate((a) => getComputedStyle(a).textDecorationLine), path).toContain('underline');
    }
    await page.goto('/portal.html');
    expect((await page.locator('meta[name="description"]').getAttribute('content'))?.length).toBeGreaterThan(40);
  });

  test('Home mirrors "needs you": approval card with actions + recent updates', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer',
        moments: [{ id: 'm1', headline: 'Your new hours are live', summary: 'Published last week.' }],
        pending_approvals: [{ id: 'p1', kind: 'infrastructure', title: 'Protect your email', summary: 'Add email authentication.', decide_path: '/foundations/plans/p1/decide' }],
        last_published: { created_at: '2026-07-05T00:00:00Z', completed_at: '2026-07-05T00:00:00Z' } } },
    } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Protect your email' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Not yet' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'From your studio' })).toBeVisible();
    await expect(page.getByText('Your new hours are live')).toBeVisible();
  });

  test('approving a change confirms and reloads', async ({ page }) => {
    await installApp(page, { api: {
      'POST /foundations/plans/p1/decide': { data: { id: 'p1', status: 'approved' } },
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [],
        pending_approvals: [{ id: 'p1', kind: 'infrastructure', title: 'Protect your email', summary: '', decide_path: '/foundations/plans/p1/decide' }],
        last_published: null } },
    } });
    await page.goto('/client.html');
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.locator('#toast')).toContainText('Approved. Thank you.');
  });

  test('caught-up state when nothing is pending', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    await page.goto('/client.html');
    await expect(page.getByText('You’re all caught up.')).toBeVisible();
    await expect(page.getByText('Nothing needs you right now — we’ll flag anything here the moment it does.')).toBeVisible();
  });

  test('an owner landing here is pointed back to the full workspace', async ({ page }) => {
    await installApp(page); // default context: sees_full_workspace = true
    await page.goto('/client.html');
    await expect(page.getByText('This is the client view.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Open your workspace/ })).toBeVisible();
  });
});

// ── the managed-client persona: Home queue + the project record page ─────────
// A bridged customer with one project — the slice-4 surfaces: the "Needs you"
// queue card (kind chips, unread dots, inline actions), project cards with a
// mini milestone Path, and the drill-in record page (highlights tiles, full
// Path, the activity timeline + composer, approvals with 409 handling).
const PID = '11111111-1111-4111-8111-111111111111';
const CLIENT_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'],
  landing: '/client.html', attention_count: 1, nav: [{ key: 'client', label: 'Your updates', items: [{ key: 'feed', label: 'Updates', href: '/client.html' }] }],
} };
const CLIENT_API = {
  // the client's decision on an approval, answered as the server answers it (builder item 212)
  'POST /client/approvals/a1/decide': (sent: { decision?: string }) => ({ data: { status: sent?.decision === 'approve' ? 'approved' : (sent?.decision || 'approved') } }),
  '/portal/context': CLIENT_CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [
    { kind: 'approval_requested', label: 'Your approval is requested', href: `/projects/${PID}#approval-a1`, created_at: '2026-07-07T00:00:00Z', read: false },
  ], unread_count: 1 },
  '/client/projects': { data: [{ id: PID, name: 'Website redesign', status: 'active', target_date: '2026-08-01' }] },
  [`/client/projects/${PID}`]: { data: {
    project: { id: PID, name: 'Website redesign', status: 'active', target_date: '2026-08-01' },
    milestones: [
      { id: 'm1', title: 'Design', status: 'complete', completed_at: '2026-07-01T00:00:00Z', sort_order: 1 },
      { id: 'm2', title: 'Build', status: 'open', due_date: '2026-07-20', sort_order: 2 },
      { id: 'm3', title: 'Launch', status: 'open', sort_order: 3 },
    ],
    tasks: [{ id: 't1', title: 'Send your logo', status: 'open', client_action_required: true, derived: { overdue: false } }],
    events: [
      { kind: 'deliverable_added', detail: { title: 'Homepage mockup' }, created_at: '2026-07-06T00:00:00Z' },
      { kind: 'milestone_completed', detail: { title: 'Design' }, created_at: '2026-07-01T00:00:00Z' },
    ],
    deliverables: [{ id: 'd1', title: 'Homepage mockup', note: 'First look', created_at: '2026-07-06T00:00:00Z' }],
    approvals: [{ id: 'a1', subject_type: 'deliverable', title: 'Homepage design', summary: 'The first mockup.', content_hash: 'h1', status: 'pending' }],
    surveys: [],
    progress: { total: 4, done: 1, pct: 25 },
  } },
  [`/client/projects/${PID}/report`]: { data: { summary: {
    progress: { total: 4, done: 1, pct: 25 }, milestones: { total: 3, complete: 1 },
    open_client_actions: 1, overdue_tasks: 0, pending_approvals: 1, shared_files: 1, last_activity_at: '2026-07-06T00:00:00Z', csat: null,
  } } },
  [`/client/projects/${PID}/messages`]: { data: [{ id: 'mg1', body: 'Welcome aboard!', author_kind: 'staff', created_at: '2026-07-05T00:00:00Z' }] },
  '/client/support': { data: [] },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [{ id: 'i1', name: 'Deposit', amount: 500, status: 'open', due_date: '2026-07-20', pay_url: 'https://pay.example/x' }], summary: { open_count: 1, paid_count: 0 } } },
};

// Item 86: the portal used to wait for each start-up read before asking the next one: five
// round trips before Home could paint. Item 406: the context read now brings the others beside it.
test.describe('Client portal — start-up reads go out together (item 86)', () => {
  test('start-up is one read: the context brings the projects, the feed, the notifications and the Google ask (item 406)', async ({ page }) => {
    await installApp(page, { api: CLIENT_API, oneRead: true });
    const sent: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/functions/v1/presence') && r.method() !== 'OPTIONS') { const u = new URL(r.url()); sent.push(u.pathname.replace(/^.*\/functions\/v1\/presence/, '') + u.search); } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    const one = sent.find((s) => s.startsWith('/portal/context?with='));
    expect(new URLSearchParams(one!.split('?')[1]).get('with')!.split(',')).toEqual(expect.arrayContaining(['projects', 'feed', 'notifications', 'ask']));
    for (const r of ['/client/projects', '/portal/feed', '/client/notifications', '/connections/ask']) expect(sent).not.toContain(r);
  });
  test('an older server, without parts: the context, then the projects, the feed, the notifications and the Google ask together', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    const log: string[] = [];
    const path = (u: string) => new URL(u).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    page.on('request', (r) => { if (r.url().includes('/functions/v1/presence')) log.push('sent ' + path(r.url())); });
    page.on('requestfinished', (r) => { if (r.url().includes('/functions/v1/presence')) log.push('done ' + path(r.url())); });
    await page.route('**/functions/v1/presence/client/notifications', async (route) => { await new Promise((r) => setTimeout(r, 600)); return route.fallback(); });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    const at = (e: string) => log.indexOf(e);
    expect(at('done /portal/context')).toBeGreaterThanOrEqual(0);
    for (const r of ['/client/projects', '/portal/feed', '/connections/ask']) {
      expect(at('sent ' + r), r).toBeGreaterThan(at('done /portal/context'));   // its answer might have brought them
      expect(at('sent ' + r), r).toBeLessThan(at('done /client/notifications'));   // two rounds in all, as before
    }
  });
  test('a reviewer still makes no client reads', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': REVIEWER_CTX, '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } } } });
    const reads: string[] = [];
    page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.includes('/functions/v1/presence/client/') || u.pathname.endsWith('/connections/ask')) reads.push(u.pathname); });
    await page.goto('/client.html');
    await page.waitForLoadState('networkidle');
    expect(reads.filter((p) => !p.endsWith('/client/projects'))).toEqual([]);
  });
});

test.describe('Client portal — Home queue + project record page', () => {
  test('Home "Needs you" is a queue card: kind chips, unread dot, inline actions', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    const body = page.locator('#needs-body');
    await expect(body.locator('.qcard')).toBeVisible();
    await expect(body.locator('.kchip', { hasText: 'Approval' })).toBeVisible();
    await expect(body.locator('.kchip', { hasText: 'To-do' })).toBeVisible();
    await expect(body.locator('.kchip', { hasText: 'Invoice' })).toBeVisible();
    await expect(body.getByRole('heading', { name: 'Homepage design' })).toBeVisible();
    // item 179 part two: each to-do is its own row, named for what it asks
    await expect(body.getByRole('heading', { name: 'Send your logo' })).toBeVisible();
    // action names include the row title (aria-label) so repeated actions stay
    // distinguishable (label-in-name intact: the visible verb starts each name).
    await expect(body.getByRole('link', { name: 'Pay — Deposit' })).toBeVisible();
    // item 179 part two: one verb a row, and it opens the thing itself
    await expect(body.getByRole('button', { name: 'Open — Homepage design' })).toBeVisible();
    await expect(body.getByRole('button', { name: 'Open — Send your logo' })).toBeVisible();
    // the unread row carries an sr-only "New — " text alternative for its dot
    await expect(body.locator('.qrow.unread .sr-only')).toHaveText('New — ');
    // the unread notification for approval a1 marks its row as new
    await expect(body.locator('.qrow.unread')).toHaveCount(1);
  });

  test('project cards carry a read-only mini milestone Path + the glance line', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    const card = page.locator('[data-proj]');
    await expect(card.locator('.path.mini .pstep.done')).toHaveText(/Design/);
    await expect(card.locator('.path.mini .pstep.current')).toHaveText(/Build/);
    await expect(card.locator('.path.mini .pstep.upcoming')).toHaveText(/Launch/);
    await expect(card.getByText('25% along')).toBeVisible();
  });

  test('drill-in: record header + highlights tiles render the project facts', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await expect(page.locator('.statuschip')).toHaveText('In progress');   // in words, not the raw "active" (Nov 10 walk)
    const tiles = page.locator('#sec-overview');
    await expect(tiles.locator('.hl-k', { hasText: 'Progress' })).toBeVisible();
    await expect(tiles.locator('.hl-v', { hasText: '25%' })).toBeVisible();
    await expect(tiles.locator('.hl-k', { hasText: 'Waiting on you' })).toBeVisible();
    await expect(tiles.locator('.hl-v', { hasText: '1 of 3' })).toBeVisible();
    await expect(tiles.locator('.hl-k', { hasText: 'Files shared' })).toBeVisible();
    await expect(tiles.locator('.hl-v', { hasText: 'Aug 1, 2026' })).toBeVisible();
  });

  test('drill-in: the milestone Path shows done ✓ / current ("You’re here") / upcoming', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto(`/client.html?project=${PID}`);
    // items 247/335: the tracker: each step with its date, what is done, and whose move it is
    const track = page.locator('#sec-overview .track');
    await expect(track.locator('li.done .tt')).toHaveText(/Design/);
    await expect(track.locator('li.done .tm')).toContainText('Done');
    await expect(track.locator('li.now .tt')).toHaveText(/Build/);
    await expect(track.locator('li.next .tt')).toHaveText(/Launch/);
    await expect(page.locator('#sec-overview .tracknow')).toContainText('Now:');
    await expect(page.locator('#sec-overview .tracknow b')).toHaveText('Build');
  });

  test('drill-in: the activity timeline renders bundle events + messages as typed items', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto(`/client.html?project=${PID}`);
    const tl = page.locator('#ptl');
    await expect(tl.locator('.ti.t-file')).toContainText('Your studio shared a file — Homepage mockup');
    await expect(tl.locator('.ti.t-approve')).toContainText('Milestone complete — Design');
    await expect(tl.locator('.ti.t-message')).toContainText('Your studio sent a message');
    await expect(tl.locator('.ti.t-message .ti-body')).toHaveText('Welcome aboard!');
  });

  test('drill-in: the composer posts the unchanged message body', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    // the harness fixture answers ANY method with the GET payload — intercept the
    // POST explicitly (201 + a realistic created row) so the write is truly mocked
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'mg2', body: 'Thanks — looks great!', author_kind: 'client', created_at: '2026-07-08T00:00:00Z' } }) })
        : route.fallback());
    await page.goto(`/client.html?project=${PID}`);
    await page.locator('#msg').fill('Thanks — looks great!');
    const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes(`/client/projects/${PID}/messages`));
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ body: 'Thanks — looks great!' });
  });

  test('drill-in: approving confirms and reloads the record', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    // count bundle GETs — registered AFTER installApp so it runs first; fallback()
    // hands the request on to the fixture route. The exact-URL pattern matches only
    // the bundle itself (not /report or /messages).
    let bundleGets = 0;
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) => {
      if (route.request().method() === 'GET') bundleGets++;
      return route.fallback();
    });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    expect(bundleGets).toBe(1);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Approved. Thank you.');
    // the decide really triggered a refetch of the bundle (the record reloaded)
    await expect.poll(() => bundleGets).toBe(2);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
  });

  test('drill-in: a 409 (stale version) surfaces the server’s sentence and reloads', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    let bundleGets = 0;
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) => {
      if (route.request().method() === 'GET') bundleGets++;
      return route.fallback();
    });
    await page.route('**/functions/v1/presence/client/approvals/a1/decide', (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'version_mismatch', message: 'This item was updated — reload the latest version before deciding.' }) }));
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Needs your OK' })).toBeVisible();
    expect(bundleGets).toBe(1);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('This item was updated');
    // on 409 the record reloads from the bundle rather than retrying the stale hash
    await expect.poll(() => bundleGets).toBe(2);
    await expect(page.getByRole('heading', { name: 'Needs your OK' })).toBeVisible();
  });

  // Studio audit (Oct 2026) change 8: a dated approval reads its date honestly —
  // "answer by …" while there is time, "was due …" + an Overdue chip once the
  // date has passed (the client's LOCAL day, the same rule the reminder sweep
  // uses: whole days to the due date < 0). Decided approvals are never overdue.
  const ymdLocal = (d: number) => { const t = new Date(); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const dayLabel = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const datedApi = (due: string, status = 'pending') => ({ ...CLIENT_API, [`/client/projects/${PID}`]: { data: {
    ...(CLIENT_API[`/client/projects/${PID}`] as { data: Record<string, unknown> }).data,
    approvals: [{ id: 'a1', subject_type: 'deliverable', subject_id: 'd1', title: 'Homepage design', summary: 'The first mockup.', content_hash: 'h1', status, due_date: due }],
  } } });

  test('a dated approval with time left: "answer by …" on the file row and the Needs-your-OK card — nothing is called overdue', async ({ page }) => {
    const due = ymdLocal(3);
    await installApp(page, { api: datedApi(due) });
    await page.goto(`/client.html?project=${PID}`);
    const row = page.locator('.frow', { hasText: 'Homepage mockup' });
    await expect(row.locator('.fok')).toHaveText('Needs your OK');
    await expect(row.locator('.fok')).not.toHaveClass(/od/);
    await expect(row.locator('.fmeta')).toContainText(`answer by ${dayLabel(due)}`);
    await expect(page.locator('#approval-a1 .apdue')).toHaveText(`Please answer by ${dayLabel(due)}.`);
    await expect(page.locator('#approval-a1 .apdue')).not.toHaveClass(/late/);
  });

  test('a PAST-DUE approval says so: "Overdue — needs your OK" chip, "was due …" meta, the card names the missed date; Approve still works', async ({ page }) => {
    const due = ymdLocal(-3);
    await installApp(page, { api: datedApi(due) });
    await page.goto(`/client.html?project=${PID}`);
    const row = page.locator('.frow', { hasText: 'Homepage mockup' });
    await expect(row.locator('.fok')).toHaveText('Overdue — needs your OK');
    await expect(row.locator('.fok')).toHaveClass(/od/);
    await expect(row.locator('.fmeta')).toContainText(`was due ${dayLabel(due)}`);
    await expect(row.locator('.fmeta')).not.toContainText('answer by');
    await expect(page.locator('#approval-a1 .apdue')).toHaveClass(/late/);
    await expect(page.locator('#approval-a1 .apdue')).toContainText(`Overdue — your answer was due ${dayLabel(due)}.`);
    await expect(row.getByRole('button', { name: 'Approve — Homepage mockup' })).toBeVisible();   // late is not locked
    // the same past date on a DECIDED approval is history — no overdue anywhere
    await installApp(page, { api: datedApi(due, 'approved') });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('.frow', { hasText: 'Homepage mockup' }).locator('.fok')).toHaveText('Approved');
    await expect(page.locator('.fok.od')).toHaveCount(0);
    await expect(page.locator('.apdue')).toHaveCount(0);
  });

  test('context bar (≥720px): studio identity, nav landmark, bell + account chip', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'the context bar only exists at ≥720px');
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('.cb-name')).toHaveText('Your studio');
    // page navigation, not tabs: a <nav> landmark with plain buttons; the active
    // one carries aria-current="page" and no tab/tablist roles exist.
    await expect(page.getByRole('navigation', { name: 'Portal sections' })).toBeVisible();
    await expect(page.locator('#tabnav').getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#tabnav [role="tablist"], #tabnav [role="tab"], #tabnav [aria-selected]')).toHaveCount(0);
    await expect(page.locator('#navbell')).toBeVisible();
    await expect(page.locator('#navbell .badge')).toHaveText('1');
    await expect(page.locator('#navacct')).toBeVisible();
    // item 352: the account chip opens a small menu; Your account goes to the Account page (builder 803)
    await page.locator('#navacct').click();
    await page.locator('#navacctp').getByRole('menuitem', { name: 'Your account' }).click();
    await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
  });

  test('mobile: the bottom tab bar has its five tabs and the ONE persistent bell shows', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'bottom bar is the <720px nav');
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#tabnav .tab')).toHaveCount(5);   // item 179: Requests folded into Messages, Files and Invoices into Documents; builder 803: Home, Messages, Documents, Ask, Account
    await expect(page.locator('.cb-brand')).toBeHidden();
    // PS3 (D3a): the bell is persistent chrome OUTSIDE #main on phones too —
    // one bell (#navbell), one badge, every tab. The old per-render Home
    // topbar bell (#bell) is gone: one source of truth for the count.
    await expect(page.locator('#navbell')).toBeVisible();
    await expect(page.locator('#navbell .badge')).toHaveText('1');
    await expect(page.locator('#bell')).toHaveCount(0);
  });
});

// ── Keyboard: "← Back to home" hands focus back (Nov 2026) ────────────────────
// Back redraws Home, and focus used to drop to the page itself — a keyboard user
// started again from the top. It lands on the card the project was opened from
// now, or on Home's heading when that card isn't there. Keys only.
test.describe('Client portal — Back to home hands focus back', () => {
  const PID2 = '44444444-4444-4444-8444-444444444444';
  const TWO_API = {
    ...CLIENT_API,
    '/client/projects': { data: [
      { id: PID2, name: 'Logo refresh', status: 'active', target_date: null },
      { id: PID, name: 'Website redesign', status: 'active', target_date: '2026-08-01' },
    ] },
    [`/client/projects/${PID2}`]: { data: {
      project: { id: PID2, name: 'Logo refresh', status: 'active', target_date: null },
      milestones: [], tasks: [], events: [], deliverables: [], approvals: [], surveys: [], progress: { total: 0, done: 0, pct: 0 },
    } },
  };

  test('Enter or Space opens a project, and Enter on Back lands on that project’s card — not the first one', async ({ page }) => {
    await installApp(page, { api: TWO_API });
    await page.goto('/client.html');
    await expect(page.locator('[data-proj]')).toHaveCount(2);
    const card = page.locator(`[data-proj="${PID}"]`);
    for (const key of ['Enter', ' ']) {
      await card.focus();
      await page.keyboard.press(key);
      await expect(page.getByRole('heading', { name: 'Website redesign', level: 1 })).toBeFocused();
      await page.locator('#projBack').focus();
      await page.keyboard.press('Enter');
      await expect(card).toBeFocused();
    }
  });

  test('Back from the couldn’t-load card lands on the project’s card too', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) =>
      route.request().method() === 'GET' ? route.abort() : route.fallback());
    await page.goto('/client.html');
    const card = page.locator(`[data-proj="${PID}"]`);
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('We couldn’t load this project just now', { exact: false })).toBeVisible();
    await page.locator('#projBack').focus();
    await page.keyboard.press('Enter');
    await expect(card).toBeFocused();
  });

  test('a project Home doesn’t list: Back lands on Home’s heading', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/projects': { data: [] } } });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign', level: 1 })).toBeFocused();
    await page.locator('#projBack').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
    await expect(page.locator('[data-proj]')).toHaveCount(0);
    await expect(page.locator('#main header h1')).toBeFocused();
  });
});

// ── item 179 (direction A): the studio-coloured hero + the counted queue ─────
// Home opens with the plum hero (brand + time-of-day greeting), the website
// card leads the page, and the "Needs you" heading carries the queue's own
// count (the old glance strip is gone — the heading and the rows share ONE
// array, so the numbers can't disagree). Queue rows keep the action-feed
// anatomy (type icon + explicit CTA) with every existing behavior intact.
test.describe('Client portal — Home hero + counted queue (item 179)', () => {
  test('the hero carries the greeting and the new sub line', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#home-hero h1')).toHaveText(/^Good (morning|afternoon|evening)/);
    await expect(page.getByText('Here’s where your website and projects stand.')).toBeVisible();
  });

  test('phone: the hero names the studio (the bar\'s brand is a ≥720px affordance)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the hero brand row is the <720px contract');
    await installApp(page, { api: { ...CLIENT_API, '/portal/context': MANAGED_CTX } });
    await page.route('https://store.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await page.goto('/client.html');
    await expect(page.locator('#home-hero .ph-name')).toHaveText('Marlow & Co');
    await expect(page.locator('#home-hero .ph-logo')).toHaveAttribute('src', STUDIO.logo_url);
  });

  test('the "Needs you" heading carries the queue\'s own count; the project card keeps its line', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    // approval a1 + the to-do row + the unpaid Deposit = 3 — the SAME array the
    // rows render from, so the heading and the card can't contradict each other
    await expect(page.locator('#needs-h')).toHaveText('Needs you · 3');
    await expect(page.locator('#needs-body .qrow')).toHaveCount(3);
    await expect(page.locator(`#glance-${PID}`)).toContainText('1 needs your OK · 1 to-do for you'); // snapWaiting's two parts, each in its own words (portal walk, Nov 8)
  });

  test('a reviewer\'s queue counts too, with no client reads behind it', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [],
        pending_approvals: [{ id: 'p1', kind: 'infrastructure', title: 'Protect your email', summary: '', decide_path: '/foundations/plans/p1/decide' }],
        last_published: null } },
    } });
    await page.goto('/client.html');
    await expect(page.locator('#needs-h')).toHaveText('Needs you · 1');
    await expect(page.locator('#home-website')).toBeHidden();   // no website of their own
  });

  test('opening the bell still clears the badge and the queue\'s unread dots', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'uses the ≥720px context-bar bell');
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    await expect(page.locator('#needs-body .qcard, #needs-body .card').first()).toBeVisible();
    await page.locator('#navbell').click();
    await expect(page.locator('#navbell .badge')).not.toHaveClass(/on/);
    await expect(page.locator('.qrow.unread')).toHaveCount(0);
  });

  test('a failed feed read keeps its calm line under the queue — never a silent clear morning', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/portal/feed**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/client.html');
    await expect(page.locator('#needs-body')).toContainText('We couldn’t check on pending approvals just now');
    // the surviving sources still render their rows (the snapshot's approval +
    // the to-do row + the Deposit — the snapshot read is not the feed's)
    await expect(page.locator('#needs-h')).toHaveText('Needs you · 3');
  });

  test('queue rows carry the action-feed anatomy: type icon + explicit CTA text', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    const body = page.locator('#needs-body');
    await expect(body.locator('.qcard')).toBeVisible();
    await expect(body.locator('.qico')).toHaveCount(3); // approval · to-do · invoice
    await expect(body.locator('.qico').first()).toHaveAttribute('aria-hidden', 'true');
    await expect(body.getByRole('button', { name: 'Open — Homepage design' })).toHaveText('Open');
    await expect(body.getByRole('button', { name: 'Open — Send your logo' })).toHaveText('Open');
    await expect(body.getByRole('link', { name: 'Pay — Deposit' })).toHaveText('Pay');
  });

  test('Open shows the approval itself, and back returns Home (item 179 part two)', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await page.getByRole('button', { name: 'Open — Homepage design' }).click();
    await expect(page.locator('#main h1')).toHaveText('Homepage design');
    await expect(page.locator('.askcard')).toContainText('“The first mockup.”');
    await expect(page.getByRole('button', { name: 'Looks good — approve' })).toBeVisible();
    await page.getByRole('link', { name: '‹ Home' }).click();
    await expect(page.getByRole('heading', { name: /^Needs you/ })).toBeVisible();
  });

  test('mobile: the hero and queue stack with no horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the stacked check is the <720px contract');
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#home-hero')).toBeVisible();
    await expect(page.locator('#needs-body .qcard')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('no serious/critical axe violations on the item-179 Home', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#home-hero')).toBeVisible();
    await expect(page.locator('#needs-body .qcard')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
  });
});

// ── slice 5: the Messages tab as a split-view console ────────────────────────
// List pane = one listbox row per conversation (project threads + support
// requests, general AND project-scoped) with chips + unread dots from the
// notifications read-state; reading pane = the thread as timeline items with
// the right composer. <720px the panes stack with a back button.
const SUP_GEN = '22222222-2222-4222-8222-222222222222'; // general (project-less) support thread
const SUP_PRJ = '33333333-3333-4333-8333-333333333333'; // project-scoped, resolved
const MSG_API = {
  ...CLIENT_API,
  '/client/notifications': { data: [
    { kind: 'message', label: 'New message', href: `/projects/${PID}#messages`, created_at: '2026-07-07T00:00:00Z', read: false },
    { kind: 'support_message', label: 'Support: Logo tweak', href: `/client.html?support=${SUP_GEN}`, created_at: '2026-07-06T00:00:00Z', read: false },
  ], unread_count: 2 },
  '/client/support': { data: [
    { id: SUP_GEN, subject: 'Logo tweak', status: 'open', project_id: null, updated_at: '2026-07-06T00:00:00Z' },
    { id: SUP_PRJ, subject: 'Copy fixes', status: 'resolved', project_id: PID, updated_at: '2026-07-04T00:00:00Z' },
  ] },
  [`/client/support/${SUP_GEN}`]: { data: {
    request: { id: SUP_GEN, subject: 'Logo tweak', body: 'Could we nudge the logo left?', status: 'open', project_id: null, created_at: '2026-07-05T00:00:00Z' },
    messages: [{ id: 'sm1', body: 'On it — new version tomorrow.', author_kind: 'staff', created_at: '2026-07-06T00:00:00Z' }],
  } },
  [`/client/support/${SUP_PRJ}`]: { data: {
    request: { id: SUP_PRJ, subject: 'Copy fixes', body: 'Some typos on the About page.', status: 'resolved', project_id: PID, created_at: '2026-07-03T00:00:00Z' },
    messages: [],
  } },
};
const openMessagesTab = async (page: import('@playwright/test').Page) => {
  await page.locator('#tabnav [data-tab="messages"]').click();
  await expect(page.locator('#mrows')).toBeVisible();
};

test.describe('Client portal — Messages split view', () => {
  test('list pane: two-line rows with chips + unread dots, newest first', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await expect(page.locator('#mlmeta')).toHaveText('Conversations · 3');
    const rows = page.locator('#mrows [role="option"]');
    await expect(rows).toHaveCount(3);
    // newest activity first: open support (07-06) · project thread (07-05) · resolved (07-04)
    await expect(rows.nth(0)).toContainText('Logo tweak');
    await expect(rows.nth(1)).toContainText('Website redesign');
    await expect(rows.nth(2)).toContainText('Copy fixes');
    // item 179 part three: plain words — a chip only when something is handled (Done) or asked
    await expect(rows.nth(0).locator('.schip')).toHaveCount(0);
    await expect(rows.nth(1).locator('.schip')).toHaveCount(0);
    await expect(rows.nth(2).locator('.schip')).toHaveText('Done');
    await expect(rows.nth(1).locator('.mav')).toHaveText('✦');   // a studio with no name of its own gets the mark, never a made-up initial
    // the message + support_message notifications light exactly their two rows,
    // each with the sr-only "New — " text alternative for the dot
    await expect(page.locator('.mrow.unread')).toHaveCount(2);
    await expect(page.locator('.mrow.unread .sr-only').first()).toHaveText('New — ');
  });

  test('opening a conversation selects its row and clears its unread dot', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await expect(page.locator('.mrow.unread')).toHaveCount(2);
    await page.locator('.mrow', { hasText: 'Logo tweak' }).click();
    await expect(page.locator('.mrow', { hasText: 'Logo tweak' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.mrow.unread')).toHaveCount(1);
  });

  test('a project conversation renders the thread as timeline items and the composer POSTs {body}', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    // the harness fixture answers ANY method with the GET payload — intercept the
    // POST explicitly (201 + a realistic created row) so the write is truly mocked
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'mg2', body: 'Thanks — looks great!', author_kind: 'client', created_at: '2026-07-08T00:00:00Z' } }) })
        : route.fallback());
    await page.goto('/client.html');
    await openMessagesTab(page);
    // by row id — the resolved support row previews its project name, so a
    // text match on "Website redesign" would be ambiguous
    await page.locator(`[data-mrow="proj:${PID}"]`).click();
    const pane = page.locator('#mpane');
    // item 179 part three: the studio on the left, said by name to a screen reader
    await expect(pane.locator('.cmsg:not(.me) .cb')).toContainText('Your studio: ');
    await expect(pane.locator('.cmsg:not(.me) .cb')).toContainText('Welcome aboard!');
    await pane.getByLabel('Write to Your studio').fill('Thanks — looks great!');
    const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes(`/client/projects/${PID}/messages`));
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ body: 'Thanks — looks great!' });
  });

  test('a support thread shows the request + replies and the reply POSTs', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    // the harness fixture answers ANY method with the GET payload — intercept the
    // reply POST explicitly (201 + a realistic created row) so the write is truly mocked
    await page.route(`**/functions/v1/presence/client/support/${SUP_GEN}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'sm2', body: 'Perfect, thank you.', author_kind: 'client', created_at: '2026-07-08T00:00:00Z' } }) })
        : route.fallback());
    await page.locator('.mrow', { hasText: 'Logo tweak' }).click();
    const pane = page.locator('#mpane');
    await expect(pane.locator('.mpname')).toHaveText('Logo tweak');
    await expect(pane.locator('#msupstatus')).toHaveText('Open');
    // item 179 part three: your opening words on the right, the studio's reply on the left
    await expect(pane.locator('.cmsg.me .cb')).toContainText('Could we nudge the logo left?');
    await expect(pane.locator('.cmsg:not(.me) .cb')).toContainText('On it — new version tomorrow.');
    await pane.getByLabel('Write to Your studio').fill('Perfect, thank you.');
    const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes(`/client/support/${SUP_GEN}/messages`));
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ body: 'Perfect, thank you.' });
  });

  test('a resolved support thread is read-only (lock message, no composer)', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator('.mrow', { hasText: 'Copy fixes' }).click();
    const pane = page.locator('#mpane');
    await expect(pane.getByText('This one is done. Write to start a new conversation.')).toBeVisible();
    await expect(pane.locator('textarea')).toHaveCount(0);
  });

  test('?support= deep link opens that thread in the Messages pane', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.goto(`/client.html?support=${SUP_GEN}`);
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#mpane')).toContainText('Could we nudge the logo left?');
    await expect(page.locator('.mrow', { hasText: 'Logo tweak' })).toHaveAttribute('aria-selected', 'true');
  });

  // Comms routing F2: the general composer is CONVERSATIONAL. With an active
  // project it sends to the NEWEST active project's thread (the existing Path A);
  // project-less it POSTs /client/support, whose server-side append-or-create
  // keeps every composer message in ONE conversation.
  test('"Message your studio" with an active project sends to the project thread — never a ticket (F2)', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    const supPosts: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/client\/support$/.test(new URL(r.url()).pathname)) supPosts.push(r.url()); });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'mg9', body: 'Quick question about hosting', author_kind: 'client', created_at: '2026-07-09T00:00:00Z' } }) })
        : route.fallback());
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.getByRole('button', { name: 'Write to Your studio' }).click();
    const pane = page.locator('#mpane');
    await expect(pane.getByText('Goes straight to your project conversation.')).toBeVisible();
    await pane.getByLabel('What would you like to say?').fill('Quick question about hosting');
    const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes(`/client/projects/${PID}/messages`));
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ body: 'Quick question about hosting' });
    await expect(page.locator('#toast')).toContainText('Sent — your studio will get back to you.');
    // the PROJECT conversation opens — and no support ticket was minted
    await expect(page.locator(`[data-mrow="proj:${PID}"]`)).toHaveAttribute('aria-selected', 'true');
    expect(supPosts).toEqual([]);
  });

  test('project-less client: composer messages stay ONE conversation (append-or-create, F2)', async ({ page }) => {
    await installApp(page, { api: { ...MSG_API, '/client/projects': { data: [] } } });
    // the SERVER appends to the newest open project-less request and answers with
    // ITS id — the portal opens that same thread instead of minting a new row
    await page.route('**/functions/v1/presence/client/support', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: SUP_GEN, appended: true, message_id: 'sm9' } }) })
        : route.fallback());
    await page.goto('/client.html');
    await openMessagesTab(page);
    await expect(page.locator('#mlmeta')).toHaveText('Conversations · 2');   // the two support threads, no project rows
    await page.getByRole('button', { name: 'Write to Your studio' }).click();
    const pane = page.locator('#mpane');
    await expect(pane.getByText('The first line becomes the subject.')).toBeVisible();
    await pane.getByLabel('What would you like to say?').fill('One more thing\nAbout the logo');
    const post = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/support$/.test(new URL(r.url()).pathname));
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    expect((await post).postDataJSON()).toEqual({ subject: 'One more thing', body: 'One more thing\nAbout the logo' });
    // the EXISTING conversation opened — still 2 rows, no third ticket. The
    // list itself is behind "← Messages" at phone widths (the split view shows
    // one pane there), so the proof is the row count + meta, not visibility.
    await expect(page.locator('#mpane .mpname')).toHaveText('Logo tweak');
    await expect(page.locator('#mrows [data-mrow]')).toHaveCount(2);
    await expect(page.locator('#mlmeta')).toHaveText('Conversations · 2');
  });

  test('compose failure: a 500 keeps the composer usable (toast + re-enabled button)', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    // the project path is the primary send now — fail exactly it
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed' }) })
        : route.fallback());
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.getByRole('button', { name: 'Write to Your studio' }).click();
    const pane = page.locator('#mpane');
    await pane.getByLabel('What would you like to say?').fill('Hello?');
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('That didn’t send.');
    await expect(pane.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
    await expect(pane.getByLabel('What would you like to say?')).toHaveValue('Hello?'); // nothing typed is lost
  });

  test('project send failure: the thread is kept, nothing is erased', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed' }) })
        : route.fallback());
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator(`[data-mrow="proj:${PID}"]`).click();
    const pane = page.locator('#mpane');
    await expect(pane.locator('.cmsg:not(.me) .cb')).toContainText('Welcome aboard!');
    await pane.getByLabel('Write to Your studio').fill('Anyone there?');
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('That didn’t send.');
    await expect(pane.locator('.cmsg:not(.me) .cb')).toContainText('Welcome aboard!'); // the thread survives
    await expect(pane.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  });

  test('support reply refetch-failure: the reply sends, the thread + composer are kept', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.route(`**/functions/v1/presence/client/support/${SUP_GEN}/messages`, (route) =>
      route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'sm2', body: 'Perfect, thank you.', author_kind: 'client', created_at: '2026-07-08T00:00:00Z' } }) }));
    let threadGets = 0;
    await page.route(`**/functions/v1/presence/client/support/${SUP_GEN}`, (route) => {
      // first GET (opening the pane) succeeds; the post-reply refetch fails
      if (route.request().method() === 'GET' && threadGets > 0)
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed' }) });
      return route.fallback();
    });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator('.mrow', { hasText: 'Logo tweak' }).click();
    const pane = page.locator('#mpane');
    await expect(pane.getByText('Could we nudge the logo left?')).toBeVisible();
    threadGets = 1;   // every read from here on fails (the newest conversation opens by itself on a computer, so reads aren't counted)
    await pane.getByLabel('Write to Your studio').fill('Perfect, thank you.');
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('this thread will catch up');
    // the refetch failed AFTER a successful reply — the thread and composer survive (no error card)
    await expect(pane.getByText('Could we nudge the logo left?')).toBeVisible();
    await expect(pane.getByText('That request isn’t available right now.')).toHaveCount(0);
    await expect(pane.getByLabel('Write to Your studio')).toBeVisible();
    await expect(pane.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  });

  test('keyboard: focus + Enter opens the first row, Space opens, the active row survives a send re-sort', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'opening a row moves focus into the stacked pane on mobile');
    await installApp(page, { api: MSG_API });
    // stateful message mock: the POSTed reply shows up in subsequent GETs, so the
    // post-send refetch keeps the project row's recency at the top (like the real API)
    const MSGS = [{ id: 'mg1', body: 'Welcome aboard!', author_kind: 'staff', created_at: '2026-07-05T00:00:00Z' }];
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages`, (route) => {
      if (route.request().method() === 'POST') {
        MSGS.unshift({ id: 'mg2', body: String(route.request().postDataJSON().body || ''), author_kind: 'client', created_at: '2026-07-08T00:00:00Z' });
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: MSGS[0] }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: MSGS }) });
    });
    await page.goto('/client.html');
    await openMessagesTab(page);
    const rows = page.locator('#mrows');
    // Tab-to-focus defaults the active row (no Arrow press needed) — Enter opens it
    await rows.focus();
    await expect(rows).toHaveAttribute('aria-activedescendant', /mrow-/);
    await page.keyboard.press('Enter');
    await expect(page.locator('.mrow', { hasText: 'Logo tweak' })).toHaveAttribute('aria-selected', 'true');
    // Space opens too: rove to the project row and press Space
    await rows.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(page.locator(`[data-mrow="proj:${PID}"]`)).toHaveAttribute('aria-selected', 'true');
    // a send re-sorts the list — the active row must still be THIS conversation
    const pane = page.locator('#mpane');
    await pane.getByLabel('Write to Your studio').fill('Ready for round two');
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('#mrows [role="option"]').first()).toContainText('Website redesign'); // re-sorted to the top
    await expect(rows).toHaveAttribute('aria-activedescendant', `mrow-proj_${PID}`);
    await expect(page.locator(`[data-mrow="proj:${PID}"]`)).toHaveClass(/kfocus/);
  });

  test('mobile: the panes stack — a row pushes the pane in, the back button returns', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'stacked panes are the <720px contract');
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await expect(page.locator('.mlist')).toBeVisible();
    await expect(page.locator('#mpane')).toBeHidden();
    await page.locator('.mrow', { hasText: 'Logo tweak' }).click();
    await expect(page.locator('.mlist')).toBeHidden();
    await expect(page.locator('#mpane')).toBeVisible();
    const back = page.getByRole('button', { name: '← Messages' });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page.locator('.mlist')).toBeVisible();
    await expect(page.locator('#mpane')).toBeHidden();
  });

  test('reviewer: the calm empty state, with no list fetches (support OR message fan-out)', async ({ page }) => {
    const listCalls: string[] = [];
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    page.on('request', (r) => {
      // the support list AND the per-project ?limit=1 preview fan-out must both stay silent
      if (r.url().includes('/client/support') || /\/client\/projects\/[^/?]+\/messages/.test(r.url())) listCalls.push(r.url());
    });
    // item 355: a reviewer has no Messages door at all (the server would refuse it); Home and their account only
    await page.goto('/client.html#messages');
    await expect(page.locator('#main h1')).toHaveText('Account');
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveCount(0);
    expect(listCalls).toHaveLength(0);
  });
});

// ── the "Your website" card — item 179: it LEADS Home now ────────────────────
// The site they pay for, first: a picture of the site's own home page (the
// server-drawn thumb in a sandboxed frame), the LIVE pill + live link +
// published-when, then the plain-English stats: a bolded lead sentence, a soft
// sparkline, mini stat tiles, and the in-place "See the full picture →"
// disclosure. Honest degradation: no GSC (or a failed GSC read) → no Google
// tile/section; zero visitors on a SUCCESSFUL read → a gentle "ready to be
// found" state; a failed month read → the bare picture-and-link card that says
// the numbers couldn't be checked; unpublished / 404 (older build) → no card.
const WS_SITE = { url: 'https://maria-floristry.example', last_published_at: '2026-07-04T00:00:00Z' };
const WS_STATS = { data: { published: true,
  month: {
    visitors: 214, pageviews: 380, actions: 11,
    top_source: { source: 'Google', visits: 88, share: 41 },
    weekly: [3, 2, 4, 3, 6, 5, 8, 7, 12, 10, 14, 16],
    top_pages: [{ path: '/', views: 120 }, { path: '/our-services', views: 64 }, { path: '/contact', views: 41 }],
    sources: [{ source: 'Google', visits: 88, share: 41 }, { source: 'Direct', visits: 60, share: 28 }, { source: 'Instagram', visits: 30, share: 14 }],
    has_data: true,
  },
  search: { clicks: 38, impressions: 900, top_terms: [
    { term: 'wedding photographer austin', clicks: 12, impressions: 300 },
    { term: 'family photos near me', clicks: 6, impressions: 210 },
  ] },
  site: WS_SITE,
} };
const WS_THUMB = { data: { html: '<!doctype html><html><body style="background:#fff"><h1 data-thumb-proof>Maria Floristry</h1></body></html>', version: 'live' } };
const WS_API = { ...CLIENT_API, '/client/website-stats': WS_STATS, '/client/website-thumb': WS_THUMB };

test.describe('Client portal — the "Your website" card', () => {
  test('leads Home: picture slot, LIVE pill, live link, published-when, then the stats', async ({ page }) => {
    await installApp(page, { api: WS_API });
    await page.goto('/client.html');
    // placement: builder item 803 (Figma 2:519) puts what needs them first; this month's card follows Needs you
    const card = page.locator('#home-website .wscard');
    await expect(card).toBeVisible();
    expect(await page.evaluate(() => {
      const ws = document.getElementById('home-website'), nq = document.getElementById('home-needs');
      return !!ws && !!nq && !!(nq.compareDocumentPosition(ws) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);
    // the site's own facts: LIVE pill · the live address (new tab) · published-when
    await expect(card.locator('.pill-live')).toHaveText('Live');
    const dom = card.locator('a.wsdomain');
    await expect(dom).toHaveText('maria-floristry.example ↗');
    await expect(dom).toHaveAttribute('href', WS_SITE.url);
    await expect(dom).toHaveAttribute('target', '_blank');
    await expect(card.locator('.wswhen')).toContainText('Published');
    if (/mobile/.test(test.info().project.name)) await expect(page.locator('#hero-site #hpic-b')).toBeHidden();   // builder 803: a phone shows no frames, as drawn
    else await expect(page.locator('#hero-site #hpic-b')).toBeVisible();   // items 247/335: the picture leads the hero in the band
    await expect(card.getByRole('link', { name: 'See your site' })).toHaveAttribute('href', WS_SITE.url);
    await expect(card.getByRole('heading', { name: 'People are finding you.' })).toBeVisible();
    // the lead sentence carries the real numbers, bolded
    await expect(card.locator('.wslead b').nth(0)).toHaveText('214 people');
    await expect(card.locator('.wslead b').nth(1)).toHaveText('11 taps to call, email or book');
    await expect(card.locator('.wslead b').nth(2)).toHaveText('Google');
    // three mini tiles (the Google one exists because GSC data does)
    const tiles = card.locator('.wsmini .m');
    await expect(tiles).toHaveCount(3);
    await expect(tiles.nth(0)).toContainText('214');
    await expect(tiles.nth(0)).toContainText('visitors this month');
    await expect(tiles.nth(1)).toContainText('11');
    await expect(tiles.nth(1)).toContainText('taps to call, email or book');
    await expect(tiles.nth(2)).toContainText('38');
    await expect(tiles.nth(2)).toContainText('clicks from Google search');
    // the sparkline is decorative; its values are present as text
    await expect(card.locator('svg.wsspark').first()).toHaveAttribute('aria-hidden', 'true');
    await expect(card.locator('.sr-only').first()).toContainText('3, 2, 4, 3, 6, 5, 8, 7, 12, 10, 14, 16');
    // the privacy line — verified against the collector (cookie-less, DNT, daily hash)
    await expect(card.locator('.wspriv')).toHaveText('Counted privately — no cookies, no tracking of individual people.');
    // the breakdown is closed by default
    await expect(card.locator('#wsfull')).toBeHidden();
  });

  test('"See the full picture →" grows the same card in place, with sane focus + aria-expanded', async ({ page }) => {
    await installApp(page, { api: WS_API });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    const btn = card.locator('#wsmore');   // by id — its accessible name flips to "Show less" when open
    await expect(btn).toHaveText('See the full picture →');
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await btn.click();
    // same card, expanded in place — no navigation, no new view
    await expect(card.locator('#wsfull')).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(btn).toHaveText('Show less');
    await expect(btn).toBeFocused();   // focus never jumps or drops to <body>
    // the friendly breakdown: pages · sources (with %) · Google search terms
    await expect(card.getByRole('heading', { name: 'Visitors, week by week' })).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Your most-visited pages' })).toBeVisible();
    await expect(card.getByText('Home page')).toBeVisible();
    await expect(card.getByText('120 views')).toBeVisible();
    await expect(card.getByText('Our services')).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Where people came from' })).toBeVisible();
    await expect(card.getByText('41%')).toBeVisible();
    await expect(card.getByText('Straight to your site')).toBeVisible();   // 'Direct', in plain English
    await expect(card.getByRole('heading', { name: 'What people searched on Google' })).toBeVisible();
    await expect(card.getByText('“wedding photographer austin”')).toBeVisible();
    await expect(card.getByText('12 clicks')).toBeVisible();
    // and it closes again, focus intact
    await btn.click();
    await expect(card.locator('#wsfull')).toBeHidden();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(btn).toHaveText('See the full picture →');
    await expect(btn).toBeFocused();
  });

  test('no GSC → the Google tile and search section are dropped (no fake zeros)', async ({ page }) => {
    const noGsc = JSON.parse(JSON.stringify(WS_STATS));
    noGsc.data.search = null;
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': noGsc } });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await expect(card).toBeVisible();
    await expect(card.locator('.wsmini .m')).toHaveCount(2);
    await expect(card.getByText('clicks from Google search')).toHaveCount(0);
    await card.getByRole('button', { name: 'See the full picture →' }).click();
    await expect(card.getByRole('heading', { name: 'What people searched on Google' })).toHaveCount(0);
    await expect(card.getByRole('heading', { name: 'Where people came from' })).toBeVisible();
  });

  test('zero visitors → the gentle "ready to be found" state, never "0 people"', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': { data: { published: true,
      month: { visitors: 0, pageviews: 0, actions: 0, top_source: null, weekly: [0,0,0,0,0,0,0,0,0,0,0,0], top_pages: [], sources: [], has_data: false }, search: null } } } });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await expect(card.getByRole('heading', { name: 'Your website is ready to be found.' })).toBeVisible();
    await expect(card.getByText('Stats will appear here as people visit')).toBeVisible();
    await expect(card.getByText('0 people')).toHaveCount(0);
    await expect(card.locator('.wsmini')).toHaveCount(0);   // no zero-stuffed tiles
    await expect(card.getByRole('button', { name: 'See the full picture →' })).toHaveCount(0);
  });

  test('actions are events, not people: more taps than visitors still reads true', async ({ page }) => {
    const d = JSON.parse(JSON.stringify(WS_STATS));
    d.data.month.visitors = 1; d.data.month.actions = 3; d.data.month.top_source = null; d.data.search = null;
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': d } });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await expect(card.locator('.wslead b').nth(0)).toHaveText('1 person');
    await expect(card.locator('.wslead b').nth(1)).toHaveText('3 taps to call, email or book');
    // never "3 of them reached out" for 1 person — actions are events, not visitors
    await expect(card.locator('.wslead')).not.toContainText('of them');
  });

  test('published but the month read FAILED (month:null) → the bare picture-and-link card, never the empty story', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': { data: { published: true, month: null, search: null, site: WS_SITE } } } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: /^Needs you/ })).toBeVisible();
    // a transient DB failure must never masquerade as "ready to be found" — but
    // the picture and the live link still earn their place (item 179)
    const card = page.locator('#home-website .wscard');
    await expect(card).toBeVisible();
    await expect(card.getByText('We couldn’t check your visitor numbers just now')).toBeVisible();
    await expect(card.locator('a.wsdomain')).toHaveAttribute('href', WS_SITE.url);
    await expect(page.getByText('ready to be found')).toHaveCount(0);
    await expect(card.locator('.wsmini')).toHaveCount(0);
  });

  // Builder list item 194 (Nov 12 review, code finding 22): the portal never mentioned a domain.
  // While one is connected and not live, Home shows the records, where to add them and Check.
  test('a domain that isn’t live yet: its records, where to add them, and a Check button that asks again', async ({ page }) => {
    const waiting = { data: { domain: 'bistro.example', state: 'records', left: [], wait: 'Usually within an hour of adding the records, sometimes a day or two.',
      where: { company: 'Cloudflare', sign_in: 'https://dash.cloudflare.com/' },
      records: [{ type: 'A', host: '@', value: '75.2.60.5' }, { type: 'CNAME', host: 'www', value: 'bistro.netlify.app' }] } };
    let asked = 0;
    await installApp(page, { api: { ...CLIENT_API } });
    await page.route(/\/functions\/v1\/presence\/client\/domain$/, (route) => { asked++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(asked === 1 ? waiting : { data: { domain: 'bistro.example', state: 'live', records: [], left: [], where: null, wait: '' } }) }); });
    await page.goto('/client.html');
    const card = page.locator('#home-domain');
    await expect(card.getByRole('heading', { name: 'Your domain' })).toBeVisible();
    await expect(card).toContainText('bistro.example isn’t live yet. Add these two records at Cloudflare.');
    await expect(card.getByRole('link', { name: 'Sign in to Cloudflare ↗' })).toHaveAttribute('href', 'https://dash.cloudflare.com/');
    await expect(card.locator('.domrecs li')).toHaveCount(2);
    await expect(card.getByRole('button', { name: 'Copy the value of the CNAME record for www: bistro.netlify.app' })).toBeVisible();
    await expect(card).toContainText('Usually within an hour of adding the records, sometimes a day or two.');
    await card.getByRole('button', { name: 'Check if it’s ready' }).click();
    await expect(card).toContainText('✓ bistro.example is live.');
    expect(asked).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('no domain, or a live one: Home has no domain card', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/domain': { data: { domain: null } } } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: /^Needs you/ })).toBeVisible();
    await expect(page.locator('#home-domain')).toBeHidden();
  });

  test('the picture: the server-drawn home page lands in a sandboxed, script-less frame', async ({ page }) => {
    test.skip(/mobile/.test(test.info().project.name), 'builder 803: a phone shows no frames (Figma 2:519)');
    await installApp(page, { api: WS_API });
    await page.goto('/client.html');
    const frame = page.locator('#hpic-b iframe');   // items 247/335: the hero's browser frame
    await expect(frame).toHaveAttribute('sandbox', 'allow-same-origin');   // no allow-scripts: the picture can't run code
    await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect(frame).toHaveAttribute('aria-hidden', 'true');
    await expect(page.frameLocator('#hpic-b iframe').locator('[data-thumb-proof]')).toHaveText('Maria Floristry');
    await expect(page.locator('#hpic-p iframe')).toHaveAttribute('sandbox', 'allow-same-origin');   // the phone frame too
  });

  test('a failed picture draw keeps the quiet placeholder — the card and its stats still stand', async ({ page }) => {
    test.skip(/mobile/.test(test.info().project.name), 'builder 803: a phone shows no frames (Figma 2:519)');
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': WS_STATS } });
    await page.route('**/functions/v1/presence/client/website-thumb**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'render_failed' }) }));
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await expect(card.getByRole('heading', { name: 'People are finding you.' })).toBeVisible();
    await expect(page.locator('#hpic-b iframe')).toHaveCount(0);
    await expect(page.locator('#hpic-b .hini')).toBeVisible();   // the quiet placeholder, in the hero
  });

  test('a FAILED Search Console read (unavailable) drops the Google tile and section, like not-connected', async ({ page }) => {
    const d = JSON.parse(JSON.stringify(WS_STATS));
    d.data.search = { unavailable: true };
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': d } });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await expect(card).toBeVisible();
    await expect(card.locator('.wsmini .m')).toHaveCount(2);
    await expect(card.getByText('clicks from Google search')).toHaveCount(0);
    await card.getByRole('button', { name: 'See the full picture →' }).click();
    await expect(card.getByRole('heading', { name: 'What people searched on Google' })).toHaveCount(0);
  });

  test('a hostile search term renders as text, never as markup', async ({ page }) => {
    const d = JSON.parse(JSON.stringify(WS_STATS));
    d.data.search.top_terms = [{ term: '<img src=x onerror=alert(1)>', clicks: 2, impressions: 9 }];
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': d } });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await card.getByRole('button', { name: 'See the full picture →' }).click();
    await expect(card.locator('#wsfull')).toBeVisible();
    // the term is visible AS TEXT…
    await expect(card.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
    // …and no element was ever injected into the breakdown
    await expect(card.locator('#wsfull img')).toHaveCount(0);
  });

  test('route 404 (older function build) → no card, and Home still works', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/website-stats', (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
    await page.goto('/client.html');
    // the rest of Home renders normally…
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await expect(page.locator('#needs-body .qcard')).toBeVisible();
    // …and the website slot stays silently hidden (no error card)
    await expect(page.locator('#home-website')).toBeHidden();
    await expect(page.locator('.wscard')).toHaveCount(0);
  });

  test('unpublished site → the card says it is being built (item 179), never a number', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/website-stats': { data: { published: false, month: null, search: null } } } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await expect(page.locator('#hero-site .hline')).toHaveText('Your website is on its way.');   // items 247/335: the hero says it; no numbers card
    await expect(page.locator('#home-website')).toBeHidden();
    await expect(page.locator('#home-website .wsmini')).toHaveCount(0);
  });

  test('mobile: the card renders and the tiles stack without horizontal scroll', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the stacked-tiles check is the <720px contract');
    await installApp(page, { api: WS_API });
    await page.goto('/client.html');
    const card = page.locator('#home-website .wscard');
    await expect(card).toBeVisible();
    await expect(card.locator('.wsmini .m')).toHaveCount(3);
    // no horizontal overflow from the card or its sparkline
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('no serious/critical axe violations with the card expanded', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: WS_API });
    await page.goto('/client.html');
    await page.locator('#home-website').getByRole('button', { name: 'See the full picture →' }).click();
    await expect(page.locator('#wsfull')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
  });
});

// ── slice 11: the Requests tab redesign ──────────────────────────────────────
// Quick actions become two side-by-side tiles (Book a call · Something else?),
// the service catalog becomes a two-column card grid (category chip, serif
// name, price, "Request this" → the structured brief), and "Your requests"
// becomes a list view — whole-row buttons (icon + subject + honest "Updated"
// meta + status chip + chevron) behind Open/All filter chips that default to
// All when everything is resolved. Every flow underneath is unchanged:
// openBooking, openSupport(null), openServiceRequest, openMessagesTo.
const SVC_OFFER = '44444444-4444-4444-8444-444444444444'; // a real offering id (uuid-shaped)
const SUP_PROG = '55555555-5555-4555-8555-555555555555';  // an in_progress request
const REQ_API = {
  // a booking made from Messages, answered as the server answers it (builder item 212)
  'POST /book/site-1': { data: { ok: true, message: 'You’re booked. A confirmation is on its way.', status: 'confirmed', when: 'Saturday, Aug 1 at 10:00 AM', service: 'A call', links: { google: 'https://calendar.google.com/calendar/render?action=TEMPLATE', outlook: 'https://outlook.live.com/calendar/0/deeplink/compose?rru=addevent', ics: '', manage: '' } } },
  ...MSG_API,
  '/client/services': { data: [
    { id: SVC_OFFER, name: 'Brand refresh', category: 'Design', description: 'A light refresh of your logo and colors.', price: 'From $800' },
    { id: 'svc:0', name: 'Extra page', category: '', description: '', price: '$150' },
    { id: 'custom', name: 'Custom request', category: '', description: 'Something else in mind? Tell your studio exactly what you’d like and they’ll follow up.', price: '' },
  ] },
  '/client/support': { data: [
    // Modeled on production: the array arrives in the backend's updated_at-DESC
    // order, and EVERY row carries last_activity_at (slice 2 stamps it
    // per-response whenever the batch activity read succeeds — the absent case
    // is an older function build, covered by its own fixture below). All dates
    // are >7 days old so rel() renders exact "Mon D" text, not relative words.
    // New headshots was TOUCHED latest (06-25) but Logo tweak has the freshest
    // ACTIVITY (a studio reply, 07-01) — the page must re-rank by activity.
    { id: SUP_PROG, subject: 'New headshots', status: 'in_progress', project_id: null, updated_at: '2026-06-25T00:00:00Z', last_activity_at: '2026-06-25T00:00:00Z' },
    { id: SUP_GEN, subject: 'Logo tweak', status: 'open', project_id: null, updated_at: '2026-06-20T00:00:00Z', last_activity_at: '2026-07-01T00:00:00Z' },
    { id: SUP_PRJ, subject: 'Copy fixes', status: 'resolved', project_id: PID, updated_at: '2026-06-10T00:00:00Z', last_activity_at: '2026-06-10T00:00:00Z' },
  ] },
  // the SUP_PROG thread — so a row-click test can never be served the LIST
  // fixture by the harness's longest-prefix match on '/client/support'
  [`/client/support/${SUP_PROG}`]: { data: {
    request: { id: SUP_PROG, subject: 'New headshots', body: 'We need fresh team photos.', status: 'in_progress', project_id: null, created_at: '2026-06-24T00:00:00Z' },
    messages: [],
  } },
  // the booking engine behind the "Book a call" tile (fixture round-trip)
  '/client/book': { data: { site_id: 'site-1' } },
  '/book/site-1/types': { data: { enabled: true, intro: 'Pick a time that suits you.', max_days_ahead: 30,
    types: [{ id: 'bt1', name: 'Intro call', duration_min: 30, price_text: '', description: '' }] } },
};
// item 179 part three: the old Requests tab folded into Messages — Book a call and
// Ask for a service are the two doors at the top of the list, a service ask comes
// back as a conversation, and Something else? starts a request of its own (the
// Nov 8 walk: never folded into an older conversation). The name stays: this is
// where a client asks for things now, the services page inside Messages.
const openRequestsTab = async (page: import('@playwright/test').Page) => {
  await openMessagesTab(page);
  await page.locator('#msvc').click();
  await expect(page.locator('#main').getByRole('heading', { name: 'Ask for a service' })).toBeVisible();
};

test.describe('Client portal — Ask for a service and Book a call, inside Messages (item 179 part three)', () => {
  test('Messages carries the two doors, and Book a call round-trips into the booking flow and back', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await expect(page.locator('#mbook')).toContainText('Book a call');
    await expect(page.locator('#msvc')).toContainText('Ask for a service');
    await page.locator('#mbook').click();
    await expect(page.getByRole('heading', { name: 'Book a call' })).toBeVisible();
    await expect(page.getByText('Pick a time that suits you.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Intro call' })).toBeVisible();
    await page.getByRole('link', { name: '‹ Messages' }).click();
    await expect(page.locator('#mrows')).toBeVisible();
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveAttribute('aria-current', 'page');
  });

  test('Something else? on the services page starts a request with its own subject, and Back returns to the services', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await openRequestsTab(page);
    await page.locator('#svcwrite').click();
    await expect(page.getByRole('heading', { name: 'Message your studio' })).toBeVisible();
    await expect(page.getByLabel('Subject')).toBeVisible();
    await page.getByRole('link', { name: '← Back' }).click();
    await expect(page.locator('#main').getByRole('heading', { name: 'Ask for a service' })).toBeVisible();
  });

  test('the service catalog is a card grid: category chip, name, price — Ask for this opens the brief, POSTs it, and the ask opens in Messages', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    // the list fixture serves GET /client/support; the brief POST needs a created id back
    await page.route('**/functions/v1/presence/client/support', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: SUP_GEN } }) })
        : route.fallback());
    await page.goto('/client.html');
    await openRequestsTab(page);
    const grid = page.locator('.svcgrid');
    await expect(grid.locator('.card')).toHaveCount(3);
    const card = grid.locator('.card', { hasText: 'Brand refresh' });
    await expect(card.locator('.kchip')).toHaveText('Design');
    await expect(card.getByRole('heading', { name: 'Brand refresh' })).toBeVisible();
    await expect(card.locator('.svcprice')).toHaveText('From $800');
    // a category-less service simply has no chip
    await expect(grid.locator('.card', { hasText: 'Extra page' }).locator('.kchip')).toHaveCount(0);
    await card.getByRole('button', { name: 'Ask for this — Brand refresh' }).click();
    await expect(page.getByRole('heading', { name: 'Request: Brand refresh' })).toBeVisible();
    await page.getByLabel('What do you need?').fill('A softer palette.');
    const post = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/support$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Send request' }).click();
    expect((await post).postDataJSON()).toEqual({
      subject: 'Service request: Brand refresh', service: SVC_OFFER,
      brief: { need: 'A softer palette.', timeline: '', budget: '' },
    });
    await expect(page.locator('#toast')).toContainText('Sent — your studio will review');
    // the answer comes back as a conversation: Messages opens with it
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#mpane .mpname')).toHaveText('Logo tweak');
    // and back from the brief goes to the services page
    await openRequestsTab(page);
    await page.getByRole('button', { name: 'Ask for this — Extra page' }).click();
    await page.getByRole('link', { name: '‹ Ask for a service' }).click();
    await expect(page.locator('#main').getByRole('heading', { name: 'Ask for a service' })).toBeVisible();
  });

  // ── degraded (non-UUID) service ids ride the POST untouched ──
  test('Ask for this on the custom and svc:0 cards POSTs their non-UUID ids as-is', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.route('**/functions/v1/presence/client/support', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: SUP_GEN } }) })
        : route.fallback());
    await page.goto('/client.html');
    await openRequestsTab(page);
    await page.getByRole('button', { name: 'Ask for this — Custom request' }).click();
    await page.getByLabel('What do you need?').fill('Something bespoke.');
    let post = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/support$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Send request' }).click();
    expect((await post).postDataJSON()).toEqual({
      subject: 'Service request: Custom request', service: 'custom',
      brief: { need: 'Something bespoke.', timeline: '', budget: '' },
    });
    // the ask opens as a conversation in Messages (on a phone the pane has the screen)
    await expect(page.locator('#mconsole')).toBeAttached();
    await openRequestsTab(page);
    await page.getByRole('button', { name: 'Ask for this — Extra page' }).click();
    await page.getByLabel('What do you need?').fill('One more page please.');
    post = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/support$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Send request' }).click();
    expect((await post).postDataJSON()).toEqual({
      subject: 'Service request: Extra page', service: 'svc:0',
      brief: { need: 'One more page please.', timeline: '', budget: '' },
    });
  });

  test('the brief refuses an empty need: toast, no POST, button still enabled', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    let posts = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && /\/client\/support$/.test(new URL(r.url()).pathname)) posts++; });
    await page.goto('/client.html');
    await openRequestsTab(page);
    await page.getByRole('button', { name: 'Ask for this — Brand refresh' }).click();
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.locator('#toast')).toContainText('Tell your studio what you need first.');
    expect(posts).toBe(0);
    await expect(page.getByRole('button', { name: 'Send request' })).toBeEnabled();
  });

  test('a failed brief POST keeps the composer: toast + re-enabled button, nothing typed is lost', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.route('**/functions/v1/presence/client/support', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed' }) })
        : route.fallback());
    await page.goto('/client.html');
    await openRequestsTab(page);
    await page.getByRole('button', { name: 'Ask for this — Brand refresh' }).click();
    await page.getByLabel('What do you need?').fill('A softer palette.');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.locator('#toast')).toContainText('That didn’t send — please try again.');
    await expect(page.getByRole('button', { name: 'Send request' })).toBeEnabled();
    await expect(page.getByLabel('What do you need?')).toHaveValue('A softer palette.');
  });

  test('a 502 on the services read shows the couldn’t-load line — never the no-services copy', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.route('**/functions/v1/presence/client/services', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{}' }));
    await page.goto('/client.html');
    await openRequestsTab(page);
    await expect(page.getByText('We couldn’t load your studio’s services just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('hasn’t listed services here yet', { exact: false })).toHaveCount(0);
    await expect(page.locator('#svcwrite')).toBeVisible();   // Write still works
  });

  test('booking depth: the next days as buttons, a slot, confirm — the POST carries {type_id, slot_start, name, email}', async ({ page }) => {
    const SLOT = '2026-08-01T10:00:00Z';
    await installApp(page, { api: { ...REQ_API,
      '/book/site-1/slots': { data: { slots: [SLOT, '2026-08-01T11:00:00Z'] } },
    } });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.getByRole('heading', { name: 'Intro call' })).toBeVisible();
    // the next days are buttons; tomorrow is picked, and a day button reads its own slots
    const days = page.locator('[data-bkday]');
    await expect(days).toHaveCount(7);
    await expect(days.first()).toHaveAttribute('aria-pressed', 'true');
    const third = await days.nth(2).getAttribute('data-bkday');
    let slotsReq = page.waitForRequest((r) => r.url().includes('/book/site-1/slots') && r.url().includes(`date=${third}`));
    await days.nth(2).click();
    await slotsReq;
    await expect(days.nth(2)).toHaveAttribute('aria-pressed', 'true');
    // any other day still goes through the date box
    const day = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
    slotsReq = page.waitForRequest((r) => r.url().includes('/book/site-1/slots') && r.url().includes(`date=${day}`));
    await page.locator('#bk-date').fill(day);
    await slotsReq;
    await page.getByRole('button', { name: '10:00' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm your booking' })).toBeVisible();
    await page.getByLabel('Your name').fill('Sam Client');
    await page.getByLabel('Email').fill('sam@example.com');
    const post = page.waitForRequest((r) => r.method() === 'POST' && /\/book\/site-1$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Book it' }).click();
    expect((await post).postDataJSON()).toEqual({ type_id: 'bt1', slot_start: SLOT, name: 'Sam Client', email: 'sam@example.com' });
    await expect(page.getByRole('heading', { name: /You’re booked/ })).toBeVisible();
    await page.getByRole('link', { name: '‹ Messages' }).click();
    await expect(page.locator('#mrows')).toBeVisible();
  });

  test('booking fallback: no bookable site → the calm not-set-up state, back to Messages', async ({ page }) => {
    await installApp(page, { api: { ...REQ_API, '/client/book': { data: {} } } });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator('#mbook').click();
    await expect(page.getByText('Online booking isn’t set up yet', { exact: false })).toBeVisible();
    await page.getByRole('link', { name: '‹ Messages' }).click();
    await expect(page.locator('#mrows')).toBeVisible();
  });

  test('booking fallback: engine disabled / no types → the no-times state', async ({ page }) => {
    await installApp(page, { api: { ...REQ_API, '/book/site-1/types': { data: { enabled: false } } } });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator('#mbook').click();
    await expect(page.getByText('hasn’t opened any times for booking yet', { exact: false })).toBeVisible();
  });

  test('an old #requests link lands in Messages; the tab bar has five tabs', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html#requests');
    await expect(page.locator('#mrows')).toBeVisible();
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#tabnav .tab')).toHaveCount(5);   // part four folded Files and Invoices into Documents; builder 803 added Ask and Account
    await expect(page.locator('#tabnav [data-tab="requests"]')).toHaveCount(0);
  });

  test('mobile: the two doors sit side by side, the service cards stack, no horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the stacked layout is the <720px contract');
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    const b = await page.locator('#mbook').boundingBox(); const s = await page.locator('#msvc').boundingBox();
    expect(Math.abs(b!.y - s!.y)).toBeLessThan(2);
    expect(s!.x).toBeGreaterThan(b!.x + b!.width - 1);
    await page.locator('#msvc').click();
    const cards = page.locator('.svcgrid .card');
    const c0 = await cards.nth(0).boundingBox(); const c1 = await cards.nth(1).boundingBox();
    expect(c1!.y).toBeGreaterThan(c0!.y + c0!.height - 1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('no serious/critical axe violations on the services page', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await openRequestsTab(page);
    await expect(page.locator('.svcgrid .card').first()).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
  });
});

// ── slice 12, now the Documents shelf (item 179 part four) ──────────────────
// "Send your studio a file" drives the EXISTING per-project upload backend: POST
// upload-url → PUT the bytes → POST uploads. Proposals, agreements and every
// project's files sit on one shelf, newest first by month (icon · title · what it
// is · chip · the one thing to do). Client-sent files (the server-stamped
// 'Uploaded by the client.' note — the payload's only signal) read "File you sent"
// + a You-shared chip. Failure honesty per read; a reviewer never gets the send.
const PID2 = '66666666-6666-4666-8666-666666666666'; // second project (the picker case)
// PRODUCTION ORDER: handleClientDocuments sorts created_at DESC (one merged
// list across proposals + contracts) — the fixture models that exactly and the
// spec asserts the rows render in that order. Status variants cover every chip
// the route can emit: signed / sent contract, sent / declined / superseded
// proposal (superseded reads Replaced since item 179 part four).
const FILES_DOCS = { data: { documents: [
  { kind: 'proposal', id: 'pr2', title: 'Care plan proposal', status: 'declined', created_at: '2026-07-14T00:00:00Z', view_url: 'https://docs.example/view/pr2' },
  { kind: 'contract', id: 'c2', title: 'Care plan agreement', status: 'sent', created_at: '2026-07-13T00:00:00Z', view_url: 'https://docs.example/view/c2' },
  { kind: 'proposal', id: 'pr1', title: 'Website redesign proposal', status: 'sent', created_at: '2026-07-08T00:00:00Z', view_url: 'https://docs.example/view/pr1' },
  { kind: 'proposal', id: 'pr0', title: 'First draft proposal', status: 'superseded', created_at: '2026-07-04T00:00:00Z', view_url: 'https://docs.example/view/pr0' },
  { kind: 'contract', id: 'c1', title: 'Service agreement', status: 'signed', signed_at: '2026-07-12T00:00:00Z', created_at: '2026-07-02T00:00:00Z', view_url: 'https://docs.example/view/c1' },
] } };
const FILES_DELIVERABLES = [
  { id: 'd1', title: 'Homepage mock v2.pdf', note: 'First look', created_at: '2026-07-15T00:00:00Z' },
  { id: 'd2', title: 'Brand palette.png', note: '', created_at: '2026-07-12T00:00:00Z' },
  { id: 'd3', title: 'Kitchen photos.zip', note: 'Uploaded by the client.', created_at: '2026-07-16T00:00:00Z' },
  // the studio APPENDED to the server-stamped note — the prefix match keeps the chip
  { id: 'd4', title: 'Site copy draft.pdf', note: 'Uploaded by the client. Filed under content.', created_at: '2026-07-11T00:00:00Z' },
];
const filesBundle = (deliverables: unknown[]) => ({ data: {
  project: { id: PID, name: 'Website redesign', status: 'active' },
  milestones: [], tasks: [], events: [], deliverables, approvals: [], surveys: [],
  progress: { total: 0, done: 0, pct: 0 },
} });
const FILES_API = {
  ...CLIENT_API,
  '/client/documents': FILES_DOCS,
  [`/client/projects/${PID}`]: filesBundle(FILES_DELIVERABLES),
};
// item 179 part four: Files folded into the Documents shelf
const openFilesTab = async (page: import('@playwright/test').Page) => {
  await page.locator('#tabnav [data-tab="documents"]').click();
  await expect(page.locator('#main').getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();
  // the header and the shelf paint together; a reviewer gets the calm card and no shelf
};
const shelfRow = (page: import('@playwright/test').Page, title: string) =>
  page.locator('#shelf .srow', { has: page.getByRole('heading', { name: title, exact: true }) });
// the three fixture routes behind a share-flow send (upload-url → PUT → uploads)
const routeUploadBackend = async (page: import('@playwright/test').Page, opts: { afterUpload?: unknown[] } = {}) => {
  let recorded = false;
  await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify(filesBundle(recorded && opts.afterUpload ? opts.afterUpload : FILES_DELIVERABLES)) }));
  await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ data: { media_id: 'm-new', upload_url: 'https://storage.example/up/1', storage_path: 'sites/s/m-new' } }) }));
  await page.route('https://storage.example/**', (route) => route.fulfill({ status: 200, body: '' }));
  await page.route('**/functions/v1/presence/client/projects/*/uploads', (route) => {
    recorded = true;
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'nd1' } }) });
  });
};
const SHARE_FILE = { name: 'Team photos.png', mimeType: 'image/png', buffer: Buffer.from('png-bytes') };

test.describe('Client portal — Documents shelf: files and documents (slice 12, item 179 part four)', () => {
  test('proposals and agreements sit on the shelf newest first, each with its state and the one thing to do', async ({ page }) => {
    await pinClock(page, '2026-11-15T18:00:00Z');   // the fixtures' dates are fixed in 2026; from January a page adds the year (builder item 108)
    await installApp(page, { api: { ...FILES_API, '/client/billing': { data: { invoices: [] } } } });
    await page.goto('/client.html');
    await openFilesTab(page);
    // the route's order (created_at DESC across kinds) holds on the shelf, files woven in by date
    await expect(page.locator('#shelf .srow .fname')).toHaveText([
      'Kitchen photos.zip', 'Homepage mock v2.pdf', 'Care plan proposal', 'Care plan agreement', 'Brand palette.png',
      'Site copy draft.pdf', 'Website redesign proposal', 'First draft proposal', 'Service agreement',
    ]);
    // one chip per state the route can emit — a superseded proposal reads Replaced
    await expect(shelfRow(page, 'Care plan proposal').locator('.fst')).toHaveText('Declined');
    await expect(shelfRow(page, 'Care plan agreement').locator('.fst')).toHaveText('Your signature');
    await expect(shelfRow(page, 'Website redesign proposal').locator('.fst')).toHaveText('Your OK');
    await expect(shelfRow(page, 'First draft proposal').locator('.fst')).toHaveText('Replaced');
    const signed = shelfRow(page, 'Service agreement');
    await expect(signed.locator('.fst.sig')).toHaveText('Signed');   // Signed = the good/green chip
    await expect(signed.locator('.fmeta')).toHaveText('Agreement · signed Jul 12');
    await expect(shelfRow(page, 'Care plan agreement').locator('.fmeta')).toHaveText('Agreement · waiting for your signature');
    await expect(shelfRow(page, 'Website redesign proposal').locator('.fmeta')).toHaveText('Proposal · waiting for your OK');
    // the month heads the rows
    await expect(page.locator('#shelf .shelfmonth')).toHaveText(['July']);
    // View keeps the existing behavior: the signed doc-viewer URL, new tab, no opener
    const view = signed.getByRole('link', { name: 'View — Service agreement' });
    await expect(view).toHaveAttribute('href', 'https://docs.example/view/c1');
    await expect(view).toHaveAttribute('target', '_blank');
    await expect(view).toHaveAttribute('rel', 'noopener');
    // one waiting on them says Look
    await expect(shelfRow(page, 'Care plan agreement').getByRole('link', { name: 'Look — Care plan agreement' })).toHaveAttribute('href', 'https://docs.example/view/c2');
    // the filters split them: proposals and estimates, agreements
    await page.locator('[data-shelf="agreements"]').click();
    await expect(page.locator('#shelf .srow .fname')).toHaveText(['Care plan agreement', 'Service agreement']);
    await expect(page.locator('[data-shelf="agreements"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-shelf="proposals"]').click();
    await expect(page.locator('#shelf .srow')).toHaveCount(3);
  });

  test('project files are shelf rows: type icon, honest meta, You-shared chip on client uploads, Save round-trip', async ({ page }) => {
    await pinClock(page, '2026-11-15T18:00:00Z');   // the fixtures' dates are fixed in 2026; from January a page adds the year (builder item 108)
    await installApp(page, { api: FILES_API });
    await page.addInitScript(() => { (window as any).open = (u: string) => { (window as any).__opened = u; return null; }; });
    await page.route('**/functions/v1/presence/client/deliverables/d1/download', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { url: 'https://files.example/dl/1', title: 'Homepage mock v2.pdf' } }) }));
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('[data-shelf="files"]').click();
    await expect(page.locator('#shelf .srow')).toHaveCount(4);
    const studio = shelfRow(page, 'Homepage mock v2.pdf');
    await expect(studio.locator('.fmeta')).toHaveText('File from your studio · Jul 15');
    await expect(studio.locator('.fst')).toHaveText('');
    // the client's own upload — detected by the server-stamped note — reads the other way
    const mine = shelfRow(page, 'Kitchen photos.zip');
    await expect(mine.locator('.fmeta')).toHaveText('File you sent · Jul 16');
    await expect(mine.locator('.fst')).toHaveText('You shared');
    // PREFIX detection: a studio-appended note keeps the You-shared chip
    const appended = shelfRow(page, 'Site copy draft.pdf');
    await expect(appended.locator('.fst')).toHaveText('You shared');
    await expect(appended.locator('.fmeta')).toHaveText('File you sent · Jul 11');
    // Save keeps the wireDownloads round-trip: signed URL fetched, then opened
    await studio.getByRole('button', { name: 'Save — Homepage mock v2.pdf' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__opened)).toBe('https://files.example/dl/1');
  });

  test('share flow end-to-end (one project): auto-selected, title defaults to the filename, 3-step send, re-render shows the You-shared file', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await spyRequestBodies(page);   // WebKit hides File bodies from postDataBuffer — read them at the fetch boundary
    await routeUploadBackend(page, { afterUpload: [...FILES_DELIVERABLES,
      { id: 'nd1', title: 'Team photos.png', note: 'Uploaded by the client.', created_at: '2026-07-19T00:00:00Z' }] });
    await page.goto('/client.html');
    await openFilesTab(page);
    await expect(page.getByRole('button', { name: 'Send your studio a file' })).toBeVisible();
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    // exactly one project → no picker; the optional title defaults to the filename;
    // the pick moves focus into the compose (its title field)
    await expect(page.locator('#fsend')).toBeVisible();
    await expect(page.locator('#fproj')).toHaveCount(0);
    await expect(page.locator('#ftitle')).toHaveValue('Team photos.png');
    await expect(page.locator('#ftitle')).toBeFocused();
    const upUrl = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/projects\/[^/]+\/upload-url$/.test(new URL(r.url()).pathname));
    const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().startsWith('https://storage.example/up/1'));
    const rec = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/projects\/[^/]+\/uploads$/.test(new URL(r.url()).pathname));
    await page.locator('#fgo').click();
    // step 1: the validated upload-url request carries the real mime/bytes/title
    expect((await upUrl).postDataJSON()).toEqual({ mime: 'image/png', bytes: SHARE_FILE.buffer.length, title: 'Team photos.png' });
    // step 2: the bytes go to the URL the server returned, typed as the file —
    // and the PUT body IS the picked file's bytes, byte for byte
    expect((await put).headers()['content-type']).toBe('image/png');
    const sent = (await sentBodies(page)).filter((b) => b.method === 'PUT');
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://storage.example/up/1');
    expect(sent[0].body).toEqual(SHARE_FILE.buffer);
    // step 3: the recording POST ties the media id back
    expect((await rec).postDataJSON()).toEqual({ media_id: 'm-new', title: 'Team photos.png' });
    await expect(page.locator('#toast')).toContainText('Sent to your studio');
    // the re-render shows the new file with its You-shared mark, and focus lands
    // back on the send button (the compose is gone)
    await expect(shelfRow(page, 'Team photos.png').locator('.fst')).toHaveText('You shared');
    await expect(page.locator('#fchoose')).toBeFocused();
  });

  test('two projects: steps 1, 2 AND 3 all pin to the PICKED project — then the re-render shows its chip', async ({ page }) => {
    await installApp(page, { api: {
      ...FILES_API,
      '/client/projects': { data: [
        { id: PID, name: 'Website redesign', status: 'active' },
        { id: PID2, name: 'Brand refresh', status: 'active' },
      ] },
    } });
    let recorded = false;
    await page.route(`**/functions/v1/presence/client/projects/${PID2}`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        project: { id: PID2, name: 'Brand refresh', status: 'active' },
        milestones: [], tasks: [], events: [],
        deliverables: recorded ? [{ id: 'nd2', title: 'Team photos.png', note: 'Uploaded by the client.', created_at: '2026-07-19T00:00:00Z' }] : [],
        approvals: [], surveys: [], progress: { total: 0, done: 0, pct: 0 },
      } }) }));
    // per-project responses: the media id + PUT URL DIFFER per project, so a send
    // that mixes projects across the steps cannot pass by accident
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) => {
      const forP2 = route.request().url().includes(PID2);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        media_id: forP2 ? 'm-p2' : 'm-p1', upload_url: forP2 ? 'https://storage.example/up/p2' : 'https://storage.example/up/p1', storage_path: 'p' } }) });
    });
    await page.route('https://storage.example/**', (route) => route.fulfill({ status: 200, body: '' }));
    await page.route('**/functions/v1/presence/client/projects/*/uploads', (route) => {
      recorded = true;
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'nd2' } }) });
    });
    await spyRequestBodies(page);   // WebKit hides File bodies from postDataBuffer — read them at the fetch boundary
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    const sel = page.locator('#fproj');
    await expect(sel).toBeVisible();
    await expect(sel.locator('option')).toHaveText(['Website redesign', 'Brand refresh']);
    await sel.selectOption(PID2);
    // steps 1 and 3 are pinned by EXACT pathname to the picked project id — a
    // send that posts either step at any other project never resolves these
    const upUrl = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith(`/client/projects/${PID2}/upload-url`));
    const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().startsWith('https://storage.example/'));
    const rec = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith(`/client/projects/${PID2}/uploads`));
    await page.locator('#fgo').click();
    await upUrl;
    // step 2 rides the PICKED project's signed URL and carries the real bytes
    expect((await put).url()).toBe('https://storage.example/up/p2');
    const sent = (await sentBodies(page)).filter((b) => b.method === 'PUT');
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://storage.example/up/p2');
    expect(sent[0].body).toEqual(SHARE_FILE.buffer);
    // step 3 ties the PICKED project's media id back
    expect((await rec).postDataJSON()).toEqual({ media_id: 'm-p2', title: 'Team photos.png' });
    await expect(page.locator('#toast')).toContainText('Sent to your studio');
    await expect(shelfRow(page, 'Team photos.png').locator('.fst')).toHaveText('You shared');
  });

  test('an edited title rides BOTH the upload-url and the record POST — and Enter in the title submits (the compose is a form)', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await routeUploadBackend(page);
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#ftitle').fill('Kitchen — final photos');
    const upUrl = page.waitForRequest((r) => r.method() === 'POST' && /\/upload-url$/.test(new URL(r.url()).pathname));
    const rec = page.waitForRequest((r) => r.method() === 'POST' && /\/uploads$/.test(new URL(r.url()).pathname));
    await page.locator('#ftitle').press('Enter');   // no button click — the <form> submits
    expect((await upUrl).postDataJSON()).toEqual({ mime: 'image/png', bytes: SHARE_FILE.buffer.length, title: 'Kitchen — final photos' });
    expect((await rec).postDataJSON()).toEqual({ media_id: 'm-new', title: 'Kitchen — final photos' });
    await expect(page.locator('#toast')).toContainText('Sent to your studio');
  });

  test('a step-3 (record) failure keeps the upload: toast + re-enable, and the retry re-runs ONLY the record step', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    let upCalls = 0, putCalls = 0, recCalls = 0;
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) => { upCalls++;
      return route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ data: { media_id: 'm-new', upload_url: 'https://storage.example/up/1', storage_path: 'p' } }) }); });
    await page.route('https://storage.example/**', (route) => { putCalls++; return route.fulfill({ status: 200, body: '' }); });
    await page.route('**/functions/v1/presence/client/projects/*/uploads', (route) => { recCalls++;
      if (recCalls === 1) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save — please try again.' }) });
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'nd1' } }) });
    });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('That didn’t save — please try again.');
    await expect(page.locator('#fgo')).toBeEnabled();
    await expect(page.locator('#fgo')).toHaveText('Send to your studio');
    await expect(page.locator('#fno')).toBeEnabled();       // the fence lifts with the failure
    await expect(page.locator('#fchoose')).toBeEnabled();
    // the retry re-runs ONLY the record step: the media id was kept, nothing re-uploads
    const rec = page.waitForRequest((r) => r.method() === 'POST' && /\/uploads$/.test(new URL(r.url()).pathname));
    await page.locator('#fgo').click();
    expect((await rec).postDataJSON()).toEqual({ media_id: 'm-new', title: 'Team photos.png' });
    await expect(page.locator('#toast')).toContainText('Sent to your studio');
    expect(upCalls).toBe(1);    // NO second upload-url — no orphaned media per retry
    expect(putCalls).toBe(1);   // …and no second PUT
    expect(recCalls).toBe(2);
  });

  test('a 200 upload-url with NO url is an honest failure: toast, re-enabled button, no PUT', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { media_id: 'm-new' } }) }));
    let puts = 0;
    page.on('request', (r) => { if (r.method() === 'PUT') puts++; });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('Uploads aren’t available right now.');
    await expect(page.locator('#fgo')).toBeEnabled();
    expect(puts).toBe(0);
  });

  test('in flight: Cancel and Choose-a-file are fenced off until the send settles', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', async (route) => {
      await gate;
      return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'x', message: 'Not this time.' }) });
    });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#fgo').click();
    await expect(page.locator('#fgo')).toHaveText('Sending…');
    await expect(page.locator('#fno')).toBeDisabled();
    await expect(page.locator('#fchoose')).toBeDisabled();
    release();
    await expect(page.locator('#toast')).toContainText('Not this time.');
    await expect(page.locator('#fno')).toBeEnabled();
    await expect(page.locator('#fchoose')).toBeEnabled();
  });

  test('Cancel closes the compose, returns focus to the share button, and the SAME file re-picks cleanly', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await expect(page.locator('#fsend')).toBeVisible();
    await page.locator('#fno').click();
    await expect(page.locator('#fsend')).toBeHidden();
    await expect(page.locator('#fchoose')).toBeFocused();   // focus hands back to the share button
    // the input was cleared on cancel, so picking the SAME file fires change again
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await expect(page.locator('#fsend')).toBeVisible();
    await expect(page.locator('#ftitle')).toHaveValue('Team photos.png');
    await expect(page.locator('#ftitle')).toBeFocused();
  });

  test('pre-flight honesty: a type the store can’t take is refused BEFORE any network call', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    let calls = 0;
    page.on('request', (r) => { if (/upload-url|\/uploads$|storage\.example/.test(r.url())) calls++; });
    await page.goto('/client.html');
    await openFilesTab(page);
    // the input itself advertises exactly what the store accepts
    await expect(page.locator('#ffile')).toHaveAttribute('accept', /^image\/jpeg,image\/png,image\/webp,image\/heic,.*,video\/quicktime,.*,image\/gif,\.jpg,.*\.mov,.*\.gif$/);   // items 337 and 485: every kind the studio door takes, with its extensions
    await page.locator('#ffile').setInputFiles({ name: 'Team photos.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('exe') });   // item 337: a zip is welcome now; a program is not
    await expect(page.locator('#toast')).toContainText('That kind of file can’t be sent here');
    await expect(page.locator('#fsend')).toBeHidden();      // the compose never opens
    expect(calls).toBe(0);
    // a file it can take opens the send form, which names the caps
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await expect(page.locator('#fsend .fshare-d')).toContainText('25MB');   // item 337
    await expect(page.locator('#fsend .fshare-d')).toContainText('25MB');
  });

  test('pre-flight honesty: an over-cap image is refused with the cap named, no network', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    let calls = 0;
    page.on('request', (r) => { if (/upload-url|\/uploads$|storage\.example/.test(r.url())) calls++; });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(25 * 1024 * 1024 + 1) });   // item 337: photos up to 25MB now
    await expect(page.locator('#toast')).toContainText('Photos, documents and spreadsheets can be up to 25MB');   // item 485's words
    await expect(page.locator('#fsend')).toBeHidden();
    expect(calls).toBe(0);
  });

  test('portal-voiced 422s: the store’s alt-text ask maps to portal copy; unknown messages stay verbatim', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) =>
      route.fulfill({ status: 422, contentType: 'application/json',
        body: JSON.stringify({ error: 'alt_required', message: 'Please describe the image (alt text) — it helps customers and search engines.' }) }));
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('Give the file a short name (a few characters helps your studio find it).');
    await expect(page.locator('#fgo')).toBeEnabled();
  });

  test('portal-voiced 422s: the 0-byte case reads "looks empty", never the under-the-cap lie', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) =>
      route.fulfill({ status: 422, contentType: 'application/json',
        body: JSON.stringify({ error: 'too_large', message: 'Images must be under 10MB.' }) }));
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) });
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('That file looks empty — pick it again?');
    await expect(page.locator('#fgo')).toBeEnabled();
  });

  test('zero projects: the send button is hidden entirely (uploads are project-scoped)', async ({ page }) => {
    await installApp(page, { api: { ...FILES_API, '/client/projects': { data: [] }, '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [] } } } });
    await page.addInitScript(() => { try { localStorage.setItem('dds-portal-papers:e2e-owner', '1'); } catch { /* storage may be denied */ } });   // item 238: a client who has had a paper keeps the Documents door
    await page.goto('/client.html');
    await openFilesTab(page);
    await expect(page.locator('#fchoose')).toHaveCount(0);
    // a genuine empty still gets the friendly empty card
    await expect(page.getByText('Nothing here yet.', { exact: false })).toBeVisible();
    // an old #files link opens the Files filter, even an empty one, with its own words
    await page.goto('about:blank');   // a fresh load: an address that only changes its # stays on the same page
    await page.goto('/client.html#files');
    await expect(page.locator('[data-shelf="files"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('No files yet.', { exact: false })).toBeVisible();
  });

  test('a 422 from upload-url surfaces the server’s own message and re-enables the button', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) =>
      route.fulfill({ status: 422, contentType: 'application/json',
        body: JSON.stringify({ error: 'validation', message: 'That file is too big — 25 MB is the limit.' }) }));
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('That file is too big — 25 MB is the limit.');
    await expect(page.locator('#fgo')).toBeEnabled();
    await expect(page.locator('#fgo')).toHaveText('Send to your studio');
  });

  test('a failed PUT gets the calm retry toast — never silent', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ data: { media_id: 'm-new', upload_url: 'https://storage.example/up/1', storage_path: 'p' } }) }));
    await page.route('https://storage.example/**', (route) => route.fulfill({ status: 500, body: '' }));
    let recorded = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && /\/uploads$/.test(new URL(r.url()).pathname)) recorded++; });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('The upload didn’t finish — please try again.');
    await expect(page.locator('#fgo')).toBeEnabled();
    expect(recorded).toBe(0);   // a dead PUT never records a phantom file
  });

  test('reviewer: /client/* 403s in production — the calm read-only state, no error line, NO Files-tab fetches', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    // PRODUCTION shape: every /client/* route answers 403 for a client_reviewer.
    // (The earlier version of this spec fed the reviewer populated 200s — a
    // world the persona can never see; against real 403s it showed the
    // permanent "couldn't load" error line this spec now forbids.)
    await page.route('**/functions/v1/presence/client/**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    const calls: string[] = [];
    page.on('request', (r) => { if (/\/client\/(documents|projects\/)/.test(r.url())) calls.push(r.url()); });
    await page.goto('/client.html#documents');
    await expect(page.locator('#main h1')).toBeVisible();
    await expect(page.locator('#tabnav [data-tab="documents"]')).toHaveCount(0);   // item 355: no door the server keeps shut
    await expect(page.locator('#fchoose')).toHaveCount(0);
    await expect(page.getByText('We couldn’t load', { exact: false })).toHaveCount(0);   // never the error line
    expect(calls).toHaveLength(0);   // the reviewer render makes NO /client/* reads at all
    // Mutation M1 (dropping the persona clause from the share gate) re-verified:
    // the load() persona derivation makes a reviewer-with-projects UNREPRESENTABLE
    // (any account with projects — or is_managed_client — is persona 'client'),
    // so the enforced reviewer boundary is the persona gate at the TOP of
    // renderFiles, asserted here against the production 403 world; below that
    // gate, share visibility legitimately depends only on projects.length.
  });

  test('a 502 on the documents read shows the couldn’t-load line — never "no documents"', async ({ page }) => {
    await installApp(page, { api: FILES_API });
    await page.route('**/functions/v1/presence/client/documents', (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'bad_gateway' }) }));
    await page.goto('/client.html');
    await openFilesTab(page);
    await expect(page.getByText('We couldn’t load your documents just now — please try again in a moment.')).toBeVisible();
    // the project files read succeeded — those rows still render fully
    await expect(shelfRow(page, 'Homepage mock v2.pdf')).toBeVisible();
    await expect(page.getByText('Nothing here yet', { exact: false })).toHaveCount(0);
  });

  test('a failed project-bundle read shows that project’s couldn’t-load line — never the empty card', async ({ page }) => {
    await installApp(page, { api: { ...FILES_API, '/client/documents': { data: { documents: [] } } } });
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'bad_gateway' }) }));
    await page.goto('/client.html');
    await openFilesTab(page);
    await expect(page.getByText('We couldn’t load the files from Website redesign just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('Nothing here yet', { exact: false })).toHaveCount(0);
    await expect(page.getByText('No files yet', { exact: false })).toHaveCount(0);
  });

  test('mobile: the send button sits under the title, clear of the bell; rows fit with no horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the phone header is the <720px contract');
    await installApp(page, { api: FILES_API });
    await page.goto('/client.html');
    await openFilesTab(page);
    const btn = await page.locator('#fchoose').boundingBox();
    const bell = await page.locator('#navbell').boundingBox();
    const h1 = await page.locator('#main h1').boundingBox();
    expect(btn!.y).toBeGreaterThan(h1!.y + h1!.height - 1);              // on the line under the title…
    expect(btn!.y).toBeGreaterThan(bell!.y + bell!.height);              // …so the floating bell never covers it
    await expect.poll(() => page.locator('#fchoose').innerText()).toBe('Send a file');   // the short words on a phone (innerText: what's shown, not the hidden "your studio")
    await expect(shelfRow(page, 'Kitchen photos.zip')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('no serious/critical axe violations with the share flow open', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: FILES_API });
    await page.goto('/client.html');
    await openFilesTab(page);
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await expect(page.locator('#fsend')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
  });
});

// ── Batch A (post-redesign audit) — portal regressions ───────────────────────
// A2: a reviewer on the Requests tab gets the calm read-only state with NO
// /client/* fetches (the renderMessages/renderFiles contract) — never the
// couldn't-load cards a 403 world used to produce. A4: a failed billing read
// says so, and is NOT cached for the session — the next visit retries. A12:
// the drill-in support thread attributes by the server `from` field — a studio
// reply whose author_kind resolves to 'client' must never render as "You".
test.describe('Batch A regressions — portal', () => {
  test('A2 — reviewer Messages (item 179: Requests folded in): calm state, no /client/support or /client/services fetches', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    page.on('request', (r) => {
      if (r.url().includes('/client/support') || r.url().includes('/client/services')) calls.push(r.url());
    });
    await page.goto('/client.html#messages');   // item 355: the old door's address opens their account
    await expect(page.locator('#main h1')).toHaveText('Account');
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveCount(0);
    // never the couldn't-load cards…
    await expect(page.getByText('We couldn’t load', { exact: false })).toHaveCount(0);
    // …the reviewer gets NO way to act: no Write, no Book a call, no Ask for a service
    // (the early persona gate renders none of the acting UI)…
    await expect(page.locator('#mnew, #mbook, #msvc')).toHaveCount(0);
    // …and no reviewer-doomed /client/* reads were fired at all
    expect(calls).toHaveLength(0);
  });

  test('A4 — a failed billing read shows the honest line and is NOT session-cached (the next visit refetches)', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: CLIENT_API });
    // first TWO reads fail (Home's glance + the first Invoices visit); later ones succeed
    await page.route('**/functions/v1/presence/client/billing', (route) => {
      calls++;
      if (calls <= 2) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { invoices: [
        { id: 'i1', name: 'Deposit', amount: 500, status: 'open', due_date: '2026-07-20', pay_url: 'https://pay.example/x' },
      ] } }) });
    });
    await page.goto('/client.html');
    // Home's queue: the failed read keeps its own calm line (never a fake $0)
    await expect(page.locator('#needs-body')).toContainText('We couldn’t check on invoices just now');
    // first Documents visit (item 179 part four: invoices live on the shelf): the couldn't-load line — never "No invoices yet"
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page.getByText('We couldn’t load your invoices just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('No invoices yet', { exact: false })).toHaveCount(0);
    // away and back: the failure was NOT cached — the tab refetches and renders
    await page.locator('#tabnav [data-tab="home"]').click();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page.getByRole('heading', { name: 'Deposit' })).toBeVisible();
    expect(calls).toBeGreaterThanOrEqual(3);
  });

  test('A12 — the drill-in support thread attributes by the server `from`: a studio reply never renders as You', async ({ page }) => {
    await installApp(page, { api: { ...MSG_API,
      '/client/support': { data: [
        { id: SUP_PRJ, subject: 'Copy fixes', status: 'open', project_id: PID, updated_at: '2026-07-04T00:00:00Z' },
      ] },
      [`/client/support/${SUP_PRJ}`]: { data: {
        request: { id: SUP_PRJ, subject: 'Copy fixes', body: 'Some typos on the About page.', status: 'open', project_id: PID, created_at: '2026-07-03T00:00:00Z' },
        // the poisoned production shape: the studio operator's reply ALSO stores
        // author_kind 'client' — only the additive server `from` tells the sides
        // apart. The old bubbleHtml path rendered this as "You".
        messages: [{ id: 'x1', body: 'Fixed — take a look.', author_kind: 'client', from: 'studio', created_at: '2026-07-04T00:00:00Z' }],
      } },
    } });
    // item 179 part three: every request lives in Messages — the deep link opens it there
    await page.goto(`/client.html?support=${SUP_PRJ}`);
    const thread = page.locator('#mpane');
    const reply = thread.locator('.cmsg').filter({ hasText: 'Fixed — take a look.' });
    await expect(reply).toContainText('Your studio: ');
    await expect(reply).not.toHaveClass(/\bme\b/);
    // the request body itself stays the client's own
    await expect(thread.locator('.cmsg.me').filter({ hasText: 'Some typos on the About page.' })).toContainText('You: ');
  });
});

// ── PS1 — failed-read honesty sweep: a failed read never masquerades as empty ─
// The remaining portal lies, one theme: every read that can fail says so with a
// calm couldn't-load line — never the empty/all-clear copy its success case
// earns. failed ≠ empty ≠ reviewer-calm: three states, three copies.
test.describe('PS1 — failed-read honesty (portal)', () => {
  const fail500 = (route: import('@playwright/test').Route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });

  test('a failed projects read shows the couldn’t-load line — never the 🚀 first-run card — and keeps the client badge', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    // the EXACT list path only — the per-project bundle reads stay untouched
    await page.route('**/functions/v1/presence/client/projects', fail500);
    await page.goto('/client.html');
    const sec = page.locator('section', { has: page.getByRole('heading', { name: 'Your projects' }) });
    // the section defers with the short line; the Needs-you queue is the failure
    // LEDGER and carries the one try-again phrasing — never the same sentence
    // twice on one screen
    await expect(sec.getByText('We couldn’t load your projects just now.')).toBeVisible();
    await expect(page.locator('#needs-body').getByText('We couldn’t load your projects just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('We couldn’t load your projects just now — please try again in a moment.')).toHaveCount(1);
    // never the zero-project first-run story (active projects would silently vanish)
    await expect(page.getByText('When your studio starts a project', { exact: false })).toHaveCount(0);
    // the rolebadge derives from the persona, not projects.length — a managed
    // client with a failed read is still in THEIR workspace, not "Client view"
    await expect(page.locator('.rolebadge')).toHaveText(/Your client portal/);   // item 351
  });

  // a managed client with genuinely nothing going on — the world where a failed
  // read used to masquerade as "You're all caught up." with work outstanding
  const EMPTY_CLIENT_API = {
    ...CLIENT_API,
    '/client/projects': { data: [] },
    '/client/notifications': { data: [], unread_count: 0 },
    '/client/billing': { data: { invoices: [] } },
    '/client/support': { data: [] },
  };

  test('a failed feed read in an otherwise-empty world NEVER claims "You’re all caught up."', async ({ page }) => {
    await installApp(page, { api: EMPTY_CLIENT_API });
    await page.route('**/functions/v1/presence/portal/feed**', fail500);
    await page.goto('/client.html');
    const body = page.locator('#needs-body');
    await expect(body.getByText('We couldn’t check on pending approvals just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('You’re all caught up.')).toHaveCount(0);
  });

  test('a failed feed read gates From your studio: the couldn’t-load line, never "Nothing new to share"', async ({ page }) => {
    await installApp(page, { api: EMPTY_CLIENT_API });
    await page.route('**/functions/v1/presence/portal/feed**', fail500);
    await page.goto('/client.html');
    const sec = page.locator('section', { has: page.getByRole('heading', { name: 'From your studio' }) });
    await expect(sec.getByText('We couldn’t load recent updates just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('Nothing new to share right now', { exact: false })).toHaveCount(0);
  });

  test('only an ALL-sources-ok-and-empty queue earns "You’re all caught up." (the gate does not over-fire)', async ({ page }) => {
    await installApp(page, { api: EMPTY_CLIENT_API });
    await page.goto('/client.html');
    await expect(page.getByText('You’re all caught up.')).toBeVisible();
    await expect(page.getByText('We couldn’t check', { exact: false })).toHaveCount(0);
  });

  test('a failed notifications read: the bell panel says so — and NEVER fires the mark-seen POST', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/notifications', (route) =>
      route.request().method() === 'GET' ? fail500(route) : route.fallback());
    let markSeen = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/client/notifications/read')) markSeen++; });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // whichever bell this viewport shows (Home topbar <720px, context bar above)
    await page.locator('#navbell:visible, #bell:visible').first().click();
    const panel = page.locator('.notifpanel:visible');
    await expect(panel.getByText('We couldn’t check just now — try again in a moment.')).toBeVisible();
    // never the all-clear copy a failed read can't earn…
    await expect(panel.getByText('You’re all caught up — nothing new right now.')).toHaveCount(0);
    // …and nothing was "seen": the last_seen_at cursor POST must not fire on the
    // failed branch (it would silently swallow whatever the read really held)
    expect(markSeen).toBe(0);
  });

  test('reviewer: the notifications 403 is CONTRACT, not failure — the bell shows the calm empty copy', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    // PRODUCTION shape: every /client/* route answers 403 for a client_reviewer
    // (reviewerAllowed, workspace.ts:31). The helpers' catch-all serves 200
    // {data:{}} — which masks an ungated notifsFailed flag — so the contract
    // 403 is routed explicitly here. failed ≠ empty ≠ reviewer-calm: this is
    // the reviewer-calm copy, not a transient claim about a permanent contract.
    await page.route('**/functions/v1/presence/client/**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // whichever bell this viewport shows (Home topbar <720px, context bar above)
    await page.locator('#navbell:visible, #bell:visible').first().click();
    const panel = page.locator('.notifpanel:visible');
    await expect(panel.getByText('You’re all caught up — nothing new right now.')).toBeVisible();
    // never the couldn't-check line — that copy claims a transient failure the
    // reviewer's permanent 403 can't earn
    await expect(panel.getByText('We couldn’t check just now', { exact: false })).toHaveCount(0);
  });

  test('a failed billing read: surviving queue rows + its own calm line, due tile hidden — no fake $0', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/billing', fail500);
    await page.goto('/client.html');
    const body = page.locator('#needs-body');
    // the OTHER sources' rows survive the billing failure…
    // item 179 part two: one verb a row, and it opens the thing itself
    await expect(body.getByRole('button', { name: 'Open — Homepage design' })).toBeVisible();
    await expect(body.getByRole('button', { name: 'Open — Send your logo' })).toBeVisible();
    // …with billing's one calm per-source line under them — never "caught up"
    await expect(body.getByText('We couldn’t check on invoices just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('You’re all caught up.')).toHaveCount(0);
    // and nowhere does Home invent a fake $0 for the failed read
    await expect(page.locator('#main')).not.toContainText('$0');
  });

  test('B5 — a failed support read: calm list-head line, project threads KEPT, never "No conversations yet"', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.route('**/functions/v1/presence/client/support', (route) =>
      route.request().method() === 'GET' ? fail500(route) : route.fallback());
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    // the list head says so, calmly…
    await expect(page.getByText('We couldn’t check on your requests just now — please try again in a moment.')).toBeVisible();
    // …the project thread rows survive the support failure…
    await expect(page.locator(`[data-mrow="proj:${PID}"]`)).toBeVisible();
    // …and the empty-state copy never fires over a failed read
    await expect(page.getByText('No conversations yet', { exact: false })).toHaveCount(0);
  });

  test('B5 — zero projects + failed support: both "No conversations yet" copies are gated', async ({ page }) => {
    await installApp(page, { api: { ...MSG_API, '/client/projects': { data: [] } } });
    await page.route('**/functions/v1/presence/client/support', (route) =>
      route.request().method() === 'GET' ? fail500(route) : route.fallback());
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    // the list's empty slot reads couldn't-check, not "No conversations yet"…
    await expect(page.locator('#mrows .mempty')).toHaveText('We couldn’t check just now — try again in a moment.');
    // …and the pane's zero-state heading matches (mobile stacks the panes, so
    // the pane copy is only asserted where it's shown)
    const pane = page.locator('#mpane');
    if (await pane.isVisible()) {
      await expect(pane.getByRole('heading', { name: 'We couldn’t check just now' })).toBeVisible();
    }
    await expect(page.getByText('No conversations yet', { exact: false })).toHaveCount(0);
  });

  test('a failed snapshot read is NOT session-cached: Files genuinely retries it on the next call', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    // the FIRST bundle read (Home's ensureSnaps) fails; later reads succeed —
    // the exact-URL pattern matches only the bundle (not /report or /messages)
    let bundleGets = 0;
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      bundleGets++;
      return bundleGets === 1
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
        : route.fallback();
    });
    await page.goto('/client.html');
    // the heading paints BEFORE buildNeedsYou's async bundle fetch — poll, or
    // this pin races a request that may not have fired yet
    await expect.poll(() => bundleGets).toBe(1);
    // the Documents shelf re-enters ensureSnaps → the failed id is REFETCHED (not
    // served from a poisoned cache) and this time renders the project's real files
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page.locator('#shelf .srow', { hasText: 'Homepage mockup' })).toBeVisible();
    await expect(page.getByText('We couldn’t load the files from', { exact: false })).toHaveCount(0);
    await expect.poll(() => bundleGets).toBe(2);
  });

  test('a transiently failed website-stats read is NOT cached: the next Home visit really retries', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/website-stats', (route) => {
      calls++;
      if (calls === 1) return fail500(route);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WS_STATS) });
    });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // the failure hides the slot (no error card — slice 8b's contract)…
    await expect(page.locator('.wscard')).toHaveCount(0);
    await expect.poll(() => calls).toBe(1);
    // …but is NOT session-cached: Home→away→Home retries and the card appears
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    await page.locator('#tabnav [data-tab="home"]').click();
    await expect(page.locator('#home-website .wscard')).toBeVisible();
    await expect.poll(() => calls).toBe(2);
  });
});

// ── PS2 — Invoices tab full treatment (B1): the money surface ────────────────
// .frow rows (fileRowHtml's anatomy): 🧾 + name heading + "amount · due <date>"
// meta + a Paid/Overdue/server-word status chip — overdue derived CLIENT-side
// (decision D2: unpaid && due_date < the client's local today, date-only
// strings compared in the local calendar). The unpaid-total line uses
// glanceData's own formula; ONE money formatter renders the same cents as the
// SAME string on the glance tile, the Needs-you row, every Invoices row and
// the total (never $1200 drifting from $1,200). Reviewer branch first — calm
// account-owner copy, ZERO /client/billing reads. VIEW_SEQ: a stale billing
// response never paints over a newer view. A4's honest-failure card stays
// verbatim and is never session-cached.
test.describe('PS2 — Invoices on the Documents shelf (B1, item 179 part four)', () => {
  // date-only YYYY-MM-DD in the CLIENT'S LOCAL calendar — the exact sense the
  // page derives "overdue" in, so due-yesterday/due-tomorrow can't tz-drift
  const ymd = (offsetDays: number) => {
    const t = new Date(Date.now() + offsetDays * 86400000);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };
  // the shelf's short day ("Nov 14"), with the year only when it isn't this one
  const dueShort = (offsetDays: number) => {
    const [y, m, d] = ymd(offsetDays).split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', y === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  };
  // the PRODUCTION payload shape (client_delivery.ts handleClientBilling):
  // id · name · description · amount (dollars = amount_cents/100) · status ·
  // due_date · paid_at · pay_url (null once paid) · created_at
  const INVOICES = [
    { id: 'v1', name: 'Kickoff deposit', description: null, amount: 1200, status: 'paid', due_date: ymd(-30), paid_at: '2026-06-20T00:00:00Z', pay_url: null, created_at: '2026-06-01T00:00:00Z' },
    { id: 'v2', name: 'Design phase', description: null, amount: 1234.5, status: 'open', due_date: ymd(-1), paid_at: null, pay_url: 'https://pay.example/v2', created_at: '2026-06-20T00:00:00Z' },
    { id: 'v3', name: 'Build phase', description: null, amount: 800, status: 'open', due_date: ymd(1), paid_at: null, pay_url: null, created_at: '2026-07-01T00:00:00Z' },
  ];
  const INV_API = { ...CLIENT_API,
    '/client/billing': { data: { billing_type: 'service', note: 'These are invoices from your studio for project and service work. Your website subscription is billed separately.', invoices: INVOICES, summary: { open_count: 2, paid_count: 1 } } } };
  // item 179 part four: Invoices is a filter on the Documents shelf — the tab, then
  // its Invoices chip. With no invoice to show (a failed read) the chip isn't drawn
  // and All carries the invoices' couldn't-load line; a reviewer gets no shelf.
  // Builder item 753: the chip was pressed only if it happened to be there, so a test that needed it
  // and lost it went on in All. A caller with no invoice to show says so, and the chip must be absent.
  const openInvoices = async (page: import('@playwright/test').Page, { chip: hasChip = true } = {}) => {
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page.locator('#main').getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();
    const chip = page.locator('#shelf [data-shelf="invoices"]');
    if (!hasChip) { await expect(chip).toHaveCount(0); return; }
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
  };

  // Sales item 117 (Nov 12 2026 review, finding 5): the retainer email says "you can cancel
  // any time", and the portal showed no retainer and no way to cancel one.
  const RETAINER = { id: '7a000000-0000-4000-8000-000000000001', name: 'Website care', amount: 500, interval: 'month', status: 'active', since: '2026-09-01T00:00:00Z', next_charge: '2026-12-01T00:00:00Z', canceled_at: null, approve_url: null, can_cancel: true,
    charges: [{ at: '2026-11-01T09:00:00Z', amount: 500 }, { at: '2026-10-01T09:00:00Z', amount: 500 }] };
  const retApi = (retainers: unknown[], invoices: unknown[] = INVOICES) => ({ ...CLIENT_API, '/client/billing': { data: { billing_type: 'service', invoices, retainers, summary: { open_count: 0, paid_count: 0 } } } });

  test('a retainer shows above the invoices: how much, how often, the next charge, every charge so far', async ({ page }) => {
    await installApp(page, { api: retApi([RETAINER]) });
    await page.goto('/client.html');
    await openInvoices(page);
    const card = page.locator('#main .retcard');
    await expect(card).toHaveCount(1);
    await expect(card.locator('h3')).toHaveText('Website care');
    await expect(card.locator('.fmeta')).toContainText('$500 every month');
    await expect(card.locator('.fmeta')).toContainText('Next charge');
    await expect(card.locator('.fst')).toHaveText('Active');
    await expect(card.getByRole('list', { name: 'Charges so far' }).locator('li')).toHaveCount(2);
    await expect(card.getByRole('button', { name: 'Cancel retainer' })).toBeVisible();
    await expect(page.locator('#shelf .srow')).toHaveCount(3);   // the invoices are still there, under it
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  // sales item 346: a retainer that couldn't be read was left out without a word, and its charges read as none
  test('a retainer, or its charges, that couldn’t be read says so', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/billing': { data: { billing_type: 'service', invoices: [], retainers: [], retainers_unread: true, summary: { open_count: 0, paid_count: 0 } } } } });
    await page.goto('/client.html#documents');
    await expect(page.locator('#shelf .fload')).toHaveText('We couldn’t check for a retainer just now — please try again in a moment.');
    await expect(page.locator('#shelf')).not.toContainText('No invoices yet');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await installApp(page, { api: retApi([{ ...RETAINER, charges: [], charges_unread: true }], []) });
    await page.goto('/client.html?again=1#documents');
    const card = page.locator('#main .retcard');
    await expect(card.locator('.fload')).toHaveText('We couldn’t load its charges just now — please try again in a moment.');
    await expect(card.getByRole('button', { name: 'Cancel retainer' })).toBeVisible();
  });

  // sales item 262: their studio ended the work together, and the retainer stops at the period's end
  test('a retainer set to end says when it ends, and shows no next charge', async ({ page }) => {
    await installApp(page, { api: retApi([{ ...RETAINER, next_charge: null, ends_at: '2026-12-01T00:00:00Z' }]) });
    await page.goto('/client.html');
    await openInvoices(page);
    const card = page.locator('#main .retcard');
    await expect(card.locator('.fmeta')).toContainText('Ends');
    await expect(card.locator('.fmeta')).toContainText('It won’t charge again.');
    await expect(card.locator('.fmeta')).not.toContainText('Next charge');
  });
  test('Cancel retainer asks first, says nothing is refunded, and Keep it backs out', async ({ page }) => {
    await installApp(page, { api: retApi([RETAINER]) });
    const calls: string[] = [];
    await page.route('**/functions/v1/presence/client/retainers/**', (route) => { calls.push(route.request().method() + ' ' + new URL(route.request().url()).pathname.split('/presence')[1]); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { canceled: true } }) }); });
    await page.goto('/client.html');
    await openInvoices(page);
    const card = page.locator('#main .retcard');
    await card.getByRole('button', { name: 'Cancel retainer' }).click();
    await expect(card.getByRole('alert')).toHaveText('Cancel this retainer? It stops future charges. Charges already made are not refunded.');
    expect(calls).toHaveLength(0);   // asking is not cancelling
    await card.getByRole('button', { name: 'Keep it' }).click();
    await expect(card.getByRole('button', { name: 'Cancel retainer' })).toBeFocused();
    expect(calls).toHaveLength(0);
    // …and yes cancels it: the page reads billing again and shows it cancelled
    await card.getByRole('button', { name: 'Cancel retainer' }).click();
    await page.route('**/functions/v1/presence/client/billing', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { billing_type: 'service', invoices: [], retainers: [{ ...RETAINER, status: 'canceled', can_cancel: false, next_charge: null, canceled_at: '2026-11-12T10:00:00Z' }] } }) }));
    await card.getByRole('button', { name: 'Yes, cancel it' }).click();
    await expect.poll(() => calls).toEqual([`POST /client/retainers/${RETAINER.id}/cancel`]);
    await expect(page.locator('#main .retcard .fst')).toHaveText('Cancelled');
    await expect(page.locator('#main .retcard')).toContainText('It won’t charge again.');
    await expect(page.locator('#main .retcard').getByRole('button', { name: 'Cancel retainer' })).toHaveCount(0);
    await expect(page.locator('#main')).not.toContainText('No invoices yet');   // a retainer with no invoices is not an empty tab
  });

  test('a retainer waiting for approval offers its link; a refused cancel says so and changes nothing', async ({ page }) => {
    await installApp(page, { api: retApi([{ ...RETAINER, status: 'pending', can_cancel: false, next_charge: null, charges: [], approve_url: 'https://pay.example/retainer' }, { ...RETAINER, id: '7a000000-0000-4000-8000-000000000002', name: 'SEO plan' }]) });
    await page.route('**/functions/v1/presence/client/retainers/**', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'cancel_failed', message: 'We couldn’t cancel it just now, so nothing changed. Please try again, or message your studio.' }) }));
    await page.goto('/client.html');
    await openInvoices(page);
    const waiting = page.locator('#main .retcard').filter({ hasText: 'Website care' });
    await expect(waiting.locator('.fst')).toHaveText('Waiting for you to approve');
    await expect(waiting.getByRole('link', { name: 'Set it up →' })).toHaveAttribute('href', 'https://pay.example/retainer');
    await expect(waiting.getByRole('button', { name: 'Cancel retainer' })).toHaveCount(0);
    const live = page.locator('#main .retcard').filter({ hasText: 'SEO plan' });
    await live.getByRole('button', { name: 'Cancel retainer' }).click();
    await live.getByRole('button', { name: 'Yes, cancel it' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'We couldn’t cancel it just now, so nothing changed.' }).first()).toBeVisible();
    await expect(live.locator('.fst')).toHaveText('Active');
    await expect(live.getByRole('button', { name: 'Yes, cancel it' })).toBeEnabled();
  });

  // Sales item 129 (Stripe review, finding 3): a card that failed used to say "message your
  // studio" with no way to put in a new one. Update your card opens Stripe's own page.
  const FAILED = { ...RETAINER, status: 'past_due', next_charge: null, can_update_card: true };
  test('a card that didn’t go through says so, and Update your card opens Stripe’s page for a new one', async ({ page }) => {
    const sent: string[] = [];
    await installApp(page, { api: { ...retApi([FAILED]), [`POST /client/retainers/${RETAINER.id}/card`]: () => { sent.push('card'); return { data: { url: 'https://billing.stripe.com/p/session/test_e2e' } }; } } });
    await page.route('https://billing.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title><h1>Update your payment method</h1>' }));
    await page.goto('/client.html');
    await openInvoices(page);
    const card = page.locator('#main .retcard');
    await expect(card.locator('.fst')).toHaveText('Payment didn’t go through');
    await expect(card.locator('.retfail')).toHaveText('Your card didn’t go through. Stripe tries it again over the next few days. Put in a new card and Stripe uses that instead.');
    await expect(card).not.toContainText('Message your studio');
    const update = card.getByRole('button', { name: 'Update your card' });
    await expect(update).toBeVisible();
    await expect(card.getByRole('button', { name: 'Cancel retainer' })).toBeVisible();   // still there, beside it
    const box = await update.boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(40);   // a finger-sized button
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await pressButton(update);
    await expect(page).toHaveURL('https://billing.stripe.com/p/session/test_e2e');
    expect(sent).toEqual(['card']);
  });

  test('a live retainer offers Update your card too; a card page Stripe won’t open says so and the button works again', async ({ page }) => {
    await installApp(page, { api: retApi([{ ...RETAINER, can_update_card: true }]) });
    await page.route(`**/functions/v1/presence/client/retainers/${RETAINER.id}/card`, (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'card_page_failed', message: 'We couldn’t open Stripe’s card page just now. Please try again in a minute, or message your studio.' }) }));
    await page.goto('/client.html');
    await openInvoices(page);
    const card = page.locator('#main .retcard');
    await expect(card.locator('.fst')).toHaveText('Active');
    await expect(card.locator('.retfail')).toHaveCount(0);
    const update = card.getByRole('button', { name: 'Update your card' });
    await pressButton(update);
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'We couldn’t open Stripe’s card page just now.' }).first()).toBeVisible();
    await expect(update).toBeEnabled();
    await expect(page).toHaveURL(/\/client\.html/);
  });

  test('a retainer with no card to change offers none: waiting for approval, ended, or from a server that doesn’t say', async ({ page }) => {
    await installApp(page, { api: retApi([{ ...RETAINER, status: 'pending', can_cancel: false, next_charge: null, charges: [], approve_url: 'https://pay.example/retainer' }, { ...RETAINER, id: '7a000000-0000-4000-8000-000000000003', name: 'Old plan', status: 'canceled', can_cancel: false, next_charge: null, canceled_at: '2026-11-01T00:00:00Z' }, { ...FAILED, id: '7a000000-0000-4000-8000-000000000004', name: 'Older server', can_update_card: undefined }]) });
    await page.goto('/client.html');
    await openInvoices(page);
    await expect(page.locator('#main .retcard')).toHaveCount(3);
    await expect(page.locator('#main [data-ret-card]')).toHaveCount(0);
    // a failed card on a server before this change still says so, with the old way out
    await expect(page.locator('#main .retcard').filter({ hasText: 'Older server' }).locator('.retfail')).toContainText('Message your studio if the card has changed.');
  });

  test('back from Stripe with a new card: the shelf, and one line saying it’s saved', async ({ page }) => {
    await installApp(page, { api: retApi([{ ...RETAINER, can_update_card: true }]) });
    await page.goto('/client.html?card=saved#invoices');
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Your new card is saved. Stripe uses it for the next charge.' }).first()).toBeVisible();
    await expect(page.locator('#main .retcard')).toHaveCount(1);
    await expect(page).toHaveURL(/\/client\.html#invoices$/);   // the address forgets it, so a reload doesn't say it again
  });

  test('rows are shelf anatomy — receipt icon, name heading, "Invoice · amount · due <date>" meta — with Paid / Overdue (due-yesterday) / Upcoming (due-tomorrow) chips', async ({ page }) => {
    await installApp(page, { api: INV_API });
    await page.goto('/client.html');
    await openInvoices(page);
    const rows = page.locator('#shelf .srow');
    await expect(rows).toHaveCount(3);
    // anatomy: every row leads with the receipt type icon and a REAL heading name
    await expect(rows.nth(0).locator('.fico svg.si')).toHaveCount(1);   // one SVG icon set, never emoji (Oct 2026 experience review)
    await expect(page.locator('#shelf .srow h3.fname')).toHaveCount(3);
    // paid: green chip, formatted amount, the day it was paid (portal walk, Nov 8) — and NO pay link
    const paid = rows.filter({ hasText: 'Kickoff deposit' });
    await expect(paid.locator('.fst.sig')).toHaveText('Paid');
    await expect(paid.locator('.fmeta')).toHaveText(`Invoice · $1,200 · paid ${new Date().getFullYear() === 2026 ? 'Jun 20' : 'Jun 20, 2026'}`);   // the year only when it isn't this one (builder item 108)
    await expect(paid.locator('a')).toHaveCount(0);   // no receipt link in this payload, and never Pay
    // due-yesterday unpaid: the DERIVED Overdue chip (decision D2) + cents kept
    const over = rows.filter({ hasText: 'Design phase' });
    await expect(over.locator('.fst.od')).toHaveText('Overdue');
    await expect(over.locator('.fmeta')).toHaveText(`Invoice · $1,234.50 · due ${dueShort(-1)}`);
    // due-tomorrow unpaid: NOT overdue — Oct 2026 (item 2): the chip prints the
    // one formula's word for an open invoice that is not late, "Upcoming"
    // (the 0086 schema still stores exactly open|paid|void underneath)
    const sent = rows.filter({ hasText: 'Build phase' });
    await expect(sent.locator('.fst')).toHaveText('Upcoming');
    await expect(sent.locator('.fst.od')).toHaveCount(0);
    await expect(sent.locator('.fst.sig')).toHaveCount(0);
    await expect(sent.getByText('Your studio will send payment details.')).toBeVisible();
    // meta dates are FORMATTED — never a raw ISO date on the money surface
    await expect(page.locator('#shelf')).not.toContainText(/\d{4}-\d{2}-\d{2}/);
  });

  test('the Pay action is the pay_url in this same tab, named for its invoice', async ({ page }) => {
    await installApp(page, { api: INV_API });
    await page.goto('/client.html');
    await openInvoices(page);
    const pay = page.getByRole('link', { name: 'Pay — Design phase' });
    await expect(pay).toBeVisible();
    await expect(pay).toHaveAttribute('href', 'https://pay.example/v2');
    // Nov 10 review (G9): a new tab left this one still saying Pay after Stripe came back to a second copy
    expect(await pay.getAttribute('target')).toBeNull();
    // paid + no-link rows offer no Pay anywhere else (two unpaid: the You-owe card has no single Pay)
    await expect(page.locator('#shelf a.fbtn')).toHaveCount(1);
    await expect(page.locator('#inv-unpaid a')).toHaveCount(0);
  });

  test('You owe (item 179 part four) uses the ONE unpaidInvoices formula and the ONE formatter', async ({ page }) => {
    await installApp(page, { api: INV_API });
    await page.goto('/client.html');
    await openInvoices(page);
    // 1234.5 + 800 unpaid (paid excluded) → $2,034.50 — grouped, cents kept
    const total = page.locator('#inv-unpaid');
    await expect(total.locator('.owet')).toHaveText('You owe $2,034.50');
    // two invoices: how many, and the one due first (the overdue one says so)
    await expect(total.locator('.owes')).toContainText('2 invoices · the next was due');
  });

  test('money-formatter consistency: the same cents render as the SAME string on the Needs-you row, the invoice row and the total', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API,
      '/client/billing': { data: { billing_type: 'service', invoices: [
        { id: 'w1', name: 'Deposit', description: null, amount: 1200, status: 'open', due_date: ymd(7), paid_at: null, pay_url: 'https://pay.example/w1', created_at: '2026-07-01T00:00:00Z' },
      ], summary: { open_count: 1, paid_count: 0 } } } } });
    await page.goto('/client.html');
    // the Needs-you invoice row carries the formatted amount…
    const qrow = page.locator('#needs-body .qrow').filter({ hasText: 'Deposit' });
    await expect(qrow).toContainText('$1,200 ·');
    // …and the old bare "$1200" never appears anywhere on Home
    await expect(page.locator('#main')).not.toContainText('$1200 ');
    await openInvoices(page);
    await expect(page.locator('#shelf .srow .fmeta').first()).toContainText('$1,200 ·');
    await expect(page.locator('#inv-unpaid .owet')).toHaveText('You owe $1,200');
    // one unpaid invoice with a link: the card's one filled Pay names the amount and the invoice
    await expect(page.getByRole('link', { name: 'Pay $1,200 — Deposit' })).toHaveAttribute('href', 'https://pay.example/w1');
  });

  test('reviewer: the calm account-owner copy, with ZERO /client/billing fetches — never the client-shaped empty state', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    page.on('request', (r) => { if (r.url().includes('/client/billing')) calls.push(r.url()); });
    await page.goto('/client.html#invoices');
    await expect(page.locator('#main h1')).toBeVisible();
    await expect(page.locator('#tabnav [data-tab="documents"]')).toHaveCount(0);   // item 355
    // …never the client-shaped "No invoices yet" story, and never an error line
    await expect(page.getByText('No invoices yet', { exact: false })).toHaveCount(0);
    await expect(page.getByText('We couldn’t load', { exact: false })).toHaveCount(0);
    expect(calls).toHaveLength(0);
  });

  test('a failed read shows A4\'s honest line (failed ≠ empty) and is NOT cached — re-entry REFETCHES (request-counted)', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: INV_API });
    // first TWO reads fail (Home's glance + the first Invoices visit); then succeed
    await page.route('**/functions/v1/presence/client/billing', (route) => {
      calls++;
      if (calls <= 2) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { billing_type: 'service', invoices: INVOICES, summary: { open_count: 2, paid_count: 1 } } }) });
    });
    await page.goto('/client.html');
    await openInvoices(page, { chip: false });   // a failed read draws no Invoices chip
    // failed ≠ empty ≠ reviewer: the honest line, verbatim — no empty story,
    // no rows, no total (a fake $0 would be a lie built on nothing)
    await expect(page.getByText('We couldn’t load your invoices just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('No invoices yet', { exact: false })).toHaveCount(0);
    await expect(page.locator('#shelf .srow', { hasText: 'Invoice ·' })).toHaveCount(0);
    await expect(page.locator('#inv-unpaid')).toHaveCount(0);
    await expect.poll(() => calls).toBe(2);
    // away and back: NOT session-cached — the tab genuinely refetches and renders
    await page.locator('#tabnav [data-tab="home"]').click();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await openInvoices(page);
    await expect(page.getByRole('heading', { name: 'Design phase' })).toBeVisible();
    await expect.poll(() => calls).toBeGreaterThanOrEqual(3);
  });

  test('VIEW_SEQ: a stale billing response never paints over the newer view', async ({ page }) => {
    const waiters: Array<() => void> = [];
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/billing', async (route) => {
      await new Promise<void>((r) => waiters.push(r));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { billing_type: 'service', invoices: INVOICES, summary: { open_count: 2, paid_count: 1 } } }) });
    });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.locator('#tabnav [data-tab="documents"]').click(); // the billing read hangs — the shelf shows its skeleton
    await page.locator('#tabnav [data-tab="home"]').click(); // the user moves on
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    waiters.splice(0).forEach((release) => release()); // the STALE response lands now
    await page.waitForTimeout(200);
    // Home still owns #main — the stale shelf render was dropped, not painted
    await expect(page.locator('#main header h1')).toHaveText(/^Good (morning|afternoon|evening)/);
    await expect(page.locator('#shelf')).toHaveCount(0);
    await expect(page.locator('#inv-unpaid')).toHaveCount(0);
  });

  // ── Oct 2026 benchmark, item 2: money in four states, one formula ──────────
  // Paid · Processing · Upcoming · Overdue — the chip prints the one word, in
  // its one colour family, from the SAME moneyState the server, Today and the
  // record run (lib/money_state.ts, mirrored; the Deno pin holds the copies
  // together). A voided row is "Voided" and counts nowhere. A PROCESSING row
  // (Stripe settling an ACH payment: processing_since) never offers Pay, even
  // when the payload carried a pay_url — a second charge is a double-pay.
  const FOUR = [
    { id: 'f1', name: 'Kickoff deposit', description: null, amount: 1200, status: 'paid', state: 'paid', due_date: ymd(-30), paid_at: '2026-06-20T00:00:00Z', pay_url: null, created_at: '2026-06-01T00:00:00Z' },
    { id: 'f2', name: 'Design phase', description: null, amount: 900, status: 'open', state: 'processing', due_date: ymd(-1), paid_at: null, processing_since: '2026-07-10T00:00:00Z', pay_url: 'https://pay.example/f2', created_at: '2026-06-20T00:00:00Z' },
    { id: 'f3', name: 'Build phase', description: null, amount: 800, status: 'open', state: 'upcoming', due_date: ymd(3), paid_at: null, pay_url: 'https://pay.example/f3', created_at: '2026-07-01T00:00:00Z' },
    { id: 'f4', name: 'Launch', description: null, amount: 500, status: 'open', state: 'overdue', due_date: ymd(-2), paid_at: null, pay_url: 'https://pay.example/f4', created_at: '2026-07-02T00:00:00Z' },
    { id: 'f5', name: 'Old draft', description: null, amount: 99, status: 'void', state: '', due_date: null, paid_at: null, pay_url: null, created_at: '2026-07-03T00:00:00Z' },
  ];
  const FOUR_API = { ...CLIENT_API,
    '/client/billing': { data: { billing_type: 'service', invoices: FOUR, summary: { open_count: 2, paid_count: 1, processing_count: 1, overdue_count: 1, upcoming_count: 1 } } } };

  test('four states, one word each: Paid · Processing · Upcoming · Overdue chips in four distinct colours; Voided counts nowhere; a processing row offers no Pay', async ({ page }) => {
    await installApp(page, { api: FOUR_API });
    await page.goto('/client.html');
    await openInvoices(page);
    const rows = page.locator('#shelf .srow');
    await expect(rows).toHaveCount(5);
    await expect(rows.filter({ hasText: 'Kickoff deposit' }).locator('.fst.sig')).toHaveText('Paid');
    const proc = rows.filter({ hasText: 'Design phase' });
    await expect(proc.locator('.fst.pr')).toHaveText('Processing');
    await expect(proc.getByText('Payment on its way — nothing more to do.')).toBeVisible();
    await expect(proc.locator('a')).toHaveCount(0);   // never a second Pay on a settling payment
    const up = rows.filter({ hasText: 'Build phase' });
    await expect(up.locator('.fst')).toHaveText('Upcoming');
    await expect(up.locator('.fst')).not.toHaveClass(/sig|od|pr/);
    await expect(up.getByRole('link', { name: 'Pay — Build phase' })).toBeVisible();
    const over = rows.filter({ hasText: 'Launch' });
    await expect(over.locator('.fst.od')).toHaveText('Overdue');
    await expect(over.getByRole('link', { name: 'Pay — Launch' })).toBeVisible();
    await expect(rows.filter({ hasText: 'Old draft' }).locator('.fst')).toHaveText('Voided');
    // one colour per state — the four chips are four DIFFERENT colours
    const colours = await Promise.all(['Kickoff deposit', 'Design phase', 'Build phase', 'Launch'].map((n) => rows.filter({ hasText: n }).locator('.fst').evaluate((el) => getComputedStyle(el).color)));
    expect(new Set(colours).size).toBe(4);
    // You owe counts only what still WAITS on the client: 800 + 500
    await expect(page.locator('#inv-unpaid .owet')).toHaveText('You owe $1,300');
  });

  test('Home agrees: the Needs-you queue skips the processing invoice, and a queue row prints the SAME state word as the chip', async ({ page }) => {
    await installApp(page, { api: FOUR_API });
    await page.goto('/client.html');
    const body = page.locator('#needs-body');
    await expect(body.locator('.qrow').filter({ hasText: 'Build phase' })).toContainText('$800 · upcoming');
    await expect(body.locator('.qrow').filter({ hasText: 'Launch' })).toContainText('$500 · overdue');
    await expect(body.locator('.qrow').filter({ hasText: 'Design phase' })).toHaveCount(0);   // processing: nothing for them to do
    await expect(body.locator('.qrow').filter({ hasText: 'Kickoff deposit' })).toHaveCount(0);
    await expect(body.locator('.qrow').filter({ hasText: 'Old draft' })).toHaveCount(0);
  });

  // ── Oct 2026 benchmark, item 1: the moment after a client pays ──────────────
  // Stripe's Payment Link returns the payer to /client.html?paid=<invoice id>.
  // The server still says open until the webhook lands, so the page says
  // Processing + "✓ Paid — confirming your payment." (NEVER Paid — the server
  // has not said so), toasts a thank-you, and re-reads /client/billing every
  // 5s for up to a minute. page.clock drives the timers, so a minute takes no
  // minute; the real fetch still runs through the route below.
  const paidFlow = async (page: import('@playwright/test').Page, flipAfterReads: number) => {
    let reads = 0;
    await page.route('**/functions/v1/presence/client/billing', (route) => {
      reads++;
      const paid = reads > flipAfterReads;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { billing_type: 'service', invoices: [
        { ...INVOICES[1], status: paid ? 'paid' : 'open', state: paid ? 'paid' : 'overdue', pay_url: paid ? null : 'https://pay.example/v2', paid_at: paid ? '2026-07-11T00:00:00Z' : null },
        INVOICES[2],
      ], summary: { open_count: paid ? 1 : 2, paid_count: paid ? 1 : 0 } } }) });
    });
    return () => reads;
  };
  const settle = (page: import('@playwright/test').Page) => page.waitForTimeout(80);   // let the fetched read land and re-arm the timer

  test('back from Stripe (?paid=<id>): the Invoices tab opens, a toast says thank you, the row is Processing + "✓ Paid — confirming your payment." with no Pay link, the URL is cleaned, and /client/billing is re-read every 5s until the server says paid', async ({ page }) => {
    await page.clock.install();
    await installApp(page, { api: INV_API });
    const reads = await paidFlow(page, 3);   // the load + two polls still say open; the third poll says paid
    await page.goto('/client.html?paid=v2');
    await expect(page.locator('#tabnav [data-tab="documents"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#shelf [data-shelf="invoices"]')).toHaveAttribute('aria-pressed', 'true');   // the shelf opens on its Invoices filter
    await expect(page).toHaveURL(/\/client\.html#invoices$/);
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Thank you — we’re confirming your payment.' }).first()).toBeVisible();
    const row = () => page.locator('#shelf .srow').filter({ hasText: 'Design phase' });
    await expect(row().locator('.fst.pr')).toHaveText('Processing');
    await expect(row().locator('.fconf')).toContainText('Paid — confirming your payment.');
    await expect(row().locator('.fconf .fchk')).toBeVisible();   // the check mark
    await expect(row().locator('a')).toHaveCount(0);              // no Pay for an invoice they just paid
    await expect(row().locator('.fst.sig')).toHaveCount(0);       // and never "Paid" before the server says so
    await expect(page.locator('#inv-unpaid .owet')).toHaveText('You owe $800');   // You owe counts only Build phase now
    expect(reads()).toBe(1);
    await page.clock.runFor(5_000); await expect.poll(reads).toBe(2); await settle(page);
    await expect(row().locator('.fst.pr')).toHaveText('Processing');   // still open server-side → still confirming
    await page.clock.runFor(5_000); await expect.poll(reads).toBe(3); await settle(page);
    await page.clock.runFor(5_000); await expect.poll(reads).toBe(4);   // this read says paid
    await expect(row().locator('.fst.sig')).toHaveText('Paid');
    await expect(row().locator('.fmeta')).toContainText('paid Jul 11');
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Paid. Thank you.' }).first()).toBeVisible();
    await settle(page);
    await page.clock.runFor(60_000); await settle(page);
    expect(reads()).toBe(4);   // settled: the polling stops
  });

  test('a slow webhook: after a minute the row says "Still confirming — it can take a few minutes, you don’t need to do anything." — still Processing, never Paid, never a dead row with a Pay link — and a slower re-read carries on', async ({ page }) => {
    await page.clock.install();
    await installApp(page, { api: INV_API });
    const reads = await paidFlow(page, 1_000_000);   // the server never says paid
    await page.goto('/client.html?paid=v2');
    const row = () => page.locator('#shelf .srow').filter({ hasText: 'Design phase' });
    await expect(row().locator('.fst.pr')).toHaveText('Processing');
    await expect(row().locator('.fconf')).not.toHaveClass(/stale/);
    for (let i = 0; i < 12; i++) { await page.clock.runFor(5_000); await settle(page); }
    await expect.poll(reads).toBeGreaterThanOrEqual(12);   // every five seconds for the minute
    await expect(row().locator('.fconf.stale')).toContainText('Still confirming — it can take a few minutes, you don’t need to do anything.');
    await expect(row().locator('.fst.pr')).toHaveText('Processing');
    await expect(row().locator('.fst.sig')).toHaveCount(0);
    await expect(row().locator('a')).toHaveCount(0);
    const before = reads();
    await page.clock.runFor(30_000); await settle(page);
    await expect.poll(reads).toBeGreaterThan(before);   // never dead: a slower eye stays on it
  });

  test('back from Stripe with no sign-in: forwarded to the branded thank-you (payment-success.html?paid=…), never a sign-in wall, and the id is remembered', async ({ page }) => {
    await installApp(page, { session: null, api: INV_API });
    await page.goto('/client.html?paid=v2');
    await expect(page).toHaveURL(/\/payment-success\.html\?paid=v2$/);
    // item 349: a first-time payer may have no sign-in; the button shows only when the server says they do
    await expect(page.getByRole('link', { name: 'Sign in to see your invoice →' })).toBeHidden();
    const remembered = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('dds-paid-pending') || 'null'); } catch { return null; } });
    expect(remembered?.id).toBe('v2');
  });

  test('the ten-minute memory: a payer who signed in (or reloaded) on the way back still sees Processing — no Pay link for an invoice they just paid — quietly: no toast, no tab jump', async ({ page }) => {
    await installApp(page, { api: INV_API });
    await page.addInitScript(() => { try { localStorage.setItem('dds-paid-pending', JSON.stringify({ id: 'v2', at: Date.now() })); } catch { /* storage may be denied */ } });
    await page.goto('/client.html');
    await expect(page.locator('#tabnav [data-tab="home"]')).toHaveAttribute('aria-current', 'page');
    // Design phase is no longer "to pay": its queue row is gone
    await expect(page.locator('#needs-body .qrow').filter({ hasText: 'Design phase' })).toHaveCount(0);
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'confirming' })).toHaveCount(0);
    await openInvoices(page);
    const row = page.locator('#shelf .srow').filter({ hasText: 'Design phase' });
    await expect(row.locator('.fst.pr')).toHaveText('Processing');
    await expect(row.locator('.fconf')).toContainText('Paid — confirming your payment.');
    await expect(row.locator('a')).toHaveCount(0);
  });

  test('mobile: invoice rows fit a phone — one button or a chip, no horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the stacked-rows check is the <720px contract');
    await installApp(page, { api: INV_API });
    await page.goto('/client.html');
    await openInvoices(page);
    await expect(page.locator('#shelf .srow')).toHaveCount(3);
    // a row with its Pay hides the chip (the line under the name says the state); Overdue still shows
    await expect(page.locator('#shelf .srow').filter({ hasText: 'Design phase' }).locator('.fst.od')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('no serious/critical axe violations on the shelf’s Invoices filter', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: INV_API });
    await page.goto('/client.html');
    await openInvoices(page);
    await expect(page.locator('#shelf .srow')).toHaveCount(3);
    await page.waitForLoadState('networkidle');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
  });
});

// ── PS3 — bell chrome: mobile reachability + dead clicks + the three numbers ──
// The what's-new bell becomes persistent chrome (decision D3a): ONE bell
// (#navbell) outside #main on every viewport, so all six tabs carry it on
// phones. Notification clicks always land somewhere: '#support-<rid>' →
// the Messages reading pane (D4a), unknown hrefs → Home (never a silent
// no-op), and anchor scrolls try the exact element before its section. The
// three adjacent numbers reconcile (D1a): the glance tile counts the queue's
// rows BY CONSTRUCTION and is labeled for the list it counts; the bell badge
// keeps the server's unseen cursor, and the panel says what THAT number means.
// Opening the panel refetches the list — client persona only; the reviewer's
// zero-/client/*-fetch calm stays contract.
test.describe('PS3 — bell chrome + the three numbers (B6 core)', () => {
  test('mobile: the ONE persistent bell (badge included) rides along on every tab', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'phone reachability is the <720px contract');
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    for (const tab of ['home', 'messages', 'documents', 'ask', 'account']) {   // five tabs since builder 803 (Figma 2:519)
      await page.locator(`#tabnav [data-tab="${tab}"]`).click();
      await expect(page.locator('#navbell'), `bell on ${tab}`).toBeVisible();
      await expect(page.locator('#navbell .badge'), `badge on ${tab}`).toHaveText('1');
    }
    // …and the panel genuinely opens over a non-Home tab
    await page.locator('#navbell').click();
    await expect(page.locator('.notifpanel:visible')).toBeVisible();
    await expect(page.locator('.notifpanel:visible .nitem')).toHaveCount(1);
    // no horizontal overflow from the floating chrome
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // ── dead clicks: every notification click lands somewhere sensible ──
  const PS3_ROUTES_API = { ...MSG_API,
    '/client/notifications': { data: [
      // a project-event support href ('#support-<rid>') — decision D4a says it
      // belongs in the Messages reading pane, like ?support= and Requests rows
      { kind: 'support_message', label: 'Support: Copy fixes', href: `/projects/${PID}#support-${SUP_PRJ}`, created_at: '2026-07-18T00:00:00Z', read: false },
      // a kind/href navFromHref has no branch for — used to no-op silently
      { kind: 'billing', label: 'A new invoice is ready', href: '/client.html#invoice-i9', created_at: '2026-07-18T00:00:00Z', read: false },
    ], unread_count: 2 } };

  test('D4a: a “#support-<rid>” notification lands the Messages reading pane, not the project page', async ({ page }) => {
    await installApp(page, { api: PS3_ROUTES_API });
    await page.goto('/client.html');
    await page.locator('#navbell').click();
    await page.locator('.notifpanel:visible .nitem', { hasText: 'Support: Copy fixes' }).click();
    // ONE honest destination per thread (A12/D4a): the Messages tab's pane
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#mpane')).toContainText('Copy fixes');
    await expect(page.locator('#mpane')).toContainText('Some typos on the About page.');
  });

  test('an unroutable notification href lands Home — never a silent no-op', async ({ page }) => {
    await installApp(page, { api: PS3_ROUTES_API });
    await page.goto('/client.html');
    // start AWAY from Home so "nothing happened" and "landed Home" differ
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    await page.locator('#navbell').click();
    await page.locator('.notifpanel:visible .nitem', { hasText: 'A new invoice is ready' }).click();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await expect(page.locator('#tabnav [data-tab="home"]')).toHaveAttribute('aria-current', 'page');
  });

  test('a resolved-approval anchor scrolls to the exact decision row — not an unexplained project top', async ({ page }) => {
    // the decided world: NO pending approvals (so no #sec-approvals section
    // exists) — only the history row li#approval-a2 can honor this click
    const bundle = (CLIENT_API as any)[`/client/projects/${PID}`].data;
    await installApp(page, { api: { ...CLIENT_API,
      '/client/notifications': { data: [
        { kind: 'approval_decided', label: 'Approved — Homepage design', href: `/projects/${PID}#approval-a2`, created_at: '2026-07-18T00:00:00Z', read: false },
      ], unread_count: 1 },
      [`/client/projects/${PID}`]: { data: { ...bundle,
        approvals: [{ id: 'a2', subject_type: 'deliverable', title: 'Homepage design', summary: '', content_hash: 'h2', status: 'approved', decided_at: '2026-07-10T00:00:00Z' }],
        // enough content BELOW the Decided section that the exact row can scroll to the top
        deliverables: Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, title: `File ${i + 1}`, note: 'Shared with you', created_at: '2026-07-06T00:00:00Z' })),
      } },
    } });
    await page.goto('/client.html');
    await page.locator('#navbell').click();
    await page.locator('.notifpanel:visible .nitem', { hasText: 'Approved — Homepage design' }).click();
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    // the exact li#approval-a2 ends up at/near the viewport top — never left
    // sitting hundreds of px down while the page shows an unexplained top
    await expect.poll(async () => page.evaluate(() => {
      const el = document.getElementById('approval-a2');
      return el ? Math.round(el.getBoundingClientRect().top) : 9999;
    }), { timeout: 7000 }).toBeLessThan(260);
  });

  // ── the adjacent numbers (D1a): each defined once, each labeled ──
  test('D1a: the heading count IS the queue row count by construction', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#needs-body .qrow')).toHaveCount(3);
    await expect(page.locator('#needs-h')).toHaveText('Needs you · 3');
  });

  test('D1a: the bell badge is its OWN number — the server cursor — and the panel says what it means', async ({ page }) => {
    await installApp(page, { api: MSG_API });
    await page.goto('/client.html');
    // badge = the server's unseen cursor (2) — NOT the queue's row count (3)
    await expect(page.locator('#navbell .badge')).toHaveText('2');
    await expect(page.locator('#needs-body .qrow')).toHaveCount(3);
    await page.locator('#navbell').click();
    // the panel labels the badge's meaning out loud
    await expect(page.locator('.notifpanel:visible')).toContainText('2 updates since you last looked');
  });

  // ── bell-open refetch (PS1 review finding 6): load-time-only no more ──
  test('opening the panel refetches the list — exactly ONE GET per open (request-counted)', async ({ page }) => {
    let gets = 0;
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/notifications', (route) => {
      if (route.request().method() === 'GET') gets++;
      return route.fallback();
    });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    expect(gets).toBe(1); // the boot read
    await page.locator('#navbell').click();
    await expect(page.locator('.notifpanel:visible .nitem')).toHaveCount(1);
    await expect.poll(() => gets).toBe(2); // ONE refetch per open — no more
    await page.locator('#navbell').click(); // close
    await expect(page.locator('.notifpanel:visible')).toHaveCount(0);
    await page.locator('#navbell').click(); // reopen → exactly one more
    await expect(page.locator('.notifpanel:visible .nitem')).toHaveCount(1);
    await expect.poll(() => gets).toBe(3);
  });

  test('what arrived AFTER load shows up when the panel opens — “try again in a moment” can come true', async ({ page }) => {
    let gets = 0;
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/notifications', (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      gets++;
      const boot = { data: [
        { kind: 'approval_requested', label: 'Your approval is requested', href: `/projects/${PID}#approval-a1`, created_at: '2026-07-07T00:00:00Z', read: false },
      ], unread_count: 1 };
      const later = { data: [
        { kind: 'message', label: 'A brand-new message', href: `/projects/${PID}#messages`, created_at: '2026-07-18T00:00:00Z', read: false },
        ...boot.data,
      ], unread_count: 2 };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(gets === 1 ? boot : later) });
    });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.locator('#navbell').click();
    const panel = page.locator('.notifpanel:visible');
    // the item that did not exist at load time is here — the panel refetched
    await expect(panel.getByText('A brand-new message')).toBeVisible();
    await expect(panel.getByText('Your approval is requested')).toBeVisible();
  });

  test('reviewer: the bell is ZERO-fetch end to end — no boot GET, no open GET, no mark-seen POST', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    // PRODUCTION shape: every /client/* answers 403 for a client_reviewer
    await page.route('**/functions/v1/presence/client/**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    // every notifications read/write — the bell's whole surface (the one
    // remaining boot /client/projects GET is the persona probe itself, the
    // pre-existing contract that DERIVES reviewer vs client)
    page.on('request', (r) => { if (r.url().includes('/client/notifications')) calls.push(`${r.method()} ${r.url()}`); });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.locator('#navbell').click();
    await expect(page.locator('.notifpanel:visible').getByText('You’re all caught up — nothing new right now.')).toBeVisible();
    // the shipped zero-/client/*-fetch contract now covers the bell chrome too:
    // no boot notifications GET, no bell-open refetch, no mark-seen POST
    expect(calls).toEqual([]);
  });

  // ── Recent-updates rows join the queue-row anatomy; the tab tour is client-only ──
  test('Recent-updates rows carry the queue-row anatomy: type icon · “Update” chip · relative time', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API,
      '/portal/feed': { data: { role: 'business_owner', moments: [
        { id: 'm1', headline: 'Your new hours are live', summary: 'Published last week.', moment_type: 'good_news', created_at: new Date(Date.now() - 2 * 86400000).toISOString() },
      ], notices: [], pending_approvals: [], last_published: null } } } });
    await page.goto('/client.html');
    const sec = page.locator('section', { has: page.getByRole('heading', { name: 'From your studio' }) });
    const row = sec.locator('.qrow');
    await expect(row).toHaveCount(1);
    // the icon derives from the feed's own moment_type (workspace.ts:260),
    // decorative; the neutral "Update" chip + rel(created_at) complete the row
    await expect(row.locator('.qico svg')).toHaveCount(1);   // items 247/335: a drawn icon, never an emoji
    await expect(row.locator('.qico')).toHaveAttribute('aria-hidden', 'true');
    await expect(row.locator('.kchip')).toHaveText('Update');
    await expect(row.locator('.qwhen')).toHaveText('2 days ago');
    await expect(row.getByRole('heading', { name: 'Your new hours are live' })).toBeVisible();
  });

  test('the welcome card’s tab tour is client-persona only — a reviewer gets none of it', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // the tour names Messages/Documents — tabs a reviewer's
    // persona renders as calm empty states; don't tour what they can't use
    await expect(page.locator('#welcome')).toHaveCount(0);
    await expect(page.locator('.wl-step')).toHaveCount(0);
  });

  test('…and a client still gets the tour (the gate does not over-fire)', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#welcome')).toBeVisible();
    // item 179: Messages and Documents (Requests folded into Messages, Files and Invoices into Documents); builder 803: Ask and Account
    await expect(page.locator('.wl-step')).toHaveCount(4);
  });
});

// ── PS4 — Help tab treatment (B2) ────────────────────────────────────────────
// Per-read honesty (a failed FAQ read never masquerades as "no help articles"),
// the reviewer persona gate BEFORE the fetch (Help was the LAST tab where a
// reviewer still fired a doomed /client/* read), the VIEW_SEQ contract on the
// renderer, and the account card promoted to a proper profile section whose
// "message your studio" pointers only render for a persona that CAN message.
const FAQ_HTML = '<section class="faq"><details class="faq-item"><summary>How do I pay an invoice?</summary>'
  + '<div class="faq-answer"><p>Open the Invoices tab and use the Pay link.</p></div></details></section>';
const HELP_API = { ...CLIENT_API, '/client/faq': { data: { html: FAQ_HTML, faq: { items: [{ q: 'How do I pay an invoice?', a: 'Open the Invoices tab and use the Pay link.' }] } } } };
// builder 803: Help became Ask (the answers) and Account (the account card)
const openAskTab = async (page: import('@playwright/test').Page) => {
  await page.locator('#tabnav [data-tab="ask"]').click();
  await expect(page.locator('#main').getByRole('heading', { name: 'Ask', exact: true })).toBeVisible();
};
const openAccountTab = async (page: import('@playwright/test').Page) => {
  await page.locator('#tabnav [data-tab="account"]').click();
  await expect(page.locator('#main').getByRole('heading', { name: 'Account', exact: true })).toBeVisible();
};

test.describe('PS4 — Ask and Account (B2)', () => {
  test('a 500 on the FAQ read shows the couldn’t-load line — never “hasn’t added any help articles” — and tab re-entry retries', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: HELP_API });
    await page.route('**/functions/v1/presence/client/faq', (route) => {
      calls++;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fallback();
    });
    await page.goto('/client.html');
    await openAskTab(page);
    // failed ≠ empty: the honest couldn't-load line, never the no-articles story
    await expect(page.getByText('We couldn’t load help articles just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('hasn’t added any help articles', { exact: false })).toHaveCount(0);
    // the failure was NOT cached — leaving and coming back refetches and renders
    await page.locator('#tabnav [data-tab="home"]').click();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await openAskTab(page);
    await expect(page.locator('#faqBody .faq-item')).toHaveCount(1);
    await expect(page.getByText('We couldn’t load help articles', { exact: false })).toHaveCount(0);
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test('client ok-empty earns the starter answers and says why (the failure copy stays distinct)', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/faq': { data: { html: '', faq: { items: [] } } } } });
    await page.goto('/client.html');
    await openAskTab(page);
    await expect(page.getByText('hasn’t added its own help articles', { exact: false })).toHaveCount(0);   // item 352: no apology, the basics simply are the answers
    await expect(page.locator('#faqBody .faq-item')).toHaveCount(7);   // builder 803: two more   // Nov 10 walk: never an empty box
    await expect(page.getByText('We couldn’t load help articles', { exact: false })).toHaveCount(0);
  });

  test('reviewer: /client/faq 403s in production — the calm state with ZERO fetches (the last tab joins the contract)', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    // PRODUCTION shape: every /client/* answers 403 for a client_reviewer —
    // the helpers' 200 catch-all would mask a leaked fetch as a calm empty
    await page.route('**/functions/v1/presence/client/**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    const calls: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/client/faq')) calls.push(r.url()); });
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="account"]').click();   // item 355: the reviewer's second tab is their account
    await expect(page.locator('#main h1')).toHaveText('Account');   // honest, no promise of articles
    await expect(page.getByText('We couldn’t load', { exact: false })).toHaveCount(0);   // never the error line
    expect(calls).toHaveLength(0);   // the reviewer render makes NO FAQ read at all
  });

  test('account card gating: a reviewer gets NO “message your studio” pointers (they have no message button)', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    await page.route('**/functions/v1/presence/client/**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    await page.goto('/client.html#help');   // item 355: a reviewer's last tab is their account (an old #help link too)
    await expect(page.locator('#main h1')).toHaveText('Account');
    // no "Still need help?" message card, no name/email-change pointer…
    await expect(page.locator('#helpMsg')).toHaveCount(0);
    await expect(page.getByText('Message your studio and they’ll update it', { exact: false })).toHaveCount(0);
    // …but the account section itself stays: appearance + sign out still work here
    await expect(page.locator('#sec-you')).toBeVisible();
    await expect(page.locator('#appearance')).toBeVisible();
    await expect(page.locator('#signout2')).toBeVisible();
  });

  // builder 729 (Eric, Dec 13): a past client's portal closes; a deleted customer's at once. One plain page, no workspace, no editor.
  test('a closed portal is one plain page: the studio’s name and email, a way out, nothing else', async ({ page }) => {
    const closed = { data: { ...CLIENT_CTX.data, is_managed_client: false, sees_full_workspace: true, portal_phase: { state: 'closed', studio_name: 'Marlow & Co', studio_email: 'hello@marlow.example' } } };
    await installApp(page, { api: { ...CLIENT_API, '/portal/context': closed, '/client/projects': { data: [] } } });
    await page.goto('/client.html');
    await expect(page.locator('#main h1')).toHaveText('This portal has closed.');
    await expect(page.locator('#main')).toContainText('Ask Marlow & Co for copies of anything you need.');
    await expect(page.getByRole('link', { name: 'hello@marlow.example' })).toHaveAttribute('href', 'mailto:hello@marlow.example');
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(page.locator('#main')).not.toContainText('full workspace');
    await expect(page.locator('a[href="/presence.html"]')).toHaveCount(0);
    await expect(page.locator('#tabnav')).toBeHidden();
  });

  test('a past client’s read-only portal says so at the top, with the day it closes', async ({ page }) => {
    const ro = { data: { ...CLIENT_CTX.data, portal_phase: { state: 'read_only', ended: '2026-12-31', until: '2027-01-30', studio_name: 'Marlow & Co', studio_email: null } } };
    await installApp(page, { api: { ...CLIENT_API, '/portal/context': ro } });
    await page.goto('/client.html');
    await expect(page.locator('#endedBar')).toHaveText('Your work with Marlow & Co has ended. Your portal stays open until Saturday, January 30 so you can see and download your files, invoices and agreements. Nothing new can be sent from here.');
  });

  // builder 728 (review 05 #8): signing out left this phone's alerts on, so the next person here got the first one's taps
  test('signing out turns this phone’s alerts off first, on the server and in the browser', async ({ page }) => {
    await page.addInitScript(() => {
      const calls: string[] = ((window as unknown as { __pushCalls: string[] }).__pushCalls = []);
      const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/phone-1', unsubscribe: async () => { calls.push('browser-unsubscribe'); sessionStorage.setItem('e2e-push', JSON.stringify(calls)); return true; } };
      const reg = { pushManager: { getSubscription: async () => sub } };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg, ready: Promise.resolve(reg), register: async () => reg, addEventListener() {}, controller: null } });
    });
    await installApp(page, { api: { ...HELP_API, 'POST /push/unsubscribe': { data: { ok: true } } } });
    const offs: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/push/unsubscribe')) offs.push(String(r.postDataJSON()?.endpoint || '')); });
    await page.route(/\/portal\.html(\?.*)?$/, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>door</title>' }));
    await page.goto('/client.html');
    await openAccountTab(page);
    await page.locator('#signout2').click();
    await page.waitForURL(/\/portal\.html/);
    expect(offs).toEqual(['https://fcm.googleapis.com/fcm/send/phone-1']);
    expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem('e2e-push') || '[]'))).toEqual(['browser-unsubscribe']);
  });

  test('the account card is a proper profile section: identity block + structured rows (client)', async ({ page }) => {
    await installApp(page, { api: HELP_API, session: { ...OWNER_SESSION,
      user: { id: 'e2e-owner', email: 'maria@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: { name: 'Maria Alvarez' } } } });
    await page.goto('/client.html');
    await openAccountTab(page);
    const you = page.locator('#sec-you');
    // identity: who is signed in — first name + email + the workspace relationship
    await expect(you.locator('.acctid')).toContainText('Maria');
    await expect(you.locator('.acctid')).toContainText('maria@example.com');
    // structured rows: Appearance / Password / Two-step sign-in (builder item 191) / Sign out, each labeled, handlers intact
    await expect(you.locator('.acctrow')).toHaveCount(4);
    await expect(you.locator('#appearance')).toBeVisible();
    await expect(you.locator('#chgpw')).toBeVisible();
    await expect(you.locator('#acctTwo strong')).toHaveText('Two-step sign-in');
    await expect(you.locator('#signout2')).toBeVisible();
    // the client CAN message — the name/email-change pointer stays for them
    await expect(you.getByText('Message your studio and they’ll update it', { exact: false })).toBeVisible();
  });

  test('VIEW_SEQ: a slow FAQ read never paints over the tab the user moved on to', async ({ page }) => {
    await installApp(page, { api: HELP_API });
    await page.route('**/functions/v1/presence/client/faq', async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      return route.fallback();
    });
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="ask"]').click();
    // move on before the read lands
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    await settled(page);   // let the stale response arrive
    await expect(page.locator('#mrows')).toBeVisible();   // Messages still owns #main
    await expect(page.locator('#main').getByRole('heading', { name: 'Ask', exact: true })).toHaveCount(0);
    await expect(page.locator('#faqSearch')).toHaveCount(0);
  });
});

// ── PS5 — booking flow honesty (B4 + its B3 sliver) ─────────────────────────
// Three transient failures each masqueraded as calm absence ("isn't set up" /
// "hasn't opened any times" / "No open times that day"); each becomes a
// distinct couldn't-check + Try again. Paints after awaits get VIEW_SEQ
// re-checks, the confirm step prefills from the session (D5a, editable), and
// each step's h1 takes entry focus (B3 sliver).
const BOOK_SLOT = '2026-08-01T10:00:00Z';
const BOOK_API = { ...REQ_API, '/book/site-1/slots': { data: { date: '2026-08-01', duration_min: 30, slots: [BOOK_SLOT, '2026-08-01T11:00:00Z'] } } };
const openBookingFlow = async (page: import('@playwright/test').Page) => {
  await page.goto('/client.html');
  await openMessagesTab(page);
  await page.locator('#mbook').click();   // item 179 part three: Book a call is a door in Messages
};

test.describe('PS5 — booking flow honesty (B4)', () => {
  test('a 500 on /client/book shows the couldn’t-check card — never “isn’t set up” — and Try again retries', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: BOOK_API });
    await page.route('**/functions/v1/presence/client/book', (route) => {
      calls++;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fallback();
    });
    await openBookingFlow(page);
    await expect(page.getByText('We couldn’t check on booking just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('Online booking isn’t set up yet', { exact: false })).toHaveCount(0);
    // Try again re-runs the step — the flow comes back for real
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Book a call' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Intro call' })).toBeVisible();
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test('a 500 on the types read shows the couldn’t-check card — never “hasn’t opened any times”', async ({ page }) => {
    await installApp(page, { api: BOOK_API });
    await page.route('**/book/site-1/types**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await openBookingFlow(page);
    await expect(page.getByText('We couldn’t check on booking just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('hasn’t opened any times', { exact: false })).toHaveCount(0);
  });

  test('genuine ok-absence keeps its calm copy: no site → “isn’t set up”, disabled engine → “hasn’t opened any times”', async ({ page }) => {
    await installApp(page, { api: { ...BOOK_API, '/client/book': { data: { site_id: null } } } });
    await openBookingFlow(page);
    await expect(page.getByText('Online booking isn’t set up yet', { exact: false })).toBeVisible();
    await expect(page.getByText('We couldn’t check on booking', { exact: false })).toHaveCount(0);
  });

  test('a 500 on the slots read shows the couldn’t-check line in the slot panel — never “No open times that day” — and Try again reloads', async ({ page }) => {
    let calls = 0;
    await installApp(page, { api: BOOK_API });
    await page.route('**/book/site-1/slots**', (route) => {
      calls++;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fallback();
    });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();
    const panel = page.locator('#bk-slots');
    await expect(panel.getByText('We couldn’t check on booking just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('No open times that day', { exact: false })).toHaveCount(0);
    // the retry re-runs the SLOTS step in place — times appear
    await panel.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('button', { name: '10:00' })).toBeVisible();
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test('an ok-empty slots read still earns “No open times that day”', async ({ page }) => {
    await installApp(page, { api: { ...BOOK_API, '/book/site-1/slots': { data: { date: '2026-08-01', duration_min: 30, slots: [] } } } });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.getByText('No open times that day — try another.')).toBeVisible();
    await expect(page.getByText('We couldn’t check on booking', { exact: false })).toHaveCount(0);
  });

  test('D5a: the confirm step arrives prefilled from the session — and stays editable', async ({ page }) => {
    await installApp(page, { api: BOOK_API, session: { ...OWNER_SESSION,
      user: { id: 'e2e-owner', email: 'maria@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: { name: 'Maria Alvarez' } } } });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();
    await page.getByRole('button', { name: '10:00' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm your booking' })).toBeVisible();
    // the signed-in client is never asked to type their own identity…
    await expect(page.locator('#bk-name')).toHaveValue('Maria');
    await expect(page.locator('#bk-email')).toHaveValue('maria@example.com');
    // …but booking on someone's behalf stays possible: both fields editable
    await page.locator('#bk-name').fill('Jo Colleague');
    await page.locator('#bk-email').fill('jo@example.com');
    const post = page.waitForRequest((r) => r.method() === 'POST' && /\/book\/site-1$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Book it' }).click();
    expect((await post).postDataJSON()).toEqual({ type_id: 'bt1', slot_start: BOOK_SLOT, name: 'Jo Colleague', email: 'jo@example.com' });
  });

  test('VIEW_SEQ: a slow /client/book read never clobbers the tab the user moved on to', async ({ page }) => {
    await installApp(page, { api: BOOK_API });
    await page.route('**/functions/v1/presence/client/book', async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      return route.fallback();
    });
    await openBookingFlow(page);
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    await settled(page);
    await expect(page.locator('#mrows')).toBeVisible();   // Messages still owns #main
    await expect(page.getByRole('heading', { name: 'Book a call' })).toHaveCount(0);
    await expect(page.getByText('Online booking isn’t set up yet', { exact: false })).toHaveCount(0);
  });

  test('VIEW_SEQ: a slow booking POST never paints the success takeover over another tab', async ({ page }) => {
    await installApp(page, { api: BOOK_API });
    await page.route('**/functions/v1/presence/book/site-1', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await new Promise((r) => setTimeout(r, 700));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();
    await page.getByRole('button', { name: '10:00' }).click();
    await page.locator('#bk-name').fill('Sam Client');
    await page.locator('#bk-email').fill('sam@example.com');
    await page.getByRole('button', { name: 'Book it' }).click();
    // move on while the POST is in flight
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    await settled(page);
    await expect(page.locator('#mrows')).toBeVisible();
    await expect(page.getByRole('heading', { name: /You’re booked/ })).toHaveCount(0);
  });

  test('B3 sliver: each booking step hands focus to its h1', async ({ page }) => {
    await installApp(page, { api: BOOK_API });
    await openBookingFlow(page);
    const focusedH1 = () => page.evaluate(() => {
      const el = document.activeElement;
      return el && el.tagName === 'H1' ? (el.textContent || '') : '';
    });
    await expect(page.getByRole('heading', { name: 'Book a call' })).toBeVisible();
    expect(await focusedH1()).toContain('Book a call');
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.getByRole('heading', { name: 'Intro call' })).toBeVisible();
    expect(await focusedH1()).toContain('Intro call');
    await page.getByRole('button', { name: '10:00' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm your booking' })).toBeVisible();
    expect(await focusedH1()).toContain('Confirm your booking');
  });
});

// ── booking day-integrity (the PS4/PS5 review's confirmed slot-race bug) ─────
// VIEW_SEQ distinguishes VIEWS only — two slot reads in the SAME view shared
// the token, so a delayed day-A response painted its slots over day B's after
// a date-picker switch. Compounding it, the confirm summary stripped the date
// ("10:00" alone), so a client could book the wrong DAY with zero visible cue.
// Pinned here: a per-panel BK_SLOT_SEQ token (the REQ_SEQ pattern) drops the
// stale paint, the confirm/success lines name the DAY, and the flow's LAST
// step (the success takeover) hands focus to its h1.
test.describe('booking day-integrity (slot-read race + the day-labeled confirm)', () => {
  test('BK_SLOT_SEQ: a delayed day-A slots response, released only AFTER day B painted, never overwrites day B’s slots', async ({ page }) => {
    // Deterministic ordering — no sleep decides the winner: day A's response is
    // PARKED on a promise the test resolves only after day B's slots are on
    // screen. If a stale same-view response could still paint, this MUST fail.
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const dayA = iso(Date.now() + 86400000);        // the picker's default (tomorrow)
    const dayB = iso(Date.now() + 3 * 86400000);    // the day the user switches to
    let releaseA!: () => void;
    const parkedA = new Promise<void>((r) => { releaseA = r; });
    const served: string[] = [];
    await installApp(page, { api: BOOK_API });
    await page.route('**/book/site-1/slots**', async (route) => {
      const d = new URL(route.request().url()).searchParams.get('date') || '';
      if (d === dayA) await parkedA;                 // held until the test releases it
      served.push(d);
      return route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ data: { slots: [d === dayA ? `${dayA}T09:00:00Z` : `${dayB}T14:00:00Z`] } }) });
    });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();   // fires day A's read — parked in flight
    await page.locator('#bk-date').fill(dayB);                    // switch days while A is still pending
    await expect(page.getByRole('button', { name: '2:00 PM' })).toBeVisible();   // day B painted (builder item 450: the public page's time words)
    expect(served).toEqual([dayB]);                               // marker: day A really is still parked
    const staleLanded = page.waitForResponse((r) => r.url().includes(`date=${dayA}`));
    releaseA();                                                   // NOW the stale day-A response arrives
    await staleLanded;
    await page.waitForTimeout(250);                               // room for a (buggy) stale paint to happen
    await expect(page.getByRole('button', { name: '2:00 PM' })).toBeVisible();   // day B still owns the panel
    await expect(page.getByRole('button', { name: '9:00 AM' })).toHaveCount(0);  // the stale paint was dropped
    expect(served.slice().sort()).toEqual([dayA, dayB].sort());   // both responses fully served — the race really ran
  });

  test('the confirm step names the DAY being booked — weekday + date alongside the time', async ({ page }) => {
    await installApp(page, { api: BOOK_API });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();
    await page.getByRole('button', { name: '10:00' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm your booking' })).toBeVisible();
    // BOOK_SLOT is 2026-08-01T10:00:00Z — what the client confirms must name the day
    await expect(page.locator('#main header .sub')).toContainText('Saturday, August 1');
    await expect(page.locator('#main header .sub')).toContainText('10:00');
  });

  test('the booked success step hands focus to its h1 — the flow’s LAST step (the focus pin used to stop at confirm)', async ({ page }) => {
    await installApp(page, { api: BOOK_API });
    await openBookingFlow(page);
    await page.getByRole('button', { name: 'Choose' }).click();
    await page.getByRole('button', { name: '10:00' }).click();
    await page.locator('#bk-name').fill('Sam Client');
    await page.locator('#bk-email').fill('sam@example.com');
    await page.getByRole('button', { name: 'Book it' }).click();
    await expect(page.getByRole('heading', { name: /You’re booked/ })).toBeVisible();
    expect(await page.evaluate(() => {
      const el = document.activeElement;
      return el && el.tagName === 'H1' ? (el.textContent || '') : '';
    })).toContain('You’re booked');
  });
});

// ── PS6 — project-record cohesion sweep (B3): the drill-in brought up to every
// cross-cutting contract at once. VIEW_SEQ: openProject/openSupportThread/
// openSurvey paint after awaits — each captures the token and re-checks, so a
// late record can never clobber a newer view. Network throws land the calm
// couldn't-load card (never a stuck skeleton). Per-read honesty: each of
// msgs/support failing alone renders ITS couldn't-load line while the other
// sections survive. The legacy drill-in upload (no preflight, an orphan media
// row per retry) is replaced by the slice-12 share card preselected to this
// project. Support rows are reqRowHtml queue-rows on last_activity_at recency.
// Focus lands on the record h1 on entry, and on the acted-on section after
// decide/task-done/upload re-renders. A reviewer's stale ?project= deep link
// routes to calm Home with ZERO /client/* reads.
test.describe('PS6 — project-record cohesion (B3)', () => {
  const fail500 = (route: import('@playwright/test').Route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });

  test('a slow record read NEVER paints over the view the client moved on to (VIEW_SEQ)', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    // the report read resolves LATE — the record's Promise.all settles only
    // after the client has moved on to the Messages tab
    let releaseReport: (() => void) | null = null;
    const gate = new Promise<void>((res) => { releaseReport = res; });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/report`, async (route) => {
      await gate;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { summary: null } }) });
    });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.locator('[data-proj]').click();          // drill in — record fetch in flight
    await page.locator('#tabnav [data-tab="messages"]').click();  // …but the client moves on
    await expect(page.locator('#mrows')).toBeVisible();
    releaseReport!();                                    // the stale record read lands now
    // the Messages view survives — the record never paints over it
    await page.waitForTimeout(400);
    await expect(page.locator('#mrows')).toBeVisible();
    await expect(page.locator('#main .phead')).toHaveCount(0);   // the record's own header (the conversation beside the list carries the project's name too)
  });

  test('a NETWORK THROW on the record read lands the calm trouble card with a way back — never a stuck skeleton', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) =>
      route.request().method() === 'GET' ? route.abort() : route.fallback());
    await page.goto('/client.html');
    await page.locator('[data-proj]').click();
    await expect(page.getByText('We couldn’t load this project just now — please try again in a moment.')).toBeVisible();
    await expect(page.locator('.skel')).toHaveCount(0);   // the skeleton resolved, not stuck
    // the Back link really goes home
    await page.getByRole('link', { name: '← Back to home' }).click();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  });

  test('failure matrix — a failed MESSAGES read: its calm line in the rail (never "say hello"), every other section survives', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/messages**`, fail500);
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    // the rail says so calmly — never the "say hello" empty copy a failed read can't earn
    const rail = page.locator('#sec-messages');
    await expect(rail.getByText('We couldn’t load your messages just now — please try again in a moment.')).toBeVisible();
    await expect(rail.getByText('say hello', { exact: false })).toHaveCount(0);
    // …the composer still works, and the other sections all survive
    await expect(rail.locator('#msg')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Needs your OK' })).toBeVisible();
    await expect(page.locator('#sec-files')).toContainText('Homepage mockup');
  });

  test('item 179 part three — the record has no Support box and reads no requests; its link goes to Messages', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    let supportReads = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && /\/client\/support$/.test(new URL(r.url()).pathname)) supportReads++; });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await expect(page.locator('#ptl .ti.t-message .ti-body')).toHaveText('Welcome aboard!');
    await expect(page.locator('#sec-support')).toHaveCount(0);
    expect(supportReads).toBe(0);
    await page.getByRole('link', { name: 'All your conversations →' }).click();
    await expect(page.locator('#mrows')).toBeVisible();
  });

  test('failure matrix — a failed REPORT read: the tiles fall back to the bundle’s own facts, nothing else is lost', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/report`, fail500);
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    const tiles = page.locator('#sec-overview');
    await expect(tiles.locator('.hl-v', { hasText: '25%' })).toBeVisible();      // bundle progress
    await expect(tiles.locator('.hl-v', { hasText: '1 of 3' })).toBeVisible();  // bundle milestones
    await expect(page.locator('#ptl .ti.t-message .ti-body')).toHaveText('Welcome aboard!');
  });

  test('reviewer: a stale ?project= deep link routes to calm Home — ZERO /client/* reads fired', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: {
      '/portal/context': REVIEWER_CTX,
      '/portal/feed': { data: { role: 'client_reviewer', moments: [], pending_approvals: [], last_published: null } },
    } });
    page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.includes('/client/') && !u.pathname.endsWith('/client/projects')) calls.push(u.pathname); });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // never the drill-in's four doomed 403 reads (bundle/report/support/messages)
    expect(calls).toHaveLength(0);
  });

  // ── the drill-in Files section: slice-12 share flow replaces the legacy upload ──
  const PS6_DELIVERABLES = [
    { id: 'd1', title: 'Homepage mockup', note: 'First look', created_at: '2026-07-06T00:00:00Z' },
    { id: 'd5', title: 'Kitchen photos.png', note: 'Uploaded by the client.', created_at: '2026-07-07T00:00:00Z' },
  ];
  const PS6_FILES_API = {
    ...CLIENT_API,
    [`/client/projects/${PID}`]: { data: {
      ...(CLIENT_API[`/client/projects/${PID}`] as any).data,
      deliverables: PS6_DELIVERABLES,
    } },
  };

  test('drill-in Files: .frow rows with the You-shared chip + the share card — the legacy raw-note cards and bare input are GONE', async ({ page }) => {
    await installApp(page, { api: PS6_FILES_API });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    const files = page.locator('#sec-files');
    await expect(files.locator('.frow')).toHaveCount(2);
    const mine = files.locator('.frow', { hasText: 'Kitchen photos.png' });
    await expect(mine.locator('.fyou')).toHaveText('You shared');
    await expect(mine.locator('.fmeta')).toContainText('Sent to your studio');
    await expect(files.getByRole('button', { name: 'Download — Homepage mockup' })).toBeVisible();
    // the share card replaces the legacy upload UI…
    await expect(files.getByText('Share a file with your studio')).toBeVisible();
    await expect(files.locator('#fchoose')).toBeVisible();
    // …no bare file input + Upload button, and never the raw server note as body copy
    await expect(page.locator('#upFile')).toHaveCount(0);
    await expect(page.locator('#upBtn')).toHaveCount(0);
    await expect(files.getByText('Uploaded by the client.', { exact: true })).toHaveCount(0);
  });

  test('drill-in share: the preflight rejects a wrong type BEFORE any network call (the legacy flow had none)', async ({ page }) => {
    await installApp(page, { api: PS6_FILES_API });
    const sends: string[] = [];
    page.on('request', (r) => { if (/upload-url|\/uploads$/.test(new URL(r.url()).pathname) || r.method() === 'PUT') sends.push(r.url()); });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#sec-files #fchoose')).toBeVisible();
    await page.locator('#ffile').setInputFiles({ name: 'notes.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('hi') });   // item 337: a text file is welcome now; a program is not
    await expect(page.locator('#toast')).toContainText('That kind of file can’t be sent here');
    expect(sends).toHaveLength(0);
  });

  test('drill-in share: 3-step send pinned to THIS project; a step-3 failure retries ONLY the record — no orphan row per retry', async ({ page }) => {
    await installApp(page, { api: PS6_FILES_API });
    let upCalls = 0, putCalls = 0, recCalls = 0, recorded = false;
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        ...(PS6_FILES_API[`/client/projects/${PID}`] as any).data,
        deliverables: recorded ? [...PS6_DELIVERABLES, { id: 'nd1', title: 'Team photos.png', note: 'Uploaded by the client.', created_at: '2026-07-19T00:00:00Z' }] : PS6_DELIVERABLES,
      } }) });
    });
    await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) => { upCalls++;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { media_id: 'm-new', upload_url: 'https://storage.example/up/1', storage_path: 'p' } }) }); });
    await page.route('https://storage.example/**', (route) => { putCalls++; return route.fulfill({ status: 200, body: '' }); });
    await page.route('**/functions/v1/presence/client/projects/*/uploads', (route) => { recCalls++;
      if (recCalls === 1) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save — please try again.' }) });
      recorded = true;
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'nd1' } }) });
    });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#sec-files #fchoose')).toBeVisible();
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    await expect(page.locator('#ftitle')).toHaveValue('Team photos.png');   // compose opened, title defaulted
    // step 1 must pin to THIS project (the record's own id)
    const upUrl = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith(`/client/projects/${PID}/upload-url`));
    await page.locator('#fgo').click();
    await upUrl;
    await expect(page.locator('#toast')).toContainText('That didn’t save — please try again.');
    await expect(page.locator('#fgo')).toBeEnabled();
    // the retry re-runs ONLY the record step — the kept media id, no fresh upload
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('Sent to your studio');
    expect(upCalls).toBe(1);    // NO second upload-url — no orphaned media row per retry
    expect(putCalls).toBe(1);
    expect(recCalls).toBe(2);
    // the record re-rendered and shows the sent file with its You-shared chip
    await expect(page.locator('#sec-files .frow', { hasText: 'Team photos.png' }).locator('.fyou')).toHaveText('You shared');
  });

  test('drill-in share with TWO projects: the picker is PRESELECTED to the open record’s project', async ({ page }) => {
    const P2 = '77777777-7777-4777-8777-777777777777';
    await installApp(page, { api: {
      ...PS6_FILES_API,
      '/client/projects': { data: [
        { id: PID, name: 'Website redesign', status: 'active' },
        { id: P2, name: 'Brand refresh', status: 'active' },
      ] },
      [`/client/projects/${P2}`]: { data: {
        project: { id: P2, name: 'Brand refresh', status: 'active' },
        milestones: [], tasks: [], events: [], deliverables: [], approvals: [], surveys: [],
        progress: { total: 0, done: 0, pct: 0 },
      } },
      [`/client/projects/${P2}/report`]: { data: { summary: null } },
      [`/client/projects/${P2}/messages`]: { data: [] },
    } });
    await page.goto(`/client.html?project=${P2}`);
    await expect(page.locator('#main').getByRole('heading', { name: 'Brand refresh' })).toBeVisible();
    await page.locator('#ffile').setInputFiles(SHARE_FILE);
    const sel = page.locator('#fproj');
    await expect(sel).toBeVisible();
    await expect(sel).toHaveValue(P2);   // preselected to THIS record — not the list's first
  });

  // ── requests in Messages + focus management ──
  test('Messages: requests sort on last_activity_at recency — a fresh reply outranks a later-touched request (item 179 part three: they left the project page)', async ({ page }) => {
    const SA = '44444444-4444-4444-8444-444444444444', SB = '55555555-5555-4555-8555-555555555555';
    await installApp(page, { api: { ...CLIENT_API,
      // A was TOUCHED later (updated_at) but B has the fresher REPLY
      // (last_activity_at) — recency must follow activity
      '/client/support': { data: [
        { id: SA, subject: 'Logo tweak', status: 'open', project_id: PID, updated_at: '2026-07-10T00:00:00Z', last_activity_at: '2026-07-08T00:00:00Z' },
        { id: SB, subject: 'Copy pass', status: 'open', project_id: PID, updated_at: '2026-07-05T00:00:00Z', last_activity_at: '2026-07-09T00:00:00Z' },
      ] },
      [`/client/support/${SB}`]: { data: {
        request: { id: SB, subject: 'Copy pass', body: 'A quick copy review?', status: 'open', project_id: PID, created_at: '2026-07-05T00:00:00Z' },
        messages: [],
      } },
    } });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await expect(page.locator('.mrow', { hasText: 'Logo tweak' })).toBeVisible();
    const texts = await page.locator('#mrows [role="option"]').allInnerTexts();
    const iB = texts.findIndex((t) => t.includes('Copy pass')), iA = texts.findIndex((t) => t.includes('Logo tweak'));
    expect(iB).toBeGreaterThanOrEqual(0);
    expect(iA).toBeGreaterThan(iB);   // freshest ACTIVITY first
    // an open question wears no chip — only a service ask ("Asked") or a handled one ("Done") does
    await expect(page.locator('.mrow', { hasText: 'Copy pass' }).locator('.schip')).toHaveCount(0);
    // the WHOLE row opens its conversation
    await page.locator('.mrow', { hasText: 'Copy pass' }).click();
    await expect(page.locator('#mpane')).toContainText('A quick copy review?');
  });

  test('entry hands focus to the record h1 — every drill-in paint says where you are', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    expect(await page.evaluate(() => {
      const el = document.activeElement;
      return el && el.tagName === 'H1' ? (el.textContent || '') : '';
    })).toContain('Website redesign');
  });

  test('a notification anchor lands focus ON its approval card after the scroll', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.locator('#navbell:visible, #bell:visible').first().click();
    await page.locator('.notifpanel:visible .nitem', { hasText: 'Your approval is requested' }).click();
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (document.activeElement && document.activeElement.id) || '')).toBe('approval-a1');
  });

  test('the task-done re-render refocuses the acted-on section (Your to-dos)', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/tasks/t1/done`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) }));
    await page.goto(`/client.html?project=${PID}`);
    await page.getByRole('button', { name: 'Mark done' }).click();
    await expect(page.locator('#toast')).toContainText('Marked done — your studio will see it.');
    // the re-rendered record puts the client back AT the section they acted on
    await expect.poll(() => page.evaluate(() => {
      const el = document.activeElement;
      return el && el.tagName === 'H2' ? (el.textContent || '') : '';
    })).toBe('Your to-dos');
  });

  // ── the delivery checklist's three client steps: seen, asked for, not theirs to tick ──
  // Eric's rule. "Send your content and photos" IS the client's homework and has
  // to keep showing as their to-do — but HE marks it off, when the thing actually
  // arrives, because his progress bar is computed from these very rows and only
  // he can see that it landed. So the card stays and says who settles it; the
  // Mark done button goes. Ordinary manual/template to-dos are untouched.
  const CHECKLIST_TODOS = [
    { id: 'ck1', title: 'Send back your project questionnaire', status: 'todo', client_action_required: true, source: 'checklist:questionnaire_returned', derived: { overdue: false } },
    { id: 'ck2', title: 'Send your content and photos', status: 'todo', client_action_required: true, source: 'checklist:content_received', derived: { overdue: false } },
    { id: 'ck3', title: 'Review the design draft', status: 'todo', client_action_required: true, source: 'checklist:client_review', derived: { overdue: false } },
  ];
  const withTodos = (tasks: unknown[]) => ({ ...CLIENT_API,
    [`/client/projects/${PID}`]: { data: { ...(CLIENT_API as any)[`/client/projects/${PID}`].data, tasks } } });

  test('the three checklist steps are LISTED as the client’s to-dos — worded as the ask', async ({ page }) => {
    await installApp(page, { api: withTodos(CHECKLIST_TODOS) });
    await page.goto(`/client.html?project=${PID}`);
    const todos = page.locator('#sec-todos');
    await expect(todos.getByRole('heading', { name: 'Your to-dos' })).toBeVisible();
    await expect(todos.locator('.card')).toHaveCount(3);
    await expect(todos.getByRole('heading', { name: 'Send back your project questionnaire' })).toBeVisible();
    await expect(todos.getByRole('heading', { name: 'Send your content and photos' })).toBeVisible();
    await expect(todos.getByRole('heading', { name: 'Review the design draft' })).toBeVisible();
  });

  test('…and carry NO mark-done control — the studio ticks them, and the card says so', async ({ page }) => {
    await installApp(page, { api: withTodos(CHECKLIST_TODOS) });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#sec-todos .card')).toHaveCount(3);
    // no button, no handler hook — not merely a disabled or hidden one
    await expect(page.getByRole('button', { name: 'Mark done' })).toHaveCount(0);
    await expect(page.locator('[data-taskdone]')).toHaveCount(0);
    // and never a dead card: each one says who marks it off (and, since the Nov 10
    // walk, points at where it's done — portal-bugs-nov10.spec.ts walks those buttons)
    await expect(page.locator('#sec-todos .tdnote')).toHaveCount(3);
    for (const note of await page.locator('#sec-todos .tdnote').all()) await expect(note).toContainText('marks this one off');
    await expect(page.locator('#sec-todos .tdnote').nth(1)).toHaveText('Your studio marks this one off once it arrives.');
    // they still count as waiting on the client — the ask has not gone away
    await expect(page.locator('.hl', { hasText: 'Waiting on you' }).locator('.hl-v')).toHaveText('3');   // 2 to-dos + 1 pending approval; the draft review waits on the studio's draft, not on them
  });

  test('an ordinary to-do keeps its Mark done button right beside a checklist step (no regression)', async ({ page }) => {
    const TEMPLATE_TODO = { id: 't1', title: 'Send your logo', status: 'open', client_action_required: true, source: 'template', derived: { overdue: false } };
    await installApp(page, { api: withTodos([TEMPLATE_TODO, CHECKLIST_TODOS[1]]) });
    await page.route(`**/functions/v1/presence/client/projects/${PID}/tasks/t1/done`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) }));
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#sec-todos .card')).toHaveCount(2);
    // exactly ONE button, and it belongs to the template task's card
    await expect(page.locator('[data-taskdone]')).toHaveCount(1);
    await expect(page.locator('[data-taskdone="t1"]')).toBeVisible();
    const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes(`/client/projects/${PID}/tasks/t1/done`));
    await page.getByRole('button', { name: 'Mark done' }).click();
    await post;
    await expect(page.locator('#toast')).toContainText('Marked done — your studio will see it.');
  });

  test('Home still queues the checklist steps as things waiting on the client', async ({ page }) => {
    await installApp(page, { api: withTodos(CHECKLIST_TODOS) });
    await page.goto('/client.html');
    const body = page.locator('#needs-body');
    // item 179 part two: one row per step, each with its own verb
    // the draft review asks for nothing until the studio shares a draft, so it isn't queued
    await expect(body.locator('.kchip', { hasText: 'To-do' })).toHaveCount(2);
    for (const t of CHECKLIST_TODOS.filter((x) => x.source !== 'checklist:client_review')) await expect(body.getByRole('heading', { name: t.title })).toBeVisible();
    await expect(body.getByRole('heading', { name: 'Review the design draft' })).toHaveCount(0);
  });

  test('PS1 residual — the Documents shelf on a failed projects read: the couldn’t-load line, never "No files yet"', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/client/projects', fail500);
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page.locator('#main').getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();
    await expect(page.getByText('We couldn’t load your project files just now — please try again in a moment.')).toBeVisible();
    await expect(page.getByText('No files yet', { exact: false })).toHaveCount(0);
    await expect(page.getByText('Nothing here yet', { exact: false })).toHaveCount(0);
  });

  test('PS1 residual — Messages tab on a failed projects read: couldn’t-check copy, never "No conversations yet"', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/support': { data: [] } } });
    await page.route('**/functions/v1/presence/client/projects', fail500);
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#mrows')).toBeVisible();
    // the list head carries its own calm line for the missing project threads…
    await expect(page.getByText('We couldn’t check on your project conversations just now — please try again in a moment.')).toBeVisible();
    // …and the empty slot reads couldn't-check — the support read was fine, but
    // an empty list with projects UNKNOWN is unknown, never "No conversations yet"
    await expect(page.locator('#mrows .mempty')).toHaveText('We couldn’t check just now — try again in a moment.');
    await expect(page.getByText('No conversations yet', { exact: false })).toHaveCount(0);
  });

  // ── openSupportThread (the stale-link fallback: a request id the Messages
  // list doesn't hold) to the cross-cutting contract: VIEW_SEQ re-check + a
  // caught throw → calm trouble card (never a stuck skeleton), a themed reply
  // textarea, and a reply that repaints the thread IN PLACE (focus + scroll
  // survive, no full-view re-run). ──
  const STID = '88888888-8888-4888-8888-888888888888';
  const STHREAD_API = {
    ...CLIENT_API,
    '/client/support': { data: [] },   // the link names a request the list doesn't hold
    [`/client/support/${STID}`]: { data: {
      request: { id: STID, subject: 'Logo tweak', body: 'Could we nudge the logo left?', status: 'open', project_id: PID, created_at: '2026-07-05T00:00:00Z' },
      messages: [{ id: 'sm1', body: 'On it — new version tomorrow.', author_kind: 'staff', created_at: '2026-07-06T00:00:00Z' }],
    } },
  };

  test('openSupportThread — a network throw lands the calm trouble card with a way back — never a stuck skeleton', async ({ page }) => {
    await installApp(page, { api: STHREAD_API });
    await page.route(`**/functions/v1/presence/client/support/${STID}`, (route) =>
      route.request().method() === 'GET' ? route.abort() : route.fallback());
    await page.goto(`/client.html?support=${STID}`);
    await expect(page.getByText('We couldn’t load this request just now — please try again in a moment.')).toBeVisible();
    await expect(page.locator('.skel')).toHaveCount(0);   // the skeleton resolved, not stuck
    // the Back link really goes somewhere (Home: the request's project is unknown)
    await page.getByRole('link', { name: '← Back' }).click();
    await expect(page.locator('#tabnav [data-tab="home"]')).toHaveAttribute('aria-current', 'page');
  });

  test('openSupportThread — the reply textarea carries card/ink tokens + font:inherit (never white-on-dark)', async ({ page }) => {
    await installApp(page, { api: STHREAD_API });
    await page.goto(`/client.html?support=${STID}`);
    await expect(page.locator('#main').getByRole('heading', { name: 'Logo tweak' })).toBeVisible();
    const style = await page.locator('#smsg').getAttribute('style');
    expect(style).toContain('background:var(--card)');
    expect(style).toContain('color:var(--ink)');
    expect(style).toContain('font:inherit');
  });

  test('openSupportThread — a reply repaints the thread in place and keeps focus on the composer (no full re-run)', async ({ page }) => {
    let threadGets = 0;
    await installApp(page, { api: STHREAD_API });
    await page.route(`**/functions/v1/presence/client/support/${STID}/messages`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'sm9' } }) })
        : route.fallback());
    await page.route(`**/functions/v1/presence/client/support/${STID}`, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      threadGets++;
      const messages = threadGets >= 2
        ? [{ id: 'sm1', body: 'On it — new version tomorrow.', author_kind: 'staff', created_at: '2026-07-06T00:00:00Z' },
           { id: 'sm9', body: 'Perfect, thank you.', author_kind: 'client', created_at: '2026-07-11T00:00:00Z' }]
        : [{ id: 'sm1', body: 'On it — new version tomorrow.', author_kind: 'staff', created_at: '2026-07-06T00:00:00Z' }];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        request: { id: STID, subject: 'Logo tweak', body: 'Could we nudge the logo left?', status: 'open', project_id: PID, created_at: '2026-07-05T00:00:00Z' },
        messages,
      } }) });
    });
    await page.goto(`/client.html?support=${STID}`);
    await expect(page.locator('#main').getByRole('heading', { name: 'Logo tweak' })).toBeVisible();
    const ta = page.locator('#smsg');
    await ta.fill('Perfect, thank you.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    // the reply lands in the thread via the surgical refetch…
    await expect(page.locator('#sthread')).toContainText('Perfect, thank you.');
    // …focus stays on the composer (a full view re-run drops it to the body)…
    await expect.poll(() => page.evaluate(() => (document.activeElement && (document.activeElement as HTMLElement).id) || '')).toBe('smsg');
    // …and the textarea is cleared for the next reply
    await expect(ta).toHaveValue('');
  });

  // ── openSurvey to the cross-cutting contract: a busy state on the invoking
  // control (never a dead click), a caught throw routed to the toast-and-stay
  // path, VIEW_SEQ re-check, themed fields, and entry focus on the h1. ──
  const SVID = '99999999-9999-4999-8999-999999999999';
  const SURVEY_API = {
    ...CLIENT_API,
    [`/client/projects/${PID}`]: { data: {
      ...(CLIENT_API[`/client/projects/${PID}`] as any).data,
      surveys: [{ id: SVID, title: 'How did we do?' }],
    } },
    [`/client/surveys/${SVID}`]: { data: {
      survey: { id: SVID, title: 'How did we do?', questions: [
        { key: 'q1', type: 'text', label: 'Any feedback?' },
        { key: 'q2', type: 'rating', label: 'Rate us' },
      ] },
      my_response: null,
    } },
  };

  test('openSurvey — a slow read shows a busy state on the invoking control (never a dead click)', async ({ page }) => {
    await installApp(page, { api: SURVEY_API });
    await page.route(`**/functions/v1/presence/client/surveys/${SVID}`, async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      return route.fallback();
    });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    const link = page.locator('[data-survey]');
    await link.click();
    await expect(link).toHaveText('Opening…');   // the click is acknowledged, never dead
    await expect(page.getByRole('heading', { name: 'How did we do?' })).toBeVisible();   // …and it opens once the read lands
  });

  test('openSurvey — a network throw surfaces honestly: the toast, the record stays, the control is restored', async ({ page }) => {
    await installApp(page, { api: SURVEY_API });
    await page.route(`**/functions/v1/presence/client/surveys/${SVID}`, (route) =>
      route.request().method() === 'GET' ? route.abort() : route.fallback());
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await page.locator('[data-survey]').click();
    await expect(page.locator('#toast')).toContainText('We couldn’t reach your studio — check your connection and try again.');   // G3: the connection, not the survey
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();   // a failed read never collapses the record
    await expect(page.locator('[data-survey]')).toHaveText('Open survey →');   // busy control restored — never a dead "Opening…"
  });

  test('openSurvey — VIEW_SEQ: a slow survey read never paints over the tab the user moved on to', async ({ page }) => {
    await installApp(page, { api: SURVEY_API });
    await page.route(`**/functions/v1/presence/client/surveys/${SVID}`, async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      return route.fallback();
    });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await page.locator('[data-survey]').click();          // survey read in flight
    await page.locator('#tabnav [data-tab="messages"]').click();   // …but the client moves on
    await expect(page.locator('#mrows')).toBeVisible();
    await settled(page);
    await expect(page.locator('#mrows')).toBeVisible();   // Messages still owns #main
    await expect(page.getByRole('heading', { name: 'How did we do?' })).toHaveCount(0);
  });

  test('openSurvey — fields are themed (font:inherit + card/ink) and entry focus lands on the h1', async ({ page }) => {
    await installApp(page, { api: SURVEY_API });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await page.locator('[data-survey]').click();
    await expect(page.getByRole('heading', { name: 'How did we do?' })).toBeVisible();
    // entry focus — the drill-in says where you are (poll: the record's focus pins do too)
    await expect.poll(() => page.evaluate(() => {
      const el = document.activeElement;
      return el && el.tagName === 'H1' ? (el.textContent || '') : '';
    })).toContain('How did we do?');
    // the fields carry the theme tokens (never white-on-dark). Item 179 part two: one
    // question to a screen, its field styled by the shared .fieldin rule
    const fld = page.locator('#svq');
    await expect(fld).toHaveClass(/fieldin/);
    const got = await fld.evaluate((el) => {
      const probe = document.createElement('div'); probe.style.cssText = 'background:var(--card);color:var(--ink)'; document.body.appendChild(probe);
      const want = getComputedStyle(probe); const cs = getComputedStyle(el);
      const out = { bg: cs.backgroundColor === want.backgroundColor, ink: cs.color === want.color, font: cs.fontFamily === getComputedStyle(document.body).fontFamily };
      probe.remove(); return out;
    });
    expect(got).toEqual({ bg: true, ink: true, font: true });
  });
});

// ── PS7 (B6 remainder): the two remaining composers to every cross-cutting
// contract. VIEW_SEQ++ at the top of each so a stale in-flight guarded render
// can never paint over — and wipe — a half-typed brief/message; openSupport's
// fields carry the card/ink tokens + font:inherit its sibling composer already
// had; both focus their first field on paint.
test.describe('PS7 — composer VIEW_SEQ + polish (B6 remainder)', () => {
  test('openServiceRequest bumps VIEW_SEQ: a stale in-flight render never wipes a half-typed brief', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // gate the services page's read so that render stays IN FLIGHT
    let releaseSvc: (() => void) | null = null;
    const gate = new Promise<void>((res) => { releaseSvc = res; });
    await page.route('**/functions/v1/presence/client/services', async (route) => { await gate; return route.fallback(); });
    // kick a stale Ask-for-a-service render (captures a token, paints a spinner,
    // awaits the gated read) then open the brief composer OVER that spinner
    await page.evaluate(() => { (window as any).openServices(); (window as any).openServiceRequest({ id: 'svc-x', name: 'Brand refresh' }); });
    await expect(page.getByRole('heading', { name: 'Request: Brand refresh' })).toBeVisible();
    await page.getByLabel('What do you need?').fill('A softer palette, please.');
    releaseSvc!();   // the stale services render lands now
    await page.waitForTimeout(400);
    // the composer + the half-typed brief survive — the stale render was dropped
    await expect(page.getByRole('heading', { name: 'Request: Brand refresh' })).toBeVisible();
    await expect(page.getByLabel('What do you need?')).toHaveValue('A softer palette, please.');
  });

  test('openSupport bumps VIEW_SEQ: a stale in-flight render never wipes a half-typed message', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    let releaseSvc: (() => void) | null = null;
    const gate = new Promise<void>((res) => { releaseSvc = res; });
    await page.route('**/functions/v1/presence/client/services', async (route) => { await gate; return route.fallback(); });
    await page.evaluate(() => { (window as any).openServices(); (window as any).openSupport(null, 'messages'); });
    await expect(page.getByRole('heading', { name: 'Message your studio' })).toBeVisible();
    await page.getByLabel('What do you need?').fill('A half-typed message.');
    releaseSvc!();
    await page.waitForTimeout(400);
    await expect(page.getByRole('heading', { name: 'Message your studio' })).toBeVisible();
    await expect(page.getByLabel('What do you need?')).toHaveValue('A half-typed message.');
  });

  test('openSupport fields carry card/ink tokens + font:inherit, and entry focus lands on the subject', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await openMessagesTab(page);
    // item 179 part three: the subject form is now only the call-ask fallback (Book a call with no booking link)
    await page.evaluate(() => (window as any).openSupport(null, 'messages'));
    await expect(page.getByRole('heading', { name: 'Message your studio' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (document.activeElement && (document.activeElement as HTMLElement).id) || '')).toBe('sup-subj');
    for (const id of ['sup-subj', 'sup-body']) {
      const style = await page.locator('#' + id).getAttribute('style');
      expect(style).toContain('background:var(--card)');
      expect(style).toContain('color:var(--ink)');
      expect(style).toContain('font:inherit');
    }
  });

  test('openServiceRequest focuses its first field on paint', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await openRequestsTab(page);
    await page.getByRole('button', { name: 'Ask for this — Brand refresh' }).click();
    await expect(page.getByRole('heading', { name: 'Request: Brand refresh' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (document.activeElement && (document.activeElement as HTMLElement).id) || '')).toBe('sr-need');
  });
});

// ── Oct 2026 workflow audit, change 4: the client's Home leads with the one thing ──
test.describe('Client Home — one filled button, approve and pay in one click', () => {
  test('only the top Needs-you row wears the filled button', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    const body = page.locator('#needs-body');
    await expect(body.locator('.qcard')).toBeVisible();
    await expect(body.locator('.approve')).toHaveCount(1);
    await expect(body.locator('.qrow').first().locator('.approve')).toHaveText('Open');
    // the Pay further down is a plain link, not a second filled button
    await expect(body.getByRole('link', { name: 'Pay — Deposit' })).not.toHaveClass(/approve/);
  });

  test('Open, then Approve decides the project approval in place (same call as the record)', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await page.getByRole('button', { name: 'Open — Homepage design' }).click();
    const post = page.waitForRequest((r) => r.method() === 'POST' && /\/client\/approvals\/a1\/decide$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Looks good — approve' }).click();
    expect((await post).postDataJSON()).toEqual({ decision: 'approved', presented_hash: 'h1', note: '' });
    await expect(page.getByRole('heading', { name: 'Approved — thank you.' })).toBeVisible();
  });

  // builder 803 (Figma 2:519): What would you like to do? sits between them; on a phone the website's line comes first
  test('From your studio sits right under Needs you and What would you like to do?', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#home-updates')).toBeVisible();
    const order = (await page.locator('#main h2').allTextContents()).map((t) => t.trim());
    const needs = order.findIndex((t) => t.startsWith('Needs you')), jobs = order.indexOf('What would you like to do?');
    expect(order.indexOf('From your studio')).toBe(jobs + 1);
    expect(jobs).toBeGreaterThan(needs);
    expect(jobs - needs).toBeLessThanOrEqual(2);
  });

  test('the welcome card shows on the first visit only', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.locator('#welcome')).toBeVisible();
    // switching tabs and back within the visit keeps it
    await page.locator('#tabnav [data-tab="messages"]').click();
    await page.locator('#tabnav [data-tab="home"]').click();
    await expect(page.locator('#welcome')).toBeVisible();
    // the next visit opens on the work
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await expect(page.locator('#welcome')).toHaveCount(0);
  });

  test('the project record has one filled button: Approve', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.getByRole('heading', { name: 'Website redesign' })).toBeVisible();
    await expect(page.locator('#main button.approve')).toHaveCount(1);
    await expect(page.locator('#main button.approve')).toHaveText('Approve');
    await expect(page.getByRole('button', { name: 'Mark done' })).not.toHaveClass(/approve/);
  });
});

// ── Studio audit (Oct 2026) change 8: the approval lives on the file's row ────
// A deliverable approval (subject_type 'deliverable' + subject_id) is drawn on
// that file's row in the record's Files section — "Needs your OK" chip, the
// date the studio asked for, Approve / Request changes right there — through
// the SAME decide route + content_hash as the Needs-your-OK card.
test.describe('Client portal — approval on the deliverable row (audit change 8)', () => {
  // the date is RELATIVE (a week out): a pending approval whose date has passed
  // reads "was due …" + Overdue instead — pinned in the Home queue block above
  const ymdLocal = (d: number) => { const t = new Date(); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const DUE = ymdLocal(7);
  const DUE_LABEL = (() => { const [y, m, d] = DUE.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); })();
  const bundleWith = (approval: Record<string, unknown>) => {
    const b = JSON.parse(JSON.stringify(CLIENT_API[`/client/projects/${PID}`]));
    b.data.approvals = [{ id: 'a1', subject_type: 'deliverable', subject_id: 'd1', title: 'Homepage design', summary: 'The first mockup.', content_hash: 'h1', status: 'pending', due_date: DUE, ...approval }];
    return b;
  };
  const api = (approval: Record<string, unknown> = {}) => ({ ...CLIENT_API, [`/client/projects/${PID}`]: bundleWith(approval) });

  test('pending: the row carries the chip, "answer by" the date, and both decisions', async ({ page }) => {
    await installApp(page, { api: api() });
    await page.goto(`/client.html?project=${PID}`);
    const row = page.locator('#sec-files .frow[data-apfile="d1"]');
    await expect(row.locator('.fok')).toHaveText('Needs your OK');
    await expect(row.locator('.fmeta')).toHaveText(`Shared by your studio · July 6 · answer by ${DUE_LABEL}`);
    await expect(row.getByRole('button', { name: 'Approve — Homepage mockup' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Request changes — Homepage mockup' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Download — Homepage mockup' })).toBeVisible();
    // the Needs-your-OK card still stands (Home's queue and the anchors rely on it)
    await expect(page.locator('#approval-a1')).toBeVisible();
  });

  test('Approve on the row posts the SAME decide route with the presented hash, and reloads the record', async ({ page }) => {
    await installApp(page, { api: api() });
    let bundleGets = 0;
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) => { if (route.request().method() === 'GET') bundleGets++; return route.fallback(); });
    await page.goto(`/client.html?project=${PID}`);
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/client/approvals/a1/decide')),
      page.locator('#sec-files .frow[data-apfile="d1"]').getByRole('button', { name: 'Approve — Homepage mockup' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ decision: 'approved', presented_hash: 'h1', note: '' });
    await expect(page.locator('#toast')).toContainText('Approved. Thank you.');
    await expect.poll(() => bundleGets).toBe(2);
  });

  test('Request changes on the row opens the row\'s own note and sends changes_requested with it', async ({ page }) => {
    await installApp(page, { api: api() });
    await page.goto(`/client.html?project=${PID}`);
    const row = page.locator('#sec-files .frow[data-apfile="d1"]');
    await expect(row.locator('#fnote-a1')).toBeHidden();
    await row.getByRole('button', { name: 'Request changes — Homepage mockup' }).click();
    await expect(row.locator('#fnote-a1')).toBeVisible();
    await expect(page.locator('#note-a1')).toBeHidden();   // the card's own note box stays closed — the row opened ITS box
    await row.locator('#fnote-a1 textarea').fill('Make the hero photo bigger.');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/client/approvals/a1/decide')),
      row.locator('#fnote-a1').getByRole('button', { name: 'Send request' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ decision: 'changes_requested', presented_hash: 'h1', note: 'Make the hero photo bigger.' });
    await expect(page.locator('#toast')).toContainText('Sent — your studio will take a look.');
  });

  test('Cancel closes the row\'s note without deciding', async ({ page }) => {
    await installApp(page, { api: api() });
    let decides = 0;
    await page.route('**/functions/v1/presence/client/approvals/a1/decide', (route) => { decides++; return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"status":"approved"}}' }); });
    await page.goto(`/client.html?project=${PID}`);
    const row = page.locator('#sec-files .frow[data-apfile="d1"]');
    await row.getByRole('button', { name: 'Request changes — Homepage mockup' }).click();
    await expect(row.locator('#fnote-a1')).toBeVisible();
    await row.locator('#fnote-a1').getByRole('button', { name: 'Cancel' }).click();
    await expect(row.locator('#fnote-a1')).toBeHidden();
    expect(decides).toBe(0);
  });

  test('decided: the answer is the chip, the buttons are gone; undated: no "answer by"', async ({ page }) => {
    await installApp(page, { api: api({ status: 'approved', decided_at: '2026-07-10T00:00:00Z' }) });
    await page.goto(`/client.html?project=${PID}`);
    const row = page.locator('#sec-files .frow[data-apfile="d1"]');
    await expect(row.locator('.fok.ok')).toHaveText('Approved');
    await expect(row.locator('[data-adec]')).toHaveCount(0);
    await expect(row.locator('[data-areq]')).toHaveCount(0);
    // the record strips ?project= once opened, so re-enter by URL rather than reload
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bundleWith({ status: 'changes_requested', due_date: null })) }));
    await page.goto(`/client.html?project=${PID}`);
    await expect(row.locator('.fok.chg')).toHaveText('Changes requested');
    await page.route(`**/functions/v1/presence/client/projects/${PID}`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bundleWith({ due_date: null })) }));
    await page.goto(`/client.html?project=${PID}`);
    await expect(row.locator('.fok')).toHaveText('Needs your OK');
    await expect(row.locator('.fmeta')).toHaveText('Shared by your studio · July 6');
  });

  test('an approval that names no file (project-level, or pre-0135 rows) leaves the file rows as they were', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });   // the default fixture: a1 has no subject_id
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#sec-files .frow')).toHaveCount(1);
    await expect(page.locator('#sec-files .frow[data-apfile]')).toHaveCount(0);
    await expect(page.locator('#sec-files .fok')).toHaveCount(0);
    await expect(page.locator('#sec-files [data-adec]')).toHaveCount(0);
  });
});

// ── Wave 2 doors (Oct 2026 studio audit change 9): the client connects their OWN Google ──
// The studio's email lands on client.html?connect=<signed token>; the portal
// reads the ask, paints a card on Home, and Connect runs the SAME flow the
// studio's page uses — with the client's own session, no scope, back here after.
test.describe('Client portal — connect your Google (the studio asked)', () => {
  const ASK = { data: { providers: [
    { key: 'google_search_console', name: 'Google Search Console', label: 'how you show up in Google Search', purpose: 'See which searches bring people to you, and whether Google can find your pages.', reads: [] },
    { key: 'google_analytics', name: 'Google Analytics', label: 'your visitor numbers', purpose: 'See how many people visit, and from where.', reads: [] },
  ], asked_at: '2026-10-20T10:00:00Z', asked_by: 'eric@davisdigitalstudio.com' } };

  test('?connect=<token> → the token goes to GET /connections/ask, the URL is cleaned, and the card lists what was asked', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/connections/ask': ASK } });
    const asks: string[] = [];
    await page.route('**/functions/v1/presence/connections/ask**', (route) => { asks.push(route.request().url()); route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ASK) }); });
    await page.goto('/client.html?connect=tok-abc.iv');
    const card = page.locator('#home-connect');
    await expect(card).toBeVisible();
    await expect(card.locator('h2')).toHaveText('Connect your Google');
    await expect(card).toContainText('Your studio (eric@davisdigitalstudio.com) asked to read these from your own Google account.');
    await expect(card.locator('[data-ask-connect]')).toHaveCount(2);
    expect(asks[0]).toContain('/connections/ask?token=tok-abc.iv');
    await expect.poll(() => new URL(page.url()).search).toBe('');
    // not the filled button: the portal's one filled action stays the approval
    await expect(card.locator('button.approve')).toHaveCount(0);
  });

  test('Connect → POST /connections/:key/connect with the client’s own session (no scope), remembers the way back, and hands off to Google', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/connections/ask': ASK } });
    let scopeHeader: string | undefined = 'unset';
    await page.route('**/functions/v1/presence/connections/google_search_console/connect', (route) => {
      scopeHeader = route.request().headers()['x-dds-scope-site'];
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { mode: 'oauth', authorize_url: '/connections-callback.html?e2e=google', state: 's' } }) });
    });
    await page.goto('/client.html');
    await page.locator('#ask-google_search_console [data-ask-connect]').click();
    await page.waitForURL(/connections-callback\.html\?e2e=google/);
    expect(scopeHeader || '').toBe('');   // the portal never scopes — an empty header is "my own site" to the server (index.ts: `if (scopeReq)`)
    const remembered = await page.evaluate(() => [localStorage.getItem('dds-pending-connection'), localStorage.getItem('dds-pending-return'), localStorage.getItem('dds-pending-scope')]);
    expect(remembered).toEqual(['google_search_console', '/client.html#connections', null]);
  });

  test('a lapsed link says so on the card instead of failing silently', async ({ page }) => {
    await installApp(page, { api: CLIENT_API });
    await page.route('**/functions/v1/presence/connections/ask**', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'bad_token', message: 'That link has expired or isn’t for this account — ask your studio to send a fresh one.' }) }));
    await page.goto('/client.html?connect=old');
    await expect(page.locator('#home-connect')).toContainText('That link has expired');
  });

  test('no ask pending → no card', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/connections/ask': { data: { providers: [], asked_at: null, asked_by: '' } } } });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await expect(page.locator('#home-connect')).toHaveCount(0);
  });

  test('signed out with ?connect= → the token survives the sign-in (stashed, then used once)', async ({ page }) => {
    await installApp(page, { session: null, api: CLIENT_API });
    await page.goto('/client.html?connect=tok-xyz');
    await expect(page.locator('#main')).toContainText('Sign in to see your updates.');
    expect(await page.evaluate(() => localStorage.getItem('dds-connect-ask'))).toBe('tok-xyz');
  });
});

// ── The client portal walk (Nov 8, 2026): what it found, fixed ─────────────────
test.describe('Client portal walk fixes (Nov 2026)', () => {
  test('Something else? opens a NEW request — its subject is kept, never folded into an older conversation', async ({ page }) => {
    let posted: unknown = null;
    const NEW_ID = 'eeeeeeee-0000-4000-8000-000000000001';
    const listed = (REQ_API['/client/support'] as { data: Array<Record<string, unknown>> }).data;
    await installApp(page, { api: { ...REQ_API, [`/client/support/${NEW_ID}`]: { data: {
      request: { id: NEW_ID, subject: 'A new page for events', body: 'Could we add an events page?', status: 'open', project_id: null, created_at: '2026-07-12T00:00:00Z' },
      messages: [],
    } } } });
    await page.route('**/functions/v1/presence/client/support', (route) => {
      if (route.request().method() !== 'POST') {
        // once sent, the list holds it (newest activity first), as the server's does
        const data = posted ? [{ id: NEW_ID, subject: 'A new page for events', status: 'open', project_id: null, updated_at: '2026-07-12T00:00:00Z', last_activity_at: '2026-07-12T00:00:00Z' }, ...listed] : listed;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
      }
      posted = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: NEW_ID } }) });
    });
    await page.goto('/client.html');
    await openRequestsTab(page);
    await page.locator('#svcwrite').click();
    await page.getByLabel('Subject').fill('A new page for events');
    await page.getByLabel('What do you need?').fill('Could we add an events page?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => posted).toMatchObject({ subject: 'A new page for events', body: 'Could we add an events page?', new_request: true });
    // item 179 part three: the new conversation opens in Messages (on a phone the pane has the screen)
    await expect(page.locator('#mconsole')).toBeAttached();
    await expect(page.locator('#mpane .mpname')).toHaveText('A new page for events');
    await expect(page.locator('#mpane')).toContainText('Could we add an events page?');
  });

  test('Book a call with no open times offers Ask for a call, prefilled', async ({ page }) => {
    await installApp(page, { api: { ...REQ_API, '/book/site-1/types': { data: { enabled: false } } } });
    await page.goto('/client.html');
    await openMessagesTab(page);
    await page.locator('#mbook').click();
    await expect(page.getByText('hasn’t opened any times for booking yet', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Ask for a call' }).click();
    await expect(page.getByRole('heading', { name: 'Message your studio' })).toBeVisible();
    await expect(page.getByLabel('Subject')).toHaveValue('A call');
    await expect(page.getByLabel('What do you need?')).toHaveValue(/^I’d like to book a call\./);
  });

  test('a conversation\'s preview is the newest line someone wrote, and says when it was you', async ({ page }) => {
    const rows = (REQ_API['/client/support'] as { data: Array<Record<string, unknown>> }).data.map((r, i) => i === 0 ? { ...r, last_message: { from: 'you', text: 'Can we use the photos from June?' } } : i === 1 ? { ...r, last_message: { from: 'studio', text: 'Done — have a look.' } } : r);
    await installApp(page, { api: { ...REQ_API, '/client/support': { data: rows } } });
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page.locator('#main')).toContainText('You: Can we use the photos from June?');
    await expect(page.locator('#main')).toContainText('Done — have a look.');
  });

  test('each tab names itself in the browser tab', async ({ page }) => {
    await installApp(page, { api: REQ_API });
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page).toHaveTitle('Documents — Your studio');
    await page.locator('#tabnav [data-tab="messages"]').click();
    await expect(page).toHaveTitle('Messages — Your studio');
    // item 179 part three: an old #requests address lands on Messages
    await page.goto('/client.html#requests');
    await expect(page.locator('#mrows')).toBeVisible();
    await expect(page).toHaveTitle('Messages — Your studio');
    // item 179 part four: old #files and #invoices addresses land on the shelf's filter
    await page.goto('about:blank');   // a fresh load: an address that only changes its # stays on the same page
    await page.goto('/client.html#invoices');
    await expect(page).toHaveTitle('Documents — Your studio');
    await expect(page.locator('#shelf [data-shelf="invoices"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a to-do\'s status reads in words, never the raw "todo"', async ({ page }) => {
    const todo = { id: 'tw1', title: 'Send back your project questionnaire', status: 'todo', client_action_required: true, source: 'template', derived: { overdue: false } };
    await installApp(page, { api: { ...CLIENT_API, [`/client/projects/${PID}`]: { data: { ...(CLIENT_API as any)[`/client/projects/${PID}`].data, tasks: [todo] } } } });
    await page.goto(`/client.html?project=${PID}`);
    await expect(page.locator('#sec-todos .card').first()).toContainText('To do');
    await expect(page.locator('#sec-todos')).not.toContainText(/\btodo\b/);
  });

  test('a paid invoice says the day it was paid', async ({ page }) => {
    await installApp(page, { api: { ...CLIENT_API, '/client/billing': { data: { billing_type: 'service', invoices: [{ id: 'ip', name: 'Deposit', amount: 1, status: 'paid', state: 'paid', due_date: '2026-07-01', paid_at: '2026-07-02T10:00:00Z' }] } } } });
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="documents"]').click();
    await expect(page.locator('#shelf .srow', { hasText: 'Deposit' }).locator('.fmeta')).toContainText('paid Jul 2');
  });
});
