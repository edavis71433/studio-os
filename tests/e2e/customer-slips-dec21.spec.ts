import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';

// Small slips with customers (sales items 376 and 377, Dec 21 2026), the pages' part. The server's part is in
// tests/presence/customer_slips_377_test.mjs and never_sent_part_paid_376_test.mjs. Every name is made up.
type Body = Record<string, unknown>;
const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });

const CID = 'cccccccc-3770-4377-8377-cccccccccccc';
const P1 = 'aaaaaaaa-3770-4377-8377-000000000001', P2 = 'aaaaaaaa-3770-4377-8377-000000000002';
const customer = (over: Body = {}) => ({ data: {
  client_id: CID, business_name: 'Harbor Bakery', person: { name: 'Ivy Moss', email: 'ivy@harbor.example', company: '' },
  people: [{ id: P1, name: 'Ivy Moss', email: 'ivy@harbor.example', good_to_know: 'Likes texts.' }, { id: P2, name: 'Sam Lee', email: 'sam@harbor.example', good_to_know: 'Pays by check.' }],
  open_deals: [{ id: 'd1', title: 'A second site' }],
  website: { state: 'ours', site_id: 's1', address: null, live: true, last_published_at: null, in_trash: false },
  portal: { state: 'joined', email: 'ivy@harbor.example', invited_at: null, seen_at: null },
  offers: { create_website: false, invite: false, invite_again: false, delete: true, can_manage_sites: true }, ...over,
} });
const record = { data: {
  identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null, person_id: P1 },
  header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'customer' },
  highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false },
  default_tab: 'details', canonical: { key: 'client_id', value: CID }, related_projects: [], related_deals: [],
} };
const openCustomer = async (page: Page, over: Body = {}) => {
  const saved: Array<{ id: string; body: Body }> = [];
  await installApp(page, { api: {
    '/crm/record': record, '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
    '/sales/stages': { data: { chances: {} } }, [`/sales/customers/${CID}`]: customer(),
    [`/sales/contacts/${P1}`]: { data: { contact: { id: P1, name: 'Ivy Moss', good_to_know: 'Likes texts.' }, deals: [] } },
    [`PATCH /sales/contacts/${P2}`]: (b: Body) => { saved.push({ id: P2, body: b }); return { data: { id: P2, good_to_know: b.good_to_know } }; }, ...over,
  } as never });
  await page.goto(`/crm.html?client_id=${CID}`);
  await expect(page.locator('#custsteps .cs-row, #pagehead').first()).toBeVisible();
  return saved;
};

test.describe('377: small slips with customers', () => {
  test('everyone’s Good to know shows on a customer’s page, and a second person’s can be changed', async ({ page }) => {
    const saved = await openCustomer(page);
    const boxes = page.locator('section.gtk');
    await expect(boxes).toHaveCount(2);
    await expect(boxes.nth(0)).toContainText('Likes texts.');
    await expect(boxes.nth(1).getByRole('heading')).toHaveText('Good to know about Sam');
    await expect(boxes.nth(1)).toContainText('Pays by check.');
    await boxes.nth(1).getByRole('button', { name: 'Edit: good to know about Sam' }).click();
    const ta = boxes.nth(1).locator('textarea');
    await expect(ta).toBeFocused();
    await ta.fill('Pays by check, always late.');
    await boxes.nth(1).getByRole('button', { name: 'Save' }).click();
    await expect(boxes.nth(1).locator('.gtk-t')).toHaveText('Pays by check, always late.');
    expect(saved).toEqual([{ id: P2, body: { good_to_know: 'Pays by check, always late.' } }]);
    await expect(boxes.nth(0)).toContainText('Likes texts.');
  });

  test('Delete customer says their open deal stays on the board', async ({ page }) => {
    await openCustomer(page);
    if (await page.locator('#act-more').isVisible()) await page.locator('#act-more').click();
    await page.getByRole('button', { name: 'Delete customer…' }).or(page.getByRole('menuitem', { name: 'Delete customer…' })).first().click();
    await expect(page.locator('#custDelDlg')).toContainText('Their open deal, “A second site”, stays on your Pipeline.');
  });

  test('Add a customer: a long name never cuts off Open', async ({ page }) => {
    const LONG = 'Bartholomew Featherstonehaugh-Montgomery of the Harborside Community Bakery Cooperative';
    await page.setViewportSize({ width: 390, height: 844 });   // where it was cut off
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/people/check'), (r: Route) => r.fulfill(json({ data: { matches: [{ id: P1, name: LONG, email: 'bart@harbor.example', reasons: ['same email'], score: 1 }] } })));
    await page.goto('/customers.html');
    await page.locator('#addCust').click();
    await page.locator('#cu-name').fill('Pat');
    await page.locator('#cu-email').fill('bart@harbor.example');
    await page.locator('#cu-submit').click();
    const open = page.locator('#cust-same').getByRole('link', { name: 'Open ' + LONG });
    await expect(open).toBeVisible();
    const fits = await open.evaluate((el) => { const a = el.getBoundingClientRect(), b = document.querySelector('#custDlg')!.getBoundingClientRect(); return a.left >= b.left && a.right <= b.right && el.scrollWidth <= el.clientWidth + 1; });
    expect(fits).toBe(true);
  });

  const project = async (page: Page, portal: Body, status = 'active') => {
    await installApp(page, { api: {
      '/projects': { data: [{ id: 'p1', name: 'Harbor Bakery website', status, client_visible: true, client_id: 'c-harbor' }], is_studio_view: true },
      '/projects/progress': { data: {} }, '/studio/customers': { data: [{ client_id: 'c-harbor', name: 'Harbor Bakery', person_name: 'Ivy Moss', customer_site_id: null, status: 'active' }] },
      '/projects/p1': { data: { project: { id: 'p1', name: 'Harbor Bakery website', status, client_visible: true, client_id: 'c-harbor' }, milestones: [], tasks: [], steps: [], step_count: { done: 0, total: 0, pct: 0 }, checklist: [], deliverables: [], approvals: [], events: [], progress: { pct: 0, done: 0, total: 0 }, is_studio_view: true } },
      '/projects/p1/report': { data: { summary: { progress: { pct: 0, done: 0, total: 0 }, pending_approvals: 1, shared_files: 0 } } },
      '/projects/p1/asks': { data: [] }, '/projects/p1/messages': { data: [] }, '/projects/p1/client-messages': { data: [], customer: { name: 'Harbor Bakery' } }, '/projects/templates': { data: { builtin: [], saved: [] } }, '/support': { data: [] },
      '/sales/customers/c-harbor': { data: { client_id: 'c-harbor', business_name: 'Harbor Bakery', website: { state: 'none' }, portal, offers: {} } },
      'POST /projects/p1/tasks': (b: Body) => ({ data: { id: 't9', status: 'todo', ...b } }),
    } as never });
    await page.goto('/projects.html?project=p1');
    await expect(page.locator('#dtitle')).toHaveText('Harbor Bakery website');
  };
  for (const [name, portal, words] of [
    ['no email and never invited', { state: 'none', email: '' }, 'They can’t see it until they’re invited to their portal or have an email.'],
    ['an email, never invited', { state: 'none', email: 'ivy@harbor.example' }, 'It goes to their email. They haven’t been invited to their portal yet.'],
    ['on their portal', { state: 'joined', email: 'ivy@harbor.example' }, 'They’ll see it on their Home and get an email.'],
  ] as Array<[string, Body, string]>) test('a to-do for a client says what will really happen: ' + name, async ({ page }) => {
    await project(page, portal);
    await page.locator('#addStepBtn').click();
    await page.locator('#sf-title').fill('Send the menu');
    await page.locator('#sf-who-client').check();
    await expect(page.locator('#sf-who-note')).toHaveText(words);
    await page.locator('#sfAdd').click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Step added. ' + words }).first()).toBeVisible();
  });

  test('a finished project waits on nobody', async ({ page }) => {
    await project(page, { state: 'joined', email: 'ivy@harbor.example' }, 'complete');
    await expect(page.locator('.hl').filter({ hasText: 'Waiting on them' }).locator('.hl-v')).toHaveText('Nothing');
  });
});
