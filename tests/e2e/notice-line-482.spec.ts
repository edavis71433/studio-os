import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Sales item 482 (seen live Dec 26 2026): Home cut a line at 90 letters, in the middle of a word and just before the reason,
// headed it with its own words where every other row has the customer's name, and its Open went to the whole Pipeline. The
// rows are as the server writes them now (tests/presence/plan_notice_482_test.mjs drives that half). Names are made up.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const DEAL = '48200000-0000-4000-8000-000000000001', NOTE = 'notice:48200000-0000-4000-8000-000000000002', AT = '2026-12-22T18:00:00Z';
const WHY = 'The agreement is signed, but the payment plan’s later parts weren’t made as invoices, because the deposit on the deal isn’t the plan’s first part (it was changed, or part of it was paid before the signature)';
const ROWS = [
  { key: NOTE, kind: 'notice', site_id: null, client_id: null, name: 'Pine Street Books', what: 'the later parts weren’t made: Pine Street Books website', when: WHY, verb: 'Open', href: `/pipeline.html?deal=${DEAL}&dtab=billing` },
  { key: 'unsent:inv-1', kind: 'unsent', site_id: null, client_id: null, name: 'Harbor Bakery', what: 'send your invoice: $1,200, Website, second half, written but not sent yet', when: 'Written Dec 18', verb: 'Send', href: '/pipeline.html' },
];
const LINES = ['Retainer canceled before they approved it', 'Retainer changes to $180 a month from Feb 1, 2027', 'Retainer set up: $150 a month. Its link was emailed to them'];
const API: Record<string, unknown> = {
  '/agency/needs-you': { data: { rows: ROWS, more: 0, rest: [], total: 2, empty_line: '', partial: false, own_site: true, snooze_ready: true, next_by_site: {}, next_by_client: {}, snoozed: [], update_notices: [], news: [] } },
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } }, '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] }, '/sales/setup': { data: { hidden: true, shows: false } },
  '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], client_messages: [], enquiries: [], notices: [] } }, '/sales/my-tasks': { data: { items: [], total: 0, now: 0 } },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: 0, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/deals': { data: [{ id: DEAL, title: 'Pine Street Books website', stage: 'won', source: 'manual', expected_value_cents: 300000, contact_id: 'ct-1', converted_client_id: null, updated_at: AT }] },
  [`/sales/deals/${DEAL}`]: { data: { deal: { id: DEAL, title: 'Pine Street Books website', stage: 'won', expected_value_cents: 300000, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null }, contact: { id: 'ct-1', name: 'Rosa Vidal', email: 'rosa@pine.example', phone: '', company: 'Pine Street Books', notes: '' },
    proposals: [], contracts: [], events: [], invoices: [], last_contacted_at: null, timeline: LINES.map((text, i) => ({ id: 'ev-' + i, kind: 'recurring_invoice', icon: '', text, at: AT, actor: 'owner@example.com' })) } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Bright Studio' } },
};
async function home(page: Page) { await pinClock(page, '2026-12-22T20:00:00Z'); await installApp(page, { api: API }); await page.goto('/agency.html'); await expect(page.locator(`[data-need="${NOTE}"]`)).toBeVisible(); }
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('482: the customer’s name, the whole reason, and Open at that deal’s Billing @touch', async ({ page }) => {
  await home(page);
  const row = page.locator(`[data-need="${NOTE}"]`), line = row.locator('.what');
  await expect(row.locator('b')).toHaveText('Pine Street Books');
  await expect(line).toHaveText(`The later parts weren’t made: Pine Street Books website · ${WHY}`);
  // read to its last word, on a phone too: nothing of it is held back under the row's edge
  expect(await line.evaluate((el) => el.scrollHeight - el.clientHeight), 'letters hidden under the line’s own edge').toBeLessThanOrEqual(1);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  if (test.info().project.use.hasTouch) expect(say(await smallTargets(page, `[data-need="${NOTE}"]`))).toBe('');
  await row.getByRole('link', { name: 'Open' }).click();
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  await expect(page.getByRole('tab', { name: 'Billing' })).toHaveAttribute('aria-selected', 'true');
});

test('482: one at a time, the reason stands under the name @touch', async ({ page }) => {
  await home(page);
  await page.getByRole('button', { name: /Go through them/ }).click();
  const card = page.locator('#focusDlg .fcard');
  await expect(card.locator('.fwho')).toContainText('Pine Street Books');
  await expect(card.locator('.fwho')).toContainText('paid before the signature)');
  await expect(card.locator('.fwhat')).toHaveText('The later parts weren’t made: Pine Street Books website.');
  expect(await page.locator('#focusDlg').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

test('482: the retainer’s own lines stand in the deal’s Activity', async ({ page }) => {
  await pinClock(page, '2026-12-22T20:00:00Z');
  await installApp(page, { api: API });
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=activity`);
  for (const words of LINES) await expect(page.locator('#dealTl')).toContainText(words);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});
