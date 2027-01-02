import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, onAsk, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock, PINNED_NOW } from './helpers/clock';

// Sales item 372: a part payment recorded by hand never gets stuck. Void says first that part of the invoice is paid and
// what happens to that money, and Undo takes a part payment out once the rest was voided, so Paid this month and Paid
// this year follow. The server's half is tests/presence/stuck_part_payment_372_test.mjs. Every name is made up.
const now = new Date(PINNED_NOW), iso = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const INV = 'eeeeeeee-1111-4000-8000-000000000001', PART = 'eeeeeeee-1111-4000-8000-000000000002', DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc', CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const SAYS = 'Part of this invoice is already paid: $300.00. Voiding it only withdraws the $300.00 still owed. The $300.00 stays in your paid totals, and nothing is sent back. If it was recorded by mistake, undo it on its own line, before or after.';
/** The books: a $600 invoice with $300 recorded on it, voided and undone the way the real server does it. */
const NO_SIGN = 'We found no sign that it had come off the invoice, so $300.00 is due, as before. Check that this is right.';
const NO_SIGN_VOID = 'We found no sign that it had come off the invoice, so that stays at $300.00, as before. Check that this is right.';
function books(over: { voided?: boolean; neverOff?: boolean } = {}) {
  const inv: Record<string, unknown> = { id: INV, number: 42, number_label: '#0042', title: 'Website', description: 'Website', amount_cents: 30000, purpose: 'service', status: over.voided ? 'void' : 'open', state: over.voided ? '' : 'upcoming', due_date: '2099-12-01', issued_at: iso(200), created_at: iso(200), paid_at: null, paid_method: '', paid_note: '', processing: false, payment_for: null, deal_id: null, stripe_url: null, business: 'Harbor Yoga', person: 'Sam Ortiz' };
  const part: Record<string, unknown> = { id: PART, number: null, number_label: '', title: 'Part payment — Website', amount_cents: 30000, purpose: 'service', status: 'paid', state: 'paid', due_date: null, issued_at: iso(0), created_at: iso(0), paid_at: iso(0), paid_method: 'check', paid_note: '', processing: false, payment_for: INV, deal_id: null, business: 'Harbor Yoga', person: 'Sam Ortiz' };
  const sent: Array<{ at: string; method: string; body: unknown }> = []; let gone = false;
  const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  return {
    sent, inv, items: () => (gone ? [inv] : [inv, part]),
    install: async (page: Page) => {
      await page.route(`**/functions/v1/presence/sales/invoices/${INV}/void`, (route) => {
        const method = route.request().method(), body = method === 'POST' ? route.request().postDataJSON() : null; sent.push({ at: 'void', method, body });
        if (method === 'GET') return answer(route, 200, { data: { part_paid_cents: gone ? 0 : 30000, left_cents: inv.amount_cents, message: gone ? null : SAYS } });
        if (!gone && !(body as { part_paid_ok?: boolean })?.part_paid_ok) return answer(route, 409, { error: 'part_paid', message: SAYS });
        Object.assign(inv, { status: 'void', state: '' });
        return answer(route, 200, { data: { ok: true, id: INV, status: 'void', link_deactivated: null, costs_freed: 0, costs_freed_cents: 0 } });
      });
      await page.route(`**/functions/v1/presence/sales/invoices/${PART}/payment/undo`, (route) => {
        sent.push({ at: 'undo', method: 'POST', body: route.request().postDataJSON() });
        if (inv.status === 'paid') return answer(route, 409, { error: 'bad_state', message: 'The rest of that invoice was paid since, so this part payment stays. Undo that first.' });
        gone = true;
        // sales item 580: it was written down and never came off the invoice, so nothing goes back on
        if (over.neverOff) return answer(route, 200, { data: { invoice: inv, undone: true, part: true, ...(inv.status === 'void' ? { invoice_void: true } : {}), payment_id: PART, never_off: true, note: inv.status === 'void' ? NO_SIGN_VOID : NO_SIGN } });
        inv.amount_cents = 60000;
        return answer(route, 200, { data: { invoice: inv, undone: true, part: true, ...(inv.status === 'void' ? { invoice_void: true, payment_id: PART } : { fresh_link: true }) } });
      });
    },
  };
}
test.beforeEach(async ({ page }) => { await pinClock(page); });
const toast = (page: Page, text: string) => page.locator('.dds-toast').filter({ hasText: text });
const STUDIO_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all', 'delete'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } };

test.describe('Invoices: a part payment on a voided invoice (sales item 372)', () => {
  const open = async (page: Page, b: ReturnType<typeof books>) => {
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': () => ({ data: { today: null, partial: false, items: b.items() } }) } });
    await b.install(page); await page.goto('/invoices.html');
    await expect(page.locator('.tot').nth(2).locator('.v')).toHaveText('$300');
  };
  const menu = async (page: Page, item: string) => {
    await page.locator(`[data-menu="${INV}"]`).filter({ visible: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };

  test('Void says part of it is paid and what happens to that money; keeping it sends nothing', async ({ page }) => {
    const b = books(); await open(page, b);
    await menu(page, 'Void');
    const ask = page.locator('dialog.ask-yes[open]');
    await expect(ask).toContainText('Part of this invoice is paid');
    await expect(ask).toContainText('The $300.00 stays in your paid totals, and nothing is sent back.');
    await ask.getByRole('button', { name: 'Keep it' }).click();
    await expect(ask).toHaveCount(0);
    expect(b.sent.filter((s) => s.method === 'POST')).toEqual([]);
    await menu(page, 'Void');
    await page.locator('dialog.ask-yes[open]').getByRole('button', { name: 'Void the rest' }).click();
    await expect(toast(page, 'Invoice voided')).toBeVisible();
    expect(b.sent.filter((s) => s.method === 'POST')).toEqual([{ at: 'void', method: 'POST', body: { part_paid_ok: true } }]);
    await expect(page.locator('.tot').nth(2).locator('.v')).toHaveText('$300');   // the money stays until its own line is undone
  });

  test('Undo takes the part payment out once the rest is void: Paid this month and this year follow', async ({ page }) => {
    const b = books({ voided: true }); await open(page, b);
    const asked: string[] = []; await onAsk(page, (q) => { asked.push(q); return true; });
    await menu(page, 'Undo the $300 part payment');
    await expect(toast(page, 'Part payment taken out. #0042 stays void, so nothing is due.')).toBeVisible();
    expect(asked[0]).toContain('The rest of #0042 was voided, so nothing is due again. It comes off your paid totals.');
    await expect(page.locator('.tot').nth(2).locator('.v')).toHaveText('$0');
    await expect(page.locator('.tot').nth(3).locator('.v')).toHaveText('$0');
  });

  for (const voided of [false, true]) test(`one that never came off its invoice${voided ? ', voided since' : ''}: it says only what happened (sales item 580)`, async ({ page }) => {
    const b = books({ voided, neverOff: true }); await open(page, b); await onAsk(page, () => true);
    await menu(page, 'Undo the $300 part payment');
    await expect(toast(page, `Part payment taken out. ${voided ? `#0042 stays void, so nothing is due. ${NO_SIGN_VOID}` : NO_SIGN}`)).toBeVisible();
    await expect(toast(page, 'due again')).toHaveCount(0);
  });

  test('undone while the rest is still due, its amount is due again; an invoice paid in full offers no such line', async ({ page }) => {
    const b = books(); await open(page, b);
    const asked: string[] = []; await onAsk(page, (q) => { asked.push(q); return true; });
    await menu(page, 'Undo the $300 part payment');
    await expect(toast(page, 'Part payment undone. Its amount is due again on #0042.')).toBeVisible();
    expect(asked[0]).toContain('Its amount goes back on #0042 as due.');
    const c = books(); Object.assign(c.inv, { status: 'paid', state: 'paid', paid_method: 'check', paid_at: iso(0) });
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/invoices': { data: { today: null, partial: false, items: c.items() } } } });
    await page.goto('/invoices.html');
    await page.locator(`[data-menu="${INV}"]`).filter({ visible: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Undo the payment' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /part payment/ })).toHaveCount(0);
  });
});

test.describe('the record and the deal say the same (sales item 372)', () => {
  const contact = { id: CID, name: 'Sam Ortiz', email: 'sam@harbor.example', phone: '', company: 'Harbor Yoga', address: {} };
  const deal = (b: ReturnType<typeof books>) => () => ({ data: { deal: { id: DEAL, title: 'Website', stage: 'won', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null }, contact, proposals: [], contracts: [], events: [], timeline: [], invoices: b.items(), estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null } } });
  const RECORD = { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Harbor Yoga', person: 'Sam Ortiz', company: 'Harbor Yoga', email: 'sam@harbor.example', phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } };
  for (const [name, at, api] of [
    ['the customer’s record', `/crm.html?client=${CLIENT}&tab=billing`, { '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } }, [`/sales/contacts/${CID}`]: { data: { contact: { ...contact, notes: '', custom: {} }, custom_fields: [], deals: [] } } }],
    ['the deal in Pipeline', `/pipeline.html?deal=${DEAL}&dtab=billing`, { '/portal/context': STUDIO_CTX, [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/identity': { data: { business_name: 'Example Studio' } }, '/sales/deals': { data: [{ id: DEAL, title: 'Website', stage: 'won', source: 'manual', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, updated_at: iso(9) }] }, '/sales/summary': { data: { total: 1, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } } }],
  ] as Array<[string, string, Record<string, unknown>]>) {
  test(`${name}: one that never came off its invoice, undone: no amount is due again, and no new link (sales item 580)`, async ({ page }) => {
    const b = books({ neverOff: true });
    await installApp(page, { api: { ...api, [`/sales/deals/${DEAL}`]: deal(b) } });
    await b.install(page); await onAsk(page, () => true);
    await page.goto(at);
    await page.locator(`[data-undo-pay="${PART}"]`).filter({ visible: true }).first().click();
    await expect(toast(page, `Part payment taken out. ${NO_SIGN}`)).toBeVisible();
    await expect(page.getByText(/due again|fresh payment link/)).toHaveCount(0);
  });
  test(`${name}: Void says it first, then Undo takes the part payment out`, async ({ page }) => {
    const b = books();
    await installApp(page, { api: { ...api, [`/sales/deals/${DEAL}`]: deal(b) } });
    await b.install(page);
    const asked: string[] = []; await onAsk(page, (q) => { asked.push(q); return true; });
    await page.goto(at);
    await page.locator(`[data-void-inv="${INV}"]`).filter({ visible: true }).first().click();
    await expect(toast(page, 'Invoice voided')).toBeVisible();
    expect(asked[0]).toContain('Part of this invoice is paid'); expect(asked[0]).toContain('nothing is sent back');
    expect(b.sent.filter((s) => s.method === 'POST')).toEqual([{ at: 'void', method: 'POST', body: { part_paid_ok: true } }]);
    await expect(page.locator(`[data-void-inv="${INV}"]`)).toHaveCount(0);
    await page.locator(`[data-undo-pay="${PART}"]`).filter({ visible: true }).first().click();
    await expect(toast(page, 'Part payment taken out. Its invoice stays void, so nothing is due.')).toBeVisible();
    expect(asked[1]).toContain('The rest of its invoice was voided, so nothing is due again. It comes off your paid totals.');
    await expect(page.locator(`[data-undo-pay="${PART}"]`)).toHaveCount(0);
  });
  }
});
