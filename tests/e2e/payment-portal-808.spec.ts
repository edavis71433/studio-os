import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 808, the portal's part (round ten, Dec 19 2026): after paying, the thank-you page's button
// opened the sign-in page, even for someone signed in to their portal in this browser, and a sign-in then
// landed on Home instead of the invoice.
//  · Signed in here (the portal keeps its sign-in under 'dds-client-auth'): "See your invoice in your
//    portal →" opens their Invoices at once.
//  · Not signed in here, with a portal sign-in: "Sign in to see your invoice →", and the sign-in lands on
//    their Invoices (the way back client.html keeps, 'dds-portal-return').
// Made-up names only.

const INV = '44444444-4444-4444-8444-444444444444';
const SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const THANKS = { studio: { name: 'Juniper Floral', logo_url: null, accent: '#b4532a', contact: { email: 'hello@juniperfloral.example', phone: null } }, amount: '$1,200.00', invoice_title: 'Website refresh', receipt_to: 'm•••@juniperfloral.example', signin: true };
const STORED = { access_token: 'stored-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'stored-refresh', user: { id: 'u1', email: 'owner@example.com' } };
const PID = '11111111-1111-4111-8111-111111111111';
const CLIENT_API = {
  '/public/pay/thanks': { data: THANKS },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Juniper Floral', logo_url: null, accent: '#b4532a', is_default: false, site_id: SITE }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [] } } },
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [{ id: PID, name: 'Website refresh', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website refresh', status: 'active' }, milestones: [], tasks: [], events: [], deliverables: [], approvals: [], surveys: [], progress: { total: 0, done: 0, pct: 0 } } },
  '/client/billing': { data: { invoices: [{ id: INV, name: 'Website refresh', number: '#0007', amount: 1200, status: 'paid', paid_at: '2026-12-19T17:58:00Z', created_at: '2026-12-01T00:00:00Z' }] } },
  '/client/documents': { data: { documents: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/client/book': { data: { site_id: SITE } },
};
const storeSignIn = (page: Page) => page.addInitScript((s) => { try { localStorage.setItem('dds-client-auth', JSON.stringify(s)); } catch { /* storage may be denied */ } }, STORED);

test.describe('builder 808: after paying, the button opens their portal', () => {
  test('signed in to their portal here: See your invoice in your portal, straight to their Invoices', async ({ page }) => {
    await pinClock(page, '2026-12-19T18:00:00Z');
    await installApp(page, { api: CLIENT_API });
    await storeSignIn(page);
    await page.goto(`/payment-success.html?paid=${INV}`);
    await expect(page.locator('#amount')).toHaveText('$1,200.00');
    const cta = page.getByRole('link', { name: 'See your invoice in your portal →' });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '/client.html#invoices');
    await expect(page.getByRole('link', { name: /Sign in/ })).toHaveCount(0);
    await cta.click();
    await expect(page).toHaveURL(/\/client\.html/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
    await expect(page.locator('#shelf')).toContainText('Website refresh');
  });

  test('signed in here, before the server answers or when it can’t: the button shows all the same', async ({ page }) => {
    await installApp(page, { session: null });
    await page.route('**/functions/v1/presence/public/pay/thanks**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
    await storeSignIn(page);
    await page.goto(`/payment-success.html?paid=${INV}`);
    await expect(page.getByRole('link', { name: 'See your invoice in your portal →' })).toBeVisible();
    await expect(page.locator('#sub')).toContainText('Your Invoices tab will show it too.');
  });

  // PR 718 review: signed in to another client's portal in this browser, paying an invoice whose payer has no sign-in
  test('signed in here to someone else’s portal: once the server says this payer has none, no button and no promise', async ({ page }) => {
    await installApp(page, { session: null, api: { '/public/pay/thanks': { data: { ...THANKS, signin: false } } } });
    await storeSignIn(page);
    await page.goto(`/payment-success.html?paid=${INV}`);
    await expect(page.locator('#amount')).toHaveText('$1,200.00');
    await expect(page.locator('#cta')).toBeHidden();
    await expect(page.getByRole('link', { name: /in your portal|Sign in/ })).toHaveCount(0);
    await expect(page.locator('#sub')).toHaveText('Juniper Floral is told right away, and your invoice shows as paid as soon as Stripe confirms it, usually within a minute. There’s nothing else to do.');
  });

  test('not signed in here, with a portal sign-in: Sign in to see your invoice, and the sign-in lands on their Invoices', async ({ page }) => {
    await pinClock(page, '2026-12-19T18:00:00Z');
    await installApp(page, { session: null, api: CLIENT_API });
    await page.goto(`/payment-success.html?paid=${INV}`);
    const cta = page.getByRole('link', { name: 'Sign in to see your invoice →' });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '/portal.html');
    await page.evaluate(() => { const a = document.getElementById('cta') as HTMLAnchorElement; a.addEventListener('click', (e) => e.preventDefault()); a.click(); });   // the press, without leaving
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('dds-portal-return') || 'null'));
    expect(kept && kept.tab).toBe('invoices');
    // …they sign in, and the portal opens on their Invoices, not Home
    await installApp(page, { api: CLIENT_API });
    await page.goto('/client.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
  });

  test('a retainer, signed in here: See your retainer in your portal', async ({ page }) => {
    await installApp(page, { session: null });
    await storeSignIn(page);
    await page.goto('/payment-success.html?retainer=1');
    const cta = page.getByRole('link', { name: 'See your retainer in your portal →' });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '/client.html#invoices');
  });

  test('the plain thank-you, signed in here: Open your portal', async ({ page }) => {
    await installApp(page, { session: null });
    await storeSignIn(page);
    await page.goto('/payment-success.html');
    await expect(page.getByRole('link', { name: 'Open your portal →' })).toHaveAttribute('href', '/client.html');
  });

  test('the audit thank-you is untouched by a portal sign-in', async ({ page }) => {
    await installApp(page, { session: null });
    await storeSignIn(page);
    await page.goto('/payment-success.html?kind=audit');
    await expect(page.getByRole('link', { name: 'Back to Davis Digital Studio →' })).toBeVisible();
  });
});

// Sales item 350 (money-r10's server adds `state` to GET /public/pay/thanks): a bank payment that is still
// settling is on its way, not received; a card payment ('open', confirmed within a minute) and a paid one read as before.
test.describe('sales 350: a bank payment still on its way', () => {
  test('processing: on its way, a few business days, a receipt when it lands', async ({ page }) => {
    await installApp(page, { session: null, api: { '/public/pay/thanks': { data: { ...THANKS, state: 'processing', paid: false } } } });
    await page.goto(`/payment-success.html?paid=${INV}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thank you. Your payment is on its way.');
    await expect(page.locator('#receipt')).toHaveText('Bank payments take a few business days to arrive. You’ll get a receipt by email when it lands.');
    await expect(page.locator('#sub')).toHaveText('Your invoice shows as paid once it lands. Your Invoices tab will show it too.');
    await expect(page).toHaveTitle('Payment on its way | Juniper Floral');
    await expect(page.locator('.pf-big span').first()).toHaveText('On its way');
  });

  for (const state of ['paid', 'open', undefined]) {
    test(`${state || 'no state (an older server)'}: received, as before`, async ({ page }) => {
      await installApp(page, { session: null, api: { '/public/pay/thanks': { data: { ...THANKS, ...(state ? { state, paid: state === 'paid' } : {}) } } } });
      await page.goto(`/payment-success.html?paid=${INV}`);
      await expect(page.locator('#amount')).toHaveText('$1,200.00');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payment received. Thank you.');
      await expect(page.locator('#receipt')).toHaveText('Receipt sent to m•••@juniperfloral.example.');
      await expect(page).toHaveTitle('Payment received | Juniper Floral');
    });
  }
});
