// ── A small in-memory PostgREST for driving real handlers in Deno tests ─────
// Not a test itself (the sweep runs *_test.mjs only). Install it before the
// first import of the code under test:
//
//   import { installFakePostgrest } from './fake_pgrst.mjs';
//   const db = installFakePostgrest({ unique: { presence_agency_clients: [['site_id']] } });
//   db.tables.presence_sites = [ ... ];        // seed
//   ... drive a handler ...
//   db.writes('presence_sales_templates')      // what it wrote
//
// It understands the filters the presence function uses: eq / neq / is /
// in.(…) / like / ilike / match / imatch / gte / lte / gt / lt / cs.{…} (array contains), not.<op>, or=(…) with quoted
// values, and a jsonb path column (detail->>key); a row comes back with the columns select= names, and whole when
// it names more than plain columns; order (every key, in turn), offset and limit apply. POST honours on_conflict + Prefer resolution=ignore|merge-
// duplicates (with no on_conflict, for the primary key alone, as PostgREST does), and the `unique` keys (with an optional row predicate, for a
// partial unique index, or a key function, for an expression index) answer 409 like the database. PATCH and DELETE apply
// to every matching row. Filters are read the way PostgREST reads them (checked on the real server, Nov 12
// 2026, sales item 121): a part with no "=" (`&title.ilike.*x*`) is quietly IGNORED, so a search written that
// way filters nothing; a filter with "=" that doesn't parse (`&title=nonsense`) answers 400 PGRST100. A user JWT (anything but the service key) sees only
// `ownSite[token]` in presence_sites — row-level security, roughly.
// `strict` (builder item 239) makes a table refuse what the real one refuses, as PostgREST answers it:
//   strict: { presence_publishes: { uuid: ['actor'], check: { actor_kind: ['client', 'staff'] } } }
// a value in a `uuid` column that isn't one answers 400 22P02, one outside a `check` list 400 23514
// naming <table>_<column>_check. `sameKeys: true` refuses a many-row insert whose rows don't all have
// the same keys, 400 PGRST102 "All object keys must match", as PostgREST does for every table: sales
// item 238's plan, with only its later parts carrying send_on_due, was refused that way live on Dec 7
// (every table is held to this now, below, and says so aloud; sameKeys says nothing).
// A request that names its columns (?columns=, as contacts_more.ts insertMany does) is taken whatever
// keys its rows have, as PostgREST takes it.
// Builder item 885: every suite is held to what the migrations say (schema_from_migrations.mjs):
//   columns   a request that names a column its table doesn't have, or a table there isn't, is refused, and so is an
//             insert whose rows don't all have the same keys
//   checks    a write of a value outside a column's list, check (kind in ('a', 'b')), is refused
//   notNull   a write that leaves a NOT NULL column empty is refused: with notNull: true, and for every suite in the
//             nightly strict run (FAKE_PGRST_NOT_NULL=all)
// and to what no database takes: half an emoji in the words of a write (halfEmojiIn, below).
// strict_excused.json has the values the app still writes that the real lists don't have: the suite that drives one is
// let write it, and only it, until it is put right (checks: true, or FAKE_PGRST_CHECKS=all for every suite, lets none).
// strict_run.mjs holds a suite whose stand-in is its own to the same, in the nightly strict run.
// The app often carries on when the database refuses it, so a refusal is said as a line that starts FAIL, which fails the
// suite in the sweep (scripts/ci-pure-tests.sh), with the line of the app that sent the request. A part of a suite that
// means to be refused sets db.refusedOnPurpose = true around it, and nothing is said; db.refused keeps every one.
// (columns: true, in older suites, asked for what every suite has now.)
// `exclude` (review Dec 13, 22 #1) holds an exclusion rule as `exclude using gist (…) where (…)` does:
//   exclude: { presence_appointments: [{ where: (r) => …, clash: (a, b) => … }] }
// an insert, or a change, that leaves two rows passing `where` with clash(a, b) true answers 400 23P01,
// as PostgREST answers an exclusion violation. `maxRows` gives no read more rows than that, whatever
// its limit asks, as the project's max-rows setting (1,000) does: a read that asks for more is cut.
// `parts: true` (builder item 978) answers a read that asks for parts of a JSON column (posts:content->posts) or for a joined
// row by the name of its rule (copy:presence_snapshots!presence_publishes_snapshot_id_fkey(…)) as PostgREST does: each under
// its own name, null when there is none, a wrong column or rule refused, and failing when the joined table can't be read.
// Without it such a read gives whole rows, which some older suites go by.
// `siteChanges: true` (builder item 701) keeps a site's last_change_at from the lines written to its history, as the
// trigger in migration 0229 does. Home, Sites, the bell and the coach take that date, set against the last publish, for
// changes that wait, so a suite that asks them needs it. A line that brings no created_at is dated by the suite's clock.
import { readMigrations } from './schema_from_migrations.mjs';
/** Is there half an emoji anywhere in these words, or in this row? An emoji is two halves to JavaScript, and words cut to a
 *  length can end between them. Postgres refuses the half, and the whole write with it (tried on one of our own, Dec 26 2026). */
export const halfEmojiIn = (v) => typeof v === 'string' ? !v.isWellFormed() : !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => halfEmojiIn(k) || halfEmojiIn(x));
export const HALF_REFUSED = { code: '22P02', details: 'Unicode low surrogate must follow a high surrogate.', hint: null, message: 'invalid input syntax for type json' };
// The migrations are read once. A sweep reads them once for all its suites and names the file (scripts/ci-pure-tests.sh).
let READ = null;
const migrations = () => {
  if (READ) return READ;
  const shared = Deno.env.get('FAKE_PGRST_SCHEMA');
  if (!shared) return (READ = readMigrations());
  const { tables, views } = JSON.parse(Deno.readTextFileSync(shared));
  return (READ = { tables, views: new Set(views) });
};
// A read, and a write that asks for its rows back, gives only the columns its select= names, as PostgREST does. Code that
// goes by a column it never asked for works here with whole rows and never there: sales item 201's follow-up (a guard on
// `status`), sales 371, and builder 905 (an update set for later never went out, from Jul 13 to Dec 2026).
// (db.honourSelect, in older suites, asked for what every suite has now.)
/** The columns a select= names; null for all of them, or for more than plain names (an embed, an alias, a JSON path). */
export const columnsOf = (select) => { const cols = String(select || '*').split(',').map((c) => c.trim()); return cols.every((c) => /^[A-Za-z_]\w*$/.test(c)) ? cols : null; };
/** A copy of the row with those columns, or whole. */
export const withOnly = (cols, r) => (cols ? Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])) : { ...r });
export const EXCUSED = JSON.parse(Deno.readTextFileSync(new URL('./strict_excused.json', import.meta.url)));
const MAIN = String(Deno.mainModule || ''), SUITE = (MAIN.endsWith('/strict_run.mjs') ? String(Deno.args[0]) : MAIN).split('/').pop();
// A suite may mute the console while the app runs; a refusal is said all the same.
const say = console.error.bind(console);
let onPurpose = false;   // db.refusedOnPurpose, one for every stand-in in the run

export function installFakePostgrest(opts = {}) {
  const SERVICE = opts.service || 'svc-key';
  const strict = opts.strict || {};
  const UUIDV = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const TABLES = migrations().tables;
  const loud = (no) => Object.defineProperty(no, 'loud', { value: true });   // to be said aloud; the answer itself doesn't show it
  // builder item 654: columns the database holds NOT NULL refuse a null as it does (23502). presence_appointments'
  // three are always held: the owner's Add a booking sent null for a blank email, phone or note, and only the live
  // database said no. strict[table].notNull adds others for a suite that wants them
  const NOT_NULL = { presence_appointments: ['customer_email', 'customer_phone', 'note'] };
  // Builder item 681 (Dec 13): with opts.notNull === true, every table's NOT NULL columns, read from the
  // migrations (schema_from_migrations.mjs), refuse a null as the database does, and an insert that
  // leaves out one with no default is refused too: a route that writes `x || null` into one fails here
  // as it does live. FAKE_PGRST_NOT_NULL=all turns it on for every suite.
  const SCHEMA = opts.notNull === true || Deno.env.get('FAKE_PGRST_NOT_NULL') === 'all' ? TABLES : {};
  // Builder item 558: a request that names a column its table doesn't have, as the migrations leave it, is refused as
  // PostgREST refuses it (42703 for a read, PGRST204 for a write). A read of a made-up column came back empty here and
  // failed every time on the live app.
  // Builder item 885: a value outside the list its column is held to is refused as the database refuses it (23514, naming
  // the rule). A project event of a kind the list never had was refused live every time, and passed here. A null passes a
  // list, as it does there.
  const takes = opts.checks === true || Deno.env.get('FAKE_PGRST_CHECKS') === 'all' ? '' : EXCUSED[SUITE]?.takes;
  const offList = (table, rec) => {
    const cols = TABLES[table] || {}, off = [];
    for (const [c, v] of Object.entries(rec)) for (const { name, allowed } of (v !== null && v !== undefined && cols[c]?.lists) || []) {
      if (!allowed.some((a) => (typeof a === 'number' ? a === Number(v) : String(a) === String(v))) && `${table}.${c} = ${v}` !== takes) off.push(name);
    }
    return off.length ? loud({ code: '23514', details: 'Failing row contains (…).', hint: null, message: `new row for relation "${table}" violates check constraint "${off.sort()[0]}"` }) : null;   // the first by name, as Postgres tries them
  };
  const NOT_COLUMNS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or', 'and', 'not.or', 'not.and']);
  const unknownColumn = (table, params, body, method) => {
    if (table.startsWith('rpc/')) return null;
    const cols = TABLES[table];
    if (!cols) return migrations().views.has(table) ? null : { code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${table}' in the schema cache` };
    const bare = (x) => String(x).trim().replace(/^[a-z_][a-z0-9_]*:(?!:)/i, '').replace(/::.*$/, '').replace(/->.*$/, '').trim();
    const top = (t) => { const out = []; let d = 0, cur = ''; for (const ch of String(t || '')) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.filter((x) => x.trim() && !x.includes('(')); };
    const named = [];
    // the columns inside or=(…) and and=(…), and the groups inside those
    const group = (v) => { for (const x of splitTop(String(v).replace(/^\(|\)$/g, ''))) { const g = /^(?:not\.)?(?:and|or)(\(.*\))$/s.exec(x.trim()); if (g) group(g[1]); else named.push(bare(x.trim().split('.')[0])); } };
    for (const [k, v] of params) {
      if (k === 'select' || k === 'columns') named.push(...top(v).map(bare).filter((c) => c !== '*'));
      else if (k === 'order') named.push(...String(v).split(',').map((x) => bare(x.split('.')[0])));
      else if (/^(not\.)?(or|and)$/.test(k)) group(v);
      else if (!NOT_COLUMNS.has(k) && !k.includes('.')) named.push(bare(k));
    }
    const read = named.find((c) => c && !(c in cols));
    if (read) return { code: '42703', details: null, hint: null, message: `column ${table}.${read} does not exist` };
    if (method === 'POST' || method === 'PATCH') for (const rec of Array.isArray(body) ? body : [body]) { const c = rec && Object.keys(rec).find((k) => !(k in cols)); if (c) return { code: 'PGRST204', details: null, hint: null, message: `Could not find the '${c}' column of '${table}' in the schema cache` }; }
    return null;
  };
  const refusal = (table, rec, isInsert = false) => {
    const cols = SCHEMA[table] || {}, asked = (strict[table] || {}).notNull || [];
    const empty = (c) => ({ code: '23502', details: null, hint: null, message: `null value in column "${c}" of relation "${table}" violates not-null constraint` });
    for (const c of [...(NOT_NULL[table] || []), ...asked, ...Object.keys(cols).filter((k) => cols[k].notNull)]) {
      if (c in rec && rec[c] === null) return asked.includes(c) ? empty(c) : loud(empty(c));
    }
    if (isInsert) for (const [c, r] of Object.entries(cols)) {
      if (r.notNull && !r.hasDefault && !(c in rec)) return loud(empty(c));
    }
    const off = offList(table, rec); if (off) return off;
    const s = strict[table]; if (!s) return null;
    for (const c of s.uuid || []) {
      const v = rec[c];
      if (v !== null && v !== undefined && !UUIDV.test(String(v))) return { code: '22P02', details: null, hint: null, message: `invalid input syntax for type uuid: "${v}"` };
    }
    for (const [c, allowed] of Object.entries(s.check || {})) {
      if (c in rec && !allowed.includes(rec[c])) return { code: '23514', details: 'Failing row contains (…).', hint: null, message: `new row for relation "${table}" violates check constraint "${table}_${c}_check"` };
    }
    return null;
  };
  Deno.env.set('SUPABASE_URL', opts.url || 'https://db.test');
  Deno.env.set('SERVICE_ROLE_KEY', SERVICE);
  Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
  const users = opts.users || {}, ownSite = opts.ownSite || {}, unique = opts.unique || {}, exclude = opts.exclude || {}, maxRows = Number(opts.maxRows) || 0;
  const db = { tables: {}, log: [], refused: [], fail: new Set(), failMethod: new Map(), get refusedOnPurpose() { return onPurpose; }, set refusedOnPurpose(v) { onPurpose = v; } };
  onPurpose = false;
  // 0229's presence_note_site_change(): the kinds of line it passes over are read from the migration itself
  const passedOver = !opts.siteChanges ? [] : /if new\.entity_type in \(([^)]*)\) then return new;/.exec(Deno.readTextFileSync(new URL('../../supabase/migrations/0229_change_log_kinds.sql', import.meta.url)))[1].match(/\w+/g);
  const noteSiteChange = (line) => {
    if (passedOver.includes(line.entity_type)) return;
    for (const s of (db.tables.presence_sites || []).filter((x) => x.id === line.site_id)) {
      if (!s.last_change_at || Date.parse(line.created_at) > Date.parse(s.last_change_at)) s.last_change_at = line.created_at;
      s.unfinished_sections = null;
    }
  };
  // a clock that always moves: every write gets a later updated_at, like a touch trigger
  let clock = Date.parse('2026-11-08T12:00:00Z');
  const tick = () => new Date(clock += 1000).toISOString();

  const reply = (body, status = 200, headers = {}) => new Response(status === 204 ? null : (body === null ? '' : JSON.stringify(body)), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  // the app's own lines that sent a request, nearest first
  const sender = () => {
    const keep = Error.stackTraceLimit; Error.stackTraceLimit = 40; const stack = new Error().stack || ''; Error.stackTraceLimit = keep;
    return [...stack.matchAll(/\/(?:supabase\/functions\/|(tests\/presence\/))([^\s:)]+):(\d+):\d+/g)].map((m) => `${m[1] || ''}${m[2]}:${m[3]}`).filter((x) => !/^tests\/presence\/fake_pgrst|\/lib\/(db|clients)\.ts:/.test(x)).slice(0, 4).join(' < ') || 'a line not in the stack';
  };
  // a request refused: kept in db.refused, and said as a failure unless the suite means it
  const refuse = (no, method, u, status = 400) => {
    const from = sender(); db.refused.push({ method, table: u.pathname.slice('/rest/v1/'.length), code: no.code, message: no.message, from });
    if (no.loud && !onPurpose) say(`FAIL  the real database refuses this: ${no.message} (${method} ${decodeURIComponent(u.pathname + u.search).slice(9, 200)}) from ${from}`);
    return reply(no, status);
  };
  const unq = (v) => { v = String(v); return v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v; };
  const splitTop = (s) => { const out = []; let cur = '', depth = 0, q = false; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (q) { cur += ch; if (ch === '\\') { cur += s[++i] ?? ''; continue; } if (ch === '"') q = false; continue; } if (ch === '"') { q = true; cur += ch; continue; } if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; } cur += ch; } if (cur) out.push(cur); return out; };
  // LIKE, as Postgres reads it: % (and PostgREST's *) is any run, _ is any one character,
  // and a backslash makes the next character itself ("jane\\_doe" is a literal underscore)
  const likeRe = (p, flags) => { let re = ''; const t = String(p); for (let i = 0; i < t.length; i++) { const ch = t[i]; if (ch === '\\' && i + 1 < t.length) { re += t[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); continue; } if (ch === '%' || ch === '*') re += '.*'; else if (ch === '_') re += '.'; else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); } return new RegExp('^' + re + '$', flags); };
  const test = (row, col, expr) => {
    const m = /^(not\.)?(eq|neq|is|in|like|ilike|match|imatch|gte|lte|gt|lt|cs)\.(.*)$/s.exec(expr);
    if (!m) return true;
    // a JSON path (detail->>message_id) reads inside a jsonb column, as text, like PostgREST
    const [, not, op, raw] = m; const jp = /^(\w+)((?:->\w+)*)->>(\w+)$/.exec(col);   // and one deeper: page->cover->>photo_id (builder item 1010)
    const inside = jp ? jp[2].split('->').filter(Boolean).reduce((o, k) => (o && typeof o === 'object' ? o[k] : null), row[jp[1]]) : null;
    const v = jp ? (inside && typeof inside === 'object' && inside[jp[3]] != null ? (typeof inside[jp[3]] === 'object' ? JSON.stringify(inside[jp[3]]) : String(inside[jp[3]])) : null) : row[col]; let r;
    if (op === 'eq') r = v !== null && v !== undefined && String(v) === unq(raw);
    else if (op === 'neq') r = String(v ?? '') !== unq(raw);
    else if (op === 'is') r = raw === 'null' ? (v === null || v === undefined) : String(v) === raw;
    else if (op === 'in') r = splitTop(raw.replace(/^\(|\)$/g, '')).map(unq).includes(String(v));
    else if (op === 'like') r = v != null && likeRe(unq(raw), 's').test(String(v));
    else if (op === 'ilike') r = v != null && likeRe(unq(raw), 'is').test(String(v));
    // match / imatch: a POSIX regular expression (~ / ~*), read here as a JavaScript one (sales item 192)
    else if (op === 'match' || op === 'imatch') r = v != null && new RegExp(unq(raw), op === 'imatch' ? 'si' : 's').test(String(v));
    // cs.{a,"b c"}: an array column holding every one of those values (tags @> '{a,b c}')
    // cs.[{"a":1}]: a jsonb column that contains that JSON (files @> '[{"media_id":"…"}]'; builder item 1010)
    else if (op === 'cs' && /^\[/.test(raw)) { const holds = (have, want) => (Array.isArray(want) ? Array.isArray(have) && want.every((w) => have.some((h) => holds(h, w))) : want && typeof want === 'object' ? !!have && typeof have === 'object' && !Array.isArray(have) && Object.keys(want).every((k) => holds(have[k], want[k])) : have === want); r = v != null && holds(v, JSON.parse(raw)); }
    else if (op === 'cs') { const want = splitTop(raw.replace(/^\{|\}$/g, '')).map(unq).filter((x) => x !== ''); r = Array.isArray(v) && want.every((w) => v.map(String).includes(w)); }
    else if (op === 'gte') r = String(v ?? '') >= unq(raw); else if (op === 'lte') r = String(v ?? '') <= unq(raw);
    else if (op === 'gt') r = String(v ?? '') > unq(raw); else r = String(v ?? '') < unq(raw);
    return not ? !r : r;
  };
  const META = new Set(['select', 'order', 'limit', 'offset', 'on_conflict']);
  const filterRows = (rows, params) => rows.filter((row) => params.every(([k, v]) => {
    if (META.has(k)) return true;
    if (k === 'or') return splitTop(v.replace(/^\(|\)$/g, '')).some((c) => { const i = c.indexOf('.'); return test(row, c.slice(0, i), c.slice(i + 1)); });
    return test(row, k, v);
  }));
  // a unique key clash with an existing row (partial indexes via a `where` predicate)
  let clashed = { cols: [], name: '' };   // which key it was, for the answer below
  const clashOf = (table, rows, rec) => {
    for (const spec of unique[table] || []) {
      const cols = Array.isArray(spec) ? spec : spec.cols;
      const where = Array.isArray(spec) ? null : spec.where;
      // key: an expression index, e.g. (r) => r.site_id + '|' + r.email.toLowerCase() for (site_id, lower(email))
      const key = Array.isArray(spec) ? null : spec.key;
      if (where && !where(rec)) continue;
      const hit = rows.find((r) => (!where || where(r)) && (key ? key(r) === key(rec) : cols.every((c) => String(r[c]) === String(rec[c]))));
      if (hit) { clashed = { cols, name: (!Array.isArray(spec) && spec.name) || '' }; return hit; }
    }
    return null;
  };
  // Builder item 868: a clash is told as PostgREST tells it, with the name of the index, which begins with the table's own
  // name (Postgres's <table>_<columns>_key when a spec gives none). It said no name here, so a route that looked for the
  // table's name in an error took "already there" for "that table isn't there", and no suite could see it.
  const clashReply = (table, cols, name) => reply({ code: '23505', details: `Key (${cols.join(', ')})=(…) already exists.`, hint: null, message: `duplicate key value violates unique constraint "${name || `${table}_${cols.join('_')}_key`}"` }, 409);

  // an exclusion rule's clash: a row (other than `self`) that both pass `where` for and clash() calls a clash
  const excludedBy = (table, rows, rec, self = null) => {
    for (const spec of exclude[table] || []) {
      if (spec.where && !spec.where(rec)) continue;
      const hit = rows.find((r) => r !== self && (!spec.where || spec.where(r)) && spec.clash(r, rec));
      if (hit) return hit;
    }
    return null;
  };
  const EXCLUDED = { code: '23P01', details: null, hint: null, message: 'conflicting key value violates exclusion constraint' };

  // builder item 978, opts.parts: what a select= names beyond plain columns, a row's own answer to it, and the tables it joins
  const JOIN = /^(?:(\w+):)?(\w+)!(\w+)\((.*)\)$/s, PATH = /^(?:(\w+):)?(\w+)((?:->>?\w+)*)$/;
  const joinsIn = (select) => splitTop(select).map((p) => JOIN.exec(p.trim())).filter(Boolean).map(([, as, table, rule, inner]) => ({ as: as || table, table, rule, inner }));
  const joinedBy = (table, j) => Object.keys(TABLES[table] || {}).find((c) => `${table}_${c}_fkey` === j.rule);   // the rule's name, as Postgres gives it: <table>_<column>_fkey
  const badJoin = (table, select) => joinsIn(select).map((j) => !TABLES[j.table] || !joinedBy(table, j)
    ? { code: 'PGRST200', details: null, hint: null, message: `Could not find a relationship between '${table}' and '${j.table}' in the schema cache` }
    : unknownColumn(j.table, [['select', j.inner]], null, 'GET') || badJoin(j.table, j.inner)).find(Boolean) || null;
  const partsOf = (table, select, row) => Object.fromEntries(splitTop(select).flatMap((raw) => {
    const p = raw.trim(), j = joinsIn(p)[0];
    if (p === '*') return Object.entries(row);
    if (j) { const hit = (db.tables[j.table] || []).find((x) => String(x.id) === String(row[joinedBy(table, j)])); return [[j.as, hit ? partsOf(j.table, j.inner, hit) : null]]; }
    const [, as, col, path] = PATH.exec(p) || [null, null, p, ''], steps = [...path.matchAll(/->(>?)(\w+)/g)];
    const v = steps.reduce((o, [, , k]) => (o && typeof o === 'object' ? o[k] ?? null : null), row[col] ?? null), text = steps.at(-1)?.[1];
    return [[as || steps.at(-1)?.[2] || col, text && v !== null ? (typeof v === 'object' ? JSON.stringify(v) : String(v)) : v]];
  }));

  const answer = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = (init.method || 'GET').toUpperCase();
    const h = new Headers(init.headers); const token = (h.get('Authorization') || '').replace(/^Bearer /, '');
    let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { body = null; }
    db.log.push({ method, url: decodeURIComponent(u.pathname + u.search), body });
    // builder item 389: a person who can sign in has proved their email (Supabase stamps the time
    // when they use an emailed link or code); a test of someone who hasn't sets email_confirmed_at: null
    if (u.pathname === '/auth/v1/user') return users[token] ? reply({ email_confirmed_at: '2026-01-01T00:00:00Z', ...users[token] }) : reply({}, 401);
    if (u.pathname.startsWith('/auth/v1/admin/users/')) { const id = u.pathname.split('/').pop(); const x = Object.values(users).find((y) => y.id === id); return x ? reply(x) : reply({}, 404); }
    // GoTrue's list of sign-ins, searched by part of an email (round eight: account closing looks a sign-in up here)
    if (u.pathname === '/auth/v1/admin/users') { const f = String(u.searchParams.get('filter') || '').toLowerCase(); return reply({ users: Object.values(users).filter((y) => !f || String(y.email || '').toLowerCase().includes(f)) }); }
    if (!u.pathname.startsWith('/rest/v1/')) return reply({}, 404);
    const table = u.pathname.slice('/rest/v1/'.length);
    // a database before migration 0194: the visit-count functions aren't there, as PostgREST says it
    if (table === 'rpc/presence_visit_stats' || table === 'rpc/presence_sites_visitors') return reply({ code: 'PGRST202', message: `Could not find the function public.${table.slice(4)}` }, 404);
    if (db.fail.has(table) || db.failMethod.get(table) === method) return reply({ message: 'boom' }, 500);
    const valueless = new Set(u.search.replace(/^\?/, '').split('&').filter((p) => p && !p.includes('=')).map((p) => decodeURIComponent(p)));
    const params = [...u.searchParams.entries()].filter(([k, v]) => !(v === '' && valueless.has(k)));
    const OPS = /^(not\.)?(eq|neq|is|isdistinct|in|like|ilike|match|imatch|gte|lte|gt|lt|cs|cd|ov|sl|sr|nxl|nxr|adj|fts|plfts|phfts|wfts)\./;
    const unparsable = params.find(([k, v]) => !META.has(k) && !['columns', 'or', 'and', 'not.or', 'not.and'].includes(k) && !OPS.test(v));
    if (unparsable) return reply({ code: 'PGRST100', message: `"failed to parse filter (${unparsable[1]})"` }, 400);
    const select = u.searchParams.get('select') || '*';
    if (opts.parts && joinsIn(select).some((j) => db.fail.has(j.table) || db.failMethod.get(j.table) === 'GET')) return reply({ message: 'boom' }, 500);
    const made = unknownColumn(table, params, body, method) || (opts.parts ? badJoin(table, select) : null);
    if (made) { (db.madeUp ||= []).push(`${method} ${made.message}`); return refuse(loud(made), method, u, made.code === 'PGRST205' ? 404 : 400); }
    if (method !== 'GET' && method !== 'HEAD' && halfEmojiIn(body)) return refuse(loud(HALF_REFUSED), method, u);
    const asked = (list) => { const cols = columnsOf(select); return list.map((r) => (!cols && opts.parts ? partsOf(table, select, r) : withOnly(cols, r))); };
    if (token !== SERVICE) {
      if (table === 'presence_sites' && method === 'GET') return reply(ownSite[token] ? asked((db.tables.presence_sites || []).filter((s) => s.id === ownSite[token])) : []);
      return reply([]);
    }
    const rows = (db.tables[table] ||= []);
    if (method === 'GET' || method === 'HEAD') {
      let out = filterRows(rows, params);
      const keys = (u.searchParams.get('order') || '').split(',').filter(Boolean).map((k) => k.split('.'));
      if (keys.length) out = [...out].sort((a, b) => { for (const [col, dir] of keys) { const x = String(a[col] ?? ''), y = String(b[col] ?? ''); if (x !== y) return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1); } return 0; });
      const off = Math.max(0, Number(u.searchParams.get('offset') || 0)); if (off) out = out.slice(off);
      const lim = Number(u.searchParams.get('limit') || 0); if (lim) out = out.slice(0, lim);
      if (maxRows && out.length > maxRows) out = out.slice(0, maxRows);
      return method === 'HEAD' ? new Response(null, { status: 200, headers: { 'content-range': `*/${out.length}` } }) : reply(asked(out));
    }
    const wanted = h.get('Prefer') || ''; const rep = wanted.includes('return=representation');
    if (method === 'POST') {
      const conflictCols = (u.searchParams.get('on_conflict') || '').split(',').filter(Boolean);
      const out = [];
      // one statement, like the database: a many-row insert with one clash writes none of them
      // (sales item 122 sends a hundred people a request and falls back to one by one)
      const pending = [];
      if (!u.searchParams.has('columns') && Array.isArray(body) && body.length > 1) {
        const keysOf = (r) => Object.keys(r || {}).sort().join(','), uneven = { code: 'PGRST102', details: null, hint: null, message: 'All object keys must match' };
        if (body.some((r) => keysOf(r) !== keysOf(body[0]))) return refuse(strict[table]?.sameKeys ? uneven : loud(uneven), method, u);
      }
      for (const rec0 of (Array.isArray(body) ? body : [body])) {
        const no = refusal(table, rec0 || {}, true);
        if (no) return refuse(no, method, u);
        const now = opts.siteChanges && table === 'presence_change_events' ? new Date().toISOString() : tick();
        const rec = { id: rec0.id || crypto.randomUUID(), created_at: now, updated_at: now, deleted_at: null, ...rec0 };
        const pool = [...rows, ...pending];
        const clash = conflictCols.length ? pool.find((r) => conflictCols.every((k) => String(r[k]) === String(rec[k]))) : clashOf(table, pool, rec);
        // builder item 885: with no on_conflict, PostgREST forgives a clash on the primary key alone; one on any other rule is a 409
        const cols = TABLES[table] || {}, forgiven = conflictCols.length || Object.keys(cols).filter((c) => cols[c].key).every((c) => String(clash?.[c]) === String(rec[c])), prefer = forgiven ? wanted : '';
        if (clash) {
          if (prefer.includes('ignore-duplicates')) continue;
          if (prefer.includes('merge-duplicates') && rows.includes(clash)) { Object.assign(clash, rec0); out.push(clash); continue; }
          return conflictCols.length ? clashReply(table, conflictCols, '') : clashReply(table, clashed.cols, clashed.name);
        }
        if (excludedBy(table, pool, rec)) return reply(EXCLUDED, 400);
        pending.push(rec); out.push(rec);
      }
      rows.push(...pending);
      if (opts.siteChanges && table === 'presence_change_events') pending.forEach(noteSiteChange);
      return rep ? reply(asked(out), 201) : reply(null, 201);
    }
    if (method === 'PATCH') {
      const no = refusal(table, body || {});
      if (no) return refuse(no, method, u);
      const hit = filterRows(rows, params);
      if (hit.some((r) => excludedBy(table, rows, { ...r, ...body }, r))) return reply(EXCLUDED, 400);
      if (hit.some((r) => { const others = rows.filter((x) => x !== r); return !clashOf(table, others, r) && clashOf(table, others, { ...r, ...body }); })) return reply({ code: '23505', message: 'duplicate key value violates unique constraint' }, 409);   // builder item 921: a change into a taken key is refused as an add is
      for (const r of hit) { Object.assign(r, body); if ('updated_at' in r) r.updated_at = tick(); }
      return rep ? reply(asked(hit)) : reply(null, 204);
    }
    // return=representation gives back the rows it removed, as PostgREST does (sales item 225: Undo of
    // money given back knows it removed the row, so two at once can't both take it off the invoice)
    if (method === 'DELETE') { const hit = new Set(filterRows(rows, params)); db.tables[table] = rows.filter((r) => !hit.has(r)); return rep ? reply(asked([...hit])) : reply(null, 204); }
    return reply({}, 405);
  };
  globalThis.fetch = Object.assign(answer, { strict: true });   // strict_run.mjs has nothing to add to it

  db.writes = (table) => db.log.filter((c) => c.method !== 'GET' && c.method !== 'HEAD' && c.url.startsWith(`/rest/v1/${table}`));
  db.reads = (frag) => db.log.filter((c) => c.method === 'GET' && c.url.includes(frag));
  db.reset = (tables = {}) => { db.tables = structuredClone(tables); db.log = []; db.refused = []; db.fail = new Set(); db.failMethod = new Map(); };
  return db;
}
