// ── Builder list item 677, finding F252: a code is on its way only when the sign-in service took the request ──
//   deno run --allow-read tests/presence/code_on_its_way_677_test.mjs
// The sign-in doors, the handover page and Change password all read the sign-in service's answer through
// fresh-code.js. This drives its two readers, codeAsked and unjudged, with every answer that service gives:
// what went, what didn't and why, and that an address without an account reads exactly like one with it.
// The pages themselves are in tests/e2e/code-not-sent-677.spec.ts.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// the file as a page loads it, with a clock of its own so nobody waits 20 seconds
let late = [];
const page = { setTimeout: (f, ms) => { late.push({ f, ms }); return late.length; } };
const win = {};
new Function('window', 'document', 'setTimeout', Deno.readTextFileSync(new URL('../../fresh-code.js', import.meta.url)))(win, {}, page.setTimeout);
const { codeAsked, unjudged } = win.ddsFresh;

const api = (status, code, message) => ({ name: 'AuthApiError', status, code, message });
const NET = 'That didn’t go through. Check your connection and try again.';
const OURS = 'That’s on our side, not yours. Try again in a minute.';
const NO_ACCOUNT = api(422, 'otp_disabled', 'Signups not allowed for otp');
const SOON = api(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 37 seconds.');
const answers = (error) => codeAsked(async () => ({ data: {}, error }));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const WENT = { went: true, wait: 60 };

{
  ok('taken: a code is on its way, and another can be asked for in a minute', same(await answers(null), WENT));
  ok('an address with no account reads exactly the same', same(await answers(NO_ACCOUNT), WENT) && same(await answers({ status: 422, message: 'Signups not allowed for otp' }), WENT));
  ok('…and so does one a code went to a moment ago: only such an address is told to wait', same(await answers(SOON), WENT) && same(await answers(api(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this once every 60 seconds')), WENT));
  const slow = await answers(api(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 180 seconds.'));
  ok('a longer wait than a minute is counted down in full', same(slow, { went: true, wait: 180 }), JSON.stringify(slow));
}
{
  const cases = [
    ['no connection', { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, NET],
    ['the service was out (502, 503 and 504 come back as this)', { name: 'AuthRetryableFetchError', status: 503, message: '{}' }, 'The email didn’t go out. ' + OURS],
    ['the mail service said no', api(500, 'unexpected_failure', 'Error sending magic link email'), 'The email didn’t go out. ' + OURS],
    ['an answer the library couldn’t read', { name: 'AuthUnknownError', message: 'Unexpected token <' }, 'The email didn’t go out. ' + OURS],
    ['too many tries from here', api(429, 'over_request_rate_limit', 'Request rate limit reached'), 'Too many tries just now, so no email went out. Wait a few minutes, then try again.'],
    ['the hour’s emails are used up', api(429, 'over_email_send_rate_limit', 'email rate limit exceeded'), 'Too many tries just now, so no email went out. Wait a few minutes, then try again.'],
    ['not an email address', api(400, 'validation_failed', 'Unable to validate email address: invalid format'), 'That doesn’t look like an email address. Check it and try again.'],
  ];
  for (const [what, error, message] of cases) {
    const got = await answers(error);
    ok(`${what}: nothing went, and it says why`, same(got, { went: false, message }), JSON.stringify(got));
  }
  const threw = await codeAsked(async () => { throw new TypeError('Load failed'); });
  const sync = await codeAsked(() => { throw new TypeError('no library'); });
  ok('a request that threw, even at once: nothing went', same(threw, { went: false, message: NET }) && same(sync, { went: false, message: NET }), JSON.stringify([threw, sync]));
  ok('none of the words that say so claim an email is coming', cases.every(([, , m]) => !/on its way|sent it|check your email/i.test(m)));
}
{
  late = [];
  const waiting = codeAsked(() => new Promise(() => {}));
  await Promise.resolve();
  ok('no answer: it waits 20 seconds, no longer', late.length === 1 && late[0].ms === 20000, JSON.stringify(late.map((l) => l.ms)));
  late[0].f();
  const got = await waiting;
  ok('…then says it can’t tell, and never that a code is on its way', got.went === false && got.message === 'We didn’t hear back, so we can’t tell if the email went out. Check your inbox, or try again.', JSON.stringify(got));
}
{
  ok('a code or password the service judged wrong stays the page’s to say', unjudged(null) === '' && unjudged(api(403, 'otp_expired', 'Token has expired or is invalid')) === '' && unjudged(api(400, 'invalid_credentials', 'Invalid login credentials')) === '' && unjudged({ message: 'Token has expired or is invalid' }) === '');
  ok('one it never judged is not wrong: no connection, too many tries, or the service out', unjudged({ name: 'AuthRetryableFetchError', status: 0 }) === NET &&
    unjudged(api(429, 'over_request_rate_limit', 'Request rate limit reached')) === 'Too many tries just now. Wait a few minutes, then try again.' &&
    [{ name: 'AuthRetryableFetchError', status: 503 }, api(500, 'unexpected_failure', 'Database error'), { name: 'AuthUnknownError' }].every((e) => unjudged(e) === 'We couldn’t check that just now. ' + OURS));
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed} passed, ${results.length - passed} failed`);
if (passed !== results.length) Deno.exit(1);
