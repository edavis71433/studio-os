-- ===========================================================================
--  APPLY PACK - migration 0590  (owner-apply, prod)
-- ===========================================================================
--  Run this ONCE (Supabase -> SQL Editor, or the Supabase connector), BEFORE the deploy.yml
--  run that ships round nine's sites fixes (the release refuses to go out until the change
--  ledger has 590). IDEMPOTENT: a photo put right is no longer bigger than the box, so a second
--  run changes nothing.
--
--  Why: the sixth full review (Dec 13 2026), report 02 finding 6, and the round-eight review of
--  PR 699. Stock photos are downloaded from Pexels as their "large2x" file, which fits inside
--  1,880 by 1,300 pixels, but those saved before PR 699 kept the size of the photo's original
--  (often 4,000 by 6,000). Their pages offered sizes the file never had. Each such photo now gets
--  the size its file has: the original scaled to fit inside that box, the shape kept.
--
--  Touches only live Pexels stock photos saved bigger than the box. No file changes; the next
--  publish of each site draws those photos at their real size.
--
--  Covers: supabase/migrations/0590_stock_photo_sizes.sql
-- ===========================================================================

-- before: how many photos will be put right, by site
select site_id, count(*) as stock_photos_to_fix
  from public.presence_media
 where collection = 'stock' and coalesce(metadata ->> 'source', '') = 'pexels' and deleted_at is null
   and width > 0 and height > 0 and (width > 1880 or height > 1300)
 group by site_id order by 2 desc;

update public.presence_media
   set width  = greatest(1, round(width  * least(1880.0 / width, 1300.0 / height, 1.0))::int),
       height = greatest(1, round(height * least(1880.0 / width, 1300.0 / height, 1.0))::int)
 where collection = 'stock'
   and coalesce(metadata ->> 'source', '') = 'pexels'
   and deleted_at is null
   and width > 0 and height > 0
   and (width > 1880 or height > 1300);

-- check: none is left bigger than the box
select count(*) as still_too_big
  from public.presence_media
 where collection = 'stock' and coalesce(metadata ->> 'source', '') = 'pexels' and deleted_at is null
   and (width > 1880 or height > 1300);

select public.presence_ledger_note(590, 'stock_photo_sizes');
