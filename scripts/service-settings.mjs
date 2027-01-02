// ── The live services against what the code assumes (builder item 792) ───────────────────
// On Dec 14 2026 production's emailed sign-in codes were 8 digits while both sign-in pages took
// 6, and signing in by code failed for everyone (builder item 791). No test caught it: every test
// stands in for the sign-in service. This reads the real services, read-only, and stops a release
// when one of them disagrees with this commit's code.
//
//   node scripts/service-settings.mjs gate      before anything goes out (deploy.yml, settings-gate)
//   node scripts/service-settings.mjs sign-in   once the new server answers (deploy.yml, a smoke test)
//
// What it reads, and with what:
//   - the sign-in service's public settings, and whether the server answers the app's address,
//     with the public key the sign-in pages carry: no secret at all;
//   - the sign-in settings, the database API's row cap and the 15-minute chore, from Supabase's own
//     API with the deploy token the release already has (SUPABASE_ACCESS_TOKEN);
//   - the app's Netlify site, with the pages key the release already has (NETLIFY_AUTH_TOKEN);
//   - the sending domain's signing records, from public DNS;
//   - Stripe's webhook, only when STRIPE_WEBHOOK_READ_KEY is set (a key that can only read webhooks);
//   - a real sign-in, only when RELEASE_TEST_EMAIL and RELEASE_TEST_PASSWORD are set: a test account
//     Eric makes (section 1b of the builder list). Without them that check is skipped with a notice.
// Every expectation is read from the code itself (the pages' code box, their resend wait, the
// email templates kept in supabase/templates/auth, ...), so the check moves with the code. Nothing
// is written anywhere and no email is sent. No secret, template text or email address reaches the
// log: only numbers, yes or no, event names and addresses that are already public.
// Runs on Node 20 (the release) and Deno 2 (tests/workflows/service_settings_test.mjs).
// reports/service-settings-2026-12-19.md lists every outside-service setting the code assumes.
import process from 'node:process';
import { readFileSync, appendFileSync } from 'node:fs';
import { resolveTxt } from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const ROOT = new URL('../', import.meta.url);
const readRepo = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const lineAt = (text, index) => (index < 0 ? 0 : text.slice(0, index).split('\n').length);
const SAMPLE_ID = '00000000-0000-4000-8000-000000000000';

/** Every address the sign-in service is asked to send someone back to, and where the code asks: the
 *  list in sign-in-returns.json, beside the pages that ask (review of PR 714, S4). The service sends
 *  anyone else to its Site URL, the main site's home page, where nobody is signed in.
 *  tests/workflows/service_settings_test.mjs fails when the code asks for one the list lacks. */
export function readReturns(read = readRepo) {
  const list = JSON.parse(read('sign-in-returns.json')).returns;
  if (!Array.isArray(list) || !list.length || !list.every((r) => typeof r.path === 'string' && r.path.startsWith('/') && typeof r.from === 'string')) {
    throw new Error('sign-in-returns.json holds no list of return addresses');
  }
  return list.map((r) => ({ path: r.path.replace(/<id>/g, SAMPLE_ID), from: r.from }));
}

/** The events the main Stripe endpoint must send: the list stripe-webhook/index.ts asks for at its
 *  top. The webhook also reads the older invoice.payment_succeeded, which invoice.paid covers. The
 *  test holds this list to the event types the webhook's code compares. */
export const STRIPE_EVENTS = [
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'payment_intent.processing', 'payment_intent.succeeded', 'payment_intent.payment_failed',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'invoice.paid', 'invoice.payment_failed',
  'charge.refunded', 'refund.updated',
  'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated',
];

// ── What the code assumes, read from the code ─────────────────────────────────────────────

/** Reads every expectation from this commit's files. Throws, naming the file, when one can't be
 *  found: then the code moved and this script has to follow it. */
export function readCode(read = readRepo) {
  const find = (file, re, what) => {
    const text = read(file);
    const m = re.exec(text);
    if (!m) throw new Error(`couldn't find ${what} in ${file}`);
    return { m, at: `${file}:${lineAt(text, m.index)}`, text };
  };

  const url = find('studio.html', /^var SUPABASE_URL = "(https:\/\/([a-z0-9]+)\.supabase\.co)";$/m, 'the sign-in service address');
  const key = find('studio.html', /^var SUPABASE_KEY = "([A-Za-z0-9._-]+)";$/m, 'the public key');
  const region = find('studio.html', /^var FN_REGION = "([a-z0-9-]+)";/m, 'the server region');
  const app = find('supabase/functions/_shared/app_url.ts', /^export const APP_HOST = '(https:\/\/[a-z0-9.-]+)';$/m, "the app's address");
  const tools = find('supabase/functions/_shared/tools/config.ts', /'(https:\/\/tools\.[a-z0-9.-]+)'\)\.replace/, "the free tools' address");

  // Each sign-in door's code box: the most digits it takes, and the fewest it sends.
  const doors = ['studio.html', 'portal.html'].map((file) => {
    const max = find(file, /<input id="code"[^>]*?maxlength="(\d+)"/, 'the code box');
    const min = find(file, /if \(token\.length < (\d+)\)/, 'the shortest code it sends');
    return { file, max: Number(max.m[1]), min: Number(min.m[1]), at: max.at, minAt: min.at };
  });
  const code = {
    min: Math.max(...doors.map((d) => d.min)), max: Math.min(...doors.map((d) => d.max)),
    at: doors.map((d) => d.at).join(' and '), doors,
  };
  // "Send a new code" comes back after this many seconds, or longer when the service says so (both doors ask sign-in-said.js).
  const wait = find('sign-in-said.js', /^  var NEXT_SECS = (\d+);/m, 'the resend wait');
  const resendWait = { secs: Number(wait.m[1]), at: wait.at };
  const pw = find('set-password.html', /if \(pw\.length < (\d+)\)/, 'the shortest password');
  const rows = find('supabase/functions/presence/lib/db.ts', /^export const DB_MAX_ROWS = (\d+);$/m, 'DB_MAX_ROWS');
  const cron = find('supabase/ops/schedule-presence-cron.sql', /cron\.schedule\('(presence-cycle)', '([^']+)'/, 'the 15-minute chore');
  const from = find('supabase/functions/presence/commerce/account.ts', /^const EMAIL_FROM = .*<[^@<>\s]+@([a-z0-9.-]+)>'/m, 'the sending address');
  const version = find('supabase/functions/stripe-webhook/index.ts', /^const EXPECTED_STRIPE_VERSION = '([^']+)';$/m, "the webhook's Stripe version");
  const mode = read('scripts/pages-go-live.txt').trim();
  // What each email the pages ask the sign-in service to send must carry, from the templates kept
  // in the repository (supabase/templates/auth/README.md says how they are applied): the code
  // ({{ .Token }}) and, where the repository's template has one, the link ({{ .ConfirmationURL }}).
  // Their words may differ at Supabase; these two decide whether anyone can sign in.
  const holes = (file) => [...new Set([...read(file).matchAll(/\{\{\s*\.(\w+)\s*\}\}/g)].map((m) => m[1]))].filter((h) => h === 'Token' || h === 'ConfirmationURL').sort().reverse();
  const templates = {
    magic_link: { file: 'supabase/templates/auth/magic_link.html', needs: holes('supabase/templates/auth/magic_link.html') },
    recovery: { file: 'supabase/templates/auth/reset_password.html', needs: holes('supabase/templates/auth/reset_password.html') },
  };
  for (const t of Object.values(templates)) if (!t.needs.includes('Token')) throw new Error(`${t.file} carries no {{ .Token }}, yet the pages ask for the code`);

  return {
    supabaseUrl: url.m[1], ref: url.m[2], urlAt: url.at, anonKey: key.m[1], region: region.m[1],
    appHost: app.m[1], appAt: app.at, toolsHost: tools.m[1], toolsAt: tools.at,
    code, resendWait, passwordMin: { n: Number(pw.m[1]), at: pw.at }, dbMaxRows: { n: Number(rows.m[1]), at: rows.at },
    cron: { name: cron.m[1], schedule: cron.m[2], at: cron.at }, mailDomain: { domain: from.m[1], at: from.at },
    stripe: { version: version.m[1], at: version.at, events: STRIPE_EVENTS }, pagesMode: mode, templates, returns: readReturns(read),
  };
}

// ── The sign-in service's rule for return addresses ──────────────────────────────────────
// Supabase Auth (GoTrue) lets a return address through when its host is the Site URL's host, or
// when it matches an entry of the Redirect URLs list, read as a glob with '.' and '/' as separators:
// `*` stops at a dot or a slash, `**` doesn't. So `https://app.example.com/*` does NOT cover
// /studio.html, and `https://app.example.com/**` covers every page.
export function globToRegExp(glob) {
  let i = 0;
  const esc = (c) => c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
  const seq = (stops) => {
    let out = '';
    while (i < glob.length) {
      const c = glob[i];
      if (stops && stops.includes(c)) break;
      if (c === '\\' && i + 1 < glob.length) { out += esc(glob[i + 1]); i += 2; continue; }
      if (c === '*') { if (glob[i + 1] === '*') { out += '.*'; i += 2; } else { out += '[^./]*'; i += 1; } continue; }
      if (c === '?') { out += '[^./]'; i += 1; continue; }
      if (c === '[') {
        const end = glob.indexOf(']', i + 2);
        if (end > 0) {
          let body = glob.slice(i + 1, end);
          const not = body[0] === '!';
          if (not) body = body.slice(1);
          out += `[${not ? '^' : ''}${body.replace(/[\\\]^]/g, '\\$&')}]`;
          i = end + 1; continue;
        }
      }
      if (c === '{') {
        i += 1;
        const alts = [];
        for (;;) {
          alts.push(seq(',}'));
          if (glob[i] === ',') { i += 1; continue; }
          if (glob[i] === '}') i += 1;
          break;
        }
        out += `(?:${alts.join('|')})`; continue;
      }
      out += esc(c); i += 1;
    }
    return out;
  };
  return new RegExp(`^${seq(null)}$`);
}

const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

/** Would the sign-in service send someone back to `url`? */
export function returnAllowed(url, siteUrl, allowList) {
  if (!url) return false;
  const host = hostOf(url);
  if (host && host === hostOf(siteUrl || '')) return true;
  return String(allowList || '').split(',').map((s) => s.trim()).filter(Boolean)
    .some((g) => { try { return globToRegExp(g).test(url); } catch { return false; } });
}

// ── Judging what each service said ────────────────────────────────────────────────────────
// Each judge returns { findings, rows }: a finding is { level: error | warning | notice, text },
// a row is one line of the release summary: [setting, what the code needs, what production has].

const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;
/** A setting that couldn't be read, as against one that disagrees: an urgent release lets it through as a warning. */
const cannot = (text) => ({ level: 'error', kind: 'unreadable', text });
const hole = (name) => new RegExp(`\\{\\{\\s*\\.${name}\\s*\\}\\}`);

/** The sign-in service's public answer (GET /auth/v1/settings with the public key). */
export function judgePublicSettings(s, code) {
  const findings = [], rows = [];
  if (!s || typeof s !== 'object' || !s.external || typeof s.external !== 'object') {
    findings.push(cannot("The sign-in service's public settings couldn't be read. Try again in a few minutes."));
    return { findings, rows };
  }
  rows.push(['Sign in by email', 'on', s.external.email === true ? 'on' : 'off']);
  if (s.external.email !== true) {
    findings.push({ level: 'error', text: `Signing in by email is off at the sign-in service, but both sign-in pages send emailed codes (${code.code.at}). Turn it back on: Supabase, Authentication, Sign In / Providers, Email.` });
  }
  rows.push(['New sign-ups', 'off', s.disable_signup === true ? 'off' : 'on']);
  if (s.disable_signup !== true) {
    findings.push({ level: 'error', text: 'New sign-ups are on at the sign-in service, but Studio OS makes every sign-in itself (routes/sales.ts, signInReady) and the pages never make one. Anyone could make accounts and have sign-in emails sent from the studio\'s address. Turn off "Allow new users to sign up": Supabase, Authentication, Sign In / Providers.' });
  }
  rows.push(['Continue with Google', 'shown only when on', s.external.google === true ? 'on' : 'off']);
  if (s.external.google !== true) findings.push({ level: 'notice', text: "Google sign-in is off at the sign-in service, so the client sign-in page keeps its Continue with Google button hidden (portal.html reads this same answer)." });
  return { findings, rows };
}

/** Does the server answer the app's own address? The answer to a browser's "may I?" (OPTIONS). */
export function judgeServerOrigin(allowOrigin, code) {
  const ok = allowOrigin === code.appHost;
  return {
    findings: ok ? [] : !allowOrigin ? [cannot(`The server didn't answer whether it takes calls from the app's own address ${code.appHost}. Try again in a few minutes.`)]
      : [{ level: 'error', text: `The server doesn't answer the app's own address ${code.appHost}: it answers ${allowOrigin} instead, so every page's call to it is blocked by the browser. Add ${code.appHost} to the function secret ALLOWED_ORIGINS (Supabase, Edge Functions, Secrets). supabase/functions/_shared/cors.ts reads it.` }],
    rows: [["The server answers the app's address", code.appHost, allowOrigin ? (ok ? 'yes' : `no, ${allowOrigin}`) : 'no answer']],
  };
}

/** The sign-in settings, from Supabase's own API (GET /v1/projects/{ref}/config/auth). */
export function judgeAuthConfig(cfg, code) {
  const findings = [], rows = [];
  const err = (text) => findings.push({ level: 'error', text });
  const warn = (text) => findings.push({ level: 'warning', text });
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
    findings.push(cannot("Supabase's sign-in settings couldn't be read. Try again in a few minutes."));
    return { findings, rows };
  }
  // These the check can't do without: a missing one means Supabase changed its answer.
  const core = ['mailer_otp_length', 'site_url', 'uri_allow_list'];
  const lost = core.filter((k) => !has(cfg, k));
  if (lost.length) {
    findings.push(cannot(`Supabase's sign-in settings came back without ${lost.join(', ')}, so this check can't tell whether sign-in still matches the code. Supabase may have renamed them: update scripts/service-settings.mjs.`));
    return { findings, rows };
  }

  // 1. The code's length (builder item 791).
  const len = Number(cfg.mailer_otp_length);
  const takes = code.code.min === code.code.max ? `${code.code.min}` : `${code.code.min} to ${code.code.max}`;
  rows.push(['Sign-in code length', `${takes} digits`, `${len} digits`]);
  if (!(len >= code.code.min && len <= code.code.max)) {
    err(`Sign-in codes are ${len} digits at Supabase, but the sign-in pages take ${takes} (${code.code.at}), so every code sign-in would fail as on Dec 14. Set Email OTP Length to ${code.code.min === code.code.max ? takes : `a number from ${takes}`}: Supabase, Authentication, Sign In / Providers, Email. Or change the pages first.`);
  }
  // 2. How long a code lasts: the pages promise only "a short while".
  if (has(cfg, 'mailer_otp_exp')) {
    const exp = Number(cfg.mailer_otp_exp);
    rows.push(['A code or link lasts', 'long enough to open the email', exp >= 3600 && exp % 3600 === 0 ? `${exp / 3600} hour${exp === 3600 ? '' : 's'}` : `${Math.round(exp / 60)} minutes`]);
    if (exp < 300) warn(`A sign-in code lasts only ${exp} seconds at Supabase. People need a few minutes to find the email; set Email OTP Expiration to at least 600: Supabase, Authentication, Sign In / Providers, Email.`);
  }
  // 3. The emails carry what the pages ask for: the code, and the link the client page offers.
  const hookOn = cfg.hook_send_email_enabled === true;
  if (hookOn) {
    warn("Supabase hands its sign-in emails to a hook, so this check can't see whether they carry the code. The templates in supabase/templates/auth are not what people get.");
  } else {
    for (const [name, t, label] of [['magic_link', code.templates.magic_link, 'sign-in email'], ['recovery', code.templates.recovery, 'reset password email']]) {
      const body = cfg[`mailer_templates_${name}_content`];
      const missing = t.needs.filter((h) => !(typeof body === 'string' && hole(h).test(body)));
      rows.push([`The ${label} carries`, t.needs.map((h) => `{{ .${h} }}`).join(' and '), missing.length ? `not ${missing.map((h) => `{{ .${h} }}`).join(' or ')}` : t.needs.length > 1 ? 'both' : 'yes']);
      if (missing.length) {
        const what = typeof body === 'string' && body.trim()
          ? `has no ${missing.map((h) => `{{ .${h} }}`).join(' and no ')} in it`
          : "is Supabase's own default, which has a link and no code";
        const tail = name === 'magic_link' ? 'Both sign-in pages ask for the code' : 'set-password.html asks for the code';
        err(`The ${label} at Supabase ${what}. ${tail}, so people couldn't sign in by code. Paste ${t.file} into its template: Supabase, Authentication, Emails, Templates (supabase/templates/auth/README.md says how).`);
      }
      // builder item 1363: a mail filter that opens every link uses up the link, and the code with it: they are one secret.
      // Until the new text is pasted in, people sign in as before, so this is said and holds nothing up
      if (!t.needs.includes('ConfirmationURL') && typeof body === 'string' && (hole('ConfirmationURL').test(body) || hole('TokenHash').test(body))) warn(`The ${label} at Supabase still has a one-use link in it. A company's mail filter opens every link to check it, which uses up the code too, so people there can't sign in. Paste ${t.file} into its template: Supabase, Authentication, Emails, Templates (supabase/templates/auth/README.md says how).`);
    }
  }
  // 4. Every return address is allowed.
  const returns = code.returns;
  const refused = returns.filter((r) => !returnAllowed(code.appHost + r.path, cfg.site_url, cfg.uri_allow_list));
  rows.push(['Return addresses allowed', `${returns.length} pages on ${code.appHost}`, refused.length ? `${returns.length - refused.length} of ${returns.length}` : `all ${returns.length}`]);
  if (refused.length) {
    err(`The sign-in service won't send people back to ${refused.length} of the app's pages: ${refused.map((r) => `${r.path.replace(SAMPLE_ID, '<id>')} (${r.from})`).join('; ')}. It sends them to its Site URL instead, ${hostOf(cfg.site_url) || 'which is not set'}, where nobody is signed in. Add ${code.appHost}/** to Redirect URLs: Supabase, Authentication, URL Configuration.`);
  }
  // 5. Sign in by email on and new sign-ups off are judged from the public answer, the same service's.
  // 6. "Send a new code" comes back after the pages' wait; the service must allow a new email by then.
  if (has(cfg, 'smtp_max_frequency')) {
    const gap = Number(cfg.smtp_max_frequency);
    rows.push(['A new code can be sent after', `${code.resendWait.secs} seconds or less`, `${gap} seconds`]);
    if (gap > code.resendWait.secs) warn(`Supabase sends a new code only every ${gap} seconds, but the sign-in pages offer "Send a new code" after ${code.resendWait.secs} (${code.resendWait.at}), so a press before then is refused. Set the minimum interval between emails to ${code.resendWait.secs} seconds or less (Supabase, Authentication, Rate Limits), or make the pages wait as long.`);
  } else warn("Supabase's answer has no smtp_max_frequency, so this check can't tell whether \"Send a new code\" works after the pages' wait.");
  // 7. Sign-in emails go through a real sender, not Supabase's own test sender.
  const smtpOn = typeof cfg.smtp_host === 'string' && cfg.smtp_host.trim() !== '';
  const sender = typeof cfg.smtp_admin_email === 'string' && cfg.smtp_admin_email.includes('@') ? cfg.smtp_admin_email.split('@').pop().toLowerCase() : '';
  rows.push(['Sign-in emails go out through', "the studio's own sender", smtpOn ? (/resend/i.test(cfg.smtp_host) ? 'Resend' : 'another sender') : "Supabase's test sender"]);
  if (!smtpOn) err("Sign-in emails go out through Supabase's own test sender, which sends only a few an hour, so most people would never get their code. Set the studio's own sender again: Supabase, Authentication, Emails, SMTP Settings.");
  // 8. Two-step sign-in with an authenticator app (builder item 191; fresh-code.js enrolls and checks).
  const totp = [cfg.mfa_totp_enroll_enabled, cfg.mfa_totp_verify_enabled];
  if (has(cfg, 'mfa_totp_enroll_enabled') || has(cfg, 'mfa_totp_verify_enabled')) {
    rows.push(['Two-step sign-in with an app', 'on', totp.every((v) => v === true) ? 'on' : 'off']);
    if (!totp.every((v) => v === true)) err('Two-step sign-in with an authenticator app is off at Supabase, but Settings offers it and fresh-code.js asks for its codes before four risky actions. Turn on Authenticator app: Supabase, Authentication, Multi-Factor.');
  } else warn("Supabase's answer says nothing about two-step sign-in, so this check can't tell whether it is on.");
  // 9. No bot check the pages don't send.
  if (cfg.security_captcha_enabled === true) {
    rows.push(['A bot check on sign-in', 'off: the pages send none', 'on']);
    err('Supabase asks every sign-in for a bot check, and the sign-in pages send none, so nobody could sign in. Turn off Enable Captcha protection: Supabase, Authentication, Attack Protection.');
  }
  // 10. The password rule set-password.html checks.
  if (has(cfg, 'password_min_length')) {
    const min = Number(cfg.password_min_length), need = String(cfg.password_required_characters || '');
    rows.push(['Shortest password', `${code.passwordMin.n} characters or fewer`, `${min}${need ? ', with required kinds of characters' : ''}`]);
    if (min > code.passwordMin.n) warn(`Supabase wants passwords of ${min} characters, but set-password.html lets ${code.passwordMin.n} through (${code.passwordMin.at}), so some passwords the page accepts are refused.`);
    if (need) warn('Supabase wants certain kinds of characters in a password, which set-password.html does not ask for, so some passwords the page accepts are refused.');
  }
  // Numbers worth seeing on each release; none of them fails it.
  for (const [k, label] of [['rate_limit_otp', 'Codes the sign-in service sends an hour'], ['rate_limit_email_sent', 'Other sign-in emails an hour']]) {
    if (has(cfg, k)) rows.push([label, 'enough for a busy hour', String(cfg[k])]);
  }
  // Its domain is checked for Resend's records only when it sends through Resend.
  return { findings, rows, senderDomain: smtpOn && /resend/i.test(cfg.smtp_host) ? sender : '' };
}

/** The database API's settings (GET /v1/projects/{ref}/postgrest): its row cap, and the schema. */
export function judgeRestConfig(cfg, code) {
  const findings = [], rows = [];
  if (!cfg || typeof cfg !== 'object' || !has(cfg, 'max_rows')) {
    findings.push(cannot("The database API's settings couldn't be read. Try again in a few minutes."));
    return { findings, rows };
  }
  const max = Number(cfg.max_rows), need = code.dbMaxRows.n;
  rows.push(['Rows the database hands back to one read', `${need} or more`, String(max)]);
  if (!(max >= need)) {
    findings.push({ level: 'error', text: `The database hands back only ${max} rows to one read, but the server reads lists ${need} at a time and takes a shorter page as the end (${code.dbMaxRows.at}), so long lists would stop early without saying so. Set Max rows back to ${need}: Supabase, Integrations, Data API, Settings.` });
  }
  const schemas = String(cfg.db_schema || '').split(',').map((s) => s.trim());
  if (!schemas.includes('public')) {
    rows.push(['Tables the database API serves', 'public', String(cfg.db_schema || 'none')]);
    findings.push({ level: 'error', text: 'The database API no longer serves the public tables, where every Studio OS table lives. Add public back to Exposed schemas: Supabase, Integrations, Data API, Settings.' });
  }
  return { findings, rows };
}

/** The 15-minute chore: three read-only questions to the database, each answered with booleans and
 *  numbers only (never the job's text). Asked apart, so one that can't be read doesn't hide the others. */
export function cronQueries(ref, name) {
  if (!/^[a-z0-9]{20}$/.test(ref) || !/^[a-z0-9_-]+$/.test(name)) throw new Error('unexpected project or job name');
  const job = `from cron.job where jobname = '${name}'`;
  return {
    job: 'select '
      + `(select count(*) ${job})::int as jobs, `
      + `coalesce((select bool_and(active) ${job}), false) as active, `
      + `coalesce((select string_agg(distinct schedule, ',') ${job}), '') as schedule, `
      + `coalesce((select bool_and(command like '%https://${ref}.supabase.co/functions/v1/presence/system/run%') ${job}), false) as here`,
    vault: "select (select count(*) from vault.secrets where name = 'presence_scheduler_secret')::int as vault",
    tick: "select (select floor(extract(epoch from now() - max(started_at)) / 60) from public.presence_scheduled_runs where run_type = 'tick')::int as minutes_since",
  };
}

const one = (rowsIn) => (Array.isArray(rowsIn) && rowsIn.length === 1 && rowsIn[0] && typeof rowsIn[0] === 'object' ? rowsIn[0] : null);

/** The longest gap in minutes between runs of a cron schedule that runs every hour of every day: a step of
 *  15 in the minutes, or the list 0,15,30,45, both give 15. Null when the schedule isn't that kind. Pure. */
export function everyMinutes(schedule) {
  const parts = String(schedule || '').trim().split(/\s+/);
  if (parts.length !== 5 || parts.slice(1).some((p) => p !== '*')) return null;
  const minutes = new Set();
  for (const item of parts[0].split(',')) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(item);
    if (!m) return null;
    const [lo, hi] = m[1] === '*' ? [0, 59] : m[1].includes('-') ? m[1].split('-').map(Number) : [Number(m[1]), m[2] ? 59 : Number(m[1])];
    const step = m[2] ? Number(m[2]) : 1;
    if (!(step >= 1) || lo > hi || hi > 59) return null;
    for (let x = lo; x <= hi; x += step) minutes.add(x);
  }
  const sorted = [...minutes].sort((a, b) => a - b);
  if (!sorted.length) return null;
  let gap = 60 - sorted[sorted.length - 1] + sorted[0];   // from the last run in an hour to the first in the next
  for (let i = 1; i < sorted.length; i += 1) gap = Math.max(gap, sorted[i] - sorted[i - 1]);
  return gap;
}

/** jobIn, vaultIn, tickIn: each query's rows, or null when it couldn't be read. */
export function judgeCron(jobIn, vaultIn, tickIn, code) {
  const findings = [], rows = [];
  const r = one(jobIn);
  if (!r || typeof r.jobs !== 'number') {
    findings.push(cannot("Whether the 15-minute chores are switched on couldn't be read. Try again in a few minutes."));
    return { findings, rows };
  }
  const v = one(vaultIn), t = one(tickIn);
  if (v) r.vault = v.vault;
  if (t) r.minutes_since = t.minutes_since;
  const every = everyMinutes(r.schedule);
  rows.push(['The 15-minute chores', 'every 15 minutes or more often', r.jobs === 0 ? 'no job' : `${r.active ? 'on' : 'off'}, ${r.schedule}${r.here ? '' : ', calling another address'}`]);
  const fix = `Run supabase/ops/schedule-presence-cron.sql again on production, or switch the job on: Supabase, Integrations, Cron.`;
  if (r.jobs === 0) findings.push({ level: 'error', text: `Production has no ${code.cron.name} job, so reminders, emails and scheduled publishes would never run. ${fix}` });
  else {
    if (r.active !== true) findings.push({ level: 'error', text: `Production's ${code.cron.name} job is switched off, so reminders, emails and scheduled publishes don't run. ${fix}` });
    if (every === null) findings.push({ level: 'warning', text: `Production's ${code.cron.name} job runs on "${r.schedule}", which this check can't read as a number of minutes. The code expects every 15 minutes (${code.cron.at}).` });
    else if (every > 15) findings.push({ level: 'error', text: `Production's ${code.cron.name} job runs only every ${every} minutes, on "${r.schedule}", but the code expects every 15 minutes or more often (${code.cron.at}). ${fix}` });
    if (r.here !== true) findings.push({ level: 'error', text: `Production's ${code.cron.name} job doesn't call this project's server, so the chores run somewhere else (as on Nov 9, when it called staging). ${fix}` });
  }
  if (!v) findings.push({ level: 'warning', text: "Whether production's vault holds the chores' secret couldn't be read." });
  else if (!(Number(r.vault) >= 1)) findings.push({ level: 'error', text: `Production's vault has no presence_scheduler_secret, so the ${code.cron.name} job can't prove itself to the server and every chore is refused. supabase/ops/schedule-presence-cron.sql says how to add it.` });
  if (!t) findings.push({ level: 'warning', text: "When the last 15-minute chore ran couldn't be read." });
  else if (r.minutes_since === null || r.minutes_since === undefined) findings.push({ level: 'warning', text: 'No 15-minute chore has ever been recorded on production.' });
  else if (Number(r.minutes_since) > 45) findings.push({ level: 'warning', text: `The last 15-minute chore on production started ${r.minutes_since} minutes ago. The release goes on, since it may carry the fix; look at Settings, Health.` });
  if (t && Number.isFinite(Number(r.minutes_since)) && r.minutes_since !== null) rows.push(['The last chore started', 'within 15 minutes or so', `${r.minutes_since} minutes ago`]);
  return { findings, rows };
}

/** The app's Netlify site (GET /api/v1/sites/{id}): it serves both addresses the code uses. */
export function judgeNetlifySite(site, code) {
  const findings = [], rows = [];
  if (!site || typeof site !== 'object' || !('custom_domain' in site)) {
    findings.push(cannot("The app's Netlify site couldn't be read. Try again in a few minutes."));
    return { findings, rows };
  }
  const hosts = new Set([site.custom_domain, ...(Array.isArray(site.domain_aliases) ? site.domain_aliases : [])].filter(Boolean).map((h) => String(h).toLowerCase()));
  for (const [url, at, what] of [[code.appHost, code.appAt, "the app's address"], [code.toolsHost, code.toolsAt, "the free tools' address"]]) {
    const host = hostOf(url);
    rows.push([`Netlify serves ${what}`, host, hosts.has(host) ? 'yes' : 'no']);
    if (!hosts.has(host)) findings.push({ level: 'error', text: `The app's Netlify site no longer has ${host}, ${what} in the code (${at}), so its pages wouldn't be found there. Add it back: Netlify, studio-os-dds, Domain management.` });
  }
  if (code.pagesMode === 'merge') {
    const b = site.build_settings || {};
    rows.push(['Netlify builds main at each merge', 'yes: scripts/pages-go-live.txt says merge', b.stop_builds ? 'no, builds are stopped' : `yes, from ${b.repo_branch || 'no branch'}`]);
    if (b.stop_builds === true || (b.repo_branch && b.repo_branch !== 'main')) {
      findings.push({ level: 'error', text: "scripts/pages-go-live.txt says Netlify publishes the pages at each merge, but Netlify's builds of main are stopped or follow another branch, so this release's pages would never go out. Turn builds back on for main: Netlify, studio-os-dds, Build & deploy." });
    }
  }
  return { findings, rows };
}

/** The sending domains' records at the email service (Resend): its signing key and return path.
 *  domains: [{ domain, label }]; the label names it in the log (a domain read from the live service is
 *  never printed). A record that isn't there is a warning: Resend's records can sit elsewhere, and the
 *  release goes on (review of PR 714, S3). One that is there and wrong is an error. */
export function judgeMailDns(answers, domains) {
  const findings = [], rows = [];
  for (const d of domains) {
    const { domain, label } = typeof d === 'string' ? { domain: d, label: d } : d;
    const read = (a) => (a === null || a === undefined ? null : Array.isArray(a) ? a.map((parts) => (Array.isArray(parts) ? parts.join('') : String(parts))) : []);
    const k = read(answers[`resend._domainkey.${domain}`]), s = read(answers[`send.${domain}`]);
    if (k === null || s === null) {
      rows.push([`Email from ${label} is signed for Resend`, 'yes', "DNS didn't answer"]);
      findings.push({ level: 'warning', text: `DNS didn't answer for the email records of ${label}, so this check couldn't see whether its email is signed.` });
      continue;
    }
    const signed = k.some((t) => /(^|;)\s*p=/.test(t)), path = s.some((t) => /^v=spf1\b/.test(t) && /amazonses\.com/.test(t));
    rows.push([`Email from ${label} is signed for Resend`, 'yes', signed && path ? 'yes' : 'no']);
    if (!k.length) findings.push({ level: 'warning', text: `${label} has no Resend signing key in DNS at resend._domainkey. If Resend's records for it sit elsewhere, this is fine; if not, email from it would be refused or land in spam.` });
    else if (!signed) findings.push({ level: 'error', text: `${label} has a record at resend._domainkey with no signing key in it, so email from it would be refused or land in spam: sign-in codes, invitations and invoices. Put the record back at the domain company, as Resend's Domains page shows it.` });
    if (!s.length) findings.push({ level: 'warning', text: `${label} has no Resend return path in DNS at send. If Resend's records for it sit elsewhere, this is fine; if not, email from it would fail its checks.` });
    else if (!path) findings.push({ level: 'error', text: `${label} has a record at send. that doesn't name Resend's return path (v=spf1 include:amazonses.com), so email from it would fail its checks. Put the record back at the domain company, as Resend's Domains page shows it.` });
  }
  return { findings, rows };
}

/** Stripe's webhook endpoints (GET /v1/webhook_endpoints with a key that can only read them). */
export function judgeStripeWebhooks(list, code, ref) {
  const findings = [], rows = [];
  const url = `https://${ref}.supabase.co/functions/v1/stripe-webhook`;
  if (!list || !Array.isArray(list.data)) {
    findings.push(cannot("Stripe's webhook endpoints couldn't be read. Try again in a few minutes, or check that STRIPE_WEBHOOK_READ_KEY can read Webhook Endpoints."));
    return { findings, rows };
  }
  const here = list.data.filter((e) => e && e.url === url);
  const lacks = (e) => (Array.isArray(e.enabled_events) && e.enabled_events.includes('*') ? [] : code.stripe.events.filter((ev) => !(e.enabled_events || []).includes(ev)));
  const best = here.slice().sort((a, b) => lacks(a).length - lacks(b).length)[0];
  rows.push(['Stripe sends payment events to', 'the stripe-webhook function', best ? `yes, ${best.status || 'unknown'}` : 'no endpoint there']);
  if (!best) {
    findings.push({ level: 'error', text: `Stripe has no webhook endpoint at this project's stripe-webhook function, so payments, refunds and disputes would never be recorded. Add it as supabase/functions/stripe-webhook/index.ts says at its top: Stripe, Developers, Webhooks.` });
    return { findings, rows };
  }
  const missing = lacks(best);
  rows.push(['Events Stripe sends there', `${code.stripe.events.length} the webhook reads`, missing.length ? `missing ${missing.length}` : 'all of them']);
  if (missing.length) findings.push({ level: 'error', text: `Stripe's webhook doesn't send ${missing.join(', ')}, which supabase/functions/stripe-webhook/index.ts reads, so those payments, refunds or disputes would go unrecorded. Add them: Stripe, Developers, Webhooks, the endpoint, Edit.` });
  rows.push(["The webhook's Stripe version", code.stripe.version, String(best.api_version || 'unknown')]);
  if (best.api_version !== code.stripe.version) findings.push({ level: 'warning', text: `Stripe's webhook sends events in version ${best.api_version || 'unknown'}, but the code reads ${code.stripe.version} (${code.stripe.at}), so fields may have moved. Make a new endpoint on ${code.stripe.version}, or change the code first.` });
  if (best.status && best.status !== 'enabled') findings.push({ level: 'error', text: "Stripe's webhook to this project is disabled, so no payment would be recorded. Enable it: Stripe, Developers, Webhooks." });
  if (best.livemode === false) findings.push({ level: 'warning', text: 'The key in STRIPE_WEBHOOK_READ_KEY is a test key, so this read test mode, not live payments.' });
  return { findings, rows };
}

// ── Running it ────────────────────────────────────────────────────────────────────────────

const SUMMARY_HEAD = '| Setting | The code needs | Production has |\n|---|---|---|';
/** The phrase typed into the release form to skip the check in an emergency (deploy.yml, skip_settings_check). */
export const SKIP_PHRASE = 'skip-settings-check';
/** GitHub's workflow commands end at a newline and read %, so those are escaped in a message. */
const escCommand = (t) => String(t).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const cell = (s) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ');

/** Asks one address, a few times when nothing or a server error answers. Never logs the answer. */
async function ask(io, url, init = {}) {
  for (let n = 1; ; n += 1) {
    let status = 0, body = null, headers = null;
    try {
      const r = await io.fetch(url, { ...init, signal: AbortSignal.timeout(io.timeoutMs) });
      status = r.status; headers = r.headers;
      const text = await r.text();
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    } catch { status = 0; }
    if (status && status < 500 && status !== 429) return { status, body, headers };
    if (n >= io.tries) return { status, body: null, headers };
    await io.sleep(io.pauseMs);
  }
}

async function dnsAnswers(io, names) {
  const out = {};
  for (const name of names) {
    let got = null;
    for (let n = 1; n <= io.tries && got === null; n += 1) {
      try { got = await io.resolveTxt(name); } catch (e) { if (e && (e.code === 'ENOTFOUND' || e.code === 'ENODATA')) got = []; else if (n < io.tries) await io.sleep(io.pauseMs); }
    }
    out[name] = got;
  }
  return out;
}

/** The checks run before anything goes out. Returns the exit code. */
export async function gate(env, io, code = readCode()) {
  // Review of PR 714, M1: for a real emergency, the typed phrase skips the whole check, and says so.
  const phrase = String(env.SKIP_PHRASE || '').trim();
  if (phrase === SKIP_PHRASE) {
    io.log(`::warning title=Service settings::Skipped by the typed phrase. This release went out without checking the live settings against the code; run the Live settings check by hand once it is out.`);
    io.summary('**Live settings:** not checked. The release was started with the skip phrase, for an emergency.');
    return 0;
  }
  const findings = [], rows = [];
  if (phrase) findings.push({ level: 'warning', text: `The skip phrase didn't match "${SKIP_PHRASE}", so the settings were checked as usual.` });
  const add = (r) => { findings.push(...r.findings); rows.push(...r.rows); };
  const ref = String(env.PROJECT_REF || '').trim();
  if (ref && ref !== code.ref) {
    findings.push({ level: 'error', text: `The sign-in pages talk to a different Supabase project than the one this release deploys to (${code.urlAt}). Nothing was released: make SUPABASE_PROJECT_REF_PROD and the pages name the same project.` });
  }
  const base = (env.SUPABASE_URL_OVERRIDE || code.supabaseUrl).replace(/\/$/, '');
  const pub = { apikey: code.anonKey };

  // The public answers: no secret.
  const settings = await ask(io, `${base}/auth/v1/settings`, { headers: pub });
  add(judgePublicSettings(settings.status === 200 ? settings.body : null, code));
  const pre = await ask(io, `${base}/functions/v1/presence/status`, { method: 'OPTIONS', headers: { Origin: code.appHost, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-dds-user-jwt,x-region' } });
  add(judgeServerOrigin(pre.status && pre.headers ? (pre.headers.get('access-control-allow-origin') || '') : '', code));

  // Supabase's own API, with the deploy token.
  const token = String(env.SUPABASE_ACCESS_TOKEN || '');
  let senderDomain = '';
  if (!token || !ref) {
    findings.push(cannot("The repository secret SUPABASE_ACCESS_TOKEN or SUPABASE_PROJECT_REF_PROD isn't set, so the sign-in settings couldn't be read (docs/RUN-SHEET.md, Change a secret)."));
  } else {
    const api = `${(env.SUPABASE_MGMT_API || 'https://api.supabase.com').replace(/\/$/, '')}/v1/projects/${ref}`;
    const auth = { Authorization: `Bearer ${token}` };
    const a = await ask(io, `${api}/config/auth`, { headers: auth });
    const judged = judgeAuthConfig(a.status === 200 ? a.body : null, code);
    add(judged); senderDomain = judged.senderDomain || '';
    // The database API's answer also holds its signing secret: only these two numbers are kept.
    const rest = await ask(io, `${api}/postgrest`, { headers: auth });
    add(judgeRestConfig(rest.status === 200 && rest.body ? { max_rows: rest.body.max_rows, db_schema: rest.body.db_schema } : null, code));
    let qs = null;
    try { qs = cronQueries(ref, code.cron.name); } catch { /* a project ref of an unexpected shape: judged as unreadable below */ }
    // Review of PR 714, S7: asked through Supabase's read-only query (run as supabase_read_only_user),
    // so the service itself refuses anything but a read; the general one only if that refuses.
    let general = false;
    const query = async (sql) => {
      if (!sql) return null;
      const init = { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: sql }) };
      let q = await ask(io, `${api}/database/query/read-only`, init);
      if (!(q.status === 200 || q.status === 201)) { q = await ask(io, `${api}/database/query`, init); if (q.status === 200 || q.status === 201) general = true; }
      return q.status === 200 || q.status === 201 ? q.body : null;
    };
    add(judgeCron(await query(qs?.job), await query(qs?.vault), await query(qs?.tick), code));
    if (general) findings.push({ level: 'notice', text: "Supabase's read-only query refused one of the three reads about the chores, so it was asked through the general query, with the same plain read." });
  }

  // Netlify, with the pages key.
  if (env.NETLIFY_AUTH_TOKEN && env.NETLIFY_SITE_ID) {
    const n = await ask(io, `${(env.NETLIFY_API || 'https://api.netlify.com/api/v1').replace(/\/$/, '')}/sites/${encodeURIComponent(env.NETLIFY_SITE_ID)}`, { headers: { Authorization: `Bearer ${env.NETLIFY_AUTH_TOKEN}` } });
    add(judgeNetlifySite(n.status === 200 ? n.body : null, code));
  } else {
    findings.push({ level: 'warning', text: "NETLIFY_AUTH_TOKEN or NETLIFY_SITE_ID isn't set, so the app's Netlify site wasn't read (the keys check says more)." });
  }

  // The email domains' records, from public DNS: the code's sending domain and the sign-in sender's.
  const domains = [{ domain: code.mailDomain.domain, label: code.mailDomain.domain }];
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(senderDomain) && senderDomain !== code.mailDomain.domain) domains.push({ domain: senderDomain, label: "the sign-in sender's domain" });
  add(judgeMailDns(await dnsAnswers(io, domains.flatMap((d) => [`resend._domainkey.${d.domain}`, `send.${d.domain}`])), domains));

  // Stripe, only with a key that can read webhooks.
  if (env.STRIPE_WEBHOOK_READ_KEY) {
    const s = await ask(io, `${(env.STRIPE_API || 'https://api.stripe.com').replace(/\/$/, '')}/v1/webhook_endpoints?limit=100`, { headers: { Authorization: `Bearer ${env.STRIPE_WEBHOOK_READ_KEY}` } });
    add(judgeStripeWebhooks(s.status === 200 ? s.body : null, code, code.ref));
  } else {
    findings.push({ level: 'notice', text: "Stripe's webhook wasn't read: STRIPE_WEBHOOK_READ_KEY isn't set. Section 1b of the builder list says how to add a key that can only read webhooks." });
  }

  // Review of PR 714, M1: an urgent release isn't held up by a setting that couldn't be read, or a field
  // Supabase renamed; a setting that was read and disagrees with the code still stops it.
  if (env.URGENT === 'true') {
    for (const f of findings) if (f.level === 'error' && f.kind === 'unreadable') { f.level = 'warning'; f.text = `Urgent release, so this didn't stop it: ${f.text}`; }
  }
  return report(io, 'Live services against the code', findings, rows,
    (n) => `The live services match what this commit's code assumes (${n} settings read).`,
    (n) => `${n === 1 ? 'One error' : `${n} errors`} above, so nothing was released: a live setting disagrees with this commit's code, or couldn't be read. Each error says what to change.`);
}

/** A real sign-in with the test account, once the release is out: the last check of a release, loud if it
 *  fails, so a failure can't leave a half release (review of PR 714, S5). Returns the exit code. */
export async function signIn(env, io, code = readCode()) {
  const email = String(env.RELEASE_TEST_EMAIL || ''), password = String(env.RELEASE_TEST_PASSWORD || '');
  if (!email || !password) {
    const missing = [!email && 'RELEASE_TEST_EMAIL', !password && 'RELEASE_TEST_PASSWORD'].filter(Boolean);
    io.log(missing.length === 2
      ? "::notice title=Sign-in check::Skipped: the test account's secrets RELEASE_TEST_EMAIL and RELEASE_TEST_PASSWORD aren't set. Section 1b of the builder list says how to add them."
      : `::warning title=Sign-in check::Skipped: ${missing[0]} isn't set, though the test account's other secret is. Add it as section 1b of the builder list says.`);
    io.summary(`**Sign-in check:** skipped, ${missing.length === 2 ? 'the test account is not set up yet' : `${missing[0]} is missing`}.`);
    return 0;
  }
  const base = (env.SUPABASE_URL_OVERRIDE || code.supabaseUrl).replace(/\/$/, '');
  const findings = [], rows = [];
  const t = await ask(io, `${base}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: code.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const token = t.status === 200 && t.body && typeof t.body.access_token === 'string' ? t.body.access_token : '';
  rows.push(['The test account signs in', 'yes', token ? 'yes' : `no, ${t.status || 'no answer'}`]);
  if (!token) {
    const why = t.status === 400 || t.status === 401 || t.status === 422
      ? "the sign-in service refused the test account's email and password. If they were changed, save the new ones as RELEASE_TEST_EMAIL and RELEASE_TEST_PASSWORD; if not, signing in with a password may be broken for everyone"
      : `the sign-in service didn't answer${t.status ? ` (HTTP ${t.status})` : ''}`;
    findings.push({ level: 'error', text: `A real sign-in failed after the release went out: ${why}. The new server and pages are live. Sign in yourself at ${code.appHost}/studio.html now; if you can't, use the undo (rollback.yml).` });
  } else {
    const c = await ask(io, `${base}/functions/v1/presence/portal/context`, { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${code.anonKey}`, 'x-dds-user-jwt': token, 'x-region': code.region } });
    const landing = c.status === 200 && c.body && c.body.data && typeof c.body.data.landing === 'string' ? c.body.data.landing : '';
    rows.push(['The server opens their workspace', 'yes', landing ? `yes, ${landing}` : `no, ${c.status || 'no answer'}`]);
    if (!landing) {
      const why = c.status === 401
        ? "the server refused the sign-in service's own token, so nobody could get past the sign-in page. If the test account has two-step sign-in on, turn it off for that account; otherwise the server and the sign-in service no longer agree on how tokens are signed"
        : c.status === 403 ? 'the server refused the test account (HTTP 403); its reason is on the server, not printed in this public log'
          : `the server didn't open the test account's workspace (${c.status ? `HTTP ${c.status}` : 'no answer'})`;
      findings.push({ level: 'error', text: `A real sign-in failed after the release went out: ${why}. The new server and pages are live. Sign in yourself at ${code.appHost}/studio.html now; if you can't, use the undo (rollback.yml).` });
    }
    // Sign the test session out again, so a release leaves nothing signed in.
    const out = await ask(io, `${base}/auth/v1/logout`, { method: 'POST', headers: { apikey: code.anonKey, Authorization: `Bearer ${token}` } });
    if (!(out.status >= 200 && out.status < 300)) findings.push({ level: 'warning', text: `The test account's session couldn't be signed out (${out.status || 'no answer'}); it ends on its own.` });
  }
  return report(io, 'A real sign-in', findings, rows,
    () => 'A real sign-in worked: the sign-in service let the test account in and the server opened its workspace.',
    () => 'A real sign-in failed after this release went out. Sign in yourself now, and use the undo if you can\'t.');
}

function report(io, title, findings, rows, good, bad) {
  for (const f of findings) io.log(`::${f.level} title=${title === 'A real sign-in' ? 'Sign-in check' : 'Service settings'}::${escCommand(f.text)}`);
  const errors = findings.filter((f) => f.level === 'error').length;
  const line = errors ? bad(errors) : good(rows.length);
  io.log(line);
  io.summary(`### ${title}\n\n${line}\n\n${SUMMARY_HEAD}\n${rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}\n`);
  return errors ? 1 : 0;
}

function defaultIo(env) {
  const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
  let dns = {};
  if (env.SETTINGS_DNS_FILE) dns = JSON.parse(readFileSync(env.SETTINGS_DNS_FILE, 'utf8'));
  return {
    fetch: (...a) => fetch(...a),
    resolveTxt: env.SETTINGS_DNS_FILE ? async (name) => { if (!(name in dns)) { const e = new Error('no such name'); e.code = 'ENOTFOUND'; throw e; } if (dns[name] === 'FAIL') throw new Error('no answer'); return dns[name]; } : resolveTxt,
    log: (s) => console.log(s),
    summary: (s) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${s}\n`); },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    tries: num(env.SETTINGS_TRIES, 3), pauseMs: num(env.SETTINGS_PAUSE_SECONDS, 10) * 1000, timeoutMs: 20000,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const mode = process.argv[2];
  const env = process.env;
  let code;
  try { code = readCode(); } catch (e) {
    const urgent = mode === 'gate' && env.URGENT === 'true';
    console.log(`::${urgent ? 'warning' : 'error'} title=Service settings::${urgent ? 'Urgent release, so this didn\'t stop it: ' : ''}The check couldn't read what the code assumes: ${escCommand(e.message)}. The code moved; update scripts/service-settings.mjs to follow it.`);
    process.exit(urgent ? 0 : 1);
  }
  const io = defaultIo(env);
  if (mode === 'gate') process.exitCode = await gate(env, io, code);
  else if (mode === 'sign-in') process.exitCode = await signIn(env, io, code);
  else { console.log('usage: node scripts/service-settings.mjs gate|sign-in'); process.exitCode = 2; }
}
