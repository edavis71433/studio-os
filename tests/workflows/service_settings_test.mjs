// ── The release's check of the live services against the code (builder item 792) ──────────────
//   deno run --allow-read --allow-write --allow-run --allow-env --allow-net tests/workflows/service_settings_test.mjs
// scripts/service-settings.mjs reads the real services before a release and stops it when one
// disagrees with the code. Here it runs against stand-in services: first its own functions with a
// stand-in fetch (no network at all), then the real command on this machine against a stand-in
// server, the way deploy.yml runs it. Also held here: the Dec 14 state (codes of 8 digits, pages
// that took 6) fails the release; every return address the code asks for is on the script's list;
// every event the webhook reads is on its Stripe list; nothing is written to a service and no secret
// reaches the log; and deploy.yml waits for the check and runs the sign-in smoke test where it should.
import {
  readCode, readReturns, everyMinutes, SKIP_PHRASE, STRIPE_EVENTS, globToRegExp, returnAllowed, judgeAuthConfig, judgePublicSettings, judgeServerOrigin,
  judgeRestConfig, judgeCron, cronQueries, judgeNetlifySite, judgeMailDns, judgeStripeWebhooks, gate, signIn,
} from '../../scripts/service-settings.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url);
const ROOT_PATH = fileURLToPath(ROOT);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? `  (${note})` : ''}`); };
const errorsOf = (r) => r.findings.filter((f) => f.level === 'error').map((f) => f.text);
const levels = (r) => r.findings.map((f) => f.level);

// ── What the code assumes, read from the code ─────────────────────────────────────────────────
const CODE = readCode();
ok('reads the sign-in pages\' code box: 6 to 10 digits, on both doors', CODE.code.min === 6 && CODE.code.max === 10 && /^studio\.html:\d+ and portal\.html:\d+$/.test(CODE.code.at), JSON.stringify(CODE.code));
ok('reads the pages\' "Send a new code" wait (60 seconds) and the shortest password (8)', CODE.resendWait.secs === 60 && CODE.passwordMin.n === 8, JSON.stringify([CODE.resendWait, CODE.passwordMin]));
ok('reads the database row cap the server pages by (1,000) and the 15-minute chore', CODE.dbMaxRows.n === 1000 && CODE.cron.name === 'presence-cycle' && CODE.cron.schedule === '*/15 * * * *');
ok('reads the project, its public key and the app\'s and free tools\' addresses from the code', CODE.ref === 'qksstlqzbhesadrrofgn' && CODE.anonKey.length > 100 && CODE.appHost === 'https://app.davisdigitalstudio.com' && CODE.toolsHost === 'https://tools.davisdigitalstudio.com');
ok('reads what the two emails must carry from the templates kept in the repository', CODE.templates.magic_link.needs.join() === 'Token' && CODE.templates.recovery.needs.join() === 'Token', JSON.stringify(CODE.templates));
ok('reads the webhook\'s Stripe version and the sending domain', /^\d{4}-\d{2}-\d{2}\.[a-z]+$/.test(CODE.stripe.version) && CODE.mailDomain.domain === 'davisdigitalstudio.com');
// It follows the code: a door that took 6, as before Dec 14, is read as 6.
const asBefore = (file) => {
  const text = read(file);
  if (file === 'studio.html' || file === 'portal.html') return text.replace(/(<input id="code"[^>]*?maxlength=")\d+"/, '$16"');
  return text;
};
const BEFORE = readCode(asBefore);
ok('follows the pages: doors whose code box takes 6, as on Dec 14, are read as 6', BEFORE.code.min === 6 && BEFORE.code.max === 6, JSON.stringify(BEFORE.code));
let threw = '';
try { readCode((f) => (f === 'portal.html' ? read(f).replace(/<input id="code"/, '<input id="kode"') : read(f))); } catch (e) { threw = e.message; }
ok('a code box it can\'t find stops it, naming the file', /code box in portal\.html/.test(threw), threw);

// ── Every return address the code asks for is on the list ─────────────────────────────────────
// The pages: emailRedirectTo / redirectTo, straight from location.origin or through a variable.
const asked = [];
const pageFiles = [...Deno.readDirSync(ROOT)].filter((e) => e.isFile && /\.(html|js)$/.test(e.name)).map((e) => e.name);
for (const f of pageFiles) {
  const text = read(f);
  for (const m of text.matchAll(/\b(?:emailRedirectTo|redirectTo)\s*:\s*(location\.origin\s*\+\s*'([^']+)'|([A-Za-z_$][\w$]*))/g)) {
    let path = m[2];
    if (!path && m[3]) path = new RegExp(`\\bvar\\s+${m[3]}\\s*=\\s*location\\.origin\\s*\\+\\s*'([^']+)'`).exec(text)?.[1];
    asked.push({ where: f, path: path || `?${m[3]}` });
  }
}
// The server: the sign-in links it makes and the set-password links, and the pages its invites land on.
const serverFiles = [];
const walk = (dir) => { for (const e of Deno.readDirSync(new URL(dir, ROOT))) { if (e.isDirectory) walk(`${dir}${e.name}/`); else if (e.name.endsWith('.ts')) serverFiles.push(`${dir}${e.name}`); } };
walk('supabase/functions/');
for (const f of serverFiles) {
  const text = read(f);
  for (const m of text.matchAll(/mintSignInLink\([^,()]+,\s*(?:'([^']+)'|`([^`$]+))/g)) asked.push({ where: f, path: m[1] || m[2] });
  for (const m of text.matchAll(/generateSetPasswordLink\([^,()]+,\s*`\$\{base\}([^`$]+)`/g)) asked.push({ where: f, path: m[1] });
  if (/sendInviteLink\(/.test(text)) for (const m of text.matchAll(/\bnext:\s*([^,}]+)/g)) for (const p of m[1].matchAll(/['`](\/[^'`$]+)/g)) asked.push({ where: f, path: p[1] });
}
const RETURNS = CODE.returns;
ok('the return addresses are one list beside the pages, sign-in-returns.json, with ids made concrete', RETURNS.length === 9 && readReturns().length === 9 && RETURNS.some((r) => r.path.includes('studio=00000000-0000-4000-8000-000000000000')) && !RETURNS.some((r) => r.path.includes('<id>')));
const listed = (p) => RETURNS.some((r) => r.path === p || r.path.startsWith(p));
const loose = asked.filter((a) => !listed(a.path));
ok('finds the return addresses the code asks for, on the pages and on the server', asked.length >= 14 && asked.some((a) => a.where === 'transfer.html') && asked.some((a) => a.where.endsWith('lib/site_transfer.ts')) && asked.some((a) => a.where.endsWith('routes/admin.ts')), `${asked.length}: ${asked.map((a) => `${a.where} ${a.path}`).join('; ')}`);
ok('every return address the code asks for is on the list in sign-in-returns.json', !loose.length, loose.map((a) => `${a.where} asks for ${a.path}`).join('; '));
const unasked = RETURNS.filter((r) => !asked.some((a) => r.path === a.path || r.path.startsWith(a.path)));
ok('every address on the list is still asked for somewhere', !unasked.length, unasked.map((r) => r.path).join(', '));

// ── Every event the webhook reads is on the Stripe list ───────────────────────────────────────
const hook = read('supabase/functions/stripe-webhook/index.ts');
const mainStart = hook.indexOf("if (type === 'checkout.session.completed')");
const compared = [...new Set([...hook.slice(mainStart).matchAll(/type === '([a-z_.]+)'/g)].map((m) => m[1]))];
const ALSO = ['invoice.payment_succeeded'];   // read too, but invoice.paid covers it: the endpoint needn't send it
ok('finds the events the webhook\'s main handler compares', mainStart > 0 && compared.length >= 18, compared.join(', '));
ok('every one of them is on the Stripe list, or covered by another', compared.every((e) => STRIPE_EVENTS.includes(e) || ALSO.includes(e)), compared.filter((e) => !STRIPE_EVENTS.includes(e) && !ALSO.includes(e)).join(', '));
ok('every event on the Stripe list is one the webhook reads', STRIPE_EVENTS.every((e) => compared.includes(e)), STRIPE_EVENTS.filter((e) => !compared.includes(e)).join(', '));
ok('…and the list the webhook asks for at its top names each of them', STRIPE_EVENTS.every((e) => {
  const [group, last] = [e.slice(0, e.lastIndexOf('.')), e.slice(e.lastIndexOf('.') + 1)];
  const top = hook.slice(0, hook.indexOf('Builder item 312'));
  return top.includes(e) || new RegExp(`${group.replace(/\./g, '\\.')}\\.[a-z_ /]*\\b${last}\\b`).test(top);
}));

// ── The sign-in service's rule for return addresses ───────────────────────────────────────────
const APP = 'https://app.davisdigitalstudio.com';
ok('a ** entry covers every page and its query', globToRegExp(`${APP}/**`).test(`${APP}/studio.html`) && globToRegExp(`${APP}/**`).test(`${APP}/set-password.html?next=/portal.html`));
ok('a single * stops at a dot, as the sign-in service reads it, so /* does not cover /studio.html', !globToRegExp(`${APP}/*`).test(`${APP}/studio.html`) && globToRegExp(`${APP}/*`).test(`${APP}/studio`));
ok('*.html covers one page but not a page in a folder', globToRegExp(`${APP}/*.html`).test(`${APP}/studio.html`) && !globToRegExp(`${APP}/*.html`).test(`${APP}/a/b.html`));
ok('{a,b} and ? work as the sign-in service reads them', globToRegExp(`${APP}/{studio,portal}.html`).test(`${APP}/portal.html`) && !globToRegExp(`${APP}/{studio,portal}.html`).test(`${APP}/agency.html`) && globToRegExp('https://?.example.com/**').test('https://a.example.com/x') && !globToRegExp('https://?.example.com/**').test('https://ab.example.com/x'));
ok('an address on the Site URL\'s own host is always allowed', returnAllowed(`${APP}/studio.html`, `${APP}/`, '') && !returnAllowed(`${APP}/studio.html`, 'https://davisdigitalstudio.com', ''));
ok('a list entry for another site allows nothing here', !returnAllowed(`${APP}/studio.html`, 'https://davisdigitalstudio.com', 'https://app.example.com/**, http://localhost:4173/**'));

// ── Judging the sign-in settings ──────────────────────────────────────────────────────────────
const SECRETS = ['SECRET-SMTP-PASS', 'SECRET-GOOGLE', 'SECRET-JWT', 'sbp_fakekey', 'nfp_fakekey', 'rk_live_fakekey', 'test-password-1234', 'release-test@example.com', 'sign-in@example.com'];
const goodAuth = (o = {}) => ({
  site_url: 'https://davisdigitalstudio.com',
  uri_allow_list: `${APP}/**,http://localhost:4173/**`,
  mailer_otp_length: 8, mailer_otp_exp: 3600,
  mailer_templates_magic_link_content: '<p>Your code: {{ .Token }}</p>',
  mailer_templates_recovery_content: '<p>Your code: {{.Token}}</p>',
  external_email_enabled: true, disable_signup: true,
  smtp_max_frequency: 60, smtp_host: 'smtp.resend.com', smtp_admin_email: 'sign-in@example.com', smtp_pass: 'SECRET-SMTP-PASS',
  mfa_totp_enroll_enabled: true, mfa_totp_verify_enabled: true, security_captcha_enabled: false,
  password_min_length: 8, password_required_characters: '', rate_limit_otp: 30, rate_limit_email_sent: 30,
  hook_send_email_enabled: false, external_google_enabled: false, external_google_secret: 'SECRET-GOOGLE',
  ...o,
});
let j = judgeAuthConfig(goodAuth(), CODE);
ok('production as it should be: no error, no warning', !j.findings.length, JSON.stringify(j.findings));
ok('…and the summary names the code length and the sender, never a secret or an address', j.rows.some((r) => r[0] === 'Sign-in code length' && r[2] === '8 digits') && j.rows.some((r) => r[0] === 'Sign-in emails go out through' && r[2] === 'Resend') && !JSON.stringify(j.rows).includes('smtp.resend.com') && !JSON.stringify(j.rows).includes('example.com') && !SECRETS.some((s) => JSON.stringify(j).includes(s)));
// Dec 14: codes of 8 digits, pages that took 6. Proved against the code as it was, then as it is.
j = judgeAuthConfig(goodAuth(), BEFORE);
ok('Dec 14 again: 8-digit codes and pages that take 6 fail the release, saying where to change it', errorsOf(j).length === 1 && /Sign-in codes are 8 digits at Supabase, but the sign-in pages take 6 \(studio\.html:\d+ and portal\.html:\d+\)/.test(errorsOf(j)[0]) && /Set Email OTP Length to 6: Supabase, Authentication, Sign In \/ Providers, Email/.test(errorsOf(j)[0]), errorsOf(j).join(' | '));
for (const [len, good] of [[6, true], [10, true], [5, false], [11, false]]) {
  j = judgeAuthConfig(goodAuth({ mailer_otp_length: len }), CODE);
  ok(`codes of ${len} digits ${good ? 'fit' : "don't fit"} the pages as they are now`, good ? !errorsOf(j).length : errorsOf(j).some((e) => e.includes(`Sign-in codes are ${len} digits`) && e.includes('take 6 to 10')));
}
j = judgeAuthConfig(goodAuth({ mailer_templates_magic_link_content: null }), CODE);
ok("a sign-in email left at Supabase's default (a link, no code) fails the release", errorsOf(j).some((e) => e.startsWith("The sign-in email at Supabase is Supabase's own default, which has a link and no code. Both sign-in pages ask for the code") && e.includes('supabase/templates/auth/magic_link.html')), errorsOf(j).join(' | '));
j = judgeAuthConfig(goodAuth({ mailer_templates_magic_link_content: '<a href="{{ .ConfirmationURL }}">Sign in</a>' }), CODE);
ok('…and so does one with the link and no code', errorsOf(j).length === 1 && errorsOf(j)[0].includes('no {{ .Token }}') && !errorsOf(j)[0].includes('ConfirmationURL }} and'));
// builder item 1363: a mail filter that opens every link uses up the code with it, so the email holds the code alone
j = judgeAuthConfig(goodAuth({ mailer_templates_magic_link_content: 'Your code is {{ .Token }}' }), CODE);
ok('…and one with the code and no link is right: nothing is said', !j.findings.length && j.rows.some((r) => r[0] === 'The sign-in email carries' && r[1] === '{{ .Token }}' && r[2] === 'yes'), JSON.stringify(j.findings));
for (const link of ['{{ .ConfirmationURL }}', 'https://app.example/in?t={{ .TokenHash }}']) {
  j = judgeAuthConfig(goodAuth({ mailer_templates_magic_link_content: `<a href="${link}">Sign in</a> or type {{ .Token }}` }), CODE);
  ok('…and the old one, with a link beside the code, holds no release up and says what to paste', !errorsOf(j).length && j.findings.length === 1 && j.findings[0].level === 'warning' && /mail filter/.test(j.findings[0].text) && j.findings[0].text.includes('supabase/templates/auth/magic_link.html'), JSON.stringify(j.findings));
}
j = judgeAuthConfig(goodAuth({ mailer_templates_recovery_content: '<a href="{{ .ConfirmationURL }}">Reset</a>' }), CODE);
ok('a reset email with no code fails it: set-password.html asks for one', errorsOf(j).some((e) => e.startsWith('The reset password email at Supabase has no {{ .Token }}') && e.includes('set-password.html asks for the code')));
j = judgeAuthConfig(goodAuth({ hook_send_email_enabled: true, mailer_templates_magic_link_content: null }), CODE);
ok('emails handed to a hook: the templates aren\'t judged, and it says so', !errorsOf(j).length && levels(j).includes('warning'));
j = judgeAuthConfig(goodAuth({ uri_allow_list: '' }), CODE);
ok('no Redirect URLs: all nine pages are named, with where the code asks', errorsOf(j).length === 1 && errorsOf(j)[0].includes(`won't send people back to ${RETURNS.length} of the app's pages`) && errorsOf(j)[0].includes('/transfer.html?id=<id>') && errorsOf(j)[0].includes(`Add ${APP}/** to Redirect URLs`) && errorsOf(j)[0].includes('davisdigitalstudio.com, where nobody is signed in'), errorsOf(j)[0]);
j = judgeAuthConfig(goodAuth({ uri_allow_list: `${APP}/*` }), CODE);
ok('…and an entry with a single * covers none of them', errorsOf(j).some((e) => e.includes(`back to ${RETURNS.length} of`)));
j = judgeAuthConfig(goodAuth({ uri_allow_list: `${APP}/studio.html,${APP}/portal.html**` }), CODE);
ok('…and a list that covers some names only the others', errorsOf(j).length === 1 && !/\/studio\.html \(/.test(errorsOf(j)[0]) && errorsOf(j)[0].includes('/agency.html'), errorsOf(j)[0]);
j = judgeAuthConfig(goodAuth({ smtp_max_frequency: 120 }), CODE);
ok('a new code allowed only every 120 seconds is a warning, saying the pages offer one after 60 (review S4)', !errorsOf(j).length && j.findings.some((f) => f.level === 'warning' && f.text.includes('only every 120 seconds') && f.text.includes('after 60 (sign-in-said.js:')));
j = judgeAuthConfig(goodAuth({ smtp_host: '' }), CODE);
ok("sign-in emails through Supabase's own test sender fail it", errorsOf(j).some((e) => e.includes("Supabase's own test sender")));
j = judgeAuthConfig(goodAuth({ mfa_totp_verify_enabled: false }), CODE);
ok('two-step sign-in off fails it', errorsOf(j).some((e) => e.startsWith('Two-step sign-in with an authenticator app is off')));
j = judgeAuthConfig(goodAuth({ mfa_totp_enroll_enabled: undefined, mfa_totp_verify_enabled: undefined }), CODE);
ok('…and an answer that doesn\'t say is a warning, not a pass', !errorsOf(j).length && levels(j).includes('warning'));
j = judgeAuthConfig(goodAuth({ security_captcha_enabled: true }), CODE);
ok('a bot check the pages don\'t send fails it', errorsOf(j).some((e) => e.includes('a bot check')));
j = judgeAuthConfig(goodAuth({ password_min_length: 10, password_required_characters: 'abc:ABC:123' }), CODE);
ok('a password rule stricter than the page\'s is a warning', !errorsOf(j).length && levels(j).filter((l) => l === 'warning').length === 2);
j = judgeAuthConfig(goodAuth({ mailer_otp_exp: 60 }), CODE);
ok('a code that lasts a minute is a warning', !errorsOf(j).length && levels(j).includes('warning'));
j = judgeAuthConfig(goodAuth({ mailer_otp_length: undefined }), CODE);
ok('an answer without the code length fails it: Supabase may have renamed it', errorsOf(j).length === 1 && errorsOf(j)[0].includes('without mailer_otp_length') && errorsOf(j)[0].includes('update scripts/service-settings.mjs'));
ok('no answer at all fails it', errorsOf(judgeAuthConfig(null, CODE)).length === 1);

// ── The public answer, the server's address, the database API, the chore, Netlify, DNS, Stripe ─
const pubGood = { external: { email: true, google: false }, disable_signup: true, mailer_autoconfirm: false };
j = judgePublicSettings(pubGood, CODE);
ok('the public answer as production gives it: no error, a notice that Google is off', !errorsOf(j).length && levels(j).join() === 'notice');
ok('email sign-in off fails it', errorsOf(judgePublicSettings({ ...pubGood, external: { email: false } }, CODE)).some((e) => e.startsWith('Signing in by email is off')));
ok('new sign-ups on fail it', errorsOf(judgePublicSettings({ ...pubGood, disable_signup: false }, CODE)).some((e) => e.startsWith('New sign-ups are on')));
ok('an unreadable public answer fails it', errorsOf(judgePublicSettings(null, CODE)).length === 1 && errorsOf(judgePublicSettings({ msg: 'x' }, CODE)).length === 1);
ok('the server answering the app\'s address passes', !errorsOf(judgeServerOrigin(APP, CODE)).length);
ok('…answering the main site\'s instead fails, naming ALLOWED_ORIGINS', errorsOf(judgeServerOrigin('https://davisdigitalstudio.com', CODE)).some((e) => e.includes('ALLOWED_ORIGINS') && e.includes('it answers https://davisdigitalstudio.com instead')));
ok('…and no answer fails', errorsOf(judgeServerOrigin('', CODE)).length === 1);
ok('a row cap of 1,000 or more passes', !errorsOf(judgeRestConfig({ max_rows: 1000, db_schema: 'public, graphql_public' }, CODE)).length && !errorsOf(judgeRestConfig({ max_rows: 5000, db_schema: 'public' }, CODE)).length);
ok('…below it fails: lists would stop early without saying so', errorsOf(judgeRestConfig({ max_rows: 500, db_schema: 'public' }, CODE)).some((e) => e.includes('only 500 rows') && e.includes('lib/db.ts:')));
ok('…and the public tables not served fails', errorsOf(judgeRestConfig({ max_rows: 1000, db_schema: 'graphql_public' }, CODE)).length === 1);
const JOB = (o = {}) => [{ jobs: 1, active: true, schedule: '*/15 * * * *', here: true, ...o }];
j = judgeCron(JOB(), [{ vault: 1 }], [{ minutes_since: 7 }], CODE);
ok('the chore on, every 15 minutes, here, with its secret and a recent run: passes', !j.findings.length && j.rows.some((r) => r[2] === '7 minutes ago'), JSON.stringify(j.findings));
ok('no chore job fails it', errorsOf(judgeCron(JOB({ jobs: 0, active: false, schedule: '', here: false }), [{ vault: 1 }], [{ minutes_since: 7 }], CODE)).some((e) => e.includes('has no presence-cycle job')));
ok('the job switched off fails it', errorsOf(judgeCron(JOB({ active: false }), [{ vault: 1 }], [{ minutes_since: 7 }], CODE)).some((e) => e.includes('switched off')));
ok('the job once an hour fails it', errorsOf(judgeCron(JOB({ schedule: '0 * * * *' }), [{ vault: 1 }], [{ minutes_since: 7 }], CODE)).some((e) => e.includes('runs only every 60 minutes')));
for (const [sched, ok15] of [['*/15 * * * *', true], ['0,15,30,45 * * * *', true], ['*/5 * * * *', true], ['* * * * *', true], ['5-59/15 * * * *', true], ['*/20 * * * *', false], ['0,30 * * * *', false]]) {
  const r = judgeCron(JOB({ schedule: sched }), [{ vault: 1 }], [{ minutes_since: 7 }], CODE);
  ok(`a job on "${sched}" ${ok15 ? 'passes: every 15 minutes or more often' : 'fails: less often than every 15 minutes'} (review S4)`, ok15 ? !r.findings.length : errorsOf(r).length === 1);
}
ok('a schedule this check can\'t read as minutes is a warning', levels(judgeCron(JOB({ schedule: '0 9 * * 1' }), [{ vault: 1 }], [{ minutes_since: 7 }], CODE)).join() === 'warning' && everyMinutes('*/15 * * * *') === 15 && everyMinutes('7,22,37,52 * * * *') === 15 && everyMinutes('nonsense') === null);
ok('the job calling another project fails it, as on Nov 9', errorsOf(judgeCron(JOB({ here: false }), [{ vault: 1 }], [{ minutes_since: 7 }], CODE)).some((e) => e.includes("doesn't call this project's server")));
ok('no secret in the vault fails it', errorsOf(judgeCron(JOB(), [{ vault: 0 }], [{ minutes_since: 7 }], CODE)).some((e) => e.includes('no presence_scheduler_secret')));
j = judgeCron(JOB(), null, [{ minutes_since: 200 }], CODE);
ok('an unreadable vault and an old last run are warnings only: the release may carry the fix', !errorsOf(j).length && levels(j).filter((l) => l === 'warning').length === 2);
ok('an unreadable job fails it', errorsOf(judgeCron(null, null, null, CODE)).length === 1);
{
  const q = cronQueries('qksstlqzbhesadrrofgn', 'presence-cycle');
  const plain = Object.values(q).every((s) => s.startsWith('select ') && !s.includes(';') && !/\b(insert|update|delete|drop|alter|create|grant|truncate|decrypted)\b/i.test(s));
  ok('the three questions about the chore are plain reads that never touch a secret\'s value', plain && q.job.includes("https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/system/run"));
  let bad = '';
  try { cronQueries("x'; drop table y; --", 'presence-cycle'); } catch (e) { bad = e.message; }
  ok('…and a project name of the wrong shape is refused before it reaches one', bad === 'unexpected project or job name');
}
const site = (o = {}) => ({ custom_domain: 'app.davisdigitalstudio.com', domain_aliases: ['tools.davisdigitalstudio.com'], build_settings: { repo_branch: 'main', stop_builds: true }, ...o });
ok('the Netlify site with both addresses passes, builds stopped while the release publishes the pages', !judgeNetlifySite(site(), CODE).findings.length);
ok('…without the free tools\' address fails', errorsOf(judgeNetlifySite(site({ domain_aliases: [] }), CODE)).some((e) => e.includes('tools.davisdigitalstudio.com')));
ok('…with stopped builds while merges publish the pages fails', errorsOf(judgeNetlifySite(site(), { ...CODE, pagesMode: 'merge' })).some((e) => e.includes('pages-go-live.txt says Netlify publishes the pages at each merge')));
ok('…and builds of main while merges publish them passes', !errorsOf(judgeNetlifySite(site({ build_settings: { repo_branch: 'main', stop_builds: false } }), { ...CODE, pagesMode: 'merge' })).length);
const DNS_GOOD = { 'resend._domainkey.davisdigitalstudio.com': [['p=MIGfMA0GCSqGSIb3DQEB', 'AQUAA4GNADCBiQKBgQC']], 'send.davisdigitalstudio.com': [['v=spf1 include:amazonses.com ~all']] };
ok('the sending domain signed for Resend passes', !judgeMailDns(DNS_GOOD, ['davisdigitalstudio.com']).findings.length);
ok("…with no signing key record at all is a warning, as Resend's records can sit elsewhere (review S3)", levels(judgeMailDns({ ...DNS_GOOD, 'resend._domainkey.davisdigitalstudio.com': [] }, ['davisdigitalstudio.com'])).join() === 'warning');
ok('…and with a record there that holds no key fails', errorsOf(judgeMailDns({ ...DNS_GOOD, 'resend._domainkey.davisdigitalstudio.com': [['k=rsa']] }, ['davisdigitalstudio.com'])).some((e) => e.includes('with no signing key in it')));
ok('…and a domain read from the live service is named by its label, never printed', !JSON.stringify(judgeMailDns({}, [{ domain: 'secret-sender.example', label: "the sign-in sender's domain" }])).includes('secret-sender'));
ok('…with a return path record there that names another sender fails', errorsOf(judgeMailDns({ ...DNS_GOOD, 'send.davisdigitalstudio.com': [['v=spf1 -all']] }, ['davisdigitalstudio.com'])).some((e) => e.includes("doesn't name Resend's return path")));
ok('…and DNS that doesn\'t answer is a warning', levels(judgeMailDns({ ...DNS_GOOD, 'send.davisdigitalstudio.com': null }, ['davisdigitalstudio.com'])).join() === 'warning');
const HOOK = `https://${CODE.ref}.supabase.co/functions/v1/stripe-webhook`;
const endpoints = (o = {}) => ({ object: 'list', data: [
  { url: HOOK, enabled_events: ['checkout.session.completed', 'checkout.session.expired', 'account.updated', 'account.application.deauthorized', 'charge.refunded'], api_version: CODE.stripe.version, status: 'enabled', livemode: true },
  { url: HOOK, enabled_events: [...STRIPE_EVENTS], api_version: CODE.stripe.version, status: 'enabled', livemode: true, secret: 'whsec_SECRET', ...o },
] });
ok('Stripe sending all the events at the code\'s version passes, beside the deposits endpoint', !judgeStripeWebhooks(endpoints(), CODE, CODE.ref).findings.length);
ok('…and an endpoint that sends every event passes', !judgeStripeWebhooks({ data: [{ url: HOOK, enabled_events: ['*'], api_version: CODE.stripe.version, status: 'enabled' }] }, CODE, CODE.ref).findings.length);
j = judgeStripeWebhooks(endpoints({ enabled_events: STRIPE_EVENTS.filter((e) => !e.startsWith('charge.dispute.fund')) }), CODE, CODE.ref);
ok('…missing two dispute events fails, naming them', errorsOf(j).length === 1 && errorsOf(j)[0].includes('charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated'), errorsOf(j).join(' | '));
ok('…on another version is a warning (review S4)', !errorsOf(judgeStripeWebhooks(endpoints({ api_version: '2025-09-30.clover' }), CODE, CODE.ref)).length && judgeStripeWebhooks(endpoints({ api_version: '2025-09-30.clover' }), CODE, CODE.ref).findings.some((f) => f.level === 'warning' && f.text.includes('version 2025-09-30.clover')));
ok('…disabled fails', errorsOf(judgeStripeWebhooks(endpoints({ status: 'disabled' }), CODE, CODE.ref)).some((e) => e.includes('disabled')));
ok('…and no endpoint at this project fails', errorsOf(judgeStripeWebhooks({ data: [{ url: 'https://other.supabase.co/functions/v1/stripe-webhook', enabled_events: ['*'] }] }, CODE, CODE.ref)).some((e) => e.includes('no webhook endpoint')));

// ── The whole gate, against stand-in services (no network) ───────────────────────────────────
const json = (status, body, headers = {}) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
function services(over = {}) {
  const calls = [];
  const answers = {
    settings: () => json(200, pubGood),
    origin: () => new Response(null, { status: 200, headers: { 'access-control-allow-origin': APP } }),
    auth: () => json(200, goodAuth()),
    postgrest: () => json(200, { db_schema: 'public, graphql_public', max_rows: 1000, db_extra_search_path: 'public, extensions', jwt_secret: 'SECRET-JWT' }),
    query: (q) => json(201, q.includes('cron.job') ? JOB() : q.includes('vault.secrets') ? [{ vault: 1 }] : [{ minutes_since: 7 }]),
    netlify: () => json(200, site()),
    stripe: () => json(200, endpoints()),
    token: () => json(200, { access_token: 'eyJ.fake-access.token', refresh_token: 'fake-refresh', token_type: 'bearer' }),
    context: () => json(200, { data: { landing: '/client.html' } }),
    logout: () => new Response(null, { status: 204 }),
    ...over,
  };
  const fetch = async (url, init = {}) => {
    const u = String(url), method = (init.method || 'GET').toUpperCase(), headers = new Headers(init.headers || {});
    const body = typeof init.body === 'string' ? init.body : '';
    calls.push({ url: u, method, headers: Object.fromEntries(headers), body });
    const route = u.endsWith('/auth/v1/settings') ? 'settings'
      : u.endsWith('/functions/v1/presence/status') && method === 'OPTIONS' ? 'origin'
        : u.endsWith('/config/auth') ? 'auth' : u.endsWith('/postgrest') ? 'postgrest' : /\/database\/query(\/read-only)?$/.test(u) ? 'query'
          : u.includes('/api/v1/sites/') ? 'netlify' : u.includes('/v1/webhook_endpoints') ? 'stripe'
            : u.includes('/auth/v1/token?grant_type=password') ? 'token' : u.endsWith('/functions/v1/presence/portal/context') ? 'context'
              : u.endsWith('/auth/v1/logout') ? 'logout' : '';
    if (!route) throw new Error(`no stand-in for ${method} ${u}`);
    const a = answers[route];
    return typeof a === 'function' ? a(route === 'query' ? JSON.parse(body).query : body, calls) : a;
  };
  const log = [], summary = [];
  const io = {
    fetch, log: (s) => log.push(s), summary: (s) => summary.push(s), sleep: async () => {},
    resolveTxt: async (name) => { const a = over.dns ? over.dns[name] : (DNS_GOOD[name] || (name.endsWith('example.com') ? (name.startsWith('resend.') ? [['p=MIGf']] : [['v=spf1 include:amazonses.com ~all']]) : undefined)); if (a === undefined) { const e = new Error('none'); e.code = 'ENOTFOUND'; throw e; } if (a === 'FAIL') throw new Error('timeout'); return a; },
    tries: 3, pauseMs: 0, timeoutMs: 1000,
  };
  return { io, calls, log, summary, text: () => log.join('\n') + '\n' + summary.join('\n') };
}
const ENV = { PROJECT_REF: 'qksstlqzbhesadrrofgn', SUPABASE_ACCESS_TOKEN: 'sbp_fakekey', NETLIFY_AUTH_TOKEN: 'nfp_fakekey', NETLIFY_SITE_ID: 'site-123', STRIPE_WEBHOOK_READ_KEY: 'rk_live_fakekey' };

let s = services();
let code = await gate(ENV, s.io, CODE);
ok('production as it should be: the release goes on', code === 0 && s.log.at(-1).startsWith('The live services match what this commit\'s code assumes'), s.text());
ok('…and the release summary holds the table of what was read', /\| Sign-in code length \| 6 to 10 digits \| 8 digits \|/.test(s.summary.join('')) && /\| The 15-minute chores \|/.test(s.summary.join('')) && /\| Events Stripe sends there \| 18 the webhook reads \| all of them \|/.test(s.summary.join('')), s.summary.join(''));
ok('no secret, password, key, template or email address reaches the log or the summary', !SECRETS.some((x) => s.text().includes(x)) && !s.text().includes(CODE.anonKey) && !s.text().includes('{{ .Token }}</p>') && !/[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(s.text()), SECRETS.filter((x) => s.text().includes(x)).join(', '));
ok('it only reads: nothing but GET and OPTIONS, and three plain database reads by POST to the read-only query (review S7)', s.calls.every((c) => c.method === 'GET' || c.method === 'OPTIONS' || (c.method === 'POST' && c.url.endsWith('/database/query/read-only') && /^select /.test(JSON.parse(c.body).query))) && s.calls.filter((c) => c.method === 'POST').length === 3, s.calls.map((c) => `${c.method} ${c.url}`).join(' | '));
ok('the public answers are asked with the pages\' own public key and the app\'s address, nothing more', s.calls.filter((c) => c.url.includes('qksstlqzbhesadrrofgn.supabase.co')).every((c) => !c.headers.authorization || c.headers.authorization === `Bearer ${CODE.anonKey}`) && s.calls.find((c) => c.url.endsWith('/auth/v1/settings'))?.headers.apikey === CODE.anonKey && s.calls.find((c) => c.method === 'OPTIONS')?.headers.origin === APP);
ok('Supabase\'s API is asked for this project, with the deploy token', ['config/auth', 'postgrest', 'database/query/read-only'].every((p) => s.calls.some((c) => c.url === `https://api.supabase.com/v1/projects/qksstlqzbhesadrrofgn/${p}` && c.headers.authorization === 'Bearer sbp_fakekey')));
ok('Netlify is asked for the app\'s site with the pages key, and Stripe with the read key', s.calls.some((c) => c.url === 'https://api.netlify.com/api/v1/sites/site-123' && c.headers.authorization === 'Bearer nfp_fakekey') && s.calls.some((c) => c.url === 'https://api.stripe.com/v1/webhook_endpoints?limit=100' && c.headers.authorization === 'Bearer rk_live_fakekey'));
// Dec 14, end to end: the gate run against the pages as they were stops the release.
s = services();
code = await gate(ENV, s.io, BEFORE);
ok('Dec 14 end to end: the release stops, and the error says what to change', code === 1 && s.log.some((l) => l.startsWith('::error title=Service settings::Sign-in codes are 8 digits at Supabase, but the sign-in pages take 6')) && s.log.at(-1).startsWith('One error above, so nothing was released'), s.text());
s = services({ auth: () => json(503, { message: 'down' }) });
code = await gate(ENV, s.io, CODE);
ok("Supabase's API down: asked three times, then the release stops saying so", code === 1 && s.calls.filter((c) => c.url.endsWith('/config/auth')).length === 3 && s.log.some((l) => l.includes("Supabase's sign-in settings couldn't be read")));
s = services({ auth: () => json(401, { message: 'Unauthorized' }) });
code = await gate(ENV, s.io, CODE);
ok('…a refused token is asked once and stops it', code === 1 && s.calls.filter((c) => c.url.endsWith('/config/auth')).length === 1);
s = services();
code = await gate({ ...ENV, PROJECT_REF: 'abcdefghijklmnopqrst' }, s.io, CODE);
ok('pages that name another project than the release deploys to stop it', code === 1 && s.log.some((l) => l.includes('talk to a different Supabase project')));
s = services();
code = await gate({ ...ENV, STRIPE_WEBHOOK_READ_KEY: '' }, s.io, CODE);
ok('without the Stripe read key, Stripe isn\'t asked and a notice says how to add it', code === 0 && !s.calls.some((c) => c.url.includes('stripe')) && s.log.some((l) => l.startsWith('::notice title=Service settings::Stripe\'s webhook wasn\'t read')));
s = services();
code = await gate({ ...ENV, SUPABASE_ACCESS_TOKEN: '' }, s.io, CODE);
ok('without the deploy token the release stops: the sign-in settings can\'t be read', code === 1 && !s.calls.some((c) => c.url.includes('api.supabase.com')));
s = services({ auth: () => json(200, goodAuth({ smtp_host: 'smtp.privateemail.com', smtp_admin_email: 'sign-in@example.org' })) });
{
  const looked = [], asked = s.io.resolveTxt;
  s.io.resolveTxt = async (n) => { looked.push(n); return asked(n); };
  code = await gate(ENV, s.io, CODE);
  ok("a sign-in sender that doesn't go through Resend isn't looked up in Resend's records", code === 0 && !looked.some((n) => n.endsWith('example.org')) && looked.includes('resend._domainkey.davisdigitalstudio.com'), looked.join());
}
s = services({ dns: { 'resend._domainkey.davisdigitalstudio.com': 'FAIL', 'send.davisdigitalstudio.com': 'FAIL', 'resend._domainkey.example.com': [['p=x']], 'send.example.com': [['v=spf1 include:amazonses.com ~all']] } });
code = await gate(ENV, s.io, CODE);
ok('DNS that doesn\'t answer warns and lets the release go', code === 0 && s.log.some((l) => l.startsWith('::warning') && l.includes("DNS didn't answer for the email records of davisdigitalstudio.com")));
s = services({ origin: () => new Response(null, { status: 200, headers: { 'access-control-allow-origin': 'https://davisdigitalstudio.com' } }), query: (q) => json(201, q.includes('cron.job') ? JOB({ active: false }) : q.includes('vault') ? [{ vault: 1 }] : [{ minutes_since: 7 }]) });
code = await gate(ENV, s.io, CODE);
ok('two disagreements are both named in one run', code === 1 && s.log.filter((l) => l.startsWith('::error')).length === 2 && s.log.at(-1).startsWith('2 errors above'));

// ── The real sign-in ──────────────────────────────────────────────────────────────────────────
const TEST = { RELEASE_TEST_EMAIL: 'release-test@example.com', RELEASE_TEST_PASSWORD: 'test-password-1234' };
s = services();
code = await signIn({}, s.io, CODE);
ok('without the test account\'s secrets: skipped with a notice, nothing asked', code === 0 && !s.calls.length && s.log[0].startsWith('::notice title=Sign-in check::Skipped') && s.log[0].includes('Section 1b of the builder list'));
s = services();
code = await signIn(TEST, s.io, CODE);
const tokenCall = s.calls.find((c) => c.url.includes('grant_type=password')), ctx = s.calls.find((c) => c.url.endsWith('/portal/context'));
ok('the test account signs in and the server opens its workspace: the release goes on', code === 0 && s.log.at(-1).startsWith('A real sign-in worked'), s.text());
ok('…signing in as the pages do: the public key, then the sign-in as x-dds-user-jwt, in the pages\' region', tokenCall?.headers.apikey === CODE.anonKey && JSON.parse(tokenCall.body).email === TEST.RELEASE_TEST_EMAIL && ctx?.headers['x-dds-user-jwt'] === 'eyJ.fake-access.token' && ctx?.headers.authorization === `Bearer ${CODE.anonKey}` && ctx?.headers['x-region'] === 'us-west-2');
ok('…then signs the test session out', s.calls.at(-1)?.url.endsWith('/auth/v1/logout') && s.calls.at(-1)?.headers.authorization === 'Bearer eyJ.fake-access.token');
ok('…and neither the email, the password nor the sign-in reaches the log', !s.text().includes(TEST.RELEASE_TEST_EMAIL) && !s.text().includes(TEST.RELEASE_TEST_PASSWORD) && !s.text().includes('fake-access'));
s = services({ token: () => json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' }) });
code = await signIn(TEST, s.io, CODE);
ok('a refused password fails the release loudly, says what to do, and asks the server nothing', code === 1 && !s.calls.some((c) => c.url.endsWith('/portal/context')) && s.log.some((l) => l.startsWith('::error title=Sign-in check::A real sign-in failed after the release went out: the sign-in service refused') && l.includes('rollback.yml')));
s = services({ context: () => json(401, { error: 'unauthorized' }) });
code = await signIn(TEST, s.io, CODE);
ok('the server refusing the sign-in service\'s own token stops it, and the session is still signed out', code === 1 && s.log.some((l) => l.includes("the server refused the sign-in service's own token")) && s.calls.at(-1).url.endsWith('/auth/v1/logout'));
s = services({ logout: () => json(500, {}) });
code = await signIn(TEST, s.io, CODE);
ok('a sign-out that fails only warns', code === 0 && s.log.some((l) => l.startsWith('::warning title=Sign-in check::')));

// ── The real command, the way deploy.yml runs it, against a stand-in server on this machine ────
{
  const stub = services();
  const ac = new AbortController();
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, signal: ac.signal, onListen() {} }, async (req) => {
    const u = new URL(req.url), real = u.pathname.startsWith('/api/v1/') ? `https://api.netlify.com${u.pathname}`
      : u.pathname.startsWith('/v1/projects/') ? `https://api.supabase.com${u.pathname}`
        : u.pathname.startsWith('/v1/webhook_endpoints') ? `https://api.stripe.com${u.pathname}${u.search}`
          : `https://${CODE.ref}.supabase.co${u.pathname}${u.search}`;
    return await stub.io.fetch(real, { method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'OPTIONS' ? undefined : await req.text() });
  });
  const base = `http://127.0.0.1:${server.addr.port}`;
  const dir = await Deno.makeTempDir({ prefix: 'service-settings-test-' });
  await Deno.writeTextFile(`${dir}/dns.json`, JSON.stringify({ ...DNS_GOOD, 'resend._domainkey.example.com': [['p=x']], 'send.example.com': [['v=spf1 include:amazonses.com ~all']] }));
  const runIt = async (mode, env) => {
    const p = await new Deno.Command(Deno.execPath(), {
      args: ['run', '--allow-read', '--allow-env', '--allow-net', '--allow-write', 'scripts/service-settings.mjs', mode], cwd: ROOT_PATH,
      clearEnv: true, env: { PATH: Deno.env.get('PATH') || '', HOME: Deno.env.get('HOME') || '', GITHUB_STEP_SUMMARY: `${dir}/summary.md`, SETTINGS_TRIES: '1', SETTINGS_PAUSE_SECONDS: '0', SETTINGS_DNS_FILE: `${dir}/dns.json`, ...env },
      stdout: 'piped', stderr: 'piped',
    }).output();
    return { code: p.code, out: new TextDecoder().decode(p.stdout) + new TextDecoder().decode(p.stderr) };
  };
  const OVER = { SUPABASE_URL_OVERRIDE: base, SUPABASE_MGMT_API: base, NETLIFY_API: `${base}/api/v1`, STRIPE_API: base };
  let r = await runIt('gate', { ...ENV, ...OVER });
  const summary = await Deno.readTextFile(`${dir}/summary.md`).catch(() => '');
  ok('the command passes against services set as the code assumes, and writes the release summary', r.code === 0 && r.out.includes("The live services match what this commit's code assumes") && summary.includes('| Sign-in code length | 6 to 10 digits | 8 digits |'), r.out);
  ok('…and prints no secret', !SECRETS.some((x) => r.out.includes(x)) && !r.out.includes(CODE.anonKey));
  stub.io.fetch = ((orig) => async (url, init) => (String(url).endsWith('/config/auth') ? json(200, goodAuth({ mailer_otp_length: 4 })) : orig(url, init)))(stub.io.fetch);
  r = await runIt('gate', { ...ENV, ...OVER });
  ok('the command fails the release when a setting disagrees, with the error where GitHub shows it', r.code === 1 && r.out.includes('::error title=Service settings::Sign-in codes are 4 digits at Supabase'), r.out);
  r = await runIt('sign-in', {});
  ok('the sign-in command without its secrets is skipped with a notice and passes', r.code === 0 && r.out.includes('::notice title=Sign-in check::Skipped'));
  r = await runIt('sign-in', { ...TEST, SUPABASE_URL_OVERRIDE: base });
  ok('the sign-in command with the test account passes against a server that opens its workspace', r.code === 0 && r.out.includes('A real sign-in worked') && !r.out.includes(TEST.RELEASE_TEST_PASSWORD), r.out);
  ac.abort();
  await server.finished;
  await Deno.remove(dir, { recursive: true });
}

// ── deploy.yml: the release waits for the check, and the sign-in runs where it should ──────────
const DEPLOY = read('.github/workflows/deploy.yml');
const ROLLBACK = read('.github/workflows/rollback.yml');
const JOBS = Object.fromEntries([...DEPLOY.slice(DEPLOY.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):\n((?:(?: {4}.*)?\n)*)/gm)].map((m) => [m[1], m[2]]));
const GATE = JOBS['settings-gate'] || '';
ok('deploy.yml has the settings check, for every production release', /^ {4}if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'$/m.test(GATE) && /run: node scripts\/service-settings\.mjs gate$/m.test(GATE));
ok('…and production waits for it', /^ {4}needs: \[[^\]]*\bsettings-gate\b[^\]]*\]$/m.test(JOBS['deploy-production'] || ''));
ok('…which may read the code and nothing else from GitHub', /^ {4}permissions:\n {6}contents: read\n(?! {6})/m.test(GATE));
const handed = [...GATE.matchAll(/\$\{\{ (secrets|vars)\.([A-Z_]+) \}\}/g)].map((m) => `${m[1]}.${m[2]}`).sort();
ok('…handed only the keys the release already has, and the optional Stripe read key', handed.join() === 'secrets.NETLIFY_AUTH_TOKEN,secrets.STRIPE_WEBHOOK_READ_KEY,secrets.SUPABASE_ACCESS_TOKEN,secrets.SUPABASE_PROJECT_REF_PROD,vars.NETLIFY_SITE_ID', handed.join());
ok('…on the Node the release uses, pinned', /uses: actions\/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4\.4\.0\n {8}with:\n {10}node-version: "20"/.test(GATE));
const at = (s) => DEPLOY.indexOf(s);
const SIGN = DEPLOY.match(/id: sign-in\n((?: {8}.*\n)+)/)?.[1] || '';
ok('the real sign-in runs last, after the pages are live and checked, so a failure leaves no half release (review S5)', at('id: sign-in') > at('- name: Publish the pages with this release') && at('id: sign-in') > at('Free Tools pages smoke passed') && DEPLOY.trimEnd().endsWith('run: node scripts/service-settings.mjs sign-in'));
ok('…handed the test account\'s two secrets and nothing else', [...SIGN.matchAll(/\$\{\{ secrets\.([A-Z_]+) \}\}/g)].map((m) => m[1]).sort().join() === 'RELEASE_TEST_EMAIL,RELEASE_TEST_PASSWORD' && /run: node scripts\/service-settings\.mjs sign-in$/m.test(SIGN));
ok('a rollback runs neither: putting back what ran before is the way out', !/service-settings|settings-gate/.test(ROLLBACK));

// ── Review of PR 714: urgent, the skip phrase, one missing secret, the server's words, the check by hand ──
{
  s = services({ auth: () => json(503, {}), postgrest: () => json(503, {}) });
  code = await gate({ ...ENV, URGENT: 'true' }, s.io, CODE);
  ok('urgent: settings that couldn\'t be read are warnings, and the release goes on (M1)', code === 0 && s.log.some((l) => l.startsWith("::warning title=Service settings::Urgent release, so this didn't stop it: Supabase's sign-in settings couldn't be read")), s.text());
  s = services({ auth: () => json(200, goodAuth({ mailer_otp_length: undefined })) });
  code = await gate({ ...ENV, URGENT: 'true' }, s.io, CODE);
  ok('…and so is a field Supabase renamed', code === 0 && s.log.some((l) => l.includes('came back without mailer_otp_length')));
  s = services({ auth: () => json(200, goodAuth({ mailer_otp_length: 4 })) });
  code = await gate({ ...ENV, URGENT: 'true' }, s.io, CODE);
  ok('…but a setting that was read and disagrees still stops an urgent release', code === 1 && s.log.some((l) => l.startsWith('::error title=Service settings::Sign-in codes are 4 digits')));
  s = services({ auth: () => json(503, {}) });
  code = await gate({ ...ENV, URGENT: 'false' }, s.io, CODE);
  ok('…and without urgent, a setting that couldn\'t be read stops it, as before', code === 1);
  s = services({ auth: () => json(200, goodAuth({ mailer_otp_length: 4 })) });
  code = await gate({ ...ENV, SKIP_PHRASE: SKIP_PHRASE }, s.io, CODE);
  ok('the typed phrase skips the check, asks nothing, and says so in the summary (M1)', code === 0 && !s.calls.length && s.log[0].startsWith('::warning title=Service settings::Skipped by the typed phrase') && s.summary.join('').includes('not checked'));
  s = services();
  code = await gate({ ...ENV, SKIP_PHRASE: 'skip settings check' }, s.io, CODE);
  ok('…and a phrase that doesn\'t match checks as usual, and says the phrase didn\'t match', code === 0 && s.calls.length > 5 && s.log.some((l) => l.includes("The skip phrase didn't match")));
  s = services();
  code = await signIn({ RELEASE_TEST_EMAIL: 'release-test@example.com' }, s.io, CODE);
  ok('one of the two test secrets missing: skipped, naming the missing one (S5)', code === 0 && !s.calls.length && s.log[0] === "::warning title=Sign-in check::Skipped: RELEASE_TEST_PASSWORD isn't set, though the test account's other secret is. Add it as section 1b of the builder list says.");
  s = services({ context: () => json(403, { message: 'Seat for someone@example.com was removed' }) });
  code = await signIn({ RELEASE_TEST_EMAIL: 'release-test@example.com', RELEASE_TEST_PASSWORD: 'test-password-1234' }, s.io, CODE);
  ok('a 403 from the server prints its status, never its words (S1)', code === 1 && s.text().includes('HTTP 403') && !s.text().includes('someone@example.com') && !s.text().includes('Seat for'));
  s = services({ query: (q, calls) => (calls.at(-1).url.endsWith('/read-only') ? json(403, { message: 'permission denied' }) : json(201, q.includes('cron.job') ? JOB() : q.includes('vault.secrets') ? [{ vault: 1 }] : [{ minutes_since: 7 }])) });
  code = await gate(ENV, s.io, CODE);
  ok('if the read-only query refuses, the same read goes through the general query, and a notice says so (S7)', code === 0 && s.calls.filter((c) => c.url.endsWith('/database/query')).length === 3 && s.log.some((l) => l.startsWith("::notice title=Service settings::Supabase's read-only query refused")));
  s = services({ auth: () => json(200, goodAuth({ mailer_otp_length: 4 })) });
  s.io.log = ((orig) => (line) => orig(line))(s.io.log);
  const odd = judgeAuthConfig(goodAuth({ mailer_otp_length: 4 }), { ...CODE, code: { ...CODE.code, at: 'studio.html:1%2\nportal.html:3' } });
  s = services({ auth: () => json(200, goodAuth({ mailer_otp_length: 4 })) });
  code = await gate(ENV, s.io, { ...CODE, code: { ...CODE.code, at: 'studio.html:1%2\nportal.html:3' } });
  ok('a message is escaped for GitHub: % and a new line can\'t end or change the command (nit)', odd.findings.length && s.log.some((l) => l.startsWith('::error') && l.includes('studio.html:1%252%0Aportal.html:3')) && !s.log.some((l) => l.startsWith('::error') && l.includes('\n')));
}
{
  const CHECK = read('.github/workflows/settings-check.yml');
  const onCheck = CHECK.slice(CHECK.indexOf('\non:\n'), CHECK.indexOf('\npermissions:'));
  ok('the check can run by hand on its own, with nothing released (M1)', /^on:\n {2}workflow_dispatch:\n/m.test(CHECK.slice(CHECK.indexOf('\non:\n') + 1)) && !/^ {2}(push|pull_request|pull_request_target|schedule|workflow_call):/m.test(onCheck) && /run: node scripts\/service-settings\.mjs gate$/m.test(CHECK) && /run: node scripts\/service-settings\.mjs sign-in$/m.test(CHECK) && !/deploy|supabase functions|publish-pages/.test(CHECK.replace(/^#.*$/gm, '')));
  ok('…only from main, reading the code and nothing else from GitHub', /^ {4}if: github\.ref == 'refs\/heads\/main'$/m.test(CHECK) && /^permissions:\n {2}contents: read\n(?! {2})/m.test(CHECK));
  const handedCheck = [...CHECK.matchAll(/\$\{\{ (secrets|vars)\.([A-Z_]+) \}\}/g)].map((m) => `${m[1]}.${m[2]}`).sort();
  ok('…with the same keys as the release\'s check, and the test account\'s two', handedCheck.join() === 'secrets.NETLIFY_AUTH_TOKEN,secrets.RELEASE_TEST_EMAIL,secrets.RELEASE_TEST_PASSWORD,secrets.STRIPE_WEBHOOK_READ_KEY,secrets.SUPABASE_ACCESS_TOKEN,secrets.SUPABASE_PROJECT_REF_PROD,vars.NETLIFY_SITE_ID', handedCheck.join());
  ok('the release\'s check runs only for main (S6)', /^ {4}if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'$/m.test(GATE));
  ok('…and gets the urgent switch and the skip phrase as data, never pasted into a script (M1)', GATE.includes('URGENT: ${{ inputs.urgent }}') && GATE.includes('SKIP_PHRASE: ${{ inputs.skip_settings_check }}') && !/run:.*inputs\./.test(GATE));
  ok('…the skip phrase is a typed text that starts empty, named in the form', /^ {6}skip_settings_check:\n {8}description: "A real emergency only: type skip-settings-check to release without checking the live settings"\n {8}required: false\n {8}default: ""$/m.test(DEPLOY) && SKIP_PHRASE === 'skip-settings-check');
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ SERVICE SETTINGS: ${results.length - failed.length}/${results.length} PASSED ════`);
if (failed.length) { for (const f of failed) console.log(' FAIL: ' + f.n); Deno.exit(1); }
