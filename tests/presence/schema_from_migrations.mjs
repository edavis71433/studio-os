// ── Each table's columns as the migrations leave them (builder item 681) ───────────────────────
// Not a test itself (the sweep runs *_test.mjs only). Reads supabase/migrations in order and keeps,
// for each public table, its columns and whether each is NOT NULL and has a default, following
// create table, add/drop column, set/drop not null, set/drop default, drop table and rename. The
// three fenced migrations (0003 to 0005) never ran on production and are skipped, as the walls job
// skips them. Good enough for the shapes the server writes; not a SQL parser.
//
//   import { schemaFromMigrations } from './schema_from_migrations.mjs';
//   const S = schemaFromMigrations();   // S.presence_contacts.email => { notNull: true, hasDefault: true }

const FENCED = new Set(['0003', '0004', '0005']);
const strip = (sql) => sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const ident = (s) => String(s || '').replace(/"/g, '').replace(/^public\./i, '').toLowerCase();

// Split a create table body on commas outside brackets.
function splitTop(body) {
  const out = []; let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

export function schemaFromMigrations(root = new URL('../../', import.meta.url)) {
  const dir = new URL('supabase/migrations/', root);
  const files = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => /^\d{4}_.*\.sql$/.test(n) && !FENCED.has(n.slice(0, 4))).sort();
  const S = {};
  for (const f of files) {
    const sql = strip(Deno.readTextFileSync(new URL(f, dir)));
    // statements outside $$ bodies
    const parts = sql.split(/(\$[a-z_]*\$)/i); let inBody = null, flat = '';
    for (const p of parts) { if (/^\$[a-z_]*\$$/i.test(p)) { inBody = inBody === null ? p : (inBody === p ? null : inBody); continue; } if (inBody === null) flat += p; }
    for (const raw of flat.split(';')) {
      const st = raw.trim().replace(/\s+/g, ' ');
      let m;
      if ((m = /^create table (?:if not exists )?([\w."]+) ?\((.*)\)(?: [^)]*)?$/i.exec(st))) {
        const t = ident(m[1]);
        if (S[t] && /if not exists/i.test(st)) continue;
        S[t] = {};
        for (const def of splitTop(m[2])) {
          if (/^(constraint|primary key|unique|foreign key|check|exclude)\b/i.test(def)) continue;
          const c = /^("?[\w]+"?) (.*)$/.exec(def); if (!c) continue;
          const rest = c[2];
          S[t][ident(c[1])] = { notNull: /\bnot null\b|\bprimary key\b/i.test(rest), hasDefault: /\bdefault\b|\bgenerated\b|\bserial\b|\bbigserial\b/i.test(rest) };
        }
        continue;
      }
      if ((m = /^drop table (?:if exists )?(.+)$/i.exec(st))) { for (const t of m[1].split(',')) delete S[ident(t.trim().split(' ')[0])]; continue; }
      if ((m = /^alter table (?:if exists )?(?:only )?([\w."]+) (.*)$/i.exec(st))) {
        const t = ident(m[1]); if (!S[t]) continue;
        if ((m = /^rename to ([\w"]+)$/i.exec(m[2]))) { S[ident(m[1])] = S[t]; delete S[t]; continue; }
        const body = /^alter table (?:if exists )?(?:only )?[\w."]+ (.*)$/i.exec(st)[1];
        for (const a of splitTop(body)) {
          let x;
          if ((x = /^add column (?:if not exists )?("?\w+"?) (.*)$/i.exec(a))) { const col = ident(x[1]); if (!S[t][col]) S[t][col] = { notNull: /\bnot null\b|\bprimary key\b/i.test(x[2]), hasDefault: /\bdefault\b|\bgenerated\b/i.test(x[2]) }; }
          else if ((x = /^drop column (?:if exists )?("?\w+"?)/i.exec(a))) delete S[t][ident(x[1])];
          else if ((x = /^alter column ("?\w+"?) set not null/i.exec(a))) { if (S[t][ident(x[1])]) S[t][ident(x[1])].notNull = true; }
          else if ((x = /^alter column ("?\w+"?) drop not null/i.exec(a))) { if (S[t][ident(x[1])]) S[t][ident(x[1])].notNull = false; }
          else if ((x = /^alter column ("?\w+"?) set default/i.exec(a))) { if (S[t][ident(x[1])]) S[t][ident(x[1])].hasDefault = true; }
          else if ((x = /^alter column ("?\w+"?) drop default/i.exec(a))) { if (S[t][ident(x[1])]) S[t][ident(x[1])].hasDefault = false; }
          else if ((x = /^rename column ("?\w+"?) to ("?\w+"?)/i.exec(a))) { const o = ident(x[1]), n = ident(x[2]); if (S[t][o]) { S[t][n] = S[t][o]; delete S[t][o]; } }
        }
      }
    }
  }
  return S;
}
