import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';

// Sales items from the full hands-on test of Nov 30 2026, the rest of the fix-first ones:
//   268  adding a person whose email is already saved says whose it is, and offers Open them,
//        Add these details to them, or Use another email (Contacts and Add a customer)
// Every name, address and number is made up.

type Body = Record<string, any>;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ERIC = { id: 'ct-268', name: 'Eric Test', email: 'eric.test@example.com', phone: '', phone2: '', company: '', job_title: '', tags: ['client'], updated_at: '2026-11-01T00:00:00Z' };

// ── 268 on Contacts ──
async function contactsWorld(page: Page) {
  const posts: Body[] = [];
  await installApp(page, { api: { '/portal/context': STUDIO_CTX } });
  await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?.*)?$/, (route: Route) => {
    const r = route.request();
    if (r.method() !== 'POST') return route.fulfill(json({ data: [ERIC], total: 1, limit: 100, offset: 0 }));
    const b = r.postDataJSON(); posts.push(b);
    if (b.same_email === 'ask') return route.fulfill(json({ error: 'email_taken', match: ERIC, message: 'This email belongs to Eric Test.' }, 409));
    if (b.same_email === 'add') return route.fulfill(json({ data: { ...ERIC, phone: b.phone, company: b.company }, deduped: true, added: ['phone', 'company', 'tags'], kept: ['name'] }));
    return route.fulfill(json({ data: { id: 'new-1', ...b } }, 201));
  });
  await page.route(/\/functions\/v1\/presence\/sales\/contacts\/ct-268$/, (route: Route) => route.fulfill(json({ data: { contact: { ...ERIC, address: {}, found_via: '', custom: {} }, deals: [], timeline: [], custom_fields: [] } })));
  await page.goto('/contacts.html');
  await page.locator('#new').click();
  const dlg = page.locator('#newDlg');
  await dlg.locator('#c-name').fill('Proposal Tester');
  await dlg.locator('#c-email').fill('eric.test@example.com');
  await dlg.locator('#c-phone').fill('(818) 555-0170');
  await dlg.locator('#c-company').fill('Tester Co');
  await dlg.locator('#c-add').click();
  return { posts, dlg, same: page.locator('#dupeDlg') };
}

test.describe('268: an email someone already has is said out loud, never quietly folded in', () => {
  test('Contacts: it names whose email it is; Add these details to them says what went on and what stayed', async ({ page }) => {
    const { posts, same } = await contactsWorld(page);
    await expect(same).toBeVisible();
    await expect(same.locator('h3')).toHaveText('This email belongs to Eric Test');
    await expect(same).toContainText('eric.test@example.com is saved on Eric Test.');
    await expect(same.getByRole('button', { name: 'Add as new anyway' })).toHaveCount(0);
    expect(posts[0]).toMatchObject({ name: 'Proposal Tester', email: 'eric.test@example.com', same_email: 'ask' });
    await same.getByRole('button', { name: 'Add these details to them' }).click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]).toMatchObject({ name: 'Proposal Tester', email: 'eric.test@example.com', phone: '(818) 555-0170', company: 'Tester Co', same_email: 'add' });
    const t = page.locator('.dds-toast').filter({ hasText: 'Added to Eric Test' });
    await expect(t).toHaveText(/Added to Eric Test: the phone, company and tags\. Their own name stayed\./);
    await expect(t).not.toHaveClass(/err/);
    await expect(page.locator('#newDlg')).toBeHidden();
  });

  test('Contacts: Use another email goes back with everything typed, in the email box', async ({ page }) => {
    const { posts, dlg, same } = await contactsWorld(page);
    await same.getByRole('button', { name: 'Use another email' }).click();
    await expect(same).toBeHidden();
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('#c-email')).toBeFocused();
    await expect(dlg.locator('#c-name')).toHaveValue('Proposal Tester');
    await expect(dlg.locator('#c-phone')).toHaveValue('(818) 555-0170');
    await expect(dlg.locator('#c-company')).toHaveValue('Tester Co');
    expect(posts).toHaveLength(1);
  });

  test('Contacts: Open carries their name, and opens them', async ({ page }) => {
    const { posts, same } = await contactsWorld(page);
    await same.getByRole('button', { name: 'Open Eric Test' }).click();
    await page.waitForURL(/\/crm\.html\?contact=ct-268&tab=details/);   // their own record, as the button says
    expect(posts).toHaveLength(1);
  });

  // ── 268 on Add a customer ──
  async function customerWorld(page: Page, answer?: Body) {
    const saves: Body[] = [], posts: Body[] = [];
    await installApp(page, { api: {
      '/studio/customers': { data: [] },
      'POST /sales/customers': (b: Body) => { saves.push(b); return answer || { data: { client_id: 'abababab-0000-4000-8000-000000000268', mode: 'save', saved: true } }; },
      'POST /sales/contacts': (b: Body) => { posts.push(b); return { data: { ...ERIC, phone: b.phone }, deduped: true, added: ['phone', 'company'], kept: ['name'] }; },
    } });
    return { saves, posts };
  }
  test('Add a customer: the same email offers Open them, Add these details or Use another email, never Add as new', async ({ page }) => {
    const { saves, posts } = await customerWorld(page);
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/people/check'), (route: Route) => route.fulfill(json({ data: { matches: [{ id: ERIC.id, name: 'Eric Test', email: ERIC.email, reasons: ['same email'], score: 1 }] } })));
    await page.goto('/customers.html');
    await page.locator('#addCust').click();
    await page.locator('#cu-name').fill('Proposal Tester');
    await page.locator('#cu-biz').fill('Tester Co');
    await page.locator('#cu-email').fill(ERIC.email);
    await page.locator('#cu-phone').fill('(818) 555-0170');
    await page.locator('#cu-submit').click();
    const same = page.locator('#cust-same');
    await expect(same.locator('h3')).toHaveText('This email belongs to Eric Test');
    await expect(same.getByRole('button', { name: 'Add as new anyway' })).toHaveCount(0);
    await expect(same.getByRole('link', { name: 'Open Eric Test' })).toHaveAttribute('href', `/crm.html?contact=${ERIC.id}`);
    // Use another email: back, with what was typed, in the email box
    await same.getByRole('button', { name: 'Use another email' }).click();
    await expect(page.locator('#cu-email')).toBeFocused();
    await expect(page.locator('#cu-biz')).toHaveValue('Tester Co');
    await page.locator('#cu-submit').click();
    await same.getByRole('button', { name: 'Add these details to them' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toMatchObject({ email: ERIC.email, name: 'Proposal Tester', phone: '(818) 555-0170', company: 'Tester Co', same_email: 'add' });
    const done = page.locator('#cust-done');
    await expect(done.locator('h3')).toHaveText('Added to Eric Test');
    await expect(done).toContainText('Added to Eric Test: the phone and business name. Their own name stayed.');
    await expect(done.getByRole('link', { name: 'Open Eric Test' })).toHaveAttribute('href', `/crm.html?contact=${ERIC.id}`);
    expect(saves).toEqual([]);   // no customer was made from another customer's email
  });

  test('Add a customer: if the server says the email is another customer’s, the box names them and so does Open', async ({ page }) => {
    await customerWorld(page, { data: { mode: 'save', connected: true, created: false, client_id: 'abababab-0000-4000-8000-000000000268', name: 'Eric Test' } });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/people/check'), (route: Route) => route.fulfill(json({ data: { matches: [] } })));
    await page.goto('/customers.html');
    await page.locator('#addCust').click();
    await page.locator('#cu-name').fill('Proposal Tester');
    await page.locator('#cu-email').fill(ERIC.email);
    await page.locator('#cu-submit').click();
    const done = page.locator('#cust-done');
    await expect(done.locator('h3')).toHaveText('This email belongs to Eric Test');
    await expect(done).toContainText('Eric Test is already your customer, so nothing new was made');
    await expect(done.getByRole('link', { name: 'Open Eric Test' })).toBeVisible();
    await expect(done.getByRole('link', { name: 'Open their profile' })).toHaveCount(0);
  });
});
