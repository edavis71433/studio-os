import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 397: a first agreement went out beside an older $50 deposit that didn't match its price, and nobody was told.
// Every Send asks now. What the server works out is tests/presence/agreement_covers_373_test.mjs. Made-up names.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc', DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', CID = 'ffffffff-6666-4666-8666-ffffffffffff', CON = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee', PROP = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const row = { id: DEAL, title: 'Website refresh', stage: 'contract', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const ivy = { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' };
const old = { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', title: 'Deposit', amount_cents: 5000, purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example/1', due_date: '2099-12-01', created_at: '2026-11-01T12:00:00Z' };
const con = { id: CON, title: 'Service agreement', body: 'The fee is $600. A deposit of $300 is due on signing.', status: 'draft', version: 1, terms_snapshot: {}, created_at: '2026-11-20T12:00:00Z' };
const prop = (status: string) => ({ id: PROP, title: 'Website refresh', status, version: 1, total_cents: 60000, subtotal_cents: 60000, line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], decided_at: status === 'accepted' ? '2026-11-19T17:00:00Z' : null, created_at: '2026-11-18T12:00:00Z', expires_at: '2099-01-01T00:00:00Z' });
const api = (status: string) => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: ivy.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, billing: true, delivery: false, client: true }, related_deals: [], timeline: [], stage_info: null } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: ivy, proposals: [prop(status)], contracts: [con], events: [], timeline: [], invoices: [old], estimates: [], recurring: [], last_contacted_at: null, deposit_next: { contract_id: CON, corrected: false, mint: false, open: { id: old.id, amount_cents: 5000 }, new_cents: 30000, fresh_after_void: true }, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...ivy, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: ivy, custom_fields: [], deals: [] } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
});
const RECORD = `/crm.html?client=${CLIENT}&tab=billing`, PIPE = `/pipeline.html?deal=${DEAL}&dtab=billing`;
const DOORS = [
  { name: 'the record, Send for signature', url: RECORD, button: `.rrow [data-send-con="${CON}"]`, prop: 'accepted', path: `/sales/contracts/${CON}/send` },
  { name: 'the record, both in one link', url: RECORD, button: '#sendBothBtn', prop: 'draft', path: `/sales/deals/${DEAL}/send` },
  { name: 'the deal', url: PIPE, button: `[data-send-contract="${CON}"]`, prop: 'accepted', path: `/sales/contracts/${CON}/send` },
];
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-01T20:00:00Z'); });
for (const d of DOORS) {
  test(`${d.name}: says the open $50 goes with an agreement that makes it $300, and Not now sends nothing`, async ({ page }) => {
    await installApp(page, { api: api(d.prop) });
    const sent: string[] = [];
    await page.route(`**/functions/v1/presence${d.path}`, (r) => { sent.push(d.path); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: CON }, url: 'https://sign.example/1', emailed: true, deposit: { minted: false } }) }); });
    await page.goto(d.url);
    const press = () => page.locator(d.button).filter({ visible: true }).first().click();
    const ask = page.getByRole('dialog').filter({ hasText: 'The deposit request already open' });
    await press();
    await expect(ask).toContainText(/\$50(\.00)?, goes with it as it is\. This agreement’s price makes it \$300(\.00)?\./);
    await ask.getByRole('button', { name: 'Not now' }).click();
    await expect(ask).toHaveCount(0);
    expect(sent).toEqual([]);
    await press();
    await ask.getByRole('button', { name: 'Send it as it is' }).click();
    const who = page.getByRole('dialog').filter({ hasText: 'ivy@juniper.example' });
    await expect(who).toBeVisible();   // then who it goes to, as before
    await who.getByRole('button', { name: /^Send/ }).click();
    await expect.poll(() => sent.length).toBe(1);
  });
}
