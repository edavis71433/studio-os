import { test, expect, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 204, the parts PR 498 left: one add row on the To-dos page (the header's
// "+ Add a to-do" only jumped to it), which reads "friday" or "tomorrow" at the end of what's
// typed as the date, and a type-to-find box beside "Who it's for" that narrows the picker,
// still grouped under People, Customers and Open deals. The clock is pinned to Sunday Nov 22
// 2026, 10am in Los Angeles. Every name is made up.

const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const P1 = 'cccccccc-0000-4000-8000-000000000001', P2 = 'cccccccc-0000-4000-8000-000000000003', K1 = 'cccccccc-0000-4000-8000-000000000002';
const API = {
  '/portal/context': STUDIO_CTX,
  '/sales/tasks': { data: { items: [], done: [], now: 0 } },
  '/sales/contacts': { data: [{ id: P1, name: 'Jordan Lee', email: 'jordan@example.com' }, { id: P2, name: 'Ivy Chen', email: 'ivy@example.com' }] },
  '/studio/customers': { data: [{ client_id: K1, name: 'Harbor Yoga' }] },
  '/sales/deals': { data: [{ id: 'dddddddd-0000-4000-8000-000000000001', title: 'Maple & Rye Bakery', stage: 'proposal', converted_client_id: null }] },
};
type Sent = { method: string; path: string; body: unknown };

async function open(page: import('@playwright/test').Page, sent: Sent[]) {
  await installApp(page, { api: API as never });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), (route: Route) => {
    const r = route.request(); if (r.method() === 'GET') return route.fallback();
    sent.push({ method: r.method(), path: '/sales/tasks', body: r.postDataJSON?.() ?? null });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 't9' } }) });
  });
  await pinClock(page, '2026-11-22T18:00:00Z');   // Sunday, 10am in Los Angeles
  await page.goto('/todos.html');
}

test.describe('To-dos: one add row that reads a day, and a find box for who it is for (sales item 204)', () => {
  test('one place to add: the row, and the header has no second add button', async ({ page }) => {
    await open(page, []);
    await expect(page.locator('#addForm')).toBeVisible();
    await expect(page.locator('#addJump')).toHaveCount(0);
    await expect(page.locator('header.dds-ph').getByRole('button', { name: /add/i })).toHaveCount(0);
  });

  test('“Call Ivy friday” is “Call Ivy”, due this Friday; “tomorrow” is Monday; the date box shows it as you type', async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.locator('#addTitle').fill('Call Ivy friday');
    await expect(page.locator('#addDue')).toHaveValue('2026-11-27');
    await page.locator('#addTitle').press('Enter');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Call Ivy', due_date: '2026-11-27' });
    // the save is only on its way here: when its answer lands the list comes back and the row is drawn
    // again, empty, with the cursor in it. Typing before that raced the redraw on a slow machine.
    await expect(page.locator('#addTitle')).toHaveValue('');
    await expect(page.locator('#addDue')).toHaveValue('');
    await expect(page.locator('#addTitle')).toBeFocused();
    await page.locator('#addTitle').fill('Send the invoice by tomorrow');
    await expect(page.locator('#addDue')).toHaveValue('2026-11-23');
    await page.locator('#addTitle').fill('Send the invoice');   // the day word taken back off: the date it filled goes too
    await expect(page.locator('#addDue')).toHaveValue('');
  });

  test('a date picked by hand wins, and the words stay as typed', async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.locator('#addDue').fill('2026-12-01');
    await page.locator('#addTitle').fill('Plan the Sat');
    await expect(page.locator('#addDue')).toHaveValue('2026-12-01');
    await page.locator('#addGo').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Plan the Sat', due_date: '2026-12-01' });
  });

  // sales item 244 (Dec 7): one box for who it is for (it was a find box and a list), each person once
  test('one box says who it is for: its suggestions, a deal named as one, and a name no one has is for anyone', async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.locator('#addTitle').fill('Send the spring offer');
    await page.locator('#addWho').focus();
    await expect.poll(() => whoValues(page)).toEqual(['Jordan Lee', 'Ivy Chen', 'Harbor Yoga', 'Deal: Maple & Rye Bakery']);
    await page.locator('#addWho').fill('zz');
    await expect(page.locator('#addSays')).toContainText('No one called “zz”, so it’s for anyone');
    await page.locator('#addWho').fill('Ivy Chen');
    await expect(page.locator('#addSays')).toHaveText('Saves as “Send the spring offer”, for Ivy Chen.');
    await page.locator('#addGo').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Send the spring offer', contact_id: P2 });
  });
});

const whoValues = (page: import('@playwright/test').Page) => page.locator('#whoList option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));

test.describe('To-dos: the add row says what it saves (sales item 244)', () => {
  test('a person who is also a customer is suggested once, and the to-do goes to both', async ({ page }) => {
    const sent: Sent[] = [];
    await installApp(page, { api: { ...API, '/studio/customers': { data: [{ client_id: K1, name: 'Jordan Lee', email: 'JORDAN@example.com' }] } } as never });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), (route: Route) => {
      const r = route.request(); if (r.method() === 'GET') return route.fallback();
      sent.push({ method: r.method(), path: '/sales/tasks', body: r.postDataJSON?.() ?? null });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 't9' } }) });
    });
    await pinClock(page, '2026-11-22T18:00:00Z');
    await page.goto('/todos.html');
    await page.locator('#addTitle').fill('Send the yearly check-in');
    await page.locator('#addWho').focus();
    await expect.poll(() => whoValues(page)).toEqual(['Jordan Lee', 'Ivy Chen', 'Deal: Maple & Rye Bakery']);
    await page.locator('#addWho').fill('Jordan Lee');
    await page.locator('#addGo').click();   // WebKit's suggestion list takes an Enter typed in the box itself
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Send the yearly check-in', contact_id: P1, client_id: K1 });
  });

  // sales item 327 (Dec 12 live check): a test customer whose person has the business's own name showed twice
  test('a customer whose person has the business’s own name is suggested once, with both', async ({ page }) => {
    const sent: Sent[] = [];
    await installApp(page, { api: { ...API,
      '/sales/contacts': { data: [{ id: P1, name: 'Hosted Elsewhere Test', email: 'person@hosted.example', client_id: K1 }, { id: P2, name: 'Ivy Chen', email: 'ivy@example.com' }] },
      '/studio/customers': { data: [{ client_id: K1, name: 'Hosted Elsewhere Test', email: 'owner@hosted.example' }] } } as never });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), (route: Route) => {
      const r = route.request(); if (r.method() === 'GET') return route.fallback();
      sent.push({ method: r.method(), path: '/sales/tasks', body: r.postDataJSON?.() ?? null });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 't9' } }) });
    });
    await pinClock(page, '2026-11-22T18:00:00Z');
    await page.goto('/todos.html');
    await page.locator('#addTitle').fill('Check their host');
    await page.locator('#addWho').focus();
    await expect.poll(() => whoValues(page)).toEqual(['Hosted Elsewhere Test', 'Ivy Chen', 'Deal: Maple & Rye Bakery']);
    await page.locator('#addWho').fill('Hosted Elsewhere Test');
    await page.locator('#addGo').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Check their host', contact_id: P1, client_id: K1 });
  });

  test('“Ask Dan about Friday” says it saves as “Ask Dan about”, and the word can stay', async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await expect(page.locator('#addSays')).toHaveText('Tip: end with a day, like “Call Ivy friday”.');
    await page.locator('#addTitle').fill('Ask Dan about Friday');
    await expect(page.locator('#addDue')).toHaveValue('2026-11-27');
    await expect(page.locator('#addSays')).toContainText('Saves as “Ask Dan about”, due Fri, Nov 27.');
    await page.getByRole('button', { name: 'Keep “Friday” in the words' }).click();
    await expect(page.locator('#addDue')).toHaveValue('');
    await expect(page.locator('#addSays')).toHaveText('Saves as “Ask Dan about Friday”.');
    await expect(page.locator('#addTitle')).toBeFocused();
    await page.locator('#addTitle').press('End');
    await page.locator('#addTitle').pressSequentially(' plans');   // typing on doesn't take the word back
    await expect(page.locator('#addDue')).toHaveValue('');
    await page.locator('#addTitle').press('Enter');   // the row is novalidate: Safari stopped Enter at a date box once emptied
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Ask Dan about Friday plans' });
    await page.locator('#addTitle').fill('Call Ivy friday');   // new words read their day again
    await expect(page.locator('#addDue')).toHaveValue('2026-11-27');
  });

  test('a day typed then taken back off still adds on Enter', async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.locator('#addTitle').fill('Send the invoice by tomorrow');
    await expect(page.locator('#addDue')).toHaveValue('2026-11-23');
    await page.locator('#addTitle').fill('Send the invoice');
    await expect(page.locator('#addDue')).toHaveValue('');
    await page.locator('#addTitle').press('Enter');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ title: 'Send the invoice' });
  });

  test('the hints fit their boxes', async ({ page }) => {
    await open(page, []);
    for (const id of ['#addTitle', '#addWho']) {
      const fits = await page.locator(id).evaluate((el) => { const i = el as HTMLInputElement; const c = document.createElement('canvas').getContext('2d')!; const cs = getComputedStyle(i); c.font = `${cs.fontSize} ${cs.fontFamily}`; return c.measureText(i.placeholder).width <= i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
      expect(fits, id).toBe(true);
    }
  });
});
