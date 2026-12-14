// ── Builder item 551: the limits that stop every client at once, in one place ──
//   deno run --allow-read --allow-env tests/presence/limits_551_test.mjs
// Whole-product check of Nov 29 2026: hosting credits, the email service's monthly allowance and
// the database's monthly calls each stop every client at once, and only hosting had a card on
// Health; and the studio's own plan stopped at 25 sites, set once by hand, with no warning.
// The pure rules first; then the readings as the real code keeps them (the email service's own
// count, the app's calls), Health's two cards, the daily watch, and the site limit on the Usage
// page, each driven through the real code against stubs. No outside call leaves.
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example', RESEND_KEY: 're_test_unused', OPS_ALERT_EMAIL: 'ops@platform.example' })) Deno.env.set(k, v);
for (const k of ['NETLIFY_AUTH_TOKEN', 'EMAIL_MONTH_ALLOWANCE', 'CALLS_MONTHLY_ALLOWANCE', 'DB_ALLOWANCE_GB', 'FILES_ALLOWANCE_GB', 'PEXELS_API_KEY']) Deno.env.delete(k);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const M = await import(`${P}/lib/usage_meters.ts`);
const R = await import(`${P}/lib/site_room.ts`);
const W = await import(`${P}/ops/limits_watch.ts`);
const { summarizeHealthCenter } = await import(`${P}/lib/health_center.ts`);
const NOW = '2026-11-20T12:00:00.000Z';
const GB = 1024 ** 3;

// ═══ the rules ═══
ok('levels: amber at 75%, red at 90%, as the hosting credits', M.meterLevel(74, 100) === 'ok' && M.meterLevel(75, 100) === 'watch' && M.meterLevel(89.9, 100) === 'watch' && M.meterLevel(90, 100) === 'act' && M.meterLevel(5, 0) === 'ok');
ok('the email service’s own count is read from its answer, the day’s only when it says it', JSON.stringify(M.emailQuotaFrom(new Headers({ 'x-resend-monthly-quota': '1234' }))) === '{"used":1234,"daily":null}'
  && JSON.stringify(M.emailQuotaFrom(new Headers({ 'x-resend-monthly-quota': '80', 'x-resend-daily-quota': '7' }))) === '{"used":80,"daily":7}' && M.emailQuotaFrom(new Headers({})) === null && M.emailQuotaFrom(new Headers({ 'x-resend-monthly-quota': 'lots' })) === null);
{
  const a = M.allowances();
  ok('the allowances: 50,000 emails, 2,000,000 calls, 8 GB and 100 GB, each changeable by a setting', a.emailMonth === 50_000 && a.callsMonth === 2_000_000 && a.dbBytes === 8 * GB && a.filesBytes === 100 * GB
    && M.allowances({ EMAIL_MONTH_ALLOWANCE: '100000', DB_ALLOWANCE_GB: '16', FILES_ALLOWANCE_GB: 'x' }).emailMonth === 100_000 && M.allowances({ DB_ALLOWANCE_GB: '16' }).dbBytes === 16 * GB && M.allowances({ FILES_ALLOWANCE_GB: 'x' }).filesBytes === 100 * GB);
  ok('sizes read plainly', M.sizeWords(8 * GB) === '8 GB' && M.sizeWords(100 * GB) === '100 GB' && M.sizeWords(234_974_355) === '224 MB' && M.sizeWords(1.5 * GB) === '1.5 GB');
  const none = M.emailMeter(null, a, NOW);
  ok('email not read yet: no level, and it says when it fills in', none.level === null && /after the next email/.test(none.words));
  const paid = M.emailMeter({ used: 38_000, daily: null, at: NOW }, a, NOW);
  ok('email on a paid plan: the count of the allowance and what stops at the limit', paid.level === 'watch' && paid.words.startsWith('38,000 of 50,000 emails this month, 76% used.') && /every email stops, sign-in codes and invoices included, unless pay-as-you-go is on/.test(paid.words), paid.words);
  ok('…red at 90%', M.emailMeter({ used: 45_500, daily: null, at: NOW }, a, NOW).level === 'act');
  const free = M.emailMeter({ used: 120, daily: 12, at: NOW }, a, NOW);
  ok('the free plan is seen from its day count, and is always worth a look', free.free && free.level === 'watch' && /free plan: 12 of 100 emails today and 120 of 3,000 this month/.test(free.words) && /move to a paid plan/.test(free.words), free.words);
  ok('…red near its day’s limit', M.emailMeter({ used: 120, daily: 95, at: NOW }, a, NOW).level === 'act');
  ok('an old reading says when it was taken', /As of Nov 15\./.test(M.emailMeter({ used: 10, daily: null, at: '2026-11-15T09:00:00Z' }, a, NOW).words));
  // the parent's call (Nov 30): one email card, the service's count first, builder item 533's own count by sender under it
  const by = { platform: 9000, studio: 2000, client: 30000 };
  ok('one card: the service’s count, with our own count by sender under it', M.emailMeter({ used: 41_500, daily: null, at: NOW }, a, NOW, by).words.startsWith('41,500 of 50,000 emails this month, 83% used. Sent by: the platform 9,000, your studio 2,000, client sites 30,000.'));
  const ours = M.emailMeter(null, a, NOW, by);
  ok('…the service’s count unread: our own total stands in, and says it is ours', ours.level === 'watch' && ours.words.startsWith('41,000 of 50,000 emails this month by our own count, 82% used: the email service’s own count couldn’t be read') && /Sent by: the platform 9,000/.test(ours.words), ours.words);
  ok('…the line reads plainly', M.sentByWords({ platform: 1, studio: 0, client: 1200 }) === 'Sent by: the platform 1, your studio 0, client sites 1,200.');
  const db = M.databaseMeter({ db_bytes: 234_974_355, files_bytes: 53_044_144, at: NOW }, { month: '2026-11', calls: 123_456, since: '2026-11-01T00:05:00Z' }, a, NOW);
  ok('the database: its size, the files’ size and the app’s calls, against the plan', db.level === 'ok' && db.words.startsWith('The database is 224 MB of 8 GB and the files 51 MB of 100 GB, and at least 123,456 of 2,000,000 app calls this month, a partial count') && /spend cap on/.test(db.words), db.words);
  ok('…a count that started mid-month says since when', /counted since Nov 18/.test(M.databaseMeter(null, { month: '2026-11', calls: 10, since: '2026-11-18T10:00:00Z' }, a, NOW).words));
  ok('…last month’s count isn’t this month’s', !/app calls/.test(M.databaseMeter({ db_bytes: 1, files_bytes: 1, at: NOW }, { month: '2026-10', calls: 10, since: '2026-10-01T00:00:00Z' }, a, NOW).words));
  ok('…the worst of the three decides the level', M.databaseMeter({ db_bytes: 7.3 * GB, files_bytes: 1, at: NOW }, null, a, NOW).level === 'act' && M.databaseMeter(null, { month: '2026-11', calls: 1_600_000, since: '2026-11-01T00:00:00Z' }, a, NOW).level === 'watch');
  ok('…and nothing read yet says so', M.databaseMeter(null, null, a, NOW).level === null);
  ok('the words carry no dashes or brackets', ![paid.words, free.words, db.words, none.words].some((x) => /[—–()]/.test(x)));
}
{
  const r19 = R.roomOf(Array(19).fill('active'), 25), r20 = R.roomOf([...Array(18).fill('active'), 'archived', 'archived', 'trashed'], 25), full = R.roomOf(Array(25).fill('active'), 25);
  ok('the plan warns from 80% in use: 20 of 25, archived ones counted, the Trash not', !r19.near && r20.near && r20.used === 20 && !r20.full && !full.near && full.full);
  ok('…in plain words, with how many are left', R.roomNearWords(r20) === 'You’ve used 20 of your 25 sites, so 5 are left. At 25, adding a site stops until one goes to the Trash or the limit is raised.' && R.roomNearWords(r19) === '' && R.roomNearWords(R.roomOf(Array(24).fill('active'), 25)).includes('so 1 is left'));
  ok('the limit the platform’s owner may set: 1 to 1,000', R.ROOM_LIMIT_MIN === 1 && R.ROOM_LIMIT_MAX === 1000);
}
ok('the watch says a level once a month, and a worse one again', W.limitsTellNow('watch', '2026-11', null) && !W.limitsTellNow('watch', '2026-11', { period: '2026-11', level: 'watch' }) && W.limitsTellNow('act', '2026-11', { period: '2026-11', level: 'watch' }) && W.limitsTellNow('watch', '2026-12', { period: '2026-11', level: 'act' }) && !W.limitsTellNow('ok', '2026-11', null) && !W.limitsTellNow(null, '2026-11', null));

// ═══ the readings, as the real code keeps them ═══
{
  let rpc = [];
  const resendHeaders = { 'x-resend-monthly-quota': '1234' };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'api.resend.com') return reply({ id: 'em1' }, 200, resendHeaders);
    if (u.pathname === '/rest/v1/rpc/presence_usage_note') { rpc.push(JSON.parse(init.body)); return rpc.length === 1 && w0.refuseFirst ? reply({ code: 'PGRST202' }, 404) : reply(null, 204); }
    return reply([]);
  };
  const w0 = { refuseFirst: false };
  const { postToResend } = await import(`${P}/commerce/account.ts`);
  await postToResend({ to: 'a@b.example', subject: 's', html: 'h' });
  M.noteCall();
  ok('off the real server (a test, a local run) nothing is counted or kept', M.pendingUsage().calls === 0 && M.pendingUsage().email === null && rpc.length === 0);
  // the real server: EdgeRuntime keeps work alive after the answer
  const kept = [];
  globalThis.EdgeRuntime = { waitUntil: (p) => kept.push(p) };
  await postToResend({ to: 'a@b.example', subject: 's', html: 'h' });
  ok('each email’s answer leaves the month’s count waiting to be written', JSON.stringify(M.pendingUsage().email) === '{"used":1234,"daily":null}');
  for (let i = 0; i < M.FLUSH_AT_CALLS - 1; i++) M.noteCall();
  ok('calls wait in the worker until there are enough to write', M.pendingUsage().calls === M.FLUSH_AT_CALLS - 1 && kept.length === 0 && rpc.length === 0);
  M.noteCall();
  await Promise.all(kept);
  ok('…then go in one call, with the newest email count, after the answer', rpc.length === 1 && rpc[0].p_calls === M.FLUSH_AT_CALLS && JSON.stringify(rpc[0].p_email) === '{"used":1234,"daily":null}' && M.pendingUsage().calls === 0, JSON.stringify(rpc));
  // before 0356 (no function yet), a call that doesn't land waits for the next try
  rpc = []; w0.refuseFirst = true; resendHeaders['x-resend-monthly-quota'] = '1300';
  await postToResend({ to: 'a@b.example', subject: 's', html: 'h' });
  M.noteCall(); M.noteCall();
  const first = await M.flushUsage();
  ok('a write the database refuses keeps the count for the next one', first === false && M.pendingUsage().calls === 2 && M.pendingUsage().email?.used === 1300);
  const second = await M.flushUsage();
  ok('…which carries it', second === true && rpc.length === 2 && rpc[1].p_calls === 2 && rpc[1].p_email.used === 1300 && M.pendingUsage().calls === 0);
  delete globalThis.EdgeRuntime;
}

// ═══ Health's two cards ═══
{
  const base = { nowIso: NOW, cronLastRunAt: NOW, secretsMissingRequired: [], domainsWatched: 0, domainsExpiringSoon: 0, billing: { active: 1, paused: 0, lapsed: 0 }, aiConfigured: false, aiOpsThisMonth: 0, emailConfigured: true, sitesLive: 1, failedPublishes: 0, failedRuns: 0, activeNotices: 0, backupsVerified: true };
  const area = (s, k) => s.areas.find((a) => a.key === k);
  ok('without readings the cards aren’t shown', !area(summarizeHealthCenter(base), 'email_use') && !area(summarizeHealthCenter(base), 'database_use'));
  const s = summarizeHealthCenter({ ...base, meters: { email: { used: 45_500, daily: null, at: NOW }, calls: { month: '2026-11', calls: 1000, since: '2026-11-01T00:00:00Z' }, db: { db_bytes: 200 * 1024 ** 2, files_bytes: 50 * 1024 ** 2, at: NOW } } });
  const e = area(s, 'email_use'), d = area(s, 'database_use');
  ok('Emails this month: red at 91%, says act now, links to the usage page', e && e.label === 'Emails this month' && e.state === 'attention' && e.urgent === true && s.urgent === true && e.link.href === 'https://resend.com/settings/usage' && /45,500 of 50,000 emails this month, 91% used/.test(e.detail), JSON.stringify(e));
  ok('Database use: green, with the three figures and its usage page', d && d.label === 'Database use' && d.state === 'ok' && !d.urgent && d.link.href.startsWith('https://supabase.com/dashboard/') && /200 MB of 8 GB/.test(d.detail) && /at least 1,000 of 2,000,000 app calls/.test(d.detail), JSON.stringify(d));
  ok('the two cards sit right after Hosting’s place, email first', s.areas.findIndex((a) => a.key === 'email_use') + 1 === s.areas.findIndex((a) => a.key === 'database_use'));
  const off = summarizeHealthCenter({ ...base, emailConfigured: false, meters: { email: null, calls: null, db: null } });
  ok('no email key: no email card; nothing read yet: grey, not green', !area(off, 'email_use') && area(off, 'database_use').state === 'unknown');
  const broke = summarizeHealthCenter({ ...base, meters: null });
  ok('the row couldn’t be read: both grey, and they say so', area(broke, 'email_use').state === 'unknown' && /couldn’t be loaded/.test(area(broke, 'database_use').detail));
}
{
  // the real Health read: one ops row, read once, beside the counts
  const seen = [];
  let opsRow = { id: 1, traffic_week: null, email_use: { used: 900, daily: null, at: NOW }, calls_month: { month: '2026-11', calls: 5000, since: '2026-11-01T00:00:00Z' }, db_use: { db_bytes: 1 * GB, files_bytes: 2 * GB, at: NOW } };
  let refuse = false;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)); const q = decodeURIComponent(u.pathname + u.search);
    seen.push(`${(init.method || 'GET').toUpperCase()} ${q}`);
    if (u.pathname === '/rest/v1/rpc/presence_health_counts') return reply({ active_sites: 1, live_sites: 1, failures_24h: 0, stuck_runs: 0, last_cycle: { status: 'done', started_at: NOW, finished_at: NOW } });
    if (u.pathname === '/rest/v1/presence_ops_state') return refuse ? reply({ code: '42703', message: 'column presence_ops_state.email_use does not exist' }, 400) : reply([opsRow]);
    return reply([]);
  };
  const restore = pinClock(NOW);
  try {
    const { computeHealthCenter } = await import(`${P}/routes/system.ts`);
    const hc = await quiet(() => computeHealthCenter());
    const opsReads = seen.filter((x) => x.includes('presence_ops_state'));
    ok('Health reads the ops row once for both cards', opsReads.length === 1 && /select=traffic_week,email_use,calls_month,db_use/.test(opsReads[0]), seen.join(' | '));
    ok('…and fills both from it', /900 of 50,000 emails/.test(hc.areas.find((a) => a.key === 'email_use').detail) && /1 GB of 8 GB and the files 2 GB of 100 GB/.test(hc.areas.find((a) => a.key === 'database_use').detail));
    refuse = true;
    const hc0 = await quiet(() => computeHealthCenter());
    ok('before 0356 the cards say they couldn’t be loaded, and Health still answers', hc0.areas.find((a) => a.key === 'email_use').state === 'unknown' && hc0.areas.find((a) => a.key === 'database_use').state === 'unknown');
  } finally { restore(); }
}

// ═══ the daily watch ═══
{
  let ops, sizes, sent, writes, refuse;
  const fresh = (row = {}, sz = { db_bytes: 7.3 * GB, files_bytes: GB }) => { ops = { id: 1, ...row }; sizes = sz; sent = []; writes = []; refuse = false; };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
    if (u.hostname === 'api.resend.com') { sent.push(JSON.parse(init.body)); return reply({ id: 'em' }); }
    if (u.pathname === '/rest/v1/rpc/presence_usage_sizes') return sizes ? reply(sizes) : reply({ message: 'boom' }, 500);
    if (u.pathname === '/rest/v1/presence_ops_state') {
      if (refuse) return reply({ code: '42703' }, 400);
      if (method === 'GET') return reply([ops]);
      const b = JSON.parse(init.body); writes.push(b); ops = { ...ops, ...b }; return reply(null, 201);
    }
    return reply([]);
  };
  const { sweepIssues } = await import(`${P}/routes/system.ts`);
  fresh({ email_use: { used: 1200, daily: null, at: NOW } });
  const r1 = await quiet(() => W.runLimitsWatch(NOW));
  ok('the watch reads the sizes and keeps them on the ops row', r1.sized === 1 && ops.db_use && ops.db_use.db_bytes === 7.3 * GB && ops.limits_checked_at === NOW, JSON.stringify(r1));
  ok('…the database at 91% emails the platform once, with its usage page and Health', sent.length === 1 && sent[0].to === 'ops@platform.example' && sent[0].subject === 'Act now: the database is near its plan’s limit' && /supabase\.com\/dashboard/.test(sent[0].html) && /admin-health\.html/.test(sent[0].html) && ops.limits_told?.database?.level === 'act' && ops.limits_told.database.period === '2026-11', JSON.stringify(sent.map((m) => m.subject)));
  ok('…its answer reads as a clean chore', sweepIssues({ limits_watch: r1 }).length === 0 && r1.database_level === 2 && r1.email_level === 0);
  sent = [];
  ok('the same day again: not due', JSON.stringify(await W.runLimitsWatch('2026-11-20T18:00:00.000Z')) === '{"skipped_not_due":true}' && sent.length === 0);
  await quiet(() => W.runLimitsWatch('2026-11-21T13:00:00.000Z'));
  ok('the next day, the same level: not said again', sent.length === 0 && ops.limits_checked_at === '2026-11-21T13:00:00.000Z');
  fresh({ email_use: { used: 120, daily: 12, at: NOW } }, { db_bytes: GB, files_bytes: GB });
  await quiet(() => W.runLimitsWatch(NOW));
  ok('the email service on its free plan is said once, plainly', sent.length === 1 && sent[0].subject === 'The email service is on its free plan: 100 emails a day' && ops.limits_told?.email?.level === 'watch');
  fresh({}, null);
  const r3 = await quiet(() => W.runLimitsWatch(NOW));
  ok('sizes that can’t be read leave yesterday’s, and nothing is said', r3.sized === 0 && !('db_use' in (writes[0] || {})) && sent.length === 0 && sweepIssues({ limits_watch: r3 }).length === 0, JSON.stringify(r3));
  fresh(); refuse = true;
  ok('before 0356 it does nothing', JSON.stringify(await W.runLimitsWatch(NOW)) === '{"skipped_unmigrated":true}' && sent.length === 0);
}

// ═══ the site limit on the Usage page ═══
{
  const AG = 'aaaaaaaa-0000-4000-8000-000000000001';
  const w = { list: [], set: null, before0356: false, patches: [], agencyWrite: true };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase(); const q = decodeURIComponent(u.search);
    if (u.pathname === '/rest/v1/presence_agency_clients') return reply(q.includes('status=eq.active') ? w.list.filter((l) => l.status === 'active').map((l) => ({ site_id: l.site_id })) : w.list);
    if (u.pathname === '/rest/v1/presence_agencies' && method === 'GET') return w.before0356 ? reply({ code: '42703' }, 400) : reply([{ client_limit_set: w.set }]);
    if (u.pathname === '/rest/v1/presence_agencies' && method === 'PATCH') {
      const b = JSON.parse(init.body);
      if (w.before0356 && 'client_limit_set' in b) return reply({ code: 'PGRST204', message: 'Could not find the client_limit_set column' }, 400);
      w.patches.push({ q, b }); return w.agencyWrite ? reply([{ id: AG }]) : reply([]);
    }
    return reply([]);
  };
  const { handleAgency } = await import(`${P}/agency/routes.ts`);
  const member = { agency_id: AG, member_id: 'm1', email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
  const STAFF = { kind: 'staff', userId: 'u1', email: 'owner@platform.example' }, OWNER = { kind: 'client', userId: 'u2', email: 'eric@studio.example' };
  const call = async (principal, method, route, body) => {
    const res = await quiet(() => handleAgency(new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } }), route.split('?')[0], method, member, principal, {}));
    return { status: res.status, body: await res.json() };
  };
  const site = (i, status = 'active') => ({ site_id: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`, status });
  w.list = [...Array.from({ length: 19 }, (_, i) => site(i)), site(19, 'archived'), site(20, 'trashed')];
  const restore = pinClock(NOW);
  try {
    const u = await call(STAFF, 'GET', '/agency/usage');
    ok('Usage: the sites on the plan, archived ones counted, with the 80% warning', u.status === 200 && u.body.room && u.body.room.used === 20 && u.body.room.limit === 25 && u.body.room.near === true && u.body.room.archived === 1 && /so 5 are left/.test(u.body.room.near_words), JSON.stringify(u.body.room));
    ok('…and the platform’s owner may change it', u.body.room_limit && u.body.room_limit.can_change === true && u.body.room_limit.min === 1 && u.body.room_limit.max === 1000);
    const o = await call(OWNER, 'GET', '/agency/usage');
    ok('…a studio’s own owner sees the count, not the change', o.status === 200 && o.body.room_limit.can_change === false && o.body.room.used === 20);
    ok('a studio’s owner can’t change it', (await call(OWNER, 'PUT', '/agency/site-limit', { limit: 40 })).status === 403 && w.patches.length === 0);
    const bad = await call(STAFF, 'PUT', '/agency/site-limit', { limit: 2.5 });
    ok('a number that isn’t whole, or out of range, is refused plainly', bad.status === 400 && bad.body.message === 'Give a whole number from 1 to 1000.' && (await call(STAFF, 'PUT', '/agency/site-limit', { limit: 1001 })).status === 400 && w.patches.length === 0);
    const low = await call(STAFF, 'PUT', '/agency/site-limit', { limit: 15 });
    ok('never below the sites in use', low.status === 409 && low.body.error === 'below_used' && /20 sites are in use, so the limit can’t go below 20/.test(low.body.message) && w.patches.length === 0);
    const up = await call(STAFF, 'PUT', '/agency/site-limit', { limit: 40 });
    const p = w.patches[0] || { b: {} };
    ok('the platform’s owner raises it: saved with who, from what and when', up.status === 200 && p.b.client_limit === 40 && JSON.stringify(p.b.client_limit_set) === JSON.stringify({ from: 25, to: 40, by: 'owner@platform.example', at: NOW }) && /id=eq\.aaaaaaaa-0000-4000-8000-000000000001/.test(p.q) && /status=eq\.active/.test(p.q), JSON.stringify(w.patches));
    ok('…and the answer has the new count: no longer near full', up.body.data.room.limit === 40 && up.body.data.room.near === false && up.body.data.room.near_words === '' && up.body.data.set.to === 40);
    w.patches = []; w.before0356 = true;
    const old = await call(STAFF, 'PUT', '/agency/site-limit', { limit: 30 });
    ok('before 0356 the number alone is saved', old.status === 200 && w.patches.length === 1 && JSON.stringify(w.patches[0].b) === '{"client_limit":30}');
    const u0 = await call(STAFF, 'GET', '/agency/usage');
    ok('…and Usage still answers, with no last change', u0.status === 200 && u0.body.room_limit.set === null && u0.body.room.used === 20);
    w.before0356 = false; w.agencyWrite = false; w.patches = [];
    ok('a studio that isn’t active saves nothing and says so', (await call(STAFF, 'PUT', '/agency/site-limit', { limit: 30 })).status === 502);
  } finally { restore(); }
}

const passed = results.filter((x) => x.p).length;
console.log(`\n════ LIMITS IN ONE PLACE (builder item 551): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
