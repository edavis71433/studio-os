-- Made-up rows for the check of the weekly restore rehearsal (scripts/restore-rehearsal-check.sh), put into a
-- scratch database that holds every database change: one client a studio looks after, as the server's question
-- needs one, words that are hard to copy, and a row in every other table that takes one.
--   psql -v owner=<the made-up owner's sign-in> -v mate=<another's> -f tests/restore/rows.sql
\set studio '00000000-0000-4000-8000-0000000000a1'
\set client '00000000-0000-4000-8000-0000000000b1'
\set site '00000000-0000-4000-8000-0000000000c1'
insert into public.tenants (id, name, slug) values ('00000000-0000-0000-0000-000000000001', 'Made-up tenant', 'made-up') on conflict do nothing;
insert into public.agencies (id, slug, name) values ('00000000-0000-0000-0000-000000000001', 'made-up', 'Made-up agency') on conflict do nothing;
insert into public.clients (id, name, email, contact_email, tenant_id) values (:'client', 'Maple & Main', 'maple@restore.test', 'maple@restore.test', '00000000-0000-0000-0000-000000000001');
insert into public.presence_entitlements (client_id, product, status) values (:'client', 'presence', 'active');
insert into public.presence_sites (id, client_id, status) values (:'site', :'client', 'ready');
insert into public.presence_identity (site_id, business_name) values (:'site', 'Maple & Main');
insert into public.presence_agencies (id, name) values (:'studio', 'Made-up studio');
insert into public.presence_agency_members (agency_id, email, user_id, role) values (:'studio', 'owner@restore.test', :'owner', 'owner'), (:'studio', 'mate@restore.test', :'mate', 'designer');
insert into public.presence_agency_clients (site_id, agency_id, notes) values (:'site', :'studio',
  E'A tab\there, a line\nof its own, a back\\slash, "quotes" and ''these'', \\N and \\.\n\\.\nCOPY "public"."clients" ("id") FROM stdin;\n-- end of the copy: 1 tables, 1 rows\nCaf\u00e9 \u2615 \U0001F331');

-- Every other table: one row, with something made up in each column that has to have something. The copy's own load
-- turns the same switch: no trigger runs, and a row may point at one that isn't there.
set session_replication_role = replica;
do $rows$
declare t record; col record; names text; vals text; val text; filled int := 0; of_them int := 0; took bigint;
begin
  for t in select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e') order by c.relname
  loop
    of_them := of_them + 1;
    execute format('select count(*) from public.%I', t.relname) into took;
    if took > 0 then filled := filled + 1; continue; end if;
    names := ''; vals := '';
    for col in select a.attname, format_type(a.atttypid, a.atttypmod) as kind, y.typtype from pg_attribute a join pg_type y on y.oid = a.atttypid
      where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = ''
    loop
      val := case when col.kind like '%[]' then quote_literal('{}') when col.kind = 'uuid' then 'gen_random_uuid()' when col.kind = 'boolean' then 'false'
        when col.kind ~ '^(int|big|small|num|double|real)' then '1' when col.kind like 'json%' then quote_literal('{"made":"up"}') when col.kind ~ '^(date|time)' then 'now()'
        when col.kind = 'bytea' then quote_literal('\x00ff') when col.kind = 'inet' then quote_literal('127.0.0.1') when col.typtype = 'e' then format('(enum_range(null::%s))[1]', col.kind)
        else quote_literal('made-up') end;
      names := names || case when names = '' then '' else ', ' end || quote_ident(col.attname);
      vals := vals || case when vals = '' then '' else ', ' end || val;
    end loop;
    begin
      if names = '' then execute format('insert into public.%I default values', t.relname);
      else execute format('insert into public.%I (%s) values (%s)', t.relname, names, vals); end if;
      filled := filled + 1;
    exception when others then null;   -- a table with a rule about its words: it stays empty, and an empty table is copied too
    end;
  end loop;
  if filled * 2 < of_them then raise exception 'only % of % tables took a made-up row', filled, of_them; end if;
end $rows$;
reset session_replication_role;
