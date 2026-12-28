import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Sales item 467 (seen live Dec 27 2026): a leaving list whose website step was left until after the last day could
// never be finished: "Keep it up until" that day, pressed a day late, answered "Pick a day from today on." The step asks
// what becomes of the website then, and each answer finishes it. The server's half is driven in
// tests/presence/customer_ending_262_test.mjs. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const CID = 'cccccccc-0467-4467-8467-cccccccccccc';
type Row = Record<string, unknown>;
const ASK: Row = { key: 'site', title: 'Website up until their last day', done: false, none: false, words: 'Their website is still up. Move it to the Trash, keep it up until a later day, or leave it as it is.', buttons: [
  { how: 'trash', label: 'Move it to the Trash', confirm: 'It goes offline now: visitors see a short “temporarily offline” page, and its owner is emailed. You can restore it from the Trash on Sites for 90 days. After that it’s deleted for good.' },
  { how: 'keep', label: 'Keep it up until then', day: true }, { how: 'leave', label: 'Leave it as it is' },
] };
const LIST = (step: Row, extra: Row = {}) => ({ data: { ending: { last_day: '2026-12-19', last_day_words: 'Saturday, December 19', portal_until: '2027-01-18', started_at: '2026-12-01T18:00:00Z', started_by: 'owner@example.com' }, status: step.done ? { key: 'past', words: 'Past client' } : { key: 'ended', words: 'Ended Dec 19' }, steps: [step], left: step.done ? 0 : 1, today: '2026-12-22', ...extra } });

async function record(page: Page, answer: (b: Row) => { status?: number; body: unknown }) {
  await pinClock(page, '2026-12-22T18:00:00Z');
  const sent: Row[] = []; let trashed = false;
  await installApp(page, { api: {
    '/crm/record': { data: {
      identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null },
      header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'customer' },
      highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
    } },
    '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } },
  } as never });
  const json = (b: unknown, s = 200) => ({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  await page.route(new RegExp(`/functions/v1/presence/sales/customers/${CID}/ending(\\?|$)`), (r) => r.fulfill(json(LIST(ASK))));
  await page.route(`**/functions/v1/presence/sales/customers/${CID}/ending/site`, (r) => { const b = r.request().postDataJSON() as Row; sent.push(b); if (b.how === 'trash') trashed = true; const a = answer(b); return r.fulfill(json(a.body, a.status)); });
  await page.route(new RegExp(`/functions/v1/presence/sales/customers/${CID}(\\?|$)`), (r) => r.fulfill(json({ data: {
    client_id: CID, business_name: 'Harbor Bakery', person: { name: 'Ivy Moss', email: 'ivy@harbor.example', company: '' }, people: [], open_deals: [], next_job: null,
    website: { state: 'ours', site_id: 'eeeeeeee-0467-4467-8467-eeeeeeeeeeee', address: 'https://harborbakery.example', live: !trashed, state_words: 'Live', last_published_at: '2026-11-01T18:00:00Z', in_trash: trashed },
    portal: { state: 'joined', email: 'ivy@harbor.example', gets_email: true, invited_at: '2026-11-02T18:00:00Z', seen_at: '2026-12-01T18:00:00Z' }, offers: { create_website: false, move_here: false, invite: false, invite_again: false, delete: true, can_manage_sites: true },
  } })));
  await page.goto(`/crm.html?client_id=${CID}`);
  await expect(page.locator('#custsteps .cs-row')).toBeVisible();
  await expect(page.locator('#ending [data-step="site"]')).toContainText('Their website is still up.');
  return sent;
}
const step = (page: Page) => page.locator('#ending [data-step="site"]');
const toast = (page: Page) => page.locator('.dds-toast').last();

test('467: kept up until a later day, picked there; an empty day is said on the step @touch', async ({ page }) => {
  const sent = await record(page, (b) => b.until
    ? { body: LIST({ ...ASK, done: true, words: 'It stays up until Jan 15. Sites says so, and tells you when their domain moves to its new host.', buttons: [] }, { said: 'Their website stays up until Jan 15.' }) }
    : { status: 422, body: { error: 'validation', message: 'Pick the last day their website stays up here.' } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const small = (await smallTargets(page)).filter((t) => /Trash|Keep it up|Leave it/.test(JSON.stringify(t)));
  expect(small, say(small)).toEqual([]);
  const axe = await new AxeBuilder({ page }).include('#ending').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await step(page).getByRole('button', { name: 'Keep it up until then' }).click();
  await expect(step(page).locator('.end-err')).toHaveText('Pick the last day their website stays up here.');
  await step(page).getByLabel('Keep it up until', { exact: true }).fill('2027-01-15');
  await step(page).getByRole('button', { name: 'Keep it up until then' }).click();
  await expect(step(page)).toContainText('It stays up until Jan 15.');
  await expect(page.locator('#endChip')).toHaveText('Past client');
  expect(sent).toEqual([{ how: 'keep', today: '2026-12-22', until: '' }, { how: 'keep', today: '2026-12-22', until: '2027-01-15' }]);
});

test('467: moving it to the Trash asks first, and their website’s card says where it went', async ({ page }) => {
  const sent = await record(page, () => ({ body: LIST({ ...ASK, done: true, none: true, words: 'Their website is already in the Trash.', buttons: [] }, { said: 'Their website is in the Trash and offline. Restore it from Sites within 90 days.' }) }));
  await step(page).getByRole('button', { name: 'Move it to the Trash' }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('It goes offline now');
  await ask.getByRole('button', { name: 'Not now' }).click();
  expect(sent).toEqual([]);
  await step(page).getByRole('button', { name: 'Move it to the Trash' }).click();
  await ask.getByRole('button', { name: 'Move it to the Trash' }).click();
  await expect(toast(page)).toContainText('Their website is in the Trash and offline.');
  await expect(page.locator('#custsteps').getByRole('heading', { name: 'In the Trash' })).toBeVisible();
  expect(sent).toEqual([{ how: 'trash', today: '2026-12-22' }]);
});

test('467: left as it is, in one press', async ({ page }) => {
  const sent = await record(page, () => ({ body: LIST({ ...ASK, done: true, words: 'You left it up as it is.', buttons: [] }, { said: 'Noted: their website stays as it is.' }) }));
  await step(page).getByRole('button', { name: 'Leave it as it is' }).click();
  await expect(step(page)).toContainText('You left it up as it is.');
  expect(sent).toEqual([{ how: 'leave', today: '2026-12-22' }]);
});
