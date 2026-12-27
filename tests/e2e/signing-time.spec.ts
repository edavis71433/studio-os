import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// One signature, one time, for every reader: the studio's own, with its zone named. The words are the server's
// (tests/presence/signing_time_test.mjs); here, that each page prints them as they are, wherever it is read.
const DEAL = 'dddddddd-5170-4111-8111-dddddddddddd', CID = 'cccccccc-5170-4111-8111-cccccccccccc';
const SIGNED = (over: Record<string, unknown> = {}) => ({
  id: 'k-1', title: 'Service agreement', body: 'We build the site.', content_hash: 'ab'.repeat(32), status: 'signed', version: 1, terms_snapshot: null,
  signer_name: 'Sam Lee', signer_email: 'sam@example.com', countersigned_name: 'Alex Rivera', countersigned_title: 'Owner', created_at: '2026-12-20T10:00:00Z', ...over });
const MOMENTS = [
  { name: 'just after 4 PM Pacific', at: '2026-12-22T00:12:00Z', words: 'Dec 21, 2026, 4:12 PM Pacific time', on: '2026-12-21', day: 'Dec 21, 2026' },
  { name: 'just before midnight Pacific', at: '2026-12-22T07:58:00Z', words: 'Dec 21, 2026, 11:58 PM Pacific time', on: '2026-12-21', day: 'Dec 21, 2026' },
  { name: 'the night the clocks go back', at: '2026-11-01T09:30:00Z', words: 'Nov 1, 2026, 1:30 AM Pacific Standard time', on: '2026-11-01', day: 'Nov 1, 2026' },
  { name: 'the night they go forward', at: '2026-03-08T10:00:00Z', words: 'Mar 8, 2026, 3:00 AM Pacific time', on: '2026-03-08', day: 'Mar 8, 2026' },
];
const facts = (m: (typeof MOMENTS)[number]) => ({ signed_at: m.at, countersigned_at: m.at, signed_words: m.words, countersigned_words: m.words, signed_on: m.on });
/** The client's own page, answered as the server would: `view` for the link, `sign` for the press. */
async function serve(page: Page, view: unknown, sign?: unknown) {
  await page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(route.request().method() === 'POST' ? sign : view) }));
}
const flow = (contract: unknown) => ({ data: { kind: 'flow', brand: { name: 'Bright Studio', accent: '#5b3fa0' }, deal: { id: DEAL }, proposal: null, proposal_pending: false, contract, contract_pending: false, deposit: null } });
const record = (contract: unknown) => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: null, customer_site_id: null, project_id: null }, header: { name: 'Corner Café', person: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'lead' }, highlights: {}, sections: { overview: false, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'deal', value: DEAL } } },
  [`/sales/deals/${DEAL}`]: { data: { deal: { id: DEAL, title: 'Corner Café', stage: 'won', expected_value_cents: 0, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, notes: '', retainer: null }, contact: { id: CID, name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' }, proposals: [], contracts: [contract], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, studio_tz: 'America/Los_Angeles', tax_rate: null } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/services': { data: [] }, '/sales/templates': { data: [] }, '/identity': { data: { business_name: 'Bright Studio' } } });

for (const [where, timezoneId] of [['New York', 'America/New_York'], ['London', 'Europe/London']] as const) {
  test.describe(`read in ${where}`, () => {
    test.use({ timezoneId });
    test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-22T18:00:00Z', { ticking: true }); });

    for (const m of MOMENTS) test(`the client’s page, signed ${m.name}: both signatures and the certificate`, async ({ page }) => {
      await serve(page, flow(SIGNED(facts(m))));
      await page.goto('/sign.html?t=abc.def');
      await expect(page.getByRole('heading', { name: `Signed by both of you on ${m.day}` })).toBeVisible();
      await expect(page.locator('.sigcard .sig').nth(0)).toContainText(`Sam Lee · ${m.words}`);
      await expect(page.locator('.sigcard .sig').nth(1)).toContainText(`· ${m.words}`);
      await expect(page.locator('details#step-sign summary')).toContainText(`signed ${m.day}`);
      await page.locator('details#step-sign summary').click();
      await expect(page.locator('details#step-sign .cert')).toContainText(`Signed at${m.words}`);
    });

    test('signing on the agreement’s own link shows the server’s time, not this computer’s', async ({ page }) => {
      const m = MOMENTS[0];
      const open = { ...SIGNED(), status: 'sent', signed_at: null, signer_name: null, signer_email: null, countersigned_name: null };
      await serve(page, { data: { kind: 'contract', brand: { name: 'Bright Studio', accent: '#5b3fa0' }, ...open, studio_signer: { name: 'Alex Rivera', title: 'Owner', business: 'Bright Studio' }, client: { name: 'Sam Lee', business: 'Corner Café' } } }, { data: { status: 'signed', ...facts(m), pay_url: null, copy_emailed: true } });
      await page.goto('/sign.html?t=abc.def');
      await page.locator('#nm').fill('Sam Lee'); await page.locator('#em').fill('sam@example.com'); await page.locator('#sign').click();
      await expect(page.locator('.sigcard .sig').nth(0)).toContainText(m.words);
      await expect(page.locator('.sigcard .sig').nth(1)).toContainText(m.words);
      await expect(page.getByRole('heading', { name: `Signed by both of you on ${m.day}` })).toBeVisible();
    });

    test('the deal, on Pipeline and on the customer’s record', async ({ page }) => {
      const m = MOMENTS[1];
      await installApp(page, { api: record(SIGNED({ ...facts(m), body: 'This is a 12-month term beginning at signing.' })) as never });
      await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
      await expect(page.getByText(`signed by Sam Lee and by Alex Rivera for you on ${m.words}`)).toBeVisible();
      await expect(page.locator('#con-term-k-1')).toHaveValue('2027-12-21');   // a year from the day it was signed at the studio, not from this computer's
      await page.goto(`/crm.html?deal=${DEAL}&tab=billing`);
      await expect(page.getByText(`Signed by Sam Lee on ${m.words}`)).toBeVisible();
    });

    test('the Documents page’s day is the studio’s too', async ({ page }) => {
      const m = MOMENTS[1], id = 'aaaaaaaa-5170-4111-8111-aaaaaaaaaaaa';
      await installApp(page, { api: { '/sales/documents': { data: { today: '2026-12-22', partial: false, items: [{ kind: 'contract', id, deal_id: DEAL, deal_title: 'Bakery site', deal_gone: false, title: 'Service agreement', version: 1, business: 'Corner Café', person: 'Sam Lee', amount_cents: 480000, state: 'signed', replaced_by: null, sent_at: '2026-12-20T10:00:00Z', opened_at: null, expires_at: null, decided_at: m.at, signed_on: m.on, created_at: '2026-12-20T10:00:00Z', reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: false, view_url: null }] } } } as never });
      await page.goto('/documents.html');
      await expect(page.locator(`[data-doc="${id}"]`).filter({ visible: true })).toContainText(/Signed\s*Dec 21/);
    });
  });
}
test('an answer from before the release says no time: the day alone, never a time without its zone', async ({ page }) => {
  await serve(page, flow(SIGNED({ signed_at: '2026-12-21T20:00:00Z', countersigned_at: '2026-12-21T20:00:00Z' })));
  await page.goto('/sign.html?t=abc.def');
  await expect(page.locator('.sigcard .sig').nth(0)).toContainText('Sam Lee · Dec 21, 2026');
  await expect(page.locator('.sigcard')).not.toContainText(/\d:\d\d/);
});
