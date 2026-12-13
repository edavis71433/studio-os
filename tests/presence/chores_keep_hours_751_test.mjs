// ── Builder item 751: chores that run "every 6 hours" or "once a day" keep their hours ────────
//   deno run --allow-read --allow-env tests/presence/chores_keep_hours_751_test.mjs
//
// Dec 13 review, report 06 #6 (00-all-findings.md F710; item 502 fell short): an hourly chore runs at the
// first tick of its hour, a few seconds to a few minutes in. The credits watch, the limits watch and the
// daily outside reads compared their full 6 or 24 hours with the last run, so a run that started a minute
// earlier in its hour than the last one waited a whole hour more, and each slipped an hour later every
// time (seen live). Now they allow ops/chore_cadence.ts SLOT_GRACE_MS. Not here: the Monday email and the
// monthly report's hour (commerce/lifecycle.ts, ops/monthly_report.ts), named in the hand-over note.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-13T18:00:00.000Z');
const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const C = await import(`${P}/ops/chore_cadence.ts`);
const H = 3_600_000;
const at = (iso) => Date.parse(iso);

if (typeof C.dueAgain !== 'function') ok('one rule for "due again" with a little grace (ops/chore_cadence.ts dueAgain)', false, 'not there');
else {
  ok('every 6 hours: last run at 00:00:45, this hour\'s first tick at 06:00:30 runs it (it waited for 07:00)', C.dueAgain('2026-12-13T00:00:45Z', 6 * H, at('2026-12-13T06:00:30Z')));
  ok('…but not at 05:00, an hour early', !C.dueAgain('2026-12-13T00:00:45Z', 6 * H, at('2026-12-13T05:00:30Z')));
  ok('once a day: yesterday 16:03, today 16:01 runs it', C.dueAgain('2026-12-12T16:03:00Z', 24 * H, at('2026-12-13T16:01:00Z')) && !C.dueAgain('2026-12-12T16:03:00Z', 24 * H, at('2026-12-13T15:01:00Z')));
  ok('never run, or a mark that can\'t be read: due', C.dueAgain(null, 6 * H, at('2026-12-13T06:00:00Z')) && C.dueAgain('nonsense', 6 * H, at('2026-12-13T06:00:00Z')));
  ok('the grace is under the spread of an hour: a chore can never run twice in one hour', C.SLOT_GRACE_MS > 15 * 60_000 && C.SLOT_GRACE_MS < 30 * 60_000);
}
{
  // the daily outside reads, driven: read yesterday at 16:04, today's tick at 16:02 reads again
  const O = await import(`${P}/ops/outside_reads.ts`);
  let asked = 0;
  O.outsideDeps.readNow = async (nowIso) => { asked++; return { at: nowIso, host: null, stock: null }; };
  db.reset({ presence_ops_state: [{ id: 1, outside_reads: { at: '2026-12-12T16:04:00.000Z', host: null, stock: null } }] });
  const r = await O.runOutsideReads('2026-12-13T16:02:00.000Z').catch((e) => ({ error: String(e) }));
  ok('the daily outside reads keep their hour: read again at 16:02 after 16:04 yesterday', asked === 1 && !r.skipped_not_due, JSON.stringify(r));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ CHORES KEEP THEIR HOURS (builder item 751): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
