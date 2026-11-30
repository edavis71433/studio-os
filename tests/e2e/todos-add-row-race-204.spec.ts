import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 204, the add row's race, found Nov 30 2026 on PR 554. Enter sends the new to-do; when the
// save's answer lands, the list is read again and the add row is drawn afresh. Someone who typed the next
// to-do straight away, inside that round trip, lost the words they had typed, or kept them on a date box
// that had forgotten it filled the date from "tomorrow" itself, so taking the word back off left the date
// behind. Here the pretend server holds an answer back until the next to-do is typed, so the typing
// always lands inside the round trip, however slow the machine. The clock is pinned to Sunday Nov 22
// 2026. Every name is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
type ToDo = { title: string; due_date?: string };

/** A gate the pretend server waits at, until the test opens it. */
function gate() {
  let open!: () => void;
  const shut = new Promise<void>((r) => { open = r; });
  return { shut, open };
}

/** To-dos on a pretend server that keeps what is added. `hold.save` holds back the answer to a new
 *  to-do's save; `hold.list` holds back the list's read that follows a save. */
async function openTodos(page: Page, hold: { save?: Promise<void>; list?: Promise<void> } = {}) {
  const seen = { added: [] as ToDo[], readsAfterSave: 0 };
  await installApp(page, { api: { '/portal/context': STUDIO_CTX } as never });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), async (route: Route) => {
    const r = route.request();
    const answer = (data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) }).catch(() => { /* the test has ended */ });
    if (r.method() === 'POST') {
      seen.added.push(r.postDataJSON() as ToDo);
      const id = 't' + seen.added.length;
      if (hold.save) await hold.save;
      return answer({ id });
    }
    if (seen.added.length) {
      seen.readsAfterSave++;
      if (hold.list) await hold.list;
    }
    return answer({ items: seen.added.map((t, i) => ({ kind: 'deal_task', id: 't' + (i + 1), title: t.title, due: t.due_date || null, for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null })), done: [], now: 0 });
  });
  await pinClock(page, '2026-11-22T18:00:00Z');   // Sunday
  await page.goto('/todos.html');
  await expect(page.locator('#phLine')).toHaveText('Nothing open right now');
  return seen;
}

const caret = (page: Page) => page.locator('#addTitle').evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]);

test.describe('To-dos: the next to-do typed while the last one saves (sales item 204)', () => {
  test('typed while the save is on its way: the words, their day and the cursor stay when the list comes back', async ({ page }) => {
    const save = gate();
    const seen = await openTodos(page, { save: save.shut });
    const title = page.locator('#addTitle'), due = page.locator('#addDue');
    await title.fill('Call Ivy friday');
    await expect(due).toHaveValue('2026-11-27');
    await title.press('Enter');
    await expect.poll(() => seen.added.length).toBe(1);
    expect(seen.added[0]).toEqual({ title: 'Call Ivy', due_date: '2026-11-27' });
    // the save's answer is held back: the next one is typed now, with a day word, and the cursor is
    // left inside the words, before " tomorrow"
    await title.fill('Send the invoice by tomorrow');
    await expect(due).toHaveValue('2026-11-23');
    for (let i = 0; i < 9; i++) await title.press('ArrowLeft');
    expect(await caret(page)).toEqual([19, 19]);
    save.open();
    // the answer lands and the list comes back with the first to-do on it: the row is drawn again
    await expect(page.locator('#phLine')).toHaveText('1 open');
    await expect(title).toHaveValue('Send the invoice by tomorrow');
    await expect(due).toHaveValue('2026-11-23');
    await expect(title).toBeFocused();
    expect(await caret(page)).toEqual([19, 19]);
    await title.fill('Send the invoice');   // the day word taken back off: the date it filled goes too
    await expect(due).toHaveValue('');
  });

  test('typed while the list comes back: the new words keep their day, and taking the day off clears it', async ({ page }) => {
    const list = gate();
    const seen = await openTodos(page, { list: list.shut });
    const title = page.locator('#addTitle'), due = page.locator('#addDue');
    await title.fill('Call Ivy friday');
    await title.press('Enter');
    // the save has landed and the list is being read again, its answer held back
    await expect.poll(() => seen.readsAfterSave).toBe(1);
    await title.fill('Send the invoice by tomorrow');
    await expect(due).toHaveValue('2026-11-23');
    list.open();
    await expect(page.locator('#phLine')).toHaveText('1 open');
    await expect(title).toHaveValue('Send the invoice by tomorrow');
    await expect(due).toHaveValue('2026-11-23');
    await expect(title).toBeFocused();
    await title.fill('Send the invoice');
    await expect(due).toHaveValue('');
  });

  test('a day picked by hand for the to-do just sent does not carry over to the next one typed meanwhile', async ({ page }) => {
    const save = gate();
    const seen = await openTodos(page, { save: save.shut });
    const title = page.locator('#addTitle'), due = page.locator('#addDue');
    await due.fill('2026-12-01');
    await title.fill('Plan the Sat');
    await title.press('Enter');
    await expect.poll(() => seen.added.length).toBe(1);
    expect(seen.added[0]).toEqual({ title: 'Plan the Sat', due_date: '2026-12-01' });
    // sales item 300: the row empties the moment the last one goes, the hand-picked day with it, so the
    // new words fill in their own day, as they would on an empty row
    await expect(due).toHaveValue('');
    await title.fill('Book the van friday');
    await expect(due).toHaveValue('2026-11-27');
    save.open();
    await expect(page.locator('#phLine')).toHaveText('1 open');
    await expect(title).toHaveValue('Book the van friday');
    await expect(due).toHaveValue('2026-11-27');
    await title.fill('Book the van');
    await expect(due).toHaveValue('');
  });
});
