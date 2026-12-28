import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { smallTargets, say } from './helpers/tap-walk';

// Builder item 1091 (Dec 27 2026): whatever the picture service's reason for a no was, the page said
// "Please try again" in a line that went away. What the server now answers (routes/visual.ts, held by
// tests/presence/pictures_refused_1091_test.mjs) is said here, and stays: making pictures isn't working right now, and
// trying again won't help. A hiccup still says try again, and what was typed is still in its box.
// Made-up names only.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const IMG = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="30"><rect width="80" height="30" fill="#b9471f"/></svg>');
const KINDS = { data: { available: true, kinds: [{ kind: 'hero', label: 'Page banner', purpose: 'The wide image across the top of a page.', width: 1600, height: 900, aspect: '16:9' }] } };
const PLAN = { data: { id: 'p9', kind: 'hero', title: 'Page banner: the oven', summary: 'Two takes on the oven.', status: 'proposed', variations: [{ id: 'a', preview_url: IMG }, { id: 'b', preview_url: IMG }] } };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const door = (path: string) => (u: URL) => u.pathname.endsWith('/functions/v1/presence' + path);
const OFF = { error: 'pictures_off', message: 'Making pictures isn’t working right now, and trying again won’t help. Nothing was saved.' };
const OFF_MORE = { error: 'pictures_off', message: 'Making pictures isn’t working right now, and trying again won’t help. Your earlier options are untouched.' };
const HICCUP = { error: 'failed', message: 'That didn’t come through. Nothing was saved. Please try again in a moment.' };

const note = (page: Page) => page.getByRole('alert').filter({ hasText: 'Making pictures isn’t working right now' });
async function open(page: Page, first: unknown) {
  let answer = first;
  await installApp(page, { api: { '/visual/kinds': KINDS, '/visual/plans': { data: [] } } });
  await page.route(door('/visual/generate'), (r) => r.fulfill(answer === PLAN ? json(PLAN) : json(answer, 502)));
  await page.goto('/visual-studio.html');
  await page.locator('[data-kind="hero"]').click();
  await page.locator('#subject').fill('The oven on a cold morning.');
  return { next: (a: unknown) => { answer = a; }, go: () => page.locator('#go').click() };
}

test('1091: a refused key says that making pictures isn’t working, and trying again won’t help @touch', async ({ page }) => {
  const p = await open(page, OFF);
  await p.go();
  await expect(note(page)).toContainText('Trying again won’t help. Nothing was saved.');
  await expect(note(page)).toBeInViewport();
  await expect(note(page).getByRole('link', { name: 'upload to your Files' })).toHaveAttribute('href', '/files.html');
  await expect(page.locator('.dds-toast')).toHaveCount(0);                       // said once, where it stays
  await expect(page.getByText(/please try again/i)).toHaveCount(0);
  await expect(page.locator('#subject')).toHaveValue('The oven on a cold morning.');
  const small = await smallTargets(page, '#planhost');
  expect(small, say(small)).toEqual([]);
  const axe = await new AxeBuilder({ page }).include('#main').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  // once it works, the note goes and the options are there
  p.next(PLAN); await p.go();
  await expect(page.locator('#options .opt')).toHaveCount(2);
  await expect(note(page)).toHaveCount(0);
});

test('1091: a hiccup still says to try again', async ({ page }) => {
  const p = await open(page, HICCUP);
  await p.go();
  await expect(page.locator('.dds-toast')).toContainText('Please try again in a moment.');
  await expect(note(page)).toHaveCount(0);
});

test('1091: Make more like these and Change something say the same, and the options and the words stay @touch', async ({ page }) => {
  const p = await open(page, PLAN);
  let again: unknown = OFF_MORE;
  await page.route(door('/visual/plans/p9/vary'), (r) => r.fulfill(json(again, 502)));
  await page.route(door('/visual/plans/p9/edit'), (r) => r.fulfill(json(again, 502)));
  await p.go();
  await expect(page.locator('#options .opt')).toHaveCount(2);
  await page.locator('[data-vary]').click();
  await expect(note(page)).toContainText('Trying again won’t help. Your earlier options are untouched.');
  await expect(page.locator('#options .opt')).toHaveCount(2);

  await page.locator('[data-editopen]').click();
  await page.locator('#editin').fill('warmer light');
  await page.locator('[data-editgo]').click();
  await expect(note(page)).toHaveCount(1);
  await expect(page.locator('#editin')).toBeVisible();
  await expect(page.locator('#editin')).toHaveValue('warmer light');
  await expect(page.locator('[data-editopen]')).toHaveAttribute('aria-expanded', 'true');

  again = { error: 'not_this_one', message: 'The picture service won’t make that one. Change the words and try again. Your earlier options are untouched.' };
  await page.locator('[data-editgo]').click();
  await expect(page.locator('.dds-toast')).toContainText('Change the words and try again.');
  await expect(note(page)).toHaveCount(0);
  await expect(page.locator('#editin')).toHaveValue('warmer light');
});
