-- rollback: alter table public.presence_settings drop column if exists footer_columns;
--   delete from public.presence_change_ledger where number = 401;   -- takes 0401 out of the change ledger, so the next release stops and asks for it
--
-- ── Columns of links in the footer (builder item 622) ──
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS ITEM 622 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Settings reads and saves
-- everything as before, and the footer's columns can't be saved yet.
--
-- WHY (Dec 6 2026, the studio's own site rebuilt on Studio OS)
--   The footer held the business's name, address, phone, email, hours and social links, and
--   nothing else. The studio's own site has three columns of links there.
--
-- WHAT CHANGES
--   presence_settings.footer_columns: up to three titled columns of links, as one small JSON
--   value. Null (the default, and every site today) is none. The code makes it safe at publish
--   (lib/footer_columns.ts normalizeFooterColumns). Read and written only through the server, as
--   every other setting (row security as before).
alter table public.presence_settings add column if not exists footer_columns jsonb;

comment on column public.presence_settings.footer_columns is
  'Builder item 622: up to three titled columns of links in the footer, [{title, links:[{label, href}]}]; null = none. Made safe at publish by lib/footer_columns.ts.';

select public.presence_ledger_note(401, 'footer_columns');
