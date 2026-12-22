// ── Builder item 761: what loads late still answers the same, and fails on its own ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/start_up_761_test.mjs
// The 5-minute alarm check began on a fresh server every time and loaded the whole app, 7.5 MB, to make one database
// call; the 15-minute job loaded every chore's file, due or not. Now a route file, a chore's file and the publish engine
// load the first time they are asked for (lib/lazy.ts). cold_start_size_505_test.mjs holds how much; this holds the two
// ways that could go wrong: a chore whose file can't load must not end the run (item 727's rule), and a stand-in answers
// with a promise, which is always true, so nothing may ask one a yes-or-no question without waiting for it.
// Drives the real handleSystem on a pretend database. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SECRET = 'test-scheduler-secret';
Deno.env.set('SCHEDULER_SECRET', SECRET);
for (const k of ['RESEND_KEY', 'STRIPE_SECRET', 'ANTHROPIC_KEY', 'PLACES_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const restoreClock = pinClock('2026-12-21T19:00:00Z');
const db = installFakePostgrest();
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

// ops/scheduler.ts reads OPS_ALERT_EMAIL as it loads, and nothing else here does before it: that read throwing is the
// file failing to load. Five chores live in that file; the other forty-odd don't.
const PRESENCE = new URL('../../supabase/functions/presence/', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, PRESENCE));
ok('the scheduler reads its setting as it loads (what this test leans on)', /^const OPS_ALERT_EMAIL = .*Deno\.env\.get\('OPS_ALERT_EMAIL'\)/m.test(read('ops/scheduler.ts')));
const { handleSystem } = await import('../../supabase/functions/presence/routes/system.ts');
const envGet = Deno.env.get.bind(Deno.env);
let broken = 0;
Deno.env.get = (name) => { if (name === 'OPS_ALERT_EMAIL' && /ops\/scheduler\.ts/.test(new Error().stack || '')) { broken++; throw new Error('this file could not be loaded'); } return envGet(name); };

const ITS_OWN = ['stale_runs', 'cycle', 'window_expiry', 'scheduled_publishes', 'reconcile'];
{
  db.reset({ presence_scheduled_runs: [] });
  const req = new Request('https://stub.local/functions/v1/presence/system/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: SECRET, task: 'cycle' }) });
  const res = await quiet(() => handleSystem(req, '/system/run', 'POST', {}));
  const row = db.tables.presence_scheduled_runs.find((r) => r.run_type === 'tick');
  const progress = row?.result?.progress || {};
  ok('the scheduler\'s file fails to load as its first chore\'s turn comes, not as the alarm check\'s file loads', broken >= 1, `${broken}`);
  ok('the run still finishes and answers 200', res.status === 200, `${res.status}`);
  ok('each of the five chores in that file is its own failure', ITS_OWN.every((k) => progress[k]?.ok === false && progress[k]?.threw === true), JSON.stringify(ITS_OWN.map((k) => progress[k])));
  const others = Object.keys(progress).filter((k) => !ITS_OWN.includes(k) && k !== 'lifecycle');   // the lifecycle sweep keeps its place with that file's stampCursor, so it waits too
  ok('every other chore ran, the first to the last', others.length >= 45 && others.every((k) => progress[k]?.threw !== true) && ['heartbeat', 'email_outbox', 'booking_reminders', 'media_gc', 'speed_scores'].every((k) => others.includes(k)), others.filter((k) => progress[k]?.threw).join(', ') || `${others.length} chores`);
  ok('the run is written down as failed, naming a chore and why, so the alarm says it', row?.status === 'failed' && /stale_runs: threw: .*could not be loaded/.test(String(row?.last_error || '')), `${row?.status} ${row?.last_error}`);
}
{
  const health = await quiet(() => handleSystem(new Request('https://stub.local/functions/v1/presence/system/health', { headers: { 'x-system-secret': SECRET } }), '/system/health', 'GET', {}));
  const body = await health.json();
  ok('the alarm check still answers while that file can\'t load', health.status === 200 && 'ok' in (body.data || {}), `${health.status}`);
}
Deno.env.get = envGet;

// ── a stand-in is asked with await, returned, or handed on; never as a yes or no by itself ──
{
  const files = []; const walk = (dir) => { for (const e of Deno.readDirSync(new URL(dir, PRESENCE))) { if (e.isDirectory) walk(`${dir}${e.name}/`); else if (e.name.endsWith('.ts')) files.push(dir + e.name); } }; walk('./');
  const bad = []; let names = 0;
  for (const f of files) {
    const src = read(f); if (!/= lazyRoutes\(/.test(src)) continue;
    const code = src.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
    for (const m of code.matchAll(/^const \{([^}]+)\} = lazyRoutes\(/gm)) for (const n of m[1].split(',').map((x) => x.trim())) {
      names++;
      for (const u of code.matchAll(new RegExp(`(!|\\bif \\(|\\bwhile \\(|&& |\\|\\| |\\? )${n}\\(`, 'g'))) {
        const line = code.slice(code.lastIndexOf('\n', u.index) + 1, code.indexOf('\n', u.index));
        // `cond ? run(site).catch(…) : …` and `have || run()` hand the promise on; a `!` or an `if (` reads it as a yes
        if (u[1] === '!' || u[1].startsWith('if') || u[1].startsWith('while') || (u[1] === '&& ' && /\bif \(/.test(line))) bad.push(`${f}: ${line.trim().slice(0, 120)}`);
      }
    }
  }
  ok('no late-loading stand-in is read as a yes or no without waiting for its answer', names > 300 && bad.length === 0, bad.join(' | ') || `${names} names`);
  const index = read('index.ts');
  const real = (index.match(/const \{([^}]+)\} = await import\('\.\/lib\/gates\.ts'\);/) || [])[1] || '';
  const gates = await import('../../supabase/functions/presence/lib/gates.ts');
  ok('the router\'s gates are the real functions, loaded before the first of them is asked', ['reviewerAllowed', 'memberWriteGate', 'checkEntitlement', 'clientHoldStop', 'featureForRoute', 'draftingDenial'].every((n) => real.includes(n) && typeof gates[n] === 'function') && index.indexOf("await import('./lib/gates.ts')") < index.indexOf('await resolveSeat('));
  ok('…and one that answers at once still does', gates.reviewerAllowed('/portal/feed', 'GET') === true && gates.reviewerAllowed('/crm/record', 'GET') === false);
}
// ── a visitor's saved form is answered even when what notes their visit can't load ──
ok('the form route answers the visitor whether or not the visit note loads', /import\('\.\/routes\/visit_source\.ts'\)\.catch\(\(\) => null\); if \(visit\) runAfterResponse\(visit\.noteVisitSource\(/.test(read('index.ts')));

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ START-UP, ITEM 761: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
