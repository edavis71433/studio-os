// ── Every database change writes its number down (builder item 420) ─────────────────
// Database changes reach production by hand, from apply packs, and nothing recorded which
// ran. From 0260 on, each migration and each apply pack ends by writing its own number
// into presence_change_ledger; the server knows the newest change it was written with
// (lib/schema_ledger.ts); the health answer and the Health page compare the two; and the
// release refuses to go out while production's ledger doesn't have the code's newest
// (deploy.yml; tests/workflows/deploy_gate_test.mjs runs that step). The rehearsal on every
// pull request runs all of it on a real scratch database (scripts/rehearse-changes.sh).
// Here: the rules every new change must keep, and the Health page's words. One of them (builder item
// 881): undoing a change takes its number out again, or the next release takes it as still in place.
//   deno run --allow-read tests/presence/change_ledger_420_test.mjs
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const FIRST = 260;

const { CODE_NEWEST_CHANGE, changesArea } = await import('../../supabase/functions/presence/lib/schema_ledger.ts');

// ═══ 1. The numbers line up ═══
const migrations = [...Deno.readDirSync(new URL('supabase/migrations/', ROOT))].map((e) => e.name).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
const packs = [...Deno.readDirSync(new URL('docs/presence/', ROOT))].map((e) => e.name).filter((f) => /^APPLY-\d{4}-prod\.sql$/.test(f)).sort();
const num = (f) => Number(f.match(/(\d{4})/)[1]);
const newest = Math.max(...migrations.map(num));
// The changes production had before the ledger existed, as APPLY-0260 writes them down. They
// predate the ledger, so they don't write themselves; some arrive in files from other pull
// requests after this one (0265 to 0267 ran on Nov 22 from a pull request still open).
const p260 = read('docs/presence/APPLY-0260-prod.sql');
const backfill = p260.slice(p260.indexOf('-- BACKFILL-LIST-START'), p260.indexOf('-- BACKFILL-LIST-END'));
const listed = [...backfill.matchAll(/\((\d+), '([a-z0-9_-]*)', 'backfill'\)/g)].map((m) => Number(m[1]));
const backfilled = new Set(listed);
const files = new Set(migrations.map(num));
ok('the code\'s newest change is at least the newest migration (raise CODE_NEWEST_CHANGE with each new one)', CODE_NEWEST_CHANGE >= newest, `code ${CODE_NEWEST_CHANGE}, newest migration ${newest}`);
ok('…and names a change that is a file here or already on production (backfilled)', files.has(CODE_NEWEST_CHANGE) || backfilled.has(CODE_NEWEST_CHANGE), String(CODE_NEWEST_CHANGE));

// A statement outside comments: the line, with -- comments dropped.
const statements = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '').trim()).filter(Boolean);
const note = (n) => new RegExp(`^select public\\.presence_ledger_note\\(${n}, '[a-z0-9_]+'\\);$`);
for (const f of migrations.filter((m) => num(m) >= FIRST && !backfilled.has(num(m)))) {
  const s = statements(read(`supabase/migrations/${f}`));
  ok(`${f} ends by writing its own number down`, note(num(f)).test(s[s.length - 1] || ''), s[s.length - 1]);
  ok(`${f} has an apply pack`, packs.includes(`APPLY-${f.slice(0, 4)}-prod.sql`));
}
// 0265 to 0267 too: their numbers are there from APPLY-0260, but after an undo the release asks for their packs (item 881)
for (const f of packs.filter((p) => num(p) >= FIRST)) {
  const s = statements(read(`docs/presence/${f}`));
  ok(`${f} writes its own number down, outside a comment`, s.some((l) => note(num(f)).test(l)));
  ok(`${f} names its migration`, migrations.some((m) => m.startsWith(`${f.slice(6, 10)}_`)) && read(`docs/presence/${f}`).includes(`Covers: supabase/migrations/${f.slice(6, 10)}_`));
}

// ═══ 2. Undoing a change takes its number out (builder item 881) ═══
// An undo is written in a comment, in the migration, the pack or both: its heading says rollback or undo, and it runs
// to a bare "--", a ruled line or the end of the comments. A person runs it by hand, so it has to be right as written.
const undos = (sql) => {
  const L = sql.split('\n'), out = [];
  for (let i = 0; i < L.length; i++) {
    if (!/^--\s*(rollback|undo)\b(?![.-]| functions)/i.test(L[i])) continue;   // not a line that goes on about rollback.yml
    let j = i + 1; while (/^--\s*\S/.test(L[j] || '') && !/^--\s*[=-]{4,}/.test(L[j])) j++;
    out.push(L.slice(i, j).map((l) => l.replace(/^--/, '')).join('\n')); i = j - 1;
  }
  return out;
};
// The few that leave the number where it is, and why. Anything new here needs a reason as good.
const STAYS = {
  292: 'it withdrew documents once, and nothing is taken back', 302: 'it withdrew documents once, and nothing is taken back',
  555: 'a kind of notice, which may stay on the list', 590: 'it put photo sizes right, and the old ones were wrong',
  576: 'its tables come back by hand, and asking for the pack again would drop them',
};
const RUNS = /^\s*(alter|create|drop|grant|revoke|delete|update|insert|truncate)\b.*;/im;   // a line that is a statement, not words
const TAKES = /delete from public\.presence_change_ledger where number = (\d+);/g, four = (n) => String(n).padStart(4, '0');
/** What is wrong with a change's undo, or nothing. */
function undoFault(undo, n) {
  const took = [...undo.matchAll(TAKES)], words = undo.replace(TAKES, '');
  if (n === FIRST) return /drop table if exists public\.presence_change_ledger;/.test(undo) && words.includes('every number goes with the ledger') ? '' : 'has to drop the ledger, and say every number goes with it';
  if (STAYS[n]) return !took.length && /its number (stays )?in the change ledger/i.test(words) ? '' : `leaves its number in the ledger (${STAYS[n]}), so it has to say so, and not take it out`;
  if (!took.length) return `leaves ${four(n)} in the ledger. Its last line has to be: delete from public.presence_change_ledger where number = ${n};   -- takes ${four(n)} out of the change ledger, so the next release stops and asks for it`;
  if (took.length > 1 || Number(took[0][1]) !== n) return `takes out ${took.map((m) => four(m[1])).join(' and ')}, and it has to be ${four(n)} alone`;
  if (RUNS.test(undo.slice(took[0].index + took[0][0].length))) return 'takes its number out before it is done: that line goes last';
  return /\bledger\b|number out|(next|later) release/i.test(words) ? '' : 'doesn\'t say in words what it does to its number';
}
// A list of allowed words (a constraint) that more than one change adds to: an older undo that writes it out as it was takes
// the later words off with its own. Their numbers stay in the ledger, so the undo has to name their packs, to run again after
// its own. One that leaves the list alone, or builds it from what is there, takes nothing of theirs.
const lists = new Map();
for (const f of migrations.filter((m) => num(m) >= FIRST)) for (const [, name] of statements(read(`supabase/migrations/${f}`)).join('\n').matchAll(/\badd constraint (\w+_check)\b/g)) lists.set(name, new Set([...(lists.get(name) || []), num(f)]));
/** The later changes to `n`'s lists that its undo takes with it and doesn't name, or nothing. */
function againFault(undo, n, on = lists) {
  if (/may stay on|pg_get_constraintdef|the way above builds it/.test(undo)) return '';
  const back = (name) => undo.includes(name) || /\blist\b/.test(undo);
  const named = new Set([...(undo.match(/\brun ([^.]*?) again too\b/)?.[1] || '').matchAll(/(\d{4})'s/g)].map((m) => Number(m[1])));
  const left = [...new Set([...on].filter(([name, c]) => c.has(n) && back(name)).flatMap(([, c]) => [...c].filter((m) => m > n && !named.has(m))))].sort((a, b) => a - b);
  return left.length ? `takes ${left.map(four).join(' and ')} off a list with its own, and has to say: after its own pack, run ${left.map((m) => `${four(m)}'s`).join(' and ')} again too` : '';
}
for (const f of migrations.filter((m) => num(m) >= FIRST)) {
  const n = num(f), p = `APPLY-${f.slice(0, 4)}-prod.sql`;
  const found = [[f, `supabase/migrations/${f}`], [p, `docs/presence/${p}`]].filter(([name]) => name === f || packs.includes(name)).flatMap(([name, at]) => undos(read(at)).map((u) => [name, u]));
  const packHasIt = (name, u) => name === f && u.includes(p) && !RUNS.test(u) && found.some(([other]) => other === p);   // a migration may send the reader to its pack
  const bad = found.filter(([name, u]) => !packHasIt(name, u)).flatMap(([name, u]) => [[name, undoFault(u, n)], [name, againFault(u, n)]]).filter(([, why]) => why).map(([name, why]) => `the undo in ${name} ${why}`);
  ok(`undoing ${four(n)} ${STAYS[n] ? 'leaves its number, and says so' : 'takes its number out of the ledger, and says so'}`, found.length > 0 && !bad.length, found.length ? bad.join('; ') : `${f} says nowhere how it is undone. If it can't be, say so, and that its number stays (STAYS)`);
}
ok('the ones that leave it are all still here', Object.keys(STAYS).every((n) => files.has(Number(n))));
{ // the rule itself, on made-up undos of a change 9001
  const own = 'delete from public.presence_change_ledger where number = 9001;', say = '   -- takes 9001 out of the change ledger', drop = '-- rollback: alter table public.a drop column if exists b;\n';
  const fault = (sql) => { const u = undos(sql); return u.length === 1 ? undoFault(u[0], 9001) : 'no undo found'; };
  ok('an undo that takes its own number out, last, and says so is taken, one line or many', fault(`${drop}--   ${own}${say}\n--\n-- the rest`) === '' && fault(`-- Undo: drop table if exists public.a; ${own} (its number leaves the ledger)\nselect 1;`) === '' && fault(`--  Rollback (only if ever needed):\n--    drop table if exists public.a;\n--    ${own}${say}\n-- =====`) === '');
  ok('…one that leaves it is refused, with the line to write', fault(`${drop}--\n-- the rest`).includes('leaves 9001 in the ledger. Its last line has to be: delete from public.presence_change_ledger where number = 9001;'));
  ok('…so is one that says it in words alone, and one whose line stands outside the undo', !!fault(`${drop}--   Take its number out of the ledger too.\n`) && fault(`${drop}--\n--   ${own}${say}\n`).startsWith('leaves 9001'));
  ok('…one that takes out another change\'s number, or a second one', fault(`${drop}--   delete from public.presence_change_ledger where number = 9000;${say}\n`).includes('takes out 9000') && fault(`${drop}--   ${own}${say}\n--   delete from public.presence_change_ledger where number = 9000;\n`).includes('9001 and 9000'));
  ok('…one that takes it out before it is done, and one that doesn\'t say what that line is for', fault(`-- rollback: ${own}${say}\n--   alter table public.a drop column if exists b;\n`).includes('goes last') && fault(`${drop}--   ${own}\n`).includes('in words') && fault(`${drop}--   ${own}   (or a later release goes out thinking it is there)\n`) === '');
  const on = new Map([['a_check', new Set([9001, 9002, 9004])], ['b_check', new Set([9000, 9003])]]), again = (words) => againFault(`-- rollback: put the list back as it was\n--   ${own}${say}\n${words}`, 9001, on);
  ok('an undo that puts a list back names every later change on that list, and no other', again('') === "takes 9002 and 9004 off a list with its own, and has to say: after its own pack, run 9002's and 9004's again too" && again("--   -- after its own pack, run 9002's again too. Its number stays.").startsWith('takes 9004 off') && again("--   -- after its own pack, run 9002's and 9004's again too, in that order.") === '');
  ok('…unless it leaves the list as it is, or builds it from what is there', again("--   (the kind 'x' may stay on the list)") === '' && again('--   do $$ … pg_get_constraintdef(c.oid) … end $$;') === '' && againFault('-- rollback: put a_check back as it was', 9004, on) === '' && againFault(drop, 9001, on) === '');
}

// ═══ 3. The ledger, the same in its migration and its pack ═══
const def = (sql, start, end) => { const i = sql.indexOf(start); return i < 0 ? '' : sql.slice(i, sql.indexOf(end, i) + end.length); };
const m260 = read('supabase/migrations/0260_change_ledger.sql');
const table = (s) => def(s, 'create table if not exists public.presence_change_ledger', ');');
const fn = (s) => def(s, 'create or replace function public.presence_ledger_note', '$$;');
ok('the ledger table is the same in 0260 and its pack', !!table(m260) && table(m260) === table(p260));
ok('presence_ledger_note is the same in 0260 and its pack', !!fn(m260) && fn(m260) === fn(p260));
for (const s of [m260, p260]) {
  ok('…only the service role may read, write or call it', s.includes('revoke all on table public.presence_change_ledger from public, anon, authenticated;') && s.includes('grant select, insert, update on table public.presence_change_ledger to service_role;') && s.includes('revoke all on function public.presence_ledger_note(int, text) from public, anon, authenticated;') && s.includes('alter table public.presence_change_ledger enable row level security;'));
}
ok('a second run counts the run and keeps the first time (on conflict)', /on conflict \(number\) do update\s+set last_at = now\(\), runs = l\.runs \+ 1/.test(fn(m260)));

// The backfill: what production had before the ledger, written once as "backfill".
ok('the pack backfills what production already had, each number once, never the fenced 0003 to 0005, never the ledger\'s own 0260 and 0261', listed.length >= 100 && new Set(listed).size === listed.length && listed.every((n) => n >= 0) && !listed.some((n) => (n >= 3 && n <= 5) || n === 260 || n === 261), `${listed.length} numbers`);
ok('…as read on production on Nov 22: through 0247, 0249 to 0255 and 0265 to 0267, never 0248', [0, 72, 73, 245, 246, 247, 249, 255, 265, 267].every((n) => backfilled.has(n)) && !backfilled.has(248) && !backfilled.has(256));
ok('…and a re-run adds nothing (on conflict do nothing)', /'backfill'\)[\s\S]*?on conflict \(number\) do nothing;/.test(backfill));

// ═══ 4. 0261: 0247's counts, plus the four new ones, in one trip ═══
const counts = (s) => def(s, 'create or replace function public.presence_health_counts()', '$$;');
const keys = (s) => [...counts(s).matchAll(/^\s+'([a-z0-9_]+)',/gm)].map((m) => m[1]);
const m247 = read('supabase/migrations/0247_health_counts.sql'), m261 = read('supabase/migrations/0261_crash_counts.sql'), p261 = read('docs/presence/APPLY-0261-prod.sql');
ok('presence_health_counts is the same in 0261 and its pack', !!counts(m261) && counts(m261) === counts(p261));
const added = keys(m261).filter((k) => !keys(m247).includes(k));
ok('0261 keeps every count 0247 had, and adds the crashes and the ledger', keys(m247).every((k) => keys(m261).includes(k)) && added.join() === 'crashes_1h,crashes_24h,ledger_newest,ledger_rows', added.join());
ok('…still read-only and for the service role only', /stable\s+as \$\$/.test(counts(m261)) && m261.includes('grant execute on function public.presence_health_counts() to service_role;'));

// ═══ 5. The Health page's words ═══
ok('no ledger yet: asks for 0260 and the packs after it', changesArea(null, 261).state === 'attention' && changesArea(null, 261).detail.includes('APPLY-0260'));
ok('behind: names both numbers and what to run', changesArea(259, 261).state === 'attention' && changesArea(259, 261).detail === 'The newest database change here is 0259; this code needs 0261. Run the apply packs after 0259, in order, then release.');
ok('level: calm', changesArea(261, 261).state === 'ok' && changesArea(261, 261).detail === 'Every database change this code needs is in, up to 0261.');
ok('ahead (a change applied before its release): calm, and says so', changesArea(262, 261).state === 'ok' && changesArea(262, 261).detail.includes('ahead of this code'));

const passed = results.filter((x) => x.p).length;
console.log(`\n════ CHANGE LEDGER (420): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
