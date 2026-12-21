// ── Every column the server names is one its table has (builder items 558 and 822) ─────────────
//   deno run --allow-read --allow-env tests/presence/columns_exist_822_test.mjs
// Three queries named a column no migration ever made, and the database refused each one every time: the Customer
// Timeline's "settings" on the business details, a bought domain's "domain_renews" on the website's row (which took
// its registrar, renewal date and DNS host down with it) and the move page's "ad_tags". Nothing said so: the calls
// carried on without an answer. This reads the server's own queries, the ones written out in the code, and holds each
// select, order, filter and saved field against the columns the migrations leave (schema_from_migrations.mjs). A query
// put together while the server runs isn't seen here: a suite with fake_pgrst's `columns: true` covers that.
import { schemaFromMigrations } from './schema_from_migrations.mjs';
const S = schemaFromMigrations();
const NAME = /^[a-z_][a-z0-9_]*$/;
const topLevel = (t) => { const o = []; let d = 0, c = ''; for (const ch of t) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
const bare = (x) => x.trim().replace(/^[a-z_][a-z0-9_]*:(?!:)/i, '').replace(/::.*$/, '').replace(/->.*$/, '').trim();   // an alias, a cast, a json path

/** The queries in `code`, and each column among them its table doesn't have: "table.column at line". Pure. */
export function madeUpColumns(code, schema = S) {
  const bad = []; let queries = 0;
  const at = (i) => code.slice(0, i).split('\n').length;
  const say = (table, c, i, how) => { if (NAME.test(c) && !(c in schema[table])) bad.push(`${how} ${table}.${c} at line ${at(i)}`); };
  for (const m of code.matchAll(/[`'"](?:\/rest\/v1\/)?([a-z_]+)\?([^`'"\n]*)/g)) {
    if (!schema[m[1]]) continue;
    queries++;
    for (const part of m[2].split('&')) {
      const eq = part.indexOf('='); if (eq < 0) continue;
      const k = part.slice(0, eq), v = part.slice(eq + 1);
      if (k === 'select' || k === 'columns') for (const x of topLevel(v)) { if (!/[($}]/.test(x)) say(m[1], bare(x), m.index, 'reads'); }
      else if (k === 'order') for (const x of v.split(',')) say(m[1], bare(x.split('.')[0]), m.index, 'orders by');
      else if (!['limit', 'offset', 'on_conflict', 'or', 'and'].includes(k)) say(m[1], k, m.index, 'filters by');
    }
  }
  // a save whose fields are written out beside it
  for (const m of code.matchAll(/svc\(\s*[`'"]([a-z_]+)(?:\?[^`'"\n]*)?[`'"]\s*,\s*\{[^\n]{0,160}?body:\s*JSON\.stringify\(\{([^\n]*)/g)) {
    if (!schema[m[1]]) continue;
    queries++;
    let d = 0, key = '', inKey = true, str = '';
    const end = () => { if (inKey && key.trim()) say(m[1], key.trim(), m.index, 'saves'); };
    for (const ch of m[2]) {
      if (str) { if (ch === str) str = ''; continue; }
      if (/['"`]/.test(ch)) { str = ch; continue; }
      if (/[({[]/.test(ch)) d++;
      if (/[)}\]]/.test(ch)) { if (!d) break; d--; }
      if (d) continue;
      if (ch === ':' && inKey) { end(); inKey = false; key = ''; } else if (ch === ',') { end(); inKey = true; key = ''; } else if (inKey) key += ch;
    }
    end();
  }
  return { queries, bad };
}

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

// it sees the faults it is for, and nothing in a query that is right
const faults = madeUpColumns([
  'svc(`presence_identity?site_id=eq.${id}&select=business_name,settings&limit=1`);',
  "svc(`presence_sites?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ domain_registrar: 'Name.com', domain_renews: on ? 'yes' : 'no' }) });",
  'svc(`presence_settings?ad_tags=eq.x&order=made_up.desc`);',
].join('\n')).bad;
ok('a made-up column is seen in a select, a save, a filter and an order, with its line', JSON.stringify(faults) === JSON.stringify(['reads presence_identity.settings at line 1', 'filters by presence_settings.ad_tags at line 3', 'orders by presence_settings.made_up at line 3', 'saves presence_sites.domain_renews at line 2']), JSON.stringify(faults));
const right = madeUpColumns('svc(`presence_deal_events?site_id=eq.${id}&select=who:deal_id,created_at::date,detail->>body,presence_deals(title)&order=created_at.desc&limit=5`); svc(`presence_sites?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ offline_at: null, ...(x ? { status: y } : {}) }) });');
ok('an alias, a cast, a json path, another table’s fields and a spread are left alone', right.queries === 3 && right.bad.length === 0, JSON.stringify(right));

const walk = function* (dir) { for (const e of Deno.readDirSync(dir)) { const p = new URL(e.name + (e.isDirectory ? '/' : ''), dir); if (e.isDirectory) yield* walk(p); else if (e.name.endsWith('.ts')) yield p; } };
const root = new URL('../../supabase/functions/', import.meta.url);
let queries = 0; const bad = [];
for (const f of walk(root)) { const r = madeUpColumns(Deno.readTextFileSync(f)); queries += r.queries; bad.push(...r.bad.map((b) => `${decodeURIComponent(f.pathname.slice(root.pathname.length))}: ${b}`)); }
ok(`every column in the server’s ${queries} written-out queries is one its table has`, queries > 3000 && bad.length === 0, bad.join(' | '));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
