import { test, expect, type Route } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 531: the law on commercial email asks each one for a valid postal address, a
// street address or a P.O. box. Settings keeps the studio's mailing address; Send an update's
// preview shows what goes at the foot of each email, and without an address Send waits, with a
// link to the field. The addresses here are made up.
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const D_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const SEGS = { data: { segments: [{ key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts.', count: 3 }] } };
const DETAIL = (mailing: unknown) => ({ data: {
  broadcast: { id: D_ID, subject: 'Spring', body: 'Hi', audience: 'contacts', status: 'draft', scheduled_at: null },
  audience_label: 'All contacts', recipient_count: 3, suppressed_count: 0,
  preview_subject: 'Spring', preview_html: '<html><body><p>Hi there</p></body></html>', mailing,
} });
const draftOnPost = (page: import('@playwright/test').Page) => page.route((u) => /\/presence\/broadcasts$/.test(u.pathname), (route) =>
  route.request().method() === 'POST' ? json(route, 200, { data: { id: D_ID, subject: 'Spring', body: 'Hi', audience: 'contacts' } }) : route.fallback());
async function toPreview(page: import('@playwright/test').Page) {
  await page.goto('/broadcasts.html');
  await page.locator('[data-seg="contacts"]').click();
  await page.locator('#subj').fill('Spring');
  await page.locator('#bodytx').fill('Hi');
  await page.locator('#preview').click();
  await expect(page.locator('#stage')).toContainText('Preview & send');
}

test.describe('Send an update carries a mailing address (item 531)', () => {
  test('the preview shows what goes at the foot of each email', async ({ page }) => {
    await installApp(page, { api: { '/broadcasts/segments': SEGS, '/broadcasts': { data: { broadcasts: [] } }, ['/broadcasts/' + D_ID]: DETAIL({ ok: true, line: '12 Example Street, Testville, CA 90001', from: 'business', via: '' }) } });
    await draftOnPost(page);
    await toPreview(page);
    await expect(page.locator('#footLine')).toHaveText('At the foot of each email: 12 Example Street, Testville, CA 90001');
    await expect(page.locator('#needAddr')).toHaveCount(0);
    await expect(page.locator('#send')).toBeEnabled();
    await expect(page.locator('#send')).toHaveText('Send now');
  });
  test('the studio’s address, when it is theirs, says so', async ({ page }) => {
    await installApp(page, { api: { '/broadcasts/segments': SEGS, '/broadcasts': { data: { broadcasts: [] } }, ['/broadcasts/' + D_ID]: DETAIL({ ok: true, line: 'PO Box 100, Testville, CA 90000', from: 'studio', via: 'Example Studio Co' }) } });
    await draftOnPost(page);
    await toPreview(page);
    await expect(page.locator('#footLine')).toHaveText('At the foot of each email: Example Studio Co · PO Box 100, Testville, CA 90000');
  });
  test('no address: Send waits, and the note links to the field in Settings', async ({ page }) => {
    await installApp(page, { api: { '/broadcasts/segments': SEGS, '/broadcasts': { data: { broadcasts: [] } }, ['/broadcasts/' + D_ID]: DETAIL({ ok: false, line: '', from: 'none', via: '' }) } });
    await draftOnPost(page);
    await toPreview(page);
    await expect(page.locator('#needAddr')).toContainText('Add a mailing address first. The law asks every update to carry one at its foot: a street address or a P.O. box.');
    await expect(page.locator('#needAddr a')).toHaveAttribute('href', '/settings.html#mailing');
    await expect(page.locator('#send')).toBeDisabled();
    await expect(page.locator('#send')).toHaveText('Needs a mailing address');
  });
  test('an older server that says nothing about it changes nothing', async ({ page }) => {
    await installApp(page, { api: { '/broadcasts/segments': SEGS, '/broadcasts': { data: { broadcasts: [] } }, ['/broadcasts/' + D_ID]: DETAIL(undefined) } });
    await draftOnPost(page);
    await toPreview(page);
    await expect(page.locator('#footLine')).toHaveCount(0);
    await expect(page.locator('#send')).toBeEnabled();
  });
});

test.describe('Settings keeps the mailing address (item 531)', () => {
  const IDENTITY = { data: { site_id: 's1', business_name: 'Example Studio Co', email: 'hello@example.com', phone: '', service_area: 'Testville, CA' } };
  test('the field shows once the server has it, and a town alone is refused in plain words', async ({ page }) => {
    const puts: unknown[] = [];
    await installApp(page, { api: { '/identity': IDENTITY, '/settings': { data: { industry_key: 'generic', mailing_address: null } } } });
    await page.route((u) => u.pathname.endsWith('/presence/settings'), (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON(); puts.push(body);
      if (!/\d{5}/.test(String(body.mailing_address || ''))) return json(route, 422, { error: 'validation_failed', message: 'Some fields need a second look.', fields: [{ field: 'mailing_address', plain: true, message: 'Add the street address or P.O. box, with the town, state and ZIP.' }] });
      return json(route, 200, { data: { mailing_address: body.mailing_address } });
    });
    await page.goto('/settings.html#mailing');
    const box = page.locator('#f-mail');
    await expect(box).toBeVisible();
    await expect(box).toBeFocused();   // Send an update's "Add it in Settings" lands on the box
    await expect(page.locator('#mailHow')).toContainText('An update can’t go out without one.');
    await box.fill('Testville, CA');
    await box.press('Tab');
    await expect(page.locator('#fs-f-mail')).toContainText('Add the street address or P.O. box, with the town, state and ZIP.');
    await box.fill('PO Box 100, Testville, CA 90000');
    await box.press('Tab');
    await expect(page.locator('#fs-f-mail')).toHaveText('Saved');
    expect(puts).toEqual([{ mailing_address: 'Testville, CA' }, { mailing_address: 'PO Box 100, Testville, CA 90000' }]);
  });
  test('before the database has the field, it stays hidden (so it can’t fail to save)', async ({ page }) => {
    await installApp(page, { api: { '/identity': IDENTITY, '/settings': { data: { industry_key: 'generic' } } } });
    await page.goto('/settings.html');
    await expect(page.locator('#f-name')).toHaveValue('Example Studio Co');
    await expect(page.locator('#mailing')).toBeHidden();
  });
});
