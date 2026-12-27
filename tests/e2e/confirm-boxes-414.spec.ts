import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, WALK_NOW } from './helpers/clock';
import { misfits } from './helpers/fit-walk';
import { CONTACTS_API, CUSTOMERS_API } from './tap-targets-98.fixtures';
import { PIPELINE_98 } from './tap-targets-98.pipeline-phone-numbers';

// ── Sales item 414 (Dec 22 2026): a box never cuts off the safe answer ──
// Removing a contact asked with "Keep them" and "Remove Burbank Family Dental Care". The red button repeated the
// whole name on one line, the row couldn't wrap, and "Keep them" slid out of the box on the left: on a phone from
// about 20 letters, on a computer from about 35. The name is in the title, so the button says "Remove them" now.
// Every box shares one rule for the rest (shell.css): its row of buttons wraps, a button that has to carry a name
// wraps its words, and a name with nowhere to break breaks. These open the boxes that carry somebody's name, with
// names that get longer, and hold each button and link to being wholly inside the box. The names are invented.

const NAMES = [
  'Burbank Family Dental Care',
  'Whitcombe & Featherstonehaugh Landscape Architecture and Garden Design',
  'accounts.department@whitcombe-and-featherstonehaugh-landscape.example',   // somebody saved with an email and no name
];
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const asked = (path: string) => (u: URL) => u.pathname.endsWith('/functions/v1/presence' + path);

/** What doesn't fit in this box, at each width: every phone's on the phone, the window as it is anywhere else. */
async function cut(page: Page, box: string, who: string): Promise<string[]> {
  const was = page.viewportSize()!, wrong: string[] = [];
  for (const width of was.width < 500 ? [430, 375, 320] : [was.width]) {
    await page.setViewportSize({ width, height: was.height });
    for (const f of await misfits(page, box)) wrong.push(`${who}, ${width} wide: ${f}`);
    // the box may slide down to the rest of itself, never sideways
    const slides = await page.locator(box).evaluate((d) => [d, ...Array.from(d.querySelectorAll('*'))].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).reduce((n, e) => Math.max(n, e.scrollWidth - e.clientWidth), 0));
    if (slides > 1) wrong.push(`${who}, ${width} wide: the box slides ${slides} px sideways`);
  }
  await page.setViewportSize(was);
  return wrong;
}

test.describe('sales 414: a box that names somebody keeps every button inside it', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, WALK_NOW); });

  test('removing a contact: “Keep them” and “Remove them” are whole, however long the name', async ({ page }) => {
    let name = NAMES[0];
    await installApp(page, { api: CONTACTS_API as never });
    await page.route(asked('/sales/contacts/ct-1'), (route: Route) => route.request().method() !== 'DELETE' ? route.fallback()
      : /confirm=1/.test(route.request().url()) ? route.fulfill(json(502, { error: 'write_failed', message: 'The change didn’t reach the database (502). Nothing was deleted.' }))
        : route.fulfill(json(409, { error: 'confirm', name, items: ['1 deal', '1 signed agreement'], message: `${name} has history here. It stays, and nothing is deleted with them.` })));
    await page.goto('/contacts.html');
    const box = page.locator('#delDlg'), wrong: string[] = [];
    for (name of NAMES) {
      await page.locator('[data-del="ct-1"]:visible').first().click();
      await expect(box.getByRole('heading')).toHaveText(`Remove ${name}?`);   // the title names them, whole
      await expect(box).toHaveAccessibleName(`Remove ${name}?`);   // and a screen reader hears it as the box opens
      await expect(box.getByRole('button', { name: 'Keep them' })).toBeVisible();
      wrong.push(...await cut(page, '#delDlg', name));
      const go = (await box.locator('#del-go').textContent())!;
      if (go !== 'Remove them') wrong.push(`${name}: the red button says “${go}”`);
      await box.locator('#del-go').click();   // it doesn't go through: the reason is shown, and both answers stay
      await expect(box.getByRole('alert')).toContainText('was NOT removed');
      await expect(box.locator('#del-go')).toHaveText('Try again');
      wrong.push(...await cut(page, '#delDlg', `${name}, after it failed`));
      await box.locator('#del-cancel').click();
      await expect(box).toBeHidden();
    }
    expect(wrong).toEqual([]);
  });

  test('Add a contact, with an email somebody already has', async ({ page }) => {
    const wrong: string[] = [];
    let name = NAMES[0];
    await installApp(page, { api: CONTACTS_API as never });
    await page.route(asked('/sales/contacts'), (route: Route) => route.request().method() !== 'POST' ? route.fallback()
      : route.fulfill(json(409, { error: 'email_taken', match: { id: 'ct-2', name, email: NAMES[2], phone: '(818) 555-0170', company: name }, message: 'Someone has that email.' })));
    await page.goto('/contacts.html');
    for (name of NAMES) {
      await page.locator('#new').click();
      await page.locator('#c-name').fill('Proposal Tester');
      await page.locator('#c-email').fill('tester@example.com');
      wrong.push(...await cut(page, '#newDlg', 'the form itself'));
      await page.locator('#c-add').click();
      await expect(page.locator('#same-open')).toHaveText(`Open ${name}`);   // the name stays on this one: item 268 chose that
      wrong.push(...await cut(page, '#dupeDlg', name));
      await page.locator('#same-other').click();
      await page.locator('#c-cancel').click();
      await expect(page.locator('#newDlg')).toBeHidden();
    }
    expect(wrong).toEqual([]);
  });

  test('Add a customer, with an email somebody already has', async ({ page }) => {
    const wrong: string[] = [];
    let name = NAMES[0];
    await installApp(page, { api: { ...CUSTOMERS_API, 'POST /sales/contacts': () => ({ data: { id: 'ct-2' }, deduped: true, added: ['phone', 'company'], kept: ['name'] }) } as never });
    await page.route(asked('/sales/people/check'), (route: Route) => route.fulfill(json(200, { data: { matches: [{ id: 'ct-2', name, email: NAMES[2], phone: '(818) 555-0170', reasons: ['same email'] }] } })));
    await page.goto('/customers.html');
    const box = page.locator('#custDlg');
    for (name of NAMES) {
      await page.locator('#addCust').click();
      await expect(box).toBeVisible();
      await page.locator('#cu-name').fill('Proposal Tester');
      await page.locator('#cu-email').fill(NAMES[2]);
      wrong.push(...await cut(page, '#custDlg', 'the form itself'));
      await page.locator('#cu-submit').click();
      await expect(page.locator('#cust-same').getByRole('link', { name: `Open ${name}` })).toHaveText('Open');   // it reads “Open”, beside the name (sales 377)
      wrong.push(...await cut(page, '#custDlg', name));
      await page.locator('#cu-same-add').click();
      await expect(page.locator('#cu-open')).toHaveText(`Open ${name}`);
      wrong.push(...await cut(page, '#custDlg', `${name}, once added`));
      await page.locator('#cu-close').click();
      await expect(box).toBeHidden();
    }
    expect(wrong).toEqual([]);
  });

  test('New deal, for somebody who may be saved already', async ({ page }) => {
    const wrong: string[] = [];
    await installApp(page, { api: { ...PIPELINE_98, '/sales/people/check': { data: { matches: NAMES.map((name, i) => ({ id: `ct-${i}`, name, email: '', phone: '(818) 555-0170', reasons: ['same phone'] })) } } } as never });
    await page.goto('/pipeline.html');
    await page.locator('#newDeal').click();
    await page.locator('#f-title').fill('Shop refresh');
    await page.locator('#f-phone').fill('(818) 555-0170');
    wrong.push(...await cut(page, '#formDlg', 'the form itself'));
    await page.locator('#formDlg').getByRole('button', { name: 'Create deal' }).click();
    await expect(page.locator('#f-same').getByRole('button', { name: `Use ${NAMES[2]}` })).toBeVisible();
    wrong.push(...await cut(page, '#formDlg', 'three it could be'));
    expect(wrong).toEqual([]);
  });

  test('the shared question box, asked about a long name or a long email', async ({ page }) => {
    const wrong: string[] = [];
    await installApp(page, { api: CONTACTS_API as never });
    await page.goto('/contacts.html');
    await expect(page.locator('#new')).toBeVisible();
    for (const name of NAMES) {
      await page.evaluate((name) => { void (window as unknown as { ddsConfirm: (o: unknown) => Promise<boolean> }).ddsConfirm({ title: `Send the invoice to ${name}?`, text: `${name} gets an email with the way to pay.`, yes: `Send it to ${name}`, no: 'Keep it as a draft', danger: true }); }, name);
      await expect(page.locator('.dds-dlg .ask-ok')).toHaveText(`Send it to ${name}`);
      wrong.push(...await cut(page, '.dds-dlg', name));
      await page.locator('.dds-dlg .ask-cancel').click();
      await expect(page.locator('.dds-dlg')).toHaveCount(0);
    }
    expect(wrong).toEqual([]);
  });
});
