-- 0355 — Forwarding domains watched, and why a padlock is stuck (builder item 553, whole-product
-- check of Nov 29 2026, going-live gap 8).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 355 in the ledger: from that
-- release on, the daily domain round saves these two columns, and Home and the Domains page read
-- them, so without them those reads are refused.
--
-- WHY
--   A second domain that forwards to a site, such as the client's old name kept so old links and
--   Google's history carry over, had no renewal watch and no padlock watch: the daily round looked
--   at each site's main domain only. If the old name lapses, every old link stops, silently. And a
--   padlock stuck for a day gave no reason, though one known cause can be read from the domain: a
--   record saying who may issue its certificates (CAA) that doesn't name Let's Encrypt, the host's
--   issuer. Now the round takes each forward too, with the same reminders at 30, 15, 7 and 1 days
--   and after, and reads that record when a padlock waits (commerce/lifecycle.ts,
--   lib/forward_watch.ts, lib/caa.ts). Home and the Domains page say what it found.
--
-- WHAT CHANGES
--   presence_sites:
--     cert_blocked_by   the record that keeps the site's padlock off, in words ("A record at
--                       bistro.com lets only sectigo.com issue its padlock. Ask GoDaddy to allow
--                       Let's Encrypt."), or empty
--     forward_checks    each forwarding domain as the daily round last saw it:
--                       [{domain, names, lookup, expires_at, registrar, padlock, pending_since,
--                         blocked_by, checked_at}]
--   No grant changes. presence_sites keeps its access: a signed-in client reads its own site's row
--   (policy presence_sites_client_read, checked on production Nov 30 2026), these two columns
--   included, and they hold only what anyone can look up about that client's own domains.
--   No function is added. Nothing is written here: the next daily round fills both.

alter table public.presence_sites
  add column if not exists cert_blocked_by text,
  add column if not exists forward_checks jsonb;
comment on column public.presence_sites.cert_blocked_by is
  'Builder item 553: the record that keeps the padlock off, in words, from the daily domain round (lib/caa.ts). Empty: none found.';
comment on column public.presence_sites.forward_checks is
  'Builder item 553: each domain that forwards to the site as the daily round last saw it (lib/forward_watch.ts ForwardCheck).';

-- rollback: alter table public.presence_sites drop column if exists cert_blocked_by, drop column if exists forward_checks;
--   (only with the release before item 553 back in place: it reads neither column)
--   delete from public.presence_change_ledger where number = 355;   -- takes 0355 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(355, 'forward_watch');
