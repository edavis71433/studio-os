-- Supabase's own tables, moved on (scripts/restore-rehearsal-check.sh). Supabase changes its sign-in and file tables
-- when it likes, and production has a change before the version our tools start does. Run as Supabase's own owner on
-- the scratch database the made-up copy is read from, so the copy comes from a newer Supabase than the one it is
-- loaded into. A name it already has stays as it is, so this goes on working when the version is raised.

-- What production had by December 27 2026 and version 2.122.0 doesn't (Supabase's public changes: sign-in
-- 20260911120000, 20261030120000 and 20261116120000, files 76 and 79).
alter table auth.one_time_tokens add column if not exists link_token_hash text;
alter table auth.saml_providers add column if not exists dedicated_scope boolean;
alter table auth.custom_oauth_providers add column if not exists client_auth_method text not null default 'client_secret', add column if not exists client_assertion_audience text;
create table if not exists storage.bucket_lifecycle_states (bucket_id text primary key references storage.buckets (id) on delete cascade, generation uuid, next_run_at timestamptz,
  claim_id uuid, claim_until timestamptz, continuation jsonb, last_started_at timestamptz, last_completed_at timestamptz, last_success_at timestamptz, last_result jsonb,
  failure_count integer not null default 0, last_error jsonb, updated_at timestamptz not null default now());
create table if not exists storage.lifecycle_abandoned_artifacts (bucket_id text not null, key text not null, name text not null, version text, attempted_at timestamptz not null default now(), primary key (bucket_id, key));
update auth.one_time_tokens set link_token_hash = 'made-up';

-- …and what nobody has yet: a column with something in it, in the middle of the table that matters most, an empty
-- one, a table with rows and a counter of its own, and an empty table.
alter table auth.users add column made_up_note text, add column made_up_flag boolean not null default false;
update auth.users set made_up_note = E'made\tup';
alter table storage.objects add column made_up_size bigint;
create table auth.made_up_things (id bigserial primary key, said text not null);
insert into auth.made_up_things (said) values ('one'), ('two');
create table storage.made_up_empty (id uuid primary key);
do $$ declare t text; begin
  foreach t in array array['storage.bucket_lifecycle_states', 'storage.lifecycle_abandoned_artifacts', 'storage.made_up_empty', 'auth.made_up_things'] loop
    execute format('grant select on %s to postgres', t);   -- as Supabase leaves them: the owner of a project may read them, for a copy
  end loop;
end $$;
grant select on sequence auth.made_up_things_id_seq to postgres;
