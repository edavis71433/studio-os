import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales item 218 (Nov 29 2026 review), the page half (the server half is in
// tests/presence/documents_nov29_test.mjs): an agreement replaced by a signed or a newer one reads
// Replaced, says why and offers no Remind; Remind goes once, then once more a week later, and the
// row and the message say which. Every name and amount is made up.

const DEAL = '22222222-2222-4222-8222-222222222222';
const at = (d: number) => daysFrom(PINNED_NOW, d);
const doc = (id: string, over: Record<string, unknown>) => ({ kind: 'contract', id, deal_id: DEAL, deal_title: 'Blue Finch Café website', deal_gone: false, title: 'Service agreement', version: 1, business: 'Blue Finch Café', person: 'Riley Park', amount_cents: 240000, state: 'out', replaced_by: null, sent_at: at(-2), opened_at: null, expires_at: null, decided_at: null, created_at: at(-3), reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: true, ...over });
const OLD = 'b1111111-1111-4111-8111-111111111111', SIGNED = 'b2222222-2222-4222-8222-222222222222', FRESH = 'b3333333-3333-4333-8333-333333333333', WAITING = 'b4444444-4444-4444-8444-444444444444', AGAIN = 'b5555555-5555-4555-8555-555555555555', NEWER = 'b6666666-6666-4666-8666-666666666666';
const ITEMS = [
  doc(OLD, { state: 'replaced', replaced_by: 'signed', sent_at: at(-26), created_at: at(-26), can_remind: false }),
  doc(SIGNED, { state: 'signed', sent_at: at(-25), created_at: at(-25), decided_at: at(-25), can_remind: false }),
  doc(FRESH, { title: 'Care plan', business: 'Juniper Floral', person: 'Sam Lee' }),
  doc(WAITING, { title: 'Shop agreement', business: 'Juniper Floral', person: 'Sam Lee', reminded_at: at(-1), remind_count: 1, next_remind_at: at(6), can_remind: false }),
  doc(AGAIN, { title: 'Menu agreement', business: 'Olive Table', person: 'Ana Ruiz', state: 'opened', opened_at: at(-9), sent_at: at(-12), reminded_at: at(-8), remind_count: 1, next_remind_at: at(-1), can_remind: true }),
  doc(NEWER, { kind: 'proposal', title: 'Website', state: 'replaced', replaced_by: 'newer', can_remind: false }),
];
async function serveDocs(page: Page, answer: (id: string) => { status: number; body: unknown }) {
  await installApp(page, { api: { '/sales/documents': { data: { items: ITEMS, today: PINNED_NOW.slice(0, 10), partial: false } } } });
  const posts: Array<Record<string, unknown>> = [];
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/documents/remind'), async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    posts.push(body);
    const a = answer(String(body.id));
    return route.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) });
  });
  return posts;
}
const row = (page: Page, id: string) => page.locator(`[data-doc="${id}"]`).filter({ visible: true });
const PATIENT = { timeout: 20_000 };

test.describe('item 218: Replaced agreements, and Remind twice at most', () => {
  test('a replaced agreement says why and offers no Remind; "still out" leaves it out', async ({ page }) => {
    await pinClock(page);
    await serveDocs(page, () => ({ status: 500, body: {} }));
    await page.goto('/documents.html');
    await expect(page.locator('#phLine')).toHaveText('6 documents · 3 still out');
    await expect(row(page, OLD)).toContainText('Replaced');
    await expect(row(page, OLD)).toContainText('Another agreement on this deal was signed');
    await expect(row(page, OLD).getByRole('button', { name: /Remind/ })).toHaveCount(0);
    await expect(row(page, NEWER)).toContainText('A newer one went out');
    await expect(row(page, NEWER).getByRole('button', { name: /Remind/ })).toHaveCount(0);
  });

  test('after one reminder the row says when one more can go, and a week on offers it', async ({ page }) => {
    await pinClock(page);
    await serveDocs(page, () => ({ status: 500, body: {} }));
    await page.goto('/documents.html');
    await expect(row(page, WAITING)).toContainText('Reminded Nov 21, one more from Nov 28');
    await expect(row(page, WAITING).getByRole('button', { name: /Remind/ })).toHaveCount(0);
    await expect(row(page, AGAIN)).toContainText('Reminded Nov 14');
    await expect(row(page, AGAIN).getByRole('button', { name: 'Remind them again about Menu agreement' })).toHaveText('Remind again');
  });

  test('the first Remind says one more can follow; the second says it was the last', async ({ page }) => {
    await pinClock(page);
    const posts = await serveDocs(page, (id) => id === FRESH
      ? { status: 200, body: { data: { ok: true, kind: 'contract', id, reminded_at: PINNED_NOW, remind_count: 1, next_remind_at: at(7) } } }
      : { status: 200, body: { data: { ok: true, kind: 'contract', id, reminded_at: PINNED_NOW, remind_count: 2, next_remind_at: null } } });
    await page.goto('/documents.html');
    await row(page, FRESH).getByRole('button', { name: 'Remind them about Care plan' }).click();
    await expect.poll(() => posts.map((p) => p.id), PATIENT).toEqual([FRESH]);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Reminder sent to Sam Lee. You can send one more from Nov 29.' })).toBeVisible();
    await expect(row(page, FRESH)).toContainText('Reminded Nov 22, one more from Nov 29');
    await expect(row(page, FRESH).getByRole('button', { name: /Remind/ })).toHaveCount(0);
    await row(page, AGAIN).getByRole('button', { name: 'Remind them again about Menu agreement' }).click();
    await expect.poll(() => posts.map((p) => p.id), PATIENT).toEqual([FRESH, AGAIN]);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Second reminder sent to Ana Ruiz. That’s the last one from here, so it never nags.' })).toBeVisible();
    await expect(row(page, AGAIN)).toContainText('Reminded twice, last Nov 22');
    await expect(row(page, AGAIN).getByRole('button', { name: /Remind/ })).toHaveCount(0);
  });

  test('a refusal the server gives (too soon, or replaced meanwhile) updates the row and says why', async ({ page }) => {
    await pinClock(page);
    await serveDocs(page, (id) => id === FRESH
      ? { status: 409, body: { error: 'too_soon', reminded_at: at(-1), remind_count: 1, next_remind_at: at(6), message: 'You reminded them on November 21. One more can go from November 28, a week after the first.' } }
      : { status: 409, body: { error: 'replaced', replaced_by: 'signed', message: 'Another agreement on this deal is signed, so there’s nothing to remind them of.' } });
    await page.goto('/documents.html');
    await row(page, FRESH).getByRole('button', { name: 'Remind them about Care plan' }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'One more can go from November 28' })).toBeVisible();
    await expect(row(page, FRESH)).toContainText('Reminded Nov 21, one more from Nov 28');
    await row(page, AGAIN).getByRole('button', { name: 'Remind them again about Menu agreement' }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Another agreement on this deal is signed' })).toBeVisible();
    await expect(row(page, AGAIN)).toContainText('Replaced');
    await expect(row(page, AGAIN).getByRole('button', { name: /Remind/ })).toHaveCount(0);
  });
});
