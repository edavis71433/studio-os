import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV, pressButton } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 203: the Email box on a record carries files from Files or the computer (as links), and a
// saved reply's {first name} and {business} are filled in for the person. "Tell me when it's opened" is
// off unless ticked; the opened mark itself is the server's line (tests/presence/record_email_203_test.mjs).
// Fake names only.
const STUDIO_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } };
const CID = 'ffffffff-6666-4666-8666-ffffffffffff', F1 = 'f1111111-0000-4000-8000-000000000001', UP = 'f1111111-0000-4000-8000-000000000009';
const RECORD = { data: { identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null },
  header: { name: 'Jordan Ellis', company: 'Larkspur Kitchen', email: 'jordan@example.com', phone: '', status: 'contact' },
  highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: CID } } };
const INFO = { data: { to: { name: 'Jordan Ellis', email: 'jordan@example.com' }, business: 'Larkspur Kitchen', first_name: 'Jordan', files_max: 5, track_opens: true, stopped: null, unsubscribed: false, as: 'Bright Pixel Studio', from: 'hello@example.test', replies: 'inbox', reply_to: 'site@reply.example.test' } };
const REPLIES = { data: { replies: [{ id: 'r1', title: 'Welcome', body: 'Hi {first name}, welcome aboard. Everything for {business} is in your portal.' }] } };
// sales item 391: From Files asks the same address with files=1, and the answer says whose each file is
const FILES = { files: [
  { id: F1, name: 'Quote for Larkspur', bytes: 245760, whose: 'studio' },
  { id: 'f1111111-0000-4000-8000-000000000002', name: 'Logo', bytes: 2048, whose: 'studio' },
], more: false };

async function openRecord(page: Page, sent: Array<Record<string, unknown>>, info: unknown = INFO) {
  await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [] } }, '/sales/email': { data: { ...(info as typeof INFO).data, ...FILES } }, '/service/saved-replies': REPLIES,
    'POST /media/upload-url': { data: { upload_url: 'https://storage.example.test/upload/abc', media_id: UP } }, [`PATCH /assets/${UP}`]: { data: { ok: true } } } as never });
  await page.route('https://storage.example.test/**', (r: Route) => r.fulfill({ status: 200, body: '' }));
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/email'), (route: Route) => {
    const r = route.request(); if (r.method() !== 'POST') return route.fallback();
    sent.push(r.postDataJSON?.() ?? {});
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, at: new Date().toISOString(), to: 'jordan@example.com', name: 'Jordan Ellis', logged: true, files: ['Quote for Larkspur'] } }) });
  });
  await page.goto(`/crm.html?contact=${CID}&tab=activity`);
  await expect(page.locator('#emBox .dm-files')).toBeVisible();
}

test.describe('sales item 203: files and fill-ins in the Email box', () => {
  test('a saved reply is filled in for them: {first name} and {business}', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await openRecord(page, sent);
    const box = page.locator('#emBox');
    await box.getByLabel('Insert a saved reply').selectOption('r1');
    await expect(page.locator('#emBody')).toHaveValue('Hi Jordan, welcome aboard. Everything for Larkspur Kitchen is in your portal.');
  });

  test('a customer with no person on file: no first name, never the business’s first word', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await openRecord(page, sent, { data: { ...INFO.data, to: { name: 'Corner Bistro', email: 'hello@cornerbistro.example' }, business: 'Corner Bistro', first_name: '' } });
    await page.locator('#emBox').getByLabel('Insert a saved reply').selectOption('r1');
    await expect(page.locator('#emBody')).toHaveValue('Hi, welcome aboard. Everything for Corner Bistro is in your portal.');
  });

  test('a file from Files and one from the computer go with the email, as links', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await openRecord(page, sent);
    const box = page.locator('#emBox');
    await pressButton(box.getByRole('button', { name: 'From Files' }));
    await box.getByLabel('Find a file in Files').fill('quote');
    await pressButton(box.locator('[data-pickfile]', { hasText: 'Quote for Larkspur' }));
    await expect(box.locator('.dm-fl li')).toHaveCount(1);
    await expect(box.locator('.dm-fl li').first()).toContainText('Quote for Larkspur');
    await expect(box.locator('.dm-fl li').first()).toContainText('240 KB');
    await expect(box.locator('input.dm-in')).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf');   // what the server takes
    await box.locator('input.dm-in').setInputFiles({ name: 'site-plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 plan') });
    await expect(box.locator('.dm-fl li')).toHaveCount(2);
    await expect(box.locator('.dm-fl li').nth(1)).toContainText('site-plan.pdf');
    await expect(box.locator('.dm-fhint')).toContainText('Each file goes as a link');
    await page.locator('#emSubject').fill('Your quote');
    await page.locator('#emBody').fill('Here it is.');
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ contact_id: CID, subject: 'Your quote', body: 'Here it is.', files: [F1, UP] });
    await expect(box.locator('.dm-fl li')).toHaveCount(0);
  });

  test('a file can be taken off before it goes', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await openRecord(page, sent);
    const box = page.locator('#emBox');
    await pressButton(box.getByRole('button', { name: 'From Files' }));
    await pressButton(box.locator('[data-pickfile]', { hasText: 'Logo' }));
    await pressButton(box.getByRole('button', { name: 'Take Logo off this email' }));
    await expect(box.locator('.dm-fl li')).toHaveCount(0);
    await page.locator('#emSubject').fill('Hello');
    await page.locator('#emBody').fill('Hi.');
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ contact_id: CID, subject: 'Hello', body: 'Hi.' });
  });

  test('“Tell me when it’s opened” is off unless ticked, and goes back off after a send', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await openRecord(page, sent);
    const box = page.locator('#emBox');
    const tick = box.getByLabel('Tell me when it’s opened');
    await expect(tick).toBeVisible();
    await expect(tick).not.toBeChecked();
    await tick.check();
    await page.locator('#emSubject').fill('Your quote');
    await page.locator('#emBody').fill('Here it is.');
    await pressButton(box.getByRole('button', { name: 'Send email' }));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ contact_id: CID, subject: 'Your quote', body: 'Here it is.', track: true });
    await expect(tick).not.toBeChecked();
  });
});

// the Inbox's own saved replies on a customer's conversation: their person, found as a reply is picked
test.describe('sales item 203: a customer’s conversation in the Inbox', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-12T20:00:00Z'); });   // the conversation below is dated
  const CUST = 'cccccccc-2222-4222-8222-cccccccccccc', PROJ = 'eeeeeeee-2222-4222-8222-eeeeeeeeeeee';
  const FEED = { data: { role: 'business_owner', seen_through: '2026-12-12T19:59:30.000Z', moments: [], notices: [], pending_approvals: [], last_published: null, enquiries: [], client_messages: [
    { type: 'message', project: 'Site build', project_id: PROJ, client_id: CUST, client: 'Corner Bistro', created_at: '2026-12-11T00:00:00Z', needs_reply: true, count: 1, thread_key: `client:${CUST}`, unread: true, href: '/crm.html' },
  ] } };
  const open = async (page: Page, firstName: string) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/portal/feed': FEED, '/forms/inbox': { data: { submissions: [], unread: 0 } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
      '/agency/site-enquiries': { data: { enquiries: [], more: false } }, '/service/saved-replies': REPLIES,
      '/crm/activity': { data: { items: [], project_id: PROJ, reply_to: `/projects/${PROJ}/messages`, reply_support_to: null } },
      '/sales/email': { data: { ...INFO.data, to: { name: 'Corner Bistro', email: 'hello@cornerbistro.example' }, business: 'Corner Bistro', first_name: firstName } } } as never });
    await page.goto('/inbox.html');
    await pressButton(page.locator('#rows .row', { hasText: 'Corner Bistro' }));
    await page.getByLabel('Insert a saved reply').selectOption('r1');
  };
  test('their person’s first name, from their record', async ({ page }) => {
    await open(page, 'Jordan');
    await expect(page.locator('#msgBody')).toHaveValue('Hi Jordan, welcome aboard. Everything for Corner Bistro is in your portal.');
  });
  test('no person on file: "Hi," and never "Hi Corner,"', async ({ page }) => {
    await open(page, '');
    await expect(page.locator('#msgBody')).toHaveValue('Hi, welcome aboard. Everything for Corner Bistro is in your portal.');
  });
});
