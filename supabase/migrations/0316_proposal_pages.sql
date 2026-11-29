-- 0316 — A proposal as a page (sales item 178, Nov 29 2026 review; drawn in Figma, file
-- HSP7ScFSz2mg1xGzHRrEZi, page 471:2, direction A with C's live total).
--
-- presence_proposals
--   page   the proposal's page: its design, its cover, its sections (what they asked for, what
--          the studio will do, when, a short letter, about me...) and the price table the client
--          chooses from (lines that are always in, packages to pick one of, add-ons to tick).
--          Null for a proposal made before this, which reads exactly as it did.
--          line_items stays the price. It holds the lines of the choice the client starts on,
--          and once they accept, the lines of what they chose, written in the same guarded
--          write as the status (routes/sales.ts). So the deal's value, the agreement, the
--          deposit, the parts and every invoice read the chosen price with no change.
--          page.chosen keeps what they chose and when (lib/proposal_page.ts).
-- presence_sales_templates
--   page   a saved proposal that is a page keeps its page, to start the next one from.
-- Each check keeps a page an object of at most 200 kB; the editor makes a few kilobytes.
-- No status list, deal-event kind or notice kind changes.

alter table public.presence_proposals add column if not exists page jsonb;
alter table public.presence_sales_templates add column if not exists page jsonb;

alter table public.presence_proposals drop constraint if exists presence_proposals_page_check;
alter table public.presence_proposals add constraint presence_proposals_page_check
  check (page is null or (jsonb_typeof(page) = 'object' and octet_length(page::text) <= 200000));
alter table public.presence_sales_templates drop constraint if exists presence_sales_templates_page_check;
alter table public.presence_sales_templates add constraint presence_sales_templates_page_check
  check (page is null or (jsonb_typeof(page) = 'object' and octet_length(page::text) <= 200000));

comment on column public.presence_proposals.page is
  'Sales item 178: the proposal''s page (design, cover, sections, packages and add-ons). line_items holds the chosen lines once accepted; page.chosen says what and when.';
comment on column public.presence_sales_templates.page is
  'Sales item 178: a saved proposal''s page, to start the next proposal from.';

-- rollback:
--   alter table public.presence_sales_templates drop constraint if exists presence_sales_templates_page_check, drop column if exists page;
--   alter table public.presence_proposals drop constraint if exists presence_proposals_page_check, drop column if exists page;
--   (a proposal accepted with a choice keeps its chosen lines in line_items, so nothing it says changes)

select public.presence_ledger_note(316, 'proposal_pages');
