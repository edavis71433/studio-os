// ── Each table's columns, and the values they take, as the migrations leave them (builder items 681, 885) ──
// Not a test itself (the sweep runs *_test.mjs only). Reads supabase/migrations in order and keeps,
// for each public table, its columns and whether each is NOT NULL and has a default, following
// create table, add/drop column, set/drop not null, set/drop default, drop table and rename. The
// three fenced migrations (0003 to 0005) never ran on production and are skipped, as the walls job
// skips them. Good enough for the shapes the server writes; not a SQL parser.
//
//   import { schemaFromMigrations } from './schema_from_migrations.mjs';
//   const S = schemaFromMigrations();   // S.presence_contacts.email => { notNull: true, hasDefault: true }
//
// A column of the table's primary key has key: true as well.
//
// Builder item 885: and each list a column is held to, `check (x in ('a', 'b'))` or
// `check (x = any (array['a', 'b']))`, under the rule's own name:
//   S.presence_contacts.came_in.lists => [{ name: 'presence_contacts_came_in_check', allowed: ['', 'import', 'prospect'] }]
// A rule is followed by its name, so one dropped and added again counts as it was last written. A
// rule written without a name gets the one Postgres gives it, so a later drop finds it. The rules a
// `do` block works out as it runs are followed too, in the shapes the migrations use (doBlock, below):
// every rule that says a word is dropped, and a list is rebuilt from the words in it now. A block that
// changes a table in some other way lands in `unread`, and strict_db_885_test.mjs fails until it is
// taught here: a list read wrong is worse than none. A length, a range or a rule across two columns is
// kept by name (`rules`) but is not a list, and the stand-in doesn't check it.
//
//   const { tables, rules, unread, views } = readMigrations();
//   schemaFromSql([['0001_x.sql', 'create table …;']])   // the same, from SQL given to it

const FENCED = new Set(['0003', '0004', '0005']);
const ident = (s) => String(s || '').replace(/"/g, '').replace(/^public\./i, '').toLowerCase();
const words = (s) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));   // the quoted ones

// A migration's statements: comments gone, spaces evened out, quoted text as written. A $$ body is taken out of its
// statement and handed over beside it (a function's is only made, never run; a do block's is run).
function statements(sql) {
  const out = []; let cur = '', body = '', at = 0;
  const end = () => { if (cur.trim()) out.push({ text: cur.trim(), body }); cur = ''; body = ''; };
  const next = /--[^\n]*|\/\*[\s\S]*?\*\/|'[^']*'|"[^"]*"|(\$[a-z_]*\$)([\s\S]*?)\1|;|\s+/gi;   // '' ends one quote and starts the next, which comes to the same
  for (let m; (m = next.exec(sql)); at = next.lastIndex) {
    cur += sql.slice(at, m.index);
    if (m[0] === ';') end();
    else if (m[0][0] === "'" || m[0][0] === '"') cur += m[0];
    else { if (m[1]) body += m[2]; if (!cur.endsWith(' ')) cur += ' '; }
  }
  cur += sql.slice(at); end();
  return out;
}

// Split on commas outside brackets and quotes.
function splitTop(text) {
  const out = []; let depth = 0, cur = '', q = '';
  for (const ch of text) {
    if (q) { cur += ch; if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"') q = ch; else if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

// What stands inside the bracket that opens at `at`, up to its own closing one.
function inside(text, at) {
  let depth = 0, q = '';
  for (let i = at; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === q) q = ''; } else if (ch === "'" || ch === '"') q = ch; else if (ch === '(') depth++; else if (ch === ')' && --depth === 0) return text.slice(at + 1, i);
  }
  return '';
}

// The same text, letter for letter, with quoted values and everything in brackets blanked: a word found in it is SQL's own.
function blanked(text) {
  let depth = 0, q = '', out = '';
  for (const ch of text) {
    if (q) { out += q === '"' && !depth ? ch : ' '; if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"') { q = ch; out += ch === '"' && !depth ? ch : ' '; continue; }
    if (ch === ')') depth--;
    out += depth ? ' ' : ch;
    if (ch === '(') depth++;
  }
  return out;
}

// A rule's words, its casts ('a'::text, array[…]::text[]) taken off.
function tokens(rule) {
  const t = [...rule.matchAll(/'(?:[^']|'')*'|"[^"]+"|::|\d+(?:\.\d+)?|\w+|\S/g)].map((m) => m[0]), out = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== '::') { out.push(t[i]); continue; }
    i++; if (/^(character|double|timestamp)$/i.test(t[i]) && /^(varying|precision)$/i.test(t[i + 1] || '')) i++;
    if (t[i + 1] === '(') i = t.indexOf(')', i);
    if (t[i + 1] === '[') i += 2;
  }
  return out;
}

/** The one column a rule holds to a list, and the list: `x in ('a', 'b')`, `x = any (array['a', 'b'])` or `x = 'a'`,
 *  alone or beside `x is null or` (a null passes a list anyway). Null for any other rule. Pure. */
export function listOf(rule) {
  const closes = (t, at) => { let d = 0; for (let i = at; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && --d === 0) return i; } return -1; };
  const bare = (t) => { while (t[0] === '(' && closes(t, 0) === t.length - 1) t = t.slice(1, -1); return t; };
  const split = (t, on) => { const out = [[]]; let d = 0; for (const x of t) { if (x === '(' || x === '[') d++; if (x === ')' || x === ']') d--; if (!d && x.toLowerCase() === on) out.push([]); else out.at(-1).push(x); } return out; };
  const says = (x, w) => String(x || '').toLowerCase() === w;
  const parts = split(bare(tokens(rule)), 'or').map(bare);
  const isNull = (p) => p.length === 3 && says(p[1], 'is') && says(p[2], 'null');
  const [p, ...more] = parts.filter((x) => !isNull(x));
  if (!p || more.length || parts.length > 2 || !/^("[^"]+"|[a-z_]\w*)$/i.test(p[0] || '') || parts.some((x) => isNull(x) && ident(x[0]) !== ident(p[0]))) return null;
  let values = null;
  if (says(p[1], 'in') && closes(p, 2) === p.length - 1) values = p.slice(3, -1);
  else if (p[1] === '=' && says(p[2], 'any')) { const a = bare(p.slice(3)); if (says(a[0], 'array') && a[1] === '[' && a.at(-1) === ']') values = a.slice(2, -1); }
  else if (p[1] === '=' && p.length === 3) values = [p[2]];
  const allowed = values && split(values, ',').map((v) => { const [x, ...rest] = bare(v); return rest.length || x === undefined ? undefined : x[0] === "'" ? x.slice(1, -1).replace(/''/g, "'") : /^\d/.test(x) ? Number(x) : /^(true|false)$/i.test(x) ? /^t/i.test(x) : undefined; });
  return allowed && allowed.length && !allowed.includes(undefined) ? { column: ident(p[0]), allowed } : null;
}

// The name Postgres gives a rule written without one: <table>_<column>_check, or <table>_check when it names no column or
// several, cut to 63 letters by shortening the longer part first, and a number after it when that name is taken.
function nameFor(table, cols, taken) {
  for (let n = 0; ; n++) {
    let a = table, b = cols.length === 1 ? cols[0] : '';
    const label = `check${n || ''}`, room = 63 - label.length - 1 - (b ? 1 : 0);
    while (a.length + b.length > room) { if (a.length > b.length) a = a.slice(0, -1); else b = b.slice(0, -1); }
    const name = `${a}${b ? `_${b}` : ''}_${label}`;
    if (!taken(name)) return name;
  }
}

/** What a run of migrations leaves: [[file name, its SQL], …], in order. Pure. */
export function schemaFromSql(files) {
  const S = {}, R = {}, unread = [], views = new Set();
  const taken = (name) => Object.values(R).some((r) => name in r);
  const addRule = (t, name, rule) => {
    const said = tokens(rule), cols = Object.keys(S[t]).filter((c) => said.some((w, i) => !/^['\d]/.test(w) && ident(w) === c && said[i + 1] !== '('));
    const n = name ? ident(name) : nameFor(t, cols, taken);
    if (!R[t][n]) R[t][n] = { rule: rule.trim(), cols, list: listOf(rule) };   // one that is there already: Postgres refuses a second, and the packs ask first
  };
  // a column as it is written in create table or add column: its rules, once every column beside it is known
  const column = (t, def) => {
    const m = /^("?\w+"?) (.*)$/s.exec(def); if (!m) return () => {};
    const said = blanked(m[2]);
    S[t][ident(m[1])] = { notNull: /\bnot null\b|\bprimary key\b/i.test(said), hasDefault: /\bdefault\b|\bgenerated\b|\b(small|big)?serial\b/i.test(said), ...(/\bprimary key\b/i.test(said) ? { key: true } : {}) };
    return () => { for (const c of said.matchAll(/(?:\bconstraint ("?\w+"?) )?\bcheck ?\(/gi)) addRule(t, c[1], inside(m[2], c.index + c[0].length - 1)); };
  };
  const tableRule = (t, def) => {
    const m = /^(?:constraint ("?\w+"?) )?(?:check|(primary key)) ?\(/i.exec(def); if (!m) return;
    const said = inside(def, m[0].length - 1);
    if (m[2]) { for (const c of Object.values(S[t])) delete c.key; for (const c of said.split(',')) S[t][ident(c.trim())].key = true; } else addRule(t, m[1], said);
  };

  // one change to a table, as alter table lists them
  const change = (t, a) => {
    let x; const col = (n) => S[t][ident(n)];
    if ((x = /^add column (if not exists )?(("?\w+"?) .*)$/is.exec(a))) { if (!col(x[3])) column(t, x[2])(); }   // a column already there keeps the rules it has
    else if ((x = /^drop column (?:if exists )?("?\w+"?)/i.exec(a))) { const c = ident(x[1]); delete S[t][c]; for (const n of Object.keys(R[t])) if (R[t][n].cols.includes(c)) delete R[t][n]; }
    else if ((x = /^alter (?:column )?("?\w+"?) (set|drop) not null/i.exec(a))) { if (col(x[1])) col(x[1]).notNull = /set/i.test(x[2]); }
    else if ((x = /^alter (?:column )?("?\w+"?) (set|drop) default/i.exec(a))) { if (col(x[1])) col(x[1]).hasDefault = /set/i.test(x[2]); }
    else if ((x = /^alter (?:column )?("?\w+"?) add generated/i.exec(a))) { if (col(x[1])) col(x[1]).hasDefault = true; }
    else if ((x = /^rename constraint ("?\w+"?) to ("?\w+"?)/i.exec(a))) { const o = ident(x[1]); if (R[t][o]) { R[t][ident(x[2])] = R[t][o]; delete R[t][o]; } }
    else if ((x = /^rename (?:column )?("?\w+"?) to ("?\w+"?)/i.exec(a))) {
      const o = ident(x[1]), n = ident(x[2]); if (!S[t][o]) return;
      S[t][n] = S[t][o]; delete S[t][o];
      for (const r of Object.values(R[t])) { r.cols = r.cols.map((c) => (c === o ? n : c)); if (r.list?.column === o) r.list.column = n; }
    } else if ((x = /^drop constraint (?:if exists )?("?\w+"?)/i.exec(a))) delete R[t][ident(x[1])];
    else if (/^add /i.test(a)) tableRule(t, a.slice(4));
  };

  const statement = (st) => {
    let m;
    if ((m = /^create table (if not exists )?([\w."]+) ?\(/i.exec(st))) {
      const t = ident(m[2]); if (S[t]) return;
      S[t] = {}; R[t] = {};
      const defs = splitTop(inside(st, m[0].length - 1)), later = [];
      for (const def of defs) if (!/^(constraint|primary key|unique|foreign key|check|exclude)\b/i.test(def)) later.push(column(t, def));
      for (const rules of later) rules();
      for (const def of defs) if (/^(constraint|check|primary key)\b/i.test(def)) tableRule(t, def);
    } else if ((m = /^drop table (?:if exists )?(.+)$/i.exec(st))) { for (const t of m[1].split(',')) { delete S[ident(t.trim().split(' ')[0])]; delete R[ident(t.trim().split(' ')[0])]; } }
    else if ((m = /^create (?:or replace )?(?:materialized )?view (?:if not exists )?([\w."]+)/i.exec(st))) views.add(ident(m[1]));
    else if ((m = /^drop (?:materialized )?view (?:if exists )?(.+)$/i.exec(st))) { for (const v of m[1].split(',')) views.delete(ident(v.trim().split(' ')[0])); }
    else if ((m = /^alter table (?:if exists )?(?:only )?([\w."]+) (.*)$/is.exec(st))) {
      const t = ident(m[1]), to = /^rename to ([\w"]+)$/i.exec(m[2]); if (!S[t]) return;
      if (to) { S[ident(to[1])] = S[t]; R[ident(to[1])] = R[t]; delete S[t]; delete R[t]; } else for (const a of splitTop(m[2])) change(t, a);
    }
  };

  // A do block, statement by statement, in the shapes the migrations use:
  //   for c in select conname from pg_constraint where conrelid = '<table>' … like '%word%' loop execute … drop constraint   (0018, 0111, 0223)
  //   select conname into c from pg_constraint … like '%word%'; if c is not null then execute … drop constraint              (0082, 0085, 0129)
  //   want := the words asked for and every '([a-z_]+)' in the rule now; drop it; execute … check (kind in (%s))             (0305, 0307, 0359, 0425, 0555)
  //   if not exists (select 1 from pg_constraint …) then alter table … add constraint …, or the alter table alone            (0073, 0083, 0287, 0382, 0383)
  const doBlock = (file, body) => {
    let found = [], want = [], have = [];
    const like = (p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 'is');
    for (const { text } of statements(body)) {
      const t = ident(/conrelid = '([\w."]+)'/i.exec(text)?.[1]), rules = R[t] || {};
      let m;
      if (/\bfrom pg_constraint\b/i.test(text) && !/\bif not exists ?\(/i.test(text)) {
        if ((m = /pg_get_constraintdef\(\w+\) i?like '([^']*)'/i.exec(text))) {
          found = Object.keys(rules).filter((n) => like(m[1]).test(`CHECK (${rules[n].rule})`)).map((n) => [t, n]);
          if (/ loop execute format\('alter table [\w."]+ drop constraint %I', \w+\)$/i.test(text)) { for (const [a, n] of found) delete R[a][n]; found = []; } else if (!/\binto \w+\b/i.test(text)) unread.push(`${file}: ${text}`);
        } else if ((m = /regexp_matches\(pg_get_constraintdef\([\w.]+\), '''(.+?)''', 'g'\)/i.exec(text))) {
          const rule = rules[/conname = '(\w+)'/i.exec(text)?.[1]]?.rule || '';
          have = words(rule).filter((w) => new RegExp(`^${m[1]}$`).test(w));   // a word with a capital, a digit or a hyphen is lost here, as it is there
        } else unread.push(`${file}: ${text}`);
        continue;
      }
      if ((m = /\bwant text\[\] := array ?(\[.*?\])/i.exec(text))) want = words(m[1]);
      if (/^want := array\(select distinct k from unnest\(have \|\| want\) as k order by k\)$/i.test(text)) { want = [...new Set([...have, ...want])].sort(); continue; }
      if (/^if (\w+) is not null then execute 'alter table [\w."]+ drop constraint ' \|\| quote_ident\(\1\)$/i.test(text)) { for (const [a, n] of found.slice(0, 1)) delete R[a][n]; found = []; continue; }
      if ((m = /^execute format\('(alter table [\w."]+ add constraint \w+ check \(\w+ in \()%s\)\)', \(select string_agg\(quote_literal\(k\), ', ' order by k\) from unnest\(want\) as k\)\)$/i.exec(text))) { statement(`${m[1]}${want.map((w) => `'${w.replace(/'/g, "''")}'`).join(', ')}))`); continue; }
      const at = blanked(text).search(/\b(alter|create|drop) table\b/i);
      if (at >= 0) statement(text.slice(at));
      else if (/\bexecute\b/i.test(text) && /\b(alter|create|drop) table\b|\bconstraint\b/i.test(text) && !/validate constraint/i.test(text)) unread.push(`${file}: ${text}`);
    }
  };

  for (const [file, sql] of files) for (const { text, body } of statements(sql)) { if (/^do\b/i.test(text)) doBlock(file, body); else statement(text); }
  for (const t of Object.keys(R)) for (const [name, { list }] of Object.entries(R[t]).sort(([a], [b]) => (a < b ? -1 : 1))) if (list && S[t][list.column]) (S[t][list.column].lists ||= []).push({ name, allowed: list.allowed });
  return { tables: S, rules: R, unread, views };
}

/** The repository's own migrations, all but the fenced three: { tables, rules, unread, views }. */
export function readMigrations(root = new URL('../../', import.meta.url)) {
  const dir = new URL('supabase/migrations/', root);
  const files = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => /^\d{4}_.*\.sql$/.test(n) && !FENCED.has(n.slice(0, 4))).sort();
  return schemaFromSql(files.map((f) => [f, Deno.readTextFileSync(new URL(f, dir))]));
}

export const schemaFromMigrations = (root) => readMigrations(root).tables;

/** Every list, as { 'table.column': [value, …] }: a column held to two lists takes only what both allow. */
export function allowedLists(tables = schemaFromMigrations()) {
  const out = {};
  for (const t of Object.keys(tables).sort()) for (const c of Object.keys(tables[t]).sort()) {
    const lists = tables[t][c].lists; if (lists) out[`${t}.${c}`] = lists.reduce((a, l) => a.filter((v) => l.allowed.includes(v)), lists[0].allowed);
  }
  return out;
}

// Run on its own it prints what fake_pgrst.mjs holds a suite to, which a sweep reads once for all of them (FAKE_PGRST_SCHEMA).
if (import.meta.main) { const { tables, views } = readMigrations(); console.log(JSON.stringify({ tables, views: [...views] })); }
