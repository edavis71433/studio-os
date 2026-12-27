import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';

// Sales items 440 and 451: an update to Your customers leaves out a client whose websites are all in the Trash, and one
// nobody has an address for, and says how many and why: on the list, and again in the review before anything goes. A phone
// shows the lists as chips without their words, so it is said under them there. One archived on Sites is a past customer,
// ticked with the rest. Hermetic; every name is made up. The server's side is tests/presence/update_customers_440_test.mjs.
const ID = 'aaaaaaaa-4400-4400-8400-aaaaaaaaaaaa';
const PLAIN = 'Everyone you work for now, from your Customers page.', OUT = '3 customers are left out: their websites are in the Trash. 2 customers with no email address are left out.';
type Row = Record<string, unknown>;

/** The page with this list of customers; the review answers `review`. `rows`: the updates it lists. */
async function open(page: Page, list: Row, review: Row, rows: Row[] = []) {
  await installApp(page, { api: {
    '/broadcasts': { data: { broadcasts: rows } },
    '/broadcasts/segments': { data: { segments: [{ key: 'customers', label: 'Your customers', ...list }, { key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts.', count: 12 }], partial: false } },
    [`/broadcasts/${ID}`]: { data: { broadcast: { id: ID, subject: 'Holiday hours', body: 'We open at nine.', audience: 'customers', status: 'draft', scheduled_at: null }, audience_label: 'Your customers', suppressed_count: 0, cold_left_out: 0, preview_subject: 'Holiday hours', preview_html: '<html><body><p>We open at nine.</p></body></html>', engagement: null, mailing: { ok: true, line: 'PO Box 100, Testville, CA 90000', from: 'own', via: '' }, ...review } },
    '/identity': { data: { business_name: 'Bright Studio' } },
  } });
  await page.route((u) => /\/presence\/broadcasts$/.test(u.pathname), (r) => r.request().method() === 'POST'
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: ID, subject: 'Holiday hours', body: 'We open at nine.', audience: 'customers' } }) }) : r.fallback());
  await page.goto('/broadcasts.html');
  await page.locator('[data-seg="customers"]').click();
  await settled(page);
}
async function review(page: Page) {
  await page.locator('#subj').fill('Holiday hours');
  await page.locator('#bodytx').fill('We open at nine.');
  await page.locator('#preview').click();
  await expect(page.locator('#stage .count')).toBeVisible();
}
const noWider = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

test.describe('who an update to Your customers leaves out (sales items 440 and 451)', () => {
  test('the list says how many are left out and why, and so does the review', async ({ page }) => {
    await open(page, { description: `${PLAIN} ${OUT}`, count: 1, left_out: 5 }, { recipient_count: 1, trash_left_out: 3, no_email: 2 });
    // the words are read once: on the card, or under the chips where the card has none
    await expect(page.locator('.up-who').getByText(OUT).filter({ visible: true })).toHaveCount(1);
    await expect(page.locator('#sendUpdate')).toContainText('Send to 1 person');
    await expect(page.locator('#pastToo')).toHaveCount(0);
    await noWider(page);
    await review(page);
    await expect(page.locator('#stage .count')).toHaveText(/^1 person will get this\s+· Your customers\s+· 3 left out: their websites are in the Trash · 2 with no email address left out$/);
    await noWider(page);
  });

  test('nobody left out: nothing more is said', async ({ page }) => {
    await open(page, { description: PLAIN, count: 8 }, { recipient_count: 8, trash_left_out: 0, no_email: 0 });
    await expect(page.locator('.up-who')).not.toContainText(/are left out/);
    await review(page);
    await expect(page.locator('#stage .count')).toHaveText(/^8 people will get this\s+· Your customers$/);
  });

  test('all of them in the Trash: the list stays with its reason, and there is nobody to send to', async ({ page }) => {
    await open(page, { description: `${PLAIN} 1 customer is left out: their website is in the Trash.`, count: 0, left_out: 1 }, { recipient_count: 0, trash_left_out: 1 });
    await expect(page.locator('.up-who').getByText('1 customer is left out: their website is in the Trash.').filter({ visible: true })).toHaveCount(1);
    await review(page);
    await expect(page.locator('#stage .count')).toContainText('· 1 left out: their website is in the Trash');
    await expect(page.locator('#send')).toBeDisabled();
    await expect(page.locator('#send')).toHaveText('No one to send to');
  });

  test('who gets it couldn’t be read: the review says it couldn’t count, never that nobody gets it', async ({ page }) => {
    await open(page, { description: PLAIN, count: 5 }, { recipient_count: null });
    await review(page);
    await expect(page.locator('#stage .count')).toHaveText('We couldn’t count who gets this just now, so it can’t go yet. Preview it again in a moment.');
    await expect(page.locator('#send')).toBeDisabled();
    await expect(page.locator('#send')).toHaveText('Can’t send yet');
    await page.getByRole('radio', { name: 'Schedule' }).check();
    await expect(page.locator('#send')).toHaveText('Can’t send yet');
    await noWider(page);
  });

  for (const [status, said] of [['draft', /We couldn’t count who would get this just now$/], ['scheduled', /^Your customers · (?!.*on the list today)/]] as const) {
    test(`…and so does an update in the list that is ${status}`, async ({ page }) => {
      const b = { id: ID, subject: 'Holiday hours', body: 'We open at nine.', audience: 'customers', status, scheduled_at: status === 'scheduled' ? new Date(Date.now() + 8 * 864e5).toISOString() : null, sent_at: null, recipient_count: null, created_at: new Date(Date.now() - 864e5).toISOString() };
      await open(page, { description: PLAIN, count: 5 }, { recipient_count: null, broadcast: b }, [b]);
      await page.locator(`[data-open="${ID}"]`).click();
      await expect(page.locator('.bc .kv')).toHaveText(said);
    });
  }

  test('the box for past customers says who they are: the ones who left, and the ones archived on Sites', async ({ page }) => {
    await open(page, { description: PLAIN, count: 5, past: 2, past_key: 'customers_all', past_count: 7 }, { recipient_count: 7 });
    const box = page.locator('.pasttoo');
    await expect(box).toContainText('Send it to 2 past customers too');
    await expect(box.getByText('Their last day has passed, or their website is archived on Sites.')).toBeVisible();
    await box.click();
    await expect(page.locator('#pastToo')).toBeChecked();
    await expect(page.locator('#sendUpdate')).toContainText('Send to 7 people');
    await noWider(page);
  });
});
