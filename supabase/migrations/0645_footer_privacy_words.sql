-- rollback: alter table public.presence_settings drop column if exists footer_line, drop column if exists footer_links, drop column if exists privacy_words, drop column if exists privacy_url;
--   delete from public.presence_change_ledger where number = 645;   -- takes 0645 out of the change ledger, so the next release stops and asks for it
--
-- ── Footer and privacy words (builder item 529) ──
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS ITEM 529 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Settings reads and saves
-- everything as before, and Business details doesn't offer the new card yet.
--
-- WHY (the Nov 29 whole-product check, trust and site features)
--   Nowhere on every page was there room for a contractor's licence number, a law office's
--   disclaimer or a link to a Terms page. The privacy page was fixed text that a business could
--   neither add to nor swap for its own page elsewhere.
--
-- WHAT CHANGES
--   presence_settings gets four columns, every site starting empty (nothing drawn changes until an
--   owner fills one in and publishes):
--     footer_line    one line of the owner's own words at the foot of every page ('' = none)
--     footer_links   up to three links beside Privacy and Accessibility, [{label, href}] (null = none)
--     privacy_words  the owner's own words, drawn under the privacy text Studio OS writes ('' = none)
--     privacy_url    the owner's own privacy page on another website, https ('' = the written page)
--   The server checks each as it is saved (lib/footer_words.ts), and the database holds the sizes.
--   Read and written only through the server, as every other setting (row security as before).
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

select public.presence_ledger_note(645, 'footer_privacy_words');
