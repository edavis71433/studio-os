// ── Builder item 532: each business keeps its own unsubscribe list ──
//   deno run --allow-read --allow-env --allow-net tests/presence/unsubscribe_per_business_532_test.mjs
// One do-not-email list used to serve every business: someone who unsubscribed from the
// plumber's updates was silently dropped from the bakery's list, its review requests and its
// follow-ups. Now each row says whose mail it stops (suppressed_emails.scope, migration 0331):
// one business, the platform's own mail, or everyone (a bounce, a spam report, or a link sent
// before this change). Part A is pure, B the links, C the one send point on a fake database,
// D the unsubscribe page's route, E the checks that read the list (updates, automatic
// replies), F a fresh Send an update picks nobody, G the database change and the wiring.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const PLUMBER = '53200000-0000-4000-8000-000000000001';
const BAKERY = '53200000-0000-4000-8000-000000000002';
const PAT = 'pat@customer.example';
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('APP_URL', 'https://app.example');
const db = installFakePostgrest({ unique: { suppressed_emails: [['email', 'scope']] } });
const fake = globalThis.fetch;
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: `e${mail.length}` }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const core = await import('../../supabase/functions/_shared/email_infra.ts');
const { sendEmail, sendScope } = await import(`${P}/commerce/account.ts`);
const { loadEmailBrand, EMAIL_BRAND_DEFAULT } = await import(`${P}/lib/email_brand.ts`);
const { handleUnsubscribe, scopeName } = await import(`${P}/routes/email_infra.ts`);
const { resolveSendable, fetchAudienceRows } = await import(`${P}/lib/broadcast.ts`);
const { autoReplyVerdict } = await import(`${P}/lib/auto_reply.ts`);
const { handleBroadcastCreate, handleBroadcastSend, handleBroadcastGet, handleBroadcastUpdate } = await import(`${P}/routes/broadcasts.ts`);

const seed = () => {
  db.reset({
    presence_identity: [{ site_id: PLUMBER, business_name: 'Pipe Pros' }, { site_id: BAKERY, business_name: 'Corner Bakery' }],
    presence_settings: [], presence_locations: [], suppressed_emails: [],
  });
  mail.length = 0;
};
const rows = () => db.tables.suppressed_emails || [];

// ═══ A · pure: whose list a row is on, and which row decides ═══
{
  ok('a send in a business’s name answers to that business’s list', core.scopeOf(PLUMBER) === PLUMBER && core.scopeOf(PLUMBER.toUpperCase()) === PLUMBER);
  ok('anything else is the platform’s own mail', core.scopeOf('') === 'platform' && core.scopeOf(undefined) === 'platform' && core.scopeOf('not-a-site') === 'platform');
  ok('a link may name a business or the platform, nothing else', core.linkScope(BAKERY) === BAKERY && core.linkScope('platform') === 'platform' && core.linkScope('all') === null && core.linkScope('x,y') === null);
  const list = [{ reason: 'opt_out', scope: PLUMBER, created_at: '2026-11-30T10:00:00Z' }];
  ok('the plumber’s unsubscribe stops the plumber’s mail', core.suppressionFor(list, PLUMBER)?.reason === 'opt_out' && core.suppressionFor(list, PLUMBER)?.since === '2026-11-30T10:00:00Z');
  ok('…and never the bakery’s, or the platform’s', core.suppressionFor(list, BAKERY) === null && core.suppressionFor(list, 'platform') === null);
  ok('an unsubscribe from everyone stops every business', core.suppressionFor([{ reason: 'opt_out', scope: 'all' }], BAKERY)?.reason === 'opt_out');
  ok('a row from before the change (no scope) still stops everyone, as it always did', core.suppressionFor([{ reason: 'opt_out' }], BAKERY)?.scope === 'all');
  ok('a bounce stops every business, whatever row it sits on', core.suppressionFor([{ reason: 'opt_out', scope: PLUMBER }, { reason: 'bounce', scope: PLUMBER }], BAKERY)?.reason === 'bounce');
  ok('a spam report wins over an unsubscribe for the same business', core.suppressionFor([{ reason: 'opt_out', scope: BAKERY }, { reason: 'complaint', scope: 'all' }], BAKERY)?.reason === 'complaint');
  ok('no rows, nothing stops it', core.suppressionFor([], PLUMBER) === null && core.suppressionFor(null, PLUMBER) === null);
  ok('sendScope: the brand’s own site first', sendScope({ ...EMAIL_BRAND_DEFAULT, siteId: PLUMBER }, { siteId: BAKERY }) === PLUMBER);
  ok('sendScope: else the site the send names', sendScope(EMAIL_BRAND_DEFAULT, { siteId: BAKERY }) === BAKERY);
  ok('sendScope: else the platform', sendScope(undefined, {}) === 'platform' && sendScope(EMAIL_BRAND_DEFAULT) === 'platform');
}

// ═══ B · the links say whose mail they stop, and can't be turned into another's ═══
{
  const old = await core.unsubscribeToken(PAT);
  const a = await core.unsubscribeToken(PAT, PLUMBER), b = await core.unsubscribeToken(PAT, BAKERY), p = await core.unsubscribeToken(PAT, 'platform');
  ok('each business’s link is signed for that business', a !== b && a !== p && b !== p && a !== old && a.length === 32);
  ok('a link checks only for its own business', await core.unsubscribeTokenOk(PAT, a, PLUMBER) && !(await core.unsubscribeTokenOk(PAT, a, BAKERY)) && !(await core.unsubscribeTokenOk(PAT, a)));
  ok('a link sent before the change still checks, without a business', await core.unsubscribeTokenOk(PAT, old) && !(await core.unsubscribeTokenOk(PAT, old, PLUMBER)));
  const one = await core.unsubscribeUrl(PAT, PLUMBER);
  ok('the one-click address names the business', one.startsWith('https://db.test/functions/v1/presence/unsubscribe?e=pat%40customer.example&t=') && one.endsWith(`&s=${PLUMBER}`), one);
  const page = await core.unsubscribePageUrl(PAT, BAKERY);
  ok('the footer link names the business, and puts its name on the page (studio)', page.startsWith('https://app.example/unsubscribe.html?e=pat%40customer.example&t=') && page.includes(`&s=${BAKERY}&studio=${BAKERY}`), page);
  ok('the platform’s own links say so, with no business on the page', (await core.unsubscribePageUrl(PAT)).endsWith('&s=platform') && (await core.unsubscribeUrl(PAT)).endsWith('&s=platform'));
}

// ═══ C · the one send point: another business’s unsubscribe never stops this one ═══
{
  seed();
  db.tables.suppressed_emails.push({ email: PAT, reason: 'opt_out', scope: PLUMBER, source: 'unsubscribe_page' });
  const plumber = await loadEmailBrand(PLUMBER), bakery = await loadEmailBrand(BAKERY);
  ok('a loaded brand names its site', plumber.siteId === PLUMBER && bakery.siteId === BAKERY && bakery.name === 'Corner Bakery');
  const toPat = () => mail.filter((m) => m.to === PAT);
  const p1 = await sendEmail(PAT, 'Spring update', '<p>Hi</p>', plumber, { asBusiness: true, siteId: PLUMBER });
  const b1 = await sendEmail(PAT, 'Fresh bread', '<p>Hi</p>', bakery, { asBusiness: true, siteId: BAKERY });
  ok('the plumber’s update doesn’t go to someone who unsubscribed from the plumber', p1 === false);
  ok('the bakery’s update still does', b1 === true && toPat().length === 1 && toPat()[0].subject === 'Fresh bread');
  const r = await sendEmail(PAT, 'Your receipt', '<p>Paid</p>', plumber, { critical: true, asBusiness: true, siteId: PLUMBER });
  ok('the plumber’s receipt still arrives (an unsubscribe never stops what always arrives)', r === true);
  const m = toPat()[0];
  ok('the bakery’s email carries the bakery’s own unsubscribe, in the header and the footer', (m.headers['List-Unsubscribe'] || '').includes(`&s=${BAKERY}`) && m.html.includes(`s=${BAKERY}&amp;studio=${BAKERY}`) && m.text.includes(`&s=${BAKERY}`));
  db.tables.suppressed_emails.push({ email: PAT, reason: 'bounce', scope: 'all', source: 'resend_webhook' });
  ok('a bounce stops every business, receipts too', (await sendEmail(PAT, 'x', '<p>x</p>', bakery, { asBusiness: true })) === false && (await sendEmail(PAT, 'x', '<p>x</p>', bakery, { critical: true, asBusiness: true })) === false);
  // a brand that couldn't be read still names its site, so its own list still counts
  seed();
  db.tables.suppressed_emails.push({ email: PAT, reason: 'opt_out', scope: BAKERY });
  const keep = globalThis.fetch;
  globalThis.fetch = (url, init) => String(url).includes('/presence_settings') ? Promise.reject(new TypeError('down')) : keep(url, init);
  const broken = await loadEmailBrand(BAKERY);
  globalThis.fetch = keep;
  ok('a brand that couldn’t be read keeps its site', broken.name === EMAIL_BRAND_DEFAULT.name && broken.siteId === BAKERY, JSON.stringify(broken));
  ok('…so the bakery’s unsubscribe still stops its update', (await sendEmail(PAT, 'x', '<p>x</p>', broken, { asBusiness: true })) === false);
}

// ═══ D · the unsubscribe page’s route ═══
{
  seed();
  const linkFor = async (scope) => scope ? `?e=${encodeURIComponent(PAT)}&t=${await core.unsubscribeToken(PAT, scope)}&s=${scope}` : `?e=${encodeURIComponent(PAT)}&t=${await core.unsubscribeToken(PAT)}`;
  const ask = async (method, q, extra = '', json = true) => handleUnsubscribe(new Request(`https://db.test/functions/v1/presence/unsubscribe${q}${extra}`, { method, headers: json ? { Accept: 'application/json' } : {} }), method);
  const qP = await linkFor(PLUMBER), qB = await linkFor(BAKERY);
  const g0 = await (await ask('GET', qP)).json();
  ok('the page learns whose emails these are', g0.data.valid === true && g0.data.business === 'Pipe Pros' && g0.data.everyone === false && g0.data.unsubscribed === false, JSON.stringify(g0));
  const p1 = await ask('POST', qP);
  ok('pressing Unsubscribe puts the address on the plumber’s list only', p1.status === 200 && rows().length === 1 && rows()[0].scope === PLUMBER && rows()[0].reason === 'opt_out', JSON.stringify(rows()));
  ok('…the plumber’s page now says unsubscribed', (await (await ask('GET', qP)).json()).data.unsubscribed === true);
  ok('…the bakery’s page doesn’t', (await (await ask('GET', qB)).json()).data.unsubscribed === false);
  await ask('POST', qP);
  ok('pressing it twice keeps one row', rows().length === 1);
  const one = await ask('POST', qB, '', false);
  ok('a mail app’s one click from the bakery’s email goes on the bakery’s list, and names it', one.status === 200 && rows().some((r) => r.scope === BAKERY) && /Corner Bakery/.test(await one.text()));
  const back = await (await ask('POST', qP, '&resume=1')).json();
  ok('Start emails again on the plumber’s page takes back only the plumber’s', back.data.unsubscribed === false && rows().length === 1 && rows()[0].scope === BAKERY, JSON.stringify(rows()));
  // a link from before the change names no business: it stops everyone's, as it always did
  const qOld = await linkFor(null);
  const gOld = await (await ask('GET', qOld)).json();
  ok('an old link still opens, and says it is for every business', gOld.data.valid === true && gOld.data.everyone === true && gOld.data.business === null);
  await ask('POST', qOld);
  ok('…and stops every business’s mail', rows().some((r) => r.scope === 'all' && r.reason === 'opt_out') && core.suppressionFor(rows(), PLUMBER)?.reason === 'opt_out');
  await ask('POST', qP, '&resume=1');
  // round eight, review L01 #10: it used to take back the unsubscribe from everyone, so every business could write again
  ok('Start emails again from a business’s page lets that business through an unsubscribe from everyone, and no other', rows().some((r) => r.scope === 'all' && r.reason === 'opt_out') && rows().some((r) => r.scope === PLUMBER && r.reason === 'opt_in') && core.suppressionFor(rows(), PLUMBER) === null && core.suppressionFor(rows(), 'platform')?.reason === 'opt_out' && rows().some((r) => r.scope === BAKERY), JSON.stringify(rows()));
  const forged = `?e=${encodeURIComponent(PAT)}&t=${await core.unsubscribeToken(PAT, PLUMBER)}&s=${BAKERY}`;
  ok('a plumber’s link changed to name the bakery is refused', (await ask('GET', forged)).status === 400 && (await ask('POST', forged)).status === 400);
  ok('a link naming everyone is refused (only a bounce or an old link does that)', (await ask('GET', `?e=${encodeURIComponent(PAT)}&t=${await core.unsubscribeToken(PAT, 'all')}&s=all`)).status === 400);
  // a bounce goes on everyone's list, whatever scope it was given, and replaces an unsubscribe there
  seed();
  await core.suppress(PAT, 'opt_out', 'unsubscribe_page');
  await core.suppress(PAT, 'bounce', 'resend_webhook', PLUMBER);
  ok('a bounce is saved for everyone, over an unsubscribe from everyone', rows().length === 1 && rows()[0].scope === 'all' && rows()[0].reason === 'bounce', JSON.stringify(rows()));
  ok('…and a bounced address can’t be started again from a page', (await ask('POST', qP, '&resume=1')).status === 409);
  // the store refuses: the page says so instead of claiming it worked
  seed();
  db.fail.add('suppressed_emails');
  const refused = await ask('POST', qP);
  db.fail.delete('suppressed_emails');
  ok('when the list can’t be saved, the page hears it didn’t go through', refused.status === 502);
  ok('the platform’s own name for its own mail', (await scopeName('platform')) === 'Example Studio' && (await scopeName('all')) === '');
}

// ═══ E · the checks that read the list ═══
{
  seed();
  db.tables.suppressed_emails.push({ email: PAT, reason: 'opt_out', scope: PLUMBER });
  const people = async () => [{ email: PAT, name: 'Pat' }, { email: 'sam@customer.example', name: 'Sam' }];
  const p = await resolveSendable(PLUMBER, 'contacts', { fetchRows: people });
  const b = await resolveSendable(BAKERY, 'contacts', { fetchRows: people });
  ok('the plumber’s update leaves Pat out', p.recipients.length === 1 && p.suppressed === 1 && p.recipients[0].email === 'sam@customer.example');
  ok('the bakery’s update reaches Pat', b.recipients.length === 2 && b.suppressed === 0);
  let asked = null;
  await resolveSendable(BAKERY, 'contacts', { fetchRows: people, isSuppressed: async (e, scope) => { asked = scope; return false; } });
  ok('an update asks with its own site', asked === BAKERY);
  ok('the plumber’s automatic reply skips Pat; the bakery’s doesn’t', (await autoReplyVerdict('enquiry', PLUMBER, PAT)) === 'unsubscribed' && (await autoReplyVerdict('enquiry', BAKERY, PAT)) !== 'unsubscribed');
}

// ═══ F · Send an update: a fresh draft goes to nobody until the studio picks ═══
{
  seed();
  db.tables.presence_broadcasts = [];
  const site = { id: PLUMBER, client_id: null }, who = { email: 'owner@pipepros.example', userId: 'u1' }, cors = {};
  const made = await (await handleBroadcastCreate(new Request('https://x/broadcasts', { method: 'POST', body: JSON.stringify({ subject: 'Hello', body: 'Hi there' }) }), site, who, cors)).json();
  ok('a draft made with no audience goes to nobody (it went to All contacts)', made.data && made.data.audience === '', JSON.stringify(made));
  ok('nobody reads as no one at all, not every enquiry', (await fetchAudienceRows(PLUMBER, '')).length === 0 && (await fetchAudienceRows(PLUMBER, 'nonsense')).length === 0);
  const got = await (await handleBroadcastGet(site, made.data.id, cors)).json();
  ok('its preview says nobody is picked yet and counts no one', got.data.audience_label === 'Nobody picked yet' && got.data.recipient_count === 0);
  const send = await handleBroadcastSend(new Request('https://x/send', { method: 'POST', body: '{}' }), site, who, made.data.id, cors);
  ok('Send is refused until someone is picked', send.status === 400 && (await send.json()).error === 'no_audience');
  const later = await handleBroadcastSend(new Request('https://x/send', { method: 'POST', body: JSON.stringify({ scheduled_at: '2099-01-01T10:00:00Z' }) }), site, who, made.data.id, cors);
  ok('…and so is Schedule', later.status === 400 && db.tables.presence_broadcasts[0].status === 'draft');
  await handleBroadcastUpdate(new Request('https://x/b', { method: 'PATCH', body: JSON.stringify({ audience: 'contacts' }) }), site, made.data.id, cors);
  ok('picking an audience saves it', db.tables.presence_broadcasts[0].audience === 'contacts');
  await handleBroadcastUpdate(new Request('https://x/b', { method: 'PATCH', body: JSON.stringify({ audience: '' }) }), site, made.data.id, cors);
  ok('and an empty pick goes back to nobody (a removed list)', db.tables.presence_broadcasts[0].audience === '');
  const picked = await (await handleBroadcastCreate(new Request('https://x/broadcasts', { method: 'POST', body: JSON.stringify({ subject: 'Hello', body: 'Hi', audience: 'customers' }) }), site, who, cors)).json();
  ok('a draft made with an audience keeps it', picked.data.audience === 'customers');
}

// ═══ G · the database change and the wiring ═══
{
  const read = (p) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
  const mig = read('supabase/migrations/0331_unsubscribe_per_business.sql'), pack = read('docs/presence/APPLY-0331-prod.sql');
  for (const [name, sql] of [['migration', mig], ['apply pack', pack]]) {
    ok(`${name}: a scope on every row, everyone by default`, /add column if not exists scope text not null default 'all'/.test(sql));
    ok(`${name}: the key is the address and the scope`, /primary key \(email, scope\)/.test(sql));
    ok(`${name}: a bounce or a spam report only ever sits on everyone’s list`, /suppressed_emails_hard_is_all\s+check \(coalesce\(reason, 'opt_out'\) = 'opt_out' or scope = 'all'\)/.test(sql));
    ok(`${name}: a scope is everyone, the platform or a site id`, /scope in \('all', 'platform'\) or scope ~ '\^\[0-9a-f\]\{8\}-/.test(sql));
    ok(`${name}: it writes its number down`, /select public\.presence_ledger_note\(331, 'unsubscribe_per_business'\);\s*$/.test(sql));
  }
}

// ═══ H · the studio’s own views read the studio’s own list ═══
{
  const { handleRecordEmailInfo } = await import(`${P}/routes/record_email.ts`);
  const { reachOf } = await import(`${P}/ops/monthly_report.ts`);
  const { handleMonthlyReports } = await import(`${P}/agency/monthly_reports.ts`);
  const STUDIO = '53200000-0000-4000-8000-0000000000aa', CLIENT_SITE = '53200000-0000-4000-8000-0000000000bb';
  const CONTACT = '53200000-0000-4000-8000-0000000000cc', CLIENT = '53200000-0000-4000-8000-0000000000dd', AGENCY = '53200000-0000-4000-8000-0000000000ee';
  const OWNER = 'owner@client.example';
  const world = (scope) => {
    seed();
    db.tables.presence_contacts = [{ id: CONTACT, site_id: STUDIO, name: 'Pat', email: PAT, deleted_at: null }];
    db.tables.clients = [{ id: CLIENT, name: 'Ivy Owner', email: OWNER, contact_email: null, contact_id: null }];
    db.tables.presence_sites = [{ id: CLIENT_SITE, client_id: CLIENT, status: 'published', last_published_at: '2026-11-01T00:00:00Z' }];
    db.tables.presence_service_links = [{ customer_site_id: CLIENT_SITE, agency_site_id: STUDIO, status: 'active', created_at: '2026-11-01T00:00:00Z' }];
    db.tables.presence_agency_clients = [{ agency_id: AGENCY, site_id: CLIENT_SITE, status: 'active' }];
    db.tables.presence_sales_templates = [];
    db.tables.suppressed_emails = [{ email: PAT, reason: 'opt_out', scope }, { email: OWNER, reason: 'opt_out', scope }];
  };
  const info = async () => (await (await handleRecordEmailInfo(new Request(`https://x/sales/email?contact_id=${CONTACT}`), { id: STUDIO }, {})).json()).data;
  world(BAKERY);
  ok('Write an email: unsubscribed from another business reads as nothing here', (await info()).unsubscribed === false);
  world(STUDIO);
  ok('Write an email: unsubscribed from this studio says so', (await info()).unsubscribed === true);
  const card = async () => (await (await handleMonthlyReports('/agency/monthly-reports', 'GET', { role: 'owner', agency_id: AGENCY }, {})).json()).data.rows[0];
  world(BAKERY);
  ok('the monthly report reaches a client who only left another business’s list', (await reachOf({ id: CLIENT_SITE, client_id: CLIENT })).blocked === null);
  ok('…and the studio’s card says nothing stops it', (await card()).blocked === null);
  world(STUDIO);
  ok('the monthly report is stopped for a client who left the studio’s own list', (await reachOf({ id: CLIENT_SITE, client_id: CLIENT })).blocked !== null);
  ok('…and the studio’s card says so', (await card()).blocked !== null);
}

const passed = results.filter(Boolean).length;
console.log(`\n════ EACH BUSINESS ITS OWN UNSUBSCRIBE LIST (builder item 532): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
