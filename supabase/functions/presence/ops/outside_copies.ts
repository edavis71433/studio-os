// ── The daily outside copy and the nightly full test run, watched (builder item 754) ─────────
// Two things run at GitHub and told nobody when they stopped: the daily encrypted copy of the
// database (.github/workflows/database-copy.yml) and the nightly run of every browser test
// (e2e.yml). Health said "The database is backed up every day" whatever had happened, and the
// nightly run was red six nights in December before anyone looked.
// The repository is public, so once an hour the job that already keeps the other outside answers
// (ops/outside_reads.ts) asks GitHub for main's own last few runs of each, with no key, and keeps what
// it learned beside them on the platform's one ops row (presence_ops_state.outside_reads.github).
// A run started by hand on main counts like a scheduled one.
//   - Builder item 1210: the daily copy of the uploaded files (storage-copy.yml) goes by the same rules, and keeps
//     what it learned beside the others (presence_ops_state.outside_reads.files).
//   - A copy more than COPY_LATE_HOURS old is one alarm for the platform's own people: a row in
//     Needs you (so on the bell) and one email. The next good copy clears it.
//   - A red nightly run, and GitHub not answering, show on the Health page only.
//   - Builder item 952: once a week a copy is loaded into a scratch database and checked
//     (restore-rehearsal.yml). Health says when one last passed, and warns after PROOF_LATE_DAYS
//     without a pass. Builder item 1024: before the first one the same days count from the first try,
//     or from the first look when there was none, so tries that fail week after week warn too.
// GitHub allows 60 of these reads an hour from one address, and the server shares its address with
// others, so a read is sometimes refused. A refused read is "can't tell": it never says all is
// well, never raises the alarm, and never takes back what a good read said.
// Nothing here decides /system/health or /status (routes/system.ts judgeHealth reads only the
// database's counts), starts a copy or a run, or touches a customer's data.
import { fetchT } from '../../_shared/fetch_t.ts';
import { readOpsState, writeOpsState } from '../lib/ops_state.ts';
import { lazyRoutes } from '../lib/lazy.ts';
import { runOutsideReads } from './outside_reads.ts';
const { tellPlatform } = lazyRoutes(() => import('./hosting_watch.ts'));   // builder item 761: loaded when there is something to tell
const { alarmEmail } = lazyRoutes(() => import('./copy_alarms.ts'));   // builder item 1210: the job's words, so Health doesn't load them

const RUNS = 'https://api.github.com/repos/edavis71433/studio-os/actions/workflows/';
export const COPY_RUNS_URL = `${RUNS}database-copy.yml/runs?branch=main&event=schedule&per_page=5`;
export const COPY_BY_HAND_URL = `${RUNS}database-copy.yml/runs?branch=main&event=workflow_dispatch&per_page=5`;
export const FILES_RUNS_URL = `${RUNS}storage-copy.yml/runs?branch=main&event=schedule&per_page=5`;
export const FILES_BY_HAND_URL = `${RUNS}storage-copy.yml/runs?branch=main&event=workflow_dispatch&per_page=5`;
export const NIGHTLY_RUNS_URL = `${RUNS}e2e.yml/runs?branch=main&event=schedule&per_page=5`;
export const PROOF_RUNS_URL = `${RUNS}restore-rehearsal.yml/runs?branch=main&event=schedule&per_page=5`;
export const PROOF_BY_HAND_URL = `${RUNS}restore-rehearsal.yml/runs?branch=main&event=workflow_dispatch&per_page=5`;
const HOUR = 3_600_000;
/** A copy older than this is late. One is made daily, but GitHub starts it when it can: among the first 22, all good,
 *  the longest gap was 35.4 hours. A limit of 36 would soon go off with nothing wrong. The copy of the uploaded files
 *  starts half an hour after it, and in its first 26 days its longest gap was 30.3. */
export const COPY_LATE_HOURS = 48;
/** Ask once an hour. The hourly job can start a few minutes earlier in its hour than the last one did. */
export const GITHUB_EVERY_MS = HOUR - 10 * 60_000;
/** With no good read for this long, Health says it can't tell. */
export const GITHUB_STALE_MS = 3 * HOUR;
/** The nightly run is daily too. With none finished in this long, Health says so. */
export const NIGHTLY_LATE_HOURS = 48;
/** A copy is loaded and checked every week. This many days without one passing, Health warns: one week, and three days for a late start. */
export const PROOF_LATE_DAYS = 10;

/** `stopped`: ended before it was done, by hand or by its own time limit. GitHub calls both "cancelled". */
interface Run { at: string; ok: boolean; stopped?: boolean }
/** What is kept. `copy_read_at`, `nightly_read_at` and `proof_read_at` are the last GOOD reads; `tried_at` is the last try. */
export interface GithubKept {
  tried_at: string;
  copy_read_at: string | null;
  /** when the newest good copy was made; null when no good one has been seen */
  copy_at: string | null;
  /** no good copy among the last runs read: the newest good one is older than this */
  copy_before: string | null;
  nightly_read_at: string | null;
  nightly: Run | null;
  /** the alarm, on from a good read that shows a late copy until a good read that shows a new one: the good copy
   *  before the gap ('none' when none is known). A refused read never turns it on or off. */
  alarm: string | null;
  /** the platform was emailed about this alarm */
  emailed: boolean;
  proof_read_at: string | null;
  /** when a copy was last loaded and checked with every check passing; null when none is known to have passed */
  proved_at: string | null;
  /** the newest finished try, passed or not */
  proof: Run | null;
  /** a pass has been due since: the first try known, or the first good read when that came before any try */
  proof_since: string | null;
}
const EMPTY: GithubKept = { tried_at: '', copy_read_at: null, copy_at: null, copy_before: null, nightly_read_at: null, nightly: null, alarm: null, emailed: false, proof_read_at: null, proved_at: null, proof: null, proof_since: null };
const time = (v: unknown): number => Date.parse(String(v ?? ''));
const day = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/** GitHub's answer as main's own finished runs, scheduled or started by hand, newest first; null when it isn't one, or
 *  lists none (a workflow that was renamed or switched off answers with an empty list, which says nothing about the
 *  copies). With `noneIsAnswer` an empty list is one: no run was ever started that way. Pure. */
export function finishedRuns(json: unknown, noneIsAnswer = false): Run[] | null {
  const all = json && typeof json === 'object' ? (json as { workflow_runs?: unknown }).workflow_runs : null;
  if (!Array.isArray(all)) return null;
  const list = all.filter((r) => r && typeof r === 'object' && r.head_branch === 'main' && (r.event === 'schedule' || r.event === 'workflow_dispatch'));
  if (!list.length && !noneIsAnswer) return null;
  const runs = list.filter((r) => r.status === 'completed' && r.conclusion !== 'skipped')
    .map((r) => ({ at: String(r.run_started_at || r.created_at || ''), ok: r.conclusion === 'success', ...(r.conclusion === 'cancelled' ? { stopped: true } : {}) })).filter((r) => Number.isFinite(time(r.at)));
  return runs.sort((a, b) => time(b.at) - time(a.at));
}

/** The kept facts, if the value is one. Pure. */
export function keptGithub(outside: unknown): GithubKept {
  const g = outside && typeof outside === 'object' ? (outside as { github?: unknown }).github : null;
  if (!g || typeof g !== 'object') return { ...EMPTY };
  const r = g as Record<string, unknown>;
  const run = (v: unknown): Run | null => { const n = v as Record<string, unknown> | null; return n && typeof n === 'object' && day(n.at) ? { at: String(n.at), ok: n.ok === true, ...(n.stopped === true ? { stopped: true } : {}) } : null; };
  return { tried_at: day(r.tried_at) || '', copy_read_at: day(r.copy_read_at), copy_at: day(r.copy_at), copy_before: day(r.copy_before),
    nightly_read_at: day(r.nightly_read_at), nightly: run(r.nightly), alarm: typeof r.alarm === 'string' ? r.alarm : null, emailed: r.emailed === true,
    proof_read_at: day(r.proof_read_at), proved_at: day(r.proved_at), proof: run(r.proof), proof_since: day(r.proof_since) };
}

/** Builder item 1210: what is kept about the copy of the uploaded files. Pure. */
export const filesKept = (outside: unknown): GithubKept => keptGithub({ github: outside && typeof outside === 'object' ? (outside as { files?: unknown }).files : null });

/** What is known after this hour's reads. A list that is null (refused, or no answer) changes nothing it would
 *  have told us, so an old fact keeps its own old time, and the alarm stays as it was. Pure. */
export function learn(prev: GithubKept, copies: Run[] | null, nightly: Run[] | null, nowIso: string, proofs: Run[] | null = null): GithubKept {
  const next: GithubKept = { ...prev, tried_at: nowIso };
  if (copies) {
    const good = copies.find((r) => r.ok), older = prev.copy_at;
    next.copy_read_at = nowIso;
    next.copy_at = good && (!older || time(good.at) > time(older)) ? good.at : older;
    next.copy_before = next.copy_at ? null : copies.length ? copies[copies.length - 1].at : prev.copy_before;
    const late = copyLate(next, nowIso), gap = next.copy_at || 'none';
    if (late === false) { next.alarm = null; next.emailed = false; }
    else if (late === true && next.alarm !== gap) { next.alarm = gap; next.emailed = false; }
  }
  if (nightly) { next.nightly_read_at = nowIso; if (nightly.length) next.nightly = nightly[0]; }
  if (proofs) {   // builder item 952: a pass older than the few runs listed is still remembered
    const good = proofs.find((r) => r.ok);
    next.proof_read_at = nowIso;
    if (good && (!prev.proved_at || time(good.at) > time(prev.proved_at))) next.proved_at = good.at;
    if (proofs.length) next.proof = proofs[0];
    next.proof_since = [prev.proof_since || nowIso, ...proofs.map((r) => r.at)].sort((a, b) => time(a) - time(b))[0];
  }
  return next;
}

const hoursSince = (at: string | null, nowIso: string): number | null => (at ? (time(nowIso) - time(at)) / HOUR : null);
/** Is the newest good copy late, by what is known? Null: it can't be told (no good read lately). Pure. */
export function copyLate(k: GithubKept, nowIso: string): boolean | null {
  if (!k.copy_read_at || time(nowIso) - time(k.copy_read_at) > GITHUB_STALE_MS) return null;
  const age = hoursSince(k.copy_at || k.copy_before, nowIso);
  return age === null ? null : age > COPY_LATE_HOURS ? true : k.copy_at ? false : null;   // every run read failed, all within the time: not late yet, and not well either
}

export const ZONE = 'America/Los_Angeles';
export const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: ZONE }) + ' Pacific';
const ago = (iso: string, nowIso: string) => { const h = Math.floor(hoursSince(iso, nowIso) || 0); return h < 1 ? 'less than an hour ago' : h < 48 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.floor(h / 24)} days ago`; };

/** What each daily copy is a copy of, as its words say it. */
type Copied = 'the database' | 'the uploaded files';

/** The alarm's words while it is on, else null. Pure. */
export function lateCopyWords(k: GithubKept, nowIso: string, of: Copied = 'the database'): { headline: string; body: string } | null {
  if (!k.alarm) return null;
  return { headline: k.copy_at ? `No outside copy of ${of} since ${when(k.copy_at)}` : `No outside copy of ${of} has worked lately`,
    body: `A copy is made every day and kept outside Supabase. ${k.copy_at ? `The newest good one is from ${ago(k.copy_at, nowIso)}.` : 'None of the last few runs worked.'} Open the runs at GitHub to see why. This clears by itself when a good copy lands.` };
}

/** The Needs you row while the alarm is on (agency/needs_you.ts), one for each time the copies stop. Pure. */
export function lateCopyRow(k: GithubKept): { gap: string; what: string } | null {
  if (!k.alarm) return null;
  return { gap: k.alarm, what: k.copy_at ? `no outside copy of its database since ${when(k.copy_at)}` : 'its last few outside database copies all failed' };
}

export interface GithubHealth { copy: { state: 'ok' | 'attention' | 'unknown'; words: string }; nightly: { state: 'ok' | 'attention' | 'unknown'; words: string }; proof: { state: 'ok' | 'attention' | 'unknown' | 'none'; words: string } }
/** The newest try and how it ended, when it didn't pass and none has since; else ''. Pure. */
const lastTry = (k: GithubKept): string => (k.proof && !k.proof.ok && (!k.proved_at || time(k.proof.at) > time(k.proved_at)) ? `last try, on ${when(k.proof.at)}, ${k.proof.stopped ? 'was stopped before it finished' : 'failed'}` : '');
/** When a copy was last loaded into a database and checked (builder item 952). "none" is before the first pass:
 *  said plainly, and no alarm until one has been due for PROOF_LATE_DAYS (builder item 1024). Pure. */
export function proofHealth(k: GithubKept, nowIso: string): GithubHealth['proof'] {
  const passed = k.proved_at, last = lastTry(k), late = (hoursSince(passed || k.proof_since, nowIso) || 0) > PROOF_LATE_DAYS * 24;
  if (!k.proof_read_at || time(nowIso) - time(k.proof_read_at) > GITHUB_STALE_MS) {
    return { state: 'unknown', words: `Can’t tell when a copy was last loaded into a database and checked: GitHub hasn’t answered ${k.proof_read_at ? `since ${when(k.proof_read_at)}` : 'yet'}.${passed ? ` The last one known was on ${when(passed)}.` : ''}` };
  }
  if (!passed) return { state: late ? 'attention' : 'none', words: `No copy has been loaded into a database and checked yet${last ? `: the ${last}` : ''}.${late ? ' One is due every week.' : ''}` };
  const since = last ? ` The ${last}.` : '';
  if (late) return { state: 'attention', words: `No copy has been loaded into a database and checked since ${when(passed)}, ${ago(passed, nowIso)}. One is due every week.${since}` };
  return { state: 'ok', words: `A copy was last loaded into a database and checked on ${when(passed)}.${since}` };
}

/** Health's lines, always with a time, never "all is well" on an old answer. Pure. */
export function githubHealth(k: GithubKept, nowIso: string): GithubHealth {
  const copy = copyHealth(k, nowIso);
  const fresh = !!k.nightly_read_at && time(nowIso) - time(k.nightly_read_at) <= GITHUB_STALE_MS, n = k.nightly;
  const nightly: GithubHealth['nightly'] = !fresh || !n ? { state: 'unknown', words: fresh ? 'Can’t tell: GitHub lists no finished nightly test run.' : `Can’t tell how the nightly test run went: ${since(k.nightly_read_at)}.` }
    : !n.ok ? { state: 'attention', words: `The nightly test run of ${when(n.at)} failed.` }
    : (hoursSince(n.at, nowIso) || 0) > NIGHTLY_LATE_HOURS ? { state: 'attention', words: `The nightly test run last finished on ${when(n.at)}. One is due every night.` }
    : { state: 'ok', words: `The nightly test run of ${when(n.at)} passed.` };
  return { copy, nightly, proof: proofHealth(k, nowIso) };
}

const since = (at: string | null) => (at ? `GitHub hasn’t answered since ${when(at)}` : 'GitHub hasn’t answered yet');
/** Health's line about one daily copy: the database's, or the uploaded files' (builder item 1210). Pure. */
export function copyHealth(k: GithubKept, nowIso: string, of: Copied = 'the database'): GithubHealth['copy'] {
  const late = copyLate(k, nowIso);
  return late === true ? { state: 'attention', words: k.copy_at ? `The newest outside copy of ${of} is from ${when(k.copy_at)}, ${ago(k.copy_at, nowIso)}. One is due every day.` : `None of the last few outside copies of ${of} worked. One is due every day.` }
    : late === false ? { state: 'ok', words: `The newest outside copy of ${of} is from ${when(k.copy_at!)}.` }
    : { state: 'unknown', words: k.copy_read_at && time(nowIso) - time(k.copy_read_at) <= GITHUB_STALE_MS ? `The last few outside copies of ${of} didn’t work.` : `Can’t tell whether the outside copy of ${of} is up to date: ${since(k.copy_read_at)}.${k.copy_at ? ` The newest one known is from ${when(k.copy_at)}.` : ''}` };
}

/** One list of runs, or null when GitHub refused, failed or took over 8 seconds. No key is sent. */
async function readRuns(url: string, noneIsAnswer = false): Promise<Run[] | null> {
  try {
    const r = await fetchT(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'health-check' } }, 8000);
    if (!r.ok) { await r.body?.cancel(); return null; }
    return finishedRuns(await r.json(), noneIsAnswer);
  } catch { return null; }
}
/** The calls out; tests swap them. */
export const copyDeps = { readRuns, tell: tellPlatform };

/** One workflow's runs, newest first: the scheduled ones, and the ones started by hand too when the scheduled ones
 *  alone don't say all is well. One read an hour while they do. Null when GitHub didn't answer. */
async function ownRuns(scheduled: string, byHand: string, allIsWell: (runs: Run[]) => boolean, noneIsAnswer = false): Promise<Run[] | null> {
  const runs = await copyDeps.readRuns(scheduled, noneIsAnswer);
  if (!runs || allIsWell(runs)) return runs;
  const more = await copyDeps.readRuns(byHand, true);
  return more && [...runs, ...more].sort((a, b) => time(b.at) - time(a.at));
}

/** Once an hour, from the outside_reads chore: ask, keep, and email the platform once for each late copy. `askFiles`
 *  asks about the copy of the uploaded files at the same time (builder item 1210); the chore always hands it over.
 *  Counts only, none of them a word the job's own check reads as a failure. Never throws. */
export async function runGithubWatch(nowIso = new Date().toISOString(), given?: { outside_reads?: unknown } | null, askFiles?: (prev: GithubKept) => Promise<Run[] | null>): Promise<{ github_read?: number; github_refused?: number; github_told?: number; skipped_github_not_due?: true }> {
  try {
    const row = given === undefined ? await readOpsState('outside_reads') : given;
    if (!row) return {};
    const was = row.outside_reads, prev = keptGithub(was);
    if (prev.tried_at && time(nowIso) - time(prev.tried_at) < GITHUB_EVERY_MS) return { skipped_github_not_due: true };
    const filesWere = filesKept(was), filesP = askFiles?.(filesWere);
    const inTime = (runs: Run[]) => copyLate(learn(prev, runs, null, nowIso), nowIso) === false;
    const proved = (runs: Run[]) => { const k = learn(prev, null, null, nowIso, runs); return proofHealth(k, nowIso).state === 'ok' && !lastTry(k); };
    const [copies, nightly, proofs] = await Promise.all([ownRuns(COPY_RUNS_URL, COPY_BY_HAND_URL, inTime), copyDeps.readRuns(NIGHTLY_RUNS_URL), ownRuns(PROOF_RUNS_URL, PROOF_BY_HAND_URL, proved, true)]);
    const next = learn(prev, copies, nightly, nowIso, proofs);
    // one email for each alarm, marked before it is sent: one that couldn't be remembered would go again every hour
    const files = filesP ? learn(filesWere, await filesP, null, nowIso) : null, words = await alarmEmail(next, files, nowIso);
    const kept = await keepGithub(was, words ? marked(next) : next, files && words ? marked(files) : files);
    let told = 0;
    if (words && kept) {
      if (await copyDeps.tell(words.headline, words.html).catch(() => false)) told = 1;
      else await keepGithub(was, next, files);   // it didn't go: the next hour tries again
    }
    const refused = [copies, nightly, proofs].filter((x) => !x).length;
    return { github_read: 3 - refused, ...(refused ? { github_refused: refused } : {}), ...(told ? { github_told: told } : {}) };
  } catch { return {}; }
}

/** An alarm that is on has had its email. */
const marked = (k: GithubKept): GithubKept => (k.alarm ? { ...k, emailed: true } : k);

/** Write these facts beside what the column held (the host's and the photo library's answers), and the uploaded files'
 *  when they were asked about. */
function keepGithub(was: unknown, k: GithubKept, files: GithubKept | null = null): Promise<boolean> {
  return writeOpsState({ outside_reads: { ...(was && typeof was === 'object' ? was as Record<string, unknown> : {}), github: k, ...(files ? { files } : {}) } }).catch(() => false);
}

/** The hourly outside_reads chore: the once-a-day answers, then GitHub's, from one read of the row (the first step
 *  leaves in it what it wrote). Never throws. */
export async function runOutsideChore(nowIso = new Date().toISOString()): Promise<Record<string, number | boolean>> {
  const row = await readOpsState('outside_reads').catch(() => null);
  const daily = await runOutsideReads(nowIso, row);
  let files: Run[] | null | undefined;   // builder item 1210: left out when nothing was due, null when GitHub didn't answer
  const github = await runGithubWatch(nowIso, row, async (prev) => files = await ownRuns(FILES_RUNS_URL, FILES_BY_HAND_URL, (runs) => copyLate(learn(prev, runs, null, nowIso), nowIso) === false));
  return { ...daily, ...github, ...(files === undefined ? {} : files ? { files_read: 1 } : { files_refused: 1 }) };
}
