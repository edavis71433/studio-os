// ── A stand-in database that refuses what the real one refuses (builder item 885) ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/strict_db_885_test.mjs
// Two faults hid on one night because the tests' stand-in took what the real database turns down: a
// project event of a kind its table's list never had, written and refused every time with nobody told,
// and an export filtered on a column its table doesn't have, so the file could never arrive. This holds
//   · the reader (schema_from_migrations.mjs): each list a column is held to, followed through the
//     migrations by the rule's own name, so the last one wins, on made-up SQL and on real tables;
//   · the stand-in (fake_pgrst.mjs): a value off the list, a column or a table that isn't there, each
//     answered as PostgREST answers it.
// The reader was held against a real Postgres when it was written (Dec 21 2026: every migration but the
// fenced three, run on PGlite): 193 tables, 2,517 columns and 198 lists, name by name, no difference.
// The made-up SQL below was put to it too.
import { allowedLists, listOf, readMigrations, schemaFromSql } from './schema_from_migrations.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (...sql) => schemaFromSql(sql.map((s, i) => [`000${i}_x.sql`, s]));
const lists = (r) => allowedLists(r.tables);
const is = (n, got, want) => ok(n, same(got, want), JSON.stringify(got));

// ── A rule that is a list, and one that isn't ──
is('in (…)', listOf(`kind in ('a', 'it''s', '')`), { column: 'kind', allowed: ['a', "it's", ''] });
is('= any (array[…]), as a dump writes it', listOf(`(("kind" = ANY (ARRAY['a'::"text", 'b'::character varying(20)])))`), { column: 'kind', allowed: ['a', 'b'] });
is('one value, a number, a yes', [`kind = 'only'`, 'size in (5, 7.5)', 'manual = true'].map((r) => listOf(r)?.allowed), [['only'], [5, 7.5], [true]]);
is('empty or on the list', listOf(`kind is null or kind in ('a')`), { column: 'kind', allowed: ['a'] });
is('no list in a length, a range, a pattern beside a list, another column’s test, a sum or a not', [`char_length(kind) <= 40`, 'size between 1 and 5', `kind in ('a') or kind ~ '^b'`, `kind in ('a') or other = 'b'`, `other is null or kind in ('a')`, `kind in ('a') and size > 1`, `coalesce(kind, 'a') in ('a')`, `kind not in ('a')`, 'email = lower(email)', 'first = last'].map(listOf), Array(10).fill(null));

// ── Followed through the migrations ──
const start = `create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'a;b' check (kind in ('a;b', 'c)--d', 'e''f')),   -- a comment with check (kind in ('no'))
  /* another; */ size int check (size in (1, 2)) , note text check (char_length(note) <= 9), "state" text,
  constraint jobs_state_ok check (("state" = any (array['on'::text, 'off'::text]))), check (size > 0 or note = 'x')
);`;
const made = read(start);
is('a list in create table, in the column’s own line and in a rule of its own, quotes and comments and all', lists(made), { 'jobs.kind': ['a;b', 'c)--d', "e'f"], 'jobs.size': [1, 2], 'jobs.state': ['on', 'off'] });
is('…the columns beside them as before', [made.tables.jobs.kind.notNull, made.tables.jobs.kind.hasDefault, made.tables.jobs.size.notNull, made.tables.jobs.note.hasDefault], [true, true, false, false]);
is('…each rule under the name Postgres gives it', Object.keys(made.rules.jobs), ['jobs_kind_check', 'jobs_size_check', 'jobs_note_check', 'jobs_state_ok', 'jobs_check']);
is('a list on add column, and none when the column is already there', lists(read(start, `alter table public.jobs add column if not exists via text not null default '' check (via in ('', 'web')), add column if not exists size int check (size in (9));`)), { ...lists(made), 'jobs.via': ['', 'web'] });
is('dropped and added again, the last one wins', lists(read(start, `alter table jobs drop constraint if exists jobs_kind_check; alter table jobs add constraint jobs_kind_check check (kind in ('a;b', 'new')) not valid;`, `alter table jobs drop constraint jobs_state_ok, add constraint jobs_state_ok check (state in ('on'));`)), { 'jobs.kind': ['a;b', 'new'], 'jobs.size': [1, 2], 'jobs.state': ['on'] });
is('dropped and not added again, the column takes anything', lists(read(start, 'alter table jobs drop constraint jobs_kind_check;'))['jobs.kind'], undefined);
is('two rules on one column: only what both allow', lists(read(start, `alter table jobs add check (kind in ('a;b', 'z'));`))['jobs.kind'], ['a;b']);
is('…and the second takes the next name', Object.keys(read(start, `alter table jobs add check (kind in ('z'));`).rules.jobs).includes('jobs_kind_check1'), true);
is('a list goes with its column when it is renamed, and goes when it is dropped', lists(read(start, 'alter table jobs rename column kind to sort; alter table jobs drop column size; alter table jobs rename to tasks;')), { 'tasks.sort': ['a;b', 'c)--d', "e'f"], 'tasks.state': ['on', 'off'] });
is('…and with its table', lists(read(start, 'drop table if exists public.jobs;')), {});
const long = `create table presence_very_long_table_name_for_a_booking_system (another_long_column_name text check (another_long_column_name in ('x')));`;
is('a name longer than 63 letters is cut as Postgres cuts it', Object.keys(read(long).rules.presence_very_long_table_name_for_a_booking_system), ['presence_very_long_table_name_fo_another_long_column_name_check']);
is('a function’s own words are not run', lists(read(start, `create function f() returns void language plpgsql as $$ begin alter table jobs drop constraint jobs_kind_check; end $$;`)), lists(made));

// ── The rules a do block works out as it runs, in the shapes the migrations use ──
const every = `do $$ declare c text; begin for c in select conname from pg_constraint where conrelid = 'public.jobs'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop execute format('alter table public.jobs drop constraint %I', c); end loop; end $$;`;
is('every rule that says a word, dropped (as 0018, 0111 and 0223 do)', lists(read(start, `${every} alter table public.jobs add constraint jobs_kind_check check (kind in ('z'));`))['jobs.kind'], ['z']);
is('the one that says it, dropped by name and written again (0082, 0085, 0129)', lists(read(start, `do $$ declare c text; begin select conname into c from pg_constraint where conrelid = 'public.jobs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%KIND%'; if c is not null then execute 'alter table public.jobs drop constraint ' || quote_ident(c); end if; alter table public.jobs add constraint jobs_kind_check check (kind in ('y')); exception when others then null; end $$;`))['jobs.kind'], ['y']);
const guarded = `do $$ begin if not exists (select 1 from pg_constraint where conname = 'jobs_note_ok') then alter table public.jobs add constraint jobs_note_ok check (note in ('n')); end if; end $$;`;
is('one added only when it isn’t there (0073, 0287, 0382, 0383)', [lists(read(start, guarded))['jobs.note'], lists(read(start, guarded, guarded.replace("('n')", "('other')")))['jobs.note']], [['n'], ['n']]);
const rebuilt = (words) => `do $$ declare want text[] := array[${words}]; have text[]; begin
  select coalesce(array_agg(distinct m[1]), '{}') into have from pg_constraint c cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'public.jobs'::regclass and c.conname = 'jobs_state_ok';
  want := array(select distinct k from unnest(have || want) as k order by k);
  alter table public.jobs drop constraint if exists jobs_state_ok;
  execute format('alter table public.jobs add constraint jobs_state_ok check (state in (%s))', (select string_agg(quote_literal(k), ', ' order by k) from unnest(want) as k)); end $$;`;
is('a list rebuilt from what is there and what is wanted, twice over (0305, 0307, 0359, 0425, 0555)', lists(read(start, rebuilt(`'held'`), rebuilt(`'gone', 'on'`)))['jobs.state'], ['gone', 'held', 'off', 'on']);
is('…which loses a word with a capital or a number in it, as it would there', lists(read(start.replace("'on'::text", "'on2'::text, 'On'::text, 'on'::text"), rebuilt(`'held'`)))['jobs.state'], ['held', 'off', 'on']);
is('a do block that changes a rule in a way not known here says so', [read(start, every).unread.length, read(start, `do $$ begin execute 'alter table public.jobs drop constraint ' || (select max(conname) from pg_constraint); end $$;`).unread.length, read(start, `do $$ begin execute format('alter table %I add constraint x check (kind in (''q''))', 'jobs'); end $$;`).unread.length], [0, 1, 1]);

// ── The repository's own ──
const R = readMigrations(), L = lists(R);
ok('every do block that changes a table is one the reader knows', R.unread.length === 0, `teach doBlock in schema_from_migrations.mjs this shape, then add it above: ${R.unread.join(' | ')}`);
const notLists = Object.entries(R.rules).flatMap(([t, rs]) => Object.entries(rs).filter(([, r]) => !r.list && /\b(in|any) ?\(/i.test(r.rule.replace(/'[^']*'/g, '').replace(/position\([^)]*\)/gi, ''))).map(([n]) => `${t}: ${n}`));
is('every rule with a list in it is read as one, but the two that say more than a list', notLists, ['suppressed_emails: suppressed_emails_scope_ok', 'suppressed_emails: suppressed_emails_hard_is_all']);
ok('it finds the lists there are', Object.keys(L).length >= 195 && Object.values(L).every((v) => v.length > 0), `${Object.keys(L).length}`);
const has = (k, ...v) => ok(`${k} takes ${v.join(', ')}`, v.every((x) => L[k]?.includes(x)), JSON.stringify(L[k]));
has('presence_project_events.kind', 'project_created', 'client_reminded', 'client_upload', 'task_done', 'checklist_steps_added');   // 0075, then rebuilt by 0305 and 0307
has('presence_plan_notices.kind', 'capacity', 'care_month', 'upload_warning', 'domain_spend');                                  // 0037, a dozen lists since, rebuilt by 0359, 0425 and 0555
has('presence_appointments.status', 'pending', 'no_show', 'held');                                                               // 0099, 0100, 0383
is('a site’s states, as 0018 widened them', L['presence_sites.status'], ['draft', 'provisioning', 'ready', 'live', 'paused', 'archived', 'deleting']);
is('a plan’s states, widened in a do block (0082)', L['presence_entitlements.status'], ['active', 'paused', 'lapsed', 'deleted']);
is('a website enquiry’s states, widened in two (0085, 0129)', L['presence_form_submissions.status'], ['new', 'read', 'replied', 'archived', 'not_a_fit', 'converted']);
is('a map scan’s sizes, as numbers', L['presence_rank_grid_scans.size'], [5, 7]);

// ── The stand-in ──
const SITE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const said = []; const err = console.error; console.error = (...a) => said.push(a.join(' '));
const ask = async (path, method = 'GET', body) => { const r = await fetch(`https://db.test/rest/v1/${path}`, { method, headers: { Authorization: 'Bearer svc-key', Prefer: 'return=representation' }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const env = (on) => { for (const k of ['COLUMNS', 'CHECKS', 'NOT_NULL']) { if (on) Deno.env.set(`FAKE_PGRST_${k}`, 'all'); else Deno.env.delete(`FAKE_PGRST_${k}`); } };
const before = Object.fromEntries(['COLUMNS', 'CHECKS', 'NOT_NULL'].map((k) => [k, Deno.env.get(`FAKE_PGRST_${k}`)])); env(false);

let db = installFakePostgrest({ checks: true });
let r = await ask('presence_project_events', 'POST', { site_id: SITE, kind: 'made_up_kind' });
is('a kind the list never had is refused, as PostgREST says it', [r.status, r.body?.code, r.body?.message], [400, '23514', 'new row for relation "presence_project_events" violates check constraint "presence_project_events_kind_check"']);
is('…and nothing is written', db.tables.presence_project_events, []);
r = await ask('presence_project_events', 'POST', [{ site_id: SITE, kind: 'note' }, { site_id: SITE, kind: 'made_up_kind' }]);
is('one row off the list refuses them all', [r.status, db.tables.presence_project_events.length], [400, 0]);
r = await ask('presence_project_events', 'POST', { site_id: SITE, kind: 'note' });
is('a kind on the list goes in', [r.status, db.tables.presence_project_events.length], [201, 1]);
r = await ask(`presence_project_events?site_id=eq.${SITE}`, 'PATCH', { kind: 'made_up_kind' });
is('a change to one off the list is refused, and the row stays as it was', [r.status, r.body?.code, db.tables.presence_project_events[0].kind], [400, '23514', 'note']);
r = await ask('presence_invoices', 'POST', { site_id: SITE, dispute_status: null });
is('a null passes a list, as it does there', r.status, 201);
r = await ask('presence_rank_grid_scans', 'POST', { site_id: SITE, size: '7', spacing_mi: 0.5 });
is('a number passes as a number or as its words', [r.status, (await ask('presence_rank_grid_scans', 'POST', { site_id: SITE, size: 6 })).body?.code], [201, '23514']);
r = await ask('presence_invoices', 'POST', { site_id: SITE, purpose: 'gift', status: 'open', dispute_status: 'maybe' });
ok('two off their lists: the rule first by name answers', /"presence_invoices_dispute_status_check"/.test(r.body?.message || ''), JSON.stringify(r.body));
is('each refusal is kept, with what sent it', [db.refused.length, db.refused[0].method, db.refused[0].table, db.refused[0].code, /strict_db_885_test\.mjs:\d+/.test(db.refused[0].from)], [5, 'POST', 'presence_project_events', '23514', true]);
is('a switch the suite turned on itself says nothing aloud', said.length, 0);

db = installFakePostgrest({ columns: true });
r = await ask(`presence_sites?or=(status.eq.live,and(status.eq.draft,made_up.eq.1))`);
is('a made-up column inside or=(…) is refused as one in a filter is', [r.status, r.body?.code, r.body?.message], [400, '42703', 'column presence_sites.made_up does not exist']);
r = await ask('presence_made_up?select=id');
is('a table there isn’t is refused', [r.status, r.body?.code], [404, 'PGRST205']);
is('…a view and a database function are not', [(await ask('v_partnership_overview?select=*')).status, (await ask('rpc/presence_made_up', 'POST', {})).status], [200, 201]);

db = installFakePostgrest();
r = await ask('presence_project_events?made_up=eq.1');
is('with nothing asked for, nothing is checked', [r.status, (await ask('presence_project_events', 'POST', { site_id: null, kind: 'made_up_kind' })).status, said.length], [200, 201, 0]);
env(true); db = installFakePostgrest(); env(false);
is('FAKE_PGRST_…=all turns each on for a suite that didn’t ask', [(await ask('presence_project_events?made_up=eq.1')).body?.code, (await ask('presence_project_events', 'POST', { site_id: SITE, project_id: SITE, kind: 'made_up_kind' })).body?.code, (await ask('presence_project_events', 'POST', { site_id: null, project_id: SITE, kind: 'note' })).body?.code], ['42703', '23514', '23502']);
ok('…and says each refusal aloud, with the rule and what sent it', said.length === 3 && said.every((s) => /^REFUSED  .* from .*strict_db_885_test\.mjs:\d+/.test(s)) && /presence_project_events_kind_check/.test(said[1]), said.join(' | '));
for (const [k, v] of Object.entries(before)) if (v !== undefined) Deno.env.set(`FAKE_PGRST_${k}`, v);
console.error = err;

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
