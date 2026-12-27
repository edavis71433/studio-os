import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Sales item 476 (Dec 27 2026): a project started from a deal was named by the deal's own title, the studio's private
// label, and its client read that name in their portal. New projects take the client's name for the work
// (tests/presence/project_names_476_test.mjs). The ones already there keep theirs, and Projects shows the studio once
// which they are, with the client's name for the work beside each. The pretend studio keeps what it is sent. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const P = (n: number) => `47600000-0000-4000-8000-00000000000${n}`;
const LIST = () => [
  { id: P(1), name: 'Second website', customer: 'Harbor Bakery', theirs: 'Online ordering for Harbor Bakery', from: 'proposal' },
  { id: P(2), name: 'Quill, rush job', customer: 'Quill & Fern', theirs: 'Quill & Fern', from: 'customer' },
];
const project = (n: number, name: string, extra = {}) => ({ id: P(n), name, status: 'active', client_visible: true, client_id: 'c-' + n, deal_id: 'd-' + n, start_date: null, target_date: null, updated_at: `2026-12-2${n}T00:00:00Z`, ...extra });
type Sent = [method: string, path: string, body: unknown];

async function open(page: Page, o: { list?: unknown[]; looked?: boolean; projects?: unknown[]; at?: string } = {}) {
  const sent: Sent[] = [], asked = { names: 0 };
  let looked = !!o.looked;
  const rows = (o.projects || [project(1, 'Second website'), project(2, 'Quill, rush job'), project(3, 'Willow Spa website')]) as Array<Record<string, unknown>>;
  const api: Record<string, unknown> = {
    '/projects': () => ({ data: rows, is_studio_view: true }), '/projects/progress': { data: {} }, '/support': { data: [] },
    '/studio/customers': { data: [{ client_id: 'c-1', name: 'Harbor Bakery', customer_site_id: null, status: 'active' }, { client_id: 'c-2', name: 'Quill & Fern', customer_site_id: null, status: 'active' }, { client_id: 'c-3', name: 'Willow Spa', customer_site_id: null, status: 'active' }] },
    'GET /projects/names': () => {
      asked.names++;
      const list = looked ? [] : (o.list || LIST()).filter((l) => rows.find((r) => r.id === (l as { id: string }).id)?.name === (l as { name: string }).name);
      return { data: { looked, count: list.length, projects: list } };
    },
    'POST /projects/names': () => { sent.push(['POST', '/projects/names', null]); looked = true; return { data: { looked: true } }; },
  };
  for (const r of rows) api['PATCH /projects/' + r.id] = (b: Record<string, unknown>) => { sent.push(['PATCH', '/projects/' + r.id, b]); Object.assign(r, b); return { data: r }; };
  await pinClock(page, '2026-12-27T18:00:00Z');
  await installApp(page, { api: api as never });
  await page.goto(o.at || '/projects.html');
  await expect(page.locator('#list')).toContainText(String(rows[0].name));
  return { sent, asked };
}
const card = (page: Page) => page.locator('#namesCard');
const toast = (page: Page, words: string) => page.locator('.dds-toast', { hasText: words });

test('the studio is shown the projects that carry their deal’s title, with the client’s name for each @touch', async ({ page }) => {
  await open(page);
  await expect(card(page).getByRole('heading')).toHaveText('2 projects still have your own name for the deal');
  await expect(card(page).locator('li')).toHaveCount(2);
  await expect(card(page).locator('li').nth(0)).toContainText('Second website');
  await expect(card(page).locator('li').nth(0)).toContainText('Harbor Bakery’s proposal calls it “Online ordering for Harbor Bakery”.');
  await expect(card(page).locator('li').nth(1)).toContainText('No proposal gives it a name. Quill & Fern is their own name.');
  await expect(card(page)).not.toContainText('Willow');
  await settled(page);
  expect((await new AxeBuilder({ page }).include('#namesCard').analyze()).violations.map((v) => v.id)).toEqual([]);
  if (test.info().project.use.hasTouch) expect(say(await smallTargets(page, '#namesCard'))).toBe('');   // a finger's size, where there are fingers
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('a press renames one, Undo puts it back, and nothing else is changed', async ({ page }) => {
  const { sent } = await open(page);
  await card(page).getByRole('button', { name: 'Rename “Second website” to “Online ordering for Harbor Bakery”' }).click();
  await expect(page.locator('#list')).toContainText('Online ordering for Harbor Bakery');
  await expect(card(page).getByRole('heading')).toHaveText('1 project still has your own name for the deal');
  await expect(card(page).getByRole('heading')).toBeFocused();
  expect(sent).toEqual([['PATCH', '/projects/' + P(1), { name: 'Online ordering for Harbor Bakery' }]]);
  await toast(page, 'Renamed to “Online ordering for Harbor Bakery”.').getByRole('button', { name: 'Undo' }).click();
  await expect(card(page).locator('li').nth(0)).toContainText('Second website');
  await expect(page.locator('#list')).toContainText('Second website');
  expect(sent[1]).toEqual(['PATCH', '/projects/' + P(1), { name: 'Second website' }]);
});

test('kept as they are, the list goes and isn’t shown or asked for again', async ({ page }) => {
  const { sent, asked } = await open(page);
  await card(page).getByRole('button', { name: 'Keep the rest as they are' }).click();
  await expect(card(page)).toBeHidden();
  await expect(toast(page, 'Kept. You can rename a project any time on its own page.')).toBeVisible();
  expect(sent).toEqual([['POST', '/projects/names', null]]);
  await page.reload();
  await expect(page.locator('#list')).toContainText('Quill, rush job');
  await settled(page);
  await expect(card(page)).toBeHidden();
  expect(asked.names).toBe(1);
});

test('with none to show, or no project from a deal, the page says nothing', async ({ page }) => {
  await open(page, { list: [] });
  await settled(page);
  await expect(card(page)).toBeHidden();
  const { asked } = await open(page, { projects: [project(1, 'Shelf labels', { deal_id: null })] });
  await settled(page);
  await expect(card(page)).toBeHidden();
  expect(asked.names).toBe(0);
});
