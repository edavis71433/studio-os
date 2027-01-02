import { test, expect, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales items 598 and 631, builder item 1380: an email to a client that came back said "Sent" on every page,
// and one still waiting to go was called "emailed". Invoices, Documents, the person's record and the deal
// say which, and "Try this address again" is beside the address on the record. Every name is made up.

const DEAL = 'dddddddd-5980-4444-8444-dddddddddddd', CID = 'ffffffff-5980-4666-8666-ffffffffffff', SITE = 'cccccccc-5980-4333-8333-cccccccccccc';
const INV = 'aaaaaaaa-5980-4111-8111-aaaaaaaaaaaa', PROP = 'bbbbbbbb-5980-4111-8111-bbbbbbbbbbbb', CON = 'bbbbbbbb-5980-4222-8222-bbbbbbbbbbbb';
const at = (d: number) => daysFrom(PINNED_NOW, d);
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const toastWith = (page: Page, text: string) => page.locator('.dds-toast').filter({ hasText: text });
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const dealRead = (came_back?: string[]) => ({ data: {
  deal: { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 200000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null },
  contact: { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' },
  proposals: [{ id: PROP, title: 'Website refresh', line_items: [{ name: 'Website', qty: 1, unit_cents: 200000 }], subtotal_cents: 200000, total_cents: 200000, currency: 'usd', status: 'sent', version: 1, created_at: at(-3), sent_at: at(-3), expires_at: null, first_viewed_at: null }],
  contracts: [{ id: CON, title: 'Service agreement', body: 'The work, the price and the dates.', status: 'sent', signer_name: '', signed_at: null, version: 1, proposal_id: PROP, created_at: at(-3) }],
  invoices: [{ id: INV, number: 42, title: 'Website, first half', description: '', amount_cents: 100000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/a', due_date: at(6).slice(0, 10), paid_at: null, created_at: at(-3), paid_method: '', payment_for: null, not_sent: false }],
  estimates: [], recurring: [], events: [], timeline: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, ...(came_back ? { came_back } : {}),
} });
const record = (email_status?: unknown) => ({ data: {
  identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: SITE, project_id: null },
  header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: 'ivy@juniper.example', phone: '', status: 'customer', ...(email_status ? { email_status } : {}) },
  highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: SITE },
} });
const api = (deal: unknown, status?: unknown) => ({
  '/portal/context': STUDIO_CTX, '/crm/record': record(status), '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  [`/sales/deals/${DEAL}`]: deal, [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/services': { data: [] }, '/sales/templates': { data: [] }, '/identity': { data: { business_name: 'Alder Studio' } },
});
// an invoice's mark says it is the email: "Came back" beside an amount reads as the money
const OUT = [/^Came back$/, /^Came back$/, /^Email came back$/];
const ALL = [INV, 'proposal', 'contract'];
const WAITING = { data: { id: INV }, url: 'https://pay.example/a', emailed: false, waiting: true, resent: true };
const sendAnswers = (page: Page) => page.route(`**/functions/v1/presence/sales/invoices/${INV}/send*`, (r) => r.request().method() === 'POST' ? r.fulfill(json(WAITING)) : r.fallback());

const inv = (over: Record<string, unknown>) => ({ id: INV, number_label: '#0042', title: 'Website, first half', amount_cents: 100000, status: 'open', state: 'upcoming', not_sent: false, due_date: at(6).slice(0, 10), issued_at: at(-3), paid_at: null, paid_method: '', processing: false, payment_for: null, has_link: true, pay_url: 'https://pay.example/a', deal_id: DEAL, business: 'Juniper Floral Co.', person: 'Ivy Chen', first: 'Ivy', has_email: true, returned: [], went_out: true, ...over });
const openInvoices = async (page: Page, over: Record<string, unknown>) => {
  await pinClock(page);
  await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': { data: { today: PINNED_NOW.slice(0, 10), partial: false, items: [inv(over)] } } } });
  await page.goto('/invoices.html');
};

test.describe('An email that came back says so where it said Sent (sales item 598)', () => {
  test('Invoices: the row, due later or overdue @touch', async ({ page }) => {
    await openInvoices(page, { came_back: true });
    await expect(page.locator('.st', { hasText: 'Email came back' }).filter({ visible: true })).toHaveCount(1);
  });
  test('Invoices: an overdue one that never arrived says Came back, not Overdue', async ({ page }) => {
    await openInvoices(page, { came_back: true, state: 'overdue', due_date: at(-2).slice(0, 10) });
    await expect(page.locator('.st', { hasText: 'Email came back' }).filter({ visible: true })).toHaveCount(1);
  });
  test('Documents: the row, and one that arrived reads Out', async ({ page }) => {
    await pinClock(page);
    const doc = (n: number, over: Record<string, unknown>) => ({ kind: 'proposal', id: `d${n}d${n}d${n}d-5980-4111-8111-00000000000${n}`, deal_id: DEAL, deal_title: 'Website refresh', deal_gone: false, title: 'Proposal', version: 1, business: 'Juniper Floral Co.', person: 'Ivy Chen', amount_cents: 200000, state: 'out', sent_at: at(-3), created_at: at(-3), opened_at: null, can_remind: true, view_url: null, ...over });
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/documents': { data: { items: [doc(1, { came_back: true }), doc(2, {})], today: PINNED_NOW.slice(0, 10), partial: false } } } });
    await page.goto('/documents.html');
    const row = (n: number) => page.locator(`[data-doc="d${n}d${n}d${n}d-5980-4111-8111-00000000000${n}"]`).filter({ visible: true });
    await expect(row(1)).toContainText('Came back');
    await expect(row(1)).toContainText('The email didn’t reach them');
    await expect(row(2)).not.toContainText('Came back');
  });
  test('the record: the proposal, the agreement and the invoice', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api(dealRead(ALL)) });
    await page.goto(`/crm.html?client=${SITE}&tab=billing`);
    await expect(page.locator('.schip', { hasText: /came back$/i }).filter({ visible: true })).toHaveText([OUT[2], OUT[0], OUT[1]]);
  });
  test('the deal: the proposal, the agreement and the invoice @touch', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api(dealRead(ALL)) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('.stage', { hasText: /came back$/i }).filter({ visible: true })).toHaveText(OUT);
  });
  test('the deal says Sent as before when none came back, or when that can’t be read', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api(dealRead()) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('.stage', { hasText: 'Sent — awaiting decision' })).toBeVisible();
    await expect(page.getByText('Came back')).toHaveCount(0);
  });
});

test.describe('An email still waiting isn’t called emailed (sales item 631)', () => {
  const SAYS = 'waiting to go. We’ll keep trying for a day.';
  test('Invoices', async ({ page }) => {
    await openInvoices(page, {});
    await sendAnswers(page);
    await page.locator(`[data-menu="${INV}"]`).filter({ visible: true }).click();
    await page.getByRole('menuitem', { name: 'Resend' }).click();
    await expect(toastWith(page, SAYS)).toBeVisible();
  });
  for (const [where, url] of [['the record', `/crm.html?client=${SITE}&tab=billing`], ['the deal', `/pipeline.html?deal=${DEAL}&dtab=billing`]] as const) {
    test(where, async ({ page }) => {
      await pinClock(page);
      await installApp(page, { api: api(dealRead()) });
      await sendAnswers(page);
      await page.goto(url);
      await page.locator(`[data-send-inv="${INV}"]`).filter({ visible: true }).first().click();
      await expect(toastWith(page, SAYS)).toBeVisible();
      await expect(toastWith(page, 'emailed to the client')).toHaveCount(0);
    });
  }
});

test.describe('An address that bounced can be tried again (builder item 1380)', () => {
  const open = async (page: Page, status: unknown, answer: { body: unknown; status?: number }) => {
    const asked: string[] = [];
    await pinClock(page);
    await installApp(page, { api: api(dealRead(), status) });
    await page.route('**/functions/v1/presence/sales/contacts/*/try-address*', (r) => { if (r.request().method() !== 'POST') return r.fallback(); asked.push(new URL(r.request().url()).pathname); return r.fulfill(json(answer.body, answer.status)); });
    await page.goto(`/crm.html?client=${SITE}&tab=details`);
    return { asked, line: page.locator('.dcard [data-email-status]'), button: page.locator('.dcard [data-try-address]') };
  };
  test('a dead address: one press, and the line goes @touch', async ({ page }) => {
    const { asked, line, button } = await open(page, { reason: 'bounce', since: at(-4), again: CID }, { body: { data: { message: 'Emails go to this address again. If the next one comes back, we’ll tell you.' } } });
    await expect(line).toContainText('Emails to this address bounce');
    await expect(button).toHaveText('Try this address again');
    const box = await button.boundingBox();
    if ((page.viewportSize()?.width || 0) < 500) expect(box!.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(toastWith(page, 'Emails go to this address again.')).toBeVisible();
    await expect(line).toHaveCount(0);
    expect(asked).toEqual([expect.stringMatching(new RegExp(`/sales/contacts/${CID}/try-address$`))]);
  });
  test('a full mailbox: until when it rests', async ({ page }) => {
    const { line, button } = await open(page, { reason: 'bounce', since: at(-1), until: at(2), again: CID }, { body: {} });
    await expect(line).toContainText('Their mailbox refused the last three emails, so none go to it until');
    // the whole line can be read: the card used to cut it after a few words
    expect(await line.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
    await expect(button).toBeVisible();
  });
  test('refused: the line stays and the button can be pressed again', async ({ page }) => {
    const { line, button } = await open(page, { reason: 'bounce', since: at(-4), again: CID }, { body: { error: 'rate_limited', message: 'This address was tried twice today. Try again tomorrow.' }, status: 429 });
    await button.click();
    await expect(toastWith(page, 'tried twice today')).toBeVisible();
    await expect(line).toBeVisible();
    await expect(button).toBeEnabled();
  });
  test('an unsubscribe has no such button', async ({ page }) => {
    const { line, button } = await open(page, { reason: 'opt_out', since: at(-4) }, { body: {} });
    await expect(line).toContainText('Unsubscribed from emails');
    await expect(button).toHaveCount(0);
  });
});
