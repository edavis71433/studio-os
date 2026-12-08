import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 234, part two (Nov 29 2026 review, file 04): accepting a proposal sets the deal's value
// whatever it was, and the deal's history keeps the old one (the server half is
// tests/presence/sales_price_flow_test.mjs). The warning before an agreement goes out said "the deal's
// value will follow once they accept", true then only for a blank value. It now says what happens
// while the proposal is out, and promises nothing once they have accepted. Every name and amount is
// made up.

const DEAL = '23423423-4234-4234-8234-234234234234';
const CONTACT = { id: 'ct-234', name: 'Robin Hale', email: 'robin@example.com', phone: '', company: 'Harbor Yoga', notes: '' };
const STAGES = { data: {
  labels: { lead: 'New lead', qualified: 'Qualified', proposal: 'Proposal sent', contract: 'Agreement out', won: 'Won', lost: 'Not a fit' }, custom: {},
  chances: { lead: 10, qualified: 25, proposal: 50, contract: 75, won: 100, lost: 0 },
} };
// a deal typed at $3,000, and a proposal for $3,450
const proposal = (status: 'sent' | 'accepted') => ({
  id: 'p-234', deal_id: DEAL, title: 'Proposal', status, version: 1, line_items: [{ label: 'Website rebuild', qty: 1, unit_cents: 345000 }],
  created_at: '2026-11-20T10:00:00.000Z', sent_at: '2026-11-20T10:00:00.000Z', decided_at: status === 'accepted' ? '2026-11-22T10:00:00.000Z' : null,
});
const AGREEMENT = { id: 'k-234', title: 'Service agreement', status: 'draft', version: 1, body: 'The project fee is $3,450, paid when this agreement is signed.', created_at: '2026-11-22T11:00:00.000Z' };
const api = (status: 'sent' | 'accepted') => ({
  '/sales/deals': { data: [{ id: DEAL, title: 'Studio site', stage: 'contract', expected_value_cents: 300000, contact_id: CONTACT.id, updated_at: '2026-11-22T11:00:00.000Z', agreement_signed: false }] },
  [`/sales/deals/${DEAL}`]: { data: {
    deal: { id: DEAL, title: 'Studio site', stage: 'contract', expected_value_cents: 300000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: CONTACT.id, converted_client_id: null, retainer: null },
    contact: CONTACT, proposals: [proposal(status)], contracts: [AGREEMENT], events: [], timeline: [], invoices: [], last_contacted_at: null,
  } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  '/sales/stages': STAGES,
  '/sales/contacts': { data: [CONTACT] },
  '/sales/templates': { data: [] },
  '/sales/services': { data: [] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/identity': { data: { business_name: 'Test Studio' } },
});

/** Records every write the page sends and refuses it: this test plans none. */
async function writes(page: Page) {
  const seen: string[] = [];
  await page.route('**/functions/v1/presence/**', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    seen.push(`${req.method()} ${new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '')}`);
    return route.fulfill({ status: 599, contentType: 'application/json', body: JSON.stringify({ error: 'unplanned_write' }) });
  });
  return seen;
}

async function askedOnSend(page: Page, status: 'sent' | 'accepted') {
  await pinClock(page);   // the fixtures hold calendar dates
  await installApp(page, { api: api(status) });
  const seen = await writes(page);
  let asked = '';
  await onAsk(page, (q) => { asked = q; return false; });
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  // the next step and the agreement's own row both offer Send; one handler runs the same checks for both
  await page.locator('[data-send-contract="k-234"]').first().click();
  await expect(page.locator('.dds-toast')).toContainText('Not sent — make the deal’s value and the proposal agree first.');
  expect(seen).toEqual([]);
  return asked;
}

test.describe('The deal’s value follows the accepted proposal (sales item 234)', () => {
  test('while the proposal is out, the warning says the value becomes its total when they accept, and the history keeps the old one', async ({ page }) => {
    const asked = await askedOnSend(page, 'sent');
    expect(asked).toContain('The deal’s value in Details says $3,000.');
    expect(asked).toContain('When they accept, the deal’s value becomes $3,450, and its history keeps the old one.');
  });

  test('once they have accepted it, the warning says so and promises nothing about the value', async ({ page }) => {
    const asked = await askedOnSend(page, 'accepted');
    expect(asked).toContain('They accepted the proposal at $3,450. If that is right, send it as it is.');
    expect(asked).not.toContain('When they accept');
    expect(asked).not.toContain('will follow');
  });
});
