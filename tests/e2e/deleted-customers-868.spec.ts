import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 868, what a fresh read of the first fix found (Dec 21): an old spreadsheet undid a deletion
// without a word, and Add a customer brought somebody back while saying "nothing new was made".
//   · Add a customer asks first: bring them back whole, or save somebody new; then says what happened;
//   · the Customers list import leaves them in Recently deleted, and counts them;
//   · Restore, Link, Invite the owner and + New project each say who came back, and who couldn't.
// Hermetic; every name is made up. The server's side is driven in tests/presence/deleted_customer_868_test.mjs.

const CID = 'cccccccc-8680-4868-8868-cccccccccccc';
const NEW = 'cccccccc-8680-4868-8868-dddddddddddd';
const NOTE = 'One of their people is still in Recently deleted, because somebody else in Contacts has that email now.';
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const toast = (page: Page) => page.locator('.dds-toast').last();

/** The Customers page with one deleted customer on the server: every save is written down, in order. */
async function customersPage(page: Page, o: { website?: boolean; can_add?: boolean; restore?: () => [number, unknown]; connected?: boolean } = {}) {
  const calls: Array<{ at: string; body: Record<string, unknown> }> = [];
  let away = true;
  await pinClock(page, '2026-12-22T18:00:00Z');
  await installApp(page, { api: { '/studio/customers': { data: [] }, '/sales/people/check': { data: { matches: [] } } } });
  await page.route('**/functions/v1/presence/sales/customers', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON(); calls.push({ at: 'save', body });
    if (away && !body.new_anyway) return json(route, 409, { error: 'recently_deleted', message: 'Willow & Ash Bakery is in Recently deleted. Restore them there, or use another email.', customer: { client_id: CID, name: 'Willow & Ash Bakery', deleted_at: '2026-12-20T18:00:00Z', website: !!o.website, can_add: o.can_add !== false } });
    if (body.new_anyway) return json(route, 201, { data: { mode: 'save', saved: true, created: true, client_id: NEW, email: body.email } });
    return json(route, 200, { data: o.connected ? { mode: 'save', connected: true, created: false, client_id: CID, name: 'Willow & Ash Bakery' } : { mode: 'save', saved: true, already: true, created: false, client_id: CID, email: body.email } });
  });
  await page.route(`**/functions/v1/presence/sales/customers/${CID}/restore`, (route) => {
    calls.push({ at: 'restore', body: {} });
    const [status, body] = o.restore ? o.restore() : [200, { data: { restored: true, client_id: CID, name: 'Willow & Ash Bakery', site: null, people_left: 0 } }];
    if (status === 200) away = false;
    return json(route, status, body);
  });
  await page.goto('/customers.html');
  return { calls, box: page.locator('#custDlg') };
}
const type = async (page: Page) => {
  await page.locator('#addCust').first().click();
  await page.getByLabel('Their name').fill('Maya Ortiz');
  await page.getByLabel(/^Business name/).fill('Willow & Ash Bakery');
  await page.getByLabel('Email or phone').fill('maya@willowash.example');
  await page.getByRole('button', { name: 'Save customer' }).click();
};

test.describe('builder 868: Add a customer, for somebody in Recently deleted', () => {
  test('it asks before anything changes; Bring them back restores them, saves, and says they are back', async ({ page }) => {
    const { calls, box } = await customersPage(page);
    await type(page);
    await expect(box.getByRole('heading', { name: 'Willow & Ash Bakery is in Recently deleted' })).toBeVisible();
    await expect(box.locator('#cust-same')).toContainText('They were deleted on Dec 20.');
    await expect(box.locator('#cust-same')).not.toContainText('website');
    expect(calls.map((c) => c.at)).toEqual(['save']);
    await expect(box.getByRole('button', { name: 'Bring them back' })).toBeFocused();
    expect(await page.evaluate(() => { const d = document.querySelector('#custDlg')!; return d.scrollWidth - d.clientWidth; })).toBeLessThanOrEqual(1);
    for (const b of await box.locator('#cust-same .btn').all()) expect((await b.boundingBox())!.height, 'a button’s words fit on one line').toBeLessThanOrEqual(52);
    await box.getByRole('button', { name: 'Bring them back' }).click();
    const done = box.locator('#cust-done');
    await expect(done.getByRole('heading', { name: 'Willow & Ash Bakery is back' })).toBeVisible();
    await expect(done).toContainText('They’re on your Customers list again. Nobody was emailed.');   // a project deleted before them stays deleted, so none is promised
    await expect(done).not.toContainText('nothing new was made');
    await expect(done.locator('#cu-open')).toHaveAttribute('href', `/crm.html?client_id=${CID}`);
    expect(calls.map((c) => c.at)).toEqual(['save', 'restore', 'save']);
    expect(calls[2].body).toEqual(calls[0].body);   // the same Save goes on, with what was typed
  });

  test('when the question can’t load, it says where they are, nothing changes, and the next press asks it', async ({ page }) => {
    let away = true;
    await page.route('**/customer-ask.js', (r) => (away ? r.abort() : r.continue()));
    const { calls, box } = await customersPage(page);
    await type(page);
    await expect(toast(page)).toContainText('Willow & Ash Bakery is in Recently deleted. Restore them there, or use another email.');
    await expect(page.getByLabel('Email or phone')).toHaveValue('maya@willowash.example');
    away = false;
    await page.getByRole('button', { name: 'Save customer' }).click();
    await expect(box.getByRole('heading', { name: 'Willow & Ash Bakery is in Recently deleted' })).toBeVisible();
    expect(calls.map((c) => c.at)).toEqual(['save', 'save']);
  });

  test('Save as new leaves the deleted one where it is', async ({ page }) => {
    const { calls, box } = await customersPage(page);
    await type(page);
    await box.getByRole('button', { name: 'Save as new' }).click();
    await expect(box.locator('#cust-done')).toContainText('Saved to your customers');
    expect(calls.map((c) => c.at)).toEqual(['save', 'save']);
    expect(calls[1].body).toEqual({ ...calls[0].body, new_anyway: true });
    // the next one saved from the same box is asked about like anybody
    await box.getByRole('button', { name: 'Add another' }).click();
    await page.getByLabel('Email or phone').fill('maya@willowash.example');
    await page.getByRole('button', { name: 'Save customer' }).click();
    await expect(box.getByRole('heading', { name: 'Willow & Ash Bakery is in Recently deleted' })).toBeVisible();
    expect(calls[2].body).not.toHaveProperty('new_anyway');
  });

  test('somebody with a sign-in: no Save as new; what didn’t come back is said', async ({ page }) => {
    const { box } = await customersPage(page, { website: true, can_add: false, connected: true, restore: () => [200, { data: { restored: true, client_id: CID, name: 'Willow & Ash Bakery', site: { site_id: 's', restored: false, message: 'Your plan is full, so their website is still in the Trash on Sites.' }, people_left: 1, people_note: NOTE } }] });
    await type(page);
    await expect(box.locator('#cust-same')).toContainText('Bring them back, and what was deleted with them comes back too, and their website comes out of the Trash.');
    await expect(box.getByRole('button', { name: 'Save as new' })).toHaveCount(0);
    await box.getByRole('button', { name: 'Bring them back' }).click();
    const done = box.locator('#cust-done');
    await expect(done.getByRole('heading', { name: 'Willow & Ash Bakery is back' })).toBeVisible();
    await expect(done).toContainText('They’re on your Customers list again. Your plan is full, so their website is still in the Trash on Sites.');
    await expect(done).toContainText(NOTE);
  });

  test('they can’t come back just now: it says so, and the box waits for another press', async ({ page }) => {
    let tries = 0;
    const { calls, box } = await customersPage(page, { restore: () => (++tries === 1 ? [502, { error: 'write_failed', message: 'We couldn’t bring them back just now. Please try again.' }] : [200, { data: { restored: true, client_id: CID, name: 'Willow & Ash Bakery', site: { site_id: 's', restored: true }, people_left: 0 } }]) });
    await type(page);
    await box.getByRole('button', { name: 'Bring them back' }).click();
    await expect(toast(page)).toContainText('We couldn’t bring them back just now. Please try again.');
    expect(calls.map((c) => c.at)).toEqual(['save', 'restore']);
    await box.getByRole('button', { name: 'Bring them back' }).click();
    await expect(box.locator('#cust-done')).toContainText('Their website is back on Sites.');
  });

  test('closing the box while they come back: it still says they are back, and saves nothing else', async ({ page }) => {
    const { calls, box } = await customersPage(page);
    let go!: () => void; const gate = new Promise<void>((r) => { go = r; });
    await page.route(`**/functions/v1/presence/sales/customers/${CID}/restore`, async (route) => { await gate; return route.fallback(); });
    await type(page);
    await box.getByRole('button', { name: 'Bring them back' }).click();
    await expect(box.getByRole('button', { name: 'Save as new' })).toBeDisabled();   // one answer at a time
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await page.locator('#addCust').first().click();   // the next one, half typed
    await page.getByLabel('Their name').fill('Ola');
    go();
    await expect(toast(page)).toContainText('Willow & Ash Bakery is back on Customers.');
    await expect(page.getByLabel('Their name')).toHaveValue('Ola');
    expect(calls.map((c) => c.at)).toEqual(['save', 'restore']);
  });

  test('from the Inbox: the enquiry, the deal and the invite still go, once they are back', async ({ page }) => {
    const calls: string[] = []; let away = true;
    await installApp(page, { api: {
      '/sales/people/check': { data: { matches: [] } },
      [`POST /sales/customers/${CID}/restore`]: () => { calls.push('restore'); away = false; return { data: { restored: true, client_id: CID, name: 'Rivera Patios', site: null, people_left: 0 } }; },
      [`POST /sales/customers/${CID}/invite`]: () => { calls.push('invite'); return { data: { invited: true } }; },
      'POST /sales/contacts': { data: { id: 'ct-1' } },
      'POST /sales/deals': () => { calls.push('deal'); return { data: { id: 'dl-1' } }; },
    } });
    await page.route('**/functions/v1/presence/sales/customers', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      calls.push('save ' + route.request().postDataJSON().source_submission_id);
      return away ? json(route, 409, { error: 'recently_deleted', message: 'x', customer: { client_id: CID, name: 'Rivera Patios', deleted_at: '2026-12-20T18:00:00Z', website: false, can_add: true } })
        : json(route, 200, { data: { mode: 'save', saved: true, already: true, created: false, client_id: CID, email: 'sam@example.com' } });
    });
    await page.goto('/inbox.html#enquiries');
    await page.locator('#rows [role=option]').filter({ hasText: 'Sam Rivera' }).click();
    await page.locator('#rpane').getByRole('button', { name: 'Make customer' }).click();
    const box = page.locator('#custDlg');
    await box.locator('#cu-submit').click();
    await expect(box.getByRole('heading', { name: 'Rivera Patios is in Recently deleted' })).toBeVisible();
    expect(calls).toEqual(['save l1']);
    await box.getByRole('button', { name: 'Bring them back' }).click();
    await expect(box.locator('#cust-done')).toContainText('The invite went to sam@example.com.');
    await expect(box.locator('#cust-done')).not.toContainText('Nobody was emailed');
    expect(calls).toEqual(['save l1', 'restore', 'save l1', 'deal', 'invite']);
  });
});

test('builder 868: the Customers list import leaves somebody in Recently deleted there, and counts them', async ({ page }) => {
  await customersPage(page);
  await page.route('**/functions/v1/presence/sales/customers', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const email = route.request().postDataJSON().email;
    return email === 'maya@willowash.example' ? json(route, 409, { error: 'recently_deleted', message: 'x', customer: { client_id: CID, name: 'Willow & Ash Bakery' } })
      : json(route, 200, { data: { mode: 'connect', pending: true, connected: false, email } });
  });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('#csvZone')).toContainText('Anyone in Recently deleted stays there.');
  await page.locator('#csvZone input[type=file]').setInputFiles({ name: 'old.csv', mimeType: 'text/csv', buffer: Buffer.from('Business,Email\nWillow & Ash Bakery,maya@willowash.example\nNew Leaf,ola@newleaf.example\n') });
  await page.locator('#csvZone').getByRole('button', { name: 'Import 2' }).click();
  await expect(toast(page)).toContainText('0 already yours · 1 saved to your contacts · 1 in Recently deleted, left there.');
});

test('builder 868: Restore says when one of their people stays behind, and that person keeps a row', async ({ page }) => {
  let away = true;
  const person = { id: 'pp-1', name: 'Maya Ortiz', email: 'maya@willowash.example', company: '', deleted_at: '2026-12-20T18:00:00Z' };
  await pinClock(page, '2026-12-22T18:00:00Z');
  await installApp(page, { api: {
    '/sales/deleted': () => ({ data: { days: 30, customers: away ? [{ id: CID, name: 'Willow & Ash Bakery', email: person.email, site_went: false, site_kept: false, deleted_at: person.deleted_at, person_ids: ['pp-1'] }] : [], contacts: [person], deals: [], todos: [], partial: [] } }),
    [`POST /sales/customers/${CID}/restore`]: () => { away = false; return { data: { restored: true, client_id: CID, name: 'Willow & Ash Bakery', site: null, people_left: 1, people_note: NOTE } }; },
  } });
  await page.goto('/recently-deleted.html');
  await expect(page.locator('.drow')).toHaveCount(1);
  await page.locator('.drow').getByRole('button', { name: /Restore/ }).click();
  await expect(toast(page)).toContainText(`Willow & Ash Bakery is back in Customers. ${NOTE}`);
  await expect(page.locator('.drow')).toHaveCount(1);
  await expect(page.locator('.drow')).toContainText('Maya Ortiz');
});
