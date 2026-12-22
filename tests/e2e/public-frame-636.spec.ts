import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Builder item 636 (Dec 7 2026): a business's page must not follow a person to their studio's door.
// The frame on the pay and not-found pages (and, until item 774, unsubscribe) (public-frame.js) used to save the business
// a page named under 'dds-studio-brand', the key that holds the studio a sign-in left, with its
// email and phone. A bare /portal then wore that business's name, and the app's own page not found
// its name, email and phone. Now the frame keeps its own memory, keyed by the site it named; an entry
// it left in the sign-in's key before is dropped wherever it is read. Every name here is made up.

const STUDIO = '11111111-1111-4111-8111-111111111111';   // the studio this person is a client of
const SHOP = '22222222-2222-4222-8222-222222222222';     // a business whose emails they get
const SHOP_BRAND = { name: 'Juniper Floral', logo_url: null, accent: '#b4532a', is_default: false, signin: { google: false, password: false }, contact: { email: 'hello@juniperfloral.com', phone: '(818) 555-0142' } };
const SIGNED = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', site_id: STUDIO };   // what a sign-in leaves
// what the frame left before item 636: the business, its sign-in choices and its contact, no site id
const OLD_FRAME = { name: 'Juniper Floral', logo_url: null, accent: '#b4532a', signin: { google: false, password: false }, contact: { email: 'hello@juniperfloral.com', phone: '(818) 555-0142' } };

/** Puts a remembered studio on this device once, before the first page (later pages keep what the pages wrote). */
const seed = (page: Page, b: unknown) => page.addInitScript((v) => {
  try { if (!sessionStorage.getItem('e2e-636')) { sessionStorage.setItem('e2e-636', '1'); localStorage.setItem('dds-studio-brand', JSON.stringify(v)); } } catch { /* storage may be denied */ }
}, b);
const stored = (page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);
const businessShown = (page: Page) => page.getByText(/Juniper|juniperfloral|555-0142/);

test.describe('A business’s page stays on that page (builder item 636)', () => {
  test('after a business’s page, the page not found and the sign-in page still show the client’s own studio, by name only', async ({ page }) => {
    await installApp(page, { session: null, api: { [`/public/studio/${SHOP}/brand`]: { data: SHOP_BRAND } } });
    await seed(page, SIGNED);
    await page.goto(`/payment-canceled.html?studio=${SHOP}`);   // item 774: the unsubscribe page takes its business from its link now, never from ?studio=
    await expect(page.locator('#pf-studio')).toHaveText('JJuniper Floral');
    expect(await stored(page, 'dds-frame-brand')).toMatchObject({ site_id: SHOP, name: 'Juniper Floral' });   // remembered apart
    expect(await stored(page, 'dds-studio-brand')).toEqual(SIGNED);                                            // the sign-in's, as it was
    await page.goto('/404.html');
    await expect(page.locator('#pf-studio')).toHaveText('MMarlow & Co');
    await expect(page.locator('[data-pf-foot]')).toHaveText('Marlow & Co');
    await expect(page.locator('a[href^="mailto:"], a[href^="tel:"]')).toHaveCount(0);
    await expect(businessShown(page)).toHaveCount(0);
    await page.goto('/portal.html');
    await expect(page.locator('#brand .word')).toHaveText('Marlow & Co');
    await expect(businessShown(page)).toHaveCount(0);
  });

  test('with no sign-in on this device, the business’s page leaves the page not found blank and the sign-in page its own studio’s', async ({ page }) => {
    await installApp(page, { session: null, api: { [`/public/studio/${SHOP}/brand`]: { data: SHOP_BRAND } } });
    await page.goto(`/payment-canceled.html?studio=${SHOP}`);   // item 774: the unsubscribe page takes its business from its link now, never from ?studio=
    await expect(page.locator('#pf-studio')).toHaveText('JJuniper Floral');
    expect(await stored(page, 'dds-studio-brand')).toBeNull();
    await page.goto('/404.html');
    await expect(page.getByRole('heading', { name: 'That page isn’t here.' })).toBeVisible();
    await expect(page.locator('#pf-studio')).toBeEmpty();
    await expect(page.locator('[data-pf-foot]')).toBeEmpty();
    await expect(businessShown(page)).toHaveCount(0);
    await page.goto('/portal.html');
    await expect(page.locator('#brand .word')).toHaveText('Davis Digital Studio');   // written into the page (item 487)
    await expect(businessShown(page)).toHaveCount(0);
  });

  test('a business the frame left in the sign-in’s memory before is dropped, and no page wears its name, contact or sign-in choices', async ({ page }) => {
    await installApp(page, { session: null });
    await seed(page, OLD_FRAME);
    await page.goto('/portal.html');
    await expect(page.locator('#brand .word')).toHaveText('Davis Digital Studio');
    await expect(page.locator('#pwWay')).not.toHaveAttribute('hidden', /.*/);   // its "no password" choice is not this door's
    await expect(businessShown(page)).toHaveCount(0);
    expect(await stored(page, 'dds-studio-brand')).toBeNull();

    await page.evaluate((v) => localStorage.setItem('dds-studio-brand', JSON.stringify(v)), OLD_FRAME);
    await page.goto('/404.html');
    await expect(page.getByRole('heading', { name: 'That page isn’t here.' })).toBeVisible();
    await expect(page.locator('#pf-studio')).toBeEmpty();
    await expect(page.locator('[data-pf-foot]')).toBeEmpty();
    await expect(page.locator('a[href^="mailto:"], a[href^="tel:"]')).toHaveCount(0);
    expect(await stored(page, 'dds-studio-brand')).toBeNull();

    await page.evaluate((v) => localStorage.setItem('dds-studio-brand', JSON.stringify(v)), OLD_FRAME);
    await page.goto('/set-password.html?next=/portal.html');
    await expect(page.locator('#helpLine')).toContainText('Need a hand? Ask your studio,');
    await expect(businessShown(page)).toHaveCount(0);
  });

  test('a page naming one site never shows another first while its answer is on its way, and shows the client’s own studio at once', async ({ page }) => {
    await installApp(page, { session: null });
    await seed(page, SIGNED);
    const answers: Record<string, unknown> = { [SHOP]: SHOP_BRAND, [STUDIO]: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, contact: { email: 'hi@marlow.example', phone: null } } };
    const holds: Record<string, { go: () => void; held: Promise<void> }> = {};
    for (const id of [SHOP, STUDIO]) { let go: () => void = () => {}; const held = new Promise<void>((r) => { go = r; }); holds[id] = { go: () => go(), held }; }
    await page.route('**/functions/v1/presence/public/studio/*/brand', async (route) => {
      const id = new URL(route.request().url()).pathname.split('/').slice(-2)[0];
      await holds[id]?.held;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: answers[id] || null }) });
    });
    await page.goto(`/privacy.html?studio=${SHOP}`);
    await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
    await expect(page.locator('#pf-studio')).toBeEmpty();   // not the client's own studio meanwhile
    holds[SHOP].go();
    await expect(page.locator('#pf-studio')).toHaveText('JJuniper Floral');
    await expect(page.locator('[data-pf-foot]')).toContainText('hello@juniperfloral.com');
    // the client's own studio's page, named by its id: drawn at once from the sign-in's memory, then its answer
    await page.goto(`/terms.html?studio=${STUDIO}`);
    await expect(page.locator('#pf-studio')).toHaveText('MMarlow & Co');
    await expect(page.locator('[data-pf-foot] a')).toHaveCount(0);   // a sign-in's memory carries no contact
    holds[STUDIO].go();
    await expect(page.locator('[data-pf-foot]')).toContainText('hi@marlow.example');
    await expect(businessShown(page)).toHaveCount(0);
  });

  test('after paying, a business the frame left before is no sign of a sign-in: no button, no name until the server says', async ({ page }) => {
    await installApp(page, { session: null });
    await seed(page, OLD_FRAME);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/public/pay/thanks**', async (route) => {
      await held;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', contact: null }, amount: '$300.00', invoice_title: 'Care plan', receipt_to: null, signin: false } }) });
    });
    await page.goto('/payment-success.html?paid=44444444-4444-4444-8444-444444444444');
    await expect(page.getByRole('heading', { name: 'Payment received. Thank you.' })).toBeVisible();
    await expect(page.locator('#cta')).toBeHidden();
    await expect(page.locator('#pf-studio')).toBeEmpty();
    await expect(businessShown(page)).toHaveCount(0);
    release();
    await expect(page.locator('#pf-studio')).toHaveText('MMarlow & Co');
    await expect(page.locator('#amount')).toHaveText('$300.00');
    await expect(page.locator('#cta')).toBeHidden();
  });
});
