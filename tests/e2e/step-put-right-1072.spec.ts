import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Builder item 1072 (seen live Dec 22 2026): a step on a project could be ticked, blocked and handed over, and that was
// all. Its words and its day stayed as they were typed, one added by mistake stayed for good, and its ⋯ menu stayed open
// over the steps under it. The pretend studio below keeps what it is sent. Names are made up.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const PID = '10720000-0000-4000-8000-000000000001';
type Step = { id: string; kind: string; title: string; due_date: string | null; phase: { id: string; title: string } | null; [k: string]: unknown };
const step = (o: Partial<Step> & { id: string; title: string }): Step => ({ kind: 'task', owner: 'studio', state: 'todo', status: 'todo', due_date: null, overdue: false, client_visible: false, phase: null, standard: null, ticks_itself: false, client_may_tick: false, ...o });
/** As the server says it (lib/project_steps.ts): a step's state follows its status, and the page draws the tick from it. Left behind,
 *  the list drawn again after a tick showed an empty box, and check(), finding the box it had pressed gone, pressed the new one too. */
const stateOf = (s: Step) => s.status === 'done' || s.status === 'complete' ? 'done' : s.status === 'blocked' ? 'blocked' : s.status === 'in_progress' ? 'doing' : s.owner === 'client' ? 'waiting' : 'todo';
const DESIGN = { id: 'm-design', title: 'Design' };
const STEPS = () => [
  step({ id: 's-photos', title: 'Send your shop fotos', owner: 'client', state: 'waiting', client_visible: true, due_date: '2027-01-08' }),
  step({ id: 's-about', title: 'Write the about page' }),
  step({ id: 's-home', title: 'Draft the home page', phase: DESIGN }),
  step({ id: 's-train', title: 'Training call', kind: 'milestone', status: 'open' }),
];
const TEN = Array.from({ length: 10 }, (_, i) => ({ key: 'k' + i, title: 'Standard step ' + (i + 1), client_action: false, auto: false, present: false, status: null }));
type Sent = [path: string, body: unknown];

async function open(page: Page, o: { refuse?: Record<string, { status: number; body: unknown }>; again?: Promise<void>; ten?: boolean; none?: boolean; status?: string } = {}) {
  let steps = o.none ? [] : STEPS();
  const all = STEPS(), sent: Sent[] = [];
  const count = () => ({ done: 0, total: steps.length, pct: 0 });
  const save = (at: string, id: string) => (b: Record<string, unknown>) => {
    sent.push([at, b]);
    if (b.delete) { const s = steps.find((x) => x.id === id)!; steps = steps.filter((x) => x.id !== id); return { data: { deleted: true, id, title: s.title, ...(id === 's-home' ? { phase: 'Design' } : {}) } }; }
    if (b.restore) { steps = all.filter((x) => x.id === id || steps.some((y) => y.id === x.id)).map((x) => steps.find((y) => y.id === x.id) || x); return { data: { restored: true, id } }; }
    steps = steps.map((s) => { if (s.id !== id) return s; const now = { ...s, ...b } as Step; return { ...now, state: stateOf(now) }; });
    return { data: steps.find((s) => s.id === id) };
  };
  const project = { id: PID, name: 'Juniper Floral website', status: o.status || 'active', client_visible: true, client_id: 'c-juniper', deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-20T00:00:00Z' };
  const api: Record<string, unknown> = {
    '/projects': { data: [project], is_studio_view: true }, '/projects/progress': { data: {} },
    '/studio/customers': { data: [{ client_id: 'c-juniper', name: 'Juniper Floral Co.', person_name: 'Ivy Chen', customer_site_id: null, status: 'active' }] },
    '/sales/customers/c-juniper': { data: { client_id: 'c-juniper', business_name: 'Juniper Floral Co.', portal: { state: 'joined', email: 'ivy@juniper.example' } } },
    '/support': { data: [] },
    ['GET /projects/' + PID]: () => ({ data: { project, milestones: [], tasks: [], approvals: [], events: [], checklist: o.ten ? TEN : [], steps, step_count: count(), deliverables: [], is_studio_view: true } }),
    [`/projects/${PID}/report`]: () => ({ data: { summary: { progress: count(), pending_approvals: 0, shared_files: 0 } } }),
    [`GET /projects/${PID}/messages`]: { data: [] }, [`/projects/${PID}/client-messages`]: { data: [], customer: null }, [`/projects/${PID}/asks`]: { data: [] },
  };
  api[`POST /projects/${PID}/tasks`] = (b: unknown) => { sent.push(['a new step', b]); return { data: { id: 's-new' } }; };
  api[`POST /projects/${PID}/checklist`] = (b: unknown) => { sent.push(['the ten', b]); return { data: { added: 10 } }; };
  for (const s of all) { const at = `/projects/${PID}/${s.kind === 'milestone' ? 'milestones' : 'tasks'}/${s.id}`; api['PATCH ' + at] = save(at, s.id); }
  await pinClock(page, '2026-12-27T18:00:00Z');
  await installApp(page, { api: api as never });
  for (const [id, r] of Object.entries(o.refuse || {})) {   // an answer that isn't a yes
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/projects/' + PID + '/tasks/' + id), (route) => { sent.push(['/projects/' + PID + '/tasks/' + id, route.request().postDataJSON()]); if (r.status === 404) steps = steps.filter((s) => s.id !== id); return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body) }); });
  }
  let reads = 0;   // `again`: the project's second reading waits for it
  if (o.again) await page.route((u) => u.pathname.endsWith('/functions/v1/presence/projects/' + PID), async (route) => { if (route.request().method() === 'GET' && ++reads > 1) await o.again; return route.fallback(); });
  await page.goto('/projects.html?project=' + PID);
  await expect(page.locator('#stepList .step')).toHaveCount(o.none ? 0 : 4);
  await expect(page.locator('#addStepBtn')).toBeVisible();
  return { sent };
}
const row = (page: Page, id: string) => page.locator(`#stepList .step[data-step="${id}"]`);
const dots = (page: Page, id: string) => row(page, id).locator('.smore > summary');
const menu = (page: Page, id: string) => row(page, id).locator('.smore-b');
async function pick(page: Page, id: string, words: string) { await dots(page, id).click(); await menu(page, id).getByRole('button', { name: words, exact: true }).click(); }
const toast = (page: Page, words: string) => page.locator('.dds-toast', { hasText: words });
/** A day taken out by hand, part by part. Emptied by a script (fill('')), Safari goes on taking the box for a half-typed day and holds its form back. */
async function emptied(day: Locator) {
  const keys = day.page().keyboard;
  await day.focus();   // once: pressing on the box itself goes back to its first part each time, and two of three stay
  for (let i = 0; i < 3; i++) { await keys.press('Backspace'); if (i < 2) await keys.press('ArrowRight'); }
  await expect(day).toHaveValue('');
  expect(await day.evaluate((el: HTMLInputElement) => el.validity.badInput), 'every part of the day is gone').toBe(false);
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const TASK = `/projects/${PID}/tasks/`;

test('1072: a step’s words and day are changed where it sits, with Undo @touch', async ({ page }) => {
  const { sent } = await open(page);
  await pick(page, 's-photos', 'Change');
  const form = page.getByRole('form', { name: 'Change this step' }), words = form.getByLabel('What needs doing?'), day = form.getByLabel('Due (optional)');
  await expect(words).toBeFocused();
  await expect(words).toHaveValue('Send your shop fotos');
  await expect(day).toHaveValue('2027-01-08');
  await expect(form).toContainText('They read it like this in their portal. Nothing is sent to them.');
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  if (test.info().project.use.hasTouch) { const small = await smallTargets(page, '.stepchg'); expect(small, say(small)).toEqual([]); }
  expect((await new AxeBuilder({ page }).include('#progressCard').analyze()).violations.filter((v) => /serious|critical/.test(v.impact || '')).map((v) => v.id)).toEqual([]);
  await words.fill('Send your shop photos');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 's-photos')).toContainText('Send your shop photos');
  await expect(dots(page, 's-photos')).toBeFocused();   // back where the press began
  expect(sent).toEqual([[TASK + 's-photos', { title: 'Send your shop photos' }]]);   // the words, and nothing else
  await toast(page, 'Step changed.').getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 's-photos')).toContainText('Send your shop fotos');
  expect(sent[1]).toEqual([TASK + 's-photos', { title: 'Send your shop fotos' }]);
  // the day alone, and emptied
  await pick(page, 's-photos', 'Change');
  await emptied(day);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 's-photos')).not.toContainText('due ');
  expect(sent[2]).toEqual([TASK + 's-photos', { due_date: null }]);
});

test('1072: left as it was, nothing is sent; Cancel and Escape go back; no words is said', async ({ page }) => {
  const { sent } = await open(page);
  const form = page.getByRole('form', { name: 'Change this step' });
  await pick(page, 's-about', 'Change');
  await expect(form).not.toContainText('in their portal');   // the studio's own step: they never see it
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await expect(dots(page, 's-about')).toBeFocused();
  for (const away of ['Cancel', 'Escape']) {
    await pick(page, 's-about', 'Change');
    if (away === 'Cancel') await form.getByRole('button', { name: 'Cancel' }).click(); else await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);
    await expect(row(page, 's-about')).toContainText('Write the about page');
    await expect(dots(page, 's-about')).toBeFocused();
  }
  await pick(page, 's-about', 'Change');
  await form.getByLabel('What needs doing?').fill('  ');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page, 'Say what needs doing.')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(sent).toEqual([]);
});

test('1072: two steps open at once: the words over a box lead to its own box', async ({ page }) => {
  await open(page);
  await pick(page, 's-photos', 'Change');
  await pick(page, 's-about', 'Change');
  const second = row(page, 's-about').getByRole('form', { name: 'Change this step' }), words = second.locator('input').first(), day = second.locator('input[type=date]');
  await expect(words).toHaveValue('Write the about page');
  await expect(words).toHaveAttribute('maxlength', '200');
  await second.getByText('Due (optional)').click();
  await expect(day).toBeFocused();
  await second.getByText('What needs doing?').click();
  await expect(words).toBeFocused();
});

test('1072: what is typed on a step, and in + Add a step, stays when another step is ticked @touch', async ({ page }) => {
  const { sent } = await open(page);
  const change = (id: string) => row(page, id).getByRole('form', { name: 'Change this step' }), add = page.getByRole('form', { name: 'Add a step' });
  await pick(page, 's-photos', 'Change');
  await change('s-photos').getByLabel('What needs doing?').fill('Send your shop photos');
  await change('s-photos').getByLabel('Due (optional)').fill('2027-01-15');
  await pick(page, 's-about', 'Change');
  await change('s-about').getByLabel('What needs doing?').fill('Write the About page, with their story');
  await page.locator('#addStepBtn').click();
  await add.getByLabel('What needs doing?').fill('Pick the paper samples');
  await add.getByLabel('The client').check();
  await add.getByLabel('Due (optional)').fill('2027-01-20');
  const drawn = await page.locator('#stepList').elementHandle();
  await row(page, 's-home').getByRole('checkbox').check();
  await expect.poll(() => drawn!.evaluate((l) => l.isConnected)).toBe(false);   // the whole project is drawn again
  await expect(change('s-photos').getByLabel('What needs doing?')).toHaveValue('Send your shop photos');
  await expect(change('s-photos').getByLabel('Due (optional)')).toHaveValue('2027-01-15');
  await expect(change('s-photos')).toContainText('They read it like this in their portal.');
  await expect(change('s-about').getByLabel('What needs doing?')).toHaveValue('Write the About page, with their story');
  await expect(add.getByLabel('What needs doing?')).toHaveValue('Pick the paper samples');
  await expect(add.getByLabel('The client')).toBeChecked();
  await expect(row(page, 's-photos').getByRole('checkbox')).toBeHidden();   // each is still its form, in its place
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  // and they work as before: Save saves that one and closes it, the other stays, Cancel goes back
  await change('s-photos').getByRole('button', { name: 'Save' }).click();
  await expect(change('s-photos')).toHaveCount(0);
  await expect(row(page, 's-photos')).toContainText('Send your shop photos');
  await expect(row(page, 's-photos')).toContainText('due Jan 15, 2027');
  await expect(dots(page, 's-photos')).toBeFocused();
  await expect(change('s-about').getByLabel('What needs doing?')).toHaveValue('Write the About page, with their story');
  await change('s-about').getByRole('button', { name: 'Cancel' }).click();
  await expect(change('s-about')).toHaveCount(0);
  await expect(row(page, 's-about').getByRole('checkbox')).toBeVisible();
  await expect(dots(page, 's-about')).toBeFocused();
  await add.getByRole('button', { name: 'Add step' }).click();
  await expect(add).toHaveCount(0);
  expect(sent).toEqual([[TASK + 's-home', { status: 'done' }], [TASK + 's-photos', { title: 'Send your shop photos', due_date: '2027-01-15' }], ['a new step', { title: 'Pick the paper samples', client_action_required: true, due_date: '2027-01-20' }]]);
});

test('1072: somebody who went on typing while the tick was on its way isn’t taken to the top of the page', async ({ page }) => {
  let answer = () => { /* set below */ };
  await open(page, { again: new Promise<void>((done) => { answer = done; }) });
  await pick(page, 's-about', 'Change');
  const words = row(page, 's-about').getByLabel('What needs doing?');
  await words.fill('Write the About');
  const asked = page.waitForRequest((r) => r.method() === 'GET' && r.url().includes('/projects/' + PID + '?'));
  const drawn = await page.locator('#stepList').elementHandle();
  await row(page, 's-home').getByRole('checkbox').check();
  await asked;
  await words.focus();
  answer();
  await expect.poll(() => drawn!.evaluate((l) => l.isConnected)).toBe(false);
  await expect(words).toBeFocused();
  await words.press('End');
  await words.pressSequentially(' page');
  await expect(words).toHaveValue('Write the About page');
});

test('1072: a step added by mistake is taken off, with Undo @touch', async ({ page }) => {
  const { sent } = await open(page);
  await dots(page, 's-about').click();
  const items = menu(page, 's-about');
  await expect(items.getByRole('button')).toHaveText(['In progress', 'Blocked', 'The client does it', 'Change', 'Take it off']);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  if (test.info().project.use.hasTouch) { const small = await smallTargets(page, 'details.smore[open] .smore-b'); expect(small, say(small)).toEqual([]); }
  expect((await new AxeBuilder({ page }).include('#progressCard').analyze()).violations.filter((v) => /serious|critical/.test(v.impact || '')).map((v) => v.id)).toEqual([]);
  await items.getByRole('button', { name: 'Take it off' }).click();
  await expect(row(page, 's-about')).toHaveCount(0);
  await expect(page.locator('#progressCard h3')).toContainText('0 of 3 done');
  await expect(dots(page, 's-home')).toBeFocused();   // on to the next one
  expect(sent).toEqual([[TASK + 's-about', { delete: true }]]);
  await toast(page, '“Write the about page” is off this project.').getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 's-about')).toBeVisible();
  await expect(toast(page, '“Write the about page” is back.')).toBeVisible();
  await expect(dots(page, 's-about')).toBeFocused();
  expect(sent[1]).toEqual([TASK + 's-about', { restore: true }]);
});

test('1072: the last step of a phase says its phase went too, and Undo from the board brings it back', async ({ page }) => {
  const { sent } = await open(page);
  await expect(page.locator('#stepList .phase-h')).toContainText('Design');
  await pick(page, 's-home', 'Take it off');
  await expect(toast(page, '“Draft the home page” is off this project, and its phase “Design” with it.')).toBeVisible();
  await expect(page.locator('#stepList .phase-h')).toHaveCount(0);
  await page.locator('#closeDetail').click();
  await toast(page, 'its phase “Design” with it').getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page, '“Draft the home page” is back.')).toBeVisible();
  await expect(page.locator('#listWrap')).toBeVisible();   // nobody is taken back to the project
  expect(sent.map((s) => s[1])).toEqual([{ delete: true }, { restore: true }]);
});

test('1072: a milestone that is a step has the same two', async ({ page }) => {
  const { sent } = await open(page);
  await dots(page, 's-train').click();
  await expect(menu(page, 's-train').getByRole('button')).toHaveText(['Change', 'Take it off']);
  await menu(page, 's-train').getByRole('button', { name: 'Change' }).click();
  const form = page.getByRole('form', { name: 'Change this step' });
  await form.getByLabel('Due (optional)').fill('2027-01-20');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 's-train')).toContainText('due Jan 20, 2027');
  await pick(page, 's-train', 'Take it off');
  await expect(row(page, 's-train')).toHaveCount(0);
  expect(sent).toEqual([[`/projects/${PID}/milestones/s-train`, { due_date: '2027-01-20' }], [`/projects/${PID}/milestones/s-train`, { delete: true }]]);
});

test('1072: one a teammate took off first says so and goes; a save that fails keeps what was typed', async ({ page }) => {
  await open(page, { refuse: { 's-about': { status: 404, body: { error: 'not_found', message: 'That step isn’t on this project any more.' } }, 's-photos': { status: 502, body: { error: 'write_failed', message: 'That didn’t save. Try again in a moment.' } } } });
  await pick(page, 's-about', 'Take it off');
  await expect(toast(page, 'That step isn’t on this project any more.')).toBeVisible();
  await expect(row(page, 's-about')).toHaveCount(0);
  await pick(page, 's-photos', 'Change');
  const form = page.getByRole('form', { name: 'Change this step' });
  await form.getByLabel('What needs doing?').fill('Send your shop photos');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page, 'That didn’t save. Try again in a moment.')).toBeVisible();
  await expect(form.getByLabel('What needs doing?')).toHaveValue('Send your shop photos');
  await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
});

test('1072: a ⋯ menu closes with Escape, on a press elsewhere, and when Tab leaves it', async ({ page }) => {
  await open(page);
  const items = menu(page, 's-about');
  await dots(page, 's-about').click();
  await expect(items).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(items).toBeHidden();
  await expect(dots(page, 's-about')).toBeFocused();
  await dots(page, 's-about').click();
  await page.locator('#dtitle').click();
  await expect(items).toBeHidden();
  await dots(page, 's-about').click();
  await dots(page, 's-photos').click();   // another one: the first gives way
  await expect(menu(page, 's-photos')).toBeVisible();
  await expect(items).toBeHidden();
  await page.keyboard.press('Escape');
  if (test.info().project.use.hasTouch) return;   // Tab is a keyboard's
  await dots(page, 's-about').focus();
  await page.keyboard.press('Enter');
  await expect(items).toBeVisible();
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); await expect(items).toBeVisible(); }
  await page.keyboard.press('Tab');
  await expect(items).toBeHidden();
  // the project's own ⋯ keeps to the same three
  await page.locator('#projMoreBtn').click();
  await expect(page.locator('#projMore .smore-b')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#projMore .smore-b')).toBeHidden();
  await expect(page.locator('#projMoreBtn')).toBeFocused();
});

// Builder item 1081: "None of the 10 standard delivery steps are on this project yet, there is nothing for progress to count"
// stood under a bar that counted its steps, for as long as the project had only steps of its own.
test('1081: a project with steps of its own isn’t told there is nothing to count @touch', async ({ page }) => {
  const { sent } = await open(page, { ten: true });
  const card = page.locator('#progressCard');
  await expect(card).toContainText('0 of 4 done');
  await expect(card).not.toContainText('nothing for progress to count');
  const add = card.getByRole('button', { name: 'Add the 10 standard steps' });
  if (test.info().project.use.hasTouch) { const small = (await smallTargets(page, '#progressCard .stepmore')); expect(small, say(small)).toEqual([]); }
  await add.click();
  await expect.poll(() => sent).toEqual([['the ten', { all: true }]]);
});
test('1081: one with no steps at all still is', async ({ page }) => {
  await open(page, { ten: true, none: true });
  await expect(page.locator('#progressCard .stepnudge')).toContainText('so there’s nothing for progress to count');
  await expect(page.getByRole('button', { name: 'Add all 10 standard steps' })).toBeVisible();
});
test('1081: a finished project is offered no standard steps', async ({ page }) => {
  await open(page, { ten: true, status: 'complete' });
  await expect(page.locator('#addAllSteps')).toHaveCount(0);
});
