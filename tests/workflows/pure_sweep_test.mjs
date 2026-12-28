// ── Builder item 753: the pure sweep can't count a failed check, or a suite that ran nothing, as a pass ──
//   deno run --allow-read --allow-write --allow-run --allow-env --allow-net tests/workflows/pure_sweep_test.mjs
// Runs the real sweep, scripts/ci-pure-tests.sh, on stand-in suites in a folder of their own:
//   · a suite that prints "FAIL" and then ends normally (19 suites did that until Dec 13, 405
//     checks that could never fail) fails the sweep and is named;
//   · a suite that says it needs a real database and was "(skipped)" is counted as a skip, not a
//     pass (12 such suites were counted as passed);
//   · a suite that passes, one that exits 1, and one whose pure checks pass before an
//     "integration tiers skipped" note are counted as they always were.
// Then it holds the 19 suites to their own last line, so none can print FAIL and exit 0 again.
// Builder item 736: it runs the evening run's rule on stand-ins too (PINNED_AT=evening and a list).
// Builder item 1209: what the suites load from outside is fetched once, before them, from a made-up address on this machine.
// Builder item 885: and the one read of the migrations that every suite is handed, and the nightly strict run.
// ci.yml runs this file on every pull request and push to main (tests/workflows/ci_scope_test.mjs
// holds that), and the release runs ci.yml as its first gate.

const ROOT = new URL('../../', import.meta.url);
const path = (p) => decodeURIComponent(new URL(p, ROOT).pathname);
const SWEEP = path('scripts/ci-pure-tests.sh');
const DENO = Deno.execPath();

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); };
const text = new TextDecoder();

// A folder with tests/presence/ holding the suites given, and the sweep run from it as ci.yml runs
// it from the repository's root.
// The real tests/presence/clock.mjs goes beside them, for the evening run's cases (builder item 736).
async function sweep(suites, { env = {}, list = null, beside = {}, helpers = null } = {}) {
  const dir = await Deno.makeTempDir({ prefix: 'pure-sweep-' });
  try {
    await Deno.mkdir(`${dir}/tests/presence`, { recursive: true });
    await Deno.copyFile(path('tests/presence/clock.mjs'), `${dir}/tests/presence/clock.mjs`);
    for (const [name, body] of Object.entries(suites)) await Deno.writeTextFile(`${dir}/tests/presence/${name}_test.mjs`, body);
    if (list) await Deno.writeTextFile(`${dir}/list.txt`, list);
    if (helpers) await Deno.writeTextFile(`${dir}/tests/outside-helpers.lock`, JSON.stringify({ version: '4', remote: helpers }));
    for (const [name, body] of Object.entries(beside)) await Deno.writeTextFile(`${dir}/tests/presence/${name}`, body);
    const out = await new Deno.Command('bash', { args: [SWEEP], cwd: dir, env: { DENO, TIME_TRAVEL_DAYS: '', PINNED_AT: '', PURE_LIST: list ? `${dir}/list.txt` : '', ...env }, stdout: 'piped', stderr: 'piped' }).output();
    return { code: out.code, log: text.decode(out.stdout) + text.decode(out.stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}
const line = (log, word, name) => new RegExp(`^${word}  tests/presence/${name}_test\\.mjs`, 'm').test(log);

const PASSES = `console.log('PASS  one'); console.log('1/1 passed');`;
// As agency_orchestration_test.mjs ended before Dec 13: the failure is printed, the exit is 0.
const FAILS_QUIETLY = `console.log('PASS  one'); console.log('FAIL  two'); console.log('\\n════ X: 1/2 FAILED ════');`;
// As the walls suites start when no scratch database is given.
const SKIPS_ITSELF = `console.log('need SB integration creds — set SALES_E2E_TARGET/ANON/JWT to run (skipped)'); Deno.exit(0);`;
const EXITS_1 = `console.log('PASS  one'); Deno.exit(1);`;
// As commerce_test.mjs runs here: its pure checks pass, then its optional live tier is skipped.
const PURE_THEN_NOTE = `console.log('PASS  one'); console.log('\\n(integration tiers skipped — set SUPABASE_URL, SERVICE_ROLE_KEY, SUPABASE_ANON_KEY to run)');`;

{
  const r = await sweep({ a_passes: PASSES, b_fails_quietly: FAILS_QUIETLY });
  ok('a suite that prints FAIL and exits 0 fails the sweep', r.code === 1, `exit ${r.code}`);
  ok('…it is named on a FAIL line, with the check that failed', line(r.log, 'FAIL', 'b_fails_quietly') && /^FAIL  two$/m.test(r.log) && /Failed suites:\n  tests\/presence\/b_fails_quietly_test\.mjs/.test(r.log));
  ok('…and the suite beside it still passes', line(r.log, 'PASS', 'a_passes') && /1 passed, 1 failed, 0 skipped/.test(r.log));
}
{
  const r = await sweep({ a_passes: PASSES, c_skips_itself: SKIPS_ITSELF });
  ok('a suite that needs a real database and skips itself is a skip, not a pass', line(r.log, 'SKIP', 'c_skips_itself') && !line(r.log, 'PASS', 'c_skips_itself'));
  ok('…the count says so, and a skip alone does not fail the sweep', /1 passed, 0 failed, 1 skipped/.test(r.log) && r.code === 0, `exit ${r.code}`);
}
{
  const r = await sweep({ d_exits_1: EXITS_1, e_pure_then_note: PURE_THEN_NOTE });
  ok('a suite that exits 1 fails, as before', line(r.log, 'FAIL', 'd_exits_1') && r.code === 1);
  ok('a suite whose pure checks pass before an "integration tiers skipped" note still passes', line(r.log, 'PASS', 'e_pure_then_note'));
}
{
  // The old way out: a suite that exits 1 and names live credentials. The four suites that did
  // (admin, pipeline, room, service) ran nowhere and were deleted on Dec 13, so this is a failure.
  const r = await sweep({ f_needs_live: `console.error('need SB, SR_KEY, ANON'); Deno.exit(1);` });
  ok('a suite that exits 1 asking for live credentials is a failure, not a skip', line(r.log, 'FAIL', 'f_needs_live') && r.code === 1);
}

// Builder item 767: four at a time, each suite's output whole and in the list's order.
{
  // each stand-in says when it started and ended, and prints its own lines slowly enough to be cut into by another
  const SLOW = (n) => `const at = Date.now(); for (let i = 0; i < 4; i++) { console.log('PASS  ${n} line ' + i); await new Promise((r) => setTimeout(r, 150)); } console.log('AT ' + at + ' ' + Date.now()); console.log('FAIL  shown so its lines are');`;
  const eight = Object.fromEntries('abcdefgh'.split('').map((n) => [`${n}_slow`, SLOW(n)]));
  const spans = (log) => [...log.matchAll(/AT (\d+) (\d+)/g)].map((m) => [+m[1], +m[2]]);
  const most = (list) => Math.max(...list.map(([a]) => list.filter(([x, y]) => x <= a && y > a).length));
  const r = await sweep(eight);
  ok('suites run four at a time, never more', most(spans(r.log)) === 4 && spans(r.log).length === 8, `at most ${most(spans(r.log))} together`);
  ok('…their results come in the list\'s order', [...r.log.matchAll(/^FAIL  tests\/presence\/(\w)_slow/gm)].map((m) => m[1]).join('') === 'abcdefgh');
  ok('…and no suite\'s output is cut into by another\'s', /^FAIL  tests\/presence\/a_slow_test\.mjs\nFAIL  shown so its lines are\nPASS  a line 0\nPASS  a line 1/m.test(r.log) || /^FAIL  tests\/presence\/a_slow_test\.mjs\n(?:(?!PASS  [b-h]).*\n)+?FAIL  tests\/presence\/b_slow/m.test(r.log));
  const line1 = await sweep(eight, { env: { PURE_JOBS: '1' } });
  ok('PURE_JOBS=1 runs them one after another', most(spans(line1.log)) === 1 && spans(line1.log).length === 8, `at most ${most(spans(line1.log))} together`);
  const golden = await sweep({ render: SLOW('golden'), a_slow: SLOW('a'), b_slow: SLOW('b') }), [a, b, g] = spans(golden.log);
  ok('the golden render runs alone, before the rest', !!g && g[1] <= Math.min(a[0], b[0]), JSON.stringify([a, b, g]));
  const killed = await sweep({ a_passes: PASSES, k_killed: `console.log('PASS  one'); Deno.kill(Deno.pid, 'SIGKILL'); await new Promise(() => {});` });
  ok('a suite that stops part way fails the sweep, whatever it had printed', killed.code === 1 && line(killed.log, 'FAIL', 'k_killed') && line(killed.log, 'PASS', 'a_passes'), `exit ${killed.code}`);
}

// Builder item 885: the migrations are read once a sweep, not once a suite.
{
  const SHOWS = `const at = Deno.env.get('FAKE_PGRST_SCHEMA'); console.log('FAIL  shown so its line is'); console.log('READ ' + (at ? Deno.readTextFileSync(at).trim() : 'nothing'));`;
  const shown = async (reader) => [...(await sweep({ a_shows: SHOWS, b_shows: SHOWS }, { beside: { 'schema_from_migrations.mjs': reader }, env: { FAKE_PGRST_SCHEMA: '' } })).log.matchAll(/^READ (.+)$/gm)].map((m) => m[1]);
  const [a, b] = await shown('console.log(crypto.randomUUID());');
  ok('every suite is handed the same one read of the migrations', /^[0-9a-f-]{36}$/.test(a || '') && a === b, `${a} ${b}`);
  ok('…and nothing when they could not be read, so each reads them itself and says what is wrong', (await shown('Deno.exit(1);')).join() === 'nothing,nothing');
  const started = async (FAKE_PGRST_NOT_NULL) => (await sweep({ a_passes: PASSES }, { beside: { 'strict_run.mjs': `console.log('FAIL  held: ' + Deno.args[0]);` }, env: { FAKE_PGRST_NOT_NULL } })).log;
  ok('the nightly strict run starts each suite through strict_run.mjs, and a pull request\'s run starts it as it is', /^FAIL  held: tests\/presence\/a_passes_test\.mjs$/m.test(await started('all')) && line(await started(''), 'PASS', 'a_passes'));
}

// Builder item 1209: on Dec 27 the address a parser is loaded from refused one machine for two minutes, and five suites failed.
{
  const HELPER = 'export const one = 1;\n';
  const sha = async (what) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(what)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let refuse = 0, asked = 0, body = HELPER;
  const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen() {} }, () => {
    asked++;
    return asked <= refuse ? new Response('no', { status: 403 }) : new Response(body, { headers: { 'content-type': 'text/javascript' } });
  });
  const url = `http://127.0.0.1:${server.addr.port}/helper.mjs`, helpers = { [url]: await sha(HELPER) };
  const LOADS = `import { one } from '${url}'; console.log(one === 1 ? 'PASS  one' : 'FAIL  one');`;
  // two suites load it, on a machine whose Deno has never seen it
  const run = async (refusals, more = {}) => {
    refuse = refusals; asked = 0; body = more.body || HELPER;
    const cache = more.kept || await Deno.makeTempDir({ prefix: 'helpers-' }), deno = `${cache}/deno`;
    // Deno lets a suite load code from a few known hosts; this stand-in lets it load from this machine too
    await Deno.writeTextFile(deno, `#!/bin/bash\ndo="$1"; shift; exec '${DENO}' "$do" --allow-import "$@"\n`, { mode: 0o755 });
    try { return await sweep({ a_loads: LOADS, b_loads: LOADS, c_passes: PASSES }, { helpers: more.helpers || helpers, env: { DENO: deno, DENO_DIR: cache, HELPER_PAUSES: '0 0 0', GITHUB_ACTIONS: '' } }); }
    finally { if (!more.kept) await Deno.remove(cache, { recursive: true }); }
  };
  const says = (r) => (r.log.match(/^FAIL .*$/m) || [''])[0];
  const ranNone = (r) => r.code === 1 && !/tests\/presence\/\w+_test\.mjs/.test(r.log) && /No suite ran/.test(r.log);

  const twice = await run(2);
  ok('an address that refuses twice and then answers costs two more tries, and every suite passes', twice.code === 0 && /3 passed, 0 failed/.test(twice.log) && asked === 3, `exit ${twice.code}, asked ${asked} times`);
  ok('…each refusal is said, with its reason', (twice.log.match(/helper\.mjs didn't come: .*403 Forbidden.* Asking again/g) || []).length === 2);
  const never = await run(Infinity);
  ok('one that goes on refusing stops the sweep before any suite runs', ranNone(never) && asked === 4, `exit ${never.code}, asked ${asked} times`);
  ok('…with one sentence that names the address and the refusal', says(never).includes(url) && /in 4 tries: .*403 Forbidden\. That says nothing about the change itself\. Run this check again/.test(says(never)), says(never));
  const other = await run(0, { body: 'export const one = 1; // not the same file\n' });
  ok('another file at the same address stops it too, and is never handed to a suite', ranNone(other) && says(other).includes(url) && /isn't the file whose checksum stands in tests\/outside-helpers\.lock\. Find out why/.test(says(other)), says(other));
  const unknown = await run(0, { helpers: {} });
  ok('an address that isn\'t on the list is refused without asking it', ranNone(unknown) && asked === 0 && says(unknown).includes(`${url}, which isn't in tests/outside-helpers.lock`), says(unknown));
  // the workflows keep Deno's folder from one run to the next
  const kept = await Deno.makeTempDir({ prefix: 'helpers-kept-' });
  await run(0, { kept });
  const again = await run(Infinity, { kept });
  ok('a copy kept from an earlier run is used without asking, so a refusal can\'t matter', again.code === 0 && asked === 0, `exit ${again.code}, asked ${asked} times`);
  const changed = await run(Infinity, { kept, helpers: { [url]: await sha('something else') } });
  ok('…and it is held to the list\'s checksum too', ranNone(changed), says(changed));
  await Deno.remove(kept, { recursive: true });
  await server.shutdown();

  // the real list, and the three workflows that run the suites
  const loaded = new Set([...Deno.readDirSync(path('tests/presence'))].filter((e) => e.name.endsWith('.mjs')).flatMap((e) =>
    [...Deno.readTextFileSync(path(`tests/presence/${e.name}`)).matchAll(/^(?:(?:import|export|\}) *(?:[^/'"`\n]* from *)?|(?:[^/'"`\n]*[^/'"`\n.\w])?import *\( *)['"](https?:\/\/[^'"]+)/gm)].map((m) => m[1])));
  const listed = Object.keys(JSON.parse(Deno.readTextFileSync(path('tests/outside-helpers.lock'))).remote);
  ok('tests/outside-helpers.lock names exactly what the suites load from outside', loaded.size > 0 && [...loaded].sort().join() === listed.sort().join(), [...loaded].join(', '));
  const KEEPS = /- uses: actions\/cache@\S+ # v\S+\n {8}with:\n {10}path: ~\/\.cache\/deno\/remote\/https\/cdn\.jsdelivr\.net\n {10}key: test-helpers-\$\{\{ hashFiles\('tests\/outside-helpers\.lock'\) \}\}\n/;
  const running = [...Deno.readDirSync(path('.github/workflows'))].map((e) => e.name).filter((n) => /^ {8}run: bash scripts\/ci-pure-tests\.sh$/m.test(Deno.readTextFileSync(path(`.github/workflows/${n}`)))).sort();
  const forgets = running.filter((n) => { const wf = Deno.readTextFileSync(path(`.github/workflows/${n}`)); return !(wf.search(KEEPS) > 0 && wf.search(KEEPS) < wf.search(/^ {8}run: bash scripts\/ci-pure-tests\.sh$/m)); });
  ok('every workflow that runs the suites keeps them from one run to the next', running.length >= 3 && forgets.length === 0 && listed.every((u) => new URL(u).host === 'cdn.jsdelivr.net'), `${running.join(', ')}${forgets.length ? `; not in ${forgets.join(', ')}` : ''}`);
}

// Builder item 736: the evening run. A suite pinned at 10 am Pacific on Nov 22 that takes the UTC
// date for "today" passes in the morning, when London and Burbank share a day, and fails at 7:30 pm,
// when London is on Nov 23. One that asks for the studio's own day passes at both.
const LONDON_DAY = `import { pinClock } from './clock.mjs'; pinClock('2026-11-22T18:00:00Z');
const today = new Date().toISOString().slice(0, 10);
console.log((today === '2026-11-22' ? 'PASS' : 'FAIL') + '  the studio day is Nov 22 (' + today + ')');`;
const STUDIO_DAY = `import { pinClock } from './clock.mjs'; pinClock('2026-11-22T18:00:00Z');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const later = (pinClock(Date.parse('2026-11-22T18:01:00Z')), new Date().getTime() - Date.parse('2026-11-23T03:30:00Z'));
console.log((today === '2026-11-22' ? 'PASS' : 'FAIL') + '  the studio day is Nov 22 (' + today + ')');
console.log(((Deno.env.get('PINNED_AT') === 'evening' ? later === 60000 : true) ? 'PASS' : 'FAIL') + '  a later pin keeps its gap (' + later + ')');`;
{
  const morning = await sweep({ g_london_day: LONDON_DAY, h_studio_day: STUDIO_DAY });
  ok('at 10 am Pacific, a suite that takes London\'s day for the studio\'s passes, as it did unseen', morning.code === 0 && line(morning.log, 'PASS', 'g_london_day'));
  const list = '# the evening list\ng_london_day_test.mjs\nh_studio_day_test.mjs\n';
  const evening = await sweep({ g_london_day: LONDON_DAY, h_studio_day: STUDIO_DAY }, { env: { PINNED_AT: 'evening' }, list });
  ok('at 7:30 pm Pacific (PINNED_AT=evening) the same suite fails, and is named', evening.code === 1 && line(evening.log, 'FAIL', 'g_london_day') && /2026-11-23/.test(evening.log));
  ok('…while one that asks for the studio\'s day passes, its later pin a minute on as written', line(evening.log, 'PASS', 'h_studio_day'));
  ok('…and the run says what an evening-only failure means', /7:30 pm Pacific, when London is already on the next day/.test(evening.log));
  const missing = await sweep({ h_studio_day: STUDIO_DAY }, { list: 'h_studio_day_test.mjs\nnot_there_test.mjs\n' });
  ok('a list naming a suite that isn\'t there fails the run, so the list can\'t lose a suite quietly', missing.code === 1 && /^FAIL  tests\/presence\/not_there_test\.mjs \(named in/m.test(missing.log));
}
const EVENING_LIST = Deno.readTextFileSync(path('scripts/evening-suites.txt')).split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
const notThere = EVENING_LIST.filter((n) => { try { Deno.statSync(path(`tests/presence/${n}`)); return false; } catch { return true; } });
ok('scripts/evening-suites.txt names suites that exist, money, reminders, bookings and publishing among them', EVENING_LIST.length >= 30 && notThere.length === 0
  && ['money_slips_236_test.mjs', 'sales_reminders_222_test.mjs', 'booking_fixes_dec_13_test.mjs', 'scheduled_publish_588_test.mjs'].every((n) => EVENING_LIST.includes(n)), notThere.join(', '));
const CI = Deno.readTextFileSync(path('.github/workflows/ci.yml'));
ok('ci.yml runs the evening list at 7:30 pm Pacific on every pull request', /PINNED_AT: evening\n\s+PURE_LIST: scripts\/evening-suites\.txt\n\s+run: bash scripts\/ci-pure-tests\.sh/.test(CI));

// The 19 suites the review found, each held to its own last line: a failed check exits 1.
const NINETEEN = ['agency_orchestration', 'commerce', 'concierge_conversation', 'concierge_optimization',
  'connected_intelligence', 'connected_reads', 'connected', 'connected_validation', 'connected_writes', 'enterprise',
  'industry', 'industry_validation', 'marketplace', 'operations', 'optimization_judgment', 'pack_expansion',
  'platform_invariants', 'platform_spine', 'restaurant_pack'];
const quiet = NINETEEN.filter((n) => {
  let src = '';
  try { src = Deno.readTextFileSync(path(`tests/presence/${n}_test.mjs`)); } catch { return false; }
  return !/if \(passed !== results\.length\) \{[^\n]*Deno\.exit\(1\); \}/.test(src);
});
ok('the 19 suites that printed FAIL and exited 0 now exit 1 on a failed check', quiet.length === 0, quiet.join(', '));

// The suites that ran nowhere are gone: four that needed the old staging project, the smoke suite
// that defaulted to production, and one that tested code no page has any more.
const gone = ['tests/presence/admin_test.mjs', 'tests/presence/pipeline_test.mjs', 'tests/presence/room_test.mjs',
  'tests/presence/service_test.mjs', 'tests/smoke/smoke_test.ts', 'tests/presence/publish_diff_test.mjs'];
const still = gone.filter((p) => { try { Deno.statSync(path(p)); return true; } catch { return false; } });
ok('the suites that ran nowhere, or tested code no page has, are gone', still.length === 0, still.join(', '));

const passed = results.filter((r) => r.p).length;
console.log(`\n════ PURE SWEEP: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
