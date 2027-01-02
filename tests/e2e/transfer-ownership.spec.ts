import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';

// ── Transfer ownership: the page the emails open (builder list item 53) ──────
// The owner agrees to a request their studio started; the new owner accepts. The
// page reads GET /transfers (what is waiting on the signed-in person) and answers
// POST /transfers/:id/(agree|accept|decline). Nothing changes until Accept.

const ASKED_OWNER = { id: '11111111-1111-4111-8111-111111111111', business: 'Maple & Main Realty', step: 'agree', status: 'asked_owner', started_side: 'studio', studio: 'Bright Studio', owner_name: 'Sam Reyes', from_email: 'owner@example.com', to_email: 'ana@maple.example', keep_old: true, expires_at: '2026-11-25T00:00:00Z' };
const ASKED_NEW = { ...ASKED_OWNER, id: '22222222-2222-4222-8222-222222222222', step: 'accept', status: 'asked_new', from_email: 'sam@maple.example', to_email: 'owner@example.com' };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('Transfer ownership page', () => {
  test('the owner sees who asks, to whom, what happens to them, and agrees', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await installApp(page, { api: { '/transfers': { data: [ASKED_OWNER] } } });
    await page.goto('/transfer.html?id=' + ASKED_OWNER.id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your studio asks to hand Maple & Main Realty to ana@maple.example');
    await expect(page.locator('.brand')).toContainText('Bright Studio');
    await expect(page.locator('.hand')).toContainText('Sam Reyes');
    await expect(page.locator('.hand')).toContainText('ana@maple.example');
    await expect(page.locator('main')).toContainText('You stay on as Co-owner.');
    await expect(page.locator('main')).toContainText('Only you can agree, because you own Maple & Main Realty.');
    const agreed = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/transfers/${ASKED_OWNER.id}/agree`));
    await page.route(/\/presence\/transfers\/[0-9a-f-]+\/agree$/, (r) => r.fulfill(json({ data: { status: 'asked_new', emailed: true, message: 'Thanks. We’ve emailed ana@maple.example to accept. Nothing changes until they do.' } })));
    await page.getByRole('button', { name: 'Agree' }).click();
    await agreed;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thanks, that’s agreed');
    await expect(page.locator('main')).toContainText('We’ve emailed ana@maple.example to accept.');
    expect(errors).toEqual([]);
  });

  test('the new owner accepts, and the site is theirs', async ({ page }) => {
    await installApp(page, { api: { '/transfers': { data: [ASKED_NEW] } } });
    await page.goto('/transfer.html?id=' + ASKED_NEW.id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sam Reyes wants you to own Maple & Main Realty');
    await expect(page.locator('main')).toContainText('Bright Studio keeps working on it as Website manager.');
    await expect(page.locator('main')).toContainText('Sam stays on as Co-owner until you say otherwise.');
    await expect(page.locator('main')).toContainText('Signed in as owner@example.com');
    await page.route(/\/presence\/transfers\/[0-9a-f-]+\/accept$/, (r) => r.fulfill(json({ data: { status: 'done', site_id: 's1', business: 'Maple & Main Realty', message: 'Maple & Main Realty is yours now.' } })));
    const accepted = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/transfers/${ASKED_NEW.id}/accept`));
    await page.getByRole('button', { name: 'Accept and become the owner' }).click();
    await accepted;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Maple & Main Realty is yours now');
    await expect(page.getByRole('link', { name: 'Open Maple & Main Realty' })).toHaveAttribute('href', '/portal.html');
  });

  test('a refusal says why, and the buttons stay usable', async ({ page }) => {
    await installApp(page, { api: { '/transfers': { data: [ASKED_NEW] } } });
    await page.route(/\/presence\/transfers\/[0-9a-f-]+\/accept$/, (r) => r.fulfill(json({ error: 'owns_another', message: 'You already own a business here, and one sign-in can own one. Ask for a Co-owner place instead: you can switch between both.' }, 409)));
    await page.goto('/transfer.html');
    await page.getByRole('button', { name: 'Accept and become the owner' }).click();
    await expect(page.getByRole('alert')).toContainText('Ask for a Co-owner place instead');
    await expect(page.getByRole('button', { name: 'Accept and become the owner' })).toBeEnabled();
  });

  test('saying no changes nothing, and says so', async ({ page }) => {
    await installApp(page, { api: { '/transfers': { data: [ASKED_OWNER] } } });
    await page.route(/\/presence\/transfers\/[0-9a-f-]+\/decline$/, (r) => r.fulfill(json({ data: { status: 'declined', message: 'Done. Nothing changes.' } })));
    await page.goto('/transfer.html');
    const said = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/transfers/${ASKED_OWNER.id}/decline`));
    await page.getByRole('button', { name: 'Say no' }).click();
    await said;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Done. Nothing changes.');
    await expect(page.locator('main')).toContainText('Your studio has been told.');
  });

  test('two waiting: ?id= picks one and the other is linked', async ({ page }) => {
    await installApp(page, { api: { '/transfers': { data: [ASKED_OWNER, { ...ASKED_NEW, business: 'Juniper Floral Co.' }] } } });
    await page.goto('/transfer.html?id=' + ASKED_NEW.id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sam Reyes wants you to own Juniper Floral Co.');
    await expect(page.locator('.also').getByRole('link', { name: 'Maple & Main Realty' })).toHaveAttribute('href', '/transfer.html?id=' + ASKED_OWNER.id);
  });

  test('nothing waiting says so plainly', async ({ page }) => {
    await installApp(page, { api: { '/transfers': { data: [] } } });
    await page.goto('/transfer.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing is waiting on you');
    await expect(page.locator('main')).toContainText('lapsed after 14 days');
  });

  test('signed out: a sign-in form that emails a code, and asks nothing of the server before it', async ({ page }) => {
    await installApp(page, { session: null });
    // builder item 677: the sign-in library itself, and a service that takes the request. The stand-in had no way to
    // send anything, and the page still said an email was on its way.
    await page.route(/\/vendor\/supabase-js/, (r) => r.continue());
    await page.route(/\/auth\/v1\/otp(\?|$)/, (r) => r.fulfill(json({})));
    let asked = 0;
    page.on('request', (r) => { if (r.url().includes('/presence/transfers')) asked++; });
    await page.goto('/transfer.html?id=' + ASKED_OWNER.id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in to answer');
    await page.getByLabel('Your email').fill('owner@example.com');
    const link = page.waitForRequest(/\/auth\/v1\/otp/);
    await page.getByRole('button', { name: 'Email me a code' }).click();
    expect(new URL((await link).url()).searchParams.get('redirect_to')).toMatch(new RegExp(`/transfer\\.html\\?id=${ASKED_OWNER.id}$`));
    await expect(page.locator('#box')).toContainText('If owner@example.com has an account, a code is on its way. Type it below.');
    await expect(page.getByLabel('Code from your email')).toBeFocused();
    expect(asked).toBe(0);
  });

  // builder item 1363: this page took the link alone, and a company's mail filter opens that first. Now the code does it, with
  // the old email (link and code) and the new one (the code alone)
  test('signed out: the code from the email signs them in, and what waits for them opens', async ({ page }) => {
    await installApp(page, { session: null, api: { '/transfers': { data: [ASKED_OWNER] } } });
    await page.route(/\/vendor\/supabase-js/, (r) => r.continue());
    await page.route(/\/auth\/v1\/otp(\?|$)/, (r) => r.fulfill(json({})));
    await page.route(/\/auth\/v1\/user(\?|$)/, (r) => r.fulfill(json({ id: 'u1', email: 'owner@example.com', factors: [] })));
    const typed: Array<Record<string, string>> = [];
    await page.route(/\/auth\/v1\/verify(\?|$)/, (r) => {
      const b = r.request().postDataJSON(); typed.push(b);
      return b.token === '12345678' ? r.fulfill(json({ access_token: 'x.eyJzdWIiOiJ1MSJ9.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: { id: 'u1', email: 'owner@example.com', factors: [] } }))
        : r.fulfill({ ...json({ code: 'otp_expired', msg: 'Token has expired or is invalid' }), status: 403 });
    });
    await page.goto('/transfer.html?id=' + ASKED_OWNER.id);
    await page.getByLabel('Your email').fill('owner@example.com');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    const code = page.getByLabel('Code from your email'), go = page.getByRole('button', { name: 'Sign in', exact: true });
    await go.click();
    await expect(page.locator('#sent')).toHaveText('Type all the digits from your email.');
    await code.fill('00000000'); await go.click();
    await expect(page.locator('#sent')).toContainText('That code didn’t work.');
    await expect(code).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Send a new code' })).toBeDisabled();   // for a minute, as on the other doors
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await code.fill('1234 5678'); await go.click();
    await expect(page.getByRole('button', { name: 'Agree' })).toBeVisible();
    expect(typed.map((t) => [t.email, t.token, t.type])).toEqual([['owner@example.com', '00000000', 'email'], ['owner@example.com', '12345678', 'email']]);
  });

  test('no serious or critical accessibility problems (desktop)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page, { api: { '/transfers': { data: [ASKED_NEW] } } });
    await page.goto('/transfer.html');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});
