import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, onAsk } from './helpers/app';
import { pinClock } from './helpers/clock';
import { PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// Sales item 540: a proposal opened from its own address after its deal was deleted. The page says where the deal is, Send
// is off, and Bring it back puts both right without leaving the page. Made-up data only; every write is planned here.
const GONE = { deal: null, contact: null, deal_gone: true };
const note = (page: Page) => page.locator('#notes .ed-note');
async function open(page: Page, first: unknown, o: { sendSays?: { status: number; body: unknown }; restore?: { status: number; body: unknown } } = {}) {
  const calls: string[] = []; let back = false;
  await pinClock(page, '2026-12-22T20:00:00Z');
  await installApp(page, { api: {} });
  await page.route((u) => new RegExp(`/sales/(proposals/${PAGE_ID}/(page|send)|deals/${DEAL_ID}/restore)$`).test(u.pathname), async (route) => {
    const path = new URL(route.request().url()).pathname, method = route.request().method();
    if (method === 'OPTIONS') return route.fallback();
    const what = path.split('/').pop()!, say = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (method !== 'GET') calls.push(`${method} ${what}`);
    if (what === 'restore') { if (!o.restore) back = true; return say(o.restore?.body ?? { data: { restored: true } }, o.restore?.status); }
    if (what === 'send') return say(o.sendSays?.body ?? { data: {}, url: 'x', emailed: true }, o.sendSays?.status);
    if (method === 'PUT') return say({ data: { id: PAGE_ID, title: 'A new website for Corner Café', status: 'draft' } });
    return say(back ? editorRead() : first);
  });
  await page.goto(`/proposal.html?id=${PAGE_ID}`);
  await expect(page.locator('.pp')).toBeVisible();
  return calls;
}

test('the page says the deal is in Recently deleted, Send is off, and Bring it back puts both right @touch', async ({ page }) => {
  const calls = await open(page, editorRead(GONE));
  await expect(note(page).first()).toHaveText(/This proposal’s deal is in Recently deleted, so it can’t be sent until you bring it back\./);
  await expect(page.locator('#send')).toBeDisabled();
  expect((await new AxeBuilder({ page }).include('#notes').include('.ed-bar').analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.getByRole('button', { name: 'Bring it back' })).toHaveCount(0);
  await expect(page.locator('#send')).toBeEnabled();
  await expect(page.locator('#send')).toHaveText('Send to Sam');
  await expect(page.locator('#send')).toBeFocused();
  await expect(page.locator('#undo')).toBeDisabled();
  expect(calls).toEqual(['POST restore']);
});

test('a restore that fails says so and can be pressed again', async ({ page }) => {
  await open(page, editorRead(GONE), { restore: { status: 502, body: { error: 'read_failed', message: 'That didn’t come back just now. Try again.' } } });
  await page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.getByText('That didn’t come back just now. Try again.').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bring it back' })).toBeEnabled();
  await expect(page.locator('#send')).toBeDisabled();
});

test('a tab left open while the deal was deleted: Send is refused, and the same way back shows', async ({ page }) => {
  const calls = await open(page, editorRead(), { sendSays: { status: 409, body: { error: 'deal_gone', message: 'This proposal’s deal is in Recently deleted, so it can’t be sent and its link opens nothing. Bring the deal back first.' } } });
  await onAsk(page, () => true);
  await page.locator('#send').click();
  await expect(page.getByRole('button', { name: 'Bring it back' })).toBeVisible();
  await expect(page.locator('#send')).toBeDisabled();
  await page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.locator('#send')).toBeEnabled();
  expect(calls.filter((c) => c.startsWith('POST'))).toEqual(['POST send', 'POST restore']);
});

test('one that went out before: the note says the client’s link opens nothing', async ({ page }) => {
  const read = editorRead(GONE) as { data: { proposal: Record<string, unknown> } }; read.data.proposal = { ...read.data.proposal, status: 'sent', sent_at: '2026-12-20T18:00:00Z' };
  await open(page, read);
  await expect(note(page)).toHaveCount(1);
  await expect(note(page)).toHaveText(/so the client’s link opens nothing until you bring it back\./);
  await expect(page.locator('#send')).toBeDisabled();
});
