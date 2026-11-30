import { test, expect } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales items 230 and 232 (Nov 29 2026 review), the page halves (the server halves are in
// tests/presence/people_nov29_test.mjs):
//   230  "All contacts" says how many who came in by an import or from Prospects it leaves out
//   232  the merge preview shows "Good to know" from both, and the removed lines that move
// Every name is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };

test.describe('item 230: who "All contacts" reaches', () => {
  test('the picker and the preview say how many who came in cold are left out', async ({ page }) => {
    await pinClock(page);
    const D_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const draft = { id: D_ID, subject: 'Spring news', audience: 'contacts', status: 'draft', scheduled_at: null, sent_at: null, recipient_count: null, sent_count: null, skipped_count: null, failed_count: null, created_at: '2026-11-20T09:00:00Z' };
    await installApp(page, { api: {
      '/broadcasts': { data: { broadcasts: [draft] } },
      '/broadcasts/segments': { data: { segments: [
        { key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts. 52 people who came in by an import or from Prospects are left out until they reply, book or buy.', count: 9, left_out: 52 },
        { key: 'enquiries', label: 'All website enquiries', description: 'Everyone who has messaged you through your website.', count: 4 },
      ] } },
      ['/broadcasts/' + D_ID]: { data: { broadcast: { ...draft, site_id: 'site-1', body: 'Hi {{first_name}}, spring hours are here.', updated_at: '2026-11-20T09:00:00Z', created_by: 'owner@example.com' },
        audience_label: 'All contacts', recipient_count: 9, suppressed_count: 1, cold_left_out: 52,
        preview_subject: 'Spring news', preview_html: '<html><body><p>Hi there, spring hours are here.</p></body></html>' } },
    } });
    await page.goto('/broadcasts.html');
    await expect(page.locator('[data-seg="contacts"]')).toContainText('52 people who came in by an import or from Prospects are left out until they reply, book or buy.');
    await expect(page.locator('[data-seg="contacts"] .n')).toHaveText('9 people');   // sales item 231: an audience counts people
    await page.locator('.bc').filter({ hasText: 'Spring news' }).getByRole('button', { name: 'Edit draft' }).click();
    const patched = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/broadcasts/' + D_ID));
    await page.route('**/functions/v1/presence/broadcasts/' + D_ID, (route) => route.request().method() === 'PATCH' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...draft, body: 'Hi {{first_name}}, spring hours are here.' } }) }) : route.fallback());
    await page.getByRole('button', { name: /Preview/ }).click();
    await patched;
    await expect(page.locator('#stage')).toContainText('1 unsubscribed and left out');
    await expect(page.locator('#stage')).toContainText('52 from an import or Prospects left out until they reply, book or buy');
  });
});

test.describe('item 232: merging keeps "Good to know"', () => {
  test('the preview shows both notes joined, and the removed lines that move too', async ({ page }, info) => {
    await pinClock(page);
    const PEOPLE = [
      { id: 'ct-1', name: 'Riley Park', email: 'riley@example.org', phone: '', company: 'Blue Finch Café', job_title: '', tags: [], updated_at: '2026-11-01T00:00:00Z', possible_duplicate_of: { id: 'ct-2', name: 'Riley P.', why: 'same name' } },
      { id: 'ct-2', name: 'Riley P.', email: 'rp@example.org', phone: '', company: '', job_title: '', tags: [], updated_at: '2026-10-01T00:00:00Z', possible_duplicate_of: { id: 'ct-1', name: 'Riley Park', why: 'same name' } },
    ];
    const DRY = { data: { dry_run: true,
      keep: { id: 'ct-1', name: 'Riley Park', email: 'riley@example.org', phone: '', phone2: '', company: 'Blue Finch Café', job_title: '', address: '', found_via: '', tags: [], good_to_know: 'Pays by check.' },
      other: { id: 'ct-2', name: 'Riley P.', email: 'rp@example.org', phone: '', phone2: '', company: '', job_title: '', address: '', found_via: '', tags: [], good_to_know: 'Prefers a call after 3 pm.' },
      result: { good_to_know: 'Pays by check.\n\nPrefers a call after 3 pm.' }, moves: { deals: 0, bookings: 0, reviews: 0, history: 1, todos: 1, removed: 2 }, partial: false, notes_cut: 0, good_cut: 0 } };
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/contacts': { data: PEOPLE, total: 2 } } });
    const merges: Record<string, unknown>[] = [];
    await page.route('**/functions/v1/presence/sales/contacts/ct-1/merge', (route) => { merges.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DRY) }); });
    await page.goto('/contacts.html');
    if (info.project.name === 'mobile') await page.locator('#dispCards').click().catch(() => {});
    await page.locator('[data-merge="ct-1"]').first().click();
    const dlg = page.locator('#mergeDlg');
    await expect(dlg.getByRole('heading', { name: 'Merge two records for one person' })).toBeVisible();
    expect(merges[0]).toEqual({ from: 'ct-2' });
    await expect(dlg.locator('#mgGood')).toContainText('Both notes are kept, joined into one: Pays by check.');
    await expect(dlg.locator('#mgGood')).toContainText('Prefers a call after 3 pm.');
    await expect(dlg.locator('.mmoves')).toHaveText('Everything moves to the one you keep: 1 logged call, email or note, 1 to-do, 2 removed lines in Recently deleted, notes.');
  });
});
