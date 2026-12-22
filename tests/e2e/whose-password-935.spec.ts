import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';

// ── Set a password: whose it is, and nobody else's (builder item 935) ────────
// A browser keeps one sign-in a door (studio, client) for all its tabs, and more than one person may use it. So:
//   · the address in the reset and invitation emails asks for the email and the code first, whoever is signed in here,
//     and says who that is; the menu's Change your password (?for=me) says whose password it sets, with the way out;
//   · a code or a link signs its person in on this page alone: whoever is signed in at the door stays that, in every tab,
//     and the page asks before it signs anybody in where somebody else is signed in;
//   · a code is asked for once, a wrong one says so, and five wrong ones ask for a new code, sent from this page.
//   · after “Not you?”, and once the password is saved, the page starts afresh: the email and the code are asked for.
// With them the Dec 13 review's F399 (the code asked for again after a refused password), F820 (everybody welcomed as a
// client) and F867 (Connection problem was no heading). getting-in.spec.ts holds which door a person is sent to, and
// two-step-191.spec.ts the app's code.
// These run the app's own copy of the sign-in library against a pretend sign-in service: no mailbox, no real account.
// Safari's engine runs them on the iPad and the iPhone; Chrome at a computer's size, and the main ones at a phone's too.

const STUDIO = 'dds-portal-auth', CLIENT = 'dds-client-auth', HERE = 'dds-set-password';
const FIRST = 'my old password', SECOND = 'a brand new password', APP_CODE = '482913';
type Person = { id: string; email: string; name?: string; door?: 'client'; app?: boolean };
const PAT: Person = { id: '0a0a0a0a-0000-4000-8000-00000000000a', email: 'pat@example.com', name: 'Pat Rivera' };
const SAM: Person = { id: '0b0b0b0b-0000-4000-8000-00000000000b', email: 'sam@example.com' };
const CLEO: Person = { id: '0c0c0c0c-0000-4000-8000-00000000000c', email: 'cleo@example.com', name: 'Cleo', door: 'client' };
type Turn = 'ok' | 'same' | 'ended' | 'used' | 'busy' | 'broken' | 'unreached' | 'hold';

/** The sign-in service as this page knows it: a code works once, a token belongs to one person, and saving a password
 *  signs that person's other sign-ins out. `log` is all it was asked to do, and for whom. */
function service(people: Person[] = [PAT, SAM, CLEO]) {
  const log: string[] = [], live = new Map<string, { who: Person; aal: string; refresh: string }>(), codes = new Map<string, string>();
  const turns: { verify: Turn[]; save: Turn[]; look: Turn[]; send: Turn[]; renew: Turn[] } = { verify: [], save: [], look: [], send: [], renew: [] };
  let made = 0, letGo = () => {};
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const user = (p: Person) => ({ id: p.id, aud: 'authenticated', role: 'authenticated', email: p.email, app_metadata: {}, user_metadata: {}, ...(p.app ? { factors: [{ id: `app-${p.id}`, factor_type: 'totp', status: 'verified' }] } : {}) });
  /** A sign-in of theirs, as the service hands one out and a browser keeps it. */
  function signIn(p: Person, aal = 'aal1', known = p) {
    const exp = Math.floor(Date.now() / 1000) + 3600, refresh = `r${++made}`;
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, email: p.email, exp, aal, session_id: `s${made}` })}.c2ln`;
    live.set(token, { who: p, aal, refresh });
    return { access_token: token, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: user(known) };
  }
  const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const refuse = (route: Route, status: number, error_code: string, msg: string) => answer(route, status, { code: status, error_code, msg });
  /** What the test has it do next instead of its work; true when that answered. */
  async function turn(route: Route, how: Turn = 'ok'): Promise<boolean> {
    if (how === 'hold') await new Promise<void>((go) => { letGo = go; });
    if (how === 'ok' || how === 'hold') return false;
    if (how === 'unreached') await route.abort();
    else if (how === 'busy') await refuse(route, 429, 'over_request_rate_limit', 'Request rate limit reached');
    else if (how === 'broken') await refuse(route, 500, 'unexpected_failure', 'Internal Server Error');
    else if (how === 'ended') await refuse(route, 403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
    else if (how === 'used') await refuse(route, 400, 'refresh_token_already_used', 'Invalid Refresh Token: Already Used');
    else await refuse(route, 422, 'same_password', 'New password should be different from the old password.');
    return true;
  }
  async function serve(route: Route) {
    const req = route.request(), url = new URL(req.url()), at = url.pathname.replace('/auth/v1', ''), how = req.method();
    const body = (req.postDataJSON() || {}) as Record<string, string>, me = live.get((req.headers()['authorization'] || '').replace('Bearer ', ''));
    const gone = () => refuse(route, 403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
    if (at === '/settings') return route.fallback();
    if (at === '/verify') {
      log.push(`code ${body.type}`);
      if (await turn(route, turns.verify.shift())) return;
      const p = people.find((x) => x.email === body.email);
      if (!p || body.type !== 'recovery' || codes.get(p.email) !== body.token) return refuse(route, 403, 'otp_expired', 'Token has expired or is invalid');
      codes.delete(p.email);
      return answer(route, 200, signIn(p));
    }
    if (at === '/user' && how === 'GET') { if (await turn(route, turns.look.shift())) return; return me ? answer(route, 200, user(me.who)) : gone(); }
    if (at === '/user' && how === 'PUT') {
      if (!body.password) return me ? answer(route, 200, user(me.who)) : gone();   // the shell keeps which tips were seen there
      if (await turn(route, turns.save.shift())) return;
      if (!me) return gone();
      if (me.who.app && me.aal !== 'aal2') return refuse(route, 401, 'insufficient_aal', 'AAL2 session is required to update email or password when MFA is enabled.');
      log.push(`password of ${me.who.email}`);
      for (const [t, s] of live) if (s.who.id === me.who.id && s !== me) live.delete(t);
      return answer(route, 200, user(me.who));
    }
    if (at === '/recover') {
      log.push(`new code for ${body.email}, back to ${new URL(url.searchParams.get('redirect_to') || '').pathname}`);
      if (await turn(route, turns.send.shift())) return;
      codes.set(body.email, '97531864');
      return answer(route, 200, {});
    }
    const factor = /^\/factors\/app-([^/]+)\/(challenge|verify)$/.exec(at);
    if (factor && me) {
      if (factor[1] !== me.who.id) return refuse(route, 404, 'mfa_factor_not_found', 'Factor not found');
      if (factor[2] === 'challenge') return answer(route, 200, { id: 'c1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
      log.push(`app code of ${me.who.email}`);
      return body.code === APP_CODE ? answer(route, 200, signIn(me.who, 'aal2')) : refuse(route, 422, 'mfa_verification_failed', 'Invalid TOTP code entered');
    }
    if (at === '/token') { if (await turn(route, turns.renew.shift())) return; const old = [...live].find(([, s]) => s.refresh === body.refresh_token); return old ? answer(route, 200, signIn(old[1].who, old[1].aal)) : refuse(route, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found'); }
    log.push(`${how} ${at}`);   // a sign-out above all: this page never asks for one
    return answer(route, 200, {});
  }
  /** A tab of this browser, with the real sign-in library and this service behind it. */
  async function open(page: Page) {
    await installApp(page, { session: null });
    await page.route(/\/vendor\/supabase-js/, (route) => route.continue());
    await page.route('**/auth/v1/**', serve);
    const whose = (route: Route) => live.get(route.request().headers()['x-dds-user-jwt'] || '')?.who;
    await page.route(/\/presence\/portal\/context(\?|$)/, (route) => { const p = whose(route); return p ? answer(route, 200, { data: p.door === 'client' ? { landing: '/client.html', is_managed_client: true, client_first_name: p.name, nav: [] } : { landing: '/today.html', sees_full_workspace: true, nav: [] } }) : answer(route, 401, { error: 'unauthorized' }); });
    await page.route(/\/presence\/agency\/me(\?|$)/, (route) => { const p = whose(route); return p && !p.door ? answer(route, 200, { data: { agency: 'Juniper Web Co.', email: p.email, name: p.name || '' } }) : answer(route, 403, { error: 'forbidden' }); });
    // the pages it sends people on to
    await page.route((url) => /^\/(portal|studio|agency|client)\.html$/.test(url.pathname), (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>door</title><p id="door">door</p>' }));
    return page;
  }
  /** Signs a person in at a door of this browser, as they would have earlier. */
  async function signedIn(page: Page, door: string, p: Person, known = p) {
    if (page.url() === 'about:blank') await page.goto('/client.html');   // any page of the app: the door above
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [door, JSON.stringify(signIn(p, 'aal1', known))]);
  }
  return { log, codes, turns, live, signIn, open, signedIn, letGo: () => letGo() };
}

const kept = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const keptId = async (page: Page, key: string) => JSON.parse((await kept(page, key)) || 'null')?.user?.id;
const ownCopy = (page: Page) => page.evaluate((k) => sessionStorage.getItem(k), HERE);
/** Whose sign-in a page of the app in this tab sends with its calls now. */
async function worksAs(tab: Page): Promise<string> {
  const [asked] = await Promise.all([tab.waitForRequest('**/e2e-who'), tab.evaluate(() => (window as unknown as { ddsApi: (p: string) => Promise<unknown> }).ddsApi('/e2e-who').then(() => null))]);
  return JSON.parse(Buffer.from((asked.headers()['x-dds-user-jwt'] || '..').split('.')[1], 'base64url').toString() || '{}').email;
}
/** Another tab of the same browser, on a page of the app. */
async function secondTab(context: BrowserContext, s: ReturnType<typeof service>): Promise<Page> {
  const tab = await s.open(await context.newPage());
  await tab.goto('/help.html');
  await tab.waitForFunction(() => typeof (window as unknown as { ddsApi?: unknown }).ddsApi === 'function');
  await settled(tab);   // the menu keeps which tips were seen in the person's account, and writes the sign-in it began with back
  return tab;
}
const err = (page: Page) => page.locator('#errBox'), who = (page: Page) => page.locator('#spWhose'), save = (page: Page) => page.locator('#saveBtn');
const typePassword = async (page: Page, pw = SECOND) => { await page.locator('#pw').fill(pw); await page.locator('#pw2').fill(pw); };
async function typeCode(page: Page, email: string, code: string) { await page.locator('#em').fill(email); await page.locator('#code').fill(code); }
async function typeAppCode(page: Page, code: string) { await page.locator('#stepState input').first().pressSequentially(code); }
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'nothing runs off the side').toBeLessThanOrEqual(0);
const atTheDoor = async (page: Page, at: string) => { await expect(page.locator('#door')).toBeVisible({ timeout: 10_000 }); expect(new URL(page.url()).pathname).toBe(at); };
/** The email and the code are asked for, and nobody's box is ready. */
async function asksForTheCode(page: Page) {
  await expect(page.locator('#em')).toBeVisible();
  await expect(page.locator('#code')).toBeVisible();
  await expect(save(page)).toHaveText('Verify code & set password');
}
async function readyBoxOf(page: Page, whose: string) {
  await expect(who(page)).toHaveText(`This sets the password for ${whose}.`);
  await expect(page.locator('#code')).toBeHidden();
  await expect(save(page)).toHaveText('Set my password');
  await expect(page.getByRole('link', { name: 'Not you? Use the code from your email' })).toBeVisible();
}

// Chrome at a computer's size and at a phone's; the iPad and the iPhone keep their own (Safari's engine)
for (const phone of [false, true]) {
  test.describe(`Set a password: whose it is (builder item 935)${phone ? ', on a phone’s width' : ''}`, () => {
    test.beforeEach(async ({ page }, info) => { test.skip(phone && info.project.name !== 'desktop-chromium', 'this device has its own size'); if (phone) await page.setViewportSize({ width: 375, height: 760 }); });

    test('the address from the email, with somebody signed in here: it asks for the email and the code, and says who that is', async ({ page }) => {
      const s = service(); await s.open(page); await s.signedIn(page, STUDIO, PAT);
      await page.goto('/set-password.html');
      await asksForTheCode(page);
      await expect(who(page)).toHaveText('Pat Rivera (pat@example.com) is signed in here, and stays signed in.');
      await expect(page.locator('#formState')).not.toContainText('you go straight in', { useInnerText: true });   // it asks first, with somebody there
      await typePassword(page); await save(page).click();
      await expect(err(page)).toHaveText('Enter your email.');
      expect(s.log).toEqual([]);
      await page.getByRole('link', { name: 'That’s me, I don’t need a code' }).click();
      await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
    });

    for (const goesIn of [false, true]) {
      test(`a code, while somebody else is signed in here and at work in another tab: only the code’s person gets the password, and ${goesIn ? 'they go in once they say so' : 'the other one stays signed in'}`, async ({ page, context }) => {
        const s = service(); s.codes.set(SAM.email, '46801357');
        await s.open(page); await s.signedIn(page, STUDIO, PAT);
        const before = await kept(page, STUDIO), tab = await secondTab(context, s);
        expect(await worksAs(tab)).toBe(PAT.email);
        await page.goto('/set-password.html');
        await typeCode(page, SAM.email, '46801357'); await typePassword(page); await save(page).click();
        await expect(page.getByRole('heading', { name: 'Your password is saved.' })).toBeFocused();
        await expect(page.locator('#askState')).toContainText('Pat Rivera (pat@example.com) is signed in on this browser. Signing you in here signs them out, in their other tabs too.');
        expect(s.log, 'one password, and nobody signed out').toEqual(['code recovery', `password of ${SAM.email}`]);
        expect(await kept(page, STUDIO), 'the sign-in kept here is the very one it was').toBe(before);
        expect(await worksAs(tab)).toBe(PAT.email);
        await noSidewaysScroll(page);
        if (goesIn) {
          await page.getByRole('button', { name: `Sign in as ${SAM.email}` }).click();
          await atTheDoor(page, '/studio.html');
          expect(await keptId(page, STUDIO)).toBe(SAM.id);
        } else {
          await page.getByRole('button', { name: 'Leave them signed in' }).click();
          await expect(page.locator('#askState')).toContainText('Pat Rivera (pat@example.com) is still signed in here. Use your new password the next time you sign in.');
          await expect(page.locator('#askState').getByRole('button')).toHaveCount(0);
          expect(await kept(page, STUDIO)).toBe(before);
          await tab.reload();
          expect(await worksAs(tab)).toBe(PAT.email);
        }
        expect(await ownCopy(page), 'this page keeps nobody’s sign-in').toBeNull();
        expect(s.log).toHaveLength(2);
      });
    }

    test('Change your password in the menu: it says whose, by name and email, with the way out before the box', async ({ page }) => {
      const s = service(); await s.open(page); await s.signedIn(page, STUDIO, PAT);
      const before = await kept(page, STUDIO);
      await page.goto('/set-password.html?for=me');
      await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
      await expect(page.locator('#pw')).toHaveAccessibleDescription('This sets the password for Pat Rivera (pat@example.com).');
      const way = page.getByRole('link', { name: 'Not you? Use the code from your email' });
      const [above, box] = [(await way.boundingBox())!, (await page.locator('#pw').boundingBox())!];
      expect(above.y + above.height).toBeLessThanOrEqual(box.y);
      expect(above.height, 'a finger’s size').toBeGreaterThanOrEqual(44);
      await way.click();
      await asksForTheCode(page);
      expect(await kept(page, STUDIO), 'the way out signs nobody out').toBe(before);
      await page.goBack();
      await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
      await typePassword(page); await save(page).click();
      await atTheDoor(page, '/studio.html');
      expect(s.log).toEqual([`password of ${PAT.email}`]);
      expect(await keptId(page, STUDIO)).toBe(PAT.id);
    });
  });
}

test.describe('Set a password: codes, links and refusals (builder item 935)', () => {
  test('a client’s code typed where the studio’s owner is signed in: each has a door of their own, so nothing is asked', async ({ page }) => {
    const s = service(); s.codes.set(CLEO.email, '46801357');
    await s.open(page); await s.signedIn(page, STUDIO, PAT);
    const before = await kept(page, STUDIO);
    await page.goto('/set-password.html');
    await typeCode(page, CLEO.email, '46801357'); await typePassword(page); await save(page).click();
    await expect(page.locator('#okBox')).toContainText('Taking you into your portal');
    await atTheDoor(page, '/portal.html');
    expect(await keptId(page, CLIENT)).toBe(CLEO.id);
    expect(await kept(page, STUDIO)).toBe(before);
    expect(s.log).toEqual(['code recovery', `password of ${CLEO.email}`]);
  });

  test('nobody signed in: the menu’s address asks for the code too, and a person’s own older sign-in makes way for the new one', async ({ page }) => {
    const s = service(); s.codes.set(PAT.email, '46801357'); await s.open(page);
    await page.goto('/set-password.html?for=me');
    await asksForTheCode(page);
    await expect(who(page)).toBeHidden();
    await s.signedIn(page, STUDIO, PAT); const older = await kept(page, STUDIO);
    await page.goto('/set-password.html');
    await typeCode(page, PAT.email, '46801357'); await typePassword(page); await save(page).click();
    await atTheDoor(page, '/studio.html');
    expect(await keptId(page, STUDIO)).toBe(PAT.id);
    expect(await kept(page, STUDIO), 'saving the password ended the older one').not.toBe(older);
  });

  for (const since of ['somebody else signs in', 'they sign out'] as const) {
    test(`${since} on another tab before the save: nothing is changed for anybody, and the page says why`, async ({ page }) => {
      const s = service(); await s.open(page); await s.signedIn(page, STUDIO, PAT);
      await page.goto('/set-password.html?for=me');
      await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
      if (since === 'they sign out') await page.evaluate((k) => localStorage.removeItem(k), STUDIO); else await s.signedIn(page, STUDIO, SAM);
      await typePassword(page); await save(page).click();
      await expect(err(page)).toHaveText((since === 'they sign out' ? 'Your sign-in ran out, so nothing was changed.' : 'Somebody else signed in on this browser before the password was saved, so nothing was changed.') + ' Type your email, press “Send a new code”, then enter the code.');
      expect(s.log).toEqual([]);
      await asksForTheCode(page);
      await expect(save(page)).toBeEnabled();
    });
  }

  test('somebody else signs in here while the save is on its way: the password is this person’s, the other stays signed in, and the page asks; whoever its button names goes in', async ({ page }) => {
    const s = service(); s.turns.save.push('hold'); await s.open(page); await s.signedIn(page, STUDIO, PAT);
    await page.goto('/set-password.html?for=me');
    await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
    await typePassword(page); await save(page).click();
    await expect.poll(() => s.turns.save.length, 'the save is on its way').toBe(0);
    await s.signedIn(page, STUDIO, SAM); const theirs = await kept(page, STUDIO);
    s.letGo();
    await expect(page.getByRole('heading', { name: 'Your password is saved.' })).toBeFocused();
    await expect(page.locator('#askState')).toContainText('sam@example.com is signed in on this browser.');
    expect(s.log).toEqual([`password of ${PAT.email}`]);
    expect(await kept(page, STUDIO), 'the sign-in kept here is the very one it was').toBe(theirs);
    await page.getByRole('button', { name: `Sign in as ${PAT.email}` }).click();
    await atTheDoor(page, '/studio.html');
    expect(await keptId(page, STUDIO)).toBe(PAT.id);
    expect(s.log).toHaveLength(1);
  });

  test('somebody else signs in at the studio’s door while a client’s save is on its way: the client reaches their portal, and the other stays signed in', async ({ page }) => {
    const s = service(); s.turns.save.push('hold'); await s.open(page); await s.signedIn(page, STUDIO, CLEO);
    await page.goto('/set-password.html?for=me');
    await readyBoxOf(page, CLEO.email);
    await typePassword(page); await save(page).click();
    await expect.poll(() => s.turns.save.length, 'the save is on its way').toBe(0);
    await s.signedIn(page, STUDIO, SAM); const theirs = await kept(page, STUDIO);
    s.letGo();
    await atTheDoor(page, '/portal.html');
    expect(await keptId(page, CLIENT)).toBe(CLEO.id);
    expect(await kept(page, STUDIO), 'the sign-in kept there is the very one it was').toBe(theirs);
    expect(s.log).toEqual([`password of ${CLEO.email}`]);
  });

  test('whenever somebody else signs in here after the press, their password and their sign-in stay as they are', async ({ page }) => {
    test.setTimeout(60_000);   // the page is opened once for each time it looks who is signed in
    const s = service(); await s.open(page);
    let look = 0, cameIn = true;
    while (cameIn && look < 20) {
      look++; s.log.length = 0;
      await s.signedIn(page, STUDIO, PAT);
      await page.goto('/set-password.html?for=me');
      await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
      await typePassword(page);
      // as from another tab: somebody else is signed in right after the page has looked for the nth time since the press.
      // What another tab writes comes in between two runs of a page's code, never in the middle of one (measured in both engines)
      await page.evaluate(([key, theirs, nth]) => {
        const read = Storage.prototype.getItem, next = new MessageChannel(); let n = 0; sessionStorage.removeItem('e2e-came-in');
        next.port1.onmessage = () => { localStorage.setItem(key, theirs); sessionStorage.setItem('e2e-came-in', '1'); };
        Storage.prototype.getItem = function (k) {
          if (this === localStorage && k === key && ++n === nth) next.port2.postMessage(0);
          return read.call(this, k);
        };
      }, [STUDIO, JSON.stringify(s.signIn(SAM)), look] as const);
      await save(page).click();
      await expect(page.locator('#errBox:visible, #askState:visible, #door')).toBeVisible();
      expect(s.log.filter((did) => did !== `password of ${PAT.email}`), `after look ${look}: nothing is done to anybody else`).toEqual([]);
      cameIn = !!(await page.evaluate(() => sessionStorage.getItem('e2e-came-in')));
      if (cameIn) expect(await keptId(page, STUDIO), `after look ${look}: whoever signed in stays signed in`).toBe(SAM.id);
    }
    expect(look, 'it looks more than once, the last time with nobody new').toBeGreaterThan(2);
    expect(cameIn).toBe(false);
  });

  test('a link from an email, while somebody else is signed in here: it sets the link’s person’s password, and only theirs', async ({ page }) => {
    const s = service(); await s.open(page); await s.signedIn(page, STUDIO, PAT);
    const before = await kept(page, STUDIO), link = s.signIn(SAM);
    await page.goto(`/set-password.html?next=/agency.html#access_token=${link.access_token}&refresh_token=${link.refresh_token}&expires_in=3600&token_type=bearer&type=invite`);
    await readyBoxOf(page, SAM.email);
    await expect(page.locator('#formState')).toContainText('Your link worked. Now choose a password.');
    await expect(page.locator('#formState')).not.toContainText('numbers', { useInnerText: true });   // no code came with it, so none is spoken of
    expect(page.url(), 'the sign-in it carries is out of the address').not.toContain('token');
    await typePassword(page); await save(page).click();
    await expect(page.getByRole('heading', { name: 'Your password is saved.' })).toBeVisible();
    expect(s.log).toEqual([`password of ${SAM.email}`]);
    expect(await kept(page, STUDIO)).toBe(before);
    await page.getByRole('button', { name: `Sign in as ${SAM.email}` }).click();
    await atTheDoor(page, '/agency.html');
  });

  test('a link that no longer works says so and signs nobody out; one that can’t be checked now works after a reload', async ({ page }) => {
    const s = service(); await s.open(page); await s.signedIn(page, STUDIO, PAT);
    const before = await kept(page, STUDIO), used = s.signIn(SAM), good = s.signIn(SAM); s.live.delete(used.access_token);
    for (const hash of ['error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', `access_token=${used.access_token}&refresh_token=${used.refresh_token}`, 'access_token=cut-sh']) {
      await page.goto('/help.html');
      await page.goto(`/set-password.html#${hash}`);
      await expect(err(page)).toHaveText('That link has expired or was already used. No problem. Type your email and press “Send a new code”, or ask whoever invited you to send another.');
      await asksForTheCode(page);
      expect(await kept(page, STUDIO), 'whoever is signed in here stays signed in').toBe(before);
    }
    s.turns.look.push('unreached');
    await page.goto('/help.html');
    await page.goto(`/set-password.html#access_token=${good.access_token}&refresh_token=${good.refresh_token}`);
    await expect(err(page)).toHaveText('We couldn’t check your link just now. Check your internet connection, then reload this page in a minute.');
    await page.reload();
    await readyBoxOf(page, SAM.email);
  });

  test('a wrong code says so; five ask for a new one, sent from this page once a minute, and that one works', async ({ page }) => {
    await page.clock.install();
    const s = service(); s.codes.set(SAM.email, '46801357'); await s.open(page);
    await page.goto('/set-password.html?next=/portal.html');
    await typePassword(page);
    for (let n = 1; n <= 5; n++) {
      await typeCode(page, SAM.email, `1111111${n}`); await save(page).click();
      await expect(err(page)).toHaveText(n < 5 ? 'That code didn’t work. It may have expired: check the latest email, or send a new code.' : 'That’s five wrong tries. Send a new code to keep going.');
      await expect(page.locator('#code')).toHaveValue('');
    }
    await expect(save(page)).toBeDisabled();
    await typeCode(page, SAM.email, '46801357'); await page.locator('#pw2').press('Enter');   // the right one, too late
    expect(s.log).toHaveLength(10);   // each asked as a reset's code, then as an invitation's
    const again = page.locator('#spResend');
    await again.click();
    await expect(page.locator('#spSent')).toHaveText('If that address has an account, a new code is on its way. It works for a short time.');
    await expect(page.locator('#code')).toBeFocused();
    await expect(again).toBeDisabled();
    await expect(again).toHaveText(/^Send a new code in (1:00|0:\d\d)$/);
    expect(s.log.slice(10)).toEqual([`new code for ${SAM.email}, back to /set-password.html`]);
    await page.clock.runFor(62_000);
    await expect(again).toHaveText('Send a new code');
    await expect(again).toBeEnabled();
    await page.locator('#code').fill('97531864'); await save(page).click();
    await expect.poll(() => s.log.at(-1)).toBe(`password of ${SAM.email}`);
  });

  test('no answer, too many asks and a fault of the service are no wrong tries: each says what it is, and the code stays in its box', async ({ page }) => {
    const s = service(); s.codes.set(SAM.email, '46801357'); s.turns.verify.push('unreached', 'busy', 'broken'); s.turns.save.push('unreached');
    await s.open(page);
    await page.goto('/set-password.html');
    await typeCode(page, SAM.email, '46801357'); await typePassword(page);
    for (const words of ['We couldn’t reach our sign-in service. Check your internet connection, then press the button again.', 'Too many tries just now. Wait a few minutes, then try again.', 'We couldn’t check that just now. That’s on our side, not yours. Try again in a minute.']) {
      await save(page).click();
      await expect(err(page)).toHaveText(words);
      await expect(page.locator('#code')).toHaveValue('46801357');
    }
    await save(page).click();   // the code is accepted, and now the save has no answer
    await expect(err(page)).toHaveText('We couldn’t reach our sign-in service. Check your internet connection, then press the button again.');
    await expect(page.locator('#code')).toBeHidden();
    await save(page).click();
    await expect(page.locator('#okBox')).toContainText('all set.');
    expect(s.log).toEqual(['code recovery', 'code recovery', 'code recovery', 'code recovery', `password of ${SAM.email}`]);
  });

  test('a web page in place of the service’s answer is no judgement: the code and the link stay good, and no new code is spoken of', async ({ page }) => {
    const s = service(); s.codes.set(SAM.email, '46801357'); await s.open(page);
    const unreached = 'We couldn’t reach our sign-in service. Check your internet connection, then press the button again.';
    let status = 403;   // whatever stands in front of the service: an office's filter, a limit, the host's own page
    const inFront = (route: Route) => route.fulfill({ status, contentType: 'text/html', body: '<!doctype html><title>Error</title><p>Not the service</p>' });
    await page.goto('/set-password.html');
    await typeCode(page, SAM.email, '46801357'); await typePassword(page);
    await page.route('**/auth/v1/**', inFront);
    for (status of [403, 429, 520]) {
      await save(page).click();
      await expect(err(page)).toHaveText(unreached);
      await expect(page.locator('#code')).toHaveValue('46801357');
      await page.locator('#spResend').click();
      await expect(err(page)).toHaveText(unreached);
      await expect(page.locator('#spSent')).toBeEmpty();
      await expect(page.locator('#spResend')).toBeEnabled();
      await expect(page.locator('#code')).toHaveValue('46801357');
    }
    await page.unroute('**/auth/v1/**', inFront);
    await page.route('**/auth/v1/user', inFront);
    await save(page).click();   // the code is accepted, and the page stands in front of the save
    await expect(err(page)).toHaveText(unreached);
    await expect(page.locator('#code')).toBeHidden();
    await page.unroute('**/auth/v1/user', inFront);
    await save(page).click();
    await atTheDoor(page, '/studio.html');
    expect(s.log).toEqual(['code recovery', `password of ${SAM.email}`]);
    const link = s.signIn(SAM);
    await page.route('**/auth/v1/user', inFront);
    await page.goto(`/set-password.html?next=/agency.html#access_token=${link.access_token}&refresh_token=${link.refresh_token}`);
    await expect(err(page)).toHaveText('We couldn’t check your link just now. Check your internet connection, then reload this page in a minute.');
    await page.unroute('**/auth/v1/user', inFront);
    await page.reload();
    await readyBoxOf(page, SAM.email);
  });

  test('asking for a new code never says who has an account; one that didn’t go says so, and can be asked for at once', async ({ page }) => {
    const s = service(); s.turns.send.push('unreached', 'broken');
    await s.open(page);
    await page.goto('/set-password.html');
    const send = page.locator('#spResend');
    await send.click();
    await expect(err(page)).toHaveText('Type your email first, then press “Send a new code”.');
    await page.locator('#em').fill('nobody@example.com');
    for (const words of ['We couldn’t reach our sign-in service. Check your internet connection, then press the button again.', 'The email didn’t go out. That’s on our side, not yours. Try again in a minute.']) {
      await send.click();
      await expect(err(page)).toHaveText(words);
      await expect(send).toBeEnabled();
      await expect(send).toHaveText('Send a new code');
    }
    // asked twice in a minute, the service answers an address it knows with a wait, and one it doesn't know with nothing
    await page.route('**/auth/v1/recover**', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ code: 429, error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 41 seconds.' }) }));
    await send.click();
    await expect(page.locator('#spSent')).toHaveText('If that address has an account, a new code is on its way. It works for a short time.');
    await expect(err(page)).toBeHidden();
  });

  test('a password that is refused: the code is not asked for again, not after a reload either; another visit starts afresh', async ({ page }) => {
    const said: string[] = []; page.on('console', (m) => said.push(m.text()));
    const s = service(); s.codes.set(PAT.email, '46801357'); s.turns.save.push('same'); await s.open(page);
    await page.goto('/set-password.html');
    await typeCode(page, PAT.email, '46801357'); await typePassword(page, FIRST); await save(page).click();
    await expect(err(page)).toHaveText('New password should be different from the old password.');
    await expect(err(page)).toBeInViewport();
    await readyBoxOf(page, PAT.email);
    await expect(page.locator('#formState')).toContainText('Your code worked, so you won’t need it again. Now choose a password.');
    // neither the code nor a password is kept or written anywhere
    const everything = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state, (document.getElementById('code') as HTMLInputElement).value]));
    for (const secret of ['46801357', FIRST]) { expect(everything).not.toContain(secret); expect(said.join('\n')).not.toContain(secret); }
    await page.reload();
    await readyBoxOf(page, PAT.email);
    await page.goto('/set-password.html?next=/agency.html');   // somebody comes to it anew
    await asksForTheCode(page);
    await expect(who(page)).toBeHidden();
    expect(await ownCopy(page)).toBeNull();
    await page.goBack();
    await asksForTheCode(page);
  });

  for (const came of ['a code', 'a link'] as const) {
    test(`“Not you?” after ${came}: the email and the code are asked for, and a reload keeps it so`, async ({ page }) => {
      const s = service(), link = s.signIn(SAM); s.codes.set(SAM.email, '46801357'); s.turns.save.push('same');
      await s.open(page); await s.signedIn(page, STUDIO, PAT);
      await page.goto('/set-password.html' + (came === 'a link' ? `#access_token=${link.access_token}&refresh_token=${link.refresh_token}` : ''));
      if (came === 'a code') await typeCode(page, SAM.email, '46801357'); else await readyBoxOf(page, SAM.email);
      await typePassword(page, FIRST); await save(page).click();
      await expect(err(page)).toHaveText('New password should be different from the old password.');
      await readyBoxOf(page, SAM.email);
      await page.getByRole('link', { name: 'Not you? Use the code from your email' }).click();
      await expect(who(page)).toHaveText('Pat Rivera (pat@example.com) is signed in here, and stays signed in.');
      await asksForTheCode(page);
      expect(await ownCopy(page), 'this page keeps nobody’s sign-in').toBeNull();
      await page.reload();
      await expect(who(page)).toHaveText('Pat Rivera (pat@example.com) is signed in here, and stays signed in.');
      await asksForTheCode(page);
    });
  }

  test('once the password is saved, a reload asks for the email and the code', async ({ page }) => {
    const s = service(); s.codes.set(SAM.email, '46801357');
    await s.open(page); await s.signedIn(page, STUDIO, PAT);
    await page.goto('/set-password.html');
    await typeCode(page, SAM.email, '46801357'); await typePassword(page); await save(page).click();
    await expect(page.getByRole('heading', { name: 'Your password is saved.' })).toBeFocused();
    await page.reload();
    await expect(who(page)).toHaveText('Pat Rivera (pat@example.com) is signed in here, and stays signed in.');
    await asksForTheCode(page);
    expect(await ownCopy(page), 'this page keeps nobody’s sign-in').toBeNull();
    expect(s.log).toEqual(['code recovery', `password of ${SAM.email}`]);
  });

  test('Enter while it saves is not a second press', async ({ page }) => {
    const s = service(); s.codes.set(PAT.email, '46801357'); s.turns.save.push('hold'); await s.open(page);
    await page.goto('/set-password.html');
    await typeCode(page, PAT.email, '46801357'); await typePassword(page);
    await page.locator('#pw2').press('Enter');
    await expect(save(page)).toHaveText('Saving…');
    await page.locator('#pw2').press('Enter');
    await expect(save(page)).toBeDisabled();
    s.letGo();
    await expect(page.locator('#okBox')).toContainText('all set.');
    await page.locator('#pw2').press('Enter');   // nor in the moment before the page moves on
    await atTheDoor(page, '/studio.html');
    expect(s.log).toEqual(['code recovery', `password of ${PAT.email}`]);
  });

  test('the sign-in is over before the save: it says so, and the boxes for a fresh code are back', async ({ page }) => {
    const s = service(); s.codes.set(PAT.email, '46801357'); s.turns.save.push('ended'); await s.open(page);
    await page.goto('/set-password.html');
    await typeCode(page, PAT.email, '46801357'); await typePassword(page); await save(page).click();
    await expect(err(page)).toHaveText('Your sign-in ran out, so nothing was changed. Type your email, press “Send a new code”, then enter the code.');
    await asksForTheCode(page);
    await expect(page.locator('#code')).toHaveValue('');
    await expect(save(page)).toBeEnabled();
    expect(await ownCopy(page)).toBeNull();
  });

  test('the page stood open for an hour and a copy of its tab renewed the sign-in: that is over too, and it says so at once', async ({ page }) => {
    const s = service(); s.codes.set(PAT.email, '46801357'); s.turns.save.push('same'); await s.open(page);
    await page.goto('/set-password.html');
    await typeCode(page, PAT.email, '46801357'); await typePassword(page); await save(page).click();
    await expect(err(page)).toContainText('different from the old password');
    await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(k) || ''), expires_at: 1 })), HERE);
    s.turns.renew.push('used');
    await save(page).click();
    await expect(err(page)).toContainText('Your sign-in ran out, so nothing was changed.');
    await asksForTheCode(page);
  });

  test('the sign-in can’t be renewed for the save, by a fault of the service: the page says so and gives the button back', async ({ page }) => {
    const s = service(); s.codes.set(PAT.email, '46801357'); s.turns.save.push('same'); await s.open(page);
    await page.goto('/set-password.html');
    await typeCode(page, PAT.email, '46801357'); await typePassword(page); await save(page).click();
    await expect(err(page)).toContainText('different from the old password');
    await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(k) || ''), expires_at: 1 })), HERE);
    s.turns.renew.push('broken');
    await save(page).click();
    await expect(err(page)).toHaveText('We couldn’t reach our sign-in service. Check your internet connection, then press the button again.');
    await expect(save(page)).toHaveText('Set my password');
    await expect(save(page)).toBeEnabled();
    expect(s.log).toEqual(['code recovery']);
  });

  test('two-step sign-in on: the app’s code comes before the save, and it is the code’s person’s', async ({ page }) => {
    const sam = { ...SAM, app: true }, s = service([PAT, sam]); s.codes.set(SAM.email, '46801357');
    await s.open(page); await s.signedIn(page, STUDIO, PAT);
    const before = await kept(page, STUDIO);
    await page.goto('/set-password.html');
    await typeCode(page, SAM.email, '46801357'); await typePassword(page); await save(page).click();
    await expect(page.getByRole('heading', { name: 'One more step.' })).toBeVisible();
    await typeAppCode(page, APP_CODE);
    await expect(page.getByRole('heading', { name: 'Your password is saved.' })).toBeVisible();
    expect(s.log).toEqual(['code recovery', `app code of ${SAM.email}`, `password of ${SAM.email}`]);
    expect(await kept(page, STUDIO)).toBe(before);
    await page.getByRole('button', { name: `Sign in as ${SAM.email}` }).click();
    await atTheDoor(page, '/studio.html');
    expect(s.live.get(JSON.parse((await kept(page, STUDIO)) || '{}').access_token)?.aal, 'the one the app’s code finished').toBe('aal2');
  });

  test('two-step sign-in turned on elsewhere since: Back from the app’s code says nothing ran out; somebody else signing in meanwhile keeps their password', async ({ page }) => {
    const pat = { ...PAT, app: true }, s = service([pat, SAM]); await s.open(page);
    await s.signedIn(page, STUDIO, pat, PAT);   // this browser's copy was kept before it was turned on
    await page.goto('/set-password.html?for=me');
    await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
    await typePassword(page); await save(page).click();
    await expect(page.getByRole('heading', { name: 'One more step.' })).toBeVisible();
    await page.locator('#spStepBack').click();
    await readyBoxOf(page, 'Pat Rivera (pat@example.com)');
    await expect(err(page)).toBeHidden();
    await save(page).click();
    await expect(page.getByRole('heading', { name: 'One more step.' })).toBeVisible();
    await s.signedIn(page, STUDIO, SAM);
    await typeAppCode(page, APP_CODE);
    await expect(err(page)).toContainText('Somebody else signed in on this browser before the password was saved, so nothing was changed.');
    expect(s.log).toEqual([]);
    expect(await keptId(page, STUDIO)).toBe(SAM.id);
  });

  test('from the menu, a client whose sign-in is kept at the studio’s door, two-step on: no answer says so, the next press saves without the app’s code again, and the finished sign-in goes to the client’s door', async ({ page }) => {
    const s = service([PAT, { ...CLEO, app: true }]); await s.open(page); await s.signedIn(page, STUDIO, { ...CLEO, app: true });
    await page.goto('/set-password.html?for=me');
    await readyBoxOf(page, CLEO.email);
    await typePassword(page); await save(page).click();
    await expect(page.getByRole('heading', { name: 'One more step.' })).toBeVisible();
    s.turns.look.push('unreached');
    await typeAppCode(page, APP_CODE);
    await expect(err(page)).toHaveText('We couldn’t reach our sign-in service. Check your internet connection, then press the button again.');
    await readyBoxOf(page, CLEO.email);
    await save(page).click();
    await atTheDoor(page, '/portal.html');
    expect(s.log).toEqual([`app code of ${CLEO.email}`, `password of ${CLEO.email}`]);
    expect(s.live.get(JSON.parse((await kept(page, CLIENT)) || '{}').access_token)?.aal, 'the one the app’s code finished').toBe('aal2');
    expect(await kept(page, STUDIO), 'and it is kept at one door only').toBeNull();
  });

  test('its first words fit a studio’s owner, a teammate and a client; a page that can’t load the sign-in has a heading', async ({ page }) => {
    const s = service(); await s.open(page);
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

  test('a long name and a long address stay inside the page, and each state reads well to a screen reader', async ({ page }, info) => {
    test.setTimeout(60_000);   // axe reads the page three times
    const long = 'patricia.owner@averylongbusinessnamewithnobreaksinitatall.example.com';
    const s = service([{ ...PAT, email: long, name: 'Patricia Wilhelmina Featherstonehaugh-Montgomery' }, { ...SAM, email: `sam.${long}` }]); s.codes.set(`sam.${long}`, '46801357');
    if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width: 340, height: 760 });
    await s.open(page); await s.signedIn(page, STUDIO, { ...PAT, email: long, name: 'Patricia Wilhelmina Featherstonehaugh-Montgomery' });
    const reads = async () => {
      await noSidewaysScroll(page);
      const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(found.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
    };
    await page.goto('/set-password.html?for=me');
    await readyBoxOf(page, `Patricia Wilhelmina Featherstonehaugh-Montgomery (${long})`);
    await reads();
    await page.goto('/set-password.html');
    await expect(who(page)).toContainText('is signed in here, and stays signed in.');
    await reads();
    await typeCode(page, `sam.${long}`, '46801357'); await typePassword(page); await save(page).click();
    await expect(page.getByRole('button', { name: `Sign in as sam.${long}` })).toBeVisible();
    await reads();
  });
});
