import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales item 422, the pages' half (the server half is in tests/presence/may_have_gone_422_test.mjs): when the email service
// gave no clear answer, Documents and the Inbox say that the message may have gone, never that nothing went, and a second
// press is safe. Every name is made up.

const DOC = 'b3333333-3333-4333-8333-333333333333', DEAL = '22222222-2222-4222-8222-222222222222';
const at = (d: number) => daysFrom(PINNED_NOW, d);
const PATIENT = { timeout: 20_000 };
const REPLY = /\/functions\/v1\/presence\/forms\/inbox\/l-1\/reply$/;
const enquiry = (replies: unknown[]) => ({ id: 'l-1', form_kind: 'contact', name: 'Lena Ortiz', email: 'lena@example.com', phone: '', message: 'Do you redo dental sites?', source_page: '/contact/', status: 'read', created_at: at(-1), replies });
const inboxOf = (replies: unknown[]) => ({
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], last_published: null, pending_approvals: [], client_messages: [], enquiries: [] } },
  '/forms/inbox': { data: { submissions: [enquiry(replies)], unread: 0 } },
  '/notifications': { data: [], unread_count: 0 },
});
async function openEnquiry(page: Page, replies: unknown[] = []) {
  await pinClock(page);
  await installApp(page, { api: inboxOf(replies) });
  await page.goto('/inbox.html#enquiries');
  await page.locator('#rows [role=option]').filter({ hasText: 'Lena Ortiz' }).first().click();
  await expect(page.locator('#rpane .pname')).toContainText('Lena Ortiz');
  return page.locator('#rpane');
}

test.describe('item 422: a message that may have gone says so @touch', () => {
  test('Documents: the reminder counts, the row says when the next can go, and Remind is gone', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/sales/documents': { data: { today: PINNED_NOW.slice(0, 10), partial: false, items: [{ kind: 'contract', id: DOC, deal_id: DEAL, deal_title: 'Juniper Floral website', deal_gone: false, title: 'Care plan', version: 1, business: 'Juniper Floral', person: 'Sam Lee', amount_cents: 240000, state: 'out', replaced_by: null, sent_at: at(-2), opened_at: null, decided_at: null, created_at: at(-2), reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: true }] } } } });
    let presses = 0;
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/documents/remind'), (route) => { presses++; return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'may_have_gone', reminded_at: PINNED_NOW, remind_count: 1, next_remind_at: at(7), message: 'The email service gave no clear answer, so this reminder may have gone. To be safe it counts as sent, so they never get it twice. Look for a reply, or give them a call.' }) }); });
    await page.goto('/documents.html');
    const row = page.locator(`[data-doc="${DOC}"]`).filter({ visible: true });
    await row.getByRole('button', { name: 'Remind them about Care plan' }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'this reminder may have gone' })).toBeVisible(PATIENT);
    await expect(row).toContainText('Reminded Nov 22, one more from Nov 29');
    await expect(row.getByRole('button', { name: /Remind/ })).toHaveCount(0);
    expect(presses).toBe(1);
  });

  test('Invoices: a reminder to several, one of which may have gone, never says that none went', async ({ page }) => {
    await pinClock(page);
    const context = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: true, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } };
    const late = { id: 'abababab-0000-4000-8000-000000000003', number_label: '#0062', title: 'Booking page add-on', amount_cents: 65000, status: 'open', state: 'overdue', not_sent: false, due_date: at(-11).slice(0, 10), issued_at: at(-18), paid_at: null, paid_method: '', processing: false, payment_for: null, deal_id: DEAL, business: 'Harbor Yoga', person: 'Sam Ortiz', has_link: true, pay_url: 'https://pay.example/x' };
    await installApp(page, { api: { '/portal/context': context, '/sales/invoices': { data: { today: PINNED_NOW.slice(0, 10), partial: false, items: [late] } } } });
    await page.route(/\/functions\/v1\/presence\/sales\/invoices\/[^/]+\/remind/, (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'may_have_gone', message: 'The email service gave no clear answer, so this reminder may have gone. Press Remind now again to make sure: they never get it twice.' }) }));
    await page.goto('/invoices.html');
    await page.locator('#remindAll').click();
    await page.getByRole('button', { name: 'Send reminders' }).click();
    const toast = page.locator('.dds-toast').filter({ hasText: 'Harbor Yoga: The email service gave no clear answer, so this reminder may have gone.' });
    await expect(toast).toBeVisible(PATIENT);
    await expect(toast).not.toContainText('No reminder went out');
  });

  test('Inbox: a reply that may have gone keeps its words in the box; sent again, it stands once, as sent', async ({ page }) => {
    const words = 'Hi Lena, yes we do. When can we talk?', bodies: string[] = [];
    const pane = await openEnquiry(page);
    await page.route(REPLY, (route) => {
      bodies.push(route.request().postDataJSON().body);
      return route.fulfill(bodies.length === 1
        ? { status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'may_have_gone', message: 'The email service gave no clear answer, so your reply may have gone. Press Send again to make sure: the same reply never reaches them twice.' }) }
        : { status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, at: PINNED_NOW, status: 'replied' } }) });
    });
    await pane.locator('#leadBody').fill(words);
    await pane.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'your reply may have gone' })).toBeVisible(PATIENT);
    await expect(pane.locator('#leadBody')).toHaveValue(words);
    await pane.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(pane.locator('.lreply')).toHaveCount(1, PATIENT);
    await expect(pane.locator('.lreply')).toContainText('You replied');
    expect(bodies).toEqual([words, words]);
  });

  test('Inbox: the enquiry says which reply may not have arrived; sent again, that line becomes "You replied"', async ({ page }) => {
    const words = 'Yes, we do.';
    const pane = await openEnquiry(page, [{ body: 'Thanks for writing.', at: at(-1) }, { body: words, at: at(0), unsure: true }]);
    await expect(pane.locator('.lreply')).toHaveCount(2);
    await expect(pane.locator('.lreply').nth(0)).toContainText('You replied');
    await expect(pane.locator('.lreply').nth(1)).toContainText('Your reply may not have arrived');
    const axe = await new AxeBuilder({ page }).include('#rpane .lreply').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    await page.route(REPLY, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, at: PINNED_NOW, status: 'replied' } }) }));
    await pane.locator('#leadBody').fill(words);
    await pane.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(pane.getByText('may not have arrived')).toHaveCount(0, PATIENT);
    await expect(pane.locator('.lreply')).toHaveCount(2);
  });

  test('the studio’s Inbox: an enquiry on a client’s website says the same, and waits until a reply surely went', async ({ page }) => {
    const S = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', words = 'Tuesday at 10 works.', bodies: string[] = [];
    const waiting = { ...enquiry([{ body: words, at: at(-1), unsure: true }]), id: 'l-9', site_id: S, client_id: 'cccccccc-1111-4111-8111-cccccccccccc', customer_name: 'Alder Plumbing', note: null, files: [], waits: true, converted: false, customer: false };
    const context = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
    await pinClock(page);
    await installApp(page, { api: { '/portal/context': context, '/portal/feed': inboxOf([])['/portal/feed'], '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: 'Nothing needs you.', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } }, '/agency/site-enquiries': { data: { enquiries: [waiting], more: false } } } });
    await page.route(/\/functions\/v1\/presence\/forms\/inbox\/l-9\/reply/, (route) => {
      bodies.push(route.request().postDataJSON().body);
      return route.fulfill(bodies.length === 1
        ? { status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'may_have_gone', message: 'The email service gave no clear answer, so your reply may have gone. Press Send again to make sure: the same reply never reaches them twice.' }) }
        : { status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent: true, at: PINNED_NOW, status: 'replied' } }) });
    });
    await page.goto('/inbox.html');
    await page.locator('#rows .row', { hasText: 'Lena Ortiz' }).click();
    const pane = page.locator('#rpane');
    await expect(pane.locator('.lreply')).toHaveCount(1);
    await expect(pane.locator('.lreply')).toContainText('May not have arrived');
    await expect(pane).toContainText('It waits for a reply until someone answers it.');
    await pane.locator('#leadBody').fill(words);
    await pane.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'your reply may have gone' })).toBeVisible(PATIENT);
    await expect(pane.locator('#leadBody')).toHaveValue(words);
    await pane.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(pane).toContainText('It has been answered.', PATIENT);
    await expect(pane.locator('.lreply')).toHaveCount(1);
    await expect(pane.locator('.lreply')).toContainText('Replied');
    expect(bodies).toEqual([words, words]);
  });
});
