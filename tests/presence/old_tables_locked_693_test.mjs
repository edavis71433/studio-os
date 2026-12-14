// ── The old portal tables: no browser writes, and the dead ones dropped (builder item 693) ─────
//   deno run --allow-read tests/presence/old_tables_locked_693_test.mjs
// Migration 0575 takes every write rule and write grant away from signed-out and signed-in people on
// sixteen old tables, keeping their reads as they were; 0576 drops 29 old tables nothing reads. This
// holds the two files to that, and walks the code for any use of a dropped table. The grants
// themselves are tried on a real database by tests/isolation/db_rules_test.mjs in the walls job.

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const strip = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');

const LOCKED = ['activity_log', 'approvals', 'client_growth_tasks', 'client_onboarding', 'clients', 'dp_events', 'dp_feedback', 'email_templates', 'files', 'growth_messages', 'growth_quotes', 'growth_tasks', 'intake_forms', 'messages', 'notifications', 'recommendations'];
const m575 = strip(read('supabase/migrations/0575_old_tables_no_browser_writes.sql'));
const revoked = new Set([...m575.matchAll(/revoke insert, update, delete, truncate on public\.(\w+) from anon, authenticated;/g)].map((m) => m[1]));
ok('0575 takes every write grant from signed-out and signed-in people on the sixteen tables', LOCKED.every((t) => revoked.has(t)) && revoked.size === LOCKED.length, [...revoked].join(','));
// a pack runs again on a database that already has every change, 0576's drops included
const guarded = LOCKED.filter((t) => new RegExp(`if to_regclass\\('public\\.${t}'\\) is not null then`).test(m575));
ok('…each table only while it is there, so the pack runs cleanly after 0576 dropped some', guarded.length === LOCKED.length, LOCKED.filter((t) => !guarded.includes(t)).join(', '));
ok('…and makes no rule that writes: every rule it makes is a read', !/create policy [^;]* for (insert|update|delete|all)\b/i.test(m575) && (m575.match(/create policy [^;]* for select to authenticated using/g) || []).length === 5);
const writeRules = ['activity_log_delete', 'activity_log_insert', 'activity_log_update', 'approvals_update', 'client_onboarding_delete', 'client_onboarding_insert', 'client_onboarding_update', 'clients_delete', 'clients_insert', 'clients_update', 'dp_events_insert', 'dp_feedback_insert', 'files_delete', 'files_insert', 'files_update', 'intake_forms_delete', 'intake_forms_insert', 'intake_forms_update', 'messages_insert', 'notifications_delete', 'notifications_insert', 'notifications_update', 'recommendations_delete', 'recommendations_insert', 'recommendations_update', 'client_growth_tasks_client_rw', 'email_templates_staff', 'growth_messages_client_rw', 'growth_quotes_client_rw', 'growth_tasks_all'];
const notDropped = writeRules.filter((p) => !new RegExp(`drop policy if exists ${p} on public\\.`).test(m575));
ok('…and drops each write rule production had (read Dec 13), the five "all" rules included', notDropped.length === 0, notDropped.join(', '));
ok('…and never touches a read rule or a read grant', !/drop policy if exists \w+_select\b/.test(m575) && !/revoke[^;]*\bselect\b/i.test(m575));

const m576 = strip(read('supabase/migrations/0576_old_tables_dropped.sql'));
const dropped = (/drop table if exists([^;]+);/.exec(m576)?.[1] || '').split(',').map((s) => s.trim().replace(/^public\./, '')).filter(Boolean);
ok('0576 drops 29 old tables, with no cascade', dropped.length === 29 && !/cascade/i.test(m576));
// the coordinator's review of PR 701: the one function that wrote to one of them goes too, after the
// tables, so a table drop that stops leaves it as well
ok('…and ai_log() (0013), the one function that wrote to one of them, after the tables', /drop table if exists[^;]+;\s*drop function if exists public\.ai_log\(text,text,text,text,text,boolean,boolean,integer,integer,integer,integer,integer,integer,boolean,text,uuid\);/.test(m576));
const KEPT = ['growth_tasks', 'partnership_goals', 'monthly_reviews', 'work_log', 'dp_events', 'dp_feedback', 'presence_regions', 'presence_notes', 'presence_ai_usage_events', 'clients', 'files', 'messages', 'approvals', 'notifications'];
ok('…and none that something still hangs on or names (views, links, erase lists, the old admin page, the live tables)', KEPT.every((t) => !dropped.includes(t)));

// The walk: no server function, page, script, workflow or test names a dropped table
const SKIP = /^(supabase\/migrations|docs|reports|node_modules|dist|test-results|playwright-report|\.git|vendor)(\/|$)/;
const hits = [];
function walk(dir) {
  for (const e of Deno.readDirSync(new URL(dir || './', ROOT))) {
    const p = (dir ? dir + '/' : '') + e.name;
    if (SKIP.test(p) || p.startsWith('.worktrees')) continue;
    if (e.isDirectory) { walk(p); continue; }
    if (!/\.(ts|mjs|js|html|sh|yml|sql|json)$/.test(e.name) || p === 'tests/presence/old_tables_locked_693_test.mjs') continue;
    const text = read(p);
    for (const t of dropped) if (new RegExp(`(^|[^\\w])${t}([^\\w]|$)`).test(text)) hits.push(`${p}: ${t}`);
  }
}
walk('');
// one suite names project_surveys only to say no page writes to it any more
const allowed = new Set(['tests/presence/client_portal_bugs_test.mjs: project_surveys']);
const real = hits.filter((h) => !allowed.has(h));
ok('no server function, page, script, workflow or test uses a dropped table', real.length === 0, real.slice(0, 8).join(' | '));

const passed = results.filter((r) => r.p).length;
console.log(`\n════ OLD TABLES (ITEM 693): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
