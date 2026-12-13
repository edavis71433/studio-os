// ── Round eight (Dec 13 review, L16 #3): one chore that throws no longer ends the 15-minute run ──
//   deno run --allow-read --allow-env --allow-net tests/presence/tick_chore_throws_test.mjs
// The run is about fifty chores one after another (routes/system.ts). Its `step` had no catch: a chore
// that threw (a dropped connection on a read it doesn't catch itself) jumped to the end, answered 502,
// skipped every chore after it (booking reminders, invoice reminders, the clean-ups) and left the
// run's row "running". The thrower's claim ran out and it threw again, run after run. Now a chore that
// throws is written down as its own failure, { ok: false, threw: true, error }, its claim is let go,
// the run's row says which chore failed, and every chore after it runs. The same in split mode.
// Drives the real handleSystem on a pretend database where every read of the scheduled publishes
// throws, as a dropped connection does (runDuePublishes doesn't catch it). Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SECRET = 'test-scheduler-secret';
Deno.env.set('SCHEDULER_SECRET', SECRET);
Deno.env.delete('RESEND_KEY'); Deno.env.delete('STRIPE_SECRET'); Deno.env.delete('ANTHROPIC_KEY'); Deno.env.delete('PLACES_KEY');
const restoreClock = pinClock('2026-12-13T19:00:00Z');
const db = installFakePostgrest();
const pg = globalThis.fetch;
let throwFor = null;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (throwFor && u.pathname === `/rest/v1/${throwFor}`) throw new TypeError('error sending request: connection reset');
  return pg(url, init);
};
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const { handleSystem, sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');

async function run(task) {
  const req = new Request('https://stub.local/functions/v1/presence/system/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: SECRET, task }) });
  const res = await quiet(() => handleSystem(req, '/system/run', 'POST', {}));
  return { status: res.status, body: await res.json().catch(() => null) };
}
const tickRow = () => db.tables.presence_scheduled_runs.find((r) => r.run_type === 'tick');

// ═══ 1. the default run ═══
{
  db.reset({ presence_scheduled_runs: [] });
  throwFor = 'presence_scheduled_publishes';
  const r = await run('cycle');
  const row = tickRow();
  const progress = row?.result?.progress || {};
  ok('default run: it finishes and answers 200 (was: 502 "run_failed" at the throwing chore)', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  ok('default run: the chore that threw is written down as its own failure', progress.scheduled_publishes?.ok === false && progress.scheduled_publishes?.threw === true, JSON.stringify(progress.scheduled_publishes));
  ok('default run: every chore after it ran (booking reminders, invoice reminders, the clean-ups, the last one)', ['booking_reminders', 'invoice_nudges', 'media_gc', 'snapshot_gc', 'speed_scores'].every((k) => k in progress), Object.keys(progress).slice(-6).join(','));
  ok('default run: its row is closed as failed, naming the chore and what it threw (was: left "running")', row?.status === 'failed' && /scheduled_publishes: threw: .*connection reset/.test(String(row?.last_error || '')), `${row?.status} ${row?.last_error}`);
}
// ═══ 2. split mode: the observe group ═══
{
  db.reset({ presence_scheduled_runs: [] });
  throwFor = 'presence_scheduled_publishes';
  const r = await run('observe');
  const row = tickRow();
  const progress = row?.result?.progress || {};
  ok('observe group: it finishes (was: the group stopped at the throwing chore)', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  ok('observe group: the chores after it ran', 'reconcile' in progress && 'heartbeat' in progress, Object.keys(progress).join(','));
  ok('observe group: its row is closed as failed, naming the chore', row?.status === 'failed' && /scheduled_publishes: threw/.test(String(row?.last_error || '')), `${row?.status} ${row?.last_error}`);
}
// ═══ 3. nothing throws: the run is as it was ═══
{
  db.reset({ presence_scheduled_runs: [] });
  throwFor = null;
  const r = await run('cycle');
  ok('nothing throws: 200 and the row done', r.status === 200 && tickRow()?.status === 'done', `${r.status} ${tickRow()?.status} ${tickRow()?.last_error}`);
}
{
  ok('sweepIssues: a chore written down as thrown names what it threw', JSON.stringify(sweepIssues({ x: { ok: false, threw: true, error: 'boom' } })) === JSON.stringify(['x: threw: boom']));
  ok('sweepIssues: any other ok:false reads as before', JSON.stringify(sweepIssues({ cycle: { ok: false } })) === JSON.stringify(['cycle: ok=false']));
}
restoreClock();
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
