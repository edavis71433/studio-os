-- ===========================================================================
--  APPLY PACK - migration 0390  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), AFTER APPLY-0389
--  and BEFORE the deploy.yml run that ships builder item 554 (the release refuses to go
--  out until the change ledger has 390). IDEMPOTENT (columns "if not exists", the font
--  kinds added only once), safe to re-run. Adds two empty columns to the site settings,
--  and lets the private media bucket hold web font files; no existing row changes.
--
--  Why: builder list item 554. The studio can name an outside tool for one site (a salon's
--  booking, a restaurant's tables, a donation box), shown on a page once a visitor presses,
--  and a client's own brand font can be uploaded.
--
--  Who can read them: the same as every site setting, only through the server. The bucket
--  stays private.
--
--  If the deploy went first: the Outside tool section would have no tools to pick, and a font
--  upload would say the database needs an update. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_settings drop column if exists outside_tools;
--    alter table public.presence_settings drop column if exists own_fonts;
--    update storage.buckets set allowed_mime_types = array(select m from unnest(allowed_mime_types) as m where m not like 'font/%') where id = 'presence-media';
--    delete from public.presence_change_ledger where number = 390;   -- takes 0390 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0390_outside_tools_own_fonts.sql
-- ===========================================================================

alter table public.presence_settings add column if not exists outside_tools jsonb;
alter table public.presence_settings add column if not exists own_fonts jsonb;

comment on column public.presence_settings.outside_tools is
  'Builder item 554: the outside tools the studio names for this site, [{id, name, url}], at most six; each joins the site''s frame-src. lib/outside_tools.ts.';
comment on column public.presence_settings.own_fonts is
  'Builder item 554: the site''s own font families, [{id, family, css, files}], at most two; files under fonts/<site>/ in presence-media. lib/own_fonts.ts.';

update storage.buckets
  set allowed_mime_types = (select array_agg(distinct m) from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['font/woff2', 'font/woff', 'font/ttf', 'font/otf']) as m)
  where id = 'presence-media';

-- check: both columns are there and empty, and the bucket takes the four font kinds
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_settings' and column_name in ('outside_tools', 'own_fonts')) as columns_added,
       (select count(*) from public.presence_settings where outside_tools is not null or own_fonts is not null) as filled_in,
       (select allowed_mime_types @> array['font/woff2', 'font/woff', 'font/ttf', 'font/otf'] from storage.buckets where id = 'presence-media') as fonts_allowed;

select public.presence_ledger_note(390, 'outside_tools_own_fonts');
