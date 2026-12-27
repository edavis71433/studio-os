-- ===========================================================================
--  APPLY PACK - migration 0645  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the
--  deploy.yml run that ships builder item 529 (the release refuses to go out until
--  the change ledger has 645). IDEMPOTENT (columns "if not exists"), safe to re-run.
--  Adds four empty columns to the site settings; no existing row changes, and no
--  live site changes until its owner fills one in and publishes.
--
--  Why: builder item 529. A site had no room on every page for a licence number,
--  a disclaimer or a link to a Terms page, and its privacy page was fixed text the
--  business could neither add to nor swap for its own page.
--
--  What it keeps, per site:
--    footer_line    one line of the owner's own words at the foot of every page
--    footer_links   up to three links beside Privacy and Accessibility
--    privacy_words  the owner's own words under the written privacy text
--    privacy_url    the owner's own privacy page on another website (https only)
--
--  Who can read it: the same as every site setting, only through the server.
--
--  If the deploy went first: Settings reads and saves as before, and Business
--  details doesn't show the new card. The release gate stops that order.
--
--  Rollback (only if ever needed):
--    alter table public.presence_settings drop column if exists footer_line,
--      drop column if exists footer_links, drop column if exists privacy_words,
--      drop column if exists privacy_url;
--    delete from public.presence_change_ledger where number = 645;   -- takes 0645 out of the change ledger, so the next release stops and asks for it
--
--  Covers: supabase/migrations/0645_footer_privacy_words.sql
-- ===========================================================================

alter table public.presence_settings
  add column if not exists footer_line text not null default '' check (char_length(footer_line) <= 140),
  add column if not exists footer_links jsonb check (footer_links is null or (jsonb_typeof(footer_links) = 'array' and jsonb_array_length(footer_links) <= 3)),
  add column if not exists privacy_words text not null default '' check (char_length(privacy_words) <= 4000),
  add column if not exists privacy_url text not null default '' check (privacy_url = '' or (privacy_url like 'https://%' and char_length(privacy_url) <= 500));

comment on column public.presence_settings.footer_line is
  'Builder item 529: one line of the owner''s own words at the foot of every page, like a licence number, or '''' for none.';
comment on column public.presence_settings.footer_links is
  'Builder item 529: up to three footer links beside Privacy and Accessibility, [{label, href}], each a page of the site or https, or null for none.';
comment on column public.presence_settings.privacy_words is
  'Builder item 529: the owner''s own words, drawn under the written privacy text, or '''' for none.';
comment on column public.presence_settings.privacy_url is
  'Builder item 529: the owner''s own privacy page on another website (https), which the footer''s Privacy link opens and /privacy/ forwards to, or '''' for the written page.';

-- check: the four columns are there and empty everywhere
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'presence_settings'
          and column_name in ('footer_line', 'footer_links', 'privacy_words', 'privacy_url')) as columns_added,
       (select count(*) from public.presence_settings
          where footer_line <> '' or footer_links is not null or privacy_words <> '' or privacy_url <> '') as with_words;

select public.presence_ledger_note(645, 'footer_privacy_words');
