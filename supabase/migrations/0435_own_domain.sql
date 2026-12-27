-- rollback:
--   alter table public.presence_ops_state drop column if exists own_domain;
--   alter table public.presence_sites drop column if exists domain_signed;
--   delete from public.presence_change_ledger where number = 435;   -- takes 0435 out of the change ledger, so the next release stops and asks for it
--
-- ── The studio's own domain, watched as its clients' are, and a domain's signed records
--    (builder items 363 and 364) ──
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS ITEMS 363 AND 364: the domain reads name the new
-- presence_sites column, and the release refuses to go out until production's ledger has 0435.
--
-- WHY (the Nov 29 review, file 10)
--   Health said "No custom domains to watch", and the app itself lives on the studio's own
--   domain. The domain watch reads only domains connected to a site Studio OS hosts.
--
-- WHAT CHANGES
--   presence_ops_state.own_domain: what the daily watch saw of the app's own registered name (its
--     expiry date and registrar, which email records answer) and which reminders went, so each
--     goes once (ops/own_domain.ts). Service role only, as the rest of the row.
--   presence_sites.domain_signed: whether the registry says the domain's records are signed
--     (DNSSEC), from the same lookup as its lock and statuses. When true, the Domains panel says
--     to ask before changing who runs the records. Empty until the next lookup.
alter table public.presence_ops_state
  add column if not exists own_domain jsonb;
alter table public.presence_sites
  add column if not exists domain_signed boolean;
comment on column public.presence_sites.domain_signed is
  'Builder item 364: the registry says this domain''s records are signed (DNSSEC); moving who runs the records before turning it off takes the domain offline.';
comment on column public.presence_ops_state.own_domain is
  'Builder item 363: the studio''s own domain as the daily watch saw it (expiry, registrar, email records) and the reminders sent (ops/own_domain.ts).';

select public.presence_ledger_note(435, 'own_domain_signed_records');
