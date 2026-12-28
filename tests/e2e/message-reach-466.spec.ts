import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Sales item 466 (seen live Dec 27 2026): a message written on a customer's record said "Sent." when nobody could get
// it: they were never invited to their portal, and no email goes to them. The record says so beside the box and after
// Send, with Invite to their portal there, as the project's own page did. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const CID = 'cccccccc-0466-4466-8466-cccccccccccc', PID = 'aaaaaaaa-0466-4466-8466-aaaaaaaaaaaa';
const CANT = 'They can’t see it until they’re invited to their portal.';
type Portal = { state: string; email: string; gets_email?: boolean; invited_at?: string | null };
const profile = (portal: Portal) => ({ data: {
  client_id: CID, business_name: 'Harbor Bakery', person: { name: 'Ivy Moss', email: portal.email, company: 'Harbor Bakery' }, people: [], open_deals: [],
  website: { state: 'none', site_id: null, address: null, live: false, last_published_at: null, in_trash: false },
  portal: { invited_at: null, seen_at: null, ...portal },
  offers: { create_website: true, move_here: false, invite: portal.state === 'none', invite_again: portal.state === 'waiting', delete: true, can_manage_sites: true },
} });
const NOBODY: Portal = { state: 'none', email: '', gets_email: false };

async function record(page: Page, o: { portal: Portal; reached?: string; overview?: boolean }) {
  await pinClock(page, '2026-12-22T18:00:00Z');
  const sent: unknown[] = [];
  let portal = o.portal;
  await installApp(page, { api: {
    '/crm/record': { data: {
      identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: PID },
      header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: '', phone: '', status: 'customer' },
      highlights: {}, sections: { overview: o.overview === true, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
    } },
    '/crm/activity': { data: { items: [], upcoming: [], project_id: PID, deal_id: null, reply_to: `/projects/${PID}/messages`, reply_support_to: null } },
    '/sales/stages': { data: { chances: {} } }, [`/sales/customers/${CID}/ending`]: { data: { ending: null, steps: [], status: { key: 'customer', words: 'Customer' } } },
    [`POST /sales/customers/${CID}/invite`]: () => { portal = { state: 'waiting', email: 'ivy@harbor.example', gets_email: true, invited_at: '2026-12-22T18:00:00Z' }; return { data: { invited: true, email: 'ivy@harbor.example' } }; },
    [`POST /projects/${PID}/messages`]: (b: unknown) => { sent.push(b); return { data: { id: 'm1' }, ...(o.reached === undefined ? {} : { reached: o.reached }) }; },
    'POST /crm/notes': (b: unknown) => { sent.push(b); return { data: { ok: true, message: 'Shared with the client.' } }; },
  } as never });
  await page.route(`**/functions/v1/presence/sales/customers/${CID}`, (r) => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(profile(portal)) }) : r.fallback());
  await page.goto(`/crm.html?client_id=${CID}`);
  await expect(page.locator('#custsteps .cs-row')).toBeVisible();
  await page.getByRole('tab', { name: 'Message' }).click();
  await expect(page.locator('#msgBody')).toBeVisible();
  return sent;
}
const toast = (page: Page) => page.locator('.dds-toast').last();
const send = async (page: Page, words: string) => { await page.locator('#msgBody').fill(words); await page.locator('#msgForm').getByRole('button', { name: 'Send', exact: true }).click(); };

test('466: a message nobody can get says so before and after Send, with Invite to their portal beside it @touch', async ({ page }) => {
  const sent = await record(page, { portal: NOBODY, reached: 'nobody' });
  await expect(page.locator('#msgNote')).toContainText(CANT);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const small = (await smallTargets(page)).filter((t) => /Invite to their portal/.test(JSON.stringify(t)));
  if (test.info().project.use.hasTouch) expect(small, say(small)).toEqual([]);   // a finger's size, where there are fingers
  const axe = await new AxeBuilder({ page }).include('#acard').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await send(page, 'The new photos are in.');
  await expect(toast(page)).toHaveText(new RegExp('^✓?Saved for them\\. ' + CANT.replace(/\./g, '\\.')));
  expect(sent).toEqual([{ body: 'The new photos are in.', audience: 'client' }]);
  // the invite opens on their card, ready to type into, and once it has gone the words by the box go
  await page.locator('#msgInvite').click();
  await expect(page.getByLabel('Their email')).toBeFocused();
  await page.getByLabel('Their email').fill('ivy@harbor.example');
  await page.getByRole('button', { name: 'Send the invite' }).click();
  await expect(page.locator('#custsteps').getByRole('heading', { name: /^Invited / })).toBeVisible();
  await expect(page.locator('#msgNote')).toBeEmpty();
});

test('466: an address on their contact alone gets no email, so the words are the same', async ({ page }) => {
  await record(page, { portal: { state: 'none', email: 'ivy@harbor.example', gets_email: false }, reached: 'nobody' });
  await expect(page.locator('#msgNote')).toContainText(CANT);
});

test('466: someone in their portal: nothing beside the box, and the toast says whether an email went', async ({ page }) => {
  await record(page, { portal: { state: 'joined', email: 'ivy@harbor.example', gets_email: true }, reached: 'email' });
  await expect(page.locator('#msgNote')).toBeEmpty();
  await send(page, 'The new photos are in.');
  await expect(toast(page)).toContainText('Sent, and an email went to them.');
});

test('466: a server that says nothing about it is "Sent.", as before', async ({ page }) => {
  await record(page, { portal: { state: 'joined', email: 'ivy@harbor.example' } });
  await expect(page.locator('#msgNote')).toBeEmpty();
  await send(page, 'The new photos are in.');
  await expect(toast(page)).toContainText('Sent.');
});

test('466: a note shared with a client who can’t see it says so too', async ({ page }) => {
  await record(page, { portal: NOBODY, overview: true });
  await page.locator('[data-ct="note"]').click();
  await expect(page.locator('#notehint')).toHaveText('Internal notes stay with your studio.');
  await page.getByRole('button', { name: 'Shared with client' }).click();
  await expect(page.locator('#notehint')).toHaveText(CANT);
  await page.locator('#noteBody').fill('We picked the blue.');
  await page.locator('#noteGo').click();
  await expect(toast(page)).toContainText('Saved for them. ' + CANT);
});
