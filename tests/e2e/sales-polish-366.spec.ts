import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { headerAction } from './helpers/page-header';
import { pinClock } from './helpers/clock';

// Sales item 366 (the Dec 13 review): seven small slips in words and for screen readers. What a person
// gets from each is checked here, all but one: sending an agreement that was taken back says so since
// sales item 358 (tests/presence/sales_slips_358_test.mjs). Made-up names only.
const PRIYA = 'cccccccc-0000-4000-8000-0000000003a2', ANA = 'cccccccc-0000-4000-8000-0000000003a1';
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const ctx = (scope: unknown = null) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope } });
const CUSTOMERS = { data: [
  { client_id: 'c-harbor', name: 'Harbor Bakery', person_name: 'Ana Ruiz', email: 'ana@harbor.example', project_id: 'p1', project_name: 'Website', status: 'active', customer_site_id: 's-harbor', open_support: 2, project_count: 1 },
  { client_id: 'c-finch', name: 'Blue Finch', person_name: '', email: 'hello@finch.example', project_id: 'p2', project_name: 'Booking', status: 'active', customer_site_id: null, open_support: 0, project_count: 3 },
] };
const PEOPLE = { data: [
  { id: ANA, name: 'Ana Ruiz', email: 'ana@harbor.example', phone: '(818) 555-0142', company: 'Harbor Bakery', job_title: 'Owner', client_id: 'c-harbor', tags: ['VIP'], updated_at: '2026-01-05T17:00:00Z' },
  { id: PRIYA, name: 'Priya Shah', email: 'priya@shah.example', phone: '', company: 'Shah Florist', client_id: null, tags: [], updated_at: '2026-01-04T17:00:00Z' },
] };
const API = { '/portal/context': ctx(), '/studio/customers': CUSTOMERS, '/sales/contacts': PEOPLE, '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/crm/record': { data: { identity: {}, header: {}, highlights: {}, sections: {} } }, '/crm/activity': { data: { items: [], upcoming: [] } } };
const show = (page: Page, list: string, how: 'table' | 'cards') =>
  page.addInitScript(([k, v]) => { try { localStorage.setItem('dds-display:' + k, v); } catch { /* denied */ } }, [list, how]);
const heading = (page: Page) => page.locator('#cprev').getByRole('heading', { level: 2 });
// the record a contact opens, answered here so the test sees only where the press went
const stopAtRecord = (page: Page) => page.route(/\/crm\.html\?/, (r: Route) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Record</title>' }));

test.beforeEach(({ page }) => pinClock(page));

test.describe('sales item 366: a row reads as a row, and its own button opens it', () => {
  test('Customers: every cell is read, and the name is the button that opens the preview and gets the focus back', async ({ page }) => {
    await installApp(page, { api: API });
    await show(page, 'customers', 'table');
    await page.goto('/customers.html');
    const row = page.getByRole('row', { name: /Harbor Bakery.*Ana Ruiz.*ana@harbor\.example.*2 requests/ });
    await expect(row).toBeVisible();
    const open = row.getByRole('button', { name: 'Preview Harbor Bakery' });
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText('Harbor Bakery');
    await page.keyboard.press('Escape');
    await expect(page.locator('#cprev')).toBeHidden();
    await expect(open).toBeFocused();
    // a press anywhere else on the row still opens it, once
    await row.getByText('2 requests').click();
    await expect(heading(page)).toHaveText('Harbor Bakery');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  });

  test('People: every cell is read, and the preview has its own button beside the name’s link', async ({ page }, info) => {
    await installApp(page, { api: API });
    await page.goto('/customers.html?tab=people');
    const row = page.locator(`tr[data-person="${PRIYA}"]`);
    const open = page.getByRole('row', { name: /Priya Shah.*Shah Florist.*Not yet/ }).getByRole('button', { name: 'Preview Priya Shah' });
    await expect(open).toHaveCount(1);
    await row.getByRole('link', { name: 'Priya Shah' }).focus();
    if (info.project.name === 'desktop-chromium') {   // Safari's Tab passes over links and buttons unless its setting is on
      await page.keyboard.press('Tab');
      await expect(open).toBeFocused();
      // the whole row shows where the keyboard is, as it did
      await expect.poll(() => row.evaluate((tr) => getComputedStyle(tr).outlineStyle)).toBe('solid');
    } else await open.focus();
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText('Priya Shah');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await row.locator('td[data-col="customer"]').click();
    await expect(heading(page)).toHaveText('Priya Shah');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  });

  test('Contacts, as a table: every cell is read, and the name is the button that opens them', async ({ page }) => {
    await installApp(page, { api: API });
    await stopAtRecord(page);
    await show(page, 'contacts', 'table');
    await page.goto('/contacts.html');
    const row = page.getByRole('row', { name: /Ana Ruiz.*Owner.*Harbor Bakery.*ana@harbor\.example.*VIP/ });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Open Ana Ruiz' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(new RegExp(`/crm\\.html\\?contact=${ANA}&tab=details`));
    await page.goBack();
    await page.locator(`tr[data-open="${PRIYA}"]`).getByText('Shah Florist').click();   // a press anywhere else on the row
    await page.waitForURL(new RegExp(`/crm\\.html\\?contact=${PRIYA}&tab=details`));
  });

  test('Contacts, as cards: the email, Edit and Delete in a card can be reached, not folded into one button', async ({ page }) => {
    await installApp(page, { api: API });
    await stopAtRecord(page);
    await show(page, 'contacts', 'cards');
    await page.goto('/contacts.html');
    const card = page.locator(`.c[data-open="${PRIYA}"]`);
    await expect(card.getByRole('button', { name: 'Open Priya Shah' })).toBeVisible();
    // a button can hold nothing a person could press: a screen reader never gets to what is inside one
    const r = await new AxeBuilder({ page }).include('#listZone').withRules(['nested-interactive']).analyze();
    expect(r.violations.flatMap((v) => v.nodes.map((n) => n.target))).toEqual([]);
    await card.getByRole('button', { name: 'Open Priya Shah' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(new RegExp(`/crm\\.html\\?contact=${PRIYA}&tab=details`));
    await page.goBack();
    await card.getByText('Shah Florist').click();   // a press anywhere else on the card
    await page.waitForURL(new RegExp(`/crm\\.html\\?contact=${PRIYA}&tab=details`));
  });

  // Safari's Tab passes over a plain button unless a setting is on, and stops on one that asks for it, as the rows themselves did
  test('pressing Tab stops on a person’s name, in Safari’s engine too', async ({ page }) => {
    await installApp(page, { api: API });
    for (const [url, list, how, name] of [
      ['/customers.html', 'customers', 'table', 'Preview Harbor Bakery'], ['/customers.html?tab=people', 'customers', 'table', 'Preview Ana Ruiz'],
      ['/contacts.html', 'contacts', 'table', 'Open Ana Ruiz'], ['/contacts.html', 'contacts', 'cards', 'Open Ana Ruiz'],
    ] as Array<[string, string, 'table' | 'cards', string]>) {
      await show(page, list, how);
      await page.goto(url);
      const open = page.getByRole('button', { name, exact: true });
      await expect(open).toHaveCount(1);
      await page.getByRole('main').getByLabel(/^Search (customers|people|contacts)$/).focus();
      const been: string[] = [];
      for (let n = 0; n < 24 && been.at(-1) !== name; n++) { await page.keyboard.press('Tab'); been.push(await page.evaluate(() => { const e = document.activeElement; return e?.getAttribute('aria-label') || e?.textContent?.trim().slice(0, 40) || e?.tagName || ''; })); }
      expect(been, `${url} as ${how}`).toContain(name);
      await expect(open).toBeFocused();
    }
  });

  test('Contacts: each of your own fields says which box is which', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/contacts/fields': { data: [{ key: 'referred_by', label: 'Referred by', type: 'text' }, { key: 'size', label: 'Size', type: 'select', choices: ['Small', 'Large'] }] } } });
    await page.goto('/contacts.html');
    await (await headerAction(page, '#manageFields')).click();
    const box = page.getByRole('dialog', { name: 'Custom fields' });
    const one = box.getByRole('group', { name: 'Field 1' }), two = box.getByRole('group', { name: 'Field 2' });
    await expect(one.getByRole('textbox', { name: 'Field name', exact: true })).toHaveValue('Referred by');
    await expect(one.getByRole('combobox', { name: 'Field type', exact: true })).toHaveValue('text');
    await expect(two.getByRole('textbox', { name: 'Choices, separated by commas', exact: true })).toHaveValue('Small, Large');
    await expect(two.getByRole('button', { name: 'Remove Size', exact: true })).toBeVisible();
    // a new one is next in line, and taking the first away moves the rest up
    await box.getByRole('button', { name: '+ Add a field' }).click();
    await expect(box.getByRole('group', { name: 'Field 3' }).getByRole('button', { name: 'Remove this field', exact: true })).toBeVisible();
    await one.getByRole('button', { name: 'Remove Referred by' }).click();
    await expect(box.getByRole('group')).toHaveCount(2);
    await expect(one.getByRole('textbox', { name: 'Field name', exact: true })).toHaveValue('Size');
  });
});

// Builder item 896: on a phone the customer's name was drawn over the person's, and took the presses meant for it
test.describe('builder item 896: on a phone, a person and their customer each have a line', () => {
  const LONG = 'Harbor and Quill Family Dental Practice of Burbank and Glendale', EMAIL = 'maximiliana.konstantinopoulou@averylongdomainname.example';
  const at = (n: number) => `cccccccc-0000-4000-8000-00000000090${n}`;
  const person = (n: number, name: string, over = {}) => ({ id: at(n), name, email: `p${n}@people.example`, phone: '', company: '', client_id: null, tags: [], updated_at: '2026-01-05T17:00:00Z', ...over });
  const people = [person(1, 'Priya Shah', { client_id: 'c-long', company: LONG }), person(2, 'Robin Vale', { client_id: 'c-harbor', company: 'Harbor Bakery Wholesale' }), person(3, 'Sam Lee', { company: 'Quill & Fern' }), person(4, EMAIL, { client_id: 'c-harbor' }), person(5, 'Bartholomew Featherstonehaugh-Cholmondeley the Younger')];
  const api = { ...API, '/studio/customers': { data: [...CUSTOMERS.data, { ...CUSTOMERS.data[0], client_id: 'c-long', name: LONG, customer_site_id: 's-long' }] }, '/sales/contacts': { data: people } };

  test('long names never lie over each other, each gets its own presses, and nothing runs off the side', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApp(page, { api });
    await page.goto('/customers.html?tab=people');
    await expect(page.locator('tr[data-person]')).toHaveCount(people.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page is no wider than the phone').toBeLessThanOrEqual(0);
    for (const [n, name, customer] of [[1, 'Priya Shah', LONG], [2, 'Robin Vale', 'Harbor Bakery'], [4, EMAIL, 'Harbor Bakery']] as Array<[number, string, string]>) {
      const row = page.locator(`tr[data-person="${at(n)}"]`), who = row.getByRole('link', { name, exact: true }), their = row.getByRole('link', { name: `${customer} ↗`, exact: true });
      await who.scrollIntoViewIfNeeded();
      const a = (await who.boundingBox())!, b = (await their.boundingBox())!;
      expect(b.y, `${customer} is under ${name}`).toBeGreaterThanOrEqual(a.y + a.height - 1);
      expect(Math.abs(b.x - a.x), 'and starts where the name does').toBeLessThanOrEqual(1);
      // what a finger meets in the middle of each line of each name is that name
      for (const l of [who, their]) expect(await l.evaluate((e) => [...e.getClientRects()].every((r) => e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))))).toBe(true);
    }
    // said once: the business under a person's name is left out when it is the customer's own name, and kept when it isn't
    await expect(page.locator(`tr[data-person="${at(1)}"]`).getByText(LONG).filter({ visible: true })).toHaveCount(1);
    await expect(page.locator(`tr[data-person="${at(2)}"]`).getByText('Harbor Bakery Wholesale')).toBeVisible();
    // someone who isn't a customer yet still says so beside their name, however long it is
    for (const n of [3, 5]) {
      const row = page.locator(`tr[data-person="${at(n)}"]`), a = (await row.getByRole('link').first().boundingBox())!, b = (await row.getByText('Not yet').boundingBox())!;
      expect(b.x).toBeGreaterThan(a.x + a.width - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(390);
    }
  });

  test('on a computer the table is as it was: the business under the name, the customer in its own column', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'the phone has no columns');
    await installApp(page, { api });
    await page.goto('/customers.html?tab=people');
    const row = page.locator(`tr[data-person="${at(1)}"]`);
    await expect(row.locator('td[data-col="name"]').getByText(LONG)).toBeVisible();
    await expect(row.locator('td[data-col="customer"]').getByRole('link', { name: `${LONG} ↗` })).toBeVisible();
  });
});

test.describe('sales item 366: links and words that say what they do', () => {
  const DASH = { data: { period: 'this_month', generated_at: '2026-07-17T14:14:00Z', website: { traffic: null, search: null },
    sales: { pipeline: null, won: null, enquiries: null, support: null, recent_wins: [], invoices: { paid_cents: 270000, sent_cents: 90000, overdue_cents: 25000, outstanding_cents: 115000, paid_count: 3, sent_count: 1, overdue_count: 1 } } } };
  // the card is on a business's own Analytics, and on a studio's when it looks inside one client
  test('Analytics: View invoices opens Invoices', async ({ page }) => {
    await installApp(page, { api: { '/analytics/dashboard': DASH, '/sales/invoices': { data: { today: '2026-07-17', partial: false, items: [], totals: {} } } } });
    await page.goto('/analytics.html');
    await page.getByRole('link', { name: 'View invoices' }).click();
    await page.waitForURL(/\/invoices\.html$/);
  });
  test('Analytics, inside one client: View invoices opens their own invoices, on their record', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': ctx({ site_id: CLIENT, name: 'Harbor Bakery' }), '/analytics/dashboard': DASH } });
    await page.goto(`/analytics.html?client=${CLIENT}`);
    await expect(page.getByRole('link', { name: 'View invoices' })).toHaveAttribute('href', `/crm.html?tab=billing&client=${CLIENT}`);
  });

  test('An email’s “Tell me when it’s opened” says a mail app can open it by itself', async ({ page }) => {
    const info = { data: { to: { name: 'Priya Shah', email: 'priya@shah.example' }, business: 'Shah Florist', first_name: 'Priya', files_max: 5, track_opens: true, stopped: null, unsubscribed: false, as: 'Bright Pixel Studio', from: 'hello@example.test', replies: 'inbox', reply_to: '' } };
    await installApp(page, { api: { ...API, '/sales/email': info, '/service/saved-replies': { data: { replies: [] } }, '/assets': { data: { assets: [] } },
      '/crm/record': { data: { identity: { contact_id: PRIYA, deal_id: null, client_id: null, customer_site_id: null, project_id: null }, header: { name: 'Priya Shah', company: 'Shah Florist', email: 'priya@shah.example', phone: '', status: 'contact' },
        highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: PRIYA } } } } });
    await page.goto(`/crm.html?contact=${PRIYA}&tab=activity`);
    const tick = page.locator('#emBox').getByRole('checkbox', { name: 'Tell me when it’s opened' });
    await expect(tick).toBeVisible();
    await expect(tick).toHaveAccessibleDescription('Some mail apps open every email by themselves, so an opened mark isn’t proof they read it.');
    await expect(page.locator('#emBox').getByText('Some mail apps open every email by themselves')).toBeVisible();
  });

  test('Make an image has the name of the button that opens it, and search still knows the old name', async ({ page }) => {
    await installApp(page, { api: { ...API, '/visual/kinds': { data: { available: true, kinds: [{ kind: 'hero', label: 'Page banner', purpose: 'The wide image across the top of a page.', width: 1600, height: 900, aspect: '16:9' }] } }, '/visual/plans': { data: [] } } });
    await page.goto('/visual-studio.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Make an image');
    await expect(page).toHaveTitle(/^Make an image/);
    await expect(page.getByRole('button', { name: 'Make 3 options' })).toBeVisible();
    expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/visual studio/i);
    for (const typed of ['make an image', 'visual studio']) {
      await page.keyboard.press('Control+k');
      const pal = page.locator('.dds-palette');
      await pal.locator('input').fill(typed);
      await expect(pal.getByRole('option').first()).toContainText('Make an image');
      await expect(pal).not.toContainText('Visual Studio');
      await page.keyboard.press('Escape');
      await expect(pal).toBeHidden();
    }
  });

  // the review read "printed" in the heading Print and Download share; the spreadsheet never carries that heading
  test('a downloaded list starts with its columns and never says printed', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/tasks': { data: { tasks: [{ id: 't1', title: 'Call Ana', due: '2026-07-20', for: 'me', context: '', kind: 'mine' }], done: [], today: '2026-07-17' } } } });
    const csvOf = async (path: string) => {
      await page.goto(path);
      const [file] = await Promise.all([page.waitForEvent('download'), (await headerAction(page, '#dlBtn')).click()]);
      return readFileSync(await file.path() as string, 'utf8').replace(/^﻿/, '');
    };
    const people = await csvOf('/contacts.html');
    expect(people.split('\r\n')[0]).toBe('Name,Company,Email,Phone,Tags');
    expect(people).toContain('Ana Ruiz');
    expect(people).not.toMatch(/printed/i);
  });
});
