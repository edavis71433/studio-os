import { test, expect } from '@playwright/test';
import { BLOCKS, META, mountCanvas, lastPut } from './helpers/editor';

// ── Builder item 587, its last part: an Image section's size choice ──
// A portrait photo was drawn two screens tall with no size choice. The section's card offers Full
// width, Medium and Small, saved with the section (the drawing: tests/presence/image_size_587_test.mjs).
// Hermetic. Every project runs it.

const ID = '00000001-0000-4000-8000-000000000001';
test('an Image section’s card offers Full width, Medium and Small, and saves the choice', async ({ page }) => {
  const blocks = [...BLOCKS, { type: 'image', title: 'Our yard', image_id: ID, alt: 'A garden path' }];
  const meta = { ...META, blocks: [...META.blocks, { sid: 'image', key: 'block_image', src_index: 4 }] };
  const { puts } = await mountCanvas(page, { settings: { blocks, section_meta: meta } });
  await page.evaluate(() => (0, eval)('eeEditBlock(4)'));
  const size = page.locator('#blocksCard select[aria-label="Photo size"]');
  await expect(size).toBeVisible();
  await expect(size.locator('option')).toHaveText(['Full width', 'Medium', 'Small']);
  await expect(size).toHaveValue('');
  await size.selectOption('m');
  await expect.poll(() => ((lastPut(puts) as { blocks?: Array<{ size?: string }> } | undefined)?.blocks || [])[4]?.size).toBe('m');
});
