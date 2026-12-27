// ── Builder item 761: what loads late still answers the same, and fails on its own ──────────
//   deno run --allow-read --allow-env --allow-net tests/presence/start_up_761_test.mjs
// The 5-minute alarm check began on a fresh server every time and loaded the whole app, 7.5 MB, to make one database
// call; the 15-minute job loaded every chore's file, due or not. Now a route file, a chore's file and the publish engine
// load the first time they are asked for (lib/lazy.ts). cold_start_size_505_test.mjs holds how much; this holds the two
// ways that could go wrong: a chore whose file can't load must not end the run (item 727's rule), and a stand-in answers
// with a promise, which is always true and holds nothing by itself, so nothing may ask one a yes-or-no question, or put
// what it says into an object, a list or words, without waiting for it.
// Drives the real handleSystem on a pretend database. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
import { askServer } from './fresh_server.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SECRET = 'test-scheduler-secret';
Deno.env.set('SCHEDULER_SECRET', SECRET);
for (const k of ['RESEND_KEY', 'STRIPE_SECRET', 'ANTHROPIC_KEY', 'PLACES_KEY', 'NETLIFY_AUTH_TOKEN']) Deno.env.delete(k);
const restoreClock = pinClock('2026-12-21T19:00:00Z');
const db = installFakePostgrest();
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

// ops/scheduler.ts reads OPS_ALERT_EMAIL as it loads, and nothing else here does before it: that read throwing is the
// file failing to load (the first check below fails if it ever stops reading it). Five chores live in that file; the
// other forty-odd don't.
const PRESENCE = new URL('../../supabase/functions/presence/', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, PRESENCE));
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

// ── a watch file that can't load costs its own lines, never the alarm check, /status or the run ──
// Four files read the hosting, the plans' limits and GitHub, for Health's cards and as chores. The alarm check, /status and
// the 15-minute job are one file, which loaded all four at its top, so any one of them that couldn't load stopped all three
// (review of Dec 21). Each server here is a fresh one on which one of them can't load. The fourth, ops/outside_reads.ts,
// runs nothing as it loads, so it can't be made to fail here: cold_start_size_505_test.mjs holds that it loads late too,
// and outside_reads_501_test.mjs what Health says without it. Every card stays, says it can't tell, and the file is
// written where a crash is, so the alarm rings: a card that only went away told nobody (second review, Dec 22).
{
  Deno.env.set('RESEND_KEY', 'test-key');   // Health reads the kept answers when a service is set up; the pretend database answers for every address
  const asks = [{ route: '/status' }, { route: '/system/health', headers: { 'x-system-secret': SECRET } }, { route: '/system/run', method: 'POST', body: { secret: SECRET, task: 'cycle' } }];
  const tables = { presence_scheduled_runs: [], presence_ops_state: [{ id: 1, outside_reads: null }] };
  const parts = (v) => Object.entries(v || {}).filter(([k]) => !['checked_at', 'version'].includes(k)).map(([k, x]) => `${k}=${x}`).join(' ');
  const areas = (r) => r.body?.data?.health_center?.areas || [], cards = (r) => areas(r).map((a) => a.key), card = (r, key) => areas(r).find((a) => a.key === key) || {};
  const noted = (r) => (r.tables.ops_errors || []).map((x) => `${x.kind} ${x.version ? 'on this version' : ''}`);
  const threwIn = (r) => Object.entries((r.tables.presence_scheduled_runs || []).find((x) => x.run_type === 'tick')?.result?.progress || {}).filter(([, v]) => v?.threw).map(([k]) => k).sort();
  const WATCHES = { 'ops/hosting_watch.ts': { chores: ['hosting_watch', 'traffic_week'], unsure: [] }, 'ops/limits_watch.ts': { chores: ['limits_watch'], unsure: ['email_use', 'database_use'] }, 'ops/outside_copies.ts': { chores: ['outside_reads'], unsure: ['backups', 'nightly', 'files_copy'] } };
  const [well, ...ill] = await Promise.all(['', ...Object.keys(WATCHES)].map((broken) => askServer(asks, { tables, broken })));
  ok('a server with nothing broken answers all three (guard)', well.every((r) => r.status === 200) && cards(well[1]).length >= 17 && threwIn(well[2]).length === 0, well[0].error || JSON.stringify([well.map((r) => r.status), cards(well[1]), threwIn(well[2])]));
  ok('…and with no hosting or photo key, Health says none is set', /^No hosting key is set/.test(card(well[1], 'hosting').detail) && /^No stock photo key is set/.test(card(well[1], 'stock').detail) && noted(well[1]).length === 0, JSON.stringify([card(well[1], 'hosting'), card(well[1], 'stock'), noted(well[1])]));
  for (const [i, [file, its]] of Object.entries(WATCHES).entries()) {
    const [status, health, run] = ill[i];
    ok(`${file} can't load: /status answers the same`, ill[i].threw > 0 && status.status === 200 && parts(status.body.data) === parts(well[0].body.data), status.error || `${status.status} ${JSON.stringify(status.body)}`);
    ok('…the alarm check gives the same verdict, with every card there', health.status === 200 && health.body.data.ok === well[1].body.data.ok && cards(health).join() === cards(well[1]).join(), health.error || `${health.status} ${cards(health)}`);
    if (its.unsure.length) ok('…its own cards say they can\'t tell, and the file is written where a crash is', its.unsure.every((k) => ['unknown', 'attention'].includes(card(health, k).state) && /isn’t known|can’t tell|couldn’t be/i.test(card(health, k).detail)) && noted(health).join() === `presence:Health part ${file} on this version`, JSON.stringify([its.unsure.map((k) => card(health, k)), noted(health)]));
    else ok('…Health never asks for it, so nothing is written', noted(health).length === 0, `${noted(health)}`);
    ok('…and the run finishes, with its own chores the only failures', run.status === 200 && threwIn(run).join() === its.chores.join(), run.error || `${run.status} ${threwIn(run)}`);
  }
  // Stripe's own file, which Health asks for one thing: which kind of key is set. /status never needs it.
  const [status, health] = await askServer(asks.slice(0, 2), { tables, gone: ['routes/system.ts', 'commerce/stripe.ts'] });
  ok('commerce/stripe.ts can\'t load: /status answers the same', status.status === 200 && parts(status.body.data) === parts(well[0].body.data), status.error || `${status.status} ${JSON.stringify(status.body)}`);
  ok('…the alarm check gives the same verdict, with every card there', health.status === 200 && health.body.data.ok === well[1].body.data.ok && cards(health).join() === cards(well[1]).join(), health.error || `${health.status} ${cards(health)}`);
  ok('…its card says it can\'t tell, and the file is written where a crash is', card(health, 'stripe_key').state === 'unknown' && /^Can’t tell which kind of Stripe key is set/.test(card(health, 'stripe_key').detail) && noted(health).join() === 'presence:Health part commerce/stripe.ts on this version', JSON.stringify([card(health, 'stripe_key'), noted(health)]));
  Deno.env.delete('RESEND_KEY');
}

// ── a sign-in check that can't load stops a release, as it did when everything loaded at the start ──
// A release, and the undo, ask the new server four things: /status, the plans, /connections without a sign-in and
// /system/health without the secret. None of them loaded the gates (lib/gates.ts), so a server where the client portal
// and the editor answered 500 to everybody passed all four, and the pages went out (second review, Dec 22).
{
  const [well, ill] = await Promise.all(['', 'lib/scope.ts'].map((broken) => askServer([{ route: '/status' }, { route: '/connections' }], { broken })));
  ok('/connections without a sign-in asks for one, which is what a release waits for (guard)', well[0].status === 200 && well[1].status === 401 && well[1].body.message === 'Please sign in.', well[1].error || `${well[1].status} ${JSON.stringify(well[1].body)}`);
  ok('one file of the gates can\'t load: /connections fails, so the release and the undo stop there', ill.threw > 0 && ill[1].status === 500, ill[1].error || `${ill.threw} ${ill[1].status}`);
  ok('…and /status still answers', ill[0].status === 200, `${ill[0].status}`);
}

// ── a load that failed: when asking again helps, and when it can't (the words in lib/lazy.ts) ──
{
  const { lazyRoutes } = await import('../../supabase/functions/presence/lib/lazy.ts');
  let loads = 0;
  const unread = lazyRoutes(() => (loads++ ? Promise.resolve({ hello: (n) => `hello ${n}` }) : Promise.reject(new Error('could not be read'))));
  const both = await Promise.allSettled([unread.hello('a'), unread.hello('b')]);
  ok('calls at the same moment share one load, and each hears that it failed', loads === 1 && both.every((r) => r.status === 'rejected'));
  ok('…the next call asks for the file again, and later ones use what it got', await unread.hello('c') === 'hello c' && await unread.hello('d') === 'hello d' && loads === 2, `${loads} loads`);
  globalThis.started = 0;
  const threw = lazyRoutes(() => import('data:text/javascript,globalThis.started++; throw new Error("as it started")'));
  const said = [await threw.hello().catch((e) => e.message), await threw.hello().catch((e) => e.message)];
  ok('a file that threw as it started stays failed, and is not started again', said.join() === 'as it started,as it started' && globalThis.started === 1, `${said} after ${globalThis.started} starts`);
}

// ── a stand-in is asked with await, returned, or handed on; never as a yes or no by itself, nor spread or written out ──
{
  const files = []; const walk = (dir) => { for (const e of Deno.readDirSync(new URL(dir, PRESENCE))) { if (e.isDirectory) walk(`${dir}${e.name}/`); else if (e.name.endsWith('.ts')) files.push(dir + e.name); } }; walk('./');
  // `cond ? run(site).catch(…) : …` and `have || run()` hand the promise on; a `!` or an `if (` reads it as a yes. The type
  // check says nothing about `{ ...run(site) }`, `${run(site)}` or String(run(site)), and each comes out empty or wrong
  const misread = (src) => {
    const bad = []; let names = 0;
    const code = src.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
    for (const m of code.matchAll(/^const \{([^}]+)\} = lazyRoutes\(/gm)) for (const n of m[1].split(',').map((x) => x.trim())) {
      names++;
      for (const u of code.matchAll(new RegExp(`(!|\\bif \\(|\\bwhile \\(|&& |\\.\\.\\.|\\$\\{|\\bString\\()${n}\\(`, 'g'))) {
        const line = code.slice(code.lastIndexOf('\n', u.index) + 1, code.indexOf('\n', u.index));
        if (u[1] !== '&& ' || /\bif \(/.test(line)) bad.push(line.trim().slice(0, 120));
      }
    }
    return { bad, names };
  };
  const made = (use) => misread(`const { ask, run } = lazyRoutes(() => import('./x.ts'));\n${use}\n`).bad.length;
  ok('the rule sees each wrong way to use a late-loading stand-in, and none of the right ones', ['if (!ask(a)) return;', 'if (ask(a)) return;', 'if (a && ask(a)) return;', 'go({ a, ...ask(a) });', 'const s = `${ask(a)}`;', 'const s = String(ask(a));'].every((x) => made(x) === 1)
    && ['if (!(await ask(a))) return;', 'if (await ask(a)) return run(a);', 'go({ a, ...await ask(a) });', 'const s = `${await ask(a)}`;', 'const p = a ? run(a).catch(() => null) : null;', 'const p = a && run(a);'].every((x) => made(x) === 0));
  const each = files.map((f) => [f, misread(read(f))]), wrong = each.flatMap(([f, r]) => r.bad.map((l) => `${f}: ${l}`));
  ok('no late-loading stand-in is read as a yes or no, spread or written out without waiting for its answer', each.reduce((n, [, r]) => n + r.names, 0) > 300 && wrong.length === 0, wrong.join(' | '));
  // the sign-in and plan checks reach the router through one file, for the first call that needs them: each is the very
  // function its own file has, not a stand-in, since several of them answer at once
  const gates = await import('../../supabase/functions/presence/lib/gates.ts');
  const homes = { reviewerAllowed: 'routes/workspace.ts', memberWriteGate: 'routes/workspace.ts', checkEntitlement: 'middleware/entitlement.ts', featureForRoute: 'middleware/feature.ts', draftingDenial: 'commerce/enforce.ts', clientHoldStop: 'lib/studio_holds.ts', resolveSeat: 'lib/who_asks.ts' };
  const same = await Promise.all(Object.entries(homes).map(async ([n, f]) => typeof gates[n] === 'function' && gates[n] === (await import(new URL(f, PRESENCE).href))[n]));
  ok('the router\'s gates are the real functions, the very ones their own files have', same.every(Boolean), Object.keys(homes).filter((_, k) => !same[k]).join(', '));
  ok('…and one that answers at once still does', gates.reviewerAllowed('/portal/feed', 'GET') === true && gates.reviewerAllowed('/crm/record', 'GET') === false);

  // when everything loaded at the start, a file that threw as it loaded stopped the server, and the release with it. Now
  // only the first call to need it would find out, so a fresh server loads each one here
  const [all] = await askServer([{ route: '/status' }], { before: files });
  ok('every one of the server\'s files loads', files.length > 600 && all.status === 200, `${files.length} files; ${all.error}`);
}
restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n════ START-UP, ITEM 761: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
