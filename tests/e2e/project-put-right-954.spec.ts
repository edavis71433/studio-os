import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { headerAction } from './helpers/page-header';
import { smallTargets, say } from './helpers/tap-walk';

// Builder item 954 (Dec 22 2026): a project couldn't be put right once it was made. Its page showed
// "Target date —" and pressing it did nothing, though the date is what the client's portal counts down
// to and what the Projects calendar is made of; Start building never asked for one; and a project made
// by mistake could be neither hidden from the client nor deleted. Now the date is pressed and changed on
// the project's page, Start building asks for one (never required), and ⋯ holds Hide from the client and
// Delete, each with Undo. The pretend studio below keeps what it is sent, so a page that only looks
// right fails. Names are made up.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* a page that never quiets is the test's own failure */ }); });

const NOW = '2026-12-22T18:00:00Z';
const P = (n: number) => `95400000-0000-4000-8000-00000000000${n}`;
const SITE = P(1), HARBOR = P(2), LABELS = P(3);
type Row = Record<string, unknown> & { id: string };
type Sent = [method: string, path: string, body: unknown];
const ROWS = (): Row[] => [
  { id: SITE, name: 'Juniper Floral website', status: 'active', client_visible: true, client_id: 'c-juniper', deal_id: 'd-juniper', start_date: null, target_date: null, updated_at: '2026-12-20T00:00:00Z' },
  { id: HARBOR, name: 'Harbor Dental refresh', status: 'active', client_visible: true, client_id: 'c-harbor', deal_id: null, start_date: null, target_date: '2027-01-08', updated_at: '2026-12-19T00:00:00Z' },
  { id: LABELS, name: 'Shelf labels', status: 'active', client_visible: false, client_id: null, deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-18T00:00:00Z' },
];
const step = (o: Row) => ({ kind: 'task', owner: 'studio', state: 'todo', status: 'todo', due_date: null, overdue: false, client_visible: false, phase: null, standard: null, ticks_itself: false, client_may_tick: false, ...o });
const FULL = { files: 3, asks: 2, messages: 14, steps: 2, invoices: 1 };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const presence = (path: string) => (u: URL) => u.pathname.endsWith('/functions/v1/presence' + path);

/** The studio's Projects, stood in: what a page saves changes what it reads next. */
async function open(page: Page, o: { at?: string; contents?: unknown; signedOut?: boolean } = {}) {
  const rows = ROWS(), gone = new Set<string>(), sent: Sent[] = [];
  const api: Record<string, unknown> = {
    '/projects': () => ({ data: rows.filter((r) => !gone.has(r.id)), is_studio_view: true }),
    '/projects/progress': { data: {
      [SITE]: { progress: { pct: 50, done: 1, total: 2 }, pending_approvals: 1, stage: 'design', next: { title: 'Say yes to the logo', theirs: true, due_date: null }, waiting: { kind: 'approval', title: 'Stacked logo' }, overdue: 0 },
      [HARBOR]: { progress: { pct: 80, done: 8, total: 10 }, pending_approvals: 0, stage: 'review', next: { title: 'Check the forms', theirs: false, due_date: null }, waiting: null, overdue: 0 },
      [LABELS]: { progress: { pct: 0, done: 0, total: 1 }, pending_approvals: 0, stage: null, next: { title: 'Call the printer', theirs: false, due_date: null }, waiting: null, overdue: 0 },
    } },
    '/studio/customers': { data: [
      { client_id: 'c-juniper', name: 'Juniper Floral Co.', person_name: 'Ivy Chen', customer_site_id: 'site-juniper', status: 'active' },
      { client_id: 'c-harbor', name: 'Harbor Dental', person_name: 'Marcus Bell', customer_site_id: null, status: 'active' },
    ] },
    '/sales/customers/c-juniper': { data: { client_id: 'c-juniper', business_name: 'Juniper Floral Co.', portal: { state: 'joined', email: 'ivy@juniper.example' } } },
    '/sales/customers/c-harbor': { data: { client_id: 'c-harbor', business_name: 'Harbor Dental', portal: { state: 'joined', email: 'marcus@harbor.example' } } },
    '/support': { data: [] },
  };
  for (const r of rows) {
    const at = '/projects/' + r.id;
    api['GET ' + at] = () => ({ data: {   // a key with no method would answer the saves to this address too
      project: r, milestones: [], tasks: [], approvals: [], events: [], checklist: [],
      steps: [step({ id: 's1', title: 'Say yes to the logo', owner: 'client', state: 'waiting', client_visible: true }), step({ id: 's2', title: 'Write the about page' })],
      step_count: { done: 0, total: 2, pct: 0 },
      deliverables: [{ id: 'f1', title: 'Stacked logo', status: 'shared', client_visible: true }],
      is_studio_view: true,
    } });
    api[at + '/report'] = { data: { summary: { progress: { pct: 50, done: 1, total: 2 }, pending_approvals: r.id === SITE ? 1 : 0, shared_files: 3 } } };
    api['GET ' + at + '/messages'] = { data: [{ id: 'm1', author_kind: 'client', audience: 'client', body: 'The blue one, please.', created_at: '2026-12-20T00:00:00Z' }] };
    api[at + '/client-messages'] = { data: [], customer: null };
    api[at + '/asks'] = { data: [{ id: 'a1', kind: 'ok', title: 'Stacked logo', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-12-19T00:00:00Z', answered_at: null, answer: '' }] };
    api[at + '/contents'] = { data: o.contents === undefined ? FULL : o.contents };
    api['PATCH ' + at] = (b: Record<string, unknown>) => { sent.push(['PATCH', at, b]); Object.assign(r, b); return { data: r }; };
    api['DELETE ' + at] = () => { sent.push(['DELETE', at, null]); gone.add(r.id); return { data: { deleted: true, id: r.id, name: r.name, days: 30 } }; };
    api['POST ' + at + '/restore'] = () => { sent.push(['POST', at + '/restore', null]); gone.delete(r.id); return { data: { restored: true, id: r.id, name: r.name } }; };
    api['POST ' + at + '/messages'] = (b: Record<string, unknown>) => { sent.push(['POST', at + '/messages', b]); return { data: { id: 'm2', author_kind: 'staff', ...b } }; };
  }
  await pinClock(page, NOW);
  await installApp(page, { api: api as never });
  await page.goto(o.at || '/projects.html?project=' + SITE);
  return { rows, sent };
}
const title = (page: Page) => page.locator('#dtitle');
const toast = (page: Page, words: string) => page.locator('.dds-toast', { hasText: words });
const card = (page: Page, id: string) => page.locator(`#list [data-id="${id}"]`);
const more = (page: Page) => page.locator('#projMore > summary');
async function pick(page: Page, words: string) { await more(page).click(); await page.locator('#projMore').getByRole('button', { name: words }).click(); }
const ask = (page: Page) => page.locator('dialog.dds-dlg');

test.describe('954: the target date', () => {
  test('is pressed and set on the project’s page, changed, and cleared, each with Undo @touch', async ({ page }) => {
    const { sent } = await open(page);
    const tile = page.locator('#dateBtn'), form = page.locator('#tplForm form'), box = form.getByLabel('Target date');
    await expect(tile).toHaveText('Set a date');
    await tile.click();
    await expect(box).toBeFocused();
    await expect(form).toContainText('They see it in their portal, and it goes on the Projects calendar.');
    await expect(form.getByRole('button', { name: 'Clear the date' })).toHaveCount(0);   // nothing to clear yet
    await box.fill('2026-12-30');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(tile).toHaveText('Dec 30, 2026');
    await expect(tile).toBeFocused();   // back where the press began
    expect(sent).toEqual([['PATCH', '/projects/' + SITE, { target_date: '2026-12-30' }]]);   // the date, and nothing else
    await toast(page, 'Target date set to Dec 30, 2026.').getByRole('button', { name: 'Undo' }).click();
    await expect(tile).toHaveText('Set a date');
    expect(sent[1]).toEqual(['PATCH', '/projects/' + SITE, { target_date: null }]);
  });

  test('a date that is there can be cleared, and Undo puts it back', async ({ page }) => {
    const { sent } = await open(page, { at: '/projects.html?project=' + HARBOR });
    const tile = page.locator('#dateBtn'), form = page.locator('#tplForm form');
    await expect(tile).toHaveText('Jan 8, 2027');
    await tile.click();
    await expect(form.getByLabel('Target date')).toHaveValue('2027-01-08');
    await form.getByRole('button', { name: 'Clear the date' }).click();
    await expect(tile).toHaveText('Set a date');
    await toast(page, 'Target date cleared.').getByRole('button', { name: 'Undo' }).click();
    await expect(tile).toHaveText('Jan 8, 2027');
    expect(sent.map((s) => s[2])).toEqual([{ target_date: null }, { target_date: '2027-01-08' }]);
  });

  test('left as it was, it sends nothing; Cancel goes back to the date; a save that fails keeps what was typed', async ({ page }) => {
    const { sent } = await open(page, { at: '/projects.html?project=' + HARBOR });
    const tile = page.locator('#dateBtn'), form = page.locator('#tplForm form'), box = form.getByLabel('Target date');
    await tile.click();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toHaveCount(0);
    await expect(tile).toBeFocused();
    await tile.click();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toHaveCount(0);
    await expect(tile).toBeFocused();
    expect(sent).toEqual([]);
    await page.route(presence('/projects/' + HARBOR), (route: Route) => (route.request().method() === 'PATCH' ? route.fulfill(json({ error: 'write_failed' }, 502)) : route.fallback()));
    await tile.click();
    await box.fill('2027-02-02');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.dds-toast.err')).toBeVisible();
    await expect(box).toHaveValue('2027-02-02');
    await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
    await expect(tile).toHaveText('Jan 8, 2027');
  });

  test('the board and the calendar carry it at once, and Undo from there takes it off again', async ({ page }) => {
    const { sent } = await open(page);
    await page.locator('#dateBtn').click();
    await page.locator('#tplForm').getByLabel('Target date').fill('2026-12-30');
    await page.locator('#tplForm').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#dateBtn')).toHaveText('Dec 30, 2026');
    await page.locator('#closeDetail').click();
    await expect(card(page, SITE)).toContainText('Due Dec 30');
    await toast(page, 'Target date set to').getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, SITE)).toContainText('No date yet');
    expect(sent.map((s) => s[2])).toEqual([{ target_date: '2026-12-30' }, { target_date: null }]);
    await card(page, SITE).click();
    await page.locator('#dateBtn').click();
    await page.locator('#tplForm').getByLabel('Target date').fill('2026-12-29');
    await page.locator('#tplForm').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#dateBtn')).toHaveText('Dec 29, 2026');
    await page.locator('#closeDetail').click();
    await (await headerAction(page, '#dispCal')).click();   // on a phone it waits behind the header's ⋯
    await expect(page.locator('#calTitle')).toHaveText('December 2026');
    await expect(page.locator(`.cal [data-open="${SITE}"]:visible`)).toHaveCount(1);
  });
});

test.describe('954: Hide from the client', () => {
  test('says so on the page, and nothing there offers to send them anything @touch', async ({ page }) => {
    const { sent } = await open(page);
    await expect(page.locator('#askClient')).toBeVisible();
    const waits = page.locator('.sstate.waiting, .astate.waiting, #askCount').filter({ visible: true });   // a step, an ask, and the count beside "Asked of them"
    await expect(waits).toHaveText(['Waiting on them', '1 waiting', 'Waiting']);
    await pick(page, 'Hide from the client');
    const note = page.locator('#hiddenNote');
    await expect(note).toContainText('Hidden from the client');
    await expect(note).toContainText('Juniper Floral Co. can’t see this project in their portal');
    await expect(page.locator('.rec-sub .tag')).toHaveText('Hidden from them');
    expect(sent).toEqual([['PATCH', '/projects/' + SITE, { client_visible: false }]]);
    await expect(note.getByRole('button', { name: 'Show it to them' })).toBeFocused();
    // what asks them for something is put away
    await expect(page.locator('#askClient')).toHaveCount(0);
    await expect(page.locator('.hl', { hasText: 'Waiting on them' })).toContainText('Nothing');
    await expect(waits, 'and nothing below says it waits on them').toHaveCount(0);
    await page.locator('#addFile').click();
    await expect(page.locator('#dlForm').getByLabel('File name')).toBeVisible();
    await expect(page.locator('#dlForm').getByText('Needs their OK')).toHaveCount(0);
    await page.locator('#addStepBtn').click();
    await expect(page.locator('#sf-title')).toBeVisible();
    await expect(page.locator('.sf-who')).toBeHidden();
    await page.locator('[data-step="s2"] summary').click();
    await expect(page.locator('[data-step="s2"]').getByRole('button', { name: 'The client does it' })).toBeHidden();
    // a message is a note for the team, and says so before it is sent
    await expect(page.locator('#msgForm')).toContainText('this is a note for your team');
    await expect(page.locator('#mm-internal')).toBeHidden();
    await page.locator('#msgForm textarea').fill('Ivy asked us to wait until January.');
    await page.locator('#msgForm').getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual(['POST', '/projects/' + SITE + '/messages', { body: 'Ivy asked us to wait until January.', audience: 'internal' }]);
  });

  test('brought back without its customer, who is gone for good: the page says so, and offers nobody to show it to (sales item 501)', async ({ page }) => {
    const at = '/projects/' + SITE;
    await open(page, { at: '/projects.html' });
    await page.route(presence(at), async (route: Route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      await route.fulfill(json({ data: { project: { id: SITE, name: 'Juniper Floral website', status: 'active', client_visible: false, client_id: '99999999-9999-4999-8999-999999999501', target_date: null, updated_at: '2026-12-20T00:00:00Z' }, milestones: [], tasks: [], events: [], deliverables: [], approvals: [], progress: 0, steps: [], step_count: { done: 0, total: 0, pct: 0 }, checklist: [], is_studio_view: true, customer_saas: null, customer_gone: true } }));
    });
    await card(page, SITE).click();
    await expect(page.locator('#hiddenNote')).toHaveText('Its customer is gone for good. Only your studio sees this project, and no email about it goes to them.');
    await expect(page.locator('#showProj')).toHaveCount(0);
    await expect(page.locator('#askClient')).toHaveCount(0);
    await expect(page.locator('#renameProj')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Customer record' }), 'there is no record left to open').toHaveCount(0);
    await more(page).click();
    await expect(page.locator('#projMore .smore-b').getByRole('button')).toHaveText(['Delete project']);
  });

  test('it waits on nobody while hidden, on the board and in the list; shown again, all of it is back', async ({ page }) => {
    const { sent } = await open(page, { at: '/projects.html' });
    await expect(card(page, SITE)).toContainText('Waiting on Ivy');
    await card(page, SITE).click();
    await pick(page, 'Hide from the client');
    await expect(page.locator('#hiddenNote')).toBeVisible();
    await page.locator('#closeDetail').click();
    await expect(card(page, SITE)).not.toContainText('Waiting on');
    await expect(card(page, SITE)).toContainText('Hidden from them');
    await expect(page.locator('#filters [data-view="waiting"]')).toHaveCount(0);   // nobody is waited on now
    await (await headerAction(page, '#dispTable')).click();
    await expect(card(page, SITE)).toContainText('Hidden from them');
    await expect(card(page, SITE)).not.toContainText('1 waiting');
    await expect(card(page, LABELS)).toContainText('internal');   // for nobody, as before
    await card(page, SITE).locator('.rowlink').press('Enter');   // the keyboard's way in: on a phone the header's sheet is still open
    await page.locator('#showProj').click();
    await expect(page.locator('#hiddenNote')).toHaveCount(0);
    await expect(toast(page, 'Shown to the client.')).toBeVisible();
    await expect(page.locator('#askClient')).toBeVisible();
    await expect(page.locator('#mm-internal')).toBeVisible();
    await page.locator('#closeDetail').click();
    await expect(card(page, SITE)).toContainText('1 waiting');
    expect(sent.map((s) => s[2])).toEqual([{ client_visible: false }, { client_visible: true }]);
  });

  test('Undo shows it again, and what was half typed to them is still there', async ({ page }) => {
    const { sent } = await open(page);
    await page.locator('#msgForm textarea').fill('Half a thought');
    await pick(page, 'Hide from the client');
    await expect(page.locator('#hiddenNote')).toBeVisible();
    await toast(page, 'Hidden from the client.').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#hiddenNote')).toHaveCount(0);
    await expect(page.locator('#msgForm textarea')).toHaveValue('Half a thought');
    expect(sent.map((s) => s[2])).toEqual([{ client_visible: false }, { client_visible: true }]);
  });

  test('a hide that fails leaves it shown, and says so; a project for nobody has none to press', async ({ page }) => {
    await open(page);
    await page.route(presence('/projects/' + SITE), (route: Route) => (route.request().method() === 'PATCH' ? route.fulfill(json({ error: 'write_failed' }, 502)) : route.fallback()));
    await pick(page, 'Hide from the client');
    await expect(page.locator('.dds-toast.err')).toBeVisible();
    await expect(page.locator('#hiddenNote')).toHaveCount(0);
    await expect(page.locator('#askClient')).toBeVisible();
    await page.locator('#closeDetail').click();
    await expect(card(page, SITE)).toContainText('Waiting on Ivy');
    await card(page, LABELS).click();
    await expect(title(page)).toHaveText('Shelf labels');
    await more(page).click();
    await expect(page.locator('#projMore').getByRole('button')).toHaveText(['Delete project']);
  });
});

test.describe('954: Delete', () => {
  test('says what is on it first; Cancel leaves everything be @touch', async ({ page }) => {
    const { sent } = await open(page);
    await pick(page, 'Delete project');
    await expect(ask(page)).toBeVisible();
    await expect(ask(page).locator('.dlg-t')).toHaveText('Delete “Juniper Floral website”?');
    const words = ask(page).locator('.dlg-d');
    await expect(words).toContainText('On it: 3 files, 2 things asked of them, 14 messages, 2 steps and 1 invoice.');
    await expect(words).toContainText('None of that is deleted');
    await expect(words).toContainText('from Recently deleted for 30 days');
    await expect(ask(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await ask(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(more(page)).toBeFocused();
    expect(sent).toEqual([]);
    await expect(title(page)).toHaveText('Juniper Floral website');
  });

  test('it leaves the board at once, and Undo brings it back', async ({ page }) => {
    const { sent } = await open(page);
    await pick(page, 'Delete project');
    await ask(page).getByRole('button', { name: 'Delete project' }).click();
    await expect(page.locator('#listWrap')).toBeVisible();
    await expect(card(page, SITE)).toHaveCount(0);
    await expect(card(page, HARBOR)).toBeVisible();
    expect(new URL(page.url()).searchParams.get('project')).toBeNull();
    await toast(page, '“Juniper Floral website” is deleted.').getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, SITE)).toBeVisible();
    await expect(toast(page, '“Juniper Floral website” is back.')).toBeVisible();
    expect(sent).toEqual([['DELETE', '/projects/' + SITE, null], ['POST', '/projects/' + SITE + '/restore', null]]);
  });

  test('nothing on it: said as it is, for a project of the studio’s own', async ({ page }) => {
    await open(page, { at: '/projects.html?project=' + LABELS, contents: { files: 0, asks: 0, messages: 0, steps: 0, invoices: 0 } });
    await pick(page, 'Delete project');
    await expect(ask(page).locator('.dlg-d')).toContainText('Nothing is on it yet. It leaves Projects. You can bring it back');
    await expect(ask(page).locator('.dlg-d')).not.toContainText('portal');
    await ask(page).getByRole('button', { name: 'Cancel' }).click();
  });

  for (const [what, answer] of [['a read that fails', json({ error: 'read_failed', message: 'We couldn’t check what’s on this project just now. Try again in a moment.' }, 502)], ['an older server, which has no such read', json({ error: 'not_found' }, 404)], ['an answer with no numbers in it', json({ data: {} })]] as const) {
    test(`what is on it isn’t known (${what}): nothing is offered or deleted, and it says so`, async ({ page }) => {
      const { sent } = await open(page);
      await page.route(presence('/projects/' + SITE + '/contents'), (route: Route) => route.fulfill(answer));
      await pick(page, 'Delete project');
      await expect(toast(page, 'We couldn’t check what’s on this project just now, so it wasn’t deleted.')).toBeVisible();
      await expect(ask(page)).toHaveCount(0);
      expect(sent).toEqual([]);
    });
  }

  test('a delete the server refuses leaves the project open, and says why', async ({ page }) => {
    await open(page);
    await page.route(presence('/projects/' + SITE), (route: Route) => (route.request().method() === 'DELETE' ? route.fulfill(json({ error: 'write_failed', message: 'We couldn’t delete that project just now. Try again in a moment.' }, 502)) : route.fallback()));
    await pick(page, 'Delete project');
    await ask(page).getByRole('button', { name: 'Delete project' }).click();
    await expect(toast(page, 'We couldn’t delete that project just now.')).toBeVisible();
    await expect(title(page)).toHaveText('Juniper Floral website');
    await page.locator('#closeDetail').click();
    await expect(card(page, SITE)).toBeVisible();
  });

  test('the address of a project that was deleted says where to find it', async ({ page }) => {
    await open(page, { at: '/projects.html' });
    await page.route(presence('/projects/' + SITE), (route: Route) => route.fulfill(json({ error: 'not_found' }, 404)));
    await card(page, SITE).click();
    await expect(page.locator('#detailInner')).toContainText('This project isn’t here. If it was deleted in the last 30 days');
    await expect(page.locator('#detailInner').getByRole('link', { name: 'Recently deleted' })).toHaveAttribute('href', '/recently-deleted.html');
  });
});

test.describe('954: Start building asks for a target date', () => {
  type Convert = { target_date?: string };
  const start = async (page: Page, mode: 'deal' | 'customer', saved: (b: Convert) => unknown) => {
    const sent: Convert[] = [];
    await pinClock(page, NOW);
    await installApp(page, { api: { 'POST /sales/deals/d-954/convert': (b: Convert) => { sent.push(b); return { data: { converted: true, client_id: 'c-juniper', project_id: SITE, site_id: null, target_date: saved(b) } }; } } as never });
    await page.goto('/customers.html');
    await page.waitForFunction(() => !!(window as any).ddsAddCustomer?.start && !!(window as any).ddsApi);
    await page.evaluate((mode) => {
      const w = window as any;
      w.ddsAddCustomer.start({ request: (method: string, path: string, body: unknown) => w.ddsApi(path, { method, body }), toast: w.ddsToast, mode, deal_id: 'd-954', client_id: mode === 'customer' ? 'c-juniper' : '', name: 'Juniper Floral Co.', email: '', has: {} });
    }, mode);
    await expect(page.locator('#startDlg')).toBeVisible();
    return sent;
  };
  const box = (page: Page) => page.locator('#startDlg');

  test('never required: left empty, nothing about it is sent or said', async ({ page }) => {
    const sent = await start(page, 'deal', () => null);
    await expect(box(page).getByLabel('Target date (optional)')).toBeVisible();
    await box(page).getByRole('button', { name: 'Start building' }).click();
    await expect(box(page).locator('#st-done')).toContainText('is your customer');
    await expect(box(page).locator('#st-done')).not.toContainText('date');
    expect(sent).toEqual([{}]);
  });

  test('given, it goes with the project, and the box says it was saved', async ({ page }) => {
    const sent = await start(page, 'deal', (b) => b.target_date);
    await box(page).getByLabel('Target date (optional)').fill('2027-01-20');
    await box(page).getByRole('button', { name: 'Start building' }).click();
    await expect(box(page).locator('#st-done')).toContainText('The target date is Jan 20, 2027.');
    await expect(box(page).getByLabel('Target date (optional)')).toBeHidden();   // done: nothing is left to fill in
    expect(sent).toEqual([{ target_date: '2027-01-20' }]);
  });

  test('a date that wasn’t saved is said, never passed off as done', async ({ page }) => {
    await start(page, 'deal', () => null);   // as an older server answers, or one whose project had its own
    await box(page).getByLabel('Target date (optional)').fill('2027-01-20');
    await box(page).getByRole('button', { name: 'Start building' }).click();
    await expect(box(page).locator('#st-done li.bad')).toHaveText('The target date wasn’t saved. Set it on the project’s page.');
  });

  test('a customer’s box, which starts no project, doesn’t ask', async ({ page }) => {
    await start(page, 'customer', () => null);
    await expect(box(page).getByLabel(/Target date/)).toHaveCount(0);
  });
});

test.describe('954: a deleted project in Recently deleted', () => {
  const ago = (days: number) => new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
  const LISTED = (over: Record<string, unknown> = {}) => ({ data: { days: 30, partial: [], deals: [], contacts: [], todos: [], projects: [{ id: SITE, name: 'Juniper Floral website', customer: 'Juniper Floral Co.', deleted_at: ago(2) }, { id: LABELS, name: 'Shelf labels', customer: '', deleted_at: ago(5) }], ...over } });
  const list = async (page: Page, answer: unknown, api: Record<string, unknown> = {}) => {
    await pinClock(page, NOW);
    await installApp(page, { api: { '/sales/deleted': answer, ...api } as never });
    await page.goto('/recently-deleted.html');
  };

  test('is listed with whose it was, and Restore puts it back on Projects', async ({ page }) => {
    const sent: string[] = [];
    await list(page, LISTED(), { [`POST /projects/${SITE}/restore`]: () => { sent.push('restore'); return { data: { restored: true, id: SITE, name: 'Juniper Floral website' } }; } });
    const rows = page.locator('.drow');
    await expect(rows.locator('.dt')).toHaveText(['Juniper Floral website', 'Shelf labels']);
    await expect(rows.nth(0).locator('.ds')).toHaveText('Project · for Juniper Floral Co.');
    await expect(rows.nth(1).locator('.ds')).toHaveText('Project');
    await expect(page.locator('.kchip', { hasText: 'Projects' })).toContainText('2');
    await expect(page.locator('.note')).toContainText('apart from a project');   // never deleted for good
    await page.getByRole('button', { name: 'Restore Juniper Floral website' }).click();
    await expect(rows).toHaveCount(1);
    expect(sent).toEqual(['restore']);
    const said = toast(page, 'Juniper Floral website is back in Projects');
    await expect(said.getByRole('button', { name: 'Open' })).toBeVisible();
  });

  test('its customer deleted too: it says so, and the row stays', async ({ page }) => {
    await list(page, LISTED());
    await page.route(presence(`/projects/${SITE}/restore`), (route: Route) => route.fulfill(json({ error: 'customer_deleted', message: 'Juniper Floral Co. is in Recently deleted too. Restore them first, then this project.' }, 409)));
    await page.getByRole('button', { name: 'Restore Juniper Floral website' }).click();
    await expect(toast(page, 'Restore them first, then this project.')).toBeVisible();
    await expect(page.locator('.drow')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Restore Juniper Floral website' })).toBeEnabled();
  });

  test('its customer is gone for good: it comes back by itself, and the page says who sees it (sales item 501)', async ({ page }) => {
    await list(page, LISTED(), { [`POST /projects/${LABELS}/restore`]: { data: { restored: true, id: LABELS, name: 'Shelf labels', note: 'Its customer is gone for good, so only your studio sees it.' } } });
    await expect(page.locator('.drow').nth(1).locator('.ds')).toHaveText('Project');   // nobody's name
    await page.getByRole('button', { name: 'Restore Shelf labels' }).click();
    const said = toast(page, 'Shelf labels is back in Projects. Its customer is gone for good, so only your studio sees it.');
    await expect(said.getByRole('button', { name: 'Open' })).toBeVisible();
    await expect(page.locator('.drow .dt')).toHaveText(['Juniper Floral website']);
  });

  test('a read of them that failed is said; none deleted shows no chip for them', async ({ page }) => {
    await list(page, LISTED({ projects: [], partial: ['projects'], todos: [{ id: 'abababab-0000-4000-8000-000000000954', title: 'Call the printer', due_date: null, deal_id: null, deal_title: '', for_name: '', deleted_at: ago(1) }] }));
    await expect(page.locator('.partial')).toContainText('We couldn’t read your deleted projects just now');
    await expect(page.locator('.kchip', { hasText: 'Projects' })).toHaveCount(0);
  });
});

test.describe('954: it reads clearly, and a finger has room', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the date, the hidden note, ⋯ and Delete’s box pass the contrast check (${scheme}) @layout`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await open(page);
      const clear = async (within: string) => expect((await new AxeBuilder({ page }).include(within).withRules(['color-contrast', 'label', 'button-name', 'aria-allowed-attr', 'aria-required-attr']).analyze()).violations).toEqual([]);
      await page.locator('#dateBtn').click();
      await expect(page.locator('#tplForm form')).toBeVisible();
      await clear('#detailInner');
      await pick(page, 'Hide from the client');
      await expect(page.locator('#hiddenNote')).toBeVisible();
      await more(page).click();
      await clear('#detailInner');
      await page.locator('#projMore').getByRole('button', { name: 'Delete project' }).click();
      await expect(ask(page)).toBeVisible();
      await clear('dialog.dds-dlg');
    });
  }

  test('the date, ⋯, what it holds and the hidden note each take a whole finger, and nothing runs off the side @layout', async ({ page }) => {
    test.skip(!test.info().project.use.hasTouch, 'a finger’s room is for the touch sizes');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, { at: '/projects.html?project=' + HARBOR });
    await pick(page, 'Hide from the client');
    await expect(page.locator('#hiddenNote')).toBeVisible();
    const gap = await page.evaluate(() => document.querySelector('#hiddenNote')!.getBoundingClientRect().top - document.querySelector('#projMore')!.getBoundingClientRect().bottom);
    expect(gap, 'the note stands clear of the buttons above it').toBeGreaterThanOrEqual(8);
    const off = await page.getByRole('link', { name: 'Customer record' }).evaluate((a) => { const t = document.createRange(); t.selectNodeContents(a); const w = t.getBoundingClientRect(), b = a.getBoundingClientRect(); return Math.abs(w.top + w.bottom - b.top - b.bottom) / 2; });
    expect(off, 'a link drawn as a button keeps its words in the middle').toBeLessThan(2);
    await page.locator('#dateBtn').click();
    await expect(page.locator('#tplForm form')).toBeVisible();
    await more(page).click();
    const fits = () => page.evaluate(() => {
      const menu = document.querySelector('#projMore .smore-b')!.getBoundingClientRect();
      return { side: document.documentElement.scrollWidth <= window.innerWidth + 1, left: menu.left >= 0, right: menu.right <= window.innerWidth };
    });
    expect(await fits()).toEqual({ side: true, left: true, right: true });
    for (const part of ['#projMore', '#hiddenNote', '.hl-panel']) { const small = await smallTargets(page, part); expect(small, say(small)).toEqual([]); }
  });

  test('⋯ closes on Escape and on a press outside it, and keeps the keyboard’s place', async ({ page }) => {
    await open(page);
    await more(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#projMore .smore-b')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#projMore .smore-b')).toBeHidden();
    await expect(more(page)).toBeFocused();
    await more(page).click();
    await expect(page.locator('#projMore .smore-b')).toBeVisible();
    await title(page).click();
    await expect(page.locator('#projMore .smore-b')).toBeHidden();
  });
});
