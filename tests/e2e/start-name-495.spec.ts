import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Sales item 495 (Dec 27 2026): with nobody on a deal, Start building saved the customer under the deal's own
// private title, and they read it at the top of their portal. Now the box asks who they are. The pretend
// studio below answers as the server does: no name, nothing saved. Names are made up.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* a page that never quiets is the test's own failure */ }); });

const PRIVATE = 'Pine Street, cheap', ASKS = 'Nobody on this deal has a name yet. Type their name, or add them to the deal first.';
type Body = { name?: string; target_date?: string };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function start(page: Page, answer: (b: Body) => { status?: number; body: unknown }) {
  const sent: Body[] = [];
  await pinClock(page, '2026-12-27T18:00:00Z');
  await installApp(page, { api: {} });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/deals/d-495/convert'), (route) => {
    const b = (route.request().postDataJSON() || {}) as Body; sent.push(b);
    const a = answer(b); return route.fulfill(json(a.body, a.status));
  });
  await page.goto('/customers.html');
  await page.waitForFunction(() => !!(window as any).ddsAddCustomer?.start && !!(window as any).ddsApi);
  await page.evaluate((title) => {
    const w = window as any;
    w.ddsAddCustomer.start({ request: (method: string, path: string, body: unknown) => w.ddsApi(path, { method, body }), toast: w.ddsToast, mode: 'deal', deal_id: 'd-495', client_id: '', name: title, email: '', has: {} });
  }, PRIVATE);
  await expect(box(page)).toBeVisible();
  return sent;
}
const box = (page: Page) => page.locator('#startDlg');
const press = (page: Page) => box(page).getByRole('button', { name: 'Start building' }).click();
const name = (page: Page) => box(page).getByLabel('Their name or business');
const done = (page: Page) => box(page).locator('#st-done');
/** As the server: a name, or nothing is saved. */
const server = (b: Body) => (b.name ? { body: { data: { converted: true, client_id: 'c-pine', name: b.name.trim(), project_id: 'p-pine', site_id: null, target_date: b.target_date || null } } } : { status: 422, body: { error: 'needs_name', message: ASKS } });

test.describe('495: Start building asks who they are when the deal doesn’t say', () => {
  test('no name on the deal: it asks, and saves them under what is typed @touch', async ({ page }) => {
    const sent = await start(page, server);
    await expect(name(page)).toBeHidden();   // most deals have a person: nothing more to fill in
    await box(page).getByLabel('Target date (optional)').fill('2027-01-20');
    await press(page);
    await expect(box(page).getByRole('alert')).toHaveText(ASKS);
    await expect(name(page)).toBeFocused();
    await expect(done(page)).toBeHidden();
    expect((await new AxeBuilder({ page }).include('#startDlg').analyze()).violations.map((v) => v.id)).toEqual([]);
    const small = await smallTargets(page, '#startDlg'); expect(small, say(small)).toEqual([]);
    await name(page).fill('Pine Street Books');
    await press(page);
    await expect(done(page)).toContainText('Pine Street Books is your customer, with their project');
    await expect(done(page)).toContainText('The target date is Jan 20, 2027.');   // what was typed before the question stayed
    await expect(done(page)).not.toContainText(PRIVATE);
    await expect(name(page)).toBeHidden();
    expect(sent).toEqual([{ target_date: '2027-01-20' }, { target_date: '2027-01-20', name: 'Pine Street Books' }]);
  });

  test('the name comes from the agreement they signed: the box says who was saved', async ({ page }) => {
    const sent = await start(page, () => ({ body: { data: { converted: true, client_id: 'c-pine', name: 'Nora Pine', project_id: 'p-pine', site_id: null, target_date: null } } }));
    await press(page);
    await expect(done(page)).toContainText('Nora Pine is your customer, with their project');
    await expect(done(page)).not.toContainText(PRIVATE);
    expect(sent).toEqual([{}]);
  });

  test('something else in the way: it says so and asks nothing', async ({ page }) => {
    await start(page, () => ({ status: 502, body: { error: 'read_failed', message: 'We couldn’t load everything we needed just now, so we stopped there. Please try again in a moment.' } }));
    await press(page);
    await expect(box(page).getByRole('alert')).toContainText('Please try again in a moment.');
    await expect(name(page)).toBeHidden();
    await expect(box(page).getByRole('button', { name: 'Start building' })).toBeEnabled();
  });
});
