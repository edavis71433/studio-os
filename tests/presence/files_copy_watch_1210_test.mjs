// ── The daily outside copy of the uploaded files, watched like the database's (builder item 1210) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/files_copy_watch_1210_test.mjs
// The hourly job asks GitHub's public list for the runs of storage-copy.yml too. A copy over 48 hours old is one row
// in Needs you and one email, and the next good copy clears both. GitHub not answering is never "it failed". When the
// database's copy has stopped as well, one row and one email name the two. Health has a card for it.
// GitHub, the mail and the database are stand-ins; the job, Health and Home are the real code.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const SECRET = 'test-scheduler-secret-1210';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SERVICE_ROLE_KEY: 'test', SUPABASE_ANON_KEY: 'test', SCHEDULER_SECRET: SECRET, RESEND_KEY: 'test-resend-key', OPS_ALERT_EMAIL: 'ops@studio.test', BACKUPS_VERIFIED: 'yes' })) Deno.env.set(k, v);
for (const k of ['NETLIFY_AUTH_TOKEN', 'PEXELS_API_KEY', 'AGENCY_SITE_ID']) Deno.env.delete(k);
let NOW = Date.parse('2026-12-21T18:00:00Z'), restore = pinClock(new Date(NOW).toISOString());
const later = (h) => { restore(); NOW += h * 3600_000; restore = pinClock(new Date(NOW).toISOString()); };
const dec21 = () => { restore(); NOW = Date.parse('2026-12-21T18:00:00Z'); restore = pinClock(new Date(NOW).toISOString()); };   // back to the first hour
const nowIso = () => new Date(NOW).toISOString(), iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600_000).toISOString();
const db = installFakePostgrest({}), inner = globalThis.fetch;
const js = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const run = (h, conclusion = 'success', x = {}) => ({ id: Math.round(h * 100), status: 'completed', conclusion, event: 'schedule', head_branch: 'main', created_at: iso(h), run_started_at: iso(h), updated_at: iso(h - 0.05), ...x });
const byHand = (h, conclusion = 'success') => run(h, conclusion, { event: 'workflow_dispatch' });
// GitHub: one list of runs for each workflow file; null is a refusal, and so is an address `refuse` names
const gh = { files: null, database: null, refuse: null, hold: null, calls: [] }, mails = []; let mailDown = false, counts = null;
const answer = (url, runs) => { const q = new URL(url).searchParams, r = runs.filter((x) => x.head_branch === q.get('branch') && x.event === q.get('event')).slice(0, Number(q.get('per_page'))); return { total_count: r.length, workflow_runs: r }; };
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url);
  if (url.includes('api.github.com')) {
    gh.calls.push({ url, method: i.method || 'GET', headers: new Headers(i.headers || {}) });
    if (gh.hold?.on.test(url)) await gh.hold.until;
    const list = /storage-copy/.test(url) ? gh.files : /database-copy/.test(url) ? gh.database : [run(7)];
    return list === null || gh.refuse?.test(url) ? js({ message: 'API rate limit exceeded' }, 403) : js(answer(url, list));
  }
  if (url.includes('api.resend.com')) { if (mailDown) return js({ message: 'down' }, 500); const b = JSON.parse(String(i.body || '{}')); mails.push({ to: [].concat(b.to).join(), subject: b.subject, html: b.html }); return js({ id: 'm' }); }
  if (url.includes('/rpc/presence_health_counts')) return counts ? js(counts) : js({ message: 'not found' }, 404);
  return inner(u, i); };
const C = await import('../../supabase/functions/presence/ops/outside_copies.ts');
const { lateCopiesRow } = await import('../../supabase/functions/presence/ops/copy_alarms.ts');
const O = await import('../../supabase/functions/presence/ops/outside_reads.ts');
const SYS = await import('../../supabase/functions/presence/routes/system.ts');
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const OPS = { id: 1, last_digest_at: null, outside_reads: null, traffic_week: null, email_use: null, calls_month: null, db_use: null, own_domain: null };
const reset = (outside = null) => { mails.length = gh.calls.length = 0; mailDown = false; gh.refuse = gh.hold = null; gh.files = [run(9), run(33)]; gh.database = [run(9), run(33)]; db.reset({ presence_ops_state: [{ ...OPS, outside_reads: outside }], suppressed_emails: [], presence_email_months: [], email_outbox: [] }); };
const row = () => db.tables.presence_ops_state[0].outside_reads, files = () => row()?.files || {};
const hourly = () => quiet(() => C.runOutsideChore(nowIso()));
const list = () => lateCopiesRow(row()), health = () => C.copyHealth(C.filesKept(row()), nowIso(), 'the uploaded files');
const asked = (part) => gh.calls.filter((c) => c.url.includes(part));

// ═══ an ordinary hour ═══
reset(); let r = await hourly();
ok('one more question an hour: main’s own scheduled runs of the files’ copy, with no key', asked('storage-copy').length === 1 && asked('storage-copy')[0].url === 'https://api.github.com/repos/edavis71433/studio-os/actions/workflows/storage-copy.yml/runs?branch=main&event=schedule&per_page=5' && asked('storage-copy')[0].method === 'GET' && !asked('storage-copy')[0].headers.has('authorization') && r.files_read === 1, JSON.stringify([gh.calls.map((c) => c.url), r]));
ok('…kept beside the database’s, with no alarm and no email', files().copy_at === iso(9) && files().alarm === null && row().github.copy_at === iso(9) && !mails.length && list() === null, JSON.stringify(row()));
ok('…and Health says when the last good one was', health().state === 'ok' && health().words === 'The newest outside copy of the uploaded files is from Dec 21, 1:00 AM Pacific.', JSON.stringify(health()));
gh.calls.length = 0; r = await hourly(); ok('asked again within the hour: no question goes out', gh.calls.length === 0 && !('files_read' in r) && !('files_refused' in r), JSON.stringify(r));
{ reset(); let go; gh.hold = { on: /database-copy/, until: new Promise((y) => go = y) }; const p = hourly();
  for (let i = 0; i < 200 && !asked('storage-copy').length; i++) await new Promise((y) => setTimeout(y, 5));
  const early = asked('storage-copy').length; go(); await p; ok('the files’ question goes out beside the others, so the job takes no longer', early === 1 && files().copy_at === iso(9)); }

// ═══ a copy that is only late in the day, or missed one night ═══
reset(); gh.files = [run(47), run(71)]; await hourly();
ok('47 hours since the last good one: GitHub starts it when it can, so that is no alarm', files().alarm === null && !mails.length && list() === null && health().state === 'ok', JSON.stringify(files()));
reset(); gh.files = [run(9, 'failure'), run(33)]; await hourly();
ok('one night’s copy failed and the day before’s is good: no alarm yet, and Health names the good one', files().alarm === null && !mails.length && list() === null && /is from Dec 20, 1:00 AM Pacific\.$/.test(health().words), JSON.stringify(health()));

// ═══ it stops, and starts again ═══
reset(); gh.files = [run(49), run(73)]; r = await hourly();
ok('49 hours: one email to the platform, about the uploaded files, with the way to their runs', mails.length === 1 && mails[0].to === 'ops@studio.test' && mails[0].subject === 'No outside copy of the uploaded files since Dec 19, 9:00 AM Pacific' && /actions\/workflows\/storage-copy\.yml/.test(mails[0].html) && !/database/.test(mails[0].html) && r.github_told === 1, JSON.stringify([mails[0], r]));
ok('…one line for Needs you, with the day', list()?.what === 'no outside copy of its uploaded files since Dec 19, 9:00 AM Pacific' && list().gap === `files:${iso(49)}`, JSON.stringify(list()));
ok('…and Health’s card needs a look', health().state === 'attention' && health().words === 'The newest outside copy of the uploaded files is from Dec 19, 9:00 AM Pacific, 2 days ago. One is due every day.', JSON.stringify(health()));
ok('…the database’s own facts stay well', row().github.alarm === null && C.githubHealth(C.keptGithub(row()), nowIso()).copy.state === 'ok');
later(1); await hourly(); ok('an hour later, still late: not emailed again', mails.length === 1 && !!files().alarm);
later(1); gh.files = null; r = await hourly();
ok('GitHub refuses: the alarm stays, nothing is emailed, and the job calls it no failure', mails.length === 1 && !!files().alarm && r.files_refused === 1 && SYS.sweepIssues({ outside_reads: r }).length === 0, JSON.stringify(r));
later(5); ok('…hours of no answer later the line still stands, and Health says it can’t tell', list()?.what === 'no outside copy of its uploaded files since Dec 19, 9:00 AM Pacific' && health().state === 'unknown' && /^Can’t tell whether the outside copy of the uploaded files is up to date: GitHub hasn’t answered since Dec 21, 11:00 AM Pacific\. The newest one known is from Dec 19, 9:00 AM Pacific\.$/.test(health().words), JSON.stringify([list(), health()]));
gh.files = [run(0.5), run(56)]; await hourly(); ok('a good copy lands: the line goes away by itself, with no email', files().alarm === null && list() === null && health().state === 'ok' && mails.length === 1);
later(50); gh.files = [run(50.5)]; gh.database = [run(3)]; await hourly(); ok('it stops again: a new alarm, and one more email', mails.length === 2 && !!list());

// ═══ no answer is never "it failed" ═══
reset(); gh.files = null; r = await hourly();
ok('refused from the first hour: no alarm, no email, no line, and Health can’t tell', !mails.length && list() === null && health().state === 'unknown' && health().words === 'Can’t tell whether the outside copy of the uploaded files is up to date: GitHub hasn’t answered yet.' && r.files_refused === 1 && asked('storage-copy').length === 1, JSON.stringify([files(), health(), r]));
ok('…and the database’s answer of the same hour is kept all the same', row().github.copy_at === iso(9) && r.github_read >= 2);
reset(); gh.database = null; gh.files = [run(50)]; await hourly();
ok('GitHub answers for the files alone: their alarm goes on, and the database’s stays as it was', !!files().alarm && row().github.alarm === null && mails.length === 1 && !/database/.test(mails[0].subject));

// ═══ runs that failed, and runs started by hand ═══
reset(); gh.files = [30, 54, 78, 102, 126].map((h) => run(h, 'failure')); await hourly();
ok('every run listed failed, over days: late, in words that name no day', mails[0]?.subject === 'No outside copy of the uploaded files has worked lately' && list()?.what === 'its last few outside copies of the uploaded files all failed' && health().words === 'None of the last few outside copies of the uploaded files worked. One is due every day.', JSON.stringify([mails[0]?.subject, list(), health()]));
reset(); gh.files = [run(6, 'failure'), run(30, 'failure')]; await hourly();
ok('two failed, all within the time: no alarm, and Health doesn’t call it well', files().alarm === null && !mails.length && health().state === 'unknown' && health().words === 'The last few outside copies of the uploaded files didn’t work.', JSON.stringify(health()));
reset(); gh.files = [byHand(5), run(50)]; await hourly();
ok('one started by hand on main counts: a second question finds it, so no alarm', files().copy_at === iso(5) && files().alarm === null && !mails.length && asked('storage-copy').length === 2 && asked('storage-copy')[1].url.endsWith('/storage-copy.yml/runs?branch=main&event=workflow_dispatch&per_page=5'), JSON.stringify(files()));
reset(); gh.files = [byHand(5), run(50)]; gh.refuse = /storage-copy.*workflow_dispatch/; await hourly();
ok('…that second question refused: it can’t tell, so no alarm', files().alarm === null && !mails.length && health().state === 'unknown');

// ═══ both copies stop ═══
dec21(); reset(); gh.files = [run(49)]; gh.database = [run(49.5)]; r = await hourly();
ok('both in the same hour: one email that names both, each with its own runs', mails.length === 1 && mails[0].subject === 'No outside copy of the database or the uploaded files lately' && /No outside copy of the database since Dec 19, 8:30 AM Pacific\./.test(mails[0].html) && /No outside copy of the uploaded files since Dec 19, 9:00 AM Pacific\./.test(mails[0].html) && /database-copy\.yml/.test(mails[0].html) && /storage-copy\.yml/.test(mails[0].html) && r.github_told === 1, JSON.stringify(mails));
ok('…one line in Needs you, not two', list()?.what === 'no outside copy since Dec 19 of its database or its files', JSON.stringify(list()));
later(1); await hourly(); ok('…and neither is emailed again', mails.length === 1 && row().github.emailed === true && files().emailed === true);
gh.database = [run(0.5)]; later(1); await hourly(); ok('the database’s copy is back: the line is about the files alone', /^no outside copy of its uploaded files since/.test(list()?.what) && row().github.alarm === null && mails.length === 1, JSON.stringify(list()));
dec21(); reset(); gh.database = [run(60)]; gh.files = [run(47.5)]; await hourly(); const first = list(), quietYet = files().alarm === null; later(1); await hourly();
ok('the files’ copy stops while the database’s is already down: one more email, about the files alone', quietYet && mails.length === 2 && /^No outside copy of the uploaded files since/.test(mails[1].subject) && !/database/.test(mails[1].html), JSON.stringify(mails.map((m) => m.subject)));
ok('…and the line names both, and the later day, under a new key, so a snooze of the first doesn’t hide it', list().gap !== first.gap && list().gap === `${first.gap}:files:${files().alarm}` && list().what === 'no outside copy since Dec 19 of its database or its files' && NY.SNOOZE_KEY_RE.test(`account:copy:${list().gap}`), JSON.stringify([first, list()]));
reset(); mailDown = true; gh.files = [run(49)]; gh.database = [run(49)]; await hourly(); const missed = [files().emailed, row().github.emailed]; mailDown = false; later(1); await hourly(); later(1); await hourly();
ok('an email that didn’t go is tried again the next hour, once, for both', missed.join() === 'false,false' && mails.length === 1 && /database or the uploaded files/.test(mails[0].subject), JSON.stringify([missed, mails.length]));
dec21();
{ const says = (g, f) => lateCopiesRow({ github: { alarm: g || 'none', copy_at: g }, files: { alarm: f || 'none', copy_at: f } }).what, day = iso(60), lately = 'no outside copy of its database or its files has worked lately';
  ok('…and no day when no good copy is known of one of them, or of either', says(null, null) === lately && says(day, null) === lately && says(null, day) === lately, JSON.stringify([says(null, null), says(day, null), says(null, day)]));
  ok('…the later day whichever of the two it is', says(day, iso(90)) === 'no outside copy since Dec 18 of its database or its files' && says(iso(90), day) === says(day, iso(90)), JSON.stringify([says(day, iso(90)), says(iso(90), day)])); }

// ═══ its neighbours keep it ═══
{ Deno.env.set('PEXELS_API_KEY', 'test'); const real = O.outsideDeps.readNow; O.outsideDeps.readNow = async (at) => ({ at, host: null, stock: null });
  const mine = { tried_at: iso(1), copy_read_at: iso(1), copy_at: iso(50), alarm: iso(50), emailed: true };
  reset({ at: iso(30), host: null, stock: null, files: mine }); await O.outsideForCheck(nowIso(), { outside_reads: row() }); const a = [files().emailed, row().at === iso(0), 'github' in row()];
  reset({ at: iso(30), host: null, stock: null, files: mine }); await O.runOutsideReads(nowIso()); const b = [files().emailed, row().at === iso(0), 'github' in row()];
  ok('the 5-minute check and the daily read write their own answers and leave these as they were', a.join() === 'true,true,false' && b.join() === 'true,true,false', JSON.stringify([a, b]));
  O.outsideDeps.readNow = real; Deno.env.delete('PEXELS_API_KEY'); }

// ═══ Health, the alarm check and Home, through the real routes ═══
const BASE = { active_sites: 1, ent_paused: 0, ent_lapsed: 0, last_cycle: { status: 'done', started_at: iso(0.1), finished_at: iso(0.05), site_id: null }, failures_24h: 0, last_failure: null, stuck_runs: 0, live_sites: 1, domains_watched: 0, domains_soon: 0, notices: 0, failed_publishes: 0, ai_ops: 0, paid_publishes_30d: 0, crashes_1h: 0, crashes_24h: 0, ledger_newest: 306, ledger_rows: 40, outbox_waiting: 0, outbox_failed_7d: 0, outbox_waiting_1h: 0, outbox_failed_24h: 0, crash_routes_24h: {}, crash_repeats_24h: 0 };
counts = BASE; const well = { tried_at: iso(0), copy_read_at: iso(0), copy_at: iso(9), nightly_read_at: iso(0), nightly: { at: iso(7), ok: true } }, stopped = { ...well, copy_at: iso(90), alarm: iso(90), emailed: true };
const card = async () => (await quiet(() => SYS.computeHealthCenter(BASE))).areas.find((a) => a.key === 'files_copy');
{ reset({ github: well, files: stopped }); let c = await card();
  ok('Health has a card of its own for it, with the way to its runs while it needs a look', c?.label === 'Copy of uploaded files' && c.state === 'attention' && /3 days ago\. One is due every day\.$/.test(c.detail) && c.link?.href === 'https://github.com/edavis71433/studio-os/actions/workflows/storage-copy.yml', JSON.stringify(c));
  reset({ github: stopped, files: well }); c = await card(); ok('…it goes by the files’ copy alone, and needs no link while all is well', c.state === 'ok' && !c.link, JSON.stringify(c));
  reset({ github: well }); c = await card(); ok('…before the first hour’s answer it can’t tell', c.state === 'unknown' && /hasn’t answered yet\.$/.test(c.detail), JSON.stringify(c));
  reset(); db.fail.add('presence_ops_state'); c = await card(); db.fail.delete('presence_ops_state');
  ok('…and with the kept answers out of reach it says so', c.state === 'unknown' && /can’t tell/i.test(c.detail) && !/failed/.test(c.detail), JSON.stringify(c)); }
{ reset({ github: well, files: stopped }); const x = await quiet(() => SYS.handleSystem(new Request('https://db.test/functions/v1/presence/system/health', { headers: { 'x-system-secret': SECRET } }), '/system/health', 'GET', {})), h = (await x.json())?.data;
  ok('a late copy leaves the alarm check well: it has its own email', h?.ok === true && (h.health_center?.areas || []).some((a) => a.key === 'files_copy' && a.state === 'attention'), JSON.stringify(h)?.slice(0, 300)); }
{ const member = { agency_id: 'a0000000-0000-4000-8000-000000000008', member_id: 'm1', email: 'x@studio.test', role: 'owner', home_site_id: null };
  const home = async (kind, outside) => { reset(outside); A.forgetKeptNeeds?.(); const x = await quiet(() => A.handleAgency(new Request('https://db.test/functions/v1/presence/agency/needs-you?fresh=1', { headers: { 'x-dds-user-jwt': 'jwt' } }), '/agency/needs-you', 'GET', member, { kind, userId: `b0000000-0000-4000-8000-00000000000${kind === 'staff' ? 1 : 2}`, email: 'x@studio.test', jwt: 'jwt', requestId: 't' }, {})); return JSON.stringify(await x.json()); };
  const staff = await home('staff', { github: well, files: stopped }), both = await home('staff', { github: stopped, files: stopped });
  ok('the platform’s own staff see one line on Home, and so on the bell', (staff.match(/no outside copy of its uploaded files since/g) || []).length === 1 && staff.includes('/admin-health.html'), staff.slice(0, 400));
  ok('…one line when both have stopped', (both.match(/"key":"account:copy:/g) || []).length === 1 && both.includes('no outside copy since Dec 17 of its database or its files'), both.slice(0, 400));
  ok('…none when both are well, and none for a studio’s owner', !/outside cop/.test(await home('staff', { github: well, files: well })) && !/outside cop/.test(await home('client', { github: stopped, files: stopped }))); }
restore();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
