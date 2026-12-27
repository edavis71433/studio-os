-- ── Outside tools the studio names, and a client's own fonts (builder item 554) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS ITEM 554 (the release refuses to go out until
-- production's change ledger has this number). Until it lands, Settings reads and saves as
-- before, the Outside tool section has no tools to pick, and a font upload says the database
-- needs an update.
--
-- WHY (Nov 29 2026 whole-product check, 18-holistic-sitefeatures.md gaps 11 and 12; Eric, Nov 30: yes)
--   A salon's booking, a restaurant's tables or a donation box from another company could not be
--   shown on a client's page, and a client's own brand font could not be used.
--
-- WHAT CHANGES
--   presence_settings.outside_tools: the tools the studio names for one site, a list of
--   {id, name, url}, at most six, made safe by lib/outside_tools.ts. Only the studio may change it;
--   each one's address joins that site's safety rule at publish. Null (every site today) is none.
--   presence_settings.own_fonts: the site's own font families, a list of {id, family, css, files},
--   at most two, made safe by lib/own_fonts.ts. Null is none.
--   storage bucket presence-media: may also hold web font files (font/woff2, font/woff, font/ttf,
--   font/otf), kept under fonts/<site>/ and copied to the site at publish. It stays private.
--   Both columns are read and written only through the server, as every other setting.

alter table public.presence_settings add column if not exists outside_tools jsonb;
alter table public.presence_settings add column if not exists own_fonts jsonb;

comment on column public.presence_settings.outside_tools is
  'Builder item 554: the outside tools the studio names for this site, [{id, name, url}], at most six; each joins the site''s frame-src. lib/outside_tools.ts.';
comment on column public.presence_settings.own_fonts is
  'Builder item 554: the site''s own font families, [{id, family, css, files}], at most two; files under fonts/<site>/ in presence-media. lib/own_fonts.ts.';

update storage.buckets
  set allowed_mime_types = (select array_agg(distinct m) from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['font/woff2', 'font/woff', 'font/ttf', 'font/otf']) as m)
  where id = 'presence-media';

select public.presence_ledger_note(390, 'outside_tools_own_fonts');
-- rollback: alter table public.presence_settings drop column if exists outside_tools;
--           alter table public.presence_settings drop column if exists own_fonts;
--           update storage.buckets set allowed_mime_types = array(select m from unnest(allowed_mime_types) as m where m not like 'font/%') where id = 'presence-media';
--           delete from public.presence_change_ledger where number = 390;   -- takes 0390 out of the change ledger, so the next release stops and asks for it
