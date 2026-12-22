import { test, expect, Page, Route } from '@playwright/test';
import { mountCanvas, SETTINGS } from './helpers/editor';
import { settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 677, finding F389 (review of Dec 13 2026): in the editor, saved sections that couldn't be read
// were "No saved sections yet", and a section linked to one said the saved section "was removed", with the
// advice to remove it here too. Not read is said as not read, and asked again.
const REF = '7b000000-0000-4000-8000-000000000101';
const SAVED = [{ id: REF, name: 'Opening offer', kind: 'block', block: { type: 'cta', text: 'Ready to begin?', button: 'Book now', url: 'https://x.example' }, created_at: '2026-11-01T10:00:00Z', used_on: [{ slug: '', title: 'Home' }] }];
async function open(page: Page, linked: boolean) {
  const world = { down: true, asked: 0 };
  await pinClock(page);
  const settings = linked ? { ...SETTINGS, blocks: [...SETTINGS.blocks, { type: 'linked', ref: REF }] } : SETTINGS;
  await mountCanvas(page, { settings, beforeGoto: (p) => p.route('**/functions/v1/presence/content-library', (r: Route) => {
    world.asked++;
    return r.fulfill(world.down ? { status: 502, json: { error: 'read_failed', message: 'Your saved sections couldn’t load just now. Try again in a moment.' } } : { json: { data: SAVED } });
  }) });
  await page.evaluate(() => (window as any).openSettingsPanel('sections'));
  await expect(page.locator('#blocksCard')).toBeVisible();
  return world;
}

test.describe('saved sections that couldn’t be read', () => {
  test('a section linked to one is never "removed": it says it couldn’t load, and Try again brings it', async ({ page }) => {
    const world = await open(page, true);
    const card = page.locator('#blkSub-4');
    await expect(card).toContainText('The saved section this links to couldn’t load just now.');
    await expect(card).not.toContainText('was removed');
    world.down = false;
    await card.getByRole('button', { name: 'Try again' }).click();
    await expect(card).toContainText('Linked section · Opening offer');
    await expect(card.getByRole('button', { name: 'Edit the saved section' })).toBeEnabled();
  });

  test('the list is never "none yet": it says so, and the same button asks again', async ({ page }) => {
    const world = await open(page, false);
    const card = page.locator('#blocksCard');
    const show = card.getByRole('button', { name: /^Saved sections/ });
    await show.click();
    await expect(page.getByText('Your saved sections couldn’t load just now.').first()).toBeVisible();
    await expect(card.getByText('No saved sections yet')).toHaveCount(0);
    world.down = false;
    await show.click();
    await expect(card.getByText('Opening offer')).toBeVisible();
  });

  test('the row under Add a section gives no number it doesn’t have', async ({ page }) => {
    const world = await open(page, false);
    await page.locator('#btnSettingsClose').click();
    await page.evaluate(() => (window as any).openTrayPanel('add'));
    const row = page.locator('#designTray .tray-saved');
    await expect(row).toBeVisible();
    await expect.poll(() => world.asked).toBeGreaterThan(0);
    await settled(page);   // its read has failed, and that has been drawn
    await expect(row).toHaveText('Saved sections');
  });
});
