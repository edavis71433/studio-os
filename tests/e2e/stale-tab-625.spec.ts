import { test, expect, Page, Route } from '@playwright/test';
import { blocksIn, draftVersion, duplicate, hasTheirs, mountPages, theirSection, THEIRS } from './helpers/editor';

// ── Builder item 625: pages changed outside this tab ──────────────────────────────────────────
// An editor tab left open didn't show pages changed in another tab, by an import or by someone
// else, until it was reloaded, and the person heard only when a save was refused for it. A save
// can't put the old pages back (the server refuses a save that names an older version:
// tests/presence/stale_tab_625_test.mjs). Now coming back to the tab reads the draft's version
// once, and when it moved without this page, Load the latest is offered before anything is typed.

type Last = { mine: boolean; actor_kind: string } | null;
// the editor's look asks /changes?who=1; answer it with the harness's version and who made the newest change
async function whoChanged(page: Page, v: { hash: string; reads: number }, last: () => Last) {
  const seen = { looks: 0 };
  await page.route('**/functions/v1/presence/changes**', (route: Route) => {
    v.reads++;
    const look = new URL(route.request().url()).searchParams.get('who') === '1';
    if (look) seen.looks++;
    const who = look ? last() : null;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: v.hash, ...(who ? { last_change: who } : {}) } }) });
  });
  return seen;
}
// the person goes to another tab and comes back
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const offer = (page: Page) => page.locator('.dds-toast').filter({ has: page.getByRole('button', { name: 'Load the latest' }) });
const held = (page: Page) => page.evaluate(() => (0, eval)('S.draftHash') as string | null);

test.describe('Builder item 625: pages changed outside this tab', () => {
  test('a change made in another tab is offered on coming back, and Load the latest shows it', async ({ page }) => {
    const { draft } = await mountPages(page);
    const v = await draftVersion(page);
    await whoChanged(page, v, () => ({ mine: true, actor_kind: 'client' }));
    await expect.poll(() => held(page), { timeout: 6000 }).toBe(v.hash);
    theirSection(v, draft);                                        // another tab of the same person adds a section
    await comeBack(page);
    await expect(offer(page)).toContainText('This site changed in another tab or window while this one was open.');
    await offer(page).getByRole('button', { name: 'Load the latest' }).click();
    await expect.poll(() => page.evaluate(() => (0, eval)('S.settings.blocks.some((b) => b.title === "Their section")')), { timeout: 6000 }).toBe(true);
    await expect.poll(() => held(page), { timeout: 6000 }).toBe(v.hash);   // the newest version, loaded with what it holds
    await duplicate(page);                                         // the next save lands and keeps their section
    await expect.poll(() => v.landed.length, { timeout: 6000 }).toBe(1);
    expect(v.refused).toEqual([]);
    expect(hasTheirs(draft)).toBe(true);
    expect(blocksIn(draft).filter((b) => b.title === THEIRS.title)).toHaveLength(1);
  });

  test('someone else\'s change says who, in the same plain words as a refused save', async ({ page }) => {
    const { draft } = await mountPages(page);
    const v = await draftVersion(page);
    await whoChanged(page, v, () => ({ mine: false, actor_kind: 'system' }));
    await expect.poll(() => held(page), { timeout: 6000 }).toBe(v.hash);
    theirSection(v, draft);
    await comeBack(page);
    await expect(offer(page)).toContainText('This site was changed by an automatic update while you had it open.');
  });

  test('coming back after only this tab\'s own saves says nothing, and a quick second return doesn\'t read again', async ({ page }) => {
    const { draft } = await mountPages(page);
    const v = await draftVersion(page);
    const seen = await whoChanged(page, v, () => ({ mine: true, actor_kind: 'client' }));
    await duplicate(page);
    await expect.poll(() => v.landed.length, { timeout: 6000 }).toBe(1);
    await expect.poll(() => held(page), { timeout: 6000 }).toBe(v.hash);   // the version this save left
    await page.waitForTimeout(1500);                               // the read after the save has come and gone
    await comeBack(page);
    await expect.poll(() => seen.looks, { timeout: 6000 }).toBe(1);
    await page.waitForTimeout(300);
    await expect(offer(page)).toHaveCount(0);
    await comeBack(page);
    await page.waitForTimeout(300);
    expect(seen.looks).toBe(1);
    expect(blocksIn(draft).length).toBeGreaterThan(0);
  });

  test('a save still on its way when the tab comes back is left alone: no look, no offer', async ({ page }) => {
    const { draft } = await mountPages(page);
    const v = await draftVersion(page);
    const seen = await whoChanged(page, v, () => ({ mine: true, actor_kind: 'client' }));
    await expect.poll(() => held(page), { timeout: 6000 }).toBe(v.hash);
    let release = () => {};
    const wait = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/settings**', async (route: Route) => {
      if (route.request().method() === 'PUT') await wait;
      return route.fallback();
    });
    await duplicate(page);
    await comeBack(page);
    await page.waitForTimeout(300);
    expect(seen.looks).toBe(0);
    release();
    await expect.poll(() => v.landed.length, { timeout: 6000 }).toBe(1);
    await expect(offer(page)).toHaveCount(0);
    expect(hasTheirs(draft)).toBe(false);
  });
});
