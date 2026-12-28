import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 465 (seen live Dec 27 2026): the record of a customer who had left still asked, in the loudest card on the
// page, for a website and an invite. Once a last day is set both cards say what is true and ask for nothing, and they
// are drawn again when the list starts, moves or is called off. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const CID = 'cccccccc-0465-4465-8465-cccccccccccc';
const JOB = { key: 'website', title: 'Make their website', line: 'Start building makes it.', button: { act: 'start_building', label: 'Start building' } };
const profile = (leaving: boolean, over: Record<string, unknown> = {}) => ({ data: {
  client_id: CID, business_name: 'Harbor Bakery', person: { name: 'Ivy Moss', email: 'ivy@harbor.example', company: 'Harbor Bakery' }, people: [], open_deals: [],
  website: { state: 'none', site_id: null, address: null, live: false, last_published_at: null, in_trash: false },
  portal: { state: 'none', email: 'ivy@harbor.example', gets_email: false, invited_at: null, seen_at: null },
  offers: { create_website: !leaving, move_here: false, invite: !leaving, invite_again: false, delete: true, can_manage_sites: true },
  next_job: leaving ? null : JOB, ...over,
} });
const LIST = (day: string, words: string, status: Record<string, string>) => ({ data: { ending: { last_day: day, last_day_words: words, portal_until: null, started_at: '2026-12-20T18:00:00Z', started_by: 'owner@example.com' }, status, steps: [], left: 0, today: '2026-12-22' } });
const NONE = { data: { ending: null, status: { key: 'customer', words: 'Customer' }, steps: [], left: 0, today: '2026-12-22' } };
const LEFT = LIST('2026-12-19', 'Saturday, December 19', { key: 'past', words: 'Past client' });

async function record(page: Page, list: unknown, o: { over?: Record<string, unknown>; slow?: boolean; hold?: Promise<void> } = {}) {
  await pinClock(page, '2026-12-22T18:00:00Z');
  let now = list as { data: { ending: unknown } };
  await installApp(page, { api: {
    '/crm/record': { data: {
      identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null },
      header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'customer' },
      highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
    } },
    '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } },
  } as never });
  const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
  await page.route(new RegExp(`/functions/v1/presence/sales/customers/${CID}/ending`), async (r) => {
    const m = r.request().method();
    if (m === 'GET') await o.hold;
    if (m === 'POST') now = LIST(String(r.request().postDataJSON().last_day), 'Friday, January 15', { key: 'leaving', words: 'Leaving Jan 15' });
    if (m === 'DELETE') { now = NONE; return r.fulfill(json({ data: { status: { key: 'customer', words: 'Customer' }, notes: [] } })); }
    return r.fulfill(json(now));
  });
  await page.route(new RegExp(`/functions/v1/presence/sales/customers/${CID}(\\?|$)`), (r) => r.fulfill(json(profile(!!now.data.ending, o.over))));
  await page.goto(`/crm.html?client_id=${CID}`);
  await expect(page.locator('#custsteps .cs-row')).toBeVisible();
}
const cards = (page: Page) => page.locator('#custsteps');
const quiet = async (page: Page) => {
  await expect(cards(page).getByRole('heading')).toHaveText(['No website was made here', 'Never invited']);
  await expect(cards(page).getByRole('link')).toHaveCount(0);
  await expect(cards(page).getByRole('button')).toHaveCount(0);
  await expect(cards(page).locator('.bold')).toHaveCount(0);
};

test('465: someone who has left is asked for no website and no portal @touch', async ({ page }) => {
  await record(page, LEFT);
  await expect(page.locator('#endT')).toHaveText('Last day: Saturday, December 19');
  await quiet(page);
  // the two cards stand level side by side, and 16 apart one under the other (the second sat 24 lower)
  const box = await cards(page).locator('.cs-card').evaluateAll((l) => l.map((e) => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, bottom: b.bottom }; }));
  expect(box).toHaveLength(2);
  if (box[1].left > box[0].left) expect(box[1].top).toBeCloseTo(box[0].top, 0); else expect(box[1].top - box[0].bottom).toBeCloseTo(16, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const axe = await new AxeBuilder({ page }).include('#custsteps').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});

test('465: both cards are drawn again when the list starts, and when it is called off', async ({ page }) => {
  await record(page, NONE);
  await expect(cards(page).getByRole('heading')).toHaveText(['No website yet', 'Not invited yet']);
  await page.locator('#act-more').click();
  await page.locator('#act-end').click();
  await page.locator('#endDate').fill('2027-01-15');
  await page.locator('#endGo').click();
  await expect(page.locator('#endT')).toHaveText('Last day: Friday, January 15');
  await quiet(page);
  await page.locator('#endStay').click();
  await page.getByRole('dialog').getByRole('button', { name: 'They’re staying' }).click();
  await expect(cards(page).getByRole('heading')).toHaveText(['No website yet', 'Not invited yet']);
  await expect(cards(page).getByRole('button', { name: 'Invite to their portal' })).toBeVisible();
});

test('465: a website of theirs made here and never published is said as it is; one on its own host isn’t asked to move', async ({ page }) => {
  await record(page, LEFT, { over: { website: { state: 'ours', site_id: 'eeeeeeee-0465-4465-8465-eeeeeeeeeeee', address: null, live: false, state_words: 'Not live yet', last_published_at: null, in_trash: false } } });
  await expect(cards(page)).toContainText('Made, and never published.');
  await expect(cards(page)).not.toContainText('until it’s published');
});

test('465: someone invited who never came in can still be sent their link', async ({ page }) => {
  await record(page, LEFT, { over: { portal: { state: 'waiting', email: 'ivy@harbor.example', gets_email: true, invited_at: '2026-12-01T18:00:00Z', seen_at: null }, offers: { create_website: false, move_here: false, invite: false, invite_again: true, delete: true, can_manage_sites: true } } });
  await expect(cards(page).getByRole('button', { name: 'Send the sign-in link again' })).toBeVisible();
});

test('465: an email being typed in the invite stays when the leaving list answers late', async ({ page }) => {
  let answer = () => { /* set below */ };
  await record(page, NONE, { hold: new Promise<void>((done) => { answer = done; }) });
  await cards(page).getByRole('button', { name: 'Invite to their portal' }).click();
  await page.locator('#csEmail').fill('ivy.moss@harbor.example');
  await expect(page.locator('#act-end')).toHaveCount(0);
  answer();
  await expect(page.locator('#act-end')).toHaveCount(1);   // More offers End our work together: the list has answered, and all it redraws is drawn
  await expect(page.locator('#csEmail')).toHaveValue('ivy.moss@harbor.example');
  await expect(page.locator('#csEmail')).toBeFocused();
});

test('465: what is typed in one of the two cards stays when the other is opened, or the leaving list comes in', async ({ page }) => {
  let answer = () => { /* set below */ };
  await record(page, NONE, { hold: new Promise<void>((done) => { answer = done; }) });
  await cards(page).getByRole('button', { name: 'Their site lives somewhere else?' }).click();
  await page.locator('#csAddr').fill('harborbakery.example');
  await cards(page).getByRole('button', { name: 'Invite to their portal' }).click();
  await expect(page.locator('#csEmail')).toBeFocused();
  await expect(page.locator('#csAddr')).toHaveValue('harborbakery.example');
  await page.locator('#csEmail').fill('ivy.moss@harbor.example');
  answer();
  await expect(page.locator('#act-end')).toHaveCount(1);
  await expect(page.locator('#csEmail')).toBeFocused();
  await page.locator('#csElseForm').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#csAddr')).toHaveCount(0);
  await expect(page.locator('#csEmail')).toHaveValue('ivy.moss@harbor.example');
  // and Cancel means it: opened again it starts from the address on file
  await page.locator('#csInvite').getByRole('button', { name: 'Cancel' }).click();
  await cards(page).getByRole('button', { name: 'Invite to their portal' }).click();
  await expect(page.locator('#csEmail')).toHaveValue('ivy@harbor.example');
});
