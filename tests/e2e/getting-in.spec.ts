import { test, expect, type Page } from '@playwright/test';
import { installApp, OWNER_SESSION } from './helpers/app';

// Builder item 192 (Nov 12 2026 review, file 06, findings 6, 41, 45 and 103): getting in.
//   · after a new password the page asks the server who the person is and signs them in
//     at the right door, client or studio;
//   · the portal says "code", which is what the reset email holds, not "link";
//   · the studio's sign-in page takes you on to the page you came for;
//   · after Sign out from the "not set up" panel the Sign in button works again;
//   · the new-password page's help line points at the person's own studio.
// The sign-in service is a stand-in: no mailbox, no real account.

const STUDIO_REALM = 'dds-portal-auth', CLIENT_REALM = 'dds-client-auth';
const BASE = { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website'], capabilities: ['view_all'], attention_count: 0, nav: [] };
const CLIENT_CTX = { data: { ...BASE, is_agency: false, is_operator: false, sees_full_workspace: true, is_managed_client: true, landing: '/client.html' } };
const OWNER_CTX = { data: { ...BASE, is_agency: false, is_operator: false, sees_full_workspace: true, is_managed_client: false, landing: '/today.html' } };

/** A stand-in for the sign-in library that keeps what the real one keeps: the session,
 *  saved in localStorage under the name the page asked for. */
async function fakeSignIn(page: Page) {
  await page.route(/\/vendor\/supabase-js/, (route) => route.fulfill({ contentType: 'application/javascript', body: `
    window.supabase = { createClient: function (_u, _k, o) {
      var key = (o && o.auth && o.auth.storageKey) || 'none';
      var SESSION = ${JSON.stringify(OWNER_SESSION)};
      var read = function () { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } };
      var signIn = function () { localStorage.setItem(key, JSON.stringify(SESSION)); return { data: { session: SESSION, user: SESSION.user }, error: null }; };
      return { auth: {
        getSession: async function () { return { data: { session: read() } }; },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        verifyOtp: async function () { return signIn(); },
        signInWithPassword: async function () { return signIn(); },
        updateUser: async function () { return { data: { user: SESSION.user }, error: null }; },
        resetPasswordForEmail: async function () { return { data: {}, error: null }; },
        signOut: async function () { localStorage.removeItem(key); return { error: null }; },
      } };
    } };` }));
}
// builder item 392: the main server answers who is on the team; the old server is asked only
// while that answer isn't live yet, so a test that answers the main server never reaches it
let oldServerAsked = 0;
const whoami = async (page: Page, isTeam: boolean) => {
  const body = JSON.stringify({ role: isTeam ? 'admin' : null, isTeam });
  oldServerAsked = 0;
  await page.route('**/functions/v1/presence/team/whoami', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.route('**/functions/v1/clever-api', (route) => { oldServerAsked++; return route.fulfill({ status: 200, contentType: 'application/json', body }); });
};
const saved = (page: Page) => page.evaluate(([a, b]) => ({ studio: !!localStorage.getItem(a), client: !!localStorage.getItem(b) }), [STUDIO_REALM, CLIENT_REALM]);
async function setPassword(page: Page) {
  await page.locator('#em').fill('pat@example.com');
  await page.locator('#code').fill('123456');
  await page.locator('#pw').fill('a long enough password');
  await page.locator('#pw2').fill('a long enough password');
  await page.locator('#saveBtn').click();
}
/** Stop at the door the page sends the person to, and say which it was. */
async function doorReached(page: Page): Promise<string> {
  let went = '';
  await page.route(/\/(portal|studio|client|today|agency|get-started)\.html(\?.*)?$/, (route) => {
    went = new URL(route.request().url()).pathname;
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>door</title><p id="door">door</p>' });
  });
  await expect.poll(() => went, { timeout: 10_000 }).not.toBe('');
  await expect(page.locator('#door')).toBeVisible();
  return went;
}

test.describe('Getting in (builder item 192)', () => {
  test('a client who typed the address from the reset email: signed in on the client’s side, at the client door', async ({ page }) => {
    await installApp(page, { session: null, api: { '/portal/context': CLIENT_CTX } });
    await fakeSignIn(page); await whoami(page, false);
    await page.goto('/set-password.html');
    await setPassword(page);
    await expect(page.locator('#okBox')).toContainText('Taking you into your portal');
    expect(await doorReached(page)).toBe('/portal.html');
    expect(await saved(page)).toEqual({ studio: false, client: true });
  });

  test('another studio’s owner who reset a password: the studio door, signed in on the studio’s side', async ({ page }) => {
    await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
    await fakeSignIn(page); await whoami(page, false);   // not one of the platform's own staff
    await page.goto('/set-password.html');
    await setPassword(page);
    await expect(page.locator('#okBox')).toContainText('Taking you into Studio OS');
    expect(await doorReached(page)).toBe('/studio.html');
    expect(await saved(page)).toEqual({ studio: true, client: false });
  });

  test('an invite link that names its page still decides, and the server could not be asked: nothing moves', async ({ page }) => {
    await installApp(page, { session: null, api: {} });
    await page.route('**/functions/v1/presence/portal/context', (r) => r.abort());
    await page.route('**/functions/v1/presence/agency/me', (r) => r.abort());
    await page.route('**/functions/v1/clever-api', (r) => r.abort());
    await fakeSignIn(page);
    await page.goto('/set-password.html?next=/client.html');
    await setPassword(page);
    expect(await doorReached(page)).toBe('/client.html');
    expect(await saved(page)).toEqual({ studio: false, client: true });
  });

  test('the help line: never one studio’s own address; a client is pointed at their studio by name', async ({ page }) => {
    await installApp(page, { session: null, api: {} });
    await fakeSignIn(page);
    await page.goto('/set-password.html');
    await expect(page.locator('.login-note')).toHaveText('Need a hand? Ask whoever invited you, or start again from the sign-in page.');
    await expect(page.locator('.login-note a')).toHaveAttribute('href', '/studio.html');
    expect(await page.locator('a[href^="mailto:"]').count()).toBe(0);
    // this browser has been in a studio's client portal
    await page.evaluate(() => localStorage.setItem('dds-studio-brand', JSON.stringify({ name: 'Juniper Web Co.', logo_url: null, accent: '#23635a' })));
    await page.goto('/set-password.html');
    await expect(page.locator('.login-note')).toHaveText('Need a hand? Ask Juniper Web Co., or start again from the sign-in page.');
    await expect(page.locator('.login-note a')).toHaveAttribute('href', '/portal.html');
    await page.goto('/set-password.html?next=/portal.html');
    await expect(page.locator('.login-note')).toContainText('Ask Juniper Web Co.');
  });

  test('the client door says "code": the reset panel, its way on to the code page, and the sign-in email', async ({ page }) => {
    await installApp(page, { session: null, api: {} });
    await fakeSignIn(page);
    await page.goto('/portal.html');
    await expect(page.locator('#codeSub')).toContainText('a code is on its way. Type it below');   // builder item 230's words (791: no count of digits; 677: never "we've sent it")
    await page.locator('#toPw').click();
    await page.locator('#empw').fill('pat@example.com');
    await page.locator('#forgot').click();
    await expect(page.locator('#resetSent')).toBeVisible();
    await expect(page.locator('#resetSent')).toContainText('a code is on its way');
    await expect(page.locator('#resetSent')).not.toContainText('link');
    await expect(page.locator('#haveCode')).toHaveAttribute('href', '/set-password.html?next=/portal.html');
    await page.locator('#haveCode').click();
    await expect(page).toHaveURL(/\/set-password(\.html)?\?next=\/portal\.html$/);
    await expect(page.locator('#em')).toHaveValue('pat@example.com');   // the address typed a moment ago
  });

  test('the studio door says "code" too, and Sign in works again after Sign out from the "not set up" panel', async ({ page }) => {
    // signed in, but this account runs no workspace and is no one's team
    await installApp(page, { session: null, api: {} });
    await page.route('**/functions/v1/presence/portal/context', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'no_site' }) }));
    await page.route('**/functions/v1/presence/agency/me', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) }));
    await fakeSignIn(page); await whoami(page, false);
    await page.goto('/studio.html');
    await page.evaluate(() => (window as unknown as { show: (id: string) => void }).show('resetSent'));
    await expect(page.locator('#resetSent')).toContainText('a code is on its way');
    await expect(page.locator('#resetSent')).not.toContainText('link');
    await expect(page.locator('#haveCode')).toHaveAttribute('href', '/set-password.html');
    await page.locator('#backToLogin').click();
    await page.locator('#em').fill('pat@example.com');
    await page.locator('#pw').fill('a long enough password');
    await page.locator('#go').click();
    await expect(page.locator('#noWorkspace')).toBeVisible();
    expect(oldServerAsked, 'the main server answered who is on the team, so the old one was never asked (builder item 392)').toBe(0);
    await page.locator('#signout1').click();
    await expect(page.locator('#loginPanel')).toBeVisible();
    await expect(page.locator('#go')).toBeEnabled();
    await expect(page.locator('#go')).toHaveText('Sign in');
  });

  test('signing in at the studio door takes you on to the page you came for, once', async ({ page }) => {
    await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
    await fakeSignIn(page); await whoami(page, false);
    // a studio page finds nobody signed in and leaves its address behind
    await page.goto('/crm.html?client=abc#notes');
    await expect(page.getByRole('link', { name: 'Sign in →' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-return') || 'null')?.path)).toBe('/crm.html?client=abc#notes');
    let went = '';
    await page.route(/\/(crm|today|client)\.html/, (route) => { const u = new URL(route.request().url()); went = u.pathname + u.search; return route.fulfill({ contentType: 'text/html', body: '<!doctype html><p id="door">door</p>' }); });
    await page.goto('/studio.html');
    await page.locator('#em').fill('pat@example.com');
    await page.locator('#pw').fill('a long enough password');
    await page.locator('#go').click();
    await expect(page.locator('#door')).toBeVisible();
    expect(went).toBe('/crm.html?client=abc');
    await expect.poll(() => new URL(page.url()).hash).toBe('#notes');
    expect(await page.evaluate(() => localStorage.getItem('dds-studio-return'))).toBeNull();
  });

  test('builder item 357: signed out, the studio’s Home goes straight to the sign-in page, which brings them back to Home', async ({ page }) => {
    await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
    await page.goto('/agency.html#add');
    await expect(page).toHaveURL(/\/studio(\.html)?$/);
    await expect(page.locator('#em')).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-return') || 'null')?.path)).toBe('/agency.html#add');
    // never twice in half a minute: sent straight back, Home says so, with the way in
    await page.goto('/agency.html');
    await expect(page.getByRole('heading', { name: 'Sign in to your studio.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in →' })).toHaveAttribute('href', '/studio.html');
  });

  test('an old breadcrumb, another site’s address or a sign-in page is ignored; a client keeps their own landing', async ({ page }) => {
    test.slow();   // six sign-ins in a row
    await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
    await fakeSignIn(page); await whoami(page, false);
    let went = '';
    await page.route(/\/(crm|today|client|pipeline)\.html/, (route) => { went = new URL(route.request().url()).pathname; return route.fulfill({ contentType: 'text/html', body: '<!doctype html><p id="door">door</p>' }); });
    await page.goto('/studio.html');
    const signInWith = async (crumb: unknown) => {
      went = '';
      await page.evaluate(([c, k]) => { localStorage.removeItem(k as string); localStorage.setItem('dds-studio-return', JSON.stringify(c)); }, [crumb, STUDIO_REALM]);
      await page.goto('/studio.html');
      await page.locator('#em').fill('pat@example.com');
      await page.locator('#pw').fill('a long enough password');
      await page.locator('#go').click();
      await expect(page.locator('#door')).toBeVisible();
      return went;
    };
    expect(await signInWith({ path: '/pipeline.html?deal=1', at: Date.now() - 31 * 60000 })).toBe('/today.html');      // over half an hour old
    expect(await signInWith({ path: 'https://elsewhere.example/pipeline.html', at: Date.now() })).toBe('/today.html');  // not this app
    expect(await signInWith({ path: '//elsewhere.example/pipeline.html', at: Date.now() })).toBe('/today.html');
    expect(await signInWith({ path: '/portal.html', at: Date.now() })).toBe('/today.html');                             // a door, not a page
    expect(await signInWith({ path: '/pipeline.html?deal=1', at: Date.now() })).toBe('/pipeline.html');                 // a fresh one of ours
    // a client who signs in at the studio door follows their own landing, never a studio page
    await page.unroute('**/functions/v1/presence/**');
    await installApp(page, { session: null, api: { '/portal/context': { data: { ...CLIENT_CTX.data, is_managed_client: true, sees_full_workspace: false } } } });
    await fakeSignIn(page);
    expect(await signInWith({ path: '/pipeline.html?deal=1', at: Date.now() })).toBe('/client.html');
  });
});

// ── Builder item 935 (Dec 13 review, F399): Set a password asks for the code once ──
// The page checked the emailed code again on every press. A code works once, so after one password the sign-in service
// refused ("New password should be different from the old password."), the next press said the code had expired, and the
// person had to ask for another. Enter in the last box pressed the button again while it was still saving.
// With it, line 774's F820 (the page welcomed a studio's owner and a teammate as a client) and F867 (Connection problem
// was no heading).
test.describe('Set a password (builder item 935)', () => {
  const CODE = '46801357', FIRST = 'my old password', SECOND = 'a brand new password';
  type Answer = 'ok' | 'same' | 'gone' | 'unreached' | 'throws' | 'hold';
  /** The sign-in service as it is: a code works once, and the saves answer in turn. */
  async function oneCode(page: Page, answers: { codes?: Answer[]; saves?: Answer[] } = {}) {
    await page.route(/\/vendor\/supabase-js/, (route) => route.fulfill({ contentType: 'application/javascript', body: `
      window.supabase = { createClient: function (_u, _k, o) {
        var key = o.auth.storageKey, codes = ${JSON.stringify(answers.codes || [])}, saves = ${JSON.stringify(answers.saves || [])}, used = false;
        var calls = window.__calls = [];
        var S = ${JSON.stringify(OWNER_SESSION)};
        var E = { same: { name: 'AuthApiError', status: 422, code: 'same_password', message: 'New password should be different from the old password.' },
          gone: { name: 'AuthSessionMissingError', status: 400, message: 'Auth session missing!' }, unreached: { name: 'AuthRetryableFetchError', status: 0, message: 'Load failed' } };
        var answer = function (how, good) { if (how === 'throws') throw new TypeError('Load failed'); if (how === 'hold') return new Promise(function (res) { window.__letGo = function () { res(good()); }; }); return how && how !== 'ok' ? { data: {}, error: E[how] } : good(); };
        return { auth: {
          getSession: async function () { var s = null; try { s = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {} return { data: { session: s } }; },
          onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
          verifyOtp: async function (p) {
            calls.push('code ' + p.type);
            return answer(codes.shift(), function () {
              if (used || p.token !== '${CODE}' || p.type !== 'recovery') return { data: {}, error: { name: 'AuthApiError', status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } };
              used = true; localStorage.setItem(key, JSON.stringify(S)); return { data: { session: S, user: S.user }, error: null };
            });
          },
          updateUser: async function () { calls.push('save'); return answer(saves.shift(), function () { return { data: { user: S.user }, error: null }; }); },
        } };
      } };` }));
  }
  const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: string[] }).__calls);
  const err = (page: Page) => page.locator('#errBox');
  const typePassword = async (page: Page, pw: string) => { await page.locator('#pw').fill(pw); await page.locator('#pw2').fill(pw); };
  async function arrive(page: Page, answers: Parameters<typeof oneCode>[1], pw = FIRST) {
    await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
    await oneCode(page, answers); await whoami(page, false);
    await page.goto('/set-password.html');
    await page.locator('#em').fill('pat@example.com');
    await page.locator('#code').fill(CODE);
    await typePassword(page, pw);
  }

  test('a password that is refused: the code is not asked for again, and another password goes straight to the save', async ({ page }) => {
    const said: string[] = []; page.on('console', (m) => said.push(m.text()));
    await arrive(page, { saves: ['same'] });
    await page.locator('#saveBtn').click();
    await expect(err(page)).toHaveText('New password should be different from the old password.');
    await expect(err(page)).toBeInViewport();
    await expect(page.locator('#code')).toBeHidden();
    await expect(page.locator('#em')).toBeHidden();
    await expect(page.getByText('Enter the code from your email')).toBeHidden();
    await expect(page.locator('#formState')).toContainText('Your code worked, so you won’t need it again.');
    await expect(page.locator('#saveBtn')).toHaveText('Set my password');
    await typePassword(page, SECOND);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#okBox')).toContainText('all set.');
    expect(await calls(page)).toEqual(['code recovery', 'save', 'save']);
    // neither the code nor a password is kept or written anywhere
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, (document.getElementById('code') as HTMLInputElement).value]));
    for (const secret of [CODE, FIRST, SECOND]) { expect(kept).not.toContain(secret); expect(said.join('\n')).not.toContain(secret); }
    expect(await doorReached(page)).toBe('/studio.html');
  });

  test('Enter while it saves is not a second press', async ({ page }) => {
    await arrive(page, { saves: ['hold'] }, SECOND);
    await page.locator('#pw2').press('Enter');
    await expect.poll(() => calls(page)).toEqual(['code recovery', 'save']);
    await page.locator('#pw2').press('Enter');
    await page.locator('#pw2').press('Enter');
    await expect(page.locator('#saveBtn')).toBeDisabled();
    await page.evaluate(() => (window as unknown as { __letGo: () => void }).__letGo());
    await expect(page.locator('#okBox')).toContainText('all set.');
    await page.locator('#pw2').press('Enter');   // nor in the moment before the page moves on
    expect(await calls(page)).toEqual(['code recovery', 'save']);
    await expect(err(page)).toBeHidden();
  });

  test('the sign-in ran out before the save: it says a fresh code is needed, and the boxes for it are back', async ({ page }) => {
    await arrive(page, { saves: ['gone'] });
    await page.locator('#saveBtn').click();
    await expect(err(page)).toContainText('you need a fresh code');
    await expect(err(page).getByRole('link', { name: 'sign-in page' })).toHaveAttribute('href', '/studio.html');
    await expect(page.locator('#em')).toBeVisible();
    await expect(page.locator('#code')).toBeVisible();
    await expect(page.locator('#code')).toHaveValue('');
    await expect(page.locator('#saveBtn')).toHaveText('Verify code & set password');
    await expect(page.locator('#saveBtn')).toBeEnabled();
  });

  for (const how of ['unreached', 'throws'] as const) {
    test(`the sign-in service can’t be reached (${how}): it says so plainly, and the same button tries again`, async ({ page }) => {
      await arrive(page, { codes: [how], saves: [how] }, SECOND);
      await page.locator('#saveBtn').click();
      await expect(err(page)).toHaveText('We couldn’t reach our sign-in service. Check your internet connection, then press the button again.');
      expect(await calls(page)).toEqual(['code recovery']);
      await expect(page.locator('#code')).toHaveValue(CODE);   // it wasn't used, so it is still there
      await page.locator('#saveBtn').click();
      await expect.poll(() => calls(page)).toEqual(['code recovery', 'code recovery', 'save']);
      await expect(err(page)).toHaveText('We couldn’t reach our sign-in service. Check your internet connection, then press the button again.');
      await page.locator('#saveBtn').click();
      await expect(page.locator('#okBox')).toContainText('all set.');
      expect(await calls(page)).toEqual(['code recovery', 'code recovery', 'save', 'save']);
    });
  }

  test('a link that signs the person in: no code is asked for, nothing is said about one, and it says whose sign-in it is', async ({ page }) => {
    await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
    await oneCode(page); await whoami(page, false);
    const email = 'patricia.owner@averylongbusinessnamewithnobreaksinitatall.example.com';
    await page.addInitScript(([k, s]) => localStorage.setItem(k, s), [STUDIO_REALM, JSON.stringify({ ...OWNER_SESSION, user: { ...OWNER_SESSION.user, email } })]);
    await page.goto('/set-password.html?next=/agency.html');
    await expect(page.locator('#saveBtn')).toHaveText('Set my password');
    await expect(page.locator('#formState')).toContainText(`You’re signed in as ${email}. Now choose a password.`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'a long address stays inside the page').toBeLessThanOrEqual(0);
    const box = await page.locator('#spHello').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(box, 'and inside its own line').toBeLessThanOrEqual(0);
    await expect(page.locator('#formState')).not.toContainText('numbers', { useInnerText: true });
    await expect(page.locator('#code')).toBeHidden();
    await typePassword(page, SECOND);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#okBox')).toContainText('all set.');
    expect(await calls(page)).toEqual(['save']);
  });

  // A browser keeps one sign-in for all its tabs, and the library saves a password for whoever that is at that moment.
  for (const came of ['code', 'link'] as const) {
    test(`somebody else signs in on another tab (they came by a ${came}): that person’s password is left alone, and the page says why`, async ({ page }) => {
      const other = JSON.stringify({ ...OWNER_SESSION, access_token: 'other-token', user: { ...OWNER_SESSION.user, id: 'somebody-else', email: 'sam@example.com' } });
      if (came === 'code') {
        await arrive(page, { saves: ['same'] });
        await page.locator('#saveBtn').click();
        await expect(err(page)).toHaveText('New password should be different from the old password.');
      } else {
        await installApp(page, { session: null, api: { '/portal/context': OWNER_CTX } });
        await oneCode(page); await whoami(page, false);
        await page.addInitScript(([k, s]) => localStorage.setItem(k, s), [STUDIO_REALM, JSON.stringify(OWNER_SESSION)]);
        await page.goto('/set-password.html');
      }
      await expect(page.locator('#saveBtn')).toHaveText('Set my password');
      const before = await calls(page);
      await page.evaluate(([k, s]) => localStorage.setItem(k, s), [STUDIO_REALM, other]);
      await typePassword(page, SECOND);
      await page.locator('#saveBtn').click();
      await expect.poll(() => page.evaluate(() => ['okBox', 'errBox'].some((id) => document.getElementById(id)!.style.display === 'block'))).toBe(true);
      expect(await calls(page), 'nothing is saved for the person who signed in since').toEqual(before);
      await expect(err(page)).toContainText('Somebody else signed in on this browser before the password was saved, so nothing was changed. You need a fresh code.');
      await expect(page.locator('#code')).toBeVisible();
      await expect(page.locator('#saveBtn')).toHaveText('Verify code & set password');
      await expect(page.locator('#saveBtn')).toBeEnabled();
    });
  }

  test('its first words fit a studio’s owner, a teammate and a client; a page that can’t load the sign-in has a heading', async ({ page }) => {
    await installApp(page, { session: null, api: {} });
    await oneCode(page);
    for (const next of ['', '?next=/agency.html', '?next=/get-started.html', '?next=/portal.html']) {
      await page.goto('/set-password.html' + next);
      await expect(page.locator('#formState')).toContainText('Once your password is saved, you go straight in.');
      await expect(page.locator('#formState')).not.toContainText(/work together|approvals/);
    }
    await page.route(/\/vendor\/supabase-js/, (route) => route.fulfill({ status: 503, body: '' }));
    await page.goto('/set-password.html');
    await expect(page.getByRole('heading', { name: 'Connection problem' })).toBeVisible();
    await expect(page.locator('#formState')).toBeHidden();
  });
});
