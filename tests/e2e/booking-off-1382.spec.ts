import { test, expect, type Page } from '@playwright/test';
import { mountCanvas } from './helpers/editor';

// Builder item 1382: an Online booking section went on a page while booking was switched off, and only the live page said so.
// The section's own panel says it now, and names the switch. Nothing is said when booking is on.
const SAYS = 'Online booking is off, so visitors can’t book here yet. In Bookings, turn on “Accept bookings on my website”.';
async function section(page: Page, enabled: boolean) {
  await mountCanvas(page, { settings: { blocks: [{ type: 'booking', title: 'Book a visit', intro: '' }], section_meta: { blocks: [{ sid: 'booking', key: 'block_booking', src_index: 0 }], pages: {} } } } as never);
  let asked = 0;
  await page.route('**/functions/v1/presence/bookings/settings', (r) => { asked++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { enabled } }) }); });
  await page.evaluate(() => (window as unknown as { eeEditBlock(i: number): void }).eeEditBlock(0));
  await expect.poll(() => asked).toBeGreaterThan(0);
  return page.locator('[data-bk-off]').first();
}
test('the Online booking section says so while booking is off, and names the switch', async ({ page }) => {
  const note = await section(page, false);
  await expect(note).toBeVisible();
  await expect(note).toHaveText(SAYS);
  await page.screenshot({ path: test.info().outputPath('off.png') });
});
test('…and says nothing when booking is on', async ({ page }) => {
  const note = await section(page, true);
  await expect(note).toBeHidden();
});
