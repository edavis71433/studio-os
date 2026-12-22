import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV, pressButton } from './helpers/app';

// Sales item 391: From Files in the Email box listed every customer's files by name only, so one wrong
// press sent one customer's file to another. Theirs come first, everybody else's wait behind a press and
// say whose they are, and the send asks once more. Which file is whose, and the refusal itself, are the
// server's (tests/presence/record_email_files_391_test.mjs). Fake names only.
const STUDIO_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } };
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const f = (n: number) => `f1111111-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RECORD = { data: { identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null },
  header: { name: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'contact' },
  highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: CID } } };
const INFO = { to: { name: 'Sam Lee', email: 'sam@example.com' }, business: 'Corner Café', first_name: 'Sam', files_max: 5, track_opens: true, stopped: null, unsubscribed: false, as: 'Bright Pixel Studio', from: 'hello@example.test', replies: 'inbox', reply_to: 'site@reply.example.test' };
const THEIRS = { id: f(1), name: 'Corner home page', bytes: 245760, whose: 'theirs' }, OURS = { id: f(2), name: 'Price list', bytes: 2048, whose: 'studio' };
const LOGINS = { id: f(3), name: 'Our logins', bytes: 4096, whose: 'other', customer: 'Aspen Dental' }, FLYER = { id: f(4), name: 'Flyer', bytes: 4096, whose: 'other', customer: 'Fennel Yoga' };

type Sent = Record<string, unknown> & { files?: string[]; other_files_ok?: string[] };
async function openBox(page: Page, sent: Sent[], files: unknown[] = [THEIRS, OURS, LOGINS, FLYER], more = false) {
  await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } },
    '/sales/email': { data: { ...INFO, files, more } }, '/service/saved-replies': { data: { replies: [] } } } as never });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/email'), (route: Route) => {
    const r = route.request(); if (r.method() !== 'POST') return route.fallback();
    const b = (r.postDataJSON?.() ?? {}) as Sent; sent.push(b);
    const no = [LOGINS, FLYER].filter((x) => (b.files || []).includes(x.id) && !(b.other_files_ok || []).includes(x.id)).map(({ id, name, customer }) => ({ id, name, customer }));
    if (no.length) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'other_customer_file', files: no, message: 'Not sent.' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, at: new Date().toISOString(), to: 'sam@example.com', name: 'Sam Lee', logged: true, files: [] } }) });
  });
  await page.goto(`/crm.html?contact=${CID}&tab=activity`);
  const box = page.locator('#emBox');
  await expect(box.locator('.dm-files')).toBeVisible();
  await pressButton(box.getByRole('button', { name: 'From Files' }));
  await expect(box.getByLabel('Find a file in Files')).toBeFocused();
  return box;
}
const write = async (page: Page) => { await page.locator('#emSubject').fill('Your file'); await page.locator('#emBody').fill('Here it is.'); };

test.describe('sales item 391: whose file is it, in the Email box', () => {
  test('theirs come first, then your own; other customers’ wait behind a press and say whose they are', async ({ page }) => {
    const box = await openBox(page, []);
    await expect(box.locator('.dm-ph')).toHaveText(['Corner Café’s files', 'Your own files']);
    await expect(box.locator('[data-pickfile]')).toHaveText([/Corner home page/, /Price list/]);
    const more = box.getByRole('button', { name: 'Show other customers’ files (2)' });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await pressButton(more);
    await expect(box.getByRole('button', { name: 'Hide other customers’ files (2)' })).toBeFocused();
    await expect(box.locator('[data-pickfile]', { hasText: 'Our logins' })).toContainText('Aspen Dental’s file');
    const seen = await box.locator('.dm-pick').evaluate((p) => { const b = p.querySelector('.dm-whose')!.getBoundingClientRect(), a = p.getBoundingClientRect(); return b.top >= a.top && b.bottom <= a.bottom; });
    expect(seen, 'the files just shown are in view in the panel').toBe(true);
    await expect(box.locator('[data-pickfile]', { hasText: 'Flyer' })).toContainText('Fennel Yoga’s file');
  });

  test('a name that is only another customer’s says so, and keeps it behind the press', async ({ page }) => {
    const box = await openBox(page, []);
    await box.getByLabel('Find a file in Files').fill('logins');
    await expect(box.getByText('Nothing of theirs or yours by that name.')).toBeVisible();
    await expect(box.locator('[data-pickfile]')).toHaveCount(0);
    await expect(box.getByRole('button', { name: 'Show other customers’ files (1)' })).toBeVisible();
  });

  test('sending another customer’s file asks first: No sends nothing and keeps the words, Yes sends that file', async ({ page }) => {
    const sent: Sent[] = [];
    const box = await openBox(page, sent);
    await pressButton(box.getByRole('button', { name: 'Show other customers’ files (2)' }));
    await pressButton(box.locator('[data-pickfile]', { hasText: 'Our logins' }));
    await expect(box.locator('.dm-fl li')).toContainText('Aspen Dental’s file');
    await write(page);
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    const ask = page.getByRole('dialog').or(page.getByRole('alertdialog'));
    await expect(ask).toContainText('This is Aspen Dental’s file');
    await expect(ask).toContainText('“Our logins” would go to Sam Lee. Send it anyway?');
    await pressButton(ask.getByRole('button', { name: 'Don’t send' }));
    await expect(box.locator('.dm-err')).toContainText('Not sent.');
    await expect(page.locator('#emBody')).toHaveValue('Here it is.');
    expect(sent.length).toBe(1);
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    await pressButton(ask.getByRole('button', { name: 'Send it anyway' }));
    await expect.poll(() => sent.length).toBe(3);
    expect(sent[1].other_files_ok).toBeUndefined();   // the first No is not remembered as anything
    expect(sent[2]).toEqual({ contact_id: CID, subject: 'Your file', body: 'Here it is.', files: [LOGINS.id], other_files_ok: [LOGINS.id] });
    await expect(box.locator('.dm-fl li')).toHaveCount(0);
  });

  test('two of them are both named in the one question', async ({ page }) => {
    const sent: Sent[] = [];
    const box = await openBox(page, sent);
    for (const name of ['Our logins', 'Flyer']) {
      if (await box.locator('.dm-pick').isHidden()) await pressButton(box.getByRole('button', { name: 'From Files' }));
      await pressButton(box.getByRole('button', { name: 'Show other customers’ files (2)' }));
      await pressButton(box.locator('[data-pickfile]', { hasText: name }));
    }
    await write(page);
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    const ask = page.getByRole('dialog').or(page.getByRole('alertdialog'));
    await expect(ask).toContainText('“Our logins” is Aspen Dental’s file. “Flyer” is Fennel Yoga’s file. Send them anyway?');
    await pressButton(ask.getByRole('button', { name: 'Send them anyway' }));
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].other_files_ok).toEqual([LOGINS.id, FLYER.id]);
  });

  test('their own file and yours go with no question', async ({ page }) => {
    const sent: Sent[] = [];
    const box = await openBox(page, sent);
    await pressButton(box.locator('[data-pickfile]', { hasText: 'Corner home page' }));
    await write(page);
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    await expect.poll(() => sent.length).toBe(1);
    await expect(page.locator('#emBody')).toHaveValue('');
    expect(sent[0]).toEqual({ contact_id: CID, subject: 'Your file', body: 'Here it is.', files: [THEIRS.id] });
  });

  test('a long list says how many are shown', async ({ page }) => {
    const box = await openBox(page, [], [THEIRS, ...Array.from({ length: 45 }, (_, i) => ({ id: f(100 + i), name: `Photo ${i + 1}`, bytes: 100, whose: 'studio' }))], true);
    await expect(box.locator('[data-pickfile]')).toHaveCount(41);
    await expect(box.getByText('40 of 45 shown. Type part of a name to find the rest.')).toBeVisible();
    await expect(box.getByText('Older ones aren’t shown here.')).toBeVisible();
  });
});
