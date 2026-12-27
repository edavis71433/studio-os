// ── The daily outside copy and the nightly full test run, watched (builder item 754) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/outside_copies_754_test.mjs
// Health said "The database is backed up every day" whatever had happened, and nobody was told when a day's outside
// copy was missed or the nightly test run was red. The hourly job asks GitHub's public list of runs now. A copy over
// 48 hours old is one row in Needs you and one email, and the next good copy clears it. A red nightly run, and
// GitHub not answering, show on the Health page only. None of it turns /system/health or /status red.
// Builder item 952: a copy is loaded into a scratch database and checked every week. Health says when one last
// passed and warns after ten days without a pass. Builder item 1024: so it does when the first tries never pass, and a
// try somebody stopped is told as that, not as a failure.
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
const gh = { copy: null, nightly: null, proof: { total_count: 0, workflow_runs: [] }, refuse: null, calls: [] }, mails = []; let mailDown = false, counts = null;
const run = (h, conclusion = 'success', x = {}) => ({ id: Math.round(h * 100), status: 'completed', conclusion, event: 'schedule', head_branch: 'main', created_at: iso(h), run_started_at: iso(h), updated_at: iso(h - 0.05), ...x });
const byHand = (h, conclusion = 'success') => run(h, conclusion, { event: 'workflow_dispatch' });
const listed = (runs) => ({ total_count: runs.length, workflow_runs: runs });
// GitHub answers with the runs the address asks for: that branch's, that event's, and as many as per_page says
const answer = (url, list) => { const q = new URL(url).searchParams; return listed(list.workflow_runs.filter((r) => [['branch', r.head_branch], ['event', r.event]].every(([k, v]) => !q.has(k) || q.get(k) === v)).slice(0, Number(q.get('per_page') || 30))); };
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url);
  if (url.includes('api.github.com')) { gh.calls.push({ url, method: i.method || 'GET', headers: new Headers(i.headers || {}) }); const a = /database-copy/.test(url) ? gh.copy : /restore-rehearsal/.test(url) ? gh.proof : gh.nightly; return a === null || gh.refuse?.test(url) ? js({ message: 'API rate limit exceeded' }, 403) : js(answer(url, a)); }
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
ok('four reads, with no key, and nothing but reads: before the first rehearsal has passed, one started by hand is asked for too', gh.calls.length === 4 && gh.calls.every((c) => c.method === 'GET' && !c.headers.has('authorization')) && gh.calls.some((c) => c.url.endsWith('/actions/workflows/database-copy.yml/runs?branch=main&event=schedule&per_page=5')) && gh.calls.some((c) => c.url.endsWith('/actions/workflows/e2e.yml/runs?branch=main&event=schedule&per_page=5')) && ['schedule', 'workflow_dispatch'].every((e) => gh.calls.some((c) => c.url.endsWith(`/actions/workflows/restore-rehearsal.yml/runs?branch=main&event=${e}&per_page=5`))), JSON.stringify(gh.calls.map((c) => c.url)));
ok('a copy nine hours old: kept, no alarm, no email, and the host’s own answer is still beside it', kept().copy_at === iso(9) && kept().alarm === null && !mails.length && db.tables.presence_ops_state[0].outside_reads.host.plan === 'pro' && r.github_read === 3, JSON.stringify([r, kept()]));
r = await hourly(); ok('asked again within the hour: no call goes out', r.skipped_github_not_due === true && gh.calls.length === 4);
later(1); await hourly(); ok('…an hour later it asks again', gh.calls.length === 8);
later(37); gh.copy = listed([run(47), run(71)]); await hourly();
ok('47 hours: GitHub runs late (35.4 hours between two good copies so far), so this is no alarm yet', !mails.length && kept().alarm === null && C.githubHealth(kept(), new Date(NOW).toISOString()).copy.state === 'ok', JSON.stringify(kept()));
later(2); gh.copy = listed([run(49), run(73)]); r = await hourly();
ok('49 hours since the newest good copy: one email to the platform, naming the day', mails.length === 1 && mails[0].to === 'ops@studio.test' && /^No outside copy of the database since Dec 21, 1:00 AM Pacific$/.test(mails[0].subject) && r.github_told === 1, JSON.stringify([mails[0]?.subject, r]));
later(1); r = await hourly(); ok('still late an hour later: not emailed again', mails.length === 1 && !!kept().alarm);
const noneYet = gh.proof; later(1); gh.copy = gh.nightly = gh.proof = null; r = await hourly();
ok('GitHub refuses: the alarm stays, nothing is emailed, and the job calls it no failure', mails.length === 1 && !!kept().alarm && r.github_refused === 3 && r.github_read === 0 && SYS.sweepIssues({ outside_reads: r }).length === 0, JSON.stringify(r));
later(5); ok('…and after hours of refusals the row still stands: only a good copy clears it', C.lateCopyRow(kept())?.what === 'no outside copy of its database since Dec 21, 1:00 AM Pacific', JSON.stringify(C.lateCopyRow(kept())));
gh.copy = listed([run(0.5), run(45)]); gh.nightly = listed([run(7)]); gh.proof = noneYet; await hourly();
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
  ok('the scheduled copies are late, and one was started by hand since: a second read finds it, so no alarm', kept().copy_at === iso(5) && kept().alarm === null && !mails.length && state().copy.state === 'ok' && copyReads() === 2 && r.github_read === 3 && !r.github_refused, JSON.stringify([r, kept(), copyReads()]));
  ok('…both reads are main’s own runs, with no key', copyCalls().every((c) => new URL(c.url).searchParams.get('branch') === 'main' && !c.headers.has('authorization')) && copyCalls()[1]?.url.endsWith('/database-copy.yml/runs?branch=main&event=workflow_dispatch&per_page=5'), JSON.stringify(gh.calls.map((c) => c.url)));
  const at = kept().copy_at; gh.calls.length = 0; later(1); await hourly(); ok('…and the hour after, one read is enough again', copyReads() === 1 && kept().copy_at === at && !kept().alarm);
  reset(); gh.copy = listed([byHand(5), run(50)]); gh.refuse = /database-copy.*workflow_dispatch/; r = await hourly();
  ok('…that second read refused: it can’t tell, so no alarm and no email', kept().alarm === null && !mails.length && kept().copy_read_at === null && state().copy.state === 'unknown' && copyReads() === 2 && r.github_refused === 1 && r.github_read === 2, JSON.stringify([r, kept()]));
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
  ok('both are kept after one read, the old alarm is remembered, and nobody is emailed twice', reads === 1 && row.host.plan === 'new' && row.github.emailed === true && row.github.copy_read_at === iso(0) && !mails.length && did.read === 1 && did.github_read === 3, JSON.stringify([reads, did, row, mails.length]));
  O.outsideDeps.readNow = real; Deno.env.delete('PEXELS_API_KEY'); }

// ═══ what Health says ═══
const words = (g) => C.githubHealth(C.keptGithub({ github: g }), new Date(NOW).toISOString());
const good = { tried_at: iso(0), copy_read_at: iso(0), copy_at: iso(9), nightly_read_at: iso(0), nightly: { at: iso(7), ok: true } };
{ const w = words(good); ok('up to date: both are fine, and each says when', w.copy.state === 'ok' && /is from Dec \d+, .* Pacific\.$/.test(w.copy.words) && w.nightly.state === 'ok' && /passed\.$/.test(w.nightly.words), JSON.stringify(w)); }
{ const w = words({ ...good, copy_read_at: iso(4), nightly_read_at: iso(4) }); ok('no good read for over three hours: it can’t tell, and never says all is well', w.copy.state === 'unknown' && w.nightly.state === 'unknown' && /^Can’t tell/.test(w.copy.words) && /^Can’t tell/.test(w.nightly.words) && /newest one known is from/.test(w.copy.words), JSON.stringify(w)); }
{ const w = words({}); ok('never answered: it can’t tell', w.copy.state === 'unknown' && w.nightly.state === 'unknown' && /hasn’t answered yet/.test(w.copy.words)); }
{ const w = words({ ...good, copy_at: iso(50), nightly: { at: iso(7), ok: false } }); ok('late and red: both need a look, in plain words', w.copy.state === 'attention' && /, 2 days ago\. One is due every day\.$/.test(w.copy.words) && w.nightly.state === 'attention' && /failed\.$/.test(w.nightly.words), JSON.stringify(w)); }
{ const w = words({ ...good, nightly: { at: iso(60), ok: true } }); ok('a nightly run that passed, two days ago and none since: not fine', w.nightly.state === 'attention' && /last finished on/.test(w.nightly.words)); }

// ═══ builder item 952: when a copy was last loaded and checked ═══
{ const began = new Date(NOW).toISOString(), at = (h) => C.githubHealth(kept(), new Date(NOW + h * 3600_000).toISOString()).proof, weekly = async (list) => { gh.proof = list === null ? null : listed(list); gh.copy = listed([run(9)]); gh.nightly = listed([run(7)]); await hourly(); };
  reset(); await weekly([]); let p = at(0);
  ok('952: before the first pass it says none has been checked yet, and that is no alarm', p.state === 'none' && p.words === 'No copy has been loaded into a database and checked yet.' && kept().proved_at === null && !mails.length, JSON.stringify([p, kept()]));
  later(1); await weekly([run(2, 'failure')]); p = at(0);
  ok('…a first try that failed is said plainly, and is still not a pass', p.state === 'none' && /^No copy has been loaded into a database and checked yet: the last try, on .* Pacific, failed\.$/.test(p.words) && !mails.length && C.lateCopyRow(kept()) === null, JSON.stringify(p));
  later(1); await weekly([run(0.5), run(3, 'failure')]); p = at(0); const passed = kept().proved_at;
  ok('…the first pass: it says when, beside the copies\' own line', p.state === 'ok' && passed === iso(0.5) && /^A copy was last loaded into a database and checked on Dec \d+, .* Pacific\.$/.test(p.words), JSON.stringify([p, kept()]));
  later(1); await weekly([run(0.2, null, { status: 'in_progress' }), run(1.5)]); ok('…one still going says nothing yet', at(0).state === 'ok' && kept().proof.ok === true);
  later(168); await weekly([run(1, 'failure'), run(169.5)]); p = at(0);
  ok('…a try that failed since: the last pass still stands, and the failed try is named', p.state === 'ok' && kept().proved_at === passed && / Pacific\. The last try, on .* Pacific, failed\.$/.test(p.words), JSON.stringify(p));
  later(60); await weekly([1, 25, 49, 73, 97].map((h) => run(h, 'failure'))); p = at(0);
  ok('…five failed tries later the last pass is off GitHub\'s list, and still remembered: under ten days, no warning', kept().proved_at === passed && p.state === 'ok', JSON.stringify(p));
  later(12); await weekly([run(1, 'failure')]); p = at(0);
  ok('…ten days without a pass: it warns, says since when, and emails nobody', p.state === 'attention' && /^No copy has been loaded into a database and checked since Dec \d+, .* Pacific, 10 days ago\. One is due every week\. The last try, on .* failed\.$/.test(p.words) && !mails.length && C.lateCopyRow(kept()) === null, JSON.stringify(p));
  later(1); await weekly([]); ok('…a list that turns up empty (the job renamed) takes nothing back', kept().proved_at === passed && at(0).state === 'attention');
  later(1); await weekly(null); ok('…a refused read changes nothing for a few hours', at(0).state === 'attention' && at(1).state === 'attention');
  p = at(4); ok('…and after that it can\'t tell, naming the last one known: never "all is well", never the alarm', p.state === 'unknown' && /^Can’t tell when a copy was last loaded into a database and checked: GitHub hasn’t answered since .* Pacific\. The last one known was on .* Pacific\.$/.test(p.words), JSON.stringify(p));
  later(5); await weekly([run(0.3)]); ok('…the next pass clears it by itself', at(0).state === 'ok' && kept().proved_at === iso(0.3));
  ok('…never answered at all: it can\'t tell', words({}).proof.state === 'unknown' && /hasn’t answered yet\.$/.test(words({}).proof.words));
  // main's own rehearsals, scheduled or started by hand
  const proofReads = () => gh.calls.filter((c) => /restore-rehearsal/.test(c.url)).length, others = [run(1, 'success', { head_branch: 'try-it' }), run(2, 'success', { event: 'pull_request' })];
  reset(); await weekly(others); p = at(0); ok('…a list that holds none of main\'s own: none has passed yet', p.state === 'none' && kept().proved_at === null, JSON.stringify(p));
  reset(); await weekly([...others, byHand(5)]); p = at(0); ok('…the first pass was started by hand: it counts, after a second read', p.state === 'ok' && kept().proved_at === iso(5) && proofReads() === 2, JSON.stringify([p, proofReads()]));
  const first = kept().proved_at; gh.calls.length = 0; later(1); await hourly(); ok('…and the hour after, one read is enough', at(0).state === 'ok' && kept().proved_at === first && proofReads() === 1);
  reset(); await weekly([byHand(3), run(20, 'failure'), run(170)]); p = at(0);
  ok('…the scheduled one failed and one by hand has passed since: its day, and no failed try', p.state === 'ok' && kept().proved_at === iso(3) && !/failed/.test(p.words) && proofReads() === 2, JSON.stringify(p));
  reset(); await weekly([run(20), run(170)]); ok('…a scheduled one that passed this week: one read', at(0).state === 'ok' && proofReads() === 1);
  // builder item 1024: a try somebody stopped, or that ran out of its time (GitHub calls both "cancelled"), is neither a pass nor a failure
  reset(); await weekly([run(2, 'cancelled')]); p = at(0);
  ok('1024: a first try that was stopped is not called failed, and is no pass', p.state === 'none' && /^No copy has been loaded into a database and checked yet: the last try, on .* Pacific, was stopped before it finished\.$/.test(p.words), JSON.stringify(p));
  reset(); await weekly([run(2, 'cancelled'), run(170)]); p = at(0);
  ok('…after a pass: that pass stands, and the try that was stopped is said, not as failed', p.state === 'ok' && kept().proved_at === iso(170) && / Pacific\. The last try, on .* Pacific, was stopped before it finished\.$/.test(p.words) && !/failed/.test(p.words) && proofReads() === 2, JSON.stringify([p, proofReads()]));
  later(1); await weekly(null); ok('…and it is still said so from what was kept, when GitHub refuses the next read', / was stopped before it finished\.$/.test(at(0).words), at(0).words);
  reset(); await weekly([run(2, 'cancelled'), run(170, 'failure')]); p = at(0);
  ok('…one that failed and then one that was stopped: the last try is the one it names', p.state === 'none' && /, was stopped before it finished\.$/.test(p.words) && !/failed/.test(p.words), JSON.stringify(p));
  reset(); await weekly([run(2, 'timed_out')]); ok('…one GitHub says timed out is a failed one', / failed\.$/.test(at(0).words), at(0).words);
  // first tries that never pass: ten days without a pass is late before the first one too
  reset(); await weekly([run(2, 'failure')]); later(7 * 24); await weekly([run(1, 'failure'), run(170, 'failure')]); p = at(0);
  ok('1024: the first two weekly tries failed, seven days apart: said plainly, and no warning yet', p.state === 'none' && / failed\.$/.test(p.words), JSON.stringify(p));
  later(4 * 24); await weekly([run(97, 'failure'), run(266, 'failure')]); p = at(0);
  ok('…ten days from the first try with none passed: it warns, emails nobody', p.state === 'attention' && /^No copy has been loaded into a database and checked yet: the last try, on .* Pacific, failed\. One is due every week\.$/.test(p.words) && !mails.length && C.lateCopyRow(kept()) === null, JSON.stringify(p));
  await weekly([]); later(1); await weekly([1, 169, 337, 505, 673].map((h) => run(h, 'cancelled'))); p = at(0);
  ok('…weeks of tries that were each stopped warn too', p.state === 'attention' && /, was stopped before it finished\. One is due every week\.$/.test(p.words), JSON.stringify(p));
  later(1); await weekly([run(0.5)]); p = at(0); ok('…and the first pass clears it by itself', p.state === 'ok' && kept().proved_at === iso(0.5) && !/due/.test(p.words), JSON.stringify(p));
  reset(); await weekly([run(1, 'failure'), run(260, 'failure')]); ok('…tries already failing for ten days when it first looks: it warns at once', at(0).state === 'attention', JSON.stringify(at(0)));
  reset(); await weekly([]); later(9 * 24); await weekly([]); const nine = at(0); later(2 * 24); await weekly([]); p = at(0);
  ok('…and with no try at all, which is a schedule that isn\'t starting: calm for ten days from the first look, then the same', nine.state === 'none' && p.state === 'attention' && p.words === 'No copy has been loaded into a database and checked yet. One is due every week.', JSON.stringify([nine, p]));
  gh.proof = noneYet; setNow(began); }

// ═══ the real routes stay green ═══
const BASE = { active_sites: 1, ent_paused: 0, ent_lapsed: 0, last_cycle: { status: 'done', started_at: iso(0.1), finished_at: iso(0.05), site_id: null }, failures_24h: 0, last_failure: null, stuck_runs: 0, live_sites: 1, domains_watched: 0, domains_soon: 0, notices: 0, failed_publishes: 0, ai_ops: 0, paid_publishes_30d: 0, crashes_1h: 0, crashes_24h: 0, ledger_newest: 306, ledger_rows: 40, outbox_waiting: 0, outbox_failed_7d: 0, outbox_waiting_1h: 0, outbox_failed_24h: 0, crash_routes_24h: {}, crash_repeats_24h: 0 };
const get = async (route) => { const x = await quiet(() => SYS.handleSystem(new Request(`https://db.test/functions/v1/presence${route}`, { headers: { 'x-system-secret': SECRET } }), route, 'GET', {})); return (await x.json().catch(() => null))?.data; };
reset({ github: { ...good, copy_at: iso(90), alarm: iso(90), emailed: true, nightly: { at: iso(7), ok: false } } }); counts = BASE;
{ const h = await get('/system/health'), s = await (await SYS.handleStatus(new Request('https://db.test/status'), {})).json(), a = (h?.health_center?.areas || h?.areas || []).filter((x) => /^(backups|nightly)$/.test(x.key));
  ok('a late copy and a red nightly run leave /system/health ok: the watchdog has nothing to email', h?.ok === true, JSON.stringify(h)?.slice(0, 300));
  ok('…and /status, which the release reads, as it was', JSON.stringify(s) === JSON.stringify((reset({ github: good }), await (await SYS.handleStatus(new Request('https://db.test/status'), {})).json())), JSON.stringify(s).slice(0, 300));
  reset({ github: { ...good, copy_at: iso(90), nightly: { at: iso(7), ok: false } } }); const hc = await quiet(() => SYS.computeHealthCenter(BASE)), k = (x) => hc.areas.find((y) => y.key === x);
  ok('…while the Health page says both need a look, each with a way to the runs', k('backups').state === 'attention' && /90 hours|3 days ago/.test(k('backups').detail) && /database-copy\.yml/.test(k('backups').link?.href || '') && k('nightly').state === 'attention' && /e2e\.yml/.test(k('nightly').link?.href || ''), JSON.stringify([k('backups'), k('nightly'), a.length]));
  ok('…and no longer claims a daily backup it hasn’t checked', !/is backed up every day/.test(JSON.stringify(hc)));
  // builder item 952: the Backups card says all three: the newest copy, when one was last checked, and whether a restore was tried
  const card = async (g) => { reset({ github: { ...good, proof_read_at: iso(0), ...g } }); return (await quiet(() => SYS.computeHealthCenter(BASE))).areas.find((y) => y.key === 'backups'); };
  const notYet = await card({}), fine = await card({ proved_at: iso(30), proof: { at: iso(30), ok: true } }), late = await card({ proved_at: iso(11 * 24), proof: { at: iso(11 * 24), ok: true } }), both = await card({ copy_at: iso(90), proved_at: iso(11 * 24) }), unsure = await card({ proof_read_at: iso(9), proved_at: iso(30) });
  ok('952: the card before the first pass: said plainly, and no alarm', notYet.state === 'ok' && /Pacific\. No copy has been loaded into a database and checked yet\. A restore has been tried\.$/.test(notYet.detail) && !notYet.link, JSON.stringify(notYet));
  ok('…after a pass: when, between the copy\'s own line and the restore\'s', fine.state === 'ok' && /^The newest outside copy of the database is from .* Pacific\. A copy was last loaded into a database and checked on .* Pacific\. A restore has been tried\.$/.test(fine.detail), JSON.stringify(fine));
  ok('…ten days without one: the card needs a look, with a way to the runs', late.state === 'attention' && /11 days ago\. One is due every week\./.test(late.detail) && /restore-rehearsal\.yml$/.test(late.link?.href || ''), JSON.stringify(late));
  const never = await card({ proof_since: iso(11 * 24), proof: { at: iso(20), ok: false } }), stopped = await card({ proved_at: iso(170), proof: { at: iso(2), ok: false, stopped: true } });
  ok('1024: ten days of first tries and none passed: the card needs a look too, with a way to the tries', never.state === 'attention' && /, failed\. One is due every week\. A restore has been tried\.$/.test(never.detail) && /restore-rehearsal\.yml$/.test(never.link?.href || ''), JSON.stringify(never));
  ok('…a try somebody stopped, days after a pass, leaves the card as it was and says so', stopped.state === 'ok' && / was stopped before it finished\. A restore has been tried\.$/.test(stopped.detail) && !stopped.link, JSON.stringify(stopped));
  ok('…a late copy comes first: that is the link', both.state === 'attention' && /database-copy\.yml$/.test(both.link?.href || ''));
  ok('…when it can\'t tell, the card doesn\'t say all is well', unsure.state === 'unknown', JSON.stringify(unsure));
  Deno.env.delete('BACKUPS_VERIFIED'); const tried = await card({ proved_at: iso(30) }); Deno.env.set('BACKUPS_VERIFIED', 'yes');
  ok('…and a passed rehearsal never counts as the restore by hand: that still says it hasn\'t been tried', tried.state === 'attention' && / A restore hasn’t been tried yet\.$/.test(tried.detail), JSON.stringify(tried)); }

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
