// ── Builder item 972: what an email looks like on a phone, and what it says ──
//   deno run --allow-read --allow-env --allow-net tests/presence/emails_972_test.mjs
//   (--allow-write … --update-fixtures redraws the three emails tests/e2e/emails-972.spec.ts opens)
//
// Every email the app can write was made and opened at phone width on Dec 22 2026. What was wrong:
//   1  a photo or map link someone pasted made the email up to 1,000 px wider than the phone. The words
//      in it couldn't break. The rule that lets them break goes on the long words only: put on the whole
//      body, as first tried, it also cut short ones in the little tables ("Servic" and an "e" below it).
//   2  the small print (who sent it, the address, how it works) was too pale to read: 3.25 to 1, where
//      small words need 4.5.
//   3  "Action needed: … isn't pointing at your site" told a baker about ALIAS records and gave them
//      nothing to press.
//   4  "Two-step sign-in was turned off" gave the time in UTC, eight hours off.
//   5  the hand-over pack, the leaving and the website kit emails read "Hi Oak," to Oak Street Bakery.
//   6  small words: "…your logo?.", "no rush, and no hurry either", "Co..", "a business has shared…",
//      "cancelled", and a retainer that never said what it is for.
// The real senders are driven; the database is fake_pgrst, and DNS, the host, Stripe, the sign-in service
// and the email service are answered here. Every name is made up. Nothing is sent.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ RESEND_KEY: 're_test_unused', NETLIFY_AUTH_TOKEN: 'nf-test', SITE_URL: 'https://app.example', APP_URL: 'https://app.example', STRIPE_SECRET: 'sk_test_example' })) Deno.env.set(k, v);
Deno.env.delete('OPS_ALERT_EMAIL');
const NOW = '2026-12-22T18:05:00.000Z';   // 1:05 in the afternoon at the bakery (New York), 10:05 in the morning at the studio
const restoreClock = pinClock(NOW);
const db = installFakePostgrest();
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;

// ── the outside world ──
const AG = uuid('a'), STUDIO = uuid('1'), SITE = uuid('2'), CLIENT = uuid('3'), STUDIO_CLIENT = uuid('4'), PROJECT = uuid('5'), DEAL = uuid('6'), CONTACT = uuid('7'), PERSON = uuid('8'), SIGN_IN = uuid('9');
const DOMAIN = 'oakstreet.example', TARGET = 'presence-oak.netlify.app';
let mails = [], people = [], page = '<h1>This domain is parked</h1>';
const reply = (body, status = 200, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers } });
const DB_HOST = new URL(Deno.env.get('SUPABASE_URL')).hostname;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === DB_HOST && u.pathname.startsWith('/auth/v1/admin/')) {
    if (u.pathname.endsWith('/generate_link')) return reply({ action_link: 'https://sign-in.example/verify?token=one-use' });
    if (u.pathname.includes('/factors')) { people.forEach((p) => { p.factors = []; }); return reply({}); }
    if (/\/admin\/users\/.+/.test(u.pathname)) return reply(people[0] || {});
    if (method === 'POST') return reply({ msg: 'already registered' }, 422);
    return reply({ users: people });
  }
  if (u.hostname === DB_HOST && u.pathname.startsWith('/rest/v1/rpc/rate_hit')) return reply(true);
  if (u.hostname === DB_HOST) return pg(url, init);
  if (u.hostname === 'dns.google' || u.hostname === 'cloudflare-dns.com') {
    const n = u.searchParams.get('name'), t = u.searchParams.get('type');
    const list = t !== 'A' ? [] : n === 'apex-loadbalancer.netlify.com' ? ['75.2.60.5'] : n === TARGET ? ['18.208.88.157'] : ['203.0.113.7'];
    return reply({ Status: 0, Answer: list.map((d) => ({ name: n + '.', type: 1, data: d })) });
  }
  if (u.hostname === 'api.netlify.com') return reply({ id: 'nf1', name: 'presence-oak', default_domain: TARGET, custom_domain: DOMAIN, domain_aliases: [], state: 'current' });
  if (u.hostname === 'api.stripe.com') return reply({ id: `${u.pathname.split('/').pop().slice(0, 4)}_1`, url: 'https://pay.example/retainer', object: 'x', status: 'canceled' });
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); mails.push({ to: [].concat(b.to).join(','), subject: b.subject, html: b.html, text: b.text, reply_to: [].concat(b.reply_to || []).join(',') }); return reply({ id: 'em' }); }
  return reply(u.hostname === TARGET ? '<h1>Oak Street Bakery</h1><p>the latest publish</p>' : page, 200, { Server: u.hostname === TARGET ? 'Netlify' : 'nginx' });
};

const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/email_brand.ts`);
const { notifyStudioOfClientAction } = await import(`${P}/lib/service_bridge.ts`);
const { runApexDriftWatch } = await import(`${P}/commerce/lifecycle.ts`);
const { handleBackupCodeUse } = await import(`${P}/routes/backup_codes.ts`);
const { codeHash } = await import(`${P}/lib/backup_codes.ts`);
const { handleHandoverPack } = await import(`${P}/routes/handover_pack.ts`);
const { leavingRoute } = await import(`${P}/agency/client_leaving.ts`);
const { handleClientTools } = await import(`${P}/agency/client_tools.ts`);
const { clientAskCopy } = await import(`${P}/lib/client_reminders.ts`);
const { retainerTwiceCopy } = await import(`${P}/commerce/retainers.ts`);
const { handleClientRetainerCancel } = await import(`${P}/routes/client_retainers.ts`);
const { handleSalesRetainer } = await import(`${P}/routes/sales.ts`);
const { sendReviewAsk } = await import(`${P}/routes/reviews.ts`);
const { emailNextStep } = await import(`${P}/lib/site_transfer.ts`);
const W = await import(`${P}/lib/workspace.ts`);
const T = await import('../../supabase/functions/_shared/tools/email.ts');
const { nextStepsHtml } = await import(`${P}/lib/domain_notify.ts`);
const { alertEmail } = await import(`${P}/lib/security_alerts.ts`);

const base = () => ({
  presence_sites: [
    { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' },
    { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence', last_published_at: '2026-10-01T00:00:00Z', custom_domain: DOMAIN, netlify_site_id: 'nf1', offline_at: null, domain_checked_at: null },
  ],
  presence_identity: [{ site_id: STUDIO, business_name: 'Juniper Web Co.', email: 'studio@juniper.example' }, { site_id: SITE, business_name: 'Oak Street Bakery', email: 'hello@oakstreet.example' }],
  presence_locations: [{ id: uuid('b'), site_id: STUDIO, timezone: 'America/Los_Angeles', created_at: '2026-01-01T00:00:00Z' }, { id: uuid('c'), site_id: SITE, timezone: 'America/New_York', created_at: '2026-01-01T00:00:00Z' }],
  presence_settings: [], suppressed_emails: [], presence_plan_notices: [], presence_sales_templates: [], presence_contacts: [], presence_deals: [], presence_proposals: [], presence_change_events: [],
  clients: [{ id: CLIENT, name: 'Oak Street Bakery', email: 'hello@oakstreet.example', contact_email: null, contact_id: PERSON, deleted_at: null }, { id: STUDIO_CLIENT, name: 'Juniper Web Co.', email: 'studio@juniper.example', contact_email: null }],
  contacts: [{ id: PERSON, auth_user_id: SIGN_IN }],
  presence_service_links: [{ id: 'l1', project_id: PROJECT, agency_site_id: STUDIO, customer_site_id: SITE, customer_client_id: CLIENT, status: 'active', created_at: '2026-01-01T00:00:00Z' }],
  presence_projects: [{ id: PROJECT, site_id: STUDIO, name: 'Website refresh' }],
  presence_agencies: [{ id: AG, name: 'Juniper Web Co.' }],
  presence_agency_clients: [{ agency_id: AG, site_id: SITE, status: 'active' }],
});
const world = (over = {}) => { db.reset({ ...base(), ...over }); mails = []; people = []; };
const last = () => mails[mails.length - 1] || { subject: '', html: '', text: '', to: '', reply_to: '' };
const words = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&zwnj;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/ ([.,:;?!])/g, '$1').trim();

// ── what a mail app draws, worked out from the HTML: each run of words, its color, what it sits on,
//    whether a word in it may break in the middle, and whether another cell comes after it in its table row ──
const VOID = new Set(['br', 'img', 'hr', 'meta', 'input', 'link', 'wbr']);
function runs(html) {
  const src = html.replace(/<head[\s\S]*?<\/head>/i, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const out = [], cellsIn = new Map(); let row = 0;
  const stack = [{ tag: '', color: '#000000', bg: '#ffffff', breaks: false, hidden: false, row: 0, cell: 0 }];
  for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:[^"'>]|"[^"]*"|'[^']*')*)>|([^<]+)/gi)) {
    const top = stack[stack.length - 1];
    if (m[4] !== undefined) { if (m[4].replace(/&nbsp;|&zwnj;/g, '').trim() && !top.hidden) out.push({ ...top, text: m[4].trim() }); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; } continue; }
    if (VOID.has(tag)) continue;
    const css = Object.fromEntries(((/style="([^"]*)"/i.exec(m[3]) || [])[1] || '').split(';').map((d) => d.split(':')).filter((d) => d.length > 1).map(([k, ...v]) => [k.trim().toLowerCase(), v.join(':').trim().toLowerCase()]));
    const next = { ...top, tag, color: css.color || top.color, bg: (css['background-color'] || css.background || '').match(/#[0-9a-f]{3,6}/)?.[0] || top.bg, hidden: top.hidden || css.display === 'none' };
    if (css['overflow-wrap'] || css['word-break'] || css['white-space']) next.breaks = css['overflow-wrap'] === 'anywhere' || /break/.test(css['word-break'] || '');
    if (tag === 'tr') next.row = ++row;
    if (tag === 'td' || tag === 'th') { next.cell = (cellsIn.get(next.row) || 0) + 1; cellsIn.set(next.row, next.cell); }
    stack.push(next);
  }
  return out.map((r) => ({ ...r, label: r.cell < (cellsIn.get(r.row) || 0) }));
}
const rgb = (h) => { const x = h.length === 4 ? [...h.slice(1)].map((c) => c + c).join('') : h.slice(1); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) / 255); };
const light = (h) => rgb(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const pale = (html) => runs(html).filter((r) => /^#/.test(r.color) && contrast(r.color, r.bg) < 4.5).map((r) => `${contrast(r.color, r.bg).toFixed(2)} ${r.text.slice(0, 40)}`);
/** A word of 30 letters or more that can't break: it makes the email wider than the phone. */
const stuck = (html) => runs(html).filter((r) => !r.breaks && r.text.split(/\s+/).some((w) => w.length >= 30)).map((r) => r.text.slice(0, 60));
/** A short word in a cell with another after it (a label) that may be cut in the middle when the row is squeezed. */
const cut = (html) => runs(html).filter((r) => r.breaks && r.label && r.text.split(/\s+/).every((w) => w.length < 20)).map((r) => r.text.slice(0, 60));

const MAP = 'https://www.google.com/maps/place/Made+Up+Bakery/@34.1808392,-118.3089661,17z/data=!3m1!4b1!4m6!3m5!1s0x80c2957f1f6cf0a1:0x9d0b6f0a1b2c3d4e!8m2!3d34.1808392!4d-118.3089661';
const DRAWN = {};   // the emails the browser check opens

// ═══ 1. a pasted link never makes an email wider than the phone ═══
{
  world();
  await quiet(() => notifyStudioOfClientAction({ agencySiteId: STUDIO, kind: 'client_message', threadKey: `proj:${PROJECT}`, customerClientId: CLIENT, projectId: PROJECT, subject: `Our sign: ${MAP}`, excerpt: `Here is where we are.\n${MAP}\nIt’s the brown door.`, href: `/crm.html?project=${PROJECT}&tab=messages` }));
  const m = last(); DRAWN.message = m.html;
  ok('1: the studio’s alert about a message holds the pasted map link, whole', m.to === 'studio@juniper.example' && m.html.includes('1s0x80c2957f1f6cf0a1:0x9d0b6f0a1b2c3d4e'), JSON.stringify([m.to, m.subject]));
  ok('1: …and the link may break, in the message and in the table above it', m.html && !stuck(m.html).length, stuck(m.html).join(' | '));
  ok('1: …while the short words beside it stay whole ("Project", "Subject")', m.html && !cut(m.html).length, cut(m.html).join(' | '));
  ok('1: the plain-text twin is as it was: the link in one piece, no styles', m.text.includes(MAP) && !/overflow-wrap|<span/.test(m.text), m.text);
  const brand = { name: `Oak Street ${'Bakery'.repeat(8)}`, accent: '#5b3fa0', accentDark: '#3a2470', address: `12 ${'Longstreet'.repeat(6)}, Burbank` };
  const shell = B.brandEmailShell(`${B.emailBand(`Invoice ${'9'.repeat(40)}`, `Sign for ${MAP}`)}<p>See <a href="${MAP}">${MAP}</a></p>${B.emailFacts([['Deposit', '$1,250.00'], ['For', MAP]])}`, brand, { asBusiness: true });
  ok('1: a long name in the band, a long title, a long address in the footer: each may break too', !stuck(shell).length, stuck(shell).join(' | '));
  ok('1: the link itself still goes where it went', shell.includes(`<a href="${MAP}">`) && words(shell).includes(MAP));
  const plain = '<p>Hello Dana, your table for four is ready.</p><!-- don’t -->';
  ok('1: an email with no long word is written as it was', B.brandEmailShell(plain).includes(plain));
  const typed = '<p>Too?<br>&lt;b&gt;thanks&lt;/b&gt; &amp;&amp;&amp;eighteen-letters &lt;https://a.example/?a=1&amp;b=2&gt; a&b</p>';
  const drawn = B.brandEmailShell(typed);
  ok('1: “&lt;” counts as the one letter it is to a reader, and is never split', drawn.includes('<p>Too?<br>&lt;b&gt;thanks&lt;/b&gt; &amp;&amp;&amp;eighteen-letters <span') && />&lt;https:\/\/a\.example\/\?a=1&amp;b=2&gt;<\/span> a&b<\/p>/.test(drawn), drawn.slice(drawn.indexOf('<p>Too'), drawn.indexOf('a&b') + 10));
  const steps = B.brandEmailShell(nextStepsHtml({ records: [{ type: 'CNAME', host: 'www', value: 'a-very-long-hosting-name-for-the-bakery.netlify.app' }, { type: 'A', host: '@', value: '75.2.60.5' }], recordsAt: 'GoDaddy' }));
  DRAWN.records = steps;
  ok('1: the records to add: the long value may break, "CNAME" and "Name" stay whole', !stuck(steps).length && !cut(steps).length, [...stuck(steps), ...cut(steps)].join(' | '));
  const lead = T.leadAlertEmail({ toolName: 'Site Review', reportUrl: 'https://tools.example/r/1', score: 71, label: 'Good', lead: { email: 'dana@oakstreet.example', name: MAP, business_name: `Oak ${'x'.repeat(60)}`, website_url: MAP } });
  DRAWN.tools = lead.html;
  ok('1: the free tools’ alert too, whatever is typed into the form', !stuck(lead.html).length && !cut(lead.html).length, [...stuck(lead.html), ...cut(lead.html)].join(' | '));
}

// ═══ 2. the small print is dark enough to read ═══
{
  world();
  const all = {};
  const take = (name) => { all[name] = last().html; mails = []; };
  const shell = B.brandEmailShell('<p>Hello</p>', { name: 'Oak Street Bakery', accent: '#5b3fa0', accentDark: '#3a2470', address: '12 Oak Street, Burbank, CA' }, { asBusiness: true, unsubscribeUrl: 'https://app.example/u/1' });
  ok('2: the footer: who sent it, the address, "Don’t want these emails?"', /Don’t want these emails/.test(shell) && !pale(shell).length, pale(shell).join(' | '));
  const look = { subject: 'x', intro: 'You’ve been invited.', brand: { name: 'Juniper Web Co.', accent: '#5b3fa0', accentDark: '#3a2470' }, next: '/studio.html' };
  people = [{ id: SIGN_IN, email: 'pat@juniper.example', email_confirmed_at: '2026-11-01T00:00:00Z' }];
  await quiet(() => W.sendInviteLink('pat@juniper.example', look)); take('an invitation'); DRAWN.invitation = all['an invitation'];
  people = [{ id: SIGN_IN, email: 'pat@juniper.example', email_confirmed_at: null }];
  await quiet(() => W.sendInviteLink('pat@juniper.example', look)); take('an invitation with a one-use link');
  await quiet(() => emailNextStep({ id: uuid('d'), site_id: SITE, status: 'asked_owner', from_email: 'hello@oakstreet.example', to_email: 'new@oakstreet.example', keep_old: true }, { business: 'Oak Street Bakery', studio: 'Juniper Web Co.' })); take('a site handed to someone else');
  await quiet(() => sendReviewAsk(SITE, 'guest@customer.example', 'Sam')); take('a review ask');
  await quiet(() => sendReviewAsk(SITE, 'guest@customer.example', 'Sam', undefined, 'https://google.example/r')); take('a review ask for Google');
  all['a free report'] = T.reportReadyEmail({ name: 'Dana', toolName: 'Site Review', businessName: 'Oak Street Bakery', score: 71, label: 'Good', reportUrl: 'https://tools.example/r/1', calendlyUrl: 'https://calendly.example/x', unsubscribeUrl: 'https://tools.example/u/1' }).html;
  for (const [name, html] of Object.entries(all)) ok(`2: ${name}`, !!html && !pale(html).length, html ? pale(html).join(' | ') : 'no email');
}

// ═══ 3. "isn't pointing at your site", in plain words, with what happens next ═══
const GEEK = /ALIAS|CNAME|DNS|flatten|record|resolve|apex|platform|203\.0\.113/i;
{
  world();
  const r = await quiet(() => runApexDriftWatch(10));
  await quiet(() => new Promise((res) => setTimeout(res, 50)));
  const m = mails.find((x) => x.to === 'hello@oakstreet.example') || last(), bell = db.tables.presence_plan_notices.find((n) => n.kind === 'apex_drift') || {};
  ok('3: the bakery is told once', r.drifted === 1 && mails.length === 1 && /oakstreet\.example isn’t pointing at your/.test(m.subject), JSON.stringify(mails.map((x) => [x.to, x.subject])));
  ok('3: with a studio: it says what happened and what it means, in plain words', /People who type it may land in the wrong place/.test(words(m.html)) && !GEEK.test(words(m.html)), words(m.html));
  ok('3: …that the studio will put it right, so there is nothing to do', /You don’t need to do anything/.test(words(m.html)) && /Juniper Web Co\. looks after your website and will put it right/.test(words(m.html)) && !/Action needed/.test(m.subject), `${m.subject} · ${words(m.html)}`);
  ok('3: …and a reply reaches the studio', m.reply_to === 'studio@juniper.example' && /reply to this email/.test(words(m.html)), m.reply_to);
  ok('3: the bell says the same in plain words', !!bell.body && !GEEK.test(`${bell.headline} ${bell.body}`) && /Your studio looks after your website and will put it right/.test(bell.body), JSON.stringify([bell.headline, bell.body]));
  world({ presence_service_links: [], presence_agency_clients: [] });
  await quiet(() => runApexDriftWatch(10));
  await quiet(() => new Promise((res) => setTimeout(res, 50)));
  const own = last(), ownBell = db.tables.presence_plan_notices.find((n) => n.kind === 'apex_drift') || {};
  ok('3: with no studio: the same, and which button to press', /^Action needed: oakstreet\.example isn’t pointing at your/.test(own.subject) && /may land in the wrong place/.test(words(own.html)) && own.html.includes('href="https://app.example/presence.html#domain"') && !GEEK.test(words(own.html)) && !/You don’t need to do anything/.test(words(own.html)), `${own.subject} · ${words(own.html)}`);
  ok('3: …and the bell says where to look', /Domain & email/.test(String(ownBell.body)) && !GEEK.test(String(ownBell.body)), String(ownBell.body));
  world(); db.fail.add('presence_service_links');
  await quiet(() => runApexDriftWatch(10));
  await quiet(() => new Promise((res) => setTimeout(res, 50)));
  ok('3: when who looks after the site can’t be read, it never says there is nothing to do', mails.length === 1 && !/You don’t need to do anything/.test(words(last().html)), words(last().html));
}

// ═══ 4. "Two-step sign-in was turned off", on the business's own clock ═══
{
  const salt = 'ab'.repeat(16);
  const use = async (over = {}) => {
    world({ presence_backup_codes: [{ id: uuid('e'), user_id: SIGN_IN, code_hash: await codeHash('ABCDEFGH', salt), salt, used_at: null, created_at: '2026-11-01T00:00:00Z' }], ...over });
    people = [{ id: SIGN_IN, email: 'hello@oakstreet.example', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] }];
    const r = await quiet(() => handleBackupCodeUse(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ email: 'hello@oakstreet.example', code: 'ABCD-EFGH' }) }), {}));
    return r.status;
  };
  let s = await use();
  ok('4: the bakery reads its own time, with its zone', s === 200 && /on Dec 22, 2026, 1:05 PM EST\./.test(words(last().html)) && !/UTC/.test(words(last().html)), `${s} ${words(last().html)}`);
  s = await use({ presence_locations: [] });
  ok('4: with no zone on file: Pacific, as the other emails use, and it says so', /on Dec 22, 2026, 10:05 AM PST\./.test(words(last().html)), words(last().html));
}

// ═══ 5. "Hi Oak," never greets Oak Street Bakery ═══
{
  const member = { agency_id: AG, member_id: 'm1', email: 'studio@juniper.example', role: 'owner', agency_name: 'Juniper Web Co.', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
  const who = { kind: 'staff', userId: 'u1', email: 'studio@juniper.example', jwt: 'x', requestId: 't' };
  const post = (body = {}) => new Request('https://fn.test/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const KIT = { id: uuid('f'), site_id: SITE, kind: 'proposal', name: '__handover_kit__', body: JSON.stringify({ v: 1, contact: { name: 'Juniper', email: 'studio@juniper.example' }, guides: [{ title: 'Change a photo', body: 'Send it.' }], videos: [], files: [], shown: true }), deleted_at: null, updated_at: '2026-12-01T00:00:00Z' };
  const senders = {
    'the hand-over pack': () => handleHandoverPack(new Request('https://fn.test/functions/v1/presence/handover/notify', { method: 'POST', body: '{}' }), { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, { ...who, kind: 'client', scope: { site_id: SITE, name: 'Oak Street Bakery' } }, {}),
    'client is leaving': () => leavingRoute(post({ until: '2027-01-30' }), 'POST', SITE, member, who, { id: STUDIO }, {}, NOW),
    'the website kit': () => handleClientTools(post(), `/agency/sites/${SITE}/kit/email`, 'POST', member, who, {}, { ownSite: async () => ({ id: STUDIO }), needs: async () => ({ rows: [] }), gather: async () => ({ links: [], clientNames: {} }) }),
  };
  const dana = [{ id: CONTACT, site_id: STUDIO, client_id: CLIENT, name: 'dana Reyes', company: 'Oak Street Bakery', email: 'hello@oakstreet.example', phone: null, deleted_at: null, updated_at: '2026-12-01T00:00:00Z' }];
  for (const [name, send] of Object.entries(senders)) {
    const got = async (over) => { world({ presence_sales_templates: [KIT], ...over }); const r = await quiet(send); return { status: r.status, says: words(last().html) }; };
    let g = await got({});
    ok(`5: ${name}: only the business is known, so no name is made up from it`, g.status === 200 && mails.length === 1 && !/Hi Oak/.test(g.says) && !/\bHi ,/.test(g.says), `${g.status} ${g.says.slice(0, 160)}`);
    g = await got({ presence_contacts: dana });
    ok(`5: ${name}: the person on their record is greeted by first name`, g.status === 200 && /Hi Dana,/.test(g.says), `${g.status} ${g.says.slice(0, 160)}`);
    world({ presence_sales_templates: [KIT], presence_contacts: dana }); db.fail.add('presence_contacts'); db.fail.add('presence_identity');
    const r = await quiet(send); db.fail.clear();
    ok(`5: ${name}: names that can’t be read are no reason to guess one, nor to hold the email back`, r.status === 200 && mails.length === 1 && !/Hi Oak/.test(words(last().html)), `${r.status} ${words(last().html).slice(0, 160)}`);
  }
}

// ═══ 6. the small words ═══
{
  const ask = clientAskCopy('todo', 'Can we use your logo?', 'Juniper Web Co.');
  ok('6: a question asked of a client ends in one mark', /Can we use your logo\?/.test(words(ask.html)) && !/\?\s*\./.test(words(ask.html)), words(ask.html));
  ok('6: …and "no rush" is said once', !/hurry/.test(ask.html) && (words(ask.html).match(/no rush/g) || []).length === 1, words(ask.html));
  ok('6: a to-do that is no question still ends its sentence', /Send us your logo\./.test(words(clientAskCopy('todo', 'Send us your logo', 'Juniper').html)));
  const foot = (name) => words(B.emailFooterHtml({ name, accent: '#5b3fa0', accentDark: '#3a2470' }));
  ok('6: a name that ends in a full stop gets no second one', /^Sent by Juniper Web Co\. /.test(foot('Juniper Web Co.')) && /^Sent by Bloom Salon\. /.test(foot('Bloom Salon')) && !/\.\./.test(B.emailFooterText({ name: 'Juniper Web Co.', accent: '#5b3fa0', accentDark: '#3a2470' })), foot('Juniper Web Co.'));

  world({ presence_site_members: [{ id: uuid('b'), site_id: SITE, email: 'lee@oakstreet.example', role: 'client_reviewer', status: 'active', can_publish: false }], presence_identity: [] });
  people = [{ id: SIGN_IN, email: 'lee@oakstreet.example', email_confirmed_at: '2026-11-01T00:00:00Z' }];
  await quiet(() => W.resendSiteInvite(SITE, 'lee@oakstreet.example'));
  ok('6: a business with no name on file still starts its subject with a capital', last().subject === 'A business has shared work for you to review' && /A business has shared work for you to look over/.test(words(last().html)), last().subject);
  world({ presence_site_members: [{ id: uuid('b'), site_id: SITE, email: 'lee@oakstreet.example', role: 'client_reviewer', status: 'active', can_publish: false }], presence_identity: [{ site_id: SITE, business_name: 'Oak & Street Bakery' }] });
  await quiet(() => W.resendSiteInvite(SITE, 'lee@oakstreet.example'));
  ok('6: a reviewer is invited to review, by the business’s name, never to "help run" it', last().subject === 'Oak & Street Bakery has shared work for you to review' && /<strong>Oak &amp; Street Bakery<\/strong> has shared work for you to look over and approve/.test(last().html) && !/help run/.test(last().html), last().subject);

  const twice = retainerTwiceCopy('Website care', 50000, 'month', true);
  ok('6: "canceled", spelled as the rest of the app spells it, when a retainer is approved after it', !/cancelled/.test(twice.headline + twice.body) && /after you canceled it/.test(twice.headline), JSON.stringify(twice));
  const retainer = { status: 'active', amount_cents: 50000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', canceled_at: null };
  const deal = { id: DEAL, site_id: STUDIO, title: 'Oak St, cheap', contact_id: CONTACT, converted_client_id: CLIENT, stage: 'won', deleted_at: null, retainer, updated_at: '2026-12-01T00:00:00Z' };
  world({ presence_deals: [deal] });
  const c = await quiet(() => handleClientRetainerCancel(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), { id: SITE, client_id: CLIENT }, { kind: 'client', userId: 'u2', email: 'hello@oakstreet.example', requestId: 't' }, DEAL, {}));
  ok('6: …and when the client cancels one themselves', c.status === 200 && /^The client canceled their retainer/.test(last().subject) && !/cancelled/.test(last().subject + words(last().html)), `${c.status} ${last().subject} · ${words(last().html)}`);

  const setUp = async (over) => {
    world({ presence_deals: [{ ...deal, retainer: null }], presence_contacts: [{ id: CONTACT, site_id: STUDIO, client_id: CLIENT, name: 'Dana Reyes', company: 'Oak Street Bakery', email: 'dana@oakstreet.example', deleted_at: null }], ...over });
    const r = await quiet(() => handleSalesRetainer(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ amount_cents: 50000, interval: 'month' }) }), { id: STUDIO }, { kind: 'client', userId: 'u1', email: 'studio@juniper.example', requestId: 't' }, DEAL, {}));
    return r.status;
  };
  const care = [{ id: uuid('d'), site_id: STUDIO, deal_id: DEAL, title: 'Website care for the bakery', status: 'accepted', page: null, line_items: [], created_at: '2026-11-01T00:00:00Z', deleted_at: null }];
  let s = await setUp({ presence_proposals: care });
  ok('6: the email that sets up a retainer says what it is for, how much and how often', s === 201 && /retainer for Website care for the bakery: \$500\.00 every month/.test(words(last().html)) && /cancel any time/.test(words(last().html)), `${s} ${words(last().html)}`);
  ok('6: …never the studio’s own label for the deal', !/cheap/.test(last().subject + last().html));
  s = await setUp({});
  ok('6: …and reads well when the work has no name for the client', s === 201 && /retainer: \$500\.00 every month/.test(words(last().html)) && !/for\s*:/.test(words(last().html)), words(last().html));
}

// ═══ 7. the emails tests/e2e/emails-972.spec.ts opens are the ones the code writes ═══
{
  // the two-column boxes the browser measures at phone width
  DRAWN.alert = B.brandEmailShell(alertEmail('coowner_added', { business: 'Oak Street Bakery', who: 'lee.with.a.long.address@oakstreetbakery.example', by: 'hello@oakstreet.example', at: NOW, confirmedWith: 'app', zone: 'America/New_York' }).html);
  for (const [name, html] of Object.entries(DRAWN)) {
    const url = new URL(`../e2e/fixtures/emails-972/${name}.html`, import.meta.url);
    if (Deno.args.includes('--update-fixtures')) { Deno.mkdirSync(new URL('.', url), { recursive: true }); Deno.writeTextFileSync(url, html); }
    let onDisk = ''; try { onDisk = Deno.readTextFileSync(url); } catch { /* missing */ }
    ok(`7: the browser check’s ${name}.html is today’s email`, !!html && onDisk === html);
  }
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`\n════ EMAILS ON A PHONE (builder 972): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
