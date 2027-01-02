// ── A real message with two web addresses in it arrives, and what goes to Spam is a line on Home (builder item 1442) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/spam_week_1442_test.mjs
// "https://www." was counted as two addresses, so somebody who gave their own website and one they like was filed as
// spam: thanked, nobody emailed, and gone after 30 days. On a form with no message box all the answers counted
// together, so a website, an Instagram and a Facebook address in three boxes were spam too. The real form door, Home,
// the Inbox's Spam list and its marks run on the fake database. Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const restore = pinClock('2026-12-21T17:00:00.000Z');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' | ' + String(note).slice(0, 500) : ''}`); };
const quiet = async (fn) => { const k = ['log', 'warn', 'error'].map((m) => [m, console[m]]); for (const [m] of k) console[m] = () => {}; try { return await fn(); } finally { for (const [m, f] of k) console[m] = f; } };

const ME = 'aaaaaaaa-0000-4000-8000-000000000001', AGENCY = 'cccccccc-0000-4000-8000-000000000001', SITE = '11111111-1111-4111-8111-111111111111';
const OWN = 'c0000000-0000-4000-8000-000000000000', CC = 'c0000000-0000-4000-8000-000000000001', CS = '5ee00000-0000-4000-8000-000000000001', OLD = '2026-06-01T00:00:00.000Z';
Deno.env.set('APPROVAL_SECRET', 'test-approval-secret'); Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('APP_URL', 'https://app.example');
const db = installFakePostgrest({ parts: true, users: { 'jwt-owner': { id: ME, email: 'owner@studio.test' }, 'jwt-cust': { id: CC, email: 'owner1@client.test' } } });
const fake = globalThis.fetch, emails = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};
const { wordsLookLikeSpam } = await import('../../supabase/functions/presence/lib/form_check.ts');
const CM = await import('../../supabase/functions/presence/routes/commercial.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');
const W = await import('../../supabase/functions/presence/routes/workspace.ts');
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

const FORM = { type: 'form', id: 'start', title: 'Start a project', kind: 'contact', fields: [
  { key: 'your_name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email', required: true },
  { key: 'site', label: 'Your website', type: 'text' }, { key: 'insta', label: 'Instagram', type: 'text' }, { key: 'face', label: 'Facebook', type: 'text' } ] };
const world = (subs = []) => ({
  presence_agencies: [{ id: AGENCY, name: 'Bright Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE }],
  presence_agency_members: [{ id: 'm1', agency_id: AGENCY, email: 'owner@studio.test', user_id: ME, role: 'owner', status: 'active', created_at: OLD }],
  presence_agency_clients: [{ site_id: CS, agency_id: AGENCY, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: OLD, portal_only: false }],
  presence_sites: [{ id: SITE, client_id: OWN, status: 'live', edition: 'presence' }, { id: CS, client_id: CC, status: 'live', edition: 'presence', custom_domain: 'shop.example', netlify_site_id: 'nf-1', last_published_at: OLD, last_change_at: OLD }],
  clients: [{ id: OWN, name: 'Bright Studio', email: 'owner@studio.test' }, { id: CC, name: 'Harbor Lane Bakery', email: 'owner1@client.test' }],
  presence_service_links: [{ agency_site_id: SITE, customer_site_id: CS, customer_client_id: CC, project_id: null, status: 'active', created_at: OLD }],
  presence_settings: [{ site_id: SITE, blocks: [], pages: [] }, { site_id: CS, blocks: [FORM, { ...FORM, id: 'review', title: 'Look at my site', fields: [{ key: 'site_name', label: 'Website name', type: 'text' }, { key: 'email', label: 'Email', type: 'email', required: true }] }], pages: [] }],
  presence_identity: [{ site_id: CS, business_name: 'Harbor Lane Bakery', email: 'hello@shop.example' }],
  ...Object.fromEntries(['contacts', 'presence_contacts', 'presence_deals', 'presence_invoices', 'presence_projects', 'presence_project_events', 'presence_approvals', 'presence_deal_tasks', 'presence_tasks', 'presence_support_requests', 'presence_support_messages', 'presence_site_members', 'presence_thread_reads', 'presence_activity_reads', 'presence_plan_notices', 'presence_moments', 'presence_publishes', 'presence_infra_plans', 'presence_connection_writes', 'presence_media', 'presence_section_comments', 'presence_item_shares', 'presence_entitlements', 'presence_needs_snoozes', 'presence_connections', 'presence_scheduled_publishes', 'presence_locations', 'presence_appointments', 'presence_estimates', 'presence_recurring_invoices', 'presence_reserved', 'presence_sales_templates'].map((t) => [t, []])),
  presence_form_submissions: subs,
});
const subs = () => db.tables.presence_form_submissions || [];
const settle = async (n) => { for (let i = 0; i < 300 && emails.length < n; i++) await new Promise((r) => setTimeout(r, 10)); await new Promise((r) => setTimeout(r, 100)); };
const post = async (fields) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v); return quiet(() => CM.handleFormSubmit(new Request(`https://db.test/functions/v1/presence/forms/${CS}/submit`, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), CS, visitorCors())); };
const WORDS = 'Our site is https://www.pinebooks.example and we like https://www.othershop.example. Can you help?';

// ── the words, by themselves ──
ok('two addresses with www. in them are two, not four', wordsLookLikeSpam('Ana Pine', WORDS) === null);
ok('…and a website, an Instagram and a Facebook address in three boxes of one form are a person', wordsLookLikeSpam('Ana Pine', ['https://www.pinebooks.example', 'https://www.instagram.com/pinebooks', 'https://www.facebook.com/pinebooks']) === null);
ok('“Awww.” is a word, not an address', wordsLookLikeSpam('Ana', 'Awww. Awww. Awww. So cute, how much is it?') === null);
// what was held back before still is: three addresses however they are written, a link in the name, and a robot that fills every box with one
const HELD = [
  ['Ana', 'a https://a.example b http://b.example c www.c.example'],
  ['Ana', 'https://www.a.example https://www.b.example https://www.c.example'],
  ['Ana', 'https://a.example,https://b.example,https://c.example'],
  ['Ana', '<a href="http://x.example">http://x.example</a> http://x.example'],
  ['Ana', '[url=http://pills.example]pills[/url] [url=http://pills.example]pills[/url] [url=http://pills.example]pills[/url]'],
  ['Ana', ['hello', 'www.a.example www.b.example www.c.example']],
  ['Ana', Array.from({ length: 6 }, (_, i) => `see http://s${i}.example`)],
];
ok('the old samples still go to Spam', HELD.every(([n, m]) => wordsLookLikeSpam(n, m) === 'many_links'), JSON.stringify(HELD.map(([n, m]) => wordsLookLikeSpam(n, m))));
ok('…and a link in the name box does too', wordsLookLikeSpam('Cheap pills https://www.pills.example', 'hi') === 'link_in_name' && wordsLookLikeSpam('see www.x.example', '') === 'link_in_name');

// ── the real form door ──
{
  db.reset(world()); emails.length = 0;
  const r = await post({ form_kind: 'contact', source_page: '/contact/', name: 'Ana Pine', contact: 'ana@pinebooks.example', message: WORDS, _hp: '' });
  await settle(1);
  ok('the message from the list arrives, and the business is emailed', r.status === 200 && subs().length === 1 && subs()[0].spam === false && emails.length >= 1, JSON.stringify(subs()[0]?.fields));
  db.reset(world()); emails.length = 0;
  await post({ form_id: 'start', your_name: 'Ana Pine', email: 'ana@pinebooks.example', site: 'https://www.pinebooks.example', insta: 'https://www.instagram.com/pinebooks', face: 'https://www.facebook.com/pinebooks', _hp: '' });
  await settle(1);
  ok('so does a form with no message box that holds their website, Instagram and Facebook', subs().length === 1 && subs()[0].spam === false && emails.length >= 1, JSON.stringify(subs()));
  db.reset(world()); emails.length = 0;
  await post({ form_id: 'review', site_name: 'https://www.pinebooks.example', email: 'ana@pinebooks.example', _hp: '' });
  await settle(1);
  ok('so does a form whose only text box is their website’s name: that box isn’t theirs', subs().length === 1 && subs()[0].spam === false, JSON.stringify(subs()[0]?.fields));
  db.reset(world()); emails.length = 0;
  await post({ form_id: 'start', your_name: 'Ana https://pills.example', email: 'x@pills.example', site: 'https://pills.example', insta: '', face: '', _hp: '' });
  await post({ form_kind: 'contact', source_page: '/contact/', name: 'Bo', contact: 'x@pills.example', message: 'https://a.example https://b.example https://c.example', _hp: '' });
  await new Promise((r) => setTimeout(r, 150));
  ok('a robot’s two are held back as before, and nobody is emailed', subs().length === 2 && subs().every((s) => s.spam === true) && emails.length === 0, JSON.stringify(subs().map((s) => [s.spam, s.fields])));
}

// ── the line on Home ──
const S = (n, site_id, created_at, reason, extra = {}) => ({ id: `f0000000-0000-4000-8000-00000000000${n}`, site_id, form_kind: 'contact', name: 'Ana Pine', email: `ana${n}@pinebooks.example`, phone: '', message: 'Hello', source_page: '/contact/', status: 'new', spam: true, created_at, fields: { __spam: { reason } }, ...extra });
const member = { agency_id: AGENCY, member_id: 'm1', email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: SITE };
const principal = { kind: 'client', userId: ME, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const agency = (path) => quiet(async () => { A.forgetKeptNeeds?.(); const r = await A.handleAgency(new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'GET', headers: { 'x-dds-user-jwt': 'jwt-owner' } }), path.split('?')[0], 'GET', member, principal, {}); return (await r.json().catch(() => null))?.data || {}; });
const home = async () => { const d = await agency('/agency/needs-you?fresh=1&today=2026-12-21&tzo=480'); return [...(d.rows || []), ...(d.rest || [])].filter((r) => r.kind === 'spam'); };
const mark = (id, body, site = CS) => quiet(() => CM.handleFormStatus(new Request('https://x/forms/inbox/' + id, { method: 'POST', body: JSON.stringify(body) }), { id: site }, id, {}));
{
  db.reset(world([S(1, CS, '2026-12-20T10:00:00.123456+00:00', 'many_links'), S(2, CS, '2026-12-19T10:00:00.123456+00:00', 'no_check'),
    S(3, CS, '2026-12-20T09:00:00+00:00', 'owner'), S(4, CS, '2026-12-20T09:00:00+00:00', 'marked_before'), S(5, CS, '2026-12-01T09:00:00+00:00', 'many_links'),
    S(6, SITE, '2026-12-20T09:00:00+00:00', 'many_links'), S(7, CS, '2026-12-20T09:00:00+00:00', 'x', { spam: false, fields: {} })]));
  const rows = await home(), theirs = rows.find((r) => r.site_id === CS), mine = rows.find((r) => !r.site_id);
  ok('Home says what the checks held back this week, a website each: not what the owner marked, nor an older one', rows.length === 2 && theirs?.what === '2 messages went to Spam this week' && mine?.what === '1 message went to Spam this week', JSON.stringify(rows));
  ok('…with the customer’s name, and a way to have a look at that website’s Spam', theirs?.name === 'Harbor Lane Bakery' && theirs.verb === 'Have a look' && theirs.href === `/inbox.html?client=${CS}#enquiries?show=spam` && mine?.name === 'Your website' && mine.href === '/inbox.html#enquiries?show=spam', JSON.stringify(rows));
  ok('Done marks them looked at, and the line goes; they stay in Spam', (await mark(theirs.clear.ids[0], { spam_seen: true })).status === 200 && (await home()).length === 1 && subs().filter((s) => s.site_id === CS && s.spam).length === 5 && subs().find((s) => s.site_id === SITE).status === 'new', JSON.stringify(subs().map((s) => [s.id.slice(-1), s.status, s.spam])));
  subs().push(S(8, CS, '2026-12-21T12:00:00+00:00', 'too_fast'));
  ok('a new one brings the line back, for itself alone', (await home()).find((r) => r.site_id === CS)?.what === '1 message went to Spam this week');
  ok('another website’s message can’t be marked from here', (await mark(S(6).id, { spam_seen: true })).status === 404 && subs().find((s) => s.site_id === SITE).status === 'new');
  const back = subs().find((s) => s.id === S(1).id);
  await mark(back.id, { spam: false });
  ok('Not spam brings one that was looked at back as a new enquiry', back.spam === false && back.status === 'new' && !back.fields.__spam, JSON.stringify(back));
}
{
  // the website's own owner has no studio Home: the line is on theirs, and a quiet one (news, no count)
  db.reset(world([S(1, CS, '2026-12-20T10:00:00+00:00', 'many_links')]));
  const f = await quiet(() => W.buildPortalFeed('jwt-cust', db.tables.presence_sites.find((s) => s.id === CS), { ...principal, userId: CC, email: 'owner1@client.test', jwt: 'jwt-cust' })), n = (f.notices || []).find((x) => x.kind === 'spam_week');
  ok('the website’s own Home and bell say it too, as news', n?.headline === '1 message went to Spam this week. Have a look.' && n.tier === 'update' && n.href === '/inbox.html#enquiries?show=spam' && /press Not spam/.test(n.body), JSON.stringify(f.notices));
  ok('the studio’s own Inbox and bell leave it to Home’s row', W.STUDIO_WEBSITE_NOTICE_KINDS.has('spam_week'));
}
restore();
const passed = results.filter(Boolean).length;
console.log(`\n════ SPAM THIS WEEK (1442): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
