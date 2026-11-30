import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 300, found live on Nov 30 2026 (reports/full-test-2026-11-30/06-live-check-552-556.md, check 4):
// PR 556 kept words typed while the last to-do saved, but typing straight away added them to the last one's
// words, which stayed in the box until the list came back, and the Enter typed during the save did nothing
// because Add stayed off. Its test typed with fill(), which replaces the box, so it never met either. These
// type key by key, as a person does. The pretend server holds a save's answer behind a gate, so the typing
// always lands inside the round trip. The clock is pinned to Sunday Nov 22 2026. Every name is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
type ToDo = { title: string; due_date?: string };
function gate() { let open!: () => void; const shut = new Promise<void>((r) => { open = r; }); return { shut, open }; }

/** To-dos on a pretend server that keeps what is added. `hold` holds back the answer to every save until it
 *  opens; `fail` answers that many saves with a 500 first. */
async function openTodos(page: Page, o: { hold?: Promise<void>; fail?: number } = {}) {
  const seen = { posted: [] as ToDo[], kept: [] as ToDo[] };
  let fails = o.fail || 0;
  await installApp(page, { api: { '/portal/context': STUDIO_CTX } as never });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), async (route: Route) => {
    const r = route.request();
    const answer = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => { /* the test has ended */ });
    if (r.method() === 'POST') {
      const t = r.postDataJSON() as ToDo;
      seen.posted.push(t);
      if (o.hold) await o.hold;
      if (fails > 0) { fails--; return answer(500, { error: 'write_failed', message: 'That to-do didn’t save. Try again in a moment.' }); }
      seen.kept.push(t);
      return answer(200, { data: { id: 't' + seen.kept.length } });
    }
    return answer(200, { data: { items: seen.kept.map((t, i) => ({ kind: 'deal_task', id: 't' + (i + 1), title: t.title, due: t.due_date || null, for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null })), done: [], now: 0 } });
  });
  await pinClock(page, '2026-11-22T18:00:00Z');   // Sunday
  await page.goto('/todos.html');
  await expect(page.locator('#phLine')).toHaveText('Nothing open right now');
  return seen;
}

test.describe('To-dos: typing on, key by key, while the last one saves (sales item 300)', () => {
  test('the next one starts on an empty row, never joined to the last, and its Enter sends it after', async ({ page }) => {
    const save = gate();
    const seen = await openTodos(page, { hold: save.shut });
    const title = page.locator('#addTitle'), due = page.locator('#addDue');
    await title.pressSequentially('Check A');
    await title.press('Enter');
    await expect.poll(() => seen.posted.length).toBe(1);
    await expect(title).toHaveValue('');                 // the row empties the moment it goes
    await expect(title).toBeFocused();
    await title.pressSequentially('Check B tomorrow');   // typed at once, inside the save's round trip
    await expect(title).toHaveValue('Check B tomorrow');
    await expect(due).toHaveValue('2026-11-23');
    await title.press('Enter');                          // during the save: it waits its turn, never dropped
    await expect(title).toHaveValue('');
    expect(seen.posted).toHaveLength(1);                 // one at a time, in order
    save.open();
    await expect.poll(() => seen.posted).toEqual([{ title: 'Check A' }, { title: 'Check B', due_date: '2026-11-23' }]);
    await expect(page.locator('#phLine')).toHaveText('2 open');
    await expect(title).toHaveValue('');
    await expect(due).toHaveValue('');
    await expect(title).toBeFocused();
  });

  test('a second Enter on the emptied row while it saves sends nothing more and says nothing', async ({ page }) => {
    const save = gate();
    const seen = await openTodos(page, { hold: save.shut });
    const title = page.locator('#addTitle');
    await title.pressSequentially('Call Ivy');
    await title.press('Enter');
    await title.press('Enter');
    await expect(page.locator('.dds-toast').filter({ hasText: 'Say what needs doing first.' })).toHaveCount(0);
    save.open();
    await expect(page.locator('#phLine')).toHaveText('1 open');
    expect(seen.posted).toEqual([{ title: 'Call Ivy' }]);
  });

  test('a save that fails puts its words and day back when the row is still empty', async ({ page }) => {
    const seen = await openTodos(page, { fail: 1 });
    const title = page.locator('#addTitle'), due = page.locator('#addDue');
    await title.pressSequentially('Call Ivy friday');
    await expect(due).toHaveValue('2026-11-27');
    await title.press('Enter');
    await expect(page.locator('.dds-toast').filter({ hasText: 'That to-do didn’t save.' })).toBeVisible();
    await expect(title).toHaveValue('Call Ivy friday');
    await expect(due).toHaveValue('2026-11-27');
    await title.press('Enter');                          // and it goes on the next try, its day word taken off
    await expect(page.locator('#phLine')).toHaveText('1 open');
    expect(seen.kept).toEqual([{ title: 'Call Ivy', due_date: '2026-11-27' }]);
  });

  test('a save that fails while the next words are typed keeps them, and names the one that didn’t save', async ({ page }) => {
    const save = gate();
    await openTodos(page, { hold: save.shut, fail: 1 });
    const title = page.locator('#addTitle');
    await title.pressSequentially('Check A');
    await title.press('Enter');
    await title.pressSequentially('Check B');
    save.open();
    await expect(page.locator('.dds-toast').filter({ hasText: '“Check A” didn’t save. Type it again in a moment.' })).toBeVisible();
    await expect(title).toHaveValue('Check B');
  });
});
