import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, OWNER_SESSION, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Builder item 677, finding F301 (Dec 22 2026): one failed read while a page started left somebody who was
// signed in with no menu and a "Sign in" link, and nothing asked again: the page had to be opened afresh, or
// the person signed in a second time for nothing. Now the frame asks again by itself, says so when it still
// can't, and never shows "Sign in" to somebody whose sign-in is good. The page itself is left alone.

const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const API = { '/portal/context': CTX, '/sales/tasks': { data: { items: [], done: [], now: 0 } }, '/sales/contacts': { data: [] }, '/studio/customers': { data: [] }, '/sales/deals': { data: [] } };
const down = (r: Route) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' });
const gone = (r: Route) => r.abort('connectionfailed');

/** Who-is-this, answered by `how` while it is set, else as the server answers. Also notes a "Sign in" link that was
 *  ever in the frame, however briefly, and marks the page so a reload would show. */
async function openWith(page: Page, how: ((r: Route) => unknown) | null, times = Infinity) {
  const state = { how, left: times, asked: 0 };
  await page.addInitScript(() => {
    const look = () => { if (document.querySelector('#dds-shell a[aria-label="Sign in"]')) (window as unknown as { __saidSignIn: boolean }).__saidSignIn = true; };
    new MutationObserver(look).observe(document, { childList: true, subtree: true });
  });
  await installApp(page, { api: API });
  await page.route((u) => u.pathname.endsWith('/presence/portal/context'), (r) => {
    state.asked++;
    if (state.how && state.left-- > 0) return state.how(r);
    return r.fallback();
  });
  return state;
}
const frame = (page: Page) => page.locator('#dds-shell');
/** the menu, wherever this device has it: the side or top bar, or the bar at the foot of a phone */
const menu = (page: Page) => page.locator('#dds-shell .dds-nav a[href="/inbox.html"], #dds-shell .dds-nav [data-href="/inbox.html"], #dds-mbar [data-mbar="inbox"]').locator('visible=true').first();
/** Notes each time the frame sets its next try (askMenu, shell.js). After page.clock.install(), whose own timer runs all the
 *  time, so settled() never sees such a page quiet. */
const noteTries = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __tries: number }, later = window.setTimeout; w.__tries = 0;
  window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) => { if (typeof fn === 'function' && fn.name === 'askMenu') w.__tries++; return later(fn, ms, ...a); }) as typeof window.setTimeout;
});
const nextIsDue = (page: Page, tries: number) => expect.poll(() => page.evaluate(() => (window as unknown as { __tries: number }).__tries)).toBe(tries);
const saidSignIn = (page: Page) => page.evaluate(() => (window as unknown as { __saidSignIn?: boolean }).__saidSignIn === true);
const SORRY = 'Couldn’t load the menu.';

test.describe('Builder 677 (F301): the menu comes back by itself after a failed read', () => {
  for (const [what, how] of [['the server was out', down], ['the connection dropped', gone]] as const) {
    test(`one failed read as the page starts, ${what}: the menu comes without a reload and without "Sign in"`, async ({ page }) => {
      const read = await openWith(page, how, 1);
      await page.goto('/todos.html');
      await page.evaluate(() => { (window as unknown as { __samePage: number }).__samePage = 1; });
      await page.locator('#addTitle').fill('Call Ivy');
      await expect(menu(page)).toBeVisible();
      expect(read.asked).toBe(2);
      expect(await saidSignIn(page)).toBe(false);
      await expect(page.locator('#addTitle')).toHaveValue('Call Ivy');   // what was being typed is still there
      expect(await page.evaluate(() => (window as unknown as { __samePage?: number }).__samePage)).toBe(1);
      await expect(frame(page)).not.toContainText(SORRY);
    });
  }

  test('while the server stays out the frame says so, and Try again asks at once', async ({ page }) => {
    const read = await openWith(page, down);
    await page.clock.install();
    await page.goto('/todos.html');
    await expect(page.locator('#addTitle')).toBeVisible();
    await page.clock.runFor(1_500);
    await expect(frame(page).getByRole('status')).toContainText(SORRY);
    expect(await saidSignIn(page)).toBe(false);
    await page.clock.pauseAt(new Date(Date.now() + 3600_000));   // the try that was due goes out with the jump, and from here nothing asks by itself
    const again = frame(page).getByRole('button', { name: 'Try again' });
    await again.press('Enter');
    await expect(again).toBeVisible();   // still out: "Trying…", then offered again. So nothing is on its way now
    const before = read.asked;
    read.how = null;
    await again.press('Enter');
    await expect(menu(page)).toBeVisible();
    expect(read.asked).toBe(before + 1);
    await expect(frame(page)).not.toContainText(SORRY);
    expect(await page.evaluate(() => document.getElementById('dds-shell')!.contains(document.activeElement))).toBe(true);   // the keyboard stays in the frame, not at the top of the page
  });

  test('on the smallest phone the line and its button stay inside the bar', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openWith(page, down);
    await page.clock.install();
    await page.goto('/todos.html');
    await expect(page.locator('#addTitle')).toBeVisible();
    await page.clock.runFor(1_500);
    await expect(frame(page).getByRole('status')).toContainText(SORRY);
    const cutOff = await page.evaluate(() => {
      const bar = document.getElementById('dds-shell')!.getBoundingClientRect(), say = document.querySelector('.dds-nomenu')!;
      const words = document.createRange(); words.selectNode(say.firstChild!);
      return [words, say.querySelector('button')!].map((x) => x.getBoundingClientRect())
        .filter((b) => b.top < bar.top || b.bottom > bar.bottom || b.left < bar.left || b.right > bar.right).length;
    });
    expect(cutOff).toBe(0);
  });

  test('it goes on asking by itself, less and less often, and at once when the connection is back', async ({ page }) => {
    const read = await openWith(page, gone);
    await page.clock.install();
    await noteTries(page);
    await page.goto('/todos.html');
    await expect(page.locator('#addTitle')).toBeVisible();
    for (const [ms, asked] of [[1_100, 2], [3_100, 3], [10_100, 4], [30_100, 5], [60_100, 6]] as const) {
      await expect.poll(() => read.asked).toBe(asked - 1);
      await nextIsDue(page, asked - 1);   // the page has heard that one fail and set its next try
      await page.clock.runFor(ms);
      await expect.poll(() => read.asked).toBe(asked);
    }
    await expect(frame(page).getByRole('status')).toContainText(SORRY);
    await nextIsDue(page, 6);
    read.how = null;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(menu(page)).toBeVisible();
    expect(await saidSignIn(page)).toBe(false);
  });

  test('the connection coming back while a try is still on its way is not missed', async ({ page }) => {
    const read = await openWith(page, gone);
    await page.clock.install();
    await noteTries(page);
    await page.goto('/todos.html');
    await expect(page.locator('#addTitle')).toBeVisible();
    for (const [ms, asked] of [[1_100, 2], [3_100, 3], [10_100, 4]] as const) {
      await expect.poll(() => read.asked).toBe(asked - 1);
      await nextIsDue(page, asked - 1);   // the page has heard that one fail and set its next try
      await page.clock.runFor(ms);
      await expect.poll(() => read.asked).toBe(asked);
    }
    await expect(frame(page).getByRole('status')).toContainText(SORRY);
    await nextIsDue(page, 4);   // as the test above: the page has heard the fourth fail, so its next try is set before the clock moves on
    let drop = () => { /* set once the next try has gone out */ };
    read.how = (r) => new Promise<void>((done) => { drop = () => { void gone(r).then(done); }; });
    await page.clock.runFor(30_100);
    await expect.poll(() => read.asked).toBe(5);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));   // back, but this try began before that, and fails
    read.how = null;
    drop();
    await expect(menu(page)).toBeVisible();   // a second later, not a minute
    expect(read.asked).toBe(6);
  });

  test('a try already out that works leaves the keyboard in the frame', async ({ page }) => {
    let answer = () => { /* set once the third try has gone out */ };
    const read = await openWith(page, down);
    read.how = (r) => read.asked < 3 ? down(r) : new Promise<void>((done) => { answer = () => { void r.fallback().then(done); }; });
    await page.clock.install();
    await page.goto('/todos.html');
    await expect(page.locator('#addTitle')).toBeVisible();
    await expect.poll(async () => { await page.clock.runFor(500); return read.asked; }, { intervals: [50] }).toBe(3);
    const again = frame(page).getByRole('button', { name: 'Try again' });
    await again.focus();   // the keyboard gets to the button while that try is out
    await expect(again).toBeFocused();
    answer();
    await expect(menu(page)).toBeVisible();
    expect(await page.evaluate(() => document.getElementById('dds-shell')!.contains(document.activeElement))).toBe(true);
  });

  test('a sign-in that couldn’t be renewed just now is not a missing one', async ({ page }) => {
    // the sign-in library itself, with a sign-in kept on this device that ran out an hour ago
    const token = 'e30.' + Buffer.from(JSON.stringify({ sub: 'e2e-owner', aal: 'aal1', amr: [] })).toString('base64') + '.sig';
    let renew = false;
    await openWith(page, null);
    await page.addInitScript((s) => { if (!localStorage.getItem('dds-portal-auth')) localStorage.setItem('dds-portal-auth', JSON.stringify(s)); }, { ...OWNER_SESSION, access_token: token, expires_at: Math.floor(Date.now() / 1000) - 3600 });
    await page.route(/\/vendor\/supabase-js/, (r) => r.continue());
    await page.route(/\/auth\/v1\/token(\?|$)/, (r) => renew
      ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...OWNER_SESSION, access_token: token }) })
      : r.abort('internetdisconnected'));
    // once they're in, the frame keeps the tips they have seen on their account: answered here, and waited for below, so the page doesn't close on it
    let tips = 0;
    await page.route(/\/auth\/v1\/user(\?|$)/, (r) => { tips++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OWNER_SESSION.user) }); });
    await page.clock.install();
    await page.goto('/todos.html');
    // the library tries for half a minute before it gives up; then the frame asks again
    await expect.poll(async () => { await page.clock.runFor(2_000); return frame(page).innerText(); }, { timeout: 25_000, intervals: [50] }).toContain(SORRY);
    expect(await saidSignIn(page)).toBe(false);
    renew = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(async () => { await page.clock.runFor(500); return menu(page).isVisible(); }, { timeout: 20_000, intervals: [50] }).toBe(true);
    expect(await saidSignIn(page)).toBe(false);
    await expect.poll(async () => { await page.clock.runFor(500); return tips; }).toBeGreaterThan(0);
  });

  test('nobody signed in still gets "Sign in", and the way back to this page', async ({ page }) => {
    await installApp(page, { session: null, api: {} });
    await page.goto('/todos.html');
    await expect(frame(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/studio.html');
    await expect(frame(page)).not.toContainText(SORRY);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-return') || '{}').path)).toBe('/todos.html');
  });

  test('a server that answers no is not asked again', async ({ page }) => {
    const read = await openWith(page, (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'no_site', message: 'No workspace' }) }));
    await page.clock.install();
    await page.goto('/todos.html');
    await expect(frame(page).locator('.dds-brand')).toBeVisible();
    await expect.poll(() => read.asked).toBeGreaterThan(0);
    const asked = read.asked;
    await page.clock.runFor(70_000);
    await expect(frame(page)).not.toContainText(SORRY);
    expect(read.asked).toBe(asked);
  });
});
