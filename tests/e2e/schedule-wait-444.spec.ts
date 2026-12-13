import { test, expect, Page, Route } from '@playwright/test';
import { mountCanvas } from './helpers/editor';
import { touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── "A publish is still waiting" (builder list item 444, full review of Nov 29 2026) ──
// After a publish by hand goes live over a publish scheduled for later, the editor asks what to do
// with the waiting one. The shared question box answered Escape as "Cancel it", so a person who only
// wanted the box gone lost their scheduled publish; and "Update it" cancelled before scheduling
// again, so a schedule that failed left nothing waiting. Now: three answers, Escape is "Leave it",
// and the old one is cancelled only once today's is in. (The scheduler's half, a blog post or a timed
// section not counting as a newer site and the held copy going out with today's posts and clock,
// is tests/presence/scheduled_work_239_test.mjs.)
// Hermetic; the computer's path (the question is the same on every device).

test.beforeEach(async ({ page }) => { test.skip(touchScreen(), 'the computer’s path'); await pinClock(page); });   // a waiting publish on Dec 24, seen from PINNED_NOW
const WAITING = { id: 'sc-1', kind: 'publish', scheduled_for: '2026-12-24T18:00:00Z', summary: 'Holiday hours', created_at: '2026-11-20T10:00:00Z' };
async function mountWaiting(page: Page, opts: { scheduleFails?: boolean; waiting?: Record<string, unknown>; noAsk?: boolean } = {}) {
  const row = opts.waiting || WAITING;
  const writes: Array<{ path: string; body: unknown }> = [];
  await mountCanvas(page, { beforeGoto: (p) => p.route('**/functions/v1/presence/**', (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const m = route.request().method();
    if (m === 'GET' && path === '/schedule') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { scheduled: writes.some((w) => w.path.endsWith('/cancel')) ? [] : [row] } }) });
    if (m !== 'POST') return route.fallback();
    writes.push({ path, body: route.request().postDataJSON() });
    if (path === '/publish') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { status: 'live', message: 'Your site is live.' } }) });
    if (path === '/schedule' && opts.scheduleFails) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save — please try again.' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
  }) });
  await page.evaluate(() => (0, eval)('runPublish(document.createElement("button"), false)'));
  const ask = page.locator('dialog#waitPubDlg[open]');
  if (opts.noAsk) return { writes, ask };
  await expect(ask).toContainText('A publish is still waiting for Dec 24, 2026');
  await expect(ask.getByRole('button')).toHaveText(['Leave it', 'Cancel it', 'Update it']);
  return { writes, ask };
}

test('444: Escape leaves the waiting publish as it is', async ({ page }) => {
  const { writes, ask } = await mountWaiting(page);
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  // review Dec 13 (01 #3): "It still publishes" was untrue: the scheduler sets aside one a newer version went live over
  await expect(page.locator('.dds-toast').last()).toContainText('Left waiting. If a newer version is live at Dec 24, 2026');
  expect(writes.map((w) => w.path)).toEqual(['/publish']);   // nothing cancelled, nothing scheduled
});

test('444: …and so does Leave it', async ({ page }) => {
  const { writes, ask } = await mountWaiting(page);
  await ask.getByRole('button', { name: 'Leave it' }).click();
  await expect(ask).toHaveCount(0);
  expect(writes.map((w) => w.path)).toEqual(['/publish']);
});

test('444: Update it whose schedule fails keeps the publish already waiting', async ({ page }) => {
  const { writes, ask } = await mountWaiting(page, { scheduleFails: true });
  await ask.getByRole('button', { name: 'Update it' }).click();
  await expect(page.locator('.dds-toast').last()).toContainText('The publish already waiting is unchanged.');
  expect(writes.map((w) => w.path)).toEqual(['/publish', '/schedule']);   // never cancelled
});

test('444: Cancel it still cancels, and only that', async ({ page }) => {
  const { writes, ask } = await mountWaiting(page);
  await ask.getByRole('button', { name: 'Cancel it' }).click();
  await expect.poll(() => writes.map((w) => w.path)).toEqual(['/publish', '/schedule/sc-1/cancel']);
  await expect(page.locator('.dds-toast').last()).toContainText('Canceled. Nothing will happen at that time.');
});

// ── Review Dec 13 (report 01 #3): "Leave it" said the waiting publish still went out ──
// The scheduler sets aside a publish that a newer version went live over, so Leave it and Cancel it
// ended the same way and only one said so. The server now says which ones it will set aside
// (GET /schedule's set_aside); the box says what is true, and doesn't ask about one that still goes.
test('review Dec 13: one the server will set aside is said to be, in the box and after Leave it', async ({ page }) => {
  const { writes, ask } = await mountWaiting(page, { waiting: { ...WAITING, set_aside: true } });
  await expect(ask).toContainText('A newer version just went live, so at that time it will be set aside, not published. Update it to today’s version to keep it, or cancel it.');
  await ask.getByRole('button', { name: 'Leave it' }).click();
  await expect(page.locator('.dds-toast').last()).toContainText('Left waiting. At Dec 24, 2026');
  await expect(page.locator('.dds-toast').last()).toContainText('it will be set aside, because a newer version is live. To keep it, update it under Waiting to publish in Versions.');
  expect(writes.map((w) => w.path)).toEqual(['/publish']);
});

test('review Dec 13: one the server knows still goes is not asked about', async ({ page }) => {
  const { writes, ask } = await mountWaiting(page, { waiting: { ...WAITING, set_aside: false }, noAsk: true });
  await expect.poll(() => writes.map((w) => w.path)).toEqual(['/publish']);
  await page.evaluate(() => (0, eval)('warnWaitingPublish()'));   // the box's own check, run to its end: it asks nothing
  await expect(ask).toHaveCount(0);
  expect(writes.map((w) => w.path)).toEqual(['/publish']);
});
