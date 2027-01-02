import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, OWNER_SESSION } from './helpers/app';
import { pinClock, PINNED_NOW } from './helpers/clock';

// Builder item 677, finding F252 (Dec 22 2026): the sign-in doors said "we've sent it a sign-in code"
// whatever became of the request, so somebody with no connection, or on a day the mail service said no,
// waited for an email that was never coming. "Forgot your password?" did the same.
//
// These tests run the sign-in library itself (vendor/supabase-js), not a stand-in for it: only its
// server is stood in for, with the answers that server gives, so the pages are handed what they are
// really handed. No mailbox, no real account, nothing leaves this machine.

const said = (status: number, code: string, message: string) => (r: Route) => r.fulfill({
  status, contentType: 'application/json', body: JSON.stringify({ code, message }),
  headers: { 'x-supabase-api-version': '2024-01-01', 'access-control-expose-headers': 'X-Supabase-Api-Version' },
});
const SERVICE = {
  // the address can sign in, and its code went
  sent: (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
  // no account with that address: asking for a sign-in code is refused (create_user is false)
  noAccount: said(422, 'otp_disabled', 'Signups not allowed for otp'),
  // only an address that can sign in is told this: one went to it less than a minute ago
  tooSoon: said(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 37 seconds.'),
  // the same for every address: too many tries from here, or the mail or the whole service is out
  tooMany: said(429, 'over_request_rate_limit', 'Request rate limit reached'),
  mailSaidNo: said(500, 'unexpected_failure', 'Error sending magic link email'),
  down: (r: Route) => r.fulfill({ status: 503, contentType: 'text/html', body: '<html><body>Service Unavailable</body></html>' }),
  offline: (r: Route) => r.abort('internetdisconnected'),
  silent: () => { /* never answers */ },
};
type Said = keyof typeof SERVICE;

const EMAIL = 'pat@bakery.example';
const OFFLINE = 'That didn’t go through. Check your connection and try again.';
const DOWN = 'The email didn’t go out. That’s on our side, not yours. Try again in a minute.';
const BUSY = 'Too many tries just now, so no email went out. Wait a few minutes, then try again.';

/** A door with the real sign-in library on it. Answers how many times each thing was asked for. The clock is held, as in
 *  every test that writes a date down; `timers` lets a test run the page's minutes on by hand; `without` is a file that
 *  doesn't load. */
async function door(page: Page, path: string, first: Said, { timers = false, without = '' } = {}) {
  const state = { answer: first, asked: { otp: 0, recover: 0, verify: 0, token: 0 } };
  await pinClock(page, PINNED_NOW, { ticking: timers });
  await installApp(page, { session: null, api: {} });
  await page.route(/\/vendor\/supabase-js/, (r) => r.continue());   // the library itself
  await page.route(/\/auth\/v1\/(otp|recover|verify|token)(\?|$)/, (r) => {
    state.asked[/\/v1\/(\w+)/.exec(new URL(r.request().url()).pathname)![1] as 'otp']++;
    return SERVICE[state.answer](r);
  });
  if (without) await page.route(`**/${without}*`, (r) => r.abort());
  await page.goto(path);
  return state;
}

// the two doors: where the email goes, the button that asks for a code, and where trouble is said
const DOORS = [
  { name: 'client door', path: '/portal.html', ask: '#sendGo', form: '#emailPanel', trouble: '#errEmail', password: async (page: Page) => { await page.locator('#toPw').click(); }, pwForm: '#pwPanel', pwEmail: '#empw' },
  { name: 'studio door', path: '/studio.html', ask: '#codeSend', form: '#loginPanel', trouble: '#err', password: async () => {}, pwForm: '#loginPanel', pwEmail: '#em' },
];
/** Every word on the sheet somebody can see, with the countdown's figure taken out. */
const words = async (page: Page) => (await page.locator('.card').innerText()).replace(/\d:\d\d/g, '#:##').replace(/\s+/g, ' ').trim();
const kept = (page: Page) => page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));

for (const d of DOORS) test.describe(`Builder 677 (F252): the ${d.name} says a code is on its way only when it is`, () => {
  for (const [answer, message] of [['offline', OFFLINE], ['mailSaidNo', DOWN], ['down', DOWN], ['tooMany', BUSY]] as Array<[Said, string]>) {
    test(`asking for a code, ${answer}: the page says it didn't go and stays put; the same button tries again`, async ({ page }) => {
      const service = await door(page, d.path, answer);
      await page.locator('#em').fill(EMAIL);
      await page.locator(d.ask).click();
      await expect(page.locator(d.trouble)).toHaveText(message);
      await expect(page.locator(d.form)).toBeVisible();
      await expect(page.locator('#codePanel')).toBeHidden();
      expect(await words(page)).not.toMatch(/on its way|we.ve sent|we sent/i);
      await expect(page.locator(d.ask)).toBeEnabled();
      await expect(page.locator(d.ask)).toHaveText('Email me a code');
      await expect(page.locator('#em')).toHaveValue(EMAIL);
      expect(await kept(page)).not.toContain('bakery');   // the address is written down nowhere

      service.answer = 'sent';
      await page.locator(d.ask).click();
      await expect(page.locator('#codeSub')).toContainText(`If ${EMAIL} can sign in here, a code is on its way.`);
      await expect(page.locator(d.trouble)).toBeHidden();
      expect(service.asked.otp).toBe(2);
    });
  }

  test('no answer at all: after a while it says so, and never "on its way"', async ({ page }) => {
    await door(page, d.path, 'silent', { timers: true });
    await page.locator('#em').fill(EMAIL);
    await page.locator(d.ask).click();
    await expect(page.locator(d.ask)).toHaveText('Sending…');
    await page.clock.runFor(21_000);
    await expect(page.locator(d.trouble)).toHaveText('We didn’t hear back, so we can’t tell if the email went out. Check your inbox, or try again.');
    await expect(page.locator(d.ask)).toBeEnabled();
    await expect(page.locator('#codePanel')).toBeHidden();
  });

  test('the file that reads the answer doesn’t load: the door still asks, and still never takes no answer for a yes', async ({ page }) => {
    const service = await door(page, d.path, 'offline', { without: 'sign-in-said.js' });
    await page.locator('#em').fill(EMAIL);
    await page.locator(d.ask).click();
    await expect(page.locator(d.trouble)).toHaveText(OFFLINE);
    await expect(page.locator('#codePanel')).toBeHidden();
    service.answer = 'sent';
    await page.locator(d.ask).click();
    await expect(page.locator('#codeSub')).toContainText(`If ${EMAIL} can sign in here, a code is on its way.`);
    expect(service.asked.otp).toBe(2);
  });

  test('an address with an account and one without read the same, and so does one asked for twice in a minute', async ({ page }) => {
    const read: Record<string, string> = {}, wait: Record<string, number> = {};
    for (const answer of ['sent', 'noAccount', 'tooSoon'] as Said[]) {
      await page.goto('about:blank');
      await door(page, d.path, answer);
      await page.locator('#em').fill(EMAIL);
      await page.locator(d.ask).click();
      await expect(page.locator('#codePanel')).toBeVisible();   // a code that has come can be typed
      read[answer] = await words(page);
      const [, m, s] = /(\d):(\d\d)/.exec(await page.locator('#resend').innerText())!;
      wait[answer] = Number(m) * 60 + Number(s);
    }
    expect(read.sent).toContain(`If ${EMAIL} can sign in here, a code is on its way.`);
    expect(read.noAccount).toBe(read.sent);
    expect(read.tooSoon).toBe(read.sent);
    // how long until another can be asked for, and it is the same minute for all three
    for (const answer of ['sent', 'noAccount', 'tooSoon']) { expect(wait[answer], answer).toBeGreaterThan(50); expect(wait[answer], answer).toBeLessThanOrEqual(60); }
  });

  test('"Send a new code" that didn’t go says so, keeps what was typed, and can be pressed again at once', async ({ page }) => {
    const service = await door(page, d.path, 'sent', { timers: true });
    await page.locator('#em').fill(EMAIL);
    await page.locator(d.ask).click();
    await expect(page.locator('#codePanel')).toBeVisible();
    await page.locator('#code').fill('4821');
    await page.clock.runFor(61_000);
    service.answer = 'offline';
    await page.locator('#resend').click();
    await expect(page.locator('#errCode')).toHaveText(OFFLINE);
    await expect(page.locator('#resend')).toHaveText('Send a new code');   // no minute's wait for one that never went
    await expect(page.locator('#resend')).toBeEnabled();
    await expect(page.locator('#code')).toHaveValue('4821');
    service.answer = 'sent';
    await page.locator('#resend').click();
    await expect(page.locator('#resend')).toHaveText(/^Send a new code in (1:00|0:5\d)$/);
    await expect(page.locator('#errCode')).toBeHidden();
    await expect(page.locator('#code')).toHaveValue('');
    expect(service.asked.otp).toBe(3);
  });

  test('Forgot your password: the same, and it moves on only when a code is on its way', async ({ page }) => {
    const service = await door(page, d.path, 'offline');
    await d.password(page);
    await page.locator(d.pwEmail).fill(EMAIL);
    for (const [answer, message] of [['offline', OFFLINE], ['mailSaidNo', DOWN], ['tooMany', BUSY]] as Array<[Said, string]>) {
      service.answer = answer;
      await page.locator('#forgot').click();
      await expect(page.locator('#err')).toHaveText(message);
      await expect(page.locator(d.pwForm)).toBeVisible();
      await expect(page.locator('#resetSent')).toBeHidden();
      expect(await words(page)).not.toMatch(/on its way/i);
      expect(await kept(page)).not.toContain('bakery');
      await expect(page.locator('#forgot')).toBeEnabled();
    }
    const read: string[] = [];
    for (const answer of ['sent', 'tooSoon'] as Said[]) {   // with no account the service answers as if it had sent one
      service.answer = answer;
      await page.locator('#forgot').click();
      await expect(page.locator('#resetSent')).toBeVisible();
      read.push(await words(page));
      await page.locator('#backToLogin').click();
      await d.password(page);
    }
    expect(read[0]).toContain('a code is on its way');
    expect(read[1]).toBe(read[0]);
    expect(service.asked.recover).toBe(5);
  });

  test('a code or a password that couldn’t be checked is not called wrong', async ({ page }) => {
    const service = await door(page, d.path, 'sent');
    await page.locator('#em').fill(EMAIL);
    await page.locator(d.ask).click();
    await expect(page.locator('#codePanel')).toBeVisible();
    for (const [answer, message] of [['offline', OFFLINE], ['down', 'We couldn’t check that just now. That’s on our side, not yours. Try again in a minute.'], ['tooMany', 'Too many tries just now. Wait a few minutes, then try again.']] as Array<[Said, string]>) {
      service.answer = answer;
      for (let i = 0; i < 2; i++) {   // six tries in all: none of them counts towards the five wrong ones
        await page.locator('#code').fill('48213579');
        await page.locator('#codeGo').click();
        await expect(page.locator('#errCode')).toHaveText(message);
        await expect(page.locator('#code')).toHaveValue('48213579');   // the code is still there to try again
        await expect(page.locator('#codeGo')).toBeEnabled();
      }
    }
    expect(service.asked.verify).toBe(6);
    // and the password way, on the door's own form
    await page.reload();
    await d.password(page);
    await page.locator(d.pwEmail).fill(EMAIL);
    await page.locator('#pw').fill('not a real one');
    service.answer = 'offline';
    await page.locator('#go').click();
    await expect(page.locator('#err')).toHaveText(OFFLINE);
    await expect(page.locator('#go')).toBeEnabled();
  });
});

// The same was true in two smaller places: the page a handover's email opens (its own small sign-in), and
// Change password in a client's own settings.
test.describe('Builder 677 (F252): the two smaller places that ask for an email', () => {
  test('the handover page says a code is on its way only when it is', async ({ page }) => {
    const service = await door(page, '/transfer.html', 'offline');
    await page.locator('#em').fill(EMAIL);
    for (const [answer, message] of [['offline', OFFLINE], ['mailSaidNo', DOWN], ['tooMany', BUSY]] as Array<[Said, string]>) {
      service.answer = answer;
      await page.locator('#go').click();
      await expect(page.locator('#sent')).toHaveText(message);
      await expect(page.locator('#go')).toBeEnabled();
    }
    for (const answer of ['sent', 'noAccount', 'tooSoon'] as Said[]) {
      service.answer = answer;
      await page.locator('#go').click();
      await expect(page.locator('#box')).toContainText(`If ${EMAIL} has an account, a code is on its way.`);
      await page.getByRole('button', { name: 'Use a different email' }).click();
      await page.locator('#em').fill(EMAIL);
    }
    expect(service.asked.otp).toBe(6);
  });

  test('a client’s Change password says a code is coming only when it is', async ({ page }) => {
    // signed in for real as far as the library knows: a sign-in kept on this device, with two-step off
    const token = 'e30.' + Buffer.from(JSON.stringify({ sub: 'e2e-owner', aal: 'aal1', amr: [] })).toString('base64') + '.sig';
    await page.addInitScript((s) => localStorage.setItem('dds-client-auth', JSON.stringify(s)), { ...OWNER_SESSION, access_token: token });
    const service = await door(page, 'about:blank', 'mailSaidNo');
    await installApp(page, { api: { '/portal/context': { data: { site_role: 'client_reviewer', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], landing: '/client.html', is_client_portal: true, is_managed_client: true, sees_full_workspace: false, capabilities: [], nav: [] } } } });
    await page.route(/\/vendor\/supabase-js/, (r) => r.continue());
    await page.route(/\/auth\/v1\/user(\?|$)/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...OWNER_SESSION.user, factors: [] }) }));
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="account"]').click();
    for (const [answer, message] of [['mailSaidNo', DOWN], ['offline', OFFLINE]] as Array<[Said, string]>) {
      service.answer = answer;
      await page.locator('#chgpw').click();
      await expect(page.locator('#toast')).toHaveText(message);
      await expect(page.locator('#chgpw')).toBeEnabled();
    }
    service.answer = 'sent';
    await page.locator('#chgpw').click();
    await expect(page.locator('#toast')).toHaveText('Check your email for a code to set a new password.');
    expect(service.asked.recover).toBe(3);
  });
});
