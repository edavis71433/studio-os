import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 407 (live check, Dec 22 2026): Make customer couldn't finish for somebody who is already a
// contact, and answering an enquiry from the Inbox makes them one. The box said "This email belongs to
// Erin" and offered Open, Use another email and Add these details to them; none made her a customer.
//   · a contact who isn't a customer yet is saved as one, with no question when the enquiry is their own;
//   · another customer's email still stops it, and a customer who looks the same is still asked about;
//   · the enquiry's phone goes to the check, the save and the details, and the box says so;
//   · typed by hand, the box says whose email it is and offers to make them a customer;
//   · when the server couldn't tell, nothing is saved and the box says to try again;
//   · when the business name typed replaced the one their contact had, the box says so (sales item 492);
//   · on the Inbox the name and business boxes look like the third.
// Hermetic; every name is made up. The server's side is in tests/presence/make_customer_407_test.mjs.

const ERIN = { id: 'dddddddd-4070-4407-8407-000000000001', name: 'Erin Underscore', email: 'erin@underscore.example', phone: '(555) 010-2468' };
const CID = 'cccccccc-4070-4407-8407-cccccccccccc', DEAL = 'eeeeeeee-4070-4407-8407-eeeeeeeeeeee';
type Match = { id: string; name: string; email: string; phone?: string; reasons: string[]; score: number; customer?: boolean | null };
type Call = { at: string; q?: Record<string, string>; body?: Record<string, unknown> };
const her = (customer?: boolean | null): Match => ({ ...ERIN, score: 1, reasons: ['same email'], ...(customer === undefined ? {} : { customer }) });
const twin = (customer: boolean): Match => ({ id: 'dddddddd-4070-4407-8407-000000000002', name: 'Erin Underscore', email: 'erin@home.example', phone: '555 010 2468', score: 1, reasons: ['same phone number', 'same name'], customer });
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** A page with the check answering `matches` (a list per press, the last one kept), and every question and save written down. */
async function world(page: Page, answers: Match[][], lead: Record<string, unknown> = {}, said: Record<string, unknown> = {}): Promise<Call[]> {
  const calls: Call[] = []; let n = 0;
  await pinClock(page, '2026-12-22T18:00:00Z');
  const wrote = (at: string, data: unknown) => (body: Record<string, unknown>) => { calls.push({ at, body }); return { data }; };
  await installApp(page, { api: {
    '/studio/customers': { data: [] },
    '/forms/inbox': { data: { submissions: [{ id: 'l1', form_kind: 'contact', name: ERIN.name, email: ERIN.email, phone: ERIN.phone, message: 'Could you redo our menu page?', source_page: '/contact/', status: 'new', created_at: '2026-12-21T18:00:00Z', ...lead }], unread: 1 } },
    'POST /sales/customers': wrote('save', { mode: 'save', saved: true, created: true, client_id: CID, email: ERIN.email, ...said }),
    'POST /sales/contacts': wrote('contact', { id: ERIN.id }),
    'POST /sales/deals': wrote('deal', { id: DEAL }),
    [`POST /sales/customers/${CID}/invite`]: wrote('invite', { invited: true }),
  } });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/people/check'), (route) => {
    calls.push({ at: 'check', q: Object.fromEntries(new URL(route.request().url()).searchParams) });
    return json(route, { data: { matches: answers[Math.min(n++, answers.length - 1)] } });
  });
  return calls;
}
const box = (page: Page) => page.locator('#custDlg');
async function fromInbox(page: Page) {
  await page.goto('/inbox.html#enquiries');
  await page.locator('#rows [role=option]').filter({ hasText: ERIN.name }).click();
  await page.locator('#rpane').getByRole('button', { name: 'Make customer' }).click();
  await expect(box(page).locator('#cu-email')).toHaveValue(ERIN.email);
}
async function byHand(page: Page, name: string, business = '') {
  await page.goto('/customers.html');
  await page.locator('#addCust').first().click();
  if (name) await page.getByLabel('Their name').fill(name);
  if (business) await page.getByLabel(/^Business name/).fill(business);
  await page.getByLabel('Email or phone').fill(ERIN.email);
}
const save = (page: Page) => box(page).getByRole('button', { name: 'Save customer' });
const names = (calls: Call[]) => calls.map((c) => c.at);

test.describe('sales 407: Make customer, for somebody already in Contacts', () => {
  test('from their own enquiry one press saves them, with no question, and their phone goes too', async ({ page }) => {
    const calls = await world(page, [[her(false)]]);
    await fromInbox(page);
    await expect(box(page).locator('#cu-phone-too')).toHaveText('Their phone, (555) 010-2468, is saved if they have none yet.');
    await box(page).locator('#cu-inv').uncheck();
    await save(page).click();
    const done = box(page).locator('#cust-done');
    await expect(done.getByRole('heading', { name: 'Saved to your customers' })).toBeVisible();
    await expect(box(page).locator('#cust-same')).toBeHidden();
    expect(names(calls)).toEqual(['check', 'save', 'contact', 'deal']);
    expect(calls[0].q).toEqual({ name: ERIN.name, email: ERIN.email, phone: ERIN.phone });
    expect(calls[1].body).toEqual({ mode: 'connect', save: true, name: ERIN.name, email: ERIN.email, phone: ERIN.phone, source_submission_id: 'l1' });
    await expect(done.locator('#cu-open')).toHaveAttribute('href', `/crm.html?client_id=${CID}`);
  });

  test('…and with no deal ticked, their enquiry stops being new and reads Customer', async ({ page }) => {
    const calls = await world(page, [[her(false)]]);
    await fromInbox(page);
    await box(page).locator('#cu-deal').uncheck();
    await box(page).locator('#cu-inv').uncheck();
    await save(page).click();
    await expect(box(page).locator('#cust-done')).toContainText('Saved to your customers');
    await page.keyboard.press('Escape');
    await expect(box(page)).toBeHidden();
    expect(names(calls)).toEqual(['check', 'save']);
    const back = page.locator('#paneBack'); if (await back.isVisible()) await back.click();
    await page.locator('[data-ef="all"]').click();
    await expect(page.locator('#rows [role=option]').filter({ hasText: ERIN.name })).toContainText('Customer');
  });

  test('other contacts who look the same don’t stop it', async ({ page }) => {
    const calls = await world(page, [[her(false), twin(false)]]);
    await fromInbox(page);
    await save(page).click();
    await expect(box(page).locator('#cust-done')).toContainText('Saved to your customers');
    expect(names(calls).slice(0, 2)).toEqual(['check', 'save']);
  });

  test('a customer who looks the same is asked about first', async ({ page }) => {
    const calls = await world(page, [[her(false), twin(true)]]);
    await fromInbox(page);
    await save(page).click();
    const same = box(page).locator('#cust-same');
    await expect(same.getByRole('heading', { name: 'Is this someone you already have?' })).toBeVisible();
    await expect(same.locator('.same-m')).toHaveCount(1);
    await expect(same.locator('.same-m')).toContainText('your customer already, same phone number, same name');
    expect(names(calls)).toEqual(['check']);
    await same.getByRole('button', { name: 'Add as new anyway' }).click();
    await expect(box(page).locator('#cust-done')).toContainText('Saved to your customers');
    expect(names(calls).filter((x) => x === 'check' || x === 'save')).toEqual(['check', 'save']);
  });

  test('another customer’s email still stops it, and the details it adds to them have the phone', async ({ page }) => {
    const calls = await world(page, [[her(true)]]);
    await fromInbox(page);
    await save(page).click();
    const same = box(page).locator('#cust-same');
    await expect(same.getByRole('heading', { name: 'This email belongs to Erin Underscore' })).toBeVisible();
    await expect(same.getByRole('button', { name: 'Make them a customer' })).toHaveCount(0);
    expect(names(calls)).toEqual(['check']);
    await same.getByRole('button', { name: 'Add these details to them' }).click();
    await expect(box(page).locator('#cust-done')).toContainText('Added to Erin Underscore');
    expect(calls[1]).toMatchObject({ at: 'contact', body: { email: ERIN.email, phone: ERIN.phone, same_email: 'add' } });
  });

  test('a contact and a customer on one email: it says whose email it is, never Add as new anyway', async ({ page }) => {
    const calls = await world(page, [[her(false), { ...twin(true), name: 'Underscore Books', email: ERIN.email, reasons: ['same email'] }]]);
    await fromInbox(page);
    await save(page).click();
    const same = box(page).locator('#cust-same');
    await expect(same.getByRole('heading', { name: 'This email belongs to Underscore Books' })).toBeVisible();
    await expect(same.getByRole('button', { name: 'Add as new anyway' })).toHaveCount(0);
    expect(names(calls)).toEqual(['check']);
  });

  // the four questions are in customer-ask.js, fetched as the box opens: no page's first visit carries them
  test('the questions come with the box, not with the page’s first visit', async ({ page }) => {
    const asked: string[] = []; page.on('request', (r) => { if (r.url().includes('/customer-ask.js')) asked.push(r.url()); });
    await world(page, [[her(true)]]);
    await page.goto('/customers.html');
    await expect(page.locator('#addCust').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
    await page.locator('#addCust').first().click();
    await expect.poll(() => asked.length).toBe(1);
  });

  test('when a question can’t load, nothing is saved, what was typed stays, and the next press asks it', async ({ page }) => {
    const calls = await world(page, [[her(true)]]);
    let away = true;
    await page.route('**/customer-ask.js', (r) => (away ? r.abort() : r.continue()));
    await byHand(page, 'Proposal Tester', 'Tester Co');
    await save(page).click();
    await expect(page.locator('.dds-toast').last()).toContainText('We couldn’t check your customers just now, so nothing was saved. Try again in a moment.');
    await expect(save(page)).toBeEnabled();
    await expect(box(page).locator('#cu-biz')).toHaveValue('Tester Co');
    expect(names(calls)).toEqual(['check']);
    away = false;
    await save(page).click();
    await expect(box(page).getByRole('heading', { name: 'This email belongs to Erin Underscore' })).toBeVisible();
    expect(names(calls)).toEqual(['check', 'check']);
  });

  test('typed by hand with their own name, they are saved with no question', async ({ page }) => {
    const calls = await world(page, [[her(false)]]);
    await byHand(page, ' erin  underscore ', 'Underscore Books');
    await expect(box(page).locator('#cu-phone-too')).toBeHidden();
    await save(page).click();
    await expect(box(page).locator('#cust-done')).toContainText('Underscore Books is on your Customers list.');
    expect(names(calls)).toEqual(['check', 'save']);
    expect(calls[1].body).toEqual({ mode: 'connect', save: true, name: 'erin  underscore', business_name: 'Underscore Books', email: ERIN.email });
  });

  // Sales item 492 (live check, Dec 27): the typed business name was promised and the contact's old one kept
  test('the business name typed replaces their contact’s, and the box says which one', async ({ page }) => {
    await world(page, [[her(false)]], {}, { replaced: 'Old Mill <Bakery>' });
    await byHand(page, ERIN.name, 'Evening Blooms');
    await save(page).click();
    const done = box(page).locator('#cust-done');
    await expect(done).toContainText('Evening Blooms is on your Customers list. That name replaces “Old Mill <Bakery>” on their contact. No website yet, and nothing was emailed.');
    expect(await page.evaluate(() => { const d = document.querySelector('#custDlg')!; return d.scrollWidth - d.clientWidth; })).toBeLessThanOrEqual(1);
  });
  test('…and somebody who turned out to be a customer already is named as Customers names them', async ({ page }) => {
    await world(page, [[]], {}, { created: false, already: true, name: 'Harbor Cafe' });
    await byHand(page, ERIN.name, 'Evening Blooms');
    await save(page).click();
    await expect(box(page).locator('#cust-done')).toContainText('Harbor Cafe is already on your Customers list. Nothing new was made.');
  });

  test('typed by hand under another name, the box says whose email it is and can make them a customer', async ({ page }) => {
    const calls = await world(page, [[her(false)]]);
    await byHand(page, 'Proposal Tester', 'Tester Co');
    await save(page).click();
    const same = box(page).locator('#cust-same');
    await expect(same.getByRole('heading', { name: 'Erin Underscore is in your contacts' })).toBeVisible();
    await expect(same).toContainText('This is their email, and they aren’t a customer yet. Make them your customer as Tester Co, and their own name stays. For somebody else, use another email.');
    await expect(same.getByRole('link', { name: 'Open Erin Underscore' })).toHaveAttribute('href', `/crm.html?contact=${ERIN.id}`);
    await expect(same.getByRole('button', { name: 'Make them a customer' })).toBeFocused();
    expect((await new AxeBuilder({ page }).include('#custDlg').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => v.id)).toEqual([]);
    expect(await page.evaluate(() => { const d = document.querySelector('#custDlg')!; return d.scrollWidth - d.clientWidth; })).toBeLessThanOrEqual(1);
    const least = test.info().project.use.hasTouch ? 44 : 36;
    for (const b of await same.locator('.btn').all()) { const h = (await b.boundingBox())!.height; expect(h, 'big enough to press').toBeGreaterThanOrEqual(least); expect(h, 'its words fit on one line').toBeLessThanOrEqual(56); }
    // Use another email: back, with what was typed, in the email box
    await same.getByRole('button', { name: 'Use another email' }).click();
    await expect(box(page).locator('#cu-email')).toBeFocused();
    await expect(box(page).locator('#cu-biz')).toHaveValue('Tester Co');
    expect(names(calls)).toEqual(['check']);
    await save(page).click();
    await same.getByRole('button', { name: 'Make them a customer' }).click();
    await expect(box(page).locator('#cust-done')).toContainText('Tester Co is on your Customers list.');
    expect(names(calls)).toEqual(['check', 'check', 'save']);
    expect(calls[2].body).toEqual({ mode: 'connect', save: true, name: 'Proposal Tester', business_name: 'Tester Co', email: ERIN.email });
  });

  test('when the server couldn’t tell, nothing is saved and it can be pressed again', async ({ page }) => {
    const calls = await world(page, [[her(null)], [her(false)]]);
    await fromInbox(page);
    await save(page).click();
    await expect(page.locator('.dds-toast').last()).toContainText('We couldn’t check your customers just now, so nothing was saved. Try again in a moment.');
    await expect(save(page)).toBeEnabled();
    await expect(box(page).locator('#cust-same')).toBeHidden();
    expect(names(calls)).toEqual(['check']);
    await save(page).click();
    await expect(box(page).locator('#cust-done')).toContainText('Saved to your customers');
    expect(names(calls).slice(0, 3)).toEqual(['check', 'check', 'save']);
  });

  test('the line about the phone is there only beside an email', async ({ page }) => {
    await world(page, [[her(false)]]);
    await fromInbox(page);
    const line = box(page).locator('#cu-phone-too'), email = box(page).locator('#cu-email');
    await expect(line).toBeVisible();
    await email.fill('555 777 0000');
    await expect(line).toBeHidden();
    await email.fill('erin@work.example');
    await expect(line).toBeVisible();
  });
  test('…and an enquiry with no phone has no such line, and sends none', async ({ page }) => {
    const calls = await world(page, [[her(false)]], { phone: '' });
    await fromInbox(page);
    await expect(box(page).locator('#cu-phone-too')).toBeHidden();
    await save(page).click();
    await expect(box(page).locator('#cust-done')).toContainText('Saved to your customers');
    expect(calls[0].q).toEqual({ name: ERIN.name, email: ERIN.email });
    expect(calls[1].body).not.toHaveProperty('phone');
  });

  const added = async (page: Page) => { await page.goto('/customers.html'); await page.locator('#addCust').first().click(); };
  for (const [where, open] of [['the Inbox', fromInbox], ['Customers', added]] as const) {
    test(`on ${where} the three boxes, the ticks and the buttons sit as they should @layout`, async ({ page }) => {
      await world(page, [[]]);
      await open(page);
      await expect(box(page).locator('#cu-name')).toBeFocused();   // the box puts them in their name, which draws its edge in the page's colour…
      await box(page).locator('#cu-inv').focus();                  // …so look at the three at rest
      const look = await box(page).locator('#cu-name,#cu-biz,#cu-email').evaluateAll((els) => els.map((el) => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return { left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), font: s.fontSize, line: s.borderTopColor + ' ' + s.borderTopWidth, corner: s.borderTopLeftRadius, fill: s.backgroundColor };
      }));
      expect(look).toHaveLength(3);
      expect(look[0]).toEqual(look[2]);
      expect(look[1]).toEqual(look[2]);
      const wide = (await box(page).boundingBox())!.width;
      expect(look[0].width, 'the boxes fill the dialog').toBeGreaterThan(wide - 60);
      expect(look[0].height, 'tall enough for a finger where there is one').toBeGreaterThanOrEqual(test.info().project.use.hasTouch ? 40 : 36);
      // each tick beside its words, in the box's own type: a page's rule for labels put it on a line above them, all in bold
      const tick = await box(page).locator('#cu-t-web').evaluate((el) => {
        const i = el.querySelector('input')!.getBoundingClientRect(), w = el.querySelector('strong')!.getBoundingClientRect();
        return { beside: i.right <= w.left && i.top < w.bottom && w.top < i.bottom, small: getComputedStyle(el.querySelector('span span')!).fontWeight };
      });
      expect(tick).toEqual({ beside: true, small: '400' });
      // and Cancel and Save customer never touch: the Inbox gave them no row of their own
      const a = (await box(page).locator('#cu-cancel').boundingBox())!, b = (await save(page).boundingBox())!;
      expect(Math.max(b.x - a.x - a.width, b.y - a.y - a.height, a.y - b.y - b.height), 'the gap between the two buttons').toBeGreaterThanOrEqual(8);
    });
  }
});
