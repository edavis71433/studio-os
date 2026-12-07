import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales round five (Dec 7), the page halves. The server halves are in tests/presence:
//   321  Withdraw on a sent proposal (withdraw_proposal_321_test.mjs); its link says it is closed
//   320  the link names its proposal (linked_proposal_320_test.mjs): the page draws what the server picks
//   315  the agreement's title with no name for the work; Invoices' receipt tick box (the toast is in
//        documents-nov23.spec, the deal's tick box in invoice-payments.spec, Not now in estimates-recurring.spec)
// Every name, address and amount is made up. The clock is pinned.

const DEAL = '22222222-2222-4222-8222-222222222222';
const PROP = '66666666-6666-4666-8666-666666666666';
const at = (d: number) => daysFrom(PINNED_NOW, d);
const LINES = [{ label: 'Set-up, test', qty: 1, unit_cents: 100 }];

function dealApi(proposals: unknown[]) {
  return {
    '/sales/deals': { data: [{ id: DEAL, title: 'Tester Co website', stage: 'proposal', source: 'manual', expected_value_cents: 0, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: at(-1), next_step: null, next_step_at: null }] },
    [`/sales/deals/${DEAL}`]: { data: {
      deal: { id: DEAL, title: 'Tester Co website', stage: 'proposal', expected_value_cents: 0, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null, lost_reason: '' },
      contact: { id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Tester Co', notes: '' },
      proposals, contracts: [], events: [], invoices: [], last_contacted_at: null, timeline: [], estimates: [], recurring: [],
    } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [{ id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Tester Co', updated_at: at(-1) }] },
    '/sales/templates': { data: [] },
    '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Brightline Studio' } },
  };
}
const sent = { id: PROP, title: 'Website care, test', line_items: LINES, subtotal_cents: 100, total_cents: 100, status: 'sent', version: 1, sent_at: at(-4), expires_at: at(26), first_viewed_at: null };
async function recordWithdraws(page: Page) {
  const writes: string[] = [];
  await page.route((u) => /\/functions\/v1\/presence\/sales\/proposals\/[0-9a-f-]{36}\/withdraw$/.test(u.pathname), async (route) => {
    writes.push(new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: PROP, status: 'withdrawn' } }) });
  });
  return writes;
}
const billing = (page: Page) => page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
const PATIENT = { timeout: 20_000 };

test.describe('321: Withdraw a sent proposal', () => {
  test('the deal offers Withdraw beside Copy link, asks first, then takes it back', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([sent]) });
    const writes = await recordWithdraws(page);
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return true; });
    await billing(page);
    const wd = page.getByRole('button', { name: 'Withdraw', exact: true });
    await expect(wd).toBeVisible(PATIENT);
    await expect(page.getByRole('button', { name: 'Copy link', exact: true })).toBeVisible();
    await wd.click();
    await expect.poll(() => writes, PATIENT).toEqual([`/sales/proposals/${PROP}/withdraw`]);
    expect(asked[0]).toContain('Withdraw this proposal? Its link will tell Sam Lee it’s closed, and it can’t be accepted.');
  });

  test('saying no takes nothing back; an answered proposal has no Withdraw', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([sent, { ...sent, id: '77777777-7777-4777-8777-777777777777', title: 'A new website', status: 'accepted', decided_at: at(-10) }]) });
    const writes = await recordWithdraws(page);
    let n = 0;
    await onAsk(page, () => { n++; return false; });
    await billing(page);
    const wd = page.getByRole('button', { name: 'Withdraw', exact: true });
    await expect(wd).toHaveCount(1, PATIENT);   // the sent one only
    await wd.click();
    await expect.poll(() => n, PATIENT).toBe(1);
    expect(writes).toEqual([]);
  });

  test('a withdrawn one reads Withdrawn, with the day, and offers Revise', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([{ ...sent, status: 'withdrawn', withdrawn_at: at(-1), withdrawn_why: 'studio' }]) });
    await billing(page);
    const row = page.locator('.row2').filter({ hasText: 'Website care, test' }).first();
    await expect(row).toContainText('Withdrawn', PATIENT);
    await expect(row.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
    await expect(row.getByRole('button', { name: /Revise/ })).toBeVisible();
  });

  test('its link tells the client it is closed, and whom to ask', async ({ page }) => {
    await pinClock(page);
    await page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
      kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: DEAL },
      proposal: { ...sent, status: 'withdrawn', withdrawn_at: at(-1), expired: false, schedule: null, studio_email: 'hello@brightline.example' },
      proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
      ask: { email: 's***@example.org', needs_email: false }, client: { name: 'Sam Lee', business: 'Tester Co' },
    } }) }));
    await page.goto('/sign.html?t=Zmxvdw.abc123');
    await expect(page.locator('#main')).toContainText('This proposal is closed. Contact Brightline Studio at hello@brightline.example if you have questions.', PATIENT);
    await expect(page.locator('#main a[href="mailto:hello@brightline.example"]')).toBeVisible();
    await expect(page.locator('#accept')).toHaveCount(0);
  });
});

test.describe('315: small words and drawing', () => {
  const serveFlow = (page: Page, contract: Record<string, unknown>, proposal: Record<string, unknown>) => page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
    kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: DEAL }, proposal, proposal_pending: false, contract, contract_pending: false, contract_withdrawn: false, deposit: null,
    studio_signer: null, ask: { email: 's***@example.org', needs_email: false }, client: { name: 'Sam Lee', business: 'Tester Co' },
  } }) }));
  const plain = { id: PROP, title: 'Proposal', line_items: LINES, subtotal_cents: 100, currency: 'usd', terms: '', status: 'accepted', version: 1, sent_at: at(-4), decided_at: at(-3), expires_at: at(26), expired: false, schedule: null };
  const agreement = { id: 'k-315', title: 'Service agreement', body: 'We build the site.', content_hash: 'h315', status: 'sent', signed_at: null, signer_name: null };

  test('the agreement with no name for the work reads "Your agreement from …", signed or not', async ({ page }) => {
    await pinClock(page);
    await serveFlow(page, agreement, plain);
    await page.goto('/sign.html?t=Zmxvdw.abc315');
    await expect(page.locator('h1')).toHaveText('Your agreement from Brightline Studio', PATIENT);
    await page.unroute('**/functions/v1/presence/**');
    await serveFlow(page, { ...agreement, status: 'signed', signed_at: at(-1), signer_name: 'Sam Lee', signer_email: 'sam@example.org', countersigned_name: '', countersigned_title: '', countersigned_at: null }, plain);
    await page.goto('/sign.html?t=Zmxvdw.abc315');
    await expect(page.locator('h1')).toHaveText('Your agreement from Brightline Studio', PATIENT);
    await expect(page.locator('h1')).not.toContainText('proposal');
  });

  test('Invoices: the receipt tick boxes in its dialogs are tick-box sized', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/sales/receivables': { data: { items: [], total_cents: 0 } } } as never });
    await page.goto('/invoices.html');
    const sizes = await page.evaluate(() => ['payRcpt', 'editResend'].map((id) => { const el = document.getElementById(id); const cs = el ? getComputedStyle(el) : null; return cs ? [cs.width, cs.height] : null; }));
    expect(sizes).toEqual([['18px', '18px'], ['18px', '18px']]);
  });
});
