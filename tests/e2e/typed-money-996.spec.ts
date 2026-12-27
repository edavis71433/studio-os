import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import { PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// Builder item 996: a proposal's Discount typed "1,200" took $1 off and "$60" took nothing; a new deal's value typed "5k"
// was $5; "60 to 80" was $6,080 and "free" was $0 in most boxes, each under a Saved. Now every box for money is read one
// way (amount.js ddsAmount): one amount is saved as it was typed, and anything else is said beside its box, with the
// keyboard there and nothing saved. The reading itself and the server's half: tests/presence/typed_money_996_test.mjs.
// Bookings and the services list: typed-price-987.spec.ts. Every name is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // builder item 421

type Body = Record<string, any>;
const SAY = 'Write one amount, like 60 or 1,200.', NONE = 'Write one amount, like 60 or 1,200, or leave it empty for none.';
const REST = 'Write one amount, like 60 or 1,200, or leave it empty to bill what’s left.';
const PERCENT = 'Write one percent from 0 to 100, like 10 or 7.25, or leave it empty for none.';
const PRICE = 'Write this line’s price, or 0 if it has none.';
const DEAL = '99600000-0000-4000-8000-000000000001', CT = '99600000-0000-4000-8000-000000000002', CLIENT = '99600000-0000-4000-8000-000000000003';
const OPEN = '99600000-0000-4000-8000-000000000004', LINED = '99600000-0000-4000-8000-000000000005', PAID = '99600000-0000-4000-8000-000000000006';
const at = '2026-11-18T18:00:00Z', json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const PERSON = { id: CT, name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '', updated_at: at };
const DEAL_ROW = { id: DEAL, title: 'Corner Café site', stage: 'qualified', contact_id: CT, expected_value_cents: 600000, expected_close: null, source: 'manual', converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null, last_contacted_at: at, created_at: at, updated_at: at };
const inv = (id: string, number: number, over: Body = {}): Body => ({ id, number, number_label: '#' + String(number).padStart(4, '0'), title: 'Balance at launch', description: '', note: '', amount_cents: 200000, purpose: 'service', status: 'open', state: 'upcoming', stripe_url: 'https://pay.example/b', has_link: true, went_out: true, due_date: '2027-01-15', issued_at: at, sent_at: at, created_at: at, paid_at: null, paid_method: '', paid_note: '', payment_for: null, deal_id: DEAL, business: 'Corner Café', person: 'Sam Lee', first: 'Sam', has_email: true, ...over });
const TWO = [{ label: 'Website', qty: 1, amount_cents: 150000 }, { label: 'Hosting', qty: 1, amount_cents: 50000 }];
const INVOICES = [inv(OPEN, 13), inv(LINED, 14, { title: 'Website and hosting', lines: TWO }), inv(PAID, 12, { status: 'paid', state: 'paid', paid_at: at, paid_method: 'check' })];
const deal = (over: Body = {}) => ({ data: { deal: DEAL_ROW, contact: PERSON, proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, ...over } });
const READS = (over: Body = {}) => ({
  '/sales/deals': { data: [DEAL_ROW] }, [`/sales/deals/${DEAL}`]: deal(over), [`/sales/deals/${DEAL}/tasks`]: { data: [] }, [`/sales/deals/${DEAL}/costs`]: { data: { items: [], unbilled_cents: 0 } },
  '/sales/contacts': { data: [PERSON] }, [`/sales/contacts/${CT}`]: { data: { contact: { ...PERSON, custom: {} }, custom_fields: [], deals: [] } },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 600000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], expected: { value_cents: 0 }, ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
  '/sales/services': { data: [{ name: 'Logo refresh', price_cents: 45000 }] }, '/sales/templates': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/sales/invoices': { data: { today: '2026-11-22', partial: false, items: INVOICES } },
  '/identity': { data: { business_name: 'Example Studio' } }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/crm/record': { data: { identity: { contact_id: CT, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Corner Café', person: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } },
});
/** + Create shows for a studio with Pipeline in its menu. */
const STUDIO = {
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } },
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: 'All quiet.', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  '/agency/me': { data: { agency: 'Example Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] }, '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
};
/** A page of the studio's sales, with every save it sends under /sales kept in `sent` and answered as done. */
async function sales(page: Page, where: string, over: Body = {}, more: Body = {}) {
  const sent: Array<{ how: string; body: Body }> = [];
  await installApp(page, { api: { ...READS(over), ...more } as never });
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'crm-notes': 1 })); } catch { /* storage may be denied */ } });
  await page.route(/\/functions\/v1\/presence\/sales\//, (route) => {
    const r = route.request();
    if (r.method() === 'GET') return route.fallback();
    sent.push({ how: `${r.method()} ${new URL(r.url()).pathname.split('/presence')[1].replace(/[0-9a-f-]{36}/g, ':id')}`, body: (r.postDataJSON() || {}) as Body });
    return route.fulfill(json({ data: { ...DEAL_ROW, id: '99600000-0000-4000-8000-000000000099' }, url: 'https://pay.example/n', emailed: false }));
  });
  await page.goto(where);
  return sent;
}
const press = async (page: Page, b: Locator) => { await b.focus(); await page.keyboard.press('Enter'); };
/** Said close under its box, tied to it for a screen reader, and the box marked. */
async function saidBeside(page: Page, box: Locator, words: string) {
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  const note = page.locator(`#${(await box.getAttribute('data-why'))!}`);
  await expect(note).toHaveText(words);
  await expect(note).toBeVisible();
  expect(await box.getAttribute('aria-describedby')).toContain((await note.getAttribute('id'))!);
  // both read in one go: the page may still be gliding to the box, and between two reads it moved on by up to 28 pixels
  const [b, n] = await box.evaluate((e) => [e, document.getElementById(e.getAttribute('data-why')!)!].map((x) => { const r = x.getBoundingClientRect(); return { y: r.y, height: r.height }; }));
  expect(n.y, 'under the box').toBeGreaterThanOrEqual(b.y + b.height - 1);
  expect(n.y - (b.y + b.height), 'close to it').toBeLessThan(24);
  if (await box.evaluate((e) => e === document.activeElement)) expect(await note.evaluate((e) => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + 4, r.bottom - 4); return !!at && e.contains(at); }), 'all of it on the screen').toBe(true);
  return note;
}
/** Each of `wrong` is said beside the box with the keyboard there and nothing sent; then `right` goes as it was typed. */
async function saidThenSent(page: Page, sent: Array<{ how: string; body: Body }>, box: Locator, go: Locator, how: string, want: Body, { words = SAY, right = '$1,200', wrong = ['60 to 80', 'free', '1.200,50'] as string[] } = {}) {
  for (const typed of wrong) {
    await box.fill(typed);
    await press(page, go);
    await saidBeside(page, box, words);
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(typed);
    expect(sent, typed).toEqual([]);
  }
  await box.fill(right);
  await expect(box).not.toHaveAttribute('aria-invalid', 'true');
  await press(page, go);
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect(sent[0].how).toBe(how);
  expect(sent[0].body).toMatchObject(want);
}
const BILLING = `/pipeline.html?deal=${DEAL}&dtab=billing`, RECORD = `/crm.html?client=${CLIENT}&tab=billing`;

test.describe('a proposal on its page', () => {
  async function open(page: Page) {
    const saves: Body[] = [];
    await installApp(page, { api: { [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead(), [`PUT /sales/proposals/${PAGE_ID}/page`]: (sent: Body) => { saves.push(sent); return { data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }; } } as never });
    await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
    await expect(page.locator('.pp.edit')).toBeVisible();
    return saves;
  }
  const total = (page: Page) => page.locator('.pp-project [data-pp-total]'), last = (saves: Body[]) => saves[saves.length - 1] || {};

  test('Discount: “1,200” takes $1,200 off, “$60” $60 and “10%” ten percent, and it says which it read', async ({ page }) => {
    const saves = await open(page), box = page.locator('#edDisc');
    await page.locator('#edDiscMode').selectOption('fixed');
    for (const [typed, says, off, left] of [['1,200', 'Takes $1,200 off.', { mode: 'fixed', value: 120000 }, '$2,700'], ['10%', 'Takes 10% off.', { mode: 'percent', value: 10 }, '$3,510'], ['$60', 'Takes $60 off.', { mode: 'fixed', value: 6000 }, '$3,840'], ['5k', 'Takes $5,000 off.', { mode: 'fixed', value: 500000 }, '$0'], ['12.50', 'Takes $12.50 off.', { mode: 'fixed', value: 1250 }, '$3,887.50']] as const) {
      await box.fill(typed);
      await box.press('Tab');
      await expect(page.locator('#edDiscSay'), typed).toHaveText(says);
      await expect(page.locator('#edDiscMode')).toHaveValue(off.mode);
      await expect(total(page)).toHaveText(left);
      await expect.poll(() => last(saves).discount, typed).toEqual(off);
    }
    // the menu changes the kind of what is typed, and an emptied box is no discount
    await box.fill('10');
    await page.locator('#edDiscMode').selectOption('percent');
    await expect(page.locator('#edDiscSay')).toHaveText('Takes 10% off.');
    await expect(total(page)).toHaveText('$3,510');
    await box.fill('');
    await expect(total(page)).toHaveText('$3,900');
    await expect.poll(() => last(saves).discount).toBeNull();
  });

  test('what isn’t one amount is said under its box; the page keeps the one before it, and Send waits', async ({ page }) => {
    const saves = await open(page), box = page.locator('#edDisc');
    await page.locator('#edDiscMode').selectOption('fixed');
    expect((await box.boundingBox())!.width, 'what is typed can be read on a phone too').toBeGreaterThan(110);
    await box.fill('600');
    await expect(total(page)).toHaveText('$3,300');
    await expect.poll(() => last(saves).discount).toEqual({ mode: 'fixed', value: 60000 });   // saved by itself, the keyboard still in the box
    for (const typed of ['60 to 80', 'free', '1.200,50']) {
      await box.fill(typed);
      await box.press('Tab');
      await saidBeside(page, box, NONE);
      await expect(total(page)).toHaveText('$3,300');
      await expect(page.locator('#stateWords')).toHaveText('One amount isn’t saved');
      expect(last(saves).discount, typed).toEqual({ mode: 'fixed', value: 60000 });
      await press(page, page.locator('#send'));   // nothing is sent or asked: a send here would be refused by the pretend server
      await expect(box).toBeFocused();
      await expect(page.getByRole('dialog').locator('visible=true')).toHaveCount(0);
    }
    await box.fill('$700');
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await expect(total(page)).toHaveText('$3,200');
    await expect.poll(() => last(saves).discount).toEqual({ mode: 'fixed', value: 70000 });
    await expect(page.locator('#stateWords')).toHaveText('Saved just now');
    // two wrong ones, left one right after the other, are both said
    await box.fill('60 to 80');
    await box.press('Tab');
    await page.locator('#edTax').fill('8,25');
    await page.locator('#edTax').press('Tab');
    await saidBeside(page, page.locator('#edTax'), PERCENT);
    await saidBeside(page, box, NONE);
  });

  test('an add-on taken away: a wrong text in another box stays, still said, and Send still waits', async ({ page }) => {
    const saves = await open(page), disc = page.locator('#edDisc'), price = page.locator('input[data-path="price.packages.1.cents"]'), addon = (n: number) => page.locator(`input[data-path="price.addons.${n}.cents"]`);
    await page.locator('#edDiscMode').selectOption('fixed');
    for (const [box, typed, words] of [[price, '4100 or 4500', SAY], [disc, '60 to 80', NONE], [addon(2), 'free', SAY]] as const) {
      await box.fill(typed);
      await box.press('Tab');
      await saidBeside(page, box, words);
    }
    await press(page, page.locator('[data-act="remove-add"]').first());
    await expect(addon(2)).toHaveCount(0);
    await expect(price).toHaveValue('4100 or 4500');   // it said 3900, "Saved just now", and Send opened
    await expect(disc).toHaveValue('60 to 80');
    await saidBeside(page, price, SAY);
    await saidBeside(page, disc, NONE);
    await expect(addon(1)).toHaveValue(/^450/);   // the add-ons moved up: a text wrong in that list is gone with its place, and each says its own price
    await expect(addon(1)).not.toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => last(saves).page?.price.addons.length).toBe(2);
    await expect(page.locator('#stateWords')).toHaveText('One amount isn’t saved');
    await press(page, page.locator('#send'));
    await expect(price).toBeFocused();
    await expect(page.getByRole('dialog').locator('visible=true')).toHaveCount(0);
    // a package taken away takes the texts of the packages' boxes, and leaves Discount's
    await press(page, page.locator('[data-act="remove-pkg"]').first());
    await expect(page.locator('input[data-path="price.packages.2.cents"]')).toHaveCount(0);
    await expect(page.locator('input[data-path="price.packages.0.cents"]')).toHaveValue(/^3,?900/);
    await expect(disc).toHaveValue('60 to 80');
    await press(page, page.locator('#send'));
    await expect(disc).toBeFocused();
  });

  test('Tax and a package’s price are read the same way', async ({ page }) => {
    const saves = await open(page), tax = page.locator('#edTax'), price = page.locator('input[data-path="price.packages.1.cents"]');
    await tax.fill('8.25%');
    await tax.press('Tab');
    await expect.poll(() => last(saves).tax_pct).toBe(8.25);
    for (const typed of ['8,25', '$10', 'ten']) {
      await tax.fill(typed);
      await tax.press('Tab');
      await saidBeside(page, tax, PERCENT);
      expect(last(saves).tax_pct, typed).toBe(8.25);
    }
    await tax.fill('');
    await expect(total(page)).toHaveText('$3,900');
    await price.fill('$4,100');
    await expect(total(page)).toHaveText('$4,100');
    await expect.poll(() => last(saves).page?.price.packages[1].cents).toBe(410000);
    for (const typed of ['free', '40 to 60']) {
      await price.fill(typed);
      await price.press('Tab');
      await saidBeside(page, price, SAY);
      await expect(total(page)).toHaveText('$4,100');
    }
    await price.fill('4,250');
    await expect(total(page)).toHaveText('$4,250');
    await expect.poll(() => last(saves).page?.price.packages[1].cents).toBe(425000);
  });
});

test.describe('the pipeline', () => {
  test('a value changed in the table: what isn’t one amount is said right under the box, above Save, on a phone too', async ({ page }) => {
    const sent = await sales(page, '/pipeline.html');
    await page.locator('#viewTable').click();
    await page.locator('#table [data-cedit="value"]').first().click();
    await saidThenSent(page, sent, page.locator('#table form.ced input').first(), page.locator('#table .ced-save'), 'PATCH /sales/deals/:id', { expected_value_cents: 120000 }, { words: NONE });
  });
  test('New deal: “5k” is $5,000, and what isn’t one amount is said before anybody is saved', async ({ page }) => {
    const sent = await sales(page, '/pipeline.html');
    await page.locator('#newDeal').click();
    await page.locator('#f-title').fill('Sunrise Yoga');
    await page.locator('#f-email').fill('yoga@example.com');
    const box = page.locator('#f-value'), go = page.locator('#formDlg').getByRole('button', { name: 'Save & New' });
    for (const typed of ['60 to 80', 'free', '1.200,50']) {
      await box.fill(typed);
      await press(page, go);
      await saidBeside(page, box, NONE);
      await expect(box).toBeFocused();
      expect(sent, typed).toEqual([]);
    }
    await box.fill('5k');
    await press(page, go);
    await expect.poll(() => sent.find((s) => s.how === 'POST /sales/deals')?.body.expected_value_cents).toBe(500000);
  });

  test('the services list: a price that isn’t one is said on its row', async ({ page }) => {
    const sent = await sales(page, '/pipeline.html');
    if (await page.locator('.dds-ph-dots').isVisible()) await page.locator('.dds-ph-dots').click();   // on a phone it waits behind the header's ⋯
    await page.locator('#mngServicesTop').click();
    const row = page.locator('#svcRows .svc-row').first();
    await expect(row.locator('.svc-name')).toHaveValue('Logo refresh');
    await saidThenSent(page, sent, row.locator('.svc-price'), page.locator('#svcSave'), 'PUT /sales/services', { services: [{ name: 'Logo refresh', price_cents: 120000 }] }, { words: NONE });
  });

  /** A file of four deals, two of them with a cell that isn’t one amount. Comes back with every note said, in order: the plain one is gone after three seconds. */
  async function importFour(page: Page, csv = 'Deal,Amount\nWebsite rebuild,"$5,000 - $10,000"\nLogo refresh,"$2,400"\nBig one,"2,000,000"\nMenu,"1.200,50"\n') {
    const sent = await sales(page, '/pipeline.html');
    if (await page.locator('.dds-ph-dots').isVisible()) await page.locator('.dds-ph-dots').click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.locator('#csvZone input[type=file]').setInputFiles({ name: 'deals.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    return { sent, notes: async () => {
      await page.evaluate(() => {
        const said: string[] = []; (window as unknown as { said: string[] }).said = said;
        new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n instanceof Element && n.matches('.dds-toast')) said.push(n.textContent || ''); }))).observe(document.body, { childList: true });
      });
      await page.locator('#csvZone').getByRole('button', { name: 'Import 4' }).click();
      await expect.poll(() => sent.length).toBe(4);
      await expect(page.locator('#csvZone input[type=file]')).toHaveCount(0);   // the sheet closes once it is done
      return page.evaluate(() => (window as unknown as { said: string[] }).said.map((t) => t.replace(/^✓/, '')));
    } };
  }
  const NO_VALUE = '2 came in without a value, because the file’s cell wasn’t one amount up to $1,000,000.';

  test('a file’s price range comes in with no value, and the import says so', async ({ page }) => {
    const { sent, notes } = await importFour(page);
    // both notes stay up together (builder item 985), so the reason is said once, in the one that lasts
    expect(await notes()).toEqual(['4 deals added.', `${NO_VALUE} Wrong file? Undo takes these 4 deals back out.Undo`]);
    expect(Object.fromEntries(sent.map((s) => [s.body.title, s.body.expected_value_cents || 0]))).toEqual({ 'Website rebuild': 0, 'Logo refresh': 240000, 'Big one': 0, Menu: 120050 });
  });

  test('a file with two columns of money: a range in one never loses the amount in the other', async ({ page }) => {
    const { sent, notes } = await importFour(page, 'Deal,Budget,Amount\nWebsite rebuild,"$5,000 - $10,000",6000\nLogo refresh,"$1,000 - $2,000",\nMenu,900,"$800 - $900"\nBig one,"2,000,000","1 or 2"\n');
    expect((await notes())[1]).toContain('2 came in without a value');   // the two rows where neither column holds one amount
    expect(Object.fromEntries(sent.map((s) => [s.body.title, s.body.expected_value_cents || 0]))).toEqual({ 'Website rebuild': 600000, 'Logo refresh': 0, Menu: 90000, 'Big one': 0 });
  });

  test('a file’s price range, for a teammate who may not delete and so gets no Undo: the one note says it', async ({ page }) => {
    const { notes } = await importFour(page);
    await page.evaluate(() => document.documentElement.setAttribute('data-dds-lacks', 'owner delete'));   // what shell.js sets for a Staff seat
    expect(await notes()).toEqual([`4 deals added · ${NO_VALUE}`]);
  });

  test('a deal’s own value', async ({ page }) => {
    const sent = await sales(page, `/pipeline.html?deal=${DEAL}`);
    await expect(page.locator('#ed-value')).toHaveValue('6000');
    await saidThenSent(page, sent, page.locator('#ed-value'), page.locator('#ed-save'), 'PATCH /sales/deals/:id', { expected_value_cents: 120000 }, { words: NONE });
  });

  for (const [name, button, save, how, want, words] of [
    ['an invoice', '#sendInvoice', 'Save without sending', 'POST /sales/deals/:id/invoice', { purpose: 'service', amount_cents: 120000 }, REST],
    ['a deposit', '#sendDeposit', 'Request deposit', 'POST /sales/deals/:id/invoice', { purpose: 'deposit', amount_cents: 120000 }, SAY],
  ] as const) test(`on a deal: ${name}’s amount`, async ({ page }) => {
    const sent = await sales(page, BILLING);
    await page.locator(button).click();
    await saidThenSent(page, sent, page.locator('#invForm').getByRole('textbox').first(), page.locator('#invForm').getByRole('button', { name: save }), how, want, { words });
  });

  // left empty, the server bills what is left of the accepted proposal, so words or a 0 must never count as empty
  test('on a deal: an invoice’s amount left empty bills what’s left, and a 0 doesn’t', async ({ page }) => {
    const sent = await sales(page, BILLING);
    await page.locator('#sendInvoice').click();
    const box = page.locator('#invForm').getByRole('textbox').first(), go = page.locator('#invForm').getByRole('button', { name: 'Save without sending' });
    await box.fill('0');
    await press(page, go);
    await saidBeside(page, box, 'Write one amount of at least $0.50, like 60 or 1,200, or leave it empty to bill what’s left.');
    expect(sent).toEqual([]);
    await box.fill('');
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'POST /sales/deals/:id/invoice', body: { purpose: 'service', send: false } });
    expect(sent[0].body.amount_cents).toBeUndefined();
  });

  test('on a deal: the tax and the total under an invoice’s amount follow what was typed (builder item 839)', async ({ page }) => {
    const sent = await sales(page, BILLING, { tax_rate: 9.5 });
    await page.locator('#sendInvoice').click();
    const box = page.locator('#mf-amount'), go = page.locator('#invForm').getByRole('button', { name: 'Save without sending' });
    await page.locator('#inv-tax').check();
    for (const typed of ['$1,200', '1,200 or so']) {   // while it isn't one amount, the last one stays
      await box.fill(typed);
      await expect(page.locator('#inv-tax-say')).toHaveText(/^Add tax \(9\.5%\): \$114(\.00)?, \$1,314(\.00)? in all$/);
      await expect(page.locator('#inv-total b')).toHaveText(/^\$1,314(\.00)?$/);
    }
    await press(page, go);
    await saidBeside(page, box, REST);
    expect(sent).toEqual([]);
    await box.fill('1,200');
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toMatchObject({ amount_cents: 120000, tax_pct: 9.5, expect_cents: 131400 });
  });

  test('on a deal: a retainer’s amount', async ({ page }) => {
    const sent = await sales(page, BILLING);
    await page.locator('#setupRetainer').click();
    const box = page.locator('#ret-amt'), go = page.locator('#ret-go');
    await box.fill('0.50');
    await press(page, go);
    await saidBeside(page, box, 'Write one amount of at least $1, like 60 or 1,200.');
    await saidThenSent(page, sent, box, go, 'POST /sales/deals/:id/retainer', { amount_cents: 120000, interval: 'month' });
  });

  test('on a deal: a recurring invoice’s amount', async ({ page }) => {
    const sent = await sales(page, BILLING);
    const sec = page.locator('#recSec');
    await sec.getByRole('button', { name: 'Set up a recurring invoice' }).click();
    await sec.getByLabel('What it’s for').fill('Website care');
    await sec.getByLabel('First invoice goes out on').fill('2026-12-15');
    await saidThenSent(page, sent, sec.getByLabel('Amount (USD)'), sec.getByRole('button', { name: 'Start', exact: true }), 'POST /sales/deals/:id/recurring', { title: 'Website care', amount_cents: 120000 });
  });

  test('on a deal: a payment recorded', async ({ page }) => {
    const sent = await sales(page, BILLING, { invoices: [INVOICES[0]] });
    await page.locator('#detailInner').getByRole('button', { name: 'Record payment' }).click();
    const form = page.locator('form.payform');
    await saidThenSent(page, sent, form.getByLabel('Amount received (USD)'), form.locator('button[type=submit]'), 'POST /sales/invoices/:id/payment', { amount_cents: 120000 });
  });

  test('on a deal: a payment plan’s total and its deposit, in percent or dollars', async ({ page }) => {
    const sent = await sales(page, BILLING);
    await page.locator('#setupPlan').click();
    const total = page.locator('#pl-total'), dep = page.locator('#pl-depval'), unit = page.locator('#pl-depunit'), view = page.locator('#pl-preview'), go = page.locator('#pl-create');
    await expect(total).toHaveValue('6000');
    for (const [box, typed, words] of [[total, '5000 or 6000', 'Write one amount, like 60 or 1,200, or leave it empty to split $6,000.'], [dep, 'half', 'Write one percent from 0 to 100, like 10 or 7.25.']] as const) {
      const was = await box.inputValue();
      await box.fill(typed);
      await press(page, go);
      await saidBeside(page, box, words);
      await expect(box).toBeFocused();
      expect(sent).toEqual([]);
      await box.fill(was);
    }
    await total.fill('$5,000');
    await expect(view).toContainText('$2,500');
    await dep.fill('$1,200');   // a sign says the kind, and the menu follows it
    await expect(unit).toHaveValue('fixed');
    await expect(view).toContainText('$1,200');
    await expect(view).toContainText('$3,800');
    await dep.fill('25%');
    await expect(unit).toHaveValue('percent');
    await expect(view).toContainText('$1,250');
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body.total_cents).toBe(500000);
    expect(sent[0].body.stages.map((s: Body) => s.amount_cents)).toEqual([125000, 375000]);
  });

  test('on a deal: an estimate’s price, discount and tax', async ({ page }) => {
    const sent = await sales(page, BILLING);
    await page.locator('#estSec').getByRole('button', { name: '+ Estimate' }).click();
    const form = page.locator('#estForm'), price = form.getByLabel('Price each in dollars').first(), mode = form.getByLabel('Discount type'), off = form.getByLabel('Discount amount'), tax = form.getByLabel('Tax percent'), save = form.getByRole('button', { name: 'Save draft' });
    if (await form.locator('.pl-pick').count()) await form.locator('.pl-pick').first().selectOption('__custom__');
    await form.getByLabel('Line item').first().fill('Website');
    await price.fill('6,000');
    await mode.selectOption('fixed');
    await off.fill('1,200');
    await expect(page.locator('#plBreak')).toHaveText('Subtotal $6,000 · Discount −$1,200 · Tax +$0 · Total $4,800');
    await off.fill('10%');
    await expect(mode).toHaveValue('percent');
    await expect(page.locator('#plBreak')).toHaveText('Subtotal $6,000 · Discount 10% −$600 · Tax +$0 · Total $5,400');
    await tax.fill('9.5');
    // each wrong one is said, and the keyboard goes to the first
    await price.fill('60 to 80');
    await off.fill('a tenth');
    await tax.fill('9,5');
    await press(page, save);
    await saidBeside(page, tax, PERCENT);
    await saidBeside(page, off, PERCENT);
    await saidBeside(page, price, SAY);
    await expect(price).toBeFocused();
    expect(sent).toEqual([]);
    await price.fill('6,000');
    await off.fill('$60');
    await tax.fill('9.5%');
    await press(page, save);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'POST /sales/deals/:id/estimates', body: { line_items: [{ label: 'Website', qty: 1, unit_cents: 600000 }], discount: { mode: 'fixed', value: 6000 }, tax_pct: 9.5 } });
  });
});

test.describe('a customer’s record', () => {
  const more = async (page: Page, what: string) => { await page.locator('#sendMore').click(); await page.locator(`#sendMoreMenu [data-bform="${what}"]`).click(); };
  test('an invoice’s lines: a wrong one is said on its line, and the total keeps the last amount', async ({ page }) => {
    const sent = await sales(page, RECORD);
    await page.locator('#act-invoice').click();
    const box = page.locator('#bf-amt');
    await saidThenSent(page, sent, box, page.locator('#bf-go'), 'POST /sales/deals/:id/invoice', { purpose: 'service', amount_cents: 120000 });
  });
  test('an invoice with more than one line: a price left empty is asked for on its line, and a 0 goes through', async ({ page }) => {
    const sent = await sales(page, RECORD);
    await page.locator('#act-invoice').click();
    const line = page.locator('#bf-lines .dl'), go = page.locator('#bf-go');
    await line.first().locator('.dl-l').fill('Website');
    await page.locator('#bf-add').click();
    await line.nth(1).locator('.dl-l').fill('Hosting for a year');
    await line.nth(1).locator('.dl-a').fill('1,200');
    // the first line's too: it went out as $0.00
    await press(page, go);
    await saidBeside(page, line.first().locator('.dl-a'), PRICE);
    await line.first().locator('.dl-a').fill('6,000');
    await line.nth(1).locator('.dl-a').fill('');
    await press(page, go);
    await saidBeside(page, line.nth(1).locator('.dl-a'), PRICE);
    await expect(line.nth(1).locator('.dl-a')).toBeFocused();
    expect(sent).toEqual([]);
    await line.nth(1).locator('.dl-a').fill('0');
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'POST /sales/deals/:id/invoice', body: { amount_cents: 600000, lines: [{ label: 'Website', amount_cents: 600000 }, { label: 'Hosting for a year', amount_cents: 0 }] } });
  });
  test('Change on the record: a line that is $0 on purpose says 0.00 and is saved without a question', async ({ page }) => {
    const sent = await sales(page, RECORD, { invoices: [inv(LINED, 14, { title: 'Website and hosting', amount_cents: 150000, lines: [TWO[0], { label: 'Hosting', qty: 1, amount_cents: 0 }] })] });
    await page.locator(`#tabbody tr[data-inv-row="${LINED}"] [data-edit-inv]`).click();
    await expect(page.locator('#ef-lines .dl-a')).toHaveCount(2);
    await expect(page.locator('#ef-lines .dl-a').nth(1)).toHaveValue('0.00');
    await page.locator('#ef-lines .dl-a').first().fill('1,600');
    await press(page, page.locator('#ef-go'));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'PATCH /sales/invoices/:id', body: { amount_cents: 160000, lines: [{ label: 'Website', amount_cents: 160000 }, { label: 'Hosting', amount_cents: 0 }] } });
  });
  test('Change on the record: a wrong price is said on its line and nothing goes; put right, it goes with what the form opened with', async ({ page }) => {
    const sent = await sales(page, RECORD, { invoices: [INVOICES[1]] });
    await page.locator(`#tabbody tr[data-inv-row="${LINED}"] [data-edit-inv]`).click();
    await saidThenSent(page, sent, page.locator('#ef-lines .dl-a').first(), page.locator('#ef-go'), 'PATCH /sales/invoices/:id',
      { amount_cents: 170000, lines: [{ label: 'Website', amount_cents: 120000 }, { label: 'Hosting', amount_cents: 50000 }], opened: { title: 'Website and hosting', amount_cents: 200000 } });
  });
  test('an amount left empty bills what’s left of the accepted proposal; “free” or a 0 doesn’t', async ({ page }) => {
    const accepted = { id: PAGE_ID, deal_id: DEAL, status: 'accepted', title: 'Corner Café site', total_cents: 600000, subtotal_cents: 600000, line_items: [{ label: 'Website', qty: 1, unit_cents: 600000 }], decided_at: at, deleted_at: null, created_at: at, updated_at: at };
    const sent = await sales(page, RECORD, { proposals: [accepted] });
    await page.locator('#act-invoice').click();
    const box = page.locator('#bf-amt'), go = page.locator('#bf-go');
    await expect(page.locator('#bf-hint')).toContainText('Leave the amount blank to bill');
    await box.fill('free');   // it billed the whole $6,000
    await press(page, go);
    await saidBeside(page, box, SAY);
    await box.fill('0');
    await press(page, go);
    await expect(page.locator('.dds-toast', { hasText: 'Enter the amount to bill.' })).toBeVisible();
    expect(sent).toEqual([]);
    await box.fill('');
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].how).toBe('POST /sales/deals/:id/invoice');
    expect(sent[0].body.amount_cents).toBeUndefined();
  });
  test('a retainer', async ({ page }) => {
    const sent = await sales(page, RECORD);
    await more(page, 'retainer');
    await saidThenSent(page, sent, page.locator('#bf-amt'), page.locator('#bf-go'), 'POST /sales/deals/:id/retainer', { amount_cents: 120000 });
  });
  test('a cost', async ({ page }) => {
    const sent = await sales(page, RECORD);
    await more(page, 'cost');
    await page.locator('#co-label').fill('Domain renewal');
    await saidThenSent(page, sent, page.locator('#co-amt'), page.locator('#co-go'), 'POST /sales/deals/:id/costs', { label: 'Domain renewal', amount_cents: 120000 });
  });
  test('a payment, and money given back', async ({ page }) => {
    const sent = await sales(page, RECORD, { invoices: [INVOICES[0], INVOICES[2]] });
    await page.locator(`#tabbody tr[data-inv-row="${OPEN}"]`).getByRole('button', { name: 'Record payment' }).click();
    await saidThenSent(page, sent, page.locator('#pf-amt'), page.locator('#pf-go'), 'POST /sales/invoices/:id/payment', { amount_cents: 120000 });
    sent.length = 0;
    await page.locator(`#tabbody tr[data-inv-row="${PAID}"]`).getByRole('button', { name: 'Give money back' }).click();
    await saidThenSent(page, sent, page.locator('#gb-amt'), page.locator('#gb-go'), 'POST /sales/invoices/:id/money-back', { amount_cents: 120000 });
  });
});

test.describe('the Invoices page', () => {
  const menu = async (page: Page, n: string, item: string) => { await page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true').click(); await page.getByRole('menuitem', { name: item }).click(); };
  test('a payment recorded, money given back, and a new amount', async ({ page }) => {
    const sent = await sales(page, '/invoices.html');
    await menu(page, '#0013', 'Record a payment');
    await page.locator('#payHow').selectOption('check');
    await saidThenSent(page, sent, page.locator('#payAmt'), page.locator('#payGo'), 'POST /sales/invoices/:id/payment', { amount_cents: 120000 });
    await expect(page.locator('#payDlg')).toBeHidden();
    sent.length = 0;
    await menu(page, '#0012', 'Give money back');
    await page.locator('#backHow').selectOption('check');
    await saidThenSent(page, sent, page.locator('#backAmt'), page.locator('#backGo'), 'POST /sales/invoices/:id/money-back', { amount_cents: 120000 });
    await expect(page.locator('#backDlg')).toBeHidden();
    sent.length = 0;
    await menu(page, '#0013', 'Change it');
    await saidThenSent(page, sent, page.locator('#editAmt'), page.locator('#editGo'), 'PATCH /sales/invoices/:id', { amount_cents: 120000 });
  });
  test('an invoice’s lines: a wrong one is said on its line; a minus takes money off', async ({ page }) => {
    const sent = await sales(page, '/invoices.html');
    await menu(page, '#0014', 'Change it');
    const price = page.locator('#editLines .el-amt').nth(1);
    await expect(page.locator('#editAmt')).toHaveValue('2000.00');
    await price.fill('60 to 80');
    await expect(page.locator('#editAmt')).toHaveValue('2000.00');   // it was $7,580
    await saidThenSent(page, sent, price, page.locator('#editGo'), 'PATCH /sales/invoices/:id', { amount_cents: 100000, lines: [{ label: 'Website', amount_cents: 150000 }, { label: 'Hosting', amount_cents: -50000 }] }, { right: '-500' });
  });
  test('a line added on Change: its price is asked for, not taken as $0, and a 0 goes through', async ({ page }) => {
    const sent = await sales(page, '/invoices.html');
    await menu(page, '#0014', 'Change it');
    await page.locator('#editAddLine').click();
    const line = page.locator('#editLines .eline').nth(2), price = line.locator('.el-amt');
    await expect(price).toHaveValue('');   // it was drawn with 0.00 already in it
    await line.locator('.el-label').fill('Logo files');
    await press(page, page.locator('#editGo'));
    await saidBeside(page, price, PRICE);
    await expect(price).toBeFocused();
    expect(sent).toEqual([]);   // "Send the corrected copy" is ticked: it went to the customer as $0.00
    await price.fill('0');
    await press(page, page.locator('#editGo'));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'PATCH /sales/invoices/:id', body: { amount_cents: 200000, lines: [{ label: 'Website', amount_cents: 150000 }, { label: 'Hosting', amount_cents: 50000 }, { label: 'Logo files', amount_cents: 0 }] } });
  });
});

test.describe('+ Create', () => {
  const dlg = (page: Page) => page.locator('dialog#dds-cr');
  async function open(page: Page, label: string) {
    const sent = await sales(page, '/pipeline.html', {}, STUDIO);
    await page.locator((page.viewportSize()?.width || 0) < 761 ? '#dds-mbar-create' : '#dds-create').click();
    await dlg(page).locator('.cr-item', { hasText: label }).click();
    await expect(dlg(page).locator('#dds-cr-title')).toHaveText(label);
    await expect(dlg(page).locator('#cr-title, #cr-who').first()).toBeFocused();   // the form puts the keyboard there as it opens
    return sent;
  }
  test('a new deal’s value', async ({ page }) => {
    const sent = await open(page, 'New deal');
    await dlg(page).locator('#cr-title').fill('Oak & Iron');
    await dlg(page).locator('#cr-value').fill('60 to 80');
    await press(page, dlg(page).locator('.cr-go'));
    await saidBeside(page, dlg(page).locator('#cr-value'), NONE);
    await expect(dlg(page).locator('#cr-value')).toBeFocused();
    expect(sent).toEqual([]);
  });
  test('an invoice with an extra line: “free” was $0 on the invoice, and now it is said on its line', async ({ page }) => {
    const sent = await open(page, 'Send an invoice');
    await dlg(page).locator('#cr-who-list [role=option]', { hasText: 'Sam Lee' }).first().click();
    await dlg(page).locator('#cr-amt').fill('700');
    await dlg(page).locator('#cr-addline').click();
    await dlg(page).locator('.cr-ll').first().fill('Logo refresh');
    const extra = dlg(page).locator('.cr-la').first();
    await extra.fill('250');
    await expect(dlg(page).locator('#cr-amt')).toHaveValue('$950');
    for (const typed of ['free', '60 to 80']) {
      await extra.fill(typed);
      await expect(dlg(page).locator('#cr-amt')).toHaveValue('$950');
      await press(page, dlg(page).locator('.cr-go'));
      await saidBeside(page, extra, SAY);
      await expect(extra).toBeFocused();
      expect(sent, typed).toEqual([]);
    }
    await extra.fill('1,200');
    await press(page, dlg(page).locator('.cr-go'));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'POST /sales/deals/:id/invoice', body: { amount_cents: 190000, lines: [{ amount_cents: 70000 }, { label: 'Logo refresh', amount_cents: 120000 }] } });
  });
  test('an invoice with an extra line: a price left empty is asked for on its line, and a 0 goes through', async ({ page }) => {
    const sent = await open(page, 'Send an invoice'), go = dlg(page).locator('.cr-go');
    await dlg(page).locator('#cr-who-list [role=option]', { hasText: 'Sam Lee' }).first().click();
    await dlg(page).locator('#cr-amt').fill('700');
    await dlg(page).locator('#cr-addline').click();
    await dlg(page).locator('.cr-ll').first().fill('Logo refresh');
    const extra = dlg(page).locator('.cr-la').first(), first = dlg(page).locator('#cr-first');
    await press(page, go);
    await saidBeside(page, extra, PRICE);
    await expect(extra).toBeFocused();
    await first.fill('');
    await extra.fill('250');
    await press(page, go);
    await saidBeside(page, first, PRICE);
    expect(sent).toEqual([]);
    await first.fill('700');
    await extra.fill('0');
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ how: 'POST /sales/deals/:id/invoice', body: { amount_cents: 70000, lines: [{ amount_cents: 70000 }, { label: 'Logo refresh', amount_cents: 0 }] } });
  });
});

test.describe('the late fee in Settings', () => {
  test('“10%” is ten percent and “$25” is $25, whichever the menu says, and the menu follows', async ({ page }) => {
    const puts: Body[] = [];
    let now: Body = { industry_key: 'generic', stage_stale_days: { lead: 7, qualified: 10, proposal: 14, contract: 7 }, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 };
    await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Example Studio' } }, '/settings': { data: now }, '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
    await page.route((u) => u.pathname.endsWith('/presence/settings'), (route) => {
      if (route.request().method() !== 'PUT') return route.fulfill(json({ data: now }));
      const body = route.request().postDataJSON() as Body; puts.push(body); now = { ...now, ...body };
      return route.fulfill(json({ data: now }));
    });
    await page.goto('/settings.html');
    const box = page.locator('#f-latevalue'), mode = page.locator('#f-latemode'), say = page.locator('#fs-f-latevalue');
    await expect(box).toHaveValue('25.00');
    await box.fill('10%');   // it was a flat $10
    await box.press('Tab');
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toMatchObject({ late_fee_mode: 'percent', late_fee_value: 10 });
    await expect(mode).toHaveValue('percent');
    await box.fill('$1,200');
    await box.press('Tab');
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]).toMatchObject({ late_fee_mode: 'flat', late_fee_value: 120000 });
    await expect(mode).toHaveValue('flat');
    await box.fill('25 to 50');
    await box.press('Tab');
    await expect(say).toHaveText(SAY);
    expect(puts).toHaveLength(2);
  });
});

test.describe('the sales tax rate in Settings (builder item 839)', () => {
  test('“9.5%” is 9.5, and “1 to 2” is said, not saved as 12', async ({ page }) => {
    const puts: Body[] = [];
    let now: Body = { industry_key: 'generic', late_fee_mode: 'off', late_fee_value: 0, late_fee_days: 7, invoice_tax_rate: 0 };
    await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Example Studio' } }, '/settings': { data: now }, '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
    await page.route((u) => u.pathname.endsWith('/presence/settings'), (route) => {
      if (route.request().method() !== 'PUT') return route.fulfill(json({ data: now }));
      const body = route.request().postDataJSON() as Body; puts.push(body); now = { ...now, ...body };
      return route.fulfill(json({ data: now }));
    });
    await page.goto('/settings.html');
    const box = page.locator('#f-taxrate'), say = page.locator('#fs-f-taxrate');
    for (const typed of ['1 to 2', 'ten', '$9', '45']) {
      await box.fill(typed);
      await box.press('Tab');
      await expect(say, typed).toContainText('Enter a rate from 0 to 30, like 9.5.');
    }
    expect(puts).toEqual([]);
    await box.fill('9.5%');
    await box.press('Tab');
    await expect.poll(() => puts.map((p) => p.invoice_tax_rate)).toEqual([9.5]);
  });
});

test.describe('it reads well', () => {
  const PLACES: Array<[string, (page: Page) => Promise<string>]> = [
    ['an estimate with three wrong boxes', async (page) => {
      await sales(page, BILLING);
      await page.locator('#estSec').getByRole('button', { name: '+ Estimate' }).click();
      const form = page.locator('#estForm');
      if (await form.locator('.pl-pick').count()) await form.locator('.pl-pick').first().selectOption('__custom__');
      await form.getByLabel('Line item').first().fill('Website');
      await form.getByLabel('Price each in dollars').first().fill('60 to 80');
      await form.getByLabel('Discount type').selectOption('fixed');
      await form.getByLabel('Discount amount').fill('a tenth');
      await form.getByLabel('Tax percent').fill('9,5');
      await press(page, form.getByRole('button', { name: 'Save draft' }));
      return '#estForm';
    }],
    ['a payment on the record', async (page) => {
      await sales(page, RECORD, { invoices: [INVOICES[0]] });
      await page.locator(`#tabbody tr[data-inv-row="${OPEN}"]`).getByRole('button', { name: 'Record payment' }).click();
      await page.locator('#pf-amt').fill('half');
      await press(page, page.locator('#pf-go'));
      return '#payhost';
    }],
    ['a new amount on the Invoices page', async (page) => {
      await sales(page, '/invoices.html');
      await page.getByRole('button', { name: 'More for invoice #0014' }).locator('visible=true').click();
      await page.getByRole('menuitem', { name: 'Change it' }).click();
      await page.locator('#editLines .el-amt').first().fill('free');
      await press(page, page.locator('#editGo'));
      return '#editDlg';
    }],
  ];
  for (const scheme of ['light', 'dark'] as const) for (const [name, open] of PLACES) test(`${name}, in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const where = await open(page);
    await expect(page.locator('.dds-why').locator('visible=true').first()).toBeVisible();
    await animationsDone(page);
    // the words push nothing off the side, on the page or in the form. The page is measured with and without them: on an iPad
    // the Invoices page's own table is wider than its room
    const wider = await page.evaluate((at) => {
      const whys = [...document.querySelectorAll<HTMLElement>('.dds-why')], over = () => [document.documentElement, document.querySelector(at)!].map((e) => e.scrollWidth - e.clientWidth), withThem = over();
      whys.forEach((w) => { w.style.display = 'none'; });
      const without = over();
      whys.forEach((w) => { w.style.display = ''; });
      return withThem.map((n, i) => n - without[i]);
    }, where);
    expect(wider, 'the words push nothing off the side').toEqual([0, 0]);
    const { violations } = await new AxeBuilder({ page }).include(where).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  });
});
