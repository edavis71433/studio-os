-- ── Stock photos saved with their original's size publish at their real size (builder item 763) ──
-- APPLY BEFORE THE RELEASE THAT SHIPS IT (the release refuses to go out until production's change
-- ledger has this number). Until it lands nothing breaks: those photos keep the sizes they have.
--
-- WHY
--   A stock photo is downloaded from Pexels as its "large2x" file, which fits inside 1,880 by 1,300
--   pixels, but until round eight (PR 699) it was saved with the size of the photo's original, often
--   4,000 by 6,000. The publish then offered the photo at widths its file never had (a 1,600 px
--   size from an 867 px file) and drew its frame in the wrong shape. Round eight saves new ones at
--   the size of the file downloaded (lib/stock/image_size.ts); this puts right the ones saved before.
--
-- WHAT
--   Each live Pexels stock photo whose saved size is bigger than that box is given the size its
--   file has: its original scaled down to fit inside 1,880 by 1,300, the shape kept (as the download
--   is), rounded to whole pixels. A photo already the right size, an uploaded photo and any other
--   source are not touched. Changes no file.

update public.presence_media
   set width  = greatest(1, round(width  * least(1880.0 / width, 1300.0 / height, 1.0))::int),
       height = greatest(1, round(height * least(1880.0 / width, 1300.0 / height, 1.0))::int)
 where collection = 'stock'
   and coalesce(metadata ->> 'source', '') = 'pexels'
   and deleted_at is null
   and width > 0 and height > 0
   and (width > 1880 or height > 1300);

select public.presence_ledger_note(590, 'stock_photo_sizes');
-- rollback: not needed (the sizes before were wrong); the photos' files are unchanged. Its number stays in the change ledger.
