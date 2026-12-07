import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 487 (Dec 6 2026): getting in.
//  1. The invitation's button opens /portal.html?studio=<id>#email=<address>: the email is filled
//     in, the address leaves the address bar, and Email me a code sends the code from there. It
//     works any time, where the one-use sign-in link died within an hour or a day.
//  2. The client door is drawn with the studio's name: the studio written into the page (a bare
//     /portal, or a link naming that studio), or the one this device remembers, before the server
//     answers. A link naming another studio still waits for that studio's own answer.
//  3. The studio door leads with Email me a code; the password way is under it.
//  4. After a backup code (or the studio) turned two-step sign-in off, the next sign-in asks once
//     whether to turn it back on; yes opens where it is turned on.

const STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const OTHER_SITE = 'dddddddd-4444-4444-8444-dddddddddddd';
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CLIENT_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [] } };
const OWNER_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website'], capabilities: ['view_all'], attention_count: 0, nav: [], is_agency: false, is_operator: false, sees_full_workspace: true, is_managed_client: false, landing: '/today.html' } };

/** The page's own fingerprint of a site id (portal.html studioPrint): FNV-1a, 32 bits, 8 hex letters. */
function studioPrint(id: string): string {
  let h = 0x811c9dc5;
  for (const ch of id.toLowerCase()) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// the sign-in service: a code of 123456 is right; the session it gives carries `meta` as the
// sign-in's own details (user_metadata) and `factors`; every call is noted in sessionStorage
const AUTH_STUB = `
window.supabase = { createClient: function () {
  var st = function () { return JSON.parse(sessionStorage.getItem('e2e-auth') || '{"calls":[]}'); };
  var put = function (s) { sessionStorage.setItem('e2e-auth', JSON.stringify(s)); };
  var note = function (c) { var s = st(); s.calls.push(c); put(s); };
  var made = function (email) { var init = window.__E2E_487 || {}; return { access_token: 'e2e-token', user: { id: 'e2e-person', email: email, user_metadata: init.meta || {}, factors: init.factors || [] } }; };
  return { auth: {
    getSession: async function () { return { data: { session: st().session || null } }; },
    getUser: async function () { var s = st().session; return { data: { user: s ? s.user : null } }; },
    onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
    signOut: async function () { var s = st(); s.session = null; put(s); return { error: null }; },
    refreshSession: async function () { return { data: { session: st().session || null }, error: null }; },
    signInWithPassword: async function (o) { note(['password', o.email]); var s = st(); s.session = made(o.email); put(s); return { data: { session: s.session }, error: null }; },
    signInWithOtp: async function (o) { note(['otp', o.email, String(!!(o.options && o.options.shouldCreateUser))]); return { data: {}, error: null }; },
    verifyOtp: async function (o) {
      note(['verify', o.email, o.token]);
      if (o.token !== '123456') return { data: {}, error: { message: 'Token has expired or is invalid' } };
      var s = st(); s.session = made(o.email); put(s);
      return { data: { session: s.session }, error: null };
    },
    updateUser: async function (o) { note(['update', JSON.stringify(o)]); return { data: { user: (st().session || {}).user || null }, error: null }; },
    mfa: {
      getAuthenticatorAssuranceLevel: async function () { return { data: { currentLevel: 'aal1', nextLevel: 'aal1', currentAuthenticationMethods: [] }, error: null }; },
      listFactors: async function () { return { data: { all: [], totp: [], phone: [] }, error: null }; },
    },
  } };
} };`;
const calls = (page: Page) => page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e-auth') || '{"calls":[]}').calls as string[][]).map((c) => c.join(' ')));

/** A door, signed out, with the sign-in service stood in for. Notes where the page went after
 *  signing in (each landing is a stub page, not the real one). */
async function door(page: Page, opts: { ctx?: unknown; meta?: Record<string, unknown>; factors?: unknown[]; brand?: (r: Route) => unknown } = {}) {
  await pinClock(page, '2026-12-06T18:00:00Z');   // the marks below carry Dec 5
  await installApp(page, { session: null, api: { '/portal/context': opts.ctx || CLIENT_CTX } });
  await page.addInitScript((init) => { (window as unknown as { __E2E_487: unknown }).__E2E_487 = init; }, { meta: opts.meta || {}, factors: opts.factors || [] });
  await page.route(/@supabase\/supabase-js|\/vendor\/supabase-js/, (r) => r.fulfill({ contentType: 'application/javascript', body: AUTH_STUB }));
  if (opts.brand) await page.route('**/functions/v1/presence/public/studio/**', opts.brand);
  const went: string[] = [];
  await page.route(/\/(today|agency|client|settings)\.html(\?.*)?$/, (r) => { const u = new URL(r.request().url()); went.push(u.pathname + u.search); return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>landing</title><p id="landing">landing</p>' }); });
  return went;
}
/** The server's brand answer never comes: whatever name shows was there without it. */
const neverAnswers = () => { /* left pending */ };

test.describe('item 487 — the invitation opens the door with the studio and their email filled in', () => {
  test('the email arrives filled in, leaves the address bar, and Email me a code sends the code from here', async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
    await door(page);
    await page.goto(`/portal.html?studio=${STUDIO_SITE}#email=${encodeURIComponent('pat+shop@bakery.example')}`);
    await expect(page.locator('#em')).toHaveValue('pat+shop@bakery.example');
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible();
    await expect(page.locator('#signSub')).toHaveText('Tap the button and we’ll email a 6-digit code to pat+shop@bakery.example. No password to remember.');
    await expect(page.locator('#firstTime')).toHaveText('Not your email? Type yours above.');
    // the address is gone from the address bar and this tab's history; the studio stays
    expect(page.url()).not.toContain('email');
    expect(page.url()).not.toContain('#');
    expect(new URL(page.url()).searchParams.get('studio')).toBe(STUDIO_SITE);
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
    expect(await calls(page)).toEqual(['otp pat+shop@bakery.example false']);   // never makes an account
    // and the code from that email signs them in, on to their portal
    await page.locator('#code').fill('123456');
    await page.locator('#codeGo').click();
    await page.waitForURL(/\/client\.html$/);
    expect(errors).toEqual([]);
  });

  test('an older ?email= link works the same; something that isn’t an email is ignored', async ({ page }) => {
    await door(page);
    await page.goto(`/portal.html?studio=${STUDIO_SITE}&email=${encodeURIComponent('sam@marlow.example')}`);
    await expect(page.locator('#em')).toHaveValue('sam@marlow.example');
    expect(page.url()).not.toContain('email');
    await page.goto('about:blank');   // the next address differs only after the #, which alone would not load the page again
    await page.goto(`/portal.html?studio=${STUDIO_SITE}#email=not-an-email`);
    await expect(page.locator('#em')).toHaveValue('');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    // a sign-in link's own answer in the address still reads as before (item 274)
    await page.goto(`/portal.html#error=access_denied&error_code=otp_expired`);
    await expect(page.locator('#errEmail')).toContainText('That sign-in link expired or was already used.');
  });
});

test.describe('item 487 — the client door is drawn with the studio’s name', () => {
  test('a bare /portal shows the studio written into the page before the server answers', async ({ page }) => {
    await door(page, { brand: neverAnswers });
    await page.goto('/portal.html', { waitUntil: 'domcontentloaded' });
    expect(await page.locator('#brand').evaluate((e) => e.classList.contains('in'))).toBe(true);
    await expect(page.locator('#brand .word')).toHaveText('Davis Digital Studio');
    await expect(page.locator('#brand .mark')).toHaveText('D');
    await expect(page).toHaveTitle('Davis Digital Studio — Client sign in');
    await expect(page.getByText('Studio OS')).toHaveCount(0);   // item 341: never the product's name
  });

  test('a link naming the written-in studio shows it at once; a link naming another studio waits for its own answer', async ({ page }) => {
    // the page is served with the fingerprint of this test's studio id in place of the real one
    await page.route(/\/portal\.html(\?.*)?$/, async (r) => {
      const res = await r.fetch();
      const body = (await res.text()).replace(/data-print="[0-9a-f]{8}"/, `data-print="${studioPrint(STUDIO_SITE)}"`);
      return r.fulfill({ response: res, body });
    });
    const pending: Route[] = [];
    await door(page, { brand: (r) => { pending.push(r); } });
    await page.goto(`/portal.html?studio=${STUDIO_SITE}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#brand .word')).toHaveText('Davis Digital Studio');
    pending.length = 0;
    await page.goto(`/portal.html?studio=${OTHER_SITE}`, { waitUntil: 'domcontentloaded' });
    expect(await page.locator('#brand').evaluate((e) => e.classList.contains('in'))).toBe(false);
    await expect(page.locator('#brand .word')).toHaveCount(0);
    await expect.poll(() => pending.length).toBe(1);
    await pending[0].fulfill(json(200, { data: { name: 'Juniper Studio', logo_url: null, accent: '#2f5d8a', is_default: false, signin: { google: false, password: true } } }));
    await expect(page.locator('#brand .word')).toHaveText('Juniper Studio');
    // remembered with its id: the next visit by that link paints it before any answer
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-brand') || 'null').site_id)).toBe(OTHER_SITE);
    await page.unroute('**/functions/v1/presence/public/studio/**');
    await page.route('**/functions/v1/presence/public/studio/**', neverAnswers);
    await page.goto(`/portal.html?studio=${OTHER_SITE}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#brand .word')).toHaveText('Juniper Studio');
  });

  test('the server’s answer repaints a renamed studio, and takes back a cover it no longer has', async ({ page }) => {
    await door(page, { brand: (r) => r.fulfill(json(200, { data: { name: 'Davis Digital Studio & Co', logo_url: null, accent: '#2f5d8a', is_default: false, signin: { google: false, password: true } } })) });
    await page.addInitScript(() => { try { if (!sessionStorage.getItem('e2e-seeded')) { sessionStorage.setItem('e2e-seeded', '1'); localStorage.setItem('dds-studio-brand', JSON.stringify({ name: 'Old Name', logo_url: null, accent: '#8c3b2e', cover_url: 'https://pictures.example/old.jpg', site_id: 'dddddddd-4444-4444-8444-dddddddddddd' })); } } catch { /* denied */ } });
    await page.route('https://pictures.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.alloc(0) }));
    await page.goto(`/portal.html?studio=${OTHER_SITE}`);
    await expect(page.locator('#brand .word')).toHaveText('Davis Digital Studio & Co');
    expect(await page.locator('.side').evaluate((e) => (e as HTMLElement).style.backgroundImage)).toBe('');   // the default photo again
  });
});

test.describe('item 487 — the studio door leads with the emailed code', () => {
  test('Email me a code sits under the email and above the password; Enter in the email box sends a code', async ({ page }) => {
    await door(page, { ctx: OWNER_CTX });
    await page.goto('/studio.html');
    const send = page.getByRole('button', { name: 'Email me a code' });
    const [sendBox, pwBox, goBox] = [await send.boundingBox(), await page.locator('#pw').boundingBox(), await page.locator('#go').boundingBox()];
    expect(sendBox!.y).toBeLessThan(pwBox!.y);
    expect(pwBox!.y).toBeLessThan(goBox!.y);
    expect(sendBox!.y + sendBox!.height).toBeLessThanOrEqual(page.viewportSize()!.height);   // on the first screen, on a phone too
    // the main way is the filled button; the password's Sign in is the plain one
    const [sendBg, goBg] = await Promise.all([send.evaluate((e) => getComputedStyle(e).backgroundColor), page.locator('#go').evaluate((e) => getComputedStyle(e).backgroundColor)]);
    expect(sendBg).not.toBe(goBg);
    await page.locator('#em').fill('sam@marlow.example');
    await page.locator('#em').press('Enter');
    await expect(page.locator('#codePanel')).toBeVisible();
    expect(await calls(page)).toEqual(['otp sam@marlow.example false']);
  });

  test('the password way still signs in; Sign in with no password says what to do', async ({ page }) => {
    const went = await door(page, { ctx: OWNER_CTX });
    await page.goto('/studio.html');
    await page.locator('#em').fill('owner@example.com');
    await page.locator('#go').click();
    await expect(page.locator('#err')).toHaveText('Type your password, or tap “Email me a code” to sign in with a code instead.');
    await expect(page.locator('#pw')).toBeFocused();
    await page.locator('#pw').fill('a long password');
    await page.locator('#pw').press('Enter');
    await expect.poll(() => went).toEqual(['/today.html']);
    await expect(page.locator('#landing')).toBeVisible();   // read the calls once the move is over (mid-move the page has none to read)
    expect(await calls(page)).toEqual(['password owner@example.com']);
  });
});

test.describe('item 487 — after a backup code, the next sign-in asks once to turn two-step back on', () => {
  const OFF = { two_step_off_at: '2026-12-05T18:00:00Z', two_step_off_by: 'code' };

  test('client door: asked once with the day; Not now opens the portal as usual; the mark goes as it asks', async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
    const went = await door(page, { meta: OFF });
    await page.goto('/portal.html');
    await page.locator('#em').fill('pat@bakery.example');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.locator('#code').fill('123456');
    await page.locator('#codeGo').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Turn it back on?' })).toBeVisible();
    await expect(page.locator('#backOnWhy')).toHaveText('It went off when you used a backup code on Dec 5. With it on, signing in also asks for a code from an app on your phone, so your email alone can’t get anyone in. It takes a minute.');
    await expect(page.locator('#backOnHead')).toBeFocused();
    await expect.poll(() => calls(page)).toContain('update {"data":{"two_step_off_at":null,"two_step_off_by":null}}');   // asked once
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect.poll(() => went).toEqual(['/client.html']);
    expect(new URL(page.url()).hash).toBe('');
    expect(errors).toEqual([]);
  });

  test('client door: Turn it back on opens the portal on the two-step row', async ({ page }) => {
    await door(page, { meta: OFF });
    await page.goto('/portal.html');
    await page.locator('#em').fill('pat@bakery.example');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.locator('#code').fill('123456');
    await page.locator('#codeGo').click();
    await page.getByRole('button', { name: 'Turn it back on' }).click();
    await page.waitForURL(/\/client\.html#two-step$/);
  });

  test('client door: turned off by the studio, the words name the studio', async ({ page }) => {
    await door(page, { meta: { two_step_off_at: '2026-12-05T18:00:00Z', two_step_off_by: 'studio' } });
    await page.addInitScript(() => { try { localStorage.setItem('dds-studio-brand', JSON.stringify({ name: 'Harbor Studio', logo_url: null, accent: '' })); } catch { /* denied */ } });
    await page.goto('/portal.html');
    await page.locator('#em').fill('pat@bakery.example');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.locator('#code').fill('123456');
    await page.locator('#codeGo').click();
    await expect(page.locator('#backOnWhy')).toContainText('Harbor Studio turned it off for you on Dec 5.');
  });

  test('studio door: asked once; Turn it back on opens Settings at Sign-in and security', async ({ page }) => {
    await door(page, { ctx: OWNER_CTX, meta: OFF });
    await page.goto('/studio.html');
    await page.locator('#em').fill('owner@example.com');
    await page.locator('#pw').fill('a long password');
    await page.locator('#go').click();
    await expect(page.getByRole('heading', { name: 'Turn it back on?' })).toBeVisible();
    await expect(page.locator('#backOnWhy')).toContainText('It went off when you used a backup code on Dec 5.');
    await page.getByRole('button', { name: 'Turn it back on' }).click();
    await page.waitForURL(/\/settings\.html#security$/);
  });

  test('the portal opened at #two-step shows Help with the two-step row’s Turn on in focus', async ({ page }) => {
    await pinClock(page, '2026-12-06T18:00:00Z');
    await installApp(page, { api: {
      '/portal/context': { data: { ...CLIENT_CTX.data, studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: STUDIO_SITE }, portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } } } },
      '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
      '/client/notifications': { data: [], unread_count: 0 },
      '/client/projects': { data: [] },
      '/client/faq': { data: { html: '', faq: { items: [] } } },
    } });
    await page.route(/@supabase\/supabase-js|\/vendor\/supabase-js/, (r) => r.fulfill({ contentType: 'application/javascript', body: `
      window.supabase = { createClient: function () { return { auth: {
        getSession: async function () { return { data: { session: window.__E2E_SESSION || null } }; },
        getUser: async function () { return { data: { user: (window.__E2E_SESSION || {}).user || null } }; },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signOut: async function () { return { error: null }; },
        mfa: { listFactors: async function () { return { data: { all: [], totp: [], phone: [] }, error: null }; } },
      } }; } };` }));
    await page.goto('/client.html#two-step');
    const turnOn = page.locator('#twoStep');
    await expect(turnOn).toHaveText('Turn on');
    await expect(turnOn).toBeFocused();
    await expect(page.locator('#acctTwoLine')).toContainText('Off.');
    // the studio this device remembers keeps its id, for the sign-in page's next visit
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-brand') || 'null').site_id)).toBe(STUDIO_SITE);
  });
});
