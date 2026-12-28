import { test, expect, type Page } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales 461 and 462. A customer with two jobs: their record listed what they owe on both when it opened, and after any
// save only one job's, because every later read named the one deal the page had picked (461). And Activity was one job's
// history, whichever job was touched last (462). Now a record opened for the customer asks for the customer each time, and
// every line says which job it was on, with the page saying which job its boxes are about. The server's half is
// tests/presence/every_job_462_test.mjs. Every name is made up.
const WS = 'cccccccc-4620-4000-8000-000000000001', OAK = 'cccccccc-4620-4000-8000-000000000002', ROSA = 'cccccccc-4620-4000-8000-000000000003';
const D = (n: number) => `dddddddd-4620-4000-8000-00000000000${n}`;
const PROJECT = 'eeeeeeee-4620-4000-8000-000000000001';
const REBUILD = 'Website rebuild', BOOKING = 'Spring booking page';
const row = (n: number, title: string, over: Record<string, unknown> = {}) => ({ id: D(n), title, name: title, stage: n === 1 ? 'won' : 'proposal', value_cents: 10000 * n, owed_cents: 0, ...over });
const TWO = [row(2, BOOKING), row(1, REBUILD)];

const record = (deals: unknown[] = TWO, on = 1, over: Record<string, unknown> = {}) => ({ data: {
  identity: { contact_id: ROSA, deal_id: D(on), client_id: OAK, customer_site_id: WS, project_id: PROJECT, person_id: ROSA },
  header: { name: 'Oak Bakery', person: 'Rosa Lind', company: 'Oak Bakery', email: 'rosa@example.com', phone: '', status: 'customer' },
  highlights: { value_cents: 10000 * on, stage: on === 1 ? 'won' : 'proposal' },
  sections: { overview: true, messages: true, deal: true, delivery: true, details: true },
  default_tab: 'delivery', canonical: { key: 'client', value: WS }, related_projects: [], related_deals: deals, ...over,
} });
const dealRead = (n: number, title: string) => ({ data: {
  deal: { id: D(n), title, stage: n === 1 ? 'won' : 'proposal', expected_value_cents: 10000 * n, contact_id: ROSA, converted_client_id: n === 1 ? OAK : null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null },
  contact: { id: ROSA, name: 'Rosa Lind', email: 'rosa@example.com' }, proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null,
  retainer_paid: { cents: 0, count: 0, last_at: null },
} });
const line = (id: string, title: string, body: string | null, day: string, job?: string, over: Record<string, unknown> = {}) => ({ id, kind: 'activity', type: 'call', title, body, at: `2026-12-${day}T20:00:00Z`, meta: 'Logged call', href: null, ...(job ? { job } : {}), ...over });
const ITEMS = [
  line('c1', 'You logged a call', 'They want online booking', '24', BOOKING), line('c2', 'You logged a call', 'Talked about the new menu', '23', REBUILD),
  line('c3', 'You logged a call', 'Closed on Mondays', '22'),
  line('e1', 'Proposal sent', null, '21', BOOKING, { kind: 'deal_event', type: 'system', meta: 'Deal', href: `/pipeline.html?deal=${D(2)}` }),
  line('m1', 'The client sent a message', 'The photos are up', '20', REBUILD, { kind: 'message', type: 'message', meta: null }),
];
const due = (kind: string, id: string | null, title: string, day: string, job?: string, href: string | null = null) => ({ kind, id, title, due: day, overdue: day < '2026-12-26', href, ...(job ? { job } : {}) });
const UPCOMING = [
  due('invoice', null, 'Unpaid invoice — Deposit ($30)', '2026-12-16', BOOKING, `/pipeline.html?deal=${D(2)}`),
  due('invoice', null, 'Unpaid invoice — Balance ($60)', '2026-12-19', REBUILD, `/pipeline.html?deal=${D(1)}`),
  due('task', 't1', 'Price the calendar', '2026-12-29', BOOKING, `/pipeline.html?deal=${D(2)}`), due('task', 't2', 'Send a holiday card', '2026-12-30'),
];
const API = (over: Record<string, unknown> = {}) => ({
  '/crm/record': record(), [`/sales/deals/${D(1)}`]: dealRead(1, REBUILD), [`/sales/deals/${D(2)}`]: dealRead(2, BOOKING),
  [`/sales/deals/${D(1)}/tasks`]: { data: [] }, [`/sales/deals/${D(2)}/tasks`]: { data: [] },
  [`/projects/${PROJECT}`]: { data: { project: { id: PROJECT, name: 'Oak Bakery website', status: 'active', client_visible: true }, milestones: [], tasks: [], events: [], deliverables: [], approvals: [], progress: { total: 0, done: 0, pct: 0 } } },
  [`/sales/contacts/${ROSA}`]: { data: { contact: { id: ROSA, name: 'Rosa Lind', company: 'Oak Bakery', email: 'rosa@example.com', phone: '' }, custom_fields: [], deals: [] } },
  [`POST /sales/deals/${D(1)}/activity`]: { data: { ok: true } },
  ...over,
});
/** The history as the server gave it before 462: a deal named, that deal's lines alone. Says what each read asked for. */
async function byWhatIsAsked(page: Page, answer: (q: URLSearchParams, n: number) => { status?: number; body?: unknown } | null = () => null) {
  const asked: URLSearchParams[] = [];
  await page.route('**/functions/v1/presence/crm/activity**', (route) => {
    const q = new URL(route.request().url()).searchParams; asked.push(q);
    const own = answer(q, asked.length), only = q.get('deal') === D(1) ? REBUILD : q.get('deal') === D(2) ? BOOKING : '';
    const mine = <T extends { job?: string }>(list: T[]) => list.filter((x) => !only || !x.job || x.job === only);
    return route.fulfill({ status: own?.status ?? 200, contentType: 'application/json', body: JSON.stringify(own?.body ?? { data: { items: mine(ITEMS), upcoming: mine(UPCOMING), project_id: PROJECT, deal_id: q.get('deal') || D(1), reply_to: `/projects/${PROJECT}/messages`, reply_support_to: null } }) });
  });
  return asked;
}
const band = (page: Page) => page.locator('#upband .uprow');
const logACall = async (page: Page, stays = true) => {
  await page.locator('#composer [data-ct="logcall"]').click();
  await page.locator('#logBody').fill('Asked about the balance');
  await page.locator('#logGo').click();
  if (stays) await expect(page.locator('#logBody')).toHaveValue('');
};

test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-26T20:00:00Z'); });

test.describe('A customer with two jobs: their record', () => {
  for (const [how, address, over] of [
    ['by their website', `client=${WS}`, {}],
    ['by their own address, their website in the Trash', `client_id=${OAK}`, { identity: { ...record().data.identity, customer_site_id: null }, sections: { ...record().data.sections, overview: false }, canonical: { key: 'client_id', value: OAK } }],
  ] as Array<[string, string, Record<string, unknown>]>) {
    test(`opened ${how}, both jobs’ late invoices are still listed after a call is logged`, async ({ page }) => {
      await installApp(page, { api: API({ '/crm/record': record(TWO, 1, over) }) });
      const asked = await byWhatIsAsked(page);
      await page.goto(`/crm.html?${address}`);
      const late = band(page).filter({ hasText: /Unpaid invoice/ });
      await expect(late).toHaveCount(2);
      const before = asked.length;
      await logACall(page);
      await expect.poll(() => asked.length).toBeGreaterThan(before);
      await settled(page);
      await expect(late).toHaveText([/Deposit \(\$30\)/, /Balance \(\$60\)/]);
      await expect(page.locator('#timeline')).toContainText('They want online booking');
      // the same thing is asked for each time: the customer, never one deal of theirs
      expect(asked.map((q) => ['deal', 'project', 'contact'].filter((k) => q.get(k))), 'what each read named').toEqual(asked.map(() => []));
    });
  }

  test('a link that names a deal still asks for that deal, and the read after a save asks the same', async ({ page }) => {
    await installApp(page, { api: API({ '/crm/record': record(TWO, 2), [`POST /sales/deals/${D(2)}/activity`]: { data: { ok: true } } }) });
    const asked = await byWhatIsAsked(page);
    await page.goto(`/crm.html?client=${WS}&deal=${D(2)}`);
    await expect(page.locator('#timeline .ti').first()).toBeVisible();
    await logACall(page);
    await expect.poll(() => asked.length).toBeGreaterThan(1);
    expect(asked.map((q) => q.get('deal'))).toEqual(asked.map(() => D(2)));
  });

  test('when the read after a save fails, it says so: never a shorter list', async ({ page }) => {
    await installApp(page, { api: API({ '/crm/messages': { data: { items: [], reply_to: null, reply_support_to: null } } }) });
    let broken = false;
    await byWhatIsAsked(page, () => (broken ? { status: 502, body: { error: 'read_failed', message: 'We couldn’t load this record’s activity just now.' } } : null));
    await page.goto(`/crm.html?client=${WS}`);
    await expect(band(page)).toHaveCount(4);
    broken = true;
    await logACall(page, false);   // the box it was typed in goes with the read that fails, so there is nothing to see it empty in
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(page.locator('#acard')).toContainText('Couldn’t load this record’s activity just now.');
    broken = false; await again.click();
    await expect(band(page)).toHaveCount(4);
  });

  test('every line of Activity says which job it was on, and what belongs to no job says nothing @layout', async ({ page }) => {
    await installApp(page, { api: API() });
    await byWhatIsAsked(page);
    await page.goto(`/crm.html?client=${WS}`);
    const jobOf = (words: string) => page.locator('#timeline .ti').filter({ hasText: words }).locator('.ti-job');
    await expect(jobOf('They want online booking')).toHaveText('· ' + BOOKING);
    await expect(jobOf('Talked about the new menu')).toHaveText('· ' + REBUILD);
    await expect(jobOf('Proposal sent')).toHaveText('· ' + BOOKING);
    await expect(jobOf('The client sent a message')).toHaveText('· ' + REBUILD);
    await expect(jobOf('Closed on Mondays')).toHaveCount(0);
    // a screen reader hears it with the line, on the line's own button
    await expect(page.getByRole('button', { name: /^You logged a call (· )?Spring booking page/ })).toBeVisible();
    // and what is coming up, its box to tick too
    await expect(band(page).nth(0).locator('.ut')).toHaveText('Unpaid invoice — Deposit ($30) · Spring booking page');
    await expect(page.getByRole('checkbox', { name: 'Mark done: Price the calendar, Spring booking page' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Mark done: Send a holiday card', exact: true })).toBeVisible();
    await expect(band(page).filter({ hasText: 'Send a holiday card' }).locator('a')).toHaveCount(0);
  });

  test('the page says which job its boxes are about, and opens the other one @layout', async ({ page }) => {
    await installApp(page, { api: API() });
    await byWhatIsAsked(page);
    await page.goto(`/crm.html?client=${WS}`);
    const which = page.locator('#whichjob');
    await expect(which).toHaveText('You’re looking at Website rebuild. Their other deal: Spring booking page. Activity shows both.');
    const other = which.getByRole('link', { name: BOOKING });
    const to = new URL((await other.getAttribute('href')) || '', 'https://app.example').searchParams;
    expect([to.get('client'), to.get('deal'), to.get('project')]).toEqual([WS, D(2), null]);
    // the Deal tab's list, by the same names
    await page.getByRole('tab', { name: 'Deal', exact: true }).click();
    await expect(page.locator('#allDeals .rrow .rt')).toHaveText([/^Spring booking page/, /^Website rebuild.*shown above/]);
  });

  // sales item 533: somebody with two deals and no customer yet read as one with a single deal
  test('somebody who isn’t a customer yet has both their deals here too', async ({ page }) => {
    const nobody = { identity: { contact_id: ROSA, deal_id: D(2), client_id: null, customer_site_id: null, project_id: null, person_id: ROSA }, header: { name: 'Rosa Lind', company: '', email: 'rosa@example.com', phone: '', status: 'contact' },
      highlights: { value_cents: 20000, stage: 'proposal', owed_cents: 9000, other_owed_cents: 6000 }, sections: { overview: false, messages: false, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'deal', value: D(2) } };
    await installApp(page, { api: API({ '/crm/record': record([row(2, BOOKING), row(1, REBUILD, { stage: 'proposal' })], 2, nobody) }) });
    const asked = await byWhatIsAsked(page, () => ({ body: { data: { items: ITEMS.slice(0, 3), upcoming: UPCOMING, reply_to: null, reply_support_to: null } } }));
    await page.goto(`/crm.html?deal=${D(2)}`);
    await expect(page.locator('#whichjob')).toHaveText('You’re looking at Spring booking page. Their other deal: Website rebuild. Activity shows both.');
    await page.getByRole('tab', { name: 'Activity', exact: true }).click();
    await expect(page.locator('#timeline .ti-job')).toHaveText(['· ' + BOOKING, '· ' + REBUILD]);
    await expect(band(page).filter({ hasText: /Unpaid invoice/ })).toHaveCount(2);
    await expect(page.locator('#hlpanel')).toContainText('$60 on their other deals');
    expect([asked[0].get('deal'), asked[0].get('contact')]).toEqual([D(2), ROSA]);
    const to = new URL((await page.locator('#whichjob a').getAttribute('href')) || '', 'https://app.example').searchParams;
    expect([to.get('deal'), to.get('contact')]).toEqual([D(1), null]);
  });

  test('two jobs of one name are told apart by the day each was started, at the top, in the list and beside the lines', async ({ page }) => {
    const NAME = 'Rosa Lind — project', A = `${NAME} (Nov 1, 2026)`, B = `${NAME} (Dec 2, 2026)`;
    await installApp(page, { api: API({ '/crm/record': record([row(2, NAME, { name: B }), row(1, NAME, { name: A })]) }) });
    await byWhatIsAsked(page, () => ({ body: { data: { items: [line('c1', 'You logged a call', 'They want online booking', '24', B), line('c2', 'You logged a call', 'Talked about the new menu', '23', A)], upcoming: [], reply_to: null, reply_support_to: null } } }));
    await page.goto(`/crm.html?client=${WS}`);
    await expect(page.locator('#whichjob')).toHaveText(`You’re looking at ${A}. Their other deal: ${B}. Activity shows both.`);
    await expect(page.locator('#timeline .ti-job')).toHaveText(['· ' + B, '· ' + A]);
    await page.getByRole('tab', { name: 'Deal', exact: true }).click();
    await expect(page.locator('#allDeals .rrow .rt')).toHaveText([/Dec 2, 2026/, /Nov 1, 2026/]);
  });

  test('with many deals it names three and counts the rest, which are on the Deal tab', async ({ page }) => {
    const many = [2, 3, 4, 5, 6].map((n) => row(n, `Job ${n}`)).concat([row(1, REBUILD)]);
    await installApp(page, { api: API({ '/crm/record': record(many) }) });
    await byWhatIsAsked(page);
    await page.goto(`/crm.html?client=${WS}`);
    await expect(page.locator('#whichjob')).toHaveText('You’re looking at Website rebuild. Their other deals: Job 2, Job 3, Job 4 and 2 more. Activity shows them all.');
    await page.locator('#whichjob').getByRole('button', { name: '2 more' }).click();
    await expect(page.getByRole('tab', { name: 'Deal', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#allDeals .rrow')).toHaveCount(6);
  });

  test('a customer with one job reads as before', async ({ page }) => {
    await installApp(page, { api: API({ '/crm/record': record([row(1, REBUILD)]) }) });
    await byWhatIsAsked(page, () => ({ body: { data: { items: [line('c2', 'You logged a call', 'Talked about the new menu', '23')], upcoming: [due('invoice', null, 'Unpaid invoice — Balance ($60)', '2026-12-19')], reply_to: null, reply_support_to: null } } }));
    await page.goto(`/crm.html?client=${WS}`);
    await expect(page.locator('#timeline .ti')).toHaveCount(1);
    await expect(page.locator('.ti-job')).toHaveCount(0);
    await expect(page.locator('#whichjob')).toHaveCount(0);
    await expect(band(page).locator('.ut')).toHaveText('Unpaid invoice — Balance ($60)');
  });

  test('at 320 a long job’s name reads whole, and nothing runs off the side @layout', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const LONG = 'Spring booking page with the holiday menu, gift cards and a calendar for the new shop';
    await installApp(page, { api: API({ '/crm/record': record([row(2, LONG), row(1, REBUILD)]) }) });
    await byWhatIsAsked(page, () => ({ body: { data: { items: [line('c1', 'You logged a call', 'They want online booking', '24', LONG), line('e1', 'Proposal sent', null, '21', LONG, { kind: 'deal_event', type: 'system', meta: 'Deal', href: `/pipeline.html?deal=${D(2)}` }), line('m1', 'The client sent a message', 'The photos are up', '20', REBUILD, { kind: 'message', type: 'message', meta: null })], upcoming: [due('task', 't1', 'Price the calendar', '2026-12-29', LONG)], reply_to: null, reply_support_to: null } } }));
    await page.goto(`/crm.html?client=${WS}`);
    const name = page.locator('#timeline .ti-job').first();
    await expect(name).toHaveText('· ' + LONG);
    const n = await name.boundingBox();
    expect(n!.x + n!.width).toBeLessThanOrEqual(320);
    expect(n!.width, 'the name has the width of the line, not a strip beside the label').toBeGreaterThan(110);
    // the link beside it keeps its words together
    const open = page.locator('#timeline .ti-link').first();
    const words = await open.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length; });
    expect(words, 'lines the link’s words stand on').toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('when some of the history can’t be read, the rest shows and it says some is missing, until Try again gets it @layout', async ({ page }) => {
    await installApp(page, { api: API() });
    let broken = true;
    await byWhatIsAsked(page, () => (broken ? { body: { data: { items: ITEMS.slice(0, 1), upcoming: [], partial: true, project_id: PROJECT, deal_id: D(1), reply_to: `/projects/${PROJECT}/messages`, reply_support_to: null } } } : null));
    await page.goto(`/crm.html?client=${WS}`);
    const card = page.locator('#acard'), missing = card.getByText('Some of this couldn’t be loaded just now.');
    await expect(missing).toBeVisible();
    await expect(page.locator('#timeline .ti')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    broken = false; await card.getByRole('button', { name: 'Try again' }).click();
    await expect(band(page)).toHaveCount(4);
    await expect(missing).toHaveCount(0);
  });

  test('…and with nothing of it read, the page never says nothing has happened', async ({ page }) => {
    await installApp(page, { api: API() });
    await byWhatIsAsked(page, () => ({ body: { data: { items: [], upcoming: [], partial: true, project_id: PROJECT, deal_id: D(1), reply_to: `/projects/${PROJECT}/messages`, reply_support_to: null } } }));
    await page.goto(`/crm.html?client=${WS}`);
    await expect(page.locator('#acard')).toContainText('Some of this couldn’t be loaded just now.');
    await expect(page.locator('#acard')).not.toContainText('Nothing here yet');
  });

  test('…and when the page has to put the history together itself, it says some is missing, too', async ({ page }) => {
    await installApp(page, { api: API({ '/crm/record': record([row(1, REBUILD)]), '/crm/timeline': { data: { items: [] } },
      '/crm/messages': { data: { items: [{ id: 'm9', kind: 'message', from: 'client', body: 'The photos are up', created_at: '2026-12-20T20:00:00Z', project_id: PROJECT }], reply_to: null, reply_support_to: null } } }) });
    let broken = true;
    await byWhatIsAsked(page, () => (broken ? { status: 502, body: { error: 'read_failed', message: 'We couldn’t load this record’s activity just now.' } } : null));
    await page.goto(`/crm.html?client=${WS}`);
    const card = page.locator('#acard');
    await expect(card.locator('#timeline')).toContainText('The client sent a message');   // its words are folded under it
    await expect(card).toContainText('Some of this couldn’t be loaded just now.');
    await expect(card).not.toContainText('Replies open once this client has a project');   // they have one: it couldn't be read
    broken = false; await card.getByRole('button', { name: 'Try again' }).click();
    await expect(card).not.toContainText('couldn’t be loaded');
    await expect(card.locator('#timeline')).toContainText('They want online booking');
  });
});

// ── where the same history is read beside the record ──
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
test('the preview on Customers says which job the next step and the latest are on, and asks for the customer', async ({ page }) => {
  await installApp(page, { api: API({ '/portal/context': STUDIO_CTX, '/sales/receivables': { data: { items: [], paid: [], total_cents: 0 } },
    '/studio/customers': { data: [{ client_id: OAK, name: 'Oak Bakery', person_name: 'Rosa Lind', email: 'rosa@example.com', project_id: PROJECT, project_name: 'Oak Bakery website', status: 'active', customer_site_id: WS, open_support: 0, project_count: 1 }] } }) });
  const asked = await byWhatIsAsked(page);
  await page.goto('/customers.html');
  await page.locator('.cust').filter({ hasText: 'Oak Bakery' }).getByRole('button', { name: 'Preview Oak Bakery' }).click();
  const next = page.locator('#cprev .cp-facts > div').filter({ has: page.locator('dt', { hasText: 'Next step' }) }).locator('dd');
  await expect(next).toHaveText('Unpaid invoice — Deposit ($30) · Spring booking page · overdue');
  await expect(page.locator('#cprev .cp-latest li span')).toHaveText(['You logged a call · Spring booking page', 'You logged a call · Website rebuild', 'You logged a call']);
  expect(asked.map((q) => q.get('deal'))).toEqual([null]);
});

test('a conversation in the Inbox says which job each part is about', async ({ page }) => {
  await installApp(page, { api: API({ '/portal/context': STUDIO_CTX, '/service/saved-replies': { data: [] },
    '/notifications': { data: [], unread_count: 0 }, '/portal/feed': { data: { notices: [], pending_approvals: [], last_published: null, enquiries: [], client_messages: [
      { type: 'message', project: 'Oak Bakery website', project_id: PROJECT, client_id: OAK, client: 'Rosa Lind', created_at: '2026-12-20T20:00:00Z', needs_reply: true, count: 1, thread_key: `client:${OAK}`, unread: false, href: `/crm.html?project=${PROJECT}&tab=messages` }] } } }) });
  await byWhatIsAsked(page);
  await page.goto('/inbox.html');
  await page.locator('#rows [role=option]').filter({ hasText: 'Rosa Lind' }).first().click();
  const pane = page.locator('#pbody');
  await expect(pane.locator('.bub .bub-m')).toHaveText(/^Them · .* · Website rebuild$/);
  await expect(pane.locator('.cv-ev').filter({ hasText: 'They want online booking' })).toContainText(BOOKING);
  await expect(pane.locator('.cv-ev').filter({ hasText: 'Closed on Mondays' })).not.toContainText(/Website rebuild|Spring booking page/);
});

test('the preview and the Inbox say when some of it couldn’t be read, beside what could, and get the rest on Try again', async ({ page }) => {
  await installApp(page, { api: API({ '/portal/context': STUDIO_CTX, '/sales/receivables': { data: { items: [], paid: [], total_cents: 0 } }, '/service/saved-replies': { data: [] }, '/notifications': { data: [], unread_count: 0 },
    '/studio/customers': { data: [{ client_id: OAK, name: 'Oak Bakery', person_name: 'Rosa Lind', email: 'rosa@example.com', project_id: PROJECT, project_name: 'Oak Bakery website', status: 'active', customer_site_id: WS, open_support: 0, project_count: 1 }] },
    '/portal/feed': { data: { notices: [], pending_approvals: [], last_published: null, enquiries: [], client_messages: [{ type: 'message', project: 'Oak Bakery website', project_id: PROJECT, client_id: OAK, client: 'Rosa Lind', created_at: '2026-12-20T20:00:00Z', needs_reply: true, count: 1, thread_key: `client:${OAK}`, unread: false, href: `/crm.html?project=${PROJECT}&tab=messages` }] } } }) });
  let broken = true, some = ITEMS.slice(0, 1);
  await byWhatIsAsked(page, () => (broken ? { body: { data: { items: some, upcoming: [], partial: true, project_id: PROJECT, deal_id: D(1), reply_to: `/projects/${PROJECT}/messages`, reply_support_to: null } } } : null));
  await page.goto('/customers.html');
  await page.locator('.cust').filter({ hasText: 'Oak Bakery' }).getByRole('button', { name: 'Preview Oak Bakery' }).click();
  const latest = page.locator('#cprev .cp-latest li'), pv = page.locator('#cprev');
  await expect(latest).toHaveCount(1);
  await expect(pv).toContainText('We couldn’t load all of the latest just now.');
  broken = false; await pv.getByRole('button', { name: 'Try again' }).click();
  await expect(latest).toHaveCount(3);
  await expect(pv).not.toContainText('couldn’t load');
  broken = true;
  await page.goto('/inbox.html');
  await page.locator('#rows [role=option]').filter({ hasText: 'Rosa Lind' }).first().click();
  const pane = page.locator('#pbody'), reply = page.locator('#msgBody');
  await expect(pane).toContainText('Some of this couldn’t be loaded just now.');
  await reply.fill('On its way');
  broken = false; await pane.getByRole('button', { name: 'Try again' }).click();
  await expect(pane.locator('.bub .bub-m')).toHaveCount(1);
  await expect(pane).not.toContainText('couldn’t be loaded');
  await expect(reply).toHaveValue('On its way');   // what was being typed stays
  // …and with nothing of it read, never "nothing here yet"
  broken = true; some = [];
  await page.reload();
  await page.locator('#rows [role=option]').filter({ hasText: 'Rosa Lind' }).first().click();
  await expect(pane).toContainText('Couldn’t load this conversation just now');
});
