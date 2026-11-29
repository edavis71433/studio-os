// ── Builder items 440 and 441: the two database changes and the packs that carry them ──
//   deno run --allow-read --allow-env tests/presence/safety_packs_440_441_test.mjs
// A pack is what runs on production, by hand; the migration is what every scratch database
// runs (the rehearsal runs both, the pack twice). So each pack must run exactly its
// migration's statements, and the ten tables 0294 makes read-only must be the ten the server
// now writes for an owner (lib/db.ts OWNER_DRAFT_TABLES), or an owner's save would fail.
// The SQL text is the contract here. That the SQL does what it says is the rehearsal's job
// and the walls test's (tests/isolation, section [I]).
Deno.env.set('SUPABASE_URL', 'http://stub.local');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const m293 = read('supabase/migrations/0293_lock_old_functions.sql'), p293 = read('docs/presence/APPLY-0293-prod.sql');
const m294 = read('supabase/migrations/0294_client_rules_read_only.sql'), p294 = read('docs/presence/APPLY-0294-prod.sql');
// the statements from step 1 to the ledger line (a migration) or to the checks (a pack), comments dropped
const steps = (sql, end) => sql.slice(sql.indexOf('-- 1. '), sql.indexOf(end)).split('\n').map((l) => l.replace(/^\s*--.*$/, '').trim()).filter(Boolean).join(' ');
const { OWNER_DRAFT_TABLES } = await import('../../supabase/functions/presence/lib/db.ts');
const listIn = (sql) => [...(sql.match(/foreach t in array array\[([^\]]+)\]/) || ['', ''])[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const namesIn = (sql, step) => [...(sql.slice(sql.indexOf(`-- ${step}. `)).match(/p\.proname in \(([^)]+)\)/) || ['', ''])[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

ok('APPLY-0293 runs exactly migration 0293', steps(p293, '-- Verify right away').length > 500 && steps(p293, '-- Verify right away') === steps(m293, 'select public.presence_ledger_note('));
ok('APPLY-0294 runs exactly migration 0294', steps(p294, '-- Verify right away').length > 500 && steps(p294, '-- Verify right away') === steps(m294, 'select public.presence_ledger_note('));
const ten = listIn(m294);
ok('0294 makes read-only the ten tables the server now writes for an owner', ten.length === 10 && ten.length === OWNER_DRAFT_TABLES.size && ten.every((t) => OWNER_DRAFT_TABLES.has(t)), ten.join(','));
ok('0293 closes emit and the unused helpers to everyone but the server', ['emit', 'project_apply_event', 'has_role', 'current_agency_ids', 'is_agency_admin'].every((f) => namesIn(m293, 1).includes(f)) && /revoke execute on function %s from public, anon, authenticated', f\);\s+execute format\('grant execute on function %s to service_role'/.test(m293));
ok('0293 leaves the rule helpers to signed-in callers and the server', ['my_client_ids', 'current_tenant_ids', 'dds_is_staff', 'dds_my_contact_id'].every((f) => namesIn(m293, 3).includes(f)) && /grant execute on function %s to authenticated, service_role/.test(m293));
ok('0293 never takes the right to run dds_tenant(), the default of nine tenant_id columns', ![1, 3, 4].some((n) => namesIn(m293, n).includes('dds_tenant')) && namesIn(m293, 5).includes('dds_tenant'));
ok('0293: a new function is the server\'s from the start (0141\'s lesson)', /alter default privileges for role postgres revoke execute on functions from public;\nalter default privileges for role postgres in schema public grant execute on functions to service_role;/.test(m293));
ok('APPLY-0294 says to run only once the release with the server half is live', /ONLY AFTER the release\s*\n?--\s*carrying pull request 523 is live/.test(p294));

const failed = results.filter((x) => !x).length;
console.log(`\n════ SAFETY PACKS (items 440 and 441): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
