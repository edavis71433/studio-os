import { test, expect } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock, WALK_NOW } from './helpers/clock';
import { pills } from './helpers/fit-walk';
import { EVERY, INSIDE, INSIDE_PAGES, PAGE_DATA, STUDIO } from './phone-walk-980.fixtures';

// ── Builder item 1029 (Dec 22 2026): a switch on a phone looks like a switch ──
// Its finger room (44 points, item 98) is a clear border around the track. A switch that was on filled that border too, a
// purple circle 44 high, and one that was off had the corners of an oval. The track keeps its own height, on and off, and
// each corner reaches as far across as down: half that height. The tags in Contacts were drawn with the same border.

const studio = (file: string) => ({ at: '/' + file, api: PAGE_DATA[file].api, context: STUDIO });
const PAGES = [
  { name: 'Settings', ...studio('settings.html'), of: 'button.sw', finger: 22, mouse: 22 },
  { name: 'Sharing', ...INSIDE_PAGES.find((p) => p.at.startsWith('/sharing.html'))!, context: INSIDE, of: 'button.sw', finger: 22, mouse: 22 },   // one client's: the studio's own lists its clients
  { name: 'Broadcasts, the welcome email', ...studio('broadcasts.html'), of: 'button.sw', finger: 28, mouse: 22 },
  { name: 'Contacts, the tags', ...studio('contacts.html'), of: 'button.dds-tag', finger: 22.25, mouse: 22.25 },
];
test.describe('1029: a switch and a tag are drawn as pills, with room for a finger around them', { tag: '@touch' }, () => {
  for (const { name, at, api, context, of, finger, mouse } of PAGES) {
    test(name, async ({ page }, info) => {
      await pinClock(page, WALK_NOW);
      if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 740 });
      await installApp(page, { api: { ...EVERY(context), ...api, '/portal/context': context } as never });
      await page.goto(at);
      await settled(page);
      await expect(page.locator(of).first()).toBeVisible();
      const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches), high = touch ? finger : mouse, all = await pills(page, of);
      expect(all.length).toBeGreaterThan(1);
      const near = (a: number, b: number) => Math.abs(a - b) < 0.6;
      expect(all.filter((s) => !near(s.high, high) || !near(s.across, high / 2) || !near(s.down, high / 2) || (touch && s.room < 43.9))
        .map((s) => `${s.name}: ${s.high.toFixed(1)} high, its corners ${s.across.toFixed(1)} across and ${s.down.toFixed(1)} down, ${s.room.toFixed(1)} to press`)).toEqual([]);
    });
  }
});
