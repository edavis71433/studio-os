import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// the dates below are read on Saturday Dec 19 2026, noon in Burbank
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-19T20:00:00Z'); });

// Round ten, home-r10: Home is the one list (Figma PC6veAy1hwHicCZCP5SS47, frames 1:2 and 2:310,
// Eric's yes Dec 15). The rows come from /agency/needs-you as the server now writes them
// (tests/presence/home_one_list_r10_test.mjs drives that half):
//   812  "Not sent yet" with Send, a client's approval with Done (seen), a file
//   805  "sent you 2 messages", and the client's own Messages says the same
//   806  a to-do due today with its own Done; the bell opens Home; Plan my week and Do next agree
//   802  Finish setting up: the next three
// Fake names only.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 5, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const SITE1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaa1', SITE2 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaa2', SITE3 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaa3';
const DEAL3 = 'dddddddd-3333-4333-8333-dddddddddd03', TASK1 = 'eeeeeeee-1111-4111-8111-eeeeeeeeeee1';
const ROWS = [
  { key: 'unsent:inv-1', kind: 'unsent', site_id: SITE3, client_id: 'c3', name: 'Northside Dental', what: 'send your invoice: $1,200, Website, second half, written but not sent yet', when: 'Written Dec 18', verb: 'Send', href: `/crm.html?deal=${DEAL3}&tab=billing` },
  { key: 'message:client:c1', kind: 'message', site_id: SITE1, client_id: 'c1', name: 'Harbor Lane Bakery', what: 'sent you 2 messages', when: 'Today', verb: 'Reply', href: '/crm.html?project=p1&tab=messages', waiting: 2 },
  { key: 'message:client:c2', kind: 'message', site_id: SITE2, client_id: 'c2', name: 'Juniper Yoga', what: 'approved “Homepage design”', when: 'Today', verb: 'Open', href: '/crm.html?project=p2&tab=delivery', waiting: 0, seen: { thread_key: 'client:c2' } },
  { key: `task:${TASK1}`, kind: 'task', site_id: SITE3, client_id: 'c3', name: 'Northside Dental', what: 'Call about the holiday hours', when: 'Due today', verb: 'Done', href: `/pipeline.html?deal=${DEAL3}`, task: { kind: 'deal_task', id: TASK1, parent_id: DEAL3 } },
];
const NEEDS = { data: { rows: ROWS, more: 0, rest: [], total: 4, empty_line: '', partial: false, own_site: true, snooze_ready: true,
  next_by_site: { [SITE1]: { what: 'sent you 2 messages', verb: 'Reply', href: '/crm.html?project=p1&tab=messages', kind: 'message' } }, next_by_client: {}, snoozed: [], update_notices: [], news: [] } };
const SETUP = { data: { hidden: false, shows: true, done: 2, total: 7, left: 5,
  steps: [
    { key: 'business', title: 'Your business details', why: 'Studio name, email, where you work from and who signs your agreements', act: 'Fill them in', href: '/settings.html#studio', done: true },
    { key: 'logo', title: 'Your logo', why: 'On emails, invoices and the client portal', act: 'Choose it', href: '/files.html', done: false },
    { key: 'services', title: 'Services and prices', why: 'Proposals fill themselves in', act: 'Add a service', href: '/pipeline.html?services=1', done: false },
    { key: 'contact', title: 'Your first contact', why: 'Add one, or bring in a list', act: 'Add a contact', href: '/contacts.html?add=1', done: true },
    { key: 'deal', title: 'Your first deal', why: 'Pipeline follows it to Won', act: 'Add a deal', href: '/pipeline.html', done: false },
    { key: 'goal', title: 'A monthly goal', why: 'Home and Pipeline track it for you', act: 'Set a goal', href: '/settings.html#goal', done: false },
    { key: 'twostep', title: 'Add two-step sign-in', why: 'A code from your phone as well as your password, so a password alone gets nobody in', act: 'Add it', href: '/settings.html#security', done: false },
  ],
  next: [
    { key: 'logo', title: 'Your logo', why: 'On emails, invoices and the client portal', act: 'Choose it', href: '/files.html', done: false },
    { key: 'services', title: 'Services and prices', why: 'Proposals fill themselves in', act: 'Add a service', href: '/pipeline.html?services=1', done: false },
    { key: 'deal', title: 'Your first deal', why: 'Pipeline follows it to Won', act: 'Add a deal', href: '/pipeline.html', done: false },
  ] } };
const RECV = { data: { items: [
  { id: 'inv-9', number: 9, title: 'Deposit', amount_cents: 150000, due_date: '2099-01-08', status: 'open', state: 'upcoming', deal_id: DEAL3, deal: 'Northside website', client_id: 'c3', customer_site_id: SITE3 },
  { id: 'inv-8', number: 8, title: 'Care, December', amount_cents: 95000, due_date: '2099-01-02', status: 'open', state: 'upcoming', deal_id: 'd1', deal: 'Bakery care', client_id: 'c1', customer_site_id: SITE1 },
], paid: [], buckets: { paid: { count: 0, cents: 0 }, processing: { count: 0, cents: 0 }, upcoming: { count: 2, cents: 245000 }, overdue: { count: 0, cents: 0 } }, total_cents: 245000, overdue_cents: 0, processing_cents: 0 } };
const row = (o: Record<string, unknown>) => ({ edition: 'presence', status: 'live', last_published_at: '2026-12-01T00:00:00Z', attention: 0, leads_waiting: 0, search_issues: 0, billing_issue: false, tags: [], ...o });
const HOME_API: Record<string, unknown> = {
  '/portal/context': STUDIO_CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], client_messages: [], enquiries: [], notices: [] } },
  '/agency/needs-you': NEEDS,
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
  '/agency/portfolio': { data: [row({ site_id: SITE1, name: 'Harbor Lane Bakery' }), row({ site_id: SITE2, name: 'Juniper Yoga' }), row({ site_id: SITE3, name: 'Northside Dental' })] },
  '/agency/kits': { data: [] },
  '/studio/customers': { data: [] },
  '/sales/setup': SETUP,
  '/sales/summary': { data: { total: 3, open: { count: 1, value_cents: 400000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: 0, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 245000, count: 2, overdue_count: 0 } } },
  '/sales/deals': { data: [] },
  '/sales/my-tasks': { data: { items: [{ kind: 'deal_task', id: TASK1, parent_id: DEAL3, title: 'Call about the holiday hours', due: '2026-12-19', context: 'Northside website', href: `/pipeline.html?deal=${DEAL3}`, blocked: false, later: false, order: null }], total: 1, now: 1 } },
  '/sales/receivables': RECV,
};

async function openHome(page: Page, over: Record<string, unknown> = {}) {
  await installApp(page, { api: { ...HOME_API, ...over } });
  await page.goto('/agency.html');
  await expect(page.locator('#needs #qt-needs')).toHaveText('Needs you 4');
}

test.describe('round ten: Home is the one list (Figma 1:2)', () => {
  test('“What do you need to do?” comes first, then Needs you, Owed to you and the next three set-up steps', async ({ page }, info) => {
    await openHome(page);
    const box = page.locator('#askSec');
    await expect(box.getByRole('heading', { level: 2 })).toHaveText(/^Good (morning|afternoon|evening)\. What do you need to do\?$/);
    await expect(box.getByLabel('What do you need to do?')).toBeVisible();
    await expect(box.getByRole('button', { name: 'Go' })).toBeVisible();
    const phone = (page.viewportSize()?.width || 0) < 761;
    if (!phone) await expect(box.locator('#askSugg button')).toHaveText(['Send an invoice', 'Change opening hours', 'Invite someone', 'Change a photo']);
    else await expect(box.locator('#askSugg')).toBeHidden();
    // the box sits above the list, and the list above the customers
    const yBox = (await box.boundingBox())!.y, yNeeds = (await page.locator('#needs').boundingBox())!.y, yMain = (await page.locator('#main').boundingBox())!.y;
    expect(yBox).toBeLessThan(yNeeds);
    expect(yNeeds).toBeLessThan(yMain);
    // Owed to you: what is owed, and what isn't sent yet
    const owed = page.locator('#owed');
    await expect(owed.locator('.ok')).toHaveText('Owed to you');
    await expect(owed.locator('.ov')).toHaveText('$2,450');
    await expect(owed.locator('.os').first()).toHaveText('2 invoices, nothing late');
    await expect(owed.locator('.nsy')).toContainText('1 more is written but not sent yet.');
    await expect(owed.locator('.nsy a')).toHaveAttribute('href', `/crm.html?deal=${DEAL3}&tab=billing`);
    // Finish setting up: three steps, not ten; the switches aren't steps
    const setup = page.locator('#setup');
    await expect(setup.locator('#setupHead')).toHaveText('Finish setting up');
    await expect(setup.locator('.snext')).toHaveText('The next 3 of 5.');
    await expect(setup.locator('.slist a b')).toHaveText(['Your logo', 'Services and prices', 'Your first deal']);
    await expect(setup.locator('.slist a').first()).toHaveAttribute('href', '/files.html');
    // builder 845: from 1100px up the column sits beside the list, its top level with it; narrower (an iPad held upright, a phone) it goes under
    const n = (await page.locator('#needs').boundingBox())!, o = (await owed.boundingBox())!;
    if ((page.viewportSize()?.width || 0) >= 1100) {
      expect(o.x).toBeGreaterThan(n.x + n.width - 2);
      expect(Math.abs(o.y - n.y)).toBeLessThan(4);
    } else {
      expect(o.y).toBeGreaterThan(n.y + n.height - 2);
      expect(Math.abs(o.x - n.x)).toBeLessThan(4);
    }
    await page.screenshot({ path: info.outputPath('home.png'), fullPage: false });
  });

  test('sales 325: Done on a to-do in Needs you takes it off My to-dos and the side menu, with no reload', async ({ page }) => {
    const tasks = { data: { items: [{ kind: 'deal_task', id: TASK1, parent_id: DEAL3, title: 'Call about the holiday hours', due: '2020-01-02', context: 'Northside website', href: `/pipeline.html?deal=${DEAL3}`, blocked: false, later: false, order: null }], total: 1, now: 1 } };
    await openHome(page, { '/sales/my-tasks': tasks });
    const phone = (page.viewportSize()?.width || 0) < 761;
    await expect(page.locator('#qt-tasks')).toHaveText('My to-dos 1');
    if (!phone) await expect(page.locator('#dds-due')).toHaveAttribute('aria-label', 'To-dos: 1 late');
    await page.route((u) => u.pathname.endsWith(`/sales/deal-tasks/${TASK1}`), (r) => { tasks.data = { items: [], total: 0, now: 0 }; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' }); });
    await page.locator(`#needsList .row[data-need="task:${TASK1}"]`).getByRole('button', { name: 'Done: Call about the holiday hours' }).click();
    await expect(page.locator('#needs #qt-needs')).toHaveText('Needs you 3');
    await expect(page.locator('#qt-tasks')).toHaveText(/^My to-dos( 0)?$/);
    await expect(page.locator('#dds-due')).toBeHidden();
  });

  test('812: an invoice not sent yet reads so, and Send opens it; a client’s approval and a file are rows', async ({ page }) => {
    await openHome(page);
    const unsent = page.locator('#needsList .row[data-need="unsent:inv-1"]');
    await expect(unsent).toContainText('Northside Dental');
    await expect(unsent).toContainText('Send your invoice: $1,200, Website, second half, written but not sent yet · Written Dec 18');
    await expect(unsent.locator('a.rowact')).toHaveText('Send');
    await expect(unsent.locator('a.rowact')).toHaveAttribute('href', `/crm.html?deal=${DEAL3}&tab=billing`);
    const phone = (page.viewportSize()?.width || 0) < 761;
    if (!phone) await expect(unsent.locator('.kchip')).toHaveText('Not sent yet');
    const approval = page.locator('#needsList .row[data-need="message:client:c2"]');
    await expect(approval).toContainText('Approved “Homepage design”');
    await expect(approval.locator('a.rowact')).toHaveText('Open');
    if (!phone) {
      // Done marks it seen (the conversation's read mark), and the row goes
      const marked = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/threads/read'));
      await approval.getByRole('button', { name: 'Done: Juniper Yoga' }).click();
      expect(JSON.parse((await marked).postData() || '{}')).toEqual({ thread_key: 'client:c2' });
      await expect(approval).toHaveCount(0);
      await expect(page.locator('#needs #qt-needs')).toHaveText('Needs you 3');
    }
  });

  test('806: a to-do due today is on the list with its own Done, as the drawing has it', async ({ page }) => {
    await openHome(page, { 'PATCH /sales/deal-tasks': { data: { id: TASK1, status: 'done' } } });
    const todo = page.locator(`#needsList .row[data-need="task:${TASK1}"]`);
    await expect(todo).toContainText('Call about the holiday hours · Due today');
    await expect(todo.locator('a.tlink')).toHaveAttribute('href', `/pipeline.html?deal=${DEAL3}`);
    const done = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes(`/sales/deal-tasks/${TASK1}`));
    await todo.getByRole('button', { name: 'Done: Call about the holiday hours' }).click();
    expect(JSON.parse((await done).postData() || '{}')).toEqual({ status: 'done' });
    await expect(todo).toHaveCount(0);
    await expect(page.locator('#needs #qt-needs')).toHaveText('Needs you 3');
  });

  test('805: the number a client’s row says is what they sent since you last wrote', async ({ page }) => {
    await openHome(page);
    await expect(page.locator('#needsList .row[data-need="message:client:c1"]')).toContainText('Sent you 2 messages');
    await expect(page.locator('#needsList')).not.toContainText('messages are waiting for your reply');
  });

  test('a phone (Figma 2:310): the greeting, the box, then Needs you, with its first row on the first screen', async ({ page }, info) => {
    test.skip((page.viewportSize()?.width || 0) >= 761, 'phone layout');
    await openHome(page);
    const vh = page.viewportSize()!.height;
    const first = page.locator('#needsList .row').first();
    await expect(first).toBeVisible();
    const fb = (await first.boundingBox())!;
    expect(fb.y + fb.height).toBeLessThan(vh);
    await page.screenshot({ path: info.outputPath('home-phone.png'), fullPage: false });
  });

  test('the box answers a money question here and hands the rest to Ask for help when it is on the page', async ({ page }) => {
    await openHome(page);
    await page.evaluate(() => { (window as any).__asked = []; (window as any).ddsAsk = { open: (q: string) => (window as any).__asked.push(q) }; });
    const box = page.locator('#askSec');
    await box.getByLabel('What do you need to do?').fill('how do I change my hours');
    await box.getByRole('button', { name: 'Go' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__asked)).toEqual(['how do I change my hours']);
    const phone = (page.viewportSize()?.width || 0) < 761;
    if (!phone) {
      await box.getByRole('button', { name: 'Invite someone' }).click();
      await expect.poll(() => page.evaluate(() => (window as any).__asked)).toEqual(['how do I change my hours', 'Invite someone']);
    }
  });
});

// ══ 805 and 806 on the other pages ══
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const SCOPED_CTX = (site: string, name: string) => ({ data: { ...STUDIO_CTX.data, scope: { site_id: site, name } } });
const STUDIO_FEED = { data: { role: 'business_owner', moments: [], pending_approvals: [], enquiries: [], notices: [], client_messages: [
  { type: 'message', project: 'Harbor Lane Bakery website', project_id: 'p1', client_id: 'c1', client: 'Harbor Lane Bakery', created_at: '2026-12-19T18:20:00Z', needs_reply: true, count: 3, thread_key: 'client:c1', unread: true,
    href: '/crm.html?project=p1&tab=messages', asks: { messages: 2, files: 0, decisions: [], waiting: 2, newest: '2026-12-19T18:20:00Z' }, seen_at: null, customer_site_id: SITE1, tier: 'needs_you', priority: false },
  { type: 'message', project: 'Juniper Yoga website', project_id: 'p2', client_id: 'c2', client: 'Juniper Yoga', created_at: '2026-12-17T10:00:00Z', needs_reply: false, count: 4, thread_key: 'client:c2', unread: false,
    href: '/crm.html?project=p2&tab=messages', asks: { messages: 0, files: 0, decisions: [], waiting: 0, newest: '' }, seen_at: null, customer_site_id: SITE2, tier: 'update', priority: false },
] } };
const CLIENT_OWN_FEED = { data: { role: 'business_owner', moments: [], pending_approvals: [], client_messages: [], enquiries: [], notices: [] } };

// review of PR 719, S7: a Designer's Home and week read the clients' sites only, never the studio's to-dos or money, so an
// empty one never says nothing needs them: to-dos may wait for them on the studio's home
test.describe('S7: a Home that reads the clients’ sites only says no more than it knows', () => {
  const DESIGNER_ME = { data: { agency: 'Bright Studio', role: 'designer', reach: 'website', plan: 'agency', branding: {}, member_id: 'm3' } };
  test('a Designer’s empty Home never says nothing needs them', async ({ page }) => {
    await installApp(page, { api: { ...HOME_API, '/agency/me': DESIGNER_ME, '/agency/needs-you': { data: { rows: [], rest: [], more: 0, total: 0, partial: false, reach: 'website',
      empty_line: 'Your Home lists what your clients’ sites need. To-dos and the studio’s money aren’t shown here.' } } } });
    await page.goto('/agency.html');
    await expect(page.locator('#needsEmpty .nn')).toHaveText('Nothing on your clients’ sites needs you right now.');
    await expect(page.locator('#needsEmpty')).toContainText('To-dos and the studio’s money aren’t shown here.');
    await expect(page.getByText('Nothing needs you.', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/caught up|paid and published/i)).toHaveCount(0);
  });
  test('a Designer’s empty week never says nothing is waiting on them', async ({ page }) => {
    const days = ['late', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((day) => ({ day, count: 0 }));
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/agency/week': { data: { today: '2026-12-19', end: '2026-12-25', late: 0, total: 0, partial: false, text: '', on_home: 0, reach: 'website', days, clients: [] } } } });
    await page.goto('/week.html');
    await expect(page.locator('.empty h2')).toHaveText('Nothing on your clients’ sites this week');
    await expect(page.locator('.empty')).toContainText('To-dos and the studio’s money aren’t shown here.');
    await expect(page.locator('.empty')).not.toContainText('nothing is waiting on you');
  });
});

test.describe('805: a client’s own Messages says what Home says', () => {
  test('inside a client, Messages lists their conversation with the studio, with the same count, and opens it on their record', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': SCOPED_CTX(SITE1, 'Harbor Lane Bakery'), '/forms/inbox': { data: { submissions: [] } } } });
    // the client's own feed (their site) holds no conversation with the studio; the server sends this client's rows from the studio's own site
    await page.route(/\/functions\/v1\/presence\/portal\/feed/, (route) => route.fulfill(json(CLIENT_OWN_FEED)));
    await page.route(/\/functions\/v1\/presence\/agency\/client-conversation/, (route) => route.fulfill(json({ data: { rows: STUDIO_FEED.data.client_messages.filter((m) => m.customer_site_id === new URL(route.request().url()).searchParams.get('site')), partial: false, cut: false } })));
    await page.goto(`/inbox.html?client=${SITE1}`);
    await expect(page.locator('#lmeta')).toContainText('1 conversation · 1 waiting for a reply');
    const row = page.locator('#rows [role=option], #rows .row').filter({ hasText: 'Harbor Lane Bakery' }).first();
    await expect(row).toContainText('Sent you 2 messages');
    await expect(row.locator('.cmbadge')).toHaveText('2');
    await expect(page.locator('#rows')).not.toContainText('Juniper Yoga');   // another client's conversation stays theirs
    await row.click();
    await expect(page.locator('#rpane a.btnlink.primary')).toHaveAttribute('href', '/crm.html?project=p1&tab=messages');
  });

  test('inside a client, a conversation that couldn’t be read says so, never "no conversation"', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': SCOPED_CTX(SITE1, 'Harbor Lane Bakery'), '/forms/inbox': { data: { submissions: [] } } } });
    await page.route(/\/functions\/v1\/presence\/portal\/feed/, (route) => route.fulfill(json(CLIENT_OWN_FEED)));
    await page.route(/\/functions\/v1\/presence\/agency\/client-conversation/, (route) => route.fulfill(json({ error: 'read_failed' }, 502)));
    await page.goto(`/inbox.html?client=${SITE1}`);
    await expect(page.locator('#lnotice')).toContainText('your conversation with them');
  });

  test('at studio level the Inbox’s number is what waits, the same 2 Home says', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/portal/feed': STUDIO_FEED, '/forms/inbox': { data: { submissions: [] } }, '/agency/needs-you': NEEDS, '/agency/site-enquiries': { data: { enquiries: [], more: false } } } });
    await page.goto('/inbox.html');
    const row = page.locator('#rows [role=option], #rows .row').filter({ hasText: 'Harbor Lane Bakery' }).first();
    await expect(row).toContainText('Sent you 2 messages');
    await expect(row.locator('.cmbadge')).toHaveText('2');
  });
});

test.describe('806: the other lists open Home’s or feed it', () => {
  test('the bell’s Needs you is Home’s list, and its foot opens Home', async ({ page }) => {
    await openHome(page);
    await page.locator('#dds-bell').click();
    const pop = page.locator('.dds-bell-pop');
    await pop.getByRole('tab', { name: 'Needs you' }).click();
    await expect(pop.locator('.body a.row')).toHaveCount(4);
    await expect(pop.locator('a.foot')).toHaveText('See what needs you on Home →');
    await expect(pop.locator('a.foot')).toHaveAttribute('href', '/agency.html');
  });

  test('Plan my week says how many of its things are on Home’s list, and opens it', async ({ page }) => {
    const WEEK = { data: { today: '2026-12-19', end: '2026-12-25', late: 0, total: 5, partial: false, text: '', on_home: 4,
      days: [{ day: 'late', count: 0 }, { day: '2026-12-19', count: 4 }, { day: '2026-12-20', count: 0 }, { day: '2026-12-21', count: 1 }, { day: '2026-12-22', count: 0 }, { day: '2026-12-23', count: 0 }, { day: '2026-12-24', count: 0 }, { day: '2026-12-25', count: 0 }],
      clients: [{ key: `site:${SITE1}`, site_id: SITE1, client_id: 'c1', name: 'Harbor Lane Bakery', own: false, first: true, why: 'A message to answer', items: [
        { key: 'message:client:c1', kind: 'message', what: 'sent you 2 messages', verb: 'Reply', href: '/crm.html?project=p1&tab=messages', day: null, when: 'today', late_days: 0 }] }] } };
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/agency/week': WEEK } });
    await page.goto('/week.html');
    await expect(page.locator('.intro')).toContainText('4 of these need you now, on Home’s list.');
    await expect(page.locator('#onHome')).toHaveAttribute('href', '/agency.html');
  });

  test('a client’s Do next marks Home’s rows as Home’s, without a Done of its own', async ({ page }) => {
    const ITEMS = [
      { key: 'message:client:c1', source: 'needs', title: 'Sent you 2 messages', sub: 'Today', verb: 'Reply', href: '/crm.html?project=p1&tab=messages', home: true },
      { key: 'search:console', source: 'search', title: 'Connect Google Search Console', sub: 'See what people search to find them.', verb: 'Open', href: `/presence.html?client=${SITE1}#search` },
    ];
    await installApp(page, { api: { '/portal/context': SCOPED_CTX(SITE1, 'Harbor Lane Bakery'), '/crm/record': { data: { identity: { customer_site_id: SITE1 } } } } });
    await page.route(/\/functions\/v1\/presence\/agency\/sites(\/|$|\?)/, (route) => route.fulfill(json({ data: [{ id: SITE1, name: 'Harbor Lane Bakery' }], partial: false })));
    await page.route(/\/functions\/v1\/presence\/agency\/sites\/[^/]+\/do-next(\?|$)/, (route) => route.fulfill(json({ data: { items: ITEMS, more: 0, decided: [] } })));
    await page.goto(`/today.html?client=${SITE1}`);
    const card = page.locator('#do-next');
    await expect(card.locator('.dn-list li')).toHaveCount(2);
    const home = card.locator('.dn-list li').first();
    await expect(home.locator('a.dn-tag')).toHaveAttribute('href', '/agency.html');
    await expect(home.getByRole('button')).toHaveCount(0);
    await expect(home.locator('a.wbtn.main')).toHaveText('Reply');
    await expect(card.locator('.dn-list li').nth(1).getByRole('button', { name: /^Done:/ })).toHaveCount(1);
  });

  test('To-dos says its overdue and due-today ones are on Home’s list too', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/tasks': { data: { items: [{ kind: 'deal_task', id: 't1', title: 'Call about the holiday hours', due: '2026-12-01', for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null }], done: [], now: 1 } } } as never });
    await page.goto('/todos.html');
    await expect(page.locator('#onHome')).toContainText('Your overdue and due-today to-dos are on Home’s list too');
    await expect(page.locator('#onHome a')).toHaveAttribute('href', '/agency.html');
  });

  // review of PR 719, S7: a role whose Home lists no to-dos (a Designer's Home reaches the website only) isn't told they're there
  test('To-dos says nothing of Home’s list where Home lists no to-dos', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/agency/me': { data: { agency: 'Bright Studio', role: 'designer', reach: 'website', plan: 'agency', branding: {}, member_id: 'm3' } }, '/sales/tasks': { data: { items: [{ kind: 'deal_task', id: 't1', title: 'Call about the holiday hours', due: '2026-12-01', for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null }], done: [], now: 1 } } } as never });
    await page.goto('/todos.html');
    await expect(page.getByText('Call about the holiday hours').first()).toBeVisible();
    await expect(page.locator('#onHome')).toHaveCount(0);
  });
});

test.describe('805: on a phone, nothing is cut off', () => {
  test('the Projects list fits the screen', async ({ page }) => {
    test.skip((page.viewportSize()?.width || 0) >= 761, 'phone layout');
    const proj = (n: number, name: string) => ({ id: `p${n}`, name, status: 'active', client_visible: true, target_date: '2027-01-15', client_id: `c${n}`, customer_name: name, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' });
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:projects', 'table'); } catch { /* */ } });
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/projects': { data: [proj(1, 'Harbor Lane Bakery website rebuild'), proj(2, 'Northside Dental booking pages')], is_studio_view: true } } });
    await page.goto('/projects.html');
    await expect(page.locator('.tscroll table tbody tr')).toHaveCount(2);
    const fit = await page.evaluate(() => { const t = document.querySelector('.tscroll') as HTMLElement; return { box: t.scrollWidth - t.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth }; });
    expect(fit.box).toBeLessThanOrEqual(1);
    expect(fit.page).toBeLessThanOrEqual(1);
  });

  test('an amount on Documents stays on one line', async ({ page }) => {
    test.skip((page.viewportSize()?.width || 0) >= 761, 'phone layout');
    const doc = { kind: 'proposal', id: 'dddddddd-2410-4111-8111-000000000001', deal_id: 'deal-1', deal_title: 'Spring menu photos and the new booking pages for the bakery', deal_gone: false, title: 'Proposal', version: 1,
      business: 'Harbor Lane Bakery', person: 'Sam Ortiz', amount_cents: 195000, state: 'out', replaced_by: null, sent_at: '2026-12-10T00:00:00Z', opened_at: null, expires_at: '2027-01-10T00:00:00Z', decided_at: null, created_at: '2026-12-10T00:00:00Z',
      reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: true, view_url: 'https://fn.example/doc/1' };
    await installApp(page, { api: { '/sales/documents': { data: { items: [doc], today: '2026-12-19', partial: false } } } });
    await page.goto('/documents.html');
    const amt = page.locator('.cards .card .amt').first();
    await expect(amt).toHaveText('$1,950');
    // the amount is a flex item, so its box is one rectangle whatever happens inside: count the lines its words take
    const lines = await amt.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set(Array.from(r.getClientRects()).map((x) => Math.round(x.top))).size; });
    expect(lines).toBe(1);
  });
});

// ══ axe, light and dark: Home on a computer and a phone, the other pages on a computer ══
async function axeClean(page: Page) {
  await page.waitForLoadState('networkidle');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(serious.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}
test.describe('round ten pages pass axe', () => {
  test.slow();   // a scan of each page, light and dark, takes longer than a click
  for (const scheme of ['light', 'dark'] as const) {
    test(`Home (${scheme})`, async ({ page }, info) => {
      test.skip(info.project.name === 'tablet', 'a computer and a phone');
      await page.emulateMedia({ colorScheme: scheme });
      await openHome(page);
      await expect(page.locator('#setup .slist a')).toHaveCount(3);
      await axeClean(page);
    });
    test(`Plan my week, To-dos, Monthly care, a client’s Messages and Do next (${scheme})`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-chromium', 'axe once, on desktop');
      await page.emulateMedia({ colorScheme: scheme });
      const WEEK = { data: { today: '2026-12-19', end: '2026-12-25', late: 0, total: 1, partial: false, text: '', on_home: 1,
        days: [{ day: 'late', count: 0 }, { day: '2026-12-19', count: 1 }, { day: '2026-12-20', count: 0 }, { day: '2026-12-21', count: 0 }, { day: '2026-12-22', count: 0 }, { day: '2026-12-23', count: 0 }, { day: '2026-12-24', count: 0 }, { day: '2026-12-25', count: 0 }],
        clients: [{ key: `site:${SITE1}`, site_id: SITE1, client_id: 'c1', name: 'Harbor Lane Bakery', own: false, first: true, why: 'A message to answer', items: [
          { key: 'message:client:c1', kind: 'message', what: 'sent you 2 messages', verb: 'Reply', href: '/crm.html?project=p1&tab=messages', day: null, when: 'today', late_days: 0 }] }] } };
      await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/agency/week': WEEK, '/sales/tasks': { data: { items: [{ kind: 'deal_task', id: 't1', title: 'Call about the holiday hours', due: '2026-12-01', for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null }], done: [], now: 1 } },
        '/sales/care': { data: { ready: true, month: '2026-12-01', rows: [] } }, '/forms/inbox': { data: { submissions: [] } } } as never });
      await page.goto('/week.html');
      await expect(page.locator('#onHome')).toBeVisible();
      await axeClean(page);
      await page.goto('/todos.html');
      await expect(page.locator('#onHome')).toBeVisible();
      await axeClean(page);
      await page.goto('/care.html');
      await expect(page.getByRole('heading', { level: 1, name: 'Monthly care' })).toBeVisible();
      await axeClean(page);
    });
  }
});
