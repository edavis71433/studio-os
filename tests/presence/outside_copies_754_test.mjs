// ── The daily outside copy and the nightly full test run, watched (builder item 754) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/outside_copies_754_test.mjs
// Health said "The database is backed up every day" whatever had happened, and nobody was told when a day's outside
// copy was missed or the nightly test run was red. The hourly job asks GitHub's public list of runs now. A copy over
// 48 hours old is one row in Needs you and one email, and the next good copy clears it. A red nightly run, and
// GitHub not answering, show on the Health page only. None of it turns /system/health or /status red.
// GitHub, the mail and the database are stand-ins; the job, Health and Home are the real code.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const SECRET = 'test-scheduler-secret-754';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SERVICE_ROLE_KEY: 'test', SUPABASE_ANON_KEY: 'test', SCHEDULER_SECRET: SECRET, RESEND_KEY: 'test-resend-key', OPS_ALERT_EMAIL: 'ops@studio.test', BACKUPS_VERIFIED: 'yes' })) Deno.env.set(k, v);
for (const k of ['NETLIFY_AUTH_TOKEN', 'PEXELS_API_KEY', 'AGENCY_SITE_ID']) Deno.env.delete(k);
let NOW = Date.parse('2026-12-21T18:00:00Z'); let restore = pinClock(new Date(NOW).toISOString());
const setNow = (iso) => { restore(); NOW = Date.parse(iso); restore = pinClock(iso); };
const iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600_000).toISOString();
const db = installFakePostgrest({}); const inner = globalThis.fetch;
const js = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const gh = { copy: null, nightly: null, refuse: null, calls: [] }, mails = []; let mailDown = false, counts = null;
const run = (h, conclusion = 'success', x = {}) => ({ id: Math.round(h * 100), status: 'completed', conclusion, event: 'schedule', head_branch: 'main', created_at: iso(h), run_started_at: iso(h), updated_at: iso(h - 0.05), ...x });
const byHand = (h, conclusion = 'success') => run(h, conclusion, { event: 'workflow_dispatch' });
const listed = (runs) => ({ total_count: runs.length, workflow_runs: runs });
// GitHub answers with the runs the address asks for: that branch's, that event's, and as many as per_page says
const answer = (url, list) => { const q = new URL(url).searchParams; return listed(list.workflow_runs.filter((r) => [['branch', r.head_branch], ['event', r.event]].every(([k, v]) => !q.has(k) || q.get(k) === v)).slice(0, Number(q.get('per_page') || 30))); };
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url);
  if (url.includes('api.github.com')) { gh.calls.push({ url, method: i.method || 'GET', headers: new Headers(i.headers || {}) }); const a = /database-copy/.test(url) ? gh.copy : gh.nightly; return a === null || gh.refuse?.test(url) ? js({ message: 'API rate limit exceeded' }, 403) : js(answer(url, a)); }
  if (url.includes('api.resend.com')) { if (mailDown) return js({ message: 'down' }, 500); const b = JSON.parse(String(i.body || '{}')); mails.push({ to: [].concat(b.to).join(), subject: b.subject, html: b.html }); return js({ id: 'm' }); }
  if (url.includes('/rpc/presence_health_counts')) return counts ? js(counts) : js({ message: 'not found' }, 404);
  return inner(u, i); };
const C = await import('../../supabase/functions/presence/ops/outside_copies.ts');
const O = await import('../../supabase/functions/presence/ops/outside_reads.ts');
const SYS = await import('../../supabase/functions/presence/routes/system.ts');
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const reset = (outside = null) => { mails.length = gh.calls.length = 0; mailDown = false; gh.refuse = null; db.reset({ presence_ops_state: [{ id: 1, last_digest_at: null, outside_reads: outside, traffic_week: null, email_use: null, calls_month: null, db_use: null, own_domain: null }], suppressed_emails: [], presence_email_months: [], email_outbox: [] }); };
const kept = () => db.tables.presence_ops_state[0].outside_reads?.github || {};
const hourly = () => quiet(() => C.runGithubWatch(new Date(NOW).toISOString()));
const later = (h) => setNow(new Date(NOW + h * 3600_000).toISOString());
const copyCalls = () => gh.calls.filter((c) => /database-copy/.test(c.url)), copyReads = () => copyCalls().length;

// ═══ what GitHub's answer says ═══
ok('only finished runs count, newest first; one still going, or skipped, is no copy', JSON.stringify(C.finishedRuns(listed([run(1, null, { status: 'in_progress' }), run(3, 'skipped'), run(30, 'failure'), run(9)])).map((r) => r.ok)) === '[true,false]');
ok('a refusal, an empty list and anything else are no answer', C.finishedRuns({ message: 'rate limit' }) === null && C.finishedRuns(listed([])) === null && C.finishedRuns(null) === null && C.finishedRuns('x') === null);
ok('main’s own runs count, scheduled or started by hand, and no others', JSON.stringify(C.finishedRuns(listed([run(1, 'success', { head_branch: 'try-it' }), run(2, 'success', { event: 'pull_request' }), run(3, 'success', { event: 'push' }), byHand(4, 'failure'), run(5), run(6, 'success', { head_branch: null }), run(7, 'success', { event: undefined })]))) === JSON.stringify([{ at: iso(4), ok: false }, { at: iso(5), ok: true }]));
ok('…a list that holds none of them is no answer', C.finishedRuns(listed([run(1, 'success', { event: 'pull_request' }), run(2, 'success', { head_branch: 'try-it' })])) === null);

// ═══ the hourly job ═══
reset({ at: iso(2), host: { plan: 'pro' }, stock: null }); gh.copy = listed([run(9), run(33)]); gh.nightly = listed([run(7)]);
let r = await hourly();
ok('two reads, with no key, and nothing but reads', gh.calls.length === 2 && gh.calls.every((c) => c.method === 'GET' && !c.headers.has('authorization')) && gh.calls.some((c) => c.url.endsWith('/actions/workflows/database-copy.yml/runs?branch=main&event=schedule&per_page=5')) && gh.calls.some((c) => c.url.endsWith('/actions/workflows/e2e.yml/runs?branch=main&event=schedule&per_page=5')), JSON.stringify(gh.calls.map((c) => c.url)));
ok('a copy nine hours old: kept, no alarm, no email, and the host’s own answer is still beside it', kept().copy_at === iso(9) && kept().alarm === null && !mails.length && db.tables.presence_ops_state[0].outside_reads.host.plan === 'pro' && r.github_read === 2, JSON.stringify([r, kept()]));
r = await hourly(); ok('asked again within the hour: no call goes out', r.skipped_github_not_due === true && gh.calls.length === 2);
later(1); await hourly(); ok('…an hour later it asks again', gh.calls.length === 4);
later(37); gh.copy = listed([run(47), run(71)]); await hourly();
ok('47 hours: GitHub runs late (35.4 hours between two good copies so far), so this is no alarm yet', !mails.length && kept().alarm === null && C.githubHealth(kept(), new Date(NOW).toISOString()).copy.state === 'ok', JSON.stringify(kept()));
later(2); gh.copy = listed([run(49), run(73)]); r = await hourly();
ok('49 hours since the newest good copy: one email to the platform, naming the day', mails.length === 1 && mails[0].to === 'ops@studio.test' && /^No outside copy of the database since Dec 21, 1:00 AM Pacific$/.test(mails[0].subject) && r.github_told === 1, JSON.stringify([mails[0]?.subject, r]));
later(1); r = await hourly(); ok('still late an hour later: not emailed again', mails.length === 1 && !!kept().alarm);
later(1); gh.copy = gh.nightly = null; r = await hourly();
ok('GitHub refuses: the alarm stays, nothing is emailed, and the job calls it no failure', mails.length === 1 && !!kept().alarm && r.github_refused === 2 && SYS.sweepIssues({ outside_reads: r }).length === 0, JSON.stringify(r));
later(5); ok('…and after hours of refusals the row still stands: only a good copy clears it', C.lateCopyRow(kept())?.what === 'no outside copy of its database since Dec 21, 1:00 AM Pacific', JSON.stringify(C.lateCopyRow(kept())));
gh.copy = listed([run(0.5), run(45)]); gh.nightly = listed([run(7)]); await hourly();
ok('a good copy lands: the alarm goes off by itself, with no email', kept().alarm === null && C.lateCopyRow(kept()) === null && mails.length === 1);
later(50); gh.copy = listed([run(50.5), run(95)]); await hourly(); ok('the copies stop again: that is a new alarm, and one more email', mails.length === 2 && kept().alarm !== null);
reset(); mailDown = true; gh.copy = listed([run(50)]); await hourly(); const missed = kept().emailed; mailDown = false; later(1); gh.copy = listed([run(51)]); await hourly();
ok('an email that didn’t go is tried again the next hour, once', missed === false && mails.length === 1 && kept().emailed === true, JSON.stringify([missed, mails.length]));
reset(); gh.copy = listed([30, 54, 78, 102, 126].map((h) => run(h, 'failure'))); await hourly();
ok('every run listed failed, over days: late, though no good copy is known', !!kept().alarm && mails.length === 1 && /has worked lately/.test(mails[0].subject));
reset(); gh.copy = listed([run(50)]); gh.nightly = listed([run(7, 'failure')]); db.fail.add('presence_ops_state'); await hourly(); db.fail.delete('presence_ops_state');
ok('the ops row can’t be read: nothing is asked or emailed', !gh.calls.length && !mails.length);
reset(); gh.copy = listed([run(9)]); gh.nightly = listed([run(7, 'failure')]); await hourly();
ok('a red nightly run: no email and no row, Health only', !mails.length && C.lateCopyRow(kept()) === null && kept().nightly.ok === false);

// ═══ main's own runs, and the ones started by hand ═══
{ const beside = (h) => Array.from({ length: 12 }, (_, i) => run(h + i / 100, 'success', i % 2 ? { head_branch: 'try-it' } : { event: 'pull_request' })), state = () => C.githubHealth(kept(), new Date(NOW).toISOString());
  reset(); gh.copy = listed([...beside(1), run(50), run(74)]); gh.nightly = listed([...beside(1), run(7, 'failure')]); await hourly();
  ok('main’s own newest copy is 50 hours old: late, whatever else is in the list, and the nightly run is main’s own too', kept().copy_at === iso(50) && !!kept().alarm && mails.length === 1 && state().copy.state === 'attention' && kept().nightly.ok === false && state().nightly.state === 'attention', JSON.stringify(kept()));
  reset(); gh.copy = listed([...beside(1), run(9), run(33)]); gh.nightly = listed([...beside(1), run(7)]); await hourly();
  ok('…nine hours old: up to date, found under a dozen others, from one read', kept().copy_at === iso(9) && !kept().alarm && state().copy.state === 'ok' && state().nightly.state === 'ok' && copyReads() === 1, JSON.stringify([kept(), copyReads()]));
  reset(); gh.copy = listed([byHand(5), run(50), run(74)]); let r = await hourly();
  ok('the scheduled copies are late, and one was started by hand since: a second read finds it, so no alarm', kept().copy_at === iso(5) && kept().alarm === null && !mails.length && state().copy.state === 'ok' && copyReads() === 2 && r.github_read === 2 && !r.github_refused, JSON.stringify([r, kept(), copyReads()]));
  ok('…both reads are main’s own runs, with no key', copyCalls().every((c) => new URL(c.url).searchParams.get('branch') === 'main' && !c.headers.has('authorization')) && copyCalls()[1]?.url.endsWith('/database-copy.yml/runs?branch=main&event=workflow_dispatch&per_page=5'), JSON.stringify(gh.calls.map((c) => c.url)));
  const at = kept().copy_at; gh.calls.length = 0; later(1); await hourly(); ok('…and the hour after, one read is enough again', copyReads() === 1 && kept().copy_at === at && !kept().alarm);
  reset(); gh.copy = listed([byHand(5), run(50)]); gh.refuse = /database-copy.*workflow_dispatch/; r = await hourly();
  ok('…that second read refused: it can’t tell, so no alarm and no email', kept().alarm === null && !mails.length && kept().copy_read_at === null && state().copy.state === 'unknown' && copyReads() === 2 && r.github_refused === 1 && r.github_read === 1, JSON.stringify([r, kept()]));
  gh.refuse = null; later(1); await hourly(); ok('…and the next hour it can', state().copy.state === 'ok' && !kept().alarm && !mails.length);
  reset(); gh.copy = listed([byHand(60), run(50)]); await hourly(); ok('…one by hand that is late as well: the alarm, naming the newer of the two', kept().copy_at === iso(50) && mails.length === 1);
  reset(); gh.copy = listed([byHand(3), run(6, 'failure'), run(30, 'failure')]); await hourly();
  ok('the last scheduled copies failed, and one started by hand since worked: up to date', kept().copy_at === iso(3) && state().copy.state === 'ok' && !mails.length, JSON.stringify(state().copy));
  reset(); gh.copy = null; r = await hourly(); ok('the first read refused: the second isn’t asked', copyReads() === 1 && r.github_refused === 1); }

// ═══ its neighbours keep it ═══
{ Deno.env.set('PEXELS_API_KEY', 'test'); const real = O.outsideDeps.readNow; O.outsideDeps.readNow = async (at) => ({ at, host: null, stock: null });
  reset({ at: iso(30), host: null, stock: null, github: { tried_at: iso(1), copy_read_at: iso(1), copy_at: iso(50), alarm: iso(50), emailed: true } });
  await O.outsideForCheck(new Date(NOW).toISOString(), { outside_reads: db.tables.presence_ops_state[0].outside_reads }); const a = kept().emailed;
  await O.runOutsideReads(new Date(NOW + 30 * 3600_000).toISOString()); const b = kept().emailed;
  ok('the 5-minute check and the daily read write their own answers and leave the alarm’s memory alone', a === true && b === true, JSON.stringify([a, b]));
  O.outsideDeps.readNow = real; Deno.env.delete('PEXELS_API_KEY'); }

// ═══ the job's one step: the day's answers and GitHub's, from one read of the row ═══
{ Deno.env.set('PEXELS_API_KEY', 'test'); const real = O.outsideDeps.readNow; O.outsideDeps.readNow = async (at) => ({ at, host: { plan: 'new' }, stock: null });
  reset({ at: iso(30), host: { plan: 'old' }, stock: null, github: { tried_at: iso(2), copy_read_at: iso(2), copy_at: iso(50), alarm: iso(50), emailed: true } }); gh.copy = listed([run(50)]); gh.nightly = listed([run(7)]);
  const seen = globalThis.fetch; let reads = 0; globalThis.fetch = (u, i = {}) => { if (String(u).includes('presence_ops_state?id=eq.1&select=') && (i.method || 'GET') === 'GET') reads++; return seen(u, i); };
  const did = await quiet(() => C.runOutsideChore(new Date(NOW).toISOString())); globalThis.fetch = seen;
  const row = db.tables.presence_ops_state[0].outside_reads;
  ok('both are kept after one read, the old alarm is remembered, and nobody is emailed twice', reads === 1 && row.host.plan === 'new' && row.github.emailed === true && row.github.copy_read_at === iso(0) && !mails.length && did.read === 1 && did.github_read === 2, JSON.stringify([reads, did, row, mails.length]));
  O.outsideDeps.readNow = real; Deno.env.delete('PEXELS_API_KEY'); }

// ═══ what Health says ═══
const words = (g) => C.githubHealth(C.keptGithub({ github: g }), new Date(NOW).toISOString());
const good = { tried_at: iso(0), copy_read_at: iso(0), copy_at: iso(9), nightly_read_at: iso(0), nightly: { at: iso(7), ok: true } };
{ const w = words(good); ok('up to date: both are fine, and each says when', w.copy.state === 'ok' && /is from Dec \d+, .* Pacific\.$/.test(w.copy.words) && w.nightly.state === 'ok' && /passed\.$/.test(w.nightly.words), JSON.stringify(w)); }
{ const w = words({ ...good, copy_read_at: iso(4), nightly_read_at: iso(4) }); ok('no good read for over three hours: it can’t tell, and never says all is well', w.copy.state === 'unknown' && w.nightly.state === 'unknown' && /^Can’t tell/.test(w.copy.words) && /^Can’t tell/.test(w.nightly.words) && /newest one known is from/.test(w.copy.words), JSON.stringify(w)); }
{ const w = words({}); ok('never answered: it can’t tell', w.copy.state === 'unknown' && w.nightly.state === 'unknown' && /hasn’t answered yet/.test(w.copy.words)); }
{ const w = words({ ...good, copy_at: iso(50), nightly: { at: iso(7), ok: false } }); ok('late and red: both need a look, in plain words', w.copy.state === 'attention' && /, 2 days ago\. One is due every day\.$/.test(w.copy.words) && w.nightly.state === 'attention' && /failed\.$/.test(w.nightly.words), JSON.stringify(w)); }
{ const w = words({ ...good, nightly: { at: iso(60), ok: true } }); ok('a nightly run that passed, two days ago and none since: not fine', w.nightly.state === 'attention' && /last finished on/.test(w.nightly.words)); }

// ═══ the real routes stay green ═══
const BASE = { active_sites: 1, ent_paused: 0, ent_lapsed: 0, last_cycle: { status: 'done', started_at: iso(0.1), finished_at: iso(0.05), site_id: null }, failures_24h: 0, last_failure: null, stuck_runs: 0, live_sites: 1, domains_watched: 0, domains_soon: 0, notices: 0, failed_publishes: 0, ai_ops: 0, paid_publishes_30d: 0, crashes_1h: 0, crashes_24h: 0, ledger_newest: 306, ledger_rows: 40, outbox_waiting: 0, outbox_failed_7d: 0, outbox_waiting_1h: 0, outbox_failed_24h: 0, crash_routes_24h: {}, crash_repeats_24h: 0 };
const get = async (route) => { const x = await quiet(() => SYS.handleSystem(new Request(`https://db.test/functions/v1/presence${route}`, { headers: { 'x-system-secret': SECRET } }), route, 'GET', {})); return (await x.json().catch(() => null))?.data; };
reset({ github: { ...good, copy_at: iso(90), alarm: iso(90), emailed: true, nightly: { at: iso(7), ok: false } } }); counts = BASE;
{ const h = await get('/system/health'), s = await (await SYS.handleStatus(new Request('https://db.test/status'), {})).json(), a = (h?.health_center?.areas || h?.areas || []).filter((x) => /^(backups|nightly)$/.test(x.key));
  ok('a late copy and a red nightly run leave /system/health ok: the watchdog has nothing to email', h?.ok === true, JSON.stringify(h)?.slice(0, 300));
  ok('…and /status, which the release reads, as it was', JSON.stringify(s) === JSON.stringify((reset({ github: good }), await (await SYS.handleStatus(new Request('https://db.test/status'), {})).json())), JSON.stringify(s).slice(0, 300));
  reset({ github: { ...good, copy_at: iso(90), nightly: { at: iso(7), ok: false } } }); const hc = await quiet(() => SYS.computeHealthCenter(BASE)), k = (x) => hc.areas.find((y) => y.key === x);
  ok('…while the Health page says both need a look, each with a way to the runs', k('backups').state === 'attention' && /90 hours|3 days ago/.test(k('backups').detail) && /database-copy\.yml/.test(k('backups').link?.href || '') && k('nightly').state === 'attention' && /e2e\.yml/.test(k('nightly').link?.href || ''), JSON.stringify([k('backups'), k('nightly'), a.length]));
  ok('…and no longer claims a daily backup it hasn’t checked', !/is backed up every day/.test(JSON.stringify(hc))); }

// ═══ Home and the bell ═══
{ const row = NY.buildNeedsYou({ nowIso: new Date(NOW).toISOString(), links: [], clientNames: {}, namesByClient: {}, sites: [], lateCopy: { gap: 'g1', what: 'no outside copy of its database since Dec 19, 1:00 AM Pacific' } });
  ok('one row, opening Health', row.length === 1 && row[0].key === 'account:copy:g1' && row[0].href === '/admin-health.html' && row[0].name === 'Studio OS', JSON.stringify(row));
  const member = { agency_id: 'a0000000-0000-4000-8000-000000000008', member_id: 'm1', email: 'x@studio.test', role: 'owner', home_site_id: null };
  const home = async (kind) => { reset({ github: { ...good, copy_at: iso(90), alarm: iso(90), emailed: true } }); A.forgetKeptNeeds?.(); const x = await quiet(() => A.handleAgency(new Request('https://db.test/functions/v1/presence/agency/needs-you?fresh=1', { headers: { 'x-dds-user-jwt': 'jwt' } }), '/agency/needs-you', 'GET', member, { kind, userId: `b0000000-0000-4000-8000-00000000000${kind === 'staff' ? 1 : 2}`, email: 'x@studio.test', jwt: 'jwt', requestId: 't' }, {})); return JSON.stringify(await x.json()); };
  ok('the platform’s own staff see it on Home, and so on the bell', /no outside copy of its database since/.test(await home('staff')));
  ok('…and a studio’s owner doesn’t: the backups are the platform’s', !/outside copy/.test(await home('client'))); }
restore();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
