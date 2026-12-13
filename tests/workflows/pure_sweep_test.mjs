// ── Builder item 753: the pure sweep can't count a failed check, or a suite that ran nothing, as a pass ──
//   deno run --allow-read --allow-write --allow-run --allow-env tests/workflows/pure_sweep_test.mjs
// Runs the real sweep, scripts/ci-pure-tests.sh, on stand-in suites in a folder of their own:
//   · a suite that prints "FAIL" and then ends normally (19 suites did that until Dec 13, 405
//     checks that could never fail) fails the sweep and is named;
//   · a suite that says it needs a real database and was "(skipped)" is counted as a skip, not a
//     pass (12 such suites were counted as passed);
//   · a suite that passes, one that exits 1, and one whose pure checks pass before an
//     "integration tiers skipped" note are counted as they always were.
// Then it holds the 19 suites to their own last line, so none can print FAIL and exit 0 again.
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
async function sweep(suites) {
  const dir = await Deno.makeTempDir({ prefix: 'pure-sweep-' });
  try {
    await Deno.mkdir(`${dir}/tests/presence`, { recursive: true });
    for (const [name, body] of Object.entries(suites)) await Deno.writeTextFile(`${dir}/tests/presence/${name}_test.mjs`, body);
    const out = await new Deno.Command('bash', { args: [SWEEP], cwd: dir, env: { DENO, TIME_TRAVEL_DAYS: '' }, stdout: 'piped', stderr: 'piped' }).output();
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
