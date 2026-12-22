// ── A launch's lines outside the site (builder item 525) ─────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/move_outside_525_test.mjs
// Nov 29 2026 whole-product check, going-live gaps 5, 9 and operations gap 13. The launch list
// never checked that the Google listing points at the new address, never carried over the old
// site's Google proof and analytics tags, never handed the new sitemap to Google and Bing, never
// looked at whether the client's mailboxes live at the old web host, and never said when the old
// host can be cancelled. Part A holds the rules, part B drives the move's route, the marks, the
// 30-day to-do and the forwarding email route on the in-memory database.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const db = installFakePostgrest({ unique: { presence_old_sites: [['site_id']] } });
const restoreClock = pinClock('2026-11-30T15:00:00Z');
const L = await import('../../supabase/functions/presence/lib/old_addresses.ts');
const O = await import('../../supabase/functions/presence/routes/old_addresses.ts');
const { oldHostTodo } = await import('../../supabase/functions/presence/lib/domain_notify.ts');
const { planEmailSetup, EMAIL_PROVIDERS } = await import('../../supabase/functions/presence/platform/email_providers.ts');
const { memberWriteNeeds } = await import('../../supabase/functions/presence/lib/site_roles.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };

// ═══ A. the five lines ═══
const base = {
  host: 'bakery.example', domain: null, switched: false, switchedAt: null, nowIso: '2026-11-30T15:00:00Z',
  listing: { connected: false, website: null },
  old: { read: false, google: [], bing: [], tags: [], platform: '' },
  codes: { google: '', bing: '', tag: '' }, marks: {}, mail: { has: false, provider: null, mx: [] }, recordsAt: '',
};
const lines = (x) => Object.fromEntries(L.outsideSteps({ ...base, ...x }).map((s) => [s.key, s]));
{
  const all = L.outsideSteps(base);
  ok('A1: five lines, in order, each marked as outside the site', all.map((s) => s.key).join() === 'listing,proof,sitemap,mail,cancel' && all.every((s) => s.group === 'outside'));
  const l1 = lines({}).listing, l2 = lines({ listing: { connected: true, website: '' } }).listing;
  const l3 = lines({ listing: { connected: true, website: 'https://bakery.wixsite.com/home' }, domain: 'bakery.example', switched: true }).listing;
  const l4 = lines({ listing: { connected: true, website: 'https://www.bakery.example/' }, domain: 'bakery.example', switched: true }).listing;
  ok('A2: the Google listing: connect it to see, add a website, change it, or it points here', /Connect the Google listing/.test(l1.words) && /has no website\. Add bakery\.example/.test(l2.words) && l3.state === 'todo' && l3.words === 'The Google listing points at bakery.wixsite.com. Change it to bakery.example in Google Business Profile.' && l4.state === 'done');
  const p0 = lines({}).proof, p1 = lines({ old: { read: true, google: [], bing: [], tags: [], platform: '' } }).proof;
  const p2 = lines({ old: { read: true, google: ['g-code'], bing: ['b-code'], tags: ['G-AB12CD34EF', 'GTM-K9X7Z2'], platform: '' } }).proof;
  const p3 = lines({ old: { read: true, google: ['g-code'], bing: [], tags: [], platform: '' }, codes: { google: 'g-code', bing: '', tag: '' } }).proof;
  ok('A3: the old site’s codes: wait for its page list to be read; none to carry; carried; or what to carry and why', p0.state === 'waiting' && p1.state === 'done' && /no proof code and no analytics tag/.test(p1.words) && p3.state === 'done' && p2.state === 'todo' && /proved itself to Google and Bing with a code\. Carry it over, so Search Console keeps its history\./.test(p2.words) && /analytics tag G-AB12CD34EF\. If the client wants it, add it in Settings/.test(p2.words));
  const s0 = lines({}).sitemap, s1 = lines({ switched: true, domain: 'bakery.example' }).sitemap, s2 = lines({ switched: true, domain: 'bakery.example', marks: { sitemap: '2026-12-01T10:00:00Z' } }).sitemap;
  ok('A4: the sitemap: after the switch, where to hand it over; done once marked', s0.state === 'waiting' && s1.state === 'todo' && /https:\/\/bakery\.example\/sitemap\.xml under Sitemaps/.test(s1.words) && /Bing Webmaster Tools/.test(s1.words) && s2.state === 'done' && /Dec 1/.test(s2.words));
  const m = (mail) => lines({ mail }).mail;
  ok('A5: the mailboxes: none, at a mail company, or at a server that may be the old host; unread says so', m({ has: false, provider: null, mx: [] }).state === 'done' && m({ has: true, provider: 'Google Workspace', mx: ['smtp.google.com'] }).state === 'done' && /Google Workspace, apart from the old web host/.test(m({ has: true, provider: 'Google Workspace', mx: ['smtp.google.com'] }).words) && m({ has: true, provider: null, mx: ['mail.bakery.example.'] }).state === 'todo' && /mail\.bakery\.example, which may be the old web host/.test(m({ has: true, provider: null, mx: ['mail.bakery.example'] }).words) && lines({ mail: null }).mail.state === 'todo');
  const sq = { read: true, google: [], bing: [], tags: [], platform: 'squarespace' };
  const c0 = lines({ old: sq, recordsAt: 'Squarespace' }).cancel;
  const c1 = lines({ old: sq, switched: true, domain: 'bakery.example', switchedAt: '2026-11-20T12:00:00Z' }).cancel;
  const c2 = lines({ old: sq, switched: true, domain: 'bakery.example', switchedAt: '2026-10-20T12:00:00Z', recordsAt: 'Squarespace' }).cancel;
  const c3 = lines({ old: sq, switched: true, domain: 'bakery.example', switchedAt: '2026-10-20T12:00:00Z', marks: { cancel: '2026-11-25T12:00:00Z' } }).cancel;
  ok('A6: the old plan: kept 30 days after the switch as the way back, then it can go; the domain is kept', c0.state === 'waiting' && c0.title === 'Cancel the old Squarespace plan' && c1.state === 'waiting' && /Keep it until Dec 20, 30 days after the switch/.test(c1.words) && c2.state === 'todo' && /^It can be cancelled now\. Keep the domain itself\./.test(c2.words) && c3.state === 'done');
  ok('A7: when the old company keeps the domain’s records too, it says to move them first', /records are kept at Squarespace too: move them before cancelling that plan/.test(c0.words) && /records are kept at Squarespace too/.test(c2.words) && !/records are kept/.test(c1.words));
  // builder item 633: Namecheap's Private Email, and other mail companies, are known by their servers
  ok('A5b: mail at Namecheap Private Email or another mail company is apart from the old host; an unknown server is not', m({ has: true, provider: null, mx: ['mx1.privateemail.com.', 'mx2.privateemail.com.'] }).state === 'done'
    && /Their email runs at Namecheap Private Email, apart from the old web host/.test(m({ has: true, provider: null, mx: ['mx1.privateemail.com'] }).words)
    && /Fastmail/.test(m({ has: true, provider: null, mx: ['in1-smtp.messagingengine.com'] }).words) && /iCloud Mail/.test(m({ has: true, provider: null, mx: ['mx01.mail.icloud.com'] }).words)
    && /Proton Mail/.test(m({ has: true, provider: null, mx: ['mail.protonmail.ch'] }).words) && /Rackspace Email/.test(m({ has: true, provider: null, mx: ['mx1.emailsrvr.com'] }).words)
    && m({ has: true, provider: null, mx: ['mx.oldhost-example.net'] }).state === 'todo' && L.mailCompany(['privateemail.com.evil.example']) === null);
  ok('A8: no long dashes or brackets in the words', L.outsideSteps({ ...base, switched: true, domain: 'bakery.example', switchedAt: '2026-10-20T12:00:00Z', old: { read: true, google: ['g'], bing: ['b'], tags: ['G-AB12CD34EF'], platform: 'wix' }, listing: { connected: true, website: 'https://x.example' }, mail: { has: true, provider: null, mx: ['mx.x.example'] } }).every((s) => !/[—()]/.test(s.title + s.words)));
}

// ═══ B. the routes, the to-do and the email route ═══
const SITE = 'aaaa1111-2222-4333-8444-555566667777', STUDIO = 'bbbb1111-2222-4333-8444-555566667777', PROJECT = 'cccc1111-2222-4333-8444-555566667777';
const cors = {};
const owner = { kind: 'client', userId: 'u1', email: 'owner@bakery.example', requestId: 't' };
const site = (x = {}) => ({ id: SITE, client_id: 'c1', edition: 'presence', status: 'live', netlify_site_id: 'nf1', custom_domain: null, last_published_at: '2026-11-29T09:00:00Z', ...x });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const req = (body) => new Request('https://fn.test/functions/v1/presence/move/mark', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const T = () => db.tables;
const seed = () => db.reset({
  presence_sites: [{ ...site(), domain_dns_host: 'Squarespace' }],
  presence_settings: [{ site_id: SITE, google_site_verification: '', bing_site_verification: '', ad_tags: null, pages: [], nav: [], industry_key: 'bakery' }],
  presence_monitor_connections: [{ site_id: SITE, url: 'https://bakery.example/', domain: 'bakery.example', status: 'pending' }],
  presence_old_sites: [{ site_id: SITE, host: 'bakery.example', read_at: '2026-11-29T10:00:00Z', pages: 12, facts: { google: ['old-proof-1'], bing: [], tags: ['G-OLD1234567'], platform: 'squarespace' } }],
  presence_old_pages: [], presence_redirects: [], presence_posts: [], presence_faqs: [], presence_visits: [], presence_change_events: [], presence_tasks: [],
  presence_connections: [{ site_id: SITE, provider_key: 'google_business_profile', status: 'connected' }],
  presence_connected_data: [{ site_id: SITE, provider_key: 'google_business_profile', data: { location: { website: 'https://bakery.wixsite.com/home' } } }],
  presence_service_links: [{ id: 'l1', agency_site_id: STUDIO, customer_site_id: SITE, project_id: PROJECT, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_projects: [{ id: PROJECT, site_id: STUDIO, name: 'Willow Bakery website', client_visible: true, deleted_at: null }],   // builder 954: a link is always to a real project, shown to its client
  presence_identity: [{ site_id: SITE, business_name: 'Willow Bakery' }],
  presence_dev_customizations: [],
});
{
  seed();
  const mv = await res(await O.handleMove(site(), cors));
  const by = Object.fromEntries((mv.body?.data?.steps || []).map((s) => [s.key, s]));
  ok('B1: the move’s card has its six steps, then the five outside the site', mv.status === 200 && (mv.body?.data?.steps || []).length === 11 && (mv.body?.data?.steps || []).slice(6).every((s) => s.group === 'outside') && mv.body?.data?.total === 11, JSON.stringify((mv.body?.data?.steps || []).map((s) => s.key)));
  ok('B2: the listing line reads the listing’s own website link', by.listing?.state === 'todo' && /points at bakery\.wixsite\.com/.test(by.listing?.words || ''));
  ok('B3: the codes line reads what the old home page carried and what this site carries', by.proof?.state === 'todo' && /proved itself to Google/.test(by.proof?.words || '') && /G-OLD1234567/.test(by.proof?.words || '') && JSON.stringify(mv.body?.data?.facts?.google) === '["old-proof-1"]');
  T().presence_settings[0].google_site_verification = 'old-proof-1';
  const mv2 = await res(await O.handleMove(site(), cors));
  ok('B4: once the code is carried over, the line says only what’s left (the tag, the client’s call)', /Carry it over/.test(mv2.body.data.steps.find((s) => s.key === 'proof').words) === false && /G-OLD1234567/.test(mv2.body.data.steps.find((s) => s.key === 'proof').words));
  const sw = site({ custom_domain: 'bakery.example' });
  T().presence_change_events.push({ id: 'e1', site_id: SITE, entity_type: 'domain', action: 'create', summary: 'Attached domain bakery.example', created_at: '2026-10-25T12:00:00Z' });
  const marked = await res(await O.handleMoveMark(req({ key: 'sitemap', done: true }), sw, owner, cors));
  const mv3 = await res(await O.handleMove(sw, cors));
  const by3 = Object.fromEntries(mv3.body.data.steps.map((s) => [s.key, s]));
  ok('B5: Mark as handed over keeps the mark, and the sitemap line is done', marked.status === 200 && marked.body?.data?.done === true && by3.sitemap.state === 'done');
  ok('B6: more than 30 days after the switch, the old Squarespace plan can be cancelled, its records moved first', by3.cancel.state === 'todo' && /Squarespace too/.test(by3.cancel.words));
  const bad = await res(await O.handleMoveMark(req({ key: 'publish', done: true }), sw, owner, cors));
  const undo = await res(await O.handleMoveMark(req({ key: 'sitemap', done: false }), sw, owner, cors));
  ok('B7: only the two steps nothing here can see can be marked; a mark can be taken off', bad.status === 400 && undo.status === 200 && (await res(await O.handleMove(sw, cors))).body.data.steps.find((s) => s.key === 'sitemap').state === 'todo');
  ok('B8: marking is an everyday edit for a member', memberWriteNeeds('/move/mark', 'POST') === 'edit');
  // the 30-day to-do when the domain goes live
  const made = await oldHostTodo(SITE, 'bakery.example', '2026-11-30T15:00:00Z');
  const task = T().presence_tasks[0];
  ok('B9: the day it goes live, a to-do for 30 days later on the studio’s project: cancel the old plan, keep the domain', made === true && task?.site_id === STUDIO && task?.project_id === PROJECT && task?.due_date === '2026-12-30' && task?.title === 'Cancel Willow Bakery’s old website plan at Squarespace' && /Keep the domain itself/.test(task?.detail || '') && task?.client_visible === false, JSON.stringify(task));
  ok('B10: only once', (await oldHostTodo(SITE, 'bakery.example', '2026-12-02T15:00:00Z')) === false && T().presence_tasks.length === 1);
  T().presence_old_sites = []; T().presence_monitor_connections = []; T().presence_tasks = [];
  ok('B11: a site with no old website on file gets none', (await oldHostTodo(SITE, 'bakery.example', '2026-11-30T15:00:00Z')) === false && T().presence_tasks.length === 0);
  // the third email route
  const plan = planEmailSetup('bakery.example', 'improvmx');
  ok('B12: forwarding: sign up first, then its two MX records and the SPF record, and no signing key to add', !!EMAIL_PROVIDERS.improvmx && /^Sign up free at ImprovMX/.test(plan.steps[0].what) && plan.steps[1].records.map((r) => r.value).join() === 'mx1.improvmx.com,mx2.improvmx.com' && plan.steps[2].records.some((r) => r.value === 'v=spf1 include:spf.improvmx.com ~all') && !plan.steps.some((s) => /DKIM/.test(s.what)) && /forwarded to an address the business already has/.test(plan.title));
  ok('B13: the other email routes are as they were (Gmail still adds its signing key step)', planEmailSetup('bakery.example', 'google_workspace').steps.some((s) => /DKIM/.test(s.what)) && !/Sign up/.test(planEmailSetup('bakery.example', 'google_workspace').steps[0].what));
}

restoreClock();
console.log(`\n════ OUTSIDE THE SITE (item 525): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
