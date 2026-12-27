// ── Every apply pack carries every statement of its migration (builder item 680) ──────────────
//   deno run --allow-read tests/presence/apply_packs_test.mjs
// Production changes through apply packs: docs/presence/APPLY-NNNN-prod.sql, which the coordinator
// runs, and which end by writing their number into the change ledger. The release gate compares
// the ledger with the code's newest change, so a pack that writes its number but leaves out one of
// its migration's statements passes the gate with production missing that statement. Until Dec 13
// each feature held its own pack to its migration with a test of its own, where one was written
// (report 07, ways to optimize: "a general pack check"). This holds all of them, from 0260 on.
//
// A statement counts as carried when the pack holds it word for word, once comments and spacing are
// set aside. A pack may add statements of its own (a guard, a `notify pgrst`, the ledger note).

import { allowedLists, schemaFromSql } from './schema_from_migrations.mjs';
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const norm = (s) => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
// Statements split on ; outside $tag$ bodies (function bodies hold semicolons of their own).
function statements(sql) {
  const out = [];
  let buf = '', tag = null;
  for (const part of sql.split(/(\$[a-z_]*\$)/)) {
    if (/^\$[a-z_]*\$$/.test(part)) { if (tag === null) tag = part; else if (tag === part) tag = null; buf += part; continue; }
    if (tag !== null) { buf += part; continue; }
    const bits = part.split(';');
    for (let i = 0; i < bits.length - 1; i++) { buf += bits[i]; if (buf.trim()) out.push(buf.trim()); buf = ''; }
    buf += bits[bits.length - 1];
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((s) => s.length >= 12);
}

// Differences made on purpose, each with its reason. Anything else missing from a pack fails.
// `skip` says which of the migration's statements the pack may write its own way.
const ON_PURPOSE = {
  '0266': { why: 'the pack takes the grants and turns row security on table by table, and only while the table is there: 0576 has since dropped two of the three', skip: (st) => /^revoke all on table public\.audit_leads, |^alter table public\.\w+ enable row level security$/.test(st) },
  '0270': { why: 'the migration writes the list of notice kinds out as it was then; the pack adds its three to the list it finds, so it also runs on a database where later changes have added theirs (builder item 1109)', skip: (st) => /^alter table public\.presence_plan_notices (drop|add) constraint (if exists )?presence_plan_notices_kind_check/.test(st) },
  '0339': { why: 'the keep-awake job was unscheduled by hand on production before the pack, which only notes it', skip: () => true },
  '0560': { why: 'the pack\'s check before the no-overlap rule also lists the clashing bookings; the migration only counts them', skip: (st) => st.startsWith('do $$') },
};

const migrations = [...Deno.readDirSync(new URL('supabase/migrations/', ROOT))].map((e) => e.name).filter((n) => /^\d{4}_.*\.sql$/.test(n)).sort();
const packs = new Set([...Deno.readDirSync(new URL('docs/presence/', ROOT))].map((e) => e.name));
let checked = 0;
const missing = [], notNoted = [], undo = [], button = [];
for (const file of migrations) {
  const n = file.slice(0, 4);
  if (Number(n) < 260) continue;
  const pack = `APPLY-${n}-prod.sql`;
  if (!packs.has(pack)) continue;
  checked++;
  const p = read(`docs/presence/${pack}`);
  const P = norm(p);
  // the pack writes its own number into the ledger, which the release gate reads
  if (!new RegExp(`select\\s+(public\\.)?presence_ledger_note\\(\\s*${Number(n)}\\s*,`, 'i').test(p) && Number(n) >= 293) notNoted.push(n);
  // Dec 21: an undo run while the new server is still up breaks it, and one that leaves its number in the ledger lets
  // a later release go out thinking the change is there. From 0650 on both are said, in the pack and the migration.
  if (Number(n) >= 650) for (const [name, sql] of [['pack', p], ['migration', read(`supabase/migrations/${file}`)]]) {
    const words = sql.replace(/\n--/g, ' ').replace(/\s+/g, ' ');
    if (!/old server back|server from before [^.]{1,60} goes back first/i.test(words) || !words.includes(`delete from public.presence_change_ledger where number = ${Number(n)};`)) undo.push(`${n} ${name}`);
    // Dec 22: deploy.yml ships main and nothing else, so an old server can't go back with it. The button is Rollback Functions
    if (/run deploy\.yml from/i.test(words) || !/rollback\.yml/.test(words) || !/rollback-production/.test(words)) button.push(`${n} ${name}`);
  }
  for (const st of statements(norm(read(`supabase/migrations/${file}`)))) {
    if (ON_PURPOSE[n]?.skip(st)) continue;
    if (!P.includes(st)) missing.push(`${n}: ${st.slice(0, 140)}`);
  }
}
ok(`every apply pack from 0260 on carries every statement of its migration (${checked} packs)`, checked >= 60 && missing.length === 0, missing.slice(0, 6).join(' | '));
ok('every pack from 0293 on writes its own number into the change ledger', notNoted.length === 0, notNoted.join(', '));
ok('every undo from 0650 on says to put the old server back first, and takes its number out of the ledger', undo.length === 0, undo.join(', '));
ok('…and names the button that can: Rollback Functions (rollback.yml), with rollback-production typed', button.length === 0, button.join(', '));

// Dec 27 (builder item 1109): a list of allowed words that a later change has added to. Written out as it was that day, the
// list leaves the later words out: the database refuses it while a row uses one, and forgets them when none does. A pack may
// have to run again on a database with every change in it, so it adds its own words to the list it finds there.
const changes = migrations.map((f) => [f.slice(0, 4), read(`supabase/migrations/${f}`)]).filter(([n]) => Number(n) >= 260);
const listFault = (n, sql, later) => {
  const own = [...sql.replace(/--[^\n]*/g, '').matchAll(/\badd constraint (\w+_check)\s+check \(\s*\(?\w+ in \(\s*'/g)].map((m) => m[1]);
  const named = own.flatMap((c) => later.filter(([m, s]) => m > n && new RegExp(`\\badd constraint ${c}\\b`).test(s.replace(/--[^\n]*/g, ''))).map(([m]) => m));
  return named.length ? `${n} writes out a list that ${[...new Set(named)].join(', ')} added to: build it from what is there, as 0705's does` : '';
};
const written = [...packs].filter((f) => /^APPLY-\d{4}-prod\.sql$/.test(f)).map((f) => [f.slice(6, 10), read(`docs/presence/${f}`)]).filter(([n]) => Number(n) >= 260).sort().map(([n, sql]) => listFault(n, sql, changes)).filter(Boolean);
ok('no pack writes out a list of allowed words that a later change has added to', written.length === 0, written.join('; '));
{ // the rule itself, on made-up packs
  const fixed = "alter table a drop constraint if exists a_kind_check;\nalter table a add constraint a_kind_check\n  check (kind in (\n 'one','two'));", built = "do $$ begin execute format('alter table a add constraint a_kind_check check (kind in (%s))', 'x'); end $$;";
  ok('…the rule sees one that does, and lets the last one on a list and one that builds it be', listFault('9001', fixed, [['9001', fixed], ['9002', built]]).startsWith('9001 writes out a list that 9002 added to') && listFault('9002', fixed, [['9001', fixed], ['9002', fixed]]) === '' && listFault('9001', built, [['9002', built]]) === '' && listFault('9001', fixed, [['9002', `-- ${built}`]]) === '');
}
{ // 0270's three kinds of notice, on the list as each change before it left it, and on the list as it is now
  const kinds = (...sql) => allowedLists(schemaFromSql(sql.map((s, i) => [`${i}.sql`, s])).tables)['presence_plan_notices.kind'] || [];
  const all = migrations.filter((f) => !/^000[345]_/.test(f)).map((f) => [f.slice(0, 4), read(`supabase/migrations/${f}`)]), upTo = (n) => all.filter(([m]) => m < n).map(([, s]) => s), pack = read('docs/presence/APPLY-0270-prod.sql');
  const first = kinds(...upTo('0270')), asMigration = kinds(...upTo('0271')), now = kinds(...upTo('9999'));
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  ok("0270's pack puts on the list what its migration does, and nothing else", first.length >= 40 && asMigration.length === first.length + 3 && same(kinds(...upTo('0270'), pack), asMigration), `${first.length}, ${asMigration.length}, ${kinds(...upTo('0270'), pack).length}`);
  ok(`…and run again, twice, on a database with every change it takes nothing off (${now.length} kinds)`, now.length >= 50 && same(kinds(...upTo('9999'), pack, pack), now), `lost ${now.filter((k) => !kinds(...upTo('9999'), pack, pack).includes(k)).join(', ')}`);
}
const stale = Object.keys(ON_PURPOSE).filter((n) => !packs.has(`APPLY-${n}-prod.sql`));
ok('each difference kept on purpose still has its pack', stale.length === 0, stale.join(', '));

// The newest migrations: a pack each, so nothing reaches production by hand
const newest = migrations.map((f) => f.slice(0, 4)).filter((n) => Number(n) >= 545);
const unpacked = newest.filter((n) => !packs.has(`APPLY-${n}-prod.sql`));
ok('every migration from 0545 on has its own apply pack', unpacked.length === 0, unpacked.join(', '));

const passed = results.filter((r) => r.p).length;
console.log(`\n════ APPLY PACKS: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
