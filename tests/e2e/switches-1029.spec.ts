import { test, expect } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock, WALK_NOW } from './helpers/clock';
import { switches } from './helpers/fit-walk';
import { EVERY, PAGE_DATA, STUDIO } from './phone-walk-980.fixtures';

// ── Builder item 1029 (Dec 22 2026): a switch on a phone looks like a switch ──
// Its finger room (44 points, item 98) is a clear border around the track. A switch that was on filled that border too, a
// purple circle 44 high, and one that was off had the corners of an oval. The track keeps its own height, on and off, and
// each corner reaches as far across as down: half that height.

test.describe('1029: a switch is drawn as one, with room for a finger around it', { tag: '@touch' }, () => {
  for (const [file, track] of [['settings.html', 22], ['sharing.html', 22], ['broadcasts.html', 28]] as const) {
    test(`${file}, on and off`, async ({ page }, info) => {
      await pinClock(page, WALK_NOW);
      if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 740 });
      await installApp(page, { api: { ...EVERY(STUDIO), ...PAGE_DATA[file].api, '/portal/context': STUDIO } as never });
      await page.goto('/' + file);
      await settled(page);
      await expect(page.locator('button.sw').first()).toBeVisible();
      const finger = await page.evaluate(() => matchMedia('(pointer: coarse)').matches), high = finger ? track : 22, all = await switches(page);
      expect(all.length).toBeGreaterThan(1);
      const near = (a: number, b: number) => Math.abs(a - b) < 0.6;
      expect(all.filter((s) => !near(s.high, high) || !near(s.across, high / 2) || !near(s.down, high / 2) || (finger && s.room < 43.9))
        .map((s) => `${s.name}: a track ${s.high.toFixed(1)} high, its corners ${s.across.toFixed(1)} across and ${s.down.toFixed(1)} down, ${s.room.toFixed(1)} to press`)).toEqual([]);
    });
  }
});
