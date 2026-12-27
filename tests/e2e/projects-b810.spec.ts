import { test, expect, type Page, type Request } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 810 (the Dec 15 whole-app trace, "Work with them"): a project page had five ways to ask
// the client for something (+ Request, Send the website draft, + Survey, + New website questionnaire and
// each file's Ask them to approve), three progress lists (the ten standard steps, Tasks, Milestones, with
// "Mark milestone complete" and "Mark complete" in different places), nothing to help close a project
// when the last step was done, and New project picked a customer but couldn't invite them. Now: one
// "Ask the client" button and one list of what was asked, a file shared with "Needs their OK" in one
// press, one progress list, a Wrap up card, and the invite offered on New project. Names are made up.
// Many tests end on the write they check while the page goes on to read the record again: wait for it to go
// quiet first, so no read is left to leave this machine once the test's answers are gone.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* a page that never quiets is the test's own failure */ }); });

// The Wrap up tests read days against today ("Asked Nov 20"), so they hold the clock (PINNED_NOW, Nov 22 2026);
// the rest assert nothing that moves with the date (the server's own words for late and due are in the fixtures).

const LIST = { data: [
  { id: 'p1', name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: 'c-harbor', deal_id: null, start_date: null, target_date: '2026-12-20', updated_at: '2026-11-20T00:00:00Z' },
  { id: 'p2', name: 'Willow Spa refresh', status: 'active', client_visible: true, client_id: 'c-willow', deal_id: null, start_date: null, target_date: null, updated_at: '2026-11-19T00:00:00Z' },
], is_studio_view: true };
const CUSTOMERS = { data: [
  { client_id: 'c-harbor', name: 'Harbor Bakery', person_name: 'Ivy Moss', customer_site_id: 'site-harbor', status: 'active' },
  { client_id: 'c-willow', name: 'Willow Spa', person_name: 'Ana Ruiz', customer_site_id: 'site-willow', status: 'active' },
  { client_id: 'c-reed', name: 'Reed Books', person_name: '', customer_site_id: null, status: 'active' },
] };
const step = (o: Record<string, unknown>) => ({ kind: 'task', owner: 'studio', state: 'todo', status: 'todo', due_date: null, overdue: false, client_visible: false, phase: null, standard: null, ticks_itself: false, client_may_tick: false, ...o });
const KICKOFF = { id: 'm1', title: 'Kickoff & brief' };
const STEPS = [
  step({ id: 't3', title: 'Share your logo', owner: 'client', state: 'waiting', client_visible: true, phase: KICKOFF, client_may_tick: true }),
  step({ id: 't4', title: 'Set up the workspace', state: 'doing', status: 'in_progress', phase: KICKOFF }),
  step({ id: 'm2', kind: 'milestone', title: 'Logo approved', status: 'open', client_visible: true, due_date: '2026-11-30' }),
  step({ id: 't1', title: 'Agreement signed', state: 'done', status: 'done', standard: 'agreement_signed', ticks_itself: true }),
  step({ id: 't2', title: 'Send your content and photos', owner: 'client', state: 'waiting', client_visible: true, standard: 'content_received' }),
  step({ id: 't5', title: 'Order the printer paper', state: 'blocked', status: 'blocked' }),
  step({ id: 't6', title: 'Write the about page', state: 'done', status: 'done', client_visible: true }),
];
const CHECKLIST = [
  ['agreement_signed', 'Agreement signed', false, 'contract_signed', true],
  ['deposit_paid', 'Deposit paid', false, 'deposit_paid', false],
  ['questionnaire_returned', 'Send back your project questionnaire', true, null, false],
  ['content_received', 'Send your content and photos', true, null, true],
].map(([key, title, client_action, auto, present]) => ({ key, title, client_action, auto, present, status: present ? 'todo' : null }));
const detail = (over: Record<string, unknown> = {}) => ({ data: {
  project: { id: 'p1', name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: 'c-harbor', target_date: '2026-12-20' },
  milestones: [{ id: 'm1', title: 'Kickoff & brief', status: 'open', client_visible: true, due_date: null }, { id: 'm2', title: 'Logo approved', status: 'open', client_visible: true, due_date: '2026-11-30' }],
  tasks: [],
  steps: STEPS, step_count: { done: 2, total: 7, pct: 29 },
  checklist: CHECKLIST,
  deliverables: [{ id: 'd1', title: 'Logo files', status: 'shared', client_visible: true }, { id: 'd2', title: 'Rough sketch', status: 'draft', client_visible: false }],
  approvals: [],
  events: [],
  progress: { pct: 29, done: 2, total: 7 },
  is_studio_view: true,
  ...over,
} });
const ASKS = { data: [
  { id: 'ap2', kind: 'ok', title: 'The sitemap', state: 'waiting', overdue: true, due_date: '2026-11-20', asked_at: '2026-11-15T00:00:00Z', answered_at: null, answer: '', reminded_at: '2026-11-18T00:00:00Z' },
  { id: 'sv2', kind: 'questionnaire', title: 'New website questionnaire', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-11-14T00:00:00Z', answered_at: null, answer: '' },
  { id: 'sv1', kind: 'question', title: 'Which photos should lead the home page?', state: 'answered', overdue: false, due_date: null, asked_at: '2026-11-16T00:00:00Z', answered_at: '2026-11-17T00:00:00Z', answer: 'The bread wall, then the team.' },
  { id: 'ap1', kind: 'file', title: 'Logo files', state: 'approved', overdue: false, due_date: null, asked_at: '2026-11-10T00:00:00Z', answered_at: '2026-11-11T00:00:00Z', answer: 'Love the blue one.', file_id: 'd1' },
] };
const PROFILE = (portal: string, email: string) => ({ data: { client_id: 'c', business_name: 'Harbor Bakery', person: null, website: { state: 'ours', site_id: 'site-harbor' }, portal: { state: portal, email, invited_at: null, seen_at: null }, offers: { create_website: false, move_here: false, invite: portal === 'none', invite_again: portal === 'waiting' || portal === 'expired', delete: true, can_manage_sites: true } } });

const api = (over: Record<string, unknown> = {}) => ({
  '/projects': LIST,
  '/projects/progress': { data: {} },
  '/studio/customers': CUSTOMERS,
  '/projects/p1': detail(),
  '/projects/p1/report': { data: { summary: { progress: { pct: 29, done: 2, total: 7 }, pending_approvals: 1, shared_files: 1 } } },
  '/projects/p1/asks': ASKS,
  '/projects/p1/messages': { data: [] },
  '/projects/p1/client-messages': { data: [], customer: { name: 'Harbor Bakery' } },
  '/projects/templates': { data: { builtin: [], saved: [] } },
  '/sales/customers/c-harbor': PROFILE('none', 'ivy@harbor.example'),
  '/sales/customers/c-willow': PROFILE('joined', 'ana@willow.example'),
  '/sales/customers/c-reed': PROFILE('none', ''),
  '/support': { data: [] },
  '/agency/sites/site-harbor/kit': { data: { kit: { v: 1, contact: { name: 'Studio A', email: 'hello@studio-a.example', phone: '', hours: '' }, guides: [], videos: [], files: [], shown: false, shown_at: null }, saved: false } },
  'POST /projects/p1/asks': (sent: Record<string, unknown>) => ({ data: { kind: sent.kind, id: 'new-ask', title: String(sent.question || sent.title || 'New website questionnaire') }, emailed: true }),
  'PATCH /projects/p1/tasks': (sent: Record<string, unknown>) => ({ data: { id: 't3', ...sent } }),
  'PATCH /projects/p1/milestones': (sent: Record<string, unknown>) => ({ data: { id: 'm2', ...sent } }),
  'POST /projects/p1/tasks': (sent: Record<string, unknown>) => ({ data: { id: 't9', status: 'todo', ...sent } }),
  'POST /projects/p1/checklist': () => ({ data: { added: 1, added_keys: ['deposit_paid'], skipped_keys: [], checklist: [] } }),
  'POST /projects/p1/status': (sent: Record<string, unknown>) => ({ data: { id: 'p1', status: sent.to } }),
  'POST /projects/p1/wrap/review': () => ({ data: { sent: true, email: 'ivy@harbor.example', destination: 'google' } }),
  'POST /sales/customers/c-harbor/invite': () => ({ data: { invited: true, email: 'ivy@harbor.example' } }),
  ...over,
});
const allDone = () => detail({ steps: STEPS.map((s) => ({ ...s, state: 'done', status: s.kind === 'milestone' ? 'complete' : 'done' })), step_count: { done: 7, total: 7, pct: 100 }, care: { has_plan: false } });
const open = async (page: Page, over: Record<string, unknown> = {}) => {
  await installApp(page, { api: api(over) as never });
  await page.goto('/projects.html?project=p1');
  await expect(page.locator('#dtitle')).toHaveText('Harbor Bakery website');
};
const posted = (page: Page, path: string, method = 'POST') => page.waitForRequest((r: Request) => r.method() === method && new URL(r.url()).pathname.endsWith('/presence' + path));

test.describe('B810: one way to ask the client', () => {
  test('one "Ask the client" button in place of the five, offering the five kinds', async ({ page }) => {
    await open(page);
    await expect(page.locator('#askClient')).toHaveText('Ask the client');
    for (const gone of ['+ Request', 'Send the website draft', '+ Survey', '+ New website questionnaire', 'Ask them to approve'])
      await expect(page.getByRole('button', { name: gone, exact: true })).toHaveCount(0);
    await page.locator('#askClient').click();
    const dlg = page.locator('#askDlg');
    await expect(dlg).toBeVisible();
    const kinds = dlg.locator('[data-kind]');
    await expect(kinds).toHaveCount(5);
    await expect(kinds.locator('b')).toHaveText(['A question', 'A file to look at', 'An OK on something', 'The website draft', 'The questionnaire']);
    await expect(dlg).toContainText('Nothing goes to them until you press Send');
    // the questionnaire is out already (the list holds it), so it says so instead of offering a second
    await expect(dlg.locator('[data-kind="questionnaire"]')).toBeDisabled();
    await expect(dlg.locator('[data-kind="questionnaire"]')).toContainText('Already sent');
  });

  test('a question goes out through the one door, and the dialog says where they will see it', async ({ page }) => {
    await open(page);
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="question"]').click();
    await page.locator('#ask-question').fill('Which day suits the photo shoot?');
    const req = posted(page, '/projects/p1/asks');
    await page.locator('#askSend').click();
    expect((await req).postDataJSON()).toEqual({ kind: 'question', question: 'Which day suits the photo shoot?' });
    await expect(page.locator('#askDlg')).toBeHidden();
    await expect(page.locator('.dds-toast').filter({ hasText: 'on their Home' }).first()).toBeVisible();
  });

  test('an OK on something carries its details and the day to answer by', async ({ page }) => {
    await open(page);
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="ok"]').click();
    await page.locator('#ask-title').fill('The price for the extra page');
    await page.locator('#ask-details').fill('$300, done the same week.');
    await page.locator('#ask-due').fill('2026-11-29');
    const req = posted(page, '/projects/p1/asks');
    await page.locator('#askSend').click();
    expect((await req).postDataJSON()).toEqual({ kind: 'ok', title: 'The price for the extra page', summary: '$300, done the same week.', due_date: '2026-11-29' });
  });

  test('a file to look at: one already shared, its OK asked in one press', async ({ page }) => {
    await open(page);
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="file"]').click();
    // review of PR 716 (S8): nothing is pre-ticked; a new file goes only as a share until Needs their OK is ticked
    await expect(page.locator('#ask-fok')).not.toBeChecked();
    await expect(page.locator('#askSend')).toHaveText('Share');
    await page.locator('#ask-fok').check();
    await expect(page.locator('#askSend')).toHaveText('Send');
    await page.locator('#ask-fwhich-old').check();
    await expect(page.locator('#ask-fpick option')).toHaveText(['Logo files']);   // shared files only
    const req = posted(page, '/projects/p1/asks');
    await page.locator('#askSend').click();
    expect((await req).postDataJSON()).toEqual({ kind: 'file', deliverable_id: 'd1' });
  });

  test('the website draft and the questionnaire each go out on one press', async ({ page }) => {
    const noQ = { data: ASKS.data.filter((a) => a.kind !== 'questionnaire') };
    await open(page, { '/projects/p1/asks': noQ });
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="website"]').click();
    await expect(page.locator('#ask-title')).toHaveValue('Your website draft');
    let req = posted(page, '/projects/p1/asks');
    await page.locator('#askSend').click();
    expect((await req).postDataJSON()).toEqual({ kind: 'website', title: 'Your website draft' });
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="questionnaire"]').click();
    req = posted(page, '/projects/p1/asks');
    await page.locator('#askSend').click();
    expect((await req).postDataJSON()).toEqual({ kind: 'questionnaire' });
  });

  test('a customer with no website here: the draft is offered but says why it can\'t go', async ({ page }) => {
    await open(page, { '/projects/p1': detail({ project: { id: 'p1', name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: 'c-reed', target_date: null } }) });
    await page.locator('#askClient').click();
    await expect(page.locator('#askDlg [data-kind="website"]')).toBeDisabled();
    await expect(page.locator('#askDlg [data-kind="website"]')).toContainText('no website here yet');
  });

  test('the project survey\'s answer is on the list, question by question, as written @layout', async ({ page }) => {
    // builder item 863: only the email to the studio ever showed it
    const LONG = 'The bread photos, and how <b>calm</b> it all was.\nWe would do it again.';
    await open(page, { '/projects/p1/asks': { data: [{ id: 'after-7', kind: 'survey', title: 'How did it go?', state: 'answered', overdue: false, due_date: null, asked_at: '2026-11-16T00:00:00Z', answered_at: '2026-11-17T00:00:00Z', answer: '',
      said: [{ label: 'Rating', text: '5/5' }, { label: 'What worked', text: LONG }, { label: 'May you quote them', text: 'Yes' }] }] } });
    const row = page.locator('#askList .ask');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('How did it go?');
    await expect(row.locator('.astate')).toHaveText('Answered');
    await expect(row.locator('.said')).toHaveCount(3);
    await expect(row.locator('.said').nth(1)).toContainText('how <b>calm</b> it all was.');
    await expect(row.locator('.said').nth(2)).toHaveText('May you quote them Yes');
    await expect(page.locator('#askCount')).toHaveText('all answered');
    await expect(row.getByRole('button')).toHaveCount(0);   // every word is already here: nothing to open
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const axe = await new AxeBuilder({ page }).include('#asksCard').analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  });

  test('what was asked comes back as one list, answers in it, waiting ones first', async ({ page }) => {
    await open(page);
    const rows = page.locator('#askList .ask');
    await expect(rows).toHaveCount(4);
    await expect(rows.locator('.akind')).toHaveText(['OK', 'Questionnaire', 'Question', 'File']);
    await expect(rows.nth(0).locator('.astate')).toHaveText('Overdue');
    await expect(rows.nth(1).locator('.astate')).toHaveText('Waiting');
    await expect(rows.nth(2).locator('.astate')).toHaveText('Answered');
    await expect(rows.nth(2)).toContainText('The bread wall, then the team.');
    await expect(rows.nth(3).locator('.astate')).toHaveText('Approved');
    await expect(rows.nth(3)).toContainText('Love the blue one.');
    await expect(page.locator('#asksCard h3')).toContainText('2 waiting');
    // the old separate cards are gone
    await expect(page.locator('#apList, #svList')).toHaveCount(0);
  });
});

test.describe('B810: share a file with "Needs their OK"', () => {
  const routes = async (page: Page) => {
    await page.route('**/functions/v1/presence/projects/p1/deliverables/upload-url', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { media_id: 'm-new', upload_url: 'https://storage.example/up/1', storage_path: 'sites/s/m-new' } }) }));
    await page.route('https://storage.example/**', (route) => route.fulfill({ status: 200, body: '' }));
    await page.route('**/functions/v1/presence/projects/p1/deliverables', (route) =>
      route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'nd1', title: 'Menu draft.pdf', status: 'shared', client_visible: true } }) }));
  };

  test('one press shares the file and asks for their OK, bound to the new file', async ({ page }) => {
    await open(page);
    await routes(page);
    await page.locator('#addFile').click();
    await page.locator('#dlForm #mf-file').setInputFiles({ name: 'Menu draft.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page.locator('#dlForm label.chk')).toContainText('Needs their OK');
    await expect(page.locator('#dlForm #mf-due_date')).toBeHidden();   // a date only means something with the OK
    await page.locator('#dlForm #mf-ask').check();
    await expect(page.locator('#dlForm #mf-due_date')).toBeVisible();
    await page.locator('#dlForm #mf-due_date').fill('2026-11-28');
    const share = posted(page, '/projects/p1/deliverables');
    const ask = posted(page, '/projects/p1/asks');
    await page.locator('#dlForm button[type="submit"]').click();
    expect((await share).postDataJSON()).toEqual({ media_id: 'm-new', title: 'Menu draft.pdf', status: 'shared' });
    expect((await ask).postDataJSON()).toEqual({ kind: 'file', deliverable_id: 'nd1', due_date: '2026-11-28' });
    await expect(page.locator('.dds-toast').filter({ hasText: 'Shared, and their OK asked' }).first()).toBeVisible();
  });
});

test.describe('B810: one progress list', () => {
  test('standard steps, tasks and milestones are one list, each with who does it and where it stands', async ({ page }) => {
    await open(page);
    const card = page.locator('#progressCard');
    await expect(card.locator('h3')).toContainText('Progress');
    await expect(card.locator('h3')).toContainText('2 of 7 done');
    const rows = card.locator('#stepList .step');
    await expect(rows).toHaveCount(7);
    await expect(rows.locator('.st')).toHaveText(['Share your logo', 'Set up the workspace', 'Logo approved', 'Agreement signed', 'Send your content and photos', 'Order the printer paper', 'Write the about page']);
    await expect(rows.locator('.own')).toHaveText(['Client', 'Studio', 'Studio', 'Studio', 'Client', 'Studio', 'Studio']);
    await expect(rows.locator('.sstate')).toHaveText(['Waiting on them', 'In progress', 'To do', 'Done', 'Waiting on them', 'Blocked', 'Done']);
    await expect(card.locator('.phase-h')).toHaveText(['Kickoff & brief 0 of 2']);
    // the old three lists and their buttons are gone
    await expect(page.locator('#msList, #tsList, .pathcard, #msComplete, #addMs, #addStep, #quickTask')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mark milestone complete' })).toHaveCount(0);
  });

  test('one tick for every row: a step PATCHes its task, a milestone row its milestone', async ({ page }) => {
    await open(page);
    let req = posted(page, '/projects/p1/tasks/t3', 'PATCH');
    await page.locator('[data-tdone="t3"]').check();
    expect((await req).postDataJSON()).toEqual({ status: 'done' });
    await expect(page.locator('#dtitle')).toHaveText('Harbor Bakery website');
    req = posted(page, '/projects/p1/milestones/m2', 'PATCH');
    await page.locator('[data-mdone="m2"]').check();
    expect((await req).postDataJSON()).toEqual({ status: 'complete' });
  });

  test('+ Add a step: the step, who does it and when; the standard steps under the same button', async ({ page }) => {
    await open(page);
    await page.locator('#addStepBtn').click();
    await page.locator('#sf-title').fill('Check the opening hours');
    await page.locator('#sf-who-client').check();
    await expect(page.locator('#stepForm')).toContainText('It goes to their email. They haven’t been invited to their portal yet.');
    await page.locator('#sf-phase').selectOption('m1');
    const req = posted(page, '/projects/p1/tasks');
    await page.locator('#sfAdd').click();
    expect((await req).postDataJSON()).toEqual({ title: 'Check the opening hours', client_action_required: true, milestone_id: 'm1' });
    await page.locator('#addStepBtn').click();
    await page.locator('#sfStandard').click();
    await page.locator('#stepForm input[data-step="deposit_paid"]').check();
    const add = posted(page, '/projects/p1/checklist');
    await page.locator('#spAdd').click();
    expect((await add).postDataJSON()).toEqual({ keys: ['deposit_paid'] });
  });
});

test.describe('B810: Wrap up when the last step is done', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, undefined, { ticking: true }); });
  test('no Wrap up card while a step is open', async ({ page }) => {
    await open(page);
    await expect(page.locator('#wrapCard')).toHaveCount(0);
  });

  test('every step done: the Wrap up card, each thing one press away, nothing sent by itself', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET') sent.push(new URL(r.url()).pathname); });
    await open(page, { '/projects/p1': allDone() });
    const card = page.locator('#wrapCard');
    await expect(card).toBeVisible();
    await expect(card.locator('h3')).toHaveText('Every step is done. Wrap up');
    await expect(card.locator('#wrapReview')).toHaveText('Ask for a review');
    await expect(card.locator('#wrapKit')).toHaveText('Put it in their portal');
    await expect(card.locator('#wrapKitRow')).toContainText('No kit saved for them yet, so this puts your standard one under Help in their portal');
    // no monthly plan yet: Set up monthly care, on their page's next step
    await expect(card.locator('#wrapCare')).toHaveAttribute('href', '/crm.html?client_id=c-harbor&next=1');
    // a client who is leaving: End our work together (which carries the hand-over pack) sits apart, quieter, at the foot
    await expect(card.locator('.wrap-leave #wrapEnd')).toHaveAttribute('href', '/crm.html?client_id=c-harbor&then=end');
    await expect(card.locator('#wrapEnd')).not.toHaveClass(/\bbtn\b/);
    expect(sent.filter((p) => !/notifications|threads|page-error/.test(p))).toEqual([]);
    // the card's one filled button is the next job; Ask the client steps back
    await expect(card.locator('#wrapDone')).toHaveClass(/\bbtn\b(?!.*ghost)/);
    await expect(page.locator('#askClient')).toHaveClass(/ghost/);
  });

  test('Ask for a review sends on its press, and the card then says when', async ({ page }) => {
    await open(page, { '/projects/p1': allDone() });
    const req = posted(page, '/projects/p1/wrap/review');
    await page.locator('#wrapReview').click();
    await req;
    await expect(page.locator('.dds-toast').filter({ hasText: 'ivy@harbor.example' }).first()).toBeVisible();
    await expect(page.locator('#wrapCard')).toContainText('Asked for a review');
  });

  test('one that went out but couldn’t be noted says so (builder item 883)', async ({ page }) => {
    await open(page, { '/projects/p1': allDone(), 'POST /projects/p1/wrap/review': () => ({ data: { sent: true, noted: false, email: 'ivy@harbor.example', destination: 'google' } }) });
    await page.locator('#wrapReview').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'We couldn’t save that you asked, so this page may offer it again.' }).first()).toBeVisible();
    await expect(page.locator('#wrapCard')).toContainText('Asked for a review');
  });

  test('a review asked before reads "Asked Nov 20" and offers no second press', async ({ page }) => {
    // the server reads it by its kind (review of PR 716), so later events never hide it
    await open(page, { '/projects/p1': { data: { ...allDone().data, review_asked_at: '2026-11-20T17:00:00Z', events: [] } } });
    await expect(page.locator('#wrapCard')).toContainText('Asked Nov 20');
    await expect(page.locator('#wrapReview')).toHaveCount(0);
  });

  test('their website kit goes in their portal on one press, as it stands, and nobody is emailed', async ({ page }) => {
    const KIT = { v: 1, contact: { name: 'Studio A', email: 'hello@studio-a.example', phone: '', hours: '' }, guides: [{ title: 'Change a photo or some words', body: 'Send it in Messages.' }], videos: [], files: [], shown: false, shown_at: null, emailed_at: null, updated_at: null, updated_by: null };
    await open(page, { '/projects/p1': allDone(), '/agency/sites/site-harbor/kit': { data: { kit: KIT, saved: false } },
      'PUT /agency/sites/site-harbor/kit': (sent: Record<string, unknown>) => ({ data: { kit: { ...KIT, ...sent, shown_at: '2026-11-22T18:00:00Z' } } }) });
    const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/agency/sites/site-harbor/kit'));
    await page.locator('#wrapKit').click();
    const sent = (await put).postDataJSON();
    expect(sent).toMatchObject({ shown: true, contact: KIT.contact, guides: KIT.guides });
    await expect(page.locator('#wrapKitRow')).toContainText('In their portal');
    await expect(page.locator('#wrapKitRow a')).toHaveAttribute('href', '/sites.html#kit=site-harbor');
  });

  test('a kit already in their portal says so; a client with a monthly plan isn\'t offered one', async ({ page }) => {
    await open(page, { '/projects/p1': { data: { ...allDone().data, care: { has_plan: true } } },
      '/agency/sites/site-harbor/kit': { data: { kit: { v: 1, contact: { name: 'Studio A', email: '', phone: '', hours: '' }, guides: [], videos: [], files: [], shown: true, shown_at: '2026-11-20T17:00:00Z' }, saved: true } } });
    await expect(page.locator('#wrapKitRow')).toContainText('In their portal since Nov 20');
    await expect(page.locator('#wrapKit')).toHaveCount(0);
    await expect(page.locator('#wrapCare')).toHaveCount(0);
  });

  test('Mark the project complete is the card\'s last press', async ({ page }) => {
    await open(page, { '/projects/p1': allDone() });
    const req = posted(page, '/projects/p1/status');
    await page.locator('#wrapDone').click();
    expect((await req).postDataJSON()).toEqual({ to: 'complete' });
  });
});

test.describe('B810: New project offers the portal invite', () => {
  test('a customer with an email and no portal: the tick is offered, never ticked for them', async ({ page }) => {
    await installApp(page, { api: api() as never });
    await page.goto('/projects.html');
    await page.locator('#newProject').click();
    await expect(page.locator('#np-invite-row')).toBeHidden();
    await page.locator('#np-customer').selectOption('c-harbor');
    await expect(page.locator('#np-invite-row')).toBeVisible();
    await expect(page.locator('#np-invite')).not.toBeChecked();
    await expect(page.locator('#np-invite-row')).toContainText('ivy@harbor.example');
    await page.locator('#np-customer').selectOption('c-willow');   // in their portal already
    await expect(page.locator('#np-invite-row')).toBeHidden();
    await page.locator('#np-customer').selectOption('c-reed');     // no email on file
    await expect(page.locator('#np-invite-row')).toBeHidden();
  });

  // builder item 868: a project for somebody in Recently deleted brings them back first, and says so
  test('a new project for somebody who was in Recently deleted says they are back', async ({ page }) => {
    await installApp(page, { api: api() as never });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/projects'), (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'p1', name: 'Harbor Bakery website', status: 'active', client_id: 'c-harbor' }, templated: false, bridged: true, restored: 'Harbor Bakery' }) })
      : route.fallback());
    await page.goto('/projects.html');
    await page.locator('#newProject').click();
    await page.locator('#np-name').fill('Harbor Bakery menu page');
    await page.locator('#np-customer').selectOption('c-harbor');
    await page.locator('#newForm button[type="submit"]').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Project created' })).toContainText('Project created. Harbor Bakery was in Recently deleted, and is back on Customers.');
    // with the invite ticked, both are said
    await page.goto('/projects.html');
    await page.locator('#newProject').click();
    await page.locator('#np-name').fill('Harbor Bakery blog');
    await page.locator('#np-customer').selectOption('c-harbor');
    await page.locator('#np-invite').check();
    await page.locator('#newForm button[type="submit"]').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'the invitation went to' })).toContainText('Project created, and the invitation went to ivy@harbor.example. Harbor Bakery was in Recently deleted, and is back on Customers.');
  });

  test('ticked: the project is made, then the invitation goes; unticked: no invitation', async ({ page }) => {
    const invites: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/invite$/.test(r.url())) invites.push(r.url()); });
    await installApp(page, { api: api() as never });
    // the create answers as the server does (the '/projects' list fixture would answer a POST to its exact path)
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/projects'), (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'p1', name: 'Harbor Bakery website', status: 'active', client_id: 'c-harbor' }, templated: false, bridged: true }) })
      : route.fallback());
    await page.goto('/projects.html');
    await page.locator('#newProject').click();
    await page.locator('#np-name').fill('Harbor Bakery menu page');
    await page.locator('#np-customer').selectOption('c-harbor');
    await page.locator('#np-invite').check();
    const made = posted(page, '/projects');
    const inv = posted(page, '/sales/customers/c-harbor/invite');
    await page.locator('#newForm button[type="submit"]').click();
    expect((await made).postDataJSON()).toMatchObject({ name: 'Harbor Bakery menu page', customer_client_id: 'c-harbor' });
    await inv;
    await expect(page.locator('.dds-toast').filter({ hasText: 'and the invitation went to ivy@harbor.example' }).first()).toBeVisible();
    await expect(page.locator('#dtitle')).toHaveText('Harbor Bakery website');
    // again, unticked
    await page.goto('/projects.html');
    await page.locator('#newProject').click();
    await page.locator('#np-name').fill('Harbor Bakery blog');
    await page.locator('#np-customer').selectOption('c-harbor');
    const made2 = posted(page, '/projects');
    await page.locator('#newForm button[type="submit"]').click();
    await made2;
    await expect(page.locator('#dtitle')).toBeVisible();
    expect(invites.length).toBe(1);
  });
});

test.describe('B810: accessibility and phones', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious/critical axe violations: the record, the Ask dialog and Wrap up (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
      test.slow();   // two full axe passes over a long record
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, { '/projects/p1': allDone() });
      await expect(page.locator('#wrapCard')).toBeVisible();
      await expect(page.locator('#askList .ask')).toHaveCount(4);
      let results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      let serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(serious.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      await page.locator('#askClient').click();
      await page.locator('#askDlg [data-kind="file"]').click();
      results = await new AxeBuilder({ page }).include('#askDlg').withTags(['wcag2a', 'wcag2aa']).analyze();
      serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(serious.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }

  test('on a phone nothing on the record runs off the side, and the Ask dialog fits', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await open(page, { '/projects/p1': allDone() });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.locator('#askClient').click();
    const box = await page.locator('#askDlg').boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBeTruthy();
    for (const b of await page.locator('#askDlg [data-kind]').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});

// the customer page's side of Wrap up's foot link (one small change in crm.html, builder item 810):
// ?then=end opens End our work together once the record and its leaving list have loaded, nothing else
test.describe('B810: "End our work together" opens on the customer page in one press', () => {
  const CID = 'cccccccc-8100-4810-8810-cccccccccccc';
  const RECORD = { data: {
    identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null },
    header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'customer' },
    highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false },
    default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
  } };
  const api2 = (ending: unknown) => ({
    '/crm/record': RECORD,
    '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
    '/sales/stages': { data: { chances: {} } },
    [`/sales/customers/${CID}`]: { data: { ...PROFILE('joined', 'ivy@harbor.example').data, client_id: CID } },
    [`/sales/customers/${CID}/ending`]: ending,
  });
  test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-06T18:00:00Z', { ticking: true }); });

  test('the link opens the dialog that asks for their last day; nothing is sent', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/functions/v1/presence/') && !/notifications|threads|page-error/.test(r.url())) sent.push(r.method() + ' ' + new URL(r.url()).pathname); });
    await installApp(page, { api: api2({ data: { ending: null, status: { key: 'customer', words: 'Customer' }, steps: [], left: 0, today: '2026-12-06' } }) as never });
    await page.goto(`/crm.html?client_id=${CID}&then=end`);
    const dlg = page.locator('#endDlg');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Nothing is sent or cancelled until you do.');
    expect(sent).toEqual([]);
  });

  test('a list already begun is shown instead of a second start', async ({ page }) => {
    await installApp(page, { api: api2({ data: { ending: { last_day: '2026-12-31', last_day_words: 'Thursday, December 31', portal_until: null, started_at: '2026-12-06T18:00:00Z' }, status: { key: 'leaving', words: 'Leaving Dec 31' }, steps: [], left: 0, today: '2026-12-06' } }) as never });
    await page.goto(`/crm.html?client_id=${CID}&then=end`);
    await expect(page.locator('#ending')).toContainText('Thursday, December 31');
    await expect(page.locator('#endDlg')).toHaveCount(0);
  });
});

// the client's side: a question the studio asked reads as a Question on their Home, answered in their words
// (two small changes in client.html and one column in routes/client_delivery.ts, builder item 810)
test.describe('B810: the client sees a question as a Question', () => {
  const PID = '11111111-8100-4810-8810-111111111111';
  const ctx = { data: {
    site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
    edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
    is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
    nav: [], studio: { name: 'Studio A', logo_url: null, accent: '#5b3fa0', is_default: false }, client_first_name: 'Ivy',
  } };
  const bundle = { data: {
    project: { id: PID, name: 'Harbor Bakery website', status: 'active' }, milestones: [], tasks: [], events: [], deliverables: [], approvals: [],
    surveys: [
      { id: 'sv9', title: 'Which photos should lead the home page?', questions: [{ key: 'question', label: 'Which photos should lead the home page?', type: 'text' }] },
      { id: 'sv8', title: 'How was the kickoff call?', questions: [{ key: 'q1', label: 'How was it?', type: 'text' }, { key: 'q2', label: 'Anything to change?', type: 'text' }] },
    ],
    progress: { total: 0, done: 0, pct: 0 },
  } };
  test('Needs you: the question reads Question, with Answer; another survey stays a Survey', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': ctx,
      '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
      '/client/notifications': { data: [], unread_count: 0 },
      '/client/projects': { data: [{ id: PID, name: 'Harbor Bakery website', status: 'active' }] },
      [`/client/projects/${PID}`]: bundle,
      [`/client/projects/${PID}/report`]: { data: { summary: null } },
      [`/client/projects/${PID}/messages`]: { data: [] },
      '/client/support': { data: [] },
      '/client/billing': { data: { invoices: [] } },
      '/client/website-stats': { data: { published: false, month: null, search: null } },
    } as never });
    await page.goto('/client.html');
    const q = page.locator('#needs-body .qrow').filter({ hasText: 'Which photos should lead the home page?' });
    await expect(q.locator('.kchip')).toHaveText('Question');
    await expect(q.getByRole('button')).toHaveText('Answer');
    const sv = page.locator('#needs-body .qrow').filter({ hasText: 'How was the kickoff call?' });
    await expect(sv.locator('.kchip')).toHaveText('Survey');
    await expect(sv.getByRole('button')).toHaveText('Start');
  });
});

// review of PR 716 (S5): resolving a client's request sends "How did we do?" only when "Ask them how we did" is ticked
test.describe('B810: Resolve asks how we did only when ticked', () => {
  const SR = { id: 'sr1', subject: 'New photos for the menu page', status: 'open', project_id: 'p1', updated_at: '2026-11-20T00:00:00Z' };
  const detailSR = { data: { request: { ...SR, body: 'Here they are.', requester_kind: 'client', created_at: '2026-11-20T00:00:00Z' }, messages: [] } };
  for (const ticked of [false, true]) {
    test(ticked ? 'ticked: the resolve carries the ask' : 'unticked: Resolve alone, nothing asked', async ({ page }) => {
      await open(page, { '/support': { data: [SR] }, '/support/sr1': detailSR, '/service/saved-replies': { data: { replies: [] } },
        'PATCH /support/sr1': (sent: Record<string, unknown>) => ({ data: { ...SR, ...sent } }) });
      await page.locator('[data-sopen="sr1"]').click();
      const box = page.locator('#supList [data-askhow]');
      await expect(box).not.toBeChecked();
      if (ticked) await box.check();
      const req = posted(page, '/support/sr1', 'PATCH');
      await page.locator('#supList [data-supres]').click();
      expect((await req).postDataJSON()).toEqual(ticked ? { status: 'resolved', ask_how_we_did: true } : { status: 'resolved' });
    });
  }
});
