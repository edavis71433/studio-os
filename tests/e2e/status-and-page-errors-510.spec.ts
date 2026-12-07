import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock, PINNED_NOW } from './helpers/clock';

// Builder item 510 (Dec 7 2026):
//  · A public status page (status.html) says, part by part, whether the app is working, from the
//    server's own answer (GET /status), and the two sign-in pages link to it.
//  · One catcher (page-errors.js) sends a page's script errors to the server's crash list
//    (POST /page-error): on the studio's pages through shell.js, on the client portal and the
//    sign-in pages from their own <head>, which keeps the errors that come before it loads.
//    Nothing personal goes, nothing that isn't the app's, 3 at most a page, each error once.

const ALL_OK = { ok: true, server: true, database: true, schedule: true, failures: true, crashes: true, repeats: true, repeat_part: null, email: true, settings: true, checked_at: PINNED_NOW };
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const sayOf = (page: Page, part: string) => page.locator(`[data-part="${part}"] .st-say`);

/** Every report a page sends, as the server would read it. */
async function reports(page: Page) {
  const sent: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/page-error', async (route) => {
    sent.push(JSON.parse(route.request().postData() || 'null'));
    await route.fulfill({ status: 204, body: '' });
  });
  return sent;
}

test.describe('The status page (builder item 510)', () => {
  test('everything working: one line at the top, each part by name, when it was checked', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { session: null, api: { '/status': { data: ALL_OK } } });
    await page.goto('/status.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Everything is working.');
    await expect(sayOf(page, 'app')).toHaveText('Working');
    await expect(sayOf(page, 'data')).toHaveText('Working');
    await expect(sayOf(page, 'jobs')).toHaveText('Working');
    await expect(sayOf(page, 'errors')).toHaveText('Nothing unusual');
    await expect(sayOf(page, 'email')).toHaveText('Working');
    await expect(page.locator('#stWhen')).toHaveText('Checked at 6:00 PM. This page asks again every minute.');
    await expect(page.getByText(/Studio OS/)).toHaveCount(0);   // the frame never says the product's name
    expect(await noSideScroll(page)).toBe(true);
    for (const c of await page.locator('.pf-card button, .pf-card a').all()) {
      const box = await c.boundingBox();
      expect(box!.height, `${await c.innerText()} is a finger's size`).toBeGreaterThanOrEqual(44);
    }
  });

  test('some parts in trouble: the top says so, and the parts say which, in plain words', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { session: null, api: { '/status': { data: { ...ALL_OK, ok: false, database: false, crashes: true, repeats: false, repeat_part: 'photos', email: false } } } });
    await page.goto('/status.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Some parts aren’t working right now.');
    await expect(sayOf(page, 'app')).toHaveText('Working');
    await expect(sayOf(page, 'data')).toHaveText('Having trouble');
    await expect(sayOf(page, 'errors')).toHaveText('Trouble with photos');
    await expect(sayOf(page, 'email')).toHaveText('Running late');
  });

  test('no answer at all: it says it couldn’t reach the app, and Check again asks again', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { session: null });
    let answer = false;
    await page.route('**/functions/v1/presence/status', (route) => (answer ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: ALL_OK }) }) : route.abort()));
    await page.goto('/status.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We couldn’t reach the app just now.');
    await expect(sayOf(page, 'data')).toHaveText('Not known');
    answer = true;
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Everything is working.');
  });

  test('both sign-in pages link to it', async ({ page }) => {
    await installApp(page, { session: null });
    for (const door of ['/portal.html', '/studio.html']) {
      await page.goto(door);
      const link = page.getByRole('link', { name: 'Service status' });
      await expect(link).toHaveAttribute('href', '/status.html');
      expect((await link.boundingBox())!.height, `${door}: the link is a finger's size`).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('One catcher for a page’s script errors (builder item 510)', () => {
  test('a studio page (through shell.js) sends an error once, with nothing personal in it', async ({ page }) => {
    await installApp(page, { pageErrors: true });
    const sent = await reports(page);
    await page.goto('/today.html?client=0f8fad5b-d9cb-469f-a165-70867728950e&t=secret-token');
    await page.waitForFunction(() => !!(window as unknown as { ddsPageErrors?: unknown }).ddsPageErrors);
    await page.evaluate(() => {
      const file = location.origin + '/v/1a2b3c4d5e6f/today.js?v=3';
      const e = () => new ErrorEvent('error', { message: 'Uncaught TypeError: cannot save pat.lee@bakery.example for 0f8fad5b-d9cb-469f-a165-70867728950e, call 818 555 0142', filename: file, lineno: 120, colno: 7 });
      window.dispatchEvent(e());
      window.dispatchEvent(e());   // the same error again: sent once
    });
    await expect.poll(() => sent.length).toBe(1);
    const r = sent[0];
    expect(r.page).toBe('/today.html');   // the path alone: no client id, no token
    expect(r.message).toBe('TypeError: cannot save [email] for [id], call [number]');
    expect(r.source).toBe('/v/1a2b3c4d5e6f/today.js');
    expect([r.line, r.col, r.kind]).toEqual([120, 7, 'error']);
    expect(String(r.browser)).toMatch(/^(Chrome|Safari|Edge|Firefox|Other)\b/);
    expect(JSON.stringify(r)).not.toMatch(/pat\.lee|bakery|0f8fad5b|secret|555/);
  });

  test('not the app’s, never sent: an add-on, a script that won’t say, a dropped connection; and 3 at most a page', async ({ page }) => {
    await installApp(page, { pageErrors: true });
    const sent = await reports(page);
    await page.goto('/today.html');
    await page.waitForFunction(() => !!(window as unknown as { ddsPageErrors?: unknown }).ddsPageErrors);
    await page.evaluate(() => {
      window.dispatchEvent(new ErrorEvent('error', { message: 'x is not defined', filename: 'chrome-extension://abcdef/inject.js', lineno: 1 }));
      window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.', filename: '', lineno: 0 }));
      window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: new TypeError('Failed to fetch') }));
      for (let i = 1; i <= 5; i++) window.dispatchEvent(new ErrorEvent('error', { message: `Error number ${i}`, filename: location.origin + '/today.html', lineno: i }));
    });
    await expect.poll(() => sent.length).toBe(3);
    await settled(page);
    expect(sent.map((r) => r.message)).toEqual(['Error number 1', 'Error number 2', 'Error number 3']);
  });

  test('the client portal sends a real error and a promise nobody answered', async ({ page }) => {
    await installApp(page, { pageErrors: true });
    const sent = await reports(page);
    await page.goto('/client.html');
    await page.waitForFunction(() => !!(window as unknown as { ddsPageErrors?: unknown }).ddsPageErrors);
    await page.evaluate(() => {
      setTimeout(() => { throw new RangeError('the portal broke'); }, 0);
      void Promise.reject(new Error('the portal promise'));
    });
    await expect.poll(() => sent.map((r) => `${r.kind}: ${r.message}`).sort()).toEqual(['error: RangeError: the portal broke', 'rejection: Error: the portal promise']);
    expect(sent.every((r) => r.page === '/client.html')).toBe(true);
  });

  test('a sign-in page keeps an error from before the catcher arrived, and sends it when it does', async ({ page }) => {
    await installApp(page, { session: null, pageErrors: true });
    const sent = await reports(page);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/page-errors.js', async (route) => { await held; await route.fallback(); });
    await page.goto('/portal.html', { waitUntil: 'commit' });
    await page.waitForFunction(() => Array.isArray((window as unknown as { __ddsErrs?: unknown }).__ddsErrs));
    await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'Error: early on the sign-in page', filename: location.origin + '/portal.html', lineno: 300 })));
    expect(sent).toEqual([]);   // nothing goes until the catcher is there
    release();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ page: '/portal.html', message: 'Error: early on the sign-in page', source: '/portal.html', line: 300 });
  });

  test('a page served from this computer, a preview or a test, sends nothing into the real crash list', async ({ page }) => {
    await installApp(page);
    const sent = await reports(page);
    await page.goto('/today.html');
    await page.waitForFunction(() => !!(window as unknown as { ddsPageErrors?: unknown }).ddsPageErrors);
    await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'Error: on a preview', filename: location.origin + '/today.html', lineno: 1 })));
    await settled(page);
    expect(sent).toEqual([]);
  });
});
